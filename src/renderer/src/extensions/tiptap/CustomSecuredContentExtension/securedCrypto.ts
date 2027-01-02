/**
 * Seals a text with a password.
 *
 * The password goes through PBKDF2-SHA256, and never into the document: only
 * the salt and the number of rounds do, next to the sealed text.
 *
 * `v3:<rounds>:<salt hex>:<iv hex>:<AES-256-GCM base64>` is written now. `v2`,
 * with AES-256-CBC, is the one before, and is still written where the browser
 * has no WebCrypto: a page that is not served over https.
 */
const ROUNDS = 600_000

const hex = (bytes: Uint8Array): string =>
  Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')

const fromHex = (text: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(text.match(/../g) ?? [], (pair) => parseInt(pair, 16))

const base64 = (bytes: Uint8Array): string => {
  let text = ''
  for (const byte of bytes) text += String.fromCharCode(byte)
  return btoa(text)
}

const fromBase64 = (text: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0))

type Cipher = 'AES-GCM' | 'AES-CBC'

async function keyOf(
  password: string,
  salt: Uint8Array<ArrayBuffer>,
  rounds: number,
  name: Cipher
): Promise<CryptoKey> {
  const secret = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveKey']
  )
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: rounds },
    secret,
    { name, length: 256 },
    false,
    ['encrypt', 'decrypt']
  )
}

export const isSealed = (value: unknown): value is string =>
  typeof value === 'string' && /^v[23]:\d+:[0-9a-f]+:[0-9a-f]+:/.test(value)

/** Seals texts that one password opens. The password is worked out once for all of them. */
export async function sealTexts(texts: string[], password: string): Promise<string[]> {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  if (!crypto.subtle) return (await import('./securedCryptoFallback')).seal(texts, password, salt)
  const key = await keyOf(password, salt, ROUNDS, 'AES-GCM')
  return Promise.all(
    texts.map(async (text) => {
      const iv = crypto.getRandomValues(new Uint8Array(12))
      const sealed = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv },
        key,
        new TextEncoder().encode(text)
      )
      return ['v3', ROUNDS, hex(salt), hex(iv), base64(new Uint8Array(sealed))].join(':')
    })
  )
}

/** Opens what this password opens: null for each of the others. */
export async function openTexts(sealed: string[], password: string): Promise<(string | null)[]> {
  const keys = new Map<string, Promise<CryptoKey>>()
  const open = async (value: string): Promise<string | null> => {
    if (!isSealed(value)) return null
    const [version, rounds, salt, iv, text] = value.split(':')
    // A file may ask for anything: this many rounds would take minutes.
    if (!Number(rounds) || Number(rounds) > 10_000_000) return null
    if (!crypto.subtle) {
      if (version !== 'v2') return null
      return (await import('./securedCryptoFallback')).open(value, password)
    }
    const name: Cipher = version === 'v3' ? 'AES-GCM' : 'AES-CBC'
    const id = `${name}:${rounds}:${salt}`
    if (!keys.has(id)) keys.set(id, keyOf(password, fromHex(salt), Number(rounds), name))
    try {
      const key = await keys.get(id)!
      const plain = await crypto.subtle.decrypt({ name, iv: fromHex(iv) }, key, fromBase64(text))
      return new TextDecoder('utf-8', { fatal: true }).decode(plain)
    } catch {
      // Another password.
      return null
    }
  }
  return Promise.all(sealed.map(open))
}

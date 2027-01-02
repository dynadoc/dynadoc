/** The `v2` seal of securedCrypto.ts, for a page where the browser has no WebCrypto. */
import CryptoJS from 'crypto-js'

const ROUNDS = 310_000
const { Hex, Base64, Utf8 } = CryptoJS.enc

const keyOf = (password: string, salt: CryptoJS.lib.WordArray, rounds: number) =>
  CryptoJS.PBKDF2(password, salt, {
    keySize: 256 / 32,
    iterations: rounds,
    hasher: CryptoJS.algo.SHA256
  })

export function seal(texts: string[], password: string, saltBytes: Uint8Array): string[] {
  const salt = CryptoJS.lib.WordArray.create(saltBytes as unknown as number[])
  const key = keyOf(password, salt, ROUNDS)
  return texts.map((text) => {
    const iv = CryptoJS.lib.WordArray.random(16)
    const { ciphertext } = CryptoJS.AES.encrypt(text, key, { iv })
    return ['v2', ROUNDS, salt.toString(Hex), iv.toString(Hex), ciphertext.toString(Base64)].join(
      ':'
    )
  })
}

export function open(value: string, password: string): string | null {
  const [, rounds, salt, iv, text] = value.split(':')
  try {
    const plain = CryptoJS.AES.decrypt(
      CryptoJS.lib.CipherParams.create({ ciphertext: Base64.parse(text) }),
      keyOf(password, Hex.parse(salt), Number(rounds)),
      { iv: Hex.parse(iv) }
    )
    return plain.toString(Utf8) || null
  } catch {
    return null
  }
}

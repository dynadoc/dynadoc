/**
 * OpenDocument files are converted by the dynadoc server: Word to .odt,
 * PowerPoint to .odp, and back. This sends the bytes with the sign-in of the
 * user, which the page does not hold, and answers the converted bytes.
 *
 * No Electron import, so it can be tested directly.
 */
export const OFFICE_KINDS = ['docx-to-odt', 'odt-to-docx', 'pptx-to-odp', 'odp-to-pptx'] as const
export type OfficeKind = (typeof OFFICE_KINDS)[number]

export type OfficeAnswer =
  | { ok: true; bytes: Uint8Array }
  | { ok: false; reason: 'sign-in' | 'offline' | 'outdated' | 'failed'; message: string }

const TIMEOUT_MS = 180_000

const refused = (
  reason: Extract<OfficeAnswer, { ok: false }>['reason'],
  message = ''
): OfficeAnswer => ({ ok: false, reason, message: message.slice(0, 300) })

export async function convertOffice(
  kind: unknown,
  bytes: unknown,
  server: {
    baseUrl: string
    getToken: () => Promise<string>
    fetch: (url: URL, options: RequestInit) => Promise<Response>
  }
): Promise<OfficeAnswer> {
  if (!OFFICE_KINDS.includes(kind as OfficeKind) || !(bytes instanceof Uint8Array)) {
    return refused('failed', 'Unknown conversion')
  }
  const token = await server.getToken().catch(() => '')
  if (!token) return refused('sign-in')

  const form = new FormData()
  form.append('respondWith', 'files')
  form.append('kind', kind as string)
  // The name of the user's file is of no use to the server.
  const extension = (kind as string).split('-to-')[0]
  form.append('file', new Blob([bytes as Uint8Array<ArrayBuffer>]), `document.${extension}`)

  let response: Response
  try {
    response = await server.fetch(new URL('/api/document/convert', server.baseUrl), {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: form,
      signal: AbortSignal.timeout(TIMEOUT_MS)
    })
  } catch (error) {
    return (error as Error)?.name === 'TimeoutError'
      ? refused('failed', 'The server took too long')
      : refused('offline')
  }
  const answer = (await response.json().catch(() => null)) as {
    error?: string
    data?: string
    files?: { path: string; data: string }[]
  } | null
  if (response.status === 401 || response.status === 403) return refused('sign-in')
  if (/unsupported conversion kind/i.test(answer?.error || '')) return refused('outdated')
  const file = answer?.files?.find(({ path }) => path === answer.data)
  if (!response.ok || !file) return refused('failed', answer?.error || `HTTP ${response.status}`)
  return { ok: true, bytes: new Uint8Array(Buffer.from(file.data, 'base64')) }
}

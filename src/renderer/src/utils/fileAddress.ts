/**
 * Files made in the browser, each with an address it can download. The page
 * may not fetch such an address (`connect-src`), so the file is kept with it.
 */
const files = new Map<string, Blob>()

export function addressOf(file: Blob): string {
  const address = URL.createObjectURL(file)
  files.set(address, file)
  return address
}

export async function bytesAt(address: string): Promise<Uint8Array> {
  const file = files.get(address)
  if (!file) throw new Error('This file is no longer there.')
  return new Uint8Array(await file.arrayBuffer())
}

export function dropAddress(address: string): void {
  files.delete(address)
  URL.revokeObjectURL(address)
}

import { ReadingError } from './reading'

export type MemoryPhoto = { original: Blob; caption: string; inserted: boolean }

export const photoTypes = ['image/jpeg', 'image/png', 'image/webp']

// Decode before opening a write transaction. Never use an uploaded URL or
// render an active document, even if a file has been renamed as a photo.
export async function checkOriginal(original: Blob) {
  try {
    const bytes = new Uint8Array(await original.slice(0, 12).arrayBuffer())
    const header = String.fromCharCode(...bytes)
    const type = header.startsWith('\xff\xd8\xff') ? 'image/jpeg'
      : header.startsWith('\x89PNG\r\n\x1a\n') ? 'image/png'
      : /^RIFF[\s\S]{4}WEBP/.test(header) ? 'image/webp' : null
    if (!type || type !== original.type) throw new Error()
    if (typeof createImageBitmap === 'function') (await createImageBitmap(original)).close()
  } catch {
    throw new ReadingError('Choose a readable JPEG, PNG or WebP photo.')
  }
}

// Only the portable JSON copy needs base64. Journal snapshots and bindings in IndexedDB
// keep immutable blobs, so ordinary edits never re-encode the original.
export async function packImageBlob(original: Blob) {
  const bytes = new Uint8Array(await original.arrayBuffer())
  const chunks = []
  // Keep non-final chunks divisible by three to avoid interior padding.
  for (let i = 0; i < bytes.length; i += 24576) {
    chunks.push(btoa(String.fromCharCode(...bytes.subarray(i, i + 24576))))
  }
  return { type: original.type, base64: chunks.join('') }
}

export async function unpackImageBlob(value: unknown): Promise<Blob> {
  const { type, base64 } = value as { type?: unknown; base64?: unknown }
  if (typeof base64 !== 'string' || typeof type !== 'string' || !photoTypes.includes(type)) {
    throw new Error('Invalid image.')
  }
  const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0))
  const original = new Blob([bytes], { type })
  await checkOriginal(original)
  return original
}

export async function packPhoto({ original, caption, inserted }: MemoryPhoto) {
  return { caption, inserted, ...(await packImageBlob(original)) }
}

export async function unpackPhoto(value: unknown): Promise<MemoryPhoto> {
  const { caption, inserted } = value as Awaited<ReturnType<typeof packPhoto>>
  const original = await unpackImageBlob(value)
  return { caption, inserted, original }
}

// Blog helpers with no imports, so `node --experimental-strip-types src/blog.check.ts` can run them.

/** Lowercase a-z0-9 and single dashes, at most 80 chars; '' when nothing usable is left. */
export function cleanSlug(input: string): string {
  return input.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80).replace(/-+$/, '')
}

/** URL part from a title; a title with no ASCII letters or digits falls back to a time-based one. */
export function slugFor(title: string, now: number): string {
  return cleanSlug(title) || `post-${now.toString(36)}`
}

/** Scales (w, h) down so the longest side is at most `max`; never up. */
export function fitWithin(w: number, h: number, max: number): { w: number; h: number } {
  const k = Math.min(1, max / Math.max(w, h))
  return { w: Math.round(w * k), h: Math.round(h * k) }
}

const MAX_SIDE = 1600
const QUALITY = 0.8

/**
 * Phone photos are several MB; WhatsApp drops the big preview card for large
 * images, so everything is shrunk to a 1600px JPEG before upload.
 * GIFs (animation) and non-images go up untouched.
 */
export async function shrinkImage(file: File): Promise<Blob> {
  if (!file.type.startsWith('image/') || file.type === 'image/gif') return file
  const bmp = await createImageBitmap(file)
  const { w, h } = fitWithin(bmp.width, bmp.height, MAX_SIDE)
  const canvas = document.createElement('canvas')
  canvas.width = w; canvas.height = h
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, w, h)
  bmp.close()
  return new Promise((ok, fail) =>
    canvas.toBlob(b => (b ? ok(b) : fail(new Error('Gagal mengecilkan gambar'))), 'image/jpeg', QUALITY))
}

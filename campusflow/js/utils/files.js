// Client-side image checks for avatar uploads. The Storage bucket also enforces size and MIME type server-side.
export const AVATAR_MAX_BYTES = 2 * 1024 * 1024;
const TYPES = { jpeg: { mime: 'image/jpeg', ext: 'jpg' }, png: { mime: 'image/png', ext: 'png' }, webp: { mime: 'image/webp', ext: 'webp' } };

/** Detects the real image type from magic bytes (never trusts the file name or the browser-reported type). */
export function sniffImageType(bytes) {
  const b = bytes;
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return TYPES.jpeg;
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return TYPES.png;
  if (b.length >= 12 && String.fromCharCode(...b.slice(0, 4)) === 'RIFF' && String.fromCharCode(...b.slice(8, 12)) === 'WEBP') return TYPES.webp;
  return null;
}
export async function validateAvatarFile(file) {
  if (!file) return { ok: false, error: 'Choose an image first.' };
  if (file.size === 0) return { ok: false, error: 'That file is empty.' };
  if (file.size > AVATAR_MAX_BYTES) return { ok: false, error: 'The image must be 2 MB or smaller.' };
  const head = new Uint8Array(await file.slice(0, 12).arrayBuffer()); const t = sniffImageType(head);
  return t ? { ok: true, ...t } : { ok: false, error: 'Only JPEG, PNG or WebP images are allowed.' };
}

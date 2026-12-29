/** Bytes from base64, without a callback per byte: files are a megabyte or two. */
export function decodeBase64(base64: string): Uint8Array<ArrayBuffer> {
  const text = atob(base64);
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
  return bytes;
}

/** How many bytes become text at a time: a call takes only so many arguments. */
const CHUNK = 0x8000;

/** `bytes` as base64, the only way to send them between the app and a web view. */
export function encodeBase64(bytes: ArrayBuffer): string {
  let text = '';
  for (let from = 0; from < bytes.byteLength; from += CHUNK) {
    const chunk = new Uint8Array(bytes, from, Math.min(CHUNK, bytes.byteLength - from));
    text += String.fromCharCode(...chunk);
  }
  return btoa(text);
}

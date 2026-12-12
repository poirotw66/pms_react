export { applyDelta } from '../../lib/delta.ts';
import { gcm } from '@noble/ciphers/aes.js';
export { validateData } from '../../services/validate.ts';

// Apps Script exposes signed Java bytes, while the cipher uses unsigned bytes.
export function crypt(key: number[], nonce: number[], context: number[], bytes: number[], decrypt: boolean) {
  const cipher = gcm(new Uint8Array(key), new Uint8Array(nonce), new Uint8Array(context));
  const input = new Uint8Array(bytes);
  return Array.from(new Int8Array(decrypt ? cipher.decrypt(input) : cipher.encrypt(input)));
}

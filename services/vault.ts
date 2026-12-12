import { gcm } from '@noble/ciphers/aes.js';
import type { BackupData } from './backup.ts';

export const VAULT = 'pms.vault.v1';
const encoder = new TextEncoder();
const decoder = new TextDecoder();
type State = { data: BackupData; previous: BackupData | null };
interface Envelope {
  format: string;
  salt: string;
  iv: string;
  ciphertext: string;
}
let active: { key: Uint8Array; salt: string } | null = null;
const random = (size: number) => crypto.getRandomValues(new Uint8Array(size));

function base64(bytes: Uint8Array) {
  let str = '';
  for (let i = 0; i < bytes.length; i += 8192) str += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(str);
}
const bytes = (str: string) => Uint8Array.from(atob(str), (c) => c.charCodeAt(0));

async function derive(password: string, salt: string) {
  if (!crypto.subtle) throw new Error('請在 HTTPS 或 localhost 使用加密功能。');
  const master = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, [
    'deriveBits',
  ]);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: bytes(salt), iterations: 600000, hash: 'SHA-256' },
    master,
    256,
  );
  return new Uint8Array(bits);
}

function seal(value: unknown, format: string, key: Uint8Array, salt: string): Envelope {
  const iv = random(12);
  const ciphertext = gcm(key, iv, encoder.encode(format)).encrypt(encoder.encode(JSON.stringify(value)));
  return { format, salt, iv: base64(iv), ciphertext: base64(ciphertext) };
}

function open(envelope: Envelope, key: Uint8Array, format: string) {
  try {
    if (envelope.format !== format) throw new Error();
    return JSON.parse(
      decoder.decode(
        gcm(key, bytes(envelope.iv), encoder.encode(format)).decrypt(bytes(envelope.ciphertext)),
      ),
    );
  } catch {
    throw new Error('密碼錯誤或加密資料已損毀。');
  }
}

const fileFormat = 'pms-encrypted-backup-v1';
export const protectedStorage = () => localStorage.getItem(VAULT) !== null;
export const unlocked = () => active !== null;
export function lock() {
  active?.key.fill(0);
  active = null;
}
export async function unlock(password: string) {
  const envelope: Envelope = JSON.parse(localStorage.getItem(VAULT)!);
  const key = await derive(password, envelope.salt);
  open(envelope, key, VAULT);
  active = { key, salt: envelope.salt };
}
export function readVault(): State | null {
  const raw = localStorage.getItem(VAULT);
  if (raw === null && !active) return null;
  if (!active || !raw) throw new Error('請重新載入並解鎖。');
  return open(JSON.parse(raw), active.key, VAULT);
}
export function writeVault(data: BackupData, previous: BackupData | null) {
  if (!active || !protectedStorage()) throw new Error('請先解鎖。');
  localStorage.setItem(VAULT, JSON.stringify(seal({ data, previous }, VAULT, active.key, active.salt)));
}

export async function enableVault(password: string, getState: () => State, legacyKeys: string[]) {
  if (password.length < 12) throw new Error('請使用至少 12 個字元的密碼。');
  const salt = base64(random(16));
  const key = await derive(password, salt);
  if (protectedStorage()) throw new Error('已設定密碼，請重新整理。');
  const state = getState();
  const envelope = seal(state, VAULT, key, salt);
  localStorage.setItem(VAULT, JSON.stringify(envelope));
  const saved = JSON.parse(localStorage.getItem(VAULT)!);
  if (JSON.stringify(open(saved, key, VAULT)) !== JSON.stringify(state))
    throw new Error('加密驗證失敗，原資料已保留。');
  active = { key, salt };
  for (const name of legacyKeys) localStorage.removeItem(name);
}

export function protectExport(value: unknown) {
  if (!active && !protectedStorage()) return value;
  if (!active) throw new Error('請先解鎖。');
  return seal(value, fileFormat, active.key, active.salt);
}

export async function decodeFile(raw: string, password: string) {
  let envelope: Envelope;
  try {
    envelope = JSON.parse(raw);
  } catch {
    return raw;
  }
  if (envelope?.format !== fileFormat) return raw;
  const key = password ? await derive(password, envelope.salt) : active?.key;
  if (!key) throw new Error('請輸入備份建立時的密碼。');
  return JSON.stringify(open(envelope, key, fileFormat));
}

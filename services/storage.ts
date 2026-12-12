import { readVault, writeVault } from './vault.ts';
import { BackupData, DATA_KEYS, readAllFromLocalStorage, STORAGE_KEYS } from './backup.ts';

const PENDING = 'pms.pending';
const JOURNAL = 'pms.restore.inProgress';
const SNAPSHOT = 'pms.restore.previous';
export const LEGACY_URL = 'GOOGLE_SHEETS_API_URL';

export function pendingKeys() {
  const flags = JSON.parse(localStorage.getItem(PENDING) ?? '[]');
  return DATA_KEYS.filter(k => Array.isArray(flags) && flags.includes(k));
}

export function setPending(keys: string[]) {
  localStorage.setItem(PENDING, JSON.stringify(keys));
}

function writeTables(data: BackupData) {
  for (const key of DATA_KEYS) localStorage.setItem(STORAGE_KEYS[key], JSON.stringify(data[key]));
}

export function recoverLocal() {
  const state = readVault();
  if (state) return state.data;
  const journal = localStorage.getItem(JOURNAL);
  if (journal) {
    const snapshot = previousSnapshot();
    if (!snapshot || DATA_KEYS.some(key => !Array.isArray(snapshot[key]))) {
      throw new Error('還原未完成，找不到有效的還原前快照。請先下載原始資料。');
    }
    // Release the partial tables first to make room for rollback at the quota limit.
    for (const key of DATA_KEYS) localStorage.removeItem(STORAGE_KEYS[key]);
    writeTables(snapshot);
    localStorage.removeItem(JOURNAL);
  }
  return readAllFromLocalStorage();
}

export function previousSnapshot(): BackupData | null {
  const state = readVault();
  if (state) return state.previous;
  const raw = localStorage.getItem(SNAPSHOT);
  return raw ? JSON.parse(raw) : null;
}

export function replaceLocal(next: BackupData) {
  const state = readVault();
  if (state) return writeVault(next, state.data);
  const current = recoverLocal();
  const serialized = JSON.stringify(current);
  localStorage.setItem(SNAPSHOT, serialized);
  localStorage.setItem(JOURNAL, '1');
  try {
    writeTables(next);
    localStorage.removeItem(JOURNAL);
  } catch (error) {
    recoverLocal();
    throw error;
  }
}

export function saveTable<K extends keyof BackupData>(key: K, value: BackupData[K]) {
  const state = readVault();
  if (state) writeVault({...state.data, [key]: value}, state.previous);
  else localStorage.setItem(STORAGE_KEYS[key], JSON.stringify(value));
}

import { decodeFile, protectExport } from './vault.ts';
import { validateData } from './validate.ts';
/**
 * 資料備份 / 還原
 *
 * 這個模組刻意不依賴 React，ErrorBoundary 在應用崩潰時也能直接呼叫，
 * 把使用者存在瀏覽器裡的資料救出來。
 */

import { Tenant, Property, Contract, TenantRepairRequest, IndividualAsset, PotentialTenant } from '../types.ts';

export type DataKey =
  | 'tenants'
  | 'properties'
  | 'contracts'
  | 'repairRequests'
  | 'individualAssets'
  | 'potentialTenants';

export const DATA_KEYS: DataKey[] = [
  'tenants',
  'properties',
  'contracts',
  'repairRequests',
  'individualAssets',
  'potentialTenants',
];

/**
 * localStorage 的 key 名稱。
 * 這組值必須與舊版一致，任何更動都會讓使用者既有的資料讀不到。
 */
export const STORAGE_KEYS: Record<DataKey, string> = {
  tenants: 'tenants',
  properties: 'properties',
  contracts: 'contracts',
  repairRequests: 'repairRequests',
  individualAssets: 'individualAssets',
  potentialTenants: 'potentialTenants',
};

export const DATA_LABELS: Record<DataKey, string> = {
  tenants: '承租人',
  properties: '物件',
  contracts: '合約',
  repairRequests: '報修紀錄',
  individualAssets: '物件資產',
  potentialTenants: '潛在客戶',
};

export interface BackupData {
  tenants: Tenant[];
  properties: Property[];
  contracts: Contract[];
  repairRequests: TenantRepairRequest[];
  individualAssets: IndividualAsset[];
  potentialTenants: PotentialTenant[];
}

export const BACKUP_FORMAT = 'pms-backup';
export const BACKUP_VERSION = 1;

export interface BackupFile {
  format: string;
  version: number;
  exportedAt: string;
  data: BackupData;
}

export function emptyBackupData(): BackupData {
  return {
    tenants: [],
    properties: [],
    contracts: [],
    repairRequests: [],
    individualAssets: [],
    potentialTenants: [],
  };
}

export function readAllFromLocalStorage(): BackupData {
  const result = emptyBackupData();
  for (const key of DATA_KEYS) {
    const raw = localStorage.getItem(STORAGE_KEYS[key]);
    if (raw === null) continue;
    try {
      const rows = JSON.parse(raw);
      if (!Array.isArray(rows)) throw new Error();
      result[key] = rows;
    } catch {
      throw new Error(`無法解析「${DATA_LABELS[key]}」，已停止載入以免覆蓋原始資料。`);
    }
  }
  return result;
}

export function createBackupFile(data: BackupData): BackupFile {
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    data,
  };
}

export function countRecords(data: BackupData): number {
  return DATA_KEYS.reduce((total, key) => total + (data[key]?.length || 0), 0);
}

function timestampForFilename(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}` +
    `-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
  );
}

/**
 * 觸發瀏覽器下載備份檔
 */
export function downloadBackup(data: BackupData, filenamePrefix: string = 'pms-backup'): void {
  const file = createBackupFile(data);
  const output = protectExport(file);
  downloadJson(output, output === file ? filenamePrefix : filenamePrefix + '-encrypted');
}

export function downloadRawRecovery() {
  const keys = [...Object.values(STORAGE_KEYS), 'pms.restore.previous', 'pms.restore.inProgress'];
  const raw = Object.fromEntries(keys.map(key => [key, localStorage.getItem(key)]));
  downloadJson({ format: 'pms-raw-recovery', raw }, 'pms-raw-recovery');
}

export function downloadJson(value: unknown, filenamePrefix: string) {
  const content = JSON.stringify(value, null, 2);
  const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);

  const link = document.createElement('a');
  link.href = url;
  link.download = `${filenamePrefix}-${timestampForFilename()}.json`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  URL.revokeObjectURL(url);
}

// Both legacy flat files and versioned backups must contain all six tables.
export function parseBackup(text: string): BackupData {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('檔案不是有效的 JSON 格式');
  }
  if (parsed && typeof parsed === 'object' && ('data' in parsed || 'format' in parsed || 'version' in parsed)) {
    if (!('format' in parsed && parsed.format === BACKUP_FORMAT &&
          'version' in parsed && parsed.version === BACKUP_VERSION && 'data' in parsed)) {
      throw new Error('不支援此備份格式或版本。');
    }
    return validateData(parsed.data);
  }
  return validateData(parsed);
}

/**
 * 讀取使用者選擇的備份檔
 */
export function readBackupFile(file: File, password = ''): Promise<BackupData> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        resolve(parseBackup(await decodeFile(String(reader.result ?? ''), password)));
      } catch (err: any) {
        reject(err);
      }
    };
    reader.onerror = () => reject(new Error('讀取檔案失敗'));
    reader.readAsText(file);
  });
}

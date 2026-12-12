import type { BackupData, DataKey } from '../services/backup.ts';
import type { ManagedDataType } from '../types.ts';

type Delta = { order?: string[]; rows: ManagedDataType[] };
type Patch = Partial<Record<DataKey, Delta>>;
const keys: DataKey[] = [
  'tenants',
  'properties',
  'contracts',
  'individualAssets',
  'repairRequests',
  'potentialTenants',
];

// Keep the ordering explicit only when membership or ordering changes.
export function makeDelta(before: BackupData, after: BackupData) {
  const tables: Patch = {};
  for (const key of keys) {
    const prior = new Map(before[key].map((row) => [row.id, row] as const));
    const order = after[key].map((row) => row.id);
    const ordered = order.length === before[key].length && order.every((id, i) => before[key][i].id === id);
    const rows = after[key].filter((row) => JSON.stringify(row) !== JSON.stringify(prior.get(row.id)));
    if (rows.length || !ordered) tables[key] = { rows, order: ordered ? undefined : order };
  }
  return { format: 'pms-delta-v1', tables };
}

export function applyDelta(before: BackupData, tables: Patch): BackupData {
  if (
    !tables ||
    typeof tables !== 'object' ||
    Array.isArray(tables) ||
    Object.keys(tables).some((k) => !keys.includes(k as DataKey))
  )
    throw new Error('INVALID_ROW');
  const result = { ...before };
  for (const key of keys) {
    const patch = tables[key];
    if (patch === undefined) continue;
    if (!patch || !Array.isArray(patch.rows)) throw new Error('INVALID_ROW');
    const index = new Map<string, ManagedDataType>(before[key].map((r) => [r.id, r]));
    const order = patch.order === undefined ? [...index.keys()] : patch.order;
    if (!Array.isArray(order) || new Set(order).size !== order.length) throw new Error('INVALID_ROW');
    const remaining = new Set(order);
    for (const row of patch.rows) {
      if (!row || !remaining.delete(row.id)) throw new Error('INVALID_ROW');
      index.set(row.id, row);
    }
    Object.assign(result, {
      [key]: order.map((id) => {
        const row = index.get(id);
        if (!row) throw new Error('INVALID_ROW');
        return row;
      }),
    });
  }
  return result;
}

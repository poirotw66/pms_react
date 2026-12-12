import { DATA_KEYS, emptyBackupData, type BackupData, type DataKey } from '../services/backup.ts';
import { validateData } from '../services/validate.ts';
import type { ManagedDataType } from '../types.ts';

export interface Change {
  table: DataKey;
  id: string;
  action: 'add' | 'update' | 'delete';
  fields: string[];
  removed?: ManagedDataType;
}
export interface HistoryEvent {
  at: string;
  actor: string;
  changes: Change[];
}
export interface Difference {
  table: DataKey;
  id: string;
  mine?: ManagedDataType;
  theirs?: ManagedDataType;
}
export function restoreRow(data: BackupData, change: Change) {
  const { table, removed } = change;
  if (!removed || data[table].some((r) => r.id === removed.id)) throw new Error('已有相同編號，無法覆蓋。');
  return validateData({ ...data, [table]: [...data[table], removed] });
}

export function reconcile(
  base: BackupData,
  draft: BackupData,
  remote: BackupData,
  choices: ('mine' | 'theirs')[] = [],
) {
  const data = emptyBackupData();
  const conflicts: Difference[] = [];
  for (const table of DATA_KEYS) {
    const index = (source: BackupData) => new Map(source[table].map((row) => [row.id, row] as const));
    const original = index(base),
      local = index(draft),
      cloud = index(remote);
    for (const id of new Set([...cloud.keys(), ...local.keys()])) {
      const mine = local.get(id),
        theirs = cloud.get(id);
      const prior = JSON.stringify(original.get(id));
      let selected = theirs;
      if (JSON.stringify(mine) !== prior && JSON.stringify(mine) !== JSON.stringify(theirs)) {
        if (JSON.stringify(theirs) === prior) selected = mine;
        else {
          const choice = choices[conflicts.length];
          conflicts.push({ table, id, mine, theirs });
          selected = choice === 'theirs' ? theirs : mine;
        }
      }
      if (selected) (data[table] as ManagedDataType[]).push(selected);
    }
  }
  const pending = DATA_KEYS.filter((key) => JSON.stringify(data[key]) !== JSON.stringify(remote[key]));
  return { data, conflicts, pending };
}

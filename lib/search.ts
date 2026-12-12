import type { BackupData } from '../services/backup.ts';

const normalize = (value: string) =>
  value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s()\-]/g, '');
export function searchRecords(data: BackupData, query: string) {
  const q = normalize(query);
  if (!q) return [];
  const results: { path: string; kind: string; label: string }[] = [];
  const add = (table: string, id: string, kind: string, label: string, extra = '') => {
    if (normalize(label + ' ' + extra).includes(q))
      results.push({ path: '/' + table + '?view=' + encodeURIComponent(id), kind, label });
  };
  const tenants = new Map(data.tenants.map((t) => [t.id, t]));
  const properties = new Map(data.properties.map((p) => [p.id, p]));
  for (const t of data.tenants) add('tenants', t.id, '承租人', t.name + ' · ' + t.phone);
  for (const p of data.properties) add('properties', p.id, '物件', p.propertyInternalId + ' · ' + p.address);
  for (const c of data.contracts) {
    const t = tenants.get(c.tenantId),
      p = properties.get(c.propertyId);
    add(
      'contracts',
      c.id,
      '合約',
      [c.contractInternalId, t?.name, p?.address].join(' · '),
      [t?.phone, p?.propertyInternalId].join(' '),
    );
  }
  return results;
}

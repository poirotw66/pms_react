import { Expense, Property, TenantRepairRequest } from '../types.ts';
import { BackupData } from '../services/backup.ts';
import { addMonths, localDate, startOfDay } from './dates.ts';

export function repairDate(request: TenantRepairRequest) {
  return request.paidDate === undefined ? request.resolutionDetails?.completionDate : request.paidDate;
}

export function instances(entry: Expense, year: string, today: string) {
  if (!entry.through) return entry.date.startsWith(year) && entry.date <= today ? [entry.date] : [];
  const start = startOfDay(entry.date);
  const dates: string[] = [];
  for (let m = 0; m < 12; m++) {
    const offset = (Number(year) - start.getFullYear()) * 12 + m - start.getMonth();
    if (offset < 0) continue;
    const when = localDate(addMonths(start, offset));
    if (when <= entry.through && when <= today) dates.push(when);
  }
  return dates;
}

export function ledger(data: BackupData, year: string, propertyId = '', today = localDate()) {
  const rows: {
    date: string;
    propertyId: string;
    category: string;
    note: string;
    income: number;
    expense: number;
  }[] = [];
  function add(
    id: string,
    date: string | undefined,
    category: string,
    note: string,
    amount: number,
    incoming = false,
  ) {
    if (!date?.startsWith(year) || date > today || !amount || (propertyId && propertyId !== id)) return;
    rows.push({
      date,
      propertyId: id,
      category,
      note,
      income: incoming ? amount : 0,
      expense: incoming ? 0 : amount,
    });
  }
  for (const p of data.properties) {
    for (const r of p.repairHistory ?? []) add(p.id, r.completionDate, '自行維修', r.itemDescription, r.cost);
    for (const x of p.expenses ?? [])
      for (const when of instances(x, year, today)) add(p.id, when, x.category, x.note ?? '', x.amount);
  }
  for (const r of data.repairRequests)
    add(r.propertyId, repairDate(r), '報修', r.description, r.resolutionDetails?.cost ?? 0);
  for (const a of data.individualAssets)
    add(
      a.transfers?.[0]?.from ?? a.propertyId,
      a.purchaseDate,
      '購入設備',
      a.nameBrandModel,
      a.purchasePrice,
    );
  for (const c of data.contracts)
    for (const p of c.paymentRecords ?? []) {
      if (p.isConfirmed)
        add(
          c.propertyId,
          p.paymentDate,
          p.depositOffset ? '押金抵租' : '租金',
          c.contractInternalId,
          p.amount,
          true,
        );
    }
  return rows.sort((a, b) => b.date.localeCompare(a.date));
}

export function valuation(properties: Property[]) {
  const held = properties.filter((p) => p.finance?.status !== '已出售');
  const complete = held.filter((p) => p.finance?.value != null && p.finance.principal != null);
  const value = complete.reduce((s, p) => s + p.finance!.value!, 0);
  const debt = complete.reduce((s, p) => s + p.finance!.principal!, 0);
  return {
    value,
    debt,
    equity: value - debt,
    missing: held.length - complete.length,
    count: complete.length,
  };
}

export function csv(rows: (string | number)[][]) {
  return (
    '\uFEFF' +
    rows
      .map((row) =>
        row
          .map((value) => {
            const safe = typeof value === 'string' && /^\s*[=+@-]/.test(value) ? "'" + value : String(value);
            return '"' + safe.replace(/"/g, '""') + '"';
          })
          .join(','),
      )
      .join('\r\n')
  );
}

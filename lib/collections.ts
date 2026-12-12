import type { BackupData } from '../services/backup.ts';
import type { Contract } from '../types.ts';
import { calculateRentPeriods, type RentPeriod } from './rentPeriods.ts';
import { annualIssue } from './leases.ts';
import { localDate, startOfDay, daysBetween } from './dates.ts';
import { duplicateReceipts } from './payments.ts';
import { ledger } from './finance.ts';

export type Row = {
  lease?: Contract;
  period?: RentPeriod;
  code: string;
  address: string;
  tenant: string;
  status: string;
  review: boolean;
  days?: number;
};

export const sumBalances = (rows: Row[]) => rows.reduce((n, r) => n + (r.period?.balance ?? 0), 0);

export function collections(data: BackupData, month: string, today: string) {
  const day = startOfDay(today);
  const duplicate = duplicateReceipts(data.contracts);
  const tenants = new Map(data.tenants.map((t) => [t.id, t.name]));
  const rows: Row[] = [];
  const previous: Row[] = [];
  for (const property of data.properties) {
    const unit = { code: property.propertyInternalId, address: property.address };
    let leased = false;
    for (const lease of data.contracts.filter((c) => c.propertyId === property.id)) {
      const active = lease.startDate.slice(0, 7) <= month && lease.endDate.slice(0, 7) >= month;
      leased ||= active;
      const review = !!annualIssue(lease) || lease.paymentRecords.some((p) => duplicate.has(p.id));
      const identity = { ...unit, lease, tenant: tenants.get(lease.tenantId) ?? '待核對', review };
      let scheduled = false;
      for (const period of calculateRentPeriods(lease, day)) {
        const due = localDate(period.dueDate).slice(0, 7);
        if (due !== month && !(due < month && period.balance > 0 && period.dueDate < day)) continue;
        const days = daysBetween(day, period.dueDate);
        const status = review
          ? '待核對'
          : period.isPaid
            ? '已收齊'
            : days < 0
              ? '逾期 ' + -days + ' 天'
              : days === 0
                ? '今日到期'
                : days + ' 天後到期';
        const row = { ...identity, period, status, days };
        if (due < month) previous.push(row);
        else {
          scheduled = true;
          rows.push(row);
        }
      }
      if (active && !scheduled) rows.push({ ...identity, status: review ? '待核對' : '本月無應收' });
    }
    if (!leased)
      rows.push({
        ...unit,
        tenant: '—',
        review: false,
        status:
          property.finance?.status && property.finance.status !== '出租用' ? property.finance.status : '空置',
      });
  }
  const due = rows.reduce((n, r) => n + (r.period?.amount ?? 0), 0);
  const balance = sumBalances(rows);
  const pending = rows.filter((r) => r.review || !!r.period?.balance);
  const late = pending.filter((r) => !!r.period?.balance && r.days! < 0);
  const cash = ledger(data, month.slice(0, 4), '', today).reduce(
    (n, r) => n + (r.date.startsWith(month) && r.category === '租金' ? r.income : 0),
    0,
  );
  const groups = {
    待收: pending,
    逾期: late,
    今日: pending.filter((r) => !!r.period?.balance && r.days === 0),
    已收齊: rows.filter((r) => r.period?.isPaid && !r.review),
    全部: rows,
    往期欠租: previous,
  };
  return {
    groups,
    duplicate,
    due,
    balance,
    cash,
    covered: due - balance,
    rate: due ? (due - balance) / due : null,
    late: sumBalances(late),
  };
}

export type Group = keyof ReturnType<typeof collections>['groups'];
export function selectRows(rows: Row[], query: string, sort: 'due' | 'amount') {
  const q = query.trim().toLowerCase();
  const amount = (r: Row) => r.period?.balance || r.period?.amount || 0;
  return rows
    .filter((r) =>
      [r.code, r.address, r.tenant, r.lease?.contractInternalId].join(' ').toLowerCase().includes(q),
    )
    .sort(
      (a, b) =>
        (sort === 'amount' ? amount(b) - amount(a) : 0) || (a.days ?? Infinity) - (b.days ?? Infinity),
    );
}

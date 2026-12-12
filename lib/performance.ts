import type { BackupData } from '../services/backup.ts';
import { daysBetween, localDate, startOfDay } from './dates.ts';
import { ledger } from './finance.ts';
import { rateAt } from './rentPeriods.ts';

type Entries = ReturnType<typeof ledger>;
function totals(entries: Entries) {
  let rent = 0,
    offset = 0,
    cost = 0,
    repairs = 0,
    principal = 0,
    interest = 0,
    equipment = 0;
  for (const entry of entries) {
    rent += entry.income;
    cost += entry.expense;
    switch (entry.category) {
      case '押金抵租':
        offset += entry.income;
        break;
      case '貸款本金':
        principal += entry.expense;
        break;
      case '貸款利息':
        interest += entry.expense;
        break;
      case '自行維修':
      case '報修':
        repairs += entry.expense;
        break;
      case '購入設備':
        equipment += entry.expense;
        break;
    }
  }
  const net = rent - cost;
  return {
    rent,
    offset,
    cost,
    repairs,
    principal,
    interest,
    net,
    cash: net - offset,
    operating: net + principal + interest + equipment,
  };
}

export function monthlyTotals(entries: Entries, year: string) {
  return Array.from({ length: 12 }, (_, index) => {
    const month = year + '-' + String(index + 1).padStart(2, '0');
    return { month, ...totals(entries.filter((row) => row.date.startsWith(month))) };
  });
}

export function annualRows(entries: Entries, year: string) {
  const rows: (string | number)[][] = [
    ['年月', '租金收入含抵租', '押金抵租', '支出', '其中維修', '貸款本金', '貸款利息', '收支差額', '現金流'],
  ];
  for (const t of [...monthlyTotals(entries, year), { month: year + ' 合計', ...totals(entries) }]) {
    rows.push([t.month, t.rent, t.offset, t.cost, t.repairs, t.principal, t.interest, t.net, t.cash]);
  }
  return rows;
}

export function performance(data: BackupData, year: string, propertyId = '', today = localDate()) {
  const annual = ledger(data, year, propertyId, today);
  const end = [year + '-12-31', today].sort()[0];
  const years = new Map<string, Entries>([[year, annual]]);
  return data.properties
    .filter((p) => !propertyId || p.id === propertyId)
    .map((p) => {
      const f = p.finance;
      const price = f?.price;
      const entries = annual.filter((e) => e.propertyId === p.id);
      const t = totals(entries);
      const leases = data.contracts
        .filter((c) => c.propertyId === p.id && c.startDate <= end)
        .sort((a, b) => b.startDate.localeCompare(a.startDate));
      const start = f?.purchased && f.purchased > year + '-01-01' ? f.purchased : year + '-01-01';
      let vacancy: number | undefined, loss: number | undefined;
      if (start <= end && f?.purchased && (!f.status || f.status === '出租用')) {
        const days = daysBetween(startOfDay(start), startOfDay(end)) + 1;
        const occupied = new Set<number>();
        for (const c of leases) {
          const from = Math.max(0, daysBetween(startOfDay(start), startOfDay(c.startDate)));
          const to = Math.min(days - 1, daysBetween(startOfDay(start), startOfDay(c.endDate)));
          for (let d = from; d <= to; d++) occupied.add(d);
        }
        vacancy = 1 - occupied.size / days;
        const ref = leases[0];
        if (ref)
          loss = Math.round(
            (rateAt(ref, ref.endDate < end ? ref.endDate : end) * 12 * (days - occupied.size)) / 365,
          );
      }
      const appreciation = price && f.value != null && f.status !== '已出售' ? f.value - price : undefined;
      let roi: number | undefined;
      if (
        price &&
        f.purchased &&
        f.purchased <= today &&
        appreciation != null &&
        Number(f.purchased.slice(0, 4)) >= 1900
      ) {
        let gain = appreciation;
        for (let y = Number(f.purchased.slice(0, 4)); y <= Number(today.slice(0, 4)); y++) {
          const key = String(y);
          if (!years.has(key)) years.set(key, ledger(data, key, propertyId, today));
          const period = totals(
            years.get(key)!.filter((r) => r.propertyId === p.id && r.date >= f.purchased!),
          );
          gain += period.net + period.principal;
        }
        roi = gain / price;
      }
      return {
        p,
        ...t,
        vacancy,
        loss,
        appreciation,
        roi,
        netYield: price ? t.operating / price : undefined,
        repairShare: t.rent ? t.repairs / t.rent : undefined,
      };
    })
    .sort((a, b) => b.operating - a.operating);
}

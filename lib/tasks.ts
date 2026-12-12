import type { BackupData } from '../services/backup.ts';
import { daysBetween, localDate, startOfDay } from './dates.ts';
import { instances } from './finance.ts';
import { heldDeposit } from './leases.ts';
import { calculateRentPeriods } from './rentPeriods.ts';
import { warrantyEnd } from './warranty.ts';
import { RepairRequestStatus } from '../types.ts';

export function taxTasks(data: BackupData, today: Date) {
  const day = localDate(today);
  return data.properties.flatMap((p) => {
    const tasks = [];
    for (const [category, due] of [
      ['房屋稅', p.finance?.houseTaxDue],
      ['地價稅', p.finance?.landTaxDue],
    ] as const) {
      if (!due || daysBetween(today, startOfDay(due)) > 30) continue;
      const paid = p.expenses?.some(
        (x) => x.category === category && instances(x, due.slice(0, 4), day).length,
      );
      if (!paid) tasks.push({ category, due, property: p });
    }
    return tasks;
  });
}

export function dashboardTasks(data: BackupData, today: Date) {
  const tasks: {
    category: string;
    date: string;
    title: string;
    path: string;
    amount?: number;
    days: number;
  }[] = [];
  const days = (s: string) => daysBetween(today, startOfDay(s));
  const add = (category: string, date: string, title: string, path: string, amount?: number) => {
    tasks.push({ category, date, title, path, amount, days: days(date) });
  };
  const view = (table: string, id: string) => '/' + table + '?view=' + encodeURIComponent(id);
  let upcoming = 0;
  const tenants = new Map(data.tenants.map((t) => [t.id, t.name]));
  const renewed = new Set(data.contracts.map((c) => c.renewedFrom));
  for (const c of data.contracts) {
    const path = view('contracts', c.id);
    const title = c.contractInternalId + ' · ' + (tenants.get(c.tenantId) ?? '');
    for (const p of calculateRentPeriods(c, today)) {
      const date = localDate(p.dueDate);
      if (!p.balance || days(date) > 30) continue;
      if (days(date) > 0) upcoming += p.balance;
      add(
        days(date) < 0 ? '租金逾期' : '租金到期',
        date,
        title + ' · 第 ' + p.periodNumber + ' 期',
        path,
        p.balance,
      );
    }
    if (days(c.endDate) >= 0 && days(c.endDate) <= 90 && !renewed.has(c.id))
      add('租約到期', c.endDate, title, path);
    if (days(c.endDate) < 0 && heldDeposit(c) > 0) add('押金待退', c.endDate, title, path, heldDeposit(c));
  }
  for (const { category, due, property } of taxTasks(data, today))
    add(
      category,
      due,
      property.propertyInternalId + ' · ' + property.address,
      view('properties', property.id),
    );
  for (const a of data.individualAssets) {
    const end = warrantyEnd(a);
    if (end && (!a.retired || days(a.retired) > 0) && days(end) >= 0 && days(end) <= 30)
      add('保固到期', end, a.nameBrandModel, '/property-assets?property=' + encodeURIComponent(a.propertyId));
  }
  for (const r of data.repairRequests)
    if (r.status !== RepairRequestStatus.COMPLETED && days(r.requestDate) <= -7)
      add('報修待辦', r.requestDate, r.description, view('repair-requests', r.id));
  return { upcoming, tasks: tasks.sort((a, b) => a.days - b.days) };
}

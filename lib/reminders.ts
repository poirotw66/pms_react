import { taxTasks } from './tasks.ts';
import type { BackupData } from '../services/backup.ts';
import { RepairRequestStatus } from '../types.ts';
import { daysBetween, localDate, startOfDay } from './dates.ts';
import { annualIssue, heldDeposit } from './leases.ts';
import { duplicateReceipts } from './payments.ts';
import { calculateRentPeriods } from './rentPeriods.ts';
import { warrantyEnd } from './warranty.ts';

// Only aggregate counts may leave the workbook.
export function digest(data: BackupData, date: Date) {
  const day = localDate(date);
  const remaining = (s: string) => daysBetween(date, startOfDay(s));
  const periods = data.contracts.flatMap((c) => calculateRentPeriods(c, date)).filter((p) => p.balance > 0);
  const taxes = taxTasks(data,date);
  const counts = [
    ['房屋稅待核對',taxes.filter(t=>t.category==='房屋稅').length],
    ['地價稅待核對',taxes.filter(t=>t.category==='地價稅').length],
    [
      '三天內到期的租金',
      periods.filter((p) => daysBetween(date, p.dueDate) >= 0 && daysBetween(date, p.dueDate) <= 3).length,
    ],
    ['逾期未收', periods.filter((p) => daysBetween(date, p.dueDate) < 0).length],
    [
      '租約剩 90、60 或 30 天',
      data.contracts.filter(
        (c) =>
          [90, 60, 30].includes(remaining(c.endDate)) && !data.contracts.some((n) => n.renewedFrom === c.id),
      ).length,
    ],
    ['退租押金待處理', data.contracts.filter((c) => c.endDate < day && heldDeposit(c) > 0).length],
    ['年繳排程待核對', data.contracts.filter(annualIssue).length],
    ['重複收款待核對', duplicateReceipts(data.contracts).size],
    [
      '滿七天未結案報修',
      data.repairRequests.filter(
        (r) => r.status !== RepairRequestStatus.COMPLETED && remaining(r.requestDate) <= -7,
      ).length,
    ],
    [
      '保固剩 30 天或 7 天',
      data.individualAssets.filter((a) => {
        const end = warrantyEnd(a);
        return !a.retired && end && [30, 7].includes(remaining(end));
      }).length,
    ],
  ] as const;
  return counts
    .filter(([, count]) => count > 0)
    .map(([name, count]) => name + ' · ' + count + ' 筆')
    .join('\n');
}

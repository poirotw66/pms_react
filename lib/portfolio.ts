import { RepairRequestStatus } from '../types.ts';
import type { BackupData } from '../services/backup.ts';
import { localDate } from './dates.ts';
import { calculateRentPeriods, isContractActive } from './rentPeriods.ts';
import { getWarrantyStatus } from './warranty.ts';

export function summarize(data: BackupData, date = new Date(), propertyId?: string) {
  const today = localDate(date);
  const year = today.slice(0, 4);
  const month = today.slice(0, 7);
  const matches = (item: { propertyId: string }) => !propertyId || item.propertyId === propertyId;
  const properties = data.properties.filter(p => !propertyId || p.id === propertyId);
  const contracts = data.contracts.filter(matches);
  const leases = contracts.filter(c => isContractActive(c, date));
  const occupied = new Set(leases.map(c => c.propertyId));
  const vacant = properties.filter(p => !occupied.has(p.id)).length;
  const assets = data.individualAssets.filter(matches);
  const requests = data.repairRequests.filter(matches);
  const periods = contracts.flatMap(c => calculateRentPeriods(c, date));
  let due = 0, outstanding = 0, arrears = 0;
  for (const p of periods) {
    const deadline = localDate(p.dueDate);
    if (deadline.startsWith(month)) {
      due += p.amount;
      outstanding += p.balance;
    }
    if (deadline <= today && localDate(p.startDate) <= today) arrears += p.balance;
  }
  const receipts = contracts.flatMap(c => c.paymentRecords || [])
    .filter(p => p.isConfirmed && p.paymentDate <= today && p.paymentDate.startsWith(year));
  const income = receipts.reduce((sum, r) => sum + r.amount, 0);
  const received = receipts.filter(p => p.paymentDate.startsWith(month)).reduce((sum, r) => sum + r.amount, 0);
  const inYear = (value?: string) => value && value.startsWith(year) && value <= today;
  const purchases = assets.filter(a => inYear(a.purchaseDate)).reduce((sum, a) => sum + a.purchasePrice, 0);
  const repairs = properties.flatMap(p => p.repairHistory || []).filter(r => inYear(r.completionDate))
    .reduce((sum, r) => sum + r.cost, 0) + requests
    .filter(r => r.status === RepairRequestStatus.COMPLETED && inYear(r.resolutionDetails?.completionDate))
    .reduce((sum, r) => sum + (r.resolutionDetails?.cost ?? 0), 0);
  return {
    leases, vacant, assets, requests, due, received, outstanding, arrears,
    income, repairs, purchases, net: income - repairs - purchases,
    cost: assets.reduce((sum, asset) => sum + asset.purchasePrice, 0),
    expiring: assets.filter(a => getWarrantyStatus(a, date) === 'expiring'),
    held: contracts.reduce((sum, c) => sum + (c.deposit || 0) - (c.depositReturned || 0), 0),
  };
}

import { ledger } from './finance.ts';
import { heldDeposit } from './leases.ts';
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
  const rentable = properties.filter(p=>!p.finance?.status || p.finance.status === '出租用' || occupied.has(p.id)).length;
  const vacant = properties.filter(p => !occupied.has(p.id) && (!p.finance?.status || p.finance.status==='出租用')).length;
  const assets = data.individualAssets.filter(a=>matches(a) && (!a.retired || a.retired > today));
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
  const entries = ledger(data, year, propertyId, today);
  const income = entries.reduce((s,r)=>s+r.income,0);
  const received = entries.filter(r=>r.date.startsWith(month)).reduce((s,r)=>s+r.income,0);
  const offsets = entries.filter(r=>r.date.startsWith(month) && r.category==='押金抵租').reduce((s,r)=>s+r.income,0);
  const purchases = entries.filter(r=>r.category==='購入設備').reduce((s,r)=>s+r.expense,0);
  const repairs = entries.filter(r=>r.category==='自行維修' || r.category==='報修').reduce((s,r)=>s+r.expense,0);
  const costs = entries.reduce((s,r)=>s+r.expense,0);
  const other = costs - purchases - repairs;
  return {
    leases, vacant, assets, requests, due, received, offsets, outstanding, arrears,
    income, repairs, purchases, other, rentable, net: income - costs,
    cost: assets.reduce((sum, asset) => sum + asset.purchasePrice, 0),
    expiring: assets.filter(a => getWarrantyStatus(a, date) === 'expiring'),
    held: contracts.reduce((sum, c) => sum + heldDeposit(c), 0),
  };
}

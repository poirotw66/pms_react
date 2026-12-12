import { Contract, PaymentCycle, PaymentRecord } from '../types.ts';
import { addMonths, daysBetween, isDate, localDate, startOfDay } from './dates.ts';

export interface RentPeriod {
  periodNumber: number;
  startDate: Date;
  endDate: Date;
  dueDate: Date;
  amount: number;
  balance: number;
  isPaid: boolean;
  allocations: { payment: PaymentRecord; amount: number }[];
  matchedPaymentId?: string;
}

export interface ContractStatus {
  label: string;
  badge: string;
}

const cycleMonths = {
  [PaymentCycle.MONTHLY]: 1,
  [PaymentCycle.QUARTERLY]: 3,
  [PaymentCycle.SEMIANNUALLY]: 6,
  [PaymentCycle.ANNUALLY]: 12,
};

export function hasMissingAnnualSchedule(contract: Contract) {
  return contract.paymentCycle === PaymentCycle.ANNUALLY &&
    !contract.annualPaymentDates?.some(item => isDate(item.date) && item.amount > 0);
}

export function rateAt(contract: Contract, date: string) {
  return (contract.rates ?? []).reduce((amount, change) =>
    change.date <= date ? change.amount : amount, contract.rentAmount);
}

function schedule(contract: Contract): RentPeriod[] {
  const { startDate, endDate, rentAmount, paymentCycle } = contract;
  if (!isDate(startDate) || !isDate(endDate) || endDate < startDate || !(rentAmount > 0)) return [];
  const start = startOfDay(startDate);
  const end = startOfDay(endDate);
  const periods: RentPeriod[] = [];
  const append = (startDate: Date, endDate: Date, dueDate: Date, amount: number) => {
    periods.push({ periodNumber: periods.length + 1, startDate, endDate, dueDate,
      amount, balance: amount, isPaid: false, allocations: [] });
  };
  if (paymentCycle === PaymentCycle.ANNUALLY) {
    const items = (contract.annualPaymentDates ?? []).filter(item => isDate(item.date) && item.amount > 0);
    for (const item of items.sort((a, b) => a.date.localeCompare(b.date))) {
      append(start, end, startOfDay(item.date), item.amount);
    }
    return periods;
  }

  // Always anchor to the original day, so a short February cannot move March's boundary.
  const step = cycleMonths[paymentCycle] ?? 1;
  for (let offset = 0; offset < 1200; offset += step) {
    const first = addMonths(start, offset);
    if (first > end) break;
    const next = addMonths(start, offset + step);
    const last = new Date(Math.min(end.getTime(), new Date(next.getFullYear(), next.getMonth(), next.getDate() - 1).getTime()));
    const due = addMonths(first, 0, contract.paymentDueDay || 1);
    let amount = 0;
    for (let i = offset; i < offset + step; i++) {
      const from = addMonths(start, i);
      if (from > last) break;
      const until = addMonths(start, i + 1);
      amount += rateAt(contract, localDate(from)) * Math.min(1, (daysBetween(from, last) + 1) / daysBetween(from, until));
    }
    append(first, last, due < first ? first : due > last ? last : due, Math.round(amount));
  }
  return periods;
}

export function calculateRentPeriods(contract: Contract, referenceDate = new Date()): RentPeriod[] {
  const periods = schedule(contract);
  const today = startOfDay(referenceDate);
  const annual = contract.paymentCycle === PaymentCycle.ANNUALLY;
  const payments = (contract.paymentRecords || [])
    .filter(p => p.isConfirmed && Number.isFinite(p.amount) && p.amount > 0 && isDate(p.paymentDate) && startOfDay(p.paymentDate) <= today)
    .sort((a, b) => Number(!!a.depositOffset) - Number(!!b.depositOffset) || Number(!!b.periodNumber) - Number(!!a.periodNumber) || a.paymentDate.localeCompare(b.paymentDate));
  const used = new Set<string>();
  for (const payment of payments) {
    if (used.has(payment.id)) continue;
    used.add(payment.id);
    const date = startOfDay(payment.paymentDate);
    const current = periods.find(p => p.startDate <= date && date <= p.endDate);
    const targets = payment.periodNumber
      ? periods.filter(p => p.periodNumber === payment.periodNumber)
      : annual
        ? periods.filter(p => Math.abs(daysBetween(date, p.dueDate)) <= 30)
          .sort((a, b) => Math.abs(daysBetween(date, a.dueDate)) - Math.abs(daysBetween(date, b.dueDate)))
        : current ? [current, ...periods.filter(p => p !== current)] : periods;
    let remaining = payment.amount;
    for (const period of targets) {
      if (!remaining) break;
      if (period.balance <= 0) continue;
      const amount = Math.min(period.balance, remaining);
      period.allocations.push({ payment, amount });
      period.matchedPaymentId ??= payment.id;
      period.balance -= amount;
      period.isPaid = period.balance === 0;
      remaining -= amount;
      if (remaining === 1 && period.isPaid && payment.amount > 1) break;
    }
  }
  return periods;
}

export function autoMatchBackPayments(contract: Contract, payment: PaymentRecord, referenceDate = new Date()) {
  if (contract.paymentCycle === PaymentCycle.ANNUALLY || !payment.isConfirmed) return [];
  return calculateRentPeriods(contract, referenceDate).filter(period =>
    period.endDate < startOfDay(payment.paymentDate) && period.allocations.some(a => a.payment.id === payment.id));
}

export function hasPaymentAmountMismatch(contract: Contract, referenceDate = new Date(), periods = calculateRentPeriods(contract, referenceDate)): boolean {
  const payments = (contract.paymentRecords || []).filter(p => p.isConfirmed && startOfDay(p.paymentDate) <= startOfDay(referenceDate));
  if (!payments.length) return false;
  const paid = payments.reduce((sum, p) => sum + p.amount, 0);
  if (hasMissingAnnualSchedule(contract)) {
    return Math.abs(paid - contract.rentAmount * (contract.annualDiscount ? 11.5 : 12)) > 1;
  }
  const applied = periods.reduce((sum, p) => sum + p.amount - p.balance, 0);
  return payments.some(p => !Number.isFinite(p.amount) || p.amount <= 0) || paid - applied > 1;
}

export function isContractExpiringSoon(endDate: string, referenceDate = new Date()): boolean {
  const days = daysBetween(referenceDate, startOfDay(endDate));
  return days >= 0 && days <= 30;
}

export function isContractExpired(contract: Contract, referenceDate = new Date()) {
  return startOfDay(referenceDate) > startOfDay(contract.endDate);
}

export function isContractActive(contract: Contract, referenceDate = new Date()) {
  const today = startOfDay(referenceDate);
  return startOfDay(contract.startDate) <= today && today <= startOfDay(contract.endDate);
}

export function getOverduePeriods(contract: Contract, referenceDate = new Date()): RentPeriod[] {
  const today = startOfDay(referenceDate);
  return calculateRentPeriods(contract, today).filter(p => p.balance > 0 && p.startDate <= today && p.dueDate <= today);
}

export function getContractStatus(contract: Contract, referenceDate = new Date()): ContractStatus {
  const today = startOfDay(referenceDate);
  if (isContractExpired(contract, today)) return { label: '已到期', badge: 'badge-danger' };
  if (!isContractActive(contract, today)) return { label: '未起租', badge: 'badge-info' };
  if (isContractExpiringSoon(contract.endDate, today)) return { label: '即將到期', badge: 'badge-warning' };
  const periods = calculateRentPeriods(contract, today);
  if (hasPaymentAmountMismatch(contract, today, periods)) return { label: '款項異常', badge: 'badge-danger' };
  if (hasMissingAnnualSchedule(contract)) {
    return { label: contract.paymentRecords?.some(p => p.isConfirmed) ? '未設排程' : '待收款', badge: 'badge-warning' };
  }
  if (periods.some(p => p.allocations.length > 0 && !p.isPaid)) return { label: '部分收款', badge: 'badge-warning' };
  if (periods.some(p => p.balance > 0 && p.dueDate <= today)) return { label: '待收款', badge: 'badge-warning' };
  if (periods.some(p => p.balance > 0 && p.dueDate > today && p.startDate <= today)) return { label: '未到時間', badge: 'badge-info' };
  return { label: '正常', badge: 'badge-success' };
}

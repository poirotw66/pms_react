import { describe, expect, it } from 'vitest';
import { PaymentCycle, type Contract, type PaymentRecord, RepairRequestStatus } from '../types.ts';
import { calculateRentPeriods, getOverduePeriods, hasPaymentAmountMismatch } from './rentPeriods.ts';
import { duplicateReceipts, recordPayment } from './payments.ts';
import { localDate, startOfDay } from './dates.ts';
import { summarize } from './portfolio.ts';
import { getWarrantyStatus, warrantyEnd } from './warranty.ts';
import { emptyBackupData } from '../services/backup.ts';

const base: Contract = {
  id: 'a', contractInternalId: 'A', tenantId: 't', propertyId: 'p', startDate: '2026-01-01',
  endDate: '2026-12-31', rentAmount: 10000, paymentCycle: PaymentCycle.MONTHLY,
  paymentDueDay: 10, paymentRecords: [],
};
const pay = (amount: number, date = '2026-01-10', id = 'r'): PaymentRecord =>
  ({ id, paymentDate: date, method: 'transfer', isConfirmed: true, amount });
const april = startOfDay('2026-04-12');

describe('ledger integrity', () => {
  it('isolates a new receipt even if two leases share their default array', () => {
    const second = { ...base, id: 'b' };
    const first = recordPayment(base, { ...pay(3000), isConfirmed: false });
    expect(second.paymentRecords).toHaveLength(0);
    expect(calculateRentPeriods(first, april)[0].balance).toBe(10000);
    expect(calculateRentPeriods(recordPayment(first, pay(3000)), april)[0].balance).toBe(7000);
    expect(duplicateReceipts([first, recordPayment(second, pay(3000))])).toEqual(new Set(['r']));
  });
  it.each([0, -100, NaN, Infinity, 0.1])('rejects invalid amount %s', amount => {
    expect(() => recordPayment(base, pay(amount))).toThrow();
  });
  it.each([[PaymentCycle.QUARTERLY, 30000], [PaymentCycle.SEMIANNUALLY, 60000]] as const)(
    'charges a full %s period only on the configured day', (paymentCycle, amount) => {
      const contract = { ...base, paymentCycle };
      expect(getOverduePeriods(contract, startOfDay('2026-01-09'))).toHaveLength(0);
      expect(getOverduePeriods(contract, startOfDay('2026-01-10'))[0].balance).toBe(amount);
      expect(calculateRentPeriods(contract, april).reduce((sum, p) => sum + p.amount, 0)).toBe(120000);
    });
  it('does not write off a missing quarter or flag two correctly paid quarters', () => {
    const second = recordPayment({ ...base, paymentCycle: PaymentCycle.QUARTERLY }, pay(30000, '2026-04-10'));
    expect(getOverduePeriods(second, april).map(p => p.balance)).toEqual([30000]);
    const both = recordPayment(second, pay(30000, '2026-01-10', 'other'));
    expect(getOverduePeriods(both, april)).toEqual([]);
    expect(hasPaymentAmountMismatch(both, april)).toBe(false);
  });
  it('aggregates partial receipts and caps any manual allocation at its period', () => {
    const first = recordPayment(base, pay(3000));
    const combined = recordPayment(first, { ...pay(7000, '2026-03-01', 'late'), periodNumber: 1 });
    expect(calculateRentPeriods(combined, april)[0].balance).toBe(0);
    expect(hasPaymentAmountMismatch(combined, april)).toBe(false);
    const pinned = recordPayment(base, { ...pay(20000), periodNumber: 2 });
    expect(calculateRentPeriods(pinned, april).slice(0, 2).map(p => p.balance)).toEqual([10000, 0]);
    expect(hasPaymentAmountMismatch(pinned, april)).toBe(true);
  });
  it('honors a midmonth anniversary and prorates a final partial month', () => {
    const mid = { ...base, startDate: '2026-01-15', endDate: '2027-01-14' };
    const periods = calculateRentPeriods(mid, april);
    expect(periods).toHaveLength(12);
    expect(localDate(periods[0].dueDate)).toBe(mid.startDate);
    expect(localDate(periods[1].startDate)).toBe('2026-02-15');
    expect(periods.reduce((s, p) => s + p.amount, 0)).toBe(120000);
    expect(calculateRentPeriods({ ...base, endDate: '2026-01-15' })[0].amount).toBe(4839);
  });
  it('keeps past debts visible and ignores future receipts and leases', () => {
    const ended = { ...base, endDate: '2026-01-31' };
    expect(getOverduePeriods(ended, april)).toHaveLength(1);
    expect(getOverduePeriods(recordPayment(ended, pay(10000, '2026-05-01')), april)).toHaveLength(1);
    expect(getOverduePeriods(recordPayment(ended, pay(10000, '2026-03-01')), april)).toHaveLength(0);
    expect(summarize({ ...emptyBackupData(), contracts: [ended, { ...base, startDate: '2026-05-01' }] }, april).leases).toEqual([]);
  });
  it('separates actual receipts from current bills and completed costs', () => {
    const data = emptyBackupData();
    data.contracts = [recordPayment({ ...base, deposit: 20000, depositReturned: 1000 }, pay(23000, '2026-04-11'))];
    data.repairRequests = [{ id: 'm', propertyId: 'p', tenantId: 't', description: 'A', requestDate: '2026-01-02',
      status: RepairRequestStatus.COMPLETED, resolutionDetails: { method: 'fix', cost: 600, completionDate: '2026-01-03' } }];
    expect(summarize(data, april, 'p')).toMatchObject({ held: 19000, received: 23000, due: 10000, outstanding: 0, arrears: 17000, net: 22400 });
    data.repairRequests[0].status = RepairRequestStatus.IN_PROGRESS;
    expect(summarize(data, april, 'p').repairs).toBe(600);
    data.repairRequests[0].paidDate = '';
    expect(summarize(data, april, 'p').repairs).toBe(0);
  });
});

describe('warranty dates', () => {
  const asset = { purchaseDate: '2020-02-29', warrantyPeriod: '3年' };
  it('clamps leap-day anniversaries and keeps the final day covered', () => {
    expect(warrantyEnd(asset)).toBe('2023-02-28');
    expect(getWarrantyStatus(asset, startOfDay('2023-02-28'))).toBe('expiring');
    expect(getWarrantyStatus(asset, april)).toBe('expired');
  });
  it('supports durations without guessing malformed dates', () => {
    expect(warrantyEnd({ ...asset, warrantyPeriod: '1年半' })).toBe('2021-08-29');
    expect(warrantyEnd({ ...asset, warrantyPeriod: '6 個月' })).toBe('2020-08-29');
    expect(getWarrantyStatus({ ...asset, warrantyPeriod: '2026-02-31' }, april)).toBe('unknown');
  });
});

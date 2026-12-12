import { describe, expect, it } from 'vitest';
import { Contract, PaymentCycle } from '../types.ts';
import {
  annualIssue,
  editIssue,
  heldDeposit,
  removeReceipt,
  renew,
  settle,
  updateAnnualDefault,
} from './leases.ts';
import { calculateRentPeriods } from './rentPeriods.ts';
import { csv, instances, valuation } from './finance.ts';
import { emptyBackupData, parseBackup } from '../services/backup.ts';

const lease: Contract = {
  id: 'a',
  propertyId: 'p',
  tenantId: 't',
  contractInternalId: 'A',
  rentAmount: 10000,
  startDate: '2026-01-01',
  endDate: '2026-12-31',
  paymentCycle: PaymentCycle.MONTHLY,
  deposit: 30000,
  paymentRecords: [],
};
const annual = {
  ...lease,
  paymentCycle: PaymentCycle.ANNUALLY,
  annualPaymentDates: [{ date: lease.startDate, amount: 120000 }],
};
const receipt = { id: 'r', amount: 7000, paymentDate: '2026-01-05', method: 'test', isConfirmed: true };
const exit = { ...lease, endDate: '2026-01-31', paymentRecords: [receipt] };
const deductions = {
  date: '2026-02-01',
  rent: 3000,
  utilities: 1500,
  damage: 2000,
  refund: 23500,
  notes: 'meter and cleaning',
};
const today = '2026-07-01';
const property = {
  id: 'p',
  propertyInternalId: 'P',
  address: 'A',
  sizeInPings: 10,
  features: '',
  assetInventory: [],
  repairHistory: [],
};
const tenant = {
  id: 't',
  name: 'T',
  phone: '',
  idNumber: '',
  workDetails: { job: '', company: '', position: '' },
  emergencyContact: { name: '', phone: '', relationship: '' },
};
describe('lease lifecycle', () => {
  it('updates a generated annual payment when toggling the discount', () => {
    const next = updateAnnualDefault(annual, { ...annual, annualDiscount: true });
    expect(next.annualPaymentDates?.[0].amount).toBe(115000);
    expect(annualIssue(next)).toBe('');
    expect(editIssue(annual, next, today)).toBe('');
    const paid = { ...annual, paymentRecords: [{ ...receipt, amount: 120000 }] };
    expect(editIssue(paid, { ...next, paymentRecords: paid.paymentRecords }, today)).toBeTruthy();
    expect(annualIssue({ ...annual, annualDiscount: true })).toContain('115,000');
  });
  it('preserves manually split payments and rejects a missing installment or lease year', () => {
    const split = {
      ...annual,
      annualPaymentDates: [
        { date: lease.startDate, amount: 60000 },
        { date: today, amount: 60000 },
      ],
    };
    const next = updateAnnualDefault(split, { ...split, annualDiscount: true });
    expect(next.annualPaymentDates).toEqual(split.annualPaymentDates);
    expect(annualIssue(next)).toBeTruthy();
    expect(annualIssue({ ...annual, annualPaymentDates: split.annualPaymentDates.slice(0, 1) })).toBeTruthy();
    expect(annualIssue({ ...annual, endDate: '2027-12-31' })).toBeTruthy();
  });
  it('keeps historical charges while applying a new rate prospectively', () => {
    const next = { ...lease, rates: [{ date: today, amount: 11000 }] };
    expect(editIssue(lease, { ...lease, rentAmount: 11000 }, today)).toBeTruthy();
    expect(editIssue(lease, next, today)).toBe('');
    const periods = calculateRentPeriods(next);
    expect(periods.slice(5, 7).map((x) => x.amount)).toEqual([10000, 11000]);
    expect(periods.reduce((s, p) => s + p.amount, 0)).toBe(126000);
  });
  it('prevents early termination that strands pinned or prepaid rent', () => {
    for (const r of [
      { ...receipt, periodNumber: 2 },
      { ...receipt, amount: 20000 },
    ]) {
      const c = { ...lease, paymentRecords: [r] };
      expect(editIssue(c, { ...c, endDate: exit.endDate }, today)).toBeTruthy();
    }
  });
  it('creates a new lease without copying historical payments or deposits', () => {
    expect(renew({ ...lease, paymentRecords: [receipt] })).toMatchObject({
      renewedFrom: 'a',
      startDate: '2027-01-01',
      endDate: '2027-12-31',
      deposit: 0,
      paymentRecords: [],
    });
  });
  it('retains voided payments for audit', () => {
    const cleaned = removeReceipt(exit, 'r', 'duplicate');
    expect(cleaned.paymentRecords).toEqual([]);
    expect(cleaned.removedPayments?.[0].record).toEqual(receipt);
  });
  it('applies a deposit offset once and protects settled payments', () => {
    const next = settle(exit, deductions, today);
    expect(heldDeposit(next)).toBe(0);
    expect(calculateRentPeriods(next)[0].balance).toBe(0);
    expect(() => removeReceipt(next, 'r', 'duplicate')).toThrow();
    expect(() => settle(next, deductions, today)).toThrow();
    const data = { ...emptyBackupData(), properties: [property], tenants: [tenant], contracts: [next] };
    expect(parseBackup(JSON.stringify(data))).toEqual(data);
    next.settlement!.damage++;
    expect(() => parseBackup(JSON.stringify(data))).toThrow();
  });
  it('rejects invalid checkout deductions, pending receipts and premature settlement', () => {
    expect(() => settle(exit, { ...deductions, refund: 0 }, today)).toThrow();
    expect(() => settle(exit, { ...deductions, rent: 4000, refund: 22500 }, today)).toThrow();
    expect(() =>
      settle({ ...exit, paymentRecords: [{ ...receipt, isConfirmed: false }] }, deductions, today),
    ).toThrow();
    expect(() => settle(lease, deductions, today)).toThrow();
  });
});
describe('property finances', () => {
  it('keeps month-end recurring charges anchored and excludes future dates', () => {
    const x = { id: 'x', category: 'bill', date: '2026-01-31', through: '2026-04-30', amount: 200 };
    expect(instances(x, '2026', '2026-04-05')).toEqual(['2026-01-31', '2026-02-28', '2026-03-31']);
  });
  it('excludes unvalued and sold property from the equity calculation', () => {
    expect(
      valuation([
        property,
        { ...property, finance: { value: 900, principal: 300 } },
        { ...property, finance: { value: 1000, principal: 100, status: '已出售' } },
      ]),
    ).toMatchObject({ equity: 600, missing: 1 });
  });
  it('escapes formulas and quotes in CSV text', () => {
    expect(csv([['=1+1', 'a"b', 100]])).toContain(`"'=1+1","a""b","100"`);
  });
  it('accepts legacy inventory text in complete backups', () => {
    expect(
      parseBackup(
        JSON.stringify({ ...emptyBackupData(), properties: [{ ...property, assetInventory: 'AC' }] }),
      ).properties[0].assetInventory,
    ).toEqual(['AC']);
  });
});

import { describe, it, expect } from 'vitest';
import { collections, selectRows, sumBalances } from './collections.ts';
import { emptyBackupData } from '../services/backup.ts';
import { PaymentCycle } from '../types.ts';
import { monthlyTotals } from './performance.ts';

function sample() {
  const data = emptyBackupData();
  for (const [i, rent] of [1000, 2300, 1200].entries()) {
    const id = String(i);
    data.properties.push({
      id,
      propertyInternalId: 'A-' + id,
      address: 'Street ' + id,
      sizeInPings: 15,
      assetInventory: [],
      features: '',
      repairHistory: [],
    });
    data.tenants.push({
      id,
      name: 'Tenant ' + id,
      phone: '',
      idNumber: '',
      workDetails: { job: '', company: '', position: '' },
      emergencyContact: { name: '', phone: '', relationship: '' },
    });
    data.contracts.push({
      id,
      propertyId: id,
      tenantId: id,
      contractInternalId: 'L-' + id,
      startDate: '2026-01-01',
      endDate: '2026-03-31',
      rentAmount: rent,
      paymentDueDay: [1, 13, 15][i],
      paymentCycle: PaymentCycle.MONTHLY,
      paymentRecords: [],
    });
  }
  return data;
}

describe('rent dashboard', () => {
  it('keeps previous balances, overdue amounts, today and future separate', () => {
    const result = collections(sample(), '2026-02', '2026-02-13');
    expect(result).toMatchObject({ due: 4500, balance: 4500, late: 1000, rate: 0 });
    expect(sumBalances(result.groups.往期欠租)).toBe(4500);
    expect(result.groups.今日.map((r) => r.code)).toEqual(['A-1']);
    expect(result.groups.逾期[0].days).toBe(-12);
    expect(result.groups.待收).toHaveLength(3);
  });
  it('separates receipts by payment date from rent allocation and excludes unconfirmed payments', () => {
    const data = sample();
    data.contracts[0].paymentRecords = [
      {
        id: 'early',
        paymentDate: '2026-01-29',
        amount: 400,
        periodNumber: 2,
        isConfirmed: true,
        method: 'cash',
      },
      {
        id: 'pending',
        paymentDate: '2026-02-01',
        amount: 600,
        periodNumber: 2,
        isConfirmed: false,
        method: 'cash',
      },
      {
        id: 'late',
        paymentDate: '2026-02-02',
        amount: 1000,
        periodNumber: 1,
        isConfirmed: true,
        method: 'cash',
      },
    ];
    const result = collections(data, '2026-02', '2026-02-13');
    expect(result).toMatchObject({ covered: 400, balance: 4100, late: 600, cash: 1000 });
    expect(result.rate).toBeCloseTo(400 / 4500);
    expect(sumBalances(result.groups.往期欠租)).toBe(3500);
  });
  it('supports search and sorting without changing the data or global totals', () => {
    const result = collections(sample(), '2026-01', '2026-01-13');
    const rows = result.groups.待收;
    expect(selectRows(rows, '', 'amount').map((r) => r.code)).toEqual(['A-1', 'A-2', 'A-0']);
    for (const term of ['a-1', 'TENANT 1', 'Street 1', 'L-1'])
      expect(selectRows(rows, term, 'due').map((r) => r.code)).toEqual(['A-1']);
    expect(result.balance).toBe(4500);
    expect(rows[0].code).toBe('A-0');
  });
  it('routes duplicate payments to review and keeps empty properties visible under all', () => {
    const data = sample();
    data.contracts.pop();
    for (const c of data.contracts)
      c.paymentRecords = [
        {
          id: 'same',
          paymentDate: '2026-01-01',
          amount: c.rentAmount,
          isConfirmed: true,
          periodNumber: 1,
          method: 'cash',
        },
      ];
    const result = collections(data, '2026-01', '2026-01-13');
    expect(result.groups.待收.every((r) => r.review)).toBe(true);
    expect(result.groups.已收齊).toHaveLength(0);
    expect(result.groups.全部.map((r) => r.status)).toEqual(['待核對', '待核對', '空置']);
  });
  it('keeps expired leases collectible when no current rent is due', () => {
    const result = collections(sample(), '2026-04', '2026-04-13');
    expect(result.rate).toBeNull();
    expect(result.groups.往期欠租).toHaveLength(9);
    expect(result.groups.待收).toHaveLength(0);
  });
  it('charts twelve months including negative cash and non-cash deposit offsets', () => {
    const rows = monthlyTotals(
      [
        { propertyId: 'p', category: '押金抵租', income: 500, expense: 0, date: '2026-02-01', note: '' },
        { propertyId: 'p', category: '管理費', income: 0, expense: 300, date: '2026-02-02', note: '' },
      ],
      '2026',
    );
    expect(rows).toHaveLength(12);
    expect(rows[1]).toMatchObject({ month: '2026-02', net: 200, cash: -300 });
    expect(rows[0].cash).toBe(0);
  });
});

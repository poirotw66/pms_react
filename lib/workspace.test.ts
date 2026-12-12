import { applyDelta, makeDelta } from './delta.ts';
import { describe, expect, it } from 'vitest';
import { emptyBackupData } from '../services/backup.ts';
import { attachmentSchema, validateData } from '../services/validate.ts';
import { PaymentCycle } from '../types.ts';
import { reconcile, restoreRow } from './reconcile.ts';
import { annualRows, performance } from './performance.ts';
import { ledger } from './finance.ts';
import { dashboardTasks, taxTasks } from './tasks.ts';
import { searchRecords } from './search.ts';
import { receiptPdf } from './receipt.ts';

function example() {
  const data = emptyBackupData();
  data.tenants.push({
    id: 't',
    name: 'Tenant',
    phone: '0900-000-111',
    idNumber: '',
    workDetails: { job: '', company: '', position: '' },
    emergencyContact: { name: '', relationship: '', phone: '' },
  });
  data.properties.push({
    id: 'p',
    propertyInternalId: 'A-1',
    address: 'Test Road',
    sizeInPings: 10,
    features: '',
    assetInventory: [],
    repairHistory: [],
    finance: {
      price: 100000,
      value: 120000,
      purchased: '2026-01-01',
      houseTaxDue: '2026-02-01',
      landTaxDue: '2026-11-01',
    },
  });
  data.contracts.push({
    id: 'c/1',
    contractInternalId: 'L-1',
    tenantId: 't',
    propertyId: 'p',
    startDate: '2026-01-01',
    endDate: '2026-03-31',
    rentAmount: 1000,
    paymentCycle: PaymentCycle.MONTHLY,
    paymentRecords: [],
  });
  return validateData(data);
}
describe('concurrent editing and recovery', () => {
  it('transfers only changed records and reconstructs ordered membership', () => {
    const base = example(),
      draft = example();
    draft.contracts[0].rentAmount = 555;
    const patch = makeDelta(base, draft);
    expect(JSON.parse(JSON.stringify(patch.tables))).toEqual({ contracts: { rows: draft.contracts } });
    expect(applyDelta(base, patch.tables)).toEqual(draft);
    draft.contracts = [];
    expect(applyDelta(base, makeDelta(base, draft).tables)).toEqual(draft);
    expect(() => applyDelta(base, { contracts: { order: ['missing'], rows: [] } })).toThrow();
    expect(() => applyDelta(base, { contracts: { order: ['c/1', 'c/1'], rows: [] } })).toThrow();
  });
  it('combines unrelated changes without duplicating a retried edit', () => {
    const base = example(),
      draft = example(),
      cloud = example();
    draft.contracts[0].rentAmount = 900;
    cloud.tenants[0].name = 'Revised';
    const merged = reconcile(base, draft, cloud);
    expect(merged.conflicts).toEqual([]);
    expect(merged.pending).toEqual(['contracts']);
    expect(merged.data.tenants).toEqual(cloud.tenants);
    expect(merged.data.contracts).toEqual(draft.contracts);
    expect(reconcile(base, draft, merged.data).pending).toEqual([]);
  });
  it('retains both versions of competing updates and handles a remote deletion', () => {
    const base = example(),
      draft = example(),
      cloud = example();
    draft.contracts[0].rentAmount = 950;
    cloud.contracts[0].rentAmount = 980;
    expect(reconcile(base, draft, cloud).conflicts[0]).toMatchObject({
      mine: { rentAmount: 950 },
      theirs: { rentAmount: 980 },
    });
    cloud.contracts = [];
    expect(reconcile(base, draft, cloud, ['theirs']).data).toEqual(cloud);
    expect(reconcile(base, draft, cloud, ['mine']).data).toEqual(draft);
    const change = {
      table: 'contracts',
      action: 'delete',
      id: 'c/1',
      removed: base.contracts[0],
      fields: [],
    } as const;
    const restore = () => restoreRow(cloud, { ...change, fields: [] });
    expect(restore()).toEqual(base);
    expect(() => restoreRow(base, { ...change, fields: [] })).toThrow();
    cloud.tenants = [];
    expect(restore).toThrow();
  });
});
describe('rental operations', () => {
  it('counts the next 30 days separately from overdue rent and honors recorded taxes', () => {
    const data = example();
    const date = new Date(2026, 0, 2);
    const { tasks, upcoming } = dashboardTasks(data, date);
    expect(upcoming).toBe(1000);
    expect(tasks[0]).toMatchObject({ category: '租金逾期', days: -1 });
    expect(taxTasks(data, date).map((t) => t.category)).toEqual(['房屋稅']);
    data.properties[0].expenses = [{ id: 'x', category: '房屋稅', date: '2026-01-03', amount: 5 }];
    expect(taxTasks(data, date)).toHaveLength(1);
    expect(taxTasks(data, new Date(2026, 0, 4))).toHaveLength(0);
    expect(
      dashboardTasks(data, new Date(2026, 1, 1)).tasks.some((t) => t.category === '租金到期' && t.days === 0),
    ).toBe(true);
  });
  it('tracks unreturned deposits, warranties and renewals', () => {
    const data = example();
    data.contracts[0].deposit = 500;
    data.individualAssets.push({
      id: 'a',
      propertyId: 'p',
      purchaseDate: '2025-04-20',
      purchasePrice: 50,
      vendorNamePhone: '',
      nameBrandModel: 'Device',
      warrantyPeriod: '1年',
    });
    const categories = dashboardTasks(data, new Date(2026, 3, 1)).tasks.map((t) => t.category);
    expect(categories).toContain('保固到期');
    expect(categories).toContain('押金待退');
    data.contracts.push({
      ...data.contracts[0],
      id: 'new',
      startDate: '2026-04-01',
      endDate: '2027-03-31',
      renewedFrom: 'c/1',
    });
    expect(dashboardTasks(data, new Date(2026, 2, 1)).tasks.some((t) => t.category === '租約到期')).toBe(
      false,
    );
  });
  it('separates cash, operating revenue, mortgage and equity, and deduplicates occupied days', () => {
    const data = example();
    const p = data.properties[0];
    data.contracts.push({ ...data.contracts[0], id: 'second', paymentRecords: [] });
    data.contracts[0].paymentRecords = [
      { id: 'p1', amount: 1000, method: 'cash', paymentDate: '2026-01-05', isConfirmed: true },
      {
        id: 'p2',
        amount: 100,
        method: 'offset',
        depositOffset: true,
        paymentDate: '2026-02-05',
        isConfirmed: true,
      },
    ];
    p.expenses = [
      { id: 'e1', category: '貸款本金', amount: 200, date: '2026-01-15' },
      { id: 'e2', category: '貸款利息', amount: 20, date: '2026-01-15' },
    ];
    p.repairHistory = [
      {
        id: 'r',
        requestDate: '2026-02-01',
        completionDate: '2026-02-02',
        vendorStaff: '',
        itemDescription: 'test',
        cost: 110,
      },
    ];
    const [result] = performance(data, '2026', '', '2026-04-10');
    expect(result).toMatchObject({
      cash: 670,
      net: 770,
      operating: 990,
      repairShare: 0.1,
      roi: 0.2097,
      netYield: 0.0099,
      loss: 329,
    });
    expect(result.vacancy).toBeCloseTo(0.1);
    expect(annualRows(ledger(data, '2026', '', '2026-04-10'), '2026')[13]).toEqual([
      '2026 合計',
      1100,
      100,
      330,
      110,
      200,
      20,
      770,
      670,
    ]);
    p.finance = undefined;
    expect(performance(data, '2026')[0]).toMatchObject({
      netYield: undefined,
      roi: undefined,
      vacancy: undefined,
    });
  });
  it('normalizes telephone searches and encodes detail routes', () => {
    const data = example();
    expect(searchRecords(data, '０９０００００１１１').map((r) => r.path)).toEqual([
      '/tenants?view=t',
      '/contracts?view=c%2F1',
    ]);
    expect(searchRecords(data, 'road')).toHaveLength(2);
    expect(searchRecords(data, 'l1')).toHaveLength(1);
    expect(searchRecords(data, '')).toHaveLength(0);
  });
  it('only accepts named HTTPS attachment links', () => {
    for (const url of [
      'data:,ok',
      'file:///tmp/a',
      'http://example.invalid',
      'javascript:void(0)',
      'https://user@host.invalid',
    ]) {
      expect(attachmentSchema.safeParse({ name: 'PDF', url }).success).toBe(false);
    }
    expect(attachmentSchema.safeParse({ name: 'PDF', url: 'https://example.invalid/a.pdf' }).success).toBe(
      true,
    );
  });
  it('writes correct PDF cross-reference byte offsets', async () => {
    const file = receiptPdf(new Uint8Array([0xff, 0xd8, 0, 0xff, 0xd9]));
    const raw = Buffer.from(await file.arrayBuffer()).toString('latin1');
    const index = Number(raw.split('startxref\n')[1].split('\n')[0]);
    expect(raw.slice(index, index + 4)).toBe('xref');
    const refs = raw.slice(index).split('\n').slice(3, 8);
    refs.forEach((ref, i) =>
      expect(raw.slice(Number(ref.slice(0, 10)))).toMatch(new RegExp('^' + (i + 1) + ' 0 obj')),
    );
  });
});

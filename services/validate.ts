import { z } from 'zod';
import { PaymentCycle, RepairRequestStatus } from '../types.ts';
import type { BackupData } from './backup.ts';

const text = z.string();
const id = text.min(1);
const amount = z.number().nonnegative();
const date = z.iso.date();
const optionalDate = z.union([date, z.literal('')]).optional();
const unique = <T extends z.ZodType<{ id: string }>>(schema: T) =>
  z.array(schema).refine(rows => new Set(rows.map(row => row.id)).size === rows.length);

// Apps Script V8 does not expose the browser URL constructor.
const https = text.regex(/^https:\/\/[a-z0-9.-]+(?::[0-9]+)?(?:[/?#][^\s\\]*)?$/i)
  .refine(value => {
    if (typeof URL === 'undefined') return true;
    try { return new URL(value).protocol === 'https:'; } catch { return false; }
  });
const evidence = z.union([z.literal(''), typeof URL === 'undefined' ? text.regex(/^https:\/\/[^\s/]+/i) : z.url({protocol:/^https$/})]).optional();
export const attachmentSchema = z.object({ name: text.trim().min(1).max(100), url: https.max(2048) });
const attachments = z.array(attachmentSchema).max(12).optional();
const payment = z.looseObject({
  id, attachments, paymentDate: date, amount: z.number().positive(), method: text,
  isConfirmed: z.boolean(), periodNumber: z.int().positive().optional(), depositOffset:z.boolean().optional(),
});
const tables = z.object({
  tenants: unique(z.looseObject({
    id, name: id, phone: text, idNumber: text.default(''),
    workDetails: z.looseObject({ job: text, company: text, position: text }),
    emergencyContact: z.looseObject({ name: text, phone: text, relationship: text }),
  })),
  properties: unique(z.looseObject({
    id, address: id, propertyInternalId: id, sizeInPings: amount, features: text,
    assetInventory: z.union([z.array(text), text.transform(value=>[value])]),
    finance: z.looseObject({
      houseTaxDue:optionalDate, landTaxDue:optionalDate, purchased:optionalDate, valued:optionalDate, built:optionalDate, price:amount.optional(), value:amount.optional(),
      principal:amount.optional(), rate:amount.optional(), installment:amount.optional(), bank:text.optional(),
      status:text.optional(), layout:text.optional(), floor:text.optional(),
    }).optional(),
    expenses: unique(z.looseObject({
      id, date, category:id, note:text.optional(), amount:z.int().positive(), through:date.optional(),
    }).refine(x=>!x.through || x.through>=x.date)).optional(),
    repairHistory: unique(z.looseObject({
      id, attachments, requestDate: date, itemDescription: id, vendorStaff: text, cost: amount,
      completionDate: z.union([date, z.literal('')]), notes: text.optional(),
    })),
  })),
  contracts: unique(z.looseObject({
    id, propertyId: id, tenantId: id, attachments, contractInternalId: id, startDate: date, endDate: date,
    rentAmount: z.number().positive(), paymentCycle: z.enum(PaymentCycle),
    paymentDueDay: z.int().min(1).max(31).optional(), annualDiscount: z.boolean().optional(),
    annualPaymentDates: z.array(z.looseObject({ date, amount: z.number().positive() })).optional(),
    deposit: amount.optional(), depositReturned: amount.optional(),
    paymentRecords: unique(payment),
    renewedFrom:id.optional(), handover:text.optional(), evidence,
    rates:z.array(z.object({date,amount:z.int().positive()})).optional(),
    settlement:z.object({date,rent:amount,utilities:amount,damage:amount,refund:amount,notes:text,evidence}).optional(),
    removedPayments:z.array(z.object({record:payment,date,reason:text})).optional(),
  }).refine(c => {
    if (c.startDate>c.endDate || (c.depositReturned ?? 0) > (c.deposit ?? 0)) return false;
    if (c.rates?.some((r,i,list)=>r.date <= (list[i-1]?.date ?? c.startDate) || r.date>c.endDate)) return false;
    const s = c.settlement;
    const offsets = c.paymentRecords.filter(p=>p.depositOffset);
    if (!s) return !offsets.length;
    return s.date>=c.endDate && s.refund <= (c.depositReturned ?? 0) &&
      s.rent+s.utilities+s.damage+(c.depositReturned ?? 0)===(c.deposit ?? 0) &&
      offsets.every(p=>p.isConfirmed && p.paymentDate===s.date && p.periodNumber) &&
      offsets.reduce((sum,p)=>sum+p.amount,0)===s.rent;
  })),
  repairRequests: unique(z.looseObject({
    id, attachments, assetId: text.optional(), propertyId: id, tenantId: id, requestDate: date, description: id, status: z.enum(RepairRequestStatus),
    paidDate:optionalDate,
    resolutionDetails: z.looseObject({
      method: text, vendor: text.optional(), cost: amount.optional(), completionDate: optionalDate, notes: text.optional(),
    }).optional(),
  })),
  individualAssets: unique(z.looseObject({
    id, serialNumber: text.optional(), propertyId: id, nameBrandModel: id, purchaseDate: date, purchasePrice: amount,
    vendorNamePhone: text, warrantyPeriod: text,
    evidence, retired:optionalDate, retirementNote:text.optional(),
    transfers:z.array(z.object({date,from:id,to:id})).optional(),
  })),
  potentialTenants: unique(z.looseObject({
    id, name: id, phone: text, requirements: text, workInfo: text,
    expectedMoveInDate: optionalDate, viewingNotes: text.optional(), trackingStatus: text.optional(),
  })),
});

export function validateData(input: unknown): BackupData {
  const result = tables.safeParse(input);
  if (!result.success) {
    const path = result.error.issues[0].path.join('.');
    throw new Error(`備份缺少資料表、欄位格式不符或編號重複（${path}）。尚未覆蓋資料。`);
  }
  const data = result.data;
  const properties = new Set(data.properties.map(p => p.id));
  const tenants = new Set(data.tenants.map(t => t.id));
  if (data.individualAssets.some(a=>a.transfers?.some(t=>!properties.has(t.from) || !properties.has(t.to)))) {
    throw new Error('設備移轉紀錄找不到對應物件。');
  }
  const assetProperties = new Map(data.individualAssets.map(asset => [asset.id, asset.propertyId]));
  if (data.repairRequests.some(r => r.assetId && assetProperties.get(r.assetId) !== r.propertyId)) {
    throw new Error('報修設備與物件不相符。請先檢查備份。');
  }
  if ([...data.contracts, ...data.repairRequests].some(r => !properties.has(r.propertyId) || !tenants.has(r.tenantId))
      || data.individualAssets.some(a => !properties.has(a.propertyId))) {
    throw new Error('合約、報修或資產找不到對應的物件或承租人。請先檢查備份。');
  }
  return data;
}

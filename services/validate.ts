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

const tables = z.object({
  tenants: unique(z.looseObject({
    id, name: id, phone: text, idNumber: text.default(''),
    workDetails: z.looseObject({ job: text, company: text, position: text }),
    emergencyContact: z.looseObject({ name: text, phone: text, relationship: text }),
  })),
  properties: unique(z.looseObject({
    id, address: id, propertyInternalId: id, sizeInPings: amount, features: text,
    assetInventory: z.array(text),
    repairHistory: unique(z.looseObject({
      id, requestDate: date, itemDescription: id, vendorStaff: text, cost: amount,
      completionDate: z.union([date, z.literal('')]), notes: text.optional(),
    })),
  })),
  contracts: unique(z.looseObject({
    id, propertyId: id, tenantId: id, contractInternalId: id, startDate: date, endDate: date,
    rentAmount: z.number().positive(), paymentCycle: z.enum(PaymentCycle),
    paymentDueDay: z.int().min(1).max(31).optional(), annualDiscount: z.boolean().optional(),
    annualPaymentDates: z.array(z.looseObject({ date, amount: z.number().positive() })).optional(),
    deposit: amount.optional(), depositReturned: amount.optional(),
    paymentRecords: unique(z.looseObject({
      id, paymentDate: date, amount: z.number().positive(), method: text,
      isConfirmed: z.boolean(), periodNumber: z.int().positive().optional(),
    })),
  }).refine(c => c.startDate <= c.endDate && (c.depositReturned ?? 0) <= (c.deposit ?? 0))),
  repairRequests: unique(z.looseObject({
    id, assetId: text.optional(), propertyId: id, tenantId: id, requestDate: date, description: id, status: z.enum(RepairRequestStatus),
    resolutionDetails: z.looseObject({
      method: text, vendor: text.optional(), cost: amount.optional(), completionDate: optionalDate, notes: text.optional(),
    }).optional(),
  })),
  individualAssets: unique(z.looseObject({
    id, serialNumber: text.optional(), propertyId: id, nameBrandModel: id, purchaseDate: date, purchasePrice: amount,
    vendorNamePhone: text, warrantyPeriod: text,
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

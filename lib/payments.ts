import type { Contract, PaymentRecord } from '../types.ts';
import { isDate } from './dates.ts';

export function recordPayment(contract: Contract, payment: PaymentRecord): Contract {
  if (!isDate(payment.paymentDate) || !Number.isSafeInteger(payment.amount) || payment.amount <= 0) {
    throw new Error('請填寫有效收款日期和正整數金額。');
  }
  const records = contract.paymentRecords ?? [];
  const paymentRecords = records.some(r => r.id === payment.id)
    ? records.map(r => r.id === payment.id ? payment : r)
    : [...records, payment];
  return { ...contract, paymentRecords };
}

export function duplicateReceipts(contracts: Contract[]) {
  const ids = new Map<string, Set<string>>();
  for (const contract of contracts) {
    for (const record of contract.paymentRecords ?? []) {
      const owners = ids.get(record.id) ?? new Set<string>();
      owners.add(contract.id);
      ids.set(record.id, owners);
    }
  }
  return new Set([...ids].filter(([, owners]) => owners.size > 1).map(([id]) => id));
}

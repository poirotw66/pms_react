import { addMonths, daysBetween, isDate, localDate, startOfDay } from './dates.ts';
import type { IndividualAsset } from '../types.ts';

type WarrantySource = Pick<IndividualAsset, 'purchaseDate' | 'warrantyPeriod'>;

export function warrantyEnd(asset: WarrantySource): string | null {
  const value = asset.warrantyPeriod?.replace(/\s/g, '');
  if (isDate(value)) return value;
  if (!value || !isDate(asset.purchaseDate)) return null;
  const duration = /^(?:(\d+)年)?(?:(\d+)個?月|半)?$/.exec(value);
  if (!duration && value !== '半年') return null;
  const months = Number(duration?.[1] ?? 0) * 12 + Number(duration?.[2] ?? 0) + (value.includes('半') ? 6 : 0);
  if (months <= 0 || months > 1200 || value === '半') return null;
  return localDate(addMonths(startOfDay(asset.purchaseDate), months));
}

export function getWarrantyStatus(asset: WarrantySource, today = new Date()) {
  const end = warrantyEnd(asset);
  if (!end) return asset.warrantyPeriod ? 'unknown' : 'none';
  const days = daysBetween(today, startOfDay(end));
  return days < 0 ? 'expired' : days <= 30 ? 'expiring' : 'active';
}

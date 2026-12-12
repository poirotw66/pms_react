import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import { digest } from './reminders.ts';
import { emptyBackupData } from '../services/backup.ts';
import { PaymentCycle } from '../types.ts';

const source = readFileSync(new URL('../google-apps-script/reminders/Owner.gs', import.meta.url), 'utf8');
const today = new Date(2026, 11, 12);
describe('private daily digest', () => {
  it('limits text to counts without names, addresses or amounts', () => {
    const data = emptyBackupData();
    data.contracts = [
      {
        id: 'c',
        tenantId: 't',
        propertyId: 'p',
        contractInternalId: 'SENSITIVE',
        paymentCycle: PaymentCycle.MONTHLY,
        rentAmount: 23560,
        startDate: '2026-11-01',
        endDate: '2027-01-11',
        paymentDueDay: 15,
        paymentRecords: [],
      },
    ];
    const text = digest(data, today);
    expect(text).toContain('三天內');
    expect(text).toContain('逾期');
    expect(text).toContain('租約');
    expect(text).not.toMatch(/SENSITIVE|23560/);
  });
  it('does not send without explicit activation and a clock trigger, suppresses duplicates and checks the owner', () => {
    const props = new Map([['OWNER_EMAIL', 'owner@example.invalid']]);
    const sendEmail = vi.fn();
    const call = runInNewContext(source + '\nsendOwnerDigest', {
      PropertiesService: {
        getScriptProperties: () => ({
          getProperty: (k: string) => props.get(k),
          setProperty: (k: string, v: string) => props.set(k, v),
        }),
      },
      Session: {
        getEffectiveUser: () => ({ getEmail: () => 'owner@example.invalid' }),
        getScriptTimeZone: () => 'Asia/Taipei',
      },
      SpreadsheetApp: {
        openById: () => ({
          getSheetByName: () => ({ getLastRow: () => 1, getRange: () => ({ getValues: () => [['data']] }) }),
        }),
      },
      Utilities: { formatDate: () => '2026-12-12' },
      LockService: { getScriptLock: () => ({ waitLock: vi.fn(), releaseLock: vi.fn() }) },
      MailApp: { sendEmail },
      PmsReminders: { digest: () => 'One pending item' },
    }) as (event?: object) => void;
    const event = { triggerUid: 1 };
    call(event);
    props.set('ENABLE_OWNER_EMAIL', 'true');
    call();
    expect(sendEmail).not.toHaveBeenCalled();
    props.set('OWNER_EMAIL', 'another@example.invalid');
    expect(() => call(event)).toThrow('FORBIDDEN');
    props.set('OWNER_EMAIL', 'owner@example.invalid');
    call(event);
    call(event);
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sendEmail.mock.calls[0][0].to).toBe('owner@example.invalid');
  });
});

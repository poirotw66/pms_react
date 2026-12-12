import { afterEach, describe, expect, it, vi } from 'vitest';
import { createBackupFile, emptyBackupData, parseBackup, readAllFromLocalStorage } from '../services/backup.ts';
import { previousSnapshot, recoverLocal, replaceLocal } from '../services/storage.ts';
import { createSession } from '../services/googleSheets.ts';

afterEach(() => vi.unstubAllGlobals());

function storage() {
  const entries = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => entries.set(key, value),
    removeItem: (key: string) => entries.delete(key),
  });
  return entries;
}

describe('safe restore', () => {
  const data = emptyBackupData();
  data.potentialTenants = [{ id: 'x', name: 'Example', phone: '', requirements: '', workInfo: '' }];
  it('round trips complete flat and versioned backups', () => {
    for (const input of [data, createBackupFile(data)]) expect(parseBackup(JSON.stringify(input))).toEqual(data);
  });
  it('rejects invalid rows, missing tables, duplicate IDs, and unknown versions', () => {
    for (const invalid of [{ tenants: [] }, { ...data, tenants: [{}] }, { ...createBackupFile(data), version: 2 },
      { ...data, potentialTenants: [...data.potentialTenants, ...data.potentialTenants] }]) {
      expect(() => parseBackup(JSON.stringify(invalid))).toThrow();
    }
  });
  it('rejects orphaned assets', () => {
    expect(() => parseBackup(JSON.stringify({ ...data, individualAssets: [{
      id: 'a', propertyId: 'missing', purchaseDate: '2026-01-01', nameBrandModel: 'AC',
      purchasePrice: 100, vendorNamePhone: '', warrantyPeriod: '',
    }] }))).toThrow(/找不到/);
  });
  it('preserves the last complete snapshot and recovers interrupted restores', () => {
    const entries = storage();
    replaceLocal(data);
    replaceLocal(emptyBackupData());
    expect(previousSnapshot()).toEqual(data);
    entries.set('pms.restore.inProgress', '1');
    expect(recoverLocal()).toEqual(data);
    expect(entries.has('pms.restore.inProgress')).toBe(false);
  });
  it('leaves existing tables intact if the interrupted restore has no snapshot', () => {
    const entries = storage();
    entries.set('potentialTenants', JSON.stringify(data.potentialTenants));
    entries.set('pms.restore.inProgress', '1');
    expect(() => recoverLocal()).toThrow(/快照/);
    expect(readAllFromLocalStorage()).toEqual(data);
  });
  it('rolls back a storage failure and refuses to silently replace corrupted data', () => {
    const entries = storage();
    replaceLocal(data);
    const original = localStorage.setItem;
    let fail = true;
    localStorage.setItem = (key, value) => {
      if (key === 'potentialTenants' && fail) {
        fail = false;
        throw new Error('QuotaExceededError');
      }
      original(key, value);
    };
    expect(() => replaceLocal(emptyBackupData())).toThrow('QuotaExceededError');
    expect(readAllFromLocalStorage()).toEqual(data);
    entries.set('contracts', '{');
    expect(() => replaceLocal(emptyBackupData())).toThrow();
    expect(entries.get('contracts')).toBe('{');
  });
});

describe('authenticated cloud transport', () => {
  it('uses the Google API only, rejects conflicts and checks the write response', async () => {
    const client = createSession('mock-deployment', 'mock-token');
    const mock = vi.fn().mockResolvedValueOnce(Response.json({ error: { details: [{ errorMessage: 'CONFLICT' }] } }))
      .mockResolvedValueOnce(Response.json({ response: { result: JSON.stringify({ revision: 'new', data: emptyBackupData() }) } }));
    vi.stubGlobal('fetch', mock);
    await expect(client.save(emptyBackupData(), 'old')).rejects.toThrow(/其他變更/);
    const [url, init] = mock.mock.calls[0];
    expect(url).toBe('https://script.googleapis.com/v1/scripts/mock-deployment:run');
    expect(init.headers.Authorization).toBe('Bearer mock-token');
    expect(JSON.parse(init.body).parameters[0]).toMatchObject({ action: 'bulkSync', revision: 'old' });
    expect(init.body).not.toContain('mock-token');
    await expect(client.save({ ...emptyBackupData(), potentialTenants: [
      { id: '1', name: 'Example', phone: '', requirements: '', workInfo: '' },
    ] }, 'old')).rejects.toThrow(/回讀/);
  });
});

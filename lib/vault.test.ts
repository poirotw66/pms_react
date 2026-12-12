import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { emptyBackupData, createBackupFile, parseBackup } from '../services/backup.ts';
import { decodeFile, enableVault, lock, protectExport, unlock, VAULT } from '../services/vault.ts';
import { previousSnapshot, recoverLocal, replaceLocal, saveTable } from '../services/storage.ts';

const entries = new Map<string, string>();
const password = 'test-only-long-passphrase';
const data = {
  ...emptyBackupData(),
  potentialTenants: [{ id: 'a', name: 'Sensitive Example', phone: '', workInfo: '', requirements: '' }],
};
const start = () =>
  enableVault(password, () => ({ data: recoverLocal(), previous: null }), ['potentialTenants']);
beforeEach(() => {
  entries.clear();
  entries.set('potentialTenants', JSON.stringify(data.potentialTenants));
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => entries.set(key, value),
    removeItem: (key: string) => entries.delete(key),
  });
});
afterEach(() => {
  lock();
  vi.unstubAllGlobals();
});
it('locks local data, protects snapshots, and detects tampering', async () => {
  await start();
  expect(entries.has('potentialTenants')).toBe(false);
  expect(entries.get(VAULT)).not.toContain('Sensitive Example');
  lock();
  expect(() => recoverLocal()).toThrow();
  await expect(unlock('not the password')).rejects.toThrow();
  await unlock(password);
  expect(recoverLocal()).toEqual(data);
  replaceLocal(emptyBackupData());
  expect(previousSnapshot()).toEqual(data);
  saveTable('potentialTenants', data.potentialTenants);
  expect(recoverLocal()).toEqual(data);
  const envelope = JSON.parse(entries.get(VAULT)!);
  entries.set(VAULT, JSON.stringify({ ...envelope, ciphertext: envelope.ciphertext.slice(4) }));
  expect(() => recoverLocal()).toThrow();
});
it('recovers an encrypted export on a different device with the original password', async () => {
  await start();
  const file = JSON.stringify(protectExport(createBackupFile(data)));
  expect(file).not.toContain('Sensitive Example');
  expect(JSON.stringify(protectExport(createBackupFile(data)))).not.toBe(file);
  lock();
  entries.clear();
  await expect(decodeFile(file, '')).rejects.toThrow();
  expect(parseBackup(await decodeFile(file, password))).toEqual(data);
});
it('retains plaintext when writing the encrypted copy fails', async () => {
  localStorage.setItem = () => {
    throw new Error('Quota');
  };
  await expect(start()).rejects.toThrow('Quota');
  expect(recoverLocal()).toEqual(data);
});

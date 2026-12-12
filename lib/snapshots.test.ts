import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { createHash, randomUUID } from 'node:crypto';
import { gzipSync, gunzipSync } from 'node:zlib';
import { describe, it, expect, vi } from 'vitest';
import { DATA_KEYS, emptyBackupData } from '../services/backup.ts';
import * as PmsServer from '../google-apps-script/shared/server.ts';

const before = emptyBackupData();
before.potentialTenants.push({ id: '1', name: 'Sample', phone: '', requirements: '', workInfo: '' });
function props() {
  const store = new Map([
    ['OWNER_EMAIL', 'owner@example.invalid'],
    ['SPREADSHEET_ID', 'original'],
  ]);
  return {
    getProperty: (key: string) => store.get(key),
    setProperty: (key: string, value: string) => store.set(key, value),
  };
}
function blob(input: number[] | string) {
  const buffer = Buffer.from(input);
  return { getBytes: () => Array.from(new Int8Array(buffer)), getDataAsString: () => buffer.toString() };
}

describe('private snapshots', () => {
  it('round-trips encrypted deletions and rejects edited cells', () => {
    const properties = props();
    const sheets = { sheets: DATA_KEYS.map((title, sheetId) => ({ properties: { title, sheetId } })) };
    const values: string[][] = [];
    const source = ['Code.gs', 'shared/History.gs']
      .map((f) => readFileSync('google-apps-script/' + f, 'utf8'))
      .join('\n');
    const api = runInNewContext(source + '\n({historyRequests_,history_})', {
      PmsServer,
      PropertiesService: { getScriptProperties: () => properties },
      Sheets: { Spreadsheets: { get: () => sheets, Values: { get: () => ({ values }) } } },
      Utilities: {
        getUuid: randomUUID,
        DigestAlgorithm: {},
        Charset: {},
        newBlob: blob,
        computeDigest: (_: unknown, value: string) =>
          Array.from(new Int8Array(createHash('sha256').update(value).digest())),
        gzip: (b: ReturnType<typeof blob>) => blob([...gzipSync(Buffer.from(b.getBytes()))]),
        ungzip: (b: ReturnType<typeof blob>) => blob([...gunzipSync(Buffer.from(b.getBytes()))]),
        base64EncodeWebSafe: (bytes: number[]) => Buffer.from(bytes).toString('base64url'),
        base64DecodeWebSafe: (value: string) => Array.from(new Int8Array(Buffer.from(value, 'base64url'))),
      },
    });
    const requests = api.historyRequests_('original', sheets, before, emptyBackupData(), 'test');
    sheets.sheets.push(requests[0].addSheet);
    values.push([requests[1].updateCells.rows[0].values[0].userEnteredValue.stringValue]);
    expect(values[0][0]).not.toContain('Sample');
    expect(api.history_('original')[0]).toMatchObject({
      actor: 'test',
      changes: [{ action: 'delete', removed: before.potentialTenants[0] }],
    });
    expect(() => api.history_('other')).toThrow();
    values[0][0] = 'AAAA' + values[0][0].slice(4);
    expect(() => api.history_('original')).toThrow();
  });
  it('avoids duplicate backups, refuses shared targets and only trashes expired indexed snapshots', () => {
    const properties = props();
    let day = '2026-01-01',
      shared = false;
    const owner = { getEmail: () => properties.getProperty('OWNER_EMAIL') };
    const base = {
      isTrashed: () => false,
      getSharingAccess: () => (shared ? 'shared' : 'private'),
      getOwner: () => owner,
      getEditors: () => [],
      getViewers: () => [],
    };
    const trashed = vi.fn();
    const files = new Map();
    const folder = {
      ...base,
      getId: () => 'folder',
      createFile: (b: ReturnType<typeof blob>) => {
        const name = 'pms-' + day + '.json';
        const file = {
          ...base,
          getId: () => name,
          getName: () => name,
          getMimeType: () => 'application/json',
          getSize: () => 123,
          getBlob: () => b,
          setTrashed: () => trashed(name),
        };
        files.set(name, file);
        return file;
      },
    };
    const run = runInNewContext(
      readFileSync('google-apps-script/backups/Owner.gs', 'utf8') + '\ndailyBackup',
      {
        PropertiesService: { getScriptProperties: () => properties },
        Session: { getEffectiveUser: () => owner },
        LockService: { getScriptLock: () => ({ waitLock: vi.fn(), releaseLock: vi.fn() }) },
        Utilities: { formatDate: () => day, newBlob: blob },
        TABLES: DATA_KEYS,
        PmsServer,
        readTables_: () => ({ data: before }),
        DriveApp: {
          Access: { PRIVATE: 'private' },
          createFolder: () => folder,
          getFolderById: () => folder,
          getFileById: (id: string) => files.get(id),
        },
      },
    );
    run();
    run();
    expect(files.size).toBe(1);
    day = '2026-01-30';
    run();
    expect(trashed).not.toHaveBeenCalled();
    day = '2026-01-31';
    shared = true;
    expect(run).toThrow('UNSAFE_BACKUP_TARGET');
    expect(trashed).not.toHaveBeenCalled();
    shared = false;
    run();
    run();
    expect(trashed).toHaveBeenCalledExactlyOnceWith('pms-2026-01-01.json');
  });
});

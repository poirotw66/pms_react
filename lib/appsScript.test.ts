import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import { DATA_KEYS, emptyBackupData } from '../services/backup.ts';

const code = readFileSync(new URL('../google-apps-script/Code.gs', import.meta.url), 'utf8');

function setup(email = 'owner@example.invalid') {
  const rows: string[][][] = DATA_KEYS.map(() => [['data']]);
  const releaseLock = vi.fn();
  const batchUpdate = vi.fn();
  const sheets = DATA_KEYS.map((title, sheetId) => ({ properties: { title, sheetId, gridProperties: { rowCount: 1 } } }));
  const run = runInNewContext(code + '\nrunPms', {
    Session: { getActiveUser: () => ({ getEmail: () => email }) },
    PropertiesService: { getScriptProperties: () => ({
      getProperty: (key: string) => key === 'OWNER_EMAIL' ? 'owner@example.invalid' : 'sheet-id',
    }) },
    Utilities: {
      base64EncodeWebSafe: (s: string) => s, DigestAlgorithm: {}, Charset: {},
      computeDigest: (_: unknown, s: string) => createHash('sha256').update(s).digest('hex'),
    },
    LockService: { getScriptLock: () => ({ waitLock: vi.fn(), releaseLock }) },
    Sheets: { Spreadsheets: {
      Values: { batchGet: () => ({ valueRanges: rows.map(values => ({ values })) }) },
      get: () => ({ sheets }), batchUpdate,
    } },
  }) as (request: object) => string;
  return { run, rows, releaseLock, batchUpdate };
}

describe('private Apps Script entry point', () => {
  it.each(['', 'other@example.invalid'])('denies unauthorized callers (%s) before reading or writing', email => {
    const { run, batchUpdate } = setup(email);
    expect(() => run({ action: 'read' })).toThrow('FORBIDDEN');
    expect(() => run({ action: 'bulkSync' })).toThrow('FORBIDDEN');
    expect(batchUpdate).not.toHaveBeenCalled();
  });
  it('detects remote edits and refuses incomplete or oversized batches without clearing cells', () => {
    const { run, rows, batchUpdate, releaseLock } = setup();
    const { revision } = JSON.parse(run({ action: 'read' }));
    const send = (data: object) => run({ action: 'bulkSync', revision, payload: JSON.stringify(data) });
    expect(() => send({ tenants: [] })).toThrow('INCOMPLETE_DATA');
    expect(() => send({ ...emptyBackupData(), potentialTenants: [{ id: 'x', notes: 'x'.repeat(50001) }] })).toThrow('ROW_TOO_LONG');
    rows[0].push(['{"id":"remote"}']);
    expect(() => send(emptyBackupData())).toThrow('CONFLICT');
    expect(batchUpdate).not.toHaveBeenCalled();
    expect(releaseLock).toHaveBeenCalledTimes(4);
  });
  it('rejects an empty overwrite even with a current revision', () => {
    const { run, rows, batchUpdate } = setup();
    rows[0].push(['{"id":"original"}']);
    const { revision } = JSON.parse(run({ action: 'read' }));
    expect(() => run({ action: 'bulkSync', revision, payload: JSON.stringify(emptyBackupData()) })).toThrow('EMPTY_OVERWRITE');
    expect(batchUpdate).not.toHaveBeenCalled();
  });
  it('submits all tables in one request and only touches column A', () => {
    const { run, batchUpdate } = setup();
    const { revision } = JSON.parse(run({ action: 'read' }));
    run({ action: 'bulkSync', revision, payload: JSON.stringify({ ...emptyBackupData(), tenants: [{ id: 'sample' }] }) });
    expect(batchUpdate).toHaveBeenCalledTimes(1);
    const [{ requests }, id] = batchUpdate.mock.calls[0];
    expect(id).toBe('sheet-id');
    expect(requests).toHaveLength(7);
    expect(requests[0].appendDimension.length).toBe(1);
    for (const { updateCells } of requests.slice(1)) {
      expect(updateCells.range).toMatchObject({ startColumnIndex: 0, endColumnIndex: 1 });
    }
  });
  it('halts on corrupt source rows instead of skipping them', () => {
    const { run, rows, batchUpdate } = setup();
    rows[2].push(['{']);
    expect(() => run({ action: 'read' })).toThrow();
    expect(batchUpdate).not.toHaveBeenCalled();
  });
});

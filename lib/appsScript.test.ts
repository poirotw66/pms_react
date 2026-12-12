import { readFileSync } from 'node:fs';
import * as PmsServer from '../google-apps-script/shared/server.ts';
import { createHash, randomUUID } from 'node:crypto';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import { DATA_KEYS, emptyBackupData } from '../services/backup.ts';

const history = readFileSync('google-apps-script/shared/History.gs', 'utf8');
const code = readFileSync(new URL('../google-apps-script/Code.gs', import.meta.url), 'utf8');

function setup(email = 'owner@example.invalid') {
  const rows: string[][][] = DATA_KEYS.map(() => [['data']]);
  const releaseLock = vi.fn();
  const batchUpdate = vi.fn();
  const sheets = DATA_KEYS.map((title, sheetId) => ({
    properties: {
      title,
      sheetId,
      gridProperties: {
        get rowCount() {
          return rows[sheetId].length;
        },
      },
    },
  }));
  const run = runInNewContext(code + '\n' + history + '\nrunPms', {
    PmsServer,
    Session: { getActiveUser: () => ({ getEmail: () => email }) },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (key: string) => (key === 'OWNER_EMAIL' ? 'owner@example.invalid' : 'sheet-id'),
      }),
    },
    Utilities: {
      getUuid: randomUUID,
      newBlob: (s: string) => ({ getBytes: () => [...Buffer.from(s)] }),
      gzip: (blob: unknown) => blob,
      base64EncodeWebSafe: (s: number[]) => Buffer.from(s).toString('base64url'),
      DigestAlgorithm: {},
      Charset: {},
      computeDigest: (_: unknown, s: string) => [...createHash('sha256').update(s).digest()],
    },
    LockService: { getScriptLock: () => ({ waitLock: vi.fn(), releaseLock }) },
    Sheets: {
      Spreadsheets: {
        Values: { batchGet: () => ({ valueRanges: rows.map((values) => ({ values })) }) },
        get: () => ({ sheets }),
        batchUpdate,
      },
    },
  }) as (request: object) => string;
  return { run, rows, releaseLock, batchUpdate };
}

describe('private Apps Script entry point', () => {
  it.each(['', 'other@example.invalid'])(
    'denies unauthorized callers (%s) before reading or writing',
    (email) => {
      const { run, batchUpdate } = setup(email);
      expect(() => run({ action: 'read' })).toThrow('FORBIDDEN');
      expect(() => run({ action: 'bulkSync' })).toThrow('FORBIDDEN');
      expect(batchUpdate).not.toHaveBeenCalled();
    },
  );
  it('detects remote edits and refuses incomplete or oversized batches without clearing cells', () => {
    const { run, rows, batchUpdate, releaseLock } = setup();
    const { revision } = JSON.parse(run({ action: 'read' }));
    const send = (data: object) => run({ action: 'bulkSync', revision, payload: JSON.stringify(data) });
    expect(() => send({ tenants: [] })).toThrow('INCOMPLETE_DATA');
    expect(() =>
      send({ ...emptyBackupData(), potentialTenants: [{ id: 'x', notes: 'x'.repeat(50001) }] }),
    ).toThrow('ROW_TOO_LONG');
    rows[0].push(['{"id":"remote"}']);
    expect(() => send(emptyBackupData())).toThrow('CONFLICT');
    expect(batchUpdate).not.toHaveBeenCalled();
    expect(releaseLock).toHaveBeenCalledTimes(4);
  });
  it('rejects an empty overwrite even with a current revision', () => {
    const { run, rows, batchUpdate } = setup();
    rows[5].push([
      JSON.stringify({ id: 'original', name: 'test', phone: '', requirements: '', workInfo: '' }),
    ]);
    const { revision } = JSON.parse(run({ action: 'read' }));
    expect(() => run({ action: 'bulkSync', revision, payload: JSON.stringify(emptyBackupData()) })).toThrow(
      'EMPTY_OVERWRITE',
    );
    expect(batchUpdate).not.toHaveBeenCalled();
  });
  it('writes the changed table and encrypted journal together', () => {
    const { run, batchUpdate } = setup();
    const { revision } = JSON.parse(run({ action: 'read' }));
    run({
      action: 'bulkSync',
      revision,
      payload: JSON.stringify({
        ...emptyBackupData(),
        potentialTenants: [{ id: 'sample', name: 'test', phone: '', requirements: '', workInfo: '' }],
      }),
    });
    expect(batchUpdate).toHaveBeenCalledTimes(1);
    const [{ requests }, id] = batchUpdate.mock.calls[0];
    expect(id).toBe('sheet-id');
    expect(requests).toHaveLength(4);
    expect(requests[2].addSheet.properties.hidden).toBe(true);
    expect(requests[1].updateCells.range).toMatchObject({ sheetId: 5, startRowIndex: 1, endRowIndex: 2 });
    expect(requests[0].appendDimension.length).toBe(1);
    for (const { updateCells } of requests.slice(1, 2)) {
      expect(updateCells.range).toMatchObject({ startColumnIndex: 0, endColumnIndex: 1 });
    }
  });
  it('rejects invalid references and writes only changed cells in populated tables', () => {
    const { run, rows, batchUpdate } = setup();
    const data = emptyBackupData();
    data.potentialTenants = ['a', 'b', 'c'].map((id) => ({
      id,
      name: id,
      phone: '',
      requirements: '',
      workInfo: '',
    }));
    rows[5].push(...data.potentialTenants.map((r) => [JSON.stringify(r)]));
    const { revision } = JSON.parse(run({ action: 'read' }));
    const save = (payload: object) => run({ action: 'bulkSync', revision, payload: JSON.stringify(payload) });
    expect(() =>
      save({
        ...data,
        repairRequests: [
          {
            id: 'x',
            tenantId: 't',
            propertyId: 'p',
            description: 'test',
            requestDate: '2026-01-01',
            status: '待處理',
          },
        ],
      }),
    ).toThrow('INVALID_ROW');
    data.potentialTenants[1].phone = '123';
    save({ format: 'pms-delta-v1', tables: { potentialTenants: { rows: [data.potentialTenants[1]] } } });
    const updates = batchUpdate.mock.calls[0][0].requests.filter(
      (r: { updateCells?: { range: unknown } }) => r.updateCells?.range,
    );
    expect(updates).toHaveLength(1);
    expect(updates[0].updateCells.range).toMatchObject({ sheetId: 5, startRowIndex: 2, endRowIndex: 3 });
  });
  it('deletes a middle cell without resubmitting neighboring records', () => {
    const { run, rows, batchUpdate } = setup();
    const data = emptyBackupData();
    data.potentialTenants = ['a', 'b', 'c'].map((id) => ({
      id,
      name: id,
      phone: '',
      requirements: '',
      workInfo: '',
    }));
    rows[5].push(...data.potentialTenants.map((r) => [JSON.stringify(r)]));
    const { revision } = JSON.parse(run({ action: 'read' }));
    data.potentialTenants.splice(1, 1);
    run({ action: 'bulkSync', revision, payload: JSON.stringify(data) });
    const { requests } = batchUpdate.mock.calls[0][0];
    expect(requests).toHaveLength(3);
    expect(requests[0].deleteRange.range).toMatchObject({
      sheetId: 5,
      startRowIndex: 2,
      endRowIndex: 3,
      startColumnIndex: 0,
      endColumnIndex: 1,
    });
  });
  it('halts on corrupt source rows instead of skipping them', () => {
    const { run, rows, batchUpdate } = setup();
    rows[2].push(['{']);
    expect(() => run({ action: 'read' })).toThrow();
    expect(batchUpdate).not.toHaveBeenCalled();
  });
});

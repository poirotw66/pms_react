import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { emptyBackupData } from '../services/backup.ts';
import { sharedSession } from '../services/sharedSession.ts';

const source = readFileSync('google-apps-script/shared/Web.gs', 'utf8');
const owner = 'owner@example.invalid';
const editor = 'editor@example.invalid';

function setup(email: string, effective = email) {
  const props: Record<string, string> = { OWNER_EMAIL: owner, SPREADSHEET_ID: 'original' };
  const sync = vi.fn(() => JSON.stringify({ data: emptyBackupData(), revision: 'initial' }));
  const page = { setTitle() { return this; }, addMetaTag() { return 'workspace'; } };
  const { sharedRequest, doGet } = runInNewContext(source + '\n({sharedRequest, doGet})', {
    Session: { getActiveUser: () => ({ getEmail: () => email }), getEffectiveUser: () => ({ getEmail: () => effective }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (key: string) => props[key] }) },
    HtmlService: {
      createHtmlOutput: () => ({ addMetaTag: () => 'denied' }),
      createHtmlOutputFromFile: () => page,
    },
    syncSpreadsheet_: sync,
  });
  return { props, sync, sharedRequest, doGet };
}

describe('shared web app', () => {
  it.each(['', 'outsider@example.invalid', 'owner@example.invalid.attacker', editor])('denies %s before sheet access', email => {
    const { sharedRequest, sync, doGet } = setup(email);
    expect(doGet()).toBe('denied');
    for (const action of ['read', 'bulkSync']) {
      expect(sharedRequest({ action, email: owner, expectedAccount: owner })).toEqual({ error: 'FORBIDDEN' });
    }
    expect(sync).not.toHaveBeenCalled();
  });

  it('requires matching active and effective identities even for an invited editor', () => {
    const { props, doGet, sharedRequest, sync } = setup(editor, owner);
    props.EDITOR_EMAILS = editor;
    expect(doGet()).toBe('denied');
    expect(sharedRequest({ action: 'read' })).toEqual({ error: 'FORBIDDEN' });
    expect(sync).not.toHaveBeenCalled();
  });

  it('allows the owner, fixes the destination and checks account changes before writing', () => {
    const { sharedRequest, sync, doGet } = setup(owner);
    expect(doGet()).toBe('workspace');
    expect(sharedRequest({ action: 'read', id: 'other' }).email).toBe(owner);
    expect(sync).toHaveBeenCalledWith('original', expect.anything());
    expect(sharedRequest({ action: 'bulkSync', expectedAccount: editor })).toEqual({ error: 'FORBIDDEN' });
    expect(sync).toHaveBeenCalledTimes(1);
  });

  it('rechecks editor membership on every read and write, including an open tab', async () => {
    const { sharedRequest, props, sync, doGet } = setup(editor);
    props.EDITOR_EMAILS = 'someone@example.invalid, ' + editor.toUpperCase();
    expect(doGet()).toBe('workspace');
    const session = sharedSession(async input => sharedRequest(input));
    const snapshot = await session.read();
    await session.save(snapshot.data, snapshot.revision);
    expect(sync).toHaveBeenLastCalledWith('original', expect.objectContaining({ action: 'bulkSync', expectedAccount: editor }));
    props.EDITOR_EMAILS = '';
    await expect(session.read()).rejects.toThrow(/無權/);
    await expect(session.save(snapshot.data, snapshot.revision)).rejects.toThrow(/無權/);
    expect(sync).toHaveBeenCalledTimes(2);
  });

  it('rejects stale writes and suppresses internal exception details', async () => {
    const { sharedRequest, sync } = setup(owner);
    const session = sharedSession(async input => sharedRequest(input));
    const snapshot = await session.read();
    sync.mockImplementationOnce(() => { throw new Error('CONFLICT'); });
    await expect(session.save(snapshot.data, snapshot.revision)).rejects.toThrow(/已停止寫入/);
    sync.mockImplementationOnce(() => { throw new Error('sensitive example'); });
    expect(sharedRequest({ action: 'read' })).toEqual({ error: 'SYNC_FAILED' });
  });
});

import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import { linkToken } from '../services/sharedSession.ts';

const source = readFileSync('google-apps-script/links/Web.gs', 'utf8');
const issue = () => randomBytes(32).toString('base64url');
const hash = (value: string) => createHash('sha256').update(value).digest('base64url');

function setup() {
  const first = issue();
  const second = issue();
  const props: Record<string, string> = {
    SPREADSHEET_ID: 'original', LINK_OWNER_SHA256: hash(first), LINK_SORA_SHA256: hash(second),
  };
  const sync = vi.fn(() => 'test');
  const request = runInNewContext(source + '\nsharedRequest', {
    PropertiesService: { getScriptProperties: () => ({ getProperty: (key: string) => props[key] }) },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' },
      computeDigest: (_: string, input: string) => createHash('sha256').update(input).digest(),
      base64EncodeWebSafe: (input: Buffer) => input.toString('base64url') + '=',
    },
    syncSpreadsheet_: sync,
  });
  return { first, second, props, sync, request };
}

describe('private links', () => {
  it('requires an intact fragment', () => {
    const token = issue();
    expect(linkToken(token)).toBe(token);
    for (const input of ['', '#' + token, token + '?', token.slice(1), token + '/']) {
      expect(() => linkToken(input)).toThrow();
    }
  });
  it('rejects empty, malformed, unknown and hashed tokens before any sheet operation', () => {
    const { request, first, sync } = setup();
    for (const token of [undefined, null, '', issue(), hash(first), [first], {}, first.slice(0, 42)]) {
      for (const action of ['read', 'bulkSync']) {
        expect(request({ token, action, email: 'owner' })).toEqual({ error: 'FORBIDDEN' });
      }
    }
    expect(sync).not.toHaveBeenCalled();
  });
  it('checks each read and write and supports immediate individual revocation', () => {
    const { request, props, first, second, sync } = setup();
    const a = request({ token: first, action: 'read', id: 'other' });
    const b = request({ token: second, action: 'read' });
    expect(a.result).toBe('test');
    expect(b.result).toBe('test');
    expect(sync.mock.calls[0]).toEqual(['original', expect.anything()]);
    expect(request({ token: first, action: 'bulkSync', expectedAccount: b.email }).error).toBe('FORBIDDEN');
    expect(request({ token: first, action: 'bulkSync', expectedAccount: a.email }).result).toBe('test');
    delete props.LINK_OWNER_SHA256;
    for (const action of ['read', 'bulkSync']) {
      expect(request({ action, token: first, expectedAccount: a.email }).error).toBe('FORBIDDEN');
      expect(request({ action, token: second, expectedAccount: b.email }).result).toBe('test');
    }
    expect(sync).toHaveBeenCalledTimes(5);
  });
});

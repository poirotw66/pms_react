import { describe, expect, it } from 'vitest';
import { sharedLink, workspaceTarget } from '../services/sharedLink.ts';

describe('shared workspace launcher', () => {
  const link = 'https://script.google.com/macros/s/' + 'mock_'.repeat(12) + '/exec';
  it('accepts a canonical link copied from a deployment', () => {
    expect(sharedLink('  ' + link + '\n')).toBe(link);
  });
  const token = 'aB0_-'.repeat(8) + 'xyz';
  const full = link + '#' + token;
  it('preserves the complete private link including case and separators', () => {
    expect(sharedLink('  ' + full + '\n')).toBe(full);
    expect(workspaceTarget(full)).toBe(full);
    expect(workspaceTarget(full, true)).toBeNull();
  });
  it('requires explicit account mode to open a bare deployment', () => {
    expect(workspaceTarget(link)).toBeNull();
    expect(workspaceTarget(link, true)).toBe(link);
  });
  it.each([
    link + '#',
    full.slice(0, -1),
    full + 'a',
    full + '=',
    full + '#',
    full + '?next=1',
    full.replace('aB', 'a+'),
    full.replace('aB', 'a/'),
    full.replace('aB', 'a%'),
    full.replace('.com/', '.com.example.org/'),
    full.replace('/exec', '/dev'),
    link + '?redirect=1#' + token,
    link + '#a\n' + token.slice(1),
    '',
    link + '?sheet=example',
    link + '#token',
    link + '/redirect',
    link.replace('https:', 'http:'),
    link.replace('.com/', '.com.example.org/'),
    link.replace('.com/', '.com@example.org/'),
    link.replace('/exec', '/dev'),
    link.replace('/s/', '/s/../'),
    link.replace('/s/', '/s/%2e/'),
    'javascript:alert(1)',
    'https://docs.google.com/spreadsheets/d/example/edit',
  ])('rejects unsafe and unsupported URL %s', (input) => expect(sharedLink(input)).toBeNull());
});

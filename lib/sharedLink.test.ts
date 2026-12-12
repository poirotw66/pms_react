import { describe, expect, it } from 'vitest';
import { sharedLink } from '../services/sharedLink.ts';

describe('shared workspace launcher', () => {
  const link = 'https://script.google.com/macros/s/' + 'mock_'.repeat(12) + '/exec';
  it('accepts a canonical link copied from a deployment', () => {
    expect(sharedLink('  ' + link + '\n')).toBe(link);
  });
  it.each([
    '', link + '?sheet=example', link + '#token', link + '/redirect',
    link.replace('https:', 'http:'), link.replace('.com/', '.com.example.org/'),
    link.replace('.com/', '.com@example.org/'), link.replace('/exec', '/dev'),
    link.replace('/s/', '/s/../'), link.replace('/s/', '/s/%2e/'),
    'javascript:alert(1)', 'https://docs.google.com/spreadsheets/d/example/edit',
  ])('rejects unsafe and unsupported URL %s', input => expect(sharedLink(input)).toBeNull());
});

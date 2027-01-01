import { describe, expect, it } from 'vitest';
import { deepLinkRouteText, matchRoutePattern, parseDeepLink } from '../src/deep-link.js';

describe('parseDeepLink', () => {
  it('parses a custom scheme, decodes path segments, and keeps the last duplicate query value', () => {
    const raw = '  sampleapp://Settings/Player%20One/123?foo=1&foo=2&bar=hello%20world#ignored  ';

    expect(parseDeepLink(raw)).toEqual({
      raw: raw.trim(),
      scheme: 'sampleapp',
      host: 'settings',
      pathname: '/Player%20One/123',
      segments: ['Player One', '123'],
      search: '?foo=1&foo=2&bar=hello%20world',
      query: { foo: '2', bar: 'hello world' }
    });
  });

  it('rejects empty, invalid, disallowed-scheme, and malformed-encoding input', () => {
    expect(parseDeepLink('   ')).toBeNull();
    expect(parseDeepLink('not a url')).toBeNull();
    expect(parseDeepLink('https://example.com/settings')).toMatchObject({
      scheme: 'https',
      host: 'example.com',
      segments: ['settings']
    });
    expect(parseDeepLink('https://example.com/settings', { schemes: ['sampleapp'] })).toBeNull();
    expect(parseDeepLink('sampleapp://settings/%E0%A4%A')).toBeNull();
    expect(parseDeepLink('sampleapp://settings/ok', { schemes: ['sampleapp:'] })).not.toBeNull();
  });
});

describe('deepLinkRouteText', () => {
  it('joins host and segments without leading or trailing slashes', () => {
    expect(deepLinkRouteText({ host: 'settings', segments: ['player', '123'] })).toBe(
      'settings/player/123'
    );
    expect(deepLinkRouteText({ host: '', segments: ['/editor/'] })).toBe('editor');
    expect(deepLinkRouteText({ host: '', segments: [] })).toBe('');
    expect(deepLinkRouteText({ host: ' /settings/ ', segments: ['a//b'] })).toBe('settings/a/b');
  });
});

describe('matchRoutePattern', () => {
  it('matches literal and parameter routes', () => {
    expect(matchRoutePattern('settings/editor', 'settings/editor')).toEqual({});
    expect(matchRoutePattern('settings/editor', 'settings/player')).toBeNull();
    expect(matchRoutePattern('settings/:page', 'settings/logging')).toEqual({ page: 'logging' });
    expect(matchRoutePattern('settings/:page', 'settings')).toBeNull();
    expect(matchRoutePattern('files/:name/:id', 'files/a/b/c')).toBeNull();
  });

  it('matches optional trailing parameters and wildcard suffixes', () => {
    expect(matchRoutePattern('settings/:page?', 'settings')).toEqual({});
    expect(matchRoutePattern('settings/:page?', 'settings/logging')).toEqual({
      page: 'logging'
    });
    expect(matchRoutePattern('files/*', 'files/a/b')).toEqual({ '*': 'a/b' });
    expect(matchRoutePattern('files/*', 'files')).toEqual({ '*': '' });
    expect(matchRoutePattern('*', 'anything/here')).toEqual({ '*': 'anything/here' });
  });

  it('rejects malformed patterns', () => {
    expect(() => matchRoutePattern('a/*/b', 'a/x/b')).toThrow(/last/);
    expect(() => matchRoutePattern('a/:x?/b', 'a/b')).toThrow(/last/);
    expect(() => matchRoutePattern('a/:?', 'a/b')).toThrow(/Invalid/);
    expect(() => matchRoutePattern('a/:x/:x', 'a/1/2')).toThrow(/Duplicate/);
  });
});

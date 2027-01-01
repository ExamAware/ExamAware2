import { describe, expect, it } from 'vitest';
import { createMemoryHistory, createRouter } from 'vue-router';
import { parseDeepLink } from '@liinokit/contracts';
import { matchDeepLinkNavigation } from '../src/deep-link';

const Empty = { name: 'Empty', render: () => null };

function createTestRouter() {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', name: 'home', component: Empty, meta: { deepLink: ['home', ''] } },
      {
        path: '/settings/:page?',
        name: 'settings',
        component: Empty,
        meta: { deepLink: 'settings/:page?' }
      },
      { path: '/logs', name: 'logs', component: Empty, meta: { deepLink: 'logs' } },
      { path: '/example', name: 'example', component: Empty, meta: { deepLink: 'example' } }
    ]
  });
}

describe('matchDeepLinkNavigation', () => {
  it('matches a child route with a query without a DOM', () => {
    const router = createTestRouter();
    const payload = parseDeepLink('liinokit-starter://example?from=demo');
    expect(payload).not.toBeNull();
    expect(matchDeepLinkNavigation(router, payload!)).toMatchObject({
      name: 'example',
      params: {},
      query: { from: 'demo' },
      route: 'example',
      pattern: 'example'
    });
  });

  it('matches an optional settings page parameter', () => {
    const router = createTestRouter();
    const payload = parseDeepLink('liinokit-starter://settings/logging');
    expect(payload).not.toBeNull();
    expect(matchDeepLinkNavigation(router, payload!)).toMatchObject({
      name: 'settings',
      params: { page: 'logging' },
      query: {},
      route: 'settings/logging',
      pattern: 'settings/:page?'
    });
  });

  it('returns undefined for an unmatched route', () => {
    const router = createTestRouter();
    const payload = parseDeepLink('liinokit-starter://missing/path');
    expect(payload).not.toBeNull();
    expect(matchDeepLinkNavigation(router, payload!)).toBeUndefined();
  });
});

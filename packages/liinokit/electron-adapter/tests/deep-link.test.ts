import { describe, expect, it } from 'vitest';
import { DeepLinkRouter, type DeepLinkLogger } from '../src/deep-link-router.js';

function createLogger() {
  const errors: Array<{ message: string; detail?: unknown }> = [];
  const warnings: Array<{ message: string; detail?: unknown }> = [];
  const logger: DeepLinkLogger = {
    warn: (message, detail) => {
      warnings.push({ message, detail });
    },
    error: (message, detail) => {
      errors.push({ message, detail });
    }
  };
  return { logger, errors, warnings };
}

describe('DeepLinkRouter', () => {
  it('matches route patterns with params, runs middleware in order, and treats false as unhandled', async () => {
    const { logger } = createLogger();
    const router = new DeepLinkRouter({ scheme: 'sampleapp', logger });
    const calls: string[] = [];
    router.use(async (_context, next) => {
      calls.push('middleware:before');
      await next();
      calls.push('middleware:after');
    });
    router.registerRoute('items/open', async (payload, match) => {
      calls.push(`route:${match.route}:${payload.host}/${payload.segments.join('/')}`);
      return true;
    });
    router.registerRoute('settings/:page?', async () => {
      calls.push('settings:unhandled');
      return false;
    });

    const handled = await router.dispatch('sampleapp://items/open?tab=main');
    expect(handled).toMatchObject({ handled: true, route: 'items/open' });
    expect(calls).toEqual(['middleware:before', 'route:items/open:items/open', 'middleware:after']);

    const unhandled = await router.dispatch('sampleapp://settings/general');
    expect(unhandled).toMatchObject({ handled: false });
  });

  it('isolates handler errors and flushes queued links only when ready', async () => {
    const { logger, errors } = createLogger();
    let ready = false;
    const results: Array<{ handled: boolean; route?: string; error?: string }> = [];
    const router = new DeepLinkRouter({
      scheme: 'sampleapp',
      isReady: () => ready,
      logger,
      onResult: (_raw, result) => results.push(result)
    });
    router.registerRoute('files/*', async () => {
      throw new Error('handler exploded');
    });
    const broken = await router.dispatch('sampleapp://files/report.pdf');
    expect(broken).toMatchObject({ handled: false, error: 'handler exploded' });
    expect(errors).toHaveLength(1);
    expect(results).toEqual([{ handled: false, error: 'handler exploded' }]);
    results.length = 0;

    router.enqueue('sampleapp://items/open');
    await router.flushQueue();
    expect(results).toHaveLength(0);
    ready = true;
    await router.flushQueue();
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ handled: false });
  });
});

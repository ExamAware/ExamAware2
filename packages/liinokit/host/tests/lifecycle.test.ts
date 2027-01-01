import { describe, expect, it } from 'vitest';
import { HostBuilder } from '../src/index.js';

describe('AppHost lifecycle', () => {
  it('rolls back installed modules in reverse order after startup failure', async () => {
    const calls: string[] = [];
    const host = await HostBuilder.create({ appId: 'lifecycle-test' })
      .addModule({
        id: 'first',
        install() {
          calls.push('first:install');
          return () => {
            calls.push('first:dispose');
          };
        },
        uninstall() {
          calls.push('first:uninstall');
        }
      })
      .addModule({
        id: 'second',
        dependencies: ['first'],
        install() {
          calls.push('second:install');
          throw new Error('startup failed');
        },
        uninstall() {
          calls.push('second:uninstall');
        }
      })
      .build();

    await expect(host.start()).rejects.toThrow('startup failed');
    expect(host.state).toBe('stopped');
    expect(calls).toEqual([
      'first:install',
      'second:install',
      'second:uninstall',
      'first:uninstall',
      'first:dispose'
    ]);
    await host.dispose();
  });
});

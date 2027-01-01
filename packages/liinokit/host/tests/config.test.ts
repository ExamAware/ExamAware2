import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createConfigService, JsonFileConfigBackend } from '../src/config.js';

const directories: string[] = [];

async function createStore(debounceMs = 10) {
  const directory = await mkdtemp(join(tmpdir(), 'liinokit-config-'));
  directories.push(directory);
  const filePath = join(directory, 'settings.json');
  const backend = new JsonFileConfigBackend(filePath, debounceMs);
  return { backend, filePath, service: await createConfigService(backend) };
}

const settingsSchema = {
  validate(value: unknown) {
    if (
      typeof value === 'object' &&
      value !== null &&
      'count' in value &&
      typeof value.count === 'number'
    )
      return [];
    return [{ path: 'count', message: 'must be a number' }];
  },
  parse(value: unknown) {
    if (
      typeof value !== 'object' ||
      value === null ||
      !('count' in value) ||
      typeof value.count !== 'number'
    ) {
      throw new Error('Invalid settings');
    }
    return { count: value.count };
  }
};

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true }))
  );
});

describe('ConfigService persistence and policy', () => {
  it('persists queued updates on flush and reloads the validated value', async () => {
    const first = await createStore(60_000);
    const namespace = {
      id: 'sample.settings',
      version: 1,
      defaults: { count: 0 },
      schema: settingsSchema
    };
    const handle = await first.service.register<{ count: number }>(namespace);
    const update = handle.update({ count: 7 });
    await first.service.flush();
    await update;

    const serialized = JSON.parse(await readFile(first.filePath, 'utf8'));
    expect(serialized.namespaces['sample.settings'].value).toEqual({ count: 7 });

    const secondService = await createConfigService(new JsonFileConfigBackend(first.filePath));
    const reloaded = await secondService.register<{ count: number }>(namespace);
    expect(reloaded.get()).toEqual({ count: 7 });
    await first.service.dispose();
    await secondService.dispose();
  });

  it('migrates an older namespace and rejects data newer than the schema', async () => {
    const store = await createStore();
    await store.backend.save({
      format: 1,
      namespaces: { 'sample.settings': { version: 1, value: { oldCount: 4 } } }
    });
    const service = await createConfigService(new JsonFileConfigBackend(store.filePath));
    const migrated = await service.register({
      id: 'sample.settings',
      version: 2,
      defaults: { count: 0 },
      schema: {
        ...settingsSchema,
        migrate(fromVersion, value) {
          expect(fromVersion).toBe(1);
          if (typeof value !== 'object' || value === null || !('oldCount' in value))
            throw new Error('Invalid v1 settings');
          return { count: value.oldCount };
        }
      }
    });
    expect(migrated.get()).toEqual({ count: 4 });
    await service.dispose();

    const newer = await createConfigService(new JsonFileConfigBackend(store.filePath));
    await expect(
      newer.register({
        id: 'sample.settings',
        version: 1,
        defaults: { count: 0 },
        schema: settingsSchema
      })
    ).rejects.toThrow('newer than this host');
    await newer.dispose();
  });

  it('denies a write without changing memory or disk, then persists an allowed write', async () => {
    const store = await createStore();
    const handle = await store.service.register<{ count: number }>({
      id: 'sample.settings',
      version: 1,
      defaults: { count: 0 },
      schema: settingsSchema
    });
    const removePolicy = store.service.addWritePolicy((request) => {
      const next = request.next;
      if (
        typeof next === 'object' &&
        next !== null &&
        'count' in next &&
        typeof next.count === 'number' &&
        next.count > 5
      ) {
        return { allowed: false, reason: 'limit exceeded' };
      }
      return { allowed: true };
    });
    await expect(handle.update({ count: 8 })).rejects.toThrow('limit exceeded');
    expect(handle.get()).toEqual({ count: 0 });
    await store.service.flush();
    await expect(readFile(store.filePath, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });

    await handle.update({ count: 3 });
    await store.service.flush();
    expect(handle.get()).toEqual({ count: 3 });
    expect(
      JSON.parse(await readFile(store.filePath, 'utf8')).namespaces['sample.settings'].value
    ).toEqual({ count: 3 });
    removePolicy();
    await store.service.dispose();
  });
});

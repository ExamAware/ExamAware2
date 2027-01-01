import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { LogService } from '../src/logging.js';

const directories: string[] = [];

async function createDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'liinokit-electron-log-'));
  directories.push(directory);
  return directory;
}

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true }))
  );
});

describe('LogService', () => {
  it('filters entries by level and search and persists JSON lines until flushed', async () => {
    const directory = await createDirectory();
    const timestamp = new Date('2026-01-02T03:04:05.000Z');
    const logger = new LogService({
      directory,
      prefix: 'Sample App',
      level: 'debug',
      now: () => timestamp
    });
    logger.debug('debug-only');
    logger.info('first needle', { nested: { value: 1 } });
    logger.warn('second message');
    logger.setLevel('warn');
    logger.info('ignored after level change');
    logger.error('boom', new Error('failure'));

    expect(logger.list({ search: 'needle' })).toHaveLength(1);
    expect(logger.list({ level: 'warn' })).toHaveLength(2);
    expect(logger.list({ limit: 1 })[0].message).toBe('boom');

    await logger.flush();
    const file = join(directory, 'sample-app-2026-01-02.log');
    const lines = (await readFile(file, 'utf8')).trim().split('\n');
    expect(lines).toHaveLength(4);
    expect(JSON.parse(lines[3])).toMatchObject({ level: 'error', message: 'boom' });
    await logger.close();
  });

  it('clears owned log files and buffer while leaving unrelated files intact', async () => {
    const directory = await createDirectory();
    const logger = new LogService({
      directory,
      prefix: 'sample',
      fileSink: true,
      level: 'info',
      now: () => new Date('2026-02-03T00:00:00.000Z')
    });
    logger.info('owned entry');
    await logger.flush();
    await writeFile(join(directory, 'other-2026-02-03.log'), 'other', 'utf8');
    await writeFile(join(directory, 'sample-notes.txt'), 'notes', 'utf8');

    await logger.clear();
    expect(logger.list()).toHaveLength(0);
    expect(await readdir(directory)).toEqual(
      expect.arrayContaining(['other-2026-02-03.log', 'sample-notes.txt'])
    );
    expect(await readdir(directory)).not.toContain('sample-2026-02-03.log');
  });
});

import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const packerScript = fileURLToPath(new URL('../bin/pack-examaware-plugin.mjs', import.meta.url));
const tempDirectories: string[] = [];

afterEach(() => {
  for (const directory of tempDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe('pack-examaware-plugin', () => {
  it('archives a case-insensitive license file at the archive root as LICENSE', () => {
    const pluginDir = mkdtempSync(join(tmpdir(), 'examaware-pack-test-'));
    tempDirectories.push(pluginDir);
    writeFileSync(
      join(pluginDir, 'package.json'),
      JSON.stringify({
        name: '@scope/demo-plugin',
        version: '1.2.3',
        examaware: { apiVersion: 2 }
      })
    );
    mkdirSync(join(pluginDir, 'dist'), { recursive: true });
    writeFileSync(join(pluginDir, 'dist', 'main.js'), 'export {};\n');
    writeFileSync(join(pluginDir, 'License.md'), 'Test License\n');

    const result = spawnSync(process.execPath, [packerScript], {
      cwd: pluginDir,
      encoding: 'utf8'
    });

    expect(result.status, result.stderr || result.stdout).toBe(0);
    const archive = readFileSync(join(pluginDir, 'dist', 'demo-plugin-1.2.3.ea2x'));
    expect(archive.includes(Buffer.from('package.json'))).toBe(true);
    expect(archive.includes(Buffer.from('LICENSE'))).toBe(true);
    expect(archive.includes(Buffer.from('dist/main.js'))).toBe(true);
  });
});

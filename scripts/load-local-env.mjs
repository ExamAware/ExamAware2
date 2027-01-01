import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));

export const repoRoot = path.resolve(scriptDir, '..');

export function resolveLocalEnvFiles(root = repoRoot) {
  return [
    path.join(root, 'platform', 'ohos', '.env.local'),
    path.join(root, '.env.local'),
    path.join(root, '.env')
  ];
}

export function parseEnvFile(content) {
  const entries = [];
  const lines = content.replace(/^\uFEFF/, '').split(/\r?\n/);

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;

    const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!match) continue;

    const key = match[1];
    let value = match[2].trim();

    if (value.startsWith('"') || value.startsWith("'")) {
      const quote = value[0];
      const end = value.indexOf(quote, 1);
      value = end === -1 ? value.slice(1) : value.slice(1, end);
      if (quote === '"') {
        const escapes = { '\\': '\\', '"': '"', n: '\n', r: '\r', t: '\t' };
        value = value.replace(/\\([\\"nrt])/g, (_full, char) => escapes[char]);
      }
    } else {
      const commentIndex = value.search(/\s#/);
      if (commentIndex !== -1) value = value.slice(0, commentIndex).trim();
    }

    if (!value) continue;
    entries.push([key, value]);
  }

  return entries;
}

export function loadEnvFiles(files, env = process.env) {
  const applied = [];

  for (const file of files) {
    if (!existsSync(file)) continue;

    let content;
    try {
      content = readFileSync(file, 'utf8');
    } catch {
      continue;
    }

    for (const [key, value] of parseEnvFile(content)) {
      if (env[key] !== undefined) continue;
      env[key] = value;
      applied.push(key);
    }
  }

  return applied;
}

export function loadLocalEnv({ root = repoRoot, env = process.env, files } = {}) {
  return loadEnvFiles(files ?? resolveLocalEnvFiles(root), env);
}

export default loadLocalEnv;

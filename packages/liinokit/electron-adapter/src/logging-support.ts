import type { LogLevel } from '@liinokit/contracts';

const VALID_LEVELS = new Set<string>(['debug', 'info', 'warn', 'error']);

export interface LogServiceOptions {
  readonly directory: string;
  readonly prefix: string;
  readonly level?: LogLevel;
  readonly maxEntries?: number;
  readonly fileSink?: boolean;
  readonly now?: () => Date;
  readonly openDirectory?: (directory: string) => Promise<void>;
}

export function isLogLevel(value: unknown): value is LogLevel {
  return typeof value === 'string' && VALID_LEVELS.has(value);
}

export function parseLogLevel(value: unknown): LogLevel {
  return isLogLevel(value) ? value : 'info';
}

export function sanitizeDetail(value: unknown, depth = 0, seen = new WeakSet<object>()): unknown {
  if (value === null || typeof value === 'boolean') return value;
  if (typeof value === 'string') return value.length > 4000 ? `${value.slice(0, 4000)}...` : value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : String(value);
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'undefined') return undefined;
  if (typeof value === 'function' || typeof value === 'symbol') return String(value);
  if (value instanceof Error) {
    return { name: value.name, message: value.message, stack: value.stack };
  }
  if (depth >= 4) return '[Max depth]';
  if (seen.has(value as object)) return '[Circular]';
  seen.add(value as object);
  if (Array.isArray(value)) {
    return value.slice(0, 50).map((item) => sanitizeDetail(item, depth + 1, seen));
  }
  if (typeof value === 'object') {
    const result: Record<string, unknown> = {};
    let count = 0;
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      count += 1;
      if (count > 50) {
        result.truncated = true;
        break;
      }
      if (key === '__proto__' || key === 'prototype' || key === 'constructor') continue;
      result[key] = sanitizeDetail(item, depth + 1, seen);
    }
    return result;
  }
  return String(value);
}

export function normalizeLogPrefix(name: string): string {
  const normalized = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^[-._]+|[-._]+$/g, '');
  return normalized || 'application';
}

export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

import type { LogEntry, LogFilter, LogLevel, RendererLogInput } from '@liinokit/contracts';
import { appendFile, mkdir, readdir, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import {
  escapeRegExp,
  isLogLevel,
  normalizeLogPrefix,
  parseLogLevel,
  sanitizeDetail,
  type LogServiceOptions
} from './logging-support.js';

export { normalizeLogPrefix } from './logging-support.js';
export type { LogServiceOptions } from './logging-support.js';

const LEVEL_WEIGHT: Readonly<Record<LogLevel, number>> = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3
};

export class LogService {
  readonly directory: string;
  readonly prefix: string;
  private readonly maxEntries: number;
  private readonly fileSink: boolean;
  private readonly now: () => Date;
  private readonly openDirectoryHandler?: (directory: string) => Promise<void>;
  private readonly entries: LogEntry[] = [];
  private readonly listeners = new Set<(entry: LogEntry) => void>();
  private level: LogLevel;
  private nextId = 0;
  private writeTail: Promise<void> = Promise.resolve();
  private lastWriteError: unknown;
  private closed = false;

  constructor(options: LogServiceOptions) {
    if (!options.directory.trim()) throw new Error('Log directory cannot be empty');
    this.directory = options.directory;
    this.prefix = normalizeLogPrefix(options.prefix);
    this.level = parseLogLevel(options.level ?? 'info');
    this.maxEntries = Math.max(1, Math.floor(options.maxEntries ?? 2000));
    this.fileSink = options.fileSink !== false;
    this.now = options.now ?? (() => new Date());
    this.openDirectoryHandler = options.openDirectory;
  }

  get currentLevel(): LogLevel {
    return this.level;
  }

  get lastError(): unknown {
    return this.lastWriteError;
  }

  setLevel(level: LogLevel): void {
    if (!isLogLevel(level)) throw new Error(`Invalid log level: ${String(level)}`);
    this.level = level;
  }

  log(level: LogLevel, message: string, detail?: unknown, source = 'main'): LogEntry | undefined {
    if (this.closed) return undefined;
    const normalizedLevel = parseLogLevel(level);
    if (LEVEL_WEIGHT[normalizedLevel] < LEVEL_WEIGHT[this.level]) return undefined;
    const entry: LogEntry = {
      id: String(++this.nextId),
      timestamp: this.now().toISOString(),
      level: normalizedLevel,
      source: String(source).slice(0, 200) || 'main',
      message: String(message).slice(0, 10000),
      ...(detail !== undefined ? { detail: sanitizeDetail(detail) } : {})
    };
    this.entries.push(entry);
    if (this.entries.length > this.maxEntries) {
      this.entries.splice(0, this.entries.length - this.maxEntries);
    }
    this.persist(entry);
    for (const listener of Array.from(this.listeners)) {
      try {
        listener(entry);
      } catch {
        // Log subscribers cannot break logging.
      }
    }
    return entry;
  }

  debug(message: string, detail?: unknown, source?: string): LogEntry | undefined {
    return this.log('debug', message, detail, source);
  }

  info(message: string, detail?: unknown, source?: string): LogEntry | undefined {
    return this.log('info', message, detail, source);
  }

  warn(message: string, detail?: unknown, source?: string): LogEntry | undefined {
    return this.log('warn', message, detail, source);
  }

  error(message: string, detail?: unknown, source?: string): LogEntry | undefined {
    return this.log('error', message, detail, source);
  }

  push(input: RendererLogInput): void {
    if (typeof input !== 'object' || input === null) return;
    const level = parseLogLevel(input.level);
    const message =
      typeof input.message === 'string' ? input.message : '[Invalid renderer log message]';
    const source = typeof input.source === 'string' ? input.source.slice(0, 200) : 'renderer';
    this.log(level, message.slice(0, 10000), input.detail, source);
  }

  list(filter: LogFilter = {}): readonly LogEntry[] {
    const minimum =
      filter.level && filter.level !== 'all' && isLogLevel(filter.level)
        ? LEVEL_WEIGHT[filter.level]
        : 0;
    const source =
      typeof filter.source === 'string' && filter.source.trim() ? filter.source.trim() : undefined;
    const search =
      typeof filter.search === 'string' && filter.search.trim()
        ? filter.search.trim().toLowerCase()
        : undefined;
    let result = this.entries.filter((entry) => {
      if (LEVEL_WEIGHT[entry.level] < minimum) return false;
      if (source && entry.source !== source) return false;
      if (!search) return true;
      const detail = entry.detail === undefined ? '' : JSON.stringify(entry.detail);
      return `${entry.message}\n${entry.source}\n${detail}`.toLowerCase().includes(search);
    });
    if (typeof filter.limit === 'number' && Number.isFinite(filter.limit)) {
      const limit = Math.max(0, Math.floor(filter.limit));
      result = limit === 0 ? [] : result.slice(-limit);
    }
    return result.map((entry) => ({ ...entry }));
  }

  subscribe(listener: (entry: LogEntry) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async flush(): Promise<void> {
    await this.writeTail;
  }

  async openDirectory(): Promise<void> {
    await mkdir(this.directory, { recursive: true });
    if (!this.openDirectoryHandler) throw new Error('Log directory opener is not configured');
    await this.openDirectoryHandler(this.directory);
  }

  async clear(): Promise<void> {
    await this.writeTail;
    this.entries.length = 0;
    let names: string[];
    try {
      names = await readdir(this.directory);
    } catch {
      return;
    }
    const filePattern = new RegExp(`^${escapeRegExp(this.prefix)}-\\d{4}-\\d{2}-\\d{2}\\.log$`);
    await Promise.all(
      names
        .filter((name) => filePattern.test(name))
        .map((name) => rm(join(this.directory, name), { force: true }))
    );
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    await this.flush();
  }

  private persist(entry: LogEntry): void {
    if (!this.fileSink) return;
    const file = join(this.directory, `${this.prefix}-${entry.timestamp.slice(0, 10)}.log`);
    const line = `${JSON.stringify(entry)}\n`;
    this.writeTail = this.writeTail
      .then(async () => {
        await mkdir(dirname(file), { recursive: true });
        await appendFile(file, line, 'utf8');
      })
      .catch((error: unknown) => {
        this.lastWriteError = error;
      });
  }
}

export type MainLogger = LogService;

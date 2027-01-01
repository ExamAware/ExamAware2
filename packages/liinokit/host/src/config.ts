import type {
  ConfigBackend,
  ConfigChangeEvent,
  ConfigHandle,
  ConfigNamespace,
  ConfigSchema,
  ConfigService as ConfigServiceContract,
  ConfigWriteOperation,
  ConfigWritePolicy,
  ConfigWriteRequest,
  DeepPartial
} from '@liinokit/contracts';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

interface StoredNamespace {
  readonly version: number;
  readonly value: unknown;
}

interface ConfigDocument {
  readonly format: 1;
  readonly namespaces: Record<string, StoredNamespace>;
}

interface ConfigRecord<T> {
  readonly namespace: ConfigNamespace<T>;
  value: Readonly<T>;
  revision: number;
  readonly listeners: Set<(event: ConfigChangeEvent<T>) => void>;
}

interface Deferred {
  readonly generation: number;
  readonly resolve: () => void;
  readonly reject: (error: unknown) => void;
}

function cloneJson<T>(value: T): T {
  const serialized = JSON.stringify(value);
  if (serialized === undefined)
    throw new TypeError('Configuration values must be JSON serializable');
  return JSON.parse(serialized) as T;
}

function deepFreeze<T>(value: T, visited = new WeakSet<object>()): Readonly<T> {
  if (typeof value !== 'object' || value === null || visited.has(value))
    return value as Readonly<T>;
  visited.add(value);
  for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child, visited);
  return Object.freeze(value) as Readonly<T>;
}

function normalize<T>(schema: ConfigSchema<T>, value: unknown): Readonly<T> {
  const issues = schema.validate(value);
  if (issues.length > 0) {
    const details = issues.map((issue) => `${issue.path || '<root>'}: ${issue.message}`).join('; ');
    throw new Error(`Configuration validation failed: ${details}`);
  }
  return deepFreeze(cloneJson(schema.parse(value)));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function mergePatch<T>(base: T, patch: DeepPartial<T>): T {
  if (!isRecord(base) || !isRecord(patch)) return cloneJson(patch as T);
  const result: Record<string, unknown> = cloneJson(base);
  for (const [key, value] of Object.entries(patch)) {
    if (key === '__proto__' || key === 'prototype' || key === 'constructor') {
      throw new Error(`Unsafe configuration key: ${key}`);
    }
    if (isRecord(value) && isRecord(result[key])) result[key] = mergePatch(result[key], value);
    else result[key] = cloneJson(value);
  }
  return result as T;
}

export class JsonFileConfigBackend implements ConfigBackend {
  private latestSerialized: string | undefined;
  private requestedGeneration = 0;
  private persistedGeneration = 0;
  private temporarySequence = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private drainPromise: Promise<void> | undefined;
  private readonly waiters: Deferred[] = [];
  private closed = false;

  constructor(
    readonly filePath: string,
    private readonly debounceMs = 100
  ) {
    if (!filePath.trim()) throw new Error('Configuration file path cannot be empty');
    if (!Number.isFinite(debounceMs) || debounceMs < 0)
      throw new Error('debounceMs must be a non-negative number');
  }

  async load(): Promise<unknown> {
    try {
      const text = await readFile(this.filePath, 'utf8');
      return JSON.parse(text) as unknown;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw error;
    }
  }

  save(snapshot: unknown): Promise<void> {
    if (this.closed) return Promise.reject(new Error('Configuration backend is closed'));
    const serialized = JSON.stringify(snapshot, null, 2);
    if (serialized === undefined)
      return Promise.reject(new TypeError('Configuration snapshot is not JSON serializable'));
    this.latestSerialized = serialized;
    const generation = ++this.requestedGeneration;
    const completion = new Promise<void>((resolve, reject) =>
      this.waiters.push({ generation, resolve, reject })
    );
    this.schedule();
    return completion;
  }

  async flush(): Promise<void> {
    if (this.timer !== undefined) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
    if (this.drainPromise) return this.drainPromise;
    if (this.persistedGeneration === this.requestedGeneration) return;
    const drain = this.drain();
    this.drainPromise = drain;
    try {
      await drain;
    } finally {
      if (this.drainPromise === drain) this.drainPromise = undefined;
    }
  }

  async close(): Promise<void> {
    if (this.closed) return;
    await this.flush();
    this.closed = true;
  }

  private schedule(): void {
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.flush().catch(() => undefined);
    }, this.debounceMs);
  }

  private async drain(): Promise<void> {
    while (this.persistedGeneration < this.requestedGeneration) {
      const generation = this.requestedGeneration;
      const serialized = this.latestSerialized;
      if (serialized === undefined) throw new Error('Configuration snapshot is missing');
      try {
        await this.writeAtomically(serialized);
      } catch (error) {
        const failed = this.waiters.filter((waiter) => waiter.generation <= generation);
        for (const waiter of failed) {
          waiter.reject(error);
          this.removeWaiter(waiter);
        }
        throw error;
      }
      this.persistedGeneration = generation;
      const completed = this.waiters.filter((waiter) => waiter.generation <= generation);
      for (const waiter of completed) {
        waiter.resolve();
        this.removeWaiter(waiter);
      }
    }
  }

  private async writeAtomically(serialized: string): Promise<void> {
    await mkdir(dirname(this.filePath), { recursive: true });
    const temporaryPath = `${this.filePath}.${process.pid}.${Date.now()}.${this.temporarySequence++}.tmp`;
    try {
      await writeFile(temporaryPath, serialized, { encoding: 'utf8', flag: 'wx' });
      await rename(temporaryPath, this.filePath);
    } catch (error) {
      try {
        await unlink(temporaryPath);
      } catch {
        // The temporary file may not have been created or may already have been renamed.
      }
      throw error;
    }
  }

  private removeWaiter(waiter: Deferred): void {
    const index = this.waiters.indexOf(waiter);
    if (index >= 0) this.waiters.splice(index, 1);
  }
}

export class ConfigServiceImpl implements ConfigServiceContract {
  private readonly records = new Map<string, ConfigRecord<unknown>>();
  private readonly policies = new Set<ConfigWritePolicy>();
  private revision = 0;
  private mutationTail: Promise<void> = Promise.resolve();
  private acceptingWrites = true;
  private disposed = false;
  private disposePromise: Promise<void> | undefined;

  private constructor(
    private readonly backend: ConfigBackend,
    private readonly document: ConfigDocument
  ) {}

  static async create(backend: ConfigBackend): Promise<ConfigServiceImpl> {
    const loaded = await backend.load();
    if (loaded === undefined) return new ConfigServiceImpl(backend, { format: 1, namespaces: {} });
    if (!isRecord(loaded) || loaded.format !== 1 || !isRecord(loaded.namespaces)) {
      throw new Error('Unsupported or invalid configuration document');
    }
    return new ConfigServiceImpl(backend, loaded as unknown as ConfigDocument);
  }

  async register<T>(namespace: ConfigNamespace<T>): Promise<ConfigHandle<T>> {
    this.assertActive();
    this.validateNamespace(namespace);
    if (this.records.has(namespace.id))
      throw new Error(`Configuration namespace already registered: ${namespace.id}`);
    const stored = this.document.namespaces[namespace.id];
    let value: Readonly<T>;
    let migrated = false;
    if (!stored) {
      value = normalize(namespace.schema, namespace.defaults);
    } else {
      if (!Number.isInteger(stored.version) || stored.version < 1)
        throw new Error(`Invalid stored config version: ${namespace.id}`);
      if (stored.version > namespace.version)
        throw new Error(`Configuration namespace ${namespace.id} is newer than this host`);
      if (stored.version === namespace.version) {
        value = normalize(namespace.schema, stored.value);
      } else {
        if (!namespace.schema.migrate)
          throw new Error(
            `Configuration namespace ${namespace.id} requires a migration from version ${stored.version}`
          );
        const migratedValue = namespace.schema.migrate(stored.version, stored.value);
        value = normalize(namespace.schema, migratedValue);
        await this.authorize({ namespace: namespace.id, operation: 'migration', next: value });
        migrated = true;
      }
    }
    if (migrated) {
      await this.enqueue(() =>
        this.backend.save(this.serialize(namespace.id, { version: namespace.version, value }))
      );
    }
    const record: ConfigRecord<T> = {
      namespace,
      value,
      revision: this.revision,
      listeners: new Set()
    };
    this.records.set(namespace.id, record as ConfigRecord<unknown>);
    return this.createHandle(record);
  }

  addWritePolicy(policy: ConfigWritePolicy): () => void {
    this.assertActive();
    this.policies.add(policy);
    return () => this.policies.delete(policy);
  }

  async flush(): Promise<void> {
    while (true) {
      const pending = this.mutationTail;
      await new Promise<void>((resolve) => setImmediate(resolve));
      await this.backend.flush();
      await pending;
      if (pending === this.mutationTail) break;
    }
    await this.backend.flush();
  }

  dispose(): Promise<void> {
    if (this.disposePromise) return this.disposePromise;
    this.acceptingWrites = false;
    this.disposePromise = (async () => {
      const errors: unknown[] = [];
      try {
        await this.mutationTail;
      } catch (error) {
        errors.push(error);
      }
      try {
        await this.backend.close?.();
      } catch (error) {
        errors.push(error);
      }
      this.disposed = true;
      if (errors.length > 0)
        throw new AggregateError(errors, 'Configuration service disposal failed');
    })();
    return this.disposePromise;
  }

  private createHandle<T>(record: ConfigRecord<T>): ConfigHandle<T> {
    return {
      id: record.namespace.id,
      get: () => record.value,
      update: (patch) =>
        this.enqueue(() => this.write(record, mergePatch(record.value, patch), 'update')),
      replace: (value) => this.enqueue(() => this.write(record, value, 'replace')),
      onChanged: (listener) => {
        record.listeners.add(listener);
        return () => record.listeners.delete(listener);
      }
    };
  }

  private async write<T>(
    record: ConfigRecord<T>,
    input: unknown,
    operation: ConfigWriteOperation
  ): Promise<void> {
    const previous = record.value;
    const next = normalize(record.namespace.schema, input);
    await this.authorize({ namespace: record.namespace.id, operation, previous, next });
    const nextRevision = this.revision + 1;
    const event: ConfigChangeEvent<T> = {
      namespace: record.namespace.id,
      previous,
      current: next,
      revision: nextRevision
    };
    const snapshot = this.serialize(record.namespace.id, {
      version: record.namespace.version,
      value: next
    });
    await this.backend.save(snapshot);
    record.value = next;
    record.revision = nextRevision;
    this.revision = nextRevision;
    for (const listener of Array.from(record.listeners)) {
      try {
        listener(event);
      } catch {
        // A subscriber cannot invalidate an already persisted configuration change.
      }
    }
  }

  private async authorize(request: ConfigWriteRequest): Promise<void> {
    for (const policy of Array.from(this.policies)) {
      const result = await policy(request);
      if (!result.allowed)
        throw new Error(result.reason || `Configuration write denied: ${request.namespace}`);
    }
  }

  private serialize(overrideId?: string, override?: StoredNamespace): ConfigDocument {
    const namespaces: Record<string, StoredNamespace> = { ...this.document.namespaces };
    for (const [id, record] of this.records) {
      namespaces[id] = { version: record.namespace.version, value: record.value };
    }
    if (overrideId && override) namespaces[overrideId] = override;
    return { format: 1, namespaces };
  }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    this.assertAcceptingWrites();
    const result = this.mutationTail.then(operation);
    this.mutationTail = result.then(
      () => undefined,
      () => undefined
    );
    return result;
  }

  private validateNamespace<T>(namespace: ConfigNamespace<T>): void {
    if (
      !namespace.id.trim() ||
      namespace.id === '__proto__' ||
      namespace.id === 'prototype' ||
      namespace.id === 'constructor'
    ) {
      throw new Error('Configuration namespace id is invalid');
    }
    if (!Number.isInteger(namespace.version) || namespace.version < 1)
      throw new Error(`Configuration namespace version is invalid: ${namespace.id}`);
  }

  private assertActive(): void {
    if (this.disposed) throw new Error('Configuration service is disposed');
    this.assertAcceptingWrites();
  }

  private assertAcceptingWrites(): void {
    if (!this.acceptingWrites) throw new Error('Configuration service is disposing');
  }
}

export async function createConfigService(backend: ConfigBackend): Promise<ConfigServiceImpl> {
  return ConfigServiceImpl.create(backend);
}

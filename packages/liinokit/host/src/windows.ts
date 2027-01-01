import type {
  Disposable,
  WindowDescriptor,
  WindowHandle,
  WindowLifecycleEvent,
  WindowProvider,
  WindowSurface
} from '@liinokit/contracts';
import { DisposableScope } from './disposable-scope.js';

interface WindowRecord {
  readonly key: string;
  readonly descriptor: WindowDescriptor;
  readonly surface: WindowSurface;
  readonly handle: ManagedWindowHandle;
  readonly scope: DisposableScope;
  closing: boolean;
  closed: boolean;
  finalization?: Promise<void>;
}

class ManagedWindowHandle implements WindowHandle {
  private readonly listeners = new Map<WindowLifecycleEvent, Set<() => void>>();
  private closedState = false;

  constructor(
    readonly id: string,
    readonly descriptorId: string,
    private readonly manager: WindowManager,
    private readonly recordKey: string
  ) {}

  get closed(): boolean {
    return this.closedState;
  }

  async isVisible(): Promise<boolean> {
    return this.manager.isVisible(this.recordKey);
  }

  async show(): Promise<void> {
    await this.manager.show(this.recordKey);
  }

  async focus(): Promise<void> {
    await this.manager.focus(this.recordKey);
  }

  async close(reason?: string): Promise<void> {
    await this.manager.close(this.recordKey, reason);
  }

  async dispose(): Promise<void> {
    await this.close('handle-dispose');
  }

  on(event: WindowLifecycleEvent, listener: () => void): Disposable {
    if (event === 'closed' && this.closedState) {
      listener();
      return { dispose() {} };
    }
    let listeners = this.listeners.get(event);
    if (!listeners) this.listeners.set(event, (listeners = new Set()));
    listeners.add(listener);
    return {
      dispose: () => {
        listeners?.delete(listener);
      }
    };
  }

  emit(event: WindowLifecycleEvent): void {
    if (event === 'closed') this.closedState = true;
    for (const listener of Array.from(this.listeners.get(event) ?? [])) listener();
    if (event === 'closed') this.listeners.clear();
  }
}

export class WindowManager implements Disposable {
  private readonly records = new Map<string, WindowRecord>();
  private readonly counters = new Map<string, number>();
  private disposedState = false;
  private readonly cleanupErrors: unknown[] = [];

  constructor(private readonly provider: WindowProvider) {}

  async open<TContext>(descriptor: WindowDescriptor<TContext>): Promise<WindowHandle> {
    this.assertActive();
    this.validateDescriptor(descriptor);
    const reuse = descriptor.policy?.reuse ?? 'focus';
    const existing = this.findByDescriptor(descriptor.id);
    if (reuse === 'focus' && existing) {
      if (!(await this.provider.isVisible(existing.surface))) await this.show(existing.key);
      await this.focus(existing.key);
      return existing.handle;
    }
    if (reuse === 'recreate') {
      for (const record of this.findAllByDescriptor(descriptor.id))
        await this.close(record.key, 'recreate');
    }

    const surface = await this.provider.create(descriptor);
    const key = this.nextKey(descriptor.id, reuse);
    const scope = new DisposableScope();
    const handle = new ManagedWindowHandle(surface.id, descriptor.id, this, key);
    const record: WindowRecord = {
      key,
      descriptor,
      surface,
      handle,
      scope,
      closing: false,
      closed: false
    };
    this.records.set(key, record);
    record.scope.add(this.provider.on(surface, 'ready', () => handle.emit('ready')));
    record.scope.add(this.provider.on(surface, 'focused', () => handle.emit('focused')));
    record.scope.add(
      this.provider.on(surface, 'closed', () => {
        const finalization = this.finalize(record);
        if (!record.closing) void finalization.catch((error) => this.cleanupErrors.push(error));
      })
    );

    try {
      if (descriptor.policy?.show === 'on-ready') await this.provider.ready(surface);
      await this.show(key);
      return handle;
    } catch (error) {
      try {
        await this.close(key, 'open-failed');
      } catch (cleanupError) {
        throw new AggregateError([error, cleanupError], `Window failed to open: ${descriptor.id}`);
      }
      throw error;
    }
  }

  async closeAll(reason = 'manager-close'): Promise<void> {
    const errors: unknown[] = this.cleanupErrors.splice(0);
    for (const record of Array.from(this.records.values()).reverse()) {
      try {
        await this.close(record.key, reason);
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length > 0) throw new AggregateError(errors, 'One or more windows failed to close');
  }

  async dispose(): Promise<void> {
    if (this.disposedState) return;
    this.disposedState = true;
    const errors: unknown[] = [];
    try {
      await this.closeAll('manager-dispose');
    } catch (error) {
      errors.push(error);
    }
    if (errors.length > 0) throw new AggregateError(errors, 'Window manager disposal failed');
  }

  async isVisible(key: string): Promise<boolean> {
    return this.getRecord(key).closed
      ? false
      : await this.provider.isVisible(this.getRecord(key).surface);
  }

  async show(key: string): Promise<void> {
    const record = this.getRecord(key);
    if (record.closed) throw new Error(`Window is closed: ${record.descriptor.id}`);
    await this.provider.show(record.surface);
    record.handle.emit('shown');
  }

  async focus(key: string): Promise<void> {
    const record = this.getRecord(key);
    if (record.closed) throw new Error(`Window is closed: ${record.descriptor.id}`);
    await this.provider.focus(record.surface);
    record.handle.emit('focused');
  }

  async close(key: string, reason?: string): Promise<void> {
    const record = this.records.get(key);
    if (!record || record.closed || record.closing) return;
    record.closing = true;
    let closeError: unknown;
    try {
      await this.provider.close(record.surface, reason);
    } catch (error) {
      closeError = error;
    }
    try {
      await this.finalize(record);
    } catch (cleanupError) {
      if (closeError !== undefined)
        throw new AggregateError(
          [closeError, cleanupError],
          `Window close failed: ${record.descriptor.id}`
        );
      throw cleanupError;
    }
    if (closeError !== undefined) throw closeError;
  }

  private finalize(record: WindowRecord): Promise<void> {
    if (record.finalization) return record.finalization;
    if (record.closed) return Promise.resolve();
    record.closed = true;
    this.records.delete(record.key);
    record.finalization = (async () => {
      record.handle.emit('closed');
      await record.scope.dispose();
    })();
    return record.finalization;
  }

  private findByDescriptor(id: string): WindowRecord | undefined {
    return Array.from(this.records.values()).find(
      (record) => record.descriptor.id === id && !record.closed
    );
  }

  private findAllByDescriptor(id: string): WindowRecord[] {
    return Array.from(this.records.values()).filter(
      (record) => record.descriptor.id === id && !record.closed
    );
  }

  private nextKey(id: string, policy: 'focus' | 'recreate' | 'multiple'): string {
    if (policy !== 'multiple') return id;
    const next = (this.counters.get(id) ?? 0) + 1;
    this.counters.set(id, next);
    return `${id}#${next}`;
  }

  private getRecord(key: string): WindowRecord {
    const record = this.records.get(key);
    if (!record) throw new Error(`Window not found: ${key}`);
    return record;
  }

  private validateDescriptor(descriptor: WindowDescriptor): void {
    if (!descriptor.id.trim()) throw new Error('Window descriptor id cannot be empty');
    if (!descriptor.route.trim()) throw new Error(`Window route cannot be empty: ${descriptor.id}`);
  }

  private assertActive(): void {
    if (this.disposedState) throw new Error('Window manager is disposed');
  }
}

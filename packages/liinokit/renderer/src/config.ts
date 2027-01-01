import type { ConfigBridge } from '@liinokit/contracts';

type ConfigListener<T> = (value: T) => void;

interface NamespaceState {
  snapshot?: { value: unknown };
  load?: Promise<unknown>;
  write?: Promise<unknown>;
  revision: number;
  generation: number;
  listeners: Set<ConfigListener<unknown>>;
}

export class RendererConfigStore {
  private readonly namespaces = new Map<string, NamespaceState>();
  private stopChanges?: () => void;
  private disposed = false;

  constructor(private readonly bridge: ConfigBridge) {}

  async get<T = unknown>(namespace: string): Promise<T> {
    const state = this.stateFor(namespace);
    if (state.snapshot) return state.snapshot.value as T;
    if (!state.load) {
      const generation = state.generation;
      state.load = this.bridge
        .get(namespace)
        .then((value) => {
          this.applyResponse(state, generation, value);
          return state.snapshot?.value;
        })
        .finally(() => {
          state.load = undefined;
        });
    }
    return state.load as Promise<T>;
  }

  peek<T = unknown>(namespace: string): T | undefined {
    return this.namespaces.get(namespace)?.snapshot?.value as T | undefined;
  }

  update<T = unknown>(namespace: string, patch: Record<string, unknown>): Promise<T> {
    return this.mutate(namespace, () => this.bridge.update(namespace, patch));
  }

  replace<T = unknown>(namespace: string, value: unknown): Promise<T> {
    return this.mutate(namespace, () => this.bridge.replace(namespace, value));
  }

  subscribe<T = unknown>(
    namespace: string,
    listener: ConfigListener<T>,
    onError?: (error: unknown) => void
  ): () => void {
    const state = this.stateFor(namespace);
    const notify = (value: unknown) => listener(value as T);
    state.listeners.add(notify);
    if (state.snapshot) this.notify(notify, state.snapshot.value);
    else {
      void this.get(namespace).catch((error: unknown) => {
        if (!state.snapshot && onError && state.listeners.has(notify)) this.notify(onError, error);
      });
    }
    return () => {
      state.listeners.delete(notify);
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stopChanges?.();
    this.stopChanges = undefined;
    for (const state of this.namespaces.values()) state.listeners.clear();
    this.namespaces.clear();
  }

  private stateFor(namespace: string): NamespaceState {
    if (this.disposed) throw new Error('LiinoKit renderer configuration store is disposed');
    let state = this.namespaces.get(namespace);
    if (!state) {
      state = { revision: -1, generation: 0, listeners: new Set() };
      this.namespaces.set(namespace, state);
    }
    this.stopChanges ??= this.bridge.onChanged(({ namespace, current, revision }) => {
      const target = this.namespaces.get(namespace);
      if (!target || revision <= target.revision) return;
      target.revision = revision;
      this.publish(target, current);
    });
    return state;
  }

  private async mutate<T>(namespace: string, request: () => Promise<unknown>): Promise<T> {
    const state = this.stateFor(namespace);
    const previous = state.write;
    const pending = (async () => {
      // Keep writes in call order even when an earlier write was rejected.
      await previous?.catch(() => undefined);
      if (this.disposed) throw new Error('LiinoKit renderer configuration store is disposed');
      const revision = state.revision;
      const value = await request();
      // A newer event carries a revision; the response does not. Never roll it back.
      if (!this.disposed && revision === state.revision) this.publish(state, value);
      return value as T;
    })();
    state.write = pending;
    try {
      return await pending;
    } finally {
      if (state.write === pending) state.write = undefined;
    }
  }

  private applyResponse(state: NamespaceState, generation: number, value: unknown): void {
    if (!this.disposed && generation === state.generation) this.publish(state, value);
  }

  private publish(state: NamespaceState, value: unknown): void {
    state.generation++;
    if (state.snapshot && Object.is(state.snapshot.value, value)) return;
    state.snapshot = { value };
    for (const listener of state.listeners) this.notify(listener, value);
  }

  private notify(listener: ConfigListener<unknown>, value: unknown): void {
    try {
      listener(value);
    } catch (error) {
      console.error('LiinoKit configuration listener failed', error);
    }
  }
}

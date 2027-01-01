import type { ConfigService } from './config.js';
import type { PlatformAdapter } from './platform.js';

export type Awaitable<T> = T | Promise<T>;

export interface Disposable {
  dispose(): Awaitable<void>;
}

export type DisposableLike = Disposable | (() => Awaitable<void>);

export interface ServiceToken<T> {
  readonly id: string;
  readonly key: symbol;
  readonly __serviceType?: T;
}

export function createServiceToken<T>(id: string): ServiceToken<T> {
  const normalized = id.trim();
  if (!normalized) throw new Error('Service token id cannot be empty');
  return Object.freeze({ id: normalized, key: Symbol(normalized) });
}

export type ServiceLifetime = 'singleton' | 'scoped' | 'transient';

export interface ServiceResolver {
  resolve<T>(token: ServiceToken<T>): T;
  has(token: ServiceToken<unknown>): boolean;
}

export interface ServiceScope extends ServiceResolver, Disposable {
  readonly id: string;
  readonly disposed: boolean;
}

export interface AppModule {
  readonly id: string;
  readonly dependencies?: readonly string[];
  install(context: ModuleContext): Awaitable<void | DisposableLike>;
  uninstall?(context: ModuleContext): Awaitable<void>;
}

export interface ModuleContext {
  readonly hostId: string;
  readonly services: ServiceResolver;
  readonly scope: ServiceScope;
  readonly config?: ConfigService;
  readonly platform?: PlatformAdapter;
}

export type AppHostState = 'created' | 'starting' | 'running' | 'stopping' | 'stopped';

export interface AppHost extends Disposable {
  readonly id: string;
  readonly state: AppHostState;
  readonly services: ServiceResolver;
  start(): Promise<void>;
  stop(): Promise<void>;
  dispose(): Promise<void>;
}

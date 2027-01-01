import type {
  Disposable,
  ServiceLifetime,
  ServiceResolver,
  ServiceScope,
  ServiceToken
} from '@liinokit/contracts';
import { DisposableScope } from './disposable-scope.js';

export type ServiceFactory<T> = (services: ServiceResolver) => T;
export type InjectableClass<T> = (new (...args: never[]) => T) & {
  readonly inject?: readonly ServiceToken<unknown>[];
};

interface RegistrationOptions {
  readonly dependsOn?: readonly ServiceToken<unknown>[];
}

type Registration<T> =
  | {
      readonly tokenId: string;
      readonly lifetime: 'singleton';
      readonly kind: 'value';
      readonly value: T;
      readonly dependencies: readonly ServiceToken<unknown>[];
    }
  | {
      readonly tokenId: string;
      readonly lifetime: ServiceLifetime;
      readonly kind: 'factory';
      readonly factory: ServiceFactory<T>;
      readonly dependencies: readonly ServiceToken<unknown>[];
    };

function isDisposable(value: unknown): value is Disposable {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as Disposable).dispose === 'function'
  );
}

function display(token: ServiceToken<unknown>): string {
  return token.id || '<anonymous>';
}

export class ServiceCollection {
  private readonly registrations = new Map<symbol, Registration<unknown>>();

  addValue<T>(token: ServiceToken<T>, value: T): this {
    return this.addRegistration(token, {
      tokenId: token.id,
      lifetime: 'singleton',
      kind: 'value',
      value,
      dependencies: []
    });
  }

  addFactory<T>(
    token: ServiceToken<T>,
    lifetime: ServiceLifetime,
    factory: ServiceFactory<T>,
    options: RegistrationOptions = {}
  ): this {
    return this.addRegistration(token, {
      tokenId: token.id,
      lifetime,
      kind: 'factory',
      factory,
      dependencies: options.dependsOn ?? []
    });
  }

  addClass<T>(
    token: ServiceToken<T>,
    lifetime: ServiceLifetime,
    implementation: InjectableClass<T>
  ): this {
    const dependencies = implementation.inject ?? [];
    return this.addFactory(
      token,
      lifetime,
      (services) =>
        new implementation(
          ...(dependencies.map((dependency) => services.resolve(dependency)) as never[])
        ),
      { dependsOn: dependencies }
    );
  }

  addSingleton<T>(
    token: ServiceToken<T>,
    factory: ServiceFactory<T>,
    options?: RegistrationOptions
  ): this;
  addSingleton<T>(token: ServiceToken<T>, value: T): this;
  addSingleton<T>(
    token: ServiceToken<T>,
    valueOrFactory: T | ServiceFactory<T>,
    options: RegistrationOptions = {}
  ): this {
    if (typeof valueOrFactory === 'function') {
      return this.addFactory(token, 'singleton', valueOrFactory as ServiceFactory<T>, options);
    }
    return this.addValue(token, valueOrFactory);
  }

  addScoped<T>(
    token: ServiceToken<T>,
    factory: ServiceFactory<T>,
    options?: RegistrationOptions
  ): this {
    return this.addFactory(token, 'scoped', factory, options);
  }

  addTransient<T>(
    token: ServiceToken<T>,
    factory: ServiceFactory<T>,
    options?: RegistrationOptions
  ): this {
    return this.addFactory(token, 'transient', factory, options);
  }

  has(token: ServiceToken<unknown>): boolean {
    return this.registrations.has(token.key);
  }

  tryAddSingleton<T>(
    token: ServiceToken<T>,
    factory: ServiceFactory<T>,
    options?: RegistrationOptions
  ): this {
    if (!this.has(token)) this.addFactory(token, 'singleton', factory, options);
    return this;
  }

  build(): ServiceProvider {
    this.validateDependencies();
    return new ServiceProvider(new Map(this.registrations));
  }

  private addRegistration<T>(token: ServiceToken<T>, registration: Registration<T>): this {
    if (this.registrations.has(token.key))
      throw new Error(`Service already registered: ${display(token)}`);
    this.registrations.set(token.key, registration as Registration<unknown>);
    return this;
  }

  private validateDependencies(): void {
    for (const registration of this.registrations.values()) {
      for (const dependency of registration.dependencies) {
        if (!this.registrations.has(dependency.key)) {
          throw new Error(`Missing service dependency: ${display(dependency)}`);
        }
      }
    }

    const active = new Set<symbol>();
    const complete = new Set<symbol>();
    const visit = (key: symbol, path: string[]) => {
      if (active.has(key)) {
        const registration = this.registrations.get(key);
        const label = registration
          ? [...path, registration.tokenId].join(' -> ')
          : [...path, 'unknown'].join(' -> ');
        throw new Error(`Service dependency cycle detected: ${label}`);
      }
      if (complete.has(key)) return;
      active.add(key);
      const registration = this.registrations.get(key);
      if (registration) {
        for (const dependency of registration.dependencies) {
          const dependencyRegistration = this.registrations.get(dependency.key);
          if (
            registration.lifetime === 'singleton' &&
            dependencyRegistration?.lifetime === 'scoped'
          ) {
            throw new Error(
              `Singleton service cannot depend on scoped service: ${registration.tokenId} -> ${dependencyRegistration.tokenId}`
            );
          }
          visit(dependency.key, [...path, registration.tokenId]);
        }
      }
      active.delete(key);
      complete.add(key);
    };
    for (const key of this.registrations.keys()) visit(key, []);
  }
}

interface ResolutionScope {
  readonly id: string;
  readonly cache: Map<symbol, unknown>;
  readonly resources: DisposableScope;
  readonly disposed: boolean;
}

export class ServiceProvider implements ServiceResolver, Disposable {
  private readonly singletonCache = new Map<symbol, unknown>();
  private readonly rootScopedCache = new Map<symbol, unknown>();
  private readonly singletonResources = new DisposableScope();
  private readonly scopes = new Set<ProviderScope>();
  private disposedState = false;

  constructor(private readonly registrations: ReadonlyMap<symbol, Registration<unknown>>) {}

  get disposed(): boolean {
    return this.disposedState;
  }

  has(token: ServiceToken<unknown>): boolean {
    return this.registrations.has(token.key);
  }

  resolve<T>(token: ServiceToken<T>): T {
    return this.resolveIn(token, [], this.rootResolutionScope());
  }

  createScope(id: string): ServiceScope {
    this.assertActive();
    const scope = new ProviderScope(id, this);
    this.scopes.add(scope);
    return scope;
  }

  async dispose(): Promise<void> {
    if (this.disposedState) return;
    this.disposedState = true;
    const errors: unknown[] = [];
    for (const scope of Array.from(this.scopes).reverse()) {
      try {
        await scope.dispose();
      } catch (error) {
        errors.push(error);
      }
    }
    try {
      await this.singletonResources.dispose();
    } catch (error) {
      errors.push(error);
    }
    this.singletonCache.clear();
    this.rootScopedCache.clear();
    if (errors.length > 0) throw new AggregateError(errors, 'Service provider disposal failed');
  }

  releaseScope(scope: ProviderScope): void {
    this.scopes.delete(scope);
  }

  resolveScoped<T>(token: ServiceToken<T>, scope: ProviderScope): T {
    this.assertActive();
    if (scope.disposed) throw new Error(`Service scope is disposed: ${scope.id}`);
    return this.resolveIn(token, [], scope.asResolutionScope());
  }

  private rootResolutionScope(): ResolutionScope {
    return {
      id: 'provider-root',
      cache: this.rootScopedCache,
      resources: this.singletonResources,
      disposed: this.disposedState
    };
  }

  private resolveIn<T>(
    token: ServiceToken<T>,
    path: readonly symbol[],
    requestingScope: ResolutionScope
  ): T {
    this.assertActive();
    const registration = this.registrations.get(token.key) as Registration<T> | undefined;
    if (!registration) throw new Error(`Service not registered: ${display(token)}`);
    if (path.includes(token.key))
      throw new Error(`Service dependency cycle detected while resolving ${display(token)}`);

    const cache =
      registration.lifetime === 'singleton'
        ? this.singletonCache
        : registration.lifetime === 'scoped'
          ? requestingScope.cache
          : undefined;
    if (cache?.has(token.key)) return cache.get(token.key) as T;

    const nextPath = [...path, token.key];
    const resolver: ServiceResolver = {
      has: (candidate) => this.has(candidate),
      resolve: <TValue>(dependency: ServiceToken<TValue>) =>
        this.resolveIn(dependency, nextPath, requestingScope)
    };
    const value =
      registration.kind === 'value' ? registration.value : registration.factory(resolver);
    if (cache) cache.set(token.key, value);
    if (registration.kind === 'factory' && isDisposable(value)) {
      const owner =
        registration.lifetime === 'singleton' ? this.singletonResources : requestingScope.resources;
      owner.add(value);
    }
    return value;
  }

  private assertActive(): void {
    if (this.disposedState) throw new Error('Service provider is disposed');
  }
}

class ProviderScope implements ServiceScope {
  private readonly cache = new Map<symbol, unknown>();
  private readonly resources = new DisposableScope();
  private disposePromise: Promise<void> | undefined;
  private disposedState = false;

  constructor(
    readonly id: string,
    private readonly provider: ServiceProvider
  ) {
    if (!id.trim()) throw new Error('Service scope id cannot be empty');
  }

  get disposed(): boolean {
    return this.disposedState;
  }

  asResolutionScope(): ResolutionScope {
    return {
      id: this.id,
      cache: this.cache,
      resources: this.resources,
      disposed: this.disposedState
    };
  }

  has(token: ServiceToken<unknown>): boolean {
    return this.provider.has(token);
  }

  resolve<T>(token: ServiceToken<T>): T {
    return this.provider.resolveScoped(token, this);
  }

  dispose(): Promise<void> {
    if (this.disposePromise) return this.disposePromise;
    this.disposedState = true;
    this.disposePromise = this.resources.dispose().finally(() => {
      this.cache.clear();
      this.provider.releaseScope(this);
    });
    return this.disposePromise;
  }
}

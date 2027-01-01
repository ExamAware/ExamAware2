import type {
  AppHost,
  AppHostState,
  AppModule,
  ConfigService,
  Disposable,
  DisposableLike,
  ModuleContext,
  PlatformAdapter,
  ServiceResolver,
  ServiceToken
} from '@liinokit/contracts';
import { createServiceToken } from '@liinokit/contracts';
import { DisposableScope } from './disposable-scope.js';
import { ServiceCollection, ServiceProvider } from './services.js';

export const CONFIG_SERVICE_TOKEN = createServiceToken<ConfigService>('liinokit.config');
export const PLATFORM_ADAPTER_TOKEN = createServiceToken<PlatformAdapter>('liinokit.platform');

export type ConfigureServices = (services: ServiceCollection) => void;

interface ModuleRecord {
  readonly module: AppModule;
  readonly scope: import('@liinokit/contracts').ServiceScope;
  readonly context: ModuleContext;
  activation?: DisposableLike;
}

export class HostBuilder {
  private readonly services = new ServiceCollection();
  private readonly modules: AppModule[] = [];
  private config: ConfigService | undefined;
  private platform: PlatformAdapter | undefined;
  private built = false;

  private constructor(readonly appId: string) {
    if (!appId.trim()) throw new Error('Host id cannot be empty');
  }

  static create(options: { readonly appId: string }): HostBuilder {
    return new HostBuilder(options.appId);
  }

  configureServices(configure: ConfigureServices): this {
    this.assertMutable();
    configure(this.services);
    return this;
  }

  addModule(module: AppModule): this {
    this.assertMutable();
    if (this.modules.some((entry) => entry.id === module.id))
      throw new Error(`App module already added: ${module.id}`);
    this.modules.push(module);
    return this;
  }

  useConfig(config: ConfigService): this {
    this.assertMutable();
    if (this.config) throw new Error('Configuration service is already configured');
    this.config = config;
    return this;
  }

  usePlatform(platform: PlatformAdapter): this {
    this.assertMutable();
    if (this.platform) throw new Error('Platform adapter is already configured');
    this.platform = platform;
    return this;
  }

  async build(): Promise<AppHost> {
    this.assertMutable();
    this.built = true;
    if (this.config) this.services.addValue(CONFIG_SERVICE_TOKEN, this.config);
    if (this.platform) this.services.addValue(PLATFORM_ADAPTER_TOKEN, this.platform);
    const orderedModules = orderModules(this.modules);
    const provider = this.services.build();
    return new AppHostImpl(this.appId, provider, orderedModules, this.config, this.platform);
  }

  private assertMutable(): void {
    if (this.built) throw new Error('HostBuilder has already built an app host');
  }
}

class AppHostImpl implements AppHost {
  private currentState: AppHostState = 'created';
  private startedModules: ModuleRecord[] = [];
  private startPromise: Promise<void> | undefined;
  private stopPromise: Promise<void> | undefined;
  private disposePromise: Promise<void> | undefined;

  constructor(
    readonly id: string,
    private readonly provider: ServiceProvider,
    private readonly modules: readonly AppModule[],
    private readonly config?: ConfigService,
    private readonly platform?: PlatformAdapter
  ) {}

  get state(): AppHostState {
    return this.currentState;
  }

  get services(): ServiceResolver {
    return this.provider;
  }

  start(): Promise<void> {
    if (this.currentState === 'running') return Promise.resolve();
    if (this.currentState === 'starting' && this.startPromise) return this.startPromise;
    if (this.currentState !== 'created')
      return Promise.reject(new Error(`Cannot start host in state ${this.currentState}`));
    this.currentState = 'starting';
    this.startPromise = this.startCore();
    return this.startPromise;
  }

  private async startCore(): Promise<void> {
    let platformAttempted = false;
    try {
      if (this.platform) {
        platformAttempted = true;
        await this.platform.initialize();
      }
      for (const module of this.modules) {
        const scope = this.provider.createScope(`module:${module.id}`);
        const context: ModuleContext = {
          hostId: this.id,
          services: scope,
          scope,
          config: this.config,
          platform: this.platform
        };
        const record: ModuleRecord = { module, scope, context };
        this.startedModules.push(record);
        const activation = await module.install(context);
        if (
          typeof activation === 'function' ||
          (typeof activation === 'object' && activation !== null)
        ) {
          record.activation = activation;
        }
      }
      this.currentState = 'running';
    } catch (error) {
      const errors: unknown[] = [error];
      await this.cleanupStartedModules(errors);
      if (platformAttempted) {
        try {
          await this.platform?.dispose();
        } catch (cleanupError) {
          errors.push(cleanupError);
        }
      }
      try {
        await this.config?.flush();
      } catch (cleanupError) {
        errors.push(cleanupError);
      }
      this.currentState = 'stopped';
      if (errors.length === 1) throw error;
      throw new AggregateError(errors, `Host startup failed: ${this.id}`);
    }
  }

  stop(): Promise<void> {
    if (this.currentState === 'stopped') return Promise.resolve();
    if (this.stopPromise) return this.stopPromise;
    if (this.currentState === 'starting' && this.startPromise) {
      this.stopPromise = this.startPromise.then(
        () => this.stopCore(),
        () => undefined
      );
      return this.stopPromise;
    }
    this.stopPromise = this.stopCore();
    return this.stopPromise;
  }

  dispose(): Promise<void> {
    if (this.disposePromise) return this.disposePromise;
    this.disposePromise = (async () => {
      const errors: unknown[] = [];
      try {
        await this.stop();
      } catch (error) {
        errors.push(error);
      }
      try {
        await this.config?.dispose();
      } catch (error) {
        errors.push(error);
      }
      try {
        await this.provider.dispose();
      } catch (error) {
        errors.push(error);
      }
      if (errors.length > 0) throw new AggregateError(errors, `Host disposal failed: ${this.id}`);
    })();
    return this.disposePromise;
  }

  private async stopCore(): Promise<void> {
    this.currentState = 'stopping';
    const errors: unknown[] = [];
    await this.cleanupStartedModules(errors);
    try {
      await this.config?.flush();
    } catch (error) {
      errors.push(error);
    }
    try {
      await this.platform?.dispose();
    } catch (error) {
      errors.push(error);
    }
    this.currentState = 'stopped';
    if (errors.length > 0) throw new AggregateError(errors, `Host stop failed: ${this.id}`);
  }

  private async cleanupStartedModules(errors: unknown[]): Promise<void> {
    const started = this.startedModules;
    this.startedModules = [];
    for (const record of started.reverse()) {
      try {
        await record.module.uninstall?.(record.context);
      } catch (error) {
        errors.push(error);
      }
      try {
        await disposeLike(record.activation);
      } catch (error) {
        errors.push(error);
      }
      try {
        await record.scope.dispose();
      } catch (error) {
        errors.push(error);
      }
    }
  }
}

async function disposeLike(value: DisposableLike | undefined): Promise<void> {
  if (typeof value === 'function') await value();
  else await value?.dispose();
}

function orderModules(modules: readonly AppModule[]): AppModule[] {
  const byId = new Map(modules.map((module) => [module.id, module]));
  const state = new Map<string, 'visiting' | 'visited'>();
  const ordered: AppModule[] = [];
  const visit = (module: AppModule, path: string[]) => {
    const current = state.get(module.id);
    if (current === 'visiting')
      throw new Error(`App module dependency cycle: ${[...path, module.id].join(' -> ')}`);
    if (current === 'visited') return;
    state.set(module.id, 'visiting');
    for (const dependencyId of module.dependencies ?? []) {
      const dependency = byId.get(dependencyId);
      if (!dependency)
        throw new Error(`Missing app module dependency: ${module.id} -> ${dependencyId}`);
      visit(dependency, [...path, module.id]);
    }
    state.set(module.id, 'visited');
    ordered.push(module);
  };
  for (const module of modules) {
    if (!module.id.trim()) throw new Error('App module id cannot be empty');
    visit(module, []);
  }
  return ordered;
}

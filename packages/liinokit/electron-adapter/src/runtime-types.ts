import type {
  AppHost,
  AppModule,
  Awaitable,
  ConfigHandle,
  ConfigNamespace,
  CapabilityResult,
  ConfigService,
  LogLevel,
  PlatformAdapter,
  ProtocolRequest,
  ProtocolResponse,
  WindowDescriptor,
  WindowHandle
} from '@liinokit/contracts';
import type { HostBuilder, WindowManager } from '@liinokit/host';
import type { BrowserWindow, Privileges } from 'electron';
import type { ElectronDeepLinkService } from './deep-link-service.js';
import type { LogService } from './logging.js';
import type { ElectronPlatformAdapterOptions } from './platform.js';
import type { ElectronRendererOptions } from './window-options.js';

export interface ElectronRuntimeProtocol {
  readonly scheme: string;
  readonly privileges?: Privileges;
  readonly handler?: (request: ProtocolRequest) => Awaitable<ProtocolResponse>;
}

export interface ElectronRuntimeConfigContext {
  readonly config: ConfigService;
  readonly logger: LogService;
  getConfigHandle<T>(namespace: string): ConfigHandle<T> | undefined;
}

export interface ElectronRuntimeOptions {
  readonly appId: string;
  readonly appName: string;
  readonly scheme: string;
  readonly configPath?: string;
  readonly configNamespaces?: readonly ConfigNamespace<unknown>[];
  readonly logDirectory: string;
  readonly logPrefix: string;
  readonly loggerLevel: LogLevel;
  readonly platformAdapter?: ElectronRuntimePlatform;
  readonly platformOptions?: ElectronPlatformAdapterOptions;
  readonly modules?: readonly AppModule[];
  readonly configureHost?: (builder: HostBuilder) => Awaitable<void>;
  readonly renderer: ElectronRendererOptions;
  readonly preloadPath: string;
  readonly devTools?: boolean;
  readonly isPackaged?: boolean | (() => boolean);
  readonly mainWindow: WindowDescriptor;
  readonly protocols?: readonly ElectronRuntimeProtocol[];
  readonly openMainWindow: boolean;
  readonly readyTimeoutMs?: number;
  readonly singleInstance: boolean;
  readonly reopenMainOnActivate: boolean;
  readonly quitWhenAllWindowsClosed: boolean;
  readonly onConfigReady?: (context: ElectronRuntimeConfigContext) => Awaitable<void>;
  readonly onReady?: (runtime: ElectronRuntime) => Awaitable<void>;
}

export interface ElectronRuntimePlatform extends PlatformAdapter {
  setWindowResolver?(resolver: (windowId: string) => BrowserWindow | undefined): void;
  acquireSingleInstanceLockSync?(): CapabilityResult<{ readonly acquired: boolean }>;
}

export interface ElectronRuntime {
  readonly logger: LogService;
  readonly platform: ElectronRuntimePlatform;
  readonly windows: WindowManager;
  readonly deepLinks: ElectronDeepLinkService;
  readonly host: AppHost | undefined;
  readonly config: ConfigService | undefined;
  readonly configHandles: ReadonlyMap<string, ConfigHandle<unknown>>;
  getConfigHandle<T>(namespace: string): ConfigHandle<T> | undefined;
  start(): Promise<void>;
  dispose(): Promise<void>;
  openMainWindow(): Promise<WindowHandle>;
}

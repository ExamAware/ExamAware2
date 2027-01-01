import type { ConfigChangeEvent } from './config.js';
import type { DeepLinkDispatchResult, DeepLinkPayload } from './deep-link.js';
import type { LogEntry, LogFilter, RendererLogInput } from './logging.js';
import type { CapabilityAvailability, CapabilityId } from './platform.js';

export const BRIDGE_GLOBAL_KEY = 'liinokit';

export interface AppInfo {
  readonly name: string;
  readonly version: string;
  readonly platform: string;
  readonly isPackaged: boolean;
  readonly logDirectory?: string;
}

export interface PlatformSnapshot {
  readonly target: string;
  readonly capabilities: readonly CapabilityId[];
  readonly availability: readonly CapabilityAvailability[];
}

export interface AppBridge {
  info(): Promise<AppInfo>;
  platform(): Promise<PlatformSnapshot>;
  openExternal(url: string): Promise<void>;
}

export interface ConfigBridge {
  get(namespace: string): Promise<unknown>;
  update(namespace: string, patch: Record<string, unknown>): Promise<unknown>;
  replace(namespace: string, value: unknown): Promise<unknown>;
  onChanged(listener: (event: ConfigChangeEvent<unknown>) => void): () => void;
}

export interface LoggingBridge {
  push(input: RendererLogInput): void;
  list(filter?: LogFilter): Promise<readonly LogEntry[]>;
  clear(): Promise<void>;
  openDirectory(): Promise<void>;
  onEntry(listener: (entry: LogEntry) => void): () => void;
}

export interface WindowsBridge {
  readonly windowId: string;
  ready(): void;
  minimize(): void;
  toggleMaximize(): void;
  close(): void;
  isMaximized(): Promise<boolean>;
  onMaximized(listener: () => void): () => void;
  onUnmaximized(listener: () => void): () => void;
}

export interface DeepLinkBridge {
  onOpened(listener: (payload: DeepLinkPayload) => void): () => void;
  dispatch(raw: string): Promise<DeepLinkDispatchResult>;
}

export interface LiinoKitBridge {
  readonly app: AppBridge;
  readonly config: ConfigBridge;
  readonly logging: LoggingBridge;
  readonly windows: WindowsBridge;
  readonly deepLinks: DeepLinkBridge;
}

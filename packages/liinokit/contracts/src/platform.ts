import type { Awaitable, Disposable } from './lifecycle.js';
import type { CommandToken } from './contributions.js';

export const platformCapabilityIds = [
  'window.titlebar.overlay',
  'window.nativeFrame',
  'window.backdropFilter',
  'tray.nativeMenu',
  'instance.single',
  'protocol.customScheme',
  'app.activateEvent',
  'app.userModelId',
  'startup.autorun',
  'power.displayWakeLock',
  'hardware.acceleration',
  'system.nativeInfo',
  'system.notification',
  'system.directory',
  'files.accessPersistence'
] as const;

export type CapabilityId = (typeof platformCapabilityIds)[number];

export type CapabilityUnavailableReason = 'unsupported' | 'denied' | 'unavailable' | 'failed';

export type CapabilityResult<T> =
  | { readonly available: true; readonly value: T }
  | {
      readonly available: false;
      readonly reason: CapabilityUnavailableReason;
      readonly detail?: string;
    };

export type CapabilityAvailability =
  | { readonly id: CapabilityId; readonly available: true }
  | {
      readonly id: CapabilityId;
      readonly available: false;
      readonly reason: CapabilityUnavailableReason;
      readonly detail?: string;
    };

export interface PlatformCapabilities {
  readonly ids: ReadonlySet<CapabilityId>;
  has(id: CapabilityId): boolean;
  availability(id: CapabilityId): CapabilityAvailability;
}

export interface WindowPlatformOptions {
  readonly nativeFrame?: boolean;
  readonly titlebarOverlay?: boolean;
  readonly backdrop?: boolean;
}

export interface WindowPlatformService {
  configure(windowId: string, options: WindowPlatformOptions): Promise<CapabilityResult<void>>;
  setTitlebarTheme(windowId: string, theme: 'light' | 'dark'): Promise<CapabilityResult<void>>;
}

export interface StartupService {
  isEnabled(): Promise<CapabilityResult<boolean>>;
  setEnabled(enabled: boolean): Promise<CapabilityResult<void>>;
}

export interface NativeSystemInfo {
  readonly supported: boolean;
  readonly notificationEnabled: boolean;
}

export interface NativeSystemService {
  getInfo(): Promise<CapabilityResult<NativeSystemInfo>>;
  requestNotification(): Promise<CapabilityResult<boolean>>;
  requestUserDirectories(): Promise<CapabilityResult<boolean>>;
  openApplicationInfo(): Promise<CapabilityResult<void>>;
}

export interface PowerService {
  acquireDisplayWakeLock(reason?: string): Promise<CapabilityResult<Disposable>>;
}

export interface InstanceService {
  requestSingleInstanceLock(): Promise<CapabilityResult<{ readonly acquired: boolean }>>;
}

export interface ProtocolRequest {
  readonly url: string;
  readonly method: string;
  readonly headers: Readonly<Record<string, string>>;
}

export interface ProtocolResponse {
  readonly status: number;
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: Uint8Array | string;
}

export interface ProtocolService {
  register(
    scheme: string,
    handler: (request: ProtocolRequest) => Awaitable<ProtocolResponse>
  ): Promise<CapabilityResult<Disposable>>;
}

export interface TrayMenuItem {
  readonly id: string;
  readonly label: string;
  readonly enabled?: boolean;
  readonly checked?: boolean;
  readonly type?: 'normal' | 'separator' | 'checkbox';
  readonly command?: CommandToken<void, unknown>;
  readonly children?: readonly TrayMenuItem[];
}

export interface TrayOptions {
  readonly id: string;
  readonly icon: string;
  readonly tooltip?: string;
  readonly menu: readonly TrayMenuItem[];
}

export interface TrayHandle extends Disposable {
  update(options: Pick<TrayOptions, 'icon' | 'tooltip' | 'menu'>): Promise<CapabilityResult<void>>;
}

export interface TrayService {
  readonly presentation: 'native-menu' | 'custom-popover';
  create(options: TrayOptions): Promise<CapabilityResult<TrayHandle>>;
}

export interface PlatformAdapter extends Disposable {
  readonly capabilities: PlatformCapabilities;
  readonly windows: WindowPlatformService;
  readonly startup: StartupService;
  readonly system: NativeSystemService;
  readonly power: PowerService;
  readonly instance: InstanceService;
  readonly protocol: ProtocolService;
  readonly tray?: TrayService;
  initialize(): Awaitable<void>;
}

export const capabilityAvailable = <T>(value: T): CapabilityResult<T> => ({
  available: true,
  value
});

export const capabilityUnavailable = <T = never>(
  reason: CapabilityUnavailableReason,
  detail?: string
): CapabilityResult<T> => ({
  available: false,
  reason,
  detail
});

export type PlatformTarget = 'electron' | 'openharmony';

export interface PlatformCapabilities {
  target: PlatformTarget;
  supportsCast: boolean;
  supportsShare: boolean;
  supportsDiscover: boolean;
  usesNativeTrayMenu: boolean;
  supportsTitleBarOverlay: boolean;
  usesNativeWindowFrame: boolean;
  supportsSingleInstanceLock: boolean;
  supportsProtocolRegistration: boolean;
  supportsHardwareAcceleration: boolean;
  supportsBackdropFilter: boolean;
  supportsAutoStart: boolean;
  supportsApplicationModelId: boolean;
  supportsActivateEvent: boolean;
  supportsNativeSystemInfo: boolean;
  supportsScreenWakeLock: boolean;
}

export type PlatformCapabilityName = Exclude<keyof PlatformCapabilities, 'target'>;

export const platformCapabilityNames = [
  'supportsCast',
  'supportsShare',
  'supportsDiscover',
  'usesNativeTrayMenu',
  'supportsTitleBarOverlay',
  'usesNativeWindowFrame',
  'supportsSingleInstanceLock',
  'supportsProtocolRegistration',
  'supportsHardwareAcceleration',
  'supportsBackdropFilter',
  'supportsAutoStart',
  'supportsApplicationModelId',
  'supportsActivateEvent',
  'supportsNativeSystemInfo',
  'supportsScreenWakeLock'
] as const satisfies readonly PlatformCapabilityName[];

export interface ScreenWakeLock {
  acquire(reason?: string): void;
  release(): void;
  readonly active: boolean;
}

export interface NativeSystemInfo {
  supported: boolean;
  notificationEnabled: boolean;
}

export interface NativeSystemApi {
  readonly supported: boolean;
  getInfo(): Promise<NativeSystemInfo>;
  requestNotification(): Promise<boolean>;
  requestUserDirectories(): Promise<boolean>;
  openApplicationInfo(): Promise<boolean>;
}

export interface PlatformApi {
  readonly capabilities: Readonly<PlatformCapabilities>;
  hasCapability(name: PlatformCapabilityName): boolean;
  readonly nativeSystem: NativeSystemApi;
}

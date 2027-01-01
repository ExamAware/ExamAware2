export type PlatformTarget = 'electron' | 'openharmony'

export interface PlatformCapabilities {
  target: PlatformTarget
  supportsCast: boolean
  supportsShare: boolean
  supportsDiscover: boolean
  usesNativeTrayMenu: boolean
  supportsTitleBarOverlay: boolean
  usesNativeWindowFrame: boolean
  supportsSingleInstanceLock: boolean
  supportsProtocolRegistration: boolean
  supportsHardwareAcceleration: boolean
  supportsBackdropFilter: boolean
  supportsAutoStart: boolean
  supportsApplicationModelId: boolean
  supportsActivateEvent: boolean
  supportsNativeSystemInfo: boolean
  supportsScreenWakeLock: boolean
}

export interface ScreenWakeLock {
  acquire(reason?: string): void
  release(): void
  readonly active: boolean
}

export interface NativeSystemInfo {
  supported: boolean
  notificationEnabled: boolean
}

export interface DesktopNativeSystemBridge {
  readonly supported: boolean
  getInfo(): Promise<NativeSystemInfo>
  requestNotification(): Promise<boolean>
  requestUserDirectories(): Promise<boolean>
  openApplicationInfo(): Promise<boolean>
}

export interface NativeSystemCapabilities extends DesktopNativeSystemBridge {
  persistFileAccess(paths: string[]): Promise<void>
  activateFileAccess(paths: string[]): Promise<void>
}

export interface DesktopPlatformBridge {
  capabilities: PlatformCapabilities
  nativeSystem: DesktopNativeSystemBridge
}

export function resolvePlatformTarget(platform: string | undefined): PlatformTarget {
  return platform === 'openharmony' ? 'openharmony' : 'electron'
}

function createElectronCapabilities(platform: string | undefined): PlatformCapabilities {
  return {
    target: 'electron',
    supportsCast: true,
    supportsShare: true,
    supportsDiscover: true,
    usesNativeTrayMenu: false,
    supportsTitleBarOverlay: platform !== 'linux',
    usesNativeWindowFrame: false,
    supportsSingleInstanceLock: true,
    supportsProtocolRegistration: true,
    supportsHardwareAcceleration: true,
    supportsBackdropFilter: true,
    supportsAutoStart: true,
    supportsApplicationModelId: true,
    supportsActivateEvent: true,
    supportsNativeSystemInfo: false,
    supportsScreenWakeLock: false
  }
}

const openharmonyCapabilities: PlatformCapabilities = {
  target: 'openharmony',
  supportsCast: false,
  supportsShare: false,
  supportsDiscover: false,
  usesNativeTrayMenu: true,
  supportsTitleBarOverlay: false,
  usesNativeWindowFrame: true,
  supportsSingleInstanceLock: false,
  supportsProtocolRegistration: false,
  supportsHardwareAcceleration: false,
  supportsBackdropFilter: false,
  supportsAutoStart: true,
  supportsApplicationModelId: false,
  supportsActivateEvent: false,
  supportsNativeSystemInfo: true,
  supportsScreenWakeLock: true
}

export function resolvePlatformCapabilities(
  platform: string | undefined = typeof process !== 'undefined' ? process.platform : undefined
): PlatformCapabilities {
  return resolvePlatformTarget(platform) === 'openharmony'
    ? openharmonyCapabilities
    : createElectronCapabilities(platform)
}

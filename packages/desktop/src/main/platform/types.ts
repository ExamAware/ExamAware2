import type {
  NativeSystemCapabilities,
  PlatformCapabilities,
  ScreenWakeLock
} from '../../shared/platform/capabilities'

export interface AutoStartController {
  get(): boolean
  set(enabled: boolean): boolean
  wasOpenedAtLogin(): boolean
}

export interface PlatformAdapter {
  readonly capabilities: PlatformCapabilities
  initialize(): void
  requestSingleInstanceLock(): boolean
  readonly autoStart: AutoStartController
  createScreenWakeLock(): ScreenWakeLock
  readonly nativeSystem: NativeSystemCapabilities
}

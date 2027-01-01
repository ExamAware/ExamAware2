import * as electron from 'electron'
import { appLogger } from '../logging/logger'
import {
  resolvePlatformCapabilities,
  type NativeSystemCapabilities,
  type ScreenWakeLock
} from '../../shared/platform/capabilities'
import type { AutoStartController, PlatformAdapter } from './types'

type PreferenceFunction = (...args: unknown[]) => unknown

function getPreferenceFunction(name: string): PreferenceFunction | undefined {
  try {
    const preferences: unknown = electron.systemPreferences
    if (!preferences || typeof preferences !== 'object') return undefined
    const candidate = Reflect.get(preferences, name, preferences)
    return typeof candidate === 'function'
      ? (candidate as PreferenceFunction).bind(preferences)
      : undefined
  } catch {
    return undefined
  }
}

async function invokePreference(name: string, ...args: unknown[]): Promise<unknown> {
  const fn = getPreferenceFunction(name)
  if (!fn) return undefined
  return await fn(...args)
}

async function persistFileAccess(paths: string[]): Promise<void> {
  if (paths.length === 0) return
  try {
    await invokePreference('fileAccessPersist', paths)
  } catch (error) {
    appLogger.warn('[hmos] failed to persist file access', error as Error)
  }
}

async function activateFileAccess(paths: string[]): Promise<void> {
  if (paths.length === 0) return
  try {
    await invokePreference('activateFileAccessPersist', paths)
  } catch (error) {
    appLogger.warn('[hmos] failed to activate persisted file access', error as Error)
  }
}

async function getNativeInfo(): Promise<{ supported: boolean; notificationEnabled: boolean }> {
  let notificationEnabled = false
  try {
    const checkNotificationEnabled = getPreferenceFunction('checkNotificationEnabled')
    if (checkNotificationEnabled) {
      notificationEnabled = Boolean(await checkNotificationEnabled())
    }
  } catch (error) {
    appLogger.warn('[hmos] checkNotificationEnabled failed', error as Error)
  }
  return { supported: true, notificationEnabled }
}

function requestNotification(): boolean {
  const fn = getPreferenceFunction('requestNotificationPermission')
  if (!fn) return false
  fn()
  return true
}

async function requestUserDirectories(): Promise<boolean> {
  const fn = getPreferenceFunction('requestDirectoryPermission')
  if (!fn) return false
  return Boolean(await fn(null))
}

function openApplicationInfo(): boolean {
  const fn = getPreferenceFunction('openApplicationInfoEntry')
  if (!fn) return false
  fn()
  return true
}

const ohosNativeSystem: NativeSystemCapabilities = {
  supported: true,
  getInfo: getNativeInfo,
  async requestNotification() {
    return requestNotification()
  },
  async requestUserDirectories() {
    return requestUserDirectories()
  },
  async openApplicationInfo() {
    return openApplicationInfo()
  },
  persistFileAccess,
  activateFileAccess
}

function createOhosAutoStart(): AutoStartController {
  return {
    get() {
      try {
        return !!electron.app.getLoginItemSettings().openAtLogin
      } catch (error) {
        appLogger.error('autostart:get failed', error as Error)
        return false
      }
    },
    set(enabled: boolean) {
      try {
        electron.app.setLoginItemSettings({ openAtLogin: enabled })
        return true
      } catch (error) {
        appLogger.error('autostart:set failed', error as Error)
        return false
      }
    },
    wasOpenedAtLogin() {
      try {
        const settings: unknown = electron.app.getLoginItemSettings?.()
        return Boolean(
          settings &&
          typeof settings === 'object' &&
          'wasOpenedAtLogin' in settings &&
          settings.wasOpenedAtLogin
        )
      } catch {
        return false
      }
    }
  }
}

function createOhosScreenWakeLock(): ScreenWakeLock {
  let blockerId: number | null = null
  return {
    get active() {
      return blockerId !== null
    },
    acquire(reason = 'player') {
      if (blockerId !== null) return
      try {
        blockerId = electron.powerSaveBlocker.start('prevent-display-sleep')
        appLogger.info('[player] display sleep blocker started', { id: blockerId, reason })
      } catch (error) {
        appLogger.warn('[player] failed to keep display awake', error as Error)
      }
    },
    release() {
      if (blockerId === null) return
      const id = blockerId
      blockerId = null
      try {
        if (electron.powerSaveBlocker.isStarted(id)) {
          electron.powerSaveBlocker.stop(id)
        }
        appLogger.info('[player] display sleep blocker stopped', { id })
      } catch (error) {
        appLogger.warn('[player] failed to release display sleep blocker', error as Error)
      }
    }
  }
}

export function createOhosPlatform(): PlatformAdapter {
  return {
    capabilities: resolvePlatformCapabilities('openharmony'),
    initialize() {
      // The HarmonyOS EGL backend loses its context continuously on 2-in-1 devices.
      // Software rendering keeps Chromium's compositor stable until the native backend is fixed.
      electron.app.disableHardwareAcceleration()
    },
    requestSingleInstanceLock() {
      // HarmonyOS uses the UIAbility launchType for instance management.
      return true
    },
    autoStart: createOhosAutoStart(),
    createScreenWakeLock: createOhosScreenWakeLock,
    nativeSystem: ohosNativeSystem
  }
}

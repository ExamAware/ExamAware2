import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  preferences: undefined as Record<string, unknown> | undefined,
  app: {
    disableHardwareAcceleration: () => {},
    getLoginItemSettings: () => ({}),
    setLoginItemSettings: () => {}
  },
  powerSaveBlocker: {
    start: () => 1,
    stop: () => {},
    isStarted: () => true
  }
}))

vi.mock('electron', () => ({
  app: state.app,
  powerSaveBlocker: state.powerSaveBlocker,
  get systemPreferences() {
    return state.preferences
  }
}))

vi.mock('../../../src/main/logging/logger', () => ({
  appLogger: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn()
  }
}))

import { createOhosPlatform } from '../../../src/main/platform/ohos'

type PreferenceCall = { method: string; args: unknown[]; self: unknown }

function createPreferences(): {
  prefs: Record<string, unknown>
  calls: PreferenceCall[]
} {
  const calls: PreferenceCall[] = []
  const prefs: Record<string, unknown> = {
    checkNotificationEnabled(this: unknown) {
      calls.push({ method: 'checkNotificationEnabled', args: [], self: this })
      if (this !== prefs) throw new TypeError('Illegal invocation: SystemPreferences')
      return true
    },
    requestNotificationPermission(this: unknown) {
      calls.push({ method: 'requestNotificationPermission', args: [], self: this })
      if (this !== prefs) throw new TypeError('Illegal invocation: SystemPreferences')
      return undefined
    },
    requestDirectoryPermission(this: unknown, path: string | null) {
      calls.push({ method: 'requestDirectoryPermission', args: [path], self: this })
      if (this !== prefs) throw new TypeError('Illegal invocation: SystemPreferences')
      return Promise.resolve(true)
    },
    openApplicationInfoEntry(this: unknown) {
      calls.push({ method: 'openApplicationInfoEntry', args: [], self: this })
      if (this !== prefs) throw new TypeError('Illegal invocation: SystemPreferences')
      return undefined
    },
    fileAccessPersist(this: unknown, paths: string[]) {
      calls.push({ method: 'fileAccessPersist', args: [paths], self: this })
      if (this !== prefs) throw new TypeError('Illegal invocation: SystemPreferences')
      return Promise.resolve()
    },
    activateFileAccessPersist(this: unknown, paths: string[]) {
      calls.push({ method: 'activateFileAccessPersist', args: [paths], self: this })
      if (this !== prefs) throw new TypeError('Illegal invocation: SystemPreferences')
      return Promise.resolve()
    }
  }
  return { prefs, calls }
}

describe('OHOS native system preferences bridge', () => {
  beforeEach(() => {
    state.preferences = undefined
  })

  it('calls each systemPreferences method with systemPreferences as this', async () => {
    const { prefs, calls } = createPreferences()
    state.preferences = prefs
    const { nativeSystem } = createOhosPlatform()

    await expect(nativeSystem.getInfo()).resolves.toEqual({
      supported: true,
      notificationEnabled: true
    })
    await expect(nativeSystem.requestNotification()).resolves.toBe(true)
    await expect(nativeSystem.requestUserDirectories()).resolves.toBe(true)
    await expect(nativeSystem.persistFileAccess(['/data/a'])).resolves.toBeUndefined()
    await expect(nativeSystem.activateFileAccess(['/data/b'])).resolves.toBeUndefined()
    await expect(nativeSystem.openApplicationInfo()).resolves.toBe(true)

    expect(calls).toEqual([
      { method: 'checkNotificationEnabled', args: [], self: prefs },
      { method: 'requestNotificationPermission', args: [], self: prefs },
      { method: 'requestDirectoryPermission', args: [null], self: prefs },
      { method: 'fileAccessPersist', args: [['/data/a']], self: prefs },
      { method: 'activateFileAccessPersist', args: [['/data/b']], self: prefs },
      { method: 'openApplicationInfoEntry', args: [], self: prefs }
    ])
  })

  it('returns safe defaults when the native methods are unavailable', async () => {
    state.preferences = {}
    const { nativeSystem } = createOhosPlatform()

    await expect(nativeSystem.getInfo()).resolves.toEqual({
      supported: true,
      notificationEnabled: false
    })
    await expect(nativeSystem.requestNotification()).resolves.toBe(false)
    await expect(nativeSystem.requestUserDirectories()).resolves.toBe(false)
    await expect(nativeSystem.persistFileAccess(['/data/a'])).resolves.toBeUndefined()
    await expect(nativeSystem.activateFileAccess(['/data/b'])).resolves.toBeUndefined()
    await expect(nativeSystem.openApplicationInfo()).resolves.toBe(false)
  })

  it('falls back safely when systemPreferences itself is unavailable', async () => {
    state.preferences = undefined
    const { nativeSystem } = createOhosPlatform()

    await expect(nativeSystem.getInfo()).resolves.toEqual({
      supported: true,
      notificationEnabled: false
    })
    await expect(nativeSystem.requestNotification()).resolves.toBe(false)
    await expect(nativeSystem.requestUserDirectories()).resolves.toBe(false)
    await expect(nativeSystem.persistFileAccess(['/data/a'])).resolves.toBeUndefined()
    await expect(nativeSystem.activateFileAccess(['/data/b'])).resolves.toBeUndefined()
    await expect(nativeSystem.openApplicationInfo()).resolves.toBe(false)
  })
})

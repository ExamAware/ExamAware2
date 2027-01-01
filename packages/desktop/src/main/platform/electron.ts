import * as electron from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { appLogger } from '../logging/logger'
import {
  resolvePlatformCapabilities,
  type NativeSystemCapabilities,
  type ScreenWakeLock
} from '../../shared/platform/capabilities'
import type { AutoStartController, PlatformAdapter } from './types'

function getLinuxDesktopEntryPath(): string {
  const fileName = electron.app.getName().replace(/\s+/g, '-')
  return path.join(electron.app.getPath('home'), '.config', 'autostart', `${fileName}.desktop`)
}

function buildDesktopEntry(options: {
  name: string
  comment?: string
  exec: string
  icon?: string
}): string {
  const escapedExec = options.exec.replace(/\\/g, '\\\\').replace(/ /g, '\\ ')
  const iconLine = options.icon ? `Icon=${options.icon}` : ''
  return (
    [
      '[Desktop Entry]',
      'Type=Application',
      `Name=${options.name}`,
      `Comment=${options.comment || ''}`,
      `Exec=${escapedExec}`,
      'Terminal=false',
      'X-GNOME-Autostart-enabled=true',
      iconLine,
      'Categories=Utility;'
    ]
      .filter(Boolean)
      .join('\n') + '\n'
  )
}

function getLinuxIconPath(): string | undefined {
  try {
    const candidates = [
      path.join(process.resourcesPath || '', 'icon.png'),
      path.join(__dirname, '../../resources/icon.png')
    ]
    return candidates.find((candidate) => candidate && fs.existsSync(candidate))
  } catch {
    return undefined
  }
}

function createElectronAutoStart(): AutoStartController {
  return {
    get() {
      try {
        if (process.platform === 'darwin' || process.platform === 'win32') {
          return !!electron.app.getLoginItemSettings().openAtLogin
        }
        if (process.platform === 'linux') {
          return fs.existsSync(getLinuxDesktopEntryPath())
        }
      } catch (error) {
        appLogger.error('autostart:get failed', error as Error)
      }
      return false
    },
    set(enabled: boolean) {
      try {
        if (process.platform === 'darwin' || process.platform === 'win32') {
          electron.app.setLoginItemSettings({ openAtLogin: enabled })
          return true
        }
        if (process.platform === 'linux') {
          const file = getLinuxDesktopEntryPath()
          if (!enabled) {
            try {
              fs.unlinkSync(file)
            } catch {}
            return true
          }

          fs.mkdirSync(path.dirname(file), { recursive: true })
          const executable = process.env.APPIMAGE || process.execPath
          fs.writeFileSync(
            file,
            buildDesktopEntry({
              name: electron.app.getName(),
              comment: 'Start this application on login',
              exec: `${executable} --autostart`,
              icon: getLinuxIconPath()
            }),
            'utf-8'
          )
          return true
        }
      } catch (error) {
        appLogger.error('autostart:set failed', error as Error)
        return false
      }
      return false
    },
    wasOpenedAtLogin() {
      try {
        if (process.platform === 'darwin' || process.platform === 'win32') {
          const settings: unknown = electron.app.getLoginItemSettings?.()
          if (
            settings &&
            typeof settings === 'object' &&
            'wasOpenedAtLogin' in settings &&
            settings.wasOpenedAtLogin
          ) {
            return true
          }
        }
      } catch {}
      return false
    }
  }
}

const noopNativeSystem: NativeSystemCapabilities = {
  supported: false,
  async getInfo() {
    return { supported: false, notificationEnabled: false }
  },
  async requestNotification() {
    return false
  },
  async requestUserDirectories() {
    return false
  },
  async openApplicationInfo() {
    return false
  },
  async persistFileAccess() {},
  async activateFileAccess() {}
}

function createNoopScreenWakeLock(): ScreenWakeLock {
  return {
    active: false,
    acquire() {},
    release() {}
  }
}

export function createElectronPlatform(): PlatformAdapter {
  return {
    capabilities: resolvePlatformCapabilities(process.platform),
    initialize() {},
    requestSingleInstanceLock() {
      return electron.app.requestSingleInstanceLock()
    },
    autoStart: createElectronAutoStart(),
    createScreenWakeLock: createNoopScreenWakeLock,
    nativeSystem: noopNativeSystem
  }
}

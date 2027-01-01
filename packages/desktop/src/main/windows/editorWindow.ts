import { BrowserWindow } from 'electron'
import { ipcChannels } from '../../shared/ipc/channels'
import { sendIpcEvent } from '../../shared/ipc/sender'
import { windowManager } from './windowManager'
import {
  applyTitleBarOverlay,
  attachTitleBarOverlayLifecycle,
  buildWindowTitleBarOptions
} from './titleBarOverlay'
import { platform } from '../platform'

export function createEditorWindow(filePath?: string): BrowserWindow {
  return windowManager.open(({ commonOptions }) => {
    const winOptions: Electron.BrowserWindowConstructorOptions = {
      ...commonOptions(),
      width: 920,
      height: 700,
      ...(platform.capabilities.usesNativeWindowFrame ? { title: '考试编辑器' } : {}),
      ...buildWindowTitleBarOptions()
    }

    if (platform.capabilities.supportsTitleBarOverlay && process.platform === 'darwin') {
      // macOS 交通灯位置可选
      winOptions.trafficLightPosition = { x: 10, y: 10 }
    }

    return {
      id: 'editor',
      route: 'editor',
      options: winOptions,
      setup(win) {
        applyTitleBarOverlay(win)
        attachTitleBarOverlayLifecycle(win)
        const FORCE_CLOSE_FLAG = '__ea_force_close__'

        // Intercept close to ask renderer; renderer will call back with window-close IPC when confirmed
        win.on('close', (e) => {
          if ((win as any)[FORCE_CLOSE_FLAG]) {
            delete (win as any)[FORCE_CLOSE_FLAG]
            return
          }
          e.preventDefault()
          try {
            sendIpcEvent(win.webContents, ipcChannels.windows.requestEditorClose)
          } catch {}
        })

        win.on('ready-to-show', () => {
          if (filePath) {
            sendIpcEvent(win.webContents, ipcChannels.windows.openFileAtStartup, filePath)
          }
        })
      }
    }
  }) as unknown as BrowserWindow
}

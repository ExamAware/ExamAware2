import { BrowserWindow } from 'electron'
import { windowManager } from './windowManager'
import {
  applyTitleBarOverlay,
  attachTitleBarOverlayLifecycle,
  buildWindowTitleBarOptions
} from './titleBarOverlay'

export function createPluginStoreWindow(): BrowserWindow {
  return windowManager.open(({ commonOptions }) => {
    const options: Electron.BrowserWindowConstructorOptions = {
      ...commonOptions(),
      width: 1120,
      height: 780,
      minWidth: 960,
      minHeight: 640,
      ...buildWindowTitleBarOptions(),
      title: '插件商店'
    }

    return {
      id: 'plugin-store',
      route: 'plugin-store',
      options,
      setup(win) {
        applyTitleBarOverlay(win)
        attachTitleBarOverlayLifecycle(win)
      }
    }
  }) as unknown as BrowserWindow
}

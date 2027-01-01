import { BrowserWindow } from 'electron'
import { windowManager } from './windowManager'
import { platform } from '../platform'

export function createLogsWindow(): BrowserWindow {
  return windowManager.open(({ commonOptions }) => {
    const options: Electron.BrowserWindowConstructorOptions = {
      ...commonOptions(),
      width: 900,
      height: 640,
      ...(platform.capabilities.supportsTitleBarOverlay
        ? {
            titleBarStyle: 'hidden' as const,
            titleBarOverlay: { color: 'rgba(0,0,0,0)', height: 35, symbolColor: '#fff' }
          }
        : {}),
      title: '日志'
    }

    return {
      id: 'logs',
      route: 'logs',
      options
    }
  }) as unknown as BrowserWindow
}

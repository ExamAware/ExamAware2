import { BrowserWindow } from 'electron'
import { windowManager } from './windowManager'
import { buildWindowTitleBarOptions } from './titleBarOverlay'

export function createLogsWindow(): BrowserWindow {
  return windowManager.open(({ commonOptions }) => {
    const options: Electron.BrowserWindowConstructorOptions = {
      ...commonOptions(),
      width: 900,
      height: 640,
      ...buildWindowTitleBarOptions('dark'),
      title: '日志'
    }

    return {
      id: 'logs',
      route: 'logs',
      options
    }
  }) as unknown as BrowserWindow
}

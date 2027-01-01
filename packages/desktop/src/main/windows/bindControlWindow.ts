import { BrowserWindow } from 'electron'
import { windowManager } from './windowManager'
import {
  applyTitleBarOverlay,
  attachTitleBarOverlayLifecycle,
  buildWindowTitleBarOptions
} from './titleBarOverlay'

export function createBindControlWindow(): BrowserWindow {
  return windowManager.open(({ commonOptions }) => ({
    id: 'bind-control',
    route: 'bind-control',
    options: {
      ...commonOptions(),
      width: 640,
      height: 720,
      minWidth: 560,
      minHeight: 620,
      ...buildWindowTitleBarOptions(),
      title: '绑定学校集控'
    },
    setup(win) {
      applyTitleBarOverlay(win)
      attachTitleBarOverlayLifecycle(win)
    }
  }))
}

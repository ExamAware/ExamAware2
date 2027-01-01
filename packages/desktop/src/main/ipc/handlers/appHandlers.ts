import { app, BrowserWindow, dialog, type MessageBoxOptions, type WebContents } from 'electron'
import { ipcChannels } from '../../../shared/ipc/channels'
import { appLogger } from '../../logging/logger'
import { controlService } from '../../control/controlService'
import { createMainWindow } from '../../windows/mainWindow'
import type { IpcRegistrar } from '../ipcRegistrar'
import { deepLinkManager } from '../../deepLink/deepLinkManager'
import { platform } from '../../platform'

export function registerAppHandlers(ipc: IpcRegistrar) {
  ipc.handle(ipcChannels.system.nativeInfo, () => platform.nativeSystem.getInfo())
  ipc.handle(ipcChannels.system.requestNotification, () =>
    platform.nativeSystem.requestNotification()
  )
  ipc.handle(ipcChannels.system.requestUserDirectories, () =>
    platform.nativeSystem.requestUserDirectories()
  )
  ipc.handle(ipcChannels.system.openApplicationInfo, () =>
    platform.nativeSystem.openApplicationInfo()
  )
  ipc.handle(ipcChannels.app.getInfo, () => ({
    name: app.getName(),
    version: app.getVersion(),
    platform: process.platform,
    packaged: app.isPackaged
  }))
  ipc.on(ipcChannels.app.ping, () => appLogger.debug('[ipc] pong'))
  ipc.handle(ipcChannels.app.getVersion, () => app.getVersion())
  ipc.handle(ipcChannels.app.showMessageBox, (event, options: MessageBoxOptions) =>
    showMessageBox(event, options)
  )
  ipc.handle(ipcChannels.app.getAutoStart, () => platform.autoStart.get())
  ipc.handle(ipcChannels.app.setAutoStart, (_event, enabled) => platform.autoStart.set(enabled))
  ipc.handle(ipcChannels.deepLink.dispatch, (_event, url) => deepLinkManager.dispatch(url))
  ipc.on(ipcChannels.windows.openMain, () => createMainWindow())
  ipc.on(ipcChannels.app.quit, () => {
    if (controlService.isQuitPrevented()) {
      appLogger.warn('[app] quit blocked by control policy')
      return
    }
    ;(app as any).isQuitting = true
    app.quit()
  })
}

function showMessageBox(event: { sender: WebContents }, options: MessageBoxOptions) {
  const window = BrowserWindow.fromWebContents(event.sender)
  return window ? dialog.showMessageBox(window, options) : dialog.showMessageBox(options)
}

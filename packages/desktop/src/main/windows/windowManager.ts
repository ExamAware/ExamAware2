import { BrowserWindow, ipcMain, nativeTheme, shell } from 'electron'
import type { MainContext } from '../runtime/mainContext'
import * as path from 'path'
import { isDevelopmentRuntime } from '../runtime/devMode'
import { platform } from '../platform'
import { appLogger } from '../logging/logger'
import { getConfig, onConfigChanged } from '../config/configStore'
import { ipcChannels } from '../../shared/ipc/channels'
import { resolvePreloadEntryPath } from './preloadEntry'

export interface CreateContext {
  isDev: boolean
  resolveRendererUrl: (route: string) => string | { file: string; hash: string }
  commonOptions: () => Electron.BrowserWindowConstructorOptions
}

export interface WindowFactoryResult {
  id: string
  route: string
  options: Electron.BrowserWindowConstructorOptions
  setup?: (win: BrowserWindow) => void | (() => void)
  externalOpenHandler?: boolean
}

type WindowRecord = { win: BrowserWindow; cleanup?: () => void }

const LIGHT_BG = '#f5f6f7'
const DARK_BG = '#0f172a'

export class WindowManager {
  private windows = new Map<string, WindowRecord>()
  private ctx: MainContext | undefined
  private backgroundColor = LIGHT_BG
  private disposeConfigWatcher: (() => void) | undefined
  private nativeThemeListener: (() => void) | undefined

  setContext(ctx: MainContext) {
    this.ctx = ctx
    this.refreshBackgroundColor()
    this.disposeConfigWatcher?.()
    this.disposeConfigWatcher = onConfigChanged(() => this.refreshBackgroundColor())
    if (!this.nativeThemeListener) {
      this.nativeThemeListener = () => this.refreshBackgroundColor()
      nativeTheme.on('updated', this.nativeThemeListener)
    }
  }

  get(id: string): BrowserWindow | undefined {
    return this.windows.get(id)?.win
  }

  isOpen(id: string): boolean {
    return this.windows.has(id) && !this.windows.get(id)!.win.isDestroyed()
  }

  close(id: string): void {
    const rec = this.windows.get(id)
    if (rec) {
      rec.win.close()
    }
  }

  open(factory: (ctx: CreateContext) => WindowFactoryResult, forceRecreate = false): BrowserWindow {
    const ctx: CreateContext = {
      isDev: isDevelopmentRuntime,
      resolveRendererUrl: (route: string) => {
        if (isDevelopmentRuntime && process.env['ELECTRON_RENDERER_URL']) {
          return `${process.env['ELECTRON_RENDERER_URL']}#/${route}`
        }
        return { file: path.resolve(__dirname, '../renderer/index.html'), hash: route }
      },
      commonOptions: () => ({
        show: false,
        autoHideMenuBar: true,
        // Follow theme background to avoid white flash during hide/close
        backgroundColor: this.backgroundColor,
        webPreferences: {
          preload: resolvePreloadEntryPath(__dirname),
          sandbox: false,
          devTools: isDevelopmentRuntime
        }
      })
    }

    const { id, route, options, setup, externalOpenHandler = true } = factory(ctx)
    // 插件窗口可以提供额外选项，但发行版的 DevTools 禁令必须在最终边界生效。
    const browserWindowOptions = isDevelopmentRuntime
      ? options
      : {
          ...options,
          webPreferences: {
            ...options.webPreferences,
            devTools: false
          }
        }

    const existing = this.windows.get(id)
    if (existing && !existing.win.isDestroyed() && !forceRecreate) {
      const { win } = existing
      try {
        let didRevive = false
        if (win.isMinimized()) {
          win.restore()
          didRevive = true
        }
        if (!win.isVisible()) {
          win.show()
          didRevive = true
        }
        if (didRevive && !win.isFocused()) {
          win.focus()
        }
      } catch (error) {
        appLogger.error('[windowManager] failed to revive existing window', error as Error)
      }
      return win
    }

    if (existing && !existing.win.isDestroyed()) {
      existing.win.destroy()
      this.windows.delete(id)
    }

    const win = new BrowserWindow(browserWindowOptions)
    const createdAt = performance.now()
    // track window for disposal safety
    this.ctx?.windows.track(win)

    const showWindow = (reason: 'renderer-ready' | 'ready-to-show' | 'fallback') => {
      try {
        if (!win.isDestroyed() && !win.isVisible()) {
          win.show()
          // OHOS can display a newly created window without activating it, which
          // leaves the renderer unresponsive to input until the tray-revive path
          // calls focus(). Match that activation path only on OHOS.
          if (platform.capabilities.target === 'openharmony') {
            try {
              win.focus()
            } catch (error) {
              appLogger.warn('[windowManager] failed to focus window', error as Error)
            }
          }
          appLogger.info('[windowManager] window shown', {
            id,
            route,
            reason,
            elapsedMs: Math.round(performance.now() - createdAt)
          })
        }
      } catch (error) {
        appLogger.error('[windowManager] failed to show window', error as Error)
      }
    }

    const onRendererReady = (event: Electron.IpcMainEvent, payload?: { windowId?: number }) => {
      if (event.sender !== win.webContents) return
      if (payload?.windowId && payload.windowId !== win.id) return
      showWindow('renderer-ready')
    }
    const onReadyToShow = () => showWindow('ready-to-show')

    ipcMain.on(ipcChannels.windows.rendererReady.channel, onRendererReady)
    win.once('ready-to-show', onReadyToShow)
    const showFallbackTimer = setTimeout(() => {
      if (!win.isDestroyed() && !win.isVisible()) {
        appLogger.warn('[windowManager] renderer ready timeout, showing window anyway', {
          id,
          route
        })
        showWindow('fallback')
      }
    }, 5000)

    // default: open external links in system browser
    if (externalOpenHandler) {
      win.webContents.setWindowOpenHandler((details) => {
        shell.openExternal(details.url)
        return { action: 'deny' }
      })
    }

    // Load renderer by route
    const resolved = ctx.resolveRendererUrl(route)
    if (typeof resolved === 'string') {
      win.loadURL(resolved)
    } else {
      win.loadFile(resolved.file, { hash: resolved.hash })
    }

    let cleanup: (() => void) | undefined
    if (setup) {
      const res = setup(win)
      if (typeof res === 'function') cleanup = res
    }

    win.on('closed', () => {
      if (cleanup) {
        try {
          cleanup()
        } catch {}
      }
      clearTimeout(showFallbackTimer)
      ipcMain.off(ipcChannels.windows.rendererReady.channel, onRendererReady)
      win.off('ready-to-show', onReadyToShow)
      this.windows.delete(id)
    })

    this.windows.set(id, { win, cleanup })
    return win
  }

  private refreshBackgroundColor() {
    try {
      const mode = (getConfig('appearance.theme', 'auto') as 'light' | 'dark' | 'auto') ?? 'auto'
      const useDark = mode === 'dark' || (mode === 'auto' && nativeTheme.shouldUseDarkColors)
      const next = useDark ? DARK_BG : LIGHT_BG
      this.backgroundColor = next
      for (const { win } of this.windows.values()) {
        try {
          if (!win.isDestroyed()) {
            win.setBackgroundColor(next)
          }
        } catch {}
      }
    } catch (error) {
      appLogger.warn('[windowManager] refreshBackgroundColor failed', error as Error)
    }
  }
}

export const windowManager = new WindowManager()

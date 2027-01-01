import type { BrowserWindowConstructorOptions } from 'electron'
import type { PluginRuntimeContext } from './types'

export interface CreateEauiWindowOptions {
  routeId?: string
  electronWindow?: {
    width?: number
    height?: number
    title?: string
    resizable?: boolean
    fullscreenable?: boolean
    show?: boolean
    extraOptions?: BrowserWindowConstructorOptions
  }
  buildUi: (ctx: PluginRuntimeContext) => void
}

interface DesktopWindowOpenPayload {
  id: string
  route: string
  options: BrowserWindowConstructorOptions
}

interface DesktopWindowOpenResult {
  id: string
  browserWindowId: number
}

const defaultRoute = 'plugin-eaui-window'

function getWindowOpen(
  ctx: PluginRuntimeContext
):
  | ((payload: DesktopWindowOpenPayload) => Promise<DesktopWindowOpenResult | undefined>)
  | undefined {
  const desktopApi = ctx.desktopApi
  if (!desktopApi || typeof desktopApi !== 'object' || !('ui' in desktopApi)) return undefined
  const ui = desktopApi.ui
  if (!ui || typeof ui !== 'object' || !('windows' in ui)) return undefined
  const windows = ui.windows
  if (!windows || typeof windows !== 'object' || !('open' in windows)) return undefined
  const open = windows.open
  if (typeof open !== 'function') return undefined
  return (payload) => open.call(windows, payload) as Promise<DesktopWindowOpenResult | undefined>
}

function usesNativeWindowFrame(ctx: PluginRuntimeContext): boolean {
  const desktopApi = ctx.desktopApi
  if (!desktopApi || typeof desktopApi !== 'object' || !('platform' in desktopApi)) {
    return false
  }
  const platform = desktopApi.platform
  if (!platform || typeof platform !== 'object' || !('capabilities' in platform)) {
    return false
  }
  const capabilities = platform.capabilities
  return (
    !!capabilities &&
    typeof capabilities === 'object' &&
    'usesNativeWindowFrame' in capabilities &&
    capabilities.usesNativeWindowFrame === true
  )
}

// Helper: open a dedicated Electron window (via desktopApi.ui.windows) and build eaui UI only inside it.
export async function createEauiWindowForPlugin(
  ctx: PluginRuntimeContext,
  options: CreateEauiWindowOptions
) {
  if (ctx.app !== 'renderer') return

  const routeId = options.routeId ?? defaultRoute
  const hashMarker = `#/${routeId}`
  const location: unknown =
    typeof globalThis !== 'undefined' && 'location' in globalThis ? globalThis.location : undefined
  const isPluginWindow =
    !!location &&
    typeof location === 'object' &&
    'hash' in location &&
    typeof location.hash === 'string' &&
    location.hash.includes(hashMarker)

  // In main renderer: spawn the dedicated Electron window, then bail out.
  if (!isPluginWindow) {
    try {
      const extraOptionsInput = options.electronWindow?.extraOptions ?? {}
      const extraOptions: BrowserWindowConstructorOptions = usesNativeWindowFrame(ctx)
        ? { ...extraOptionsInput }
        : {
            frame: false,
            titleBarStyle: 'hidden',
            titleBarOverlay: { height: 36 },
            ...extraOptionsInput
          }

      const openWindow = getWindowOpen(ctx)
      const opened = await openWindow?.({
        id: routeId,
        route: routeId,
        options: {
          width: options.electronWindow?.width ?? 480,
          height: options.electronWindow?.height ?? 420,
          title: options.electronWindow?.title ?? 'Plugin Window',
          resizable: options.electronWindow?.resizable ?? true,
          fullscreenable: options.electronWindow?.fullscreenable ?? false,
          show: options.electronWindow?.show ?? true,
          ...extraOptions
        }
      })
      if (!opened) {
        ctx.logger.warn('[eaui helper] desktopApi.ui.windows.open unavailable')
      }
    } catch (err) {
      ctx.logger.error('[eaui helper] failed to open plugin window', err)
    }
    return
  }

  options.buildUi(ctx)
}

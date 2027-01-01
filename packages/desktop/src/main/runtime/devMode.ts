import { is } from '@electron-toolkit/utils'
import { resolvePlatformTarget } from '../../shared/platform/capabilities'

// HarmonyOS HAP builds run packaged resources and have no Vite dev server, but the
// OpenHarmony Electron runtime reports app.isPackaged as false. Treat that runtime
// as packaged so production window defaults and DevTools restrictions still apply.
export const isDevelopmentRuntime =
  is.dev && resolvePlatformTarget(process.platform) !== 'openharmony'

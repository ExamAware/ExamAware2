import type { PlatformApi } from '@dsz-examaware/plugin-sdk'
import {
  resolvePlatformCapabilities,
  type DesktopNativeSystemBridge,
  type PlatformCapabilities
} from '../../../shared/platform/capabilities'

function currentWindowApi(): Window['api'] | undefined {
  return typeof window === 'undefined' ? undefined : window.api
}

export function getPlatformCapabilities(): PlatformCapabilities {
  return (
    currentWindowApi()?.platform?.capabilities ??
    resolvePlatformCapabilities(currentWindowApi()?.windows?.platform)
  )
}

const unavailableNativeSystem: DesktopNativeSystemBridge = {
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
  }
}

export function getNativeSystemCapabilities(): DesktopNativeSystemBridge {
  return currentWindowApi()?.platform?.nativeSystem ?? unavailableNativeSystem
}

export const desktopPlatform = {
  get capabilities(): PlatformCapabilities {
    return getPlatformCapabilities()
  },
  get nativeSystem(): DesktopNativeSystemBridge {
    return getNativeSystemCapabilities()
  }
}

export function createDesktopPlatformApi(): PlatformApi {
  return {
    get capabilities() {
      return getPlatformCapabilities()
    },
    hasCapability(name) {
      return Boolean(getPlatformCapabilities()[name])
    },
    nativeSystem: {
      get supported() {
        return getNativeSystemCapabilities().supported
      },
      getInfo: () => getNativeSystemCapabilities().getInfo(),
      requestNotification: () => getNativeSystemCapabilities().requestNotification(),
      requestUserDirectories: () => getNativeSystemCapabilities().requestUserDirectories(),
      openApplicationInfo: () => getNativeSystemCapabilities().openApplicationInfo()
    }
  }
}

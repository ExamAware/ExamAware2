import { resolvePlatformTarget } from '../../shared/platform/capabilities'
import { createElectronPlatform } from './electron'
import { createOhosPlatform } from './ohos'
import type { PlatformAdapter } from './types'

const target = resolvePlatformTarget(process.platform)

export const platform: PlatformAdapter =
  target === 'openharmony' ? createOhosPlatform() : createElectronPlatform()

export type { AutoStartController, PlatformAdapter } from './types'

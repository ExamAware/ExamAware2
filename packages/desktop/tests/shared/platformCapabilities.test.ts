import { describe, expect, it } from 'vitest'
import { resolvePlatformCapabilities } from '../../src/shared/platform/capabilities'

describe('resolvePlatformCapabilities', () => {
  it.each(['darwin', 'win32', 'linux'])(
    'enables backdrop filter support on Electron platform %s',
    (platform) => {
      expect(resolvePlatformCapabilities(platform)).toMatchObject({
        target: 'electron',
        supportsHardwareAcceleration: true,
        supportsBackdropFilter: true
      })
    }
  )

  it('disables backdrop filter support on OpenHarmony', () => {
    expect(resolvePlatformCapabilities('openharmony')).toMatchObject({
      target: 'openharmony',
      supportsHardwareAcceleration: false,
      supportsBackdropFilter: false,
      usesNativeWindowFrame: true
    })
  })
})

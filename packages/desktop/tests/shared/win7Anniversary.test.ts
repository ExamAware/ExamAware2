import { describe, expect, it } from 'vitest'
import {
  WINDOWS_7_ANNIVERSARY_UTC_OFFSET_HOURS,
  WINDOWS_7_RELEASE_DAY,
  WINDOWS_7_RELEASE_MONTH,
  isWindows7Anniversary
} from '../../src/shared/win7Anniversary'

describe('isWindows7Anniversary', () => {
  it('matches October 22 in UTC+8 from an injected epoch', () => {
    expect(WINDOWS_7_ANNIVERSARY_UTC_OFFSET_HOURS).toBe(8)
    expect(WINDOWS_7_RELEASE_MONTH).toBe(9)
    expect(WINDOWS_7_RELEASE_DAY).toBe(22)
    expect(isWindows7Anniversary(Date.UTC(2025, 9, 21, 16, 0, 0))).toBe(true)
    expect(isWindows7Anniversary(Date.UTC(2025, 9, 22, 4, 0, 0))).toBe(true)
    expect(isWindows7Anniversary(Date.UTC(2025, 9, 22, 15, 59, 59, 999))).toBe(true)
  })

  it('rejects UTC+8 timezone boundaries and other months', () => {
    expect(isWindows7Anniversary(Date.UTC(2025, 9, 21, 15, 59, 59, 999))).toBe(false)
    expect(isWindows7Anniversary(Date.UTC(2025, 9, 22, 16, 0, 0))).toBe(false)
    expect(isWindows7Anniversary(Date.UTC(2025, 8, 22, 4, 0, 0))).toBe(false)
    expect(isWindows7Anniversary(Date.UTC(2025, 10, 22, 4, 0, 0))).toBe(false)
  })
})

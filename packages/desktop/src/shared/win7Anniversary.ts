export const WINDOWS_7_RELEASE_MONTH = 9
export const WINDOWS_7_RELEASE_DAY = 22
export const WINDOWS_7_ANNIVERSARY_UTC_OFFSET_HOURS = 8

const UTC_OFFSET_MS = WINDOWS_7_ANNIVERSARY_UTC_OFFSET_HOURS * 60 * 60 * 1000

export function isWindows7Anniversary(timestampMs: number): boolean {
  const date = new Date(timestampMs + UTC_OFFSET_MS)
  return (
    date.getUTCMonth() === WINDOWS_7_RELEASE_MONTH && date.getUTCDate() === WINDOWS_7_RELEASE_DAY
  )
}

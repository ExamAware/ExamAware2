import { performance } from 'node:perf_hooks'
import { isWindows7Anniversary } from '../shared/win7Anniversary'
import { getNtpNowMs, syncTimeWithNTP } from './timeSync/ntpClient'
import { isDevelopmentRuntime } from './runtime/devMode'

// A short, silent check is only attempted when no NTP anchor exists yet.
const NTP_CHECK_TIMEOUT_MS = 500
// Keep the decision in memory for a short monotonic interval to avoid repeated lookups.
const CHECK_CACHE_TTL_MS = 30_000

let cachedDecision: { value: boolean; monotonicMs: number } | null = null
let pendingDecision: Promise<boolean> | null = null

export function shouldOpenDetachedAboutWindow(): Promise<boolean> {
  // Development builds can exercise the detached About window directly.
  if (isDevelopmentRuntime) return Promise.resolve(true)
  const now = performance.now()
  if (cachedDecision && now - cachedDecision.monotonicMs < CHECK_CACHE_TTL_MS) {
    return Promise.resolve(cachedDecision.value)
  }
  if (pendingDecision) return pendingDecision
  pendingDecision = (async () => {
    let ntpNow = getNtpNowMs()
    if (ntpNow === null) {
      try {
        await syncTimeWithNTP(undefined, { silent: true, timeoutMs: NTP_CHECK_TIMEOUT_MS })
        ntpNow = getNtpNowMs()
      } catch {
        ntpNow = null
      }
    }
    // Evaluate in UTC+8 from the authoritative NTP epoch, never system local time.
    const value = ntpNow !== null && isWindows7Anniversary(ntpNow)
    cachedDecision = { value, monotonicMs: performance.now() }
    return value
  })().finally(() => {
    pendingDecision = null
  })
  return pendingDecision
}

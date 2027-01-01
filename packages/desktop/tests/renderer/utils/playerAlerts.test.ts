import { describe, expect, it } from 'vitest'
import { formatExamAlertMessage } from '../../../src/renderer/src/utils/playerAlerts'

describe('formatExamAlertMessage', () => {
  it('formats an integer alert time as minutes until the exam ends', () => {
    expect(formatExamAlertMessage({ name: 'Math' }, 15)).toBe('Math 将在 15 分钟后结束')
  })

  it('preserves fractional alert minutes', () => {
    expect(formatExamAlertMessage({ name: 'Math' }, 15.5)).toBe('Math 将在 15.5 分钟后结束')
  })
})

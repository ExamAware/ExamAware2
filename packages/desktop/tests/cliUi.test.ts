import { describe, expect, it } from 'vitest'
import { createCliUI, detectCliMode } from '../../../scripts/lib/cli-ui.mjs'

function captureStream(isTTY = false) {
  const chunks: string[] = []
  return {
    chunks,
    stream: {
      isTTY,
      write(value: string) {
        chunks.push(String(value))
        return true
      }
    }
  }
}

describe('CLI terminal mode detection', () => {
  it('uses clean plain output for redirected, CI, dumb, and NO_COLOR sessions', () => {
    expect(detectCliMode({ env: {}, stdout: { isTTY: false } })).toMatchObject({
      plain: true,
      color: false,
      animated: false
    })
    expect(detectCliMode({ env: { CI: 'true' }, stdout: { isTTY: true } }).plain).toBe(true)
    expect(detectCliMode({ env: { TERM: 'dumb' }, stdout: { isTTY: true } }).plain).toBe(true)
    expect(detectCliMode({ env: { NO_COLOR: '1' }, stdout: { isTTY: true } }).color).toBe(false)
  })

  it('honors explicit plain mode and FORCE_COLOR', () => {
    expect(detectCliMode({ env: { EXAMAWARE_UI: 'plain' }, stdout: { isTTY: true } }).plain).toBe(
      true
    )
    expect(
      detectCliMode({ env: { NO_COLOR: '1', FORCE_COLOR: '1' }, stdout: { isTTY: true } })
    ).toMatchObject({ plain: false, color: true, animated: true })
  })
})

describe('CLI plain output', () => {
  it('emits stable single-line step events without terminal control sequences', () => {
    const out = captureStream()
    const err = captureStream()
    const ui = createCliUI({
      name: 'test-cli',
      title: 'Test CLI',
      env: {},
      stdout: out.stream,
      stderr: err.stream
    })
    ui.header(['Workspace /tmp/test'])
    const step = ui.startStep('Prepare workspace')
    step.succeed('ready')
    ui.success('Complete', ['One file'], ['pnpm test'])

    const text = [...out.chunks, ...err.chunks].join('')
    expect(text).toContain('[test-cli] start: Prepare workspace')
    expect(text).toContain('[test-cli] done: Prepare workspace')
    expect(text).toContain('[test-cli] done: Complete')
    expect(text).not.toMatch(/[\u001b\r]/)
  })
})

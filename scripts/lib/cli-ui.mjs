const RESET = '\u001b[0m'
const CLEAR_LINE = '\r\u001b[2K'

function hasValue(value) {
  return value !== undefined && value !== null && value !== ''
}

function colorize(text, code, enabled) {
  return enabled ? `\u001b[${code}m${text}${RESET}` : text
}

function formatDuration(milliseconds) {
  const seconds = Math.max(0, milliseconds) / 1000
  return seconds < 10 ? `${seconds.toFixed(1)} s` : `${Math.round(seconds)} s`
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return 'unknown size'
  if (bytes < 1024) return `${bytes} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let value = bytes / 1024
  let unit = units[0]
  for (let index = 1; value >= 1024 && index < units.length; index += 1) {
    value /= 1024
    unit = units[index]
  }
  return `${value.toFixed(1)} ${unit}`
}

function envFlag(value) {
  return value !== undefined && value !== '' && value !== '0' && value.toLowerCase() !== 'false'
}

/** Resolve color and terminal animation behavior from streams and standard CLI environment flags. */
export function detectCliMode({ env = process.env, stdout = process.stdout } = {}) {
  const forcedColor = envFlag(env.FORCE_COLOR)
  const noColor = hasValue(env.NO_COLOR)
  const ci = envFlag(env.CI)
  const termDumb = env.TERM?.toLowerCase() === 'dumb'
  const explicitPlain = env.EXAMAWARE_UI?.toLowerCase() === 'plain'
  const terminal = Boolean(stdout.isTTY)
  const plain = explicitPlain || !terminal || ci || termDumb || (noColor && !forcedColor)
  return {
    plain,
    color: forcedColor || (terminal && !noColor && !ci && !termDumb),
    animated: terminal && !plain
  }
}

function supportsUnicode(env) {
  if (process.platform !== 'win32') return true
  return Boolean(env.WT_SESSION || env.TERM_PROGRAM || env.ConEmuANSI)
}

function lineValue(value) {
  return String(value ?? '').replace(/[\r\n]+/g, ' ').trim()
}

/** Create a dependency-free, terminal-aware UI for auxiliary Node scripts. */
export function createCliUI({
  name = 'examaware',
  title = 'ExamAware',
  env = process.env,
  stdout = process.stdout,
  stderr = process.stderr
} = {}) {
  const mode = detectCliMode({ env, stdout })
  const unicode = supportsUnicode(env)
  const glyph = unicode
    ? { ok: '✓', fail: '✗', work: '›', idle: '○', line: '─' }
    : { ok: '[ok]', fail: '[error]', work: '>', idle: '*', line: '-' }
  const box = unicode
    ? { topLeft: '┌', topRight: '┐', bottomLeft: '└', bottomRight: '┘', horizontal: '─', vertical: '│' }
    : { topLeft: '+', topRight: '+', bottomLeft: '+', bottomRight: '+', horizontal: '-', vertical: '|' }
  const activeSteps = new Set()
  let currentStep = null
  let signalHandlersInstalled = false

  const writeOut = (text) => stdout.write(`${text}\n`)
  const writeErr = (text) => stderr.write(`${text}\n`)
  const clearStepLine = (step) => {
    if (step?.drawing) {
      stderr.write(CLEAR_LINE)
      step.drawing = false
    }
  }
  const drawStep = (step, frame) => {
    if (!mode.animated || step.paused || step.done) return
    const frames = unicode ? ['◐', '◓', '◑', '◒'] : ['|', '/', '-', '\\']
    stderr.write(`${CLEAR_LINE}${colorize(frames[frame % frames.length], '36', mode.color)} ${step.label}`)
    step.drawing = true
  }
  const cleanup = () => {
    for (const step of activeSteps) {
      clearStepLine(step)
      step.done = true
      clearInterval(step.timer)
    }
    activeSteps.clear()
    currentStep = null
  }
  const onSignal = (signal) => {
    cleanup()
    process.removeListener(signal, signalHandlers[signal])
    signalHandlersInstalled = false
    process.kill(process.pid, signal)
  }
  const signalHandlers = {
    SIGINT: () => onSignal('SIGINT'),
    SIGTERM: () => onSignal('SIGTERM')
  }
  const installCleanup = () => {
    if (activeSteps.size !== 1 || signalHandlersInstalled) return
    process.once('exit', cleanup)
    process.once('SIGINT', signalHandlers.SIGINT)
    process.once('SIGTERM', signalHandlers.SIGTERM)
    signalHandlersInstalled = true
  }

  function pauseCurrent() {
    if (!currentStep || currentStep.done) return
    const step = currentStep
    clearStepLine(step)
    clearInterval(step.timer)
    step.paused = true
    currentStep = null
  }

  function printPanel(kind, heading, rows, hints = []) {
    const titleText = lineValue(heading)
    const normalizedRows = rows.filter((row) => hasValue(row)).map(lineValue)
    const normalizedHints = hints.filter((hint) => hasValue(hint)).map(lineValue)
    const label = kind === 'error' ? 'ERROR' : kind === 'success' ? 'DONE' : 'INFO'
    const color = kind === 'error' ? '31;1' : kind === 'success' ? '32;1' : '36;1'
    if (mode.plain) {
      writeOut(`[${name}] ${label.toLowerCase()}: ${titleText}`)
      for (const row of normalizedRows) writeOut(`[${name}] ${row}`)
      for (const hint of normalizedHints) writeOut(`[${name}] next: ${hint}`)
      return
    }
    const lines = [titleText, ...normalizedRows, ...normalizedHints.map((hint) => `Next: ${hint}`)]
    const width = Math.min(100, Math.max(38, ...lines.map((line) => line.length + 4)))
    const top = `${box.topLeft}${box.horizontal.repeat(width - 2)}${box.topRight}`
    const bottom = `${box.bottomLeft}${box.horizontal.repeat(width - 2)}${box.bottomRight}`
    const formatRow = (text) => `${box.vertical} ${text.padEnd(width - 4)} ${box.vertical}`
    writeOut(colorize(top, color, mode.color))
    writeOut(colorize(formatRow(`${label}  ${titleText}`), color, mode.color))
    for (const row of normalizedRows) writeOut(formatRow(row))
    for (const hint of normalizedHints) writeOut(formatRow(`Next: ${hint}`))
    writeOut(colorize(bottom, color, mode.color))
  }

  return {
    ...mode,
    name,
    header(context = []) {
      const rows = context.filter((entry) => hasValue(entry)).map(lineValue)
      if (mode.plain) {
        writeOut(`[${name}] ${title}`)
        for (const row of rows) writeOut(`[${name}] ${row}`)
        return
      }
      const width = Math.min(100, Math.max(42, title.length + 8, ...rows.map((row) => row.length + 4)))
      writeOut(colorize(`${box.topLeft}${box.horizontal.repeat(width - 2)}${box.topRight}`, '36;1', mode.color))
      writeOut(colorize(`${box.vertical} ${title.padEnd(width - 4)} ${box.vertical}`, '36;1', mode.color))
      for (const row of rows) writeOut(`${box.vertical} ${row.padEnd(width - 4)} ${box.vertical}`)
      writeOut(colorize(`${box.bottomLeft}${box.horizontal.repeat(width - 2)}${box.bottomRight}`, '36;1', mode.color))
    },
    pause() {
      pauseCurrent()
    },
    info(message) {
      pauseCurrent()
      writeOut(`[${name}] ${lineValue(message)}`)
    },
    panel: (heading, rows = [], hints = []) => {
      pauseCurrent()
      printPanel('info', heading, rows, hints)
    },
    success: (heading, rows = [], hints = []) => {
      pauseCurrent()
      printPanel('success', heading, rows, hints)
    },
    error(error, hints = []) {
      pauseCurrent()
      const message = error instanceof Error ? error.message : String(error)
      printPanel('error', 'Operation failed', message.split(/\r?\n/), hints)
    },
    startStep(label, detail = '') {
      pauseCurrent()
      const step = {
        label: lineValue(label),
        started: Date.now(),
        drawing: false,
        paused: false,
        done: false,
        timer: null
      }
      if (mode.plain) {
        writeOut(`[${name}] start: ${step.label}${detail ? ` (${lineValue(detail)})` : ''}`)
      } else {
        currentStep = step
        activeSteps.add(step)
        step.timer = setInterval(() => drawStep(step, Date.now() % 4), 100)
        step.timer.unref?.()
        installCleanup()
        drawStep(step, 0)
      }
      const finish = (status, extra) => {
        if (step.done) return
        clearStepLine(step)
        clearInterval(step.timer)
        step.done = true
        activeSteps.delete(step)
        if (currentStep === step) currentStep = null
        const elapsed = formatDuration(Date.now() - step.started)
        const symbol = status === 'success' ? glyph.ok : status === 'error' ? glyph.fail : glyph.work
        const message = `${symbol} ${step.label} (${elapsed})${extra ? `: ${lineValue(extra)}` : ''}`
        if (mode.plain) {
          writeOut(`[${name}] ${status === 'success' ? 'done' : status}: ${step.label} (${elapsed})${extra ? `: ${lineValue(extra)}` : ''}`)
        } else {
          writeOut(colorize(message, status === 'success' ? '32' : status === 'error' ? '31' : '36', mode.color))
        }
      }
      return {
        pause() {
          if (step.done || step.paused) return
          if (currentStep === step) {
            clearStepLine(step)
            clearInterval(step.timer)
            currentStep = null
          }
          step.paused = true
          if (!mode.plain) writeErr(`${glyph.work} ${step.label} ...`)
        },
        succeed: (extra = '') => finish('success', extra),
        fail: (extra = '') => finish('error', extra),
        info: (extra = '') => finish('info', extra)
      }
    },
    progress(label, totalBytes = 0) {
      const started = Date.now()
      let currentBytes = 0
      let lastPercent = -1
      let lastUnknownUpdate = 0
      let lastUnknownBytes = 0
      const width = 24
      return {
        update(bytes) {
          currentBytes = bytes
          if (!mode.animated) return
          const elapsed = Math.max(0.001, (Date.now() - started) / 1000)
          const speed = bytes / elapsed
          if (totalBytes <= 0) {
            const now = Date.now()
            if (now - lastUnknownUpdate < 200 && bytes - lastUnknownBytes < 1024 * 1024) return
            lastUnknownUpdate = now
            lastUnknownBytes = bytes
            stderr.write(
              `${CLEAR_LINE}${lineValue(label)}  ${formatBytes(bytes)} received  ` +
                `${formatBytes(speed)}/s  ETA unknown`
            )
            return
          }
          const percent = Math.min(100, Math.floor((bytes / totalBytes) * 100))
          if (percent === lastPercent) return
          lastPercent = percent
          const filled = Math.round((percent / 100) * width)
          const eta = speed > 0 ? Math.max(0, (totalBytes - bytes) / speed) : 0
          const bar = `${'#'.repeat(filled)}${'-'.repeat(width - filled)}`
          stderr.write(
            `${CLEAR_LINE}${colorize(`[${bar}]`, '36', mode.color)} ${percent}%  ` +
              `${formatBytes(bytes)} / ${formatBytes(totalBytes)}  ` +
              `${formatBytes(speed)}/s  ETA ${formatDuration(eta * 1000)} ${lineValue(label)}`
          )
        },
        finish() {
          if (mode.animated) {
            if (totalBytes > 0) this.update(totalBytes)
            stderr.write('\n')
          }
        },
        abort() {
          if (mode.animated) stderr.write('\n')
        },
        get downloaded() {
          return currentBytes
        }
      }
    },
    formatBytes,
    formatDuration
  }
}

export { formatBytes, formatDuration }

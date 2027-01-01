import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadLocalEnv } from '../../../scripts/load-local-env.mjs'
import { createCliUI } from '../../../scripts/lib/cli-ui.mjs'
import { resolveOhosWorkspace } from './prepare-ohos-project.mjs'

loadLocalEnv()

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const desktopRoot = path.resolve(scriptDir, '..')
const workspaceRoot = path.resolve(desktopRoot, '..', '..')
const pnpm = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm'
const ui = createCliUI({ name: 'ohos-dev', title: 'ExamAware | HarmonyOS development' })

ui.header(['Build and sync shared desktop resources', 'Then open the workspace in DevEco Studio'])
const step = ui.startStep('Build desktop output and sync HarmonyOS resources')
step.pause()
const build = spawnSync(
  pnpm,
  ['--filter', '@dsz-examaware/desktop', 'run', 'build:hmos'],
  { cwd: workspaceRoot, stdio: 'inherit', shell: process.platform === 'win32' }
)

if (build.status !== 0) {
  const exitCode = build.status ?? 1
  step.fail(`pnpm exited with code ${exitCode}`)
  ui.error(`Desktop resource build exited with code ${exitCode}`, ['Resolve the build error, then rerun pnpm ohos:dev.'])
  process.exitCode = exitCode
} else {
  step.succeed()
}
const hapRoot = resolveOhosWorkspace()
if (build.status === 0) ui.success('Development workspace is ready', [
  `Workspace: ${hapRoot}`,
  'The OHOS runtime uses a local Electron fork; electron-vite hot reload is unavailable.'
], [
  'Open the workspace in DevEco Studio and run module electron on a 2in1 device.',
  'Rerun pnpm ohos:dev after desktop changes.',
  'Build an unsigned HAP with pnpm ohos:build:hap.'
])

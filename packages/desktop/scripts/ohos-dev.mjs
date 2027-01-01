import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadLocalEnv } from '../../../scripts/load-local-env.mjs'
import { resolveOhosWorkspace } from './prepare-ohos-project.mjs'

loadLocalEnv()

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const desktopRoot = path.resolve(scriptDir, '..')
const workspaceRoot = path.resolve(desktopRoot, '..', '..')
const pnpm = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm'

const build = spawnSync(
  pnpm,
  ['--filter', '@dsz-examaware/desktop', 'run', 'build:hmos'],
  { cwd: workspaceRoot, stdio: 'inherit', shell: process.platform === 'win32' }
)

if (build.status !== 0) {
  process.exit(build.status ?? 1)
}

const hapRoot = resolveOhosWorkspace()
console.log('')
console.log(`[ohos-dev] Shared desktop resources were built and synced into ${hapRoot}.`)
console.log(`[ohos-dev] Open ${hapRoot} in DevEco Studio, configure the HarmonyOS SDK, and run module electron on a 2in1 device.`)
console.log('[ohos-dev] The OHOS runtime is a local Electron fork, so electron-vite hot reload is not available; rerun pnpm ohos:dev after desktop changes.')
console.log('[ohos-dev] Build an unsigned HAP from the command line with pnpm ohos:build:hap.')

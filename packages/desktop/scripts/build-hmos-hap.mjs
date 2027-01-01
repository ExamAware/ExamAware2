import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { loadLocalEnv } from '../../../scripts/load-local-env.mjs'
import { ensureOhosWorkspace } from './prepare-ohos-project.mjs'

loadLocalEnv()

function findStudioHome() {
  const explicit = process.env.DEVECO_STUDIO_HOME?.trim()
  if (explicit) return path.resolve(explicit)
  const candidates = []
  if (process.platform === 'darwin') {
    candidates.push('/Applications/DevEco-Studio.app/Contents')
  } else if (process.platform === 'win32') {
    const programFiles = process.env.ProgramFiles || 'C:\\Program Files'
    const localAppData =
      process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local')
    candidates.push(
      path.join(programFiles, 'Huawei', 'DevEco Studio'),
      path.join(localAppData, 'Huawei', 'DevEco Studio')
    )
  } else {
    candidates.push('/opt/deveco-studio', '/opt/DevEco-Studio')
  }
  return candidates.find((candidate) => existsSync(candidate)) ?? null
}

function findHvigorw(studioHome) {
  const executable = process.platform === 'win32' ? 'hvigorw.bat' : 'hvigorw'
  const candidates = []
  if (studioHome) {
    candidates.push(path.join(studioHome, 'tools', 'hvigor', 'bin', executable))
  }
  for (const directory of (process.env.PATH || '').split(path.delimiter)) {
    if (directory) candidates.push(path.join(directory, executable))
  }
  return candidates.find((candidate) => existsSync(candidate)) ?? null
}

function findSdkHome(studioHome) {
  const explicit = process.env.DEVECO_SDK_HOME?.trim()
  if (explicit) return { path: path.resolve(explicit), explicit: true }
  if (studioHome) return { path: path.join(studioHome, 'sdk'), explicit: false }
  return null
}

const studioHome = findStudioHome()
const hvigor = findHvigorw(studioHome)
const sdk = findSdkHome(studioHome)

const missing = []
if (!sdk || !existsSync(sdk.path)) {
  missing.push(
    `  - HarmonyOS SDK: set DEVECO_SDK_HOME${sdk ? ` (checked ${sdk.path})` : ' or DEVECO_STUDIO_HOME'}`
  )
}
if (!hvigor) {
  missing.push(
    '  - hvigorw: set DEVECO_STUDIO_HOME or add DevEco Studio hvigorw/hvigorw.bat to PATH'
  )
}

if (missing.length > 0) {
  throw new Error(
    `HarmonyOS build prerequisites are missing:\n${missing.join('\n')}\n` +
      'Install DevEco Studio and its HarmonyOS SDK, then set DEVECO_STUDIO_HOME and DEVECO_SDK_HOME if the common install locations do not apply.'
  )
}

const hapRoot = await ensureOhosWorkspace()
const hapOutputDir = path.join(hapRoot, 'electron', 'build', 'default', 'outputs', 'default')
const generatedHap = path.join(hapOutputDir, 'electron-default-unsigned.hap')
const releaseHap = path.join(hapOutputDir, 'examaware-harmonyos-pc-unsigned.hap')

const args = [
  '--mode',
  'module',
  '-p',
  'module=electron@default',
  '-p',
  'product=default',
  '-p',
  'requiredDeviceType=2in1',
  'assembleHap',
  '--analyze=normal',
  '--parallel',
  '--incremental',
  '--no-daemon'
]

const child = spawn(hvigor, args, {
  cwd: hapRoot,
  env: { ...process.env, DEVECO_SDK_HOME: sdk.path },
  stdio: 'inherit',
  shell: process.platform === 'win32'
})

child.on('error', (error) => {
  console.error(`[build-hmos-hap] failed to start hvigorw: ${error.message}`)
  process.exitCode = 1
})

child.on('exit', async (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal)
    return
  }
  if (code !== 0) {
    process.exitCode = code ?? 1
    return
  }

  try {
    if (!existsSync(generatedHap)) {
      throw new Error(`Generated HAP is missing: ${generatedHap}`)
    }
    await fs.rm(releaseHap, { force: true })
    await fs.rename(generatedHap, releaseHap)
    console.log(`[build-hmos-hap] ${releaseHap}`)
  } catch (error) {
    console.error(error)
    process.exitCode = 1
  }
})

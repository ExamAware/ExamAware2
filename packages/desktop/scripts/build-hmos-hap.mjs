import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { loadLocalEnv } from '../../../scripts/load-local-env.mjs'
import { createCliUI } from '../../../scripts/lib/cli-ui.mjs'
import { ensureOhosWorkspace, resolveOhosWorkspace } from './prepare-ohos-project.mjs'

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

function findOhpm(studioHome) {
  const executable = process.platform === 'win32' ? 'ohpm.bat' : 'ohpm'
  const candidates = []
  if (studioHome) {
    candidates.push(path.join(studioHome, 'tools', 'ohpm', 'bin', executable))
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

function runCommand(command, args, options) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, options)
    child.on('error', reject)
    child.on('exit', (code, signal) => {
      if (signal) {
        process.kill(process.pid, signal)
        return
      }
      if (code !== 0) {
        const error = new Error(`${path.basename(command)} exited with code ${code ?? 'unknown'}`)
        error.exitCode = code ?? 1
        reject(error)
        return
      }
      resolve()
    })
  })
}

const ui = createCliUI({ name: 'build-hmos-hap', title: 'ExamAware | HarmonyOS HAP build' })

async function main() {
  const studioHome = findStudioHome()
  const hvigor = findHvigorw(studioHome)
  const ohpm = findOhpm(studioHome)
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
  if (!ohpm) {
    missing.push(
      '  - ohpm: set DEVECO_STUDIO_HOME or add DevEco Studio ohpm/ohpm.bat to PATH'
    )
  }

  ui.header([
    `DevEco home ${studioHome ?? 'not detected'}`,
    `SDK ${sdk?.path ?? 'not found'}`,
    `Workspace ${resolveOhosWorkspace()}`
  ])
  ui.panel('Prerequisites', [
    `${sdk && existsSync(sdk.path) ? 'Ready' : 'Missing'} HarmonyOS SDK`,
    `${hvigor ? 'Ready' : 'Missing'} hvigorw`,
    `${ohpm ? 'Ready' : 'Missing'} ohpm`
  ])
  if (missing.length > 0) {
    throw new Error(
      `HarmonyOS build prerequisites are missing:\n${missing.join('\n')}\n` +
        'Install DevEco Studio and its HarmonyOS SDK, then set DEVECO_STUDIO_HOME and DEVECO_SDK_HOME if the common install locations do not apply.'
    )
  }

  const workspaceStep = ui.startStep('Prepare HarmonyOS workspace')
  let hapRoot
  try {
    workspaceStep.pause()
    hapRoot = await ensureOhosWorkspace()
    workspaceStep.succeed(hapRoot)
  } catch (error) {
    workspaceStep.fail(error instanceof Error ? error.message : String(error))
    throw error
  }
  const hapOutputDir = path.join(hapRoot, 'electron', 'build', 'default', 'outputs', 'default')
  const generatedHap = path.join(hapOutputDir, 'electron-default-unsigned.hap')
  const releaseHap = path.join(hapOutputDir, 'examaware-harmonyos-pc-unsigned.hap')
  const buildEnv = { ...process.env, DEVECO_SDK_HOME: sdk.path }

  const ohpmStep = ui.startStep('Install HarmonyOS dependencies')
  ohpmStep.pause()
  try {
    await runCommand(ohpm, ['install', '--all'], {
      cwd: hapRoot,
      env: buildEnv,
      stdio: 'inherit',
      shell: process.platform === 'win32'
    })
    ohpmStep.succeed()
  } catch (error) {
    ohpmStep.fail(error instanceof Error ? error.message : String(error))
    throw error
  }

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

  const hvigorStep = ui.startStep('Assemble unsigned HAP')
  hvigorStep.pause()
  try {
    await runCommand(hvigor, args, {
      cwd: hapRoot,
      env: buildEnv,
      stdio: 'inherit',
      shell: process.platform === 'win32'
    })
    hvigorStep.succeed()
  } catch (error) {
    hvigorStep.fail(error instanceof Error ? error.message : String(error))
    throw error
  }

  if (!existsSync(generatedHap)) {
    throw new Error(`Generated HAP is missing: ${generatedHap}`)
  }
  await fs.rm(releaseHap, { force: true })
  await fs.rename(generatedHap, releaseHap)
  const artifact = await fs.stat(releaseHap)
  ui.success('Unsigned HAP is ready', [`Artifact: ${releaseHap}`, `Size: ${ui.formatBytes(artifact.size)}`])
}

main().catch((error) => {
  const exitCode = typeof error?.exitCode === 'number' ? error.exitCode : 1
  ui.error(error, ['Verify DevEco Studio, HarmonyOS SDK, hvigorw, and ohpm settings.'])
  process.exitCode = exitCode
})

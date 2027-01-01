import fs, { chmodSync, mkdtempSync, writeFileSync } from 'node:fs'
import { access, cp, mkdir, mkdtemp, readdir, realpath, rename, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, extname, join, relative, resolve, sep } from 'node:path'
import { spawn } from 'node:child_process'
import { resolveDesktopRoot } from './prepare-packdeps-path.mjs'
import { createCliUI } from '../../../scripts/lib/cli-ui.mjs'

const cwd = resolveDesktopRoot(import.meta.url)
const ui = createCliUI({
  name: 'prepare-packdeps',
  title: 'ExamAware | Desktop packaging dependencies'
})

function envEnabled(value) {
  return (
    value !== undefined &&
    value !== '' &&
    value !== '0' &&
    String(value).toLowerCase() !== 'false'
  )
}

const verbose =
  envEnabled(process.env.DEBUG) ||
  process.env.EXAMAWARE_UI?.trim().toLowerCase() === 'verbose'

let huskyStubDir = null
let resolvedPnpm = null

function describeError(error) {
  return error instanceof Error ? error.message : String(error)
}

function createHuskyStub() {
  const dir = mkdtempSync(join(tmpdir(), 'examaware-packdeps-'))
  const bin = join(dir, 'husky')
  writeFileSync(bin, '#!/usr/bin/env node\nprocess.exit(0)\n')
  chmodSync(bin, 0o755)
  writeFileSync(join(dir, 'husky.cmd'), '@echo off\r\nexit /b 0\r\n')
  return dir
}

function findPnpmExecutable(args) {
  const execPath = process.env.npm_execpath
  const pnpmHome =
    process.env.PNPM_HOME ||
    (process.platform === 'win32' ? 'C:/Users/runneradmin/setup-pnpm/node_modules/.bin' : undefined)

  const searchDirs = [
    pnpmHome,
    ...String(process.env.PATH || '')
      .split(delimiter)
      .filter(Boolean)
  ].filter(Boolean)
  const candidateFiles = [
    'pnpm.cjs',
    'pnpm.mjs',
    'pnpm.js',
    'pnpm.exe',
    'pnpm.cmd',
    'pnpm.ps1',
    'pnpm'
  ]

  // Priority: explicit execPath candidates
  const directCandidates = []
  if (execPath) {
    directCandidates.push(execPath, `${execPath}.cmd`, `${execPath}.exe`)
  }

  const tryPaths = [
    ...directCandidates,
    ...searchDirs.flatMap((dir) => candidateFiles.map((f) => join(dir, f))),
    ...candidateFiles // bare names for PATH resolution
  ].filter(Boolean)

  for (const candidate of tryPaths) {
    if (!candidate) continue
    if (candidate.includes(delimiter)) continue
    if (candidate.includes('/') || candidate.includes('\\')) {
      if (!fs.existsSync(candidate)) continue
    }
    return { path: candidate, pnpmHome, tried: tryPaths }
  }
  return { path: null, pnpmHome, tried: tryPaths }
}

async function run(cmd, args, options = {}) {
  // Build attempt list for pnpm on Windows to avoid ENOENT from missing shim/binary.
  const attempts = []
  let resolution = null

  if (cmd === 'pnpm') {
    resolution = resolvedPnpm ?? findPnpmExecutable(args)
    const { path: resolved, pnpmHome, tried } = resolution

    if (verbose) {
      ui.info(`pnpm resolved: ${resolved ?? 'none'}`)
      ui.info(`pnpm home: ${pnpmHome ?? 'unset'}`)
      ui.info(`pnpm candidates: ${tried.join(', ')}`)
    }

    if (process.platform === 'win32') {
      attempts.push({
        spawnCmd: 'pnpm',
        spawnArgs: args,
        shell: process.env.ComSpec || true,
        pnpmHome
      })
    }

    if (resolved) {
      const ext = extname(resolved).toLowerCase()
      if (ext === '.js' || ext === '.cjs' || ext === '.mjs') {
        attempts.push({
          spawnCmd: process.execPath,
          spawnArgs: [resolved, ...args],
          shell: false,
          pnpmHome
        })
      } else if (ext === '.ps1') {
        attempts.push({
          spawnCmd: 'powershell.exe',
          spawnArgs: ['-ExecutionPolicy', 'Bypass', '-File', resolved, ...args],
          shell: false,
          pnpmHome
        })
      } else {
        attempts.push({ spawnCmd: resolved, spawnArgs: args, shell: false, pnpmHome })
        // Extra fallback: run the resolved executable through PowerShell to avoid edge CreateProcess issues
        attempts.push({
          spawnCmd: 'powershell.exe',
          spawnArgs: ['-ExecutionPolicy', 'Bypass', '-Command', `& '${resolved}'`, ...args],
          shell: false,
          pnpmHome
        })
      }
    }

    // Fallbacks for PATH-resolved pnpm executables.
    attempts.push({ spawnCmd: 'pnpm.exe', spawnArgs: args, shell: false, pnpmHome })
    attempts.push({ spawnCmd: 'pnpm.cmd', spawnArgs: args, shell: false, pnpmHome })
    attempts.push({
      spawnCmd: 'powershell.exe',
      spawnArgs: ['-ExecutionPolicy', 'Bypass', '-File', 'pnpm.ps1', ...args],
      shell: false,
      pnpmHome
    })
    attempts.push({ spawnCmd: 'pnpm', spawnArgs: args, shell: false, pnpmHome })
    attempts.push({
      spawnCmd: 'powershell.exe',
      spawnArgs: ['-ExecutionPolicy', 'Bypass', '-Command', 'pnpm', ...args],
      shell: false,
      pnpmHome
    })
  } else {
    attempts.push({ spawnCmd: cmd, spawnArgs: args, shell: false, pnpmHome: process.env.PNPM_HOME })
  }

  let lastError
  const failures = []
  for (const attempt of attempts) {
    try {
      await new Promise((resolvePromise, reject) => {
        if (verbose) {
          ui.info(
            `spawn attempt: ${attempt.spawnCmd} ${attempt.spawnArgs.join(' ')} (shell=${Boolean(attempt.shell)})`
          )
        }
        const child = spawn(attempt.spawnCmd, attempt.spawnArgs, {
          stdio: 'inherit',
          shell: attempt.shell,
          cwd,
          env: {
            ...process.env,
            CI: 'true',
            HUSKY: '0',
            HUSKY_SKIP_INSTALL: '1',
            HUSKY_SKIP_HOOKS: '1',
            PNPM_HOME: attempt.pnpmHome,
            PATH: [huskyStubDir, attempt.pnpmHome, process.env.PATH].filter(Boolean).join(delimiter)
          },
          ...options
        })
        child.on('error', reject)
        child.on('exit', (code) => {
          if (code === 0) return resolvePromise()
          reject(
            new Error(`${attempt.spawnCmd} ${attempt.spawnArgs.join(' ')} exited with code ${code}`)
          )
        })
      })
      return
    } catch (err) {
      lastError = err
      failures.push({ attempt, error: describeError(err) })
      if (verbose) {
        ui.info(`spawn attempt failed: ${describeError(err)}`)
      }
    }
  }

  if (!verbose) {
    const rows = [
      `attempts: ${attempts.length}`,
      `resolved pnpm: ${resolution?.path ?? 'none'}`,
      `pnpm home: ${resolution?.pnpmHome ?? 'unset'}`
    ]
    for (const failure of failures) {
      rows.push(`${failure.attempt.spawnCmd}: ${failure.error}`)
    }
    if (resolution) rows.push(`candidates checked: ${resolution.tried.length}`)
    ui.panel('pnpm spawn diagnostics', rows, [
      'Set DEBUG=1 or EXAMAWARE_UI=verbose to list candidate paths.'
    ])
  }

  throw lastError ?? new Error('Failed to run command')
}

async function assertPortableNodeModules(nodeModulesRoot) {
  await access(join(nodeModulesRoot, 'call-bound', 'package.json'))

  async function walk(directory) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const entryPath = join(directory, entry.name)
      if (entry.isSymbolicLink()) {
        const target = await realpath(entryPath)
        const targetRelativePath = relative(nodeModulesRoot, target)
        if (targetRelativePath === '..' || targetRelativePath.startsWith(`..${sep}`)) {
          throw new Error(
            `Dependency link escapes the portable node_modules: ${entryPath} -> ${target}`
          )
        }
      } else if (entry.isDirectory()) {
        await walk(entryPath)
      }
    }
  }

  await walk(nodeModulesRoot)
}

async function materializeNodeModules(source, destination) {
  await mkdir(destination, { recursive: true })
  let entries = 0
  for (const entry of await readdir(source, { withFileTypes: true })) {
    if (entry.name === '.pnpm' || entry.name === '.modules.yaml') continue
    await cp(join(source, entry.name), join(destination, entry.name), {
      recursive: true,
      dereference: true,
      force: true
    })
    entries += 1
  }
  return entries
}

async function replaceNodeModules(source, destination) {
  const backup = `${destination}.packdeps-backup`
  await rm(backup, { recursive: true, force: true })

  let hasBackup = false
  try {
    await rename(destination, backup)
    hasBackup = true
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error
  }

  try {
    await rename(source, destination)
  } catch (error) {
    if (hasBackup) await rename(backup, destination)
    throw error
  }

  if (hasBackup) await rm(backup, { recursive: true, force: true })
}

async function main() {
  const workspaceRoot = resolve(cwd, '..', '..')
  const nodeModules = resolve(cwd, 'node_modules')

  ui.header([`Desktop: ${cwd}`, `Target node_modules: ${nodeModules}`])

  const resolveStep = ui.startStep('Resolve pnpm executable')
  let resolution
  try {
    resolution = findPnpmExecutable([])
    resolvedPnpm = resolution
    resolveStep.succeed(resolution.path ?? 'not found; trying PATH fallbacks')
  } catch (error) {
    resolveStep.fail(describeError(error))
    throw error
  }
  if (verbose && resolution.pnpmHome) {
    ui.info(`pnpm home: ${resolution.pnpmHome}`)
  }

  const huskyStep = ui.startStep('Create husky stub')
  try {
    huskyStubDir = createHuskyStub()
    huskyStep.succeed(huskyStubDir)
  } catch (error) {
    huskyStep.fail(describeError(error))
    throw error
  }

  let deploymentRoot = null
  let primaryError = null
  try {
    deploymentRoot = await mkdtemp(join(workspaceRoot, '.packdeps-'))
    const deploymentDir = join(deploymentRoot, 'app')
    const deployedNodeModules = join(deploymentDir, 'node_modules')
    const portableNodeModules = join(deploymentRoot, 'node_modules')

    const deployStep = ui.startStep('Deploy production dependencies', '@dsz-examaware/desktop')
    deployStep.pause()
    try {
      await run('pnpm', [
        '--filter=@dsz-examaware/desktop',
        '--prod',
        'deploy',
        '--legacy',
        '--config.package-import-method=copy',
        deploymentDir
      ])
      deployStep.succeed()
    } catch (error) {
      deployStep.fail(describeError(error))
      throw error
    }

    const materializeStep = ui.startStep('Materialize portable node_modules')
    try {
      // pnpm deploy creates a self-link for workspace executables; it is not a runtime dependency.
      await rm(join(deployedNodeModules, '@dsz-examaware', 'desktop'), {
        recursive: true,
        force: true
      })
      const entries = await materializeNodeModules(deployedNodeModules, portableNodeModules)
      await assertPortableNodeModules(portableNodeModules)
      materializeStep.succeed(`${entries} top-level entries`)
    } catch (error) {
      materializeStep.fail(describeError(error))
      throw error
    }

    const swapStep = ui.startStep('Swap desktop node_modules')
    try {
      await replaceNodeModules(portableNodeModules, nodeModules)
      swapStep.succeed()
    } catch (error) {
      swapStep.fail(describeError(error))
      throw error
    }
  } catch (error) {
    primaryError = error
    throw error
  } finally {
    const cleanupStep = ui.startStep('Clean up temporary files')
    try {
      if (deploymentRoot) {
        await rm(deploymentRoot, { recursive: true, force: true })
      }
      if (huskyStubDir) {
        await rm(huskyStubDir, { recursive: true, force: true })
        huskyStubDir = null
      }
      cleanupStep.succeed()
    } catch (error) {
      cleanupStep.fail(describeError(error))
      if (!primaryError) throw error
    }
  }

  ui.success(
    'Packaging dependencies are ready',
    [
      `node_modules: ${nodeModules}`,
      `pnpm: ${resolution.path ?? 'PATH fallback'}`
    ],
    ['pnpm run prepare:workspace-deps']
  )
}

main().catch((err) => {
  ui.error(err, [
    'Ensure pnpm is available (npm_execpath, PNPM_HOME, or PATH), then rerun pnpm run prepare:packdeps.',
    'Run with DEBUG=1 or EXAMAWARE_UI=verbose to print pnpm resolution and spawn details.'
  ])
  if (verbose && err instanceof Error && err.stack) {
    ui.info(err.stack)
  }
  process.exitCode = 1
})

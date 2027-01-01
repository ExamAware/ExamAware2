#!/usr/bin/env node
/**
 * Windows installer build with the optional NiuNiuSetupSkin (nsNiuniuSkin) framework.
 *
 * Public/CI behaviour: when NIUNIU_HOME is unset (or has no package.py), this script
 * simply runs the stock electron-builder NSIS target, so the public repository never
 * depends on the paid framework, its plug-ins, skin assets or license.
 *
 * Local/self-hosted behaviour: when NIUNIU_HOME points at a licensed framework
 * checkout, electron-builder produces win-unpacked, then the framework's Python
 * CLI wraps that tree into its installer. A local overlay (NIUNIU_OVERLAY) can
 * restyle the skin; every vendor file touched is backed up and restored.
 *
 * No vendor file is copied into this repository.
 */
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createCliUI } from '../../../scripts/lib/cli-ui.mjs'

const desktopRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const repoRoot = path.resolve(desktopRoot, '..', '..')
const outDir = path.join(desktopRoot, 'out')
const pkg = JSON.parse(fs.readFileSync(path.join(desktopRoot, 'package.json'), 'utf8'))
const version = pkg.version
const appId = 'org.examaware.desktop2'
// electron-builder derives the NSIS uninstall key as UUID.v5(appId, 50e065bc-3134-11e6-9bab-38c9862bdaf3)
// (app-builder-lib/out/targets/nsis/NsisTarget.js). Keeping the same identity lets the
// skin installer upgrade/uninstall an existing electron-builder install instead of duplicating it.
const PRODUCT_IDENTITY = '657f839b-731a-5eb4-a9de-06ca6df931ae'
const PROJECT = process.env.NIUNIU_PROJECT || 'leeqia_senior'
const skipAppBuild =
  process.argv.includes('--skip-app-build') || process.env.NIUNIU_SKIP_APP_BUILD === '1'
const OUTPUT_NAME = `ExamAware-${version}-setup.exe`
const require = createRequire(path.join(desktopRoot, 'package.json'))

const ui = createCliUI({ name: 'build-win-skinned', title: 'ExamAware | Windows installer' })
const errorUi = createCliUI({
  name: 'build-win-skinned',
  title: 'ExamAware | Windows installer',
  stdout: process.stderr,
  stderr: process.stderr
})

function describeError(error) {
  return error instanceof Error ? error.message : String(error)
}

function run(cmd, args, options = {}, display = [cmd, ...args].join(' ')) {
  ui.info(`$ ${display}`)
  const res = spawnSync(cmd, args, { stdio: 'inherit', ...options })
  if (res.error) throw res.error
  if (res.status !== 0) {
    throw new Error(`${cmd} exited with code ${res.status}`)
  }
}

function electronBuilder(args) {
  const cli = require.resolve('electron-builder/cli.js')
  run(
    process.execPath,
    [cli, ...args],
    { cwd: desktopRoot },
    `electron-builder ${args.join(' ')}`
  )
}

function isWindows() {
  return process.platform === 'win32'
}

function backupFile(file) {
  if (!fs.existsSync(file)) return { file, existed: false }
  const backup = `${file}.niuniu-backup`
  fs.rmSync(backup, { force: true })
  fs.copyFileSync(file, backup)
  return { file, existed: true }
}

function restoreFile(state) {
  const backup = `${state.file}.niuniu-backup`
  if (state.existed) {
    fs.copyFileSync(backup, state.file)
    fs.rmSync(backup, { force: true })
  } else {
    fs.rmSync(state.file, { force: true })
  }
}

function decodeText(buffer) {
  if (buffer[0] === 0xff && buffer[1] === 0xfe) {
    return { enc: 'utf16le', text: buffer.subarray(2).toString('utf16le') }
  }
  if (buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) {
    return { enc: 'utf8bom', text: buffer.subarray(3).toString('utf8') }
  }
  return { enc: 'utf8', text: buffer.toString('utf8') }
}

function encodeText(enc, text) {
  if (enc === 'utf16le') return Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')])
  if (enc === 'utf8bom') return Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(text, 'utf8')])
  return Buffer.from(text, 'utf8')
}

function textToRtf(text) {
  const body = text
    .replace(/\\/g, '\\\\')
    .replace(/\{/g, '\\{')
    .replace(/\}/g, '\\}')
    .replace(/\r\n|\r|\n/g, '\\par\n')
  return `{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0\\fnil\\fcharset0 Microsoft YaHei;}}\\f0\\fs16\\margl360\\margr360\\margt360\\margb360 ${body}}`
}

function patchTextFile(file, transform) {
  const { enc, text } = decodeText(fs.readFileSync(file))
  const next = transform(text)
  if (next === text) return false
  fs.writeFileSync(file, encodeText(enc, next))
  return true
}

function copyTree(source, destination, onBefore) {
  for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
    const src = path.join(source, entry.name)
    const dst = path.join(destination, entry.name)
    if (entry.isDirectory()) {
      fs.mkdirSync(dst, { recursive: true })
      copyTree(src, dst, onBefore)
    } else {
      onBefore(dst)
      fs.mkdirSync(path.dirname(dst), { recursive: true })
      fs.copyFileSync(src, dst)
    }
  }
}

function listStockInstallers() {
  if (!fs.existsSync(outDir)) return []
  return fs
    .readdirSync(outDir)
    .filter((name) => /^ExamAware-.*\.exe$/i.test(name))
    .sort()
    .map((name) => {
      const filePath = path.join(outDir, name)
      return { filePath, size: fs.statSync(filePath).size }
    })
}

function stockBuild() {
  const buildStep = ui.startStep('Build stock NSIS installer', 'electron-builder --win')
  buildStep.pause()
  try {
    ui.info('NIUNIU_HOME is not configured; falling back to stock electron-builder NSIS.')
    electronBuilder(['--win', '--publish=never'])
    buildStep.succeed()
  } catch (error) {
    buildStep.fail(describeError(error))
    throw error
  }

  const artifacts = listStockInstallers()
  const rows = []
  for (const artifact of artifacts) {
    rows.push(`Artifact: ${artifact.filePath}`, `Size: ${ui.formatBytes(artifact.size)}`)
  }
  if (rows.length === 0) rows.push(`Output: ${outDir}`)
  ui.success('Windows installer is ready', rows, [
    'Upload the installer from packages/desktop/out.'
  ])
}

function skinnedBuild(homeInput) {
  const home = path.resolve(homeInput)
  const packagePy = path.join(home, 'package.py')
  const python = process.env.NIUNIU_PYTHON || 'python'
  const projectDir = path.join(home, 'SetupScripts', PROJECT)

  const touched = []
  const track = (file) => {
    if (!touched.some((s) => s.file === file)) touched.push(backupFile(file))
  }

  const payloadName = 'FilesToInstall_examaware'
  const payloadDir = path.join(home, payloadName)
  const unpacked = path.join(outDir, 'win-unpacked')
  const unpackedExe = path.join(unpacked, 'ExamAware.exe')

  const configStep = ui.startStep('Prepare skin framework', `project ${PROJECT}`)
  try {
    if (!fs.existsSync(packagePy)) {
      throw new Error(`NIUNIU_HOME does not contain package.py: ${packagePy}`)
    }
    if (!fs.existsSync(projectDir)) {
      throw new Error(`NiuNiu skin project not found: ${projectDir}`)
    }
    // Payload directory for the framework (package.py only copies into an existing dir).
    fs.rmSync(payloadDir, { recursive: true, force: true })
    fs.mkdirSync(payloadDir, { recursive: true })
    configStep.succeed(projectDir)
  } catch (error) {
    configStep.fail(describeError(error))
    throw error
  }

  let result = null
  try {
    // 2. electron-builder produces the unpacked application, no NSIS.
    //    --skip-app-build reuses out/win-unpacked for fast installer-layer iterations.
    const buildStep = ui.startStep(
      skipAppBuild ? 'Reuse existing unpacked app payload' : 'Build unpacked Windows application'
    )
    buildStep.pause()
    try {
      if (skipAppBuild) {
        if (!fs.existsSync(unpackedExe)) {
          throw new Error(
            `--skip-app-build requires an existing app payload at ${unpackedExe}; run the full build:win:skinned first`
          )
        }
        const mtime = fs.statSync(unpackedExe).mtime.toISOString()
        ui.info(`WARNING: reusing app payload ${unpackedExe} (mtime ${mtime}); the payload may be stale`)
        buildStep.succeed('reusing existing payload')
      } else {
        electronBuilder(['--win', '--dir', '--x64', '--publish=never'])
        if (!fs.existsSync(unpackedExe)) {
          throw new Error(`Expected unpacked application at ${unpacked}`)
        }
        buildStep.succeed()
      }
    } catch (error) {
      buildStep.fail(describeError(error))
      throw error
    }

    // 3-7. Hooks, overlay, installer patches, and license assets.
    const overlayStep = ui.startStep('Apply overlay and installer configuration')
    overlayStep.pause()
    try {
      // 3. Our NSIS hooks (committed) replace the vendor's empty hook file.
      const hook = path.join(desktopRoot, 'build', 'niuniu', 'customize.nsh')
      track(path.join(projectDir, 'customize.nsh'))
      fs.copyFileSync(hook, path.join(projectDir, 'customize.nsh'))

      // 4. Optional local-only style overlay mirrors the skin project layout.
      const overlay = process.env.NIUNIU_OVERLAY
      const hasOverlay = Boolean(overlay) && fs.existsSync(overlay)
      if (hasOverlay) {
        ui.info(`applying local overlay ${overlay}`)
        copyTree(overlay, projectDir, track)
      } else {
        ui.info('no NIUNIU_OVERLAY configured; using the stock skin assets')
      }

      // 5. Maximum compression: 7z payload (mode 1, embedded) and solid LZMA in NSIS.
      //    Both vendor files are backed up and restored in the finally block.
      const sevenZipArgs = 'a -t7z -mx=9 -m0=lzma2 -ms=on'
      track(path.join(home, 'makeapp.bat'))
      patchTextFile(path.join(home, 'makeapp.bat'), (text) =>
        text.replace(
          '7z.exe a ".\\SetupScripts\\app.7z" ".\\%unpacked_file_path%\\*" -r',
          `7z.exe ${sevenZipArgs} ".\\SetupScripts\\app.7z" ".\\%unpacked_file_path%\\*" -r`
        )
      )
      track(path.join(home, 'package_util.py'))
      patchTextFile(path.join(home, 'package_util.py'), (text) =>
        text.replace(
          'cmd = f"7z.exe a \\"{dest_path}\\" \\"{src_files}\\" -r"',
          `cmd = f"7z.exe ${sevenZipArgs} \\"{dest_path}\\" \\"{src_files}\\" -r"`
        )
      )
      const nsi = path.join(projectDir, 'soft_setup.nsi')
      track(nsi)
      patchTextFile(nsi, (text) =>
        text.replace(
          '!include "..\\setup_control.nsh"',
          'SetCompressor /SOLID lzma\nSetCompressorDictSize 64\n\n!include "..\\setup_control.nsh"'
        )
      )

      // 6. Registry view: electron-builder uses 64-bit view on x64; the framework
      //    hardcodes 32, which would create a second WOW6432Node uninstall entry.
      for (const rel of ['SetupScripts/setup_control.nsh', 'SetupScripts/commonfunc.nsh']) {
        const file = path.join(home, rel)
        track(file)
        patchTextFile(file, (text) => text.replaceAll('SetRegView 32', 'SetRegView 64'))
      }

      // 7. License page: GPL-3.0 from build/license.txt is the single source of truth.
      //    Both language RTFs are generated (Chinese-only builds use 2052); vendor
      //    EULA files are backed up and restored in the finally block.
      const licenseText = fs.readFileSync(path.join(desktopRoot, 'build', 'license.txt'), 'utf8')
      const licenseRtf = textToRtf(licenseText)
      for (const name of ['licence_2052.rtf', 'licence_1033.rtf']) {
        const target = path.join(projectDir, name)
        track(target)
        fs.writeFileSync(target, licenseRtf, 'utf8')
      }
      const licenseDump = process.env.NIUNIU_LICENSE_DUMP
      if (licenseDump) {
        fs.mkdirSync(licenseDump, { recursive: true })
        for (const name of ['licence_2052', 'licence_1033']) {
          fs.copyFileSync(
            path.join(projectDir, `${name}.rtf`),
            path.join(licenseDump, `${name}.generated.rtf`)
          )
        }
      }
      overlayStep.succeed(hasOverlay ? `overlay ${overlay}` : 'stock skin assets')
    } catch (error) {
      overlayStep.fail(describeError(error))
      throw error
    }

    // 8. Framework CLI (vendor-recommended post-step; no GUI, no build-for-electron.bat).
    const packageStep = ui.startStep('Package installer with NiuNiu skin', OUTPUT_NAME)
    packageStep.pause()
    try {
      run(
        python,
        [
          'package.py',
          `--project_name=${PROJECT}`,
          '--package_mode=1',
          '--need_sign=False',
          '--build_for_electron=False',
          `--files_toinstall_name=${payloadName}`,
          `--src_files_dir=${unpacked}`,
          '--PRODUCT_NAME=ExamAware',
          '--PRODUCT_NAME_EN=ExamAware',
          `--PRODUCT_PATHNAME=${PRODUCT_IDENTITY}`,
          `--PRODUCT_VERSION=${version}`,
          '--EXE_NAME=ExamAware.exe',
          '--INSTALL_LOCATION_KEY=InstallLocation',
          '--INSTALL_APPEND_PATH=ExamAware',
          '--INSTALL_DEFALT_SETUPPATH=$PROGRAMFILES64\\ExamAware',
          '--INSTALL_MODE_ALL_USERS=all',
          '--INSTALL_EXECUTION_LEVEL=admin',
          `--INSTALL_OUTPUT_NAME=${OUTPUT_NAME}`,
          '--INSTALL_DEFAULT_SHOTCUT=1',
          '--INSTALL_DEFAULT_AUTORUN=0',
          '--TEST_SLEEP=0',
          '--generate_latest_file=True'
        ],
        { cwd: home, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } }
      )
      packageStep.succeed()
    } catch (error) {
      packageStep.fail(describeError(error))
      throw error
    }

    // 9. Publish only the installer and update metadata into electron-builder's out/.
    const collectStep = ui.startStep('Collect installer artifacts')
    try {
      fs.mkdirSync(outDir, { recursive: true })
      const builtInstaller = path.join(home, 'Output', OUTPUT_NAME)
      if (!fs.existsSync(builtInstaller)) {
        throw new Error(`Framework did not produce ${builtInstaller}`)
      }
      const installerOut = path.join(outDir, OUTPUT_NAME)
      fs.copyFileSync(builtInstaller, installerOut)
      const latest = path.join(home, 'Output', 'latest.yml')
      const latestOut = path.join(outDir, 'latest.yml')
      const hasLatest = fs.existsSync(latest)
      if (hasLatest) fs.copyFileSync(latest, latestOut)
      const size = fs.statSync(installerOut).size
      result = { installerOut, size, latestOut: hasLatest ? latestOut : null }
      collectStep.succeed(`${OUTPUT_NAME} (${ui.formatBytes(size)})`)
    } catch (error) {
      collectStep.fail(describeError(error))
      throw error
    }
  } finally {
    for (const state of touched.reverse()) {
      try {
        restoreFile(state)
      } catch (error) {
        console.error('[build-win-skinned] failed to restore', state.file, error.message)
      }
    }
    fs.rmSync(payloadDir, { recursive: true, force: true })
  }

  ui.info(`skinned installer: ${result.installerOut}`)
  ui.success(
    'Windows installer is ready',
    [
      `Artifact: ${result.installerOut}`,
      `Size: ${ui.formatBytes(result.size)}`,
      `Update metadata: ${result.latestOut ?? 'latest.yml not produced'}`
    ],
    ['Upload the installer and latest.yml from packages/desktop/out.']
  )
}

try {
  const home = process.env.NIUNIU_HOME
  const resolvedHome = home ? path.resolve(home) : null
  const hasFramework = Boolean(home) && fs.existsSync(path.join(resolvedHome, 'package.py'))

  ui.header([
    `Version ${version}`,
    `Project ${PROJECT}`,
    `Output ${path.join(outDir, OUTPUT_NAME)}`,
    hasFramework ? `Skin framework ${resolvedHome}` : 'Skin framework not configured',
    skipAppBuild ? 'Payload mode reuse existing out/win-unpacked' : 'Payload mode rebuild'
  ])

  const preflightStep = ui.startStep('Preflight configuration')
  if (process.env.NIUNIU_REQUIRE_SKINNED === '1' && !hasFramework) {
    preflightStep.fail('NIUNIU_HOME/package.py is missing')
    throw new Error(
      'NIUNIU_REQUIRE_SKINNED=1 but NIUNIU_HOME/package.py is missing; refusing the stock NSIS fallback'
    )
  }
  preflightStep.succeed(
    hasFramework ? 'skin framework available' : 'stock electron-builder NSIS fallback'
  )

  if (hasFramework) {
    skinnedBuild(resolvedHome)
  } else {
    stockBuild()
  }
  process.exit(0)
} catch (error) {
  errorUi.error(error, [
    'Verify NIUNIU_HOME, NIUNIU_OVERLAY, and Python availability, then rerun pnpm desktop:build:win:skinned.'
  ])
  process.exit(1)
}

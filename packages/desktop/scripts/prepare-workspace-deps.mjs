import { fileURLToPath } from 'node:url'
import path from 'node:path'
import fs from 'node:fs/promises'
import { constants as fsConstants } from 'node:fs'
import { createCliUI } from '../../../scripts/lib/cli-ui.mjs'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const workspaceRoot = path.resolve(__dirname, '..', '..')
const desktopRoot = path.resolve(__dirname, '..')
const nodeModulesRoot = path.join(desktopRoot, 'node_modules')
const outputDir = path.join(desktopRoot, 'out')

const ui = createCliUI({
  name: 'prepare-workspace-deps',
  title: 'ExamAware | Workspace package dependencies'
})
const errorUi = createCliUI({
  name: 'prepare-workspace-deps',
  title: 'ExamAware | Workspace package dependencies',
  stdout: process.stderr,
  stderr: process.stderr
})

const packagesToMirror = [
  {
    name: '@dsz-examaware/core',
    source: path.join(workspaceRoot, 'core')
  },
  {
    name: '@dsz-examaware/player',
    source: path.join(workspaceRoot, 'player')
  },
  {
    name: '@dsz-examaware/plugin-sdk',
    source: path.join(workspaceRoot, 'plugin-sdk')
  },
  {
    name: '@dsz-examaware/rpc',
    source: path.join(workspaceRoot, 'rpc')
  }
]

async function pathExists(target) {
  try {
    await fs.access(target, fsConstants.F_OK)
    return true
  } catch {
    return false
  }
}

async function copyPackage(pkg) {
  const sourceDist = path.join(pkg.source, 'dist')
  const destDir = path.join(nodeModulesRoot, pkg.name)

  if (!(await pathExists(sourceDist))) {
    throw new Error(
      `Workspace package ${pkg.name} has no dist build at ${sourceDist}. Run its build before packaging.`
    )
  }

  // Replace pnpm's deployed workspace snapshot with the current build output.
  await fs.rm(destDir, { recursive: true, force: true })
  await fs.mkdir(destDir, { recursive: true })

  const metadataFiles = ['package.json', 'README.md', 'LICENSE']
  for (const file of metadataFiles) {
    const sourceFile = path.join(pkg.source, file)
    if (await pathExists(sourceFile)) {
      await fs.copyFile(sourceFile, path.join(destDir, file))
    }
  }

  await fs.cp(sourceDist, path.join(destDir, 'dist'), {
    recursive: true,
    force: true
  })

  const sourceBin = path.join(pkg.source, 'bin')
  if (await pathExists(sourceBin)) {
    await fs.cp(sourceBin, path.join(destDir, 'bin'), {
      recursive: true,
      force: true
    })
  }
}

async function main() {
  await fs.rm(outputDir, { recursive: true, force: true })

  for (const pkg of packagesToMirror) {
    await copyPackage(pkg)
  }
}

main()
  .then(() => {
    ui.success(
      'Workspace packages mirrored',
      [
        `Target: ${nodeModulesRoot}`,
        `Packages: ${packagesToMirror.map((pkg) => pkg.name).join(', ')}`
      ],
      ['pnpm run verify:packdeps']
    )
  })
  .catch((error) => {
    errorUi.error(error, [
      'Build workspace packages (pnpm dev:prebuild) so each package has a dist directory, then retry packaging.'
    ])
    process.exitCode = 1
  })

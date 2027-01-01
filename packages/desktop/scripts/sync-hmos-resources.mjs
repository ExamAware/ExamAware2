import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadLocalEnv } from '../../../scripts/load-local-env.mjs'
import { createCliUI } from '../../../scripts/lib/cli-ui.mjs'
import { ensureOhosWorkspace } from './prepare-ohos-project.mjs'

loadLocalEnv()

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const desktopRoot = path.resolve(scriptDir, '..')
const workspaceRoot = path.resolve(desktopRoot, '..', '..')
const outputRoot = process.env.EXAMAWARE_HMOS_OUTPUT
  ? path.resolve(process.env.EXAMAWARE_HMOS_OUTPUT)
  : path.join(desktopRoot, 'out', 'hmos')

async function findPackagedApp(dir, depth = 0) {
  if (depth > 7) return null
  let entries
  try {
    entries = await fs.readdir(dir, { withFileTypes: true })
  } catch {
    return null
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    if (entry.name === 'node_modules' || entry.name === 'dist') continue
    const child = path.join(dir, entry.name)
    if (entry.name === 'app' && /^resources$/i.test(path.basename(dir))) return child
    const found = await findPackagedApp(child, depth + 1)
    if (found) return found
  }
  return null
}

async function requirePath(target, label) {
  try {
    await fs.access(target)
  } catch {
    throw new Error(`Required HarmonyOS resource is missing (${label}): ${target}`)
  }
}

async function requireAny(paths, label) {
  for (const target of paths) {
    try {
      await fs.access(target)
      return target
    } catch {}
  }
  throw new Error(`Required HarmonyOS resource is missing (${label}): ${paths.join(' or ')}`)
}

const ui = createCliUI({ name: 'sync-hmos-resources', title: 'ExamAware | HarmonyOS resources' })

async function measureTree(root) {
  const entries = await fs.readdir(root, { withFileTypes: true })
  let files = 0
  let bytes = 0
  for (const entry of entries) {
    const child = path.join(root, entry.name)
    if (entry.isDirectory()) {
      const nested = await measureTree(child)
      files += nested.files
      bytes += nested.bytes
    } else if (entry.isFile()) {
      files += 1
      bytes += (await fs.stat(child)).size
    }
  }
  return { files, bytes }
}

async function main() {
  await fs.access(outputRoot).catch(() => {
    throw new Error(
      `Unpacked desktop output directory was not found: ${outputRoot}. Run the desktop OHOS build first.`
    )
  })

  const source = await findPackagedApp(outputRoot)
  if (!source) {
    throw new Error(`Unpacked Electron app not found below ${outputRoot}`)
  }

  await requirePath(path.join(source, 'package.json'), 'package.json')
  await requireAny(
    [path.join(source, 'dist', 'main', 'index.js'), path.join(source, 'dist', 'main', 'index.mjs')],
    'main entry'
  )
  await requireAny(
    [
      path.join(source, 'dist', 'preload', 'index.mjs'),
      path.join(source, 'dist', 'preload', 'index.js')
    ],
    'preload entry'
  )
  await requirePath(path.join(source, 'dist', 'renderer', 'index.html'), 'renderer entry')

  const hapRoot = await ensureOhosWorkspace()
  const destination = path.join(
    hapRoot,
    'web_engine',
    'src',
    'main',
    'resources',
    'resfile',
    'resources',
    'app'
  )
  const measure = await measureTree(source)
  ui.header([`Source ${source}`, `Destination ${destination}`])
  const syncStep = ui.startStep('Sync packaged desktop resources')
  try {
    await fs.rm(destination, { recursive: true, force: true })
    await fs.mkdir(path.dirname(destination), { recursive: true })
    await fs.cp(source, destination, { recursive: true, force: true })
    syncStep.succeed(`${measure.files} files, ${ui.formatBytes(measure.bytes)}`)
  } catch (error) {
    syncStep.fail(error instanceof Error ? error.message : String(error))
    throw error
  }

  ui.success('HarmonyOS resources synced', [
    `Source: ${source}`,
    `Destination: ${destination}`,
    `Files: ${measure.files}`,
    `Size: ${ui.formatBytes(measure.bytes)}`
  ])
}

main().catch((error) => {
  ui.error(error, ['Run pnpm ohos:build first, then retry resource synchronization.'])
  process.exitCode = 1
})

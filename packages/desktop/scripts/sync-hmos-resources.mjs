import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadLocalEnv } from '../../../scripts/load-local-env.mjs'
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
await fs.rm(destination, { recursive: true, force: true })
await fs.mkdir(path.dirname(destination), { recursive: true })
await fs.cp(source, destination, { recursive: true, force: true })

console.log(`[sync-hmos-resources] ${source}`)
console.log(`[sync-hmos-resources] -> ${destination}`)

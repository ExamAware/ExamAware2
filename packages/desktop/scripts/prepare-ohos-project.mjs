import { createHash } from 'node:crypto'
import { createReadStream, existsSync } from 'node:fs'
import fs from 'node:fs/promises'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const AdmZip = require('adm-zip')
const tar = require('tar')

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const desktopRoot = path.resolve(scriptDir, '..')
const workspaceRoot = path.resolve(desktopRoot, '..', '..')
const ohosRoot = path.join(workspaceRoot, 'platform', 'ohos')
const manifestPath = path.join(ohosRoot, 'vendor.json')
const overlayRoot = path.join(ohosRoot, 'app', 'ohos_hap')
const repoVendorCache = path.join(ohosRoot, '.vendor-cache')
const defaultWorkspaceRoot = path.join(ohosRoot, '.workspace', 'ohos_hap')

const requiredWorkspaceFiles = [
  'build-profile.json5',
  'AppScope/app.json5',
  'electron/build-profile.json5',
  'electron/src/main/module.json5',
  'web_engine/build-profile.json5',
  'web_engine/src/main/module.json5'
]

export async function loadVendorManifest() {
  return JSON.parse(await fs.readFile(manifestPath, 'utf8'))
}

export function resolveOhosWorkspace(env = process.env) {
  const override = env.OHOS_HAP_PATH?.trim()
  return override ? path.resolve(override) : defaultWorkspaceRoot
}

function isOhosProjectDir(dir) {
  return (
    existsSync(path.join(dir, 'build-profile.json5')) &&
    existsSync(path.join(dir, 'electron')) &&
    existsSync(path.join(dir, 'web_engine'))
  )
}

function normalizeVendorDir(candidate) {
  if (!candidate) return null
  const candidates = [
    candidate,
    path.join(candidate, 'ohos_hap'),
    path.join(candidate, 'libelectron', 'ohos_hap'),
    path.join(candidate, 'libelectron')
  ]
  return candidates.find(isOhosProjectDir) ?? null
}

function vendorCacheBases(env = process.env) {
  const bases = []
  const envCache = env.EXAMAWARE_OHOS_VENDOR_CACHE?.trim()
  if (envCache) bases.push(path.resolve(envCache))
  bases.push(repoVendorCache)
  bases.push(path.join(os.homedir(), '.cache', 'examaware', 'ohos'))
  return [...new Set(bases)]
}

function extractionCacheBase(env = process.env) {
  const envCache = env.EXAMAWARE_OHOS_VENDOR_CACHE?.trim()
  return envCache ? path.resolve(envCache) : repoVendorCache
}

async function isPreparedWorkspace(dir) {
  for (const relativePath of requiredWorkspaceFiles) {
    try {
      await fs.access(path.join(dir, relativePath))
    } catch {
      return false
    }
  }
  return true
}

async function sha256File(file) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(file)) hash.update(chunk)
  return hash.digest('hex')
}

function normalizeArchiveEntry(entry) {
  return entry.replaceAll('\\', '/').replace(/^\.\//, '')
}

async function extractTarball(tarFile, tempRoot, manifest) {
  const vendorPrefix = manifest.vendorPath.replace(/\/$/, '')
  await tar.x({
    file: tarFile,
    cwd: tempRoot,
    filter(entryPath) {
      const normalized = normalizeArchiveEntry(entryPath)
      if (!normalized) return false
      if (
        normalized === `${vendorPrefix}/docs` ||
        normalized.startsWith(`${vendorPrefix}/docs/`)
      ) {
        return false
      }
      if (
        normalized === 'libelectron/lib.unstripped' ||
        normalized.startsWith('libelectron/lib.unstripped/')
      ) {
        return false
      }
      return normalized === vendorPrefix || normalized.startsWith(`${vendorPrefix}/`)
    }
  })
}

async function extractVendorArchive(manifest, archive, cacheBase, env) {
  if (manifest.sha256 && env.OHOS_SKIP_VENDOR_CHECKSUM !== '1') {
    const actual = await sha256File(archive)
    if (actual !== manifest.sha256) {
      throw new Error(
        `HarmonyOS vendor archive checksum mismatch for ${archive}:\n` +
          `  expected ${manifest.sha256}\n  actual   ${actual}`
      )
    }
  }

  const cachedVendor = path.join(cacheBase, manifest.version, 'ohos_hap')
  await fs.mkdir(path.dirname(cachedVendor), { recursive: true })
  const tempRoot = await fs.mkdtemp(path.join(path.dirname(cachedVendor), '.extract-'))

  try {
    let tarFile = archive
    if (/\.zip$/i.test(archive)) {
      const zip = new AdmZip(archive)
      const entry = zip.getEntry(manifest.innerArchive)
      if (!entry) {
        throw new Error(
          `Vendor archive does not contain ${manifest.innerArchive}: ${archive}`
        )
      }
      tarFile = path.join(tempRoot, manifest.innerArchive)
      await fs.writeFile(tarFile, entry.getData())
    }

    await extractTarball(tarFile, tempRoot, manifest)
    const extracted = path.join(tempRoot, ...manifest.vendorPath.split('/'))
    if (!isOhosProjectDir(extracted)) {
      throw new Error(`Extracted vendor archive did not contain ${manifest.vendorPath}: ${archive}`)
    }

    await fs.rm(cachedVendor, { recursive: true, force: true })
    await fs.rename(extracted, cachedVendor)
  } finally {
    await fs.rm(tempRoot, { recursive: true, force: true })
  }

  return cachedVendor
}

async function resolveVendorSource(manifest, env) {
  const explicitDir = env.OHOS_VENDOR_DIR?.trim()
  if (explicitDir) {
    const resolvedDir = normalizeVendorDir(path.resolve(explicitDir))
    if (!resolvedDir) {
      throw new Error(
        `OHOS_VENDOR_DIR does not point to an extracted ohos_hap project: ${explicitDir}`
      )
    }
    return { type: 'dir', dir: resolvedDir }
  }

  const explicitArchive = env.OHOS_VENDOR_ARCHIVE?.trim()
  if (explicitArchive) {
    const archive = path.resolve(explicitArchive)
    if (!existsSync(archive)) {
      throw new Error(`OHOS_VENDOR_ARCHIVE was not found: ${archive}`)
    }
    return {
      type: 'archive',
      archive,
      cacheBase: extractionCacheBase(env)
    }
  }

  for (const cacheBase of vendorCacheBases(env)) {
    const cachedVendor = path.join(cacheBase, manifest.version, 'ohos_hap')
    if (await isPreparedWorkspace(cachedVendor)) {
      return { type: 'dir', dir: cachedVendor }
    }
  }

  for (const cacheBase of vendorCacheBases(env)) {
    const archiveCandidates = [
      path.join(cacheBase, manifest.archiveName),
      path.join(cacheBase, manifest.version, manifest.archiveName)
    ]
    for (const archive of archiveCandidates) {
      if (existsSync(archive)) {
        return { type: 'archive', archive, cacheBase }
      }
    }
  }

  const repoCachePath = path.join(repoVendorCache, manifest.archiveName)
  const osCachePath = path.join(
    os.homedir(),
    '.cache',
    'examaware',
    'ohos',
    manifest.version
  )
  throw new Error(
    `HarmonyOS Electron ${manifest.version} vendor source was not found.\n` +
      `Place ${manifest.archiveName} in ${repoCachePath} (git-ignored),\n` +
      `or in an OS cache: ${osCachePath}/ or ${path.join(os.homedir(), '.cache', 'examaware', 'ohos')}/.\n` +
      `You can also set OHOS_VENDOR_ARCHIVE=/path/to/${manifest.archiveName}, ` +
      `OHOS_VENDOR_DIR=/path/to/extracted/libelectron/ohos_hap, or EXAMAWARE_OHOS_VENDOR_CACHE=<cache-dir>.\n` +
      'See platform/ohos/README.md for the local vendor cache workflow.'
  )
}

async function validateWorkspace(target) {
  for (const relativePath of requiredWorkspaceFiles) {
    await fs.access(path.join(target, relativePath)).catch(() => {
      throw new Error(`Prepared OHOS workspace is missing ${relativePath}: ${target}`)
    })
  }
  const appJson = await fs.readFile(path.join(target, 'AppScope', 'app.json5'), 'utf8')
  if (!appJson.includes('org.examaware.desktop2')) {
    throw new Error(`ExamAware OHOS app overlay was not applied to ${target}`)
  }
}

export async function prepareOhosWorkspace({ force = false, env = process.env } = {}) {
  const manifest = await loadVendorManifest()
  if (!existsSync(overlayRoot)) {
    throw new Error(`ExamAware OHOS overlay directory was not found: ${overlayRoot}`)
  }

  const target = resolveOhosWorkspace(env)
  const customTarget = Boolean(env.OHOS_HAP_PATH?.trim())
  if (customTarget && !force && (await isPreparedWorkspace(target))) {
    console.log(`[prepare-ohos-project] using existing OHOS_HAP_PATH workspace: ${target}`)
    return target
  }

  const source = await resolveVendorSource(manifest, env)
  const vendorDir =
    source.type === 'dir'
      ? source.dir
      : await extractVendorArchive(manifest, source.archive, source.cacheBase, env)
  console.log(`[prepare-ohos-project] vendor ${manifest.version}: ${vendorDir}`)

  await fs.rm(target, { recursive: true, force: true })
  await fs.mkdir(path.dirname(target), { recursive: true })
  await fs.cp(vendorDir, target, { recursive: true, force: true, dereference: true })
  await fs.cp(overlayRoot, target, { recursive: true, force: true })

  const appPlaceholder = path.join(
    target,
    'web_engine',
    'src',
    'main',
    'resources',
    'resfile',
    'resources',
    'app'
  )
  await fs.rm(appPlaceholder, { recursive: true, force: true })
  await fs.mkdir(appPlaceholder, { recursive: true })

  await validateWorkspace(target)
  console.log(`[prepare-ohos-project] ${manifest.version} + app overlay -> ${target}`)
  return target
}

export async function ensureOhosWorkspace({ env = process.env } = {}) {
  const target = resolveOhosWorkspace(env)
  if (await isPreparedWorkspace(target)) return target
  return prepareOhosWorkspace({ env })
}

const isMain =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (isMain) {
  try {
    await prepareOhosWorkspace({ force: process.argv.includes('--force') })
  } catch (error) {
    console.error(`[prepare-ohos-project] ${error instanceof Error ? error.message : error}`)
    process.exitCode = 1
  }
}

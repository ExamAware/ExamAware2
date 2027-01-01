import { createHash, randomUUID } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync } from 'node:fs'
import fs from 'node:fs/promises'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'
import { loadLocalEnv } from '../../../scripts/load-local-env.mjs'

loadLocalEnv()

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
const osVendorCacheRoot = path.join(os.homedir(), '.cache', 'examaware', 'ohos')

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

function resolveCacheLayout(env = process.env, { repoCache, osCache } = {}) {
  const repo = repoCache ? path.resolve(repoCache) : repoVendorCache
  const osCacheRoot = osCache ? path.resolve(osCache) : osVendorCacheRoot
  const envCache = env.EXAMAWARE_OHOS_VENDOR_CACHE?.trim()
  const lookupBases = []
  if (envCache) lookupBases.push(path.resolve(envCache))
  lookupBases.push(repo, osCacheRoot)
  return {
    repoCache: repo,
    osCache: osCacheRoot,
    lookupBases: [...new Set(lookupBases)],
    extractionBase: envCache ? path.resolve(envCache) : repo
  }
}

export function isOhosVendorOffline(env = process.env) {
  const value = env.OHOS_VENDOR_OFFLINE?.trim().toLowerCase()
  return value === '1' || value === 'true'
}

function parseUrlList(value) {
  if (!value) return []
  return value
    .split(/[\s,]+/)
    .map((entry) => entry.trim())
    .filter(Boolean)
}

export function resolveVendorDownloadUrls(manifest, env = process.env) {
  const envUrls = [
    ...parseUrlList(env.OHOS_VENDOR_URL),
    ...parseUrlList(env.OHOS_VENDOR_URLS)
  ]
  const manifestUrls = [
    ...(typeof manifest.downloadUrl === 'string' ? [manifest.downloadUrl] : []),
    ...(Array.isArray(manifest.downloadUrls) ? manifest.downloadUrls : [])
  ].filter((entry) => typeof entry === 'string')
  const selected = envUrls.length > 0 ? envUrls : manifestUrls
  return [...new Set(selected.map((entry) => entry.trim()).filter(Boolean))]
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

function formatMegabytes(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function describeError(error) {
  if (!(error instanceof Error)) return String(error)
  const cause = error.cause instanceof Error ? ` (${error.cause.message})` : ''
  return `${error.message}${cause}`
}

function createDownloadProgress(label) {
  const stream = process.stderr
  const isTty = Boolean(stream.isTTY)
  let totalBytes = 0
  let lastPercent = -1
  let lastBytes = 0
  let lastTime = Date.now()
  let wrote = false

  return {
    setTotal(bytes) {
      totalBytes = bytes
    },
    update(downloaded) {
      if (totalBytes > 0) {
        const percent = Math.min(100, Math.floor((downloaded / totalBytes) * 100))
        if (isTty) {
          if (percent === lastPercent) return
          lastPercent = percent
          wrote = true
          stream.write(
            `\r[prepare-ohos-project] downloading ${label}: ${percent}% ` +
              `(${formatMegabytes(downloaded)} / ${formatMegabytes(totalBytes)})`
          )
        } else if (percent >= lastPercent + 10 || percent === 100) {
          lastPercent = percent
          wrote = true
          stream.write(
            `[prepare-ohos-project] downloading ${label}: ${percent}% ` +
              `(${formatMegabytes(downloaded)} / ${formatMegabytes(totalBytes)})\n`
          )
        }
        return
      }
      const now = Date.now()
      if (now - lastTime >= 5000 || downloaded - lastBytes >= 25 * 1024 * 1024) {
        lastTime = now
        lastBytes = downloaded
        wrote = true
        stream.write(
          `[prepare-ohos-project] downloading ${label}: ${formatMegabytes(downloaded)}\n`
        )
      }
    },
    finish() {
      if (isTty && wrote) stream.write('\n')
    },
    abort() {
      if (isTty && wrote) stream.write('\n')
    }
  }
}

async function downloadFile(url, tempFile, { sha256, label }) {
  let response
  try {
    response = await fetch(url, {
      redirect: 'follow',
      headers: {
        'user-agent': 'examaware-ohos-prepare',
        'accept-encoding': 'identity'
      }
    })
  } catch (error) {
    throw new Error(`network error: ${describeError(error)}`)
  }

  if (!response.ok) {
    try {
      await response.body?.cancel()
    } catch {}
    throw new Error(`HTTP ${response.status} ${response.statusText}`.trim())
  }
  if (!response.body) throw new Error('empty response body')

  const totalBytes = Number(response.headers.get('content-length')) || 0
  const progress = createDownloadProgress(label)
  progress.setTotal(totalBytes)
  const hash = createHash('sha256')
  let downloaded = 0

  try {
    await pipeline(
      Readable.fromWeb(response.body),
      new Transform({
        transform(chunk, _encoding, callback) {
          hash.update(chunk)
          downloaded += chunk.length
          progress.update(downloaded)
          callback(null, chunk)
        }
      }),
      createWriteStream(tempFile, { flags: 'wx' })
    )
    progress.finish()
  } catch (error) {
    progress.abort()
    throw new Error(`download failed: ${describeError(error)}`)
  }

  const actual = hash.digest('hex')
  if (sha256 && actual !== sha256) {
    throw new Error(`checksum mismatch: expected ${sha256}, actual ${actual}`)
  }
  return downloaded
}

async function moveFileIntoPlace(tempFile, destination) {
  try {
    await fs.rename(tempFile, destination)
  } catch (error) {
    if (error?.code !== 'EEXIST' && error?.code !== 'EPERM') throw error
    await fs.rm(destination, { force: true })
    await fs.rename(tempFile, destination)
  }
}

function buildVendorFallbackInstructions(manifest, cacheLayout) {
  const repoCachePath = path.join(cacheLayout.repoCache, manifest.archiveName)
  const extractedCache = path.join(cacheLayout.extractionBase, manifest.version, 'ohos_hap')
  const localEnvPath = path.join(workspaceRoot, '.env.local')
  return (
    'One-time setup (no per-terminal exports needed):\n' +
    `  - Let pnpm ohos:prepare download the archive automatically (about 354 MB, cached locally); or\n` +
    `  - Place ${manifest.archiveName} in ${repoCachePath} (git-ignored), then rerun pnpm ohos:prepare; or\n` +
    `  - Copy .env.example to ${localEnvPath} (git-ignored) and set one override: ` +
    `OHOS_VENDOR_ARCHIVE=/path/to/${manifest.archiveName}, ` +
    `OHOS_VENDOR_DIR=/path/to/extracted/libelectron/ohos_hap, ` +
    `OHOS_VENDOR_URL=<archive-url> (or OHOS_VENDOR_URLS=<url1>,<url2>), or ` +
    `EXAMAWARE_OHOS_VENDOR_CACHE=<cache-dir> (archive or extracted cache); or\n` +
    `  - Use the OS cache ${cacheLayout.osCache}/ (archive or ${manifest.version}/ohos_hap); or\n` +
    '  - Set OHOS_VENDOR_OFFLINE=1 with a local archive to skip network access.\n' +
    `After the first pnpm ohos:prepare, the extracted cache at ${extractedCache} is reused automatically.\n` +
    'See platform/ohos/README.md for the vendor setup workflow.'
  )
}

function createVendorSourceError(manifest, cacheLayout, { offline = false, failures = [] } = {}) {
  const lines = []
  if (failures.length > 0) {
    lines.push(`Failed to download HarmonyOS Electron ${manifest.version} vendor archive.`)
    for (const failure of failures) {
      lines.push(`  - ${failure.url}: ${failure.reason}`)
    }
    lines.push(
      'Check network/proxy access and whether the release asset has been published, then rerun pnpm ohos:prepare.'
    )
  } else if (offline) {
    lines.push(
      `HarmonyOS Electron ${manifest.version} vendor source was not found and OHOS_VENDOR_OFFLINE=1 disables automatic download.`
    )
  } else {
    lines.push(
      `HarmonyOS Electron ${manifest.version} vendor source was not found and no download URL is configured in platform/ohos/vendor.json.`
    )
  }
  lines.push(buildVendorFallbackInstructions(manifest, cacheLayout))
  return new Error(lines.join('\n'))
}

export async function downloadVendorArchive(
  manifest,
  { cacheDir, env = process.env, urls = resolveVendorDownloadUrls(manifest, env), log = console.log } = {}
) {
  if (!cacheDir) throw new Error('downloadVendorArchive requires a cacheDir')
  const candidates = [...new Set((urls || []).map((entry) => entry.trim()).filter(Boolean))]
  if (candidates.length === 0) {
    throw createVendorSourceError(manifest, resolveCacheLayout(env))
  }

  const destination = path.join(cacheDir, manifest.archiveName)
  try {
    await fs.mkdir(cacheDir, { recursive: true })
  } catch (error) {
    throw new Error(
      `Unable to create HarmonyOS vendor cache directory ${cacheDir}: ${describeError(error)}\n` +
        'Set EXAMAWARE_OHOS_VENDOR_CACHE to a writable directory in .env.local and rerun pnpm ohos:prepare.'
    )
  }

  const failures = []
  for (let index = 0; index < candidates.length; index += 1) {
    const url = candidates[index]
    if (index === 0) {
      log(
        `[prepare-ohos-project] vendor archive not found locally; downloading ${manifest.archiveName} from ${url}`
      )
    } else {
      log(`[prepare-ohos-project] retrying vendor download from ${url}`)
    }
    const tempFile = path.join(
      cacheDir,
      `.${manifest.archiveName}.${process.pid}.${randomUUID()}.part`
    )
    try {
      const size = await downloadFile(url, tempFile, {
        sha256: manifest.sha256,
        label: manifest.archiveName
      })
      await moveFileIntoPlace(tempFile, destination)
      log(
        `[prepare-ohos-project] downloaded ${manifest.archiveName} (${formatMegabytes(size)}) -> ${destination}`
      )
      return destination
    } catch (error) {
      await fs.rm(tempFile, { force: true }).catch(() => {})
      const reason = describeError(error)
      failures.push({ url, reason })
      log(`[prepare-ohos-project] vendor download failed from ${url}: ${reason}`)
    }
  }

  throw createVendorSourceError(manifest, resolveCacheLayout(env), { failures })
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

export async function resolveVendorSource(manifest, env = process.env, cacheOptions = {}) {
  const cacheLayout = resolveCacheLayout(env, cacheOptions)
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
      cacheBase: cacheLayout.extractionBase
    }
  }

  for (const cacheBase of cacheLayout.lookupBases) {
    const cachedVendor = path.join(cacheBase, manifest.version, 'ohos_hap')
    if (await isPreparedWorkspace(cachedVendor)) {
      return { type: 'dir', dir: cachedVendor }
    }
  }

  for (const cacheBase of cacheLayout.lookupBases) {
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

  if (isOhosVendorOffline(env)) {
    throw createVendorSourceError(manifest, cacheLayout, { offline: true })
  }

  const urls = resolveVendorDownloadUrls(manifest, env)
  if (urls.length === 0) {
    throw createVendorSourceError(manifest, cacheLayout)
  }

  const archive = await downloadVendorArchive(manifest, {
    cacheDir: cacheLayout.extractionBase,
    env,
    urls
  })
  return { type: 'archive', archive, cacheBase: cacheLayout.extractionBase }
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

const USAGE = `Usage:
  node packages/desktop/scripts/prepare-ohos-project.mjs [options]

Options:
  --force              Rebuild the generated workspace even if it already exists
  --archive <path>     Use this vendor archive (same as OHOS_VENDOR_ARCHIVE)
  --vendor-dir <path>  Use this extracted ohos_hap directory (same as OHOS_VENDOR_DIR)
  -h, --help           Show this help

Vendor is resolved from .env.local overrides, the repo-local .vendor-cache
(archive or extracted cache), or the OS user cache. If no local copy exists,
the archive is downloaded automatically to the vendor cache unless
OHOS_VENDOR_OFFLINE=1 is set.
`

function parseCliArgs(argv) {
  const options = { force: false, help: false, env: { ...process.env } }
  let archiveFlag = null
  let vendorDirFlag = null

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--force') {
      options.force = true
    } else if (arg === '--help' || arg === '-h') {
      options.help = true
    } else if (arg === '--archive' || arg === '--vendor-dir') {
      const value = argv[index + 1]
      if (!value || value.startsWith('--')) {
        throw new Error(`${arg} requires a path argument`)
      }
      index += 1
      if (arg === '--archive') archiveFlag = value
      else vendorDirFlag = value
    } else if (arg.startsWith('--archive=')) {
      archiveFlag = arg.slice('--archive='.length)
      if (!archiveFlag) throw new Error('--archive requires a path argument')
    } else if (arg.startsWith('--vendor-dir=')) {
      vendorDirFlag = arg.slice('--vendor-dir='.length)
      if (!vendorDirFlag) throw new Error('--vendor-dir requires a path argument')
    } else {
      throw new Error(`Unknown argument: ${arg}`)
    }
  }

  if (archiveFlag && vendorDirFlag) {
    throw new Error('Use only one of --archive or --vendor-dir')
  }
  if (archiveFlag) options.env.OHOS_VENDOR_ARCHIVE = path.resolve(archiveFlag)
  if (vendorDirFlag) options.env.OHOS_VENDOR_DIR = path.resolve(vendorDirFlag)
  return options
}

const isMain =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (isMain) {
  try {
    const { force, env, help } = parseCliArgs(process.argv.slice(2))
    if (help) {
      process.stdout.write(USAGE)
    } else {
      await prepareOhosWorkspace({ force, env })
    }
  } catch (error) {
    console.error(`[prepare-ohos-project] ${error instanceof Error ? error.message : error}`)
    process.exitCode = 1
  }
}

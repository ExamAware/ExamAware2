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
import { createCliUI } from '../../../scripts/lib/cli-ui.mjs'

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
const workspaceMarkerName = '.examaware-ohos-workspace.json'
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
  const lookupBases = envCache
    ? [path.resolve(envCache), osCacheRoot]
    : [repo, osCacheRoot]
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

async function hashOverlayFiles(root) {
  const files = []
  async function collect(directory, relative = '') {
    const entries = await fs.readdir(directory, { withFileTypes: true })
    entries.sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0))
    for (const entry of entries) {
      const relativePath = relative ? path.join(relative, entry.name) : entry.name
      const absolutePath = path.join(directory, entry.name)
      if (entry.isDirectory()) {
        await collect(absolutePath, relativePath)
      } else if (entry.isFile()) {
        files.push({ relativePath: relativePath.replaceAll(path.sep, '/'), absolutePath })
      } else {
        throw new Error(`Unsupported OHOS overlay entry: ${absolutePath}`)
      }
    }
  }
  await collect(root)
  const hash = createHash('sha256')
  for (const file of files) {
    const contents = await fs.readFile(file.absolutePath)
    hash.update(String(Buffer.byteLength(file.relativePath)))
    hash.update(':')
    hash.update(file.relativePath)
    hash.update(':')
    hash.update(String(contents.length))
    hash.update(':')
    hash.update(contents)
  }
  return hash.digest('hex')
}

async function getWorkspaceMarker(target) {
  try {
    return JSON.parse(await fs.readFile(path.join(target, workspaceMarkerName), 'utf8'))
  } catch {
    return null
  }
}

async function isCurrentWorkspace(target, manifest, overlayDigest) {
  if (!(await isPreparedWorkspace(target))) return false
  const marker = await getWorkspaceMarker(target)
  if (
    marker?.vendorVersion !== manifest.version ||
    marker?.overlayDigest !== overlayDigest
  ) {
    return false
  }
  try {
    await validateWorkspace(target)
    return true
  } catch {
    return false
  }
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

async function downloadFile(url, tempFile, { sha256, label, ui }) {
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
  ui?.pause()
  const progress = ui?.progress(label, totalBytes)
  const hash = createHash('sha256')
  let downloaded = 0

  try {
    await pipeline(
      Readable.fromWeb(response.body),
      new Transform({
        transform(chunk, _encoding, callback) {
          hash.update(chunk)
          downloaded += chunk.length
          progress?.update(downloaded)
          callback(null, chunk)
        }
      }),
      createWriteStream(tempFile, { flags: 'wx' })
    )
    progress?.finish()
  } catch (error) {
    progress?.abort()
    throw new Error(`download failed: ${describeError(error)}`)
  }

  const actual = hash.digest('hex')
  const checksumStep = ui?.startStep('Verify vendor archive checksum')
  if (sha256 && actual !== sha256) {
    checksumStep?.fail('checksum mismatch')
    throw new Error(`checksum mismatch: expected ${sha256}, actual ${actual}`)
  }
  checksumStep?.succeed(sha256 ? 'SHA-256 verified' : 'no manifest checksum configured')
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
  {
    cacheDir,
    env = process.env,
    urls = resolveVendorDownloadUrls(manifest, env),
    log = console.log,
    ui = createCliUI({ name: 'prepare-ohos-project' })
  } = {}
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
    const step = ui?.startStep('Download vendor archive', `mirror ${index + 1} of ${candidates.length}`)
    try {
      const size = await downloadFile(url, tempFile, {
        sha256: manifest.sha256,
        label: manifest.archiveName,
        ui
      })
      await moveFileIntoPlace(tempFile, destination)
      step?.succeed(formatMegabytes(size))
      log(
        `[prepare-ohos-project] downloaded ${manifest.archiveName} (${formatMegabytes(size)}) -> ${destination}`
      )
      return destination
    } catch (error) {
      await fs.rm(tempFile, { force: true }).catch(() => {})
      const reason = describeError(error)
      step?.fail(reason)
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

export async function resolveVendorSource(
  manifest,
  env = process.env,
  cacheOptions = {},
  ui = createCliUI({ name: 'prepare-ohos-project' })
) {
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
    urls,
    ui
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

export async function prepareOhosWorkspace({
  force = false,
  env = process.env,
  ui = createCliUI({ name: 'prepare-ohos-project', title: 'ExamAware | HarmonyOS workspace' })
} = {}) {
  const manifest = await loadVendorManifest()
  if (!existsSync(overlayRoot)) {
    throw new Error(`ExamAware OHOS overlay directory was not found: ${overlayRoot}`)
  }

  const target = resolveOhosWorkspace(env)
  const overlayDigest = await hashOverlayFiles(overlayRoot)
  const sourceMode = env.OHOS_VENDOR_DIR?.trim()
    ? 'extracted vendor directory'
    : env.OHOS_VENDOR_ARCHIVE?.trim()
      ? 'vendor archive'
      : isOhosVendorOffline(env)
        ? 'offline cache'
        : 'automatic cache or download'
  ui.header([`Vendor ${manifest.version}`, `Workspace ${target}`, `Source ${sourceMode}`])

  if (!force && (await isCurrentWorkspace(target, manifest, overlayDigest))) {
    ui.success('Reusing current HarmonyOS workspace', [`Workspace: ${target}`, `Vendor: ${manifest.version}`], [
      'pnpm ohos:sync',
      'pnpm ohos:build:hap'
    ])
    return target
  }

  if (existsSync(target)) {
    ui.panel('Workspace refresh', [
      `Refreshing generated files in ${target}`,
      'Stop DevEco Run and avoid compiling while files are refreshed.',
      'Reload the project in DevEco Studio after refresh.'
    ])
  }

  const sourceStep = ui.startStep('Resolve vendor source')
  let source
  try {
    source = await resolveVendorSource(manifest, env, {}, ui)
    sourceStep.succeed(source.type === 'dir' ? 'existing extracted source' : 'archive ready')
  } catch (error) {
    sourceStep.fail(error instanceof Error ? error.message : String(error))
    throw error
  }

  let vendorDir
  if (source.type === 'dir') {
    vendorDir = source.dir
  } else {
    const extractionStep = ui.startStep('Extract vendor archive', formatMegabytes((await fs.stat(source.archive)).size))
    try {
      vendorDir = await extractVendorArchive(manifest, source.archive, source.cacheBase, env)
      extractionStep.succeed(vendorDir)
    } catch (error) {
      extractionStep.fail(error instanceof Error ? error.message : String(error))
      throw error
    }
  }
  ui.info(`Vendor ${manifest.version}: ${vendorDir}`)

  const overlayStep = ui.startStep('Apply app overlay and validate workspace')
  try {
    await fs.mkdir(path.dirname(target), { recursive: true })
    try {
      await fs.mkdir(target, { recursive: true })
    } catch (error) {
      if (error?.code === 'EEXIST') {
        const stat = await fs.stat(target).catch(() => null)
        if (!stat?.isDirectory()) {
          throw new Error(`OHOS workspace path exists but is not a directory: ${target}`)
        }
      } else {
        throw error
      }
    }
    const existingEntries = await fs.readdir(target)
    for (const entry of existingEntries) {
      await fs.rm(path.join(target, entry), { recursive: true, force: true })
    }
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
    await fs.writeFile(
      path.join(target, workspaceMarkerName),
      `${JSON.stringify({ vendorVersion: manifest.version, overlayDigest }, null, 2)}\n`
    )
    overlayStep.succeed()
  } catch (error) {
    overlayStep.fail(error instanceof Error ? error.message : String(error))
    throw error
  }

  ui.success('HarmonyOS workspace prepared', [`Workspace: ${target}`, `Vendor: ${manifest.version}`], [
    'pnpm ohos:sync',
    'pnpm ohos:build:hap'
  ])
  return target
}

export async function ensureOhosWorkspace({ env = process.env } = {}) {
  const target = resolveOhosWorkspace(env)
  const manifest = await loadVendorManifest()
  const overlayDigest = await hashOverlayFiles(overlayRoot)
  if (await isCurrentWorkspace(target, manifest, overlayDigest)) return target
  return prepareOhosWorkspace({ env })
}

const USAGE = `Usage:
  node packages/desktop/scripts/prepare-ohos-project.mjs [options]

Options:
  --force              Refresh the generated workspace even if it is already current
  --archive <path>     Use this vendor archive (same as OHOS_VENDOR_ARCHIVE)
  --vendor-dir <path>  Use this extracted ohos_hap directory (same as OHOS_VENDOR_DIR)
  -h, --help           Show this help

Vendor is resolved from .env.local overrides, the repo-local .vendor-cache
(archive or extracted cache), or the OS user cache. If no local copy exists,
the archive is downloaded automatically to the vendor cache unless
OHOS_VENDOR_OFFLINE=1 is set.
Terminal output is plain automatically in CI, non-TTY, TERM=dumb, or with NO_COLOR.
Set FORCE_COLOR=1 to force ANSI color, or EXAMAWARE_UI=plain for stable plain output.
Current workspaces are reused; vendor or overlay changes and --force trigger refresh.
Stop DevEco Run while refreshing, then reload the project in DevEco Studio.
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
    const ui = createCliUI({ name: 'prepare-ohos-project', title: 'ExamAware | HarmonyOS workspace' })
    ui.error(error, ['Check vendor settings in .env.local or run with --help for setup options.'])
    process.exitCode = 1
  }
}

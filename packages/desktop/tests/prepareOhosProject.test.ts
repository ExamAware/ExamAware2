import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  statSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  downloadVendorArchive,
  prepareOhosWorkspace,
  resolveVendorDownloadUrls,
  resolveVendorSource
} from '../scripts/prepare-ohos-project.mjs'

type Manifest = {
  version?: string
  archiveName: string
  sha256?: string
  downloadUrl?: string
  downloadUrls?: string[]
}

const servers: Server[] = []
const tempDirs: string[] = []

async function startServer(
  handler: (request: IncomingMessage, response: ServerResponse) => void
): Promise<string> {
  const server = createServer(handler)
  servers.push(server)
  const listening = Promise.withResolvers<void>()
  server.once('error', listening.reject)
  server.listen(0, '127.0.0.1', () => listening.resolve())
  await listening.promise
  const address = server.address()
  if (!address || typeof address === 'string') {
    throw new Error('Test server did not bind to a TCP port')
  }
  return `http://127.0.0.1:${address.port}`
}

function createTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'examaware-ohos-test-'))
  tempDirs.push(dir)
  return dir
}

function sha256(data: Buffer): string {
  return createHash('sha256').update(data).digest('hex')
}

function writePreparedVendor(dir: string): void {
  const files = [
    'build-profile.json5',
    'AppScope/app.json5',
    'electron/build-profile.json5',
    'electron/src/main/module.json5',
    'web_engine/build-profile.json5',
    'web_engine/src/main/module.json5'
  ]
  for (const file of files) {
    const target = join(dir, file)
    mkdirSync(join(target, '..'), { recursive: true })
    writeFileSync(target, '')
  }
}

afterEach(async () => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections?.()
    const closed = Promise.withResolvers<void>()
    server.close(() => closed.resolve())
    await closed.promise
  }
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

describe('OHOS vendor download URL resolution', () => {
  it('uses manifest URL metadata and deduplicates mirrors', () => {
    const manifest: Manifest = {
      archiveName: 'vendor.zip',
      downloadUrl: 'https://primary.example/vendor.zip',
      downloadUrls: ['https://primary.example/vendor.zip', 'https://mirror.example/vendor.zip']
    }

    expect(resolveVendorDownloadUrls(manifest, {})).toEqual([
      'https://primary.example/vendor.zip',
      'https://mirror.example/vendor.zip'
    ])
  })

  it('lets environment overrides replace the manifest URLs', () => {
    const manifest: Manifest = {
      archiveName: 'vendor.zip',
      downloadUrl: 'https://primary.example/vendor.zip',
      downloadUrls: ['https://mirror.example/vendor.zip']
    }

    expect(
      resolveVendorDownloadUrls(manifest, {
        OHOS_VENDOR_URL: 'https://override.example/vendor.zip'
      })
    ).toEqual(['https://override.example/vendor.zip'])
    expect(
      resolveVendorDownloadUrls(manifest, {
        OHOS_VENDOR_URLS: 'https://a.example/vendor.zip, https://b.example/vendor.zip'
      })
    ).toEqual(['https://a.example/vendor.zip', 'https://b.example/vendor.zip'])
  })
})

describe('OHOS vendor automatic download', () => {
  it('follows redirects, retries mirrors, replaces stale archives and cleans temp files', async () => {
    const payload = Buffer.from('examaware vendor archive fixture '.repeat(256))
    const baseUrl = await startServer((request, response) => {
      if (request.url === '/redirect') {
        response.writeHead(302, { location: '/vendor.zip' })
        response.end()
        return
      }
      if (request.url === '/vendor.zip') {
        response.writeHead(200, { 'content-length': payload.length })
        response.end(payload)
        return
      }
      response.writeHead(404)
      response.end()
    })
    const cacheDir = createTempDir()
    const destination = join(cacheDir, 'vendor-test.zip')
    writeFileSync(destination, 'stale download')

    const archive = await downloadVendorArchive(
      { archiveName: 'vendor-test.zip', sha256: sha256(payload) },
      {
        cacheDir,
        env: { OHOS_VENDOR_URLS: `${baseUrl}/missing ${baseUrl}/redirect` }
      }
    )

    expect(archive).toBe(destination)
    expect(readFileSync(destination).equals(payload)).toBe(true)
    expect(readdirSync(cacheDir)).toEqual(['vendor-test.zip'])
  })

  it('rejects a checksum mismatch without leaving a partial archive behind', async () => {
    const payload = Buffer.from('corrupted vendor archive')
    const baseUrl = await startServer((_request, response) => {
      response.writeHead(200, { 'content-length': payload.length })
      response.end(payload)
    })
    const cacheDir = createTempDir()

    await expect(
      downloadVendorArchive(
        { version: '37.3.0-test', archiveName: 'vendor-test.zip', sha256: '0'.repeat(64) },
        { cacheDir, env: { OHOS_VENDOR_URL: `${baseUrl}/vendor.zip` } }
      )
    ).rejects.toThrow(/checksum mismatch/)

    expect(existsSync(join(cacheDir, 'vendor-test.zip'))).toBe(false)
    expect(readdirSync(cacheDir)).toEqual([])
  })

  it('downloads automatically when no local vendor source exists', async () => {
    const payload = Buffer.from('automatic download fixture '.repeat(64))
    const baseUrl = await startServer((_request, response) => {
      response.writeHead(200, { 'content-length': payload.length })
      response.end(payload)
    })
    const repoCache = createTempDir()
    const osCache = createTempDir()
    const manifest: Manifest = {
      version: '37.3.0-test',
      archiveName: 'vendor-test.zip',
      sha256: sha256(payload)
    }

    const source = (await resolveVendorSource(
      manifest,
      { OHOS_VENDOR_URL: `${baseUrl}/vendor.zip` },
      { repoCache, osCache }
    )) as { type: string; archive: string; cacheBase: string }

    expect(source.type).toBe('archive')
    expect(source.archive).toBe(join(repoCache, 'vendor-test.zip'))
    expect(readFileSync(source.archive).equals(payload)).toBe(true)
  })

  it('reuses local archives and caches without network access', async () => {
    let requests = 0
    const baseUrl = await startServer((_request, response) => {
      requests += 1
      response.writeHead(500)
      response.end()
    })
    const tempRoot = createTempDir()
    const localArchive = join(tempRoot, 'vendor-test.zip')
    writeFileSync(localArchive, 'local archive')
    const manifest: Manifest = { version: '37.3.0-test', archiveName: 'vendor-test.zip' }

    const fromArchive = (await resolveVendorSource(
      manifest,
      { OHOS_VENDOR_ARCHIVE: localArchive, OHOS_VENDOR_URL: `${baseUrl}/vendor.zip` },
      { repoCache: createTempDir(), osCache: createTempDir() }
    )) as { type: string; archive: string }
    expect(fromArchive).toMatchObject({ type: 'archive', archive: localArchive })

    const cacheDir = createTempDir()
    const extracted = join(cacheDir, manifest.version!, 'ohos_hap')
    writePreparedVendor(extracted)
    const fromCache = (await resolveVendorSource(
      manifest,
      {
        EXAMAWARE_OHOS_VENDOR_CACHE: cacheDir,
        OHOS_VENDOR_URL: `${baseUrl}/vendor.zip`
      },
      { repoCache: createTempDir(), osCache: createTempDir() }
    )) as { type: string; dir: string }
    expect(fromCache).toMatchObject({ type: 'dir', dir: extracted })
    expect(requests).toBe(0)
  })

  it('uses EXAMAWARE_OHOS_VENDOR_CACHE instead of the default repository cache', async () => {
    const repoCache = createTempDir()
    writePreparedVendor(join(repoCache, '37.3.0-test', 'ohos_hap'))
    const manifest: Manifest = { version: '37.3.0-test', archiveName: 'vendor-test.zip' }

    await expect(
      resolveVendorSource(
        manifest,
        {
          EXAMAWARE_OHOS_VENDOR_CACHE: createTempDir(),
          OHOS_VENDOR_OFFLINE: '1'
        },
        { repoCache, osCache: createTempDir() }
      )
    ).rejects.toThrow(/OHOS_VENDOR_OFFLINE=1/)
  })

  it('skips network access when OHOS_VENDOR_OFFLINE=1', async () => {
    let requests = 0
    const baseUrl = await startServer((_request, response) => {
      requests += 1
      response.writeHead(500)
      response.end()
    })
    const manifest: Manifest = {
      version: '37.3.0-test',
      archiveName: 'vendor-test.zip',
      downloadUrl: `${baseUrl}/vendor.zip`
    }

    await expect(
      resolveVendorSource(
        manifest,
        { OHOS_VENDOR_OFFLINE: '1', OHOS_VENDOR_URL: `${baseUrl}/vendor.zip` },
        { repoCache: createTempDir(), osCache: createTempDir() }
      )
    ).rejects.toThrow(/OHOS_VENDOR_OFFLINE=1/)
    expect(requests).toBe(0)
  })
})

describe('OHOS workspace refresh', () => {
  it('keeps the workspace root while replacing stale generated contents', async () => {
    const root = createTempDir()
    const vendor = join(root, 'vendor')
    const workspace = join(root, 'workspace')
    writePreparedVendor(vendor)

    await prepareOhosWorkspace({
      force: true,
      env: { OHOS_VENDOR_DIR: vendor, OHOS_HAP_PATH: workspace }
    })
    const originalInode = statSync(workspace).ino
    writeFileSync(join(workspace, 'stale-from-previous-generation.txt'), 'stale')

    await prepareOhosWorkspace({
      force: true,
      env: { OHOS_VENDOR_DIR: vendor, OHOS_HAP_PATH: workspace }
    })

    expect(statSync(workspace).isDirectory()).toBe(true)
    if (originalInode !== 0) expect(statSync(workspace).ino).toBe(originalInode)
    expect(existsSync(join(workspace, 'stale-from-previous-generation.txt'))).toBe(false)
    expect(readFileSync(join(workspace, 'AppScope/app.json5'), 'utf8')).toContain(
      'org.examaware.desktop2'
    )
    expect(
      JSON.parse(readFileSync(join(workspace, '.examaware-ohos-workspace.json'), 'utf8'))
    ).toMatchObject({ vendorVersion: expect.any(String), overlayDigest: expect.any(String) })
  })

  it('reuses a current workspace without vendor access or rewriting generated files', async () => {
    const root = createTempDir()
    const vendor = join(root, 'vendor')
    const workspace = join(root, 'workspace')
    writePreparedVendor(vendor)
    const sourceEnv = { OHOS_VENDOR_DIR: vendor, OHOS_HAP_PATH: workspace }
    await prepareOhosWorkspace({ env: sourceEnv })
    const sentinel = join(workspace, 'keep-on-reuse.txt')
    writeFileSync(sentinel, 'preserved')
    const appConfig = join(workspace, 'AppScope/app.json5')
    const originalMtime = statSync(appConfig).mtimeMs

    await expect(
      prepareOhosWorkspace({
        env: { OHOS_HAP_PATH: workspace, OHOS_VENDOR_OFFLINE: '1' }
      })
    ).resolves.toBe(workspace)

    expect(readFileSync(sentinel, 'utf8')).toBe('preserved')
    expect(statSync(appConfig).mtimeMs).toBe(originalMtime)
  })

  it('refreshes when the recorded overlay digest is stale', async () => {
    const root = createTempDir()
    const vendor = join(root, 'vendor')
    const workspace = join(root, 'workspace')
    writePreparedVendor(vendor)
    const env = { OHOS_VENDOR_DIR: vendor, OHOS_HAP_PATH: workspace }
    await prepareOhosWorkspace({ env })
    const originalInode = statSync(workspace).ino
    const markerPath = join(workspace, '.examaware-ohos-workspace.json')
    const marker = JSON.parse(readFileSync(markerPath, 'utf8'))
    writeFileSync(markerPath, JSON.stringify({ ...marker, overlayDigest: 'stale' }))
    const staleFile = join(workspace, 'stale-generated-file.txt')
    writeFileSync(staleFile, 'stale')

    await prepareOhosWorkspace({ env })

    expect(statSync(workspace).ino).toBe(originalInode)
    expect(existsSync(staleFile)).toBe(false)
    expect(JSON.parse(readFileSync(markerPath, 'utf8')).overlayDigest).not.toBe('stale')
  })
})

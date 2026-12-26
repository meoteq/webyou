import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { gzipSync, deflateRawSync } from 'node:zlib'
import { afterEach, describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, type Settings, type UpdaterState } from '../../src/shared/types'
import {
  compareVersions,
  detectInstallKind,
  isNewerVersion,
  normalizeVersion,
  parseSha256Digest,
  selectReleaseAsset,
  unwrapPayloadRoot
} from '../../src/shared/updater'
import { extractArchive } from '../../src/main/updater/archive'
import { createUpdater, type UpdaterOptions } from '../../src/main/updater/index'
import { createInstallPlan, type PreparedUpdate } from '../../src/main/updater/install'

const tempDirs: string[] = []

async function tempDir(prefix: string): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })))
})

describe('updater version and asset helpers', () => {
  it('normalizes release tags and compares semantic versions numerically', () => {
    expect(normalizeVersion('v1.2.2')).toBe('1.2.2')
    expect(normalizeVersion(' 2.0.1-beta.1 ')).toBe('2.0.1')
    expect(normalizeVersion('latest')).toBeNull()
    expect(compareVersions('1.10.0', '1.9.0')).toBe(1)
    expect(compareVersions('1.2.2', '1.2.2')).toBe(0)
    expect(compareVersions('0.9.9', '1.0.0')).toBe(-1)
    expect(isNewerVersion('1.2.3', '1.2.2')).toBe(true)
    expect(isNewerVersion('1.2.2', '1.2.2')).toBe(false)
    expect(isNewerVersion('1.2.1', '1.2.2')).toBe(false)
  })

  it('detects supported install kinds and AppImage builds', () => {
    expect(
      detectInstallKind({ platform: 'win32', arch: 'x64', execPath: 'C:\\WebYou\\WebYou.exe' })
    ).toBe('win-zip')
    expect(
      detectInstallKind({ platform: 'linux', arch: 'x64', execPath: '/opt/WebYou/webyou' })
    ).toBe('linux-tar')
    expect(
      detectInstallKind({
        platform: 'linux',
        arch: 'x64',
        execPath: '/tmp/.mount_WebYou/webyou',
        appImage: '/home/me/WebYou.AppImage'
      })
    ).toBe('linux-appimage')
    expect(
      detectInstallKind({ platform: 'darwin', arch: 'arm64', execPath: '/Applications/WebYou' })
    ).toBe('unsupported')
    expect(
      detectInstallKind({ platform: 'linux', arch: 'arm64', execPath: '/opt/WebYou/webyou' })
    ).toBe('unsupported')
  })

  it('selects platform assets for both linux-x64 and linux-x86_64 names', () => {
    const assets = [
      {
        name: 'WebYou-1.3.0-win-x64.zip',
        browser_download_url: 'https://github.com/meoteq/webyou/releases/download/v1.3.0/WebYou-1.3.0-win-x64.zip'
      },
      {
        name: 'WebYou-1.3.0-linux-x64.tar.gz',
        browser_download_url: 'https://github.com/meoteq/webyou/releases/download/v1.3.0/WebYou-1.3.0-linux-x64.tar.gz'
      },
      {
        name: 'WebYou-1.3.0-linux-x86_64.AppImage',
        browser_download_url: 'https://github.com/meoteq/webyou/releases/download/v1.3.0/WebYou-1.3.0-linux-x86_64.AppImage'
      }
    ]
    expect(selectReleaseAsset(assets, { version: '1.3.0', kind: 'win-zip' })?.name).toBe(
      'WebYou-1.3.0-win-x64.zip'
    )
    expect(selectReleaseAsset(assets, { version: '1.3.0', kind: 'linux-tar' })?.name).toBe(
      'WebYou-1.3.0-linux-x64.tar.gz'
    )
    expect(selectReleaseAsset(assets, { version: '1.3.0', kind: 'linux-appimage' })?.name).toBe(
      'WebYou-1.3.0-linux-x86_64.AppImage'
    )
    expect(selectReleaseAsset(assets, { version: '1.3.0', kind: 'unsupported' })).toBeNull()
    expect(
      selectReleaseAsset(
        [{ name: 'WebYou-1.3.0-win-x64.zip', browser_download_url: '' }],
        { version: '1.3.0', kind: 'win-zip' }
      )
    ).toBeNull()
  })

  it('prefers the asset whose embedded version matches the release', () => {
    const assets = [
      {
        name: 'WebYou-1.2.9-win-x64.zip',
        browser_download_url: 'https://github.com/meoteq/webyou/releases/download/v1.3.0/old.zip'
      },
      {
        name: 'WebYou-1.3.0-win-x64.zip',
        browser_download_url: 'https://github.com/meoteq/webyou/releases/download/v1.3.0/new.zip'
      }
    ]
    expect(selectReleaseAsset(assets, { version: 'v1.3.0', kind: 'win-zip' })?.name).toBe(
      'WebYou-1.3.0-win-x64.zip'
    )
    expect(
      selectReleaseAsset(assets.slice(0, 1), { version: 'v1.3.0', kind: 'win-zip' })
    ).toBeNull()
  })

  it('parses GitHub SHA-256 digests', () => {
    const digest = 'a'.repeat(64)
    expect(parseSha256Digest(`sha256:${digest}`)).toBe(digest)
    expect(parseSha256Digest(`SHA256:${digest.toUpperCase()}`)).toBe(digest)
    expect(parseSha256Digest(`sha512:${digest}`)).toBeNull()
    expect(parseSha256Digest(`sha256:${digest.slice(1)}`)).toBeNull()
    expect(parseSha256Digest(null)).toBeNull()
  })

  it('unwraps a single archive root folder only', () => {
    expect(unwrapPayloadRoot(['WebYou-1.3.0-linux-x64'], false)).toBe(
      'WebYou-1.3.0-linux-x64'
    )
    expect(unwrapPayloadRoot(['WebYou.exe', 'resources'], true)).toBeNull()
    expect(unwrapPayloadRoot(['a', 'b'], false)).toBeNull()
  })
})

function tarHeader(name: string, size: number, mode: number, type: string): Buffer {
  const header = Buffer.alloc(512)
  header.write(name, 0, 100, 'utf8')
  header.write(`${mode.toString(8).padStart(7, '0')}\0`, 100, 8, 'ascii')
  header.write('0000000\0', 108, 8, 'ascii')
  header.write('0000000\0', 116, 8, 'ascii')
  header.write(`${size.toString(8).padStart(11, '0')}\0`, 124, 12, 'ascii')
  header.write(`${Math.floor(Date.now() / 1000).toString(8).padStart(11, '0')}\0`, 136, 12, 'ascii')
  header.fill(0x20, 148, 156)
  header[156] = type.charCodeAt(0)
  header.write('ustar\0', 257, 6, 'ascii')
  header.write('00', 263, 2, 'ascii')
  let sum = 0
  for (const byte of header) sum += byte
  header.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 8, 'ascii')
  return header
}

function buildTarGz(entries: Array<{ name: string; content?: string; mode?: number; type?: string }>): Buffer {
  const parts: Buffer[] = []
  for (const entry of entries) {
    const content = Buffer.from(entry.content ?? '', 'utf8')
    const type = entry.type ?? '0'
    parts.push(tarHeader(entry.name, type === '5' ? 0 : content.length, entry.mode ?? 0o644, type))
    if (content.length > 0) {
      parts.push(content)
      const padding = (512 - (content.length % 512)) % 512
      if (padding) parts.push(Buffer.alloc(padding))
    }
  }
  parts.push(Buffer.alloc(1024))
  return gzipSync(Buffer.concat(parts))
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let index = 0; index < 256; index += 1) {
    let value = index
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
    }
    table[index] = value >>> 0
  }
  return table
})()

function crc32(data: Buffer): number {
  let crc = 0xffffffff
  for (const byte of data) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

function buildZip(
  entries: Array<{ name: string; content?: string; mode?: number; deflate?: boolean; corruptCrc?: boolean }>
): Buffer {
  const locals: Buffer[] = []
  const centrals: Buffer[] = []
  let offset = 0
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8')
    const data = Buffer.from(entry.content ?? '', 'utf8')
    const method = entry.deflate ? 8 : 0
    const payload = entry.deflate ? deflateRawSync(data) : data
    const crc = entry.corruptCrc ? (crc32(data) ^ 0xffffffff) >>> 0 : crc32(data)
    const mode = entry.mode ?? (entry.name.endsWith('/') ? 0o40755 : 0o100644)

    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0x800, 6)
    local.writeUInt16LE(method, 8)
    local.writeUInt16LE(0, 10)
    local.writeUInt16LE(0, 12)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(payload.length, 18)
    local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(name.length, 26)
    local.writeUInt16LE(0, 28)
    locals.push(local, name, payload)

    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(0x031e, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(0x800, 8)
    central.writeUInt16LE(method, 10)
    central.writeUInt16LE(0, 12)
    central.writeUInt16LE(0, 14)
    central.writeUInt32LE(crc, 16)
    central.writeUInt32LE(payload.length, 20)
    central.writeUInt32LE(data.length, 24)
    central.writeUInt16LE(name.length, 28)
    central.writeUInt16LE(0, 30)
    central.writeUInt16LE(0, 32)
    central.writeUInt16LE(0, 34)
    central.writeUInt16LE(0, 36)
    central.writeUInt32LE((mode << 16) >>> 0, 38)
    central.writeUInt32LE(offset, 42)
    centrals.push(central, name)
    offset += 30 + name.length + payload.length
  }
  const centralBuffer = Buffer.concat(centrals)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(0, 4)
  eocd.writeUInt16LE(0, 6)
  eocd.writeUInt16LE(entries.length, 8)
  eocd.writeUInt16LE(entries.length, 10)
  eocd.writeUInt32LE(centralBuffer.length, 12)
  eocd.writeUInt32LE(offset, 16)
  eocd.writeUInt16LE(0, 20)
  return Buffer.concat([...locals, centralBuffer, eocd])
}

describe('updater archive extraction', () => {
  it('extracts a Linux tar.gz payload, preserving executable bits', async () => {
    const dir = await tempDir('webyou-archive-tar-')
    const archive = path.join(dir, 'update.tar.gz')
    const destination = path.join(dir, 'out')
    await fs.writeFile(
      archive,
      buildTarGz([
        { name: 'WebYou-1.3.0-linux-x64/', type: '5', mode: 0o755 },
        {
          name: 'WebYou-1.3.0-linux-x64/webyou',
          content: '#!/bin/sh\necho new\n',
          mode: 0o755
        },
        {
          name: 'WebYou-1.3.0-linux-x64/resources/readme.txt',
          content: 'hello'
        }
      ])
    )
    await extractArchive(archive, destination, 'linux-tar')
    const executable = path.join(destination, 'WebYou-1.3.0-linux-x64', 'webyou')
    expect(await fs.readFile(executable, 'utf8')).toContain('echo new')
    if (process.platform !== 'win32') {
      expect((await fs.stat(executable)).mode & 0o111).toBeTruthy()
    }
    expect(
      await fs.readFile(
        path.join(destination, 'WebYou-1.3.0-linux-x64', 'resources', 'readme.txt'),
        'utf8'
      )
    ).toBe('hello')
  })

  it('extracts a Windows ZIP payload with deflated entries', async () => {
    const dir = await tempDir('webyou-archive-zip-')
    const archive = path.join(dir, 'update.zip')
    const destination = path.join(dir, 'out')
    await fs.writeFile(
      archive,
      buildZip([
        { name: 'WebYou.exe', content: 'binary-exe', deflate: true },
        { name: 'resources/', mode: 0o40755 },
        { name: 'resources/app.asar', content: 'asar-data', deflate: true }
      ])
    )
    await extractArchive(archive, destination, 'win-zip')
    expect(await fs.readFile(path.join(destination, 'WebYou.exe'), 'utf8')).toBe('binary-exe')
    expect(await fs.readFile(path.join(destination, 'resources', 'app.asar'), 'utf8')).toBe(
      'asar-data'
    )
  })

  it('rejects traversal entries without writing outside the destination', async () => {
    const dir = await tempDir('webyou-archive-bad-')
    const tarArchive = path.join(dir, 'bad.tar.gz')
    await fs.writeFile(tarArchive, buildTarGz([{ name: '../escape.txt', content: 'no' }]))
    await expect(
      extractArchive(tarArchive, path.join(dir, 'tar-out'), 'linux-tar')
    ).rejects.toThrow()
    await expect(fs.access(path.join(dir, 'escape.txt'))).rejects.toThrow()

    const zipArchive = path.join(dir, 'bad.zip')
    await fs.writeFile(zipArchive, buildZip([{ name: '../escape.txt', content: 'no' }]))
    await expect(
      extractArchive(zipArchive, path.join(dir, 'zip-out'), 'win-zip')
    ).rejects.toThrow()
    await expect(fs.access(path.join(dir, 'escape.txt'))).rejects.toThrow()
  })

  it('rejects ZIP entries whose CRC does not match', async () => {
    const dir = await tempDir('webyou-archive-crc-')
    const archive = path.join(dir, 'bad.zip')
    await fs.writeFile(
      archive,
      buildZip([{ name: 'WebYou.exe', content: 'payload', deflate: true, corruptCrc: true }])
    )
    await expect(extractArchive(archive, path.join(dir, 'out'), 'win-zip')).rejects.toThrow()
  })
})

describe('updater install plans', () => {
  const basePrepared = (dir: string, kind: PreparedUpdate['kind']): PreparedUpdate => ({
    version: '1.3.0',
    kind,
    payloadPath: kind === 'linux-appimage' ? path.join(dir, 'new.AppImage') : path.join(dir, 'payload'),
    stagingDir: path.join(dir, 'staging'),
    installDir: kind === 'linux-appimage' ? null : path.join(dir, 'app'),
    executablePath: kind === 'linux-appimage' ? path.join(dir, 'WebYou.AppImage') : path.join(dir, 'app', 'webyou'),
    targetFile: kind === 'linux-appimage' ? path.join(dir, 'WebYou.AppImage') : null,
    requiresElevation: false
  })

  it('writes valid shell installers for Linux archives and AppImages', async () => {
    if (process.platform === 'win32') return
    const dir = await tempDir('webyou-plan-')
    const dataDir = path.join(dir, 'data')
    for (const kind of ['linux-tar', 'linux-appimage'] as const) {
      const plan = await createInstallPlan(basePrepared(dir, kind), dataDir)
      const script = await fs.readFile(plan.scriptPath, 'utf8')
      expect(script).toContain('data')
      expect(script).toContain('relaunch')
      expect(script).toContain(basePrepared(dir, kind).stagingDir)
      const check = spawnSync('/bin/sh', ['-n', plan.scriptPath], { encoding: 'utf8' })
      expect(check.status, check.stderr).toBe(0)
      await fs.rm(path.dirname(plan.scriptPath), { recursive: true, force: true })
    }
  })
})


function sha256(data: Buffer): string {
  return crypto.createHash('sha256').update(data).digest('hex')
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function waitFor(
  check: () => boolean | Promise<boolean>,
  timeoutMs = 5000
): Promise<void> {
  const started = Date.now()
  for (;;) {
    if (await check()) return
    if (Date.now() - started > timeoutMs) throw new Error('Timed out waiting for condition')
    await delay(20)
  }
}

function executableName(): string {
  return path.basename(process.execPath)
}

interface ArchiveFixture {
  name: string
  buffer: Buffer
  kind: 'win-zip' | 'linux-tar'
}

function buildReleaseArchive(version: string): ArchiveFixture | null {
  const kind = detectInstallKind({
    platform: process.platform,
    arch: process.arch,
    execPath: process.execPath
  })
  if (kind === 'win-zip') {
    const name = `WebYou-${version}-win-x64.zip`
    return {
      name,
      kind,
      buffer: buildZip([
        {
          name: executableName(),
          content: '#!/bin/sh\nexit 0\n',
          mode: 0o100755
        },
        { name: 'resources/', mode: 0o40755 },
        { name: 'resources/new.txt', content: 'new-file', deflate: true }
      ])
    }
  }
  if (kind === 'linux-tar') {
    const name = `WebYou-${version}-linux-x64.tar.gz`
    const root = `WebYou-${version}-linux-x64`
    return {
      name,
      kind,
      buffer: buildTarGz([
        { name: `${root}/`, type: '5', mode: 0o755 },
        {
          name: `${root}/${executableName()}`,
          content: '#!/bin/sh\nexit 0\n',
          mode: 0o755
        },
        { name: `${root}/resources/new.txt`, content: 'new-file' }
      ])
    }
  }
  return null
}

interface FeedServer {
  baseUrl: string
  latestUrl: string
  requests: string[]
  setHandler: (
    handler: (request: IncomingMessage, response: ServerResponse) => void | Promise<void>
  ) => void
  close: () => Promise<void>
}

async function startFeedServer(): Promise<FeedServer> {
  const requests: string[] = []
  let handler: (request: IncomingMessage, response: ServerResponse) => void | Promise<void> = (
    _request,
    response
  ) => {
    response.statusCode = 404
    response.end('not found')
  }
  const server = createServer((request, response) => {
    requests.push(request.url ?? '')
    void Promise.resolve(handler(request, response)).catch(() => {
      if (!response.headersSent) response.statusCode = 500
      response.end()
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('server did not start')
  const baseUrl = `http://127.0.0.1:${address.port}`
  return {
    baseUrl,
    latestUrl: `${baseUrl}/latest`,
    requests,
    setHandler: (next) => {
      handler = next
    },
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections()
        server.close(() => resolve())
      })
  }
}

function releaseJson(
  version: string,
  fixture: ArchiveFixture,
  baseUrl: string,
  overrides: { digest?: string | null; size?: number } = {}
): Record<string, unknown> {
  return {
    tag_name: `v${version}`,
    draft: false,
    prerelease: false,
    assets: [
      {
        name: fixture.name,
        browser_download_url: `${baseUrl}/download/${fixture.name}`,
        size: overrides.size ?? fixture.buffer.length,
        digest:
          overrides.digest === null
            ? undefined
            : (overrides.digest ?? `sha256:${sha256(fixture.buffer)}`)
      }
    ]
  }
}

function serveRelease(
  server: FeedServer,
  version: string,
  fixture: ArchiveFixture,
  options: { digest?: string | null; corruptAsset?: boolean } = {}
): void {
  server.setHandler((request, response) => {
    if (request.url === '/latest') {
      response.setHeader('content-type', 'application/json')
      response.end(
        JSON.stringify(releaseJson(version, fixture, server.baseUrl, { digest: options.digest }))
      )
      return
    }
    if (request.url === `/download/${fixture.name}`) {
      const body = options.corruptAsset
        ? Buffer.from(fixture.buffer.map((byte, index) => (index === 0 ? byte ^ 0xff : byte)))
        : fixture.buffer
      response.setHeader('content-length', String(body.length))
      response.end(body)
      return
    }
    response.statusCode = 404
    response.end('not found')
  })
}

interface TestUpdater {
  updater: ReturnType<typeof createUpdater>
  states: UpdaterState[]
  store: { settings: Settings }
}

function createTestUpdater(
  dataDir: string,
  server: FeedServer,
  settings: Settings,
  overrides: Partial<UpdaterOptions> = {}
): TestUpdater {
  const store = { settings }
  const states: UpdaterState[] = []
  const updater = createUpdater({
    currentVersion: '1.2.2',
    feedUrl: server.latestUrl,
    allowStartupCheck: true,
    canInstall: false,
    getSettings: async () => store.settings,
    resolveDataDir: async () => dataDir,
    broadcast: (state) => states.push(state),
    prepareRestart: async () => true,
    shutdownServices: async () => undefined,
    quit: () => undefined,
    ...overrides
  })
  return { updater, states, store }
}

describe('updater state machine', () => {
  it('checks at startup without downloading when automatic updates are off', async () => {
    const fixture = buildReleaseArchive('1.3.0')
    if (!fixture) return
    const server = await startFeedServer()
    const dataDir = await tempDir('webyou-updater-check-')
    try {
      serveRelease(server, '1.3.0', fixture)
      const { updater } = createTestUpdater(dataDir, server, {
        ...DEFAULT_SETTINGS,
        autoUpdate: false,
        checkUpdates: true
      })
      await updater.startup()
      expect(updater.getState()).toMatchObject({
        phase: 'available',
        currentVersion: '1.2.2',
        availableVersion: '1.3.0',
        progress: null,
        error: null
      })
      expect(server.requests).toEqual(['/latest'])

      const staged = await updater.install()
      expect(staged).toMatchObject({
        phase: 'ready',
        availableVersion: '1.3.0',
        progress: 100,
        error: null
      })
      expect(server.requests.filter((url) => url === '/latest')).toHaveLength(1)
      expect(server.requests).toContain(`/download/${fixture.name}`)

      const updatesDir = path.join(dataDir, 'updates')
      const entries = await fs.readdir(updatesDir, { withFileTypes: true })
      const staging = entries.find((entry) => entry.isDirectory())
      expect(staging).toBeDefined()
      const extractedFile =
        fixture.kind === 'win-zip'
          ? path.join(updatesDir, staging!.name, 'payload', 'resources', 'new.txt')
          : path.join(
              updatesDir,
              staging!.name,
              'payload',
              'WebYou-1.3.0-linux-x64',
              'resources',
              'new.txt'
            )
      expect(await fs.readFile(extractedFile, 'utf8')).toBe('new-file')

      await updater.syncSettings({ ...DEFAULT_SETTINGS, autoUpdate: false, checkUpdates: false })
      expect(updater.getState()).toMatchObject({ phase: 'idle', availableVersion: null })
      await waitFor(async () => {
        const remaining = await fs.readdir(updatesDir).catch(() => [])
        return !remaining.some((name) => name !== 'install.log')
      })
      expect(server.requests.filter((url) => url.startsWith('/download/'))).toHaveLength(1)
    } finally {
      await server.close()
    }
  })

  it('makes no network requests when both update switches are off', async () => {
    const server = await startFeedServer()
    const dataDir = await tempDir('webyou-updater-off-')
    try {
      const { updater } = createTestUpdater(dataDir, server, {
        ...DEFAULT_SETTINGS,
        autoUpdate: false,
        checkUpdates: false
      })
      await updater.startup()
      expect(await updater.check()).toMatchObject({ phase: 'idle' })
      expect(await updater.install()).toMatchObject({ phase: 'idle' })
      await updater.syncSettings({ ...DEFAULT_SETTINGS, autoUpdate: false, checkUpdates: false })
      await delay(100)
      expect(server.requests).toHaveLength(0)
      expect(updater.getState()).toMatchObject({ phase: 'idle', availableVersion: null })
    } finally {
      await server.close()
    }
  })

  it('downloads automatically when automatic updates are on', async () => {
    const fixture = buildReleaseArchive('1.3.0')
    if (!fixture) return
    const server = await startFeedServer()
    const dataDir = await tempDir('webyou-updater-auto-')
    try {
      serveRelease(server, '1.3.0', fixture)
      const { updater, states } = createTestUpdater(dataDir, server, {
        ...DEFAULT_SETTINGS,
        autoUpdate: true,
        checkUpdates: false
      })
      await updater.startup()
      await waitFor(() => updater.getState().phase === 'ready')
      expect(updater.getState()).toMatchObject({
        phase: 'ready',
        availableVersion: '1.3.0',
        progress: 100
      })
      expect(states.some((state) => state.phase === 'downloading')).toBe(true)
      expect(server.requests).toContain('/latest')
      expect(server.requests).toContain(`/download/${fixture.name}`)
    } finally {
      await server.close()
    }
  })

  it('starts checking when update checking is enabled after both were off', async () => {
    const server = await startFeedServer()
    const dataDir = await tempDir('webyou-updater-enable-')
    try {
      server.setHandler((request, response) => {
        if (request.url === '/latest') {
          response.setHeader('content-type', 'application/json')
          response.end(JSON.stringify({ tag_name: 'v1.2.2', assets: [] }))
          return
        }
        response.statusCode = 404
        response.end()
      })
      const { updater, store } = createTestUpdater(dataDir, server, {
        ...DEFAULT_SETTINGS,
        autoUpdate: false,
        checkUpdates: false
      })
      await updater.startup()
      expect(server.requests).toHaveLength(0)

      store.settings = { ...DEFAULT_SETTINGS, autoUpdate: false, checkUpdates: true }
      await updater.syncSettings(store.settings)
      expect(server.requests).toEqual(['/latest'])
      expect(updater.getState().phase).toBe('up-to-date')
    } finally {
      await server.close()
    }
  })

  it('reports up-to-date after a successful check finds no newer release', async () => {
    const server = await startFeedServer()
    const dataDir = await tempDir('webyou-updater-uptodate-')
    try {
      server.setHandler((request, response) => {
        if (request.url === '/latest') {
          response.setHeader('content-type', 'application/json')
          response.end(JSON.stringify({ tag_name: 'v1.2.2', assets: [] }))
          return
        }
        response.statusCode = 404
        response.end()
      })
      const { updater } = createTestUpdater(dataDir, server, {
        ...DEFAULT_SETTINGS,
        autoUpdate: false,
        checkUpdates: true
      })

      expect(await updater.check()).toMatchObject({
        phase: 'up-to-date',
        availableVersion: null,
        error: null
      })
      expect((await updater.check()).phase).toBe('up-to-date')
      expect(server.requests).toEqual(['/latest', '/latest'])

      await updater.syncSettings({ ...DEFAULT_SETTINGS, autoUpdate: false, checkUpdates: false })
      expect(updater.getState()).toMatchObject({ phase: 'idle', availableVersion: null })
    } finally {
      await server.close()
    }
  })

  it('does not download when automatic updates are disabled during a check', async () => {
    const fixture = buildReleaseArchive('1.3.0')
    if (!fixture) return
    const server = await startFeedServer()
    const dataDir = await tempDir('webyou-updater-disable-download-')
    try {
      let releaseResponse: (() => void) | null = null
      server.setHandler(async (request, response) => {
        if (request.url === '/latest') {
          await new Promise<void>((resolve) => {
            releaseResponse = () => {
              response.setHeader('content-type', 'application/json')
              response.end(JSON.stringify(releaseJson('1.3.0', fixture, server.baseUrl)))
              resolve()
            }
          })
          return
        }
        if (request.url === `/download/${fixture.name}`) {
          response.setHeader('content-length', String(fixture.buffer.length))
          response.end(fixture.buffer)
          return
        }
        response.statusCode = 404
        response.end('not found')
      })
      const { updater, store } = createTestUpdater(dataDir, server, {
        ...DEFAULT_SETTINGS,
        autoUpdate: true,
        checkUpdates: true
      })
      const startup = updater.startup()
      await waitFor(() => server.requests.includes('/latest'))
      store.settings = { ...DEFAULT_SETTINGS, autoUpdate: false, checkUpdates: true }
      await updater.syncSettings(store.settings)
      releaseResponse?.()
      await startup
      await delay(80)
      expect(updater.getState()).toMatchObject({
        phase: 'available',
        availableVersion: '1.3.0',
        progress: null
      })
      expect(server.requests.filter((url) => url.startsWith('/download/'))).toHaveLength(0)
    } finally {
      await server.close()
    }
  })

  it('starts downloading when automatic updates are enabled during a check', async () => {
    const fixture = buildReleaseArchive('1.3.0')
    if (!fixture) return
    const server = await startFeedServer()
    const dataDir = await tempDir('webyou-updater-enable-download-')
    try {
      let releaseResponse: (() => void) | null = null
      server.setHandler(async (request, response) => {
        if (request.url === '/latest') {
          await new Promise<void>((resolve) => {
            releaseResponse = () => {
              response.setHeader('content-type', 'application/json')
              response.end(
                JSON.stringify(releaseJson('1.3.0', fixture, server.baseUrl))
              )
              resolve()
            }
          })
          return
        }
        if (request.url === `/download/${fixture.name}`) {
          response.setHeader('content-length', String(fixture.buffer.length))
          response.end(fixture.buffer)
          return
        }
        response.statusCode = 404
        response.end('not found')
      })
      const { updater, store } = createTestUpdater(dataDir, server, {
        ...DEFAULT_SETTINGS,
        autoUpdate: false,
        checkUpdates: true
      })
      const startup = updater.startup()
      await waitFor(() => server.requests.includes('/latest'))
      store.settings = { ...DEFAULT_SETTINGS, autoUpdate: true, checkUpdates: true }
      await updater.syncSettings(store.settings)
      releaseResponse?.()
      await startup
      await waitFor(() => updater.getState().phase === 'ready')
      expect(updater.getState()).toMatchObject({
        phase: 'ready',
        availableVersion: '1.3.0',
        progress: 100
      })
      expect(server.requests).toContain(`/download/${fixture.name}`)
    } finally {
      await server.close()
    }
  })

  it('cancels an in-flight startup check when both switches are disabled', async () => {
    const server = await startFeedServer()
    const dataDir = await tempDir('webyou-updater-cancel-')
    try {
      let releaseResponse: (() => void) | null = null
      server.setHandler(async (request, response) => {
        if (request.url !== '/latest') {
          response.statusCode = 404
          response.end()
          return
        }
        await new Promise<void>((resolve) => {
          releaseResponse = () => {
            response.setHeader('content-type', 'application/json')
            response.end(JSON.stringify({ tag_name: 'v1.3.0', assets: [] }))
            resolve()
          }
        })
      })
      const { updater } = createTestUpdater(dataDir, server, {
        ...DEFAULT_SETTINGS,
        autoUpdate: false,
        checkUpdates: true
      })
      const startup = updater.startup()
      await waitFor(() => server.requests.length === 1)
      await updater.syncSettings({ ...DEFAULT_SETTINGS, autoUpdate: false, checkUpdates: false })
      expect(updater.getState()).toMatchObject({ phase: 'idle', availableVersion: null })
      releaseResponse?.()
      await startup
      await delay(60)
      expect(updater.getState()).toMatchObject({ phase: 'idle', availableVersion: null })
      expect(server.requests).toEqual(['/latest'])
    } finally {
      await server.close()
    }
  })

  it('rejects a download whose SHA-256 digest does not match and allows retrying', async () => {
    const fixture = buildReleaseArchive('1.3.0')
    if (!fixture) return
    const server = await startFeedServer()
    const dataDir = await tempDir('webyou-updater-integrity-')
    try {
      serveRelease(server, '1.3.0', fixture, { corruptAsset: true })
      const { updater } = createTestUpdater(dataDir, server, {
        ...DEFAULT_SETTINGS,
        autoUpdate: false,
        checkUpdates: true
      })
      await updater.check()
      expect(updater.getState().phase).toBe('available')

      const failed = await updater.install()
      expect(failed).toMatchObject({
        phase: 'error',
        availableVersion: '1.3.0',
        error: 'errors.UPDATE_INTEGRITY'
      })
      const updatesDir = path.join(dataDir, 'updates')
      await waitFor(async () => {
        const entries = await fs.readdir(updatesDir).catch(() => [])
        return !entries.some((name) => name !== 'install.log')
      })

      serveRelease(server, '1.3.0', fixture)
      const retried = await updater.install()
      expect(retried).toMatchObject({
        phase: 'ready',
        availableVersion: '1.3.0',
        error: null
      })
      expect(server.requests.filter((url) => url === '/latest')).toHaveLength(1)
    } finally {
      await server.close()
    }
  })

  it('does not retry a failed check on unrelated settings updates', async () => {
    const server = await startFeedServer()
    const dataDir = await tempDir('webyou-updater-error-settings-')
    try {
      server.setHandler((_request, response) => {
        response.statusCode = 503
        response.end('unavailable')
      })
      const { updater } = createTestUpdater(dataDir, server, {
        ...DEFAULT_SETTINGS,
        autoUpdate: true,
        checkUpdates: true
      })
      await updater.startup()
      expect(updater.getState()).toMatchObject({
        phase: 'error',
        error: 'errors.UPDATE_NETWORK'
      })
      expect(server.requests).toEqual(['/latest'])

      await updater.syncSettings({ ...DEFAULT_SETTINGS, autoUpdate: true, checkUpdates: true, fontSize: 18 })
      expect(server.requests).toEqual(['/latest'])
    } finally {
      await server.close()
    }
  })

  it('maps network and missing-digest failures to user-facing error codes', async () => {
    const fixture = buildReleaseArchive('1.3.0')
    if (!fixture) return
    const server = await startFeedServer()
    const dataDir = await tempDir('webyou-updater-errors-')
    try {
      server.setHandler((_request, response) => {
        response.statusCode = 503
        response.end('unavailable')
      })
      const network = createTestUpdater(dataDir, server, {
        ...DEFAULT_SETTINGS,
        autoUpdate: false,
        checkUpdates: true
      })
      await network.updater.startup()
      expect(network.updater.getState()).toMatchObject({
        phase: 'error',
        error: 'errors.UPDATE_NETWORK',
        availableVersion: null
      })

      serveRelease(server, '1.3.0', fixture, { digest: null })
      const unsigned = createTestUpdater(dataDir, server, {
        ...DEFAULT_SETTINGS,
        autoUpdate: false,
        checkUpdates: true
      })
      await unsigned.updater.check()
      expect(unsigned.updater.getState()).toMatchObject({
        phase: 'error',
        error: 'errors.UPDATE_INTEGRITY',
        availableVersion: null
      })
    } finally {
      await server.close()
    }
  })
})

describe('updater install script execution', () => {
  async function writeScript(file: string, content: string): Promise<void> {
    await fs.mkdir(path.dirname(file), { recursive: true })
    await fs.writeFile(file, content, { mode: 0o755 })
    await fs.chmod(file, 0o755)
  }

  it('replaces archive files in place, keeps data, and relaunches', async () => {
    if (process.platform !== 'linux') return
    const dir = await tempDir('webyou-install-run-')
    const installDir = path.join(dir, 'Program Files', 'WebYou')
    const payload = path.join(dir, 'staging file', 'payload')
    const staging = path.join(dir, 'staging file')
    const dataDir = path.join(dir, 'data dir')
    const relaunched = path.join(dir, 'relaunched-new.txt')
    const oldExe = path.join(installDir, 'webyou')
    await writeScript(oldExe, '#!/bin/sh\necho old > "$(dirname "$0")/relaunched-old.txt"\n')
    await writeScript(
      path.join(payload, 'webyou'),
      `#!/bin/sh\necho new > '${relaunched}'\n`
    )
    await fs.writeFile(path.join(installDir, 'resources-old.txt'), 'old')
    await fs.mkdir(path.join(installDir, 'data'), { recursive: true })
    await fs.writeFile(path.join(installDir, 'data', 'settings.json'), '{"keep":true}')
    await fs.writeFile(path.join(payload, 'resources-new.txt'), 'new')
    await fs.mkdir(path.join(payload, 'data'), { recursive: true })
    await fs.writeFile(path.join(payload, 'data', 'settings.json'), '{"overwrite":true}')

    const prepared: PreparedUpdate = {
      version: '1.3.0',
      kind: 'linux-tar',
      payloadPath: payload,
      stagingDir: staging,
      installDir,
      executablePath: oldExe,
      targetFile: null,
      requiresElevation: false
    }
    const plan = await createInstallPlan(prepared, dataDir, { pid: 999999 })
    const result = spawnSync('/bin/sh', [plan.scriptPath], { encoding: 'utf8', timeout: 15_000 })
    expect(result.status, result.stderr).toBe(0)
    await waitFor(async () => {
      try {
        return (await fs.readFile(relaunched, 'utf8')).trim() === 'new'
      } catch {
        return false
      }
    })
    expect(await fs.readFile(path.join(installDir, 'resources-new.txt'), 'utf8')).toBe('new')
    await expect(fs.access(path.join(installDir, 'resources-old.txt'))).rejects.toThrow()
    expect(await fs.readFile(path.join(installDir, 'data', 'settings.json'), 'utf8')).toBe(
      '{"keep":true}'
    )
    const entries = await fs.readdir(installDir)
    expect(entries.some((name) => name.startsWith('.webyou-backup-'))).toBe(false)
    await expect(fs.access(staging)).rejects.toThrow()
    expect(await fs.readFile(plan.logPath, 'utf8')).toContain('update installed')
  })

  it('rolls back archive files and relaunches the old executable when copying fails', async () => {
    if (process.platform !== 'linux') return
    const dir = await tempDir('webyou-install-rollback-')
    const installDir = path.join(dir, 'app')
    const payload = path.join(dir, 'payload')
    const staging = path.join(dir, 'staging')
    const dataDir = path.join(dir, 'data')
    const relaunchedOld = path.join(dir, 'relaunched-old.txt')
    const oldExe = path.join(installDir, 'webyou')
    await writeScript(
      oldExe,
      `#!/bin/sh\necho old > '${relaunchedOld}'\n`
    )
    await fs.writeFile(path.join(installDir, 'resources-old.txt'), 'old')
    await fs.mkdir(path.join(installDir, 'data'), { recursive: true })
    await fs.writeFile(path.join(installDir, 'data', 'settings.json'), '{"keep":true}')
    await fs.mkdir(payload, { recursive: true })
    await fs.writeFile(path.join(payload, 'resources-new.txt'), 'new')

    const prepared: PreparedUpdate = {
      version: '1.3.0',
      kind: 'linux-tar',
      payloadPath: payload,
      stagingDir: staging,
      installDir,
      executablePath: oldExe,
      targetFile: null,
      requiresElevation: false
    }
    const plan = await createInstallPlan(prepared, dataDir, { pid: 999999 })
    const result = spawnSync('/bin/sh', [plan.scriptPath], { encoding: 'utf8', timeout: 15_000 })
    expect(result.status).toBe(1)
    await waitFor(async () => {
      try {
        return (await fs.readFile(relaunchedOld, 'utf8')).trim() === 'old'
      } catch {
        return false
      }
    })
    expect(await fs.readFile(oldExe, 'utf8')).toContain('echo old')
    expect(await fs.readFile(path.join(installDir, 'resources-old.txt'), 'utf8')).toBe('old')
    await expect(fs.access(path.join(installDir, 'resources-new.txt'))).rejects.toThrow()
    expect(await fs.readFile(path.join(installDir, 'data', 'settings.json'), 'utf8')).toBe(
      '{"keep":true}'
    )
    const entries = await fs.readdir(installDir)
    expect(entries.some((name) => name.startsWith('.webyou-backup-'))).toBe(false)
    expect(await fs.readFile(plan.logPath, 'utf8')).toContain('update failed')
  })

  it('replaces an AppImage atomically and relaunches it', async () => {
    if (process.platform !== 'linux') return
    const dir = await tempDir('webyou-appimage-install-')
    const target = path.join(dir, 'Apps', 'WebYou App.AppImage')
    const staging = path.join(dir, 'staging')
    const payload = path.join(staging, 'WebYou.AppImage')
    const dataDir = path.join(dir, 'data')
    const relaunched = path.join(dir, 'relaunched.txt')
    await writeScript(target, '#!/bin/sh\necho old\n')
    await writeScript(payload, `#!/bin/sh\necho new > '${relaunched}'\n`)

    const prepared: PreparedUpdate = {
      version: '1.3.0',
      kind: 'linux-appimage',
      payloadPath: payload,
      stagingDir: staging,
      installDir: null,
      executablePath: target,
      targetFile: target,
      requiresElevation: false
    }
    const plan = await createInstallPlan(prepared, dataDir, { pid: 999999 })
    const result = spawnSync('/bin/sh', [plan.scriptPath], { encoding: 'utf8', timeout: 15_000 })
    expect(result.status, result.stderr).toBe(0)
    await waitFor(async () => {
      try {
        return (await fs.readFile(relaunched, 'utf8')).trim() === 'new'
      } catch {
        return false
      }
    })
    const stat = await fs.stat(target)
    expect(stat.mode & 0o111).toBeTruthy()
    expect(await fs.readFile(target, 'utf8')).toContain(relaunched)
    await expect(fs.access(staging)).rejects.toThrow()
    const entries = await fs.readdir(path.dirname(target))
    expect(entries.some((name) => name.includes('.webyou-'))).toBe(false)
  })
})

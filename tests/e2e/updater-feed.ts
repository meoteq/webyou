import crypto from 'node:crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { deflateRawSync, gzipSync } from 'node:zlib'

type FeedMode = 'release' | 'no-update' | 'error'

export interface ReleaseFeed {
  baseUrl: string
  latestUrl: string
  requests: string[]
  assetName: string
  mode: FeedMode
  close: () => Promise<void>
}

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

function buildTarGz(
  entries: Array<{ name: string; content?: string; mode?: number; type?: string }>
): Buffer {
  const parts: Buffer[] = []
  for (const entry of entries) {
    const content = Buffer.from(entry.content ?? '', 'utf8')
    const type = entry.type ?? '0'
    parts.push(
      tarHeader(entry.name, type === '5' ? 0 : content.length, entry.mode ?? 0o644, type)
    )
    if (type !== '5' && content.length > 0) {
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

function buildZip(entries: Array<{ name: string; content?: string; mode?: number }>): Buffer {
  const locals: Buffer[] = []
  const centrals: Buffer[] = []
  let offset = 0
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8')
    const data = Buffer.from(entry.content ?? '', 'utf8')
    const isDirectory = entry.name.endsWith('/')
    const payload = isDirectory ? Buffer.alloc(0) : deflateRawSync(data)
    const crc = crc32(data)
    const method = isDirectory ? 0 : 8
    const mode = entry.mode ?? (isDirectory ? 0o40755 : 0o100644)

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

function buildAsset(version: string, executableName: string): { name: string; buffer: Buffer } {
  const isWindows = process.platform === 'win32'
  if (isWindows) {
    const name = `WebYou-${version}-win-x64.zip`
    return {
      name,
      buffer: buildZip([
        {
          name: executableName,
          content: 'fixture',
          mode: 0o100755
        },
        { name: 'resources/', mode: 0o40755 },
        { name: 'resources/update-fixture.txt', content: 'fixture' },
        { name: 'resources/app.asar', content: 'fixture-asar' }
      ])
    }
  }
  const name = `WebYou-${version}-linux-x64.tar.gz`
  const root = `WebYou-${version}-linux-x64`
  return {
    name,
    buffer: buildTarGz([
      { name: `${root}/`, type: '5', mode: 0o755 },
      {
        name: `${root}/${executableName}`,
        content: '#!/bin/sh\nexit 0\n',
        mode: 0o755
      },
      { name: `${root}/resources/update-fixture.txt`, content: 'fixture' },
      { name: `${root}/resources/app.asar`, content: 'fixture-asar' }
    ])
  }
}

/**
 * Minimal GitHub Releases feed for updater end-to-end tests. It serves a
 * newer release with a small archive matching the running platform and
 * records every request so tests can assert that disabled checks stay quiet.
 */
export async function startReleaseFeed(options: {
  version: string
  executableName: string
  mode?: FeedMode
}): Promise<ReleaseFeed> {
  const initialMode = options.mode ?? 'release'
  const asset = buildAsset(options.version, options.executableName)
  const digest = crypto.createHash('sha256').update(asset.buffer).digest('hex')
  const requests: string[] = []
  const state: { mode: FeedMode } = { mode: initialMode }
  let baseUrl = ''

  const handle = (request: IncomingMessage, response: ServerResponse): void => {
    if (request.url === '/latest') {
      if (state.mode === 'error') {
        response.statusCode = 503
        response.end('unavailable')
        return
      }
      response.setHeader('content-type', 'application/json')
      if (state.mode === 'no-update') {
        response.end(
          JSON.stringify({
            tag_name: 'v1.2.2',
            draft: false,
            prerelease: false,
            assets: []
          })
        )
        return
      }
      response.end(
        JSON.stringify({
          tag_name: `v${options.version}`,
          draft: false,
          prerelease: false,
          assets: [
            {
              name: asset.name,
              browser_download_url: `${baseUrl}/download/${asset.name}`,
              size: asset.buffer.length,
              digest: `sha256:${digest}`
            }
          ]
        })
      )
      return
    }
    if (request.url === `/download/${asset.name}` && state.mode === 'release') {
      response.setHeader('content-length', String(asset.buffer.length))
      response.end(asset.buffer)
      return
    }
    response.statusCode = 404
    response.end('not found')
  }

  const server = createServer((request, response) => {
    requests.push(request.url ?? '')
    handle(request, response)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('test release feed did not start')
  baseUrl = `http://127.0.0.1:${address.port}`

  const feed: ReleaseFeed = {
    baseUrl,
    latestUrl: `${baseUrl}/latest`,
    requests,
    assetName: asset.name,
    get mode() {
      return state.mode
    },
    set mode(mode: FeedMode) {
      state.mode = mode
    },
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections()
        server.close(() => resolve())
      })
  }
  return feed
}

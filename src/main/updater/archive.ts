import { createReadStream, createWriteStream } from 'node:fs'
import fs from 'node:fs/promises'
import path from 'node:path'
import { PassThrough, Transform, type Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { createGunzip, createInflateRaw } from 'node:zlib'

/** Rejects paths that could escape the destination or target a Windows drive. */
function safeEntryPath(raw: string): string | null {
  if (!raw || raw.includes('\0')) throw new Error('UNSAFE_ARCHIVE_ENTRY')
  const normalized = raw.replace(/\\/g, '/')
  if (normalized.startsWith('/') || /^[A-Za-z]:/.test(normalized)) {
    throw new Error('UNSAFE_ARCHIVE_ENTRY')
  }
  const parts = normalized.split('/').filter((part) => part.length > 0 && part !== '.')
  if (parts.length === 0) return null
  if (parts.some((part) => part === '..')) throw new Error('UNSAFE_ARCHIVE_ENTRY')
  return path.join(...parts)
}

async function writeEmptyFile(target: string, mode: number): Promise<void> {
  await fs.mkdir(path.dirname(target), { recursive: true })
  const handle = await fs.open(target, 'w', mode)
  await handle.close()
  await fs.chmod(target, mode).catch(() => undefined)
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

function updateCrc(crc: number, chunk: Buffer): number {
  let value = crc
  for (const byte of chunk) {
    value = CRC_TABLE[(value ^ byte) & 0xff] ^ (value >>> 8)
  }
  return value >>> 0
}

class TarReader {
  private readonly iterator: AsyncIterator<Buffer>
  private buffer: Buffer = Buffer.alloc(0)

  constructor(stream: AsyncIterable<Buffer>) {
    this.iterator = stream[Symbol.asyncIterator]()
  }

  private async pull(): Promise<boolean> {
    const next = await this.iterator.next()
    if (next.done) return false
    const chunk = next.value as Buffer
    if (chunk.length > 0) {
      this.buffer = this.buffer.length === 0 ? chunk : Buffer.concat([this.buffer, chunk])
    }
    return true
  }

  private async ensure(length: number): Promise<void> {
    while (this.buffer.length < length) {
      if (!(await this.pull())) throw new Error('TRUNCATED_ARCHIVE')
    }
  }

  async readExact(length: number): Promise<Buffer> {
    await this.ensure(length)
    const result = Buffer.from(this.buffer.subarray(0, length))
    this.buffer = this.buffer.subarray(length)
    return result
  }

  async pump(length: number, onChunk: (chunk: Buffer) => Promise<void>): Promise<void> {
    let remaining = length
    while (remaining > 0) {
      if (this.buffer.length === 0) {
        if (!(await this.pull())) throw new Error('TRUNCATED_ARCHIVE')
      }
      const take = Math.min(remaining, this.buffer.length)
      const chunk = this.buffer.subarray(0, take)
      this.buffer = this.buffer.subarray(take)
      await onChunk(chunk)
      remaining -= take
    }
  }

  async skip(length: number): Promise<void> {
    await this.pump(length, async () => undefined)
  }
}

function tarString(header: Buffer, start: number, length: number): string {
  const slice = header.subarray(start, start + length)
  const end = slice.indexOf(0)
  return slice.subarray(0, end === -1 ? length : end).toString('utf8')
}

function tarNumber(header: Buffer, start: number, length: number): number {
  const slice = header.subarray(start, start + length)
  if ((slice[0] ?? 0) & 0x80) {
    // GNU base-256 size for very large entries.
    let value = 0
    for (let index = 1; index < slice.length; index += 1) {
      value = value * 256 + (slice[index] ?? 0)
    }
    return value
  }
  const text = slice.toString('ascii').replace(/\0.*$/, '').trim()
  if (!text) return 0
  const parsed = Number.parseInt(text, 8)
  return Number.isFinite(parsed) ? parsed : 0
}

function verifyTarChecksum(header: Buffer): void {
  const expected = tarNumber(header, 148, 8)
  let sum = 0
  for (let index = 0; index < 512; index += 1) {
    sum += index >= 148 && index < 156 ? 32 : (header[index] ?? 0)
  }
  if (sum !== expected) throw new Error('UNSAFE_ARCHIVE_ENTRY')
}

function parsePax(content: Buffer): Record<string, string> {
  const result: Record<string, string> = {}
  const text = content.toString('utf8')
  for (const line of text.split('\n')) {
    const space = line.indexOf(' ')
    if (space <= 0) continue
    const rest = line.slice(space + 1)
    const equals = rest.indexOf('=')
    if (equals <= 0) continue
    result[rest.slice(0, equals)] = rest.slice(equals + 1)
  }
  return result
}

async function extractTarGz(archivePath: string, destination: string): Promise<void> {
  await fs.mkdir(destination, { recursive: true })
  const output = new PassThrough()
  const completion = pipeline(createReadStream(archivePath), createGunzip(), output).catch(
    () => undefined
  )
  const reader = new TarReader(output)
  let pendingName: string | null = null
  let pax: Record<string, string> = {}

  try {
    for (;;) {
      const header = await reader.readExact(512)
      if (header.every((byte) => byte === 0)) break
      verifyTarChecksum(header)

      const type = String.fromCharCode(header[156] ?? 0)
      let name = tarString(header, 0, 100)
      const prefix = tarString(header, 345, 155)
      if (prefix) name = `${prefix}/${name}`
      const headerSize = tarNumber(header, 124, 12)
      const mode = tarNumber(header, 100, 8) & 0o7777
      const size = pax.size !== undefined ? Number.parseInt(pax.size, 10) : headerSize
      if (!Number.isFinite(size) || size < 0) throw new Error('UNSAFE_ARCHIVE_ENTRY')
      if (pax.path) name = pax.path
      if (pendingName !== null) {
        name = pendingName
        pendingName = null
      }

      if (type === 'L' || type === 'K' || type === 'x' || type === 'g') {
        const content = size > 0 ? await reader.readExact(size) : Buffer.alloc(0)
        const padding = (512 - (size % 512)) % 512
        if (padding) await reader.skip(padding)
        if (type === 'L') {
          pendingName = content.toString('utf8').replace(/\0+$/, '')
        } else if (type === 'x') {
          pax = parsePax(content)
        } else if (type === 'g') {
          pax = {}
        }
        continue
      }

      const relative = safeEntryPath(name)
      if (relative === null) {
        if (size > 0) await reader.skip(size + ((512 - (size % 512)) % 512))
        pax = {}
        continue
      }
      const target = path.join(destination, relative)
      const normalizedRoot = path.resolve(destination)
      if (!path.resolve(target).startsWith(`${normalizedRoot}${path.sep}`)) {
        throw new Error('UNSAFE_ARCHIVE_ENTRY')
      }

      if (type === '5') {
        await fs.mkdir(target, { recursive: true })
        if (size > 0) await reader.skip(size + ((512 - (size % 512)) % 512))
        pax = {}
        continue
      }
      if (type === '1' || type === '2') {
        throw new Error('UNSAFE_ARCHIVE_ENTRY')
      }
      if (type !== '0' && type !== '\0' && type !== '7') {
        if (size > 0) await reader.skip(size + ((512 - (size % 512)) % 512))
        pax = {}
        continue
      }

      await fs.mkdir(path.dirname(target), { recursive: true })
      const out = createWriteStream(target, { mode: mode || 0o644 })
      try {
        await reader.pump(size, async (chunk) => {
          if (!out.write(chunk)) {
            await new Promise<void>((resolve, reject) => {
              out.once('drain', resolve)
              out.once('error', reject)
            })
          }
        })
        await new Promise<void>((resolve, reject) => {
          out.once('error', reject)
          out.end(() => resolve())
        })
      } catch (error) {
        out.destroy()
        throw error
      }
      await fs.chmod(target, mode || 0o644).catch(() => undefined)
      const padding = (512 - (size % 512)) % 512
      if (padding) await reader.skip(padding)
      pax = {}
    }
  } finally {
    output.destroy()
    await completion
  }
}

interface ZipEntry {
  name: string
  flags: number
  method: number
  crc: number
  compressedSize: number
  uncompressedSize: number
  localHeaderOffset: number
  externalAttributes: number
}

async function readZipEntries(
  handle: fs.FileHandle,
  size: number
): Promise<ZipEntry[]> {
  const tailLength = Math.min(size, 65557)
  const tail = Buffer.alloc(tailLength)
  await handle.read(tail, 0, tailLength, size - tailLength)
  let eocd = -1
  for (let index = tail.length - 22; index >= 0; index -= 1) {
    if (tail.readUInt32LE(index) === 0x06054b50) {
      eocd = index
      break
    }
  }
  if (eocd < 0) throw new Error('INVALID_ZIP')
  const totalEntries = tail.readUInt16LE(eocd + 10)
  const centralSize = tail.readUInt32LE(eocd + 12)
  const centralOffset = tail.readUInt32LE(eocd + 16)
  if (totalEntries === 0xffff || centralSize === 0xffffffff || centralOffset === 0xffffffff) {
    throw new Error('UNSUPPORTED_ZIP64')
  }
  if (centralOffset + centralSize > size) throw new Error('INVALID_ZIP')
  const central = Buffer.alloc(centralSize)
  await handle.read(central, 0, centralSize, centralOffset)
  const entries: ZipEntry[] = []
  let offset = 0
  for (let count = 0; count < totalEntries; count += 1) {
    if (offset + 46 > central.length || central.readUInt32LE(offset) !== 0x02014b50) {
      throw new Error('INVALID_ZIP')
    }
    const flags = central.readUInt16LE(offset + 8)
    const method = central.readUInt16LE(offset + 10)
    const crc = central.readUInt32LE(offset + 16)
    const compressedSize = central.readUInt32LE(offset + 20)
    const uncompressedSize = central.readUInt32LE(offset + 24)
    const nameLength = central.readUInt16LE(offset + 28)
    const extraLength = central.readUInt16LE(offset + 30)
    const commentLength = central.readUInt16LE(offset + 32)
    const externalAttributes = central.readUInt32LE(offset + 38)
    const localHeaderOffset = central.readUInt32LE(offset + 42)
    const name = central
      .subarray(offset + 46, offset + 46 + nameLength)
      .toString(flags & 0x800 ? 'utf8' : 'latin1')
    entries.push({
      name,
      flags,
      method,
      crc,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
      externalAttributes
    })
    offset += 46 + nameLength + extraLength + commentLength
  }
  return entries
}

async function readZipDataOffset(handle: fs.FileHandle, entry: ZipEntry): Promise<number> {
  const local = Buffer.alloc(30)
  await handle.read(local, 0, 30, entry.localHeaderOffset)
  if (local.readUInt32LE(0) !== 0x04034b50) throw new Error('INVALID_ZIP')
  const nameLength = local.readUInt16LE(26)
  const extraLength = local.readUInt16LE(28)
  return entry.localHeaderOffset + 30 + nameLength + extraLength
}

async function extractZip(archivePath: string, destination: string): Promise<void> {
  await fs.mkdir(destination, { recursive: true })
  const handle = await fs.open(archivePath, 'r')
  try {
    const stat = await handle.stat()
    const entries = await readZipEntries(handle, stat.size)
    for (const entry of entries) {
      const unixMode = (entry.externalAttributes >>> 16) & 0xffff
      const isDirectory = entry.name.endsWith('/') || (unixMode & 0xf000) === 0x4000
      const isSymlink = (unixMode & 0xf000) === 0xa000
      if (isSymlink) throw new Error('UNSAFE_ARCHIVE_ENTRY')
      const relative = safeEntryPath(entry.name)
      if (relative === null) continue
      const target = path.join(destination, relative)
      const normalizedRoot = path.resolve(destination)
      if (!path.resolve(target).startsWith(`${normalizedRoot}${path.sep}`)) {
        throw new Error('UNSAFE_ARCHIVE_ENTRY')
      }
      const mode = unixMode & 0o777
      if (isDirectory) {
        await fs.mkdir(target, { recursive: true })
        continue
      }
      if (entry.flags & 0x41) throw new Error('ENCRYPTED_ZIP')
      if (entry.method !== 0 && entry.method !== 8) throw new Error('UNSUPPORTED_ZIP_METHOD')
      if (entry.compressedSize === 0) {
        if (entry.uncompressedSize !== 0 || (entry.crc >>> 0) !== 0) {
          throw new Error('ZIP_CRC_MISMATCH')
        }
        await writeEmptyFile(target, mode || 0o644)
        continue
      }
      const dataOffset = await readZipDataOffset(handle, entry)
      await fs.mkdir(path.dirname(target), { recursive: true })
      let crc = 0xffffffff
      let written = 0
      const verifier = new Transform({
        transform(chunk: Buffer, _encoding, callback) {
          crc = updateCrc(crc, chunk)
          written += chunk.length
          callback(null, chunk)
        }
      })
      const source = createReadStream(archivePath, {
        start: dataOffset,
        end: dataOffset + entry.compressedSize - 1,
        highWaterMark: 64 * 1024
      }) as Readable
      const decoder = entry.method === 8 ? createInflateRaw() : new PassThrough()
      await pipeline(source, decoder, verifier, createWriteStream(target, { mode: mode || 0o644 }))
      if (
        written !== entry.uncompressedSize ||
        ((crc ^ 0xffffffff) >>> 0) !== (entry.crc >>> 0)
      ) {
        throw new Error('ZIP_CRC_MISMATCH')
      }
      await fs.chmod(target, mode || 0o644).catch(() => undefined)
    }
  } finally {
    await handle.close().catch(() => undefined)
  }
}

/**
 * Electron patches `fs` so paths ending in `app.asar` are parsed as ASAR
 * archives. Update payloads contain a real `resources/app.asar`, which we are
 * writing to disk, so ASAR handling must be disabled while extracting.
 */
async function withAsarDisabled<T>(task: () => Promise<T>): Promise<T> {
  const previous = process.noAsar
  process.noAsar = true
  try {
    return await task()
  } finally {
    process.noAsar = previous
  }
}

export async function extractArchive(
  archivePath: string,
  destination: string,
  kind: 'win-zip' | 'linux-tar'
): Promise<void> {
  await withAsarDisabled(async () => {
    if (kind === 'win-zip') await extractZip(archivePath, destination)
    else await extractTarGz(archivePath, destination)
  })
}

export { extractTarGz, extractZip }

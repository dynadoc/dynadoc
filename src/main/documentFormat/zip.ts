/**
 * Writes plain ZIP files, and reads their parts by position.
 *
 * yazl cannot take a part that is already compressed. Copying the unchanged
 * parts of the previous file as they are is what makes saving fast.
 *
 * Only common features are used: stored or deflate, UTF-8 names, sizes in the
 * local headers, ZIP64 when a size needs it.
 */
import { createHash } from 'crypto'
import fs from 'fs'
import fsp from 'fs/promises'
import { Readable } from 'stream'
import { promisify } from 'util'
import { crc32, createDeflateRaw, deflateRaw } from 'zlib'
import * as yauzl from 'yauzl'

const deflateRawAsync = promisify(deflateRaw)
const MAX_32 = 0xffffffff
const MAX_16 = 0xffff
/** Above this, the local header keeps room for 64-bit sizes. */
const NEEDS_ZIP64 = 0xf0000000
const COPY_CHUNK = 4 * 1024 * 1024
const READ_CHUNK = 1024 * 1024

type Written = {
  name: string
  method: number
  crc: number
  compressed: number
  size: number
  offset: number
}

function u64(value: number): Buffer {
  const buffer = Buffer.alloc(8)
  buffer.writeBigUInt64LE(BigInt(value))
  return buffer
}

function dosTime(date: Date): { time: number; day: number } {
  const year = Math.min(Math.max(date.getFullYear(), 1980), 2107)
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1),
    day: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate()
  }
}

export class ZipWriter {
  private position = 0
  private readonly entries: Written[] = []
  private readonly names = new Set<string>()
  private readonly stamp = dosTime(new Date())

  private constructor(private readonly file: fsp.FileHandle) {}

  static async create(filePath: string): Promise<ZipWriter> {
    return new ZipWriter(await fsp.open(filePath, 'w'))
  }

  has(name: string): boolean {
    return this.names.has(name)
  }

  private async write(data: Buffer): Promise<void> {
    let done = 0
    while (done < data.length) {
      const at = this.position + done
      const { bytesWritten } = await this.file.write(data, done, data.length - done, at)
      done += bytesWritten
    }
    this.position += data.length
  }

  private header(entry: Written, zip64: boolean): Buffer {
    const name = Buffer.from(entry.name, 'utf8')
    const extra = zip64
      ? Buffer.concat([Buffer.from([1, 0, 16, 0]), u64(entry.size), u64(entry.compressed)])
      : Buffer.alloc(0)
    const header = Buffer.alloc(30)
    header.writeUInt32LE(0x04034b50, 0)
    header.writeUInt16LE(zip64 ? 45 : 20, 4)
    header.writeUInt16LE(0x0800, 6)
    header.writeUInt16LE(entry.method, 8)
    header.writeUInt16LE(this.stamp.time, 10)
    header.writeUInt16LE(this.stamp.day, 12)
    header.writeUInt32LE(entry.crc, 14)
    header.writeUInt32LE(zip64 ? MAX_32 : entry.compressed, 18)
    header.writeUInt32LE(zip64 ? MAX_32 : entry.size, 22)
    header.writeUInt16LE(name.length, 26)
    header.writeUInt16LE(extra.length, 28)
    return Buffer.concat([header, name, extra])
  }

  private start(name: string, method: number): Written {
    if (this.names.has(name)) throw new Error(`The part ${name} is written twice`)
    this.names.add(name)
    return { name, method, crc: 0, compressed: 0, size: 0, offset: this.position }
  }

  async addBuffer(name: string, data: Buffer, compress: boolean): Promise<void> {
    const packed = compress ? await deflateRawAsync(data, { level: 6 }) : data
    const isSmaller = compress && packed.length < data.length
    const body = isSmaller ? packed : data
    const entry = this.start(name, isSmaller ? 8 : 0)
    Object.assign(entry, { crc: crc32(data), compressed: body.length, size: data.length })
    const zip64 = data.length > NEEDS_ZIP64
    await this.write(this.header(entry, zip64))
    await this.write(body)
    this.entries.push(entry)
  }

  /** Streams a file in and returns the size and hash of what was really read. */
  async addFile(
    name: string,
    source: string,
    compress: boolean
  ): Promise<{ size: number; hash: string }> {
    const zip64 = (await fsp.stat(source)).size > NEEDS_ZIP64
    const entry = this.start(name, compress ? 8 : 0)
    await this.write(this.header(entry, zip64))
    const begin = this.position
    const hash = createHash('sha256')
    const count = (chunk: Buffer): void => {
      hash.update(chunk)
      entry.crc = crc32(chunk, entry.crc)
      entry.size += chunk.length
    }
    const input = fs.createReadStream(source, { highWaterMark: 1024 * 1024 })
    if (compress) {
      const deflate = createDeflateRaw({ level: 6 })
      input.on('data', (chunk) => count(chunk as Buffer))
      input.on('error', (error) => deflate.destroy(error))
      input.pipe(deflate)
      for await (const chunk of deflate) await this.write(chunk as Buffer)
    } else {
      for await (const chunk of input) {
        count(chunk as Buffer)
        await this.write(chunk as Buffer)
      }
    }
    entry.compressed = this.position - begin
    if (!zip64 && Math.max(entry.size, entry.compressed) >= MAX_32) {
      throw new Error(`${source} grew too large while it was being saved`)
    }
    const header = this.header(entry, zip64)
    await this.file.write(header, 0, header.length, entry.offset)
    this.entries.push(entry)
    return { size: entry.size, hash: hash.digest('hex') }
  }

  /** Copies a part of another archive without decompressing it. */
  async addFrom(archive: ZipReader, name: string): Promise<void> {
    const source = archive.entry(name)
    const from = await archive.dataOffset(source)
    const entry = this.start(name, source.compressionMethod)
    entry.crc = source.crc32
    entry.compressed = source.compressedSize
    entry.size = source.uncompressedSize
    await this.write(this.header(entry, Math.max(entry.size, entry.compressed) > NEEDS_ZIP64))
    let left = entry.compressed
    const buffer = Buffer.allocUnsafe(Math.min(COPY_CHUNK, Math.max(left, 1)))
    while (left > 0) {
      const at = from + entry.compressed - left
      const read = await archive.read(buffer, Math.min(left, buffer.length), at)
      if (read === 0) throw new Error(`${name} is cut in the previous file`)
      await this.write(buffer.subarray(0, read))
      left -= read
    }
    this.entries.push(entry)
  }

  async finish(): Promise<void> {
    const start = this.position
    const records = this.entries.map((entry) => {
      const wide: Buffer[] = []
      const field = (value: number): number => {
        if (value < MAX_32) return value
        wide.push(u64(value))
        return MAX_32
      }
      // The order of the 64-bit fields is fixed: size, compressed, offset.
      const size = field(entry.size)
      const compressed = field(entry.compressed)
      const offset = field(entry.offset)
      const body = Buffer.concat(wide)
      const extra = body.length ? Buffer.concat([Buffer.from([1, 0, body.length, 0]), body]) : body
      const name = Buffer.from(entry.name, 'utf8')
      const record = Buffer.alloc(46)
      record.writeUInt32LE(0x02014b50, 0)
      record.writeUInt16LE(wide.length ? 45 : 20, 4)
      record.writeUInt16LE(wide.length ? 45 : 20, 6)
      record.writeUInt16LE(0x0800, 8)
      record.writeUInt16LE(entry.method, 10)
      record.writeUInt16LE(this.stamp.time, 12)
      record.writeUInt16LE(this.stamp.day, 14)
      record.writeUInt32LE(entry.crc, 16)
      record.writeUInt32LE(compressed, 20)
      record.writeUInt32LE(size, 24)
      record.writeUInt16LE(name.length, 28)
      record.writeUInt16LE(extra.length, 30)
      record.writeUInt32LE(offset, 42)
      return Buffer.concat([record, name, extra])
    })
    await this.write(Buffer.concat(records))
    const length = this.position - start
    const count = this.entries.length
    if (count >= MAX_16 || length >= MAX_32 || start >= MAX_32) {
      const at = this.position
      const end64 = Buffer.alloc(56)
      end64.writeUInt32LE(0x06064b50, 0)
      end64.writeBigUInt64LE(44n, 4)
      end64.writeUInt16LE(45, 12)
      end64.writeUInt16LE(45, 14)
      u64(count).copy(end64, 24)
      u64(count).copy(end64, 32)
      u64(length).copy(end64, 40)
      u64(start).copy(end64, 48)
      const locator = Buffer.alloc(20)
      locator.writeUInt32LE(0x07064b50, 0)
      u64(at).copy(locator, 8)
      locator.writeUInt32LE(1, 16)
      await this.write(Buffer.concat([end64, locator]))
    }
    const end = Buffer.alloc(22)
    end.writeUInt32LE(0x06054b50, 0)
    end.writeUInt16LE(Math.min(count, MAX_16), 8)
    end.writeUInt16LE(Math.min(count, MAX_16), 10)
    end.writeUInt32LE(Math.min(length, MAX_32), 12)
    end.writeUInt32LE(Math.min(start, MAX_32), 16)
    await this.write(end)
    // On the disk before the rename that replaces the user's document.
    await this.file.sync()
  }

  async close(): Promise<void> {
    await this.file.close()
  }
}

export class ZipReader {
  private constructor(
    private readonly file: fsp.FileHandle,
    readonly bytes: number,
    readonly entries: Map<string, yauzl.Entry>,
    readonly repeatedName: string
  ) {}

  /** Reads the list of parts only. Throws when the file is not a ZIP. */
  static async open(filePath: string, maxEntries: number): Promise<ZipReader> {
    const entries = new Map<string, yauzl.Entry>()
    let repeatedName = ''
    await new Promise<void>((resolve, reject) => {
      yauzl.open(filePath, { lazyEntries: true }, (error, zip) => {
        if (error || !zip) return reject(error || new Error('Unable to open archive'))
        if (zip.entryCount > maxEntries) {
          zip.close()
          return reject(new Error('This document has too many files to be opened safely.'))
        }
        zip.on('entry', (entry: yauzl.Entry) => {
          if (entries.has(entry.fileName)) repeatedName = entry.fileName
          entries.set(entry.fileName, entry)
          zip.readEntry()
        })
        zip.on('end', () => resolve())
        zip.on('error', reject)
        zip.readEntry()
      })
    })
    const file = await fsp.open(filePath, 'r')
    return new ZipReader(file, (await file.stat()).size, entries, repeatedName)
  }

  entry(name: string): yauzl.Entry {
    const entry = this.entries.get(name)
    if (!entry) throw new Error(`The part ${name} is missing`)
    return entry
  }

  async read(buffer: Buffer, length: number, position: number): Promise<number> {
    return (await this.file.read(buffer, 0, length, position)).bytesRead
  }

  async dataOffset(entry: yauzl.Entry): Promise<number> {
    const header = Buffer.alloc(30)
    const at = entry.relativeOffsetOfLocalHeader
    if ((await this.read(header, 30, at)) < 30 || header.readUInt32LE(0) !== 0x04034b50) {
      throw new Error(`The part ${entry.fileName} is damaged`)
    }
    return at + 30 + header.readUInt16LE(26) + header.readUInt16LE(28)
  }

  /** The bytes of a part, as they are in the archive. */
  async rawStream(entry: yauzl.Entry): Promise<Readable> {
    return Readable.from(this.chunks(await this.dataOffset(entry), entry.compressedSize))
  }

  // Not FileHandle.createReadStream: it closes the file for the next part.
  private async *chunks(start: number, length: number): AsyncGenerator<Buffer> {
    let done = 0
    while (done < length) {
      const chunk = Buffer.allocUnsafe(Math.min(READ_CHUNK, length - done))
      const read = await this.read(chunk, chunk.length, start + done)
      if (read === 0) throw new Error('the file is cut')
      done += read
      yield chunk.subarray(0, read)
    }
  }

  async close(): Promise<void> {
    await this.file.close()
  }
}

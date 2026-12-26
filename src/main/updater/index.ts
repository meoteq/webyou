import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import { createWriteStream } from 'node:fs'
import path from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { Settings, UpdaterState } from '@shared/types'
import {
  defaultUpdaterState,
  detectInstallKind,
  isNewerVersion,
  normalizeVersion,
  parseSha256Digest,
  selectReleaseAsset,
  type ReleaseAsset,
  type UpdateInstallKind
} from '@shared/updater'
import { extractArchive } from './archive'
import { createInstallPlan, launchInstallPlan, type PreparedUpdate } from './install'

const GITHUB_RELEASES_URL = 'https://api.github.com/repos/meoteq/webyou/releases/latest'
const CHECK_TIMEOUT_MS = 20_000
const DOWNLOAD_IDLE_TIMEOUT_MS = 60_000

const UPDATE_ERROR_CODES = [
  'UPDATE_NETWORK',
  'UPDATE_DOWNLOAD_FAILED',
  'UPDATE_INTEGRITY',
  'UPDATE_UNSUPPORTED',
  'UPDATE_EXTRACT_FAILED',
  'UPDATE_DISK',
  'UPDATE_ELEVATION_CANCELLED',
  'UPDATE_ELEVATION_UNAVAILABLE',
  'UPDATE_INSTALL_FAILED'
] as const

type UpdateErrorCode = (typeof UPDATE_ERROR_CODES)[number]

interface PendingRelease {
  version: string
  asset: ReleaseAsset
  digest: string
  kind: Exclude<UpdateInstallKind, 'unsupported'>
  requiresElevation: boolean
}

export interface UpdaterOptions {
  currentVersion: string
  /** Absolute latest-release JSON URL; tests replace GitHub with a local server. */
  feedUrl?: string
  /** Automatic startup checks are skipped in unpackaged dev runs. */
  allowStartupCheck: boolean
  /** Packaged builds may replace their own files and relaunch. */
  canInstall: boolean
  getSettings: () => Promise<Settings>
  resolveDataDir: () => Promise<string>
  broadcast: (state: UpdaterState) => void
  /** Flush unsaved buffers. Returning false cancels the restart. */
  prepareRestart: () => Promise<boolean>
  shutdownServices: () => Promise<void>
  quit: () => void
}

function toStateError(code: string): string {
  if (code.startsWith('errors.')) return code
  return `errors.${code}`
}

function extractErrorCode(error: unknown, fallback: UpdateErrorCode): string {
  const message = error instanceof Error ? error.message : String(error ?? '')
  for (const code of UPDATE_ERROR_CODES) {
    if (message.includes(code)) return code
  }
  if (/ENOSPC/i.test(message)) return 'UPDATE_DISK'
  return fallback
}

function isAbortError(error: unknown): boolean {
  const name = error instanceof Error ? error.name : ''
  if (name === 'AbortError') return true
  const message = error instanceof Error ? error.message : String(error ?? '')
  return /aborted|abort usually/i.test(message)
}

function installPaths(kind: Exclude<UpdateInstallKind, 'unsupported'>): {
  installDir: string | null
  targetFile: string | null
  executableName: string
} {
  if (kind === 'linux-appimage') {
    const target = path.resolve((process.env.APPIMAGE ?? '').trim() || process.execPath)
    return {
      installDir: null,
      targetFile: target,
      executableName: path.basename(target)
    }
  }
  return {
    installDir: path.dirname(process.execPath),
    targetFile: null,
    executableName: path.basename(process.execPath)
  }
}

async function canWriteDirectory(directory: string): Promise<boolean> {
  const probe = path.join(
    directory,
    `.webyou-update-probe-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`
  )
  try {
    const handle = await fs.open(probe, 'wx', 0o600)
    await handle.close()
    await fs.rm(probe, { force: true })
    return true
  } catch {
    await fs.rm(probe, { force: true }).catch(() => undefined)
    return false
  }
}

async function computeRequiresElevation(
  kind: Exclude<UpdateInstallKind, 'unsupported'>
): Promise<boolean> {
  if (kind === 'linux-appimage') {
    const target = installPaths(kind).targetFile
    if (!target) return true
    return !(await canWriteDirectory(path.dirname(target)))
  }
  return !(await canWriteDirectory(path.dirname(process.execPath)))
}

async function isFile(target: string): Promise<boolean> {
  try {
    return (await fs.stat(target)).isFile()
  } catch {
    return false
  }
}

async function resolvePayloadRoot(
  extractedDir: string,
  executableName: string
): Promise<string> {
  const containsExecutable = async (directory: string): Promise<boolean> => {
    const entries = await fs.readdir(directory).catch(() => [])
    const candidate =
      process.platform === 'win32'
        ? entries.find((entry) => entry.toLowerCase() === executableName.toLowerCase())
        : entries.find((entry) => entry === executableName)
    if (!candidate) return false
    return isFile(path.join(directory, candidate))
  }
  if (await containsExecutable(extractedDir)) return extractedDir
  const entries = await fs.readdir(extractedDir, { withFileTypes: true })
  const directories = entries.filter((entry) => entry.isDirectory())
  if (directories.length === 1) {
    const candidate = path.join(extractedDir, directories[0].name)
    if (await containsExecutable(candidate)) return candidate
  }
  throw new Error('UPDATE_EXTRACT_FAILED')
}

export class Updater {
  private readonly feedUrl: string
  private readonly isTestFeed: boolean
  private lastSettings: Settings | null = null
  private state: UpdaterState
  private pending: PendingRelease | null = null
  private prepared: PreparedUpdate | null = null
  private operationId = 0
  private checkAbort: AbortController | null = null
  private downloadAbort: AbortController | null = null
  private checkPromise: Promise<UpdaterState> | null = null
  private downloadPromise: Promise<UpdaterState> | null = null
  private lastProgressBroadcast = 0
  private restarting = false
  private readonly activeStaging = new Set<string>()

  constructor(private readonly options: UpdaterOptions) {
    this.feedUrl = options.feedUrl?.trim() || GITHUB_RELEASES_URL
    this.isTestFeed = this.feedUrl !== GITHUB_RELEASES_URL
    this.state = defaultUpdaterState(options.currentVersion)
  }

  getState(): UpdaterState {
    return { ...this.state }
  }

  private setState(patch: Partial<UpdaterState>): UpdaterState {
    this.state = {
      ...this.state,
      currentVersion: this.options.currentVersion,
      ...patch
    }
    this.options.broadcast({ ...this.state })
    return { ...this.state }
  }

  private async resolveSettings(): Promise<Settings> {
    if (!this.lastSettings) {
      this.lastSettings = await this.options.getSettings()
    }
    return this.lastSettings
  }

  private checksEnabled(settings: Settings): boolean {
    return settings.autoUpdate || settings.checkUpdates
  }

  private cancelInFlight(): void {
    this.operationId += 1
    this.checkAbort?.abort()
    this.checkAbort = null
    this.downloadAbort?.abort()
    this.downloadAbort = null
    this.checkPromise = null
    this.downloadPromise = null
  }

  private async cleanupStaging(stagingDir: string): Promise<void> {
    this.activeStaging.delete(stagingDir)
    await fs.rm(stagingDir, { recursive: true, force: true }).catch(() => undefined)
  }

  private async cleanupOldStaging(): Promise<void> {
    try {
      const dataDir = await this.options.resolveDataDir()
      const updatesDir = path.join(dataDir, 'updates')
      const entries = await fs.readdir(updatesDir, { withFileTypes: true })
      for (const entry of entries) {
        if (entry.name === 'install.log') continue
        const target = path.join(updatesDir, entry.name)
        if (this.activeStaging.has(target)) continue
        await fs.rm(target, { recursive: true, force: true }).catch(() => undefined)
      }
    } catch {
      // No staging directory yet.
    }
  }

  /** Load settings and run the default startup check when enabled. */
  async startup(): Promise<void> {
    try {
      this.lastSettings = await this.options.getSettings()
      await this.cleanupOldStaging()
      if (!this.options.allowStartupCheck) return
      if (!this.checksEnabled(this.lastSettings)) return
      await this.checkNow(this.lastSettings.autoUpdate)
    } catch {
      // Startup failures surface through checkNow's state; never crash the app.
    }
  }

  /**
   * Called after settings were written. Disabling both switches cancels
   * network work and drops update UI state; enabling checks starts a check.
   */
  async syncSettings(next: Settings): Promise<void> {
    const previous = this.lastSettings
    this.lastSettings = next
    const enabled = this.checksEnabled(next)
    if (!enabled) {
      this.cancelInFlight()
      const stagingDir = this.prepared?.stagingDir ?? null
      this.pending = null
      this.prepared = null
      if (stagingDir) void this.cleanupStaging(stagingDir)
      if (this.state.phase !== 'idle' || this.state.availableVersion !== null) {
        this.setState({
          ...defaultUpdaterState(this.options.currentVersion),
          phase: 'idle'
        })
      }
      return
    }

    const wasEnabled = previous ? this.checksEnabled(previous) : true
    if (!wasEnabled) {
      await this.checkNow(next.autoUpdate)
      return
    }

    if (previous?.autoUpdate && !next.autoUpdate && this.state.phase === 'downloading') {
      this.cancelInFlight()
      this.setState({
        phase: this.pending ? 'available' : 'idle',
        availableVersion: this.pending?.version ?? null,
        progress: null,
        error: null,
        requiresElevation: this.pending?.requiresElevation ?? false
      })
      return
    }

    if (
      !previous?.autoUpdate &&
      next.autoUpdate &&
      (this.state.phase === 'available' || this.state.phase === 'error') &&
      this.pending
    ) {
      void this.startDownload()
      return
    }

    if (
      previous &&
      !previous.autoUpdate &&
      next.autoUpdate &&
      this.state.phase === 'error' &&
      !this.pending
    ) {
      await this.checkNow(true)
    }
  }

  async check(): Promise<UpdaterState> {
    const settings = await this.resolveSettings()
    if (!this.checksEnabled(settings)) return this.getState()
    return this.checkNow(settings.autoUpdate)
  }

  async install(): Promise<UpdaterState> {
    const settings = await this.resolveSettings()
    if (!this.checksEnabled(settings)) return this.getState()
    if (this.state.phase === 'ready' || this.state.phase === 'installing') {
      return this.getState()
    }
    if (this.state.phase === 'downloading') {
      return this.downloadPromise ?? this.getState()
    }
    if (this.pending && (this.state.phase === 'available' || this.state.phase === 'error')) {
      return this.startDownload()
    }
    const result = await this.checkNow(true)
    if (this.downloadPromise && result.phase === 'downloading') {
      return this.downloadPromise
    }
    return this.getState()
  }

  private async checkNow(downloadAfter: boolean): Promise<UpdaterState> {
    if (
      this.state.phase === 'downloading' ||
      this.state.phase === 'ready' ||
      this.state.phase === 'installing'
    ) {
      return this.getState()
    }
    if (this.checkPromise) {
      const result = await this.checkPromise
      if (downloadAfter && this.pending && result.phase === 'available') {
        this.cancelInFlight()
        void this.startDownload()
      }
      return this.getState()
    }
    const promise = this.runCheck(downloadAfter)
    this.checkPromise = promise
    try {
      return await promise
    } finally {
      if (this.checkPromise === promise) this.checkPromise = null
    }
  }

  private isAllowedAssetUrl(value: string): boolean {
    try {
      const url = new URL(value)
      if (this.isTestFeed) {
        const feed = new URL(this.feedUrl)
        return (
          (url.protocol === 'http:' || url.protocol === 'https:') &&
          url.origin === feed.origin
        )
      }
      return (
        url.protocol === 'https:' &&
        (url.hostname === 'github.com' ||
          url.hostname.endsWith('.github.com') ||
          url.hostname.endsWith('.githubusercontent.com'))
      )
    } catch {
      return false
    }
  }

  private async runCheck(downloadAfter: boolean): Promise<UpdaterState> {
    this.cancelInFlight()
    this.checkPromise = null
    this.downloadPromise = null
    const stagingDir = this.prepared?.stagingDir ?? null
    this.prepared = null
    this.pending = null
    if (stagingDir) void this.cleanupStaging(stagingDir)

    const opId = ++this.operationId
    // A manual install() check may download even with automatic updates off,
    // but turning automatic updates off during a check must cancel that intent.
    const autoUpdateAtStart = this.lastSettings?.autoUpdate ?? downloadAfter
    const kind = detectInstallKind({
      platform: process.platform,
      arch: process.arch,
      execPath: process.execPath,
      appImage: process.env.APPIMAGE
    })
    if (kind === 'unsupported') {
      return this.setState({
        ...defaultUpdaterState(this.options.currentVersion),
        phase: 'error',
        error: toStateError('UPDATE_UNSUPPORTED')
      })
    }

    this.setState({
      ...defaultUpdaterState(this.options.currentVersion),
      phase: 'checking'
    })

    const controller = new AbortController()
    this.checkAbort = controller
    const timeout = setTimeout(() => controller.abort(), CHECK_TIMEOUT_MS)

    try {
      let response: Response
      try {
        response = await fetch(this.feedUrl, {
          signal: controller.signal,
          headers: {
            Accept: 'application/vnd.github+json',
            'User-Agent': `WebYou/${this.options.currentVersion}`,
            'X-GitHub-Api-Version': '2022-11-28'
          }
        })
      } catch {
        if (opId !== this.operationId) return this.getState()
        return this.failCheck('UPDATE_NETWORK')
      }

      if (opId !== this.operationId) return this.getState()
      if (!response.ok) return this.failCheck('UPDATE_NETWORK')

      let payload: unknown
      try {
        payload = await response.json()
      } catch {
        if (opId !== this.operationId) return this.getState()
        return this.failCheck('UPDATE_NETWORK')
      }
      if (opId !== this.operationId) return this.getState()
      if (!payload || typeof payload !== 'object') {
        return this.failCheck('UPDATE_NETWORK')
      }

      const release = payload as {
        tag_name?: unknown
        assets?: unknown
        draft?: unknown
        prerelease?: unknown
      }
      if (release.draft === true || release.prerelease === true) {
        return this.setState({
          ...defaultUpdaterState(this.options.currentVersion),
          phase: 'up-to-date'
        })
      }
      const version =
        typeof release.tag_name === 'string' ? normalizeVersion(release.tag_name) : null
      if (!version) return this.failCheck('UPDATE_NETWORK')

      if (!isNewerVersion(version, this.options.currentVersion)) {
        return this.setState({
          ...defaultUpdaterState(this.options.currentVersion),
          phase: 'up-to-date'
        })
      }

      const assets: ReleaseAsset[] = Array.isArray(release.assets)
        ? release.assets
            .filter(
              (item): item is Record<string, unknown> =>
                Boolean(item) && typeof item === 'object' && !Array.isArray(item)
            )
            .map((item) => ({
              name: typeof item.name === 'string' ? item.name : '',
              browser_download_url:
                typeof item.browser_download_url === 'string'
                  ? item.browser_download_url
                  : '',
              size:
                typeof item.size === 'number' && Number.isFinite(item.size)
                  ? item.size
                  : undefined,
              digest: typeof item.digest === 'string' ? item.digest : null
            }))
        : []

      const asset = selectReleaseAsset(assets, { version, kind })
      if (!asset) return this.failCheck('UPDATE_UNSUPPORTED')
      if (!this.isAllowedAssetUrl(asset.browser_download_url)) {
        return this.failCheck('UPDATE_NETWORK')
      }
      const digest = parseSha256Digest(asset.digest)
      if (!digest) return this.failCheck('UPDATE_INTEGRITY')

      const requiresElevation = await computeRequiresElevation(kind)
      if (opId !== this.operationId) return this.getState()

      this.pending = { version, asset, digest, kind, requiresElevation }
      const state = this.setState({
        phase: 'available',
        currentVersion: this.options.currentVersion,
        availableVersion: version,
        progress: null,
        error: null,
        requiresElevation
      })

      // Automatic updates may have been switched on (or off) while the check
      // was in flight, so use the current setting instead of the initial intent.
      const autoUpdateNow = this.lastSettings?.autoUpdate ?? false
      const shouldDownload = autoUpdateNow || (downloadAfter && !autoUpdateAtStart)
      if (shouldDownload && this.pending) {
        void this.startDownload()
        return this.getState()
      }
      return state
    } finally {
      clearTimeout(timeout)
      if (this.checkAbort === controller) this.checkAbort = null
    }
  }

  private failCheck(code: UpdateErrorCode): UpdaterState {
    this.pending = null
    return this.setState({
      ...defaultUpdaterState(this.options.currentVersion),
      phase: 'error',
      error: toStateError(code)
    })
  }

  private startDownload(): Promise<UpdaterState> {
    if (this.downloadPromise) return this.downloadPromise
    const pending = this.pending
    if (!pending) return Promise.resolve(this.getState())
    const opId = this.operationId
    this.setState({
      phase: 'downloading',
      currentVersion: this.options.currentVersion,
      availableVersion: pending.version,
      progress: 0,
      error: null,
      requiresElevation: pending.requiresElevation
    })
    const promise = this.downloadAndStage(pending, opId).finally(() => {
      if (this.downloadPromise === promise) this.downloadPromise = null
    })
    this.downloadPromise = promise
    return promise
  }

  private async downloadAndStage(
    pending: PendingRelease,
    opId: number
  ): Promise<UpdaterState> {
    let stagingDir = ''
    let stage: 'download' | 'extract' = 'download'
    try {
      const dataDir = await this.options.resolveDataDir()
      if (opId !== this.operationId) return this.getState()
      const updatesDir = path.join(dataDir, 'updates')
      stagingDir = path.join(
        updatesDir,
        `${pending.version}-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`
      )
      this.activeStaging.add(stagingDir)
      await fs.mkdir(stagingDir, { recursive: true })
      if (opId !== this.operationId) {
        await this.cleanupStaging(stagingDir)
        return this.getState()
      }

      const assetSize =
        typeof pending.asset.size === 'number' && pending.asset.size > 0
          ? pending.asset.size
          : undefined
      if (assetSize) {
        const multiplier = pending.kind === 'linux-appimage' ? 1.1 : 2.2
        const needed = Math.ceil(assetSize * multiplier + 64 * 1024 * 1024)
        try {
          const stats = await fs.statfs(dataDir)
          const available = Number(stats.bavail) * Number(stats.bsize)
          if (Number.isFinite(available) && available < needed) {
            throw new Error('UPDATE_DISK')
          }
        } catch (error) {
          if (error instanceof Error && error.message.includes('UPDATE_DISK')) throw error
          // statfs is not available everywhere; let the write surface ENOSPC.
        }
      }

      const safeName = path.basename(pending.asset.name).replace(/[^0-9A-Za-z._-]/g, '_')
      const downloadPath = path.join(stagingDir, safeName || 'update.archive')
      const controller = new AbortController()
      this.downloadAbort = controller
      let idleTimer: NodeJS.Timeout | null = null
      const armIdleTimer = (): void => {
        if (idleTimer) clearTimeout(idleTimer)
        idleTimer = setTimeout(() => controller.abort(), DOWNLOAD_IDLE_TIMEOUT_MS)
      }
      armIdleTimer()

      try {
        let response: Response
        try {
          response = await fetch(pending.asset.browser_download_url, {
            signal: controller.signal,
            redirect: 'follow',
            headers: {
              Accept: 'application/octet-stream',
              'User-Agent': `WebYou/${this.options.currentVersion}`
            }
          })
        } catch {
          throw new Error(opId !== this.operationId ? 'ABORTED' : 'UPDATE_DOWNLOAD_FAILED')
        }
        if (!response.ok || !response.body) {
          throw new Error('UPDATE_DOWNLOAD_FAILED')
        }
        if (response.url && !this.isAllowedAssetUrl(response.url)) {
          throw new Error('UPDATE_DOWNLOAD_FAILED')
        }
        const headerLength = Number(response.headers.get('content-length'))
        const totalBytes =
          assetSize ?? (Number.isFinite(headerLength) && headerLength > 0 ? headerLength : 0)
        const hash = crypto.createHash('sha256')
        let received = 0
        const verifier = new Transform({
          transform: (chunk: Buffer, _encoding, callback) => {
            if (opId !== this.operationId) {
              callback(new Error('ABORTED'))
              return
            }
            armIdleTimer()
            received += chunk.length
            if (assetSize && received > assetSize) {
              callback(new Error('UPDATE_DOWNLOAD_FAILED'))
              return
            }
            hash.update(chunk)
            const now = Date.now()
            if (totalBytes > 0 && (now - this.lastProgressBroadcast > 120 || received >= totalBytes)) {
              this.lastProgressBroadcast = now
              const progress = Math.max(0, Math.min(99, Math.floor((received / totalBytes) * 100)))
              if (opId === this.operationId) {
                this.setState({ progress })
              }
            }
            callback(null, chunk)
          }
        })
        try {
          await pipeline(
            Readable.fromWeb(
              response.body as unknown as import('node:stream/web').ReadableStream<Uint8Array>
            ),
            verifier,
            createWriteStream(downloadPath, { mode: 0o600 })
          )
        } catch (error) {
          if (opId !== this.operationId) throw new Error('ABORTED')
          if (isAbortError(error)) throw new Error('UPDATE_DOWNLOAD_FAILED')
          throw error
        }
        if (opId !== this.operationId) throw new Error('ABORTED')
        if (assetSize && received !== assetSize) throw new Error('UPDATE_DOWNLOAD_FAILED')
        const actual = hash.digest('hex').toLowerCase()
        if (actual !== pending.digest) throw new Error('UPDATE_INTEGRITY')
      } finally {
        if (idleTimer) clearTimeout(idleTimer)
        if (this.downloadAbort === controller) this.downloadAbort = null
      }

      if (opId !== this.operationId) throw new Error('ABORTED')

      stage = 'extract'
      const paths = installPaths(pending.kind)
      let payloadPath: string
      let installDir: string | null = paths.installDir
      let targetFile: string | null = paths.targetFile
      if (pending.kind === 'linux-appimage') {
        await fs.chmod(downloadPath, 0o755).catch(() => undefined)
        payloadPath = downloadPath
      } else {
        const extractedDir = path.join(stagingDir, 'payload')
        await extractArchive(downloadPath, extractedDir, pending.kind)
        if (opId !== this.operationId) throw new Error('ABORTED')
        payloadPath = await resolvePayloadRoot(extractedDir, paths.executableName)
        if (!installDir || installDir === path.parse(installDir).root) {
          throw new Error('UPDATE_UNSUPPORTED')
        }
        await fs.rm(downloadPath, { force: true }).catch(() => undefined)
      }

      if (opId !== this.operationId) throw new Error('ABORTED')
      if (pending.kind === 'linux-appimage' && !targetFile) {
        throw new Error('UPDATE_UNSUPPORTED')
      }
      const requiresElevation = await computeRequiresElevation(pending.kind)
      if (opId !== this.operationId) throw new Error('ABORTED')
      pending.requiresElevation = requiresElevation

      const executablePath =
        pending.kind === 'linux-appimage'
          ? (targetFile as string)
          : path.join(installDir as string, paths.executableName)

      if (pending.kind !== 'linux-appimage' && !installDir) {
        throw new Error('UPDATE_UNSUPPORTED')
      }

      const prepared: PreparedUpdate = {
        version: pending.version,
        kind: pending.kind,
        payloadPath,
        stagingDir,
        installDir: pending.kind === 'linux-appimage' ? null : installDir,
        executablePath,
        targetFile: pending.kind === 'linux-appimage' ? targetFile : null,
        requiresElevation
      }
      this.prepared = prepared
      this.setState({
        phase: 'ready',
        currentVersion: this.options.currentVersion,
        availableVersion: pending.version,
        progress: 100,
        error: null,
        requiresElevation
      })
      return this.getState()
    } catch (error) {
      if (stagingDir) await this.cleanupStaging(stagingDir)
      if (opId !== this.operationId) return this.getState()
      this.prepared = null
      const code =
        isAbortError(error) && stage === 'download'
          ? 'UPDATE_DOWNLOAD_FAILED'
          : extractErrorCode(
              error,
              stage === 'extract' ? 'UPDATE_EXTRACT_FAILED' : 'UPDATE_DOWNLOAD_FAILED'
            )
      return this.setState({
        phase: 'error',
        currentVersion: this.options.currentVersion,
        availableVersion: pending.version,
        progress: null,
        error: toStateError(code),
        requiresElevation: pending.requiresElevation
      })
    }
  }

  async restart(): Promise<{ status: 'cancelled' | 'started' }> {
    const prepared = this.prepared
    if (!prepared || this.state.phase !== 'ready' || this.restarting) {
      return { status: 'cancelled' }
    }
    if (!this.options.canInstall) {
      this.setState({ error: toStateError('UPDATE_UNSUPPORTED') })
      return { status: 'cancelled' }
    }
    this.restarting = true
    this.cancelInFlight()
    this.setState({ phase: 'installing', error: null })
    try {
      const proceed = await this.options.prepareRestart().catch(() => false)
      if (!proceed) {
        this.setState({ phase: 'ready', error: null })
        return { status: 'cancelled' }
      }
      const dataDir = await this.options.resolveDataDir()
      const plan = await createInstallPlan(prepared, dataDir)
      // The helper writes its marker before waiting for this process to exit,
      // so a cancelled elevation prompt leaves the running app untouched.
      await launchInstallPlan(plan)
      await this.options.shutdownServices().catch(() => undefined)
    } catch (error) {
      const code = extractErrorCode(error, 'UPDATE_INSTALL_FAILED')
      this.setState({ phase: 'ready', error: toStateError(code) })
      return { status: 'cancelled' }
    } finally {
      this.restarting = false
    }
    this.setState({ phase: 'installing', error: null })
    setTimeout(() => this.options.quit(), 250)
    return { status: 'started' }
  }
}

export function createUpdater(options: UpdaterOptions): Updater {
  return new Updater(options)
}

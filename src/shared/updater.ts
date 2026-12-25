import type { UpdaterState } from './types'

export interface ReleaseAsset {
  name: string
  browser_download_url: string
  size?: number
  digest?: string | null
}

export type UpdateInstallKind = 'win-zip' | 'linux-tar' | 'linux-appimage' | 'unsupported'

export interface InstallEnvironment {
  platform: string
  arch: string
  execPath: string
  appImage?: string | null
}

export function defaultUpdaterState(currentVersion = ''): UpdaterState {
  return {
    phase: 'idle',
    currentVersion,
    availableVersion: null,
    progress: null,
    error: null,
    requiresElevation: false
  }
}

/** Strips a leading `v` and accepts stable `major.minor.patch` versions. */
export function normalizeVersion(value: string): string | null {
  const trimmed = value.trim().replace(/^v/i, '')
  const match = /^(\d+)\.(\d+)\.(\d+)(?:[-+][0-9A-Za-z.-]+)?$/.exec(trimmed)
  if (!match) return null
  return `${Number(match[1])}.${Number(match[2])}.${Number(match[3])}`
}

function versionParts(value: string): [number, number, number] | null {
  const normalized = normalizeVersion(value)
  if (!normalized) return null
  const [major, minor, patch] = normalized.split('.').map(Number)
  return [major, minor, patch]
}

export function compareVersions(a: string, b: string): number {
  const left = versionParts(a)
  const right = versionParts(b)
  if (!left || !right) return 0
  for (let index = 0; index < 3; index += 1) {
    if (left[index] > right[index]) return 1
    if (left[index] < right[index]) return -1
  }
  return 0
}

export function isNewerVersion(candidate: string, current: string): boolean {
  if (!versionParts(candidate) || !versionParts(current)) return false
  return compareVersions(candidate, current) > 0
}

export function detectInstallKind(environment: InstallEnvironment): UpdateInstallKind {
  if (environment.platform === 'win32' && environment.arch === 'x64') return 'win-zip'
  if (environment.platform === 'linux' && environment.arch === 'x64') {
    const appImage = environment.appImage?.trim() ?? ''
    if (appImage.length > 0 || environment.execPath.toLowerCase().endsWith('.appimage')) {
      return 'linux-appimage'
    }
    return 'linux-tar'
  }
  return 'unsupported'
}

const ASSET_PATTERNS: Record<Exclude<UpdateInstallKind, 'unsupported'>, RegExp> = {
  'win-zip': /^WebYou-(.+)-win-x64\.zip$/i,
  'linux-tar': /^WebYou-(.+)-linux-(?:x64|x86_64)\.tar\.gz$/i,
  'linux-appimage': /^WebYou-(.+)-linux-(?:x64|x86_64)\.AppImage$/i
}

/**
 * Finds the release asset matching this build and release version. Asset names
 * embed their version, so a stale asset from another build is never selected.
 */
export function selectReleaseAsset(
  assets: readonly ReleaseAsset[],
  input: { version: string; kind: UpdateInstallKind }
): ReleaseAsset | null {
  if (input.kind === 'unsupported') return null
  const target = normalizeVersion(input.version)
  if (!target) return null
  const pattern = ASSET_PATTERNS[input.kind]
  for (const asset of assets) {
    if (
      typeof asset?.name !== 'string' ||
      typeof asset?.browser_download_url !== 'string' ||
      asset.browser_download_url.length === 0
    ) {
      continue
    }
    const match = pattern.exec(asset.name)
    if (!match) continue
    if (normalizeVersion(match[1]) === target) return asset
  }
  return null
}

/** Parses GitHub's `sha256:<hex>` release asset digest. */
export function parseSha256Digest(digest: unknown): string | null {
  if (typeof digest !== 'string') return null
  const match = /^sha256:([0-9a-f]{64})$/i.exec(digest.trim())
  return match ? match[1].toLowerCase() : null
}

/** Returns the root payload folder inside an extracted archive. */
export function unwrapPayloadRoot(entries: string[], hasRootFiles: boolean): string | null {
  if (hasRootFiles || entries.length !== 1) return null
  return entries[0] ?? null
}

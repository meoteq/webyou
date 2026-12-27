/**
 * Small, dependency-free path helpers.
 *
 * The renderer runs in a sandbox without Node built-ins, so anything it imports
 * from `@shared` must avoid `node:path`. These helpers cover the handful of
 * string operations the preview needs on Windows and POSIX paths.
 */

export function normalizeSlashes(value: string): string {
  return value.replace(/\\/g, '/')
}

/** File name including extension, without the directory part. */
export function basenameText(value: string): string {
  const normalized = normalizeSlashes(value).replace(/\/+$/, '')
  const index = normalized.lastIndexOf('/')
  return index >= 0 ? normalized.slice(index + 1) : normalized
}

/** Lower-case extension including the dot, or an empty string. */
export function extnameText(value: string): string {
  const name = basenameText(value)
  const index = name.lastIndexOf('.')
  return index > 0 ? name.slice(index).toLowerCase() : ''
}

/** Relative path using forward slashes. Project files always live under `root`. */
export function relativePosixText(
  root: string,
  file: string,
  caseSensitive = false
): string {
  const normalizedRoot = normalizeSlashes(root).replace(/\/+$/, '')
  const normalizedFile = normalizeSlashes(file)
  const candidate = caseSensitive ? normalizedFile : normalizedFile.toLowerCase()
  const base = caseSensitive ? normalizedRoot : normalizedRoot.toLowerCase()
  if (candidate === base) return ''
  const prefix = `${base}/`
  if (candidate.startsWith(prefix)) {
    return normalizedFile.slice(normalizedRoot.length + 1)
  }
  return normalizedFile
}

/** Linux paths are case-sensitive; Windows and macOS are compared case-insensitively. */
export function isCaseSensitivePlatform(platform: string | undefined): boolean {
  return platform === 'linux'
}

/** Stable comparison key for a native path on the given platform. */
export function pathKey(value: string, caseSensitive: boolean): string {
  return caseSensitive ? value : value.toLowerCase()
}

/** True when two paths name the same entry on the given platform. */
export function samePath(a: string, b: string, caseSensitive: boolean): boolean {
  return pathKey(a, caseSensitive) === pathKey(b, caseSensitive)
}

/** True when `candidate` is `base` or a descendant of `base`. */
export function startsWithPath(candidate: string, base: string, caseSensitive: boolean): boolean {
  const target = pathKey(candidate, caseSensitive)
  const parent = pathKey(base, caseSensitive)
  return target === parent || target.startsWith(`${parent}\\`) || target.startsWith(`${parent}/`)
}

/** LocalStorage key for the open tabs of a project folder. */
export function tabsStorageKey(root: string, caseSensitive: boolean): string {
  return `webyou.tabs:${pathKey(root, caseSensitive)}`
}

/** Convert a relative path into an encoded URL path. */
export function toUrlPath(relativePath: string): string {
  return normalizeSlashes(relativePath)
    .split('/')
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment))
    .join('/')
}

/** Join a native root and a forward-slash relative path without Node's path module. */
export function joinPathText(root: string, relativePath: string): string {
  const separator = root.includes('\\') ? '\\' : '/'
  const trimmed = root.replace(/[\\/]+$/, '')
  const tail = normalizeSlashes(relativePath)
    .split('/')
    .filter(Boolean)
    .join(separator)
  return `${trimmed}${separator}${tail}`
}

/** Directory part of a forward-slash relative path, without a trailing slash. */
export function dirnameRelative(relativePath: string): string {
  const normalized = normalizeSlashes(relativePath).replace(/\/+$/, '')
  const index = normalized.lastIndexOf('/')
  return index > 0 ? normalized.slice(0, index) : ''
}

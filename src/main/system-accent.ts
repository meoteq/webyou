import { execFile } from 'node:child_process'
import { watch, type FSWatcher } from 'node:fs'
import { access, readFile, stat } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { systemPreferences } from 'electron'
import {
  parseCssColorDefinitions,
  parseDankAccentCss,
  parseKdeColors,
  parsePortalAccentOutput,
  resolveGtkAccent,
  stripCssComments
} from '@shared/accent'
import { normalizeAccentColor } from '@shared/theme'

const execFileAsync = promisify(execFile)

/** GNOME 47+ named accents (libadwaita palette). */
const GNOME_ACCENTS: Record<string, string> = {
  blue: '#3584e4',
  teal: '#2190a4',
  green: '#3a944a',
  yellow: '#c88800',
  orange: '#ed5b00',
  red: '#e62d42',
  pink: '#d56199',
  purple: '#9141ac',
  slate: '#6f8396'
}

const GNOME_ACCENT_SCHEMAS = [
  'org.gnome.desktop.interface',
  'org.cinnamon.desktop.interface'
]

const MAX_CSS_FILE_BYTES = 4 * 1024 * 1024
const MAX_CSS_FILES = 80

let cached: string | null = null
let resolved = false
let pending: Promise<string | null> | null = null

function configHome(): string {
  return process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config')
}

function dataHome(): string {
  return process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share')
}

function dataDirs(): string[] {
  const raw = process.env.XDG_DATA_DIRS || '/usr/local/share:/usr/share'
  return raw.split(':').filter(Boolean)
}

async function readElectronAccent(): Promise<string | null> {
  try {
    const value = systemPreferences.getAccentColor()
    return typeof value === 'string' ? normalizeAccentColor(value) : null
  } catch {
    return null
  }
}

async function readGnomeAccent(): Promise<string | null> {
  for (const schema of GNOME_ACCENT_SCHEMAS) {
    try {
      const { stdout } = await execFileAsync(
        'gsettings',
        ['get', schema, 'accent-color'],
        { timeout: 1500 }
      )
      const name = stdout.trim().replace(/^['"]|['"]$/g, '').toLowerCase()
      const color = normalizeAccentColor(GNOME_ACCENTS[name])
      if (color) return color
    } catch {
      // Try the next desktop schema.
    }
  }
  return null
}

async function readPortalAccent(): Promise<string | null> {
  const baseArgs = [
    'call',
    '--session',
    '--dest',
    'org.freedesktop.portal.Desktop',
    '--object-path',
    '/org/freedesktop/portal/desktop'
  ]
  for (const method of [
    'org.freedesktop.portal.Settings.Read',
    'org.freedesktop.portal.Settings.ReadOne'
  ]) {
    try {
      const { stdout } = await execFileAsync(
        'gdbus',
        [...baseArgs, '--method', method, 'org.freedesktop.appearance', 'accent-color'],
        { timeout: 1500 }
      )
      const color = parsePortalAccentOutput(stdout)
      if (color) return color
    } catch {
      // The portal or the accent-color key may be unavailable.
    }
  }
  return null
}

/** GTK color files written by DankMaterialShell's matugen wallpaper theme. */
function dankColorDirs(): string[] {
  return [path.join(configHome(), 'gtk-4.0'), path.join(configHome(), 'gtk-3.0')]
}

async function readDankAccent(): Promise<string | null> {
  for (const dir of dankColorDirs()) {
    try {
      const css = await readFile(path.join(dir, 'dank-colors.css'), 'utf8')
      const color = parseDankAccentCss(css)
      if (color) return color
    } catch {
      // The palette is optional; try the next location.
    }
  }
  return null
}

async function readKdeAccent(): Promise<string | null> {
  const globalsPath = path.join(configHome(), 'kdeglobals')
  let globals: string
  try {
    globals = await readFile(globalsPath, 'utf8')
  } catch {
    return null
  }
  const info = parseKdeColors(globals)
  if (info.accentColor) return info.accentColor
  if (info.focusColor) return info.focusColor
  if (!info.colorScheme) return null

  const dirs = [
    path.join(dataHome(), 'color-schemes'),
    ...dataDirs().map((dir) => path.join(dir, 'color-schemes'))
  ]
  for (const dir of dirs) {
    try {
      const scheme = await readFile(path.join(dir, `${info.colorScheme}.colors`), 'utf8')
      const schemeInfo = parseKdeColors(scheme)
      const color = schemeInfo.accentColor ?? schemeInfo.focusColor
      if (color) return color
    } catch {
      // Try the next scheme directory.
    }
  }
  return null
}

function parseImports(css: string, filePath: string): string[] {
  const imports: string[] = []
  const clean = stripCssComments(css)
  const pattern = /@import\s+(?:url\(\s*)?["']?([^"')\s;]+)["']?\s*\)?\s*;/g
  for (const match of clean.matchAll(pattern)) {
    const specifier = match[1].trim()
    if (!specifier || /^(?:https?:|resource:|data:)/i.test(specifier)) continue
    if (specifier.startsWith('file://')) {
      try {
        imports.push(fileURLToPath(specifier))
      } catch {
        // Ignore malformed file URIs.
      }
      continue
    }
    imports.push(path.resolve(path.dirname(filePath), specifier))
  }
  return imports
}

/** Load `@define-color` declarations from CSS files, following local imports. */
async function loadCssDefinitions(files: string[]): Promise<Record<string, string>> {
  const definitions: Record<string, string> = {}
  const visited = new Set<string>()
  const queue = [...files]
  let filesRead = 0

  while (queue.length > 0 && filesRead < MAX_CSS_FILES) {
    const file = queue.shift()
    if (!file) break
    const key = path.resolve(file)
    if (visited.has(key)) continue
    visited.add(key)
    try {
      const info = await stat(key)
      if (!info.isFile() || info.size > MAX_CSS_FILE_BYTES) continue
      const css = await readFile(key, 'utf8')
      filesRead += 1
      Object.assign(definitions, parseCssColorDefinitions(css))
      queue.push(...parseImports(css, key))
    } catch {
      // Missing theme files are normal; continue with the rest.
    }
  }
  return definitions
}

async function readGtkThemeName(): Promise<string | null> {
  const envTheme = process.env.GTK_THEME?.trim()
  if (envTheme) return envTheme
  for (const schema of [
    ...GNOME_ACCENT_SCHEMAS,
    'org.mate.interface'
  ]) {
    try {
      const { stdout } = await execFileAsync('gsettings', ['get', schema, 'gtk-theme'], {
        timeout: 1200
      })
      const name = stdout.trim().replace(/^['"]|['"]$/g, '')
      if (name) return name
    } catch {
      // The schema may not be installed on this desktop.
    }
  }
  try {
    const { stdout } = await execFileAsync(
      'xfconf-query',
      ['-c', 'xsettings', '-p', '/Net/ThemeName'],
      { timeout: 1200 }
    )
    const name = stdout.trim()
    if (name) return name
  } catch {
    // Not an Xfce session.
  }
  return null
}

async function existingFile(file: string): Promise<boolean> {
  try {
    await access(file)
    return true
  } catch {
    return false
  }
}

/**
 * Last-resort Linux fallback: GTK theme or user config CSS that defines
 * `@theme_selected_bg_color` / `@accent_bg_color`.
 */
async function readGtkThemeAccent(): Promise<string | null> {
  const userFiles = [
    path.join(configHome(), 'gtk-4.0', 'gtk.css'),
    path.join(configHome(), 'gtk-3.0', 'gtk.css')
  ]
  const userDefinitions = await loadCssDefinitions(userFiles)
  const userColor = resolveGtkAccent(userDefinitions)
  if (userColor) return userColor

  const rawTheme = await readGtkThemeName()
  if (!rawTheme) return null
  const [themeName] = rawTheme.split(':')
  const cleanName = themeName.replace(/^['"]|['"]$/g, '').trim()
  if (!cleanName || cleanName.includes('/') || cleanName.includes('\\')) return null

  const themeRoots = [
    path.join(os.homedir(), '.themes', cleanName),
    path.join(dataHome(), 'themes', cleanName),
    ...dataDirs().map((dir) => path.join(dir, 'themes', cleanName))
  ]
  const candidates: string[] = []
  for (const root of themeRoots) {
    for (const relative of ['gtk-4.0/gtk.css', 'gtk-4.0/gtk-dark.css', 'gtk-3.0/gtk.css']) {
      const file = path.join(root, relative)
      if (await existingFile(file)) {
        candidates.push(file)
        break
      }
    }
    if (candidates.length > 0) break
  }
  if (candidates.length === 0) return null
  const themeDefinitions = await loadCssDefinitions(candidates)
  return resolveGtkAccent({ ...themeDefinitions, ...userDefinitions })
}

function parseWindowsDword(stdout: string, name: string): number | null {
  const pattern = new RegExp(`${name}\\s+REG_DWORD\\s+0x([0-9a-fA-F]{1,8})`)
  const match = pattern.exec(stdout)
  if (!match) return null
  const value = Number.parseInt(match[1], 16)
  if (!Number.isFinite(value) || value === 0 || value === 0xffffffff) return null
  return value
}

async function readWindowsRegistryValue(
  key: string,
  value: string
): Promise<number | null> {
  try {
    const { stdout } = await execFileAsync(
      'reg',
      ['query', key, '/v', value],
      { timeout: 1500, windowsHide: true }
    )
    return parseWindowsDword(stdout, value)
  } catch {
    return null
  }
}

async function readWindowsAccent(): Promise<string | null> {
  // Explorer's AccentColorMenu and DWM's AccentColor are stored as ABGR.
  for (const [key, value] of [
    ['HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Accent', 'AccentColorMenu'],
    ['HKCU\\Software\\Microsoft\\Windows\\DWM', 'AccentColor']
  ] as const) {
    const raw = await readWindowsRegistryValue(key, value)
    if (raw === null) continue
    const channel = (shift: number): string =>
      ((raw >>> shift) & 0xff).toString(16).padStart(2, '0')
    const color = normalizeAccentColor(`#${channel(0)}${channel(8)}${channel(16)}`)
    if (color) return color
  }

  // Older Aero fallback: ColorizationColor is stored as AARRGGBB.
  const colorization = await readWindowsRegistryValue(
    'HKCU\\Software\\Microsoft\\Windows\\DWM',
    'ColorizationColor'
  )
  if (colorization === null) return null
  const channel = (shift: number): string =>
    ((colorization >>> shift) & 0xff).toString(16).padStart(2, '0')
  return normalizeAccentColor(`#${channel(16)}${channel(8)}${channel(0)}`)
}

async function detectAccentColor(): Promise<string | null> {
  if (process.platform === 'linux') {
    // Prefer an active DankMaterialShell/matugen palette, then the portal,
    // then Electron, KDE, GNOME/Cinnamon, and finally the GTK theme CSS.
    for (const read of [
      readDankAccent,
      readPortalAccent,
      readElectronAccent,
      readKdeAccent,
      readGnomeAccent,
      readGtkThemeAccent
    ]) {
      const color = await read()
      if (color) return color
    }
    return null
  }
  const electron = await readElectronAccent()
  if (electron) return electron
  if (process.platform === 'win32') return readWindowsAccent()
  return null
}

/** Resolve the system accent color, caching the result until forced to refresh. */
export async function refreshSystemAccent(force = false): Promise<string | null> {
  if (resolved && !force) return cached
  if (!pending) {
    pending = detectAccentColor().finally(() => {
      pending = null
    })
  }
  const color = await pending
  cached = color
  resolved = true
  return cached
}

export function cachedSystemAccent(): string | null {
  return cached
}

/** Apply an accent color received from Electron's change event. */
export function acceptSystemAccent(value: unknown): { color: string | null; changed: boolean } {
  const color = normalizeAccentColor(value)
  if (!color) return { color: cached, changed: false }
  const changed = color !== cached
  cached = color
  resolved = true
  return { color, changed }
}

/**
 * Watch accent source files (DMS/matugen GTK palettes, user GTK CSS, KDE
 * config) so changes apply while the window stays focused. Returns cleanup.
 */
export function watchAccentFiles(onChange: () => void): () => void {
  if (process.platform !== 'linux') return () => undefined
  const targets = new Map<string, Set<string>>()
  const add = (dir: string, file: string): void => {
    const set = targets.get(dir) ?? new Set<string>()
    set.add(file)
    targets.set(dir, set)
  }
  for (const dir of dankColorDirs()) {
    add(dir, 'dank-colors.css')
    add(dir, 'gtk.css')
  }
  add(configHome(), 'kdeglobals')

  const watchers: FSWatcher[] = []
  let timer: ReturnType<typeof setTimeout> | null = null
  for (const [dir, files] of targets) {
    try {
      const watcher = watch(dir, (_event, filename) => {
        if (filename && !files.has(filename.toString())) return
        if (timer) clearTimeout(timer)
        timer = setTimeout(() => {
          timer = null
          onChange()
        }, 120)
      })
      watcher.on('error', () => undefined)
      watchers.push(watcher)
    } catch {
      // The directory may not exist on other desktops.
    }
  }
  return () => {
    if (timer) clearTimeout(timer)
    for (const watcher of watchers) watcher.close()
  }
}

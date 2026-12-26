import { app, screen } from 'electron'
import fs from 'node:fs/promises'
import path from 'node:path'
import {
  DEFAULT_SETTINGS,
  type HighContrastPreference,
  type Language,
  type RecentProject,
  type Settings,
  type ThemePreference
} from '@shared/types'
import { normalizeAccentColor } from '@shared/theme'
import {
  defaultAppScaleForSystem,
  migrateLegacyAppScale,
  sanitizeAppScale
} from '@shared/settings'

const SETTINGS_FILE = 'settings.json'
const RECENT_FILE = 'recent-projects.json'
const MAX_RECENT = 10
/** Version 2 stores an absolute app scale that matches the system scale. */
const APP_SCALE_VERSION = 2

interface StoredSettings extends Partial<Settings> {
  appScaleVersion?: unknown
}

function systemScaleFactor(): number {
  try {
    const factor = screen.getPrimaryDisplay().scaleFactor
    return Number.isFinite(factor) && factor > 0 ? factor : 1
  } catch {
    return 1
  }
}

function safeLanguage(): Language {
  const locale = app.getLocale().toLowerCase()
  return locale.startsWith('ru') ? 'ru' : 'en'
}

function defaultSettings(scaleFactor = systemScaleFactor()): Settings {
  return {
    ...DEFAULT_SETTINGS,
    language: safeLanguage(),
    appScale: defaultAppScaleForSystem(scaleFactor)
  }
}

async function canWrite(directory: string): Promise<boolean> {
  try {
    await fs.mkdir(directory, { recursive: true })
    const probe = path.join(directory, `.write-test-${process.pid}`)
    await fs.writeFile(probe, 'ok', 'utf8')
    await fs.unlink(probe)
    return true
  } catch {
    return false
  }
}

let cachedDataDir: string | null = null

/** Settings live in `data/` next to the exe when writable, otherwise in %APPDATA%. */
export async function resolveDataDir(): Promise<string> {
  if (cachedDataDir) return cachedDataDir
  const override = process.env.WEBYOU_DATA_DIR
  if (override) {
    await fs.mkdir(override, { recursive: true })
    cachedDataDir = override
    return override
  }
  if (!app.isPackaged) {
    const local = path.join(app.getAppPath(), 'data')
    if (await canWrite(local)) {
      cachedDataDir = local
      return local
    }
  } else {
    const portable = path.join(path.dirname(app.getPath('exe')), 'data')
    if (await canWrite(portable)) {
      cachedDataDir = portable
      return portable
    }
  }
  const fallback = app.getPath('userData')
  await fs.mkdir(fallback, { recursive: true })
  cachedDataDir = fallback
  return fallback
}

async function readJson<T>(file: string, fallback: T): Promise<T> {
  try {
    const text = await fs.readFile(file, 'utf8')
    return JSON.parse(text) as T
  } catch {
    return fallback
  }
}

let temporaryCounter = 0

async function writeJson(file: string, value: unknown): Promise<void> {
  const directory = path.dirname(file)
  await fs.mkdir(directory, { recursive: true })
  const temporary = `${file}.${process.pid}.${Date.now()}.${++temporaryCounter}.tmp`
  try {
    await fs.writeFile(temporary, JSON.stringify(value, null, 2), 'utf8')
    await fs.rename(temporary, file)
  } catch (error) {
    await fs.unlink(temporary).catch(() => undefined)
    throw error
  }
}

let mutationQueue: Promise<void> = Promise.resolve()

/** Serialize read-modify-write mutations so rapid changes are not lost or raced. */
function enqueueMutation<T>(task: () => Promise<T>): Promise<T> {
  const result = mutationQueue.then(task, task)
  mutationQueue = result.then(
    () => undefined,
    () => undefined
  )
  return result
}

function sanitizeSettings(
  raw: StoredSettings,
  scaleFactor = systemScaleFactor()
): Settings {
  const defaults = defaultSettings(scaleFactor)
  const language = raw.language === 'ru' || raw.language === 'en' ? raw.language : defaults.language
  const theme: ThemePreference =
    raw.theme === 'light' || raw.theme === 'dark' || raw.theme === 'system' ? raw.theme : defaults.theme
  const highContrast: HighContrastPreference =
    raw.highContrast === 'system' || raw.highContrast === 'on' || raw.highContrast === 'off'
      ? raw.highContrast
      : defaults.highContrast
  const dynamicColors =
    typeof raw.dynamicColors === 'boolean' ? raw.dynamicColors : defaults.dynamicColors
  const accentColor = normalizeAccentColor(raw.accentColor) ?? defaults.accentColor
  const borders = typeof raw.borders === 'boolean' ? raw.borders : defaults.borders
  const appScale =
    raw.appScale === undefined
      ? defaults.appScale
      : raw.appScaleVersion === APP_SCALE_VERSION
        ? sanitizeAppScale(raw.appScale)
        : migrateLegacyAppScale(raw.appScale, scaleFactor)
  const fontSize =
    typeof raw.fontSize === 'number' && raw.fontSize >= 10 && raw.fontSize <= 32
      ? Math.round(raw.fontSize)
      : defaults.fontSize
  const wordWrap = typeof raw.wordWrap === 'boolean' ? raw.wordWrap : defaults.wordWrap
  const autoSaveDelay =
    typeof raw.autoSaveDelay === 'number' && raw.autoSaveDelay >= 150 && raw.autoSaveDelay <= 3000
      ? Math.round(raw.autoSaveDelay)
      : defaults.autoSaveDelay
  const autoUpdate = typeof raw.autoUpdate === 'boolean' ? raw.autoUpdate : defaults.autoUpdate
  // Automatic updates always require checking, so the dependent switch stays on.
  const checkUpdates = autoUpdate
    ? true
    : typeof raw.checkUpdates === 'boolean'
      ? raw.checkUpdates
      : defaults.checkUpdates
  return {
    language,
    theme,
    highContrast,
    dynamicColors,
    accentColor,
    borders,
    appScale,
    fontSize,
    wordWrap,
    autoSaveDelay,
    autoUpdate,
    checkUpdates
  }
}

export async function getSettings(): Promise<Settings> {
  const dir = await resolveDataDir()
  const raw = await readJson<StoredSettings>(path.join(dir, SETTINGS_FILE), {})
  return sanitizeSettings(raw)
}

export function setSettings(patch: Partial<Settings>): Promise<Settings> {
  return enqueueMutation(async () => {
    const current = await getSettings()
    const next = sanitizeSettings({
      ...current,
      ...patch,
      appScaleVersion: APP_SCALE_VERSION
    })
    const dir = await resolveDataDir()
    await writeJson(path.join(dir, SETTINGS_FILE), {
      ...next,
      appScaleVersion: APP_SCALE_VERSION
    })
    return next
  })
}

function sanitizeRecent(raw: unknown): RecentProject[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter(
      (item): item is RecentProject =>
        !!item &&
        typeof item === 'object' &&
        typeof (item as RecentProject).path === 'string' &&
        typeof (item as RecentProject).name === 'string' &&
        typeof (item as RecentProject).openedAt === 'number'
    )
    .slice(0, MAX_RECENT)
}

export async function getRecentProjects(): Promise<RecentProject[]> {
  const dir = await resolveDataDir()
  return sanitizeRecent(await readJson(path.join(dir, RECENT_FILE), []))
}

export function touchRecentProject(project: RecentProject): Promise<RecentProject[]> {
  return enqueueMutation(async () => {
    const existing = await getRecentProjects()
    const next = [project, ...existing.filter((item) => item.path !== project.path)].slice(
      0,
      MAX_RECENT
    )
    const dir = await resolveDataDir()
    await writeJson(path.join(dir, RECENT_FILE), next)
    return next
  })
}

export function removeRecentProject(projectPath: string): Promise<RecentProject[]> {
  return enqueueMutation(async () => {
    const next = (await getRecentProjects()).filter((item) => item.path !== projectPath)
    const dir = await resolveDataDir()
    await writeJson(path.join(dir, RECENT_FILE), next)
    return next
  })
}

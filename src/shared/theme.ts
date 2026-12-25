import { Hct, SchemeTonalSpot, argbFromHex, hexFromArgb } from '@material/material-color-utilities'
import type { Settings } from './types'

/** Brand fallback and seed for the generated static tokens in tokens.css. */
export const DEFAULT_ACCENT_COLOR = '#215D8C'

/** Material 3 color roles emitted as `--md-sys-color-*` tokens. */
export const THEME_ROLES = [
  'primary',
  'onPrimary',
  'primaryContainer',
  'onPrimaryContainer',
  'secondary',
  'onSecondary',
  'secondaryContainer',
  'onSecondaryContainer',
  'tertiary',
  'onTertiary',
  'tertiaryContainer',
  'onTertiaryContainer',
  'error',
  'onError',
  'errorContainer',
  'onErrorContainer',
  'background',
  'onBackground',
  'surface',
  'onSurface',
  'surfaceVariant',
  'onSurfaceVariant',
  'surfaceDim',
  'surfaceBright',
  'surfaceContainerLowest',
  'surfaceContainerLow',
  'surfaceContainer',
  'surfaceContainerHigh',
  'surfaceContainerHighest',
  'outline',
  'outlineVariant',
  'inverseSurface',
  'inverseOnSurface',
  'inversePrimary',
  'shadow',
  'scrim'
] as const

export type ThemeRole = (typeof THEME_ROLES)[number]
export type ThemeScheme = Record<ThemeRole, string>

export interface ThemeSchemes {
  light: ThemeScheme
  dark: ThemeScheme
}

export interface WindowColors {
  background: string
  foreground: string
}

/** Preset seeds offered next to the native color picker in Settings. */
export const ACCENT_PRESETS = [
  { id: 'ocean', color: '#215D8C' },
  { id: 'teal', color: '#0F766E' },
  { id: 'green', color: '#2E7D32' },
  { id: 'purple', color: '#6750A4' },
  { id: 'amber', color: '#B45309' },
  { id: 'rose', color: '#B83B6B' }
] as const

const PREVIEW_ROLES: readonly [string, ThemeRole][] = [
  ['surface', 'surface'],
  ['primary-container', 'primaryContainer'],
  ['surface-container', 'surfaceContainer'],
  ['surface-container-low', 'surfaceContainerLow']
]

const schemeCache = new Map<string, ThemeSchemes>()

/** Material 3 maximum contrast level used by the high-contrast mode. */
export const HIGH_CONTRAST_LEVEL = 1

function kebab(value: string): string {
  return value.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)
}

/**
 * Accept `#rrggbb`, `rrggbb`, or an RGBA hex string returned by Electron's
 * `systemPreferences.getAccentColor()` and normalize it to `#rrggbb`.
 */
export function normalizeAccentColor(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const match = /^#?([0-9a-fA-F]{6})(?:[0-9a-fA-F]{2})?$/.exec(value.trim())
  if (!match) return null
  return `#${match[1].toLowerCase()}`
}

/** Pick the setting that seeds the active scheme: system accent or custom. */
export function resolveAccentColor(
  preferences: Pick<Settings, 'dynamicColors' | 'accentColor'>,
  systemAccent: string | null
): string {
  if (preferences.dynamicColors) {
    const system = normalizeAccentColor(systemAccent)
    if (system) return system
  }
  return normalizeAccentColor(preferences.accentColor) ?? DEFAULT_ACCENT_COLOR
}

/** Build both Material 3 Tonal Spot schemes from one source color. */
export function createThemeSchemes(
  seed: string | null = DEFAULT_ACCENT_COLOR,
  highContrast = false
): ThemeSchemes {
  const accent = normalizeAccentColor(seed) ?? normalizeAccentColor(DEFAULT_ACCENT_COLOR)!
  const cacheKey = `${accent}:${highContrast ? 'contrast' : 'normal'}`
  const cached = schemeCache.get(cacheKey)
  if (cached) return cached

  const source = Hct.fromInt(argbFromHex(accent))
  const contrastLevel = highContrast ? HIGH_CONTRAST_LEVEL : 0
  const lightScheme = new SchemeTonalSpot(source, false, contrastLevel)
  const darkScheme = new SchemeTonalSpot(source, true, contrastLevel)
  const light = {} as ThemeScheme
  const dark = {} as ThemeScheme
  for (const role of THEME_ROLES) {
    light[role] = hexFromArgb(lightScheme[role])
    dark[role] = hexFromArgb(darkScheme[role])
  }
  const schemes: ThemeSchemes = { light, dark }
  schemeCache.set(cacheKey, schemes)
  return schemes
}

/**
 * CSS custom properties for the active scheme. The inline values override the
 * static fallback blocks in tokens.css, including the `system` media query.
 * The theme picker swatches always show both generated schemes.
 */
export function themeVariables(schemes: ThemeSchemes, dark: boolean): Record<string, string> {
  const active = dark ? schemes.dark : schemes.light
  const variables: Record<string, string> = {}
  for (const role of THEME_ROLES) {
    variables[`--md-sys-color-${kebab(role)}`] = active[role]
  }
  for (const [label, role] of PREVIEW_ROLES) {
    variables[`--webyou-theme-preview-light-${label}`] = schemes.light[role]
    variables[`--webyou-theme-preview-dark-${label}`] = schemes.dark[role]
  }
  return variables
}

export function applyThemeVariables(
  target: { style: { setProperty(name: string, value: string): void } },
  schemes: ThemeSchemes,
  dark: boolean
): void {
  for (const [name, value] of Object.entries(themeVariables(schemes, dark))) {
    target.style.setProperty(name, value)
  }
}

/** Colors of the native window frame and title-bar overlay. */
export function windowColors(
  dark: boolean,
  accent?: string | null,
  highContrast = false
): WindowColors {
  const scheme = createThemeSchemes(accent, highContrast)[dark ? 'dark' : 'light']
  return { background: scheme.surface, foreground: scheme.onSurface }
}

/** Borders are always on in high-contrast mode and otherwise follow the setting. */
export function effectiveBorders(borders: boolean, highContrast: boolean): boolean {
  return highContrast || borders
}

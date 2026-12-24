import { normalizeAccentColor } from './theme'

/**
 * Pure parsers for desktop accent-color sources. They accept the formats
 * written by GTK themes, KDE, matugen/DankMaterialShell, and the XDG portal.
 */

function hexChannel(value: number): string {
  return value.toString(16).padStart(2, '0')
}

function fromChannels(channels: number[]): string | null {
  if (channels.length < 3) return null
  const clamped: number[] = []
  for (const channel of channels.slice(0, 3)) {
    if (!Number.isFinite(channel) || channel < 0 || channel > 255) return null
    clamped.push(Math.round(channel))
  }
  return normalizeAccentColor(`#${clamped.map(hexChannel).join('')}`)
}

/** Parse CSS colors, KDE `r,g,b` triples, or `#rrggbb[aa]` values. */
export function parseCssColorValue(raw: string): string | null {
  const value = raw.trim()
  if (!value || value.startsWith('@')) return null

  const direct = normalizeAccentColor(value)
  if (direct) return direct

  const shortHex = /^#([0-9a-fA-F]{3,4})$/.exec(value)
  if (shortHex) {
    const [r, g, b] = shortHex[1]
    return normalizeAccentColor(`#${r}${r}${g}${g}${b}${b}`)
  }

  const fn = /^rgba?\(\s*([^)]+)\)$/i.exec(value)
  if (fn) {
    const parts = fn[1]
      .replace(/\//g, ' ')
      .split(/[\s,]+/)
      .filter(Boolean)
    if (parts.length < 3) return null
    const channels = parts.slice(0, 3).map((part) => {
      if (part.endsWith('%')) {
        const percent = Number.parseFloat(part)
        return Number.isFinite(percent) ? (percent / 100) * 255 : Number.NaN
      }
      return Number.parseFloat(part)
    })
    return fromChannels(channels)
  }

  const decimal = /^(\d{1,3})\s*[,\s]\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})(?:\s*[,\s]\s*\d{1,3})?$/.exec(
    value
  )
  if (decimal) {
    return fromChannels(decimal.slice(1, 4).map((part) => Number.parseInt(part, 10)))
  }

  return null
}

/** Remove CSS comments before scanning declarations. */
export function stripCssComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '')
}

/** Collect GTK `@define-color name value;` declarations. */
export function parseCssColorDefinitions(css: string): Record<string, string> {
  const definitions: Record<string, string> = {}
  const clean = stripCssComments(css)
  for (const match of clean.matchAll(/@define-color\s+([A-Za-z0-9_-]+)\s+([^;]+);/g)) {
    definitions[match[1]] = match[2].trim()
  }
  return definitions
}

/** Resolve a CSS color that may reference other `@define-color` names. */
export function resolveCssColor(
  raw: string,
  definitions: Record<string, string>,
  depth = 0
): string | null {
  if (depth > 12) return null
  const value = raw.trim()
  if (value.startsWith('@')) {
    const next = definitions[value.slice(1).trim()]
    return next ? resolveCssColor(next, definitions, depth + 1) : null
  }
  return parseCssColorValue(value)
}

/** Pick the selected/accent color from GTK color definitions. */
export function resolveGtkAccent(definitions: Record<string, string>): string | null {
  for (const name of ['theme_selected_bg_color', 'accent_bg_color', 'accent_color']) {
    const value = definitions[name]
    if (!value) continue
    const color = resolveCssColor(value, definitions)
    if (color) return color
  }
  return null
}

/** Parse a DankMaterialShell/matugen `dank-colors.css` palette. */
export function parseDankAccentCss(css: string): string | null {
  const definitions = parseCssColorDefinitions(css)
  const value = definitions.accent_bg_color
  return value ? resolveCssColor(value, definitions) : null
}

/**
 * Parse the XDG portal `org.freedesktop.appearance accent-color` result from
 * `gdbus call` (`(<<(r, g, b)>>,)` or `(<(r, g, b)>,)`).
 */
export function parsePortalAccentOutput(output: string): string | null {
  // Skip numeric type tags such as `uint32` and only read the three channels.
  const numbers = output.match(/(?<![A-Za-z0-9_.-])-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g)
  if (!numbers || numbers.length !== 3) return null
  const values = numbers.map(Number)
  if (values.some((value) => !Number.isFinite(value) || value < 0 || value > 1)) return null
  return fromChannels(values.map((value) => value * 255))
}

export interface KdeColors {
  accentColor: string | null
  colorScheme: string | null
  focusColor: string | null
}

function parseIniSections(text: string): Map<string, Map<string, string>> {
  const sections = new Map<string, Map<string, string>>()
  let current = ''
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#') || line.startsWith(';')) continue
    if (line.startsWith('[') && line.endsWith(']')) {
      current = line.slice(1, -1).trim()
      if (!sections.has(current)) sections.set(current, new Map())
      continue
    }
    const index = line.indexOf('=')
    if (index <= 0) continue
    const key = line.slice(0, index).trim()
    const value = line.slice(index + 1).trim()
    let section = sections.get(current)
    if (!section) {
      section = new Map()
      sections.set(current, section)
    }
    section.set(key, value)
  }
  return sections
}

/** Parse KDE `kdeglobals` or a `.colors` scheme file. */
export function parseKdeColors(text: string): KdeColors {
  const sections = parseIniSections(text)
  const general = sections.get('General')
  const rawAccent = general?.get('AccentColor')
  const rawScheme = general?.get('ColorScheme')
  const accentColor = rawAccent ? parseCssColorValue(rawAccent) : null
  const colorScheme = rawScheme ? rawScheme.trim() || null : null

  let focusColor: string | null = null
  const windowSection = sections.get('Colors:Window')
  if (windowSection?.has('DecorationFocus')) {
    focusColor = parseCssColorValue(windowSection.get('DecorationFocus') ?? '')
  }
  if (!focusColor) {
    for (const section of sections.values()) {
      if (!section.has('DecorationFocus')) continue
      focusColor = parseCssColorValue(section.get('DecorationFocus') ?? '')
      if (focusColor) break
    }
  }
  if (!focusColor) {
    const selection = sections.get('Colors:Selection')
    if (selection?.has('BackgroundNormal')) {
      focusColor = parseCssColorValue(selection.get('BackgroundNormal') ?? '')
    }
  }

  return { accentColor, colorScheme, focusColor }
}

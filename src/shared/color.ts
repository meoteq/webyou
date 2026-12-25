export interface RgbColor {
  r: number
  g: number
  b: number
}

export interface HsvColor {
  h: number
  s: number
  v: number
}

const HEX_COLOR = /^#?([0-9a-fA-F]{6})$/

function clamp(value: number, min: number, max: number): number {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : min
}

function clampChannel(value: number): number {
  return Math.round(clamp(value, 0, 255))
}

/** Parse a `#rrggbb` / `rrggbb` color into integer RGB channels. */
export function parseHexColor(value: string): RgbColor | null {
  if (typeof value !== 'string') return null
  const match = HEX_COLOR.exec(value.trim())
  if (!match) return null
  const hex = match[1]
  return {
    r: Number.parseInt(hex.slice(0, 2), 16),
    g: Number.parseInt(hex.slice(2, 4), 16),
    b: Number.parseInt(hex.slice(4, 6), 16)
  }
}

export function rgbToHex(rgb: RgbColor): string {
  const channel = (value: number): string =>
    clampChannel(value).toString(16).padStart(2, '0')
  return `#${channel(rgb.r)}${channel(rgb.g)}${channel(rgb.b)}`
}

/** Convert RGB to HSV with hue in [0, 360), saturation/value in [0, 100]. */
export function rgbToHsv(rgb: RgbColor): HsvColor {
  const r = clampChannel(rgb.r) / 255
  const g = clampChannel(rgb.g) / 255
  const b = clampChannel(rgb.b) / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const delta = max - min

  let hue = 0
  if (delta !== 0) {
    if (max === r) hue = ((g - b) / delta) % 6
    else if (max === g) hue = (b - r) / delta + 2
    else hue = (r - g) / delta + 4
    hue *= 60
    if (hue < 0) hue += 360
  }

  return {
    h: hue,
    s: max === 0 ? 0 : (delta / max) * 100,
    v: max * 100
  }
}

/** Convert HSV back to rounded integer RGB channels. */
export function hsvToRgb(hsv: HsvColor): RgbColor {
  const rawHue = Number.isFinite(hsv.h) ? hsv.h : 0
  const hue = ((rawHue % 360) + 360) % 360
  const saturation = clamp(hsv.s, 0, 100) / 100
  const value = clamp(hsv.v, 0, 100) / 100
  const chroma = value * saturation
  const x = chroma * (1 - Math.abs(((hue / 60) % 2) - 1))
  const m = value - chroma
  const sector = Math.floor(hue / 60) % 6

  let rp = 0
  let gp = 0
  let bp = 0
  if (sector === 0) {
    rp = chroma
    gp = x
  } else if (sector === 1) {
    rp = x
    gp = chroma
  } else if (sector === 2) {
    gp = chroma
    bp = x
  } else if (sector === 3) {
    gp = x
    bp = chroma
  } else if (sector === 4) {
    rp = x
    bp = chroma
  } else {
    rp = chroma
    bp = x
  }

  return {
    r: Math.round((rp + m) * 255),
    g: Math.round((gp + m) * 255),
    b: Math.round((bp + m) * 255)
  }
}

export function hexToHsv(value: string): HsvColor | null {
  const rgb = parseHexColor(value)
  return rgb ? rgbToHsv(rgb) : null
}

/** Pick black or white text for a swatch using WCAG relative luminance. */
export function readableTextColor(rgb: RgbColor): '#000000' | '#ffffff' {
  const channel = (value: number): number => {
    const normalized = clampChannel(value) / 255
    return normalized <= 0.04045
      ? normalized / 12.92
      : ((normalized + 0.055) / 1.055) ** 2.4
  }
  const luminance =
    0.2126 * channel(rgb.r) + 0.7152 * channel(rgb.g) + 0.0722 * channel(rgb.b)
  return luminance > 0.179 ? '#000000' : '#ffffff'
}

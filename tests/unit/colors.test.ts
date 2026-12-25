import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  hexToHsv,
  hsvToRgb,
  parseHexColor,
  readableTextColor,
  rgbToHex,
  rgbToHsv
} from '../../src/shared/color'

function read(relativePath: string): string {
  return readFileSync(new URL(relativePath, import.meta.url), 'utf8')
}

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
}

describe('color literals', () => {
  it('keeps app.css free of hardcoded hex colors', () => {
    const css = stripComments(read('../../src/renderer/src/styles/app.css'))
    expect(css.match(/#[0-9a-fA-F]{3,8}\b/g)).toBeNull()
  })

  it('keeps the code editor free of encoded hex colors', () => {
    const source = stripComments(
      read('../../src/renderer/src/editor/CodeEditor.tsx')
    )
    expect(source.match(/#[0-9a-fA-F]{3,8}\b/g)).toBeNull()
    expect(source.match(/%23[0-9a-fA-F]{6}/gi)).toBeNull()
  })

  it('keeps the static PHP fallback page free of hardcoded colors', () => {
    const source = stripComments(read('../../src/main/php-server/index.ts'))
    expect(source.match(/#[0-9a-fA-F]{3,8}\b/g)).toBeNull()
  })
})

describe('color picker conversions', () => {
  it('parses and formats six-digit hex colors with channel clamping', () => {
    expect(parseHexColor('#6750A4')).toEqual({ r: 103, g: 80, b: 164 })
    expect(parseHexColor('0f766e')).toEqual({ r: 15, g: 118, b: 110 })
    expect(parseHexColor('#fff')).toBeNull()
    expect(parseHexColor('not-a-color')).toBeNull()
    expect(rgbToHex({ r: 15, g: 118, b: 110 })).toBe('#0f766e')
    expect(rgbToHex({ r: 300, g: -10, b: 12.6 })).toBe('#ff000d')
  })

  it('round-trips RGB through HSV for primary, neutral, and boundary colors', () => {
    for (const color of ['#6750a4', '#0f766e', '#ffffff', '#000000', '#ff0000', '#00ff00', '#0000ff', '#808080']) {
      const rgb = parseHexColor(color)
      expect(rgb).not.toBeNull()
      expect(rgbToHex(hsvToRgb(rgbToHsv(rgb!)))).toBe(color)
      expect(rgbToHex(hsvToRgb(hexToHsv(color)!))).toBe(color)
    }
    expect(hexToHsv('#ff0000')).toEqual({ h: 0, s: 100, v: 100 })
    expect(hsvToRgb({ h: 120, s: 100, v: 100 })).toEqual({ r: 0, g: 255, b: 0 })
    expect(hsvToRgb({ h: 240, s: 100, v: 100 })).toEqual({ r: 0, g: 0, b: 255 })
    expect(hsvToRgb({ h: 360, s: 100, v: 100 })).toEqual({ r: 255, g: 0, b: 0 })
  })

  it('chooses readable preview text for light and dark swatches', () => {
    expect(readableTextColor({ r: 255, g: 255, b: 255 })).toBe('#000000')
    expect(readableTextColor({ r: 0, g: 0, b: 0 })).toBe('#ffffff')
    expect(readableTextColor({ r: 15, g: 118, b: 110 })).toBe('#ffffff')
  })
})

describe('shape tokens', () => {
  it('keeps app.css corner radii on the M3 shape scale or documented morph halves', () => {
    const css = stripComments(read('../../src/renderer/src/styles/app.css'))
    const radii = Array.from(
      css.matchAll(/border(?:-[a-z]+)?-radius:\s*([^;]+);/g),
      (match) => match[1].replace(/\s+/g, ' ').trim()
    )
    expect(radii.length).toBeGreaterThan(0)
    for (const radius of radii) {
      const pieces = radius
        .replace(/calc\(var\(--md-(?:button|icon-button)-height\) \/ 2\)/g, 'SHAPE')
        .replace(/calc\(var\(--md-switch-track-height\) \/ 2\)/g, 'SHAPE')
        .replace(/calc\(var\(--md-sys-shape-xs\) \/ 2\)/g, 'SHAPE')
        .replace(
          /var\(--md-sys-shape-(?:none|xs|sm|md|lg|xl|xxl|3xl|4xl|full)\)/g,
          'SHAPE'
        )
        .replace(/\binherit\b/g, 'SHAPE')
      expect(pieces, `unexpected corner radius: ${radius}`).toMatch(
        /^(?:SHAPE\s*){1,4}$/
      )
    }
  })

  it('keeps the code editor corner radii on the M3 shape scale', () => {
    const source = stripComments(
      read('../../src/renderer/src/editor/CodeEditor.tsx')
    )
    const radii = Array.from(
      source.matchAll(/borderRadius:\s*'([^']+)'/g),
      (match) => match[1]
    ).filter((value) => !value.startsWith('var(--md-sys-shape-'))
    expect(radii).toEqual([])
  })
})

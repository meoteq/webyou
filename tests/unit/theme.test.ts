import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { windowColors } from '../../src/shared/theme'

const tokensCss = readFileSync(
  new URL('../../src/renderer/src/styles/tokens.css', import.meta.url),
  'utf8'
)
const appCss = readFileSync(
  new URL('../../src/renderer/src/styles/app.css', import.meta.url),
  'utf8'
)

function stripCssComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '')
}

function declarations(css: string, property: string): string[] {
  const pattern = new RegExp(`(?:^|[;{\\s])${property}\\s*:\\s*([^;{}]+);`, 'g')
  return Array.from(css.matchAll(pattern), (match) => match[1].replace(/\s+/g, ' ').trim())
}

function parseBlock(css: string, opening: string): Record<string, string> {
  const lines = css.split('\n')
  const start = lines.findIndex((line) => line === opening)
  if (start === -1) throw new Error(`Missing block: ${opening}`)
  const end = lines.indexOf('}', start)
  if (end === -1) throw new Error(`Unclosed block: ${opening}`)
  const tokens: Record<string, string> = {}
  for (const match of lines.slice(start + 1, end).join('\n').matchAll(/(--[\w-]+):\s*([^;]+);/g)) {
    tokens[match[1]] = match[2].trim()
  }
  return tokens
}

function hexToRgb(hex: string): [number, number, number] {
  const value = hex.slice(1)
  return [
    Number.parseInt(value.slice(0, 2), 16),
    Number.parseInt(value.slice(2, 4), 16),
    Number.parseInt(value.slice(4, 6), 16)
  ]
}

function luminance([r, g, b]: [number, number, number]): number {
  const channel = (value: number): number => {
    const normalized = value / 255
    return normalized <= 0.04045
      ? normalized / 12.92
      : ((normalized + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
}

function contrast(foreground: string, background: string): number {
  const a = luminance(hexToRgb(foreground))
  const b = luminance(hexToRgb(background))
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
}

const light = parseBlock(tokensCss, ':root {')
const dark = parseBlock(tokensCss, "[data-theme='dark'] {")

describe('windowColors', () => {
  it('matches the light surface tokens', () => {
    expect(windowColors(false)).toEqual({
      background: light['--md-sys-color-surface'],
      foreground: light['--md-sys-color-on-surface']
    })
  })

  it('matches the dark surface tokens', () => {
    expect(windowColors(true)).toEqual({
      background: dark['--md-sys-color-surface'],
      foreground: dark['--md-sys-color-on-surface']
    })
  })
})

describe('custom semantic color roles', () => {
  const pairs: Array<[string, string, number]> = [
    ['--webyou-color-success', '--md-sys-color-surface', 4.5],
    ['--webyou-color-success', '--md-sys-color-surface-container-high', 4.5],
    ['--webyou-color-on-success', '--webyou-color-success', 4.5],
    ['--webyou-color-on-success-container', '--webyou-color-success-container', 4.5],
    ['--webyou-color-success', '--webyou-color-success-container', 3],
    ['--webyou-color-warning', '--md-sys-color-surface', 4.5],
    ['--webyou-color-warning', '--md-sys-color-surface-container-high', 4.5],
    ['--webyou-color-on-warning', '--webyou-color-warning', 4.5],
    ['--webyou-color-on-warning-container', '--webyou-color-warning-container', 4.5],
    ['--webyou-color-warning', '--webyou-color-warning-container', 3],
    ['--webyou-color-inverse-error', '--md-sys-color-inverse-surface', 4.5]
  ]

  for (const [foreground, background, minimum] of pairs) {
    it(`keeps ${foreground} on ${background} readable in both themes`, () => {
      expect(contrast(light[foreground], light[background])).toBeGreaterThanOrEqual(minimum)
      expect(contrast(dark[foreground], dark[background])).toBeGreaterThanOrEqual(minimum)
    })
  }
})

describe('standard Material color role pairs', () => {
  const surfaces = [
    'surface',
    'surface-container-lowest',
    'surface-container-low',
    'surface-container',
    'surface-container-high',
    'surface-container-highest'
  ]
  const textPairs: Array<[string, string]> = [
    ['on-primary', 'primary'],
    ['on-primary-container', 'primary-container'],
    ['on-secondary', 'secondary'],
    ['on-secondary-container', 'secondary-container'],
    ['on-tertiary', 'tertiary'],
    ['on-tertiary-container', 'tertiary-container'],
    ['on-error', 'error'],
    ['on-error-container', 'error-container'],
    ['on-background', 'background'],
    ['inverse-on-surface', 'inverse-surface'],
    ['inverse-primary', 'inverse-surface'],
    ['on-surface-variant', 'surface-variant'],
    ['primary', 'surface-container'],
    ['primary', 'surface-container-high'],
    ['primary', 'surface-container-highest'],
    ['primary', 'surface-container-lowest'],
    ['secondary', 'surface'],
    ['secondary', 'surface-container-lowest'],
    ['tertiary', 'surface'],
    ['tertiary', 'surface-container-lowest'],
    ['error', 'surface'],
    ['error', 'surface-container-low'],
    ['error', 'surface-container-high'],
    ...surfaces.flatMap((surface): Array<[string, string]> => [
      ['on-surface', surface],
      ['on-surface-variant', surface]
    ])
  ]

  for (const [foreground, background] of textPairs) {
    it(`keeps ${foreground} on ${background} readable in both themes`, () => {
      const fg = `--md-sys-color-${foreground}`
      const bg = `--md-sys-color-${background}`
      expect(contrast(light[fg], light[bg])).toBeGreaterThanOrEqual(4.5)
      expect(contrast(dark[fg], dark[bg])).toBeGreaterThanOrEqual(4.5)
    })
  }

  it('keeps outline boundaries at 3:1 on every surface', () => {
    for (const surface of surfaces) {
      const fg = '--md-sys-color-outline'
      const bg = `--md-sys-color-${surface}`
      expect(contrast(light[fg], light[bg])).toBeGreaterThanOrEqual(3)
      expect(contrast(dark[fg], dark[bg])).toBeGreaterThanOrEqual(3)
    }
  })

  it('keeps editor syntax tokens readable on search/selection containers', () => {
    const tokens = ['on-surface', 'on-surface-variant', 'primary', 'secondary', 'tertiary', 'error']
    const containers = ['primary-container', 'secondary-container', 'tertiary-container']
    for (const token of tokens) {
      for (const container of containers) {
        const fg = `--md-sys-color-${token}`
        const bg = `--md-sys-color-${container}`
        expect(contrast(light[fg], light[bg])).toBeGreaterThanOrEqual(4.5)
        expect(contrast(dark[fg], dark[bg])).toBeGreaterThanOrEqual(4.5)
      }
    }
  })
})

describe('motion tokens', () => {
  it('uses the published M3 Expressive web motion fallbacks', () => {
    expect(light['--md-sys-motion-spatial-default']).toBe(
      '500ms cubic-bezier(0.38, 1.21, 0.22, 1)'
    )
    expect(light['--md-sys-motion-spatial-fast']).toBe(
      '350ms cubic-bezier(0.42, 1.67, 0.21, 0.9)'
    )
    expect(light['--md-sys-motion-spatial-slow']).toBe(
      '650ms cubic-bezier(0.39, 1.29, 0.35, 0.98)'
    )
    expect(light['--md-sys-motion-effects-fast']).toBe(
      '150ms cubic-bezier(0.31, 0.94, 0.34, 1)'
    )
    expect(light['--md-sys-motion-effects-default']).toBe(
      '200ms cubic-bezier(0.34, 0.8, 0.34, 1)'
    )
    expect(light['--md-sys-motion-effects-slow']).toBe(
      '300ms cubic-bezier(0.34, 0.88, 0.34, 1)'
    )
  })

  it('keeps transitions on M3 motion tokens with spatial and effects separated', () => {
    const css = stripCssComments(appCss)
    const geometric = new Set(['transform', 'width', 'height', 'border-radius', 'font-size'])
    const effectful = new Set([
      'opacity',
      'color',
      'background-color',
      'border-color',
      'box-shadow',
      'fill',
      'stroke'
    ])
    const transitions = declarations(css, 'transition')
    expect(transitions.length).toBeGreaterThan(0)
    for (const transition of transitions) {
      for (const part of transition.split(',').map((item) => item.trim())) {
        const match = /^([a-z-]+)\s+var\(--md-sys-motion-(spatial|effects)-(fast|default|slow)\)$/.exec(
          part
        )
        expect(match, `unexpected transition: ${part}`).not.toBeNull()
        if (!match) continue
        const [, property, kind] = match
        if (geometric.has(property)) expect(kind).toBe('spatial')
        if (effectful.has(property)) expect(kind).toBe('effects')
      }
    }
    for (const delay of declarations(css, 'transition-delay')) {
      expect(delay).toMatch(/^var\(--[\w-]+\)$/)
    }
  })

  it('keeps animations on M3 motion tokens and separates fades from movement', () => {
    const css = stripCssComments(appCss)
    const keyframes = new Map<string, Set<string>>()
    for (const match of css.matchAll(/@keyframes\s+([\w-]+)\s*\{([\s\S]*?)\n\}/g)) {
      const properties = new Set(
        Array.from(match[2].matchAll(/([a-z-]+)\s*:/g), (property) => property[1])
      )
      keyframes.set(match[1], properties)
    }
    const seen = new Set<string>()
    for (const animation of declarations(css, 'animation')) {
      if (animation === 'none') continue
      for (const part of animation.split(',').map((item) => item.trim())) {
        const match = /\b([a-z][\w-]+)\s+var\(--md-sys-motion-(spatial|effects)-(fast|default|slow)\)/.exec(
          part
        )
        expect(match, `unexpected animation: ${part}`).not.toBeNull()
        if (!match) continue
        const [, name, kind] = match
        seen.add(name)
        const properties = keyframes.get(name)
        expect(properties, `missing keyframes: ${name}`).toBeDefined()
        if (!properties) continue
        if (properties.has('opacity')) {
          expect(kind).toBe('effects')
          expect(properties.has('transform')).toBe(false)
        } else {
          expect(kind).toBe('spatial')
        }
      }
    }
    expect(seen).toContain('fade-in')
    expect(seen).toContain('fade-out')
    expect(seen).toContain('dialog-move-in')
    expect(seen).toContain('menu-move-out')
    expect(seen).toContain('snackbar-move-in')
  })
})

describe('theme preview tokens', () => {
  it('mirrors the generated light and dark roles', () => {
    for (const role of [
      'surface',
      'primary-container',
      'surface-container',
      'surface-container-low'
    ]) {
      expect(light[`--webyou-theme-preview-light-${role}`]).toBe(
        light[`--md-sys-color-${role}`]
      )
      expect(light[`--webyou-theme-preview-dark-${role}`]).toBe(
        dark[`--md-sys-color-${role}`]
      )
    }
  })
})

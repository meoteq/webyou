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
const codeEditorTsx = readFileSync(
  new URL('../../src/renderer/src/editor/CodeEditor.tsx', import.meta.url),
  'utf8'
)
const fileTreeTsx = readFileSync(
  new URL('../../src/renderer/src/files/FileTree.tsx', import.meta.url),
  'utf8'
)

function stripCssComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '')
}

function declarations(css: string, property: string): string[] {
  const pattern = new RegExp(`(?:^|[;{\\s])${property}\\s*:\\s*([^;{}]+);`, 'g')
  return Array.from(css.matchAll(pattern), (match) =>
    match[1]
      .replace(/\s+/g, ' ')
      .replace(/\s*!important$/, '')
      .trim()
  )
}

function splitTopLevel(value: string): string[] {
  const parts: string[] = []
  let depth = 0
  let start = 0
  for (let index = 0; index < value.length; index += 1) {
    const char = value[index]
    if (char === '(') depth += 1
    else if (char === ')') depth -= 1
    else if (char === ',' && depth === 0) {
      parts.push(value.slice(start, index).trim())
      start = index + 1
    }
  }
  parts.push(value.slice(start).trim())
  return parts
}

function ruleBodies(css: string): string[] {
  return Array.from(css.matchAll(/\{([^{}]*)\}/g), (match) => match[1])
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
const appRoot = parseBlock(appCss, ':root {')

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
  it('uses the published M3 web motion tokens and app composites', () => {
    const durations: Record<string, string> = {
      short1: '50ms',
      short2: '100ms',
      short3: '150ms',
      short4: '200ms',
      medium1: '250ms',
      medium2: '300ms',
      medium3: '350ms',
      medium4: '400ms',
      long1: '450ms',
      long2: '500ms',
      long3: '550ms',
      long4: '600ms',
      'extra-long1': '700ms',
      'extra-long2': '800ms',
      'extra-long3': '900ms',
      'extra-long4': '1000ms'
    }
    for (const [name, value] of Object.entries(durations)) {
      expect(light[`--md-sys-motion-duration-${name}`], name).toBe(value)
    }
    const easings = {
      standard: 'cubic-bezier(0.2, 0, 0, 1)',
      'standard-accelerate': 'cubic-bezier(0.3, 0, 1, 1)',
      'standard-decelerate': 'cubic-bezier(0, 0, 0, 1)',
      emphasized: 'cubic-bezier(0.2, 0, 0, 1)',
      'emphasized-accelerate': 'cubic-bezier(0.3, 0, 0.8, 0.15)',
      'emphasized-decelerate': 'cubic-bezier(0.05, 0.7, 0.1, 1)',
      legacy: 'cubic-bezier(0.4, 0, 0.2, 1)',
      'legacy-accelerate': 'cubic-bezier(0.4, 0, 1, 1)',
      'legacy-decelerate': 'cubic-bezier(0, 0, 0.2, 1)',
      linear: 'cubic-bezier(0, 0, 1, 1)'
    }
    for (const [name, value] of Object.entries(easings)) {
      expect(light[`--md-sys-motion-easing-${name}`], name).toBe(value)
    }
    const springs: Record<string, [string, string]> = {
      'default-spatial': ['0.9', '700'],
      'fast-spatial': ['0.9', '1400'],
      'slow-spatial': ['0.9', '300'],
      'default-effects': ['1', '1600'],
      'fast-effects': ['1', '3800'],
      'slow-effects': ['1', '800']
    }
    for (const [name, [damping, stiffness]] of Object.entries(springs)) {
      expect(light[`--md-sys-motion-spring-${name}-damping`], `${name} damping`).toBe(damping)
      expect(light[`--md-sys-motion-spring-${name}-stiffness`], `${name} stiffness`).toBe(
        stiffness
      )
    }

    expect(appRoot['--webyou-motion-morph']).toBe(
      '350ms cubic-bezier(0.42, 1.67, 0.21, 0.9)'
    )
    expect(appRoot['--webyou-motion-switch']).toBe(
      '75ms cubic-bezier(0.4, 0, 0.2, 1)'
    )
    expect(appRoot['--webyou-motion-spinner-cycle']).toBe('6000ms')
  })

  it('keeps transitions on M3 duration/easing tokens with documented composites', () => {
    const css = stripCssComments(appCss)
    expect(css).not.toMatch(/--md-sys-motion-(?:spatial|effects)-/)
    const compositeProperties: Record<string, Set<string>> = {
      'var(--webyou-motion-morph)': new Set(['border-radius']),
      'var(--webyou-motion-switch)': new Set(['background-color', 'border-color', 'left', 'clip-path'])
    }
    const transitions = declarations(css, 'transition')
    expect(transitions.length).toBeGreaterThan(0)
    for (const transition of transitions) {
      if (transition === 'none') continue
      for (const part of splitTopLevel(transition)) {
        const match =
          /^([a-z-]+)\s+(var\(--md-sys-motion-duration-[\w-]+\)\s+var\(--md-sys-motion-easing-[\w-]+\)|var\(--webyou-motion-[\w-]+\))$/.exec(
            part
          )
        expect(match, `unexpected transition: ${part}`).not.toBeNull()
        if (!match) continue
        const [, property, timing] = match
        if (timing.startsWith('var(--webyou-motion-')) {
          expect(
            compositeProperties[timing]?.has(property),
            `unexpected composite transition: ${part}`
          ).toBe(true)
        }
      }
    }
    for (const delay of declarations(css, 'transition-delay')) {
      expect(delay).toMatch(/^(?:0ms|var\(--[\w-]+\))$/)
    }
  })

  it('keeps animations on M3 motion tokens without vertical squash reveals', () => {
    const css = stripCssComments(appCss)
    const keyframes = new Map<string, Set<string>>()
    for (const match of css.matchAll(/@keyframes\s+([\w-]+)\s*\{([\s\S]*?)\n\}/g)) {
      const properties = new Set(
        Array.from(match[2].matchAll(/([a-z-]+)\s*:/g), (property) => property[1])
      )
      keyframes.set(match[1], properties)
    }
    const animationPart =
      /^([a-z][\w-]*)\s+(var\(--md-sys-motion-duration-[\w-]+\)|var\(--webyou-motion-spinner-cycle\))\s+var\(--md-sys-motion-easing-[\w-]+\)(?:\s+(infinite))?(?:\s+(both))?$/
    const seen = new Set<string>()
    const animated = declarations(css, 'animation')
    expect(animated.length).toBeGreaterThan(0)
    for (const animation of animated) {
      if (animation === 'none') continue
      for (const part of splitTopLevel(animation)) {
        const match = animationPart.exec(part)
        expect(match, `unexpected animation: ${part}`).not.toBeNull()
        if (!match) continue
        const [, name, timing, iteration] = match
        seen.add(name)
        const properties = keyframes.get(name)
        expect(properties, `missing keyframes: ${name}`).toBeDefined()
        if (!properties) continue
        if (name.startsWith('spinner-')) {
          expect(timing).toContain('--webyou-motion-spinner-cycle')
          expect(iteration).toBe('infinite')
        }
        expect(properties.has('height') || properties.has('scaleY'), name).toBe(false)
      }
    }
    for (const name of [
      'fade-in',
      'fade-out',
      'dialog-move-in',
      'dialog-move-out',
      'menu-move-in',
      'menu-move-out',
      'snackbar-move-in',
      'snackbar-move-out',
      'hero-window-move',
      'spinner-rotate',
      'spinner-rotate-extra',
      'spinner-progress',
      'wavy-shift'
    ]) {
      expect(seen, name).toContain(name)
      expect(keyframes.has(name), `missing keyframes: ${name}`).toBe(true)
    }
  })

  it('styles scrollbars with semantic roles and constant state geometry', () => {
    const css = stripCssComments(appCss)
    const thumb = /::-webkit-scrollbar-thumb\s*\{([^}]*)\}/.exec(css)?.[1] ?? ''
    const activeState =
      /::-webkit-scrollbar-thumb:hover,\s*::-webkit-scrollbar-thumb:active\s*\{([^}]*)\}/.exec(
        css
      )?.[1] ?? ''
    expect(thumb).toContain('var(--md-sys-color-outline)')
    expect(thumb).toMatch(/border:\s*3px solid transparent/)
    expect(activeState).toContain('var(--md-sys-color-primary)')
    expect(activeState).toMatch(/border:\s*3px solid transparent/)
    expect(activeState).not.toMatch(/border:\s*2px/)
  })

  it('exposes reduced-motion fallbacks for wavy progress and group squeeze', () => {
    const css = stripCssComments(appCss)
    expect(css).toMatch(
      /@media \(prefers-reduced-motion: reduce\)[\s\S]*\.md-wavy-progress__wave\s*\{[^}]*animation:\s*none !important;[^}]*stroke-dasharray:\s*none;/
    )
    expect(css).toMatch(
      /@media \(prefers-reduced-motion: reduce\)[\s\S]*\.segmented__button\s*\{[^}]*transform:\s*none !important;/
    )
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

describe('M3 Expressive typography', () => {
  it('declares UI typography through complete M3 role tokens', () => {
    const css = stripCssComments(appCss)
    for (const property of ['font-size', 'line-height', 'font-weight', 'letter-spacing']) {
      const values = declarations(css, property)
      expect(values.length, `missing ${property}`).toBeGreaterThan(0)
      for (const value of values) {
        expect(value, `${property}: ${value}`).toMatch(
          /^var\(--md-sys-typescale-[a-z-]+\)$/
        )
      }
    }

    const roleSize = /font-size\s*:\s*var\(--md-sys-typescale-([a-z-]+)-size\)/
    for (const body of ruleBodies(css)) {
      const size = roleSize.exec(body)
      if (!size) continue
      const role = size[1]
      expect(body, `${role} line-height`).toMatch(
        new RegExp(`line-height\\s*:\\s*var\\(--md-sys-typescale-${role}-line\\)`)
      )
      expect(body, `${role} weight`).toMatch(
        new RegExp(
          `font-weight\\s*:\\s*var\\(--md-sys-typescale-(?:emphasized-)?${role}-weight\\)`
        )
      )
      expect(body, `${role} tracking`).toMatch(
        new RegExp(`letter-spacing\\s*:\\s*var\\(--md-sys-typescale-${role}-tracking\\)`)
      )
    }
  })

  it('resolves every typography token used by the app', () => {
    const css = stripCssComments(appCss)
    for (const match of css.matchAll(/var\((--md-sys-typescale-[\w-]+)\)/g)) {
      expect(light[match[1]], `missing token ${match[1]}`).toBeDefined()
    }
  })

  it('keeps emphasized weights heavier than their base roles', () => {
    const emphasized = Object.entries(light).filter(
      ([key]) => key.startsWith('--md-sys-typescale-emphasized-') && key.endsWith('-weight')
    )
    expect(emphasized.length).toBeGreaterThan(0)
    for (const [key, value] of emphasized) {
      const role = key.slice('--md-sys-typescale-emphasized-'.length, -'-weight'.length)
      const base = light[`--md-sys-typescale-${role}-weight`]
      expect(base, `missing base role ${role}`).toBeDefined()
      expect(Number(value), `${key} must be heavier than ${role}`).toBeGreaterThan(Number(base))
    }
    for (const role of [
      'headline-small',
      'title-large',
      'title-medium',
      'title-small',
      'label-large',
      'label-medium',
      'label-small'
    ]) {
      expect(light[`--md-sys-typescale-emphasized-${role}-weight`], role).toBeDefined()
    }
  })

  it('matches emphasized weight tokens to the same role size', () => {
    const css = stripCssComments(appCss)
    const roleSize = /font-size\s*:\s*var\(--md-sys-typescale-([a-z-]+)-size\)/
    const emphasizedWeight =
      /font-weight\s*:\s*var\(--md-sys-typescale-emphasized-([a-z-]+)-weight\)/
    for (const body of ruleBodies(css)) {
      const weight = emphasizedWeight.exec(body)
      if (!weight) continue
      const size = roleSize.exec(body)
      expect(size, 'emphasized weight without a role size').not.toBeNull()
      if (size) expect(weight[1]).toBe(size[1])
    }
  })
})

describe('spacing system', () => {
  it('defines the documented app spacing scale', () => {
    expect(
      Array.from({ length: 10 }, (_, index) => appRoot[`--webyou-space-${index + 1}`])
    ).toEqual(['2px', '4px', '8px', '12px', '16px', '20px', '24px', '32px', '40px', '48px'])
  })

  it('uses only spacing tokens, zero, or auto for padding, margin, and gap', () => {
    const css = stripCssComments(appCss)
    const properties = [
      'padding',
      'padding-top',
      'padding-right',
      'padding-bottom',
      'padding-left',
      'margin',
      'margin-top',
      'margin-right',
      'margin-bottom',
      'margin-left',
      'gap',
      'row-gap',
      'column-gap'
    ]
    const declarationsToCheck = properties.flatMap((property) =>
      declarations(css, property).map((value) => [property, value] as const)
    )
    expect(declarationsToCheck.length).toBeGreaterThan(100)

    for (const [property, value] of declarationsToCheck) {
      const sanitized = value
        .replace(/calc\(var\(--webyou-space-[1-9]\) \* -1\)/g, 'TOKEN')
        .replace(/calc\(var\(--md-sys-space-\d+\) \* -1\)/g, 'TOKEN')
        .replace(
          /calc\(var\(--webyou-space-[1-9]\) \+ var\(--tree-depth, 0\) \* var\(--webyou-tree-indent\)\)/g,
          'TOKEN'
        )
        .replace(/var\(--webyou-space-(?:10|[1-9])\)/g, 'TOKEN')
        .replace(
          /var\(--md-sys-space-(?:0|25|50|75|100|125|150|175|200|250|300|400|450|500|600|700|800|900)\)/g,
          'TOKEN'
        )
        .replace(/var\(--webyou-window-controls-inset\)/g, 'TOKEN')
        .replace(/var\(--webyou-editor-scroll-tail\)/g, 'TOKEN')
        .replace(/var\(--md-slider-thumb-offset\)/g, 'TOKEN')
      for (const part of sanitized.split(/\s+/)) {
        expect(['TOKEN', '0', 'auto'], `${property}: ${value}`).toContain(part)
      }
    }
  })

  it('defines every referenced spacing token and the tree indent constant', () => {
    const css = stripCssComments(appCss)
    for (const match of css.matchAll(/var\((--webyou-space-\d+)\)/g)) {
      expect(appRoot[match[1]], `missing token ${match[1]}`).toBeDefined()
    }
    expect(appRoot['--webyou-tree-indent']).toBe('12px')
    expect(appRoot['--webyou-editor-scroll-tail']).toBe('80px')
    expect(appRoot['--webyou-window-controls-inset']).toBe('152px')
  })

  it('drives file-tree indentation from the spacing constant', () => {
    expect(appCss).toMatch(
      /\.tree-row\s*\{[^}]*padding-left:\s*calc\(var\(--webyou-space-3\) \+ var\(--tree-depth, 0\) \* var\(--webyou-tree-indent\)\);/
    )
    expect(fileTreeTsx).not.toContain('paddingLeft')
    expect(fileTreeTsx).toContain("'--tree-depth': depth")
  })
})

describe('CodeMirror chrome', () => {
  it('keeps UI typography and spacing on M3 tokens', () => {
    const properties = [
      'padding',
      'paddingLeft',
      'paddingRight',
      'paddingTop',
      'paddingBottom',
      'margin',
      'marginLeft',
      'marginRight',
      'marginTop',
      'marginBottom',
      'gap',
      'fontSize'
    ]
    for (const match of codeEditorTsx.matchAll(
      /(padding|paddingLeft|paddingRight|paddingTop|paddingBottom|margin|marginLeft|marginRight|marginTop|marginBottom|gap|fontSize)\s*:\s*'([^']+)'/g
    )) {
      expect(properties).toContain(match[1])
      expect(match[2], `${match[1]}: ${match[2]}`).not.toMatch(/\d+px/)
      expect(
        match[2] === '0' || match[2] === 'auto' || match[2].includes('var(--'),
        `${match[1]}: ${match[2]}`
      ).toBe(true)
    }

    expect(codeEditorTsx).toContain(
      "'--editor-font-size': `${settings.fontSize}px`"
    )
  })
})

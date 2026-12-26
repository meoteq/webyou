import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '../../src/shared/types'
import { MOTION_SPRINGS, motionSpringTokens } from '../../scripts/motion-springs.mjs'
import {
  DEFAULT_ACCENT_COLOR,
  HIGH_CONTRAST_LEVEL,
  THEME_ROLES,
  createThemeSchemes,
  effectiveBorders,
  normalizeAccentColor,
  resolveAccentColor,
  themeVariables,
  windowColors
} from '../../src/shared/theme'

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
const fieldTsx = readFileSync(
  new URL('../../src/renderer/src/components/Field.tsx', import.meta.url),
  'utf8'
)
const appContextTsx = readFileSync(
  new URL('../../src/renderer/src/state/AppContext.tsx', import.meta.url),
  'utf8'
)
const preloadTs = readFileSync(
  new URL('../../src/preload/index.ts', import.meta.url),
  'utf8'
)
const tooltipTsx = readFileSync(
  new URL('../../src/renderer/src/components/Tooltip.tsx', import.meta.url),
  'utf8'
)
const buttonTsx = readFileSync(
  new URL('../../src/renderer/src/components/Button.tsx', import.meta.url),
  'utf8'
)
const segmentedTsx = readFileSync(
  new URL('../../src/renderer/src/components/Segmented.tsx', import.meta.url),
  'utf8'
)
const editorPaneTsx = readFileSync(
  new URL('../../src/renderer/src/editor/EditorPane.tsx', import.meta.url),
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

function linearStops(easing: string): number[] {
  const match = /^linear\((.+)\)$/.exec(easing)
  if (!match) throw new Error(`not a linear() easing: ${easing}`)
  return match[1].split(',').map((stop) => Number.parseFloat(stop.trim().split(/\s+/)[0]))
}

const light = parseBlock(tokensCss, ':root {')
const dark = parseBlock(tokensCss, "[data-theme='dark'] {")
const appRoot = parseBlock(appCss, ':root {')


describe('dynamic colors', () => {
  it('matches the generated fallback tokens for the default accent', () => {
    const schemes = createThemeSchemes(DEFAULT_ACCENT_COLOR)
    const lightVars = themeVariables(schemes, false)
    const darkVars = themeVariables(schemes, true)
    for (const role of THEME_ROLES) {
      const name = `--md-sys-color-${role.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`
      expect(light[name], `light ${role}`).toBe(lightVars[name])
      expect(dark[name], `dark ${role}`).toBe(darkVars[name])
    }
  })

  it('normalizes system and picker accent colors', () => {
    expect(normalizeAccentColor('#215D8C')).toBe('#215d8c')
    expect(normalizeAccentColor('3584e4ff')).toBe('#3584e4')
    expect(normalizeAccentColor('#6750A4AA')).toBe('#6750a4')
    expect(normalizeAccentColor('not-a-color')).toBeNull()
    expect(normalizeAccentColor('')).toBeNull()
    expect(normalizeAccentColor(null)).toBeNull()
  })

  it('uses the system accent only when dynamic colors are enabled', () => {
    const settings = { dynamicColors: true, accentColor: '#6750A4' }
    expect(resolveAccentColor(settings, '3584e4ff')).toBe('#3584e4')
    expect(resolveAccentColor({ ...settings, dynamicColors: false }, '3584e4ff')).toBe('#6750a4')
    expect(resolveAccentColor(settings, null)).toBe('#6750a4')
    expect(resolveAccentColor({ dynamicColors: true, accentColor: 'bad' }, null)).toBe(
      DEFAULT_ACCENT_COLOR
    )
  })

  it('keeps readable role pairs for custom accent seeds', () => {
    for (const seed of ['#0F766E', '#6750A4', '#B45309', '#B83B6B']) {
      const schemes = createThemeSchemes(seed)
      for (const scheme of [schemes.light, schemes.dark]) {
        const pairs: Array<[keyof typeof scheme, keyof typeof scheme, number]> = [
          ['onPrimary', 'primary', 4.5],
          ['onPrimaryContainer', 'primaryContainer', 4.5],
          ['onSecondary', 'secondary', 4.5],
          ['onSurface', 'surface', 4.5],
          ['onSurfaceVariant', 'surfaceContainerHigh', 4.5],
          ['primary', 'surfaceContainerHigh', 4.5]
        ]
        for (const [foreground, background, minimum] of pairs) {
          expect(
            contrast(scheme[foreground], scheme[background]),
            `${seed}: ${foreground} on ${background}`
          ).toBeGreaterThanOrEqual(minimum)
        }
      }
    }
  })

  it('drives the settings theme swatches from both generated schemes', () => {
    const schemes = createThemeSchemes('#0F766E')
    const vars = themeVariables(schemes, false)
    expect(vars['--webyou-theme-preview-light-primary-container']).toBe(
      schemes.light.primaryContainer
    )
    expect(vars['--webyou-theme-preview-dark-primary-container']).toBe(
      schemes.dark.primaryContainer
    )
    expect(windowColors(false, '#0F766E')).toEqual({
      background: schemes.light.surface,
      foreground: schemes.light.onSurface
    })
    expect(windowColors(true, '#0F766E')).toEqual({
      background: schemes.dark.surface,
      foreground: schemes.dark.onSurface
    })
  })
})

describe('high contrast mode', () => {
  it('uses the maximum Material contrast level without changing normal schemes', () => {
    expect(HIGH_CONTRAST_LEVEL).toBe(1)
    const normal = createThemeSchemes('#0F766E')
    const contrast = createThemeSchemes('#0F766E', true)
    expect(contrast.light).not.toEqual(normal.light)
    expect(contrast.dark).not.toEqual(normal.dark)
    expect(createThemeSchemes('#0F766E', false)).toEqual(normal)
    expect(createThemeSchemes('#0F766E', true)).toBe(contrast)
  })

  it('increases contrast for text and action roles in both themes', () => {
    const normal = createThemeSchemes(DEFAULT_ACCENT_COLOR)
    const strongSchemes = createThemeSchemes(DEFAULT_ACCENT_COLOR, true)
    const pairs: Array<[keyof typeof normal.light, keyof typeof normal.light]> = [
      ['onSurface', 'surface'],
      ['onSurfaceVariant', 'surfaceVariant'],
      ['onPrimary', 'primary'],
      ['onPrimaryContainer', 'primaryContainer'],
      ['primary', 'surface'],
      ['outline', 'surface']
    ]
    for (const mode of ['light', 'dark'] as const) {
      for (const [foreground, background] of pairs) {
        const base = contrast(normal[mode][foreground], normal[mode][background])
        const strong = contrast(
          strongSchemes[mode][foreground],
          strongSchemes[mode][background]
        )
        expect(strong, `${mode} ${foreground} on ${background}`).toBeGreaterThanOrEqual(base)
      }
    }
  })

  it('forces borders on in high contrast mode regardless of the border preference', () => {
    expect(effectiveBorders(false, true)).toBe(true)
    expect(effectiveBorders(true, true)).toBe(true)
    expect(effectiveBorders(true, false)).toBe(true)
    expect(effectiveBorders(false, false)).toBe(false)
    expect(DEFAULT_SETTINGS.highContrast).toBe('system')
  })

  it('styles focus and thickens structural borders for contrast mode', () => {
    const css = stripCssComments(appCss)
    expect(css).toMatch(/:root\[data-contrast='on'\] :focus-visible\s*\{\s*outline-width:\s*4px;/)
    expect(css).toContain(":root[data-contrast='on'][data-borders='on'] .app-bar")
    expect(css).toContain(":root[data-contrast='on'][data-borders='on'] .theme-option")
    expect(css).toContain(":root[data-contrast='on'][data-borders='on'] .tag-button")
    expect(css).toContain(":root[data-contrast='on'][data-borders='on'] .md-chip")
    expect(css).toMatch(
      /\.md-switch input:disabled \+ \.md-switch__track\s*\{[^}]*border-color:\s*color-mix\(\s*in srgb,\s*var\(--md-sys-color-on-surface\) 12%,/
    )
    expect(css).toMatch(
      /\.md-switch input:checked:disabled \+ \.md-switch__track\s*\{[^}]*background:\s*color-mix\(\s*in srgb,\s*var\(--md-sys-color-on-surface\) 12%,/
    )
    expect(css).not.toMatch(
      /:root\[data-contrast='on'\] \.md-switch input:(?:checked:)?disabled \+ \.md-switch__track/
    )
    expect(css).toMatch(
      /:root\[data-contrast='on'\] \.md-slider__input:focus-visible ~ \.md-slider__focus-ring\s*\{\s*outline-width:\s*4px;/
    )
    expect(css).toMatch(
      /:root\[data-contrast='on'\]\[data-borders='on'\] \.color-swatch\s*\{\s*border-width:\s*3px;/
    )
  })
})

describe('settings dialog presentation', () => {
  it('wraps settings rows and theme options for zoom and large text', () => {
    const css = stripCssComments(appCss)
    expect(css).toMatch(/\.setting-row\s*\{[^}]*flex-wrap:\s*wrap;/)
    expect(css).toMatch(
      /\.setting-row:not\(\.setting-row--stack\) \.setting-row__label\s*\{[^}]*flex:\s*1 1 220px;/
    )
    expect(css).toMatch(
      /\.theme-picker\s*\{[^}]*grid-template-columns:\s*repeat\(3, minmax\(0, 1fr\)\);/
    )
    expect(css).toMatch(
      /@media \(max-width: 640px\)\s*\{\s*\.theme-picker\s*\{\s*grid-template-columns:\s*minmax\(0, 1fr\);/
    )
    expect(css).toMatch(/\.range-row\s*\{[^}]*flex-wrap:\s*wrap;/)
  })

  it('marks the selected theme with a check mark as well as color', () => {
    const css = stripCssComments(appCss)
    expect(css).toMatch(/\.theme-option__check\s*\{[^}]*margin-left:\s*auto;/)
    expect(css).toMatch(
      /\.theme-option\.is-selected \.theme-option__check\s*\{[^}]*opacity:\s*1;/
    )
  })
})

describe('boot screen theme bootstrap', () => {
  it('applies the saved palette before the boot screen paints', () => {
    const css = stripCssComments(appCss)
    const boot = /(?:^|\n)\.boot-screen\s*\{([^}]*)\}/.exec(css)?.[1] ?? ''
    expect(boot).toContain('var(--md-sys-color-surface)')
    expect(preloadTs).toContain('ipcRenderer.sendSync(IPC.uiStartup)')
    expect(preloadTs).toContain('startup: () => startupState')
    expect(appContextTsx).toContain('api.ui.startup()')
    expect(appContextTsx).toMatch(
      /useLayoutEffect\(\(\) => \{\s*applyThemeVariables\(document\.documentElement, colorSchemes, isDarkTheme\)/
    )
    expect(appContextTsx).not.toMatch(/useEffect\(\(\) => \{\s*applyThemeVariables/)
  })
})

describe('select field presentation', () => {
  it('uses an M3 Expressive listbox instead of a native select element', () => {
    const css = stripCssComments(appCss)
    expect(fieldTsx).not.toContain('<select')
    expect(fieldTsx).toContain('role="combobox"')
    expect(fieldTsx).toContain('role="listbox"')
    expect(fieldTsx).toContain('role="option"')
    expect(fieldTsx).toContain('aria-activedescendant')
    expect(css).not.toMatch(/\bselect\.md-field__input/)
    expect(css).toMatch(/\.md-select__trigger\s*\{[^}]*display:\s*flex;/)
    expect(css).toMatch(
      /\.md-select__icon\s*\{[^}]*transition:[^}]*var\(--webyou-motion-spatial-fast-duration\)/
    )
    expect(css).toMatch(
      /\.md-select-menu\s*\{[^}]*max-height:\s*min\(340px, calc\(100vh - 16px\)\);[^}]*overflow-y:\s*auto;/
    )
    expect(css).toMatch(
      /\.md-select-menu__option\.is-active:not\(\.is-disabled\)::before\s*\{[^}]*var\(--md-sys-state-hover\)/
    )
    expect(css).toMatch(
      /\.md-select-menu\.is-keyboard \.md-select-menu__option\.is-active:not\(\.is-disabled\)::before\s*\{[^}]*outline:\s*3px solid var\(--md-sys-color-secondary\)/
    )
    const selected = /\.md-menu__item\.is-selected::before\s*\{([^}]*)\}/.exec(css)?.[1] ?? ''
    expect(selected).toContain('var(--md-sys-color-secondary-container)')
    expect(selected).not.toContain('tertiary')
    expect(css).toMatch(
      /\.md-menu__item\.is-selected\s*\{[^}]*color:\s*var\(--md-sys-color-on-secondary-container\)/
    )
    expect(css).toMatch(
      /\.md-select-menu__option\.is-selected\.is-active:not\(\.is-disabled\)::before\s*\{[^}]*var\(--md-sys-color-on-secondary-container\)[^}]*var\(--md-sys-color-secondary-container\)/
    )
  })
})

describe('editor selection presentation', () => {
  it('clips the active line band to the selection content box', () => {
    const activeLine =
      /'\.cm-activeLine': \{([\s\S]*?)\n  \},/.exec(codeEditorTsx)?.[1] ?? ''
    expect(activeLine).toContain("backgroundClip: 'content-box'")
  })

  it('hides the active line highlight while text is selected', () => {
    const selectedLine =
      /'&\.has-selection \.cm-activeLine': \{([\s\S]*?)\n  \},/.exec(codeEditorTsx)?.[1] ?? ''
    expect(selectedLine).toContain("backgroundColor: 'transparent'")
    expect(codeEditorTsx).toContain("'&.has-selection .cm-activeLineGutter'")
    expect(codeEditorTsx).toContain('selectionStateExtension')
  })
})

describe('tag shelf presentation', () => {
  it('styles tag actions as pressable buttons with state layers', () => {
    const css = stripCssComments(appCss)
    const button = /(?:^|\n)\.tag-button\s*\{([^}]*)\}/.exec(css)?.[1] ?? ''
    expect(declarations(button, 'min-height')).toEqual(['32px'])
    expect(declarations(button, 'border-radius')).toEqual(['var(--md-sys-shape-md)'])
    const hover =
      /(?:^|\n)\.tag-button:hover:not\(:disabled\)\s*\{([^}]*)\}/.exec(css)?.[1] ?? ''
    expect(hover).toContain('var(--md-sys-state-hover)')
    expect(hover).not.toContain('transparent')
    const active =
      /(?:^|\n)\.tag-button:active:not\(:disabled\)\s*\{([^}]*)\}/.exec(css)?.[1] ?? ''
    expect(active).toContain('border-radius: var(--md-sys-shape-sm)')
    expect(active).toContain('var(--md-sys-state-pressed)')
  })

  it('keeps the disabled hint informational and uses a clamped portal tooltip', () => {
    const css = stripCssComments(appCss)
    expect(css).not.toContain('.tag-shelf.is-disabled .tag-shelf__hint')
    const tooltip = /(?:^|\n)\.md-tooltip\s*\{([^}]*)\}/.exec(css)?.[1] ?? ''
    expect(declarations(tooltip, 'position')).toEqual(['fixed'])
    expect(declarations(tooltip, 'pointer-events')).toEqual(['auto'])
    expect(declarations(tooltip, 'z-index')).toEqual(['1500'])
  })
})

describe('tooltip presentation', () => {
  it('uses one portaled tooltip that escapes clipping containers', () => {
    const css = stripCssComments(appCss)
    expect(css).not.toContain('[data-tooltip]')
    expect(css).not.toContain('.md-tooltip-anchor')
    expect(tooltipTsx).toContain('createPortal')
    expect(tooltipTsx).toContain("case 'left'")
    expect(tooltipTsx).toContain("case 'right'")
    expect(css).toContain('.md-tooltip')
    expect(buttonTsx).toContain('<Tooltip content={label} side={tooltipSide}>')
    expect(buttonTsx).not.toContain('data-tooltip')
    expect(codeEditorTsx).toContain('<Tooltip key={action.id} content={label} side="top">')
    expect(segmentedTsx).toContain('<Tooltip key={option.id} content={option.label} side="bottom">')
    expect(editorPaneTsx).toContain('<Tooltip content={tab.relative} side="bottom">')
    expect(editorPaneTsx).not.toContain('title={tab.relative}')
  })
})

describe('server status presentation', () => {
  it('renders status as plain text with a semantic dot, not a chip', () => {
    const css = stripCssComments(appCss)
    const status = /(?:^|\n)\.server-status\s*\{([^}]*)\}/.exec(css)?.[1] ?? ''
    expect(declarations(status, 'min-height')).toEqual(['32px'])
    expect(declarations(status, 'background')).toEqual([])
    expect(declarations(status, 'border-radius')).toEqual([])
    const port = /(?:^|\n)\.server-status__port\s*\{([^}]*)\}/.exec(css)?.[1] ?? ''
    expect(declarations(port, 'color')).toEqual(['var(--md-sys-color-on-surface-variant)'])
    expect(declarations(port, 'opacity')).toEqual([])
    expect(css).toMatch(
      /\.server-status\.is-ok \.server-status__dot\s*\{\s*background:\s*var\(--webyou-color-success\);/
    )
  })

  it('renders retry as an XS square outlined button with state layers', () => {
    const css = stripCssComments(appCss)
    const retry = /(?:^|\n)\.server-status__retry\s*\{([^}]*)\}/.exec(css)?.[1] ?? ''
    expect(declarations(retry, 'min-height')).toEqual(['32px'])
    expect(declarations(retry, 'border-radius')).toEqual(['var(--md-sys-shape-md)'])
    expect(declarations(retry, 'border')).toEqual(['1px solid var(--md-sys-color-outline)'])
    expect(declarations(retry, 'background')).toEqual(['transparent'])
    const hover =
      /(?:^|\n)\.server-status__retry:hover:not\(:disabled\)\s*\{([^}]*)\}/.exec(css)?.[1] ?? ''
    expect(hover).toContain('var(--md-sys-state-hover)')
    const active =
      /(?:^|\n)\.server-status__retry:active:not\(:disabled\)\s*\{([^}]*)\}/.exec(css)?.[1] ?? ''
    expect(active).toContain('border-radius: var(--md-sys-shape-sm)')
    expect(active).toContain('var(--md-sys-state-pressed)')
    expect(css).toContain(
      ":root[data-contrast='on'][data-borders='on'] .server-status__retry"
    )
    expect(css).toMatch(
      /:root\[data-contrast='on'\] \.server-status__dot\s*\{\s*outline:\s*2px solid var\(--md-sys-color-on-surface\);/
    )
  })
})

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
  const expectedDurations: Record<string, string> = {
    'spatial-fast': '230ms',
    'spatial-default': '320ms',
    'spatial-slow': '490ms',
    'effects-fast': '150ms',
    'effects-default': '240ms',
    'effects-slow': '330ms'
  }

  it('uses published M3 web motion tokens and documented spring curves', () => {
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

    expect(tokensCss).toContain('Web adaptation: the Expressive damping/stiffness tokens sampled')
    const generated = new Map(motionSpringTokens())
    for (const [name, duration] of Object.entries(expectedDurations)) {
      expect(light[`--webyou-motion-${name}-duration`], `${name} duration`).toBe(duration)
      expect(generated.get(`--webyou-motion-${name}-duration`)).toBe(duration)
      const easing = light[`--webyou-motion-${name}-easing`]
      expect(easing, `${name} easing`).toBe(generated.get(`--webyou-motion-${name}-easing`))
      const [family, speed] = name.split('-')
      const spring = MOTION_SPRINGS[name]
      expect(Number(light[`--md-sys-motion-spring-${speed}-${family}-damping`])).toBe(
        spring.damping
      )
      expect(Number(light[`--md-sys-motion-spring-${speed}-${family}-stiffness`])).toBe(
        spring.stiffness
      )
      const stops = linearStops(easing)
      expect(stops[0]).toBe(0)
      expect(stops[stops.length - 1]).toBe(1)
      expect(stops.every(Number.isFinite)).toBe(true)
      if (family === 'spatial') {
        // Underdamped spatial springs carry a light overshoot past the target.
        expect(Math.max(...stops)).toBeGreaterThan(1)
      } else {
        // Critically damped effects springs settle without overshooting.
        expect(Math.max(...stops)).toBeLessThanOrEqual(1)
        for (let index = 1; index < stops.length; index += 1) {
          expect(stops[index], `${name} stop ${index}`).toBeGreaterThanOrEqual(
            stops[index - 1]
          )
        }
      }
    }
    expect(appRoot['--webyou-motion-morph']).toBeUndefined()
    expect(appRoot['--webyou-motion-switch']).toBeUndefined()
    expect(appRoot['--webyou-motion-spinner-cycle']).toBe('6000ms')
  })

  it('keeps spatial and effects transitions on separate spring families', () => {
    const css = stripCssComments(appCss)
    expect(css).not.toMatch(/--md-sys-motion-(?:spatial|effects)-/)
    expect(css).not.toMatch(/--webyou-motion-(?:morph|switch)/)
    const spatialProperties = new Set(['transform', 'border-radius', 'clip-path', 'font-size'])
    const effectsProperties = new Set([
      'background-color',
      'border-color',
      'color',
      'box-shadow',
      'opacity',
      'outline-color'
    ])
    const layoutProperties = new Set([
      'width',
      'height',
      'left',
      'top',
      'right',
      'bottom',
      'margin',
      'padding'
    ])
    const transitionPart =
      /^([a-z-]+)\s+var\(--webyou-motion-(spatial|effects)-[\w-]+-duration\)\s+var\(--webyou-motion-\2-[\w-]+-easing\)$/
    const families = new Set<string>()
    const transitions = declarations(css, 'transition')
    expect(transitions.length).toBeGreaterThan(0)
    for (const transition of transitions) {
      if (transition === 'none') continue
      for (const part of splitTopLevel(transition)) {
        const match = transitionPart.exec(part)
        expect(match, `unexpected transition: ${part}`).not.toBeNull()
        if (!match) continue
        const [, property, family] = match
        families.add(family)
        expect(layoutProperties.has(property), `layout transition: ${part}`).toBe(false)
        if (family === 'spatial') {
          expect(spatialProperties.has(property), `unexpected spatial property: ${part}`).toBe(
            true
          )
        } else {
          expect(effectsProperties.has(property), `unexpected effects property: ${part}`).toBe(
            true
          )
        }
      }
    }
    expect(families).toEqual(new Set(['spatial', 'effects']))
    for (const delay of declarations(css, 'transition-delay')) {
      expect(delay).toMatch(/^(?:0ms|var\(--[\w-]+\))$/)
    }
  })

  it('separates spatial geometry animations from effects fades without squash reveals', () => {
    const css = stripCssComments(appCss)
    const keyframes = new Map<string, Set<string>>()
    for (const match of css.matchAll(/@keyframes\s+([\w-]+)\s*\{([\s\S]*?)\n\}/g)) {
      const properties = new Set(
        Array.from(match[2].matchAll(/([a-z-]+)\s*:/g), (property) => property[1])
      )
      properties.delete('animation-timing-function')
      keyframes.set(match[1], properties)
    }
    const springAnimation =
      /^([a-z][\w-]*)\s+var\(--webyou-motion-(spatial|effects)-[\w-]+-duration\)\s+var\(--webyou-motion-\2-[\w-]+-easing\)(?:\s+(infinite))?(?:\s+(both))?$/
    const officialAnimation =
      /^([a-z][\w-]*)\s+var\(--(md-sys-motion-duration-[\w-]+|webyou-motion-spinner-cycle)\)\s+var\(--md-sys-motion-easing-[\w-]+\)(?:\s+(infinite))?(?:\s+(both))?$/
    const seen = new Set<string>()
    const animated = declarations(css, 'animation')
    expect(animated.length).toBeGreaterThan(0)
    for (const animation of animated) {
      if (animation === 'none') continue
      for (const part of splitTopLevel(animation)) {
        const springMatch = springAnimation.exec(part)
        const officialMatch = springMatch ? null : officialAnimation.exec(part)
        expect(springMatch ?? officialMatch, `unexpected animation: ${part}`).not.toBeNull()
        if (!springMatch && !officialMatch) continue
        const name = (springMatch ?? officialMatch)![1]
        seen.add(name)
        const properties = keyframes.get(name)
        expect(properties, `missing keyframes: ${name}`).toBeDefined()
        if (!properties) continue
        expect(properties.has('height') || properties.has('scaleY'), name).toBe(false)
        if (springMatch) {
          const family = springMatch[2]
          const iteration = springMatch[3]
          expect(iteration, `${name} should not loop`).toBeUndefined()
          if (family === 'spatial') {
            expect(properties.has('transform'), `${name} needs transform`).toBe(true)
            expect(properties.has('opacity'), `${name} must not fade spatially`).toBe(false)
          } else {
            expect(properties.has('opacity'), `${name} needs opacity`).toBe(true)
            expect(properties.has('transform'), `${name} must not move`).toBe(false)
          }
        } else {
          // Only the documented indeterminate progress indicators keep the
          // published M3 duration/easing tokens.
          expect(
            name.startsWith('spinner-') || name === 'wavy-shift',
            `official animation token used by ${name}`
          ).toBe(true)
          const timing = officialMatch![2]
          const iteration = officialMatch![3]
          expect(iteration).toBe('infinite')
          if (name.startsWith('spinner-')) {
            expect(timing).toBe('webyou-motion-spinner-cycle')
          } else {
            expect(timing).toBe('md-sys-motion-duration-extra-long4')
          }
        }
      }
    }
    for (const name of [
      'fade-in',
      'fade-out',
      'dialog-move-in',
      'dialog-move-out',
      'drawer-move-in',
      'drawer-move-out',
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

  it('exposes reduced-motion fallbacks for wavy progress', () => {
    const css = stripCssComments(appCss)
    expect(css).toMatch(
      /@media \(prefers-reduced-motion: reduce\)[\s\S]*\.md-wavy-progress__wave\s*\{[^}]*animation:\s*none !important;[^}]*stroke-dasharray:\s*none;/
    )
  })

  it('scales only the slider nub so its state layer and value capsule stay intact', () => {
    const css = stripCssComments(appCss)
    const handle = /(?:^|\n)\.md-slider__handle\s*\{([^}]*)\}/.exec(css)?.[1] ?? ''
    expect(declarations(handle, 'transform')).toEqual(['translate(-50%, -50%)'])
    const bar = /(?:^|\n)\.md-slider__handle::after\s*\{([^}]*)\}/.exec(css)?.[1] ?? ''
    expect(bar).toContain('background: var(--md-sys-color-primary)')
    expect(declarations(bar, 'transform')).toEqual(['scaleX(1)'])
    expect(css).toMatch(
      /\.md-slider__input:active ~ \.md-slider__handle::after,\s*\.md-slider__input:focus-visible ~ \.md-slider__handle::after\s*\{\s*transform:\s*scaleX\(0\.5\);\s*\}/
    )
    expect(css).not.toMatch(/\.md-slider__input:active ~ \.md-slider__handle\s*\{/)
  })

  it('morphs chip corners on the spatial spring and disables motion when reduced', () => {
    const css = stripCssComments(appCss)
    const chip = /(?:^|\n)\.md-chip\s*\{([^}]*)\}/.exec(css)?.[1] ?? ''
    expect(declarations(chip, 'transition')).toContain(
      'border-radius var(--webyou-motion-spatial-default-duration) var(--webyou-motion-spatial-default-easing)'
    )

    const reduced = /@media \(prefers-reduced-motion: reduce\)\s*\{([\s\S]*)\}\s*$/.exec(
      css
    )?.[1]
    expect(reduced).toBeDefined()
    const noTransition = /([^{}]+)\{\s*transition:\s*none !important;\s*\}/.exec(
      reduced ?? ''
    )?.[1]
    expect(
      (noTransition ?? '')
        .split(',')
        .map((selector) => selector.trim())
        .filter(Boolean)
    ).toContain('.md-chip')
    expect(reduced).toContain('.supporting-drawer')
    expect(reduced).toContain('.supporting-drawer.is-closing')
    expect(reduced).toMatch(
      /\.supporting-drawer\s*\{\s*animation:\s*fade-in var\(--webyou-motion-effects-fast-duration\)\s*var\(--webyou-motion-effects-fast-easing\) both !important;/
    )
    expect(reduced).toMatch(
      /\.supporting-drawer\.is-closing\s*\{\s*animation:\s*fade-out var\(--webyou-motion-effects-fast-duration\)\s*var\(--webyou-motion-effects-fast-easing\) both !important;/
    )
  })
})

describe('optional panel borders', () => {
  it('keeps structural outlines behind the root data-borders flag', () => {
    const css = stripCssComments(appCss)
    for (const selector of [
      '.app-bar',
      '.rail',
      '.pane',
      '.pane__header',
      '.tag-shelf',
      '.tabstrip',
      '.editor-banner',
      '.preview-toolbar',
      '.problems-panel',
      '.recent-list',
      '.hero-window',
      '.project-chip',
      '.segmented'
    ]) {
      expect(css).toContain(`:root[data-borders='on'] ${selector} {`)
    }
    expect(css).toMatch(
      /:root\[data-borders='on'\] \.pane__header\s*\{\s*border-bottom:\s*1px solid var\(--md-sys-color-outline-variant\);/
    )
    expect(css).toMatch(
      /:root\[data-borders='on'\] \.preview-pane__header\s*\{\s*border-bottom:\s*none;/
    )
    expect(DEFAULT_SETTINGS.borders).toBe(false)
    expect(DEFAULT_SETTINGS.highContrast).toBe('system')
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
    expect(appRoot['--webyou-window-controls-fallback-width']).toBe('138px')
    const controlsInset = (appRoot['--webyou-window-controls-inset'] ?? '').replace(/\s+/g, ' ')
    expect(controlsInset).toContain('100vw - env(titlebar-area-width')
    expect(controlsInset).toContain('calc(100vw - var(--webyou-window-controls-fallback-width))')
    expect(controlsInset).toContain('- env(titlebar-area-x, 0px)')
    expect(controlsInset).toContain('+ var(--webyou-space-5)')
  })

  it('reserves the native title-bar overlay area in both app bars', () => {
    const css = stripCssComments(appCss)
    expect(css).toMatch(
      /\.app-bar\s*\{[^}]*padding:\s*0 var\(--webyou-window-controls-inset\) 0 var\(--webyou-space-5\);/
    )
    expect(css).toMatch(
      /\.start-screen__bar\s*\{[^}]*padding:\s*0 var\(--webyou-window-controls-inset\) 0 var\(--webyou-space-5\);/
    )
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

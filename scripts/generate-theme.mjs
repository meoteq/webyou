#!/usr/bin/env node
/**
 * Generate Material 3 color roles from a single source color.
 *
 * Usage: npm run theme
 * Source:  #215D8C (a calm ocean blue); scheme: vibrant.
 * Output:  src/renderer/src/styles/tokens.css, src/shared/theme.ts
 */
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  Hct,
  SchemeVibrant,
  argbFromHex,
  hexFromArgb
} from '@material/material-color-utilities'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..')
const OUT = path.join(ROOT, 'src', 'renderer', 'src', 'styles', 'tokens.css')
const THEME_TS = path.join(ROOT, 'src', 'shared', 'theme.ts')

const SOURCE = '#215D8C'

// Material 3 has no success or warning roles, and no inverse error role for
// content on inverse surfaces such as snackbars. These app-level roles fill
// those gaps and are checked for WCAG AA contrast in both schemes.
const CUSTOM_ROLES = {
  light: {
    success: '#1b6b3a',
    onSuccess: '#ffffff',
    successContainer: '#c6f0d3',
    onSuccessContainer: '#00391b',
    warning: '#7a4e00',
    onWarning: '#ffffff',
    warningContainer: '#ffe2b8',
    onWarningContainer: '#2a1800',
    inverseError: '#ffdad6'
  },
  dark: {
    success: '#8fd6a4',
    onSuccess: '#00391b',
    successContainer: '#1b4d2c',
    onSuccessContainer: '#c6f0d3',
    warning: '#ffb95c',
    onWarning: '#402b00',
    warningContainer: '#5b3f00',
    onWarningContainer: '#ffe2b8',
    inverseError: '#93000a'
  }
}

const ROLES = [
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
]

function kebab(value) {
  return value.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)
}

function roleLines(scheme, indent = '  ') {
  if (!scheme) return []
  return ROLES.map(
    (role) => `${indent}--md-sys-color-${kebab(role)}: ${hexFromArgb(scheme[role])};`
  )
}

function customRoleLines(mode, indent = '  ') {
  return Object.entries(CUSTOM_ROLES[mode]).map(
    ([role, value]) => `${indent}--webyou-color-${kebab(role)}: ${value};`
  )
}

function scaleBlock() {
  return [
    '',
    '  /* Shape scale (M3 Expressive adds 20 / 32 / 48). */',
    '  --md-sys-shape-none: 0px;',
    '  --md-sys-shape-xs: 4px;',
    '  --md-sys-shape-sm: 8px;',
    '  --md-sys-shape-md: 12px;',
    '  --md-sys-shape-lg: 16px;',
    '  --md-sys-shape-xl: 20px;',
    '  --md-sys-shape-xxl: 28px;',
    '  --md-sys-shape-3xl: 32px;',
    '  --md-sys-shape-4xl: 48px;',
    '  --md-sys-shape-full: 999px;',
    '',
    '  /* Space scale (material-web labs/gb styles/space/md-space-tokens.scss). */',
    '  --md-sys-space-unit: 8px;',
    '  --md-sys-space-0: calc(var(--md-sys-space-unit) * 0);',
    '  --md-sys-space-25: calc(var(--md-sys-space-unit) * 0.25);',
    '  --md-sys-space-50: calc(var(--md-sys-space-unit) * 0.5);',
    '  --md-sys-space-75: calc(var(--md-sys-space-unit) * 0.75);',
    '  --md-sys-space-100: var(--md-sys-space-unit);',
    '  --md-sys-space-125: calc(var(--md-sys-space-unit) * 1.25);',
    '  --md-sys-space-150: calc(var(--md-sys-space-unit) * 1.5);',
    '  --md-sys-space-175: calc(var(--md-sys-space-unit) * 1.75);',
    '  --md-sys-space-200: calc(var(--md-sys-space-unit) * 2);',
    '  --md-sys-space-250: calc(var(--md-sys-space-unit) * 2.5);',
    '  --md-sys-space-300: calc(var(--md-sys-space-unit) * 3);',
    '  --md-sys-space-400: calc(var(--md-sys-space-unit) * 4);',
    '  --md-sys-space-450: calc(var(--md-sys-space-unit) * 4.5);',
    '  --md-sys-space-500: calc(var(--md-sys-space-unit) * 5);',
    '  --md-sys-space-600: calc(var(--md-sys-space-unit) * 6);',
    '  --md-sys-space-700: calc(var(--md-sys-space-unit) * 7);',
    '  --md-sys-space-800: calc(var(--md-sys-space-unit) * 8);',
    '  --md-sys-space-900: calc(var(--md-sys-space-unit) * 9);',
    '',
    '  /* Type families: bundled locally so the app works offline. */',
    "  --md-sys-typescale-brand: 'Roboto Flex Variable', 'Segoe UI', system-ui, sans-serif;",
    "  --md-sys-typescale-plain: 'Roboto Flex Variable', 'Segoe UI', system-ui, sans-serif;",
    "  --md-sys-typescale-code: 'Roboto Mono', 'Cascadia Code', 'Consolas', monospace;",
    '',
    '  /* Type scale: size / line-height / weight / tracking. */',
    '  --md-sys-typescale-display-large-size: 57px;',
    '  --md-sys-typescale-display-large-line: 64px;',
    '  --md-sys-typescale-display-large-weight: 400;',
    '  --md-sys-typescale-display-large-tracking: -0.25px;',
    '  --md-sys-typescale-display-medium-size: 45px;',
    '  --md-sys-typescale-display-medium-line: 52px;',
    '  --md-sys-typescale-display-medium-weight: 400;',
    '  --md-sys-typescale-display-medium-tracking: 0px;',
    '  --md-sys-typescale-display-small-size: 36px;',
    '  --md-sys-typescale-display-small-line: 44px;',
    '  --md-sys-typescale-display-small-weight: 400;',
    '  --md-sys-typescale-display-small-tracking: 0px;',
    '  --md-sys-typescale-headline-large-size: 32px;',
    '  --md-sys-typescale-headline-large-line: 40px;',
    '  --md-sys-typescale-headline-large-weight: 400;',
    '  --md-sys-typescale-headline-large-tracking: 0px;',
    '  --md-sys-typescale-headline-medium-size: 28px;',
    '  --md-sys-typescale-headline-medium-line: 36px;',
    '  --md-sys-typescale-headline-medium-weight: 400;',
    '  --md-sys-typescale-headline-medium-tracking: 0px;',
    '  --md-sys-typescale-headline-small-size: 24px;',
    '  --md-sys-typescale-headline-small-line: 32px;',
    '  --md-sys-typescale-headline-small-weight: 400;',
    '  --md-sys-typescale-headline-small-tracking: 0px;',
    '  --md-sys-typescale-title-large-size: 22px;',
    '  --md-sys-typescale-title-large-line: 28px;',
    '  --md-sys-typescale-title-large-weight: 500;',
    '  --md-sys-typescale-title-large-tracking: 0px;',
    '  --md-sys-typescale-title-medium-size: 16px;',
    '  --md-sys-typescale-title-medium-line: 24px;',
    '  --md-sys-typescale-title-medium-weight: 500;',
    '  --md-sys-typescale-title-medium-tracking: 0.15px;',
    '  --md-sys-typescale-title-small-size: 14px;',
    '  --md-sys-typescale-title-small-line: 20px;',
    '  --md-sys-typescale-title-small-weight: 500;',
    '  --md-sys-typescale-title-small-tracking: 0.1px;',
    '  --md-sys-typescale-body-large-size: 16px;',
    '  --md-sys-typescale-body-large-line: 24px;',
    '  --md-sys-typescale-body-large-weight: 400;',
    '  --md-sys-typescale-body-large-tracking: 0.5px;',
    '  --md-sys-typescale-body-medium-size: 14px;',
    '  --md-sys-typescale-body-medium-line: 20px;',
    '  --md-sys-typescale-body-medium-weight: 400;',
    '  --md-sys-typescale-body-medium-tracking: 0.25px;',
    '  --md-sys-typescale-body-small-size: 12px;',
    '  --md-sys-typescale-body-small-line: 16px;',
    '  --md-sys-typescale-body-small-weight: 400;',
    '  --md-sys-typescale-body-small-tracking: 0.4px;',
    '  --md-sys-typescale-label-large-size: 14px;',
    '  --md-sys-typescale-label-large-line: 20px;',
    '  --md-sys-typescale-label-large-weight: 500;',
    '  --md-sys-typescale-label-large-tracking: 0.1px;',
    '  --md-sys-typescale-label-medium-size: 12px;',
    '  --md-sys-typescale-label-medium-line: 16px;',
    '  --md-sys-typescale-label-medium-weight: 500;',
    '  --md-sys-typescale-label-medium-tracking: 0.5px;',
    '  --md-sys-typescale-label-small-size: 11px;',
    '  --md-sys-typescale-label-small-line: 16px;',
    '  --md-sys-typescale-label-small-weight: 500;',
    '  --md-sys-typescale-label-small-tracking: 0.5px;',
    '',
    '  /* Emphasized styles: same size, heavier weight. Used sparingly. */',
    '  --md-sys-typescale-emphasized-title-large-weight: 600;',
    '  --md-sys-typescale-emphasized-title-medium-weight: 600;',
    '  --md-sys-typescale-emphasized-title-small-weight: 600;',
    '  --md-sys-typescale-emphasized-label-large-weight: 600;',
    '  --md-sys-typescale-emphasized-label-medium-weight: 600;',
    '  --md-sys-typescale-emphasized-label-small-weight: 600;',
    '  --md-sys-typescale-emphasized-headline-small-weight: 600;',
    '',
    '  /* Material 3 motion tokens (web 34.0.21): durations, easings, and the',
    '     damping/stiffness parameters of the Expressive springs. */',
    '  --md-sys-motion-duration-short1: 50ms;',
    '  --md-sys-motion-duration-short2: 100ms;',
    '  --md-sys-motion-duration-short3: 150ms;',
    '  --md-sys-motion-duration-short4: 200ms;',
    '  --md-sys-motion-duration-medium1: 250ms;',
    '  --md-sys-motion-duration-medium2: 300ms;',
    '  --md-sys-motion-duration-medium3: 350ms;',
    '  --md-sys-motion-duration-medium4: 400ms;',
    '  --md-sys-motion-duration-long1: 450ms;',
    '  --md-sys-motion-duration-long2: 500ms;',
    '  --md-sys-motion-duration-long3: 550ms;',
    '  --md-sys-motion-duration-long4: 600ms;',
    '  --md-sys-motion-duration-extra-long1: 700ms;',
    '  --md-sys-motion-duration-extra-long2: 800ms;',
    '  --md-sys-motion-duration-extra-long3: 900ms;',
    '  --md-sys-motion-duration-extra-long4: 1000ms;',
    '  --md-sys-motion-easing-standard: cubic-bezier(0.2, 0, 0, 1);',
    '  --md-sys-motion-easing-standard-accelerate: cubic-bezier(0.3, 0, 1, 1);',
    '  --md-sys-motion-easing-standard-decelerate: cubic-bezier(0, 0, 0, 1);',
    '  --md-sys-motion-easing-emphasized: cubic-bezier(0.2, 0, 0, 1);',
    '  --md-sys-motion-easing-emphasized-accelerate: cubic-bezier(0.3, 0, 0.8, 0.15);',
    '  --md-sys-motion-easing-emphasized-decelerate: cubic-bezier(0.05, 0.7, 0.1, 1);',
    '  --md-sys-motion-easing-legacy: cubic-bezier(0.4, 0, 0.2, 1);',
    '  --md-sys-motion-easing-legacy-accelerate: cubic-bezier(0.4, 0, 1, 1);',
    '  --md-sys-motion-easing-legacy-decelerate: cubic-bezier(0, 0, 0.2, 1);',
    '  --md-sys-motion-easing-linear: cubic-bezier(0, 0, 1, 1);',
    '  --md-sys-motion-spring-default-spatial-damping: 0.9;',
    '  --md-sys-motion-spring-default-spatial-stiffness: 700;',
    '  --md-sys-motion-spring-fast-spatial-damping: 0.9;',
    '  --md-sys-motion-spring-fast-spatial-stiffness: 1400;',
    '  --md-sys-motion-spring-slow-spatial-damping: 0.9;',
    '  --md-sys-motion-spring-slow-spatial-stiffness: 300;',
    '  --md-sys-motion-spring-default-effects-damping: 1;',
    '  --md-sys-motion-spring-default-effects-stiffness: 1600;',
    '  --md-sys-motion-spring-fast-effects-damping: 1;',
    '  --md-sys-motion-spring-fast-effects-stiffness: 3800;',
    '  --md-sys-motion-spring-slow-effects-damping: 1;',
    '  --md-sys-motion-spring-slow-effects-stiffness: 800;',
    '',
    '  /* State layers. */',
    '  --md-sys-state-hover: 0.08;',
    '  --md-sys-state-focus: 0.1;',
    '  --md-sys-state-pressed: 0.1;',
    '  --md-sys-state-dragged: 0.16;',
    '  --md-sys-state-disabled-container: 0.12;',
    '  --md-sys-state-disabled-content: 0.38;',
    '',
    '  /* App-level interaction values not defined by Material 3. */',
    '  --webyou-state-selection: 0.22;',
    '  --webyou-state-active-line: 0.06;',
    '  /* Material web dialog scrim opacity (32%). */',
    '  --webyou-scrim-opacity: 0.32;',
    '',
    '  /* Material 3 elevation shadows (web tokens). */',
    '  --md-sys-elevation-1: 0 1px 2px 0 hsl(from var(--md-sys-color-shadow) h s l / 0.3), 0 1px 3px 1px hsl(from var(--md-sys-color-shadow) h s l / 0.15);',
    '  --md-sys-elevation-2: 0 1px 2px 0 hsl(from var(--md-sys-color-shadow) h s l / 0.3), 0 2px 6px 2px hsl(from var(--md-sys-color-shadow) h s l / 0.15);',
    '  --md-sys-elevation-3: 0 1px 3px 0 hsl(from var(--md-sys-color-shadow) h s l / 0.3), 0 4px 8px 3px hsl(from var(--md-sys-color-shadow) h s l / 0.15);',
    ''
  ].join('\n')
}

function themePreviewLines(lightScheme, darkScheme, indent = '  ') {
  const roles = [
    ['surface', 'surface'],
    ['primary-container', 'primaryContainer'],
    ['surface-container', 'surfaceContainer'],
    ['surface-container-low', 'surfaceContainerLow']
  ]
  const lines = [
    '  /* Theme preview swatches: both schemes render side by side in Settings. */'
  ]
  for (const [label, role] of roles) {
    lines.push(`${indent}--webyou-theme-preview-light-${label}: ${hexFromArgb(lightScheme[role])};`)
  }
  for (const [label, role] of roles) {
    lines.push(`${indent}--webyou-theme-preview-dark-${label}: ${hexFromArgb(darkScheme[role])};`)
  }
  lines.push('', '  /* Browser page canvas behind the preview webview. */')
  lines.push(`${indent}--webyou-color-page-canvas: #ffffff;`)
  return lines
}

function themeBlock(selector, scheme, mode, indent = '  ') {
  return [
    `${selector} {`,
    ...roleLines(scheme, indent),
    '',
    `${indent}/* App semantic roles not defined by Material 3. Checked for WCAG AA contrast. */`,
    ...customRoleLines(mode, indent),
    '}'
  ].join('\n')
}

const light = new SchemeVibrant(Hct.fromInt(argbFromHex(SOURCE)), false, 0)
const dark = new SchemeVibrant(Hct.fromInt(argbFromHex(SOURCE)), true, 0)

const css = [
  '/*',
  ' * Generated by scripts/generate-theme.mjs — do not edit by hand.',
  ` * Source color: ${SOURCE} · SchemeVibrant · contrast 0`,
  ' */',
  '',
  ':root {',
  ...roleLines(light),
  '',
  '  /* App semantic roles not defined by Material 3. Checked for WCAG AA contrast. */',
  ...customRoleLines('light'),
  '',
  ...scaleBlock().split('\n').slice(1),
  ...themePreviewLines(light, dark),
  '}',
  '',
  themeBlock("[data-theme='dark']", dark, 'dark'),
  '',
  '@media (prefers-color-scheme: dark) {',
  themeBlock("  :root[data-theme='system']", dark, 'dark')
    .split('\n')
    .map((line) => (line ? `  ${line}` : line))
    .join('\n'),
  '}',
  ''
].join('\n')

const themeTs = `/**
 * Generated by scripts/generate-theme.mjs — do not edit by hand.
 * Colors of the native window frame. The title-bar overlay sits on top of the
 * app bar, so these values must match the surface tokens in \`tokens.css\`.
 */
export interface WindowColors {
  background: string
  foreground: string
}

export function windowColors(dark: boolean): WindowColors {
  return dark
    ? { background: '${hexFromArgb(dark.surface)}', foreground: '${hexFromArgb(dark.onSurface)}' }
    : { background: '${hexFromArgb(light.surface)}', foreground: '${hexFromArgb(light.onSurface)}' }
}
`

await mkdir(path.dirname(OUT), { recursive: true })
await writeFile(OUT, css, 'utf8')
await writeFile(THEME_TS, themeTs, 'utf8')
console.log(`Wrote ${path.relative(ROOT, OUT)}`)
console.log(`Wrote ${path.relative(ROOT, THEME_TS)}`)

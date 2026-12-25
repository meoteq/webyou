import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const focusGuardTs = readFileSync(
  new URL('../../src/renderer/src/lib/focus-visible.ts', import.meta.url),
  'utf8'
)
const mainTsx = readFileSync(new URL('../../src/renderer/src/main.tsx', import.meta.url), 'utf8')
const menuTsx = readFileSync(
  new URL('../../src/renderer/src/components/Menu.tsx', import.meta.url),
  'utf8'
)
const appCss = readFileSync(
  new URL('../../src/renderer/src/styles/app.css', import.meta.url),
  'utf8'
)

function stripCssComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '')
}

describe('pointer focus guard', () => {
  it('clears stale focus-visible state before pointer focus runs', () => {
    expect(mainTsx).toContain('installPointerFocusGuard()')
    expect(focusGuardTs).toMatch(/document\.addEventListener\(\s*'pointerdown'/)
    expect(focusGuardTs).toMatch(/active\.matches\(':focus-visible'\)/)
    expect(focusGuardTs).toContain('isTextEntry(active)')
    expect(focusGuardTs).toContain('active.blur()')
    expect(focusGuardTs).toContain('HTMLTextAreaElement')
    expect(focusGuardTs).toContain('HTMLSelectElement')
    expect(focusGuardTs).toContain('isContentEditable')
  })

  it('tracks pointer and keyboard modality for menu focus', () => {
    expect(focusGuardTs).toContain('isKeyboardModality')
    expect(focusGuardTs).toContain("inputModality = 'pointer'")
    expect(focusGuardTs).toContain("inputModality = 'keyboard'")
    expect(focusGuardTs).toMatch(/document\.addEventListener\(\s*'keydown'/)
    expect(focusGuardTs).toContain('MODIFIER_KEYS')
    expect(menuTsx).toContain('isKeyboardModality')
    expect(menuTsx).toContain("keyboardMode ? ' is-keyboard' : ''")
    expect(menuTsx).toMatch(/case 'ArrowDown':[\s\S]*?setKeyboardMode\(true\)/)
    expect(menuTsx).toContain('onMouseEnter={() => setKeyboardMode(false)}')
  })

  it('keeps container, menu and custom color swatch rings keyboard-only', () => {
    const css = stripCssComments(appCss)
    const dialog = /(?:^|\n)\.md-dialog\s*\{([^}]*)\}/.exec(css)?.[1] ?? ''
    expect(dialog).toContain('outline: none;')
    expect(css).toContain('.md-menu.is-keyboard .md-menu__item:focus-visible::before')
    expect(css).not.toMatch(/(?:^|\n)\.md-menu__item:focus-visible::before/)
    expect(css).toContain('.color-swatch--custom:has(input:focus-visible)')
    expect(css).not.toContain('.color-swatch--custom:focus-within')
  })
})

import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const appCss = readFileSync(
  new URL('../../src/renderer/src/styles/app.css', import.meta.url),
  'utf8'
)

function block(css: string, selector: string): string {
  return new RegExp(`(?:^|\\n)${selector}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? ''
}

describe('interface text selection', () => {
  const css = appCss.replace(/\/\*[\s\S]*?\*\//g, '')

  it('keeps app chrome and dialog bodies non-selectable', () => {
    expect(block(css, 'body')).toContain('user-select: none;')
    expect(block(css, '\\.md-dialog__body')).toContain('user-select: none;')
  })

  it('keeps editable and diagnostic content selectable', () => {
    const selectable =
      /\ninput,\ntextarea,\n\[contenteditable='true'\],\n\.cm-editor,\n\.md-dialog__description,\n\.md-dialog__message,\n\.md-field__error,\n\.problems-panel__body,\n\.save-failure-list,\n\.about-list__path\s*\{([^}]*)\}/.exec(
        css
      )?.[1] ?? ''
    expect(selectable).toContain('user-select: text;')
  })
})

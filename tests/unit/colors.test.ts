import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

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

describe('shape tokens', () => {
  it('keeps app.css corner radii on the M3 shape scale', () => {
    const css = stripComments(read('../../src/renderer/src/styles/app.css'))
    const radii = Array.from(
      css.matchAll(/border(?:-[a-z]+)?-radius:\s*([^;]+);/g),
      (match) => match[1].trim()
    ).filter((value) => value !== 'inherit' && !value.startsWith('var(--md-sys-shape-'))
    expect(radii).toEqual([])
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

import { describe, expect, it } from 'vitest'
import {
  parseCssColorDefinitions,
  parseCssColorValue,
  parseDankAccentCss,
  parseKdeColors,
  parsePortalAccentOutput,
  resolveGtkAccent
} from '../../src/shared/accent'

describe('accent parsers', () => {
  it('parses CSS hex, rgb(), and KDE decimal colors', () => {
    expect(parseCssColorValue('#9BD0CF')).toBe('#9bd0cf')
    expect(parseCssColorValue('#9bd0cfaa')).toBe('#9bd0cf')
    expect(parseCssColorValue('#abc')).toBe('#aabbcc')
    expect(parseCssColorValue('rgb(33, 93, 140)')).toBe('#215d8c')
    expect(parseCssColorValue('rgba(255 0 128 / 50%)')).toBe('#ff0080')
    expect(parseCssColorValue('61,174,233')).toBe('#3daee9')
    expect(parseCssColorValue('61 174 233 255')).toBe('#3daee9')
    expect(parseCssColorValue('@accent_bg_color')).toBeNull()
    expect(parseCssColorValue('nonsense')).toBeNull()
  })

  it('resolves GTK color references with a depth guard', () => {
    const defs = parseCssColorDefinitions(`
      /* comment */
      @define-color theme_selected_bg_color @blue_3;
      @define-color blue_3 #3584e4;
    `)
    expect(defs.theme_selected_bg_color).toBe('@blue_3')
    expect(resolveGtkAccent(defs)).toBe('#3584e4')
    expect(resolveGtkAccent({ a: '@b', b: '@a' })).toBeNull()
  })

  it('reads the DankMaterialShell/matugen accent_bg_color', () => {
    const css = `
      @define-color surface #101414;
      @define-color accent_bg_color #9bd0cf;
    `
    expect(parseDankAccentCss(css)).toBe('#9bd0cf')
    expect(parseDankAccentCss('@define-color accent_bg_color #bad;')).toBe('#bbaadd')
    expect(parseDankAccentCss('@define-color accent_bg_color rgb(10, 20, 30);')).toBe('#0a141e')
    expect(parseDankAccentCss('')).toBeNull()
  })

  it('parses XDG portal accent-color variants and rejects type tags', () => {
    expect(parsePortalAccentOutput('(<<(0.2078, 0.5176, 0.8941)>>,)')).toBe('#3584e4')
    expect(parsePortalAccentOutput('(<(0.2078, 0.5176, 0.8941)>,)')).toBe('#3584e4')
    expect(parsePortalAccentOutput('(<<uint32 1>>,)')).toBeNull()
    expect(parsePortalAccentOutput('(<<(2, 0, 0)>>,)')).toBeNull()
    expect(parsePortalAccentOutput('')).toBeNull()
  })

  it('reads KDE AccentColor, focus color, and selected colors', () => {
    expect(
      parseKdeColors(`
        [General]
        ColorScheme=BreezeDark
        AccentColor=61,174,233
      `)
    ).toEqual({ accentColor: '#3daee9', colorScheme: 'BreezeDark', focusColor: null })

    expect(
      parseKdeColors(`
        [General]
        ColorScheme=BreezeDark
        [Colors:Window]
        DecorationFocus=147,206,233
      `)
    ).toMatchObject({ accentColor: null, focusColor: '#93cee9' })

    expect(
      parseKdeColors(`
        [Colors:Selection]
        BackgroundNormal=61,174,233
      `)
    ).toMatchObject({ accentColor: null, focusColor: '#3daee9' })
  })
})

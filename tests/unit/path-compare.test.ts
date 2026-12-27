import { describe, expect, it } from 'vitest'
import {
  isCaseSensitivePlatform,
  pathKey,
  relativePosixText,
  samePath,
  startsWithPath,
  tabsStorageKey
} from '@shared/path-text'

describe('platform-aware path matching', () => {
  it('treats Linux paths as case-sensitive and Windows/macOS paths as case-insensitive', () => {
    expect(isCaseSensitivePlatform('linux')).toBe(true)
    expect(isCaseSensitivePlatform('win32')).toBe(false)
    expect(isCaseSensitivePlatform('darwin')).toBe(false)
    expect(isCaseSensitivePlatform(undefined)).toBe(false)
  })

  it('compares files with different letter case correctly per platform', () => {
    expect(samePath('/home/me/site/index.html', '/home/me/site/Index.html', true)).toBe(false)
    expect(samePath('/home/me/site/index.html', '/home/me/site/Index.html', false)).toBe(true)
    expect(pathKey('C:\\Users\\Me\\Site\\Index.HTML', false)).toBe('c:\\users\\me\\site\\index.html')
    expect(pathKey('/home/me/Site', true)).toBe('/home/me/Site')
  })

  it('matches nested paths without mixing sibling prefixes or case on Linux', () => {
    expect(startsWithPath('/home/me/site/images/logo.png', '/home/me/site/images', true)).toBe(true)
    expect(startsWithPath('/home/me/site/IMAGES/logo.png', '/home/me/site/images', true)).toBe(false)
    expect(startsWithPath('/home/me/site/IMAGES/logo.png', '/home/me/site/images', false)).toBe(true)
    expect(startsWithPath('C:\\Site\\Index.html', 'c:\\site', false)).toBe(true)
    expect(startsWithPath('/home/me/site-evil/a.txt', '/home/me/site', true)).toBe(false)
    expect(startsWithPath('/home/me/site', '/home/me/site', true)).toBe(true)
  })

  it('stores tabs separately for Site and site on Linux and shares them on Windows', () => {
    expect(tabsStorageKey('/home/me/Site', true)).not.toBe(tabsStorageKey('/home/me/site', true))
    expect(tabsStorageKey('C:\\Users\\Me\\Site', false)).toBe(
      tabsStorageKey('c:\\users\\me\\site', false)
    )
  })

  it('does not match an external change for Index.html to an open index.html tab on Linux', () => {
    const caseSensitive = isCaseSensitivePlatform('linux')
    const openPaths = ['/home/me/site/index.html']
    expect(
      openPaths.find((path) => samePath(path, '/home/me/site/Index.html', caseSensitive))
    ).toBeUndefined()
    expect(openPaths.find((path) => samePath(path, '/home/me/site/index.html', caseSensitive))).toBe(
      '/home/me/site/index.html'
    )
  })

  it('keeps relative path matching case-sensitive when requested', () => {
    expect(relativePosixText('/home/me/site', '/home/me/site/Index.html', true)).toBe('Index.html')
    expect(relativePosixText('/home/me/site', '/home/me/SITE/Index.html', true)).toBe(
      '/home/me/SITE/Index.html'
    )
    expect(relativePosixText('/home/me/site', '/home/me/SITE/Index.html', false)).toBe(
      'Index.html'
    )
    expect(relativePosixText('/home/me/site', '/home/me/site', true)).toBe('')
  })
})

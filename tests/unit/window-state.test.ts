import { describe, expect, it } from 'vitest'
import {
  DEFAULT_WINDOW_HEIGHT,
  DEFAULT_WINDOW_WIDTH,
  MIN_WINDOW_HEIGHT,
  MIN_WINDOW_WIDTH,
  defaultWindowState,
  sanitizeWindowState
} from '../../src/shared/window-state'

describe('window state defaults', () => {
  it('opens the first launch with standard bounds and maximized', () => {
    expect(defaultWindowState()).toEqual({
      width: DEFAULT_WINDOW_WIDTH,
      height: DEFAULT_WINDOW_HEIGHT,
      maximized: true
    })
  })
})

describe('window state sanitizing', () => {
  it('rejects missing or malformed persisted state so it counts as first launch', () => {
    expect(sanitizeWindowState(null)).toBeNull()
    expect(sanitizeWindowState(undefined)).toBeNull()
    expect(sanitizeWindowState('1200x800')).toBeNull()
    expect(sanitizeWindowState({})).toBeNull()
    expect(sanitizeWindowState({ width: 0, height: 800 })).toBeNull()
    expect(sanitizeWindowState({ width: 1200, height: Number.NaN })).toBeNull()
    expect(sanitizeWindowState({ width: '1200', height: 800 })).toBeNull()
  })

  it('clamps saved bounds to the minimum size and available work area', () => {
    expect(sanitizeWindowState({ width: 200, height: 300, maximized: false })).toEqual({
      width: MIN_WINDOW_WIDTH,
      height: MIN_WINDOW_HEIGHT,
      maximized: false
    })
    expect(
      sanitizeWindowState(
        { width: 2200, height: 1400, maximized: true },
        { width: 1920, height: 1040 }
      )
    ).toEqual({
      width: 1920,
      height: 1040,
      maximized: true
    })
    expect(sanitizeWindowState({ width: 1000.6, height: 700.4, maximized: 1 })).toEqual({
      width: 1001,
      height: 700,
      maximized: false
    })
  })
})

import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '../../src/shared/types'
import {
  clampAppScale,
  DEFAULT_APP_SCALE,
  MAX_APP_SCALE,
  MIN_APP_SCALE,
  sanitizeAppScale
} from '../../src/shared/settings'

describe('update setting defaults', () => {
  it('enables automatic updates and update checks by default', () => {
    expect(DEFAULT_SETTINGS.autoUpdate).toBe(true)
    expect(DEFAULT_SETTINGS.checkUpdates).toBe(true)
  })
})

describe('application scale settings', () => {
  it('defaults to 100%', () => {
    expect(DEFAULT_SETTINGS.appScale).toBe(DEFAULT_APP_SCALE)
    expect(DEFAULT_APP_SCALE).toBe(100)
  })

  it('clamps interactive values and snaps them to the 5% step', () => {
    expect(clampAppScale(40)).toBe(MIN_APP_SCALE)
    expect(clampAppScale(250)).toBe(MAX_APP_SCALE)
    expect(clampAppScale(127)).toBe(125)
    expect(clampAppScale(123)).toBe(125)
    expect(clampAppScale(Number.NaN)).toBe(DEFAULT_APP_SCALE)
  })

  it('falls back to the default for invalid persisted values', () => {
    expect(sanitizeAppScale(undefined)).toBe(100)
    expect(sanitizeAppScale('150')).toBe(100)
    expect(sanitizeAppScale(Number.NaN)).toBe(100)
    expect(sanitizeAppScale(250)).toBe(100)
    expect(sanitizeAppScale(75)).toBe(100)
    expect(sanitizeAppScale(80)).toBe(80)
    expect(sanitizeAppScale(127)).toBe(125)
    expect(sanitizeAppScale(200)).toBe(200)
  })
})

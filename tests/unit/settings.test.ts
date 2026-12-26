import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '../../src/shared/types'
import {
  clampAppScale,
  DEFAULT_APP_SCALE,
  defaultAppScaleForSystem,
  MAX_APP_SCALE,
  migrateLegacyAppScale,
  MIN_APP_SCALE,
  sanitizeAppScale,
  zoomFactorForAppScale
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
    expect(clampAppScale(450)).toBe(MAX_APP_SCALE)
    expect(clampAppScale(127)).toBe(125)
    expect(clampAppScale(123)).toBe(125)
    expect(clampAppScale(Number.NaN)).toBe(DEFAULT_APP_SCALE)
  })

  it('falls back to the default for invalid persisted values', () => {
    expect(sanitizeAppScale(undefined)).toBe(100)
    expect(sanitizeAppScale('150')).toBe(100)
    expect(sanitizeAppScale(Number.NaN)).toBe(100)
    expect(sanitizeAppScale(450)).toBe(100)
    expect(sanitizeAppScale(75)).toBe(100)
    expect(sanitizeAppScale(80)).toBe(80)
    expect(sanitizeAppScale(127)).toBe(125)
    expect(sanitizeAppScale(250)).toBe(250)
    expect(sanitizeAppScale(400)).toBe(400)
  })

  it('matches the default scale to the system display scale', () => {
    expect(defaultAppScaleForSystem(1)).toBe(100)
    expect(defaultAppScaleForSystem(1.25)).toBe(125)
    expect(defaultAppScaleForSystem(1.5)).toBe(150)
    expect(defaultAppScaleForSystem(2)).toBe(200)
    expect(defaultAppScaleForSystem(2.5)).toBe(250)
    expect(defaultAppScaleForSystem(Number.NaN)).toBe(DEFAULT_APP_SCALE)
    expect(defaultAppScaleForSystem(0)).toBe(DEFAULT_APP_SCALE)
  })

  it('turns absolute app scale into a zoom factor relative to the system scale', () => {
    expect(zoomFactorForAppScale(125, 1.25)).toBeCloseTo(1, 5)
    expect(zoomFactorForAppScale(100, 1.25)).toBeCloseTo(0.8, 5)
    expect(zoomFactorForAppScale(150, 1.25)).toBeCloseTo(1.2, 5)
    expect(zoomFactorForAppScale(100, 1)).toBeCloseTo(1, 5)
    expect(zoomFactorForAppScale(100, Number.NaN)).toBeCloseTo(1, 5)
  })

  it('migrates legacy relative scales to absolute scales', () => {
    expect(migrateLegacyAppScale(100, 1.25)).toBe(125)
    expect(migrateLegacyAppScale(80, 1.25)).toBe(100)
    expect(migrateLegacyAppScale(105, 1.25)).toBe(130)
    expect(migrateLegacyAppScale(200, 1.25)).toBe(250)
    expect(migrateLegacyAppScale('bad', 1.5)).toBe(150)
  })
})

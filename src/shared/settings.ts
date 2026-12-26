/** Absolute interface scale bounds in percent (100% is unscaled). */
export const MIN_APP_SCALE = 80
export const MAX_APP_SCALE = 400
export const APP_SCALE_STEP = 5
export const DEFAULT_APP_SCALE = 100

/** Clamps an interactive scale value and snaps it to the slider step. */
export function clampAppScale(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_APP_SCALE
  const clamped = Math.min(MAX_APP_SCALE, Math.max(MIN_APP_SCALE, value))
  return Math.round(clamped / APP_SCALE_STEP) * APP_SCALE_STEP
}

/** Validates a persisted scale value, falling back when it is out of range. */
export function sanitizeAppScale(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_APP_SCALE
  if (value < MIN_APP_SCALE || value > MAX_APP_SCALE) return DEFAULT_APP_SCALE
  return clampAppScale(value)
}

/**
 * Derives the default absolute interface scale from a display scale factor
 * (`1.25` on Windows at 125%). The default follows the system scale.
 */
export function defaultAppScaleForSystem(scaleFactor: number): number {
  if (!Number.isFinite(scaleFactor) || scaleFactor <= 0) return DEFAULT_APP_SCALE
  return clampAppScale(scaleFactor * 100)
}

/**
 * Converts the absolute app scale to Chromium's zoom factor, which is relative
 * to the operating system display scale. On a 125% display, 125% app scale
 * means zoom 1, while 100% app scale means zoom 0.8.
 */
export function zoomFactorForAppScale(appScale: number, scaleFactor: number): number {
  const system = Number.isFinite(scaleFactor) && scaleFactor > 0 ? scaleFactor : 1
  return appScale / (100 * system)
}

/**
 * Older versions stored `appScale` relative to the system scale (100 meant
 * "system scale"). Convert those values to the absolute scale once.
 */
export function migrateLegacyAppScale(value: unknown, scaleFactor: number): number {
  const system = Number.isFinite(scaleFactor) && scaleFactor > 0 ? scaleFactor : 1
  return clampAppScale(sanitizeAppScale(value) * system)
}

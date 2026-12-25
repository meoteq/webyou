/** Interface zoom bounds in percent. */
export const MIN_APP_SCALE = 80
export const MAX_APP_SCALE = 200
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

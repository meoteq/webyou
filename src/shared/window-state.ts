export const DEFAULT_WINDOW_WIDTH = 1460
export const DEFAULT_WINDOW_HEIGHT = 940
export const MIN_WINDOW_WIDTH = 800
export const MIN_WINDOW_HEIGHT = 560

export interface WindowState {
  width: number
  height: number
  maximized: boolean
}

export interface WindowSize {
  width: number
  height: number
}

/** First launch: use the standard desktop bounds and open maximized. */
export function defaultWindowState(): WindowState {
  return {
    width: DEFAULT_WINDOW_WIDTH,
    height: DEFAULT_WINDOW_HEIGHT,
    maximized: true
  }
}

/**
 * Validates persisted window geometry and clamps it to the available display
 * work area so a smaller monitor never receives an oversized window. Returns
 * null when no usable state was stored, which means a first launch.
 */
export function sanitizeWindowState(raw: unknown, maxSize?: WindowSize): WindowState | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const record = raw as Record<string, unknown>
  if (
    typeof record.width !== 'number' ||
    !Number.isFinite(record.width) ||
    record.width <= 0 ||
    typeof record.height !== 'number' ||
    !Number.isFinite(record.height) ||
    record.height <= 0
  ) {
    return null
  }
  const limit = (value: number | undefined, min: number): number =>
    value !== undefined && Number.isFinite(value) && value > 0
      ? Math.max(min, Math.floor(value))
      : Number.POSITIVE_INFINITY
  const maxWidth = limit(maxSize?.width, MIN_WINDOW_WIDTH)
  const maxHeight = limit(maxSize?.height, MIN_WINDOW_HEIGHT)
  return {
    width: Math.round(Math.min(maxWidth, Math.max(MIN_WINDOW_WIDTH, record.width))),
    height: Math.round(Math.min(maxHeight, Math.max(MIN_WINDOW_HEIGHT, record.height))),
    maximized: record.maximized === true
  }
}

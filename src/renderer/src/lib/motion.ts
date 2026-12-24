export type MotionSpring =
  | 'spatial-fast'
  | 'spatial-default'
  | 'spatial-slow'
  | 'effects-fast'
  | 'effects-default'
  | 'effects-slow'

export interface IndicatorRect {
  x: number
  width: number
}

function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function parseDuration(value: string): number {
  const trimmed = value.trim()
  if (trimmed.endsWith('ms')) return Number.parseFloat(trimmed)
  if (trimmed.endsWith('s')) return Number.parseFloat(trimmed) * 1000
  return Number.NaN
}

/**
 * Starts a compositor-only FLIP animation for an indicator whose target width
 * and position were already written to CSS. Width stays constant in layout;
 * only transform is animated. Returns null for the first placement, a no-op
 * move, or reduced motion.
 */
export function animateIndicator(
  element: HTMLElement,
  previous: IndicatorRect | null,
  next: IndicatorRect,
  spring: MotionSpring = 'spatial-default'
): Animation | null {
  const indicator = element
  if (!previous || previous.width <= 0 || next.width <= 0) {
    indicator.getAnimations().forEach((animation) => animation.cancel())
    return null
  }
  // A re-render can report the same target rect (for example when the active
  // tab becomes dirty); keep an in-flight transition instead of snapping it.
  if (previous.x === next.x && previous.width === next.width) return null

  const style = getComputedStyle(indicator)
  const duration = parseDuration(style.getPropertyValue(`--webyou-motion-${spring}-duration`))
  const easing = style.getPropertyValue(`--webyou-motion-${spring}-easing`).trim()
  const running = indicator.getAnimations()
  const startTransform =
    running.length > 0
      ? style.transform
      : `translateX(${previous.x}px) scaleX(${previous.width / next.width})`
  for (const animation of running) animation.cancel()

  if (prefersReducedMotion() || !Number.isFinite(duration) || !easing) return null
  return indicator.animate(
    [
      { transform: startTransform },
      { transform: `translateX(${next.x}px) scaleX(1)` }
    ],
    { duration, easing, fill: 'both' }
  )
}

/**
 * True when an overlay's exit animation has fully finished. Overlays pair a
 * short effects fade with a spatial move; the move is longer, so only that
 * event should unmount. Under reduced motion CSS replaces the pair with a
 * single fade-out, which still needs to end the exit presence.
 */
export function isExitAnimationEnd(
  event: Pick<AnimationEvent, 'target' | 'currentTarget' | 'animationName'>,
  spatialKeyframe: string
): boolean {
  if (!event.currentTarget || event.target !== event.currentTarget) return false
  if (event.animationName === spatialKeyframe) return true
  if (event.animationName !== 'fade-out') return false
  const target = event.currentTarget as HTMLElement
  const animations = getComputedStyle(target).animationName
    .split(',')
    .map((name) => name.trim())
  return !animations.includes(spatialKeyframe)
}

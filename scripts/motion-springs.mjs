/**
 * M3 Expressive springs as CSS linear() curves.
 *
 * Material's web motion tokens publish damping ratios and stiffness, not a
 * browser timing function. This module samples the same damped-spring physics
 * (mass 1, zero initial velocity) so CSS and the Web Animations API can use
 * the Expressive scheme without a runtime animation library.
 */

export const MOTION_SPRINGS = {
  'spatial-fast': { damping: 0.9, stiffness: 1400 },
  'spatial-default': { damping: 0.9, stiffness: 700 },
  'spatial-slow': { damping: 0.9, stiffness: 300 },
  'effects-fast': { damping: 1, stiffness: 3800 },
  'effects-default': { damping: 1, stiffness: 1600 },
  'effects-slow': { damping: 1, stiffness: 800 }
}

const SETTLE_TOLERANCE = 0.001
const SAMPLE_COUNT = 32

function springValue(seconds, damping, stiffness) {
  const naturalFrequency = Math.sqrt(stiffness)
  if (Math.abs(damping - 1) < 1e-6) {
    return 1 - (1 + naturalFrequency * seconds) * Math.exp(-naturalFrequency * seconds)
  }
  const dampedFrequency = naturalFrequency * Math.sqrt(1 - damping * damping)
  const envelope = Math.exp(-damping * naturalFrequency * seconds)
  return (
    1 -
    envelope *
      (Math.cos(dampedFrequency * seconds) +
        (damping * naturalFrequency * Math.sin(dampedFrequency * seconds)) / dampedFrequency)
  )
}

export function springDurationMs({ damping, stiffness }) {
  let settledAt = 0
  for (let time = 0; time <= 5; time += 0.0005) {
    if (Math.abs(springValue(time, damping, stiffness) - 1) > SETTLE_TOLERANCE) {
      settledAt = time
    }
  }
  return Math.ceil((settledAt * 1000) / 10) * 10
}

function format(value, digits) {
  const rounded = Number(value.toFixed(digits))
  return Object.is(rounded, -0) ? '0' : String(rounded)
}

export function springEasing({ damping, stiffness }, durationMs) {
  const points = []
  for (let index = 0; index <= SAMPLE_COUNT; index += 1) {
    const progress = index / SAMPLE_COUNT
    const seconds = (progress * durationMs) / 1000
    const value = springValue(seconds, damping, stiffness)
    if (index === 0) {
      points.push('0')
    } else if (index === SAMPLE_COUNT) {
      points.push('1')
    } else {
      points.push(`${format(value, 5)} ${format(progress * 100, 2)}%`)
    }
  }
  return `linear(${points.join(', ')})`
}

export function motionSpringTokens() {
  return Object.entries(MOTION_SPRINGS).flatMap(([name, spring]) => {
    const duration = springDurationMs(spring)
    return [
      [`--webyou-motion-${name}-duration`, `${duration}ms`],
      [`--webyou-motion-${name}-easing`, springEasing(spring, duration)]
    ]
  })
}

/**
 * Emit the published M3 spring damping/stiffness tokens from the same table so
 * the web linear() curves cannot drift from the source parameters.
 */
export function motionSpringParameterTokens() {
  const order = [
    ['default', 'spatial'],
    ['fast', 'spatial'],
    ['slow', 'spatial'],
    ['default', 'effects'],
    ['fast', 'effects'],
    ['slow', 'effects']
  ]
  return order.flatMap(([speed, family]) => {
    const spring = MOTION_SPRINGS[`${family}-${speed}`]
    const prefix = `--md-sys-motion-spring-${speed}-${family}`
    return [
      [`${prefix}-damping`, String(spring.damping)],
      [`${prefix}-stiffness`, String(spring.stiffness)]
    ]
  })
}

import { afterEach, describe, expect, it, vi } from 'vitest'
import { animateIndicator, isExitAnimationEnd } from '../../src/renderer/src/lib/motion'

interface FakeAnimation {
  cancel: ReturnType<typeof vi.fn>
}

interface FakeIndicator {
  getAnimations: () => FakeAnimation[]
  animate: ReturnType<typeof vi.fn>
}

function indicator(running: FakeAnimation[] = []): FakeIndicator {
  return {
    getAnimations: () => running,
    animate: vi.fn(() => ({ cancel: vi.fn() }))
  }
}

function computed(style: Record<string, string>): CSSStyleDeclaration {
  return {
    transform: style.transform ?? 'none',
    animationName: style.animationName ?? 'none',
    getPropertyValue: (property: string) => style[property] ?? ''
  } as unknown as CSSStyleDeclaration
}

function stubEnvironment(options: {
  reduced?: boolean
  style?: Record<string, string>
}): void {
  vi.stubGlobal('window', {
    matchMedia: () => ({ matches: options.reduced ?? false })
  })
  vi.stubGlobal('getComputedStyle', () => computed(options.style ?? {}))
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('animateIndicator', () => {
  const motionStyle = {
    '--webyou-motion-spatial-default-duration': '320ms',
    '--webyou-motion-spatial-default-easing': 'linear(0, 0.5 50%, 1)'
  }

  it('skips the first placement and keeps equal targets from snapping an animation', () => {
    stubEnvironment({ style: motionStyle })
    const element = indicator()
    expect(
      animateIndicator(element as unknown as HTMLElement, null, { x: 10, width: 80 })
    ).toBeNull()
    expect(element.animate).not.toHaveBeenCalled()

    const running = [{ cancel: vi.fn() }]
    const busy = indicator(running)
    expect(
      animateIndicator(busy as unknown as HTMLElement, { x: 10, width: 80 }, { x: 10, width: 80 })
    ).toBeNull()
    expect(running[0].cancel).not.toHaveBeenCalled()
    expect(busy.animate).not.toHaveBeenCalled()
  })

  it('animates a changed target with a compositor-only transform and spring', () => {
    stubEnvironment({ style: motionStyle })
    const element = indicator()
    animateIndicator(element as unknown as HTMLElement, { x: 0, width: 80 }, { x: 90, width: 120 })
    expect(element.animate).toHaveBeenCalledWith(
      [
        { transform: 'translateX(0px) scaleX(0.6666666666666666)' },
        { transform: 'translateX(90px) scaleX(1)' }
      ],
      { duration: 320, easing: 'linear(0, 0.5 50%, 1)', fill: 'both' }
    )
  })

  it('continues from the in-flight transform when interrupted', () => {
    stubEnvironment({
      style: { ...motionStyle, transform: 'matrix(0.8, 0, 0, 1, 40, 0)' }
    })
    const running = [{ cancel: vi.fn() }]
    const element = indicator(running)
    animateIndicator(element as unknown as HTMLElement, { x: 10, width: 80 }, { x: 90, width: 120 })
    expect(running[0].cancel).toHaveBeenCalled()
    expect(element.animate.mock.calls[0][0][0]).toEqual({
      transform: 'matrix(0.8, 0, 0, 1, 40, 0)'
    })
  })

  it('does not animate indicator movement when reduced motion is requested', () => {
    stubEnvironment({ reduced: true, style: motionStyle })
    const element = indicator()
    expect(
      animateIndicator(element as unknown as HTMLElement, { x: 0, width: 80 }, { x: 90, width: 120 })
    ).toBeNull()
    expect(element.animate).not.toHaveBeenCalled()
  })
})

describe('isExitAnimationEnd', () => {
  it('ignores nested animation events and waits for the longer spatial exit', () => {
    stubEnvironment({ style: { animationName: 'fade-out, dialog-move-out' } })
    const panel = {} as EventTarget
    expect(
      isExitAnimationEnd({ target: {}, currentTarget: panel, animationName: 'dialog-move-out' }, 'dialog-move-out')
    ).toBe(false)
    expect(
      isExitAnimationEnd({ target: panel, currentTarget: panel, animationName: 'fade-out' }, 'dialog-move-out')
    ).toBe(false)
    expect(
      isExitAnimationEnd(
        { target: panel, currentTarget: panel, animationName: 'dialog-move-out' },
        'dialog-move-out'
      )
    ).toBe(true)
  })

  it('accepts the reduced-motion fade-out when the spatial exit was replaced', () => {
    stubEnvironment({ style: { animationName: 'fade-out' } })
    const panel = {} as EventTarget
    expect(
      isExitAnimationEnd({ target: panel, currentTarget: panel, animationName: 'fade-out' }, 'dialog-move-out')
    ).toBe(true)
  })
})

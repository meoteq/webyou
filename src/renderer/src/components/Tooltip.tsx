import {
  cloneElement,
  isValidElement,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FocusEvent as ReactFocusEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactElement,
  type ReactNode,
  type Ref
} from 'react'
import { createPortal } from 'react-dom'
import { isKeyboardModality } from '../lib/focus-visible'

type TooltipSide = 'top' | 'bottom' | 'left' | 'right'

interface TooltipProps {
  content: string
  side?: TooltipSide
  children: ReactNode
}

interface TooltipPosition {
  left: number
  top: number
}

interface TriggerProps {
  ref?: Ref<HTMLElement>
  onMouseEnter?: (event: ReactMouseEvent<HTMLElement>) => void
  onMouseLeave?: (event: ReactMouseEvent<HTMLElement>) => void
  onFocus?: (event: ReactFocusEvent<HTMLElement>) => void
  onBlur?: (event: ReactFocusEvent<HTMLElement>) => void
}

const GAP = 8
const MARGIN = 8
// Design decision: M3 publishes no tooltip timing; keep the reveal calm.
const SHOW_DELAY = 450
const HIDE_DELAY = 250

const OPPOSITE_SIDE: Record<TooltipSide, TooltipSide> = {
  top: 'bottom',
  bottom: 'top',
  left: 'right',
  right: 'left'
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max))
}

function setRef(ref: Ref<HTMLElement> | undefined, node: HTMLElement | null): void {
  if (typeof ref === 'function') ref(node)
  else if (ref) ref.current = node
}

function place(
  anchor: DOMRect,
  tooltip: DOMRect,
  side: TooltipSide,
  viewportWidth: number,
  viewportHeight: number
): { left: number; top: number; fits: boolean } {
  const maxLeft = Math.max(MARGIN, viewportWidth - tooltip.width - MARGIN)
  const maxTop = Math.max(MARGIN, viewportHeight - tooltip.height - MARGIN)
  const centeredLeft = anchor.left + anchor.width / 2 - tooltip.width / 2
  const centeredTop = anchor.top + anchor.height / 2 - tooltip.height / 2

  switch (side) {
    case 'top': {
      const top = anchor.top - GAP - tooltip.height
      return {
        left: clamp(centeredLeft, MARGIN, maxLeft),
        top,
        fits: top >= MARGIN
      }
    }
    case 'bottom': {
      const top = anchor.bottom + GAP
      return {
        left: clamp(centeredLeft, MARGIN, maxLeft),
        top,
        fits: top + tooltip.height <= viewportHeight - MARGIN
      }
    }
    case 'left': {
      const left = anchor.left - GAP - tooltip.width
      return {
        left,
        top: clamp(centeredTop, MARGIN, maxTop),
        fits: left >= MARGIN
      }
    }
    case 'right': {
      const left = anchor.right + GAP
      return {
        left,
        top: clamp(centeredTop, MARGIN, maxTop),
        fits: left + tooltip.width <= viewportWidth - MARGIN
      }
    }
  }
}

function computePosition(anchor: DOMRect, tooltip: DOMRect, side: TooltipSide): TooltipPosition {
  const viewportWidth = window.innerWidth
  const viewportHeight = window.innerHeight
  const maxLeft = Math.max(MARGIN, viewportWidth - tooltip.width - MARGIN)
  const maxTop = Math.max(MARGIN, viewportHeight - tooltip.height - MARGIN)
  const preferred = place(anchor, tooltip, side, viewportWidth, viewportHeight)
  const chosen = preferred.fits
    ? preferred
    : place(anchor, tooltip, OPPOSITE_SIDE[side], viewportWidth, viewportHeight)
  const fallback = chosen.fits ? chosen : preferred
  return {
    left: clamp(fallback.left, MARGIN, maxLeft),
    top: clamp(fallback.top, MARGIN, maxTop)
  }
}

/**
 * Accessible tooltip for controls that must stay visible in any container.
 * The trigger keeps its own accessible name; the tooltip is portaled to the
 * body with fixed positioning so overflow-hidden panes and scrolling dialog
 * bodies cannot clip it. It flips to the opposite side and clamps to the
 * viewport, can be hovered, and closes on Escape, blur, or pointer leave.
 */
export function Tooltip({ content, side = 'top', children }: TooltipProps): ReactNode {
  const anchorRef = useRef<HTMLElement | null>(null)
  const tooltipRef = useRef<HTMLDivElement | null>(null)
  const childRef = useRef<Ref<HTMLElement> | undefined>(undefined)
  const [open, setOpen] = useState(false)
  const [position, setPosition] = useState<TooltipPosition | null>(null)
  const showTimer = useRef<number | null>(null)
  const hideTimer = useRef<number | null>(null)

  const clearTimers = (): void => {
    if (showTimer.current !== null) {
      window.clearTimeout(showTimer.current)
      showTimer.current = null
    }
    if (hideTimer.current !== null) {
      window.clearTimeout(hideTimer.current)
      hideTimer.current = null
    }
  }

  const show = (immediate: boolean): void => {
    clearTimers()
    if (open) return
    if (immediate) {
      setOpen(true)
      return
    }
    showTimer.current = window.setTimeout(() => {
      showTimer.current = null
      setOpen(true)
    }, SHOW_DELAY)
  }

  const hide = (delay: number): void => {
    if (showTimer.current !== null) {
      window.clearTimeout(showTimer.current)
      showTimer.current = null
    }
    if (hideTimer.current !== null) {
      window.clearTimeout(hideTimer.current)
      hideTimer.current = null
    }
    if (delay <= 0) {
      setOpen(false)
      return
    }
    hideTimer.current = window.setTimeout(() => {
      hideTimer.current = null
      setOpen(false)
    }, delay)
  }

  useEffect(() => clearTimers, [])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      // A tooltip is not a modal layer: let Escape also close an enclosing
      // dialog or menu instead of requiring a second press.
      setOpen(false)
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [open])

  useLayoutEffect(() => {
    if (!open) {
      setPosition(null)
      return
    }
    const update = (): void => {
      const anchor = anchorRef.current
      const tooltip = tooltipRef.current
      if (!anchor || !tooltip) return
      const next = computePosition(
        anchor.getBoundingClientRect(),
        tooltip.getBoundingClientRect(),
        side
      )
      setPosition((current) =>
        current && current.left === next.left && current.top === next.top ? current : next
      )
    }
    update()
    window.addEventListener('resize', update)
    window.addEventListener('scroll', update, true)
    return () => {
      window.removeEventListener('resize', update)
      window.removeEventListener('scroll', update, true)
    }
  }, [open, content, side])

  const setAnchor = useCallback((node: HTMLElement | null) => {
    anchorRef.current = node
    setRef(childRef.current, node)
  }, [])

  if (!isValidElement(children)) return children
  const child = children as ReactElement<TriggerProps>
  const childProps = child.props
  childRef.current = childProps.ref

  const trigger = cloneElement(child, {
    ref: setAnchor,
    onMouseEnter: (event: ReactMouseEvent<HTMLElement>) => {
      childProps.onMouseEnter?.(event)
      show(false)
    },
    onMouseLeave: (event: ReactMouseEvent<HTMLElement>) => {
      childProps.onMouseLeave?.(event)
      hide(HIDE_DELAY)
    },
    onFocus: (event: ReactFocusEvent<HTMLElement>) => {
      childProps.onFocus?.(event)
      // Keyboard focus shows the tooltip immediately; clicking a control with
      // the pointer should not leave a tooltip open after the click.
      if (isKeyboardModality()) show(true)
    },
    onBlur: (event: ReactFocusEvent<HTMLElement>) => {
      childProps.onBlur?.(event)
      hide(0)
    }
  })

  return (
    <>
      {trigger}
      {open
        ? createPortal(
            <div
              ref={tooltipRef}
              role="tooltip"
              className="md-tooltip"
              style={{
                left: position?.left ?? 0,
                top: position?.top ?? 0,
                visibility: position ? 'visible' : 'hidden'
              }}
              onMouseEnter={clearTimers}
              onMouseLeave={() => hide(HIDE_DELAY)}
            >
              {content}
            </div>,
            document.body
          )
        : null}
    </>
  )
}

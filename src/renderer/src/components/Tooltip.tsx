import {
  useLayoutEffect,
  useEffect,
  useRef,
  useState,
  type ReactNode
} from 'react'
import { createPortal } from 'react-dom'

interface TooltipProps {
  content: string
  side?: 'top' | 'bottom'
  children: ReactNode
}

interface TooltipPosition {
  left: number
  top: number
}

const GAP = 8
const MARGIN = 8
const SHOW_DELAY = 400
const HIDE_DELAY = 250

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max))
}

/**
 * Accessible tooltip for controls whose content must stay visible inside the
 * window. The trigger keeps its own accessible name; the tooltip is portaled
 * so overflow-hidden panes cannot clip it, can be hovered, and closes on
 * Escape, blur, or pointer leave.
 */
export function Tooltip({ content, side = 'top', children }: TooltipProps): ReactNode {
  const anchorRef = useRef<HTMLSpanElement | null>(null)
  const tooltipRef = useRef<HTMLDivElement | null>(null)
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
      event.stopPropagation()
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
      const rect = anchor.getBoundingClientRect()
      const tooltipRect = tooltip.getBoundingClientRect()
      const above = rect.top - GAP - tooltipRect.height
      const below = rect.bottom + GAP
      let top = side === 'top' ? above : below
      if (side === 'top' && top < MARGIN) {
        top = below + tooltipRect.height > window.innerHeight - MARGIN ? above : below
      } else if (side === 'bottom' && top + tooltipRect.height > window.innerHeight - MARGIN) {
        top = above >= MARGIN ? above : below
      }
      top = clamp(top, MARGIN, window.innerHeight - tooltipRect.height - MARGIN)
      const left = clamp(
        rect.left + rect.width / 2 - tooltipRect.width / 2,
        MARGIN,
        window.innerWidth - tooltipRect.width - MARGIN
      )
      setPosition((current) =>
        current && current.left === left && current.top === top ? current : { left, top }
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

  return (
    <>
      <span
        ref={anchorRef}
        className="md-tooltip-anchor"
        onMouseEnter={() => show(false)}
        onMouseLeave={() => hide(HIDE_DELAY)}
        onFocus={() => show(true)}
        onBlur={() => hide(0)}
      >
        {children}
      </span>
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

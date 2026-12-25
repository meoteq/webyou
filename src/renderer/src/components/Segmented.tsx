import { useCallback, useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'
import { animateIndicator, type IndicatorRect } from '../lib/motion'
import { Icon, type IconName } from './Icon'
import { Tooltip } from './Tooltip'

export interface SegmentedOption<T extends string> {
  id: T
  /** Visible label, also used as the accessible name for icon-only segments. */
  label: string
  icon?: IconName
  iconOnly?: boolean
}

interface SegmentedGroupProps<T extends string> {
  value: T
  options: readonly SegmentedOption<T>[]
  onChange: (value: T) => void
  label: string
  className?: string
}

/**
 * Material 3 Expressive connected button group.
 *
 * Segments keep a 2dp gap inside one pill container. A single measured indicator
 * slides between segments instead of every button swapping its own background, and
 * pressing a segment briefly squeezes its neighbours (see app.css) without
 * shifting the surrounding layout.
 */
export function SegmentedGroup<T extends string>({
  value,
  options,
  onChange,
  label,
  className
}: SegmentedGroupProps<T>): ReactNode {
  const groupRef = useRef<HTMLDivElement | null>(null)
  const previousRect = useRef<IndicatorRect | null>(null)

  const measure = useCallback((animate = false): void => {
    const group = groupRef.current
    const selected = group?.querySelector<HTMLElement>('[data-selected="true"]')
    if (!group || !selected) return
    // Layout offsets are unaffected by ancestor transforms such as the dialog
    // opening scale, so the indicator stays aligned even if measured mid-open.
    const next = {
      x: selected.offsetLeft,
      width: selected.offsetWidth
    }
    group.style.setProperty('--seg-x', `${next.x}px`)
    group.style.setProperty('--seg-w', `${next.width}px`)
    const indicator = group.querySelector<HTMLElement>('.segmented__indicator')
    if (indicator) {
      if (animate) {
        animateIndicator(indicator, previousRect.current, next)
      } else {
        indicator.getAnimations().forEach((animation) => animation.cancel())
      }
    }
    previousRect.current = next
  }, [])

  useLayoutEffect(() => {
    measure(true)
  }, [measure, value, options.length])

  useEffect(() => {
    const group = groupRef.current
    if (!group) return
    const observer = new ResizeObserver(() => measure(false))
    observer.observe(group)
    for (const button of group.querySelectorAll<HTMLElement>('button')) {
      observer.observe(button)
    }
    void document.fonts?.ready.then(() => measure(false)).catch(() => undefined)
    return () => observer.disconnect()
  }, [measure, options.length])

  return (
    <div
      ref={groupRef}
      className={`segmented${className ? ` ${className}` : ''}`}
      role="group"
      aria-label={label}
    >
      <span className="segmented__indicator" aria-hidden="true" />
      {options.map((option) => {
        const selected = option.id === value
        const button = (
          <button
            key={option.iconOnly ? undefined : option.id}
            type="button"
            className={`segmented__button${option.iconOnly ? ' segmented__button--icon' : ''}${
              selected ? ' is-selected' : ''
            }`}
            aria-label={option.iconOnly ? option.label : undefined}
            aria-pressed={selected}
            data-selected={selected || undefined}
            onClick={() => onChange(option.id)}
          >
            {option.icon ? <Icon name={option.icon} size={option.iconOnly ? 20 : 18} /> : null}
            {option.iconOnly ? null : <span>{option.label}</span>}
          </button>
        )
        return option.iconOnly ? (
          <Tooltip key={option.id} content={option.label} side="bottom">
            {button}
          </Tooltip>
        ) : (
          button
        )
      })}
    </div>
  )
}

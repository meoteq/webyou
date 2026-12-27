import {
  useEffect,
  useRef,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode
} from 'react'

interface SliderProps {
  min: number
  max: number
  step?: number
  value: number
  onChange: (value: number) => void
  /** Fires once the value is committed (for example, when a drag ends). */
  onCommit?: (value: number) => void
  label: string
  valueText?: string
  className?: string
}

/**
 * Material 3 Expressive standard slider (XS, material-web labs/gb):
 * 16dp track with 8dp outer / 2dp inner corners, 4×44dp handle
 * (2dp while focused or pressed), 6dp active-handle leading space, 4dp
 * boundary stops, and a 40dp state layer. The native range input stays on
 * top for pointer, keyboard, and AT support.
 */
export function Slider({
  min,
  max,
  step = 1,
  value,
  onChange,
  onCommit,
  label,
  valueText,
  className
}: SliderProps): ReactNode {
  const spaceHeld = useRef(false)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const onCommitRef = useRef(onCommit)
  onCommitRef.current = onCommit
  const fraction = max === min ? 0 : Math.min(1, Math.max(0, (value - min) / (max - min)))
  const style = { '--md-slider-fraction': fraction } as CSSProperties

  useEffect(() => {
    const input = inputRef.current
    if (!input) return
    const handleChange = (): void => {
      const next = Number(input.value)
      if (Number.isFinite(next)) onCommitRef.current?.(Math.min(max, Math.max(min, next)))
    }
    input.addEventListener('change', handleChange)
    return () => input.removeEventListener('change', handleChange)
  }, [max, min])

  const commit = (next: number): void => {
    onChange(Math.min(max, Math.max(min, next)))
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === ' ') {
      spaceHeld.current = true
      event.preventDefault()
      return
    }
    if (!spaceHeld.current) return
    const direction =
      event.key === 'ArrowRight' || event.key === 'ArrowUp'
        ? 1
        : event.key === 'ArrowLeft' || event.key === 'ArrowDown'
          ? -1
          : 0
    if (direction === 0) return
    event.preventDefault()
    const largeStep = Math.max(step, Math.round((max - min) / 10 / step) * step)
    const next = Math.min(max, Math.max(min, value + direction * largeStep))
    commit(next)
    onCommitRef.current?.(next)
  }

  return (
    <div className={`md-slider${className ? ` ${className}` : ''}`} style={style}>
      <input
        ref={inputRef}
        type="range"
        className="md-slider__input"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-label={label}
        aria-valuetext={valueText}
        onChange={(event) => commit(Number(event.target.value))}
        onKeyDown={onKeyDown}
        onKeyUp={(event) => {
          if (event.key === ' ') spaceHeld.current = false
        }}
        onBlur={() => {
          spaceHeld.current = false
        }}
      />
      <div className="md-slider__track" aria-hidden="true">
        <span className="md-slider__active" />
        <span className="md-slider__inactive" />
        <span
          className={`md-slider__stop md-slider__stop--start${fraction <= 0 ? ' is-selected' : ''}`}
        />
        <span
          className={`md-slider__stop md-slider__stop--end${fraction >= 1 ? ' is-selected' : ''}`}
        />
      </div>
      <span className="md-slider__handle" aria-hidden="true">
        {valueText ? <span className="md-slider__value">{valueText}</span> : null}
      </span>
      <span className="md-slider__focus-ring" aria-hidden="true" />
    </div>
  )
}

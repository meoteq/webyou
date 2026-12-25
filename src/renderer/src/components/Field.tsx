import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type InputHTMLAttributes,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type Ref
} from 'react'
import { createPortal } from 'react-dom'
import { Icon } from './Icon'
import { isExitAnimationEnd } from '../lib/motion'
import { useExitPresence } from '../lib/useExitPresence'

interface SupportingProps {
  hint?: ReactNode
  error?: ReactNode
  hintId: string
  errorId: string
}

function hasContent(value: ReactNode): boolean {
  return value !== undefined && value !== null && value !== false && value !== ''
}

function Supporting({ hint, error, hintId, errorId }: SupportingProps): ReactNode {
  const showError = hasContent(error)
  const showHint = !showError && hasContent(hint)
  if (!showError && !showHint) return null
  return (
    <p
      id={showError ? errorId : hintId}
      className={showError ? 'md-field__error' : 'md-field__hint'}
      role={showError ? 'alert' : undefined}
    >
      {showError ? error : hint}
    </p>
  )
}

function describedBy(
  showError: boolean,
  showHint: boolean,
  errorId: string,
  hintId: string
): string | undefined {
  if (showError) return errorId
  if (showHint) return hintId
  return undefined
}

export interface TextFieldProps
  extends Omit<
    InputHTMLAttributes<HTMLInputElement>,
    'value' | 'onChange' | 'className' | 'id' | 'placeholder'
  > {
  label: string
  value: string
  onChange: (value: string) => void
  placeholder?: string
  hint?: ReactNode
  error?: ReactNode
  mono?: boolean
  trailing?: ReactNode
  inputRef?: Ref<HTMLInputElement>
  className?: string
}

/**
 * M3 Expressive outlined text field: 56 dp container, 4 dp (CornerExtraSmall)
 * corners and a persistent label that floats inside the container once the
 * field is focused or filled. Supporting text is linked with aria-describedby;
 * errors replace the hint and set aria-invalid.
 */
export function TextField({
  label,
  value,
  onChange,
  placeholder,
  hint,
  error,
  mono = false,
  trailing,
  inputRef,
  className,
  autoFocus,
  ...rest
}: TextFieldProps): ReactNode {
  const id = useId()
  const hintId = useId()
  const errorId = useId()
  const showError = hasContent(error)
  const showHint = hasContent(hint)

  const control = (
    <div className={`md-field__box${value.length > 0 ? ' is-filled' : ''}`}>
      <label className="md-field__label" htmlFor={id}>
        {label}
      </label>
      <input
        {...rest}
        ref={inputRef}
        id={id}
        autoFocus={autoFocus}
        data-autofocus={autoFocus ? '' : undefined}
        className={`md-field__input${mono ? ' md-field__input--mono' : ''}`}
        value={value}
        // A placeholder of one space keeps :placeholder-shown usable when the
        // field has no visible placeholder of its own.
        placeholder={placeholder && placeholder.length > 0 ? placeholder : ' '}
        aria-invalid={showError || undefined}
        aria-describedby={describedBy(showError, showHint, errorId, hintId)}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  )

  return (
    <div className={`md-field${showError ? ' md-field--error' : ''}${className ? ` ${className}` : ''}`}>
      {trailing ? (
        <div className="md-field__row">
          {control}
          {trailing}
        </div>
      ) : (
        control
      )}
      <Supporting hint={hint} error={error} hintId={hintId} errorId={errorId} />
    </div>
  )
}

export interface SelectOption {
  value: string
  label: string
  disabled?: boolean
}

export interface SelectFieldProps {
  label: string
  value: string
  options: readonly SelectOption[]
  onChange: (value: string) => void
  hint?: ReactNode
  error?: ReactNode
  disabled?: boolean
  className?: string
}

interface SelectPosition {
  left: number
  top: number
  width: number
  origin: string
  enterY: string
}

const INITIAL_POSITION: SelectPosition = {
  left: 0,
  top: 0,
  width: 0,
  origin: 'top left',
  enterY: '-4px'
}

function firstEnabledIndex(options: readonly SelectOption[]): number {
  return options.findIndex((option) => !option.disabled)
}

function lastEnabledIndex(options: readonly SelectOption[]): number {
  for (let index = options.length - 1; index >= 0; index -= 1) {
    if (!options[index].disabled) return index
  }
  return -1
}

function nextEnabledIndex(
  options: readonly SelectOption[],
  from: number,
  delta: 1 | -1
): number {
  const count = options.length
  if (count === 0) return -1
  let index = from
  if (index < 0) index = delta > 0 ? -1 : 0
  for (let step = 0; step < count; step += 1) {
    index = (index + delta + count) % count
    if (!options[index].disabled) return index
  }
  return -1
}

/**
 * M3 Expressive exposed select: an outlined field trigger plus a floating
 * listbox menu. It follows the APG select-only combobox pattern so focus stays
 * on the trigger while the active option is exposed via aria-activedescendant.
 */
export function SelectField({
  label,
  value,
  options,
  onChange,
  hint,
  error,
  disabled = false,
  className
}: SelectFieldProps): ReactNode {
  const triggerId = useId()
  const labelId = useId()
  const listboxId = useId()
  const hintId = useId()
  const errorId = useId()
  const showError = hasContent(error)
  const showHint = hasContent(hint)

  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const listboxRef = useRef<HTMLDivElement | null>(null)
  const typeaheadRef = useRef<{ buffer: string; time: number; timer: number | null }>({
    buffer: '',
    time: 0,
    timer: null
  })
  const [open, setOpen] = useState(false)
  const [keyboardMode, setKeyboardMode] = useState(false)
  const [activeIndex, setActiveIndex] = useState(-1)
  const [position, setPosition] = useState<SelectPosition>(INITIAL_POSITION)
  const { mounted, closing, finish } = useExitPresence(open)

  const selectedIndex = options.findIndex((option) => option.value === value)
  const selected = selectedIndex >= 0 ? options[selectedIndex] : undefined
  const activeOption =
    open && activeIndex >= 0 && activeIndex < options.length ? options[activeIndex] : undefined

  const reposition = useCallback((): void => {
    const trigger = triggerRef.current
    const menu = listboxRef.current
    if (!trigger || !menu) return

    const margin = 8
    const gap = 4
    const viewportWidth = window.innerWidth
    const viewportHeight = window.innerHeight
    const anchor = trigger.getBoundingClientRect()
    const width = Math.min(anchor.width, viewportWidth - margin * 2)

    menu.style.minWidth = `${width}px`
    const rect = menu.getBoundingClientRect()
    const menuWidth = Math.min(rect.width, viewportWidth - margin * 2)
    const menuHeight = Math.min(rect.height, viewportHeight - margin * 2)
    const left = Math.max(
      margin,
      Math.min(anchor.left, viewportWidth - menuWidth - margin)
    )
    const spaceBelow = viewportHeight - anchor.bottom - margin
    const spaceAbove = anchor.top - margin
    const openAbove =
      spaceBelow < Math.min(menuHeight, 240) && spaceAbove > spaceBelow
    const preferredTop = openAbove
      ? anchor.top - gap - menuHeight
      : anchor.bottom + gap
    const top = Math.max(
      margin,
      Math.min(preferredTop, viewportHeight - menuHeight - margin)
    )
    const next: SelectPosition = {
      left,
      top,
      width,
      origin: `${openAbove ? 'bottom' : 'top'} left`,
      enterY: openAbove ? '4px' : '-4px'
    }
    setPosition((previous) =>
      previous.left === next.left &&
      previous.top === next.top &&
      previous.width === next.width &&
      previous.origin === next.origin &&
      previous.enterY === next.enterY
        ? previous
        : next
    )
  }, [])

  const clearTypeahead = useCallback((): void => {
    const state = typeaheadRef.current
    if (state.timer !== null) window.clearTimeout(state.timer)
    state.buffer = ''
    state.time = 0
    state.timer = null
  }, [])

  const close = useCallback((): void => {
    clearTypeahead()
    setOpen(false)
  }, [clearTypeahead])

  const closeAndFocus = useCallback((): void => {
    close()
    triggerRef.current?.focus({ preventScroll: true })
  }, [close])

  const openMenu = useCallback(
    (
      startAt: 'selected' | 'first' | 'last' = 'selected',
      viaKeyboard = false
    ): void => {
      if (disabled || options.length === 0) return
      let index =
        startAt === 'first'
          ? firstEnabledIndex(options)
          : startAt === 'last'
            ? lastEnabledIndex(options)
            : selectedIndex
      if (index < 0 || options[index]?.disabled) index = firstEnabledIndex(options)
      if (index < 0) return
      clearTypeahead()
      setKeyboardMode(viaKeyboard)
      setActiveIndex(index)
      setPosition(INITIAL_POSITION)
      setOpen(true)
    },
    [clearTypeahead, disabled, options, selectedIndex]
  )

  const choose = useCallback(
    (option: SelectOption): void => {
      if (option.disabled) return
      if (option.value !== value) onChange(option.value)
      closeAndFocus()
    },
    [closeAndFocus, onChange, value]
  )

  const selectActive = (): void => {
    if (activeIndex >= 0 && activeIndex < options.length) {
      choose(options[activeIndex])
    }
  }

  const typeahead = useCallback(
    (character: string): void => {
      const state = typeaheadRef.current
      const now = Date.now()
      if (now - state.time > 600) state.buffer = ''
      state.buffer += character.toLocaleLowerCase()
      state.time = now
      if (state.timer !== null) window.clearTimeout(state.timer)
      state.timer = window.setTimeout(() => {
        state.buffer = ''
        state.timer = null
      }, 600)

      const buffer = state.buffer
      for (let offset = 1; offset <= options.length; offset += 1) {
        const index = (Math.max(activeIndex, -1) + offset) % options.length
        const option = options[index]
        if (
          option &&
          !option.disabled &&
          option.label.toLocaleLowerCase().startsWith(buffer)
        ) {
          setActiveIndex(index)
          return
        }
      }
    },
    [activeIndex, options]
  )

  // Escape belongs to the open listbox, not to an enclosing dialog.
  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      closeAndFocus()
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [open, closeAndFocus])

  useEffect(() => () => clearTypeahead(), [clearTypeahead])

  useLayoutEffect(() => {
    if (!open) return
    reposition()
    const onViewportChange = (event?: Event): void => {
      if (
        event?.type === 'scroll' &&
        event.target instanceof Node &&
        listboxRef.current?.contains(event.target)
      ) {
        return
      }
      reposition()
    }
    window.addEventListener('resize', onViewportChange)
    window.addEventListener('scroll', onViewportChange, true)
    return () => {
      window.removeEventListener('resize', onViewportChange)
      window.removeEventListener('scroll', onViewportChange, true)
    }
  }, [open, options.length, reposition])

  useEffect(() => {
    if (!open || activeIndex < 0) return
    const option = listboxRef.current?.querySelector<HTMLElement>(
      `[data-option-index="${activeIndex}"]`
    )
    option?.scrollIntoView({ block: 'nearest' })
  }, [open, activeIndex])

  const moveActive = (delta: 1 | -1): void => {
    const next = nextEnabledIndex(options, activeIndex, delta)
    if (next >= 0) setActiveIndex(next)
  }

  const onTriggerKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>): void => {
    if (disabled) return
    if (!open) {
      switch (event.key) {
        case 'ArrowDown':
        case 'ArrowUp':
        case 'Enter':
        case ' ':
          event.preventDefault()
          openMenu('selected', true)
          return
        case 'Home':
          event.preventDefault()
          openMenu('first', true)
          return
        case 'End':
          event.preventDefault()
          openMenu('last', true)
          return
        default:
          if (
            event.key.length === 1 &&
            !event.ctrlKey &&
            !event.metaKey &&
            !event.altKey
          ) {
            openMenu('selected', true)
          }
          return
      }
    }

    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault()
        setKeyboardMode(true)
        moveActive(1)
        break
      case 'ArrowUp':
        event.preventDefault()
        setKeyboardMode(true)
        moveActive(-1)
        break
      case 'Home':
        event.preventDefault()
        setKeyboardMode(true)
        {
          const first = firstEnabledIndex(options)
          if (first >= 0) setActiveIndex(first)
        }
        break
      case 'End':
        event.preventDefault()
        setKeyboardMode(true)
        {
          const last = lastEnabledIndex(options)
          if (last >= 0) setActiveIndex(last)
        }
        break
      case 'Enter':
      case ' ':
        event.preventDefault()
        selectActive()
        break
      case 'Escape':
        event.preventDefault()
        event.stopPropagation()
        closeAndFocus()
        break
      case 'Tab':
        close()
        break
      default:
        if (
          event.key.length === 1 &&
          !event.ctrlKey &&
          !event.metaKey &&
          !event.altKey
        ) {
          event.preventDefault()
          setKeyboardMode(true)
          typeahead(event.key)
        }
        break
    }
  }

  const menuStyle = {
    left: position.left,
    top: position.top,
    minWidth: position.width > 0 ? `${position.width}px` : undefined,
    transformOrigin: position.origin,
    '--menu-enter-y': position.enterY
  } as CSSProperties

  return (
    <div className={`md-field${showError ? ' md-field--error' : ''}${className ? ` ${className}` : ''}`}>
      <div className="md-field__box md-field__box--select is-filled">
        <span id={labelId} className="md-field__label">
          {label}
        </span>
        <button
          ref={triggerRef}
          id={triggerId}
          type="button"
          role="combobox"
          className="md-field__input md-select__trigger"
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={open ? listboxId : undefined}
          aria-activedescendant={
            activeOption ? `${listboxId}-option-${activeIndex}` : undefined
          }
          aria-labelledby={labelId}
          aria-invalid={showError || undefined}
          aria-describedby={describedBy(showError, showHint, errorId, hintId)}
          disabled={disabled}
          onClick={() => (open ? closeAndFocus() : openMenu('selected', false))}
          onKeyDown={onTriggerKeyDown}
        >
          <span className="md-select__value">{selected?.label ?? ''}</span>
          <Icon name="chevronDown" size={20} className="md-select__icon" />
        </button>
      </div>
      <Supporting hint={hint} error={error} hintId={hintId} errorId={errorId} />

      {mounted
        ? createPortal(
            <div
              className={`md-menu-scrim${closing ? ' is-closing' : ''}`}
              aria-hidden={closing || undefined}
              onMouseDown={(event) => {
                if (!closing && event.target === event.currentTarget) closeAndFocus()
              }}
              onContextMenu={(event) => {
                event.preventDefault()
                if (!closing) closeAndFocus()
              }}
            >
              <div
                ref={listboxRef}
                id={listboxId}
                role="listbox"
                aria-labelledby={labelId}
                aria-hidden={closing || undefined}
                tabIndex={-1}
                className={`md-menu md-select-menu${
                  keyboardMode ? ' is-keyboard' : ''
                }${closing ? ' is-closing' : ''}`}
                style={menuStyle}
                onMouseDown={(event) => event.stopPropagation()}
                onAnimationEnd={(event) => {
                  if (closing && isExitAnimationEnd(event, 'menu-move-out')) finish()
                }}
              >
                {options.map((option, index) => {
                  const isSelected = option.value === value
                  const isActive = index === activeIndex
                  return (
                    <div
                      key={option.value}
                      id={`${listboxId}-option-${index}`}
                      role="option"
                      aria-selected={isSelected}
                      aria-disabled={option.disabled || undefined}
                      tabIndex={-1}
                      data-option-index={index}
                      className={`md-menu__item md-select-menu__option${
                        isSelected ? ' is-selected' : ''
                      }${isActive ? ' is-active' : ''}${
                        option.disabled ? ' is-disabled' : ''
                      }`}
                      onMouseDown={(event) => event.preventDefault()}
                      onMouseEnter={() => {
                        if (option.disabled) return
                        setKeyboardMode(false)
                        setActiveIndex(index)
                      }}
                      onClick={() => choose(option)}
                    >
                      <span className="md-menu__label">{option.label}</span>
                      <span className="md-select-menu__check" aria-hidden="true">
                        {isSelected ? <Icon name="check" size={20} /> : null}
                      </span>
                    </div>
                  )
                })}
              </div>
            </div>,
            document.body
          )
        : null}
    </div>
  )
}

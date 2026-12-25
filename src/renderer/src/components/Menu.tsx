import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode
} from 'react'
import { createPortal } from 'react-dom'
import { Icon, type IconName } from './Icon'
import { isExitAnimationEnd } from '../lib/motion'
import { useExitPresence } from '../lib/useExitPresence'
import { isKeyboardModality } from '../lib/focus-visible'

export interface MenuItemSpec {
  id: string
  label: string
  icon?: IconName
  danger?: boolean
  disabled?: boolean
  separatorBefore?: boolean
  /** Visible hint on the trailing side, e.g. "Ctrl + C". */
  shortcut?: string
  /** Machine-readable combination for `aria-keyshortcuts`, e.g. "Control+C". */
  keyShortcut?: string
}

interface ContextMenuProps {
  open: boolean
  x: number
  y: number
  items: MenuItemSpec[]
  onSelect: (id: string) => void
  onClose: () => void
  /** Accessible name for the menu. */
  label?: string
  className?: string
  /**
   * Element that receives focus again when the menu closes. Defaults to
   * whatever was focused when the menu opened.
   */
  restoreFocus?: HTMLElement | null
}

export function ContextMenu({
  open,
  x,
  y,
  items,
  onSelect,
  onClose,
  label,
  className,
  restoreFocus
}: ContextMenuProps): ReactNode {
  const menuRef = useRef<HTMLDivElement | null>(null)
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([])
  const itemsRef = useRef(items)
  itemsRef.current = items
  const restoreRef = useRef<HTMLElement | null>(null)
  const { mounted, closing, finish } = useExitPresence(open)
  const [keyboardMode, setKeyboardMode] = useState(false)
  const contentRef = useRef({ x, y, items, label, className })
  if (open) contentRef.current = { x, y, items, label, className }
  const view = open ? { x, y, items, label, className } : contentRef.current
  const positionRef = useRef({ left: x, top: y })

  const closeAndRestore = useCallback((): void => {
    const target = restoreRef.current
    restoreRef.current = null
    onClose()
    if (target?.isConnected) target.focus({ preventScroll: true })
  }, [onClose])

  // Pointer-opened menus must not inherit a keyboard focus ring when the
  // previously focused text field always matches :focus-visible.
  useLayoutEffect(() => {
    if (open) setKeyboardMode(isKeyboardModality())
  }, [open])

  // Keep the menu inside the window and grow it from the clicked corner.
  useLayoutEffect(() => {
    if (!open || !menuRef.current) return
    const menu = menuRef.current
    const rect = menu.getBoundingClientRect()
    const left = Math.max(8, Math.min(x, window.innerWidth - rect.width - 8))
    const top = Math.max(8, Math.min(y, window.innerHeight - rect.height - 8))
    positionRef.current = { left, top }
    menu.style.left = `${left}px`
    menu.style.top = `${top}px`
    menu.style.transformOrigin = `${left < x ? 'right' : 'left'} ${top < y ? 'bottom' : 'top'}`
    // A menu clamped upward grows from its bottom edge and enters from below.
    menu.style.setProperty('--menu-enter-y', top < y ? '4px' : '-4px')
  }, [open, x, y, items.length])

  // M3 menus focus their first item on open and return focus on close.
  useEffect(() => {
    if (!open) return
    restoreRef.current = restoreFocus ?? (document.activeElement as HTMLElement | null)
    const list = itemsRef.current
    const firstEnabled = list.findIndex((item) => !item.disabled)
    const index = firstEnabled === -1 ? 0 : firstEnabled
    const timer = window.setTimeout(() => {
      itemRefs.current[index]?.focus({ preventScroll: true })
    }, 0)
    return () => {
      window.clearTimeout(timer)
      restoreRef.current = null
    }
  }, [open, restoreFocus])

  // Escape must close the menu before an underlying dialog sees the key.
  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      closeAndRestore()
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [open, closeAndRestore])

  const moveFocus = (delta: number): void => {
    const list = itemRefs.current
    if (list.length === 0) return
    const current = list.findIndex((element) => element === document.activeElement)
    const start = current === -1 ? (delta > 0 ? -1 : 0) : current
    const next = (start + delta + list.length) % list.length
    list[next]?.focus({ preventScroll: true })
  }

  const onMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault()
        setKeyboardMode(true)
        moveFocus(1)
        break
      case 'ArrowUp':
        event.preventDefault()
        setKeyboardMode(true)
        moveFocus(-1)
        break
      case 'Home':
        event.preventDefault()
        setKeyboardMode(true)
        itemRefs.current[0]?.focus({ preventScroll: true })
        break
      case 'End':
        event.preventDefault()
        setKeyboardMode(true)
        itemRefs.current[itemRefs.current.length - 1]?.focus({ preventScroll: true })
        break
      case 'Tab':
        // Return focus to the trigger; the browser then moves it onward.
        closeAndRestore()
        break
      default:
        break
    }
  }

  if (!mounted) return null

  return createPortal(
    <div
      className={`md-menu-scrim${closing ? ' is-closing' : ''}`}
      aria-hidden={closing || undefined}
      onMouseDown={(event) => {
        if (!closing && event.target === event.currentTarget) closeAndRestore()
      }}
      onContextMenu={(event) => {
        event.preventDefault()
        if (!closing) closeAndRestore()
      }}
    >
      <div
        ref={menuRef}
        role="menu"
        aria-label={view.label}
        className={`md-menu${keyboardMode ? ' is-keyboard' : ''}${
          view.className ? ` ${view.className}` : ''
        }${closing ? ' is-closing' : ''}`}
        style={
          closing
            ? { left: positionRef.current.left, top: positionRef.current.top }
            : { left: view.x, top: view.y }
        }
        onMouseDown={(event) => event.stopPropagation()}
        onContextMenu={(event) => {
          event.preventDefault()
          event.stopPropagation()
        }}
        onKeyDown={onMenuKeyDown}
        onAnimationEnd={(event) => {
          if (closing && isExitAnimationEnd(event, 'menu-move-out')) finish()
        }}
      >
        {view.items.map((item, index) => (
          <Fragment key={item.id}>
            {item.separatorBefore ? <div className="md-menu__divider" role="separator" /> : null}
            <button
              ref={(node) => {
                itemRefs.current[index] = node
              }}
              type="button"
              role="menuitem"
              tabIndex={-1}
              aria-disabled={item.disabled || undefined}
              aria-keyshortcuts={item.keyShortcut}
              className={`md-menu__item${item.danger ? ' is-danger' : ''}${
                item.disabled ? ' is-disabled' : ''
              }`}
              onMouseEnter={() => setKeyboardMode(false)}
              onPointerDown={() => setKeyboardMode(false)}
              onClick={() => {
                if (item.disabled) return
                closeAndRestore()
                onSelect(item.id)
              }}
            >
              {item.icon ? <Icon name={item.icon} size={20} /> : <span className="md-menu__spacer" />}
              <span className="md-menu__label">{item.label}</span>
              {item.shortcut ? (
                <span className="md-menu__shortcut" aria-hidden="true">
                  {item.shortcut}
                </span>
              ) : null}
            </button>
          </Fragment>
        ))}
      </div>
    </div>,
    document.body
  )
}

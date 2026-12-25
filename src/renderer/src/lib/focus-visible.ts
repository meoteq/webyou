const TEXT_ENTRY_INPUT_TYPES = new Set([
  'text',
  'search',
  'email',
  'url',
  'tel',
  'password',
  'number',
  'date',
  'time',
  'datetime-local',
  'month',
  'week'
])

const MODIFIER_KEYS = new Set([
  'Shift',
  'Control',
  'Alt',
  'Meta',
  'CapsLock',
  'NumLock',
  'ScrollLock'
])

type InputModality = 'pointer' | 'keyboard'

let inputModality: InputModality = 'pointer'

/** True when the latest non-modifier user input came from the keyboard. */
export function isKeyboardModality(): boolean {
  return inputModality === 'keyboard'
}

function isTextEntry(element: Element): boolean {
  if (element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement) return true
  if (element instanceof HTMLInputElement) return TEXT_ENTRY_INPUT_TYPES.has(element.type)
  return element instanceof HTMLElement && element.isContentEditable
}

/**
 * Chromium keeps `:focus-visible` on a control that was focused by keyboard
 * after the same control is clicked with a pointer, because focus does not
 * move. Blurring it in the capture phase lets the browser's default pointer
 * focus run again and reset the modality. Text-entry controls are skipped so
 * clicking inside a field keeps its caret and does not fire onBlur.
 *
 * The same browser heuristic lets a programmatically focused menu item inherit
 * the keyboard ring from a text field that always matches `:focus-visible`.
 * Tracking the real input modality lets pointer-opened menus opt out of that
 * inherited ring until the keyboard is actually used.
 */
export function installPointerFocusGuard(): void {
  // Capture on window so overlays that stop propagation on Escape (menus,
  // selects and tooltips) still update the modality before their handlers run.
  window.addEventListener(
    'pointerdown',
    () => {
      inputModality = 'pointer'
      const active = document.activeElement
      if (!(active instanceof HTMLElement)) return
      if (!active.matches(':focus-visible')) return
      if (isTextEntry(active)) return
      active.blur()
    },
    true
  )

  window.addEventListener(
    'keydown',
    (event) => {
      if (MODIFIER_KEYS.has(event.key)) return
      inputModality = 'keyboard'
    },
    true
  )
}

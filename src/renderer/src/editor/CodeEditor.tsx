import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode
} from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { Compartment, EditorState, StateField } from '@codemirror/state'
import {
  EditorView,
  crosshairCursor,
  drawSelection,
  dropCursor,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
  rectangularSelection
} from '@codemirror/view'
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
  isolateHistory
} from '@codemirror/commands'
import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  completionKeymap
} from '@codemirror/autocomplete'
import {
  bracketMatching,
  foldGutter,
  HighlightStyle,
  indentOnInput,
  syntaxHighlighting
} from '@codemirror/language'
import { highlightSelectionMatches, search, searchKeymap } from '@codemirror/search'
import { lintGutter, setDiagnostics } from '@codemirror/lint'
import { html } from '@codemirror/lang-html'
import { css } from '@codemirror/lang-css'
import { javascript } from '@codemirror/lang-javascript'
import { php } from '@codemirror/lang-php'
import { json } from '@codemirror/lang-json'
import { tags as t } from '@lezer/highlight'
import type { Extension } from '@codemirror/state'
import type { Problem, Settings, TextEditAction, ThemePreference } from '@shared/types'
import { extnameText } from '@shared/path-text'
import { insertTag as insertTagAt, insertMarkup as insertMarkupAt } from '@shared/tag-insert'
import type { EditorHandle } from './editor-handle'
import type { GotoTarget, OpenTab } from '../state/AppContext'
import { Icon, type IconName } from '../components/Icon'
import { Tooltip } from '../components/Tooltip'

const FLOATING_ACTIONS: ReadonlyArray<{ id: TextEditAction; icon: IconName }> = [
  { id: 'cut', icon: 'cut' },
  { id: 'copy', icon: 'copy' },
  { id: 'selectAll', icon: 'selectAll' }
]

// Matches .md-floating-toolbar: 32px dense buttons + 4px top/bottom padding.
const TOOLBAR_HEIGHT = 40
const TOOLBAR_GAP = 8
const VIEWPORT_MARGIN = 8

// Syntax emphasis is fixed code highlighting rather than a UI type role.
const highlightStyle = HighlightStyle.define([
  { tag: t.keyword, color: 'var(--md-sys-color-tertiary)', fontWeight: '600' },
  { tag: [t.string, t.special(t.string)], color: 'var(--md-sys-color-primary)' },
  { tag: [t.comment, t.lineComment, t.blockComment], color: 'var(--md-sys-color-on-surface-variant)', fontStyle: 'italic' },
  { tag: [t.number, t.bool, t.null], color: 'var(--md-sys-color-secondary)' },
  { tag: t.tagName, color: 'var(--md-sys-color-primary)', fontWeight: '600' },
  { tag: t.attributeName, color: 'var(--md-sys-color-tertiary)' },
  { tag: t.attributeValue, color: 'var(--md-sys-color-secondary)' },
  { tag: t.variableName, color: 'var(--md-sys-color-on-surface)' },
  { tag: [t.propertyName, t.function(t.variableName)], color: 'var(--md-sys-color-tertiary)' },
  { tag: [t.typeName, t.className], color: 'var(--md-sys-color-secondary)' },
  { tag: [t.operator, t.punctuation, t.bracket], color: 'var(--md-sys-color-on-surface-variant)' },
  { tag: t.heading, fontWeight: '700' },
  { tag: t.link, color: 'var(--md-sys-color-primary)', textDecoration: 'underline' },
  { tag: t.invalid, color: 'var(--md-sys-color-error)' }
])

const editorThemeSpec = {
  '&': {
    height: '100%',
    // The user chooses the editor size in Settings; this is its default.
    fontSize: 'var(--editor-font-size, var(--md-sys-typescale-body-medium-size))',
    backgroundColor: 'transparent',
    color: 'var(--md-sys-color-on-surface)'
  },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': {
    fontFamily: 'var(--md-sys-typescale-code)',
    lineHeight: '1.7',
    overflow: 'auto'
  },
  '.cm-content': {
    // The scroll tail keeps the last lines scrollable above the pane edge.
    padding: 'var(--webyou-space-4) 0 var(--webyou-editor-scroll-tail)',
    caretColor: 'var(--md-sys-color-primary)'
  },
  '.cm-line': { padding: '0 var(--webyou-space-5) 0 var(--webyou-space-4)' },
  '.cm-gutters': {
    backgroundColor: 'transparent',
    color: 'var(--md-sys-color-on-surface-variant)',
    border: 'none',
    paddingLeft: 'var(--webyou-space-2)'
  },
  '.cm-lineNumbers .cm-gutterElement': {
    padding: '0 var(--webyou-space-2) 0 var(--webyou-space-4)',
    minWidth: '34px'
  },
  '.cm-activeLineGutter': {
    backgroundColor: 'transparent',
    color: 'var(--md-sys-color-primary)'
  },
  '.cm-activeLine': {
    backgroundColor:
      'color-mix(in srgb, var(--md-sys-color-primary) calc(var(--webyou-state-active-line) * 100%), transparent)',
    // drawSelection() starts line selections after the line's horizontal
    // padding. Clip the active-line band to the same content box so it does
    // not stick out as a lighter notch beside the selection.
    backgroundClip: 'content-box'
  },
  // A non-empty selection already paints its own highlight. Keep only that
  // highlight instead of stacking the active-line band underneath it.
  '&.has-selection .cm-activeLine': {
    backgroundColor: 'transparent'
  },
  '&.has-selection .cm-activeLineGutter': {
    color: 'var(--md-sys-color-on-surface-variant)'
  },
  // drawSelection() paints an overlay layer whose focused selector is more
  // specific than a plain `.cm-selectionBackground` rule. Match its structure,
  // otherwise CodeMirror's base theme leaves a light rectangle in the dark
  // theme and light text disappears on it.
  '.cm-selectionLayer .cm-selectionBackground, &.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, ::selection': {
    backgroundColor:
      'color-mix(in srgb, var(--md-sys-color-primary) calc(var(--webyou-state-selection) * 100%), transparent)'
  },
  '.cm-cursor, .cm-dropCursor': {
    borderLeftColor: 'var(--md-sys-color-primary)',
    borderLeftWidth: '2px'
  },
  '.cm-foldPlaceholder': {
    backgroundColor: 'var(--md-sys-color-secondary-container)',
    color: 'var(--md-sys-color-on-secondary-container)',
    border: 'none',
    borderRadius: 'var(--md-sys-shape-sm)',
    padding: '0 var(--webyou-space-3)'
  },
  '.cm-panels': {
    backgroundColor: 'var(--md-sys-color-surface-container)',
    color: 'var(--md-sys-color-on-surface)',
    borderBottom: '1px solid var(--md-sys-color-outline-variant)'
  },
  '.cm-panel.cm-search': {
    padding: 'var(--webyou-space-3) var(--webyou-space-4)',
    display: 'flex',
    flexWrap: 'wrap',
    gap: 'var(--webyou-space-3)',
    alignItems: 'center'
  },
  '.cm-textfield': {
    backgroundColor: 'var(--md-sys-color-surface-container-lowest)',
    color: 'var(--md-sys-color-on-surface)',
    border: '1px solid var(--md-sys-color-outline)',
    borderRadius: 'var(--md-sys-shape-sm)',
    padding: 'var(--webyou-space-2) var(--webyou-space-3)',
    fontFamily: 'var(--md-sys-typescale-plain)',
    fontSize: 'var(--md-sys-typescale-body-medium-size)',
    lineHeight: 'var(--md-sys-typescale-body-medium-line)',
    fontWeight: 'var(--md-sys-typescale-body-medium-weight)',
    letterSpacing: 'var(--md-sys-typescale-body-medium-tracking)'
  },
  '.cm-button': {
    backgroundColor: 'var(--md-sys-color-secondary-container)',
    backgroundImage: 'none',
    color: 'var(--md-sys-color-on-secondary-container)',
    border: 'none',
    borderRadius: 'var(--md-sys-shape-sm)',
    padding: 'var(--webyou-space-2) var(--webyou-space-4)',
    fontFamily: 'var(--md-sys-typescale-plain)',
    fontSize: 'var(--md-sys-typescale-label-large-size)',
    lineHeight: 'var(--md-sys-typescale-label-large-line)',
    fontWeight: 'var(--md-sys-typescale-emphasized-label-large-weight)',
    letterSpacing: 'var(--md-sys-typescale-label-large-tracking)'
  },
  // Opaque container roles keep every syntax color above 4.5:1; translucent
  // mixes darkened the editor background enough to drop tokens below AA.
  '.cm-searchMatch': {
    backgroundColor: 'var(--md-sys-color-secondary-container)',
    outline: '1px solid var(--md-sys-color-primary)'
  },
  '.cm-searchMatch.cm-searchMatch-selected': {
    backgroundColor: 'var(--md-sys-color-primary-container)',
    outline: '2px solid var(--md-sys-color-primary)'
  },
  '.cm-selectionMatch': {
    backgroundColor: 'var(--md-sys-color-tertiary-container)',
    outline: '1px solid var(--md-sys-color-primary)'
  },
  '.cm-tooltip': {
    backgroundColor: 'var(--md-sys-color-surface-container-high)',
    color: 'var(--md-sys-color-on-surface)',
    border: '1px solid var(--md-sys-color-outline-variant)',
    borderRadius: 'var(--md-sys-shape-md)',
    boxShadow: 'var(--md-sys-elevation-2)',
    overflow: 'hidden'
  },
  '.cm-tooltip-autocomplete ul li[aria-selected]': {
    backgroundColor: 'var(--md-sys-color-secondary-container)',
    color: 'var(--md-sys-color-on-secondary-container)'
  },
  '.cm-panel.cm-panel-lint ul [aria-selected]': {
    backgroundColor: 'var(--md-sys-color-secondary-container)',
    color: 'var(--md-sys-color-on-secondary-container)'
  },
  '.cm-diagnostic': {
    fontFamily: 'var(--md-sys-typescale-plain)',
    fontSize: 'var(--md-sys-typescale-body-small-size)',
    lineHeight: 'var(--md-sys-typescale-body-small-line)',
    fontWeight: 'var(--md-sys-typescale-body-small-weight)',
    letterSpacing: 'var(--md-sys-typescale-body-small-tracking)',
    padding: 'var(--webyou-space-3) var(--webyou-space-4)'
  },
  '.cm-diagnostic-error': {
    borderLeft: '3px solid var(--md-sys-color-error)'
  },
  '.cm-diagnostic-warning': {
    borderLeft: '3px solid var(--webyou-color-warning)'
  },
  // Use text-decoration so the underline follows the active theme tokens. An
  // SVG data URL cannot read CSS variables and would stay light in dark mode.
  '.cm-lintRange': {
    backgroundImage: 'none',
    paddingBottom: '0',
    textDecorationSkipInk: 'none'
  },
  '.cm-lintRange-error': {
    textDecoration: 'underline wavy var(--md-sys-color-error)',
    textUnderlineOffset: '2px'
  },
  '.cm-lintRange-warning': {
    textDecoration: 'underline wavy var(--webyou-color-warning)',
    textUnderlineOffset: '2px'
  },
  '.cm-lintRange-active': {
    backgroundColor:
      'color-mix(in srgb, var(--md-sys-color-tertiary) 16%, transparent)'
  },
  '.cm-lintPoint:after': {
    borderBottomColor: 'var(--md-sys-color-error)'
  },
  '.cm-lintPoint-warning:after': {
    borderBottomColor: 'var(--webyou-color-warning)'
  },
  '.cm-gutter-lint': { width: '14px' }
}

const hasSelectionField = StateField.define<boolean>({
  create: (state) => state.selection.ranges.some((range) => !range.empty),
  update: (_value, transaction) =>
    transaction.newSelection.ranges.some((range) => !range.empty)
})

const selectionStateExtension = [
  hasSelectionField,
  EditorView.editorAttributes.compute([hasSelectionField], (state) => ({
    class: state.field(hasSelectionField) ? 'has-selection' : ''
  }))
]

const lightEditorTheme = EditorView.theme(editorThemeSpec, { dark: false })
const darkEditorTheme = EditorView.theme(editorThemeSpec, { dark: true })

function editorThemeFor(theme: ThemePreference): Extension {
  const dark =
    theme === 'dark' ||
    (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches)
  return dark ? darkEditorTheme : lightEditorTheme
}

function languageFor(name: string): Extension {
  switch (extnameText(name)) {
    case '.html':
    case '.htm':
      return html({ autoCloseTags: true, matchClosingTags: true })
    case '.php':
      return php()
    case '.css':
      return css()
    case '.js':
    case '.mjs':
    case '.cjs':
    case '.ts':
      return javascript()
    case '.json':
      return json()
    default:
      return []
  }
}

interface CodeEditorProps {
  tab: OpenTab
  settings: Settings
  diagnostics: Problem[]
  goto: GotoTarget | null
  onChange: (content: string) => void
  onSave: () => void
  onCursor: (position: { line: number; column: number }) => void
}

export const CodeEditor = forwardRef<EditorHandle, CodeEditorProps>(function CodeEditor(
  { tab, settings, diagnostics, goto, onChange, onSave, onCursor },
  ref
): ReactNode {
  const { t } = useTranslation()
  const hostRef = useRef<HTMLDivElement | null>(null)
  const viewRef = useRef<EditorView | null>(null)
  const wrapCompartment = useRef(new Compartment()).current
  const themeCompartment = useRef(new Compartment()).current
  const onChangeRef = useRef(onChange)
  const onSaveRef = useRef(onSave)
  const onCursorRef = useRef(onCursor)
  const diagnosticsRef = useRef(diagnostics)
  const [toolbar, setToolbar] = useState<{ left: number; top: number } | null>(null)
  const syncToolbarRef = useRef<(view: EditorView) => void>(() => undefined)
  onChangeRef.current = onChange
  onSaveRef.current = onSave
  onCursorRef.current = onCursor
  diagnosticsRef.current = diagnostics

  syncToolbarRef.current = (view: EditorView): void => {
    if (!view.hasFocus) {
      setToolbar(null)
      return
    }
    const selection = view.state.selection.main
    if (selection.empty) {
      setToolbar(null)
      return
    }
    try {
      const start = view.coordsAtPos(selection.from)
      const end = view.coordsAtPos(selection.to)
      if (!start || !end) {
        setToolbar(null)
        return
      }
      const left = Math.min(start.left, end.left)
      const right = Math.max(start.right, end.right)
      const top = Math.min(start.top, end.top)
      const bottom = Math.max(start.bottom, end.bottom)
      const hostRect = hostRef.current?.getBoundingClientRect()
      const editorTop = Math.max(VIEWPORT_MARGIN, (hostRect?.top ?? 0) + 4)
      const editorBottom = Math.min(
        window.innerHeight - VIEWPORT_MARGIN,
        hostRect ? hostRect.bottom - 4 : window.innerHeight - VIEWPORT_MARGIN
      )
      const visibleTop = Math.max(top, editorTop)
      const visibleBottom = Math.min(bottom, editorBottom)
      if (visibleBottom < editorTop || visibleTop > editorBottom || editorBottom <= editorTop) {
        setToolbar(null)
        return
      }
      const center = (left + right) / 2
      const clampedLeft = Math.max(60, Math.min(window.innerWidth - 60, center))
      const aboveTop = visibleTop - TOOLBAR_HEIGHT - TOOLBAR_GAP
      let toolbarTop: number
      if (aboveTop >= editorTop) {
        toolbarTop = aboveTop
      } else {
        const belowTop = visibleBottom + TOOLBAR_GAP
        if (belowTop + TOOLBAR_HEIGHT <= editorBottom) {
          toolbarTop = belowTop
        } else {
          // The selection fills the visible editor (Select all): keep the
          // toolbar in view near the top of the selection instead of anchoring
          // it to the off-screen end of the document.
          toolbarTop = Math.max(
            editorTop,
            Math.min(visibleTop + TOOLBAR_GAP, editorBottom - TOOLBAR_HEIGHT)
          )
        }
      }
      setToolbar({ left: clampedLeft, top: toolbarTop })
    } catch {
      setToolbar(null)
    }
  }

  const runFloatingAction = (action: TextEditAction): void => {
    const view = viewRef.current
    view?.focus()
    setToolbar(null)
    void window.webyou.ui.edit(action).catch(() => undefined)
  }

  const applyDiagnostics = (view: EditorView, list: Problem[]): void => {
    const doc = view.state.doc
    const mapped = list.map((problem) => {
      const lineNumber = Math.min(doc.lines, Math.max(1, problem.line))
      const line = doc.line(lineNumber)
      const from = Math.min(doc.length, line.from + Math.max(0, problem.column - 1))
      const to = Math.min(doc.length, from < line.to ? from + 1 : from)
      return {
        from,
        to,
        severity: problem.severity,
        message: problem.message,
        source: problem.source
      }
    })
    view.dispatch(setDiagnostics(view.state, mapped))
  }

  const buildExtensions = (name: string): Extension[] => [
    lineNumbers(),
    highlightActiveLineGutter(),
    highlightSpecialChars(),
    history(),
    foldGutter(),
    drawSelection(),
    dropCursor(),
    EditorState.allowMultipleSelections.of(true),
    indentOnInput(),
    bracketMatching(),
    closeBrackets(),
    autocompletion({ activateOnTyping: true, maxRenderedOptions: 40 }),
    rectangularSelection(),
    crosshairCursor(),
    selectionStateExtension,
    highlightActiveLine(),
    highlightSelectionMatches(),
    search({ top: true }),
    lintGutter(),
    syntaxHighlighting(highlightStyle),
    themeCompartment.of(editorThemeFor(settings.theme)),
    languageFor(name),
    wrapCompartment.of(settings.wordWrap ? EditorView.lineWrapping : []),
    keymap.of([
      {
        key: 'Mod-s',
        run: () => {
          onSaveRef.current()
          return true
        }
      },
      ...closeBracketsKeymap,
      ...defaultKeymap,
      ...searchKeymap,
      ...historyKeymap,
      ...completionKeymap,
      indentWithTab
    ]),
    EditorView.contentAttributes.of({
      'aria-label': name,
      spellcheck: 'false',
      autocapitalize: 'off',
      autocomplete: 'off'
    }),
    EditorView.updateListener.of((update) => {
      if (update.docChanged) {
        onChangeRef.current(update.state.doc.toString())
      }
      if (update.selectionSet || update.docChanged) {
        const head = update.state.selection.main.head
        const line = update.state.doc.lineAt(head)
        onCursorRef.current({
          line: line.number,
          column: head - line.from + 1
        })
        syncToolbarRef.current(update.view)
      }
    }),
    EditorView.domEventHandlers({
      keydown: (event) => {
        if (event.key === 'Escape') setToolbar(null)
        return false
      }
    })
  ]

  useImperativeHandle(
    ref,
    () => ({
      getContext() {
        const view = viewRef.current
        if (!view) return null
        return {
          doc: view.state.doc.toString(),
          from: view.state.selection.main.from,
          to: view.state.selection.main.to
        }
      },
      insertTag(spec) {
        const view = viewRef.current
        if (!view) return
        const selection = view.state.selection.main
        const result = insertTagAt(
          view.state.doc.toString(),
          selection.from,
          selection.to,
          spec
        )
        view.dispatch({
          changes: { from: 0, to: view.state.doc.length, insert: result.doc },
          selection: { anchor: result.selectionStart, head: result.selectionEnd },
          scrollIntoView: true,
          userEvent: 'input.tag',
          annotations: isolateHistory.of('after')
        })
        view.focus()
      },
      insertMarkup(markup) {
        const view = viewRef.current
        if (!view) return
        const selection = view.state.selection.main
        const result = insertMarkupAt(
          view.state.doc.toString(),
          selection.from,
          selection.to,
          markup
        )
        view.dispatch({
          changes: { from: 0, to: view.state.doc.length, insert: result.doc },
          selection: { anchor: result.selectionStart, head: result.selectionEnd },
          scrollIntoView: true,
          userEvent: 'input.tag',
          annotations: isolateHistory.of('after')
        })
        view.focus()
      },
      focus() {
        viewRef.current?.focus()
      }
    }),
    []
  )

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    setToolbar(null)
    const view = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: tab.content,
        extensions: buildExtensions(tab.name)
      })
    })
    viewRef.current = view
    const head = view.state.selection.main.head
    const line = view.state.doc.lineAt(head)
    onCursorRef.current({ line: line.number, column: head - line.from + 1 })

    let blurTimer: number | null = null
    const onFocusIn = (): void => syncToolbarRef.current(view)
    const onFocusOut = (): void => {
      if (blurTimer !== null) window.clearTimeout(blurTimer)
      blurTimer = window.setTimeout(() => {
        blurTimer = null
        const active = document.activeElement
        const inToolbar =
          active instanceof Element && active.closest('.md-floating-toolbar') !== null
        if (!view.hasFocus && !inToolbar) setToolbar(null)
      }, 0)
    }
    const onScroll = (): void => syncToolbarRef.current(view)
    const onResize = (): void => syncToolbarRef.current(view)
    view.dom.addEventListener('focusin', onFocusIn)
    view.dom.addEventListener('focusout', onFocusOut)
    view.scrollDOM.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onResize)

    return () => {
      if (blurTimer !== null) window.clearTimeout(blurTimer)
      view.dom.removeEventListener('focusin', onFocusIn)
      view.dom.removeEventListener('focusout', onFocusOut)
      view.scrollDOM.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onResize)
      view.destroy()
      viewRef.current = null
      setToolbar(null)
    }
    // The view is rebuilt per file; content updates are handled by the effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab.path])

  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    const current = view.state.doc.toString()
    if (current === tab.content) return
    // A differing document can only come from outside the editor (external
    // reload or "reload from disk"). Replace it with a fresh state so the stale
    // version is not left in the undo stack: otherwise Ctrl+Z would restore the
    // previous file content and autosave it over the external version.
    const head = Math.min(view.state.selection.main.head, tab.content.length)
    const scroller = view.scrollDOM
    const scrollTop = scroller.scrollTop
    const scrollLeft = scroller.scrollLeft
    setToolbar(null)
    view.setState(
      EditorState.create({
        doc: tab.content,
        selection: { anchor: head },
        extensions: buildExtensions(tab.name)
      })
    )
    applyDiagnostics(view, diagnosticsRef.current)
    scroller.scrollTop = scrollTop
    scroller.scrollLeft = scrollLeft
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab.content])

  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    view.dispatch({
      effects: wrapCompartment.reconfigure(
        settings.wordWrap ? EditorView.lineWrapping : []
      )
    })
  }, [settings.wordWrap, wrapCompartment])

  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    const applyTheme = (): void => {
      view.dispatch({
        effects: themeCompartment.reconfigure(editorThemeFor(settings.theme))
      })
    }
    applyTheme()
    if (settings.theme !== 'system') return
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    media.addEventListener('change', applyTheme)
    return () => media.removeEventListener('change', applyTheme)
  }, [settings.theme, themeCompartment])

  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    applyDiagnostics(view, diagnostics)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [diagnostics])

  useEffect(() => {
    if (!goto || goto.path !== tab.path) return
    const view = viewRef.current
    if (!view) return
    const lineNumber = Math.min(view.state.doc.lines, Math.max(1, goto.line))
    const line = view.state.doc.line(lineNumber)
    const position = Math.min(line.to, line.from + Math.max(0, goto.column - 1))
    view.dispatch({
      selection: { anchor: position },
      effects: EditorView.scrollIntoView(position, { y: 'center' })
    })
    view.focus()
  }, [goto, tab.path])

  const style = {
    '--editor-font-size': `${settings.fontSize}px`
  } as CSSProperties

  return (
    <>
      <div ref={hostRef} className="code-editor" style={style} />
      {toolbar
        ? createPortal(
            <div
              className="md-floating-toolbar"
              role="toolbar"
              aria-label={t('textMenu.label')}
              style={{ left: `${toolbar.left}px`, top: `${toolbar.top}px` }}
              onMouseDown={(event) => event.preventDefault()}
              onBlur={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                  setToolbar(null)
                }
              }}
            >
              {FLOATING_ACTIONS.map((action) => {
                const label = t(`textMenu.${action.id}`)
                return (
                  <Tooltip key={action.id} content={label} side="top">
                    <button
                      type="button"
                      className="md-icon-button md-icon-button--dense md-floating-toolbar__button"
                      aria-label={label}
                      onClick={() => runFloatingAction(action.id)}
                    >
                      <Icon name={action.icon} size={20} />
                    </button>
                  </Tooltip>
                )
              })}
            </div>,
            document.body
          )
        : null}
    </>
  )
})

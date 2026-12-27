import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode
} from 'react'
import { useTranslation } from 'react-i18next'
import { Icon } from '../components/Icon'
import { EmptyState } from '../components/Feedback'
import { ContextMenu, type MenuItemSpec } from '../components/Menu'
import { Tooltip } from '../components/Tooltip'
import { animateIndicator, type IndicatorRect } from '../lib/motion'
import { CodeEditor } from './CodeEditor'
import { useApp } from '../state/AppContext'

interface TabMenuState {
  x: number
  y: number
  path: string
  trigger: HTMLElement | null
}

export function EditorPane(): ReactNode {
  const { t } = useTranslation()
  const {
    tabs,
    activeTab,
    activePath,
    closeTab,
    updateContent,
    saveTab,
    saveActive,
    settings,
    problems,
    goto,
    editorRef,
    openFile,
    revealItem
  } = useApp()
  const [cursor, setCursor] = useState({ line: 1, column: 1 })
  const [tabMenu, setTabMenu] = useState<TabMenuState | null>(null)
  const tabStripRef = useRef<HTMLDivElement | null>(null)
  const previousTabRect = useRef<IndicatorRect | null>(null)

  const activeProblems = useMemo(
    () => (activeTab ? problems.filter((problem) => problem.file === activeTab.relative) : []),
    [problems, activeTab]
  )

  useEffect(() => {
    setCursor({ line: 1, column: 1 })
  }, [activePath])

  useEffect(() => {
    const strip = tabStripRef.current
    if (!strip) return
    const revealActive = (): void => {
      const active = strip.querySelector<HTMLElement>('[data-active="true"]')
      if (!active) return
      active.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      // `scrollIntoView` leaves a half-visible neighbour on the left. Snap the
      // scroll position to a tab boundary so no cut-off tab remains visible.
      // Reset the trailing spacer first so the measurements use real tab widths.
      strip.style.setProperty('--tab-tail', '0px')
      const items = Array.from(strip.querySelectorAll<HTMLElement>('.file-tab'))
      const firstFull = items.find((item) => item.offsetLeft >= strip.scrollLeft - 1)
      if (!firstFull) return
      // Without trailing room the last tabs cannot be scrolled to the left edge,
      // so a sliver of the previous tab always stayed visible. Add exactly the
      // space the snap needs and no more.
      const maxScroll = strip.scrollWidth - strip.clientWidth
      const tail = Math.max(0, firstFull.offsetLeft - maxScroll)
      strip.style.setProperty('--tab-tail', `${tail}px`)
      if (firstFull.offsetLeft > 0) {
        strip.scrollLeft = firstFull.offsetLeft
      }
    }
    revealActive()
    // Shrinking the window (or widening the preview) can push the active tab
    // out of view; scrolling only on activePath used to leave it unreachable.
    const observer = new ResizeObserver(revealActive)
    observer.observe(strip)
    return () => observer.disconnect()
  }, [activePath, tabs.length])

  const dirty = activeTab ? activeTab.content !== activeTab.saved : false

  const measureIndicator = useCallback((animate = false): void => {
    const strip = tabStripRef.current
    if (!strip) return
    const indicator = strip.querySelector<HTMLElement>('.file-tab-indicator')
    const active = strip.querySelector<HTMLElement>('[data-active="true"]')
    if (!active) {
      strip.style.setProperty('--tab-w', '0px')
      indicator?.getAnimations().forEach((animation) => animation.cancel())
      previousTabRect.current = null
      return
    }
    const next = { x: active.offsetLeft, width: active.offsetWidth }
    strip.style.setProperty('--tab-x', `${next.x}px`)
    strip.style.setProperty('--tab-w', `${next.width}px`)
    if (indicator) {
      if (animate) {
        animateIndicator(indicator, previousTabRect.current, next)
      } else {
        indicator.getAnimations().forEach((animation) => animation.cancel())
      }
    }
    previousTabRect.current = next
  }, [])

  useLayoutEffect(() => {
    measureIndicator(true)
  }, [measureIndicator, activePath, tabs.length, dirty])

  useEffect(() => {
    const strip = tabStripRef.current
    if (!strip) return
    const observer = new ResizeObserver(() => measureIndicator(false))
    observer.observe(strip)
    const active = strip.querySelector<HTMLElement>('[data-active="true"]')
    if (active) observer.observe(active)
    return () => observer.disconnect()
  }, [measureIndicator, activePath, tabs.length, dirty])

  const onTabKeyDown = (
    event: ReactKeyboardEvent<HTMLButtonElement>,
    index: number,
    path: string
  ): void => {
    if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
      event.preventDefault()
      const rect = event.currentTarget.getBoundingClientRect()
      setTabMenu({
        x: Math.round(rect.left + 12),
        y: Math.round(rect.bottom - 4),
        path,
        trigger: event.currentTarget
      })
      return
    }
    let target: number
    switch (event.key) {
      case 'ArrowRight':
        target = (index + 1) % tabs.length
        break
      case 'ArrowLeft':
        target = (index - 1 + tabs.length) % tabs.length
        break
      case 'Home':
        target = 0
        break
      case 'End':
        target = tabs.length - 1
        break
      default:
        return
    }
    event.preventDefault()
    const next = tabs[target]
    if (!next) return
    const buttons = tabStripRef.current?.querySelectorAll<HTMLElement>('.file-tab__main')
    buttons?.[target]?.focus()
    if (next.path !== activePath) void openFile(next.path)
  }

  const openTabMenu = (event: ReactMouseEvent<HTMLDivElement>, path: string): void => {
    event.preventDefault()
    event.stopPropagation()
    setTabMenu({
      x: event.clientX,
      y: event.clientY,
      path,
      trigger: event.currentTarget.querySelector<HTMLElement>('.file-tab__main')
    })
  }

  const closeTabs = async (paths: string[]): Promise<void> => {
    for (const path of paths) {
      if (!(await closeTab(path))) break
    }
  }

  const tabMenuItems = (): MenuItemSpec[] => [
    { id: 'close', label: t('editor.tabMenu.close'), icon: 'tabClose' },
    {
      id: 'closeOthers',
      label: t('editor.tabMenu.closeOthers'),
      icon: 'tabCloseInactive',
      disabled: tabs.length <= 1
    },
    {
      id: 'closeAll',
      label: t('editor.tabMenu.closeAll'),
      icon: 'layersClear'
    },
    {
      id: 'reveal',
      label: t('actions.showInFolder'),
      icon: 'external',
      separatorBefore: true
    }
  ]

  const handleTabMenu = (id: string): void => {
    if (!tabMenu) return
    const target = tabMenu.path
    setTabMenu(null)
    switch (id) {
      case 'close':
        void closeTab(target)
        break
      case 'closeOthers':
        void closeTabs(tabs.filter((tab) => tab.path !== target).map((tab) => tab.path))
        break
      case 'closeAll':
        void closeTabs(tabs.map((tab) => tab.path))
        break
      case 'reveal':
        void revealItem(target)
        break
      default:
        break
    }
  }

  return (
    <section className="pane editor-pane" aria-label={t('workspace.files')}>
      <div className="tabstrip">
        <div
          className="tabstrip__tabs"
          role="tablist"
          aria-label={t('editor.tabs')}
          ref={tabStripRef}
        >
          <span className="file-tab-indicator" aria-hidden="true" />
          {tabs.map((tab, index) => {
            const isActive = tab.path === activePath
            return (
              <div
                key={tab.path}
                className={`file-tab${isActive ? ' is-active' : ''}${
                  tab.content !== tab.saved ? ' is-dirty' : ''
                }`}
                data-active={isActive}
                onContextMenu={(event) => openTabMenu(event, tab.path)}
              >
                <Tooltip content={tab.relative} side="bottom">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    tabIndex={isActive ? 0 : -1}
                    className="file-tab__main"
                    onClick={() => void openFile(tab.path)}
                    onKeyDown={(event) => onTabKeyDown(event, index, tab.path)}
                  >
                    <Icon name={tab.binary ? 'image' : 'fileCode'} size={16} />
                    <span className="file-tab__name">{tab.name}</span>
                    {tab.content !== tab.saved ? <span className="file-tab__dot" /> : null}
                  </button>
                </Tooltip>
                <button
                  type="button"
                  className="file-tab__close"
                  aria-label={t('editor.tabClose', { name: tab.name })}
                  onClick={(event) => {
                    event.stopPropagation()
                    void closeTab(tab.path)
                  }}
                >
                  <Icon name="x" size={14} />
                </button>
              </div>
            )
          })}
        </div>
        <div className="tabstrip__status" aria-live="polite">
          {activeTab ? (
            <>
              <span className={`save-state${dirty ? ' is-dirty' : ''}`}>
                <Icon name={dirty ? 'info' : 'check'} size={14} />
                {dirty ? t('editor.unsaved') : t('editor.saved')}
              </span>
              <span className="cursor-position">
                {t('editor.lineColumn', { line: cursor.line, column: cursor.column })}
              </span>
            </>
          ) : null}
        </div>
      </div>

      <div className="editor-pane__body">
        {activeTab?.orphaned ? (
          <div className="editor-banner" role="status">
            <Icon name="alert" size={18} />
            <div className="editor-banner__text">
              <strong>{t('editor.fileDeleted')}</strong>
              <span>{t('editor.fileDeletedHint')}</span>
            </div>
            <button
              type="button"
              className="md-button md-button--text"
              onClick={() => saveTab(activeTab.path)}
            >
              {t('editor.saveFile')}
            </button>
            <button
              type="button"
              className="md-button md-button--text"
              onClick={() => void closeTab(activeTab.path)}
            >
              {t('actions.close')}
            </button>
          </div>
        ) : null}
        {activeTab ? (
          activeTab.binary ? (
            activeTab.mime.startsWith('image/') ? (
              <div className="binary-preview">
                <img
                  src={`data:${activeTab.mime};base64,${activeTab.content}`}
                  alt={activeTab.name}
                />
                <p className="binary-preview__hint">
                  {t('editor.binaryHint')}
                </p>
              </div>
            ) : (
              <EmptyState
                icon="file"
                title={t('editor.binaryTitle')}
                hint={t('editor.binaryHint')}
              />
            )
          ) : (
            <CodeEditor
              ref={editorRef}
              tab={activeTab}
              settings={settings}
              diagnostics={activeProblems}
              goto={goto}
              onChange={(content) => {
                if (activeTab) updateContent(activeTab.path, content)
              }}
              onSave={saveActive}
              onCursor={setCursor}
            />
          )
        ) : (
          <EmptyState
            icon="code"
            title={t('editor.noFile')}
            hint={t('editor.noFileHint')}
          />
        )}
      </div>

      <ContextMenu
        open={tabMenu !== null}
        x={tabMenu?.x ?? 0}
        y={tabMenu?.y ?? 0}
        items={tabMenu ? tabMenuItems() : []}
        label={t('editor.tabMenu.label')}
        restoreFocus={tabMenu?.trigger}
        onSelect={handleTabMenu}
        onClose={() => setTabMenu(null)}
      />
    </section>
  )
}

import {
  useEffect,
  useRef,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  useState
} from 'react'
import { useTranslation } from 'react-i18next'
import { flushSync } from 'react-dom'
import {
  clampTreeWidth,
  DEFAULT_SPLIT_RATIO,
  DEFAULT_TREE_WIDTH,
  isEditorCollapsed,
  snapSplitRatio,
  splitRatioLimits,
  treeWidthLimits,
  windowClassFor
} from '@shared/layout'
import { Brand } from '../components/Brand'
import { IconButton } from '../components/Button'
import { Icon, type IconName } from '../components/Icon'
import { UpdateChip } from '../components/UpdateChip'
import { Spinner } from '../components/Feedback'
import { isExitAnimationEnd } from '../lib/motion'
import { useExitPresence } from '../lib/useExitPresence'
import { FileTree } from '../files/FileTree'
import { EditorPane } from '../editor/EditorPane'
import { TagShelf } from '../tags/TagShelf'
import { PreviewPane } from '../preview/PreviewPane'
import { ProblemsPanel } from '../problems/ProblemsPanel'
import { useApp } from '../state/AppContext'

interface RailItem {
  id: 'tree' | 'tags' | 'preview' | 'problems'
  icon: IconName
  labelKey: string
}

const RAIL_ITEMS: RailItem[] = [
  { id: 'tree', icon: 'folder', labelKey: 'workspace.files' },
  { id: 'tags', icon: 'tag', labelKey: 'workspace.tags' },
  { id: 'preview', icon: 'eye', labelKey: 'workspace.preview' },
  { id: 'problems', icon: 'bug', labelKey: 'workspace.problems' }
]

/**
 * Routes pointer moves through a full-window shield while dragging a splitter,
 * so a <webview> below the cursor cannot steal the drag.
 */
function installResizeShield(onMove: (event: PointerEvent) => void): void {
  const shield = document.createElement('div')
  shield.className = 'resize-shield'
  document.body.append(shield)
  document.body.classList.add('is-resizing')
  const onUp = (): void => {
    document.body.classList.remove('is-resizing')
    shield.removeEventListener('pointermove', onMove)
    shield.removeEventListener('pointerup', onUp)
    shield.removeEventListener('pointercancel', onUp)
    window.removeEventListener('blur', onUp)
    shield.remove()
  }
  shield.addEventListener('pointermove', onMove)
  shield.addEventListener('pointerup', onUp)
  shield.addEventListener('pointercancel', onUp)
  window.addEventListener('blur', onUp)
}

export function Workspace(): ReactNode {
  const { t } = useTranslation()
  const {
    project,
    server,
    problems,
    showTree,
    showTags,
    showPreview,
    showProblems,
    splitRatio,
    treeWidth,
    togglePanel,
    setSplitRatio,
    setTreeWidth,
    setSettingsOpen,
    settingsOpen,
    saveActive,
    closeProject,
    retryServer,
    revealItem
  } = useApp()
  const splitRef = useRef<HTMLDivElement | null>(null)
  const splitAreaRef = useRef<HTMLDivElement | null>(null)
  const lastPress = useRef({ time: 0, moved: false })
  const treeLastPress = useRef({ time: 0, moved: false })
  const [panesWidth, setPanesWidth] = useState(0)
  const [splitAreaWidth, setSplitAreaWidth] = useState(0)
  const [windowClass, setWindowClass] = useState(() => windowClassFor(window.innerWidth))
  const compact = windowClass === 'compact'
  const [compactTreeOpen, setCompactTreeOpen] = useState(false)
  const [compactTagsOpen, setCompactTagsOpen] = useState(false)
  const treeOverlay = useExitPresence(compact && compactTreeOpen, 400)
  const treeToggleRef = useRef<HTMLButtonElement | null>(null)
  const drawerRef = useRef<HTMLDivElement | null>(null)
  const previousClass = useRef(windowClass)

  useEffect(() => {
    const onResize = (): void => {
      const next = windowClassFor(window.innerWidth)
      // Commit the class before layout observers run, otherwise the tree is
      // still mounted while compact CSS shrinks the split container and the
      // splitter effect mistakes the intermediate width for a real collapse.
      flushSync(() => setWindowClass(next))
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  // Entering or leaving the compact class auto-collapses the supporting
  // panes while keeping the persisted desktop preferences for when the
  // window widens again.
  useEffect(() => {
    if (previousClass.current === windowClass) return
    previousClass.current = windowClass
    setCompactTreeOpen(false)
    setCompactTagsOpen(false)
  }, [windowClass])

  const closeTreeOverlay = (): void => {
    setCompactTreeOpen(false)
    treeToggleRef.current?.focus()
  }

  useEffect(() => {
    if (!compact || !compactTreeOpen) return
    const drawer = drawerRef.current
    drawer?.focus()
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault()
        setCompactTreeOpen(false)
        treeToggleRef.current?.focus()
        return
      }
      if (event.key !== 'Tab' || !drawer) return
      const focusable = Array.from(
        drawer.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      ).filter((element) => element.getClientRects().length > 0)
      if (focusable.length === 0) {
        event.preventDefault()
        drawer.focus()
        return
      }
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      const active = document.activeElement
      if (active !== drawer && (!active || !drawer.contains(active))) {
        event.preventDefault()
        first.focus()
        return
      }
      if (event.shiftKey) {
        if (active === first || active === drawer) {
          event.preventDefault()
          last.focus()
        }
      } else if (active === last) {
        event.preventDefault()
        first.focus()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [compact, compactTreeOpen])

  useEffect(() => {
    const node = splitRef.current
    const area = splitAreaRef.current
    if (!node || !area) return
    setPanesWidth(node.getBoundingClientRect().width)
    setSplitAreaWidth(area.getBoundingClientRect().width)
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.target === node) setPanesWidth(entry.contentRect.width)
        else if (entry.target === area) setSplitAreaWidth(entry.contentRect.width)
      }
    })
    observer.observe(node)
    observer.observe(area)
    return () => observer.disconnect()
  }, [])

  // Keep the stored files-pane width inside the current desktop split bounds.
  // Compact windows show the tree as a fixed-width drawer, so they leave the
  // persisted desktop width alone until the window widens again.
  useEffect(() => {
    if (compact || splitAreaWidth <= 0) return
    const frame = window.requestAnimationFrame(() => {
      const width = splitAreaRef.current?.getBoundingClientRect().width ?? splitAreaWidth
      if (width <= 0) return
      const clamped = clampTreeWidth(treeWidth, width)
      if (clamped !== treeWidth) setTreeWidth(clamped)
    })
    return () => window.cancelAnimationFrame(frame)
  }, [compact, splitAreaWidth, treeWidth, setTreeWidth])

  // A stored ratio that is too narrow for the current window collapses, so the
  // editor is never left in the clipped 100–319 px range after a resize. Wait
  // for the next frame and re-measure the live DOM: a window-class change swaps
  // the tree and spacing in one commit, and the ResizeObserver can observe the
  // intermediate frame where the desktop tree is still mounted in compact CSS.
  useEffect(() => {
    if (panesWidth <= 0) return
    const frame = window.requestAnimationFrame(() => {
      const width = splitRef.current?.getBoundingClientRect().width ?? panesWidth
      if (width <= 0) return
      const snapped = snapSplitRatio(splitRatio, width)
      if (snapped !== splitRatio) setSplitRatio(snapped)
    })
    return () => window.cancelAnimationFrame(frame)
  }, [panesWidth, splitRatio, setSplitRatio])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!event.ctrlKey && !event.metaKey) return
      if (event.key.toLowerCase() === 's') {
        event.preventDefault()
        saveActive()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [saveActive])

  const startResize = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const container = splitRef.current
    if (!container) return
    event.preventDefault()

    const now = performance.now()
    const previous = lastPress.current
    if (now - previous.time < 350 && !previous.moved) {
      // Second press of a double-click: the shield swallows the native
      // `dblclick` event, so the toggle is detected here instead.
      lastPress.current = { time: 0, moved: false }
      togglePreviewMaximized()
      return
    }
    lastPress.current = { time: now, moved: false }

    const rect = container.getBoundingClientRect()
    if (rect.width <= 0) return

    // The <webview> is a separate frame and can swallow pointer moves once the
    // cursor crosses into the preview. A full-window shield keeps every move in
    // the host document, so the drag stays smooth all the way to either edge.
    installResizeShield((moveEvent) => {
      lastPress.current.moved = true
      const ratio = (moveEvent.clientX - rect.left) / rect.width
      setSplitRatio(snapSplitRatio(ratio, rect.width))
    })
  }

  const startTreeResize = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const container = splitAreaRef.current
    if (!container) return
    event.preventDefault()

    const now = performance.now()
    const previous = treeLastPress.current
    if (now - previous.time < 350 && !previous.moved) {
      treeLastPress.current = { time: 0, moved: false }
      setTreeWidth(DEFAULT_TREE_WIDTH)
      return
    }
    treeLastPress.current = { time: now, moved: false }

    const rect = container.getBoundingClientRect()
    if (rect.width <= 0) return

    installResizeShield((moveEvent) => {
      treeLastPress.current.moved = true
      setTreeWidth(clampTreeWidth(moveEvent.clientX - rect.left, rect.width))
    })
  }

  const resizeTreeByKeyboard = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    const width = splitAreaRef.current?.getBoundingClientRect().width ?? splitAreaWidth
    const step = event.shiftKey ? 64 : 16
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      setTreeWidth(clampTreeWidth(treeWidth - step, width))
    } else if (event.key === 'ArrowRight') {
      event.preventDefault()
      setTreeWidth(clampTreeWidth(treeWidth + step, width))
    } else if (event.key === 'Home') {
      event.preventDefault()
      setTreeWidth(clampTreeWidth(DEFAULT_TREE_WIDTH, width))
    } else if (event.key === 'End') {
      event.preventDefault()
      setTreeWidth(treeWidthLimits(width).max)
    }
  }

  const resizeByKeyboard = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    const width = splitRef.current?.getBoundingClientRect().width ?? 0
    const step = event.shiftKey ? 0.1 : 0.02
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      setSplitRatio(snapSplitRatio(splitRatio - step, width))
    } else if (event.key === 'ArrowRight') {
      event.preventDefault()
      // Once collapsed, ArrowRight restores the balanced split instead of
      // crawling through invisible ratios until the editor reaches 320 px.
      setSplitRatio(
        isEditorCollapsed(splitRatio, width)
          ? DEFAULT_SPLIT_RATIO
          : snapSplitRatio(splitRatio + step, width)
      )
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault()
      // Home restores the balanced split, End gives the preview the full width.
      setSplitRatio(event.key === 'Home' ? DEFAULT_SPLIT_RATIO : splitRatioLimits(width).min)
    }
  }

  const togglePreviewMaximized = (): void => {
    const width = splitRef.current?.getBoundingClientRect().width ?? 0
    const widestPreview = splitRatioLimits(width).min
    const maximized = splitRatio <= widestPreview + 0.01
    setSplitRatio(maximized ? DEFAULT_SPLIT_RATIO : widestPreview)
  }

  const editorCollapsed = showPreview && isEditorCollapsed(splitRatio, panesWidth)
  const treeLimits = treeWidthLimits(splitAreaWidth)
  const errorCount = problems.filter((problem) => problem.severity === 'error').length
  const tagsVisible = compact ? compactTagsOpen : showTags

  const panelActive = (id: RailItem['id']): boolean => {
    if (compact) {
      if (id === 'tree') return compactTreeOpen
      if (id === 'tags') return compactTagsOpen
    }
    return id === 'problems'
      ? showProblems
      : id === 'tree'
        ? showTree
        : id === 'tags'
          ? showTags
          : showPreview
  }

  const toggleRailPanel = (id: RailItem['id']): void => {
    if (compact && id === 'tree') {
      if (!compactTreeOpen) setCompactTagsOpen(false)
      setCompactTreeOpen(!compactTreeOpen)
      return
    }
    if (compact) {
      if (compactTreeOpen) setCompactTreeOpen(false)
      if (id === 'tags') {
        setCompactTagsOpen(!compactTagsOpen)
        return
      }
    }
    togglePanel(id)
  }

  const serverLabel =
    server.state === 'starting'
      ? t('workspace.serverStarting')
      : server.state === 'running'
        ? server.phpAvailable
          ? t('workspace.serverRunning')
          : t('workspace.serverStatic')
        : server.state === 'failed'
          ? t('workspace.serverFailed')
          : t('workspace.serverStopped')

  const serverTone =
    server.state === 'running' ? (server.phpAvailable ? 'ok' : 'warn') : server.state === 'starting' ? 'busy' : 'bad'

  const serverDetail = server.message
    ? t(`errors.${server.message}`)
    : server.port
      ? `127.0.0.1:${server.port}`
      : null
  const serverTitle = serverDetail ? `${serverLabel} · ${serverDetail}` : serverLabel
  const canRetryServer = server.state === 'stopped' || server.state === 'failed'

  return (
    <div className="workspace" data-window-class={windowClass}>
      <header className="app-bar">
        <Brand />
        <div className="app-bar__project">
          {project ? (
            <button
              type="button"
              className="project-chip"
              title={project.root}
              onClick={() => void revealItem(project.root)}
            >
              <Icon name="folderOpen" size={18} />
              <span className="project-chip__name">{project.name}</span>
              <span className="project-chip__path">{project.root}</span>
            </button>
          ) : (
            <span className="project-chip is-empty">{t('workspace.noProject')}</span>
          )}
        </div>

        <div className="app-bar__status">
          <span className={`server-status is-${serverTone}`} title={serverTitle} role="status">
            {server.state === 'starting' ? (
              <Spinner size={14} />
            ) : (
              <span className="server-status__dot" aria-hidden="true" />
            )}
            <span>{serverLabel}</span>
            {server.state === 'running' && server.port ? (
              <span className="server-status__port">{server.port}</span>
            ) : null}
          </span>
          {canRetryServer ? (
            <button
              type="button"
              className="server-status__retry"
              onClick={() => void retryServer()}
            >
              <Icon name="refresh" size={16} />
              <span>{t('workspace.retryServer')}</span>
            </button>
          ) : null}
        </div>

        <div className="app-bar__actions">
          <UpdateChip />
          <IconButton
            icon="save"
            label={t('actions.save')}
            dense
            onClick={() => saveActive()}
          />
          <IconButton
            icon="settings"
            label={t('settings.title')}
            dense
            selected={settingsOpen}
            onClick={() => setSettingsOpen(true)}
          />
          <IconButton
            icon="folderOpen"
            label={t('actions.closeProject')}
            dense
            tooltipSide="left"
            onClick={() => void closeProject()}
          />
        </div>
      </header>

      <div className="workspace__body">
        <nav className="rail" aria-label={t('workspace.files')}>
          <div className="rail__items">
            {RAIL_ITEMS.map((item) => {
              const active = panelActive(item.id)
              return (
                <button
                  key={item.id}
                  ref={item.id === 'tree' ? treeToggleRef : undefined}
                  type="button"
                  className={`rail__item${active ? ' is-active' : ''}`}
                  aria-pressed={active}
                  onClick={() => toggleRailPanel(item.id)}
                >
                  <span className="rail__item-content">
                    <span className="rail__indicator">
                      <Icon name={item.icon} size={24} />
                    </span>
                    {item.id === 'problems' && problems.length > 0 ? (
                      <span className={`rail__badge${errorCount > 0 ? ' has-errors' : ''}`}>
                        {problems.length > 99 ? '99+' : problems.length}
                      </span>
                    ) : null}
                    <span className="rail__label">{t(item.labelKey)}</span>
                  </span>
                </button>
              )
            })}
          </div>
          <div className="rail__footer">
            <button
              type="button"
              className={`rail__item${settingsOpen ? ' is-active' : ''}`}
              aria-pressed={settingsOpen}
              onClick={() => setSettingsOpen(true)}
            >
              <span className="rail__item-content">
                <span className="rail__indicator">
                  <Icon name="settings" size={24} />
                </span>
                <span className="rail__label">{t('workspace.settings')}</span>
              </span>
            </button>
          </div>
        </nav>

        <div className="workspace__content">
          <div
            className="workspace__split"
            ref={splitAreaRef}
            style={{ '--tree-pane-width': `${treeWidth}px` } as CSSProperties}
          >
            {!compact && showTree ? (
              <>
                <FileTree />
                <div
                  className="tree-splitter"
                  role="separator"
                  aria-orientation="vertical"
                  aria-label={t('workspace.files')}
                  aria-valuenow={Math.round(treeWidth)}
                  aria-valuemin={Math.round(treeLimits.min)}
                  aria-valuemax={Math.round(treeLimits.max)}
                  tabIndex={0}
                  onPointerDown={startTreeResize}
                  onKeyDown={resizeTreeByKeyboard}
                >
                  <span className="splitter__grip" />
                </div>
              </>
            ) : null}

            <div className="workspace__panes" ref={splitRef}>
              <div
                className={`workspace__editor-column${editorCollapsed ? ' is-collapsed' : ''}`}
                aria-hidden={editorCollapsed || undefined}
                inert={editorCollapsed || undefined}
                style={
                  showPreview
                    ? {
                        flexBasis: editorCollapsed ? '0%' : `${splitRatio * 100}%`,
                        flexGrow: 0,
                        flexShrink: 1
                      }
                    : undefined
                }
              >
                {tagsVisible ? (
                  <TagShelf onClose={compact ? () => setCompactTagsOpen(false) : undefined} />
                ) : null}
                <EditorPane />
              </div>

              {showPreview ? (
                <>
                  <div
                    className="splitter"
                    role="separator"
                    aria-orientation="vertical"
                    aria-label={t('workspace.preview')}
                    aria-valuenow={Math.round(splitRatio * 100)}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    tabIndex={0}
                    onPointerDown={startResize}
                    onKeyDown={resizeByKeyboard}
                  >
                    <span className="splitter__grip" />
                  </div>
                  <div className="workspace__preview-column">
                    <PreviewPane />
                  </div>
                </>
              ) : null}
            </div>
          </div>

          <ProblemsPanel />

          {compact && treeOverlay.mounted ? (
            <>
              <div
                className={`supporting-scrim${treeOverlay.closing ? ' is-closing' : ''}`}
                aria-hidden="true"
                onClick={treeOverlay.closing ? undefined : closeTreeOverlay}
              />
              <div
                className={`supporting-drawer${treeOverlay.closing ? ' is-closing' : ''}`}
                role="dialog"
                aria-modal="true"
                aria-label={t('workspace.files')}
                aria-hidden={treeOverlay.closing || undefined}
                tabIndex={-1}
                ref={drawerRef}
                onAnimationEnd={(event) => {
                  if (treeOverlay.closing && isExitAnimationEnd(event, 'drawer-move-out')) {
                    treeOverlay.finish()
                  }
                }}
              >
                <FileTree onClose={closeTreeOverlay} />
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  )
}

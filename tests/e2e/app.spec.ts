import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Locator,
  type Page
} from '@playwright/test'
import { startReleaseFeed } from './updater-feed'

const appDir = process.cwd()

interface Session {
  app: ElectronApplication
  page: Page
  dataDir: string
  projectsDir: string
}

interface LaunchOptions {
  env?: Record<string, string>
  settings?: Record<string, unknown>
  args?: string[]
  dataDir?: string
  projectsDir?: string
  pinWindow?: boolean
}

async function launch(options: LaunchOptions = {}): Promise<Session> {
  const dataDir = options.dataDir ?? (await fs.mkdtemp(path.join(os.tmpdir(), 'webyou-data-')))
  const projectsDir =
    options.projectsDir ?? (await fs.mkdtemp(path.join(os.tmpdir(), 'webyou-projects-')))
  if (options.settings) {
    await fs.writeFile(
      path.join(dataDir, 'settings.json'),
      JSON.stringify(options.settings, null, 2),
      'utf8'
    )
  }
  if (options.pinWindow !== false) {
    // Layout scenarios start from a normal window, not the first-launch
    // maximized state that the window-state tests cover separately. The size
    // is part of the initial construction because Windows clamps later
    // setBounds calls to the work area on small CI displays.
    await fs.writeFile(
      path.join(dataDir, 'window-state.json'),
      JSON.stringify({ width: 1460, height: 940, maximized: false }),
      'utf8'
    )
  }
  const app = await electron.launch({
    // A private user-data dir keeps the single-instance lock and the disk cache
    // away from a copy of WebYou the developer may already have open.
    args: [`--user-data-dir=${dataDir}`, ...(options.args ?? []), '.'],
    cwd: appDir,
    env: {
      ...process.env,
      WEBYOU_DATA_DIR: dataDir,
      ...(options.pinWindow !== false ? { WEBYOU_E2E_WINDOW_STATE_UNCLAMPED: '1' } : {}),
      ...options.env
    }
  })
  const page = await app.firstWindow()
  page.on('pageerror', (error) => console.error('[renderer]', error))
  await page.waitForSelector('.start-screen')
  if (options.pinWindow !== false) {
    // Some Linux window managers tile new windows to the work area after they
    // are mapped. Pin the app's default size after it is shown so layout
    // scenarios start from the same 1460×940 desktop class everywhere.
    await app.evaluate(async ({ BrowserWindow }) => {
      const window = BrowserWindow.getAllWindows()[0]
      if (!window) return
      if (!window.isVisible()) {
        await new Promise<void>((resolve) => window.once('show', () => resolve()))
      }
      window.setBounds({ width: 1460, height: 940 })
    })
    await page.waitForFunction(() => window.innerWidth >= 1040, undefined, { timeout: 10_000 })
  }
  await page.evaluate(() => localStorage.clear())
  await page.evaluate(async () => {
    const api = (window as unknown as { webyou: { settings: { set: (patch: object) => Promise<unknown> } } }).webyou
    await api.settings.set({ language: 'en', theme: 'light' })
  })
  await page.reload()
  await page.waitForSelector('.start-screen')
  await stubFolderDialog(app, projectsDir)
  await stubTrash(app)
  return { app, page, dataDir, projectsDir }
}

async function stubFolderDialog(app: ElectronApplication, folder: string): Promise<void> {
  await app.evaluate(async ({ dialog }, chosen: string) => {
    ;(dialog as unknown as { showOpenDialog: unknown }).showOpenDialog = async () => ({
      canceled: false,
      filePaths: [chosen]
    })
  }, folder)
}

async function stubTrash(app: ElectronApplication): Promise<void> {
  // These tests exercise editor state, not the OS recycle bin. On Windows CI a
  // preview request can briefly hold the file, making shell.trashItem fail or
  // hang. A deterministic permanent delete keeps the suite focused on the
  // dirty-buffer behavior.
  await app.evaluate(({ shell }) => {
    const fs = process.getBuiltinModule('node:fs/promises') as typeof import('node:fs/promises')
    ;(shell as unknown as { trashItem: (target: string) => Promise<void> }).trashItem = (
      target
    ) => fs.rm(target, { recursive: true, force: true })
  })
}

async function close(session: Session, options: { keepData?: boolean } = {}): Promise<void> {
  await session.app.close().catch(() => undefined)
  if (!options.keepData) {
    await fs.rm(session.dataDir, { recursive: true, force: true }).catch(() => undefined)
  }
  await fs.rm(session.projectsDir, { recursive: true, force: true }).catch(() => undefined)
}

async function closeWindow(session: Session): Promise<void> {
  const closed = session.app.waitForEvent('close', { timeout: 30_000 })
  await session.app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.close()
  })
  await closed
}

async function createProject(
  session: Session,
  templateName: string,
  projectName: string
): Promise<void> {
  const { page, projectsDir } = session
  await page.getByRole('button', { name: 'Create from template', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await dialog.getByRole('radio', { name: new RegExp(templateName) }).click()
  await dialog.locator('input.md-field__input:not([readonly])').fill(projectName)
  await dialog.getByRole('button', { name: 'Browse…' }).click()
  await expect(dialog.locator('input.md-field__input--mono')).toHaveValue(projectsDir)
  await dialog.getByRole('button', { name: 'Create', exact: true }).click()
  await expect(page.locator('.workspace')).toBeVisible()
  await expect(page.locator('.project-chip__name')).toHaveText(projectName)
}

async function expectPortalTooltip(page: Page, trigger: Locator, label: string): Promise<void> {
  await page.mouse.move(4, 4)
  await expect(page.getByRole('tooltip')).toHaveCount(0)
  await trigger.hover()
  const tooltip = page.getByRole('tooltip')
  await expect(tooltip).toBeVisible()
  await expect(tooltip).toHaveText(label)
  const layout = await tooltip.evaluate((element) => {
    const rect = element.getBoundingClientRect()
    const style = getComputedStyle(element)
    const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
    return {
      parentIsBody: element.parentElement === document.body,
      position: style.position,
      left: rect.left,
      top: rect.top,
      right: rect.right,
      bottom: rect.bottom,
      hit: Boolean(hit?.closest('[role="tooltip"]'))
    }
  })
  const viewport = await page.evaluate(() => ({
    width: window.innerWidth,
    height: window.innerHeight
  }))
  expect(layout.parentIsBody).toBe(true)
  expect(layout.position).toBe('fixed')
  expect(layout.left).toBeGreaterThanOrEqual(0)
  expect(layout.top).toBeGreaterThanOrEqual(0)
  expect(layout.right).toBeLessThanOrEqual(viewport.width)
  expect(layout.bottom).toBeLessThanOrEqual(viewport.height)
  expect(layout.hit).toBe(true)
  await page.keyboard.press('Escape')
  await expect(tooltip).toHaveCount(0)
}

async function previewText(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const webview = document.querySelector('webview') as
      | (HTMLElement & { executeJavaScript?: (code: string) => Promise<unknown> })
      | null
    if (!webview?.executeJavaScript) return ''
    try {
      const value = await webview.executeJavaScript('document.body ? document.body.innerText : ""')
      return typeof value === 'string' ? value : ''
    } catch {
      return ''
    }
  })
}

async function replaceEditorContent(page: Page, html: string): Promise<void> {
  await page.locator('.cm-content').click()
  await page.keyboard.press('Control+A')
  await page.keyboard.insertText(html)
}

/** Raise the autosave delay so only an explicit flush can persist the edit. */
async function setAutoSaveDelay(page: Page): Promise<void> {
  await page.locator('.rail__item', { hasText: 'Settings' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  const range = dialog.getByRole('slider', { name: 'Auto-save delay' })
  // Set the value the way a controlled range input expects it.
  await range.evaluate((element) => {
    const input = element as HTMLInputElement
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
    setter?.call(input, '3000')
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await expect(range).toHaveValue('3000')
  // The setting is written on a 160 ms debounce; let it land before closing.
  await page.waitForTimeout(250)
  await page.keyboard.press('Escape')
  await expect(dialog).not.toBeVisible()
}

async function fileExists(target: string): Promise<boolean> {
  return fs
    .access(target)
    .then(() => true)
    .catch(() => false)
}

async function setReadOnly(target: string, readOnly: boolean): Promise<void> {
  await fs.chmod(target, readOnly ? 0o444 : 0o666)
  // On POSIX, renaming over a read-only file still succeeds when the directory
  // is writable, so lock the directory to exercise the save-failure path too.
  if (process.platform !== 'win32') {
    await fs.chmod(path.dirname(target), readOnly ? 0o555 : 0o755)
  }
}

async function setWindowSize(
  session: Session,
  width: number,
  height: number
): Promise<void> {
  await session.app.evaluate(
    ({ BrowserWindow }, size: { width: number; height: number }) => {
      BrowserWindow.getAllWindows()[0]?.setBounds({ width: size.width, height: size.height })
    },
    { width, height }
  )
}

/** Drag the splitter all the way right so the preview keeps only its minimum width. */
async function shrinkPreview(page: Page): Promise<void> {
  const panes = await page.locator('.workspace__panes').boundingBox()
  const splitter = await page.locator('.splitter').boundingBox()
  if (!panes || !splitter) throw new Error('split layout is not rendered')
  const y = splitter.y + splitter.height / 2
  await page.mouse.move(splitter.x + splitter.width / 2, y)
  await page.mouse.down()
  await page.mouse.move(panes.x + panes.width - 2, y, { steps: 20 })
  await page.mouse.up()
}

interface MotionPerfSample {
  frames: number[]
  longTasks: number[]
}

interface MotionPerfSummary {
  samples: number
  averageMs: number
  p95Ms: number
  maxMs: number
  longTasks: number
  longestTaskMs: number
}

async function startMotionPerf(page: Page): Promise<void> {
  await page.evaluate(() => {
    const state = {
      frames: [] as number[],
      longTasks: [] as number[],
      running: true,
      observer: null as PerformanceObserver | null
    }
    ;(window as unknown as { __webyouMotionPerf: typeof state }).__webyouMotionPerf = state
    let last = performance.now()
    const tick = (now: number): void => {
      state.frames.push(now - last)
      last = now
      if (state.running) requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
    try {
      const observer = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) state.longTasks.push(entry.duration)
      })
      observer.observe({ entryTypes: ['longtask'] })
      state.observer = observer
    } catch {
      // longtask entries are Chromium-only; frame intervals still measure.
    }
  })
}

async function stopMotionPerf(page: Page): Promise<MotionPerfSummary> {
  const sample = await page.evaluate<MotionPerfSample>(() => {
    const state = (
      window as unknown as {
        __webyouMotionPerf: {
          frames: number[]
          longTasks: number[]
          running: boolean
          observer: PerformanceObserver | null
        }
      }
    ).__webyouMotionPerf
    state.running = false
    state.observer?.disconnect()
    return { frames: state.frames.slice(1), longTasks: state.longTasks }
  })
  const sorted = [...sample.frames].sort((a, b) => a - b)
  const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] ?? 0
  return {
    samples: sorted.length,
    averageMs: sorted.reduce((sum, value) => sum + value, 0) / Math.max(1, sorted.length),
    p95Ms: p95,
    maxMs: sorted[sorted.length - 1] ?? 0,
    longTasks: sample.longTasks.length,
    longestTaskMs: Math.max(0, ...sample.longTasks)
  }
}

/**
 * Exit overlays keep a short effects fade and a longer spatial move. Once the
 * fade has finished, the element must still be mounted until the move ends so
 * the exit is not cut off.
 */
async function exitSurvivesEffectsFade(
  page: Page,
  rootSelector: string,
  spatialAnimation: string
): Promise<{ found: boolean; mountedAfterFade: boolean; spatialRunning: boolean }> {
  return page.evaluate(
    async ({ rootSelector: selector, spatialAnimation: spatial }) => {
      const root = document.querySelector<HTMLElement>(selector)
      const scrim = root?.closest<HTMLElement>('.md-dialog-scrim, .supporting-scrim') ?? root
      if (!root || !scrim) return { found: false, mountedAfterFade: false, spatialRunning: false }
      const fade = root
        .getAnimations()
        .find((animation) => (animation as CSSAnimation).animationName === 'fade-out')
      if (!fade) return { found: false, mountedAfterFade: false, spatialRunning: false }
      await fade.finished.catch(() => undefined)
      return {
        found: true,
        mountedAfterFade: root.isConnected && scrim.isConnected && scrim.classList.contains('is-closing'),
        spatialRunning: root
          .getAnimations()
          .some(
            (animation) =>
              (animation as CSSAnimation).animationName === spatial &&
              animation.playState === 'running'
          )
      }
    },
    { rootSelector, spatialAnimation }
  )
}

test('creates a site from a template and updates the live preview', async () => {
  const session = await launch()
  try {
    const { page } = session
    await createProject(session, 'Blank page', 'e2e-site')

    await expect(page.getByRole('tab', { name: /index\.html/ })).toBeVisible()
    const webview = page.locator('webview.preview-frame')
    await expect(webview).toHaveAttribute('src', /^http:\/\/127\.0\.0\.1:\d+\/index\.html/)
    await expect.poll(() => previewText(page)).toContain('Hi! I am learning to build websites.')

    await replaceEditorContent(
      page,
      [
        '<!doctype html>',
        '<html lang="en">',
        '  <head>',
        '    <meta charset="utf-8">',
        '    <title>Live preview</title>',
        '  </head>',
        '  <body>',
        '    <h1>Live preview works</h1>',
        '  </body>',
        '</html>'
      ].join('\n')
    )

    await expect.poll(() => previewText(page), { timeout: 25_000 }).toContain('Live preview works')

    await page.locator('.cm-content').click()
    await page.keyboard.press('Control+End')
    await page.getByRole('button', { name: 'Text', exact: true }).click()
    await page.locator('.tag-button', { hasText: '<p>' }).click()
    await expect(page.locator('.cm-content')).toContainText('<p></p>')

    // Typing after a tag insert is a separate undo step: one Ctrl+Z removes the
    // text but keeps the tag (P2-9).
    await page.keyboard.type('hello')
    await page.keyboard.press('Control+Z')
    await expect(page.locator('.cm-content')).not.toContainText('hello')
    await expect(page.locator('.cm-content')).toContainText('<p></p>')
  } finally {
    await close(session)
  }
})

test('names tag actions accessibly and dismisses tooltips', async () => {
  const session = await launch()
  try {
    const { page } = session
    await createProject(session, 'Blank page', 'e2e-tag-shelf')
    await expect(page.getByRole('group', { name: 'Tag categories' })).toBeVisible()
    await expect(page.getByRole('group', { name: 'Available tags' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Hide tags' })).toBeVisible()
    await page.getByRole('button', { name: 'Text', exact: true }).click()
    const paragraph = page.locator('.tag-button', { hasText: '<p>' })
    await expect(paragraph).toHaveAttribute('aria-label', 'A paragraph of text. (<p>)')
    const tooltip = page.getByRole('tooltip')

    await paragraph.hover()
    await expect(tooltip).toBeVisible()
    await expect(tooltip).toHaveText('A paragraph of text.')
    const box = await tooltip.boundingBox()
    if (!box) throw new Error('tooltip is not rendered')
    const viewport = await page.evaluate(() => ({
      width: window.innerWidth,
      height: window.innerHeight
    }))
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.y).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(viewport.width)
    expect(box.y + box.height).toBeLessThanOrEqual(viewport.height)

    await tooltip.hover()
    await page.waitForTimeout(200)
    await expect(tooltip).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(tooltip).toHaveCount(0)

    await page.mouse.move(4, 4)
    await paragraph.focus()
    await expect(tooltip).toBeVisible()
    await paragraph.evaluate((element) => (element as HTMLButtonElement).blur())
    await expect(tooltip).toHaveCount(0)
  } finally {
    await close(session)
  }
})

test('does not copy app chrome from the start screen or settings', async () => {
  const session = await launch()
  const { app, page } = session
  try {
    const copyChrome = async (): Promise<{ selected: string; clipboard: string }> => {
      await page.keyboard.press('Control+A')
      const selected = await page.evaluate(() => window.getSelection()?.toString() ?? '')
      await page.keyboard.press('Control+C')
      return { selected, clipboard: await app.evaluate(({ clipboard }) => clipboard.readText()) }
    }
    const sentinel = 'webyou-clipboard-sentinel'
    await app.evaluate(({ clipboard }, text) => clipboard.writeText(text), sentinel)

    await page.locator('.hero__title').click()
    expect(await copyChrome()).toEqual({ selected: '', clipboard: sentinel })

    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    const dataPath = await dialog.locator('.about-list__path').innerText()
    await dialog.locator('.md-dialog__body').click({ position: { x: 5, y: 5 } })
    // Settings chrome stays out of the selection; only the copyable data path
    // remains selectable in the open dialog.
    expect(await copyChrome()).toEqual({ selected: dataPath, clipboard: dataPath })
  } finally {
    await close(session)
  }
})

test('offers text editing actions with shortcut hints and copies the selection', async () => {
  const session = await launch()
  const { page } = session
  try {
    await createProject(session, 'Blank page', 'e2e-text-menu')
    const editor = page.locator('.cm-content')
    await editor.click()
    await page.keyboard.press('Control+A')
    await page.keyboard.insertText('COPY-MARKER')
    await page.keyboard.press('Control+A')

    await editor.click({ button: 'right' })
    const menu = page.getByRole('menu', { name: 'Text actions' })
    await expect(menu).toBeVisible()
    await expect(menu.getByRole('menuitem')).toHaveCount(5)
    await expect(menu.locator('.md-menu__shortcut')).toHaveText([
      'Ctrl + X',
      'Ctrl + C',
      'Ctrl + V',
      'Delete',
      'Ctrl + A'
    ])

    await menu.getByRole('menuitem', { name: 'Copy', exact: true }).click()
    await expect(menu).toHaveCount(0)
    expect(await session.app.evaluate(({ clipboard }) => clipboard.readText())).toBe('COPY-MARKER')
    await expect(editor).toBeFocused()

    // Actions that need a selection stay visible but become disabled.
    await page.keyboard.press('ArrowRight')
    await editor.click({ button: 'right' })
    await expect(menu).toBeVisible()
    await expect(menu.getByRole('menuitem', { name: 'Cut', exact: true })).toHaveAttribute(
      'aria-disabled',
      'true'
    )
    await expect(menu.getByRole('menuitem', { name: 'Copy', exact: true })).toHaveAttribute(
      'aria-disabled',
      'true'
    )
    await expect(menu.getByRole('menuitem', { name: 'Paste', exact: true })).not.toHaveAttribute(
      'aria-disabled',
      'true'
    )

    await page.keyboard.press('Escape')
    await expect(menu).toHaveCount(0)
    await expect(editor).toBeFocused()
  } finally {
    await close(session)
  }
})

test('keeps menu focus rings keyboard-only after pointer selection', async () => {
  const session = await launch()
  const { page } = session
  try {
    await createProject(session, 'Blank page', 'e2e-menu-pointer-focus')
    const line = page.locator('.cm-line').nth(1)
    const selectLine = async (): Promise<void> => {
      const box = await line.boundingBox()
      if (!box) throw new Error('editor line is not rendered')
      const y = box.y + box.height / 2
      await page.mouse.move(box.x + 20, y)
      await page.mouse.down()
      await page.mouse.move(box.x + 100, y, { steps: 5 })
      await page.mouse.up()
    }

    await selectLine()
    await page.keyboard.press('Escape')
    await selectLine()
    const box = await line.boundingBox()
    if (!box) throw new Error('editor line is not rendered')
    await page.mouse.click(box.x + 60, box.y + box.height / 2, { button: 'right' })

    const menu = page.getByRole('menu', { name: 'Text actions' })
    await expect(menu).toBeVisible()
    const cut = menu.getByRole('menuitem', { name: 'Cut', exact: true })
    await expect(cut).toBeFocused()
    await expect(menu).not.toHaveClass(/is-keyboard/)
    await expect
      .poll(() => cut.evaluate((element) => getComputedStyle(element, '::before').outlineStyle))
      .toBe('none')

    await page.keyboard.press('ArrowDown')
    await expect(menu).toHaveClass(/is-keyboard/)
    const focused = menu.locator('.md-menu__item:focus')
    await expect
      .poll(() => focused.evaluate((element) => getComputedStyle(element, '::before').outlineStyle))
      .toBe('solid')

    await menu.getByRole('menuitem', { name: 'Paste', exact: true }).hover()
    await expect(menu).not.toHaveClass(/is-keyboard/)
    await expect
      .poll(() => focused.evaluate((element) => getComputedStyle(element, '::before').outlineStyle))
      .toBe('none')
  } finally {
    await close(session)
  }
})

test('uses a Material listbox select in tag forms', async () => {
  const session = await launch()
  const { page } = session
  try {
    await createProject(session, 'Blank page', 'e2e-m3-select')
    await page.locator('.tag-button', { hasText: '!html' }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByRole('heading', { name: 'Insert a page skeleton' })).toBeVisible()
    await expect(page.locator('select')).toHaveCount(0)

    const trigger = dialog.getByRole('combobox', { name: 'Page language' })
    await expect(trigger).toHaveAttribute('aria-expanded', 'false')
    await expect(trigger).toContainText('English')

    await trigger.click()
    const listbox = page.getByRole('listbox', { name: 'Page language' })
    await expect(listbox).toBeVisible()
    await expect(listbox).toHaveClass(/md-select-menu/)
    await expect(listbox.getByRole('option')).toHaveCount(2)
    const english = listbox.getByRole('option', { name: 'English' })
    const russian = listbox.getByRole('option', { name: 'Русский' })
    await expect(english).toHaveAttribute('aria-selected', 'true')
    await expect(russian).toHaveAttribute('aria-selected', 'false')
    await expect(listbox.locator('.is-selected .md-select-menu__check svg')).toHaveCount(1)
    await expect(trigger).toHaveAttribute('aria-expanded', 'true')
    await expect(trigger).toBeFocused()

    const menuBox = await listbox.boundingBox()
    const viewport = await page.evaluate(() => ({
      width: window.innerWidth,
      height: window.innerHeight
    }))
    expect(menuBox).not.toBeNull()
    expect(menuBox!.x).toBeGreaterThanOrEqual(0)
    expect(menuBox!.y).toBeGreaterThanOrEqual(0)
    expect(menuBox!.x + menuBox!.width).toBeLessThanOrEqual(viewport.width)
    expect(menuBox!.y + menuBox!.height).toBeLessThanOrEqual(viewport.height)

    await page.keyboard.press('ArrowDown')
    await expect(russian).toHaveClass(/is-active/)
    await expect(trigger).toHaveAttribute('aria-activedescendant', /option-1/)
    // The selected item uses the dynamic secondary container, not a fixed
    // tertiary accent, so it follows the generated Material color scheme.
    const tokenColors = await page.evaluate(() => {
      const probe = document.createElement('span')
      document.body.appendChild(probe)
      const resolve = (token: string): string => {
        probe.style.backgroundColor = `var(--md-sys-color-${token})`
        return getComputedStyle(probe).backgroundColor
      }
      const result = {
        secondaryContainer: resolve('secondary-container'),
        tertiaryContainer: resolve('tertiary-container')
      }
      probe.remove()
      return result
    })
    expect(tokenColors.secondaryContainer).not.toBe(tokenColors.tertiaryContainer)
    await expect
      .poll(() =>
        page.evaluate(() => {
          const option = document.querySelector('.md-select-menu__option.is-selected')
          return option ? getComputedStyle(option, '::before').backgroundColor : ''
        })
      )
      .toBe(tokenColors.secondaryContainer)
    await page.keyboard.press('Enter')
    await expect(listbox).toHaveCount(0)
    await expect(trigger).toContainText('Русский')
    await expect(trigger).toHaveAttribute('aria-expanded', 'false')
    await expect(trigger).toBeFocused()

    // Escape closes only the listbox; the surrounding dialog stays open.
    await trigger.click()
    await expect(listbox).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(listbox).toHaveCount(0)
    await expect(dialog).toBeVisible()
    await expect(trigger).toBeFocused()

    await trigger.click()
    await page.getByRole('option', { name: 'English' }).click()
    await expect(trigger).toContainText('English')
    await trigger.click()
    await page.getByRole('option', { name: 'Русский' }).click()
    await expect(trigger).toContainText('Русский')

    await dialog.getByRole('button', { name: 'Insert', exact: true }).click()
    await expect(page.locator('.cm-content')).toContainText('<html lang="ru">')
  } finally {
    await close(session)
  }
})

test('shows a floating toolbar above selected editor text', async () => {
  const session = await launch()
  const { page } = session
  try {
    await createProject(session, 'Blank page', 'e2e-floating-toolbar')
    const editor = page.locator('.cm-content')
    await editor.click()
    await page.keyboard.press('Control+A')
    await page.keyboard.insertText('FLOAT-MARKER')
    await page.keyboard.press('Control+A')

    const toolbar = page.getByRole('toolbar', { name: 'Text actions' })
    await expect(toolbar).toBeVisible()
    await expect(toolbar.getByRole('button')).toHaveCount(3)

    await toolbar.getByRole('button', { name: 'Copy', exact: true }).click()
    expect(await session.app.evaluate(({ clipboard }) => clipboard.readText())).toBe(
      'FLOAT-MARKER'
    )
    await expect(toolbar).toHaveCount(0)
    await expect(editor).toBeFocused()

    await page.keyboard.press('Control+A')
    await expect(toolbar).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(toolbar).toHaveCount(0)

    await page.keyboard.press('Control+A')
    await expect(toolbar).toBeVisible()
    await page.keyboard.press('ArrowRight')
    await expect(toolbar).toHaveCount(0)
  } finally {
    await close(session)
  }
})

test('keeps the floating toolbar in view after Select all on a long document', async () => {
  const session = await launch()
  const { page } = session
  try {
    await createProject(session, 'Blank page', 'e2e-toolbar-select-all')
    const editor = page.locator('.cm-content')
    await editor.click()
    await page.keyboard.press('Control+Home')
    await page.keyboard.press('Shift+End')

    const toolbar = page.getByRole('toolbar', { name: 'Text actions' })
    await expect(toolbar).toBeVisible()
    await toolbar.getByRole('button', { name: 'Select all', exact: true }).click()
    await expect(toolbar).toBeVisible()

    const geometry = await page.evaluate(() => {
      const toolbarElement = document.querySelector('.md-floating-toolbar')
      const editorElement = document.querySelector('.code-editor')
      if (!toolbarElement || !editorElement) return null
      const toolbarRect = toolbarElement.getBoundingClientRect()
      const editorRect = editorElement.getBoundingClientRect()
      return {
        top: toolbarRect.top,
        bottom: toolbarRect.bottom,
        editorTop: editorRect.top,
        editorBottom: editorRect.bottom,
        windowHeight: window.innerHeight,
        selections: document.querySelectorAll('.cm-selectionBackground').length
      }
    })
    expect(geometry).not.toBeNull()
    expect(geometry!.selections).toBeGreaterThan(1)
    expect(geometry!.top).toBeGreaterThanOrEqual(geometry!.editorTop - 1)
    expect(geometry!.bottom).toBeLessThanOrEqual(
      Math.min(geometry!.editorBottom, geometry!.windowHeight) + 1
    )
  } finally {
    await close(session)
  }
})

test('keeps the slider tooltip and state layer unscaled while dragging', async () => {
  const session = await launch()
  const { page } = session
  try {
    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    const slider = dialog.getByRole('slider', { name: 'Font size' }).locator('..')
    await slider.scrollIntoViewIfNeeded()
    const handle = slider.locator('.md-slider__handle')
    const value = slider.locator('.md-slider__value')
    const box = await handle.boundingBox()
    if (!box) throw new Error('slider handle is not rendered')
    const y = box.y + box.height / 2
    await page.mouse.move(box.x + box.width / 2, y)
    await expect
      .poll(() =>
        value.evaluate(
          (element) => new DOMMatrixReadOnly(getComputedStyle(element).transform).a
        )
      )
      .toBeCloseTo(1, 2)
    const before = await value.evaluate((element) => {
      const rect = element.getBoundingClientRect()
      const style = getComputedStyle(element)
      return {
        width: rect.width,
        height: rect.height,
        layoutWidth: parseFloat(style.width),
        layoutHeight: parseFloat(style.height)
      }
    })

    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2 + 20, y, { steps: 4 })
    await expect
      .poll(() =>
        slider.evaluate((element) => {
          const handle = element.querySelector('.md-slider__handle') as HTMLElement
          return new DOMMatrixReadOnly(getComputedStyle(handle, '::after').transform).a
        })
      )
      .toBeCloseTo(0.5, 2)
    const during = await slider.evaluate((element) => {
      const handle = element.querySelector('.md-slider__handle') as HTMLElement
      const value = element.querySelector('.md-slider__value') as HTMLElement
      const state = getComputedStyle(handle, '::before')
      const rect = value.getBoundingClientRect()
      const valueStyle = getComputedStyle(value)
      return {
        handleScaleX: new DOMMatrixReadOnly(getComputedStyle(handle).transform).a,
        valueScaleX: new DOMMatrixReadOnly(valueStyle.transform).a,
        stateWidth: state.width,
        stateHeight: state.height,
        valueWidth: rect.width,
        valueHeight: rect.height,
        layoutWidth: parseFloat(valueStyle.width),
        layoutHeight: parseFloat(valueStyle.height)
      }
    })
    expect(before.width).toBeCloseTo(before.layoutWidth, 1)
    expect(before.height).toBeCloseTo(before.layoutHeight, 1)
    expect(during.handleScaleX).toBeCloseTo(1, 2)
    expect(during.valueScaleX).toBeCloseTo(1, 2)
    expect(during.stateWidth).toBe('40px')
    expect(during.stateHeight).toBe('40px')
    // The label text can change while dragging (e.g. 16px → 15px), so compare
    // the painted box with its untransformed layout size instead of the old
    // label width.
    expect(during.valueWidth).toBeCloseTo(during.layoutWidth, 1)
    expect(during.valueHeight).toBeCloseTo(during.layoutHeight, 1)
    await page.mouse.up()
  } finally {
    await close(session)
  }
})

test('moves the connected button group indicator without scaling icon segments', async () => {
  const session = await launch()
  const { page } = session
  try {
    await createProject(session, 'Blank page', 'e2e-connected-group')
    const group = page.locator('.preview-pane .segmented')
    const buttons = group.locator('.segmented__button')
    await expect(buttons).toHaveCount(3)
    await expect(group.locator('.md-icon-button__check')).toHaveCount(0)

    const rects = await buttons.evaluateAll((elements) =>
      elements.map((element) => {
        const rect = element.getBoundingClientRect()
        return { left: rect.left, right: rect.right }
      })
    )
    // M3 Expressive connected button groups keep a 2dp gap between segments.
    expect(rects[1].left - rects[0].right).toBeCloseTo(2, 1)
    expect(rects[2].left - rects[1].right).toBeCloseTo(2, 1)

    const indicatorX = (): Promise<string> =>
      group.evaluate((element) => getComputedStyle(element).getPropertyValue('--seg-x').trim())
    const initialX = await indicatorX()
    await page.getByRole('button', { name: 'Phone', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Phone', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    await expect.poll(indicatorX).not.toBe(initialX)

    const tablet = page.getByRole('button', { name: 'Tablet', exact: true })
    const phone = page.getByRole('button', { name: 'Phone', exact: true })
    const box = await tablet.boundingBox()
    if (!box) throw new Error('tablet segment is not rendered')
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    expect(
      await phone.evaluate((element) => getComputedStyle(element).transform)
    ).toBe('none')
    await page.mouse.up()
    await expect(tablet).toHaveAttribute('aria-pressed', 'true')
  } finally {
    await close(session)
  }
})

test('animates overlays on spatial/effects springs and respects reduced motion', async () => {
  const session = await launch()
  const { page } = session
  try {
    await createProject(session, 'Blank page', 'e2e-motion-overlays')
    await expect(page.locator('.md-dialog-scrim')).toHaveCount(0)

    await page.locator('.rail__footer .rail__item').click()
    const dialog = page.locator('.md-dialog')
    await expect(dialog).toBeVisible()
    const dialogMotion = await dialog.evaluate((element) => {
      const style = getComputedStyle(element)
      const scrim = getComputedStyle(element.closest('.md-dialog-scrim') as HTMLElement)
      return {
        animationName: style.animationName,
        animationDuration: style.animationDuration,
        scrimName: scrim.animationName,
        scrimDuration: scrim.animationDuration,
        easing: style.getPropertyValue('--webyou-motion-spatial-default-easing').trim()
      }
    })
    expect(dialogMotion.animationName.split(',').map((name) => name.trim())).toEqual([
      'fade-in',
      'dialog-move-in'
    ])
    expect(dialogMotion.animationDuration.replace(/\s/g, '').split(',')).toEqual([
      '0.24s',
      '0.32s'
    ])
    expect(dialogMotion.scrimName).toBe('fade-in')
    expect(dialogMotion.scrimDuration).toBe('0.24s')
    expect(dialogMotion.easing.startsWith('linear(')).toBe(true)

    await page.keyboard.press('Escape')
    await expect(page.locator('.md-dialog-scrim.is-closing')).toHaveCount(1)
    const dialogExit = await exitSurvivesEffectsFade(page, '.md-dialog', 'dialog-move-out')
    expect(dialogExit.found).toBe(true)
    expect(dialogExit.mountedAfterFade).toBe(true)
    expect(dialogExit.spatialRunning).toBe(true)
    await expect(page.locator('.md-dialog-scrim')).toHaveCount(0)

    const editor = page.locator('.cm-content')
    await editor.click({ button: 'right' })
    await expect(page.getByRole('menu', { name: 'Text actions' })).toBeVisible()
    const menuMotion = await page.locator('.md-menu').evaluate((element) => {
      const style = getComputedStyle(element)
      return {
        animationName: style.animationName,
        animationDuration: style.animationDuration
      }
    })
    expect(menuMotion.animationName.split(',').map((name) => name.trim())).toEqual([
      'fade-in',
      'menu-move-in'
    ])
    expect(menuMotion.animationDuration.replace(/\s/g, '').split(',')).toEqual([
      '0.15s',
      '0.32s'
    ])
    await page.keyboard.press('Escape')
    await expect(page.locator('.md-menu.is-closing')).toHaveCount(1)
    const menuExit = await exitSurvivesEffectsFade(page, '.md-menu', 'menu-move-out')
    expect(menuExit.found).toBe(true)
    expect(menuExit.mountedAfterFade).toBe(true)
    expect(menuExit.spatialRunning).toBe(true)
    await expect(page.locator('.md-menu')).toHaveCount(0)

    await setWindowSize(session, 900, 700)
    await expect(page.locator('.workspace')).toHaveAttribute('data-window-class', 'compact')
    await page.locator('.rail__item').first().click()
    const drawer = page.locator('.supporting-drawer')
    await expect(drawer).toBeVisible()
    const drawerMotion = await drawer.evaluate((element) => {
      const style = getComputedStyle(element)
      return {
        animationName: style.animationName,
        animationDuration: style.animationDuration
      }
    })
    expect(drawerMotion.animationName.split(',').map((name) => name.trim())).toEqual([
      'fade-in',
      'drawer-move-in'
    ])
    expect(drawerMotion.animationDuration.replace(/\s/g, '').split(',')).toEqual([
      '0.15s',
      '0.32s'
    ])
    await page.keyboard.press('Escape')
    await expect(page.locator('.supporting-drawer.is-closing')).toHaveCount(1)
    const drawerExit = await exitSurvivesEffectsFade(page, '.supporting-drawer', 'drawer-move-out')
    expect(drawerExit.found).toBe(true)
    expect(drawerExit.mountedAfterFade).toBe(true)
    expect(drawerExit.spatialRunning).toBe(true)
    await expect(page.locator('.supporting-drawer')).toHaveCount(0)

    await page.getByRole('button', { name: 'Phone', exact: true }).click()
    const indicatorMotion = await page
      .locator('.preview-pane .segmented__indicator')
      .evaluate((element) => {
        const animation = element.getAnimations()[0]
        const timing = animation?.effect?.getTiming()
        return {
          running: animation?.playState === 'running',
          easing: timing?.easing,
          duration: timing?.duration
        }
      })
    expect(indicatorMotion.running).toBe(true)
    expect(indicatorMotion.easing.startsWith('linear(')).toBe(true)
    expect(indicatorMotion.duration).toBe(320)

    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.locator('.rail__footer .rail__item').click()
    await expect(page.locator('.md-dialog')).toBeVisible()
    const reducedDialog = await page.locator('.md-dialog').evaluate((element) => {
      const style = getComputedStyle(element)
      return {
        animationName: style.animationName,
        animationDuration: style.animationDuration
      }
    })
    expect(reducedDialog).toEqual({ animationName: 'fade-in', animationDuration: '0.15s' })
    await page.keyboard.press('Escape')
    await expect(page.locator('.md-dialog-scrim.is-closing')).toHaveCount(1)
    const reducedClose = await page.locator('.md-dialog').evaluate((element) => {
      const style = getComputedStyle(element)
      return { animationName: style.animationName, animationDuration: style.animationDuration }
    })
    expect(reducedClose).toEqual({ animationName: 'fade-out', animationDuration: '0.15s' })
    await expect(page.locator('.md-dialog-scrim')).toHaveCount(0)

    await page.locator('.rail__item').first().click()
    await expect(page.locator('.supporting-drawer')).toBeVisible()
    const reducedDrawer = await page.locator('.supporting-drawer').evaluate((element) => {
      const style = getComputedStyle(element)
      return { animationName: style.animationName, animationDuration: style.animationDuration }
    })
    expect(reducedDrawer).toEqual({ animationName: 'fade-in', animationDuration: '0.15s' })
    await page.keyboard.press('Escape')
    await expect(page.locator('.supporting-drawer')).toHaveCount(0)

    await page.getByRole('button', { name: 'Tablet', exact: true }).click()
    const indicatorAnimations = await page
      .locator('.preview-pane .segmented__indicator')
      .evaluate((element) => element.getAnimations().length)
    expect(indicatorAnimations).toBe(0)
  } finally {
    await close(session)
  }
})

test('keeps frame pacing while CodeMirror types during spring motion', async () => {
  const session = await launch()
  const { page } = session
  try {
    await createProject(session, 'Blank page', 'e2e-motion-perf')
    const editor = page.locator('.cm-content')
    await editor.click()
    await page.keyboard.press('Control+End')
    await page.keyboard.type('warmup ', { delay: 8 })
    await page.waitForTimeout(400)

    await startMotionPerf(page)
    await page.evaluate(() => {
      let index = 0
      const view = window as unknown as { __webyouMorphTimer?: number }
      view.__webyouMorphTimer = window.setInterval(() => {
        const buttons = Array.from(
          document.querySelectorAll<HTMLButtonElement>('.preview-pane .segmented__button')
        )
        buttons[index % buttons.length]?.click()
        index += 1
      }, 140)
    })
    await page.keyboard.type('MOTION-PERF '.repeat(10), { delay: 12 })
    await page.evaluate(() => {
      const view = window as unknown as { __webyouMorphTimer?: number }
      if (view.__webyouMorphTimer) window.clearInterval(view.__webyouMorphTimer)
    })

    await page.evaluate(() =>
      document.querySelector<HTMLElement>('.rail__footer .rail__item')?.click()
    )
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.waitForTimeout(80)
    await page.keyboard.press('Escape')
    await expect(page.locator('.md-dialog-scrim.is-closing')).toHaveCount(1)
    await editor.focus()
    await page.keyboard.type('during-dialog-close ', { delay: 14 })
    await expect(page.locator('.md-dialog-scrim')).toHaveCount(0)

    await editor.click({ button: 'right' })
    await expect(page.getByRole('menu', { name: 'Text actions' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.locator('.md-menu.is-closing')).toHaveCount(1)
    await editor.focus()
    await page.keyboard.type('during-menu-close ', { delay: 14 })
    await expect(page.locator('.md-menu')).toHaveCount(0)

    await setWindowSize(session, 900, 700)
    await expect(page.locator('.workspace')).toHaveAttribute('data-window-class', 'compact')
    await page.locator('.rail__item').first().click()
    await expect(page.locator('.supporting-drawer')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.locator('.supporting-drawer.is-closing')).toHaveCount(1)
    await editor.focus()
    await page.keyboard.type('during-drawer-close ', { delay: 14 })
    await expect(page.locator('.supporting-drawer')).toHaveCount(0)

    const summary = await stopMotionPerf(page)
    console.log('motion perf', JSON.stringify(summary))
    expect(summary.samples).toBeGreaterThan(30)
    expect(summary.averageMs).toBeLessThan(28)
    expect(summary.p95Ms).toBeLessThan(50)
    expect(summary.maxMs).toBeLessThan(120)
    expect(summary.longestTaskMs).toBeLessThan(150)
  } finally {
    await close(session)
  }
})

test('navigates open tabs with the keyboard', async () => {
  const session = await launch()
  const { page, projectsDir } = session
  const root = path.join(projectsDir, 'e2e-tab-keys')
  try {
    await createProject(session, 'Blank page', 'e2e-tab-keys')
    await fs.writeFile(path.join(root, 'page-2.html'), '<p>two</p>', 'utf8')
    await fs.writeFile(path.join(root, 'page-3.html'), '<p>three</p>', 'utf8')
    await page.getByRole('button', { name: 'Refresh' }).click()
    await page.locator('.tree-row__name', { hasText: 'page-2.html' }).click()
    await page.locator('.tree-row__name', { hasText: 'page-3.html' }).click()

    const tabs = page.getByRole('tab')
    await expect(tabs).toHaveCount(3)
    const indexTab = page.getByRole('tab', { name: /index\.html/ })
    const page2 = page.getByRole('tab', { name: /page-2\.html/ })
    const page3 = page.getByRole('tab', { name: /page-3\.html/ })
    await expect(page3).toHaveAttribute('tabindex', '0')
    await expect(indexTab).toHaveAttribute('tabindex', '-1')
    // Tab tooltips use the same portaled Material tooltip as the rest of the
    // interface instead of a native title bubble.
    await expect(indexTab).not.toHaveAttribute('title')
    await expectPortalTooltip(page, indexTab, 'index.html')

    await page3.focus()
    await page.keyboard.press('Home')
    await expect(indexTab).toBeFocused()
    await expect(indexTab).toHaveAttribute('aria-selected', 'true')

    await page.keyboard.press('ArrowRight')
    await expect(page2).toBeFocused()
    await expect(page2).toHaveAttribute('aria-selected', 'true')

    await page.keyboard.press('End')
    await expect(page3).toBeFocused()
    await expect(page3).toHaveAttribute('aria-selected', 'true')

    await page.keyboard.press('ArrowRight')
    await expect(indexTab).toBeFocused()
    await expect(indexTab).toHaveAttribute('aria-selected', 'true')
  } finally {
    await close(session)
  }
})

test('opens a context menu on file tabs', async () => {
  const session = await launch()
  const { page, projectsDir } = session
  const root = path.join(projectsDir, 'e2e-tab-menu')
  try {
    await createProject(session, 'Blank page', 'e2e-tab-menu')
    await fs.writeFile(path.join(root, 'page-2.html'), '<p>two</p>', 'utf8')
    await page.getByRole('button', { name: 'Refresh' }).click()
    await page.locator('.tree-row__name', { hasText: 'page-2.html' }).click()

    const page2 = page.getByRole('tab', { name: /page-2\.html/ })
    await page2.click({ button: 'right' })
    const menu = page.getByRole('menu', { name: 'Tab actions' })
    await expect(menu).toBeVisible()
    await expect(menu.getByRole('menuitem')).toHaveCount(4)
    await menu.getByRole('menuitem', { name: 'Close other tabs' }).click()
    await expect(page.getByRole('tab')).toHaveCount(1)
    await expect(page2).toHaveAttribute('aria-selected', 'true')

    await page2.focus()
    await page.keyboard.press('Shift+F10')
    await expect(menu).toBeVisible()
    await menu.getByRole('menuitem', { name: 'Close all tabs' }).click()
    await expect(page.getByRole('tab')).toHaveCount(0)
    await expect(page.getByText('No file open')).toBeVisible()
  } finally {
    await close(session)
  }
})

test('expands the preview to almost the full width', async () => {
  const session = await launch()
  try {
    const { page } = session
    await createProject(session, 'Blank page', 'e2e-split')
    await expect(page.locator('.workspace__preview-column')).toBeVisible()

    const panes = await page.locator('.workspace__panes').boundingBox()
    const splitter = await page.locator('.splitter').boundingBox()
    if (!panes || !splitter) throw new Error('split layout is not rendered')
    const y = splitter.y + splitter.height / 2

    await page.mouse.move(splitter.x + splitter.width / 2, y)
    await page.mouse.down()
    await page.mouse.move(panes.x + 2, y, { steps: 20 })
    await page.mouse.up()

    const dragged = await page.evaluate(() => {
      const rect = (selector: string): number =>
        document.querySelector(selector)?.getBoundingClientRect().width ?? -1
      return {
        panes: rect('.workspace__panes'),
        preview: rect('.workspace__preview-column'),
        editor: rect('.workspace__editor-column')
      }
    })
    expect(dragged.preview / dragged.panes).toBeGreaterThan(0.9)
    expect(dragged.editor).toBeLessThan(2)

    const collapsed = await page.locator('.splitter').boundingBox()
    if (!collapsed) throw new Error('splitter is missing')
    await page.mouse.dblclick(collapsed.x + collapsed.width / 2, y)

    await expect
      .poll(async () => {
        const preview = await page.locator('.workspace__preview-column').boundingBox()
        const container = await page.locator('.workspace__panes').boundingBox()
        if (!preview || !container) return 0
        return preview.width / container.width
      })
      .toBeLessThan(0.7)

    // A drag into the 100–319 px editor range snaps to zero instead of clipping
    // the tab strip at an unreadable width (P2-6).
    const restored = await page.locator('.splitter').boundingBox()
    if (!restored) throw new Error('splitter is missing after restore')
    await page.mouse.move(restored.x + restored.width / 2, y)
    await page.mouse.down()
    await page.mouse.move(panes.x + 200, y, { steps: 10 })
    await page.mouse.up()
    await expect
      .poll(() => page.evaluate(() => document.querySelector('.workspace__editor-column')?.getBoundingClientRect().width ?? -1))
      .toBeLessThan(2)
  } finally {
    await close(session)
  }
})

test('resizes and remembers the files pane width', async () => {
  const session = await launch()
  try {
    const { page } = session
    await createProject(session, 'Blank page', 'e2e-tree-resize')
    const tree = page.locator('.workspace__split > .tree-pane')
    const splitter = page.locator('.tree-splitter')
    const treeWidth = (): Promise<number> =>
      tree.evaluate((element) => element.getBoundingClientRect().width)
    await expect.poll(treeWidth).toBeCloseTo(288, 0)

    const treeBox = await tree.boundingBox()
    const handle = await splitter.boundingBox()
    if (!treeBox || !handle) throw new Error('files pane splitter is not rendered')
    const y = handle.y + handle.height / 2
    await page.mouse.move(handle.x + handle.width / 2, y)
    await page.mouse.down()
    await page.mouse.move(treeBox.x + 420, y, { steps: 12 })
    await page.mouse.up()
    await expect.poll(treeWidth).toBeCloseTo(420, 0)

    await splitter.focus()
    await page.keyboard.press('ArrowLeft')
    await expect.poll(treeWidth).toBeCloseTo(404, 0)
    await page.keyboard.press('Shift+ArrowRight')
    await expect.poll(treeWidth).toBeCloseTo(468, 0)
    await page.keyboard.press('Home')
    await expect.poll(treeWidth).toBeCloseTo(288, 0)

    await page.keyboard.press('End')
    await expect.poll(treeWidth).toBeGreaterThan(480)
    const expanded = await splitter.boundingBox()
    if (!expanded) throw new Error('files pane splitter is missing')
    await page.mouse.dblclick(expanded.x + expanded.width / 2, y)
    await expect.poll(treeWidth).toBeCloseTo(288, 0)

    // Drag once more so the stored width differs from the default, then verify
    // it survives a reload and reopening the project.
    const current = (await splitter.boundingBox()) ?? handle
    await page.mouse.move(current.x + current.width / 2, y)
    await page.mouse.down()
    await page.mouse.move(treeBox.x + 390, y, { steps: 10 })
    await page.mouse.up()
    await expect.poll(treeWidth).toBeCloseTo(390, 0)

    await page.reload()
    await page.waitForSelector('.start-screen')
    await page.locator('.recent-row__main', { hasText: 'e2e-tree-resize' }).click()
    await expect(page.locator('.workspace__split > .tree-pane')).toBeVisible()
    await expect.poll(treeWidth).toBeCloseTo(390, 0)
  } finally {
    await close(session)
  }
})

test('clears the resize shield when the window loses focus', async () => {
  const session = await launch()
  try {
    const { page } = session
    await createProject(session, 'Blank page', 'e2e-resize-blur')
    const splitter = await page.locator('.tree-splitter').boundingBox()
    if (!splitter) throw new Error('files pane splitter is not rendered')
    const y = splitter.y + splitter.height / 2
    await page.mouse.move(splitter.x + splitter.width / 2, y)
    await page.mouse.down()
    await page.mouse.move(splitter.x + 40, y)
    await expect(page.locator('.resize-shield')).toHaveCount(1)

    await page.evaluate(() => window.dispatchEvent(new Event('blur')))
    await expect(page.locator('.resize-shield')).toHaveCount(0)
    await expect(page.locator('body')).not.toHaveClass(/is-resizing/)
    await page.mouse.up()

    await page
      .locator('.app-bar')
      .getByRole('button', { name: 'Settings', exact: true })
      .click()
    await expect(page.getByRole('dialog')).toBeVisible()
  } finally {
    await close(session)
  }
})

test('keeps the real device widths in the preview', async () => {
  const session = await launch()
  try {
    const { page } = session
    await createProject(session, 'Blank page', 'e2e-widths')
    const webview = page.locator('webview.preview-frame')
    const width = (): Promise<number> =>
      webview.evaluate((element) => (element as HTMLElement).offsetWidth)

    await page.getByRole('button', { name: 'Phone', exact: true }).click()
    await expect.poll(width).toBe(375)

    await page.getByRole('button', { name: 'Tablet', exact: true }).click()
    await expect.poll(width).toBe(768)
  } finally {
    await close(session)
  }
})

test('switches the interface language and theme', async () => {
  const session = await launch()
  try {
    const { page } = session
    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    const languageGroup = dialog.locator('.segmented--text')
    const assertIndicatorAligned = async (): Promise<void> => {
      await expect
        .poll(() =>
          languageGroup.evaluate((group) => {
            const selected = group.querySelector<HTMLElement>('[data-selected="true"]')
            const indicator = group.querySelector<HTMLElement>('.segmented__indicator')
            if (!selected || !indicator) return 999
            const selectedRect = selected.getBoundingClientRect()
            const indicatorRect = indicator.getBoundingClientRect()
            return Math.max(
              Math.abs(selectedRect.x - indicatorRect.x),
              Math.abs(selectedRect.width - indicatorRect.width)
            )
          })
        )
        .toBeLessThan(0.5)
    }

    await page.waitForTimeout(450)
    await assertIndicatorAligned()

    await dialog.getByRole('button', { name: 'Русский' }).click()
    await expect(dialog.getByRole('heading', { name: 'Настройки' })).toBeVisible()
    await assertIndicatorAligned()

    await dialog.getByRole('radio', { name: /Тёмная/ }).click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')

    await page.keyboard.press('Escape')
    await expect(page.locator('.start-screen')).toContainText('Ваш первый сайт начинается здесь.')

    await page.reload()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    await expect(page.locator('.start-screen')).toContainText('Ваш первый сайт начинается здесь.')
  } finally {
    await close(session)
  }
})

test('toggles optional panel borders', async () => {
  const session = await launch()
  try {
    const { page } = session
    const html = page.locator('html')
    const bar = page.locator('.start-screen__bar')
    const borderWidth = (): Promise<string> =>
      bar.evaluate((element) => getComputedStyle(element).borderBottomWidth)
    await expect(html).toHaveAttribute('data-borders', 'off')
    await expect.poll(borderWidth).toBe('0px')

    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    await dialog.locator('.setting-row', { hasText: 'Panel borders' }).locator('.md-switch').click()
    await expect(html).toHaveAttribute('data-borders', 'on')
    await expect.poll(borderWidth).toBe('1px')
    await page.keyboard.press('Escape')
    await expect(dialog).not.toBeVisible()

    await page.reload()
    await page.waitForSelector('.start-screen')
    await expect(html).toHaveAttribute('data-borders', 'on')
    await expect.poll(borderWidth).toBe('1px')
  } finally {
    await close(session)
  }
})

test('enables high contrast and locks borders on', async () => {
  const session = await launch()
  try {
    const { page } = session
    const html = page.locator('html')
    const bar = page.locator('.start-screen__bar')
    const primary = (): Promise<string> =>
      page.evaluate(() =>
        getComputedStyle(document.documentElement).getPropertyValue('--md-sys-color-primary').trim()
      )
    const normalPrimary = await primary()
    await expect(html).toHaveAttribute('data-contrast', 'off')
    await expect(html).toHaveAttribute('data-borders', 'off')

    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    let dialog = page.getByRole('dialog')
    let contrastSwitch = dialog.getByRole('switch', { name: 'High contrast' })
    let bordersSwitch = dialog.getByRole('switch', { name: 'Panel borders' })
    const contrastRow = dialog.locator('.setting-row', {
      has: page.locator('.md-title-small', { hasText: /^High contrast$/ })
    })
    await expect(contrastSwitch).not.toBeChecked()
    await expect(bordersSwitch).not.toBeChecked()
    await expect(bordersSwitch).toBeEnabled()

    await contrastRow.locator('.md-switch').click()
    await expect(html).toHaveAttribute('data-contrast', 'on')
    await expect(html).toHaveAttribute('data-borders', 'on')
    await expect(contrastSwitch).toBeChecked()
    await expect(bordersSwitch).toBeChecked()
    await expect(bordersSwitch).toBeDisabled()
    const contrastTrack = contrastSwitch.locator('..').locator('.md-switch__track')
    const bordersTrack = bordersSwitch.locator('..').locator('.md-switch__track')
    const trackAlpha = (locator: typeof contrastTrack): Promise<number> =>
      locator.evaluate((element) => {
        const canvas = document.createElement('canvas')
        canvas.width = 1
        canvas.height = 1
        const context = canvas.getContext('2d')
        if (!context) return -1
        context.fillStyle = getComputedStyle(element).backgroundColor
        context.fillRect(0, 0, 1, 1)
        return context.getImageData(0, 0, 1, 1).data[3] / 255
      })
    // Disabled switches must stay on the Material disabled container token
    // (12%) instead of inheriting high-contrast outline/primary fills.
    await expect.poll(() => trackAlpha(contrastTrack)).toBeGreaterThan(0.9)
    await expect.poll(() => trackAlpha(bordersTrack)).toBeLessThan(0.2)
    const [enabledTrackBg, disabledTrackBg] = await Promise.all([
      contrastTrack.evaluate((element) => getComputedStyle(element).backgroundColor),
      bordersTrack.evaluate((element) => getComputedStyle(element).backgroundColor)
    ])
    expect(disabledTrackBg).not.toBe(enabledTrackBg)
    await expect(bordersTrack).toHaveCSS('border-style', 'solid')
    await expect
      .poll(() => bar.evaluate((element) => getComputedStyle(element).borderBottomWidth))
      .toBe('2px')
    await expect.poll(primary).not.toBe(normalPrimary)
    await page.keyboard.press('Escape')
    await expect(dialog).not.toBeVisible()

    await page.reload()
    await page.waitForSelector('.start-screen')
    await expect(html).toHaveAttribute('data-contrast', 'on')
    await expect(html).toHaveAttribute('data-borders', 'on')
    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    dialog = page.getByRole('dialog')
    contrastSwitch = dialog.getByRole('switch', { name: 'High contrast' })
    bordersSwitch = dialog.getByRole('switch', { name: 'Panel borders' })
    await expect(contrastSwitch).toBeChecked()
    await expect(bordersSwitch).toBeChecked()
    await expect(bordersSwitch).toBeDisabled()

    await dialog
      .locator('.setting-row', {
        has: page.locator('.md-title-small', { hasText: /^High contrast$/ })
      })
      .locator('.md-switch')
      .click()
    await expect(html).toHaveAttribute('data-contrast', 'off')
    await expect(html).toHaveAttribute('data-borders', 'off')
    await expect(bordersSwitch).toBeEnabled()
    await expect(bordersSwitch).not.toBeChecked()
  } finally {
    await close(session)
  }
})

test('follows the system high-contrast preference by default', async () => {
  const session = await launch()
  try {
    const { page } = session
    const html = page.locator('html')
    await page.emulateMedia({ contrast: 'more' })
    await expect(html).toHaveAttribute('data-contrast', 'on')
    await expect(html).toHaveAttribute('data-borders', 'on')

    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    const dialog = page.getByRole('dialog')
    const contrastSwitch = dialog.getByRole('switch', { name: 'High contrast' })
    const bordersSwitch = dialog.getByRole('switch', { name: 'Panel borders' })
    await expect(contrastSwitch).toBeChecked()
    await expect(bordersSwitch).toBeChecked()
    await expect(bordersSwitch).toBeDisabled()

    await page.emulateMedia({ contrast: 'no-preference' })
    await expect(html).toHaveAttribute('data-contrast', 'off')
    await expect(html).toHaveAttribute('data-borders', 'off')
    await expect(contrastSwitch).not.toBeChecked()
    await expect(bordersSwitch).not.toBeChecked()
    await expect(bordersSwitch).toBeEnabled()
  } finally {
    await close(session)
  }
})

test('navigates theme options with arrow keys and shows a check mark', async () => {
  const session = await launch()
  try {
    const { page } = session
    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    const system = dialog.getByRole('radio', { name: /^System$/ })
    const light = dialog.getByRole('radio', { name: /^Light$/ })
    const dark = dialog.getByRole('radio', { name: /^Dark$/ })

    await expect(light).toHaveAttribute('aria-checked', 'true')
    await expect(light).toHaveAttribute('tabindex', '0')
    await expect(system).toHaveAttribute('tabindex', '-1')
    await expect(dark).toHaveAttribute('tabindex', '-1')
    await expect(light.locator('.theme-option__check')).toHaveCSS('opacity', '1')
    await expect(dark.locator('.theme-option__check')).toHaveCSS('opacity', '0')

    await light.focus()
    await page.keyboard.press('ArrowRight')
    await expect(dark).toBeFocused()
    await expect(dark).toHaveAttribute('aria-checked', 'true')
    await expect(dark).toHaveAttribute('tabindex', '0')
    await expect(light).toHaveAttribute('tabindex', '-1')
    await expect(dark.locator('.theme-option__check')).toHaveCSS('opacity', '1')

    await page.keyboard.press('Home')
    await expect(system).toBeFocused()
    await expect(system).toHaveAttribute('aria-checked', 'true')
    await page.keyboard.press('ArrowLeft')
    await expect(dark).toBeFocused()
    await expect(dark).toHaveAttribute('aria-checked', 'true')
    await page.keyboard.press('End')
    await expect(dark).toBeFocused()
    await page.keyboard.press('ArrowDown')
    await expect(system).toBeFocused()
    await expect(system).toHaveAttribute('aria-checked', 'true')
  } finally {
    await close(session)
  }
})

test('keeps keyboard focus inside the settings dialog', async () => {
  const session = await launch()
  try {
    const { page } = session
    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    await expect(dialog).toBeFocused()
    await page.keyboard.press('Shift+Tab')
    await expect(dialog.getByRole('button', { name: 'Close' }).last()).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(dialog.getByRole('button', { name: 'Close' }).first()).toBeFocused()
  } finally {
    await close(session)
  }
})

test('keeps settings usable at 200% zoom', async () => {
  const session = await launch()
  try {
    const { app, page } = session
    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0]?.webContents.setZoomFactor(2)
    })
    await expect.poll(() => page.evaluate(() => window.innerWidth)).toBeLessThan(1000)
    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    const metrics = await dialog.locator('.md-dialog__body').evaluate((element) => ({
      scrollWidth: element.scrollWidth,
      clientWidth: element.clientWidth
    }))
    expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth + 1)
    await expect(dialog.getByRole('switch', { name: 'Panel borders' })).toBeVisible()
  } finally {
    await close(session)
  }
})

test('matches the application scale to the system display scale', async () => {
  const session = await launch({ args: ['--force-device-scale-factor=1.25'] })
  const { app, page } = session
  try {
    const nativeMetrics = (): Promise<{ scaleFactor: number; zoomFactor: number }> =>
      app.evaluate(({ BrowserWindow, screen }) => ({
        scaleFactor: screen.getPrimaryDisplay().scaleFactor,
        zoomFactor: BrowserWindow.getAllWindows()[0]?.webContents.getZoomFactor() ?? 0
      }))
    const zoomFactor = async (): Promise<number> => (await nativeMetrics()).zoomFactor
    const settings = (): Promise<{ appScale: number }> =>
      page.evaluate(() =>
        (window as unknown as {
          webyou: { settings: { get: () => Promise<{ appScale: number }> } }
        }).webyou.settings.get()
      )

    const initial = await nativeMetrics()
    expect(initial.scaleFactor).toBeCloseTo(1.25, 2)
    expect(initial.zoomFactor).toBeCloseTo(1, 2)
    await expect.poll(settings).toMatchObject({ appScale: 125 })
    await expect
      .poll(() => page.evaluate(() => window.devicePixelRatio))
      .toBeCloseTo(1.25, 2)

    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    const scaleSlider = dialog.getByRole('slider', { name: 'Application scale' })
    await expect(scaleSlider).toHaveValue('125')

    await scaleSlider.evaluate((element) => {
      const input = element as HTMLInputElement
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
      setter?.call(input, '100')
      input.dispatchEvent(new Event('input', { bubbles: true }))
      input.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await expect(scaleSlider).toHaveValue('100')
    await expect.poll(zoomFactor).toBeCloseTo(0.8, 2)
    await expect.poll(settings).toMatchObject({ appScale: 100 })
    await expect
      .poll(() => page.evaluate(() => window.devicePixelRatio))
      .toBeCloseTo(1, 2)

    await page.reload()
    await page.waitForSelector('.start-screen')
    await expect.poll(zoomFactor).toBeCloseTo(0.8, 2)
    await expect.poll(settings).toMatchObject({ appScale: 100 })
  } finally {
    await close(session)
  }
})

test('changes and remembers the application scale', async () => {
  const session = await launch({ args: ['--force-device-scale-factor=1'] })
  const { app, page } = session
  try {
    const zoomFactor = (): Promise<number> =>
      app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0]?.webContents.getZoomFactor() ?? 0
      )
    const settings = (): Promise<{ appScale: number }> =>
      page.evaluate(() =>
        (window as unknown as {
          webyou: { settings: { get: () => Promise<{ appScale: number }> } }
        }).webyou.settings.get()
      )

    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    const scaleSlider = dialog.getByRole('slider', { name: 'Application scale' })
    await expect(scaleSlider).toHaveValue('100')
    await expect.poll(zoomFactor).toBeCloseTo(1, 2)

    await dialog.getByRole('button', { name: 'Increase app scale' }).click()
    await expect(scaleSlider).toHaveValue('105')
    await expect.poll(zoomFactor).toBeCloseTo(1.05, 2)
    await expect.poll(settings).toMatchObject({ appScale: 105 })

    await dialog.getByRole('button', { name: 'Decrease app scale' }).click()
    await expect(scaleSlider).toHaveValue('100')
    await expect.poll(zoomFactor).toBeCloseTo(1, 2)
    await expect.poll(settings).toMatchObject({ appScale: 100 })

    const innerBefore = await page.evaluate(() => window.innerWidth)
    await scaleSlider.evaluate((element) => {
      const input = element as HTMLInputElement
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
      setter?.call(input, '125')
      input.dispatchEvent(new Event('input', { bubbles: true }))
      input.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await expect(scaleSlider).toHaveValue('125')
    await expect.poll(zoomFactor).toBeCloseTo(1.25, 2)
    await expect.poll(settings).toMatchObject({ appScale: 125 })
    await expect.poll(() => page.evaluate(() => window.innerWidth)).toBeLessThan(innerBefore)

    // A hover tooltip must not swallow Escape: the same press closes both the
    // tooltip and the dialog instead of requiring a second Escape.
    await page.mouse.move(4, 4)
    await dialog.getByRole('button', { name: 'Decrease app scale' }).hover()
    await expect(page.getByRole('tooltip')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(dialog).not.toBeVisible()
    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0]?.webContents.setZoomFactor(1)
    })
    await page.reload()
    await page.waitForSelector('.start-screen')
    await expect.poll(zoomFactor).toBeCloseTo(1.25, 2)
    await expect.poll(settings).toMatchObject({ appScale: 125 })
  } finally {
    await close(session)
  }
})

test('applies and remembers a custom accent color', async () => {
  const session = await launch()
  const { page } = session
  try {
    const primary = (): Promise<string> =>
      page.evaluate(() =>
        getComputedStyle(document.documentElement).getPropertyValue('--md-sys-color-primary').trim()
      )
    const initial = await primary()

    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    await expect(dialog.locator('.color-picker')).toHaveCount(0)

    await dialog.locator('.setting-row', { hasText: 'System palette' }).locator('.md-switch').click()
    const picker = dialog.locator('.color-picker')
    await expect(picker).toBeVisible()
    const beforePurple = await primary()

    await dialog.getByRole('button', { name: 'Purple', exact: true }).click()
    await expect
      .poll(() =>
        page.evaluate(() =>
          (window as unknown as { webyou: { settings: { get: () => Promise<{ dynamicColors: boolean; accentColor: string }> } } }).webyou.settings.get()
        )
      )
      .toMatchObject({ dynamicColors: false, accentColor: '#6750a4' })
    await expect.poll(primary).not.toBe(beforePurple)
    const purple = await primary()

    const preview = (): Promise<string> =>
      page.evaluate(() =>
        getComputedStyle(document.documentElement)
          .getPropertyValue('--webyou-theme-preview-light-primary-container')
          .trim()
      )
    const purplePreview = await preview()

    await page.keyboard.press('Escape')
    await expect(dialog).not.toBeVisible()
    await page.reload()
    await page.waitForSelector('.start-screen')
    await expect.poll(primary).toBe(purple)
    await expect.poll(preview).toBe(purplePreview)

    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    const reopened = page.getByRole('dialog')
    await expect(reopened.locator('.color-picker')).toBeVisible()
    await reopened.getByRole('button', { name: 'Custom color', exact: true }).click()
    await expect(page.getByRole('dialog', { name: 'Custom color' })).toBeVisible()
    const colorPicker = page.getByRole('dialog', { name: 'Custom color' })
    await expect(colorPicker.getByRole('slider', { name: 'Hue' })).toBeVisible()
    await expect(colorPicker.getByRole('slider', { name: 'Red' })).toBeVisible()
    await expect(colorPicker.getByRole('slider', { name: 'Green' })).toBeVisible()
    await expect(colorPicker.getByRole('slider', { name: 'Blue' })).toBeVisible()

    await colorPicker.getByLabel('HEX').fill('#123456')
    await colorPicker.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible()
    await expect.poll(primary).toBe(purple)

    await reopened.getByRole('button', { name: 'Custom color', exact: true }).click()
    const reopenedPicker = page.getByRole('dialog', { name: 'Custom color' })
    await reopenedPicker.getByLabel('HEX').fill('#0f766e')
    await expect(reopenedPicker.getByRole('slider', { name: 'Red' })).toHaveValue('15')
    await expect(reopenedPicker.getByRole('slider', { name: 'Green' })).toHaveValue('118')
    await expect(reopenedPicker.getByRole('slider', { name: 'Blue' })).toHaveValue('110')
    await reopenedPicker.getByRole('button', { name: 'Apply', exact: true }).click()
    await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible()
    await expect.poll(primary).not.toBe(purple)
    await expect
      .poll(() =>
        page.evaluate(() =>
          (window as unknown as { webyou: { settings: { get: () => Promise<{ accentColor: string }> } } }).webyou.settings.get()
        )
      )
      .toMatchObject({ accentColor: '#0f766e' })
  } finally {
    await close(session)
  }
})

test('paints the boot screen with the saved dynamic palette', async () => {
  const session = await launch()
  const { page } = session
  try {
    await page.evaluate(async () => {
      const api = (window as unknown as {
        webyou: { settings: { set: (patch: object) => Promise<unknown> } }
      }).webyou
      await api.settings.set({
        theme: 'dark',
        dynamicColors: false,
        accentColor: '#0f766e'
      })
    })

    await page.addInitScript(() => {
      const capture = (): void => {
        const boot = document.querySelector('.boot-screen')
        const brand = document.querySelector('.boot-screen .brand__mark')
        if (!boot || !brand) return
        const root = getComputedStyle(document.documentElement)
        ;(window as unknown as { __bootSnapshot?: unknown }).__bootSnapshot = {
          theme: document.documentElement.dataset.theme,
          primary: root.getPropertyValue('--md-sys-color-primary').trim(),
          surface: root.getPropertyValue('--md-sys-color-surface').trim(),
          background: getComputedStyle(boot).backgroundColor,
          brand: getComputedStyle(brand).backgroundColor
        }
      }
      new MutationObserver(capture).observe(document, { childList: true, subtree: true })
      document.addEventListener('DOMContentLoaded', capture)
    })

    await page.reload()
    await page.waitForSelector('.start-screen')

    const snapshot = await page.evaluate(
      () =>
        (
          window as unknown as {
            __bootSnapshot?: {
              theme?: string
              primary: string
              surface: string
              background: string
              brand: string
            }
          }
        ).__bootSnapshot
    )
    const final = await page.evaluate(() => {
      const root = getComputedStyle(document.documentElement)
      const brand = document.querySelector('.brand__mark')
      return {
        theme: document.documentElement.dataset.theme,
        primary: root.getPropertyValue('--md-sys-color-primary').trim(),
        surface: root.getPropertyValue('--md-sys-color-surface').trim(),
        background: getComputedStyle(document.body).backgroundColor,
        brand: brand ? getComputedStyle(brand).backgroundColor : ''
      }
    })

    expect(snapshot).toBeTruthy()
    expect(snapshot!.theme).toBe('dark')
    expect(snapshot!.theme).toBe(final.theme)
    expect(snapshot!.primary).toBe(final.primary)
    expect(snapshot!.surface).toBe(final.surface)
    expect(snapshot!.background).toBe(final.background)
    expect(snapshot!.brand).toBe(final.brand)
    expect(snapshot!.primary).not.toBe('#30628c')
    expect(snapshot!.background).not.toBe('rgb(247, 249, 255)')
  } finally {
    await close(session)
  }
})

test('clears stale keyboard focus rings on pointer clicks', async () => {
  const session = await launch()
  const { page } = session
  try {
    await page.keyboard.press('Tab')
    await page.keyboard.press('Tab')
    const settingsButton = page.getByRole('button', { name: 'Settings', exact: true })
    await expect
      .poll(() =>
        page.evaluate(() => ({
          label: document.activeElement?.getAttribute('aria-label'),
          focusVisible: document.activeElement?.matches(':focus-visible') ?? false
        }))
      )
      .toEqual({ label: 'Settings', focusVisible: true })

    const dialog = page.getByRole('dialog')
    const dialogFocus = (): Promise<{
      active: boolean
      focusVisible: boolean
      outline: string
    }> =>
      page.evaluate(() => {
        const dialog = document.querySelector<HTMLElement>('.md-dialog')
        return {
          active: document.activeElement === dialog,
          focusVisible: dialog?.matches(':focus-visible') ?? false,
          outline: dialog ? getComputedStyle(dialog).outlineStyle : ''
        }
      })

    await settingsButton.click()
    await expect(dialog).toBeVisible()
    await expect
      .poll(dialogFocus)
      .toEqual({ active: true, focusVisible: false, outline: 'none' })

    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect
      .poll(() => page.evaluate(() => document.activeElement?.matches(':focus-visible') ?? false))
      .toBe(true)

    await settingsButton.click()
    await expect(dialog).toBeVisible()
    await expect
      .poll(dialogFocus)
      .toEqual({ active: true, focusVisible: false, outline: 'none' })

    const slider = dialog.getByRole('slider', { name: 'Auto-save delay' })
    await slider.click()
    await page.keyboard.press('ArrowRight')
    await expect.poll(() => slider.evaluate((element) => element.matches(':focus-visible'))).toBe(
      true
    )
    await slider.click()
    await expect.poll(() => slider.evaluate((element) => element.matches(':focus-visible'))).toBe(
      false
    )
    await expect
      .poll(() =>
        slider.evaluate((element) => {
          const ring = element.parentElement?.querySelector('.md-slider__focus-ring')
          return ring ? Number(getComputedStyle(ring).opacity) : -1
        })
      )
      .toBe(0)
  } finally {
    await close(session)
  }
})

test('runs a PHP template and reports syntax errors', async () => {
  const session = await launch()
  try {
    const { page } = session
    await createProject(session, 'PHP contact form', 'e2e-php')
    await expect(page.getByRole('tab', { name: /index\.php/ })).toBeVisible()
    await expect(page.locator('.server-status')).toContainText('Preview running')
    await expect.poll(() => previewText(page)).toContain('Write to me')
    await expect.poll(() => previewText(page)).not.toContain('<?php')

    await replaceEditorContent(
      page,
      ['<?php', 'echo "hello"', 'echo "world";', '?>', '<h1>Broken page</h1>'].join('\n')
    )

    const panel = page.locator('.problems-panel')
    await expect(panel.locator('.count-pill--error')).toContainText('1 error', { timeout: 25_000 })

    const toggle = panel.locator('.problems-panel__toggle')
    if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click()
    await expect(panel.locator('.problem-row').first()).toBeVisible()
    await panel.locator('.problem-row').first().click()
    await expect(page.locator('.cm-activeLine')).toBeVisible()
  } finally {
    await close(session)
  }
})

test('flushes unsaved edits when the window closes', async () => {
  const session = await launch()
  const { page, projectsDir } = session
  const file = path.join(projectsDir, 'e2e-close', 'index.html')
  try {
    await createProject(session, 'Blank page', 'e2e-close')
    await setAutoSaveDelay(page)
    await replaceEditorContent(
      page,
      '<!doctype html>\n<html><body><p>QUIT-MARKER</p></body></html>'
    )
    await expect(page.locator('.file-tab.is-dirty')).toBeVisible()

    // Closing through the main process runs the flush handshake; the renderer
    // must write the dirty tab before the window is destroyed.
    await session.app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0]?.close()
    })
    await session.app.waitForEvent('close', { timeout: 30_000 })

    const content = await fs.readFile(file, 'utf8')
    expect(content).toContain('QUIT-MARKER')
  } finally {
    await close(session)
  }
})

test('does not resurrect a deleted dirty file', async () => {
  const session = await launch()
  const { page, projectsDir } = session
  const file = path.join(projectsDir, 'e2e-delete', 'index.html')
  try {
    await createProject(session, 'Blank page', 'e2e-delete')
    await setAutoSaveDelay(page)
    await replaceEditorContent(page, '<p>DELETE-MARKER</p>')
    await expect(page.locator('.file-tab.is-dirty')).toBeVisible()

    const row = page.locator('.tree-row', { hasText: 'index.html' })
    await row.hover()
    await row.getByRole('button', { name: 'More actions', exact: true }).click()
    const menu = page.getByRole('menu')
    await expect(menu).toBeVisible()
    await menu.getByRole('menuitem', { name: 'Delete', exact: true }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    await dialog.getByRole('button', { name: 'Delete', exact: true }).click()
    await expect(dialog).not.toBeVisible()

    await expect(row).toHaveCount(0)
    // Give the old autosave timer time to fire; it must not recreate the file.
    await page.waitForTimeout(1600)
    expect(await fileExists(file)).toBe(false)
  } finally {
    await close(session)
  }
})

test('keeps edits when a dirty file is renamed', async () => {
  const session = await launch()
  const { page, projectsDir } = session
  const directory = path.join(projectsDir, 'e2e-rename')
  const original = path.join(directory, 'index.html')
  const renamed = path.join(directory, 'about.html')
  try {
    await createProject(session, 'Blank page', 'e2e-rename')
    await setAutoSaveDelay(page)
    await replaceEditorContent(page, '<p>RENAME-MARKER</p>')
    await expect(page.locator('.file-tab.is-dirty')).toBeVisible()

    await page.locator('.tree-row', { hasText: 'index.html' }).click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Rename', exact: true }).click()
    const dialog = page.getByRole('dialog')
    const input = dialog.locator('input.md-field__input')
    await expect(input).toHaveValue('index.html')
    await expect
      .poll(() =>
        input.evaluate((element) => {
          const field = element as HTMLInputElement
          return [field.selectionStart, field.selectionEnd]
        })
      )
      .toEqual([0, 5])

    await input.fill('about.html')
    await dialog.getByRole('button', { name: 'Save', exact: true }).click()

    await expect(page.getByRole('tab', { name: /about\.html/ })).toBeVisible()
    await expect(page.locator('.file-tab.is-dirty')).toHaveCount(0)
    expect(await fs.readFile(renamed, 'utf8')).toContain('RENAME-MARKER')
    expect(await fileExists(original)).toBe(false)

    // Case-only rename goes through a temporary name instead of ALREADY_EXISTS.
    await page.locator('.tree-row', { hasText: 'about.html' }).click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Rename', exact: true }).click()
    await page.getByRole('dialog').locator('input.md-field__input').fill('ABOUT.html')
    await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.locator('.tree-row', { hasText: 'ABOUT.html' })).toBeVisible()
    expect(await fs.readdir(directory)).toContain('ABOUT.html')
  } finally {
    await close(session)
  }
})

test('asks what to do when a dirty file changed on disk', async () => {
  const session = await launch()
  const { page, projectsDir } = session
  const file = path.join(projectsDir, 'e2e-conflict', 'index.html')
  try {
    await createProject(session, 'Blank page', 'e2e-conflict')
    await setAutoSaveDelay(page)
    await replaceEditorContent(page, '<p>LOCAL-MARKER</p>')
    await expect(page.locator('.file-tab.is-dirty')).toBeVisible()

    await fs.writeFile(file, '<p>EXTERNAL-MARKER</p>', 'utf8')

    const dialog = page.getByRole('dialog')
    await expect(dialog.getByRole('heading', { name: 'File changed on disk' })).toBeVisible({
      timeout: 20_000
    })
    await dialog.getByRole('button', { name: 'Reload from disk' }).click()

    await expect(page.locator('.cm-content')).toContainText('EXTERNAL-MARKER')
    await expect(page.locator('.file-tab.is-dirty')).toHaveCount(0)
  } finally {
    await close(session)
  }
})

test('blocks closing the project when a save fails', async () => {
  const session = await launch()
  const { page, projectsDir } = session
  const directory = path.join(projectsDir, 'e2e-close-blocked')
  const file = path.join(directory, 'index.html')
  try {
    await createProject(session, 'Blank page', 'e2e-close-blocked')
    await setAutoSaveDelay(page)
    await replaceEditorContent(page, '<p>CLOSE-MARKER</p>')
    await expect(page.locator('.file-tab.is-dirty')).toBeVisible()
    await setReadOnly(file, true)

    await page.getByRole('button', { name: 'Close project' }).click()
    const dialog = page.getByRole('dialog')
    await expect(
      dialog.getByRole('heading', { name: 'Some files could not be saved' })
    ).toBeVisible({ timeout: 20_000 })
    // P3-12: the failure names the file and explains why.
    await expect(dialog.locator('.save-failure-list')).toContainText('index.html')
    await expect(dialog.locator('.save-failure-list')).toContainText(/denied|in use/i)
    // P2-4: a failed write must not leave a temporary file behind.
    const leftovers = (await fs.readdir(directory)).filter((name) => name.endsWith('.tmp'))
    expect(leftovers).toEqual([])

    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(page.locator('.workspace')).toBeVisible()

    // Discarding is the only way out, and it has to be explicit.
    await page.getByRole('button', { name: 'Close project' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Discard and close' }).click()
    await expect(page.locator('.start-screen')).toBeVisible()
  } finally {
    await setReadOnly(file, false).catch(() => undefined)
    await close(session)
  }
})

test('keeps a dirty tab open when its save fails', async () => {
  const session = await launch()
  const { page, projectsDir } = session
  const file = path.join(projectsDir, 'e2e-tab-blocked', 'index.html')
  try {
    await createProject(session, 'Blank page', 'e2e-tab-blocked')
    await setAutoSaveDelay(page)
    await replaceEditorContent(page, '<p>TAB-MARKER</p>')
    await expect(page.locator('.file-tab.is-dirty')).toBeVisible()
    await setReadOnly(file, true)

    await page.getByRole('button', { name: 'Close index.html' }).click()
    const dialog = page.getByRole('dialog')
    await expect(
      dialog.getByRole('heading', { name: 'Some files could not be saved' })
    ).toBeVisible({ timeout: 20_000 })
    await expect(dialog.locator('.save-failure-list')).toContainText('index.html')

    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(page.getByRole('tab', { name: /index\.html/ })).toBeVisible()
    await expect(page.locator('.file-tab.is-dirty')).toBeVisible()

    await page.getByRole('button', { name: 'Close index.html' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Discard and close' }).click()
    await expect(page.getByRole('tab')).toHaveCount(0)
  } finally {
    await setReadOnly(file, false).catch(() => undefined)
    await close(session)
  }
})

test('does not undo over an external reload', async () => {
  const session = await launch()
  const { page, projectsDir } = session
  const file = path.join(projectsDir, 'e2e-undo', 'index.html')
  const external = '<!doctype html>\n<html><body><p>EXTERNAL-MARKER</p></body></html>'
  try {
    await createProject(session, 'Blank page', 'e2e-undo')
    await setAutoSaveDelay(page)
    await replaceEditorContent(
      page,
      '<!doctype html>\n<html><body><p>LOCAL-MARKER</p></body></html>'
    )
    await page.locator('.cm-content').click()
    await page.keyboard.press('Control+S')
    await expect(page.locator('.file-tab.is-dirty')).toHaveCount(0)

    // Let the save's own watcher event settle before the external edit arrives.
    await page.waitForTimeout(1800)
    await fs.writeFile(file, external, 'utf8')
    await expect(page.locator('.cm-content')).toContainText('EXTERNAL-MARKER', {
      timeout: 20_000
    })

    await page.locator('.cm-content').click()
    await page.keyboard.press('Control+Z')
    // A mistaken undo would autosave after 3000 ms and overwrite the file.
    await page.waitForTimeout(3500)
    expect(await fs.readFile(file, 'utf8')).toContain('EXTERNAL-MARKER')
    await expect(page.locator('.cm-content')).toContainText('EXTERNAL-MARKER')
    await expect(page.locator('.file-tab.is-dirty')).toHaveCount(0)
  } finally {
    await close(session)
  }
})

test('queues two external conflicts instead of replacing one', async () => {
  const session = await launch()
  const { page, projectsDir } = session
  const directory = path.join(projectsDir, 'e2e-conflict-queue')
  const first = path.join(directory, 'index.html')
  const second = path.join(directory, 'style.css')
  try {
    await createProject(session, 'Blank page', 'e2e-conflict-queue')
    await setAutoSaveDelay(page)
    await replaceEditorContent(page, '<p>LOCAL-A</p>')
    await expect(page.locator('.file-tab.is-dirty')).toBeVisible()

    await page.locator('.tree-row', { hasText: 'style.css' }).click()
    await expect(page.getByRole('tab', { name: /style\.css/ })).toBeVisible()
    await replaceEditorContent(page, 'body { color: rgb(1, 2, 3); }')
    await expect(page.locator('.file-tab.is-dirty')).toHaveCount(2)

    // Both external writes must land before the 3000 ms autosave timers fire.
    await fs.writeFile(first, '<p>EXTERNAL-A</p>', 'utf8')
    await fs.writeFile(second, 'body { color: rgb(9, 9, 9); }', 'utf8')

    const dialog = page.getByRole('dialog')
    await expect(dialog.getByRole('heading', { name: 'File changed on disk' })).toBeVisible({
      timeout: 20_000
    })
    await expect(dialog.locator('.dialog-queue-note')).toContainText('1 more file')

    await dialog.getByRole('button', { name: 'Reload from disk' }).click()
    // The second conflict stays queued instead of disappearing.
    await expect(dialog.getByRole('heading', { name: 'File changed on disk' })).toBeVisible()
    await expect(dialog.locator('.dialog-queue-note')).toHaveCount(0)
    await dialog.getByRole('button', { name: 'Keep my version' }).click()
    await expect(dialog).not.toBeVisible()
    await expect(page.locator('.file-tab.is-dirty')).toHaveCount(0)

    const firstContent = await fs.readFile(first, 'utf8')
    const secondContent = await fs.readFile(second, 'utf8')
    const firstExternal = firstContent.includes('EXTERNAL-A')
    const secondExternal = secondContent.includes('rgb(9, 9, 9)')
    // One side was reloaded from disk, the other kept the local buffer.
    expect(firstExternal).not.toBe(secondExternal)
    if (!firstExternal) {
      expect(firstContent).toContain('LOCAL-A')
      expect(secondContent).toContain('rgb(9, 9, 9)')
    } else {
      expect(secondContent).toContain('rgb(1, 2, 3)')
    }
  } finally {
    await close(session)
  }
})

test('updates HTML diagnostics after an external reload', async () => {
  const session = await launch()
  const { page, projectsDir } = session
  const file = path.join(projectsDir, 'e2e-external-lint', 'index.html')
  try {
    await createProject(session, 'Blank page', 'e2e-external-lint')
    await expect(page.locator('.cm-content')).toContainText('Hi! I am learning')
    const panel = page.locator('.problems-panel')
    const toggle = panel.locator('.problems-panel__toggle')
    if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click()
    await expect(panel.locator('.problems-panel__calm')).toBeVisible()

    await page.waitForTimeout(1000)
    await fs.writeFile(file, '<html><body><div>BROKEN-MARKER</body></html>', 'utf8')
    await expect(page.locator('.cm-content')).toContainText('BROKEN-MARKER', {
      timeout: 20_000
    })
    await expect(panel.locator('.count-pill--error')).toContainText('2 errors', {
      timeout: 20_000
    })
    await expect(panel.locator('.problem-row__place').first()).toContainText('index.html')

    // Let the watcher throttle window from the first external edit settle.
    await page.waitForTimeout(500)
    await fs.writeFile(
      file,
      '<!doctype html>\n<html><body><p>FIXED-MARKER</p></body></html>',
      'utf8'
    )
    await expect(page.locator('.cm-content')).toContainText('FIXED-MARKER', {
      timeout: 20_000
    })
    await expect(panel.locator('.problem-row')).toHaveCount(0, { timeout: 20_000 })
    await expect(panel.locator('.problems-panel__calm')).toBeVisible()
  } finally {
    await close(session)
  }
})

test('moves diagnostics to the renamed file', async () => {
  const session = await launch()
  const { page } = session
  try {
    await createProject(session, 'PHP contact form', 'e2e-problem-rename')
    await expect(page.getByRole('tab', { name: /index\.php/ })).toBeVisible()
    await replaceEditorContent(
      page,
      ['<?php', 'echo "a"', 'echo "b";', '?>', '<h1>Broken</h1>'].join('\n')
    )

    const panel = page.locator('.problems-panel')
    await expect(panel.locator('.count-pill--error')).toContainText('1 error', {
      timeout: 25_000
    })
    const toggle = panel.locator('.problems-panel__toggle')
    if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click()
    await expect(panel.locator('.problem-row__place')).toContainText('index.php')

    await page.locator('.tree-row', { hasText: 'index.php' }).click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Rename', exact: true }).click()
    await page.getByRole('dialog').locator('input.md-field__input').fill('page.php')
    await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click()

    await expect(page.getByRole('tab', { name: /page\.php/ })).toBeVisible()
    await expect(panel.locator('.problem-row__place')).toContainText('page.php', {
      timeout: 25_000
    })
    await expect(panel.locator('.problem-row__place')).not.toContainText('index.php')

    // Clicking the problem must open the renamed file, not fail with NOT_A_FILE.
    await panel.locator('.problem-row').first().click()
    await expect(page.locator('.cm-activeLine')).toBeVisible()
    await expect(page.locator('.md-snackbar')).not.toContainText('not a file')
  } finally {
    await close(session)
  }
})

test('keeps an orphaned buffer when a dirty file is deleted outside', async () => {
  const session = await launch()
  const { page, projectsDir } = session
  const file = path.join(projectsDir, 'e2e-orphan', 'index.html')
  try {
    await createProject(session, 'Blank page', 'e2e-orphan')
    await setAutoSaveDelay(page)
    await replaceEditorContent(page, '<p>ORPHAN-MARKER</p>')
    await expect(page.locator('.file-tab.is-dirty')).toBeVisible()

    await fs.rm(file)
    const banner = page.locator('.editor-banner')
    await expect(banner).toContainText('This file was deleted on disk.', {
      timeout: 20_000
    })
    await expect(page.getByRole('tab', { name: /index\.html/ })).toBeVisible()
    await page.waitForTimeout(1600)
    expect(await fileExists(file)).toBe(false)

    await banner.getByRole('button', { name: 'Save file' }).click()
    await expect(banner).toHaveCount(0)
    await expect(page.locator('.file-tab.is-dirty')).toHaveCount(0)
    expect(await fs.readFile(file, 'utf8')).toContain('ORPHAN-MARKER')
  } finally {
    await close(session)
  }
})

test('keeps the first close failure when closing all tabs', async () => {
  const session = await launch()
  const { page, projectsDir } = session
  const root = path.join(projectsDir, 'e2e-close-all')
  const first = path.join(root, 'index.html')
  const second = path.join(root, 'page-2.html')
  try {
    await createProject(session, 'Blank page', 'e2e-close-all')
    await fs.writeFile(second, '<p>two</p>', 'utf8')
    await page.getByRole('button', { name: 'Refresh' }).click()
    await page.locator('.tree-row__name', { hasText: 'page-2.html' }).click()
    await expect(page.getByRole('tab', { name: /page-2\.html/ })).toBeVisible()
    await setAutoSaveDelay(page)
    await replaceEditorContent(page, '<p>SECOND-LOCAL</p>')
    await expect(page.locator('.file-tab.is-dirty')).toHaveCount(1)
    await page.getByRole('tab', { name: /index\.html/ }).click()
    await replaceEditorContent(page, '<p>FIRST-LOCAL</p>')
    await expect(page.locator('.file-tab.is-dirty')).toHaveCount(2)

    await fs.rm(first)
    await fs.rm(second)
    await expect(page.locator('.editor-banner')).toContainText('This file was deleted on disk.', {
      timeout: 20_000
    })
    await page.getByRole('tab', { name: /page-2\.html/ }).click()
    await expect(page.locator('.editor-banner')).toContainText('This file was deleted on disk.', {
      timeout: 20_000
    })

    await page.getByRole('tab', { name: /page-2\.html/ }).click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Close all tabs', exact: true }).click()
    const dialog = page.getByRole('dialog')
    await expect(
      dialog.getByRole('heading', { name: 'Some files could not be saved' })
    ).toBeVisible()
    await expect(dialog.locator('.save-failure-list')).toContainText('index.html')
    await expect(dialog.locator('.save-failure-list')).not.toContainText('page-2.html')
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(page.getByRole('tab')).toHaveCount(2)
    await expect(page.locator('.file-tab.is-dirty')).toHaveCount(2)

    await page.getByRole('button', { name: 'Close index.html' }).click()
    await dialog.getByRole('button', { name: 'Discard and close' }).click()
    await expect(page.getByRole('tab')).toHaveCount(1)
    await page.getByRole('button', { name: 'Close page-2.html' }).click()
    await dialog.getByRole('button', { name: 'Discard and close' }).click()
    await expect(page.getByRole('tab')).toHaveCount(0)
  } finally {
    await close(session)
  }
})

test('shows deeply nested files and scrolls the tree sideways', async () => {
  const session = await launch()
  const { page, projectsDir } = session
  const root = path.join(projectsDir, 'e2e-deep')
  const deepName = 'deep-file-with-a-long-name-for-scrolling.html'
  const levels = Array.from({ length: 12 }, (_, index) => `level-${index + 1}`)
  const deepDir = path.join(root, ...levels)
  try {
    await createProject(session, 'Blank page', 'e2e-deep')
    await fs.mkdir(deepDir, { recursive: true })
    await fs.writeFile(path.join(deepDir, deepName), '<p>deep</p>', 'utf8')

    await page.getByRole('button', { name: 'Refresh' }).click()
    const row = page.locator('.tree-row__name', { hasText: deepName })
    await expect(row).toBeVisible({ timeout: 20_000 })
    await expect(row).toHaveAttribute('title', deepName)

    const scroll = await page.locator('.tree-pane__body').evaluate((element) => ({
      scrollWidth: element.scrollWidth,
      clientWidth: element.clientWidth
    }))
    expect(scroll.scrollWidth).toBeGreaterThan(scroll.clientWidth)
  } finally {
    await close(session)
  }
})

test('opens maximized on first launch and keeps it maximized after closing minimized', async () => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'webyou-data-'))
  const projectsDir = await fs.mkdtemp(path.join(os.tmpdir(), 'webyou-projects-'))
  let session: Session | null = null
  try {
    session = await launch({ dataDir, projectsDir, pinWindow: false })
    await expect
      .poll(() =>
        session!.app.evaluate(({ BrowserWindow }) => {
          const window = BrowserWindow.getAllWindows()[0]
          return {
            maximized: window?.isMaximized() ?? false,
            minimized: window?.isMinimized() ?? true
          }
        })
      )
      .toEqual({ maximized: true, minimized: false })

    await session.app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0]?.minimize()
    })
    await expect
      .poll(() =>
        session!.app.evaluate(
          ({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.isMinimized() ?? false
        )
      )
      .toBe(true)

    await closeWindow(session)
    const saved = JSON.parse(
      await fs.readFile(path.join(dataDir, 'window-state.json'), 'utf8')
    ) as { width: number; height: number; maximized: boolean }
    expect(saved.maximized).toBe(true)
    expect(saved.width).toBeGreaterThanOrEqual(800)
    expect(saved.height).toBeGreaterThanOrEqual(560)

    session = await launch({ dataDir, projectsDir, pinWindow: false })
    await expect
      .poll(() =>
        session!.app.evaluate(({ BrowserWindow }) => {
          const window = BrowserWindow.getAllWindows()[0]
          return {
            maximized: window?.isMaximized() ?? false,
            minimized: window?.isMinimized() ?? true
          }
        })
      )
      .toEqual({ maximized: true, minimized: false })
  } finally {
    await session?.app.close().catch(() => undefined)
    await fs.rm(dataDir, { recursive: true, force: true }).catch(() => undefined)
    await fs.rm(projectsDir, { recursive: true, force: true }).catch(() => undefined)
  }
})

test('remembers the restored window size across launches', async () => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'webyou-data-'))
  const projectsDir = await fs.mkdtemp(path.join(os.tmpdir(), 'webyou-projects-'))
  try {
    await fs.writeFile(
      path.join(dataDir, 'window-state.json'),
      JSON.stringify({ width: 1200, height: 800, maximized: false }),
      'utf8'
    )
    let session = await launch({ dataDir, projectsDir, pinWindow: false })
    try {
      // Keep the target inside the display work area. Small CI displays clamp
      // saved bounds to their work area.
      const workArea = await session.app.evaluate(({ BrowserWindow, screen }) => {
        const window = BrowserWindow.getAllWindows()[0]
        const size = window
          ? screen.getDisplayMatching(window.getBounds()).workAreaSize
          : screen.getPrimaryDisplay().workAreaSize
        return { width: size.width, height: size.height }
      })
      const target = {
        width: Math.min(1080, workArea.width),
        height: Math.min(700, workArea.height)
      }
      await setWindowSize(session, target.width, target.height)
      await expect
        .poll(() =>
          session.app.evaluate(({ BrowserWindow }) => {
            const bounds = BrowserWindow.getAllWindows()[0]?.getBounds()
            return { width: bounds?.width ?? 0, height: bounds?.height ?? 0 }
          })
        )
        .toEqual(target)

      await closeWindow(session)
      await expect(
        fs.readFile(path.join(dataDir, 'window-state.json'), 'utf8').then(JSON.parse)
      ).resolves.toEqual({ ...target, maximized: false })

      session = await launch({ dataDir, projectsDir, pinWindow: false })
      const restored = await session.app.evaluate(({ BrowserWindow }) => {
        const window = BrowserWindow.getAllWindows()[0]
        const bounds = window?.getBounds()
        return {
          width: bounds?.width ?? 0,
          height: bounds?.height ?? 0,
          maximized: window?.isMaximized() ?? true,
          minimized: window?.isMinimized() ?? true
        }
      })
      expect(restored.minimized).toBe(false)
      // Tiling compositors such as Hyprland place new windows in their own
      // layout and ignore the requested initial bounds.
      if (!process.env.HYPRLAND_INSTANCE_SIGNATURE) {
        expect(restored).toMatchObject({ ...target, maximized: false })
      }
    } finally {
      await session.app.close().catch(() => undefined)
    }
  } finally {
    await fs.rm(dataDir, { recursive: true, force: true }).catch(() => undefined)
    await fs.rm(projectsDir, { recursive: true, force: true }).catch(() => undefined)
  }
})

test('keeps phone and tablet previews distinct at the minimum window size', async () => {
  const session = await launch()
  const { page } = session
  try {
    await createProject(session, 'Blank page', 'e2e-scale')
    const webview = page.locator('webview.preview-frame')
    await expect(webview).toHaveAttribute('src', /index\.html/)

    await setWindowSize(session, 1080, 680)
    await page.waitForTimeout(400)
    await shrinkPreview(page)
    await page.waitForTimeout(400)

    const badge = page.locator('.preview-scale-badge')
    const slotWidth = (): Promise<number> =>
      page.locator('.preview-device-slot').evaluate((element) => element.getBoundingClientRect().width)

    await page.getByRole('button', { name: 'Phone', exact: true }).click()
    await expect(badge).toHaveText('375 px · 70%')
    await expect.poll(() => webview.evaluate((element) => element.offsetWidth)).toBe(375)
    const phoneWidth = await slotWidth()

    await page.getByRole('button', { name: 'Tablet', exact: true }).click()
    await expect(badge).toHaveText('768 px · 70%')
    await expect.poll(() => webview.evaluate((element) => element.offsetWidth)).toBe(768)
    const tabletWidth = await slotWidth()

    expect(phoneWidth).toBeGreaterThan(260)
    expect(phoneWidth).toBeLessThan(290)
    expect(tabletWidth).toBeGreaterThan(530)
    expect(tabletWidth - phoneWidth).toBeGreaterThan(200)
  } finally {
    await close(session)
  }
})

test('adapts supporting panes in a compact window without losing state', async () => {
  const session = await launch()
  const { page } = session
  try {
    await createProject(session, 'Blank page', 'e2e-adaptive')
    await expect(page.locator('.workspace')).toHaveAttribute('data-window-class', 'expanded')
    await expect(page.locator('.workspace__split > .tree-pane')).toBeVisible()
    await expect(page.locator('.tag-shelf')).toBeVisible()
    const activeTab = await page.locator('[role="tab"][aria-selected="true"]').textContent()

    await setWindowSize(session, 1080, 680)
    await expect(page.locator('.workspace')).toHaveAttribute('data-window-class', 'medium')
    await expect(page.locator('.workspace__split > .tree-pane')).toBeVisible()

    await setWindowSize(session, 820, 600)
    await expect(page.locator('.workspace')).toHaveAttribute('data-window-class', 'compact')
    // Supporting panes collapse out of the primary editor/preview workflow.
    await expect(page.locator('.workspace__split > .tree-pane')).toHaveCount(0)
    await expect(page.locator('.tag-shelf')).toHaveCount(0)
    await expect(page.locator('.editor-pane')).toBeVisible()
    await expect(page.locator('.preview-pane')).toBeVisible()
    await expect(page.locator('[role="tab"][aria-selected="true"]')).toHaveText(activeTab ?? '')

    // The rail opens the files tree as a modal supporting drawer; Escape
    // closes it and returns focus to the rail toggle.
    const filesToggle = page.locator('.rail__item', { hasText: 'Files' })
    await filesToggle.click()
    const drawer = page.locator('.supporting-drawer')
    await expect(drawer).toBeVisible()
    await expect(drawer.locator('.tree-pane')).toBeVisible()
    await expect(page.locator('.supporting-scrim')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(drawer).toHaveCount(0)
    await expect(filesToggle).toBeFocused()

    // A scrim click also dismisses the drawer.
    await filesToggle.click()
    await expect(drawer).toBeVisible()
    await page.locator('.supporting-scrim').click({ position: { x: 400, y: 80 } })
    await expect(drawer).toHaveCount(0)

    // Opening a file from the drawer navigates to the detail (editor) view
    // and dismisses the supporting drawer.
    await filesToggle.click()
    await expect(drawer).toBeVisible()
    await drawer.locator('.tree-row', { hasText: 'index.html' }).click()
    await expect(drawer).toHaveCount(0)
    await expect(filesToggle).toBeFocused()

    // The tag shelf is a supporting pane too and can still be summoned.
    await page.locator('.rail__item', { hasText: 'Tags' }).click()
    await expect(page.locator('.tag-shelf')).toBeVisible()

    // Widening restores the persisted desktop layout and keeps the open tab.
    await setWindowSize(session, 1460, 940)
    await expect(page.locator('.workspace')).toHaveAttribute('data-window-class', 'expanded')
    await expect(page.locator('.workspace__split > .tree-pane')).toBeVisible()
    await expect(page.locator('.tag-shelf')).toBeVisible()
    await expect(page.locator('[role="tab"][aria-selected="true"]')).toHaveText(activeTab ?? '')
  } finally {
    await close(session)
  }
})

test('snaps the tab strip so no half tab remains on the left', async () => {
  const session = await launch()
  const { page, projectsDir } = session
  const root = path.join(projectsDir, 'e2e-tabs')
  const names = Array.from(
    { length: 10 },
    (_, index) => `page-${String(index + 1).padStart(2, '0')}.html`
  )
  try {
    await createProject(session, 'Blank page', 'e2e-tabs')
    for (const name of names) {
      await fs.writeFile(path.join(root, name), '<p>tab</p>', 'utf8')
    }
    await page.getByRole('button', { name: 'Refresh' }).click()
    for (const name of names) {
      await page.locator('.tree-row__name', { hasText: name }).click()
    }
    await expect(page.getByRole('tab')).toHaveCount(names.length + 1)

    await setWindowSize(session, 1080, 680)
    await page.waitForTimeout(700)

    const layout = await page.evaluate(() => {
      const strip = document.querySelector('.tabstrip__tabs') as HTMLElement | null
      if (!strip) return { partial: ['missing'], activeVisible: false, scrollLeft: 0 }
      const bounds = strip.getBoundingClientRect()
      const tabs = Array.from(strip.querySelectorAll<HTMLElement>('.file-tab'))
      const partial = tabs
        .filter((tab) => {
          const rect = tab.getBoundingClientRect()
          const intersects = rect.right > bounds.left + 0.5 && rect.left < bounds.right - 0.5
          return intersects && rect.left < bounds.left - 1
        })
        .map((tab) => tab.textContent ?? '')
      const active = strip.querySelector<HTMLElement>('[data-active="true"]')
      const activeRect = active?.getBoundingClientRect()
      const activeVisible = Boolean(
        activeRect && activeRect.left >= bounds.left - 1 && activeRect.right <= bounds.right + 1
      )
      return {
        partial,
        activeVisible,
        scrollLeft: strip.scrollLeft
      }
    })

    expect(layout.partial).toEqual([])
    expect(layout.activeVisible).toBe(true)
    expect(layout.scrollLeft).toBeGreaterThan(0)
  } finally {
    await close(session)
  }
})

test('keeps the server label visible on a narrow window', async () => {
  const session = await launch()
  const { page } = session
  try {
    await createProject(session, 'Blank page', 'e2e-status')
    await expect(page.locator('.server-status')).toContainText('Preview running')
    await expect(page.getByRole('status').filter({ hasText: 'Preview running' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Retry preview' })).toHaveCount(0)

    await setWindowSize(session, 1080, 680)
    await page.waitForTimeout(300)

    await expect(page.locator('.server-status')).toContainText('Preview running')
    await expect(page.locator('.server-status')).toBeVisible()
    await expect(page.locator('.server-status__port')).toBeHidden()
    await expect(page.locator('.server-status')).toHaveAttribute('title', /Preview running · 127\.0\.0\.1:/)
  } finally {
    await close(session)
  }
})

test('names the file and reason when a rename fails and explains trimming', async () => {
  const session = await launch()
  const { page } = session
  try {
    await createProject(session, 'Blank page', 'e2e-rename-error')

    await page.locator('.tree-row', { hasText: 'index.html' }).click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Rename', exact: true }).click()
    const dialog = page.getByRole('dialog')
    await dialog.locator('input.md-field__input').fill('style.css')
    await dialog.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(dialog.locator('.md-field__error')).toContainText('Could not rename index.html')
    await expect(dialog.locator('.md-field__error')).toContainText('already exists')
    await expect(dialog).toBeVisible()

    await page.keyboard.press('Escape')
    await expect(dialog).not.toBeVisible()

    await page.getByRole('button', { name: 'New file' }).click()
    const createDialog = page.getByRole('dialog')
    await createDialog.locator('input.md-field__input').fill('  trimmed.html  ')
    await expect(createDialog.locator('.md-field__hint').last()).toContainText(
      'Spaces at the beginning and end will be removed.'
    )
  } finally {
    await close(session)
  }
})

test('applies title-bar colors sent by the renderer', async () => {
  const session = await launch()
  const { app, page } = session
  try {
    // The renderer sends the colors with `ipcRenderer.send`; recording the
    // native call proves the main process listens on the matching channel.
    await app.evaluate(({ BrowserWindow }) => {
      const target = BrowserWindow.getAllWindows()[0] as unknown as {
        setTitleBarOverlay: (options: unknown) => void
      }
      const calls: unknown[] = []
      ;(globalThis as { __titleBarCalls?: unknown[] }).__titleBarCalls = calls
      const original = target.setTitleBarOverlay.bind(target)
      target.setTitleBarOverlay = (options: unknown) => {
        calls.push(options)
        original(options)
      }
    })

    await page.evaluate(() => {
      const api = (window as unknown as {
        webyou: { ui: { setTitleBarColors: (colors: object) => void } }
      }).webyou
      api.ui.setTitleBarColors({ color: '#112233', symbolColor: '#445566' })
    })

    await expect
      .poll(() =>
        app.evaluate(() => (globalThis as { __titleBarCalls?: unknown[] }).__titleBarCalls ?? [])
      )
      .toContainEqual({ color: '#112233', symbolColor: '#445566', height: 64 })
  } finally {
    await close(session)
  }
})

test('keeps app-bar actions clear of the native window controls', async () => {
  const session = await launch()
  const { page } = session
  try {
    await createProject(session, 'Blank page', 'e2e-titlebar-inset')
    const metrics = await page.evaluate(() => {
      const probe = document.createElement('div')
      probe.style.cssText =
        'position: fixed; left: env(titlebar-area-x, 0px); width: env(titlebar-area-width, 100vw); height: 1px; pointer-events: none'
      document.body.append(probe)
      const probeStyle = getComputedStyle(probe)
      const controlsWidth =
        window.innerWidth - Number.parseFloat(probeStyle.left) - Number.parseFloat(probeStyle.width)
      probe.remove()
      const bar = document.querySelector('.app-bar')
      if (!bar) throw new Error('app bar is not rendered')
      const actions = Array.from(bar.querySelectorAll('.app-bar__actions button'))
      const actionsRight = Math.max(
        ...actions.map((button) => button.getBoundingClientRect().right)
      )
      return {
        controlsWidth,
        actionsRight,
        innerWidth: window.innerWidth,
        paddingRight: Number.parseFloat(getComputedStyle(bar).paddingRight)
      }
    })
    expect(metrics.controlsWidth).toBeGreaterThanOrEqual(0)
    expect(metrics.paddingRight).toBeGreaterThanOrEqual(metrics.controlsWidth + 15)
    expect(metrics.actionsRight).toBeLessThanOrEqual(
      metrics.innerWidth - metrics.controlsWidth - 15
    )
  } finally {
    await close(session)
  }
})

test('keeps the native frame on the app theme instead of the OS theme', async () => {
  const session = await launch()
  const { app, page } = session
  try {
    const setTheme = (theme: 'light' | 'dark'): Promise<void> =>
      page.evaluate(async (value) => {
        const api = (window as unknown as {
          webyou: { settings: { set: (patch: object) => Promise<unknown> } }
        }).webyou
        await api.settings.set({ theme: value })
      }, theme)

    await setTheme('light')
    await expect
      .poll(() => app.evaluate(({ nativeTheme }) => nativeTheme.themeSource))
      .toBe('light')
    await expect
      .poll(() => app.evaluate(({ nativeTheme }) => nativeTheme.shouldUseDarkColors))
      .toBe(false)

    await setTheme('dark')
    await expect
      .poll(() => app.evaluate(({ nativeTheme }) => nativeTheme.themeSource))
      .toBe('dark')
    await expect
      .poll(() => app.evaluate(({ nativeTheme }) => nativeTheme.shouldUseDarkColors))
      .toBe(true)
  } finally {
    await close(session)
  }
})

test('keeps the files panel actions inside the panel in both languages', async () => {
  const session = await launch()
  const { page } = session
  const measure = (): Promise<{
    outside: number
    actionsOverflow: number
    count: number
    headingWidth: number
    titleClipped: boolean
  } | null> =>
    page.evaluate(() => {
      const pane = document.querySelector('.tree-pane')
      const header = pane?.querySelector('.pane__header')
      const heading = header?.querySelector('.pane__heading')
      const actions = header?.querySelector('.pane__actions')
      if (!pane || !header || !heading || !actions) return null
      const paneRect = pane.getBoundingClientRect()
      const headerRect = header.getBoundingClientRect()
      const paddingRight = Number.parseFloat(getComputedStyle(header).paddingRight)
      const buttons = Array.from(header.querySelectorAll('.pane__actions button'))
      const outside = buttons.filter((button) => {
        const rect = button.getBoundingClientRect()
        return rect.left < paneRect.left - 0.5 || rect.right > paneRect.right + 0.5
      })
      const title = heading.querySelector('h2')
      const titleClipped = title
        ? title.scrollWidth > title.clientWidth + 0.5
        : true
      return {
        // Tooltips are absolutely positioned and hidden with opacity, so the
        // header's scrollWidth is not a reliable overflow signal.
        outside: outside.length,
        actionsOverflow: actions.getBoundingClientRect().right - (headerRect.right - paddingRight),
        count: buttons.length,
        headingWidth: heading.getBoundingClientRect().width,
        titleClipped
      }
    })

  try {
    await createProject(session, 'Blank page', 'e2e-header')
    let layout = await measure()
    expect(layout?.count).toBe(5)
    expect(layout?.outside).toBe(0)
    expect(layout?.actionsOverflow ?? 99).toBeLessThanOrEqual(0.5)
    expect(layout?.headingWidth ?? 0).toBeGreaterThan(30)
    expect(layout?.titleClipped).toBe(false)

    // The Russian title is wider; it used to push Close out of the pane and
    // ellipsize to "Фа…".
    await page.locator('.rail__item').last().click()
    await page.locator('.md-dialog .segmented__button').first().click()
    await page.keyboard.press('Escape')
    await expect(page.locator('.tree-pane h2')).toHaveText('Файлы')
    layout = await measure()
    expect(layout?.count).toBe(5)
    expect(layout?.outside).toBe(0)
    expect(layout?.actionsOverflow ?? 99).toBeLessThanOrEqual(0.5)
    expect(layout?.headingWidth ?? 0).toBeGreaterThan(30)
    expect(layout?.titleClipped).toBe(false)

    await setWindowSize(session, 1080, 680)
    await page.waitForTimeout(300)
    layout = await measure()
    expect(layout?.count).toBe(5)
    expect(layout?.outside).toBe(0)
    expect(layout?.actionsOverflow ?? 99).toBeLessThanOrEqual(0.5)
    expect(layout?.headingWidth ?? 0).toBeGreaterThan(30)
    expect(layout?.titleClipped).toBe(false)
  } finally {
    await close(session)
  }
})

test('shows readable portal tooltips on dense panel and edge buttons', async () => {
  const session = await launch()
  const { page } = session
  try {
    await createProject(session, 'Blank page', 'e2e-tooltip')
    const newFile = page.locator('.tree-pane .pane__actions button').first()
    await expectPortalTooltip(page, newFile, 'New file')

    // The problems button sits in an overflow-hidden bottom panel; its top
    // tooltip used to be clipped by that panel.
    const problemsButton = page.locator('.problems-panel__header .md-icon-button')
    const problemsLabel = await problemsButton.getAttribute('aria-label')
    if (!problemsLabel) throw new Error('problems button has no label')
    await expectPortalTooltip(page, problemsButton, problemsLabel)

    // Settings controls sit inside the scrolling dialog body; left/right
    // tooltips must escape it instead of being cropped by the body edges.
    await page.locator('.rail__item', { hasText: 'Settings' }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    const decreaseFont = dialog.getByRole('button', { name: 'Decrease font size' })
    await expect(decreaseFont).toBeEnabled()
    await expectPortalTooltip(page, decreaseFont, 'Decrease font size')
  } finally {
    await close(session)
  }
})

test('keeps the dark theme selection readable in the code editor', async () => {
  const session = await launch()
  const { page } = session
  try {
    await page.evaluate(async () => {
      const api = (window as unknown as {
        webyou: { settings: { set: (patch: object) => Promise<unknown> } }
      }).webyou
      await api.settings.set({ theme: 'dark' })
    })
    await page.reload()
    await page.waitForSelector('.start-screen')
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')

    await createProject(session, 'Blank page', 'e2e-selection')
    const editor = page.locator('.cm-content')
    await editor.click()
    await page.keyboard.press('Control+A')

    // drawSelection() paints an overlay layer. CodeMirror's base theme used to
    // win specificity there with a pale lavender #d7d4f0, which erased the
    // light syntax text in dark mode.
    const selection = page.locator('.cm-selectionBackground').first()
    await expect(selection).toBeAttached()
    const background = await selection.evaluate(
      (element) => getComputedStyle(element).backgroundColor
    )
    expect(background).not.toBe('rgb(215, 212, 240)')

    const alphaMatch =
      /\/\s*([\d.]+)\s*\)/.exec(background) ?? /rgba\([^)]*,\s*([\d.]+)\s*\)/.exec(background)
    expect(alphaMatch).not.toBeNull()
    expect(Number(alphaMatch?.[1])).toBeCloseTo(0.22, 2)

    // While text is selected, only the selection highlight should be visible:
    // the active-line band must not stack underneath it.
    await expect(page.locator('.cm-editor')).toHaveClass(/has-selection/)
    await expect(page.locator('.cm-activeLine')).toHaveCSS(
      'background-color',
      'rgba(0, 0, 0, 0)'
    )

    // Collapsing the selection back to a caret restores the active-line band.
    await page.keyboard.press('ArrowRight')
    await expect(page.locator('.cm-editor')).not.toHaveClass(/has-selection/)
    await expect(page.locator('.cm-activeLine')).not.toHaveCSS(
      'background-color',
      'rgba(0, 0, 0, 0)'
    )
    await expect(page.locator('.cm-activeLine')).toHaveCSS('background-clip', 'content-box')

    // Selecting the first visible line also suppresses the active-line gutter
    // accent, leaving only the selection color.
    await page.keyboard.press('Control+Home')
    await page.keyboard.press('Shift+End')
    await expect(page.locator('.cm-editor')).toHaveClass(/has-selection/)
    const activeGutter = page.locator('.cm-lineNumbers .cm-activeLineGutter')
    await expect(activeGutter).toHaveCount(1)
    const activeGutterColor = await activeGutter.evaluate(
      (element) => getComputedStyle(element).color
    )
    const normalGutterColor = await page
      .locator('.cm-gutters')
      .evaluate((element) => getComputedStyle(element).color)
    expect(activeGutterColor).toBe(normalGutterColor)
    await expect(page.locator('.cm-activeLine')).toHaveCSS(
      'background-color',
      'rgba(0, 0, 0, 0)'
    )
  } finally {
    await close(session)
  }
})

test('opens file actions on empty space in the files panel', async () => {
  const session = await launch()
  const { page } = session
  try {
    await createProject(session, 'Blank page', 'e2e-space-menu')

    const body = page.locator('.tree-pane__body')
    const box = await body.boundingBox()
    if (!box) throw new Error('files panel is not rendered')
    await page.mouse.click(box.x + box.width / 2, box.y + box.height - 40, { button: 'right' })

    const menu = page.getByRole('menu', { name: 'Files' })
    await expect(menu).toBeVisible()
    await expect(menu.getByRole('menuitem')).toHaveCount(5)
    await expect(menu.getByRole('menuitem', { name: 'New file', exact: true })).toBeVisible()
    await expect(menu.getByRole('menuitem', { name: 'New folder', exact: true })).toBeVisible()
    await expect(menu.getByRole('menuitem', { name: 'Refresh', exact: true })).toBeVisible()
    await expect(menu.getByRole('menuitem', { name: 'Collapse all', exact: true })).toBeVisible()

    await menu.getByRole('menuitem', { name: 'New file', exact: true }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByRole('heading', { name: 'New file' })).toBeVisible()
    await dialog.locator('input.md-field__input').fill('context-menu.html')
    await dialog.getByRole('button', { name: 'Create', exact: true }).click()

    await expect(
      page.locator('.tree-row__name', { hasText: 'context-menu.html' })
    ).toBeVisible()
  } finally {
    await close(session)
  }
})


test('checks at startup and installs from the top update chip', async () => {
  test.skip(
    (process.platform !== 'win32' && process.platform !== 'linux') || process.arch !== 'x64'
  )
  const executableName = process.platform === 'win32' ? 'electron.exe' : 'electron'
  const feed = await startReleaseFeed({ version: '99.0.0', executableName })
  const session = await launch({
    env: { WEBYOU_UPDATER_FEED: feed.latestUrl },
    settings: { autoUpdate: false, checkUpdates: true }
  })
  try {
    const { page } = session
    const englishChip = page.getByRole('button', { name: 'Update available', exact: true })
    await expect(englishChip).toBeVisible()
    await expect(englishChip).toHaveClass(/md-chip/)
    const chipStyle = await englishChip.evaluate((element) => {
      const style = getComputedStyle(element)
      return {
        height: element.getBoundingClientRect().height,
        borderRadius: style.borderRadius,
        background: style.backgroundColor
      }
    })
    expect(chipStyle.height).toBeGreaterThanOrEqual(32)
    expect(chipStyle.borderRadius).not.toBe('0px')
    expect(chipStyle.background).not.toBe('rgba(0, 0, 0, 0)')

    // Automatic downloads are explicitly off here, so startup only checked the feed.
    expect(feed.requests.filter((url) => url === '/latest')).toHaveLength(1)
    expect(feed.requests.filter((url) => url.startsWith('/download/'))).toHaveLength(0)

    await page.getByRole('button', { name: 'Interface language', exact: true }).click()
    const russianChip = page.getByRole('button', {
      name: 'Доступно обновление',
      exact: true
    })
    await expect(russianChip).toBeVisible()
    await russianChip.click()

    const dialog = page.getByRole('dialog', { name: 'Обновление готово' })
    await expect(dialog).toBeVisible({ timeout: 30_000 })
    await expect(dialog).toContainText('WebYou 99.0.0 готов к установке.')
    await expect(dialog.getByRole('button', { name: 'Перезапустить сейчас' })).toBeVisible()
    await expect(dialog.getByRole('button', { name: 'Позже' })).toBeVisible()
    expect(feed.requests.filter((url) => url === '/latest')).toHaveLength(1)
    expect(feed.requests).toContain(`/download/${feed.assetName}`)

    const updatesDir = path.join(session.dataDir, 'updates')
    const staged = (
      await fs.readdir(updatesDir, { withFileTypes: true }).catch(() => [])
    ).filter((entry) => entry.isDirectory())
    expect(staged.length).toBeGreaterThan(0)

    await dialog.getByRole('button', { name: 'Позже' }).click()
    await expect(dialog).not.toBeVisible()
    const restartChip = page.getByRole('button', {
      name: 'Перезапустить для обновления',
      exact: true
    })
    await expect(restartChip).toBeVisible()
    await restartChip.click()
    await expect(dialog).toBeVisible()

    // Unpackaged test runs cannot replace app files, so the restart reports the
    // user-facing error and leaves the dialog open instead of quitting.
    await dialog.getByRole('button', { name: 'Перезапустить сейчас' }).click()
    await expect(dialog.getByRole('alert')).toContainText(
      'Автоматические обновления недоступны для этой сборки WebYou.'
    )
    await expect(dialog).toBeVisible()
    await expect(session.app.windows()).toHaveLength(1)
  } finally {
    await session?.app.close().catch(() => undefined)
    await feed.close()
    await fs.rm(session.dataDir, { recursive: true, force: true }).catch(() => undefined)
    await fs.rm(session.projectsDir, { recursive: true, force: true }).catch(() => undefined)
  }
})

test('makes no update requests when both update switches are off and enforces the toggle dependency', async () => {
  test.skip(
    (process.platform !== 'win32' && process.platform !== 'linux') || process.arch !== 'x64'
  )
  const executableName = process.platform === 'win32' ? 'electron.exe' : 'electron'
  const feed = await startReleaseFeed({
    version: '99.0.0',
    executableName,
    mode: 'no-update'
  })
  const session = await launch({
    env: { WEBYOU_UPDATER_FEED: feed.latestUrl },
    settings: { autoUpdate: false, checkUpdates: false }
  })
  try {
    const { page } = session
    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Settings' })
    await expect(dialog).toBeVisible()
    const autoSwitch = dialog.getByRole('switch', { name: 'Download updates automatically' })
    const checkSwitch = dialog.getByRole('switch', { name: 'Check for updates at startup' })
    const checkNow = dialog.getByRole('button', { name: 'Check now' })

    await expect(autoSwitch).not.toBeChecked()
    await expect(checkSwitch).not.toBeChecked()
    await expect(checkNow).toBeDisabled()
    const updateSection = dialog.locator('.settings-section', { hasText: 'Updates' })
    await expect(updateSection).toContainText('Update checks are turned off.')
    await page.waitForTimeout(400)
    expect(feed.requests).toHaveLength(0)

    const autoRow = dialog.locator('.setting-row', {
      has: page.locator('.md-title-small', { hasText: /^Download updates automatically$/ })
    })
    const checkRow = dialog.locator('.setting-row', {
      has: page.locator('.md-title-small', { hasText: /^Check for updates at startup$/ })
    })

    // Turning checking on starts the check and leaves automatic updates off.
    await checkRow.locator('.md-switch').click()
    await expect(checkSwitch).toBeChecked()
    await expect(autoSwitch).not.toBeChecked()
    await expect.poll(() => feed.requests.filter((url) => url === '/latest')).toHaveLength(1)
    await expect(checkNow).toBeEnabled()
    await checkNow.click()
    await expect.poll(() => feed.requests.filter((url) => url === '/latest')).toHaveLength(2)
    await expect(updateSection).toContainText('No updates found.')

    // Automatic downloads force the dependent check switch on and lock it.
    await autoRow.locator('.md-switch').click()
    await expect(autoSwitch).toBeChecked()
    await expect(checkSwitch).toBeChecked()
    await expect(checkSwitch).toBeDisabled()
    await expect(updateSection).toContainText('Always on with automatic downloads.')
    const enabledSettings = await page.evaluate(async () => {
      const api = (window as unknown as {
        webyou: { settings: { get: () => Promise<{ autoUpdate: boolean; checkUpdates: boolean }> } }
      }).webyou
      return api.settings.get()
    })
    expect(enabledSettings).toMatchObject({ autoUpdate: true, checkUpdates: true })

    // Turning automatic updates off keeps checking enabled and unlocks it.
    await autoRow.locator('.md-switch').click()
    await expect(autoSwitch).not.toBeChecked()
    await expect(checkSwitch).toBeChecked()
    await expect(checkSwitch).toBeEnabled()
    await checkRow.locator('.md-switch').click()
    await expect(checkSwitch).not.toBeChecked()
    await expect(updateSection).toContainText('Update checks are turned off.')
    const requestsAfterDisable = feed.requests.length
    await page.waitForTimeout(250)
    expect(feed.requests.length).toBe(requestsAfterDisable)
  } finally {
    await session?.app.close().catch(() => undefined)
    await feed.close()
    await fs.rm(session.dataDir, { recursive: true, force: true }).catch(() => undefined)
    await fs.rm(session.projectsDir, { recursive: true, force: true }).catch(() => undefined)
  }
})

test('shows update check results in Settings', async () => {
  test.skip(
    (process.platform !== 'win32' && process.platform !== 'linux') || process.arch !== 'x64'
  )
  const executableName = process.platform === 'win32' ? 'electron.exe' : 'electron'
  const feed = await startReleaseFeed({
    version: '99.0.0',
    executableName,
    mode: 'no-update'
  })
  const session = await launch({
    env: { WEBYOU_UPDATER_FEED: feed.latestUrl },
    settings: { autoUpdate: false, checkUpdates: true }
  })
  try {
    const { page } = session
    await expect.poll(() => feed.requests.filter((url) => url === '/latest')).toHaveLength(1)
    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Settings' })
    const updateSection = dialog.locator('.settings-section', { hasText: 'Updates' })
    const checkNow = dialog.getByRole('button', { name: 'Check now' })

    await expect(updateSection).toContainText('No updates found.')
    await checkNow.click()
    await expect.poll(() => feed.requests.filter((url) => url === '/latest')).toHaveLength(2)
    await expect(updateSection).toContainText('No updates found.')

    feed.mode = 'release'
    await checkNow.click()
    await expect.poll(() => feed.requests.filter((url) => url === '/latest')).toHaveLength(3)
    await expect(updateSection).toContainText('Update found: WebYou 99.0.0 is available.')
  } finally {
    await session?.app.close().catch(() => undefined)
    await feed.close()
    await fs.rm(session.dataDir, { recursive: true, force: true }).catch(() => undefined)
    await fs.rm(session.projectsDir, { recursive: true, force: true }).catch(() => undefined)
  }
})

test('downloads automatically by default and offers a restart', async () => {
  test.skip(
    (process.platform !== 'win32' && process.platform !== 'linux') || process.arch !== 'x64'
  )
  const executableName = process.platform === 'win32' ? 'electron.exe' : 'electron'
  const feed = await startReleaseFeed({ version: '99.0.0', executableName })
  const session = await launch({
    env: { WEBYOU_UPDATER_FEED: feed.latestUrl }
  })
  try {
    const { page } = session
    const dialog = page.getByRole('dialog', { name: 'Update ready' })
    await expect(dialog).toBeVisible({ timeout: 30_000 })
    await expect(dialog).toContainText('WebYou 99.0.0 is ready to install.')
    await expect(dialog.getByRole('button', { name: 'Restart now' })).toBeVisible()
    expect(feed.requests.filter((url) => url === '/latest')).toHaveLength(1)
    expect(feed.requests).toContain(`/download/${feed.assetName}`)

    const settings = await page.evaluate(async () => {
      const api = (window as unknown as {
        webyou: { settings: { get: () => Promise<{ autoUpdate: boolean; checkUpdates: boolean }> } }
      }).webyou
      return api.settings.get()
    })
    expect(settings).toMatchObject({ autoUpdate: true, checkUpdates: true })

    await dialog.getByRole('button', { name: 'Later' }).click()
    await expect(dialog).not.toBeVisible()
    await expect(
      page.getByRole('button', { name: 'Restart to update', exact: true })
    ).toBeVisible()
  } finally {
    await session?.app.close().catch(() => undefined)
    await feed.close()
    await fs.rm(session.dataDir, { recursive: true, force: true }).catch(() => undefined)
    await fs.rm(session.projectsDir, { recursive: true, force: true }).catch(() => undefined)
  }
})

test('shows an update check error in Settings without an update chip', async () => {
  const feed = await startReleaseFeed({
    version: '99.0.0',
    executableName: process.platform === 'win32' ? 'electron.exe' : 'electron',
    mode: 'error'
  })
  const session = await launch({ env: { WEBYOU_UPDATER_FEED: feed.latestUrl } })
  try {
    const { page } = session
    await expect.poll(() => feed.requests.filter((url) => url === '/latest')).toHaveLength(1)
    await expect(page.locator('.updater-chip')).toHaveCount(0)
    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Settings' })
    await expect(dialog).toBeVisible()
    await expect(dialog.getByRole('alert')).toContainText(
      'Could not reach GitHub to check for updates.'
    )
  } finally {
    await session?.app.close().catch(() => undefined)
    await feed.close()
    await fs.rm(session.dataDir, { recursive: true, force: true }).catch(() => undefined)
    await fs.rm(session.projectsDir, { recursive: true, force: true }).catch(() => undefined)
  }
})

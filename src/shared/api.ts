import type {
  AppInfo,
  CreateProjectResult,
  FileNode,
  FileReadResult,
  FileTreeResult,
  FileWriteResult,
  FsChangedEvent,
  LintResult,
  PhpRuntimeInstallResult,
  Problem,
  ProjectInfo,
  RecentProject,
  ServerLogEvent,
  ServerStatus,
  Settings,
  TemplateId,
  TextEditAction,
  Language,
  UpdaterState
} from './types'

export interface CreateProjectInput {
  templateId: TemplateId
  parentDirectory: string
  name: string
  language: Language
}

/**
 * Snapshot captured by the preload so the first React render can paint the
 * active theme before any asynchronous IPC request finishes.
 */
export interface StartupState {
  settings: Settings
  systemAccent: string | null
}

export interface WriteFileInput {
  path: string
  content: string
  eol: 'lf' | 'crlf'
  /** Expected on-disk mtime; a mismatch means the file changed outside WebYou. */
  expectedMtime?: number
  /**
   * Recreate a file that was deleted externally. Only set from an explicit
   * "save file" action, never from autosave.
   */
  createMissing?: boolean
}

export interface CopyIntoProjectInput {
  source: string
  targetDirectory?: string
}

export type Unsubscribe = () => void

/**
 * The complete surface the renderer can touch. Implemented in the preload via
 * `contextBridge`; the renderer never sees `ipcRenderer` itself.
 */
export interface WebYouApi {
  app: {
    info(): Promise<AppInfo>
    /** Main asks the renderer to flush pending saves before the window closes. */
    onFlushRequest(callback: (token: number) => void): Unsubscribe
    flushDone(result: { token: number; failed: number }): void
  }
  settings: {
    get(): Promise<Settings>
    set(patch: Partial<Settings>): Promise<Settings>
  }
  project: {
    openDialog(): Promise<ProjectInfo | null>
    openPath(path: string): Promise<ProjectInfo>
    pickFolder(): Promise<string | null>
    createFromTemplate(input: CreateProjectInput): Promise<CreateProjectResult>
    close(): Promise<void>
    recent(): Promise<RecentProject[]>
    removeRecent(path: string): Promise<RecentProject[]>
    onChanged(callback: (event: FsChangedEvent) => void): Unsubscribe
  }
  fs: {
    tree(): Promise<FileTreeResult>
    read(path: string): Promise<FileReadResult>
    write(input: WriteFileInput): Promise<FileWriteResult>
    create(input: { parent: string; name: string; kind: 'file' | 'directory' }): Promise<FileNode>
    rename(input: { path: string; newName: string }): Promise<FileNode>
    remove(path: string): Promise<void>
    reveal(path: string): Promise<void>
    copyIntoProject(input: CopyIntoProjectInput): Promise<{ absolute: string; relative: string }>
    pickImage(targetDirectory?: string): Promise<string | null>
  }
  server: {
    start(): Promise<ServerStatus>
    stop(): Promise<ServerStatus>
    status(): Promise<ServerStatus>
    onStatusChanged(callback: (status: ServerStatus) => void): Unsubscribe
    onLog(callback: (event: ServerLogEvent) => void): Unsubscribe
    onProblems(callback: (problems: Problem[]) => void): Unsubscribe
  }
  php: {
    /** Install the bundled Microsoft Visual C++ runtime as a last resort. */
    installRuntime(): Promise<PhpRuntimeInstallResult>
  }
  updater: {
    state(): Promise<UpdaterState>
    /** Check GitHub Releases now; respects the update settings. */
    check(): Promise<UpdaterState>
    /** Download, verify, and stage the available update. */
    install(): Promise<UpdaterState>
    /** Flush, replace the app files, and restart WebYou. */
    restart(): Promise<{ status: 'cancelled' | 'started' }>
    onStateChanged(callback: (state: UpdaterState) => void): Unsubscribe
  }
  lint: {
    php(path: string): Promise<LintResult>
    html(input: { path: string; content: string }): Promise<Problem[]>
  }
  shell: {
    openExternal(url: string): Promise<void>
    showItem(path: string): Promise<void>
  }
  ui: {
    setTitleBarColors(colors: { color: string; symbolColor: string }): void
    /** Startup snapshot used to apply the saved palette before the first paint. */
    startup(): StartupState | null
    /** Current system accent color as `#rrggbb`, or null when unavailable. */
    accentColor(): Promise<string | null>
    /** Run a native editing command on the focused element. */
    edit(action: TextEditAction): Promise<void>
    /** Whether the clipboard currently holds text, without exposing its contents. */
    clipboardState(): Promise<{ hasText: boolean }>
    onSystemThemeChanged(callback: (dark: boolean) => void): Unsubscribe
    onAccentColorChanged(callback: (color: string | null) => void): Unsubscribe
    onMaximized(callback: (maximized: boolean) => void): Unsubscribe
  }
}

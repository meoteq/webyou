import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import {
  defaultWindowState,
  sanitizeWindowState,
  type WindowSize,
  type WindowState
} from '@shared/window-state'
import { resolveDataDir } from './settings'

const WINDOW_STATE_FILE = 'window-state.json'

let temporaryCounter = 0
let dataDirectory: string | null = null

/** Loads the last normal size and maximized flag; null means first launch. */
export async function loadWindowState(maxSize?: WindowSize): Promise<WindowState | null> {
  try {
    dataDirectory = await resolveDataDir()
    const text = await fsp.readFile(path.join(dataDirectory, WINDOW_STATE_FILE), 'utf8')
    return sanitizeWindowState(JSON.parse(text) as unknown, maxSize)
  } catch {
    return null
  }
}

/**
 * Atomically persists window geometry. This is synchronous so the final state
 * is on disk before the window is destroyed during shutdown or app.quit().
 */
export function saveWindowState(state: WindowState): WindowState | null {
  if (!dataDirectory) return null
  const clean = sanitizeWindowState(state) ?? defaultWindowState()
  const file = path.join(dataDirectory, WINDOW_STATE_FILE)
  const temporary = `${file}.${process.pid}.${Date.now()}.${++temporaryCounter}.tmp`
  try {
    fs.mkdirSync(dataDirectory, { recursive: true })
    fs.writeFileSync(temporary, JSON.stringify(clean, null, 2), 'utf8')
    fs.renameSync(temporary, file)
    return clean
  } catch {
    try {
      fs.unlinkSync(temporary)
    } catch {
      // Ignore cleanup errors; the previous state file remains intact.
    }
    return null
  }
}

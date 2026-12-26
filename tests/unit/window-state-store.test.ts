import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  app: {
    isPackaged: false,
    getAppPath: () => process.cwd(),
    getLocale: () => 'en-US',
    getPath: () => os.tmpdir()
  },
  screen: {
    getPrimaryDisplay: () => ({ scaleFactor: 1 })
  }
}))

import { loadWindowState, saveWindowState } from '../../src/main/window-state'

let dataDir = ''

beforeAll(async () => {
  dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'webyou-window-state-'))
  process.env.WEBYOU_DATA_DIR = dataDir
})

afterAll(async () => {
  delete process.env.WEBYOU_DATA_DIR
  await fs.rm(dataDir, { recursive: true, force: true })
})

describe('window state store persistence', () => {
  it('returns null before any state has been saved and round-trips geometry', async () => {
    await expect(loadWindowState()).resolves.toBeNull()

    saveWindowState({ width: 1180, height: 760, maximized: true })
    await expect(loadWindowState()).resolves.toEqual({
      width: 1180,
      height: 760,
      maximized: true
    })
    await expect(loadWindowState({ width: 1000, height: 700 })).resolves.toEqual({
      width: 1000,
      height: 700,
      maximized: true
    })
  })

  it('falls back to first launch when the saved file is corrupt', async () => {
    await fs.writeFile(path.join(dataDir, 'window-state.json'), '{bad json', 'utf8')
    await expect(loadWindowState()).resolves.toBeNull()
  })
})

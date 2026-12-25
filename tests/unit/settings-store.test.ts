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
  }
}))

import { getSettings, setSettings } from '../../src/main/settings'

let dataDir = ''

beforeAll(async () => {
  dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'webyou-settings-store-'))
  process.env.WEBYOU_DATA_DIR = dataDir
})

afterAll(async () => {
  delete process.env.WEBYOU_DATA_DIR
  await fs.rm(dataDir, { recursive: true, force: true })
})

describe('settings store persistence', () => {
  it('serializes rapid concurrent updates without losing fields or failing writes', async () => {
    const colors = Array.from({ length: 24 }, (_, index) => {
      const channel = (index * 10).toString(16).padStart(2, '0')
      return `#${channel}${channel}${channel}`
    })
    const patches = [
      ...colors.map((accentColor) => ({ accentColor })),
      { fontSize: 21 },
      { borders: true },
      { wordWrap: false }
    ]

    await expect(Promise.all(patches.map((patch) => setSettings(patch)))).resolves.toHaveLength(
      patches.length
    )

    await expect(getSettings()).resolves.toMatchObject({
      accentColor: colors.at(-1),
      fontSize: 21,
      borders: true,
      wordWrap: false
    })
    await expect(fs.readdir(dataDir)).resolves.not.toContainEqual(expect.stringMatching(/\.tmp$/))
  })
})

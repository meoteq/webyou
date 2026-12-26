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
    getPrimaryDisplay: () => ({ scaleFactor: 1.25 })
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

  it('defaults to the system scale and migrates legacy relative scale values', async () => {
    const file = path.join(dataDir, 'settings.json')
    await fs.rm(file, { force: true })
    await expect(getSettings()).resolves.toMatchObject({ appScale: 125 })

    await fs.writeFile(file, JSON.stringify({ appScale: 80 }), 'utf8')
    await expect(getSettings()).resolves.toMatchObject({ appScale: 100 })

    await setSettings({ fontSize: 16 })
    const stored = JSON.parse(await fs.readFile(file, 'utf8')) as {
      appScale: number
      appScaleVersion: number
    }
    expect(stored.appScale).toBe(100)
    expect(stored.appScaleVersion).toBe(2)

    await fs.writeFile(
      file,
      JSON.stringify({ appScale: 110, appScaleVersion: 2 }),
      'utf8'
    )
    await expect(getSettings()).resolves.toMatchObject({ appScale: 110 })
  })
})

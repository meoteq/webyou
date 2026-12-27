import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const hooks = vi.hoisted(() => ({
  afterTempWrite: null as null | (() => Promise<void>),
  failTempRename: false,
  failCopy: false
}))

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>()
  const wrapped = {
    ...actual,
    writeFile: async (...args: Parameters<typeof actual.writeFile>) => {
      const result = await actual.writeFile(...args)
      const target = args[0]
      if (typeof target === 'string' && target.endsWith('.tmp')) {
        const hook = hooks.afterTempWrite
        hooks.afterTempWrite = null
        if (hook) await hook()
      }
      return result
    },
    rename: async (...args: Parameters<typeof actual.rename>) => {
      const source = args[0]
      if (typeof source === 'string' && source.endsWith('.tmp') && hooks.failTempRename) {
        const error = new Error('EACCES: permission denied') as NodeJS.ErrnoException
        error.code = 'EACCES'
        throw error
      }
      return actual.rename(...args)
    },
    cp: async (...args: Parameters<typeof actual.cp>) => {
      if (hooks.failCopy) {
        const error = new Error('EIO: i/o error') as NodeJS.ErrnoException
        error.code = 'EIO'
        throw error
      }
      return actual.cp(...args)
    }
  }
  return { ...actual, default: wrapped }
})

vi.mock('electron', () => ({
  app: {
    isPackaged: false,
    getAppPath: () => process.cwd(),
    getLocale: () => 'en-US',
    getPath: () => os.tmpdir()
  },
  shell: {
    trashItem: vi.fn(async () => undefined),
    showItemInFolder: vi.fn()
  }
}))

import { createProjectFromTemplate, ProjectManager } from '../../src/main/project'

let tempBase = ''

beforeAll(async () => {
  tempBase = await fs.mkdtemp(path.join(os.tmpdir(), 'webyou-write-'))
})

afterAll(async () => {
  if (tempBase) await fs.rm(tempBase, { recursive: true, force: true })
})

beforeEach(() => {
  hooks.afterTempWrite = null
  hooks.failTempRename = false
  hooks.failCopy = false
})

async function makeProject(): Promise<{ root: string; manager: ProjectManager }> {
  const root = await fs.mkdtemp(path.join(tempBase, 'write-'))
  const manager = new ProjectManager(() => undefined)
  await manager.open(root)
  return { root, manager }
}

async function bumpMtime(target: string, mtimeMs: number): Promise<void> {
  const date = new Date(mtimeMs)
  await fs.utimes(target, date, date)
}

describe('ProjectManager.write', () => {
  it('rejects an external edit between the initial check and the final rename', async () => {
    const { root, manager } = await makeProject()
    try {
      const target = path.join(root, 'index.html')
      await fs.writeFile(target, 'initial', 'utf8')
      const initial = await fs.stat(target)
      hooks.afterTempWrite = async () => {
        await fs.writeFile(target, 'external', 'utf8')
        await bumpMtime(target, initial.mtimeMs + 5000)
      }

      await expect(
        manager.write('index.html', 'local', 'lf', initial.mtimeMs)
      ).rejects.toMatchObject({ code: 'FILE_CHANGED' })
      await expect(fs.readFile(target, 'utf8')).resolves.toBe('external')
      expect((await fs.readdir(root)).filter((name) => name.endsWith('.tmp'))).toEqual([])
    } finally {
      await manager.close()
    }
  })

  it('checks the original mtime when no expectedMtime is supplied', async () => {
    const { root, manager } = await makeProject()
    try {
      const target = path.join(root, 'index.html')
      await fs.writeFile(target, 'initial', 'utf8')
      const initial = await fs.stat(target)
      hooks.afterTempWrite = async () => {
        await fs.writeFile(target, 'external', 'utf8')
        await bumpMtime(target, initial.mtimeMs + 5000)
      }

      await expect(manager.write('index.html', 'local', 'lf')).rejects.toMatchObject({
        code: 'FILE_CHANGED'
      })
      await expect(fs.readFile(target, 'utf8')).resolves.toBe('external')
    } finally {
      await manager.close()
    }
  })

  it('still restores an explicitly missing file with createMissing', async () => {
    const { root, manager } = await makeProject()
    try {
      const result = await manager.write('restored.html', 'restored', 'lf', undefined, true)
      await expect(fs.readFile(result.path, 'utf8')).resolves.toBe('restored')
    } finally {
      await manager.close()
    }
  })

  it('surfaces a rename failure without overwriting the original file', async () => {
    const { root, manager } = await makeProject()
    try {
      const target = path.join(root, 'index.html')
      await fs.writeFile(target, 'original', 'utf8')
      hooks.failTempRename = true

      await expect(manager.write('index.html', 'replacement', 'lf')).rejects.toMatchObject({
        code: 'EACCES'
      })
      await expect(fs.readFile(target, 'utf8')).resolves.toBe('original')
      expect((await fs.readdir(root)).filter((name) => name.endsWith('.tmp'))).toEqual([])
    } finally {
      await manager.close()
    }
  })
})

describe('createProjectFromTemplate', () => {
  it('removes the partial folder after a copy failure and allows retrying', async () => {
    const parent = await fs.mkdtemp(path.join(tempBase, 'template-'))
    hooks.failCopy = true
    await expect(
      createProjectFromTemplate('blank', parent, 'broken-site', 'en')
    ).rejects.toMatchObject({ code: 'EIO' })
    await expect(fs.stat(path.join(parent, 'broken-site'))).rejects.toMatchObject({
      code: 'ENOENT'
    })

    hooks.failCopy = false
    const created = await createProjectFromTemplate('blank', parent, 'broken-site', 'en')
    expect(created.name).toBe('broken-site')
    await expect(fs.readFile(path.join(created.root, 'index.html'), 'utf8')).resolves.toContain(
      '<!doctype html>'
    )
  })
})

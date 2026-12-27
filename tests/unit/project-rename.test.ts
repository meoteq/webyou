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
  shell: {
    trashItem: vi.fn(async () => undefined),
    showItemInFolder: vi.fn()
  }
}))

import { ProjectManager } from '../../src/main/project'

let tempBase = ''

beforeAll(async () => {
  tempBase = await fs.mkdtemp(path.join(os.tmpdir(), 'webyou-rename-'))
})

afterAll(async () => {
  if (tempBase) await fs.rm(tempBase, { recursive: true, force: true })
})

async function makeProject(): Promise<{ root: string; manager: ProjectManager }> {
  const root = await fs.mkdtemp(path.join(tempBase, 'case-'))
  const manager = new ProjectManager(() => undefined)
  await manager.open(root)
  return { root, manager }
}

describe('ProjectManager.rename', () => {
  it('keeps a distinct case-only sibling intact on Linux', async (context) => {
    if (process.platform !== 'linux') {
      context.skip()
      return
    }
    const { root, manager } = await makeProject()
    try {
      await fs.writeFile(path.join(root, 'Foo.html'), 'upper', 'utf8')
      await fs.writeFile(path.join(root, 'foo.html'), 'lower', 'utf8')

      await expect(manager.rename('foo.html', 'Foo.html')).rejects.toMatchObject({
        code: 'ALREADY_EXISTS'
      })
      await expect(manager.rename('Foo.html', 'foo.html')).rejects.toMatchObject({
        code: 'ALREADY_EXISTS'
      })

      await expect(fs.readFile(path.join(root, 'Foo.html'), 'utf8')).resolves.toBe('upper')
      await expect(fs.readFile(path.join(root, 'foo.html'), 'utf8')).resolves.toBe('lower')
      expect((await fs.readdir(root)).sort()).toEqual(['Foo.html', 'foo.html'])
    } finally {
      await manager.close()
    }
  })

  it('allows an ordinary rename to a different name', async () => {
    const { root, manager } = await makeProject()
    try {
      await fs.writeFile(path.join(root, 'foo.html'), 'lower', 'utf8')
      const node = await manager.rename('foo.html', 'Bar.html')
      expect(node.name).toBe('Bar.html')
      await expect(fs.readFile(path.join(root, 'Bar.html'), 'utf8')).resolves.toBe('lower')
      await expect(fs.stat(path.join(root, 'foo.html'))).rejects.toThrow()
    } finally {
      await manager.close()
    }
  })

  it('allows a case-only rename of a single file', async () => {
    const { root, manager } = await makeProject()
    try {
      await fs.writeFile(path.join(root, 'about.html'), 'content', 'utf8')
      const node = await manager.rename('about.html', 'ABOUT.html')
      expect(node.name).toBe('ABOUT.html')
      await expect(fs.readFile(path.join(root, 'ABOUT.html'), 'utf8')).resolves.toBe('content')
      if (process.platform === 'linux') {
        expect(await fs.readdir(root)).toEqual(['ABOUT.html'])
      }
    } finally {
      await manager.close()
    }
  })
})

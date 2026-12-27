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
  },
  shell: {
    trashItem: vi.fn(async () => undefined),
    showItemInFolder: vi.fn()
  }
}))

import { ProjectManager } from '../../src/main/project'
import { createStaticServer, lintPhpFile } from '../../src/main/php-server'

let tempBase = ''
let projectRoot = ''
let outsideDir = ''
let projectLink = ''
let symlinksAvailable = false

async function trySymlink(
  target: string,
  linkPath: string,
  kind: 'file' | 'dir'
): Promise<boolean> {
  try {
    const type = process.platform === 'win32' ? (kind === 'dir' ? 'junction' : 'file') : undefined
    await fs.symlink(target, linkPath, type)
    return true
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (process.platform === 'win32' && ['EPERM', 'EACCES', 'ENOTSUP', 'EINVAL'].includes(code ?? '')) {
      return false
    }
    throw error
  }
}

async function openManager(root = projectRoot): Promise<ProjectManager> {
  const manager = new ProjectManager(() => undefined)
  await manager.open(root)
  return manager
}

beforeAll(async () => {
  tempBase = await fs.mkdtemp(path.join(os.tmpdir(), 'webyou-symlink-'))
  projectRoot = path.join(tempBase, 'project')
  outsideDir = path.join(tempBase, 'outside')
  await fs.mkdir(projectRoot)
  await fs.mkdir(outsideDir)
  await fs.writeFile(path.join(projectRoot, 'real.txt'), 'project file', 'utf8')
  await fs.writeFile(path.join(projectRoot, 'index.html'), '<h1>Project</h1>', 'utf8')
  await fs.writeFile(path.join(outsideDir, 'secret.txt'), 'outside secret', 'utf8')
  await fs.writeFile(path.join(outsideDir, 'copy.txt'), 'copied in', 'utf8')

  symlinksAvailable = await trySymlink(
    path.join(outsideDir, 'secret.txt'),
    path.join(projectRoot, 'leak-file.txt'),
    'file'
  )
  if (symlinksAvailable) {
    const dirLink = await trySymlink(outsideDir, path.join(projectRoot, 'leak-dir'), 'dir')
    const insideLink = await trySymlink(
      path.join(projectRoot, 'real.txt'),
      path.join(projectRoot, 'inside-link.txt'),
      'file'
    )
    const danglingLink = await trySymlink(
      path.join(outsideDir, 'escaped.txt'),
      path.join(projectRoot, 'copy.txt'),
      'file'
    )
    projectLink = path.join(tempBase, 'project-link')
    const rootLink = await trySymlink(projectRoot, projectLink, 'dir')
    symlinksAvailable = dirLink && insideLink && danglingLink && rootLink
  }
})

afterAll(async () => {
  if (tempBase) await fs.rm(tempBase, { recursive: true, force: true })
})

describe('ProjectManager symlink containment', () => {
  it('rejects reading a symlink that resolves outside the project root', async (context) => {
    if (!symlinksAvailable) {
      context.skip()
      return
    }
    const manager = await openManager()
    try {
      await expect(manager.read('leak-file.txt')).rejects.toMatchObject({
        code: 'PATH_OUTSIDE_PROJECT'
      })
      await expect(
        lintPhpFile(projectRoot, path.join(projectRoot, 'leak-file.txt'))
      ).rejects.toMatchObject({ code: 'PATH_OUTSIDE_PROJECT' })
    } finally {
      await manager.close()
    }
  })

  it('rejects creating, writing, copying and removing through an outside directory link', async (context) => {
    if (!symlinksAvailable) {
      context.skip()
      return
    }
    const manager = await openManager()
    try {
      await expect(manager.create('leak-dir', 'created.txt', 'file')).rejects.toMatchObject({
        code: 'PATH_OUTSIDE_PROJECT'
      })
      await expect(
        manager.write('leak-dir/created.txt', 'bad', 'lf', undefined, true)
      ).rejects.toMatchObject({ code: 'PATH_OUTSIDE_PROJECT' })
      await expect(
        manager.copyIntoProject(path.join(outsideDir, 'copy.txt'), 'leak-dir')
      ).rejects.toMatchObject({ code: 'PATH_OUTSIDE_PROJECT' })
      await expect(manager.remove('leak-dir/created.txt')).rejects.toMatchObject({
        code: 'PATH_OUTSIDE_PROJECT'
      })
      await expect(fs.stat(path.join(outsideDir, 'created.txt'))).rejects.toThrow()
    } finally {
      await manager.close()
    }
  })

  it('allows links that stay inside the project and normal files', async (context) => {
    if (!symlinksAvailable) {
      context.skip()
      return
    }
    const manager = await openManager()
    try {
      await expect(manager.read('inside-link.txt')).resolves.toMatchObject({
        content: 'project file',
        binary: false
      })
      await expect(manager.read('real.txt')).resolves.toMatchObject({ content: 'project file' })
      await expect(manager.write('new.txt', 'hello', 'lf')).rejects.toMatchObject({
        code: 'NOT_A_FILE'
      })
      const created = await manager.create('', 'new.txt', 'file')
      await expect(manager.write('new.txt', 'hello', 'lf')).resolves.toMatchObject({
        path: created.path
      })
      await expect(manager.read('new.txt')).resolves.toMatchObject({ content: 'hello' })
      await manager.create('', 'inside-copy', 'directory')
      await expect(
        manager.copyIntoProject(path.join(outsideDir, 'copy.txt'), 'inside-copy')
      ).resolves.toMatchObject({ relative: 'inside-copy/copy.txt' })
    } finally {
      await manager.close()
    }
  })

  it('never follows a dangling symlink in the target name when copying', async (context) => {
    if (!symlinksAvailable) {
      context.skip()
      return
    }
    const manager = await openManager()
    try {
      const copied = await manager.copyIntoProject(path.join(outsideDir, 'copy.txt'), '')
      expect(copied.relative).toBe('copy-2.txt')
      await expect(fs.readFile(copied.absolute, 'utf8')).resolves.toBe('copied in')
      await expect(fs.stat(path.join(outsideDir, 'escaped.txt'))).rejects.toThrow()
      const link = await fs.lstat(path.join(projectRoot, 'copy.txt'))
      expect(link.isSymbolicLink()).toBe(true)
      await expect(
        manager.write('copy.txt', 'escaped write', 'lf', undefined, true)
      ).rejects.toMatchObject({ code: 'PATH_OUTSIDE_PROJECT' })
      await expect(fs.stat(path.join(outsideDir, 'escaped.txt'))).rejects.toThrow()
    } finally {
      await manager.close()
    }
  })

  it('keeps working when the project root itself is opened through a symlink', async (context) => {
    if (!symlinksAvailable) {
      context.skip()
      return
    }
    const manager = await openManager(projectLink)
    try {
      await expect(manager.read('real.txt')).resolves.toMatchObject({ content: 'project file' })
      await expect(manager.read('leak-file.txt')).rejects.toMatchObject({
        code: 'PATH_OUTSIDE_PROJECT'
      })
    } finally {
      await manager.close()
    }
  })
})

describe('static fallback server symlink containment', () => {
  it('serves project files with no-store and without wildcard CORS', async () => {
    const { server, port } = await createStaticServer(projectRoot)
    try {
      const response = await fetch(`http://127.0.0.1:${port}/index.html`)
      expect(response.status).toBe(200)
      expect(response.headers.get('access-control-allow-origin')).toBeNull()
      expect(response.headers.get('cache-control')).toBe('no-store')
      await expect(response.text()).resolves.toBe('<h1>Project</h1>')
    } finally {
      await server.close()
    }
  })

  it('returns 404 for requests resolving through an outside symlink', async (context) => {
    if (!symlinksAvailable) {
      context.skip()
      return
    }
    const { server, port } = await createStaticServer(projectRoot)
    try {
      const file = await fetch(`http://127.0.0.1:${port}/leak-file.txt`)
      expect(file.status).toBe(404)
      await expect(file.text()).resolves.not.toContain('outside secret')

      const directoryFile = await fetch(`http://127.0.0.1:${port}/leak-dir/secret.txt`)
      expect(directoryFile.status).toBe(404)
      await expect(directoryFile.text()).resolves.not.toContain('outside secret')
    } finally {
      await server.close()
    }
  })
})

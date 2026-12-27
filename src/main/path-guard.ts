import fs from 'node:fs/promises'
import path from 'node:path'
import { isInside, isInsideOrEqual } from '@shared/paths'

/**
 * True when `candidate` resolves inside the project's real root. Missing paths
 * check their nearest existing ancestor; a dangling symlink is rejected.
 */
export async function isInsideRealRoot(
  root: string,
  candidate: string,
  allowRoot = false
): Promise<boolean> {
  try {
    const realRoot = await fs.realpath(root)
    let probe = candidate
    for (;;) {
      const entry = await fs.lstat(probe).catch(() => null)
      if (entry) {
        const real = await fs.realpath(probe)
        return probe === candidate && !allowRoot
          ? isInside(realRoot, real)
          : isInsideOrEqual(realRoot, real)
      }
      const parent = path.dirname(probe)
      if (parent === probe) return false
      probe = parent
    }
  } catch {
    return false
  }
}

/** Throw PATH_OUTSIDE_PROJECT when symlinks take `candidate` outside the real root. */
export async function assertRealPathInside(
  root: string,
  candidate: string,
  allowRoot = false
): Promise<void> {
  if (await isInsideRealRoot(root, candidate, allowRoot)) return
  const error = new Error('PATH_OUTSIDE_PROJECT') as NodeJS.ErrnoException
  error.code = 'PATH_OUTSIDE_PROJECT'
  throw error
}

import { describe, expect, it } from 'vitest'
import {
  canApplyExternalReload,
  canCheckExternalConflict,
  type ReloadableTab
} from '../../src/renderer/src/state/external-reload'

const snapshot = { saved: 'old disk text', mtime: 1000 }
const cleanTab: ReloadableTab = {
  content: 'old disk text',
  saved: 'old disk text',
  mtime: 1000
}

describe('external reload decisions', () => {
  it('applies a disk read to a tab that stayed clean', () => {
    expect(canApplyExternalReload({ ...cleanTab }, snapshot)).toBe(true)
  })

  it('discards a disk read when the user typed while it was in flight', () => {
    const typed = { ...cleanTab, content: 'typing in progress' }
    expect(canApplyExternalReload(typed, snapshot)).toBe(false)
  })

  it('discards a disk read when autosave changed the tab while it was in flight', () => {
    const savedMeanwhile = {
      ...cleanTab,
      content: 'new text',
      saved: 'new text',
      mtime: 2000
    }
    expect(canApplyExternalReload(savedMeanwhile, snapshot)).toBe(false)
    expect(canApplyExternalReload({ ...cleanTab, mtime: 2000 }, snapshot)).toBe(false)
  })

  it('discards a disk read when the tab was closed', () => {
    expect(canApplyExternalReload(undefined, snapshot)).toBe(false)
  })

  it('checks a still-dirty tab for a conflict only from the same snapshot', () => {
    expect(
      canCheckExternalConflict({ ...cleanTab, content: 'local edits' }, snapshot)
    ).toBe(true)
    expect(
      canCheckExternalConflict(
        { ...cleanTab, content: 'local edits', saved: 'local edits', mtime: 2000 },
        snapshot
      )
    ).toBe(false)
    expect(
      canCheckExternalConflict(
        { ...cleanTab, content: 'more edits', saved: 'autosaved text' },
        snapshot
      )
    ).toBe(false)
    expect(canCheckExternalConflict({ ...cleanTab, mtime: 2000 }, snapshot)).toBe(false)
    expect(canCheckExternalConflict(undefined, snapshot)).toBe(false)
  })
})

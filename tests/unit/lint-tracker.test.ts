import { describe, expect, it } from 'vitest'
import { LintTracker, runLatestLint } from '../../src/renderer/src/state/lint-tracker'

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

describe('lint tracker', () => {
  it('ignores an older response that finishes after a newer request', async () => {
    const tracker = new LintTracker()
    const first = deferred<string[]>()
    const second = deferred<string[]>()
    const applied: string[][] = []

    const firstRun = runLatestLint(
      tracker,
      '/site/index.php',
      () => first.promise,
      () => true,
      (value) => applied.push(value)
    )
    const secondRun = runLatestLint(
      tracker,
      '/site/index.php',
      () => second.promise,
      () => true,
      (value) => applied.push(value)
    )

    second.resolve(['new problem'])
    await secondRun
    first.resolve(['old problem'])
    await firstRun

    expect(applied).toEqual([['new problem']])
  })

  it('drops in-flight results after a rename, deletion, close, or external reload', async () => {
    const tracker = new LintTracker()
    const pending = deferred<string[]>()
    const applied: string[][] = []

    const run = runLatestLint(
      tracker,
      '/site/index.php',
      () => pending.promise,
      () => true,
      (value) => applied.push(value)
    )
    tracker.invalidate('/site/index.php')
    pending.resolve(['stale problem'])
    await run

    expect(applied).toEqual([])
  })

  it('drops a result when the tab no longer exists at the same relative path', async () => {
    const tracker = new LintTracker()
    const pending = deferred<string[]>()
    const applied: string[][] = []
    let openAtSameRelative = true

    const run = runLatestLint(
      tracker,
      '/site/index.php',
      () => pending.promise,
      () => openAtSameRelative,
      (value) => applied.push(value)
    )
    openAtSameRelative = false
    pending.resolve(['renamed problem'])
    await run

    expect(applied).toEqual([])
  })
})

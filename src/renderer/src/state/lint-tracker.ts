/** Tracks the newest lint request per file so older responses can be ignored. */
export class LintTracker {
  private versions = new Map<string, number>()

  begin(key: string): number {
    const version = (this.versions.get(key) ?? 0) + 1
    this.versions.set(key, version)
    return version
  }

  invalidate(key: string): void {
    this.versions.set(key, (this.versions.get(key) ?? 0) + 1)
  }

  isLatest(key: string, version: number): boolean {
    return this.versions.get(key) === version
  }

  clear(): void {
    this.versions.clear()
  }
}

/**
 * Runs a lint request only if it is still the newest one for `key` and the tab
 * is still open at the same relative path when the response arrives.
 */
export async function runLatestLint<T>(
  tracker: LintTracker,
  key: string,
  request: () => Promise<T>,
  isStillCurrent: () => boolean,
  apply: (value: T) => void
): Promise<void> {
  const version = tracker.begin(key)
  try {
    const value = await request()
    if (!tracker.isLatest(key, version) || !isStillCurrent()) return
    apply(value)
  } catch {
    // Linting is best-effort; editing and saving must keep working.
  }
}

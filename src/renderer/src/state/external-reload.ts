export interface ReloadSnapshot {
  saved: string
  mtime: number
}

export interface ReloadableTab extends ReloadSnapshot {
  content: string
}

/**
 * A clean tab can take the disk read only if nothing changed while the read
 * was in flight (typing, autosave, close, or reload).
 */
export function canApplyExternalReload(
  current: ReloadableTab | undefined,
  snapshot: ReloadSnapshot
): boolean {
  if (!current) return false
  return (
    current.content === current.saved &&
    current.saved === snapshot.saved &&
    Math.abs(current.mtime - snapshot.mtime) <= 1
  )
}

/** A dirty tab may still be checked for a conflict only if it was not saved meanwhile. */
export function canCheckExternalConflict(
  current: ReloadableTab | undefined,
  snapshot: ReloadSnapshot
): boolean {
  if (!current) return false
  return (
    current.content !== current.saved &&
    current.saved === snapshot.saved &&
    Math.abs(current.mtime - snapshot.mtime) <= 1
  )
}

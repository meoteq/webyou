/**
 * Split-view geometry for the workspace: the editor column and the preview
 * share one horizontal container.
 *
 * `splitRatio` is the editor's share of that container (0..1); whatever is
 * left belongs to the preview. A small ratio therefore means a wide preview,
 * and the editor may be collapsed to zero so the preview can take everything.
 */

export const DEFAULT_SPLIT_RATIO = 0.52

/** Default width of the desktop files pane in pixels. */
export const DEFAULT_TREE_WIDTH = 288

/** The files pane never becomes narrower than this. */
export const MIN_TREE_WIDTH = 240

/** The files pane never becomes wider than this. */
export const MAX_TREE_WIDTH = 520

/** Splitter width plus the two flex gaps that sit beside the files pane. */
export const TREE_SPLITTER_RESERVE = 40

/** The editor/preview split keeps at least this much width next to the tree. */
export const MIN_WORKSPACE_PANES_WIDTH = 360

/**
 * Workspace window size classes. Breakpoints are tied to the content minimums
 * of the desktop layout, not to device labels. Below 1040px the files tree can
 * no longer sit beside a readable 320px editor and 220px preview at the
 * default split, so it moves into a supporting drawer. Below 1180px the window
 * is medium (the start screen hero stacks and the project path hides).
 */
export const COMPACT_MAX_WIDTH = 1039
export const MEDIUM_MAX_WIDTH = 1179

export type WindowClass = 'compact' | 'medium' | 'expanded'

/** Classifies a window width into compact, medium, or expanded. */
export function windowClassFor(width: number): WindowClass {
  if (!Number.isFinite(width) || width <= 0) return 'expanded'
  if (width <= COMPACT_MAX_WIDTH) return 'compact'
  if (width <= MEDIUM_MAX_WIDTH) return 'medium'
  return 'expanded'
}

/** The preview never becomes narrower than this. */
export const MIN_PREVIEW_WIDTH = 220

/**
 * The editor is either wide enough to read or collapsed to zero. Anything in
 * between would clip the tab strip and the gutter, so the splitter snaps.
 */
export const MIN_EDITOR_WIDTH = 320

/** Below this editor width the column is collapsed instead of squeezed. */
export const EDITOR_HIDE_WIDTH = MIN_EDITOR_WIDTH

export interface SplitRatioLimits {
  /** Smallest editor share — the widest preview. */
  min: number
  /** Largest editor share — the narrowest preview. */
  max: number
}

/** Clamps a ratio into 0..1 without knowing the container width. */
export function clampRatio(ratio: number): number {
  if (!Number.isFinite(ratio)) return DEFAULT_SPLIT_RATIO
  return Math.min(1, Math.max(0, ratio))
}

/**
 * Pixel-aware bounds for the editor share.
 *
 * The lower bound is zero: the editor can be collapsed completely so the
 * preview reaches the full width. The upper bound keeps the preview usable.
 */
export function splitRatioLimits(containerWidth: number): SplitRatioLimits {
  if (!Number.isFinite(containerWidth) || containerWidth <= 0) {
    return { min: 0, max: 1 }
  }
  return { min: 0, max: Math.max(0, 1 - MIN_PREVIEW_WIDTH / containerWidth) }
}

/** Clamps a ratio so the preview keeps its minimum width. */
export function clampSplitRatio(ratio: number, containerWidth: number): number {
  const limits = splitRatioLimits(containerWidth)
  return Math.min(limits.max, Math.max(limits.min, clampRatio(ratio)))
}

/**
 * Snaps a ratio to a readable editor width: a drag that would leave the editor
 * narrower than `MIN_EDITOR_WIDTH` collapses it to zero instead. Without the
 * snap the column would sit at an unusable 100–319 px, clipping its children.
 */
export function snapSplitRatio(ratio: number, containerWidth: number): number {
  const clamped = clampSplitRatio(ratio, containerWidth)
  if (!Number.isFinite(containerWidth) || containerWidth <= 0) return clamped
  if (clamped > 0 && clamped * containerWidth < MIN_EDITOR_WIDTH) return 0
  return clamped
}

/**
 * True when the editor would be too narrow to read, in which case the column
 * collapses and the preview gets the whole container.
 */
export function isEditorCollapsed(ratio: number, containerWidth: number): boolean {
  if (!Number.isFinite(containerWidth) || containerWidth <= 0) return false
  return clampRatio(ratio) * containerWidth < MIN_EDITOR_WIDTH
}

export interface TreeWidthLimits {
  min: number
  max: number
}

/**
 * Pixel bounds for the files pane. The maximum leaves enough room for the
 * editor/preview split and the splitter gap next to the tree.
 */
export function treeWidthLimits(containerWidth: number): TreeWidthLimits {
  if (!Number.isFinite(containerWidth) || containerWidth <= 0) {
    return { min: MIN_TREE_WIDTH, max: MAX_TREE_WIDTH }
  }
  const available =
    containerWidth - TREE_SPLITTER_RESERVE - MIN_WORKSPACE_PANES_WIDTH
  return {
    min: MIN_TREE_WIDTH,
    max: Math.max(MIN_TREE_WIDTH, Math.min(MAX_TREE_WIDTH, available))
  }
}

/** Clamps a files-pane width into the current container's pixel bounds. */
export function clampTreeWidth(width: number, containerWidth: number): number {
  if (!Number.isFinite(width)) return DEFAULT_TREE_WIDTH
  const limits = treeWidthLimits(containerWidth)
  return Math.round(Math.min(limits.max, Math.max(limits.min, width)))
}

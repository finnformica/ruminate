// Ported from diagram-ui's docs-site bundle (module 64000). See README.md.
import type { Anchor, AnchorValue, ResolvedAnchor } from "../types"

// { start: 0, center: 0.5, end: 1 }: AnchorValue keywords as fractions
const ANCHOR_KEYWORD_VALUES: Record<string, number> = {
  start: 0,
  center: 0.5,
  end: 1,
}

// anchorValueOf(value: AnchorValue): the number itself or the keyword's fraction (0 for an unknown keyword)
function anchorValueOf(value: AnchorValue): number {
  return typeof value === "number" ? value : (ANCHOR_KEYWORD_VALUES[value] ?? 0)
}

// resolveAnchor(anchor): { x, y } as numbers, keeping offsetX / offsetY only when set (export v)
export function resolveAnchor(anchor: Anchor): ResolvedAnchor {
  const resolved: ResolvedAnchor = {
    x: anchorValueOf(anchor.x),
    y: anchorValueOf(anchor.y),
  }
  if (anchor.offsetX) resolved.offsetX = anchor.offsetX
  if (anchor.offsetY) resolved.offsetY = anchor.offsetY
  return resolved
}

// anchorsEqual(a, b): same x, y and offsets (missing offsets count as 0); identity when either is missing (export u)
export function anchorsEqual(
  left: Anchor | ResolvedAnchor | null | undefined,
  right: Anchor | ResolvedAnchor | null | undefined,
): boolean {
  if (left && right) {
    return (
      left.x === right.x &&
      left.y === right.y &&
      (left.offsetX ?? 0) === (right.offsetX ?? 0) &&
      (left.offsetY ?? 0) === (right.offsetY ?? 0)
    )
  }
  return left === right
}

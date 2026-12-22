// Ported from diagram-ui's docs-site bundle (module 1668). See README.md.
import { edgeEndIds, edgeWithEnds, endPairsEqual, type EdgeEndPair } from "./edge-end-refs"
import { translatePathPoints } from "../engine/path-interpolation"
import type { Engine } from "../engine/types"
import { isPointEnd } from "../paths/path-data"
import type { EdgeContentSide, EdgeId, Point } from "../types"

type Store = Engine["store"]
type EdgeRecord = NonNullable<ReturnType<Store["getEdge"]>>

// Arrow key to +1/-1 along an edge (content move)
export const ARROW_ALONG_SIGN: Partial<Record<string, 1 | -1>> = {
  ArrowRight: 1,
  ArrowDown: 1,
  ArrowLeft: -1,
  ArrowUp: -1,
}

// The order S cycles an EdgeContent's side through
export const CONTENT_SIDE_CYCLE: EdgeContentSide[] = ["on", "left", "right"]

// An alignment guide: the two points of a line, in diagram coordinates
export type GuideLine = [Point, Point]

// guide(a, b) collects lines, show() emits them to the editor's guide listeners (clearing when empty)
export function alignmentGuideCollector(listeners: Iterable<(lines: GuideLine[]) => void>): {
  guide(from: Point, to: Point): void
  show(visible?: boolean): void
} {
  let shown = false
  let collected: GuideLine[] = []
  return {
    guide: (from, to) => {
      collected.push([
        {
          x: from.x,
          y: from.y,
        },
        {
          x: to.x,
          y: to.y,
        },
      ])
    },
    show: (visible = true) => {
      const lines = visible ? collected : []
      collected = []
      if (lines.length !== 0 || shown) {
        shown = lines.length > 0
        for (const listener of listeners) listener(lines)
      }
    },
  }
}

// Sets or clears the edges store draft for an edge whose ends moved; returns whether a change is pending
export function draftEdgeWithEnds(
  engine: Pick<Engine, "store" | "edges">,
  edgeId: EdgeId,
  edge: EdgeRecord,
  ends: EdgeEndPair | null,
  shift?: Point | null,
): boolean {
  if (!ends || endPairsEqual(ends, edgeEndIds(edge))) {
    engine.edges.setDraft(edgeId, null)
    return ends !== null
  }
  const moved = edgeWithEnds(engine.store, edge, ends)
  if (moved) {
    engine.edges.setDraft(
      edgeId,
      shift ? translatePathPoints(moved.path, shift) : moved.path,
      moved,
    )
    return true
  }
  engine.edges.setDraft(edgeId, null)
  return false
}

// { from, to } points of an edge with moved point ends
export function movedEndPoints(
  engine: Pick<Engine, "edges">,
  edgeId: EdgeId,
  ends: EdgeEndPair,
): { from: Point; to: Point } | null {
  const geometry = engine.edges.get(edgeId)
  if (!geometry) return null
  const pointOf = (end: EdgeEndPair["from"], fallback: Point): Point =>
    isPointEnd(end)
      ? {
          x: end.x,
          y: end.y,
        }
      : fallback
  return {
    from: pointOf(ends.from, geometry.from.point),
    to: pointOf(ends.to, geometry.to.point),
  }
}

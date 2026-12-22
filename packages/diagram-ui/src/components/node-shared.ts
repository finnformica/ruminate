// Ported from diagram-ui's docs-site bundle (module 47814). See README.md.
import { useLayoutEffect } from "react"
import type { Engine } from "../engine/types"
import type { NodeId, Point, Rect, ShapeSpec } from "../types"

// A point to a CSS `translate` value ("Xpx Ypx"), used by Node and Group.
export function translateOf(point: Point): string {
  return `${point.x}px ${point.y}px`
}
// Linear interpolation a + (b - a) * t, used by Node's transition.
export const lerpNumber = (from: number, to: number, t: number): number => from + (to - from) * t
// Layout effect that calls store.sweepPorts(id) while the node/group is visible.
export function useSweepPorts(store: Engine["store"], id: NodeId, visible: boolean): void {
  useLayoutEffect(() => {
    if (visible) store.sweepPorts(id)
  }, [store, id, visible])
}
// { kind: "rect" }: the shape a Group registers in the store.
export const GROUP_RECT_SHAPE: ShapeSpec = {
  kind: "rect",
}
// True when the node is in the store but has no box yet (an empty group): its element is hidden.
export function isRegisteredWithoutBounds(
  store: Engine["store"],
  id: NodeId,
  bounds: Rect | null | undefined,
): boolean {
  return !bounds && undefined !== store.getNode(id)
}

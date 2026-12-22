// Ported from diagram-ui's docs-site bundle (module 1668). See README.md.
import { useLayoutEffect, useRef, type RefObject } from "react"
import {
  endIdsMatch,
  type AcceptResult,
  type ConnectEndRef,
  type ConnectResolution,
} from "./connect-targets"
import { anchorsEqual } from "../geometry/anchor"
import { isPointEnd } from "../paths/path-data"
import type { EdgeEnd, EdgeId, NodeId, ResolvedAnchor } from "../types"

// WeakMap from a ConnectHandle element to its fromAnchor
export const connectHandleAnchors = new WeakMap<Element, ResolvedAnchor>()

// What the connect gesture is over: the end it tried, whether canConnect accepted it and, when it did, the fixed end it was judged with and the end it was proposed as
export interface ConnectOverState {
  id: EdgeEnd
  anchor?: ResolvedAnchor
  accepted: boolean
  fixed?: ConnectEndRef
  /** A free end's node, when every end on that node was refused. */
  over?: NodeId
  /** The end as it was before the modifiers moved it. */
  proposed?: ConnectEndRef
}

// The over state of a resolved target (accepted or refused)
export const overStateOfTarget = (target: ConnectResolution): ConnectOverState => ({
  id: target.end.id,
  anchor: target.end.anchor,
  accepted: target.accepted,
  fixed: target.fixed,
  over: target.end.over,
  proposed: target.proposed,
})

// Merges an end with the accept result into an over state (rejected when null)
export function endWithResolution(
  end: ConnectEndRef,
  result: AcceptResult | null,
): ConnectOverState {
  if (!result) {
    return {
      ...end,
      accepted: false,
    }
  }
  const proposed = result.end === end ? undefined : end
  return {
    ...result.end,
    accepted: true,
    fixed: result.fixed,
    proposed,
  }
}

// Alt, Shift, Meta, Control
export const CONNECT_MODIFIER_KEYS = new Set(["Alt", "Shift", "Meta", "Control"])

// The end to try from an over state: its proposed end or { id, anchor, over }
export function proposedEndOf(state: ConnectOverState): ConnectEndRef {
  if (state.proposed) return state.proposed
  const end: ConnectEndRef = {
    id: state.id,
  }
  if (state.anchor) end.anchor = state.anchor
  if (state.over !== undefined) end.over = state.over
  return end
}

// from <-> to
export const oppositeEnd = (side: "from" | "to"): "from" | "to" => (side === "from" ? "to" : "from")

// A point end copied, any other end as is
export const copyPointEnd = (end: EdgeEnd): EdgeEnd =>
  isPointEnd(end)
    ? {
        x: end.x,
        y: end.y,
      }
    : end

// Two end refs have matching ids and equal anchors
export function endRefsEqual(
  left: ConnectEndRef | null | undefined,
  right: ConnectEndRef | null | undefined,
): boolean {
  return (
    left === right ||
    (!!left && !!right && endIdsMatch(left.id, right.id) && anchorsEqual(left.anchor, right.anchor))
  )
}

// End ref { id, anchor? } of an accepted over state, else null
export function acceptedEndRefOf(state: ConnectOverState | null | undefined): ConnectEndRef | null {
  if (!state?.accepted) return null
  return state.anchor
    ? {
        id: state.id,
        anchor: state.anchor,
      }
    : {
        id: state.id,
      }
}

// data-id of an element if it is inside the container
export function dataIdWithin(element: Element | null | undefined, container: Node): string | null {
  return element && container.contains(element) ? element.getAttribute("data-id") : null
}

// What the connection preview draws: the fixed end, the moving end (an end ref or a free point), which side moves, the edge being reconnected (null for a new connection) and whether the app is still applying it
export interface ConnectionPreviewState {
  fixed: ConnectEndRef
  moving: ConnectEndRef | { x: number; y: number }
  side: "from" | "to"
  edge: EdgeId | null
  pending: boolean
}

// Listeners the editor calls with the preview state on every change
type ConnectionPreviewListener = (state: ConnectionPreviewState | null) => void

// The part of the editor context the preview surfaces register with
export interface ConnectionPreviewRegistry {
  previews: Set<ConnectionPreviewListener>
}

// Hook: registers a (element, previewState) callback in the editor's previews set
export function useConnectionPreviewState<E extends Element>(
  editor: ConnectionPreviewRegistry | null | undefined,
  elementRef: RefObject<E | null>,
  onState: (element: E, state: ConnectionPreviewState | null) => void,
): void {
  const onStateRef = useRef(onState)
  onStateRef.current = onState
  useLayoutEffect(() => {
    if (!editor) return
    const listener: ConnectionPreviewListener = (state) => {
      if (elementRef.current) onStateRef.current(elementRef.current, state)
    }
    editor.previews.add(listener)
    return () => {
      editor.previews.delete(listener)
    }
  }, [editor, elementRef])
}

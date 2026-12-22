// Ported from diagram-ui's docs-site bundle (module 1668). See README.md.
import type { HeldChangeOf } from "./held-bounds"
import type { Engine } from "../engine/types"
import { liveContentOriginOf, type LiveOverridesStore } from "../geometry/live-geometry"
import { groupMembersOf } from "../geometry/node-tree-geometry"
import type {
  NodeChange,
  NodeId,
  NodeResizeChange,
  Point,
  Rect,
  ResizeContext,
  ResizeHandlePosition,
  ResizeModifier,
} from "../types"

type Store = Engine["store"]

// A width and height
export interface Size {
  width: number
  height: number
}

// Which axes a resize moves
export interface ResizeAxes {
  x: boolean
  y: boolean
}

// Which of a node's dimensions its props leave out (auto-sized), from the editor's autoSize registry
export interface AutoSizeFlags {
  width?: boolean
  height?: boolean
}

// Which dimensions a resize leaves as they are
export interface KeptSizes {
  width: boolean
  height: boolean
}

// ResizeHandlePosition to its unit direction { x, y }
export const RESIZE_HANDLE_VECTORS: Record<ResizeHandlePosition, Point> = {
  top: {
    x: 0,
    y: -1,
  },
  right: {
    x: 1,
    y: 0,
  },
  bottom: {
    x: 0,
    y: 1,
  },
  left: {
    x: -1,
    y: 0,
  },
  "top-left": {
    x: -1,
    y: -1,
  },
  "top-right": {
    x: 1,
    y: -1,
  },
  "bottom-right": {
    x: 1,
    y: 1,
  },
  "bottom-left": {
    x: -1,
    y: 1,
  },
}

// Which axes a resize handle moves: { x, y } booleans
export function resizeAxesOf(handle: ResizeHandlePosition): ResizeAxes {
  const vector = RESIZE_HANDLE_VECTORS[handle]
  return {
    x: vector.x !== 0,
    y: vector.y !== 0,
  }
}

// Which auto-sized dimensions a resize leaves alone
export function autoSizeKept(auto: AutoSizeFlags | undefined, axes: ResizeAxes): KeptSizes {
  return {
    width: !!auto?.width && !axes.x,
    height: !!auto?.height && !axes.y,
  }
}

// Takes x/width or y/height from the new box only on the resized axes
export function boxKeepingAxes(box: Rect, fallback: Rect, resized: KeptSizes): Rect {
  return {
    x: resized.width ? box.x : fallback.x,
    y: resized.height ? box.y : fallback.y,
    width: resized.width ? box.width : fallback.width,
    height: resized.height ? box.height : fallback.height,
  }
}

// Handle direction sign to the fixed-side pivot fraction (-1: 1, 0: 0.5, 1: 0)
const PIVOT_FRACTION_BY_SIGN: Record<number, number> = {
  [-1]: 1,
  0: 0.5,
  1: 0,
}

// Pivot fraction of a resize: opposite the handle, or the centre when resizing from the centre
function resizePivotOf(handle: ResizeHandlePosition, fromCenter = false): Point {
  if (fromCenter) {
    return {
      x: 0.5,
      y: 0.5,
    }
  }
  const vector = RESIZE_HANDLE_VECTORS[handle]
  return {
    x: PIVOT_FRACTION_BY_SIGN[vector.x],
    y: PIVOT_FRACTION_BY_SIGN[vector.y],
  }
}

// Box of a new size keeping the pivot point fixed
function boxWithSizeAtPivot(
  box: Rect,
  handle: ResizeHandlePosition,
  size: Size,
  fromCenter = false,
): Rect {
  const pivot = resizePivotOf(handle, fromCenter)
  return {
    x: box.x + pivot.x * (box.width - size.width),
    y: box.y + pivot.y * (box.height - size.height),
    width: size.width,
    height: size.height,
  }
}

// A finite size clamped to a minimum, else the fallback
function sizeOrFallback(value: number, fallback: number, min: number): number {
  return Number.isFinite(value) ? Math.max(min, value) : fallback
}

// Box resized to a size (clamped to min) about the handle's pivot
function resizedBoxClamped(
  box: Rect,
  handle: ResizeHandlePosition,
  size: Size,
  min: number,
  fromCenter = false,
): Rect {
  return boxWithSizeAtPivot(
    box,
    handle,
    {
      width: sizeOrFallback(size.width, box.width, min),
      height: sizeOrFallback(size.height, box.height, min),
    },
    fromCenter,
  )
}

// The size a handle's drag delta asks for (doubled from the centre, where both sides move)
function sizeFromHandleDelta(
  box: Rect,
  handle: ResizeHandlePosition,
  delta: Point,
  fromCenter = false,
): Size {
  const vector = RESIZE_HANDLE_VECTORS[handle]
  const factor = fromCenter ? 2 : 1
  return {
    width: box.width + factor * vector.x * delta.x,
    height: box.height + factor * vector.y * delta.y,
  }
}

// Box grown by a handle's drag delta (doubled from the centre), clamped and pivoted
export function boxFromHandleDelta(
  box: Rect,
  handle: ResizeHandlePosition,
  delta: Point,
  min: number,
  fromCenter = false,
): Rect {
  return resizedBoxClamped(
    box,
    handle,
    sizeFromHandleDelta(box, handle, delta, fromCenter),
    min,
    fromCenter,
  )
}

// Runs the resize modifiers in order, each result re-clamped, collecting extra changes
export function applyResizeModifiers(
  start: Rect,
  handle: ResizeHandlePosition,
  box: Rect,
  min: number,
  modifiers: readonly ResizeModifier[],
  context: ResizeContext,
  onChanges: (changes: NodeResizeChange[]) => void = () => {},
  fromCenter = false,
): Rect {
  let current = box
  for (const modifier of modifiers) {
    const result = modifier(current, context)
    if ("changes" in result) onChanges(result.changes)
    current = resizedBoxClamped(
      start,
      handle,
      "changes" in result ? result.box : result,
      min,
      fromCenter,
    )
  }
  return current
}

// A node's box with held changes applied, undefined without a size
export function heldNodeBox(store: Store, held: LiveOverridesStore, id: NodeId): Rect | undefined {
  const node = store.getNode(id)
  if (!node) return
  const change = held.get(id)
  const width = change?.width ?? node.width
  const height = change?.height ?? node.height
  if (width !== undefined && height !== undefined) {
    return {
      x: change?.x ?? node.x,
      y: change?.y ?? node.y,
      width,
      height,
    }
  }
}

// Child positions compensating a group's origin move so they stay put
export function childrenShiftedByOrigin(
  store: Store,
  groupId: NodeId,
  from: Point,
  to: Point,
  held: HeldChangeOf = () => undefined,
): NodeChange[] {
  const dx = to.x - from.x
  const dy = to.y - from.y
  if (dx === 0 && dy === 0) return []
  const changes: NodeChange[] = []
  for (const memberId of groupMembersOf(store, groupId)) {
    const position = held(memberId) ?? store.getNode(memberId)
    if (position) {
      changes.push({
        id: memberId,
        x: position.x - dx,
        y: position.y - dy,
      })
    }
  }
  return changes
}

// A node a group resize scales: where it started, its parent's content origin (top-level members only), whether it may resize, the member it is nested in and its auto-sized dimensions
export interface GroupResizeMember {
  id: NodeId
  start: { x: number; y: number; width?: number; height?: number }
  /** Where the member's coordinates start, absolute: set on the top-level members only. */
  origin?: Point
  resizable: boolean
  /** The nearest non-group member a nested member is inside. */
  parent?: NodeId
  auto?: AutoSizeFlags
}

// The start box of a group member if resizable with a size
function resizableStartBox(member: GroupResizeMember): Rect | undefined {
  const { width, height } = member.start
  if (member.resizable && width !== undefined && height !== undefined) {
    return {
      x: member.start.x,
      y: member.start.y,
      width,
      height,
    }
  }
}

// Sizes of group members scaled by factors, clamped, respecting kept auto sizes
function scaledMemberSizes(
  members: readonly GroupResizeMember[],
  scaleX: number,
  scaleY: number,
  min: number,
  axes: ResizeAxes,
): Map<NodeId, Size> {
  const sizes = new Map<NodeId, Size>()
  for (const member of members) {
    const start = resizableStartBox(member)
    if (!start) continue
    const kept = autoSizeKept(member.auto, axes)
    sizes.set(member.id, {
      width: kept.width ? start.width : sizeOrFallback(start.width * scaleX, start.width, min),
      height: kept.height ? start.height : sizeOrFallback(start.height * scaleY, start.height, min),
    })
  }
  return sizes
}

// The candidate scale farthest from the base (the member that clamped most)
function scaleFarthestFrom(base: number, candidates: readonly number[]): number {
  let farthest = base
  let farthestDistance = 1e-9
  for (const candidate of candidates) {
    const distance = Math.abs(candidate - base)
    if (distance > farthestDistance) {
      farthestDistance = distance
      farthest = candidate
    }
  }
  return farthest
}

// The scales the members' clamped sizes settle on: on a moved axis any member's, otherwise only one that clamped by more than a unit
function clampedScales(
  members: readonly GroupResizeMember[],
  sizes: ReadonlyMap<NodeId, Size>,
  handleVector: Point,
  scales: Point,
  axes: ResizeAxes,
): Point {
  const xCandidates: number[] = []
  const yCandidates: number[] = []
  const counts = (moved: boolean, actual: number, wanted: number) =>
    moved || Math.abs(actual - wanted) > 1
  for (const member of members) {
    const size = sizes.get(member.id)
    const start = resizableStartBox(member)
    if (!size || !start) continue
    const kept = autoSizeKept(member.auto, axes)
    if (
      !kept.width &&
      start.width > 0 &&
      counts(handleVector.x !== 0, size.width, start.width * scales.x)
    ) {
      xCandidates.push(size.width / start.width)
    }
    if (
      !kept.height &&
      start.height > 0 &&
      counts(handleVector.y !== 0, size.height, start.height * scales.y)
    ) {
      yCandidates.push(size.height / start.height)
    }
  }
  return {
    x: scaleFarthestFrom(scales.x, xCandidates),
    y: scaleFarthestFrom(scales.y, yCandidates),
  }
}

// Scales a group's box and every member about the pivot, returning { box, changes }
export function groupResizeChanges(
  start: Rect,
  handle: ResizeHandlePosition,
  box: Rect,
  members: readonly GroupResizeMember[],
  min: number,
  axes: ResizeAxes = resizeAxesOf(handle),
  fromCenter = false,
): { box: Rect; changes: NodeResizeChange[] } {
  const ratio = (size: number, from: number) =>
    from > 0 && Number.isFinite(size) ? Math.max(1e-6, size / from) : 1
  const handleVector = RESIZE_HANDLE_VECTORS[handle]
  const wanted = {
    x: ratio(box.width, start.width),
    y: ratio(box.height, start.height),
  }
  const { x: scaleX, y: scaleY } = clampedScales(
    members,
    scaledMemberSizes(members, wanted.x, wanted.y, min, axes),
    handleVector,
    wanted,
    axes,
  )
  const sizes = scaledMemberSizes(members, scaleX, scaleY, min, axes)
  const scaledBox = boxWithSizeAtPivot(
    start,
    handle,
    {
      width: start.width * scaleX,
      height: start.height * scaleY,
    },
    fromCenter,
  )
  const { x: pivotX, y: pivotY } = resizePivotOf(handle, fromCenter)
  const changes: NodeResizeChange[] = []
  const memberScales = new Map<NodeId, Point>()
  for (const member of members) {
    const { start: memberStart, origin } = member
    const size = sizes.get(member.id)
    memberScales.set(member.id, {
      x: size && memberStart.width ? size.width / memberStart.width : 1,
      y: size && memberStart.height ? size.height / memberStart.height : 1,
    })
    const parentScale = member.parent === undefined ? undefined : memberScales.get(member.parent)
    const scale = origin
      ? {
          x: scaleX,
          y: scaleY,
        }
      : (parentScale ?? {
          x: scaleX,
          y: scaleY,
        })
    const shift = origin
      ? {
          x: scaledBox.x - origin.x,
          y: scaledBox.y - origin.y,
        }
      : {
          x: 0,
          y: 0,
        }
    const relative = origin
      ? {
          x: origin.x + memberStart.x - start.x,
          y: origin.y + memberStart.y - start.y,
        }
      : {
          x: memberStart.x,
          y: memberStart.y,
        }
    const change: NodeResizeChange = {
      id: member.id,
      x: scaledCoordinate(shift.x, relative.x, scale.x, memberStart.width, size?.width, pivotX),
      y: scaledCoordinate(shift.y, relative.y, scale.y, memberStart.height, size?.height, pivotY),
    }
    if (size) {
      const kept = autoSizeKept(member.auto, axes)
      if (!kept.width) change.width = size.width
      if (!kept.height) change.height = size.height
    }
    changes.push(change)
  }
  return {
    box: scaledBox,
    changes,
  }
}

// One coordinate of a scaled member, correcting for a clamped size
function scaledCoordinate(
  shift: number,
  start: number,
  scale: number,
  startSize: number | undefined,
  scaledSize: number | undefined,
  pivot: number,
): number {
  const wantedSize = (startSize ?? 0) * scale
  return shift + start * scale + pivot * (wantedSize - (scaledSize ?? wantedSize))
}

// Node ids from a set that have no ancestor in the set
export function withoutDescendants(store: Store, ids: Iterable<NodeId>): NodeId[] {
  const known = [...ids].filter((id) => store.getNode(id))
  const knownSet = new Set(known)
  return known.filter((id) => {
    let ancestorId = store.getNode(id)?.parentId
    for (let depth = 0; ancestorId !== undefined && depth <= 64; depth++) {
      if (knownSet.has(ancestorId)) return false
      ancestorId = store.getNode(ancestorId)?.parentId
    }
    return true
  })
}

// Start state for resizing groups: the union box and every member (recursively) with start, origin, parent and auto flags
export function collectGroupResize(
  store: Store,
  held: LiveOverridesStore,
  ids: readonly NodeId[],
  isResizable: (id: NodeId) => boolean,
  measuredSizeOf: (id: NodeId) => Size | undefined,
  autoOf: (id: NodeId) => AutoSizeFlags | undefined = () => undefined,
): { box: Rect; nodes: GroupResizeMember[] } | null {
  const members: GroupResizeMember[] = []
  let left = 1 / 0
  let top = 1 / 0
  let right = -1 / 0
  let bottom = -1 / 0
  for (const id of ids) {
    const node = store.getNode(id)
    if (!node) continue
    const change = held.get(id)
    const measured = measuredSizeOf(id)
    const width = change?.width ?? node.width ?? measured?.width
    const height = change?.height ?? node.height ?? measured?.height
    if (width === undefined || height === undefined) return null
    const start = {
      x: change?.x ?? node.x,
      y: change?.y ?? node.y,
      width,
      height,
    }
    const origin = liveContentOriginOf(store, held, node.parentId)
    if (!origin) return null
    const auto = autoOf(id)
    members.push({
      id,
      start,
      origin,
      resizable: true,
      ...(auto ? { auto } : {}),
    })
    left = Math.min(left, origin.x + start.x)
    top = Math.min(top, origin.y + start.y)
    right = Math.max(right, origin.x + start.x + width)
    bottom = Math.max(bottom, origin.y + start.y + height)
  }
  if (members.length === 0) return null
  const collectNested = (parentId: NodeId, depth: number, memberParentId: NodeId = parentId) => {
    if (depth > 64) return
    for (const childId of store.childrenOf(parentId)) {
      const child = store.getNode(childId)
      if (!child) continue
      if (child.group) {
        collectNested(childId, depth + 1, memberParentId)
        continue
      }
      const change = held.get(childId)
      const width = change?.width ?? child.width
      const height = change?.height ?? child.height
      const auto = autoOf(childId)
      members.push({
        id: childId,
        start: {
          x: change?.x ?? child.x,
          y: change?.y ?? child.y,
          width,
          height,
        },
        resizable: isResizable(childId),
        parent: memberParentId,
        ...(auto ? { auto } : {}),
      })
      collectNested(childId, depth + 1)
    }
  }
  for (const id of ids) collectNested(id, 0)
  return {
    box: {
      x: left,
      y: top,
      width: right - left,
      height: bottom - top,
    },
    nodes: members,
  }
}

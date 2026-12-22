// Ported from diagram-ui's docs-site bundle (module 1668). See README.md.
import { portAbsolutePoint } from "../engine/spatial-navigation"
import type { Engine } from "../engine/types"
import { anchorsEqual } from "../geometry/anchor"
import { anchorPoint, nodeCenter } from "../motion/path-builder"
import { pointInsideNode } from "../paths/edge-ends"
import { routeEdge } from "../paths/edge-route"
import { freeEndGeometry } from "../paths/path-config"
import { isPointEnd } from "../paths/path-data"
import { shapeGeometryOf } from "../shapes/shape-geometry"
import type {
  EdgeEnd,
  EdgeId,
  ItemId,
  NodeGeometry,
  NodeId,
  PathConfig,
  Point,
  PortId,
  Rect,
  ResolvedAnchor,
} from "../types"

type Store = Engine["store"]
type EdgeRecord = NonNullable<ReturnType<Store["getEdge"]>>

// An end the connect gestures try: a node, port or free point, where it attaches and, for a free end, the node it lies on
export interface ConnectEndRef {
  id: EdgeEnd
  anchor?: ResolvedAnchor
  /** A free end's node, when every end on that node was refused. */
  over?: NodeId
}

// What the editor's accept function says of an end: the end as the modifiers left it, and the fixed end it was judged with
export interface AcceptResult {
  end: ConnectEndRef
  fixed: ConnectEndRef
}

// Judges an end: canConnect over the modifiers; null when refused
export type AcceptEnd = (end: ConnectEndRef) => AcceptResult | null

// An accepted end, with the end it was proposed as when the modifiers moved it
export interface AcceptedTarget extends AcceptResult {
  accepted: true
  proposed?: ConnectEndRef
  over?: undefined
}

// An end nothing accepted; `over` names the node a refused free end lies on
interface RejectedTarget {
  end: ConnectEndRef
  accepted: false
  over?: NodeId
  fixed?: undefined
  proposed?: undefined
}

export type ConnectResolution = AcceptedTarget | RejectedTarget

// Options of resolveConnectTarget: whether a free point may be offered, and the node the gesture starts from (never a free end's `over`)
export interface ConnectResolveOptions {
  points?: boolean
  own?: NodeId
}

// Empty default for the connect-target resolve options ({ points?: boolean; own?: NodeId })
const DEFAULT_CONNECT_RESOLVE_OPTIONS: ConnectResolveOptions = {}

// Rounds a number to 4 decimals (and normalises -0)
export const roundTo4 = (value: number): number => Math.round(1e4 * value) / 1e4 + 0

// { id, bounds, shape } of a node from the store, for shape intersection
function nodeGeometryOf(store: Store, id: NodeId): NodeGeometry | undefined {
  const node = store.getNode(id)
  const bounds = store.getAbsoluteBounds(id)
  return node && bounds
    ? {
        id,
        bounds,
        shape: node.shape,
      }
    : undefined
}

// Turns an absolute point into an anchor fraction (x, y in 0..1) of a bounds
function anchorFromPoint(bounds: Rect, point: Point): ResolvedAnchor {
  return {
    x: roundTo4((point.x - bounds.x) / bounds.width),
    y: roundTo4((point.y - bounds.y) / bounds.height),
  }
}

// Where the node's shape outline meets the ray from its centre to a point
function outlinePointToward(node: NodeGeometry, point: Point): Point | null {
  return shapeGeometryOf(node.shape).intersect(node.bounds, nodeCenter(node), point)
}

// Signed distance of a point past the node outline (negative inside) plus the outline point
function outlineDepthOf(node: NodeGeometry, point: Point): { depth: number; on: Point | null } {
  const on = outlinePointToward(node, point)
  if (!on) {
    return {
      depth: -1 / 0,
      on,
    }
  }
  const center = nodeCenter(node)
  return {
    depth:
      Math.hypot(point.x - center.x, point.y - center.y) -
      Math.hypot(on.x - center.x, on.y - center.y),
    on,
  }
}

// Anchor on a node's outline at the point if it is within tolerance of the outline
export function outlineAnchorNear(
  store: Store,
  id: NodeId,
  point: Point,
  tolerance: number,
): ResolvedAnchor | undefined {
  const node = nodeGeometryOf(store, id)
  if (!node || node.bounds.width <= 0 || node.bounds.height <= 0) return
  const { depth, on } = outlineDepthOf(node, point)
  if (!(!on || Math.abs(depth) > tolerance)) return anchorFromPoint(node.bounds, on)
}

// Wraps an accept(end) function into one returning { end, fixed, accepted: true, proposed? }
const acceptedTargetOf =
  (accept: AcceptEnd) =>
  (end: ConnectEndRef): AcceptedTarget | null => {
    const result = accept(end)
    if (!result) return null
    const target: AcceptedTarget = {
      end: result.end,
      fixed: result.fixed,
      accepted: true,
    }
    if (result.end !== end) target.proposed = end
    return target
  }

// Rounds a point's coordinates to 4 decimals
export function roundPoint(point: Point): Point {
  return {
    x: roundTo4(point.x),
    y: roundTo4(point.y),
  }
}

// What `canConnect` judges (the Editor page prints it inline): the ends in edge direction, plus the moving end as `end`, `target` and `anchor`
export interface CanConnectRequest {
  from: EdgeEnd
  to: EdgeEnd
  fromAnchor?: ResolvedAnchor
  toAnchor?: ResolvedAnchor
  /** Which end the gesture moves: 'to' for a new connection, either end when reconnecting. */
  end: "from" | "to"
  /** That end: the node, port or point being judged (the same value as `from` or `to`). */
  target: EdgeEnd
  /** Where that end would attach (the same value as `fromAnchor` or `toAnchor`). */
  anchor?: ResolvedAnchor
  /** Where the pointer is, in diagram coordinates; absent when connecting from the keyboard. */
  pointer?: Point
  /** With a point `target`: the node it lies on, when every end on that node was refused. */
  over?: NodeId
  reason: "pointer" | "keyboard"
  /** The edge whose end is being moved, when reconnecting. */
  edgeId?: EdgeId
}

// How a connect request is made: the gesture's reason, the pointer and the reconnected edge
export interface ConnectRequestOptions {
  reason: "pointer" | "keyboard"
  pointer?: Point
  edgeId?: EdgeId
}

// Builds the ConnectRequest ({ from, to, end, target, anchors, pointer, over, edgeId, reason }) for canConnect/onConnect
export function connectRequestOf(
  fixed: ConnectEndRef,
  side: "from" | "to",
  end: ConnectEndRef,
  options: ConnectRequestOptions,
): CanConnectRequest {
  const copyOf = (id: EdgeEnd): EdgeEnd =>
    isPointEnd(id)
      ? {
          x: id.x,
          y: id.y,
        }
      : id
  const fixedId = copyOf(fixed.id)
  const endId = copyOf(end.id)
  const request: CanConnectRequest =
    side === "to"
      ? {
          from: fixedId,
          to: endId,
          end: side,
          target: endId,
          reason: options.reason,
        }
      : {
          from: endId,
          to: fixedId,
          end: side,
          target: endId,
          reason: options.reason,
        }
  const fixedAnchor = fixed.anchor && {
    ...fixed.anchor,
  }
  const endAnchor = end.anchor && {
    ...end.anchor,
  }
  if (fixedAnchor) request[side === "to" ? "fromAnchor" : "toAnchor"] = fixedAnchor
  if (endAnchor) {
    request[side === "to" ? "toAnchor" : "fromAnchor"] = endAnchor
    request.anchor = endAnchor
  }
  if (options.pointer) request.pointer = options.pointer
  if (end.over !== undefined) request.over = end.over
  if (options.edgeId !== undefined) request.edgeId = options.edgeId
  return request
}

// The ports within a radius of the pointer, nearest first, and the smallest node whose outline is within it
function nearbyPortsAndNode(
  store: Store,
  pointer: Point,
  radius: number,
): { ports: PortId[]; node: NodeId | null } {
  const nodeIds = store.queryNodes({
    x: pointer.x - radius,
    y: pointer.y - radius,
    width: 2 * radius,
    height: 2 * radius,
  })
  const ports: { id: PortId; d: number }[] = []
  for (const nodeId of nodeIds) {
    for (const portId of store.portsOf(nodeId)) {
      const point = portAbsolutePoint(store, portId)
      const distance = point ? Math.hypot(point.x - pointer.x, point.y - pointer.y) : 1 / 0
      if (distance <= radius) {
        ports.push({
          id: portId,
          d: distance,
        })
      }
    }
  }
  ports.sort((left, right) => left.d - right.d)
  let smallest: { id: NodeId; area: number; index: number } | null = null
  for (const [index, nodeId] of nodeIds.entries()) {
    const node = nodeGeometryOf(store, nodeId)
    if (!node || outlineDepthOf(node, pointer).depth > radius) continue
    const area = node.bounds.width * node.bounds.height
    if (!smallest || area < smallest.area || (area === smallest.area && index > smallest.index)) {
      smallest = {
        id: nodeId,
        area,
        index,
      }
    }
  }
  return {
    ports: ports.map((port) => port.id),
    node: smallest ? smallest.id : null,
  }
}

// The anchor under the pointer inside a node: the centre within the radius of it, else the exact point; undefined outside the outline
function anchorUnderPointer(
  store: Store,
  id: NodeId,
  pointer: Point,
  centreRadius: number,
): ResolvedAnchor | undefined {
  const node = nodeGeometryOf(store, id)
  if (
    !node ||
    node.bounds.width <= 0 ||
    node.bounds.height <= 0 ||
    outlineDepthOf(node, pointer).depth > 0
  ) {
    return
  }
  const center = nodeCenter(node)
  return Math.hypot(pointer.x - center.x, pointer.y - center.y) <= centreRadius
    ? {
        x: 0.5,
        y: 0.5,
      }
    : anchorFromPoint(node.bounds, pointer)
}

// The first accepted port of a node, nearest the pointer first
function nearestPortTarget(
  store: Store,
  id: NodeId,
  pointer: Point,
  acceptTarget: (end: ConnectEndRef) => AcceptedTarget | null,
): AcceptedTarget | null {
  const ports: { id: PortId; d: number }[] = []
  for (const portId of store.portsOf(id)) {
    const point = portAbsolutePoint(store, portId)
    if (point) {
      ports.push({
        id: portId,
        d: Math.hypot(point.x - pointer.x, point.y - pointer.y),
      })
    }
  }
  ports.sort((left, right) => left.d - right.d)
  for (const { id: portId } of ports) {
    const target = acceptTarget({
      id: portId,
    })
    if (target) return target
  }
  return null
}

// Hit-tests the pointer against nearby ports and nodes (radius 8 screen px) and returns the first accepted connect target, a rejected over state, or a free end
export function resolveConnectTarget(
  store: Store,
  pointer: Point,
  zoom: number,
  accept: AcceptEnd,
  freePoint: Point = pointer,
  options: ConnectResolveOptions = DEFAULT_CONNECT_RESOLVE_OPTIONS,
): ConnectResolution | null {
  const allowPoints = options.points !== false
  const radius = 8 / (zoom > 0 ? zoom : 1)
  const { ports, node: nodeId } = nearbyPortsAndNode(store, pointer, radius)
  const acceptTarget = acceptedTargetOf(accept)
  for (const portId of ports) {
    const target = acceptTarget({
      id: portId,
    })
    if (target) return target
  }
  // A refused end: a free end lying on its node when points are allowed and accepted, else the rejection
  const refusedOrFreeEnd = (end: ConnectEndRef): ConnectResolution => {
    const overId = nodeId ?? (isPointEnd(end.id) ? undefined : store.getPort(end.id)?.node)
    if (overId === undefined || overId === options.own) {
      return {
        end,
        accepted: false,
      }
    }
    return (
      (allowPoints &&
        acceptTarget({
          id: roundPoint(pointer),
          over: overId,
        })) || {
        end,
        accepted: false,
        over: overId,
      }
    )
  }
  if (nodeId === null) {
    const nearestPort = ports[0]
    if (nearestPort !== undefined) {
      return refusedOrFreeEnd({
        id: nearestPort,
      })
    }
    return allowPoints
      ? acceptTarget({
          id: roundPoint(freePoint),
        })
      : null
  }
  const outlineAnchor = outlineAnchorNear(store, nodeId, pointer, radius)
  const innerAnchor = anchorUnderPointer(store, nodeId, pointer, radius)
  const target =
    (outlineAnchor &&
      acceptTarget({
        id: nodeId,
        anchor: outlineAnchor,
      })) ||
    acceptTarget({
      id: nodeId,
    }) ||
    (innerAnchor &&
      acceptTarget({
        id: nodeId,
        anchor: innerAnchor,
      })) ||
    nearestPortTarget(store, nodeId, pointer, acceptTarget)
  if (target) return target
  const nearestPort = ports[0]
  return refusedOrFreeEnd(
    nearestPort === undefined
      ? outlineAnchor
        ? {
            id: nodeId,
            anchor: outlineAnchor,
          }
        : {
            id: nodeId,
          }
      : {
          id: nearestPort,
        },
  )
}

// Accepted target for a node or port id: the item itself, then each of the 16 outline anchors
export function connectTargetOnItem(
  store: Store,
  id: ItemId,
  accept: AcceptEnd,
): AcceptedTarget | null {
  const acceptTarget = acceptedTargetOf(accept)
  const own = acceptTarget({
    id,
  })
  if (own || !store.getNode(id)) return own
  for (let step = 0; step < ANCHOR_STEPS; step++) {
    const anchor = outlineAnchorAtStep(store, id, step)
    const target =
      anchor &&
      acceptTarget({
        id,
        anchor,
      })
    if (target) return target
  }
  return null
}

// Every node id in the store, each followed by its ports
function nodeAndPortIds(store: Store): ItemId[] {
  const ids: ItemId[] = []
  for (const id of store.itemIds()) {
    if (store.getNode(id)) {
      ids.push(id)
      for (const portId of store.portsOf(id)) ids.push(portId)
    }
  }
  return ids
}

// Every node and port id in the store that the accept function allows
export function validConnectTargetIds(store: Store, accept: AcceptEnd): ItemId[] {
  return nodeAndPortIds(store).filter((id) => connectTargetOnItem(store, id, accept) !== null)
}

// Bounds of a connect candidate: a port as a zero-size rect at its point, else the node's absolute bounds
export function connectItemBounds(store: Store, id: ItemId): Rect | undefined {
  if (store.getPort(id)) {
    const point = portAbsolutePoint(store, id)
    return point
      ? {
          ...point,
          width: 0,
          height: 0,
        }
      : undefined
  }
  return store.getAbsoluteBounds(id)
}

// 16: anchor positions around the outline, one per sixteenth of a turn
const ANCHOR_STEPS = 16

// Arrow key to the outline step it jumps to (top 0, right 4, bottom 8, left 12)
const ARROW_ANCHOR_STEP: Partial<Record<string, number>> = {
  ArrowUp: 0,
  ArrowRight: 4,
  ArrowDown: 8,
  ArrowLeft: 12,
}

// Anchor where step k of 16 around the node (clockwise from the top) meets its outline
function outlineAnchorAtStep(store: Store, id: NodeId, step: number): ResolvedAnchor | undefined {
  const node = store.getNode(id) ? nodeGeometryOf(store, id) : undefined
  if (!node || node.bounds.width <= 0 || node.bounds.height <= 0) return
  const angle = (step / ANCHOR_STEPS) * 2 * Math.PI
  const center = nodeCenter(node)
  const on = outlinePointToward(node, {
    x: center.x + Math.sin(angle),
    y: center.y - Math.cos(angle),
  })
  return on ? anchorFromPoint(node.bounds, on) : undefined
}

// Keyboard anchor choice: arrow jumps to a side, Shift+arrow walks the outline; first accepted step, preferring one that differs from the current anchor
export function nextAnchorStep(
  store: Store,
  id: NodeId,
  currentStep: number | null,
  key: string,
  walk: boolean,
  accept: AcceptEnd,
  currentAnchor?: ResolvedAnchor,
): { step: number; target: AcceptedTarget } | null {
  const sideStep = ARROW_ANCHOR_STEP[key]
  const forward = key === "ArrowRight" || key === "ArrowDown" ? 1 : -1
  let startStep: number | null
  if (sideStep === undefined) startStep = null
  else if (walk && currentStep !== null) {
    startStep = (currentStep + forward + ANCHOR_STEPS) % ANCHOR_STEPS
  } else startStep = sideStep
  if (startStep === null) return null
  let sameAsCurrent: { step: number; target: AcceptedTarget } | null = null
  for (let tried = 0; tried < ANCHOR_STEPS; tried++) {
    let offset = tried * forward
    // Jumping to a side: fan out from it, alternating clockwise and counter-clockwise
    if (!walk) offset = tried % 2 === 1 ? (tried + 1) / 2 : -tried / 2
    const step = (startStep + offset + ANCHOR_STEPS) % ANCHOR_STEPS
    const anchor = outlineAnchorAtStep(store, id, step)
    const target =
      anchor &&
      acceptedTargetOf(accept)({
        id,
        anchor,
      })
    if (target) {
      if (walk && currentAnchor && anchorsEqual(target.end.anchor, currentAnchor)) {
        sameAsCurrent ??= {
          step,
          target,
        }
        continue
      }
      return {
        step,
        target,
      }
    }
  }
  return sameAsCurrent
}

// An edge end as an end ref { id, anchor? }: its port, its node with path anchor, or its free point
export function edgeEndRef(edge: EdgeRecord, side: "from" | "to"): ConnectEndRef {
  const portId = side === "from" ? edge.fromPort : edge.toPort
  if (portId !== undefined) {
    return {
      id: portId,
    }
  }
  const anchor = side === "from" ? edge.path.fromAnchor : edge.path.toAnchor
  const nodeId = side === "from" ? edge.from : edge.to
  if (nodeId === null) {
    const point = (side === "from" ? edge.path.fromPoint : edge.path.toPoint) ?? {
      x: 0,
      y: 0,
    }
    return {
      id: {
        x: point.x,
        y: point.y,
      },
    }
  }
  return anchor
    ? {
        id: nodeId,
        anchor: {
          ...anchor,
        },
      }
    : {
        id: nodeId,
      }
}

// Two end ids are the same item, or points within 0.5 units
export function endIdsMatch(left: EdgeEnd, right: EdgeEnd): boolean {
  if (isPointEnd(left) || isPointEnd(right)) {
    return (
      isPointEnd(left) && isPointEnd(right) && Math.hypot(left.x - right.x, left.y - right.y) <= 0.5
    )
  }
  return left === right
}

// Whether an edge's end already is the given id and anchor
export function edgeEndMatches(
  edge: EdgeRecord,
  side: "from" | "to",
  id: EdgeEnd,
  anchor: ResolvedAnchor | undefined,
): boolean {
  const end = edgeEndRef(edge, side)
  return endIdsMatch(end.id, id) && anchorsEqual(end.anchor, anchor)
}

// A connect end's geometry: the node (a free point as a zero-size one) and the anchor on it
interface EndGeometry {
  node: NodeGeometry
  anchor?: ResolvedAnchor
}

// { node geometry, anchor } for an end ref: a point as a zero-size node, a port via its node and anchor
function endGeometryOf(store: Store, end: ConnectEndRef): EndGeometry | undefined {
  if (isPointEnd(end.id)) {
    return {
      node: freeEndGeometry(end.id),
    }
  }
  const port = store.getPort(end.id)
  const node = nodeGeometryOf(store, port ? port.node : end.id)
  if (!node) return
  const anchor = port ? port.anchor : end.anchor
  return anchor
    ? {
        node,
        anchor,
      }
    : {
        node,
      }
}

// The path the connection preview is drawn with: a path config that may carry the ends' anchors and points
export type PreviewPathConfig = PathConfig & {
  fromAnchor?: ResolvedAnchor
  toAnchor?: ResolvedAnchor
  fromPoint?: Point
  toPoint?: Point
}

// Routes the connection preview between a fixed end and a moving end with the given path config and marker lengths
export function routePreviewPath(
  store: Store,
  fixed: ConnectEndRef,
  moving: ConnectEndRef | Point,
  side: "from" | "to",
  path: PreviewPathConfig,
  markerLengths: { start?: number; end?: number } = {},
): ReturnType<typeof routeEdge> | null {
  const fixedGeometry = endGeometryOf(store, fixed)
  if (!fixedGeometry) return null
  const movingGeometry =
    "x" in moving
      ? {
          node: freeEndGeometry(moving),
        }
      : endGeometryOf(store, moving)
  if (!movingGeometry) return null
  const movingAnchor = movingGeometry.anchor
  const [fromGeometry, toGeometry] =
    side === "to" ? [fixedGeometry, movingGeometry] : [movingGeometry, fixedGeometry]
  const fromAnchor = side === "to" ? fixedGeometry.anchor : movingAnchor
  const toAnchor = side === "to" ? movingAnchor : fixedGeometry.anchor
  // The path's own end fields are replaced by the ends being previewed.
  const {
    fromAnchor: _fromAnchor,
    toAnchor: _toAnchor,
    fromPoint: _fromPoint,
    toPoint: _toPoint,
    ...rest
  } = path
  const previewPath = {
    ...rest,
    ...(fromAnchor ? { fromAnchor } : {}),
    ...(toAnchor ? { toAnchor } : {}),
  }
  const isPointOrPort = (id: EdgeEnd) => isPointEnd(id) || store.getPort(id) !== undefined
  const fixedLoose = isPointOrPort(fixed.id)
  const movingLoose = "x" in moving || isPointOrPort(moving.id)
  return routeEdge(
    previewPath,
    fromGeometry.node,
    toGeometry.node,
    markerLengths,
    undefined,
    side === "to"
      ? {
          from: fixedLoose,
          to: movingLoose,
        }
      : {
          from: movingLoose,
          to: fixedLoose,
        },
  )
}

// Where an end attaches: { point, exact, free? }, exact when on the outline or a port, else the node's centre
export function endAttachPoint(
  store: Store,
  end: ConnectEndRef,
): { point: Point; exact: boolean; free?: boolean } | null {
  if (isPointEnd(end.id)) {
    return {
      point: {
        x: end.id.x,
        y: end.id.y,
      },
      exact: true,
      free: true,
    }
  }
  const geometry = endGeometryOf(store, end)
  if (!geometry) return null
  if (!geometry.anchor) {
    return {
      point: nodeCenter(geometry.node),
      exact: false,
    }
  }
  const point = anchorPoint(geometry.node, geometry.anchor)
  return {
    point,
    exact: store.getPort(end.id) !== undefined || !pointInsideNode(geometry.node, point),
  }
}

// Where F puts a free end: the proposed point, or 4 grid units right of the fixed end's node
export function defaultFreeEndPoint(
  store: Store,
  fixed: ConnectEndRef,
  current: ConnectEndRef | null | undefined,
  gridSize: number,
): Point | null {
  if (current && isPointEnd(current.id)) return roundPoint(current.id)
  if (current && !endIdsMatch(current.id, fixed.id)) {
    const attach = endAttachPoint(store, current)
    return attach ? roundPoint(attach.point) : null
  }
  const attach = endAttachPoint(store, fixed)
  if (!attach) return null
  const gap = 4 * gridSize
  if (isPointEnd(fixed.id)) {
    return roundPoint({
      x: attach.point.x + gap,
      y: attach.point.y,
    })
  }
  const nodeId = store.getPort(fixed.id)?.node ?? fixed.id
  const bounds = store.getAbsoluteBounds(nodeId)
  return roundPoint({
    x: (bounds ? Math.max(bounds.x + bounds.width, attach.point.x) : attach.point.x) + gap,
    y: attach.point.y,
  })
}

// Id among candidates whose bounds centre is nearest a point
export function nearestConnectCandidate(
  store: Store,
  point: Point,
  candidates: Iterable<ItemId>,
): ItemId | null {
  let nearest: { id: ItemId; d: number } | null = null
  for (const id of candidates) {
    const bounds = connectItemBounds(store, id)
    if (!bounds) continue
    const distance = Math.hypot(
      bounds.x + bounds.width / 2 - point.x,
      bounds.y + bounds.height / 2 - point.y,
    )
    if (!nearest || distance < nearest.d) {
      nearest = {
        id,
        d: distance,
      }
    }
  }
  return nearest?.id ?? null
}

// Ported from diagram-ui's docs-site bundle (module 48670). See README.md.
// The node/edge/port store `createEngine` builds first (the inner IIFE at 2970 of the original):
// registrations are queued and applied by `flush`, which diffs the graph and recomputes absolute geometry.
import { resolveAnchor } from "../geometry/anchor"
import {
  EMPTY_ID_SET,
  edgeEntriesEqual,
  multiMapAdd,
  multiMapDelete,
  nodeEntriesEqual,
  nodeGeometryEquals,
  portEntriesEqual,
  portPlacementEquals,
  recordEntryChange,
} from "../geometry/graph-diff-equality"
import { insetsOriginOf, unionBoundsWithPadding } from "../geometry/node-tree-geometry"
import { SpatialIndex } from "../geometry/spatial-index"
import { plainValueEqual } from "../motion/edge-compare"
import { ZERO_INSETS, insetsEqual, rectsEqual } from "../motion/geometry"
import { normalizePathConfig, type EdgePath } from "../paths/path-config"
import { edgeEndProps, isFinitePoint, isPointEnd, warnInvalidPath } from "../paths/path-data"
import type {
  Anchor,
  DiagramStructure,
  DiagramStructureEdge,
  DiagramStructureNode,
  EdgeEnd,
  EdgeId,
  Insets,
  ItemId,
  NodeId,
  PathConfig,
  PathRoute,
  PathType,
  Point,
  PortId,
  Rect,
  ResolvedAnchor,
  ShapeSpec,
} from "../types"

// ---- Entries

/** What `Diagram.Node` (and `Diagram.Group`) registers: position in the parent's coordinates, size when known, shape, label. */
interface NodeInput {
  x: number
  y: number
  width?: number
  height?: number
  shape: ShapeSpec
  label: string
  parentId?: NodeId
  insets?: Insets
  group?: boolean
  padding?: Insets
}

/** A node as the store holds it: the input with `id`, zero insets/padding dropped, `group` only when true. */
interface NodeEntry {
  id: NodeId
  x: number
  y: number
  width?: number
  height?: number
  shape: ShapeSpec
  label: string
  parentId?: NodeId
  insets?: Insets
  group?: true
  padding?: Insets
}

/** What `Diagram.Port` registers. */
interface PortInput {
  node: NodeId
  anchor: Anchor
  label: string
}

/** A port as the store holds it, its anchor resolved to numbers. */
interface PortEntry {
  id: PortId
  node: NodeId
  anchor: ResolvedAnchor
  label: string
}

/** What `Diagram.Edge` registers: ends as ids or points, the path prop as given. */
interface EdgeInput {
  from: EdgeEnd
  to: EdgeEnd
  path: PathConfig | PathType
  fromAnchor?: Anchor
  toAnchor?: Anchor
  fromGap?: number
  toGap?: number
  label?: string
}

/** The edge's path as the store holds it: the normalised config with its resolved ends (paths/path-config.ts). */
export type { EdgePath }

/** An edge as the store holds it: ends resolved to node ids (a port's node; null for a free point). */
export interface EdgeEntry {
  id: EdgeId
  from: NodeId | null
  to: NodeId | null
  fromPort?: PortId
  toPort?: PortId
  path: EdgePath
  label?: string
}

// ---- Flush

/** Ids added, updated and removed by one flush, for one kind of entry. */
interface IdChanges {
  added: string[]
  updated: string[]
  removed: string[]
}

/** What one flush changed: the entry diffs, the nodes whose absolute geometry moved, the edges touched by any of it. */
interface FlushDiff {
  nodes: IdChanges
  edges: IdChanges
  ports: IdChanges
  geometryChanged: NodeId[]
  affectedEdges: EdgeId[]
}

/** The handle a registration returns: update the input, unregister, or detach (keep the entry until its node is swept). */
interface Registration<Input> {
  update(input: Input): void
  unregister(): void
  detach(): void
}

/** Something that wants to run inside the flush, before the subscribers. */
interface StoreExtension {
  onFlush?(diff: FlushDiff): void
}

export interface GraphStoreOptions {
  dev?: boolean
  warn?: (message: string) => void
  /** Runs the flush later (the engine passes `queueMicrotask`); without it, nothing flushes until `flush()` is called. */
  schedule?: (run: () => void) => void
  spatialIndex?: ConstructorParameters<typeof SpatialIndex>[0]
}

export interface GraphStore {
  registerNode(id: NodeId, input: NodeInput): Registration<NodeInput>
  registerEdge(id: EdgeId, input: EdgeInput): Registration<EdgeInput>
  registerPort(id: PortId, input: PortInput): Registration<PortInput>
  /** Drops the detached ports of a node (a node that re-rendered without them). */
  sweepPorts(node: NodeId): void
  /** Applies the queued registrations; the diff, or null when nothing changed. */
  flush(): FlushDiff | null
  subscribe(listener: (diff: FlushDiff) => void): () => void
  getVersion(): number
  getNode(id: NodeId): NodeEntry | undefined
  getEdge(id: EdgeId): EdgeEntry | undefined
  getPort(id: PortId): PortEntry | undefined
  portsOf(node: NodeId): ReadonlySet<PortId>
  has(id: ItemId): boolean
  getAbsoluteBounds(id: NodeId): Rect | undefined
  getAbsolutePosition(id: NodeId): Point | undefined
  /** The box around every node and every resolved free edge end; null when empty. Cached per version. */
  getContentBounds(): Rect | null
  edgesOf(node: NodeId): ReadonlySet<EdgeId>
  childrenOf(parent: NodeId): ReadonlySet<NodeId>
  /** Both ends of the edge exist (a node that is registered, or a finite point). */
  isEdgeResolved(id: EdgeId): boolean
  queryNodes(rect: Rect): NodeId[]
  itemIds(): ItemId[]
  snapshot(): DiagramStructure
  addExtension(extension: StoreExtension): () => void
}

// ---- Internals

type ItemKind = "node" | "edge" | "port"

/** One registration's identity: the token tells a re-registration of the same id from an update. */
interface Owner {
  token: number
  kind: ItemKind
  id: string
  dead: boolean
  detached: boolean
}

type QueuedOp =
  | { type: "register"; owner: Owner; input: unknown }
  | { type: "update"; owner: Owner; input: unknown }
  | { type: "unregister"; owner: Owner }
  | { type: "detach"; owner: Owner }
  | { type: "sweep"; node: NodeId }

/** The node entry for an input: zero insets and padding dropped, `group` only when true. */
function nodeEntryOf(id: NodeId, input: NodeInput): NodeEntry {
  const entry: NodeEntry = {
    id,
    x: input.x,
    y: input.y,
    shape: input.shape,
    label: input.label,
  }
  if (input.width !== undefined) entry.width = input.width
  if (input.height !== undefined) entry.height = input.height
  if (input.parentId !== undefined) entry.parentId = input.parentId
  const insets = input.insets
  if (insets && !insetsEqual(insets, ZERO_INSETS)) entry.insets = insets
  if (input.group) {
    entry.group = true
    const padding = input.padding
    if (padding && !insetsEqual(padding, ZERO_INSETS)) entry.padding = padding
  }
  return entry
}

/** The edge entry for an input: ends resolved through the ports, the path normalised with its end props. */
function edgeEntryOf(id: EdgeId, input: EdgeInput, ports: Map<PortId, PortEntry>): EdgeEntry {
  const fromPoint = isPointEnd(input.from) ? { x: input.from.x, y: input.from.y } : undefined
  const toPoint = isPointEnd(input.to) ? { x: input.to.x, y: input.to.y } : undefined
  const fromPort = isPointEnd(input.from) ? undefined : ports.get(input.from)
  const toPort = isPointEnd(input.to) ? undefined : ports.get(input.to)
  // An empty warn callback for non-finite fromGap/toGap: the development warning was stripped from the bundle
  const warn = (_name: string, _value: unknown): void => {}
  const finiteGap = (name: string, gap: number | undefined): number | undefined => {
    if (gap === undefined || Number.isFinite(gap)) return gap
    warn(name, gap)
  }
  const path = normalizePathConfig(input.path, warn)
  const nodeOf = (end: EdgeEnd, port: PortEntry | undefined): NodeId | null => {
    if (isPointEnd(end)) return null
    return port ? port.node : end
  }
  const anchorOf = (
    point: Point | undefined,
    port: PortEntry | undefined,
    anchor: Anchor | undefined,
  ): ResolvedAnchor | undefined => {
    if (point) return undefined
    if (port) return port.anchor
    return anchor ? resolveAnchor(anchor) : undefined
  }
  const entry: EdgeEntry = {
    id,
    from: nodeOf(input.from, fromPort),
    to: nodeOf(input.to, toPort),
    path: {
      ...path,
      ...edgeEndProps(
        "from",
        anchorOf(fromPoint, fromPort, input.fromAnchor),
        finiteGap("fromGap", input.fromGap),
        fromPoint,
      ),
      ...edgeEndProps(
        "to",
        anchorOf(toPoint, toPort, input.toAnchor),
        finiteGap("toGap", input.toGap),
        toPoint,
      ),
    },
  }
  if (fromPort) entry.fromPort = fromPort.id
  if (toPort) entry.toPort = toPort.id
  if (input.label !== undefined) entry.label = input.label
  return entry
}

// Builds the node/edge/port store: registerNode/Edge/Port queue ops that `flush` applies in one pass, diffing entries, re-deriving absolute positions and bounds (groups from their members), and reporting the affected edges
export function createGraphStore(options: GraphStoreOptions = {}): GraphStore {
  // `options.dev` was read here and never used: the development check it fed was stripped from the bundle
  const warn = options.warn ?? warnInvalidPath
  const owners = new Map<string, Owner>()
  const nodes = new Map<NodeId, NodeEntry>()
  const edges = new Map<EdgeId, EdgeEntry>()
  const ports = new Map<PortId, PortEntry>()
  const portsByNode = new Map<NodeId, Set<PortId>>()
  const edgeInputs = new Map<EdgeId, EdgeInput>()
  /** Edges by the id their input names at an end (a node or a port). */
  const edgesByEndId = new Map<string, Set<EdgeId>>()
  /** The ids an edge's input names at its ends. */
  const endIdsOfEdge = new Map<EdgeId, string[]>()
  /** Edges by the node an end resolves to. */
  const edgesByNode = new Map<NodeId, Set<EdgeId>>()
  const childrenByParent = new Map<NodeId, Set<NodeId>>()
  const absolutePositions = new Map<NodeId, Point>()
  const absoluteBounds = new Map<NodeId, Rect>()
  const spatialIndex = new SpatialIndex(options.spatialIndex)
  /** Every node id that has had an entry (written, never read). */
  const seenNodes = new Set<NodeId>()
  /** Every port id whose entry changed (written, never read). */
  const changedPorts = new Set<PortId>()
  const subscribers = new Set<(diff: FlushDiff) => void>()
  const extensions = new Set<StoreExtension>()
  let queue: QueuedOp[] = []
  let flushScheduled = false
  const contentBoundsCache: { version: number; rect: Rect | null } = { version: -1, rect: null }
  let version = 0

  function enqueue(op: QueuedOp): void {
    queue.push(op)
    const { schedule } = options
    if (!flushScheduled && schedule) {
      flushScheduled = true
      schedule(() => {
        flushScheduled = false
        flush()
      })
    }
  }

  let nextToken = 1

  function register<Input>(kind: ItemKind, id: string, input: Input): Registration<Input> {
    const owner: Owner = {
      token: nextToken++,
      kind,
      id,
      dead: false,
      detached: false,
    }
    enqueue({ type: "register", owner, input })
    return {
      update(next: Input) {
        if (!owner.dead) enqueue({ type: "update", owner, input: next })
      },
      unregister() {
        if (owner.dead) return
        owner.dead = true
        enqueue({ type: "unregister", owner })
      },
      detach() {
        if (owner.dead) return
        owner.dead = true
        enqueue({ type: "detach", owner })
      },
    }
  }

  function flush(): FlushDiff | null {
    if (queue.length === 0) return null
    const ops = queue
    queue = []
    const previousNodes = new Map<NodeId, NodeEntry | undefined>()
    const previousEdges = new Map<EdgeId, EdgeEntry | undefined>()
    const previousPorts = new Map<PortId, PortEntry | undefined>()
    const dirtyEdges = new Set<EdgeId>()
    const remember = (kind: ItemKind, id: string): void => {
      if (kind === "node") {
        if (!previousNodes.has(id)) previousNodes.set(id, nodes.get(id))
      } else if (kind === "port") {
        if (!previousPorts.has(id)) previousPorts.set(id, ports.get(id))
      } else if (!previousEdges.has(id)) previousEdges.set(id, edges.get(id))
    }
    const removeEntry = (kind: ItemKind, id: string): void => {
      remember(kind, id)
      if (kind === "node") nodes.delete(id)
      else if (kind === "port") {
        const port = ports.get(id)
        if (port) multiMapDelete(portsByNode, port.node, id)
        ports.delete(id)
      } else {
        edgeInputs.delete(id)
        dirtyEdges.add(id)
      }
    }
    const setEntry = (kind: ItemKind, id: string, input: unknown): void => {
      remember(kind, id)
      if (kind === "node") nodes.set(id, nodeEntryOf(id, input as NodeInput))
      else if (kind === "port") {
        const previous = ports.get(id)
        const portInput = input as PortInput
        const entry: PortEntry = {
          id,
          node: portInput.node,
          anchor: resolveAnchor(portInput.anchor),
          label: portInput.label,
        }
        if (previous && previous.node !== entry.node) multiMapDelete(portsByNode, previous.node, id)
        multiMapAdd(portsByNode, entry.node, id)
        ports.set(id, entry)
      } else {
        edgeInputs.set(id, input as EdgeInput)
        dirtyEdges.add(id)
      }
    }
    const sweepDetachedPorts = (node: NodeId): void => {
      for (const portId of [...(portsByNode.get(node) ?? [])]) {
        const owner = owners.get(portId)
        if (owner?.kind === "port" && owner.detached) {
          owners.delete(portId)
          removeEntry("port", portId)
        }
      }
    }
    const unregisteredTokens = new Set<number>()
    for (const op of ops) if (op.type === "unregister") unregisteredTokens.add(op.owner.token)
    const duplicateIds = new Set<string>()
    for (const op of ops) {
      if (op.type === "sweep") {
        sweepDetachedPorts(op.node)
        continue
      }
      const { id, kind, token } = op.owner
      const current = owners.get(id)
      if (op.type === "register") {
        if (current && current.token !== token) {
          if (!unregisteredTokens.has(current.token) && !current.detached) duplicateIds.add(id)
          if (current.kind !== kind) removeEntry(current.kind, id)
        }
        owners.set(id, op.owner)
        setEntry(kind, id, op.input)
      } else if (current?.token === token) {
        if (op.type === "update") setEntry(kind, id, op.input)
        else if (op.type === "detach") op.owner.detached = true
        else {
          owners.delete(id)
          removeEntry(kind, id)
          if (kind === "node") sweepDetachedPorts(id)
        }
      }
    }
    for (const [portId, previous] of previousPorts) {
      const next = ports.get(portId)
      if (!(previous === next || (previous && next && portPlacementEquals(previous, next)))) {
        for (const edgeId of edgesByEndId.get(portId) ?? []) dirtyEdges.add(edgeId)
      }
    }
    for (const edgeId of dirtyEdges) {
      remember("edge", edgeId)
      const input = edgeInputs.get(edgeId)
      const previousEndIds = endIdsOfEdge.get(edgeId)
      if (previousEndIds)
        for (const endId of previousEndIds) multiMapDelete(edgesByEndId, endId, edgeId)
      if (!input) {
        edges.delete(edgeId)
        endIdsOfEdge.delete(edgeId)
        continue
      }
      const endIds = [input.from, input.to].filter((end): end is string => !isPointEnd(end))
      endIdsOfEdge.set(edgeId, endIds)
      for (const endId of endIds) multiMapAdd(edgesByEndId, endId, edgeId)
      edges.set(edgeId, edgeEntryOf(edgeId, input, ports))
    }
    const diff: FlushDiff = {
      nodes: { added: [], updated: [], removed: [] },
      edges: { added: [], updated: [], removed: [] },
      ports: { added: [], updated: [], removed: [] },
      geometryChanged: [],
      affectedEdges: [],
    }
    for (const [portId, previous] of previousPorts) {
      const next = ports.get(portId)
      if (recordEntryChange(diff.ports, portId, previous, next, portEntriesEqual) && next)
        changedPorts.add(portId)
    }
    const affectedEdges = new Set<EdgeId>()
    const movedNodes = new Set<NodeId>()
    for (const [nodeId, previous] of previousNodes) {
      const next = nodes.get(nodeId)
      if (recordEntryChange(diff.nodes, nodeId, previous, next, nodeEntriesEqual)) {
        if (previous?.parentId !== next?.parentId) {
          if (previous?.parentId !== undefined)
            multiMapDelete(childrenByParent, previous.parentId, nodeId)
          if (next?.parentId !== undefined) multiMapAdd(childrenByParent, next.parentId, nodeId)
        }
        if (!(previous && next && nodeGeometryEquals(previous, next))) movedNodes.add(nodeId)
        if (previous && next && !plainValueEqual(previous.shape, next.shape)) {
          for (const edgeId of edgesOf(nodeId)) affectedEdges.add(edgeId)
        }
        if (next) seenNodes.add(nodeId)
      }
    }
    for (const [edgeId, previous] of previousEdges) {
      const next = edges.get(edgeId)
      if (recordEntryChange(diff.edges, edgeId, previous, next, edgeEntriesEqual)) {
        if (previous) {
          if (previous.from !== null) multiMapDelete(edgesByNode, previous.from, edgeId)
          if (previous.to !== null) multiMapDelete(edgesByNode, previous.to, edgeId)
        }
        if (next) {
          if (next.from !== null) multiMapAdd(edgesByNode, next.from, edgeId)
          if (next.to !== null) multiMapAdd(edgesByNode, next.to, edgeId)
          affectedEdges.add(edgeId)
        }
      }
    }
    /** The parents the moved nodes left (their groups must be re-measured too). */
    const leftParents = new Set<NodeId>()
    for (const nodeId of movedNodes) {
      const parentId = previousNodes.get(nodeId)?.parentId
      if (parentId !== undefined) leftParents.add(parentId)
    }
    for (const nodeId of recomputeGeometry(movedNodes, leftParents)) {
      diff.geometryChanged.push(nodeId)
      for (const edgeId of edgesOf(nodeId)) affectedEdges.add(edgeId)
    }
    for (const nodeId of [...diff.nodes.added, ...diff.nodes.removed]) {
      for (const edgeId of edgesOf(nodeId)) affectedEdges.add(edgeId)
    }
    for (const edgeId of affectedEdges) if (edges.has(edgeId)) diff.affectedEdges.push(edgeId)
    const changed =
      diff.nodes.added.length +
        diff.nodes.updated.length +
        diff.nodes.removed.length +
        diff.ports.added.length +
        diff.ports.updated.length +
        diff.ports.removed.length +
        diff.edges.added.length +
        diff.edges.updated.length +
        diff.edges.removed.length >
      0
    if (changed) {
      version++
      for (const extension of extensions) extension.onFlush?.(diff)
      for (const subscriber of subscribers) subscriber(diff)
    }
    if (duplicateIds.size > 0) {
      const message = [...duplicateIds]
        .map(
          (id) =>
            `Duplicate id '${id}': node, edge and port ids must be unique across the whole diagram. The last one registered wins.`,
        )
        .join("\n")
      warn(`[diagram-ui] ${message}`)
    }
    return changed ? diff : null
  }

  /**
   * Re-derives the absolute position and bounds of the moved nodes and everything beneath them,
   * then the bounds of the groups up their chains (deepest first); returns the nodes whose
   * position or bounds changed.
   */
  function recomputeGeometry(moved: Set<NodeId>, groupSeeds: Set<NodeId>): NodeId[] {
    const affected = new Set<NodeId>()
    const collect = (nodeId: NodeId): void => {
      if (affected.has(nodeId)) return
      affected.add(nodeId)
      for (const childId of childrenByParent.get(nodeId) ?? []) collect(childId)
    }
    for (const nodeId of moved) collect(nodeId)
    const positions = new Map<NodeId, Point | undefined>()
    const positionOf = (nodeId: NodeId, depth = 0): Point | undefined => {
      let position: Point | undefined
      if (!affected.has(nodeId)) return absolutePositions.get(nodeId)
      if (positions.has(nodeId)) return positions.get(nodeId)
      const node = nodes.get(nodeId)
      if (node && depth < 1e3) {
        if (node.parentId === undefined) position = { x: node.x, y: node.y }
        else {
          const parentPosition = positionOf(node.parentId, depth + 1)
          const origin = insetsOriginOf(nodes.get(node.parentId))
          if (parentPosition) {
            position = {
              x: parentPosition.x + origin.x + node.x,
              y: parentPosition.y + origin.y + node.y,
            }
          }
        }
      }
      positions.set(nodeId, position)
      return position
    }
    /** The groups to re-measure, by depth (filled in below). */
    const groupDepths = new Map<NodeId, number>()
    const markGroupChain = (start: NodeId | undefined): void => {
      for (let nodeId = start, steps = 0; nodeId !== undefined && steps < 1e3; steps++) {
        const node = nodes.get(nodeId)
        if (!node?.group) return
        groupDepths.set(nodeId, 0)
        nodeId = node.parentId
      }
    }
    for (const nodeId of groupSeeds) markGroupChain(nodeId)
    const changed = new Set<NodeId>()
    const setBounds = (nodeId: NodeId, bounds: Rect | undefined): void => {
      const previous = absoluteBounds.get(nodeId)
      if (bounds) {
        absoluteBounds.set(nodeId, bounds)
        if (!rectsEqual(bounds, previous)) spatialIndex.insert(nodeId, bounds)
      } else {
        absoluteBounds.delete(nodeId)
        spatialIndex.remove(nodeId)
      }
      if (!rectsEqual(previous, bounds) && nodes.has(nodeId)) changed.add(nodeId)
    }
    for (const nodeId of affected) {
      const position = positionOf(nodeId)
      const node = nodes.get(nodeId)
      const previous = absolutePositions.get(nodeId)
      if (position) absolutePositions.set(nodeId, position)
      else absolutePositions.delete(nodeId)
      if ((previous?.x !== position?.x || previous?.y !== position?.y) && node) changed.add(nodeId)
      markGroupChain(node?.group ? nodeId : node?.parentId)
      if (!node?.group) {
        setBounds(
          nodeId,
          position && node?.width !== undefined && node.height !== undefined
            ? { x: position.x, y: position.y, width: node.width, height: node.height }
            : undefined,
        )
      }
    }
    if (groupDepths.size > 0) {
      const depthOf = (nodeId: NodeId): number => {
        let depth = 0
        for (
          let parentId = nodes.get(nodeId)?.parentId;
          parentId !== undefined && depth < 1e3;
          depth++
        ) {
          parentId = nodes.get(parentId)?.parentId
        }
        return depth
      }
      for (const groupId of groupDepths.keys()) groupDepths.set(groupId, depthOf(groupId))
      for (const [groupId] of [...groupDepths].sort((a, b) => b[1] - a[1])) {
        const group = nodes.get(groupId)
        const memberBounds: Rect[] = []
        for (const childId of childrenByParent.get(groupId) ?? []) {
          const bounds = absoluteBounds.get(childId)
          if (bounds) memberBounds.push(bounds)
        }
        setBounds(
          groupId,
          group && unionBoundsWithPadding(memberBounds, group.padding ?? ZERO_INSETS),
        )
      }
    }
    return [...changed]
  }

  /** An end exists: a registered node, or a finite point for a free end. */
  function endResolved(node: NodeId | null, point: Point | undefined): boolean {
    if (node === null) return !!point && isFinitePoint(point)
    return nodes.has(node)
  }

  function edgesOf(node: NodeId): ReadonlySet<EdgeId> {
    return edgesByNode.get(node) ?? (EMPTY_ID_SET as ReadonlySet<EdgeId>)
  }

  /** The free end points of the edges whose both ends resolve. */
  function resolvedFreeEndPoints(): Point[] {
    const points: Point[] = []
    for (const edge of edges.values()) {
      const { fromPoint, toPoint } = edge.path
      if (
        (fromPoint || toPoint) &&
        endResolved(edge.from, fromPoint) &&
        endResolved(edge.to, toPoint)
      ) {
        if (fromPoint) points.push(fromPoint)
        if (toPoint) points.push(toPoint)
      }
    }
    return points
  }

  /** A node for the snapshot: a group with its measured box, a custom shape reduced to its kind, its ports. */
  function snapshotNodeOf(node: NodeEntry): DiagramStructureNode {
    let entry: NodeEntry | Omit<NodeEntry, "group" | "padding"> = node.group
      ? groupSnapshotOf(node)
      : node
    if (node.shape.kind === "custom") entry = { ...entry, shape: { kind: "custom" } as ShapeSpec }
    const portIds = portsByNode.get(entry.id)
    const result = portIds
      ? {
          ...entry,
          ports: [...portIds].flatMap((portId) => {
            const port = ports.get(portId)
            return port ? [{ id: portId, label: port.label, anchor: { ...port.anchor } }] : []
          }),
        }
      : entry
    return result as DiagramStructureNode
  }

  /** A group for the snapshot: its `group`/`padding` dropped, its position and size from its measured bounds. */
  function groupSnapshotOf(node: NodeEntry): Omit<NodeEntry, "group" | "padding"> {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { group, padding, ...rest } = node
    const bounds = absoluteBounds.get(node.id)
    const position = absolutePositions.get(node.id)
    return bounds && position
      ? {
          ...rest,
          x: bounds.x - position.x,
          y: bounds.y - position.y,
          width: bounds.width,
          height: bounds.height,
        }
      : rest
  }

  return {
    registerNode: (id, input) => register("node", id, input),
    registerEdge: (id, input) => register("edge", id, input),
    registerPort: (id, input) => register("port", id, input),
    sweepPorts(node) {
      if (portsByNode.has(node)) enqueue({ type: "sweep", node })
    },
    flush,
    subscribe: (listener) => {
      subscribers.add(listener)
      return () => subscribers.delete(listener)
    },
    getVersion: () => version,
    getNode: (id) => nodes.get(id),
    getEdge: (id) => edges.get(id),
    getPort: (id) => ports.get(id),
    portsOf: (node) => portsByNode.get(node) ?? (EMPTY_ID_SET as ReadonlySet<PortId>),
    has: (id) => nodes.has(id) || edges.has(id) || ports.has(id),
    getAbsoluteBounds: (id) => absoluteBounds.get(id),
    getAbsolutePosition: (id) => absolutePositions.get(id),
    getContentBounds() {
      if (contentBoundsCache.version !== version) {
        let minX = 1 / 0
        let minY = 1 / 0
        let maxX = -1 / 0
        let maxY = -1 / 0
        for (const bounds of absoluteBounds.values()) {
          minX = Math.min(minX, bounds.x)
          minY = Math.min(minY, bounds.y)
          maxX = Math.max(maxX, bounds.x + bounds.width)
          maxY = Math.max(maxY, bounds.y + bounds.height)
        }
        for (const point of resolvedFreeEndPoints()) {
          minX = Math.min(minX, point.x)
          minY = Math.min(minY, point.y)
          maxX = Math.max(maxX, point.x)
          maxY = Math.max(maxY, point.y)
        }
        contentBoundsCache.version = version
        contentBoundsCache.rect =
          minX <= maxX ? { x: minX, y: minY, width: maxX - minX, height: maxY - minY } : null
      }
      return contentBoundsCache.rect
    },
    edgesOf,
    childrenOf: (parent) => childrenByParent.get(parent) ?? (EMPTY_ID_SET as ReadonlySet<NodeId>),
    isEdgeResolved(id) {
      const edge = edges.get(id)
      return (
        !!edge &&
        endResolved(edge.from, edge.path.fromPoint) &&
        endResolved(edge.to, edge.path.toPoint)
      )
    },
    queryNodes: (rect) => spatialIndex.query(rect),
    itemIds: () => [...nodes.keys(), ...edges.keys()],
    snapshot() {
      const structure: DiagramStructure = { nodes: {}, edges: {} }
      for (const node of nodes.values()) structure.nodes[node.id] = snapshotNodeOf(node)
      for (const edge of edges.values()) {
        const { fromAnchor, toAnchor, fromPoint, toPoint, fromGap, toGap, ...pathWithEnds } =
          edge.path
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { route, ...path } = pathWithEnds as typeof pathWithEnds & { route?: PathRoute }
        structure.edges[edge.id] = {
          ...edge,
          from: edge.from ?? ({ ...fromPoint } as Point),
          to: edge.to ?? ({ ...toPoint } as Point),
          ...(fromAnchor && edge.fromPort === undefined ? { fromAnchor } : {}),
          ...(toAnchor && edge.toPort === undefined ? { toAnchor } : {}),
          ...(fromGap !== undefined ? { fromGap } : {}),
          ...(toGap !== undefined ? { toGap } : {}),
          path,
        } as DiagramStructureEdge
      }
      return structure
    },
    addExtension: (extension) => {
      extensions.add(extension)
      return () => extensions.delete(extension)
    },
  }
}

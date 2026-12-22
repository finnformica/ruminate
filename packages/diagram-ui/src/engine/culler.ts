// Ported from diagram-ui's docs-site bundle (module 48670). See README.md.
// The culler (the inner IIFE at 4455 of the original): which nodes and edges are mounted, from
// the visible area with a margin; mounting happens in chunks by distance, within a frame budget.
import type { EdgeGeometryStore } from "./edge-geometry-store"
import type { GraphStore } from "./graph-store"
import type { AnimationEnv } from "./types"
import { inflateRect, rectsIntersect } from "../motion/geometry"
import { defaultAnimationEnv } from "../motion/transitions"
import type { EdgeId, ItemId, NodeId, Rect } from "../types"

type FrameScheduler = AnimationEnv["frames"]
type FrameHandle = ReturnType<NonNullable<FrameScheduler>["request"]>

export interface CullerOptions {
  frames?: FrameScheduler
  /** The least items mounted per frame (default 24); the chunk grows while the budget allows. */
  chunk?: number
  /** Milliseconds a chunk may take (default 12). */
  budget?: number
  /** Runs a callback after the next paint; null to never adapt the chunk. */
  afterPaint?: ((run: () => void) => void) | null
}

export interface Culler {
  setVisibleArea(area: Rect | null): void
  isVisible(id: NodeId): boolean
  subscribe(id: NodeId, listener: () => void): () => void
  isEdgeVisible(id: EdgeId): boolean
  subscribeEdge(id: EdgeId, listener: () => void): () => void
  /** Keeps an item (and the node a port is on) mounted; returns the unpin. */
  pin(id: ItemId): () => void
  dispose(): void
}

/** A queued mount: the item, whether it is an edge, its squared distance from the view's centre. */
interface QueuedMount {
  id: string
  edge: boolean
  d: number
}

/** An after-paint scheduler over a MessageChannel: callbacks run after the next paint, in order; null without MessageChannel. */
function afterPaintScheduler(): ((run: () => void) => void) | null {
  if (typeof MessageChannel !== "function") return null
  let channel: MessageChannel | null = null
  const callbacks: (() => void)[] = []
  return (run) => {
    if (!channel) {
      const next = new MessageChannel()
      next.port1.onmessage = () => {
        callbacks.shift()?.()
        if (callbacks.length > 0 || channel !== next) return
        next.port1.close()
        channel = null
      }
      channel = next
    }
    const port = channel.port2
    queueMicrotask(() => {
      callbacks.push(run)
      port.postMessage(null)
    })
  }
}

// Builds the culler: chunked mounting by distance from the view, with a frame budget that adapts the chunk size
export function createCuller(
  store: GraphStore,
  margin = 0.5,
  edges: EdgeGeometryStore | undefined,
  options: CullerOptions = {},
): Culler {
  const frames = options.frames === undefined ? defaultAnimationEnv.frames : options.frames
  const minChunk = Math.max(1, options.chunk ?? 24)
  const budget = options.budget ?? 12
  const afterPaint = options.afterPaint === undefined ? afterPaintScheduler() : options.afterPaint
  let chunk = minChunk
  let disposed = false
  const pendingNodes = new Set<NodeId>()
  const pendingEdges = new Set<EdgeId>()
  let queue: QueuedMount[] = []
  let queueIndex = 0
  let queueSorted = false
  let frameHandle: FrameHandle | null = null
  let visibleArea: Rect | null = null
  /** The visible area grown by the margin: what gets mounted. */
  let mountArea: Rect | null = null
  /** The nodes in the mount area, with their ancestors. */
  let nodesInArea = new Set<NodeId>()
  const nodeListeners = new Map<NodeId, Set<() => void>>()
  const nodeMounted = new Map<NodeId, boolean>()
  const pins = new Map<ItemId, number>()

  /** A pinned item is the node, or inside it. */
  function pinnedInside(nodeId: NodeId): boolean {
    if (pins.size === 0) return false
    for (const pinnedId of pins.keys()) {
      let id: NodeId | undefined = store.getPort(pinnedId)?.node ?? pinnedId
      while (id !== undefined) {
        if (id === nodeId) return true
        id = store.getNode(id)?.parentId
      }
    }
    return false
  }

  function nodeShouldMount(id: NodeId): boolean {
    return !(mountArea && store.getAbsoluteBounds(id)) || nodesInArea.has(id) || pinnedInside(id)
  }

  const edgeListeners = new Map<EdgeId, Set<() => void>>()
  const edgeMounted = new Map<EdgeId, boolean>()

  function edgeShouldMount(id: EdgeId): boolean {
    const geometry = edges?.get(id)
    return !!geometry && (!mountArea || pins.has(id) || rectsIntersect(geometry.bounds, mountArea))
  }

  function setNodeMounted(id: NodeId, mounted: boolean): void {
    nodeMounted.set(id, mounted)
    const listeners = nodeListeners.get(id)
    if (listeners) for (const listener of listeners) listener()
  }

  function setEdgeMounted(id: EdgeId, mounted: boolean): void {
    edgeMounted.set(id, mounted)
    const listeners = edgeListeners.get(id)
    if (listeners) for (const listener of listeners) listener()
  }

  /** Re-decides the given edges: unmounts and pinned mounts apply at once, the rest queue. */
  function updateEdges(ids: Iterable<EdgeId>, scheduleNow = true): void {
    for (const id of ids) {
      if (!edgeListeners.has(id)) continue
      const mounted = edgeShouldMount(id)
      if (edgeMounted.get(id) === mounted) {
        pendingEdges.delete(id)
        continue
      }
      if (!mounted || pins.has(id)) {
        pendingEdges.delete(id)
        setEdgeMounted(id, mounted)
      } else pendingEdges.add(id)
    }
    queueSorted = false
    if (scheduleNow) schedule()
  }

  /** Squared distance from the visible area's centre to a rect's. */
  function distanceSq(bounds: Rect | undefined): number {
    if (!bounds || !visibleArea) return 0
    const dx = bounds.x + bounds.width / 2 - (visibleArea.x + visibleArea.width / 2)
    const dy = bounds.y + bounds.height / 2 - (visibleArea.y + visibleArea.height / 2)
    return dx * dx + dy * dy
  }

  /** Mounts the pending items: all at once when few or without frames, else a chunk per frame. */
  function schedule(): void {
    const pending = pendingNodes.size + pendingEdges.size
    if (pending === 0) {
      if (frameHandle !== null) frames?.cancel(frameHandle)
      frameHandle = null
      return
    }
    if (!frames || (pending <= minChunk && frameHandle === null)) {
      const nodes = [...pendingNodes]
      const edgeIds = [...pendingEdges]
      pendingNodes.clear()
      pendingEdges.clear()
      for (const id of nodes) setNodeMounted(id, true)
      for (const id of edgeIds) setEdgeMounted(id, true)
    } else if (frameHandle === null) {
      if (frames.inFrame?.()) runChunk()
      else frameHandle = frames.request(runChunk)
    }
  }

  /** The chunk last run: when it started, and when the next chunk started (its end). */
  let lastChunk: { start: number; end: number | null } | null = null

  /** Mounts up to `limit` pending items, nearest first; returns how many. */
  function mountChunk(limit: number): number {
    if (!queueSorted) {
      queue = []
      queueIndex = 0
      for (const id of pendingNodes)
        queue.push({ id, edge: false, d: distanceSq(store.getAbsoluteBounds(id)) })
      for (const id of pendingEdges)
        queue.push({ id, edge: true, d: distanceSq(edges?.get(id)?.bounds) })
      queue.sort((a, b) => a.d - b.d)
      queueSorted = true
    }
    let mounted = 0
    while (mounted < limit && queueIndex < queue.length) {
      const entry = queue[queueIndex++]
      if (entry.edge ? pendingEdges.delete(entry.id) : pendingNodes.delete(entry.id)) {
        if (entry.edge) setEdgeMounted(entry.id, true)
        else setNodeMounted(entry.id, true)
        mounted++
      }
    }
    return mounted
  }

  /** One frame of mounting; measures itself after paint and grows or shrinks the chunk to fit the budget. */
  function runChunk(): void {
    frameHandle = null
    if (!frames) return
    const start = frames.now()
    if (lastChunk) lastChunk.end ??= start
    const requested = chunk
    const mounted = mountChunk(requested)
    if (pendingNodes.size + pendingEdges.size === 0) {
      queue = []
      queueIndex = 0
      if (frameHandle !== null) frames.cancel(frameHandle)
      frameHandle = null
    } else frameHandle ??= frames.request(runChunk)
    if (!afterPaint || mounted === 0) return
    const thisChunk = { start, end: null as number | null }
    lastChunk = thisChunk
    afterPaint(() => {
      if (lastChunk === thisChunk) lastChunk = null
      const full = mounted === requested
      const elapsed = (thisChunk.end ?? frames.now()) - start
      if (disposed || (!full && elapsed <= budget)) return
      chunk = Math.max(
        minChunk,
        Math.min(
          elapsed > 0 ? Math.floor((requested * budget) / elapsed) : 2 * requested,
          2 * requested,
        ),
      )
    })
  }

  /** Re-decides every subscribed node: unmounts, pinned and unmeasured nodes apply at once, the rest queue. */
  function updateNodes(scheduleNow = true): void {
    if (mountArea) {
      const inArea = new Set<NodeId>()
      for (const nodeId of store.queryNodes(mountArea)) {
        let id: NodeId | undefined = nodeId
        while (id !== undefined && !inArea.has(id)) {
          inArea.add(id)
          id = store.getNode(id)?.parentId
        }
      }
      nodesInArea = inArea
    }
    for (const id of nodeListeners.keys()) {
      const mounted = nodeShouldMount(id)
      if (nodeMounted.get(id) === mounted) {
        pendingNodes.delete(id)
        continue
      }
      if (!mounted || pinnedInside(id) || !store.getAbsoluteBounds(id)) {
        pendingNodes.delete(id)
        setNodeMounted(id, mounted)
      } else pendingNodes.add(id)
    }
    queueSorted = false
    if (scheduleNow) schedule()
  }

  function refresh(): void {
    updateNodes(false)
    updateEdges([...edgeListeners.keys()], false)
    schedule()
  }

  const unsubscribeStore = store.subscribe((diff) => {
    if (
      diff.geometryChanged.length > 0 ||
      diff.nodes.added.length > 0 ||
      diff.nodes.removed.length > 0
    ) {
      updateNodes()
    }
  })
  const unsubscribeEdges = edges?.subscribeChanges(updateEdges)

  return {
    setVisibleArea(area) {
      if (!area || area.width <= 0 || area.height <= 0) {
        if (visibleArea === null) return
        visibleArea = null
        mountArea = null
        refresh()
        return
      }
      if (visibleArea) {
        const slack = inflateRect(
          visibleArea,
          (visibleArea.width * margin) / 2,
          (visibleArea.height * margin) / 2,
        )
        const within =
          area.x >= slack.x &&
          area.y >= slack.y &&
          area.x + area.width <= slack.x + slack.width &&
          area.y + area.height <= slack.y + slack.height
        const scale = area.width / visibleArea.width
        if (within && scale > 0.8 && scale < 1.25) return
      }
      visibleArea = area
      mountArea = inflateRect(area, area.width * margin, area.height * margin)
      refresh()
    },
    isVisible: (id) => nodeMounted.get(id) ?? nodeShouldMount(id),
    subscribe(id, listener) {
      let listeners = nodeListeners.get(id)
      if (!listeners) {
        listeners = new Set()
        nodeListeners.set(id, listeners)
        nodeMounted.set(id, nodeShouldMount(id))
      }
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
        if (listeners.size === 0) {
          nodeListeners.delete(id)
          nodeMounted.delete(id)
          pendingNodes.delete(id)
        }
      }
    },
    isEdgeVisible: (id) => edgeMounted.get(id) ?? edgeShouldMount(id),
    subscribeEdge(id, listener) {
      let listeners = edgeListeners.get(id)
      if (!listeners) {
        listeners = new Set()
        edgeListeners.set(id, listeners)
        edgeMounted.set(id, edgeShouldMount(id))
      }
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
        if (listeners.size === 0) {
          edgeListeners.delete(id)
          edgeMounted.delete(id)
          pendingEdges.delete(id)
        }
      }
    },
    pin(id) {
      pins.set(id, (pins.get(id) ?? 0) + 1)
      refresh()
      let released = false
      return () => {
        if (released) return
        released = true
        const count = (pins.get(id) ?? 1) - 1
        if (count > 0) pins.set(id, count)
        else pins.delete(id)
        refresh()
      }
    },
    dispose() {
      disposed = true
      unsubscribeStore()
      unsubscribeEdges?.()
      if (frameHandle !== null) frames?.cancel(frameHandle)
      frameHandle = null
      pendingNodes.clear()
      pendingEdges.clear()
      queue = []
    },
  }
}

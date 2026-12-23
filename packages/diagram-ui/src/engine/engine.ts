// Ported from diagram-ui's docs-site bundle (module 48670). See README.md.
// `createEngine`, split from one 2400-line statement in the bundle: the stores it builds live in
// graph-store.ts, viewport-store.ts, edge-geometry-store.ts, culler.ts, layers-store.ts,
// selection-store.ts, focus-store.ts, edge-ends-store.ts and shortcuts-store.ts; this file wires
// them, adds the item registry, focus landing, reveal and the announcer, and builds the `api`.
import {
  EDGE_OWNER_ATTRIBUTES,
  EMPTY_RECT,
  KEYBOARD_MOVE_INTERACTION,
  VIEW_INTERACTIONS,
} from "./contexts"
import { createCuller } from "./culler"
import { createEdgeEndsStore } from "./edge-ends-store"
import { createEdgeGeometryStore } from "./edge-geometry-store"
import { createFocusStore } from "./focus-store"
import { createGraphStore } from "./graph-store"
import { boundsOfItems, portPointOf } from "./item-bounds"
import { createLayersStore } from "./layers-store"
import { DEFAULT_MESSAGES } from "./messages"
import { createSelectionStore } from "./selection-store"
import { createShortcutsStore } from "./shortcuts-store"
import { createSlotStore } from "./slot-store"
import type {
  Announcer,
  DiagramMessages,
  Engine,
  FocusItemOptions,
  InteractionStore,
  RevealOptions,
  SlotStore,
} from "./types"
import { createViewportStore } from "./viewport-store"
import { groupLiveBoundsStoreCreate, liveOverridesStoreCreate } from "../geometry/live-geometry"
import { absoluteContentOriginOf } from "../geometry/node-tree-geometry"
import { clampNumber, diagramToScreenPoint, screenToDiagramPoint } from "../motion/geometry"
import { closestPointOnPath, flattenSegments } from "../motion/path-geometry"
import type {
  DiagramApi,
  FocusChangeReason,
  ItemId,
  NodeId,
  Point,
  Rect,
  Transition,
  Viewport,
} from "../types"

/** Where a pending `focusItem` waits for its element: the id, the culler pin, and how to land. */
interface PendingFocus {
  id: ItemId
  release: () => void
  from: ItemId | undefined
  reason: FocusChangeReason
}

/** The viewport that brings a box into the open area with a margin, or the same viewport when it already is. */
function viewportRevealing(viewport: Viewport, area: Rect, bounds: Rect, margin = 24): Viewport {
  const axis = (
    offset: number,
    areaStart: number,
    areaExtent: number,
    start: number,
    length: number,
  ): number => {
    const low = start * viewport.zoom + offset
    const high = (start + length) * viewport.zoom + offset
    if (high - low > areaExtent - 2 * margin)
      return areaStart + areaExtent / 2 - (start + length / 2) * viewport.zoom
    if (low < areaStart + margin) return offset + areaStart + margin - low
    if (high > areaStart + areaExtent - margin)
      return offset + areaStart + areaExtent - margin - high
    return offset
  }
  const x = axis(viewport.x, area.x ?? 0, area.width, bounds.x, bounds.width)
  const y = axis(viewport.y, area.y ?? 0, area.height, bounds.y, bounds.height)
  return x === viewport.x && y === viewport.y ? viewport : { x, y, zoom: viewport.zoom }
}

/** The box around a list of points, or null for none. */
function pointsBounds(points: readonly Point[]): Rect | null {
  const first = points[0]
  if (!first) return null
  let minX = first.x
  let minY = first.y
  let maxX = first.x
  let maxY = first.y
  for (const point of points) {
    if (point.x < minX) minX = point.x
    else if (point.x > maxX) maxX = point.x
    if (point.y < minY) minY = point.y
    else if (point.y > maxY) maxY = point.y
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY }
}

/** Which interactions are under way, by name. */
function createInteractionStore(): InteractionStore {
  const active = new Set<string>()
  const listeners = new Set<() => void>()
  const editingExcept = (except?: string): boolean => {
    for (const name of active) if (!VIEW_INTERACTIONS.has(name) && name !== except) return true
    return false
  }
  return {
    active: () => active.size > 0,
    editing: () => editingExcept(),
    hidesToolbar: () => editingExcept(KEYBOARD_MOVE_INTERACTION),
    has: (name) => active.has(name),
    set(name, on) {
      if (active.has(name) !== on) {
        if (on) active.add(name)
        else active.delete(name)
        for (const listener of listeners) listener()
      }
    },
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

// Builds the whole diagram engine for one Root: store (registerNode/Edge/Port, flush, snapshot, getContentBounds), viewport store (pan/zoom/pinch/fit/panBounds/zoomLevels/transitions), motion, groups, edge geometry store (drafts, hops, spread, morph/interpolate transitions), culler (chunked mounting by distance with a frame budget), layers (z values), selection store, interaction flags, focus store, edge-end state, shortcuts list, the `api` returned by useDiagram(), item registry and announcer slots
export function createEngine(
  initialSelection: ItemId[] = [],
  summaryId = "diagram-summary",
): Engine {
  const store = createGraphStore({ schedule: queueMicrotask })
  const viewport = createViewportStore({ x: 0, y: 0, zoom: 1 })
  const motion = liveOverridesStoreCreate()
  const groups = groupLiveBoundsStoreCreate(store, motion)
  const edges = createEdgeGeometryStore(store, motion)
  const culler = createCuller(store, 0.5, edges)
  const layers = createLayersStore()
  const selection = createSelectionStore(initialSelection, {
    isPort: (id) => store.getPort(id) !== undefined,
  })
  store.subscribe((diff) => {
    const removed = [...diff.nodes.removed, ...diff.edges.removed]
    if (removed.length > 0) selection.removeItems(removed)
    if (diff.ports.added.length > 0) selection.dropPorts(diff.ports.added)
  })
  const background: SlotStore<HTMLElement> = createSlotStore()
  const overlay: SlotStore<HTMLElement> = createSlotStore()
  const edgeHandles: SlotStore<HTMLElement> = createSlotStore()
  const content: SlotStore<HTMLElement> = createSlotStore()
  const interaction = createInteractionStore()
  const portalled = new Set<Element>()
  const contents: Engine["contents"] = new Map()
  const contentChanged: Engine["contentChanged"] = new Set()
  const viewportElement: { current: HTMLElement | null } = { current: null }
  const contains = (node: Node | null | undefined): boolean =>
    !!node &&
    (!!viewportElement.current?.contains(node) ||
      [...portalled].some((element) => element.contains(node)))
  const focus = createFocusStore(store, selection)
  const ends = createEdgeEndsStore(store, selection, focus)

  // The tab stop stays mounted: pinned in the culler while it is one
  let tabStopUnpin: (() => void) | null = null
  let lastTabStop: ItemId | null = null
  focus.subscribeAll(() => {
    const tabStop = focus.getTabStop()
    if (tabStop === lastTabStop) return
    const previous = tabStopUnpin
    lastTabStop = tabStop
    tabStopUnpin = tabStop === null ? null : culler.pin(tabStop)
    previous?.()
  })

  const items = new Map<ItemId, HTMLElement>()
  let pendingFocus: PendingFocus | null = null
  const focusReason: { current: FocusChangeReason } = { current: "keyboard" }
  const landing = { current: false }
  /** Tells the focus store, then moves DOM focus to the element with `landing` set so the viewport's focus handler stands back. */
  const landOn = (id: ItemId, element: HTMLElement, from: ItemId | undefined): void => {
    focus.setFocused(id, from === undefined ? {} : { from })
    landing.current = true
    try {
      element.focus({ preventScroll: true })
    } finally {
      landing.current = false
    }
  }
  /** An item whose element unmounted while it had focus: focus lands back on it if it re-registers in the same tick. */
  let refocusId: ItemId | null = null

  function reveal(id: ItemId, options: RevealOptions = {}): void {
    const area = viewport.getOpenArea()
    const nodeId = store.getNode(id) ? id : store.getPort(id)?.node
    const bounds =
      nodeId === undefined
        ? boundsOfItems([id], edges, store, { settled: options.settled ?? false })
        : store.getAbsoluteBounds(nodeId)
    if (!area || !bounds) return
    const target = viewport.getTarget()
    const revealed = viewportRevealing(target, area, bounds)
    if (revealed !== target) {
      viewport.moveTo(revealed, {
        reason: options.reason ?? "focus",
        ...(options.transition ? { transition: options.transition } : {}),
      })
    }
  }

  let cancelFocusWait: (() => void) | null = null
  const stopFocusWait = (): void => {
    cancelFocusWait?.()
    cancelFocusWait = null
  }

  function focusItem(id: ItemId, options: FocusItemOptions = {}): void {
    const reason = options.reason ?? "api"
    stopFocusWait()
    store.flush()
    if (!store.has(id)) {
      const unsubscribe = store.subscribe(() => {
        if (store.has(id)) {
          stopFocusWait()
          queueMicrotask(() => focusItem(id, options))
        }
      })
      const timer = setTimeout(() => {
        stopFocusWait()
      }, 1e3)
      cancelFocusWait = () => {
        unsubscribe()
        clearTimeout(timer)
      }
      return
    }
    pendingFocus?.release()
    pendingFocus = null
    if (options.reveal !== false) reveal(id)
    const element = items.get(id)
    if (element) {
      focusReason.current = reason
      landOn(id, element, options.from)
      return
    }
    pendingFocus = { id, release: culler.pin(id), from: options.from, reason }
  }

  focus.subscribeLost((fallback) => {
    refocusId = null
    queueMicrotask(() => {
      const active = typeof document === "undefined" ? null : document.activeElement
      const root = viewportElement.current
      if (!active || active === document.body || contains(active)) {
        if (fallback !== null) focusItem(fallback, { reason: "unmount" })
        else root?.focus({ preventScroll: true })
      }
    })
  })

  const messages: { current: DiagramMessages } = { current: DEFAULT_MESSAGES }
  const announcer: { current: Announcer | null } = { current: null }
  /** The viewport element's client position: what screen points are relative to. */
  const viewportOrigin = (): Point => {
    const rect = viewportElement.current?.getBoundingClientRect()
    return rect ? { x: rect.left, y: rect.top } : { x: 0, y: 0 }
  }
  /** Where a node's children's coordinates start; the origin without a node. */
  const contentOriginOf = (nodeId: NodeId | undefined): Point =>
    nodeId ? (absoluteContentOriginOf(store, nodeId) ?? { x: 0, y: 0 }) : { x: 0, y: 0 }
  const announceZoom = (): void => {
    const percent = Math.round(100 * viewport.getTarget().zoom)
    announcer.current?.announce("viewport", messages.current.zoomed(percent))
  }
  /** The keyboard's zoom step (x1.2) from where the view is going; nothing at a limit. */
  const zoomStep = (direction: "in" | "out", transition: Transition | undefined): void => {
    if (!viewportElement.current) return
    const zoom = viewport.getTarget().zoom
    const limits = viewport.getZoomLimits()
    const next =
      (direction === "in" && zoom >= limits.maxZoom - 1e-6) ||
      (direction === "out" && zoom <= limits.minZoom + 1e-6)
        ? null
        : clampNumber(direction === "in" ? 1.2 * zoom : zoom / 1.2, limits.minZoom, limits.maxZoom)
    if (next !== null) {
      viewport.zoomTo(next, { transition })
      announceZoom()
    }
  }

  const api: DiagramApi = {
    select(ids) {
      store.flush()
      selection.request(ids, "api")
    },
    focus: (id, options = {}) =>
      focusItem(id, options.reveal === undefined ? {} : { reveal: options.reveal }),
    getViewport: () => viewport.get(),
    getVisibleBounds: () => viewport.getVisibleBounds() ?? EMPTY_RECT,
    fitView(options = {}) {
      store.flush()
      const bounds = options.ids
        ? boundsOfItems(options.ids, edges, store, { settled: true })
        : store.getContentBounds()
      viewport.fit(bounds, {
        ...(options.padding === undefined ? {} : { padding: options.padding }),
        transition: options.transition,
      })
      if (viewportElement.current && bounds) announceZoom()
    },
    zoomTo(zoom, options = {}) {
      viewport.zoomTo(zoom, {
        ...(options.around ? { around: options.around } : {}),
        transition: options.transition,
      })
    },
    zoomIn: (options = {}) => zoomStep("in", options.transition),
    zoomOut: (options = {}) => zoomStep("out", options.transition),
    panTo(point, options = {}) {
      viewport.panTo(point, { transition: options.transition })
    },
    reveal(id, options = {}) {
      store.flush()
      if (store.has(id)) {
        reveal(id, {
          reason: "api",
          settled: true,
          ...(options.transition ? { transition: options.transition } : {}),
        })
      }
    },
    centerOn(id, options = {}) {
      store.flush()
      const bounds = boundsOfItems([id], edges, store, { settled: true })
      const center = bounds
        ? { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 }
        : store.getAbsolutePosition(id)
      if (center) viewport.panTo(center, { transition: options.transition })
    },
    screenToDiagram(point, options = {}) {
      const origin = viewportOrigin()
      const diagramPoint = screenToDiagramPoint(viewport.get(), {
        x: point.x - origin.x,
        y: point.y - origin.y,
      })
      const contentOrigin = contentOriginOf(options.relativeTo)
      return { x: diagramPoint.x - contentOrigin.x, y: diagramPoint.y - contentOrigin.y }
    },
    diagramToScreen(point, options = {}) {
      const contentOrigin = contentOriginOf(options.relativeTo)
      const screenPoint = diagramToScreenPoint(viewport.get(), {
        x: point.x + contentOrigin.x,
        y: point.y + contentOrigin.y,
      })
      const origin = viewportOrigin()
      return { x: screenPoint.x + origin.x, y: screenPoint.y + origin.y }
    },
    getBounds(id) {
      store.flush()
      const node = edges.nodeGeometry(id)
      if (node) return { ...node.bounds }
      const edge = edges.get(id)
      if (edge) return pointsBounds(flattenSegments(edge.segments))
      const portPoint = portPointOf(id, edges, store, false)
      return portPoint ? { ...portPoint, width: 0, height: 0 } : null
    },
    nearestOnEdge(id, point) {
      store.flush()
      const edge = edges.get(id)
      return (edge && closestPointOnPath(edge.segments, point)) ?? null
    },
    snapshot: () => {
      store.flush()
      return store.snapshot()
    },
    announce(message) {
      announcer.current?.announce("app", message)
    },
  }

  return {
    store,
    viewport,
    culler,
    motion,
    groups,
    selection,
    edges,
    layers,
    background,
    overlay,
    edgeHandles,
    content,
    interaction,
    selectionToolbar: { current: null },
    shortcuts: createShortcutsStore(),
    portalled,
    contains,
    selectionBox: { current: null },
    draw: { current: null },
    nodeDrag: { current: null },
    nodeResize: { current: null },
    deleteKey: { current: null },
    connect: { current: null },
    pathEdit: { current: null },
    contents,
    contentChanged,
    contentMove: { current: null },
    edgeMove: { current: null },
    dropArrived: { current: null },
    api,
    viewportElement,
    focus,
    ends,
    items: {
      get: (id) => items.get(id),
      register(id, element) {
        items.set(id, element)
        if (pendingFocus?.id === id) {
          const { release, from, reason } = pendingFocus
          pendingFocus = null
          focusReason.current = reason
          landOn(id, element, from)
          release()
        } else if (refocusId === id) {
          refocusId = null
          const { activeElement, body } = element.ownerDocument
          if (!(activeElement && activeElement !== body)) landOn(id, element, undefined)
        }
        return () => {
          if (items.get(id) !== element) return
          items.delete(id)
          if (focus.getFocused() === id) {
            const active = element.ownerDocument.activeElement
            const owner = active?.closest(
              "[data-diagram-edge-content],[data-diagram-edge-handle],[data-diagram-path-handles]",
            )
            if (
              element.contains(active) ||
              EDGE_OWNER_ATTRIBUTES.some((attribute) => owner?.getAttribute(attribute) === id)
            ) {
              refocusId = id
              queueMicrotask(() => {
                refocusId = null
              })
            }
          }
        }
      },
    },
    focusItem,
    focusReason,
    reveal,
    landing,
    messages,
    announce: (channel, message) => announcer.current?.announce(channel, message),
    withdraw: (channel) => announcer.current?.withdraw(channel),
    announcer,
    summaryId,
  }
}

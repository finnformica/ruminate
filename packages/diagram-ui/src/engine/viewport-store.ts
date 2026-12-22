// Ported from diagram-ui's docs-site bundle (module 48670). See README.md.
// The viewport store (the inner IIFE at 3402 of the original): the current, settled and target
// viewports, pan/zoom/pinch/fit, pan bounds and zoom limits, zoom levels, transitions.
import type { AnimationEnv, CssTimingReader } from "./types"
import {
  applyInsets,
  clampNumber,
  diagramToScreenPoint,
  insetsEqual,
  pickZoomLevel,
  pointMidpoint,
  rectCenter,
  screenToDiagramPoint,
  unsignZero,
  viewportCenteredOn,
  viewportsEqual,
  zoomViewportAround,
  ZERO_INSETS,
} from "../motion/geometry"
import { defaultAnimationEnv, runTransition } from "../motion/transitions"
import { numberOrDefault } from "../util/number-guards"
import type {
  Insets,
  Point,
  Rect,
  Transition,
  Viewport,
  ViewportChangeReason,
  ZoomLevels,
} from "../types"

interface Size {
  width: number
  height: number
}

/** The Viewport's props the store needs. */
interface ViewportOptions {
  minZoom: number
  maxZoom: number
  zoomLevels: ZoomLevels | null
  /** The area the view may not leave, read when a move is constrained; null for none. */
  panBounds: (() => Rect | null | undefined) | null
  /** Reads the CSS timing a `css` transition uses. */
  cssTiming: CssTimingReader | null
}

interface ViewportMoveOptions {
  reason?: ViewportChangeReason
  transition?: Transition | null
}

/** A running viewport transition: where it goes, and how to stop it. */
interface RunningMove {
  target: Viewport
  handle: { stop(): void } | null
}

export interface ViewportStore {
  get(): Viewport
  /** The viewport the last settled change left (what `onViewportChange` last reported). */
  getSettled(): Viewport
  /** Where a running transition goes, else the current viewport. */
  getTarget(): Viewport
  init(viewport: Viewport): void
  getSize(): Size | null
  getLevel(): string | null
  getZoomLimits(): { minZoom: number; maxZoom: number }
  /** The whole viewport in diagram coordinates; null before it has a size. */
  getVisibleBounds(): Rect | null
  /** The viewport less its insets, in screen pixels; null before it has a size. */
  getOpenArea(): Rect | null
  /** The viewport less its insets, in diagram coordinates; null before it has a size. */
  getOpenBounds(): Rect | null
  setSize(size: Size | null): void
  setInsets(insets: Insets): void
  setOptions(options: Partial<ViewportOptions>): void
  /** Jumps to a viewport (a gesture's move: stops any transition, does not settle). */
  update(viewport: Viewport): void
  moveTo(viewport: Viewport, options?: ViewportMoveOptions): void
  stop(): void
  settle(reason: ViewportChangeReason): void
  /** A controlled `viewport` prop: moves there and remembers it as external. */
  setExternal(viewport: Viewport): void
  /** TODO(port): the Viewport passes a third `reason` argument that this store ignores. */
  panBy(dx: number, dy: number, reason?: ViewportChangeReason): void
  zoomBy(factor: number, around?: Point): void
  pinch(from: [Point, Point], to: [Point, Point]): void
  zoomTo(zoom: number, options?: ViewportMoveOptions & { around?: Point }): void
  panTo(point: Point, options?: ViewportMoveOptions & { whole?: boolean }): void
  fit(bounds: Rect | null | undefined, options?: ViewportMoveOptions & { padding?: number }): void
  subscribe(listener: (viewport: Viewport) => void): () => void
  subscribeSettled(
    listener: (
      viewport: Viewport,
      details: { reason: ViewportChangeReason; external: boolean },
    ) => void,
  ): () => void
  subscribeLevel(listener: (level: string | null) => void): () => void
  subscribeLimits(listener: () => void): () => void
  subscribeInsets(listener: () => void): () => void
}

/** Keeps a viewport inside the pan bounds: an axis that fits is clamped to the bounds, one that does not is clamped so no empty space shows. */
function constrainToPanBounds(viewport: Viewport, size: Size, panBounds: Rect | null): Viewport {
  if (!panBounds) return viewport
  const axis = (offset: number, extent: number, start: number, length: number): number => {
    const low = start * viewport.zoom
    const high = (start + length) * viewport.zoom
    const min = extent - high
    const max = -low
    return unsignZero(
      high - low >= extent
        ? Math.min(max, Math.max(min, offset))
        : Math.min(min, Math.max(max, offset)),
    )
  }
  return {
    x: axis(viewport.x, size.width, panBounds.x, panBounds.width),
    y: axis(viewport.y, size.height, panBounds.y, panBounds.height),
    zoom: viewport.zoom,
  }
}

/** The viewport at progress t between two: the zoom moves geometrically, the pan along the matching curve so the view glides straight. */
function interpolateViewport(from: Viewport, to: Viewport, t: number): Viewport {
  if (t === 0) return from
  if (t === 1) return to
  const ratio = to.zoom / from.zoom
  const zoom = from.zoom * ratio ** t
  const progress = Math.abs(ratio - 1) < 1e-9 ? t : (ratio ** t - 1) / (ratio - 1)
  return {
    x: from.x + (to.x - from.x) * progress,
    y: from.y + (to.y - from.y) * progress,
    zoom,
  }
}

/** The viewport that fits a rect in an area with padding, never zooming in past 1, within the zoom limits. */
function fittingViewport(
  bounds: Rect,
  area: Rect,
  limits: { padding: number; minZoom: number; maxZoom: number },
): Viewport {
  const availableWidth = Math.max(1, area.width - 2 * limits.padding)
  const availableHeight = Math.max(1, area.height - 2 * limits.padding)
  return viewportCenteredOn(
    {
      x: 0,
      y: 0,
      zoom: clampNumber(
        Math.min(
          Math.min(
            bounds.width > 0 ? availableWidth / bounds.width : 1 / 0,
            bounds.height > 0 ? availableHeight / bounds.height : 1 / 0,
          ),
          1,
        ),
        limits.minZoom,
        Math.max(limits.minZoom, limits.maxZoom),
      ),
    },
    { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 },
    area,
  )
}

// Builds the viewport store: pan/zoom/pinch/fit/panBounds/zoomLevels and the transitions between viewports
export function createViewportStore(
  initial: Viewport,
  env: AnimationEnv = defaultAnimationEnv,
): ViewportStore {
  let current: Viewport = { ...initial }
  let settled = current
  let size: Size | null = null
  let options: ViewportOptions = {
    minZoom: 0.2,
    maxZoom: 2,
    zoomLevels: null,
    panBounds: null,
    cssTiming: null,
  }
  let running: RunningMove | null = null
  /** The controlled `viewport` prop last set, and the viewport the store held when it was. */
  let external: Viewport | null = null
  let viewportAtExternal: Viewport | null = null
  let level: string | null = null
  let insets: Insets = ZERO_INSETS
  const listeners = new Set<(viewport: Viewport) => void>()
  const settledListeners = new Set<
    (viewport: Viewport, details: { reason: ViewportChangeReason; external: boolean }) => void
  >()
  const levelListeners = new Set<(level: string | null) => void>()
  const limitsListeners = new Set<() => void>()
  const insetsListeners = new Set<() => void>()
  const clampZoom = (zoom: number): number =>
    clampNumber(zoom, options.minZoom, Math.max(options.minZoom, options.maxZoom))

  /** A viewport within the zoom limits and the pan bounds. */
  function constrain(viewport: Viewport): Viewport {
    const zoomed =
      viewport.zoom === clampZoom(viewport.zoom)
        ? viewport
        : { ...viewport, zoom: clampZoom(viewport.zoom) }
    return size ? constrainToPanBounds(zoomed, size, options.panBounds?.() ?? null) : zoomed
  }

  function updateLevel(previous: string | null): void {
    const next = pickZoomLevel(current.zoom, options.zoomLevels, previous)
    if (next !== level) {
      level = next
      for (const listener of levelListeners) listener(level)
    }
  }

  function setCurrent(viewport: Viewport): void {
    if (!viewportsEqual(viewport, current)) {
      current = viewport
      for (const listener of listeners) listener(current)
      updateLevel(level)
    }
  }

  function settle(reason: ViewportChangeReason, isExternal: boolean): void {
    if (!viewportsEqual(settled, current)) {
      settled = current
      for (const listener of settledListeners) listener(current, { reason, external: isExternal })
    }
  }

  const openArea = (): Rect | null => (size ? applyInsets(size, insets) : null)
  const openCenter = (): Point => {
    const area = openArea()
    return area ? rectCenter(area) : { x: 0, y: 0 }
  }

  function stop(): void {
    const move = running
    running = null
    move?.handle?.stop()
  }

  function moveTo(
    viewport: Viewport,
    reason: ViewportChangeReason,
    transition: Transition | null | undefined,
    isExternal = false,
  ): void {
    const target = constrain(viewport)
    if (running && viewportsEqual(running.target, target)) return
    stop()
    const from = current
    const move: RunningMove = { target, handle: null }
    const finish = (): void => {
      running = null
      setCurrent(move.target)
      settle(reason, isExternal)
    }
    const handle =
      transition && size && !viewportsEqual(from, target)
        ? runTransition(
            transition,
            0,
            1,
            (t: number) => setCurrent(interpolateViewport(from, move.target, t)),
            finish,
            env,
            options.cssTiming ?? undefined,
          )
        : null
    if (handle) {
      move.handle = handle
      running = move
    } else finish()
  }

  const store: ViewportStore = {
    get: () => current,
    getSettled: () => settled,
    getTarget: () => running?.target ?? current,
    init(viewport) {
      settled = current = { ...viewport }
      level = pickZoomLevel(current.zoom, options.zoomLevels, null)
    },
    getSize: () => size,
    getLevel: () => level,
    getZoomLimits: () => ({ minZoom: options.minZoom, maxZoom: options.maxZoom }),
    getVisibleBounds: () => {
      if (!size) return null
      return {
        x: unsignZero(-current.x / current.zoom),
        y: unsignZero(-current.y / current.zoom),
        width: size.width / current.zoom,
        height: size.height / current.zoom,
      }
    },
    getOpenArea: openArea,
    getOpenBounds() {
      const area = openArea()
      if (!area) return null
      const origin = screenToDiagramPoint(current, area)
      return {
        x: unsignZero(origin.x),
        y: unsignZero(origin.y),
        width: area.width / current.zoom,
        height: area.height / current.zoom,
      }
    },
    setSize(next) {
      size = next
    },
    setInsets(next) {
      if (!insetsEqual(next, insets)) {
        insets = next
        for (const listener of insetsListeners) listener()
      }
    },
    setOptions(partial) {
      const next: Partial<ViewportOptions> = { ...partial }
      if (next.minZoom !== undefined)
        next.minZoom = numberOrDefault(next.minZoom, "positive", 0.2, "")
      if (next.maxZoom !== undefined)
        next.maxZoom = numberOrDefault(next.maxZoom, "positive", 2, "")
      const levelsChanged = "zoomLevels" in next && next.zoomLevels !== options.zoomLevels
      const limitsChanged =
        (next.minZoom !== undefined && next.minZoom !== options.minZoom) ||
        (next.maxZoom !== undefined && next.maxZoom !== options.maxZoom)
      options = { ...options, ...next }
      if ("minZoom" in next || "maxZoom" in next || "panBounds" in next) {
        if (running) running.target = constrain(running.target)
        const before = current
        setCurrent(constrain((viewportAtExternal === current && external) || current))
        if (!running && current !== before && viewportsEqual(before, settled)) settle("api", false)
      }
      if (levelsChanged) updateLevel(null)
      if (limitsChanged) for (const listener of limitsListeners) listener()
    },
    update(viewport) {
      stop()
      setCurrent(constrain(viewport))
    },
    moveTo(viewport, moveOptions = {}) {
      moveTo(viewport, moveOptions.reason ?? "api", moveOptions.transition)
    },
    stop,
    settle(reason) {
      settle(reason, false)
    },
    setExternal(viewport) {
      moveTo(viewport, "api", null, true)
      external = viewport
      viewportAtExternal = current
    },
    panBy(dx, dy) {
      stop()
      setCurrent(constrain({ x: current.x + dx, y: current.y + dy, zoom: current.zoom }))
    },
    zoomBy(factor, around) {
      stop()
      setCurrent(
        constrain(
          zoomViewportAround(current, clampZoom(current.zoom * factor), around ?? openCenter()),
        ),
      )
    },
    pinch(from, to) {
      stop()
      const viewport = current
      const fromDistance = Math.hypot(from[1].x - from[0].x, from[1].y - from[0].y)
      const toDistance = Math.hypot(to[1].x - to[0].x, to[1].y - to[0].y)
      const fromCenter = pointMidpoint(from[0], from[1])
      const toCenter = pointMidpoint(to[0], to[1])
      const zoom = fromDistance > 0 ? (viewport.zoom * toDistance) / fromDistance : viewport.zoom
      const zoomed = zoomViewportAround(viewport, clampZoom(zoom), fromCenter)
      setCurrent(
        constrain({
          x: zoomed.x + (toCenter.x - fromCenter.x),
          y: zoomed.y + (toCenter.y - fromCenter.y),
          zoom: zoomed.zoom,
        }),
      )
    },
    zoomTo(zoom, zoomOptions = {}) {
      const target = store.getTarget()
      const around = zoomOptions.around
        ? diagramToScreenPoint(target, zoomOptions.around)
        : openCenter()
      moveTo(
        zoomViewportAround(target, clampZoom(zoom), around),
        zoomOptions.reason ?? "api",
        zoomOptions.transition,
      )
    },
    panTo(point, panOptions = {}) {
      if (!size) return
      moveTo(
        viewportCenteredOn(
          store.getTarget(),
          point,
          panOptions.whole ? size : applyInsets(size, insets),
        ),
        panOptions.reason ?? "api",
        panOptions.transition,
      )
    },
    fit(bounds, fitOptions = {}) {
      if (!size || !bounds) return
      const padding = numberOrDefault(fitOptions.padding, "finite", 40, "")
      const { minZoom, maxZoom } = options
      moveTo(
        fittingViewport(bounds, applyInsets(size, insets), { padding, minZoom, maxZoom }),
        fitOptions.reason ?? "api",
        fitOptions.transition,
      )
    },
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    subscribeSettled: (listener) => {
      settledListeners.add(listener)
      return () => settledListeners.delete(listener)
    },
    subscribeLevel: (listener) => {
      levelListeners.add(listener)
      return () => levelListeners.delete(listener)
    },
    subscribeLimits: (listener) => {
      limitsListeners.add(listener)
      return () => limitsListeners.delete(listener)
    },
    subscribeInsets: (listener) => {
      insetsListeners.add(listener)
      return () => insetsListeners.delete(listener)
    },
  }
  return store
}

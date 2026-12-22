// Ported from diagram-ui's docs-site bundle (module 25461). See README.md.
import {
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  type ComponentPropsWithoutRef,
  type CSSProperties,
  type MutableRefObject,
  type ReactNode,
  type RefObject,
} from "react"
import { createPortal } from "react-dom"
import { withRef } from "../compat/with-ref"
import {
  diagramPointerTracker,
  markItemPending,
  nextFrame,
  onEscapeCapture,
  settledAnnouncer,
} from "../editor/editor-dom-utils"
import { editorMessagesOf } from "../editor/editor-messages"
import { nudgeDeltaForKey } from "../editor/node-drag-helpers"
import { EditorContext, useEngine } from "../engine/contexts"
import { edgeEndName } from "../engine/messages"
import { useMergedRefs, useSubscription } from "../engine/react-utils"
import type { Engine } from "../engine/types"
import { plainValueEqual } from "../motion/edge-compare"
import { pointAdd, pointSub } from "../motion/path-geometry"
import { normalizePathConfig } from "../paths/path-config"
import {
  nearestPointOnRoute,
  pathWithoutEnds,
  routeAnchorOf,
  routeAnchorResolve,
  routeSegmentsOf,
} from "../paths/path-points"
import type { EdgeId, EdgePathRequest, EdgeRoute, PathConfig, Point } from "../types"
import { centeredTranslate, useEdgeContext } from "./edge"
import { useMirroredEdgeState } from "./edge-dom-hooks"
import {
  EdgePathHandlesContext,
  PATH_END_KEYS,
  modifierKeysOf,
  pathHandleKindOf,
  type EdgePathHandlesView,
  type PathHandleEntry,
  type PathHandleModifiers,
} from "./edge-path-handle"
import { isItemOrContainer } from "./item-selectors"

/**
 * Renders handles for reshaping its edge's path, inside a `Diagram.Edge`: one `div` portalled
 * over the nodes, holding what `children` returns for the route. `children` runs again when the
 * route settles in a new place or shape, never while it only moves. While a handle is dragged,
 * the edge and this element have `data-editing-path`. It mirrors the edge's state attributes and
 * is `aria-hidden`: the keyboard path is `P` on the edge.
 */
export interface EdgePathHandlesProps extends Omit<ComponentPropsWithoutRef<"div">, "children"> {
  children: (route: EdgeRoute) => ReactNode
}

/** What this component reads from the Editor's context. TODO(port): import the Editor's own type once it is exported. */
interface PathEditEditor {
  enabled: boolean
  editPath: boolean
  props: MutableRefObject<{ onEdgePathChange?: (request: EdgePathRequest) => void | Promise<void> }>
  gridSize: MutableRefObject<number>
  /** The mounted handles views by edge id. */
  pathHandles: Map<EdgeId, EdgePathHandlesView>
  /** How many EdgePathHandles are mounted; the first installs the shared gesture and the last removes it. */
  pathUsers: { count: number; cancel: (() => void) | null }
}

/** One path edit in progress, from a press or `P` to its release, Enter or Escape. */
interface PathEditSession {
  reason: "pointer" | "keyboard"
  edge: EdgeId
  view: EdgePathHandlesView
  /** The handles Tab visits, in document order. */
  handles: PathHandleEntry[]
  /** The index in `handles` of the handle being moved. */
  current: number
  /** The edge's path when the handle was pressed, without its end keys. */
  base: PathConfig
  /** The route's points when the handle was pressed. */
  points: readonly Point[]
  /** Where the handle was when pressed. */
  start: Point
  delta: Point
  /** The path the last `onMove` returned, drafted on the edge; null while it draws its own. */
  draft: PathConfig | null
  /** Removes the Escape listener of a pointer drag. */
  offKeys: (() => void) | null
}

/** What `engine.pathEdit.current` holds while any EdgePathHandles is mounted: the shared gesture. */
export interface PathEditHandle {
  /** Claims a pointer press on a handle; the returned drag reports whether each move was taken. */
  claim(
    event: PointerEvent,
    container: HTMLElement,
  ): { move(event: PointerEvent): boolean; end(commit: boolean): void } | null
  /** Removes what a handle stands for (double-click). */
  remove(edgeId: EdgeId, entry: PathHandleEntry): void
  /** The keyboard path: `P` on a focused edge starts, then Tab, arrows, Delete, Enter, Escape. */
  key(event: KeyboardEvent, container: HTMLElement): boolean
  /** Cancels a keyboard edit when focus leaves, unless it goes to the shortcut help. */
  blur(target: EventTarget | null, relatedTarget: EventTarget | null): void
}

// 'Diagram.EdgePathHandles' display name
const EDGE_PATH_HANDLES_NAME = "Diagram.EdgePathHandles"

// Where a handle sits now: its position function on the drawn path, or its settled anchor carried onto the live route points
function placedPointOf(
  entry: PathHandleEntry,
  livePoints: readonly Point[],
  engine: Engine,
  edgeId: EdgeId,
  settled: { route: EdgeRoute; points: readonly Point[] } | null,
  active: PathHandleEntry | null,
  activeAt: Point | null,
): Point | null {
  const { store, edges } = engine
  const { position } = entry.props.current
  if (typeof position === "function") {
    const edge = store.getEdge(edgeId)
    const drawn: PathConfig | undefined = edges.draft(edgeId) ?? edge?.path
    return drawn ? position({ path: pathWithoutEnds(drawn), points: livePoints }) : null
  }
  if (!settled) return null
  const anchor = entry.anchor
  const value =
    anchor && anchor.settled === settled.points && plainValueEqual(anchor.point, position)
      ? anchor.value
      : routeAnchorOf(position, settled.points)
  entry.anchor = { settled: settled.points, point: { x: position.x, y: position.y }, value }
  // The active handle follows the pointer's offset when a draft changed the point count, rather than its anchor
  if (entry === active && activeAt && livePoints.length !== settled.points.length) {
    return pointAdd(nearestPointOnRoute(livePoints, pointSub(activeAt, value.offset)), value.offset)
  }
  return routeAnchorResolve(value, settled.points, livePoints)
}

// Builds the per-edge handles view: the settled route (recomputed when the points or path change), the registered handles, their placement outside React, and the active handle
function createEdgePathHandlesView(engine: Engine, edgeId: EdgeId): EdgePathHandlesView {
  const { store, edges } = engine
  const entries = new Set<PathHandleEntry>()
  let container: HTMLElement | null = null
  let settled: { route: EdgeRoute; points: readonly Point[] } | null = null
  let active: PathHandleEntry | null = null
  let activeAt: Point | null = null
  function settle() {
    const edge = store.getEdge(edgeId)
    const points: readonly Point[] | null = edge ? edges.points(edgeId, true) : null
    if (!edge || !points) {
      settled = null
      return
    }
    const path = pathWithoutEnds(edge.path)
    if (
      settled &&
      plainValueEqual(settled.points, points) &&
      plainValueEqual(settled.route.path, path)
    ) {
      return
    }
    const geometry = edges.get(edgeId)
    settled = {
      route: {
        path,
        segments: routeSegmentsOf(
          path,
          points,
          geometry ? { from: geometry.from.normal, to: geometry.to.normal } : {},
        ),
      },
      points,
    }
  }
  function placeEntry(entry: PathHandleEntry, livePoints: readonly Point[] | null) {
    const at = livePoints
      ? placedPointOf(entry, livePoints, engine, edgeId, settled, active, activeAt)
      : null
    entry.at = at
    const { element } = entry
    if (at) {
      element.style.translate = centeredTranslate(at)
      if (element.hidden) element.hidden = false
    } else if (!element.hidden) {
      element.hidden = true
    }
  }
  const view: EdgePathHandlesView = {
    edge: edgeId,
    attach(element) {
      container = element
    },
    element: () => container,
    register: (entry) => {
      entry.anchor = null
      entries.add(entry)
      view.place(entry)
      return () => {
        entries.delete(entry)
        if (active === entry) active = null
      }
    },
    place(entry) {
      settle()
      const livePoints: readonly Point[] | null = edges.points(edgeId)
      if (entry) placeEntry(entry, livePoints)
      else for (const each of entries) placeEntry(each, livePoints)
    },
    handles: () =>
      [...entries]
        .filter((entry) => entry.at !== null && entry.element.isConnected)
        .sort((a, b) =>
          a.element.compareDocumentPosition(b.element) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1,
        ),
    setActive(entry, at = null) {
      const next = entry ?? null
      const previous = active
      active = next
      activeAt = next ? at : null
      if (previous && previous !== next) {
        previous.element.removeAttribute("data-active")
        view.place(previous)
      }
      if (next) {
        next.element.setAttribute("data-active", "")
        view.place(next)
      }
      if (container) {
        if (next) container.setAttribute("data-editing-path", "")
        else container.removeAttribute("data-editing-path")
      }
    },
    route: () => {
      settle()
      return settled?.route ?? null
    },
    subscribe(listener) {
      const unsubscribeEdge = edges.subscribe(edgeId, listener)
      const unsubscribeStore = store.subscribe((change: { affectedEdges: EdgeId[] }) => {
        if (change.affectedEdges.includes(edgeId)) listener()
      })
      return () => {
        unsubscribeEdge()
        unsubscribeStore()
      }
    },
  }
  return view
}

// The path a handle returned, with the edge's own end keys (anchors and gaps) put back on it
function withEdgeEnds(edgePath: PathConfig, returned: PathConfig): PathConfig {
  const path: Record<string, unknown> = { ...normalizePathConfig(returned) }
  const ends = edgePath as unknown as Record<string, unknown>
  for (const key of PATH_END_KEYS) if (ends[key] !== undefined) path[key] = ends[key]
  return path as unknown as PathConfig
}

// Finds the handle under a press: the [data-diagram-path-handle] in a [data-diagram-path-handles] of this viewport, and its registered entry
function handleAtTarget(
  target: EventTarget | null,
  container: HTMLElement,
  editor: PathEditEditor,
): { edge: EdgeId; entry: PathHandleEntry } | null {
  const handleElement = (target as Element | null)?.closest?.("[data-diagram-path-handle]")
  const handlesElement = handleElement?.closest("[data-diagram-path-handles]")
  if (!handleElement || !handlesElement || !container.contains(handlesElement)) return null
  const edgeId = handlesElement.getAttribute("data-diagram-path-handles") ?? ""
  const entry = editor.pathHandles
    .get(edgeId)
    ?.handles()
    .find((candidate) => candidate.element === handleElement)
  return entry ? { edge: edgeId, entry } : null
}

// Installs the shared path-editing gesture once per editor: pointer claim, P/Tab/arrows/Delete/Enter/Escape, onEdgePathChange and the announcements
function createPathEditGesture(
  engine: Engine,
  editor: PathEditEditor,
): { handle: PathEditHandle; cancel(): void } {
  const { store, edges, items, interaction } = engine
  const announce = (message: string) => engine.announce("path", message)
  const toggleAttribute = (element: Element | undefined, name: string, on: boolean) => {
    if (!element) return
    if (on) element.setAttribute(name, "")
    else element.removeAttribute(name)
  }
  const announcer = settledAnnouncer(store, announce)
  const announceWhen = announcer.when
  let session: PathEditSession | null = null
  // The edge's label, or "Connection from X to Y"
  function edgeNameOf(edgeId: EdgeId): string {
    const edge = store.getEdge(edgeId)
    if (!edge) return edgeId
    const fromName = edgeEndName(store, editorMessagesOf(engine.messages.current), edge, "from")
    const toName = edgeEndName(store, editorMessagesOf(engine.messages.current), edge, "to")
    return edge.label ?? editorMessagesOf(engine.messages.current).edgeName(fromName, toName)
  }
  const currentHandle = (active: PathEditSession): PathHandleEntry | undefined =>
    active.handles[active.current]
  // Starts a session on an edge's handle (the first when none is given); null when the edge has no placed handle or is moving
  function begin(
    reason: "pointer" | "keyboard",
    edgeId: EdgeId,
    entry: PathHandleEntry | null,
  ): PathEditSession | null {
    store.flush()
    const view = editor.pathHandles.get(edgeId)
    const edge = store.getEdge(edgeId)
    const points: readonly Point[] | null = edges.points(edgeId)
    const handles = view?.handles() ?? []
    const handle = entry ?? handles[0]
    if (!view || !edge || !points || !handle?.at || edges.carries(edgeId)) return null
    const current = Math.max(0, handles.indexOf(handle))
    const next: PathEditSession = {
      reason,
      edge: edgeId,
      view,
      handles: handles.includes(handle) ? handles : [handle],
      current,
      base: pathWithoutEnds(edge.path),
      points,
      start: handle.at,
      delta: { x: 0, y: 0 },
      draft: null,
      offKeys: null,
    }
    session = next
    toggleAttribute(items.get(edgeId), "data-editing-path", true)
    interaction.set("path", true)
    view.setActive(handle, handle.at)
    return next
  }
  // Ends a session without touching its draft
  function finish(active: PathEditSession) {
    if (session === active) session = null
    active.offKeys?.()
    toggleAttribute(items.get(active.edge), "data-editing-path", false)
    active.view.setActive(null)
    interaction.set("path", false)
  }
  // Cancels a session: ends it, drops its draft and announces unless silent
  function cancel(active: PathEditSession, silent = false) {
    if (session !== active) return
    finish(active)
    if (active.draft) edges.setDraft(active.edge, null)
    if (!silent) announce(editorMessagesOf(engine.messages.current).pathEditCanceled)
  }
  // Drafts the path a handle returned on the edge (or clears the draft when it returned null)
  function setDraft(active: PathEditSession, returned: PathConfig | null) {
    const edge = store.getEdge(active.edge)
    const draft = returned && edge ? withEdgeEnds(edge.path, returned) : null
    if (draft || active.draft) {
      active.draft = draft
      edges.setDraft(active.edge, draft)
    }
  }
  // Calls the current handle's onMove with the move so far and drafts what it returns
  function move(active: PathEditSession, modifiers: PathHandleModifiers) {
    const handle = currentHandle(active)
    const onMove = handle?.props.current.onMove
    if (!handle || !onMove) return
    const at = pointAdd(active.start, active.delta)
    const markerLengths = edges.markerLengths(active.edge)
    const returned = onMove({
      edgeId: active.edge,
      path: active.base,
      points: active.points,
      start: active.start,
      at,
      delta: active.delta,
      reason: active.reason,
      modifiers,
      markers: { start: markerLengths.start ?? 0, end: markerLengths.end ?? 0 },
    })
    if (session === active) {
      active.view.setActive(handle, at)
      setDraft(active, returned)
    }
  }
  // Commits the draft: holds it on the edge, asks onEdgePathChange, announces once the store changes, then lets the draft go
  function commit(active: PathEditSession) {
    const edge = store.getEdge(active.edge)
    const draft = active.draft
    if (!edge || !draft || plainValueEqual(draft, edge.path)) {
      cancel(active, true)
      return
    }
    finish(active)
    const edgeId = active.edge
    const pathBefore = edge.path
    edges.holdDraft(edgeId)
    const held = edges.draft(edgeId)
    const points: readonly Point[] = edges.points(edgeId) ?? active.points
    const request: EdgePathRequest = {
      edgeId,
      path: pathWithoutEnds(draft),
      ends: { from: { ...points[0] }, to: { ...points[points.length - 1] } },
    }
    const settleAnnouncement = announceWhen(() => {
      const current = store.getEdge(edgeId)
      return current && !plainValueEqual(current.path, pathBefore)
        ? editorMessagesOf(engine.messages.current).pathChanged(edgeNameOf(edgeId))
        : null
    }, undefined)
    const result = editor.props.current.onEdgePathChange?.(request)
    settleAnnouncement(result)
    let clearPending: (() => void) | undefined
    const releaseDraft = () =>
      nextFrame(() => {
        clearPending?.()
        if (session?.edge !== edgeId && edges.draft(edgeId) === held) edges.setDraft(edgeId, null)
      })
    if (result && typeof result.then === "function") {
      clearPending = markItemPending(items, edgeId)
      result.then(releaseDraft, releaseDraft)
    } else {
      releaseDraft()
    }
  }
  // Calls the current handle's onRemove and commits what it returns; false (and, for a pointer, a silent cancel) when it returned null
  function remove(active: PathEditSession): boolean {
    const handle = currentHandle(active)
    const onRemove = handle?.props.current.onRemove
    const edge = store.getEdge(active.edge)
    const path: PathConfig | undefined = active.draft ?? edge?.path
    const points: readonly Point[] | null = edges.points(active.edge)
    const returned =
      handle?.at && onRemove && path && points
        ? onRemove({
            edgeId: active.edge,
            path: pathWithoutEnds(path),
            points,
            at: handle.at,
            reason: active.reason,
          })
        : null
    if (session !== active) return false
    if (returned) {
      setDraft(active, returned)
      commit(active)
      return true
    }
    if (active.reason === "pointer") cancel(active, true)
    return false
  }
  // Announces the current handle as "<kind> N of M", after an optional prefix
  function announceHandle(active: PathEditSession, prefix = "") {
    const handle = currentHandle(active)
    if (!handle) return
    const kind = pathHandleKindOf(handle)
    const sameKind = active.handles.filter((candidate) => pathHandleKindOf(candidate) === kind)
    const message = editorMessagesOf(engine.messages.current).pathHandle(
      kind,
      sameKind.indexOf(handle) + 1,
      sameKind.length,
    )
    announce(prefix ? `${prefix} ${message}` : message)
  }
  // The keys of a keyboard session: Escape cancels, Enter saves, Tab visits the handles, Delete removes, arrows move
  function sessionKey(active: PathEditSession, event: KeyboardEvent): boolean {
    if (event.ctrlKey || event.metaKey || event.altKey || event.key === "?") return false
    event.preventDefault()
    if (event.key === "Escape") {
      cancel(active)
    } else if (event.key === "Enter") {
      if (active.draft) commit(active)
      else cancel(active)
    } else if (event.key === "Tab") {
      const count = active.handles.length
      active.current = (active.current + (event.shiftKey ? count - 1 : 1)) % count
      active.view.setActive(null)
      const edge = store.getEdge(active.edge)
      const drawn: PathConfig | undefined = active.draft ?? edge?.path
      if (drawn) active.base = pathWithoutEnds(drawn)
      active.points = edges.points(active.edge) ?? active.points
      active.start = currentHandle(active)?.at ?? active.start
      active.delta = { x: 0, y: 0 }
      active.view.setActive(currentHandle(active) ?? null, active.start)
      announceHandle(active)
    } else if (event.key === "Delete" || event.key === "Backspace") {
      remove(active)
    } else {
      const step: Point | null = nudgeDeltaForKey(
        event.key,
        event.shiftKey,
        editor.gridSize.current,
      )
      if (step) {
        active.delta = pointAdd(active.delta, step)
        move(active, modifierKeysOf(event))
      }
    }
    return true
  }
  return {
    handle: {
      claim: function (event, container) {
        if (session?.reason === "keyboard") cancel(session)
        if (
          event.button !== 0 ||
          session ||
          event.defaultPrevented ||
          !editor.props.current.onEdgePathChange ||
          interaction.has("connect")
        ) {
          return null
        }
        store.flush()
        const hit = handleAtTarget(event.target, container, editor)
        if (!hit?.entry.props.current.onMove) return null
        const pressedAt: Point = { x: event.clientX, y: event.clientY }
        const track = diagramPointerTracker(engine, event)
        let active: PathEditSession | null = null
        let done = false
        return {
          move(moveEvent) {
            if (done) return false
            if (!active) {
              if (
                Math.hypot(moveEvent.clientX - pressedAt.x, moveEvent.clientY - pressedAt.y) <= 3
              ) {
                return false
              }
              active = begin("pointer", hit.edge, hit.entry)
              if (!active) {
                done = true
                return false
              }
              window.getSelection?.()?.removeAllRanges()
              const started = active
              const offEscape = onEscapeCapture(() => {
                done = true
                cancel(started)
              })
              started.offKeys = offEscape
            }
            if (session !== active) return false
            active.delta = track(moveEvent).delta
            move(active, modifierKeysOf(moveEvent))
            return true
          },
          end(didCommit) {
            if (done) return
            done = true
            if (active) {
              if (didCommit) commit(active)
              else cancel(active)
            }
          },
        }
      },
      remove(edgeId, entry) {
        if (!editor.props.current.onEdgePathChange || !entry.props.current.onRemove) return
        if (session) cancel(session, true)
        const started = begin("pointer", edgeId, entry)
        if (started && !remove(started)) cancel(started, true)
      },
      key(event, container) {
        const active = session
        if (active?.reason === "keyboard") return sessionKey(active, event)
        if (
          (event.key !== "p" && event.key !== "P") ||
          event.ctrlKey ||
          event.metaKey ||
          event.altKey ||
          event.repeat ||
          session ||
          !editor.props.current.onEdgePathChange
        ) {
          return false
        }
        const target = event.target as HTMLElement
        if (target === container || !isItemOrContainer(target, container)) return false
        if (!target.matches("[data-diagram-edge]")) return false
        const edgeId = target.getAttribute("data-id")
        if (edgeId === null || !editor.pathHandles.has(edgeId)) return false
        const started = begin("keyboard", edgeId, null)
        if (!started) return false
        event.preventDefault()
        announceHandle(
          started,
          editorMessagesOf(engine.messages.current).pathEditStarted(edgeNameOf(edgeId)),
        )
        return true
      },
      blur(_target, relatedTarget) {
        const active = session
        if (active?.reason !== "keyboard") return
        if (relatedTarget instanceof Element && relatedTarget.closest("[data-diagram-help]")) return
        cancel(active)
      },
    },
    cancel() {
      if (session) cancel(session, true)
      announcer.dispose()
    },
  }
}

// Attaches the view to its element while enabled: registers it in the editor's pathHandles map, re-places the handles on every edge change
function useAttachedHandlesView(
  engine: Engine,
  editor: PathEditEditor | null,
  view: EdgePathHandlesView,
  elementRef: RefObject<HTMLDivElement>,
  enabled: boolean,
) {
  const { edges } = engine
  useLayoutEffect(() => {
    const element = elementRef.current
    if (!enabled || !editor || !element) return
    view.attach(element)
    editor.pathHandles.set(view.edge, view)
    const unsubscribe = edges.subscribe(view.edge, () => view.place())
    view.place()
    return () => {
      unsubscribe()
      if (editor.pathHandles.get(view.edge) === view) editor.pathHandles.delete(view.edge)
      view.attach(null)
    }
  }, [edges, editor, view, elementRef, enabled])
}

// The portalled container over the edge: builds the handles view (settled route, anchors, placement outside React), installs the shared path-editing gesture (pointer claim, P/Tab/arrows/Delete, onEdgePathChange, announcements) once per editor, renders children(route)
export const EdgePathHandles = withRef<HTMLDivElement, EdgePathHandlesProps>(
  EDGE_PATH_HANDLES_NAME,
  function EdgePathHandles({ children, style, ref, ...rest }) {
    const edge = useEdgeContext(EDGE_PATH_HANDLES_NAME)
    const engine = useEngine(EDGE_PATH_HANDLES_NAME)
    const { edgeHandles, selection, focus, ends } = engine
    const editor = useContext(EditorContext) as PathEditEditor | null
    const elementRef = useRef<HTMLDivElement>(null)
    const mergedRef = useMergedRefs(ref, elementRef)
    const handlesLayer: HTMLElement | null = useSubscription(edgeHandles.subscribe, edgeHandles.get)
    const enabled = !!handlesLayer && !!editor?.enabled && !!editor.editPath
    const view = useMemo(() => createEdgePathHandlesView(engine, edge.id), [engine, edge.id])
    const route = useSubscription(view.subscribe, view.route)
    const editing = !!editor && editor.enabled && editor.editPath
    useLayoutEffect(() => {
      if (!editing || !editor) return
      const users = editor.pathUsers
      users.count++
      if (users.count === 1) {
        const gesture = createPathEditGesture(engine, editor)
        engine.pathEdit.current = gesture.handle
        users.cancel = gesture.cancel
      }
      return () => {
        users.count--
        if (users.count > 0) return
        users.cancel?.()
        users.cancel = null
        engine.pathEdit.current = null
      }
    }, [engine, editor, editing])
    useAttachedHandlesView(engine, editor, view, elementRef, enabled)
    useMirroredEdgeState(selection, focus, ends, edge.id, elementRef, handlesLayer)
    if (!handlesLayer) return null
    const containerStyle: CSSProperties = { position: "absolute", left: 0, top: 0, ...style }
    return createPortal(
      <div
        ref={mergedRef}
        data-diagram-path-handles={edge.id}
        data-selected={selection.isSelected(edge.id) ? "" : undefined}
        data-focused={focus.getState(edge.id).focused ? "" : undefined}
        aria-hidden
        {...rest}
        style={containerStyle}
      >
        {enabled && route ? (
          <EdgePathHandlesContext.Provider value={view}>
            {children(route)}
          </EdgePathHandlesContext.Provider>
        ) : null}
      </div>,
      handlesLayer,
    )
  },
)

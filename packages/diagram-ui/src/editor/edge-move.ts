// Ported from diagram-ui's docs-site bundle (module 47814). See README.md.
// Moving a draggable edge by its line: by pointer, or M on a focused edge and
// the arrow keys (an arrow on its own is a whole move), through `onEdgeMove`.
// Its free ends and its points move together, through the drag modifiers.
import { isItemOrContainer } from "../components/item-selectors"
import { KEYBOARD_MOVE_INTERACTION } from "../engine/contexts"
import { listenModifierKeys } from "../engine/modifier-keys"
import { selectionAfterClick } from "../engine/selection-utils"
import type { Engine } from "../engine/types"
import { isPointEnd } from "../paths/path-data"
import type { DragContext, DragModifier, EdgeId, EdgeMoveRequest, Point, Rect } from "../types"
import { edgeEndIds, endPairsEqual, hasPointEnd, shiftPointEnd } from "./edge-end-refs"
import { alignmentGuideCollector, draftEdgeWithEnds, movedEndPoints } from "./edge-move-helpers"
import {
  diagramPointerTracker,
  markItemPending,
  nextFrame,
  onEscapeCapture,
  settledAnnouncer,
  suppressNativeDrag,
} from "./editor-dom-utils"
import { editorMessagesOf } from "./editor-messages"
import type {
  EdgeMoveHandler,
  EditorContextValue,
  EditorFrameRef,
  EndPair,
  HandlerInstall,
} from "./editor-types"
import { nodeGeometryReader } from "./held-bounds"
import { itemAccessibleName, nudgeDeltaForKey } from "./node-drag-helpers"
import { isThenable } from "./thenable"

interface EdgeMoveState {
  edge: EdgeId
  reason: "pointer" | "keyboard"
  /** The ends as the store has them. */
  given: EndPair
  /** The ends' points as drawn. */
  points: { from: Point; to: Point }
  /** The box the modifiers see as the edge: around its free ends, else around its end points. */
  box: Rect
  /** The ends the move would store, null while nothing changes. */
  result: EndPair | null
  delta: Point
  /** The keys' accumulated offset. */
  offset: Point
  origin: Element | null
  off: (() => void) | null
  unpin: () => void
  event: PointerEvent | KeyboardEvent
  /** The last delta before the modifiers, re-applied when a modifier key changes. */
  raw: Point
  pointer: Point | undefined
}

/** The context the edge's drag modifiers get, before the edge's own start and proposed entries are added. */
type EdgeDragContext = Pick<
  DragContext,
  "reason" | "originalEvent" | "pointer" | "zoom" | "gridSize" | "visible" | "query" | "guide"
>

// The box around an edge's free ends, or its end points when it has none
function boxOfEnds(given: EndPair, points: { from: Point; to: Point }): Rect {
  const pointEnds: Point[] = [given.from, given.to].filter(isPointEnd)
  const corners = pointEnds.length > 0 ? pointEnds : [points.from, points.to]
  const xs = corners.map((corner) => corner.x)
  const ys = corners.map((corner) => corner.y)
  const x = Math.min(...xs)
  const y = Math.min(...ys)
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y }
}

// Runs the drag modifiers over the edge as one node at its box; returns the delta they leave it with
function deltaThroughModifiers(
  edgeId: EdgeId,
  box: Rect,
  delta: Point,
  modifiers: DragModifier[] | undefined,
  context: EdgeDragContext,
): Point {
  if (!modifiers || modifiers.length === 0) return delta
  const start = [{ id: edgeId, x: box.x, y: box.y }]
  const proposed = [{ id: edgeId, x: box.x + delta.x, y: box.y + delta.y }]
  const { query } = context
  // TODO(port): types.ts's DragContext lists `ids`, which neither the docs' declaration nor the code has
  const fullContext = {
    ...context,
    start,
    proposed,
    query: {
      ...query,
      bounds: (id: string) => (id === edgeId ? { ...box } : query.bounds(id)),
    },
  } as DragContext
  let result = proposed
  for (const modifier of modifiers) result = modifier(result, fullContext)
  const moved = result.find((change) => change.id === edgeId)
  return moved ? { x: moved.x - box.x, y: moved.y - box.y } : delta
}

// Installs the draggable-edge move handler: pointer drags on the line, M and arrows on a focused edge
export function installEdgeMove(
  engine: Engine,
  editor: EditorContextValue,
  frame: EditorFrameRef,
): HandlerInstall<EdgeMoveHandler> {
  const { store, culler, selection, interaction, viewport, items, contents } = engine
  const announceDrag = (text: string): void => engine.announce("drag", text)
  const announcer = settledAnnouncer(store, announceDrag)
  let active: EdgeMoveState | null = null
  const query = nodeGeometryReader(store)
  const setItemFlag = (id: EdgeId, name: string, on: boolean): void => {
    const element = items.get(id)
    if (element) {
      if (on) element.setAttribute(name, "")
      else element.removeAttribute(name)
    }
  }
  const guides = alignmentGuideCollector(editor.guides)
  const hasMovableContent = (edgeId: EdgeId): boolean => {
    for (const entry of contents.get(edgeId) ?? []) {
      if (entry.element.current && entry.props.current.onPositionChange) return true
    }
    return false
  }
  const isMovable = (edgeId: EdgeId): boolean =>
    editor.draggableEdges.has(edgeId) && !!store.getEdge(edgeId) && !engine.edges.draft(edgeId)

  function startMove(
    edgeId: EdgeId,
    reason: "pointer" | "keyboard",
    event: PointerEvent | KeyboardEvent,
  ): EdgeMoveState | null {
    store.flush()
    const edge = store.getEdge(edgeId)
    if (!edge || !isMovable(edgeId)) return null
    const given = edgeEndIds(edge)
    const points = movedEndPoints(engine, edgeId, given)
    if (!points) return null
    const mode = selection.getMode()
    if (
      reason === "pointer" &&
      !selection.get().includes(edgeId) &&
      mode !== "none" &&
      selection.isSelectable(edgeId)
    ) {
      const extend = event.shiftKey || event.metaKey || event.ctrlKey
      selection.request(selectionAfterClick(selection.get(), edgeId, extend, mode), "pointer")
    }
    const state: EdgeMoveState = {
      edge: edgeId,
      reason,
      given,
      points,
      box: boxOfEnds(given, points),
      result: null,
      delta: { x: 0, y: 0 },
      offset: { x: 0, y: 0 },
      origin: null,
      off: null,
      unpin: culler.pin(edgeId),
      event,
      raw: { x: 0, y: 0 },
      pointer: undefined,
    }
    state.off = listenModifierKeys((keyEvent: KeyboardEvent) => {
      if (active === state) {
        state.event = keyEvent
        propose(state, state.raw, state.pointer)
      }
    })
    setItemFlag(edgeId, "data-dragging", true)
    interaction.set(reason === "keyboard" ? KEYBOARD_MOVE_INTERACTION : "edgeMove", true)
    active = state
    return state
  }

  // Moves the edge by a delta: through the modifiers, then drawn as a draft with its ends shifted
  function propose(state: EdgeMoveState, raw: Point, pointer?: Point): void {
    state.raw = raw
    state.pointer = pointer
    const { dragModifiers } = frame.current.props
    const current = viewport.get()
    const delta = deltaThroughModifiers(state.edge, state.box, raw, dragModifiers, {
      reason: state.reason,
      originalEvent: state.event,
      ...(pointer ? { pointer } : {}),
      zoom: current.zoom,
      gridSize: frame.current.gridSize,
      visible: viewport.getVisibleBounds() ?? { x: 0, y: 0, width: 0, height: 0 },
      query,
      guide: guides.guide,
    })
    let moved: EndPair
    if (delta.x === 0 && delta.y === 0) moved = state.given
    else if (hasPointEnd(state.given))
      moved = {
        from: shiftPointEnd(state.given.from, delta),
        to: shiftPointEnd(state.given.to, delta),
      }
    else
      moved = {
        from: shiftPointEnd(state.points.from, delta),
        to: shiftPointEnd(state.points.to, delta),
      }
    const edge = store.getEdge(state.edge)
    const pointsShift = hasPointEnd(state.given) ? undefined : delta
    const pending = !!edge && draftEdgeWithEnds(engine, state.edge, edge, moved, pointsShift)
    state.result = pending ? moved : null
    state.delta = delta
    guides.show(state.result !== null && !endPairsEqual(state.result, state.given))
  }

  // Ends the move: reports the new ends through `onEdgeMove` (never on cancel, nor when nothing moved); `quiet` skips the announcement
  function endMove(state: EdgeMoveState, commit: boolean, quiet = false): void {
    if (active !== state) return
    active = null
    state.off?.()
    setItemFlag(state.edge, "data-dragging", false)
    guides.show(false)
    interaction.set(state.reason === "keyboard" ? KEYBOARD_MOVE_INTERACTION : "edgeMove", false)
    const result = state.result
    if (!commit || !result || endPairsEqual(result, state.given)) {
      engine.edges.setDraft(state.edge, null)
      state.unpin()
      if (quiet) return
      if (commit) {
        if (result)
          announceDrag(
            editorMessagesOf(engine.messages.current).edgeMoved(
              itemAccessibleName(engine, state.edge),
            ),
          )
      } else announceDrag(editorMessagesOf(engine.messages.current).moveCanceled)
      return
    }
    const { onEdgeMove } = frame.current.props
    const edgeId = state.edge
    const edgeBefore = store.getEdge(edgeId)
    engine.edges.holdDraft(edgeId)
    const heldDraft = engine.edges.draft(edgeId)
    let clearPending: (() => void) | undefined
    const finish = (): void =>
      nextFrame(() => {
        clearPending?.()
        if (engine.edges.draft(edgeId) === heldDraft) engine.edges.setDraft(edgeId, null)
        state.unpin()
      })
    const request: EdgeMoveRequest = {
      edgeId,
      from: result.from,
      to: result.to,
      reason: state.reason,
      delta: state.delta,
    }
    let returned: unknown
    try {
      returned = onEdgeMove?.(request)
    } finally {
      if (isThenable(returned)) {
        clearPending = markItemPending(items, edgeId)
        returned.then(finish, finish)
      } else finish()
    }
    announcer.when(
      () =>
        store.getEdge(edgeId) !== edgeBefore
          ? editorMessagesOf(engine.messages.current).edgeMoved(
              itemAccessibleName(engine, state.edge),
            )
          : null,
      returned,
    )
  }

  // The movable edge under a press, if the press is inside the container
  function pressedEdgeId(event: PointerEvent, container: HTMLElement): EdgeId | null {
    const target = event.target as Element | null
    const element = target?.closest?.("[data-diagram-edge]")
    if (!element || !container.contains(element)) return null
    const edgeId = element.getAttribute("data-id")
    return edgeId !== null && isMovable(edgeId) ? edgeId : null
  }

  return {
    handle: {
      cancelKeyboardMove() {
        if (active?.reason === "keyboard") endMove(active, false)
      },
      claim(event, container) {
        if (active?.reason === "keyboard") endMove(active, false)
        if (event.button !== 0 || active || event.defaultPrevented || interaction.editing())
          return null
        const edgeId = pressedEdgeId(event, container)
        if (edgeId === null) return null
        const pressAt = { x: event.clientX, y: event.clientY }
        const track = diagramPointerTracker(engine, event)
        let state: EdgeMoveState | null = null
        let finished = false
        const releaseNativeDrag = suppressNativeDrag(() => state !== null)
        return {
          move(moveEvent, replay) {
            if (finished) return false
            if (!state) {
              if (Math.hypot(moveEvent.clientX - pressAt.x, moveEvent.clientY - pressAt.y) <= 3)
                return false
              state = startMove(edgeId, "pointer", event)
              if (!state) {
                finished = true
                releaseNativeDrag()
                return false
              }
              window.getSelection?.()?.removeAllRanges()
              const started = state
              const offEscape = onEscapeCapture(() => {
                finished = true
                releaseNativeDrag()
                endMove(started, false)
              })
              const offKeys = started.off
              started.off = () => {
                offKeys?.()
                offEscape()
              }
            }
            if (active !== state) return false
            const { pointer, delta } = track(moveEvent)
            if (!replay) state.event = moveEvent
            propose(state, delta, pointer)
            return true
          },
          end(commit) {
            if (!finished) {
              finished = true
              releaseNativeDrag()
              if (state) endMove(state, commit)
            }
          },
        }
      },
      key(event, container) {
        const state = active
        if (state?.reason === "keyboard") {
          if (event.ctrlKey || event.metaKey || event.altKey) return false
          if (event.key === "Escape" || event.key === "Enter") {
            event.preventDefault()
            endMove(state, event.key === "Enter")
            return true
          }
          if ((event.key === "m" || event.key === "M") && hasMovableContent(state.edge)) {
            endMove(state, false, true)
            return false
          }
          const delta = nudgeDeltaForKey(event.key, event.shiftKey, frame.current.gridSize)
          if (!delta) {
            if (event.key === "?" || event.key === "Tab") return false
            event.preventDefault()
            return true
          }
          event.preventDefault()
          state.event = event
          state.offset = { x: state.offset.x + delta.x, y: state.offset.y + delta.y }
          propose(state, state.offset)
          let freeEnd: Point | null = null
          if (state.result) {
            if (isPointEnd(state.result.from)) freeEnd = state.result.from
            else if (isPointEnd(state.result.to)) freeEnd = state.result.to
          }
          if (freeEnd)
            announceDrag(
              editorMessagesOf(engine.messages.current).freeEndMoved(
                Math.round(freeEnd.x),
                Math.round(freeEnd.y),
              ),
            )
          return true
        }
        if (
          (event.key !== "m" && event.key !== "M") ||
          event.ctrlKey ||
          event.metaKey ||
          event.altKey ||
          event.repeat ||
          active ||
          interaction.editing()
        )
          return false
        const target = event.target as Element
        if (
          target === container ||
          !isItemOrContainer(target, container) ||
          !target.matches("[data-diagram-edge]")
        )
          return false
        const edgeId = target.getAttribute("data-id")
        if (edgeId === null) return false
        store.flush()
        if (!isMovable(edgeId)) {
          if (hasMovableContent(edgeId)) return false
          event.preventDefault()
          announceDrag(
            editorMessagesOf(engine.messages.current).edgeNotMovable(
              itemAccessibleName(engine, edgeId),
            ),
          )
          return true
        }
        event.preventDefault()
        const started = startMove(edgeId, "keyboard", event)
        if (!started) return true
        started.origin = target
        propose(started, started.offset)
        announceDrag(
          editorMessagesOf(engine.messages.current).moveStarted(
            itemAccessibleName(engine, edgeId),
            1,
          ),
        )
        return true
      },
      nudge(event, container) {
        if (event.ctrlKey || event.metaKey || event.altKey || active || interaction.editing())
          return false
        const target = event.target as Element
        if (target === container || !target.matches("[data-diagram-edge]")) return false
        const edgeId = target.getAttribute("data-id")
        if (edgeId === null || !editor.draggableEdges.has(edgeId)) return false
        const delta = nudgeDeltaForKey(event.key, event.shiftKey, frame.current.gridSize)
        if (!delta) return false
        event.preventDefault()
        store.flush()
        const state = startMove(edgeId, "keyboard", event)
        if (!state) return true
        propose(state, delta)
        endMove(state, true)
        return true
      },
      blur(element) {
        if (active?.reason === "keyboard" && element === active.origin) endMove(active, false)
      },
    },
    cancel() {
      if (active) endMove(active, false)
      announcer.dispose()
    },
  }
}

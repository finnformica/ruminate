// Ported from diagram-ui's docs-site bundle (module 47814). See README.md.
// Connecting and reconnecting: dragging from a connect handle or an edge handle,
// clicking one and then a target (pick mode), or C on a focused node, port or
// edge and the keys (arrows choose a target, A an anchor on its outline, F a
// free end), each end through `connectModifiers` and `canConnect`, reported
// through `onConnect` or `onReconnect`.
import { connectEndTargetSpec } from "../components/edge-content"
import { ITEM_SELECTOR, isItemOrContainer, itemIdAt } from "../components/item-selectors"
import { itemNameOf } from "../engine/messages"
import {
  ARROW_KEY_DIRECTIONS,
  DIRECTION_VECTORS,
  nearestInDirection,
} from "../engine/spatial-navigation"
import type { Engine } from "../engine/types"
import { screenToDiagramPoint } from "../motion/geometry"
import { isPointEnd } from "../paths/path-data"
import type {
  ConnectContext,
  ConnectEnd,
  ConnectModifier,
  ConnectRequest,
  Direction,
  EdgeEnd,
  EdgeId,
  ItemId,
  NodeId,
  Point,
  PortId,
  ReconnectRequest,
  ResolvedAnchor,
} from "../types"
import {
  CONNECT_MODIFIER_KEYS,
  acceptedEndRefOf,
  connectHandleAnchors,
  copyPointEnd,
  dataIdWithin,
  endRefsEqual,
  endWithResolution,
  oppositeEnd,
  overStateOfTarget,
  proposedEndOf,
} from "./connect-state"
import {
  connectItemBounds,
  connectRequestOf,
  connectTargetOnItem,
  defaultFreeEndPoint,
  edgeEndMatches,
  edgeEndRef,
  endIdsMatch,
  nearestConnectCandidate,
  nextAnchorStep,
  outlineAnchorNear,
  resolveConnectTarget,
  roundPoint,
  roundTo4,
  validConnectTargetIds,
  type ConnectResolution,
} from "./connect-targets"
import { isFinitePointEnd } from "./edge-end-refs"
import { edgeWithMovedEnd } from "./edge-end-refs"
import {
  markItemPending,
  nextFrame,
  settledAnnouncer,
  suppressNativeDrag,
} from "./editor-dom-utils"
import { editorMessagesOf } from "./editor-messages"
import type {
  ConnectAccept,
  ConnectCheck,
  ConnectEndRef,
  ConnectHandler,
  ConnectOverState,
  ConnectStart,
  EdgeSide,
  EditorContextValue,
  EditorPropsRef,
  HandlerInstall,
  PointerClaim,
  Store,
} from "./editor-types"
import type { EdgeEntry } from "../engine/graph-store"
import { nodeGeometryReader } from "./held-bounds"

interface ConnectState {
  /** What drives it: a drag, a click-then-click pick, or the keys. */
  reason: "pointer" | "keyboard" | "pick"
  /** The end that moves. */
  side: EdgeSide
  /** The end that stays. */
  fixed: ConnectEndRef
  /** Where a new connection started, for the start modifiers; null when reconnecting. */
  start: ConnectStart | null
  /** The start without its anchor, tried when the anchored start is refused. */
  loose: ConnectEndRef | null
  /** The target the start was last placed with (the start modifiers see the other end). */
  placedWith: ConnectEndRef | null
  accept: ConnectAccept
  check: ConnectCheck
  resolve: { own: NodeId | undefined }
  /** The edge whose end moves; null for a new connection. */
  edge: EdgeId | null
  /** The moving end as it was, when reconnecting. */
  original: ConnectEndRef | null | undefined
  target: ConnectOverState | null
  pointer: Point | null
  /** The viewport's screen origin. */
  client: Point
  /** The ids the keys may land on. */
  valid: ItemId[]
  /** The anchor step around the node in A mode. */
  step: number | null
  anchorMode: boolean
  /** The item the keys started from, focused again on Escape. */
  origin: ItemId | null
  off: (() => void) | null
  unpin: () => void
  /** The element focused before a pick started from the API. */
  returnFocus: HTMLElement | null
  /** A pick's press on empty canvas, resolved on release. */
  emptyPress: { pointerId: number; x: number; y: number } | null
  /** The offset of a grabbed free end from the pointer. */
  grab: Point
  /** The free end's point in F mode. */
  free: Point | null
  /** The target before F mode, to go back to. */
  beforeFree: ConnectOverState | null
}

/** What a press on a handle starts. */
interface ConnectPress {
  side: EdgeSide
  fixed: ConnectEndRef
  edge: EdgeId | null
  original: ConnectEndRef | null
  loose?: ConnectEndRef | null
  start?: ConnectStart
}

// Whether a modifier's result is a usable end of the same kind: a finite point, a port of the same node, or the same node with a finite anchor
function isValidModifierResult(store: Store, before: ConnectEnd, after: ConnectEnd): boolean {
  if (typeof after !== "object" || after === null || after.kind !== before.kind) return false
  if (after.kind === "point") return isFinitePointEnd(after.target)
  if (after.kind === "port") {
    if (after.target === before.target) return true
    const node = store.getPort(after.target)?.node
    return node !== undefined && node === store.getPort(before.target as PortId)?.node
  }
  return (
    after.target === before.target && (after.anchor === undefined || isFinitePointEnd(after.anchor))
  )
}

// Whether two end specs are the same point or the same node anchor to 4 decimals
function specsEqual(before: ConnectEnd, after: ConnectEnd): boolean {
  if (before.kind === "point" && after.kind === "point")
    return (
      roundTo4(before.target.x) === roundTo4(after.target.x) &&
      roundTo4(before.target.y) === roundTo4(after.target.y)
    )
  if (before.kind === "node" && after.kind === "node")
    return before.anchor && after.anchor
      ? roundTo4(before.anchor.x) === roundTo4(after.anchor.x) &&
          roundTo4(before.anchor.y) === roundTo4(after.anchor.y)
      : before.anchor === after.anchor
  return false
}

// Runs the connect modifiers over an end and turns the result back into an end ref (the same ref when nothing changed)
function applyConnectModifiers(
  store: Store,
  modifiers: ConnectModifier[],
  end: ConnectEndRef,
  context: ConnectContext,
): ConnectEndRef {
  const spec: ConnectEnd = connectEndTargetSpec(store, end)
  let current = spec
  for (const modifier of modifiers) {
    const next = modifier(current, context)
    if (isValidModifierResult(store, current, next)) current = next
  }
  if (current === spec || specsEqual(spec, current)) return end
  if (current.kind === "port") return current.target === end.id ? end : { id: current.target }
  if (current.kind === "point") {
    const point = roundPoint(current.target)
    return end.over === undefined ? { id: point } : { id: point, over: end.over }
  }
  if (!current.anchor) return { id: current.target }
  const anchor = { x: roundTo4(current.anchor.x), y: roundTo4(current.anchor.y) }
  return { id: current.target, anchor }
}

// Which end of an edge the keys move: the one away from the item focus came from (its far end), else `to`
function farEndSide(store: Store, edge: EdgeEntry, origin: ItemId | undefined): EdgeSide {
  if (origin === undefined) return "to"
  const from = edgeEndRef(edge, "from").id
  const to = edgeEndRef(edge, "to").id
  if (origin === to) return "from"
  if (origin === from) return "to"
  const nodeOf = (end: EdgeEnd): NodeId | null =>
    isPointEnd(end) ? null : (store.getPort(end)?.node ?? end)
  const originNode = nodeOf(origin)
  return nodeOf(to) === originNode && nodeOf(from) !== originNode ? "from" : "to"
}

// The nearest valid target in a direction from an end (a point end as a zero-size rect)
function nearestValidInDirection(
  store: Store,
  fromId: EdgeEnd,
  direction: Direction,
  valid: ItemId[],
): ItemId | null {
  const from = isPointEnd(fromId)
    ? { ...fromId, width: 0, height: 0 }
    : connectItemBounds(store, fromId)
  if (!from) return null
  const candidates = []
  for (const id of valid) {
    if (id === fromId) continue
    const rect = connectItemBounds(store, id)
    if (rect) candidates.push({ id, rect })
  }
  return nearestInDirection(from, candidates, direction)
}

// Installs the connect handler set: handle drags and picks, C/arrows/A/F/Enter on focused items, and `start` for `useConnect`
export function installConnect(
  engine: Engine,
  editor: EditorContextValue,
  frame: EditorPropsRef,
): HandlerInstall<ConnectHandler> & { start(itemId: ItemId): void } {
  const { store, items, viewport, interaction } = engine
  const messages = () => editorMessagesOf(engine.messages.current)
  const announce = (text: string): void => engine.announce("connect", text)
  const endName = (end: EdgeEnd): string =>
    isPointEnd(end) ? messages().pointEnd : itemNameOf(store, messages(), end)
  const setItemAttr = (id: EdgeEnd, name: string, value: string | null): void => {
    const element = typeof id === "string" ? items.get(id) : undefined
    if (element) {
      if (value === null) element.removeAttribute(name)
      else element.setAttribute(name, value)
    }
  }
  const showPreview = (
    state: Parameters<EditorContextValue["previews"]["add"]>[0] extends (value: infer S) => void
      ? S
      : never,
  ): void => {
    for (const listener of editor.previews) listener(state)
  }
  const announcer = settledAnnouncer(store, announce)
  const announceWhen = announcer.when
  let active: ConnectState | null = null
  const query = nodeGeometryReader(store)

  // A function that runs the connect modifiers over an end of one side, with the other end as context
  function endModifier(
    side: EdgeSide,
    other: ConnectEndRef | null,
    check: ConnectCheck,
  ): (end: ConnectEndRef) => ConnectEndRef {
    let otherSpec: ConnectEnd | undefined
    return (end) => {
      const modifiers = frame.current.props.connectModifiers
      if (!modifiers || modifiers.length === 0) return end
      if (other && !otherSpec) otherSpec = connectEndTargetSpec(store, other)
      const context = {
        end: side,
        reason: check.reason,
        zoom: viewport.get().zoom,
        gridSize: editor.gridSize.current,
        query,
      } as ConnectContext
      if (otherSpec) context.other = otherSpec
      if (check.pointer) context.pointer = check.pointer
      if (check.edgeId !== undefined) context.edgeId = check.edgeId
      if (check.event) context.originalEvent = check.event
      return applyConnectModifiers(store, modifiers, end, context)
    }
  }

  // The accept function for a fixed end: the end through the modifiers, judged by `canConnect` (then with the loose start); without `canConnect` every item but no point
  const acceptFor = (
    fixed: ConnectEndRef,
    side: EdgeSide,
    loose: ConnectEndRef | boolean | null,
    check: ConnectCheck,
  ): ConnectAccept => {
    const modify = endModifier(side, fixed, check)
    return (end) => {
      const canConnect = frame.current.props.canConnect
      let fallback: ConnectEndRef | null = typeof loose === "object" ? loose : null
      if (loose === true && fixed.anchor) fallback = { id: fixed.id }
      const judged = modify ? modify(end) : end
      if (canConnect) {
        if (canConnect(connectRequestOf(fixed, side, judged, check))) return { end: judged, fixed }
        if (fallback && canConnect(connectRequestOf(fallback, side, judged, check)))
          return { end: judged, fixed: fallback }
        return null
      }
      return isPointEnd(judged.id) ? null : { end: judged, fixed }
    }
  }
  const keyboardCheck = (edgeId?: EdgeId, event?: Event): ConnectCheck => {
    const check: ConnectCheck = { reason: "keyboard" }
    if (edgeId !== undefined) check.edgeId = edgeId
    if (event) check.event = event
    return check
  }
  const modifyStart = (end: ConnectEndRef, check: ConnectCheck): ConnectEndRef =>
    endModifier("from", null, check)(end)
  const hasStartModifiers = (state: ConnectState): boolean =>
    state.start !== null && (frame.current.props.connectModifiers?.length ?? 0) > 0

  // Moves the fixed end (the start, placed by the modifiers against the target)
  function setFixed(state: ConnectState, fixed: ConnectEndRef, loose: ConnectEndRef | null): void {
    if (!endIdsMatch(fixed.id, state.fixed.id)) {
      setItemAttr(state.fixed.id, "data-connect-source", null)
      setItemAttr(fixed.id, "data-connect-source", "")
    }
    state.fixed = fixed
    state.loose = loose
    state.accept = acceptFor(fixed, state.side, loose ?? false, state.check)
  }

  // Runs the start through the modifiers against where the moving end is; true when the start moved
  function replaceStart(state: ConnectState, placedWith: ConnectEndRef | null): boolean {
    state.placedWith = placedWith
    const start = state.start
    if (!start) return false
    const modify = endModifier("from", placedWith, state.check)
    const fixed = modify(start.end)
    const loose = start.loose && modify(start.loose)
    if (endRefsEqual(fixed, state.fixed) && endRefsEqual(loose, state.loose)) return false
    setFixed(state, fixed, loose)
    return true
  }

  // An accept that, when the start has modifiers, also tries the start placed against the judged end
  function acceptWithStart(
    start: ConnectStart | null,
    fixed: ConnectEndRef,
    loose: ConnectEndRef | null,
    check: ConnectCheck,
  ): ConnectAccept {
    const base = acceptFor(fixed, "to", loose ?? false, check)
    if (start && frame.current.props.connectModifiers?.length)
      return (end) => {
        const result = base(end)
        if (result) return result
        const modify = endModifier("from", end, check)
        const movedFixed = modify(start.end)
        const movedLoose = start.loose && modify(start.loose)
        if (endRefsEqual(movedFixed, fixed) && endRefsEqual(movedLoose, loose)) return null
        return acceptFor(movedFixed, "to", movedLoose ?? false, check)(end)
      }
    return base
  }
  const validAccept = (state: ConnectState): ConnectAccept =>
    state.edge === null
      ? acceptWithStart(state.start, state.fixed, state.loose, state.check)
      : state.accept

  // When the target moved, places the start against it and judges the target again
  function restartFromTarget(state: ConnectState): void {
    if (!hasStartModifiers(state)) return
    const target = state.target
    const accepted = acceptedEndRefOf(target)
    if (endRefsEqual(accepted, state.placedWith)) return
    const fixed = state.fixed
    const loose = state.loose
    if (!replaceStart(state, accepted) || !target?.accepted) return
    const proposed = proposedEndOf(target)
    const result = state.accept(proposed)
    if (result) setTarget(state, endWithResolution(proposed, result))
    else if (
      !target.fixed ||
      endRefsEqual(target.fixed, fixed) ||
      endRefsEqual(target.fixed, loose)
    )
      setFixed(state, fixed, loose)
    else setFixed(state, target.fixed, null)
  }

  // The end a reconnect draft is drawn at: the accepted target, else under the pointer (with the grab offset), else the target
  function draftEndOf(state: ConnectState): ConnectOverState | ConnectEndRef | null {
    const target = state.target
    if (target?.accepted) return target
    const pointer = state.pointer
    return pointer && state.check.reason === "pointer"
      ? { id: { x: pointer.x + state.grab.x, y: pointer.y + state.grab.y } }
      : target
  }

  // Draws the reconnected edge as a draft with its end moved
  function draftReconnect(state: ConnectState): void {
    if (state.edge === null) return
    const edge = store.getEdge(state.edge)
    const end = draftEndOf(state)
    const moved = edge && end && edgeWithMovedEnd(store, edge, state.side, end.id, end.anchor)
    if (moved) engine.edges.setDraft(state.edge, moved.path, moved)
    else engine.edges.setDraft(state.edge, null)
  }

  // Shows the preview (and the reconnect draft) for the current target; `pending` while a handler's Promise runs
  function refresh(state: ConnectState, pending = false): void {
    if (!pending) restartFromTarget(state)
    const target = state.target
    let moving: ConnectEndRef | Point | null = state.pointer
    if (target)
      moving = target.anchor ? { id: target.id, anchor: target.anchor } : { id: target.id }
    const fixed = target?.fixed ?? state.fixed
    showPreview(moving ? { fixed, moving, side: state.side, edge: state.edge, pending } : null)
    if (!pending) draftReconnect(state)
  }

  // Sets the target, moving data-connect-over (rejected when refused or a point lying on a node)
  function setTarget(state: ConnectState, target: ConnectOverState | null): void {
    const previous = state.target
    const overValue = (over: ConnectOverState): string =>
      over.accepted && over.over === undefined ? "" : "rejected"
    const sameItem =
      previous && target
        ? endIdsMatch(previous.over ?? previous.id, target.over ?? target.id)
        : previous === target
    if (!sameItem || (previous && target && overValue(previous) !== overValue(target))) {
      if (previous) setItemAttr(previous.over ?? previous.id, "data-connect-over", null)
      if (target) setItemAttr(target.over ?? target.id, "data-connect-over", overValue(target))
    }
    state.target = target
  }

  // While an edge reconnects it ignores the pointer: its elements get pointer-events none !important, restored after
  const pointerEventsSaved = new Map<EdgeId, Map<HTMLElement, string>>()
  let pointerEventsObserver: MutationObserver | null = null
  function disablePointerEvents(root: Element, saved: Map<HTMLElement, string>): void {
    for (const element of [root, ...root.querySelectorAll("*")] as HTMLElement[]) {
      if (!saved.has(element)) {
        saved.set(element, element.style.pointerEvents)
        element.style.setProperty("pointer-events", "none", "important")
      }
    }
  }
  function setReconnecting(edgeId: EdgeId, side: EdgeSide | null): void {
    setItemAttr(edgeId, "data-reconnecting", side)
    const saved = pointerEventsSaved.get(edgeId)
    pointerEventsSaved.delete(edgeId)
    for (const [element, value] of saved ?? []) {
      if (element.style.getPropertyPriority("pointer-events") === "important") {
        element.style.removeProperty("pointer-events")
        element.style.pointerEvents = value
      }
    }
    const viewportElement: HTMLElement | null = engine.viewportElement.current
    if (side !== null && viewportElement) {
      const map = new Map<HTMLElement, string>()
      pointerEventsSaved.set(edgeId, map)
      for (const element of viewportElement.querySelectorAll(ITEM_SELECTOR)) {
        if (itemIdAt(element, viewportElement) === edgeId) disablePointerEvents(element, map)
      }
    }
    if (pointerEventsSaved.size > 0 && !pointerEventsObserver && viewportElement) {
      const root = viewportElement
      const observer = new MutationObserver((records) => {
        for (const record of records) {
          for (const added of record.addedNodes) {
            if (added.nodeType === 1) {
              const element = added as Element
              for (const candidate of [element, ...element.querySelectorAll(ITEM_SELECTOR)]) {
                const map = pointerEventsSaved.get(itemIdAt(candidate, root) ?? "")
                if (map) disablePointerEvents(candidate, map)
              }
            }
          }
        }
      })
      observer.observe(root, { childList: true, subtree: true })
      pointerEventsObserver = observer
    } else if (pointerEventsSaved.size === 0) {
      pointerEventsObserver?.disconnect()
      pointerEventsObserver = null
    }
  }

  const nodeOf = (end: ConnectEndRef): NodeId | undefined =>
    isPointEnd(end.id) ? undefined : (store.getPort(end.id)?.node ?? end.id)

  // A point end, with the node it lies on when it lies on one (not the fixed end's own)
  function pointEndOver(accept: ConnectAccept, point: Point, fixed: ConnectEndRef): ConnectEndRef {
    const over: NodeId | undefined = resolveConnectTarget(
      store,
      point,
      viewport.get().zoom,
      accept,
      point,
      {
        points: false,
        own: nodeOf(fixed),
      },
    )?.over
    return over === undefined ? { id: point } : { id: point, over }
  }

  function beginConnect(
    reason: "pointer" | "keyboard" | "pick",
    side: EdgeSide,
    fixed: ConnectEndRef,
    edgeId: EdgeId | null,
    original: ConnectEndRef | null | undefined,
    event: Event | undefined,
    loose: ConnectEndRef | null = null,
    start: ConnectStart | null = null,
  ): ConnectState {
    store.flush()
    const rect = engine.viewportElement.current?.getBoundingClientRect()
    const check: ConnectCheck = {
      reason: reason === "pointer" ? "pointer" : "keyboard",
      pointer: undefined,
      edgeId: edgeId ?? undefined,
      event,
    }
    const state: ConnectState = {
      reason,
      side,
      fixed,
      start: edgeId === null ? start : null,
      loose,
      placedWith: null,
      accept: acceptFor(fixed, side, loose ?? false, check),
      check,
      resolve: { own: nodeOf(fixed) },
      edge: edgeId,
      original,
      target: null,
      pointer: null,
      client: rect ? { x: rect.left, y: rect.top } : { x: 0, y: 0 },
      valid: [],
      step: null,
      anchorMode: false,
      origin: null,
      off: null,
      unpin: edgeId === null ? () => {} : engine.culler.pin(edgeId),
      returnFocus: null,
      emptyPress: null,
      grab: { x: 0, y: 0 },
      free: null,
      beforeFree: null,
    }
    engine.viewportElement.current?.setAttribute("data-connecting", "")
    setItemAttr(fixed.id, "data-connect-source", "")
    if (edgeId !== null) setReconnecting(edgeId, side)
    interaction.set("connect", true)
    active = state
    return state
  }

  function teardown(state: ConnectState): void {
    active = null
    state.off?.()
    engine.viewportElement.current?.removeAttribute("data-connecting")
    setItemAttr(state.fixed.id, "data-connect-source", null)
    if (state.target) setItemAttr(state.target.over ?? state.target.id, "data-connect-over", null)
    interaction.set("connect", false)
  }

  function cancelConnect(state: ConnectState): void {
    if (active !== state) return
    teardown(state)
    showPreview(null)
    if (state.edge !== null) {
      engine.edges.setDraft(state.edge, null)
      setReconnecting(state.edge, null)
    }
    state.unpin()
    announce(messages().connectCanceled)
  }

  // Confirms the target: `onConnect` or `onReconnect`, the preview (or the held draft) kept until the edge shows it
  function commitConnect(state: ConnectState): void {
    let clearPending: (() => void) | undefined
    let result: unknown
    let trackResult: (result: unknown) => void
    const target = state.target
    if (active !== state) return
    if (!target?.accepted) {
      cancelConnect(state)
      return
    }
    const { onConnect, onReconnect } = frame.current.props
    const edge = state.edge === null ? undefined : store.getEdge(state.edge)
    if (edge && edgeEndMatches(edge, state.side, target.id, target.anchor)) {
      cancelConnect(state)
      return
    }
    teardown(state)
    const edgeId = state.edge
    let heldDraft: unknown = null
    if (edgeId !== null) {
      engine.edges.holdDraft(edgeId)
      heldDraft = engine.edges.draft(edgeId)
    }
    const finish = (): void =>
      nextFrame(() => {
        if (active === null) showPreview(null)
        state.unpin()
        if (edgeId !== null) {
          clearPending?.()
          if (engine.edges.draft(edgeId) === heldDraft) engine.edges.setDraft(edgeId, null)
          if (active?.edge !== edgeId) setReconnecting(edgeId, null)
        }
      })
    try {
      if (state.edge === null) {
        const fixed = target.fixed ?? state.fixed
        const request: ConnectRequest = { from: fixed.id as NodeId, to: copyPointEnd(target.id) }
        if (fixed.anchor) request.fromAnchor = { ...fixed.anchor }
        if (target.anchor) request.toAnchor = { ...target.anchor }
        const fromNode: NodeId = store.getPort(request.from)?.node ?? request.from
        const existingEdges = new Set<EdgeId>(store.edgesOf(fromNode))
        trackResult = announceWhen(() => {
          for (const id of store.edgesOf(fromNode)) {
            if (existingEdges.has(id)) continue
            const added = store.getEdge(id)
            if (!added) continue
            const from = edgeEndRef(added, "from").id
            const to = edgeEndRef(added, "to").id
            const matches = (end: EdgeEnd, wanted: EdgeEnd): boolean =>
              isPointEnd(wanted) ? isPointEnd(end) : endIdsMatch(end, wanted)
            if (
              (matches(from, request.from) && matches(to, request.to)) ||
              (matches(from, request.to) && matches(to, request.from))
            )
              return messages().connected(endName(from), endName(to))
          }
          return null
        })
        result = onConnect?.(request)
      } else {
        const request: ReconnectRequest = {
          edgeId: state.edge,
          end: state.side,
          target: copyPointEnd(target.id),
        }
        if (target.anchor) request.anchor = { ...target.anchor }
        const moved = edge && edgeWithMovedEnd(store, edge, state.side, target.id, target.anchor)
        const movedPath = moved?.path
        const points: readonly Point[] | undefined =
          movedPath && "points" in movedPath ? movedPath.points : undefined
        if (points) request.points = points.map((point) => ({ x: point.x, y: point.y }))
        const reconnectedEdgeId = state.edge
        const side = state.side
        trackResult = announceWhen(() => {
          const current = store.getEdge(reconnectedEdgeId)
          return current &&
            (isPointEnd(target.id)
              ? isPointEnd(edgeEndRef(current, side).id)
              : edgeEndMatches(current, side, target.id, target.anchor))
            ? messages().reconnected(
                endName(edgeEndRef(current, "from").id),
                endName(edgeEndRef(current, "to").id),
              )
            : null
        })
        result = onReconnect?.(request)
      }
      trackResult(result)
    } catch (error) {
      finish()
      throw error
    }
    if (result && typeof (result as PromiseLike<unknown>).then === "function") {
      refresh(state, true)
      if (edgeId !== null) clearPending = markItemPending(items, edgeId)
      ;(result as PromiseLike<unknown>).then(finish, finish)
    } else finish()
  }

  function setPointerCheck(state: ConnectState, point: Point): void {
    state.check.reason = "pointer"
    state.check.pointer = Object.freeze({ x: point.x, y: point.y })
  }

  // Moves to a pointer event's position; `replay` keeps the event the check already has
  function moveToClient(state: ConnectState, event: PointerEvent, replay?: boolean): void {
    const point = screenToDiagramPoint(viewport.get(), {
      x: event.clientX - state.client.x,
      y: event.clientY - state.client.y,
    })
    moveTo(state, point, (replay && state.check.event) || event)
  }

  // Moves the end to a diagram point: resolves the target there (with the grab offset) and refreshes
  function moveTo(state: ConnectState, point: Point, event: Event): void {
    state.pointer = point
    setPointerCheck(state, point)
    state.check.event = event
    if (hasStartModifiers(state)) replaceStart(state, acceptedEndRefOf(state.target))
    const grabbed = { x: point.x + state.grab.x, y: point.y + state.grab.y }
    const resolved = resolveConnectTarget(
      store,
      point,
      viewport.get().zoom,
      state.accept,
      grabbed,
      state.resolve,
    )
    setTarget(state, resolved ? overStateOfTarget(resolved) : null)
    refresh(state)
  }

  // A modifier key while the pointer drives re-runs the modifiers at the same point; true when the key was one
  function onModifierKey(state: ConnectState, event: KeyboardEvent): boolean {
    if (!CONNECT_MODIFIER_KEYS.has(event.key) || event.repeat) return false
    const { connectModifiers } = frame.current.props
    if (active !== state || state.check.reason !== "pointer" || !state.pointer) return true
    if (connectModifiers && connectModifiers.length > 0) moveTo(state, state.pointer, event)
    return true
  }

  function updateClientOrigin(state: ConnectState): void {
    const rect = engine.viewportElement.current?.getBoundingClientRect()
    if (rect) state.client = { x: rect.left, y: rect.top }
  }

  // Pick mode: after a click on a handle, the pointer hovers targets and the next click (or Enter) confirms
  function beginPick(
    side: EdgeSide,
    fixed: ConnectEndRef,
    edgeId: EdgeId | null,
    original: ConnectEndRef | null | undefined,
    event: Event | undefined,
    loose: ConnectEndRef | null,
    start: ConnectStart | null,
  ): ConnectState {
    const state = beginConnect("pick", side, fixed, edgeId, original, event, loose, start)
    state.valid = validConnectTargetIds(store, validAccept(state))
    let lastMove: PointerEvent | null = null
    const onPointerMove = (moveEvent: PointerEvent): void => {
      if (active === state && moveEvent.pointerType !== "touch") {
        lastMove = moveEvent
        updateClientOrigin(state)
        moveToClient(state, moveEvent)
      }
    }
    const unsubscribeViewport = viewport.subscribe(() => {
      if (active === state && lastMove && state.check.reason === "pointer")
        moveToClient(state, lastMove, true)
    })
    const onPointerDown = (downEvent: PointerEvent): void => {
      const target = downEvent.target as Element | null
      if (active !== state) return
      if (target && engine.viewportElement.current?.contains(target)) return
      if (target?.closest?.("[data-diagram-toolbar], [data-diagram-minimap], [data-diagram-help]"))
        return
      cancelConnect(state)
    }
    const onPointerUp = (upEvent: PointerEvent): void => {
      const press = state.emptyPress
      if (active !== state || press?.pointerId !== upEvent.pointerId) return
      state.emptyPress = null
      if (Math.hypot(upEvent.clientX - press.x, upEvent.clientY - press.y) > 3) return
      updateClientOrigin(state)
      moveToClient(state, upEvent)
      if (state.target?.accepted && isPointEnd(state.target.id)) commitConnect(state)
      else cancelConnect(state)
    }
    const onKey = (keyEvent: KeyboardEvent): void => {
      if (active !== state || onModifierKey(state, keyEvent)) return
      if (keyEvent.type === "keydown" && keyEvent.key === "Escape") {
        keyEvent.preventDefault()
        keyEvent.stopPropagation()
        cancelConnect(state)
        if (state.returnFocus?.isConnected) state.returnFocus.focus()
      }
    }
    window.addEventListener("pointermove", onPointerMove, true)
    window.addEventListener("pointerdown", onPointerDown, true)
    window.addEventListener("pointerup", onPointerUp, true)
    window.addEventListener("keydown", onKey, true)
    window.addEventListener("keyup", onKey, true)
    state.off = () => {
      unsubscribeViewport()
      window.removeEventListener("pointermove", onPointerMove, true)
      window.removeEventListener("pointerdown", onPointerDown, true)
      window.removeEventListener("pointerup", onPointerUp, true)
      window.removeEventListener("keydown", onKey, true)
      window.removeEventListener("keyup", onKey, true)
    }
    if (edgeId !== null && original)
      announce(
        messages().reconnectStarted(endName(original.id), edgeName(edgeId), freeEndPossible(state)),
      )
    else announce(messages().connectStarted(endName(fixed.id), freeEndPossible(state)))
    return state
  }

  // The keys land on an item: its first accepted end (or the given anchor), focused and announced
  function targetItem(
    state: ConnectState,
    itemId: ItemId,
    anchor?: ResolvedAnchor,
    quiet = false,
  ): void {
    const accept = validAccept(state)
    let over: ConnectResolution | null
    if (anchor) {
      const result = accept({ id: itemId, anchor })
      over = result
        ? { end: result.end, accepted: true, fixed: result.fixed }
        : { end: { id: itemId, anchor }, accepted: false }
    } else over = connectTargetOnItem(store, itemId, accept)
    setTarget(state, over ? overStateOfTarget(over) : { id: itemId, accepted: false })
    state.step = null
    state.anchorMode = false
    refresh(state)
    const target = state.target
    const focusId = typeof target?.id === "string" ? target.id : itemId
    engine.focusItem(focusId, { reason: "keyboard" })
    if (!quiet) announce(messages().connectOver(endName(focusId), target?.accepted === true))
  }

  // Whether F has somewhere to put a free end that `canConnect` takes
  function freeEndPossible(state: ConnectState): boolean {
    const current = state.target ? { id: state.target.id } : null
    const point = defaultFreeEndPoint(store, state.fixed, current, editor.gridSize.current)
    return point !== null && state.accept(pointEndOver(state.accept, point, state.fixed)) !== null
  }

  // Places the free end at a point (panning to it when off screen); the point when accepted
  function placeFreeEnd(state: ConnectState, point: Point): Point | null {
    const end = pointEndOver(state.accept, point, state.fixed)
    const result = state.accept(end)
    state.free = point
    const open = viewport.getOpenBounds()
    if (
      open &&
      !(
        point.x >= open.x &&
        point.y >= open.y &&
        point.x <= open.x + open.width &&
        point.y <= open.y + open.height
      )
    )
      viewport.panTo(point, { reason: "keyboard" })
    setTarget(state, endWithResolution(end, result))
    refresh(state)
    const target = state.target
    return target?.accepted && isPointEnd(target.id) ? target.id : null
  }

  function startFreeEnd(state: ConnectState, point: Point): void {
    state.beforeFree = state.target
    state.anchorMode = false
    state.step = null
    const placed = placeFreeEnd(state, point)
    if (placed) announce(messages().freeEndStarted(Math.round(placed.x), Math.round(placed.y)))
    else announce(messages().connectOver(messages().pointEnd, false))
  }

  function edgeName(edgeId: EdgeId): string {
    const edge = store.getEdge(edgeId)
    return edge
      ? (edge.label ??
          messages().edgeName(
            endName(edgeEndRef(edge, "from").id),
            endName(edgeEndRef(edge, "to").id),
          ))
      : edgeId
  }

  // An arrow in F mode moves the free end by a grid step (four with Shift)
  function moveFreeEnd(state: ConnectState, from: Point, key: string, shift: boolean): void {
    const direction = ARROW_KEY_DIRECTIONS[key]
    if (!direction) return
    const step = editor.gridSize.current * (shift ? 4 : 1)
    const vector = DIRECTION_VECTORS[direction]
    const placed = placeFreeEnd(state, { x: from.x + vector.x * step, y: from.y + vector.y * step })
    if (placed) announce(messages().freeEndMoved(Math.round(placed.x), Math.round(placed.y)))
    else announce(messages().connectOver(messages().pointEnd, false))
  }

  // An arrow key: moves the free end, steps the anchor in A mode, or lands on the nearest valid item that way
  function moveByArrow(state: ConnectState, key: string, shift: boolean): void {
    if (state.free) {
      moveFreeEnd(state, state.free, key, shift)
      return
    }
    const target = state.target
    if (state.anchorMode && target && typeof target.id === "string") {
      if (!ARROW_KEY_DIRECTIONS[key]) return
      const nodeId = target.id
      const step = nextAnchorStep(
        store,
        nodeId,
        state.step,
        key,
        shift,
        state.accept,
        target.anchor,
      )
      if (step) {
        state.step = step.step
        setTarget(state, overStateOfTarget(step.target))
        refresh(state)
        announce(messages().anchorAt(state.target?.anchor ?? null, endName(nodeId)))
      } else announce(messages().noAnchors(endName(nodeId)))
      return
    }
    const direction = ARROW_KEY_DIRECTIONS[key]
    if (!direction) return
    const next = nearestValidInDirection(
      store,
      target?.id ?? state.fixed.id,
      direction,
      state.valid,
    )
    if (next === null) announce(messages().noNodeInDirection(direction))
    else targetItem(state, next)
  }

  // When the keys take over from the pointer, the target is judged again as the keys would
  function retargetForKeyboard(state: ConnectState): void {
    const target = state.target
    if (!target) return
    const onItem =
      target.over === undefined ? null : connectTargetOnItem(store, target.over, state.accept)
    if (onItem) {
      setTarget(state, overStateOfTarget(onItem))
      refresh(state)
      return
    }
    const proposed = proposedEndOf(target)
    const end: ConnectEndRef = isPointEnd(proposed.id)
      ? pointEndOver(state.accept, proposed.id, state.fixed)
      : proposed
    const result = state.accept(end)
    let next: ConnectOverState = endWithResolution(end, result)
    if (!result && typeof target.id === "string") {
      const onTargetItem = connectTargetOnItem(store, target.id, state.accept)
      if (onTargetItem) next = overStateOfTarget(onTargetItem)
    }
    setTarget(state, next)
    refresh(state)
  }

  // F: a free end at the default point, or back from one to the nearest item (or the one before)
  function toggleFreeEnd(state: ConnectState): void {
    if (state.free) {
      const point = state.free
      state.free = null
      const before = state.beforeFree
      state.beforeFree = null
      const itemId =
        before && typeof before.id === "string"
          ? before.id
          : nearestConnectCandidate(store, point, state.valid)
      if (itemId === null) {
        setTarget(state, null)
        refresh(state)
        announce(messages().noConnectTargets)
        return
      }
      const proposed = before && before.id === itemId ? proposedEndOf(before) : undefined
      targetItem(state, itemId, proposed?.anchor)
      return
    }
    const current = state.target ? { id: state.target.id } : null
    const point = defaultFreeEndPoint(store, state.fixed, current, editor.gridSize.current)
    if (point === null || state.accept(pointEndOver(state.accept, point, state.fixed)) === null)
      announce(messages().connectOver(messages().pointEnd, false))
    else startFreeEnd(state, point)
  }

  // A: anchor mode on the target node (arrows step around its outline), or back to its centre
  function toggleAnchorMode(state: ConnectState): void {
    const target = state.target
    if (!target || typeof target.id !== "string" || !store.getNode(target.id)) return
    const nodeId = target.id
    const name = endName(nodeId)
    if (state.anchorMode) {
      state.anchorMode = false
      state.step = null
      setTarget(state, endWithResolution({ id: nodeId }, state.accept({ id: nodeId })))
      refresh(state)
      const now = state.target
      announce(
        now?.accepted
          ? messages().anchorAt(now.anchor ?? null, name)
          : messages().connectOver(name, false),
      )
      return
    }
    if (nextAnchorStep(store, nodeId, null, "ArrowUp", true, state.accept)) {
      state.anchorMode = true
      announce(messages().anchorAt(target.anchor ?? null, endName(nodeId)))
    } else announce(messages().noAnchors(name))
  }

  // Shift+C / C on a focused edge: moves its far end (Shift: the near one) by keyboard
  function startReconnectByKeyboard(
    event: KeyboardEvent,
    edgeId: EdgeId,
    edge: EdgeEntry,
  ): boolean {
    if (!frame.current.props.onReconnect) return false
    event.preventDefault()
    if (engine.edges.draft(edgeId)) return true
    const farSide = farEndSide(store, edge, engine.focus.originOf(edgeId))
    const side = event.shiftKey ? oppositeEnd(farSide) : farSide
    const movingEnd: ConnectEndRef = edgeEndRef(edge, side)
    const fixedEnd: ConnectEndRef = edgeEndRef(edge, oppositeEnd(side))
    const accept = acceptFor(fixedEnd, side, false, keyboardCheck(edgeId, event))
    const valid: ItemId[] = validConnectTargetIds(store, accept)
    const freePoint = defaultFreeEndPoint(store, fixedEnd, movingEnd, editor.gridSize.current)
    const freeOk = freePoint !== null && accept(pointEndOver(accept, freePoint, fixedEnd)) !== null
    if (valid.length === 0 && !freeOk) {
      announce(messages().noConnectTargets)
      return true
    }
    const state = beginConnect("keyboard", side, fixedEnd, edgeId, movingEnd, event)
    state.origin = edgeId
    state.valid = valid
    const movingId = movingEnd.id
    if (isPointEnd(movingId) && accept(pointEndOver(accept, movingId, fixedEnd)) !== null) {
      if (typeof fixedEnd.id === "string") engine.focusItem(fixedEnd.id, { reason: "keyboard" })
      startFreeEnd(state, movingId)
      return true
    }
    const candidate = isPointEnd(movingId)
      ? nearestConnectCandidate(store, movingId, valid)
      : movingId
    if (candidate === null) {
      cancelConnect(state)
      announce(messages().noConnectTargets)
    } else {
      targetItem(state, candidate, isPointEnd(movingId) ? undefined : movingEnd.anchor, true)
      announce(
        messages().reconnectStarted(endName(movingId), edgeName(edgeId), freeEndPossible(state)),
      )
    }
    return true
  }

  // C on a focused node, port or edge
  function startByKeyboard(event: KeyboardEvent, container: HTMLElement): boolean {
    const target = event.target as Element
    const itemId = dataIdWithin(target, container)
    if (itemId === null) return false
    const { onConnect } = frame.current.props
    store.flush()
    const edge = target.matches("[data-diagram-edge]") ? store.getEdge(itemId) : undefined
    if (edge) return startReconnectByKeyboard(event, itemId, edge)
    if (!onConnect || !(store.getNode(itemId) || store.getPort(itemId))) return false
    event.preventDefault()
    const fixed = modifyStart({ id: itemId }, keyboardCheck(undefined, event))
    const start: ConnectStart = { end: { id: itemId }, loose: null }
    const accept = acceptWithStart(start, fixed, null, keyboardCheck(undefined, event))
    const valid: ItemId[] = validConnectTargetIds(store, accept)
    const freePoint = defaultFreeEndPoint(store, fixed, null, editor.gridSize.current)
    if (
      valid.length === 0 &&
      (freePoint === null || accept(pointEndOver(accept, freePoint, fixed)) === null)
    ) {
      announce(messages().noConnectTargets)
      return true
    }
    const state = beginConnect("keyboard", "to", fixed, null, null, event, null, start)
    state.origin = itemId
    state.valid = valid
    announce(messages().connectStarted(endName(fixed.id), freeEndPossible(state)))
    return true
  }

  // What a press on a connect handle starts: the end under it, anchored on the outline when pressed on the border
  function pressedConnectHandle(event: PointerEvent, container: HTMLElement): ConnectPress | null {
    let anchor: ResolvedAnchor | undefined
    const target = event.target as Element | null
    const handle = target?.closest?.("[data-diagram-connect-handle]")
    if (!handle || !frame.current.props.onConnect) return null
    const itemId: ItemId | null = dataIdWithin(
      handle.closest("[data-diagram-port], [data-diagram-node]"),
      container,
    )
    if (itemId === null) return null
    const isPort = store.getPort(itemId) !== undefined
    if (!isPort && !store.getNode(itemId)) return null
    const current = viewport.get()
    const rect = container.getBoundingClientRect()
    const point = screenToDiagramPoint(current, {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
    })
    const handleAnchor: ResolvedAnchor | undefined = connectHandleAnchors.get(handle)
    if (!isPort)
      anchor = handleAnchor
        ? { ...handleAnchor }
        : outlineAnchorNear(store, itemId, point, 8 / current.zoom)
    const check: ConnectCheck = { reason: "pointer", pointer: Object.freeze(point), event }
    const loose: ConnectEndRef | null = anchor && !handleAnchor ? { id: itemId } : null
    const start: ConnectStart = { end: anchor ? { id: itemId, anchor } : { id: itemId }, loose }
    return {
      side: "to",
      fixed: modifyStart(start.end, check),
      edge: null,
      original: null,
      loose: loose && modifyStart(loose, check),
      start,
    }
  }

  // What a press starts: an edge handle's reconnect, or a connect handle's new connection
  function pressedConnectStart(event: PointerEvent, container: HTMLElement): ConnectPress | null {
    const target = event.target as Element | null
    const { onReconnect } = frame.current.props
    const handle = target?.closest?.("[data-diagram-edge-handle]")
    if (handle && container.contains(handle)) {
      if (!onReconnect) return null
      const edgeId = handle.getAttribute("data-diagram-edge-handle") ?? ""
      const side: EdgeSide = handle.getAttribute("data-end") === "from" ? "from" : "to"
      const edge = store.getEdge(edgeId)
      if (!edge || !store.isEdgeResolved(edgeId) || engine.edges.draft(edgeId)) return null
      return {
        side,
        fixed: edgeEndRef(edge, oppositeEnd(side)),
        edge: edgeId,
        original: edgeEndRef(edge, side),
      }
    }
    return pressedConnectHandle(event, container)
  }

  // A press while picking: on empty canvas it is remembered for the release; on a target it drags the end on
  function claimWhilePicking(
    pick: ConnectState,
    event: PointerEvent,
    container: HTMLElement,
  ): PointerClaim | null {
    if (event.button !== 0 || event.defaultPrevented) return null
    store.flush()
    updateClientOrigin(pick)
    const current = viewport.get()
    const point = screenToDiagramPoint(current, {
      x: event.clientX - pick.client.x,
      y: event.clientY - pick.client.y,
    })
    setPointerCheck(pick, point)
    pick.check.event = event
    if (hasStartModifiers(pick)) replaceStart(pick, acceptedEndRefOf(pick.target))
    const resolved = resolveConnectTarget(
      store,
      point,
      current.zoom,
      pick.accept,
      point,
      pick.resolve,
    )
    if (!resolved || (isPointEnd(resolved.end.id) && resolved.end.over === undefined)) {
      pick.emptyPress = { pointerId: event.pointerId, x: event.clientX, y: event.clientY }
      return null
    }
    pick.emptyPress = null
    moveToClient(pick, event)
    let finished = false
    return {
      ownsClick: true,
      move: (moveEvent, replay) => {
        if (finished || active !== pick || !container.isConnected) return false
        moveToClient(pick, moveEvent, replay)
        return true
      },
      end(commit) {
        if (finished) return
        finished = true
        if (active === pick) {
          if (commit) commitConnect(pick)
          else cancelConnect(pick)
        }
      },
    }
  }

  return {
    handle: {
      claim(event, container) {
        if (active?.reason === "pick") return claimWhilePicking(active, event, container)
        if (active?.reason === "keyboard") cancelConnect(active)
        if (event.button !== 0 || active || event.defaultPrevented) return null
        store.flush()
        const press = pressedConnectStart(event, container)
        if (!press) return null
        const pressAt = { x: event.clientX, y: event.clientY }
        let state: ConnectState | null = null
        let finished = false
        const releaseNativeDrag = suppressNativeDrag(() => state !== null)
        return {
          ownsClick: press.edge === null,
          move(moveEvent, replay) {
            if (finished) return false
            if (!state) {
              if (Math.hypot(moveEvent.clientX - pressAt.x, moveEvent.clientY - pressAt.y) <= 3)
                return false
              state = beginConnect(
                "pointer",
                press.side,
                press.fixed,
                press.edge,
                press.original,
                moveEvent,
                press.loose,
                press.start,
              )
              const originalId = press.original?.id
              if (originalId !== undefined && isPointEnd(originalId)) {
                const pressPoint = screenToDiagramPoint(viewport.get(), {
                  x: pressAt.x - state.client.x,
                  y: pressAt.y - state.client.y,
                })
                state.grab = { x: originalId.x - pressPoint.x, y: originalId.y - pressPoint.y }
              }
              window.getSelection?.()?.removeAllRanges()
              const started = state
              const onKey = (keyEvent: KeyboardEvent): void => {
                if (onModifierKey(started, keyEvent)) return
                if (keyEvent.type !== "keydown" || keyEvent.key !== "Escape") return
                keyEvent.preventDefault()
                keyEvent.stopPropagation()
                finished = true
                releaseNativeDrag()
                cancelConnect(started)
              }
              window.addEventListener("keydown", onKey, true)
              window.addEventListener("keyup", onKey, true)
              started.off = () => {
                window.removeEventListener("keydown", onKey, true)
                window.removeEventListener("keyup", onKey, true)
              }
            }
            if (active !== state) return false
            moveToClient(state, moveEvent, replay)
            return true
          },
          end(commit) {
            if (finished) return
            finished = true
            releaseNativeDrag()
            if (!state) {
              if (commit)
                beginPick(
                  press.side,
                  press.fixed,
                  press.edge,
                  press.original,
                  event,
                  press.loose ?? null,
                  press.start ?? null,
                )
              return
            }
            if (commit) commitConnect(state)
            else cancelConnect(state)
          },
        }
      },
      key(event, container) {
        const state = active
        if (state && state.reason !== "pointer") {
          if (
            event.ctrlKey ||
            event.metaKey ||
            event.altKey ||
            event.key === "?" ||
            event.key === "Tab" ||
            CONNECT_MODIFIER_KEYS.has(event.key)
          )
            return false
          event.preventDefault()
          const notEscape = event.key !== "Escape"
          const wasPointer = state.check.reason === "pointer"
          state.check.reason = "keyboard"
          state.check.pointer = undefined
          if (wasPointer && notEscape) retargetForKeyboard(state)
          state.check.event = event
          if (event.key === "Escape") {
            cancelConnect(state)
            if (state.origin !== null) engine.focusItem(state.origin, { reason: "keyboard" })
          } else if (event.key === "Enter") {
            if (state.target) commitConnect(state)
            else
              announce(messages().connectStarted(endName(state.fixed.id), freeEndPossible(state)))
          } else if (event.key === "f" || event.key === "F") toggleFreeEnd(state)
          else if (state.free) {
            if (ARROW_KEY_DIRECTIONS[event.key]) moveByArrow(state, event.key, event.shiftKey)
          } else if (event.key === "a" || event.key === "A") toggleAnchorMode(state)
          else if (ARROW_KEY_DIRECTIONS[event.key]) moveByArrow(state, event.key, event.shiftKey)
          return true
        }
        if (
          (event.key !== "c" && event.key !== "C") ||
          event.ctrlKey ||
          event.metaKey ||
          event.altKey ||
          event.repeat ||
          active
        )
          return false
        const target = event.target as Element
        if (
          target === container ||
          !isItemOrContainer(target, container) ||
          !target.matches("[data-diagram-node], [data-diagram-port], [data-diagram-edge]")
        )
          return false
        return startByKeyboard(event, container)
      },
      blur(element, nextFocus) {
        const state = active
        if (state?.reason !== "keyboard") return
        if (
          nextFocus &&
          (engine.contains(nextFocus as Node) ||
            (nextFocus instanceof Element && nextFocus.closest("[data-diagram-help]")))
        )
          return
        cancelConnect(state)
      },
    },
    // `useConnect`: starts a pick from a node or port, as a click on its handle would
    start(itemId) {
      if (!frame.current.props.onConnect) return
      store.flush()
      if (!(store.getNode(itemId) || store.getPort(itemId))) return
      if (active) cancelConnect(active)
      const fixed = modifyStart({ id: itemId }, keyboardCheck())
      const start: ConnectStart = { end: { id: itemId }, loose: null }
      if (
        validConnectTargetIds(store, acceptWithStart(start, fixed, null, keyboardCheck()))
          .length === 0
      ) {
        announce(messages().noConnectTargets)
        return
      }
      const previous = document.activeElement
      const state = beginPick("to", fixed, null, null, undefined, null, start)
      state.returnFocus =
        previous instanceof HTMLElement && previous !== document.body ? previous : null
      engine.focusItem(itemId, { reason: "keyboard" })
    },
    cancel() {
      if (active) cancelConnect(active)
      announcer.dispose()
    },
  }
}

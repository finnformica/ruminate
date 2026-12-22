// Ported from diagram-ui's docs-site bundle (module 47814). See README.md.
// Resizing: a resizable node by its handles, the selection by its bounds'
// handles (scaling every node in it) and a group (scaling its members), by
// pointer or with R and the arrow keys, through `onNodeResizeEnd`.
import { RESIZE_HANDLE_POSITIONS, sizesEqual } from "../collisions/collisions"
import { isItemOrContainer } from "../components/item-selectors"
import { listenModifierKeys, modifierHeld } from "../engine/modifier-keys"
import { selectionAfterClick } from "../engine/selection-utils"
import type { Engine } from "../engine/types"
import { liveContentOriginOf } from "../geometry/live-geometry"
import { groupMembersOf, isGroupId } from "../geometry/node-tree-geometry"
import type {
  NodeChange,
  NodeId,
  NodeResizeEndDetails,
  Point,
  Rect,
  ResizeContext,
  ResizeHandlePosition,
} from "../types"
import type { DropHolds } from "./drop-holds"
import { alignmentGuideCollector } from "./edge-move-helpers"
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
  AutoSize,
  EditorContextValue,
  EditorFrameRef,
  HandlerInstall,
  NodeResizeHandler,
} from "./editor-types"
import { nodeGeometryReader } from "./held-bounds"
import {
  ancestorsShift,
  groupGrowthSuffix,
  nudgeDeltaForKey,
  splitDragChanges,
} from "./node-drag-helpers"
import {
  applyResizeModifiers,
  autoSizeKept,
  boxFromHandleDelta,
  boxKeepingAxes,
  childrenShiftedByOrigin,
  collectGroupResize,
  groupResizeChanges,
  heldNodeBox,
  resizeAxesOf,
  withoutDescendants,
} from "./resize-math"
import { isThenable } from "./thenable"

/** A node scaled by a selection or group resize, as `collectGroupResize` lists it. */
interface ResizeMember {
  id: NodeId
  start: { x: number; y: number; width?: number; height?: number }
  origin?: Point
  resizable: boolean
  parent?: NodeId
  auto?: AutoSize
}

interface ResizeState {
  ids: NodeId[]
  reason: "pointer" | "keyboard"
  handle: ResizeHandlePosition
  /** The box when the resize started, in diagram coordinates. */
  start: Rect
  box: Rect
  event: PointerEvent | KeyboardEvent
  delta: Point
  pointer: Point | undefined
  /** Whether the resize keeps its centre this frame (`resizeFromCenter`). */
  centred: boolean
  /** Which axes the resize has moved: a side handle's, or the arrows pressed so far. */
  moved: { x: boolean; y: boolean }
  /** The auto-sized axes the resize leaves alone. */
  keep: { width: boolean; height: boolean }
  children: NodeChange[]
  changes: NodeChange[]
  /** What the modifiers moved besides the resized nodes (grown parents and their children). */
  others: NodeChange[]
  /** The displacement of the node's ancestors among `others`. */
  shift: Point
  focused: Element | null
  off: (() => void) | null
  offKeys: () => void
  /** The node's own box in its parent's coordinates, or the selection's box. */
  own: Rect
  owned: NodeId[]
  /** The scaled members of a selection or group resize; null for one node. */
  scaled: ResizeMember[] | null
  auto: AutoSize | undefined
  /** The group being resized, when it is one. */
  group?: NodeId
  unpin: () => void
}

type ResizeBase = Omit<ResizeState, "own" | "owned" | "scaled" | "auto" | "group" | "unpin">

type ResizePress =
  { roots: NodeId[]; handle: ResizeHandlePosition } | { id: NodeId; handle: ResizeHandlePosition }

// Installs the resize handler: resize handles by pointer, R and the arrow keys on a focused node
export function installNodeResize(
  engine: Engine,
  editor: EditorContextValue,
  holds: DropHolds,
  frame: EditorFrameRef,
): HandlerInstall<NodeResizeHandler> {
  const { store, motion, culler, selection, interaction, items, viewport } = engine
  const labelOf = (id: NodeId): string => store.getNode(id)?.label ?? id
  const announceDrag = (text: string): void => engine.announce("drag", text)
  const announcer = settledAnnouncer(store, announceDrag)
  const setItemAttr = (id: NodeId, name: string, value: string | null): void => {
    const element = items.get(id)
    if (element) {
      if (value === null) element.removeAttribute(name)
      else element.setAttribute(name, value)
    }
  }
  let active: ResizeState | null = null
  const query = nodeGeometryReader(store, holds.held)
  let modifierChanges: NodeChange[] = []
  const guides = alignmentGuideCollector(editor.guides)

  function baseState(
    ids: NodeId[],
    reason: "pointer" | "keyboard",
    handle: ResizeHandlePosition,
    event: PointerEvent | KeyboardEvent,
    box: Rect,
  ): ResizeBase {
    return {
      ids,
      reason,
      handle,
      start: box,
      box,
      event,
      delta: { x: 0, y: 0 },
      pointer: undefined,
      centred: false,
      moved: reason === "pointer" ? resizeAxesOf(handle) : { x: false, y: false },
      keep: { width: false, height: false },
      children: [],
      changes: [],
      others: [],
      shift: { x: 0, y: 0 },
      focused: null,
      off: null,
      offKeys: () => {},
    }
  }

  // Marks the resized nodes, listens to the modifier keys and makes the state the active one
  function activate(state: ResizeState): ResizeState {
    holds.own(state.owned)
    for (const id of state.ids) setItemAttr(id, "data-resizing", state.handle)
    if (state.group !== undefined) setItemAttr(state.group, "data-resizing", state.handle)
    else if (state.scaled)
      for (const element of editor.selectionBounds)
        element.setAttribute("data-resizing", state.handle)
    interaction.set("resize", true)
    state.offKeys = listenModifierKeys((keyEvent: KeyboardEvent) => {
      if (active !== state) return
      state.event = keyEvent
      const before = state.box
      applyDelta(state, state.delta, state.pointer)
      if (state.reason === "keyboard" && !sizesEqual(before, state.box)) announceSize(state)
    })
    active = state
    return state
  }

  function startNodeResize(
    id: NodeId,
    reason: "pointer" | "keyboard",
    handle: ResizeHandlePosition,
    event: PointerEvent | KeyboardEvent,
  ): ResizeState | null {
    store.flush()
    if (isGroupId(store, id)) {
      selectOnPress(id, reason, event)
      return startGroupResize(groupMembersOf(store, id), reason, handle, event, id)
    }
    const box = heldNodeBox(store, motion, id)
    if (!box) return null
    const parentId = store.getNode(id)?.parentId
    const origin = liveContentOriginOf(store, motion, parentId)
    if (!origin) return null
    selectOnPress(id, reason, event)
    const base = baseState([id], reason, handle, event, {
      ...box,
      x: box.x + origin.x,
      y: box.y + origin.y,
    })
    const auto = editor.autoSize.get(id)
    return activate({
      ...base,
      own: box,
      owned: [id, ...groupMembersOf(store, id)],
      scaled: null,
      auto,
      keep: autoSizeKept(auto, base.moved),
      unpin: culler.pin(id),
    })
  }

  // A pointer press on an unselected node's handle selects it first, as a click would
  function selectOnPress(
    id: NodeId,
    reason: "pointer" | "keyboard",
    event: PointerEvent | KeyboardEvent,
  ): void {
    const mode = selection.getMode()
    if (
      reason === "pointer" &&
      !selection.get().includes(id) &&
      mode !== "none" &&
      selection.isSelectable(id)
    ) {
      const extend = event.shiftKey || event.metaKey || event.ctrlKey
      selection.request(selectionAfterClick(selection.get(), id, extend, mode), "pointer")
    }
  }

  // The selection's top-level nodes when there are at least two
  function selectionRoots(): NodeId[] | null {
    const roots = withoutDescendants(store, selection.get())
    return roots.length >= 2 ? roots : null
  }

  function startGroupResize(
    ids: NodeId[],
    reason: "pointer" | "keyboard",
    handle: ResizeHandlePosition,
    event: PointerEvent | KeyboardEvent,
    groupId?: NodeId,
  ): ResizeState | null {
    store.flush()
    const memberIds = ids.flatMap((id) => (isGroupId(store, id) ? groupMembersOf(store, id) : [id]))
    const collected = collectGroupResize(
      store,
      motion,
      memberIds,
      (id: NodeId) => editor.resizable.has(id),
      (id: NodeId) => {
        const bounds = engine.edges.nodeGeometry(id)?.bounds
        return bounds && { width: bounds.width, height: bounds.height }
      },
      (id: NodeId) => editor.autoSize.get(id),
    )
    if (!collected) return null
    const pins: (() => void)[] = collected.nodes.map((member: ResizeMember) =>
      culler.pin(member.id),
    )
    return activate({
      ...baseState(ids, reason, handle, event, collected.box),
      own: collected.box,
      scaled: collected.nodes,
      owned: collected.nodes.map((member: ResizeMember) => member.id),
      auto: undefined,
      ...(groupId === undefined ? {} : { group: groupId }),
      unpin: () => {
        for (const unpin of pins) unpin()
      },
    })
  }

  // Runs the resize modifiers over a box, collecting the other changes they return
  function applyModifiers(state: ResizeState, box: Rect, minSize: number, startBox: Rect): Rect {
    const { resizeModifiers } = frame.current.props
    if (!resizeModifiers || resizeModifiers.length === 0) return box
    const context: ResizeContext = {
      reason: state.reason,
      originalEvent: state.event,
      handle: state.handle,
      ids: [...state.ids],
      start: { ...state.start },
      proposed: { ...box },
      fromCenter: state.centred,
      ...(state.pointer ? { pointer: state.pointer } : {}),
      zoom: viewport.get().zoom,
      gridSize: frame.current.gridSize,
      visible: viewport.getVisibleBounds() ?? { x: 0, y: 0, width: 0, height: 0 },
      query,
      guide: guides.guide,
    }
    const result = applyResizeModifiers(
      startBox,
      state.handle,
      box,
      minSize,
      resizeModifiers,
      context,
      (changes: NodeChange[]) => {
        modifierChanges = changes
      },
      state.centred,
    )
    guides.show()
    return result
  }

  function fromCenter(state: ResizeState): boolean {
    return modifierHeld(frame.current.props.resizeFromCenter, state.event)
  }

  // A keyboard delta re-expressed when the centre mode changes: half of it from the centre, twice otherwise
  function deltaForCentre(state: ResizeState, delta: Point, centred: boolean): Point {
    if (centred === state.centred) return delta
    const factor = centred ? 0.5 : 2
    return { x: delta.x * factor, y: delta.y * factor }
  }

  // Applies a delta: the new box through the modifiers, then the motion store for the node (or every scaled member) and its children
  function applyDelta(state: ResizeState, delta: Point, pointer?: Point): void {
    const centred = fromCenter(state)
    state.delta = state.reason === "keyboard" ? deltaForCentre(state, delta, centred) : delta
    state.centred = centred
    state.pointer = pointer
    modifierChanges = []
    const modifiers = frame.current.props.resizeModifiers
    const minSize = modifiers && modifiers.length > 0 ? 1 : frame.current.gridSize
    if (state.scaled) {
      const keep = {
        width: !state.moved.x && state.scaled.some((member) => member.auto?.width),
        height: !state.moved.y && state.scaled.some((member) => member.auto?.height),
      }
      const box = boxKeepingAxes(
        applyModifiers(
          state,
          boxFromHandleDelta(state.start, state.handle, state.delta, minSize, centred),
          minSize,
          state.start,
        ),
        state.start,
        keep,
      )
      const group = groupResizeChanges(
        state.start,
        state.handle,
        box,
        state.scaled,
        minSize,
        state.moved,
        centred,
      )
      if (!sizesEqual(group.box, box)) guides.show(false)
      state.box = group.box
      const others = collectOthers(state)
      const scaledIds = new Set(state.scaled.map((member) => member.id))
      state.changes = group.changes.map((change: NodeChange) => {
        const shift = ancestorsShift(store, change.id, others, holds.held, scaledIds)
        return { ...change, x: change.x - shift.x, y: change.y - shift.y }
      })
      for (const change of state.changes) motion.set(change.id, change)
      return
    }
    const id = state.ids[0]
    state.keep = autoSizeKept(state.auto, state.moved)
    const startBox = effectiveStart(state)
    const box = boxKeepingAxes(
      boxFromHandleDelta(startBox, state.handle, state.delta, minSize, centred),
      startBox,
      state.keep,
    )
    const modified = boxKeepingAxes(
      applyModifiers(state, box, minSize, startBox),
      startBox,
      state.keep,
    )
    state.box = modified
    state.shift = ancestorsShift(store, id, collectOthers(state), holds.held)
    motion.set(id, ownChangeOf(state))
    const children: NodeChange[] = childrenShiftedByOrigin(
      store,
      id,
      state.start,
      modified,
      holds.held,
    )
    for (const child of state.children) {
      if (!children.some((next) => next.id === child.id)) holds.restore([child.id])
    }
    for (const child of children) motion.set(child.id, { x: child.x, y: child.y })
    state.children = children
  }

  // The other nodes the modifiers moved (not the scaled members): pinned, owned and written to the motion store
  function collectOthers(state: ResizeState): NodeChange[] {
    const split = splitDragChanges(store, state.ids, modifierChanges)
    const scaledIds = new Set(state.scaled?.map((member) => member.id))
    const others: NodeChange[] = split.others.filter(
      (change: NodeChange) => !scaledIds.has(change.id),
    )
    for (const previous of state.others) {
      if (!others.some((change) => change.id === previous.id)) holds.restore([previous.id])
    }
    for (const change of others) {
      if (!state.owned.includes(change.id)) {
        state.owned.push(change.id)
        const unpin = culler.pin(change.id)
        const previousUnpin = state.unpin
        state.unpin = () => {
          previousUnpin()
          unpin()
        }
      }
      motion.set(change.id, { ...holds.held(change.id), ...change })
    }
    state.others = others
    return others
  }

  // The start box with the kept (auto-sized) axes read from the node as it is now
  function effectiveStart(state: ResizeState): Rect {
    const { keep, start } = state
    if (!keep.width && !keep.height) return start
    const node = store.getNode(state.ids[0])
    return {
      ...start,
      width: keep.width ? (node?.width ?? start.width) : start.width,
      height: keep.height ? (node?.height ?? start.height) : start.height,
    }
  }

  // The size to announce: the box on the resized axes, plus a group's padding
  function reportedSize(state: ResizeState): { width: number; height: number } {
    const box = boxKeepingAxes(state.box, effectiveStart(state), state.keep)
    return withGroupPadding(state, { width: box.width, height: box.height })
  }

  function withGroupPadding(
    state: ResizeState,
    size: { width: number; height: number },
  ): { width: number; height: number } {
    const padding = state.group === undefined ? undefined : store.getNode(state.group)?.padding
    return padding
      ? {
          width: size.width + padding.left + padding.right,
          height: size.height + padding.top + padding.bottom,
        }
      : size
  }

  // Announces the size; with a kept axis, two frames later so the node has measured itself
  function announceSize(state: ResizeState): void {
    const say = (): void => {
      const { width, height } = reportedSize(state)
      announceDrag(
        editorMessagesOf(engine.messages.current).resizing(Math.round(width), Math.round(height)),
      )
    }
    if (state.keep.width || state.keep.height)
      nextFrame(() =>
        nextFrame(() => {
          if (active === state) say()
        }),
      )
    else say()
  }

  // The resized node's change in its parent's coordinates, without the kept sizes
  function ownChangeOf(state: ResizeState): Omit<NodeChange, "id"> {
    const { box, own, start, keep, shift } = state
    const change: Omit<NodeChange, "id"> = {
      x: own.x + (box.x - start.x) - shift.x,
      y: own.y + (box.y - start.y) - shift.y,
    }
    if (!keep.width) change.width = box.width
    if (!keep.height) change.height = box.height
    return change
  }

  function subjectLabel(state: ResizeState): string {
    if (state.group !== undefined) return labelOf(state.group)
    if (state.scaled)
      return editorMessagesOf(engine.messages.current).selectionLabel(state.ids.length)
    return labelOf(state.ids[0])
  }

  function endResize(state: ResizeState, commit: boolean): void {
    if (active !== state) return
    active = null
    holds.own(state.owned, false)
    state.off?.()
    state.offKeys()
    guides.show(false)
    for (const id of state.ids) setItemAttr(id, "data-resizing", null)
    if (state.group !== undefined) setItemAttr(state.group, "data-resizing", null)
    else if (state.scaled)
      for (const element of editor.selectionBounds) element.removeAttribute("data-resizing")
    interaction.set("resize", false)
    if (commit) {
      commitResize(state)
      return
    }
    holds.restore(state.owned)
    state.unpin()
    frame.current.props.onNodeResizeEnd?.([], {
      ids: state.ids,
      reason: state.reason,
      canceled: true,
    })
    announceDrag(editorMessagesOf(engine.messages.current).resizeCanceled)
  }

  // Reports the changes through `onNodeResizeEnd`, holding the sizes until the props show them
  function commitResize(state: ResizeState): void {
    const changes: NodeChange[] = state.scaled
      ? [...state.changes, ...state.others]
      : [{ id: state.ids[0], ...ownChangeOf(state) }, ...state.children, ...state.others]
    const changedIds = changes.map((change) => change.id)
    const token = holds.hold(changes)
    holds.restore(state.owned)
    const settle = (): void =>
      nextFrame(() => {
        holds.settle(changedIds, token)
        state.unpin()
      })
    const base = { ids: state.ids, reason: state.reason, canceled: false }
    const details: NodeResizeEndDetails = state.scaled
      ? { ...base, selection: { start: state.start, end: state.box } }
      : base
    let result: unknown
    try {
      result = frame.current.props.onNodeResizeEnd?.(changes, details)
    } finally {
      if (isThenable(result)) {
        const clears = [
          ...state.ids,
          ...state.others.flatMap((change) => (change.width === undefined ? [] : [change.id])),
        ]
          .filter((id) => changedIds.includes(id))
          .map((id) => markItemPending(items, id))
        const done = (): void => {
          for (const clear of clears) clear()
          settle()
        }
        result.then(done, done)
      } else settle()
    }
    announceResized(state, changes, result)
  }

  // Announces the new size once the store shows every change (at once when it already does)
  function announceResized(state: ResizeState, changes: NodeChange[], result: unknown): void {
    const growthSuffix = groupGrowthSuffix(
      store,
      state.others,
      () => editorMessagesOf(engine.messages.current).grew,
    )
    const message = (): string => {
      const { width, height } = reportedSize(state)
      return (
        editorMessagesOf(engine.messages.current).resized(
          subjectLabel(state),
          Math.round(width),
          Math.round(height),
        ) + growthSuffix()
      )
    }
    const keyOf = (
      change: NodeChange,
      node: { x: number; y: number; width?: number; height?: number },
    ): string =>
      `${node.x},${node.y}${change.width === undefined ? "" : `,${node.width}`}${
        change.height === undefined ? "" : `,${node.height}`
      }`
    const snapshot = (absolute: boolean): string =>
      changes
        .map((change) => {
          const node = store.getNode(change.id)
          const position = absolute ? store.getAbsolutePosition(change.id) : node
          return node && position ? keyOf(change, { ...node, x: position.x, y: position.y }) : ""
        })
        .join(";")
    const expected = changes.map((change) => keyOf(change, change)).join(";")
    if (snapshot(false) === expected) {
      announceDrag(message())
      return
    }
    const before = snapshot(true)
    announcer.when(() => (snapshot(true) !== before ? message() : null), result)
  }

  // The resize handle under a press: the selection's bounds' handle (every root resizable) or a resizable node's
  function pressedResizeHandle(event: PointerEvent, container: HTMLElement): ResizePress | null {
    const target = event.target as Element | null
    const handle = target?.closest?.("[data-diagram-resize-handle]")
    const position = handle?.getAttribute("data-position")
    if (!handle || !position || !RESIZE_HANDLE_POSITIONS.has(position)) return null
    const handlePosition = position as ResizeHandlePosition
    const bounds = handle.closest("[data-diagram-selection-bounds]")
    if (bounds) {
      if (!container.contains(bounds)) return null
      const roots = selectionRoots()
      return roots?.every((id) => editor.resizable.has(id))
        ? { roots, handle: handlePosition }
        : null
    }
    const nodeElement = handle.closest("[data-diagram-node]")
    if (!nodeElement || !container.contains(nodeElement)) return null
    const id = nodeElement.getAttribute("data-id")
    return id !== null && editor.resizable.has(id) ? { id, handle: handlePosition } : null
  }

  // Arrow keys while resizing by keyboard: each resizes by a grid step (both sides from the centre)
  function keyWhileResizing(state: ResizeState, event: KeyboardEvent): boolean {
    if (event.ctrlKey || event.metaKey) return false
    if (event.key === "Escape" || event.key === "Enter") {
      event.preventDefault()
      endResize(state, event.key === "Enter")
      return true
    }
    const delta = nudgeDeltaForKey(event.key, event.shiftKey, frame.current.gridSize)
    if (!delta) return false
    event.preventDefault()
    state.event = event
    if (!((delta.x === 0 || state.moved.x) && (delta.y === 0 || state.moved.y)))
      state.moved = { x: state.moved.x || delta.x !== 0, y: state.moved.y || delta.y !== 0 }
    const before = state.box
    const centred = fromCenter(state)
    const previousDelta = deltaForCentre(state, state.delta, centred)
    state.centred = centred
    const divisor = centred ? 2 : 1
    const size = reportedSize(state)
    applyDelta(state, {
      x: (size.width - state.start.width) / divisor + delta.x,
      y: (size.height - state.start.height) / divisor + delta.y,
    })
    if (sizesEqual(before, state.box))
      applyDelta(state, { x: previousDelta.x + delta.x, y: previousDelta.y + delta.y })
    announceSize(state)
    return true
  }

  // R on a focused node starts a keyboard resize of it, or of the selection when it is in one with bounds
  function startByKey(event: KeyboardEvent, container: HTMLElement): boolean {
    if (
      (event.key !== "r" && event.key !== "R") ||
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
      !target.matches("[data-diagram-node]")
    )
      return false
    const id = target.getAttribute("data-id")
    if (id === null) return false
    event.preventDefault()
    const roots =
      editor.selectionBounds.size !== 0 && selection.get().includes(id) ? selectionRoots() : null
    if (
      !(roots ? roots.every((rootId) => editor.resizable.has(rootId)) : editor.resizable.has(id))
    ) {
      const label = roots
        ? editorMessagesOf(engine.messages.current).selectionLabel(roots.length)
        : labelOf(id)
      announceDrag(editorMessagesOf(engine.messages.current).notResizable(label))
      return true
    }
    const state = roots
      ? startGroupResize(roots, "keyboard", "bottom-right", event)
      : startNodeResize(id, "keyboard", "bottom-right", event)
    if (!state) return true
    state.focused = target
    const { width, height } = withGroupPadding(state, state.start)
    announceDrag(
      editorMessagesOf(engine.messages.current).resizeStarted(
        subjectLabel(state),
        Math.round(width),
        Math.round(height),
      ),
    )
    return true
  }

  return {
    handle: {
      claim(event, container) {
        if (active?.reason === "keyboard") endResize(active, false)
        if (event.button !== 0 || active || event.defaultPrevented) return null
        const press = pressedResizeHandle(event, container)
        if (!press) return null
        const pressAt = { x: event.clientX, y: event.clientY }
        const track = diagramPointerTracker(engine, event)
        let state: ResizeState | null = null
        let finished = false
        const releaseNativeDrag = suppressNativeDrag(() => state !== null)
        return {
          move(moveEvent, replay) {
            if (finished) return false
            if (!state) {
              if (Math.hypot(moveEvent.clientX - pressAt.x, moveEvent.clientY - pressAt.y) <= 3)
                return false
              state =
                "roots" in press
                  ? startGroupResize(press.roots, "pointer", press.handle, event)
                  : startNodeResize(press.id, "pointer", press.handle, event)
              if (!state) {
                finished = true
                releaseNativeDrag()
                return false
              }
              window.getSelection?.()?.removeAllRanges()
              const started = state
              started.off = onEscapeCapture(() => {
                finished = true
                releaseNativeDrag()
                endResize(started, false)
              })
            }
            if (active !== state) return false
            const { pointer, delta } = track(moveEvent)
            if (!replay) state.event = moveEvent
            applyDelta(state, delta, pointer)
            return true
          },
          end(commit) {
            if (!finished) {
              finished = true
              releaseNativeDrag()
              if (state) endResize(state, commit)
            }
          },
        }
      },
      key(event, container) {
        const state = active
        return state?.reason === "keyboard"
          ? keyWhileResizing(state, event)
          : startByKey(event, container)
      },
      blur(element) {
        if (active?.reason === "keyboard" && element === active.focused) endResize(active, false)
      },
    },
    cancel() {
      if (active) endResize(active, false)
      announcer.dispose()
    },
  }
}

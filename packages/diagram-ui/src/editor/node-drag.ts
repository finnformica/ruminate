// Ported from diagram-ui's docs-site bundle (module 47814). See README.md.
// Moving nodes: pointer drags with drop targets (nodes and edges, through
// `collisionDetection` and `canDrop`), Alt-drag copies (a clone of the elements
// moves), keyboard move mode (M), arrow-key nudges, the Tab order, the drag
// modifiers and their guides, all reported through `onNodesDragEnd`.
import {
  dropCandidatesOf,
  edgeDropCandidatesOf,
  pickDropTarget,
  pointerWithin,
  relativeChangesOf,
  type EdgeCandidate,
} from "../collisions/collisions"
import { heldGroupOffset } from "../components/drag-handle"
import { isItemOrContainer, itemOrPortIdAt } from "../components/item-selectors"
import { isSelectableOrInSelectable, selectByKeyboard } from "../components/item-state-attrs"
import { KEYBOARD_MOVE_INTERACTION } from "../engine/contexts"
import { listenModifierKeys } from "../engine/modifier-keys"
import { selectionAfterClick } from "../engine/selection-utils"
import { freeEdgeMidpoint, readingOrderOf } from "../engine/spatial-navigation"
import type { Engine } from "../engine/types"
import { absoluteContentOriginOf } from "../geometry/node-tree-geometry"
import { inflateRect } from "../motion/geometry"
import { closestPointOnPath } from "../motion/path-geometry"
import type {
  DragContext,
  DropTarget,
  EdgeId,
  EdgeMoveRequest,
  ItemId,
  NodeChange,
  NodeId,
  NodesDragEndDetails,
  NodesDragStartEvent,
  Point,
  Rect,
} from "../types"
import { SVG_NS, cloneElementForDragCopy } from "./drag-copy"
import type { DropHolds, HeldChange } from "./drop-holds"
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
  EditorContextValue,
  EditorFrameRef,
  EndPair,
  HandlerInstall,
  NodeDragHandler,
  Store,
} from "./editor-types"
import { heldGroupBounds, nodeGeometryReader } from "./held-bounds"
import {
  ancestorsShift,
  dragStartPosition,
  groupGrowthSuffix,
  itemAccessibleName,
  nudgeDeltaForKey,
  positionsShiftedBy,
  splitDragChanges,
} from "./node-drag-helpers"
import { isThenable } from "./thenable"

/** The item a drag is over: what `pickDropTarget` chose, plus where on an edge. */
interface DropOver {
  id: ItemId
  kind: "node" | "edge"
  accepted: boolean
  at?: number
  point?: Point
}

/** The Alt-drag copy: the cloned elements, moved as one. */
interface DragCopy {
  place(changes: NodeChange[]): void
  remove(): void
}

/** A draggable edge whose free ends move with the dragged nodes. */
interface DraggedEdge {
  edge: EdgeId
  given: EndPair
  points: { from: Point; to: Point }
  result: EndPair | null
  delta: Point
  /** The draft path the engine shows for it, to clear only if still ours. */
  draft: unknown
  unpin: () => void
}

interface DragState {
  ids: NodeId[]
  reason: "pointer" | "keyboard"
  lead: NodeId
  edges: DraggedEdge[]
  starts: Map<NodeId, Point>
  /** What `onNodesDragEnd` would get now: the dragged nodes, then what the modifiers moved. */
  changes: NodeChange[]
  /** The dragged nodes where they are drawn (after their ancestors' displacement). */
  placed: NodeChange[]
  others: NodeChange[]
  owned: NodeId[]
  target: DropOver | null
  /** The parent every dragged node has, when they share one. */
  home: NodeId | undefined
  /** The last drop target announced. */
  heard: DropOver | null
  leftHome: boolean
  /** The items' z order, for drop candidates. */
  order: Map<ItemId, number>
  pins: (() => void)[]
  unpin: () => void
  origin: Element | null
  /** The keys' accumulated offset. */
  offset: Point
  offKeys: (() => void) | null
  event: PointerEvent | KeyboardEvent
  /** The positions before the modifiers, re-applied when a modifier key changes. */
  proposed: NodeChange[]
  pointer: Point | undefined
  copy: DragCopy | null
  /** An arrow-key nudge: one move, dropped at once. */
  nudge: boolean
}

/** A clone of a dragged node's element and where it is drawn. */
interface CopiedNode {
  id: NodeId
  element: HTMLElement
  /** The element's absolute position at its start position. */
  at: Point
  start: Point
}

// Whether two drop targets are the same item with the same accepted flag (null-safe).
const sameDropTarget = (a: DropOver | null | undefined, b: DropOver | null | undefined): boolean =>
  a?.id === b?.id && a?.accepted === b?.accepted

// The nodes a drag moves: the pressed node, or when it is selected, the selected draggable nodes without the ones inside another of them
function dragRootsOf(
  store: Store,
  leadId: NodeId,
  selected: Set<ItemId>,
  isDraggable: (id: NodeId) => boolean,
): NodeId[] {
  if (!selected.has(leadId)) return [leadId]
  const draggable = [...selected].filter((id) => store.getNode(id) && isDraggable(id))
  const draggableSet = new Set(draggable)
  return draggable.filter((id) => {
    let ancestorId = store.getNode(id)?.parentId
    for (let depth = 0; ancestorId !== undefined && depth <= 64; depth++) {
      if (draggableSet.has(ancestorId)) return false
      ancestorId = store.getNode(ancestorId)?.parentId
    }
    return true
  })
}

// Where each dragged node starts: its live position (plus a group's held offset), else its drag start position
function startPositionsOf(
  store: Store,
  motion: Engine["motion"],
  ids: NodeId[],
  held: DropHolds["held"],
): Map<NodeId, Point> {
  const starts = new Map<NodeId, Point>()
  for (const id of ids) {
    const live = motion.get(id)
    const start = dragStartPosition(store, id, held)
    const groupOffset = heldGroupOffset(store, id, held)
    if (live) starts.set(id, { x: live.x + groupOffset.x, y: live.y + groupOffset.y })
    else if (start) starts.set(id, start)
  }
  return starts
}

// The edges whose both ends are among the nodes (and their descendants)
function edgesAmong(store: Store, ids: NodeId[]): EdgeId[] {
  const nodeIds = new Set<NodeId>()
  const visit = (id: NodeId, depth: number): void => {
    nodeIds.add(id)
    if (depth < 64) for (const child of store.childrenOf(id)) visit(child, depth + 1)
  }
  for (const id of ids) visit(id, 0)
  const edgeIds = new Set<EdgeId>()
  for (const nodeId of nodeIds) {
    for (const edgeId of store.edgesOf(nodeId)) {
      const edge = store.getEdge(edgeId)
      if (edge?.from != null && edge.to != null && nodeIds.has(edge.from) && nodeIds.has(edge.to))
        edgeIds.add(edgeId)
    }
  }
  return [...edgeIds]
}

// Builds the copy overlay: an inert, aria-hidden div over the content with the cloned edges in an svg, the cloned edge contents and the cloned nodes
function buildDragCopyOverlay(
  container: Element,
  nodes: CopiedNode[],
  edgeElements: Element[],
  contentElements: Element[],
): DragCopy {
  const doc = container.ownerDocument
  const overlay = doc.createElement("div")
  overlay.setAttribute("aria-hidden", "true")
  overlay.setAttribute("inert", "")
  overlay.style.cssText =
    "position:absolute;left:0;top:0;width:0;height:0;pointer-events:none;z-index:2147483646"
  const svg = doc.createElementNS(SVG_NS, "svg")
  svg.setAttribute("style", "position:absolute;left:0;top:0;width:1px;height:1px;overflow:visible")
  const edgesGroup = doc.createElementNS(SVG_NS, "g")
  for (const element of edgeElements) edgesGroup.append(cloneElementForDragCopy(element))
  svg.append(edgesGroup)
  const contents = doc.createElement("div")
  contents.style.cssText = "position:absolute;left:0;top:0;width:0;height:0"
  for (const element of contentElements) contents.append(cloneElementForDragCopy(element))
  const copies: CopiedNode[] = nodes.map((node) => {
    const clone = cloneElementForDragCopy(node.element)
    overlay.append(clone)
    return { ...node, element: clone }
  })
  overlay.prepend(svg, contents)
  const copy: DragCopy = {
    place(changes) {
      let firstDelta: Point | undefined
      for (const copied of copies) {
        const change = changes.find((entry) => entry.id === copied.id)
        const delta = change
          ? { x: change.x - copied.start.x, y: change.y - copied.start.y }
          : { x: 0, y: 0 }
        firstDelta ??= delta
        copied.element.style.translate = `${copied.at.x + delta.x}px ${copied.at.y + delta.y}px`
      }
      const shift = firstDelta ?? { x: 0, y: 0 }
      edgesGroup.setAttribute("transform", `translate(${shift.x} ${shift.y})`)
      contents.style.translate = `${shift.x}px ${shift.y}px`
    },
    remove: () => overlay.remove(),
  }
  copy.place([])
  container.append(overlay)
  return copy
}

// Group changes expanded to their members: a group reports one change per member instead of its own
function expandGroupChanges(
  store: Store,
  changes: NodeChange[],
  held: DropHolds["held"],
): NodeChange[] {
  const expanded: NodeChange[] = []
  const visit = (groupId: NodeId, dx: number, dy: number, depth: number): void => {
    for (const childId of store.childrenOf(groupId)) {
      const child = store.getNode(childId)
      if (!child) continue
      if (child.group) {
        if (depth < 64) visit(childId, dx, dy, depth + 1)
        continue
      }
      const position = held?.(childId) ?? child
      expanded.push({ id: childId, x: position.x + dx, y: position.y + dy })
    }
  }
  for (const change of changes) {
    if (!store.getNode(change.id)?.group) {
      expanded.push(change)
      continue
    }
    const offset = heldGroupOffset(store, change.id, held)
    visit(change.id, change.x - offset.x, change.y - offset.y, 0)
  }
  return expanded
}

// The box around the dragged nodes at their placed positions (held group bounds, shifted from their start)
function draggedBoundsOf(
  store: Store,
  placed: NodeChange[],
  held: DropHolds["held"],
): Rect | undefined {
  let minX = 1 / 0
  let minY = 1 / 0
  let maxX = -1 / 0
  let maxY = -1 / 0
  for (const change of placed) {
    const start = dragStartPosition(store, change.id, held)
    const bounds = heldGroupBounds(store, change.id, held)
    if (!start || !bounds) continue
    const x = bounds.x + change.x - start.x
    const y = bounds.y + change.y - start.y
    minX = Math.min(minX, x)
    minY = Math.min(minY, y)
    maxX = Math.max(maxX, x + bounds.width)
    maxY = Math.max(maxY, y + bounds.height)
  }
  if (minX !== 1 / 0) return { x: minX, y: minY, width: maxX - minX, height: maxY - minY }
}

// A group's change without its held offset, as the motion store wants it
function groupChangeWithoutOffset(
  store: Store,
  change: NodeChange,
  held: DropHolds["held"],
): NodeChange {
  if (!store.getNode(change.id)?.group) return change
  const offset = heldGroupOffset(store, change.id, held)
  return { ...change, x: change.x - offset.x, y: change.y - offset.y }
}

// The next Tab stop from an item, in depth-first reading order: items not inside a selectable, and ports of those
function nextTabStop(
  store: Store,
  fromId: ItemId,
  direction: "forward" | "backward",
  isInSelectable: ((id: ItemId) => boolean) | undefined,
): ItemId | null {
  const entries: { id: ItemId; stop: boolean }[] = []
  const visit = (ids: ItemId[], parentInSelectable: boolean): void => {
    for (const id of ids) {
      const isPort = store.getPort(id) !== undefined
      const inSelectable = !isPort && isInSelectable?.(id) === true
      entries.push({ id, stop: !(inSelectable || (isPort && parentInSelectable)) })
      if (store.getNode(id))
        visit(readingOrderOf(store, [...store.portsOf(id), ...store.childrenOf(id)]), inSelectable)
    }
  }
  visit(
    readingOrderOf(
      store,
      store.itemIds().filter((id: ItemId) => {
        const node = store.getNode(id)
        return node ? node.parentId === undefined : freeEdgeMidpoint(store, id) !== undefined
      }),
    ),
    false,
  )
  const step = direction === "forward" ? 1 : -1
  const index = entries.findIndex((entry) => entry.id === fromId)
  const edge = direction === "forward" ? -1 : entries.length
  let cursor = index === -1 ? edge : index
  for (cursor += step; cursor >= 0 && cursor < entries.length; cursor += step) {
    const entry = entries[cursor]
    if (entry?.stop) return entry.id
  }
  return null
}

// Tab and Shift+Tab walk the items in reading order, selecting what they land on
function tabToNextItem(engine: Engine, event: KeyboardEvent, container: HTMLElement): boolean {
  if (event.key !== "Tab" || event.ctrlKey || event.metaKey || event.altKey) return false
  const { target } = event
  if (target === container || !isItemOrContainer(target, container)) return false
  const itemId: ItemId | null = itemOrPortIdAt(target, container)
  if (itemId === null) return false
  const { store, focus } = engine
  if (engine.interaction.editing()) return false
  store.flush()
  const fromId: ItemId = store.getEdge(itemId) ? (focus.originOf(itemId) ?? itemId) : itemId
  const nextId = nextTabStop(
    store,
    fromId,
    event.shiftKey ? "backward" : "forward",
    isSelectableOrInSelectable(engine),
  )
  if (nextId === null) return false
  event.preventDefault()
  selectByKeyboard(engine, nextId, false)
  engine.focusItem(nextId, { reason: "keyboard" })
  return true
}

// Installs the node drag handler set: pointer drags, M move mode, arrow nudges, the Tab order
export function installNodeDrag(
  engine: Engine,
  editor: EditorContextValue,
  holds: DropHolds,
  frame: EditorFrameRef,
): HandlerInstall<NodeDragHandler> {
  const { store, motion, culler, selection, interaction, items, viewport } = engine
  const isDraggable = (id: NodeId): boolean => editor.draggable.has(id)
  const labelOf = (id: NodeId | undefined): string =>
    id === undefined ? "" : (store.getNode(id)?.label ?? id)
  const announceDrag = (text: string): void => engine.announce("drag", text)
  const dragAnnouncer = settledAnnouncer(store, announceDrag)
  const parentAnnouncer = settledAnnouncer(store, (text: string) => engine.announce("parent", text))
  const setAttr = (element: Element, name: string, value: string | null): void => {
    if (value === null) element.removeAttribute(name)
    else element.setAttribute(name, value)
  }
  const setItemAttr = (id: ItemId, name: string, value: string | null): void => {
    const element = items.get(id)
    if (element) setAttr(element, name, value)
  }
  // data-drag-over on the target; for an edge, on its edge contents too
  const setDragOver = (target: DropOver, value: string | null): void => {
    setItemAttr(target.id, "data-drag-over", value)
    if (target.kind !== "edge") return
    const viewportElement = engine.viewportElement.current
    for (const element of viewportElement?.querySelectorAll("[data-diagram-edge-content]") ?? []) {
      if (element.getAttribute("data-diagram-edge-content") === target.id)
        setAttr(element, "data-drag-over", value)
    }
  }
  let active: DragState | null = null
  const query = nodeGeometryReader(store, holds.held)
  const guides = alignmentGuideCollector(editor.guides)

  // The draggable edges among the dragged items whose free ends will move along (only with `onEdgeMove`)
  function draggedEdgesOf(ids: Set<ItemId>): DraggedEdge[] {
    if (!frame.current.props.onEdgeMove) return []
    const dragged: DraggedEdge[] = []
    for (const id of ids) {
      const edge = store.getEdge(id)
      if (!edge || !editor.draggableEdges.has(id)) continue
      const given: EndPair = edgeEndIds(edge)
      const points =
        hasPointEnd(given) && !engine.edges.draft(id) ? movedEndPoints(engine, id, given) : null
      if (points)
        dragged.push({
          edge: id,
          given,
          points,
          result: null,
          delta: { x: 0, y: 0 },
          draft: null,
          unpin: culler.pin(id),
        })
    }
    return dragged
  }

  function startDrag(
    leadId: NodeId,
    reason: "pointer" | "keyboard",
    event: PointerEvent | KeyboardEvent,
    nudge = false,
  ): DragState | null {
    store.flush()
    const selectedIds = new Set<ItemId>(selection.get())
    const ids = dragRootsOf(store, leadId, selectedIds, isDraggable)
    const { onNodesDragStart, onNodesDragEnd } = frame.current.props
    if (onNodesDragStart) {
      const startEvent: NodesDragStartEvent = new CustomEvent("diagram.nodesDragStart", {
        cancelable: true,
        detail: { ids, reason, originalEvent: event },
      })
      onNodesDragStart(startEvent)
      if (startEvent.defaultPrevented) {
        onNodesDragEnd?.([], {
          ids,
          reason,
          canceled: true,
          dropTarget: null,
          edges: [],
          originalEvent: event,
          copy: false,
        })
        return null
      }
    }
    const mode = selection.getMode()
    if (
      reason === "pointer" &&
      !selectedIds.has(leadId) &&
      mode !== "none" &&
      selection.isSelectable(leadId)
    ) {
      const extend = event.shiftKey || event.metaKey || event.ctrlKey
      selection.request(selectionAfterClick(selection.get(), leadId, extend, mode), "pointer")
    }
    const pins: (() => void)[] = ids.map((id) => culler.pin(id))
    const starts = startPositionsOf(store, motion, ids, holds.held)
    const parents = new Set<NodeId | undefined>(ids.map((id) => store.getNode(id)?.parentId))
    const startChanges: NodeChange[] = [...starts].map(([id, position]) => ({
      id,
      x: position.x,
      y: position.y,
    }))
    const drag: DragState = {
      ids,
      reason,
      lead: leadId,
      edges: draggedEdgesOf(selectedIds.has(leadId) ? selectedIds : new Set()),
      starts,
      changes: startChanges,
      placed: startChanges,
      others: [],
      owned: [...ids],
      target: null,
      home: parents.size === 1 ? [...parents][0] : undefined,
      heard: null,
      leftHome: false,
      order: new Map(store.itemIds().map((id: ItemId, index: number) => [id, index])),
      pins,
      unpin: () => {
        for (const unpin of pins) unpin()
      },
      origin: null,
      offset: { x: 0, y: 0 },
      offKeys: null,
      event,
      proposed: startChanges,
      pointer: undefined,
      copy: null,
      nudge,
    }
    drag.offKeys = listenModifierKeys((keyEvent: KeyboardEvent) => {
      if (active === drag) {
        drag.event = keyEvent
        updateCopy(drag, keyEvent)
        propose(drag, drag.proposed, drag.pointer)
      }
    })
    if (reason === "keyboard" && !nudge && drag.home !== undefined) {
      const target = dropTargetAt(drag, drag.changes)
      if (target?.kind === "node" && target.id === drag.home) drag.heard = target
    }
    for (const id of ids) setItemAttr(id, "data-dragging", "")
    holds.own(drag.owned)
    interaction.set(reason === "keyboard" ? KEYBOARD_MOVE_INTERACTION : "drag", true)
    active = drag
    updateCopy(drag, event)
    return drag
  }

  // Asks `copyOnDrag` with the event and builds or removes the copy when the answer changes
  function updateCopy(drag: DragState, event: PointerEvent | KeyboardEvent): void {
    if (drag.nudge) return
    const wantsCopy = frame.current.props.copyOnDrag?.(event) ?? false
    if (wantsCopy !== (drag.copy !== null)) {
      drag.copy?.remove()
      drag.copy = wantsCopy ? createDragCopy(drag) : null
    }
  }

  // Clones the dragged nodes, the edges between them and those edges' contents into an overlay; the nodes themselves go back to their props' positions
  function createDragCopy(drag: DragState): DragCopy | null {
    const contentLayer = engine.viewportElement.current?.querySelector(
      ":scope > [data-diagram-content]",
    )
    if (!contentLayer) return null
    const nodes: CopiedNode[] = []
    for (const id of drag.ids) {
      const element = items.get(id)
      const absolute = store.getAbsolutePosition(id)
      const node = store.getNode(id)
      const start = drag.starts.get(id) ?? { x: 0, y: 0 }
      if (element && absolute && node) {
        const at = { x: absolute.x - node.x + start.x, y: absolute.y - node.y + start.y }
        nodes.push({ id, element, at, start })
      }
    }
    holds.restore(drag.ids)
    const copiedEdgeIds = new Set(edgesAmong(store, drag.ids))
    const edgeElements: Element[] = [...copiedEdgeIds].flatMap((id) => items.get(id) ?? [])
    const contentElements = [
      ...contentLayer.querySelectorAll("[data-diagram-edge-content]"),
    ].filter((element) =>
      copiedEdgeIds.has(element.getAttribute("data-diagram-edge-content") ?? ""),
    )
    return buildDragCopyOverlay(contentLayer, nodes, edgeElements, contentElements)
  }

  // Runs the drag modifiers over the proposed positions
  function applyDragModifiers(
    drag: DragState,
    proposed: NodeChange[],
    pointer: Point | undefined,
  ): NodeChange[] {
    const { dragModifiers } = frame.current.props
    if (!dragModifiers || dragModifiers.length === 0) return proposed
    const current = viewport.get()
    // TODO(port): types.ts's DragContext lists `ids`, which neither the docs' declaration nor the code has
    const context = {
      reason: drag.reason,
      originalEvent: drag.event,
      start: [...drag.starts].map(([id, position]) => ({ id, x: position.x, y: position.y })),
      proposed: proposed.map((change) => ({ id: change.id, x: change.x, y: change.y })),
      ...(pointer ? { pointer } : {}),
      zoom: current.zoom,
      gridSize: frame.current.gridSize,
      visible: viewport.getVisibleBounds() ?? { x: 0, y: 0, width: 0, height: 0 },
      query,
      guide: guides.guide,
    } as DragContext
    let result = proposed
    for (const modifier of dragModifiers) result = modifier(result, context)
    guides.show()
    return result
  }

  // Moves the draggable edges' free ends by the lead node's displacement, drawn as drafts
  function moveDraggedEdges(drag: DragState, placed: NodeChange[]): void {
    let anchorId: NodeId | undefined = drag.lead
    while (anchorId !== undefined && !drag.starts.has(anchorId))
      anchorId = store.getNode(anchorId)?.parentId
    const placedLead = placed.find((change) => change.id === anchorId)
    const startLead = anchorId === undefined ? undefined : drag.starts.get(anchorId)
    const delta =
      placedLead && startLead
        ? { x: placedLead.x - startLead.x, y: placedLead.y - startLead.y }
        : { x: 0, y: 0 }
    for (const dragged of drag.edges) {
      const moved: EndPair = {
        from: shiftPointEnd(dragged.given.from, delta),
        to: shiftPointEnd(dragged.given.to, delta),
      }
      const edge = store.getEdge(dragged.edge)
      const pending = !!edge && draftEdgeWithEnds(engine, dragged.edge, edge, moved)
      dragged.result = pending ? moved : null
      dragged.delta = delta
      dragged.draft = engine.edges.draft(dragged.edge)
    }
  }

  // Tells `useDragListener`s the changes of this frame
  function notifyListeners(drag: DragState): void {
    if (editor.listeners.size === 0) return
    const details = { reason: drag.reason, originalEvent: drag.event }
    const changes = expandGroups(drag.changes)
    for (const listener of editor.listeners) listener(changes, details)
  }

  // Keyboard moves announce the drop target they reach and the one they leave
  function announceDropTarget(drag: DragState, target: DropOver | null): void {
    const previous = drag.heard
    drag.heard = target
    if (sameDropTarget(previous, target)) return
    const messages = editorMessagesOf(engine.messages.current)
    const nameOf = (over: DropOver): string =>
      over.kind === "edge" ? itemAccessibleName(engine, over.id) : labelOf(over.id)
    const isHome = target?.kind === "node" && target.id === drag.home
    const hadLeftHome = drag.leftHome
    drag.leftHome = false
    if (target && !isHome) {
      const text =
        target.kind === "edge"
          ? messages.dropOverEdge(nameOf(target), target.accepted)
          : messages.dropOver(nameOf(target), target.accepted)
      engine.announce("drop", text)
      return
    }
    if (previous && previous.id !== target?.id) {
      const text = messages.dropLeft(nameOf(previous))
      engine.announce("drop", text)
      drag.leftHome = previous.kind === "node" && previous.id === drag.home
      return
    }
    if (isHome && hadLeftHome) engine.withdraw("drop")
  }

  // Places the nodes at proposed positions: modifiers, ancestors' displacement, the motion store (or the copy), the edges, the listeners, the drop target
  function propose(drag: DragState, proposed: NodeChange[], pointer?: Point): void {
    drag.proposed = proposed
    drag.pointer = pointer
    const split = splitDragChanges(store, drag.ids, applyDragModifiers(drag, proposed, pointer))
    const others: NodeChange[] = drag.copy ? [] : split.others
    drag.placed = split.dragged.map(({ id, x, y }: NodeChange) => {
      const shift = ancestorsShift(store, id, split.others, holds.held)
      return { id, x: x + shift.x, y: y + shift.y }
    })
    drag.changes = drag.copy ? drag.placed : [...split.dragged, ...others]
    for (const previous of drag.others) {
      if (!others.some((change) => change.id === previous.id)) holds.restore([previous.id])
    }
    for (const change of others) {
      if (!drag.owned.includes(change.id)) {
        drag.owned.push(change.id)
        drag.pins.push(culler.pin(change.id))
      }
    }
    drag.others = others
    if (drag.copy) drag.copy.place(drag.placed)
    else
      for (const change of drag.changes)
        motion.set(
          change.id,
          groupChangeWithoutOffset(store, { ...holds.held(change.id), ...change }, holds.held),
        )
    if (drag.edges.length > 0) moveDraggedEdges(drag, drag.copy ? [] : drag.placed)
    notifyListeners(drag)
    const target = dropTargetAt(drag, drag.placed, pointer)
    if (drag.nudge) {
      drag.target = target
      return
    }
    const previous = drag.target
    drag.target = target
    if (drag.reason === "keyboard") announceDropTarget(drag, target)
    if (!sameDropTarget(previous, target)) {
      if (previous) setDragOver(previous, null)
      if (target) setDragOver(target, target.accepted ? "" : "rejected")
    }
  }

  function expandGroups(changes: NodeChange[]): NodeChange[] {
    return changes.some((change) => store.getNode(change.id)?.group)
      ? expandGroupChanges(store, changes, holds.held)
      : changes
  }

  // The drop target for the dragged box and a point: `collisionDetection` over the node (and edge) candidates, judged by `canDrop`
  function pickTargetFor(drag: DragState, dragged: Rect, pointer: Point): DropOver | null {
    let edgeCandidates: EdgeCandidate[] | undefined
    const { collisionDetection = pointerWithin, canDrop } = frame.current.props
    const left = Math.min(dragged.x, pointer.x)
    const top = Math.min(dragged.y, pointer.y)
    const queryRect: Rect = {
      x: left,
      y: top,
      width: Math.max(dragged.x + dragged.width, pointer.x) - left,
      height: Math.max(dragged.y + dragged.height, pointer.y) - top,
    }
    const zoom = viewport.get().zoom
    const target: DropOver | null = pickDropTarget(
      collisionDetection({
        pointer,
        dragged,
        zoom,
        candidates: dropCandidatesOf(store, drag.ids, queryRect, drag.order),
        get edges() {
          if (drag.nudge) return []
          const pad = 64 / zoom
          return (edgeCandidates ??= edgeDropCandidatesOf(
            store,
            engine.edges,
            drag.ids,
            inflateRect(queryRect, pad, pad),
            pointer,
          ))
        },
      }).filter((id: ItemId) => !drag.nudge || store.getNode(id) !== undefined),
      drag.ids,
      canDrop,
      (id: ItemId) => (store.getEdge(id) ? "edge" : "node"),
    )
    if (target?.kind !== "edge") return target
    const segments = engine.edges.get(target.id)?.segments
    const nearest = segments && closestPointOnPath(segments, pointer)
    return nearest ? { ...target, at: nearest.at, point: nearest.point } : target
  }

  function dropTargetAt(drag: DragState, placed: NodeChange[], pointer?: Point): DropOver | null {
    const bounds = draggedBoundsOf(store, placed, holds.held)
    if (!bounds) return null
    const point = pointer ?? {
      x: bounds.x + bounds.width / 2,
      y: bounds.y + bounds.height / 2,
    }
    return pickTargetFor(drag, bounds, point)
  }

  // Clears the edge drafts this drag made (if still its own) and unpins the edges
  function releaseEdgeDrafts(drag: DragState): void {
    for (const dragged of drag.edges) {
      if (dragged.draft !== null && engine.edges.draft(dragged.edge) === dragged.draft)
        engine.edges.setDraft(dragged.edge, null)
      dragged.unpin()
    }
  }

  // The edge moves to report: edges whose ends changed keep their drafts held; the others' drafts are cleared
  function edgeMoveRequestsOf(drag: DragState): EdgeMoveRequest[] {
    const requests: EdgeMoveRequest[] = []
    for (const dragged of drag.edges) {
      if (dragged.result && !endPairsEqual(dragged.result, dragged.given)) {
        engine.edges.holdDraft(dragged.edge)
        const { from, to } = dragged.result
        requests.push({ edgeId: dragged.edge, from, to, reason: drag.reason, delta: dragged.delta })
      } else engine.edges.setDraft(dragged.edge, null)
    }
    return requests
  }

  // Announces the move once the store shows a node somewhere new (not at a position it already held)
  function announceMoved(
    ids: NodeId[],
    positionsBefore: Map<NodeId, Point[]>,
    message: () => string,
    moved: boolean,
    result: unknown,
  ): void {
    if (!moved) {
      announceDrag(message())
      return
    }
    const positionKey = (id: NodeId, position: Point): string => {
      const parentId = store.getNode(id)?.parentId
      const origin =
        parentId === undefined ? { x: 0, y: 0 } : absoluteContentOriginOf(store, parentId)
      return origin ? `${origin.x + position.x},${origin.y + position.y}` : ""
    }
    const placementKey = (id: NodeId): string => {
      const node = store.getNode(id)
      return node ? `${positionKey(id, node)},${node.parentId}` : ""
    }
    const placementsBefore = ids.map(placementKey)
    const knownPositions = ids.map(
      (id) => new Set((positionsBefore.get(id) ?? []).map((position) => positionKey(id, position))),
    )
    const hasMoved = (): boolean =>
      ids.some((id, index) => {
        const key = placementKey(id)
        const node = store.getNode(id)
        return (
          key !== placementsBefore[index] &&
          !(node && knownPositions[index]?.has(positionKey(id, node)))
        )
      })
    dragAnnouncer.when(() => (hasMoved() ? message() : null), result)
  }

  // Ends the drag: a cancel restores everything; a drop holds the positions, reports the changes and announces once they show
  function endDrag(
    drag: DragState,
    commit: boolean,
    event?: PointerEvent | KeyboardEvent,
  ): unknown {
    if (active !== drag) return
    active = null
    holds.own(drag.owned, false)
    if (event) drag.event = event
    drag.offKeys?.()
    const wasCopy = drag.copy !== null
    drag.copy?.remove()
    drag.copy = null
    for (const id of drag.ids) setItemAttr(id, "data-dragging", null)
    if (drag.target) setDragOver(drag.target, null)
    engine.withdraw("drop")
    guides.show(false)
    interaction.set(drag.reason === "keyboard" ? KEYBOARD_MOVE_INTERACTION : "drag", false)
    const { onNodesDragEnd } = frame.current.props
    const { messages } = engine
    const details = { ids: drag.ids, reason: drag.reason, originalEvent: drag.event }
    if (!commit) {
      holds.restore(drag.owned)
      releaseEdgeDrafts(drag)
      drag.unpin()
      onNodesDragEnd?.([], { ...details, canceled: true, dropTarget: null, edges: [], copy: false })
      announceDrag(editorMessagesOf(messages.current).moveCanceled)
      return
    }
    const changes = expandGroups(drag.changes)
    const changedIds = changes.map((change) => change.id)
    const memberIds = expandGroups(drag.ids.map((id) => ({ id, x: 0, y: 0 }))).map(
      (change) => change.id,
    )
    const dropTarget = dropTargetDetails(drag.target, expandGroups(drag.placed))
    if (wasCopy) {
      holds.restore(drag.owned)
      releaseEdgeDrafts(drag)
      drag.unpin()
      onNodesDragEnd?.(changes, {
        ...details,
        canceled: false,
        dropTarget,
        edges: [],
        copy: wasCopy,
      })
      return
    }
    const edgeRequests = edgeMoveRequestsOf(drag)
    const positionsBefore = new Map<NodeId, Point[]>(
      memberIds.map((id) => {
        const start: Point | undefined = drag.starts.get(id) ?? holds.held(id) ?? store.getNode(id)
        const waiting: HeldChange[] = holds.waiting(id)
        return [id, [...(start ? [{ x: start.x, y: start.y }] : []), ...waiting]]
      }),
    )
    const token = holds.hold(changes)
    for (const change of changes) {
      if (!drag.owned.includes(change.id)) motion.set(change.id, holds.held(change.id) ?? change)
    }
    holds.restore(drag.owned.filter((id) => !changedIds.includes(id)))
    const settle = (): void =>
      nextFrame(() => {
        holds.settle(changedIds, token)
        releaseEdgeDrafts(drag)
        drag.unpin()
      })
    let result: unknown
    try {
      const endDetails: NodesDragEndDetails = {
        ...details,
        canceled: false,
        dropTarget,
        edges: edgeRequests,
        copy: wasCopy,
      }
      result = onNodesDragEnd?.(changes, endDetails)
    } finally {
      if (isThenable(result)) {
        const sizedOtherIds = drag.others.flatMap((change) =>
          change.width === undefined ? [] : [change.id],
        )
        const candidates = [...drag.ids, ...memberIds, ...sizedOtherIds]
        const kept = new Set([...changedIds, ...drag.ids])
        const clears = [
          ...candidates.filter((id) => kept.has(id)).map((id) => markItemPending(engine.items, id)),
          ...edgeRequests.map((request) => markItemPending(engine.items, request.edgeId)),
        ]
        const done = (): void => {
          for (const clear of clears) clear()
          settle()
        }
        result.then(done, done)
      } else settle()
    }
    const growthSuffix = groupGrowthSuffix(
      store,
      drag.others,
      () => editorMessagesOf(engine.messages.current).grew,
    )
    const message = (): string =>
      editorMessagesOf(engine.messages.current).moved(labelOf(drag.ids[0]), drag.ids.length) +
      growthSuffix()
    const moved = changes.some((change) => {
      const node = store.getNode(change.id)
      return node !== undefined && (node.x !== change.x || node.y !== change.y)
    })
    announceMoved(memberIds, positionsBefore, message, moved, result)
    return result
  }

  // The `dropTarget` of the details: the edge with where on it, or the node with the changes relative to it
  function dropTargetDetails(target: DropOver | null, placed: NodeChange[]): DropTarget | null {
    if (!target?.accepted) return null
    if (target.kind === "edge")
      return {
        id: target.id,
        kind: "edge",
        at: target.at ?? 0,
        point: target.point ?? { x: 0, y: 0 },
      }
    return {
      id: target.id,
      kind: "node",
      relativeChanges: relativeChangesOf(store, placed, target.id),
    }
  }

  // The first draggable node from a pressed node up its ancestors
  function draggableAncestorOf(nodeId: NodeId): NodeId | undefined {
    let id: NodeId | undefined = nodeId
    for (let depth = 0; id !== undefined && depth <= 64 && store.getNode(id); depth++) {
      if (isDraggable(id)) return id
      id = store.getNode(id)?.parentId
    }
  }

  // A nudge that leaves or enters a group announces it once the props show the new parent
  function announceParentChange(
    drag: DragState,
    dropTarget: DropTarget | null,
    result: unknown,
  ): void {
    const messages = editorMessagesOf(engine.messages.current)
    const targetId = dropTarget?.id
    if (targetId === drag.home || (targetId === undefined && drag.home === undefined)) return
    const text =
      targetId === undefined
        ? messages.dropLeft(labelOf(drag.home))
        : messages.dropEntered(labelOf(targetId))
    parentAnnouncer.when(
      () => (drag.ids.every((id) => store.getNode(id)?.parentId === targetId) ? text : null),
      result,
    )
  }

  const handler: NodeDragHandler = {
    cancelKeyboardMove(event) {
      if (active?.reason === "keyboard") endDrag(active, false, event)
    },
    claim(event, container) {
      handler.cancelKeyboardMove?.(event)
      if (event.button !== 0 || active) return null
      const target = event.target as Element | null
      const nodeElement = target?.closest?.("[data-diagram-node]")
      const nodeId =
        nodeElement && container.contains(nodeElement) ? nodeElement.getAttribute("data-id") : null
      if (nodeId === null) return null
      store.flush()
      const dragId = draggableAncestorOf(nodeId)
      if (dragId === undefined) return null
      if ((editor.handles.get(dragId) ?? 0) > 0) {
        const handle = target?.closest("[data-diagram-drag-handle]")
        if (handle?.closest("[data-diagram-node]")?.getAttribute("data-id") !== dragId) return null
      }
      const pressAt = { x: event.clientX, y: event.clientY }
      const track = diagramPointerTracker(engine, event)
      let drag: DragState | null = null
      let finished = false
      const releaseNativeDrag = suppressNativeDrag(() => drag !== null)
      return {
        move(moveEvent, replay) {
          if (finished) return false
          if (!drag) {
            if (Math.hypot(moveEvent.clientX - pressAt.x, moveEvent.clientY - pressAt.y) <= 3)
              return false
            drag = startDrag(dragId, "pointer", event)
            if (!drag) {
              finished = true
              releaseNativeDrag()
              return false
            }
            window.getSelection?.()?.removeAllRanges()
            const started = drag
            const offEscape = onEscapeCapture((escapeEvent: KeyboardEvent) => {
              finished = true
              releaseNativeDrag()
              endDrag(started, false, escapeEvent)
            })
            const offKeys = started.offKeys
            started.offKeys = () => {
              offKeys?.()
              offEscape()
            }
          }
          if (active !== drag) return false
          const { pointer, delta } = track(moveEvent)
          if (!replay) {
            drag.event = moveEvent
            updateCopy(drag, moveEvent)
          }
          propose(drag, positionsShiftedBy(drag.starts, delta), pointer)
          return true
        },
        end(commit, endEvent) {
          if (!finished) {
            finished = true
            releaseNativeDrag()
            if (drag) endDrag(drag, commit, endEvent)
          }
        },
      }
    },
    key(event, container) {
      const drag = active
      if (drag?.reason === "keyboard") {
        if (event.ctrlKey || event.metaKey) return false
        if (event.key === "Escape" || event.key === "Enter") {
          event.preventDefault()
          endDrag(drag, event.key === "Enter", event)
          return true
        }
        if (event.altKey) return false
        const delta = nudgeDeltaForKey(event.key, event.shiftKey, frame.current.gridSize)
        if (!delta) return false
        event.preventDefault()
        drag.event = event
        updateCopy(drag, event)
        drag.offset = { x: drag.offset.x + delta.x, y: drag.offset.y + delta.y }
        propose(drag, positionsShiftedBy(drag.starts, drag.offset))
        return true
      }
      if (
        (event.key !== "m" && event.key !== "M") ||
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
      if (!isDraggable(id)) {
        announceDrag(editorMessagesOf(engine.messages.current).notMovable(labelOf(id)))
        return true
      }
      const started = startDrag(id, "keyboard", event)
      if (!started) return true
      started.origin = target
      announceDrag(
        editorMessagesOf(engine.messages.current).moveStarted(labelOf(id), started.ids.length),
      )
      return true
    },
    tab: (event, container) => tabToNextItem(engine, event, container),
    nudge(event, container) {
      if (event.ctrlKey || event.metaKey || event.altKey || active || interaction.editing())
        return false
      const target = event.target as Element
      if (target === container || !target.matches("[data-diagram-node]")) return false
      const id = target.getAttribute("data-id")
      if (id === null || !isDraggable(id)) return false
      const delta = nudgeDeltaForKey(event.key, event.shiftKey, frame.current.gridSize)
      if (!delta) return false
      event.preventDefault()
      const drag = startDrag(id, "keyboard", event, true)
      if (!drag) return true
      propose(drag, positionsShiftedBy(drag.starts, delta))
      const dropTarget = dropTargetDetails(drag.target, drag.placed)
      announceParentChange(drag, dropTarget, endDrag(drag, true, event))
      return true
    },
    blur(element) {
      if (active?.reason === "keyboard" && element === active.origin) endDrag(active, false)
    },
  }

  return {
    handle: handler,
    cancel() {
      if (active) endDrag(active, false)
      dragAnnouncer.dispose()
      parentAnnouncer.dispose()
    },
  }
}

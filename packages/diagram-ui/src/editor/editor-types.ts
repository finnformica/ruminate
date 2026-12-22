// Ported from diagram-ui's docs-site bundle (module 47814). See README.md.
// The types the Editor and its handler installers share: the public props (as
// the Editor page prints them), the editor context, and the handler sets
// installed on the engine's slots (`FeatureHandle` in engine/types.ts).
import type { EdgePathHandlesView } from "../components/edge-path-handle"
import type { MutableRefObject, ReactNode } from "react"
import type { Engine } from "../engine/types"
import type {
  Anchor,
  CollisionDetection,
  ConnectModifier,
  ConnectRequest,
  DeleteRequest,
  DragModifier,
  EdgeEnd,
  EdgeId,
  EdgeMoveRequest,
  EdgePathRequest,
  ItemId,
  NodeChange,
  NodeId,
  NodeResizeChange,
  NodeResizeEndDetails,
  NodesDragEndDetails,
  NodesDragStartEvent,
  PathConfig,
  Point,
  PortId,
  ReconnectRequest,
  ResizeModifier,
  ResolvedAnchor,
} from "../types"
import type { editorMessagesOf } from "./editor-messages"

// ---- The engine's parts, as the installers destructure them

export type Store = Engine["store"]

// ---- Props (Editor page, API reference)

/** What `canConnect` judges: an end, with the other end filled in, and where the gesture is. */
interface CanConnectRequest {
  from: NodeId | PortId | Point
  to: NodeId | PortId | Point
  fromAnchor?: Anchor
  toAnchor?: Anchor
  /** Which end the gesture moves: `'to'` for a new connection, either end when reconnecting. */
  end: "from" | "to"
  /** That end: the node, port or point being judged (the same value as `from` or `to`). */
  target: NodeId | PortId | Point
  /** Where that end would attach (the same value as `fromAnchor` or `toAnchor`). */
  anchor?: Anchor
  /** Where the pointer is, in diagram coordinates; absent when connecting from the keyboard. */
  pointer?: Point
  /** With a point `target`: the node it lies on, when every end on that node was refused. */
  over?: NodeId
  /** What drives the gesture. */
  reason: "pointer" | "keyboard"
  /** The edge whose end is being moved, when reconnecting. */
  edgeId?: EdgeId
}

/**
 * Turns on editing for every part inside it; render it inside `Diagram.Root`, around the viewport.
 * Nodes opt in to moving with `draggable`.
 */
export interface EditorProps {
  children: ReactNode
  /** Turns editing off without removing the editor; a drag in progress is canceled. */
  disabled?: boolean
  /** Once when a drag or keyboard move starts; `preventDefault()` cancels it. */
  onNodesDragStart?: (event: NodesDragStartEvent) => void
  /** Once when a drag or keyboard move ends, always; `changes` is empty when it was canceled. */
  onNodesDragEnd?: (changes: NodeChange[], details: NodesDragEndDetails) => void | Promise<void>
  /** Which node or edge a drag is over. @default pointerWithin */
  collisionDetection?: CollisionDetection
  /** Whether the dragged nodes may be dropped on `target`, a node or an edge, as `kind` says. */
  canDrop?: (args: { dragged: NodeId[]; target: ItemId; kind: "node" | "edge" }) => boolean
  /** Adjust a drag's positions on every frame, in order. */
  dragModifiers?: DragModifier[]
  /** Whether a drag copies the nodes instead of moving them, asked with each event of the drag. */
  copyOnDrag?: (event: PointerEvent | KeyboardEvent) => boolean
  /** Turns connecting on. */
  onConnect?: (request: ConnectRequest) => void | Promise<void>
  /** Turns on moving edge ends. */
  onReconnect?: (request: ReconnectRequest) => void | Promise<void>
  /** Turns on editing edge paths. */
  onEdgePathChange?: (request: EdgePathRequest) => void | Promise<void>
  /** Turns on moving `draggable` edges by their line. */
  onEdgeMove?: (request: EdgeMoveRequest) => void | Promise<void>
  /** Whether an edge may run from `from` to `to`. */
  canConnect?: (request: CanConnectRequest) => boolean
  /** Move where a connection's ends attach, before `canConnect` judges them, in order. */
  connectModifiers?: ConnectModifier[]
  /** Turns on resizing `resizable` nodes. */
  onNodeResizeEnd?: (
    changes: NodeResizeChange[],
    details: NodeResizeEndDetails,
  ) => void | Promise<void>
  /** Adjust a resize's box on every pointer move and arrow key, in order. */
  resizeModifiers?: ResizeModifier[]
  /** Whether a resize keeps the node's centre where it was. @default (event) => event.altKey */
  resizeFromCenter?: boolean | ((event: PointerEvent | KeyboardEvent) => boolean)
  /** Turns on deleting with `Delete` or `Backspace`. */
  onDelete?: (request: DeleteRequest) => void | Promise<void>
}

/** The latest props and grid size, read by the handlers through a ref so they never go stale. */
export interface EditorFrame {
  props: EditorProps
  gridSize: number
}
export type EditorFrameRef = MutableRefObject<EditorFrame>
export type EditorPropsRef = MutableRefObject<{ props: EditorProps }>

// ---- The editor context

/** Which of a node's sizes its props leave out (measured from its content). */
export interface AutoSize {
  width?: boolean
  height?: boolean
}

/** A guide line a modifier drew this frame, from one point to another. */
type GuideLine = [Point, Point]

/** What `useDragListener` gets on every frame of a drag. */
type DragListener = (
  changes: NodeChange[],
  details: { reason: "pointer" | "keyboard"; originalEvent: PointerEvent | KeyboardEvent },
) => void

/** The connection the preview draws: its fixed end and its moving end (an end ref, or the pointer). */
interface ConnectionPreviewState {
  fixed: ConnectEndRef
  moving: ConnectEndRef | Point
  side: EdgeSide
  edge: EdgeId | null
  pending: boolean
}
type ConnectionPreviewListener = (state: ConnectionPreviewState | null) => void

/** The registries the editor's parts join, created once per Editor. */
export interface EditorRegistry {
  draggable: Set<NodeId>
  draggableEdges: Set<EdgeId>
  /** Notifies `resizableChanges` on every add and delete. */
  resizable: Set<NodeId>
  resizableChanges: Set<() => void>
  autoSize: Map<NodeId, AutoSize>
  selectionBounds: Set<Element>
  /** How many drag handles each node has. */
  handles: Map<NodeId, number>
  listeners: Set<DragListener>
  guides: Set<(lines: GuideLine[]) => void>
  previews: Set<ConnectionPreviewListener>
  previewPath: { current: PathConfig | null }
  startConnect: { current: ((id: ItemId) => void) | null }
  remove: { current: ((ids: readonly ItemId[]) => void) | null }
  props: { current: EditorProps }
  gridSize: { current: number }
  /** The mounted EdgePathHandles views by edge id. */
  pathHandles: Map<EdgeId, EdgePathHandlesView>
  pathUsers: { count: number; cancel: (() => void) | null }
  messages: typeof editorMessagesOf
}

/** What `EditorContext` provides: the registries plus which features are enabled. */
export interface EditorContextValue extends EditorRegistry {
  enabled: boolean
  connect: boolean
  reconnect: boolean
  editPath: boolean
  resize: boolean
  delete: boolean
  moveEdge: boolean
  freeEnd: boolean
}

// ---- Connecting

export type EdgeSide = "from" | "to"

/** Both ends of an edge: a node or port id, or a free point. */
export interface EndPair {
  from: EdgeEnd
  to: EdgeEnd
}

/** An end as the connect handlers pass it around: what it is on, where it attaches, and for a point the node it lies on. */
export interface ConnectEndRef {
  id: EdgeEnd
  anchor?: ResolvedAnchor
  over?: NodeId
}

/** The target under the pointer or the keys: an end ref with whether `canConnect` took it. */
export interface ConnectOverState {
  id: EdgeEnd
  anchor?: ResolvedAnchor
  accepted: boolean
  fixed?: ConnectEndRef
  over?: NodeId
  proposed?: ConnectEndRef
}

interface ConnectAcceptance {
  end: ConnectEndRef
  fixed: ConnectEndRef
}
/** Judges an end: the end as the modifiers left it and the fixed end it pairs with, or null. */
export type ConnectAccept = (end: ConnectEndRef) => ConnectAcceptance | null

/** What drives a connection right now, for `canConnect` and the modifiers. */
export interface ConnectCheck {
  reason: "pointer" | "keyboard"
  pointer?: Point
  edgeId?: EdgeId
  event?: Event
}

/** Where a new connection started: the pressed end, and the same end without its anchor when one was found on the border. */
export interface ConnectStart {
  end: ConnectEndRef
  loose: ConnectEndRef | null
}

// ---- Pointer claims and the handler sets installed on the engine

/** What a handler returns when a press is its: the engine feeds it the moves and the release. */
export interface PointerClaim {
  ownsClick?: boolean
  /** `replay` re-applies the last pointer event after the viewport moved. */
  move(event: PointerEvent, replay?: boolean): boolean
  end(commit: boolean, event?: PointerEvent): void
}

export interface NodeDragHandler {
  cancelKeyboardMove?(event?: PointerEvent): void
  claim(event: PointerEvent, container: HTMLElement): PointerClaim | null
  key(event: KeyboardEvent, container: HTMLElement): boolean
  tab(event: KeyboardEvent, container: HTMLElement): boolean
  nudge(event: KeyboardEvent, container: HTMLElement): boolean
  blur(target: EventTarget | null): void
}

export interface NodeResizeHandler {
  claim(event: PointerEvent, container: HTMLElement): PointerClaim | null
  key(event: KeyboardEvent, container: HTMLElement): boolean
  blur(target: EventTarget | null): void
}

export interface ConnectHandler {
  claim(event: PointerEvent, container: HTMLElement): PointerClaim | null
  key(event: KeyboardEvent, container: HTMLElement): boolean
  blur(target: EventTarget | null, relatedTarget: EventTarget | null): void
}

export interface ContentMoveHandler {
  claim(event: PointerEvent, container: HTMLElement): PointerClaim | null
  key(event: KeyboardEvent, container: HTMLElement): boolean
  blur(target: EventTarget | null): void
}

export interface EdgeMoveHandler {
  cancelKeyboardMove(): void
  claim(event: PointerEvent, container: HTMLElement): PointerClaim | null
  key(event: KeyboardEvent, container: HTMLElement): boolean
  nudge(event: KeyboardEvent, container: HTMLElement): boolean
  blur(target: EventTarget | null): void
}

/** What an installer returns: the handler set and how to tear it down. */
export interface HandlerInstall<H> {
  handle: H
  cancel(): void
}

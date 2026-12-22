// The public types of diagram-ui, as its docs' Types page prints them
// (https://diagram-ui.claudioscotto.it/docs/types, read 2026-12-22). The
// bundle carries no types; these are transcribed from the docs, so a type here
// is the designed contract and the code is the truth. TODO(port): where the
// two disagree, prefer the code and say so in README.md.
import type { ReactNode } from "react"

// ---- Ids and geometry

export type NodeId = string
export type EdgeId = string
/** A port's id: unique across nodes, edges and ports. */
export type PortId = string
/** Node, edge and port ids share one id space. */
export type ItemId = NodeId | EdgeId | PortId

export type Point = { x: number; y: number }
export type Rect = { x: number; y: number; width: number; height: number }
export type Insets = { top: number; right: number; bottom: number; left: number }

/** A fraction of the node's size on one axis, or a keyword: start = 0, center = 0.5, end = 1. */
export type AnchorValue = number | "start" | "center" | "end"

/** A point on a node: `position + (x, y) × size + (offsetX, offsetY)`. */
export type Anchor = {
  x: AnchorValue
  y: AnchorValue
  offsetX?: number
  offsetY?: number
}

/** An anchor with its keywords resolved to numbers. */
export type ResolvedAnchor = { x: number; y: number; offsetX?: number; offsetY?: number }

/** Pan and zoom: a diagram point p appears at screen point p × zoom + (x, y). */
export type Viewport = { x: number; y: number; zoom: number }

/** Named zoom levels for `data-zoom-level`: each name maps to the lowest zoom it applies from. */
export type ZoomLevels = Record<string, number>

// ---- Reasons and events

export type FocusChangeReason = "pointer" | "keyboard" | "api" | "unmount"
export type SelectionChangeReason = "pointer" | "keyboard" | "box" | "api" | "unmount"

export interface SelectionChangeDetails {
  reason: SelectionChangeReason
  added: ItemId[]
  removed: ItemId[]
}

export type ViewportChangeReason =
  "wheel" | "drag" | "pinch" | "keyboard" | "focus" | "minimap" | "api"

/** Why the selection toolbar proposes to open or close. */
export type ToolbarOpenReason = "selection" | "cleared" | "interaction" | "escape"

export type SelectionBoxStartEvent = CustomEvent<{ originalEvent: PointerEvent }>

/** What `Diagram.DrawLayer`'s `onDrawStart` gets; `preventDefault()` leaves the press to the viewport. */
export type DrawStartEvent = CustomEvent<{ from: Point; originalEvent: PointerEvent }>

/** A draw in progress, as `Diagram.DrawLayer` reports it, in diagram coordinates. */
export interface DrawDetails {
  /** Where the press started. */
  from: Point
  /** Where the pointer is: at the end, where it was released. */
  to: Point
  /** Every pointer position since the press, `from` first, coalesced events included. A new array each call. */
  points: Point[]
  /** The box drawn: from `from` to `to`, or centred on `from` while `fromCenter` holds, or what `onDrawMove` last returned. */
  box: Rect
  /** Whether the layer's `fromCenter` holds this frame. */
  fromCenter: boolean
  /** Whether the pointer has moved more than 3 screen pixels from where it was pressed. */
  moved: boolean
  /** The `pointermove` or `pointerup`, or the `keydown`/`keyup` of a modifier key pressed mid-draw. */
  originalEvent: PointerEvent | KeyboardEvent
}

export type NodesDragStartEvent = CustomEvent<{
  ids: NodeId[]
  reason: "pointer" | "keyboard"
  originalEvent: PointerEvent | KeyboardEvent
}>

/** A node's new position, in its parent's coordinates, and its new size when a drag changed it. */
export type NodeChange = { id: NodeId; x: number; y: number; width?: number; height?: number }

export interface NodesDragEndDetails {
  ids: NodeId[]
  reason: "pointer" | "keyboard"
  canceled: boolean
  dropTarget: DropTarget | null
  edges: EdgeMoveRequest[]
  originalEvent: PointerEvent | KeyboardEvent
  copy: boolean
}

/** Where a drag was dropped: on a node, or on an edge. */
export type DropTarget =
  | { id: NodeId; kind: "node"; relativeChanges: NodeChange[] }
  | { id: EdgeId; kind: "edge"; at: number; point: Point }

export type CollisionDetection = (input: {
  pointer: Point
  dragged: Rect
  zoom: number
  candidates: readonly { id: NodeId; bounds: Rect; shape: ShapeSpec }[]
  edges: readonly { id: EdgeId; point: Point; at: number; distance: number }[]
}) => ItemId[]

/** Where a `Diagram.EdgeContent` sits: along its path (0–1) and on which side. */
export type EdgeContentPosition = { at: number; side: EdgeContentSide }
export type EdgeContentSide = "left" | "on" | "right"

/** An end of an edge: a node or port id, or a free point on the board. */
export type EdgeEnd = ItemId | Point

/**
 * What `onEdgeMove` gets when a draggable edge's free ends move with the nodes.
 * TODO(port): the docs print no declaration for this type; the shape is read from the code.
 */
export interface EdgeMoveRequest {
  edgeId: EdgeId
  from: EdgeEnd
  to: EdgeEnd
  fromAnchor?: Anchor
  toAnchor?: Anchor
  [key: string]: unknown
}

// ---- Structure

export interface DiagramStructureNode {
  id: NodeId
  x: number
  y: number
  width?: number
  height?: number
  parentId?: NodeId
  shape: Exclude<ShapeSpec, CustomShapeSpec> | Omit<CustomShapeSpec, "shape">
  label: string
  ports?: { id: PortId; label: string; anchor: Anchor & { x: number; y: number } }[]
}

export interface DiagramStructureEdge {
  id: EdgeId
  from: NodeId | Point
  to: NodeId | Point
  fromPort?: PortId
  toPort?: PortId
  fromAnchor?: Anchor & { x: number; y: number }
  toAnchor?: Anchor & { x: number; y: number }
  fromGap?: number
  toGap?: number
  path:
    Exclude<PathConfig, { type: "custom" }> | Omit<Extract<PathConfig, { type: "custom" }>, "route">
  label?: string
}

/** The structure snapshot: structure and geometry only, never domain data. */
export interface DiagramStructure {
  nodes: Record<NodeId, DiagramStructureNode>
  edges: Record<EdgeId, DiagramStructureEdge>
}

export interface NodeSummary {
  selected: boolean
  nested: number
  outgoing: number
  incoming: number
  connectedTo: string[]
}

export interface PortSummary {
  node: string
  outgoing: number
  incoming: number
  connectedTo: string[]
}

export interface MinimapNodeInfo {
  id: NodeId
  bounds: Rect
  shape: ShapeSpec
  selected: boolean
  focused: boolean
}

// ---- Drawing

/**
 * An outline of the app's own, for `defineShape()` (the Shapes page prints it). Every point taken
 * or returned uses the same coordinates as `bounds` (absolute diagram coordinates). Any line from
 * the middle of `bounds` must cross the outline once, as it does in a star.
 */
export interface CustomShape {
  /**
   * Where a ray from `from` towards `toward`, and on past it, crosses the outline: from outside,
   * its first crossing; from inside, its last. Null when it doesn't.
   */
  intersect(bounds: Rect, from: Point, toward: Point): Point | null
  /** Outward unit normal at a point on the outline: the direction an edge leaves in there. */
  normal(bounds: Rect, point: Point): Point
  /** Point on the outline at parameter t (0–1) of the way round, which draws it in the minimap. */
  pointAt(bounds: Rect, t: number): Point
}

export type CustomShapeSpec = { kind: "custom"; shape: CustomShape }

/** Returned by diagram-ui/shapes. */
export type ShapeSpec =
  | { kind: "rect" }
  | { kind: "roundedRect"; radius: number }
  | { kind: "ellipse" }
  | { kind: "diamond" }
  | { kind: "triangle" }
  | { kind: "star" }
  | { kind: "cylinder" }
  | { kind: "pill" }
  | { kind: "heart" }
  | CustomShapeSpec

/** Returned by diagram-ui/markers. */
export type MarkerSpec = {
  kind: "arrow" | "arrowOpen" | "circle" | "diamond" | "custom"
  size: number
  /** Length the path is shortened by, so the tip lands on the border. */
  length: number
  render?: () => ReactNode
}

/** Background gap: a number, or adaptive(). */
export type GapSpec =
  number | { kind: "adaptive"; base: number; multiples: number[]; minScreenGap: number }

export type GridStep = {
  gap: number
  fadeIn: [from: number, to: number]
  size?: number
  className?: string
}

export type PathType = "straight" | "bezier" | "smoothStep"

export interface SpreadOptions {
  spread?: number
}

export interface HopOptions {
  hop?: boolean | { style?: "arc" | "gap"; size?: number }
}

export type PathParams = Readonly<Record<string, number | string | boolean>>

export type PathConfig =
  | ({ type: "straight" } & SpreadOptions & HopOptions)
  | ({ type: "bezier"; curvature?: number } & SpreadOptions)
  | ({
      type: "smoothStep"
      radius?: number
      offset?: number
      points?: readonly Point[]
    } & SpreadOptions &
      HopOptions)
  | ({ type: "polyline"; points: readonly Point[]; radius?: number } & HopOptions)
  | ({
      type: "custom"
      route: PathRoute
      points?: readonly Point[]
      params?: PathParams
    } & HopOptions)

/** A custom route: absolute segments, usually from `context.from.point` to `context.to.point`. */
export type PathRoute = (context: PathContext) => Segment[]

export interface PathContext {
  from: ResolvedEnd
  to: ResolvedEnd
  fromNode: NodeGeometry | null
  toNode: NodeGeometry | null
  points: readonly Point[]
  params?: PathParams
}

/** Absolute geometry of a node, as custom routes and shapes see it. */
export interface NodeGeometry {
  id: NodeId
  bounds: Rect
  shape: ShapeSpec
}

/** Where an edge meets a node. */
export interface ResolvedEnd {
  point: Point
  /** Outward direction at the point. */
  normal: Point
}

export type Segment =
  | { type: "M"; x: number; y: number }
  | { type: "L"; x: number; y: number }
  | { type: "Q"; x1: number; y1: number; x: number; y: number }
  | { type: "C"; x1: number; y1: number; x2: number; y2: number; x: number; y: number }
  | {
      type: "A"
      rx: number
      ry: number
      rotation: number
      largeArc: boolean
      sweep: boolean
      x: number
      y: number
    }

export interface PathBuilder {
  moveTo(point: Point): PathBuilder
  lineTo(point: Point): PathBuilder
  quadTo(control: Point, point: Point): PathBuilder
  curveTo(control1: Point, control2: Point, point: Point): PathBuilder
  arcTo(
    point: Point,
    options: { rx: number; ry?: number; rotation?: number; largeArc?: boolean; sweep?: boolean },
  ): PathBuilder
  lineThrough(points: readonly Point[], options?: { radius?: number }): PathBuilder
  build(): Segment[]
}

// ---- Editing edge paths (the Editing edge paths page prints these)

/**
 * What `Diagram.EdgePathHandles` renders from: the edge's path, and its route as it last settled.
 * Its segments are the lines between corners on `smoothStep` and `polyline`, between the ends of the
 * segments a custom route returned (whole, not cut at the outlines), and end to end on `straight`
 * and `bezier`.
 */
export interface EdgeRoute {
  /** The edge's path as you gave it. */
  path: PathConfig
  segments: RouteSegment[]
}

/**
 * A straight line of an edge's route between two of its points (corners before rounding), as
 * `Diagram.EdgePathHandles` gives it.
 */
export interface RouteSegment {
  /** Stays the same while the route keeps its shape: use it as the React `key`. */
  key: string
  start: Point
  end: Point
  /** The direction it moves in across itself: `'x'` for a vertical line, `'y'` for a horizontal one; absent on a diagonal. */
  axis?: "x" | "y"
  length: number
  /** On a `smoothStep`'s first and last segments, straight out of a node. */
  stub?: "start" | "end"
}

/**
 * A handle's drag or arrow-key move, as `onMove` gets it: each one starts again from the press,
 * so nothing drifts.
 */
export interface PathHandleMove {
  edgeId: EdgeId
  /** The edge's path when the handle was pressed. */
  path: PathConfig
  /**
   * The route's points when the handle was pressed, ends included: corners before rounding, or, for
   * a custom path, the ends its `route` was given and those of the segments it returned.
   */
  points: readonly Point[]
  /** Where the handle was when pressed. */
  start: Point
  /** Where the handle should be now: `start` plus `delta`. */
  at: Point
  /** How far the pointer, or the arrow keys, moved it since the press, in diagram units. */
  delta: Point
  reason: "pointer" | "keyboard"
  modifiers: { shiftKey: boolean; altKey: boolean; metaKey: boolean; ctrlKey: boolean }
  /** The lengths of the edge's end markers, which `moveSegment` keeps a stub clear of. */
  markers: { start: number; end: number }
}

/** A handle's removal (double-click or `Delete`), as `onRemove` gets it. */
export interface PathHandleRemove {
  edgeId: EdgeId
  /** The edge's path now. */
  path: PathConfig
  /** The route's points now, ends included. */
  points: readonly Point[]
  /** Where the handle is. */
  at: Point
  reason: "pointer" | "keyboard"
}

/**
 * Where a `Diagram.EdgePathHandle` sits. A point (in diagram coordinates, usually on the route as
 * it settled) keeps its place along the route as the route moves: a segment's middle stays its
 * middle. A function gets the path being drawn and its points (ends included) on every change,
 * outside React: keep it pure and cheap; null hides the handle.
 */
export type PathHandlePosition =
  Point | ((route: { path: PathConfig; points: readonly Point[] }) => Point | null)

/**
 * What `onEdgePathChange` asks for: the path a handle's `onMove` or `onRemove` returned.
 * Dropping a handle where it was fires nothing.
 */
export interface EdgePathRequest {
  edgeId: EdgeId
  /**
   * The new path: with the ready-made handles, the edge's path as you gave it with new `points`
   * (on `smoothStep`, the corners of the route as it was edited, so the rest of it stays put).
   */
  path: PathConfig
  /** Where the route starts and ends, in diagram coordinates, for `simplifyWaypoints`. */
  ends: { from: Point; to: Point }
}

export type TransitionEase = "linear" | "easeIn" | "easeOut" | "easeInOut"

export type TransitionFunction = (
  from: number,
  to: number,
  onUpdate: (value: number) => void,
) => { stop(): void }

/** How a change animates: a description from diagram-ui/transitions, or your own function. */
export type Transition =
  | { kind: "spring"; stiffness?: number; damping?: number; mass?: number }
  | { kind: "tween"; duration: number; ease?: TransitionEase }
  | { kind: "css"; duration?: string; easing?: string }
  | TransitionFunction

// ---- Modifiers

export type Padding = number | { top?: number; right?: number; bottom?: number; left?: number }

/** Read-only access to the diagram's nodes, for modifiers (`DiagramQuery` in the docs, Drag modifiers page). */
export interface DragQuery {
  /** The nodes whose bounds overlap `rect`, in diagram coordinates. */
  nodesIn(rect: Rect): NodeId[]
  bounds(id: NodeId): Rect | undefined
  insets(id: NodeId): Insets
  parent(id: NodeId): NodeId | undefined
  children(id: NodeId | undefined): NodeId[]
  shape(id: NodeId): ShapeSpec
  [key: string]: unknown
}

/** What a `DragModifier` knows about the drag (Drag modifiers page). */
export interface DragContext {
  ids: NodeId[]
  reason: "pointer" | "keyboard"
  originalEvent: PointerEvent | KeyboardEvent
  /** Where the moving nodes started, as `changes` are given. */
  start: NodeChange[]
  /** Where the pointer or the keys put the moving nodes this frame, before any modifier ran. */
  proposed: NodeChange[]
  pointer?: Point
  zoom: number
  gridSize: number
  /** The part of the diagram on screen, in diagram coordinates. */
  visible: Rect
  query: DragQuery
  /** Draws a line from `from` to `to`, in diagram coordinates, for this frame only. */
  guide(from: Point, to: Point): void
  [key: string]: unknown
}

export type DragModifier = (changes: NodeChange[], context: DragContext) => NodeChange[]

export type ResizeHandlePosition =
  "top" | "right" | "bottom" | "left" | "top-left" | "top-right" | "bottom-right" | "bottom-left"

/** What a resize changes, in each node's parent's coordinates like its props (Resizing page). */
export type NodeResizeChange = { id: NodeId; x: number; y: number; width?: number; height?: number }

/** What a `ResizeModifier` knows about the resize (Resizing page). */
export interface ResizeContext {
  reason: "pointer" | "keyboard"
  originalEvent: PointerEvent | KeyboardEvent
  /** The handle being dragged; the keyboard resizes from `'bottom-right'`. */
  handle: ResizeHandlePosition
  /** The resized node, or the selection's top-level nodes. */
  ids: NodeId[]
  /** The box when the resize started, as `box` is given. */
  start: Rect
  /** Where the pointer or the keys put the box this frame, before any modifier ran. */
  proposed: Rect
  /** Whether the resize keeps its centre this frame (`resizeFromCenter` on `Diagram.Editor`). */
  fromCenter: boolean
  pointer?: Point
  zoom: number
  gridSize: number
  visible: Rect
  query: DragQuery
  guide(from: Point, to: Point): void
  [key: string]: unknown
}

export type ResizeModifier = (
  box: Rect,
  context: ResizeContext,
) => Rect | { box: Rect; changes: NodeResizeChange[] }

export type ConnectEnd =
  | { kind: "node"; target: NodeId; anchor?: { x: number; y: number } }
  | { kind: "port"; target: PortId }
  | { kind: "point"; target: Point }

export interface ConnectContext {
  end: "from" | "to"
  other?: ConnectEnd
  pointer?: Point
  reason: "pointer" | "keyboard"
  edgeId?: EdgeId
  originalEvent: Event
  zoom: number
  gridSize: number
  query: DragQuery
  [key: string]: unknown
}

export type ConnectModifier = (end: ConnectEnd, context: ConnectContext) => ConnectEnd

/**
 * What `onConnect` asks for (Connecting page). Spreads straight into `Diagram.Edge`:
 * `<Diagram.Edge id={…} {...request} />`.
 */
export interface ConnectRequest {
  /** A node's or a port's id. */
  from: NodeId | PortId
  /** A node's or a port's id, or a point on the board when `canConnect` accepted a free end. */
  to: NodeId | PortId | Point
  /** Present when the end was attached at a point on the node's outline. */
  fromAnchor?: Anchor
  toAnchor?: Anchor
}

/**
 * What `onReconnect` asks for (Connecting page): the edge's `end` moves to `target`, with `anchor`
 * when it was attached at a point on the node's outline (absent: aimed at the centre). Dropping an
 * end where it already was fires nothing.
 */
export interface ReconnectRequest {
  edgeId: EdgeId
  end: "from" | "to"
  /** A node's or a port's id, or a point on the board when `canConnect` accepted a free end. */
  target: NodeId | PortId | Point
  anchor?: Anchor
  /**
   * The edge's `points` to store with the new end, as the edge was drawn while the end moved: its
   * own, or none when it routes itself again. Absent for a path without points.
   */
  points?: Point[]
}

/** What `onNodeResizeEnd` gets besides the changes (Resizing page). */
export interface NodeResizeEndDetails {
  /** The resized nodes, also when the resize was canceled: the node, or for a resize of the selection, its top-level nodes. */
  ids: NodeId[]
  reason: "pointer" | "keyboard"
  /** `true` after `Esc`, a blur or press while resizing by keyboard, or `disabled`; `changes` is then empty. */
  canceled: boolean
  /** For a resize of the selection, the box around its top-level nodes when it started and when it ended, in diagram coordinates. */
  selection?: { start: Rect; end: Rect }
}

/** What `Delete` asks the app to remove (Deleting page). */
export interface DeleteRequest {
  /** The nodes, each followed by its descendants, which go with it. */
  nodeIds: NodeId[]
  /** The chosen edges, then every edge of those nodes or their ports, which can't stay without them. */
  edgeIds: EdgeId[]
}

// ---- Messages

export type Direction = "left" | "right" | "up" | "down"

/** The keys the shortcut help lists. */
export type ShortcutId =
  | "navigate"
  | "select"
  | "selectAll"
  | "clearSelection"
  | "toggle"
  | "pan"
  | "zoom"
  | "fit"
  | "help"
  | "move"
  | "nudge"
  | "resize"
  | "connect"
  | "reconnect"
  | "anchor"
  | "freeEnd"
  | "editPath"
  | "delete"
  | "copy"
  | "enter"
  | "exit"
  | "edges"
  | "follow"
  | "toolbar"

export interface ShortcutLine {
  id?: ShortcutId | string
  keys: string[]
  description: string
}

/**
 * Every string the library speaks or shows: announcements, descriptions, the node summary and
 * the shortcut help, as the Accessibility page prints them. Pass any subset to the Root's
 * `messages` to translate them. The defaults are in `engine/messages.ts` (the viewport's) and
 * `editor/editor-messages.ts` (the editor's).
 */
export interface Messages {
  /** The viewport's description when no editing feature is present. @default 'Read-only.' */
  readOnly: string
  /** Added to the viewport's description. @default 'Press question mark for keyboard shortcuts.' */
  helpHint: string
  /** The description of a selected node or edge. @default 'selected' */
  selected: string
  /** An edge's name when it has no `label`. */
  edgeName: (from: string, to: string) => string
  /** How a free end (a point on the board) is named. @default 'a point' */
  pointEnd: string
  /** The focused node's description. */
  nodeSummary: (summary: NodeSummary) => string
  /** How an edge end on a port is named: "Power out on Battery". */
  portEnd: (port: string, node: string) => string
  /** The focused port's description. */
  portSummary: (summary: PortSummary) => string
  itemSelected: (label: string, count: number) => string
  itemDeselected: (label: string, count: number) => string
  /** Several items changed at once. */
  selectionChanged: (count: number) => string
  /** @default 'Selection cleared.' */
  selectionCleared: string
  /** After a keyboard zoom or fit. */
  zoomed: (percent: number) => string
  /** After a keyboard pan. */
  panned: (direction: Direction) => string
  /** An arrow key found nothing that way. */
  noNodeInDirection: (direction: Direction) => string
  /** `]` or `[` found no connection. */
  noConnection: (kind: "outgoing" | "incoming") => string
  /** Announced once, the first time a `Diagram.SelectionToolbar` opens. */
  selectionToolbarHint: string
  /** The shortcut help dialog's title. @default 'Keyboard shortcuts' */
  helpTitle: string
  /** @default 'Close' */
  helpClose: string
  /** Keyboard move mode started. */
  moveStarted: (label: string, count: number) => string
  /** Nodes were dropped, by pointer or `Enter`. */
  moved: (label: string, count: number) => string
  /** After "moved", when the drop also grew the dragged nodes' parents. */
  grew: (label: string, count: number) => string
  /** @default 'Move canceled.' */
  moveCanceled: string
  /** `M` on a node that isn't `draggable`. */
  notMovable: (label: string) => string
  /** Move mode reached a drop target, which `canDrop` accepts or not. */
  dropOver: (target: string, accepted: boolean) => string
  /** Move mode reached an edge as a drop target. */
  dropOverEdge: (edge: string, accepted: boolean) => string
  /** Move mode left a drop target for none. */
  dropLeft: (target: string) => string
  /** A nudge put the moved nodes into a new parent. */
  dropEntered: (target: string) => string
  /** `C` started connecting; `freeEnd` when `F` can place a free end. */
  connectStarted: (label: string, freeEnd: boolean) => string
  /** `C` on an edge started moving the end at `label`. */
  reconnectStarted: (label: string, edge: string, freeEnd: boolean) => string
  /** `F` while connecting started placing a free end at a point, rounded. */
  freeEndStarted: (x: number, y: number) => string
  /** An arrow key moved the free end being placed. */
  freeEndMoved: (x: number, y: number) => string
  /** Connecting reached a target, which `canConnect` accepts or not. */
  connectOver: (target: string, accepted: boolean) => string
  /** `A` chose where the end attaches; `null` is no attachment point (aimed at the centre). */
  anchorAt: (anchor: { x: number; y: number } | null, target: string) => string
  /** `A` on a node where `canConnect` accepts no attachment point. */
  noAnchors: (target: string) => string
  /** The app added the edge `onConnect` asked for. */
  connected: (from: string, to: string) => string
  /** The app moved the end `onReconnect` asked for. */
  reconnected: (from: string, to: string) => string
  /** @default 'Connecting canceled.' */
  connectCanceled: string
  /** `C` found nothing `canConnect` accepts. @default 'Nothing to connect to.' */
  noConnectTargets: string
  /** `P` started editing an edge's path. */
  pathEditStarted: (edge: string) => string
  /** Path editing reached a handle: the `index`th (from 1) of the `count` handles of its kind. */
  pathHandle: (
    kind: "segment" | "point" | "insert" | "handle",
    index: number,
    count: number,
  ) => string
  /** The app applied the path `onEdgePathChange` asked for. */
  pathChanged: (edge: string) => string
  /** @default 'Path editing canceled.' */
  pathEditCanceled: string
  /** `R` started resizing a node; sizes are rounded. */
  resizeStarted: (label: string, width: number, height: number) => string
  /** An arrow key changed the size while resizing. */
  resizing: (width: number, height: number) => string
  /** A resize ended, by pointer or `Enter`. */
  resized: (label: string, width: number, height: number) => string
  /** @default 'Resize canceled.' */
  resizeCanceled: string
  /** `R` on a node that isn't `resizable`. */
  notResizable: (label: string) => string
  /** Names a selection being resized, in the resize messages. */
  selectionLabel: (count: number) => string
  /** The app removed what `Delete` asked for: `count` items named by the first, and `connections` edges that went with them. */
  deleted: (label: string, count: number, connections: number) => string
  /** `M` on an edge started moving its content. */
  contentMoveStarted: (content: string, edge: string) => string
  /** Where moved content is, rounded to a percent along its path. */
  contentPosition: (percent: number, side: EdgeContentSide) => string
  /** Content was moved, by pointer or `Enter`. */
  contentMoved: (content: string, percent: number, side: EdgeContentSide) => string
  /** The name of an edge's content with no `aria-label` and no text. @default 'Label' */
  edgeContent: string
  /** An edge was moved by its line. */
  edgeMoved: (edge: string) => string
  /** `M` on an edge that isn't `draggable`. */
  edgeNotMovable: (edge: string) => string
  /**
   * One line of the shortcut help per key; the dialog lists only the keys that apply.
   * TODO(port): the docs print `Record<ShortcutId, string>`, but the code's keys (`tabOrder`,
   * `attach`, `moveContent`, `moveEdge`, `navigateSelect`, `selectionToolbar`) are not all in
   * `ShortcutId`, and the Root's defaults describe only the keys that work without an Editor,
   * so the record is keyed by string and a key may be missing.
   */
  shortcuts: Partial<Record<string, string>>
}

// ---- The imperative API (the Root page prints `DiagramApi`; the Edges page prints `EdgePoint`)

/** A point on an edge's path, from `useDiagram().nearestOnEdge` (§2.4). @since 0.6 */
export interface EdgePoint {
  /** Fraction of the path's length, 0–1, as `Diagram.EdgeContent`'s `at` measures it. */
  at: number
  /** The point on the path, in diagram coordinates. */
  point: Point
  /** How far it is from the given point, in diagram units. */
  distance: number
}

/** What `useDiagram()` returns: select and focus items, move the view, convert coordinates, read the structure, announce. */
export interface DiagramApi {
  /** Sets the selection, with `reason: 'api'`; works in every `selectionMode`. Port ids are left out. */
  select(ids: ItemId[]): void
  /** Focuses a node, edge or port, mounting it if culled; an id not rendered yet is focused once it renders (within a second). `reveal` pans it into view (default true). */
  focus(id: ItemId, options?: { reveal?: boolean }): void
  getViewport(): Viewport
  /** The visible area in diagram coordinates: the whole viewport, `insets` included. */
  getVisibleBounds(): Rect
  /** Fits the given items (default: everything) with `padding` px around them (default 40), never zooming in past 1, and announces the zoom. */
  fitView(options?: { ids?: ItemId[]; padding?: number; transition?: Transition }): void
  /** Zooms in by the keyboard's step (×1.2) around the centre of the view, and announces the zoom; nothing at `maxZoom`. */
  zoomIn(options?: { transition?: Transition }): void
  /** Zooms out by the same step; nothing at `minZoom`. */
  zoomOut(options?: { transition?: Transition }): void
  /** `around`: a diagram point that stays in place (default: the centre of the view, less the `insets`). */
  zoomTo(zoom: number, options?: { around?: Point; transition?: Transition }): void
  /** Centres the view on a diagram point, keeping the zoom. */
  panTo(point: Point, options?: { transition?: Transition }): void
  /** Centres the view on a node, edge or port, keeping the zoom; on where it is going while it moves. */
  centerOn(id: ItemId, options?: { transition?: Transition }): void
  /** Pans the least it takes to bring an item fully into view (24px margin); nothing when it already is. */
  reveal(id: ItemId, options?: { transition?: Transition }): void
  /** A point in client pixels as diagram coordinates; with `relativeTo`, in that node's children's coordinates. */
  screenToDiagram(point: Point, options?: { relativeTo?: NodeId }): Point
  /** The inverse of `screenToDiagram`, `relativeTo` included. */
  diagramToScreen(point: Point, options?: { relativeTo?: NodeId }): Point
  /** An item's box in diagram coordinates, from the library's geometry; null for an unknown id or an unmeasured node. */
  getBounds(id: ItemId): Rect | null
  /** The point on an edge's path nearest a diagram point; null for an unknown edge, or one not drawn yet. */
  nearestOnEdge(id: EdgeId, point: Point): EdgePoint | null
  snapshot(): DiagramStructure
  /** Speaks `message` through the diagram's live region, queued with the library's announcements. */
  announce(message: string): void
}

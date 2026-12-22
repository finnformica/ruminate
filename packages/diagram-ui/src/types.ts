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
  | "wheel"
  | "drag"
  | "pinch"
  | "keyboard"
  | "focus"
  | "minimap"
  | "api"

/** Why the selection toolbar proposes to open or close. */
export type ToolbarOpenReason = "selection" | "cleared" | "interaction" | "escape"

export type SelectionBoxStartEvent = CustomEvent<{ originalEvent: PointerEvent }>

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
    | Exclude<PathConfig, { type: "custom" }>
    | Omit<Extract<PathConfig, { type: "custom" }>, "route">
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

/** A shape of your own: an outline the library intersects. TODO(port): the docs do not print this type; read from `defineShape` in the Shapes page. */
export interface CustomShape {
  /** The outline as closed polylines in unit coordinates (0–1 across the node's box). */
  outline?: readonly (readonly Point[])[]
  /** Where a ray from `center` towards `point` leaves the shape; null when it never does. */
  intersect?: (bounds: Rect, center: Point, point: Point) => Point | null
  /** The outward normal at a border point. */
  normal?: (bounds: Rect, point: Point) => Point
  [key: string]: unknown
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
  | number
  | { kind: "adaptive"; base: number; multiples: number[]; minScreenGap: number }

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

/**
 * The drag modifiers' read-only access to the nodes.
 * TODO(port): the docs describe `query` in prose (Drag modifiers page); the method list is read from the code.
 */
export interface DragQuery {
  bounds(id: NodeId): Rect | undefined
  insets(id: NodeId): Insets
  parent(id: NodeId): NodeId | undefined
  children(id: NodeId | undefined): NodeId[]
  shape(id: NodeId): ShapeSpec
  [key: string]: unknown
}

export interface DragContext {
  ids: NodeId[]
  reason: "pointer" | "keyboard"
  pointer?: Point
  zoom: number
  gridSize: number
  originalEvent: PointerEvent | KeyboardEvent
  query: DragQuery
  [key: string]: unknown
}

export type DragModifier = (changes: NodeChange[], context: DragContext) => NodeChange[]

export interface ResizeContext extends DragContext {
  handle: string
  fromCenter?: boolean
}

export type ResizeModifier = (box: Rect, context: ResizeContext) => Rect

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
 * The messages the library speaks: every string it puts in the DOM or announces.
 * TODO(port): the docs' Accessibility page lists each key; the code's defaults are the truth
 * (`engine/messages.ts` and `editor/editor-messages.ts`).
 */
export type Messages = Record<string, unknown>

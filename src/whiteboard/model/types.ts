// The whiteboard's data: what a board is made of, as the docs site's
// "Sticky notes" example stores it (module 19619 of its bundle). This is
// the JSON a future Ruminate block holds (docs/whiteboard.md).
import type { Point } from "diagram-ui"

export type { Point }

/** A box in board coordinates. */
export type Rect = { x: number; y: number; width: number; height: number }

/** The kinds of item a board holds; the eight shapes are `SHAPE_KINDS`. */
export type ItemKind =
  | "frame"
  | "sticky"
  | "rect"
  | "ellipse"
  | "diamond"
  | "triangle"
  | "star"
  | "cylinder"
  | "pill"
  | "heart"
  | "text"

export type ShapeKind =
  "rect" | "ellipse" | "diamond" | "triangle" | "star" | "cylinder" | "pill" | "heart"

export type Colour = "black" | "white" | "yellow" | "orange" | "pink" | "green" | "blue" | "violet"

export type TextSize = "S" | "M" | "L"
export type TextAlign = "left" | "centre" | "right"

/** How an outline or a connector is drawn: `none` only on a shape's stroke. */
export type LineStyle = "solid" | "dashed" | "dotted"
export type StrokeLine = LineStyle | "none"
export type LineWeight = "thin" | "medium" | "thick"

/** How a text item sizes itself: by its text in both directions, or by its text's height only. */
type TextFit = "both" | "height"

export interface Item {
  id: string
  kind: ItemKind
  /** Position in the coordinates of the frame it sits in (`parent`), or of the board. */
  x: number
  y: number
  width: number
  height: number
  text: string
  colour: Colour
  size: TextSize
  /** The frame or group that holds it. */
  parent?: string
  /** A sticky note's author line. */
  author?: string
  /** A shape's text alignment. @default "centre" */
  align?: TextAlign
  /** A shape's stroke colour when it differs from its fill. */
  stroke?: Colour
  /** A shape's stroke style; `none` hides the stroke. @default "solid" */
  line?: StrokeLine
  /** A shape's stroke width. @default "thin" */
  weight?: LineWeight
  /** A text item's sizing. */
  fit?: TextFit
}

/** A group: no geometry of its own, only a name and a parent. */
export interface Group {
  id: string
  parent?: string
}

/** One end of a connector: an item's id, or a free point on the board. */
export type ConnectorEnd = string | Point

/** Where a connector attaches on its item, as a fraction of its box. */
export type Anchor = { x: number; y: number }

type ConnectorRoute = "curved" | "straight" | "elbow"
export type MarkerKind = "none" | "open" | "arrow" | "circle" | "diamond" | "bar"
export type HopStyle = "none" | "arc" | "gap"
type LabelSide = "left" | "on" | "right"

export interface Connector {
  id: string
  from: ConnectorEnd
  to: ConnectorEnd
  fromAnchor?: Anchor
  toAnchor?: Anchor
  colour: Colour
  line: LineStyle
  weight: LineWeight
  start: MarkerKind
  end: MarkerKind
  route: ConnectorRoute
  /** Hops where the connector crosses another, on elbow and straight routes. */
  hop: HopStyle
  /** A straight route's curvature, as a fraction of its chord. */
  bend?: number
  /** An elbow route's corners, once a handle moved one. */
  points?: Point[]
  label?: string
  /** The label's text size. @default "M" */
  size?: TextSize
  /** Where along the route the label sits, 0 to 1. @default 0.5 */
  labelAt?: number
  /** Which side of the route the label sits. @default "on" */
  labelSide?: LabelSide
}

/** A whole board: the JSON shape the `Whiteboard` component takes and gives back. */
export interface Board {
  items: Item[]
  connectors: Connector[]
  groups: Group[]
}

/** The items and groups of a board: what the tree and the clipboard work on. */
export interface BoardNodes {
  items: Item[]
  groups: Group[]
}

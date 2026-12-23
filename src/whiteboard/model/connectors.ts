// Ported from the docs site's whiteboard example (chunk lazy_0tzny3mnrlzy1.js, module 19619;
// minified b$, b_, b0–b4, bV–bZ, b7, b8, b9, ea, and the maths inside eb and ec). How a
// connector is drawn: its weight, its dashes, its route and the geometry of its handles.
import { isPoint } from "diagram-ui"
import { pathBuilder } from "diagram-ui/paths"
import type { PathConfig, PathContext, RouteSegment, Segment } from "diagram-ui"
import { COLOURS, LABEL_SIZES, labelFontSizeOf } from "./kinds"
import type { BoardTree } from "./tree"
import type { Connector, ConnectorEnd, LineStyle, LineWeight, Point } from "./types"

export interface WeightSpec {
  name: string
  /** The stroke width. */
  width: number
  /** The marker size. */
  marker: number
  /** The hop size where the connector crosses another. */
  hop: number
}

/** The three line weights. */
export const WEIGHTS: Record<LineWeight, WeightSpec> = {
  thin: { name: "Thin", width: 2, marker: 12, hop: 6 },
  medium: { name: "Medium", width: 4, marker: 16, hop: 9 },
  thick: { name: "Thick", width: 6, marker: 20, hop: 12 },
}

export interface LineSpec {
  name: string
  /** The dash and the gap for each weight; none on a solid line. */
  dash?: Record<LineWeight, [number, number]>
}

/** The three line styles. */
export const LINES: Record<LineStyle, LineSpec> = {
  solid: { name: "Solid" },
  dashed: { name: "Dashed", dash: { thin: [6, 5], medium: [9, 7], thick: [12, 9] } },
  dotted: {
    name: "Dotted",
    dash: { thin: [0.1, 5.5], medium: [0.1, 8.5], thick: [0.1, 11.5] },
  },
}

export interface DashStyle {
  strokeWidth: number
  strokeDasharray?: string
  strokeLinecap?: "round"
}

/**
 * The stroke width and dash pattern of a line style at a weight; given the length of a closed
 * outline, the gap is stretched so the dashes meet where the outline closes.
 */
export const dashStyle = (line: LineStyle, weight: LineWeight, perimeter?: number): DashStyle => {
  const [dash, gap] = LINES[line].dash?.[weight] ?? []
  if (dash === undefined || gap === undefined) return { strokeWidth: WEIGHTS[weight].width }
  const count = perimeter ? Math.max(1, Math.round(perimeter / (dash + gap))) : 0
  const fitGap = perimeter ? Math.round((perimeter / count - dash) * 1e3) / 1e3 : gap
  return {
    strokeWidth: WEIGHTS[weight].width,
    strokeDasharray: `${dash} ${fitGap}`,
    strokeLinecap: line === "dotted" ? "round" : undefined,
  }
}

/** A connector's colour and stroke, as the edge's style. */
export const connectorStyle = (
  connector: Pick<Connector, "colour" | "line" | "weight">,
): DashStyle & { color: string } => ({
  color: COLOURS[connector.colour].ink,
  ...dashStyle(connector.line, connector.weight),
})

/** A frame on a route's chord: positions as `ahead` along it and `out` across it, from its middle. */
export interface ChordFrame {
  chord: number
  locate(point: Point): { ahead: number; out: number }
  place(ahead: number, out: number): Point
}

/** The chord frame of a route's points: from its first point to its last. */
export const chordFrame = (points: readonly Point[]): ChordFrame => {
  const start = points[0] ?? { x: 0, y: 0 }
  const end = points[points.length - 1] ?? start
  const chord = Math.hypot(end.x - start.x, end.y - start.y) || 1
  const middle = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 }
  const along = { x: (end.x - start.x) / chord, y: (end.y - start.y) / chord }
  return {
    chord,
    locate(point) {
      const [dx, dy] = [point.x - middle.x, point.y - middle.y]
      return { ahead: dx * along.x + dy * along.y, out: dy * along.x - dx * along.y }
    },
    place: (ahead, out) => ({
      x: middle.x + along.x * ahead - along.y * out,
      y: middle.y + along.y * ahead + along.x * out,
    }),
  }
}

/** The path of an elbow route. */
export const ELBOW_PATH: PathConfig = { type: "smoothStep", radius: 12 }

export interface RouteSpec {
  name: string
  path: PathConfig | "bezier" | "straight"
  /** The `d` of its menu icon. */
  icon: string
}

/** The three routes. */
export const ROUTES: Record<Connector["route"], RouteSpec> = {
  curved: { name: "Curved", path: "bezier", icon: "M3 19C10 19 14 5 21 5" },
  straight: { name: "Straight", path: "straight", icon: "M3 19L21 5" },
  elbow: { name: "Elbow", path: ELBOW_PATH, icon: "M3 19H12V5H21" },
}

/** A straight route bent into an arc by `params.bend`, a fraction of its chord. */
const arcRoute = ({ from, to, params }: PathContext): Segment[] => {
  const bend = typeof params?.bend === "number" ? params.bend : 0
  const chord = Math.hypot(to.point.x - from.point.x, to.point.y - from.point.y)
  const sagitta = bend * chord
  const builder = pathBuilder(from.point)
  return Math.abs(sagitta) < 0.5
    ? builder.lineTo(to.point).build()
    : builder
        .arcTo(to.point, {
          rx: (chord * chord) / 4 / (2 * Math.abs(sagitta)) + Math.abs(sagitta) / 2,
          sweep: sagitta < 0,
          largeArc: Math.abs(sagitta) > chord / 2,
        })
        .build()
}

type HopSpec = { style: "arc" | "gap"; size: number }

/** The custom path of a straight route with a bend, and its hops. */
export const arcPath = (bend: number, hop?: HopSpec): PathConfig => ({
  type: "custom",
  route: arcRoute,
  params: { bend },
  ...(hop ? { hop } : {}),
})

/** The bend of a path: its `bend` param on an arc path, else 0. */
export const bendOf = (path: PathConfig): number =>
  path.type === "custom" && typeof path.params?.bend === "number" ? path.params.bend : 0

/** Whether a connector's route can hop over crossings: elbows, and straight lines with no bend. */
export const canHop = (connector: Pick<Connector, "route" | "bend">): boolean =>
  connector.route === "elbow" || (connector.route === "straight" && !connector.bend)

/** A connector's diagram-ui path: its route, its bend or its points, and its hops. */
export const pathOf = (connector: Connector): PathConfig | "bezier" | "straight" => {
  const hop: HopSpec | undefined =
    connector.hop !== "none" && canHop(connector)
      ? { style: connector.hop, size: WEIGHTS[connector.weight].hop }
      : undefined
  if (connector.route === "straight") return arcPath(connector.bend ?? 0, hop)
  if (connector.route === "elbow") {
    const points = connector.points
    return {
      ...ELBOW_PATH,
      ...(points?.length ? { points } : {}),
      ...(hop ? { hop } : {}),
    }
  }
  return ROUTES[connector.route].path
}

/** A new connector between two ends: black, solid, thin, an arrow at its end, an elbow route. */
export const newConnector = (
  id: string,
  from: ConnectorEnd,
  to: ConnectorEnd,
  extra: Partial<Connector> = {},
): Connector => ({
  id,
  from,
  to,
  colour: "black",
  line: "solid",
  weight: "thin",
  start: "none",
  end: "arrow",
  route: "elbow",
  hop: "none",
  ...extra,
})

/** What a connector is before the look is applied. */
export const CONNECTOR_DEFAULTS: Connector = newConnector("new", "", "")

/** Whether an end is an item in `ids` (a free point never is). */
export const endInSet = (end: ConnectorEnd, ids: Set<string>): boolean =>
  !isPoint(end) && ids.has(end)

/** The frame a connector is drawn in: that of its first end on an item. */
export function frameOfConnector(connector: Connector, tree: BoardTree): string | undefined {
  const frameOf = (end: ConnectorEnd) => (isPoint(end) ? undefined : tree.frameAround(end))
  return frameOf(connector.from) ?? frameOf(connector.to)
}

/** A label on the route: where it sits and how much room it takes, for the handles to keep clear. */
export interface LabelClearance {
  at: number
  clear: number
}

/** The room a connector's label takes on its route, when the label sits on the line. */
export const labelClearance = (connector: Connector): LabelClearance | undefined =>
  connector.label && (connector.labelSide ?? "on") === "on"
    ? {
        at: connector.labelAt ?? 0.5,
        clear:
          14 +
          Math.min(82, 3.6 * connector.label.length) * (labelFontSizeOf(connector) / LABEL_SIZES.M),
      }
    : undefined

/** The arc of a bent straight route between two points on it: its length and a point along it. */
export interface ArcSpan {
  length: number
  at(fraction: number): Point
}

/**
 * The span of a route from `from` to `to` on its arc of `bend`: along the chord when there is
 * no bend, else along the circle the arc lies on.
 */
export function arcSpan(points: readonly Point[], bend: number, from: Point, to: Point): ArcSpan {
  const { chord, locate, place } = chordFrame(points)
  const [start, end] = [locate(from), locate(to)]
  const sagitta = Math.abs(bend) * chord
  if (sagitta < 0.5)
    return {
      length: end.ahead - start.ahead,
      at: (fraction) => place(start.ahead + (end.ahead - start.ahead) * fraction, 0),
    }
  const sign = Math.sign(bend)
  const radius = chord ** 2 / 8 / sagitta + sagitta / 2
  const centre = sagitta - radius
  const angleOf = (at: { ahead: number; out: number }) =>
    Math.atan2(at.ahead, at.out * sign - centre)
  const [startAngle, endAngle] = [angleOf(start), angleOf(end)]
  return {
    length: radius * (endAngle - startAngle),
    at(fraction) {
      const angle = startAngle + (endAngle - startAngle) * fraction
      return place(radius * Math.sin(angle), sign * (centre + radius * Math.cos(angle)))
    },
  }
}

/** The bend that puts the arc through a dragged handle: `ahead` from the press, `out` from the drag. */
export function bendFromDrag(
  points: readonly Point[],
  handle: { ahead: number; out: number },
): number {
  const half = chordFrame(points).chord / 2
  const out = Math.abs(handle.out)
  if (out < 0.01) return 0
  const offset = (handle.ahead ** 2 + out ** 2 - half ** 2) / (2 * out)
  return (Math.sign(handle.out) * half) / (Math.hypot(half, offset) - offset) / 2
}

/** The point a fraction of the way along a polyline, by length. */
export function pointAlongPolyline(points: readonly Point[], at: number): Point {
  const lengths = points.slice(1).map((point, index) => {
    const previous = points[index]
    return Math.hypot(point.x - previous.x, point.y - previous.y)
  })
  let remaining = lengths.reduce((sum, length) => sum + length, 0) * at
  for (const [index, length] of lengths.entries()) {
    const start = points[index]
    const end = points[index + 1]
    if (remaining <= length || index === lengths.length - 1) {
      const fraction = length ? Math.min(1, remaining / length) : 0
      return {
        x: start.x + (end.x - start.x) * fraction,
        y: start.y + (end.y - start.y) * fraction,
      }
    }
    remaining -= length
  }
  return points[0] ?? { x: 0, y: 0 }
}

/**
 * Where an elbow segment's handle sits: its middle, moved into the longer free part when the
 * label (placed at `label.at`, a point) covers the middle.
 */
export function segmentHandlePosition(
  { start, end }: Pick<RouteSegment, "start" | "end">,
  label: { at: Point; clear: number } | undefined,
): Point {
  const middle = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 }
  const length = Math.hypot(end.x - start.x, end.y - start.y)
  if (!label || !length) return middle
  const along = { x: (end.x - start.x) / length, y: (end.y - start.y) / length }
  const labelAhead = (label.at.x - start.x) * along.x + (label.at.y - start.y) * along.y
  if (
    Math.abs((label.at.x - start.x) * along.y - (label.at.y - start.y) * along.x) > 1 ||
    Math.abs(labelAhead - length / 2) > label.clear + 8
  )
    return middle
  const before = labelAhead - label.clear - 4
  const after = length - (labelAhead + label.clear + 4)
  if (Math.max(before, after) < 16) return middle
  const ahead = before >= after ? before / 2 : length - after / 2
  return { x: start.x + along.x * ahead, y: start.y + along.y * ahead }
}

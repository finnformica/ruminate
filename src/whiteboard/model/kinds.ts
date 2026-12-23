// Ported from the docs site's whiteboard example (chunk lazy_0tzny3mnrlzy1.js, module 19619;
// minified bz, bR, bS, bT, br–bu, cn, co, bD–bQ, b5, b6, cL–cN, ce, c4, c9, da, cQ, dv, dE, dF,
// and the perimeter function inside dJ) plus `boundsUnion` from the shared chunk (module 11506,
// export R). The item kinds, their shapes and outlines, the colours, the text sizes and the
// geometry helpers everything else builds on.
import { shapeIntersection } from "diagram-ui/collisions"
import {
  cylinder,
  diamond,
  ellipse,
  heart,
  pill,
  rect,
  roundedRect,
  star,
  triangle,
} from "diagram-ui/shapes"
import type { ShapeSpec } from "diagram-ui"
import type { Anchor, Colour, Item, ItemKind, Point, Rect, ShapeKind, TextSize } from "./types"

/** The board's grid, in board units; snapping and the dots use it. */
export const GRID = 16

export interface KindSpec {
  name: string
  shape: ShapeSpec
  width: number
  height: number
}

/** Each kind's name, its diagram-ui shape and the size a new one gets. */
export const KINDS: Record<ItemKind, KindSpec> = {
  frame: { name: "Frame", shape: roundedRect(12), width: 480, height: 320 },
  sticky: { name: "Sticky note", shape: rect(), width: 160, height: 160 },
  rect: { name: "Rectangle", shape: roundedRect(8), width: 144, height: 144 },
  ellipse: { name: "Ellipse", shape: ellipse(), width: 144, height: 144 },
  diamond: { name: "Diamond", shape: diamond(), width: 144, height: 144 },
  triangle: { name: "Triangle", shape: triangle(), width: 144, height: 144 },
  star: { name: "Star", shape: star(), width: 144, height: 144 },
  cylinder: { name: "Cylinder", shape: cylinder(), width: 144, height: 144 },
  pill: { name: "Pill", shape: pill(), width: 160, height: 80 },
  heart: { name: "Heart", shape: heart(), width: 144, height: 144 },
  text: { name: "Text", shape: rect(), width: 280, height: 48 },
}

/** The shapes, in the order the shape menu lists them. */
const SHAPE_KINDS: ShapeKind[] = [
  "rect",
  "ellipse",
  "diamond",
  "triangle",
  "star",
  "cylinder",
  "pill",
  "heart",
]

/** Whether a kind is one of the eight shapes. */
export const isShapeKind = (kind: string): kind is ShapeKind =>
  SHAPE_KINDS.some((shape) => shape === kind)

/** A shape's outline in a 100 × 100 box: its path, its sampled points (0–1) and its four sides. */
export interface Outline {
  path: string
  points: Point[]
  sides: Anchor[]
}

/** A straight segment (x, y) or a cubic curve (x1, y1, x2, y2, x, y), in the 100 × 100 box. */
type OutlineSegment = [number, number] | [number, number, number, number, number, number]

/** The consecutive pairs of a closed ring of points. */
const edgePairs = <T>(points: T[]): [T, T][] =>
  points.map((point, index) => [point, points[(index + 1) % points.length] ?? point])

/**
 * Where the outline crosses the centre line on one side: the farthest crossing of the axis
 * `axis` at the middle of the other axis, in `direction` (−1 towards 0, 1 towards 1).
 */
function sideAt(points: Point[], axis: "x" | "y", direction: number): number {
  const other = axis === "x" ? "y" : "x"
  let farthest = 0
  for (const [a, b] of edgePairs(points)) {
    const [da, db] = [a[other] - 0.5, b[other] - 0.5]
    if (da === db || da * db > 0) continue
    farthest = Math.max(
      farthest,
      (a[axis] + ((b[axis] - a[axis]) * da) / (da - db) - 0.5) * direction,
    )
  }
  return 0.5 + farthest * direction
}

/** Builds an outline from a start point and its segments; curves are sampled at 24 steps. */
function polygonOutline(start: [number, number], segments: OutlineSegment[], extra = ""): Outline {
  const sampled: Point[] = [{ x: start[0], y: start[1] }]
  for (const segment of segments) {
    const last = sampled.at(-1) ?? { x: 0, y: 0 }
    if (segment.length === 2) {
      sampled.push({ x: segment[0], y: segment[1] })
      continue
    }
    const [x1, y1, x2, y2, x, y] = segment
    for (let step = 1; step <= 24; step++) {
      const t = step / 24
      const [k0, k1, k2, k3] = [(1 - t) ** 3, 3 * t * (1 - t) ** 2, 3 * t ** 2 * (1 - t), t ** 3]
      sampled.push({
        x: k0 * last.x + k1 * x1 + k2 * x2 + k3 * x,
        y: k0 * last.y + k1 * y1 + k2 * y2 + k3 * y,
      })
    }
  }
  const points = sampled.map(({ x, y }) => ({ x: x / 100, y: y / 100 }))
  const commands = segments.map(
    (segment) => `${segment.length === 2 ? "L" : "C"}${segment.join(" ")}`,
  )
  return {
    path: `M${start.join(" ")}${commands.join("")}Z${extra}`,
    points,
    sides: [
      { x: 0.5, y: sideAt(points, "y", -1) },
      { x: sideAt(points, "x", 1), y: 0.5 },
      { x: 0.5, y: sideAt(points, "y", 1) },
      { x: sideAt(points, "x", -1), y: 0.5 },
    ],
  }
}

/** The outlines of the shapes that are not a rectangle, an ellipse or a pill. */
const OUTLINES: Partial<Record<ItemKind, Outline>> = {
  diamond: polygonOutline(
    [50, 0],
    [
      [100, 50],
      [50, 100],
      [0, 50],
    ],
  ),
  triangle: polygonOutline(
    [50, 0],
    [
      [100, 100],
      [0, 100],
    ],
  ),
  star: polygonOutline(
    [50, 0],
    [
      [65.45, 32.92],
      [100, 38.2],
      [75, 63.82],
      [80.9, 100],
      [50, 82.92],
      [19.1, 100],
      [25, 63.82],
      [0, 38.2],
      [34.55, 32.92],
    ],
  ),
  cylinder: polygonOutline(
    [50, 0],
    [
      [77.61, 0, 100, 5.37, 100, 12],
      [100, 88],
      [100, 94.63, 77.61, 100, 50, 100],
      [22.39, 100, 0, 94.63, 0, 88],
      [0, 12],
      [0, 5.37, 22.39, 0, 50, 0],
    ],
    "M100 12C100 18.63 77.61 24 50 24C22.39 24 0 18.63 0 12",
  ),
  heart: polygonOutline(
    [50, 18],
    [
      [57, 4, 66, 0, 74, 0],
      [89, 0, 100, 12, 100, 30],
      [100, 55, 72, 80, 50, 100],
      [28, 80, 0, 55, 0, 30],
      [0, 12, 11, 0, 26, 0],
      [34, 0, 43, 4, 50, 18],
    ],
  ),
}

/** A kind's outline, for the kinds that have one. */
export const outlineOf = (kind: ItemKind): Outline | undefined =>
  kind in OUTLINES ? OUTLINES[kind] : undefined

/** The four sides of a box, top first and clockwise: where connectors attach. */
const RECT_SIDES: Anchor[] = [
  { x: 0.5, y: 0 },
  { x: 1, y: 0.5 },
  { x: 0.5, y: 1 },
  { x: 0, y: 0.5 },
]

/** Where connectors attach on a kind: its outline's sides, or the box's. */
export const sidesOf = (kind: ItemKind): Anchor[] => outlineOf(kind)?.sides ?? RECT_SIDES

export interface ColourSpec {
  name: string
  /** The fill of a sticky note or a shape. */
  fill: string
  /** The colour of a connector, a stroke or a frame's edge. */
  ink: string
  /** The colour of a frame's name bar and the swatches. */
  bar: string
  /** The text colour on the fill. */
  on?: string
  /** The stroke colour when it must differ from the fill. */
  outline?: string
}

const inkAndBar = (light: string, dark: string) => ({
  ink: `light-dark(${light}, ${dark})`,
  bar: dark,
})
const ZINC_800 = "#27272a"
const WHITE = "#ffffff"
const STONE_900 = "#1c1917"
const ZINC_50 = "#fafafa"

/** The eight colours, each with `light-dark()` values. */
export const COLOURS: Record<Colour, ColourSpec> = {
  black: {
    name: "Black",
    fill: `light-dark(${ZINC_800}, ${WHITE})`,
    ink: "var(--landing-text)",
    bar: "light-dark(#101114, #f2f3f5)",
    on: `light-dark(${ZINC_50}, ${STONE_900})`,
  },
  white: {
    name: "White",
    fill: `light-dark(${WHITE}, ${ZINC_800})`,
    ink: `light-dark(${WHITE}, ${ZINC_800})`,
    bar: `light-dark(${WHITE}, ${ZINC_800})`,
    on: `light-dark(${STONE_900}, ${ZINC_50})`,
    outline: "light-dark(#a1a1aa, #71717a)",
  },
  yellow: {
    name: "Yellow",
    fill: "light-dark(#fff0a3, #f6e07a)",
    ...inkAndBar("#a16207", "#facc15"),
  },
  orange: {
    name: "Orange",
    fill: "light-dark(#ffd4ab, #f5b77f)",
    ...inkAndBar("#c2410c", "#fb923c"),
  },
  pink: { name: "Pink", fill: "light-dark(#ffc8e0, #f1a7c9)", ...inkAndBar("#be185d", "#f472b6") },
  green: {
    name: "Green",
    fill: "light-dark(#c6ecc8, #a0d9a7)",
    ...inkAndBar("#15803d", "#4ade80"),
  },
  blue: { name: "Blue", fill: "light-dark(#c8dcff, #9fc1f5)", ...inkAndBar("#1d4ed8", "#60a5fa") },
  violet: {
    name: "Violet",
    fill: "light-dark(#ded2ff, #c2adf5)",
    ...inkAndBar("#6d28d9", "#a78bfa"),
  },
}

/** The stroke colour `colour` gives over `fill`: its outline colour when it is the fill itself. */
export const inkOf = (colour: Colour, fill: Colour): string => {
  const { ink, outline = ink } = COLOURS[colour]
  return colour === fill ? outline : ink
}

/** The colours, in palette order. */
export const COLOUR_NAMES = Object.keys(COLOURS) as Colour[]

/** The three text sizes, with their font size in px. */
export const TEXT_SIZES: Record<TextSize, { name: string; px: number }> = {
  S: { name: "Small", px: 13 },
  M: { name: "Medium", px: 16 },
  L: { name: "Large", px: 22 },
}

/** An item's font size, in px. */
export const fontSizeOf = (item: Pick<Item, "size">): number => TEXT_SIZES[item.size].px

/** A connector label's font size for each text size, in px. */
export const LABEL_SIZES: Record<TextSize, number> = { S: 11, M: 13, L: 18 }

/** A connector label's font size, in px; medium when the connector has no size. */
export const labelFontSizeOf = ({ size = "M" }: { size?: TextSize }): number => LABEL_SIZES[size]

/** The height of a new text item: one line of medium text and its padding. */
export const TEXT_ROW_HEIGHT = 1.375 * TEXT_SIZES.M.px + 8

/** A new item of a kind at a position, with the kind's size and medium text unless `extra` says otherwise. */
export const newItem = (
  id: string,
  kind: ItemKind,
  x: number,
  y: number,
  text: string,
  colour: Colour,
  extra: Partial<Item> = {},
): Item => {
  const { name: _name, shape: _shape, ...size } = KINDS[kind]
  return { id, kind, x, y, text, colour, size: "M", ...size, ...extra }
}

/** A new square sticky note with its author line, in small text. */
export const newSticky = (
  id: string,
  x: number,
  y: number,
  text: string,
  colour: Colour,
  author: string,
  size = KINDS.sticky.width,
): Item =>
  newItem(id, "sticky", x, y, text, colour, { author, size: "S", width: size, height: size })

/** Rounds a value to the nearest multiple of `unit`. */
export const snapTo = (value: number, unit = GRID): number => Math.round(value / unit) * unit

/** Rounds a point to the grid. */
export const snapPoint = (point: Point, unit = GRID): Point => ({
  x: snapTo(point.x, unit),
  y: snapTo(point.y, unit),
})

/** Rounds a point to whole units. */
export const roundPoint = (point: Point): Point => ({
  x: Math.round(point.x),
  y: Math.round(point.y),
})

/** The smallest box a drawn or resized item may have: shorter off the grid. */
export const minSizeOf = (unit: number): { width: number; height: number } => ({
  width: 80,
  height: unit === GRID ? 48 : 40,
})

/** Whether a point lies inside a box, edges included. */
export const rectContains = (rect: Rect, x: number, y: number): boolean =>
  x >= rect.x && x <= rect.x + rect.width && y >= rect.y && y <= rect.y + rect.height

/** A box moved by an offset. */
export const rectShift = (rect: Rect, by: Point): Rect => ({
  ...rect,
  x: rect.x + by.x,
  y: rect.y + by.y,
})

/** Whether two boxes overlap. */
export const rectsOverlap = (a: Rect, b: Rect): boolean =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

/** The box around a set of boxes. */
export function boundsUnion(rects: Iterable<Rect>): Rect {
  let left = Infinity
  let top = Infinity
  let right = -Infinity
  let bottom = -Infinity
  for (const rect of rects) {
    left = Math.min(left, rect.x)
    top = Math.min(top, rect.y)
    right = Math.max(right, rect.x + rect.width)
    bottom = Math.max(bottom, rect.y + rect.height)
  }
  return { x: left, y: top, width: right - left, height: bottom - top }
}

/** Whether a point lies inside a kind's shape drawn in `bounds`. */
export const kindHit = (kind: ItemKind, bounds: Rect, point: Point): boolean =>
  shapeIntersection({
    pointer: point,
    dragged: { ...point, width: 0, height: 0 },
    zoom: 1,
    edges: [],
    candidates: [{ id: kind, bounds, shape: KINDS[kind].shape }],
  }).length > 0

/**
 * Where a shape's text sits, as fractions of its box: the top of the text area, its height, and
 * the side columns. Only for the shapes whose outline leaves the corners empty.
 */
export const TEXT_HEIGHT_SHARE: Partial<
  Record<ItemKind, { top: number; height: number; side: number }>
> = {
  triangle: { top: 0.5, height: 0.46, side: 0.25 },
  star: { top: 0.35, height: 0.475, side: 0.27 },
  cylinder: { top: 0.25, height: 0.69, side: 0.125 },
  heart: { top: 0.22, height: 0.48, side: 0.2 },
}

/** The share of a shape's height its text may fill, for the shapes without a text area. */
const LINE_CLAMP_SHARE: Partial<Record<ItemKind, number>> = {
  ellipse: 0.7,
  pill: 0.7,
  diamond: 0.5,
}

/** How many lines of text of `lineHeight` fit a kind's text area in a box of `height`. */
export const linesThatFit = (kind: ItemKind, height: number, lineHeight: number): number =>
  Math.max(
    1,
    Math.floor(
      (height * (TEXT_HEIGHT_SHARE[kind]?.height ?? LINE_CLAMP_SHARE[kind] ?? 1)) / lineHeight,
    ),
  )

/** The length of a shape's outline at a size, so a dash pattern can close on itself. */
export function perimeterOf(kind: ItemKind, width: number, height: number): number {
  const outline = outlineOf(kind)
  if (outline)
    return edgePairs(outline.points).reduce(
      (sum, [a, b]) => sum + Math.hypot((b.x - a.x) * width, (b.y - a.y) * height),
      0,
    )
  const rounded = (radius: number) => 2 * (width + height) - (8 - 2 * Math.PI) * radius
  if (kind === "rect") return rounded(8)
  if (kind === "pill") return rounded(Math.min(width, height) / 2)
  const rx = width / 2
  const ry = height / 2
  return Math.PI * (3 * (rx + ry) - Math.sqrt((3 * rx + ry) * (rx + 3 * ry)))
}

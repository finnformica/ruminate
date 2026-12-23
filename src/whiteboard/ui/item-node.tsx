// Ported from the docs site's whiteboard example (module 19619): the item on
// the board (dy ItemNode), a group (dz GroupNode), the text in it (dD ItemText,
// dI FrameName), a shape's outline (dJ ShapeOutline), the selection frame (dP),
// the snap dots (dQ), the connect and resize handles (dS, dW, dX, d$, d_), the
// draw preview (c2 ItemPreview) and the class tables c0, c1, dm..dx, dA, dG..dO,
// dT..dZ.
import { Diagram, useSelection } from "diagram-ui"
import type { ResizeHandlePosition } from "diagram-ui"
import type {
  CSSProperties,
  ComponentProps,
  FocusEvent,
  KeyboardEvent,
  MouseEvent,
  ReactNode,
  SVGAttributes,
} from "react"
import { WEIGHTS, dashStyle } from "../model/connectors"
import {
  COLOURS,
  KINDS,
  TEXT_HEIGHT_SHARE,
  fontSizeOf,
  inkOf,
  isShapeKind,
  linesThatFit,
  outlineOf,
  perimeterOf,
  sidesOf,
} from "../model/kinds"
import type { Colour, Item, ItemKind, TextAlign } from "../model/types"

/** The ink a sticky note or shape writes in when its colour names none (bG). */
const DEFAULT_ON = "#1c1917"

// ---- Class tables

/** The shadow a sticky note casts (c0). */
const STICKY_SHADOW = "shadow-[0_8px_16px_-8px_rgb(0_0_0/0.45),0_1px_2px_rgb(0_0_0/0.15)]"

/** The draw preview's frame per kind (c1). */
const PREVIEW_CLASS: Record<ItemKind, string> = {
  frame: "rounded-xl",
  sticky: `rounded-[0.125rem] ${STICKY_SHADOW}`,
  rect: "",
  ellipse: "",
  diamond: "",
  triangle: "",
  star: "",
  cylinder: "",
  pill: "",
  heart: "",
  text: "rounded-sm border-2 border-dashed",
}

/** A shape's outline turns blue while a connection hovers it (dm). */
const SHAPE_CONNECT_OVER = '[&[data-connect-over=""]>svg>[data-outline]]:stroke-board-blue!'

/** How each kind shows a connection hovering it (dn). */
const CONNECT_OVER_CLASS: Record<ItemKind, string> = {
  frame: 'data-[connect-over=""]:shadow-[inset_0_0_0_2px_var(--color-board-blue)]!',
  sticky:
    'data-[connect-over=""]:outline-2 data-[connect-over=""]:outline-solid data-[connect-over=""]:outline-board-blue',
  rect: SHAPE_CONNECT_OVER,
  ellipse: SHAPE_CONNECT_OVER,
  diamond: SHAPE_CONNECT_OVER,
  triangle: SHAPE_CONNECT_OVER,
  star: SHAPE_CONNECT_OVER,
  cylinder: SHAPE_CONNECT_OVER,
  pill: SHAPE_CONNECT_OVER,
  heart: SHAPE_CONNECT_OVER,
  text: 'data-[connect-over=""]:outline-2 data-[connect-over=""]:outline-solid data-[connect-over=""]:outline-board-blue',
}

/** The focus ring of a box-shaped item (dp). */
const BOX_FOCUS_RING =
  "focus-visible:not-data-selected:not-active:outline-2 focus-visible:not-data-selected:not-active:outline-solid focus-visible:not-data-selected:not-active:outline-board-blue data-focused:not-data-selected:not-active:outline-2 data-focused:not-data-selected:not-active:outline-solid data-focused:not-data-selected:not-active:outline-board-blue"

/** The focus ring of an outlined shape: the ring path in its svg shows (dq). */
const OUTLINE_FOCUS_RING =
  "outline-none [&:focus-visible:not([data-selected]):not(:active)>svg>[data-focus-ring]]:visible [&[data-focused]:not([data-selected]):not(:active)>svg>[data-focus-ring]]:visible"

/** The focus ring per kind (dr). */
const FOCUS_CLASS: Record<ItemKind, string> = {
  frame: `outline-none ${BOX_FOCUS_RING}`,
  sticky: `outline-none ${BOX_FOCUS_RING}`,
  rect: `outline-none ${BOX_FOCUS_RING}`,
  ellipse: `outline-none ${BOX_FOCUS_RING}`,
  diamond: OUTLINE_FOCUS_RING,
  triangle: OUTLINE_FOCUS_RING,
  star: OUTLINE_FOCUS_RING,
  cylinder: OUTLINE_FOCUS_RING,
  pill: `outline-none ${BOX_FOCUS_RING}`,
  heart: OUTLINE_FOCUS_RING,
  text: `outline-none ${BOX_FOCUS_RING}`,
}

/** The grid of a shape whose text sits in a cell of its outline (ds). */
const CELL_GRID = "grid items-center-safe *:data-words:col-start-2 *:data-words:row-start-2"

/** The layout of each kind's body (dt). */
const BODY_CLASS: Record<ItemKind, string> = {
  frame: 'pointer-events-none rounded-xl data-[drag-over=""]:brightness-[0.97]',
  sticky: `flex flex-col gap-2 rounded-[0.125rem] p-3 ${STICKY_SHADOW}`,
  rect: "grid items-center-safe rounded-lg px-[1.125rem]",
  ellipse: "grid items-center-safe rounded-[50%] px-[1.625rem]",
  diamond: "grid items-center-safe px-8",
  triangle: CELL_GRID,
  star: CELL_GRID,
  cylinder: CELL_GRID,
  pill: "grid items-center-safe rounded-full px-[1.625rem]",
  heart: CELL_GRID,
  text: "flex items-start px-1.5 py-1 font-normal tracking-[-0.01em]",
}

/** The text alignment classes (du). */
const ALIGN_CLASS: Record<TextAlign, string> = {
  left: "justify-items-start text-left",
  centre: "justify-items-center text-center",
  right: "justify-items-end text-right",
}

/** The side columns that keep aligned text off a round outline (dw). */
const ROUND_COLUMNS =
  "grid-cols-[max(0px,calc(14.5%-(1.125rem)))_minmax(0,1fr)_max(0px,calc(14.5%-(1.125rem)))] *:data-words:col-start-2"

/** The side columns per kind whose text aligns left or right (dx). */
const ALIGNED_COLUMNS: Partial<Record<ItemKind, string>> = {
  ellipse: ROUND_COLUMNS,
  pill: ROUND_COLUMNS,
  diamond:
    "grid-cols-[max(0px,calc(25%-(1rem)))_minmax(0,1fr)_max(0px,calc(25%-(1rem)))] *:data-words:col-start-2",
}

/** A group that can be worked with: its hover, selection and focus outlines (dA). */
const ACTIVE_GROUP_CLASS = `hover:outline-1 hover:outline-solid hover:outline-board-blue data-selected:outline-2 data-selected:outline-solid data-selected:outline-board-blue data-selection-preview:outline-2 data-selection-preview:outline-solid data-selection-preview:outline-board-blue ${BOX_FOCUS_RING}`

/** A frame's name tab (dG). */
const FRAME_NAME_CLASS =
  "absolute bottom-full left-0 mb-2 h-8 rounded-lg px-2.5 text-base leading-8 font-medium whitespace-nowrap text-[light-dark(#ffffff,#1c1917)]"

/** The handle size, which shrinks as the board zooms in (dL). */
export const HANDLE_VAR =
  "[--handle:clamp(calc(8px/var(--diagram-zoom,1)),13px,calc(16px/var(--diagram-zoom,1)))]"

/** How close to a connect dot the pointer counts as on it, in screen px (dM). */
export const DOT_SLACK = 8

/** While the pointer is on a dot, the edges under it take no pointer events (dN). */
export const ON_DOT_CLASS =
  "data-on-dot:[&_:is([data-diagram-edge-hit],[data-diagram-edge-content])]:pointer-events-none"

/** Where the four connect dots sit, outside each side (dO). */
const DOT_POSITIONS = [
  "top-0 left-1/2 -translate-x-1/2 -translate-y-[calc(var(--handle)*1.8)]",
  "top-1/2 right-0 translate-x-[calc(var(--handle)*1.8)] -translate-y-1/2",
  "bottom-0 left-1/2 -translate-x-1/2 translate-y-[calc(var(--handle)*1.8)]",
  "top-1/2 left-0 -translate-x-[calc(var(--handle)*1.8)] -translate-y-1/2",
]

/** Hidden unless the select tool is active (dT). */
const SELECT_TOOL_ONLY = "not-in-data-[tool=select]:hidden"

const CORNERS: ResizeHandlePosition[] = ["top-left", "top-right", "bottom-right", "bottom-left"]
const CORNER_CURSORS = [
  "cursor-nwse-resize",
  "cursor-nesw-resize",
  "cursor-nwse-resize",
  "cursor-nesw-resize",
]
const TEXT_SIDES: ResizeHandlePosition[] = ["left", "right"]
const ALL_SIDES: ResizeHandlePosition[] = ["top", "right", "bottom", "left"]

// ---- Helpers

/** Focuses a text field without scrolling and selects its text (dB). */
export function focusAndSelect(field: HTMLTextAreaElement | HTMLInputElement | null) {
  field?.focus({ preventScroll: true })
  field?.select()
}

/** Whether a blur went into a style menu, which keeps the edit open (dC). */
export const blurIntoStyleMenu = ({ relatedTarget }: FocusEvent): boolean =>
  relatedTarget instanceof Element && relatedTarget.closest("[data-style-menu]") !== null

/** A shape's stroke width, 0 with no stroke (dK). */
const strokeWidthOf = ({ line, weight = "thin" }: Pick<Item, "line" | "weight">): number =>
  line === "none" ? 0 : WEIGHTS[weight].width

/** A frame name tab's colours (dH). */
function frameNameStyle(colour: Colour): CSSProperties {
  const { fill, ink, on, outline } = COLOURS[colour]
  return outline
    ? { background: fill, color: on, boxShadow: `inset 0 0 0 2px ${outline}` }
    : { background: ink }
}

/** The grid rows and columns of a shape whose text sits in a cell of its outline. */
function cellGridStyle(kind: ItemKind): CSSProperties | undefined {
  const share = TEXT_HEIGHT_SHARE[kind]
  if (!share) return
  const { top, height, side } = share
  return {
    gridTemplateRows: `${100 * top}% ${100 * height}%`,
    gridTemplateColumns: `${100 * side}% minmax(0, 1fr) ${100 * side}%`,
  }
}

/** The alignment classes of a shape's text, with side columns off centre. */
const alignClassOf = ({ kind, align = "centre" }: Pick<Item, "kind" | "align">): string =>
  isShapeKind(kind)
    ? `${ALIGN_CLASS[align]} ${align === "centre" ? "" : (ALIGNED_COLUMNS[kind] ?? "")}`
    : ""

/** Whether the item is the only selected one (dR). */
export function useIsAlone(id: string): boolean {
  return useSelection((selection) => selection.ids.length === 1 && selection.ids[0] === id)
}

// ---- Components

export interface ItemNodeProps {
  item: Item
  /** Whether it can be selected, moved and resized: false inside a closed group. @default true */
  active?: boolean
  editing: boolean
  onEdit: () => void
  onSave: (text: string) => void
  onDone: () => void
  /** Whether it is the only selected item, which shows its placeholder. @default false */
  alone?: boolean
  children?: ReactNode
}

/** An item of the board as a diagram node: its body, text, handles and nested items (dy). */
export function ItemNode({
  item,
  active = true,
  editing,
  onEdit,
  onSave,
  onDone,
  alone = false,
  children,
}: ItemNodeProps) {
  const { fill, ink } = COLOURS[item.colour]
  const writesOnFill = item.kind === "sticky" || isShapeKind(item.kind)
  const isFrame = item.kind === "frame"
  const text = item.text.trim()
  const kindName = KINDS[item.kind].name
  const label = text
    ? item.author
      ? `${kindName} by ${item.author}: ${text}`
      : `${kindName}: ${text}`
    : `Empty ${kindName.toLowerCase()}`
  const style: CSSProperties = isFrame
    ? {
        background: "var(--landing-surface)",
        boxShadow: `inset 0 0 0 2px ${inkOf(item.colour, item.colour)}`,
      }
    : {
        background: item.kind === "sticky" ? fill : undefined,
        outlineOffset: isShapeKind(item.kind) ? strokeWidthOf(item) / 2 : undefined,
        color: writesOnFill ? (COLOURS[item.colour].on ?? DEFAULT_ON) : ink,
        fontSize: fontSizeOf(item),
        ...cellGridStyle(item.kind),
      }
  return (
    <Diagram.Node
      id={item.id}
      label={label}
      x={item.x}
      y={item.y}
      width={item.fit === "both" ? undefined : item.width}
      height={item.fit ? undefined : item.height}
      shape={KINDS[item.kind].shape}
      zIndex={isFrame ? -1 : undefined}
      data-frame={isFrame ? "" : undefined}
      selectable={active}
      draggable={active}
      resizable={active}
      onKeyDown={(event: KeyboardEvent<HTMLDivElement>) => {
        const node = event.currentTarget
        if (
          event.target !== node ||
          node.hasAttribute("data-dragging") ||
          node.hasAttribute("data-resizing") ||
          node.closest("[data-connecting]")
        )
          return
        if (event.key === "F2" || (event.key === "Enter" && !isFrame)) {
          event.preventDefault()
          onEdit()
        }
      }}
      onDoubleClick={(event: MouseEvent<HTMLDivElement>) => {
        const target = event.target as Element
        if (
          !target.closest(
            "[data-diagram-edge], [data-diagram-edge-content], [data-diagram-path-handle], [data-diagram-edge-handle]",
          ) &&
          active &&
          target.closest("[data-diagram-node]") === event.currentTarget
        )
          onEdit()
      }}
      style={style}
      className={`leading-snug select-none ${isFrame ? "" : "pointer-events-auto"} ${item.fit === "both" ? "w-max min-w-8" : ""} ${BODY_CLASS[item.kind]} ${alignClassOf(item)} ${CONNECT_OVER_CLASS[item.kind]} [&[data-connect-over=""]>[data-snap-dot]]:opacity-100 [&[data-selected]>[data-selection-frame]]:block [&[data-selection-preview]>[data-selection-frame]]:block ${FOCUS_CLASS[item.kind]}`}
    >
      {isShapeKind(item.kind) ? <ShapeOutline item={item} /> : null}
      {isFrame ? (
        <FrameName item={item} editing={editing} onSave={onSave} onDone={onDone} />
      ) : (
        <ItemText
          item={item}
          editing={editing}
          onSave={onSave}
          onDone={onDone}
          placeholder={
            alone && !item.text.trim() && (item.kind === "sticky" || isShapeKind(item.kind))
          }
        />
      )}
      {item.author ? (
        <span className="relative text-label leading-4 opacity-60">{item.author}</span>
      ) : null}
      <SelectionFrame />
      {isFrame || editing ? null : <ItemHandles id={item.id} kind={item.kind} />}
      {isFrame && !editing ? <CornerHandles id={item.id} /> : null}
      <SnapDots kind={item.kind} />
      {children}
    </Diagram.Node>
  )
}

export interface GroupNodeProps {
  id: string
  label: string
  /** Whether it can be selected and moved: false inside a closed group. */
  active: boolean
  /** Whether the group is open, so its members are worked with instead. */
  open: boolean
  children?: ReactNode
}

/** A group of items as a diagram group: dashed while open, outlined when selected (dz). */
export function GroupNode({ id, label, active, open, children }: GroupNodeProps) {
  const held = active && !open
  return (
    <Diagram.Group
      id={id}
      label={label}
      selectable={active}
      draggable={held}
      resizable={held}
      data-open={open ? "" : undefined}
      className={`pointer-events-none -outline-offset-1 ${open ? "outline-1 outline-dashed outline-board-blue" : "outline-none"} ${held ? ACTIVE_GROUP_CLASS : ""}`}
    >
      {children}
      {held ? <CornerHandles id={id} /> : null}
    </Diagram.Group>
  )
}

interface ItemTextProps {
  item: Item
  editing: boolean
  onSave: (text: string) => void
  onDone: () => void
  /** Whether to show "Add text" when the item is hovered. @default false */
  placeholder?: boolean
}

/** An item's text: a textarea while editing, else the text clamped to the lines that fit (dD). */
function ItemText({ item, editing, onSave, onDone, placeholder = false }: ItemTextProps) {
  if (editing) {
    // In a shape, the text is centred in the outline's text cell: the room above and below it
    let margin = 0
    if (isShapeKind(item.kind)) {
      const lineHeight = 1.375 * fontSizeOf(item)
      margin = Math.max(
        0,
        (item.height * (TEXT_HEIGHT_SHARE[item.kind]?.height ?? 1) -
          linesThatFit(item.kind, item.height, lineHeight) * lineHeight) /
          2,
      )
    }
    const style = {
      "--room": `${item.height * (1 - (TEXT_HEIGHT_SHARE[item.kind]?.top ?? 0)) - margin}px`,
      "--ink": COLOURS[item.colour].on ?? DEFAULT_ON,
      marginBlock: margin,
    } as CSSProperties
    return (
      <textarea
        data-words=""
        aria-label={`Text of ${KINDS[item.kind].name.toLowerCase()}`}
        defaultValue={item.text}
        ref={focusAndSelect}
        onBlur={(event) => {
          if (!blurIntoStyleMenu(event)) onSave(event.target.value)
        }}
        onKeyDown={(event) => {
          if (
            event.key === "Escape" ||
            (event.key === "Enter" && (event.metaKey || event.ctrlKey))
          ) {
            event.preventDefault()
            onDone()
          }
        }}
        wrap={item.fit === "both" ? "off" : undefined}
        placeholder={item.kind === "text" ? "Add text" : undefined}
        className={`relative resize-none bg-transparent leading-snug outline-none placeholder:text-current placeholder:opacity-45 ${item.fit === "both" ? "min-w-8" : "w-full"} ${item.kind === "sticky" ? "flex-1" : "field-sizing-content"} ${isShapeKind(item.kind) ? "bg-[linear-gradient(var(--ink)_var(--room),var(--landing-muted)_0)] bg-clip-text text-transparent caret-board-blue selection:bg-[oklch(80.9%_0.105_251.813)] selection:text-[#000]" : ""} [text-align:inherit]`}
        style={style}
      />
    )
  }
  if (item.kind === "text")
    return <span className="relative min-w-0 wrap-anywhere whitespace-pre-wrap">{item.text}</span>
  if (placeholder) {
    const hoverVisible =
      item.kind === "sticky"
        ? "[:hover:not([data-dragging],[data-resizing])>*>&]:visible"
        : "[:hover:not([data-dragging],[data-resizing])>&]:visible"
    const hint = (
      <span
        aria-hidden
        data-words=""
        data-placeholder=""
        className={`pointer-events-none relative invisible opacity-70 ${hoverVisible} ${SELECT_TOOL_ONLY}`}
      >
        Add text
      </span>
    )
    return item.kind === "sticky" ? (
      <span className="relative block min-h-0 flex-1">{hint}</span>
    ) : (
      hint
    )
  }
  const words = (
    <span
      data-words=""
      ref={(element) => (element ? clampToParent(element, item.kind) : undefined)}
      className="relative min-w-0 overflow-hidden wrap-anywhere whitespace-pre-wrap [-webkit-box-orient:vertical] [display:-webkit-box]"
    >
      {item.text}
    </span>
  )
  return item.kind === "sticky" ? (
    <span className="relative block min-h-0 flex-1">{words}</span>
  ) : (
    words
  )
}

/** Clamps the text to the lines that fit its parent, and follows the parent's size (the ref in dD). */
function clampToParent(element: HTMLSpanElement, kind: ItemKind): () => void {
  const parent = element.parentElement
  if (!parent) return () => {}
  const clamp = () => {
    const lineHeight = Number.parseFloat(getComputedStyle(element).lineHeight)
    if (!(lineHeight > 0)) return
    const lines = linesThatFit(kind, parent.clientHeight, lineHeight)
    element.style.setProperty("-webkit-line-clamp", String(lines))
    element.style.maxHeight = `${lines * lineHeight}px`
  }
  const observer = new ResizeObserver(clamp)
  observer.observe(parent)
  clamp()
  return () => observer.disconnect()
}

interface FrameNameProps {
  item: Item
  editing: boolean
  onSave: (text: string) => void
  onDone: () => void
}

/** A frame's name tab above it: an input while editing, else a drag handle (dI). */
function FrameName({ item, editing, onSave, onDone }: FrameNameProps) {
  return editing ? (
    <input
      aria-label="Name of frame"
      defaultValue={item.text}
      ref={(field) => {
        field?.focus({ preventScroll: true })
        field?.select()
      }}
      onBlur={(event) => onSave(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === "Escape" || event.key === "Enter") {
          event.preventDefault()
          onDone()
        }
      }}
      className={`${FRAME_NAME_CLASS} pointer-events-auto field-sizing-content min-w-16 outline-2 outline-offset-2 outline-board-blue`}
      style={frameNameStyle(item.colour)}
    />
  ) : (
    <Diagram.DragHandle asChild>
      <span
        className={`${FRAME_NAME_CLASS} pointer-events-auto max-w-full truncate`}
        style={frameNameStyle(item.colour)}
      >
        {item.text || "Frame"}
      </span>
    </Diagram.DragHandle>
  )
}

/** A shape's fill and stroke as an svg under its text (dJ). */
/** The parts of an item a shape's outline draws from. */
type OutlineItem = Pick<Item, "kind" | "colour" | "stroke" | "line" | "weight" | "width" | "height">

function ShapeOutline({ item }: { item: OutlineItem }) {
  const { kind, width, height, line = "solid", weight = "thin" } = item
  const noStroke = line === "none"
  const outlineProps: SVGAttributes<SVGElement> & { "data-outline": string } = {
    "data-outline": "",
    style: {
      fill: COLOURS[item.colour].fill,
      stroke: noStroke ? "none" : inkOf(item.stroke ?? item.colour, item.colour),
    },
    strokeLinejoin: "round",
    ...(noStroke
      ? dashStyle("solid", "thin")
      : dashStyle(line, weight, perimeterOf(kind, width, height))),
  }
  const outline = outlineOf(kind)
  return (
    <svg
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 size-full overflow-visible ${kind === "pill" ? "@container-size" : ""}`}
      {...(outline ? { viewBox: "0 0 100 100", preserveAspectRatio: "none" } : {})}
    >
      {kind === "rect" ? <rect width="100%" height="100%" rx={8} {...outlineProps} /> : null}
      {kind === "ellipse" ? (
        <ellipse cx="50%" cy="50%" rx="50%" ry="50%" {...outlineProps} />
      ) : null}
      {kind === "pill" ? (
        <rect
          width="100%"
          height="100%"
          rx={Math.min(width, height) / 2}
          className="[rx:min(50cqw,50cqh)]"
          {...outlineProps}
        />
      ) : null}
      {outline ? (
        <>
          <path
            data-focus-ring=""
            className="invisible fill-none stroke-board-blue"
            d={outline.path}
            strokeWidth={strokeWidthOf(item) + 4}
            vectorEffect="non-scaling-stroke"
            strokeLinejoin="round"
          />
          <path d={outline.path} vectorEffect="non-scaling-stroke" {...outlineProps} />
        </>
      ) : null}
    </svg>
  )
}

/** The frame drawn around a selected item (dP). */
function SelectionFrame() {
  return (
    <span
      aria-hidden="true"
      data-selection-frame=""
      className="pointer-events-none absolute inset-0 hidden outline-2 outline-solid -outline-offset-1 outline-board-blue"
    />
  )
}

/** The dots on an item's sides where a connection snaps, shown while one hovers it (dQ). */
function SnapDots({ kind }: { kind: ItemKind }) {
  return sidesOf(kind).map(({ x, y }) => (
    <span
      key={`${x}-${y}`}
      aria-hidden="true"
      data-snap-dot=""
      className="pointer-events-none absolute z-10 size-[calc(var(--handle)*0.75)] -translate-1/2 rounded-full border-[length:calc(var(--handle)/8)] border-board-blue bg-[#fff] opacity-0 transition-opacity duration-100 ease-(--landing-ease-out) motion-reduce:transition-none"
      style={{ left: `${100 * x}%`, top: `${100 * y}%` }}
    />
  ))
}

/** An item's connect handles (the whole item with the arrow tool, four dots when alone) and resize handles (dS). */
function ItemHandles({ id, kind }: { id: string; kind: ItemKind }) {
  const alone = useIsAlone(id)
  return (
    <>
      <Diagram.ConnectHandle className="absolute inset-0 hidden cursor-crosshair rounded-[inherit] in-data-[tool=arrow]:block" />
      {alone
        ? DOT_POSITIONS.map((position, side) => (
            <Diagram.ConnectHandle
              key={position}
              fromAnchor={sidesOf(kind)[side]}
              data-dot={side}
              className={`absolute ${position} size-(--handle) cursor-crosshair rounded-full border-[length:calc(var(--handle)/6)] border-[#fff] bg-board-blue-light before:absolute before:-inset-2 before:rounded-full before:content-[''] transition-[scale,background-color] duration-150 ease-(--landing-ease-out) [@media(hover:hover)_and_(pointer:fine)]:hover:scale-125 [@media(hover:hover)_and_(pointer:fine)]:hover:bg-board-blue motion-reduce:hover:scale-100 in-data-[tool=arrow]:hidden`}
            />
          ))
        : null}
      {kind === "text" ? <TextHandles id={id} /> : <CornerHandles id={id} />}
    </>
  )
}

/** The eight resize handles, when the item is the only one selected (dW). */
function CornerHandles({ id }: { id: string }) {
  return useIsAlone(id) ? <AllHandles /> : null
}

/** A text item's handles: its left and right sides only (dX). */
function TextHandles({ id }: { id: string }) {
  return useIsAlone(id) ? (
    <>
      <SideHandles sides={TEXT_SIDES} />
      {TEXT_SIDES.map((side) => (
        <Diagram.ResizeHandle
          key={`${side}-square`}
          position={side}
          style={{ top: "50%", bottom: "auto", translate: "-50% -50%", zIndex: 1 }}
          className={`${SELECT_TOOL_ONLY} pointer-events-auto size-(--handle) cursor-ew-resize rounded-[calc(var(--handle)/4)] border-[length:calc(var(--handle)/6)] border-board-blue bg-[#fff]`}
        />
      ))}
    </>
  ) : null
}

/** Invisible resize handles along the given sides (d$). */
function SideHandles({ sides }: { sides: ResizeHandlePosition[] }) {
  return sides.map((side) => (
    <Diagram.ResizeHandle
      key={side}
      position={side}
      className={`pointer-events-auto ${SELECT_TOOL_ONLY} ${side === "top" || side === "bottom" ? "h-(--handle) cursor-ns-resize" : "w-(--handle) cursor-ew-resize"}`}
    />
  ))
}

/** The four side handles and the four corner squares (d_). */
export function AllHandles() {
  return (
    <>
      <SideHandles sides={ALL_SIDES} />
      {CORNERS.map((corner, index) => (
        <Diagram.ResizeHandle
          key={corner}
          position={corner}
          className={`${CORNER_CURSORS[index]} ${SELECT_TOOL_ONLY} pointer-events-auto size-(--handle) rounded-[calc(var(--handle)/4)] border-[length:calc(var(--handle)/6)] border-board-blue bg-[#fff]`}
        />
      ))}
    </>
  )
}

export interface ItemPreviewProps extends ComponentProps<"div"> {
  /** The item to preview: its kind, colour, outline and size. */
  item: OutlineItem
}

/** The ghost of an item while the draw tool hovers or draws, and in the anchor indicator (c2). */
export function ItemPreview({ item, className, style, ...rest }: ItemPreviewProps) {
  const { kind } = item
  const { fill } = COLOURS[item.colour]
  const ink = inkOf(item.colour, item.colour)
  const isFrame = kind === "frame"
  return (
    <div
      {...rest}
      className={`data-[state=hover]:opacity-25 ${kind === "text" ? "data-[state=hover]:invisible" : ""} ${PREVIEW_CLASS[kind]} ${className ?? ""}`}
      style={
        isFrame
          ? { ...style, background: "var(--landing-surface)", boxShadow: `inset 0 0 0 2px ${ink}` }
          : { ...style, background: kind === "sticky" ? fill : undefined, borderColor: ink }
      }
    >
      {isShapeKind(kind) ? <ShapeOutline item={item} /> : null}
      {isFrame ? (
        <span className={FRAME_NAME_CLASS} style={frameNameStyle(item.colour)}>
          {KINDS.frame.name}
        </span>
      ) : null}
    </div>
  )
}

// Ported from the docs site's "Sticky notes" whiteboard example (module 19619 of its bundle):
// the style toolbar that floats beside the selection and its menus. Minified names carried
// here: ee (the toolbar button class), ef, eg (the toolbar), eh, ei, ej, ek (a menu), el,
// em, en (a radio row), eo (shape), ep, eq, er (colour), es, et (stroke), eu (markers),
// ev (route), ew (more), ex, ey, ez, eA, eB (align), eD, eE, eF.
import * as DropdownMenu from "@radix-ui/react-dropdown-menu"
import { Diagram, useDelete, useDiagram, useSelection } from "diagram-ui"
import { Fragment, useRef, useState } from "react"
import type { Dispatch, KeyboardEvent, ReactNode, RefObject, SetStateAction } from "react"
import type { AlignEdge, DistributeAxis } from "../model/arrange"
import { ALIGNS, DISTRIBUTES } from "../model/arrange"
import type { Look } from "../model/connect"
import { lookKeyOf } from "../model/connect"
import { LINES, ROUTES, WEIGHTS, canHop } from "../model/connectors"
import { COLOURS, COLOUR_NAMES, KINDS, TEXT_SIZES, isShapeKind } from "../model/kinds"
import type { BoardTree } from "../model/tree"
import type {
  Colour,
  Connector,
  HopStyle,
  Item,
  LineStyle,
  LineWeight,
  MarkerKind,
  ShapeKind,
  StrokeLine,
  TextAlign,
  TextSize,
} from "../model/types"
import {
  ALIGN_ICONS,
  AlignStartVertical,
  ChevronDown,
  DISTRIBUTE_ICONS,
  Ellipsis,
  Group,
  MenuIcon,
  PencilLine,
  SHAPE_OPTIONS,
  Shapes,
  TEXT_ALIGNS,
  Trash,
  Ungroup,
} from "./icons"
import { MARKERS } from "./markers"
import { usePortalContainer } from "./portal-container"

/** A button in the dark selection toolbar (ee). */
const TOOLBAR_BUTTON =
  "grid h-8 min-w-8 place-content-center rounded-[0.375rem] px-1.5 outline-none hover:bg-[#fff]/10 focus-visible:outline-2 focus-visible:outline-[#9db8ff] aria-pressed:bg-[#fff]/18 [&>svg]:size-4"

/** The value every element shares under `pick`, or undefined when they differ (ef). */
function sameValue<T, V>(items: readonly T[], pick: (item: T) => V): V | undefined {
  return new Set(items.map(pick)).size === 1 ? items.map(pick)[0] : undefined
}

/** The one open menu of the toolbar, shared by every menu button. */
interface Menus {
  open: string | null
  setOpen: Dispatch<SetStateAction<string | null>>
  /** The element that had focus before a menu opened, to return to when it closes. */
  back: RefObject<HTMLElement | null>
  /** Called when a menu closes and no element is left to focus. */
  onLost: () => void
}

const TEXT_SIZE_LABEL = "Text size"
const TEXT_ALIGN_LABEL = "Text alignment"

/** A thin line between the toolbar's groups; hidden when it comes first (ej). */
function ToolbarGap() {
  return (
    <Diagram.SelectionToolbar.Separator className="mx-0.5 h-5 w-px bg-[#fff]/15 first:hidden" />
  )
}

/** What the connector menus write: the connector fields, and for a route also its reset. */
type ConnectorPatch = Partial<Connector>

export interface StyleToolbarProps {
  /** The item or connector whose text is being edited, if any. */
  writing: string | null
  items: Item[]
  connectors: Connector[]
  tree: BoardTree
  updateItems: (ids: string[], change: (item: Item) => Partial<Item>, label?: string) => void
  onShape: (ids: string[], kind: ShapeKind) => void
  updateConnectors: (ids: string[], patch: ConnectorPatch, label?: string) => void
  /** Remembers the picked style for the next item (the "look"). */
  onPick: (update: (look: Look) => Look) => void
  onEdit: (id: string) => void
  onEditLabel: (id: string) => void
  onGroup: () => void
  onUngroup: () => void
  onAlign: (edge: AlignEdge) => void
  onDistribute: (axis: DistributeAxis) => void
}

/** The style toolbar beside the selection: shape, colour, stroke, markers, route, text, align, group, more (eg). */
export function StyleToolbar({
  writing,
  items,
  connectors,
  tree,
  updateItems,
  onShape,
  updateConnectors,
  onPick,
  onEdit,
  onEditLabel,
  onGroup,
  onUngroup,
  onAlign,
  onDistribute,
}: StyleToolbarProps) {
  const api = useDiagram()
  const { remove } = useDelete()
  const selection = useSelection()
  const back = useRef<HTMLElement | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const menus: Menus = {
    open,
    setOpen,
    back,
    onLost: () => {
      const [first] = selection.ids
      if (first) api.focus(first, { reveal: false })
    },
  }
  const chosenItems = items.filter((item) =>
    tree.groupPath(item.id).some((id) => selection.nodes.includes(id)),
  )
  const chosenConnectors = connectors.filter((connector) => selection.edges.includes(connector.id))
  const chosenNodes = selection.nodes.filter((id) => tree.has(id))
  const chosenGroups = chosenNodes.filter((id) => tree.isGroup(id))
  if (!chosenItems.length && !chosenConnectors.length) return null
  const connectorsOnly = !chosenItems.length
  const shapesOnly =
    !chosenConnectors.length &&
    !chosenGroups.length &&
    chosenItems.every((item) => isShapeKind(item.kind))
  const framesOnly = !chosenConnectors.length && chosenItems.every((item) => item.kind === "frame")
  const textItems = chosenConnectors.length
    ? []
    : chosenItems.filter(
        (item) => item.kind !== "frame" && (item.text.trim() || item.id === writing),
      )
  const labelled = connectorsOnly
    ? chosenConnectors.filter((connector) => connector.label || connector.id === writing)
    : []
  const hasText = textItems.length + labelled.length > 0
  const textSize = sameValue<Item | Connector, TextSize>(
    [...textItems, ...labelled],
    (entry) => entry.size ?? "M",
  )
  const alignable = shapesOnly && textItems.length > 0
  const textAlign = sameValue(textItems, (item) => item.align ?? "centre")
  if ((open === TEXT_SIZE_LABEL && !hasText) || (open === TEXT_ALIGN_LABEL && !alignable)) {
    setOpen(null)
  }
  const itemIds = chosenItems.map((item) => item.id)
  const connectorIds = chosenConnectors.map((connector) => connector.id)
  // Colours every chosen item and connector, and remembers the colour for their kinds
  const pickColour = (what: string, colour: Colour) => {
    const keys = new Set<keyof Look["colour"]>(chosenItems.map((item) => lookKeyOf(item.kind)))
    if (chosenConnectors.length) keys.add("connector")
    if (colour === "white") for (const key of ["text", "connector"] as const) keys.delete(key)
    onPick((look) => ({
      ...look,
      colour: { ...look.colour, ...Object.fromEntries([...keys].map((key) => [key, colour])) },
    }))
    if (chosenItems.length) updateItems(itemIds, () => ({ colour }))
    if (chosenConnectors.length) updateConnectors(connectorIds, { colour })
    api.announce(`${what} ${COLOURS[colour].name}.`)
  }
  // A stroke of `none` is dropped when another stroke setting is picked
  const withoutNone = ({ line }: { line?: StrokeLine }) => ({
    line: line === "none" ? undefined : line,
  })
  const pickLine = (what: string, patch: { line?: LineStyle; weight?: LineWeight }) => {
    if (connectorsOnly) return pickConnector(what, patch)
    onPick((look) => ({
      ...look,
      outline: { ...look.outline, ...withoutNone(look.outline), ...patch },
    }))
    updateItems(itemIds, (item) => ({ ...withoutNone(item), ...patch }))
    api.announce(`${what}.`)
  }
  const pickConnector = (what: string, patch: ConnectorPatch, reset: ConnectorPatch = {}) => {
    onPick((look) => ({ ...look, connector: { ...look.connector, ...patch } }))
    updateConnectors(connectorIds, { ...patch, ...reset })
    api.announce(`${what}.`)
  }
  const [firstItem] = chosenItems
  const [firstConnector] = chosenConnectors
  const single = chosenItems.length + chosenConnectors.length === 1 && !chosenGroups.length
  return (
    <>
      {shapesOnly ? (
        <ShapeMenu
          menus={menus}
          shapes={chosenItems}
          onPick={(kind) => {
            onShape(itemIds, kind)
            api.announce(`Shape ${KINDS[kind].name}.`)
          }}
        />
      ) : null}
      <ToolbarGap />
      {connectorsOnly ? null : (
        <ColourMenu
          menus={menus}
          label={shapesOnly ? "Fill" : "Colour"}
          colours={[...chosenItems, ...chosenConnectors].map((entry) => entry.colour)}
          strong={framesOnly}
          onPick={(colour) => pickColour(shapesOnly ? "Fill" : "Colour", colour)}
        />
      )}
      {shapesOnly ? (
        <StrokeMenu
          menus={menus}
          strokes={chosenItems.map(
            ({ colour, stroke, line = "solid", weight = "thin" }): Stroke => ({
              colour: stroke ?? colour,
              line,
              weight,
            }),
          )}
          fill={sameValue(chosenItems, (item) => item.colour)}
          follows={chosenItems.every((item) => item.stroke === undefined)}
          onColour={(colour) => {
            const sameAsFill = chosenItems.every((item) => item.colour === colour)
            const stroke = sameAsFill ? undefined : colour
            onPick((look) => ({
              ...look,
              outline: { ...look.outline, ...withoutNone(look.outline), stroke },
            }))
            updateItems(itemIds, (item) => ({
              ...withoutNone(item),
              stroke: item.colour === colour ? undefined : colour,
            }))
            api.announce(`Stroke ${COLOURS[colour].name}${sameAsFill ? ", same as fill" : ""}.`)
          }}
          onLine={pickLine}
          onNone={() => {
            onPick((look) => ({ ...look, outline: { ...look.outline, line: "none" } }))
            updateItems(itemIds, () => ({ line: "none" }))
            api.announce("No stroke.")
          }}
        />
      ) : null}
      {connectorsOnly ? (
        <>
          <StrokeMenu
            menus={menus}
            strokes={chosenConnectors}
            onColour={(colour) => pickColour("Stroke", colour)}
            onLine={pickLine}
          />
          <ToolbarGap />
          <MarkerMenu
            menus={menus}
            end="start"
            connectors={chosenConnectors}
            onPick={pickConnector}
          />
          <RouteMenu menus={menus} connectors={chosenConnectors} onPick={pickConnector} />
          <MarkerMenu
            menus={menus}
            end="end"
            connectors={chosenConnectors}
            onPick={pickConnector}
          />
        </>
      ) : null}
      {hasText ? (
        <>
          <ToolbarGap />
          <StyleMenu
            menus={menus}
            label={TEXT_SIZE_LABEL}
            value={(textSize && TEXT_SIZES[textSize].name) ?? "mixed"}
            text
            icon={
              <span className="min-w-12 text-left">
                {textSize ? TEXT_SIZES[textSize].name : "Mixed"}
              </span>
            }
          >
            <DropdownMenu.RadioGroup value={textSize ?? ""} aria-label={TEXT_SIZE_LABEL}>
              {(Object.keys(TEXT_SIZES) as TextSize[]).map((size) => (
                <DropdownMenu.RadioItem
                  key={size}
                  value={size}
                  className={`${MENU_ITEM} data-[state=checked]:bg-[#fff]/18`}
                  onSelect={() => {
                    const ids = [...textItems, ...labelled].map((entry) => entry.id)
                    if (connectorsOnly) updateConnectors(ids, { size })
                    else updateItems(ids, () => ({ size }))
                    api.announce(`${TEXT_SIZES[size].name} text.`)
                  }}
                >
                  {TEXT_SIZES[size].name}
                </DropdownMenu.RadioItem>
              ))}
            </DropdownMenu.RadioGroup>
          </StyleMenu>
          {alignable ? (
            <StyleMenu
              menus={menus}
              label={TEXT_ALIGN_LABEL}
              value={textAlign ?? "mixed"}
              icon={TEXT_ALIGNS[textAlign ?? "centre"].icon}
            >
              <div data-row="">
                <RadioRow<TextAlign>
                  label={TEXT_ALIGN_LABEL}
                  value={textAlign}
                  options={(Object.keys(TEXT_ALIGNS) as TextAlign[]).map((align) => ({
                    value: align,
                    ...TEXT_ALIGNS[align],
                  }))}
                  onPick={(align) => {
                    updateItems(
                      textItems.map((item) => item.id),
                      () => ({ align }),
                    )
                    api.announce(`Text aligned ${align}.`)
                  }}
                />
              </div>
            </StyleMenu>
          ) : null}
        </>
      ) : null}
      {chosenNodes.length >= 2 || chosenGroups.length ? <ToolbarGap /> : null}
      {chosenNodes.length >= 2 ? (
        <>
          <AlignMenu
            menus={menus}
            count={chosenNodes.length}
            onAlign={onAlign}
            onDistribute={onDistribute}
          />
          <Diagram.SelectionToolbar.Button
            title="Group"
            aria-keyshortcuts="Control+G Meta+G"
            className={TOOLBAR_BUTTON}
            onPointerDown={() => setOpen(null)}
            onClick={onGroup}
          >
            <Group />
          </Diagram.SelectionToolbar.Button>
        </>
      ) : null}
      {chosenGroups.length ? (
        <Diagram.SelectionToolbar.Button
          title="Ungroup"
          aria-keyshortcuts="Control+Shift+G Shift+Meta+G"
          className={TOOLBAR_BUTTON}
          onPointerDown={() => setOpen(null)}
          onClick={onUngroup}
        >
          <Ungroup />
        </Diagram.SelectionToolbar.Button>
      ) : null}
      <ToolbarGap />
      <MoreMenu
        menus={menus}
        edit={
          single
            ? {
                name: firstConnector ? "Edit label" : "Edit text",
                run: () =>
                  firstConnector ? onEditLabel(firstConnector.id) : onEdit(firstItem?.id ?? ""),
              }
            : undefined
        }
        onDelete={() => remove()}
      />
    </>
  )
}

interface StyleMenuProps {
  menus: Menus
  label: string
  /** The current value, read into the button's name: "Label: value". */
  value?: string
  icon: ReactNode
  /** Whether the button shows text (named by `aria-label`) rather than an icon (named by `title`). */
  text?: boolean
  chevron?: boolean
  /** Whether a blur into this menu keeps a text editor open (`data-style-menu`). */
  styles?: boolean
  onClosed?: () => void
  children: ReactNode
}

/** One menu of the style toolbar: a toolbar button that opens a dark dropdown with an arrow (ek). */
function StyleMenu({
  menus: { open, setOpen, back, onLost },
  label,
  value,
  icon,
  text = false,
  chevron = true,
  styles = true,
  onClosed,
  children,
}: StyleMenuProps) {
  const button = useRef<HTMLButtonElement>(null)
  const [side, setSide] = useState<"top" | "bottom">("top")
  const container = usePortalContainer()
  // The menu opens on the side the toolbar sits on
  const readSide = () => {
    const toolbar = button.current?.closest('[role="toolbar"]')
    setSide(toolbar?.getAttribute("data-side") === "bottom" ? "bottom" : "top")
  }
  const name = value ? `${label}: ${value}` : label
  return (
    <DropdownMenu.Root
      modal={false}
      open={open === label}
      onOpenChange={(opened) => {
        if (opened) setOpen(label)
        else setOpen((current) => (current === label ? null : current))
      }}
    >
      <DropdownMenu.Trigger asChild>
        <Diagram.SelectionToolbar.Button
          ref={button}
          onPointerDown={() => {
            readSide()
            const active = document.activeElement
            if (!(active instanceof HTMLElement) || active.closest('[role="menu"]')) return
            back.current = active.closest('[role="toolbar"]') ? null : active
          }}
          onKeyDown={() => {
            readSide()
            back.current = null
          }}
          {...(text ? { "aria-label": name } : { title: name })}
          className={`${TOOLBAR_BUTTON} grid-flow-col items-center gap-0.5 data-[state=open]:bg-[#fff]/18`}
        >
          {icon}
          {chevron ? (
            <ChevronDown aria-hidden="true" className="size-3! opacity-70 max-sm:hidden" />
          ) : null}
        </Diagram.SelectionToolbar.Button>
      </DropdownMenu.Trigger>
      {/* TODO(port): the site portals into its <main>; here the whiteboard's own container. */}
      <DropdownMenu.Portal container={container}>
        <DropdownMenu.Content
          aria-labelledby={undefined}
          aria-label={label}
          side={side}
          sideOffset={6}
          arrowPadding={8}
          collisionPadding={8}
          onKeyDownCapture={walkMenuRows}
          onKeyDown={(event) => event.stopPropagation()}
          data-style-menu={styles ? "" : undefined}
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            const active = document.activeElement
            const previous = back.current
            // A text editor that lost focus to the menu hears the blur now, towards where focus went
            if (
              previous?.matches("textarea") &&
              active &&
              active !== document.body &&
              active !== previous
            ) {
              previous.dispatchEvent(
                new FocusEvent("focusout", { bubbles: true, relatedTarget: active }),
              )
            }
            if (!active || active === document.body) {
              const target = back.current?.isConnected ? back.current : button.current
              back.current = null
              if (target) target.focus({ preventScroll: true })
              else onLost()
            }
            onClosed?.()
          }}
          className="z-50 rounded-card border border-[#fff]/10 bg-inverse p-1 text-small text-inverse-foreground shadow-float/28"
        >
          {children}
          <DropdownMenu.Arrow width={12} height={6} className="fill-inverse" />
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}

/** Arrow keys walk a menu's `data-row` rows of radio items: left and right along a row, up and down to the nearest item of the next row (el). */
export function walkMenuRows(event: KeyboardEvent<HTMLElement>) {
  const rows = [...event.currentTarget.querySelectorAll("[data-row]")].map((row) => [
    ...row.querySelectorAll<HTMLElement>('[role="menuitemradio"]:not([data-disabled])'),
  ])
  if (!rows.length || !/^Arrow/.test(event.key)) return
  event.preventDefault()
  event.stopPropagation()
  const all = rows.flat()
  const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : -1
  const index = all.indexOf(document.activeElement as HTMLElement)
  const current = all[index]
  if (!current) return all.at(step === 1 ? 0 : -1)?.focus()
  if (event.key === "ArrowLeft" || event.key === "ArrowRight" || rows.length === 1) {
    return all[(index + step + all.length) % all.length]?.focus()
  }
  const rowIndex = rows.findIndex((row) => row.includes(current))
  const centreOf = (element: HTMLElement) => element.offsetLeft + element.offsetWidth / 2
  const distance = (element: HTMLElement) => Math.abs(centreOf(element) - centreOf(current))
  const nextRow = rows[(rowIndex + step + rows.length) % rows.length] ?? []
  nextRow
    .reduce(
      (best, element) => (distance(element) < distance(best) ? element : best),
      nextRow[0] ?? current,
    )
    .focus()
}

const ROW = "flex items-center gap-0.5"

interface RadioOption<V extends string> {
  value: V
  name: string
  icon: ReactNode
}

interface RadioRowProps<V extends string> {
  label: string
  value: V | undefined
  options: RadioOption<V>[]
  disabled?: boolean
  /** Whether the menu stays open after a pick. */
  stay?: boolean
  onPick: (value: V) => void
}

/** A row of icon radio items (en). */
function RadioRow<V extends string>({
  label,
  value,
  options,
  disabled,
  stay = false,
  onPick,
}: RadioRowProps<V>) {
  return (
    <DropdownMenu.RadioGroup value={value ?? ""} aria-label={label} className={ROW}>
      {options.map(({ value: option, name, icon }) => (
        <DropdownMenu.RadioItem
          key={option}
          value={option}
          title={name}
          textValue={name}
          disabled={disabled}
          className={`${TOOLBAR_BUTTON} cursor-default select-none data-disabled:pointer-events-none data-disabled:opacity-30 data-[state=checked]:bg-[#fff]/18`}
          onSelect={(event) => {
            if (stay) event.preventDefault()
            onPick(option)
          }}
        >
          {icon}
        </DropdownMenu.RadioItem>
      ))}
    </DropdownMenu.RadioGroup>
  )
}

/** The shape menu: the eight shapes in a row (eo). */
function ShapeMenu({
  menus,
  shapes,
  onPick,
}: {
  menus: Menus
  shapes: Item[]
  onPick: (kind: ShapeKind) => void
}) {
  const kind = sameValue(shapes, (shape) => shape.kind)
  return (
    <StyleMenu
      menus={menus}
      label="Shape"
      value={(kind && KINDS[kind].name) ?? "mixed"}
      icon={SHAPE_OPTIONS.find(({ value }) => value === kind)?.icon ?? <Shapes />}
    >
      <div data-row="">
        <RadioRow<ShapeKind>
          label="Shape"
          value={kind !== undefined && isShapeKind(kind) ? kind : undefined}
          options={SHAPE_OPTIONS}
          onPick={onPick}
        />
      </div>
    </StyleMenu>
  )
}

/** The first two distinct colours of a list (ep). */
const twoColours = (colours: Colour[]) => [...new Set(colours)].slice(0, 2)

/** A round swatch split between up to two colours (eq); `strong` shows the bar colour instead of the fill. */
function ColourSwatch({ colours, strong = false }: { colours: Colour[]; strong?: boolean }) {
  const [first = "black", second = first] = colours
  const paint = (colour: Colour) => (strong ? COLOURS[colour].bar : COLOURS[colour].fill)
  return (
    <span
      className="size-4 rounded-full border border-[#fff]/25"
      style={{ background: `linear-gradient(135deg, ${paint(first)} 50%, ${paint(second)} 50%)` }}
    />
  )
}

/** The fill or colour menu: the eight colours in a row (er). */
function ColourMenu({
  menus,
  label,
  colours,
  strong,
  onPick,
}: {
  menus: Menus
  label: string
  colours: Colour[]
  strong?: boolean
  onPick: (colour: Colour) => void
}) {
  const colour = sameValue(colours, (value) => value)
  return (
    <StyleMenu
      menus={menus}
      label={label}
      value={(colour && COLOURS[colour].name) ?? "mixed"}
      icon={<ColourSwatch colours={twoColours(colours)} strong={strong} />}
    >
      <div data-row="">
        <RadioRow<Colour>
          label={label}
          value={colour}
          options={COLOUR_NAMES.map((value) => ({
            value,
            name: COLOURS[value].name,
            icon: <ColourSwatch colours={[value]} strong={strong} />,
          }))}
          onPick={onPick}
        />
      </div>
    </StyleMenu>
  )
}

/** A stroke as the stroke menu reads it: its colour, style and width. */
export interface Stroke {
  colour: Colour
  line: StrokeLine
  weight: LineWeight
}

/** A ring swatch drawn in up to two stroke colours and a line style (es); black and white get a pale halo. */
function StrokeSwatch({
  colours,
  line = "solid",
  fill,
}: {
  colours: Colour[]
  line?: LineStyle
  fill?: Colour
}) {
  const [first = "black", second = first] = colours
  const width = line === "solid" ? 3 : 2.75
  const half = (d: string, colour: Colour) => (
    <>
      {colour === "black" || colour === "white" ? (
        <path pathLength={30} d={d} strokeWidth={width + 1.25} className="stroke-[#fff]/45" />
      ) : null}
      <path
        pathLength={30}
        d={d}
        style={{ stroke: (colour === fill && COLOURS[colour].outline) || COLOURS[colour].bar }}
      />
    </>
  )
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      fill="none"
      strokeWidth={width}
      strokeLinecap={line === "dotted" ? "round" : undefined}
      strokeDasharray={{ solid: undefined, dashed: "6.5 3.5", dotted: "0.1 7.4" }[line]}
      className="overflow-visible"
    >
      {half("M8 1.5A6.5 6.5 0 0 1 8 14.5", second)}
      {half("M8 14.5A6.5 6.5 0 0 1 8 1.5", first)}
    </svg>
  )
}

interface StrokeMenuProps {
  menus: Menus
  strokes: Stroke[]
  /** The shapes' shared fill, when the strokes belong to shapes. */
  fill?: Colour
  /** Whether every stroke follows its shape's fill. */
  follows?: boolean
  onColour: (colour: Colour) => void
  onLine: (what: string, patch: { line?: LineStyle; weight?: LineWeight }) => void
  /** Removes the stroke; only shapes have it. */
  onNone?: () => void
}

/** The stroke menu: width and style on one row, colour on the next (et). */
function StrokeMenu({
  menus,
  strokes,
  fill,
  follows = false,
  onColour,
  onLine,
  onNone,
}: StrokeMenuProps) {
  const drawn = strokes.filter((stroke) => stroke.line !== "none")
  const colours = drawn.map((stroke) => stroke.colour)
  const colour = sameValue(colours, (value) => value)
  const line = sameValue(strokes, (stroke) => stroke.line)
  const weight = sameValue(drawn, (stroke) => stroke.weight)
  const value =
    line === "none"
      ? NO_STROKE.name
      : [
          (colour && COLOURS[colour].name) ?? "mixed",
          ...(follows ? ["same as fill"] : []),
          line ? LINES[line].name.toLowerCase() : "mixed styles",
          weight ? WEIGHTS[weight].name.toLowerCase() : "mixed widths",
        ].join(", ")
  return (
    <StyleMenu
      menus={menus}
      label="Stroke"
      value={value}
      icon={
        line === "none" ? (
          NO_STROKE.icon
        ) : (
          <StrokeSwatch colours={twoColours(colours)} line={line} fill={fill} />
        )
      }
    >
      <div data-row="" className={ROW}>
        <RadioRow<LineWeight>
          label="Width"
          value={weight}
          options={(Object.keys(WEIGHTS) as LineWeight[]).map((value) => ({
            value,
            name: WEIGHTS[value].name,
            icon: (
              <MenuIcon strokeWidth={{ thin: 1.5, medium: 3.5, thick: 6 }[value]}>
                <path d="M3 12H21" />
              </MenuIcon>
            ),
          }))}
          stay
          onPick={(value) => onLine(`${WEIGHTS[value].name} line`, { weight: value })}
        />
        <DropdownMenu.Separator className={MENU_BAR} />
        <RadioRow<StrokeLine>
          label="Style"
          value={line}
          options={onNone ? [NO_STROKE, ...LINE_OPTIONS] : LINE_OPTIONS}
          stay
          onPick={(value) =>
            value === "none" ? onNone?.() : onLine(`${LINES[value].name} line`, { line: value })
          }
        />
      </div>
      <DropdownMenu.Separator className={MENU_RULE} />
      <div data-row="">
        <RadioRow<Colour>
          label="Colour"
          value={colour}
          options={COLOUR_NAMES.map((value) => ({
            value,
            name: `${COLOURS[value].name}${value === fill ? ", same as fill" : ""}`,
            icon: <StrokeSwatch colours={[value]} fill={fill} />,
          }))}
          stay
          onPick={onColour}
        />
      </div>
    </StyleMenu>
  )
}

/** The start or end marker menu of the chosen connectors (eu). */
function MarkerMenu({
  menus,
  end,
  connectors,
  onPick,
}: {
  menus: Menus
  end: "start" | "end"
  connectors: Connector[]
  onPick: (what: string, patch: ConnectorPatch) => void
}) {
  const label = end === "start" ? "Start marker" : "End marker"
  const marker = sameValue(connectors, (connector) => connector[end])
  const iconOf = (kind: MarkerKind, faded = false) => (
    <MenuIcon className={`${end === "start" ? "-scale-x-100" : ""} ${faded ? "opacity-40" : ""}`}>
      {MARKERS[kind].icon}
    </MenuIcon>
  )
  return (
    <StyleMenu
      menus={menus}
      label={label}
      value={(marker && MARKERS[marker].name) ?? "mixed"}
      icon={iconOf(marker ?? "arrow", !marker)}
    >
      <div data-row="">
        <RadioRow<MarkerKind>
          label={label}
          value={marker}
          options={(Object.keys(MARKERS) as MarkerKind[]).map((kind) => ({
            value: kind,
            name: MARKERS[kind].name,
            icon: iconOf(kind),
          }))}
          onPick={(kind) => onPick(`${label} ${MARKERS[kind].name}`, { [end]: kind })}
        />
      </div>
    </StyleMenu>
  )
}

/** The route menu: curved, straight or elbow, and the hops where routes cross (ev). */
function RouteMenu({
  menus,
  connectors,
  onPick,
}: {
  menus: Menus
  connectors: Connector[]
  onPick: (what: string, patch: ConnectorPatch, reset?: ConnectorPatch) => void
}) {
  const route = sameValue(connectors, (connector) => connector.route)
  const hops = connectors.some(canHop)
  return (
    <StyleMenu
      menus={menus}
      label="Route"
      value={(route && ROUTES[route].name) ?? "mixed"}
      icon={
        <MenuIcon className={route ? "" : "opacity-40"}>
          <path d={ROUTES[route ?? "elbow"].icon} />
        </MenuIcon>
      }
    >
      <div data-row="" className={ROW}>
        <RadioRow<Connector["route"]>
          label="Route"
          value={route}
          options={(Object.keys(ROUTES) as Connector["route"][]).map((value) => ({
            value,
            name: ROUTES[value].name,
            icon: (
              <MenuIcon>
                <path d={ROUTES[value].icon} />
              </MenuIcon>
            ),
          }))}
          stay
          onPick={(value) =>
            onPick(`${ROUTES[value].name} route`, { route: value }, { bend: 0, points: undefined })
          }
        />
        <DropdownMenu.Separator className={MENU_BAR} />
        <RadioRow<HopStyle>
          label="Crossings"
          value={sameValue(connectors, (connector) => connector.hop)}
          options={HOP_OPTIONS}
          disabled={!hops}
          stay
          onPick={(value) =>
            onPick(HOP_OPTIONS.find((option) => option.value === value)?.name ?? "", { hop: value })
          }
        />
      </div>
    </StyleMenu>
  )
}

/** The "More" menu: edit the text or label, and delete (ew); the action runs once the menu has closed. */
function MoreMenu({
  menus,
  edit,
  onDelete,
}: {
  menus: Menus
  edit?: { name: string; run: () => void }
  onDelete: () => void
}) {
  const pending = useRef<(() => void) | null>(null)
  const defer = (action: () => void) => () => {
    pending.current = action
  }
  return (
    <StyleMenu
      menus={menus}
      label="More"
      styles={false}
      chevron={false}
      icon={<Ellipsis />}
      onClosed={() => {
        const action = pending.current
        pending.current = null
        action?.()
      }}
    >
      {edit ? (
        <DropdownMenu.Item
          aria-keyshortcuts="F2"
          className={`${MENU_ITEM} min-w-40`}
          onSelect={defer(edit.run)}
        >
          <PencilLine />
          {edit.name}
          <KeyHint>F2</KeyHint>
        </DropdownMenu.Item>
      ) : null}
      <DropdownMenu.Item
        aria-keyshortcuts="Delete Backspace"
        className={`${MENU_ITEM} min-w-40`}
        onSelect={defer(onDelete)}
      >
        <Trash />
        Delete
        <KeyHint>⌫</KeyHint>
      </DropdownMenu.Item>
    </StyleMenu>
  )
}

/** The keys shown at the right of a menu item (ex). */
const KeyHint = ({ children }: { children: ReactNode }) => (
  <span aria-hidden="true" className="ml-auto text-inverse-muted">
    {children}
  </span>
)

/** A row of a dark menu (ey). */
const MENU_ITEM =
  "flex cursor-default items-center gap-2 rounded-[0.375rem] px-2 py-1.5 outline-none select-none data-highlighted:bg-[#fff]/10 data-disabled:opacity-40 [&>svg]:size-4"
/** A horizontal rule between menu groups (ez). */
const MENU_RULE = "mx-1 my-1 h-px bg-[#fff]/15"
/** A vertical bar between two radio rows (eA). */
const MENU_BAR = "mx-0.5 h-5 w-px bg-[#fff]/15"

/** The align menu: six alignments, then the two distributions (eB). */
function AlignMenu({
  menus,
  count,
  onAlign,
  onDistribute,
}: {
  menus: Menus
  count: number
  onAlign: (edge: AlignEdge) => void
  onDistribute: (axis: DistributeAxis) => void
}) {
  return (
    <StyleMenu menus={menus} label="Align" icon={<AlignStartVertical />}>
      {(Object.keys(ALIGNS) as AlignEdge[]).map((edge) => (
        <Fragment key={edge}>
          {edge === "top" ? <DropdownMenu.Separator className={MENU_RULE} /> : null}
          <DropdownMenu.Item
            className={`${MENU_ITEM} min-w-[12.5rem]`}
            onSelect={() => onAlign(edge)}
          >
            {ALIGN_ICONS[edge]}
            {ALIGNS[edge].name}
          </DropdownMenu.Item>
        </Fragment>
      ))}
      <DropdownMenu.Separator className={MENU_RULE} />
      {(Object.keys(DISTRIBUTES) as DistributeAxis[]).map((axis) => (
        <DropdownMenu.Item
          key={axis}
          disabled={count < 3}
          className={MENU_ITEM}
          onSelect={() => onDistribute(axis)}
        >
          {DISTRIBUTE_ICONS[axis]}
          {DISTRIBUTES[axis].name}
        </DropdownMenu.Item>
      ))}
    </StyleMenu>
  )
}

/** The "no stroke" option of the style row (eD). */
const NO_STROKE: RadioOption<StrokeLine> = {
  value: "none",
  name: "None",
  icon: (
    <MenuIcon>
      <path d="M12 3A9 9 0 0 1 12 21A9 9 0 0 1 12 3ZM5.6 18.4L18.4 5.6" />
    </MenuIcon>
  ),
}

/** The solid, dashed and dotted options (eE). */
const LINE_OPTIONS: RadioOption<StrokeLine>[] = [
  {
    value: "solid",
    name: LINES.solid.name,
    icon: (
      <MenuIcon>
        <path d="M2 12H22" />
      </MenuIcon>
    ),
  },
  {
    value: "dashed",
    name: LINES.dashed.name,
    icon: (
      <MenuIcon strokeLinecap="butt" strokeDasharray="5 2.5">
        <path d="M2 12H22" />
      </MenuIcon>
    ),
  },
  {
    value: "dotted",
    name: LINES.dotted.name,
    icon: (
      <MenuIcon strokeWidth={3} strokeDasharray="0.1 6">
        <path d="M3 12H21.1" />
      </MenuIcon>
    ),
  },
]

/** How a route crosses another: no hops, arcs or gaps (eF). */
const HOP_OPTIONS: RadioOption<HopStyle>[] = [
  {
    value: "none",
    name: "No hops",
    icon: (
      <MenuIcon>
        <path d="M12 3V21" opacity={0.45} />
        <path d="M2 12H22" />
      </MenuIcon>
    ),
  },
  {
    value: "arc",
    name: "Arc hops",
    icon: (
      <MenuIcon>
        <path d="M12 3V4M12 13V21" opacity={0.45} />
        <path d="M2 13H6.5A5.5 5.5 0 0 1 17.5 13H22" />
      </MenuIcon>
    ),
  },
  {
    value: "gap",
    name: "Gap hops",
    icon: (
      <MenuIcon>
        <path d="M12 3V21" opacity={0.45} />
        <path d="M2 12H7M17 12H22" />
      </MenuIcon>
    ),
  },
]

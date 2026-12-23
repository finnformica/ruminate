// Ported from the docs site's "Sticky notes" example (module 19619 of its
// bundle): the editor itself, `cA` in the chunk, with its viewport wrapper
// (`cw`), the chrome contexts (`ct`, `cu`) and the memoised render (`cv`).
// Everything the board does when you point, draw, type or press a key starts
// here; the model files hold the arithmetic, the ui files the parts.
import { Diagram, useDiagram, useSelection, useViewportListener } from "diagram-ui"
import { isPoint } from "diagram-ui"
import { pointerWithin } from "diagram-ui/collisions"
import { alignmentGuides, snapToGrid, snapToPoints } from "diagram-ui/modifiers"
import { simplifyWaypoints } from "diagram-ui/paths"
import type {
  Anchor as LibraryAnchor,
  CollisionDetection,
  ConnectModifier,
  ConnectRequest,
  DragContext,
  DragModifier,
  DrawStartEvent,
  EdgeMoveRequest,
  NodeChange,
  Point,
  Rect,
  ResizeContext,
  ResizeModifier,
  Viewport,
} from "diagram-ui"
import {
  createContext,
  memo,
  use,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react"
import { flushSync } from "react-dom"
import {
  ALIGNS,
  ARRANGE_STEPS,
  DISTRIBUTES,
  alignOffsets,
  arrangeItems,
  distributeOffsets,
  moveItems,
  type AlignEdge,
  type ArrangeStep,
  type DistributeAxis,
} from "./model/arrange"
import { PASTE_OFFSET, copySelection, pasteBoard, type Clip } from "./model/clipboard"
import {
  DEFAULT_LOOK,
  axisLockDrag,
  changeKind,
  connectorLookOf,
  defaultBox,
  drawBox,
  fitResize,
  lookKeyOf,
  nearItem,
  placeBeside,
  placeConnectedItem,
  proportionalResize,
  type Look,
} from "./model/connect"
import {
  CONNECTOR_DEFAULTS,
  bendOf,
  connectorStyle,
  frameOfConnector,
  newConnector,
  pathOf,
} from "./model/connectors"
import {
  applyDrop,
  applyEdgeMoves,
  moveConnectorPoints,
  removeFromBoard,
  resizeItems,
} from "./model/drop"
import type { History } from "./model/history"
import {
  GRID,
  KINDS,
  boundsUnion,
  isShapeKind,
  newItem,
  rectContains,
  rectShift,
  rectsOverlap,
  roundPoint,
  sidesOf,
  snapPoint,
  snapTo,
} from "./model/kinds"
import {
  absolutePositionOf,
  canWrap,
  dissolveGroup,
  frameBoxAround,
  groupItems,
  groupLabelOf,
  groupRefusal,
  openAfter,
  openPathOf,
  pruneGroups,
  shiftRoutedPoints,
  topClosedOf,
  treeOf,
} from "./model/tree"
import { EMPTY_BOARD } from "./model/seed"
import type { Anchor, Board, Connector, Item, ItemKind, ShapeKind } from "./model/types"
import { EXAMPLE_ROOT } from "./ui/classes"
import {
  ConnectorEdge,
  DrawingArrow,
  EXTENSION_CLASS,
  ROUND_HANDLE_CLASS,
  isViewportBusy,
  type DrawingArrowHandle,
} from "./ui/connector-edge"
import { useHistoryKeys } from "./ui/history-buttons"
import {
  AllHandles,
  DOT_SLACK,
  GroupNode,
  HANDLE_VAR,
  ItemNode,
  ItemPreview,
  ON_DOT_CLASS,
} from "./ui/item-node"
import { WhiteboardMenu, isEmptyBoard, type WhiteboardSettings } from "./ui/main-menu"
import { MARKERS } from "./ui/markers"
import { usePortalContainer } from "./ui/portal-container"
import { StyleToolbar } from "./ui/selection-toolbar"
import { useOpenShortcuts } from "./ui/shortcuts-help"
import {
  STANDALONE_SHORTCUTS,
  TOOL_KEYS,
  TOOL_SHORTCUTS,
  ToolsBar,
  isDrawTool,
  type Tool,
} from "./ui/tools-toolbar"
import { ViewBar, ZOOM_LIMITS, zoomToFit, zoomToPercent, zoomToSelection } from "./ui/view-toolbar"

// ---- The chrome around the viewport (`ct`, `cu`, `cv`, `cw`)

/** What the frame gives the viewport: its state, the setter and the screen insets. */
export interface ViewportChrome {
  viewport: Viewport
  onViewportChange: (viewport: Viewport) => void
  insets: { top: number; right: number; bottom: number; left: number }
}

export const ChromeContext = createContext<ViewportChrome | null>(null)
export const ViewportChangeContext = createContext<(viewport: Viewport) => void>(() => {})

/** Renders `render(view)` once per `view`, so the frame's resizes don't re-render the board. */
export const MemoRender = memo(function MemoRender({
  view,
  render,
}: {
  view: Viewport
  render: (view: Viewport) => ReactNode
}) {
  return render(view)
})

type ViewportProps = React.ComponentProps<typeof Diagram.Viewport>

/** `Diagram.Viewport` with the frame's chrome spread in. */
function ChromedViewport(props: ViewportProps) {
  return <Diagram.Viewport {...use(ChromeContext)} {...props} />
}

// ---- Settings and small helpers

/** The board's view settings as they start (`cB`). */
const DEFAULT_SETTINGS: WhiteboardSettings = { grid: true, snap: true, reduceMotion: false }

/** The zoom levels the dots background keys off (`bA`). */
const ZOOM_LEVELS = { far: 0, middle: 0.3, near: 0.6 }

/** The dots background: three grids that fade in as you zoom (`bB`). */
const DOTS = {
  variant: "dots" as const,
  steps: [
    { gap: GRID, fadeIn: [0.5, 0.6] as [number, number] },
    {
      gap: 2 * GRID,
      fadeIn: [0.25, 0.3] as [number, number],
      className: "opacity-[calc((0.6-var(--diagram-zoom,1))*20)] in-data-[zoom-level=near]:hidden",
    },
    {
      gap: 4 * GRID,
      fadeIn: [0, 0.1] as [number, number],
      className:
        "opacity-[calc((0.3-var(--diagram-zoom,1))*40)] in-data-[zoom-level=middle]:hidden in-data-[zoom-level=near]:hidden",
    },
  ],
  className:
    "text-[#000] opacity-16 dark:text-[#fff] dark:opacity-11 [&_circle]:[r:clamp(1px,calc(var(--diagram-zoom,1)*1px),4px)]",
}

/** Subscribes to the system's reduced-motion preference (`bv`). */
function subscribeReducedMotion(onChange: () => void) {
  const query = window.matchMedia("(prefers-reduced-motion: reduce)")
  query.addEventListener("change", onChange)
  return () => query.removeEventListener("change", onChange)
}
const readsReducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches
const serverReducedMotion = () => false

/** The default arrow's length when added with a click or a key (`cO`), and the drag that counts as drawing one (`cP`). */
const ARROW_LENGTH = 160
const ARROW_DRAG = 8

/** Snap modifiers: to the grid, or to whole pixels when snapping is off (`cg`–`cm`). */
const snapGrid = snapToGrid({ size: GRID })
const snapPixel = snapToGrid({ size: 1 })
/** A snap that leaves keyboard moves alone, for drags and resizes alike (`ch`, `cj`). */
function unlessKeyboard(modifier: DragModifier & ResizeModifier): DragModifier & ResizeModifier {
  const wrapped = (input: NodeChange[] | Rect, context: DragContext | ResizeContext) =>
    context.reason === "keyboard"
      ? input
      : (
          modifier as (
            input: NodeChange[] | Rect,
            context: DragContext | ResizeContext,
          ) => NodeChange[] | Rect
        )(input, context)
  return wrapped as DragModifier & ResizeModifier
}
const snapGridUnlessKeys = unlessKeyboard(snapGrid)
const snapPixelUnlessKeys = unlessKeyboard(snapPixel)
const guides = alignmentGuides()
const GRID_DRAG_MODIFIERS: DragModifier[] = [snapGridUnlessKeys, guides, axisLockDrag]
const PIXEL_DRAG_MODIFIERS: DragModifier[] = [snapPixelUnlessKeys, guides, axisLockDrag]

/** Connect modifiers: snap to the four sides, or to a shape's own sides (`cp`, `cq`, `cr`). */
const SNAP_OPTIONS = { threshold: 12 }
const snapToRectSides = snapToPoints(sidesOf("rect"), SNAP_OPTIONS)
const SNAP_TO_SIDES: Partial<Record<ItemKind, ConnectModifier>> = Object.fromEntries(
  (["diamond", "triangle", "star", "cylinder", "heart"] as const).map((kind) => [
    kind,
    snapToPoints([...sidesOf(kind)], SNAP_OPTIONS),
  ]),
)

/** Drops land where the dragged item's centre is, not where the pointer is (`cs`). */
const centreCollision: CollisionDetection = (input) =>
  pointerWithin({
    ...input,
    pointer: {
      x: input.dragged.x + input.dragged.width / 2,
      y: input.dragged.y + input.dragged.height / 2,
    },
  })

/** The selection toolbar's gap above a selection with dots, and its lift over a frame's name (`cU`, `cV`). */
const DOT_CLEAR = "calc(clamp(8px, calc(13px * var(--zoom)), 16px) * 1.8 - 4px)"
const LIFT = "max(calc(var(--tab-above) * var(--zoom) * 1px), calc(var(--dots) * var(--dot-clear)))"

const CLIP_KEYS: Record<string, "copy" | "cut" | "paste"> = { c: "copy", x: "cut", v: "paste" }

/** The viewport's box in diagram coordinates (the inner fn of `au`). */
function viewportBox(element: HTMLElement | null, api: ReturnType<typeof useDiagram>): Rect | null {
  if (!element) return null
  const { left, top, right, bottom } = element.getBoundingClientRect()
  const start = api.screenToDiagram({ x: left, y: top })
  const end = api.screenToDiagram({ x: right, y: bottom })
  return { x: start.x, y: start.y, width: end.x - start.x, height: end.y - start.y }
}

/** The landing page's "Zero dependencies" note, aimed at its install button (the inner fn of the viewport ref). */
function landingInstallNote(
  viewport: HTMLElement,
  view: Viewport,
): { items: Item[]; connectors: Connector[] } {
  // TODO(port): the target `[data-landing-target="install"]` is the docs site's own element and
  // never exists in Ruminate, so this adds nothing; kept as the chunk has it.
  const target = document.querySelector('[data-landing-target="install"]')
  if (!window.matchMedia("(width >= 64rem)").matches || !target)
    return { items: [], connectors: [] }
  const origin = (() => {
    const example = viewport.closest(".landing-example")
    if (!example) return viewport.getBoundingClientRect()
    const box = example.getBoundingClientRect()
    let left = box.left
    let top = box.top
    for (
      let element: HTMLElement | null = viewport;
      element && element !== example;
      element = element.offsetParent as HTMLElement | null
    ) {
      left += element.offsetLeft
      top += element.offsetTop
    }
    return { left, top }
  })()
  const button = target.getBoundingClientRect()
  const screenX = button.left + 0.55 * button.width
  const screenY = button.bottom + 12
  const at = {
    x: Math.round((screenX - origin.left - view.x) / view.zoom),
    y: Math.round((screenY - origin.top - view.y) / view.zoom),
  }
  const note = newItem("install-note", "text", at.x + 56, at.y + 84, "Zero dependencies", "black", {
    size: "M",
    fit: "both",
  })
  return {
    items: [note],
    connectors: [
      newConnector("to-install", note.id, at, {
        route: "straight",
        bend: 0.18,
        fromAnchor: { x: 0.5, y: 0 },
      }),
    ],
  }
}

/** Which key combination asks for a z-order step (the inner fn of `a_`). */
function arrangeStepOf(event: ReactKeyboardEvent): ArrangeStep | undefined {
  if (
    !(event.metaKey || event.ctrlKey) ||
    (event.ctrlKey && event.altKey && !event.metaKey) ||
    (event.target as Element).closest("input, textarea, [contenteditable]")
  )
    return
  const far = event.shiftKey || event.altKey
  let side: "left" | "right" | undefined
  if (event.key === "]" || event.key === "}") side = "right"
  else if (event.key === "[" || event.key === "{") side = "left"
  else if (event.metaKey && event.altKey && event.code === "BracketRight") side = "right"
  else if (event.metaKey && event.altKey && event.code === "BracketLeft") side = "left"
  if (side === "right") return far ? "front" : "forward"
  if (side === "left") return far ? "back" : "backward"
  return undefined
}

/** Which clipboard action a key combination asks for (the inner fn of `onKeyDown`). */
function clipActionOf(event: ReactKeyboardEvent): "copy" | "cut" | "paste" | undefined {
  if (
    !(event.metaKey || event.ctrlKey) ||
    event.shiftKey ||
    event.altKey ||
    (event.target as Element).closest("input, textarea, [contenteditable]")
  )
    return
  const key = /^[a-z]$/i.test(event.key)
    ? event.key.toLowerCase()
    : event.code.slice(3).toLowerCase()
  return CLIP_KEYS[key]
}

/** Runs `pick` with the tool a plain letter key names (the inner fn at the end of `onKeyDown`). */
function toolKey(event: ReactKeyboardEvent, pick: (tool: Tool) => void) {
  if (
    event.defaultPrevented ||
    event.repeat ||
    event.ctrlKey ||
    event.metaKey ||
    event.altKey ||
    event.shiftKey ||
    (event.target as Element).closest('input, textarea, [contenteditable="true"]')
  )
    return
  const tool = TOOL_KEYS[event.key.toLowerCase()]
  if (tool !== undefined) {
    event.preventDefault()
    pick(tool)
  }
}

/** The one message the standalone board overrides in the library's shortcut help (`eZ`). */
const STANDALONE_MESSAGES = { shortcuts: { zoom: "Zoom in, zoom out, zoom to 100%" } }
export { STANDALONE_MESSAGES }

/**
 * The library's anchor as the board stores it: the two fractions. The chunk stores the request's
 * anchor as it comes; the library's connect modifiers only ever produce numbers.
 */
function boardAnchor(anchor: LibraryAnchor | undefined): Anchor | undefined {
  return anchor && typeof anchor.x === "number" && typeof anchor.y === "number"
    ? { x: anchor.x, y: anchor.y }
    : undefined
}
/** A connect request with its anchors as the board stores them. */
function boardEnds(request: ConnectRequest) {
  return {
    from: request.from,
    to: request.to,
    ...(request.fromAnchor ? { fromAnchor: boardAnchor(request.fromAnchor) } : {}),
    ...(request.toAnchor ? { toAnchor: boardAnchor(request.toAnchor) } : {}),
  }
}
// LIBRARY GAP: packages/diagram-ui/src/types.ts:124 `EdgeMoveRequest` omits the `delta` and
// `reason` that packages/diagram-ui/src/editor/edge-move.ts passes to `onEdgeMove`; the chunk
// reads both.
type EdgeMoveDetails = EdgeMoveRequest & { delta: Point; reason: "pointer" | "keyboard" }

// ---- The editor

export interface WhiteboardEditorProps {
  /** The frame's first view, for the landing note. */
  view: Viewport
  select: (ids: string[]) => void
  standalone: boolean
  history: History<Board>
  /** The group whose members are selectable, or null. */
  open: string | null
  setOpen: (id: string | null) => void
}

export function WhiteboardEditor({
  view,
  select,
  standalone,
  history: rawHistory,
  open,
  setOpen,
}: WhiteboardEditorProps) {
  const api = useDiagram()
  const onViewportChange = use(ViewportChangeContext)
  const history: History<Board> = {
    ...rawHistory,
    undo() {
      setOpen(null)
      flushSync(() => rawHistory.undo())
      refocus()
    },
    redo() {
      setOpen(null)
      flushSync(() => rawHistory.redo())
      refocus()
    },
  }
  const { items, connectors } = history.present
  const tree = treeOf(history.present)

  // After undo or redo, put focus back on something that still exists (`H`).
  function refocus() {
    let active = document.activeElement
    if (active === document.body) {
      const survivor = [...selectedNodes, ...selectedEdges].find((id) => api.getBounds(id))
      if (survivor) api.focus(survivor, { reveal: false })
      else viewportRef.current?.focus({ preventScroll: true })
      active = document.activeElement
    }
    if (!(active instanceof HTMLElement) || !active.matches("[data-diagram-node]")) return
    let outermost: Element | null = null
    for (
      let group = active.parentElement?.closest("[data-diagram-group]");
      group;
      group = group.parentElement?.closest("[data-diagram-group]") ?? null
    )
      outermost = group
    const id = (outermost as HTMLElement | null)?.dataset.id
    if (id) api.focus(id, { reveal: false })
  }

  const commit = history.commit
  const { undo, redo, onKeyDown: historyKeys } = useHistoryKeys(history)
  const [editing, setEditing] = useState<string | null>(null)
  const [labelling, setLabelling] = useState<string | null>(null)
  const [tool, setTool] = useState<Tool>("select")
  const [shape, setShape] = useState<ShapeKind>("rect")
  const [settings, setSettings] = useState<WhiteboardSettings>(DEFAULT_SETTINGS)
  const unit = settings.snap ? GRID : 1
  const systemReduces = useSyncExternalStore(
    subscribeReducedMotion,
    readsReducedMotion,
    serverReducedMotion,
  )
  const openShortcuts = useOpenShortcuts()
  const [look, setLook] = useState<Look>(DEFAULT_LOOK)
  const counter = useRef(1)
  const installed = useRef(false)
  const viewportRef = useRef<HTMLDivElement | null>(null)
  const drawingArrow = useRef<DrawingArrowHandle | null>(null)
  const spaceHeld = useRef(false)
  const byId = new Map(items.map((item) => [item.id, item]))
  const { nodes: selectedNodes, edges: selectedEdges } = useSelection()
  const container = usePortalContainer()

  // How far a selected frame's name tab rises above the selection's top (`al`).
  const tabAbove = (() => {
    const kinds = new Map(items.map((item) => [item.id, item.kind]))
    const topOf = (id: string, depth = 0): number =>
      kinds.has(id)
        ? (absoluteTopOf(id) ?? Infinity)
        : depth > 16
          ? Infinity
          : Math.min(...tree.children(id).map((child) => topOf(child, depth + 1)))
    const frames = selectedNodes.filter((id) => kinds.get(id) === "frame")
    return frames.length
      ? Math.max(
          0,
          Math.min(...selectedNodes.map((id) => topOf(id))) -
            (Math.min(...frames.map((id) => topOf(id))) - 40),
        )
      : 0
  })()
  function absoluteTopOf(id: string): number | undefined {
    const at = absolutePositionOfItem(id)
    return at?.y
  }
  function absolutePositionOfItem(id: string) {
    return absolutePositionOf(id, history.present) ?? undefined
  }
  // One non-frame item alone: the toolbar keeps clear of its connect dots (`am`).
  const dotsShown =
    selectedNodes.length === 1 &&
    selectedEdges.length === 0 &&
    history.present.items.some((item) => item.id === selectedNodes[0] && item.kind !== "frame")
  const toolbarRef = useRef<HTMLDivElement | null>(null)
  useViewportListener((viewport) =>
    toolbarRef.current?.style.setProperty("--zoom", String(viewport.zoom)),
  )

  const updateItems = (
    ids: string[],
    change: (item: Item) => Partial<Item>,
    label = "style change",
  ) =>
    commit(label, (board) => ({
      ...board,
      items: board.items.map((item) =>
        ids.includes(item.id) ? { ...item, ...change(item) } : item,
      ),
    }))
  const updateConnectors = (ids: string[], patch: Partial<Connector>, label = "style change") =>
    commit(label, (board) => ({
      ...board,
      connectors: board.connectors.map((connector) =>
        ids.includes(connector.id) ? { ...connector, ...patch } : connector,
      ),
    }))

  const clip = useRef<Clip | null>(null)
  const [canPaste, setCanPaste] = useState(false)

  // Copy or cut the selection (`at`).
  const clipSelection = (action: "copy" | "cut") => {
    const nodeIds = selectedNodes.filter((id) => tree.has(id))
    const edgeIds = selectedEdges.filter((id) => connectors.some((c) => c.id === id))
    if (
      (!nodeIds.length && !edgeIds.length) ||
      (action === "cut" && isViewportBusy(viewportRef.current))
    )
      return
    const board = history.present
    const copy = copySelection(board, nodeIds, { x: 0, y: 0 }, () => "", edgeIds)
    if (!copy.items.length && !copy.connectors.length)
      return api.announce(`Select its items too to ${action} a connector between them.`)
    const boxes = [...nodeIds, ...edgeIds].flatMap((id) => api.getBounds(id) ?? [])
    clip.current = {
      board,
      ids: nodeIds,
      arrows: edgeIds,
      box: boxes.length ? boundsUnion(boxes) : null,
      pastes: +(action !== "cut"),
    }
    setCanPaste(true)
    const count = nodeIds.length + edgeIds.length
    if (action === "copy") return api.announce(count === 1 ? "Copied." : `Copied ${count} items.`)
    commit("cut", removeIds(nodeIds, edgeIds))
    reopenAfter(removeIds(nodeIds, edgeIds)(board))
    select([])
    api.announce(count === 1 ? "Cut." : `Cut ${count} items.`)
  }

  // Paste the clipboard, offset each time, or into view when it would land off screen (`au`).
  const paste = () => {
    const held = clip.current
    if (!held) return api.announce("Nothing to paste. Copy something first.")
    if (isViewportBusy(viewportRef.current)) return
    const step = PASTE_OFFSET * held.pastes
    let offset: Point = { x: step, y: step }
    const visible = viewportBox(viewportRef.current, api)
    if (held.box && visible && !rectsOverlap(rectShift(held.box, offset), visible))
      offset = {
        x: Math.round(visible.x + visible.width / 2 - (held.box.x + held.box.width / 2)),
        y: Math.round(visible.y + visible.height / 2 - (held.box.y + held.box.height / 2)),
      }
    held.pastes += 1
    const pasted = pasteBoard(held, history.present, offset, () => `new-copy-${counter.current++}`)
    if (!pasted.items.length && !pasted.connectors.length)
      return api.announce("Nothing to paste: its items are gone.")
    commit("paste", (board) => ({
      items: [...board.items, ...pasted.items],
      connectors: [...board.connectors, ...pasted.connectors],
      groups: [...board.groups, ...pasted.groups],
    }))
    const ids = [...held.ids, ...held.arrows].flatMap((id) => {
      const name = pasted.names.get(id)
      return name !== undefined && pasted.made.has(name) ? [name] : []
    })
    select(ids)
    api.announce(ids.length === 1 ? "Pasted." : `Pasted ${ids.length} items.`)
  }

  // Add a free arrow between two points, or from a point to an item (`av`).
  const addArrow = (from: Point, to: Point | string) => {
    const arrow = newConnector(
      `new-arrow-${counter.current++}`,
      roundPoint(from),
      isPoint(to) ? roundPoint(to) : to,
      connectorLookOf(look, true),
    )
    commit("arrow", (board) => ({ ...board, connectors: [...board.connectors, arrow] }))
    setTool("select")
    select([arrow.id])
    api.focus(arrow.id, { reveal: false })
    api.announce("Arrow added. Press M to move it, C or Shift+C to move an end.")
  }
  // A draw that starts while Space is held is a pan (`aw`).
  const onDrawStart = (event: DrawStartEvent) => {
    if (spaceHeld.current) event.preventDefault()
  }
  // The ends of an arrow drawn from `from` to `to`, snapped, or null for a drag too short (`ax`).
  const arrowEnds = (from: Point, to: Point) => {
    if (Math.hypot(to.x - from.x, to.y - from.y) < ARROW_DRAG) return null
    const start = snapPoint(from, unit)
    const end = itemAt(to) ?? snapPoint(to, unit)
    return isPoint(end) && end.x === start.x && end.y === start.y ? null : { from: start, to: end }
  }
  // The item under a point: the topmost non-frame, else the topmost frame whose border it is near (`ay`).
  const itemAt = (point: Point): string | null =>
    nearItem(items, point, 8 / api.getViewport().zoom, (id) => api.getBounds(id))
  // Add an arrow in view, from the keyboard or the tools bar (`az`).
  const addArrowInView = () => {
    const visible = api.getVisibleBounds()
    const share = !standalone && window.innerWidth >= 1024 ? 0.7 : 0.5
    const stagger = (counter.current % 5) * 24
    const x = snapTo(visible.x + visible.width * share + stagger, unit)
    const y = snapTo(visible.y + 0.45 * visible.height + stagger, unit)
    addArrow({ x: x - ARROW_LENGTH / 2, y }, { x: x + ARROW_LENGTH / 2, y })
  }
  // Writes the ends the editor moved with the nodes onto the connectors (`aA`).
  const withEdgeMoves = (moves: EdgeMoveRequest[]) => (board: Board) => applyEdgeMoves(board, moves)

  const [anchorItemId, setAnchorItemId] = useState<string | null>(null)
  const anchorItem = anchorItemId ? byId.get(anchorItemId) : undefined
  const anchorPreview = useRef<HTMLDivElement | null>(null)
  const anchorOrigin = useRef<Point | null>(null)
  const drawPreview = useRef<HTMLDivElement | null>(null)
  const clearAnchor = () => {
    anchorOrigin.current = null
    if (anchorPreview.current) delete anchorPreview.current.dataset.side
  }
  const beginLabel = (id: string) => {
    select([id])
    setLabelling(id)
  }
  const previewConnector: Connector = { ...CONNECTOR_DEFAULTS, ...connectorLookOf(look, false) }

  // Save a connector's label (the inner fn of `onLabelSave`).
  const saveLabel = (id: string, text: string, focusBack: boolean) => {
    setLabelling(null)
    if (focusBack) api.focus(id, { reveal: false })
    const before = connectors.find((c) => c.id === id)?.label
    const label = text.trim() || undefined
    if (label === before) return
    if (!label) {
      updateConnectors([id], { label, labelAt: undefined, labelSide: undefined }, "label delete")
      api.announce("Label removed.")
      return
    }
    updateConnectors([id], { label }, before ? "label edit" : "label")
    api.announce(before ? `Label ${label}.` : `Label ${label} added.`)
  }
  const renderConnector = (connector: Connector) => (
    <ConnectorEdge
      key={connector.id}
      connector={connector}
      byId={byId}
      labelling={labelling === connector.id}
      onLabel={() => beginLabel(connector.id)}
      onLabelSave={(text, focusBack) => saveLabel(connector.id, text, focusBack)}
      onLabelCancel={() => {
        setLabelling(null)
        api.focus(connector.id, { reveal: false })
      }}
      onLabelMove={({ at, side }) =>
        updateConnectors(
          [connector.id],
          { labelAt: Math.round(1000 * at) / 1000, labelSide: side === "on" ? undefined : side },
          "label move",
        )
      }
    />
  )
  // Removes nodes (with their descendants) and edges from a board (`aL`).
  const removeIds = (nodeIds: string[], edgeIds: string[]) => (board: Board) =>
    removeFromBoard(board, nodeIds, edgeIds)
  // Keeps the open group open only while it still exists (`aM`).
  const reopenAfter = (board: Board) => {
    const next = openAfter(tree, open, board.groups)
    if (next !== open) setOpen(next)
  }
  // Why the selection can't be grouped, or undefined (`aN`).
  const groupBlocker = () =>
    groupRefusal(
      selectedNodes.filter((id) => tree.has(id)),
      tree,
      byId,
    )
  // Group the selection (`aO`).
  const group = () => {
    const blocker = groupBlocker()
    if (blocker) return api.announce(blocker)
    const ids = selectedNodes.filter((id) => tree.has(id))
    const groupId = `new-group-${counter.current++}`
    const change = (board: Board): Board => ({ ...board, ...groupItems(board, ids, groupId) })
    commit("group", change)
    reopenAfter(change(history.present))
    select([groupId])
    api.focus(groupId, { reveal: false })
    api.announce(`Grouped ${ids.length} items.`)
  }
  // Bring forward, send backward, to front or to back (`aP`).
  const arrange = (step: ArrangeStep) => {
    const ids = selectedNodes.filter((id) => tree.has(id))
    if (!ids.length || isViewportBusy(viewportRef.current)) return
    if (!arrangeItems(history.present, ids, step)) return api.announce(ARRANGE_STEPS[step].none)
    const active = document.activeElement
    const activeId = active instanceof HTMLElement ? active.dataset.id : undefined
    flushSync(() =>
      commit(ARRANGE_STEPS[step].step, (board) => ({
        ...board,
        items: arrangeItems(board, ids, step) ?? board.items,
      })),
    )
    if (
      activeId &&
      active?.matches("[data-diagram-node], [data-diagram-edge]") &&
      document.activeElement !== active
    )
      api.focus(activeId, { reveal: false })
    api.announce(ARRANGE_STEPS[step].done)
  }
  // The boxes of the selected nodes that no selected ancestor moves already (`aQ`).
  const topBoxes = () => {
    const ids = selectedNodes.filter((id) => tree.has(id))
    const hasSelectedAncestor = (id: string) => {
      for (let parent = tree.up.get(id), depth = 0; parent !== undefined && depth < 32; depth++) {
        if (ids.includes(parent)) return true
        parent = tree.up.get(parent)
      }
      return false
    }
    const boxes = new Map<string, Rect>()
    for (const id of ids) {
      const bounds = api.getBounds(id)
      if (bounds && !hasSelectedAncestor(id)) boxes.set(id, bounds)
    }
    return boxes
  }
  // Moves items by per-id offsets, routed points along (`aR`).
  const applyOffsets = (offsets: Map<string, Point>, label: string, done: string) => {
    if (![...offsets.values()].some((offset) => offset.x || offset.y))
      return api.announce("Already in place.")
    commit(label, (board) =>
      shiftRoutedPoints(board, { ...board, items: moveItems(board, offsets) }),
    )
    api.announce(done)
  }
  const align = (edge: AlignEdge) => {
    const boxes = topBoxes()
    if (boxes.size < 2) return api.announce("Select two or more items to align.")
    applyOffsets(
      alignOffsets(boxes, edge, unit),
      ALIGNS[edge].name.toLowerCase(),
      `${ALIGNS[edge].done}.`,
    )
  }
  const distribute = (axis: DistributeAxis) => {
    const boxes = topBoxes()
    if (boxes.size < 3) return api.announce("Select three or more items to distribute.")
    applyOffsets(
      distributeOffsets(boxes, axis, unit),
      DISTRIBUTES[axis].name.toLowerCase(),
      `${DISTRIBUTES[axis].done}.`,
    )
  }
  // Ungroup the selected groups (`aU`).
  const ungroup = () => {
    const groups = selectedNodes.filter((id) => tree.isGroup(id))
    if (groups.length === 0) return api.announce("Select a group to ungroup.")
    const members = groups.flatMap((id) => tree.children(id))
    const change = (board: Board): Board => ({
      ...board,
      ...groups.reduce<{ items: Item[]; groups: Board["groups"] }>(
        (nodes, id) => dissolveGroupOf(nodes, id),
        board,
      ),
    })
    commit("ungroup", change)
    reopenAfter(change(history.present))
    select(members)
    const [first] = members
    if (first) api.focus(first, { reveal: false })
    api.announce("Ungrouped.")
  }
  // Add an item of `kind` in `box`, inside the frame under its corner (`aV`).
  const addItem = (kind: ItemKind, box: Rect, drawn = false) => {
    const frame =
      kind === "frame"
        ? undefined
        : items.findLast(
            (item) =>
              item.kind === "frame" && rectContains(item, box.x + unit / 2, box.y + unit / 2),
          )
    const item = newItem(
      `new-${kind}-${counter.current++}`,
      kind,
      box.x - (frame?.x ?? 0),
      box.y - (frame?.y ?? 0),
      kind === "frame" ? "Frame" : "",
      look.colour[lookKeyOf(kind)],
      {
        width: box.width,
        height: box.height,
        parent: frame?.id,
        ...(kind === "sticky" ? { author: "You", size: "S" } : {}),
        ...(kind === "text" ? { fit: drawn ? "height" : "both" } : {}),
        ...(isShapeKind(kind) ? look.outline : {}),
      },
    )
    commit(`add of ${KINDS[kind].name.toLowerCase()}`, (board) => ({
      ...board,
      items: [...board.items, item],
    }))
    setTool("select")
    setOpen(null)
    select([item.id])
    setEditing(item.id)
    api.announce(`${KINDS[kind].name} added. Type its text, then press Escape.`)
  }
  // Pick a tool and say how to use it (`aW`).
  const pickTool = (next: Tool) => {
    if (isDrawTool(next)) {
      setTool(next)
      if (isShapeKind(next)) setShape(next)
      api.announce(
        `${KINDS[next].name}: click on the board to add one, or drag to draw it. Escape cancels.`,
      )
      return
    }
    setTool(next)
    if (next === "arrow")
      api.announce(
        "Arrow: drag on the board to draw an arrow, or from an item to connect it; a click adds one. From the keyboard, press Shift+X to add an arrow, or C on an item. Escape cancels.",
      )
  }
  // Resize: snap, guides, the kind's minimum size, Shift keeps the proportions (`aX`).
  const resizeModifiers: ResizeModifier[] = [
    settings.snap ? snapGridUnlessKeys : snapPixelUnlessKeys,
    alignmentGuides(),
    (box, context) =>
      context.ids.length === 1 && byId.get(context.ids[0] ?? "")?.kind === "text"
        ? { ...box, width: Math.max(32, box.width) }
        : { ...box, ...fitResize(box, context, unit) },
    (box, context) =>
      context.ids.length === 1 && byId.get(context.ids[0] ?? "")?.kind === "text"
        ? box
        : proportionalResize(box, context),
  ]
  const openPath = new Set(openPathOf(tree, open))
  // Whether an item or group can be selected: its parent group is open, or it has none (`aZ`).
  const isActive = (id: string) => {
    const parent = tree.up.get(id)
    return !tree.isGroup(parent) || openPath.has(parent ?? "")
  }
  // Save an item's text; an emptied text item goes away (the inner fn of `onSave`).
  const saveText = (id: string, text: string) => {
    setEditing(null)
    const item = byId.get(id)
    if (item?.kind === "text" && !text.trim()) {
      const remove = (board: Board): Board => ({
        ...board,
        ...pruneGroups({ items: board.items.filter((i) => i.id !== id), groups: board.groups }),
      })
      if (item.text) commit("delete", remove)
      else history.withdraw(remove, (board) => !board.items.some((i) => i.id === id))
      select([])
      api.announce("Empty text removed.")
      return
    }
    if (item?.text !== text) updateItems([id], () => ({ text }), "text edit")
  }
  // Render a node of the tree: a group with its members, a frame with its members and connectors, or an item (`a$`).
  const renderNode = (id: string): ReactNode => {
    if (tree.isGroup(id)) {
      return (
        <GroupNode
          key={id}
          id={id}
          label={groupLabelOf(tree, byId, id)}
          active={isActive(id)}
          open={openPath.has(id)}
        >
          {tree.children(id).map(renderNode)}
        </GroupNode>
      )
    }
    const item = byId.get(id)
    if (!item) return null
    return (
      <ItemNode
        key={item.id}
        item={item}
        active={isActive(item.id)}
        editing={editing === item.id}
        onEdit={() => setEditing(item.id)}
        onSave={(text) => saveText(item.id, text)}
        onDone={() => api.focus(item.id, { reveal: false })}
        alone={selectedNodes.length === 1 && selectedNodes[0] === item.id && !selectedEdges.length}
      >
        {item.kind === "frame" ? tree.children(item.id).map(renderNode) : null}
        {item.kind === "frame" ? (
          <Diagram.Edges>
            {connectors
              .filter((connector) => frameOfConnector(connector, tree) === item.id)
              .map(renderConnector)}
          </Diagram.Edges>
        ) : null}
      </ItemNode>
    )
  }
  // Keys the toolbar and the board share: group, ungroup, arrange, undo, redo (`a_`).
  const onCommandKey = (event: ReactKeyboardEvent) => {
    if (event.defaultPrevented) return
    if (
      (event.metaKey || event.ctrlKey) &&
      !event.altKey &&
      event.key.toLowerCase() === "g" &&
      !(event.target as Element).closest("input, textarea, [contenteditable]")
    ) {
      event.preventDefault()
      if (event.shiftKey) ungroup()
      else group()
      return
    }
    const step = arrangeStepOf(event)
    if (step) {
      event.preventDefault()
      arrange(step)
      return
    }
    historyKeys(event)
  }
  // Duplicate the selection in place, offset (the inner fn of Mod+D).
  const duplicate = () => {
    const nodeIds = selectedNodes.filter((id) => tree.has(id))
    const edgeIds = selectedEdges.filter((id) => connectors.some((c) => c.id === id))
    if (!nodeIds.length && !edgeIds.length) return
    const copy = copySelection(
      history.present,
      nodeIds,
      { x: PASTE_OFFSET, y: PASTE_OFFSET },
      () => `new-copy-${counter.current++}`,
      edgeIds,
    )
    if (!copy.items.length && !copy.connectors.length)
      return api.announce("Select its items too to duplicate a connector between them.")
    commit("duplicate", (board) => ({
      items: [...board.items, ...copy.items],
      connectors: [...board.connectors, ...copy.connectors],
      groups: [...board.groups, ...copy.groups],
    }))
    const ids = [...nodeIds, ...edgeIds].flatMap((id) => copy.names.get(id) ?? [])
    select(ids)
    api.announce(ids.length === 1 ? "Duplicated." : `Duplicated ${ids.length} items.`)
  }
  // Wrap the selection in a new frame (the `wrap` action).
  const wrap = () => {
    const ids = selectedNodes.filter((id) => tree.has(id))
    const boxes = ids.flatMap((id) => api.getBounds(id) ?? [])
    if (!canWrap(ids, tree, byId) || !boxes.length) return
    const frameId = `new-frame-${counter.current++}`
    const { x, y, width, height } = frameBoxAround(boundsUnion(boxes))
    const frame = newItem(frameId, "frame", x, y, "Frame", look.colour.frame, { width, height })
    const reparent = <T extends { id: string; parent?: string }>(node: T): T =>
      ids.includes(node.id) ? { ...node, parent: frameId } : node
    commit("wrap in a frame", (board) => ({
      ...board,
      items: [
        ...moveItems(board, new Map(ids.map((id) => [id, { x: -x, y: -y }]))).map(reparent),
        frame,
      ],
      groups: board.groups.map(reparent),
    }))
    setOpen(null)
    select([frameId])
    api.focus(frameId, { reveal: false })
    api.announce(
      ids.length === 1 ? "Wrapped in a frame." : `Wrapped ${ids.length} items in a frame.`,
    )
  }
  // Connect from an item to empty space: add an item there and link it (the inner fn of `onConnect`).
  const connectToNewItem = (
    request: ConnectRequest,
    placed: NonNullable<ReturnType<typeof placeConnectedItem>>,
  ) => {
    const { source, at, side } = placed
    const frame = items.findLast(
      (item) => item.kind === "frame" && rectContains(item, at.x + unit / 2, at.y + unit / 2),
    )
    const kind = source.kind
    const item = newItem(
      `new-${kind}-${counter.current++}`,
      kind,
      at.x - (frame?.x ?? 0),
      at.y - (frame?.y ?? 0),
      "",
      source.colour,
      {
        width: source.width,
        height: source.height,
        size: source.size,
        align: source.align,
        stroke: source.stroke,
        line: source.line,
        weight: source.weight,
        parent: frame?.id,
        ...(kind === "sticky" ? { author: "You" } : {}),
      },
    )
    const link = newConnector(`new-link-${counter.current++}`, request.from, item.id, {
      ...connectorLookOf(look, false),
      ...boardEnds(request),
      to: item.id,
      toAnchor: sidesOf(kind)[side],
    })
    commit(`add of ${KINDS[kind].name.toLowerCase()}`, (board) => ({
      ...board,
      items: [...board.items, item],
      connectors: [...board.connectors, link],
    }))
    setOpen(null)
    select([item.id])
    setEditing(item.id)
    api.announce(`${KINDS[kind].name} added and connected. Type its text, then press Escape.`)
  }

  const drawToolActive = isDrawTool(tool)

  return (
    <Diagram.Editor
      dragModifiers={settings.snap ? GRID_DRAG_MODIFIERS : PIXEL_DRAG_MODIFIERS}
      copyOnDrag={(event) => event.altKey}
      onNodesDragEnd={(changes, { dropTarget, edges, copy, reason, ids }) => {
        if (copy) {
          if (changes.length === 0) return
          const [first] = changes
          const original = first ? byId.get(first.id) : undefined
          const offset =
            first && original
              ? { x: first.x - original.x, y: first.y - original.y }
              : { x: 0, y: 0 }
          const copied = copySelection(
            history.present,
            ids,
            offset,
            () => `new-copy-${counter.current++}`,
          )
          const rename = <T extends { id: string }>(change: T): T => ({
            ...change,
            id: copied.names.get(change.id) ?? change.id,
          })
          const target =
            dropTarget?.kind === "node"
              ? { ...dropTarget, relativeChanges: dropTarget.relativeChanges.map(rename) }
              : dropTarget
          const newIds = ids.map((id) => copied.names.get(id) ?? id)
          commit("duplicate", (board) => ({
            ...applyDrop(
              {
                items: [...board.items, ...copied.items],
                groups: [...board.groups, ...copied.groups],
              },
              changes.map(rename),
              target,
              newIds,
              (id) => api.getBounds(id),
            ),
            connectors: [...board.connectors, ...copied.connectors],
          }))
          select(newIds)
          const [focus] = newIds
          if (focus) api.focus(focus, { reveal: false })
          api.announce(newIds.length === 1 ? "Duplicated." : `Duplicated ${newIds.length} items.`)
          return
        }
        if (changes.length !== 0)
          commit(
            "move",
            (board) =>
              shiftRoutedPoints(board, {
                ...withEdgeMoves(edges)(board),
                ...applyDrop(board, changes, dropTarget, ids, (id) => api.getBounds(id)),
              }),
            reason === "keyboard" ? `keys:${ids.join()}` : undefined,
          )
      }}
      onNodeResizeEnd={(changes) => {
        if (changes.length === 0) return
        commit("resize", (board) => resizeItems(board, changes))
      }}
      resizeModifiers={resizeModifiers}
      connectModifiers={[
        (end, context) => {
          if (
            end.kind !== "node" ||
            (context.end === "from" && context.edgeId === undefined && !end.anchor)
          )
            return end
          const kind = byId.get(end.target)?.kind
          return ((kind && SNAP_TO_SIDES[kind]) ?? snapToRectSides)(end, context)
        },
        (end, context) => {
          if (end.kind !== "point" || context.reason === "keyboard") return end
          const { other } = context
          const placed =
            context.edgeId === undefined && tool !== "arrow" && other?.kind === "node"
              ? placeConnectedItem(
                  { ...other, from: other.target, to: end.target },
                  history.present,
                  unit,
                )
              : null
          return { ...end, target: placed?.end ?? snapPoint(end.target, unit) }
        },
      ]}
      onConnect={(request) => {
        const placed = tool === "arrow" ? null : placeConnectedItem(request, history.present, unit)
        if (placed) return connectToNewItem(request, placed)
        commit("connector", (board) => ({
          ...board,
          connectors: [
            ...board.connectors,
            newConnector(`new-link-${counter.current++}`, request.from, request.to, {
              ...connectorLookOf(look, false),
              ...boardEnds(request),
            }),
          ],
        }))
        setTool((current) => (current === "arrow" ? "select" : current))
      }}
      onReconnect={({ edgeId, end, target, anchor, points }) => {
        const elbow = connectors.find((c) => c.id === edgeId)?.route === "elbow"
        updateConnectors(
          [edgeId],
          {
            [end]: target,
            [`${end}Anchor`]: anchor,
            ...(elbow ? { points } : {}),
          } as Partial<Connector>,
          "reconnect",
        )
      }}
      onEdgeMove={(request) => {
        const details = request as EdgeMoveDetails
        commit(
          "connector move",
          (board) => withEdgeMoves([request])(moveConnectorPoints(board, details)),
          details.reason === "keyboard" ? `keys:${details.edgeId}` : undefined,
        )
      }}
      canConnect={({ from, to, target, anchor, pointer }) => {
        if ([from, to, target].some((end) => !isPoint(end) && tree.isGroup(end))) return false
        const item = isPoint(target) ? undefined : byId.get(target)
        return (
          item?.kind !== "frame" ||
          !pointer ||
          (anchor !== undefined && [anchor.x, anchor.y].some((value) => value === 0 || value === 1))
        )
      }}
      onDelete={({ nodeIds, edgeIds }) => {
        commit("delete", removeIds(nodeIds, edgeIds))
        reopenAfter(removeIds(nodeIds, edgeIds)(history.present))
        select([])
      }}
      onEdgePathChange={(request) => {
        const { edgeId, path } = request
        if (path.type !== "smoothStep")
          return updateConnectors([edgeId], { bend: bendOf(path) }, "bend")
        if (!path.points?.length) {
          updateConnectors([edgeId], { points: undefined }, "route reset")
          return api.announce("Route reset. It routes itself again.")
        }
        const simplified = simplifyWaypoints(request, { tolerance: 8 })
        const points =
          simplified.type === "smoothStep" ? (simplified.points ?? []).map(roundPoint) : []
        updateConnectors([edgeId], { points: points.length ? points : undefined }, "path change")
      }}
      collisionDetection={centreCollision}
      canDrop={({ dragged, target }) =>
        byId.get(target)?.kind === "frame" && dragged.every((id) => byId.get(id)?.kind !== "frame")
      }
    >
      {/* The chunk's own wrapper: it only listens, in the capture phase, around the focusable
          viewport; the viewport itself is the interactive element. */}
      {/* eslint-disable-next-line jsx-a11y/no-static-element-interactions */}
      <div
        className="contents"
        data-reduce-motion={settings.reduceMotion ? "" : undefined}
        onPointerDownCapture={(event: ReactPointerEvent<HTMLDivElement>) => {
          clearAnchor()
          const handle = (event.target as Element).closest("[data-diagram-connect-handle]")
          const id = handle?.closest("[data-diagram-node]")?.getAttribute("data-id")
          const item = id ? byId.get(id) : undefined
          const bounds = id ? api.getBounds(id) : null
          if (
            !handle ||
            !id ||
            !item ||
            !bounds ||
            tool === "arrow" ||
            (item.kind !== "sticky" && !isShapeKind(item.kind))
          )
            return
          const side = sidesOf(item.kind)[Number(handle.getAttribute("data-dot"))]
          if (side) {
            anchorOrigin.current = {
              x: bounds.x + bounds.width * side.x,
              y: bounds.y + bounds.height * side.y,
            }
            if (anchorItemId !== id) setAnchorItemId(id)
          }
        }}
        onPointerMoveCapture={(event: ReactPointerEvent<HTMLDivElement>) => {
          // Over a connect dot, edges give the dot the pointer.
          const viewport = viewportRef.current
          if (viewport && !event.buttons) {
            const onDot = [...viewport.querySelectorAll("[data-dot]")].some((dot) => {
              const { left, right, top, bottom } = dot.getBoundingClientRect()
              const { clientX, clientY } = event
              return (
                clientX >= left - DOT_SLACK &&
                clientX <= right + DOT_SLACK &&
                clientY >= top - DOT_SLACK &&
                clientY <= bottom + DOT_SLACK
              )
            })
            if (onDot) viewport.dataset.onDot = ""
            else delete viewport.dataset.onDot
          }
          // While connecting from a dot, the ghost of the item follows the pointer to the side it would land on.
          const origin = anchorOrigin.current
          const ghost = anchorPreview.current
          if (origin && ghost && anchorItem) {
            const { side } = placeBesideItem(
              anchorItem,
              origin,
              api.screenToDiagram({ x: event.clientX, y: event.clientY }),
            )
            ghost.dataset.side = String(side)
            const { x, y } = sidesOf(anchorItem.kind)[side] ?? { x: 0.5, y: 0.5 }
            ghost.style.translate = `${-100 * x}% ${-100 * y}%`
          }
          // The draw preview sits on the grid point nearest the pointer.
          const preview = drawPreview.current
          if (preview && !event.buttons) {
            const at = api.screenToDiagram({ x: event.clientX, y: event.clientY })
            const snapped = snapPoint(at, unit)
            preview.style.setProperty("--to-grid-x", `${snapped.x - at.x}px`)
            preview.style.setProperty("--to-grid-y", `${snapped.y - at.y}px`)
          }
        }}
        onPointerUpCapture={clearAnchor}
        onPointerCancelCapture={clearAnchor}
        onKeyUp={(event) => {
          if (event.key === " ") spaceHeld.current = false
        }}
        onBlur={() => {
          spaceHeld.current = false
        }}
        onKeyDown={(event) => {
          if (event.key === " ") spaceHeld.current = true
          const handled = event.defaultPrevented
          if (
            !handled &&
            (event.metaKey || event.ctrlKey) &&
            !event.altKey &&
            !event.shiftKey &&
            event.key.toLowerCase() === "d" &&
            !(event.target as Element).closest("input, textarea, [contenteditable]")
          ) {
            event.preventDefault()
            duplicate()
            return
          }
          const clipAction = handled ? undefined : clipActionOf(event)
          if (clipAction) {
            event.preventDefault()
            if (clipAction === "paste") paste()
            else clipSelection(clipAction)
            return
          }
          onCommandKey(event)
          if (
            !event.defaultPrevented &&
            !event.repeat &&
            event.shiftKey &&
            !event.ctrlKey &&
            !event.metaKey &&
            !event.altKey &&
            event.key.toLowerCase() === "x" &&
            !(event.target as Element).closest('input, textarea, [contenteditable="true"]') &&
            !isViewportBusy(viewportRef.current)
          ) {
            event.preventDefault()
            addArrowInView()
            return
          }
          if (event.key === "Escape" && tool !== "select" && tool !== "hand") setTool("select")
          else toolKey(event, pickTool)
        }}
      >
        <ChromedViewport
          minZoom={ZOOM_LIMITS.min}
          maxZoom={ZOOM_LIMITS.max}
          zoomLevels={ZOOM_LEVELS}
          panOn={["empty", "middle", "space"]}
          shortcuts={standalone ? STANDALONE_SHORTCUTS : TOOL_SHORTCUTS}
          ref={(element) => {
            viewportRef.current = element
            if (!element || installed.current) return
            installed.current = true
            if (standalone) return
            const note = landingInstallNote(element, view)
            history.settle((board) => ({
              ...board,
              items: [...board.items, ...note.items],
              connectors: [...board.connectors, ...note.connectors],
            }))
          }}
          aria-label={standalone ? "Whiteboard" : "Whiteboard: using diagram-ui"}
          onKeyDown={(event) => {
            if (standalone) {
              if (
                !event.defaultPrevented &&
                event.key === "0" &&
                (event.metaKey || event.ctrlKey) &&
                !event.altKey &&
                !event.shiftKey
              ) {
                event.preventDefault()
                zoomToPercent(api, 100)
              }
              if (
                !event.defaultPrevented &&
                event.shiftKey &&
                !event.metaKey &&
                !event.ctrlKey &&
                !event.altKey &&
                (event.code === "Digit1" || event.code === "Digit2") &&
                !(event.target as Element).closest("input, textarea, [contenteditable]")
              ) {
                event.preventDefault()
                if (event.code === "Digit1") zoomToFit(api)
                else zoomToSelection(api, [...selectedNodes, ...selectedEdges])
              }
            }
            // Enter on a closed group opens it.
            if (
              event.defaultPrevented ||
              event.key !== "Enter" ||
              event.metaKey ||
              event.ctrlKey ||
              event.altKey ||
              event.shiftKey
            )
              return
            const target = event.target as HTMLElement
            const viewport = event.currentTarget
            if (
              !target.matches("[data-diagram-node]") ||
              viewport.matches("[data-connecting]") ||
              viewport.querySelector("[data-dragging], [data-resizing]")
            )
              return
            const id = target.dataset.id ?? ""
            if (tree.isGroup(id) && !openPath.has(id)) flushSync(() => setOpen(id))
          }}
          onDoubleClick={(event) => {
            const id = (event.target as Element).closest<HTMLElement>("[data-diagram-node]")
              ?.dataset.id
            if (!id || !tree.has(id)) return
            const top = topClosedOf(tree, open, id)
            if (top === id || !tree.isGroup(top)) return
            const inside = topClosedOf(tree, top, id)
            setOpen(top)
            select([inside])
            api.focus(inside, { reveal: false })
          }}
          data-tool={drawToolActive && tool !== "text" ? "draw" : tool}
          className={`${EXAMPLE_ROOT} ${HANDLE_VAR} data-connecting:cursor-crosshair data-[tool=arrow]:cursor-crosshair data-[tool=draw]:cursor-crosshair data-[tool=hand]:cursor-grab data-[tool=text]:cursor-text ${ON_DOT_CLASS}`}
        >
          {settings.grid ? <Diagram.Background {...DOTS} /> : null}
          <Diagram.Nodes>{tree.children(undefined).map(renderNode)}</Diagram.Nodes>
          <Diagram.Edges>
            {connectors
              .filter((connector) => !frameOfConnector(connector, tree))
              .map(renderConnector)}
            <DrawingArrow ref={drawingArrow} look={look} />
          </Diagram.Edges>
          <Diagram.SelectionBox
            mode={(item) => (byId.get(item.id)?.kind === "frame" ? "contain" : "intersect")}
            onBoxStart={(event) => {
              if (tool !== "select") event.preventDefault()
            }}
            className="rounded-[0.125rem] border border-board-blue bg-board-blue/8"
          />
          <Diagram.SelectionBounds
            className={`${HANDLE_VAR} outline-2 outline-solid outline-board-blue in-data-[tool=arrow]:hidden`}
          >
            <AllHandles />
          </Diagram.SelectionBounds>
          {tool === "arrow" ? (
            <Diagram.DrawLayer
              drawOn="empty"
              fromCenter={false}
              onDrawStart={onDrawStart}
              onDrawMove={({ from, to }) => {
                const ends = arrowEnds(from, to)
                if (ends) drawingArrow.current?.draw(ends.from, ends.to)
                else drawingArrow.current?.clear()
                return undefined
              }}
              onDrawEnd={({ from, to, moved }) => {
                drawingArrow.current?.clear()
                const ends = moved ? arrowEnds(from, to) : null
                if (ends) return addArrow(ends.from, ends.to)
                const start = snapPoint(from, unit)
                addArrow(start, { x: start.x + ARROW_LENGTH, y: start.y })
              }}
              onDrawCancel={() => drawingArrow.current?.clear()}
            />
          ) : null}
          {drawToolActive ? (
            <Diagram.DrawLayer
              className={tool === "text" ? "cursor-text" : "cursor-crosshair"}
              onDrawStart={onDrawStart}
              onDrawMove={({ from, to, originalEvent, fromCenter }) =>
                drawBox(tool, from, to, {
                  square: originalEvent.shiftKey,
                  centred: fromCenter,
                  unit,
                })
              }
              onDrawEnd={({ from, box, moved }) =>
                addItem(tool, moved ? box : defaultBox(tool, from, unit), moved)
              }
            >
              <Diagram.DrawPreview
                asChild
                ref={drawPreview}
                className="data-[state=hover]:translate-x-(--to-grid-x) data-[state=hover]:translate-y-(--to-grid-y)"
                style={{ width: KINDS[tool].width, height: KINDS[tool].height }}
              >
                <ItemPreview
                  item={{
                    ...KINDS[tool],
                    kind: tool,
                    colour: look.colour[lookKeyOf(tool)],
                    ...(isShapeKind(tool) ? look.outline : {}),
                  }}
                />
              </Diagram.DrawPreview>
            </Diagram.DrawLayer>
          ) : null}
          <Diagram.AlignmentGuides className="text-board-guide stroke-1" />
          <Diagram.ConnectionPreview
            path={pathOf(previewConnector)}
            markerStart={MARKERS[previewConnector.start].spec?.[previewConnector.weight]}
            markerEnd={MARKERS[previewConnector.end].spec?.[previewConnector.weight]}
            style={connectorStyle(previewConnector)}
          />
          <Diagram.ConnectionPreviewExtension className={EXTENSION_CLASS} />
          <Diagram.AnchorIndicator className={`group ${ROUND_HANDLE_CLASS}`}>
            {anchorItem ? (
              <ItemPreview
                ref={anchorPreview}
                item={anchorItem}
                aria-hidden
                className="absolute top-1/2 left-1/2 hidden opacity-50 group-data-[state=free]:data-[side]:block"
                style={{ width: anchorItem.width, height: anchorItem.height }}
              />
            ) : null}
          </Diagram.AnchorIndicator>
          <Diagram.SelectionToolbar.Portal container={container}>
            <Diagram.SelectionToolbar.Root
              data-landing-toolbar={standalone ? undefined : ""}
              collisionBoundary={container}
              aria-label="Style"
              onKeyDown={onCommandKey}
              side="top"
              sideOffset={14}
              ref={(element) => {
                toolbarRef.current = element
                element?.style.setProperty("--zoom", String(api.getViewport().zoom))
              }}
              style={
                {
                  "--tab-above": tabAbove,
                  "--dots": +dotsShown,
                  "--dot-clear": DOT_CLEAR,
                  "--lift": LIFT,
                } as CSSProperties
              }
              className="z-40 data-[side=bottom]:mt-[calc(var(--dots)*var(--dot-clear))] data-[side=top]:-mt-(--lift) flex items-center gap-0.5 rounded-card border border-[#fff]/10 bg-inverse p-1 text-small text-inverse-foreground shadow-float/28"
            >
              <StyleToolbar
                writing={editing ?? labelling}
                items={items}
                connectors={connectors}
                tree={tree}
                updateItems={updateItems}
                onShape={(ids, kind) =>
                  commit("style change", (board) => changeKind(board, ids, kind))
                }
                updateConnectors={updateConnectors}
                onPick={(change) => setLook((current) => change(current))}
                onEdit={setEditing}
                onEditLabel={beginLabel}
                onGroup={group}
                onUngroup={ungroup}
                onAlign={align}
                onDistribute={distribute}
              />
            </Diagram.SelectionToolbar.Root>
          </Diagram.SelectionToolbar.Portal>
        </ChromedViewport>
        <ToolsBar
          tool={tool}
          shape={shape}
          onTool={pickTool}
          onAdd={(kind) => {
            if (isShapeKind(kind)) setShape(kind)
            const visible = api.getVisibleBounds()
            const share = !standalone && window.innerWidth >= 1024 ? 0.7 : 0.5
            const stagger = (counter.current % 5) * 24
            const { width, height } = KINDS[kind]
            addItem(kind, {
              x: snapTo(visible.x + visible.width * share - width / 2 + stagger, unit),
              y: snapTo(visible.y + 0.45 * visible.height - height / 2 + stagger, unit),
              width,
              height,
            })
          }}
          onArrow={addArrowInView}
          history={history}
          placement={standalone ? "bottom" : "corner"}
        />
        {standalone ? (
          <>
            <WhiteboardMenu
              onReturn={(id) => {
                if (id && api.getBounds(id)) api.focus(id, { reveal: false })
                else viewportRef.current?.focus({ preventScroll: true })
              }}
              board={history.present}
              can={{
                undo: history.undoLabel !== undefined,
                redo: history.redoLabel !== undefined,
                paste: canPaste,
                group: () => groupBlocker() === undefined,
                units: () => topBoxes().size,
              }}
              settings={{ ...settings, reduceMotion: settings.reduceMotion || systemReduces }}
              systemReduces={systemReduces}
              onSettings={(change) => setSettings((current) => ({ ...current, ...change }))}
              actions={{
                clear: () => {
                  setEditing(null)
                  setLabelling(null)
                  setTool("select")
                  setOpen(null)
                  select([])
                  if (!isEmptyBoard(history.present)) commit("new whiteboard", () => EMPTY_BOARD)
                  onViewportChange(view)
                  api.announce("New whiteboard.")
                },
                undo,
                redo,
                clip: clipSelection,
                paste,
                selectAll: () => {
                  const everything = [...history.present.items, ...history.present.groups].map(
                    ({ id }) => id,
                  )
                  api.select([
                    ...new Set([
                      ...selectedNodes,
                      ...selectedEdges,
                      ...everything.filter(isActive),
                      ...connectors.map((c) => c.id),
                    ]),
                  ])
                },
                group,
                ungroup,
                wrap,
                arrange,
                align,
                distribute,
                openShortcuts,
              }}
            />
            <ViewBar history={history} />
          </>
        ) : null}
      </div>
    </Diagram.Editor>
  )
}

// `cS` lives in model/connect.ts as placeBeside; this keeps the editor's call sites short.
function placeBesideItem(item: Item, origin: Point, target: Point) {
  return placeBeside(item, origin, target, GRID)
}
function dissolveGroupOf<T extends { items: Item[]; groups: Board["groups"] }>(
  nodes: T,
  id: string,
) {
  return dissolveGroup(nodes, id)
}

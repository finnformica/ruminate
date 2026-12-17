import { imageLine, imagePropsOf } from "./image"
import type { Block, BlockProps } from "./types"

/**
 * The `diagram` block (docs/diagrams.md): a drawing made in Excalidraw.
 * Its `text` is its title on its own page and its caption in a note; its
 * `props` hold the drawing, one key per element, and a picture of it.
 *
 * - `xel.<elementId>`: one live element, as Excalidraw holds it (a deleted
 *   one is no key at all). Each key is a register of its own in the event
 *   log, so an edit writes only the elements it changed, and two devices
 *   merge element by element (docs/event-sourcing.md, "Per-key events").
 *   The order of the elements is each one's own fractional `index`.
 * - `xel_meta`: `{ v: 1, appState }` — of the app state only the background
 *   colour and the grid. No `files` (no pictures inside a diagram yet), no
 *   selection, scroll or zoom: those are one reader's view, not the drawing.
 * - `image`, `width`, `height`, `thumbhash`: the preview, a PNG of the
 *   drawing, with the same keys and shapes as an image block's picture
 *   (`image.ts`), so the row draws it as a picture (`Picture`).
 *
 * Nothing here touches the DOM or Excalidraw: the Worker reads it too (the
 * MCP server's trim, worker/mcp/tools.ts).
 */
const DRAWING_VERSION = 1

/** The prefix of an element's props key: `xel.<elementId>`. */
export const ELEMENT_PREFIX = "xel."
/** The props key of the drawing's own settings. */
const META_KEY = "xel_meta"
/** The props keys of the preview: an image block's. */
const PREVIEW_KEYS = ["image", "width", "height", "thumbhash"] as const

/** The props key of one element. */
export const elementKey = (id: string): string => ELEMENT_PREFIX + id

/** Is this props key one of the drawing's elements? */
export const isElementKey = (key: string): boolean => key.startsWith(ELEMENT_PREFIX)

/**
 * Is this props key the drawing — an element, its settings or its preview?
 * Written by the diagram's page alone, never by a save of the outline it
 * sits in (`withHeldDrawing`, src/data/ops.ts). The figure layout (`align`,
 * `size`) is the row's, and the outline writes it.
 */
export const isDrawingKey = (key: string): boolean =>
  isElementKey(key) || key === META_KEY || (PREVIEW_KEYS as readonly string[]).includes(key)

interface DiagramAppState {
  viewBackgroundColor?: string
  gridSize?: number | null
}

export interface DiagramMeta {
  v: typeof DRAWING_VERSION
  appState: DiagramAppState
}

/** One stored element: Excalidraw's own JSON, of which only these fields
 * are read here. */
export interface StoredElement {
  id: string
  version: number
  versionNonce: number
  index?: string | null
  [field: string]: unknown
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const isElement = (value: unknown): value is StoredElement =>
  isRecord(value) &&
  typeof value.id === "string" &&
  typeof value.version === "number" &&
  typeof value.versionNonce === "number"

/** The two parts of an app state the drawing keeps. */
function appStateOf(state: { viewBackgroundColor?: unknown; gridSize?: unknown }): DiagramAppState {
  const out: DiagramAppState = {}
  if (typeof state.viewBackgroundColor === "string") {
    out.viewBackgroundColor = state.viewBackgroundColor
  }
  if (typeof state.gridSize === "number" || state.gridSize === null) out.gridSize = state.gridSize
  return out
}

/** The drawing's settings, read leniently: the defaults when absent or in
 * a shape this build does not know. */
export function metaOf(block: Pick<Block, "props">): DiagramMeta {
  const meta = block.props?.[META_KEY]
  const state = isRecord(meta) && isRecord(meta.appState) ? meta.appState : {}
  return { v: DRAWING_VERSION, appState: appStateOf(state) }
}

/** Order by fractional index (plain string order, as Excalidraw's own), an
 * element with none last, the id breaking a tie. */
const byIndex = (a: StoredElement, b: StoredElement): number => {
  const ai = typeof a.index === "string" ? a.index : null
  const bi = typeof b.index === "string" ? b.index : null
  if (ai !== bi) {
    if (ai === null) return 1
    if (bi === null) return -1
    return ai < bi ? -1 : 1
  }
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}

/** The drawing's elements, in their order (each one's fractional index).
 * A key whose value is not an element is skipped. */
export function elementsOf(block: Pick<Block, "props">): StoredElement[] {
  const out: StoredElement[] = []
  for (const [key, value] of Object.entries(block.props ?? {})) {
    if (isElementKey(key) && isElement(value)) out.push(value)
  }
  return out.sort(byIndex)
}

/** Does the block hold a drawing: at least one element? */
export function hasDrawing(block: Pick<Block, "props">): boolean {
  return Object.keys(block.props ?? {}).some(isElementKey)
}

const byteLength = (value: unknown): number =>
  new TextEncoder().encode(JSON.stringify(value) ?? "").length

/** How large the drawing is stored: the bytes of every element key's
 * value. The size rule reads it (`DRAWING_WARN_BYTES`). */
export function drawingBytes(props: BlockProps | null | undefined): number {
  let bytes = 0
  for (const [key, value] of Object.entries(props ?? {})) {
    if (isElementKey(key)) bytes += byteLength(value)
  }
  return bytes
}

/** Past this, the editor says the drawing is large. */
export const DRAWING_WARN_BYTES = 500 * 1024
/** Past this, the drawing opens read-only: each edit costs the log, and
 * the replica refuses one value over 2 MB. */
export const DRAWING_MAX_BYTES = 1.5 * 1024 * 1024

/**
 * **The settle diff**: the props to write for what the canvas holds now,
 * against what the block holds (the last settled drawing), or null when
 * nothing changed. An element whose `version` or `versionNonce` differs
 * from its stored copy, or that is new, is set; a stored element that is
 * gone from the canvas, or that the canvas holds as deleted, is unset (its
 * key is left out); every other key — the elements that did not change,
 * the preview, the figure layout — is kept as it is. `xel_meta` is set
 * when the two app state parts differ.
 */
export function settledProps(
  block: Pick<Block, "props">,
  elements: readonly object[],
  /** Excalidraw's app state: of it, only the drawing's two parts are read. */
  appState: object,
): BlockProps | null {
  const held = block.props ?? {}
  const next: BlockProps = { ...held }
  let changed = false
  const live = new Set<string>()
  for (const element of elements) {
    if (!isElement(element) || element.isDeleted === true) continue
    const key = elementKey(element.id)
    live.add(key)
    const stored = held[key]
    if (
      isElement(stored) &&
      stored.version === element.version &&
      stored.versionNonce === element.versionNonce
    ) {
      continue
    }
    next[key] = { ...element }
    changed = true
  }
  for (const key of Object.keys(held)) {
    if (isElementKey(key) && !live.has(key)) {
      delete next[key]
      changed = true
    }
  }
  const meta: DiagramMeta = {
    v: DRAWING_VERSION,
    appState: appStateOf(appState as { viewBackgroundColor?: unknown; gridSize?: unknown }),
  }
  if (JSON.stringify(held[META_KEY]) !== JSON.stringify(meta)) {
    next[META_KEY] = meta
    changed = true
  }
  return changed ? next : null
}

/** What an agent reads in place of the drawing (worker/mcp/tools.ts): how
 * many elements it holds and how large it is stored, never the elements. */
interface DrawingSummary {
  elements: number
  bytes: number
}

/** The props key the summary stands under in an agent's read. */
const SUMMARY_KEY = "drawing"

/** The props with the drawing's element keys and settings swapped for one
 * summary (`SUMMARY_KEY`); the same object when there is no drawing. */
export function trimDrawing<T extends Record<string, unknown>>(props: T): Record<string, unknown> {
  if (!Object.keys(props).some((key) => isElementKey(key) || key === META_KEY)) return props
  const out: Record<string, unknown> = {}
  let elements = 0
  for (const [key, value] of Object.entries(props)) {
    if (isElementKey(key)) elements += 1
    else if (key !== META_KEY) out[key] = value
  }
  out[SUMMARY_KEY] = { elements, bytes: drawingBytes(props) } satisfies DrawingSummary
  return out
}

/**
 * An agent's props for a diagram, as written (`update_block`): the summary
 * key it read (`SUMMARY_KEY`) is not a key and goes; props that name no
 * element and no settings keep the drawing the block holds, so a read
 * handed back is not an erase. Props that name any of them are the drawing.
 */
export function keepDrawing(
  held: Record<string, unknown>,
  given: Record<string, unknown>,
): Record<string, unknown> {
  const out = { ...given }
  delete out[SUMMARY_KEY]
  if (Object.keys(given).some((key) => isElementKey(key) || key === META_KEY)) return out
  for (const [key, value] of Object.entries(held)) {
    if (isElementKey(key) || key === META_KEY) out[key] = value
  }
  return out
}

/** The block's markdown line: the preview as a picture, captioned with the
 * title, when there is one; else the title alone. A round trip reads it
 * back as an image block or a paragraph: the graph holds the drawing. */
export function diagramLine(block: Pick<Block, "text" | "props">): string {
  return imagePropsOf(block).image ? imageLine(block) : block.text
}

import type { ReactNode } from "react"
import { figureAlignOf, type FigureAlign } from "../../blocks/figure"
import { BLOCK_TYPE_DEFS } from "../../blocks/registry"
import type { Block, BlockType } from "../../blocks/types"
import { BOARD_TYPE, LEGACY_BOARD_PROP, TRACKER_TYPE } from "../../data/graph"
import type { NoteType } from "../../schema"
import type { Occurrence } from "../../blocks/view"
import { cx } from "../../utils/cx"
import { SearchIcon16 } from "../icons"
import { NoteFavicon } from "../note-favicon"
import { BlockFrame } from "./block-frame"
import type { BlockEditorApi } from "./block-item"
import { LinkCard } from "./link-card"
import { CodeHighlight } from "./code-highlight"
import { CodePanel } from "./code-panel"
import { DiagramFigure } from "./diagram-figure"
import { ImageFigure } from "./image-figure"
import { QueryBlock, QueryText } from "./query-results"

/**
 * **How each block type looks in a row** — the presentation half of the
 * registry (`src/blocks/registry.ts` holds the behaviour). `BlockItem`
 * draws every row from one of these: which key stands in the marker slot,
 * the typography the view and the textarea share, any panel the text sits
 * in, and the chrome around the content line (a quote's bar, a code block's
 * panel, an image's picture, a link block's card). Adding a type is adding
 * its entry here and in the registry; the row itself never names a type.
 */

/** What the row hands a kind's chrome. */
export interface RowContext {
  block: Block
  occurrence: Occurrence
  api: BlockEditorApi
  depth: number
  /** The row's text is a textarea right now, not rendered text. Chrome that
   * hides an empty line (an image's caption) must keep it while it is being
   * typed into. */
  editing: boolean
  /** The row is LISTED — a results view's (`BlockEditorApi.listed`),
   * one among many — rather than a row of an outline. */
  listed: boolean
}

/** What stands in a row's key slot (`BlockKind.slot`). */
export type SlotKind = "checkbox" | "dot" | "hash" | "number" | "glyph" | "none"

/** A kind's slot for a row: the one it names, or the one it gives a
 * listed or an outline row. */
export function slotOf(kind: BlockKind, listed: boolean): SlotKind {
  return typeof kind.slot === "function" ? kind.slot(listed) : kind.slot
}

export interface BlockKind {
  /** The key in the marker slot: a to-do's checkbox, a bullet's dot, a
   * heading's `#`, a numbered item's number, or a static glyph (a quote's
   * `>`, a paragraph's `¶`). `none` leaves the slot EMPTY — a figure (an
   * image, a link card, a code block) has a frame of its own for a mark —
   * but the slot keeps its width, so the content stays in one column. The
   * collapse chevron is never a key: it has a column of its own before the
   * slot (`block-item.tsx`). A function, for a type whose slot depends on
   * whether the row is listed (a board: a favicon among the results, as a
   * note's; the empty slot before its card in an outline). */
  readonly slot: SlotKind | ((listed: boolean) => SlotKind)
  /** The row's text is never edited in place: no textarea opens on it,
   * and asking to edit it selects it instead (a board card's title is the
   * board's name, changed on the board's own page). */
  readonly uneditable?: boolean
  /** The glyph for a `glyph` slot, or null for an empty slot. */
  readonly glyph?: string | null
  /** A RENDERED key for a `glyph` slot, where the key depends on the block
   * rather than being one fixed character — a note's favicon, which says
   * whether it is a day, a week or an ordinary note. Takes precedence over
   * `glyph`. */
  readonly glyphNode?: (block: Block) => ReactNode
  /** The empty/glyph slot's test id. */
  readonly slotTestId?: string
  /** Text size and weight, by outline depth — the same on the rendered view
   * and the textarea, so switching never shifts a character. Given the block
   * too, for a type whose text follows its props (an image's caption sits
   * to the side its picture keeps to), and whether the row is LISTED — a
   * results view's (`BlockEditorApi.listed`), where a row is one among
   * many and a heading keeps the body's scale. */
  readonly typography: (depth: number, block: Block, listed: boolean) => string
  /** Extra space above the row, in px (headings breathe — not when listed). */
  readonly topMargin?: (depth: number, listed: boolean) => number
  /** The textarea's ghost text while empty. */
  readonly placeholder?: string
  /** How the view draws the body. The default is inline markdown
   * (`BlockContent`); a code block draws its text verbatim, tokenised for
   * its language. The textarea is untouched either way. */
  readonly body?: (block: Block) => ReactNode
  /** Extra classes on the rendered body (a checked to-do's strike-through). */
  readonly bodyClass?: string
  /** Chrome before the content line (a quote's bar). */
  readonly before?: (context: RowContext) => ReactNode
  /** Wrap the content line (an image's picture above its caption, a code
   * block's panel) — for a framed block, in the frame they share
   * (`block-frame.tsx`). The line itself stays chrome-free: the row sizes
   * its textarea by its text alone, so a panel's padding and border belong
   * here, around the line, never on it. */
  readonly wrap?: (content: ReactNode, context: RowContext) => ReactNode
}

/** A heading's font size + line-height by outline depth. Shared by the full
 * typography and the heading's `#` marker slot, whose `h-[1lh]` must resolve
 * against the same first-line height to centre on it. */
export function headingScale(depth: number): string {
  switch (depth) {
    case 0:
      return "text-2xl leading-tight"
    case 1:
      return "text-xl leading-tight"
    case 2:
      return "text-lg leading-snug"
    default:
      return "text-base leading-relaxed"
  }
}

const BODY = "text-base leading-relaxed"

/** The depth whose heading scale is the body's: what a listed heading (and
 * its `#` slot) is drawn at. */
export const LISTED_HEADING_DEPTH = 3

// A paragraph's key is the pilcrow: markdown has no mark for a paragraph,
// so this one is a label, not a marker — it says "a block of prose" where
// the dot says "a list item", in the same slot and the same faint ink, so
// every block with a text line of its own has a key.
const text: BlockKind = {
  slot: "glyph",
  glyph: "¶",
  slotTestId: "paragraph-slot",
  typography: () => BODY,
}

const todo: BlockKind = {
  slot: "checkbox",
  typography: () => BODY,
  // Checking a todo mutes its text; the fade marks the state change without
  // delaying it.
  bodyClass: "transition-colors duration-200",
}

/**
 * Headings are sized by how deeply they're nested in the outline — not by
 * how many `#`s were typed (the marker is normalised to a single `#` on
 * save). They tighten as they grow: large display sizes get a snugger
 * line-height and slightly negative tracking (see the type scale in
 * docs/design-principles.md). The deepest level floors at body size, kept
 * bold and underlined so it still reads as a heading rather than a
 * paragraph. Their breathing room is a margin above, proportional to size.
 */
const heading: BlockKind = {
  slot: "hash",
  // Listed as a result (the palette's rows, a `type:heading` search), a
  // heading is a row among many: bold, at the body's scale, level with the
  // note rows beside it — its `#` slot follows (`headingScale(LISTED)`).
  typography: (depth, _block, listed) => {
    if (listed) return cx(headingScale(LISTED_HEADING_DEPTH), "font-bold")
    switch (depth) {
      case 0:
        return cx(headingScale(0), "font-bold tracking-[-0.015em]")
      case 1:
        return cx(headingScale(1), "font-bold tracking-[-0.01em]")
      case 2:
        return cx(headingScale(2), "font-bold")
      default:
        return cx(
          headingScale(depth),
          "font-bold underline decoration-[color:var(--neutral-a6)] decoration-2 underline-offset-4",
        )
    }
  },
  topMargin: (depth, listed) =>
    listed ? 0 : depth === 0 ? 20 : depth === 1 ? 16 : depth === 2 ? 10 : 6,
}

/**
 * A note is a node like any other (docs/graph-schema-v2.md): its `text` is
 * the title, its `props` the metadata, and its children are its top-level
 * blocks. It draws as a row like any other too — which is what lets a note
 * search result, a note in the palette and a note linked under a block all
 * be the same row. Its key is its **favicon** (a board's, or the note icon):
 * the one thing about a note that its title does not already say, in the shared 15px marker slot
 * every other type's key sits in. Its text is ordinary body type — the 3xl
 * note-title scale belongs on the note's own page, not on a row among many.
 */
const note: BlockKind = {
  slot: "glyph",
  slotTestId: "note-favicon-slot",
  // The favicon is a MARKER, in the key slot like a bullet's dot or a
  // heading's `#`; a note with blocks in it folds from the chevron column
  // beside it, as every parent does.
  glyphNode: (block) => (
    <NoteFavicon note={{ id: block.id, type: noteKindOf(block) }} className="size-[15px]" />
  ),
  // A note's title is a NAME, not content: it is set in the interface font
  // the sidebar and the note header use for it, not the content font the
  // blocks inside it are set in. Listed as a result it is drawn the way a
  // listed heading is — bold, at the body's scale, on the editor's rhythm —
  // so a note row and a heading row read as the same row with a different
  // key.
  typography: (_depth, _block, listed) => cx(BODY, "font-sans", listed && "font-bold"),
}

/** Which kind of note a note block is, for its favicon: a board by its
 * type (docs/boards.md), a note otherwise. The same reading as the metadata
 * layer's (`src/data/note-meta.ts`), legacy shape included — a root still
 * carrying the board property, read until migration 0020 has run everywhere
 * (`isLegacyBoard`, src/data/graph.ts). */
function noteKindOf(block: Block): NoteType {
  if (block.type === TRACKER_TYPE) return "tracker"
  return block.type === BOARD_TYPE || block.props?.[LEGACY_BOARD_PROP] === true ? "board" : "note"
}

/**
 * A board is a note root of the other kind, and draws as one: the same
 * block row as a note, its key the board's icon (`noteKindOf`), in an
 * outline as in a list (Finn, 2026-10-23). Its title edits as any row's
 * text, it folds to what it holds, and focus (`f`) opens it as any row.
 * There is no card for it: a row is a row, and the icon in the key slot is
 * the one thing that says what kind of node it is.
 */
const board: BlockKind = note
/** A tracker row (docs/trackers.md) draws as a board's does: a note row
 * with the tracker's icon in its key slot. */
const tracker: BlockKind = note

/**
 * A query block (docs/query-block.md): its text is a query in the search
 * language, edited as any line is, and the live results stand under it
 * (`QueryBlock`). Its key is the search glyph, in the faint ink of every
 * key. The text is drawn as stored, never as markdown: a query's quotes,
 * stars and underscores are the query's. At rest, a scope that names a note
 * or a block by id is drawn as a chip with its path (`QueryText`); the
 * textarea, while it is edited, holds the raw text.
 */
const query: BlockKind = {
  slot: "glyph",
  slotTestId: "query-slot",
  glyphNode: () => <SearchIcon16 className="size-[13px] text-text-tertiary" />,
  typography: () => cx(BODY, "font-mono text-[0.9em]"),
  placeholder: "type:todo -type:done",
  body: (block) => <QueryText text={block.text} />,
  wrap: (content, { block }) => <QueryBlock content={content} block={block} />,
}

export const BLOCK_KINDS: Readonly<Record<BlockType, BlockKind>> = {
  text,
  board,
  tracker,
  ul: { slot: "dot", typography: () => BODY },
  ol: { slot: "number", typography: () => BODY },
  todo,
  done: { ...todo, bodyClass: cx(todo.bodyClass, "text-text-secondary line-through") },
  h1: heading,
  h2: heading,
  h3: heading,
  quote: {
    slot: "glyph",
    glyph: ">",
    slotTestId: "quote-glyph",
    typography: () => cx(BODY, "text-text-secondary"),
    // The quote's bar stands at the text column — where every other block's
    // text begins — and pushes the quote's text 10px in (bar 2px + the 8px
    // gap): a quote is set in from the rest, the way it is on the page.
    // Rounded ends and the glyph ink (tertiary), so it reads as chrome of
    // the same family as the `>` beside it. It stretches the line's full
    // height so a wrapped quote reads as one block.
    before: () => (
      <span
        aria-hidden
        className="block-glyph-fill w-0.5 shrink-0 self-stretch rounded-full bg-text-tertiary"
      />
    ),
  },
  code: {
    // No key: the panel is the block's own mark, as a picture's frame is.
    // The slot stays, empty, so the panel starts at the text column.
    slot: "none",
    // Body type in the mono face — the same size and leading as a
    // paragraph, so a line of code is exactly as tall as a line of text and
    // the panel that fits one is exactly the surface every other row has.
    // The tab width rides the shared typography (a textarea inherits it),
    // so the view and the textarea agree on every column.
    typography: () => cx(BODY, "font-mono [tab-size:2]"),
    // The view is tokenised for the language (`code-highlight.tsx`); the
    // textarea shows the text plain in the same face, so the swap changes
    // colour and nothing else. Never markdown.
    body: (block) => (
      <CodeHighlight text={block.text} language={String(block.props?.language ?? "")} />
    ),
    // The panel — a tinted, bordered surface — WRAPS the line rather than
    // being classes on it. The row sizes its textarea by its text alone
    // (`1lh` empty, else its scroll height) and draws the view with the
    // same `min-h-[1lh]`; padding and a border on the line itself broke
    // both: an empty block's one-line box was eaten by its own padding
    // (the caret clipped, then a jump to size on the first keystroke), and
    // the border went uncounted, so every edit was 2px shorter than its
    // view. Around the line, the chrome adds the same to both states and
    // the text never moves.
    //
    // It is a FIGURE like a picture or a card (`src/blocks/figure.ts`): the
    // panel (`CodePanel`) sits in the frame every framed block has
    // (`block-frame.tsx`), inset from the row's surface as they are, and in
    // the figure frame, so it has their handles and toolbar too.
    wrap: figureWrap("code-block", (content, { block, occurrence, api }) => (
      <CodePanel block={block} occurrence={occurrence} api={api} line={content} />
    )),
  },
  image: {
    // No key: a figure. The slot stays, empty, so the picture starts at the
    // text column.
    slot: "none",
    // The text is the caption: small, quiet, beneath the picture, and set to
    // the side the picture keeps to — centred under a centred picture, flush
    // left under a left-aligned one. The alignment rides the shared
    // typography so the view and the textarea agree — switching between
    // them never shifts a character.
    typography: (_depth, block) =>
      cx("text-sm leading-relaxed text-text-secondary", CAPTION_ALIGN[figureAlignOf(block)]),
    placeholder: "Add a caption…",
    // The picture above its caption, which is the block's text: the caption
    // line is the ordinary body (view or textarea), so every keyboard and
    // paste behaviour is the same as on any block. The figure (`ImageFigure`)
    // holds both, so the caption is exactly as wide as the picture and sits
    // wherever it does — under a picture dragged narrower and set to one
    // side, the caption goes with it. An uncaptioned picture drops the line
    // entirely rather than leaving a blank one under it — the row is then
    // just the picture. It comes back the moment the row is being edited, so
    // a caption can still be typed.
    wrap: figureWrap("image-block", (content, { block, occurrence, api, editing }) => (
      <ImageFigure
        block={block}
        occurrence={occurrence}
        api={api}
        caption={editing || block.text.trim() !== "" ? lineOf(content) : null}
      />
    )),
  },
  query,
  diagram: {
    // No key: a figure, as a picture is.
    slot: "none",
    // The text is the caption, small and quiet beneath the board, as a
    // picture's is.
    typography: () => "text-sm leading-relaxed text-text-secondary",
    placeholder: "Add a caption…",
    // The board, drawn read-only, above its caption (`DiagramFigure`). An
    // uncaptioned diagram drops the line until the row is edited.
    wrap: figureWrap("diagram-block", (content, { block, occurrence, api, editing }) => (
      <DiagramFigure
        block={block}
        occurrence={occurrence}
        api={api}
        caption={editing || block.text.trim() !== "" ? lineOf(content) : null}
      />
    )),
  },
  link: {
    // No key, as a picture has none: the card starts at the text column.
    slot: "none",
    // The text is the title, set inside the card: body type, a touch heavier
    // than the description beneath it.
    typography: () => cx(BODY, "font-medium"),
    placeholder: "Add a title…",
    // The card (`LinkCard`) holds the title line — the block's text, the
    // ordinary body (view or textarea) — with the page's description and
    // byline beneath. An untitled link block drops the line rather than
    // leaving a blank one in the card (the card decides what stands in);
    // it comes back the moment the row is being edited, so a title can
    // still be typed.
    wrap: figureWrap("link-block", (content, context) => (
      <LinkCard
        block={context.block}
        occurrence={context.occurrence}
        api={context.api}
        title={context.editing || context.block.text.trim() !== "" ? lineOf(content) : null}
        editing={context.editing}
      />
    )),
  },
}

/** The content line as a row, like the content line itself: the body's
 * `flex-1` then fills the width, and the textarea keeps the height it
 * measured for its lines (in a column it would collapse to one). */
const lineOf = (content: ReactNode) => <div className="flex min-w-0">{content}</div>

/**
 * A figure's wrap (a picture, a link block's card): the figure in the frame
 * every framed block has (`block-frame.tsx`), in place of the content
 * line, with the line handed to it to place as its caption or title.
 */
function figureWrap(
  testId: string,
  figure: (content: ReactNode, context: RowContext) => ReactNode,
): NonNullable<BlockKind["wrap"]> {
  return (content, context) => <BlockFrame testId={testId}>{figure(content, context)}</BlockFrame>
}

/** The caption's text alignment, by the picture's. */
const CAPTION_ALIGN: Record<FigureAlign, string> = {
  left: "text-left",
  center: "text-center",
  right: "text-right",
}

/** The presentation of a type; an unknown stored type draws as text. */
export function kindOf(type: BlockType): BlockKind {
  return BLOCK_KINDS[type] ?? text
}

/** Every registry entry must have a presentation — checked by test. */
export const KINDS_COVER_REGISTRY = BLOCK_TYPE_DEFS.every((def) => def.id in BLOCK_KINDS)

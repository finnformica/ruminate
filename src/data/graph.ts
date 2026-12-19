import { generateKeyBetween, generateNKeysBetween } from "fractional-indexing"
import { isTombstoned, type LinkRow, type NodeRow } from "../../worker/handlers/replica-payload"
import { blockId } from "../blocks/id"
import { parse } from "../blocks/parse"
import { serialize } from "../blocks/serialize"
import { isHeading } from "../blocks/markers"
import { asBlockType, type Block, type BlockDoc, type BlockProps } from "../blocks/types"
import {
  levelBeneath,
  queryAt,
  rootDirection,
  type LinkPivots,
  type WalkRule,
} from "../blocks/query"
import { keyOf, type Direction, type ExpandedRule } from "../blocks/view"
import type { NoteId } from "../schema"
import { emittedNoteTitle } from "./note-identity"

/**
 * The graph ↔ doc seam (docs/graph-schema-v2.md).
 *
 * - `docFromGraph` / `noteDoc` — the **walk**: start at some root nodes,
 *   follow `child` links in sort-key order, and hand back a `BlockDoc` — the
 *   typed, marker-free slice of the graph the editor renders and edits. A
 *   node reached from two parents is in the doc once, named by both parents'
 *   `children` (that is the feature), and so is a loop: a node's `children`
 *   may name a node above it. Every walk over a doc guards by path
 *   (`walkDoc`, src/blocks/view.ts), showing a loop where it closes and no
 *   further.
 * - `rollup` — the markdown **projection** of one note: `serialize` over that
 *   note's doc. There is one walk and one emitter in the codebase.
 * - `docToParts` — the **write** direction: a doc's typed blocks become node
 *   rows and per-parent child orders, with no markdown in between. `docToOps`
 *   diffs those against the snapshot into ops, which the store applies
 *   verbatim. Markdown enters only through `parse` (`docToGraph`, the import
 *   path).
 *
 * The invariant everything rests on: for canonical markdown (the fixpoint of
 * `serialize(parse(md))`), `rollup(docToGraph(md))` is itself a fixpoint of
 * the round trip — and for markdown already in normalized form it reproduces
 * the input byte-for-byte. Two deliberate departures happen on import (so
 * the round trip is a *convergence*, not always an identity —
 * docs/graph-storage.md): near-miss marker spellings are typed
 * (`src/blocks/normalize-block-text.ts`), and a leading frontmatter block is
 * dropped — metadata is the note node's props, never markdown.
 */

export const CHILD_KIND = "child"
/** The type a new plain page is made with (docs/tenant-root.md, step 3): a
 * page is a block the root holds, of any type, and a new one is a heading
 * whose text is its title (a header section, not a paragraph: section 5.3). */
export const PAGE_TYPE = "h1"
/** A board (docs/boards.md): a page whose block is of type `board`, opened
 * as a wall of its pictures. The type is its display kind, nothing more. */
export const BOARD_TYPE = "board"
/** A tracker (docs/trackers.md): a page whose block is of type `tracker`,
 * opened as a month grid of its series. The type is its display kind. */
export const TRACKER_TYPE = "tracker"

/**
 * When the root became complete: the start of 2026-12-15 (UTC), the day
 * migration 0035 ran in production and gave every note its root link
 * (docs/tenant-root.md). Before it, a note was its type; from it on, only a
 * live root link makes a page. The two history reads (`wasNoteType`) ask
 * only of a time before it.
 */
export const ROOT_LINKS_SINCE = Date.UTC(2026, 11, 15)

/**
 * HISTORY: the types a note's node had before the tenant root was the truth
 * (docs/tenant-root.md). Read only for a time before `ROOT_LINKS_SINCE`:
 * where the log is folded as it stood then (a calendar day) or a deletion
 * from then is restored. Nothing else asks a block's type whether it is a
 * page.
 */
export function wasNoteType(type: string): boolean {
  return type === "note" || type === BOARD_TYPE || type === TRACKER_TYPE
}

/**
 * TRANSITION: a board as it was stored before migrations/0020 — a `note` row
 * whose props carry `board: true`. The branch preview runs against the
 * production database before the migration has, so what must recognise a
 * board (`isBoard`, the derived `NoteType`, the replica's guard) accepts
 * this shape through here. Remove `LEGACY_BOARD_PROP` and `isLegacyBoard`,
 * and every use of them, once 0020 has run in production.
 */
export const LEGACY_BOARD_PROP = "board"
export function isLegacyBoard(node: { type: string; props: string | null }): boolean {
  return node.type === "note" && parseProps(node.props)?.[LEGACY_BOARD_PROP] === true
}

/**
 * The **corpus root** — the tenant root (docs/tenant-root.md): one node per
 * corpus whose `child` links are the notes, in the user's order
 * (`src/global-state.ts`, `noteOrderAtom`).
 *
 * Notes are graph roots — nothing links to them — so before this there was no
 * edge to hang a `sort_key` on, and a manual order had nowhere uniform to
 * live. The root supplied that edge first, **ordering-only**: a note was a
 * note because its node was typed `note` (`noteIds`), never because the root
 * held it. Since migrations/0035 the root holds every note, and
 * `src/data/tenant-root.ts` keeps it so (a root link for every note made,
 * and the Promote and Demote gestures). Since step 2 the root is the truth:
 * a note is a block the root holds (`isRootHeld`), whatever its type.
 *
 * It is not a block and not a note, so the handful of passes that sweep every
 * node looking for one or the other skip it explicitly — `isCorpusRoot` is
 * that check, and its call sites are the whole of the special-casing:
 * `unassignedIds` (it is reached by nothing, so the basket would claim it),
 * `deleteBlockOps` (it is parentless, so the delete-rescue would walk from it
 * and rescue the entire corpus) and `walkGraph`'s upstream pass (it would
 * show above a note as that note's parent).
 *
 * The id is fixed rather than minted: there is exactly one per corpus, and a
 * well-known id means finding it is a map lookup instead of a scan. D1 keys
 * rows by `(user_id, id)`, so one id per user collides with nothing.
 */
export const ROOT_TYPE = "corpus_root"
export const CORPUS_ROOT_ID = "corpus_root"

/** Is this node the corpus root (see {@link ROOT_TYPE})? Neither a note nor a
 * block: every pass that scans for one or the other skips it. */
export function isCorpusRoot(node: { id: string; type: string }): boolean {
  return node.type === ROOT_TYPE
}

/** Is this block a note: does the corpus root hold it with a live link
 * (docs/tenant-root.md)? The one answer to "is it top level", whatever its
 * type. */
export function isRootHeld(graph: GraphSnapshot, id: string): boolean {
  return (
    graph.nodes.has(id) &&
    (graph.parentLinks.get(id) ?? []).some((link) => link.source_id === CORPUS_ROOT_ID)
  )
}

/**
 * Does this block open as a page of its own (`noteView`)? When it is a note:
 * a block the root holds, whatever its type — or the root of a slice someone
 * shared, which the merged graph names (`sharedRoots`): a slice carries no
 * root of its own. Never by type: a demoted note is a block, and opens
 * focused in a note (`blockView`).
 */
export function opensAsNote(graph: GraphSnapshot, id: string): boolean {
  return isRootHeld(graph, id) || (graph.sharedRoots?.has(id) ?? false)
}

interface GraphParts {
  nodes: NodeRow[]
  /** Ordered child ids per parent; the note id keys the root list. */
  childrenOf: Map<string, string[]>
  /** The parents each block names beneath it, for blocks walked upstream
   * (`Block.upstream`); the note id keys the doc's own `upstream`. */
  upstreamOf: Map<string, string[]>
}

export const propsJson = (props: BlockProps | null | undefined): string | null =>
  props && Object.keys(props).length > 0 ? JSON.stringify(props) : null

/**
 * A doc's node rows + desired child orders (no sort keys yet — `docToGraph`
 * assigns fresh evenly-spaced ones; the store reconciles against existing
 * keys instead so unchanged siblings keep their rows). Nothing here reads
 * markdown: the doc's blocks are already typed and marker-free.
 *
 * A row that claims the doc's own id (a block declaring `id:: <noteId>`)
 * would clobber the page's node row: it is re-minted here, so its content
 * survives and the fresh id persists on the next save. Any other page's id
 * is a block's like any other (docs/tenant-root.md, step 3): a row with it
 * is that page, in one more place.
 */
export function docToParts(noteId: NoteId, doc: BlockDoc, updatedAt: number): GraphParts {
  const rename = new Map<string, string>()
  if (doc.blocks[noteId] !== undefined) {
    let fresh = blockId()
    while (doc.blocks[fresh] !== undefined || fresh === noteId) fresh = blockId()
    rename.set(noteId, fresh)
  }
  const safeId = (id: string) => rename.get(id) ?? id

  // The title is data: the note node's `text`. It rides the doc's props as
  // `title` (`note-identity.ts`) and is lifted out here, so it is never stored
  // twice and the walk re-emits it from the one place that owns it.
  const { title, ...rest } = doc.props ?? {}
  const titled = typeof title === "string"
  const nodes: NodeRow[] = [
    {
      id: noteId,
      // The type a new page is made with; an existing page's is not the
      // doc's to say, and the diff leaves it alone (`partsToOps`).
      type: PAGE_TYPE,
      // No title means an untitled note (or a date note, whose id IS its
      // name) — `text` stays the id, exactly as it was before minting.
      text: titled ? title : noteId,
      // A note whose only prop was its title holds none; an empty props
      // object is kept distinct from null, as the rows keep it.
      props:
        doc.props === null || (titled && Object.keys(rest).length === 0)
          ? null
          : JSON.stringify(rest),
      updated_at: updatedAt,
    },
  ]
  const childrenOf = new Map<string, string[]>()
  const upstreamOf = new Map<string, string[]>()

  // Depth-first from the roots: node rows in document order, and each block's
  // child order once (a block reached from two parents is one row, and its
  // children are the same wherever it is). A block walked upstream (a parent
  // shown beneath a row) is visited the same way, so its own row and lists
  // take part in the diff.
  const seen = new Set<string>()
  const visit = (id: string) => {
    const block = doc.blocks[id]
    if (!block || seen.has(id)) return
    seen.add(id)
    nodes.push({
      id: safeId(id),
      type: block.type,
      text: block.text,
      props: propsJson(block.props),
      updated_at: updatedAt,
    })
    walk(safeId(id), block.children)
    if (block.upstream) {
      upstreamOf.set(safeId(id), block.upstream.map(safeId))
      for (const parentId of block.upstream) visit(parentId)
    }
  }
  const walk = (parentId: string, ids: string[]) => {
    childrenOf.set(parentId, ids.map(safeId))
    for (const id of ids) visit(id)
  }
  walk(noteId, doc.rootBlockIds)
  if (doc.upstream) {
    upstreamOf.set(noteId, doc.upstream.map(safeId))
    for (const parentId of doc.upstream) visit(parentId)
  }

  return { nodes, childrenOf, upstreamOf }
}

/**
 * Ingest one note: markdown → typed blocks (`parse`) → node + link rows, with
 * fresh evenly-spaced sort keys per parent (which doubles as the rebalancing
 * mechanism — see the schema doc). `props` are the note's metadata, which
 * markdown never carries. The app's own saves use `docToOps` instead, so
 * unchanged rows stay untouched.
 */
export function docToGraph(
  noteId: NoteId,
  markdown: string,
  updatedAt: number,
  props: BlockProps | null = null,
): { nodes: NodeRow[]; links: LinkRow[] } {
  const { nodes, childrenOf } = docToParts(noteId, { ...parse(markdown), props }, updatedAt)
  const links: LinkRow[] = []
  for (const [sourceId, childIds] of childrenOf) {
    const keys = generateNKeysBetween(null, null, childIds.length)
    childIds.forEach((destinationId, i) => {
      links.push({
        source_id: sourceId,
        destination_id: destinationId,
        kind: CHILD_KIND,
        sort_key: keys[i],
        updated_at: updatedAt,
      })
    })
  }
  return { nodes, links }
}

/**
 * Assign sort keys for a parent's desired child order, reusing existing keys
 * wherever the relative order allows so an unchanged sibling produces no row
 * change. Greedy increasing-subsequence over the old order; gaps get fresh
 * keys generated beside their kept neighbours.
 *
 * `shown` is the order the children were SHOWN in before the edit — what
 * the editor's list held. A view may show a parent's children partially
 * (a filtered note) or in another order (a sorted one), so an unchanged
 * sibling is one whose place among the shown is what it was, not one whose
 * key happens to still be in sequence: under a sort the kept keys are not
 * increasing along `desired`, and that is right, since the note's order is
 * not the view's. A child the graph holds that was not shown is not in
 * `desired`, and this never keys it. Left out, every existing child counts
 * as shown, in the graph's order — a whole-list edit.
 *
 * A child that needs a key is put where the edit put it in what is on
 * screen, read in the graph's terms: after the kept sibling before it (and
 * before whatever follows THAT in the graph, which may be a child the view
 * hid), else before the first kept sibling after it, else after the last of
 * the parent's children. So a row added beneath a match in a filtered view
 * lands right after the match in the note, ahead of the rows the filter hid.
 */
export function reconcileSortKeys(
  existing: { id: string; sortKey: string }[],
  desired: string[],
  shown?: readonly string[],
): Map<string, string> {
  // The graph's order, whatever order the caller listed the children in.
  const ordered = [...existing].sort((a, b) =>
    a.sortKey < b.sortKey ? -1 : a.sortKey > b.sortKey ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
  )
  const oldKey = new Map(ordered.map((e) => [e.id, e.sortKey]))
  const rank = new Map((shown ?? ordered.map((e) => e.id)).map((id, i) => [id, i]))
  const keys = new Map<string, string>()

  // Which desired children keep their old key: the ones the graph holds
  // and the view showed, whose order among the shown is unchanged.
  const kept: (string | null)[] = []
  let lastRank = -1
  for (const id of desired) {
    const key = oldKey.get(id)
    const at = rank.get(id)
    if (key !== undefined && at !== undefined && at > lastRank) {
      kept.push(key)
      lastRank = at
    } else {
      kept.push(null)
    }
  }

  // The keys either side of an existing child, in the graph's order.
  const keyAfter = (id: string): string | null => {
    const at = ordered.findIndex((e) => e.id === id)
    return at === -1 || at === ordered.length - 1 ? null : ordered[at + 1].sortKey
  }
  const keyBefore = (id: string): string | null => {
    const at = ordered.findIndex((e) => e.id === id)
    return at <= 0 ? null : ordered[at - 1].sortKey
  }
  // With nothing kept to place against, new children go after the children
  // the view did not show — which stay — and, where there are none, start
  // afresh: the shown ones are all removed or re-keyed here.
  const lastHidden = ordered.filter((e) => !rank.has(e.id)).at(-1)
  const lastKey = lastHidden ? lastHidden.sortKey : null

  // Each run of non-kept children, and the gap it goes in. Runs that share
  // a gap draw their keys from one sequence, so two of them never collide.
  const runs: { ids: string[]; before: string | null; after: string | null }[] = []
  let i = 0
  while (i < desired.length) {
    if (kept[i] !== null) {
      keys.set(desired[i], kept[i] as string)
      i += 1
      continue
    }
    let end = i
    while (end < desired.length && kept[end] === null) end += 1
    const anchorBefore = i > 0 ? desired[i - 1] : null
    const anchorAfter = end < desired.length ? desired[end] : null
    const gap =
      anchorBefore !== null
        ? { before: kept[i - 1] as string, after: keyAfter(anchorBefore) }
        : anchorAfter !== null
          ? { before: keyBefore(anchorAfter), after: kept[end] as string }
          : { before: lastKey, after: null }
    runs.push({ ids: desired.slice(i, end), ...gap })
    i = end
  }
  const byGap = new Map<string, { ids: string[]; before: string | null; after: string | null }>()
  for (const run of runs) {
    const at = `${run.before ?? ""}\u0000${run.after ?? ""}`
    const known = byGap.get(at)
    if (known) known.ids.push(...run.ids)
    else byGap.set(at, { ids: [...run.ids], before: run.before, after: run.after })
  }
  for (const { ids, before, after } of byGap.values()) {
    const fresh = generateNKeysBetween(before, after, ids.length)
    ids.forEach((id, j) => keys.set(id, fresh[j]))
  }

  return keys
}

/** A fresh key strictly between two neighbours (either side may be open). */
export function sortKeyBetween(a: string | null, b: string | null): string {
  return generateKeyBetween(a, b)
}

/** The sort key that puts a new child last under `parentId`. */
export function keyAtEnd(snapshot: GraphSnapshot, parentId: string): string {
  const links = snapshot.childLinks.get(parentId) ?? []
  return sortKeyBetween(links.length ? links[links.length - 1].sort_key : null, null)
}

// -----------------------------------------------------------------------------
// The walk: graph → doc
// -----------------------------------------------------------------------------

export interface GraphSnapshot {
  nodes: Map<string, NodeRow>
  /** Child links per source, sorted by sort key (destination id tiebreak). */
  childLinks: Map<string, LinkRow[]>
  /**
   * The same links per destination, sorted by source id: who holds a node.
   * The reverse index is a by-product of building the snapshot, never
   * computed by scanning it — `buildGraphSnapshot` fills both directions from
   * one pass over the rows, `applyOps` maintains both per op, and every
   * reader that needs a node's parents (the delete menu's place count, the
   * basket's roots, the walk upstream) reads it in O(1).
   */
  parentLinks: Map<string, LinkRow[]>
  /**
   * The roots of the slices other people shared, in the graph the UI reads
   * (`mergeSnapshots`, `publish` in src/data/shared-mode.ts): a slice carries
   * no corpus root, so these are its notes (`opensAsNote`). Absent on the
   * user's own graph.
   */
  sharedRoots?: ReadonlySet<string>
}

/** Parent order: by source id — unique per destination, so never a tie. */
const byParent = (a: LinkRow, b: LinkRow) =>
  a.source_id < b.source_id ? -1 : a.source_id > b.source_id ? 1 : 0

/** The reverse index of a set of child-link lists: the same rows keyed by
 * destination, sorted by source id. Used wherever `childLinks` is built or
 * merged wholesale, so the two directions cannot drift. */
export function indexParents(childLinks: ReadonlyMap<string, LinkRow[]>): Map<string, LinkRow[]> {
  const parentLinks = new Map<string, LinkRow[]>()
  for (const list of childLinks.values()) {
    for (const link of list) {
      const parents = parentLinks.get(link.destination_id)
      if (parents) parents.push(link)
      else parentLinks.set(link.destination_id, [link])
    }
  }
  for (const list of parentLinks.values()) list.sort(byParent)
  return parentLinks
}

/**
 * Index rows for walking, in both directions (`childLinks` by source,
 * `parentLinks` by destination). Only `child` links participate in containment.
 *
 * **Read-time discard is enforced here**, once, for every reader: a tombstoned
 * node is not in the snapshot at all, and a link is dropped if it is itself
 * tombstoned or if either endpoint is. Deletes therefore never cascade at
 * write time — a link to a deleted node is kept in storage (it is the position
 * a restore would put the node back into) and simply not traversed.
 *
 * A link to a node that is *absent* rather than tombstoned is a different
 * thing — a dangling edge from a bad sync — and keeps its long-standing
 * behavior: it stays in the index and the walk skips over it, which is what
 * makes an ordered run break where the missing sibling was.
 */
export function buildGraphSnapshot(nodes: NodeRow[], links: LinkRow[]): GraphSnapshot {
  const nodeMap = new Map<string, NodeRow>()
  const tombstoned = new Set<string>()
  for (const node of nodes) {
    if (isTombstoned(node)) tombstoned.add(node.id)
    else nodeMap.set(node.id, node)
  }
  const childLinks = new Map<string, LinkRow[]>()
  for (const link of links) {
    if (link.kind !== CHILD_KIND) continue
    if (isTombstoned(link)) continue
    if (tombstoned.has(link.source_id) || tombstoned.has(link.destination_id)) continue
    const list = childLinks.get(link.source_id)
    if (list) list.push(link)
    else childLinks.set(link.source_id, [link])
  }
  for (const list of childLinks.values()) {
    // Deterministic sibling order even under a sort-key collision (concurrent
    // same-gap inserts on two devices): destination id breaks the tie.
    list.sort((a, b) =>
      a.sort_key < b.sort_key
        ? -1
        : a.sort_key > b.sort_key
          ? 1
          : a.destination_id < b.destination_id
            ? -1
            : 1,
    )
  }
  return { nodes: nodeMap, childLinks, parentLinks: indexParents(childLinks) }
}

/** Ordered child ids of a node. */
export function childIdsOf(graph: GraphSnapshot, id: string): string[] {
  return (graph.childLinks.get(id) ?? []).map((link) => link.destination_id)
}

/** The ids of the nodes holding a node (its parents), in source-id order. */
export function parentIdsOf(graph: GraphSnapshot, id: string): string[] {
  return (graph.parentLinks.get(id) ?? []).map((link) => link.source_id)
}

/** A node's props as an object, or null — tolerant of malformed JSON (a bad
 * row renders without its props rather than not at all). */
export function parseProps(props: string | null): BlockProps | null {
  if (props === null) return null
  try {
    const parsed: unknown = JSON.parse(props)
    return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as BlockProps)
      : null
  } catch {
    return null
  }
}

/** A walk's result: the doc, and the keys the fold rule closed — the rows
 * drawn with a chevron and nothing beneath them. `withheld` is the open
 * rows whose children were held back (`WalkOptions.withhold`): drawn with
 * a loading mark and nothing beneath them; empty otherwise. */
export interface GraphView {
  doc: BlockDoc
  collapsed: Set<string>
  withheld: Set<string>
}

/** Every occurrence open: the eager walk (export, search, the basket). */
const EVERYTHING_OPEN: ExpandedRule = () => true

/** No pivots: every row's query is down, the walk of a note today. */
const NO_PIVOTS: LinkPivots = new Map()

/** The options a walk takes. */
export interface WalkOptions {
  /** The fold rule; absent = every occurrence open. */
  expanded?: ExpandedRule
  /** The level of the roots (1 for a note's children; 0 for a focused block). */
  startLevel?: number
  /** The frame's link pivots (src/blocks/query.ts): block id → the direction
   * the rows beneath that block's rows walk. None by default, which is the
   * walk of today. */
  pivots?: LinkPivots
  /** The id of the view's own root when it is not a block in the doc (the
   * note): on the path from the start, so a root's parent that is the note
   * is never listed beneath it. With an up pivot on it, the root's own
   * parents are the doc's `upstream`, in place of the roots. */
  rootId?: string
  /** Narrow and sort the rows as the walk goes (docs/graph-walk.md, 4.5).
   * Absent = every row, in the graph's order. */
  narrowing?: WalkNarrowing
  /** Hold every open row's children back and report the row (`withheld`):
   * a fresh device between its first screen and its snapshot
   * (`DatabaseModeStatus.partial`), when the graph holds one preview child
   * per note and the list beneath a row is not the list. */
  withhold?: boolean
}

/**
 * What a narrowed walk keeps (docs/graph-walk.md, 4.5): a filter's matches,
 * their ancestors as path, and everything beneath a match; and each down
 * row's children in the sort's order. The filter is told from an index, not
 * from a walk beneath the row, so the walk stays lazy: beneath a row it
 * lists only the children in `reach` (or beneath a match), then asks the
 * fold rule as usual.
 */
export interface WalkNarrowing {
  /** The ids the filter matched; null when nothing is filtered. */
  matched: ReadonlySet<string> | null
  /** The nodes from which a match can be reached down: `ancestorClosure`
   * of `matched`. Read only when `matched` is not null. */
  reach: ReadonlySet<string>
  /** Rows kept whatever the filter says (the row in edit), as a match is
   * kept: its ancestors as path, its body whole. */
  keep?: ReadonlySet<string>
  /** How two sibling rows order, by id; null for the graph's order. */
  compare: ((a: string, b: string) => number) | null
  /** Keep the walk's roots when the filter empties them, with nothing
   * beneath (a focused block is the view's title). */
  keepRoots?: boolean
}

/** Where a row sits for a narrowing: under the filter (`narrow`), beneath a
 * match (`body`, kept whole), or in an up region (`up`, kept whole and in
 * holder order). */
type Scope = "narrow" | "body" | "up"

const NOTHING: ReadonlySet<string> = new Set()

/**
 * `ids` and every node above them over child links: the nodes from which
 * one of `ids` can be reached down. Built by walking UP over the reverse
 * index, so the cost is O(ids × their ancestors), not the size of the view.
 * The walk does not climb past `stopAt` (the view's root), whose holders
 * are not rows of the view, nor into the corpus root.
 */
export function ancestorClosure(
  graph: GraphSnapshot,
  ids: Iterable<string>,
  stopAt?: string,
): Set<string> {
  const closure = new Set<string>()
  const stack: string[] = []
  for (const id of ids) {
    if (closure.has(id) || !graph.nodes.has(id)) continue
    closure.add(id)
    stack.push(id)
  }
  while (stack.length > 0) {
    const id = stack.pop() as string
    if (id === stopAt) continue
    for (const parentId of parentIdsOf(graph, id)) {
      if (closure.has(parentId)) continue
      const parent = graph.nodes.get(parentId)
      if (!parent || isCorpusRoot(parent)) continue
      closure.add(parentId)
      stack.push(parentId)
    }
  }
  return closure
}

const sectionReaches = new WeakMap<GraphSnapshot, ReadonlySet<string>>()

/**
 * Every node from which a section can be reached down — the sections
 * themselves included (docs/graph-walk.md, 4.3 and 4.5). A section is a
 * heading block (`isHeading`). Built once per snapshot by walking up from
 * each section (`ancestorClosure`), and kept beside the snapshot, so every
 * pane reads the same set.
 */
export function sectionReach(graph: GraphSnapshot): ReadonlySet<string> {
  const known = sectionReaches.get(graph)
  if (known) return known
  const sections: string[] = []
  for (const node of graph.nodes.values()) {
    if (isHeading(asBlockType(node.type))) sections.push(node.id)
  }
  const reach = ancestorClosure(graph, sections)
  sectionReaches.set(graph, reach)
  return reach
}

/**
 * The walk: a `BlockDoc` of what `rootIds` reach over child links, in
 * sort-key order — the typed slice of the graph a view renders — descended
 * only where `expanded` says an occurrence is open.
 *
 * The walk is LAZY (the shape the results view pioneered, `resultsDoc`).
 * Every block it touches carries its complete list of children's ids — the
 * graph's, exactly, which is what draws the fold chevron and keeps a save
 * diff to nothing — but the children themselves are walked in only beneath
 * an occurrence the rule opens. A closed occurrence is a row with a chevron
 * and nothing beneath it, and its key is in `collapsed`; opening it walks
 * one more level. So the doc is O(what is on screen), however large the
 * graph, and the same call serves a note (its children as the roots, level
 * 1) and a focused block (the block as the root, level 0): a view from any
 * root is the same walk.
 *
 * - A root that does not exist is skipped; the doc's `rootBlockIds` are the
 *   roots that do, in the order given.
 * - Every walked node is in `blocks` once, however many parents name it; a
 *   block reached again by a second, open path is walked beneath it there.
 *   A dangling link (destination row missing) is dropped from its parent's
 *   `children`, exactly as the rollup has always skipped it.
 * - A node already on the current path (a loop back to a node above) is
 *   named where it is reached and never descended, so the walk ends where
 *   the loop closes (docs/graph-schema-v2.md, "Loops").
 * - Unknown node types (a newer client's) become `text`, marker-free.
 *
 * The note node itself is not part of a note's doc (see `noteDoc`); pass a
 * note id as a root and it walks like any node — a note linked under a block
 * renders as a `note` block, a board as a `board` one.
 *
 * Walked **upstream** (beneath an up pivot), a block also carries the
 * complete list of its parents' ids (`upstream`), and beneath an open row
 * the walk continues into its parents — each an upstream occurrence (`^` in the key, src/blocks/view.ts), walked on by the same
 * rule in both directions. The guard is one rule both ways
 * (docs/graph-walk.md, 3.3): the block a row came from (the row above,
 * reached the other way; the view's root at the top) is not a row beneath
 * it, which is what keeps a single-homed block's rows exactly the tree's
 * and shows only the *other* places a multi-homed block is held. Any other
 * block on the path is a looped row, so an up loop shows where it closes,
 * as a down loop does. The view is then the graph around the root, as far
 * as the folds open it.
 *
 * **Pivots** (`pivots`, docs/graph-walk.md, 3) set the query of a row by its
 * block: up, the row's holders are the rows beneath it (less the row it came
 * from), and nothing it holds; down, what it holds. The rows beneath inherit
 * the query until the next pivot. With no pivots every row walks down: the
 * tree. The fold rule still closes a pivot row (`queryAt`: a fold beats a
 * pivot), and the depth count starts again beneath a pivot row
 * (`levelBeneath`). A block reached up, or whose row walks up, carries its
 * `upstream` list. A pivot on `rootId` (the note) is the root query: up,
 * the note's holders replace its blocks as the rows (`doc.upstream`).
 *
 * **Narrowed** (`narrowing`, docs/graph-walk.md, 4.5), the walk is still
 * lazy. A filter keeps a match, its ancestors and everything beneath it:
 * beneath a down row the walk lists only the children that reach a match
 * (the index `narrowing.reach`), or every child beneath a match, and then
 * asks the fold rule as usual. A closed row carries those lists and is not
 * walked. The sort orders each down row's list as the walk builds it. An up
 * region is kept whole, in holder order (3.9). With a filter on, a down
 * loop is pruned, not shown where it closes.
 */
export function walkGraph(
  rootIds: string[],
  graph: GraphSnapshot,
  {
    expanded = EVERYTHING_OPEN,
    startLevel = 1,
    pivots = NO_PIVOTS,
    rootId,
    narrowing,
    withhold = false,
  }: WalkOptions = {},
): GraphView {
  const rule: WalkRule = { pivots, expanded }
  const blocks: Record<string, Block> = {}
  const collapsed = new Set<string>()
  const withheld = new Set<string>()
  const path = new Set<string>()
  if (rootId) path.add(rootId)

  // The narrowing (docs/graph-walk.md, 4.5). A row is held when it matched
  // or is kept; `reaches` says a row that stands is beneath a node, from the
  // indexes and with no walk beneath it. Besides the held rows, a row whose
  // pivot is up stands, as the place its region hangs from (3.9). The rows
  // kept and the pivots are few, so their closure is built here.
  const matched = narrowing?.matched ?? null
  const filtering = matched !== null
  const kept = narrowing?.keep ?? NOTHING
  const reach = narrowing?.reach ?? NOTHING
  const standing = filtering
    ? [...kept, ...[...pivots].filter(([, to]) => to === "up").map(([id]) => id)]
    : []
  const standReach = standing.length > 0 ? ancestorClosure(graph, standing, rootId) : NOTHING
  const held = (id: string) => filtering && (matched.has(id) || kept.has(id))
  const reaches = (id: string) => held(id) || reach.has(id) || standReach.has(id)
  const compare = narrowing?.compare ?? null
  const order = (ids: string[]) => (compare && ids.length > 1 ? [...ids].sort(compare) : ids)

  // The live ids a node holds, and (upstream) the live ids holding it.
  const childrenOf = (id: string) =>
    // A node listed as its own child (a corrupted row; the write side never
    // makes one) is skipped: that loop has no closing row to show. So is a
    // dangling link.
    childIdsOf(graph, id).filter((childId) => childId !== id && graph.nodes.has(childId))
  const parentsOf = (id: string) =>
    parentIdsOf(graph, id).filter((parentId) => {
      const parent = graph.nodes.get(parentId)
      // The corpus root holds notes only to order them (see ROOT_TYPE); it is
      // not a place a note appears, so it never shows as one upstream.
      return parentId !== id && parent !== undefined && !isCorpusRoot(parent)
    })

  // The children a block lists in a narrowed walk, in the sort's order.
  // Under the filter, only those that reach a held row; and with a filter
  // on, a child on the path is not listed, so a down loop ends the walk
  // with no closing row, as the filter has always pruned it.
  const narrowedChildren = (id: string, scope: Scope): string[] => {
    let ids = childrenOf(id)
    if (filtering) {
      ids = ids.filter((childId) => !path.has(childId) && (scope !== "narrow" || reaches(childId)))
    }
    return scope === "up" ? ids : order(ids)
  }

  // A block with its complete lists, built once — never walked here. In a
  // narrowed walk the first row of a block decides its lists, which are the
  // rows that pass beneath it rather than the graph's.
  const blockOf = (id: string, scope: Scope): Block | null => {
    const known = blocks[id]
    if (known) return known
    const node = graph.nodes.get(id)
    if (!node) return null
    const props = parseProps(node.props)
    // `props` only when there are any: a walked doc and a parsed one must be
    // the same object, key for key (the walk-equals-parse invariant).
    const block: Block = {
      id,
      type: asBlockType(node.type),
      text: node.text,
      ...(props ? { props } : {}),
      children: narrowing ? narrowedChildren(id, scope) : childrenOf(id),
    }
    blocks[id] = block
    return block
  }

  /** `direction` is how the row was reached (the key's mark), and `from` the
   * block it was reached from (the row above; the view's root at the top);
   * `inherited` is the query of the row above (the root query at the top),
   * and `scope` where the row above sits for the narrowing. False when the
   * row is not drawn: its node is missing, or the filter prunes it. */
  const visit = (
    id: string,
    parentKey: string | null,
    level: number,
    direction: Direction,
    inherited: Direction,
    from: string | null,
    scope: Scope,
  ): boolean => {
    // Reached again from above (or the view's own root): the loop closes
    // here, as a leaf — named, not built again, never descended. With a
    // filter on, a down loop is pruned instead.
    if (path.has(id)) return graph.nodes.has(id) && !(filtering && direction === "down")
    // The row's query: its block's pivot, or the query of the row above.
    const query = pivots.get(id) ?? inherited
    // The filter and the sort apply to down rows only: an up region is kept
    // whole, in holder order (docs/graph-walk.md, 3.9). Beneath a match,
    // every row is kept.
    const own: Scope =
      direction === "up" || query === "up" ? "up" : scope === "narrow" && held(id) ? "body" : scope
    const fresh = !(id in blocks)
    const block = blockOf(id, own)
    if (!block) return false
    // A row under the filter stands only for a held row beneath it. A
    // block already in the doc stood at another row, and stands here too.
    const pruned = filtering && own === "narrow" && fresh
    const drop = () => {
      delete blocks[id]
      return false
    }
    if (pruned && block.children.length === 0) return drop()
    const key = keyOf(parentKey, id, direction)
    if ((query === "up" || direction === "up") && !block.upstream) block.upstream = parentsOf(id)
    // A row walking down follows what it holds; one walking up (beneath an
    // up pivot), its holders only.
    const followsDown = query === "down"
    const followsUp = query === "up"
    // The block the row came from is not a row beneath it, in the other
    // direction (docs/graph-walk.md, 3.3). Any other block on the path is a
    // row, and closes its loop there as a leaf. The view's own root is not a
    // block in the doc, so it is never a row against the row's direction.
    const skip = (otherId: string) => otherId === from || otherId === rootId
    const beneathDown = !followsDown
      ? []
      : direction === "up"
        ? block.children.filter((childId) => !skip(childId))
        : block.children
    const beneathUp = !followsUp
      ? []
      : (block.upstream ?? []).filter((parentId) =>
          direction === "down" ? !skip(parentId) : parentId !== rootId,
        )
    if (beneathDown.length === 0 && beneathUp.length === 0) return true
    const row = { key, id, level, type: block.type }
    // A closed row is not walked: under the filter, the index has said a
    // held row is beneath it.
    if (queryAt(rule, row, query).type === "collapse") {
      collapsed.add(key)
      return true
    }
    // Children not in hand yet: the row stands, open, with nothing beneath
    // it and a loading mark (`BlockEditor.loading`), never a partial list.
    if (withhold && followsDown) {
      withheld.add(id)
      block.children = []
      return true
    }
    const next = levelBeneath(rule, row)
    path.add(id)
    const shown = beneathDown.filter((childId) => visit(childId, key, next, "down", query, id, own))
    if (pruned) {
      // The index says a held row is beneath, but a loop can hide it: the
      // row then has nothing to stand for.
      if (shown.length === 0) {
        path.delete(id)
        return drop()
      }
      block.children = shown
    }
    for (const parentId of beneathUp) visit(parentId, key, next, "up", query, id, "up")
    path.delete(id)
    return true
  }

  // A root the filter emptied, kept when the view is rooted on it: its
  // block, with nothing beneath it.
  const keepRoot = (id: string): boolean => {
    if (!narrowing?.keepRoots || !filtering) return false
    const block = blockOf(id, "narrow")
    if (!block) return false
    block.children = []
    return true
  }

  // The root query: the pivot on the view's own root (the note), down when
  // there is none. A focused block is a root row, and reads its own pivot.
  const rootQuery = rootId ? rootDirection(pivots, rootId) : "down"
  const rootBlockIds =
    rootQuery === "up"
      ? []
      : order(rootIds).filter(
          (id) =>
            visit(id, null, startLevel, "down", "down", rootId ?? null, "narrow") || keepRoot(id),
        )
  const doc: BlockDoc = { props: null, rootBlockIds, blocks }
  if (rootQuery === "up" && rootId) {
    // The root's own parents: rows after the roots, at the roots' level.
    const upstream = parentsOf(rootId)
    doc.upstream = upstream.filter((parentId) =>
      visit(parentId, null, startLevel, "up", rootQuery, rootId, "up"),
    )
  }
  return { doc, collapsed, withheld }
}

/** The eager walk: everything `rootIds` reach, every occurrence open. */
export function docFromGraph(rootIds: string[], graph: GraphSnapshot): BlockDoc {
  return walkGraph(rootIds, graph).doc
}

/**
 * A note's doc — what the note page edits: the note's children as the roots,
 * and the note's props (with `title` put back from the note node's `text` —
 * `note-identity.ts`) as the doc's props, so `docToParts` of this doc is the
 * note's rows and `serialize` of it is the note's rollup. A projection of any
 * node, as the markdown export is: whether the node is a note — opens as a
 * page — is `noteView`'s question. Null when the node does not exist.
 */
export function noteDoc(noteId: string, graph: GraphSnapshot): BlockDoc | null {
  return walkNoteView(noteId, graph)?.doc ?? null
}

/**
 * A note's view: `noteDoc`, walked lazily by the reader's fold rule — the
 * note page's doc, and the keys it folded. Null when the node does not
 * exist or is not a note (`opensAsNote`): a demoted note opens focused in a
 * note, never as a page. Without a rule, every occurrence is open.
 */
export function noteView(
  noteId: string,
  graph: GraphSnapshot,
  expanded?: ExpandedRule,
  pivots?: LinkPivots,
  narrowing?: WalkNarrowing,
  withhold?: boolean,
): GraphView | null {
  if (!opensAsNote(graph, noteId)) return null
  return walkNoteView(noteId, graph, expanded, pivots, narrowing, withhold)
}

/** The walk of a node as a page (`noteView`, `noteDoc`), whatever it is. */
function walkNoteView(
  noteId: string,
  graph: GraphSnapshot,
  expanded?: ExpandedRule,
  pivots?: LinkPivots,
  narrowing?: WalkNarrowing,
  withhold?: boolean,
): GraphView | null {
  const note = graph.nodes.get(noteId)
  if (!note) return null
  const entries = noteEntries(note.props)
  const title = emittedNoteTitle(note.id, note.text)
  const props = title !== null ? { title, ...(entries ?? {}) } : entries
  // Held back whole: the note's own rows are not in hand either (a fresh
  // device before its snapshot holds one preview child), so the page shows
  // a skeleton for the note, never that one child as its outline.
  if (withhold) {
    return {
      doc: { props, rootBlockIds: [], blocks: {} },
      collapsed: new Set(),
      withheld: new Set([noteId]),
    }
  }
  const { doc, collapsed, withheld } = walkGraph(childIdsOf(graph, noteId), graph, {
    expanded,
    pivots,
    rootId: noteId,
    narrowing,
  })
  return { doc: { ...doc, props }, collapsed, withheld }
}

/**
 * **The Root frame's rows** (docs/graph-walk.md, decision 5): the notes —
 * the live blocks the corpus root holds, in `sort_key` order, whatever
 * their type (docs/tenant-root.md, step 2). There is no fallback to the
 * type: a block the root does not hold is not a row, and the root holds
 * every note since migrations/0035. `exclude` leaves notes out by id: the
 * notes other people shared, which are listed apart. They are the doc roots
 * of the Root frame's walk (`rootView`).
 */
export function rootChildIds(graph: GraphSnapshot, exclude?: ReadonlySet<string>): string[] {
  const rows: string[] = []
  const seen = new Set<string>()
  for (const id of childIdsOf(graph, CORPUS_ROOT_ID)) {
    if (seen.has(id) || !graph.nodes.has(id) || (exclude?.has(id) ?? false)) continue
    seen.add(id)
    rows.push(id)
  }
  return rows
}

/**
 * **The Root frame's view** (docs/graph-walk.md, decision 5): the walk of
 * the corpus root, as `noteView` walks a note. Its rows are `rootChildIds`,
 * and each note row walks to its blocks by the same rule as any row. The doc has no props: Root's
 * name is its label (`ROOT_LABEL`), not node text. The corpus root node
 * may not exist yet (it is made by the first move, `moveNoteOps`): the view
 * is there all the same.
 */
export function rootView(
  graph: GraphSnapshot,
  expanded?: ExpandedRule,
  pivots?: LinkPivots,
  narrowing?: WalkNarrowing,
  exclude?: ReadonlySet<string>,
  withhold?: boolean,
): GraphView {
  return walkGraph(rootChildIds(graph, exclude), graph, {
    expanded,
    pivots,
    rootId: CORPUS_ROOT_ID,
    narrowing,
    withhold,
  })
}

/**
 * A block's view — the focused page: the block as the doc's one root, at
 * level 0 (always open; the editor draws it as the view's title), its
 * children the rows at level 1, walked by the same rule as a note is. A view
 * from any root is the same walk. Null when the block does not exist. Any
 * block focuses, whatever its type: a demoted note is a block like any
 * other (docs/tenant-root.md), and a note held as a row focuses there too.
 */
export function blockView(
  blockId: string,
  graph: GraphSnapshot,
  expanded?: ExpandedRule,
  pivots?: LinkPivots,
  narrowing?: WalkNarrowing,
  withhold?: boolean,
): GraphView | null {
  const node = graph.nodes.get(blockId)
  if (!node) return null
  return walkGraph([blockId], graph, { expanded, startLevel: 0, pivots, narrowing, withhold })
}

/**
 * The ids from a root down to a block — the roots' child first, the block
 * last — by the shortest chain of child links, or null when the root does
 * not reach the block. Empty when the block IS the root. Found by walking
 * UP from the block over the reverse index, so the cost tracks the block's
 * depth, not the size of what the root holds; what a view uses to open the
 * folds along the way to a block it must show (stepping back onto it).
 */
export function pathToBlock(
  graph: GraphSnapshot,
  rootId: string,
  blockId: string,
): string[] | null {
  if (rootId === blockId) return []
  if (!graph.nodes.has(blockId)) return null
  // Breadth-first upward: the first time the root is met is a shortest chain.
  const via = new Map<string, string>([[blockId, blockId]])
  const queue = [blockId]
  for (let i = 0; i < queue.length; i += 1) {
    const id = queue[i]
    for (const parent of parentIdsOf(graph, id)) {
      if (via.has(parent)) continue
      via.set(parent, id)
      if (parent === rootId) {
        const chain: string[] = []
        for (let at = id; at !== blockId; at = via.get(at) as string) chain.push(at)
        chain.push(blockId)
        return chain
      }
      queue.push(parent)
    }
  }
  return null
}

/** A note row's props as entries — an object even when empty, null for none
 * or malformed. */
function noteEntries(props: string | null): BlockProps | null {
  if (props === null) return null
  try {
    const parsed: unknown = JSON.parse(props)
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return null
    return parsed as BlockProps
  } catch {
    return null
  }
}

/**
 * Render one note node to markdown — the canonical serialization, exactly the
 * bytes the editor's `serialize` would produce for the same outline, because
 * it IS that: the note's doc, serialized. A node reached from two parents
 * renders fully in both places (that is the feature). Returns null when the
 * note node does not exist.
 */
export function rollup(noteId: string, graph: GraphSnapshot): string | null {
  const doc = noteDoc(noteId, graph)
  return doc ? serialize(doc) : null
}

/**
 * The same projection from a block root — the rollup of the focused page: the
 * block's own line, then everything beneath it, exactly the rows that view
 * shows. Focused in, this is what a note-level action works on, so what is
 * copied is what is on screen rather than the whole note it came from.
 * Returns null for a block the graph does not hold.
 */
export function blockRollup(blockId: string, graph: GraphSnapshot): string | null {
  const node = graph.nodes.get(blockId)
  if (!node) return null
  return serialize(docFromGraph([blockId], graph))
}

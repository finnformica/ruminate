import {
  CORPUS_ROOT_ID,
  ROOT_TYPE,
  isRootHeld,
  keyAtEnd,
  sortKeyBetween,
  type GraphSnapshot,
} from "./graph"
import type { Op } from "./ops"

/**
 * **The tenant root** (docs/tenant-root.md): the block `corpus_root`, one
 * per tenant, whose `child` links are the notes. A note is a position — a
 * block the root holds (`isRootHeld`) — not a type. Step 1 made the root
 * hold every note (migrations/0035); step 2 reads it as the truth, so the
 * two gestures that move a block to the top level and back write the root
 * link and nothing else: a promoted `h1` stays an `h1`. Step 3 takes the
 * note type away: a page is made by its root link (`rootLinkOps`), which
 * everything that makes one writes with it.
 */

/** The ops that put the corpus root in the graph, or none when it is
 * already there. Production has held one per tenant since migration 0035;
 * the sample graph gets one with the first root link. */
export function ensureRootOps(snapshot: GraphSnapshot): Op[] {
  if (snapshot.nodes.has(CORPUS_ROOT_ID)) return []
  return [{ op: "create", id: CORPUS_ROOT_ID, type: ROOT_TYPE, text: "", props: null }]
}

/**
 * **Promote to note**: the root holds the block, last in its order. The
 * block keeps its id, type, text, props, children and every other parent:
 * it is now a note AND a row where it was. Nothing for the root itself, a
 * block the graph lacks, or one the root already holds.
 */
export function promoteOps(snapshot: GraphSnapshot, id: string): Op[] {
  if (!snapshot.nodes.has(id) || id === CORPUS_ROOT_ID || isRootHeld(snapshot, id)) return []
  return [
    ...ensureRootOps(snapshot),
    {
      op: "link",
      source: CORPUS_ROOT_ID,
      destination: id,
      sortKey: keyAtEnd(snapshot, CORPUS_ROOT_ID),
    },
  ]
}

/**
 * **Demote**: the root lets the block go, whatever its type — a board or a
 * tracker as much as a note. It stays wherever else it is held; held by
 * nothing, it shows in the root's Unassigned basket (`basketRootIds`). Its
 * type is not touched. Nothing for a block the root does not hold.
 */
export function demoteOps(snapshot: GraphSnapshot, id: string): Op[] {
  if (!isRootHeld(snapshot, id)) return []
  return [{ op: "unlink", source: CORPUS_ROOT_ID, destination: id }]
}

/**
 * The root links that make these blocks pages, after the last of the
 * root's order and in the order given, with the root itself when the graph
 * has none. A block the root already holds, the root itself and a repeated
 * id are left out. What makes a page (a title typed on an empty page, New
 * note, New board, a tracker, a restore, the MCP server's `create_note`)
 * writes these with its `create`: nothing else says a block is a page.
 */
export function rootLinkOps(snapshot: GraphSnapshot, ids: readonly string[]): Op[] {
  const made = [...new Set(ids)].filter(
    (id) => id !== CORPUS_ROOT_ID && !isRootHeld(snapshot, id),
  )
  if (made.length === 0) return []
  const links: Op[] = []
  let last: string | null = null
  const end = keyAtEnd(snapshot, CORPUS_ROOT_ID)
  for (const id of made) {
    const sortKey: string = last === null ? end : sortKeyBetween(last, null)
    links.push({ op: "link", source: CORPUS_ROOT_ID, destination: id, sortKey })
    last = sortKey
  }
  return [...ensureRootOps(snapshot), ...links]
}

/**
 * The root links for rows added at the top level of the notes page (a paste
 * or a drop there, docs/tenant-root.md, step 3): each `added` id in `order`
 * is put just after the row before it — a row the root holds, or one added
 * here — and before whatever the root holds next, so a row the page did
 * not show keeps its place. An id the root already holds is left out.
 */
export function rootLinksAt(
  snapshot: GraphSnapshot,
  order: readonly string[],
  added: ReadonlySet<string>,
): Op[] {
  const links = snapshot.childLinks.get(CORPUS_ROOT_ID) ?? []
  const keyOf = new Map(links.map((link) => [link.destination_id, link.sort_key]))
  const ops: Op[] = []
  let before: string | null = null
  for (const id of order) {
    if (!added.has(id) || keyOf.has(id)) {
      before = keyOf.get(id) ?? before
      continue
    }
    const after: string | null =
      links.find((link) => before === null || link.sort_key > before)?.sort_key ?? null
    const sortKey = sortKeyBetween(before, after)
    ops.push({ op: "link", source: CORPUS_ROOT_ID, destination: id, sortKey })
    keyOf.set(id, sortKey)
    before = sortKey
  }
  return ops.length === 0 ? [] : [...ensureRootOps(snapshot), ...ops]
}

import {
  CORPUS_ROOT_ID,
  ROOT_TYPE,
  isNoteType,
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
 * hold every note (migrations/0035, and `withRootLinks` for every note made
 * from here on); step 2 reads it as the truth, so the two gestures that
 * move a block to the top level and back write the root link and nothing
 * else: a promoted `h1` stays an `h1`.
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
 * The batch with a root link for every note it creates (`create` of a note
 * kind) that neither the graph nor the batch already holds under the root,
 * each after the last — so every note made through the write seam
 * (`useApplyOps`) is a root child from the start, and the root stays
 * complete after migration 0035. A batch that creates no note is returned
 * as it is.
 */
export function withRootLinks(snapshot: GraphSnapshot, ops: readonly Op[]): Op[] {
  const held = new Set<string>()
  for (const op of ops)
    if (op.op === "link" && op.source === CORPUS_ROOT_ID) held.add(op.destination)
  const made: string[] = []
  for (const op of ops) {
    if (op.op !== "create" || !isNoteType(op.type) || op.id === CORPUS_ROOT_ID) continue
    if (held.has(op.id) || isRootHeld(snapshot, op.id)) continue
    held.add(op.id)
    made.push(op.id)
  }
  if (made.length === 0) return [...ops]
  const links: Op[] = []
  let last: string | null = null
  const end = keyAtEnd(snapshot, CORPUS_ROOT_ID)
  for (const id of made) {
    const sortKey: string = last === null ? end : sortKeyBetween(last, null)
    links.push({ op: "link", source: CORPUS_ROOT_ID, destination: id, sortKey })
    last = sortKey
  }
  return [...ops, ...ensureRootOps(snapshot), ...links]
}

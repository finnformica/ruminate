import {
  CORPUS_ROOT_ID,
  NOTE_TYPE,
  ROOT_TYPE,
  isNoteType,
  keyAtEnd,
  parentIdsOf,
  sortKeyBetween,
  type GraphSnapshot,
} from "./graph"
import type { Op } from "./ops"

/**
 * **The tenant root** (docs/tenant-root.md): the block `corpus_root`, one
 * per tenant, whose `child` links are the notes. A note is a position — a
 * block the root holds — not a type. This is step 1 of 3: the root holds
 * every note (migrations/0035, and `withRootLinks` for every note made
 * from here on), and two gestures move a block to the top level and back.
 * Nothing reads the root as the truth yet: the lists still read the type
 * (`rootChildIds`, `isNoteType`), so until step 2 the gestures also set
 * the type the lists look for. That type change is TEMPORARY and goes with
 * step 2 (docs/tenant-root.md, 3.3).
 */

/** Does the root hold this block with a live link? */
export function isRootHeld(snapshot: GraphSnapshot, id: string): boolean {
  return parentIdsOf(snapshot, id).includes(CORPUS_ROOT_ID)
}

/** The ops that put the corpus root in the graph, or none when it is
 * already there. Production has held one per tenant since migration 0035;
 * the sample graph gets one with the first root link. */
export function ensureRootOps(snapshot: GraphSnapshot): Op[] {
  if (snapshot.nodes.has(CORPUS_ROOT_ID)) return []
  return [{ op: "create", id: CORPUS_ROOT_ID, type: ROOT_TYPE, text: "", props: null }]
}

/**
 * **Promote to note**: the root holds the block, last in its order. The
 * block keeps its id, text, props, children and every other parent: it is
 * now a note AND a row where it was. A block that is not a note kind takes
 * the `note` type, so today's lists show it at once (temporary, step 2).
 * Nothing for the root itself, a block the graph lacks, or one the root
 * already holds.
 */
export function promoteOps(snapshot: GraphSnapshot, id: string): Op[] {
  const node = snapshot.nodes.get(id)
  if (!node || id === CORPUS_ROOT_ID || isRootHeld(snapshot, id)) return []
  return [
    ...ensureRootOps(snapshot),
    {
      op: "link",
      source: CORPUS_ROOT_ID,
      destination: id,
      sortKey: keyAtEnd(snapshot, CORPUS_ROOT_ID),
    },
    ...(isNoteType(node.type) ? [] : [{ op: "setType", id, type: NOTE_TYPE } as Op]),
  ]
}

/**
 * Can the block be demoted in this step? The root holds it and its type is
 * `note`: a board or a tracker keeps its kind as its type, and until step 2
 * reads the root, removing its root link alone changes nothing on screen.
 */
export function canDemote(snapshot: GraphSnapshot, id: string): boolean {
  return snapshot.nodes.get(id)?.type === NOTE_TYPE && isRootHeld(snapshot, id)
}

/**
 * **Demote**: the root lets the block go. It stays wherever else it is
 * held; held by nothing, it shows in the root's Unassigned basket
 * (`basketRootIds`). Its `note` type becomes `text`, the plain block type,
 * so today's lists drop it at once (temporary, step 2). Nothing where
 * `canDemote` says no.
 */
export function demoteOps(snapshot: GraphSnapshot, id: string): Op[] {
  if (!canDemote(snapshot, id)) return []
  return [
    { op: "unlink", source: CORPUS_ROOT_ID, destination: id },
    { op: "setType", id, type: "text" },
  ]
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

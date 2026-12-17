import type { BlockDoc } from "../blocks/types"
import { CORPUS_ROOT_ID, docFromGraph, docToParts, isCorpusRoot, type GraphSnapshot } from "./graph"
import { noteIds, parentsIndex, partsToOps, reachableFrom, type Op } from "./ops"

/**
 * The Unassigned basket (docs/graph-schema-v2.md, "Delete";
 * docs/tenant-root.md, step 3).
 *
 * A block is in the corpus by being reachable from the tenant root; a block
 * that nothing the root reaches holds any more — its parent was deleted, or
 * its last link removed, or a page that held it was demoted — would
 * otherwise be invisible. There is ONE basket, beneath the notes page (the
 * Root frame), holding every such block, where it can be edited, pasted back
 * into the outline (which links it, and so takes it out of the basket) or
 * deleted for good. Removing a row in the outline is how a block gets here
 * (`docToOps` unlinks, never deletes); removing a row here is the delete.
 *
 * "The root does not reach it" — not "it has no parent": two blocks that
 * hold each other and have lost their link to every page both have a
 * parent, yet neither can be seen. Reachability from the root catches both.
 */

/** Ids of the live blocks the root does not reach through any chain of
 * links. A slice someone shared carries no root of the reader's: what its
 * root reaches is theirs, never in the reader's basket. */
export function unassignedIds(snapshot: GraphSnapshot): Set<string> {
  const notes = [...noteIds(snapshot), ...(snapshot.sharedRoots ?? [])]
  const reached = reachableFrom(snapshot, notes)
  for (const id of notes) reached.add(id)
  const out = new Set<string>()
  for (const node of snapshot.nodes.values()) {
    // The corpus root is reached by nothing — it holds notes rather than
    // being held (see ROOT_TYPE) — so the basket would otherwise claim it.
    if (isCorpusRoot(node)) continue
    if (!reached.has(node.id)) out.add(node.id)
  }
  return out
}

/**
 * The roots of the basket, in the order they are shown: the unassigned
 * blocks that no other unassigned block holds, most recently changed first.
 * A loop of unassigned blocks (each holding the other) has no such root;
 * its oldest-id member is promoted so the loop is shown at all.
 */
export function basketRootIds(snapshot: GraphSnapshot): string[] {
  const unassigned = unassignedIds(snapshot)
  if (unassigned.size === 0) return []
  const parentsOf = parentsIndex(snapshot)
  const roots = [...unassigned].filter(
    (id) => ![...(parentsOf.get(id) ?? [])].some((parent) => unassigned.has(parent)),
  )
  // Promote a member of any loop the roots do not reach.
  let covered = reachableFrom(snapshot, roots)
  const stranded = () =>
    [...unassigned].filter((id) => !covered.has(id) && !roots.includes(id)).sort()
  for (let left = stranded(); left.length > 0; left = stranded()) {
    roots.push(left[0])
    covered = reachableFrom(snapshot, roots)
  }
  const stamp = (id: string) => snapshot.nodes.get(id)?.updated_at ?? 0
  return roots.sort((a, b) => stamp(b) - stamp(a) || (a < b ? -1 : 1))
}

/** The basket as a doc: its roots and what they hold. */
export function basketDoc(snapshot: GraphSnapshot): BlockDoc {
  return docFromGraph(basketRootIds(snapshot), snapshot)
}

/**
 * The batch that makes the graph hold `doc` as the basket — the
 * same diff as `docToOps` (text, type, order, a deleted root), except that
 * the roots hang from nothing: the basket is not the outline. A basket block
 * the doc no longer names, that nothing holds, is deleted; what it held
 * stays in the basket.
 */
export function basketToOps(doc: BlockDoc, snapshot: GraphSnapshot): Op[] {
  const noteId = CORPUS_ROOT_ID
  const before = basketDoc(snapshot)
  const { nodes, childrenOf } = docToParts(noteId, doc, 0)
  // The root node and its order are the outline's business, not the
  // basket's: drop them so the diff touches only the basket's blocks.
  const blocks = nodes.filter((node) => node.id !== noteId)
  childrenOf.delete(noteId)
  // A row removed here is deleted: there is nothing to unlink it from, and
  // the basket is where a block is deleted for good.
  return partsToOps(
    noteId,
    blocks,
    childrenOf,
    snapshot,
    new Set(Object.keys(before.blocks)),
    "delete",
  )
}

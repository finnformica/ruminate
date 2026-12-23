import type { BlockDoc } from "../blocks/types"
import { docFromGraph, type GraphSnapshot } from "../data/graph"

/**
 * Resolve block ids to their LIVE subtree from the graph — the lookup behind
 * "paste as link" (docs/graph-storage.md). Paste must insert the node's
 * current content, never the clipboard bytes: a stale clipboard must not
 * LWW-clobber the live node on the next write.
 *
 * Each resolved id maps to its whole subtree as the graph holds it, ids,
 * types and props intact — a doc, not markdown, so a block whose data is
 * more than a line of text (a link block's address, a diagram's board)
 * arrives as itself and the next write leaves it as it is. An id the graph
 * no longer holds maps to null (deleted since copy; the caller falls back
 * to the clipboard-embedded content).
 */
export function resolveBlockSubtrees(
  snapshot: GraphSnapshot,
  ids: string[],
): Record<string, BlockDoc | null> {
  const out: Record<string, BlockDoc | null> = {}
  for (const id of ids) {
    out[id] = snapshot.nodes.has(id) ? docFromGraph([id], snapshot) : null
  }
  return out
}

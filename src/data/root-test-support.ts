import type { LinkRow, NodeRow } from "../../worker/handlers/replica-payload"
import { CHILD_KIND, CORPUS_ROOT_ID, ROOT_TYPE } from "./graph"
import { generateNKeysBetween } from "fractional-indexing"

/**
 * The rows of a tenant root holding these notes, in this order: the root
 * node and one `child` link to each (docs/tenant-root.md). A note is a block
 * the root holds, so a fixture built from rows needs these beside its notes,
 * as every corpus has held them since migrations/0035.
 */
export function rootRows(
  noteIds: readonly string[],
  updatedAt = 1,
): { nodes: NodeRow[]; links: LinkRow[] } {
  const keys = generateNKeysBetween(null, null, noteIds.length)
  return {
    nodes: [{ id: CORPUS_ROOT_ID, type: ROOT_TYPE, text: "", props: null, updated_at: updatedAt }],
    links: noteIds.map((id, index) => ({
      source_id: CORPUS_ROOT_ID,
      destination_id: id,
      kind: CHILD_KIND,
      sort_key: keys[index],
      updated_at: updatedAt,
    })),
  }
}

import { CORPUS_ROOT_ID, keyAtEnd, type GraphSnapshot } from "./graph"
import type { Op } from "./ops"
import { ensureRootOps } from "./tenant-root"

/**
 * **New diagram** (the New menu, docs/diagrams.md): a `diagram` block the
 * root holds, last in its order — a note whose page is the drawing. It is
 * made empty and untitled; its page opens it to draw. The root link is
 * written here, as Promote writes one (`src/data/tenant-root.ts`): a
 * diagram is not a note type, so the write seam adds none for it.
 */
export function newDiagramOps(snapshot: GraphSnapshot, id: string): Op[] {
  return [
    { op: "create", id, type: "diagram", text: "", props: null },
    ...ensureRootOps(snapshot),
    {
      op: "link",
      source: CORPUS_ROOT_ID,
      destination: id,
      sortKey: keyAtEnd(snapshot, CORPUS_ROOT_ID),
    },
  ]
}

import { rootChildIds, type GraphSnapshot } from "../data/graph"

/**
 * What is upstream of each block: the notes that reach it through child
 * links. Under the graph model a node can have several (docs/graph-storage.md,
 * "Mirroring"), so a block pasted as a link is upstream of two notes, and a
 * block that was merely duplicated is upstream of one under a fresh id. That
 * difference is invisible in the rendered text; this index is what makes it
 * visible (the developer-mode block metadata, `src/hooks/is-developer.ts`).
 */
export type UpstreamIndex = ReadonlyMap<string, readonly string[]>

export function buildUpstreamIndex(snapshot: GraphSnapshot): UpstreamIndex {
  const index = new Map<string, string[]>()
  // The pages: the root's children, and the roots of slices shared with
  // the reader, which carry no root (docs/tenant-root.md).
  const pages = new Set([...rootChildIds(snapshot), ...(snapshot.sharedRoots ?? [])])
  for (const pageId of pages) {
    const seen = new Set<string>()
    const stack = [pageId]
    while (stack.length > 0) {
      const id = stack.pop() as string
      for (const link of snapshot.childLinks.get(id) ?? []) {
        const child = link.destination_id
        if (seen.has(child)) continue
        seen.add(child)
        const upstream = index.get(child)
        if (!upstream) index.set(child, [pageId])
        else if (!upstream.includes(pageId)) upstream.push(pageId)
        stack.push(child)
      }
    }
  }
  return index
}

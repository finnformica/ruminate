import { isTombstoned, type LinkRow, type NodeRow } from "../../worker/handlers/replica-payload"
import type { NoteId } from "../schema"
import {
  BOARD_TYPE,
  CHILD_KIND,
  CORPUS_ROOT_ID,
  PAGE_TYPE,
  ROOT_LINKS_SINCE,
  ROOT_TYPE,
  isLegacyBoard,
  sortKeyBetween,
  wasNoteType,
} from "./graph"
import { emittedNoteTitle } from "./note-identity"
import type { Op } from "./ops"

/**
 * Recently deleted notes, and putting one back.
 *
 * A delete never removes a row (docs/graph-storage.md, "Remove = unlink,
 * delete is explicit"): deleting a note stamps `deleted_at` on its node and
 * on every block the delete took with it (`deleteNoteOps`), all with the one
 * timestamp of the write that landed them, and leaves every link row in
 * place. So the rows the store hands back with tombstones included
 * (`NoteStore.getAllRows`) still hold the whole note, and the restore is the
 * reverse of the delete: re-create the note and the blocks stamped with it,
 * and re-link them along the links that were kept.
 *
 * Which blocks "were stamped with it": one flush can land several deletes
 * under one stamp, so the stamp alone is not enough. The blocks a note takes
 * with it are the ones it reaches, so a restore walks the retained links
 * out from the note, taking only blocks that share the note's stamp — a
 * block deleted on its own earlier stays deleted, and a live block is left
 * as it is, still linked from the revived note as it was before. A delete
 * before step 2 of docs/tenant-root.md also took the note's basket, which
 * no link reaches; it comes back by the stamp alone, when no other note
 * shares it (the register that named the basket's note is history, and is
 * not read).
 */

/** The corpus rows a restore reads: `getAllRows` (views are not needed). */
export interface CorpusRows {
  nodes: readonly NodeRow[]
  links: readonly LinkRow[]
}

export interface DeletedNote {
  id: NoteId
  /** The note's title as it was; the id when it had none. */
  title: string
  /** When it was deleted (ms epoch). */
  deletedAt: number
  /** How many blocks come back with it. */
  blocks: number
}

/** The corpus root's link rows, by the id each names: live (`true`) or
 * deleted (`false`). A delete keeps its links, so a deleted note keeps a
 * live root link (docs/tenant-root.md); Demote deletes it. */
function rootLinksIn(rows: CorpusRows): Map<string, boolean> {
  const links = new Map<string, boolean>()
  for (const link of rows.links) {
    if (link.source_id !== CORPUS_ROOT_ID || link.kind !== CHILD_KIND) continue
    links.set(link.destination_id, !isTombstoned(link))
  }
  return links
}

/**
 * Was this node a note when it was deleted? Its root link row says so: a
 * live one, yes; a deleted one (a demoted note), no. A node no root link row
 * names, deleted before `ROOT_LINKS_SINCE` (migration 0035, which links no
 * deleted note), is judged by the type of that time, so an old delete can
 * still be undone. Deleted since, it was no page: only a root link made one.
 */
const wasNote = (node: NodeRow, rootLinks: ReadonlyMap<string, boolean>) =>
  rootLinks.get(node.id) ??
  (node.deleted_at !== undefined &&
    node.deleted_at < ROOT_LINKS_SINCE &&
    wasNoteType(node.type))

/** The type a block comes back with: its own, except the old `note`, which
 * is gone (docs/tenant-root.md, step 3) — a plain page, or a board for a
 * board from before migrations/0020. */
const restoredType = (node: NodeRow): string =>
  node.type !== "note" ? node.type : isLegacyBoard(node) ? BOARD_TYPE : PAGE_TYPE

/** The deleted notes the rows hold, newest deletion first. */
export function deletedNotesOf(rows: CorpusRows): DeletedNote[] {
  const notes: DeletedNote[] = []
  const rootLinks = rootLinksIn(rows)
  for (const node of rows.nodes) {
    if (!wasNote(node, rootLinks) || !isTombstoned(node)) continue
    notes.push({
      id: node.id,
      title: emittedNoteTitle(node.id, node.text) ?? node.id,
      deletedAt: node.deleted_at as number,
      blocks: revivedIdsOf(node, rows).size - 1,
    })
  }
  return notes.sort((a, b) => b.deletedAt - a.deletedAt || (a.id < b.id ? -1 : 1))
}

/**
 * The batch that restores a deleted note: a `create` for the note and each
 * block that went with it, and a `link` for every retained link between two
 * of them, or between one of them and a live node (the corpus root's link
 * to the note, so it keeps its place in the order; a block another note
 * also holds, so it hangs beneath both again). A note no root link row names
 * (deleted before migration 0035) gets one, last. Empty for a note the rows do
 * not hold, or hold live. Applying it to the graph the rows describe yields
 * the note as it was before its delete, less the links unlinked before then
 * — those were tombstoned in their own right and stay so.
 */
export function restoreNoteOps(noteId: NoteId, rows: CorpusRows): Op[] {
  const note = rows.nodes.find((node) => node.id === noteId)
  const rootLinks = rootLinksIn(rows)
  if (!note || !wasNote(note, rootLinks) || !isTombstoned(note)) return []
  const nodes = new Map(rows.nodes.map((node) => [node.id, node]))
  const revived = revivedIdsOf(note, rows)
  const alive = (id: string) => {
    if (revived.has(id)) return true
    const node = nodes.get(id)
    return node !== undefined && !isTombstoned(node)
  }
  const ops: Op[] = []
  for (const id of revived) {
    const node = nodes.get(id) as NodeRow
    ops.push({
      op: "create",
      id,
      type: restoredType(node),
      text: node.text,
      props: node.props,
    })
  }
  for (const link of rows.links) {
    if (isTombstoned(link) || link.kind !== CHILD_KIND) continue
    if (!revived.has(link.source_id) && !revived.has(link.destination_id)) continue
    if (!alive(link.source_id) || !alive(link.destination_id)) continue
    ops.push({
      op: "link",
      source: link.source_id,
      destination: link.destination_id,
      sortKey: link.sort_key,
    })
  }
  // A note deleted before the root held every note comes back as a page:
  // the root holds it, last in its order, as `rootLinkOps` puts a new one.
  if (!rootLinks.has(noteId)) {
    const root = nodes.get(CORPUS_ROOT_ID)
    if (!root || isTombstoned(root)) {
      ops.push({ op: "create", id: CORPUS_ROOT_ID, type: ROOT_TYPE, text: "", props: null })
    }
    let last: string | null = null
    for (const link of rows.links) {
      if (link.source_id !== CORPUS_ROOT_ID || link.kind !== CHILD_KIND || isTombstoned(link)) {
        continue
      }
      if (last === null || link.sort_key > last) last = link.sort_key
    }
    ops.push({
      op: "link",
      source: CORPUS_ROOT_ID,
      destination: noteId,
      sortKey: sortKeyBetween(last, null),
    })
  }
  return ops
}

/** The note and every block its delete took with it (see the module note):
 * the nodes sharing its stamp that the retained links reach from it or from
 * its basket by the stamp alone — never another note (`wasNote`); a demoted note
 * or board is a block, and comes back with the note that held it. */
function revivedIdsOf(note: NodeRow, rows: CorpusRows): Set<string> {
  const stamp = note.deleted_at
  const rootLinks = rootLinksIn(rows)
  const nodes = new Map(rows.nodes.map((node) => [node.id, node]))
  const children = new Map<string, string[]>()
  for (const link of rows.links) {
    if (isTombstoned(link) || link.kind !== CHILD_KIND) continue
    let list = children.get(link.source_id)
    if (!list) children.set(link.source_id, (list = []))
    list.push(link.destination_id)
  }
  const revived = new Set<string>([note.id])
  const stack: string[] = [note.id]
  // The basket's roots: blocks of the stamp that no live block holds (a
  // block deleted on its own from a live parent in the same flush is not).
  const held = new Set<string>()
  for (const link of rows.links) {
    const source = nodes.get(link.source_id)
    if (!isTombstoned(link) && source && !isTombstoned(source)) held.add(link.destination_id)
  }
  const batch = rows.nodes.filter((node) => node.deleted_at === stamp)
  if (!batch.some((node) => node.id !== note.id && wasNote(node, rootLinks))) {
    for (const node of batch) {
      if (revived.has(node.id) || held.has(node.id) || wasNote(node, rootLinks)) continue
      revived.add(node.id)
      stack.push(node.id)
    }
  }
  while (stack.length > 0) {
    const id = stack.pop() as string
    for (const child of children.get(id) ?? []) {
      if (revived.has(child)) continue
      const node = nodes.get(child)
      if (!node || wasNote(node, rootLinks) || node.deleted_at !== stamp) continue
      revived.add(child)
      stack.push(child)
    }
  }
  return revived
}

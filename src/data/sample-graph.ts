import type { LinkRow, NodeRow } from "../../worker/handlers/replica-payload"
import { generateNKeysBetween } from "fractional-indexing"
import type { BlockType } from "../blocks/types"
import {
  CHILD_KIND,
  CORPUS_ROOT_ID,
  NOTE_TYPE,
  ROOT_TYPE,
  buildGraphSnapshot,
  propsJson,
  type GraphSnapshot,
} from "./graph"
import { PINNED_PROP } from "./pins"

/**
 * The signed-out corpus: a handful of typed blocks, hard-coded — the graph
 * the app shows before anyone signs in. No markdown, no parse: notes and
 * blocks are written here as the rows they are, and `sampleGraph()` builds
 * the snapshot the signed-out `graphSnapshotAtom` serves (edits apply to it
 * in memory and are gone on reload).
 */

interface SampleBlock {
  id: string
  type: BlockType
  text: string
  children?: SampleBlock[]
}

interface SampleNote {
  id: string
  title: string
  props?: Record<string, unknown>
  blocks: SampleBlock[]
}

const b = (
  id: string,
  type: BlockType,
  text: string,
  children: SampleBlock[] = [],
): SampleBlock => ({ id, type, text, children })

const NOTES: SampleNote[] = [
  {
    id: "readme",
    title: "👋 Welcome to Ruminate",
    blocks: [
      b(
        "blk_welcome001",
        "text",
        "Ruminate is a note-taking app: a graph of blocks, kept in your own database and synced across your devices.",
      ),
      b(
        "blk_welcome002",
        "text",
        "Think of Ruminate as your _private knowledge garden_. It's where you plant, grow, and harvest ideas.",
      ),
      b(
        "blk_welcome003",
        "ul",
        "🌱 **Plant**: Capture notes as blocks — an outline you can fold, focus on and rearrange. Your data is never locked in.",
      ),
      b(
        "blk_welcome004",
        "ul",
        "🌿 **Grow**: Connect your notes with links. A block can live in more than one place at once.",
      ),
      b(
        "blk_welcome005",
        "ul",
        "🧑‍🌾 **Harvest**: Access your notes from any device, even offline. Use Ruminate's flexible search syntax to find what you're looking for.",
        [
          b(
            "blk_welcome006",
            "todo",
            "Try folding this list, or press F on a block to focus on it",
          ),
        ],
      ),
      b(
        "blk_welcome007",
        "text",
        "You're currently viewing Ruminate signed out: edits stay in this tab. When you're ready to keep notes, sign in with GitHub.",
      ),
    ],
  },
]

/** The block of the welcome note that is pinned (`src/data/pins.ts`), so
 * the sidebar's **Pinned** shows a row before anyone signs in. */
const SAMPLE_PIN = "blk_welcome003"

/** The sample corpus as rows (fresh, evenly spaced sort keys). */
function sampleRows(now = 0): { nodes: NodeRow[]; links: LinkRow[] } {
  const nodes: NodeRow[] = []
  const links: LinkRow[] = []
  const walk = (noteId: string, parentId: string, blocks: SampleBlock[]) => {
    const keys = generateNKeysBetween(null, null, blocks.length)
    blocks.forEach((block, i) => {
      nodes.push({
        id: block.id,
        type: block.type,
        text: block.text,
        props: block.id === SAMPLE_PIN ? propsJson({ [PINNED_PROP]: 1 }) : null,
        updated_at: now,
        notes_id: noteId,
      })
      links.push({
        source_id: parentId,
        destination_id: block.id,
        kind: CHILD_KIND,
        sort_key: keys[i],
        updated_at: now,
      })
      walk(noteId, block.id, block.children ?? [])
    })
  }
  for (const note of NOTES) {
    nodes.push({
      id: note.id,
      type: NOTE_TYPE,
      text: note.title,
      props: propsJson(note.props ?? null),
      updated_at: now,
    })
    walk(note.id, note.id, note.blocks)
  }
  // The tenant root (docs/tenant-root.md) holds the notes, in title order.
  nodes.push({ id: CORPUS_ROOT_ID, type: ROOT_TYPE, text: "", props: null, updated_at: now })
  const byTitle = [...NOTES].sort(
    (a, b) => a.title.localeCompare(b.title) || (a.id < b.id ? -1 : 1),
  )
  const keys = generateNKeysBetween(null, null, byTitle.length)
  byTitle.forEach((note, i) => {
    links.push({
      source_id: CORPUS_ROOT_ID,
      destination_id: note.id,
      kind: CHILD_KIND,
      sort_key: keys[i],
      updated_at: now,
    })
  })
  return { nodes, links }
}

/** The sample corpus as a snapshot. */
export function sampleGraph(): GraphSnapshot {
  const { nodes, links } = sampleRows()
  return buildGraphSnapshot(nodes, links)
}

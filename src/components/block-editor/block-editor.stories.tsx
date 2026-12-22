import { StoryObj } from "@storybook/react"
import { expect, userEvent, waitFor, within } from "@storybook/test"
import { useState } from "react"
import { emptyBlock } from "../../blocks/ops"
import { parse } from "../../blocks/parse"
import { serialize } from "../../blocks/serialize"
import type { BlockDoc } from "../../blocks/types"
import type { Direction } from "../../blocks/view"
import { BlockEditor } from "./block-editor"

/** Ensure a parsed doc always has at least one block to edit. */
function withStarterBlock(doc: BlockDoc): BlockDoc {
  if (doc.rootBlockIds.length > 0) return doc
  const block = emptyBlock()
  return { ...doc, rootBlockIds: [block.id], blocks: { [block.id]: block } }
}

/**
 * Stateful harness so the block editor can be exercised in isolation (no auth,
 * no GitHub). The serialized markdown is exposed for assertions.
 */
function Harness({
  initial,
  initialDoc,
  startEditing,
  focusRootId,
  deferCollapse,
  pivots: initialPivots,
}: {
  initial: string
  /** A doc built by hand, for what markdown cannot say (an image's layout). */
  initialDoc?: BlockDoc
  startEditing?: boolean
  /** Start focused on this block (transient local focus — no router). */
  focusRootId?: string | null
  /** Control the folds and commit each toggle this many milliseconds after
   * the click, the way the app's store-backed folds land a render or two
   * later: the fold's motion must wait for the change, not run ahead of it
   * (e2e/fold-motion.e2e.mjs). */
  deferCollapse?: number
  /** Start with these link pivots (docs/graph-walk.md, 3): the harness holds
   * them as a frame would, so `p` and the block menu change them. */
  pivots?: [id: string, direction: Direction][]
}) {
  const [pivots, setPivots] = useState<ReadonlyMap<string, Direction> | undefined>(() =>
    initialPivots ? new Map(initialPivots) : undefined,
  )
  const [doc, setDoc] = useState<BlockDoc>(() => initialDoc ?? withStarterBlock(parse(initial)))
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set())
  const deferred = deferCollapse !== undefined
  return (
    <div style={{ maxWidth: 640, padding: 24 }}>
      <BlockEditor
        doc={doc}
        onChange={setDoc}
        startEditing={startEditing}
        focusRootId={focusRootId}
        noteTitle="My note"
        pivots={pivots}
        onPivot={
          initialPivots
            ? (_key, id, direction) =>
                setPivots((prev) => {
                  const next = new Map(prev)
                  if (direction === null) next.delete(id)
                  else next.set(id, direction)
                  return next
                })
            : undefined
        }
        collapsed={deferred ? collapsed : undefined}
        onToggleCollapse={
          deferred
            ? (key) =>
                window.setTimeout(() => {
                  setCollapsed((prev) => {
                    const next = new Set(prev)
                    if (next.has(key)) next.delete(key)
                    else next.add(key)
                    return next
                  })
                }, deferCollapse)
            : undefined
        }
      />
      <pre data-testid="serialized" style={{ position: "fixed", left: -9999, top: 0 }} aria-hidden>
        {serialize(doc)}
      </pre>
    </div>
  )
}

const SAMPLE = `# Project ideas
  id:: blk_h1
Some intro text
  id:: blk_p1
- A bullet point
  id:: blk_b1
  - A nested bullet
    id:: blk_b2
[ ] A todo
  id:: blk_t1
[x] A done todo
  id:: blk_t2
> A quote
  id:: blk_q1
`

export default {
  title: "BlockEditor",
  component: Harness,
}

type Story = StoryObj<typeof Harness>

/**
 * Code blocks (docs/block-editor-architecture.md): a fenced block after a
 * paragraph. The panel spans the row like a picture does, and the chip in
 * the paragraph must not move the line when the row is edited.
 */
const CODE_SAMPLE = [
  "Some text with `inline code` in it, then `more` after it.",
  "  id:: blk_ci",
  "```ts",
  "export async function fetchNotes(limit = 20): Promise<Note[]> {",
  "\tconst res = await fetch(`/api/notes?limit=${limit}`) // the replica",
  "\tif (!res.ok) throw new Error(`HTTP ${res.status}`)",
  "\treturn res.json()",
  "}",
  "```",
  "  id:: blk_cl",
  "- A bullet after the code block",
  "  id:: blk_cb",
  "  ```",
  "  nested, and no language",
  "  ```",
  "    id:: blk_cn",
  "```sh",
  "```",
  "  id:: blk_ce",
  "```py",
  "def greet(name: str = 'world', times: int = 1) -> str:",
  "    # say hello, more than once if asked",
  "    return ', '.join([f'hi {name}'] * times) if times > 0 else None",
  "```",
  "  id:: blk_cp",
  "  - a row under the code block",
  "    id:: blk_cc",
  "A closing paragraph",
  "  id:: blk_cz",
].join("\n")

/** Visual reference: mixed block types render as a document, not an outline. */
export const Mixed: Story = {
  args: { initial: SAMPLE },
}

export const Empty: Story = {
  args: { initial: "" },
}

export const Code: Story = {
  args: { initial: CODE_SAMPLE },
}

/** A picture drawn in place, so the story needs no network and no upload. */
const PICTURE = (fill: string, w: number, h: number) =>
  "data:image/svg+xml," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">` +
      `<rect width="${w}" height="${h}" fill="${fill}"/>` +
      `<circle cx="${w * 0.7}" cy="${h * 0.3}" r="${h * 0.12}" fill="#fff" opacity="0.8"/>` +
      `<path d="M0 ${h} L${w * 0.35} ${h * 0.55} L${w * 0.55} ${h * 0.75} L${w * 0.7} ${h * 0.6} L${w} ${h} Z" fill="#000" opacity="0.25"/>` +
      `</svg>`,
  )

/**
 * Image blocks and their layout: a picture at its natural size, one dragged
 * narrower and kept to the left with its caption beside it, one to the
 * right. Hover a picture for the handles at its sides and the alignment
 * toolbar in its corner; right-click a row for the same in its menu.
 */
export const Images: Story = {
  args: {
    initial: "",
    initialDoc: {
      props: null,
      rootBlockIds: ["blk_i1", "blk_i2", "blk_p1", "blk_i3", "blk_i4", "blk_p2"],
      blocks: {
        blk_i1: {
          id: "blk_i1",
          type: "image",
          text: "A picture at its natural size, centred",
          props: { src: PICTURE("#5b8def", 1200, 500) },
          children: [],
        },
        blk_i2: {
          id: "blk_i2",
          type: "image",
          text: "Kept to the left, at a third of the row",
          props: { src: PICTURE("#e0a458", 800, 600), align: "left", size: 33 },
          children: [],
        },
        blk_p1: {
          id: "blk_p1",
          type: "text",
          text: "Text between the pictures reads as a document: the figures sit in it rather than across it.",
          children: [],
        },
        blk_i3: {
          id: "blk_i3",
          type: "image",
          text: "To the right, at half the row",
          props: { src: PICTURE("#6aa36f", 800, 800), align: "right", size: 50 },
          children: [],
        },
        // A near-white picture: the case the resize handles and the toolbar
        // have to survive, since both float over whatever the picture is.
        blk_i4: {
          id: "blk_i4",
          type: "image",
          text: "A pale picture, where the handles have nothing to contrast with",
          props: { src: PICTURE("#f4f2ee", 1200, 400) },
          children: [],
        },
        blk_p2: { id: "blk_p2", type: "text", text: "", children: [] },
      },
    },
  },
}

/**
 * Link blocks (docs/links.md): a link kept as a card — the page's title,
 * description and byline, with its picture at the side when it has one —
 * and, above them, links in a sentence. Hover any link, inline or card,
 * for the hover card: Visit, its display text, and the switch between the
 * two forms (no preview is fetched here: the story has no session, so a
 * new block shows its address's host). Hover a card for the handles and
 * the toolbar every figure has, with **Open link** first.
 */
export const Links: Story = {
  args: {
    initial: "",
    initialDoc: {
      props: null,
      rootBlockIds: ["blk_l1", "blk_b1", "blk_b2", "blk_b3", "blk_l2"],
      blocks: {
        blk_l1: {
          id: "blk_l1",
          type: "text",
          text: "The booking confirmation is at [mail.example.com](https://mail.example.com/u/0/#inbox/18f2c3) and the [receipt](https://shop.example.com/orders/8841) came separately.",
          children: [],
        },
        blk_b1: {
          id: "blk_b1",
          type: "link",
          text: "Flight to Lisbon — booking LHR→LIS, 14 Oct",
          props: {
            url: "https://mail.example.com/u/0/#inbox/18f2c3",
            description:
              "Your booking is confirmed. Reference K7M2QX. Departing London Heathrow 14 October 09:35, arriving Lisbon 12:20.",
            favicon: PICTURE("#c5221f", 32, 32),
            site: "Gmail",
          },
          children: [],
        },
        blk_b2: {
          id: "blk_b2",
          type: "link",
          text: "How to make a good cup of tea",
          props: {
            url: "https://www.example.org/essays/tea",
            description:
              "Eleven rules, every one of them controversial, on the making of tea — the drink, the pot, the milk, and the order they go in.",
            image: PICTURE("#8a6d3b", 800, 600),
            favicon: PICTURE("#333", 32, 32),
            site: "Example Essays",
          },
          children: [],
        },
        // A link block whose page said nothing (not yet fetched, or a page
        // that will not say): the address's host stands in for the title.
        blk_b3: {
          id: "blk_b3",
          type: "link",
          text: "",
          props: { url: "https://www.example.com/a/page/with/no/preview", align: "left", size: 60 },
          children: [],
        },
        blk_l2: { id: "blk_l2", type: "text", text: "", children: [] },
      },
    },
  },
}

/**
 * A board in a note (docs/boards.md, "A board in a note"): the board's own
 * node linked under the note, drawn as its card — the icon, the name, and
 * what it holds (nothing here: the story has no graph behind it, so the
 * line reads "No pictures yet"). Hover the card for the handles and the
 * toolbar every figure has, with **Open board** first; a double-click
 * selects the row rather than editing it.
 */
export const Board: Story = {
  args: {
    initial: "",
    initialDoc: {
      props: null,
      rootBlockIds: ["blk_t1", "blk_board1", "blk_t2"],
      blocks: {
        blk_t1: { id: "blk_t1", type: "text", text: "Ideas for the kitchen", children: [] },
        blk_board1: { id: "blk_board1", type: "board", text: "Kitchen", children: [] },
        blk_t2: { id: "blk_t2", type: "text", text: "", children: [] },
      },
    },
  },
}

/**
 * Pivots (docs/graph-walk.md, 3.10): "Ship the beta on Friday" is held by
 * the meeting, by the project's decisions and by the week's review. With an
 * up pivot on it, its row carries the arrow beside its chevron and shows
 * what holds it — less the meeting it came from — in place of what it
 * holds. `p` on a row, or the block menu's Show upstream and Show
 * downstream, changes the pivot. The visual-regression story for the marker.
 */
export const Pivots: Story = {
  args: {
    initial: "",
    pivots: [["blk_dec", "up"]],
    initialDoc: {
      props: null,
      rootBlockIds: ["blk_meet", "blk_next"],
      blocks: {
        blk_meet: {
          id: "blk_meet",
          type: "ul",
          text: "Meeting with the design team",
          children: ["blk_dec"],
        },
        blk_dec: {
          id: "blk_dec",
          type: "ul",
          text: "Ship the beta on Friday",
          children: ["blk_why"],
          upstream: ["blk_meet", "blk_proj", "blk_week"],
        },
        blk_why: { id: "blk_why", type: "ul", text: "Feedback from three users", children: [] },
        blk_proj: {
          id: "blk_proj",
          type: "ul",
          text: "Project X decisions",
          children: ["blk_dec"],
        },
        blk_week: { id: "blk_week", type: "ul", text: "Week 43 review", children: ["blk_dec"] },
        blk_next: { id: "blk_next", type: "ul", text: "Next steps", children: [] },
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole("img", { name: "Upstream" })).toBeInTheDocument()
    await expect(canvas.getByText("Project X decisions")).toBeInTheDocument()
    await expect(canvas.queryByText("Feedback from three users")).toBeNull()
  },
}

/**
 * The three framed blocks (`block-frame.tsx`) — a picture, a link card, a
 * code panel — each with rows under it, and each again nested under a row:
 * the frame's inset holds at every depth, and a framed block's chevron
 * stands in its column as any parent's does. The visual-regression story
 * for the frame.
 */
export const FramedBlocks: Story = {
  args: {
    initial: "",
    initialDoc: {
      props: null,
      rootBlockIds: ["blk_fp", "blk_fi", "blk_fl", "blk_fc", "blk_fq"],
      blocks: {
        blk_fp: {
          id: "blk_fp",
          type: "text",
          text: "Each framed block has rows under it, and sits under a row in turn.",
          children: [],
        },
        blk_fi: {
          id: "blk_fi",
          type: "image",
          text: "A picture with rows under it",
          props: { src: PICTURE("#5b8def", 1200, 400) },
          children: ["blk_fi1", "blk_fi2"],
        },
        blk_fi1: { id: "blk_fi1", type: "ul", text: "A bullet under the picture", children: [] },
        blk_fi2: {
          id: "blk_fi2",
          type: "ul",
          text: "A bullet with a picture of its own under it",
          children: ["blk_fi3"],
        },
        blk_fi3: {
          id: "blk_fi3",
          type: "image",
          text: "Nested two deep, kept to the left at half the row",
          props: { src: PICTURE("#e0a458", 800, 500), align: "left", size: 50 },
          children: [],
        },
        blk_fl: {
          id: "blk_fl",
          type: "link",
          text: "How to make a good cup of tea",
          props: {
            url: "https://www.example.org/essays/tea",
            description:
              "Eleven rules, every one of them controversial, on the making of tea — the drink, the pot, the milk, and the order they go in.",
            image: PICTURE("#8a6d3b", 800, 600),
            favicon: PICTURE("#333", 32, 32),
            site: "Example Essays",
          },
          children: ["blk_fl1"],
        },
        blk_fl1: {
          id: "blk_fl1",
          type: "ul",
          text: "A bullet under the card, with a card of its own",
          children: ["blk_fl2"],
        },
        blk_fl2: {
          id: "blk_fl2",
          type: "link",
          text: "",
          props: { url: "https://www.example.com/a/page/with/no/preview" },
          children: [],
        },
        blk_fc: {
          id: "blk_fc",
          type: "code",
          text: "export function frame(block: Block): Frame {\n\treturn insetOf(block)\n}",
          props: { language: "ts" },
          children: ["blk_fc1"],
        },
        blk_fc1: {
          id: "blk_fc1",
          type: "ul",
          text: "A bullet under the code, with a code block of its own",
          children: ["blk_fc2", "blk_fc3"],
        },
        // Dragged narrower and kept to the left, as a picture can be.
        blk_fc2: {
          id: "blk_fc2",
          type: "code",
          text: "nested, and no language",
          props: { align: "left", size: 60 },
          children: [],
        },
        blk_fc3: { id: "blk_fc3", type: "code", text: "", props: { language: "sh" }, children: [] },
        blk_fq: { id: "blk_fq", type: "text", text: "A closing paragraph.", children: [] },
      },
    },
  },
}

/** A todo that also has children — both shortcut hints stack when selected. */
/** A long note with a large nest, for the fold's end-to-end tests
 * (e2e/fold-motion.e2e.mjs): rows above and below it, a nested bullet
 * below with rows of its own, and enough of everything to scroll. */
function foldMotionSample(): string {
  const lines: string[] = []
  for (let i = 0; i < 30; i++) lines.push(`- Above ${i}`, `  id:: blk_fa${i}`)
  lines.push("# The big nest", "  id:: blk_fn")
  for (let i = 0; i < 24; i++) {
    lines.push(`  - Child ${i} of the big nest`, `    id:: blk_fc${i}`)
    lines.push(`    - Grandchild of child ${i}`, `      id:: blk_fg${i}`)
  }
  lines.push("- Sibling nest", "  id:: blk_fs")
  for (let i = 0; i < 4; i++) lines.push(`  - Inside the sibling nest ${i}`, `    id:: blk_fi${i}`)
  for (let i = 0; i < 6; i++) lines.push(`- Below ${i}`, `  id:: blk_fb${i}`)
  return lines.join("\n") + "\n"
}

export const FoldMotion: Story = {
  args: { initial: foldMotionSample() },
}

/** The same note with each fold committed 150ms after the click, as the
 * app's store-backed folds do on a long note. */
export const FoldMotionDeferred: Story = {
  args: { initial: foldMotionSample(), deferCollapse: 150 },
}

/** A nest with a picture in it, for the fold's end-to-end tests. The
 * picture is fetched (a file Storybook serves, which the test holds back),
 * never drawn in place, since the point is what the row is before the
 * bytes arrive: its pixel size is stored, as an upload's is, and the row
 * reserves the picture's space from it — the unfold measures the nest the
 * moment it mounts, before any picture in it has loaded. */
function foldMotionImageDoc(): BlockDoc {
  const text = (id: string, text: string, children: string[] = []) => ({
    id,
    type: "text" as const,
    text,
    children,
  })
  return {
    props: null,
    rootBlockIds: ["blk_pa0", "blk_pa1", "blk_pn", "blk_pb0", "blk_pb1", "blk_pb2"],
    blocks: {
      blk_pa0: text("blk_pa0", "Row above the parent 0"),
      blk_pa1: text("blk_pa1", "Row above the parent 1"),
      blk_pn: text("blk_pn", "Parent of the picture", ["blk_pc0", "blk_pi", "blk_pc1"]),
      blk_pc0: text("blk_pc0", "First row inside"),
      blk_pi: {
        id: "blk_pi",
        type: "image",
        text: "The picture in the nest",
        props: { src: "/fold-picture.svg", width: 1200, height: 500 },
        children: [],
      },
      blk_pc1: text("blk_pc1", "Last row inside"),
      blk_pb0: text("blk_pb0", "Row below the parent 0"),
      blk_pb1: text("blk_pb1", "Row below the parent 1"),
      blk_pb2: text("blk_pb2", "Row below the parent 2"),
    },
  }
}

export const FoldMotionImage: Story = {
  args: { initial: "", initialDoc: foldMotionImageDoc() },
}

export const NestedTodo: Story = {
  args: { initial: "[ ] Parent todo\n  id:: blk_pt\n  - child bullet\n    id:: blk_pc\n" },
}

/** Todo and paragraph parents nested under a bullet: a todo's checkbox fills
 * its slot so its chevron hugs the block's edge, clear of the guide line; a
 * paragraph's slot is empty but hosts the chevron. */
export const NestedParents: Story = {
  args: {
    initial: [
      "- Bullet parent",
      "  id:: blk_nb",
      "  [ ] Nested todo parent",
      "    id:: blk_nt",
      "    - grandchild",
      "      id:: blk_ng",
      "  Nested paragraph parent",
      "    id:: blk_np",
      "    - grandchild two",
      "      id:: blk_ng2",
    ].join("\n"),
  },
}

/** Every block type in one document — used to audit the selected-state
 * highlight across types (select all via the Cmd+A ladder and screenshot). */
const SWEEP_SAMPLE = `# Alpha heading
  id:: blk_s1
Paragraph with \`inline code\` and a [link](https://example.com)
  id:: blk_s2
- Bullet parent
  id:: blk_s3
  # Nested heading
    id:: blk_s4
  - Deep bullet
    id:: blk_s5
- Collapsed sibling
  id:: blk_s6
  - Hidden child
    id:: blk_s7
1. First step
  id:: blk_s8
2. Second step
  id:: blk_s9
[ ] Open todo
  id:: blk_s10
[x] Done todo
  id:: blk_s11
> The quoted line
  id:: blk_sq
A long wrapping paragraph to check tall highlights: the quick brown fox jumps over the lazy dog again and again until the line wraps onto a second and third visual line inside a single block.
  id:: blk_s12
`

export const SelectionSweep: Story = {
  args: { initial: SWEEP_SAMPLE },
}

/** Six plain rows: the fixture the multi-select keys are driven over in a
 * real browser (e2e/multi-select.e2e.mjs, `npm run test:select`). */
export const MultiSelect: Story = {
  args: { initial: "A\nB\nC\nD\nE\nF" },
}

/**
 * The selection bar: a run of rows selected with the keyboard (a mouse sweep
 * or Shift+click leaves the same selection), and the bar risen at the bottom
 * of the window with the count and the bulk actions.
 */
export const SelectionBar: Story = {
  args: { initial: SWEEP_SAMPLE },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const second = canvas.getAllByTestId("block-body")[1]
    await userEvent.click(second)
    await userEvent.keyboard("{Shift>}{ArrowDown}{ArrowDown}{/Shift}")
    await waitFor(() =>
      expect(document.querySelector('[data-testid="selection-count"]')?.textContent).toBe(
        "3 selected",
      ),
    )
  },
}

/** Headings nested seven levels deep — each with a paragraph + bullet child —
 * plus a heading reached through non-heading ancestors (bullet > bullet >
 * heading). The fixture for auditing how the depth-based heading scale
 * degrades at the bottom of the outline. */
const DEEP_HEADINGS = (() => {
  const lines: string[] = []
  const push = (depth: number, content: string, id: string) =>
    lines.push("  ".repeat(depth) + content, "  ".repeat(depth) + `  id:: ${id}`)
  for (let d = 0; d <= 6; d++) {
    push(d, `# Level ${d} heading`, `blk_dh${d}`)
    push(d + 1, `Paragraph under level ${d}`, `blk_dp${d}`)
    push(d + 1, `- Bullet under level ${d}`, `blk_db${d}`)
  }
  push(0, "- Outer bullet", "blk_ob")
  push(1, "- Inner bullet", "blk_ib")
  push(2, "# Heading under bullets", "blk_hub")
  push(3, "Paragraph under the bullet-heading", "blk_hubp")
  return lines.join("\n") + "\n"
})()

export const DeepHeadings: Story = {
  args: { initial: DEEP_HEADINGS },
}

/** Focused on a deep HEADING — the one family a focus draws as the view's
 * title: its children's heading sizes re-derive from the focus root (depth
 * restarts at 0), so a level-4 heading reads like a top-level section inside
 * the focused view. */
export const DeepHeadingsFocused: Story = {
  args: { initial: DEEP_HEADINGS, focusRootId: "blk_dh3" },
}

/** A brand-new note opens with the first block already in edit mode. */
export const AutoFocus: Story = {
  args: { initial: "", startEditing: true },
}

const serialized = (canvasElement: HTMLElement) =>
  canvasElement.querySelector('[data-testid="serialized"]')?.textContent ?? ""

/** Typing `# ` promotes a block to a heading, and `- ` to a single bullet. */
export const MarkdownShortcuts: Story = {
  args: { initial: "" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)

    // The first (empty) block starts selected — Enter to edit it.
    await userEvent.keyboard("{Enter}")
    const textarea = await canvas.findByRole("textbox")
    await userEvent.type(textarea, "# Heading one")

    // Rendered as a heading (no visible `#`), serialized with one `# `.
    await waitFor(() => expect(serialized(canvasElement)).toContain("# Heading one"))

    // New paragraph, then a bullet — the bullet keeps exactly one `- `.
    await userEvent.keyboard("{Enter}")
    await userEvent.keyboard("- Bullet one")
    await waitFor(() => {
      const md = serialized(canvasElement)
      expect(md).toContain("- Bullet one")
      expect(md).not.toContain("- - Bullet one")
    })
  },
}

/**
 * Typing a marker at the start of an existing block switches its type,
 * replacing whatever marker it had — a checkbox becomes a bullet, then an
 * ordered item, then a heading.
 */
export const TypeSwitch: Story = {
  args: { initial: "[ ] A task\n  id:: blk_sw\n" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)

    // Starts as a todo with a checkbox.
    expect(await canvas.findByRole("checkbox")).toBeInTheDocument()

    // Edit it and type `- ` at the very start → bullet (no checkbox left).
    // Typed with `keyboard`, not `type`: `type` clicks first, and a click
    // puts the caret at the end of the text.
    await userEvent.click(canvas.getByText("A task"))
    await userEvent.keyboard("{Enter}{Home}")
    await userEvent.keyboard("- ")
    await waitFor(() => {
      const md = serialized(canvasElement)
      expect(md).toContain("- A task")
      expect(md).not.toContain("[ ] A task")
    })
    expect(canvas.queryByRole("checkbox")).not.toBeInTheDocument()

    // `1. ` at the start → ordered item (bullet marker replaced).
    await userEvent.keyboard("{Home}")
    await userEvent.keyboard("1. ")
    await waitFor(() => {
      const md = serialized(canvasElement)
      expect(md).toContain("1. A task")
      expect(md).not.toContain("- A task")
    })

    // `# ` at the start → heading (ordered marker replaced).
    await userEvent.keyboard("{Home}")
    await userEvent.keyboard("# ")
    await waitFor(() => {
      const md = serialized(canvasElement)
      expect(md).toContain("# A task")
      expect(md).not.toContain("1. A task")
    })
  },
}

/** A todo shortcut renders an interactive checkbox. */
export const TodoShortcut: Story = {
  args: { initial: "" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.keyboard("{Enter}")
    const textarea = await canvas.findByRole("textbox")
    // user-event reads `[` as the start of a key name: `[[` types one.
    await userEvent.type(textarea, "[[] Buy milk")
    await userEvent.keyboard("{Escape}")

    const checkbox = await canvas.findByRole("checkbox")
    expect(checkbox).not.toBeChecked()
    await userEvent.click(checkbox)
    await waitFor(() => expect(serialized(canvasElement)).toContain("[x] Buy milk"))
  },
}

/** The editor focused on a BULLET: its subtree is the whole view, the block
 * itself leads it as the first row (only a heading is drawn as a title), and a
 * breadcrumb traces the path. */
export const Focused: Story = {
  args: { initial: SAMPLE, focusRootId: "blk_b1" },
}

/** F focuses the selected block; Shift+F focuses back out, landing on it. */
export const FocusKeys: Story = {
  args: { initial: SAMPLE },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)

    // Select the bullet (it has a nested child) and focus in with F.
    await userEvent.click(canvas.getByText("A bullet point"))
    await userEvent.keyboard("f")
    const crumb = await within(canvasElement).findByTestId("focus-breadcrumb")
    expect(crumb.textContent).toContain("A bullet point")
    // Only the focused subtree renders; the heading is gone…
    expect(canvas.queryByText("Project ideas")).not.toBeInTheDocument()
    // …and the first child is selected, ready for arrows.
    expect(canvas.getByText("A nested bullet")).toBeInTheDocument()

    // Shift+F focuses back out: the whole note again, no breadcrumb.
    await userEvent.keyboard("{Shift>}F{/Shift}")
    await waitFor(() =>
      expect(within(canvasElement).queryByTestId("focus-breadcrumb")).not.toBeInTheDocument(),
    )
    expect(await canvas.findByText("Project ideas")).toBeInTheDocument()
  },
}

/** Arrow keys move a highlight; the text position is identical in view/edit. */
export const SeamlessViewEdit: Story = {
  args: { initial: SAMPLE },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)

    const heading = await canvas.findByText("Project ideas")
    const viewLeft = heading.getBoundingClientRect().left

    await userEvent.click(heading)
    await userEvent.keyboard("{Enter}")
    const textarea = await canvas.findByRole("textbox")
    const editLeft = textarea.getBoundingClientRect().left

    // Entering edit mode must not shift the text horizontally.
    expect(Math.abs(viewLeft - editLeft)).toBeLessThanOrEqual(2)
  },
}

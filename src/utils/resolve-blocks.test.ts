import { describe, expect, it } from "vitest"
import { buildGraphSnapshot, docToGraph } from "../data/graph"
import { resolveBlockSubtrees } from "./resolve-blocks"

function graphOf(notes: Record<string, string>) {
  const nodes = []
  const links = []
  for (const [id, markdown] of Object.entries(notes)) {
    const g = docToGraph(id, markdown, 1)
    nodes.push(...g.nodes)
    links.push(...g.links)
  }
  return buildGraphSnapshot(nodes, links)
}

const SNAPSHOT = graphOf({
  a: [
    "- top",
    "  id:: blk_top0000000",
    "  - inner",
    "    id:: blk_inner00000",
    "- other",
    "  id:: blk_other00000",
    "",
  ].join("\n"),
  b: "- b only\n  id:: blk_bonly00000\n",
})

describe("resolveBlockSubtrees", () => {
  it("returns each id's whole live subtree as the graph holds it, ids intact", () => {
    const out = resolveBlockSubtrees(SNAPSHOT, ["blk_top0000000", "blk_bonly00000"])
    const top = out["blk_top0000000"]!
    expect(top.rootBlockIds).toEqual(["blk_top0000000"])
    expect(top.blocks["blk_top0000000"]).toMatchObject({ type: "ul", text: "top" })
    expect(top.blocks["blk_top0000000"].children).toEqual(["blk_inner00000"])
    expect(top.blocks["blk_inner00000"].text).toBe("inner")
    expect(out["blk_bonly00000"]!.rootBlockIds).toEqual(["blk_bonly00000"])
  })

  it("keeps a block's type and props, which its markdown line would lose (a link block)", () => {
    const props = { url: "https://example.com", description: "A page" }
    const snapshot = buildGraphSnapshot(
      [
        {
          id: "blk_link000000",
          type: "link",
          text: "Example",
          props: JSON.stringify(props),
          updated_at: 1,
        },
      ],
      [],
    )
    const block = resolveBlockSubtrees(snapshot, ["blk_link000000"])["blk_link000000"]!.blocks[
      "blk_link000000"
    ]
    expect(block).toMatchObject({ type: "link", text: "Example", props })
  })

  it("maps ids the graph does not hold to null (deleted since copy)", () => {
    expect(resolveBlockSubtrees(SNAPSHOT, ["blk_missing000"])).toEqual({ blk_missing000: null })
  })
})

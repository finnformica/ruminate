import { describe, expect, it } from "vitest"
import { newItem } from "./kinds"
import { dissolveGroup, groupItems, pruneGroups, treeOf, withDescendants } from "./tree"
import type { BoardNodes } from "./types"

const nodes: BoardNodes = {
  items: [
    newItem("frame", "frame", 0, 0, "Frame", "violet"),
    newItem("a", "rect", 0, 0, "A", "blue", { parent: "frame" }),
    newItem("b", "rect", 0, 0, "B", "blue", { parent: "frame" }),
    newItem("c", "rect", 0, 0, "C", "blue"),
  ],
  groups: [],
}

describe("group nesting", () => {
  it("groups items under a new group that takes their parent", () => {
    const grouped = groupItems(nodes, ["a", "b"], "new-group-1")
    expect(grouped.groups).toEqual([{ id: "new-group-1", parent: "frame" }])
    expect(grouped.items.find((item) => item.id === "a")?.parent).toBe("new-group-1")
    const tree = treeOf(grouped)
    expect(tree.isGroup("new-group-1")).toBe(true)
    expect(tree.frameAround("a")).toBe("frame")
    expect(tree.groupPath("a")).toEqual(["new-group-1", "a"])
    expect(tree.children("frame")).toEqual(["new-group-1"])
    expect(tree.children(undefined)).toEqual(["frame", "c"])
  })

  it("nests a group inside a group and takes descendants with it", () => {
    const inner = groupItems(nodes, ["a", "b"], "g1")
    const outer = groupItems(
      {
        ...inner,
        items: inner.items.map((item) => (item.id === "c" ? { ...item, parent: undefined } : item)),
      },
      ["g1", "c"],
      "g2",
    )
    expect(outer.groups.find((group) => group.id === "g1")?.parent).toBe("g2")
    expect([...withDescendants(outer, ["g2"])].sort()).toEqual(["a", "b", "c", "g1", "g2"])
  })

  it("ungroups: members go back to the group's parent", () => {
    const grouped = groupItems(nodes, ["a", "b"], "g1")
    const ungrouped = dissolveGroup(grouped, "g1")
    expect(ungrouped.groups).toEqual([])
    expect(ungrouped.items.find((item) => item.id === "a")?.parent).toBe("frame")
    expect(dissolveGroup(grouped, "missing")).toBe(grouped)
  })

  it("prunes groups left with fewer than two members", () => {
    const grouped = groupItems(nodes, ["a", "b"], "g1")
    const lonely = { ...grouped, items: grouped.items.filter((item) => item.id !== "b") }
    const pruned = pruneGroups(lonely)
    expect(pruned.groups).toEqual([])
    expect(pruned.items.find((item) => item.id === "a")?.parent).toBe("frame")
  })
})

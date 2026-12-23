// Ported from the docs site's whiteboard example (chunk lazy_0tzny3mnrlzy1.js, module 19619;
// minified db–dg, cW, cX, c8, aM, aN, cD, the group function inside aO, the label inside a$,
// the frame box inside `wrap` and the selection function inside WhiteboardExample). The tree
// of items, groups and frames: who holds whom, and the moves that keep it well formed.
import { isPoint } from "diagram-ui"
import { GRID, KINDS } from "./kinds"
import type { Board, BoardNodes, ConnectorEnd, Group, Item, Point, Rect } from "./types"

/** What the tree of a board answers: parents, groups, frames and children. */
export interface BoardTree {
  /** Each item's and group's parent. */
  up: Map<string, string | undefined>
  /** Whether an id names a group. */
  isGroup(id: string | undefined): boolean
  /** Whether an id names an item or a group. */
  has(id: string): boolean
  /** The frame an item or group sits in: its first ancestor that is not a group. */
  frameAround(id: string): string | undefined
  /** The groups above an id, outermost first, then the id. */
  groupPath(id: string): string[]
  /** The direct children of a frame or group, or of the board for `undefined`. */
  children(parent: string | undefined): string[]
}

/** The tree of a board's items and groups. */
export function treeOf(nodes: BoardNodes): BoardTree {
  const up = new Map<string, string | undefined>([
    ...nodes.items.map((item): [string, string | undefined] => [item.id, item.parent]),
    ...nodes.groups.map((group): [string, string | undefined] => [group.id, group.parent]),
  ])
  const groups = new Set(nodes.groups.map((group) => group.id))
  const isGroup = (id: string | undefined) => id !== undefined && groups.has(id)
  return {
    up,
    isGroup,
    has: (id) => up.has(id),
    frameAround(id) {
      let parent = up.get(id)
      while (isGroup(parent)) parent = up.get(parent ?? "")
      return parent
    },
    groupPath(id) {
      const path = [id]
      for (
        let parent = up.get(id);
        parent !== undefined && isGroup(parent);
        parent = up.get(parent)
      )
        path.unshift(parent)
      return path
    },
    children(parent) {
      const found = new Set<string>()
      for (const item of nodes.items) {
        let id: string | undefined = item.id
        while (id !== undefined && up.get(id) !== parent) id = up.get(id)
        if (id !== undefined) found.add(id)
      }
      return [...found]
    },
  }
}

/** Removes a group: its members move up to its parent. */
export function dissolveGroup<T extends BoardNodes>(nodes: T, groupId: string): T {
  const group = nodes.groups.find((candidate) => candidate.id === groupId)
  if (!group) return nodes
  const lift = <N extends { parent?: string }>(node: N): N =>
    node.parent === groupId ? { ...node, parent: group.parent } : node
  return {
    ...nodes,
    items: nodes.items.map(lift),
    groups: nodes.groups.filter((candidate) => candidate !== group).map(lift),
  }
}

/** Dissolves every group with fewer than two members, until none is left. */
export function pruneGroups<T extends BoardNodes>(nodes: T): T {
  let current = nodes
  for (;;) {
    const members = new Map<string, number>()
    for (const node of [...current.items, ...current.groups])
      if (node.parent !== undefined) members.set(node.parent, (members.get(node.parent) ?? 0) + 1)
    const thin = current.groups.find((group) => (members.get(group.id) ?? 0) < 2)
    if (!thin) return current
    current = dissolveGroup(current, thin.id)
  }
}

/** The ids and everything beneath them. */
export function withDescendants(nodes: BoardNodes, ids: Iterable<string>): Set<string> {
  const all = new Set(ids)
  let grew = true
  while (grew) {
    grew = false
    for (const node of [...nodes.items, ...nodes.groups])
      if (node.parent !== undefined && all.has(node.parent) && !all.has(node.id)) {
        all.add(node.id)
        grew = true
      }
  }
  return all
}

/** The open group and the groups above it, innermost first. */
export function openPathOf(tree: BoardTree, open: string | null | undefined): string[] {
  const path: string[] = []
  for (let id = open ?? undefined; id !== undefined && tree.isGroup(id); id = tree.up.get(id))
    path.push(id)
  return path
}

/** The outermost closed group above an id, or the id itself when none is closed. */
export function topClosedOf(tree: BoardTree, open: string | null | undefined, id: string): string {
  if (!tree.has(id)) return id
  const opened = new Set(openPathOf(tree, open))
  return tree.groupPath(id).find((ancestor) => !opened.has(ancestor)) ?? id
}

/** An end's position on the board: a point as it is, an item's through its frames; null for an unknown item. */
export function absolutePositionOf(end: ConnectorEnd, board: BoardNodes): Point | null {
  if (isPoint(end)) return end
  const items = new Map(board.items.map((item) => [item.id, item]))
  const groups = new Map(board.groups.map((group) => [group.id, group]))
  const frameOf = (parent: string | undefined): Item | undefined => {
    let id = parent
    for (let step = 0; id !== undefined && groups.has(id) && step < 16; step++)
      id = groups.get(id)?.parent
    return id === undefined ? undefined : items.get(id)
  }
  let item = items.get(end)
  const position = { x: 0, y: 0 }
  for (let step = 0; item && step < 8; step++) {
    position.x += item.x
    position.y += item.y
    item = frameOf(item.parent)
  }
  return items.has(end) ? position : null
}

/** Moves a connector's elbow points with its ends, when both ends moved by the same offset. */
export function shiftRoutedPoints(before: Board, after: Board): Board {
  const previous = new Map(before.connectors.map((connector) => [connector.id, connector]))
  const shiftOf = (was: ConnectorEnd, now: ConnectorEnd): Point | null => {
    const from = absolutePositionOf(was, before)
    const to = absolutePositionOf(now, after)
    return from && to ? { x: to.x - from.x, y: to.y - from.y } : null
  }
  return {
    ...after,
    connectors: after.connectors.map((connector) => {
      const was = previous.get(connector.id)
      if (!connector.points || !was) return connector
      const fromShift = shiftOf(was.from, connector.from)
      const toShift = shiftOf(was.to, connector.to)
      return !fromShift ||
        !toShift ||
        (fromShift.x === 0 && fromShift.y === 0) ||
        Math.abs(fromShift.x - toShift.x) > 0.5 ||
        Math.abs(fromShift.y - toShift.y) > 0.5
        ? connector
        : {
            ...connector,
            points: connector.points.map((point) => ({
              x: point.x + fromShift.x,
              y: point.y + fromShift.y,
            })),
          }
    }),
  }
}

/** A function giving a frame's position on the board, through the frames above it; the origin for no frame. */
export function frameOffsetOf(
  board: BoardNodes,
  tree: BoardTree,
): (frameId: string | undefined) => Point {
  const items = new Map(board.items.map((item) => [item.id, item]))
  const offsetOf = (frameId: string | undefined): Point => {
    const frame = frameId === undefined ? undefined : items.get(frameId)
    if (frame === undefined) return { x: 0, y: 0 }
    const above = offsetOf(tree.frameAround(frame.id))
    return { x: above.x + frame.x, y: above.y + frame.y }
  }
  return offsetOf
}

/** Puts the items in a new group, in the frame or group the first of them sits in. */
export function groupItems<T extends BoardNodes>(nodes: T, ids: string[], groupId: string): T {
  const chosen = new Set(ids)
  const parent = treeOf(nodes).up.get(ids[0] ?? "")
  const join = <N extends { id: string; parent?: string }>(node: N): N =>
    chosen.has(node.id) ? { ...node, parent: groupId } : node
  return pruneGroups({
    ...nodes,
    items: nodes.items.map(join),
    groups: [...nodes.groups.map(join), { id: groupId, parent } as Group],
  })
}

/** A group's accessible name: how many items it holds and what they say. */
export function groupLabelOf(tree: BoardTree, byId: Map<string, Item>, groupId: string): string {
  const names = tree.children(groupId).map((id) => {
    const item = byId.get(id)
    return item ? item.text.trim() || KINDS[item.kind].name : "group"
  })
  return `Group of ${names.length}: ${names.join(", ")}`
}

/** Why the selected nodes cannot be grouped, or undefined when they can. */
export function groupRefusal(
  nodeIds: string[],
  tree: BoardTree,
  byId: Map<string, Item>,
): string | undefined {
  const nodes = nodeIds.filter((id) => tree.has(id))
  return nodes.length < 2
    ? "Select two or more items to group."
    : nodes.some((id) => byId.get(id)?.kind === "frame")
      ? "Frames can't be grouped."
      : new Set(nodes.map((id) => tree.up.get(id))).size > 1
        ? "Items in different frames can't be grouped."
        : undefined
}

/** Whether the nodes can be wrapped in a frame: some, all at the top level, none a frame. */
export const canWrap = (ids: string[], tree: BoardTree, byId: Map<string, Item>): boolean =>
  ids.length > 0 &&
  ids.every((id) => tree.up.get(id) === undefined && byId.get(id)?.kind !== "frame")

/** The box of a frame wrapped around a box: two grid cells of room on every side, on the grid. */
export function frameBoxAround(rect: Rect): Rect {
  const floor = (value: number) => Math.floor(value / GRID - 2) * GRID
  const ceil = (value: number) => Math.ceil(value / GRID + 2) * GRID
  const [x, y] = [floor(rect.x), floor(rect.y)]
  return { x, y, width: ceil(rect.x + rect.width) - x, height: ceil(rect.y + rect.height) - y }
}

/** How a selection changed, as diagram-ui reports it. */
export type SelectionReason = "pointer" | "keyboard" | "box" | "api" | "unmount"

/**
 * Resolves a selection against the open group: an id inside an open group selects the group
 * that is still closed above it; selecting an open group itself steps out of it; a box selection
 * never opens a group.
 */
export function resolveSelection(
  tree: BoardTree,
  open: string | null,
  ids: string[],
  reason: SelectionReason,
): { ids: string[]; open: string | null } {
  const opened = openPathOf(tree, open)
  const openPicked = reason === "box" ? undefined : opened.findLast((id) => ids.includes(id))
  if (openPicked !== undefined)
    return resolveSelection(tree, tree.up.get(openPicked) ?? null, ids, reason)
  const inside = ids.filter((id) => tree.has(id) && !opened.includes(id))
  const depths = inside.map((id) => {
    const path = tree.groupPath(id)
    return opened.findIndex((group) => path.includes(group))
  })
  const nextOpen: string | null =
    inside.length === 0
      ? reason === "pointer"
        ? null
        : open
      : depths.includes(-1)
        ? null
        : (opened[Math.max(...depths)] ?? null)
  const stillOpen = new Set(openPathOf(tree, nextOpen))
  return {
    ids: [
      ...new Set(ids.flatMap((id) => (stillOpen.has(id) ? [] : [topClosedOf(tree, nextOpen, id)]))),
    ],
    open: nextOpen,
  }
}

/** The open group after a change: the innermost of the open path that still exists, else null. */
export function openAfter(
  tree: BoardTree,
  open: string | null,
  groups: readonly Group[],
): string | null {
  const existing = new Set(groups.map((group) => group.id))
  return openPathOf(tree, open).find((id) => existing.has(id)) ?? null
}

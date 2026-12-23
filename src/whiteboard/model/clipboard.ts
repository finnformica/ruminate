// Ported from the docs site's bundle: module 19619 (c6 copySelection, c7, and the
// paste function inside `au`). Copying a selection with new names, and pasting a
// clip back into a board that may have changed since.
import { isPoint } from "diagram-ui"
import type { Point } from "diagram-ui"
import { endInSet } from "./connectors"
import { frameOffsetOf, treeOf, withDescendants } from "./tree"
import type { Board, Connector, Group, Item, Rect } from "./types"

/** How far each paste lands from the last, in board units. */
export const PASTE_OFFSET = 24

/** What the clipboard holds: the board as it was, the chosen ids, and how often it was pasted. */
export interface Clip {
  board: Board
  /** The chosen items and groups. */
  ids: string[]
  /** The chosen connectors. */
  arrows: string[]
  /** The box around the chosen items on screen when they were copied. */
  box: Rect | null
  /** How many pastes have landed, so the next one moves on. */
  pastes: number
}

/** A copy of part of a board, under new names. */
export interface BoardCopy {
  items: Item[]
  groups: Group[]
  connectors: Connector[]
  /** Old id to new id, for every item, group and connector copied. */
  names: Map<string, string>
}

/**
 * Copies `ids` and their descendants, each under a name from `nextName`, moved by `offset`
 * (items inside a copied frame keep their place in it). A connector comes along when it joins
 * two copied items, or when it is in `arrowIds` and one end is copied or free.
 */
export function copySelection(
  board: Board,
  ids: readonly string[],
  offset: Point,
  nextName: () => string,
  arrowIds: readonly string[] = [],
): BoardCopy {
  const chosen = withDescendants(board, ids)
  const tree = treeOf(board)
  const names = new Map([...chosen].map((id) => [id, nextName()]))
  const renameEnd = (end: Connector["from"]) =>
    isPoint(end) ? { x: end.x + offset.x, y: end.y + offset.y } : (names.get(end) ?? end)
  const renameParent = (parent: string | undefined) =>
    parent === undefined ? parent : (names.get(parent) ?? parent)
  const items = board.items
    .filter((item) => chosen.has(item.id))
    .map((item) => {
      const frame = tree.frameAround(item.id)
      const inCopiedFrame = frame !== undefined && chosen.has(frame)
      return {
        ...item,
        id: names.get(item.id) ?? item.id,
        parent: renameParent(item.parent),
        x: inCopiedFrame ? item.x : item.x + offset.x,
        y: inCopiedFrame ? item.y : item.y + offset.y,
      }
    })
  return {
    items,
    groups: board.groups
      .filter((group) => chosen.has(group.id))
      .map((group) => ({
        id: names.get(group.id) ?? group.id,
        parent: renameParent(group.parent),
      })),
    connectors: board.connectors
      .filter(
        (connector) =>
          (arrowIds.includes(connector.id) &&
            [connector.from, connector.to].some((end) => isPoint(end) || chosen.has(end))) ||
          ((endInSet(connector.from, chosen) || endInSet(connector.to, chosen)) &&
            (isPoint(connector.from) || chosen.has(connector.from)) &&
            (isPoint(connector.to) || chosen.has(connector.to))),
      )
      .map((connector) => {
        const name = nextName()
        names.set(connector.id, name)
        const points = [connector.from, connector.to].every(
          (end) => isPoint(end) || chosen.has(end),
        )
          ? connector.points?.map((point) => ({ x: point.x + offset.x, y: point.y + offset.y }))
          : undefined
        return {
          ...connector,
          id: name,
          from: renameEnd(connector.from),
          to: renameEnd(connector.to),
          points,
        }
      }),
    names,
  }
}

/** A paste: the copy, plus every new id and every surviving connector's id. */
export interface Paste extends BoardCopy {
  made: Set<string>
}

/**
 * Pastes a clip into `board` as it is now, moved by `offset`. Copied items whose frame or group
 * was not copied are lifted out of it, into the frame it had on the board (or the top level), and
 * their position is corrected for the frame they leave; a connector to an item that is gone is dropped.
 */
export function pasteBoard(clip: Clip, board: Board, offset: Point, nextName: () => string): Paste {
  const source = clip.board
  const present = new Set([...board.items, ...board.groups].map((node) => node.id))
  const chosen = withDescendants(source, clip.ids)
  const sourceTree = treeOf(source)
  const boardTree = treeOf(board)
  const sourceOffset = frameOffsetOf(source, sourceTree)
  const boardOffset = frameOffsetOf(board, boardTree)
  // The outermost chosen ancestor of an id (itself when its parent was not chosen)
  const topChosen = (id: string) => {
    let top = id
    for (
      let up = sourceTree.up.get(top);
      up !== undefined && chosen.has(up);
      up = sourceTree.up.get(top)
    )
      top = up
    return top
  }
  // The parent a top-level copy keeps: its old parent, when the board still has it
  const keptParent = (id: string) => {
    const parent = sourceTree.up.get(topChosen(id))
    return parent !== undefined && present.has(parent) ? parent : undefined
  }
  const copy = copySelection(
    {
      items: source.items.map((item) => {
        if (!chosen.has(item.id)) return item
        const parent = topChosen(item.id) === item.id ? keptParent(item.id) : item.parent
        const frame = sourceTree.frameAround(item.id)
        if (frame === undefined || chosen.has(frame)) return { ...item, parent }
        const kept = keptParent(item.id)
        const from = sourceOffset(frame)
        const to = boardOffset(
          kept !== undefined && boardTree.isGroup(kept) ? boardTree.frameAround(kept) : kept,
        )
        return { ...item, x: item.x + from.x - to.x, y: item.y + from.y - to.y, parent }
      }),
      groups: source.groups.map((group) =>
        chosen.has(group.id) && topChosen(group.id) === group.id
          ? { ...group, parent: keptParent(group.id) }
          : group,
      ),
      connectors: source.connectors,
    },
    clip.ids,
    offset,
    nextName,
    clip.arrows,
  )
  const made = new Set([...copy.items, ...copy.groups].map((node) => node.id))
  const endExists = (end: Connector["from"]) => isPoint(end) || made.has(end) || present.has(end)
  const connectors = copy.connectors.filter(
    (connector) => endExists(connector.from) && endExists(connector.to),
  )
  for (const connector of connectors) made.add(connector.id)
  return { ...copy, connectors, made }
}

// Ported from diagram-ui's docs-site bundle (module 47814). See README.md.
// The drop holder (an unnamed object local to Editor in the bundle): keeps
// dropped and resized nodes where they landed, through the motion store, until
// the app's props arrive with the same values, so nothing jumps back meanwhile.
import type { Engine } from "../engine/types"
import type { NodeChange, NodeId } from "../types"

/** A change held for a node: the drop it came from, and whether that drop's frame has passed. */
export interface HeldChange extends NodeChange {
  token: number
  settled: boolean
}

export interface DropHolds {
  /** Holds every change until its props arrive; returns the token that settles them. */
  hold(changes: NodeChange[]): number
  has(id: NodeId): boolean
  waiting(id: NodeId): HeldChange[]
  /** The node's props arrived at this position: whether the motion store keeps showing a hold. */
  arrive(id: NodeId, node: Pick<NodeChange, "x" | "y" | "width" | "height">): boolean
  settle(ids: NodeId[], token: number): void
  /** Writes each node's held change (or nothing) back to the motion store. */
  restore(ids: NodeId[]): void
  held(id: NodeId): HeldChange | undefined
  /** Marks a list of ids as owned by a running interaction, which writes the motion store itself. */
  own(ids: NodeId[], on?: boolean): void
  owns(id: NodeId): boolean
}

export function createDropHolds(motion: Engine["motion"]): DropHolds {
  const waiting = new Map<NodeId, HeldChange[]>()
  const heldOf = (id: NodeId): HeldChange | undefined =>
    (waiting.get(id) ?? []).findLast((change) => !change.settled)
  const owners = new Set<NodeId[]>()
  const owns = (id: NodeId): boolean => [...owners].some((ids) => ids.includes(id))
  let lastToken = 0
  return {
    hold(changes) {
      const token = ++lastToken
      for (const change of changes) {
        const held: HeldChange = { ...heldOf(change.id), ...change, token, settled: false }
        waiting.set(change.id, [...(waiting.get(change.id) ?? []), held])
      }
      return token
    },
    has: (id) => heldOf(id) !== undefined,
    waiting: (id) => waiting.get(id) ?? [],
    arrive(id, node) {
      const list = waiting.get(id) ?? []
      const index = list.findIndex(
        (change) =>
          change.x === node.x &&
          change.y === node.y &&
          (change.width === undefined || change.width === node.width) &&
          (change.height === undefined || change.height === node.height),
      )
      const later = list.slice(index + 1)
      if (index !== -1 && later.some((change) => !change.settled)) {
        waiting.set(id, later)
        return true
      }
      const wasHeld = heldOf(id) !== undefined
      waiting.delete(id)
      if (owns(id)) return true
      if (wasHeld) motion.set(id, null)
      return wasHeld
    },
    settle(ids, token) {
      for (const id of ids) {
        const change = (waiting.get(id) ?? []).find((held) => held.token === token)
        if (!change || change.settled) continue
        const wasCurrent = change === heldOf(id)
        change.settled = true
        const next = heldOf(id)
        if (!next) waiting.delete(id)
        if (wasCurrent && !owns(id)) motion.set(id, next ?? null)
      }
    },
    restore(ids) {
      for (const id of ids) motion.set(id, heldOf(id) ?? null)
    },
    held: heldOf,
    own(ids, on = true) {
      if (on) owners.add(ids)
      else owners.delete(ids)
    },
    owns,
  }
}

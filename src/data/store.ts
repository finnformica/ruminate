import { useAtomCallback } from "jotai/utils"
import React from "react"
import { toast } from "sonner"
import { isDatabaseModeAtom, sampleGraphAtom } from "../global-state"
import { databaseApplyOps, databaseGraphAtom } from "./database-mode"
import { applyOps, type Op } from "./ops"
import { namesOwnNodes, routeOps, sharedApplyOps, sharedOriginAtom } from "./shared-mode"
import { withRootLinks } from "./tenant-root"

/**
 * The storage seam: every change to the graph goes through here as a batch
 * of ops (`src/data/ops.ts`). Signed in they go to the database runtime
 * (`src/data/database-mode.ts`: graph atom at once, store and replica behind
 * it) — or, when the batch names nodes of a note someone shared with the
 * user, to that share's runtime (`src/data/shared-mode.ts`), which pushes
 * them to the owner's partition instead. A batch spanning both is refused:
 * a block cannot live in a shared note and one of your own at once, because
 * the two are rows in two different people's corpora.
 * Signed out they apply to the in-memory sample graph.
 *
 * A batch may name the command behind it (`cause`), which the event log keeps
 * beside each change it amounts to (docs/event-sourcing.md); none does yet.
 *
 * A batch of the user's own that creates a note gets the note's root link
 * (`withRootLinks`, docs/tenant-root.md): the tenant root holds every note,
 * and this is the one place every such batch passes. A shared slice has no
 * root of the reader's to link into.
 */
export function useApplyOps() {
  return useAtomCallback(
    React.useCallback((get, set, ops: readonly Op[], extra: { cause?: string } = {}) => {
      if (ops.length === 0) return
      if (!get(isDatabaseModeAtom)) {
        const sample = get(sampleGraphAtom)
        set(sampleGraphAtom, applyOps(sample, withRootLinks(sample, ops), Date.now()))
        return
      }
      const origin = get(sharedOriginAtom)
      const route = origin.size === 0 ? { kind: "own" as const } : routeOps(ops, origin)
      if (route.kind === "own") {
        databaseApplyOps(withRootLinks(get(databaseGraphAtom), ops), extra.cause)
        return
      }
      if (route.kind === "mixed" || namesOwnNodes(ops, origin, get(databaseGraphAtom))) {
        toast("Blocks can’t be moved between your notes and notes shared with you.")
        return
      }
      sharedApplyOps(route.shareId, ops)
    }, []),
  )
}

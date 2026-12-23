import { useNavigate } from "@tanstack/react-router"
import { useStore } from "jotai"
import React from "react"
import { readDiagram, withDiagram } from "../blocks/diagram"
import { asBlockType } from "../blocks/types"
import { requestDatabaseFlush } from "../data/database-mode"
import { parseProps, propsJson } from "../data/graph"
import { useApplyOps } from "../data/store"
import { graphSnapshotAtom } from "../global-state"
import type { Board } from "../whiteboard/model/types"

/** Open a diagram block's board on its own page (`/diagrams/<id>`), for
 * the editor's Open (docs/whiteboard.md). */
export function useOpenDiagram(): (id: string) => void {
  const navigate = useNavigate()
  return React.useCallback(
    (id: string) => void navigate({ to: "/diagrams/$", params: { _splat: id } }),
    [navigate],
  )
}

/**
 * Save a diagram block's board: one `setProps` op that writes the whole
 * board as the block's `diagram` key, every other key as it is now in the
 * graph (the figure layout set in the note meanwhile is kept). A block
 * that is gone, is no longer a diagram, or holds a diagram a newer build
 * wrote, is left alone.
 */
export function useSaveDiagram(id: string): (board: Board) => void {
  const store = useStore()
  const apply = useApplyOps()
  return React.useCallback(
    (board: Board) => {
      const node = store.get(graphSnapshotAtom).nodes.get(id)
      if (!node || asBlockType(node.type) !== "diagram") return
      const current = { props: parseProps(node.props) }
      // A newer build wrote it in a shape this one does not know: leave it.
      if (readDiagram(current).newer) return
      const props = propsJson(withDiagram(current, board))
      if (props === node.props) return
      apply([{ op: "setProps", id, props }])
      void requestDatabaseFlush()
    },
    [store, apply, id],
  )
}

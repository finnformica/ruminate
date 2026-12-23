import { createFileRoute } from "@tanstack/react-router"
import { useAtomValue } from "jotai"
import { selectAtom } from "jotai/utils"
import React from "react"
import { readDiagram } from "../blocks/diagram"
import { asBlockType } from "../blocks/types"
import { Notice } from "../components/notice"
import { PageLayout } from "../components/page-layout"
import { parseProps } from "../data/graph"
import { graphSnapshotAtom } from "../global-state"
import { useSaveDiagram } from "../hooks/diagram"
import type { Board } from "../whiteboard/model/types"
import { Whiteboard } from "../whiteboard/whiteboard"

/**
 * A diagram block's board, open to edit (docs/whiteboard.md): the full
 * whiteboard — menu, history and zoom bars, tools — filling the page under
 * its header, as the whiteboard's "embedded in Ruminate" story mounts it.
 * The block's caption is the page's title. Every change is saved as the
 * block's `diagram` prop (`useSaveDiagram`), so the note's inline render
 * shows it at once. Back (the header's, or the browser's) returns to the
 * note.
 *
 * The board is read once, when the page opens: the whiteboard keeps its own
 * history from there. A block that is not a diagram is refused, and so is
 * a diagram a newer build wrote, which this one must not save over.
 */
export const Route = createFileRoute("/_appRoot/diagrams/$")({
  component: RouteComponent,
})

function RouteComponent() {
  const { _splat: blockId = "" } = Route.useParams()
  return <DiagramPage key={blockId} blockId={blockId} />
}

function DiagramPage({ blockId }: { blockId: string }) {
  const nodeAtom = React.useMemo(
    () => selectAtom(graphSnapshotAtom, (snapshot) => snapshot.nodes.get(blockId)),
    [blockId],
  )
  const node = useAtomValue(nodeAtom)
  const save = useSaveDiagram(blockId)
  const isDiagram = node !== undefined && asBlockType(node.type) === "diagram"
  // Read once, when the block is first in hand (it may arrive after the
  // page, on a fresh load): the whiteboard holds the board from here on,
  // and a save coming back through the graph must not reset it.
  const [board, setBoard] = React.useState<Board | null>()
  if (board === undefined && isDiagram)
    setBoard(readDiagram({ props: parseProps(node.props) }).board)
  const title = node?.text.trim() || "Diagram"

  return (
    <PageLayout title={<span className="truncate">{title}</span>}>
      {board ? (
        <div data-testid="diagram-editor" className="h-full">
          <Whiteboard board={board} onChange={save} standalone />
        </div>
      ) : (
        <div className="mx-auto w-full max-w-3xl p-4">
          <Notice>
            {board === null
              ? "This diagram was made in a newer version of Ruminate. Update to edit it."
              : "This block is not a diagram."}
          </Notice>
        </div>
      )}
    </PageLayout>
  )
}

import { Diagram } from "diagram-ui"
import type { ReactNode } from "react"
import { frameOfConnector } from "../../whiteboard/model/connectors"
import { groupLabelOf, treeOf } from "../../whiteboard/model/tree"
import type { Board, Connector } from "../../whiteboard/model/types"
import { EXAMPLE_ROOT } from "../../whiteboard/ui/classes"
import { ConnectorEdge } from "../../whiteboard/ui/connector-edge"
import { GroupNode, ItemNode } from "../../whiteboard/ui/item-node"
import { cx } from "../../utils/cx"

const nothing = () => {}

/**
 * **A board drawn, not edited** (docs/whiteboard.md): the whiteboard's own
 * items, groups and connectors (`src/whiteboard/ui`) in a diagram-ui
 * viewport with no `Diagram.Editor` under it, which is diagram-ui's
 * read-only mode — the same parts the editor draws, so a diagram looks the
 * same in a note as on its own page, live and in the theme's colours.
 *
 * The view fits the board once, when it mounts, and never zooms past 100%:
 * a small sketch stays its own size. It takes no pointer and no focus
 * (`inert`): the row around it keeps its clicks, and a wheel over it
 * scrolls the page. The caller remounts it (`key`) when the board changes.
 */
export function DiagramView({ board, className }: { board: Board; className?: string }) {
  const tree = treeOf(board)
  const byId = new Map(board.items.map((item) => [item.id, item]))

  const renderConnector = (connector: Connector) => (
    <ConnectorEdge
      key={connector.id}
      connector={connector}
      byId={byId}
      labelling={false}
      onLabel={nothing}
      onLabelSave={nothing}
      onLabelCancel={nothing}
      onLabelMove={nothing}
    />
  )
  const renderNode = (id: string): ReactNode => {
    if (tree.isGroup(id)) {
      return (
        <GroupNode key={id} id={id} label={groupLabelOf(tree, byId, id)} active={false} open>
          {tree.children(id).map(renderNode)}
        </GroupNode>
      )
    }
    const item = byId.get(id)
    if (!item) return null
    return (
      <ItemNode
        key={item.id}
        item={item}
        active={false}
        editing={false}
        onEdit={nothing}
        onSave={nothing}
        onDone={nothing}
      >
        {item.kind === "frame" ? tree.children(item.id).map(renderNode) : null}
        {item.kind === "frame" ? (
          <Diagram.Edges>
            {board.connectors
              .filter((connector) => frameOfConnector(connector, tree) === item.id)
              .map(renderConnector)}
          </Diagram.Edges>
        ) : null}
      </ItemNode>
    )
  }

  return (
    <div
      inert
      data-testid="diagram-view"
      className={cx(
        "landing landing-example pointer-events-none relative overflow-hidden font-landing",
        className,
      )}
    >
      <Diagram.Root gridSize={16} selectionMode="none">
        <Diagram.Viewport
          aria-label="Diagram"
          defaultViewport="fit"
          maxZoom={1}
          minZoom={0.05}
          panOn={[]}
          className={EXAMPLE_ROOT}
        >
          <Diagram.Nodes>{tree.children(undefined).map(renderNode)}</Diagram.Nodes>
          <Diagram.Edges>
            {board.connectors
              .filter((connector) => !frameOfConnector(connector, tree))
              .map(renderConnector)}
          </Diagram.Edges>
        </Diagram.Viewport>
      </Diagram.Root>
    </div>
  )
}

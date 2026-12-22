// Ported from diagram-ui's docs-site bundle (module 12344). See README.md.
import type { ReactNode } from "react"
import { ITEMS_CONTAINER_STYLE, useItemsContainerGuard } from "./items-containers"
import { InsideNodesContext } from "../engine/contexts"

export interface NodesProps {
  children?: ReactNode
}

// Diagram.Nodes, L15662-15671: the top-level node container (`data-diagram-nodes`, absolute at 0,0). The guard throws if outside a Viewport or inside a Diagram.Node; it sets InsideNodesContext to true so nodes know they are top-level.
export function Nodes({ children }: NodesProps) {
  useItemsContainerGuard("Diagram.Nodes")
  return (
    <div data-diagram-nodes="" style={ITEMS_CONTAINER_STYLE}>
      <InsideNodesContext.Provider value>{children}</InsideNodesContext.Provider>
    </div>
  )
}

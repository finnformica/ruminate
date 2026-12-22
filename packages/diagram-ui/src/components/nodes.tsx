// Ported from diagram-ui's docs-site bundle (module 12344). See README.md.
import { ITEMS_CONTAINER_STYLE, useItemsContainerGuard } from "./items-containers"
import { InsideNodesContext } from "../engine/contexts"

// Diagram.Nodes, L15662-15671: the top-level node container (`data-diagram-nodes`, absolute at 0,0). gr('Diagram.Nodes') throws if outside a Viewport or inside a Diagram.Node; it sets the da context to true so nodes know they are top-level.
export function Nodes({
  children: a
}) {
  return useItemsContainerGuard("Diagram.Nodes"), <div data-diagram-nodes="" style={ITEMS_CONTAINER_STYLE}><InsideNodesContext.Provider value>{a}</InsideNodesContext.Provider></div>;
}

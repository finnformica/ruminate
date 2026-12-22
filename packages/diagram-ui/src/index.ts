// diagram-ui: the package index.
//
// A port of Claudio Scotto's unreleased diagram-ui, transcribed from its
// docs-site bundle (see README.md). The public surface follows the docs:
// the `Diagram` namespace of compound parts, the hooks, `isPoint`, and the types.
export * as Diagram from "./components/diagram"

export {
  useDiagram,
  useSelection,
  useIsSelected,
  useViewport,
  useViewportListener,
  useEdgeGeometry,
} from "./hooks"
export { useShortcuts } from "./components/shortcut-help"
export { useDelete } from "./use-delete"
export { isPointEnd as isPoint } from "./paths/path-data"

export type * from "./types"

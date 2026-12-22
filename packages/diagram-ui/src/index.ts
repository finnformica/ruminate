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

// The props of every part, for apps that type their own wrappers.
export type { AlignmentGuidesProps } from "./components/alignment-guides"
export type { AnchorIndicatorProps } from "./components/anchor-indicator"
export type { ConnectHandleProps } from "./components/connect-handle"
export type {
  ConnectionPreviewExtensionProps,
  ConnectionPreviewProps,
} from "./components/connection-preview"
export type { DragHandleProps } from "./components/drag-handle"
export type { DrawLayerProps, DrawPreviewProps } from "./components/draw-layer"
export type { EdgeContentProps, EdgeLabelProps } from "./components/edge-content"
export type { EdgeExtensionProps } from "./components/edge-extension"
export type { EdgeHandleProps } from "./components/edge-handle"
export type { EdgePathProps } from "./components/edge"
export type { GroupProps } from "./components/group"
export type {
  PathHandlesProps,
  PathInsertHandleProps,
  PathPointHandleProps,
  PathSegmentHandleProps,
  PolylineHandlesProps,
  SmoothStepHandlesProps,
} from "./components/path-handles"
export type { PortProps } from "./components/port"
export type { SelectionBoundsProps } from "./components/selection-bounds"
export type { ToolbarProps } from "./components/toolbar"
export type { EdgeGeometry } from "./hooks"
export type { BackgroundProps } from "./components/background"
export type { EdgePathHandleProps } from "./components/edge-path-handle"
export type { EdgePathHandlesProps } from "./components/edge-path-handles"
export type { EdgeProps } from "./components/edge"
export type { EdgesProps } from "./components/edges"
export type {
  MinimapEdgesProps,
  MinimapMaskProps,
  MinimapNodesProps,
  MinimapRootProps,
  MinimapViewportIndicatorProps,
} from "./components/minimap"
export type { NodeProps } from "./components/node"
export type { NodesProps } from "./components/nodes"
export type { ResizeHandleProps } from "./components/resize-handle"
export type { RootProps } from "./components/root"
export type { SelectionBoxProps } from "./components/selection-box"
export type {
  SelectionToolbarButtonProps,
  SelectionToolbarPortalProps,
  SelectionToolbarRootProps,
  SelectionToolbarSeparatorProps,
} from "./components/selection-toolbar"
export type { ToolbarButtonProps, ToolbarSeparatorProps } from "./components/toolbar"
export type { ViewportProps } from "./components/viewport"
export type { EditorProps } from "./editor/editor-types"

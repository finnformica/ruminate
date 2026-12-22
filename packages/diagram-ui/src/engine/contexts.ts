// Ported from diagram-ui's docs-site bundle (module 48670). See README.md.
import { createContext, useContext } from "react"
import type { EditorContextValue } from "../editor/editor-types"
import type { NodeId, Point, Rect } from "../types"
import type { Engine } from "./types"

// [0]: the z values of a layer with nothing retained
export const DEFAULT_Z_VALUES: number[] = [0]

/**
 * Diagram.Editor's shared state, as EditorContext provides it: `enabled` (false while the Editor
 * is `disabled`), one flag per handler prop, and the registries the editor's parts write to.
 * Declared with the editor's own types in editor/editor-types.ts.
 */
export type EditorState = EditorContextValue

// Context of Diagram.Editor's shared state (enabled flags, handles, guides, remove/startConnect slots); null outside an Editor
export const EditorContext = createContext<EditorState | null>(null)

// Interaction kinds that are not editing: pan, pinch, wheel
export const VIEW_INTERACTIONS = new Set<string>(["pan", "pinch", "wheel"])

// The interaction kind 'keyboardMove' (hides the selection toolbar while moving with the keyboard)
export const KEYBOARD_MOVE_INTERACTION = "keyboardMove"

// Context holding the engine object created by Diagram.Root (createEngine)
export const EngineContext = createContext<Engine | null>(null)

// Id of the enclosing Diagram.Node/Group, undefined at the top level
export const ParentNodeContext = createContext<NodeId | undefined>(undefined)

/** The enclosing node's content origin that children add to their own position; a Group names itself in `group`. */
export interface ParentOffset extends Point {
  group?: NodeId
}

// The enclosing node's content origin {x, y, group?} that children add to their own position
export const ParentOffsetContext = createContext<ParentOffset>({ x: 0, y: 0 })

// Makes a parent offset relative to its group's current position (reads the groups store) when it carries a `group`
export function offsetWithinGroup(groups: Engine["groups"], offset: ParentOffset): Point {
  if (offset.group === undefined) return offset
  const groupBounds: Rect | undefined = groups.get(offset.group)
  return groupBounds ? { x: offset.x - groupBounds.x, y: offset.y - groupBounds.y } : offset
}

// The Diagram.Edges layer id (useId) edges render into; null outside Edges
export const EdgesLayerContext = createContext<string | null>(null)

// True inside Diagram.Nodes (false again inside an Edges layer nested in a node)
export const InsideNodesContext = createContext<boolean>(false)

// True inside Diagram.Viewport; parts throw when it is false
export const InsideViewportContext = createContext<boolean>(false)

// The Root's gridSize (default 16)
export const GridSizeContext = createContext<number>(16)

// Reads EngineContext; throws "<name> must be rendered inside Diagram.Root"
export function useEngine(name: string): Engine {
  const engine = useContext(EngineContext)
  if (!engine) throw Error(`[diagram-ui] ${name} must be rendered inside Diagram.Root.`)
  return engine
}

// Zero rect returned by getVisibleBounds before the viewport has a size
export const EMPTY_RECT: Rect = { x: 0, y: 0, width: 0, height: 0 }

// data-diagram-edge-content, data-diagram-edge-handle, data-diagram-path-handles: attributes whose value names the edge a focused element belongs to
export const EDGE_OWNER_ATTRIBUTES: string[] = [
  "data-diagram-edge-content",
  "data-diagram-edge-handle",
  "data-diagram-path-handles",
]

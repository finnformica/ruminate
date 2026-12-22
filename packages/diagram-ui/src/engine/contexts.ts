// Ported from diagram-ui's docs-site bundle (module 48670). See README.md.
import { createContext, useContext } from "react"

// [0]: the z values of a layer with nothing retained
export let DEFAULT_Z_VALUES = [0],
  EditorContext = createContext(null),
  VIEW_INTERACTIONS = new Set(["pan", "pinch", "wheel"]),
  KEYBOARD_MOVE_INTERACTION = "keyboardMove",
  EngineContext = createContext(null),
  ParentNodeContext = createContext(undefined),
  ParentOffsetContext = createContext({
    x: 0,
    y: 0
  });
// Makes a parent offset relative to its group's current position (reads the groups store) when it carries a `group`
export function offsetWithinGroup(a, b) {
  if (undefined === b.group) return b;
  let c = a.get(b.group);
  return c ? {
    x: b.x - c.x,
    y: b.y - c.y
  } : b;
}
// The Diagram.Edges layer id (useId) edges render into; null outside Edges
export let EdgesLayerContext = createContext(null),
  InsideNodesContext = createContext(false),
  InsideViewportContext = createContext(false),
  GridSizeContext = createContext(16);
// Reads EngineContext; throws "<name> must be rendered inside Diagram.Root"
export function useEngine(a) {
  let b = useContext(EngineContext);
  if (!b) throw Error(`[diagram-ui] ${a} must be rendered inside Diagram.Root.`);
  return b;
}
// Zero rect returned by getVisibleBounds before the viewport has a size
export let EMPTY_RECT = {
    x: 0,
    y: 0,
    width: 0,
    height: 0
  },
  EDGE_OWNER_ATTRIBUTES = ["data-diagram-edge-content", "data-diagram-edge-handle", "data-diagram-path-handles"];

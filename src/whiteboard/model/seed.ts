// Ported from the docs site's whiteboard example (chunk lazy_0tzny3mnrlzy1.js, module 19619;
// minified ca, cb, cc, cd). The demo's own board, the empty board, and the box around the demo.
import { newConnector } from "./connectors"
import { boundsUnion, newItem, newSticky } from "./kinds"
import type { Board, Rect } from "./types"

/** The box of a step in the demo's flow. */
const FLOW_BOX = { width: 200, height: 96 }

/** The "Using diagram-ui" board the demo opens with. */
export const SEED_BOARD: Board = {
  items: [
    newItem("flow", "frame", 0, 0, "Using diagram-ui", "violet", { width: 1636, height: 384 }),
    ...[
      newItem("install", "ellipse", 48, 144, "Install diagram-ui", "green", {
        ...FLOW_BOX,
        width: 180,
      }),
      newItem("render", "rect", 288, 144, "Render your nodes and edges", "blue", FLOW_BOX),
      newItem("edit", "diamond", 548, 122, "Will people edit it?", "violet", {
        width: 180,
        height: 140,
      }),
      newItem("editor", "rect", 808, 32, "Add Diagram.Editor", "blue", FLOW_BOX),
      newItem("readonly", "rect", 808, 256, "Keep it read-only", "blue", FLOW_BOX),
      newItem("style", "ellipse", 1108, 144, "Style it your way", "green", FLOW_BOX),
      newItem("keyboard", "rect", 1388, 144, "Try it with a keyboard", "orange", FLOW_BOX),
    ].map((item) => ({ ...item, parent: "flow" })),
    newSticky("s4", 48, 456, "Headless: every part takes your own classes", "orange", "Mira"),
    newSticky("s5", 240, 456, "Tab walks the items, arrow keys move them", "violet", "Jon"),
    newSticky(
      "s6",
      432,
      456,
      "Your state is the model; edits come back as intents",
      "yellow",
      "Ana",
    ),
    newSticky("s3", 624, 456, "Drags write to the DOM, never to React state", "blue", "Ana"),
    newSticky("s9", 816, 456, "Read-only apps ship no editor code", "green", "Leo"),
  ],
  connectors: [
    newConnector("c1", "install", "render"),
    newConnector("c2", "render", "edit"),
    newConnector("c3", "edit", "editor", { label: "Yes" }),
    newConnector("c4", "edit", "readonly", { label: "No" }),
    newConnector("c5", "editor", "style"),
    newConnector("c6", "readonly", "style"),
    newConnector("c7", "style", "keyboard", { colour: "orange", route: "curved" }),
    newConnector("c9", "s9", "readonly", {
      colour: "black",
      line: "dashed",
      end: "none",
      route: "curved",
    }),
  ],
  groups: [],
}

/** A board with nothing on it. */
export const EMPTY_BOARD: Board = { items: [], connectors: [], groups: [] }

/** The box around the demo board's top-level items, for the example frame's first view. */
export const SEED_BOUNDS: Rect = boundsUnion(SEED_BOARD.items.filter((item) => !item.parent))

// Ported from diagram-ui's docs-site bundle (module 25461). See README.md.
import { createContext, useContext } from "react"
import { Slot } from "./slot"
import { EditorContext, ParentNodeContext } from "../engine/contexts"

// Boolean context set by SelectionBounds so ResizeHandles inside it get pointerEvents: auto
export let InsideSelectionBoundsContext = createContext(false),
  CORNER_RESIZE_HANDLE_STYLE = {
    translate: "-50% -50%",
    zIndex: 1
  },
  RESIZE_HANDLE_POSITION_STYLES = {
    top: {
      left: 0,
      right: 0,
      top: 0,
      translate: "0 -50%"
    },
    bottom: {
      left: 0,
      right: 0,
      top: "100%",
      translate: "0 -50%"
    },
    left: {
      top: 0,
      bottom: 0,
      left: 0,
      translate: "-50% 0"
    },
    right: {
      top: 0,
      bottom: 0,
      left: "100%",
      translate: "-50% 0"
    },
    "top-left": {
      left: 0,
      top: 0,
      ...CORNER_RESIZE_HANDLE_STYLE
    },
    "top-right": {
      left: "100%",
      top: 0,
      ...CORNER_RESIZE_HANDLE_STYLE
    },
    "bottom-right": {
      left: "100%",
      top: "100%",
      ...CORNER_RESIZE_HANDLE_STYLE
    },
    "bottom-left": {
      left: 0,
      top: "100%",
      ...CORNER_RESIZE_HANDLE_STYLE
    }
  },
  ResizeHandle = function ({
    position: a,
    asChild: d = false,
    style: e,
    ref: f,
    ...g
  }) {
    useContext(EditorContext), useContext(ParentNodeContext);
    let h = useContext(InsideSelectionBoundsContext),
      Component = d ? Slot : "div";
    return <Component ref={f} aria-hidden data-diagram-resize-handle="" data-position={a} {...g} style={{
      position: "absolute",
      ...RESIZE_HANDLE_POSITION_STYLES[a],
      ...(h ? {
        pointerEvents: "auto"
      } : undefined),
      ...e
    }} />;
  };
ResizeHandle.displayName = "Diagram.ResizeHandle";

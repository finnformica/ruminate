// Ported from diagram-ui's docs-site bundle (module 25461). See README.md.
import { createContext, useContext, useLayoutEffect, useRef } from "react"
import { Slot } from "./slot"
import { useEngine } from "../engine/contexts"
import { chainHandler, useMergedRefs } from "../engine/react-utils"

// Picks shiftKey/altKey/metaKey/ctrlKey off a pointer or keyboard event for PathHandleMove.modifiers
export let modifierKeysOf = a => ({
    shiftKey: a.shiftKey,
    altKey: a.altKey,
    metaKey: a.metaKey,
    ctrlKey: a.ctrlKey
  }),
  PATH_END_KEYS = ["fromAnchor", "toAnchor", "fromGap", "toGap"],
  PATH_HANDLE_KINDS = new Set(["segment", "point", "insert"]),
  pathHandleKindOf = a => {
    let b = a.element.getAttribute("data-kind") ?? "";
    return PATH_HANDLE_KINDS.has(b) ? b : "handle";
  },
  EdgePathHandlesContext = createContext(null),
  EDGE_PATH_HANDLE_NAME = "Diagram.EdgePathHandle",
  EdgePathHandle = function ({
    position: a,
    onMove: d,
    onRemove: e,
    asChild: f = false,
    style: g,
    onDoubleClick: h,
    ref: i,
    ...j
  }) {
    let k = useContext(EdgePathHandlesContext);
    if (!k) throw Error(`[diagram-ui] ${EDGE_PATH_HANDLE_NAME} must be rendered inside Diagram.EdgePathHandles.`);
    let l = useEngine(EDGE_PATH_HANDLE_NAME),
      m = useRef(null),
      n = useMergedRefs(i, m),
      o = useRef({
        position: a
      });
    o.current = {
      position: a,
      ...(d ? {
        onMove: d
      } : {}),
      ...(e ? {
        onRemove: e
      } : {})
    };
    let p = function (a, b, d) {
        let e = useRef(null);
        useLayoutEffect(() => {
          let c = b.current;
          if (!a || !c) return;
          let f = {
            element: c,
            props: d,
            at: null
          };
          e.current = f;
          let g = a.register(f);
          return () => {
            g(), e.current === f && (e.current = null);
          };
        }, [a, b, d]);
        let {
            position: f
          } = d.current,
          g = "function" == typeof f ? f : `${f.x},${f.y}`;
        return useLayoutEffect(() => {
          let b = e.current;
          a && b && undefined !== g && a.place(b);
        }, [a, g]), e;
      }(k, m, o),
      q = {
        position: "absolute",
        left: 0,
        top: 0,
        ...g
      },
      Component = f ? Slot : "div";
    return <Component ref={n} data-diagram-path-handle="" {...j} style={q} onDoubleClick={chainHandler(h, () => {
      let a = p.current;
      a && l.pathEdit.current?.remove(k.edge, a);
    })} />;
  };
EdgePathHandle.displayName = EDGE_PATH_HANDLE_NAME;

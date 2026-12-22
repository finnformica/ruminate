// Ported from diagram-ui's docs-site bundle (module 1668). See README.md.
import { useCallback, useContext } from "react"
import { Slot } from "./slot"
import { connectHandleAnchors } from "../editor/connect-state"
import { EditorContext, ParentNodeContext } from "../engine/contexts"
import { useMergedRefs } from "../engine/react-utils"
import { resolveAnchor } from "../geometry/anchor"

// start, center, end
export let ANCHOR_KEYWORDS = new Set(["start", "center", "end"]),
  isFiniteNumber = a => "number" == typeof a && Number.isFinite(a),
  isAnchorValue = a => isFiniteNumber(a) || ANCHOR_KEYWORDS.has(a),
  isOptionalFiniteNumber = a => undefined === a || isFiniteNumber(a),
  ConnectHandle = function ({
    asChild: a = false,
    fromAnchor: d,
    ref: e,
    ...f
  }) {
    var g;
    let h, i, j, k;
    useContext(EditorContext);
    useContext(ParentNodeContext);
    let l = useMergedRefs(e, (g = function (a) {
        if (a && isAnchorValue(a.x) && isAnchorValue(a.y) && isOptionalFiniteNumber(a.offsetX) && isOptionalFiniteNumber(a.offsetY)) return resolveAnchor(a);
      }(d), h = g?.x, i = g?.y, j = g?.offsetX, k = g?.offsetY, useCallback(a => {
        if (!a || undefined === h || undefined === i) return;
        let b = {
          x: h,
          y: i
        };
        return undefined !== j && (b.offsetX = j), undefined !== k && (b.offsetY = k), connectHandleAnchors.set(a, b), () => {
          connectHandleAnchors.delete(a);
        };
      }, [h, i, j, k]))),
      Component = a ? Slot : "div";
    return <Component ref={l} data-diagram-connect-handle="" {...f} />;
  };
ConnectHandle.displayName = "Diagram.ConnectHandle";

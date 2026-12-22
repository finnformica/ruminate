// Ported from diagram-ui's docs-site bundle (module 1668). See README.md.
import { useContext, useRef } from "react"
import { centeredTranslate } from "./edge"
import { Slot } from "./slot"
import { useConnectionPreviewState } from "../editor/connect-state"
import { endAttachPoint } from "../editor/connect-targets"
import { EditorContext, InsideViewportContext, ParentNodeContext, useEngine } from "../engine/contexts"
import { useMergedRefs } from "../engine/react-utils"

// 'Diagram.AnchorIndicator'
export let ANCHOR_INDICATOR_NAME = "Diagram.AnchorIndicator",
  AnchorIndicator = function ({
    asChild: a = false,
    style: d,
    ref: e,
    ...f
  }) {
    let {
      store: g
    } = useEngine(ANCHOR_INDICATOR_NAME);
    if (!useContext(InsideViewportContext)) throw Error(`[diagram-ui] ${ANCHOR_INDICATOR_NAME} must be rendered inside Diagram.Viewport.`);
    let h = useContext(EditorContext);
    useContext(ParentNodeContext);
    let i = useRef(null),
      j = useMergedRefs(e, i);
    useConnectionPreviewState(h, i, (a, b) => {
      let c = !b || "x" in b.moving ? null : endAttachPoint(g, b.moving);
      if (a.style.display = c ? "" : "none", !c) return void a.setAttribute("data-state", "closed");
      let d = c.exact ? "exact" : "center";
      c.free && (d = "free"), a.setAttribute("data-state", d), a.style.translate = centeredTranslate(c.point);
    });
    let k = {
        ...d,
        position: "absolute",
        left: 0,
        top: 0,
        pointerEvents: "none",
        display: "none"
      },
      Component = a ? Slot : "div";
    return <Component ref={j} data-diagram-anchor-indicator="" data-state="closed" aria-hidden {...f} style={k} />;
  };
AnchorIndicator.displayName = ANCHOR_INDICATOR_NAME;

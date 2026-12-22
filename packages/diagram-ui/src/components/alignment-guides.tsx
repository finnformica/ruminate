// Ported from diagram-ui's docs-site bundle (module 1668). See README.md.
import { useContext, useLayoutEffect, useRef } from "react"
import { EditorContext, InsideViewportContext, ParentNodeContext, useEngine } from "../engine/contexts"
import { useMergedRefs } from "../engine/react-utils"

// 'Diagram.AlignmentGuides'
export let ALIGNMENT_GUIDES_NAME = "Diagram.AlignmentGuides",
  AlignmentGuides = function ({
    ref: a,
    style: d,
    ...e
  }) {
    var f;
    if (useEngine(ALIGNMENT_GUIDES_NAME), !useContext(InsideViewportContext)) throw Error(`[diagram-ui] ${ALIGNMENT_GUIDES_NAME} must be rendered inside Diagram.Viewport.`);
    let g = useContext(EditorContext);
    useContext(ParentNodeContext);
    let h = useRef(null),
      i = useMergedRefs(a, h),
      j = useRef(null);
    return f = g?.guides, useLayoutEffect(() => {
      if (!f) return;
      let a = a => {
        let b = h.current;
        if (!b) return;
        let c = a.length > 0;
        j.current && (j.current.style.display = c ? "" : "none"), b.setAttribute("data-state", c ? "open" : "closed"), b.setAttribute("d", a.map(([a, b]) => `M${a.x} ${a.y}L${b.x} ${b.y}`).join(""));
      };
      return f.add(a), () => {
        f.delete(a);
      };
    }, [f, h, j]), <svg ref={j} aria-hidden data-diagram-alignment-guides-layer="" stroke="currentColor" style={{
      position: "absolute",
      left: 0,
      top: 0,
      width: 1,
      height: 1,
      overflow: "visible",
      pointerEvents: "none",
      display: "none"
    }}><path ref={i} fill="none" data-diagram-alignment-guides="" data-state="closed" style={{
        vectorEffect: "non-scaling-stroke",
        ...d
      }} {...e} /></svg>;
  };
AlignmentGuides.displayName = ALIGNMENT_GUIDES_NAME;

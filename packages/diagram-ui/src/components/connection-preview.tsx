// Ported from diagram-ui's docs-site bundle (module 1668). See README.md.
import { useContext, useId, useLayoutEffect, useRef } from "react"
import { MarkerDef } from "./marker-def"
import { useConnectionPreviewState } from "../editor/connect-state"
import { routePreviewPath } from "../editor/connect-targets"
import { EditorContext, InsideViewportContext, ParentNodeContext, useEngine } from "../engine/contexts"
import { useMergedRefs } from "../engine/react-utils"
import { insideLineSegments } from "../paths/edge-ends"
import { normalizePathConfig } from "../paths/path-config"
import { segmentsToPathData } from "../paths/path-data"

// 'Diagram.ConnectionPreview'
export let CONNECTION_PREVIEW_NAME = "Diagram.ConnectionPreview",
  ConnectionPreview = function ({
    path: a = "straight",
    markerStart: d,
    markerEnd: e,
    ref: f,
    ...g
  }) {
    let {
      store: h
    } = useEngine(CONNECTION_PREVIEW_NAME);
    if (!useContext(InsideViewportContext)) throw Error(`[diagram-ui] ${CONNECTION_PREVIEW_NAME} must be rendered inside Diagram.Viewport.`);
    let i = useContext(EditorContext);
    useContext(ParentNodeContext);
    let j = useRef(null),
      k = useMergedRefs(f, j),
      l = useRef(null),
      m = normalizePathConfig(a);
    useLayoutEffect(() => {
      if (!i) return;
      let a = i.previewPath;
      return a.current = m, () => {
        a.current === m && (a.current = null);
      };
    }, [i, m]);
    let n = {
        start: d?.length ?? 0,
        end: e?.length ?? 0
      },
      o = `diagram-preview-marker${useId().replace(/[^\w-]/g, "")}`;
    return useConnectionPreviewState(i, j, (a, b) => {
      let c = b && null === b.edge ? routePreviewPath(h, b.fixed, b.moving, b.side, m, n) : null,
        d = null !== c;
      l.current && (l.current.style.display = d ? "" : "none"), a.setAttribute("data-state", d ? "open" : "closed"), b?.pending ? a.setAttribute("data-pending", "") : a.removeAttribute("data-pending"), c && a.setAttribute("d", segmentsToPathData(c.segments));
    }), <svg ref={l} aria-hidden data-diagram-connection-preview-layer="" stroke="currentColor" style={{
      position: "absolute",
      left: 0,
      top: 0,
      width: 1,
      height: 1,
      overflow: "visible",
      pointerEvents: "none",
      display: "none"
    }}>{d || e ? <defs>{d ? <MarkerDef id={`${o}-start`} spec={d} /> : null}{e ? <MarkerDef id={`${o}-end`} spec={e} /> : null}</defs> : null}<path ref={k} fill="none" data-diagram-connection-preview="" data-state="closed" markerStart={d ? `url(#${o}-start)` : undefined} markerEnd={e ? `url(#${o}-end)` : undefined} {...g} /></svg>;
  };
// Path d of an edge's inside-the-nodes segments (from and to), for extensions
export function insidePathD(a) {
  return a ? segmentsToPathData([...insideLineSegments(a.from), ...insideLineSegments(a.to)]) : "";
}
ConnectionPreview.displayName = CONNECTION_PREVIEW_NAME;
// 'Diagram.ConnectionPreviewExtension'
export let CONNECTION_PREVIEW_EXTENSION_NAME = "Diagram.ConnectionPreviewExtension",
  STRAIGHT_PATH_CONFIG = {
    type: "straight"
  },
  ConnectionPreviewExtension = function ({
    ref: a,
    ...d
  }) {
    let {
      store: e
    } = useEngine(CONNECTION_PREVIEW_EXTENSION_NAME);
    if (!useContext(InsideViewportContext)) throw Error(`[diagram-ui] ${CONNECTION_PREVIEW_EXTENSION_NAME} must be rendered inside Diagram.Viewport.`);
    let f = useContext(EditorContext);
    useContext(ParentNodeContext);
    let g = useRef(null),
      h = useMergedRefs(a, g),
      i = useRef(null);
    return useConnectionPreviewState(f, g, (a, b) => {
      let c = f?.previewPath.current ?? STRAIGHT_PATH_CONFIG,
        d = b && null === b.edge ? routePreviewPath(e, b.fixed, b.moving, b.side, c) : null,
        g = null !== d;
      i.current && (i.current.style.display = g ? "" : "none"), a.setAttribute("data-state", g ? "open" : "closed"), b?.pending ? a.setAttribute("data-pending", "") : a.removeAttribute("data-pending"), a.setAttribute("d", insidePathD(d?.inside));
    }), <svg ref={i} aria-hidden data-diagram-connection-preview-extension-layer="" stroke="currentColor" style={{
      position: "absolute",
      left: 0,
      top: 0,
      width: 1,
      height: 1,
      overflow: "visible",
      pointerEvents: "none",
      display: "none"
    }}><path ref={h} fill="none" data-diagram-connection-preview-extension="" data-state="closed" {...d} /></svg>;
  };
ConnectionPreviewExtension.displayName = CONNECTION_PREVIEW_EXTENSION_NAME;

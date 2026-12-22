// Ported from diagram-ui's docs-site bundle (module 1668). See README.md.
// style { fill: context-stroke } for filled marker shapes
let CONTEXT_STROKE_FILL = {
    fill: "context-stroke"
  },
  CONTEXT_STROKE_STROKE = {
    stroke: "context-stroke"
  };
// Renders a <marker> for a MarkerSpec (arrow, arrowOpen, circle, diamond, custom)
export function MarkerDef({
  id: a,
  spec: c
}) {
  return <marker id={a} markerUnits="userSpaceOnUse" markerWidth={c.size} markerHeight={c.size} refX={0} refY={0} orient="auto-start-reverse" overflow="visible">{function (a) {
      let c = a.size;
      switch (a.kind) {
        case "arrow":
          return <path d={`M0 ${-c / 2}L${c} 0L0 ${c / 2}Z`} fill="currentColor" style={CONTEXT_STROKE_FILL} />;
        case "arrowOpen":
          return <path d={`M${-c} ${-c / 2}L0 0L${-c} ${c / 2}`} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" style={CONTEXT_STROKE_STROKE} />;
        case "circle":
          return <circle cx={c / 2} cy={0} r={c / 2} fill="currentColor" style={CONTEXT_STROKE_FILL} />;
        case "diamond":
          return <path d={`M0 0L${c / 2} ${-(0.3 * c)}L${c} 0L${c / 2} ${0.3 * c}Z`} fill="currentColor" style={CONTEXT_STROKE_FILL} />;
        case "custom":
          return a.render?.() ?? null;
      }
    }(c)}</marker>;
}

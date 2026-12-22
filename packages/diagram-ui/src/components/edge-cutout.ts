// Ported from diagram-ui's docs-site bundle (module 1668). See README.md.
import { pointAlongPathWithSide } from "./edge-content-placement"

// Bounding boxes of an edge's contents along its path (cutout ones on the line only when asked)
export function edgeContentBoxes(a, b, c = false) {
  let d = [];
  if (!a) return d;
  for (let e of b ?? []) {
    let b = e.live ?? e.props.current;
    if (c && !(e.props.current.cutout && "on" === b.side)) continue;
    let f = e.size && function (a, b, c) {
      let d = pointAlongPathWithSide(a, b.at, b.side);
      if (!d) return;
      let {
        point: e,
        shift: f
      } = d;
      return {
        x: e.x - c.width * (0.5 - 0.5 * f.x),
        y: e.y - c.height * (0.5 - 0.5 * f.y),
        width: c.width,
        height: c.height
      };
    }(a.segments, b, e.size);
    f && d.push(f);
  }
  return d;
}
// SVG path d for a rect
export function rectPathD({
  x: a,
  y: b,
  width: c,
  height: d
}) {
  return `M${a} ${b}h${c}v${d}h${-c}Z`;
}
// document.createElementNS for SVG with attributes
export function createSvgElement(a, b) {
  let c = document.createElementNS("http://www.w3.org/2000/svg", a);
  for (let a in b) c.setAttribute(a, b[a]);
  return c;
}

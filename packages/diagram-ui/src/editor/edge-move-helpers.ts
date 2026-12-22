// Ported from diagram-ui's docs-site bundle (module 1668). See README.md.
import { edgeEndIds, edgeWithEnds, endPairsEqual } from "./edge-end-refs"
import { translatePathPoints } from "../engine/path-interpolation"
import { isPointEnd } from "../paths/path-data"

// Arrow key to +1/-1 along an edge (content move)
export let ARROW_ALONG_SIGN = {
    ArrowRight: 1,
    ArrowDown: 1,
    ArrowLeft: -1,
    ArrowUp: -1
  },
  CONTENT_SIDE_CYCLE = ["on", "left", "right"];
// guide(a, b) collects lines, show() emits them to the editor's guide listeners (clearing when empty)
export function alignmentGuideCollector(a) {
  let b = false,
    c = [];
  return {
    guide: (a, b) => {
      c.push([{
        x: a.x,
        y: a.y
      }, {
        x: b.x,
        y: b.y
      }]);
    },
    show: (d = true) => {
      let e = d ? c : [];
      if (c = [], 0 !== e.length || b) for (let c of (b = e.length > 0, a)) c(e);
    }
  };
}
// Sets or clears the edges store draft for an edge whose ends moved; returns whether a change is pending
export function draftEdgeWithEnds(a, b, c, d, e) {
  if (!d || endPairsEqual(d, edgeEndIds(c))) return a.edges.setDraft(b, null), null !== d;
  let f = edgeWithEnds(a.store, c, d);
  return f ? (a.edges.setDraft(b, e ? translatePathPoints(f.path, e) : f.path, f), true) : (a.edges.setDraft(b, null), false);
}
// { from, to } points of an edge with moved point ends
export function movedEndPoints(a, b, c) {
  let d = a.edges.get(b);
  if (!d) return null;
  let e = (a, b) => isPointEnd(a) ? {
    x: a.x,
    y: a.y
  } : b;
  return {
    from: e(c.from, d.from.point),
    to: e(c.to, d.to.point)
  };
}

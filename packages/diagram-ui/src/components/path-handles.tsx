// Ported from diagram-ui's docs-site bundle (module 25461). See README.md.
import { useContext } from "react"
import { EdgePathHandle, EdgePathHandlesContext } from "./edge-path-handle"
import { EdgePathHandles } from "./edge-path-handles"
import { midpoint } from "./node"
import { insertPoint, movePathPoint, moveSegment, removePathPoint, removeSegment } from "../paths/path-points"

// Ready-made segment handle: EdgePathHandle at the segment's midpoint with moveSegment/removeSegment defaults, data-kind=segment, data-axis
export let PathSegmentHandle = function ({
  segment: a,
  position: c,
  onMove: d,
  onRemove: e,
  ...f
}) {
  return <EdgePathHandle {...f} data-kind="segment" data-axis={a.axis} position={c ?? midpoint(a.start, a.end)} onMove={d ?? (b => moveSegment(b, a))} onRemove={e ?? (b => removeSegment(b, a))} />;
};
PathSegmentHandle.displayName = "Diagram.PathSegmentHandle";
// Exact x/y equality of two points
let pointsEqual = (a, b) => a.x === b.x && a.y === b.y,
  pathPointsOrEmpty = a => ("polyline" === a.type || "smoothStep" === a.type || "custom" === a.type ? a.points : undefined) ?? [],
  PathPointHandle = function ({
    point: a,
    position: d,
    onMove: e,
    onRemove: f,
    ...g
  }) {
    let h = useContext(EdgePathHandlesContext)?.route()?.path,
      i = h ? pathPointsOrEmpty(h).findIndex(b => pointsEqual(b, a)) : -1,
      j = {
        x: a.x,
        y: a.y
      };
    return <EdgePathHandle {...g} data-kind="point" position={d ?? (({
      path: a
    }) => {
      let b = pathPointsOrEmpty(a);
      return b.find(a => pointsEqual(a, j)) ?? b[i] ?? null;
    })} onMove={e ?? (b => movePathPoint(b, a))} onRemove={f ?? (b => removePathPoint(b, a))} />;
  };
PathPointHandle.displayName = "Diagram.PathPointHandle";
// Ready-made insert handle at a segment's midpoint with insertPoint as default onMove, data-kind=insert
let PathInsertHandle = function ({
  segment: a,
  position: c,
  onMove: d,
  ...e
}) {
  return <EdgePathHandle {...e} data-kind="insert" position={c ?? midpoint(a.start, a.end)} onMove={d ?? (b => insertPoint(b, a))} />;
};
PathInsertHandle.displayName = "Diagram.PathInsertHandle";
// Picks the handle set by path type: smoothStep -> segment handles at least minLength long; polyline -> point handles with insert handles unless insert={false}; custom -> point handles
export let PathHandles = function ({
  minLength: a = 0,
  insert: c = true,
  ...d
}) {
  return <EdgePathHandles {...d}>{d => "smoothStep" === d.path.type ? function ({
      segments: a
    }, c) {
      return a.filter(a => a.length >= c).map(a => <PathSegmentHandle key={a.key} segment={a} />);
    }(d, a) : "polyline" === d.path.type ? function ({
      path: a,
      segments: c
    }, d) {
      let e = pathPointsOrEmpty(a),
        f = [];
      for (let a = 0; a <= e.length; a++) {
        let g = c.find(b => b.key === String(a));
        d && g && f.push(<PathInsertHandle key={`insert-${g.key}`} segment={g} />);
        let h = e[a];
        h && f.push(<PathPointHandle key={`point-${a}`} point={h} />);
      }
      return f;
    }(d, c) : "custom" === d.path.type ? function ({
      path: a
    }) {
      return pathPointsOrEmpty(a).map((a, c) => <PathPointHandle key={`point-${c}`} point={a} />);
    }(d) : null}</EdgePathHandles>;
};
// CSS length for a port anchor: `${fraction*100}%`, or calc(% +/- offsetpx) when an offset is given
export function anchorOffsetCss(a, b) {
  let c = `${100 * a}%`;
  return b ? `calc(${c} ${b < 0 ? "-" : "+"} ${Math.abs(b)}px)` : c;
}
PathHandles.displayName = "Diagram.PathHandles", new WeakSet();

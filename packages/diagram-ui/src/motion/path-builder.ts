// Ported from diagram-ui's docs-site bundle (module 19156). See README.md.
import { appendRoundedPolyline } from "./path-geometry"
import { numberOrDefault } from "../util/number-guards"

// Class behind pathBuilder(): moveTo, lineTo, quadTo, curveTo, arcTo, lineThrough(points, { radius }), build()
class PathBuilder {
  segments;
  current;
  constructor(a) {
    this.current = {
      x: a.x,
      y: a.y
    }, this.segments = [{
      type: "M",
      x: a.x,
      y: a.y
    }];
  }
  moveTo(a) {
    return this.push({
      type: "M",
      x: a.x,
      y: a.y
    });
  }
  lineTo(a) {
    return this.push({
      type: "L",
      x: a.x,
      y: a.y
    });
  }
  quadTo(a, b) {
    return this.push({
      type: "Q",
      x1: a.x,
      y1: a.y,
      x: b.x,
      y: b.y
    });
  }
  curveTo(a, b, c) {
    return this.push({
      type: "C",
      x1: a.x,
      y1: a.y,
      x2: b.x,
      y2: b.y,
      x: c.x,
      y: c.y
    });
  }
  arcTo(a, b) {
    return this.push({
      type: "A",
      rx: b.rx,
      ry: b.ry ?? b.rx,
      rotation: b.rotation ?? 0,
      largeArc: b.largeArc ?? false,
      sweep: b.sweep ?? false,
      x: a.x,
      y: a.y
    });
  }
  lineThrough(a, b) {
    let c = a[a.length - 1];
    if (!c) return this;
    let d = numberOrDefault(b?.radius, "finite", 0, "");
    return appendRoundedPolyline(this.segments, this.current, a, d), this.current = {
      x: c.x,
      y: c.y
    }, this;
  }
  build() {
    return this.segments.map(a => ({
      ...a
    }));
  }
  push(a) {
    return this.segments.push(a), this.current = {
      x: a.x,
      y: a.y
    }, this;
  }
}
// Centre of a NodeGeometry's bounds
export function nodeCenter(a) {
  let b = a.bounds;
  return {
    x: b.x + b.width / 2,
    y: b.y + b.height / 2
  };
}
// Absolute point of a (resolved numeric) anchor on a NodeGeometry, with offsetX/offsetY
export function anchorPoint(a, b) {
  let c = a.bounds;
  return {
    x: c.x + b.x * c.width + (b.offsetX ?? 0),
    y: c.y + b.y * c.height + (b.offsetY ?? 0)
  };
}
// Public pathBuilder(start): new PathBuilder (diagram-ui/paths)
export function pathBuilder(a) {
  return new PathBuilder(a);
}

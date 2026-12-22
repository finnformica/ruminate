// Ported from diagram-ui's docs-site bundle (module 43809). See README.md.
import { rectsIntersect } from "../motion/geometry"

// class SpatialIndex({ cellSize = 256, maxCellsPerItem = 256 }): uniform grid of rects by id with insert/update/remove/query(rect); items spanning too many cells go into an 'oversized' set scanned on every query
export class SpatialIndex {
  #a;
  #b;
  #c = new Map();
  #d = new Map();
  #e = new Set();
  constructor(a = {}) {
    this.#a = a.cellSize ?? 256, this.#b = a.maxCellsPerItem ?? 256;
  }
  get size() {
    return this.#d.size;
  }
  has(a) {
    return this.#d.has(a);
  }
  get(a) {
    return this.#d.get(a);
  }
  insert(a, b) {
    this.#d.has(a) && this.remove(a), this.#d.set(a, b);
    let c = this.#f(b);
    cellRangeCount(c) > this.#b ? this.#e.add(a) : forEachCellKey(c, b => {
      let c = this.#c.get(b);
      c || (c = new Set(), this.#c.set(b, c)), c.add(a);
    });
  }
  update(a, b) {
    this.insert(a, b);
  }
  remove(a) {
    let b = this.#d.get(a);
    !b || (this.#d.delete(a), this.#e.delete(a) || forEachCellKey(this.#f(b), b => {
      let c = this.#c.get(b);
      c && (c.delete(a), 0 === c.size && this.#c.delete(b));
    }));
  }
  query(a) {
    let b = new Set(),
      c = this.#f(a),
      d = c => {
        if (b.has(c)) return;
        let d = this.#d.get(c);
        d && rectsIntersect(d, a) && b.add(c);
      };
    if (cellRangeCount(c) > this.#c.size) for (let a of this.#c.values()) for (let b of a) d(b);else forEachCellKey(c, a => {
      let b = this.#c.get(a);
      if (b) for (let a of b) d(a);
    });
    for (let a of this.#e) d(a);
    return [...b];
  }
  #f(a) {
    let b = this.#a;
    return {
      x0: Math.floor(a.x / b),
      y0: Math.floor(a.y / b),
      x1: Math.floor((a.x + a.width) / b),
      y1: Math.floor((a.y + a.height) / b)
    };
  }
}
// number of cells in a { x0, y0, x1, y1 } cell range
function cellRangeCount(a) {
  return (a.x1 - a.x0 + 1) * (a.y1 - a.y0 + 1);
}
// forEachCellKey(range, fn): calls fn with the 'x,y' key of every cell in the range
function forEachCellKey(a, b) {
  for (let c = a.x0; c <= a.x1; c++) for (let d = a.y0; d <= a.y1; d++) b(`${c},${d}`);
}

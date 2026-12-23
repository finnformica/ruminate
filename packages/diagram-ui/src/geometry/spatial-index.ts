// Ported from diagram-ui's docs-site bundle (module 43809). See README.md.
import { rectsIntersect } from "../motion/geometry"
import type { ItemId, Rect } from "../types"

/** The grid cells a rect covers, inclusive on both ends. */
interface CellRange {
  x0: number
  y0: number
  x1: number
  y1: number
}

export interface SpatialIndexOptions {
  /** The side of a grid cell, in diagram units (default 256). */
  cellSize?: number
  /** An item covering more cells than this is kept in the oversized set instead (default 256). */
  maxCellsPerItem?: number
}

// class SpatialIndex({ cellSize = 256, maxCellsPerItem = 256 }): uniform grid of rects by id with insert/update/remove/query(rect); items spanning too many cells go into an 'oversized' set scanned on every query
export class SpatialIndex {
  #cellSize: number
  #maxCellsPerItem: number
  #cells = new Map<string, Set<ItemId>>()
  #items = new Map<ItemId, Rect>()
  #oversized = new Set<ItemId>()

  constructor(options: SpatialIndexOptions = {}) {
    this.#cellSize = options.cellSize ?? 256
    this.#maxCellsPerItem = options.maxCellsPerItem ?? 256
  }

  get size(): number {
    return this.#items.size
  }

  has(id: ItemId): boolean {
    return this.#items.has(id)
  }

  get(id: ItemId): Rect | undefined {
    return this.#items.get(id)
  }

  insert(id: ItemId, rect: Rect): void {
    if (this.#items.has(id)) this.remove(id)
    this.#items.set(id, rect)
    const range = this.#cellRangeOf(rect)
    if (cellRangeCount(range) > this.#maxCellsPerItem) {
      this.#oversized.add(id)
    } else {
      forEachCellKey(range, (key) => {
        let cell = this.#cells.get(key)
        if (!cell) {
          cell = new Set()
          this.#cells.set(key, cell)
        }
        cell.add(id)
      })
    }
  }

  update(id: ItemId, rect: Rect): void {
    this.insert(id, rect)
  }

  remove(id: ItemId): void {
    const rect = this.#items.get(id)
    if (!rect) return
    this.#items.delete(id)
    if (this.#oversized.delete(id)) return
    forEachCellKey(this.#cellRangeOf(rect), (key) => {
      const cell = this.#cells.get(key)
      if (cell) {
        cell.delete(id)
        if (cell.size === 0) this.#cells.delete(key)
      }
    })
  }

  query(rect: Rect): ItemId[] {
    const found = new Set<ItemId>()
    const range = this.#cellRangeOf(rect)
    const consider = (id: ItemId) => {
      if (found.has(id)) return
      const candidate = this.#items.get(id)
      if (candidate && rectsIntersect(candidate, rect)) found.add(id)
    }
    if (cellRangeCount(range) > this.#cells.size) {
      for (const cell of this.#cells.values()) for (const id of cell) consider(id)
    } else {
      forEachCellKey(range, (key) => {
        const cell = this.#cells.get(key)
        if (cell) for (const id of cell) consider(id)
      })
    }
    for (const id of this.#oversized) consider(id)
    return [...found]
  }

  #cellRangeOf(rect: Rect): CellRange {
    const cellSize = this.#cellSize
    return {
      x0: Math.floor(rect.x / cellSize),
      y0: Math.floor(rect.y / cellSize),
      x1: Math.floor((rect.x + rect.width) / cellSize),
      y1: Math.floor((rect.y + rect.height) / cellSize),
    }
  }
}

// number of cells in a { x0, y0, x1, y1 } cell range
function cellRangeCount(range: CellRange): number {
  return (range.x1 - range.x0 + 1) * (range.y1 - range.y0 + 1)
}

// forEachCellKey(range, fn): calls fn with the 'x,y' key of every cell in the range
function forEachCellKey(range: CellRange, visit: (key: string) => void): void {
  for (let x = range.x0; x <= range.x1; x++) {
    for (let y = range.y0; y <= range.y1; y++) visit(`${x},${y}`)
  }
}

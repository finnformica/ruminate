import { describe, expect, it } from "vitest"
import { buildGraphSnapshot } from "../data/graph"
import { encodeHlc } from "../data/hlc"
import { opsToKeyEvents, validateProps, type KeyEvent } from "../data/key-events"
import {
  diagramLine,
  drawingBytes,
  drawingSignature,
  elementKey,
  elementsOf,
  hasDrawing,
  metaOf,
  settledProps,
  trimDrawing,
  type StoredElement,
} from "./diagram"

/** A rectangle as Excalidraw 0.18 writes one: every field it stores. */
function rectangle(n: number, over: Partial<StoredElement> = {}): StoredElement {
  return {
    id: `el_${String(n).padStart(4, "0")}_abcdefghijklm`,
    type: "rectangle",
    x: 100 + n * 20,
    y: 80 + n * 12,
    width: 160,
    height: 90,
    angle: 0,
    strokeColor: "#1e1e1e",
    backgroundColor: "transparent",
    fillStyle: "solid",
    strokeWidth: 2,
    strokeStyle: "solid",
    roughness: 1,
    opacity: 100,
    groupIds: [],
    frameId: null,
    index: `a${String(n).padStart(3, "0")}`,
    roundness: { type: 3 },
    seed: 1_000_000 + n,
    version: 3,
    versionNonce: 2_000_000 + n,
    isDeleted: false,
    boundElements: null,
    updated: 1_765_000_000_000,
    link: null,
    locked: false,
    ...over,
  }
}

/** The props of a diagram holding these elements. */
const propsOf = (elements: StoredElement[]) =>
  Object.fromEntries(elements.map((element) => [elementKey(element.id), element]))

describe("the drawing's keys", () => {
  it("reads the elements in their fractional index order, skipping a bad value", () => {
    const props = {
      ...propsOf([rectangle(2), rectangle(0), rectangle(1, { index: null })]),
      "xel.broken": "not an element",
      align: "left",
    }
    expect(elementsOf({ props }).map((element) => element.id)).toEqual([
      rectangle(0).id,
      rectangle(2).id,
      rectangle(1).id,
    ])
    expect(hasDrawing({ props })).toBe(true)
    expect(hasDrawing({ props: { align: "left" } })).toBe(false)
  })

  it("reads the settings leniently", () => {
    expect(metaOf({ props: {} })).toEqual({ v: 1, appState: {} })
    expect(
      metaOf({ props: { xel_meta: { v: 1, appState: { gridSize: 20, theme: "dark" } } } }),
    ).toEqual({ v: 1, appState: { gridSize: 20 } })
  })

  it("counts the stored bytes of the elements only", () => {
    const props = propsOf([rectangle(0)])
    expect(drawingBytes(props)).toBe(JSON.stringify(rectangle(0)).length)
    expect(drawingBytes({ ...props, image: "img_x" })).toBe(drawingBytes(props))
  })

  it("trims the drawing to a summary for an agent, and leaves other props alone", () => {
    const props = { ...propsOf([rectangle(0), rectangle(1)]), xel_meta: {}, image: "img_x" }
    expect(trimDrawing(props)).toEqual({
      image: "img_x",
      drawing: { elements: 2, bytes: drawingBytes(props) },
    })
    const plain = { align: "left" }
    expect(trimDrawing(plain)).toBe(plain)
  })

  it("exports the title alone: no picture of the drawing is stored", () => {
    expect(diagramLine({ text: "Flow" })).toBe("Flow")
  })

  it("signs the drawing by its element versions and settings, nothing else", () => {
    const props = { ...propsOf([rectangle(0), rectangle(1)]), xel_meta: { v: 1, appState: {} } }
    const signed = drawingSignature(props)
    expect(drawingSignature({ ...props, align: "left", size: 40 })).toBe(signed)
    const moved = { ...props, [elementKey(rectangle(1).id)]: rectangle(1, { version: 4 }) }
    expect(drawingSignature(moved)).not.toBe(signed)
    const renonced = { ...props, [elementKey(rectangle(1).id)]: rectangle(1, { versionNonce: 9 }) }
    expect(drawingSignature(renonced)).not.toBe(signed)
    const gridded = { ...props, xel_meta: { v: 1, appState: { gridSize: 20 } } }
    expect(drawingSignature(gridded)).not.toBe(signed)
    expect(drawingSignature(null)).toBe(drawingSignature({}))
  })
})

describe("settledProps: the settle diff", () => {
  const held = { ...propsOf([rectangle(0), rectangle(1)]), xel_meta: { v: 1, appState: {} } }

  it("writes nothing when nothing changed", () => {
    expect(settledProps({ props: held }, [rectangle(0), rectangle(1)], {})).toBeNull()
  })

  it("ignores what is not the drawing's: a theme, a zoom, a selection", () => {
    const state = { theme: "dark", zoom: { value: 2 }, selectedElementIds: { x: true } }
    expect(settledProps({ props: held }, [rectangle(0), rectangle(1)], state)).toBeNull()
  })

  it("sets an element whose version or nonce changed, and a new one", () => {
    const moved = rectangle(0, { x: 999, version: 4, versionNonce: 7 })
    const renonced = rectangle(1, { versionNonce: 8 })
    const next = settledProps({ props: held }, [moved, renonced, rectangle(2)], {})
    expect(next?.[elementKey(moved.id)]).toEqual(moved)
    expect(next?.[elementKey(renonced.id)]).toEqual(renonced)
    expect(next?.[elementKey(rectangle(2).id)]).toEqual(rectangle(2))
  })

  it("unsets an element that is gone or deleted, and keeps every other key", () => {
    const withLayout = { ...held, align: "right", image: "img_x" }
    const deleted = rectangle(1, { isDeleted: true, version: 4 })
    const next = settledProps({ props: withLayout }, [rectangle(0), deleted], {})
    expect(next).not.toBeNull()
    expect(Object.keys(next ?? {}).sort()).toEqual(
      ["align", "image", elementKey(rectangle(0).id), "xel_meta"].sort(),
    )
    expect(settledProps({ props: withLayout }, [], {})).toEqual({
      align: "right",
      image: "img_x",
      xel_meta: { v: 1, appState: {} },
    })
  })

  it("sets the settings when the background or the grid changed", () => {
    const next = settledProps({ props: held }, [rectangle(0), rectangle(1)], { gridSize: 20 })
    expect(next?.xel_meta).toEqual({ v: 1, appState: { gridSize: 20 } })
  })
})

describe("the schema", () => {
  it("holds an element key to an element whose id is the key's", () => {
    const element = rectangle(0)
    expect(validateProps("diagram", { [elementKey(element.id)]: element })).toEqual({ ok: true })
    expect(validateProps("diagram", { "xel.other": element })).toMatchObject({ ok: false })
    expect(
      validateProps("diagram", { [elementKey(element.id)]: { id: element.id } }),
    ).toMatchObject({ ok: false })
    expect(validateProps("diagram", { xel_meta: { v: 2, appState: {} } })).toMatchObject({
      ok: false,
    })
    expect(validateProps("diagram", { align: "left", size: 60 })).toEqual({ ok: true })
  })
})

/** The key events a settle writes, through the same path every edit takes. */
function settleEvents(held: Record<string, unknown>, next: Record<string, unknown>): KeyEvent[] {
  const snapshot = buildGraphSnapshot(
    [
      {
        id: "d",
        type: "diagram",
        text: "Flow",
        props: JSON.stringify(held),
        updated_at: 1,
        seq: 1,
      },
    ],
    [],
  )
  let n = 0
  return opsToKeyEvents(snapshot, [{ op: "setProps", id: "d", props: JSON.stringify(next) }], {
    batch: "b",
    device: "dev.tab",
    at: 2,
    tz: 0,
    mintId: () => `evt_${(n += 1)}`,
    stamp: () => encodeHlc({ ms: 2 + n, counter: 0, device: "dev.tab" }),
  })
}

describe("the log cost of a settle", () => {
  // A 50-element scene, as the demo graph's diagram.
  const scene = Array.from({ length: 50 }, (_, n) => rectangle(n))
  const held = { ...propsOf(scene), xel_meta: { v: 1, appState: {} } }
  const bytes = (events: KeyEvent[]) => JSON.stringify(events).length

  it("one shape moved is one event for that element", () => {
    const moved = scene.map((element, n) =>
      n === 7 ? { ...element, x: 0, version: 4, versionNonce: 1 } : element,
    )
    const events = settleEvents(held, settledProps({ props: held }, moved, {}) ?? held)
    expect(events.map((event) => event.key)).toEqual([`props.${elementKey(scene[7].id)}`])
    expect(bytes(events)).toBeLessThan(1_500)
  })

  it("a select-all move is one event per element, and no more than the scene", () => {
    const moved = scene.map((element) => ({
      ...element,
      x: Number(element.x) + 10,
      version: 4,
      versionNonce: 1,
    }))
    const events = settleEvents(held, settledProps({ props: held }, moved, {}) ?? held)
    expect(events).toHaveLength(50)
    expect(bytes(events)).toBeLessThan(drawingBytes(held) * 2)
  })
})

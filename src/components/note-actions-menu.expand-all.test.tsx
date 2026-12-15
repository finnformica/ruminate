// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { Provider, createStore } from "jotai"
import { afterEach, describe, expect, it, vi } from "vitest"
import { hasFoldedRow, noteSubtreeKeysWithChildren } from "../blocks/default-collapsed"
import { parse } from "../blocks/parse"
import { keyOf } from "../blocks/view"
import { withFold, type Folds } from "../data/view-state"

vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => vi.fn(),
  useLocation: () => ({ pathname: "/notes/n1" }),
}))

const { NoteActionsMenu } = await import("./note-actions-menu")

/**
 * The note menu's Expand all item (docs equivalent of PR #342's block-menu
 * action, over every top-level row instead of one): shown only where the
 * note holds a fold, and opens the whole note on a click, however deep.
 */

afterEach(cleanup)

async function openMenu() {
  fireEvent.click(screen.getByRole("button", { name: "Note actions" }))
  await waitFor(() => expect(screen.getByRole("menu")).toBeTruthy())
}

describe("the note menu's Expand all item", () => {
  it("opens a two-level folded note fully on a click", async () => {
    const doc = parse(["- A", "  - B", "    - C", "      - D", ""].join("\n"))
    const idA = doc.rootBlockIds[0]
    const idB = doc.blocks[idA].children[0]
    const idC = doc.blocks[idB].children[0]
    const keyB = keyOf(idA, idB)
    const keyC = keyOf(keyB, idC)
    // Two nested folds: B is folded, and C — beneath it — is folded too.
    let folds: Folds = { open: new Set(), closed: new Set([keyB, keyC]) }
    render(
      <Provider store={createStore()}>
        <NoteActionsMenu
          noteId="n1"
          editor={{
            expandAll: {
              show: hasFoldedRow(doc, folds.closed),
              onSelect: () => {
                for (const key of noteSubtreeKeysWithChildren(doc)) {
                  folds = withFold(folds, key, true)
                }
              },
            },
          }}
        />
      </Provider>,
    )
    await openMenu()
    fireEvent.click(screen.getByRole("menuitem", { name: "Expand all" }))
    // Both folds open in the one click, however deep: nothing left closed.
    expect(folds.closed.size).toBe(0)
  })

  it("is hidden when nothing is folded", async () => {
    const doc = parse(["- A", "  - B", ""].join("\n"))
    render(
      <Provider store={createStore()}>
        <NoteActionsMenu
          noteId="n1"
          editor={{
            expandAll: { show: hasFoldedRow(doc, new Set()), onSelect: vi.fn() },
          }}
        />
      </Provider>,
    )
    await openMenu()
    expect(screen.queryByRole("menuitem", { name: "Expand all" })).toBeNull()
  })
})

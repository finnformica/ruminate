import type { Meta, StoryObj } from "@storybook/react"
import { EFT_BOARD } from "./model/eft-board"
import { EMPTY_BOARD, SEED_BOARD } from "./model/seed"
import type { Board } from "./model/types"
import { Whiteboard } from "./whiteboard"

/**
 * The sticky-notes whiteboard ported from diagram-ui's docs site, in the
 * demo's own look. The first story is the demo's seed board; the second
 * starts empty; the third has two of the seed's notes in a group, beneath
 * the frame; the fourth is Finn's EFT test flow, redesigned as a board.
 */
const meta = {
  title: "Whiteboard",
  component: Whiteboard,
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => (
      <div className="h-screen w-full">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof Whiteboard>

export default meta
type Story = StoryObj<typeof meta>

export const SeedBoard: Story = {
  name: "Whiteboard",
  args: { board: SEED_BOARD, standalone: true },
}

export const Empty: Story = {
  args: { board: EMPTY_BOARD, standalone: true },
}

const GROUPED_BOARD: Board = {
  ...SEED_BOARD,
  items: SEED_BOARD.items.map((item) =>
    item.id === "s4" || item.id === "s5" ? { ...item, parent: "notes" } : item,
  ),
  groups: [{ id: "notes" }],
}

export const WithGroup: Story = {
  args: { board: GROUPED_BOARD, standalone: true },
}

export const EftTestFlow: Story = {
  args: { board: EFT_BOARD, standalone: true },
}

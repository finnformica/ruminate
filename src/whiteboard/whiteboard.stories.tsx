import type { Meta, StoryObj } from "@storybook/react"
import { EMPTY_BOARD, SEED_BOARD } from "./model/seed"
import { Whiteboard } from "./whiteboard"

/**
 * The sticky-notes whiteboard ported from diagram-ui's docs site, in the
 * demo's own look. The first story is the demo's seed board; the second
 * starts empty.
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

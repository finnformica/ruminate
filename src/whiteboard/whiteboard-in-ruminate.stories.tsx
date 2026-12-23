import type { Meta, StoryObj } from "@storybook/react"
import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router"
import { PageLayout } from "../components/page-layout"
import { Sidebar } from "../components/sidebar"
import { EFT_BOARD } from "./model/eft-board"
import { Whiteboard } from "./whiteboard"

/**
 * The whiteboard inside Ruminate's own shell: the sidebar with the sample
 * notes (signed out) and a page with its header, as a note or a board page
 * has them, so the demo's look can be judged against the app around it.
 * The shell is the app's layout without its service-worker hook.
 */
const meta = {
  title: "Whiteboard in Ruminate",
  parameters: { layout: "fullscreen" },
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

function BoardPage() {
  return (
    <PageLayout title="EFT test flow" disableGuard>
      <div className="h-full">
        <Whiteboard board={EFT_BOARD} standalone />
      </div>
    </PageLayout>
  )
}

function Shell() {
  return (
    <div className="flex h-screen w-full overflow-hidden bg-bg text-text">
      <div className="hidden w-56 shrink-0 sm:grid">
        <Sidebar />
      </div>
      <div className="grid grow overflow-hidden">
        <Outlet />
      </div>
    </div>
  )
}

function makeRouter() {
  const rootRoute = createRootRoute({ component: Shell })
  const boardRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/whiteboard",
    component: BoardPage,
  })
  const notesRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/notes/$",
    component: BoardPage,
  })
  return createRouter({
    routeTree: rootRoute.addChildren([boardRoute, notesRoute]),
    history: createMemoryHistory({ initialEntries: ["/whiteboard"] }),
  })
}

export const EftTestFlow: Story = {
  render: () => <RouterProvider router={makeRouter()} />,
}

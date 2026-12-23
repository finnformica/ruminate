// The element the whiteboard's menus and toolbars portal into. The docs site
// used its page's <main> (`document.querySelector("main")`, `c3` in module
// 19619); Ruminate has no such element, so the Whiteboard root provides its
// own container through this context.
// TODO(port): the site portalled into <main>; here it is the whiteboard's root element.
import { createContext, use } from "react"

export const PortalContainerContext = createContext<HTMLElement | null>(null)

/** The element menus portal into and toolbars stay inside: the whiteboard's root, or null for the body. */
export function usePortalContainer(): HTMLElement | null {
  return use(PortalContainerContext)
}

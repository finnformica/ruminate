// Ported from diagram-ui's docs-site bundle (module 25461). See README.md.
import { createContext, useContext, useLayoutEffect, useRef, useState } from "react"
import { Slot } from "./slot"
import { InsideViewportContext, useEngine } from "../engine/contexts"
import { chainHandler, useMergedRefs } from "../engine/react-utils"

// next/previous arrow key names per toolbar orientation
export let TOOLBAR_ARROW_KEYS = {
    horizontal: {
      next: "ArrowRight",
      previous: "ArrowLeft"
    },
    vertical: {
      next: "ArrowDown",
      previous: "ArrowUp"
    }
  },
  ToolbarContext = createContext(null);
// Builds the toolbar controller (enabled buttons, active button, tabIndex sync) and the Home/End/arrow key handler
export function useToolbarRovingFocus(a, b, d, e = true) {
  let [f] = useState(() => {
    let c = null,
      f = () => Array.from(a.current?.querySelectorAll("[data-diagram-toolbar-button]") ?? []).filter(b => b.closest("[data-diagram-toolbar]") === a.current),
      g = {
        orientation: b,
        container: d,
        enabled: () => f().filter(a => !a.matches(":disabled")),
        active: () => c,
        sync() {
          let a = f(),
            b = a.filter(a => !a.matches(":disabled"));
          for (let d of (c && b.includes(c) || (c = b[0] ?? null), a)) d.tabIndex = e && d === c ? 0 : -1;
        },
        setActive(a) {
          c = a, g.sync();
        }
      };
    return g;
  });
  return f.orientation = b, useLayoutEffect(() => f.sync(), [f]), {
    toolbar: f,
    handleKeyDown: function (a) {
      if (a.defaultPrevented) return;
      let b = f.enabled(),
        c = b.indexOf(a.target);
      if (c < 0) return;
      let d = function (a, b, c, d) {
        if (0 === d) return null;
        let {
          next: e,
          previous: f
        } = TOOLBAR_ARROW_KEYS[b];
        return "Home" === a ? 0 : "End" === a ? d - 1 : a === e ? c < 0 ? 0 : (c + 1) % d : a === f ? c < 0 ? d - 1 : (c - 1 + d) % d : null;
      }(a.key, f.orientation, c, b.length);
      null !== d && (a.preventDefault(), b[d]?.focus());
    }
  };
}
// The Diagram.Toolbar component: role=toolbar with roving focus, must be outside Diagram.Viewport
export let Toolbar = function ({
  orientation: a = "horizontal",
  asChild: d = false,
  onKeyDown: e,
  children: f,
  ref: g,
  ...h
}) {
  if (useEngine("Diagram.Toolbar"), useContext(InsideViewportContext)) throw Error("[diagram-ui] Diagram.Toolbar must be rendered outside Diagram.Viewport, inside Diagram.Root.");
  let i = useRef(null),
    j = useMergedRefs(g, i),
    {
      toolbar: k,
      handleKeyDown: l
    } = useToolbarRovingFocus(i, a, "Diagram.Toolbar"),
    Component = d ? Slot : "div";
  return <ToolbarContext.Provider value={k}><Component ref={j} role="toolbar" aria-orientation={a} data-orientation={a} data-diagram-toolbar="" {...h} onKeyDown={chainHandler(e, l)}>{f}</Component></ToolbarContext.Provider>;
};
// Reads ToolbarContext and throws unless it belongs to the named container (Toolbar or SelectionToolbar.Root)
function useToolbarContextOf(a, b) {
  let d = useContext(ToolbarContext);
  if (!d || d.container !== b) throw Error(`[diagram-ui] ${a} must be rendered inside ${b}.`);
  return d;
}
// Shared body of ToolbarButton and SelectionToolbar.Button: a type=button with data-diagram-toolbar-button, data-disabled, becomes the active roving item on focus
export function renderToolbarButton(a, d, {
  asChild: e = false,
  disabled: f,
  onFocus: g,
  ...h
}, i) {
  let j = useToolbarContextOf(a, d);
  useEngine(a), useLayoutEffect(() => (j.sync(), () => queueMicrotask(() => j.sync())), [j, f]);
  let k = true === h["aria-disabled"] || "true" === h["aria-disabled"],
    Component = e ? Slot : "button";
  return <Component ref={i} {...e ? {} : {
    type: "button"
  }} data-diagram-toolbar-button="" data-disabled={f || k ? "" : undefined} disabled={f} {...h} onFocus={function (a) {
    g?.(a), j.setActive(a.currentTarget);
  }} />;
}
// Shared body of ToolbarSeparator and SelectionToolbar.Separator: role=separator with the orientation perpendicular to the toolbar's
export function renderToolbarSeparator(a, c, {
  asChild: d = false,
  ...e
}, f) {
  let g = "horizontal" === useToolbarContextOf(a, c).orientation ? "vertical" : "horizontal",
    Component = d ? Slot : "div";
  return <Component ref={f} role="separator" aria-orientation={g} data-orientation={g} data-diagram-toolbar-separator="" {...e} />;
}
Toolbar.displayName = "Diagram.Toolbar";
// The Diagram.ToolbarButton component
export let ToolbarButton = function ({
  ref: a,
  ...b
}) {
  return renderToolbarButton("Diagram.ToolbarButton", "Diagram.Toolbar", b, a);
};
ToolbarButton.displayName = "Diagram.ToolbarButton";
// The Diagram.ToolbarSeparator component
export let ToolbarSeparator = function ({
  ref: a,
  ...b
}) {
  return renderToolbarSeparator("Diagram.ToolbarSeparator", "Diagram.Toolbar", b, a);
};
ToolbarSeparator.displayName = "Diagram.ToolbarSeparator";

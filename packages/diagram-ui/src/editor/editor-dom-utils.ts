// Ported from diagram-ui's docs-site bundle (module 1668). See README.md.
import { screenToDiagramPoint } from "../motion/geometry"

// requestAnimationFrame with a 16 ms setTimeout fallback
export let nextFrame = a => {
  "function" == typeof requestAnimationFrame ? requestAnimationFrame(a) : setTimeout(a, 16);
};
// when(check, result): announces once the store shows the change (or after 1 s / Promise settle, 10 s cap); dispose() cancels all
export function settledAnnouncer(a, b) {
  let c = new Set();
  return {
    when(d, e) {
      let f,
        g = false,
        h = setTimeout(() => k(), 1e4),
        i = () => {
          if (g) return;
          let a = d();
          null !== a && (b(a), k());
        },
        j = a.subscribe(i),
        k = () => {
          clearTimeout(f), clearTimeout(h), j(), c.delete(k);
        },
        l = () => {
          c.has(k) && (f = setTimeout(k, 1e3));
        },
        m = a => {
          clearTimeout(f), "function" != typeof a?.then ? l() : (g = true, a.then(() => {
            g = false, c.has(k) && (i(), l());
          }, () => k()));
        };
      return c.add(k), m(e), m;
    },
    dispose() {
      for (let a of [...c]) a();
    }
  };
}
// WeakMap of element to its current data-pending token
let pendingMarks = new WeakMap();
// Sets data-pending on an item's element (by id from the items map); returns the clear function
export function markItemPending(a, b) {
  return markElementPending(a.get(b));
}
// Sets data-pending on an element; returns a clear that only removes its own mark
export function markElementPending(a) {
  let b = {};
  return a?.setAttribute("data-pending", ""), a && pendingMarks.set(a, b), () => {
    a && pendingMarks.get(a) === b && (pendingMarks.delete(a), a.removeAttribute("data-pending"));
  };
}
// Captures dragstart and selectstart on window while a predicate holds; returns the remover
export function suppressNativeDrag(a) {
  let b = b => {
    ("dragstart" === b.type || a()) && b.preventDefault();
  };
  return window.addEventListener("dragstart", b, true), window.addEventListener("selectstart", b, true), () => {
    window.removeEventListener("dragstart", b, true), window.removeEventListener("selectstart", b, true);
  };
}
// Capturing window keydown listener for Escape; returns the remover
export function onEscapeCapture(a) {
  let b = b => {
    "Escape" === b.key && (b.preventDefault(), b.stopPropagation(), a(b));
  };
  return window.addEventListener("keydown", b, true), () => window.removeEventListener("keydown", b, true);
}
// From a pointer event: function giving { pointer, delta } in diagram units for later events, with `.at` the start point
export function diagramPointerTracker(a, b) {
  let c = a.viewportElement.current?.getBoundingClientRect(),
    {
      x: d,
      y: e
    } = c ? {
      x: c.left,
      y: c.top
    } : {
      x: 0,
      y: 0
    },
    f = screenToDiagramPoint(a.viewport.get(), {
      x: b.clientX - d,
      y: b.clientY - e
    });
  return Object.assign(b => {
    let c;
    return {
      pointer: c = screenToDiagramPoint(a.viewport.get(), {
        x: b.clientX - d,
        y: b.clientY - e
      }),
      delta: {
        x: c.x - f.x,
        y: c.y - f.y
      }
    };
  }, {
    at: f
  });
}

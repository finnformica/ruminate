// Ported from diagram-ui's docs-site bundle (module 48670). See README.md.
// A tiny get/set/subscribe store for one value; used for the background, overlay, edge-handles and content element slots
export function createSlotStore() {
  let a = null,
    b = new Set();
  return {
    get: () => a,
    set(c) {
      if (c !== a) for (let d of (a = c, b)) d();
    },
    subscribe: a => (b.add(a), () => {
      b.delete(a);
    })
  };
}

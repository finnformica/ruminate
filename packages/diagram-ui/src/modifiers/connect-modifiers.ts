const factory = (a) => {
  var b = a.i(64e3),
    c = a.i(40663),
    d = a.i(25715);
  let e = (a) => Math.min(1, Math.max(0, a));
  function f(a, b) {
    let c = a.query.bounds(b);
    return c && c.width > 0 && c.height > 0 ? c : void 0;
  }
  function g(a, b, c) {
    if (a.anchor) return a.anchor;
    let d = b.pointer;
    if (d) return { x: e((d.x - c.x) / c.width), y: e((d.y - c.y) / c.height) };
  }
  a.s([
    "F",
    0,
    function (a, c) {
      var e;
      let h = a.map(b.v),
        i =
          void 0 === (e = c?.threshold) || 1 / 0 === e
            ? 1 / 0
            : (0, d.W)(e, "nonNegative")
              ? e
              : 1 / 0;
      return (a, b) => {
        let c;
        if ("node" !== a.kind || 0 === h.length) return a;
        let d = f(b, a.target),
          e = d && g(a, b, d);
        if (!d || !e) return a;
        let j = 1 / 0;
        for (let a of h) {
          let b = a.x + (a.offsetX ?? 0) / d.width,
            f = a.y + (a.offsetY ?? 0) / d.height,
            g = Math.hypot((b - e.x) * d.width, (f - e.y) * d.height);
          g < j && ((j = g), (c = { x: b, y: f }));
        }
        if (!c) return a;
        let k = b.pointer;
        return k &&
          1 / 0 !== i &&
          (a.anchor ? j : Math.hypot(d.x + c.x * d.width - k.x, d.y + c.y * d.height - k.y)) >
            i / b.zoom
          ? a
          : { ...a, anchor: c };
      };
    },
    "l",
    0,
    function () {
      return (a, b) => {
        let d, h, i;
        if ("node" !== a.kind) return a;
        let j = f(b, a.target),
          k = j && g(a, b, j);
        if (!j || !k) return a;
        let l =
            ((h = (d = [
              k.y * j.height,
              (1 - k.x) * j.width,
              (1 - k.y) * j.height,
              k.x * j.width,
            ]).indexOf(Math.min(...d))),
            (i = { x: e(k.x), y: e(k.y) }),
            0 === h ? (i.y = 0) : 1 === h ? (i.x = 1) : 2 === h ? (i.y = 1) : (i.x = 0),
            i),
          m = b.query.shape(a.target);
        if ("rect" === m.kind) return { ...a, anchor: l };
        let n = (0, c.j)(m),
          o = { x: j.x + j.width / 2, y: j.y + j.height / 2 },
          p = (a) => ({ x: j.x + a.x * j.width, y: j.y + a.y * j.height }),
          q = p(k),
          r = n.intersect(j, o, q);
        if (r && 0.5 >= Math.hypot(r.x - q.x, r.y - q.y)) return a.anchor ? a : { ...a, anchor: k };
        let s = "roundedRect" !== m.kind && r ? r : n.intersect(j, o, p(l));
        return s
          ? { ...a, anchor: { x: (s.x - j.x) / j.width, y: (s.y - j.y) / j.height } }
          : { ...a, anchor: l };
      };
    },
  ]);
};

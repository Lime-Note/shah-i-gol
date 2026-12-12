/* Шах и Гол — рисунки игрока поверх поля: стрелки, линии, круги.
   Только для себя: на ход не влияют и сопернику не отправляются. Координаты — метры поля. */
(function (G) {
  'use strict';
  const FC = G.FC;
  const K = FC.Marks = {
    tools: { arrow: ['➔', 'Стрелка'], pen: ['✎', 'Карандаш'], ring: ['◯', 'Круг'], erase: ['⌫', 'Ластик'] },
    colors: { yellow: ['#ffe14d', 'Жёлтый'], pink: ['#ff6fd8', 'Розовый'], cyan: ['#63e6ff', 'Голубой'], white: ['#ffffff', 'Белый'] },
    list: [], cur: null
  };
  let past = [];
  const len = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const save = () => { past.push(K.list.slice()); if (past.length > 60) past.shift(); };

  K.reset = function () { K.list = []; K.cur = null; past = []; };
  K.canUndo = () => past.length > 0;
  K.undo = function () { K.cur = null; if (past.length) K.list = past.pop(); };
  K.clear = function () { K.cur = null; if (K.list.length) { save(); K.list = []; } };

  // ring0 — радиус круга, если просто нажать, не растягивая
  K.begin = function (tool, color, x, y, ring0) {
    K.cur = tool === 'erase' ? { tool, saved: false } : { tool, color, pts: [[x, y]], r: ring0 || 1, moved: false };
    if (tool === 'erase') K.move(x, y, ring0);
  };
  K.move = function (x, y, reach) {
    const c = K.cur; if (!c) return;
    if (c.tool === 'erase') {
      const left = K.list.filter((m) => K.dist(m, x, y) > (reach || 1));
      if (left.length !== K.list.length) { if (!c.saved) { save(); c.saved = true; } K.list = left; }
      return;
    }
    const a = c.pts[0], p = [x, y];
    if (c.tool === 'pen') { if (len(c.pts[c.pts.length - 1], p) > 0.12 && c.pts.length < 3000) { c.pts.push(p); c.moved = true; } return; }
    c.moved = true;
    if (c.tool === 'ring') c.r = Math.max(0.3, len(a, p)); else c.pts[1] = p;
  };
  // Возвращает true, если рисунок получился: короткая стрелка или точка карандашом — это случайный клик.
  K.end = function (minLen) {
    const c = K.cur; K.cur = null;
    if (!c || c.tool === 'erase') return false;
    const n = c.pts.length;
    const ok = c.tool === 'ring' || (c.tool === 'arrow' ? n > 1 && len(c.pts[0], c.pts[1]) >= (minLen || 0.5) : n > 1);
    if (!ok) return false;
    save(); K.list = K.list.concat([c]);
    return true;
  };

  K.dist = function (m, x, y) {
    if (m.tool === 'ring') return Math.abs(len(m.pts[0], [x, y]) - m.r);
    let best = Infinity;
    for (let i = 1; i < m.pts.length; i++) {
      const [x0, y0] = m.pts[i - 1], [x1, y1] = m.pts[i], dx = x1 - x0, dy = y1 - y0, l2 = dx * dx + dy * dy;
      const u = l2 ? Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / l2)) : 0;
      best = Math.min(best, Math.hypot(x - x0 - dx * u, y - y0 - dy * u));
    }
    return best;
  };

  function path(g, R, m) {
    const P = m.pts.map((p) => [R.X(p[0]), R.Y(p[1])]);
    g.beginPath();
    if (m.tool === 'ring') { g.arc(P[0][0], P[0][1], m.r * R.s, 0, Math.PI * 2); return; }
    g.moveTo(P[0][0], P[0][1]);
    for (let i = 1; i < P.length; i++) g.lineTo(P[i][0], P[i][1]);
    if (m.tool === 'arrow' && P.length > 1) {
      const [a, b] = P, t = Math.atan2(b[1] - a[1], b[0] - a[0]), h = Math.min(16, Math.hypot(b[0] - a[0], b[1] - a[1]) * 0.5);
      for (const s of [-0.5, 0.5]) { g.moveTo(b[0], b[1]); g.lineTo(b[0] - h * Math.cos(t + s), b[1] - h * Math.sin(t + s)); }
    }
  }
  K.draw = function (R) {
    const all = K.cur && K.cur.pts ? K.list.concat([K.cur]) : K.list; if (!all.length) return;
    const g = R.ctx;
    g.save(); g.lineCap = 'round'; g.lineJoin = 'round';
    for (const m of all) {
      path(g, R, m);
      g.strokeStyle = 'rgba(10,20,14,.6)'; g.lineWidth = 6.5; g.stroke(); // тёмная кайма: видно и на газоне, и на фишках
      g.strokeStyle = (K.colors[m.color] || K.colors.yellow)[0]; g.lineWidth = 3.5; g.stroke();
    }
    g.restore();
  };
})(typeof window !== 'undefined' ? window : globalThis);

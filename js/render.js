/* MatchLab — отрисовка поля в стиле тактической доски. */
(function (G) {
  'use strict';
  const FC = G.FC, M = FC.M;

  const C = FC.COLORS = {
    grassA: '#5c9c43', grassB: '#66a74c', grassOut: '#55913d', line: 'rgba(255,255,255,0.96)',
    run: '#1d3fd9', pass: '#8e1c1c', shot: '#e5531a', ghost: '#0e9f99', user: '#ffd21a', offside: '#ffe95c',
    white: '#ffffff', dark: '#2b2b2b', reach: 'rgba(255,255,255,0.10)'
  };

  class Renderer {
    constructor(canvas) {
      this.cv = canvas; this.ctx = canvas.getContext('2d'); this.m = null;
      this.dpr = 1; this.cw = 0; this.ch = 0; this.s = 1;
    }
    setMode(m) { this.m = m; this.resize(); }
    resize() {
      const host = this.cv.parentElement;
      const r = host.getBoundingClientRect();
      this.dpr = window.devicePixelRatio || 1;
      this.cw = Math.max(host.classList.contains('zoomed')?720:200, r.width); this.ch = Math.max(host.classList.contains('zoomed') && this.m ? this.cw * this.m.W / this.m.L + 40 : 150, r.height);
      this.cv.width = Math.round(this.cw * this.dpr); this.cv.height = Math.round(this.ch * this.dpr);
      this.cv.style.width = this.cw + 'px'; this.cv.style.height = this.ch + 'px';
      const m = this.m; if (!m) return;
      this.mx = Math.max(2.5, m.L * 0.035); this.my = Math.max(2, m.W * 0.05);
      this.s = Math.min(this.cw / (m.L + 2 * this.mx), this.ch / (m.W + 2 * this.my));
      this.ox = (this.cw - (m.L + 2 * this.mx) * this.s) / 2;
      this.oy = (this.ch - (m.W + 2 * this.my) * this.s) / 2;
      this.pr = M.clamp(this.s * (m.id === '11v11' ? 1.3 : 0.62), 10, 19);
    }
    // Показать только прямоугольник поля [x0..x1]×[y0..y1] (мини-схема «как лучше»).
    setView(x0, y0, x1, y1) {
      this.resize();
      const w = Math.max(1, x1 - x0), h = Math.max(1, y1 - y0);
      this.s = Math.min(this.cw / w, this.ch / h);
      this.mx = 0; this.my = 0;
      this.ox = this.cw / 2 - (x0 + x1) / 2 * this.s;
      this.oy = this.ch / 2 - (y0 + y1) / 2 * this.s;
      this.pr = M.clamp(this.s * 0.55, 7, 12);
    }
    // Подписи-подсказки поверх фишек: каждую сдвигаем в ближайшее свободное место
    // (не на игрока и не на другую подпись) и кладём на светлую подложку.
    flushLabels(list, obstacles) {
      const g = this.ctx, placed = [];
      const blocked = (x, y, w, h) => {
        for (const o of obstacles) {
          const dx = Math.max(Math.abs(o.x - x) - w / 2, 0), dy = Math.max(Math.abs(o.y - y) - h / 2, 0);
          if (dx * dx + dy * dy < o.r * o.r) return true;
        }
        for (const p of placed) if (Math.abs(p.x - x) < (p.w + w) / 2 + 2 && Math.abs(p.y - y) < (p.h + h) / 2 + 1) return true;
        return false;
      };
      for (const L of list) {
        const size = L.opt.size || 11;
        g.save();
        g.font = (L.opt.bold ? '700 ' : '600 ') + size + 'px "Segoe UI", Roboto, Arial, sans-serif';
        const w = g.measureText(L.text).width + 10, h = size + 7;
        g.restore();
        const offs = [[0, 0], [0, -16], [0, 16], [0, -30], [0, 30], [w * 0.6, 0], [-w * 0.6, 0], [w * 0.6, -18], [-w * 0.6, -18], [w * 0.6, 18], [-w * 0.6, 18], [0, -46], [0, 46], [w, 0], [-w, 0]];
        let bx = M.clamp(L.X, w / 2 + 2, this.cw - w / 2 - 2), by = M.clamp(L.Y, h / 2 + 2, this.ch - h / 2 - 2);
        for (const [dx, dy] of offs) {
          const x = M.clamp(L.X + dx, w / 2 + 2, this.cw - w / 2 - 2), y = M.clamp(L.Y + dy, h / 2 + 2, this.ch - h / 2 - 2);
          if (!blocked(x, y, w, h)) { bx = x; by = y; break; }
        }
        placed.push({ x: bx, y: by, w, h });
        g.save();
        g.fillStyle = 'rgba(255,255,255,0.86)';
        g.beginPath();
        if (g.roundRect) g.roundRect(bx - w / 2, by - h / 2, w, h, h / 2); else g.rect(bx - w / 2, by - h / 2, w, h);
        g.fill();
        g.restore();
        this.label(L.text, bx, by, L.opt);
      }
    }
    X(x) { return this.ox + (x + this.mx) * this.s; }
    Y(y) { return this.oy + (y + this.my) * this.s; }
    wx(X) { return (X - this.ox) / this.s - this.mx; }
    wy(Y) { return (Y - this.oy) / this.s - this.my; }

    begin() {
      const g = this.ctx;
      g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      g.clearRect(0, 0, this.cw, this.ch);
    }

    // ---------------------------------------------------------- pitch
    // Фон поля (газон, разметка, ворота с сеткой) не меняется — рисуем его один раз в буфер,
    // а дальше каждый кадр просто копируем картинку. Буфер пересоздаётся при смене размера/режима.
    drawPitch() {
      const key = [this.cv.width, this.cv.height, this.dpr, this.s, this.ox, this.oy, this.mx, this.my, this.m && this.m.id, !!this.walls].join('|');
      if (!this._bg || this._bgKey !== key) {
        const c = this._bg || document.createElement('canvas');
        c.width = this.cv.width; c.height = this.cv.height;
        const g0 = this.ctx;
        this.ctx = c.getContext('2d');
        this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
        this.ctx.clearRect(0, 0, this.cw, this.ch);
        try { this.drawPitchRaw(); } finally { this.ctx = g0; }
        this._bg = c; this._bgKey = key;
      }
      const g = this.ctx;
      g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(this._bg, 0, 0); g.restore();
    }
    drawPitchRaw() {
      const g = this.ctx, m = this.m, s = this.s;
      g.fillStyle = C.grassOut; g.fillRect(0, 0, this.cw, this.ch);
      const n = m.stripes, sw = m.L / n;
      const x0 = -this.mx, x1 = m.L + this.mx;
      let k = Math.floor(x0 / sw) - 1;
      for (let x = k * sw; x < x1; x += sw, k++) {
        g.fillStyle = (k & 1) ? C.grassA : C.grassB;
        const a = Math.max(x, x0), b = Math.min(x + sw, x1);
        g.fillRect(this.X(a), this.Y(-this.my), (b - a) * s + 0.5, (m.W + 2 * this.my) * s);
      }
      if (this.walls) {
        // дворовый режим: борта вокруг поля
        const b = Math.max(0.5, m.L * 0.012);
        g.save();
        g.strokeStyle = '#3b4148'; g.lineWidth = Math.max(5, s * 0.45);
        g.strokeRect(this.X(-b), this.Y(-b), (m.L + 2 * b) * s, (m.W + 2 * b) * s);
        g.strokeStyle = 'rgba(255,255,255,0.25)'; g.lineWidth = 1;
        g.strokeRect(this.X(-b) - g.lineWidth, this.Y(-b) - 3, (m.L + 2 * b) * s + 2, (m.W + 2 * b) * s + 6);
        g.restore();
      }
      g.strokeStyle = C.line; g.lineWidth = Math.max(2, s * 0.13); g.lineJoin = 'round';
      const R = (x, y, w, h) => g.strokeRect(this.X(x), this.Y(y), w * s, h * s);
      const L = m.L, W = m.W, cy = W / 2;
      R(0, 0, L, W);
      g.beginPath(); g.moveTo(this.X(L / 2), this.Y(0)); g.lineTo(this.X(L / 2), this.Y(W)); g.stroke();
      g.beginPath(); g.arc(this.X(L / 2), this.Y(cy), m.centerR * s, 0, Math.PI * 2); g.stroke();
      this.dot(L / 2, cy, Math.max(2.5, s * 0.25));
      if (m.boxD) {
        // штрафная во всех режимах — прямоугольник, точка пенальти и дуга («D»), как на схеме
        const arcR = m.centerR || m.boxD * 0.55;
        for (const side of [0, 1]) {
          const gx = side ? L : 0, dir = side ? -1 : 1;
          R(side ? L - m.boxD : 0, cy - m.boxW / 2, m.boxD, m.boxW);
          if (m.sixD > 0 && m.sixW > 0) R(side ? L - m.sixD : 0, cy - m.sixW / 2, m.sixD, m.sixW);
          const pen = m.penD > 0 && m.penD < m.boxD ? m.penD : m.boxD * 0.68;
          this.dot(gx + dir * pen, cy, Math.max(2, s * 0.22));
          // дуга штрафной: часть окружности вокруг точки пенальти за линией штрафной
          const k = (m.boxD - pen) / arcR;
          if (k < 1) {
            const a = Math.acos(Math.max(-1, k));
            g.beginPath();
            if (side) g.arc(this.X(gx + dir * pen), this.Y(cy), arcR * s, Math.PI - a, Math.PI + a);
            else g.arc(this.X(gx + dir * pen), this.Y(cy), arcR * s, -a, a);
            g.stroke();
          }
        }
        // угловые дуги
        const cr = Math.max(0.5, Math.min(1, m.L / 105 * 1.6));
        for (const [x, y, a0] of [[0, 0, 0], [L, 0, Math.PI / 2], [L, W, Math.PI], [0, W, -Math.PI / 2]]) {
          g.beginPath(); g.arc(this.X(x), this.Y(y), s * cr, a0, a0 + Math.PI / 2); g.stroke();
        }
      }
      // ворота
      const gd = Math.max(1.0, m.goalW * 0.22);
      for (const side of [0, 1]) {
        const x = side ? L : -gd;
        g.save();
        g.fillStyle = 'rgba(255,255,255,0.18)';
        g.fillRect(this.X(x), this.Y(cy - m.goalW / 2), gd * s, m.goalW * s);
        g.strokeStyle = 'rgba(255,255,255,0.45)'; g.lineWidth = 1;
        g.beginPath();
        const step = Math.max(4, s * 0.5);
        for (let yy = this.Y(cy - m.goalW / 2); yy <= this.Y(cy + m.goalW / 2); yy += step) { g.moveTo(this.X(x), yy); g.lineTo(this.X(x + gd), yy); }
        for (let xx = this.X(x); xx <= this.X(x + gd); xx += step) { g.moveTo(xx, this.Y(cy - m.goalW / 2)); g.lineTo(xx, this.Y(cy + m.goalW / 2)); }
        g.stroke();
        g.strokeStyle = C.line; g.lineWidth = Math.max(2.5, s * 0.16);
        g.strokeRect(this.X(x), this.Y(cy - m.goalW / 2), gd * s, m.goalW * s);
        g.restore();
      }
    }
    dot(x, y, r) { const g = this.ctx; g.fillStyle = C.line; g.beginPath(); g.arc(this.X(x), this.Y(y), r, 0, Math.PI * 2); g.fill(); }

    // ---------------------------------------------------------- arrows
    arrowHead(x0, y0, x1, y1, color, size) {
      const g = this.ctx, a = Math.atan2(y1 - y0, x1 - x0);
      g.fillStyle = color; g.beginPath();
      g.moveTo(x1, y1);
      g.lineTo(x1 - size * Math.cos(a - 0.42), y1 - size * Math.sin(a - 0.42));
      g.lineTo(x1 - size * Math.cos(a + 0.42), y1 - size * Math.sin(a + 0.42));
      g.closePath(); g.fill();
    }
    arrow(x0, y0, x1, y1, color, opt) {
      opt = opt || {};
      const g = this.ctx;
      const X0 = this.X(x0), Y0 = this.Y(y0), X1 = this.X(x1), Y1 = this.Y(y1);
      const len = Math.hypot(X1 - X0, Y1 - Y0);
      if (len < 3) return;
      const w = opt.width || 3, hs = opt.head || 11 + w;
      const trim = opt.trimStart || 0;
      const ux = (X1 - X0) / len, uy = (Y1 - Y0) / len;
      const sx = X0 + ux * trim, sy = Y0 + uy * trim;
      const ex = X1 - ux * hs * 0.6, ey = Y1 - uy * hs * 0.6;
      g.save();
      g.globalAlpha = opt.alpha != null ? opt.alpha : 1;
      g.strokeStyle = color; g.lineWidth = w; g.lineCap = 'round';
      if (opt.dash) g.setLineDash(opt.dash);
      g.beginPath();
      if (opt.wavy) {
        const steps = Math.max(6, Math.floor(len / 6));
        const amp = Math.min(5, w + 2);
        const nx = -uy, ny = ux;
        g.moveTo(sx, sy);
        for (let i = 1; i <= steps; i++) {
          const t = i / steps;
          const px = sx + (ex - sx) * t, py = sy + (ey - sy) * t;
          const o = i === steps ? 0 : Math.sin(t * steps * Math.PI / 1.5) * amp;
          g.lineTo(px + nx * o, py + ny * o);
        }
      } else if (opt.curve) {
        const nx = -uy, ny = ux, k = len * 0.18 * (opt.curve > 0 ? 1 : -1);
        g.moveTo(sx, sy);
        g.quadraticCurveTo((sx + ex) / 2 + nx * k, (sy + ey) / 2 + ny * k, ex, ey);
      } else { g.moveTo(sx, sy); g.lineTo(ex, ey); }
      g.stroke();
      g.setLineDash([]);
      if (opt.curve) {
        const nx = -uy, ny = ux, k = len * 0.18 * (opt.curve > 0 ? 1 : -1);
        this.arrowHead((sx + X1) / 2 + nx * k, (sy + Y1) / 2 + ny * k, X1, Y1, color, hs);
      } else this.arrowHead(sx, sy, X1, Y1, color, hs);
      g.restore();
    }
    // Ломаная стрелка: pts — точки в метрах [[x,y], ...] (старт, изгибы, цель).
    // Волна/пунктир как у обычной стрелки, наконечник — на последнем отрезке.
    polyArrow(pts, color, opt) {
      if (!pts || pts.length < 2) return;
      if (pts.length === 2) { this.arrow(pts[0][0], pts[0][1], pts[1][0], pts[1][1], color, opt); return; }
      opt = opt || {};
      const g = this.ctx, P = pts.map((p) => [this.X(p[0]), this.Y(p[1])]);
      const w = opt.width || 3, hs = opt.head || 11 + w;
      // обрезка начала (у фишки игрока) и конца (под наконечник)
      const n = P.length;
      const d0 = Math.hypot(P[1][0] - P[0][0], P[1][1] - P[0][1]) || 1;
      const t0 = Math.min(opt.trimStart || 0, d0 * 0.9);
      P[0] = [P[0][0] + (P[1][0] - P[0][0]) / d0 * t0, P[0][1] + (P[1][1] - P[0][1]) / d0 * t0];
      const dl = Math.hypot(P[n - 1][0] - P[n - 2][0], P[n - 1][1] - P[n - 2][1]) || 1;
      const tip = P[n - 1].slice();
      const cut = Math.min(hs * 0.6, dl * 0.9);
      P[n - 1] = [tip[0] - (tip[0] - P[n - 2][0]) / dl * cut, tip[1] - (tip[1] - P[n - 2][1]) / dl * cut];
      g.save();
      g.globalAlpha = opt.alpha != null ? opt.alpha : 1;
      g.strokeStyle = color; g.lineWidth = w; g.lineCap = 'round'; g.lineJoin = 'round';
      if (opt.dash) g.setLineDash(opt.dash);
      g.beginPath(); g.moveTo(P[0][0], P[0][1]);
      for (let k = 1; k < n; k++) {
        const a = P[k - 1], b = P[k], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (opt.wavy && len > 6) {
          const steps = Math.max(4, Math.floor(len / 6)), amp = Math.min(5, w + 2);
          const ux = (b[0] - a[0]) / len, uy = (b[1] - a[1]) / len;
          for (let i = 1; i <= steps; i++) {
            const t = i / steps, o = i === steps ? 0 : Math.sin(t * steps * Math.PI / 1.5) * amp;
            g.lineTo(a[0] + (b[0] - a[0]) * t - uy * o, a[1] + (b[1] - a[1]) * t + ux * o);
          }
        } else g.lineTo(b[0], b[1]);
      }
      g.stroke();
      g.setLineDash([]);
      this.arrowHead(P[n - 2][0], P[n - 2][1], tip[0], tip[1], color, hs);
      g.restore();
    }
    // Ручки изгиба стрелки: середины отрезков (полые) и точки изгиба (залитые), в метрах.
    pathHandles(mids, bends, color) {
      const g = this.ctx;
      g.save();
      for (const p of mids) {
        g.beginPath(); g.arc(this.X(p[0]), this.Y(p[1]), 5, 0, Math.PI * 2);
        g.fillStyle = 'rgba(255,255,255,0.92)'; g.fill();
        g.lineWidth = 2; g.strokeStyle = color; g.stroke();
      }
      for (const p of bends) {
        g.beginPath(); g.arc(this.X(p[0]), this.Y(p[1]), 6.5, 0, Math.PI * 2);
        g.fillStyle = color; g.fill();
        g.lineWidth = 2; g.strokeStyle = '#fff'; g.stroke();
      }
      g.restore();
    }
    // Колыхание сетки ворот после гола: x — линия ворот (0 или L), y — куда влетел мяч, k — 0..1.
    netRipple(x, y, k) {
      if (!(k > 0)) return;
      const g = this.ctx, m = this.m, s = this.s, cy = m.W / 2;
      const gd = Math.max(1.0, m.goalW * 0.22), dir = x > m.L / 2 ? 1 : -1;
      const y0 = cy - m.goalW / 2, y1 = cy + m.goalW / 2;
      const step = Math.max(4, s * 0.5) / s;
      g.save();
      g.strokeStyle = 'rgba(255,255,255,' + (0.35 + 0.5 * k).toFixed(2) + ')'; g.lineWidth = 1.4;
      g.beginPath();
      // вертикали сетки выгибаются наружу около точки попадания
      const bulge = (yy) => dir * gd * 0.55 * k * Math.exp(-Math.pow((yy - y) / Math.max(0.6, m.goalW * 0.25), 2));
      for (let xx = 0.25; xx <= gd + 1e-6; xx += step) {
        g.moveTo(this.X(x + dir * xx), this.Y(y0));
        for (let yy = y0; yy <= y1 + 1e-6; yy += step * 0.5) g.lineTo(this.X(x + dir * xx + bulge(yy) * (xx / gd)), this.Y(yy));
      }
      g.stroke();
      g.restore();
    }
    // Звёздочки над головой оглушённого игрока (X, Y — пиксели центра фишки).
    stars(X, Y, r, t) {
      const g = this.ctx;
      g.save();
      g.fillStyle = '#ffd21a'; g.strokeStyle = '#7a5a00'; g.lineWidth = 1;
      for (let k = 0; k < 3; k++) {
        const a = (t || 0) * Math.PI * 2 + k * Math.PI * 2 / 3;
        const sx = X + Math.cos(a) * r * 0.9, sy = Y - r - 4 + Math.sin(a) * r * 0.3;
        const R = Math.max(2.5, r * 0.26);
        g.beginPath();
        for (let i = 0; i < 10; i++) {
          const rr = i % 2 ? R * 0.45 : R, b = -Math.PI / 2 + i * Math.PI / 5;
          i ? g.lineTo(sx + Math.cos(b) * rr, sy + Math.sin(b) * rr) : g.moveTo(sx + Math.cos(b) * rr, sy + Math.sin(b) * rr);
        }
        g.closePath(); g.fill(); g.stroke();
      }
      g.restore();
    }
    circleW(x, y, r, stroke, fill, dash) {
      const g = this.ctx;
      g.save();
      g.beginPath(); g.arc(this.X(x), this.Y(y), r * this.s, 0, Math.PI * 2);
      if (fill) { g.fillStyle = fill; g.fill(); }
      if (stroke) { g.strokeStyle = stroke; g.lineWidth = 1.5; if (dash) g.setLineDash(dash); g.stroke(); }
      g.restore();
    }
    vline(x, color, dash) {
      const g = this.ctx;
      g.save(); g.strokeStyle = color; g.lineWidth = 2; g.setLineDash(dash || [8, 6]);
      g.beginPath(); g.moveTo(this.X(x), this.Y(0)); g.lineTo(this.X(x), this.Y(this.m.W)); g.stroke();
      g.restore();
    }

    // ---------------------------------------------------------- players & ball
    label(text, X, Y, opt) {
      // режим отложенных подписей: их нарисуют поверх игроков (flushLabels)
      if (this.defer) { this.defer.push({ text, X, Y, opt: opt || {} }); return; }
      const g = this.ctx; opt = opt || {};
      g.save();
      g.font = (opt.bold ? '700 ' : '600 ') + (opt.size || 11) + 'px "Segoe UI", Roboto, Arial, sans-serif';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.lineWidth = 3; g.strokeStyle = opt.halo || 'rgba(255,255,255,0.85)';
      g.strokeText(text, X, Y);
      g.fillStyle = opt.color || '#111';
      g.fillText(text, X, Y);
      g.restore();
    }
    // opt.fx — эффект действия: { ox, oy (сдвиг в пикселях), scale, rot (поворот номера),
    // sx, sy, ang (растяжение фишки вдоль ang: подкат, прыжок), dust, gloves, q (0..1 — «?»), stars (фаза) }.
    // opt.stun — оглушён на ход (звёздочки вместо красного крестика); opt.stars === false — звёздочки пока не рисовать.
    player(p, x, y, opt) {
      const g = this.ctx;
      opt = opt || {};
      const f = opt.fx || null;
      const r = this.pr * (f && f.scale ? f.scale : 1);
      const X = this.X(x) + (f && f.ox || 0), Y = this.Y(y) + (f && f.oy || 0);
      g.save();
      if (opt.alpha != null) g.globalAlpha = opt.alpha;
      if (f && f.dust) {
        // пыль от подката: точки позади игрока
        g.fillStyle = 'rgba(214,196,150,0.55)';
        const ca = Math.cos(f.ang || 0), sa = Math.sin(f.ang || 0);
        for (let k = 1; k <= 6; k++) {
          const d = r * (0.8 + k * 0.45), j = ((k * 37) % 7 - 3) * r * 0.12;
          g.globalAlpha = (opt.alpha != null ? opt.alpha : 1) * f.dust * (1 - k / 7);
          g.beginPath(); g.arc(X - ca * d - sa * j, Y - sa * d + ca * j, r * (0.18 + k * 0.03), 0, Math.PI * 2); g.fill();
        }
        g.globalAlpha = opt.alpha != null ? opt.alpha : 1;
      }
      if (opt.highlight) {
        g.beginPath(); g.arc(X, Y, r + 6, 0, Math.PI * 2);
        g.fillStyle = 'rgba(255,255,255,0.35)'; g.fill();
      }
      if (p.user || opt.sel) {
        g.beginPath(); g.arc(X, Y, r + 4, 0, Math.PI * 2);
        g.strokeStyle = C.user; g.lineWidth = 4; g.stroke();
      }
      g.save();
      g.translate(X, Y);
      if (f && (f.sx || f.sy)) { g.rotate(f.ang || 0); g.scale(f.sx || 1, f.sy || 1); }
      g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2);
      g.restore();
      g.fillStyle = p.team === 0 ? '#fdfdfd' : C.dark; g.fill();
      g.lineWidth = 2; g.strokeStyle = p.team === 0 ? '#1d1d1d' : '#0d0d0d'; g.stroke();
      if (f && f.hands && f.hands.alpha > 0) {
        const h = f.hands;
        g.save(); g.translate(X, Y); g.rotate(f.ang); g.globalAlpha *= h.alpha;
        g.scale(r, r); g.lineCap = 'round'; g.lineJoin = 'round';
        for (const side of [-1, 1]) {
          g.save(); g.scale(1, side); g.translate(h.d/r, h.gap);
          g.rotate(-.16); g.scale(1.14, 1.15);
          g.strokeStyle = '#142431'; g.lineWidth = .12;
          g.fillStyle = '#13a994';
          g.beginPath(); g.rect(-.49,-.13,.34,.3); g.stroke(); g.fill();
          g.fillStyle = '#ffdb52';
          g.beginPath(); g.moveTo(-.29,-.15); g.lineTo(-.12,-.26);
          g.quadraticCurveTo(.03,-.31,.04,-.16); g.lineTo(.22,-.16);
          g.bezierCurveTo(.46,-.15,.42,.18,.21,.23);
          g.lineTo(-.24,.21); g.closePath(); g.stroke(); g.fill();
          g.strokeStyle = '#fff9cb'; g.lineWidth = .075;
          g.beginPath(); g.moveTo(-.07,.08); g.lineTo(.23,.08); g.stroke();
          g.restore();
        }
        g.globalAlpha *= h.impact; g.strokeStyle = '#fffbd5'; g.lineWidth = .09;
        g.beginPath(); g.arc(h.d/r,0,1.15-.48*h.impact,-.72,.72); g.stroke();
        g.restore();
      }
      if (f && f.gloves) {
        // перчатки вратаря в прыжке — на переднем крае
        const ca = Math.cos(f.ang || 0), sa = Math.sin(f.ang || 0), d = r * (f.sx || 1) * 0.95;
        g.fillStyle = '#ffd21a'; g.strokeStyle = '#333'; g.lineWidth = 1.2;
        for (const side of [-1, 1]) {
          g.beginPath(); g.arc(X + ca * d - sa * side * r * 0.45, Y + sa * d + ca * side * r * 0.45, Math.max(2.5, r * 0.28), 0, Math.PI * 2); g.fill(); g.stroke();
        }
      }
      if (p.down && !opt.stun) {
        g.strokeStyle = '#d33'; g.lineWidth = 2.5;
        g.beginPath(); g.moveTo(X - r * 0.6, Y - r * 0.6); g.lineTo(X + r * 0.6, Y + r * 0.6); g.stroke();
      }
      g.save();
      g.translate(X, Y + 1);
      if (f && f.rot) g.rotate(f.rot);
      g.font = '700 ' + Math.round(r * 1.05) + 'px "Segoe UI", Roboto, Arial, sans-serif';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillStyle = p.team === 0 ? '#111' : '#fff';
      g.fillText(String(p.num), 0, 0);
      g.restore();
      g.restore();
      if ((opt.stun && opt.stars !== false) || (f && f.stars != null)) this.stars(X, Y, r, f && f.stars != null ? f.stars : 0);
      if (f && f.q > 0) {
        // соперник «купился» на финт: жёлтый вопрос над головой
        const sz = Math.round(r * (1 + 0.35 * f.q));
        g.save(); g.globalAlpha = Math.min(1, f.q * 1.6);
        g.font = '900 ' + sz + 'px "Segoe UI", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.lineWidth = 3; g.strokeStyle = '#3a2a00'; g.strokeText('?', X + r * 0.9, Y - r * 1.25);
        g.fillStyle = '#ffd21a'; g.fillText('?', X + r * 0.9, Y - r * 1.25);
        g.restore();
      }
      // позиция по-английски над головой (GK, CB, ST…)
      let top = Y - r - 8;
      if (opt.labels && FC.ROLES[p.role]) {
        const pos = FC.posName ? FC.posName(p) : FC.ROLES[p.role].en || p.role;
        const sz = Math.round(M.clamp(r * 0.72, 9, 12));
        this.label(pos, X, top, { bold: true, size: sz, color: p.team === 0 ? '#0b2a6b' : '#111', halo: 'rgba(255,255,255,0.92)' });
        top -= sz + 5;
      }
      if (p.user) this.label('ВЫ', X, top - 3, { bold: true, size: 12, color: '#000', halo: C.user });
    }
    ball(x, y, lift, spin = 0) {
      const g = this.ctx, r = Math.max(5, this.pr * 0.42);
      const X = this.X(x), Y = this.Y(y);
      const h = (lift || 0) * this.s;
      if (h > 0.5) {
        g.fillStyle = 'rgba(0,0,0,0.25)';
        g.beginPath(); g.ellipse(X, Y, r * 0.9, r * 0.5, 0, 0, Math.PI * 2); g.fill();
      }
      const by = Y - h;
      g.save();
      if (spin) { g.translate(X, by); g.rotate(spin); g.translate(-X, -by); }
      g.beginPath(); g.arc(X, by, r, 0, Math.PI * 2);
      g.fillStyle = '#fff'; g.fill(); g.lineWidth = 1.3; g.strokeStyle = '#111'; g.stroke();
      g.fillStyle = '#111';
      g.beginPath();
      for (let k = 0; k < 5; k++) { const a = -Math.PI / 2 + k * 2 * Math.PI / 5; const px = X + Math.cos(a) * r * 0.38, py = by + Math.sin(a) * r * 0.38; k ? g.lineTo(px, py) : g.moveTo(px, py); }
      g.closePath(); g.fill();
      for (let k = 0; k < 5; k++) {
        const a = -Math.PI / 2 + k * 2 * Math.PI / 5;
        g.beginPath(); g.arc(X + Math.cos(a) * r * 0.92, by + Math.sin(a) * r * 0.92, r * 0.22, 0, Math.PI * 2); g.fill();
      }
      g.restore();
    }
    badge(x, y, cls, scale) {
      const g = this.ctx, info = FC.CLASSES[cls]; if (!info) return;
      const r = Math.max(9, this.pr * 0.72) * (scale || 1);
      const X = this.X(x) + this.pr * 0.85, Y = this.Y(y) - this.pr * 0.85;
      g.save();
      g.beginPath(); g.arc(X, Y, r, 0, Math.PI * 2);
      g.fillStyle = info.color; g.fill();
      g.lineWidth = 2; g.strokeStyle = '#fff'; g.stroke();
      g.fillStyle = '#fff';
      g.font = '800 ' + Math.round(r * (info.sym.length > 1 ? 0.95 : 1.15)) + 'px "Segoe UI", Arial, sans-serif';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(info.sym, X, Y + 1);
      g.restore();
    }
  }
  FC.Renderer = Renderer;
})(typeof window !== 'undefined' ? window : globalThis);

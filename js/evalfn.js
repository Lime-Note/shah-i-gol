/* MatchLab — статическая оценка позиции (аналог оценочной функции шахматного движка).
   value() возвращает ожидаемую разницу голов на ближайшие ходы с точки зрения команды team.
   Состоит из: угрозы владеющей команды (лучшие варианты у игрока с мячом — пасы, удар, дриблинг)
   и структуры (дисциплина ролей, расстояние между партнёрами, страховка, опека опасных соперников). */
(function (G) {
  'use strict';
  const FC = G.FC, M = FC.M, Model = FC.Model;
  const E = FC.Eval = {};

  E.recvValue = function (W, px, py, t, x, y) {
    const pr = Model.pressure(W, px, py, x, y, 1 - t);
    return Model.xT(W, t, x, y) * (1 - 0.45 * Math.min(1, pr)) + 0.004;
  };
  E.exposure = function (W, px, py, t, x) {
    const bf = Model.fx(W, t, x) + 2;
    let a = 0, n = 0;
    for (let i = 0; i < W.n; i++) {
      if (W.team[i] !== t || W.gk[i]) continue;
      n++; if (Model.fx(W, t, px[i]) > bf) a++;
    }
    return n ? a / n : 0;
  };
  // Цена потери мяча командой t в точке (x,y): контратака соперника.
  E.lossValue = function (W, px, py, t, x, y) {
    return -(Model.xT(W, 1 - t, x, y) + 0.006) * (0.6 + 0.8 * E.exposure(W, px, py, t, x));
  };

  function staticS(px, py) { return { sx: px, sy: py, ex: px, ey: py }; }

  E.passOptionEV = function (W, px, py, c, j, typeKey, offside) {
    const t = W.team[c];
    const outs = [Object.assign({}, Model.decide(Model.passProbs(W, staticS(px, py), c, px[j], py[j], typeKey, j, { offside })), { p: 1 })];
    let ev = 0, pOk = 0;
    for (const o of outs) {
      if (o.k === 'ok') { ev += o.p * E.recvValue(W, px, py, t, o.x, o.y); pOk += o.p; }
      else if (o.k === 'loose') ev += o.p * 0.5 * E.lossValue(W, px, py, t, o.x, o.y);
      else ev += o.p * E.lossValue(W, px, py, t, o.x, o.y);
    }
    return { ev, pOk };
  };

  E.shotOptionEV = function (W, px, py, c, full) {
    const m = W.m, t = W.team[c];
    const gx = t === 0 ? W.L : 0;
    const dist = Math.hypot(gx - px[c], W.Wd / 2 - py[c]);
    if (dist > m.shotMax * 1.05) return null;
    // к следующему удару вратарь успеет занять позицию — смещаем его к идеальной точке
    const gki = W.gkIdx[1 - t];
    let S = staticS(px, py);
    if (gki >= 0) {
      const g = Model.idealGK(m, W.L, W.Wd, Model.fx(W, t, px[c]), Model.fy(W, t, py[c]));
      const gwx = t === 0 ? g.x : W.L - g.x, gwy = t === 0 ? g.y : W.Wd - g.y;
      const dx = gwx - px[gki], dy = gwy - py[gki], d = Math.hypot(dx, dy);
      const k = d > 0 ? Math.min(1, (0.35 * m.moveR) / d) : 0;
      const qx = Float64Array.from(px), qy = Float64Array.from(py);
      qx[gki] += dx * k; qy[gki] += dy * k;
      S = staticS(qx, qy);
    }
    const types = full ? full : ['placed', 'power'];
    const aims = [-0.36, -0.2, 0, 0.2, 0.36];
    let best = null;
    for (const tk of types) {
      if (!FC.SHOT_TYPES[tk]) continue;
      for (const a of aims) {
        const aimY = W.Wd / 2 + a * m.goalW;
        // удар решает монетка — считаем по матожиданию
        const outs = Model.leaves(Model.shotProbs(W, S, c, aimY, tk)).map((l) => Object.assign({}, l.o, { p: l.p }));
        let ev = 0, pg = 0;
        for (const o of outs) {
          if (o.k === 'goal') { ev += o.p; pg += o.p; }
          else if (o.k === 'held') ev -= o.p * 0.005;
          else if (o.k === 'parry') ev += o.p * 0.01;
          else if (o.k === 'block' || o.k === 'lost') ev += o.p * 0.5 * E.lossValue(W, px, py, t, o.x, o.y);
          else if (o.k === 'miss') ev -= o.p * 0.004;
        }
        if (!best || ev > best.ev) best = { ev, pGoal: pg, type: tk, aimY };
      }
    }
    return best;
  };

  E.dribbleOptionEV = function (W, px, py, c) {
    const m = W.m, t = W.team[c], ot = 1 - t;
    const gx = t === 0 ? W.L : 0, gy = W.Wd / 2;
    const base = Math.atan2(gy - py[c], gx - px[c]);
    const trE = m.tackleR + 0.25 * m.moveR;
    const tsk = W.skill[ot].tackle;
    const loss = E.lossValue(W, px, py, t, px[c], py[c]);
    let best = -1e9, bx = px[c], by = py[c];
    const dirs = [null, 0, 0.6, -0.6, 1.25, -1.25];
    for (const da of dirs) {
      let tx = px[c], ty = py[c];
      if (da !== null) {
        const a = base + da, r = FC.AI.radius(W,c,true,false,'carry') * 0.85;
        tx = M.clamp(px[c] + Math.cos(a) * r, 0.5, W.L - 0.5);
        ty = M.clamp(py[c] + Math.sin(a) * r, 0.5, W.Wd - 0.5);
      }
      const ex = Float64Array.from(px), ey = Float64Array.from(py);
      ex[c] = tx; ey[c] = ty;
      // соперник может пойти в подкат — считаем по матожиданию 50/50
      const prevA = W.assumeSlide; W.assumeSlide = 1 - t;
      let keep = 0;
      try { for (const l of Model.leaves(Model.dribbleProbs(W, { sx: px, sy: py, ex, ey }, c, 'carry'))) if (l.o.k === 'keep') keep += l.p; } finally { W.assumeSlide = prevA; }
      const ev = keep * E.recvValue(W, px, py, t, tx, ty) + (1 - keep) * loss;
      if (ev > best) { best = ev; bx = tx; by = ty; }
    }
    return { ev: best, tx: bx, ty: by };
  };

  // Угроза команды игрока c, если у него мяч. restart — ограничения стандарта.
  E.threat = function (W, px, py, c, restart, wantOpts) {
    const m = W.m, t = W.team[c];
    const evs = [];
    const opts = wantOpts ? [] : null;
    const passOnly = restart === 'throw' || restart === 'goalkick' || restart === 'gk' || restart === 'corner' || restart === 'kick';
    const offside = !(restart === 'throw' || restart === 'goalkick' || restart === 'gk' || restart === 'corner');
    const maxD = restart === 'throw' ? m.throwMax : m.loftMax;
    for (let j = 0; j < W.n; j++) {
      if (j === c || W.team[j] !== t) continue;
      const D = Math.hypot(px[j] - px[c], py[j] - py[c]);
      if (D > maxD) continue;
      if (offside && Model.isOffside(W, px, py, j, px[c], py[c])) continue;
      let r = null;
      if (D <= m.passMax) r = E.passOptionEV(W, px, py, c, j, 'ground', offside);
      if (D > m.passMax || D > 14 * m.L / 105 || (r && r.pOk < 0.6)) {
        const r2 = E.passOptionEV(W, px, py, c, j, 'lofted', offside);
        if (!r || r2.ev > r.ev) r = r2;
      }
      if (!r) continue;
      evs.push(r.ev);
      if (opts) opts.push({ kind: 'pass', to: j, ev: r.ev, pOk: r.pOk });
    }
    if (!passOnly) {
      const s = E.shotOptionEV(W, px, py, c);
      if (s) { evs.push(s.ev); if (opts) opts.push({ kind: 'shot', ev: s.ev, pGoal: s.pGoal }); }
      const d = E.dribbleOptionEV(W, px, py, c);
      evs.push(d.ev); if (opts) opts.push({ kind: 'dribble', ev: d.ev });
    }
    evs.sort((a, b) => b - a);
    // лучший вариант + небольшой бонус за запасные (чем лучше основной, тем меньше бонус — угроза не больше гола)
    let T = 0;
    if (evs.length) {
      const e1 = evs[0];
      const extra = 0.01 + (evs.length > 1 ? 0.15 * Math.max(0, evs[1]) : 0) + (evs.length > 2 ? 0.05 * Math.max(0, evs[2]) : 0);
      T = e1 + Math.max(0, 1 - Math.max(0, e1)) * extra;
    }
    return { T, opts };
  };

  function nearestTeam(W, px, py, x, y) {
    let bd = 1e9, bt = 0;
    for (let i = 0; i < W.n; i++) { const d = Math.hypot(px[i] - x, py[i] - y); if (d < bd) { bd = d; bt = W.team[i]; } }
    return bt;
  }
  E.nearestTeam = nearestTeam;

  E.looseValue = function (W, px, py, bx, by, team, spread) {
    const m = W.m;
    let tA = 1e9, tB = 1e9;
    for (let i = 0; i < W.n; i++) {
      const tau = Math.max(0, Math.hypot(px[i] - bx, py[i] - by) - m.ctrlR) / (m.moveR * FC.Model.moveFactor(W, i));
      if (W.team[i] === team) { if (tau < tA) tA = tau; } else if (tau < tB) tB = tau;
    }
    let pA = M.sig((tB - tA) / 0.18);
    if (spread) pA = 0.5 + (pA - 0.5) * Math.exp(-spread / (0.6 * m.moveR));
    return pA * (E.recvValue(W, px, py, team, bx, by) + 0.01) - (1 - pA) * (E.recvValue(W, px, py, 1 - team, bx, by) + 0.01);
  };

  // Штраф за структуру команды t (>= 0, чем больше — тем хуже).
  E.structure = function (W, px, py, owner, bx, by, t, attack, sX, sY, detail) {
    const m = W.m, scale = W.L / 105;
    let pen = 0;
    for (let i = 0; i < W.n; i++) {
      if (W.team[i] !== t || i === owner) continue;
      const disc = FC.LINE_DISC[W.line[i]];
      const tol = (attack ? disc.tolA : disc.tolD) * scale, w = attack ? disc.wA : disc.wD;
      const dev = Math.hypot(px[i] - sX[i], py[i] - sY[i]);
      if (dev > tol) {
        const e = (dev - tol) / tol;
        const raw = w * 0.005 * (e <= 1 ? e * e : 2 * e - 1);
        const cap = w * (W.gk[i] ? 0.12 : 0.04);
        const p = cap * Math.tanh(raw / cap);
        pen += p;
        if (detail && detail.i === i) detail.role = p;
      }
    }
    const ms = m.minSpace;
    for (let i = 0; i < W.n; i++) {
      if (W.team[i] !== t || W.gk[i]) continue;
      for (let j = i + 1; j < W.n; j++) {
        if (W.team[j] !== t || W.gk[j]) continue;
        const d = Math.hypot(px[i] - px[j], py[i] - py[j]);
        if (d < ms) {
          const k = 1 - d / ms;
          const p = 0.012 * k * k * (i === owner || j === owner ? 0.5 : 1);
          pen += p;
          if (detail && (detail.i === i || detail.i === j)) { detail.space = (detail.space || 0) + p; detail.spaceWith = detail.i === i ? j : i; }
        }
      }
    }
    if (attack) {
      const bf = Model.fx(W, t, bx) - 3 * scale;
      let cnt = 0;
      for (let i = 0; i < W.n; i++) if (W.team[i] === t && !W.gk[i] && Model.fx(W, t, px[i]) < bf) cnt++;
      const need = Math.max(0, m.restNeed - cnt);
      pen += 0.012 * need;
      if (detail) detail.rest = need;
    } else {
      const ot = 1 - t;
      for (let j = 0; j < W.n; j++) {
        if (W.team[j] !== ot || j === owner || W.gk[j]) continue;
        const danger = Model.xT(W, ot, px[j], py[j]);
        if (danger < 0.02) continue;
        const jf = Model.fx(W, ot, px[j]);
        let md = 1e9, mi = -1;
        for (let i = 0; i < W.n; i++) {
          if (W.team[i] !== t || W.down[i] || W.gk[i]) continue;
          let d = Math.hypot(px[i] - px[j], py[i] - py[j]);
          if (Model.fx(W, ot, px[i]) < jf) d *= 1.4;
          if (d < md) { md = d; mi = i; }
        }
        const p = 0.3 * danger * M.sig((md - m.markR) / 1.0);
        pen += p;
        if (detail && mi === detail.i) detail.mark = (detail.mark || 0) + (0.3 * danger - p);
      }
      // кто-то должен встречать владельца мяча, стоя между ним и воротами
      if (owner >= 0 && W.team[owner] === ot) {
        const danger = Model.xT(W, ot, px[owner], py[owner]) + 0.01;
        const jf = Model.fx(W, ot, px[owner]);
        let md = 1e9;
        for (let i = 0; i < W.n; i++) {
          if (W.team[i] !== t || W.down[i] || W.gk[i]) continue;
          let d = Math.hypot(px[i] - px[owner], py[i] - py[owner]);
          if (Model.fx(W, ot, px[i]) < jf - 0.5) d *= 1.6;
          if (d < md) md = d;
        }
        pen += 0.6 * danger * M.sig((md - m.pressR * 0.8) / 1.0);
      }
    }
    return pen;
  };

  // Главная функция: ценность позиции для команды team.
  // noStruct — только угроза (для сравнения вариантов игрока с мячом: остальные ещё не двигались).
  E.value = function (W, px, py, ball, team, noStruct) {
    const owner = ball.owner;
    const bx = owner >= 0 ? px[owner] : ball.x, by = owner >= 0 ? py[owner] : ball.y;
    let v = 0, att;
    if (owner >= 0) {
      att = W.team[owner];
      const T = ball.forcedTo >= 0
        ? 0.01 + E.passOptionEV(W, px, py, owner, ball.forcedTo, 'ground', true).ev
        : E.threat(W, px, py, owner, ball.restart || null, false).T;
      v += att === team ? T : -T;
    } else {
      att = nearestTeam(W, px, py, bx, by);
      v += E.looseValue(W, px, py, bx, by, team, ball.spread || 0);
    }
    if (noStruct) return v;
    const sX = new Float64Array(W.n), sY = new Float64Array(W.n);
    Model.strategic(W, px, py, 0, bx, by, att === 0, sX, sY);
    Model.strategic(W, px, py, 1, bx, by, att === 1, sX, sY);
    const p0 = E.structure(W, px, py, owner, bx, by, 0, att === 0, sX, sY, null);
    const p1 = E.structure(W, px, py, owner, bx, by, 1, att === 1, sX, sY, null);
    v += team === 0 ? p1 - p0 : p0 - p1;
    return v;
  };
})(typeof window !== 'undefined' ? window : globalThis);

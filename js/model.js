/* Шах и Гол — вероятностные модели: угроза (xT), удары (xG), пасы, дриблинг, борьба за ничейный мяч.
   Одни и те же функции используют и симуляция (бросает кубик), и оценщик ходов (берёт матожидание) —
   поэтому оценка хода зависит от качества решения, а не от того, повезло или нет. */
(function (G) {
  'use strict';
  const FC = G.FC; const M = FC.M;
  const Model = FC.Model = {};

  // Stable ties: the first equally strong outcome wins, for both teams.
  Model.decide = function (outs) {
    if (!outs.length) throw new Error('No action outcomes');
    // Resolve success versus failure before choosing a concrete defender or rebound.
    // Otherwise splitting a 60% defence between three players incorrectly loses to a 40% goal.
    const success = new Set(['goal','ok','keep','foul','free']);
    const hasContest = outs.some(o => success.has(o.k));
    let candidates=outs;
    if(hasContest){
      const good=outs.filter(o=>success.has(o.k)),bad=outs.filter(o=>!success.has(o.k));
      const total=a=>a.reduce((s,o)=>s+o.p,0);
      candidates=bad.length && total(bad)>=total(good) ? bad : good;
    }
    let best = candidates[0];
    for (const o of candidates) if (o.p > best.p) best = o;
    return best;
  };

  const fx = Model.fx = (W, t, x) => (t === 0 ? x : W.L - x);
  const fy = Model.fy = (W, t, y) => (t === 0 ? y : W.Wd - y);

  Model.makeWorld = function (match) {
    const m = match.m, n = match.players.length;
    const W = {
      m, rules: match.rules, n, L: m.L, Wd: m.W,
      team: new Int8Array(n), gk: new Uint8Array(n), slot: [], line: [], role: [], num: [],
      slide: new Uint8Array(n), down: new Uint8Array(n), skill: [match.skill[0], match.skill[1]], gkIdx: [-1, -1]
    };
    match.players.forEach((p, i) => {
      W.team[i] = p.team; W.gk[i] = p.gk ? 1 : 0; W.slot[i] = p.slot; W.role[i] = p.role;
      W.line[i] = FC.ROLES[p.role].line; W.down[i] = p.down ? 1 : 0; W.num[i] = p.num;
      if (p.gk) W.gkIdx[p.team] = i;
    });
    W.grid = Model.grids(m);
    return FC.Tactics ? FC.Tactics.decorateWorld(match,W) : W;
  };

  // ------------------------------------------------------------ geometry helpers
  Model.inOwnBox = function (W, t, x, y) {
    const m = W.m; if (!m.boxD) return false;
    const xf = fx(W, t, x); // frame of t: own goal at x=0
    return xf <= m.boxD && Math.abs(y - W.Wd / 2) <= m.boxW / 2;
  };
  Model.inPitch = (W, x, y) => x >= 0 && x <= W.L && y >= 0 && y <= W.Wd;

  Model.pressure = function (W, px, py, x, y, oppTeam) {
    let s = 0; const r = W.m.pressR;
    for (let i = 0; i < W.n; i++) {
      if (W.team[i] !== oppTeam || W.down[i]) continue;
      const d = Math.hypot(px[i] - x, py[i] - y);
      if (d < r * 4) s += Math.exp(-d / r);
    }
    return s > 1.5 ? 1.5 : s;
  };

  Model.offsideLine = function (W, px, py, t) {
    let a = -1e9, b = -1e9;
    for (let i = 0; i < W.n; i++) {
      if (W.team[i] === t) continue;
      const v = fx(W, t, px[i]);
      if (v > a) { b = a; a = v; } else if (v > b) b = v;
    }
    return Math.max(W.L / 2, b);
  };
  Model.isOffside = function (W, px, py, j, bx, by) {
    if (W.rules !== 'fifa') return false;
    const t = W.team[j];
    const line = Math.max(Model.offsideLine(W, px, py, t), fx(W, t, bx));
    return fx(W, t, px[j]) > line + 0.05;
  };

  // Стратегическая позиция (где роль «должна» быть при данной фазе и положении мяча).
  Model.strategic = function (W, px, py, t, bx, by, attack, outX, outY) {
    const L = W.L, Wd = W.Wd;
    const bxf = fx(W, t, bx) / L, byf = fy(W, t, by) / Wd;
    let back, front, wS, sS;
    if (attack) { back = M.clamp(0.15 + 0.45 * bxf, 0.18, 0.55); front = M.clamp(back + 0.42, 0.55, 0.92); wS = 1.0; sS = 0.12; }
    else { back = M.clamp(0.1 + 0.42 * bxf, 0.1, 0.42); front = M.clamp(back + 0.32, 0.38, 0.72); wS = 0.72; sS = 0.32; }
    let offLine = 9;
    if (attack && W.rules === 'fifa') offLine = (Math.max(Model.offsideLine(W, px, py, t), fx(W, t, bx)) - 0.8) / L;
    for (let i = 0; i < W.n; i++) {
      if (W.team[i] !== t) continue;
      const s = W.slot[i];
      let xf, yf;
      if (W.gk[i]) {
        xf = 0.012 + 0.05 * bxf + (attack ? 0.035 : 0);
        yf = 0.5 + (byf - 0.5) * 0.22;
        let wx = t === 0 ? xf * L : L - xf * L, wy = t === 0 ? yf * Wd : Wd - yf * Wd;
        if (!attack) {
          // в обороне вратарь встаёт на биссектрису угла удара относительно мяча
          const ot = 1 - t, sxo = fx(W, ot, bx), syo = fy(W, ot, by);
          const dGoal = Math.hypot(L - sxo, Wd / 2 - syo), sc = L / 105;
          const g = Model.idealGK(W.m, L, Wd, sxo, syo);
          const gx = ot === 0 ? g.x : L - g.x, gy = ot === 0 ? g.y : Wd - g.y;
          const k = M.clamp((45 * sc - dGoal) / (15 * sc), 0, 1);
          wx += (gx - wx) * k; wy += (gy - wy) * k;
        }
        outX[i] = wx; outY[i] = wy;
        continue;
      } else {
        const d = attack ? s.dA : s.dD;
        xf = back + (front - back) * d;
        yf = 0.5 + (s.y - 0.5) * wS + (byf - 0.5) * sS;
        if (xf > offLine) xf = Math.max(offLine, back);
      }
      yf = M.clamp(yf, 0.04, 0.96); xf = M.clamp(xf, 0.01, 0.97);
      outX[i] = t === 0 ? xf * L : L - xf * L;
      outY[i] = t === 0 ? yf * Wd : Wd - yf * Wd;
      if(FC.Tactics){const p=FC.Tactics.position(W,i,outX[i],outY[i],attack);outX[i]=p[0];outY[i]=p[1];}
    }
  };

  // ------------------------------------------------------------ shot core
  // Всё в системе атакующей команды: ворота на x = L.
  Model.shotCore = function (m, L, Wd, sx, sy, gkx, gky, gkSkill, T, aimY, pressure, shotSkill) {
    const gx = L, half = m.goalW / 2, cy = Wd / 2, rb = 0.11;
    const y1 = cy - half + rb, y2 = cy + half - rb;
    const d = Math.hypot(gx - sx, aimY - sy);
    const ang = Math.abs(Math.atan2(sy - cy, Math.max(0.1, gx - sx)));
    let sig = T.sig * shotSkill * m.sigMult * (1 + 0.9 * Math.min(1.5, pressure) * (T.press || 1)) * (1 + Math.max(0, d - 18) / 40);
    if (T.wide && ang > 0.6) sig *= 0.78;
    // угловая модель: чем острее угол, тем уже «видимые» ворота
    const dx = Math.max(0.05, gx - sx);
    const a1 = Math.atan2(y1 - sy, dx), a2 = Math.atan2(y2 - sy, dx), aa = Math.atan2(aimY - sy, dx);
    const sA = Math.max(0.004, sig);
    const sY = Math.max(0.06, d * sig);
    const pLat = Math.max(0, M.Phi((a2 - aa) / sA) - M.Phi((a1 - aa) / sA));
    const pHigh = Math.min(0.5, (T.high || 0) * (0.5 + d / 20));
    const pOn = pLat * (1 - pHigh);
    const geo = { sA, aa, a1, a2, dx, sy, pLat, pHigh };
    if (gkx === null) return { pOn, pSave: 0, d, geo };
    const save = (yh) => {
      const kG = Math.sqrt(m.goalW / 7.32);
      if (T.chip) {
        const tf = d / T.v;
        const R = (1.5 + 4.5 * Math.max(0, tf - 0.25)) * kG * gkSkill;
        const dg = Math.hypot(gkx - gx, gky - yh);
        const base = 0.95 * M.sig((R - dg) / (0.6 * kG));
        // перекинуть можно только вышедшего вратаря и не вплотную к нему
        const depth = gx - gkx, dS = Math.hypot(gkx - sx, gky - sy);
        const over = M.sig((depth - 2.5 * kG) / (0.7 * kG)) * M.sig((dS - 4 * kG) / 1.2);
        return Math.min(0.97, 1 - over * (1 - base));
      }
      const C = FC.SHOTCAL;
      const sd = M.segDist(gkx, gky, sx, sy, gx, yh);
      const tq = Math.hypot(sd.qx - sx, sd.qy - sy) / T.v;
      const react = C.react + (T.gkReact || 0);
      const R = Math.min(C.maxR * kG, (C.base + C.dive * Math.max(0, tq - react)) * kG) * (T.gkReach || 1) * gkSkill;
      return C.cap * M.sig((R - sd.d) / (C.soft * kG));
    };
    let ws = 0, ss = 0;
    for (let k = -2; k <= 2; k++) {
      const ak = aa + k * 0.75 * sA;
      if (ak < a1 || ak > a2) continue;
      const yh = M.clamp(sy + Math.tan(ak) * dx, y1, y2);
      const w = Math.exp(-0.5 * (k * 0.75) * (k * 0.75));
      ws += w; ss += w * save(yh);
    }
    if (ws === 0) { ss = save(M.clamp(aimY, y1, y2)); ws = 1; }
    return { pOn, pSave: ss / ws, d, geo };
  };

  // Превью удара для прицела: разброс (угол ±σ) и шанс попасть в створ — без вратаря и блоков.
  Model.shotPreview = function (W, px, py, c, aimYw, typeKey) {
    const m = W.m, T = FC.SHOT_TYPES[typeKey], tc = W.team[c], ot = 1 - tc;
    const s0x = fx(W, tc, px[c]), s0y = fy(W, tc, py[c]);
    let pressure = Model.pressure(W, px, py, px[c], py[c], ot);
    if (T.feint) {
      let nd = 1e9;
      for (let d = 0; d < W.n; d++) if (W.team[d] === ot) nd = Math.min(nd, Math.hypot(px[d] - px[c], py[d] - py[c]));
      pressure = Math.max(0, pressure - 0.65 * Math.exp(-nd / m.pressR));
    }
    const core = Model.shotCore(m, W.L, W.Wd, s0x, s0y, null, null, 1, T, fy(W, tc, aimYw), pressure, W.skill[tc].shot);
    const dMax = m.shotMax * (T.maxK || 1);
    const rangePen = core.d > dMax ? Math.exp(-(core.d - dMax) / 4) : 1;
    const g = core.geo;
    // точки на линии ворот (в мировых координатах) для углов aa + k·σ
    const at = (k) => fy(W, tc, g.sy + Math.tan(g.aa + k * g.sA) * g.dx);
    return { pOn: core.pOn * rangePen, pHigh: g.pHigh, at, goalX: tc === 0 ? W.L : 0, far: rangePen < 1 };
  };

  // Куда на самом деле полетел мяч при данном исходе (согласовано с моделью разброса).
  Model.shotSample = function (W, meta, kind, rng) {
    const { sA, aa, a1, a2, dx, sy, pLat, pHigh, tc } = meta;
    if (!rng) {
      let a = aa, high = false;
      if (kind === 'miss') {
        high = pLat * pHigh > 1 - pLat;
        if (!high && a >= a1 && a <= a2) a = (aa - a1 <= a2 - aa) ? a1 - 0.35 * sA : a2 + 0.35 * sA;
      } else a = M.clamp(a, a1, a2);
      const y = sy + Math.tan(a) * dx;
      return { y: fy(W, tc, y), high, side: y < W.Wd / 2 ? 'левее' : 'правее', off: Math.max(0, Math.abs(y - W.Wd / 2) - W.m.goalW / 2) };
    }
    const gauss = () => FC.gauss(rng);
    const inFrame = (a) => a >= a1 && a <= a2;
    let a = aa, high = false;
    if (kind === 'miss') {
      const wHigh = pLat * pHigh, wLat = Math.max(0, 1 - pLat);
      high = rng() * (wHigh + wLat) < wHigh;
      if (high) { for (let k = 0; k < 60; k++) { a = aa + gauss() * sA; if (inFrame(a)) break; } a = M.clamp(a, a1, a2); }
      else {
        let ok = false;
        for (let k = 0; k < 300; k++) { a = aa + gauss() * sA; if (!inFrame(a)) { ok = true; break; } }
        if (!ok) {
          const left = M.Phi((a1 - aa) / sA), right = 1 - M.Phi((a2 - aa) / sA);
          a = left > right ? a1 - 0.35 * sA : a2 + 0.35 * sA;
        }
      }
    } else {
      for (let k = 0; k < 60; k++) { a = aa + gauss() * sA; if (inFrame(a)) break; }
      a = M.clamp(a, a1, a2);
    }
    const yT = sy + Math.tan(a) * dx;
    const half = W.m.goalW / 2, cy = W.Wd / 2;
    // сторона — с точки зрения бьющего (атакует «вправо» в своей системе координат)
    const side = yT < cy ? 'левее' : 'правее';
    const off = Math.max(0, Math.abs(yT - cy) - half);
    return { y: fy(W, tc, yT), high, side, off };
  };

  // Идеальная позиция вратаря: на биссектрисе угла между штангами, чуть впереди линии.
  Model.idealGK = function (m, L, Wd, sx, sy) {
    const cy = Wd / 2, half = m.goalW / 2;
    const dx = Math.max(0.3, L - sx);
    const a1 = Math.atan2(cy - half - sy, dx), a2 = Math.atan2(cy + half - sy, dx);
    const bis = (a1 + a2) / 2;
    const py = M.clamp(sy + Math.tan(bis) * dx, cy - half + 0.3, cy + half - 0.3);
    const d = Math.hypot(L - sx, py - sy) || 1;
    const depth = M.clamp(0.8 + 0.07 * d, 0.8, 3.5) * Math.sqrt(m.goalW / 7.32);
    const k = Math.min(depth, d * 0.6) / d;
    return { x: L + (sx - L) * k, y: py + (sy - py) * k };
  };

  // ------------------------------------------------------------ xG / xT grids
  const gridCache = {};
  Model.grids = function (m) {
    if (gridCache[m.id]) return gridCache[m.id];
    const L = m.L, Wd = m.W, cell = L / 70;
    const nx = Math.round(L / cell) + 1, ny = Math.round(Wd / cell) + 1;
    const xg = new Float32Array(nx * ny), xt = new Float32Array(nx * ny);
    const types = [FC.SHOT_TYPES.placed, FC.SHOT_TYPES.power];
    const aims = [-0.42, -0.3, -0.15, 0, 0.15, 0.3, 0.42];
    for (let ix = 0; ix < nx; ix++) {
      for (let iy = 0; iy < ny; iy++) {
        const x = Math.min(L - 0.3, ix * cell), y = iy * cell;
        let best = 0;
        const dist = Math.hypot(L - x, Wd / 2 - y);
        if (dist <= m.shotMax * 1.05) {
          const g = m.gk ? Model.idealGK(m, L, Wd, x, y) : null;
          for (const T of types) for (const a of aims) {
            const r = Model.shotCore(m, L, Wd, x, y, g ? g.x : null, g ? g.y : null, 1, T, Wd / 2 + a * m.goalW, 0, 1);
            const pg = r.pOn * (1 - r.pSave);
            if (pg > best) best = pg;
          }
        }
        const xn = x / L, lat = Math.abs(y - Wd / 2) / (Wd / 2);
        const prog = 0.004 + 0.11 * Math.pow(xn, 2.6) * (1 - 0.35 * lat * lat);
        xg[ix * ny + iy] = best;
        xt[ix * ny + iy] = Math.max(0.55 * best, prog);
      }
    }
    return (gridCache[m.id] = { cell, nx, ny, xg, xt });
  };
  function bilinear(g, arr, xf, yf) {
    let gx = xf / g.cell, gy = yf / g.cell;
    gx = M.clamp(gx, 0, g.nx - 1.001); gy = M.clamp(gy, 0, g.ny - 1.001);
    const ix = gx | 0, iy = gy | 0, tx = gx - ix, ty = gy - iy;
    const a = arr[ix * g.ny + iy], b = arr[(ix + 1) * g.ny + iy], c = arr[ix * g.ny + iy + 1], d = arr[(ix + 1) * g.ny + iy + 1];
    return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
  }
  Model.xT = (W, t, x, y) => bilinear(W.grid, W.grid.xt, fx(W, t, x), fy(W, t, y));
  Model.xG = (W, t, x, y) => bilinear(W.grid, W.grid.xg, fx(W, t, x), fy(W, t, y));

  // ------------------------------------------------------------ pass model
  // S = {sx, sy, ex, ey} — траектории всех игроков за ход (начало/конец). Мяч прибывает к концу хода.
  Model.passProbs = function (W, S, c, qx, qy, typeKey, r, opt) {
    const m = W.m, T = FC.PASS_TYPES[typeKey], tc = W.team[c], ot = 1 - tc;
    const sk = W.skill[tc], osk = W.skill[ot];
    const { sx, sy, ex, ey } = S;
    const out = [];
    let rem = 1;
    const px0 = sx[c], py0 = sy[c];
    const D = Math.hypot(qx - px0, qy - py0);
    const t0 = T.t0 || 0;
    let nearest = -1, nd = 1e9;
    for (let d = 0; d < W.n; d++) {
      if (W.team[d] !== ot || W.down[d]) continue;
      const dd = Math.hypot(sx[d] - px0, sy[d] - py0);
      if (dd < nd) { nd = dd; nearest = d; }
    }
    let pressure = Model.pressure(W, sx, sy, px0, py0, ot);
    if (T.feint && nearest >= 0) {
      const pf = M.clamp(0.04 + 0.3 * Math.exp(-nd / m.pressR), 0.04, 0.4);
      out.push({ k: 'lost', p: pf, by: nearest, x: px0, y: py0 });
      rem -= pf;
      pressure = Math.max(0, pressure - 0.65 * Math.exp(-nd / m.pressR));
    }
    const off = !!(opt && opt.offside) && r >= 0 && Model.isOffside(W, sx, sy, r, px0, py0);
    let sigma = 0.25 + D * T.sig * sk.pass * (1 + 0.7 * pressure);
    if (T.backheel && opt && opt.notBack) sigma *= 1.8;
    const maxR = (T.loft ? m.loftMax : m.passMax) * (T.maxK || 1);
    if (D > maxR) sigma *= 1 + (D - maxR) / 6;
    // приёмщик подстраивается под мяч, пока тот летит
    const Rc = m.ctrlR * (1 - (T.ctrl || 0)) + (T.loft ? 0.08 : 0.04) * D;
    const pAcc = 1 - Math.exp(-(Rc * Rc) / (2 * sigma * sigma));

    // перехваты по линии паса
    const K = 9, list = [];
    for (let d = 0; d < W.n; d++) {
      if (W.team[d] !== ot || W.down[d]) continue;
      if (d === r) continue;
      let best = 1e9, bu = 0, bxp = 0, byp = 0;
      const isk = osk.intercept;
      for (let k = 0; k < K; k++) {
        const u = (k + 0.5) / K;
        if (T.loft && u > 0.16) break;
        if (!T.loft && u > 0.93) break;
        const s = t0 + (1 - t0) * u;
        const bx = px0 + (qx - px0) * u, by = py0 + (qy - py0) * u;
        const dx = sx[d] + (ex[d] - sx[d]) * s, dy = sy[d] + (ey[d] - sy[d]) * s;
        const reach = (m.reach + (T.loft ? 0.2 : T.react * 0.45 * m.moveR * u * (D / m.passMax))) * isk;
        const mg = Math.hypot(bx - dx, by - dy) - reach;
        if (mg < best) { best = mg; bu = u; bxp = bx; byp = by; }
      }
      let p = 0.95 * M.sig(-best / 0.45);
      if (T.feint && d === nearest) p *= 0.35;
      if (p > 0.004) list.push({ d, p, u: bu, x: bxp, y: byp });
    }
    list.sort((a, b) => a.u - b.u);
    for (const it of list) {
      const pi = rem * it.p;
      out.push({ k: 'int', p: pi, by: it.d, x: it.x, y: it.y });
      rem -= pi;
    }
    if (rem <= 1e-6) return out;
    if (off) { out.push({ k: 'off', p: rem, by: r, x: sx[r], y: sy[r] }); return out; }

    // приём в точке q
    const gap = r >= 0 ? Math.hypot(ex[r] - qx, ey[r] - qy) : 9;
    let dq = 1e9, dqi = -1;
    for (let d = 0; d < W.n; d++) {
      if (W.team[d] !== ot || W.down[d]) continue;
      const dd = Math.hypot(ex[d] - qx, ey[d] - qy);
      if (dd < dq) { dq = dd; dqi = d; }
    }
    // вратарь забирает навесы в своей штрафной
    const gki = W.gkIdx[ot];
    if (T.loft && gki >= 0 && Model.inOwnBox(W, ot, qx, qy)) {
      const gd = Math.hypot(ex[gki] - qx, ey[gki] - qy);
      const pc = rem * 0.85 * osk.gk * M.sig((m.moveR * 0.45 + 1.5 - gd) / 1.2);
      if (pc > 0.002) { out.push({ k: 'int', p: pc, by: gki, x: qx, y: qy }); rem -= pc; }
    }
    if (opt && opt.free) {
      // пас дальше круга партнёра: мяч ложится в точку, и его забирает тот, кто окажется ближе всех
      out.push({ k: 'free', p: rem * pAcc, x: qx, y: qy });
      const l = D > 0.1 ? Math.min(3, 0.6 * sigma) / D : 0;
      out.push({ k: 'loose', p: rem * (1 - pAcc), x: qx + (qx - px0) * l, y: qy + (qy - py0) * l, spread: Math.max(1.5, sigma) });
      out.meta = { sigma, Rc, pAcc };
      return out;
    }
    const reachable = M.sig((m.ctrlR * 1.3 - gap) / 0.7);
    let pWin = T.loft ? M.sig((dq - gap - 0.2) / 1.0) : M.sig((dq - gap - 0.4) / 0.7);
    pWin *= reachable;
    const qPress = dqi >= 0 ? Math.exp(-dq / m.pressR) : 0;
    const pCtrl = 1 - (T.ctrl || 0) * 0.6 * Math.min(1, qPress + 0.3);
    const pOk = rem * pAcc * pWin * pCtrl;
    const pLost = rem * pAcc * (1 - pWin) * (reachable > 0.5 ? 1 : reachable * 2);
    const pLoose = Math.max(0, rem - pOk - pLost);
    const dirx = D > 0.1 ? (qx - px0) / D : 1, diry = D > 0.1 ? (qy - py0) / D : 0;
    if (pOk > 0) out.push({ k: 'ok', p: pOk, by: r, x: qx, y: qy });
    if (pLost > 0 && dqi >= 0) out.push({ k: 'int', p: pLost, by: dqi, x: qx, y: qy });
    else if (pLost > 0) out.push({ k: 'loose', p: pLost, x: qx, y: qy, spread: 1 });
    if (pLoose > 0) out.push({ k: 'loose', p: pLoose, x: qx + dirx * Math.min(3, 0.6 * sigma), y: qy + diry * Math.min(3, 0.6 * sigma), spread: Math.max(1.5, sigma), miss: { qx, qy, sigma, Rc, dirx, diry } });
    out.meta = { sigma, Rc, pAcc };
    return out;
  };

  // Превью паса для интерфейса: разброс (σ), радиус, в котором партнёр справится с мячом, и шанс точного паса.
  Model.passPreview = function (W, px, py, c, qx, qy, typeKey) {
    const m = W.m, T = FC.PASS_TYPES[typeKey], tc = W.team[c];
    const D = Math.hypot(qx - px[c], qy - py[c]);
    const pressure = Model.pressure(W, px, py, px[c], py[c], 1 - tc);
    let sigma = 0.25 + D * T.sig * W.skill[tc].pass * (1 + 0.7 * pressure);
    const maxR = (T.loft ? m.loftMax : m.passMax) * (T.maxK || 1);
    if (D > maxR) sigma *= 1 + (D - maxR) / 6;
    const Rc = m.ctrlR * (1 - (T.ctrl || 0)) + (T.loft ? 0.08 : 0.04) * D;
    return { sigma, Rc, pAcc: 1 - Math.exp(-(Rc * Rc) / (2 * sigma * sigma)) };
  };

  // Приём мяча: успешный пас на r превращается в исходы выбранного приёма (recv).
  Model.receptionExpand = function (W, S, c, outs, a, recv) {
    const r = a.to;
    if (!recv || r == null || r < 0) return outs;
    const T0 = FC.PASS_TYPES[a.type];
    const res = [];
    for (const o of outs) {
      if (o.k !== 'ok' || o.by !== r) { res.push(o); continue; }
      for (const k of Model.receptionKids(W, S, c, r, o, recv, T0)) { k.p *= o.p; res.push(k); }
    }
    return res;
  };
  Model.receptionKids = function (W, S, c, r, o, recv, T0) {
    const m = W.m, tc = W.team[r], ot = 1 - tc;
    const sx0 = o.x, sy0 = o.y;
    const ex2 = Float64Array.from(S.ex), ey2 = Float64Array.from(S.ey);
    ex2[r] = sx0; ey2[r] = sy0;
    const via = { x: sx0, y: sy0, r, kind: recv.type };
    const dl = Math.hypot(sx0 - S.sx[c], sy0 - S.sy[c]) || 1;
    const dirx = (sx0 - S.sx[c]) / dl, diry = (sy0 - S.sy[c]) / dl;
    const plain = () => [Object.assign({}, o, { p: 1 })];
    const nearOpp = (x, y, skip) => {
      let bd = 1e9, bi = -1;
      for (let d = 0; d < W.n; d++) {
        if (W.team[d] !== ot || W.down[d] || (skip && skip.has(d))) continue;
        const dd = Math.hypot(ex2[d] - x, ey2[d] - y);
        if (dd < bd) { bd = dd; bi = d; }
      }
      return { d: bi, dist: bd };
    };
    const tk = W.skill[ot].tackle;
    const type = recv.type;
    if (type === 'touch' || type === 'flick' || (type === 'dummy' && recv.to == null)) {
      const Rm = m.dribR * (type === 'dummy' ? 0.9 : 0.6);
      let dx = recv.dx || 0, dy = recv.dy || 0;
      if (type === 'dummy') { const L = M.clamp(Math.hypot(dx, dy), 1, Rm); dx = dirx * L; dy = diry * L; }
      const l = Math.hypot(dx, dy);
      if (l < 0.3) return plain();
      if (l > Rm) { dx *= Rm / l; dy *= Rm / l; }
      const tx = M.clamp(sx0 + dx, 0.5, W.L - 0.5), ty = M.clamp(sy0 + dy, 0.5, W.Wd - 0.5);
      // переброс и пропуск «выключают» ближнего к приёмщику соперника
      const beaten = new Set();
      if (type !== 'touch') { const n0 = nearOpp(sx0, sy0); if (n0.d >= 0 && n0.dist < m.pressR * 1.3) beaten.add(n0.d); }
      const nT = nearOpp(tx, ty, beaten);
      let seg = 1e9;
      for (let d = 0; d < W.n; d++) {
        if (W.team[d] !== ot || W.down[d] || beaten.has(d)) continue;
        seg = Math.min(seg, M.segDist(ex2[d], ey2[d], sx0, sy0, tx, ty).d);
      }
      let pf = type === 'touch' ? 0.05 : type === 'flick' ? 0.22 : 0.1;
      if (type === 'flick' && !beaten.size) pf += 0.12; // перебрасывать некого
      pf += (T0.loft ? 0.1 : 0) + (T0.ctrl || 0) * 0.5;
      pf += 0.3 * tk * Math.exp(-nT.dist / m.tackleR) + 0.18 * tk * Math.exp(-seg / m.tackleR);
      pf = M.clamp(pf, 0.04, 0.8);
      const kids = [{ k: 'ok', by: r, x: tx, y: ty, p: 1 - pf, via }];
      const win = nT.d >= 0 && nT.dist < m.pressR ? nT.d : (beaten.size ? [...beaten][0] : -1);
      if (win >= 0) {
        kids.push({ k: 'int', by: win, x: tx, y: ty, p: pf * 0.6, via, recvFail: type });
        kids.push({ k: 'loose', x: (sx0 + tx) / 2, y: (sy0 + ty) / 2, spread: 1.2, p: pf * 0.4, via, recvFail: type });
      } else kids.push({ k: 'loose', x: sx0 + dx * 0.7, y: sy0 + dy * 0.7, spread: 1.2, p: pf, via, recvFail: type });
      return kids;
    }
    if ((type === 'onetouch' || type === 'dummy') && recv.to != null && recv.to !== r && W.team[recv.to] === tc) {
      const k = recv.to;
      let saved = null;
      if (type === 'dummy') {
        // пропустить можно только по ходу мяча
        const vx = ex2[k] - sx0, vy = ey2[k] - sy0, vl = Math.hypot(vx, vy) || 1;
        if ((vx * dirx + vy * diry) / vl < 0.55) return plain();
        const n0 = nearOpp(sx0, sy0);
        if (n0.d >= 0 && n0.dist < m.pressR * 1.3) { saved = [n0.d, W.down[n0.d]]; W.down[n0.d] = 1; }
      }
      const S2 = { sx: ex2, sy: ey2, ex: ex2, ey: ey2 };
      let outs2;
      try { outs2 = Model.passProbs(W, S2, r, ex2[k], ey2[k], type === 'onetouch' ? 'first' : 'dummy', k, { offside: true }); } finally { if (saved) W.down[saved[0]] = saved[1]; }
      return outs2.map((x) => Object.assign(x, { via, miss: undefined }));
    }
    return plain();
  };

  // ------------------------------------------------------------ dribble model
  Model.dribbleProbs = function (W, S, c, typeKey) {
    const m = W.m, DT = FC.DRIBBLE_TYPES[typeKey || 'carry'], tc = W.team[c], ot = 1 - tc;
    const { sx, sy, ex, ey } = S;
    const mvx = ex[c] - sx[c], mvy = ey[c] - sy[c], ml = Math.hypot(mvx, mvy);
    const moving = ml > 0.3, dirx = moving ? mvx / ml : 0, diry = moving ? mvy / ml : 0;
    const list = [];
    for (let d = 0; d < W.n; d++) {
      if (W.team[d] !== ot || W.down[d]) continue;
      // защитник по ходу действия подстраивается под дриблёра (react)
      const react = 0.3 * m.moveR;
      let best = 1e9, bs = 0, bcx = 0, bcy = 0;
      for (let k = 0; k <= 10; k++) {
        const s = k / 10;
        const cx = sx[c] + mvx * s, cy = sy[c] + mvy * s;
        const dx = sx[d] + (ex[d] - sx[d]) * s, dy = sy[d] + (ey[d] - sy[d]) * s;
        const dd = Math.hypot(cx - dx, cy - dy) - react * s;
        if (dd < best) { best = dd; bs = s; bcx = cx; bcy = cy; }
      }
      const slide = !!W.slide[d];
      const tr = m.tackleR * (slide ? 1.75 : 1) * W.skill[ot].tackle;
      let p = 0.8 * M.sig((tr - best) / 0.38);
      let behind = false;
      if (moving) {
        const dx = sx[d] + (ex[d] - sx[d]) * bs - bcx, dy = sy[d] + (ey[d] - sy[d]) * bs - bcy;
        const dl = Math.hypot(dx, dy) || 1;
        const cs = (dx * dirx + dy * diry) / dl;
        if (cs < -0.3) { behind = true; p *= 0.6; } else if (cs < 0.3) p *= 0.88;
      }
      if (slide) p = Math.min(0.95, p * 1.15);
      if (p > 0.004) list.push({ d, p, s: bs, behind, slide, x: bcx, y: bcy });
    }
    list.sort((a, b) => a.s - b.s);
    const out = []; let rem = 1, first = true;
    for (const it of list) {
      const p = Math.min(0.95, it.p * (first ? DT.first : 1) * DT.tackle);
      first = false;
      const pi = rem * p;
      const fs = W.rules === 'fifa' ? (it.slide ? (it.behind ? 0.6 : 0.22) : (it.behind ? 0.25 : 0.05)) : 0;
      if (fs > 0) out.push({ k: 'foul', p: pi * fs, by: it.d, x: it.x, y: it.y });
      out.push({ k: 'tkl', p: pi * (1 - fs), by: it.d, x: it.x, y: it.y, s: it.s });
      rem -= pi;
    }
    const pr = Model.pressure(W, ex, ey, ex[c], ey[c], ot);
    const pt = Math.min(0.3, 0.035 * pr * (DT.knock ? 2.4 : 1) + (DT.knock ? 0.03 : 0));
    const lx = ex[c] + dirx * (DT.knock ? 2.5 : 1.5), ly = ey[c] + diry * (DT.knock ? 2.5 : 1.5);
    if (pt > 0) { out.push({ k: 'loose', p: rem * pt, x: lx, y: ly, spread: 1.2 }); rem -= rem * pt; }
    out.push({ k: 'keep', p: rem });
    return out;
  };

  // ------------------------------------------------------------ shot model
  Model.shotProbs = function (W, S, c, aimYw, typeKey) {
    const m = W.m, T = FC.SHOT_TYPES[typeKey], tc = W.team[c], ot = 1 - tc;
    const { sx, sy, ex, ey } = S;
    const L = W.L, Wd = W.Wd;
    const s0x = fx(W, tc, sx[c]), s0y = fy(W, tc, sy[c]);
    const aimY = fy(W, tc, aimYw);
    const ts = 0.15;
    const out = []; let rem = 1;
    // ближайший соперник (для финта)
    let nearest = -1, nd = 1e9;
    for (let d = 0; d < W.n; d++) {
      if (W.team[d] !== ot || W.down[d]) continue;
      const dd = Math.hypot(sx[d] - sx[c], sy[d] - sy[c]);
      if (dd < nd) { nd = dd; nearest = d; }
    }
    let pressure = Model.pressure(W, sx, sy, sx[c], sy[c], ot);
    if (T.feint && nearest >= 0) {
      const pf = M.clamp(0.05 + 0.3 * Math.exp(-nd / m.pressR), 0.05, 0.4);
      out.push({ k: 'lost', p: pf, by: nearest, x: sx[c], y: sy[c] });
      rem -= pf;
      pressure = Math.max(0, pressure - 0.65 * Math.exp(-nd / m.pressR));
    }
    // блоки
    const gki = W.gkIdx[ot];
    const uMax = gki >= 0 ? 0.86 : 0.985;
    const blocks = [];
    for (let d = 0; d < W.n; d++) {
      if (W.team[d] !== ot || W.down[d] || d === gki) continue;
      const dxw = sx[d] + (ex[d] - sx[d]) * ts, dyw = sy[d] + (ey[d] - sy[d]) * ts;
      const dfx = fx(W, tc, dxw), dfy = fy(W, tc, dyw);
      const sd = M.segDist(dfx, dfy, s0x, s0y, L, aimY);
      if (sd.u < 0.02 || sd.u > uMax) continue;
      if (T.chip && sd.u > 0.15) continue;
      let p = 0.9 * M.sig((1.0 - sd.d) / 0.28) * T.block * W.skill[ot].intercept;
      if (T.feint && d === nearest) p *= 0.3;
      if (p > 0.004) blocks.push({ d, p, u: sd.u, x: dxw, y: dyw });
    }
    blocks.sort((a, b) => a.u - b.u);
    for (const b of blocks) {
      const pi = rem * b.p;
      // мяч отскакивает к бьющему
      const bx = b.x + (sx[c] - b.x) * 0.2, by = b.y + (sy[c] - b.y) * 0.2;
      out.push({ k: 'block', p: pi, by: b.d, x: bx, y: by });
      rem -= pi;
    }
    let gkx = null, gky = null, gkSkill = 1;
    if (gki >= 0) {
      gkx = fx(W, tc, sx[gki] + (ex[gki] - sx[gki]) * ts);
      gky = fy(W, tc, sy[gki] + (ey[gki] - sy[gki]) * ts);
      gkSkill = W.skill[ot].gk;
    }
    const core = Model.shotCore(m, L, Wd, s0x, s0y, gkx, gky, gkSkill, T, aimY, pressure, W.skill[tc].shot);
    let dMax = m.shotMax * (T.maxK || 1);
    let rangePen = core.d > dMax ? Math.exp(-(core.d - dMax) / 4) : 1;
    const pOn = core.pOn * rangePen;
    const pGoal = rem * pOn * (1 - core.pSave);
    const pSv = rem * pOn * core.pSave;
    const pMiss = Math.max(0, rem - pGoal - pSv);
    out.push({ k: 'goal', p: pGoal });
    if (pSv > 0) {
      const gx = gki >= 0 ? sx[gki] : (tc === 0 ? L : 0);
      out.push({ k: 'held', p: pSv * 0.7, by: gki });
      const goalX = tc === 0 ? L : 0, toward = tc === 0 ? -1 : 1;
      const side = aimYw > Wd / 2 ? 1 : -1;
      out.push({ k: 'parry', p: pSv * 0.3, x: goalX + toward * (1.5 + m.L * 0.02), y: M.clamp(Wd / 2 + side * (m.goalW / 2 + 1.5 + m.L * 0.03), 1, Wd - 1), spread: 2.5 });
    }
    if (pMiss > 0) out.push({ k: 'miss', p: pMiss, y: aimYw });
    out.meta = Object.assign({ tc }, core.geo);
    return out;
  };

  // ------------------------------------------------------------ loose ball model
  Model.arrival = function (sx, sy, ex, ey, bx, by, R) {
    const d0x = sx - bx, d0y = sy - by;
    const C = d0x * d0x + d0y * d0y - R * R;
    if (C <= 0) return 0;
    const vx = ex - sx, vy = ey - sy;
    const A = vx * vx + vy * vy;
    if (A < 1e-9) return Infinity;
    const B = 2 * (d0x * vx + d0y * vy);
    const disc = B * B - 4 * A * C;
    if (disc < 0) return Infinity;
    const s = (-B - Math.sqrt(disc)) / (2 * A);
    return s >= 0 && s <= 1 ? s : Infinity;
  };
  Model.looseProbs = function (W, S, bx, by) {
    const { sx, sy, ex, ey } = S;
    const arr = [];
    for (let i = 0; i < W.n; i++) {
      let R = W.m.ctrlR;
      if (W.gk[i] && Model.inOwnBox(W, W.team[i], bx, by)) R *= 1.5;
      const a = Model.arrival(sx[i], sy[i], ex[i], ey[i], bx, by, R);
      if (a < Infinity) arr.push({ i, a });
    }
    if (!arr.length) return [{ k: 'none', p: 1 }];
    arr.sort((p, q) => p.a - q.a);
    const f = arr[0];
    const s = arr.find((q) => W.team[q.i] !== W.team[f.i]);
    if (s && s.a - f.a < 0.15) {
      const pf = 0.5 + (s.a - f.a) / 0.3;
      return [{ k: 'gain', by: f.i, p: pf }, { k: 'gain', by: s.i, p: 1 - pf }];
    }
    return [{ k: 'gain', by: f.i, p: 1 }];
  };
})(typeof window !== 'undefined' ? window : globalThis);

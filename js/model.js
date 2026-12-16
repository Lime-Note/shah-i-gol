/* MatchLab — вероятностные модели: угроза (xT), удары (xG), пасы, дриблинг, борьба за ничейный мяч.
   Одни и те же функции используют и симуляция (бросает кубик), и оценщик ходов (берёт матожидание) —
   поэтому оценка хода зависит от качества решения, а не от того, повезло или нет. */
(function (G) {
  'use strict';
  const FC = G.FC; const M = FC.M;
  const Model = FC.Model = {};

  // Stable ties: the first equally strong outcome wins, for both teams.
  // Обычные исходы решаются без кубика: побеждает сторона с большим весом.
  // Исключение — наборы с пометкой chance (единоборство 50/50 в дриблинге): там бросается
  // честный кубик rng. Исход с полем then — первый этап (например, обвёл и бьёт): после него
  // решается вложенный набор.
  const SUCCESS = new Set(['goal','ok','keep','foul','free']);
  function decideFixed(outs) {
    // Resolve success versus failure before choosing a concrete defender or rebound.
    // Otherwise splitting a 60% defence between three players incorrectly loses to a 40% goal.
    const hasContest = outs.some(o => SUCCESS.has(o.k));
    let candidates=outs;
    if(hasContest){
      const good=outs.filter(o=>SUCCESS.has(o.k)),bad=outs.filter(o=>!SUCCESS.has(o.k));
      const total=a=>a.reduce((s,o)=>s+o.p,0);
      candidates=bad.length && total(bad)>=total(good) ? bad : good;
    }
    let best = candidates[0];
    for (const o of candidates) if (o.p > best.p) best = o;
    return best;
  }
  function decideChance(outs, rng) {
    const tot = outs.reduce((s, o) => s + Math.max(0, o.p), 0) || 1;
    if (rng) {
      let r = rng() * tot;
      for (const o of outs) { r -= Math.max(0, o.p); if (r < 0) return o; }
      return outs[outs.length - 1];
    }
    // без кубика — самый вероятный исход; при равенстве выигрывает защита
    let best = outs[0];
    for (const o of outs) if (o.p > best.p + 1e-9 || (Math.abs(o.p - best.p) <= 1e-9 && SUCCESS.has(best.k) && !SUCCESS.has(o.k))) best = o;
    return best;
  }
  Model.decide = function (outs, rng) {
    if (!outs.length) throw new Error('No action outcomes');
    const o = outs.chance ? decideChance(outs, rng) : decideFixed(outs);
    return o.then ? Model.decide(o.then, rng) : o;
  };
  // Все возможные итоговые исходы с вероятностями — для оценки хода по матожиданию.
  // Без кубика это один исход (как его выберет decide), с кубиком — каждая ветка со своим весом.
  Model.leaves = function (outs) {
    if (!outs.chance) {
      const o = decideFixed(outs);
      return o.then ? Model.leaves(o.then) : [{ o, p: 1 }];
    }
    const tot = outs.reduce((s, o) => s + Math.max(0, o.p), 0) || 1, res = [];
    for (const o of outs) {
      if (!(o.p > 0)) continue;
      const w = o.p / tot;
      if (o.then) for (const l of Model.leaves(o.then)) res.push({ o: l.o, p: w * l.p });
      else res.push({ o, p: w });
    }
    return res;
  };
  // Множитель разброса удара по линии игрока: нападающие бьют точнее всех, вратарь — хуже всех.
  Model.shotAcc = (W, c) => ((FC.LINE_SKILLS && FC.LINE_SKILLS[W.line[c]]) || { acc: 1 }).acc;
  // Финт: ближайший соперник в радиусе двух зон прессинга «покупается» — стоит весь ход и не мешает.
  Model.feintVictim = function (W, S, c) {
    const ot = 1 - W.team[c], lim = W.m.pressR * 2;
    let v = -1, bd = lim;
    for (let d = 0; d < W.n; d++) {
      if (W.team[d] !== ot || W.down[d] || W.gk[d]) continue;
      const dd = Math.hypot(S.sx[d] - S.sx[c], S.sy[d] - S.sy[c]);
      if (dd <= bd) { bd = dd; v = d; }
    }
    return v;
  };

  const fx = Model.fx = (W, t, x) => (t === 0 ? x : W.L - x);
  const fy = Model.fy = (W, t, y) => (t === 0 ? y : W.Wd - y);

  Model.makeWorld = function (match) {
    const m = match.m, n = match.players.length;
    const W = {
      m, rules: match.rules, n, L: m.L, Wd: m.W,
      team: new Int8Array(n), gk: new Uint8Array(n), slot: [], line: [], role: [], num: [],
      slide: new Uint8Array(n), dive: new Uint8Array(n), down: new Uint8Array(n), skill: [match.skill[0], match.skill[1]], gkIdx: [-1, -1],
      hands: match.ball?.hands ? match.ball.owner : -1, stunned: new Uint8Array(n),
      bought: -1, assumeSlide: -1, poke: new Uint8Array(n), air: new Uint8Array(n)
    };
    match.players.forEach((p, i) => {
      W.team[i] = p.team; W.gk[i] = p.gk ? 1 : 0; W.slot[i] = p.slot; W.role[i] = p.role;
      W.line[i] = FC.ROLES[p.role].line; W.stunned[i] = p.stunned ? 1 : 0; W.down[i] = p.down ? 1 : 0; W.num[i] = p.num;
      if (p.gk) W.gkIdx[p.team] = i;
    });
    W.cd = match.players.map((p) => p.cd || null);
    W.cupGk = match.cupS ? match.cupS.gk.slice() : null; // турнир: сколько пасов на своего вратаря уже было в этой атаке
    W.grid = Model.grids(m);
    return FC.Tactics ? FC.Tactics.decorateWorld(match,W) : W;
  };

  // ------------------------------------------------------------ geometry helpers
  Model.inOwnBox = function (W, t, x, y) {
    const m = W.m; if (!m.boxD) return false;
    const xf = fx(W, t, x); // frame of t: own goal at x=0
    return xf <= m.boxD && Math.abs(y - W.Wd / 2) <= m.boxW / 2;
  };
  Model.moveFactor = (W, i) => W.stunned[i] ? FC.DRIBBLE_TYPES.longFeint.recovery : W.down[i] ? 0.35 : 1;
  Model.keeperHands = (W, i, x, y) => W.hands === i && !!W.gk[i] && Model.inOwnBox(W, W.team[i], x, y);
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
  // opt: { dive — вратарь уже в прыжке (стоит в точке прыжка и не может перестроиться),
  //        feint — удар с финтом (вратарь «покупается») }.
  Model.shotCore = function (m, L, Wd, sx, sy, gkx, gky, gkSkill, T, aimY, pressure, shotSkill, opt) {
    opt = opt || {};
    const gx = L, half = m.goalW / 2, cy = Wd / 2, rb = 0.11;
    const y1 = cy - half + rb, y2 = cy + half - rb;
    const d = Math.hypot(gx - sx, aimY - sy);
    const ang = Math.abs(Math.atan2(sy - cy, Math.max(0.1, gx - sx)));
    let sig = T.sig * shotSkill * m.sigMult * (1 + 0.9 * Math.min(1.5, pressure) * (T.press || 1)) * (1 + Math.max(0, d - 18) / 55);
    if (T.wide && ang > 0.6) sig *= 0.78;
    // угловая модель: чем острее угол, тем уже «видимые» ворота
    const dx = Math.max(0.05, gx - sx);
    const a1 = Math.atan2(y1 - sy, dx), a2 = Math.atan2(y2 - sy, dx), aa = Math.atan2(aimY - sy, dx);
    const sA = Math.max(0.004, sig);
    // Удар с лёта даже вблизи может пройти мимо.
    const sure = T !== FC.SHOT_TYPES.volley && Math.hypot(gx - sx, cy - sy) <= (m.sureD || 0);
    const pLat = sure ? 1 : Math.max(0, M.Phi((a2 - aa) / sA) - M.Phi((a1 - aa) / sA));
    const pHigh = sure ? 0 : Math.min(0.5, (T.high || 0) * (0.5 + d / 20));
    const pOn = pLat * (1 - pHigh);
    const geo = { sA, aa, a1, a2, dx, sy, pLat, pHigh, sure };
    if (gkx === null) return { pOn, pSave: 0, d, geo };
    // С лёта: 50/50 в зоне досягаемости. Удар ближе к корпусу ловить легче.
    if (T === FC.SHOT_TYPES.volley) {
      const gap = M.segDist(gkx,gky,sx,sy,gx,M.clamp(aimY,y1,y2)).d;
      const reach = (opt.dive ? FC.SHOTCAL.base * 1.1 * FC.gkScale(m) : m.gkDive) * gkSkill;
      const pSave = gap > reach ? 0 : .5 + .3 * Math.max(0, 1 - gap / Math.max(.01, reach * .6));
      return { pOn, pSave, d, geo };
    }
    const save = (yh) => {
      const kG = FC.gkScale(m);
      if (opt.dive) {
        // вратарь уже лежит в точке прыжка: дотянется только рукой. Финт против прыжка — верный гол.
        if (opt.feint) return 0;
        const Rd = FC.SHOTCAL.base * 1.1 * kG * gkSkill;
        const sd0 = M.segDist(gkx, gky, sx, sy, gx, yh);
        return FC.SHOTCAL.cap * M.sig((Rd - sd0.d) / (FC.SHOTCAL.soft * kG));
      }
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
      // игроки на линии удара закрывают обзор вратарю; сильный удар издалека «вихляет»
      const scr = Math.min(2, opt.screen || 0), far = M.clamp((d - 14) / 12, 0, 1) * (T.v >= 24 ? 1 : 0.5);
      const react = C.react + (T.gkReact || 0) + (opt.feint ? 0.1 : 0) + 0.06 * scr;
      const R = Math.min(C.maxR * kG, (C.base + C.dive * Math.max(0, tq - react)) * kG) * (T.gkReach || 1) * (opt.feint ? 0.8 : 1) * (1 - 0.15 * far) * (1 - 0.07 * scr) * gkSkill;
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
  // from — точка удара, если игрок сначала ведёт мяч и бьёт в конце хода.
  Model.shotPreview = function (W, px, py, c, aimYw, typeKey, from) {
    const m = W.m, T = FC.SHOT_TYPES[typeKey], tc = W.team[c], ot = 1 - tc;
    const ox = from ? from.x : px[c], oy = from ? from.y : py[c];
    const s0x = fx(W, tc, ox), s0y = fy(W, tc, oy);
    let pressure = Model.pressure(W, px, py, ox, oy, ot);
    if (T.feint) {
      let nd = 1e9;
      for (let d = 0; d < W.n; d++) if (W.team[d] === ot) nd = Math.min(nd, Math.hypot(px[d] - ox, py[d] - oy));
      pressure = Math.max(0, pressure - 0.65 * Math.exp(-nd / m.pressR));
    }
    const core = Model.shotCore(m, W.L, W.Wd, s0x, s0y, null, null, 1, T, fy(W, tc, aimYw), pressure, W.skill[tc].shot * Model.shotAcc(W, c));
    const dMax = m.shotMax * (T.maxK || 1);
    const rangePen = core.d > dMax ? Math.exp(-(core.d - dMax) / 4) : 1;
    const g = core.geo;
    // точки на линии ворот (в мировых координатах) для углов aa + k·σ
    const at = (k) => (g.sure ? fy(W, tc, M.clamp(g.sy + Math.tan(g.aa + k * g.sA) * g.dx, W.Wd / 2 - m.goalW / 2, W.Wd / 2 + m.goalW / 2)) : fy(W, tc, g.sy + Math.tan(g.aa + k * g.sA) * g.dx));
    return { pOn: core.pOn * rangePen, pHigh: g.pHigh, at, goalX: tc === 0 ? W.L : 0, far: rangePen < 1, sure: g.sure, x0: ox, y0: oy };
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
    const depth = M.clamp(0.8 + 0.07 * d, 0.8, 3.5) * FC.gkScale(m);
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
  // Поперечный сдвиг середины дуги относительно прямого паса.
  // Ограничиваем всю параболу у бортов, включая участки между отсчётами.
  Model.passBow = function(m,x,y,tx,ty,bend) {
    if (!Number.isFinite(bend) || !bend) return null;
    const dx=tx-x, dy=ty-y, k=M.clamp(bend,-.28,.28);
    const bx=-dy*k, by=dx*k;
    const bound=(a,b,L,h)=>{
      if (!h) return 1;
      const p=h>0?L-a:a, q=h>0?L-b:b;
      return (Math.sqrt(Math.max(0,p))+Math.sqrt(Math.max(0,q)))**2/(4*Math.abs(h));
    };
    const f=Math.min(1,bound(x,tx,m.L,bx),bound(y,ty,m.W,by));
    return {x:bx*f,y:by*f,bend:k*f};
  };
  Model.passProbs = function (W, S, c, qx, qy, typeKey, r, opt) {
    return Model.withSpeeds(W, S, c, 'carry', () => passProbs(W, S, c, qx, qy, typeKey, r, opt));
  };
  function passProbs(W, S, c, qx, qy, typeKey, r, opt) {
    const m = W.m, T = FC.PASS_TYPES[typeKey], tc = W.team[c], ot = 1 - tc;
    const sk = W.skill[tc], osk = W.skill[ot];
    const { sx, sy, ex, ey } = S;
    const out = [];
    let rem = 1;
    const px0 = sx[c], py0 = sy[c];
    const D = Math.hypot(qx - px0, qy - py0);
    const bow = typeKey === 'ground' && Model.passBow(m,px0,py0,qx,qy,opt?.bend);
    // пас после ведения уходит позже: в момент opt.t0
    const t0 = Math.max(T.t0 || 0, (opt && opt.t0) || 0);
    // финт: «купившийся» соперник (W.bought) стоит на месте и в розыгрыше не участвует
    const fooled = T.feint ? W.bought : -1;
    const out_ = (d) => W.team[d] !== ot || W.down[d] || d === fooled;
    let pressure = Model.pressure(W, sx, sy, px0, py0, ot);
    if (fooled >= 0) pressure = Math.max(0, pressure - Math.exp(-Math.hypot(sx[fooled] - px0, sy[fooled] - py0) / m.pressR));
    const off = !!(opt && opt.offside) && r >= 0 && Model.isOffside(W, sx, sy, r, px0, py0);
    let sigma = 0.25 + D * T.sig * sk.pass * (1 + 0.7 * pressure);
    if (T.backheel && opt && opt.notBack) sigma *= 1.8;
    const maxR = FC.passRange(m, T);
    if (D > maxR) sigma *= 1 + (D - maxR) / 6;
    // приёмщик подстраивается под мяч, пока тот летит
    const Rc = m.ctrlR * (1 - (T.ctrl || 0)) + (T.loft ? 0.08 : 0.04) * D;
    const pAcc = 1 - Math.exp(-(Rc * Rc) / (2 * sigma * sigma));

    // перехваты по линии паса
    const K = T.loft ? 9 : M.clamp(Math.ceil(D / m.reach)*(bow ? 2 : 1), 9, 128), list = [];
    for (let d = 0; d < W.n; d++) {
      if (out_(d)) continue;
      if (d === r) continue;
      let best = 1e9, bu = 0, bxp = 0, byp = 0;
      const isk = osk.intercept;
      for (let k = 0; k < K; k++) {
        if (T.close && k > 0) break;
        const u = T.close ? 0 : (k + 0.5) / K;
        if (T.loft && u > (T.lowU || 0.16)) break;
        if (!T.loft && u > 0.93) break;
        const s = t0 + (1 - t0) * u;
        const arc = 4*u*(1-u);
        const bx = px0 + (qx-px0)*u + (bow ? bow.x*arc : 0);
        const by = py0 + (qy-py0)*u + (bow ? bow.y*arc : 0);
        const [dx, dy] = Model.posAt(S, d, s);
        if (T.close && Math.hypot(bx-dx, by-dy) > T.close) continue;
        if (!T.loft && Math.hypot(ex[d]-qx,ey[d]-qy) <= m.ctrlR && (1-u)*D <= m.ctrlR) continue;
        if (W.gk[d] && Math.hypot(bx - dx, by - dy) > m.ctrlR) continue;
        const reach = (m.reach + (T.loft ? .2 : 0)) * isk * (!T.loft && W.air[d] ? FC.AIR.ground : 1);
        const mg = Math.hypot(bx - dx, by - dy) - reach;
        if (mg > 0) continue;
        if (mg < best) { best = mg; bu = u; bxp = bx; byp = by; }
      }
      const p = 0.95 * M.sig(-best / 0.45);
      if (p > 0.004) list.push({ d, p, u: bu, x: bxp, y: byp });
    }
    list.sort((a, b) => a.u - b.u);
    for (const it of list) {
      const pi = rem * it.p;
      out.push({ k: 'int', p: pi, by: it.d, x: it.x, y: it.y, s: t0 + (1-t0)*it.u, passU: it.u });
      rem -= pi;
    }
    if (rem <= 1e-6) return out;
    if (off) { out.push({ k: 'off', p: rem, by: r, x: sx[r], y: sy[r] }); return out; }

    // приём в точке q
    const gap = r >= 0 ? Math.hypot(ex[r] - qx, ey[r] - qy) : 9;
    let dq = 1e9, dqi = -1;
    for (let d = 0; d < W.n; d++) {
      if (out_(d)) continue;
      const distance = Math.hypot(ex[d] - qx, ey[d] - qy);
      if (T.close && distance > T.close) continue;
      const dd = distance - (T.loft && W.air[d] && !W.gk[d] ? FC.AIR.reach : 0);
      if (dd > m.ctrlR) continue;
      if (dd < dq) { dq = dd; dqi = d; }
    }
    // До навеса нужно дойти по траектории хода. Второго рывка к точке приёма нет.
    const gki = W.gkIdx[ot];
    if (T.loft && gki >= 0 && !out_(gki) && Model.inOwnBox(W, ot, qx, qy)) {
      const gd = Math.hypot(ex[gki] - qx, ey[gki] - qy);
      const reach = T.close || m.ctrlR * (W.dive[gki] ? 1.5 : 1);
      const pc = gd > reach ? 0 : rem * Math.min(0.95, 0.85 * (T.gkClaim || 1) * osk.gk) * M.sig((reach - gd) / 0.35);
      if (pc > 0.002) { out.push({ k: 'int', p: pc, by: gki, x: qx, y: qy }); rem -= pc; }
    }
    // Прыжок на приёме разрешается до обычного подбора и до удара головой.
    // Сравниваем только концы стрелок, не переносим защитника в точку подачи.
    let airWinner = -1;
    if (T.loft) {
      const radius = Math.min(FC.AIR.priority, T.close ?? Infinity);
      let nearest = Infinity, first = Infinity;
      for (let i=0; i<W.n; i++) {
        if (!W.air[i] || W.gk[i] || W.down[i] || i === c || i === fooled) continue;
        if (W.team[i] === tc && !opt?.free && i !== r) continue;
        const dist = Math.hypot(ex[i]-qx,ey[i]-qy);
        if (dist > radius) continue;
        const time = Model.runTime(S,i);
        if (dist < nearest-1e-8 || (Math.abs(dist-nearest)<1e-8 &&
            (time < first-1e-8 || (Math.abs(time-first)<1e-8 && W.team[i] === ot)))) {
          nearest=dist; first=time; airWinner=i;
        }
      }
      if (airWinner >= 0 && (W.team[airWinner] === ot || opt?.free)) {
        const defensive = W.team[airWinner] === ot;
        out.push({k: defensive ? 'int' : 'ok', p:rem*pAcc, by:airWinner, air:true,
          x: defensive ? qx : ex[airWinner], y: defensive ? qy : ey[airWinner]});
        out.push({k:'loose',p:rem*(1-pAcc),x:qx,y:qy,spread:Math.max(1.5,sigma)});
        out.meta = {sigma,Rc,pAcc};
        return out;
      }
    }
    if (opt && opt.free) {
      // пас дальше круга партнёра: мяч ложится в точку, и его забирает тот, кто окажется ближе всех
      out.push({ k: 'free', close: T.close, p: rem * pAcc, x: qx, y: qy });
      const l = D > 0.1 ? Math.min(3, 0.6 * sigma) / D : 0;
      out.push({ k: 'loose', p: rem * (1 - pAcc), x: qx + (qx - px0) * l, y: qy + (qy - py0) * l, spread: Math.max(1.5, sigma) });
      out.meta = { sigma, Rc, pAcc };
      return out;
    }
    const reachable = M.sig((m.ctrlR * 1.3 + (T.loft && r >= 0 && W.air[r] ? FC.AIR.reach : 0) - gap) / 0.7);
    let pWin = T.loft ? M.sig((dq - gap - 0.2) / 1.0) : M.sig((dq - gap - 0.4) / 0.7);
    // навес под удар головой: кто выиграет верх, решает кубик при приёме (receptionKids), а не «кто ближе»
    if (airWinner >= 0 || (T.loft && opt?.aerial)) pWin = 1;
    else if (r >= 0 && gap <= m.ctrlR && dq <= m.ctrlR && !(T.loft && W.air[dqi])) {
      // A runner who reaches the receiving spot first gets the first touch.
      const receiver = Model.ballTime(W,S,r,qx,qy,m.ctrlR);
      let earliest = receiver;
      for (let d=0; d<W.n; d++) {
        if (out_(d) || Math.hypot(ex[d]-qx,ey[d]-qy) > (T.close || m.ctrlR)) continue;
        const t = Model.ballTime(W,S,d,qx,qy,m.ctrlR);
        if (t < earliest - 1e-8) { earliest=t; dqi=d; }
      }
      if (earliest < receiver) pWin=0;
      else if (dqi >= 0 && receiver + 1e-8 < Model.ballTime(W,S,dqi,qx,qy,m.ctrlR)) pWin=1;
    }
    pWin *= reachable;
    const qPress = dqi >= 0 ? Math.exp(-dq / m.pressR) : 0;
    const pCtrl = 1 - (T.ctrl || 0) * 0.6 * Math.min(1, qPress + 0.3);
    const pOk = rem * pAcc * pWin * pCtrl;
    const pLost = rem * pAcc * (1 - pWin) * (reachable > 0.5 ? 1 : reachable * 2);
    const pLoose = Math.max(0, rem - pOk - pLost);
    const dirx = D > 0.1 ? (qx - px0) / D : 1, diry = D > 0.1 ? (qy - py0) / D : 0;
    if (pOk > 0) out.push({ k: 'ok', p: pOk, by: r, x: qx, y: qy, air: airWinner >= 0 });
    if (pLost > 0 && dqi >= 0) out.push({ k: 'int', p: pLost, by: dqi, x: qx, y: qy, air: !!(T.loft && W.air[dqi]) });
    else if (pLost > 0) out.push({ k: 'loose', p: pLost, x: qx, y: qy, spread: 1 });
    if (pLoose > 0) out.push({ k: 'loose', p: pLoose, x: qx + dirx * Math.min(3, 0.6 * sigma), y: qy + diry * Math.min(3, 0.6 * sigma), spread: Math.max(1.5, sigma), miss: { qx, qy, sigma, Rc, dirx, diry } });
    out.meta = { sigma, Rc, pAcc };
    return out;
  }

  // Превью паса для интерфейса: разброс (σ), радиус, в котором партнёр справится с мячом, и шанс точного паса.
  Model.passPreview = function (W, px, py, c, qx, qy, typeKey) {
    const m = W.m, T = FC.PASS_TYPES[typeKey], tc = W.team[c];
    const D = Math.hypot(qx - px[c], qy - py[c]);
    const pressure = Model.pressure(W, px, py, px[c], py[c], 1 - tc);
    let sigma = 0.25 + D * T.sig * W.skill[tc].pass * (1 + 0.7 * pressure);
    const maxR = FC.passRange(m, T);
    if (D > maxR) sigma *= 1 + (D - maxR) / 6;
    const Rc = m.ctrlR * (1 - (T.ctrl || 0)) + (T.loft ? 0.08 : 0.04) * D;
    return { sigma, Rc, pAcc: 1 - Math.exp(-(Rc * Rc) / (2 * sigma * sigma)) };
  };

  // Приём мяча: успешный пас на r превращается в исходы выбранного приёма (recv).
  Model.receptionExpand = function (W, S, c, outs, a, recv, recvOf) {
    const r = a.to;
    if (!recv || r == null || r < 0) return outs;
    const T0 = FC.PASS_TYPES[a.type];
    // Приём — отдельный этап: сначала решается сам пас, потом то, что адресат делает с мячом.
    // Рискованное продолжение (пас в одно касание, переброс) больше не «отменяет» точный первый пас.
    return outs.map((o) => (o.k === 'ok' && o.by === r ? Object.assign({}, o, { then: Model.receptionKids(W, S, c, r, o, recv, T0, recvOf, [c]) }) : o));
  };
  Model.receptionKids = function (W, S, c, r, o, recv, T0, recvOf, seen = [], route = []) {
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
      const win = nT.d >= 0 && nT.dist <= m.ctrlR ? nT.d : (beaten.size ? [...beaten][0] : -1);
      if (win >= 0) {
        kids.push({ k: 'int', by: win, x: tx, y: ty, p: pf * 0.6, via, recvFail: type });
        kids.push({ k: 'loose', x: (sx0 + tx) / 2, y: (sy0 + ty) / 2, spread: 1.2, p: pf * 0.4, via, recvFail: type });
      } else kids.push({ k: 'loose', x: sx0 + dx * 0.7, y: sy0 + dy * 0.7, spread: 1.2, p: pf, via, recvFail: type });
      return kids;
    }
    if (type === 'volley') {
      // удар сразу после приёма: на навес — головой, на пас низом — с лёта
      const kind = T0.loft ? 'header' : 'volley';
      via.shot = kind;
      // На момент удара с лёта защитники уже завершили движение к приёму.
      const S2 = kind === 'volley' ? {sx:ex2,sy:ey2,ex:ex2,ey:ey2}
        : { sx: Float64Array.from(S.sx), sy: Float64Array.from(S.sy), ex: ex2, ey: ey2 };
      S2.sx[r] = sx0; S2.sy[r] = sy0;
      const aimY = M.clamp(recv.aimY != null ? recv.aimY : W.Wd / 2, W.Wd / 2 - m.goalW / 2, W.Wd / 2 + m.goalW / 2);
      const shot = Model.shotProbs(W, S2, r, aimY, kind, { fromX: sx0, fromY: sy0, ts: T0.loft ? 0.7 : 0.6 });
      for (const x of shot) x.via = via;
      via.meta = shot.meta; via.aimY = aimY;
      // Приоритетный прыжок уже определил победителя. В остальных случаях
      // выбираем сильнейшего участника борьбы, даже если вратарь стоит ближе.
      const A = FC.AIR;
      let pf = 0, opponent = -1;
      if (kind === 'header' && !o.air) {
        for (let d=0; d<W.n; d++) {
          if (W.team[d] !== ot || W.down[d] || W.gk[d]) continue;
          const dist = Math.hypot(ex2[d]-sx0,ey2[d]-sy0);
          if (dist > (T0.close ?? (m.ctrlR + (W.air[d] ? A.reach : 0)))) continue;
          const effective = Math.max(0,dist - (W.air[d] ? A.reach : 0));
          const chance = A.duel * tk * Math.exp(-effective/(m.tackleR*A.duelR)) *
            (W.air[d] ? A.defK : 1) * (W.air[r] ? A.attK : 1);
          if (chance > pf) { pf=chance; opponent=d; }
        }
      } else if (kind !== 'header') {
        const n0 = nearOpp(sx0,sy0);
        if (n0.d >= 0 && !W.gk[n0.d] && n0.dist <= m.ctrlR) {
          opponent=n0.d;
          pf=.35*tk*Math.exp(-n0.dist/(m.tackleR*.8))*(W.air[opponent]?A.ground:1);
        }
      }
      pf=M.clamp(pf,0,.88);
      const kids = [Object.assign({}, o, { p: 1 - pf, via, then: shot })];
      if (pf > 0.01) { kids.push({ k: 'int', by: opponent, x: sx0, y: sy0, p: pf, via, recvFail: type, air: kind === 'header' }); kids.chance = true; }
      return kids;
    }
    const space = (type === 'onetouch' || type === 'onetouchHigh') && recv.to == null && Number.isFinite(recv.dx) && Number.isFinite(recv.dy);
    if (space || ((type === 'onetouch' || type === 'onetouchHigh' || type === 'dummy') && recv.to != null && recv.to !== r && W.team[recv.to] === tc)) {
      const k = space ? -1 : recv.to;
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
      // верхом — если так приказано или если и сам пришедший мяч был навесом
      const oneTouchType = type === 'onetouchHigh' || (type === 'onetouch' && T0 && T0.loft) ? 'firstLoft' : type === 'onetouch' ? 'first' : 'dummy';
      via.loft2 = oneTouchType === 'firstLoft';
      let tx = ex2[k], ty = ey2[k];
      if (space) {
        const dx = Number.isFinite(recv.qx) ? recv.qx - sx0 : recv.dx;
        const dy = Number.isFinite(recv.qy) ? recv.qy - sy0 : recv.dy;
        const distance = Math.hypot(dx, dy);
        if (distance < .3) return plain();
        const scale = Math.min(1, FC.passRange(m, FC.PASS_TYPES[oneTouchType]) / distance);
        tx = M.clamp(sx0 + dx * scale, 0, W.L);
        ty = M.clamp(sy0 + dy * scale, 0, W.Wd);
      }
      try { outs2 = Model.passProbs(W, S2, r, tx, ty, oneTouchType, k, { offside: true, free: space }); } finally { if (saved) W.down[saved[0]] = saved[1]; }
      // Only a completed pass can trigger another explicit one-touch instruction.
      // Consume every player's order once, even when a return pass closes a loop.
      const next = !space && recvOf && !seen.includes(k) ? recvOf(k) : null;
      const path = route.concat(via);
      return outs2.map(x => {
        const child = Object.assign({}, x, { via, route: path, miss: undefined });
        if (x.k === 'ok' && x.by === k && (next?.type === 'onetouch' || next?.type === 'onetouchHigh')) {
          child.then = Model.receptionKids(W, S2, r, k, child, next, FC.PASS_TYPES[oneTouchType], recvOf, seen.concat(r), path);
        }
        return child;
      });
    }
    return plain();
  };

  // ------------------------------------------------------------ dribble model
  // Ломаный путь: точка на доле s (0..1) длины ломаной P = [[x,y], ...].
  Model.alongPath = function (P, s) {
    let L = 0;
    for (let k = 1; k < P.length; k++) L += Math.hypot(P[k][0] - P[k - 1][0], P[k][1] - P[k - 1][1]);
    let rem = M.clamp(s, 0, 1) * L;
    for (let k = 1; k < P.length; k++) {
      const l = Math.hypot(P[k][0] - P[k - 1][0], P[k][1] - P[k - 1][1]);
      if (rem <= l || k === P.length - 1) { const f = l > 1e-9 ? Math.min(1, rem / l) : 1; return [P[k - 1][0] + (P[k][0] - P[k - 1][0]) * f, P[k - 1][1] + (P[k][1] - P[k - 1][1]) * f]; }
      rem -= l;
    }
    return [P[P.length - 1][0], P[P.length - 1][1]];
  };
  // Скорость. Каждый бежит с постоянной скоростью S.v[i] (метров за ход) и, добежав, стоит.
  // Кому бежать 2 м, тот будет на месте раньше того, кому бежать 3 м, и первым успеет к мячу.
  // Скорость равна радиусу хода: без мяча — moveR, с мячом — радиус ведения выбранного дриблинга.
  Model.speeds = function (W, c, dtype) {
    const v = new Float64Array(W.n);
    for (let i = 0; i < W.n; i++) v[i] = W.m.moveR * Model.moveFactor(W, i);
    if (c >= 0) v[c] = W.m.dribR * ((FC.DRIBBLE_TYPES[dtype] || FC.DRIBBLE_TYPES.carry).rK || 1) * Model.moveFactor(W, c);
    return v;
  };
  // Выполнить fn, пока у S есть скорости. Чужие скорости (из движка) не трогаем.
  Model.withSpeeds = function (W, S, c, dtype, fn) {
    if (S.v) return fn();
    S.v = Model.speeds(W, c, dtype);
    try { return fn(); } finally { delete S.v; }
  };
  const curvedPath = (S, i) => {
    const P = S.path && S.path[i];
    if (!P || P.length <= 2) return null;
    const e = P[P.length - 1];
    return Math.abs(e[0] - S.ex[i]) < 0.05 && Math.abs(e[1] - S.ey[i]) < 0.05 && Math.abs(P[0][0] - S.sx[i]) < 0.05 && Math.abs(P[0][1] - S.sy[i]) < 0.05 ? P : null;
  };
  Model.runLength = function (S, i) {
    const P = curvedPath(S, i);
    if (!P) return Math.hypot(S.ex[i] - S.sx[i], S.ey[i] - S.sy[i]);
    let L = 0;
    for (let k = 1; k < P.length; k++) L += Math.hypot(P[k][0] - P[k - 1][0], P[k][1] - P[k - 1][1]);
    return L;
  };
  // Доля хода, когда игрок i добегает до своей точки (без скоростей — в самом конце хода).
  Model.runTime = function (S, i) {
    const v = S.v ? S.v[i] : 0, len = Model.runLength(S, i);
    return v > 0 && len > 1e-9 ? Math.min(1, len / v) : len > 1e-9 ? 1 : 0;
  };
  // Позиция игрока i в момент s хода: по изогнутому пути (S.path[i]), если он задан и ведёт в ex/ey, иначе по прямой.
  Model.posAt = function (S, i, s) {
    const P = curvedPath(S, i), v = S.v ? S.v[i] : 0;
    if (v > 0 && s < 1) {
      const len = P ? Model.runLength(S, i) : Math.hypot(S.ex[i] - S.sx[i], S.ey[i] - S.sy[i]);
      if (len > 1e-9) s = Math.min(1, s * Math.max(v, len) / len);
    }
    if (P) return Model.alongPath(P, s);
    return [S.sx[i] + (S.ex[i] - S.sx[i]) * s, S.sy[i] + (S.ey[i] - S.sy[i]) * s];
  };
  // Find the actual crossing, including bends. A late defender cannot cut off a runner.
  function crossing(W, S, c, d) {
    const route = i => {
      const p = S.path?.[i], end = p?.[p.length-1];
      return end && Math.hypot(end[0]-S.ex[i],end[1]-S.ey[i]) < .05 ?
        p : [[S.sx[i],S.sy[i]],[S.ex[i],S.ey[i]]];
    };
    const a=route(c), b=route(d);
    let length=0, walked=0;
    for(let i=1;i<a.length;i++) length+=Math.hypot(a[i][0]-a[i-1][0],a[i][1]-a[i-1][1]);
    // Время — по скоростям: s — доля хода, когда дриблёр в точке пересечения; защитник бежит со своей скоростью.
    const vc=S.v?.[c]>0 ? Math.max(S.v[c],length) : length, vd=S.v?.[d]>0 ? S.v[d] : W.m.moveR;
    for(let i=1;i<a.length;i++) {
      const [x,y]=a[i-1], vx=a[i][0]-x, vy=a[i][1]-y, len=Math.hypot(vx,vy);
      if(!len) continue;
      let run=0, first=null;
      for(let j=1;j<b.length;j++) {
        const [u,v]=b[j-1], dx=b[j][0]-u, dy=b[j][1]-v, size=Math.hypot(dx,dy);
        const det=vx*dy-vy*dx;
        // Stationary and head-on contacts are covered by the simultaneous distance test.
        if(Math.abs(det)>1e-8) {
          const t=((u-x)*dy-(v-y)*dx)/det, q=((u-x)*vy-(v-y)*vx)/det;
          const s=(walked+t*len)/vc;
          if(t>=0 && t<=1 && q>=0 && q<=1 && s>.01 && (!first || s<first.s) &&
              run+q*size<=vd*s+1e-8) {
            first={s,x:x+vx*t,y:y+vy*t,cross:true};
          }
        }
        run+=size;
      }
      if(first) return first;
      walked+=len;
    }
  }
  Model.challengers = function (W, S, c, typeKey) {
    return Model.withSpeeds(W, S, c, typeKey, () => challengers(W, S, c, typeKey));
  };
  function challengers(W, S, c, typeKey) {
    const m = W.m, tc = W.team[c], ot = 1 - tc;
    const { sx, sy, ex, ey } = S;
    const mvx = ex[c] - sx[c], mvy = ey[c] - sy[c], ml = Math.hypot(mvx, mvy);
    const moving = ml > 0.3, dirx = moving ? mvx / ml : 0, diry = moving ? mvy / ml : 0;
    const list = [];
    // Вратарь выпускает мяч при выходе из штрафной или финте.
    const hands = (!typeKey || typeKey === 'carry') && Model.keeperHands(W, c, sx[c], sy[c]);
    for (let d = 0; d < W.n; d++) {
      if (W.team[d] !== ot || W.down[d] || W.poke[d]) continue;
      let close = null, nearest = m.tackleR*.45;
      let best = 1e9, bs = 0, bcx = 0, bcy = 0;
      for (let k = 0; k <= 12; k++) {
        const s = (S.release ?? 1) * k / 12;
        const [cx, cy] = Model.posAt(S, c, s), [dx, dy] = Model.posAt(S, d, s);
        if (hands && Model.inOwnBox(W, tc, cx, cy)) continue;
        const gap = Math.hypot(cx - dx, cy - dy);
        if (k && gap < nearest && (sx[d]-sx[c])*dirx+(sy[d]-sy[c])*diry >= 0) { nearest = gap; close = {s,x:cx,y:cy}; }
        if (gap < best) { best = gap; bs = s; bcx = cx; bcy = cy; }
      }
      // вратарь отбирает прыжком в ноги — как подкат (50/50)
      const slide = !!W.slide[d] || !!W.dive[d] || (W.assumeSlide === ot && (!W.gk[d] || (m.gkDive || 0) > 0));
      const reach = m.tackleR * (slide ? 1.75 : 1) * W.skill[ot].tackle * (W.air[d] ? FC.AIR.ground : 1);
      // Защитник может остановиться на пересечении своей стрелки с маршрутом соперника.
      const canRead = (moving || S.path?.[c]?.length > 2) && !W.gk[d] && d !== W.bought && !W.air[d];
      let hit = null;
      if (canRead && (!typeKey || typeKey === 'carry') && (!hands || !Model.inOwnBox(W,tc,ex[c],ey[c]))) {
        hit = (Math.hypot(sx[d]-sx[c],sy[d]-sy[c]) <= m.moveR + m.dribR + .1 && crossing(W,S,c,d)) || close;
        if (hit && hands && Model.inOwnBox(W,tc,hit.x,hit.y)) hit=null;
      }
      if (!hit && canRead && Math.hypot(ex[c]-ex[d],ey[c]-ey[d]) <= m.tackleR*.55 &&
          !(hands && Model.inOwnBox(W,tc,ex[c],ey[c]))) hit={s:Math.max(Model.runTime(S,c),Model.runTime(S,d),.05),x:ex[c],y:ey[c],exit:true};
      if (hit && hit.s > (S.release ?? 1)) hit=null;
      if (hit) { bs=hit.s; bcx=hit.x; bcy=hit.y; }
      else if (best > reach) continue;
      // A knock-on is a touch into space. A defender who starts behind the
      // carrier cannot magically catch the ball during the same action.
      // Only a defender already ahead of the carrier or one who reaches the
      // destination can contest it.
      if (typeKey === 'knock') {
        const startRel = (sx[d] - sx[c]) * dirx + (sy[d] - sy[c]) * diry;
        const endDist = Math.hypot(ex[d] - ex[c], ey[d] - ey[c]);
        if (startRel < 0 && endDist > reach * 1.15) continue;
      }
      let behind = false;
      if (moving) {
        // направление дриблёра в момент встречи (на изогнутом пути — локальное)
        const p1 = Model.posAt(S, c, Math.min(1, bs + 0.04)), p0 = Model.posAt(S, c, Math.max(0, bs - 0.04));
        const vl = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]), vx = vl > 1e-6 ? (p1[0] - p0[0]) / vl : dirx, vy = vl > 1e-6 ? (p1[1] - p0[1]) / vl : diry;
        const q = Model.posAt(S, d, bs), dx = q[0] - bcx, dy = q[1] - bcy;
        const dl = Math.hypot(dx, dy) || 1;
        behind = (dx * vx + dy * vy) / dl < -0.3;
      }
      list.push({ d, s: bs, behind, read: !!hit, cross: !!hit?.cross, exit: !!hit?.exit, slide, out: W.slide[d] === 2, x: bcx, y: bcy });
    }
    list.sort((a, b) => a.s - b.s);
    return { list, dirx, diry };
  }
  // Линия отбора защитника d против владельца мяча c (см. FC.POKE).
  Model.pokeLine = function (W, S, d, c) {
    const H = W.m.tackleR * FC.POKE.half;
    let dx = S.ex[d] - S.sx[d], dy = S.ey[d] - S.sy[d], l = Math.hypot(dx, dy);
    if (l < 0.3 && c >= 0) { dx = S.sx[c] - S.ex[d]; dy = S.sy[c] - S.ey[d]; l = Math.hypot(dx, dy); }
    if (l < 1e-6) { dx = W.team[d] === 0 ? -1 : 1; dy = 0; l = 1; }
    const nx = -dy / l, ny = dx / l, x = S.ex[d], y = S.ey[d];
    return { x1: x + nx * H, y1: y + ny * H, x2: x - nx * H, y2: y - ny * H, x, y };
  };
  // Первый, на чью линию отбора владелец мяча попадает после того, как защитник добежал.
  Model.pokeHit = function (W, S, c, typeKey) {
    let best = null;
    for (let d = 0; d < W.n; d++) {
      if (!W.poke[d] || W.team[d] === W.team[c] || W.down[d] || W.gk[d]) continue;
      const L = Model.pokeLine(W, S, d, c), t0 = Model.runTime(S, d);
      const end = S.release ?? 1;
      if (t0 > end) continue;
      for (let k = 0; k <= 24; k++) {
        const s = t0 + (end-t0)*k/24;
        if (best && s >= best.s) break;
        const [x, y] = Model.posAt(S, c, s);
        if ((!typeKey || typeKey === 'carry') && Model.keeperHands(W,c,x,y)) continue;
        if (M.segDist(x, y, L.x1, L.y1, L.x2, L.y2).d <= FC.POKE.width) { best = { d, s, x, y }; break; }
      }
    }
    return best;
  };
  Model.dribbleProbs = function (W, S, c, typeKey) {
    return Model.withSpeeds(W, S, c, typeKey, () => dribbleProbs(W, S, c, typeKey));
  };
  function dribbleProbs(W, S, c, typeKey) {
    const m = W.m, DT = FC.DRIBBLE_TYPES[typeKey] || FC.DRIBBLE_TYPES.carry, tc = W.team[c];
    const { ex, ey } = S;
    const { list, dirx, diry } = Model.challengers(W, S, c, typeKey);
    const read = list.find(it => it.read);
    // линия отбора: мяч отлетает в случайную сторону, финт не спасает
    const poke = Model.pokeHit(W, S, c, typeKey);
    if (poke && (!read || poke.s <= read.s)) {
      const sc = Math.max(2, m.moveR * 0.5);
      // без кубика (оценка хода) мяч катится дальше по ходу; в матче направление случайное
      return [{ k: 'loose', p: 1, by: poke.d, tackler: poke.d, poke: true, s: poke.s, scatter: sc, last: 1 - tc, at: { x: poke.x, y: poke.y }, x: poke.x + dirx * sc, y: poke.y + diry * sc, beaten: [] }];
    }
    if (read) {
      const foul = read.slide && read.behind && W.rules === 'fifa';
      return [{ k: foul ? 'foul' : read.out ? 'clear' : 'tkl', p: 1, by: read.d, tackler: read.d,
        x: read.x, y: read.y, s: read.s, cross: read.cross, exit: read.exit, slide: read.slide, read: true, beaten: [] }];
    }
    let beaten = [], contest = null, rest = list, risky = false;
    if (DT.rainbow) {
      // мяч над соперниками: все спереди обыграны, сзади — по обычным правилам
      const front = list.filter((x) => !x.behind);
      beaten = front.map((x) => x.d); rest = list.filter((x) => x.behind); risky = front.length > 0;
    } else if (DT.beat && list.length) {
      // финт обыгрывает первого полевого; вратаря, бросившегося в ноги, финтом не пройти
      const k = list.findIndex((x) => !W.gk[x.d]);
      if (k >= 0) { beaten = [list[k].d]; rest = list.filter((_, j) => j !== k); }
    }
    if (rest[0]?.slide && W.line[rest[0].d] === 'DEF') contest = rest[0];
    else if (rest.length === 1) {
      if (rest[0].slide || DT.knock) contest = rest[0]; else beaten.push(rest[0].d);
    } else if (rest.length >= 2) { beaten.push(rest[0].d); contest = rest[1]; }
    const boost = contest?.slide && W.line[contest.d] === 'DEF' && !(W.rules === 'fifa' && contest.behind);
    const pT = contest ? (DT.second || .5) * (boost ? 1.4 : 1) : 0;
    const out = [];
    if (contest) {
      const it = contest, base = { by: it.d, tackler: it.d, x: it.x, y: it.y, s: it.s, beaten, slide: it.slide };
      if (W.rules === 'fifa' && it.slide && it.behind) out.push(Object.assign({ k: 'foul', p: pT }, base));
      else if (it.out) out.push(Object.assign({ k: 'clear', p: pT }, base));
      else if (it.slide) {
        // после подката мяч иногда отлетает в случайную сторону
        out.push(Object.assign({ k: 'tkl', p: pT * 2 / 3 }, base));
        const sc = Math.max(2, m.moveR * 0.35);
        out.push(Object.assign({}, base, { k: 'loose', p: pT / 3, scatter: sc, last: 1 - tc, at: { x: it.x, y: it.y }, x: it.x + dirx * sc, y: it.y + diry * sc }));
      } else out.push(Object.assign({ k: 'tkl', p: pT }, base));
    }
    const pKeep = 1 - pT;
    if (risky) {
      // радуга: в 1 случае из 3 мяч приземляется ничейным чуть впереди
      out.push({ k: 'loose', p: pKeep / 3, x: ex[c] + dirx * m.dribR * 0.5, y: ey[c] + diry * m.dribR * 0.5, rainbow: true, beaten });
      out.push({ k: 'keep', p: pKeep * 2 / 3, beaten });
    } else out.push({ k: 'keep', p: pKeep, beaten });
    if (contest || risky) out.chance = true;
    return out;
  }

  // ------------------------------------------------------------ shot model
  // opt: { fromX, fromY — точка удара после ведения, ts — когда бьёт (доля хода) }
  Model.shotProbs = function (W, S, c, aimYw, typeKey, opt) {
    return Model.withSpeeds(W, S, c, 'carry', () => shotProbs(W, S, c, aimYw, typeKey, opt));
  };
  function shotProbs(W, S, c, aimYw, typeKey, opt) {
    opt = opt || {};
    const m = W.m, T = FC.SHOT_TYPES[typeKey], tc = W.team[c], ot = 1 - tc;
    const { sx, sy, ex, ey } = S;
    const L = W.L, Wd = W.Wd;
    const ox = opt.fromX != null ? opt.fromX : sx[c], oy = opt.fromY != null ? opt.fromY : sy[c];
    const s0x = fx(W, tc, ox), s0y = fy(W, tc, oy);
    const aimY = fy(W, tc, aimYw);
    const ts = opt.ts != null ? opt.ts : 0.15;
    const at = (d, k) => Model.posAt(S, d, ts)[k];
    const out = []; let rem = 1;
    // финт: «купившийся» соперник не блокирует, давление падает, вратарь реагирует хуже
    const fooled = T.feint ? W.bought : -1;
    let pressure = Model.pressure(W, sx, sy, ox, oy, ot);
    if (fooled >= 0) pressure = Math.max(0, pressure - Math.exp(-Math.hypot(sx[fooled] - ox, sy[fooled] - oy) / m.pressR));
    // блоки
    const gki = W.gkIdx[ot];
    const uMax = gki >= 0 ? 0.86 : 0.985;
    const blocks = [];
    for (let d = 0; d < W.n; d++) {
      if (W.team[d] !== ot || W.down[d] || d === gki || d === fooled) continue;
      const dxw = at(d, 0), dyw = at(d, 1);
      const dfx = fx(W, tc, dxw), dfy = fy(W, tc, dyw);
      const sd = M.segDist(dfx, dfy, s0x, s0y, L, aimY);
      if (sd.u < 0.02 || sd.u > uMax) continue;
      if (T.chip && sd.u > 0.15) continue;
      const p = 0.9 * M.sig((1.0 - sd.d) / 0.28) * T.block * W.skill[ot].intercept;
      if (p > 0.004) blocks.push({ d, p, u: sd.u, x: dxw, y: dyw });
    }
    blocks.sort((a, b) => a.u - b.u);
    // заслон: игроки обеих команд у линии удара, которые не блокируют, но мешают вратарю видеть мяч
    let screen = 0;
    for (let d = 0; d < W.n; d++) {
      if (d === c || d === gki || W.down[d] || W.gk[d]) continue;
      const sd = M.segDist(fx(W, tc, at(d, 0)), fy(W, tc, at(d, 1)), s0x, s0y, L, aimY);
      if (sd.u > 0.3 && sd.u < 0.92 && sd.d > 0.5 && sd.d < 1.8) screen++;
    }
    for (const b of blocks) {
      const pi = rem * b.p;
      // мяч отскакивает к бьющему
      const bx = b.x + (ox - b.x) * 0.2, by = b.y + (oy - b.y) * 0.2;
      out.push({ k: 'block', p: pi, by: b.d, x: bx, y: by });
      rem -= pi;
    }
    let gkx = null, gky = null, gkSkill = 1, dive = false;
    if (gki >= 0) {
      // вратарь в прыжке уже в точке прыжка; иначе — где успел оказаться к удару
      dive = !!W.dive[gki];
      gkx = fx(W, tc, dive ? ex[gki] : at(gki, 0));
      gky = fy(W, tc, dive ? ey[gki] : at(gki, 1));
      gkSkill = W.skill[ot].gk;
    }
    const core = Model.shotCore(m, L, Wd, s0x, s0y, gkx, gky, gkSkill, T, aimY, pressure, W.skill[tc].shot * Model.shotAcc(W, c), { dive, feint: !!T.feint, screen });
    const dMax = m.shotMax * (T.maxK || 1);
    const rangePen = core.d > dMax ? Math.exp(-(core.d - dMax) / 4) : 1;
    const pOn = core.pOn * rangePen;
    const pGoal = rem * pOn * (1 - core.pSave);
    const pSv = rem * pOn * core.pSave;
    const pMiss = Math.max(0, rem - pGoal - pSv);
    out.push({ k: 'goal', p: pGoal });
    if (pSv > 0 && typeKey === 'volley') out.push({ k:'held', p:pSv, by:gki });
    else if (pSv > 0) {
      out.push({ k: 'held', p: pSv * 0.7, by: gki });
      const goalX = tc === 0 ? L : 0, toward = tc === 0 ? -1 : 1;
      const side = aimYw > Wd / 2 ? 1 : -1;
      out.push({ k: 'parry', p: pSv * 0.3, x: goalX + toward * (1.5 + m.L * 0.02), y: M.clamp(Wd / 2 + side * (m.goalW / 2 + 1.5 + m.L * 0.03), 1, Wd - 1), spread: 2.5 });
    }
    if (pMiss > 0) out.push({ k: 'miss', p: pMiss, y: aimYw });
    out.meta = Object.assign({ tc, fooled, dive, screen }, core.geo);
    // удар решает монетка (общая для обеих сторон): гол, сейв, блок или мимо — по этим шансам
    out.chance = true;
    return out;
  }
  // Сначала ведение с мячом в точку step (по правилам дриблинга dtype), затем действие then(S2, ts)
  // уже из этой точки. ts — доля хода, когда игрок оказывается в точке (по длине ведения).
  Model.stepThen = function (W, S, c, step, dtype, then) {
    const n = W.n;
    const S1 = { sx: S.sx, sy: S.sy, ex: Float64Array.from(S.ex), ey: Float64Array.from(S.ey), path: S.path };
    S1.ex[c] = step.x; S1.ey[c] = step.y;
    const dist = Math.hypot(step.x - S.sx[c], step.y - S.sy[c]);
    const ts = M.clamp(0.15 + 0.7 * dist / Math.max(1, W.m.dribR), 0.15, 0.85);
    S1.release = ts;
    const dr = Model.dribbleProbs(W, S1, c, dtype);
    if (dr[0].read || dr[0].poke) {
      dr.step = {x:step.x,y:step.y}; dr.ts = ts;
      return dr;
    }
    const S2 = { sx: Float64Array.from(S.sx), sy: Float64Array.from(S.sy), ex: S1.ex, ey: S1.ey, path: S.path };
    S2.sx[c] = step.x; S2.sy[c] = step.y;
    const act = then(S2, ts);
    let res;
    if (!dr.chance) { res = act; res.beaten = dr[0].beaten; }
    else { for (const o of dr) if (o.k === 'keep') o.then = act; dr.meta = act.meta; res = dr; }
    res.step = { x: step.x, y: step.y }; res.ts = ts;
    return res;
  };
  // Ведение, затем удар в конце хода: сначала борьба за мяч на пути, потом удар из новой точки.
  Model.moveShotProbs = function (W, S, c, a) {
    return Model.stepThen(W, S, c, { x: a.mx, y: a.my }, 'carry', (S2, ts) => Model.shotProbs(W, S2, c, a.aimY, a.type, { ts }));
  };

  // ------------------------------------------------------------ loose ball model
  // v — скорость игрока (метров за ход): без неё он идёт к точке весь ход.
  Model.arrival = function (sx, sy, ex, ey, bx, by, R, v) {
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
    if (!(s >= 0 && s <= 1)) return Infinity;
    const len = Math.sqrt(A);
    return v > 0 ? s * len / Math.max(v, len) : s;
  };
  // First entry into the control circle, in fractions of a turn, along the actual route.
  Model.ballTime = function (W, S, i, x, y, radius) {
    const speed = S.v?.[i] || W.m.moveR * Model.moveFactor(W,i);
    const route = curvedPath(S,i);
    if (!route) return Model.arrival(S.sx[i],S.sy[i],S.ex[i],S.ey[i],x,y,radius,speed);
    const v = Math.max(speed,Model.runLength(S,i));
    let walked = 0;
    for (let k=1; k<route.length; k++) {
      const [ax,ay] = route[k-1], [bx,by] = route[k];
      const u = Model.arrival(ax,ay,bx,by,x,y,radius);
      const len = Math.hypot(bx-ax,by-ay);
      if (Number.isFinite(u)) return (walked + u*len)/v;
      walked += len;
    }
    return Infinity;
  };
  Model.looseProbs = function (W, S, bx, by) {
    const arr = [];
    for (let i = 0; i < W.n; i++) {
      let R = W.m.ctrlR;
      if (W.gk[i] && Model.inOwnBox(W, W.team[i], bx, by)) R *= 1.5;
      const a = Model.ballTime(W,S,i,bx,by,R);
      if (a < Infinity) arr.push({ i, a });
    }
    if (!arr.length) return [{ k: 'none', p: 1 }];
    arr.sort((p, q) => p.a - q.a);
    const f = arr[0];
    return [{ k: 'gain', by: f.i, p: 1, time: f.a }];
  };
})(typeof window !== 'undefined' ? window : globalThis);

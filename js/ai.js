/* MatchLab — ИИ (играет всеми игроками, кроме вас) и оценщик ходов.
   ИИ не помнит прошлое: решения принимаются только по текущей позиции. Партнёры отдают мяч тому,
   кто сейчас в лучшей позиции (в том числе вам). Оценщик сравнивает ваш ход со всеми доступными
   альтернативами по матожиданию — исход (повезло/не повезло) на оценку не влияет. */
(function (G) {
  'use strict';
  const FC = G.FC, M = FC.M, Model = FC.Model, E = FC.Eval, R = FC.Rules;
  const AI = FC.AI = {};

  // Калибровка классов. dEff = потеря / max(разброс ситуации, smin); abs* — в «голах» матожидания.
  // Откалибровано tools/calib.js: ходы уровня командного ИИ — ~70% «лучший/хороший», ~2% зевков, точность ~72%;
  // случайные ходы — ~7% «лучших», точность ~50%. «Отличный»/«гениальный» остаются редкими (nearK).
  AI.CAL = {
    smin: 0.003, best: 0.2, good: 1.0, inacc: 2.0, mistake: 4.5,
    absBest: 0.0005, absMistake: 0.1, absBlunder: 0.14,
    brilliantSpread: 0.035, greatSpread: 0.015, nearK: 0.45,
    accC: 1.4, accP: 1.5, capMistake: 40, capBlunder: 15
  };
  AI.TH = { best: 0.0005 };
  AI.CALL_TOL = 0.03; // «Дай пас!»: насколько пас на пользователя может уступать лучшему варианту партнёра
  AI.RISKY = { through: 1, feint: 1, chip: 1, backheel: 1, long: 1, onetwo: 1, trivela: 1, feintShot: 1, knock: 1, roulette: 1, elastico: 1, rainbow: 1, longFeint: 1 };

  AI.profile = (match, t) => (t === match.userTeam ? FC.TEAM_AI : match.lvl.opp);

  AI.aiTypes = function (match, t) {
    const lv = t === match.userTeam && !match.duel ? FC.LEVELS.queen : match.lvl;
    const a = lv.arsenal;
    return { pass: a.pass.slice(), shot: a.shot.slice(), dribble: a.dribble.slice() };
  };

  AI.radius = function (W, i, hasBall, after, dtype) {
    const m = W.m;
    let r = m.moveR;
    if (hasBall) r = m.dribR * (dtype ? FC.DRIBBLE_TYPES[dtype].rK : 1);
    else if (after) r = m.moveR * 0.7;
    return r * Model.moveFactor(W, i);
  };
  // Ведение перед ударом короче обычного: часть хода уходит на замах.
  AI.shotMoveR = (W, i) => AI.radius(W, i, true, false, 'carry') * 0.6;
  // Прыжок вратаря: короткий рывок в сторону, лёжа на газоне прыгнуть нельзя.
  AI.diveR = (W, i) => (W.gk[i] && !W.down[i] ? W.m.gkDive || 0 : 0);
  // Изогнутый путь: pts = [[x,y] старт, …точки изгиба, цель]. Общая длина не больше R — конец «подтягивается».
  AI.pathClamp = function (W, i, px, py, pts, R) {
    const out = [[px[i], py[i]]];
    let len = 0;
    for (let k = 1; k < pts.length; k++) {
      const a = out[out.length - 1];
      const bx = M.clamp(pts[k][0], 0.3, W.L - 0.3), by = M.clamp(pts[k][1], 0.3, W.Wd - 0.3);
      const l = Math.hypot(bx - a[0], by - a[1]);
      if (l < 1e-6) continue;
      if (len + l >= R) { const f = (R - len) / l; out.push([a[0] + (bx - a[0]) * f, a[1] + (by - a[1]) * f]); len = R; break; }
      out.push([bx, by]); len += l;
    }
    const end = out[out.length - 1];
    // вратарь не уходит из своей зоны, как и при прямом ходе
    const cl = AI.clampTo(W, i, px, py, end[0], end[1], R);
    if (Math.abs(cl[0] - end[0]) > 1e-6 || Math.abs(cl[1] - end[1]) > 1e-6) return { pts: [[px[i], py[i]], cl], end: cl, len: Math.hypot(cl[0] - px[i], cl[1] - py[i]) };
    return { pts: out, end: [end[0], end[1]], len };
  };
  AI.clampTo = function (W, i, px, py, x, y, Rr) {
    const dx = x - px[i], dy = y - py[i], d = Math.hypot(dx, dy);
    if (d > Rr) { x = px[i] + dx / d * Rr; y = py[i] + dy / d * Rr; }
    return [M.clamp(x, 0.3, W.L - 0.3), M.clamp(y, 0.3, W.Wd - 0.3)];
  };
  // Пас в свободную зону: точка дальше круга партнёра, но не дальше двух его ходов.
  // Дальность паса по типу (метры).
  AI.passLimit = (W, type) => { const T = FC.PASS_TYPES[type]; return (T.loft ? W.m.loftMax : W.m.passMax) * (T.maxK || 1); };
  AI.freeRadius = function (W, i) { return AI.radius(W, i) + W.m.moveR; };
  AI.backward = (W, c, qx, px) => Model.fx(W, W.team[c], qx) < Model.fx(W, W.team[c], px[c]) - 1;

  // ------------------------------------------------------------ outcomes & values
  // recvOf(j) — приём мяча, который приказан игроку j (если пас придёт к нему).
  AI.actionOutcomes = function (W, S, c, a, restart, recvOf) {
    if (a.kind === 'dribble' || a.kind === 'hold') return Model.dribbleProbs(W, S, c, a.dtype || 'carry');
    const T0 = a.kind === 'shot' ? FC.SHOT_TYPES[a.type] : FC.PASS_TYPES[a.type];
    if (T0 && T0.feint && !restart) return AI.feintOutcomes(W, S, c, a, restart, recvOf);
    if (a.kind === 'shot' && a.mx != null) return Model.moveShotProbs(W, S, c, a);
    if (a.kind === 'pass' && a.mx != null && !restart) return AI.movePassOutcomes(W, S, c, a, restart, recvOf);
    return AI.ballOutcomes(W, S, c, a, restart, recvOf);
  };
  // Ведение, затем пас: сначала борьба за мяч на пути, потом пас из новой точки.
  // Мяч уходит позже (в момент ts), поэтому соперники к этому времени уже пробежали часть пути.
  AI.movePassOutcomes = function (W, S, c, a, restart, recvOf) {
    return Model.stepThen(W, S, c, { x: a.mx, y: a.my }, 'carry', (S2, ts) => AI.ballOutcomes(W, S2, c, a, restart, recvOf, ts));
  };
  // Финт + пас / финт + удар: ближайший соперник «покупается» и весь ход стоит на месте,
  // а игрок с финтом смещается с мячом в сторону (как «финт корпусом») и уже оттуда пасует или бьёт.
  AI.feintStep = function (W, S, c, a, fooled) {
    if (fooled === undefined) fooled = Model.feintVictim(W, S, c);
    const px = S.sx, py = S.sy;
    if (a.mx != null) return AI.clampTo(W, c, px, py, a.mx, a.my, AI.shotMoveR(W, c));
    const tc = W.team[c];
    let tx, ty;
    if (a.kind === 'shot') { tx = tc === 0 ? W.L : 0; ty = W.Wd / 2; }
    else if (a.qx != null) { tx = a.qx; ty = a.qy; }
    else { tx = px[a.to]; ty = py[a.to]; }
    let dx = tx - px[c], dy = ty - py[c];
    const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
    // в сторону от купившегося соперника, без него — к центру поля
    let sgn;
    if (fooled >= 0) sgn = (-dy * (px[fooled] - px[c]) + dx * (py[fooled] - py[c])) > 0 ? -1 : 1;
    else sgn = (-dy * (W.Wd / 2 - py[c])) >= 0 ? 1 : -1;
    const len = AI.radius(W, c, true, false, 'feint') * 0.45;
    return AI.clampTo(W, c, px, py, px[c] - dy * sgn * len, py[c] + dx * sgn * len, len);
  };
  // Состояние с учётом финта: купившийся стоит, игрок с финтом заканчивает ход в точке финта.
  AI.feintState = function (S, c, outs) {
    if (!(outs.fooled >= 0) && !outs.step) return S;
    const S2 = { sx: S.sx, sy: S.sy, ex: Float64Array.from(S.ex), ey: Float64Array.from(S.ey), path: S.path };
    if (outs.fooled >= 0) { S2.ex[outs.fooled] = S.sx[outs.fooled]; S2.ey[outs.fooled] = S.sy[outs.fooled]; }
    if (outs.step) { S2.ex[c] = outs.step.x; S2.ey[c] = outs.step.y; }
    return S2;
  };
  AI.feintOutcomes = function (W, S, c, a, restart, recvOf) {
    const fooled = Model.feintVictim(W, S, c);
    const SF = { sx: S.sx, sy: S.sy, ex: Float64Array.from(S.ex), ey: Float64Array.from(S.ey), path: S.path };
    if (fooled >= 0) { SF.ex[fooled] = SF.sx[fooled]; SF.ey[fooled] = SF.sy[fooled]; }
    const p = AI.feintStep(W, SF, c, a, fooled);
    W.bought = fooled;
    let outs;
    try {
      outs = Model.stepThen(W, SF, c, { x: p[0], y: p[1] }, 'feint', (S2, ts) => {
        S2.ex[c] = p[0]; S2.ey[c] = p[1];
        if (a.kind === 'shot') return Model.shotProbs(W, S2, c, a.aimY, a.type, { ts });
        return AI.ballOutcomes(W, S2, c, a, restart, recvOf);
      });
    } finally { W.bought = -1; }
    outs.fooled = fooled;
    return outs;
  };
  AI.ballOutcomes = function (W, S, c, a, restart, recvOf, ts) {
    if (a.kind === 'shot') return Model.shotProbs(W, S, c, a.aimY, a.type);
    const r = a.to;
    let qx = a.qx != null ? a.qx : S.ex[r], qy = a.qy != null ? a.qy : S.ey[r];
    let free = !!a.free;
    // жёсткая дальность (короткий навес): мяч не улетит дальше предела, куда бы ни убежал партнёр
    const TH = FC.PASS_TYPES[a.type];
    if (TH && TH.hardMax) {
      const lim = AI.passLimit(W, a.type), dq = Math.hypot(qx - S.sx[c], qy - S.sy[c]);
      if (dq > lim) {
        qx = S.sx[c] + (qx - S.sx[c]) * lim / dq; qy = S.sy[c] + (qy - S.sy[c]) * lim / dq;
        if (Math.hypot(S.ex[r] - qx, S.ey[r] - qy) > W.m.ctrlR) free = true;
      }
    }
    const offside = !(restart === 'throw' || restart === 'goalkick' || restart === 'gk' || restart === 'corner');
    const T = FC.PASS_TYPES[a.type];
    const notBack = T.backheel ? !(Model.fx(W, W.team[c], qx) < Model.fx(W, W.team[c], S.sx[c]) - 1) : false;
    let rv = T.oneTwo ? null : a.recv !== undefined ? a.recv : (recvOf ? recvOf(r) : null);
    // навес на игрока у самых ворот: без другого приказа он сразу бьёт головой в дальний угол (так у всех — людей и ИИ)
    if (!T.oneTwo && rv == null && !free && r >= 0 && T.loft && (!restart || restart === 'corner' || restart === 'free')) {
      const t = W.team[c], gx = t === 0 ? W.L : 0;
      if (Math.hypot(gx - qx, W.Wd / 2 - qy) <= (W.m.sureD || 3) * 1.8) rv = { type: 'volley', aimY: W.Wd / 2 + (qy < W.Wd / 2 ? 1 : -1) * W.m.goalW * 0.36 };
    }
    const aerial = !!(rv && rv.type === 'volley' && T.loft && !free);
    const outs = Model.passProbs(W, S, c, qx, qy, a.type, r, { offside, notBack, free, aerial, t0: ts });
    if (T.oneTwo) { for (const o of outs) if (o.k === 'ok') o.ret = c; return outs; }
    return rv ? Model.receptionExpand(W, S, c, outs, a, rv, recvOf) : outs;
  };

  AI.afterValue = function (W, S, c, o, team, noStruct) {
    if (o.k === 'goal') return W.team[c] === team ? 1 : -1;
    const r = R.applyOutcome(W, S, c, o, null);
    if (r.penFor >= 0) return r.penFor === team ? 1 : -1;
    if (r.goalFor >= 0) return r.goalFor === team ? 1 : -1;
    return E.value(W, r.px, r.py, r.ball, team, noStruct);
  };

  AI.outcomesEV = function (W, S, c, outs, team, detail, noStruct) {
    // без кубика — один исход; в единоборстве 50/50 — среднее по веткам
    S = AI.feintState(S, c, outs);
    outs = Model.leaves(outs).map((l) => Object.assign({}, l.o, { p: l.p }));
    let ev = 0, tot = 0;
    const list = detail ? [] : null;
    for (const o of outs) {
      if (o.p < 0.003) continue;
      const v = AI.afterValue(W, S, c, o, team, noStruct);
      tot += o.p; ev += o.p * v;
      if (list) list.push({ p: o.p, v, k: o.k, by: o.by, rf: o.recvFail || null });
    }
    if (tot <= 0) return { ev: 0, list: list || [] };
    if (list) for (const x of list) x.p /= tot;
    return { ev: ev / tot, list };
  };

  // ------------------------------------------------------------ ball actions
  AI.genBallActions = function (W, px, py, c, restart, types, cfg) {
    const m = W.m, t = W.team[c], acts = [];
    cfg = cfg || {};
    // чем ближе игрок к атаке, тем больше у него финтов и ударов
    const LS = FC.LINE_SKILLS[W.line[c]];
    if (LS) types = { pass: types.pass, shot: types.shot.filter((k) => LS.shot.includes(k)), dribble: types.dribble.filter((k) => LS.dribble.includes(k)) };
    if (W.cd && W.cd[c]) {
      const cd = W.cd[c], ok = (kind, k) => !FC.cdLeft(cd, kind + k);
      types = { pass: types.pass.filter((k) => ok('p:', k)), shot: types.shot.filter((k) => ok('s:', k)), dribble: types.dribble.filter((k) => ok('d:', k)) };
    }
    if (!types.dribble.length) types.dribble = ['carry'];
    const passOnly = restart === 'throw' || restart === 'goalkick' || restart === 'gk' || restart === 'corner' || restart === 'kick';
    const offsideOn = !(restart === 'throw' || restart === 'goalkick' || restart === 'gk' || restart === 'corner');
    const fwd = t === 0 ? 1 : -1;
    for (let j = 0; j < W.n; j++) {
      if (j === c || W.team[j] !== t) continue;
      if (W.cupGk && W.gk[j] && W.cupGk[t] >= FC.CUP.gkPasses) continue; // турнир: второй пас на вратаря за атаку запрещён
      if (offsideOn && !cfg.allowOffside && Model.isOffside(W, px, py, j, px[c], py[c])) continue;
      const D = Math.hypot(px[j] - px[c], py[j] - py[c]);
      for (const tk of types.pass) {
        const T = FC.PASS_TYPES[tk];
        if (restart === 'throw' && !(tk === 'ground' || tk === 'lofted')) continue;
        if (passOnly && (tk === 'feint' || tk === 'onetwo' || tk === 'backheel')) continue;
        const maxD = restart === 'throw' ? m.throwMax : (T.loft ? m.loftMax : m.passMax) * (T.maxK || 1);
        const minD = (T.minK || 0) * m.loftMax;
        if (T.backheel && !AI.backward(W, c, px[j], px)) continue;
        if (tk !== 'through' && D <= maxD && D >= minD) acts.push({ kind: 'pass', type: tk, to: j });
        if (T.space && cfg.noSpaceTo !== j && restart !== 'throw') {
          const ks = tk === 'through' ? [0.55, 0.95] : [0.6];
          const lats = tk === 'through' ? [0, -0.55, 0.55] : [0];
          for (const k of ks) for (const lat of lats) {
            const r = m.moveR * k;
            const qx = M.clamp(px[j] + fwd * r * Math.cos(lat), 0.8, W.L - 0.8);
            const qy = M.clamp(py[j] + r * Math.sin(lat), 0.8, W.Wd - 0.8);
            const Dq = Math.hypot(qx - px[c], qy - py[c]);
            if (Dq > maxD || Dq < minD) continue;
            acts.push({ kind: 'pass', type: tk, to: j, qx, qy });
          }
        }
      }
    }
    if (!passOnly) {
      const gx = t === 0 ? W.L : 0;
      const dist = Math.hypot(gx - px[c], W.Wd / 2 - py[c]);
      if (dist <= m.shotMax * 1.05) {
        for (const tk of types.shot) {
          const T = FC.SHOT_TYPES[tk];
          if (T.maxK && dist > m.shotMax * T.maxK * 1.1) continue;
          for (const a of cfg.aims || [-0.38, -0.2, 0, 0.2, 0.38]) acts.push({ kind: 'shot', type: tk, aimY: W.Wd / 2 + a * m.goalW });
        }
      }
      acts.push({ kind: 'hold', dtype: 'carry', tx: px[c], ty: py[c] });
      const dirs = cfg.dribDirs || 8, radii = cfg.dribRadii || [0.55, 1.0];
      for (const dk of types.dribble) {
        const DT = FC.DRIBBLE_TYPES[dk];
        for (let k = 0; k < dirs; k++) {
          const ang = (k / dirs) * Math.PI * 2 + (t === 1 ? Math.PI : 0);
          for (const rr of radii) {
            const r = AI.radius(W,c,true,false,dk) * rr;
            acts.push({
              kind: 'dribble', dtype: dk,
              tx: M.clamp(px[c] + Math.cos(ang) * r, 0.4, W.L - 0.4), ty: M.clamp(py[c] + Math.sin(ang) * r, 0.4, W.Wd - 0.4)
            });
          }
        }
      }
    }
    if (!acts.length) {
      // запасной вариант: короткий пас ближайшему партнёру (например, на ауте все далеко)
      let bj = -1, bd = 1e9;
      for (let j = 0; j < W.n; j++) {
        if (j === c || W.team[j] !== t) continue;
        const d = Math.hypot(px[j] - px[c], py[j] - py[c]);
        if (d < bd) { bd = d; bj = j; }
      }
      if (bj >= 0) acts.push({ kind: 'pass', type: restart === 'throw' ? 'lofted' : 'ground', to: bj });
      else acts.push({ kind: 'hold', dtype: 'carry', tx: px[c], ty: py[c] });
    }
    return acts;
  };

  AI.evalBallActions = function (W, px, py, c, restart, acts) {
    const t = W.team[c], prevAssume = W.assumeSlide;
    // соперники стоят на месте, но любой рядом может пойти в подкат — закладываем этот риск
    W.assumeSlide = 1 - t;
    try { AI.evalBallActionsRaw(W, px, py, c, restart, acts); } finally { W.assumeSlide = prevAssume; }
    return acts;
  };
  AI.evalBallActionsRaw = function (W, px, py, c, restart, acts) {
    const t = W.team[c];
    for (const a of acts) {
      const S = { sx: px, sy: py, ex: Float64Array.from(px), ey: Float64Array.from(py) };
      if (a.kind === 'dribble' || a.kind === 'hold') { S.ex[c] = a.tx; S.ey[c] = a.ty; }
      if (a.kind === 'pass' && a.qx != null) {
        const p = AI.clampTo(W, a.to, px, py, a.qx, a.qy, AI.radius(W, a.to));
        S.ex[a.to] = p[0]; S.ey[a.to] = p[1];
      }
      a.ev = AI.outcomesEV(W, S, c, AI.actionOutcomes(W, S, c, a, restart), t, false, true).ev;
    }
    return acts;
  };

  AI.choose = function (opts, temp, rng) {
    let best = opts[0];
    for (const o of opts) if (o.ev > best.ev) best = o;
    if (!temp || !rng) return best;
    const mx = best.ev; let s = 0;
    const w = opts.map((o) => { const e = Math.exp((o.ev - mx) / temp); s += e; return e; });
    let r = rng() * s;
    for (let k = 0; k < opts.length; k++) { r -= w[k]; if (r <= 0) return opts[k]; }
    return best;
  };
  AI.distribution = function (opts, temp, K) {
    let best = opts[0];
    for (const o of opts) if (o.ev > best.ev) best = o;
    if (!temp) return [{ act: best, p: 1 }];
    const mx = best.ev;
    const arr = opts.map((o) => ({ act: o, w: Math.exp((o.ev - mx) / temp) }));
    arr.sort((a, b) => b.w - a.w);
    const top = arr.slice(0, K);
    const s = top.reduce((a, b) => a + b.w, 0);
    return top.map((x) => ({ act: x.act, p: x.w / s }));
  };

  // ------------------------------------------------------------ turn planning
  // Кем управляет пользователь: в обычном режиме — одним игроком, в режиме «Тренер» — всей командой.
  AI.ctrl = (match) => match.ctrl || match.players.map((p, i) => (i === match.userIdx ? 1 : 0));
  // Игроки пользователя, которых ИИ не планирует (в «Тренере» с авто-позицией ИИ планирует всех без приказа).
  // Вратарь без приказа всегда возвращается на позицию сам (его ведёт ИИ).
  AI.skipPlan = (match, i) => AI.ctrl(match)[i] && !(match.control === 'team' && (match.idle === 'auto' || match.players[i].gk));

  AI.planTurn = function (match, W, rng) {
    rng = null; // No random choices or movement noise in matches.
    const n = W.n, u = match.userIdx, ctrl = AI.ctrl(match);
    const px = Float64Array.from(match.players.map((p) => p.x));
    const py = Float64Array.from(match.players.map((p) => p.y));
    const acts = [];
    for (let i = 0; i < n; i++) acts.push({ tx: px[i], ty: py[i], ball: null });
    const ball = match.ball, restart = match.restart ? match.restart.type : null;
    const c = ball.owner;
    let oppDist = null, forced = -1, called = null;
    const pr = match.pendingReturn;
    const isForced = c >= 0 && pr && pr.from === c && pr.to >= 0;
    if (c >= 0 && (!ctrl[c] || isForced)) {
      const t = W.team[c], prof = AI.profile(match, t);
      let options;
      if (isForced) {
        options = AI.evalBallActions(W, px, py, c, restart, [{ kind: 'pass', type: 'ground', to: pr.to, forced: true }]);
        if (ctrl[c]) forced = c;
      } else {
        const cfg = { dribDirs: prof.search ? 12 : 6, dribRadii: prof.search ? [0.45, 0.75, 1] : [0.9], noSpaceTo: u, aims: [-0.4, -0.3, -0.18, 0, 0.18, 0.3, 0.4] };
        options = AI.evalBallActions(W, px, py, c, restart, AI.genBallActions(W, px, py, c, restart, AI.aiTypes(match, t), cfg));
      }
      let ch = AI.choose(options, prof.temp, rng);
      // «Дай пас!»: партнёр отдаёт мяч пользователю, если такой пас почти не хуже лучшего варианта
      if (match.callForBall && t === match.userTeam && u >= 0 && !isForced) {
        let bp = null, bestEv = -1e9;
        for (const o of options) { if (o.ev > bestEv) bestEv = o.ev; if (o.kind === 'pass' && o.to === u && (!bp || o.ev > bp.ev)) bp = o; }
        if (!bp) called = 'none';
        else if (bp.ev >= bestEv - AI.CALL_TOL) { ch = bp; called = 'yes'; } else called = 'no';
      }
      acts[c].ball = ch;
      // для оценки ваших ходов соперник моделируется «по вероятностям», а не по его тайному выбору
      if (t !== match.userTeam) oppDist = [{ act: ch, p: 1 }];
      if (ch.kind === 'dribble' || ch.kind === 'hold') { acts[c].tx = ch.tx; acts[c].ty = ch.ty; acts[c].fixed = true; }
      if (ch.kind === 'pass' && ch.qx != null) {
        const p = AI.clampTo(W, ch.to, px, py, ch.qx, ch.qy, AI.radius(W, ch.to));
        acts[ch.to].tx = p[0]; acts[ch.to].ty = p[1]; acts[ch.to].fixed = true;
      }
    }
    AI.planMovement(match, W, px, py, acts, rng);
    const plan = { acts, oppDist, px, py, forced, called };
    if (AI.improvePlan) AI.improvePlan(match, W, plan);
    AI.autoSlide(match, W, plan);
    AI.autoPoke(match, W, plan);
    AI.autoAir(match, W, plan);
    return plan;
  };
  // Защитники под управлением ИИ: простой выход на владельца мяча его не отнимает, поэтому
  // ближайший к нему прессингующий игрок ИИ идёт в подкат (50/50, при промахе — на газоне).
  // В матче двух людей подкаты решают только люди.
  AI.autoSlide = function (match, W, plan) {
    const c = match.ball.owner;
    if (match.duel || c < 0 || (match.restart && match.restart.type)) return;
    const ctrl = AI.ctrl(match), ot = 1 - W.team[c];
    let best = -1, bd = W.m.tackleR * 1.6;
    for (let i = 0; i < W.n; i++) {
      if (W.team[i] !== ot || ctrl[i] || W.gk[i] || W.down[i]) continue;
      const d = Math.hypot(plan.acts[i].tx - plan.px[c], plan.acts[i].ty - plan.py[c]);
      if (d <= bd) { bd = d; best = i; }
    }
    if (best >= 0) { plan.acts[best].slide = true; W.slide[best] = 1; }
  };
  // Второй защитник ИИ рядом с владельцем мяча ставит линию отбора там, куда добегает (если отбор не на перезарядке).
  AI.autoPoke = function (match, W, plan) {
    const c = match.ball.owner;
    if (match.duel || c < 0 || (match.restart && match.restart.type)) return;
    const ctrl = AI.ctrl(match), ot = 1 - W.team[c];
    let best = -1, bd = W.m.tackleR * 2.4;
    for (let i = 0; i < W.n; i++) {
      if (W.team[i] !== ot || ctrl[i] || W.gk[i] || W.down[i] || plan.acts[i].slide || FC.cdLeft(match.players[i].cd, FC.POKE.key)) continue;
      const d = Math.hypot(plan.acts[i].tx - plan.px[c], plan.acts[i].ty - plan.py[c]);
      if (d <= bd) { bd = d; best = i; }
    }
    if (best >= 0) { plan.acts[best].poke = true; W.poke[best] = 1; }
  };
  // Соперник у фланга в последней трети (может навесить): защитник ИИ ближе всех к точке у ворот играет на втором этаже.
  AI.autoAir = function (match, W, plan) {
    const c = match.ball.owner;
    if (match.duel || c < 0 || (match.restart && match.restart.type === 'kickoff')) return;
    const tc = W.team[c], ot = 1 - tc, m = W.m;
    if (Model.fx(W, tc, plan.px[c]) < m.L * 0.62) return;
    const gx = ot === 0 ? (m.sureD || 3) * 1.2 : m.L - (m.sureD || 3) * 1.2, gy = m.W / 2, ctrl = AI.ctrl(match);
    let best = -1, bd = m.moveR * 1.2;
    for (let i = 0; i < W.n; i++) {
      if (W.team[i] !== ot || ctrl[i] || W.gk[i] || W.down[i] || plan.acts[i].slide || plan.acts[i].poke) continue;
      const d = Math.hypot(plan.acts[i].tx - gx, plan.acts[i].ty - gy);
      if (d <= bd) { bd = d; best = i; }
    }
    if (best >= 0) { plan.acts[best].air = true; W.air[best] = 1; }
  };

  // Вратарь ИИ не покидает свою штрафную (кроме борьбы за ничейный мяч рядом).
  AI.gkClamp = function (W, i, x, y, bx, by) {
    if (!W.gk[i] || !W.m.boxD) return [x, y];
    const t = W.team[i], m = W.m;
    let xf = Model.fx(W, t, x);
    // чем ближе мяч к воротам, тем ближе к линии стоит вратарь
    let maxD = m.boxD - 0.5;
    if (AI._ball) {
      const dB = Math.hypot(Model.fx(W, t, AI._ball.x), Model.fy(W, t, AI._ball.y) - W.Wd / 2);
      maxD = M.clamp(0.18 * dB, 2.2 * FC.gkScale(m), m.boxD - 0.5);
    }
    xf = M.clamp(xf, 0.3, maxD);
    const yy = M.clamp(y, W.Wd / 2 - m.boxW / 2 + 0.5, W.Wd / 2 + m.boxW / 2 - 0.5);
    return [t === 0 ? xf : W.L - xf, yy];
  };
  AI.moveCandidates = function (W, i, px, py, Rr, extra, level, rng) {
    const out = [[px[i], py[i]]];
    const add = (x, y) => { const p = AI.clampTo(W, i, px, py, x, y, Rr); out.push(AI.gkClamp(W, i, p[0], p[1])); };
    for (const e of extra) add(e[0], e[1]);
    const rings = level >= 3 ? [0.33, 0.66, 1.0] : level === 2 ? [0.45, 1.0] : [0.7];
    const dirs = level >= 3 ? 10 : level === 2 ? 8 : 6;
    const off = rng ? rng() * Math.PI * 2 / dirs : 0;
    rings.forEach((r, ri) => {
      for (let k = 0; k < dirs; k++) {
        const a = off + (k + ri * 0.5) / dirs * Math.PI * 2;
        add(px[i] + Math.cos(a) * Rr * r, py[i] + Math.sin(a) * Rr * r);
      }
    });
    return out;
  };

  // Ориентир — текущее положение мяча, без знания адресата будущего паса.
  AI.guardGoal = function (W, i, px, py, bx, by) {
    const t = W.team[i], mid = W.Wd / 2, depth = 0.75 * FC.gkScale(W.m);
    const x = t ? W.L - depth : depth;
    const shift = (by - mid) * depth / Math.max(depth, Model.fx(W, t, bx));
    const limit = W.m.goalW * 0.31;
    return AI.clampTo(W, i, px, py, x, mid + M.clamp(shift, -limit, limit), AI.radius(W, i));
  };
  AI.planMovement = function (match, W, px, py, acts, rng) {
    const n = W.n, ball = match.ball, c = ball.owner;
    const restart = match.restart ? match.restart.type : null;
    const bx = c >= 0 ? px[c] : ball.x, by = c >= 0 ? py[c] : ball.y;
    const att = c >= 0 ? W.team[c] : E.nearestTeam(W, px, py, bx, by);
    const ca = c >= 0 ? acts[c].ball : null;
    const qx = Float64Array.from(px), qy = Float64Array.from(py);
    for (let i = 0; i < n; i++) if (acts[i].fixed) { qx[i] = acts[i].tx; qy[i] = acts[i].ty; }
    const recv = ca && ca.kind === 'pass' && ca.qx == null ? ca.to : -1;
    const order = [];
    for (let i = 0; i < n; i++) {
      if (AI.skipPlan(match, i) || acts[i].fixed || i === c) continue;
      if (W.gk[i]) {
        const [tx, ty] = AI.guardGoal(W, i, px, py, bx, by);
        acts[i].tx = qx[i] = tx; acts[i].ty = qy[i] = ty;
        continue;
      }
      order.push(i);
    }
    const dB = (i) => Math.hypot(px[i] - bx, py[i] - by);
    order.sort((a, b) => {
      if (a === recv) return -1; if (b === recv) return 1;
      const ta = W.team[a] === att ? 0 : 1, tb = W.team[b] === att ? 0 : 1;
      if (ta !== tb) return ta - tb;
      return dB(a) - dB(b);
    });
    const vx = new Float64Array(n), vy = new Float64Array(n);
    const sX = new Float64Array(n), sY = new Float64Array(n);
    AI._ball = { x: bx, y: by };
    for (const i of order) {
      const t = W.team[i], prof = AI.profile(match, t);
      for (let k = 0; k < n; k++) {
        if (W.team[k] === t) { vx[k] = qx[k]; vy[k] = qy[k]; } else { vx[k] = px[k]; vy[k] = py[k]; }
      }
      let vb;
      if (c >= 0) {
        if (W.team[c] === t && ca && ca.kind === 'pass') vb = { owner: ca.to };
        else vb = { owner: c, restart: (W.team[c] === t && !ca) ? restart : null };
        if (W.team[c] !== t) { vx[c] = px[c]; vy[c] = py[c]; }
      } else vb = { owner: -1, x: ball.x, y: ball.y };
      const vbx = vb.owner >= 0 ? vx[vb.owner] : vb.x, vby = vb.owner >= 0 ? vy[vb.owner] : vb.y;
      Model.strategic(W, vx, vy, t, vbx, vby, att === t, sX, sY);
      const Rr = AI.radius(W, i, false, false);
      const extra = [[sX[i], sY[i]]];
      if (c >= 0 && W.team[c] !== t) {
        const ogx = t === 0 ? 0 : W.L;
        const dx = ogx - px[c], dy = W.Wd / 2 - py[c], l = Math.hypot(dx, dy) || 1;
        extra.push([px[c] + dx / l * 1.2, py[c] + dy / l * 1.2]);
      }
      if (c < 0) extra.push([ball.x, ball.y]);
      const cands = AI.moveCandidates(W, i, px, py, Rr, extra, prof.cand, rng);
      let evalAt;
      if (i === recv) {
        const Sx = Float64Array.from(vx), Sy = Float64Array.from(vy);
        Sx[i] = px[i]; Sy[i] = py[i];
        evalAt = (x, y) => {
          const ex = Float64Array.from(vx), ey = Float64Array.from(vy);
          ex[i] = x; ey[i] = y;
          const S = { sx: Sx, sy: Sy, ex, ey };
          return AI.outcomesEV(W, S, c, AI.actionOutcomes(W, S, c, ca, restart), t).ev;
        };
      } else {
        evalAt = (x, y) => { vx[i] = x; vy[i] = y; return E.value(W, vx, vy, vb, t); };
      }
      let best = -1e9, bxp = px[i], byp = py[i];
      for (const [x, y] of cands) { const v = evalAt(x, y); if (v > best) { best = v; bxp = x; byp = y; } }
      if (prof.cand >= 3) {
        const cx0 = bxp, cy0 = byp;
        for (let k = 0; k < 6; k++) {
          const a = k / 6 * Math.PI * 2;
          const p = AI.gkClamp(W, i, ...AI.clampTo(W, i, px, py, cx0 + Math.cos(a) * Rr * 0.15, cy0 + Math.sin(a) * Rr * 0.15, Rr));
          const v = evalAt(p[0], p[1]);
          if (v > best) { best = v; bxp = p[0]; byp = p[1]; }
        }
      }
      if (prof.noise > 0 && rng) {
        const nz = W.gk[i] ? prof.noise * 0.3 : prof.noise;
        const p = AI.gkClamp(W, i, ...AI.clampTo(W, i, px, py, bxp + FC.gauss(rng) * nz, byp + FC.gauss(rng) * nz, Rr));
        bxp = p[0]; byp = p[1];
      }
      qx[i] = bxp; qy[i] = byp; acts[i].tx = bxp; acts[i].ty = byp;
    }
    if (c >= 0 && ca && (ca.kind === 'pass' || ca.kind === 'shot')) {
      Model.strategic(W, qx, qy, W.team[c], qx[c], qy[c], true, sX, sY);
      const p = W.gk[c] ? AI.guardGoal(W, c, px, py, bx, by) : AI.clampTo(W, c, px, py, sX[c], sY[c], AI.radius(W, c, false, true) * 0.5);
      acts[c].tx = p[0]; acts[c].ty = p[1];
    }
  };

  // ------------------------------------------------------------ evaluation of the user's move
  AI.situation = function (match, u) {
    if (u == null) u = match.userIdx;
    const c = match.ball.owner;
    if (c >= 0 && c === u) return 'carrier';
    if (c >= 0) return match.players[c].team === match.userTeam ? 'support' : 'defend';
    return 'loose';
  };

  AI.evaluateUser = (match, W, plan, ua) => AI.evaluatePlayer(match, W, plan, match.userIdx, ua);

  // Оценка хода игрока u. ctx: { baseEx, baseEy } — куда бегут все остальные (по умолчанию — план ИИ),
  // cBall — действие владельца мяча (по умолчанию — выбор ИИ), team — режим «Тренер» (формулировки).
  AI.evaluatePlayer = function (match, W, plan, u, ua, ctx) {
    ctx = ctx || {};
    const tu = W.team[u], m = W.m;
    const px = plan.px, py = plan.py;
    const baseEx = ctx.baseEx || Float64Array.from(plan.acts.map((a) => a.tx)), baseEy = ctx.baseEy || Float64Array.from(plan.acts.map((a) => a.ty));
    const ball = match.ball, c = ball.owner, restart = match.restart ? match.restart.type : null;
    const sit = AI.situation(match, u);
    const ars = match.lvl.arsenal;
    const cBall = ctx.cBall !== undefined ? ctx.cBall : (c >= 0 ? plan.acts[c].ball : null);
    const cAct = c >= 0 ? (cBall || { kind: 'hold', dtype: 'carry', tx: baseEx[c], ty: baseEy[c] }) : null;
    const recvOf = ctx.recvOf || null;
    const vNow = E.value(W, px, py, { owner: c, x: ball.x, y: ball.y, restart, forcedTo: match.pendingReturn && match.pendingReturn.from === c ? match.pendingReturn.to : -1 }, tu);

    const evalAct = (act) => {
      const S = { sx: px, sy: py, ex: Float64Array.from(baseEx), ey: Float64Array.from(baseEy), path: ctx.paths || null };
      S.ex[u] = act.tx; S.ey[u] = act.ty;
      const bentVia = act.ball && act.ball.kind === 'dribble' ? act.ball.via : act.via;
      if (bentVia && bentVia.length) {
        const isB = !!(act.ball && act.ball.kind === 'dribble');
        const tx0 = isB ? act.ball.tx : act.tx, ty0 = isB ? act.ball.ty : act.ty;
        const pc = AI.pathClamp(W, u, px, py, [[px[u], py[u]], ...bentVia.map((q) => [q.x, q.y]), [tx0, ty0]], isB ? AI.radius(W, u, true, false, act.ball.dtype) : AI.radius(W, u));
        S.path = Object.assign({}, S.path, { [u]: pc.pts });
        S.ex[u] = pc.end[0]; S.ey[u] = pc.end[1];
        if (isB) act = Object.assign({}, act, { ball: Object.assign({}, act.ball, { tx: pc.end[0], ty: pc.end[1] }) });
      }
      W.slide[u] = act.slide ? (act.slideOut ? 2 : 1) : 0;
      W.dive[u] = act.dive && W.gk[u] ? 1 : 0;
      let r;
      if (sit === 'carrier') {
        const a = act.ball;
        if (a.kind === 'pass' && a.qx != null) {
          const p = AI.clampTo(W, a.to, px, py, a.qx, a.qy, AI.radius(W, a.to));
          S.ex[a.to] = p[0]; S.ey[a.to] = p[1];
        }
        if (a.kind === 'dribble' || a.kind === 'hold') { S.ex[u] = a.tx; S.ey[u] = a.ty; }
        if ((a.kind === 'shot' || a.kind === 'pass') && a.mx != null) { S.ex[u] = a.mx; S.ey[u] = a.my; }
        r = AI.outcomesEV(W, S, u, AI.actionOutcomes(W, S, u, a, restart, recvOf), tu, true, true);
      } else if (sit === 'support') {
        // если пас идёт на оцениваемого игрока — учитываем его приём (у альтернатив — обычный приём)
        const ca = cAct.kind === 'pass' && cAct.to === u ? Object.assign({}, cAct, { recv: act.recv || null }) : cAct;
        r = AI.outcomesEV(W, S, c, AI.actionOutcomes(W, S, c, ca, restart, recvOf), tu, true);
      } else if (sit === 'defend') {
        let ev = 0; const list = [];
        for (const d of plan.oppDist) {
          const a = d.act;
          const S2 = { sx: px, sy: py, ex: Float64Array.from(S.ex), ey: Float64Array.from(S.ey) };
          if (a.kind === 'dribble' || a.kind === 'hold') { S2.ex[c] = a.tx; S2.ey[c] = a.ty; }
          if (a.kind === 'pass' && a.qx != null && a.to !== u) {
            const p = AI.clampTo(W, a.to, px, py, a.qx, a.qy, AI.radius(W, a.to));
            S2.ex[a.to] = p[0]; S2.ey[a.to] = p[1];
          }
          const rr = AI.outcomesEV(W, S2, c, AI.actionOutcomes(W, S2, c, a, restart), tu, true);
          ev += d.p * rr.ev;
          for (const x of rr.list) list.push({ p: x.p * d.p, v: x.v, k: x.k, by: x.by });
        }
        r = { ev, list };
      } else {
        const outs = Model.looseProbs(W, S, ball.x, ball.y);
        for (const o of outs) if (o.k === 'none') { o.x = ball.x; o.y = ball.y; }
        r = AI.outcomesEV(W, S, -1, outs, tu, true);
      }
      W.slide[u] = 0; W.dive[u] = 0;
      return r;
    };

    // ---- кандидаты
    const cands = [];
    const chosen = { act: ua, chosen: true };
    cands.push(chosen);
    let natural = null;
    const bxN = c >= 0 ? px[c] : ball.x, byN = c >= 0 ? py[c] : ball.y;
    const attN = c >= 0 ? W.team[c] : E.nearestTeam(W, px, py, bxN, byN);
    const sX = new Float64Array(W.n), sY = new Float64Array(W.n);
    Model.strategic(W, px, py, tu, bxN, byN, attN === tu, sX, sY);

    if (sit !== 'carrier') {
      const Ru = AI.radius(W, u, false, false);
      const push = (x, y, slide, dive) => {
        const p = AI.clampTo(W, u, px, py, x, y, dive ? AI.diveR(W, u) : Ru);
        const cd = { act: { kind: 'move', tx: p[0], ty: p[1], slide: !!slide, dive: !!dive } };
        cands.push(cd); return cd;
      };
      push(px[u], py[u]);
      [0.3, 0.55, 0.8, 1.0].forEach((r, ri) => {
        for (let k = 0; k < 12; k++) {
          const a = (k + ri * 0.37) / 12 * Math.PI * 2;
          push(px[u] + Math.cos(a) * Ru * r, py[u] + Math.sin(a) * Ru * r);
        }
      });
      natural = push(sX[u], sY[u]);
      if (ua.recv) push(ua.tx, ua.ty); // та же точка, но с обычным приёмом
      if (sit === 'loose') push(ball.x, ball.y);
      if (sit === 'defend') {
        const ogx = tu === 0 ? 0 : W.L;
        const dx = ogx - px[c], dy = W.Wd / 2 - py[c], l = Math.hypot(dx, dy) || 1;
        push(px[c] + dx / l * 1.2, py[c] + dy / l * 1.2);
        if (ars.slide && !W.gk[u] && Math.hypot(px[c] - px[u], py[c] - py[u]) < Ru + m.tackleR * 2) {
          push(px[c], py[c], true);
          push(px[c] + dx / l * 1.5, py[c] + dy / l * 1.5, true);
        }
        // вратарь: прыжок к одной или другой штанге
        if (AI.diveR(W, u) > 0) for (const sgn of [-1, 1]) push(px[u], W.Wd / 2 + sgn * m.goalW / 2, false, true);
      }
    } else {
      const types = { pass: ars.pass, shot: ars.shot, dribble: ars.dribble };
      const acts = AI.genBallActions(W, px, py, u, restart, types, { dribDirs: 8, dribRadii: [0.5, 1.0] });
      const Ra = AI.radius(W, u, false, true);
      const runs = [[px[u], py[u]]];
      if (ua.ball && ua.ball.kind === 'pass') runs.push([ua.tx, ua.ty]);
      else {
        const gx = tu === 0 ? W.L : 0, dx = gx - px[u], dy = W.Wd / 2 - py[u], l = Math.hypot(dx, dy) || 1;
        runs.push(AI.clampTo(W, u, px, py, px[u] + dx / l * Ra * 0.8, py[u] + dy / l * Ra * 0.8, Ra));
      }
      for (const a of acts) {
        if (a.kind === 'pass') for (const r of runs) cands.push({ act: { kind: 'pass', tx: r[0], ty: r[1], ball: a } });
        else if (a.kind === 'shot') cands.push({ act: { kind: 'shot', tx: px[u], ty: py[u], ball: a } });
        else cands.push({ act: { kind: a.kind, tx: a.tx, ty: a.ty, ball: a } });
      }
      natural = null;
    }

    for (const cd of cands) { const r = evalAct(cd.act); cd.ev = r.ev; cd.list = r.list; }

    if (sit !== 'carrier') {
      // уточнение вокруг лучших точек
      const Ru = AI.radius(W, u, false, false);
      const top = cands.slice(1).sort((a, b) => b.ev - a.ev).slice(0, 3);
      for (const t0 of top) {
        for (let k = 0; k < 6; k++) {
          const a = k / 6 * Math.PI * 2;
          const p = AI.clampTo(W, u, px, py, t0.act.tx + Math.cos(a) * Ru * 0.12, t0.act.ty + Math.sin(a) * Ru * 0.12, Ru);
          const p2 = t0.act.dive ? AI.clampTo(W, u, px, py, p[0], p[1], AI.diveR(W, u)) : p;
          const cd = { act: { kind: 'move', tx: p2[0], ty: p2[1], slide: t0.act.slide, dive: t0.act.dive } };
          const r = evalAct(cd.act); cd.ev = r.ev; cd.list = r.list;
          cands.push(cd);
        }
      }
    }

    // ---- классификация
    let best = cands[0];
    for (const cd of cands) if (cd.ev > best.ev) best = cd;
    const evs = cands.map((x) => x.ev).sort((a, b) => a - b);
    const median = evs[Math.floor(evs.length / 2)];
    const worst = evs[0];
    // Потеря относительно лучшего хода, нормированная на «цену» ситуации (насколько вообще важен выбор).
    const C = AI.CAL;
    const delta = Math.max(0, best.ev - chosen.ev);
    const spread = Math.max(0, best.ev - median);
    const scale = Math.max(spread, C.smin);
    const dEff = delta / scale;
    const fracNear = cands.filter((x) => (best.ev - x.ev) / scale <= C.nearK).length / cands.length;
    const fracBest = cands.filter((x) => (best.ev - x.ev) / scale <= C.best).length / cands.length;
    const risky = AI.isRisky(W, px, py, u, ua);
    const Rref = sit === 'carrier' ? m.dribR : AI.radius(W, u, false, false);
    const nonObvious = risky.risky || (natural && Math.hypot(ua.tx - natural.act.tx, ua.ty - natural.act.ty) > 0.45 * Rref && Math.hypot(ua.tx - px[u], ua.ty - py[u]) > 0.3 * Rref);
    let cls;
    if (delta <= C.absBest || dEff <= C.best) {
      if (spread >= C.brilliantSpread && fracNear <= 0.1 && nonObvious && chosen.ev - vNow >= 0.02) cls = 'brilliant';
      else if (spread >= C.greatSpread && fracNear <= 0.1) cls = 'great';
      else cls = 'best';
    } else if (dEff <= C.good && delta < C.absMistake) cls = 'good';
    else {
      let vMax = -1e9, pUp = 0;
      for (const x of chosen.list || []) { if (x.v > vMax) vMax = x.v; if (x.v >= chosen.ev + 0.03) pUp += x.p; }
      // «интересный» — рискованное нестандартное решение с большим потенциалом
      let offbeat = sit === 'carrier' && risky.risky;
      if (sit === 'support' && !offbeat) {
        const t = W.team[u], ex = Float64Array.from(baseEx); ex[u] = ua.tx;
        const ln = lines(W, t, ex, baseEy);
        const cOwner = cAct && cAct.kind === 'pass' ? cAct.to : c;
        const ey2 = Float64Array.from(baseEy); ey2[u] = ua.ty;
        offbeat = Model.fx(W, t, ua.tx) > ln.last + 0.5 && !Model.isOffside(W, ex, ey2, u, ex[cOwner], ey2[cOwner]);
      }
      if (dEff <= C.inacc * 1.6 && delta < C.absMistake && offbeat && vMax >= best.ev && pUp >= 0.12 && pUp <= 0.65) cls = 'interesting';
      else if ((dEff <= C.inacc && delta < C.absMistake) || delta < 0.03) cls = 'inaccuracy';
      else if (dEff <= C.mistake || delta < C.absBlunder) cls = 'mistake';
      else cls = 'blunder';
    }
    let acc = Math.round(100 / (1 + Math.pow(Math.max(0, dEff) / C.accC, C.accP)));
    if (delta <= C.absBest) acc = 100;
    if (delta >= C.absMistake) acc = Math.min(acc, C.capMistake);
    if (delta >= C.absBlunder) acc = Math.min(acc, C.capBlunder);
    const res = {
      cls, delta, dEff, spread, evChosen: chosen.ev, evBest: best.ev, vNow, median, worst, acc, sit,
      chosen: ua, best: best.act, bestIsChosen: best === chosen, nCands: cands.length,
      chosenList: chosen.list, bestList: best.list, u, cBall: cAct, team: !!ctx.team, fracNear, fracBest
    };
    res.text = AI.explain(match, W, plan, res, baseEx, baseEy);
    res.risk = AI.keyRisk(match, W, res);
    return res;
  };

  // Главная причина оценки: исход, который при вашем ходе случается заметно чаще, чем при лучшем, и обходится дороже всего.
  AI.outcomeText = function (W, tu, x) {
    const nm = (i) => (W.team[i] === tu ? 'вашего №' : 'соперника №') + W.num[i];   // «мяч у …»
    const nmS = (i) => (W.team[i] === tu ? 'ваш №' : 'соперник №') + W.num[i];       // «… забирает»
    const mine = x.by != null && x.by >= 0 && W.team[x.by] === tu;
    if (x.rf) return 'срыв приёма «' + FC.RECV_TYPES[x.rf].name + '»' + (x.k === 'int' ? ' — мяч у ' + nm(x.by) : '');
    switch (x.k) {
      case 'goal': return x.v > 0 ? 'гол вашей команды' : 'гол в ваши ворота';
      case 'int': return 'перехват: мяч у ' + nm(x.by);
      case 'lost': return 'финт не прошёл — мяч у ' + nm(x.by);
      case 'tkl': return 'отбор: мяч забирает ' + nmS(x.by);
      case 'foul': return 'фол';
      case 'ok': return mine ? 'пас доходит до ' + nm(x.by) : 'пас соперника доходит до его №' + W.num[x.by];
      case 'free': return 'мяч ложится в свободную зону';
      case 'keep': return x.v < 0 ? 'соперник сохраняет мяч и проходит дальше' : 'мяч остаётся у вашей команды';
      case 'held': case 'parry': return 'сейв вратаря';
      case 'miss': return 'удар мимо';
      case 'block': return 'удар заблокирован';
      case 'off': return 'офсайд';
      case 'gain': return 'мяч подбирает ' + nmS(x.by);
      case 'loose': case 'none': return 'мяч становится ничейным';
      default: return x.k;
    }
  };
  AI.keyRisk = function (match, W, res) {
    if (res.bestIsChosen || !res.chosenList || !res.bestList || res.delta < 0.002) return null;
    const tu = W.team[res.u];
    const agg = (list) => {
      const mp = new Map();
      for (const x of list) {
        const key = x.k + ':' + (x.by != null ? x.by : '') + ':' + (x.rf || '');
        const e = mp.get(key) || { k: x.k, by: x.by, rf: x.rf, p: 0, v: 0 };
        e.v = (e.v * e.p + x.v * x.p) / ((e.p + x.p) || 1); e.p += x.p;
        mp.set(key, e);
      }
      return mp;
    };
    const A = agg(res.chosenList), B = agg(res.bestList);
    let pick = null, bw = 0;
    for (const [key, e] of A) {
      const pb = B.has(key) ? B.get(key).p : 0;
      const harm = res.evBest - e.v;
      if (harm <= 0.005 || e.p - pb < 0.03) continue;
      const w = (e.p - pb) * harm;
      if (w > bw) { bw = w; pick = { e, pb }; }
    }
    if (!pick || bw < 0.0015) {
      return 'исходы почти те же, но после вашего хода позиция команды хуже: ' +
        (res.sit === 'defend' ? 'соперникам проще атаковать следующим ходом (опека, линии паса, структура).' : 'меньше вариантов для продолжения атаки и хуже страховка.');
    }
    const t = AI.outcomeText(W, tu, pick.e);
    return t.charAt(0).toUpperCase() + t.slice(1) + ' — ' + pct(pick.e.p) + (pick.pb > 0.005 ? ' (при лучшем ходе — ' + pct(pick.pb) + ').' : ' (при лучшем ходе — почти никогда).');
  };

  AI.isRisky = function (W, px, py, u, ua) {
    const b = ua.ball;
    if (!b) return { risky: false };
    if (b.kind === 'pass' && AI.RISKY[b.type]) return { risky: true, why: 'type' };
    if (b.kind === 'shot' && AI.RISKY[b.type]) return { risky: true, why: 'type' };
    if (b.kind === 'dribble' && AI.RISKY[b.dtype]) return { risky: true, why: 'type' };
    if (b.kind === 'pass') {
      const t = W.team[u], a = Model.fx(W, t, px[u]);
      const qx = b.qx != null ? b.qx : px[b.to], qy = b.qy != null ? b.qy : py[b.to];
      const z = Model.fx(W, t, qx);
      let cnt = 0;
      for (let i = 0; i < W.n; i++) {
        if (W.team[i] === t || W.gk[i]) continue;
        const f = Model.fx(W, t, px[i]);
        if (f > a + 1 && f < z - 1 && Math.abs(py[i] - (py[u] + qy) / 2) < 15 * W.L / 105) cnt++;
      }
      if (cnt >= 2) return { risky: true, why: 'lines', cnt };
    }
    if (b.kind === 'dribble') {
      let near = 0;
      for (let i = 0; i < W.n; i++) {
        if (W.team[i] === W.team[u]) continue;
        const sd = M.segDist(px[i], py[i], px[u], py[u], b.tx, b.ty);
        if (sd.d < W.m.tackleR * 1.6) near++;
      }
      if (near >= 1) return { risky: true, why: 'takeon' };
    }
    return { risky: false };
  };

  // ------------------------------------------------------------ explanations
  const pct = (p) => Math.round(p * 100) + '%';
  const m1 = (x) => (Math.round(x * 10) / 10).toString().replace('.', ',');

  AI.dirWord = function (W, t, dx, dy) {
    const f = t === 0 ? dx : -dx, l = t === 0 ? -dy : dy;
    const a = Math.atan2(l, f) * 180 / Math.PI;
    if (a > -22 && a <= 22) return 'вперёд';
    if (a > 22 && a <= 68) return 'вперёд-влево';
    if (a > 68 && a <= 112) return 'влево';
    if (a > 112 && a <= 158) return 'назад-влево';
    if (a < -22 && a >= -68) return 'вперёд-вправо';
    if (a < -68 && a >= -112) return 'вправо';
    if (a < -112 && a >= -158) return 'назад-вправо';
    return 'назад';
  };

  AI.describe = function (match, W, px, py, act, u) {
    if (u == null) u = match.userIdx;
    const t = W.team[u];
    const b = act.ball;
    const mv = (x, y) => {
      const d = Math.hypot(x - px[u], y - py[u]);
      if (d < 0.6) return 'остаться на месте';
      return 'на ' + m1(d) + ' м ' + AI.dirWord(W, t, x - px[u], y - py[u]);
    };
    if (!b) {
      const base = Math.hypot(act.tx - px[u], act.ty - py[u]) < 0.6 ? 'Остаться на месте' : (act.dive ? 'Прыжок вратаря ' : act.slide ? (act.slideOut ? 'Подкат в аут ' : 'Подкат ') : 'Перемещение ') + mv(act.tx, act.ty);
      if (!act.recv) return base;
      const RT = FC.RECV_TYPES[act.recv.type];
      return base + ' · ' + RT.name.toLowerCase() + (act.recv.to != null ? ' на №' + W.num[act.recv.to] : '');
    }
    if (b.kind === 'hold') return 'Придержать мяч';
    if (b.kind === 'dribble') return FC.DRIBBLE_TYPES[b.dtype || 'carry'].name + ' ' + mv(b.tx, b.ty);
    if (b.kind === 'pass') {
      const T = FC.PASS_TYPES[b.type];
      const pre = b.mx != null && !T.feint && Math.hypot(b.mx - px[u], b.my - py[u]) > 0.6 ? 'Ведение ' + mv(b.mx, b.my) + ', затем ' + T.name.toLowerCase() : T.name;
      return pre + ' на №' + W.num[b.to] + (b.free ? ' (в свободную зону)' : b.qx != null ? ' (в зону)' : '');
    }
    if (b.kind === 'shot') {
      const T = FC.SHOT_TYPES[b.type];
      const off = b.aimY - W.Wd / 2, side = py[u] - W.Wd / 2;
      let where = 'по центру';
      if (Math.abs(off) > 0.12 * W.m.goalW) where = (Math.sign(off) === Math.sign(side) || Math.abs(side) < 1) ? 'в ближний угол' : 'в дальний угол';
      return (b.mx != null && Math.hypot(b.mx - px[u], b.my - py[u]) > 0.6 ? 'Ведение ' + mv(b.mx, b.my) + ' и удар ' : 'Удар ') + T.name.toLowerCase() + ' ' + where;
    }
    return '—';
  };

  function lines(W, t, ex, ey) {
    const ot = 1 - t, xs = [];
    for (let i = 0; i < W.n; i++) if (W.team[i] === ot && !W.gk[i]) xs.push(Model.fx(W, t, ex[i]));
    xs.sort((a, b) => b - a);
    const k1 = Math.max(1, Math.round(xs.length * 0.4)), k2 = Math.max(1, Math.round(xs.length * 0.3));
    const avg = (a) => a.reduce((s, v) => s + v, 0) / (a.length || 1);
    return { def: avg(xs.slice(0, k1)), mid: avg(xs.slice(k1, k1 + k2)), last: xs[0] };
  }

  AI.moveFeatures = function (match, W, plan, sit, act, baseEx, baseEy, u, cAct) {
    if (u == null) u = match.userIdx;
    const t = W.team[u], ot = 1 - t, m = W.m;
    const c0 = match.ball.owner;
    if (cAct === undefined) cAct = c0 >= 0 ? plan.acts[c0].ball : null;
    const ex = Float64Array.from(baseEx), ey = Float64Array.from(baseEy);
    ex[u] = act.tx; ey[u] = act.ty;
    const c = match.ball.owner;
    const f = { x: ex[u], y: ey[u] };
    let nd = 1e9;
    for (let i = 0; i < W.n; i++) if (W.team[i] === ot) nd = Math.min(nd, Math.hypot(ex[i] - ex[u], ey[i] - ey[u]));
    f.open = nd;
    let td = 1e9, ti = -1;
    for (let i = 0; i < W.n; i++) {
      if (i === u || W.team[i] !== t || W.gk[i]) continue;
      const d = Math.hypot(ex[i] - ex[u], ey[i] - ey[u]);
      if (d < td) { td = d; ti = i; }
    }
    f.mateD = td; f.mate = ti;
    f.xt = Model.xT(W, t, ex[u], ey[u]);
    const bx = c >= 0 ? ex[c] : match.ball.x, by = c >= 0 ? ey[c] : match.ball.y;
    const att = c >= 0 ? W.team[c] : E.nearestTeam(W, ex, ey, bx, by);
    const sX = new Float64Array(W.n), sY = new Float64Array(W.n);
    Model.strategic(W, ex, ey, t, bx, by, att === t, sX, sY);
    f.roleDev = Math.hypot(ex[u] - sX[u], ey[u] - sY[u]);
    const disc = FC.LINE_DISC[W.line[u]];
    f.roleTol = (att === t ? disc.tolA : disc.tolD) * W.L / 105;
    if (sit === 'support') {
      let nxt = c;
      const a = cAct;
      if (a && a.kind === 'pass') nxt = a.to;
      f.toUser = !!(a && a.kind === 'pass' && a.to === u);
      f.next = nxt !== u ? nxt : c; // кто отдаёт пас на игрока
      if (nxt !== u) {
        f.offside = Model.isOffside(W, ex, ey, u, ex[nxt], ey[nxt]);
        const outs = Model.passProbs(W, { sx: ex, sy: ey, ex, ey }, nxt, ex[u], ey[u], 'ground', u, { offside: true });
        f.passP = outs.filter((o) => o.k === 'ok').reduce((s, o) => s + o.p, 0);
        f.nextNum = W.num[nxt];
      }
      const ln = lines(W, t, ex, ey), uf = Model.fx(W, t, ex[u]);
      f.between = uf > ln.mid + 1 && uf < ln.def - 1;
      f.behind = !f.offside && uf > ln.last + 0.5;
    }
    if (sit === 'defend' && c >= 0) {
      f.pressD = Math.hypot(ex[u] - ex[c], ey[u] - ey[c]);
      // перекрытие линий паса: насколько ваше присутствие снижает шанс паса на каждого соперника
      let bestRed = 0, bestJ = -1;
      for (let j = 0; j < W.n; j++) {
        if (W.team[j] !== ot || j === c || W.gk[j]) continue;
        const S = { sx: ex, sy: ey, ex, ey };
        const p1 = Model.passProbs(W, S, c, ex[j], ey[j], 'ground', j, { offside: true }).filter((o) => o.k === 'ok').reduce((s, o) => s + o.p, 0);
        const wasDown = W.down[u];
        W.down[u] = 1;
        const p0 = Model.passProbs(W, S, c, ex[j], ey[j], 'ground', j, { offside: true }).filter((o) => o.k === 'ok').reduce((s, o) => s + o.p, 0);
        W.down[u] = wasDown;
        const red = (p0 - p1) * (0.3 + Model.xT(W, ot, ex[j], ey[j]) * 8);
        if (red > bestRed) { bestRed = red; bestJ = j; f.laneP = p0 - p1; }
      }
      f.laneJ = bestJ; f.laneScore = bestRed;
      let dj = -1, dv = 0;
      for (let j = 0; j < W.n; j++) {
        if (W.team[j] !== ot || j === c || W.gk[j]) continue;
        const v = Model.xT(W, ot, ex[j], ey[j]);
        if (v > dv) { dv = v; dj = j; }
      }
      if (dj >= 0) {
        f.dangerJ = dj; f.dangerD = Math.hypot(ex[u] - ex[dj], ey[u] - ey[dj]);
        let md = 1e9;
        for (let i = 0; i < W.n; i++) if (W.team[i] === t) md = Math.min(md, Math.hypot(ex[i] - ex[dj], ey[i] - ey[dj]));
        f.dangerFree = md > m.markR * 1.6;
      }
    }
    if (W.gk[u]) {
      const g = Model.idealGK(m, W.L, W.Wd, Model.fx(W, ot, bx), Model.fy(W, ot, by));
      const gx = ot === 0 ? g.x : W.L - g.x, gy = ot === 0 ? g.y : W.Wd - g.y;
      f.gkDev = Math.hypot(ex[u] - gx, ey[u] - gy);
    }
    if (sit === 'loose') {
      const outs = Model.looseProbs(W, { sx: plan.px, sy: plan.py, ex, ey }, match.ball.x, match.ball.y);
      f.gainP = outs.filter((o) => o.k === 'gain' && W.team[o.by] === t).reduce((s, o) => s + o.p, 0);
      f.userGain = outs.some((o) => o.k === 'gain' && o.by === u);
    }
    return f;
  };

  function succ(list, kinds) { return (list || []).filter((x) => kinds.includes(x.k)).reduce((s, x) => s + x.p, 0); }

  AI.explain = function (match, W, plan, res, baseEx, baseEy) {
    const u = res.u != null ? res.u : match.userIdx, px = plan.px, py = plan.py, m = W.m;
    const out = [];
    const cA = res.chosen, bA = res.best;
    const role = FC.ROLES[W.role[u]];
    const dChosen = AI.describe(match, W, px, py, cA, u);
    const dBest = AI.describe(match, W, px, py, bA, u);
    const Y = (you, he) => (res.team ? he : you); // «вы» в обычном режиме, «он» — в режиме «Тренер»
    if (res.sit === 'carrier') {
      const sk = (a, list) => {
        if (!a.ball) return 0;
        if (a.ball.kind === 'pass') return succ(list, ['ok', 'free']);
        if (a.ball.kind === 'shot') return succ(list, ['goal']);
        return succ(list, ['keep']);
      };
      const sc = sk(cA, res.chosenList), sb = sk(bA, res.bestList);
      const word = cA.ball.kind === 'pass' ? 'пас дойдёт' : cA.ball.kind === 'shot' ? 'гол' : 'сохранить мяч';
      const wordB = bA.ball.kind === 'pass' ? 'пас дойдёт' : bA.ball.kind === 'shot' ? 'гол' : 'сохранить мяч';
      const scM = sk(cA, res.chosenList), sbM = sk(bA, res.bestList);
      res.metric = { mine: word + ' ' + pct(scM), best: wordB + ' ' + pct(sbM) + (cA.ball.kind === bA.ball.kind && sbM + 0.02 < scM ? ' — рискованнее, но выгоднее' : '') };
      res.lane = null;
      out.push(Y('Ваш выбор: ', 'Выбор: ') + dChosen.toLowerCase() + '. Шанс «' + word + '» — ' + pct(sc) + '.');
      if (cA.ball.kind === 'shot') {
        const pm = succ(res.chosenList, ['miss']), ps = succ(res.chosenList, ['held', 'parry']), pb = succ(res.chosenList, ['block']);
        out.push('Мимо — ' + pct(pm) + ', сейв — ' + pct(ps) + ', блок — ' + pct(pb) + '. Мяч летит не точно в прицел: разброс зависит от удара, дистанции, угла и давления.');
      }
      if (cA.ball.kind === 'pass') {
        const pi = succ(res.chosenList, ['int', 'lost']);
        if (pi > 0.25) out.push('Высокий риск потери: перехват или срыв — ' + pct(pi) + '.');
        if (cA.ball.type === 'feint') { const pl = succ(res.chosenList, ['lost']); out.push('Финт срывается в ' + pct(pl) + ' случаев.'); }
        if (succ(res.chosenList, ['off']) > 0.2) out.push('Партнёр в офсайде — пас бессмыслен.');
      }
      if (!['best', 'great', 'brilliant'].includes(res.cls)) {
        const bw = bA.ball.kind === 'pass' ? 'пас дойдёт' : bA.ball.kind === 'shot' ? 'гол' : 'сохранить мяч';
        let why = '';
        if (bA.ball.kind === 'pass' && cA.ball.kind !== 'pass') why = ' Партнёр №' + W.num[bA.ball.to] + ' был в лучшей позиции — его нужно было «реализовать».';
        else if (bA.ball.kind === 'dribble' && cA.ball.kind === 'pass') why = ' Здесь уместнее было обыграть самому: впереди свободная зона, а пас рискованнее.';
        else if (bA.ball.kind === 'shot' && cA.ball.kind !== 'shot') why = ' Это был момент для удара.';
        else if (cA.ball.kind === 'shot' && bA.ball.kind !== 'shot') why = ' Удар здесь слишком оптимистичен.';
        out.push('Лучше: ' + dBest.toLowerCase() + ' (шанс «' + bw + '» — ' + pct(sb) + ').' + why);
      } else if (cA.ball.kind === 'dribble') {
        out.push('Обыгрыш уместен: пасы здесь давали меньше.');
      }
    } else {
      const fc = AI.moveFeatures(match, W, plan, res.sit, cA, baseEx, baseEy, u, res.cBall);
      const fb = res.bestIsChosen ? fc : AI.moveFeatures(match, W, plan, res.sit, bA, baseEx, baseEy, u, res.cBall);
      // главный показатель позиции — для мини-схемы «как лучше» и строки «что меняется»
      const metricOf = (f, list) => {
        if (W.gk[u] && f.gkDev != null) return 'до лучшей точки вратаря ' + m1(f.gkDev) + ' м';
        if (res.sit === 'support') {
          if (f.offside) return 'офсайд';
          if (f.toUser) return 'пас до ' + Y('вас', 'него') + ' дойдёт ' + pct((list || []).filter((x) => x.k === 'ok').reduce((s, x) => s + x.p, 0));
          if (f.passP != null) return 'пас на ' + Y('вас', 'него') + ' ' + pct(f.passP);
          return 'угроза ' + m1(f.xt * 100);
        }
        if (res.sit === 'defend') {
          if (f.pressD != null && f.pressD < m.tackleR * 1.8) return 'прессинг, ' + m1(f.pressD) + ' м до мяча';
          if (f.laneJ >= 0 && f.laneP > 0.05) return 'режет пас на №' + W.num[f.laneJ] + ' (−' + pct(f.laneP) + ')';
          if (f.dangerJ >= 0 && f.dangerD < m.markR * 1.5) return 'опекает №' + W.num[f.dangerJ];
          return 'до своей зоны ' + m1(f.roleDev) + ' м';
        }
        if (res.sit === 'loose') return f.userGain ? 'успевает к мячу' : 'не успевает к мячу';
        return '';
      };
      res.metric = { mine: metricOf(fc, res.chosenList), best: metricOf(fb, res.bestList) };
      const cOw = match.ball.owner;
      res.lane = res.sit === 'support' ? { from: fc.next } : res.sit === 'defend' && cOw >= 0 ? { carrier: cOw, mine: fc.laneJ, best: fb.laneJ } : null;
      if (W.gk[u] && fc.gkDev > 3.5 * FC.gkScale(m) + 1) out.push('Вратарь далеко от оптимальной точки (' + m1(fc.gkDev) + ' м) — ворота открыты для удара.');
      if (res.sit === 'support') {
        if (fc.offside) out.push(Y('Вы в офсайде — пас на вас невозможен.', 'Офсайд — пас на него невозможен.'));
        else if (fc.passP != null) out.push(Y('Пас на вас от №', 'Пас на него от №') + fc.nextNum + ' дошёл бы с вероятностью ' + pct(fc.passP) + '; ближайший соперник в ' + m1(fc.open) + ' м.');
        if (cA.recv && res.cBall && res.cBall.kind === 'pass' && res.cBall.to === u) {
          const RT = FC.RECV_TYPES[cA.recv.type];
          if (cA.recv.to != null) {
            const pk = res.chosenList.filter((x) => x.k === 'ok' && x.by === cA.recv.to).reduce((s, x) => s + x.p, 0);
            out.push('«' + RT.name + '» на №' + W.num[cA.recv.to] + ': мяч дойдёт до него в ' + pct(pk) + ' случаев (если пас придёт к ' + Y('вам', 'нему') + ').');
          } else {
            const pf = res.chosenList.filter((x) => x.rf).reduce((s, x) => s + x.p, 0);
            out.push('«' + RT.name + '»: срыв в ' + pct(pf) + ' случаев.');
          }
        }
        if (fc.toUser && !res.team) out.push('Партнёр отдавал пас именно вам — вы заслужили его позицией.');
        if (fc.between && !fc.offside) out.push(Y('Вы открылись', 'Открылся') + ' между линиями соперника.');
        if (fc.behind) out.push('Забегание за спину последнему защитнику.');
      }
      if (res.sit === 'defend') {
        if (fc.pressD != null && fc.pressD < m.tackleR * 1.8) out.push(Y('Вы прессингуете владельца мяча (', 'Прессинг владельца мяча (') + m1(fc.pressD) + ' м).');
        if (fc.laneJ >= 0 && fc.laneP > 0.08) out.push(Y('Вы перекрываете', 'Перекрывает') + ' линию паса на №' + W.num[fc.laneJ] + ' (−' + pct(fc.laneP) + ' к шансу паса).');
        if (fc.dangerFree && fc.dangerJ >= 0) out.push('№' + W.num[fc.dangerJ] + ' соперника остался без опеки в опасной зоне.');
      }
      if (res.sit === 'loose') out.push(fc.userGain ? Y('Вы успеваете', 'Успевает') + ' к ничейному мячу.' : (fc.gainP > 0.5 ? 'Мяч подберёт ваша команда.' : 'Соперник раньше у мяча.'));
      if (fc.mateD < m.minSpace * 0.55 && fc.mate >= 0) out.push('Слишком близко к №' + W.num[fc.mate] + ' (' + m1(fc.mateD) + ' м) — ' + Y('вы перекрыли', 'перекрыл') + ' зону партнёра.');
      if (fc.roleDev > fc.roleTol * 1.3) out.push('Для роли «' + role.name + '» ' + Y('вы далеко', 'далеко') + ' от своей зоны (' + m1(fc.roleDev) + ' м).');
      if (!['best', 'great', 'brilliant'].includes(res.cls)) {
        const why = [];
        if (res.sit === 'support') {
          if (fc.offside && !fb.offside) why.push('без офсайда');
          if (fb.passP != null && fc.passP != null && fb.passP - fc.passP > 0.08) why.push(Y('пас на вас ', 'пас на него ') + pct(fb.passP) + ' вместо ' + pct(fc.passP));
          if (fb.xt - fc.xt > 0.01) why.push('опаснее зона (угроза ' + m1(fb.xt * 100) + ' против ' + m1(fc.xt * 100) + ')');
          if (fb.between && !fc.between) why.push('между линиями');
          if (fb.behind && !fc.behind) why.push('за спину защите');
        }
        if (res.sit === 'defend') {
          if (fb.laneJ >= 0 && (fb.laneScore || 0) > (fc.laneScore || 0) + 0.02) why.push('перекрывает пас на №' + W.num[fb.laneJ]);
          if (fb.pressD != null && fc.pressD != null && fb.pressD < m.tackleR * 1.8 && fc.pressD >= m.tackleR * 1.8) why.push('давит на владельца мяча');
        }
        if (fb.mateD > fc.mateD + 2 && fc.mateD < m.minSpace * 0.55) why.push('не мешает партнёру');
        if (fb.roleDev + 2 < fc.roleDev && fc.roleDev > fc.roleTol) why.push('ближе к зоне своей роли');
        if (W.gk[u] && fb.gkDev + 1 < fc.gkDev) why.push('надёжнее закрывает ворота');
        if (res.sit === 'loose' && fb.userGain && !fc.userGain) why.push('успевает к мячу');
        out.push('Лучше: ' + dBest.toLowerCase() + (why.length ? ' — ' + why.join(', ') + '.' : '.'));
      }
    }
    return out;
  };
  // Bounded tactical search from the public position only. Never reads user orders.
  AI.tacticalState = function (W, px, py, acts, c, a) {
    const S = { sx: px, sy: py, ex: Float64Array.from(acts.map(x => x.tx)), ey: Float64Array.from(acts.map(x => x.ty)) };
    if (a.kind === 'dribble' || a.kind === 'hold') { S.ex[c] = a.tx; S.ey[c] = a.ty; }
    if ((a.kind === 'shot' || a.kind === 'pass') && a.mx != null) { S.ex[c] = a.mx; S.ey[c] = a.my; }
    if (a.kind === 'pass' && a.qx != null) {
      const p = AI.clampTo(W, a.to, px, py, a.qx, a.qy, AI.radius(W, a.to));
      S.ex[a.to] = p[0]; S.ey[a.to] = p[1];
    }
    return S;
  };
  AI.tacticalResult = function (W, S, c, a, restart, t) {
    // по матожиданию: в единоборстве 50/50 учитываются обе ветки, r и o — самой вероятной
    let value = 0, top = null;
    const outs = AI.actionOutcomes(W, S, c, a, restart);
    S = AI.feintState(S, c, outs);
    for (const l of Model.leaves(outs)) {
      const r = R.applyOutcome(W, S, c, l.o, null);
      const goal = r.goalFor >= 0 ? r.goalFor : r.penFor;
      value += l.p * (goal >= 0 ? (goal === t ? 1 : -1) : 0.96 * M.clamp(E.value(W, r.px, r.py, r.ball, t), -1, 1));
      if (!top || l.p > top.p) top = { p: l.p, r, o: l.o };
    }
    return { value, r: top.r, o: top.o };
  };
  AI.tacticalOptions = function (match, W, px, py, acts, c, restart, count, include) {
    const t = W.team[c];
    const forced = match.pendingReturn && match.pendingReturn.from === c;
    if (forced) return [{ kind: 'pass', type: 'ground', to: match.pendingReturn.to, forced: true }];
    const opts = AI.genBallActions(W, px, py, c, restart, match.ctrl[c] ? match.lvl.arsenal : AI.aiTypes(match, t), {
      dribDirs: 12, dribRadii: [0.45, 0.75, 1], aims: [-0.4, -0.3, -0.18, 0, 0.18, 0.3, 0.4]
    });
    for (const a of opts) a.ev = AI.tacticalResult(W, AI.tacticalState(W, px, py, acts, c, a), c, a, restart, t).value;
    opts.sort((a,b) => b.ev-a.ev);
    // Include different tactical families instead of filling the beam with near-identical shots.
    const selected = [], seen = new Set();
    for (const a of opts) {
      const key = a.kind + ':' + (a.to == null ? '' : a.to);
      if (!seen.has(key)) { selected.push(a); seen.add(key); }
      if (selected.length >= Math.ceil(count / 2)) break;
    }
    for (const a of opts) { if (selected.length >= count) break; if (!selected.includes(a)) selected.push(a); }
    if (include && !selected.includes(include)) selected.push(include);
    return selected;
  };
  AI.defendOptions = function (match, W, px, py, acts, c, options, restart, team, depth, hypothetical) {
    const attackers = 1 - team;
    const ids = [];
    for (let i=0;i<W.n;i++) if (!W.gk[i] && W.team[i] === team && (hypothetical || !AI.skipPlan(match,i))) ids.push(i);
    ids.sort((a,b) => (Math.hypot(px[a]-px[c],py[a]-py[c])-Math.hypot(px[b]-px[c],py[b]-py[c])));
    const active = ids.slice(0,depth >= 2 ? 5 : 3);
    const objective = () => {
      let worst=-Infinity, sum=0;
      for (const a of options) {
        const v=AI.tacticalResult(W,AI.tacticalState(W,px,py,acts,c,a),c,a,restart,attackers).value;
        worst=Math.max(worst,v); sum+=v;
      }
      return worst + 0.02 * sum / options.length;
    };
    for (const i of active) {
      const extra=[[acts[i].tx,acts[i].ty],[px[c],py[c]]];
      const gx=team===0?0:W.L;
      extra.push([(px[c]+gx)/2,(py[c]+W.Wd/2)/2]);
      for (const a of options) {
        if (a.kind==='pass') {
          const x=a.qx!=null?a.qx:acts[a.to].tx, y=a.qy!=null?a.qy:acts[a.to].ty;
          extra.push([x,y],[(px[c]+x)/2,(py[c]+y)/2]);
        } else if(a.kind==='dribble') extra.push([a.tx,a.ty]);
      }
      AI._ball={x:px[c],y:py[c]};
      const candidates=AI.moveCandidates(W,i,px,py,AI.radius(W,i),extra,1,null);
      let best=objective(), bx=acts[i].tx, by=acts[i].ty;
      for(const [x,y] of candidates) {
        acts[i].tx=x; acts[i].ty=y;
        const value=objective();
        if(value<best-1e-10) {best=value;bx=x;by=y;}
      }
      acts[i].tx=bx;acts[i].ty=by;
    }
    return acts;
  };
  AI.continuationValue = function (match, W, r, team) {
    const c=r.ball && r.ball.owner;
    if(c==null || c<0) return E.value(W,r.px,r.py,r.ball,team);
    const next=Object.assign({},match,{
      players:match.players.map((p,i)=>Object.assign({},p,{x:r.px[i],y:r.py[i],down:0})),
      ball:r.ball,restart:r.restart?{type:r.restart,team:W.team[c]}:null,
      pendingReturn:r.ball.forcedTo>=0?{from:c,to:r.ball.forcedTo}:null,
      ctrl:match.ctrl.map(()=>0)
    });
    W=Model.makeWorld(next);
    const acts=next.players.map(p=>({tx:p.x,ty:p.y,ball:null}));
    const restart=r.restart||null;
    const opts=AI.tacticalOptions(next,W,r.px,r.py,acts,c,restart,3,null);
    let best=-Infinity;
    for(const a of opts) {
      const trial=acts.map(x=>Object.assign({},x)); trial[c].ball=a;
      if(a.kind==='dribble'||a.kind==='hold') {trial[c].tx=a.tx;trial[c].ty=a.ty;trial[c].fixed=true;}
      if(a.kind==='pass'&&a.qx!=null) {trial[a.to].tx=a.qx;trial[a.to].ty=a.qy;trial[a.to].fixed=true;}
      AI.planMovement(next,W,r.px,r.py,trial,null);
      AI.defendOptions(next,W,r.px,r.py,trial,c,[a],restart,1-W.team[c],1,true);
      const value=AI.tacticalResult(W,AI.tacticalState(W,r.px,r.py,trial,c,a),c,a,restart,W.team[c]).value;
      best=Math.max(best,value);
    }
    return W.team[c]===team?best:-best;
  };
  AI.improvePlan = function (match, W, plan) {
    const c=match.ball.owner;
    if(c<0) return;
    const t=W.team[c], depth=AI.profile(match,t).search||0;
    const restart=match.restart?match.restart.type:null, px=plan.px, py=plan.py;
    if(depth && plan.acts[c].ball && plan.forced<0 && plan.called!=='yes') {
      const opts=AI.tacticalOptions(match,W,px,py,plan.acts,c,restart,depth>=2?10:6,plan.acts[c].ball);
      const ranked=[];
      for(const a of opts) {
        const acts=match.players.map(p=>({tx:p.x,ty:p.y,ball:null})); acts[c].ball=a;
        if(a.kind==='dribble'||a.kind==='hold') {acts[c].tx=a.tx;acts[c].ty=a.ty;acts[c].fixed=true;}
        if(a.kind==='pass'&&a.qx!=null) {acts[a.to].tx=a.qx;acts[a.to].ty=a.qy;acts[a.to].fixed=true;}
        AI.planMovement(match,W,px,py,acts,null);
        const defense=acts.map(x=>Object.assign({},x));
        AI.defendOptions(match,W,px,py,defense,c,[a],restart,1-t,depth,true);
        const tested=AI.tacticalResult(W,AI.tacticalState(W,px,py,defense,c,a),c,a,restart,t);
        ranked.push({acts,tested,value:tested.value});
      }
      ranked.sort((a,b)=>b.value-a.value);
      const finalists=ranked.slice(0,depth>=2?4:1);
      if(depth>=2) for(const it of finalists) {
        if(it.tested.r.goalFor<0 && it.tested.r.penFor<0) {
          it.value=0.25*it.value+0.75*0.96*AI.continuationValue(match,W,it.tested.r,t);
        }
      }
      finalists.sort((a,b)=>b.value-a.value);
      plan.acts=finalists[0].acts;
      if(t!==match.userTeam) plan.oppDist=[{act:plan.acts[c].ball,p:1}];
    }
    const defender=1-t, defensiveDepth=AI.profile(match,defender).search||0;
    if(defensiveDepth) {
      const threats=AI.tacticalOptions(match,W,px,py,plan.acts,c,restart,defensiveDepth>=2?8:5,plan.acts[c].ball);
      AI.defendOptions(match,W,px,py,plan.acts,c,threats,restart,defender,defensiveDepth,false);
    }
  };

})(typeof window !== 'undefined' ? window : globalThis);

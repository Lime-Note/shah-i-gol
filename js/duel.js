/* MatchLab — матч двух людей: розыгрыш хода по приказам обеих сторон, оценка, проверка присланных данных.
   Ход считает только хозяин матча, гость получает готовый результат: разные браузеры могут
   по-разному округлять числа, и два независимых расчёта со временем разошлись бы. */
(function (G) {
  'use strict';
  const FC = G.FC, M = FC.M;
  const D = FC.Duel = {};
  const copy = (x) => JSON.parse(JSON.stringify(x));
  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const num = (v, def) => (typeof v === 'number' && Number.isFinite(v) ? v : def === undefined ? 0 : def);
  const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
  const bad = (text) => { throw new Error(text); };

  // ------------------------------------------------------------ проверка данных от второго игрока
  D.cleanName = (s) => (String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f​-‏‪-‮]/g, '').trim().slice(0, 24) || 'Друг');

  D.cleanCfg = function (c) {
    if (!c || !has(FC.MODES, c.mode) || !has(FC.RULES, c.rules) || !has(FC.LENGTHS, c.length)) bad('Неизвестные настройки матча');
    const forms = FC.FORMATIONS[c.mode], first = Object.keys(forms)[0];
    return {
      mode: c.mode, rules: c.rules === 'cup' && c.mode !== '5v5' ? 'fifa' : c.rules, length: c.length, idle: c.idle === 'stay' ? 'stay' : 'auto',
      formation: has(forms, c.formation) ? c.formation : first, oppFormation: has(forms, c.oppFormation) ? c.oppFormation : first,
      first: c.first === 1 ? 1 : 0, clock: has(FC.CLOCKS, c.clock) ? c.clock : 'none', rated: c.rated !== false,
      stage: c.stage === 'playoff' ? 'playoff' : 'group'
    };
  };
  // Рейтинги сторон на начало матча [белые, чёрные]; null — матч без рейтинга.
  D.cleanRate = (r) => (Array.isArray(r) && r.length === 2 && r.every(isNum) ? r.map((v) => Math.round(M.clamp(v, 100, 4000))) : null);
  D.cleanTactics = (t) => ({
    tempo: t && has(FC.Tactics.tempo, t.tempo) ? t.tempo : 'balanced',
    defense: t && ['compact', 'press'].includes(t.defense) ? t.defense : 'balanced'
  });

  // ------------------------------------------------------------ часы
  // ms — остаток [белые, чёрные] на момент t, run — чьи часы идут. Ведёт их хозяин, гость только показывает.
  const K = D.Clock = {
    create(id, now) { const c = FC.CLOCKS[id]; return c && c.base ? { ms: [c.base, c.base], run: [false, false], t: now } : null; },
    left: (c, s, now) => Math.max(0, c.ms[s] - (c.run[s] ? Math.max(0, now - c.t) : 0)),
    set(c, run, now) { c.ms = [K.left(c, 0, now), K.left(c, 1, now)]; c.run = [!!run[0], !!run[1]]; c.t = now; },
    add(c, id, now) { K.set(c, c.run, now); c.ms = c.ms.map((v) => v + FC.CLOCKS[id].inc); },
    // Сторона, у которой время вышло, или -1.
    fallen(c, now) { const s = K.left(c, 0, now) <= K.left(c, 1, now) ? 0 : 1; return c.run[s] && K.left(c, s, now) <= 0 ? s : -1; },
    clean(m, now) { const v = (i) => M.clamp(num(m.ms && m.ms[i]), 0, 86400000); return { ms: [v(0), v(1)], run: [!!(m.run && m.run[0] === true), !!(m.run && m.run[1] === true)], t: now }; },
    text(ms) { const s = Math.floor(ms / 1000); return ms < 10000 ? (Math.floor(ms / 100) / 10).toFixed(1).replace('.', ',') : Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }
  };

  function cleanBall(match, i, b) {
    if (!b) return null;
    const ars = match.lvl.arsenal, m = match.m, p = match.players[i];
    const mate = (j) => Number.isInteger(j) && j !== i && match.players[j] && match.players[j].team === p.team;
    if (b.kind === 'pass') {
      if (!mate(b.to) || !ars.pass.includes(b.type)) return null;
      const o = { kind: 'pass', type: b.type, to: b.to };
      if (b.type==='ground' && isNum(b.bend) && b.bend) o.bend=M.clamp(b.bend,-.28,.28);
      if (isNum(b.qx) && isNum(b.qy)) { o.qx = b.qx; o.qy = b.qy; if (b.free === true) o.free = true; }
      // ведение перед пасом или шаг финта, выбранный игроком
      if (isNum(b.mx) && isNum(b.my)) { o.mx = M.clamp(b.mx, 0, m.L); o.my = M.clamp(b.my, 0, m.W); }
      return o;
    }
    if (b.kind === 'shot') {
      if (!ars.shot.includes(b.type)) return null;
      const inner = m.goalW / 2;
      const o = { kind: 'shot', type: b.type, aimY: M.clamp(num(b.aimY, m.W / 2), m.W / 2 - inner, m.W / 2 + inner) };
      if (isNum(b.mx) && isNum(b.my)) { o.mx = M.clamp(b.mx, 0, m.L); o.my = M.clamp(b.my, 0, m.W); }
      return o;
    }
    if (b.kind === 'dribble' || b.kind === 'hold') {
      const o = { kind: b.kind, dtype: ars.dribble.includes(b.dtype) ? b.dtype : 'carry', tx: num(b.tx, p.x), ty: num(b.ty, p.y) };
      const v = cleanVia(m, b.via); if (v && b.kind === 'dribble') o.via = v;
      return o;
    }
    return null;
  }
  // точки изгиба пути: не больше двух, внутри поля
  function cleanVia(m, via) {
    if (!Array.isArray(via) || !via.length) return null;
    const out = via.slice(0, 2).filter((q) => q && isNum(q.x) && isNum(q.y)).map((q) => ({ x: M.clamp(q.x, 0, m.L), y: M.clamp(q.y, 0, m.W) }));
    return out.length ? out : null;
  }
  function cleanAct(match, i, a) {
    const p = match.players[i], o = { tx: num(a.tx, p.x), ty: num(a.ty, p.y) };
    const v = cleanVia(match.m, a.via); if (v) o.via = v;
    const b = cleanBall(match, i, a.ball); if (b) o.ball = b;
    if (a.slide === true) o.slide = true;
    if (a.slide === true && a.slideOut === true) o.slideOut = true;
    if (a.dive === true && p.gk) o.dive = true;
    if (a.poke === true && !p.gk && a.slide !== true) o.poke = true;
    if (a.air === true && !p.gk && a.slide !== true && a.poke !== true) o.air = true;
    if (a.auto === true) o.auto = true;
    if (a.autoMove === true) o.autoMove = true;
    const r = a.recv;
    if (r && match.lvl.arsenal.recv.includes(r.type)) {
      const mate = Number.isInteger(r.to) && r.to !== i && match.players[r.to] && match.players[r.to].team === p.team;
      if (r.type === 'volley') o.recv = { type: 'volley', aimY: M.clamp(num(r.aimY, match.m.W / 2), match.m.W / 2 - match.m.goalW / 2, match.m.W / 2 + match.m.goalW / 2) };
      else if (mate) o.recv = { type: r.type, to: r.to };
      else if (isNum(r.dx) && isNum(r.dy)) {
        o.recv = { type: r.type, dx: r.dx, dy: r.dy };
        if (isNum(r.qx) && isNum(r.qy) && FC.RECV_TYPES[r.type].pick === 'mate') {
          o.recv.qx = M.clamp(r.qx,0,match.m.L); o.recv.qy = M.clamp(r.qy,0,match.m.W);
        }
      }
    }
    return o;
  }
  // Приказы одной стороны: чужими игроками командовать нельзя.
  D.cleanInput = function (match, side, input) {
    const out = {};
    if (!input || typeof input !== 'object') return out;
    match.players.forEach((p, i) => {
      if (p.team === side && has(input, i) && input[i] && typeof input[i] === 'object') out[i] = cleanAct(match, i, input[i]);
    });
    return out;
  };

  function cleanState(match, s) {
    const n = match.players.length, m = match.m;
    if (!s || !Array.isArray(s.players) || s.players.length !== n || !s.ball) bad('Неверная позиция');
    const pair = (a) => [num(a && a[0]), num(a && a[1])];
    const idx = (i) => (Number.isInteger(i) && i >= -1 && i < n ? i : -1);
    const stats = {};
    for (const k of Object.keys(match.stats)) stats[k] = pair(s.stats && s.stats[k]);
    return {
      players: s.players.map((p) => ({ x: M.clamp(num(p.x), 0, m.L), y: M.clamp(num(p.y), 0, m.W), down: p.down ? 1 : 0, stunned: p.stunned ? 1 : 0, stamina: 100, cd: FC.cleanCd(p.cd) })),
      ball: { owner: idx(s.ball.owner), ...(s.ball.hands === true && match.players[idx(s.ball.owner)]?.gk ? { hands: true } : {}), x: num(s.ball.x), y: num(s.ball.y) },
      finalMs: s.over === true && FC.CLOCKS[match.cfg.clock]?.base && Array.isArray(s.finalMs) &&
        s.finalMs.length === 2 && s.finalMs.every(isNum) ? K.clean({ms:s.finalMs}, 0).ms : null,
      score: pair(s.score), turn: Math.max(0, Math.floor(num(s.turn))), over: s.over === true,
      restart: s.restart && ['throw', 'goalkick', 'gk', 'corner', 'kick', 'free'].includes(s.restart.type) ? { type: s.restart.type, team: s.restart.team === 1 ? 1 : 0 } : null,
      stats, ...cleanCup(match, s)
    };
  }
  // Состояние турнирного регламента: счётчики пасов на вратаря и затягивания, дополнительное время.
  function cleanCup(match, s) {
    const S = match.cupS;
    if (!S) return {};
    const c = s.cupS || {}, cnt = (v) => M.clamp(Math.floor(num(v)), 0, 9), two = (a, f) => [f(a && a[0]), f(a && a[1])];
    const extra = c.extra === true;
    return {
      cupS: { stage: S.stage, reg: S.reg, gk: two(c.gk, cnt), warn: two(c.warn, (v) => (v ? 1 : 0)), holder: c.holder === 0 || c.holder === 1 ? c.holder : -1,
        best: M.clamp(num(c.best), 0, match.m.L), stall: cnt(c.stall), extra },
      maxTurns: extra ? S.reg + Math.round(S.reg / 2) : S.reg
    };
  }
  D.cleanState = cleanState;
  D.cleanPacket = function (match, pk) {
    const n = match.players.length;
    if (!pk || !Array.isArray(pk.acts) || pk.acts.length !== n || !pk.orders || !pk.anim) bad('Неверный результат хода');
    const list = (a) => { if (!Array.isArray(a) || a.length !== n) bad('Неверный результат хода'); return a.map((v) => num(v)); };
    const orders = {};
    for (let i = 0; i < n; i++) if (has(pk.orders, i) && pk.orders[i]) orders[i] = cleanAct(match, i, pk.orders[i]);
    const a = pk.act;
    return {
      orders, graded: (Array.isArray(pk.graded) ? pk.graded : []).filter((i) => Number.isInteger(i) && orders[i]),
      acts: pk.acts.map((x, i) => { const p = match.players[i]; return [num(x && x[0], p.x), num(x && x[1], p.y)]; }),
      tactics: [D.cleanTactics(pk.tactics && pk.tactics[0]), D.cleanTactics(pk.tactics && pk.tactics[1])],
      events: (Array.isArray(pk.events) ? pk.events : []).slice(0, 12).map((e) => ({ type: String(e.type), text: String(e.text).slice(0, 200) })),
      anim: {
        from: { x: list(pk.anim.from.x), y: list(pk.anim.from.y) }, to: { x: list(pk.anim.to.x), y: list(pk.anim.to.y) },
        ball: (Array.isArray(pk.anim.ball) ? pk.anim.ball : []).slice(0, 20).map((k) => {
          const o = { t: num(k.t), x: num(k.x), y: num(k.y), loft: !!k.loft, high: !!k.high };
          if (isNum(k.bowX) && isNum(k.bowY)) {
            o.bowX=M.clamp(k.bowX,-match.m.L,match.m.L); o.bowY=M.clamp(k.bowY,-match.m.W,match.m.W);
          }
          if (Number.isInteger(k.touch) && k.touch >= 0 && k.touch < n) o.touch = k.touch;
          if (Number.isInteger(k.att) && k.att >= 0 && k.att < n) o.att = k.att;
          return o;
        }),
        owner: Number.isInteger(pk.anim.owner) && pk.anim.owner < n ? pk.anim.owner : -1,
        fx: Array.isArray(pk.anim.fx) ? pk.anim.fx.slice(0, 24).filter((f) => f && typeof f.kind === 'string').map((f) => ({ t: M.clamp(num(f.t), 0, 1), kind: String(f.kind).slice(0, 12), i: Number.isInteger(f.i) && f.i >= 0 && f.i < n ? f.i : -1, x: num(f.x), y: num(f.y), dx: num(f.dx), dy: num(f.dy), ...(f.kind === 'pokeLine' ? {x1:num(f.x1),y1:num(f.y1),x2:num(f.x2),y2:num(f.y2)} : {}) })) : null,
        paths: pk.anim.paths && typeof pk.anim.paths === 'object' ? Object.fromEntries(Object.entries(pk.anim.paths).filter(([k, v]) => Number.isInteger(+k) && +k >= 0 && +k < n && Array.isArray(v)).map(([k, v]) => [k, v.slice(0, 4).map((q) => [num(q && q[0]), num(q && q[1])])])) : null,
        arrive: pk.anim.arrive && typeof pk.anim.arrive === 'object' ? Object.fromEntries(Object.entries(pk.anim.arrive).filter(([k, v]) => Number.isInteger(+k) && +k >= 0 && +k < n && isNum(v)).map(([k, v]) => [k, M.clamp(v, 0.05, 1)])) : null
      },
      goalFor: pk.goalFor === 0 || pk.goalFor === 1 ? pk.goalFor : -1,
      act: a && ((a.kind === 'pass' && has(FC.PASS_TYPES, a.type)) || (a.kind === 'shot' && has(FC.SHOT_TYPES, a.type))) ? { kind: a.kind, type: a.type } : null,
      shared: pk.shared, viaKind: ['onetouch','onetouchHigh','dummy'].includes(pk.viaKind) ? pk.viaKind : null, via: !!pk.via, state: cleanState(match, pk.state)
    };
  };

  // ------------------------------------------------------------ розыгрыш
  D.snapshot = (match) => copy({
    players: match.players.map((p) => ({ x: p.x, y: p.y, down: p.down, stunned: p.stunned ? 1 : 0, stamina: 100, cd: FC.cleanCd(p.cd) })),
    ball: match.ball, score: match.score, turn: match.turn, over: match.over, finalMs: match.finalMs,
    restart: match.restart, stats: match.stats,
    ...(match.cupS ? { cupS: match.cupS, maxTurns: match.maxTurns } : {})
  });
  D.apply = function (match, s) {
    s.players.forEach((p, i) => { Object.assign(match.players[i], p); match.players[i].cd = FC.cleanCd(p.cd); });
    match.ball = Object.assign({}, s.ball); match.score = s.score.slice(); match.turn = s.turn; match.over = s.over; match.finalMs = s.finalMs?.slice() || null;
    match.restart = s.restart ? Object.assign({}, s.restart) : null;
    match.stats = copy(s.stats);
    if (match.cupS && s.cupS) { match.cupS = copy(s.cupS); match.maxTurns = s.maxTurns; }
  };
  // Копия матча, где людьми управляются обе команды. Исходный матч розыгрыш не меняет.
  function viewFor(match, side, tactics) {
    const s = D.snapshot(match);
    return Object.assign({}, match, s, {
      players: match.players.map((p, i) => Object.assign({}, p, s.players[i])), history: [], userTeam: side, userIdx: -1,
      ctrl: match.players.map(() => 1), tactics: tactics[side], oppTactics: tactics[1 - side]
    });
  }
  // inputs и tactics — [белые, чёрные]. Возвращает результат для каждой стороны: отличаются только тексты событий.
  D.resolve = function (match, inputs, tactics, clock) {
    const tc = [D.cleanTactics(tactics[0]), D.cleanTactics(tactics[1])];
    const white = viewFor(match, 0, tc), black = viewFor(match, 1, tc);
    const input = Object.assign({}, D.cleanInput(match, 0, inputs[0]), D.cleanInput(match, 1, inputs[1]));
    const prep = FC.Engine.prepare(white), W = prep.W, plan = prep.plan;
    const { orders, graded } = FC.Engine.teamOrders(white, W, plan, input);
    const resB = FC.Engine.resolve(black, W, plan, copy(orders));
    const res = FC.Engine.resolve(white, W, plan, orders);
    white.turn++;
    if (white.turn >= white.maxTurns) white.over = true;
    // Both orders have stopped the host clock. No increment for a nonexistent next turn.
    if (white.over && clock && FC.CLOCKS[match.cfg.clock]?.base) white.finalMs = clock.ms.slice();
    const arr = (v) => Array.from(v);
    const common = copy({
      orders, graded, acts: plan.acts.map((a) => [a.tx, a.ty]), tactics: tc, goalFor: res.goalFor,
      anim: { from: { x: arr(res.anim.from.x), y: arr(res.anim.from.y) }, to: { x: arr(res.anim.to.x), y: arr(res.anim.to.y) }, ball: res.anim.ball, owner: res.anim.owner, arrive: res.anim.arrive, fx: res.anim.fx, paths: res.anim.paths },
      act: res.act && (res.act.kind === 'pass' || res.act.kind === 'shot') ? { kind: res.act.kind, type: res.act.type } : null,
      viaKind: res.o?.recvFail ? null : res.o?.via?.kind, via: !!(res.o && res.o.via), state: D.snapshot(white)
    });
    return [Object.assign({ events: res.events }, common), Object.assign({ events: resB.events }, common)];
  };

  // ------------------------------------------------------------ оценка своих приказов (каждый считает у себя)
  // match — позиция до хода; ответ соперника уже известен, поэтому сравниваем с лучшим ходом против него.
  D.evaluate = async function (match, pk, onProgress) {
    const side = match.userTeam, c = match.ball.owner;
    match.tactics = pk.tactics[side]; match.oppTactics = pk.tactics[1 - side];
    const W = FC.Model.makeWorld(match);
    const px = Float64Array.from(match.players.map((p) => p.x)), py = Float64Array.from(match.players.map((p) => p.y));
    const acts = match.players.map((p, i) => {
      const o = pk.orders[i];
      return { tx: o ? o.tx : pk.acts[i][0], ty: o ? o.ty : pk.acts[i][1], ball: i === c && o ? o.ball || null : null };
    });
    let oppDist = null;
    if (c >= 0) {
      const b = acts[c].ball = acts[c].ball || { kind: 'hold', dtype: 'carry', tx: acts[c].tx, ty: acts[c].ty };
      if (W.team[c] !== side) {
        const r = b.kind === 'pass' && pk.orders[b.to] ? pk.orders[b.to].recv : null;
        oppDist = [{ act: r ? Object.assign({}, b, { recv: r }) : b, p: 1 }];
      }
    }
    const own = {};
    for (const k of Object.keys(pk.orders)) {
      const a = pk.orders[k];
      if (W.team[k] === side) own[k] = a;
      else if (a.slide && +k !== c) W.slide[k] = 1;
      if (+k === c || W.down[k] || W.gk[k] || a.slide) continue;
      if (a.poke && c >= 0 && W.team[k] !== W.team[c]) W.poke[k] = 1;
      if (a.air) W.air[k] = 1;
    }
    const plan = { acts, oppDist, px, py, forced: -1, called: null };
    const st = FC.Engine.teamEvalState(match, W, plan, own, pk.graded.filter((i) => W.team[i] === side));
    const tick = () => new Promise((r) => setTimeout(r, 0));
    while (st.items.length < st.queue.length) {
      if (onProgress) onProgress(st.items.length, st.queue.length);
      await tick();
      FC.Engine.teamEvalStep(st);
    }
    return { orders: own, eval: FC.Engine.teamEvalFinish(st) };
  };
  // Разбор хода соперника после матча: та же позиция и та же оценка, но с его стороны.
  // pre — снимок до хода, pk — результат хода. Сам матч не меняется.
  D.evaluateFoe = function (match, pre, pk) {
    const side = 1 - match.userTeam;
    const m = Object.assign({}, match, { players: match.players.map((p) => Object.assign({}, p)), history: [], userTeam: side, ctrl: match.players.map((p) => (p.team === side ? 1 : 0)) });
    D.apply(m, pre);
    return D.evaluate(m, pk);
  };

  // ------------------------------------------------------------ Эло за матчи с друзьями
  // Обычная формула шахмат, K = 32 у всех: сколько один получил, столько другой потерял.
  // За победу всегда дают хотя бы 1 очко, даже если соперник намного слабее.
  D.eloDelta = function (mine, foe, result) {
    const v = 32 * (result - 1 / (1 + Math.pow(10, (foe - mine) / 400)));
    return Math.sign(v) * Math.max(result === 0.5 ? 0 : 1, Math.round(Math.abs(v))) || 0;
  };
})(typeof window !== 'undefined' ? window : globalThis);

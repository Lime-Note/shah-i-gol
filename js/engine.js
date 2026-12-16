/* MatchLab — движок матча: создание, начальный удар, разыгрывание хода (все ходят одновременно),
   голы, пенальти, статистика и итог. */
(function (G) {
  'use strict';
  const FC = G.FC, M = FC.M, Model = FC.Model, R = FC.Rules;
  const Engine = FC.Engine = {};

  Engine.cupTurns = clock => FC.CLOCKS[clock]?.base >= 600000 ? 120 : FC.LENGTHS.normal.turns;
  Engine.createMatch = function (cfg) {
    const m = FC.MODES[cfg.mode];
    // в карьере ваш арсенал — открытые приёмы, а сила соперника — по лиге
    const lvl = cfg.duel ? FC.DUEL_LEVEL : cfg.arsenal ? Object.assign({}, FC.LEVELS[cfg.level], { arsenal: cfg.arsenal }) : FC.LEVELS[cfg.level];
    const forms = FC.FORMATIONS[cfg.mode];
    const seed = cfg.seed != null ? cfg.seed : (Date.now() & 0x7fffffff);
    const oppKeys = Object.keys(forms);
    const oppForm = forms[cfg.oppFormation || oppKeys[0]];
    const players = [];
    const mk = (team, s) => ({ team, slot: s, role: s.r, num: s.n, gk: s.r === 'GK', x: 0, y: 0, down: 0 });
    forms[cfg.formation].forEach((s) => players.push(mk(0, s)));
    oppForm.forEach((s) => players.push(mk(1, s)));
    const control = cfg.control === 'team' ? 'team' : 'single';
    // «Турнирный» — только 5×5: поле с бортами (как «Дворовый») плюс регламент; длительность основного времени зависит от часов
    const cup = cfg.rules === 'cup' && cfg.mode === '5v5';
    const match = {
      cfg, m, rules: cfg.rules === 'cup' && !cup ? 'fifa' : cfg.rules, lvl, userTeam: cfg.duel && cfg.side === 1 ? 1 : 0, duel: !!cfg.duel, userIdx: control === 'team' ? -1 : cfg.userSlot, players,
      control, idle: cfg.idle === 'auto' ? 'auto' : 'stay', gkAI: cfg.gkAI !== false, cup,
      ball: { owner: -1, x: m.L / 2, y: m.W / 2 }, score: [0, 0], turn: 0,
      maxTurns: cup ? Engine.cupTurns(cfg.duel ? cfg.clock : null) : cfg.duel && cfg.clock && cfg.clock !== 'none' ? Engine.ENDLESS : cfg.turns || FC.LENGTHS[cfg.length || 'normal'].turns,
      restart: null, history: [], over: false,
      rng: FC.rng(seed), seed,
      skill: [{ pass: 1, intercept: 1, tackle: 1, gk: 1, shot: 1 }, lvl.opp.skill],
      stats: { poss: [0, 0], shots: [0, 0], onTarget: [0, 0], passes: [0, 0], passesOk: [0, 0], tackles: [0, 0] }
    };
    // ctrl[i] = 1 — игроком управляет пользователь (в «Тренере» — вся команда)
    // gk — пасы на своего вратаря в текущей атаке; warn — было ли предупреждение за затягивание; holder/best/stall — кто владеет мячом,
    // докуда продвинулся (метры от своих ворот) и сколько ходов без продвижения; extra — идёт дополнительное время
    match.cupS = cup ? { stage: cfg.stage === 'playoff' ? 'playoff' : 'group', reg: match.maxTurns, gk: [0, 0], warn: [0, 0], holder: -1, best: 0, stall: 0, extra: false } : null;
    match.ctrl = players.map((p, i) => (control === 'team' ? (p.team === match.userTeam ? 1 : 0) : (i === match.userIdx ? 1 : 0)));
    if (control !== 'team') players[match.userIdx].user = true;
    Engine.kickoff(match, cfg.duel && cfg.first === 1 ? 1 : 0);
    if(FC.Tactics)FC.Tactics.initialize(match);
    return match;
  };

  Engine.kickoff = function (match, team) {
    const W = Model.makeWorld(match), m = match.m, n = W.n;
    const px = new Float64Array(n), py = new Float64Array(n);
    const ix = Float64Array.from(match.players.map((p) => p.x)), iy = Float64Array.from(match.players.map((p) => p.y));
    const cx = m.L / 2, cy = m.W / 2;
    for (let t = 0; t < 2; t++) Model.strategic(W, ix, iy, t, cx, cy, false, px, py);
    for (let i = 0; i < n; i++) {
      const t = W.team[i];
      // сжимаем расстановку в свою половину
      const f = Model.fx(W, t, px[i]) / m.L;
      const f2 = W.gk[i] ? f : 0.06 + (f - 0.1) * (0.4 / 0.55);
      px[i] = t === 0 ? f2 * m.L : m.L - f2 * m.L;
      if (t === 0) px[i] = Math.min(px[i], cx - 1.0); else px[i] = Math.max(px[i], cx + 1.0);
      if (t !== team) {
        const d = Math.hypot(px[i] - cx, py[i] - cy);
        if (d < m.centerR + 0.8) {
          const ux = (px[i] - cx) / (d || 1), uy = (py[i] - cy) / (d || 1);
          px[i] = cx + ux * (m.centerR + 0.8); py[i] = cy + uy * (m.centerR + 0.8);
          if (t === 0) px[i] = Math.min(px[i], cx - 1.0); else px[i] = Math.max(px[i], cx + 1.0);
        }
      }
    }
    // исполнитель — самый продвинутый полевой игрок команды
    let k = -1, bf = -1e9;
    for (let i = 0; i < n; i++) {
      if (W.team[i] !== team || W.gk[i]) continue;
      const f = Model.fx(W, team, px[i]);
      if (f > bf) { bf = f; k = i; }
    }
    px[k] = cx + (team === 0 ? -0.4 : 0.4); py[k] = cy;
    // партнёр рядом для розыгрыша
    for (let i = 0; i < n; i++) {
      match.players[i].x = px[i]; match.players[i].y = py[i]; match.players[i].down = 0;
    }
    match.ball = { owner: k, x: px[k], y: py[k] };
    match.restart = { type: 'kick', team };
  };

  // Разыгрывает ход. ua — действие пользователя {tx, ty, ball?, slide?}.
  // Уроки обучения: заданные заранее действия отдельных игроков вместо плана ИИ.
  // script — { индекс: { tx, ty, ball } }; без tx/ty игрок стоит, без ball владелец мяча его придерживает.
  Engine.applyScript = function (match, plan) {
    for (const k of Object.keys(match.script || {})) {
      const i = +k, s = match.script[k] || {}, p = match.players[i];
      if (!p || !plan.acts[i]) continue;
      const tx = s.tx != null ? s.tx : p.x, ty = s.ty != null ? s.ty : p.y;
      const ball = s.ball ? Object.assign({}, s.ball) : match.ball.owner === i ? { kind: 'hold', dtype: 'carry', tx: p.x, ty: p.y } : null;
      plan.acts[i] = Object.assign({}, plan.acts[i], { tx, ty, ball, slide: false, slideOut: false, dive: false, poke: false, air: false, via: null, recv: null });
    }
  };
  Engine.prepare = function (match) {
    const W = Model.makeWorld(match);
    return { W, plan: FC.AI.planTurn(match, W, null) };
  };
  Engine.prepareAsync = async function(match){
    const prep=FC.LocalSearch ? await FC.LocalSearch.prepare(match) : Engine.prepare(match);
    if(FC.RemoteAI)await FC.RemoteAI.enhance(match,prep.W,prep.plan);
    return prep;
  };
  Engine.playTurnAsync = async function(match,ua){
    match.callForBall=!!(ua&&ua.call);
    let prep;try{prep=await Engine.prepareAsync(match);}finally{match.callForBall=false;}
    return Engine.playTurn(match,ua,prep);
  };
  Engine.playTurn = function (match, ua, prep) {
    if (match.control === 'team') return Engine.playTeamTurn(match, ua || {}, prep);
    if (ua === 'auto') return Engine.playAutoTurn(match);
    if (!prep) { match.callForBall = !!(ua && ua.call); try { prep = Engine.prepare(match); } finally { match.callForBall = false; } }
    if (match.script) Engine.applyScript(match, prep.plan);
    const W = prep.W, plan = prep.plan;
    // оценка хода — ДО броска кубика, по матожиданию
    const ev = FC.AI.evaluateUser(match, W, plan, ua);
    const res = Engine.resolve(match, W, plan, { [match.userIdx]: ua });
    if (plan.called) res.events.unshift({ type: 'call', text: plan.called === 'yes' ? '«Дай пас!» — партнёр отдаёт мяч вам' : plan.called === 'none' ? '«Дай пас!» — отдать вам пас нельзя (офсайд или слишком далеко)' : '«Дай пас!» — партнёр не стал: пас на вас был заметно хуже' });
    const entry = { turn: match.turn, minute: Engine.minute(match), ua, eval: ev, events: res.events, score: match.score.slice() };
    match.history.push(entry);
    match.turn++;
    if (match.turn >= match.maxTurns) match.over = true;
    return { plan, eval: ev, res, entry };
  };

  // ------------------------------------------------------------ режим «Тренер»: ход всей командой
  const PASS_ONLY = { throw: 1, goalkick: 1, gk: 1, corner: 1, kick: 1 };
  Engine.teamOrders = function (match, W, plan, input) {
    const n = W.n, px = plan.px, py = plan.py, c = match.ball.owner;
    const restart = match.restart ? match.restart.type : null;
    const orders = {}, graded = [];
    for (let i = 0; i < n; i++) {
      if (!match.ctrl[i]) continue;
      if (i === plan.forced) { orders[i] = { tx: plan.acts[i].tx, ty: plan.acts[i].ty, ball: plan.acts[i].ball, auto: true }; continue; }
      let ua = input[i] ? Object.assign({}, input[i], input[i].ball ? { ball: Object.assign({}, input[i].ball) } : {}) : null;
      // приказан только приём мяча: забег — как у ИИ (режим «держат позицию сами»)
      // (забег выбирал не пользователь — не оцениваем; приём учитывается в оценке паса)
      if (ua && ua.autoMove && i !== c) { orders[i] = { tx: plan.acts[i].tx, ty: plan.acts[i].ty, recv: ua.recv, auto: true }; continue; }
      if (!ua) {
        if (i === c) ua = { tx: px[i], ty: py[i], ball: { kind: 'hold', dtype: 'carry', tx: px[i], ty: py[i] } };
        // вратарь без приказа всегда возвращается на позицию сам
        else if ((match.idle === 'auto' && !W.gk[i]) || (W.gk[i] && match.gkAI !== false)) { orders[i] = { tx: plan.acts[i].tx, ty: plan.acts[i].ty, auto: true }; continue; }
        else ua = { tx: px[i], ty: py[i] };
      }
      if (i === c) {
        if (!ua.ball) ua.ball = { kind: 'hold', dtype: 'carry', tx: px[i], ty: py[i] };
        if (PASS_ONLY[restart] && ua.ball.kind !== 'pass') {
          // со стандарта можно только пасовать — если приказа нет, пас выбирает ИИ (без оценки)
          const opts = FC.AI.evalBallActions(W, px, py, i, restart, FC.AI.genBallActions(W, px, py, i, restart, FC.AI.aiTypes(match, W.team[i]), {}));
          orders[i] = { tx: px[i], ty: py[i], ball: FC.AI.choose(opts, 0, null), auto: true };
          continue;
        }
      } else delete ua.ball;
      orders[i] = ua; graded.push(i);
    }
    return { orders, graded };
  };

  Engine.TEAM_W = { carrier: 2, other: 1 };
  Engine.teamHeadline = function (items, acc) {
    if (!items.length) return null;
    // Пороги откалиброваны самоигрой: приказы уровня командного ИИ дают в среднем ~65–75%.
    if (acc >= 90) {
      if (items.some((x) => x.ev.cls === 'brilliant')) return 'brilliant';
      if (items.some((x) => x.ev.cls === 'great')) return 'great';
      return 'best';
    }
    if (acc >= 72) return 'good';
    if (acc >= 52) return 'inaccuracy';
    if (acc >= 32) return 'mistake';
    return 'blunder';
  };

  // Оценка разбита на шаги, чтобы интерфейс мог показывать прогресс и не зависать на 11×11.
  Engine.teamEvalState = function (match, W, plan, orders, graded) {
    const px = plan.px, py = plan.py, c = match.ball.owner;
    // база для оценки владельца мяча: только приказы на движение
    const mvX = Float64Array.from(plan.acts.map((a) => a.tx)), mvY = Float64Array.from(plan.acts.map((a) => a.ty));
    const paths = {};
    for (const k of Object.keys(orders)) {
      const i = +k, ua = orders[i];
      const p = Engine.clampOrder(W, i, px, py, ua, c === i, paths);
      mvX[i] = p[0]; mvY[i] = p[1];
    }
    // база для остальных: плюс эффект паса «в зону» (адресат бежит к точке паса)
    const jX = Float64Array.from(mvX), jY = Float64Array.from(mvY);
    const cBall = c >= 0 ? (orders[c] ? orders[c].ball : plan.acts[c].ball) : null;
    let spaceTo = -1;
    if (c >= 0 && orders[c] && cBall && cBall.kind === 'pass' && cBall.qx != null) {
      spaceTo = cBall.to;
      const p = FC.AI.clampTo(W, spaceTo, px, py, cBall.qx, cBall.qy, FC.AI.radius(W, spaceTo));
      jX[spaceTo] = p[0]; jY[spaceTo] = p[1];
    }
    // адресат паса в зону не оценивается: его забег задаёт сам пас
    const queue = graded.filter((i) => i !== spaceTo);
    const recvOf = (j) => (orders[j] && orders[j].recv) || null;
    return { match, W, plan, orders, c, mvX, mvY, jX, jY, cBall, queue, items: [], recvOf, paths };
  };
  Engine.teamEvalStep = function (st) {
    const i = st.queue[st.items.length];
    if (i == null) return false;
    const isC = i === st.c;
    const ev = FC.AI.evaluatePlayer(st.match, st.W, st.plan, i, st.orders[i], { baseEx: isC ? st.mvX : st.jX, baseEy: isC ? st.mvY : st.jY, cBall: st.cBall, team: true, recvOf: st.recvOf, paths: st.paths });
    ev.desc = FC.AI.describe(st.match, st.W, st.plan.px, st.plan.py, st.orders[i], i);
    st.items.push({ i, num: st.W.num[i], role: st.W.role[i], carrier: isC, ev });
    return st.items.length < st.queue.length;
  };
  Engine.teamEvalFinish = function (st) {
    let wSum = 0, aSum = 0;
    for (const it of st.items) {
      const w = it.carrier ? Engine.TEAM_W.carrier : Engine.TEAM_W.other;
      wSum += w; aSum += w * it.ev.acc;
    }
    const acc = st.items.length ? Math.round(aSum / wSum * 10) / 10 : null;
    return { team: true, items: st.items, acc, cls: Engine.teamHeadline(st.items, acc), targets: { x: st.jX, y: st.jY } };
  };
  Engine.evaluateTeam = function (match, W, plan, orders, graded) {
    const st = Engine.teamEvalState(match, W, plan, orders, graded);
    while (Engine.teamEvalStep(st));
    return Engine.teamEvalFinish(st);
  };
  // Асинхронный вариант для интерфейса: onProgress(сделано, всего) между игроками.
  Engine.playTeamTurnAsync = async function (match, input, onProgress) {
    await new Promise((resolve) => setTimeout(resolve, 0)); // Paint the thinking state before search.
    const prep = await Engine.prepareAsync(match);
    const W = prep.W, plan = prep.plan;
    const { orders, graded } = Engine.teamOrders(match, W, plan, input);
    const st = Engine.teamEvalState(match, W, plan, orders, graded);
    const tick = () => new Promise((r) => setTimeout(r, 0));
    if (onProgress) onProgress(0, st.queue.length);
    await tick();
    while (st.items.length < st.queue.length) {
      Engine.teamEvalStep(st);
      if (onProgress) onProgress(st.items.length, st.queue.length);
      await tick();
    }
    return Engine.finishTeamTurn(match, prep, orders, Engine.teamEvalFinish(st));
  };
  Engine.finishTeamTurn = function (match, prep, orders, ev) {
    const res = Engine.resolve(match, prep.W, prep.plan, orders);
    const entry = { turn: match.turn, minute: Engine.minute(match), orders, eval: ev, events: res.events, score: match.score.slice() };
    match.history.push(entry);
    match.turn++;
    if (match.turn >= match.maxTurns) match.over = true;
    return { plan: prep.plan, eval: ev, res, entry, orders };
  };

  // Авто-ход (перемотка): ваш игрок ходит как ИИ, ход не оценивается.
  Engine.playAutoTurn = function (match) {
    const u = match.userIdx, saved = match.ctrl;
    match.ctrl = saved.map(() => 0);
    let prep;
    try { prep = Engine.prepare(match); } finally { match.ctrl = saved; }
    const a = prep.plan.acts[u], b = a.ball;
    const ua = b ? (b.kind === 'dribble' || b.kind === 'hold' ? { tx: b.tx, ty: b.ty, ball: b } : { tx: a.tx, ty: a.ty, ball: b }) : { tx: a.tx, ty: a.ty };
    const ev = { auto: true, cls: null, acc: null, text: [] };
    const res = Engine.resolve(match, prep.W, prep.plan, { [u]: ua });
    const entry = { turn: match.turn, minute: Engine.minute(match), ua, eval: ev, events: res.events, score: match.score.slice() };
    match.history.push(entry);
    match.turn++;
    if (match.turn >= match.maxTurns) match.over = true;
    return { plan: prep.plan, eval: ev, res, entry, ua };
  };

  Engine.playTeamTurn = function (match, input, prep) {
    if (!prep) prep = Engine.prepare(match);
    const W = prep.W, plan = prep.plan;
    const { orders, graded } = Engine.teamOrders(match, W, plan, input);
    return Engine.finishTeamTurn(match, prep, orders, Engine.evaluateTeam(match, W, plan, orders, graded));
  };

  // Турнирный регламент 5×5 (FC.CUP): пощада, пас на вратаря, четверо в своей штрафной.
  // ---------------------------------------------------------------- турнирный регламент 5×5
  // Зона «в штрафной или рядом с ней» для команды t (extra — запас в метрах вокруг штрафной).
  Engine.cupZone = (W, t, x, y, extra) => Model.fx(W, t, x) <= W.m.boxD + extra && Math.abs(y - W.m.W / 2) <= W.m.boxW / 2 + extra;
  // Обороняется команда без мяча. «Последняя защита» — мяч уже у её штрафной: тогда отходить к воротам можно всем.
  Engine.cupDefender = function (match, W, px, py) {
    const c = match.ball.owner;
    if (!match.cup || c < 0) return -1;
    const t = 1 - W.team[c];
    return Engine.cupZone(W, t, px[c], py[c], FC.CUP.last) ? -1 : t;
  };
  // Ближайшая к цели точка за пределами зоны, до которой игрок успевает добежать.
  function cupExit(W, t, i, px, py, x, y) {
    const C = FC.CUP, m = W.m, out = C.near + 0.4, cy = m.W / 2, front = m.boxD + out;
    const fx = t === 0 ? front : m.L - front, hw = m.boxW / 2 + out;
    const cand = [[fx, y], [x, cy - hw], [x, cy + hw]].map(([qx, qy]) => FC.AI.clampTo(W, i, px, py, M.clamp(qx, 0.3, m.L - 0.3), M.clamp(qy, 0.3, m.W - 0.3), FC.AI.radius(W, i)));
    let best = null, bd = Infinity;
    for (const q of cand) {
      if (Engine.cupZone(W, t, q[0], q[1], C.near)) continue;
      const d = Math.hypot(q[0] - x, q[1] - y);
      if (d < bd) { bd = d; best = q; }
    }
    return best;
  }
  // Пункт 3.4: не больше boxMax полевых обороняющейся команды в штрафной или рядом. Лишних (сначала тех, кем
  // управляет ИИ, и самых дальних от ворот) выводим из зоны. Приказы людей интерфейс проверяет заранее.
  Engine.cupBox = function (match, W, px, py, S, ordered) {
    const t = Engine.cupDefender(match, W, px, py);
    if (t < 0) return;
    const C = FC.CUP, ins = [];
    for (let i = 0; i < W.n; i++) if (W.team[i] === t && !W.gk[i] && Engine.cupZone(W, t, S.ex[i], S.ey[i], C.near)) ins.push(i);
    let extra = ins.length - C.boxMax;
    if (extra <= 0) return;
    ins.sort((a, b) => (ordered.has(a) - ordered.has(b)) || (Model.fx(W, t, S.ex[b]) - Model.fx(W, t, S.ex[a])));
    for (const i of ins) {
      if (extra <= 0) break;
      const q = cupExit(W, t, i, px, py, S.ex[i], S.ey[i]);
      if (q) { S.ex[i] = q[0]; S.ey[i] = q[1]; delete S.path[i]; extra--; }
    }
  };
  // Проверка приказов человека до хода: input — { индекс: приказ с tx/ty }. Возвращает текст ошибки или null.
  Engine.cupBoxCheck = function (match, input) {
    if (!match.cup) return null;
    const W = Model.makeWorld(match), px = Float64Array.from(match.players.map((p) => p.x)), py = Float64Array.from(match.players.map((p) => p.y));
    const t = Engine.cupDefender(match, W, px, py);
    if (t !== match.userTeam) return null;
    const ins = Object.keys(input).map(Number).filter((i) => W.team[i] === t && !W.gk[i] && input[i] && input[i].tx != null && Engine.cupZone(W, t, input[i].tx, input[i].ty, FC.CUP.near));
    if (ins.length <= FC.CUP.boxMax) return null;
    return 'Регламент, п. 3.4: в своей штрафной и рядом с ней может быть не больше ' + FC.CUP.boxMax + ' полевых (сейчас ' + ins.map((i) => '№' + match.players[i].num).join(', ') +
      '). Всем можно отходить только в последней защите — когда мяч уже у вашей штрафной.';
  };
  Engine.cupRules = function (match, W, act, c, events, goalFor) {
    if (!match.cup) return;
    const C = FC.CUP, m = match.m, S = match.cupS, own = match.ball.owner;
    const who = (t) => (t === match.userTeam ? 'Ваша команда' : 'Соперник');
    const handover = (t, x, y, text) => {
      const px = Float64Array.from(match.players.map((p) => p.x)), py = Float64Array.from(match.players.map((p) => p.y));
      match.ball = FC.Rules.placeRestart(W, px, py, 'free', 1 - t, M.clamp(x, 0.5, m.L - 0.5), M.clamp(y, 0.5, m.W - 0.5), -1);
      match.players.forEach((p, i) => { p.x = px[i]; p.y = py[i]; });
      match.restart = { type: 'free', team: 1 - t };
      S.gk = [0, 0]; S.holder = -1; S.stall = 0;
      events.push({ type: 'rule', text, team: 1 - t });
    };
    if (goalFor >= 0) {
      S.gk = [0, 0]; S.holder = -1; S.stall = 0;
      if (S.extra) { match.over = true; events.push({ type: 'rule', text: 'Гол в дополнительное время — матч окончен' }); return; }
      if (Math.abs(match.score[0] - match.score[1]) >= C.mercy) {
        match.over = true; match.mercy = true;
        events.push({ type: 'rule', text: 'Правило пощады: разница ' + C.mercy + ' голов — матч окончен' });
        return;
      }
    } else {
      // п. 3.3: не больше одного паса на своего вратаря за атаку; атака идёт, пока мяча не коснётся соперник
      if (own >= 0) S.gk[1 - W.team[own]] = 0;
      let handed = false;
      if (act && act.kind === 'pass' && c >= 0 && own >= 0 && own !== c && W.gk[own] && W.team[own] === W.team[c]) {
        const t = W.team[c];
        if (++S.gk[t] > C.gkPasses) {
          handover(t, match.players[own].x, match.players[own].y, 'Регламент, п. 3.3: второй пас на вратаря за одну атаку — мяч переходит сопернику');
          handed = true;
        }
      }
      // п. 3.3: затягивание — команда держит мяч и stall ходов подряд не продвигается вперёд
      const o = match.ball.owner;
      if (!handed && o >= 0) {
        const t = W.team[o], f = Model.fx(W, t, match.players[o].x);
        if (t !== S.holder || (act && act.kind === 'shot')) { S.holder = t; S.best = f; S.stall = 0; }
        else if (f > S.best + C.progress) { S.best = f; S.stall = 0; }
        else if (++S.stall >= C.stall) {
          S.stall = 0;
          if (!S.warn[t]) {
            S.warn[t] = 1;
            events.push({ type: 'rule', text: 'Регламент, п. 3.3: ' + who(t).toLowerCase() + ' ' + C.stall + ' хода держит мяч без продвижения — предупреждение за затягивание. В следующий раз мяч перейдёт сопернику', team: t });
          } else handover(t, match.players[o].x, match.players[o].y, 'Регламент, п. 3.3: затягивание времени — мяч переходит сопернику');
        }
      }
    }
    // плей-офф: ничья после основного времени — дополнительное время до первого гола (не дольше половины матча)
    if (!match.over && S.stage === 'playoff' && !S.extra && match.turn + 1 >= match.maxTurns && match.score[0] === match.score[1]) {
      S.extra = true; match.maxTurns += Math.round(S.reg / 2);
      events.push({ type: 'rule', text: 'Ничья в плей-офф — дополнительное время до первого гола' });
    }
  };
  // Матч на время идёт без счёта ходов: вместо игровой минуты показываем номер хода.
  Engine.ENDLESS = 99999;
  Engine.minute = (match) => match.cupS ? Math.round((match.turn / match.cupS.reg) * FC.CUP.minutes) : match.maxTurns >= Engine.ENDLESS ? match.turn : Math.min(match.m.minutes, Math.round((match.turn / match.maxTurns) * match.m.minutes));

  // Куда в итоге бегут игроки пользователя (с повторным ограничением радиуса).
  // Навыки по линии: вратарь не финтит, защитник не бьёт «шведкой» и т.д.
  Engine.sanitizeBall = function (W, i, b) {
    const LS = FC.LINE_SKILLS[W.line[i]];
    if (!b || !LS) return b;
    if (b.kind === 'pass' && b.type === 'onetwo') b.type = 'ground';
    if ((b.kind === 'dribble' || b.kind === 'hold') && b.dtype && !LS.dribble.includes(b.dtype)) b.dtype = 'carry';
    if (b.kind === 'shot' && !LS.shot.includes(b.type)) b.type = LS.shot.includes('placed') ? 'placed' : LS.shot[0];
    // финт на перезарядке: обычное действие того же вида
    if (W.cd && FC.cdLeft(W.cd[i], FC.cdKey(b))) {
      if (b.kind === 'dribble' || b.kind === 'hold') b.dtype = 'carry';
      else if (b.kind === 'pass') { b.type = 'ground'; delete b.mx; delete b.my; }
      else if (b.kind === 'shot') b.type = 'placed';
    }
    return b;
  };
  // paths — куда записать изогнутый путь игрока (если он задан точками via)
  Engine.clampOrder = function (W, i, px, py, ua, hasB, paths) {
    const b = hasB ? Engine.sanitizeBall(W, i, ua.ball) : null;
    const bend = (via, tx, ty, R) => {
      const pc = FC.AI.pathClamp(W, i, px, py, [[px[i], py[i]], ...via.slice(0, 2).map((q) => [q.x, q.y]), [tx, ty]], R);
      if (paths && pc.pts.length > 2) paths[i] = pc.pts;
      return pc.end;
    };
    if (b && b.kind === 'dribble' && Array.isArray(b.via) && b.via.length) {
      const p = bend(b.via, b.tx, b.ty, FC.AI.radius(W, i, true, false, b.dtype) + 0.01);
      b.tx = p[0]; b.ty = p[1];
      return p;
    }
    if (!hasB && !ua.dive && Array.isArray(ua.via) && ua.via.length) return bend(ua.via, ua.tx, ua.ty, FC.AI.radius(W, i, false, false));
    if (b && (b.kind === 'dribble' || b.kind === 'hold')) {
      const p = FC.AI.clampTo(W, i, px, py, b.tx, b.ty, FC.AI.radius(W, i, true, false, b.dtype) + 0.01);
      b.tx = p[0]; b.ty = p[1];
      return p;
    }
    if (b && (b.kind === 'shot' || b.kind === 'pass') && b.mx != null) {
      // ведение, затем удар или пас: игрок заканчивает ход там, откуда бил или пасовал
      const p = FC.AI.clampTo(W, i, px, py, b.mx, b.my, FC.AI.shotMoveR(W, i) + 0.01);
      if (Math.hypot(p[0] - px[i], p[1] - py[i]) < 0.3) { delete b.mx; delete b.my; return [px[i], py[i]]; }
      b.mx = p[0]; b.my = p[1];
      return p;
    }
    if (!hasB && ua.dive) {
      if (FC.AI.diveR(W, i) > 0) return FC.AI.clampTo(W, i, px, py, ua.tx, ua.ty, FC.AI.diveR(W, i));
      ua.dive = false;
    }
    return FC.AI.clampTo(W, i, px, py, ua.tx, ua.ty, FC.AI.radius(W, i, false, hasB));
  };
  // Кубик хода: один и тот же для обеих сторон дуэли (оба считают ход одинаково).
  Engine.turnRng = (match) => FC.rng(((match.seed || 0) ^ Math.imul(match.turn + 1, 0x9E3779B1)) >>> 0);

  // orders — { индекс: действие } для игроков пользователя; остальные играют по плану ИИ.
  Engine.resolve = function (match, W, plan, orders) {
    const n = W.n, u = match.userIdx, m = W.m;
    const px = plan.px, py = plan.py;
    const S = { sx: px, sy: py, ex: new Float64Array(n), ey: new Float64Array(n), path: {} };
    for (let i = 0; i < n; i++) { S.ex[i] = plan.acts[i].tx; S.ey[i] = plan.acts[i].ty; }
    const ball = match.ball, c = ball.owner, restart = match.restart ? match.restart.type : null;
    const ordered = Object.keys(orders).map(Number);
    // подкаты и прыжки ИИ (из плана), затем — приказы игроков
    const tackle = (a, hasB) => (a.slide && !hasB && !W.gk[a.i] && !W.down[a.i] ? (a.slideOut ? 2 : 1) : 0);
    for (let i = 0; i < n; i++) {
      const a = plan.acts[i];
      W.slide[i] = tackle({ slide: a.slide, slideOut: a.slideOut, i }, c === i);
      W.dive[i] = a.dive && W.gk[i] && c !== i ? 1 : 0;
    }
    for (const i of ordered) {
      const ua = orders[i], hasB = c === i;
      if (hasB && !ua.ball) ua.ball = { kind: 'hold', dtype: 'carry', tx: px[i], ty: py[i] };
      // со стандарта пас отдаётся с места: ведения перед ним нет
      if (hasB && restart && ua.ball.kind === 'pass' && ua.ball.mx != null) { ua.ball = Object.assign({}, ua.ball); delete ua.ball.mx; delete ua.ball.my; }
      const p = Engine.clampOrder(W, i, px, py, ua, hasB, S.path);
      S.ex[i] = p[0]; S.ey[i] = p[1];
      W.slide[i] = tackle({ slide: ua.slide, slideOut: ua.slideOut, i }, hasB);
      W.dive[i] = ua.dive && W.gk[i] && !hasB && !W.down[i] ? 1 : 0;
    }
    // отбор линией и игра на втором этаже: у людей — из приказов, у ИИ — из плана
    for (let i = 0; i < n; i++) {
      const a = orders[i] || plan.acts[i], hasB = c === i, free = !hasB && !W.gk[i] && !W.down[i] && !W.slide[i];
      W.poke[i] = a.poke && free && c >= 0 && W.team[c] !== W.team[i] ? 1 : 0;
      W.air[i] = a.air && free && !W.poke[i] ? 1 : 0;
    }
    if (match.cup) Engine.cupBox(match, W, px, py, S, new Set(ordered));
    const rng = Engine.turnRng(match);
    let outs, act = null, cdAct = null;
    if (c >= 0) {
      act = orders[c] ? orders[c].ball : (plan.acts[c].ball || { kind: 'hold', dtype: 'carry', tx: S.ex[c], ty: S.ey[c] });
      if (!orders[c]) act = Engine.sanitizeBall(W, c, Object.assign({}, act));
      cdAct = act;
      // приём мяча, приказанный адресату паса
      if (act && act.kind === 'pass' && orders[act.to] && orders[act.to].recv) act = Object.assign({}, act, { recv: orders[act.to].recv });
      if (act.kind === 'pass' && act.qx != null) {
        const p = FC.AI.clampTo(W, act.to, px, py, act.qx, act.qy, FC.AI.radius(W, act.to));
        S.ex[act.to] = p[0]; S.ey[act.to] = p[1];
        if (act.free) {
          const q = FC.AI.clampTo(W, act.to, px, py, act.qx, act.qy, FC.AI.freeRadius(W, act.to));
          act = Object.assign({}, act, { qx: q[0], qy: q[1] });
        }
      }
      if (act.kind === 'dribble' || act.kind === 'hold') { S.ex[c] = act.tx; S.ey[c] = act.ty; }
      if ((act.kind === 'shot' || act.kind === 'pass') && act.mx != null) { S.ex[c] = act.mx; S.ey[c] = act.my; }
      // каждый бежит со своей скоростью: короткая пробежка заканчивается раньше
      S.v = Model.speeds(W, c, act.kind === 'dribble' || act.kind === 'hold' ? act.dtype || 'carry' : 'carry');
      outs = FC.AI.actionOutcomes(W, S, c, act, restart, j => orders[j]?.recv);
    } else {
      S.v = Model.speeds(W, -1);
      outs = Model.looseProbs(W, S, ball.x, ball.y);
      for (const o of outs) if (o.k === 'none') { o.x = ball.x; o.y = ball.y; }
    }
    let o = Model.decide(outs, rng);
    if (o.scatter) {
      // мяч после подката отлетает в случайную сторону
      const a = rng() * Math.PI * 2;
      o = Object.assign({}, o, { x: o.at.x + Math.cos(a) * o.scatter, y: o.at.y + Math.sin(a) * o.scatter });
    }
    const SHOT_K = { goal: 1, held: 1, parry: 1, miss: 1, block: 1 };
    // финт (соперник купился и стоит) и ведение перед ударом/пасом (игрок заканчивает ход в точке)
    if (outs.fooled >= 0) { S.ex[outs.fooled] = px[outs.fooled]; S.ey[outs.fooled] = py[outs.fooled]; }
    const step = outs.step || null, shotTs = step ? outs.ts : 0;
    if (step) { S.ex[c] = step.x; S.ey[c] = step.y; }
    const moveShot = !!step && act.kind === 'shot', movePass = !!step && act.kind === 'pass';
    // соперник отобрал мяч раньше, чем игрок ударил или отдал пас
    if (step && (o.k === 'tkl' || o.k === 'foul' || o.k === 'clear' || o.tackler != null)) act = Object.assign({}, act, { kind: 'dribble', dtype: 'carry', tx: step.x, ty: step.y, wasShot: act.kind });
    // для удара — реальная точка, куда полетел мяч (по модели разброса), а не «точно в прицел»
    let shotPt = null;
    const volley = act && act.kind === 'pass' && o.via && o.via.shot && SHOT_K[o.k] ? o.via : null;
    const shotMeta = volley ? volley.meta : outs.meta;
    if (act && (act.kind === 'shot' || volley) && shotMeta && (o.k === 'goal' || o.k === 'held' || o.k === 'parry' || o.k === 'miss')) {
      shotPt = Model.shotSample(W, shotMeta, o.k, rng);
    }
    const r = R.applyOutcome(W, S, c, o, null);
    const events = [];
    const remap = (from) => { for (let k = from; k < bp.length; k++) bp[k].t = Math.min(1, shotTs + (1 - shotTs) * Math.min(1, bp[k].t / 0.75)); };
    const tc = c >= 0 ? W.team[c] : -1;
    const st = match.stats;
    const name = (i) => (W.team[i] === match.userTeam ? '' : 'соперник ') + '№' + W.num[i] + (i === u && u >= 0 ? ' (вы)' : '');
    if (outs && outs.fooled >= 0) events.push({ type: 'feint', text: 'Финт: ' + name(outs.fooled) + ' купился и остался на месте, ' + name(c) + ' уходит в сторону' });
    else if (step && act && (act.kind === 'shot' || act.kind === 'pass') && FC[act.kind === 'shot' ? 'SHOT_TYPES' : 'PASS_TYPES'][act.type].feint) events.push({ type: 'feint', text: 'Финт: рядом никого — ' + name(c) + ' просто смещается с мячом' });
    if (moveShot && !(outs.fooled >= 0) && !FC.SHOT_TYPES[act.type].feint) events.push({ type: 'move', text: 'Ведение и удар: ' + name(c) });
    if (movePass && !(outs.fooled >= 0) && !FC.PASS_TYPES[act.type].feint) events.push({ type: 'move', text: 'Ведение и пас: ' + name(c) });
    if (o.beaten && o.beaten.length) events.push({ type: 'beat', text: 'Обводка: ' + name(c) + ' проходит ' + o.beaten.map(name).join(', ') });

    // --------- анимация мяча
    const bp = [];
    const relays = [];
    const pokeTime = o.poke ? M.clamp(o.s, .05, .78) : .95;
    // Only the replay track changes. The outcome and player positions are already resolved.
    let contact;
    function saveContact(gi, aim, t, loft) {
      const start = bp[bp.length - 1], goal = tc === 0 ? m.L : 0;
      if (gi < 0) { bp.push({ t, x: goal, y: aim }); return; }
      const front = S.ex[gi] + (tc === 0 ? -1 : 1) * FC.gkScale(m);
      const u = M.clamp((front - start.x) / (goal - start.x || 1), .25, 1);
      const dy = start.y + (aim - start.y) * u - S.ey[gi];
      contact = { t, x: start.x + (goal - start.x) * u, y: S.ey[gi] + M.clamp(dy, -m.gkDive, m.gkDive), loft };
      bp.push(contact);
    }
    // эффекты анимации для интерфейса: подкат, прыжок, финты, удар головой, штанга, сетка…
    const fx = [];
    const dirOf = (i) => { const dx = S.ex[i] - px[i], dy = S.ey[i] - py[i], l = Math.hypot(dx, dy) || 1; return { dx: dx / l, dy: dy / l }; };
    for (let i = 0; i < n; i++) {
      if (W.slide[i]) fx.push(Object.assign({ t: 0.35, kind: 'slide', i, x: S.ex[i], y: S.ey[i] }, dirOf(i)));
      if (W.dive[i]) fx.push(Object.assign({ t: 0.3, kind: 'dive', i, x: S.ex[i], y: S.ey[i] }, dirOf(i)));
    }
    if (outs && outs.fooled >= 0) fx.push({ t: 0.1, kind: 'feint', i: outs.fooled, x: px[outs.fooled], y: py[outs.fooled] });
    for (let i = 0; i < n; i++) {
      if (W.poke[i] && c >= 0) { const L = Model.pokeLine(W, S, i, c); fx.push({ t: Math.min(pokeTime, Model.runTime(S, i)), kind: 'pokeLine', i, x: L.x, y: L.y, x1: L.x1, y1: L.y1, x2: L.x2, y2: L.y2 }); }
      if (W.air[i]) fx.push({ t: Math.min(0.9, Math.max(0.3, Model.runTime(S, i))), kind: 'air', i, x: S.ex[i], y: S.ey[i] });
    }
    const bstart = c >= 0 ? { x: px[c], y: py[c] } : { x: ball.x, y: ball.y };
    let goalFor = r.goalFor;
    if (act && act.kind === 'pass') {
      st.passes[tc]++;
      const T = FC.PASS_TYPES[act.type];
      const t0 = movePass ? 0 : T.t0 || 0;
      let from0 = 0;
      if (movePass) { bp.push({ t: 0, x: bstart.x, y: bstart.y, att: c }); bp.push({ t: shotTs, x: step.x, y: step.y, att: c }); from0 = bp.length; }
      bp.push({ t: 0, x: movePass ? step.x : bstart.x, y: movePass ? step.y : bstart.y });
      if (t0) bp.push({ t: t0, x: bstart.x, y: bstart.y });
      const fin = () => (r.ball.owner >= 0 ? { x: r.px[r.ball.owner], y: r.py[r.ball.owner] } : { x: r.ball.x, y: r.ball.y });
      const m1 = (x) => (Math.round(x * 10) / 10).toString().replace('.', ',');
      if (volley) {
        // пас и сразу удар головой / с лёта
        const ST = FC.SHOT_TYPES[volley.shot], who = name(volley.r), head = T.name + ': ' + name(c) + ' → ' + who;
        st.passesOk[tc]++; st.shots[tc]++;
        bp.push({ t: 0.55, x: volley.x, y: volley.y, loft: !!T.loft });
        fx.push({ t: 0.55, kind: volley.shot === 'header' ? 'header' : 'volley', i: volley.r, x: volley.x, y: volley.y });
        const gxv = tc === 0 ? m.L + 0.8 : -0.8, sy0 = shotPt ? shotPt.y : volley.aimY;
        if (o.k === 'goal') { st.onTarget[tc]++; bp.push({ t: 0.85, x: gxv, y: sy0, loft: volley.shot === 'header' }); events.push({ type: 'goal', text: 'ГОЛ! ' + who + ' — ' + ST.name.toLowerCase() + ' (' + head + ')', team: tc }); }
        else if (o.k === 'held' || o.k === 'parry') {
          st.onTarget[tc]++;
          const gi = W.gkIdx[1 - tc];
          saveContact(gi, sy0, .8, volley.shot === 'header');
          if (o.k === 'parry') bp.push({ t: 0.95, x: r.ball.owner >= 0 ? r.px[r.ball.owner] : r.ball.x, y: r.ball.owner >= 0 ? r.py[r.ball.owner] : r.ball.y });
          events.push({ type: 'save', text: ST.name + ': ' + who + ' — ' + (o.k === 'held' ? 'вратарь забирает' : 'вратарь отбивает') });
        } else if (o.k === 'block') {
          bp.push({ t: 0.7, x: o.x, y: o.y }); bp.push({ t: 0.95, x: r.ball.owner >= 0 ? r.px[r.ball.owner] : r.ball.x, y: r.ball.owner >= 0 ? r.py[r.ball.owner] : r.ball.y });
          events.push({ type: 'block', text: ST.name + ': ' + who + ' — удар заблокирован: ' + name(o.by) });
        } else {
          const sp = shotPt || { y: sy0, high: false, side: '', off: 1 };
          bp.push({ t: 0.9, x: tc === 0 ? m.L + 2.2 : -2.2, y: M.clamp(sp.y, -1, m.W + 1), loft: sp.high, high: sp.high });
          events.push({ type: 'miss', text: ST.name + ': ' + who + ' — мимо' + (sp.high ? ', выше ворот' : sp.side ? ', ' + sp.side + ' штанги' : '') });
          if (!sp.high && sp.off != null && sp.off < 0.35) fx.push({ t: 0.9, kind: 'post', x: tc === 0 ? m.L : 0, y: sp.y });
        }
      } else if (o.via) {
        // пас + приём мяча адресатом
        const RT = FC.RECV_TYPES[o.via.kind] || { name: 'Приём', done: 'приём' };
        const route = o.route || [o.via];
        st.passes[tc] += route.length - 1;
        st.passesOk[tc] += route.length;
        route.forEach((v,i) => {
          if ((v.kind === 'onetouch' || v.kind === 'onetouchHigh') && !o.recvFail) relays.push([bp.length,v.r]);
          const incoming = i ? route[i-1].loft2 : T.loft;
          const time = route.length === 1 ? .55 : t0 + (.9-t0)*(i+1)/(route.length+.5);
          bp.push({t:time,x:v.x,y:v.y,loft:!!incoming,high:!!(i ? incoming : T.loft && T.high)});
        });
        const head = T.name + ': ' + [name(c), ...route.map(v=>name(v.r))].join(' → ');
        if (o.k === 'ok') {
          const chain = o.by !== o.via.r;
          if (chain) { st.passes[tc]++; st.passesOk[tc]++; }
          bp.push({ t: 1, x: o.x, y: o.y, loft: !!o.via.loft2, high: !!o.via.loft2 });
          events.push({ type: 'recv', text: head + ' · ' + RT.done + (chain ? ' → ' + name(o.by) : '') });
        } else if (o.k === 'free') {
          st.passes[tc]++;
          const w = r.ball.owner;
          if (w >= 0 && W.team[w] === tc && w !== o.via.r) st.passesOk[tc]++;
          bp.push({ t: w >= 0 ? .92 : 1, x:o.x, y:o.y, loft:!!o.via.loft2, high:!!o.via.loft2 });
          if (w >= 0) bp.push({ t:1, x:r.px[w], y:r.py[w] });
          events.push({ type:'free', text:head + ' · ' + RT.done + ' в свободную зону' + (w >= 0 ? ' → ' + name(w) : '') });
        } else if (o.k === 'int') {
          if (!o.recvFail) st.passes[tc]++;
          bp.push({ t: 0.9, x: r.px[o.by], y: r.py[o.by], loft: !o.recvFail && !!o.via.loft2, high: !o.recvFail && !!o.via.loft2 });
          events.push({ type: 'int', text: head + (o.air ? ' · борьба в воздухе: мяч выиграл ' + name(o.by) + (W.air[o.by] ? ' (второй этаж)' : '') : o.recvFail ? ' · «' + RT.name + '» не удался — мяч у ' + name(o.by) : ' · передача ' + RT.done + ' перехвачена — мяч у ' + name(o.by)), team: W.team[o.by] });
        } else if (o.k === 'off') {
          if (o.via.kind === 'onetouch' || o.via.kind === 'onetouchHigh' || (o.via.kind === 'dummy' && !o.recvFail)) st.passes[tc]++;
          events.push({ type: 'off', text: head + ' · офсайд при передаче — штрафной' });
        } else {
          if (o.via.kind === 'onetouch' || o.via.kind === 'onetouchHigh' || (o.via.kind === 'dummy' && !o.recvFail)) st.passes[tc]++;
          const f = fin(); bp.push({ t: 1, x: f.x, y: f.y, loft: !!o.via.loft2, high: !!o.via.loft2 });
          events.push({ type: 'loose', text: head + (o.recvFail ? ' · «' + RT.name + '» не удался — мяч отскочил' : ' · передача ' + RT.done + ' неточная') });
        }
      } else if (o.k === 'ok') { st.passesOk[tc]++; bp.push({ t: 1, x: o.x, y: o.y, loft: !!T.loft, high: !!(T.loft && T.high) }); events.push({ type: 'pass', text: T.name + ': ' + name(c) + ' → ' + name(o.by) }); }
      else if (o.k === 'free') {
        const w = r.ball.owner, head = T.name + ': ' + name(c) + ' → ';
        bp.push({ t: w >= 0 ? 0.9 : 1, x: o.x, y: o.y, loft: !!T.loft, high: !!(T.loft && T.high) });
        if (w >= 0) bp.push({ t: 1, x: r.px[w], y: r.py[w] });
        if (w >= 0 && W.team[w] === tc) { st.passesOk[tc]++; events.push({ type: 'pass', text: head + name(w) }); }
        else if (w >= 0) events.push({ type: 'int', text: 'Пас на ход достался ' + (W.team[w] === match.userTeam ? 'вашей команде: ' : 'сопернику: ') + '№' + W.num[w], team: W.team[w] });
        else events.push({ type: 'free', text: head + 'свободная зона. Мяч ничейный, ' + name(act.to) + ' бежит к нему' });
      }
      else if (o.k === 'int' && o.air) {
        bp.push({t:.9,x:r.px[o.by],y:r.py[o.by],loft:true,high:!!T.high});
        events.push({type:'int', text:'Второй этаж — ' + name(o.by) + ' перехватил навес', team:W.team[o.by]});
      }
      else if (o.k === 'int') { bp.push({ t: o.s != null && !movePass ? Math.max(.05,o.s) : Math.min(1, t0 + 0.75), x: r.px[o.by], y: r.py[o.by], loft: !!T.loft, high: !!(T.loft && T.high) }); events.push({ type: 'int', text: 'Перехват: ' + name(o.by), team: W.team[o.by] }); }
      else if (o.k === 'lost') { events.push({ type: 'int', text: 'Финт не прошёл — мяч у ' + name(o.by), team: W.team[o.by] }); }
      else if (o.k === 'off') { events.push({ type: 'off', text: 'Офсайд! Штрафной в пользу ' + (tc === match.userTeam ? 'соперника' : 'вашей команды') }); }
      else {
        const land = o.land, f = fin();
        if (land) bp.push({ t: 0.8, x: land.x, y: land.y, loft: !!T.loft, high: !!(T.loft && T.high) });
        bp.push({ t: 1, x: f.x, y: f.y, loft: !land && !!T.loft });
        let txt = 'Неточный пас';
        if (land && act.to >= 0) txt = r.ball.owner === act.to ? 'Неточный пас, но ' + name(act.to) + ' дотянулся' : 'Неточный пас: мяч прошёл в ' + m1(land.off) + ' м от ' + name(act.to);
        events.push({ type: 'loose', text: txt });
      }
      // При перехвате оставляем только пройденную часть дуги.
      if (act.type === 'ground' && act.bend && bp[from0+1]) {
        const start=bp[from0], end=bp[from0+1];
        const bow=Model.passBow(m,start.x,start.y,act.qx ?? S.ex[act.to],act.qy ?? S.ey[act.to],act.bend);
        if (bow) {
          const fraction=o.via ? 1 : (o.passU ?? 1);
          end.bowX=bow.x*fraction*fraction;
          end.bowY=bow.y*fraction*fraction;
        }
      }
      // пас после шага финта: кадры полёта мяча — после шага
      if (movePass && o.via) {
        for(let i=from0;i<bp.length;i++) bp[i].t=shotTs+(1-shotTs)*bp[i].t;
      } else if (movePass) remap(from0);
    } else if (act && act.kind === 'shot') {
      st.shots[tc]++;
      const T = FC.SHOT_TYPES[act.type];
      const gx = tc === 0 ? m.L + 0.8 : -0.8;
      let from0 = 0;
      if (moveShot) { bp.push({ t: 0, x: bstart.x, y: bstart.y, att: c }); bp.push({ t: shotTs, x: step.x, y: step.y, att: c }); from0 = bp.length; }
      bp.push({ t: 0, x: moveShot ? step.x : bstart.x, y: moveShot ? step.y : bstart.y });
      if (o.k === 'goal') { st.onTarget[tc]++; bp.push({ t: 0.5, x: gx, y: shotPt ? shotPt.y : act.aimY, loft: !!T.chip }); events.push({ type: 'goal', text: 'ГОЛ! ' + name(c) + ' — ' + T.name.toLowerCase(), team: tc }); }
      else if (o.k === 'held' || o.k === 'parry') {
        st.onTarget[tc]++;
        const gi = W.gkIdx[1 - tc];
        // мяч летит в точку створа, вратарь ловит/отбивает его по пути
        const sy0 = shotPt ? shotPt.y : act.aimY;
        saveContact(gi, sy0, .45, !!T.chip);
        if (o.k === 'parry') bp.push({ t: 0.7, x: r.ball.owner >= 0 ? r.px[r.ball.owner] : r.ball.x, y: r.ball.owner >= 0 ? r.py[r.ball.owner] : r.ball.y });
        events.push({ type: 'save', text: o.k === 'held' ? 'Сейв! Вратарь забирает мяч' : 'Вратарь отбивает удар' });
      }
      else if (o.k === 'block') { bp.push({ t: 0.25, x: o.x, y: o.y }); bp.push({ t: 0.6, x: r.ball.owner >= 0 ? r.px[r.ball.owner] : r.ball.x, y: r.ball.owner >= 0 ? r.py[r.ball.owner] : r.ball.y }); events.push({ type: 'block', text: 'Удар заблокирован: ' + name(o.by) }); }
      else {
        const sp = shotPt || { y: act.aimY + (act.aimY > m.W / 2 ? 1 : -1) * (m.goalW * 0.5 + 1.2), high: false, side: '', off: 1 };
        const gx2 = tc === 0 ? m.L + 2.2 : -2.2;
        bp.push({ t: 0.55, x: gx2, y: M.clamp(sp.y, -1, m.W + 1), loft: sp.high, high: sp.high });
        const how = sp.high ? 'выше ворот' : sp.side ? sp.side + ' штанги' + (sp.off >= 0.5 ? ' на ' + (Math.round(sp.off * 10) / 10).toString().replace('.', ',') + ' м' : '') : '';
        events.push({ type: 'miss', text: 'Мимо' + (how ? ': ' + how : ' ворот') });
        if (!sp.high && sp.off != null && sp.off < 0.35) { fx.push({ t: 0.5, kind: 'post', x: tc === 0 ? m.L : 0, y: M.clamp(sp.y, m.W / 2 - m.goalW / 2, m.W / 2 + m.goalW / 2) }); events.push({ type: 'post', text: 'Штанга!' }); }
      }
      // кадры удара идут после ведения / шага финта
      if (moveShot) remap(from0);
    } else if (act && (act.kind === 'dribble' || act.kind === 'hold')) {
      bp.push({ t: 0, x: bstart.x, y: bstart.y, att: c });
      const odds = outs.chance ? ' (' + Math.round(100 * outs.reduce((p,k) => p + (k.tackler != null ? k.p : 0), 0)) + '%)' : '';
      const fin = () => ({ x: r.ball.owner >= 0 ? r.px[r.ball.owner] : r.ball.x, y: r.ball.owner >= 0 ? r.py[r.ball.owner] : r.ball.y });
      if (act.wasShot) events.push({ type: 'tkl', text: act.wasShot === 'pass' ? 'До паса дело не дошло' : 'До удара дело не дошло' });
      if (o.k === 'tkl' || o.k === 'foul') {
        st.tackles[1 - tc]++;
        bp.push({ t: Math.max(0.05, o.s ?? 0.6), x: o.x, y: o.y });
        if (o.k === 'tkl') { bp.push({ t: 1, x: r.px[o.by], y: r.py[o.by] }); events.push({ type: 'tkl', text: (o.slide ? 'Подкат' : o.read ? (o.exit ? 'Отбор на выходе' : 'Путь перекрыт') : 'Отбор') + odds + ': ' + name(o.by), team: W.team[o.by] }); }
        else events.push({ type: 'foul', text: 'Фол: ' + name(o.by) + (r.penFor >= 0 ? ' — ПЕНАЛЬТИ!' : ' — штрафной') });
      } else if (o.k === 'clear') {
        st.tackles[1 - tc]++;
        bp.push({ t: Math.max(0.05, o.s || 0.6), x: o.x, y: o.y }); const f = fin(); bp.push({ t: 1, x: f.x, y: f.y });
        events.push({ type: 'tkl', text: 'Подкат в аут' + odds + ': ' + name(o.by) + ' выбивает мяч', team: W.team[o.by] });
      } else if (o.k === 'loose' && o.at) {
        bp.push({ t: o.poke ? pokeTime : M.clamp(o.s ?? .6, .05, .8), x: o.at.x, y: o.at.y }); const f = fin(); bp.push({ t: 1, x: f.x, y: f.y });
        if (o.poke) { st.tackles[1 - tc]++; fx.push({ t: pokeTime, kind: 'poke', i: o.by, x: o.at.x, y: o.at.y }); }
        events.push({ type: 'loose', text: (o.poke ? 'Отбор' : 'Подкат' + odds) + ': ' + name(o.by) + ' выбил мяч — он отлетел в сторону', team: o.poke ? W.team[o.by] : undefined });
      } else if (o.k === 'loose') { bp.push({ t: 0.85, x: S.ex[c], y: S.ey[c] }); const f = fin(); bp.push({ t: 1, x: f.x, y: f.y }); events.push({ type: 'loose', text: o.rainbow ? 'Радуга: мяч приземлился ничейным' : 'Мяч отскочил от ноги' }); }
      else {
        if (act.dtype === 'rainbow') {
          // радуга: мяч взлетает над головой и опускается впереди
          const q = (k) => ({ x: px[c] + (S.ex[c] - px[c]) * k, y: py[c] + (S.ey[c] - py[c]) * k });
          bp.push({ t: 0.2, x: q(0.2).x, y: q(0.2).y, att: c });
          bp.push({ t: 0.65, x: q(0.75).x, y: q(0.75).y, loft: true, high: true });
        }
        bp.push({ t: 1, x: S.ex[c], y: S.ey[c], att: c });
        if (outs.chance) events.push({ type: 'beat', text: 'Единоборство — мяч остался у ' + name(c) });
      }
      if (act.dtype === 'roulette' || act.dtype === 'elastico' || act.dtype === 'rainbow') fx.push(Object.assign({ t: 0.2, kind: act.dtype, i: c, x: px[c], y: py[c] }, dirOf(c)));
    } else {
      bp.push({ t: 0, x: bstart.x, y: bstart.y });
      if (o.k === 'gain') {
        const a = o.time;
        bp.push({ t: Math.min(0.95, a), x: ball.x, y: ball.y });
        bp.push({ t: 1, x: r.px[o.by], y: r.py[o.by] });
        events.push({ type: 'gain', text: 'Мяч подобрал ' + name(o.by) });
      }
    }

    // --------- стандарты и голы
    if (r.restart && r.restart !== 'free') {
      const map = { throw: 'Аут', corner: 'Угловой', goalkick: 'Удар от ворот' };
      if (map[r.restart]) events.push({ type: 'out', text: map[r.restart] + ' — ' + (W.team[r.ball.owner] === match.userTeam ? 'мяч у вашей команды' : 'мяч у соперника') });
    }
    if (r.rebound) {
      // Сохраняем путь до борта и после него в общем треке повтора.
      const last = bp.length > 1 ? bp.pop() : null;
      if (o.land && bp.length > 1) bp.pop();
      const start = bp[bp.length - 1] || { ...bstart, t: 0 };
      const target = r.outside || last;
      if (target) {
        const dx = target.x - start.x, dy = target.y - start.y;
        const edge = (p, d, length) => d > 0 ? (length-p)/d : d < 0 ? -p/d : Infinity;
        const u = M.clamp(Math.min(edge(start.x,dx,m.L),edge(start.y,dy,m.W)),0,1);
        const x = start.x + u*dx, y = start.y + u*dy;
        const t = start.t + (1-start.t)*M.clamp(u*.85,.35,.78);
        bp.push({t,x,y,loft:!!last?.loft,high:!!last?.high}, {t:1,x:r.ball.x,y:r.ball.y});
        fx.push({kind:'wall',t,x,y});
      }
      events.push({ type: 'wall', text: 'Отскок от борта' });
    }
    let kickoffFor = -1;
    if (r.penFor >= 0) {
      const gk = W.gkIdx[1 - r.penFor];
      const pGoal = M.clamp(0.78 - ((gk >= 0 ? W.skill[1 - r.penFor].gk : 0.8) - 1) * 0.6 - (W.skill[r.penFor].shot - 1) * 0.3, 0.6, 0.9);
      st.shots[r.penFor]++;
      if (rng() < pGoal) { goalFor = r.penFor; st.onTarget[r.penFor]++; events.push({ type: 'goal', text: 'ГОЛ с пенальти!', team: r.penFor }); }
      else {
        events.push({ type: 'save', text: 'Пенальти не забит!' });
        if (gk >= 0) { r.ball = { owner: gk, x: r.px[gk], y: r.py[gk] }; } else { r.ball = { owner: -1, x: r.penFor === 0 ? m.L - 3 : 3, y: m.W / 2 }; }
      }
    }
    // --------- применяем
    for (let i = 0; i < n; i++) { match.players[i].x = r.px[i]; match.players[i].y = r.py[i]; match.players[i].down = 0; match.players[i].stunned = 0; }
    if(FC.Tactics)FC.Tactics.afterTurn(match,W,S);
    // перезарядка финтов: прошёл ход — у всех минус один; применённый финт уходит на перезарядку
    for (const p of match.players) if (p.cd) { for (const k of Object.keys(p.cd)) if (!(--p.cd[k] > 0)) delete p.cd[k]; if (!Object.keys(p.cd).length) p.cd = null; }
    if (c >= 0 && !restart && FC.cdOf(cdAct) > 0) { const pc = match.players[c]; pc.cd = Object.assign({}, pc.cd || {}, { [FC.cdKey(cdAct)]: FC.cdOf(cdAct) }); }
    // длинный финт: игрок оглушён на один ход
    if (act && act.kind === 'dribble' && FC.DRIBBLE_TYPES[act.dtype] && FC.DRIBBLE_TYPES[act.dtype].stun) {
      match.players[c].down = 1; match.players[c].stunned = 1;
      fx.push({ t: 0.8, kind: 'stun', i: c, x: r.px[c], y: r.py[c] });
      events.push({ type: 'tired', text: name(c) + ' после длинного финта — на следующем ходу доступно 90% движения' });
    }
    const finalPos = { x: Float64Array.from(r.px), y: Float64Array.from(r.py) };
    // подкат мимо и прыжок вратаря: следующий ход игрок почти не двигается
    const winner = (o.k === 'tkl' || o.k === 'foul' || o.k === 'clear' || o.tackler != null) ? (o.tackler != null ? o.tackler : o.by) : -1;
    for (let i = 0; i < n; i++) {
      if (W.slide[i] && i !== c && i !== winner) {
        match.players[i].down = 1;
        events.push({ type: 'down', text: i === u ? 'Подкат мимо — в следующий ход вы почти не двигаетесь' : 'Подкат мимо: ' + name(i) + ' в следующий ход почти не двигается' });
      } else if (W.dive[i] && (!r.ball || r.ball.owner !== i)) {
        match.players[i].down = 1;
        events.push({ type: 'down', text: 'Вратарь ' + name(i) + ' в прыжке — следующий ход почти не двигается' });
      }
    }
    if (goalFor >= 0) {
      match.score[goalFor]++;
      kickoffFor = 1 - goalFor;
      match.restart = null;
    } else {
      match.ball = { owner: r.ball.owner, x: r.ball.owner >= 0 ? r.px[r.ball.owner] : r.ball.x, y: r.ball.owner >= 0 ? r.py[r.ball.owner] : r.ball.y };
      match.restart = r.restart ? { type: r.restart, team: W.team[r.ball.owner] } : null;
    }
    Engine.cupRules(match, W, act, c, events, goalFor);
    // Защита действует только в первый ход нового владения, без продления при удержании.
    const keeper = match.ball.owner;
    if (goalFor < 0 && keeper !== c && W.gk[keeper] && Model.inOwnBox(W, W.team[keeper], match.ball.x, match.ball.y))
      match.ball.hands = true;
    if (match.ball.owner >= 0) st.poss[W.team[match.ball.owner]]++;
    // мяч в сетке
    if (goalFor >= 0 && r.penFor < 0) {
      const gxL = goalFor === 0 ? m.L : 0, kf = bp.filter((k) => k.att == null && Math.abs(k.x - gxL) < 1.7).pop();
      if (kf) fx.push({ t: kf.t, kind: 'net', x: gxL, y: kf.y });
    }
    const arrive = step && (moveShot || movePass) ? { [c]: shotTs } : {};
    if (o.poke) { arrive[c] = pokeTime; arrive[o.by] = Math.min(pokeTime, Math.max(.05, Model.runTime(S,o.by))); }
    if (o.s != null && !o.via && !o.poke && !r.restart && (o.k === 'int' || o.tackler != null)) {
      const i = o.by;
      const t = Math.max(.05, o.s);
      arrive[i] = Math.min(t, Math.max(.05, Model.runTime(S,i)));
      if (o.tackler != null) arrive[c] = t;
      const path = S.path[i];
      if (path) {
        const clipped = [path[0]];
        const x=finalPos.x[i], y=finalPos.y[i];
        for (let j=1; j<path.length; j++) {
          const [a,b]=path[j-1], [u,v]=path[j];
          if (M.segDist(x,y,a,b,u,v).d < 1e-6) break;
          if (j<path.length-1) clipped.push(path[j]);
        }
        S.path[i] = [...clipped,[x,y]];
      }
    }
    if (o.read && S.path[c]) {
      const path = S.path[c], clipped = [path[0]];
      for (let j=1;j<path.length;j++) {
        const [x,y]=path[j-1], [u,v]=path[j];
        if (M.segDist(o.x,o.y,x,y,u,v).d < .01) break;
        if (j<path.length-1) clipped.push(path[j]);
      }
      S.path[c] = [...clipped,[finalPos.x[c],finalPos.y[c]]];
    }
    // остальные добегают к своей точке со своей скоростью: короткая пробежка заканчивается раньше
    for (let i = 0; i < n; i++) {
      if (arrive[i] != null || !S.v) continue;
      const t = Model.runTime(S, i);
      if (t > 0 && t < 1) arrive[i] = Math.max(.05, Math.round(t * 1000) / 1000);
    }
    // Crosses, through balls and loose balls can also end in the keeper's hands.
    if (!contact && match.ball.hands && keeper !== c && goalFor < 0 && !match.restart && bp.length >= 2) {
      contact = bp[bp.length - 1];
      contact.x = finalPos.x[keeper] + (W.team[keeper] === 0 ? 1 : -1) * FC.gkScale(m);
      contact.y = finalPos.y[keeper];
      delete contact.att;
    }
    if (contact) {
      const parry = o.k === 'parry', i = parry ? W.gkIdx[1 - tc] : keeper;
      // Leave room for the catch even when a run-up pushed contact to the last frame.
      if (contact.t > .8) {
        const scale = .8 / contact.t;
        for (const k of bp) k.t *= scale;
        if (parry) bp[bp.length - 1].t = .98;
        if (arrive[c]) arrive[c] *= scale;
        for (const f of fx) if (['header','volley','wall','poke','pokeLine'].includes(f.kind)) f.t *= scale;
      }
      arrive[i] = contact.t;
      fx.push({ kind: parry ? 'parry' : 'catch', i, t: contact.t, x: contact.x, y: contact.y });
    }
    if (o.air && o.k === 'int' && W.air[o.by]) {
      const jump = fx.find(f=>f.kind==='air' && f.i===o.by);
      const touch = bp[bp.length-1].t;
      if (jump) jump.t = Math.max(0,touch-.2);
      arrive[o.by] = Math.min(arrive[o.by] || 1,touch);
    }
    // Держим отдельные отрезки полёта читаемыми даже после ведения.
    if (relays.length) {
      const first=relays[0][0]-1, last=bp.length-1, begin=bp[first].t;
      const weights=bp.slice(first+1).map((p,j)=>{
        const q=bp[first+j];
        return .65+Math.min(1.6,Math.hypot(p.x-q.x,p.y-q.y)/m.moveR*.36)+(p.loft ? .2 : 0);
      });
      const total=weights.reduce((sum,w)=>sum+w,0);
      let elapsed=0;
      for(let j=first+1;j<last;j++){
        elapsed+=weights[j-first-1];
        bp[j].t=begin+(bp[last].t-begin)*elapsed/total;
      }
      for(const [j,i] of relays) {
        bp[j].touch=i;
        arrive[i]=Math.min(arrive[i]||1,bp[j].t);
      }
    }
    const anim = {
      from: { x: Float64Array.from(px), y: Float64Array.from(py) },
      to: finalPos, ball: bp, owner: goalFor >= 0 ? -1 : match.ball.owner,
      // бьющий после ведения добегает до точки удара к моменту удара
      arrive: Object.keys(arrive).length ? arrive : null,
      fx: fx.length ? fx : null,
      paths: Object.keys(S.path).length ? Object.fromEntries(Object.entries(S.path).map(([k, v]) => [k, v.map((q) => [q[0], q[1]])])) : null
    };
    if (kickoffFor >= 0) Engine.kickoff(match, kickoffFor);
    return { o, events, anim, goalFor, kickoffFor, act };
  };

  // ------------------------------------------------------------ итог матча
  Engine.summary = function (match) {
    const counts = {}; FC.CLASS_ORDER.forEach((k) => (counts[k] = 0));
    let accSum = 0, accN = 0;
    for (const h of match.history) {
      if (h.eval.team) {
        for (const it of h.eval.items) counts[it.ev.cls]++;
        if (h.eval.acc != null) { accSum += h.eval.acc; accN++; }
      } else if (!h.eval.auto) { counts[h.eval.cls]++; accSum += h.eval.acc; accN++; }
    }
    const acc = accN ? accSum / accN : 0;
    const [a, b] = match.score;
    // просроченное время и сдача важнее счёта, как в шахматах
    const lost = match.resign >= 0 ? match.resign : match.flag;
    const timeTie = !match.agreedDraw && match.duel && match.over && match.turn >= match.maxTurns &&
      !(lost >= 0) && a === b && match.finalMs ? match.finalMs : null;
    const margin = timeTie ? timeTie[0] - timeTie[1] : a - b;
    const result = lost >= 0 ? (lost === match.userTeam ? 0 : 1) :
      match.agreedDraw || margin === 0 ? 0.5 : (margin > 0) === (match.userTeam === 0) ? 1 : 0;
    return { counts, acc, graded: accN, result, timeTie, score: [a, b], gameRating: Engine.ratingFromAcc(acc), stats: match.stats };
  };
  Engine.ratingFromAcc = function (acc) {
    const pts = [[0, 100], [40, 400], [50, 600], [60, 900], [70, 1200], [80, 1600], [88, 2000], [94, 2400], [98, 2800], [100, 3000]];
    for (let k = 1; k < pts.length; k++) {
      if (acc <= pts[k][0]) {
        const [x0, y0] = pts[k - 1], [x1, y1] = pts[k];
        return Math.round(y0 + (y1 - y0) * (acc - x0) / (x1 - x0));
      }
    }
    return 3000;
  };
})(typeof window !== 'undefined' ? window : globalThis);

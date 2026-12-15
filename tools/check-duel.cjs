// Проверка матча двух людей без браузера и сети: node tools/check-duel.cjs
const assert = require('node:assert/strict'), path = require('node:path');
const root = process.env.GAME_ROOT || path.join(__dirname, '..');
for (const name of ['core', 'tactics', 'model', 'evalfn', 'rules', 'ai', 'engine', 'duel', 'marks']) require(path.join(root, 'js', name + '.js'));
const F = globalThis.FC, D = F.Duel;
// Позиции ниже заданы для поля 5×5 шириной 20 м (каким оно было до 15.12.2026); от ширины проверки не зависят.
F.MODES['5v5'] = F.modeWithW('5v5', 20);
const wire = (x) => JSON.parse(JSON.stringify(x));
const cfgOf = (mode, extra) => Object.assign(D.cleanCfg({ mode, rules: mode === '4v4' ? 'street' : 'fifa', length: 'short' }), { control: 'team', duel: true }, extra);
const create = (cfg, side) => F.Engine.createMatch(Object.assign({}, cfg, { side, seed: 1 }));
const bal = [{ tempo: 'balanced' }, { tempo: 'balanced' }];

// Зеркальная позиция: команда 1 ровно там, где команда 0, но с другой стороны поля.
function mirrored(mode) {
  const m = create(cfgOf(mode), 0), n = m.players.length / 2, L = m.m.L, Wd = m.m.W;
  const spots = m.players.slice(0, n).map((p) => ({ x: p.x * 0.8 + 1, y: p.y }));
  return (owner) => {
    const g = create(cfgOf(mode), 0);
    spots.forEach((s, i) => { Object.assign(g.players[i], s); Object.assign(g.players[i + n], { x: L - s.x, y: Wd - s.y }); });
    g.restart = null; const p = g.players[owner]; g.ball = { owner, x: p.x, y: p.y };
    return { g, n, L, Wd };
  };
}

async function main() {
  // Рапид в турнире: обе стороны продолжают после 50-го и заканчивают на 120-м.
  {
    const cfg = cfgOf('5v5', { rules: 'cup', clock: 'rapid', idle: 'stay' });
    const h = create(cfg, 0), g = create(cfg, 1);
    assert.equal(h.maxTurns, 120);
    assert.equal(create({ ...cfg, clock: 'blitz' }, 0).maxTurns, 50);
    h.score = [1, 2];
    for (const turn of [49, 119]) {
      h.turn = turn;
      const [a, b] = D.resolve(h, [{}, {}], bal);
      D.apply(h, a.state); D.apply(g, D.cleanState(g, wire(b.state)));
      assert.equal(h.over, turn === 119); assert.equal(g.over, h.over);
      assert.equal(g.maxTurns, 120);
    }
    assert.equal(F.Engine.summary(h).result, 0);
    assert.equal(F.Engine.summary(g).result, 1);
    const tie = create({ ...cfg, stage: 'playoff' }, 0);
    tie.turn = 119;
    const pk = D.resolve(tie, [{}, {}], bal)[0];
    assert.equal(pk.state.maxTurns, 180); assert.equal(pk.state.over, false);
  }
  // 1. Условия равны: одинаковая техника, одинаковый арсенал, свои игроки у каждого.
  const w = create(cfgOf('5v5'), 0), b = create(cfgOf('5v5'), 1);
  assert.deepEqual(w.skill[0], w.skill[1]);
  assert.deepEqual(F.AI.aiTypes(w, 0), F.AI.aiTypes(w, 1));
  assert.deepEqual(wire(D.snapshot(w)), wire(D.snapshot(b)));
  assert.equal(b.userTeam, 1);
  b.players.forEach((p, i) => { assert.equal(b.ctrl[i], p.team === 1 ? 1 : 0); assert.equal(w.ctrl[i], p.team === 0 ? 1 : 0); });
  assert.equal(create(cfgOf('5v5', { first: 1 }), 0).ball.owner >= 5, true);

  // 2. Зеркальный ход даёт зеркальный результат: сторона поля не даёт преимущества.
  for (const mode of ['4v4', '5v5']) {
    const make = mirrored(mode), n = F.MODES[mode].n, c = n - 1;
    const A = make(c), B = make(c + n), p = A.g.players[c];
    const oA = { [c]: { tx: p.x, ty: p.y, ball: { kind: 'dribble', dtype: 'carry', tx: p.x + 2, ty: p.y + 1 } }, 1: { tx: A.g.players[1].x + 3, ty: A.g.players[1].y } };
    const flip = (o) => ({ tx: A.L - o.tx, ty: A.Wd - o.ty, ...(o.ball ? { ball: { ...o.ball, tx: A.L - o.ball.tx, ty: A.Wd - o.ball.ty } } : {}) });
    const oB = { [c + n]: flip(oA[c]), [1 + n]: flip(oA[1]) };
    const ra = D.resolve(A.g, [oA, {}], bal)[0].state, rb = D.resolve(B.g, [{}, oB], bal)[0].state;
    for (const i of [c, 1]) {
      assert.ok(Math.abs(ra.players[i].x - (A.L - rb.players[i + n].x)) < 1e-6, mode + ' x');
      assert.ok(Math.abs(ra.players[i].y - (A.Wd - rb.players[i + n].y)) < 1e-6, mode + ' y');
    }
    assert.equal(ra.ball.owner < 0 ? -1 : ra.ball.owner % n, rb.ball.owner < 0 ? -1 : rb.ball.owner % n);
  }

  // 3. Чёрные забивают в левые ворота, счёт и тексты верны для обеих сторон.
  {
    const g = create(cfgOf('5v5'), 0);
    g.restart = null;
    [[38, 1], [30, 2], [30, 18], [25, 3], [25, 17], [38, 10], [20, 3], [20, 17], [12, 15], [3, 10]].forEach(([x, y], i) => Object.assign(g.players[i], { x, y }));
    g.ball = { owner: 9, x: 3, y: 10 };
    const before = wire(D.snapshot(g));
    const [pw, pb] = D.resolve(g, [{}, { 9: { tx: 3, ty: 10, ball: { kind: 'shot', type: 'placed', aimY: 10 } } }], bal);
    assert.deepEqual(wire(D.snapshot(g)), before, 'resolve не меняет исходный матч');
    assert.equal(pw.goalFor, 1); assert.deepEqual(pw.state.score, [0, 1]);
    assert.ok(pw.events.some((e) => e.type === 'goal' && e.text.includes('соперник')));
    assert.ok(pb.events.some((e) => e.type === 'goal' && !e.text.includes('соперник')));
    const guest = create(cfgOf('5v5'), 1); D.apply(guest, D.cleanState(guest, wire(pb.state)));
    assert.equal(F.Engine.summary(guest).result, 1); D.apply(g, pw.state); assert.equal(F.Engine.summary(g).result, 0);
  }

  // 4. Данные от второго игрока: чужие приказы, мусор и бесконечности не проходят.
  {
    const g = create(cfgOf('5v5'), 0), foe = g.players[7];
    const evil = JSON.parse('{"0":{"tx":40,"ty":0},"7":{"tx":1e999,"ty":"x","ball":{"kind":"pass","type":"hack","to":1},"recv":{"type":"<b>"}},"__proto__":{"a":1},"99":{"tx":1}}');
    const clean = D.cleanInput(g, 1, evil);
    assert.deepEqual(Object.keys(clean), ['7']);
    assert.deepEqual(clean[7], { tx: foe.x, ty: foe.y });
    const far = D.resolve(g, [{}, { 7: { tx: 0, ty: 0 } }], bal)[0].state.players[7];
    assert.ok(Math.hypot(far.x - foe.x, far.y - foe.y) <= F.AI.radius(F.Model.makeWorld(g), 7) + 0.02, 'радиус ограничен');
    assert.throws(() => D.cleanCfg({ mode: 'constructor', rules: 'fifa', length: 'short' }));
    assert.throws(() => D.cleanPacket(g, { acts: [] }));
    assert.equal(D.cleanName('‮  Вася\n'), 'Вася'); assert.equal(D.cleanName(''), 'Друг');
  }

  // Часы: идут только у того, кто думает; просроченное время важнее счёта.
  {
    const C = D.Clock, c = C.create('blitz', 1000);
    assert.equal(C.create('none', 0), null); assert.equal(D.cleanCfg({ mode: '5v5', rules: 'fifa', length: 'short', clock: 'constructor' }).clock, 'none');
    assert.equal(D.cleanCfg({ mode: '5v5', rules: 'fifa', length: 'short', clock: 'rapid' }).clock, 'rapid');
    C.set(c, [true, false], 1000); assert.equal(C.left(c, 0, 61000), 240000); assert.equal(C.left(c, 1, 61000), 300000);
    C.set(c, [false, true], 61000); assert.equal(C.left(c, 0, 99000), 240000);
    C.set(c, [false, false], 71000); C.add(c, 'blitz', 80000); assert.deepEqual(c.ms, [245000, 295000]);
    C.set(c, [true, true], 80000); assert.equal(C.fallen(c, 324999), -1); assert.equal(C.fallen(c, 325000), 0); assert.equal(C.left(c, 0, 1e9), 0);
    assert.deepEqual(C.clean({ ms: ['x', -5], run: [1, true] }, 7), { ms: [0, 0], run: [false, true], t: 7 });
    assert.equal(C.text(300000), '5:00'); assert.equal(C.text(61999), '1:01'); assert.equal(C.text(9940), '9,9'); assert.equal(C.text(0), '0,0');
    for (const side of [0, 1]) { const g = create(cfgOf('5v5'), side); g.score = [3, 0]; g.flag = 0; g.over = true; assert.equal(F.Engine.summary(g).result, side); }
  }

  // Рисунки: случайный клик не оставляет следа, ластик и очистка отменяются.
  {
    const K = F.Marks, line = (t, x0, y0, x1, y1) => { K.begin(t, 'pink', x0, y0, 1); K.move(x1, y1); return K.end(0.5); };
    assert.equal(line('arrow', 5, 5, 5.1, 5), false); assert.equal(K.list.length, 0);
    assert.ok(line('arrow', 0, 0, 10, 0)); assert.ok(line('ring', 20, 10, 23, 10)); assert.equal(K.list[1].r, 3);
    assert.equal(K.dist(K.list[0], 5, 2), 2); assert.equal(K.dist(K.list[1], 20, 10), 3);
    K.begin('erase', null, 5, 0.3, 0.5); K.end(); assert.equal(K.list.length, 1);
    K.clear(); assert.equal(K.list.length, 0); K.undo(); K.undo(); assert.equal(K.list.length, 2); K.reset(); assert.equal(K.canUndo(), false);
  }
  // Пас в свободную зону: мяч ложится дальше круга партнёра, подобрать его можно следующим ходом.
  {
    const set = (side, foe) => {
      const g = create(cfgOf('5v5'), 0), L = g.m.L, Wd = g.m.W, me = side * 5, op = 5 - me;
      const put = (i, x, y) => Object.assign(g.players[i], side ? { x: L - x, y: Wd - y } : { x, y });
      [[2, 10], [8, 17], [8, 3], [12, 10], [16, 5]].forEach((s, i) => put(me + i, ...s));
      [[38, 10], [30, 18], [32, 16], [34, 18], foe].forEach((s, i) => put(op + i, ...s));
      const c = me + 3, p = g.players[c]; g.restart = null; g.ball = { owner: c, x: p.x, y: p.y };
      return { g, c, to: me + 4, pt: (x, y) => (side ? [L - x, Wd - y] : [x, y]), p };
    };
    const play = (side, foe, qx, qy) => {
      const s = set(side, foe), [x, y] = s.pt(qx, qy), o = { [s.c]: { tx: s.p.x, ty: s.p.y, ball: { kind: 'pass', type: 'through', to: s.to, qx: x, qy: y, free: true } } };
      return Object.assign(s, { pk: D.resolve(s.g, side ? [{}, wire(o)] : [wire(o), {}], bal)[side] });
    };
    for (const side of [0, 1]) {
      const a = play(side, [30, 15], 24, 5), st = a.pk.state, [x, y] = a.pt(24, 5), run = F.AI.radius(F.Model.makeWorld(a.g), a.to);
      assert.equal(st.ball.owner, -1); assert.ok(Math.hypot(st.ball.x - x, st.ball.y - y) < 1e-6);
      const r = st.players[a.to], p0 = a.g.players[a.to];
      assert.ok(Math.abs(Math.hypot(r.x - p0.x, r.y - p0.y) - run) < 1e-6, 'партнёр бежит к мячу в полную силу');
      assert.ok(a.pk.events.some((e) => e.type === 'free'));
      D.apply(a.g, D.cleanState(a.g, wire(st)));
      const o = { [a.to]: { tx: x, ty: y } };
      assert.equal(D.resolve(a.g, side ? [{}, o] : [o, {}], bal)[side].state.ball.owner, a.to, 'следующим ходом мяч подобран');
      // соперник, оказавшийся в этой точке, забирает мяч; слишком далёкая точка подтягивается
      assert.equal(play(side, [24.3, 5.8], 24, 5).pk.state.ball.owner, 9 - side * 5);
      const far = play(side, [30, 15], 39, 5), b = far.pk.state.ball, fp = far.g.players[far.to];
      assert.ok(b.owner >= 0 || Math.hypot(b.x - fp.x, b.y - fp.y) <= 2 * run + 3.1);
    }
  }
  assert.ok(!F.Tactics.zones.some((z) => z[0] === 'cb') && !F.Tactics.major.has('cb'));

  // 5. Целые матчи: хозяин и гость после каждого хода видят одну и ту же позицию; оценка есть у обоих.
  for (const mode of ['4v4', '5v5', '11v11']) for (const idle of ['auto', 'stay']) {
    const cfg = cfgOf(mode, { idle }), host = create(cfg, 0), guest = create(cfg, 1);
    const rnd = F.rng(77), turns = mode === '11v11' ? 4 : 30;
    let goals = 0, worst = 0;
    for (let t = 0; t < turns && !host.over; t++) {
      const orders = [host, guest].map((m) => {
        const W = F.Model.makeWorld(m), out = {}, c = m.ball.owner;
        const px = m.players.map((p) => p.x), py = m.players.map((p) => p.y);
        m.players.forEach((p, i) => { if (m.ctrl[i] && i !== c && rnd() < 0.5) out[i] = { tx: p.x + (rnd() - 0.5) * 8, ty: p.y + (rnd() - 0.5) * 8, slide: rnd() < 0.1 }; });
        if (c >= 0 && m.ctrl[c]) {
          const r = m.restart ? m.restart.type : null;
          const opts = F.AI.genBallActions(W, Float64Array.from(px), Float64Array.from(py), c, r, m.lvl.arsenal, {});
          let a = opts[Math.floor(rnd() * opts.length)];
          if (a.kind === 'pass' && r !== 'throw' && rnd() < 0.4) { const q = m.players[a.to], R = F.AI.freeRadius(W, a.to), g = rnd() * 6.28; a = { kind: 'pass', type: 'through', to: a.to, qx: q.x + Math.cos(g) * R, qy: q.y + Math.sin(g) * R, free: true }; }
          out[c] = a.kind === 'dribble' || a.kind === 'hold' ? { tx: a.tx, ty: a.ty, ball: a } : { tx: px[c], ty: py[c], ball: a };
        }
        return wire(out);
      });
      const t0 = performance.now();
      const [pw, pb] = D.resolve(host, orders, [{ tempo: 'burst' }, { tempo: 'patient' }]);
      worst = Math.max(worst, performance.now() - t0);
      const shared = {style:'arc',tier:3};
      pb.shared = shared;
      const gp = D.cleanPacket(guest, wire(pb)), hp = D.cleanPacket(host, wire(pw));
      assert.deepEqual(gp.shared, shared);
      assert.equal(hp.shared, undefined);
      const grades = ev => ev.items.map(it => [it.i,it.ev.cls]);
      const predicted = host.turn < 3 ? grades((await D.evaluateFoe(guest,D.snapshot(guest),gp)).eval) : null;
      for (const [m, pk] of [[host, hp], [guest, gp]]) {
        const r = await D.evaluate(m, pk);
        if (m === host && predicted) assert.deepEqual(predicted,grades(r.eval));
        for (const it of r.eval.items) { assert.equal(m.players[it.i].team, m.userTeam); assert.ok(F.CLASSES[it.ev.cls] && Number.isFinite(it.ev.acc)); }
        if (idle === 'stay') assert.ok(r.eval.items.length >= m.m.n - 2);
        D.apply(m, pk.state);
      }
      assert.deepEqual(wire(D.snapshot(guest)), wire(D.snapshot(host)));
      for (const p of host.players) assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y));
      assert.ok(JSON.stringify(pb).length < 60000, 'пакет помещается в сообщение');
      if (pw.goalFor >= 0) goals++;
    }
    console.log('PASS duel', mode, idle, 'голов', goals, 'расчёт хода до', Math.round(worst) + ' мс');
  }
  // Турнирные правила в матче с другом: первый пас на вратаря разрешён, второй за ту же атаку — мяч сопернику;
  // счётчик доходит до гостя вместе с позицией.
  {
    const cfg = cfgOf('5v5', { rules: 'cup', stage: 'playoff' });
    assert.equal(cfg.rules, 'cup'); assert.equal(cfg.stage, 'playoff');
    assert.equal(D.cleanCfg({ mode: '11v11', rules: 'cup', length: 'short' }).rules, 'fifa');
    const host = create(cfg, 0), guest = create(cfg, 1);
    const gk = host.players.findIndex((p) => p.team === 0 && p.gk), c = host.players.findIndex((p) => p.team === 0 && !p.gk);
    const turn = () => {
      Object.assign(host.players[c], { x: 8, y: 10 }); Object.assign(host.players[gk], { x: 2, y: 10 });
      for (const p of host.players) if (p.team === 1) p.x = Math.max(p.x, 25);
      host.ball = { owner: c, x: 8, y: 10 }; host.restart = null;
      const [pw, pb] = D.resolve(host, [{ [c]: { tx: 8, ty: 10, ball: { kind: 'pass', type: 'ground', to: gk } } }, {}], bal);
      D.apply(host, pw.state); D.apply(guest, D.cleanState(guest, wire(pb.state)));
      return host.players[host.ball.owner].team;
    };
    assert.equal(turn(), 0, 'первый пас на вратаря в PvP разрешён');
    assert.deepEqual(guest.cupS.gk, [1, 0], 'гость знает о первом пасе');
    assert.equal(turn(), 1, 'второй пас за атаку — мяч сопернику');
    assert.equal(guest.ball.owner >= 0 && guest.players[guest.ball.owner].team, 1);
  }
  console.log('PASS равные условия, зеркальность, голы чёрных, проверка данных, совпадение позиций');
}
main().catch((e) => { console.error(e); process.exit(1); });

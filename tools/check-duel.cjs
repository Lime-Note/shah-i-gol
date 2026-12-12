// Проверка матча двух людей без браузера и сети: node tools/check-duel.cjs
const assert = require('node:assert/strict'), path = require('node:path');
const root = process.env.GAME_ROOT || path.join(__dirname, '..');
for (const name of ['core', 'tactics', 'model', 'evalfn', 'rules', 'ai', 'engine', 'duel']) require(path.join(root, 'js', name + '.js'));
const F = globalThis.FC, D = F.Duel;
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
          const a = opts[Math.floor(rnd() * opts.length)];
          out[c] = a.kind === 'dribble' || a.kind === 'hold' ? { tx: a.tx, ty: a.ty, ball: a } : { tx: px[c], ty: py[c], ball: a };
        }
        return wire(out);
      });
      const t0 = performance.now();
      const [pw, pb] = D.resolve(host, orders, [{ tempo: 'burst' }, { tempo: 'patient' }]);
      worst = Math.max(worst, performance.now() - t0);
      const gp = D.cleanPacket(guest, wire(pb)), hp = D.cleanPacket(host, wire(pw));
      for (const [m, pk] of [[host, hp], [guest, gp]]) {
        const r = await D.evaluate(m, pk);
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
  console.log('PASS равные условия, зеркальность, голы чёрных, проверка данных, совпадение позиций');
}
main().catch((e) => { console.error(e); process.exit(1); });

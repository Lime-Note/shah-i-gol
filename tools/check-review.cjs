// Проверка разбора партии, рейтинга и друзей без браузера: node tools/check-review.cjs
const assert = require('node:assert/strict'), path = require('node:path');
const root = process.env.GAME_ROOT || path.join(__dirname, '..');
const store = {};
globalThis.localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = v; }, removeItem: (k) => { delete store[k]; } };
for (const name of ['core', 'tactics', 'model', 'evalfn', 'rules', 'ai', 'engine', 'duel', 'duel-net', 'friends', 'account', 'profile', 'analysis', 'archive', 'views']) require(path.join(root, 'js', name + '.js'));
const F = globalThis.FC, D = F.Duel, P = F.Profile;
const wire = (x) => JSON.parse(JSON.stringify(x));

async function main() {
  // 1. Эло: сколько один получил, столько другой потерял; начисление не уводит рейтинг в минус.
  for (const [a, b] of [[1200, 1200], [1500, 1100], [900, 2300]]) for (const r of [0, 0.5, 1]) {
    assert.equal(D.eloDelta(a, b, r) + D.eloDelta(b, a, 1 - r), 0);
  }
  assert.equal(D.eloDelta(1200, 1200, 1), 16); assert.deepEqual([1, 0.5, 0].map((r) => D.eloDelta(2000, 1200, r)), [1, -16, -32]);
  assert.ok(D.eloDelta(1100, 1500, 1) > D.eloDelta(1500, 1100, 1));
  assert.deepEqual(D.cleanRate([1200, 1e9]), [1200, 4000]); assert.equal(D.cleanRate([1, 'x']), null); assert.equal(D.cleanRate(null), null);

  // 2. Профиль: старые профили получают новые поля, код игрока переживает перезагрузку.
  store['shahigol.v1'] = JSON.stringify({ current: 'p1', profiles: { p1: { id: 'p1', name: 'Старый', elo: 1300, games: 5, wins: 3, draws: 1, losses: 1, history: [] } } });
  P.load(); const uid = P.cur().uid;
  assert.ok(F.Friends.isUid(uid)); P.load(); assert.equal(P.cur().uid, uid); assert.equal(P.cur().elo, 1300); assert.equal(P.cur().eloD, 1300);
  const r1 = P.applyDuel(1, [1200, 1400]); assert.equal(r1.after, 1300 + r1.delta); assert.equal(P.cur().wins, 4); assert.equal(P.cur().elo, r1.after);
  for (let i = 0; i < 60; i++) P.addRecent({ id: 'g' + i }); assert.equal(P.cur().recent.length, P.recentMax); assert.equal(P.findRecent('g59').id, 'g59'); assert.equal(P.findRecent('g0'), null);

  // 3. Друзья: чужим данным верим только по формату, незнакомцы без заявки в список не попадают.
  const Fr = F.Friends, u2 = Fr.newUid(), u3 = Fr.newUid();
  assert.equal(Fr.uidFrom('https://x.y/#friend=' + u2), u2); assert.equal(Fr.uidFrom('https://x.y/#duel=' + u2), null); assert.equal(F.DuelNet.roomFrom('https://x.y/#friend=' + u2), null);
  assert.equal(Fr.cleanCard({ uid: '__proto__', name: '', elo: 'x' }).uid, ''); assert.equal(Fr.cleanCard({ uid: u2, elo: 1e9 }).elo, 4000);
  const out = []; const say = (from, d) => Fr.receive(from, Object.assign({ v: F.DuelNet.version, card: { name: 'Петя', elo: 1250 } }, d), (o) => out.push(o.t), {});
  say(u3, { t: 'hi', f: false }); assert.equal(Fr.get(u3), null);
  say(u2, { t: 'invite', f: false, room: 'abcdefghijkmnpqr' }); assert.equal(out.pop(), 'no');
  say(u2, { t: 'hi', f: true }); assert.equal(Fr.requests().length, 1); assert.equal(Fr.list().length, 0);
  Fr.start = () => {}; Fr.add(u2); assert.equal(Fr.list()[0].name, 'Петя'); assert.equal(Fr.requests().length, 0);
  say(u2, { t: 'invite', f: true, room: 'abcdefghijkmnpqr', text: '<b>' }); assert.equal(out.pop(), 'got'); assert.equal(Fr.invite.name, 'Петя');
  say(u2, { t: 'invite', f: true, room: 'abcdefghijkmnpqr' }); assert.equal(out.pop(), 'busy');
  Fr.invite.answer(true); assert.equal(out.pop(), 'yes'); assert.equal(Fr.invite, null);
  Fr.remove(u2); say(u2, { t: 'hi', f: true }); assert.equal(Fr.requests().length, 0, 'удалённый друг не засыпает заявками');
  assert.equal(Fr.get('constructor'), null);
  const notices = [], calls = [];
  Fr.onrequest = x => notices.push(x.uid);
  say(u3,{t:'hi',f:true}); say(u3,{t:'hi',f:true});
  assert.deepEqual(notices,[u3]);
  Fr.state = 'on'; Fr.hub = {ask(uid, msg, cb) { calls.push({uid,msg,cb}); return {close(){}}; }};
  Fr.add(u3); Fr.get(u3).mutual = false;
  calls[0].cb.fail();
  Fr.retryRequests(); assert.equal(calls.length,1);
  Fr.live[u3].t -= 31000;
  Fr.retryRequests(); Fr.retryRequests(); assert.equal(calls.length,2);
  calls[1].cb.reply({t:'here',f:true,card:{name:'Друг'}},{close(){}});
  assert.equal(Fr.get(u3).mutual,true);
  Fr.hub = null; Fr.state = 'off';

  // 4. Выход из матча — поражение при любом счёте.
  const cfg = Object.assign(D.cleanCfg({ mode: '5v5', rules: 'fifa', length: 'short' }), { control: 'team', duel: true, seed: 1 });
  assert.equal(cfg.rated, true); assert.equal(D.cleanCfg(Object.assign({}, cfg, { rated: false })).rated, false);
  for (const side of [0, 1]) { const m = F.Engine.createMatch(Object.assign({}, cfg, { side })); m.score = [3, 0]; m.agreedDraw = true; assert.equal(F.Engine.summary(m).result, 0.5); m.agreedDraw = false; m.resign = 0; assert.equal(F.Engine.summary(m).result, side === 0 ? 0 : 1); }

  // Match clocks are captured once, then shared through the turn and reconnect packets.
  for (const [clock, ms, result] of [['rapid',[240000,60000],1], ['rapid',[59999,60000],0],
      ['rapid',[60000,60000],.5], ['none',[240000,60000],.5]]) {
    const make = side => F.Engine.createMatch({...cfg, side, rules:'cup', stage:'group', clock, idle:'stay'});
    const host = make(0);
    host.score = [2,2]; host.turn = host.maxTurns - 1;
    const packets = D.resolve(host,[{},{}],[{},{}],{ms:ms.slice()});
    const deltas = [];
    for (const side of [0,1]) {
      const m = make(side);
      D.apply(m,D.cleanPacket(m,packets[side]).state);
      D.apply(m,D.cleanState(m,D.snapshot(m)));
      const summary = F.Engine.summary(m);
      assert.equal(summary.result,side ? 1-result : result);
      assert.deepEqual(summary.timeTie,clock==='none' ? null : ms);
      deltas.push(D.eloDelta(side?1200:2027,side?2027:1200,summary.result));
      m.flag = side; assert.equal(F.Engine.summary(m).result,0);
      m.flag = -1; m.score = [1,2]; assert.equal(F.Engine.summary(m).result,side);
    }
    assert.equal(deltas[0]+deltas[1],0);
  }

  // 5. Разбор соперника совпадает с тем, что он сам видит у себя, и не меняет матч.
  const ms = [0, 1].map((side) => F.Engine.createMatch(Object.assign({}, cfg, { side }))), logs = [[], []], adv = [[{ E: 0, goal: -1 }], [{ E: 0, goal: -1 }]];
  let rnd = F.rng(7); if (typeof rnd !== 'function') rnd = Math.random;
  for (let t = 0; t < 6; t++) {
    const host = ms[0], c = host.ball.owner;
    const orders = ms.map((m) => {
      const o = {}, W = F.Model.makeWorld(m);
      m.players.forEach((p, i) => { if (m.ctrl[i] && i !== c && i % 5) o[i] = { tx: p.x + (rnd() - 0.5) * 8, ty: p.y + (rnd() - 0.5) * 8 }; });
      if (c >= 0 && m.ctrl[c]) {
        const px = Float64Array.from(m.players.map((p) => p.x)), py = Float64Array.from(m.players.map((p) => p.y));
        const l = F.AI.genBallActions(W, px, py, c, m.restart ? m.restart.type : null, m.lvl.arsenal, {}), a = l[Math.floor(rnd() * l.length)];
        o[c] = a.kind === 'pass' || a.kind === 'shot' ? { tx: px[c], ty: py[c], ball: a } : { tx: a.tx, ty: a.ty, ball: a };
      }
      return wire(o);
    });
    const pk = D.resolve(host, orders, [{}, {}]).map((p, s) => D.cleanPacket(ms[s], wire(p)));
    for (const s of [0, 1]) {
      const m = ms[s], pre = D.snapshot(m), before = { x: m.players.map((p) => p.x), y: m.players.map((p) => p.y), ball: Object.assign({}, m.ball), minute: F.Engine.minute(m), down: [] };
      const own = await D.evaluate(m, pk[s]);
      logs[s].push({ before, orders: own.orders, eval: own.eval, events: pk[s].events, goalFor: pk[s].goalFor, team: true, desc: '', raw: wire({ pre, pk: pk[s] }) });
      D.apply(m, pk[s].state); m.history.push({ eval: own.eval, score: m.score.slice() }); adv[s].push({ E: (s ? -1 : 1) * t % 3, goal: pk[s].goalFor });
    }
  }
  for (const s of [0, 1]) {
    const m = ms[s], was = wire(D.snapshot(m));
    for (let k = 0; k < logs[s].length; k++) {
      const lt = logs[s][k], r = await D.evaluateFoe(m, lt.raw.pre, lt.raw.pk);
      assert.deepEqual(r.eval.items.map((i) => [i.i, i.ev.cls, i.ev.acc]), logs[1 - s][k].eval.items.map((i) => [i.i, i.ev.cls, i.ev.acc]), 'ход ' + k);
      lt.foe = r;
    }
    assert.deepEqual(wire(D.snapshot(m)), was); assert.equal(m.userTeam, s);
    const g = { turnLog: logs[s], advHist: adv[s], players: m.players, userTeam: s, userIdx: -1 }, rep = F.Analysis.report(g);
    assert.equal(rep.me.n, logs[s].reduce((a, lt) => a + lt.eval.items.length, 0)); assert.equal(Object.values(rep.me.counts).reduce((a, b) => a + b, 0), rep.me.n);
    assert.equal(rep.me.parts.reduce((a, x) => a + x.n, 0), rep.me.n); assert.equal(rep.me.sits.reduce((a, x) => a + x.n, 0), rep.me.n, 'каждое решение попало в свою ситуацию');
    assert.ok(rep.foe && Math.abs(rep.me.acc - F.Engine.summary(m).acc) < 0.06, 'точность как в итогах');
    const html = F.Views.report(rep, g, { foeName: 'x', graph: '', progress: null });
    assert.ok(!/undefined|NaN|null/.test(html), (html.match(/.{60}(undefined|NaN|null).{60}/s) || [''])[0]);
    const rec = F.Archive.pack('id', { match: m, turnLog: logs[s], advHist: adv[s], cfg }); structuredClone(rec);
    assert.equal(rec.match.rng, null); assert.equal(m.history[0].eval !== undefined, true);
    if (!s) console.log('запись хода ≈', Math.round(JSON.stringify(rec).length / logs[s].length / 1024), 'КБ');
  }
  console.log('PASS рейтинг, профиль, друзья, сдача, разбор соперника, отчёт, запись партии');
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });

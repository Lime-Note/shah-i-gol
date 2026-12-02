// Самоигра режима «Тренер»: node tools/selfplay-team.js [mode] [level] [policy] [matches] [turns] [rules] [idle]
// policy: ai — приказы как у командного ИИ (все игроки получают приказ), stay — никто не двигается,
//         random — случайные приказы, none — без приказов (при idle=auto команда играет сама).
const path = require('path');
const dir = path.join(__dirname, '..', 'js');
['core', 'model', 'evalfn', 'rules', 'ai', 'engine'].forEach((f) => require(path.join(dir, f + '.js')));
const FC = globalThis.FC;

const mode = process.argv[2] || '5v5';
const level = process.argv[3] || 'queen';
const policy = process.argv[4] || 'ai';
const N = +(process.argv[5] || 2);
const turns = +(process.argv[6] || 40);
const rules = process.argv[7] || 'fifa';
const idle = process.argv[8] || 'stay';

function aiOrders(match, prep) {
  // план командного ИИ для своих игроков: временно включаем авто-режим
  const saved = match.idle;
  match.idle = 'auto';
  const W = FC.Model.makeWorld(match);
  const plan = FC.AI.planTurn(match, W, null);
  match.idle = saved;
  const orders = {}, c = match.ball.owner, restart = match.restart ? match.restart.type : null;
  for (let i = 0; i < W.n; i++) {
    if (!match.ctrl[i]) continue;
    orders[i] = { tx: plan.acts[i].tx, ty: plan.acts[i].ty };
  }
  if (c >= 0 && match.ctrl[c]) {
    const opts = FC.AI.evalBallActions(W, plan.px, plan.py, c, restart, FC.AI.genBallActions(W, plan.px, plan.py, c, restart, match.lvl.arsenal, {}));
    const b = FC.AI.choose(opts, 0, null);
    orders[c] = b.kind === 'dribble' || b.kind === 'hold' ? { tx: b.tx, ty: b.ty, ball: b } : { tx: plan.px[c], ty: plan.py[c], ball: b };
  }
  return orders;
}
function randOrders(match, prep, rng) {
  const W = prep.W, plan = prep.plan, orders = {}, c = match.ball.owner, restart = match.restart ? match.restart.type : null;
  for (let i = 0; i < W.n; i++) {
    if (!match.ctrl[i]) continue;
    if (i === c) {
      const acts = FC.AI.genBallActions(W, plan.px, plan.py, c, restart, match.lvl.arsenal, {});
      const a = acts[Math.floor(rng() * acts.length)];
      orders[i] = a.kind === 'dribble' || a.kind === 'hold' ? { tx: a.tx, ty: a.ty, ball: a } : { tx: plan.px[c], ty: plan.py[c], ball: a };
      continue;
    }
    const R = FC.AI.radius(W, i, false, false);
    const ang = rng() * Math.PI * 2, r = Math.sqrt(rng()) * R;
    orders[i] = { tx: plan.px[i] + Math.cos(ang) * r, ty: plan.py[i] + Math.sin(ang) * r };
  }
  return orders;
}

const agg = {}; FC.CLASS_ORDER.forEach((k) => (agg[k] = 0));
const head = {}; FC.CLASS_ORDER.forEach((k) => (head[k] = 0));
let goals = [0, 0], shots = [0, 0], nT = 0, nItems = 0, accSum = 0, accN = 0, maxMs = 0, tSum = 0;
for (let g = 0; g < N; g++) {
  const formation = Object.keys(FC.FORMATIONS[mode])[0];
  const match = FC.Engine.createMatch({ mode, rules, level, formation, turns, seed: 2000 + g, control: 'team', idle });
  const rng = FC.rng(99 + g);
  while (!match.over) {
    const ts = Date.now();
    const prep = FC.Engine.prepare(match);
    let orders = {};
    if (policy === 'ai') orders = aiOrders(match, prep);
    else if (policy === 'random') orders = randOrders(match, prep, rng);
    const r = FC.Engine.playTurn(match, orders, prep);
    const ms = Date.now() - ts; if (ms > maxMs) maxMs = ms; tSum += ms;
    nT++;
    for (const it of r.eval.items) { agg[it.ev.cls]++; nItems++; }
    if (r.eval.cls) head[r.eval.cls]++;
    if (r.eval.acc != null) { accSum += r.eval.acc; accN++; }
    if (process.env.VERBOSE) console.log(match.turn, r.eval.cls, r.eval.acc, r.eval.items.map((x) => '#' + x.num + ':' + x.ev.cls).join(' '), '|', r.res.events.map((e) => e.text).join(' | '));
  }
  goals[0] += match.score[0]; goals[1] += match.score[1];
  shots[0] += match.stats.shots[0]; shots[1] += match.stats.shots[1];
  const sum = FC.Engine.summary(match);
  console.log(`match ${g}: ${match.score.join(':')} shots ${match.stats.shots.join('/')} poss ${match.stats.poss.join('/')} acc ${sum.acc.toFixed(1)}`);
}
console.log('goals', goals, 'shots', shots, 'turns', nT, 'ms/turn', (tSum / nT).toFixed(0), 'max', maxMs);
console.log('items/turn', (nItems / nT).toFixed(1), 'acc', accN ? (accSum / accN).toFixed(1) : '-');
console.log('player classes', agg);
console.log('turn headline', head);

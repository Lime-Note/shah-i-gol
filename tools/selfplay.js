// Самоигра для проверки и калибровки движка: node tools/selfplay.js [mode] [level] [policy] [matches] [turns]
const path = require('path');
const dir = path.join(__dirname, '..', 'js');
['core', 'model', 'evalfn', 'rules', 'ai', 'engine'].forEach((f) => require(path.join(dir, f + '.js')));
const FC = globalThis.FC;

const mode = process.argv[2] || '11v11';
const level = process.argv[3] || 'queen';
const policy = process.argv[4] || 'random';
const N = +(process.argv[5] || 3);
const turns = +(process.argv[6] || 50);
const rules = process.argv[7] || 'fifa';

function randAct(match, W, plan, rng) {
  const u = match.userIdx, p = match.players[u], m = match.m;
  const hasBall = match.ball.owner === u;
  if (!hasBall) {
    const R = FC.AI.radius(W, u, false, false);
    const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * R;
    const q = FC.AI.clampTo(W, u, plan.px, plan.py, p.x + Math.cos(a) * r, p.y + Math.sin(a) * r, R);
    return { tx: q[0], ty: q[1] };
  }
  const restart = match.restart ? match.restart.type : null;
  const acts = FC.AI.genBallActions(W, plan.px, plan.py, u, restart, match.lvl.arsenal, {});
  const a = acts[Math.floor(rng() * acts.length)];
  if (a.kind === 'dribble' || a.kind === 'hold') return { tx: a.tx, ty: a.ty, ball: a };
  return { tx: p.x, ty: p.y, ball: a };
}

const t0 = Date.now();
const agg = {}; FC.CLASS_ORDER.forEach((k) => (agg[k] = 0));
let goals = [0, 0], shots = [0, 0], nT = 0, accSum = 0, maxMs = 0;
const sitCount = {};
const deltas = [], spreads = [], deffs = [];
for (let g = 0; g < N; g++) {
  const formation = Object.keys(FC.FORMATIONS[mode])[0];
  const userSlot = +(process.argv[8] || (mode === '11v11' ? 6 : 2));
  const match = FC.Engine.createMatch({ mode, rules, level, formation, userSlot, turns, seed: 1000 + g });
  const rng = FC.rng(77 + g);
  while (!match.over) {
    const ts = Date.now();
    const prep = FC.Engine.prepare(match);
    let ua;
    if (policy === 'random') ua = randAct(match, prep.W, prep.plan, rng);
    else if (policy === 'stay') {
      const p = match.players[match.userIdx];
      ua = match.ball.owner === match.userIdx ? { tx: p.x, ty: p.y, ball: { kind: 'hold', dtype: 'carry', tx: p.x, ty: p.y } } : { tx: p.x, ty: p.y };
    } else {
      const p = match.players[match.userIdx];
      const dummy = match.ball.owner === match.userIdx ? { tx: p.x, ty: p.y, ball: { kind: 'hold', dtype: 'carry', tx: p.x, ty: p.y } } : { tx: p.x, ty: p.y };
      const ev = FC.AI.evaluateUser(match, prep.W, prep.plan, dummy);
      ua = ev.best;
    }
    const r = FC.Engine.playTurn(match, ua, prep);
    const ms = Date.now() - ts; if (ms > maxMs) maxMs = ms;
    agg[r.eval.cls]++; nT++; accSum += r.eval.acc;
    sitCount[r.eval.sit] = (sitCount[r.eval.sit] || 0) + 1;
    deltas.push(r.eval.delta); spreads.push(r.eval.spread); deffs.push(r.eval.dEff);
    if (policy === 'best' && !['best','great','brilliant'].includes(r.eval.cls)) console.log('NONBEST', match.turn, r.eval.sit, r.eval.cls, r.eval.delta, JSON.stringify(ua), JSON.stringify(r.eval.best));
    if (process.env.VERBOSE) console.log(match.turn, r.eval.sit, r.eval.cls, r.eval.delta.toFixed(4), r.res.events.map((e) => e.text).join(' | '), '\n   ', r.eval.text.join(' / '));
  }
  goals[0] += match.score[0]; goals[1] += match.score[1];
  shots[0] += match.stats.shots[0]; shots[1] += match.stats.shots[1];
  console.log(`match ${g}: ${match.score.join(':')} shots ${match.stats.shots.join('/')} poss ${match.stats.poss.join('/')} passes ${match.stats.passesOk.join('/')} of ${match.stats.passes.join('/')}`);
}
deltas.sort((a, b) => a - b);
const q = (p) => deltas[Math.floor(p * (deltas.length - 1))].toFixed(4);
console.log('goals', goals, 'shots', shots, 'turns', nT, 'ms/turn', ((Date.now() - t0) / nT).toFixed(1), 'max', maxMs);
console.log('classes', agg, 'acc', (accSum / nT).toFixed(1));
console.log('sit', sitCount);
console.log('delta quantiles 10/25/50/75/90:', q(0.1), q(0.25), q(0.5), q(0.75), q(0.9));
const qq = (arr, p) => { const a = arr.slice().sort((x, y) => x - y); return a[Math.floor(p * (a.length - 1))].toFixed(4); };
console.log('spread quantiles 10/25/50/75/90:', [0.1, 0.25, 0.5, 0.75, 0.9].map((p) => qq(spreads, p)).join(' '));
console.log('dEff quantiles 10/25/50/75/90:', [0.1, 0.25, 0.5, 0.75, 0.9].map((p) => qq(deffs, p)).join(' '));

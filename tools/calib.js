// Калибровка шкалы оценок: собирает «сырые» потери ходов уровня командного ИИ и случайных ходов,
// затем показывает распределение классов при текущих AI.CAL.
// node tools/calib.js [matches] [turns]  (данные кэшируются в tools/calib-data.json; CALIB_FRESH=1 — пересобрать)
const path = require('path'), fs = require('fs');
const dir = path.join(__dirname, '..', 'js');
['core', 'model', 'evalfn', 'rules', 'ai', 'engine'].forEach((f) => require(path.join(dir, f + '.js')));
const FC = globalThis.FC;
const N = +(process.argv[2] || 2), TURNS = +(process.argv[3] || 30);
const cache = path.join(__dirname, 'calib-data.json');

function aiMove(match) {
  const u = match.userIdx, saved = match.ctrl;
  match.ctrl = saved.map(() => 0);
  const W = FC.Model.makeWorld(match), plan = FC.AI.planTurn(match, W, null);
  match.ctrl = saved;
  const a = plan.acts[u];
  if (match.ball.owner === u) { const b = a.ball; return b.kind === 'dribble' || b.kind === 'hold' ? { tx: b.tx, ty: b.ty, ball: b } : { tx: a.tx, ty: a.ty, ball: b }; }
  return { tx: a.tx, ty: a.ty };
}
function randMove(match, W, plan, rng) {
  const u = match.userIdx, p = match.players[u];
  if (match.ball.owner !== u) {
    const R = FC.AI.radius(W, u, false, false), a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * R;
    return { tx: p.x + Math.cos(a) * r, ty: p.y + Math.sin(a) * r };
  }
  const restart = match.restart ? match.restart.type : null;
  const acts = FC.AI.genBallActions(W, plan.px, plan.py, u, restart, match.lvl.arsenal, {});
  const a = acts[Math.floor(rng() * acts.length)];
  return a.kind === 'dribble' || a.kind === 'hold' ? { tx: a.tx, ty: a.ty, ball: a } : { tx: p.x, ty: p.y, ball: a };
}
let data;
if (fs.existsSync(cache) && !process.env.CALIB_FRESH) data = JSON.parse(fs.readFileSync(cache, 'utf8'));
else {
  data = { ai: [], rnd: [] };
  for (const mode of ['5v5', '11v11']) {
    for (let g = 0; g < N; g++) {
      for (const pol of ['ai', 'rnd']) {
        const match = FC.Engine.createMatch({ mode, rules: 'fifa', level: 'queen', formation: Object.keys(FC.FORMATIONS[mode])[0], userSlot: mode === '11v11' ? 6 : 2, turns: TURNS, seed: 500 + g });
        const rng = FC.rng(31 + g);
        while (!match.over) {
          const prep = FC.Engine.prepare(match);
          const ua = pol === 'ai' ? aiMove(match) : randMove(match, prep.W, prep.plan, rng);
          const r = FC.Engine.playTurn(match, ua, prep);
          data[pol].push({ d: r.eval.delta, e: r.eval.dEff, s: r.eval.spread, sit: r.eval.sit });
        }
      }
    }
  }
  fs.writeFileSync(cache, JSON.stringify(data));
}
function classify(x, C) {
  if (x.d <= C.absBest || x.e <= C.best) return 'best';
  if (x.e <= C.good && x.d < C.absMistake) return 'good';
  if (x.e <= C.inacc && x.d < C.absMistake) return 'inaccuracy';
  if (x.e <= C.mistake && x.d < C.absBlunder) return 'mistake';
  return 'blunder';
}
function accOf(x, C) {
  let a = Math.round(100 * Math.exp(-C.accK * Math.max(0, x.e - C.accOff)));
  if (x.d <= C.absBest) a = 100;
  if (x.d >= C.absMistake) a = Math.min(a, C.capMistake);
  if (x.d >= C.absBlunder) a = Math.min(a, C.capBlunder);
  return a;
}
function report(C, label) {
  const out = [];
  for (const pol of ['ai', 'rnd']) {
    const cnt = { best: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 0 }; let acc = 0;
    for (const x of data[pol]) { cnt[classify(x, C)]++; acc += accOf(x, C); }
    const n = data[pol].length, pc = (k) => Math.round(100 * cnt[k] / n);
    out.push(`${pol}: acc ${(acc / n).toFixed(1)} | best ${pc('best')}% good ${pc('good')}% inacc ${pc('inaccuracy')}% mist ${pc('mistake')}% blund ${pc('blunder')}%`);
  }
  console.log((label || '') + '\n  ' + out.join('\n  '));
}
module.exports = { data, report };
if (require.main === module) {
  report(Object.assign({ accK: 0.6, accOff: 0.1 }, FC.AI.CAL), 'current AI.CAL (n=' + data.ai.length + '/' + data.rnd.length + ')');
  if (process.env.CAL) report(Object.assign({}, FC.AI.CAL, JSON.parse(process.env.CAL)), 'override');
}

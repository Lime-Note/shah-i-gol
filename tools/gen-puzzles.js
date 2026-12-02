// Генератор задач «найди лучший ход» из матчей ИИ против ИИ.
// Берём позиции, где один ход заметно сильнее остальных, а «просто стоять/придержать» явно плохо.
// node tools/gen-puzzles.js  → js/puzzles-data.js
const path = require('path'), fs = require('fs');
const dir = path.join(__dirname, '..', 'js');
['core', 'model', 'evalfn', 'rules', 'ai', 'engine'].forEach((f) => require(path.join(dir, f + '.js')));
const FC = globalThis.FC;

const PLAN = [
  { mode: '5v5', rules: 'fifa', level: 'queen', matches: 10, want: 32 },
  { mode: '5v5', rules: 'street', level: 'rook', matches: 6, want: 18 },
  { mode: '4v4', rules: 'street', level: 'queen', matches: 6, want: 14 },
  { mode: '11v11', rules: 'fifa', level: 'queen', matches: 5, want: 20 }
];
const TURNS = 40;
const THEME = {
  carrier: 'Мяч у вас — найдите лучшее продолжение',
  support: 'Атака партнёра — откройтесь так, чтобы помочь',
  defend: 'Атакует соперник — остановите его'
};
const r2 = (x) => Math.round(x * 100) / 100;

function aiMove(match) {
  const u = match.userIdx, saved = match.ctrl;
  match.ctrl = saved.map(() => 0);
  const W = FC.Model.makeWorld(match), plan = FC.AI.planTurn(match, W, null);
  match.ctrl = saved;
  const a = plan.acts[u];
  if (match.ball.owner === u) { const b = a.ball; return b.kind === 'dribble' || b.kind === 'hold' ? { tx: b.tx, ty: b.ty, ball: b } : { tx: a.tx, ty: a.ty, ball: b }; }
  return { tx: a.tx, ty: a.ty };
}

const out = [];
let id = 1;
const t0 = Date.now();
for (const P of PLAN) {
  const forms = Object.keys(FC.FORMATIONS[P.mode]);
  let got = 0;
  for (let g = 0; g < P.matches && got < P.want; g++) {
    const formation = forms[g % forms.length];
    const slots = FC.FORMATIONS[P.mode][formation];
    // разные позиции игрока: полевые, без вратаря
    const field = slots.map((s, i) => i).filter((i) => slots[i].r !== 'GK');
    const userSlot = field[g % field.length];
    const seed = 9000 + g * 17 + P.mode.length;
    const cfg = { mode: P.mode, rules: P.rules, level: P.level, formation, userSlot, turns: TURNS, seed };
    const match = FC.Engine.createMatch(cfg);
    const oppFormation = Object.keys(FC.FORMATIONS[P.mode]).find((k) => FC.FORMATIONS[P.mode][k].length && match.players.filter((p) => p.team === 1).every((p, i) => FC.FORMATIONS[P.mode][k][i] && FC.FORMATIONS[P.mode][k][i].r === p.role));
    let lastPick = -10;
    while (!match.over && got < P.want) {
      const rngSeed = seed * 100 + match.turn;
      const snap = {
        players: match.players.map((p) => [r2(p.x), r2(p.y), p.down ? 1 : 0]),
        ball: { owner: match.ball.owner, x: r2(match.ball.x), y: r2(match.ball.y) },
        restart: match.restart ? Object.assign({}, match.restart) : null,
        pendingReturn: match.pendingReturn ? Object.assign({}, match.pendingReturn) : null,
        score: match.score.slice(), turn: match.turn
      };
      // позиции округлены — восстанавливаем их и считаем план так же, как будет в игре
      snap.players.forEach((q, i) => { match.players[i].x = q[0]; match.players[i].y = q[1]; });
      if (match.ball.owner < 0) { match.ball.x = snap.ball.x; match.ball.y = snap.ball.y; } else { match.ball.x = match.players[match.ball.owner].x; match.ball.y = match.players[match.ball.owner].y; }
      match.rng = FC.rng(rngSeed);
      const prep = FC.Engine.prepare(match);
      const u = match.userIdx, p = match.players[u];
      const sit = FC.AI.situation(match);
      if (THEME[sit] && match.turn - lastPick >= 3) {
        const dummy = sit === 'carrier' ? { tx: p.x, ty: p.y, ball: { kind: 'hold', dtype: 'carry', tx: p.x, ty: p.y } } : { tx: p.x, ty: p.y };
        const ev = FC.AI.evaluateUser(match, prep.W, prep.plan, dummy);
        const restartPassOnly = match.restart && ['throw', 'goalkick', 'gk', 'corner', 'kick'].includes(match.restart.type) && sit === 'carrier';
        const ok = ev.spread >= 0.012 && ev.fracBest <= 0.12 && ev.dEff >= 1.0 && !restartPassOnly;
        if (ok) {
          const rating = Math.max(800, Math.min(2200, Math.round(2100 - ev.fracBest * 8000 + (P.mode === '11v11' ? 100 : 0))));
          out.push({ id: id++, mode: P.mode, rules: P.rules, level: P.level, formation, oppFormation, userSlot, seed, rngSeed, theme: THEME[sit], sit, rating, ...snap });
          got++; lastPick = match.turn;
        }
      }
      FC.Engine.playTurn(match, aiMove(match), prep);
    }
  }
  console.log(P.mode, P.rules, 'puzzles:', got, ((Date.now() - t0) / 1000).toFixed(0) + 's');
}
const js = '/* Шах и Гол — задачи «найди лучший ход» (сгенерировано tools/gen-puzzles.js). */\n' +
  '(function (G) { G.FC.PUZZLES = ' + JSON.stringify(out) + '; })(typeof window !== \'undefined\' ? window : globalThis);\n';
fs.writeFileSync(path.join(dir, 'puzzles-data.js'), js);
console.log('total', out.length, 'size', (js.length / 1024).toFixed(0) + ' KB', 'ratings', out.map((x) => x.rating).sort((a, b) => a - b).filter((_, i, a) => i % Math.ceil(a.length / 8) === 0).join(' '));

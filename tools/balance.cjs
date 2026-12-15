// Баланс приёмов: ИИ играет сам с собой, а скрипт считает, как часто срабатывает каждое действие с мячом и в отборе.
// Запуск: node tools/balance.cjs [формат=5v5] [уровень=rook] [матчей=4] [ходов=30] [правила=fifa] [ширина поля, м]
// Пример: node tools/balance.cjs 11v11 queen 2 40
// Что смотреть: приём, который почти всегда удаётся (>90%) или почти никогда (<25%), при n от 20 — повод проверить его цифры.
'use strict';
const path = require('path');
const dir = path.join(__dirname, '..', 'js');
['core', 'tactics', 'model', 'evalfn', 'rules', 'ai', 'engine'].forEach((f) => require(path.join(dir, f + '.js')));
const FC = globalThis.FC, E = FC.Engine;

const [mode = '5v5', level = 'rook', N = '4', T = '30', rules = 'fifa', width = ''] = process.argv.slice(2);
if (!FC.MODES[mode] || !FC.LEVELS[level]) { console.error('Формат: 4v4, 5v5 или 11v11; уровень: ' + Object.keys(FC.LEVELS).join(', ')); process.exit(1); }
if (+width > 0) FC.MODES[mode] = FC.modeWithW(mode, +width); // сравнить с другой шириной поля

const stat = {};
const add = (key, ok, extra) => {
  const s = stat[key] || (stat[key] = { n: 0, ok: 0, goal: 0, lost: 0, dist: 0 });
  s.n++; if (ok) s.ok++; if (extra && extra.goal) s.goal++; if (extra && extra.lost) s.lost++; if (extra && extra.dist) s.dist += extra.dist;
};
const teamOf = (m, i) => (i >= 0 ? m.players[i].team : -1);

let turnsPlayed = 0, goals = 0;
const t0 = Date.now();
for (let g = 0; g < +N; g++) {
  const forms = Object.keys(FC.FORMATIONS[mode]);
  const m = E.createMatch({ mode, rules, level, control: 'single', userSlot: 1, idle: 'auto', turns: +T, seed: 9100 + g * 31, formation: forms[g % forms.length], oppFormation: forms[(g + 1) % forms.length] });
  while (!m.over && m.turn < m.maxTurns) {
    // как Engine.playAutoTurn, но план ИИ сохраняем, чтобы знать, что пытался сделать владелец мяча
    const u = m.userIdx, saved = m.ctrl; m.ctrl = saved.map(() => 0);
    let prep; try { prep = E.prepare(m); } finally { m.ctrl = saved; }
    const acts = prep.plan.acts, c = m.ball.owner, tc = teamOf(m, c), restart = m.restart ? m.restart.type : null;
    const a = acts[u], ub = a.ball, ua = ub ? (ub.kind === 'dribble' || ub.kind === 'hold' ? { tx: ub.tx, ty: ub.ty, ball: ub } : { tx: a.tx, ty: a.ty, ball: ub }) : { tx: a.tx, ty: a.ty };
    const defs = acts.map((x, i) => (x && (x.poke || x.slide) && tc >= 0 && teamOf(m, i) !== tc ? { i, kind: x.slide ? 'подкат' : 'отбор' } : null)).filter(Boolean);
    const out = E.playTurn(m, ua, prep);
    turnsPlayed++;
    const ev = out.res.events || [], has = (t) => ev.some((e) => e.type === t), goalFor = out.res.goalFor;
    if (goalFor >= 0) goals++;
    const now = teamOf(m, m.ball.owner), kept = now === tc || goalFor === tc;
    if (c >= 0) {
      const b = acts[c] && acts[c].ball;
      if (b) {
        const p = m.players[c], from = { x: out.res.anim ? out.res.anim.from.x[c] : p.x, y: out.res.anim ? out.res.anim.from.y[c] : p.y };
        if (b.kind === 'pass') {
          const to = b.qx != null ? { x: b.qx, y: b.qy } : acts[b.to] ? { x: acts[b.to].tx, y: acts[b.to].ty } : null;
          const key = 'пас · ' + ((FC.PASS_TYPES[b.type] && FC.PASS_TYPES[b.type].name) || b.type) + (b.mx != null ? ' (после ведения)' : '') + (restart ? ' · стандарт' : '');
          add(key, kept, { lost: has('int') || now === 1 - tc, dist: to ? Math.hypot(to.x - from.x, to.y - from.y) : 0 });
        } else if (b.kind === 'shot') {
          const key = 'удар · ' + ((FC.SHOT_TYPES[b.type] && FC.SHOT_TYPES[b.type].name) || b.type) + (restart ? ' · стандарт' : '');
          add(key, goalFor === tc, { goal: goalFor === tc, lost: !kept });
        } else if (b.kind === 'dribble') {
          const d = FC.DRIBBLE_TYPES && FC.DRIBBLE_TYPES[b.dtype];
          add('дриблинг · ' + ((d && d.name) || b.dtype), kept, { lost: !kept, dist: Math.hypot(b.tx - from.x, b.ty - from.y) });
        } else if (b.kind === 'hold') add('придержать мяч', kept, { lost: !kept });
      }
      for (const d of defs) add('защита · ' + d.kind, now === teamOf(m, d.i) || has('loose'), {});
    }
  }
}

const rows = Object.entries(stat).sort((a, b) => b[1].n - a[1].n);
const pct = (x, n) => (n ? Math.round((100 * x) / n) + '%' : '—');
const pad = (s, w) => String(s).padEnd(w), lpad = (s, w) => String(s).padStart(w);
console.log(`Баланс: ${mode} (${FC.MODES[mode].L}×${FC.MODES[mode].W} м), уровень «${FC.LEVELS[level].name}», ${N} матч(а), ${turnsPlayed} ходов, голов ${goals}, ${((Date.now() - t0) / 1000).toFixed(1)} с\n`);
console.log(pad('Действие', 40) + lpad('n', 6) + lpad('успех', 8) + lpad('потеря', 8) + lpad('голы', 6) + lpad('ср. м', 7));
for (const [k, s] of rows) {
  const flag = s.n >= 20 && (s.ok / s.n > 0.9 ? '  ← почти всегда' : s.ok / s.n < 0.25 && !/^удар/.test(k) ? '  ← редко срабатывает' : '');
  console.log(pad(k, 40) + lpad(s.n, 6) + lpad(pct(s.ok, s.n), 8) + lpad(pct(s.lost, s.n), 8) + lpad(/^удар/.test(k) ? s.goal : '', 6) + lpad(s.dist ? (s.dist / s.n).toFixed(1) : '', 7) + (flag || ''));
}
console.log('\nУспех: пас — мяч остался у команды; удар — гол; дриблинг и «придержать» — мяч не потерян; защита — мяч отобран или выбит.');

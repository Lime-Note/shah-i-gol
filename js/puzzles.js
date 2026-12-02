/* Шах и Гол — задачи «найди лучший ход»: загрузка позиции и подбор задачи под рейтинг. */
(function (G) {
  'use strict';
  const FC = G.FC;
  const Z = FC.Puzzles = {};
  Z.SOLVED = ['brilliant', 'great', 'best'];

  // Восстанавливает позицию задачи. План ИИ детерминирован: тот же генератор случайных чисел, что при отборе задачи.
  Z.load = function (p) {
    const m = FC.Engine.createMatch({ mode: p.mode, rules: p.rules, level: p.level, formation: p.formation, oppFormation: p.oppFormation, userSlot: p.userSlot, turns: 40, seed: p.seed, control: 'single' });
    p.players.forEach((q, i) => { m.players[i].x = q[0]; m.players[i].y = q[1]; m.players[i].down = q[2] || 0; });
    m.ball = Object.assign({}, p.ball);
    if (m.ball.owner >= 0) { m.ball.x = m.players[m.ball.owner].x; m.ball.y = m.players[m.ball.owner].y; }
    m.restart = p.restart ? Object.assign({}, p.restart) : null;
    m.pendingReturn = p.pendingReturn ? Object.assign({}, p.pendingReturn) : null;
    m.score = p.score.slice(); m.turn = p.turn; m.maxTurns = p.turn + 1;
    m.rng = FC.rng(p.rngSeed);
    m.puzzle = p;
    return m;
  };
  // Следующая задача: близкая к вашему рейтингу задач, не из недавних.
  Z.pick = function (me, recent) {
    const all = FC.PUZZLES || [];
    if (!all.length) return null;
    const pool = all.filter((p) => !(recent || []).includes(p.id));
    const list = (pool.length ? pool : all).slice().sort((a, b) => Math.abs(a.rating - me) - Math.abs(b.rating - me));
    return list[Math.floor(Math.random() * Math.min(6, list.length))];
  };
})(typeof window !== 'undefined' ? window : globalThis);

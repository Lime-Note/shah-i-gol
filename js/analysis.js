/* Шах и Гол — разбор сыгранной партии: качество по ситуациям и отрезкам, игроки, переломы, голы, советы.
   Здесь только подсчёты по журналу ходов, без интерфейса. Сторона: 'me' — вы, 'foe' — соперник. */
(function (G) {
  'use strict';
  const FC = G.FC;
  const A = FC.Analysis = {};
  A.SITS = { carrier: 'С мячом', support: 'Помощь в атаке', defend: 'Оборона', loose: 'Ничейный мяч' };
  const ERR = ['mistake', 'blunder'], TOP = ['best', 'great', 'brilliant'];
  A.isErr = (cls) => ERR.includes(cls);

  // Оценённые приказы хода в одном виде для режимов «Один игрок» и «Тренер».
  A.items = function (lt, side, players, userIdx) {
    const ev = side === 'foe' ? lt.foe && lt.foe.eval : lt.eval;
    if (!ev || ev.auto) return [];
    if (ev.team) return ev.items;
    const p = players[userIdx];
    return p ? [{ i: userIdx, num: p.num, role: p.role, carrier: ev.sit === 'carrier', ev: Object.assign({}, ev, { desc: lt.desc }) }] : [];
  };
  const acc = (list) => (list.length ? Math.round(list.reduce((s, x) => s + x.ev.acc, 0) / list.length * 10) / 10 : null);
  const block = (list) => ({ n: list.length, acc: acc(list), err: list.filter((x) => ERR.includes(x.ev.cls)).length, top: list.filter((x) => TOP.includes(x.ev.cls)).length });

  A.side = function (g, side) {
    const all = [], byTurn = g.turnLog.map((lt, k) => { const l = A.items(lt, side, g.players, g.userIdx).map((it) => Object.assign({ k }, it)); all.push(...l); return l; });
    const N = g.turnLog.length, counts = {};
    FC.CLASS_ORDER.forEach((k) => (counts[k] = 0)); all.forEach((x) => counts[x.ev.cls]++);
    // как в итогах матча: сначала точность хода, затем среднее по ходам
    const turns = g.turnLog.map((lt) => (side === 'foe' ? lt.foe && lt.foe.eval : lt.eval)).filter((e) => e && !e.auto && e.acc != null);
    const sits = Object.keys(A.SITS).map((s) => Object.assign({ sit: s, name: A.SITS[s] }, block(all.filter((x) => x.ev.sit === s)))).filter((x) => x.n);
    const parts = ['Начало', 'Середина', 'Концовка'].map((name, q) => Object.assign({ name }, block(all.filter((x) => Math.min(2, Math.floor(x.k * 3 / Math.max(1, N))) === q)))).filter((x) => x.n);
    const map = new Map();
    all.forEach((x) => { if (!map.has(x.i)) map.set(x.i, []); map.get(x.i).push(x); });
    const players = [...map.entries()].map(([i, l]) => {
      const worst = l.slice().sort((a, b) => b.ev.delta - a.ev.delta)[0];
      return Object.assign({ i, num: l[0].num, role: l[0].role, worst: worst && worst.ev.delta > 0.002 && !TOP.includes(worst.ev.cls) ? { k: worst.k, cls: worst.ev.cls, desc: worst.ev.desc } : null }, block(l));
    }).sort((a, b) => b.acc - a.acc || b.n - a.n);
    const errors = all.filter((x) => ERR.includes(x.ev.cls)).sort((a, b) => b.ev.delta - a.ev.delta);
    const costly = errors.filter((x, n) => errors.findIndex((y) => y.k === x.k) === n); // по одной, самой дорогой, на ход
    return { acc: turns.length ? Math.round(turns.reduce((s, e) => s + e.acc, 0) / turns.length * 10) / 10 : null, n: all.length, counts, sits, parts, players, errors, costly, byTurn };
  };

  // Ходы, после которых сильнее всего изменилось преимущество, и кто в них ошибся.
  A.swings = function (g, me, foe, max) {
    const H = g.advHist || [], out = [];
    for (let k = 0; k < g.turnLog.length && k + 1 < H.length; k++) {
      const d = H[k + 1].E - H[k].E, goal = g.turnLog[k].goalFor;
      if (Math.abs(d) < 0.2 && !(goal >= 0)) continue;
      const blame = ((d < 0 ? me : foe) ? (d < 0 ? me : foe).byTurn[k] : []).filter((x) => !TOP.includes(x.ev.cls)).sort((a, b) => b.ev.delta - a.ev.delta)[0] || null;
      out.push({ k, d, from: H[k].E, to: H[k + 1].E, goal, minute: g.turnLog[k].before.minute, blame, who: d < 0 ? 'me' : 'foe' });
    }
    return out.sort((a, b) => Math.abs(b.d) - Math.abs(a.d)).slice(0, max || 6).sort((a, b) => a.k - b.k);
  };
  // К голу ведут и прошлые ходы: самая дорогая ошибка пропустившей стороны за три хода до него.
  A.goals = function (g, me, foe) {
    const out = [];
    g.turnLog.forEach((lt, k) => {
      if (!(lt.goalFor >= 0)) return;
      const ours = lt.goalFor === g.userTeam, s = ours ? foe : me;
      const pre = s ? [].concat(...s.byTurn.slice(Math.max(0, k - 2), k + 1)).filter((x) => !TOP.includes(x.ev.cls)).sort((a, b) => b.ev.delta - a.ev.delta)[0] : null;
      const e = (lt.events || []).find((x) => x.type === 'goal');
      out.push({ k, minute: lt.before.minute, ours, text: e ? e.text : 'Гол', root: pre && pre.ev.delta > 0.002 ? pre : null });
    });
    return out;
  };
  // Советы — только из того, что видно в этой партии.
  A.tips = function (s) {
    const out = [];
    if (!s.n) return ['Оценённых приказов не было: игроки действовали сами. Отдавайте приказы, и здесь появится разбор.'];
    const sit = s.sits.filter((x) => x.n >= 3).sort((a, b) => a.acc - b.acc)[0];
    const text = {
      carrier: 'Больше всего терялось с мячом. Перед ходом сравните пас с самым свободным партнёром, а не с самым ближним к воротам.',
      support: 'Слабое место: движение без мяча. Открывайтесь туда, где пас не режут, и не забегайте в офсайд.',
      defend: 'Слабое место: оборона. Сначала закройте самый опасный пас и пространство у ворот, потом прессингуйте.',
      loose: 'Часто проигрывался ничейный мяч. Сразу отправляйте к нему ближайшего игрока.'
    };
    if (sit && sit.acc < 85 && s.acc - sit.acc >= 3) out.push(`${text[sit.sit]} Точность здесь ${fmt(sit.acc)}%, а в целом ${fmt(s.acc)}%.`);
    const p = s.parts.length === 3 ? s.parts : null;
    if (p && p[2].n >= 3 && p[0].acc - p[2].acc >= 10) out.push(`К концу точность упала с ${fmt(p[0].acc)}% до ${fmt(p[2].acc)}%. Оставляйте время на последние ходы.`);
    else if (p && p[0].n >= 3 && p[2].acc - p[0].acc >= 10) out.push(`Начало далось тяжелее: ${fmt(p[0].acc)}% против ${fmt(p[2].acc)}% в концовке.`);
    const pl = s.players.filter((x) => x.err >= 2).sort((a, b) => b.err - a.err)[0];
    if (pl) out.push(`Чаще других ошибались приказы №${pl.num}: ${pl.err} из ${pl.n}.`);
    if (!out.length) out.push(s.acc >= 85 ? 'Сильная партия, явных провалов нет.' : 'Ровная партия без одного слабого места. Посмотрите самые дорогие ошибки ниже.');
    return out;
  };
  const fmt = A.fmt = (v) => (v == null ? '—' : String(Math.round(v * 10) / 10).replace('.', ','));

  A.report = function (g) {
    const me = A.side(g, 'me'), has = g.turnLog.some((lt) => lt.foe) && g.turnLog.every((lt) => !lt.foe || lt.foe.eval), foe = has ? A.side(g, 'foe') : null;
    return { me, foe, swings: A.swings(g, me, foe), goals: A.goals(g, me, foe), tips: A.tips(me) };
  };
})(typeof window !== 'undefined' ? window : globalThis);

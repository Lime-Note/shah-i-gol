/* MatchLab — карьера: четыре лиги (от «Дворовой» до «Лиги Оракула»), сезоны по кругу из 6 клубов,
   повышение/понижение, достижения. В карьере приёмы открываются за достижения. */
(function (G) {
  'use strict';
  const FC = G.FC;
  const C = FC.Career = {};

  C.DIVS = [
    { level: 'pawn', name: 'Дворовая лига', icon: '♟' },
    { level: 'rook', name: 'Полупрофи', icon: '♜' },
    { level: 'queen', name: 'Элита', icon: '♛' },
    { level: 'oracle', name: 'Лига Оракула', icon: '♚' }
  ];
  const NAMES = ['Гроза', 'Метеор', 'Буревестник', 'Торпедо', 'Звезда', 'Вымпел', 'Факел', 'Ракета', 'Комета', 'Сокол',
    'Титан', 'Авангард', 'Импульс', 'Вега', 'Орбита', 'Ураган', 'Прогресс', 'Энергия', 'Шторм', 'Маяк', 'Рубин', 'Кристалл', 'Атлант', 'Полёт'];
  const PREF = ['ФК', 'СК', 'ФК', 'Клуб'];

  // стартовый арсенал карьеры и что открывают достижения
  C.BASE = { pass: ['ground', 'through', 'lofted'], shot: ['power', 'placed'], dribble: ['carry'], slide: false, recv: ['touch', 'onetouch', 'onetouchHigh'] };
  C.ACH = [
    { id: 'firstWin', name: 'Первая победа', desc: 'Выиграйте любой матч', unlock: { pass: ['driven'], shot: ['sidefoot'] } },
    { id: 'accurate', name: 'Холодная голова', desc: 'Сыграйте матч с точностью 80% и выше', unlock: { dribble: ['feint'], recv: ['dummy'] } },
    { id: 'brilliant', name: 'Гений', desc: 'Сделайте гениальный ход (!!)', unlock: { shot: ['trivela'], recv: ['flick'] } },
    { id: 'cleanSheet', name: 'На замке', desc: 'Не пропустите ни одного гола за матч', unlock: { slide: true } },
    { id: 'threeGoals', name: 'Голеада', desc: 'Забейте 3 гола и больше в одном матче', unlock: { pass: ['long'], shot: ['toe'] } },
    { id: 'noBlunder', name: 'Без зевков', desc: 'Сыграйте матч без единого грубого зевка', unlock: { pass: ['feint'] } },
    { id: 'promo1', name: 'Выход в «Полупрофи»', desc: 'Поднимитесь во вторую лигу карьеры', unlock: { pass: ['onetwo'], dribble: ['knock'], recv: ['volley'] } },
    { id: 'promo2', name: 'Выход в «Элиту»', desc: 'Поднимитесь в третью лигу карьеры', unlock: { pass: ['chip'], shot: ['chip'], dribble: ['roulette', 'longFeint'] } },
    { id: 'promo3', name: 'В Лиге Оракула', desc: 'Поднимитесь в высшую лигу карьеры', unlock: { pass: ['backheel'], shot: ['feintShot'], dribble: ['elastico', 'rainbow'] } },
    { id: 'champion', name: 'Чемпион Оракула', desc: 'Выиграйте высшую лигу', unlock: {} },
    { id: 'puzzle10', name: 'Решатель', desc: 'Решите 10 задач', unlock: {} },
    { id: 'streak5', name: 'Серия 5', desc: 'Решите 5 задач подряд', unlock: {} }
  ];
  const UNLOCK_NAMES = (u) => {
    const out = [];
    (u.pass || []).forEach((k) => out.push('пас «' + FC.PASS_TYPES[k].name + '»'));
    (u.shot || []).forEach((k) => out.push('удар «' + FC.SHOT_TYPES[k].name + '»'));
    (u.dribble || []).forEach((k) => out.push('«' + FC.DRIBBLE_TYPES[k].name + '»'));
    (u.recv || []).forEach((k) => out.push('приём «' + FC.RECV_TYPES[k].name + '»'));
    if (u.slide) out.push('подкат');
    return out;
  };
  C.unlockText = (a) => UNLOCK_NAMES(a.unlock).join(', ');

  C.arsenal = function (ach) {
    const a = { pass: C.BASE.pass.slice(), shot: C.BASE.shot.slice(), dribble: C.BASE.dribble.slice(), slide: C.BASE.slide, recv: C.BASE.recv.slice() };
    for (const x of C.ACH) {
      if (!ach || !ach[x.id]) continue;
      for (const k of ['pass', 'shot', 'dribble', 'recv']) for (const v of (x.unlock[k] || [])) if (!a[k].includes(v)) a[k].push(v);
      if (x.unlock.slide) a.slide = true;
    }
    // порядок как в полном арсенале
    const order = FC.LEVELS.oracle.arsenal;
    for (const k of ['pass', 'shot', 'dribble', 'recv']) a[k].sort((p, q) => order[k].indexOf(p) - order[k].indexOf(q));
    return a;
  };

  function shuffle(arr, rnd) { for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; } return arr; }
  // круговой турнир 6 команд: 5 туров по 3 матча (индекс 0 — вы)
  function fixtures(n) {
    const ids = [...Array(n).keys()], rounds = [];
    for (let r = 0; r < n - 1; r++) {
      const pairs = [];
      for (let k = 0; k < n / 2; k++) pairs.push([ids[k], ids[n - 1 - k]]);
      rounds.push(pairs);
      ids.splice(1, 0, ids.pop());
    }
    return rounds;
  }
  C.newSeason = function (car, keepNames) {
    const rnd = Math.random;
    const used = new Set();
    const pick = () => { let nm; do { nm = PREF[Math.floor(rnd() * PREF.length)] + ' ' + NAMES[Math.floor(rnd() * NAMES.length)]; } while (used.has(nm)); used.add(nm); return nm; };
    const names = (keepNames || []).slice(0, 5);
    names.forEach((n) => used.add(n));
    while (names.length < 5) names.push(pick());
    car.clubs = [{ name: car.team || 'Ваша команда', me: true }].concat(names.map((name) => ({ name, str: 0.8 + rnd() * 0.4 })));
    car.clubs.forEach((c) => Object.assign(c, { p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0 }));
    car.rounds = shuffle(fixtures(6), rnd);
    car.round = 0;
    return car;
  };
  C.create = function (opt) {
    const car = { mode: opt.mode || '5v5', rules: opt.rules || 'fifa', control: opt.control || 'single', team: opt.team || 'Ваша команда', div: 0, season: 1, history: [] };
    return C.newSeason(car);
  };
  C.div = (car) => C.DIVS[car.div];
  C.opponent = function (car) {
    if (car.round >= car.rounds.length) return null;
    const pair = car.rounds[car.round].find((p) => p.includes(0));
    return car.clubs[pair[0] === 0 ? pair[1] : pair[0]];
  };
  function record(a, b, ga, gb) {
    a.gf += ga; a.ga += gb; b.gf += gb; b.ga += ga;
    if (ga > gb) { a.w++; b.l++; a.p += 3; } else if (ga < gb) { b.w++; a.l++; b.p += 3; } else { a.d++; b.d++; a.p++; b.p++; }
  }
  function poisson(lam, rnd) { let L = Math.exp(-lam), k = 0, p = 1; do { k++; p *= rnd(); } while (p > L); return k - 1; }
  C.standings = (car) => car.clubs.slice().sort((a, b) => b.p - a.p || (b.gf - b.ga) - (a.gf - a.ga) || b.gf - a.gf);

  // Результат вашего матча тура + симуляция остальных матчей. Возвращает итог сезона, если он закончился.
  C.playRound = function (car, my, their) {
    const rnd = Math.random;
    const pairs = car.rounds[car.round];
    for (const [i, j] of pairs) {
      const A = car.clubs[i], B = car.clubs[j];
      if (i === 0 || j === 0) { const meFirst = i === 0; record(A, B, meFirst ? my : their, meFirst ? their : my); continue; }
      record(A, B, poisson(1.3 * A.str / B.str, rnd), poisson(1.3 * B.str / A.str, rnd));
    }
    car.round++;
    if (car.round < car.rounds.length) return null;
    // конец сезона
    const table = C.standings(car), pos = table.findIndex((c) => c.me) + 1;
    const res = { pos, div: car.div, season: car.season, promoted: false, relegated: false, champion: false };
    if (pos <= 2 && car.div < C.DIVS.length - 1) { res.promoted = true; car.div++; }
    else if (pos === 1 && car.div === C.DIVS.length - 1) res.champion = true;
    else if (pos === 6 && car.div > 0) { res.relegated = true; car.div--; }
    car.history.push(res);
    car.season++;
    // часть соперников остаётся (если лига та же)
    const keep = !res.promoted && !res.relegated ? table.filter((c) => !c.me).slice(1, 4).map((c) => c.name) : [];
    C.newSeason(car, keep);
    return res;
  };

  // Достижения после матча (любой режим, кроме задач). Возвращает новые.
  C.checkMatch = function (p, sum, ctx) {
    p.ach = p.ach || {};
    const got = [];
    const give = (id) => { if (!p.ach[id]) { p.ach[id] = Date.now(); got.push(C.ACH.find((a) => a.id === id)); } };
    const graded = Object.values(sum.counts).reduce((s, v) => s + v, 0);
    if (sum.result === 1) give('firstWin');
    if (graded >= 10 && sum.acc >= 80) give('accurate');
    if (sum.counts.brilliant > 0) give('brilliant');
    if (sum.score[1] === 0 && ctx.turns >= 20) give('cleanSheet');
    if (sum.score[0] >= 3) give('threeGoals');
    if (graded >= 15 && sum.counts.blunder === 0) give('noBlunder');
    if (ctx.season) {
      if (ctx.season.promoted && ctx.season.div === 0) give('promo1');
      if (ctx.season.promoted && ctx.season.div === 1) give('promo2');
      if (ctx.season.promoted && ctx.season.div === 2) give('promo3');
      if (ctx.season.champion) give('champion');
    }
    return got;
  };
  C.checkPuzzles = function (p) {
    p.ach = p.ach || {};
    const got = [];
    const give = (id) => { if (!p.ach[id]) { p.ach[id] = Date.now(); got.push(C.ACH.find((a) => a.id === id)); } };
    if ((p.puzSolved || 0) >= 10) give('puzzle10');
    if ((p.puzBest || 0) >= 5) give('streak5');
    return got;
  };
})(typeof window !== 'undefined' ? window : globalThis);

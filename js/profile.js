/* Шах и Гол — профили, рейтинг Эло, таблица лидеров (локальная и, по желанию, онлайн). */
(function (G) {
  'use strict';
  const FC = G.FC, M = FC.M;
  const KEY = 'shahigol.v1';
  const P = FC.Profile = {};

  const defaults = () => ({
    current: null, profiles: {},
    settings: { labels: true, offside: true, trails: true, lanes: true, speed: 'normal', serverUrl: '', autoBest: false, sound: true, volume: 0.7, crowd: true, quiet: true, fx: true, theme: 'light', online: true }
  });
  P.load = function () {
    let d = null;
    try { d = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { d = null; }
    if (!d || typeof d !== 'object') d = defaults();
    const def = defaults();
    d.settings = Object.assign(def.settings, d.settings || {});
    d.profiles = d.profiles || {};
    P.data = d;
    let fresh = false;
    for (const p of Object.values(d.profiles)) { if (!p.uid) fresh = true; P.upgrade(p); }
    if (!d.current || !d.profiles[d.current]) {
      const ids = Object.keys(d.profiles);
      if (ids.length) d.current = ids[0]; else P.create('Игрок');
    }
    if (fresh) P.save(); // код игрока должен пережить перезагрузку
    return d;
  };
  // Поля, появившиеся в новых версиях: код игрока, рейтинг матчей с друзьями, последние партии.
  P.upgrade = function (p) {
    if (!FC.Friends.isUid(p.uid)) p.uid = FC.Friends.newUid();
    for (const k of ['elo', 'games', 'wins', 'draws', 'losses']) if (p[k + 'D'] == null) p[k + 'D'] = k === 'elo' ? 1200 : 0;
    if (!Array.isArray(p.recent)) p.recent = [];
    if (!p.people || typeof p.people !== 'object') p.people = {};
    return p;
  };
  // Запись партии: entry.id защищает от повторного начисления, если итоги открылись ещё раз.
  P.recentMax = 50;
  P.findRecent = (id) => P.cur().recent.find((x) => x.id === id) || null;
  P.addRecent = function (entry) {
    const r = P.cur().recent;
    r.unshift(entry); r.length = Math.min(r.length, P.recentMax);
    P.save(); return entry;
  };
  // Матч с другом. pair — рейтинги обоих на начало матча: [мой, соперника], чтобы у обоих вышло одно и то же число.
  P.applyDuel = function (result, pair) {
    const p = P.cur(), before = p.eloD, delta = FC.Duel.eloDelta(pair[0], pair[1], result);
    p.eloD = Math.max(100, before + delta); p.gamesD++;
    p[result === 1 ? 'winsD' : result === 0.5 ? 'drawsD' : 'lossesD']++;
    p.history.push({ t: Date.now(), elo: p.eloD, delta, result, control: 'duel' });
    if (p.history.length > 200) p.history.shift();
    P.save();
    return { before, after: p.eloD, delta: p.eloD - before };
  };
  P.save = function () { try { localStorage.setItem(KEY, JSON.stringify(P.data)); } catch (e) { /* хранилище недоступно */ } };
  P.create = function (name) {
    const id = 'p' + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36);
    P.data.profiles[id] = { id, name: (name || 'Игрок').slice(0, 24), elo: 1200, games: 0, wins: 0, draws: 0, losses: 0, bestAcc: 0, history: [],
      eloT: 1200, gamesT: 0, winsT: 0, drawsT: 0, lossesT: 0, bestAccT: 0 };
    P.upgrade(P.data.profiles[id]);
    P.data.current = id; P.save();
    return P.data.profiles[id];
  };
  P.cur = () => P.data.profiles[P.data.current];
  P.settings = () => P.data.settings;

  // Эло: учитываем и результат, и качество решений — точность.
  // Один игрок: результат 35% / точность 65% (счёт зависит от ИИ-партнёров, решения — только ваши).
  // Тренер: 50% / 50% (вся команда ваша). У тренера отдельный рейтинг (поля с суффиксом T).
  P.applyMatch = function (summary, cfg) {
    const p = P.cur();
    const T = cfg.control === 'team' ? 'T' : '';
    for (const k of ['elo', 'games', 'wins', 'draws', 'losses', 'bestAcc']) if (p[k + T] == null) p[k + T] = k === 'elo' ? 1200 : 0;
    const lvl = FC.LEVELS[cfg.level];
    const accScore = M.clamp((summary.acc - 40) / 50, 0, 1);
    const wRes = T ? 0.5 : 0.35;
    const S = wRes * summary.result + (1 - wRes) * accScore;
    const E = 1 / (1 + Math.pow(10, (lvl.elo - p['elo' + T]) / 400));
    const K = p['games' + T] < 10 ? 40 : 24;
    const delta = Math.round(K * (S - E));
    const before = p['elo' + T];
    p['elo' + T] = Math.max(100, before + delta);
    p['games' + T]++;
    if (summary.result === 1) p['wins' + T]++; else if (summary.result === 0.5) p['draws' + T]++; else p['losses' + T]++;
    p['bestAcc' + T] = Math.max(p['bestAcc' + T] || 0, Math.round(summary.acc * 10) / 10);
    p.history.push({ t: Date.now(), elo: p['elo' + T], delta, result: summary.result, acc: Math.round(summary.acc * 10) / 10, level: cfg.level, mode: cfg.mode, control: T ? 'team' : 'single', score: summary.score });
    if (p.history.length > 200) p.history.shift();
    P.save();
    P.pushOnline(p);
    return { before, after: p['elo' + T], delta, S, E };
  };

  // Рейтинг задач: как Эло, где «соперник» — рейтинг задачи.
  P.applyPuzzle = function (pz, solved) {
    const p = P.cur();
    if (p.puzElo == null) Object.assign(p, { puzElo: 1200, puzTried: 0, puzSolved: 0, puzStreak: 0, puzBest: 0, puzRecent: [] });
    const E = 1 / (1 + Math.pow(10, (pz.rating - p.puzElo) / 400));
    const K = p.puzTried < 10 ? 40 : 20;
    const before = p.puzElo, delta = Math.round(K * ((solved ? 1 : 0) - E));
    p.puzElo = Math.max(100, before + delta);
    p.puzTried++;
    if (solved) { p.puzSolved++; p.puzStreak++; p.puzBest = Math.max(p.puzBest, p.puzStreak); } else p.puzStreak = 0;
    p.puzRecent = (p.puzRecent || []).concat(pz.id).slice(-30);
    P.save();
    return { before, after: p.puzElo, delta, streak: p.puzStreak, best: p.puzBest };
  };

  P.leaderboard = function (kind) {
    const T = kind === 'team' ? 'T' : '';
    const rows = Object.values(P.data.profiles).map((p) => ({ name: p.name, elo: p['elo' + T] || 1200, games: p['games' + T] || 0, wins: p['wins' + T] || 0, draws: p['draws' + T] || 0, losses: p['losses' + T] || 0, bestAcc: p['bestAcc' + T] || 0, me: p.id === P.data.current }));
    for (const k of Object.keys(FC.LEVELS)) {
      const l = FC.LEVELS[k];
      rows.push({ name: 'ИИ «' + l.name + '»', elo: l.elo, bot: true, icon: l.icon });
    }
    rows.sort((a, b) => b.elo - a.elo);
    return rows;
  };

  // ---- онлайн (если указан адрес сервера в настройках; сервер — server/leaderboard-server.js)
  P.serverUrl = () => (P.data.settings.serverUrl || '').trim().replace(/\/+$/, '');
  P.pushOnline = function (p) {
    const url = P.serverUrl(); if (!url) return;
    try {
      fetch(url + '/api/score', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: p.id, name: p.name, elo: p.elo, games: p.games, wins: p.wins, draws: p.draws, losses: p.losses, bestAcc: p.bestAcc, eloT: p.eloT || 1200, gamesT: p.gamesT || 0, bestAccT: p.bestAccT || 0 })
      }).catch(() => {});
    } catch (e) { /* нет сети */ }
  };
  P.fetchOnline = async function () {
    const url = P.serverUrl(); if (!url) throw new Error('Сервер не указан');
    const r = await fetch(url + '/api/top?limit=100');
    if (!r.ok) throw new Error('Сервер ответил ' + r.status);
    return r.json();
  };
})(typeof window !== 'undefined' ? window : globalThis);

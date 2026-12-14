/* MatchLab — аккаунт: регистрация, вход и Эло матчей с друзьями на сервере (server/accounts).
   Без аккаунта игра работает как раньше, и рейтинг хранится только в этом браузере. */
(function (G) {
  'use strict';
  const FC = G.FC;
  const A = FC.Account = { url: 'https://shahigol.shah-i-gol.workers.dev' }; // адрес сервера; пусто — аккаунты выключены
  const cur = () => FC.Profile.cur();
  A.on = () => !!A.url;
  // Вошедший игрок текущего профиля: { login, token, sent } или null.
  A.me = () => { const a = A.on() && cur().acc; return a && a.token ? a : null; };
  A.cleanLogin = (s) => { const v = String(s == null ? '' : s).trim().toLowerCase(); return /^[a-z0-9_]{3,20}$/.test(v) ? v : ''; };

  // Сам пароль браузер не отправляет: из него и логина медленно выводится ключ, и по сети уходит только он.
  A.key = async function (login, pass) {
    const e = new TextEncoder(), c = G.crypto.subtle;
    const k = await c.importKey('raw', e.encode(pass.normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
    const bits = await c.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: e.encode('shahigol:' + login), iterations: 600000 }, k, 256);
    return Array.from(new Uint8Array(bits), (b) => b.toString(16).padStart(2, '0')).join('');
  };
  async function ask(method, path, data, token) {
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 15000);
    let r, j;
    try {
      r = await fetch(A.url + path, { method, signal: stop.signal, headers: Object.assign({}, data && { 'Content-Type': 'application/json' }, token && { Authorization: 'Bearer ' + token }), body: data ? JSON.stringify(data) : undefined });
      j = await r.json();
    } catch (e) { throw new Error('Сервер аккаунтов не отвечает. Проверьте интернет и попробуйте ещё раз'); } finally { clearTimeout(timer); }
    if (!r.ok) { const e = new Error(String(j && j.error || 'Ошибка ' + r.status)); e.code = r.status; throw e; }
    return j;
  }
  const changed = () => { FC.Profile.save(); if (A.onchange) A.onchange(); };

  // Данные сервера главнее того, что лежит в браузере.
  function take(p, u) {
    p.elo = u.elo; p.games = u.games; p.wins = u.wins; p.draws = u.draws; p.losses = u.losses;
    FC.Profile.upgrade(p);
    if (FC.Friends.isUid(u.uid)) p.uid = u.uid;
  }
  // У каждого аккаунта свой профиль: второй вход с того же компьютера не смешает чужие матчи.
  function bind(r) {
    const P = FC.Profile, u = r.user, all = Object.values(P.data.profiles);
    let p = all.find((x) => x.acc && x.acc.login === u.login);
    if (!p) p = cur().acc ? P.create(u.login) : cur();
    P.data.current = p.id;
    p.acc = { login: u.login, token: r.token, sent: (p.acc && p.acc.sent) || [] };
    if (p.name === 'Игрок') p.name = u.login;
    take(p, u); changed(); A.sync();
  }
  async function open(path, login, pass, more) {
    const name = A.cleanLogin(login);
    if (!name) throw new Error('Логин: от 3 до 20 латинских букв, цифр или _');
    if (pass.length < 8) throw new Error('Пароль: не короче 8 символов');
    if (!G.crypto || !G.crypto.subtle) throw new Error('Браузер не даёт безопасно войти с этого адреса. Откройте игру на сайте');
    bind(await ask('POST', path, Object.assign({ login: name, key: await A.key(name, pass) }, more)));
  }
  A.register = (login, pass) => open('/api/register', login, pass, cur().acc ? {} : { uid: cur().uid });
  A.login = (login, pass) => open('/api/login', login, pass);
  A.logout = function () {
    const a = A.me(); if (!a) return;
    ask('POST', '/api/logout', {}, a.token).catch(() => {});
    a.token = ''; changed();
  };
  A.top = () => ask('GET', '/api/top');

  // ------------------------------------------------------------ результаты матчей
  // Очередь лежит в профиле: без сети результат уйдёт при следующем запуске.
  // Пока соперник не подтвердил итог, показываем расчётное Эло, затем — точное с сервера.
  const WAIT = [1500, 3000, 5000, 10000, 20000, 40000];
  let step = 0, timer = 0, running = false;
  A.report = function (id, side, result) {
    const a = A.me(); if (!a) return;
    if (a.sent.some(s => s.id === id)) return;
    a.sent.push({ id, side, result, t: Date.now() }); FC.Profile.save();
    step = 0; A.sync();
  };
  function settle(p, id, r) {
    const e = p.recent.find((x) => x.id === id); if (!e) return;
    e.ratingState = r?.state === 'done' ? 'done' : r?.state === 'wait' ? 'expired' : r?.state === 'void' ? 'void' : 'error';
    e.elo = r && r.state === 'done' ? { before: r.user.elo - r.delta, after: r.user.elo, delta: r.delta } : null;
  }
  A.sync = async function () {
    const p = cur(), a = A.me(); if (!a || running) return;
    running = true; clearTimeout(timer);
    let fail = false;
    try {
      for (const s of a.sent.slice()) {
        let r = null;
        try { r = await ask('POST', '/api/match', { id: s.id, side: s.side, result: s.result }, a.token); } catch (e) { if (e.code !== 409 && e.code !== 400) throw e; }
        if (r && r.state === 'wait' && Date.now() - s.t < 3 * 86400000) {
          const entry = p.recent.find(x => x.id === s.id);
          if (entry) entry.ratingState = 'wait';
          continue;
        }
        settle(p, s.id, r); a.sent = a.sent.filter((x) => x !== s);
      }
      if (!a.sent.length) { const r = await ask('GET', '/api/me', null, a.token); if (!a.sent.length) take(p, r.user); }
    } catch (e) {
      fail = e.code !== 401;
      if (e.code === 401 && p.acc === a) { a.token = ''; if (A.onexpire) A.onexpire(); }
    }
    running = false; changed();
    if (a.token && (a.sent.length || (fail && step < WAIT.length))) {
      timer = setTimeout(A.sync, WAIT[Math.min(step++, WAIT.length - 1)]);
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);

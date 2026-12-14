/* MatchLab — игроки вместе: карточка профиля, топ по рейтингу, дебюты сообщества с обсуждением
   и трансляции матчей для друзей. Всё общее лежит на сервере аккаунтов (server/accounts). */
(function (G) {
  'use strict';
  const FC = G.FC;
  const S = FC.Social = {};
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  // ------------------------------------------------------------ карточка профиля
  // Аватар — номер картинки и номер цвета из этих наборов: так сервер не хранит чужих картинок.
  S.AVATARS = ['⚽', '🦁', '🐺', '🦅', '🐯', '🦊', '🐻', '🐲', '🦈', '🐝', '🔥', '⚡', '👑', '🎯', '🛡️', '🚀', '🌟', '💎', '🎩', '🤖', '👻', '🐙', '🦉', '🍀'];
  S.COLORS = ['#2f9e44', '#1971c2', '#e03131', '#f08c00', '#7048e8', '#0c8599', '#c2255c', '#495057', '#5c940d', '#d6336c', '#364fc7', '#862e9c'];
  S.COUNTRIES = [['', 'Не указана'], ['RU', 'Россия'], ['KZ', 'Казахстан'], ['UA', 'Украина'], ['BY', 'Беларусь'], ['UZ', 'Узбекистан'], ['KG', 'Кыргызстан'],
    ['TJ', 'Таджикистан'], ['TM', 'Туркменистан'], ['AZ', 'Азербайджан'], ['AM', 'Армения'], ['GE', 'Грузия'], ['MD', 'Молдова'], ['LT', 'Литва'], ['LV', 'Латвия'],
    ['EE', 'Эстония'], ['PL', 'Польша'], ['DE', 'Германия'], ['TR', 'Турция'], ['RS', 'Сербия'], ['IL', 'Израиль'], ['US', 'США']];
  S.ROLES = [['', 'Любая'], ['GK', 'Вратарь'], ['DEF', 'Защитник'], ['MID', 'Полузащитник'], ['ATT', 'Нападающий']];
  const country = (cc) => (S.COUNTRIES.find((c) => c[0] === cc) || ['', ''])[1];
  S.card = (p) => Object.assign({ avatar: '0:0', country: '', club: '', role: '', about: '' }, (p || FC.Profile.cur()).card);
  S.ava = function (avatar, size) {
    const [a, c] = String(avatar || '0:0').split(':').map(Number);
    return `<span class="ml-ava" style="--s:${size || 32}px;background:${S.COLORS[c] || S.COLORS[0]}" aria-hidden="true">${S.AVATARS[a] || S.AVATARS[0]}</span>`;
  };
  const tag = (r) => [r.country && `<span class="ml-cc" title="${esc(country(r.country))}">${esc(r.country)}</span>`, r.club && `<small>${esc(r.club)}</small>`].filter(Boolean).join(' ');

  // Запросы к серверу аккаунтов. Если игрок вошёл, запрос идёт от его имени.
  async function api(method, path, data, needLogin) {
    const A = FC.Account;
    if (!A || !A.on()) throw new Error('Сервер недоступен');
    const me = A.me();
    if (needLogin && !me) throw Object.assign(new Error('Войдите в аккаунт: меню → «Вход и регистрация»'), { login: true });
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 15000);
    let r, j;
    try {
      r = await fetch(A.url + path, { method, signal: stop.signal, headers: Object.assign({}, data && { 'Content-Type': 'application/json' }, me && { Authorization: 'Bearer ' + me.token }), body: data ? JSON.stringify(data) : undefined });
      j = await r.json().catch(() => ({}));
    } catch (e) { throw new Error('Сервер не отвечает. Проверьте интернет'); } finally { clearTimeout(timer); }
    if (r.status === 404 && !j.error) throw Object.assign(new Error('Сервер ещё не обновлён — раздел заработает чуть позже'), { code: 404 });
    if (!r.ok) throw Object.assign(new Error(j.error || 'Ошибка ' + r.status), { code: r.status });
    return j;
  }
  S.api = api;

  // Карточка хранится в профиле; у вошедшего игрока она ещё и на сервере (её видят в топе и в дебютах).
  S.saveCard = async function (c) {
    const P = FC.Profile, p = P.cur();
    p.card = Object.assign(S.card(p), c); P.save();
    if (!FC.Account.me()) return 'local';
    const r = await api('POST', '/api/card', p.card, true);
    p.card = Object.assign(S.card(p), r.card); P.save();
    return 'server';
  };
  // После входа: карточка с сервера главнее; если там пусто — отправляем ту, что заполнена здесь.
  S.pull = async function () {
    if (!FC.Account.me()) return;
    try {
      const r = await api('GET', '/api/me', null, true), p = FC.Profile.cur();
      if (r.card) { p.card = Object.assign(S.card(p), r.card); FC.Profile.save(); } else if (p.card) await S.saveCard({});
      S.flushRate();
    } catch (e) { /* без сети — в следующий раз */ }
  };

  S.editorHtml = function (p) {
    const c = S.card(p), [a, k] = c.avatar.split(':').map(Number), me = FC.Account.me();
    const opts = (list, v) => list.map(([id, name]) => `<option value="${id}"${id === v ? ' selected' : ''}>${esc(name)}</option>`).join('');
    return `<div class="ml-card-edit">
      <div class="ml-card-top"><span id="pcAva">${S.ava(c.avatar, 64)}</span><div style="flex:1"><label>Имя<br><input type="text" id="pcName" maxlength="24" value="${esc(p.name)}"></label>
        <small class="note">${me ? 'Аккаунт: ' + esc(me.login) + ' — карточку видят в топе и в дебютах' : 'Без аккаунта карточка видна только на этом устройстве'}</small></div></div>
      <div class="ml-pick" aria-label="Аватар">${S.AVATARS.map((e, i) => `<button type="button" data-pa="${i}" class="${i === a ? 'on' : ''}" aria-label="Аватар ${i + 1}" aria-pressed="${i === a}">${e}</button>`).join('')}</div>
      <div class="ml-pick ml-colors" aria-label="Цвет фона">${S.COLORS.map((col, i) => `<button type="button" data-pc="${i}" class="${i === k ? 'on' : ''}" style="background:${col}" aria-label="Цвет ${i + 1}" aria-pressed="${i === k}"></button>`).join('')}</div>
      <div class="ml-row"><label>Страна<br><select id="pcCountry">${opts(S.COUNTRIES, c.country)}</select></label><label>Любимая позиция<br><select id="pcRole">${opts(S.ROLES, c.role)}</select></label></div>
      <label>Клуб или команда<br><input type="text" id="pcClub" maxlength="24" value="${esc(c.club)}"></label>
      <label>О себе<br><textarea id="pcAbout" maxlength="160" rows="2">${esc(c.about)}</textarea></label>
      <div class="act-row"><button class="primary" id="pcSave">Сохранить профиль</button><span id="pcMsg" class="note" role="status"></span></div>
    </div>`;
  };
  S.bindEditor = function (root, p, done) {
    const c = S.card(p);
    const pick = (attr, i) => {
      const [a, k] = c.avatar.split(':').map(Number);
      c.avatar = attr === 'pa' ? i + ':' + k : a + ':' + i;
      root.querySelectorAll('[data-' + attr + ']').forEach((b) => { const on = +b.getAttribute('data-' + attr) === i; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
      $('pcAva').innerHTML = S.ava(c.avatar, 64);
    };
    root.querySelectorAll('[data-pa]').forEach((b) => (b.onclick = () => pick('pa', +b.dataset.pa)));
    root.querySelectorAll('[data-pc]').forEach((b) => (b.onclick = () => pick('pc', +b.dataset.pc)));
    $('pcSave').onclick = async () => {
      p.name = ($('pcName').value || 'Игрок').trim().slice(0, 24) || 'Игрок';
      Object.assign(c, { country: $('pcCountry').value, role: $('pcRole').value, club: $('pcClub').value.trim().slice(0, 24), about: $('pcAbout').value.trim().slice(0, 160) });
      FC.Profile.save(); FC.Profile.pushOnline(p);
      $('pcMsg').textContent = 'Сохраняю…';
      try { $('pcMsg').textContent = (await S.saveCard(c)) === 'server' ? 'Сохранено' : 'Сохранено на этом устройстве'; } catch (e) { $('pcMsg').textContent = e.message; }
      if (done) done();
    };
  };

  // ------------------------------------------------------------ общий рейтинг
  // Рейтинговый матч с ИИ: изменение уходит на сервер (очередь переживёт отсутствие сети).
  S.reportRate = function (delta, result) {
    const p = FC.Profile.cur();
    if (!FC.Account || !FC.Account.me || !FC.Account.me()) return;
    (p.rateQ = p.rateQ || []).push({ id: 'g' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7), delta: Math.max(-64, Math.min(64, Math.round(delta))), result });
    p.rateQ = p.rateQ.slice(-20); FC.Profile.save(); S.flushRate();
  };
  let flushing = false;
  S.flushRate = async function () {
    const p = FC.Profile.cur();
    if (flushing || !FC.Account.me() || !p.rateQ || !p.rateQ.length) return;
    flushing = true;
    try {
      while (p.rateQ.length) { const r = await api('POST', '/api/rate', p.rateQ[0], true); p.rateQ.shift(); p.elo = r.user.elo; FC.Profile.save(); }
    } catch (e) { /* повторим позже */ } finally { flushing = false; }
  };

  S.renderTop = async function (el) {
    el.innerHTML = '<h3 style="margin:0 0 6px">🏆 Топ игроков</h3><div id="topBody"><p class="note">Загрузка…</p></div>';
    const body = $('topBody'), me = FC.Account.me(), mine = me && me.login;
    try {
      const rows = await api('GET', '/api/top');
      if (!el.isConnected) return;
      body.innerHTML = (rows.length ? `<table class="lb ml-top"><tr><th>#</th><th>Игрок</th><th>Рейтинг</th><th>Матчи</th><th>В/Н/П</th></tr>${rows.map((r, i) =>
        `<tr class="${r.login === mine ? 'me' : ''}" data-player="${esc(r.login)}" tabindex="0"><td>${i + 1}</td><td class="ml-who">${S.ava(r.avatar, 26)} <b>${esc(r.login)}</b> ${tag(r)}</td><td><b>${r.elo}</b></td><td>${r.games || 0}</td><td>${r.wins || 0}/${r.draws || 0}/${r.losses || 0}</td></tr>`).join('')}</table>`
        : '<p class="note">Пока в топе никого нет.</p>') +
        (mine ? '' : '<p class="note">Чтобы попасть в топ, войдите в аккаунт: меню → «Вход и регистрация». Рейтинг один на все режимы.</p>');
      body.querySelectorAll('[data-player]').forEach((tr) => { tr.onclick = () => S.showPlayer(tr.dataset.player); tr.onkeydown = (e) => { if (e.key === 'Enter') S.showPlayer(tr.dataset.player); }; });
    } catch (e) { if (el.isConnected) body.innerHTML = `<p class="note">Не удалось загрузить топ: ${esc(e.message)}</p>`; }
  };

  // Небольшое окно поверх экрана.
  function modal(html, onClose) {
    const old = $('mlModal'); if (old) old.remove();
    const box = document.createElement('div');
    box.id = 'mlModal'; box.className = 'ml-modal'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true');
    box.innerHTML = `<div class="ml-modal-card"><button class="ghost ml-close" aria-label="Закрыть">✕</button>${html}</div>`;
    const close = () => { box.remove(); document.removeEventListener('keydown', key); if (onClose) onClose(); };
    const key = (e) => { if (e.key === 'Escape') close(); };
    box.querySelector('.ml-close').onclick = close;
    box.onclick = (e) => { if (e.target === box) close(); };
    document.addEventListener('keydown', key);
    document.body.appendChild(box); box.querySelector('.ml-close').focus();
    return { box, close };
  }
  S.showPlayer = async function (login) {
    const w = modal('<p class="note">Загрузка…</p>');
    try {
      const { player: u, place } = await api('GET', '/api/player?login=' + encodeURIComponent(login));
      w.box.querySelector('.ml-modal-card').insertAdjacentHTML('beforeend', '');
      w.box.querySelector('.note').outerHTML = `<div class="ml-card-top">${S.ava(u.avatar, 64)}<div><h3 style="margin:0">${esc(u.login)}</h3>${tag(u)}${u.role ? ` <small>· ${esc((S.ROLES.find((r) => r[0] === u.role) || [])[1])}</small>` : ''}</div></div>
        <div class="stat-big"><div><b>${u.elo}</b><span>рейтинг</span></div><div><b>${place}</b><span>место</span></div><div><b>${u.games || 0}</b><span>матчей</span></div><div><b>${u.wins || 0}/${u.draws || 0}/${u.losses || 0}</b><span>В/Н/П</span></div></div>
        ${u.about ? `<p>${esc(u.about)}</p>` : ''}`;
    } catch (e) { const n = w.box.querySelector('.note'); if (n) n.textContent = e.message; }
  };

  // ------------------------------------------------------------ дебюты сообщества
  const MODES = [['', 'Все'], ['5v5', '5×5'], ['11v11', '11×11'], ['4v4', '4×4']];
  const modeName = (m) => (MODES.find((x) => x[0] === m) || ['', m])[1];
  const when = (t) => new Date(t).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
  const loginNote = '<p class="note">Публиковать, ставить лайки и писать комментарии можно после входа в аккаунт. <button data-go="account">Вход и регистрация</button></p>';
  S.renderDebuts = async function (el, opt) {
    const o = S.dOpt = Object.assign(S.dOpt || { mode: '', sort: 'new' }, opt || {});
    el.innerHTML = `<p class="note">Дебюты — заготовленное начало матча в один клик. Делитесь своими, берите чужие и обсуждайте, что работает.</p>
      <div class="ml-bar"><div class="tabs">${MODES.map(([k, n]) => `<button data-dm="${k}" class="${o.mode === k ? 'on' : ''}">${n}</button>`).join('')}</div>
      <div class="tabs">${[['new', 'Новые'], ['top', 'Популярные']].map(([k, n]) => `<button data-ds="${k}" class="${o.sort === k ? 'on' : ''}">${n}</button>`).join('')}</div>
      <button class="primary" id="dbPublish">＋ Поделиться своим</button></div>
      <div id="dbList"><p class="note">Загрузка…</p></div>`;
    el.querySelectorAll('[data-dm]').forEach((b) => (b.onclick = () => S.renderDebuts(el, { mode: b.dataset.dm })));
    el.querySelectorAll('[data-ds]').forEach((b) => (b.onclick = () => S.renderDebuts(el, { sort: b.dataset.ds })));
    $('dbPublish').onclick = () => publishForm(el);
    const list = $('dbList');
    try {
      const r = await api('GET', '/api/debuts?sort=' + o.sort + (o.mode ? '&mode=' + o.mode : ''));
      if (!list.isConnected) return;
      list.innerHTML = r.list.length ? r.list.map((d) => `<button class="ml-debut" data-did="${d.id}">${S.ava(d.avatar, 34)}<span><b>${esc(d.name)}</b>
        <small>${modeName(d.mode)} · ${esc(d.formation)} · ${esc(d.login)} · ${when(d.t)}</small>${d.about ? `<span class="ml-about">${esc(d.about)}</span>` : ''}</span>
        <span class="ml-counts">❤ ${d.likes}<br>💬 ${d.comments}</span></button>`).join('') : '<p class="note">Здесь пока пусто. Станьте первым — поделитесь своим дебютом.</p>';
      list.querySelectorAll('[data-did]').forEach((b) => (b.onclick = () => openDebut(el, +b.dataset.did)));
    } catch (e) { if (list.isConnected) list.innerHTML = `<p class="note">Не удалось загрузить: ${esc(e.message)}</p>`; }
  };
  function publishForm(el) {
    const mine = FC.Debuts.all(), me = FC.Account.me();
    el.innerHTML = `<button class="ghost" id="dbBack">← К дебютам</button><h3>Поделиться дебютом</h3>` + (!me ? loginNote : !mine.length
      ? '<p class="note">У вас пока нет сохранённых дебютов. В начале матча (или после гола) отдайте приказы и нажмите «⭐ Запомнить как дебют» в разделе «Комбинация».</p>'
      : `<label>Ваш дебют<br><select id="dbPick">${mine.map((d) => { const [mode, form] = d.key.split('|'); return `<option value="${esc(d.id)}">${esc(d.name)} — ${modeName(mode)}, ${esc(form)}, ${d.own ? 'свой мяч' : 'мяч у соперника'}</option>`; }).join('')}</select></label>
        <label>Название<br><input type="text" id="dbName" maxlength="40"></label>
        <label>Описание: идея, против какой обороны работает<br><textarea id="dbAbout" rows="3" maxlength="400"></textarea></label>
        <div class="act-row"><button class="primary" id="dbSend">Опубликовать</button><span id="dbMsg" class="note" role="status"></span></div>`);
    $('dbBack').onclick = () => S.renderDebuts(el);
    if (!me || !mine.length) return;
    const fill = () => { const d = mine.find((x) => x.id === $('dbPick').value); $('dbName').value = d ? d.name : ''; };
    $('dbPick').onchange = fill; fill();
    $('dbSend').onclick = async () => {
      const d = mine.find((x) => x.id === $('dbPick').value); if (!d) return;
      const [mode, formation] = d.key.split('|');
      $('dbMsg').textContent = 'Публикую…';
      try {
        const r = await api('POST', '/api/debut', { name: $('dbName').value.trim() || d.name, about: $('dbAbout').value.trim(), mode, formation, data: { phases: d.phases, own: d.own } }, true);
        openDebut(el, r.id);
      } catch (e) { $('dbMsg').textContent = e.message; }
    };
  }
  async function openDebut(el, id) {
    el.innerHTML = '<button class="ghost" id="dbBack">← К дебютам</button><div id="dbOne"><p class="note">Загрузка…</p></div>';
    $('dbBack').onclick = () => S.renderDebuts(el);
    const box = $('dbOne'), me = FC.Account.me();
    let r;
    try { r = await api('GET', '/api/debut?id=' + id); } catch (e) { box.innerHTML = `<p class="note">${esc(e.message)}</p>`; return; }
    if (!box.isConnected) return;
    const d = r.debut, author = me && me.login === d.login, ph = (d.data && d.data.phases) || [];
    box.innerHTML = `<div class="ml-card-top">${S.ava(d.avatar, 48)}<div><h3 style="margin:0">${esc(d.name)}</h3><small>${modeName(d.mode)} · ${esc(d.formation)} · автор ${esc(d.login)} · ${when(d.t)}</small></div></div>
      ${d.about ? `<p>${esc(d.about)}</p>` : ''}
      <p class="note">${ph.length} ${ph.length === 1 ? 'фаза' : ph.length < 5 ? 'фазы' : 'фаз'} · ${d.data.own ? 'разыгрываете мяч вы' : 'мяч у соперника'}. Добавьте дебют к себе — он появится в разделе «Комбинация» в начале матча с этим форматом и схемой.</p>
      <div class="act-row"><button id="dbLike" class="${r.liked ? 'on' : ''}" aria-pressed="${r.liked}">❤ ${d.likes}</button><button class="primary" id="dbTake">⬇ Добавить в мои дебюты</button>${author ? '<button class="ghost" id="dbDel">Удалить</button>' : ''}</div>
      <h3>Обсуждение (${r.comments.length})</h3>
      <div class="ml-comments">${r.comments.map((c) => `<div class="ml-comment">${S.ava(c.avatar, 28)}<div><b>${esc(c.login)}</b> <small>${when(c.t)}</small><p>${esc(c.text)}</p></div>${me && (me.login === c.login || author) ? `<button class="ghost" data-cdel="${c.id}" aria-label="Удалить комментарий">✕</button>` : ''}</div>`).join('') || '<p class="note">Пока без комментариев.</p>'}</div>
      ${me ? `<label>Ваш комментарий<br><textarea id="dbSay" rows="2" maxlength="500"></textarea></label><div class="act-row"><button class="primary" id="dbSend">Отправить</button><span id="dbMsg" class="note" role="status"></span></div>` : loginNote}`;
    const fail = (e) => { const m = $('dbMsg'); if (m) m.textContent = e.message; else alert(e.message); };
    $('dbLike').onclick = () => api('POST', '/api/debut/like', { id }, true).then((x) => { $('dbLike').textContent = '❤ ' + x.likes; $('dbLike').classList.toggle('on', x.liked); $('dbLike').setAttribute('aria-pressed', x.liked); }).catch(fail);
    $('dbTake').onclick = () => { const x = FC.Debuts.addShared(d); $('dbTake').textContent = x ? '✓ Добавлен' : 'Не удалось добавить'; $('dbTake').disabled = !!x; };
    if (author) $('dbDel').onclick = () => { if (confirm('Удалить дебют «' + d.name + '» вместе с обсуждением?')) api('POST', '/api/debut/delete', { id }, true).then(() => S.renderDebuts(el)).catch(fail); };
    box.querySelectorAll('[data-cdel]').forEach((b) => (b.onclick = () => api('POST', '/api/comment/delete', { id: +b.dataset.cdel }, true).then(() => openDebut(el, id)).catch(fail)));
    if (me) $('dbSend').onclick = () => { const t = $('dbSay').value.trim(); if (!t) return; $('dbSend').disabled = true; api('POST', '/api/debut/comment', { id, text: t }, true).then(() => openDebut(el, id)).catch((e) => { $('dbSend').disabled = false; fail(e); }); };
  }

  // ------------------------------------------------------------ трансляции для друзей
  // Античит: зритель получает только уже сыгранные ходы и с отставанием на LAG ходов — позиции до хода,
  // движение игроков и мяча, события и счёт. Приказы, стрелки, оценки, «как было лучше» и комбинации
  // не уходят никогда, так что подсказать игроку по ходу матча зрителю нечем.
  S.LAG = 2;
  const cast = { ws: null, match: null, sent: 0 };
  const castable = () => FC.Profile.settings().cast !== false && FC.Account && FC.Account.on() && typeof WebSocket !== 'undefined';
  const wsUrl = (path) => FC.Account.url.replace(/^http/, 'ws') + path;
  const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o[k] != null).map((k) => [k, o[k]]));
  function slimTurn(lt) {
    const a = lt.anim || {};
    return {
      before: lt.before && { x: Array.from(lt.before.x), y: Array.from(lt.before.y), down: lt.before.down, minute: lt.before.minute },
      anim: { from: { x: Array.from(a.from.x), y: Array.from(a.from.y) }, to: { x: Array.from(a.to.x), y: Array.from(a.to.y) }, ball: (a.ball || []).map((k) => pick(k, ['t', 'x', 'y', 'att', 'loft', 'high'])) },
      events: (lt.events || []).filter((e) => e.type !== 'call').slice(0, 12).map((e) => ({ type: String(e.type), text: String(e.text).slice(0, 200) })),
      goalFor: lt.goalFor
    };
  }
  function castInfo(UI) {
    const m = UI.match, c = UI.curCfg || m.cfg || {}, me = FC.Profile.cur().name;
    const lvl = FC.LEVELS[c.level], foe = m.duel ? 'Соперник' : 'ИИ «' + (lvl ? lvl.name : 'ИИ') + '»';
    const names = m.userTeam === 1 ? [foe, me] : [me, foe];
    return { cfg: pick(c, ['mode', 'rules', 'formation', 'oppFormation', 'level', 'stage']), names, maxTurns: m.maxTurns };
  }
  const histAt = (m, k) => { const h = m.history && m.history[k]; return h ? { minute: h.minute, score: h.score.slice() } : null; };
  function castSend(o) { const ws = cast.ws; if (ws && ws.readyState === 1) try { ws.send(JSON.stringify(o)); } catch (e) { /* связь пропала */ } }
  function castFull() {
    const UI = FC.UI, m = UI.match; if (!m || cast.match !== m) return;
    const n = m.over ? UI.turnLog.length : Math.max(0, UI.turnLog.length - S.LAG);
    cast.sent = n;
    castSend(Object.assign({ t: 'full', turns: UI.turnLog.slice(0, n).map((lt, k) => Object.assign(slimTurn(lt), { h: histAt(m, k) })), over: !!m.over }, castInfo(UI)));
  }
  S.castStart = function () {
    S.castStop();
    const UI = FC.UI, m = UI.match, p = FC.Profile.cur();
    if (!m || m.puzzle || !castable() || !FC.Friends || !FC.Friends.isUid(p.uid) || cast.fails >= 3) return;
    if (!p.castKey) { p.castKey = Array.from(G.crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join(''); FC.Profile.save(); }
    try {
      const ws = new WebSocket(wsUrl('/watch/' + p.uid + '/host?k=' + p.castKey));
      cast.ws = ws; cast.match = m; cast.sent = 0;
      ws.onmessage = (e) => { let x; try { x = JSON.parse(e.data); } catch (err) { return; } if (x.t === 'hello') castFull(); };
      ws.onclose = () => { if (cast.ws === ws) cast.ws = null; };
      ws.onerror = () => { cast.fails = (cast.fails || 0) + 1; };
    } catch (e) { cast.ws = null; }
  };
  // После каждого хода: зрителям уходит ход, сыгранный LAG ходов назад; в конце матча — всё оставшееся.
  S.castTurn = function () {
    const UI = FC.UI, m = UI.match;
    if (!cast.ws || cast.match !== m) return;
    const upto = m.over ? UI.turnLog.length : UI.turnLog.length - S.LAG;
    for (let k = cast.sent; k < upto; k++) castSend({ t: 'turn', k, lt: Object.assign(slimTurn(UI.turnLog[k]), { h: histAt(m, k) }) });
    cast.sent = Math.max(cast.sent, upto);
    if (m.over) { castSend({ t: 'over' }); setTimeout(S.castStop, 500); }
  };
  S.castStop = function () { const ws = cast.ws; cast.ws = null; cast.match = null; if (ws) try { ws.close(1000); } catch (e) { /* уже закрыт */ } };

  // Зритель: своё окно с полем, без стрелок и разборов.
  const num = (v) => (Number.isFinite(+v) ? +v : 0);
  function cleanCfg(c) {
    const has = (o, k) => typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k);
    const mode = has(FC.MODES, c && c.mode) ? c.mode : null; if (!mode) return null;
    const forms = FC.FORMATIONS[mode], first = Object.keys(forms)[0];
    return { mode, rules: has(FC.RULES, c.rules) ? c.rules : 'fifa', formation: has(forms, c.formation) ? c.formation : first, oppFormation: has(forms, c.oppFormation) ? c.oppFormation : first,
      level: has(FC.LEVELS, c.level) ? c.level : Object.keys(FC.LEVELS)[0], stage: c.stage === 'playoff' ? 'playoff' : 'group', control: 'team', idle: 'auto', seed: 1 };
  }
  S.watch = function (uid, name) {
    if (!FC.Account || !FC.Account.on() || !FC.Friends.isUid(uid)) return;
    const w = modal(`<h3 style="margin:0 0 4px">👁 ${esc(name || 'Друг')}</h3>
      <div class="ml-watch-head"><span id="wNames"></span><b id="wScore">—</b><span id="wInfo" class="note">Подключаюсь…</span></div>
      <div class="ml-watch-pitch"><canvas id="wPitch"></canvas></div><p id="wEvent" class="note" aria-live="polite"></p>
      <p class="note">Трансляция идёт с отставанием на ${S.LAG} хода и без приказов игроков — подсказать по ходу матча нельзя.</p>`, () => { stop = true; try { ws.close(1000); } catch (e) { /* закрыт */ } });
    w.box.classList.add('ml-watch');
    let stop = false, R = null, match = null, info = null, have = 0, queue = [], last = null, anim = null;
    const ws = new WebSocket(wsUrl('/watch/' + uid));
    const status = (t) => { const e = $('wInfo'); if (e) e.textContent = t; };
    const setup = (x) => {
      const cfg = cleanCfg(x.cfg); if (!cfg) return false;
      match = FC.Engine.createMatch(cfg); info = x; have = 0; queue = []; last = null;
      R = new FC.Renderer($('wPitch')); R.walls = cfg.rules === 'street' || (cfg.rules === 'cup' && cfg.mode === '5v5'); R.setMode(match.m);
      $('wNames').textContent = (x.names || []).map((s) => String(s).slice(0, 30)).join(' — ');
      return true;
    };
    const take = (lt) => {
      const n = match.players.length, arr = (a) => (Array.isArray(a) && a.length === n ? a.map(num) : null);
      const a = lt && lt.anim, fx = a && a.from && arr(a.from.x), fy = a && a.from && arr(a.from.y), tx = a && a.to && arr(a.to.x), ty = a && a.to && arr(a.to.y);
      if (!fx || !fy || !tx || !ty) return null;
      const ball = (Array.isArray(a.ball) ? a.ball : []).slice(0, 12).map((k) => ({ t: Math.max(0, Math.min(1, num(k.t))), x: num(k.x), y: num(k.y), att: Number.isInteger(k.att) && k.att >= 0 && k.att < n ? k.att : null, loft: !!k.loft, high: !!k.high }));
      const h = lt.h || {}, score = Array.isArray(h.score) ? [num(h.score[0]), num(h.score[1])] : null;
      return { fx, fy, tx, ty, ball, score, minute: num(h.minute), events: (Array.isArray(lt.events) ? lt.events : []).slice(0, 12).map((e) => String(e && e.text || '').slice(0, 200)) };
    };
    const show = (t) => {
      if (t.score) $('wScore').textContent = t.score[0] + ' : ' + t.score[1];
      const gm = t.events.find((s) => /гол|Гол|ГОЛ|Регламент|пощад/.test(s)) || t.events[0] || '';
      $('wEvent').textContent = gm;
      status(info.cfg.rules === 'cup' ? t.minute + "' из 10" : 'Ход ' + have + (info.maxTurns < 99999 ? ' из ' + info.maxTurns : ''));
    };
    const ballAt = (t, u, px, py) => {
      const kf = t.ball; if (!kf.length) return null;
      const at = (k) => (k.att != null ? [px[k.att], py[k.att]] : [k.x, k.y]);
      if (u <= kf[0].t) { const p = at(kf[0]); return { x: p[0], y: p[1], lift: 0 }; }
      for (let i = 1; i < kf.length; i++) if (u <= kf[i].t) {
        const k0 = kf[i - 1], k1 = kf[i], p0 = at(k0), p1 = at(k1), v = (u - k0.t) / Math.max(1e-6, k1.t - k0.t), len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
        return { x: p0[0] + (p1[0] - p0[0]) * v, y: p0[1] + (p1[1] - p0[1]) * v, lift: k1.loft ? 4 * (k1.high ? Math.max(5, Math.min(11, len * 0.6)) : Math.min(7, len * 0.18)) * v * (1 - v) : 0 };
      }
      const p = at(kf[kf.length - 1]); return { x: p[0], y: p[1], lift: 0 };
    };
    const draw = (now) => {
      if (stop || !w.box.isConnected) return;
      requestAnimationFrame(draw);
      if (!R || !match) return;
      if (!anim && queue.length) { anim = { t: queue.shift(), t0: now }; }
      const cur = anim ? anim.t : last; if (!cur) { R.begin(); R.drawPitch(); return; }
      const u = anim ? Math.min(1, (now - anim.t0) / 1300) : 1, e = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
      const px = cur.fx.map((x, i) => x + (cur.tx[i] - x) * e), py = cur.fy.map((y, i) => y + (cur.ty[i] - y) * e);
      R.begin(); R.drawPitch();
      match.players.forEach((p, i) => R.player(p, px[i], py[i], { labels: false }));
      const b = ballAt(cur, u, px, py); if (b) R.ball(b.x, b.y, b.lift);
      if (anim && u >= 1) { last = anim.t; anim = null; show(last); }
    };
    ws.onmessage = (ev) => {
      let x; try { x = JSON.parse(ev.data); } catch (e) { return; }
      if (x.t === 'idle') { status('Друг сейчас не играет или выключил трансляцию. Окно можно не закрывать — матч появится сам.'); return; }
      if (x.t === 'full') {
        if (!setup(x)) return;
        const all = (Array.isArray(x.turns) ? x.turns : []).map(take).filter(Boolean);
        have = all.length; last = all[all.length - 1] || null;
        if (last) show(last); else status('Матч начался — первые ходы появятся с задержкой');
        if (x.over) status('Матч окончен');
        return;
      }
      if (!match) return;
      if (x.t === 'turn') {
        if (x.k !== have) { ws.send('{"t":"hello"}'); return; } // пропустили ход — попросим запись целиком
        const t = take(x.lt); if (!t) return;
        have++; queue.push(t);
      }
      if (x.t === 'over') setTimeout(() => status('Матч окончен'), 1500 * (queue.length + 1));
    };
    ws.onclose = () => { if (!stop) status('Трансляция прервалась'); };
    ws.onerror = () => status('Не удалось подключиться к трансляции');
    requestAnimationFrame(draw);
  };

  // После запуска игры (профиль уже загружен): трансляция по умолчанию включена, карточка — с сервера.
  if (typeof document !== 'undefined') setTimeout(() => {
    try { const st = FC.Profile.settings(); if (st.cast === undefined) st.cast = true; } catch (e) { return; }
    S.pull();
  }, 1500);
})(typeof window !== 'undefined' ? window : globalThis);

/* MatchLab — игроки вместе: карточка профиля, топ по рейтингу, дебюты сообщества с обсуждением
   и трансляции матчей для друзей. Всё общее лежит на сервере аккаунтов (server/accounts). */
(function (G) {
  'use strict';
  const FC = G.FC;
  const S = FC.Social = {};
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  // ------------------------------------------------------------ карточка профиля
  S.COUNTRIES = [['', 'Не указана'], ['RU', 'Россия'], ['KZ', 'Казахстан'], ['UA', 'Украина'], ['BY', 'Беларусь'], ['UZ', 'Узбекистан'], ['KG', 'Кыргызстан'],
    ['TJ', 'Таджикистан'], ['TM', 'Туркменистан'], ['AZ', 'Азербайджан'], ['AM', 'Армения'], ['GE', 'Грузия'], ['MD', 'Молдова'], ['LT', 'Литва'], ['LV', 'Латвия'],
    ['EE', 'Эстония'], ['PL', 'Польша'], ['DE', 'Германия'], ['TR', 'Турция'], ['RS', 'Сербия'], ['IL', 'Израиль'], ['US', 'США']];
  S.ROLES = [['', 'Любая'], ['GK', 'Вратарь'], ['DEF', 'Защитник'], ['MID', 'Полузащитник'], ['ATT', 'Нападающий']];
  const country = (cc) => (S.COUNTRIES.find((c) => c[0] === cc) || ['', ''])[1];
  S.card = (p) => Object.assign({ avatar: '', country: '', club: '', role: '', about: '' }, (p || FC.Profile.cur()).card);
  const frames = [
    ['plain', 'Без рамки', '', () => true],
    ['tide', 'Прилив', '1300 Эло', p => Math.max(p.bestFxElo || 0, p.elo) >= 1300],
    ['nova', 'Фантом', '1600 Эло', p => Math.max(p.bestFxElo || 0, p.elo) >= 1600],
    ['frost', 'Призраки', '1900 Эло', p => Math.max(p.bestFxElo || 0, p.elo) >= 1900],
    ['ember', 'Искра', '5 побед', p => p.wins >= 5],
    ['pulse', 'Молния', '50 матчей', p => p.games >= 50],
    ['prism', 'Призма', 'Топ-10', p => p.bestPlace > 0 && p.bestPlace <= 10],
    ['gold', 'Чемпион', '1-е место', p => p.bestPlace === 1]
  ];
  // Титулы зарезервированы для выдачи организаторами.
  S.titles = Object.freeze({ winner: 'Победитель турнира', finalist: 'Финалист турнира', mvp: 'Лучший игрок турнира' });
  // Позднее организатор добавляет в список логин и ключи из S.titles.
  const titleAwards = new Map();
  S.titlesFor = login => (titleAwards.get(String(login).toLowerCase()) || []).map(k => S.titles[k]).filter(Boolean);
  const pack = (id, jpeg) => id === 'plain' && !jpeg ? '' : 'v1|' + id + '|' + jpeg;
  S.cleanAvatar = value => typeof value === 'string' && value.length <= 11000 &&
    /^v1\|(plain|tide|nova|frost|ember|pulse|prism|gold)\|(?:\/9j\/[a-zA-Z0-9+/]+={0,2})?$/.test(value) ? value : '';
  const unpack = value => {
    const [, id = 'plain', jpeg = ''] = S.cleanAvatar(value).split('|');
    return { id, jpeg };
  };
  function recordRank(p, login, rows) {
    if (!login || p !== FC.Profile.cur() || FC.Account.me()?.login !== login) return;
    const i = rows.findIndex(r => r.login === login && r.games > 0);
    if (i >= 0 && (!p.bestPlace || p.bestPlace > i + 1)) {
      p.bestPlace = i + 1; FC.Profile.save();
    }
  }
  async function checkRank(p) {
    const login = FC.Account.me()?.login;
    if (!login) return;
    try { recordRank(p, login, await api('GET', '/api/top')); } catch { /* повтор при открытии топа */ }
  }
  // Векторные контуры остаются резкими и в карточке, и на маленьком табло.
  const spark = (x,y,s,delay) => `<g transform="translate(${x} ${y}) scale(${s})"><path class="af-star" style="animation-delay:-${delay}s" fill="#ffffec" d="M0 -10 Q1 -1 8 0 Q1 1 0 10 Q-1 1 -8 0 Q-1 -1 0 -10"/></g>`;
  const corners = (d, color) => [0,90,180,270].map(a =>
    `<path transform="rotate(${a} 50 50)" d="${d}" fill="${color}"/>`).join('');
  const spirit = (x,y,s,delay) => `<g transform="translate(${x} ${y}) scale(${s})"><g class="af-float" style="animation-delay:-${delay}s">
    <path fill="#fff" stroke="#beaaff" d="M-10 10 Q-8 7 -9 -2 C-10 -18 10 -17 10 -2 Q10 7 15 9 Q10 14 5 10 Q1 16 -3 10 Q-8 14 -10 10"/>
    <path fill="#30235b" d="M-5 -3a2 3 0 1 0 4 0a2 3 0 1 0-4 0M3 -3a2 3 0 1 0 4 0a2 3 0 1 0-4 0M0 3q2 -2 3 0q-1 5 -3 0"/></g></g>`;
  const ring = 'M15 5H85Q95 5 95 15V85Q95 95 85 95H15Q5 95 5 85V15Q5 5 15 5Z';
  const arc = 'M4 20L8 10 18 7 32 8 47 4 60 7 72 5 83 7 97 1 92 14 96 24 93 36 96 52 92 66 95 78 92 88 99 98 85 93 70 95 58 92 45 97 31 94 17 96 3 99 7 87 4 78 6 62 3 52 7 32Z';
  const line = (d,color,w,cls='') => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${w}" class="${cls}"/>`;
  const art = {
    tide: line(ring,'#1ba6d6',4) + line(ring,'#acffff',2,'af-wave') +
      `<g class="af-swell"><path fill="#0465bd" d="M1 97Q9 84 20 90T45 92Q64 81 72 92Q92 95 89 73Q102 81 95 96Q64 104 1 97"/>
      <path fill="#62f6ff" d="M3 96Q14 82 31 92T59 92C74 85 86 87 83 74Q92 72 93 62Q105 80 89 90Q82 96 69 93T42 97Q20 88 3 96"/></g>` +
      [0,1,2,3,4].map(i=>`<circle class="af-bubble" style="animation-delay:-${i*.47}s" cx="${i%2?7:94}" cy="87" r="${2+i%3}" fill="none" stroke="white" stroke-width="1.6"/>`).join(''),
    nova: line(arc,'#902fe3',5) + line(arc,'#ffb4fd',2,'af-current') +
      `<g class="af-wisp"><path fill="#512b96" stroke="#f59dff" stroke-width="2" d="M73 -6Q82 7 91 0L87 -6Q107 2 103 18Q98 35 85 27L91 25Q78 22 73 -6"/>
      <path fill="#fff" d="M81 8L91 15Q86 19 81 8M101 8L95 15Q101 17 101 8M86 18Q93 23 99 17Q94 29 86 18"/></g>` + spark(6,84,1.3,1) + spark(22,95,.65,0),
    frost: line('M3 22Q0 3 17 5T42 4T67 6T90 5Q102 5 95 23T95 48T94 74Q102 98 83 95T50 96T19 94Q-2 99 5 79T4 48T3 22Z','#d4cfff',6) +
      line(ring,'white',2,'af-wave') + spirit(7,74,1.04,0) + spirit(91,16,.82,1.35) + spark(43,5,.75,.7),
    ember: line(ring,'#e84413',4) + line(ring,'#ffc347',2,'af-current') +
      [0,1,2,3,4,5,6].map(i=>`<g transform="translate(${5+i*15} 97) scale(${i%2?.65:1})"><g class="af-fire" style="animation-delay:-${i*.23}s">
      <path fill="#ff561a" d="M-8 1Q-11 -7 -6 -15L-3 -9Q3 -15 0 -27Q13 -16 7 -9L10 -13Q14 5 -8 1"/>
      <path fill="#ffeb72" d="M-5 1Q-6 -4 0 -13Q1 -6 5 -7L6 0Z"/></g></g>`).join('') + spark(94,32,.8,1),
    pulse: line(arc,'#0e99ff',5) + line(arc,'#d7fcff',1.8) +
      line('M5 42L1 23 10 14 3 3 30 8 38 3 52 7M89 4L74 17 79 19 63 36 72 19 66 18 79 6M96 48L90 63 98 74 91 91 55 95M7 93L23 80 32 83 45 68','#d9ffff',2.4,'af-bolt') +
      line('M4 72L0 89 9 97 31 91 47 97 79 93 99 99 96 83 100 56 93 29 98 14 90 5 75 7 63 2 46 7 16 4 4 15Z','#a0faff',2,'af-current') + spark(8,91,1,0),
    prism: line(ring,'#ffd8ff',2) + corners('M-1 23L3 3 23 -1 15 9 8 13Z','#9052e6') + corners('M3 3L15 9 23 -1Z','#ff99ee') + corners('M-1 23L3 3 8 13Z','#64f4ff') +
      [0,90,180,270].map(a=>`<g transform="rotate(${a} 50 50)"><g class="af-crystal"><path fill="#86fff9" d="M36 5L50 -5 64 5 50 13Z"/><path fill="#b350ff" d="M36 5H64L50 13Z"/><path fill="#fff" d="M36 5L50 -5 45 5Z"/></g></g>`).join('') + spark(6,5,1.1,.2) + spark(94,95,1.1,1),
    gold: line(ring,'#985017',6) + line(ring,'#ffcd58',3) + line(ring,'#fff6bb',2,'af-wave') +
      [-1,1].map(s=>`<g transform="translate(50 50) scale(${s} 1)"><g class="af-laurel">${Array.from({length:7},(_,i)=>`<path transform="rotate(${-i*11} 0 0)" fill="${i%2?'#ffde82':'#ffb83c'}" stroke="#a5590b" d="M15 45Q23 43 26 30Q14 35 15 45Q26 51 34 44Q27 40 15 45"/>`).join('')}</g></g>`).join('') +
      `<path fill="#ffce55" stroke="#ae6414" stroke-width="1.7" d="M35 10L30 -6 43 1 50 -11 57 1 70 -6 65 10Z"/><path fill="#fff4b1" d="M35 5H65V9H35Z"/><path fill="#f34155" d="M46 1L50 -4 54 1 50 6Z"/>` + spark(30,-5,.9,0) + spark(68,1,.7,1.1) + spark(51,95,1.1,.4)
  };
  const ornament = id => art[id] ? `<svg class="af-art" viewBox="0 0 100 100" aria-hidden="true">${art[id]}</svg>` : '';
  S.ava = function (avatar, size) {
    const { id, jpeg } = unpack(avatar);
    const photo = jpeg ? `<img src="data:image/jpeg;base64,${jpeg}" alt="">` : '<span class="ml-empty" aria-hidden="true"></span>';
    return `<span class="ml-ava frame-${id}" style="--s:${size || 32}px">${photo}${ornament(id)}</span>`;
  };
  async function squarePhoto(file) {
    if (!/^image\/(jpeg|png|webp|avif|gif)$/i.test(file.type) || file.size > 16 * 1024 * 1024)
      throw new Error('Выберите JPG, PNG, GIF, AVIF или WebP до 16 МБ.');
    const img = await createImageBitmap(file);
    try {
      const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d');
      const side = Math.min(img.width, img.height);
      for (const [size, quality] of [[160, .86], [144, .74], [120, .65], [96, .55], [80, .44]]) {
        canvas.width = canvas.height = size;
        ctx.fillStyle = '#172535'; ctx.fillRect(0, 0, size, size);
        ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size);
        const jpeg = canvas.toDataURL('image/jpeg', quality).split(',')[1];
        if (jpeg && jpeg.length <= 10960) return jpeg;
      }
      throw new Error('Выберите изображение меньшего размера.');
    } finally { img.close(); }
  }
  // Основатель: один из первых 10 аккаунтов MatchLab (номер считает сервер).
  S.OG = 'Основатель';
  S.og = (r) => (r && Number.isInteger(r.og) && r.og >= 1 && r.og <= 10 ? `<span class="ml-og" title="Один из первых 10 игроков MatchLab">★ ${S.OG} №${r.og}</span>` : '');
  const tag = (r) => [S.og(r), r.country && `<span class="ml-cc" title="${esc(country(r.country))}">${esc(r.country)}</span>`, r.club && `<small>${esc(r.club)}</small>`].filter(Boolean).join(' ');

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
    p.card = Object.assign(S.card(p), c); p.cardDirty = FC.Account.me()?.login || true; P.save();
    if (!FC.Account.me()) return 'local';
    let r;
    try { r = await api('POST', '/api/card', p.card, true); }
    catch (e) {
      // Старый сервер принимает только текстовые поля и небольшие запросы.
      if (e.code !== 413 || !p.card.avatar) throw e;
      await api('POST', '/api/card', { ...p.card, avatar: '' }, true);
      return 'local';
    }
    if (p.card.avatar && r.card.avatar !== p.card.avatar) return 'local';
    p.card = Object.assign(S.card(p), r.card); delete p.cardDirty; P.save();
    return 'server';
  };
  // После входа: карточка с сервера главнее; если там пусто — отправляем ту, что заполнена здесь.
  S.pull = async function () {
    if (!FC.Account.me()) return;
    const p = FC.Profile.cur();
    checkRank(p);
    try {
      const r = await api('GET', '/api/me', null, true);
      if (p !== FC.Profile.cur()) return;
      if (p.cardDirty && p.cardDirty === p.acc?.login) await S.saveCard({});
      else if (r.card) { delete p.cardDirty; p.card = Object.assign(S.card(p), r.card); FC.Profile.save(); } else if (p.card) await S.saveCard({});
      S.flushRate();
    } catch (e) { /* без сети — в следующий раз */ }
  };

  S.editorHtml = function (p) {
    const c = S.card(p), me = FC.Account.me();
    const opts = (list, v) => list.map(([id, name]) => `<option value="${id}"${id === v ? ' selected' : ''}>${esc(name)}</option>`).join('');
    return `<div class="ml-card-edit">
      <div class="ml-card-top"><span id="pcAva">${S.ava(c.avatar, 64)}</span><div style="flex:1"><label>Имя<br><input type="text" id="pcName" maxlength="24" value="${esc(p.name)}"></label>
        <small class="note">${me ? 'Аккаунт: ' + esc(me.login) + ' — карточку видят в топе и в дебютах' : 'Без аккаунта карточка видна только на этом устройстве'}</small></div></div>
      <div class="act-row"><input hidden type="file" id="pcFile" accept="image/jpeg,image/png,image/webp,image/gif,image/avif"><button type="button" id="pcUpload">Загрузить из галереи</button><button type="button" id="pcRemove">Убрать фото</button></div>
      <small class="note">Фото обрезается по центру до квадрата. Аватар видят соперники.</small>
      <div class="ml-frame-head"><b>Рамки аватара</b><small id="pcCount"></small></div>
      <div id="pcFrames" class="ml-frames"></div>
      <small id="pcFrameNote" class="note" role="status">Рамка видна рядом со счётом. Нажмите на закрытую рамку, чтобы примерить.</small>
      <div class="ml-row"><label>Страна<br><select id="pcCountry">${opts(S.COUNTRIES, c.country)}</select></label><label>Любимая позиция<br><select id="pcRole">${opts(S.ROLES, c.role)}</select></label></div>
      <label>Клуб или команда<br><input type="text" id="pcClub" maxlength="24" value="${esc(c.club)}"></label>
      <label>О себе<br><textarea id="pcAbout" maxlength="160" rows="2">${esc(c.about)}</textarea></label>
      <div class="act-row"><button class="primary" id="pcSave">Сохранить профиль</button><span id="pcMsg" class="note" role="status"></span></div>
    </div>`;
  };
  S.bindEditor = function (root, p, done) {
    const c = S.card(p);
    let { id, jpeg } = unpack(c.avatar);
    const file = $('pcFile'), grid = $('pcFrames'), preview = $('pcAva'), save = $('pcSave'), msg = $('pcMsg');
    const render = () => {
      if (!grid.isConnected) return;
      if (!frames.some(f => f[0] === id && f[3](p))) id = 'plain';
      c.avatar = pack(id, jpeg);
      preview.innerHTML = S.ava(c.avatar, 64);
      $('pcRemove').disabled = !jpeg;
      $('pcCount').textContent = 'Открыто ' + frames.filter(f => f[3](p)).length + ' из ' + frames.length;
      grid.innerHTML = frames.map(([key, name, need, ok]) =>
        `<button type="button" data-frame="${key}" aria-pressed="${key === id}" class="${ok(p) ? '' : 'locked'}">${S.ava(pack(key, jpeg), 58)}<b>${name}</b><small>${ok(p) ? (key === id ? '✓ Выбрано' : 'Доступно') : '🔒 ' + need}</small></button>`).join('');
    };
    render();
    if (FC.Account.me()) checkRank(p).then(render);
    grid.onclick = e => {
      const b = e.target.closest('[data-frame]'); if (!b) return;
      const [key, name, need, ok] = frames.find(f => f[0] === b.dataset.frame);
      if (ok(p)) { id = key; render(); $('pcFrameNote').textContent = 'Выбрано — ' + name; }
      else {
        preview.innerHTML = S.ava(pack(key, jpeg), 64);
        $('pcFrameNote').textContent = 'Примерка «' + name + '». Нужно ' + need + '. Сохранится выбранная рамка.';
      }
    };
    $('pcUpload').onclick = () => file.click();
    $('pcRemove').onclick = () => { jpeg = ''; render(); };
    file.onchange = async () => {
      const photo = file.files[0]; if (!photo) return;
      file.value = ''; save.disabled = true; file.disabled = true; msg.textContent = 'Подготовка фото…';
      try { jpeg = await squarePhoto(photo); render(); msg.textContent = 'Фото готово. Сохраните профиль.'; }
      catch (err) { msg.textContent = err.name === 'Error' ? err.message : 'Не удалось прочитать фото. Попробуйте JPG или PNG.'; }
      finally { save.disabled = false; file.disabled = false; }
    };
    save.onclick = async () => {
      render(); $('pcFrameNote').textContent = 'Рамка видна рядом со счётом.';
      p.name = ($('pcName').value || 'Игрок').trim().slice(0, 24) || 'Игрок';
      Object.assign(c, { country: $('pcCountry').value, role: $('pcRole').value, club: $('pcClub').value.trim().slice(0, 24), about: $('pcAbout').value.trim().slice(0, 160) });
      FC.Profile.save(); FC.Profile.pushOnline(p);
      $('pcMsg').textContent = 'Сохраняю…';
      try { $('pcMsg').textContent = (await S.saveCard(c)) === 'server' ? 'Сохранено' : 'Сохранено на этом устройстве'; } catch (e) { msg.textContent = 'Сохранено на устройстве. ' + e.message; }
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
      checkRank(p);
    } catch (e) { /* повторим позже */ } finally { flushing = false; }
  };

  S.renderTop = async function (el) {
    el.innerHTML = '<h3 style="margin:0 0 6px">🏆 Топ игроков</h3><div data-top-body><p class="note">Загрузка…</p></div>';
    const body = el.querySelector('[data-top-body]'), me = FC.Account.me(), mine = me && me.login;
    try {
      const rows = await api('GET', '/api/top');
      recordRank(FC.Profile.cur(), mine, rows);
      if (!body.isConnected) return;
      body.innerHTML = (rows.length ? `<table class="lb ml-top"><tr><th>#</th><th>Игрок</th><th>Рейтинг</th><th>Матчи</th><th>В/Н/П</th></tr>${rows.map((r, i) =>
        `<tr class="${r.login === mine ? 'me' : ''}" data-player="${esc(r.login)}" tabindex="0"><td>${i + 1}</td><td class="ml-who">${S.ava(r.avatar, 26)} <b>${esc(r.login)}</b> ${tag(r)}</td><td><b>${r.elo}</b></td><td>${r.games || 0}</td><td>${r.wins || 0}/${r.draws || 0}/${r.losses || 0}</td></tr>`).join('')}</table>`
        : '<p class="note">Пока в топе никого нет.</p>') +
        (mine ? '' : '<p class="note">Чтобы попасть в топ, войдите в аккаунт: меню → «Вход и регистрация». Рейтинг один на все режимы.</p>');
      body.querySelectorAll('[data-player]').forEach((tr) => { tr.onclick = () => S.showPlayer(tr.dataset.player); tr.onkeydown = (e) => { if (e.key === 'Enter') S.showPlayer(tr.dataset.player); }; });
    } catch (e) { if (body.isConnected) body.innerHTML = `<p class="note">Не удалось загрузить топ: ${esc(e.message)}</p>`; }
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
        ${u.about ? `<p>${esc(u.about)}</p>` : ''}<h3 style="margin:10px 0 4px">Партии</h3><div id="plGames"><p class="note">Загрузка…</p></div>`;
      gameRows($('plGames'), () => api('GET', '/api/games?login=' + encodeURIComponent(u.login)), 'Записей пока нет: партии появляются, когда игрок доигрывает матч, войдя в аккаунт.');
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
      <div class="tabs">${[['base', 'Базовые'], ['new', 'Новые'], ['top', 'Популярные']].map(([k, n]) => `<button data-ds="${k}" class="${o.sort === k ? 'on' : ''}">${n}</button>`).join('')}</div>
      <button class="primary" id="dbPublish">＋ Поделиться своим</button></div>
      <div id="dbList"><p class="note">Загрузка…</p></div>`;
    el.querySelectorAll('[data-dm]').forEach((b) => (b.onclick = () => S.renderDebuts(el, { mode: b.dataset.dm })));
    el.querySelectorAll('[data-ds]').forEach((b) => (b.onclick = () => S.renderDebuts(el, { sort: b.dataset.ds })));
    $('dbPublish').onclick = () => publishForm(el);
    const list = $('dbList');
    if (o.sort === 'base') {
      list.innerHTML = '<p class="note">Базовые дебюты есть у всех и подходят к любому формату и расстановке. В начале матча и после гола они уже в разделе «Комбинация» — нажмите ▶, и первый ход сыграется по заготовке.</p>' +
        FC.Debuts.BASIC.map((d) => `<div class="ml-debut ml-debut-base"><span class="ml-base-icon" aria-hidden="true">${d.own ? '⚽' : '🛡'}</span><span><b>${esc(d.name)}</b><small>${d.own ? 'разыгрываете мяч вы' : 'мяч у соперника'} · любой формат</small><span class="ml-about">${esc(d.desc)}</span></span></div>`).join('');
      return;
    }
    try {
      const r = await api('GET', '/api/debuts?sort=' + o.sort + (o.mode ? '&mode=' + o.mode : ''));
      if (!list.isConnected) return;
      list.innerHTML = r.list.length ? r.list.map((d) => `<button class="ml-debut" data-did="${d.id}">${S.ava(d.avatar, 34)}<span><b>${esc(d.name)}</b>
        <small>${modeName(d.mode)} · ${esc(d.formation)} · ${esc(d.login)} ${S.og(d)} · ${when(d.t)}</small>${d.about ? `<span class="ml-about">${esc(d.about)}</span>` : ''}</span>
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
        const r = await api('POST', '/api/debut', { name: $('dbName').value.trim() || d.name, about: $('dbAbout').value.trim(), mode, formation, data: { phases: d.phases, own: d.own, W: d.W } }, true);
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
      anim: { from: { x: Array.from(a.from.x), y: Array.from(a.from.y) }, to: { x: Array.from(a.to.x), y: Array.from(a.to.y) }, ball: (a.ball || []).map((k) => pick(k, ['t', 'x', 'y', 'att', 'touch', 'loft', 'high', 'bowX', 'bowY'])) },
      events: (lt.events || []).filter((e) => e.type !== 'call').slice(0, 12).map((e) => ({ type: String(e.type), text: String(e.text).slice(0, 200) })),
      goalFor: lt.goalFor
    };
  }
  function castInfo(UI) {
    const m = UI.match, c = UI.curCfg || m.cfg || {}, me = FC.Profile.cur().name;
    const lvl = FC.LEVELS[c.level], foe = m.duel ? 'Соперник' : 'ИИ «' + (lvl ? lvl.name : 'ИИ') + '»';
    const names = m.userTeam === 1 ? [foe, me] : [me, foe];
    return { cfg: pick(c, ['mode', 'rules', 'formation', 'oppFormation', 'level', 'stage']), names, maxTurns: m.maxTurns, W: m.m.W };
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
    if (!m || m.puzzle || m.lesson || !castable() || !FC.Friends || !FC.Friends.isUid(p.uid) || cast.fails >= 3) return;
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
    try { S.shareBrilliant(m, UI.turnLog[UI.turnLog.length - 1]); } catch (e) { /* витрина не мешает матчу */ }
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
  // Ход из чужой записи: только числа нужной длины и короткие тексты.
  function replayPositions(t,u,e) {
    const progress=t.fx.map((_,i)=>{
      const relay=t.ball.find(k=>k.touch===i);
      return relay ? Math.min(1,u/Math.max(.01,relay.t)) : e;
    });
    return [t.fx.map((x,i)=>x+(t.tx[i]-x)*progress[i]),t.fy.map((y,i)=>y+(t.ty[i]-y)*progress[i])];
  }
  function takeTurn(n, lt) {
    const arr = (a) => (Array.isArray(a) && a.length === n ? a.map(num) : null);
    const a = lt && lt.anim, fx = a && a.from && arr(a.from.x), fy = a && a.from && arr(a.from.y), tx = a && a.to && arr(a.to.x), ty = a && a.to && arr(a.to.y);
    if (!fx || !fy || !tx || !ty) return null;
    const ball = (Array.isArray(a.ball) ? a.ball : []).slice(0, 20).map((k) => ({ t: Math.max(0, Math.min(1, num(k && k.t))), x: num(k && k.x), y: num(k && k.y), touch: Number.isInteger(k?.touch) && k.touch>=0 && k.touch<n ? k.touch : null, att: Number.isInteger(k && k.att) && k.att >= 0 && k.att < n ? k.att : null, loft: !!(k && k.loft), high: !!(k && k.high), bowX:num(k?.bowX), bowY:num(k?.bowY) }));
    const h = lt.h || {}, score = Array.isArray(h.score) ? [num(h.score[0]), num(h.score[1])] : null;
    const marks = Array.isArray(lt.marks) ? lt.marks.slice(0,n).filter(a=>Array.isArray(a) && Number.isInteger(a[0]) && a[0]>=0 && a[0]<n && (a[1]===1 || a[1]===2)) : [];
    return { fx, fy, tx, ty, ball, marks, score, minute: num(h.minute), events: (Array.isArray(lt.events) ? lt.events : []).slice(0, 12).map((e) => String(e && e.text || '').slice(0, 200)) };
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
      match = FC.Engine.createMatch(cfg); match.m = FC.modeWithW(cfg.mode, +x.W); info = x; have = 0; queue = []; last = null;
      R = new FC.Renderer($('wPitch')); R.walls = cfg.rules === 'street' || (cfg.rules === 'cup' && cfg.mode === '5v5'); R.setMode(match.m);
      $('wNames').textContent = (x.names || []).map((s) => String(s).slice(0, 30)).join(' — ');
      return true;
    };
    const take = (lt) => takeTurn(match.players.length, lt);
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
        return { x: p0[0] + (p1[0] - p0[0]) * v + (k1.bowX||0)*4*v*(1-v), y: p0[1] + (p1[1] - p0[1]) * v + (k1.bowY||0)*4*v*(1-v), lift: k1.loft ? 4 * FC.flightHeight(len,k1.high,p0[1],p1[1]) * v * (1 - v) : 0 };
      }
      const p = at(kf[kf.length - 1]); return { x: p[0], y: p[1], lift: 0 };
    };
    const draw = (now) => {
      if (stop || !w.box.isConnected) return;
      requestAnimationFrame(draw);
      if (!R || !match) return;
      if (!anim && queue.length) { anim = { t: queue.shift(), t0: now }; }
      const cur = anim ? anim.t : last; if (!cur) { R.begin(); R.drawPitch(); return; }
      const u = anim ? Math.min(1, (now - anim.t0) / (1300*FC.relayScale(cur.ball))) : 1, e = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
      const [px,py]=replayPositions(cur,u,e);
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

  // ------------------------------------------------------------ гениальные ходы игроков (витрина на главной)
  const r2 = (v) => Math.round(v * 100) / 100;
  // Ход с оценкой «!!» вошедшего игрока уходит на главную — один за матч. Не из тренировки, задач,
  // матчей с откатами и не авто-ходы: там «!!» мог подсказать сам ИИ.
  S.shareBrilliant = function (m, lt) {
    const A = FC.Account, st = FC.Profile.settings();
    if (st.brill === false || !A || !A.on() || !A.me() || !m || m.puzzle || m.lesson || m.train || m.undos || m.brillShared || !lt || !lt.eval || !lt.anim || /^⏩/.test(lt.desc || '')) return;
    let u = -1, desc = '';
    if (Array.isArray(lt.eval.items)) { const it = lt.eval.items.find((x) => x.ev && x.ev.cls === 'brilliant'); if (it) { u = it.i; desc = it.ev.desc || ''; } }
    else if (lt.eval.cls === 'brilliant') { u = m.userIdx; desc = lt.desc || ''; }
    if (u < 0 || !m.players[u]) return;
    m.brillShared = true;
    const a = lt.anim, arr = (v) => Array.from(v, r2);
    const data = {
      u, desc: String(desc).slice(0, 160), rules: m.rules, minute: lt.before ? lt.before.minute : 0, score: m.score.slice(), team: m.players[u].team, W: m.m.W,
      vs: m.duel ? 'против игрока' : 'против ИИ «' + ((m.lvl && m.lvl.name) || 'ИИ') + '»',
      pl: m.players.map((p) => [p.team, p.num, p.role]),
      anim: { from: { x: arr(a.from.x), y: arr(a.from.y) }, to: { x: arr(a.to.x), y: arr(a.to.y) }, ball: (a.ball || []).slice(0, 20).map((k) => Object.assign(pick(k, ['att', 'touch', 'loft', 'high', 'bowX', 'bowY']), { t: r2(k.t || 0), x: r2(k.x || 0), y: r2(k.y || 0) })) }
    };
    api('POST', '/api/brilliant', { mode: m.cfg.mode, data }, true).then(() => { S.brill = null; if (FC.UI.toast) FC.UI.toast('💎 Гениальный ход! Теперь его видят все на главной'); }).catch(() => { /* без сети — не страшно */ });
  };
  const kfBall = (kf, u, px, py) => {
    if (!kf || !kf.length) return null;
    const at = (k) => (k.att != null && px[k.att] != null ? [px[k.att], py[k.att]] : [k.x, k.y]);
    if (u <= kf[0].t) { const p = at(kf[0]); return { x: p[0], y: p[1], lift: 0 }; }
    for (let i = 1; i < kf.length; i++) if (u <= kf[i].t) {
      const k0 = kf[i - 1], k1 = kf[i], p0 = at(k0), p1 = at(k1), v = (u - k0.t) / Math.max(1e-6, k1.t - k0.t), len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
      return { x: p0[0] + (p1[0] - p0[0]) * v + (k1.bowX||0)*4*v*(1-v), y: p0[1] + (p1[1] - p0[1]) * v + (k1.bowY||0)*4*v*(1-v), lift: k1.loft ? 4 * FC.flightHeight(len,k1.high,p0[1],p1[1]) * v * (1 - v) : 0 };
    }
    const p = at(kf[kf.length - 1]); return { x: p[0], y: p[1], lift: 0 };
  };
  // Проверка чужих данных перед показом: только числа нужной длины.
  function brillOf(r) {
    const d = r && r.data, mode = FC.MODES[r && r.mode] && FC.modeWithW(r.mode, d ? num(d.W) : 0), n = d && Array.isArray(d.pl) ? d.pl.length : 0;
    const arr = (a) => (Array.isArray(a) && a.length === n ? a.map(num) : null), a = d && d.anim;
    if (!mode || !n || !a || !a.from || !a.to) return null;
    const fx = arr(a.from.x), fy = arr(a.from.y), tx = arr(a.to.x), ty = arr(a.to.y);
    if (!fx || !fy || !tx || !ty || !Number.isInteger(d.u) || d.u < 0 || d.u >= n) return null;
    const pl = d.pl.map((p) => ({ team: p && p[0] === 1 ? 1 : 0, num: Math.max(0, Math.min(99, Math.round(num(p && p[1])))), role: FC.ROLES[p && p[2]] ? p[2] : 'CM', down: 0 }));
    const ball = (Array.isArray(a.ball) ? a.ball : []).slice(0, 20).map((k) => ({ t: Math.max(0, Math.min(1, num(k && k.t))), x: num(k && k.x), y: num(k && k.y), touch: Number.isInteger(k?.touch) && k.touch>=0 && k.touch<n ? k.touch : null, att: Number.isInteger(k && k.att) && k.att >= 0 && k.att < n ? k.att : null, loft: !!(k && k.loft), high: !!(k && k.high), bowX:num(k?.bowX), bowY:num(k?.bowY) }));
    return { id: r.id, mode, rules: String(d.rules || ''), pl, u: d.u, fx, fy, tx, ty, ball, desc: String(d.desc || '').slice(0, 160), vs: String(d.vs || '').slice(0, 60), minute: Math.round(num(d.minute)),
      login: String(r.login || '').slice(0, 24), elo: Math.round(num(r.elo)), avatar: r.avatar, country: r.country, og: r.og, t: num(r.t) };
  }
  S.showcase = function (box) {
    box.innerHTML = `<div class="ml-caption"><strong><span class="ml-gem" aria-hidden="true">!!</span> Гениальные ходы · 48 часов</strong><button id="mlPause">Пауза</button></div>
      <div class="ml-bril-pitch"><canvas id="brilPitch" aria-label="Повтор гениального хода"></canvas></div>
      <div class="ml-bril-prog" aria-hidden="true"><i id="brilProg"></i></div>
      <div id="brilWho" class="ml-bril-who"></div>
      <p id="mlCopy" aria-live="polite"></p>
      <div class="ml-bril-nav"><button id="brilPrev" aria-label="Предыдущий ход">←</button><span id="brilN"></span><button id="brilNext" aria-label="Следующий ход">→</button></div>`;
    const R = new FC.Renderer($('brilPitch')), still = matchMedia('(prefers-reduced-motion: reduce)');
    let list = [], idx = 0, t0 = performance.now(), paused = false, mode = null, width = 0, fetched = 0;
    const HOLD = 900, MOVE = 1900, END = 1700, CYCLE = HOLD + MOVE + END;
    const cur = () => list[idx];
    const paint = () => {
      const b = cur();
      $('brilN').textContent = list.length ? idx + 1 + ' / ' + list.length : '';
      $('brilPrev').disabled = $('brilNext').disabled = list.length < 2;
      $('mlPause').hidden = !list.length || still.matches; $('mlPause').textContent = paused ? 'Смотреть' : 'Пауза';
      if (!b) {
        $('brilWho').innerHTML = '';
        $('mlCopy').textContent = 'Здесь появляются ходы с оценкой «!! Гениальный ход» за последние 48 часов. Войдите в аккаунт и сыграйте такой ход в матче — его увидят все, кто откроет игру.';
        return;
      }
      $('brilWho').innerHTML = `${S.ava(b.avatar, 30)}<span><span class="ml-who-line"><b>${esc(b.login)}</b> ${S.og(b)} ${b.country ? `<span class="ml-cc">${esc(b.country)}</span>` : ''}</span><small>Рейтинг ${b.elo} · ${esc(b.vs)} · ${b.minute}' · ${ago(b.t)}</small></span>`;
      $('mlCopy').innerHTML = '<b class="ml-bril-tag">!! Гениальный ход</b> №' + b.pl[b.u].num + (b.desc ? ': ' + esc(b.desc) : '');
    };
    // смена хода — с коротким проявлением поля (css/look.css)
    const show = (i) => {
      if (!list.length) return; idx = (i + list.length) % list.length; t0 = performance.now(); paint();
      const box2 = R.cv.parentElement; box2.classList.remove('swap'); void box2.offsetWidth; box2.classList.add('swap');
    };
    $('brilPrev').onclick = () => show(idx - 1);
    $('brilNext').onclick = () => show(idx + 1);
    $('mlPause').onclick = () => { paused = !paused; if (!paused) t0 = performance.now(); paint(); };
    const load = async () => {
      fetched = Date.now();
      try { const r = await api('GET', '/api/brilliant?h=48'); list = (r.list || []).map(brillOf).filter(Boolean); } catch (e) { list = []; }
      idx = 0; t0 = performance.now(); paint();
    };
    const frame = (now) => {
      requestAnimationFrame(frame);
      if (!box.isConnected || box.offsetParent === null || document.hidden) return;
      if (Date.now() - fetched > 180000) load();
      const host = R.cv.parentElement, w = Math.round(host.getBoundingClientRect().width), b = cur();
      const m = b ? b.mode : FC.MODES['5v5'];
      if (w !== width || m !== mode) { width = w; mode = m; R.walls = !!b && (b.rules === 'street' || b.rules === 'cup'); R.setMode(m); }
      R.begin(); R.drawPitch();
      const prog = $('brilProg');
      if (!b) { if (prog) prog.style.transform = 'scaleX(0)'; return; }
      let k = paused || still.matches ? CYCLE - 1 : now - t0;
      if (k >= CYCLE) { if (list.length > 1) { show(idx + 1); return; } t0 = now; k = 0; }
      if (prog) prog.style.transform = 'scaleX(' + (k / CYCLE).toFixed(4) + ')';
      const u = Math.max(0, Math.min(1, (k - HOLD) / MOVE)), e = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
      const [px,py]=replayPositions(b,u,e);
      // след автора хода: куда он уже пробежал
      if (e > 0.02 && Math.hypot(px[b.u] - b.fx[b.u], py[b.u] - b.fy[b.u]) > 0.4) R.arrow(b.fx[b.u], b.fy[b.u], px[b.u], py[b.u], 'rgba(204,248,117,0.85)', { width: 3, dash: [6, 5], alpha: 0.9 });
      b.pl.forEach((p, i) => R.player(p, px[i], py[i], { labels: false, alpha: i === b.u || p.team !== b.pl[b.u].team ? 1 : 0.75, sel: i === b.u }));
      if (u>0 && u<1) FC.Presentation.replayMarks(R,[[b.u,2]],u,px,py);
      else R.label('!!', R.X(px[b.u]), R.Y(py[b.u]) - R.pr - 12, { size: 14, color: '#1baca6', bold: true });
      const ball = kfBall(b.ball, u, px, py); if (ball) R.ball(ball.x, ball.y, ball.lift);
    };
    paint(); load(); requestAnimationFrame(frame);
  };

  // ------------------------------------------------------------ записи партий: партии топа и «жаркие» партии
  const ago = (t) => { const h = Math.floor((Date.now() - t) / 3600000); return h < 1 ? 'только что' : h < 24 ? h + ' ч назад' : when(t); };
  // Гениальных ходов за матч у обеих команд (оценки соперника есть в матчах с людьми).
  const brillIn = (ev) => !ev ? 0 : Array.isArray(ev.items) ? ev.items.filter((x) => x.ev && x.ev.cls === 'brilliant').length : ev.cls === 'brilliant' ? 1 : 0;
  S.brillCount = (log) => (log || []).reduce((s, lt) => s + brillIn(lt.eval) + brillIn(lt.foe && lt.foe.eval), 0);
  // После доигранного матча запись уходит на сервер: в ней видны только перемещения, события и отметки ! и !!, без приказов и подробного разбора.
  S.uploadGame = function (UI) {
    const A = FC.Account, m = UI.match, st = FC.Profile.settings(), log = UI.turnLog || [];
    if (st.games === false || !A || !A.on() || !A.me() || !m || !m.over || m.puzzle || m.lesson || m.train || m.undos || log.length < 6) return;
    const info = castInfo(UI), turns = log.map((lt, k) => Object.assign(slimTurn(lt), { h: histAt(m, k), marks: FC.Presentation.highlights(lt,m.userIdx) }));
    api('POST', '/api/game', { mode: m.cfg.mode, rules: m.rules, vs: info.names[1 - m.userTeam], side: m.userTeam, score: m.score.slice(), brill: S.brillCount(log), data: Object.assign(info, { turns }) }, true).catch(() => { /* без сети — не страшно */ });
  };
  const gameLine = (g) => `<button class="ml-game" data-game="${g.id}">${S.ava(g.avatar, 30)}<span><b>${esc(g.login)}</b> ${S.og(g)} <small>${g.elo}</small><small>${modeName(g.mode)} · против ${esc(g.vs || 'соперника')} · ${g.turns} ходов · ${ago(g.t)}</small></span>
    <span class="ml-game-score"><b>${esc(g.side === 1 ? String(g.score).split(':').reverse().join(':') : g.score)}</b>${g.brill ? `<small>💎 ${g.brill}</small>` : ''}</span></button>`;
  async function gameRows(el, load, empty) {
    try {
      const r = await load();
      if (!el.isConnected) return;
      el.innerHTML = r.list.length ? r.list.map(gameLine).join('') : `<p class="note">${esc(empty)}</p>`;
      el.querySelectorAll('[data-game]').forEach((b) => (b.onclick = () => S.playGame(+b.dataset.game)));
    } catch (e) { if (el.isConnected) el.innerHTML = e.code === 404 ? `<p class="note ml-soon">⏳ ${esc(e.message)}</p>` : `<p class="note">Не удалось загрузить: ${esc(e.message)}</p>`; }
  }
  S.renderGames = function (el, tab) {
    const o = S.gOpt = tab || S.gOpt || 'hot';
    el.innerHTML = `<div class="ml-bar"><div class="tabs"><button data-gt="hot" class="${o === 'hot' ? 'on' : ''}">🔥 Жаркие партии</button><button data-gt="top" class="${o === 'top' ? 'on' : ''}">🏆 Лучшие игроки</button></div></div><div id="gList"><p class="note">Загрузка…</p></div>`;
    el.querySelectorAll('[data-gt]').forEach((b) => (b.onclick = () => S.renderGames(el, b.dataset.gt)));
    const list = $('gList');
    if (o === 'hot') {
      list.insertAdjacentHTML('beforebegin', '<p class="note">Партии, где на обе команды сыграно 10 и больше гениальных ходов «!!». Самые насыщенные — сверху.</p>');
      gameRows(list, () => api('GET', '/api/hot'), 'Пока таких партий нет. Сыграйте матч с 10 гениальными ходами на двоих — он появится здесь.');
    } else {
      list.insertAdjacentHTML('beforebegin', '<p class="note">Нажмите на игрока — откроются его последние партии.</p>');
      S.renderTop(list);
    }
  };
  // Просмотр записанной партии: ход за ходом, с паузой на голах.
  S.playGame = async function (id) {
    const w = modal('<p class="note">Загрузка партии…</p>', () => { stop = true; });
    w.box.classList.add('ml-watch');
    let stop = false, g;
    try { g = (await api('GET', '/api/game?id=' + id)).game; } catch (e) { const n = w.box.querySelector('.note'); if (n) n.textContent = e.message; return; }
    const cfg = cleanCfg(g.data && g.data.cfg);
    if (!cfg || !w.box.isConnected) return;
    const match = FC.Engine.createMatch(cfg), n = match.players.length;
    match.m = FC.modeWithW(cfg.mode, +g.data.W); // старые записи — на поле той ширины, где их сыграли
    const turns = (Array.isArray(g.data.turns) ? g.data.turns : []).map((lt) => takeTurn(n, lt)).filter(Boolean);
    const names = (Array.isArray(g.data.names) ? g.data.names : []).map((s) => String(s).slice(0, 30));
    w.box.querySelector('.note').outerHTML = `<h3 class="ml-game-title" style="margin:0 0 4px"><span>▶ ${esc(names.join(' — ') || g.login)}</span><button id="gLink" class="ghost" title="Скопировать ссылку на эту партию">🔗 Ссылка</button></h3>
      <div class="ml-watch-head"><span>${esc(g.login)} ${S.og(g)} · ${modeName(g.mode)}${g.brill ? ' · 💎 ' + g.brill : ''}</span><b id="gScore">0 : 0</b><span id="gInfo" class="note"></span></div>
      <div class="ml-watch-pitch"><canvas id="gPitch"></canvas></div><p id="gEvent" class="note" aria-live="polite"></p>
      <div class="ml-bril-nav"><button id="gPrev" aria-label="Ход назад">◀</button><button id="gPlay" class="primary">⏸ Пауза</button><button id="gNext" aria-label="Ход вперёд">▶</button><button id="gSpeed" title="Скорость">1×</button></div>`;
    const R = new FC.Renderer($('gPitch')); R.walls = cfg.rules === 'street' || (cfg.rules === 'cup' && cfg.mode === '5v5'); R.setMode(match.m);
    $('gLink').onclick = async () => {
      const url = (location.protocol === 'file:' ? 'https://lime-note.github.io/shah-i-gol/' : location.origin + location.pathname) + '#game=' + id;
      try { await navigator.clipboard.writeText(url); $('gLink').textContent = '✓ Скопировано'; } catch (e) { G.prompt('Ссылка на партию:', url); }
    };
    let k = 0, t0 = performance.now(), playing = true, speed = 1, hold = 0;
    const PAUSE = 450, GOAL = 1600;
    const info = () => {
      const t = turns[k]; if (!t) return;
      if (t.score) $('gScore').textContent = t.score[0] + ' : ' + t.score[1];
      $('gInfo').textContent = 'ход ' + (k + 1) + ' из ' + turns.length + (t.minute ? ' · ' + t.minute + "'" : '');
      $('gEvent').textContent = t.events.find((s) => /гол|Гол|ГОЛ/.test(s)) || t.events[0] || '';
      $('gPlay').textContent = playing ? '⏸ Пауза' : '▶ Смотреть';
    };
    const go = (i) => { k = Math.max(0, Math.min(turns.length - 1, i)); t0 = performance.now(); hold = 0; info(); };
    $('gPrev').onclick = () => { playing = false; go(k - 1); };
    $('gNext').onclick = () => { playing = false; go(k + 1); };
    $('gPlay').onclick = () => { playing = !playing; if (playing && k >= turns.length - 1) go(0); else { t0 = performance.now(); info(); } };
    $('gSpeed').onclick = () => { speed = speed === 1 ? 2 : speed === 2 ? 0.5 : 1; $('gSpeed').textContent = (speed === 0.5 ? '½' : speed) + '×'; };
    const frame = (now) => {
      if (stop || !w.box.isConnected) return;
      requestAnimationFrame(frame);
      const t = turns[k]; R.begin(); R.drawPitch(); if (!t) return;
      const MOVE = 1300*FC.relayScale(t.ball);
      const goal = t.events.some((s) => /^ГОЛ/.test(s));
      const u = playing ? Math.min(1, (now - t0) * speed / MOVE) : 1, e = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
      const [px,py]=replayPositions(t,u,e);
      match.players.forEach((p, i) => R.player(p, px[i], py[i], { labels: false }));
      FC.Presentation.replayMarks(R,t.marks,u,px,py);
      const b = kfBall(t.ball, u, px, py); if (b) R.ball(b.x, b.y, b.lift);
      if (goal && u >= 1) R.label('ГОЛ!', R.X(match.m.L / 2), R.Y(match.m.W * 0.18), { size: 26, color: '#ffd166', bold: true });
      // после гола — пауза подольше, чтобы его было видно
      if (playing && u >= 1 && (now - t0) * speed >= MOVE + (goal ? GOAL : PAUSE)) {
        if (k < turns.length - 1) go(k + 1); else { playing = false; info(); }
      }
    };
    info(); requestAnimationFrame(frame);
  };

  // ------------------------------------------------------------ подбор соперника
  S.QUICK = 'Формат: 5×5, турнирные правила, часы 5+5';
  S.findMatch = function (found) {
    const A = FC.Account;
    if (!A || !A.on() || typeof WebSocket === 'undefined') { modal('<h3 style="margin:0 0 6px">🔎 Подбор соперника</h3><p>Для поиска нужен интернет и сервер игры. Пока можно сыграть с другом по ссылке или с ИИ.</p>'); return; }
    const card = FC.Friends.card(), me = A.me();
    let done = false, n = 0, span = 100, t0 = Date.now(), tick = 0, ws = null;
    const w = modal(`<h3 style="margin:0 0 6px">🔎 Ищем соперника</h3>
      <p class="ml-find"><span class="ml-spin" aria-hidden="true"></span><b id="mmState" role="status">Подключаемся…</b></p>
      <p class="note" id="mmInfo"></p>
      <p class="note">${S.QUICK}${me ? ', на рейтинг' : ''}. ${me ? '' : 'Вы не вошли в аккаунт: на рейтинг сыграете только с таким же гостем.'}</p>
      <div class="act-row"><button id="mmCancel">Отменить поиск</button></div>`, () => { done = true; clearInterval(tick); try { ws && ws.close(1000); } catch (e) { /* закрыт */ } });
    const paint = () => {
      if (done || !$('mmState')) return;
      const sec = Math.round((Date.now() - t0) / 1000);
      $('mmState').textContent = 'Ищем… ' + sec + ' с';
      $('mmInfo').textContent = 'Ваш рейтинг ' + card.elo + ' · подходит соперник от ' + Math.max(100, card.elo - span) + ' до ' + (card.elo + span) + (n ? ' · в поиске сейчас: ' + n : '') + (n === 1 ? '. Пока только вы — подождите или позовите друзей' : '');
    };
    $('mmCancel').onclick = w.close;
    try { ws = new WebSocket(wsUrl('/match')); } catch (e) { $('mmState').textContent = 'Не удалось подключиться к серверу'; return; }
    ws.onopen = () => { t0 = Date.now(); ws.send(JSON.stringify({ t: 'join', elo: card.elo, name: card.name, uid: card.uid, token: me ? me.token : undefined })); paint(); tick = setInterval(paint, 1000); };
    ws.onmessage = (ev) => {
      let x; try { x = JSON.parse(ev.data); } catch (e) { return; }
      if (x.t === 'wait') { n = Math.max(0, Math.round(num(x.n))); span = Math.max(100, Math.round(num(x.span))); paint(); }
      if (x.t === 'match' && !done && typeof x.room === 'string') {
        done = true; clearInterval(tick);
        const foe = { name: String((x.foe && x.foe.name) || 'Соперник').slice(0, 24), elo: Math.round(num(x.foe && x.foe.elo)) };
        FC.UI.notice?.('match', 'Соперник найден — ' + foe.name);
        $('mmState').textContent = 'Соперник найден: ' + foe.name + ' (рейтинг ' + foe.elo + ')';
        setTimeout(() => { w.close(); found({ room: x.room, role: x.role === 'host' ? 'host' : 'guest', foe }); }, 900);
      }
    };
    ws.onclose = () => { if (!done && $('mmState')) { clearInterval(tick); $('mmState').textContent = 'Связь с сервером прервалась. Попробуйте ещё раз'; } };
  };

  // После запуска игры (профиль уже загружен): трансляция по умолчанию включена, карточка — с сервера.
  if (typeof document !== 'undefined') setTimeout(() => {
    try { const st = FC.Profile.settings(); if (st.cast === undefined) st.cast = true; if (st.brill === undefined) st.brill = true; if (st.games === undefined) st.games = true; } catch (e) { return; }
    S.pull();
  }, 1500);
})(typeof window !== 'undefined' ? window : globalThis);

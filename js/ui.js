/* MatchLab — интерфейс: экраны, управление стрелками, панели анализа, анимация. */
(function (G) {
  'use strict';
  const FC = G.FC, M = FC.M, Model = FC.Model;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const UI = FC.UI = { state: 'menu', dirty: true, plan: null, hover: -1, backStack: [], history: [], screen: null };

  const SPEED = { slow: 1500, normal: 950, fast: 550 };
  const PASS_ONLY = { throw: 1, goalkick: 1, gk: 1, corner: 1, kick: 1 };
  const RESTART_NAMES = { throw: 'Аут', goalkick: 'Удар от ворот', gk: 'Мяч у вратаря', corner: 'Угловой', kick: 'Начальный удар', free: 'Штрафной' };
  const SCREENS = ['menu', 'setup', 'review', 'profile', 'settings', 'help', 'pause', 'games', 'duel', 'report', 'matches', 'friends', 'account', 'debuts', 'news'];

  // ============================================================ init & screens
  let quick;
  UI.init = function () {
    FC.Profile.load();
    const st = FC.Profile.settings();
    UI.cfg = Object.assign({ mode: '11v11', rules: 'fifa', length: 'normal', formation: '4-3-3', userSlot: 6, control: 'team', idle: 'auto', level: 'oracle', oppStyle:'adaptive', scenario:'match' }, st.lastCfg || {});
    if (!FC.FORMATIONS[UI.cfg.mode][UI.cfg.formation]) UI.cfg.formation = Object.keys(FC.FORMATIONS[UI.cfg.mode])[0];
    UI.R = new FC.Renderer($('pitch'));
    applyTheme();
    quick=FC.quickControls(UI,{cu,team,mine,hasBall,select,hitPlayer,toast,passAvail,
      oppMenuOk,oppOptions,closePassMenu,setAim,renderHint,choosePass,setPassPoint,assignOpponent,hasOrder});
    FC.Presentation.guide(); bindStatic(); bindCanvas(); bindMobile(); bindDraw();
    $('sitcard').addEventListener('toggle', e => { if(e.target.isConnected) UI.sitOpen=e.target.open; },true);
    window.addEventListener('resize', () => { UI.R.resize(); UI.dirty = true; closePassMenu(); syncMobile(); });
    window.addEventListener('keydown', onKey);
    UI.show('menu');
    bindAccount(); bindFriends(); bindDuel();
    requestAnimationFrame(loop);
  };

  // ============================================================ тема: светлая, тёмная или как в системе
  const darkOs = window.matchMedia('(prefers-color-scheme: dark)');
  const isDark = () => { const t = FC.Profile.settings().theme; return t === 'dark' || (t === 'auto' && darkOs.matches); };
  function applyTheme() {
    const dark = isDark(), text = dark ? 'Светлая тема' : 'Тёмная тема';
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    document.querySelector('meta[name="theme-color"]').content = dark ? '#12161b' : '#237a34';
    document.querySelectorAll('[data-theme-toggle]').forEach((b) => {
      // плитка меню рисует иконку сама (css/look.css), остальным кнопкам — значок текстом
      if (b.classList.contains('tile')) { b.dataset.ico = dark ? 'sun' : 'moon'; b.textContent = text; }
      else b.textContent = b.hasAttribute('data-long') ? text : dark ? '☀️' : '🌙';
      b.title = text; b.setAttribute('aria-label', text);
    });
  }
  function setTheme(t) { FC.Profile.settings().theme = t; FC.Profile.save(); applyTheme(); const s = $('selTheme'); if (s) s.value = t; }
  darkOs.addEventListener('change', applyTheme);

  UI.show = function (name) {
    quick.clear();
    if(name && UI.comboDraft) comboCancel();
    if (name === 'menu') duelLeave();
    if (name === 'pause') { $('btnRestart').classList.toggle('hidden', duelOn()); duelChoices(); }
    document.body.classList.toggle('replaying', !name && UI.state === 'replay');
    for (const s of SCREENS) $('screen-' + s).classList.toggle('hidden', s !== name);
    UI.screen = name;
    if(name){closeMobileWindow();closePassMenu();}
    syncMobile();
    if (name === 'menu') renderMenu();
    if (name === 'setup') renderSetup();
    if (name === 'profile') renderProfile();
    if (name === 'settings') renderSettings();
    if (name === 'help') renderHelp();
    if (name === 'games') FC.Social.renderGames($('gamesBody'));
    if (name === 'duel') renderDuel();
    if (name === 'report') renderReport();
    if (name === 'matches') renderMatches();
    if (name === 'friends') renderFriends();
    if (name === 'account') renderAccount();
    if (name === 'debuts') FC.Social.renderDebuts($('debutsBody'));
    if (name === 'news' && FC.Home) FC.Home.renderNews($('newsBody'));
    if (name === 'menu') FC.Social.castStop();
    if (name === 'review') duelAgainPaint();
    if (!name) { UI.R.resize(); UI.dirty = true; }
  };
  function go(target) {
    if (target === 'back') { UI.show(UI.backStack.length ? UI.backStack.pop() : (UI.match && !UI.match.over ? null : 'menu')); return; }
    if (target === 'menu') { UI.backStack = []; UI.show('menu'); return; }
    UI.backStack.push(UI.screen);
    UI.show(target);
  }

  function bindStatic() {
    document.body.addEventListener('click', (e) => {
      const b = e.target.closest('[data-go]');
      if (b) go(b.dataset.go);
      if (e.target.closest('[data-theme-toggle]')) setTheme(isDark() ? 'light' : 'dark');
    });
    $('btnMenu').onclick = () => {
      if (UI.state === 'play' || UI.state === 'pick' || (duelOn() && !UI.match.over)) { UI.backStack = []; go('pause'); }
      else go('menu');
    };
    $('btnHelpTop').onclick = () => go('help');
    // Логотип — в главное меню. Идущий матч молча не бросаем: спрашиваем, как при выходе через паузу.
    const brand = document.querySelector('#topbar .brand');
    if (brand) {
      Object.assign(brand, { tabIndex: 0, title: 'В главное меню' });
      brand.setAttribute('role', 'button'); brand.setAttribute('aria-label', 'MatchLab — в главное меню');
      const home = () => {
        if (UI.state === 'replay') closeReplay();
        const m = UI.match, live = !!(m && !m.over && UI.state !== 'menu');
        if (live && !confirm(duelOn() ? duelQuitText() + '?' : 'Выйти из матча в главное меню? Этот матч не сохранится.')) return;
        if (live || UI.state === 'pick') { $('btnQuit').onclick(); return; }
        UI.backStack = []; go('menu');
      };
      brand.onclick = home;
      brand.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); home(); } };
    }
    $('btnToPick').onclick = () => (UI.cfg.control === 'team' ? startMatch() : startPick());
    $('btnRestart').onclick = () => { UI.backStack = []; if (UI.match && UI.match.lesson) FC.Tutorial.start(UI.match.lesson.k); else if (UI.match && UI.match.puzzle) startPuzzleMatch(UI.match.puzzle, true); else startMatch(UI.curCfg); };
    $('btnMenuPuzzles').onclick = () => nextPuzzle();
    $('btnQuick').onclick = () => FC.Social.findMatch(quickStart);
    // Во весь экран на телефоне: без панелей браузера и сразу горизонтально. На iPhone вместо этого — «На экран Домой».
    const de = document.documentElement, ios = /iPhone|iPad|iPod/.test(navigator.userAgent), standalone = matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches || navigator.standalone;
    if (!standalone && (document.fullscreenEnabled || de.webkitRequestFullscreen || ios)) document.body.classList.add('can-full');
    $('btnFull').onclick = async () => {
      if (document.fullscreenElement) { document.exitFullscreen().catch(() => {}); return; }
      const go = de.requestFullscreen ? de.requestFullscreen({ navigationUI: 'hide' }) : de.webkitRequestFullscreen ? de.webkitRequestFullscreen() : null;
      if (!go) { toast(ios ? 'На iPhone: «Поделиться» → «На экран Домой». Оттуда игра откроется во весь экран, без панелей Safari' : 'Браузер не умеет открывать сайт во весь экран'); return; }
      try { await go; if (screen.orientation && screen.orientation.lock) await screen.orientation.lock('landscape'); } catch (e) { /* поворот не обязателен */ }
    };
    document.addEventListener('fullscreenchange', () => { const f = !!document.fullscreenElement; $('btnFull').textContent = f ? '🗗' : '⛶'; $('btnFull').title = f ? 'Выйти из полноэкранного режима' : 'Во весь экран'; $('btnFull').setAttribute('aria-label', $('btnFull').title); setTimeout(() => { if (UI.R) { UI.R.resize(); UI.dirty = true; } }, 200); });
    // режим «Карьера» убран из меню; достижения из career.js продолжают работать
    document.body.addEventListener('click', e => {
      const action=e.target.closest('[data-decision]')?.dataset.decision;
      if (action) duelDecision(action);
    });
    $('btnQuit').onclick = (event) => {
      if (event && duelResigns()) { duelDecision('resign'); return; }
      duelLeave(); UI.comboDraft=null; UI.comboQueue=null; FC.Sound.crowd(false); UI.match = null; UI.state = 'menu'; $('scoreboard').classList.add('hidden'); UI.backStack = []; UI.show('menu'); };
  }

  // ============================================================ menu
  function renderMenu() {
    const p = FC.Profile.cur();
    // шапка меню: игрок и два рейтинга — одной строкой, как табло
    $('menuProfile').innerHTML = `<button class="mp-who" data-go="profile" title="Профиль и рейтинг">${FC.Social.ava(FC.Social.card(p).avatar, 36)}<b>${esc(p.name)}</b></button>` +
      `<span class="mp-stat" title="Один рейтинг на все режимы: один игрок, тренер и матчи с друзьями"><small>Рейтинг</small><b>${p.elo || 1200}</b></span>` +
      `<span class="mp-stat" title="Рейтинг задач"><small>Задачи</small><b>${p.puzElo || 1200}</b></span>`;
    const acc = FC.Account.me(); $('btnMenuAccount').classList.toggle('hidden', !FC.Account.on());
    $('btnMenuAccount').innerHTML = acc ? '<span>Аккаунт<small>' + esc(acc.login) + '</small></span>' : '<span>Вход и регистрация</span>';
    const asks = FC.Friends.requests().length, on = FC.Friends.list().filter((x) => FC.Friends.status(x.uid) === 'on').length;
    $('btnMenuFriends').innerHTML = '<span>Друзья' + (asks ? '<small>Заявок: ' + asks + ' <i class="dot"></i></small>' : on ? '<small>В игре: ' + on + '</small>' : '') + '</span>';
    $('btnMenuPuzzles').innerHTML = '<span>Задачи <small>Рейтинг задач ' + (p.puzElo || 1200) + (p.puzStreak > 1 ? ' · подряд ' + p.puzStreak : '') + '</small></span>';
    if (FC.Home) FC.Home.render();
    UI.state = 'menu';
  }

  // ============================================================ setup
  function defaultSlot(mode, formation) {
    const f = FC.FORMATIONS[mode][formation];
    let k = f.findIndex((s) => s.r === 'CM');
    if (k < 0) k = f.findIndex((s) => s.r === 'ALA');
    return k < 0 ? 1 : k;
  }
  function renderSetup() {
    const c = UI.cfg;
    const card = (group, key, sel, inner) => `<button class="opt${sel ? ' sel' : ''}" data-g="${group}" data-k="${key}">${inner}</button>`;
    let h = '';
    h += '<div class="setup-sec"><p><b>Почти без случайности:</b> пасы, обводка и движение решаются по позиции — выбирается наиболее вероятный исход. Монетка бросается в ударах (гол, сейв или мимо — по показанным шансам) и в спорных единоборствах (подкат, второй соперник на пути, радуга, мяч после подката). Она одна и та же для обеих команд.</p><h3>Управление</h3><div class="opts">' +
      card('control', 'single', c.control !== 'team', '<span class="t"><span class="icon">⚽</span>Один игрок</span><span class="s">Вы — один футболист на выбранной позиции, остальными играет ИИ. Оценивается каждый ваш ход.</span>') +
      card('control', 'team', c.control === 'team', '<span class="t"><span class="icon">📋</span>Тренер: вся команда</span><span class="s">Вы командуете всеми своими игроками, ИИ играет только за соперника. Оценивается приказ каждому игроку.</span>') +
      '</div></div>';
    h += '<div class="setup-sec"><h3>Тип матча</h3><div class="opts">' +
      card('train', 'rated', c.train !== 'train', '<span class="t"><span class="icon">🏆</span>Рейтинговый</span><span class="s">Матч меняет ваш рейтинг. Можно отменить только один ход, и тогда матч уже без рейтинга.</span>') +
      card('train', 'train', c.train === 'train', '<span class="t"><span class="icon">🎓</span>Тренировка</span><span class="s">Без рейтинга. Подсказка лучшего хода, показ замыслов соперника и отмена любого числа ходов.</span>') +
      '</div></div>';
    if (c.control === 'team') {
      h += '<div class="setup-sec"><h3>Игроки без приказа</h3><div class="opts">' +
        card('idle', 'stay', c.idle !== 'auto', '<span class="t">Стоят на месте</span><span class="s">Полный контроль: двигается только тот, кому вы дали приказ. Оцениваются все игроки.</span>') +
        card('idle', 'auto', c.idle === 'auto', '<span class="t">Держат позицию сами</span><span class="s">Без приказа игрок играет как ИИ — и не оценивается. Проще в 11×11.</span>') +
        '</div></div>';
    }
    h += '<div class="setup-sec"><h3>Задача матча</h3><div class="opts">'+Object.entries(FC.Tactics.scenarios).map(([k,v])=>card('scenario',k,(c.scenario||'match')===k,'<span class="t">'+v+'</span>')).join('')+'</div></div>';
    h += '<div class="setup-sec"><h3>Стиль соперника</h3><div class="opts">'+Object.entries(FC.Tactics.styles).map(([k,v])=>card('oppStyle',k,(c.oppStyle||'adaptive')===k,'<span class="t">'+v+'</span>')).join('')+'</div></div>';
    h += '<div class="setup-sec"><h3>Режим</h3><div class="opts">' + Object.values(FC.MODES).map((m) =>
      card('mode', m.id, c.mode === m.id, `<span class="t">${m.title}</span><span class="s">${m.sub}. Поле ${m.L}×${m.W} м.</span>`)).join('') + '</div></div>';
    if (FC.RULES[c.rules] && FC.RULES[c.rules].only && FC.RULES[c.rules].only !== c.mode) c.rules = 'fifa';
    h += '<div class="setup-sec"><h3>Правила</h3><div class="opts">' + Object.values(FC.RULES).filter((r) => !r.only || r.only === c.mode).map((r) =>
      card('rules', r.id, c.rules === r.id, `<span class="t">${r.title}</span><span class="s">${r.desc}</span>`)).join('') + '</div></div>';
    h += '<div class="setup-sec"><h3>Сложность</h3><div class="opts">' + Object.values(FC.LEVELS).map((l) =>
      card('level', l.id, c.level === l.id, `<span class="t"><span class="icon">${l.icon}</span>${l.name}<span class="elo">Эло ${l.elo}</span></span><span class="s"><b>${l.tag}.</b> ${l.desc}</span><span class="s">Пасы: ${l.arsenal.pass.length} вида · удары: ${l.arsenal.shot.length} · дриблинг: ${l.arsenal.dribble.length}${l.arsenal.slide ? ' · подкат' : ''} · приёмы: ${(l.arsenal.recv || []).length}</span>`)).join('') + '</div></div>';
    h += '<div class="setup-sec"><h3>Длительность</h3><div class="opts">' + (c.rules === 'cup'
      ? Object.values(FC.CUP_STAGES).map((g) => card('stage', g.id, (c.stage || 'group') === g.id, `<span class="t">${g.title}</span><span class="s">${g.desc}</span>`)).join('')
      : Object.values(FC.LENGTHS).map((L) => card('length', L.id, c.length === L.id, `<span class="t">${L.name}</span><span class="s">${L.turns} ходов</span>`)).join('')) + '</div></div>';
    h += '<div class="setup-sec"><h3>Схема вашей команды</h3><div class="opts">' + Object.keys(FC.FORMATIONS[c.mode]).map((f) =>
      card('formation', f, c.formation === f, `<span class="t">${f}</span><span class="s">${FC.FORMATIONS[c.mode][f].map((s) => FC.ROLES[s.r].short).join(' · ')}</span>`)).join('') + '</div></div>';
    $('setupBody').innerHTML = h;
    FC.Presentation.setup($('setupBody'));
    updateSetupFoot();
    $('setupBody').querySelectorAll('.opt').forEach((b) => {
      b.onclick = () => {
        const g = b.dataset.g, k = b.dataset.k;
        c[g] = k;
        if (g === 'mode') { c.formation = Object.keys(FC.FORMATIONS[k])[0]; c.userSlot = defaultSlot(k, c.formation); }
        if (g === 'formation') c.userSlot = defaultSlot(c.mode, k);
        renderSetup();
        const active = [...$('setupBody').querySelectorAll('.opt.sel')].find(x=>x.dataset.g===g);
        active?.focus({preventScroll:true});
        updateSetupFoot();
      };
    });
  }

  function updateSetupFoot() {
    $('btnToPick').textContent = UI.cfg.control === 'team' ? 'Начать матч →' : 'Дальше: выбрать позицию →';
  }

  // ============================================================ position pick
  function startPick() {
    const c = UI.cfg;
    if (c.userSlot == null || c.userSlot >= FC.FORMATIONS[c.mode][c.formation].length) c.userSlot = defaultSlot(c.mode, c.formation);
    UI.preview = FC.Engine.createMatch(Object.assign({}, c, { seed: 7 }));
    UI.match = null;
    UI.state = 'pick';
    UI.backStack = [];
    UI.show(null);
    UI.R.walls = hasWalls(c);
    UI.R.setMode(UI.preview.m);
    $('scoreboard').classList.add('hidden');
    renderBadges(c);
    renderPickPanel();
    $('analysis').classList.add('hidden');
    $('history').innerHTML = '';
    $('hintbar').innerHTML = '<span>Кликните по игроку своей команды (белые), чтобы выбрать позицию. Оценка ходов будет учитывать задачи этой роли.</span>';
    updateEvalBar(0);
    UI.dirty = true;
  }
  function renderPickPanel() {
    const c = UI.cfg, slot = FC.FORMATIONS[c.mode][c.formation][c.userSlot];
    const role = FC.ROLES[slot.r];
    $('sitcard').innerHTML = `<div class="sit-title">Выбор позиции</div><div class="sit-sub">Вы управляете одним игроком, остальными играет ИИ. Выберите роль на поле.</div>`;
    $('actions').innerHTML = `<div class="role-card"><b>№${slot.n} · ${role.name}</b> <span class="badge">${role.short}</span>
      <p class="note">${role.duty}</p></div>
      <div class="act-row"><button data-go="setup">← Настройки</button></div>
      <button id="btnStart" class="primary">Начать матч ⏎</button>`;
    $('btnStart').onclick = () => startMatch();
  }

  // ============================================================ match start
  function startMatch(cfgOverride) {
    UI.pitchZoom=false; UI.moveGroup='one';$('pitchwrap').classList.remove('zoomed');
    UI.comboDraft=null; UI.comboQueue=null;
    const c = cfgOverride || UI.cfg;
    const st = FC.Profile.settings();
    if (!c.career && !c.duel) { st.lastCfg = Object.assign({}, c); FC.Profile.save(); }
    UI.curCfg = c;
    UI.match = FC.Engine.createMatch(Object.assign({}, c, { seed: (Date.now() ^ (Math.random() * 1e9)) >>> 0 }));
    UI.preview = null;
    UI.history = []; UI.lastTurn = null; UI.viewPrev = false; UI.anim = null; UI.gifs = []; UI.undo = null;
    UI.turnLog = []; UI.advHist = [{ E: 0, goal: -1 }]; UI.ff = false; drawReset();
    UI.match.train = c.train === 'train' && !c.duel && !c.career && !c.puzzle;
    UI.undoStack = []; UI.hintAct = null; UI.threats = null;
    FC.Social.castStart();
    $('coachbox').classList.add('hidden');
    UI.state = 'play';
    UI.show(null);
    UI.R.walls = hasWalls(c);
    UI.R.setMode(UI.match.m);
    $('scoreboard').classList.remove('hidden');
    $('analysis').classList.add('hidden');
    renderBadges(c);
    resetPlan();
    refreshAll();
    FC.Sound.whistle(1, true);
    FC.Sound.crowd(true);
  }

  // ============================================================ helpers
  const M_ = () => UI.match;
  // «Тренер»: вы управляете всей командой, UI.sel — выбранный игрок, UI.orders — приказы всем.
  const team = () => !!(UI.match && UI.match.control === 'team');
  const cu = () => (team() ? UI.sel : UI.match.userIdx);
  const mine = (i) => !!UI.match && i >= 0 && (team() ? UI.match.players[i].team === UI.match.userTeam : i === UI.match.userIdx);
  const hasBall = () => !!UI.match && cu() >= 0 && UI.match.ball.owner === cu();
  const newPlan = () => ({ move: null, ball: null, slide: false, slideOut: false, dive: false, poke: false, air: false, dtype: 'carry', mode: 'idle', passTo: -1, passType: null, shotType: null, shotOpen: false, touched: false });
  // Позиция игрока по-английски (GK, CB, ST…).
  const posOf = (p) => (FC.posName ? FC.posName(p) : FC.ROLES[p.role].short);
  // Что из арсенала доступно этому игроку по его роли (вратарь — только ведение и т. д.).
  function arsOf(i) {
    const m = UI.match, ars = m.lvl.arsenal;
    if (i == null || i < 0 || !FC.playerArsenal) return ars;
    return FC.playerArsenal(ars, m.players[i].role);
  }
  const turnsTxt = (n) => n + (n === 1 ? ' ход' : n < 5 ? ' хода' : ' ходов');
  // Финты уровня, которых нет у этого игрока по роли — чтобы было понятно, почему кнопки нет.
  const LINE_WHO = { GK: 'вратарь', DEF: 'защитники', MID: 'полузащитники', ATT: 'нападающие' };
  function lockedDribbles(i) {
    const m = UI.match, all = m.lvl.arsenal.dribble || [], mine = arsOf(i).dribble;
    const miss = all.filter((k) => !mine.includes(k));
    if (!miss.length || !FC.LINE_SKILLS) return '';
    return 'Этому игроку по роли недоступны: ' + miss.map((k) => FC.DRIBBLE_TYPES[k].name + ' (' + Object.keys(FC.LINE_SKILLS).filter((L) => FC.LINE_SKILLS[L].dribble.includes(k)).map((L) => LINE_WHO[L]).join(', ') + ')').join('; ') + '.';
  }
  const isGK = (i) => !!(UI.match && i >= 0 && UI.match.players[i].gk);
  // Радиус ведения перед ударом и радиус прыжка вратаря (с запасным расчётом, если движок старее).
  function shotMoveR(w, u) { return FC.AI.shotMoveR ? FC.AI.shotMoveR(w, u) : FC.AI.radius(w, u, true, false, 'carry') * 0.6; }
  function diveR(w, u) { return FC.AI.diveR ? FC.AI.diveR(w, u) : (UI.match.m.gkDive || 0); }
  const oppHasBall = () => { const m = UI.match, c = m.ball.owner; return c >= 0 && m.players[c].team !== m.userTeam; };
  function ensureOrder(i) {
    if (i < 0) return newPlan();
    if (!UI.orders[i]) UI.orders[i] = newPlan();
    return UI.orders[i];
  }
  const hasOrder = (i) => { const o = UI.orders && UI.orders[i]; return !!(o && (o.move || o.ball || o.touched)); };
  function defaultSel() {
    const m = UI.match, c = m.ball.owner;
    if (c >= 0 && m.ctrl[c]) return c;
    const bx = c >= 0 ? m.players[c].x : m.ball.x, by = c >= 0 ? m.players[c].y : m.ball.y;
    let best = -1, bd = 1e9;
    m.players.forEach((p, i) => {
      if (!m.ctrl[i] || p.gk) return;
      const d = Math.hypot(p.x - bx, p.y - by);
      if (d < bd) { bd = d; best = i; }
    });
    return best >= 0 ? best : m.ctrl.indexOf(1);
  }
  function select(i) {
    quick.clear();
    if (!team() || !mine(i)) return;
    if (UI.plan) UI.plan.mode = 'idle';
    UI.sel = i; UI.plan = ensureOrder(i);
    closePassMenu();
    renderSit(); renderActions(); renderHint();
    UI.dirty = true;
  }
  function cycleSel(dir) {
    const m = UI.match, own = [];
    m.players.forEach((p, i) => { if (mine(i)) own.push(i); });
    const k = own.indexOf(UI.sel);
    select(own[(k + dir + own.length) % own.length]);
  }
  // Shift — вся линия игрока, Ctrl — все полевые (кроме владельца мяча)
  function groupFor(e, j) {
    if (!team() || !e) return null;
    e={shiftKey:e.shiftKey||UI.moveGroup==='line',ctrlKey:e.ctrlKey||UI.moveGroup==='all',metaKey:e.metaKey};
    if(!(e.shiftKey||e.ctrlKey||e.metaKey))return null;
    const m = UI.match, w = W(), c = m.ball.owner;
    if (c === j) return null;
    const out = [];
    m.players.forEach((p, i) => {
      if (!m.ctrl[i] || i === c || i === j) return;
      if (e.ctrlKey || e.metaKey) { if (!p.gk) out.push(i); } else if (w.line[i] === w.line[j]) out.push(i);
    });
    return out;
  }
  function W() {
    const m = UI.match;
    const key = m.turn + ':' + m.score.join(':');
    if (!UI._W || UI._Wkey !== key || UI._Wm !== m) { UI._W = Model.makeWorld(m); UI._Wkey = key; UI._Wm = m; }
    return UI._W;
  }
  function P() {
    const m = UI.match;
    return { x: Float64Array.from(m.players.map((p) => p.x)), y: Float64Array.from(m.players.map((p) => p.y)) };
  }
  const restartType = () => (UI.match.restart ? UI.match.restart.type : null);
  const passOnly = () => hasBall() && !!PASS_ONLY[restartType()];

  function resetPlan() {
    quick.clear();
    if (team()) { UI.orders = {}; UI.sel = defaultSel(); UI.plan = ensureOrder(UI.sel); } else UI.plan = newPlan();
    closePassMenu();
    UI.dirty = true;
    if (UI.match) { renderActions(); renderHint(); }
  }
  function resetSelected() {
    quick.clear();
    if (!team()) { resetPlan(); return; }
    UI.orders[UI.sel] = newPlan(); UI.plan = UI.orders[UI.sel];
    closePassMenu(); renderActions(); renderHint(); UI.dirty = true;
  }
  function toolRadius() {
    const w = W(), u = cu();
    if (hasBall()) {
      const b = UI.plan.ball;
      // удар: тянуть от игрока — сначала ведение, потом удар в конце хода
      if (b && b.kind === 'shot') return shotMoveR(w, u);
      if (feintPass(b) || movePass(b)) return shotMoveR(w, u);
      if (b && b.kind === 'pass') return FC.AI.radius(w, u, false, true);
      return FC.AI.radius(w, u, true, false, UI.plan.dtype);
    }
    if (UI.plan.dive && isGK(u)) { const r = diveR(w, u); if (r > 0) return r; }
    return FC.AI.radius(w, u, false, false);
  }
  // «Финт + пас»: шаг с мячом перед пасом. Его направление можно задать, потянув от игрока.
  function feintPass(b) { return !!(b && b.kind === 'pass' && FC.PASS_TYPES[b.type] && FC.PASS_TYPES[b.type].feint && !(UI.match.restart && UI.match.restart.type)); }
  // «Ведение → пас»: сначала игрок доводит мяч до точки (mx, my), потом пасует оттуда. Со стандарта — нельзя.
  function movePass(b) { return !!(b && b.kind === 'pass' && b.mx != null && !feintPass(b) && !(UI.match.restart && UI.match.restart.type)); }
  // Точка ведения, которую сохраняем при смене действия на пас: уже нарисованное ведение или прежняя точка.
  function carryPre(prev) {
    if (!prev || (UI.match.restart && UI.match.restart.type) || cu() < 0) return null;
    const pu = UI.match.players[cu()];
    if ((prev.kind === 'shot' || prev.kind === 'pass') && prev.mx != null) return [prev.mx, prev.my];
    if (prev.kind === 'dribble' && Math.hypot(prev.tx - pu.x, prev.ty - pu.y) > 0.4) return clampU(prev.tx, prev.ty, shotMoveR(W(), cu()));
    return null;
  }
  // Ведение перед пасом по кнопке: на 70% радиуса вперёд, к воротам соперника. Дальше точку можно тянуть.
  function carryDefault() {
    const m = UI.match, pu = m.players[cu()], R = shotMoveR(W(), cu());
    const gx = pu.team === 0 ? m.m.L : 0, dx = gx - pu.x, dy = m.m.W / 2 - pu.y, l = Math.hypot(dx, dy) || 1;
    return clampU(pu.x + dx / l * R * 0.7, pu.y + dy / l * R * 0.7, R);
  }
  function dragKind() {
    if (cu() < 0) return 'none';
    if (!hasBall()) return 'move';
    const b = UI.plan.ball;
    if (b && b.kind === 'shot') return 'shotmove';
    if (feintPass(b)) return 'feintmove';
    if (movePass(b)) return 'passmove';
    if (b && b.kind === 'pass') return 'run';
    if (passOnly()) return 'none';
    return 'dribble';
  }
  function clampU(x, y, R) {
    const p = P();
    return FC.AI.clampTo(W(), cu(), p.x, p.y, x, y, R);
  }
  // точка внутри круга, куда игрок может добежать (с небольшим допуском по краю)
  function insideReach(x, y) {
    const u = cu(); if (u < 0) return false;
    const p = UI.match.players[u], Rr = toolRadius();
    return Math.hypot(x - p.x, y - p.y) <= Rr + Math.max(0.5, Rr * 0.1);
  }
  function applyDrag(kind, x, y, group) {
    const m = UI.match, u = cu(), pu = m.players[u];
    if (kind === 'none' || u < 0) return;
    const R = toolRadius();
    const [tx, ty] = clampU(x, y, R);
    const still = Math.hypot(tx - pu.x, ty - pu.y) < 0.4;
    UI.plan.touched = true;
    if (kind === 'dribble') {
      UI.plan.ball = still ? null : { kind: 'dribble', dtype: UI.plan.dtype, tx, ty };
      UI.plan.move = null;
    } else if (kind === 'feintmove') {
      const b = UI.plan.ball;
      if (!feintPass(b)) return;
      if (still) { delete b.mx; delete b.my; } else { b.mx = tx; b.my = ty; }
      UI.plan.move = null;
    } else if (kind === 'passmove') {
      // точка, куда игрок доведёт мяч перед пасом; без стрелки — пас с места
      const b = UI.plan.ball;
      if (!movePass(b)) return;
      if (still) { delete b.mx; delete b.my; renderActions(); } else { b.mx = tx; b.my = ty; }
      UI.plan.move = null;
    } else if (kind === 'shotmove') {
      // точка, куда игрок доведёт мяч перед ударом
      const b = UI.plan.ball;
      if (!b || b.kind !== 'shot') return;
      if (still) { delete b.mx; delete b.my; } else { b.mx = tx; b.my = ty; }
      UI.plan.move = null;
    } else {
      UI.plan.move = still ? null : { tx, ty };
      if (group && group.length) {
        // групповой приказ: все игроки группы смещаются на тот же вектор (каждый в своём радиусе)
        const w = W(), p = P(), vx = tx - pu.x, vy = ty - pu.y;
        for (const k of group) {
          const o = ensureOrder(k);
          const q = FC.AI.clampTo(w, k, p.x, p.y, p.x[k] + vx, p.y[k] + vy, FC.AI.radius(w, k, false, false));
          o.touched = true;
          o.move = Math.hypot(q[0] - p.x[k], q[1] - p.y[k]) < 0.4 ? null : { tx: q[0], ty: q[1] };
        }
      }
    }
    UI.dirty = true;
  }
  // ---- изогнутый путь: до двух точек изгиба (via). Общая длина ломаной — в пределах круга,
  // лишнее подрезается с конца (FC.AI.pathClamp). Белые точки на середине отрезков — добавить изгиб,
  // залитые — двигать; двойной клик / двойной тап / ПКМ по изгибу — убрать его.
  const BEND_MAX = 2;
  function bendObj() {
    const u = cu(), pl = UI.plan;
    if (u < 0 || !pl || pl.mode !== 'idle' || UI.state !== 'play' || UI.viewPrev) return null;
    if (hasBall()) { const b = pl.ball; return b && (b.kind === 'dribble' || (b.kind === 'pass' && b.type === 'ground')) ? b : null; }
    if (UI.match.ball.owner === u) return null;
    return pl.move && !(pl.dive && isGK(u)) ? pl.move : null;
  }
  function pathPts(i, o, pos) {
    const x0 = pos ? pos.x[i] : UI.match.players[i].x, y0 = pos ? pos.y[i] : UI.match.players[i].y;
    return [[x0, y0]].concat((o.via || []).map((q) => [q.x, q.y]), [[o.tx, o.ty]]);
  }
  // raw — желаемые точки (старт, изгибы, цель); путь подрезается по длине радиуса
  function setPath(o, raw) {
    if (o.kind === 'pass') {
      const [[x,y],[hx,hy],[tx,ty]]=raw, dx=tx-x, dy=ty-y;
      const k=((hy-y)*dx-(hx-x)*dy)/(dx*dx+dy*dy || 1);
      const bow=Model.passBow(UI.match.m,x,y,tx,ty,k);
      if (bow && Math.hypot(bow.x,bow.y)>.08) o.bend=bow.bend;
      else delete o.bend;
      UI.plan.touched=true; UI.dirty=true;
      return;
    }
    const u = cu(), p = P();
    const pc = FC.AI.pathClamp(W(), u, p.x, p.y, raw, toolRadius());
    const via = pc.pts.slice(1, -1).slice(0, BEND_MAX).map((q) => ({ x: q[0], y: q[1] }));
    o.tx = pc.end[0]; o.ty = pc.end[1];
    if (via.length) o.via = via; else delete o.via;
    UI.plan.touched = true; UI.dirty = true;
  }
  // изгибы почти на прямой (клик по ручке без перетаскивания) убираем
  function tidyPath(o) {
    if (!o || !o.via || !o.via.length) return;
    const pts = pathPts(cu(), o), keep = [];
    for (let k = 1; k < pts.length - 1; k++) {
      const a = pts[k - 1], b = pts[k + 1], q = pts[k];
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const dev = Math.abs((b[0] - a[0]) * (a[1] - q[1]) - (a[0] - q[0]) * (b[1] - a[1])) / L;
      if (dev > 0.3) keep.push({ x: q[0], y: q[1] });
    }
    if (keep.length) o.via = keep; else delete o.via;
  }
  function bendHandles() {
    const o = bendObj(); if (!o) return null;
    if (o.kind === 'pass') {
      const pos=P(), i=cu(), x=o.mx ?? pos.x[i], y=o.my ?? pos.y[i];
      const [tx,ty]=team()?liveTgt(pos)(o.to):[pos.x[o.to],pos.y[o.to]];
      const bow=Model.passBow(UI.match.m,x,y,tx,ty,o.bend);
      const mid=[(x+tx)/2+(bow?.x||0),(y+ty)/2+(bow?.y||0)];
      return {o,pts:bow?[[x,y],mid,[tx,ty]]:[[x,y],[tx,ty]],nv:bow?1:0,
        mids:bow?[]:[{k:0,x:mid[0],y:mid[1]}]};
    }
    const R = UI.R, pts = pathPts(cu(), o), nv = (o.via || []).length, mids = [];
    if (nv < BEND_MAX) for (let k = 0; k < pts.length - 1; k++) {
      const a = pts[k], b = pts[k + 1];
      if (Math.hypot(R.X(b[0]) - R.X(a[0]), R.Y(b[1]) - R.Y(a[1])) < R.pr * 2 + 26) continue;
      mids.push({ k, x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2 });
    }
    return { o, pts, nv, mids };
  }
  function bendHit(X, Y) {
    const h = bendHandles(); if (!h) return null;
    const R = UI.R, tol = window.matchMedia('(pointer:coarse)').matches ? 18 : 10;
    const near = (q) => Math.hypot(R.X(q[0]) - X, R.Y(q[1]) - Y) <= tol;
    for (let k = 1; k <= h.nv; k++) if (near(h.pts[k])) return { h, type: 'bend', k };
    for (const md of h.mids) if (near([md.x, md.y])) return { h, type: 'mid', k: md.k };
    // конец изогнутой стрелки тоже можно тянуть, изгибы при этом сохраняются
    if (h.o.kind !== 'pass' && h.nv && near(h.pts[h.pts.length - 1])) return { h, type: 'end', k: h.pts.length - 1 };
    return null;
  }
  function startBend(bh, x, y) {
    const raw = bh.h.pts.map((q) => q.slice());
    let k = bh.k;
    if (bh.type === 'mid') { k = bh.k + 1; raw.splice(k, 0, [x, y]); }
    UI.drag = { kind: 'bend', k, raw, o: bh.h.o };
    setPath(bh.h.o, raw);
  }
  function dragBend(x, y) {
    const d = UI.drag;
    d.raw[d.k] = [x, y];
    setPath(d.o, d.raw);
  }
  function removeBend(bh) {
    const raw = bh.h.pts.map((q) => q.slice());
    if (bh.h.o.kind === 'pass') delete bh.h.o.bend;
    else { raw.splice(bh.k, 1); setPath(bh.h.o, raw); }
    UI.bendDelT = performance.now();
    renderActions(); UI.dirty = true;
  }
  function setAim(x, y) {
    const m = UI.match, pu = m.players[cu()], mm = m.m;
    const prev = UI.plan.ball && UI.plan.ball.kind === 'shot' ? UI.plan.ball : null;
    // удар после ведения: целимся из точки, куда игрок доведёт мяч
    const ox = prev && prev.mx != null ? prev.mx : pu.x, oy = prev && prev.mx != null ? prev.my : pu.y;
    const dir = pu.team === 0 ? 1 : -1, gx = dir > 0 ? mm.L : 0;
    let aimY;
    if ((x - ox) * dir > 0.5) aimY = oy + (y - oy) * (gx - ox) / (x - ox);
    else aimY = y;
    // целиться можно только в створ; промахи — от разброса удара (он виден конусом)
    const inner = Math.max(0.1, mm.goalW / 2 - Math.min(0.15, mm.goalW * 0.05));
    aimY = M.clamp(aimY, mm.W / 2 - inner, mm.W / 2 + inner);
    UI.plan.ball = { kind: 'shot', type: UI.plan.shotType, aimY };
    if (prev && prev.mx != null) { UI.plan.ball.mx = prev.mx; UI.plan.ball.my = prev.my; }
    UI.plan.touched = true;
    UI.dirty = true;
  }
  function passMaxD(type) {
    const mm = UI.match.m, T = FC.PASS_TYPES[type];
    if (restartType() === 'throw' && hasBall()) return mm.throwMax;
    return FC.passRange(mm, T);
  }
  function setPassPoint(x, y) {
    const m = UI.match, j = UI.plan.passTo, pj = m.players[j], pu = m.players[cu()];
    const w = W();
    const p = P();
    const ob = UI.plan.ball, keep = ob && ob.kind === 'pass' && ob.mx != null ? [ob.mx, ob.my] : null;
    const ox = keep ? keep[0] : pu.x, oy = keep ? keep[1] : pu.y;
    let [qx, qy] = FC.AI.clampTo(w, j, p.x, p.y, x, y, FC.AI.freeRadius(w, j));
    const maxD = passMaxD(UI.plan.passType);
    const d = Math.hypot(qx - ox, qy - oy);
    if (d > maxD) { qx = ox + (qx - ox) / d * maxD; qy = oy + (qy - oy) / d * maxD; }
    const wasFree = !!(UI.plan.ball && UI.plan.ball.free);
    const toFeet = Math.hypot(qx - pj.x, qy - pj.y) < 0.7 && UI.plan.passType !== 'through';
    UI.plan.ball = toFeet ? { kind: 'pass', type: UI.plan.passType, to: j } : { kind: 'pass', type: UI.plan.passType, to: j, qx, qy };
    if (keep) { UI.plan.ball.mx = keep[0]; UI.plan.ball.my = keep[1]; }
    // дальше круга партнёр за ход не добежит: мяч ляжет в свободной зоне
    if (!toFeet && Math.hypot(qx - pj.x, qy - pj.y) > FC.AI.radius(w, j) + 0.05) UI.plan.ball.free = true;
    UI.plan.touched = true;
    if (wasFree !== !!UI.plan.ball.free) renderActions();
    UI.dirty = true;
  }

  // ============================================================ pass menu
  function passAvail(j, k) {
    const m = UI.match, u = cu(), T = FC.PASS_TYPES[k], mm = m.m;
    const pu = m.players[u], pj = m.players[j];
    const D = Math.hypot(pj.x - pu.x, pj.y - pu.y);
    const r = restartType();
    if (hasBall() && r === 'throw' && !(k === 'ground' || k === 'lofted')) return 'не с аута';
    if (hasBall() && PASS_ONLY[r] && (k === 'feint' || k === 'backheel')) return 'не со стандарта';
    const maxD = passMaxD(k);
    const reach = T.space ? mm.moveR : 0;
    if (D - reach > maxD) return 'далеко';
    if (T.minK && D < T.minK * mm.loftMax) return 'близко';
    if (T.backheel && !((pj.x - pu.x) * (pu.team === 0 ? 1 : -1) < -1)) return 'только назад';
    const left = hasBall() ? FC.cdLeft(pu.cd, 'p:' + k) : 0;
    if (left) return 'перезарядка ⏳' + left;
    return '';
  }
  function openPassMenu(j) {
    const m = UI.match, ars = m.lvl.arsenal;
    const pm = $('passmenu');
    const pj = m.players[j];
    const w = W(), p = P();
    const off = m.rules === 'fifa' && !(restartType() in { throw: 1, goalkick: 1, gk: 1, corner: 1 }) && Model.isOffside(w, p.x, p.y, j, p.x[cu()], p.y[cu()]);
    const coarse = window.matchMedia('(pointer:coarse)').matches;
    const info = (k) => (FC.passInfo ? FC.passInfo(m.m, k) : []);
    let h = `<h4>Пас на №${pj.num} · ${posOf(pj)}${off ? ' <span style="color:var(--bad-text)">⚠ офсайд</span>' : ''}</h4>`;
    for (const k of ars.pass) {
      const T = FC.PASS_TYPES[k], why = passAvail(j, k), inf = info(k);
      // на сенсорном экране наведения нет — характеристики сразу под названием
      const line = coarse && inf.length ? `<em class="pinfo">${esc(inf.join(' · '))}</em>` : '';
      h += `<button data-k="${k}" ${why ? 'disabled' : ''} title="${esc(T.desc + (inf.length ? '\n' + inf.join(' · ') : ''))}"><span>${T.name}${line}</span><small>${why || (T.space ? 'в зону' : '')}</small></button>`;
    }
    if (team()) h += `<button data-selp="${j}" class="pm-sel"><span>Выбрать №${pj.num}</span><small>дать ему приказ</small></button>`;
    h += '<div class="desc" id="pmdesc">Наведите на тип паса: описание и характеристики (скорость, дальность, точность, перехват, приём).</div>';
    pm.innerHTML = h;
    quick.popupKeys(); placePopup(pm, pj.x, pj.y);
    const showInfo = (k) => {
      const inf = info(k);
      $('pmdesc').innerHTML = esc(FC.PASS_TYPES[k].desc) + (inf.length ? '<ul class="pinfo-list">' + inf.map((t) => '<li>' + esc(t) + '</li>').join('') + '</ul>' : '');
    };
    pm.querySelectorAll('button[data-k]').forEach((b) => {
      b.onmouseenter = () => showInfo(b.dataset.k);
      b.onfocus = () => showInfo(b.dataset.k);
      b.onclick = () => choosePass(j, b.dataset.k);
    });
    pm.querySelectorAll('button[data-selp]').forEach((b) => {
      b.onmouseenter = () => { $('pmdesc').textContent = 'Выбрать этого игрока, чтобы задать ему забег. Пас владельца мяча сохранится.'; };
      b.onclick = () => select(+b.dataset.selp);
    });
  }
  function closePassMenu() { const pm = $('passmenu'); if (pm) pm.classList.add('hidden'); $('mobilePopupBackdrop')?.classList.add('hidden'); if (UI.oppPreview) { UI.oppPreview = null; UI.dirty = true; } }
  function placePopup(pm, wx, wy) {
    pm.classList.remove('hidden');
    if(mobileLayout()){
      closeMobileWindow();
      const close=document.createElement('button');close.className='mobile-popup-close';close.textContent='На поле ✕';close.onclick=closePassMenu;pm.prepend(close);
      pm.setAttribute('role','dialog');pm.setAttribute('aria-modal','true');pm.setAttribute('aria-label',pm.querySelector('h4')?.textContent||'Выберите действие');
      $('mobilePopupBackdrop').classList.remove('hidden');close.focus();return;
    }
    pm.removeAttribute('role');pm.removeAttribute('aria-modal');
    const host=$('pitchwrap'),wrap = host.getBoundingClientRect();
    let X = UI.R.X(wx) - host.scrollLeft + 22, Y = UI.R.Y(wy) - host.scrollTop - 30;
    const bw = pm.offsetWidth, bh = pm.offsetHeight;
    if (X + bw > wrap.width - 8) X = UI.R.X(wx) - host.scrollLeft - bw - 22;
    X = M.clamp(X, 8, wrap.width - bw - 8); Y = M.clamp(Y, 8, wrap.height - bh - 8);
    pm.style.left = (X+host.scrollLeft) + 'px'; pm.style.top = (Y+host.scrollTop) + 'px';
  }

  // ============================================================ оборона: меню по клику на соперника
  const SLIDE_DESC = 'Базовый шанс подката у защитников 70%, у остальных 50%. При промахе игрок на газоне. Точное перекрытие обычного ведения и встреча в конце финта дают отбор даже без подката.';
  const DIVE_DESC = 'Вратарь прыгает в точку: перекрывает этот угол, но следующий ход почти не двигается. Против финта с ударом бесполезен.';
  function oppOptions(j) {
    const m = UI.match, u = cu(), mm = m.m, ars = m.lvl.arsenal;
    const w = W(), p = P();
    const c = m.ball.owner, pj = m.players[j], pu = m.players[u];
    const ogx = m.userTeam === 0 ? 0 : mm.L, gy = mm.W / 2;
    // точка между соперником и своими воротами на расстоянии d от соперника
    const goalSide = (x, y, d) => { const dx = ogx - x, dy = gy - y, l = Math.hypot(dx, dy) || 1; return [x + dx / l * d, y + dy / l * d]; };
    const oppBall = c >= 0 && m.players[c].team !== m.userTeam;
    const opts = [];
    if (j === c) {
      opts.push({ id: 'press', name: 'Прессинг', pt: goalSide(pj.x, pj.y, mm.tackleR * 0.65), desc: 'Вплотную к владельцу мяча со стороны своих ворот: шанс отбора, мешает пасу и удару. Но если он обыграет — за спиной пусто.' });
      opts.push({ id: 'contain', name: 'Сдерживать', pt: goalSide(pj.x, pj.y, mm.pressR * 1.1), desc: 'Встать между ним и воротами на дистанции: не даёт пробить и пройти, но пас отдать сможет.' });
      const d = Math.hypot(pj.x - pu.x, pj.y - pu.y);
      if (ars.slide && !pu.down && !pu.gk && d < FC.AI.radius(w, u, false, false) + mm.tackleR * 2) {
        opts.push({ id: 'slide', name: 'Подкат', pt: [pj.x, pj.y], slide: true, desc: SLIDE_DESC + ' Успешный подкат обычно забирает мяч, но иногда мяч отлетает в случайную сторону.' });
        opts.push({ id: 'slideOut', name: 'Подкат в аут', pt: [pj.x, pj.y], slide: true, slideOut: true, desc: SLIDE_DESC + ' В случае успеха мяч выбит за боковую — аут сопернику, зато без случайного отскока у своих ворот.' });
      }
    } else {
      if (oppBall) {
        const cx = m.players[c].x, cy = m.players[c].y;
        const sx = pj.x - cx, sy = pj.y - cy, L2 = sx * sx + sy * sy || 1;
        const t = M.clamp(((pu.x - cx) * sx + (pu.y - cy) * sy) / L2, 0.3, 0.75);
        opts.push({ id: 'lane', name: 'Перекрыть пас', pt: [cx + sx * t, cy + sy * t], desc: 'Встать на линию паса от №' + m.players[c].num + ' к №' + pj.num + ': пас ему станет рискованным.' });
      }
      opts.push({ id: 'mark', name: 'Опека', pt: goalSide(pj.x, pj.y, mm.markR * 0.55), desc: 'Плотная опека: рядом с ним со стороны своих ворот, чтобы пас на него не дошёл, а забегание не удалось.' });
    }
    const Rr = FC.AI.radius(w, u, false, false);
    for (const o of opts) {
      o.q = FC.AI.clampTo(w, u, p.x, p.y, o.pt[0], o.pt[1], Rr);
      o.reach = Math.hypot(o.q[0] - o.pt[0], o.q[1] - o.pt[1]) < 0.3;
    }
    return opts;
  }
  function assignOpponent(o) {
    const pu=UI.match.players[cu()];
    UI.plan.stay=false;
    const still = Math.hypot(o.q[0] - pu.x, o.q[1] - pu.y) < 0.4;
    UI.plan.move = still ? null : { tx: o.q[0], ty: o.q[1] };
    UI.plan.slide = !!o.slide && !still;
    UI.plan.slideOut = !!o.slideOut && !still;
    UI.plan.dive = false;
    UI.plan.touched = true; UI.plan.mode = 'idle';
    closePassMenu(); renderActions(); renderHint(); UI.dirty = true;
  }
  function openOppMenu(j) {
    const m = UI.match, pm = $('passmenu'), pj = m.players[j], u = cu();
    if (u < 0) return;
    const pu = m.players[u];
    const opts = oppOptions(j);
    let h = `<h4>Соперник №${pj.num} · ${posOf(pj)}${team() ? ' — действует ваш №' + pu.num : ''}</h4>`;
    for (const o of opts) h += `<button data-o="${o.id}"><span>${o.name}</span><small>${o.reach ? '' : 'не успеет — сблизится'}</small></button>`;
    if (team()) {
      // ближайший свой полевой игрок к этому сопернику
      let nb = -1, nd = 1e9;
      m.players.forEach((p, i) => {
        if (!mine(i) || p.gk || i === m.ball.owner) return;
        const d = Math.hypot(p.x - pj.x, p.y - pj.y);
        if (d < nd) { nd = d; nb = i; }
      });
      if (nb >= 0 && nb !== u) h += `<button data-near="${nb}" class="pm-sel"><span>Пусть действует №${m.players[nb].num}</span><small>ближайший к нему</small></button>`;
    }
    h += '<div class="desc" id="pmdesc">Наведите на вариант — на поле появится точка, куда побежит игрок.</div>';
    pm.innerHTML = h;
    quick.popupKeys(); placePopup(pm, pj.x, pj.y);
    pm.querySelectorAll('button[data-o]').forEach((b) => {
      const o = opts.find((x) => x.id === b.dataset.o);
      b.onmouseenter = () => { $('pmdesc').textContent = o.desc; UI.oppPreview = { x: o.q[0], y: o.q[1] }; UI.dirty = true; };
      b.onmouseleave = () => { UI.oppPreview = null; UI.dirty = true; };
      b.onclick = () => assignOpponent(o);
    });
    pm.querySelectorAll('button[data-near]').forEach((b) => {
      b.onmouseenter = () => { $('pmdesc').textContent = 'Выбрать ближайшего к сопернику игрока — действовать будет он.'; };
      b.onclick = () => { select(+b.dataset.near); openOppMenu(j); };
    });
  }
  const oppMenuOk = (hit) => hit >= 0 && cu() >= 0 && !hasBall() && UI.match.players[hit].team !== UI.match.userTeam;
  function choosePass(j, k) {
    const m = UI.match, T = FC.PASS_TYPES[k], pj = m.players[j];
    closePassMenu();
    const pre = carryPre(UI.plan.ball);
    UI.plan.passTo = j; UI.plan.passType = k; UI.plan.shotOpen = false;
    UI.plan.ball = pre ? { kind: 'pass', type: k, to: j, mx: pre[0], my: pre[1] } : null;
    if (T.space) {
      UI.plan.mode = 'pickPassPoint';
      if (k === 'through') setPassPoint(pj.x + (pj.team === 0 ? 1 : -1) * m.m.moveR * 0.6, pj.y);
      else setPassPoint(pj.x, pj.y);
    } else {
      UI.plan.mode = 'idle';
      UI.plan.ball = { kind: 'pass', type: k, to: j };
      if (pre) { UI.plan.ball.mx = pre[0]; UI.plan.ball.my = pre[1]; }
    }
    UI.plan.touched = true;
    UI.plan.move = null;
    renderActions(); renderHint();
    UI.dirty = true;
  }

  // ============================================================ canvas input
  function hitPlayer(X, Y) {
    const ps = UI.match ? UI.match.players : UI.preview ? UI.preview.players : null;
    if (!ps) return -1;
    const pref = (i) => (UI.match && team() ? mine(i) : !!ps[i].user);
    let best = -1, bd = 1e9;
    ps.forEach((p, i) => {
      const d = Math.hypot(UI.R.X(p.x) - X, UI.R.Y(p.y) - Y);
      if (d >= UI.R.pr + (window.matchMedia('(pointer:coarse)').matches?12:5)) return;
      if (best < 0 || (pref(i) && !pref(best)) || (pref(i) === pref(best) && d < bd)) { best = i; bd = d; }
    });
    return best;
  }
  function bindCanvas() {
    const cv = $('pitch');
    cv.addEventListener('pointerdown', (e) => {
      if (quick.startWheel(e) || drawDown(e)) return;
      if (e.button === 2) return;
      const X = e.offsetX, Y = e.offsetY, x = UI.R.wx(X), y = UI.R.wy(Y);
      if (UI.state === 'pick') {
        const hit = hitPlayer(X, Y);
        if (hit >= 0 && UI.preview.players[hit].team === 0) {
          UI.cfg.userSlot = hit;
          UI.preview.players.forEach((p, i) => (p.user = i === hit));
          renderPickPanel(); UI.dirty = true;
        }
        return;
      }
      if (UI.state !== 'play' || UI.viewPrev) return;
      cv.setPointerCapture(e.pointerId);
      if (e.button===0 && quick.target(e,hitPlayer(X,Y),x,y)) { UI.quickClick=performance.now();return; }
      const pl = UI.plan;
      if (pl.mode === 'aimShot') {
        // тянуть от самого игрока — ведение перед ударом, иначе — прицел
        if (hitPlayer(X, Y) === cu()) { UI.drag = { kind: 'shotmove' }; return; }
        setAim(x, y); UI.drag = { kind: 'aim' }; renderHint(); return;
      }
      if (pl.mode === 'recv' && pl.recvPick) {
        const pk = FC.RECV_TYPES[pl.recvPick].pick;
        recvClick(X, Y, x, y);
        UI.drag = pk === 'point' ? { kind: 'recvpt' } : pk === 'aim' ? { kind: 'recvaim' } : null;
        return;
      }
      if (pl.mode === 'pickPassPoint') {
        const hit = hitPlayer(X, Y);
        if (hit === cu()) { pl.mode = 'idle'; UI.drag = { kind: 'run' }; renderHint(); return; }
        setPassPoint(x, y); UI.drag = { kind: 'passpt' }; return;
      }
      closePassMenu();
      // ручки изгиба стрелки — раньше игроков: середина отрезка добавляет изгиб, точка изгиба двигается
      const bh = bendHit(X, Y);
      if (bh) {
        const now = performance.now(), tap = UI.bendTap;
        if (bh.type === 'bend' && tap && now - tap.t < 380 && tap.k === bh.k) { UI.bendTap = null; removeBend(bh); return; }
        UI.bendTap = { t: now, k: bh.type === 'mid' ? bh.k + 1 : bh.k };
        startBend(bh, x, y);
        return;
      }
      const hit = hitPlayer(X, Y), u = cu();
      if (team() && hit >= 0 && mine(hit) && hit !== u) {
        // клик — выбрать игрока (или пас, если выбран владелец мяча), тянуть — сразу приказ ему
        UI.pending = { j: hit, X, Y, group: groupFor(e, hit) };
        return;
      }
      if (oppMenuOk(hit)) { UI.pending = { j: hit, X, Y, opp: true }; return; }
      if (hit === u && u >= 0) { UI.drag = { kind: dragKind(), group: groupFor(e, u) }; return; }
      if (!team() && hit >= 0 && hasBall() && UI.match.players[hit].team === UI.match.userTeam) { openPassMenu(hit); return; }
      if (u < 0) return;
      // клик мимо круга досягаемости — не приказ (раньше точка «прилипала» к краю круга)
      if (!insideReach(x, y)) { renderActions(); return; }
      const k = dragKind(), grp = groupFor(e, u);
      applyDrag(k, x, y, grp); UI.drag = { kind: k, group: grp };
      renderActions();
    });
    cv.addEventListener('pointermove', (e) => {
      if (quick.wheelMove(e) || drawMove(e)) return;
      const X = e.offsetX, Y = e.offsetY, x = UI.R.wx(X), y = UI.R.wy(Y);
      if (UI.pending) {
        if (Math.hypot(X - UI.pending.X, Y - UI.pending.Y) > 6) {
          const pd = UI.pending; UI.pending = null;
          if (!pd.opp) select(pd.j);
          const k = dragKind();
          UI.drag = { kind: k, group: pd.group };
          applyDrag(k, x, y, pd.group);
        }
        return;
      }
      if (UI.drag) {
        if (UI.drag.kind === 'aim') setAim(x, y);
        else if (UI.drag.kind === 'passpt') setPassPoint(x, y);
        else if (UI.drag.kind === 'recvpt') setRecvPoint(x, y);
        else if (UI.drag.kind === 'recvaim') setRecvAim(x, y);
        else if (UI.drag.kind === 'bend') dragBend(x, y);
        else applyDrag(UI.drag.kind, x, y, UI.drag.group);
        return;
      }
      const h = hitPlayer(X, Y);
      if (h !== UI.hover) { UI.hover = h; UI.dirty = true; }
      let cur = 'default';
      if (UI.state === 'pick' && h >= 0 && UI.preview.players[h].team === 0) cur = 'pointer';
      if (UI.state === 'play' && !UI.viewPrev) {
        if (h >= 0 && h === cu()) cur = 'grab';
        else if (h >= 0 && team() && mine(h)) cur = 'pointer';
        else if (oppMenuOk(h)) cur = 'pointer';
        else if (h >= 0 && hasBall() && UI.match.players[h].team === UI.match.userTeam) cur = 'pointer';
        else cur = cu() >= 0 && dragKind() !== 'none' && insideReach(x, y) ? 'crosshair' : 'default';
        if (bendHit(X, Y)) cur = 'move';
      }
      cv.style.cursor = cur;
    });
    const end = (e) => {
      if (quick.wheelEnd(e) || drawUp(e)) return;
      if (UI.pending && UI.pending.opp) { const j = UI.pending.j; UI.pending = null; openOppMenu(j); return; }
      if (UI.pending) {
        const j = UI.pending.j; UI.pending = null;
        if (hasBall() && UI.plan.mode === 'idle') openPassMenu(j); else select(j);
        return;
      }
      if (UI.drag) {
        if (UI.drag.kind === 'recvpt' || UI.drag.kind === 'recvaim') { UI.plan.mode = 'idle'; UI.plan.recvPick = null; }
        if (UI.drag.quick) UI.plan.mode='idle';
        if (UI.drag.kind === 'bend') tidyPath(UI.drag.o);
        UI.drag = null; renderActions(); renderHint(); UI.dirty = true;
      }
    };
    cv.addEventListener('pointerup', end);
    cv.addEventListener('pointercancel', end);
    cv.addEventListener('dblclick', (e) => {
      if (UI.drawOn || UI.state !== 'play' || !hasBall() || UI.viewPrev) return;
      if (UI.quickClick && performance.now()-UI.quickClick < 500) return;
      if (UI.bendDelT && performance.now() - UI.bendDelT < 500) return;
      if (bendHit(e.offsetX, e.offsetY)) return;
      const hit = hitPlayer(e.offsetX, e.offsetY);
      if (hit >= 0 && hit !== cu() && UI.match.players[hit].team === UI.match.userTeam && !passAvail(hit, 'ground')) choosePass(hit, 'ground');
    });
    cv.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (UI.drewRight) { UI.drewRight = false; return; }
      if (UI.drawOn) return;
      if (quick.active()) {quick.clear();return;}
      if (quick.live()) {
        const i=hitPlayer(e.offsetX,e.offsetY);
        if(mine(i)) {
          if(i===cu())resetSelected();
          else {delete UI.orders[i];closePassMenu();renderActions();renderHint();UI.dirty=true;}
          return;
        }
      }
      const bh = UI.state === 'play' ? bendHit(e.offsetX, e.offsetY) : null;
      if (bh && bh.type === 'bend') { removeBend(bh); return; }
      cancelMode();
    });
    cv.addEventListener('mouseleave', () => { if (UI.hover !== -1) { UI.hover = -1; UI.dirty = true; } });
  }
  function cancelMode() {
    if (!UI.plan || UI.state === 'waiting') return;
    if (UI.plan.mode !== 'idle') { UI.plan.mode = 'idle'; UI.plan.recvPick = null; renderActions(); renderHint(); UI.dirty = true; return; }
    resetSelected();
  }
  function onKey(e) {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
    if (UI.screen) {
      if (e.key === 'Escape' && UI.screen !== 'menu' && UI.screen !== 'review') go('back');
      return;
    }
    if (drawKey(e)) return;
    if (UI.state === 'pick' && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); startMatch(); return; }
    if (UI.ff && e.key === 'Escape') { UI.ffStop = true; return; }
    if (UI.state === 'replay') {
      if (e.key === 'ArrowRight') stepReplay(1);
      else if (e.key === 'ArrowLeft') stepReplay(-1);
      else if (e.key === ' ') { e.preventDefault(); autoReplay(!UI.rpPlay); }
      else if (e.key === 'Enter') { e.preventDefault(); autoReplay(false); playReplay(); }
      else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); gotoReplay(e.key === 'Home' ? 0 : UI.turnLog.length - 1); }
      else if (e.key === 'Escape') closeReplay();
      return;
    }
    if (UI.state === 'puzzleDone') {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (UI.match && UI.match.lesson) { if (FC.Tutorial.enter) FC.Tutorial.enter(); } else nextPuzzle(); }
      else if (e.key === 'h' || e.key === 'H' || e.key === 'р' || e.key === 'Р') toggleView();
      return;
    }
    if (UI.state !== 'play') return;
    if (UI.drawOn) return;
    if (quick.keyboard(e)) { e.preventDefault(); return; }
    if (e.repeat && (e.code==='Space'||e.code==='Enter')) return;
    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') { e.preventDefault(); undoTurn(); return; }
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); confirmTurn(); }
    else if (e.key === 'Escape') { if (UI.viewPrev) toggleView(false); else cancelMode(); }
    else if (e.key === 'h' || e.key === 'H' || e.key === 'р' || e.key === 'Р') toggleView();
    else if (!quick.enabled() && (e.key === 's' || e.key === 'S' || e.key === 'ы' || e.key === 'Ы') && hasBall() && !passOnly()) { UI.plan.shotOpen = !UI.plan.shotOpen; renderActions(); }
    else if (e.key === 'Tab' && team()) { e.preventDefault(); cycleSel(e.shiftKey ? -1 : 1); }
  }
  function toggleView(v) {
    if(UI.comboDraft)return;
    if (!UI.lastTurn) return;
    UI.viewPrev = v == null ? !UI.viewPrev : v;
    $('viewbanner').classList.toggle('hidden', !UI.viewPrev);
    const cb = $('chkBest'); if (cb) cb.checked = UI.viewPrev;
    UI.dirty = true;
  }

  // ============================================================ turn
  // План (стрелки в интерфейсе) → действие для движка. null — приказа нет.
  function planToUa(i, pl) {
    const p = UI.match.players[i];
    if (UI.match.ball.owner === i) {
      const b = pl.ball;
      // удар после ведения: игрок заканчивает ход в точке удара, отдельного забега нет
      if (b && (b.kind === 'shot' || feintPass(b) || movePass(b)) && b.mx != null) return { tx: b.mx, ty: b.my, ball: Object.assign({}, b) };
      if (b && (b.kind === 'pass' || b.kind === 'shot')) return { tx: pl.move ? pl.move.tx : p.x, ty: pl.move ? pl.move.ty : p.y, ball: Object.assign({}, b) };
      if (b && b.kind === 'dribble') {
        const bb = Object.assign({}, b);
        if (b.via && b.via.length) bb.via = b.via.map((q) => ({ x: q.x, y: q.y })); else delete bb.via;
        return { tx: b.tx, ty: b.ty, ball: bb };
      }
      return { tx: p.x, ty: p.y, ball: { kind: 'hold', dtype: 'carry', tx: p.x, ty: p.y } };
    }
    if (!pl.move && !pl.touched) return null;
    if (!pl.move && !pl.stay && !pl.air && pl.recv && team() && UI.match.idle === 'auto') return { tx: p.x, ty: p.y, recv: Object.assign({}, pl.recv), autoMove: true };
    const ua = { tx: pl.move ? pl.move.tx : p.x, ty: pl.move ? pl.move.ty : p.y, slide: !!(pl.slide && pl.move), recv: pl.recv ? Object.assign({}, pl.recv) : null };
    if (ua.slide && pl.slideOut) ua.slideOut = true;
    if (pl.poke && !ua.slide && !p.gk) ua.poke = true;
    if (pl.air && !ua.slide && !ua.poke && !p.gk) ua.air = true;
    if (pl.move && pl.move.via && pl.move.via.length) ua.via = pl.move.via.map((q) => ({ x: q.x, y: q.y }));
    if (pl.dive && pl.move && p.gk) { ua.dive = true; ua.slide = false; delete ua.via; }
    return ua;
  }
  async function confirmTurn() {
    if (UI.state === 'waiting') { closeMobileWindow(); duelEdit(); return; }
    if (UI.state !== 'play' || UI.anim || UI.viewPrev) return;
    if(quick.active() || (UI.plan?.mode==='recv' && UI.plan.recvPick && !UI.plan.recv)){toast('Укажите цель или нажмите Esc');return;}
    closeMobileWindow();
    if(UI.comboDraft){comboSave();return;}
    if (team()) { confirmTeamTurn(); return; }
    const m = UI.match, u = m.userIdx, pu = m.players[u];
    const pl = UI.plan;
    // обучение: ход засчитывается, только если сделано то, что просит урок
    if (m.lesson && FC.Tutorial) { const ck = FC.Tutorial.check(UI); if (!ck.ok) { toast(ck.msg); return; } }
    if (hasBall() && passOnly() && !(pl.ball && pl.ball.kind === 'pass')) { toast(RESTART_NAMES[restartType()] + ': нужно отдать пас — нажмите на партнёра'); return; }
    const snap = takeSnapshot();
    const ua = planToUa(u, pl) || { tx: pu.x, ty: pu.y, slide: false };
    if (pl.call && !hasBall()) ua.call = true;
    const w = W(), pos = P();
    const desc = FC.AI.describe(m, w, pos.x, pos.y, ua);
    const before = { x: pos.x, y: pos.y, ball: Object.assign({}, m.ball), minute: FC.Engine.minute(m), down: m.players.map((p) => p.down) };
    let out;
    UI.state='thinking';renderActions();$('hintbar').textContent='Расчёт соперника…';
    try { out = await FC.Engine.playTurnAsync(m, ua); } catch (err) { if(UI.match!==m)return;console.error(err); UI.state='play';renderActions();toast('Ошибка движка: ' + err.message); return; }
    if(UI.match!==m)return;
    const tgX = Float64Array.from(out.plan.acts.map((a) => a.tx)), tgY = Float64Array.from(out.plan.acts.map((a) => a.ty));
    tgX[u] = ua.tx; tgY[u] = ua.ty;
    UI.lastTurn = { before, ua, eval: out.eval, desc, events: out.res.events, anim: out.res.anim, goalFor: out.res.goalFor, targets: { x: tgX, y: tgY } };
    UI.turnLog.push(UI.lastTurn); FC.Social.castTurn();
    UI.history.unshift({ minute: before.minute, cls: out.eval.cls, desc, events: out.res.events.filter((e) => e.type !== 'pass').map((e) => e.text) });
    UI.undo = m.puzzle || m.lesson ? null : snap; if (m.train) UI.undoStack.push(snap);
    startAnim(out);
  }
  // Борта вокруг поля: «Дворовый» и «Турнирный» (он есть только в 5×5)
  const hasWalls = (c) => c.rules === 'street' || (c.rules === 'cup' && c.mode === '5v5');
  function confirmTeamTurn() {
    const m = UI.match, c = m.ball.owner, r = restartType();
    const input = {};
    for (const k of Object.keys(UI.orders)) { const i = +k; const ua = planToUa(i, UI.orders[i]); if (ua) input[i] = ua; }
    if (c >= 0 && m.ctrl[c] && PASS_ONLY[r] && !(input[c] && input[c].ball.kind === 'pass')) {
      select(c);
      toast(RESTART_NAMES[r] + ': владелец мяча №' + m.players[c].num + ' должен отдать пас — кликните по партнёру');
      return;
    }
    const cupMsg = FC.Engine.cupBoxCheck(m, input);
    if (cupMsg) { toast(cupMsg); return; }
    if (m.duel) { duelSubmit(input); return; }
    const pos = P();
    const before = { x: pos.x, y: pos.y, ball: Object.assign({}, m.ball), minute: FC.Engine.minute(m), down: m.players.map((p) => p.down) };
    const snap = takeSnapshot();
    UI.state = 'thinking';
    syncMobile();
    closePassMenu();
    $('actions').querySelectorAll('button,select').forEach((b) => (b.disabled = true));
    $('hintbar').innerHTML = '<span>Анализ решений…</span>';
    FC.Engine.playTeamTurnAsync(m, input, (d, t) => { if(UI.match===m)$('hintbar').innerHTML = `<span>Анализ решений: ${d}/${t} игроков…</span>`; })
      .then((out) => {
        if(UI.match!==m)return;
        const ev = out.eval;
        const desc = ev.items.length ? 'Оценено игроков: ' + ev.items.length : 'Без оценки: игроки играли сами';
        UI.lastTurn = { before, orders: out.orders, eval: ev, desc, events: out.res.events, anim: out.res.anim, goalFor: out.res.goalFor, team: true, targets: ev.targets };
        UI.turnLog.push(UI.lastTurn); FC.Social.castTurn();
        UI.history.unshift({ minute: before.minute, cls: ev.cls, acc: ev.acc, items: ev.items.map((it) => ({ num: it.num, cls: it.ev.cls })), desc, events: out.res.events.filter((e) => e.type !== 'pass').map((e) => e.text) });
        UI.undo = snap; if (m.train) UI.undoStack.push(snap);
        startAnim(out);
      })
      .catch((err) => { if(UI.match!==m)return;console.error(err); toast('Ошибка движка: ' + err.message); UI.state = 'play'; renderActions(); renderHint(); });
  }
  // ---- откат на один ход: снимок всего, что меняет ход, плюс ваши стрелки
  function takeSnapshot() {
    const m = UI.match;
    return {
      comboQueue: UI.comboQueue ? FC.Combos.copy(UI.comboQueue) : null,
      tactics: m.tactics ? FC.Combos.copy(m.tactics) : null,
      players: m.players.map((p) => ({ x: p.x, y: p.y, down: p.down, stunned: p.stunned || 0, stamina:p.stamina, cd: p.cd ? Object.assign({}, p.cd) : null })),
      ball: Object.assign({}, m.ball), score: m.score.slice(), turn: m.turn,
      cupS: m.cupS ? JSON.parse(JSON.stringify(m.cupS)) : null, maxTurns: m.maxTurns,
      restart: m.restart ? Object.assign({}, m.restart) : null,
      histLen: m.history.length, over: m.over, stats: JSON.parse(JSON.stringify(m.stats)),
      uiHistory: UI.history.slice(), lastTurn: UI.lastTurn,
      plan: JSON.parse(JSON.stringify(UI.plan || {})), orders: team() ? JSON.parse(JSON.stringify(UI.orders || {})) : null, sel: UI.sel,
      logLen: (UI.turnLog || []).length, advLen: (UI.advHist || []).length
    };
  }
  function undoTurn() {
    if(UI.comboDraft){toast('Сначала завершите планирование комбинации');return;}
    const m = UI.match, s = UI.undo;
    if (!m || UI.state !== 'play' || UI.anim || m.over) return;
    if (m.duel) { toast('В матче с другом ходы не отменяются'); return; }
    if (!s) { toast(m.train ? 'Это начало матча — отменять больше нечего' : 'Отменить можно только один, последний ход'); return; }
    if (!m.undos && !m.train && !confirm('Отменить последний ход и сыграть его иначе?\n\nМатч с откатами не меняет рейтинг Эло (как партия с «переходами» в шахматах).')) return;
    m.undos = (m.undos || 0) + 1;
    s.players.forEach((p, i) => Object.assign(m.players[i], p));
    if(s.tactics)m.tactics=s.tactics;UI._W=null;
    m.ball = s.ball; m.score = s.score; m.turn = s.turn; m.restart = s.restart;
    if (s.cupS) { m.cupS = s.cupS; m.maxTurns = s.maxTurns; }
    m.history.length = s.histLen; m.over = s.over; m.stats = s.stats;
    UI.comboQueue=s.comboQueue?FC.Combos.copy(s.comboQueue):null;
    UI.history = s.uiHistory; UI.lastTurn = s.lastTurn; UI.undo = null; UI.hintAct = null; UI.threats = null;
    if (m.train && UI.undoStack) { UI.undoStack.pop(); UI.undo = UI.undoStack[UI.undoStack.length - 1] || null; }
    if (UI.turnLog) UI.turnLog.length = s.logLen;
    if (UI.advHist) UI.advHist.length = s.advLen;
    UI.viewPrev = false; $('viewbanner').classList.add('hidden');
    closePassMenu();
    if (team()) { UI.orders = s.orders || {}; UI.sel = s.sel; UI.plan = ensureOrder(UI.sel); } else UI.plan = Object.assign(newPlan(), s.plan);
    UI.plan.mode = 'idle'; UI.plan.recvPick = null;
    UI.gifs = [];
    refreshAll();
    if (UI.lastTurn) { renderAnalysis(); renderCoachBox(); } else { $('analysis').classList.add('hidden'); $('coachbox').classList.add('hidden'); }
    UI.dirty = true;
    toast('Ход отменён — ваши стрелки на месте, сыграйте иначе');
  }
  UI.undoTurn = undoTurn;

  // ---- тренировка: подсказка лучшего хода и замыслы соперника (как в учебных партиях на шахматных сайтах)
  async function trainPrep(m) {
    const prep = await FC.Engine.prepareAsync(m);
    return UI.match === m && UI.state === 'play' && !UI.anim ? prep : null;
  }
  async function showHint() {
    const m = UI.match;
    if (!m || !m.train || UI.state !== 'play' || UI.anim || m.over) return;
    const own = (i) => i >= 0 && (team() ? m.ctrl[i] : i === m.userIdx);
    const u = !team() ? m.userIdx : own(UI.sel) ? UI.sel : own(m.ball.owner) ? m.ball.owner : -1;
    if (u < 0) { toast('Выберите своего игрока — подсказка будет для него'); return; }
    toast('💡 Ищу лучший ход…');
    let prep;
    try { prep = await trainPrep(m); } catch (e) { console.error(e); toast('Не удалось рассчитать подсказку'); return; }
    if (!prep) return;
    const pu = m.players[u], mine = (team() ? planToUa(u, UI.orders[u] || {}) : planToUa(u, UI.plan)) || { tx: pu.x, ty: pu.y, slide: false };
    let ev;
    try { ev = FC.AI.evaluatePlayer(m, prep.W, prep.plan, u, mine, team() ? { team: true } : undefined); } catch (e) { console.error(e); toast('Не удалось рассчитать подсказку'); return; }
    if (!ev || !ev.best) { toast('Подсказки для этого игрока нет'); return; }
    UI.hintAct = { m, turn: m.turn, u, act: ev.best };
    let d = ''; try { d = FC.AI.describe(m, prep.W, prep.plan.px, prep.plan.py, ev.best, u); } catch (e) { d = ''; }
    toast('💡 №' + pu.num + (ev.bestIsChosen ? ': ваш план и есть лучший ход' : ': ' + (d || 'бирюзовая стрелка — лучший ход')));
    UI.dirty = true;
  }
  async function toggleThreats() {
    const m = UI.match;
    if (!m || !m.train) return;
    if (UI.threats) { UI.threats = null; renderActions(); UI.dirty = true; return; }
    let prep;
    try { prep = await trainPrep(m); } catch (e) { console.error(e); toast('Не удалось рассчитать'); return; }
    if (!prep) return;
    const foe = 1 - m.userTeam;
    UI.threats = { m, turn: m.turn, acts: prep.plan.acts.map((a, i) => (m.players[i].team === foe ? a : null)) };
    toast('⚠ Оранжевым — что сейчас задумал соперник. Ваш ход может это изменить');
    renderActions(); UI.dirty = true;
  }

  function startAnim(out, speedK) {
    UI.hintAct = null; UI.threats = null;
    quick.clear();
    $('coachbox').classList.add('hidden'); UI.gifs = [];
    UI.viewPrev = false; $('viewbanner').classList.add('hidden');
    const stS = FC.Profile.settings(), act = out.res.act;
    let dur = (SPEED[stS.speed] || 950) * (speedK || 1) * FC.relayScale(out.res.anim.ball);
    const isShot = !!(act && act.kind === 'shot');
    if (act && UI.lastTurn) UI.lastTurn.motion = { kind: act.kind, type: act.type, dtype: act.dtype, via: out.res.o?.recvFail ? undefined : out.res.o?.via?.kind };
    UI.anim = { t0: performance.now(), dur, a: out.res.anim, shot: isShot, act };
    if (act && (act.kind === 'pass' || act.kind === 'shot')) {
      const T = act.kind === 'pass' ? FC.PASS_TYPES[act.type] : FC.SHOT_TYPES[act.type];
      FC.Sound.kick(isShot ? 1 : (T && T.loft ? 0.75 : 0.5), (T && T.t0 ? T.t0 : 0) * dur / 1000);
      const relays=out.res.anim.ball.filter(k=>k.touch!=null);
      for(const k of relays) FC.Sound.kick(.45,k.t*dur/1000);
      if (!relays.length && out.res.o && out.res.o.via) FC.Sound.kick(0.45, 0.55 * dur / 1000);
    }
    UI.state = 'anim';
    resetPlan();
    $('actions').querySelectorAll('button').forEach((b) => (b.disabled = true));
    renderHint();
  }
  function finishAnim() {
    const lt = UI.lastTurn;
    UI.anim = null;
    const evT = new Set(lt.events.map((e) => e.type));
    if (lt.goalFor >= 0) {
      const ours = lt.goalFor === UI.match.userTeam;
      FC.Sound.goal(ours);
    } else {
      if (evT.has('save') || evT.has('miss')) FC.Sound.ooh();
      if (evT.has('tkl') || evT.has('int')) FC.Sound.tackle();
      if (evT.has('foul') || evT.has('off') || evT.has('out')) FC.Sound.whistle(1);
    }
    if (lt.goalFor >= 0) {
      UI.state = 'goal';
      const gf = $('goalflash');
      gf.textContent = lt.goalFor === UI.match.userTeam ? 'ГОЛ!' : 'ГОЛ соперника';
      gf.classList.remove('hidden');
      const m = UI.match;
      setTimeout(() => { gf.classList.add('hidden'); if (UI.match === m) afterTurn(); }, 1600);
    } else afterTurn();
  }
  function afterTurn() {
    UI.state = 'play';
    const lt = UI.lastTurn;
    for (const e of lt.events) if (e.type !== 'pass' || e.text.includes('(вы)')) toast(e.text, e.type === 'goal' ? 'goal' : '');
    resetPlan();
    comboAdvance();
    UI.cbOpen = false; UI.anOpen = false;
    refreshAll();
    renderAnalysis();
    renderCoachBox();
    if (UI.advHist) UI.advHist.push({ E: UI.lastE || 0, goal: lt.goalFor });
    FC.Sound.grade(lt.eval?.cls);
    if (UI.match.duel) duelPaint();
    UI.dirty = true;
    if (UI.match.puzzle) puzzleResult();
    else if (UI.match.lesson) FC.Tutorial.after(UI);
    else if (UI.match.over) { const m = UI.match; setTimeout(() => { if (UI.match === m) showReview(); }, 1100); }
  }

  // ============================================================ loop & draw
  function loop(now) {
    if (UI.anim && now - UI.anim.t0 >= UI.anim.dur) {
      UI.dirty = true;
      if (UI.anim.replay) replayAnimEnd(); else finishAnim();
    }
    const fxOn = !!UI.fx || !!UI.netFx || (UI.popT && now - UI.popT < 650);
    if (UI.dirty || UI.anim || fxOn) { draw(now); UI.dirty = false; }
    if (UI.gifs && UI.gifs.length && !UI.anim && now - (UI.gifT || 0) > 66) {
      UI.gifT = now;
      for (const gf of UI.gifs) if (!gf.done) drawGif(gf, now);
    }
    requestAnimationFrame(loop);
  }
  const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

  function ballAt(a, t, px, py) {
    const kf = a.ball;
    if (!kf || !kf.length) return null;
    if (t <= kf[0].t) {
      const k = kf[0];
      return k.att != null ? { x: px[k.att], y: py[k.att], lift: 0 } : { x: k.x, y: k.y, lift: 0 };
    }
    for (let i = 1; i < kf.length; i++) {
      if (t <= kf[i].t) {
        const k0 = kf[i - 1], k1 = kf[i];
        if (k0.att != null && k1.att != null) return { x: px[k1.att], y: py[k1.att], lift: 0 };
        const u = (t - k0.t) / Math.max(1e-6, k1.t - k0.t);
        const x0 = k0.att != null ? px[k0.att] : k0.x, y0 = k0.att != null ? py[k0.att] : k0.y;
        const arc=4*u*(1-u);
        const x=x0+(k1.x-x0)*u+(k1.bowX||0)*arc, y=y0+(k1.y-y0)*u+(k1.bowY||0)*arc;
        let lift = 0;
        if (k1.loft) { const len = Math.hypot(k1.x - x0, k1.y - y0); lift = 4 * FC.flightHeight(len,k1.high,y0,k1.y) * u * (1 - u); }
        return { x, y, lift };
      }
    }
    const caught = a.fx?.find(f => f.kind === 'catch' && f.i === a.owner && f.i >= 0);
    if (caught) return FC.Presentation.keeperPose(UI, UI.R, caught, FC.Presentation.classicOn() ? t : 1, px, py).ball;
    if (a.owner >= 0) return { x: px[a.owner], y: py[a.owner], lift: 0 };
    const k = kf[kf.length - 1];
    return { x: k.x, y: k.y, lift: 0 };
  }
  // ---- позиции игроков в анимации: изогнутые пути — по длине дуги; короткие пробежки
  // заканчиваются раньше (скорость у всех похожая), владелец мяча — в обычном темпе.
  const animCache = new WeakMap();
  function animPrep(a) {
    let pr = animCache.get(a);
    if (pr) return pr;
    const n = a.from.x.length, carry = new Set(), len = new Float64Array(n), segs = {};
    for (const k of a.ball || []) if (k.att != null) carry.add(k.att);
    let maxD = 0;
    for (let i = 0; i < n; i++) {
      const pts = a.paths && a.paths[i];
      if (pts && pts.length > 2) {
        const cum = [0]; let L = 0;
        for (let k = 1; k < pts.length; k++) { L += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]); cum.push(L); }
        segs[i] = { pts, cum, L }; len[i] = L;
      } else len[i] = Math.hypot(a.to.x[i] - a.from.x[i], a.to.y[i] - a.from.y[i]);
      if (len[i] > maxD) maxD = len[i];
    }
    const sc = new Float64Array(n);
    for (let i = 0; i < n; i++) sc[i] = carry.has(i) || maxD < 0.05 ? 1 : M.clamp(len[i] / maxD, 0.45, 1);
    pr = { carry, segs, sc, maxD };
    animCache.set(a, pr);
    return pr;
  }
  function alongPath(sg, f) {
    const d = M.clamp(f, 0, 1) * sg.L, P0 = sg.pts, cum = sg.cum;
    for (let k = 1; k < P0.length; k++) {
      if (d <= cum[k] || k === P0.length - 1) {
        const l = cum[k] - cum[k - 1] || 1, u = M.clamp((d - cum[k - 1]) / l, 0, 1);
        return [P0[k - 1][0] + (P0[k][0] - P0[k - 1][0]) * u, P0[k - 1][1] + (P0[k][1] - P0[k - 1][1]) * u];
      }
    }
    return P0[P0.length - 1];
  }
  function animPos(a, t, e, px, py) {
    const pr = animPrep(a), n = px.length;
    for (let i = 0; i < n; i++) {
      let ek;
      // игрок с ведением перед ударом/пасом добегает до точки к моменту удара
      if (a.arrive && a.arrive[i]) ek = Math.min(1, e / a.arrive[i]);
      else if (!UI.rpCinema && pr.sc[i] < 1) ek = ease(Math.min(1, t / pr.sc[i]));
      else ek = e;
      const sg = pr.segs[i];
      if (sg) {
        const q = alongPath(sg, ek), s0 = sg.pts[0], s1 = sg.pts[sg.pts.length - 1];
        // если итоговая точка отличается от конца пути (отбор, остановка), плавно сводим
        px[i] = q[0] + (a.from.x[i] - s0[0]) * (1 - ek) + (a.to.x[i] - s1[0]) * ek;
        py[i] = q[1] + (a.from.y[i] - s0[1]) * (1 - ek) + (a.to.y[i] - s1[1]) * ek;
      } else {
        px[i] = a.from.x[i] + (a.to.x[i] - a.from.x[i]) * ek; py[i] = a.from.y[i] + (a.to.y[i] - a.from.y[i]) * ek;
      }
    }
  }
  // ---- эффекты действий из anim.fx: подкат, прыжок, финты, удар головой / с лёта, штанга, сетка, оглушение
  const FX_DUR = { wall: .19, poke: 0.3, air: 0.4, slide: 0.35, dive: 0.35, feint: 0.5, roulette: 0.35, elastico: 0.32, rainbow: 0.3, header: 0.22, volley: 0.22, post: 0.28 };
  function fxStart(f) {
    if (f.kind === 'post') { if (FC.Sound.post) FC.Sound.post(); else FC.Sound.tackle(); }
    if (f.kind === 'net' && FC.Presentation.actionFx(UI,f)) UI.netFx = { t0: performance.now(), x: f.x, y: f.y };
  }
  function animFx(a, t, now) {
    const out = { pl: {}, world: [] };
    if (!a.fx || !UI.anim) return out;
    const r = UI.R.pr;
    const fired = UI.anim.fired || (UI.anim.fired = {});
    const pf = (i) => out.pl[i] || (out.pl[i] = {});
    a.fx.forEach((f, idx) => {
      if (t >= f.t && !fired[idx]) { fired[idx] = 1; fxStart(f); }
      if (f.kind === 'net' || !FC.Presentation.actionFx(UI,f)) return;
      if (f.kind === 'stun') { if (t >= f.t && f.i != null) pf(f.i).stars = (now / 900) % 1; return; }
      if (f.kind === 'pokeLine') { if (t >= f.t) out.world.push({ kind: 'pokeLine', f, k: Math.min(1, (t - f.t) / 0.12) }); return; }
      const t0 = f.kind === 'header' ? f.t - 0.06 : f.t, dur = FX_DUR[f.kind] || 0.3;
      if (t < t0 || t > t0 + dur) return;
      const k = (t - t0) / dur, bell = Math.sin(Math.PI * k);
      const dx = f.dx || 0, dy = f.dy || 0, ang = Math.atan2(dy, dx);
      if (f.kind === 'slide') {
        const o = pf(f.i); o.ang = ang; o.sx = 1 + 0.55 * bell; o.sy = 1 - 0.18 * bell;
        o.ox = Math.cos(ang) * r * 0.3 * bell; o.oy = Math.sin(ang) * r * 0.3 * bell; o.dust = 1 - k;
      } else if (f.kind === 'dive') {
        const o = pf(f.i); o.ang = ang; o.sx = 1 + 0.8 * bell; o.sy = 1 - 0.22 * bell;
        o.rot = 0.35 * bell * (dx >= 0 ? 1 : -1); o.gloves = k > 0.08 && k < 0.95;
        o.ox = Math.cos(ang) * r * 0.45 * bell; o.oy = Math.sin(ang) * r * 0.45 * bell;
      } else if (f.kind === 'feint') {
        // соперник «купился»: дёргается не туда, над головой — жёлтый вопрос
        const o = pf(f.i); o.q = k < 0.2 ? k / 0.2 : k > 0.8 ? (1 - k) / 0.2 : 1;
        let c = -1; for (const kf of a.ball || []) if (kf.att != null) { c = kf.att; break; }
        if (c < 0 && a.owner >= 0) c = a.owner;
        if (c >= 0) {
          const vx = a.to.x[c] - a.from.x[c], vy = a.to.y[c] - a.from.y[c], vl = Math.hypot(vx, vy);
          const lk = k < 0.6 ? Math.sin(Math.PI * k / 0.6) : 0;
          if (vl > 0.1) { o.ox = -vx / vl * r * 0.6 * lk; o.oy = -vy / vl * r * 0.6 * lk; }
        }
      } else if (f.kind === 'roulette') {
        const o = pf(f.i); o.rot = Math.PI * 2 * ease(k); o.scale = 1 + 0.08 * bell;
        out.world.push({ kind: 'swirl', i: f.i, k, a: bell });
      } else if (f.kind === 'elastico') {
        const o = pf(f.i), w = Math.sin(Math.PI * 4 * k) * (1 - k) * r * 0.55;
        o.ox = -dy * w; o.oy = dx * w;
      } else if (f.kind === 'rainbow') {
        pf(f.i).scale = 1 + 0.06 * bell;
      } else if (f.kind === 'poke') {
        pf(f.i).scale = 1 + 0.15 * bell;
        out.world.push({ kind: 'burst', x: f.x, y: f.y, k });
      } else if (f.kind === 'air') {
        pf(f.i).scale = 1 + 0.3 * bell;
      } else if (f.kind === 'header') {
        pf(f.i).scale = 1 + 0.25 * bell;
      } else if (f.kind === 'volley') {
        if (f.i != null) pf(f.i).scale = 1 + 0.1 * bell;
        out.world.push({ kind: 'burst', x: f.x, y: f.y, k });
      } else if (f.kind === 'post' || f.kind === 'wall') {
        out.world.push({ kind: 'flash', x: f.x, y: f.y, k });
      }
    });
    return out;
  }
  function drawWorldFx(list, px, py) {
    if (!list.length) return;
    const R = UI.R, g = R.ctx, r = R.pr;
    g.save();
    for (const w of list) {
      if (w.kind === 'swirl') {
        const X = R.X(px[w.i]), Y = R.Y(py[w.i]), a0 = Math.PI * 2 * w.k;
        g.globalAlpha = 0.8 * w.a; g.strokeStyle = '#fff'; g.lineWidth = 2.5; g.lineCap = 'round';
        g.beginPath(); g.arc(X, Y, r + 6, a0 - 1.8, a0); g.stroke();
        g.beginPath(); g.arc(X, Y, r + 6, a0 + Math.PI - 1.8, a0 + Math.PI); g.stroke();
      } else if (w.kind === 'pokeLine') {
        const f = w.f;
        g.globalAlpha = 0.85 * w.k; g.strokeStyle = '#ffd166'; g.lineWidth = 4; g.lineCap = 'round';
        g.beginPath(); g.moveTo(R.X(f.x1), R.Y(f.y1)); g.lineTo(R.X(f.x2), R.Y(f.y2)); g.stroke();
      } else if (w.kind === 'burst') {
        const X = R.X(w.x), Y = R.Y(w.y), rr = r * (0.4 + 1.3 * w.k);
        g.globalAlpha = 1 - w.k; g.strokeStyle = '#ffe066'; g.lineWidth = 2.5; g.lineCap = 'round';
        g.beginPath();
        for (let k = 0; k < 8; k++) { const b = k * Math.PI / 4 + 0.3; g.moveTo(X + Math.cos(b) * rr * 0.55, Y + Math.sin(b) * rr * 0.55); g.lineTo(X + Math.cos(b) * rr, Y + Math.sin(b) * rr); }
        g.stroke();
      } else if (w.kind === 'flash') {
        const X = R.X(w.x), Y = R.Y(w.y), rr = r * (0.6 + 1.8 * w.k);
        const gr = g.createRadialGradient(X, Y, 0, X, Y, rr);
        gr.addColorStop(0, 'rgba(255,255,255,' + (0.95 * (1 - w.k)).toFixed(2) + ')'); gr.addColorStop(1, 'rgba(255,255,255,0)');
        g.globalAlpha = 1; g.fillStyle = gr; g.beginPath(); g.arc(X, Y, rr, 0, Math.PI * 2); g.fill();
        g.globalAlpha = 1 - w.k; g.strokeStyle = '#fff'; g.lineWidth = 2;
        g.beginPath();
        for (let k = 0; k < 6; k++) { const b = k * Math.PI / 3; g.moveTo(X + Math.cos(b) * rr * 0.7, Y + Math.sin(b) * rr * 0.7); g.lineTo(X + Math.cos(b) * rr * 1.15, Y + Math.sin(b) * rr * 1.15); }
        g.stroke();
      }
    }
    g.restore();
  }
  function ballOffset(m, i, px, py) {
    const p = m.players[i];
    const dir = p.team === 0 ? 1 : -1;
    if (p.gk && Model.keeperHands(W(), i, px[i], py[i]))
      return { x: px[i] + dir * UI.R.pr * 0.82 / UI.R.s, y: py[i] - UI.R.pr * 0.35 / UI.R.s };
    const o = (UI.R.pr * 0.75) / UI.R.s;
    return { x: px[i] + dir * o, y: py[i] + o * 0.55 };
  }

  function draw(now) {
    const R = UI.R; if (!R.m) return;
    R.begin(); R.drawPitch();
    const st = FC.Profile.settings();
    if (UI.state === 'pick' && UI.preview) {
      UI.preview.players.forEach((p, i) => {
        R.player(p, p.x, p.y, { labels: p.team === 0 || st.labels, alpha: p.team === 1 ? 0.35 : 1, highlight: UI.hover === i && p.team === 0 });
      });
      return;
    }
    const m = UI.match; if (!m) return;
    R.defer = []; // подсказки (тип удара, «в створ», «точный пас»…) рисуем поверх игроков
    const n = m.players.length;
    let px, py, ballPos = null, fxs = null, hidden = -1;
    if (UI.anim) {
      const a = UI.anim.a;
      const t = M.clamp((now - UI.anim.t0) / UI.anim.dur, 0, 1), e = UI.rpCinema || a.ball?.some(k=>k.touch!=null) ? t : ease(t);
      px = new Float64Array(n); py = new Float64Array(n);
      animPos(a, t, e, px, py);
      fxs = animFx(a, t, now);
      ballPos = ballAt(a, e, px, py);
      hidden = FC.Presentation.motion(UI,R,a,e,px,py,ballPos,fxs.pl,ballAt) ?? -1;
      const save = a.fx?.find(f => f.kind === 'catch' || f.kind === 'parry');
      if (save && m.players[save.i]?.gk && FC.Presentation.classicOn()) {
        fxs.pl[save.i] = FC.Presentation.keeperPose(UI,R,save,e,px,py).body;
      }
      // ваш ход — полупрозрачной стрелкой (в повторе и «Матче целиком» — без стрелок)
      if (!UI.rpCinema && !UI.anim.replay && hidden < 0) drawTurnActs(UI.lastTurn, 0.35, false);
    } else if (UI.state === 'goal' || UI.rpHold) {
      const a = UI.lastTurn.anim; px = a.to.x; py = a.to.y;
      ballPos = ballAt(a, 1, px, py);
    } else if (UI.viewPrev && UI.lastTurn) {
      const b = UI.lastTurn.before; px = b.x; py = b.y;
      ballPos = b.ball.owner >= 0 ? ballOffset(m, b.ball.owner, px, py) : { x: b.ball.x, y: b.ball.y };
    } else {
      const p = P(); px = p.x; py = p.y;
      ballPos = m.ball.owner >= 0 ? ballOffset(m, m.ball.owner, px, py) : { x: m.ball.x, y: m.ball.y };
    }
    const live = (UI.state === 'play' || UI.state === 'waiting') && !UI.viewPrev;
    if (live && m.lesson && FC.Tutorial) FC.Tutorial.draw(R, m, now);
    // линия офсайда
    if (live && st.offside && m.rules === 'fifa' && m.ball.owner >= 0) {
      const t = m.players[m.ball.owner].team;
      const w = W(), v = Math.max(Model.offsideLine(w, px, py, t), Model.fx(w, t, px[m.ball.owner]));
      R.vline(t === 0 ? v : m.m.L - v, t === m.userTeam ? C().offside : 'rgba(255,170,170,0.9)');
    }
    // в обороне: самые опасные варианты паса владельца мяча (красный пунктир)
    if (live && st.lanes !== false && m.ball.owner >= 0 && m.players[m.ball.owner].team !== m.userTeam) drawThreatLanes(px, py);
    // следы прошлого хода
    if (live && st.trails && UI.lastTurn && UI.lastTurn.goalFor < 0) {
      const a = UI.lastTurn.anim;
      const g = R.ctx;
      g.save(); g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 2; g.setLineDash([2, 5]);
      for (let i = 0; i < n; i++) {
        if (Math.hypot(a.to.x[i] - a.from.x[i], a.to.y[i] - a.from.y[i]) < 0.8) continue;
        const pth = a.paths && a.paths[i];
        g.beginPath(); g.moveTo(R.X(a.from.x[i]), R.Y(a.from.y[i]));
        if (pth && pth.length > 2) for (let k = 1; k < pth.length - 1; k++) g.lineTo(R.X(pth[k][0]), R.Y(pth[k][1]));
        g.lineTo(R.X(a.to.x[i]), R.Y(a.to.y[i])); g.stroke();
      }
      g.restore();
    }
    if (live && cu() >= 0) {
      const u = cu();
      const Rr = toolRadius();
      R.circleW(px[u], py[u], Rr, 'rgba(255,255,255,0.7)', C().reach, [6, 5]);
      if (UI.plan.mode === 'pickPassPoint' && UI.plan.passTo >= 0) {
        const j = UI.plan.passTo;
        R.circleW(px[j], py[j], FC.AI.freeRadius(W(), j), 'rgba(255,255,255,0.8)', 'rgba(142,28,28,0.06)', [3, 6]);
        R.circleW(px[j], py[j], FC.AI.radius(W(), j), 'rgba(142,28,28,0.85)', 'rgba(142,28,28,0.10)', [5, 4]);
      }
      if (UI.plan.mode === 'aimShot') {
        const mm = m.m, gx = m.players[u].team === 0 ? mm.L : 0;
        const g = R.ctx;
        g.save(); g.strokeStyle = 'rgba(229,83,26,0.9)'; g.lineWidth = 3; g.setLineDash([4, 4]);
        g.beginPath(); g.moveTo(R.X(gx), R.Y(mm.W / 2 - mm.goalW / 2)); g.lineTo(R.X(gx), R.Y(mm.W / 2 + mm.goalW / 2)); g.stroke(); g.restore();
      }
      if (hasBall() && UI.plan.ball && UI.plan.ball.kind === 'shot') drawShotCone(px, py, u, UI.plan.ball);
      if (hasBall() && UI.plan.ball && UI.plan.ball.kind === 'pass' && (UI.plan.mode !== 'pickPassPoint' || UI.plan.ball.free)) {
        const b = UI.plan.ball;
        const tg = b.qx != null ? [b.qx, b.qy] : (team() ? liveTgt({ x: px, y: py })(b.to) : [px[b.to], py[b.to]]);
        drawPassPreview(px, py, u, b, tg);
      }
      const rpk = UI.plan.mode === 'recv' && UI.plan.recvPick ? FC.RECV_TYPES[UI.plan.recvPick].pick : null;
      if (rpk === 'aim') {
        // удар с лёта: подсвечиваем створ чужих ворот, как при прицеле удара
        const mm = m.m, gx = m.players[u].team === 0 ? mm.L : 0, g = R.ctx;
        g.save(); g.strokeStyle = 'rgba(229,83,26,0.9)'; g.lineWidth = 3; g.setLineDash([4, 4]);
        g.beginPath(); g.moveTo(R.X(gx), R.Y(mm.W / 2 - mm.goalW / 2)); g.lineTo(R.X(gx), R.Y(mm.W / 2 + mm.goalW / 2)); g.stroke(); g.restore();
      } else if (rpk) {
        const sp = recvSpot(u);
        R.circleW(sp[0], sp[1], recvR(UI.plan.recvPick), 'rgba(123,44,191,0.85)', 'rgba(123,44,191,0.08)', [5, 4]);
      }
      if (UI.oppPreview) {
        const g = R.ctx, X = R.X(UI.oppPreview.x), Y = R.Y(UI.oppPreview.y);
        g.save(); g.strokeStyle = C().run; g.lineWidth = 2.5; g.setLineDash([4, 3]);
        g.beginPath(); g.arc(X, Y, R.pr * 0.9, 0, Math.PI * 2); g.stroke();
        g.setLineDash([]); g.beginPath(); g.moveTo(R.X(px[u]), R.Y(py[u])); g.lineTo(X, Y); g.globalAlpha = 0.5; g.stroke(); g.restore();
      }
      if (!team()) drawAct({ x: px, y: py }, planAct(), 1, false);
    }
    if (live && team()) {
      const pos = { x: px, y: py }, tgt = liveTgt(pos);
      for (const k of Object.keys(UI.orders)) {
        const i = +k;
        drawAct(pos, planActOf(i, pos), i === UI.sel ? 1 : 0.8, false, i, tgt);
      }
    }
    if (live && UI.threats && UI.threats.m === m && UI.threats.turn === m.turn) {
      const cols = C(), keep = { run: cols.run, pass: cols.pass, shot: cols.shot }, pos = { x: px, y: py };
      cols.run = cols.pass = cols.shot = '#d9480f';
      try { UI.threats.acts.forEach((a, i) => { if (a) drawAct(pos, a, 0.7, false, i, (j) => [UI.threats.acts[j] ? UI.threats.acts[j].tx : px[j], UI.threats.acts[j] ? UI.threats.acts[j].ty : py[j]]); }); } finally { Object.assign(cols, keep); }
    }
    if (live && UI.hintAct && UI.hintAct.m === m && UI.hintAct.turn === m.turn) drawAct({ x: px, y: py }, UI.hintAct.act, 0.95, true, UI.hintAct.u, team() ? liveTgt({ x: px, y: py }) : undefined);
    if (live) {
      // ручки изгиба у стрелки выбранного игрока
      const bh = bendHandles();
      if (bh) R.pathHandles(bh.mids.map((q) => [q.x, q.y]), bh.pts.slice(1, 1 + bh.nv), bh.o.kind==='pass' ? C().pass : C().run);
    }
    if (UI.viewPrev && UI.lastTurn && !UI.anim?.replay) {
      if (UI.lastTurn.other) drawTurnActs({ team: true, before: UI.lastTurn.before, orders: UI.lastTurn.other }, 0.35, false);
      drawTurnActs(UI.lastTurn, 1, false);
      if (UI.lastTurn.team) {
        const tgt = lastTgt(UI.lastTurn);
        for (const it of UI.lastTurn.eval.items) if (!it.ev.bestIsChosen) drawAct(UI.lastTurn.before, it.ev.best, 0.95, true, it.i, tgt);
      } else drawAct(UI.lastTurn.before, UI.lastTurn.eval.best, 0.95, true);
    }
    const late = R.defer || [];
    R.defer = null;
    // колыхание сетки после гола (идёт и после конца анимации, пока горит «ГОЛ!»)
    if (UI.netFx) {
      const k = (now - UI.netFx.t0) / 1000;
      if (k >= 1) UI.netFx = null;
      else R.netRipple(UI.netFx.x, UI.netFx.y, (1 - k) * (0.6 + 0.4 * Math.cos(k * 16)));
    }
    // игроки; оглушённый после длинного финта — со звёздочками (в анимации — с момента финта)
    for (let i = 0; i < n; i++) {
      const p = m.players[i];
      const hl = live && UI.hover === i && i !== cu() && (team() ? mine(i) : hasBall() && p.team === m.userTeam);
      const pp = UI.viewPrev ? Object.assign({}, p, { down: UI.lastTurn.before.down[i], stunned: 0 }) : p;
      if (i === hidden) continue;
      R.player(pp, px[i], py[i], { labels: st.labels, highlight: hl, sel: live && team() && i === UI.sel, stun: !!pp.stunned, stars: !fxs?.pl[i]?.stars, fx: fxs ? fxs.pl[i] : null });
    }
    if (UI.anim?.replay) {
      const t=M.clamp((now-UI.anim.t0)/UI.anim.dur,0,1);
      FC.Presentation.replayMarks(R,UI.anim.marks,t,px,py,hidden);
    }
    if (fxs) drawWorldFx(fxs.world.filter(f => f.i !== hidden), px, py);
    if (ballPos) {
      R.ctx.save();
      R.ball(ballPos.x, ballPos.y, ballPos.lift || 0, ballPos.spin);
      R.ctx.restore();
    }
    if (UI.lastTurn && !UI.anim?.replay && (live || UI.viewPrev)) {
      const pk = UI.popT && live ? M.clamp((now - UI.popT) / 450, 0, 1) : 1;
      const sc = pk < 1 ? (pk < 0.4 ? 0.2 + pk / 0.4 * 1.4 : 1.6 - 0.6 * (pk - 0.4) / 0.6) : 1;
      if (UI.lastTurn.team) { for (const it of UI.lastTurn.eval.items) R.badge(px[it.i], py[it.i], it.ev.cls, sc); } else R.badge(px[m.userIdx], py[m.userIdx], UI.lastTurn.eval.cls, sc);
    }
    FC.Marks.draw(R);
    if (late.length) {
      // препятствия: фишки игроков, их подписи ролей и мяч
      const obs = [];
      for (let i = 0; i < n; i++) {
        obs.push({ x: R.X(px[i]), y: R.Y(py[i]), r: R.pr + 3 });
        if (st.labels) obs.push({ x: R.X(px[i]), y: R.Y(py[i]) + R.pr + 9, r: 8 });
      }
      if (ballPos) obs.push({ x: R.X(ballPos.x), y: R.Y(ballPos.y), r: 7 });
      R.flushLabels(late, obs);
    }
    quick.overlay(R,px,py);
  }
  function drawThreatLanes(px, py) {
    const m = UI.match, R = UI.R, w = W(), c = m.ball.owner, ot = m.players[c].team, mm = m.m;
    const cand = [];
    m.players.forEach((p, i) => {
      if (p.team !== ot || i === c || p.gk) return;
      if (Math.hypot(px[i] - px[c], py[i] - py[c]) > mm.passMax) return;
      cand.push({ i, v: Model.xT(w, ot, px[i], py[i]) });
    });
    cand.sort((a, b) => b.v - a.v);
    const top = cand.slice(0, 4), vmax = top.length ? top[0].v || 1e-6 : 1;
    const g = R.ctx;
    g.save(); g.lineWidth = 2; g.setLineDash([3, 5]);
    for (const x of top) {
      const a = 0.25 + 0.5 * Math.max(0, x.v / vmax);
      g.strokeStyle = 'rgba(190,20,20,' + a.toFixed(2) + ')';
      g.beginPath(); g.moveTo(R.X(px[c]), R.Y(py[c])); g.lineTo(R.X(px[x.i]), R.Y(py[x.i])); g.stroke();
    }
    g.restore();
  }
  // разброс паса: красное пятно — куда может прийти мяч, белый пунктир — где партнёр справится с ним
  function drawPassPreview(px, py, u, b, tg) {
    const R = UI.R, g = R.ctx;
    let pv;
    // ведение → пас: разброс считаем из точки, откуда уйдёт пас
    if (movePass(b)) { px = Float64Array.from(px); py = Float64Array.from(py); px[u] = b.mx; py[u] = b.my; }
    try { pv = Model.passPreview(W(), px, py, u, tg[0], tg[1], b.type); } catch (e) { return; }
    const X = R.X(tg[0]), Y = R.Y(tg[1]);
    g.save();
    g.beginPath(); g.arc(X, Y, Math.max(4, pv.sigma * 1.5 * R.s), 0, Math.PI * 2); g.fillStyle = 'rgba(142,28,28,0.16)'; g.fill();
    g.setLineDash([4, 4]); g.lineWidth = 1.5; g.strokeStyle = 'rgba(255,255,255,0.9)';
    g.beginPath(); g.arc(X, Y, pv.Rc * R.s, 0, Math.PI * 2); g.stroke();
    g.restore();
    R.label('точный пас ≈ ' + Math.round(pv.pAcc * 100) + '%', X, Y + pv.Rc * R.s + 12, { size: 11, bold: true, color: '#8e1c1c' });
  }
  // ---- приём мяча
  const recvR = (k) => FC.RECV_TYPES[k].pick === 'mate'
    ? FC.passRange(UI.match.m, FC.PASS_TYPES[k === 'onetouchHigh' || incomingLoft(cu()) ? 'firstLoft' : 'first'])
    : UI.match.m.dribR * (k === 'dummy' ? 0.9 : 0.6);
  // где игрок примет мяч: точка паса в зону, его забег или текущее место
  // куда адресат добежит за этот ход, если пас отдан ему на ход
  const runSpot = (b, p) => { const w = W(), q = P(); return FC.AI.clampTo(w, b.to, q.x, q.y, b.qx, b.qy, FC.AI.radius(w, b.to)); };
  function recvSpot(i) {
    const m = UI.match, p = m.players[i];
    if (team()) {
      const co = UI.orders[m.ball.owner];
      if (co && co.ball && co.ball.kind === 'pass' && co.ball.to === i && co.ball.qx != null) return runSpot(co.ball, p);
      const o = UI.orders[i];
      return o && o.move ? [o.move.tx, o.move.ty] : [p.x, p.y];
    }
    return UI.plan.move ? [UI.plan.move.tx, UI.plan.move.ty] : [p.x, p.y];
  }
  function setRecvPoint(x, y) {
    const k = UI.plan.recvPick; if (!k) return;
    const [sx, sy] = recvSpot(cu());
    let dx = x - sx, dy = y - sy;
    const Rr = recvR(k), l = Math.hypot(dx, dy);
    if (l > Rr) { dx *= Rr / l; dy *= Rr / l; }
    UI.plan.recv = { type: k, dx, dy }; UI.plan.touched = true; UI.dirty = true;
  }
  // удар с лёта / головой: точка в створе чужих ворот (как прицел удара — только в створ)
  function volleyAim(i, x, y) {
    const m = UI.match, mm = m.m, [sx, sy] = recvSpot(i);
    const dir = m.players[i].team === 0 ? 1 : -1, gx = dir > 0 ? mm.L : 0;
    let aimY = (x - sx) * dir > 0.5 ? sy + (y - sy) * (gx - sx) / (x - sx) : y;
    const inner = Math.max(0.1, mm.goalW / 2 - Math.min(0.15, mm.goalW * 0.05));
    return M.clamp(aimY, mm.W / 2 - inner, mm.W / 2 + inner);
  }
  function volleyDefault(i) {
    const m = UI.match, mm = m.m, sy = recvSpot(i)[1];
    return mm.W / 2 + (sy < mm.W / 2 ? 1 : -1) * mm.goalW * 0.3;
  }
  function setRecvAim(x, y) {
    const k = UI.plan.recvPick; if (!k) return;
    UI.plan.recv = { type: k, aimY: volleyAim(cu(), x, y) }; UI.plan.touched = true; UI.dirty = true;
  }
  // каким пасом придёт мяч к игроку i: true — верхом (удар головой), false — низом, null — неизвестно
  function incomingLoft(i) {
    const ords = UI.anim || UI.viewPrev ? (UI.lastTurn && UI.lastTurn.orders) : (team() ? UI.orders : null);
    if (!ords) return null;
    for (const k of Object.keys(ords)) {
      const b = ords[k] && ords[k].ball;
      if (b && b.kind === 'pass' && b.to === i && FC.PASS_TYPES[b.type]) return !!FC.PASS_TYPES[b.type].loft;
    }
    return null;
  }
  function recvClick(X, Y, x, y) {
    const m = UI.match, pl = UI.plan, k = pl.recvPick, RT = FC.RECV_TYPES[k];
    if (RT.pick === 'point') { setRecvPoint(x, y); return; }
    if (RT.pick === 'aim') { setRecvAim(x, y); return; }
    const hit = hitPlayer(X, Y);
    const mate = hit >= 0 && hit !== cu() && m.players[hit].team === m.userTeam;
    const c = m.ball.owner, [sx, sy] = recvSpot(cu());
    const bx = sx - m.players[c].x, by = sy - m.players[c].y, bl = Math.hypot(bx, by) || 1;
    if (mate) {
      if (k === 'dummy') {
        const tg = team() ? liveTgt(P())(hit) : [m.players[hit].x, m.players[hit].y];
        const vx = tg[0] - sx, vy = tg[1] - sy, vl = Math.hypot(vx, vy) || 1;
        if ((vx * bx + vy * by) / (vl * bl) < 0.55) { toast('Пропустить мяч можно только по ходу паса: партнёр должен быть дальше по линии мяча'); return; }
      }
      pl.recv = { type: k, to: hit };
    } else if (RT.pick === 'mate') {
      if (Math.hypot(x - sx, y - sy) < .3) { toast('Укажите точку дальше от игрока'); return; }
      setRecvPoint(M.clamp(x,0,m.m.L), M.clamp(y,0,m.m.W));
      pl.recv.qx = sx + pl.recv.dx; pl.recv.qy = sy + pl.recv.dy;
    } else if (RT.pick === 'both') {
      // в зону: мяч катится дальше по ходу паса
      const L = M.clamp(((x - sx) * bx + (y - sy) * by) / bl, 1, recvR(k));
      pl.recv = { type: k, dx: bx / bl * L, dy: by / bl * L };
    } else { toast('Кликните по партнёру, которому отдать мяч'); return; }
    pl.mode = 'idle'; pl.recvPick = null; pl.touched = true;
    renderActions(); renderHint(); UI.dirty = true;
  }
  function drawRecv(pos, act, alpha, tgt, Rd, u) {
    const R = Rd || UI.R, rv = act.recv, col = '#7b2cbf';
    const RT = FC.RECV_TYPES[rv.type]; if (!RT) return;
    const sp = act.spot || [act.tx, act.ty];
    if (RT.pick === 'aim' || rv.aimY != null) {
      // удар с лёта / головой: короткая стрелка удара от точки приёма в створ
      const m = UI.match, i = u != null ? u : m.userIdx, gx = m.players[i].team === 0 ? m.m.L + 0.3 : -0.3;
      const ay = rv.aimY != null ? rv.aimY : m.m.W / 2, lf = incomingLoft(i);
      const cs = C().shot;
      R.arrow(sp[0], sp[1], gx, ay, cs, { width: 2.5, dash: [5, 4], alpha, trimStart: R.pr * 0.6 });
      if (alpha > 0.5) R.label(lf === true ? 'головой' : lf === false ? 'с лёта' : 'с лёта / головой', (R.X(sp[0]) + R.X(gx)) / 2, (R.Y(sp[1]) + R.Y(ay)) / 2 - 11, { size: 11, bold: true, color: cs });
      return;
    }
    let ex, ey;
    if (rv.to != null) { const t = tgt ? tgt(rv.to) : [pos.x[rv.to], pos.y[rv.to]]; ex = t[0]; ey = t[1]; } else { ex = rv.qx ?? (sp[0] + (rv.dx || 0)); ey = rv.qy ?? (sp[1] + (rv.dy || 0)); }
    R.arrow(sp[0], sp[1], ex, ey, col, { width: 2.5, dash: [5, 4], alpha, trimStart: rv.to != null ? R.pr * 0.6 : 0 });
    if (alpha > 0.5) R.label('приём: ' + RT.short, (R.X(sp[0]) + R.X(ex)) / 2, (R.Y(sp[1]) + R.Y(ey)) / 2 - 11, { size: 11, bold: true, color: col });
  }

  // ============================================================ «Как можно было лучше» (справа сверху на поле)
  function renderCoachBox() {
    const el = $('coachbox'), lt = UI.lastTurn;
    // в уроке обучения оценка хода не нужна: разбор урока — в его карточке
    if (!lt || !UI.match || !lt.eval || lt.eval.auto || UI.match.lesson) { el.classList.add('hidden'); UI.gifs = []; return; }
    const st = FC.Profile.settings();
    el.classList.remove('hidden');
    el.classList.toggle('mini', !!st.coachMin && st.quiet === false);
    if (st.quiet !== false && !UI.cbOpen) {
      // тихий режим: одна строка — оценка и главное; подробности по клику
      const ev = lt.eval, info = ev.cls ? FC.CLASSES[ev.cls] : null;
      let line;
      if (lt.team) {
        const worst = ev.items.slice().sort((a, b) => a.ev.acc - b.ev.acc)[0];
        line = ev.items.length ? 'Ход команды ' + ev.acc + '%' + (worst && !['best', 'great', 'brilliant'].includes(worst.ev.cls) ? ' · №' + worst.num + ': ' + FC.CLASSES[worst.ev.cls].name.toLowerCase() : '') : 'Без оценки';
      } else {
        const better = (ev.text || []).find((t) => t.startsWith('Лучше:'));
        line = info.name + (ev.bestIsChosen ? ' — это был лучший ход' : better ? ' · ' + better : '');
      }
      el.classList.add('mini');
      el.innerHTML = `<button id="cbOpen" class="cb-line" title="${esc(line)}">${info ? `<span class="cls-dot" style="background:${info.color}">${info.sym}</span>` : ''}${esc(line)} ▾</button>`;
      $('cbOpen').onclick = () => { UI.cbOpen = true; renderCoachBox(); };
      UI.gifs = [];
      return;
    }
    if (st.coachMin && st.quiet === false) {
      const info = lt.eval.cls ? FC.CLASSES[lt.eval.cls] : null;
      el.innerHTML = `<button id="cbOpen">${info ? `<span class="cls-dot" style="background:${info.color}">${info.sym}</span>` : ''}Как можно было лучше? ▾</button>`;
      $('cbOpen').onclick = () => { st.coachMin = false; FC.Profile.save(); renderCoachBox(); };
      return;
    }
    const GOOD = ['best', 'great', 'brilliant'];
    const gifs = [];
    UI.gifs = [];
    const block = (ev, who, desc) => {
      const ci = FC.CLASSES[ev.cls], good = GOOD.includes(ev.cls);
      let h = `<div class="cb-item"><div class="cb-h"><span class="cls-dot" style="background:${ci.color}">${ci.sym}</span><b>${who ? esc(who) + ' — ' : ''}${ci.name}</b><small>${ev.acc}%</small></div>`;
      h += `<div class="cb-row"><span>Ход:</span> ${esc(desc || '')}</div>`;
      if (ev.bestIsChosen) h += '<div class="cb-row ok">Это и был лучший вариант.</div>';
      else {
        if (lt.targets) {
          gifs.push(ev);
          h += `<div class="cb-gif"><canvas data-gif="${gifs.length - 1}"></canvas></div><div class="cb-legend"><span><i style="background:${C().run}"></i>ваш ход</span><span><i style="background:${C().ghost}"></i>лучше</span><span>— повтор по кругу</span></div>`;
        }
        const mt = ev.metric;
        if (mt && mt.mine && mt.best && mt.mine !== mt.best) h += `<div class="cb-row diff">Что меняется: ${esc(mt.mine)} → <b>${esc(mt.best)}</b></div>`;
        const better = (ev.text || []).find((t) => t.startsWith('Лучше:'));
        let bestDesc = '';
        try { bestDesc = FC.AI.describe(UI.match, W(), lt.before.x, lt.before.y, ev.best, ev.u); } catch (e) { bestDesc = ''; }
        h += `<div class="cb-row best">${esc(better || ((good ? 'Почти равноценно: ' : 'Лучше: ') + bestDesc.toLowerCase()))}</div>`;
        if (!good && ev.delta >= 0.002) h += `<div class="cb-row cost">Цена ошибки ≈ ${(ev.delta * 100).toFixed(1).replace('.', ',')}% шанса гола</div>`;
        if (!good && ev.risk) h += `<div class="cb-row"><span>Почему:</span> ${esc(ev.risk)}</div>`;
      }
      return h + '</div>';
    };
    let body;
    if (lt.team) {
      const its = lt.eval.items.slice().sort((a, b) => a.ev.acc - b.ev.acc);
      const bad = its.filter((it) => !GOOD.includes(it.ev.cls)).slice(0, 3);
      if (!its.length) body = '<div class="cb-row">Приказов не было — оценивать нечего.</div>';
      else if (!bad.length) body = '<div class="cb-row ok">Все приказы — лучшие. Отличный ход!</div>';
      else {
        body = bad.map((it) => block(it.ev, '№' + it.num + ' ' + FC.ROLES[it.role].short, it.ev.desc)).join('');
        const rest = its.filter((it) => !GOOD.includes(it.ev.cls)).length - bad.length;
        if (rest > 0) body += `<div class="cb-row"><span>Ещё ${rest} — в разборе справа.</span></div>`;
      }
    } else body = block(lt.eval, null, lt.desc);
    el.innerHTML = `<div class="cb-head"><b>Как можно было лучше</b><span>${UI.undo ? '<button id="cbUndo" title="Отменить ход и сыграть иначе (Ctrl+Z)">↶ Переходить</button>' : ''}<button id="cbShow" title="Позиция до хода и лучшие ходы на поле">На поле <kbd>H</kbd></button><button id="cbMin" title="Свернуть">▴</button></span></div>${body}`;
    $('cbMin').onclick = () => { if (st.quiet !== false) UI.cbOpen = false; else { st.coachMin = true; FC.Profile.save(); } UI.gifs = []; renderCoachBox(); };
    $('cbShow').onclick = () => toggleView();
    const cbu = $('cbUndo'); if (cbu) cbu.onclick = undoTurn;
    // мини-схемы: своя отрисовка поля, приближенная к игроку
    const t0 = performance.now();
    el.querySelectorAll('canvas[data-gif]').forEach((cv) => {
      const ev = gifs[+cv.dataset.gif];
      const Rg = new FC.Renderer(cv);
      Rg.m = UI.match.m; Rg.walls = UI.R.walls;
      const gf = { R: Rg, ev, lt, t0, view: gifView(ev, lt) };
      UI.gifs.push(gf);
      cv.title = 'Клик — показать ещё раз';
      cv.style.cursor = 'pointer';
      cv.onclick = () => { gf.t0 = performance.now(); gf.done = false; };
    });
    for (const gf of UI.gifs) { gf.R.setView(...gf.view); drawGif(gf, t0); }
  }
  // где был игрок и куда он мог побежать — окно мини-схемы
  function gifEnd(a) { return a.ball && (a.ball.kind === 'dribble' || a.ball.kind === 'hold') ? [a.ball.tx, a.ball.ty] : [a.tx, a.ty]; }
  function gifView(ev, lt) {
    const m = UI.match, mm = m.m, u = ev.u, b0 = lt.before, T = lt.targets;
    const pts = [[b0.x[u], b0.y[u]], gifEnd(ev.chosen), gifEnd(ev.best)];
    const addBall = (a) => {
      const b = a.ball; if (!b) return;
      if (b.kind === 'pass') pts.push(b.qx != null ? [b.qx, b.qy] : [T.x[b.to], T.y[b.to]]);
      if (b.kind === 'shot') pts.push([m.players[u].team === 0 ? mm.L : 0, b.aimY]);
    };
    addBall(ev.chosen); addBall(ev.best);
    if (ev.lane && ev.lane.from != null && ev.lane.from >= 0) pts.push([b0.x[ev.lane.from], b0.y[ev.lane.from]]);
    if (ev.lane && ev.lane.carrier != null) {
      pts.push([b0.x[ev.lane.carrier], b0.y[ev.lane.carrier]]);
      for (const j of [ev.lane.mine, ev.lane.best]) if (j != null && j >= 0) pts.push([T.x[j], T.y[j]]);
    }
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const pad = mm.moveR * 0.45;
    x0 -= pad; x1 += pad; y0 -= pad; y1 += pad;
    // не меньше ~3 радиусов движения, чтобы было видно соседей
    const minW = mm.moveR * 3, minH = mm.moveR * 1.6;
    if (x1 - x0 < minW) { const c = (x0 + x1) / 2; x0 = c - minW / 2; x1 = c + minW / 2; }
    if (y1 - y0 < minH) { const c = (y0 + y1) / 2; y0 = c - minH / 2; y1 = c + minH / 2; }
    // соотношение сторон окна ~ 2:1
    const w = x1 - x0, h = y1 - y0;
    if (w / h < 2) { const c = (x0 + x1) / 2, nw = h * 2; x0 = c - nw / 2; x1 = c + nw / 2; } else { const c = (y0 + y1) / 2, nh = w / 2; y0 = c - nh / 2; y1 = c + nh / 2; }
    return [x0, y0, x1, y1];
  }
  // Мини-«гифка»: 1) ваш ход (синий), 2) лучший ход (бирюзовый); остальные бегут туда, куда бежали на самом деле.
  function drawGif(gf, now) {
    const { R, ev, lt } = gf, m = UI.match;
    if (!m || !R.cw || !R.cv.isConnected) return;
    const n = m.players.length, u = ev.u, b0 = lt.before, T = lt.targets;
    const cyc = 3600, LOOPS = 3;
    // после трёх повторов останавливаемся на лучшем ходе — не грузим процессор
    if (now - gf.t0 >= cyc * LOOPS) { now = gf.t0 + cyc * LOOPS - 1; gf.done = true; }
    const t = ((now - gf.t0) % cyc) / cyc;
    const phase = t < 0.5 ? 0 : 1;
    const e = ease(M.clamp((phase ? t - 0.5 : t) / 0.3, 0, 1));
    const act = phase ? ev.best : ev.chosen;
    const [fx, fy] = gifEnd(act);
    const px = new Float64Array(n), py = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const tx = i === u ? fx : T.x[i], ty = i === u ? fy : T.y[i];
      px[i] = b0.x[i] + (tx - b0.x[i]) * e; py[i] = b0.y[i] + (ty - b0.y[i]) * e;
    }
    const tgt = (j) => [T.x[j], T.y[j]];
    const g = R.ctx;
    R.begin(); R.drawPitch();
    const col = phase ? C().ghost : C().run;
    // линия паса на игрока / линия паса соперника, которую режем
    if (ev.lane && ev.lane.from != null && ev.lane.from >= 0) {
      const f = ev.lane.from;
      g.save(); g.strokeStyle = col; g.globalAlpha = 0.85; g.lineWidth = 2; g.setLineDash([5, 4]);
      g.beginPath(); g.moveTo(R.X(px[f]), R.Y(py[f])); g.lineTo(R.X(px[u]), R.Y(py[u])); g.stroke(); g.restore();
    }
    if (ev.lane && ev.lane.carrier != null) {
      const j = phase ? ev.lane.best : ev.lane.mine, c = ev.lane.carrier;
      if (j != null && j >= 0) {
        g.save(); g.strokeStyle = 'rgba(190,20,20,0.8)'; g.lineWidth = 2; g.setLineDash([3, 4]);
        g.beginPath(); g.moveTo(R.X(px[c]), R.Y(py[c])); g.lineTo(R.X(px[j]), R.Y(py[j])); g.stroke(); g.restore();
      }
    }
    // стрелки: другой вариант — бледно, текущий — ярко
    drawAct(b0, phase ? ev.chosen : ev.best, 0.25, !phase, u, tgt, R);
    drawAct(b0, act, 1, !!phase, u, tgt, R);
    for (let i = 0; i < n; i++) {
      const p = m.players[i];
      R.player(Object.assign({}, p, { user: false, down: b0.down ? b0.down[i] : 0 }), px[i], py[i], { labels: false, alpha: i === u ? 1 : 0.6, sel: i === u });
    }
    // мяч
    const ow = b0.ball.owner, ab = act.ball;
    let bx, by;
    if (ow === u && ab && (ab.kind === 'pass' || ab.kind === 'shot')) {
      const tg = ab.kind === 'shot' ? [m.players[u].team === 0 ? m.m.L + 0.3 : -0.3, ab.aimY] : (ab.qx != null ? [ab.qx, ab.qy] : tgt(ab.to));
      bx = b0.x[u] + (tg[0] - b0.x[u]) * e; by = b0.y[u] + (tg[1] - b0.y[u]) * e;
    } else if (ow >= 0) {
      const o = (R.pr * 0.75) / R.s, dir = m.players[ow].team === 0 ? 1 : -1;
      bx = px[ow] + dir * o; by = py[ow] + o * 0.55;
    } else { bx = b0.ball.x; by = b0.ball.y; }
    R.ball(bx, by, 0);
    // что меняется
    const mt = ev.metric;
    const txt = mt ? (phase ? mt.best : mt.mine) : '';
    if (txt && e > 0.6) R.label(txt, M.clamp(R.X(px[u]), 70, R.cw - 70), M.clamp(R.Y(py[u]) - R.pr - 12, 10, R.ch - 10), { size: 11, bold: true, color: col });
    R.label(phase ? '2 · лучше' : '1 · ваш ход', 44, 11, { size: 11, bold: true, color: col });
    if (gf.done) R.label('▶ ещё раз', R.cw - 36, R.ch - 11, { size: 11, bold: true, color: '#333' });
  }

  // Финт + пас / финт + удар: точка, куда игрок смещается с мячом перед пасом или ударом.
  function feintPt(px, py, u, b) {
    if (!b || !b.type || (b.kind !== 'pass' && b.kind !== 'shot')) return null;
    const T = b.kind === 'pass' ? FC.PASS_TYPES[b.type] : FC.SHOT_TYPES[b.type];
    if (!T || !T.feint || (UI.match.restart && UI.match.restart.type) || !FC.AI.feintStep) return null;
    if (b.kind === 'pass' && b.to == null) return null;
    try {
      const w = W(), sx = Float64Array.from(px), sy = Float64Array.from(py);
      const S = { sx, sy, ex: Float64Array.from(sx), ey: Float64Array.from(sy) };
      const v = FC.Model.feintVictim(w, S, u);
      if (v >= 0) { S.ex[v] = sx[v]; S.ey[v] = sy[v]; }
      return FC.AI.feintStep(w, S, u, b, v);
    } catch (e) { return null; }
  }
  // конус разброса удара: тёмный — ±1σ, светлый — ±2σ; подпись — шанс попасть в створ
  function drawShotCone(px, py, u, b) {
    if (!b.type) return;
    const R = UI.R, g = R.ctx, mm = UI.match.m;
    let pv;
    const fp = b.mx == null ? feintPt(px, py, u, b) : null;
    const from = b.mx != null ? { x: b.mx, y: b.my } : fp ? { x: fp[0], y: fp[1] } : null;
    try { pv = Model.shotPreview(W(), px, py, u, b.aimY, b.type, from); } catch (e) { return; }
    const X0 = R.X(from ? from.x : px[u]), Y0 = R.Y(from ? from.y : py[u]), GX = R.X(pv.goalX);
    const band = (k, col) => {
      g.beginPath(); g.moveTo(X0, Y0);
      g.lineTo(GX, R.Y(M.clamp(pv.at(-k), -3, mm.W + 3))); g.lineTo(GX, R.Y(M.clamp(pv.at(k), -3, mm.W + 3)));
      g.closePath(); g.fillStyle = col; g.fill();
    };
    g.save();
    band(2, 'rgba(229,83,26,0.10)');
    band(1, 'rgba(229,83,26,0.20)');
    g.restore();
    const txt = pv.sure ? 'в створ 100% (в упор) — решает только вратарь' : 'в створ ≈ ' + Math.round(pv.pOn * 100) + '%' + (pv.far ? ' · далеко' : '');
    R.label(txt, (X0 + GX) / 2, (Y0 + R.Y(b.aimY)) / 2 + 16, { size: 12, bold: true, color: '#b3400f' });
  }
  // куда побежит игрок j (для стрелки паса «в ноги» — пас идёт туда, где он будет)
  function liveTgt(pos) {
    return (j) => { const o = UI.orders[j]; return o && o.move ? [o.move.tx, o.move.ty] : [pos.x[j], pos.y[j]]; };
  }
  function lastTgt(lt) {
    return (j) => { const ua = lt.orders && lt.orders[j]; return ua ? [ua.tx, ua.ty] : [lt.before.x[j], lt.before.y[j]]; };
  }
  function drawTurnActs(lt, alpha, ghost) {
    if (!lt.team) { drawAct(lt.before, lt.ua, alpha, ghost); return; }
    const tgt = lastTgt(lt);
    for (const k of Object.keys(lt.orders)) {
      const i = +k, ua = lt.orders[i];
      if (ua.auto) continue;
      drawAct(lt.before, ua, alpha, ghost, i, tgt);
    }
  }
  function planActOf(i, pos) {
    const pl = UI.orders[i]; if (!pl) return null;
    const mv = pl.move || { tx: pos.x[i], ty: pos.y[i] };
    const isC = UI.match.ball.owner === i;
    return { tx: mv.tx, ty: mv.ty, via: !isC && pl.move ? pl.move.via : null, ball: isC ? pl.ball : null, slide: pl.slide && !!pl.move, slideOut: pl.slide && pl.slideOut && !!pl.move, dive: !isC && pl.dive && !!pl.move, poke: !isC && !!pl.poke, air: !isC && !!pl.air, recv: isC ? null : pl.recv, spot: isC ? null : recvSpot(i) };
  }
  const C = () => FC.COLORS;

  function planAct() {
    const pl = UI.plan, pu = UI.match.players[cu()];
    const mv = pl.move || { tx: pu.x, ty: pu.y };
    return { tx: mv.tx, ty: mv.ty, via: !hasBall() && pl.move ? pl.move.via : null, ball: pl.ball, slide: pl.slide && !!pl.move, slideOut: pl.slide && pl.slideOut && !!pl.move, dive: !hasBall() && pl.dive && !!pl.move, poke: !hasBall() && !!pl.poke, air: !hasBall() && !!pl.air, recv: hasBall() ? null : pl.recv, spot: hasBall() ? null : recvSpot(cu()) };
  }
  // Линия отбора в метрах: поперёк бега от (x0, y0) к (tx, ty); если игрок стоит — поперёк направления на мяч.
  function pokeSeg(x0, y0, tx, ty) {
    const m = UI.match, H = m.m.tackleR * FC.POKE.half, c = m.ball.owner;
    let dx = tx - x0, dy = ty - y0, l = Math.hypot(dx, dy);
    if (l < 0.3 && c >= 0) { dx = m.players[c].x - tx; dy = m.players[c].y - ty; l = Math.hypot(dx, dy); }
    if (l < 1e-6) { dx = 1; dy = 0; l = 1; }
    const nx = -dy / l, ny = dx / l;
    return [tx + nx * H, ty + ny * H, tx - nx * H, ty - ny * H];
  }
  function drawAct(pos, act, alpha, ghost, u, tgt, Rd) {
    if (!act) return;
    const R = Rd || UI.R, m = UI.match;
    if (u == null) u = m.userIdx;
    const x0 = pos.x[u], y0 = pos.y[u];
    const cRun = ghost ? C().ghost : C().run, cPass = ghost ? C().ghost : C().pass, cShot = ghost ? C().ghost : C().shot;
    const trim = R.pr + 2;
    const b = act.ball;
    const lab = (t, x1, y1, col) => R.label(t, (R.X(x0) + R.X(x1)) / 2, (R.Y(y0) + R.Y(y1)) / 2 - 12, { size: 11, color: col, bold: true });
    if (b) {
      if (b.kind === 'dribble') {
        if (b.via && b.via.length) R.polyArrow(pathPts(u, b, pos), cRun, { wavy: true, width: 3, alpha, trimStart: trim });
        else R.arrow(x0, y0, b.tx, b.ty, cRun, { wavy: true, width: 3, alpha, trimStart: trim });
        if (b.dtype && b.dtype !== 'carry' && alpha > 0.5) lab(FC.DRIBBLE_TYPES[b.dtype].name, b.tx, b.ty, cRun);
      } else if (b.kind === 'hold') {
        R.circleW(x0, y0, (R.pr + 6) / R.s, cRun, null, [3, 3]);
        if (ghost) R.label('★ придержать', R.X(x0), R.Y(y0) + R.pr + 22, { size: 11, color: cRun, bold: true });
      } else if (b.kind === 'pass') {
        const T = FC.PASS_TYPES[b.type] || FC.PASS_TYPES.ground;
        const tg = b.qx != null ? [b.qx, b.qy] : (tgt ? tgt(b.to) : [pos.x[b.to], pos.y[b.to]]);
        const qx = tg[0], qy = tg[1];
        // финт + пас: сначала шаг в сторону с мячом, пас — уже оттуда
        // ведение → пас: сначала волнистая стрелка ведения, пас — из её конца
        const ff = feintPt(pos.x, pos.y, u, b), cp = !ff && b.mx != null && !(m.restart && m.restart.type) && Math.hypot(b.mx - x0, b.my - y0) > 0.3 ? [b.mx, b.my] : null, fp = ff || cp;
        if (fp) { R.arrow(x0, y0, fp[0], fp[1], cRun, { wavy: true, width: 3, alpha, trimStart: trim }); if (alpha > 0.5) lab(ff ? 'финт' : 'ведение → пас', fp[0], fp[1], cRun); }
        const sx=fp?fp[0]:x0, sy=fp?fp[1]:y0;
        const bow=b.type==='ground' && Model.passBow(m.m,sx,sy,qx,qy,b.bend);
        if (bow) {
          const points=Array.from({length:25},(_,i)=>{
            const u=i/24, f=4*u*(1-u);
            return [sx+(qx-sx)*u+bow.x*f,sy+(qy-sy)*u+bow.y*f];
          });
          R.polyArrow(points,cPass,{width:3,alpha,trimStart:fp?4:trim});
        } else R.arrow(sx, sy, qx, qy, cPass, { width: 3, dash: T.loft ? [9, 6] : null, curve: T.loft ? 1 : 0, alpha, trimStart: fp ? 4 : trim });
        // в «Тренере» адресат паса в зону бежит к точке паса
        const rn = b.free ? FC.AI.clampTo(W(), b.to, pos.x, pos.y, qx, qy, FC.AI.radius(W(), b.to)) : tg;
        if (b.qx != null && (b.free || m.control === 'team') && Math.hypot(qx - pos.x[b.to], qy - pos.y[b.to]) > 0.5) R.arrow(pos.x[b.to], pos.y[b.to], rn[0], rn[1], cRun, { width: 2, dash: [4, 4], alpha: alpha * 0.8, trimStart: trim });
        if (alpha > 0.5 && b.type==='ground') R.label(bow?'С подкруткой':'Низом',R.X((sx+qx)/2+(bow?.x||0)),R.Y((sy+qy)/2+(bow?.y||0))-17,{size:11,bold:true,color:cPass});
        else if (alpha > 0.5) lab((ghost ? '★ ' : '') + T.short + (b.free ? ' · на ход' : ''), qx, qy, cPass);
      } else if (b.kind === 'shot') {
        const gx = m.players[u].team === 0 ? m.m.L + 0.3 : -0.3;
        const fp = b.mx == null ? feintPt(pos.x, pos.y, u, b) : null;
        const mx = b.mx != null ? b.mx : fp ? fp[0] : null, my = b.mx != null ? b.my : fp ? fp[1] : null;
        const pre = mx != null && Math.hypot(mx - x0, my - y0) > 0.4;
        if (pre) {
          // сначала ведение / шаг финта (волнистая стрелка), потом удар из конечной точки
          R.arrow(x0, y0, mx, my, cRun, { wavy: true, width: 3, alpha, trimStart: trim });
          if (alpha > 0.5) lab(FC.SHOT_TYPES[b.type] && FC.SHOT_TYPES[b.type].feint ? 'финт → удар' : 'ведение → удар', mx, my, cRun);
        }
        const sx0 = pre ? mx : x0, sy0 = pre ? my : y0;
        R.arrow(sx0, sy0, gx, b.aimY, cShot, { width: 4, alpha, trimStart: pre ? 4 : trim, curve: b.type === 'trivela' ? -1 : (b.type === 'placed' ? 1 : 0), dash: b.type === 'chip' ? [9, 6] : null });
        if (alpha > 0.5 && b.type) {
          const X1 = R.X(sx0), Y1 = R.Y(sy0);
          R.label((ghost ? '★ ' : '') + FC.SHOT_TYPES[b.type].name, (X1 + R.X(gx)) / 2, (Y1 + R.Y(b.aimY)) / 2 - 12, { size: 11, color: cShot, bold: true });
        }
      }
    }
    // после финта игрок остаётся в точке финта — отдельного забега нет
    const feintB = b && (b.kind === 'pass' || b.kind === 'shot') && feintPt(pos.x, pos.y, u, b);
    const showMove = !feintB && (!b || (b.kind === 'pass' && b.mx == null) || (b.kind === 'shot' && b.mx == null));
    if (showMove && Math.hypot(act.tx - x0, act.ty - y0) > 0.4) {
      const mo = { width: 3, alpha, trimStart: trim, dash: b ? [6, 5] : (act.slide ? [3, 4] : act.dive ? [2, 3] : null) };
      if (!b && !act.dive && act.via && act.via.length) R.polyArrow(pathPts(u, act, pos), cRun, mo);
      else R.arrow(x0, y0, act.tx, act.ty, cRun, mo);
      if (act.slide && alpha > 0.5) lab(act.slideOut ? 'подкат в аут' : 'подкат', act.tx, act.ty, cRun);
      if (act.dive && alpha > 0.5) lab('прыжок', act.tx, act.ty, cRun);
      if (ghost && !b && alpha > 0.5) lab('★ лучший', act.tx, act.ty, cRun);
    } else if (ghost && !b) {
      R.label('★ остаться на месте', R.X(x0), R.Y(y0) + R.pr + 22, { size: 11, color: cRun, bold: true });
    }
    if (!b && act.poke) {
      // линия отбора: поперёк бега в конце стрелки
      const [x1, y1, x2, y2] = pokeSeg(x0, y0, act.tx, act.ty), g = R.ctx;
      g.save(); g.globalAlpha = alpha; g.strokeStyle = cRun; g.lineWidth = 5; g.lineCap = 'round';
      g.beginPath(); g.moveTo(R.X(x1), R.Y(y1)); g.lineTo(R.X(x2), R.Y(y2)); g.stroke(); g.restore();
      if (alpha > 0.5) R.label('отбор', R.X(act.tx), R.Y(act.ty) + R.pr + 14, { size: 11, color: cRun, bold: true });
    }
    if (!b && act.air && alpha > .5) {
      R.circleW(act.tx, act.ty, FC.AIR.priority, '#b7f6ff', 'rgba(0,185,235,.18)', [4,3]);
      R.label('⬆ второй этаж', R.X(act.tx), R.Y(act.ty)-Math.max(R.pr,FC.AIR.priority*R.s)-12, {size:11,color:cRun,bold:true});
    }
    if (!b && act.recv) drawRecv(pos, act, alpha, tgt, R, u);
  }

  // ============================================================ panels
  function refreshAll() {
    const m = UI.match;
    $('score').textContent = m.score[0] + ' : ' + m.score[1];
    paintSides(m.puzzle || m.lesson ? null : matchSides(), m.userTeam);
    $('clock').textContent = FC.Engine.minute(m) + "'";
    $('turninfo').textContent = m.maxTurns >= FC.Engine.ENDLESS ? 'Ход ' + (m.turn + 1) : 'Ход ' + Math.min(m.turn + 1, m.maxTurns) + '/' + m.maxTurns;
    renderSit(); renderActions(); renderHistory(); renderHint();
    if (FC.Tutorial) FC.Tutorial.banner(UI);
    updateEvalBar();
  }
  // Кто играет: имена и Эло [белые, чёрные]. В матче с другом Эло — на момент старта, как и для расчёта рейтинга.
  function matchSides() {
    const m = UI.match, d = UI.duel, p = FC.Profile.cur(), c = UI.curCfg || UI.cfg, me = m.userTeam;
    let mine, foe;
    if (m.duel && d) {
      mine = { name: duelName(), elo: d.rate ? d.rate[me] : p.elo };
      foe = { name: d.foe, elo: d.rate ? d.rate[1 - me] : d.card ? d.card.elo : null };
    } else {
      mine = { name: p.name, elo: c.control === 'team' ? p.elo || 1200 : p.elo };
      foe = { name: c.career ? c.oppName : 'ИИ «' + FC.LEVELS[c.level].name + '»', elo: FC.LEVELS[c.level].elo };
    }
    mine.avatar = FC.Social.card(p).avatar;
    if (m.duel && d?.card) foe.avatar = d.card.avatar;
    return me === 0 ? [mine, foe] : [foe, mine];
  }
  function paintSides(sides, me) {
    ['W', 'B'].forEach((k, i) => {
      const s = sides && sides[i], name = s ? s.name : i ? 'Чёрные' : 'Белые';
      const team = $('who' + k).closest('.team');
      const old = team.querySelector('.ml-ava');
      if (s?.avatar !== old?.dataset.avatar) {
        old?.remove();
        if (s?.avatar) {
          team.querySelector('.who').insertAdjacentHTML(i ? 'afterend' : 'beforebegin', FC.Social.ava(s.avatar, 32));
          team.querySelector('.ml-ava').dataset.avatar = s.avatar;
        }
      }
      $('who' + k).textContent = name + (i === me ? ' (вы)' : ''); $('who' + k).title = name;
      $('elo' + k).textContent = s && s.elo ? 'Эло ' + s.elo : '';
    });
  }
  function renderBadges(c) {
    if (c.career) {
      const d = FC.Career.DIVS[c.div];
      $('badges').innerHTML = `<span class="badge">🏆 ${d.icon} ${d.name}</span><span class="badge">vs ${esc(c.oppName)}</span><span class="badge">${FC.MODES[c.mode].title}</span>`;
      return;
    }
    if (c.duel) { $('badges').innerHTML = `<span class="badge">🤝 Матч с другом</span><span class="badge">${FC.MODES[c.mode].title}</span><span class="badge">${FC.RULES[c.rules].title}</span>${c.clock !== 'none' ? `<span class="badge">⏱ ${FC.CLOCKS[c.clock].name}</span>` : ''}`; return; }
    const l = FC.LEVELS[c.level];
    $('badges').innerHTML = (c.control === 'team' ? '<span class="badge">📋 Тренер</span>' : '') + `<span class="badge">${FC.MODES[c.mode].title}</span><span class="badge">${FC.RULES[c.rules].title}</span><span class="badge">${l.icon} ${l.name}</span>`;
  }
  function updateEvalBar(force) {
    let E = 0;
    if (force == null && UI.match) {
      const m = UI.match, w = W(), p = P();
      let v = 0;
      try { v = FC.Eval.value(w, p.x, p.y, { owner: m.ball.owner, x: m.ball.x, y: m.ball.y, restart: restartType() }, m.userTeam); } catch (e) { v = 0; }
      E = (m.score[m.userTeam] - m.score[1 - m.userTeam]) + M.clamp(2.5 * v, -0.95, 0.95);
    }
    UI.lastE = E;
    paintEval(E);
  }
  function paintEval(E) {
    const frac = 0.5 + 0.5 * Math.tanh(E / 1.6);
    $('evalfill').style.height = (frac * 100).toFixed(1) + '%';
    const t = $('evaltext');
    t.textContent = (Math.abs(E) < 0.05 ? '0.0' : (E > 0 ? '+' : '−') + Math.abs(E).toFixed(1));
    t.classList.toggle('top', E < -0.05);
  }
  function renderSitTeam() {
    const m = UI.match, c = m.ball.owner, sel = UI.sel;
    const ps = sel >= 0 ? m.players[sel] : null;
    let pill, text;
    if (c >= 0 && m.ctrl[c]) { pill = '<span class="pill ball">Мяч у нас</span>'; text = `Мяч у №${m.players[c].num}. Его приказ: пас — клик по партнёру, дриблинг — стрелка, удар — <kbd>${quick.enabled()?quick.key('shoot'):'S'}</kbd>.`; }
    else if (c >= 0) { pill = '<span class="pill def">Оборона</span>'; text = `Мяч у соперника №${m.players[c].num}. <b>Кликните по сопернику</b> — выбранный игрок прессингует, опекает или перекрывает пас (можно поручить ближайшему). Красный пунктир — опасные варианты паса.`; }
    else { pill = '<span class="pill loose">Ничейный мяч</span>'; text = 'Кто первым добежит — тот и владеет мячом.'; }
    let extra = c >= 0 && m.players[c].gk && Model.keeperHands(W(), c, m.players[c].x, m.players[c].y)
      ? '<div class="note">Мяч в руках вратаря. Защита от отбора действует только этот ход в своей штрафной, до финта или выпуска мяча.</div>' : '';
    const r = restartType();
    if (r && c >= 0) extra += `<div class="warn">${RESTART_NAMES[r]}${m.ctrl[c] ? ' — разыгрывает ваш №' + m.players[c].num + (PASS_ONLY[r] ? ': только пас' + (r === 'throw' ? ' (до ' + m.m.throwMax + ' м)' : '') : '') : ''}</div>`;
    const down = m.players.filter((p, i) => m.ctrl[i] && p.down && !p.stunned).map((p) => '№' + p.num);
    const stun = m.players.filter((p, i) => m.ctrl[i] && p.stunned).map((p) => '№' + p.num);
    if (down.length) extra += `<div class="warn">На газоне после подката или прыжка: ${down.join(', ')} — радиус движения меньше.</div>`;
    if (stun.length) extra += `<div class="warn">Оглушён после длинного финта: ${stun.join(', ')} — на этот ход доступно 90% движения, отбор недоступен.</div>`;
    if (m.duel) extra += UI.duel ? '<div class="note">' + esc(duelStatus()[1]) + '</div>' : '';
    else extra += '<div class="note">Соперник: '+esc(FC.Tactics.styles[FC.Tactics.activeStyle(m,1-m.userTeam)]||'Баланс')+' · '+esc(FC.RemoteAI.status)+'</div>';
    const idle = (m.idle === 'auto' ? 'Без приказа игрок играет сам (без оценки).' : 'Без приказа игрок стоит на месте.') + (!m.m.gk ? '' : m.gkAI !== false ? ' Вратарь возвращается сам.' : ' Управляйте вратарём вручную.');
    $('sitcard').innerHTML = `<div class="sit-title">${pill}<span>Тренер${ps ? ' · выбран №' + ps.num + ' ' + posOf(ps) : ''}</span></div><details ${UI.sitOpen?"open":""}><summary>Управление и подсказки</summary><div class="sit-sub">${text} ${idle}</div></details>${extra ? '<div style="margin-top:8px">' + extra + '</div>' : ''}`;
  }
  function renderSit() {
    if (team()) { renderSitTeam(); return; }
    const m = UI.match, u = m.userIdx, pu = m.players[u], role = FC.ROLES[pu.role];
    const sit = FC.AI.situation(m);
    const c = m.ball.owner;
    let pill = '', text = '';
    if (sit === 'carrier') { pill = '<span class="pill ball">Мяч у вас</span>'; text = 'Пас — клик по партнёру. Дриблинг — тяните стрелку от своего игрока. Удар — кнопка «Удар».'; }
    else if (sit === 'support') { pill = '<span class="pill att">Атака</span>'; text = `Мяч у партнёра №${m.players[c].num}. Откройтесь: ИИ отдаёт пас тому, кто в лучшей позиции — заслужите его.`; }
    else if (sit === 'defend') { pill = '<span class="pill def">Оборона</span>'; text = `Мяч у соперника №${m.players[c].num}. <b>Кликните по сопернику</b> — прессинг, сдерживание, опека или перекрыть пас. Красный пунктир — его самые опасные варианты паса.`; }
    else { pill = '<span class="pill loose">Ничейный мяч</span>'; text = 'Кто первым добежит — тот и владеет мячом.'; }
    let extra = c >= 0 && m.players[c].gk && Model.keeperHands(W(), c, m.players[c].x, m.players[c].y)
      ? '<div class="note">Мяч в руках вратаря. Защита от отбора действует только этот ход в своей штрафной, до финта или выпуска мяча.</div>' : '';
    const r = restartType();
    if (r && c >= 0) extra += `<div class="warn">${RESTART_NAMES[r]}${c === u ? (PASS_ONLY[r] ? ' — вы разыгрываете: только пас' + (r === 'throw' ? ' (до ' + m.m.throwMax + ' м)' : '') : ' — вы разыгрываете') : ''}</div>`;
    if (pu.down) extra += '<div class="warn">Вы на газоне после подката — в этот ход радиус движения меньше.</div>';
    if (m.puzzle) extra = `<div class="puz">🧩 ${esc(m.puzzle.theme)}. Один ход — найдите лучший.</div>` + extra;
    if (m.lesson && FC.Tutorial) extra = FC.Tutorial.card(m.lesson) + extra;
    $('sitcard').innerHTML = `<div class="sit-title">${pill}<span>Вы: №${pu.num} · ${posOf(pu)} · ${role.name}</span></div><div class="sit-sub">${text}</div>${extra ? '<div style="margin-top:8px">' + extra + '</div>' : ''}`;
  }
  function renderActions() {
    if (!UI.match || UI.state === 'pick') return;
    const m = UI.match, pl = UI.plan, ars = arsOf(cu());
    let h = '';
    const tm = team();
    // навыки по линии: защитник — минимум финтов, нападающий — всё и точнее бьёт
    if (pl && cu() >= 0) {
      if (pl.dtype && (ars.dribble.indexOf(pl.dtype) < 0 || FC.cdLeft(m.players[cu()].cd, 'd:' + pl.dtype))) {
        pl.dtype = 'carry';
        if (pl.ball && pl.ball.kind === 'dribble') pl.ball.dtype = 'carry';
      }
      if (pl.ball && pl.ball.kind === 'pass' && FC.cdLeft(m.players[cu()].cd, 'p:' + pl.ball.type)) pl.ball.type = 'ground';
      if (pl.shotType && ars.shot.indexOf(pl.shotType) < 0) { pl.shotType = null; if (pl.ball && pl.ball.kind === 'shot') { pl.ball = null; pl.mode = 'idle'; } }
    }
    const LS = cu() >= 0 && FC.LINE_SKILLS && FC.lineOf ? FC.LINE_SKILLS[FC.lineOf(m.players[cu()].role)] : null;
    if (tm) {
      h += tacticsPanel();
      h += comboPanel();
      const gk = m.players.find((p, i) => p.team === m.userTeam && p.gk);
      if (gk) h += `<div class="act-row gk-control"><span class="lbl">Вратарь №${gk.num}</span><button id="btnGkAI" class="${m.gkAI !== false ? 'on' : ''}" aria-pressed="${m.gkAI !== false}">${m.gkAI !== false ? 'ИИ включён' : 'Ручное управление'}</button></div>`;
      h += '<div class="pchips">' + m.players.map((p, i) => (mine(i) ? `<button class="pchip${i === UI.sel ? ' sel' : ''}${hasOrder(i) ? ' has' : ''}${m.ball.owner === i ? ' ball' : ''}" data-sel="${i}" title="${esc(FC.ROLES[p.role].name)}${hasOrder(i) ? ' — есть приказ' : ''}">${p.num}<small>${posOf(p)}</small></button>` : '')).join('') + '</div>';
      if (cu() >= 0) {
        const ps = m.players[cu()];
        h += `<div class="sel-head">№${ps.num} · ${posOf(ps)} · ${FC.ROLES[ps.role].name}${hasOrder(cu()) ? ' <span class="pill att">приказ</span>' : ''}</div>`;
      }
    }
    if (hasBall()) {
      const po = passOnly();
      if (!po && ars.dribble.length > 1) {
        const cdP = m.players[cu()].cd;
        h += '<div class="act-row"><span class="lbl">Дриблинг (тяните от игрока)</span>' + ars.dribble.map((k) => {
          const DT = FC.DRIBBLE_TYPES[k], left = FC.cdLeft(cdP, 'd:' + k);
          const tip = DT.desc + (left ? '\nПерезарядка: недоступен ещё ' + turnsTxt(left) : DT.cd ? '\nПосле применения этот финт недоступен игроку ' + turnsTxt(DT.cd) : '');
          return `<button data-dt="${k}" ${left ? 'disabled' : ''} class="${pl.dtype === k ? 'on' : ''}" title="${esc(tip)}">${DT.name}${left ? ' ⏳' + left : ''}</button>`;
        }).join('') + '</div>';
        const locked = lockedDribbles(cu());
        if (locked) h += `<div class="note">${esc(locked)}</div>`;
        if (pl.dtype && FC.DRIBBLE_TYPES[pl.dtype]) h += `<div class="note">${esc(FC.DRIBBLE_TYPES[pl.dtype].desc)}</div>`;
      }
      if (!po && LS && LS.title) h += `<div class="note">${esc(LS.title)}</div>`;
      h += '<div class="note">Двойное нажатие на партнёра — быстрый пас низом.</div>';
      if (!po) {
        h += `<div class="act-row"><span class="lbl">Удар по воротам</span><button id="btnShot" class="${pl.shotOpen || (pl.ball && pl.ball.kind === 'shot') ? 'on' : ''}">⚽ Удар <kbd>${quick.enabled()?quick.key('shoot'):'S'}</kbd></button></div>`;
        if (pl.shotOpen || (pl.ball && pl.ball.kind === 'shot')) {
          h += '<div class="act-row">' + ars.shot.map((k) => {
            const T = FC.SHOT_TYPES[k];
            const left = FC.cdLeft(m.players[cu()].cd, 's:' + k);
            return `<button data-st="${k}" ${left ? 'disabled' : ''} class="${pl.shotType === k ? 'on' : ''}" title="${esc(T.desc + (left ? '\nПерезарядка: недоступен ещё ' + turnsTxt(left) : ''))}">${T.name}${left ? ' ⏳' + left : ''}</button>`;
          }).join('') + '</div>';
          if (pl.shotType) h += `<div class="note">${esc(FC.SHOT_TYPES[pl.shotType].desc)}</div>`;
          h += '<div class="note">Сначала ведение, потом удар: тяните стрелку от игрока — он доведёт мяч и пробьёт в конце хода. Клик у ворот — прицел.</div>';
        }
      }
      if (pl.ball?.kind==='pass' && pl.ball.type==='ground') {
        h += '<div class="note">Потяните кружок в середине паса в сторону, чтобы обойти защитника.'+
          (pl.ball.bend?' <button id="straightPass">Выпрямить пас</button>':'')+'</div>';
      }
      if (!po && pl.ball && pl.ball.kind === 'pass' && !feintPass(pl.ball)) {
        const on = movePass(pl.ball);
        h += `<div class="act-row"><span class="lbl">Перед пасом</span><button id="btnPassCarry" class="${on ? 'on' : ''}" title="Сначала игрок ведёт мяч до точки, потом отдаёт пас оттуда">↗ Сначала ведение</button></div>`;
        if (on) h += '<div class="note">Ведение → пас: тяните стрелку от игрока — куда довести мяч. Пас уйдёт из этой точки, когда игрок до неё добежит; соперники за это время тоже сместятся.</div>';
      }
      if (tm && pl.ball && pl.ball.kind === 'pass' && !pl.ball.free && (ars.recv || []).length) {
        const j = pl.ball.to, oj = UI.orders[j], rv = oj && oj.recv;
        h += `<div class="act-row"><span class="lbl">Как №${m.players[j].num} примет пас</span><button data-rvj="" class="${!rv ? 'on' : ''}">Обычный</button>` +
          ars.recv.map((k) => `<button data-rvj="${k}" class="${rv && rv.type === k ? 'on' : ''}" title="${esc(FC.RECV_TYPES[k].desc)}">${FC.RECV_TYPES[k].name}${rv && rv.type === k && rv.to != null ? ' → №' + m.players[rv.to].num : ''}</button>`).join('') + '</div>';
      }
      h += `<div class="act-row"><button id="btnHold">${po ? 'Отменить' : 'Придержать мяч'}</button><button id="btnReset">Сбросить <kbd>Esc</kbd></button></div>`;
    } else if (cu() >= 0) {
      const sit = FC.AI.situation(m, cu());
      h += tm ? '<div class="note">Тяните стрелку от игрока или кликните в его круге. <kbd>Shift</kbd>+тянуть — вся линия, <kbd>Ctrl</kbd>+тянуть — все полевые.</div>'
        : '<div class="note">Тяните стрелку от своего игрока или кликните в пределах круга — туда он побежит. Пока вы думаете, все стоят.</div>';
      h += '<div class="act-row"><button id="btnHold">Стоять на месте</button><button id="btnReset">Сбросить <kbd>Esc</kbd></button>';
      const gkU = isGK(cu());
      if (sit === 'defend' && ars.slide && !gkU) {
        h += `<button id="btnSlide" class="${pl.slide ? 'on' : ''}" title="${esc(SLIDE_DESC)}">Подкат</button>`;
        if (pl.slide) h += `<button id="btnSlideOut" class="${pl.slideOut ? 'on' : ''}" title="Успешный подкат выбивает мяч за боковую: аут сопернику, без случайного отскока.">В аут</button>`;
      }
      if (gkU && oppHasBall() && diveR(W(), cu()) > 0) h += `<button id="btnDive" class="${pl.dive ? 'on' : ''}" title="${esc(DIVE_DESC)}">🧤 Прыжок</button>`;
      if (sit === 'defend' && !gkU && !m.players[cu()].down) {
        h += `<button id="btnPoke" class="${pl.poke ? 'on' : ''}" title="${esc(FC.POKE.desc)}">🦵 Отбор</button>`;
      }
      if ((sit === 'defend' || sit === 'support') && !gkU && !m.players[cu()].down) h += `<button id="btnAir" class="${pl.air ? 'on' : ''}" title="${esc(FC.AIR.desc)}">⬆ Второй этаж</button>`;
      h += '</div>';
      if (pl.poke && !gkU) h += `<div class="note">${esc(FC.POKE.desc)}</div>`;
      if (pl.air && !gkU) h += `<div class="note">${esc(FC.AIR.desc)}</div>`;
      if (sit === 'defend' && pl.slide && !gkU) h += `<div class="note">${esc(SLIDE_DESC)}${pl.slideOut ? ' Сейчас: в аут.' : ''}</div>`;
      if (gkU && pl.dive) h += `<div class="note">${esc(DIVE_DESC)} Тяните стрелку в угол, куда прыгнуть.</div>`;
      if (!tm && !m.puzzle && !m.lesson) {
        h += '<div class="act-row">';
        if (sit === 'support') h += `<button id="btnCall" class="${pl.call ? 'on' : ''}" title="Партнёр отдаст мяч вам, если такой пас почти не хуже его лучшего варианта">🙋 Дай пас!</button>`;
        h += '<button id="btnFF" title="Ваш игрок ходит сам (без оценки), пока мяч далеко от вас">⏩ Промотать</button></div>';
      }
      const rl = ars.recv || [], cOwn = m.ball.owner;
      if (rl.length && cOwn >= 0 && cOwn !== cu() && m.players[cOwn].team === m.userTeam) {
        const co = tm ? UI.orders[cOwn] : null;
        const incoming = !!(co && co.ball && co.ball.kind === 'pass' && co.ball.to === cu());
        const lbl = tm ? (incoming ? 'Приём мяча — пас идёт на него' : 'Приём мяча (если пас придёт к нему)') : 'Приём мяча (если пас придёт к вам)';
        h += `<div class="act-row"><span class="lbl">${lbl}</span><button data-rv="" class="${!pl.recv && !pl.recvPick ? 'on' : ''}">Обычный</button>` +
          rl.map((k) => `<button data-rv="${k}" class="${(pl.recvPick === k) || (!pl.recvPick && pl.recv && pl.recv.type === k) ? 'on' : ''}" title="${esc(FC.RECV_TYPES[k].desc)}">${FC.RECV_TYPES[k].name}</button>`).join('') + '</div>';
        const shown = pl.recvPick || (pl.recv && pl.recv.type);
        if (shown) h += `<div class="note">${esc(FC.RECV_TYPES[shown].desc)}</div>`;
      }
    }
    if (tm) {
      const nOrd = m.players.filter((p, i) => mine(i) && hasOrder(i)).length, nOwn = m.ctrl.filter((v) => v).length;
      h += `<div class="act-row"><button id="btnResetAll">Сбросить все приказы</button><span class="lbl" style="width:auto;align-self:center">Приказы: ${nOrd}/${nOwn}</span></div>`;
    }
    if (m.train && !m.over && UI.state === 'play') h += `<div class="act-row"><button id="btnHint" title="Показать лучший ход для выбранного игрока">💡 Подсказка</button><button id="btnThreat" class="${UI.threats ? 'on' : ''}" aria-pressed="${!!UI.threats}" title="Показать, что задумал соперник">⚠ Угрозы</button></div>`;
    if (UI.undo && !m.over) h += `<div class="act-row"><button id="btnUndo" title="Вернуть позицию до прошлого хода и ваши стрелки. Матч с откатами не меняет Эло.">↶ Отменить прошлый ход <kbd>Ctrl+Z</kbd></button></div>`;
    h += `<button id="btnGo" class="primary">${UI.state === 'waiting' ? 'Изменить приказы' : (UI.comboDraft?.edit ? 'Сохранить дебют' : UI.comboDraft ? 'Сохранить комбинацию' : 'Сделать ход') + ' <kbd>Enter</kbd>'}</button>`;
    $('actions').innerHTML = h;
    bindCombo();bindTactics();
    FC.Presentation.actions(UI,cu(),passOnly(),select);
    quick.labels();
    $('actions').querySelectorAll('[data-sel]').forEach((b) => (b.onclick = () => select(+b.dataset.sel)));
    const bra = $('btnResetAll'); if (bra) bra.onclick = resetPlan;
    const gkToggle = $('btnGkAI'); if (gkToggle) gkToggle.onclick = () => { m.gkAI = m.gkAI === false; resetPlan(); renderActions(); renderSit(); UI.dirty = true; };
    $('actions').querySelectorAll('[data-dt]').forEach((b) => (b.onclick = () => {
      pl.dtype = b.dataset.dt;
      if (pl.ball && pl.ball.kind === 'dribble') {
        // радиус меняется вместе с приёмом: изогнутый путь подрезаем под новый круг
        const ob = pl.ball;
        pl.ball = { kind: 'dribble', dtype: pl.dtype, tx: ob.tx, ty: ob.ty };
        if (ob.via && ob.via.length) { pl.ball.via = ob.via; setPath(pl.ball, pathPts(cu(), pl.ball)); }
        else { const [tx, ty] = clampU(ob.tx, ob.ty, toolRadius()); pl.ball.tx = tx; pl.ball.ty = ty; }
      }
      renderActions(); UI.dirty = true;
    }));
    $('actions').querySelectorAll('[data-st]').forEach((b) => (b.onclick = () => {
      const mm = m.m, pu = m.players[cu()], prev = pl.ball;
      // уже нарисованное ведение превращается в «ведение → удар» (в пределах радиуса ведения перед ударом)
      let pre = null;
      if (prev && prev.kind === 'shot' && prev.mx != null) pre = [prev.mx, prev.my];
      else if (prev && prev.kind === 'dribble' && Math.hypot(prev.tx - pu.x, prev.ty - pu.y) > 0.4) pre = clampU(prev.tx, prev.ty, shotMoveR(W(), cu()));
      pl.shotType = b.dataset.st; pl.mode = 'aimShot'; pl.move = null;
      const oy = pre ? pre[1] : pu.y;
      const far = oy < mm.W / 2 ? 1 : -1;
      const prevAim = prev && prev.kind === 'shot' ? prev.aimY : mm.W / 2 + far * mm.goalW * 0.36;
      pl.ball = { kind: 'shot', type: pl.shotType, aimY: prevAim };
      if (pre) { pl.ball.mx = pre[0]; pl.ball.my = pre[1]; }
      renderActions(); renderHint(); UI.dirty = true;
    }));
    const bs = $('btnShot'); if (bs) bs.onclick = () => { pl.shotOpen = !pl.shotOpen; renderActions(); };
    const bpc = $('btnPassCarry'); if (bpc) bpc.onclick = () => {
      const b = pl.ball; if (!b || b.kind !== 'pass') return;
      if (b.mx != null) { delete b.mx; delete b.my; } else { const q = carryDefault(); b.mx = q[0]; b.my = q[1]; pl.move = null; }
      pl.touched = true; renderActions(); renderHint(); UI.dirty = true;
    };
    const bh = $('btnHold'); if (bh) bh.onclick = () => {
      const pu = m.players[cu()];
      pl.move = null; pl.mode = 'idle'; pl.touched = true; pl.stay = true;
      pl.poke = pl.air = pl.slide = pl.slideOut = pl.dive = false;
      pl.ball = hasBall() && !passOnly() ? { kind: 'hold', dtype: 'carry', tx: pu.x, ty: pu.y } : null;
      renderActions(); renderHint(); UI.dirty = true;
    };
    const br = $('btnReset'); if (br) br.onclick = resetSelected;
    const straight=$('straightPass');
    if(straight) straight.onclick=()=>{delete pl.ball.bend; renderActions(); renderHint(); UI.dirty=true;};
    const bsl = $('btnSlide'); if (bsl) bsl.onclick = () => { pl.slide = !pl.slide; if (!pl.slide) pl.slideOut = false; pl.dive = false; if (pl.slide) pl.poke = pl.air = false; renderActions(); UI.dirty = true; };
    const bpk = $('btnPoke'); if (bpk) bpk.onclick = () => { pl.poke = !pl.poke; if (pl.poke) { pl.slide = pl.slideOut = pl.air = false; } pl.touched = true; renderActions(); UI.dirty = true; };
    const bair = $('btnAir'); if (bair) bair.onclick = () => { pl.air = !pl.air; if (pl.air) { pl.slide = pl.slideOut = pl.poke = false; } pl.touched = true; renderActions(); UI.dirty = true; };
    const bso = $('btnSlideOut'); if (bso) bso.onclick = () => { pl.slideOut = !pl.slideOut; renderActions(); UI.dirty = true; };
    const bdv = $('btnDive'); if (bdv) bdv.onclick = () => {
      pl.dive = !pl.dive; pl.slide = false; pl.slideOut = false;
      // радиус меняется: стрелку подрезаем под новый круг
      if (pl.move) { const [tx, ty] = clampU(pl.move.tx, pl.move.ty, toolRadius()); pl.move = { tx, ty }; }
      renderActions(); UI.dirty = true;
    };
    const bcl = $('btnCall'); if (bcl) bcl.onclick = () => { pl.call = !pl.call; renderActions(); };
    const bff = $('btnFF'); if (bff) bff.onclick = fastForward;
    $('actions').querySelectorAll('[data-rvj]').forEach((b) => (b.onclick = () => {
      const k = b.dataset.rvj, j = pl.ball && pl.ball.to;
      if (j == null) return;
      const oj = ensureOrder(j);
      closePassMenu();
      if (!k) { oj.recv = null; oj.recvPick = null; renderActions(); UI.dirty = true; return; }
      const RT = FC.RECV_TYPES[k];
      oj.touched = true;
      oj.recv = RT.pick === 'point' ? { type: k, dx: (m.userTeam === 0 ? 1 : -1) * recvR(k) * 0.7, dy: 0 } : RT.pick === 'aim' ? { type: k, aimY: volleyDefault(j) } : null;
      // переключаемся на адресата: точку или партнёра для приёма указывают на поле
      select(j);
      UI.plan.recvPick = k; UI.plan.mode = 'recv';
      renderActions(); renderHint(); UI.dirty = true;
      const who = '№' + m.players[j].num;
      toast(RT.pick === 'aim' ? 'Кликните точку в воротах — куда ' + who + ' пробьёт с лёта / головой' : RT.pick === 'point' ? 'Кликните, куда ' + who + ' уйдёт с мячом первым касанием' : RT.pick === 'mate' ? 'Кликните по партнёру или в свободную зону' : 'Кликните по партнёру дальше по линии мяча (или в точку), куда ' + who + ' пропустит мяч');
    }));
    $('actions').querySelectorAll('[data-rv]').forEach((b) => (b.onclick = () => {
      const k = b.dataset.rv;
      closePassMenu();
      if (!k) { pl.recv = null; pl.recvPick = null; pl.mode = 'idle'; }
      else {
        pl.recvPick = k; pl.mode = 'recv'; pl.touched = true;
        // приём на ход / переброс сразу «вперёд» — точку можно поправить кликом
        const pk = FC.RECV_TYPES[k].pick;
        pl.recv = pk === 'point' ? { type: k, dx: (m.userTeam === 0 ? 1 : -1) * recvR(k) * 0.7, dy: 0 } : pk === 'aim' ? { type: k, aimY: volleyDefault(cu()) } : null;
        if (pk === 'aim') toast('Кликните точку в воротах соперника — туда будет удар с лёта / головой');
      }
      renderActions(); renderHint(); UI.dirty = true;
    }));
    $('btnGo').onclick = confirmTurn;
    const bu = $('btnUndo'); if (bu) bu.onclick = undoTurn;
    const bHint = $('btnHint'); if (bHint) bHint.onclick = showHint;
    const bt = $('btnThreat'); if (bt) bt.onclick = toggleThreats;
    if (UI.state !== 'play') $('actions').querySelectorAll('button,select').forEach((b) => (b.disabled = !(b.id === 'btnGo' && UI.state === 'waiting')));
    syncMobile();
  }
  function renderHint() {
    const pl = UI.plan;
    let h = '';
    if (UI.state === 'thinking') return;
    if (UI.state === 'waiting') h = '<span>Приказы приняты. Ход разыграется, когда походит соперник</span><span>«Изменить приказы» — передумать, пока он не готов</span>';
    else if (UI.state === 'anim' || UI.state === 'goal') h = '<span>Все игроки двигаются одновременно…</span>';
    else if (!pl) h = '';
    else if (pl.mode === 'aimShot') h = '<span>Прицел: кликните или тяните к воротам. Оранжевый конус — разброс удара; вблизи ворот (меньше половины штрафной) мяч всегда летит в створ — решает только вратарь.</span><span>Тяните от игрока — сначала ведение, потом удар</span><span><kbd>Enter</kbd> — удар</span><span>ПКМ/<kbd>Esc</kbd> — отмена прицела</span>';
    else if (pl.mode === 'recv' && pl.recvPick) {
      const pk = FC.RECV_TYPES[pl.recvPick].pick;
      h = '<span>' + (pk === 'aim' ? 'Кликните или тяните к воротам соперника: куда бить с лёта (на пас верхом — головой). Целиться можно только в створ' : pk === 'point' ? 'Кликните или тяните: куда уйти с мячом первым касанием (фиолетовый круг)' : pk === 'mate' ? 'Кликните по партнёру или в свободную зону внутри фиолетового круга' : 'Кликните по партнёру дальше по линии мяча — пропустить к нему, или в точку — убежать на мяч самому') + '</span><span>ПКМ/<kbd>Esc</kbd> — отмена</span>';
    }
    else if (pl.mode === 'pickPassPoint') h = '<span>Красный круг — партнёр успеет за этот ход. Белый пунктир — пас в свободную зону, мяч можно будет подобрать следующим ходом.</span><span>Клик по своему игроку — задать свой забег</span><span><kbd>Enter</kbd> — сделать ход</span>';
    else if (hasBall() && movePass(pl.ball)) h = '<span>Ведение → пас: тяните от игрока — куда довести мяч перед пасом</span><span>Пас уйдёт из этой точки</span><span>Отмена — кнопка «Сначала ведение»</span><span><kbd>Enter</kbd> — сделать ход</span>';
    else if (hasBall() && feintPass(pl.ball)) h = '<span>Финт + пас: потяните от игрока — куда шагнуть с мячом перед пасом</span><span>Без стрелки шаг выбирается сам — в сторону от «купившегося» соперника</span>';
    else if (passOnly()) h = '<span>' + RESTART_NAMES[restartType()] + ': только пас — кликните по партнёру</span><span>Затем можно задать свой забег (клик по своему игроку)</span><span><kbd>Enter</kbd> — сделать ход</span>';
    else if (team() && hasBall()) h = '<span>Стрелка от владельца — дриблинг</span><span>Клик по партнёру — пас (после стрелки — ведение, потом пас)</span><span><kbd>'+ (quick.enabled()?quick.key('shoot'):'S') +'</kbd> — удар (можно после ведения)</span><span><kbd>Tab</kbd> — следующий игрок</span><span><kbd>Enter</kbd> — ход</span><span><kbd>Z</kbd> — зоны</span>';
    else if (team() && UI.match.ball.owner >= 0 && UI.match.players[UI.match.ball.owner].team !== UI.match.userTeam) h = '<span>Клик по сопернику — прессинг / опека / перекрыть пас</span><span>Стрелка от своего игрока — приказ</span><span><kbd>Tab</kbd> — следующий</span><span><kbd>Enter</kbd> — ход</span>';
    else if (team()) h = '<span>Тяните стрелку от любого своего игрока — приказ</span><span>Клик — выбрать (<kbd>Tab</kbd> — следующий)</span><span><kbd>Shift</kbd>/<kbd>Ctrl</kbd>+тянуть — линия/команда</span><span><kbd>Enter</kbd> — ход</span><span><kbd>H</kbd> — лучшие ходы</span><span><kbd>Z</kbd> — зоны</span>';
    else if (hasBall()) h = '<span>Тяните стрелку от своего игрока — дриблинг</span><span>Клик по партнёру — пас (после стрелки — ведение, потом пас)</span><span><kbd>'+ (quick.enabled()?quick.key('shoot'):'S') +'</kbd> — удар (можно после ведения)</span><span><kbd>Enter</kbd>/<kbd>Пробел</kbd> — ход</span><span><kbd>Z</kbd> — зоны</span>';
    else if (FC.AI.situation(UI.match) === 'defend') h = '<span>Клик по сопернику — прессинг / опека / подкат (в т. ч. в аут)</span><span>Или тяните стрелку сами</span><span><kbd>Enter</kbd> — ход</span><span><kbd>H</kbd> — лучший ход прошлого хода</span>';
    else h = '<span>Тяните стрелку от своего игрока (радиус ограничен кругом)</span><span><kbd>Enter</kbd>/<kbd>Пробел</kbd> — сделать ход</span><span><kbd>Esc</kbd> — сбросить</span><span><kbd>H</kbd> — показать лучший ход прошлого хода</span><span><kbd>Z</kbd> — зоны</span>';
    $('hintbar').innerHTML = h;
  }
  function renderAnalysisTeam(lt) {
    const ev = lt.eval, el = $('analysis');
    const evs = lt.events.filter((e) => e.type !== 'pass').map((e) => esc(e.text));
    el.classList.remove('hidden');
    const evHtml = evs.length ? '<div class="events">Что произошло: ' + evs.join(' · ') + '</div>' : '';
    if (!ev.items.length) {
      el.innerHTML = '<div class="cls-head"><span class="cls-icon" style="background:#9aa3ad">–</span><div><b>Без оценки</b><small>Приказов не было — игроки играли сами</small></div></div>' + evHtml;
      return;
    }
    const info = FC.CLASSES[ev.cls];
    const items = ev.items.slice().sort((a, b) => a.ev.acc - b.ev.acc);
    const li = items.map((it, k) => {
      const ci = FC.CLASSES[it.ev.cls], role = FC.ROLES[it.role];
      return `<details class="pitem"${k === 0 && it.ev.acc < 90 ? ' open' : ''}><summary><span class="cls-dot" style="background:${ci.color}" title="${ci.name}">${ci.sym}</span><b>№${it.num} ${role.short}</b><span class="pcls">${ci.name} · ${it.ev.acc}%</span><small>${esc(it.ev.desc)}</small></summary><ul class="why">${it.ev.text.map((t) => '<li>' + esc(t) + '</li>').join('')}${it.ev.risk ? '<li><b>Почему:</b> ' + esc(it.ev.risk) + '</li>' : ''}</ul></details>`;
    }).join('');
    el.innerHTML = `<div class="cls-head"><span class="cls-icon" style="background:${info.color}">${info.sym}</span><div><b>Ход команды: ${ev.acc}%</b><small>${info.name} · оценено игроков: ${ev.items.length} (сначала худшие)</small></div></div>
      <div class="pitems">${li}</div>
      ${evHtml}
      <label class="toggle"><input type="checkbox" id="chkBest" ${UI.viewPrev ? 'checked' : ''}> Показать позицию до хода и лучшие ходы <kbd>H</kbd></label>`;
    $('chkBest').onchange = (e) => toggleView(e.target.checked);
  }
  function renderAnalysis() {
    const lt = UI.lastTurn; if (!lt) return;
    if (lt.team) renderAnalysisTeam(lt); else renderAnalysisSingle(lt);
    const el = $('analysis'), quiet = FC.Profile.settings().quiet !== false && !UI.anOpen && UI.state !== 'replay';
    el.classList.toggle('compact', quiet);
    if (!el.querySelector('.more')) {
      const b = document.createElement('button'); b.className = 'more'; b.textContent = 'Подробнее ▾';
      b.onclick = () => { UI.anOpen = true; el.classList.remove('compact'); };
      el.appendChild(b);
    }
  }
  function renderAnalysisSingle(lt) {
    if (lt.eval.auto) {
      const evs = lt.events.filter((e) => e.type !== 'pass').map((e) => esc(e.text));
      $('analysis').classList.remove('hidden');
      $('analysis').innerHTML = '<div class="cls-head"><span class="cls-icon" style="background:#9aa3ad">⏩</span><div><b>Авто-ход</b><small>Без оценки — ваш игрок играл как ИИ</small></div></div>' + (evs.length ? '<div class="events">Что произошло: ' + evs.join(' · ') + '</div>' : '');
      return;
    }
    const ev = lt.eval, info = FC.CLASSES[ev.cls];
    const evs = lt.events.filter((e) => e.type !== 'pass' || e.text.includes('(вы)')).map((e) => esc(e.text));
    const el = $('analysis');
    el.classList.remove('hidden');
    el.innerHTML = `<div class="cls-head"><span class="cls-icon" style="background:${info.color}">${info.sym}</span><div><b>${info.name}</b><small>Точность хода ${ev.acc}% · ${esc(lt.desc)}</small></div></div>
      <ul class="why">${ev.text.map((t) => '<li>' + esc(t) + '</li>').join('')}${ev.risk ? '<li><b>Почему:</b> ' + esc(ev.risk) + '</li>' : ''}</ul>
      ${evs.length ? '<div class="events">Что произошло: ' + evs.join(' · ') + '</div>' : ''}
      <label class="toggle"><input type="checkbox" id="chkBest" ${UI.viewPrev ? 'checked' : ''}> Показать позицию до хода и лучший ход <kbd>H</kbd></label>`;
    $('chkBest').onchange = (e) => toggleView(e.target.checked);
  }
  function renderHistory() {
    $('history').innerHTML = UI.history.map((h) => {
      if (h.items) {
        const info = h.cls ? FC.CLASSES[h.cls] : { color: '#9aa3ad', sym: '–', name: 'Без оценки' };
        const dots = h.items.map((x) => `<i class="mini-dot" style="background:${FC.CLASSES[x.cls].color}" title="№${x.num}: ${FC.CLASSES[x.cls].name}"></i>`).join('');
        return `<li><span class="cls-dot" style="background:${info.color}" title="${info.name}">${info.sym}</span><span class="min">${h.minute}'</span><span>${h.acc != null ? 'Точность ' + h.acc + '% ' : esc(h.desc) + ' '}${dots}${h.events.length ? '<em>' + h.events.map(esc).join(' · ') + '</em>' : ''}</span></li>`;
      }
      const info = h.cls ? FC.CLASSES[h.cls] : { color: '#9aa3ad', sym: '⏩', name: 'Авто-ход' };
      return `<li><span class="cls-dot" style="background:${info.color}" title="${info.name}">${info.sym}</span><span class="min">${h.minute}'</span><span>${esc(h.desc)}${h.events.length ? '<em>' + h.events.map(esc).join(' · ') + '</em>' : ''}</span></li>`;
    }).join('');
  }

  // ============================================================ toasts
  function toast(text, cls) {
    const t = document.createElement('div');
    t.className = 'toast' + (cls ? ' ' + cls : '');
    t.textContent = text;
    const stack = $('toasts');
    if (stack.lastElementChild?.textContent === text) stack.lastElementChild.remove();
    stack.appendChild(t);
    while (stack.childElementCount > 3) stack.firstElementChild.remove();
    setTimeout(() => t.remove(), text.length > 60 ? 6500 : 3600);
  }
  UI.toast = toast;
  const notices = new Map(), pageTitle = document.title;
  function clearNotice(key) {
    notices.get(key)?.close();
    notices.delete(key);
    if (!notices.size) document.title = pageTitle;
    else document.title = '● Новые уведомления · ' + pageTitle;
  }
  UI.notice = function(key, text) {
    if (!document.hidden && document.hasFocus()) return;
    clearNotice(key);
    document.title = '● ' + text;
    notices.set(key, null);
    if (!FC.Profile.settings().desktopAlerts || window.Notification?.permission !== 'granted') return;
    try {
      const n = new Notification(pageTitle, { body: text, tag: 'matchlab-' + key });
      notices.set(key, n);
      n.onclick = () => { window.focus(); clearNotice(key); };
    } catch { /* The in-game banner and tab title remain available. */ }
  };
  function requestNotice(x) {
    const text = 'Заявка в друзья от ' + x.name;
    toast('👥 ' + text); UI.notice('friend', text);
  }
  function bindDesktopAlerts() {
    const check = $('desktopAlerts'), status = $('desktopHint');
    const sync = () => {
      const permission = window.Notification?.permission;
      check.checked = !!FC.Profile.settings().desktopAlerts && permission === 'granted';
      check.disabled = !permission || permission === 'denied';
      status.textContent = !permission ? 'В этом браузере доступны только сообщения в игре.' :
        permission === 'denied' ? 'Уведомления заблокированы в настройках сайта в браузере.' :
        'Оставьте вкладку открытой. Когда игра свёрнута, браузер может показать приглашение, заявку в друзья или сообщение о найденном сопернике.';
    };
    sync();
    check.onchange = async () => {
      const enabled = check.checked;
      check.disabled = true;
      try {
        if (enabled && Notification.permission === 'default') await Notification.requestPermission();
        FC.Profile.settings().desktopAlerts = enabled && Notification.permission === 'granted';
        FC.Profile.save();
      } catch { toast('Браузер не разрешил уведомления'); }
      sync();
    };
  }

  // ============================================================ review
  function passTotals(stats, side) {
    return '<div class="pass-totals">'+[0,1].map(t=>{
      const n=stats.passes[t], ok=stats.passesOk[t];
      const word=n%10===1 && n%100!==11?'пас':n%10>=2 && n%10<=4 && !(n%100>=12 && n%100<=14)?'паса':'пасов';
      return '<div><span class="chip '+(t?'b':'w')+'"></span> '+(t===side?'Ваша команда':'Соперник')+
        '<strong>'+n+' '+word+'</strong><small>Точных — '+ok+(n?' ('+Math.round(ok*100/n)+'%)':'')+'</small></div>';
    }).join('')+'</div>';
  }
  function finalClock(ms) {
    return Math.floor(ms/60000) + ':' + String(Math.floor(ms/1000)%60).padStart(2,'0') + ',' + String(ms%1000).padStart(3,'0');
  }
  function ratingHtml(entry, m) {
    const elo = entry.elo;
    const label = {
      queued: 'Эло · отправляем результат',
      wait: 'Эло · ждём подтверждения соперника',
      done: 'Эло · подтверждено сервером',
      local: 'Эло · на этом устройстве',
      expired: 'Нет подтверждения соперника',
      void: 'Эло не засчитано — результаты не совпали',
      error: 'Сервер отклонил результат'
    }[entry.ratingState];
    if (!elo) return '<b>—</b><span>' + (label || (m.duel ? 'товарищеский матч' : m.train ? 'тренировка без рейтинга' : 'без рейтинга · откатов ' + m.undos)) + '</span>';
    const pair = m.duel ? '<span>Сопернику по расчёту ' + (elo.delta <= 0 ? '+' : '') + (-elo.delta) + ' Эло</span>' : '';
    return '<b>' + elo.after + ' <span class="' + (elo.delta >= 0 ? 'delta-pos' : 'delta-neg') + '">' +
      (elo.delta >= 0 ? '+' : '') + elo.delta + '</span></b><span>' + (label || 'Рейтинг') + ' (было ' + elo.before + ')</span>' + pair;
  }
  function showReview() {
    const m = UI.match;
    FC.Sound.whistle(3); FC.Sound.crowd(false);
    const C0 = UI.curCfg || UI.cfg, duel = !!m.duel;
    const { sum, elo, entry } = finishMatch(m);
    const prof = FC.Profile.cur();
    let careerHtml = '', seasonRes = null;
    if (C0.career && prof.career) {
      const car = prof.career, opp = C0.oppName;
      seasonRes = FC.Career.playRound(car, sum.score[0], sum.score[1]);
      const d = FC.Career.DIVS[car.div];
      if (seasonRes) {
        const pd = FC.Career.DIVS[seasonRes.div];
        careerHtml = `<div class="ach-new">🏆 Сезон ${seasonRes.season} в лиге «${pd.name}» окончен: ${seasonRes.pos}-е место. ${seasonRes.champion ? '<b>Вы — чемпион Лиги Оракула!</b>' : seasonRes.promoted ? '<b>Повышение! Дальше — «' + d.name + '».</b>' : seasonRes.relegated ? 'Вылет в «' + d.name + '».' : 'Остаётесь в лиге.'}</div>`;
      } else {
        const pos = FC.Career.standings(car).findIndex((x) => x.me) + 1;
        careerHtml = `<div class="ach-new">🏆 Карьера: матч с «${esc(opp)}» сыгран. Тур ${car.round}/5, вы на ${pos}-м месте.</div>`;
      }
    }
    const newAch = duel ? [] : FC.Career.checkMatch(prof, sum, { turns: m.turn, season: seasonRes });
    FC.Profile.save();
    if (newAch.length) {
      careerHtml += '<div class="ach-new">🎖 Новые достижения: ' + newAch.map((a) => '<b>' + esc(a.name) + '</b>' + (FC.Career.unlockText(a) ? ' (в карьере открыто: ' + esc(FC.Career.unlockText(a)) + ')' : '')).join('; ') + '</div>';
      setTimeout(() => FC.Sound.grade('brilliant'), 900);
    }
    const resTxt = m.agreedDraw ? 'Ничья по соглашению' : sum.timeTie ? (sum.result === 1 ? 'Победа по запасу времени' : sum.result === 0 ? 'Поражение по запасу времени' : 'Ничья при равном времени') : m.resign >= 0 ? (m.resign === m.userTeam ? 'Поражение: вы сдались' : 'Победа: соперник сдался') : m.flag >= 0 ? (m.flag === m.userTeam ? 'Поражение: ваше время вышло' : 'Победа: у соперника вышло время') : sum.result === 1 ? 'Победа!' : sum.result === 0.5 ? 'Ничья' : 'Поражение';
    const rows = FC.CLASS_ORDER.map((k) => {
      const c = FC.CLASSES[k];
      return `<tr><td><span class="cls-dot" style="background:${c.color}">${c.sym}</span></td><td>${c.name}</td><td>${sum.counts[k]}</td></tr>`;
    }).join('');
    const s = sum.stats;
    const possT = s.poss[0] + s.poss[1] || 1;
    const tm = C0.control === 'team';
    $('reviewBody').innerHTML = `
      <div class="panel-head"><h2>Итоги матча</h2><span class="badge">${C0.career ? '🏆 Карьера · ' : ''}${tm ? '📋 Тренер · ' : ''}${FC.MODES[C0.mode].title} · ${duel ? '🤝 ' + esc(entry.foe) : FC.LEVELS[C0.level].icon + ' ' + FC.LEVELS[C0.level].name}</span></div>
      <div class="review-score"><span class="chip w"></span>${sum.score[0]} : ${sum.score[1]}<span class="chip b"></span></div>
      <div class="review-res">${resTxt}</div>
      ${sum.timeTie ? '<p class="note" style="text-align:center">Осталось у вас ' + finalClock(sum.timeTie[m.userTeam]) + ' · у соперника ' + finalClock(sum.timeTie[1-m.userTeam]) + '</p>' : ''}
      ${passTotals(s,m.userTeam)}
      <div class="stat-big">
        <div><b>${sum.graded ? sum.acc.toFixed(1) + '%' : '—'}</b><span>точность решений</span></div>
        <div><b>${sum.graded ? sum.gameRating : '—'}</b><span>рейтинг игры</span></div>
        <div id="reviewRating" role="status">${ratingHtml(entry,m)}</div>
      </div>
      ${careerHtml}
      <div id="reviewFriend">${duel ? friendOffer() : ''}</div>
      ${reviewExtras()}
      <div class="review-grid">
        <div><h3 style="margin:0 0 6px">${tm ? 'Приказы игрокам' : 'Ваши ходы'}</h3><table class="cls">${rows}</table></div>
        <div><h3 style="margin:0 0 6px">Статистика команд${duel ? (m.userTeam === 0 ? ' (вы — соперник)' : ' (соперник — вы)') : ''}</h3>
          <table class="cls">
            <tr><td></td><td>Удары (в створ)</td><td>${s.shots[0]} (${s.onTarget[0]}) — ${s.shots[1]} (${s.onTarget[1]})</td></tr>
            <tr><td></td><td>Владение</td><td>${Math.round(100 * s.poss[0] / possT)}% — ${Math.round(100 * s.poss[1] / possT)}%</td></tr>
            <tr><td></td><td>Точные пасы</td><td>${s.passesOk[0]}/${s.passes[0]} — ${s.passesOk[1]}/${s.passes[1]}</td></tr>
            <tr><td></td><td>Отборы</td><td>${s.tackles[0]} — ${s.tackles[1]}</td></tr>
          </table>
          <p class="note">${duel ? (elo ? 'В матче с другом рейтинг меняется только по результату: сколько один получил, столько другой потерял. Победа над сильным соперником стоит дороже.' : 'Товарищеский матч не меняет рейтинг.') + ' Достижения за матчи с друзьями не даются.' : tm ? 'Рейтинг меняется по результату (50%) и по точности приказов (50%): здесь вся команда — ваша.' : 'Рейтинг меняется по результату (35%) и по точности ваших решений (65%): счёт зависит и от ИИ-партнёров, а решения — только ваши.'}</p>
        </div>
      </div>
      <div class="panel-foot"><button data-go="menu">В меню</button><span>${tm || C0.career ? '' : '<button id="btnAgainPos">Сменить позицию</button> '}<button class="primary" id="btnAgain">${C0.career ? 'Продолжить карьеру' : duel ? 'Реванш' : 'Ещё матч'}</button></span></div>`;
    $('btnAgain').onclick = () => { if (duel) { duelAgain(); return; } UI.backStack = []; if (C0.career) { UI.match = null; $('scoreboard').classList.add('hidden'); go('career'); } else startMatch(C0); };
    $('reviewBody').querySelectorAll('[data-rk]').forEach((b) => (b.onclick = () => openReplay(+b.dataset.rk)));
    const brp = $('btnReplay'); if (brp) { brp.onclick = () => { openReplay(0); autoReplay(true); }; $('btnReport').onclick = () => go('report'); }
    const bwt = $('btnWatch'); if (bwt) bwt.onclick = () => { openReplay(0); cinemaReplay(true); };
    bindGraph($('reviewBody')); bindFriendOffer();
    if ($('btnAgainPos')) $('btnAgainPos').onclick = () => { startPick(); };
    UI.state = 'review';
    UI.backStack = [];
    UI.show('review');
    if (duel) { duelBar(); duelAgainPaint(); }
  }

  // ============================================================ задачи «найди лучший ход»
  function startPuzzleMatch(p, retry) {
    UI.match = FC.Puzzles.load(p);
    UI.puzzleRetry = !!retry;
    UI.curCfg = { mode: p.mode, rules: p.rules, level: p.level, control: 'single', puzzle: true };
    UI.preview = null;
    UI.history = []; UI.lastTurn = null; UI.viewPrev = false; UI.anim = null; UI.gifs = []; UI.undo = null;
    UI.turnLog = []; UI.advHist = [{ E: 0, goal: -1 }]; UI.ff = false; drawReset();
    $('coachbox').classList.add('hidden'); $('viewbanner').classList.add('hidden');
    UI.state = 'play';
    UI.backStack = [];
    UI.show(null);
    UI.R.walls = hasWalls(p);
    UI.R.setMode(UI.match.m);
    $('scoreboard').classList.remove('hidden');
    $('analysis').classList.add('hidden');
    const pr = FC.Profile.cur();
    $('badges').innerHTML = `<span class="badge">🧩 Задача #${p.id}</span><span class="badge">Сложность ${p.rating}</span><span class="badge">Ваш рейтинг ${pr.puzElo || 1200}</span><span class="badge">${FC.MODES[p.mode].title}</span>`;
    resetPlan();
    refreshAll();
    FC.Sound.crowd(false);
  }
  // Урок обучения (js/tutorial.js): позиция на один ход, без рейтинга.
  UI.startLesson = function (match, badges) {
    UI.match = match; UI.puzzleRetry = false; UI.daily = null;
    UI.curCfg = { mode: match.cfg.mode, rules: match.rules, level: match.lvl.id, control: 'single', lesson: true };
    UI.preview = null;
    UI.history = []; UI.lastTurn = null; UI.viewPrev = false; UI.anim = null; UI.gifs = []; UI.undo = null;
    UI.turnLog = []; UI.advHist = [{ E: 0, goal: -1 }]; UI.ff = false; drawReset();
    $('coachbox').classList.add('hidden'); $('viewbanner').classList.add('hidden');
    UI.state = 'play'; UI.backStack = [];
    UI.show(null);
    UI.R.walls = false; UI.R.setMode(match.m);
    $('scoreboard').classList.remove('hidden'); $('analysis').classList.add('hidden');
    $('badges').innerHTML = badges || '';
    resetPlan(); refreshAll();
    FC.Sound.crowd(false);
  };
  // Задача дня: обычная задача, но результат идёт ещё и в серию дней (js/home.js).
  UI.startDaily = function (p) { startPuzzleMatch(p); UI.daily = p.id; };
  UI.toggleView = (v) => toggleView(v);
  UI.toMenu = () => { UI.match = null; UI.state = 'menu'; $('scoreboard').classList.add('hidden'); $('coachbox').classList.add('hidden'); UI.show('menu'); };
  // Матч с ИИ с недостающими настройками по умолчанию (например, из обучения).
  UI.startMatch = function (c) {
    const cfg = Object.assign({}, UI.cfg, { length: 'normal', control: 'single', idle: 'auto', scenario: 'match', train: null, career: false }, c);
    if (!FC.FORMATIONS[cfg.mode][cfg.formation]) cfg.formation = Object.keys(FC.FORMATIONS[cfg.mode])[0];
    cfg.userSlot = defaultSlot(cfg.mode, cfg.formation);
    UI.cfg = cfg; startMatch(cfg);
  };
  function nextPuzzle() {
    UI.daily = null;
    const pr = FC.Profile.cur();
    const p = FC.Puzzles.pick(pr.puzElo || 1200, pr.puzRecent);
    if (!p) { toast('Задачи не найдены'); return; }
    startPuzzleMatch(p);
  }
  function puzzleResult() {
    const m = UI.match, p = m.puzzle, ev = UI.lastTurn.eval;
    const solved = FC.Puzzles.SOLVED.includes(ev.cls);
    const pr = FC.Profile.cur();
    let r = null;
    if (!UI.puzzleRetry) r = FC.Profile.applyPuzzle(p, solved);
    if (UI.daily === p.id && FC.Home) { const ds = FC.Home.dailyDone(solved); if (ds && ds.fresh && solved) toast('📅 Задача дня решена! Серия: ' + ds.streak + ' ' + FC.Home.daysWord(ds.streak), 'goal'); }
    UI.daily = null;
    const newAch = r ? FC.Career.checkPuzzles(pr) : [];
    if (newAch.length) { FC.Profile.save(); newAch.forEach((a) => toast('🎖 Достижение: ' + a.name, 'goal')); }
    if (solved) setTimeout(() => FC.Sound.grade('brilliant'), 350);
    UI.state = 'puzzleDone';
    const rt = r ? `Рейтинг задач: <b>${r.after}</b> (${r.delta >= 0 ? '+' : ''}${r.delta}). Серия: ${r.streak}${r.best > 1 ? ' · рекорд ' + r.best : ''}.` : 'Повторная попытка — рейтинг не меняется.';
    $('sitcard').innerHTML = `<div class="sit-title">${solved ? '<span class="pill att">Решено!</span>' : '<span class="pill def">Не решено</span>'}<span>Задача #${p.id} · ${p.rating}</span></div><div class="sit-sub">${solved ? 'Это лучший ход.' : 'Лучший ход показан бирюзовым — сравните со своим (синий).'} ${rt}</div>`;
    $('actions').innerHTML = '<button id="pzNext" class="primary" style="width:100%">Следующая задача <kbd>Enter</kbd></button><div class="act-row" style="margin-top:8px"><button id="pzRetry">Ещё раз эту</button><button id="pzView">Позиция до хода <kbd>H</kbd></button><button id="pzMenu">В меню</button></div>';
    $('pzNext').onclick = () => { UI.daily = null; nextPuzzle(); };
    $('pzRetry').onclick = () => startPuzzleMatch(p, true);
    $('pzView').onclick = () => toggleView();
    $('pzMenu').onclick = () => { UI.match = null; UI.state = 'menu'; $('scoreboard').classList.add('hidden'); $('coachbox').classList.add('hidden'); UI.show('menu'); };
    $('hintbar').innerHTML = '<span><kbd>Enter</kbd> — следующая задача</span><span><kbd>H</kbd> — позиция до хода и лучший ход</span>';
    if (!solved) toggleView(true);
    syncMobile();
  }

  // ============================================================ карьера
  function renderCareer() {
    const prof = FC.Profile.cur(), car = prof.career, body = $('careerBody');
    if (!car) {
      const opt = UI.careerOpt || (UI.careerOpt = { mode: '5v5', rules: 'fifa', control: 'single' });
      const card = (g, k, sel, t, s) => `<button class="opt${sel ? ' sel' : ''}" data-cg="${g}" data-ck="${k}"><span class="t">${t}</span><span class="s">${s}</span></button>`;
      body.innerHTML = `<p class="note">Начните в «Дворовой лиге» и поднимитесь до «Лиги Оракула». Сезон — 5 туров против 5 клубов: двое лучших повышаются, последний вылетает. В карьере у вас сначала базовый набор приёмов, остальные открываются за достижения.</p>
        <div class="setup-sec"><h3>Формат</h3><div class="opts">${['5v5', '11v11', '4v4'].map((k) => card('mode', k, opt.mode === k, FC.MODES[k].title, FC.MODES[k].sub)).join('')}</div></div>
        <div class="setup-sec"><p><b>Почти без случайности:</b> пасы, обводка и движение решаются по позиции — выбирается наиболее вероятный исход. Монетка бросается в ударах (гол, сейв или мимо — по показанным шансам) и в спорных единоборствах (подкат, второй соперник на пути, радуга, мяч после подката). Она одна и та же для обеих команд.</p><h3>Управление</h3><div class="opts">${card('control', 'single', opt.control === 'single', '⚽ Один игрок', 'Вы — один футболист')}${card('control', 'team', opt.control === 'team', '📋 Тренер', 'Вы командуете всеми')}</div></div>
        <div class="setup-sec"><h3>Правила</h3><div class="opts">${Object.values(FC.RULES).filter((r) => !r.only || r.only === opt.mode).map((r) => card('rules', r.id, opt.rules === r.id, r.title, r.desc)).join('')}</div></div>
        <div class="form-row"><label>Название вашего клуба<br><input type="text" id="inTeam" maxlength="24" value="${esc(opt.team || 'ФК ' + prof.name)}"></label></div>
        <div class="panel-foot"><button data-go="menu">Назад</button><button class="primary" id="btnCareerStart">Начать карьеру</button></div>`;
      body.querySelectorAll('[data-cg]').forEach((b) => (b.onclick = () => { opt[b.dataset.cg] = b.dataset.ck; opt.team = $('inTeam').value; renderCareer(); }));
      $('btnCareerStart').onclick = () => {
        prof.career = FC.Career.create(Object.assign({}, opt, { team: ($('inTeam').value || '').trim().slice(0, 24) || 'Ваша команда' }));
        FC.Profile.save(); renderCareer();
      };
      return;
    }
    const d = FC.Career.div(car), table = FC.Career.standings(car), opp = FC.Career.opponent(car);
    const ars = FC.Career.arsenal(prof.ach);
    const rows = table.map((c, i) => `<tr class="${c.me ? 'me' : ''}${i < 2 && car.div < 3 ? ' up' : ''}${i === 5 && car.div > 0 ? ' down' : ''}"><td>${i + 1}</td><td class="nm">${esc(c.name)}</td><td>${c.w + c.d + c.l}</td><td>${c.w}</td><td>${c.d}</td><td>${c.l}</td><td>${c.gf}:${c.ga}</td><td><b>${c.p}</b></td></tr>`).join('');
    const chips = [].concat(ars.pass.map((k) => FC.PASS_TYPES[k].name), ars.shot.map((k) => 'удар «' + FC.SHOT_TYPES[k].name + '»'), ars.dribble.map((k) => FC.DRIBBLE_TYPES[k].name), ars.recv.map((k) => FC.RECV_TYPES[k].name), ars.slide ? ['подкат'] : []);
    const last = car.history.length ? car.history[car.history.length - 1] : null;
    body.innerHTML = `<div class="career-head"><span class="badge">${d.icon} ${d.name}</span><span class="badge">Сезон ${car.season}</span><span class="badge">Тур ${Math.min(car.round + 1, 5)}/5</span><span class="badge">${FC.MODES[car.mode].title} · ${car.control === 'team' ? 'Тренер' : 'Один игрок'} · ${FC.RULES[car.rules].title}</span></div>
      ${last && car.round === 0 ? `<div class="ach-new">Прошлый сезон: ${last.pos}-е место${last.champion ? ' — чемпион!' : last.promoted ? ' — повышение!' : last.relegated ? ' — вылет.' : ''}</div>` : ''}
      <div class="career-grid">
        <div><table class="league"><tr><th>#</th><th style="text-align:left">Клуб</th><th>И</th><th>В</th><th>Н</th><th>П</th><th>Мячи</th><th>О</th></tr>${rows}</table>
          <p class="note">Зелёная полоса — зона повышения, красная — вылета.</p>
          ${opp ? `<button class="primary big" id="btnCareerPlay" style="width:100%">Играть тур: против «${esc(opp.name)}»</button>` : ''}</div>
        <div><h3 style="margin:0 0 6px">Ваш арсенал в карьере</h3><div class="chips">${chips.map((x) => '<span>' + esc(x) + '</span>').join('')}</div>
          <p class="note">Новые приёмы открываются за достижения — список в профиле.</p></div>
      </div>
      <div class="panel-foot"><button data-go="menu">В меню</button><button class="danger" id="btnCareerReset">Начать карьеру заново</button></div>`;
    const bp = $('btnCareerPlay');
    if (bp) bp.onclick = () => {
      const forms = Object.keys(FC.FORMATIONS[car.mode]);
      const fm = forms[0];
      const slot = car.control === 'team' ? 0 : (FC.FORMATIONS[car.mode][fm].findIndex((s) => s.r === 'CM' || s.r === 'ALA') >= 0 ? FC.FORMATIONS[car.mode][fm].findIndex((s) => s.r === 'CM' || s.r === 'ALA') : 1);
      UI.backStack = [];
      startMatch({ mode: car.mode, rules: car.rules, level: d.level, length: 'short', formation: fm, userSlot: slot, control: car.control, idle: car.mode === '11v11' ? 'auto' : 'stay', arsenal: ars, career: true, div: car.div, oppName: opp.name });
    };
    $('btnCareerReset').onclick = () => { if (confirm('Начать карьеру заново? Таблица и сезоны сбросятся (достижения останутся).')) { delete prof.career; FC.Profile.save(); renderCareer(); } };
  }

  // ============================================================ перемотка пустых ходов
  async function fastForward() {
    if (team() || UI.state !== 'play' || UI.ff || !UI.match || UI.match.over) return;
    const m = UI.match, u = m.userIdx;
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const near = () => {
      const c = m.ball.owner;
      if (c === u) return true;
      const bx = c >= 0 ? m.players[c].x : m.ball.x, by = c >= 0 ? m.players[c].y : m.ball.y;
      return Math.hypot(bx - m.players[u].x, by - m.players[u].y) < m.m.moveR * 1.8;
    };
    if (near()) { toast('Мяч рядом — этот ход стоит сыграть самому'); return; }
    UI.ff = true; UI.ffStop = false;
    toast('⏩ Перематываю, пока мяч далеко от вас (Esc — стоп)');
    let n = 0;
    while (n < 8 && !UI.ffStop && !m.over && !near()) {
      const pos = P();
      const before = { x: pos.x, y: pos.y, ball: Object.assign({}, m.ball), minute: FC.Engine.minute(m), down: m.players.map((p) => p.down) };
      let out;
      try { out = FC.Engine.playTurn(m, 'auto'); } catch (err) { console.error(err); break; }
      const tg = { x: Float64Array.from(out.plan.acts.map((a) => a.tx)), y: Float64Array.from(out.plan.acts.map((a) => a.ty)) };
      UI.lastTurn = { before, ua: out.ua, eval: out.eval, desc: '⏩ авто-ход', events: out.res.events, anim: out.res.anim, goalFor: out.res.goalFor, targets: tg };
      UI.turnLog.push(UI.lastTurn); FC.Social.castTurn();
      UI.history.unshift({ minute: before.minute, cls: null, desc: '⏩ авто-ход', events: out.res.events.filter((e) => e.type !== 'pass').map((e) => e.text) });
      UI.undo = null;
      startAnim(out, 0.55);
      while (UI.state !== 'play' && UI.state !== 'review') await sleep(40);
      n++;
      if (out.res.goalFor >= 0) break;
    }
    UI.ff = false;
    if (UI.state === 'play') { renderActions(); renderHint(); }
  }

  // ============================================================ разбор матча по ходам
  const KEY_CLS = ['blunder', 'brilliant', 'mistake', 'great'];
  function keyMoments() {
    const out = [];
    (UI.turnLog || []).forEach((lt, k) => {
      if (!lt.eval || lt.eval.auto) return;
      let cls = null, text = lt.desc;
      if (lt.team) {
        for (const c of KEY_CLS) { const it = lt.eval.items.find((x) => x.ev.cls === c); if (it) { cls = c; text = '№' + it.num + ': ' + it.ev.desc; break; } }
      } else if (KEY_CLS.includes(lt.eval.cls)) cls = lt.eval.cls;
      if (cls) out.push({ k, cls, minute: lt.before.minute, text });
    });
    return out;
  }
  function advGraph() {
    const H = UI.advHist || [], n = H.length;
    if (n < 2) return '';
    const w = 640, h = 110, mid = h / 2;
    const xs = (i) => (i / (n - 1)) * w, ys = (E) => mid - M.clamp(E, -3, 3) / 3 * (mid - 8);
    const pts = H.map((p, i) => xs(i).toFixed(1) + ',' + ys(p.E).toFixed(1)).join(' L');
    let marks = '';
    H.forEach((p, i) => { if (p.goal >= 0) marks += `<text x="${xs(i).toFixed(1)}" y="${p.goal === (UI.match ? UI.match.userTeam : 0) ? 14 : h - 5}" font-size="12" text-anchor="middle">⚽</text>`; });
    for (const km of keyMoments()) {
      const i = Math.min(n - 1, km.k + 1), c = FC.CLASSES[km.cls];
      marks += `<circle cx="${xs(i).toFixed(1)}" cy="${ys(H[i].E).toFixed(1)}" r="5" fill="${c.color}" stroke="#fff" stroke-width="1.5"><title>${km.minute}' ${c.name}</title></circle>`;
    }
    return `<svg class="advgraph" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none"><rect width="${w}" height="${h}" fill="#403d39"/><path d="M0,${h} L${pts} L${w},${h} Z" fill="#f4f4f4"/><line x1="0" y1="${mid}" x2="${w}" y2="${mid}" stroke="#9aa3ad" stroke-dasharray="4 4"/>${marks}</svg>`;
  }
  function reviewExtras() {
    if (!UI.turnLog || !UI.turnLog.length) return '';
    const km = keyMoments();
    const list = km.slice(0, 10).map((x) => { const c = FC.CLASSES[x.cls]; return `<button class="km" data-rk="${x.k}"><span class="cls-dot" style="background:${c.color}">${c.sym}</span><span class="min">${x.minute}'</span><span>${esc(x.text)}</span></button>`; }).join('');
    return `<div class="act-row review-go"><button id="btnReport" class="primary">🔍 Подробный разбор</button><button id="btnReplay">▶ Повтор партии</button><button id="btnWatch" title="Все ходы подряд одной анимацией, без стрелок и оценок">🎬 Смотреть матч</button></div>
      <h3 style="margin:14px 0 6px">Ход матча</h3>${advGraph()}<div class="note">Белое — преимущество вашей команды, точки — ключевые моменты, ⚽ — голы. Нажмите на график, чтобы открыть этот ход.</div>
      <div class="review-km"><h3 style="margin:10px 0 6px">Ключевые моменты</h3>${list || '<p class="note">Ни зевков, ни гениальных ходов — ровный матч.</p>'}
</div>`;
  }
  function bindGraph(box) {
    const g = box.querySelector('.advgraph'); if (!g) return;
    g.onclick = (e) => { const r = g.getBoundingClientRect(); openReplay(Math.round((e.clientX - r.left) / r.width * (UI.advHist.length - 1)) - 1); };
  }

  // ---- итог партии: рейтинг, запись в «Мои матчи» и повтор. Считается один раз, даже если итоги открылись снова.
  function finishMatch(m, why) {
    if (m.done) return { ...m.done, elo: m.done.entry.elo };
    const P = FC.Profile, C0 = UI.curCfg || UI.cfg, d = UI.duel, duel = !!m.duel, cut = why === 'cut';
    const sum = FC.Engine.summary(m), id = duel ? d.room + '-' + d.game : 'm' + Date.now().toString(36) + FC.DuelNet.random(6);
    const old = P.findRecent(id);
    if (old) { UI.entry = old; return (m.done = { sum, elo: old.elo, entry: old }); }
    const before = matchSides(); // имена и Эло до начисления
    let elo = null;
    if (duel && !cut) {
      if (d.rate) elo = P.applyDuel(sum.result, [d.rate[m.userTeam], d.rate[1 - m.userTeam]]);
      const x = d.card && FC.Friends.touch(d.card);
      if (x) x[sum.result === 1 ? 'w' : sum.result === 0 ? 'l' : 'd']++;
    } else if (!duel && !m.undos && !m.train) { const r = P.applyMatch(sum, C0); elo = { before: r.before, after: r.after, delta: r.delta }; }
    const entry = P.addRecent({
      sides: before,
      ratingState: duel && elo ? (FC.Account.me() ? 'queued' : 'local') : null,
      id, t: Date.now(), kind: duel ? 'duel' : C0.control === 'team' ? 'team' : 'single', rep: false,
      foe: duel ? d.foe : C0.career ? C0.oppName : 'ИИ «' + FC.LEVELS[C0.level].name + '»', uid: duel && d.card ? d.card.uid : '',
      score: sum.score, side: m.userTeam, result: cut ? null : sum.result, why: m.agreedDraw ? 'agreement' : m.resign >= 0 ? 'resign' : m.flag >= 0 ? 'flag' : sum.timeTie ? 'clock' : '', finalMs: sum.timeTie,
      acc: sum.graded ? Math.round(sum.acc * 10) / 10 : null, elo, mode: C0.mode, rules: C0.rules
    });
    if (entry.ratingState === 'queued') FC.Account.report(id, m.userTeam, sum.result);
    UI.entry = entry; saveGame(entry);
    if (!cut) try { FC.Social.uploadGame(UI); } catch (e) { /* запись для зрителей не мешает итогам */ }
    return (m.done = { sum, elo, entry });
  }
  // Полная запись для повтора. Места в браузере может не хватить: матч останется в списке, но без разбора.
  function saveGame(entry) {
    if (!UI.turnLog || !UI.turnLog.length) return;
    let rec;
    try { rec = FC.Archive.pack(entry.id, { match: UI.match, turnLog: UI.turnLog, advHist: UI.advHist.slice(), cfg: UI.curCfg }); } catch (e) { console.error(e); return; }
    FC.Archive.put(rec).then(() => {
      const P = FC.Profile, keep = [].concat(...Object.values(P.data.profiles).map((p) => p.recent.filter((x) => x.rep || x.id === entry.id).slice(0, FC.Archive.keep).map((x) => x.id)));
      const live = P.findRecent(entry.id); if (live) live.rep = true;
      Object.values(P.data.profiles).forEach((p) => p.recent.forEach((x) => { if (x.rep && !keep.includes(x.id)) x.rep = false; }));
      P.save(); if (UI.screen === 'matches') renderMatches();
      return FC.Archive.trim(keep);
    }).catch((e) => console.error('Повтор не сохранён:', e));
  }

  // ---- ходы соперника оцениваются после матча, когда открыт разбор: во время игры это тормозило бы розыгрыш
  const noEval = (lt) => ({ team: true, items: [], acc: null, cls: null, targets: { x: lt.before.x, y: lt.before.y } });
  async function foeJob() {
    const m = UI.match, log = UI.turnLog, adv = UI.advHist, entry = UI.entry, cfg = UI.curCfg;
    if (!m || !m.duel || !m.over || m.foeJob) return;
    const todo = log.filter((lt) => lt.foe && !lt.foe.eval); if (!todo.length) return;
    m.foeJob = true;
    for (let k = 0; k < todo.length; k++) {
      const lt = todo[k]; m.foeDone = [k, todo.length];
      const w = $('reportBody').querySelector('.duel-status'); if (w && UI.screen === 'report') w.textContent = `Разбираем ходы соперника: ${k + 1} из ${todo.length}…`;
      let r;
      try { r = await FC.Duel.evaluateFoe(m, lt.raw.pre, lt.raw.pk); } catch (e) { console.error(e); r = { orders: lt.foe.orders, eval: noEval(lt) }; }
      lt.foe = { orders: r.orders, eval: r.eval }; lt.raw = null;
      if (UI.match !== m) { m.foeJob = false; return; }
      if (UI.state === 'replay' && UI.rpSide === 'foe' && !UI.rpPlay && !UI.anim && !UI.rpHold && log[UI.replayK] === lt) showReplayTurn();
    }
    m.foeJob = false; m.foeDone = null;
    if (UI.screen === 'report') renderReport(); else if (UI.state === 'replay' && UI.rpSide === 'foe') renderReplayList();
    if (entry && entry.rep) FC.Archive.put(FC.Archive.pack(entry.id, { match: m, turnLog: log, advHist: adv.slice(), cfg })).catch(() => {});
  }

  function renderReport() {
    const m = UI.match, e = UI.entry; if (!m || !e) return;
    const g = { turnLog: UI.turnLog, advHist: UI.advHist, players: m.players, userTeam: m.userTeam, userIdx: m.userIdx };
    const r = FC.Analysis.report(g), box = $('screen-report').firstElementChild, y = box.scrollTop;
    $('reportHead').innerHTML = `<span class="chip ${m.userTeam === 0 ? 'w' : 'b'}"></span><b>${FC.Views.score(e)}</b><span>${esc(FC.Views.result(e))} · ${esc(e.foe)}</span>${e.elo ? '<span>Эло ' + FC.Views.delta(e.elo) + '</span>' : ''}`;
    const wait = m.duel && !r.foe && UI.turnLog.some((lt) => lt.foe);
    $('reportBody').innerHTML = FC.Views.report(r, g, { foeName: 'точность: ' + e.foe, graph: advGraph() + '<div class="note">Белое — ваше преимущество. Нажмите на график или на любой момент ниже, чтобы открыть этот ход на поле.</div>', progress: wait ? m.foeDone || [0, UI.turnLog.length] : null });
    $('reportBody').querySelectorAll('[data-rk]').forEach((b) => (b.onclick = () => openReplay(+b.dataset.rk, b.dataset.rs)));
    bindGraph($('reportBody'));
    $('btnReportPlay').onclick = () => { openReplay(0); autoReplay(true); };
    box.scrollTop = y;
    foeJob();
  }

  // ---- повтор на поле
  // UI.rpSide — чьи приказы показаны ярко, UI.rpPlay — идёт просмотр всей партии, UI.rpHold — пауза после хода.
  const RP_SPEED = [0.5, 1, 2, 4];
  function openReplay(k, side) {
    if (!UI.turnLog || !UI.turnLog.length) return;
    if (!UI.bannerHTML) UI.bannerHTML = $('viewbanner').innerHTML;
    UI.replayFrom = UI.screen || 'review';
    UI.state = 'replay'; drawReset(); UI.fx = null;
    UI.rpPlay = false; UI.rpHold = false; UI.rpCinema = false; UI.rpSide = side === 'foe' && UI.match.duel ? 'foe' : 'me'; UI.rpSpeed = UI.rpSpeed || 1;
    UI.replayK = M.clamp(k, 0, UI.turnLog.length - 1);
    renderReplayBar(); UI.show(null); showReplayTurn();
    foeJob();
  }
  function replayTurn(k) {
    const lt = UI.turnLog[k];
    if (UI.rpSide !== 'foe' || !lt.foe) return Object.assign({}, lt, { other: lt.foe && lt.foe.orders });
    const ev = lt.foe.eval || noEval(lt);
    return Object.assign({}, lt, { orders: lt.foe.orders, localGrades: lt.eval.items, eval: ev, targets: ev.targets, other: lt.orders, desc: '' });
  }
  function renderReplayBar() {
    const N = UI.turnLog.length, duel = !!UI.match.duel, kms = keyMoments().map((x) => x.k);
    $('replaybar').innerHTML = `<div class="rp-btns"><button id="rpPrevK" title="Предыдущий ключевой момент" aria-label="Предыдущий ключевой момент">⏮</button><button id="rpPrev" title="Ход назад (←)" aria-label="Ход назад">◀</button><button id="rpPlay" class="primary"></button><button id="rpNext" title="Ход вперёд (→)" aria-label="Ход вперёд">▶</button><button id="rpNextK" title="Следующий ключевой момент" aria-label="Следующий ключевой момент">⏭</button></div>
      <div class="rp-seek"><input type="range" id="rpSeek" min="0" max="${N - 1}" step="1" aria-label="Ход партии"><span id="rpText"></span></div>
      <div class="rp-btns"><button id="rpSpeed" title="Скорость просмотра"></button>${duel ? '<button data-rps="me" title="Разбирать мои приказы">Мои</button><button data-rps="foe" title="Разбирать приказы соперника">Соперник</button>' : ''}<button id="rpCinema" title="Смотреть матч целиком: все ходы подряд, с отметками ! и !!, без пауз между ходами">🎬 Матч целиком</button><button id="rpInfo" data-mobile-window="review">Разбор</button><button id="rpExit" title="Закрыть повтор (Esc)">Закрыть</button></div>`;
    $('rpPrev').onclick = () => stepReplay(-1); $('rpNext').onclick = () => stepReplay(1);
    $('rpPlay').onclick = () => autoReplay(!UI.rpPlay);
    $('rpPrevK').onclick = () => { const p = kms.filter((x) => x < UI.replayK).pop(); if (p != null) gotoReplay(p); };
    $('rpNextK').onclick = () => { const p = kms.find((x) => x > UI.replayK); if (p != null) gotoReplay(p); };
    $('rpSeek').oninput = (e) => gotoReplay(+e.target.value); $('rpSeek').onchange = (e) => e.target.blur();
    $('rpSpeed').onclick = () => { UI.rpSpeed = RP_SPEED[(RP_SPEED.indexOf(UI.rpSpeed) + 1) % RP_SPEED.length]; paintReplayBar(); };
    $('replaybar').querySelectorAll('[data-rps]').forEach((b) => (b.onclick = () => { autoReplay(false); UI.rpSide = b.dataset.rps; showReplayTurn(); }));
    $('rpCinema').onclick = () => cinemaReplay(!UI.rpCinema);
    $('rpExit').onclick = closeReplay;
  }
  function paintReplayBar() {
    const N = UI.turnLog.length, k = UI.replayK; if (!$('rpPlay')) return;
    $('rpPlay').textContent = UI.rpPlay ? '⏸ Пауза' : '▶ Смотреть';
    const rc = $('rpCinema'); if (rc) { rc.classList.toggle('on', !!UI.rpCinema); rc.setAttribute('aria-pressed', !!UI.rpCinema); }
    $('rpSeek').value = k; $('rpText').textContent = `Ход ${k + 1}/${N} · ${UI.turnLog[k].before.minute}'`;
    $('rpSpeed').textContent = String(UI.rpSpeed).replace('.', ',') + '×';
    $('rpPrev').disabled = k === 0; $('rpNext').disabled = k === N - 1;
    $('replaybar').querySelectorAll('[data-rps]').forEach((b) => { b.classList.toggle('on', b.dataset.rps === UI.rpSide); b.setAttribute('aria-pressed', b.dataset.rps === UI.rpSide); });
  }
  // Счёт, минута и шкала преимущества — на выбранный ход, а не на конец матча.
  function paintReplayScore(after) {
    const k = UI.replayK, lt = UI.turnLog[k], h = UI.match.history[k], s = (h ? h.score : UI.match.score).slice();
    if (!after && lt.goalFor >= 0) s[lt.goalFor]--;
    $('score').textContent = s.join(' : ');
    $('clock').textContent = lt.before.minute + "'";
    $('turninfo').textContent = 'Ход ' + (k + 1) + '/' + UI.turnLog.length;
    const E = UI.advHist[after ? k + 1 : k]; if (E) paintEval(E.E);
  }
  function renderReplayList() {
    const h = UI.match.history, ol = $('history');
    if (UI.rpCinema && ol.children.length === UI.turnLog.length && ol.firstElementChild?.classList.contains('rp-li')) {
      ol.querySelector('.on')?.classList.remove('on');
      const current = ol.children[UI.replayK];
      current.classList.add('on');
      ol.scrollTop += current.getBoundingClientRect().top - ol.getBoundingClientRect().top - (ol.clientHeight - current.clientHeight) / 2;
      return;
    }
    ol.innerHTML = UI.turnLog.map((lt, k) => {
      const ev = UI.rpSide === 'foe' && lt.foe ? lt.foe.eval : lt.eval, info = ev && ev.cls ? FC.CLASSES[ev.cls] : { color: '#9aa3ad', sym: '–', name: 'Без оценки' };
      const evs = lt.events.filter((e) => e.type !== 'pass').map((e) => esc(e.text)).join(' · ');
      return `<li class="rp-li${k === UI.replayK ? ' on' : ''}"><button data-k="${k}"><span class="cls-dot" style="background:${info.color}" title="${info.name}">${info.sym}</span><span class="min">${lt.before.minute}'</span><span>${lt.goalFor >= 0 && h[k] ? `<b>⚽ ${h[k].score[0]} : ${h[k].score[1]}</b> ` : ''}${ev && ev.acc != null ? 'Точность ' + ev.acc + '%' : 'Без оценки'}${evs ? '<em>' + evs + '</em>' : ''}</span></button></li>`;
    }).join('');
    ol.querySelectorAll('[data-k]').forEach((b) => (b.onclick = () => gotoReplay(+b.dataset.k)));
    const on = ol.querySelector('.on'); if (on) ol.scrollTop += on.getBoundingClientRect().top - ol.getBoundingClientRect().top - (ol.clientHeight - on.clientHeight) / 2;
  }
  function showReplayTurn() {
    const k = UI.replayK, lt = UI.lastTurn = replayTurn(k), foe = UI.rpSide === 'foe', duel = !!UI.match.duel, quick = UI.rpPlay;
    UI.viewPrev = true; UI.anim = null; UI.rpHold = false; UI.anOpen = true; UI.cbOpen = false; FC.Marks.reset();
    $('goalflash').classList.add('hidden');
    const vb = $('viewbanner'); vb.classList.toggle('hidden', quick);
    vb.innerHTML = `<b class="c-run">Синим</b> — ${foe ? 'приказы соперника' : 'ваш ход'}, <b class="c-ghost">бирюзовым</b> — лучше${duel ? ', бледным — ' + (foe ? 'ваши приказы' : 'приказы соперника') : ''}`;
    const a = UI.advHist[k], b = UI.advHist[k + 1], d = a && b ? b.E - a.E : 0;
    const pending = duel && foe && UI.turnLog[k].foe && !UI.turnLog[k].foe.eval;
    $('sitcard').innerHTML = `<div class="sit-title"><span class="pill att">Повтор</span><span>Ход ${k + 1} из ${UI.turnLog.length} · ${foe ? 'соперник' : 'вы'}</span></div><div class="sit-sub">${pending ? 'Оцениваем ход соперника…' : lt.eval && lt.eval.auto ? 'Это был авто-ход, он не оценивался.' : b ? `Преимущество: ${FC.Views.sgn(a.E)} → ${FC.Views.sgn(b.E)}${Math.abs(d) >= 0.2 ? (d > 0 ? ', ход в вашу пользу.' : ', ход в пользу соперника.') : '.'}` : ''}${foe && !pending ? ' В тексте разбора «ваш» — это сторона соперника.' : ''}</div>`;
    $('actions').innerHTML = '';
    $('hintbar').innerHTML = '<span><kbd>←</kbd>/<kbd>→</kbd> — ходы</span><span><kbd>Пробел</kbd> — смотреть / пауза</span><span><kbd>Enter</kbd> — показать один ход</span><span><kbd>Esc</kbd> — закрыть</span>';
    if (pending) $('analysis').classList.add('hidden'); else renderAnalysis();
    if (!quick && lt.eval && !lt.eval.auto && !pending) renderCoachBox(); else { $('coachbox').classList.add('hidden'); UI.gifs = []; }
    paintReplayScore(false); paintReplayBar(); renderReplayList();
    UI.dirty = true;
  }
  function gotoReplay(k) {
    if (UI.state !== 'replay') return;
    clearTimeout(UI.rpTimer); UI.rpPlay = false; UI.rpCinema = false;
    UI.replayK = M.clamp(k, 0, UI.turnLog.length - 1); showReplayTurn();
  }
  function stepReplay(d) { const k = UI.replayK + d; if (UI.state === 'replay' && k >= 0 && k < UI.turnLog.length) gotoReplay(k); }
  // Смотреть всю партию подряд: приказы, розыгрыш, короткая пауза, следующий ход.
  function autoReplay(on) {
    if (UI.state !== 'replay') return;
    clearTimeout(UI.rpTimer);
    const was = UI.rpPlay; UI.rpPlay = on;
    if (UI.rpCinema) {
      // «Матч целиком»: пауза держит последний кадр, продолжение — со следующего хода
      if (on && !UI.anim) { if (UI.rpHold) UI.replayK = UI.replayK < UI.turnLog.length - 1 ? UI.replayK + 1 : 0; runReplay(); }
      paintReplayBar(); return;
    }
    if (on) { if (!was && UI.replayK === UI.turnLog.length - 1) UI.replayK = 0; runReplay(); } else if (was) showReplayTurn();
    paintReplayBar();
  }
  function runReplay() {
    if (UI.rpCinema) { cinemaTurn(); playReplay(); return; }
    showReplayTurn(); UI.rpTimer = setTimeout(playReplay, 900 / UI.rpSpeed);
  }
  // «Матч целиком»: все ходы подряд одной анимацией — без стрелок приказов, оценок и пауз между ходами.
  function cinemaReplay(on) {
    if (UI.state !== 'replay') return;
    clearTimeout(UI.rpTimer);
    if (!on) { UI.rpCinema = false; UI.anim = null; UI.rpPlay = false; showReplayTurn(); paintReplayBar(); return; }
    UI.rpCinema = true; UI.anim = null; UI.rpPlay = true;
    if (UI.replayK >= UI.turnLog.length - 1) UI.replayK = 0;
    runReplay(); paintReplayBar();
  }
  // Темп зависит от пройденного расстояния. Статичные ходы пропускаем.
  function cinemaDuration(a) {
    const { maxD } = animPrep(a);
    let flight = 0, prev;
    for (const k of a.ball || []) {
      if (prev) flight += Math.hypot(k.x - prev.x, k.y - prev.y) || 0;
      prev = k;
    }
    if (maxD < 0.03 && flight < 0.03 && !a.fx?.length) return 0;
    return M.clamp(Math.max(950 * maxD / UI.match.m.moveR, flight * 42), 220, 1250);
  }
  function cinemaTurn() {
    while (UI.replayK < UI.turnLog.length - 1) {
      const turn = UI.turnLog[UI.replayK];
      if (turn.goalFor >= 0 || cinemaDuration(turn.anim) || FC.Presentation.highlights(turn,UI.match.userIdx).length) break;
      UI.replayK++;
    }
    const k = UI.replayK; UI.lastTurn = replayTurn(k);
    UI.viewPrev = false; UI.rpHold = false; UI.popT = 0; UI.anOpen = false; UI.cbOpen = false; FC.Marks.reset();
    $('goalflash').classList.add('hidden'); $('viewbanner').classList.add('hidden');
    $('analysis').classList.add('hidden'); $('coachbox').classList.add('hidden'); UI.gifs = [];
    $('sitcard').innerHTML = `<div class="sit-title"><span class="pill att">Матч</span><span>${UI.turnLog[k].before.minute}' · ход ${k + 1} из ${UI.turnLog.length}</span></div>`;
    $('actions').innerHTML = '';
    $('hintbar').innerHTML = '<span><kbd>Пробел</kbd> — пауза / дальше</span><span><kbd>←</kbd>/<kbd>→</kbd> — к разбору хода</span><span><kbd>Esc</kbd> — закрыть</span>';
    paintReplayScore(false); paintReplayBar(); renderReplayList();
    UI.dirty = true;
  }
  function playReplay() {
    if (UI.state !== 'replay' || UI.anim) return;
    clearTimeout(UI.rpTimer);
    UI.viewPrev = false; UI.rpHold = false; $('viewbanner').classList.add('hidden'); $('coachbox').classList.add('hidden'); UI.gifs = [];
    const marks=FC.Presentation.highlights(UI.turnLog[UI.replayK],UI.match.userIdx);
    UI.anim = { marks, t0: performance.now(), dur: (UI.rpCinema ? Math.max(marks.length?700:1, cinemaDuration(UI.lastTurn.anim)) : 1200) * FC.relayScale(UI.lastTurn.anim.ball) / (UI.rpPlay ? UI.rpSpeed : 1), a: UI.lastTurn.anim, replay: true };
  }
  function replayAnimEnd() {
    const lt = UI.lastTurn, goal = lt.goalFor >= 0, k = UI.replayK, sp = UI.rpPlay ? UI.rpSpeed : 1;
    UI.anim = null; UI.rpHold = true; paintReplayScore(true);
    if (goal) { const gf = $('goalflash'); gf.textContent = lt.goalFor === UI.match.userTeam ? 'ГОЛ!' : 'ГОЛ соперника'; gf.classList.remove('hidden'); }
    clearTimeout(UI.rpTimer);
    if (UI.rpCinema) {
      if (UI.rpPlay && k < UI.turnLog.length - 1) {
        // после гола — короткая пауза со вспышкой «ГОЛ!», потом розыгрыш с центра
        if (goal) UI.rpTimer = setTimeout(() => {
          if (UI.state !== 'replay' || !UI.rpPlay || UI.replayK !== k) return;
          $('goalflash').classList.add('hidden'); UI.replayK++; runReplay();
        }, 1400 / sp);
        else { UI.replayK++; runReplay(); }
      } else { UI.rpPlay = false; paintReplayBar(); }
      return;
    }
    UI.rpTimer = setTimeout(() => {
      if (UI.state !== 'replay' || UI.replayK !== k) return;
      if (UI.rpPlay && k < UI.turnLog.length - 1) { UI.replayK++; runReplay(); } else { UI.rpPlay = false; showReplayTurn(); }
    }, (goal ? 1300 : UI.rpPlay ? 250 : 700) / sp);
  }
  function closeReplay() {
    clearTimeout(UI.rpTimer); UI.rpPlay = false; UI.rpHold = false; UI.rpCinema = false;
    UI.viewPrev = false; UI.anim = null; $('goalflash').classList.add('hidden');
    const vb = $('viewbanner'); vb.classList.add('hidden'); if (UI.bannerHTML) vb.innerHTML = UI.bannerHTML;
    $('coachbox').classList.add('hidden'); UI.gifs = [];
    UI.state = 'review';
    UI.show(UI.replayFrom || 'review');
  }

  // ============================================================ мои матчи
  function renderMatches() {
    const p = FC.Profile.cur(), tab = UI.mTab || 'all';
    $('matchesBody').innerHTML = FC.Views.matches(p.recent, tab, p, sparkline(p.history.filter((h) => h.control === 'rated'), '#d29a2a'));
    $('matchesBody').querySelectorAll('[data-mtab]').forEach((b) => (b.onclick = () => { UI.mTab = b.dataset.mtab; renderMatches(); }));
    $('matchesBody').querySelectorAll('[data-open]').forEach((b) => (b.onclick = () => openSaved(b.dataset.open)));
  }
  async function openSaved(id) {
    const e = FC.Profile.findRecent(id); let rec = null;
    try { rec = await FC.Archive.get(id); } catch (err) { console.error(err); }
    if (!e || UI.screen !== 'matches') return;
    if (!rec) { e.rep = false; FC.Profile.save(); renderMatches(); toast('Запись этой партии не сохранилась'); return; }
    Object.assign(UI, { match: rec.match, turnLog: rec.turnLog, advHist: rec.advHist, curCfg: rec.cfg, entry: e, history: [], lastTurn: null, anim: null, gifs: [], undo: null, comboDraft: null, comboQueue: null, orders: {}, sel: -1, plan: newPlan(), pitchZoom: false, viewPrev: false, state: 'review' });
    UI._W = null; $('pitchwrap').classList.remove('zoomed');
    UI.R.walls = hasWalls(rec.cfg); UI.R.setMode(rec.match.m);
    paintSides(e.sides, rec.match.userTeam);
    $('scoreboard').classList.remove('hidden'); renderBadges(rec.cfg);
    go('report');
  }

  // ============================================================ profile
  function sparkline(hist, color) {
    if (!hist.length) return '<p class="note">Сыграйте матч, чтобы увидеть график рейтинга.</p>';
    const pts = [1200].concat(hist.map((h) => h.elo));
    const mn = Math.min(...pts) - 20, mx = Math.max(...pts) + 20, w = 460, h = 90;
    const d = pts.map((v, i) => `${(i / Math.max(1, pts.length - 1) * w).toFixed(1)},${(h - (v - mn) / (mx - mn) * h).toFixed(1)}`).join(' ');
    return `<svg viewBox="0 0 ${w} ${h}" width="100%" height="${h}" preserveAspectRatio="none"><polyline points="${d}" fill="none" stroke="${color || '#2f9e44'}" stroke-width="2.5"/></svg>`;
  }
  function renderProfile(tab) {
    const P = FC.Profile, p = P.cur();
    tab = tab || UI.lbTab || 'local';
    UI.lbTab = tab;
    const others = Object.values(P.data.profiles).filter((x) => x.id !== p.id);
    let h = `<div class="review-grid">
      <div>
        ${FC.Social.editorHtml(p)}
        <h3 style="margin:10px 0 4px">🏆 Рейтинг — один на все режимы</h3>
        <div class="stat-big"><div><b>${p.elo || 1200}</b><span>рейтинг</span></div><div><b>${p.games || 0}</b><span>матчей</span></div><div><b>${p.wins || 0}/${p.draws || 0}/${p.losses || 0}</b><span>В/Н/П</span></div><div><b>${p.bestAcc || 0}%</b><span>лучшая точность</span></div></div>
        ${sparkline(p.history || [])}
        <p class="note">Один игрок, тренер и матчи с друзьями меняют один и тот же рейтинг.</p>
        <div class="act-row"><button data-go="matches">🕘 Мои матчи</button><button data-go="friends">👥 Друзья</button></div>
        <h3 style="margin:10px 0 4px">🧩 Задачи</h3>
        <div class="stat-big"><div><b>${p.puzElo || 1200}</b><span>рейтинг задач</span></div><div><b>${p.puzSolved || 0}/${p.puzTried || 0}</b><span>решено</span></div><div><b>${p.puzBest || 0}</b><span>лучшая серия</span></div></div>
        <h3 style="margin:10px 0 4px">🎖 Достижения</h3>
        <div class="ach">${FC.Career.ACH.map((a) => `<div class="${p.ach && p.ach[a.id] ? 'got' : ''}"><b>${p.ach && p.ach[a.id] ? '✓ ' : ''}${esc(a.name)}</b>${esc(a.desc)}${FC.Career.unlockText(a) ? '<br><small>Карьера: ' + esc(FC.Career.unlockText(a)) + '</small>' : ''}</div>`).join('')}</div>
        <div class="form-row" style="margin-top:10px"><select id="selProfile" style="flex:1"><option value="">— сменить профиль —</option>${others.map((o) => `<option value="${o.id}">${esc(o.name)} (${o.elo} / ${o.eloT || 1200})</option>`).join('')}</select><button id="btnNewProfile">Новый профиль</button></div>
      </div>
      <div>
        <div id="lbBody"></div>
      </div></div>`;
    $('profileBody').innerHTML = h;
    FC.Social.bindEditor($('profileBody'), p);
    $('btnNewProfile').onclick = () => { const nm = prompt('Имя нового игрока:', 'Игрок ' + (Object.keys(P.data.profiles).length + 1)); if (nm) { P.create(nm.trim()); friendsSync(); renderProfile(); } };
    $('selProfile').onchange = (e) => { if (e.target.value) { P.data.current = e.target.value; P.save(); friendsSync(); renderProfile(); } };
    FC.Social.renderTop($('lbBody'));
  }

  // ============================================================ settings
  function renderSettings() {
    const s = FC.Profile.settings();
    const chk = (k, t) => `<div class="form-row"><label><input type="checkbox" data-s="${k}" ${s[k] ? 'checked' : ''}> ${t}</label></div>`;
    $('settingsBody').innerHTML = `
      <div class="form-row"><label for="selTheme">Тема</label><select id="selTheme"><option value="light">Светлая</option><option value="dark">Тёмная</option><option value="auto">Как в системе</option></select></div>
      ${chk('labels', 'Позиции игроков (GK, CB, ST…) над головой')}
      ${chk('cast', 'Друзья могут смотреть мои матчи (с задержкой 2 хода и без моих приказов)')}
      ${chk('brill', 'Показывать мои гениальные ходы на главной у всех (нужен вход в аккаунт)')}
      ${chk('games', 'Публиковать записи моих доигранных матчей: их можно посмотреть из топа игроков (нужен вход в аккаунт)')}
      ${chk('offside', 'Показывать линию офсайда (правила FIFA)')}
      ${chk('trails', 'Следы движения за прошлый ход')}
      ${chk('lanes', 'В обороне показывать опасные линии паса соперника')}
      ${chk('quiet', 'Тихий режим: после хода — только оценка и одна строка (подробности по клику)')}
      ${chk('quickKeys','Быстрое управление с клавиатуры и мышью')}
      <details id="quickConfig"></details>
      <div id="mlRewards"></div>
      ${chk('online', 'Друзья видят, что я в игре, и могут позвать в матч')}
      <div class="form-row"><label><input id="desktopAlerts" type="checkbox" aria-describedby="desktopHint"> Уведомления браузера</label></div>
      <p class="note" id="desktopHint"></p>
      ${chk('sound', 'Звук')}
      ${chk('crowd', 'Шум трибун во время матча')}
      <div class="form-row setting-range"><label>Громкость</label><input type="range" id="inVol" min="0" max="1" step="0.05" value="${s.volume != null ? s.volume : 0.7}"></div>
      <div class="form-row"><label>Скорость анимации хода</label><select id="selSpeed"><option value="slow">Медленно</option><option value="normal">Обычно</option><option value="fast">Быстро</option></select></div>
      <div class="form-row"><label>Адрес сервера онлайн-рейтинга <small class="note">(необязательно, когда выложите сайт)</small><br><input type="text" id="inServer" placeholder="https://ваш-сайт.ru" value="${esc(s.serverUrl || '')}" style="width:100%"></label></div>
${remoteSettings()}
      <div class="panel-foot"><button class="danger" id="btnResetProfiles">Сбросить все профили и рейтинг</button><button class="primary" data-go="back">Готово</button></div>`;
    bindDesktopAlerts();
    quick.configure();
    FC.Presentation.stylePicker();
    bindRemoteSettings();
    $('selSpeed').value = s.speed;
    $('selTheme').value = s.theme; $('selTheme').onchange = (e) => setTheme(e.target.value);
    $('settingsBody').querySelectorAll('[data-s]').forEach((c) => (c.onchange = () => { s[c.dataset.s] = c.checked; FC.Profile.save(); UI.dirty = true; if (c.dataset.s === 'online') friendsSync(); }));
    $('selSpeed').onchange = (e) => { s.speed = e.target.value; FC.Profile.save(); };
    $('inVol').oninput = (e) => { s.volume = +e.target.value; FC.Profile.save(); FC.Sound.click(); };
    $('settingsBody').querySelectorAll('[data-s="crowd"],[data-s="sound"]').forEach((c) => c.addEventListener('change', () => FC.Sound.crowd(!!(UI.match && !UI.match.over && s.sound && s.crowd))));
    $('inServer').onchange = (e) => { s.serverUrl = e.target.value.trim(); FC.Profile.save(); };
    $('btnResetProfiles').onclick = () => {
      if (confirm('Удалить все профили, рейтинг, друзей и историю матчей? Это необратимо.')) {
        try { localStorage.removeItem('matchlab.v2'); localStorage.removeItem('shahigol.v1'); } catch (e) { /* */ }
        FC.Archive.trim([]).catch(() => {});
        FC.Profile.load(); applyTheme(); friendsSync(); renderSettings();
      }
    };
  }

  // ============================================================ help
  function renderHelp() {
    const rows = FC.CLASS_ORDER.map((k) => {
      const c = FC.CLASSES[k];
      const ex = { brilliant: 'Движение, разрушающее структуру обороны соперника', great: 'Единственный сильный ход: открывание между линиями', best: 'Оптимальное решение в текущей ситуации', good: 'Сохранение правильной позиции', interesting: 'Нестандартное, но рискованное решение с большим потенциалом', inaccuracy: 'Упущенная возможность для продвижения', mistake: 'Перекрытие зоны своего партнёра, плохой выбор', blunder: 'Потеря позиции, приводящая к опасной атаке соперника' }[k];
      return `<tr><td><span class="cls-dot" style="background:${c.color}">${c.sym}</span></td><td><b>${c.name}</b></td><td>${ex}</td></tr>`;
    }).join('');
    $('helpBody').innerHTML = `
      <p>Вы управляете <b>одним</b> футболистом, остальными 21 (или 9, 7) играет ИИ. Игра пошаговая, как шахматы: пока вы не сделали ход, все стоят. Когда ход сделан — все игроки двигаются <b>одновременно</b>.</p>
      <p><b>Почти без случайности:</b> пасы, обводка и движение решаются по позиции: сначала сравниваются суммарные веса успеха атаки и её остановки, затем выбирается конкретный исход. Монетка бросается в ударах (гол, сейв или мимо — по показанным шансам: 30% — это примерно каждый третий удар) и в спорных единоборствах (подкат, второй соперник на пути, радуга) — одна и та же для обеих команд. Ход ИИ и оценка вашего хода считаются по матожиданию.</p><h3>Управление</h3>
      <ul>
        <li><b>Движение:</b> тяните стрелку от своего игрока (жёлтое кольцо) или кликните внутри пунктирного круга — это предел, куда можно добежать за ход. Стрелку (и стрелку дриблинга) можно изогнуть: потяните за белую точку на её середине — до двух изгибов, путь в обход соперника. Изгиб тратит часть дистанции. Двойной клик или ПКМ по точке изгиба убирает её.</li>
        <li><b>С мячом:</b> стрелка от игрока — дриблинг (круг меньше). Клик по партнёру — меню пасов: низом, разрез, короткий и длинный навес, пас + финт и др. Для пасов «в зону» выберите точку: в красном круге партнёр примет мяч сразу, а между красным кругом и белым пунктиром мяч ляжет в свободной зоне. Партнёр побежит к нему и сможет подобрать следующим ходом, но соперник тоже может успеть. Двойной клик по партнёру — быстрый пас низом. Выносливости нет: после длинного финта на один ход остаётся 90% движения, отбор недоступен.</li>
        <li><b>Удар:</b> кнопка «Удар» (<kbd>${quick.enabled()?quick.key('shoot'):'S'}</kbd>) → тип удара → тяните прицел к воротам. Оранжевый конус показывает точность модели. Исход удара разыгрывается по показанным шансам: гол, сейв или мимо. Вблизи ворот (меньше половины штрафной) мяч всегда летит в створ — решает только вратарь. Чем дальше, острее угол и сильнее давление защитника, тем шире конус. Тяните от игрока — сначала ведение, потом удар.</li>
        <li><b>Приём мяча:</b> если мяч у партнёра, в панели действий выберите, что сделать, когда пас придёт к вам: <b>приём на ход</b> (первым касанием уйти в выбранную точку), <b>в одно касание</b> (сразу отдать партнёру), <b>пропустить мяч</b> (к партнёру за спиной или в зону, куда вы убегаете — опекун «покупается»), <b>перебросить</b> (через плотного защитника), <b>удар с лёта / головой</b> (сразу пробить по воротам: кликните точку в створе; если пас верхом — головой). Фиолетовая стрелка показывает приём. Чем выше уровень, тем больше приёмов.</li>
        <li><b>Пас:</b> красное пятно у адресата — куда может прийти мяч, белый пунктир — где партнёр с ним справится. Если пятно больше круга, модель оценивает пас как менее точный: мяч пройдёт мимо игрока.</li>
        <li><b>После хода</b> справа сверху на поле появляется панель «Как можно было лучше»: ваш ход, лучший вариант, цена ошибки и главная причина оценки. Её можно свернуть.</li>
        <li><b>Оборона:</b> кликните по сопернику — меню: <b>прессинг</b> (вплотную к владельцу мяча), <b>сдерживать</b> (между ним и воротами на дистанции), <b>подкат</b>, <b>опека</b> (рядом с соперником со стороны своих ворот), <b>перекрыть пас</b> (встать на линию от владельца мяча к нему). Красный пунктир показывает самые опасные варианты паса соперника.</li>
        <li>После паса или удара можно задать свой забег — клик по своему игроку и стрелка (пунктир).</li>
        <li><kbd>Enter</kbd>/<kbd>Пробел</kbd> — сделать ход, <kbd>Esc</kbd>/ПКМ — отменить, <kbd>H</kbd> — показать позицию до хода и лучший ход.</li>
      </ul>
      <h3>Режим «Тренер»</h3>
      <p>Вы командуете <b>всеми</b> своими игроками, ИИ играет только за соперника. Тяните стрелку от любого своего игрока — это приказ ему. Клик по игроку — выбрать его (<kbd>Tab</kbd> — следующий), выбранный обведён жёлтым. Когда выбран владелец мяча, клик по партнёру открывает меню пасов (там же кнопка «Выбрать», чтобы дать партнёру забег). Пас «в ноги» идёт туда, куда бежит партнёр по вашему приказу, — так строятся комбинации. <kbd>Shift</kbd>+стрелка двигает всю линию игрока (защиту, полузащиту, атаку), <kbd>Ctrl</kbd>+стрелка — всех полевых.</p>
      <p>Перед матчем выберите, что делают игроки без приказа: <b>стоят на месте</b> (полный контроль, оценивается каждый) или <b>держат позицию сами</b> (играют как ИИ и не оцениваются). Каждый приказ оценивается так же, как в обычном режиме, — относительно лучшего хода этого игрока при ваших приказах остальным. Ход команды — средняя точность (владелец мяча считается дважды). Все рейтинговые режимы используют единый рейтинг.</p>
<h3>Новая тактика и защита</h3><p>Панель «Тактика» задаёт общую оборону. Выносливости и темпа в игре нет — это шахматы в стиле футбола. «Сдерживать и страховать» распределяет опеку, «Прессинг и опека» посылает ближних к мячу. Любую стрелку можно поправить. Переключатель групп заменяет Shift/Ctrl на телефоне.</p><h3>Комбинации тренера</h3><p>Кнопка «Спланировать комбинацию» позволяет задать до четырёх фаз на поле. В каждой фазе задайте пас, приём и забеги игроков, затем нажмите «Следующая фаза». Это схема успешного исполнения, а не прогноз действий соперника. Сохраните комбинацию и выполняйте фазы клавишей Enter. Между ходами приказы можно менять; при потере мяча, другом получателе или стандарте цепочка прекращается. «Назад» возвращает к предыдущей фазе для исправлений.</p>
      <h3>Задачи, карьера, разбор</h3>
      <ul>
        <li><b>🧩 Задачи</b> — позиции из матчей, где есть один явно сильный ход. Один ход — решено, если он оценён как «Лучший» или выше. У задач свой рейтинг и серии; подбираются под ваш уровень.</li>
        <li><b>🏆 Карьера</b> — четыре лиги от «Дворовой» до «Лиги Оракула», сезоны по 5 туров. Двое лучших повышаются, последний вылетает. Приёмы в карьере открываются за достижения (список — в профиле).</li>
<li><b>Разбор после матча</b> — точность, голы и что к ним привело, переломные моменты, самые дорогие ошибки, игроки и ситуации. Клик по моменту открывает этот ход на поле.</li>
        <li><b>Повтор партии</b> — смотрите матч целиком или по ходам: <kbd>Пробел</kbd> — пуск и пауза, <kbd>←</kbd>/<kbd>→</kbd> — ходы. После матча с другом видны и его приказы. Старые партии лежат в «Мои матчи».</li>
        <li><b>🙋 Дай пас!</b> (один игрок) — партнёр отдаст мяч вам, если такой пас почти не хуже его лучшего варианта. <b>⏩ Промотать</b> — ваш игрок ходит сам, без оценки, пока мяч далеко.</li>
        <li><b>Тихий режим</b> (по умолчанию) — после хода только оценка и одна строка, подробности по клику. Звук, шум трибун и эффекты настраиваются в настройках.</li>
      </ul>
      <h3>✏️ Рисунки на поле</h3>
      <p>Кнопка «✏️» в углу поля (<kbd>D</kbd>) включает рисование: стрелки, карандаш, круги, ластик и четыре цвета. Так удобно прикидывать ходы наперёд. Стрелку можно нарисовать и без кнопки: тяните правой кнопкой мыши. Рисунки видны только вам, на ход не влияют и остаются, пока вы их не сотрёте или матч не закончится.</p>
      <h3>🤝 Матч с другом</h3>
      <p>В меню нажмите «Играть с другом по ссылке», создайте матч и отправьте ссылку. Друг открывает её в браузере и играет за чёрных. Оба расставляют приказы одновременно и не видят чужих; ход разыгрывается, когда готовы оба. Пока соперник не походил, приказы можно изменить. Если связь прервётся, она восстановится сама. Комната существует, пока игра открыта у того, кто её создал.</p>
      <p><b>Часы</b> выбирает создатель матча. Часы каждого идут, только пока он думает: во время показа хода и после отправки приказов они стоят. За разыгранный ход время добавляется обоим. У кого оно вышло, тот проиграл при любом счёте. Если связь прервалась, часы ждут.</p>
      <p><b>Рейтинг</b> — тот же, что и в матчах с ИИ: в матче с другом он меняется только по результату и одинаково у обоих. Выход посреди матча и просроченное время — поражение; если связь пропала, матч не засчитывается. Можно создать и товарищеский матч, без рейтинга.</p>
      <p><b>Друзья:</b> добавьте соперника после матча или отправьте ему свою ссылку с экрана «Друзья». Когда игра открыта у обоих, друг виден «в игре», и его можно позвать без ссылки. Друзья и рейтинг хранятся в этом браузере.</p>
      <h3>Откат хода</h3>
      <p>Кнопка «↶ Отменить прошлый ход» (<kbd>Ctrl</kbd>+<kbd>Z</kbd>) или «↶ Переходить» в панели «Как можно было лучше» возвращает позицию до последнего хода вместе с вашими стрелками — можно сыграть иначе. Откатить можно только один, последний ход. При повторении того же хода результат будет тем же, а матч с откатами не меняет рейтинг Эло.</p>
      <h3>Как оценивается ход</h3>
      <p>ИИ-движок перебирает все доступные вам варианты (десятки точек на поле, все пасы, удары и финты) и считает для каждого результат — с учётом позиции, перехвата, отбора и сейва; там, где в матче бросается монетка (удар, спорное единоборство), — по матожиданию. Ваш ход сравнивается с лучшим. Правильный ответ показывается только после хода.</p>
      <table>${rows}</table>
      <p>С мячом не обязательно пасовать: обыгрыш оценивается высоко, если он уместен. Но если партнёр был в лучшей позиции — его нужно было «реализовать». Партнёры-ИИ всегда отдают мяч тому, кто в лучшей позиции прямо сейчас, и не помнят ваших прошлых решений.</p>
      <p>Оценка учитывает вашу <b>роль</b>: вратарь, убежавший в атаку, или защитник, бросивший зону, получат низкие оценки.</p>
      <h3>Полоса слева</h3>
      <p>Как в шахматах: белая часть — преимущество вашей команды. Учитывает счёт и позицию (кто владеет мячом, насколько опасна атака, структура команд).</p>
      <h3>Режимы и правила</h3>
      <ul>
        <li><b>11×11</b> — большое поле, <b>5×5</b> — мини-футбол с вратарями, <b>4×4</b> — без вратарей с мини-воротами.</li>
        <li><b>FIFA</b> — офсайд (пунктирная линия на поле), ауты, угловые, удары от ворот, фолы и пенальти. <b>Дворовый</b> — без офсайдов и аутов: мяч отскакивает от бортов. <b>Турнирный</b> (5×5) — поле с бортами и турнирный регламент: 10 минут, пощада при разнице 6 голов, один пас на вратаря за атаку, не больше 3 полевых у своей штрафной, без затягивания.</li>
        <li>Сложность: ${Object.values(FC.LEVELS).map((l) => `${l.icon} <b>${l.name}</b> (${l.tag})`).join(', ')}. Чем выше уровень — тем сильнее соперник и тем больше приёмов в вашем арсенале.</li>
      </ul>
      <h3>Рейтинг</h3>
      <p>Рейтинг один на все режимы. С ИИ он меняется по результату и точности решений с учётом силы соперника (один игрок — 35% на 65%, тренер — 50% на 50%), с другом — только по результату. Профили и таблица лидеров — в разделе «Профиль и рейтинг».</p>`;
  }
  // Multi-phase coach planning. Each phase is confirmed separately against the real defence.
  function comboInput(){
    const input={};
    for(const k of Object.keys(UI.orders)){const ua=planToUa(+k,UI.orders[k]);if(ua)input[k]=ua;}
    return input;
  }
  function comboPanel(){
    if(!team())return '';
    const d=UI.comboDraft,q=UI.comboQueue;
    if(d?.edit){
      const i=d.phases.length,n=d.saved.length;
      return '<div class="combo-panel debut-editor"><b>Изменить дебют · фаза '+(i+1)+' из '+n+'</b>'+
        '<label>Название<input id="debutName" maxlength="32" value="'+esc(d.name)+'"></label>'+
        '<p class="note">Поправьте приказы на поле. Сохранение обновит этот дебют и вернёт вас к матчу без выполнения хода.</p>'+
        (n>1?'<div class="act-row"><button id="comboBack" '+(i?'':'disabled')+'>← Назад</button><button id="comboNext" '+(i+1<n?'':'disabled')+'>Дальше →</button></div>':'')+
        '<div class="act-row"><button id="comboSave" class="primary">Сохранить</button><button id="comboCancel">Отмена</button></div></div>';
    }
    if(d)return `<div class="combo-panel"><b>Комбинация · фаза ${d.phases.length+1}/${FC.Combos.maxPhases}</b><p class="note">Задайте пас, приём и забеги на поле. Здесь показано ожидаемое продолжение при успешных передачах; соперник ещё не ответил.</p><div class="act-row"><button id="comboNext" ${d.phases.length>=FC.Combos.maxPhases-1?'disabled':''}>Следующая фаза →</button><button id="comboBack" ${!d.phases.length?'disabled':''}>← Назад</button></div><div class="act-row"><button id="comboSave">Сохранить комбинацию</button>${FC.Debuts.atKickoff(d.base)?'<button id="debutSave">⭐ Запомнить как дебют</button>':''}<button id="comboCancel">Отменить планирование</button></div></div>`;
    if(q)return `<div class="combo-panel"><b>Комбинация · фаза ${q.index+1}/${q.phases.length}</b><p class="note">Приказы загружены. Можно изменить стрелки перед ходом. При срыве передачи цепочка остановится.</p>${q.index===0&&FC.Debuts.atKickoff(UI.match)?'<div class="act-row"><button id="debutSave" class="primary">⭐ Запомнить как дебют</button></div>':''}<button id="comboStop">Отменить оставшиеся фазы</button></div>`;
    return debutPanel()+'<div class="combo-panel"><button id="comboStart">📋 Спланировать комбинацию</button><p class="note">До 4 фаз: третий игрок, забегания, пас под удар.'+(FC.Debuts&&FC.Debuts.atKickoff(UI.match)?' Спланированную с центра комбинацию можно запомнить как дебют.':'')+'</p></div>';
  }
  // ---- дебюты: заготовленное начало с центра поля в один клик
  function debutRoute(m,d){
    const {owner,orders}=d.phases[0];
    if(owner<0)return 'без мяча';
    const route=['№'+m.players[owner].num];
    let pass=orders[owner].ball;
    while(pass && route.length<=m.players.length){
      route.push((pass.type==='onetouchHigh'?' ↗ ':' → ')+m.players[pass.to].num);
      pass=orders[pass.to]?.recv;
    }
    return route.join('');
  }
  function debutPanel(){
    const m=UI.match;if(!FC.Debuts||!FC.Debuts.atKickoff(m)||UI.comboDraft)return '';
    const list=FC.Debuts.list(m).concat(FC.Debuts.basic(m)),own=FC.Debuts.ownKick(m);
    let h='<div class="combo-panel debuts"><b>Дебют — '+(own?'начало с мячом':'начало без мяча')+'</b>';
    if(list.length) h+='<ul class="debut-list">'+list.map(d=>
      '<li><button data-debut="'+esc(d.id)+'" class="primary" title="'+esc(d.base?'Базовый дебют. '+d.desc:'Сыграть это начало: '+d.phases.length+' фаз(ы), дальше — сами')+'"><span aria-hidden="true">▶</span><span>'+esc(d.name)+(d.base?'<small class="opening-route">'+esc(debutRoute(m,d))+'</small>':'')+'</span></button>'+
      (d.base?'<button data-preview="'+esc(d.id)+'" title="Показать стрелки без отправки хода">На поле</button>':'<button data-debut-edit="'+esc(d.id)+'" aria-label="Изменить дебют '+esc(d.name)+'">Изменить</button>'+
      '<button data-debut-del="'+esc(d.id)+'" title="Удалить дебют" aria-label="Удалить дебют '+esc(d.name)+'">✕</button>')+'</li>'
    ).join('')+'</ul>';
    else h+='<p class="note">Задайте приказы на первый ход (или спланируйте комбинацию) и запомните их — в следующий раз это начало запустится одним кликом.</p>';
    h+='<div class="act-row"><button id="debutSave" title="Запомнить текущие приказы'+(UI.comboQueue&&UI.comboQueue.index===0?' и всю комбинацию':'')+' как дебют для этого формата и расстановки">⭐ Запомнить как дебют</button></div></div>';
    return h;
  }
  function debutSave(){
    const d=UI.comboDraft,m=d?.base||UI.match;
    if(!FC.Debuts.atKickoff(m)||d?.edit||UI.state!=='play')return;
    const q=UI.comboQueue;
    const phases=d?d.phases.concat([comboPhase()]):q&&q.index===0?FC.Combos.copy(q.phases):[comboPhase()];
    if(!d)phases[0]=comboPhase();
    if(!Object.values(phases[0].orders).some(o=>o.ball||o.move||o.touched)){toast('Сначала задайте приказы на первый ход');return;}
    const name=prompt('Название дебюта',(FC.Debuts.ownKick(m)?'Начало с мячом ':'Начало без мяча ')+(FC.Debuts.list(m).length+1));
    if(name==null)return;
    const saved=FC.Debuts.save(m,name.trim()||'Дебют',phases);
    if(saved){toast('Дебют «'+saved.name+'» сохранён: фаз '+saved.phases.length);renderActions();}
  }
  function debutEdit(id){
    const base=UI.match;
    if(UI.state!=='play'||UI.viewPrev||UI.anim||UI.comboDraft||UI.comboQueue)return;
    const entry=FC.Debuts.list(base).find(d=>d.id===id);
    const saved=entry&&FC.Debuts.phases(base,id);
    if(!saved?.length){toast('Этот дебют не подходит к текущей позиции');return;}
    UI.comboDraft={edit:id,name:entry.name,base,original:FC.Combos.copy(UI.orders),selected:UI.sel,
      phases:[],saved,states:[base]};
    loadDebutPhase(saved[0]);
  }
  function loadDebutPhase(phase){
    UI.orders=FC.Combos.copy(phase.orders);
    UI.sel=phase.owner>=0&&mine(phase.owner)?phase.owner:defaultSel();
    UI.plan=ensureOrder(UI.sel);comboRender();
  }
  function debutUpdate(d){
    if(!d.name.trim()){toast('Введите название дебюта');$('debutName')?.focus();return;}
    const i=d.phases.length;
    const phases=d.phases.concat([comboPhase()],d.saved.slice(i+1));
    if(!Object.values(phases[0].orders).some(o=>o.ball||o.move||o.touched)){
      toast('Задайте хотя бы один приказ в первой фазе');return;
    }
    if(i+1<phases.length&&!checkNext(d))return;
    if(!FC.Debuts.update(d.base,d.edit,d.name.trim(),phases)){toast('Не удалось обновить дебют');return;}
    comboCancel();toast('Дебют «'+d.name.trim()+'» обновлён');
  }
  function checkNext(d){
    try{
      const next=FC.Combos.preview(UI.match,comboInput());
      if(next.ball.owner===d.saved[d.phases.length+1].owner)return next;
      toast('Следующая фаза начинается у другого игрока. Сохраните прежнего получателя паса.');
    }catch(err){toast(err.message);}
    return null;
  }
  function debutPlay(id,preview=false){
    const m=UI.match,phases=FC.Debuts.phases(m,id);
    if(!phases){toast('Этот дебют не подходит к текущей позиции');return;}
    UI.comboDraft=null;UI.comboQueue={phases,index:0,auto:!preview};
    UI.orders=FC.Combos.copy(phases[0].orders);UI.sel=phases[0].owner>=0?phases[0].owner:defaultSel();UI.plan=ensureOrder(UI.sel);
    comboRender();
    if(preview) closeMobileWindow(); else confirmTurn();
  }
  function comboRender(){UI._W=null;UI.dirty=true;closePassMenu();refreshAll();}
  function comboStart(){
    if(UI.anim||UI.state!=='play'||UI.viewPrev)return;
    const c=UI.match.ball.owner;
    if(c<0||!UI.match.ctrl[c]){toast('Планировать комбинацию можно, когда мяч у вашей команды');return;}
    UI.comboQueue=null;
    UI.comboDraft={base:UI.match,original:FC.Combos.copy(UI.orders),phases:[],states:[UI.match]};
    UI.viewPrev=false;$('viewbanner').classList.add('hidden');$('coachbox').classList.add('hidden');
    comboRender();
  }
  function comboPhase(){return {owner:UI.match.ball.owner,orders:FC.Combos.copy(UI.orders)};}
  function comboNext(){
    const d=UI.comboDraft;if(!d||d.phases.length>=FC.Combos.maxPhases-1)return;
    if(d.edit){
      const i=d.phases.length;
      if(i+1>=d.saved.length)return;
      const next=checkNext(d);if(!next)return;
      d.saved[i]=comboPhase();d.phases.push(d.saved[i]);d.states.push(next);
      UI.match=next;loadDebutPhase(d.saved[i+1]);return;
    }
    const input=comboInput(),c=UI.match.ball.owner;
    if(PASS_ONLY[restartType()]&&!(input[c]&&input[c].ball&&input[c].ball.kind==='pass')){toast('Для продолжения задайте пас со стандарта');return;}
    try{
      const next=FC.Combos.preview(UI.match,input);
      if(next.ball.owner<0){toast('Завершите эту комбинацию или выберите адресата передачи');return;}
      d.phases.push(comboPhase());d.states.push(next);UI.match=next;
      resetPlan();comboRender();
    }catch(err){toast(err.message);}
  }
  function comboBack(){
    const d=UI.comboDraft;if(!d||!d.phases.length)return;
    if(d.edit)d.saved[d.phases.length]=comboPhase();
    const phase=d.phases.pop();d.states.pop();UI.match=d.states[d.states.length-1];
    UI.orders=FC.Combos.copy(phase.orders);UI.sel=phase.owner;UI.plan=ensureOrder(UI.sel);comboRender();
  }
  function comboSave(){
    const d=UI.comboDraft;if(!d)return;
    if(d.edit){debutUpdate(d);return;}
    const phases=d.phases.concat([comboPhase()]);UI.match=d.base;UI.comboDraft=null;
    UI.comboQueue={phases,index:0};UI.orders=FC.Combos.copy(phases[0].orders);UI.sel=phases[0].owner;UI.plan=ensureOrder(UI.sel);
    comboRender();toast('Комбинация сохранена: фаз '+phases.length+'. Enter — выполнить текущую фазу');
  }
  function comboCancel(){
    const d=UI.comboDraft;if(!d)return;UI.match=d.base;UI.orders=d.original;UI.comboDraft=null;
    UI.sel=d.selected??defaultSel();UI.plan=ensureOrder(UI.sel);comboRender();
  }
  function comboAdvance(){
    const q=UI.comboQueue;if(!q)return;
    q.index++;
    if(q.index>=q.phases.length){UI.comboQueue=null;toast('Комбинация завершена');return;}
    const phase=q.phases[q.index];
    if(!FC.Combos.canContinue(UI.match,phase)){UI.comboQueue=null;toast('Комбинация прервана: мяч или стандарт изменили план');return;}
    UI.orders=FC.Combos.copy(phase.orders);UI.sel=phase.owner;UI.plan=ensureOrder(UI.sel);
    if(q.auto){const m=UI.match;setTimeout(()=>{if(UI.match===m&&UI.comboQueue===q&&UI.state==='play'&&!UI.anim&&!UI.viewPrev)confirmTurn();},450);}
  }
  function bindCombo(){
    if($('debutName'))$('debutName').oninput=e=>{UI.comboDraft.name=e.target.value;};
    document.querySelectorAll('[data-debut-edit]').forEach(b=>b.onclick=()=>debutEdit(b.dataset.debutEdit));
    const handlers={comboStart,comboNext,comboBack,comboSave,comboCancel,debutSave,comboStop:()=>{UI.comboQueue=null;renderActions();}};
    for(const [id,fn]of Object.entries(handlers)){const b=$(id);if(b)b.onclick=fn;}
    document.querySelectorAll('.debut-list [data-preview]').forEach(b=>b.onclick=()=>debutPlay(b.dataset.preview,true));
    document.querySelectorAll('[data-debut]').forEach(b=>b.onclick=()=>debutPlay(b.dataset.debut));
    document.querySelectorAll('[data-debut-del]').forEach(b=>b.onclick=()=>{if(confirm('Удалить этот дебют?')){FC.Debuts.remove(b.dataset.debutDel);renderActions();}});
  }

  // Touch navigation uses separate windows, leaving the full landscape pitch visible.
  function mobileLayout(){return window.matchMedia('(max-width:1000px), (pointer:coarse) and (max-width:1400px)').matches;}
  function closeMobileWindow(){
    UI.mobileWindow=null;
    $('side').removeAttribute('data-mobile-window');$('side').removeAttribute('role');$('side').removeAttribute('aria-modal');
    $('mobileBackdrop').classList.add('hidden');
  }
  function openMobileWindow(name){
    if(!mobileLayout())return;
    closePassMenu();UI.mobileWindow=name;
    $('side').dataset.mobileWindow=name;$('side').setAttribute('role','dialog');$('side').setAttribute('aria-modal','true');$('side').setAttribute('aria-labelledby','mobileWindowTitle');
    $('mobileBackdrop').classList.remove('hidden');
    if(name==='tactics'){UI.tacticsOpen=true;const d=$('actions').querySelector('.tactics-panel');if(d)d.open=true;}
    syncMobile();$('side').scrollTop=0;$('mobileWindowClose').focus();
  }
  function renderMobileRoster(){
    const m=UI.match,name=UI.mobileWindow;
    if(!m||!['roster','pass','defend'].includes(name))return;
    const list=m.players.map((p,i)=>({p,i})).filter(({p,i})=>name==='defend'?p.team!==m.userTeam:p.team===m.userTeam&&(name!=='pass'||i!==cu()));
    $('mobileRoster').innerHTML='<p class="note">'+(name==='pass'?'Выберите получателя, затем тип передачи.':name==='defend'?'Выберите соперника. Приказ получит выбранный вами игрок.':'Выберите игрока крупной кнопкой, затем задайте движение на поле или откройте «Действия».')+'</p><div class="mobile-roster-grid">'+list.map(({p,i})=>`<button data-mobile-player="${i}" class="${i===cu()?'on':''}"><b>№${p.num}${m.ball.owner===i?' ⚽':''}</b><span>${esc(FC.ROLES[p.role].name)}</span><small>${hasOrder(i)?'Приказ задан':'Без приказа'}</small></button>`).join('')+'</div>';
  }
  // «Дальше» после решённой задачи или урока обучения
  function afterDoneNext(){
    const m=UI.match;
    if(m&&m.lesson&&FC.Tutorial){ if(FC.Tutorial.enter)FC.Tutorial.enter(); else { const b=$('tutPlay'); if(b)b.click(); } }
    else { UI.daily=null; nextPuzzle(); }
  }
  UI.syncMobile=()=>syncMobile();
  function syncMobile(){
    const active=!UI.screen&&!!(UI.match||UI.state==='pick');
    document.body.classList.toggle('match-visible',active);
    renderDrawBar();
    if(!mobileLayout()){closeMobileWindow();return;}
    const m=UI.match,busy=UI.state!=='play';
    $('mobileControls').querySelectorAll('button').forEach(b=>b.disabled=(busy&&b.dataset.mobileWindow!=='review'&&UI.state!=='pick'&&!(UI.state==='puzzleDone'&&b.dataset.mobileWindow==='actions'))||(!team()&&['roster','tactics','combos'].includes(b.dataset.mobileWindow)));
    $('mobileGo').disabled=!['play','pick','waiting'].includes(UI.state);
    // после задачи или урока большая кнопка ведёт дальше — на телефоне это единственный путь к следующей позиции
    if(UI.state==='puzzleDone'){$('mobileGo').disabled=false;$('mobileGo').textContent=m&&m.lesson?(FC.Tutorial&&FC.Tutorial.enter?'Следующий урок →':'Матч с «Пешкой» →'):'Следующая задача →';}
    else $('mobileGo').textContent=UI.state==='waiting'?'Изменить':UI.state==='thinking'?(m&&m.duel?'Розыгрыш…':'ИИ думает…'):UI.state==='anim'||UI.state==='goal'?'Розыгрыш…':UI.state==='pick'?'Начать матч':UI.comboDraft?.edit?'Сохранить дебют':UI.comboDraft?'Сохранить план':'Сделать ход';
    $('mobileCombo').textContent=UI.comboDraft?'Фаза '+(UI.comboDraft.phases.length+1)+'/4':UI.comboQueue?'Фаза '+(UI.comboQueue.index+1)+'/'+UI.comboQueue.phases.length:'Комбинация';
    const titles={roster:'Выбор игрока',pass:'Кому передать мяч?',defend:'Против кого защищаться?',actions:'Действия',tactics:'Тактика команды',combos:'Комбинация',review:'Обзор матча'};
    const p=m&&m.players[cu()];
    $('mobileWindowTitle').textContent=(titles[UI.mobileWindow]||'Действия')+(UI.mobileWindow==='actions'&&p?' · №'+p.num+' '+posOf(p):'');
    if(m){
      const actions=$('actions');
      if(!actions.querySelector('.mobile-action-shortcuts')){
        const shortcuts=document.createElement('div');shortcuts.className='mobile-action-shortcuts act-row';
        const ours=m.ball.owner>=0&&m.players[m.ball.owner].team===m.userTeam;
        shortcuts.innerHTML=ours?'<button data-mobile-pass>Передать мяч →</button>':'<button data-mobile-defend>Выбрать соперника →</button>';
        actions.prepend(shortcuts);
        shortcuts.querySelector('button').disabled=busy||(ours&&((!team()&&!hasBall())));
      }
      renderMobileRoster();
    }
  }
  function bindMobile(){
    $('mobileWindowClose').onclick=closeMobileWindow;$('mobileBackdrop').onclick=closeMobileWindow;$('mobilePopupBackdrop').onclick=closePassMenu;
    $('mobileGo').onclick=()=>UI.state==='pick'?startMatch():UI.state==='puzzleDone'?afterDoneNext():confirmTurn();
    document.body.addEventListener('click',e=>{
      if(!mobileLayout())return;
      const b=e.target.closest('button');if(!b||b.disabled)return;
      if(b.dataset.mobileWindow){openMobileWindow(b.dataset.mobileWindow);return;}
      if(b.hasAttribute('data-mobile-pass')){const c=UI.match.ball.owner;if(team())select(c);openMobileWindow('pass');return;}
      if(b.hasAttribute('data-mobile-defend')){openMobileWindow('defend');return;}
      if(b.hasAttribute('data-mobile-player')){
        const i=+b.dataset.mobilePlayer,name=UI.mobileWindow;closeMobileWindow();
        if(name==='pass')openPassMenu(i);else if(name==='defend')openOppMenu(i);else select(i);return;
      }
      if(b.matches('[data-st],[data-dt],[data-rv],[data-rvj],#comboStart,#comboNext,#comboBack,#comboSave,#comboCancel,#comboStop,#btnZoomPitch,[data-pan]'))closeMobileWindow();
      if(b.hasAttribute('data-defend')&&UI.match.ball.owner>=0&&UI.match.players[UI.match.ball.owner].team!==UI.match.userTeam)closeMobileWindow();
    });
    document.body.addEventListener('change',e=>{if(mobileLayout()&&['moveGroup','zoneMove'].includes(e.target.id))closeMobileWindow();});
    document.addEventListener('keydown',e=>{
      if(!mobileLayout())return;
      const popup=!$('passmenu').classList.contains('hidden'),panel=UI.mobileWindow;
      if(e.key==='Escape'&&(popup||panel)){e.preventDefault();e.stopImmediatePropagation();closePassMenu();closeMobileWindow();}
      if(e.key==='Tab'&&(popup||panel)){
        const host=popup?$('passmenu'):$('side'),items=[...host.querySelectorAll('button:not(:disabled),select:not(:disabled),input:not(:disabled)')].filter(el=>el.getClientRects().length);
        const first=items[0],last=items[items.length-1];
        if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}
      }
    },true);
  }

  // ============================================================ рисование на поле (видно только вам)
  // UI.drawOn — поле занято рисованием; правой кнопкой стрелку можно тянуть и без этого режима.
  const canDraw = () => !!UI.match && !UI.screen;
  const drawReach = () => Math.max(0.5, 16 / UI.R.s);
  function drawReset() { FC.Marks.reset(); UI.mark = null; UI.drawOn = false; UI.drewRight = false; UI.dirty = true; }
  function drawToggle(on) {
    quick.clear();
    UI.drawOn = canDraw() && (on == null ? !UI.drawOn : on);
    FC.Marks.cur = null; UI.mark = null; UI.drag = null; UI.pending = null;
    closePassMenu(); closeMobileWindow(); renderDrawBar(); UI.dirty = true;
  }
  function drawDown(e) {
    const right = e.button === 2;
    if (UI.mark) return true; // второй палец не мешает начатому рисунку
    if (!canDraw() || !(UI.drawOn || right) || UI.drag || UI.pending) return false;
    const x = UI.R.wx(e.offsetX), y = UI.R.wy(e.offsetY), s = FC.Profile.settings();
    $('pitch').setPointerCapture(e.pointerId);
    UI.mark = { id: e.pointerId, right }; UI.drewRight = false;
    const tool = right ? 'arrow' : FC.Marks.tools[s.drawTool] ? s.drawTool : 'arrow';
    let cx = x, cy = y;
    if (tool === 'ring') { const h = hitPlayer(e.offsetX, e.offsetY); if (h >= 0 && !UI.anim && !UI.viewPrev) { cx = UI.match.players[h].x; cy = UI.match.players[h].y; } }
    FC.Marks.begin(tool, s.drawColor, cx, cy, tool === 'erase' ? drawReach() : UI.R.pr * 1.5 / UI.R.s);
    UI.dirty = true;
    return true;
  }
  function drawMove(e) {
    if (UI.mark) {
      if (e.pointerId !== UI.mark.id) return true;
      const x = UI.R.wx(e.offsetX), y = UI.R.wy(e.offsetY), c = FC.Marks.cur;
      // дрожание руки при клике не превращает круг вокруг игрока в точку
      if (c && c.tool === 'ring' && !c.moved && Math.hypot(x - c.pts[0][0], y - c.pts[0][1]) < c.r) return true;
      FC.Marks.move(x, y, drawReach()); UI.dirty = true;
      return true;
    }
    if (UI.drawOn && canDraw()) { $('pitch').style.cursor = 'crosshair'; if (UI.hover !== -1) { UI.hover = -1; UI.dirty = true; } return true; }
    return false;
  }
  function drawUp(e) {
    if (!UI.mark) return false;
    if (e.pointerId !== UI.mark.id) return true;
    const right = UI.mark.right; UI.mark = null;
    if (e.type === 'pointercancel') FC.Marks.cur = null;
    else if (FC.Marks.end(10 / UI.R.s) && right) UI.drewRight = true;
    renderDrawBar(); UI.dirty = true;
    return true;
  }
  function drawKey(e) {
    if (!canDraw()) return false;
    const mod = e.ctrlKey || e.metaKey;
    if (e.code === 'KeyD' && !mod && !e.altKey) { e.preventDefault(); drawToggle(); return true; }
    if (!UI.drawOn) return false;
    if (e.key === 'Escape') drawToggle(false);
    else if (mod && e.code === 'KeyZ') FC.Marks.undo();
    else if (e.key === 'Delete' || e.key === 'Backspace') FC.Marks.clear();
    else return false;
    e.preventDefault(); renderDrawBar(); UI.dirty = true;
    return true;
  }
  function renderDrawBar() {
    const el = $('drawbar'), show = canDraw(), K = FC.Marks, s = FC.Profile.settings();
    el.classList.toggle('hidden', !show); el.classList.toggle('open', !!UI.drawOn); if (!show) return;
    const tool = K.tools[s.drawTool] ? s.drawTool : 'arrow', color = K.colors[s.drawColor] ? s.drawColor : 'yellow';
    const btn = (attr, cls, title, inner, off) => `<button ${attr} class="${cls}" title="${title}" aria-label="${title}"${off ? ' disabled' : ''}>${inner}</button>`;
    let h = btn('data-draw="toggle" aria-pressed="' + !!UI.drawOn + '"', UI.drawOn ? 'on' : '', UI.drawOn ? 'Закончить рисование (D)' : 'Рисовать на поле — видно только вам (D)', UI.drawOn ? '✕' : '✏️');
    if (UI.drawOn) {
      h += Object.entries(K.tools).map(([k, [icon, name]]) => btn(`data-tool="${k}" aria-pressed="${k === tool}"`, k === tool ? 'on' : '', name, icon)).join('') + '<i></i>' +
        Object.entries(K.colors).map(([k, [hex, name]]) => btn(`data-color="${k}" aria-pressed="${k === color}"`, 'dot' + (k === color ? ' on' : ''), name, `<span style="background:${hex}"></span>`)).join('') + '<i></i>';
    }
    if (UI.drawOn) h += btn('data-draw="undo"', '', 'Отменить (Ctrl+Z)', '↶', !K.canUndo());
    if (UI.drawOn || K.list.length) h += btn('data-draw="clear"', '', 'Стереть все рисунки', '🗑', !K.list.length);
    if (el.innerHTML !== h && UI.drawHtml !== h) { UI.drawHtml = h; el.innerHTML = h; }
  }
  function bindDraw() {
    $('drawbar').addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      const s = FC.Profile.settings(), k = b.dataset;
      if (k.draw === 'toggle') { drawToggle(); return; }
      if (k.tool) s.drawTool = k.tool; else if (k.color) { s.drawColor = k.color; if (s.drawTool === 'erase') s.drawTool = 'arrow'; }
      if (k.tool || k.color) FC.Profile.save();
      if (k.draw === 'undo') FC.Marks.undo();
      if (k.draw === 'clear') FC.Marks.clear();
      renderDrawBar(); UI.dirty = true;
    });
  }

  function tacticsPanel(){
    if(!team()||!FC.Tactics)return '';
    const m=UI.match,t=m.tactics||{defense:'balanced'};
    const dn={compact:'сдерживать',press:'прессинг'}[t.defense];
    return `<details class="tactics-panel" ${UI.tacticsOpen?'open':''}><summary>Тактика${dn?' · '+dn:''} · зоны и группы</summary>
      <div class="act-row"><span class="lbl">Командная защита</span><button data-defend="compact">Сдерживать и страховать</button><button data-defend="press">Прессинг и опека</button></div>
      <div class="act-row"><label class="lbl" for="moveGroup">Передвигать пальцем</label><select id="moveGroup"><option value="one">Одного игрока</option><option value="line">Всю линию</option><option value="all">Всех полевых</option></select></div>
      <div class="act-row"><label class="lbl" for="zoneMove">Открыться в зону у чужих ворот</label><select id="zoneMove"><option value="">Выберите зону</option>${(FC.Tactics.namedZones||FC.Tactics.zones).map((z,i)=>`<option value="${i}">${esc(z.n!=null?z.n:z[0])}</option>`).join('')}</select></div>
      <div class="act-row"><button id="btnZoomPitch">${UI.pitchZoom?'Всё поле':'Поле крупнее'}</button></div>${UI.pitchZoom?'<div class="act-row"><button data-pan="0">Свои ворота</button><button data-pan="0.5">Центр</button><button data-pan="1">Чужие ворота</button></div>':''}</details>`;
  }
  function bindTactics(){
    if(!team())return;
    const details=$('actions').querySelector('.tactics-panel');if(details)details.ontoggle=()=>UI.tacticsOpen=details.open;
    $('actions').querySelectorAll('[data-defend]').forEach(b=>b.onclick=()=>{
      const m=UI.match;if(m.ball.owner>=0&&m.players[m.ball.owner].team===m.userTeam){toast('Командная защита доступна при мяче соперника или ничейном мяче');return;}
      m.tactics.defense=b.dataset.defend;UI._W=null;
      const orders=FC.Tactics.defensiveOrders(m,b.dataset.defend);
      for(const [i,o] of Object.entries(orders)){const p=ensureOrder(+i);p.move={tx:o.tx,ty:o.ty};p.touched=true;p.slide=false;}
      UI.plan=ensureOrder(UI.sel);renderActions();UI.dirty=true;
    });
    const group=$('moveGroup');if(group){group.value=UI.moveGroup||'one';group.onchange=()=>UI.moveGroup=group.value;}
    const zones=$('zoneMove');if(zones)zones.onchange=()=>{
      if(zones.value==='')return;const z=(FC.Tactics.namedZones||FC.Tactics.zones)[+zones.value],pt=FC.Tactics.zonePoint(UI.match.m,z,UI.match.userTeam);
      applyDrag(hasBall()?'dribble':'run',pt.x,pt.y,null);renderActions();renderHint();
    };
    $('actions').querySelectorAll('[data-pan]').forEach(b=>b.onclick=()=>{const el=$('pitchwrap');el.scrollTo({left:(el.scrollWidth-el.clientWidth)*Number(b.dataset.pan),top:(el.scrollHeight-el.clientHeight)/2,behavior:'smooth'});});
    const zoom=$('btnZoomPitch');if(zoom)zoom.onclick=()=>{
      UI.pitchZoom=!UI.pitchZoom;$('pitchwrap').classList.toggle('zoomed',UI.pitchZoom);
      UI.R.resize();UI.dirty=true;renderActions();
    };
  }
  function remoteSettings(){
    const r=FC.RemoteAI;
    return `<section class="api-settings"><h3>Внешний соперник · OpenAI-совместимый API</h3>
      <p class="note">Модель получает позиции на поле и выбирает действия соперника. Ваши неподтверждённые приказы ей не отправляются. Один запрос на ход, оплата по тарифу выбранного провайдера.</p>
      <label>Адрес API (base URL)<input id="aiEndpoint" type="url" value="${esc(r.config.endpoint)}" placeholder="https://provider.example/v1"></label>
      <label>Модель<input id="aiModel" type="text" value="${esc(r.config.model)}" placeholder="ID модели у вашего провайдера"></label>
      <label>API-ключ<input id="aiSecret" type="password" autocomplete="off" placeholder="Только в памяти этой вкладки"></label>
      <p class="note">Ключ не сохраняется в файлы, профиль или GitHub. После перезагрузки его нужно ввести снова. Адрес должен поддерживать запросы из браузера (CORS). При ошибке подключается локальный ИИ.</p>
      <div class="act-row"><button id="connectAI">Подключить</button><button id="disconnectAI">Отключить и забыть ключ</button></div>
      <p id="aiStatus" role="status">${esc(r.status)}</p></section>`;
  }
  function bindRemoteSettings(){
    $('connectAI').onclick=()=>{
      try{FC.RemoteAI.configure({endpoint:$('aiEndpoint').value.trim(),model:$('aiModel').value.trim()},$('aiSecret').value);$('aiSecret').value='';$('aiStatus').textContent='Подключено. Первый запрос будет при выполнении хода.';}
      catch(e){$('aiStatus').textContent=e.message;}
    };
    $('disconnectAI').onclick=()=>{FC.RemoteAI.disconnect();$('aiSecret').value='';$('aiStatus').textContent=FC.RemoteAI.status;};
  }

  // ============================================================ матч с другом по сети
  // UI.duel — комната: роль, соединение, приказы обеих сторон на текущий ход. Ход считает хозяин (он за белых).
  const PUBLIC_URL = 'https://lime-note.github.io/shah-i-gol/';
  const duelLink = (room) => (location.protocol === 'file:' ? PUBLIC_URL : location.origin + location.pathname) + '#duel=' + room;
  const duelOn = () => !!(UI.duel && UI.match && UI.match.duel);
  const duelCfg = () => {
    const st = FC.Profile.settings();
    const c = st.lastDuel || (st.lastDuel = { mode: '5v5', rules: 'fifa', length: 'short', idle: 'auto' });
    if (!FC.FORMATIONS[c.mode]) c.mode = '5v5';
    if (!FC.FORMATIONS[c.mode][c.formation]) c.formation = Object.keys(FC.FORMATIONS[c.mode])[0];
    return c;
  };
  const duelName = () => FC.Duel.cleanName(FC.Profile.settings().duelName || FC.Profile.cur().name);
  const optCards = (g, list, cur) => '<div class="opts">' + list.map(([k, t, s]) => `<button class="opt${cur === k ? ' sel' : ''}" data-dg="${g}" data-dk="${esc(k)}"><span class="t">${esc(t)}</span>${s ? `<span class="s">${esc(s)}</span>` : ''}</button>`).join('') + '</div>';
  const formCards = (mode, cur) => optCards('formation', Object.entries(FC.FORMATIONS[mode]).map(([k, f]) => [k, k, f.map((s) => FC.ROLES[s.r].short).join(' · ')]), cur);
  const duelLength = c => c.rules === 'cup' ? FC.Engine.cupTurns(c.clock) + ' ходов основного времени' +
    (FC.CLOCKS[c.clock]?.base ? ' · при равном счёте после последнего хода побеждает тот, у кого больше времени' : '') : !c.clock || c.clock === 'none' ? FC.LENGTHS[c.length].turns + ' ходов' : 'Без лимита ходов';
  const duelDesc = (c) => `${FC.MODES[c.mode].title} · ${FC.RULES[c.rules].title} · ${duelLength(c)} · ${c.clock === 'none' ? 'без часов' : FC.CLOCKS[c.clock].desc} · без приказа ${c.idle === 'stay' ? 'стоят на месте' : 'держат позицию сами'} · ${c.rated === false ? 'товарищеский' : 'на Эло'}`;

  function renderDuel() {
    const d = UI.duel, el = $('duelBody'); if (!el) return;
    if (d) {
      if (d.phase === 'end') el.innerHTML = `<p>${esc(d.note)}</p><div class="panel-foot"><button class="primary" data-go="menu">В меню</button></div>`;
      else if (d.role === 'host') renderDuelHost(el, d); else renderDuelGuest(el, d);
      return;
    }
    const c = duelCfg(), inviteTo = UI.inviteTo && FC.Friends.get(UI.inviteTo);
    if (FC.RULES[c.rules] && FC.RULES[c.rules].only && FC.RULES[c.rules].only !== c.mode) c.rules = 'fifa';
    el.innerHTML = `<p class="note">Каждый командует своей командой с любого устройства: компьютера или телефона. Оба расставляют приказы, чужих не видно; когда готовы оба, ход разыгрывается. Техника команд одинаковая.</p>
      ${inviteTo ? `<p class="duel-status friend-offer"><span>Выберите настройки, и приглашение получит ${esc(inviteTo.name)}.</span><button id="duelNoInvite">Отменить</button></p>` : ''}
      <div class="setup-sec"><h3>Есть ссылка от друга?</h3><div class="form-row duel-row"><input type="text" id="duelPaste" placeholder="Вставьте ссылку сюда" autocomplete="off" aria-label="Ссылка от друга"><button id="duelJoin">Войти в матч</button></div></div>
      <div class="setup-sec"><h3>Ваше имя</h3><div class="form-row duel-row"><input type="text" id="duelNameIn" maxlength="24" value="${esc(duelName())}" aria-label="Ваше имя"></div></div>
      <div class="setup-sec"><h3>Формат</h3>${optCards('mode', ['5v5', '11v11', '4v4'].map((k) => [k, FC.MODES[k].title, FC.MODES[k].sub]), c.mode)}</div>
      <div class="setup-sec"><h3>Правила</h3>${optCards('rules', Object.values(FC.RULES).filter((r) => !r.only || r.only === c.mode).map((r) => [r.id, r.title, r.desc]), c.rules)}</div>
      ${c.rules === 'cup' ? `<div class="setup-sec"><h3>Длительность</h3>${optCards('stage', Object.values(FC.CUP_STAGES).map((g) => [g.id, g.title, FC.CLOCKS[c.clock]?.base && g.id === 'group' ? 'При равном счёте решает остаток времени.' : g.desc]), c.stage === 'playoff' ? 'playoff' : 'group')}</div>`
        : (c.clock || 'none') === 'none' ? `<div class="setup-sec"><h3>Длительность</h3>${optCards('length', Object.values(FC.LENGTHS).map((L) => [L.id, L.name, L.turns + ' ходов']), c.length)}</div>` : ''}
      <div class="setup-sec"><h3>Часы</h3>${optCards('clock', Object.values(FC.CLOCKS).map((k) => [k.id, k.name, k.desc]), c.clock || 'none')}<p class="note">${duelLength(c)}.${c.clock && c.clock !== 'none' ? ' После отправки приказов ваши часы стоят. Перед каждым следующим ходом оба игрока получают прибавку, независимо от результата хода. У кого вышло время, тот проиграл при любом счёте.' : ''}</p></div>
      <div class="setup-sec"><h3>Рейтинг</h3>${optCards('rated', [['yes', 'На Эло', 'Победа прибавляет, поражение отнимает. Выход посреди матча — поражение.'], ['no', 'Товарищеский', 'Рейтинг не меняется.']], c.rated === false ? 'no' : 'yes')}${FC.Account.on() && !FC.Account.me() ? '<p class="note">Вы играете без аккаунта: Эло хранится только в этом браузере. <button data-go="account">Войти</button></p>' : ''}</div>
      <div class="setup-sec"><h3>Игроки без приказа</h3>${optCards('idle', [['auto', 'Держат позицию сами', 'Без приказа игрок играет как ИИ и не оценивается.'], ['stay', 'Стоят на месте', 'Двигается только тот, кому дан приказ.']], c.idle)}</div>
      <div class="setup-sec"><h3>Ваша схема (вы за белых)</h3>${formCards(c.mode, c.formation)}</div>
      <div class="panel-foot"><button data-go="menu">Назад</button><button class="primary" id="duelCreate">${inviteTo ? 'Создать матч и позвать →' : 'Создать матч и получить ссылку →'}</button></div>`;
    bindDuelCards(el, (g, k) => { c[g] = g === 'rated' ? k === 'yes' : k; if (g === 'mode') c.formation = Object.keys(FC.FORMATIONS[k])[0]; FC.Profile.save(); renderDuel(); });
    bindDuelName();
    $('duelCreate').onclick = duelHost;
    if (inviteTo) $('duelNoInvite').onclick = () => { UI.inviteTo = null; renderDuel(); };
    const join = () => { const r = FC.DuelNet.roomFrom($('duelPaste').value); if (r) duelJoin(r); else toast('Это не похоже на ссылку на матч'); };
    $('duelJoin').onclick = join; $('duelPaste').onkeydown = (e) => { if (e.key === 'Enter') join(); };
  }
  function bindDuelCards(el, fn) {
    const box = $('screen-duel').firstElementChild;
    el.querySelectorAll('[data-dg]').forEach((b) => (b.onclick = () => { const y = box.scrollTop; fn(b.dataset.dg, b.dataset.dk); box.scrollTop = y; }));
  }
  function bindDuelName() {
    $('duelNameIn').onchange = (e) => { FC.Profile.settings().duelName = FC.Duel.cleanName(e.target.value); FC.Profile.save(); };
  }
  function renderDuelHost(el, d) {
    if (d.quick) { el.innerHTML = quickWait(d, d.foe ? 'Соперник подключился, начинаем…' : 'Соединяемся с соперником…'); return; }
    const link = duelLink(d.room);
    el.innerHTML = `<p><b>Отправьте эту ссылку другу</b> в любом мессенджере. Матч начнётся, когда друг откроет её и выберет схему.</p>
      <div class="form-row duel-row"><input type="text" id="duelLinkOut" readonly value="${esc(link)}" aria-label="Ссылка на матч"><button class="primary" id="duelCopy">Скопировать</button>${navigator.share ? '<button id="duelShare">Поделиться</button>' : ''}</div>
      <p class="note">${esc(duelDesc(d.cfg))}. Вы за белых, схема ${esc(d.cfg.formation)}.</p>
      <p class="duel-status" role="status">${esc(d.foe ? d.foe + ' в комнате и выбирает схему…' : d.status === 'ready' ? 'Ждём друга…' : 'Открываем комнату… Если это надолго, проверьте интернет.')}</p>
      ${duelRateNote(d)}<div id="duelInvites"></div>
      <p class="note">Не закрывайте и не перезагружайте игру: комната живёт, пока она открыта у вас.</p>
      <div class="panel-foot"><button data-go="menu">Отменить матч</button></div>`;
    $('duelCopy').onclick = () => copyFrom($('duelLinkOut'), $('duelCopy'));
    paintInvites();
    const sh = $('duelShare'); if (sh) sh.onclick = () => navigator.share({ title: 'MatchLab', text: 'Сыграем?', url: link }).catch(() => {});
  }
  const JOIN_STATUS = {
    signal: 'Подключаемся… Если это надолго, проверьте интернет.', found: 'Матч найден, соединяемся…', open: 'Соединение есть, получаем матч…',
    absent: 'Матч пока не найден. Друг должен держать игру открытой; пробуем снова…',
    blocked: 'Пока не соединяется. Обновите страницу у обоих и проверьте интернет. Пробуем снова…'
  };
  function renderDuelGuest(el, d) {
    if (d.quick) { el.innerHTML = quickWait(d, d.cfg && d.net.connected() ? 'Соединение есть, начинаем…' : 'Соединяемся с соперником…'); return; }
    if (!d.cfg || !d.net.connected()) {
      el.innerHTML = `<p class="duel-status" role="status">${esc(JOIN_STATUS[d.status] || JOIN_STATUS.signal)}</p><div class="panel-foot"><button data-go="menu">Отмена</button></div>`;
      return;
    }
    el.innerHTML = `<p><b>${esc(d.foe)}</b>${d.card ? ' (Эло ' + d.card.elo + ')' : ''} зовёт вас на матч. Вы за чёрных, атакуете справа налево.</p><p class="note">${esc(duelDesc(d.cfg))}</p>${duelRateNote(d)}
      <div class="setup-sec"><h3>Ваше имя</h3><div class="form-row duel-row"><input type="text" id="duelNameIn" maxlength="24" value="${esc(duelName())}" aria-label="Ваше имя"></div></div>
      <div class="setup-sec"><h3>Ваша схема</h3>${formCards(d.cfg.mode, d.formation)}</div>
      <div class="panel-foot"><button data-go="menu">Отказаться</button><button class="primary" id="duelReady" ${d.sentReady || (d.cfg.rated && !duelRateable(d)) ? 'disabled' : ''}>${d.sentReady ? 'Начинаем…' : 'Начать матч →'}</button></div>`;
    bindDuelCards(el, (g, k) => { d.formation = k; renderDuel(); });
    bindDuelName();
    $('duelReady').onclick = () => { d.sentReady = d.net.send({ t: 'ready', formation: d.formation, name: duelName(), card: FC.Friends.card() }); renderDuel(); };
  }

  // ---- подбор соперника: сервер дал комнату, дальше обычный матч двоих (хозяин — кто ждал дольше)
  const QUICK = { mode: '5v5', rules: 'cup', stage: 'group', length: 'normal', clock: 'blitz', rated: true, idle: 'auto' };
  function quickWait(d, status) {
    const f = d.quick.foe || {};
    return `<p><b>Соперник найден: ${esc(f.name || 'игрок')}</b>${f.elo ? ' (рейтинг ' + f.elo + ')' : ''}.</p><p class="note">${esc(FC.Social.QUICK)}. Вы за ${d.role === 'host' ? 'белых' : 'чёрных'}, схема ${esc(d.role === 'host' ? d.cfg.formation : d.formation)}.</p>
      <p class="duel-status" role="status">${esc(status)}</p>${duelRateNote(d)}<div class="panel-foot"><button data-go="menu">Отменить</button></div>`;
  }
  function quickStart(x) {
    if (!x || !FC.DuelNet.roomFrom(x.room)) return;
    const forms = FC.FORMATIONS['5v5'], last = duelCfg().formation, formation = forms[last] ? last : Object.keys(forms)[0];
    const q = { foe: x.foe, formation };
    if (x.role === 'host') duelHost(x.room, Object.assign({ formation }, QUICK), q); else duelJoin(x.room, q);
    // соперник закрыл игру или не смог подключиться — не ждём вечно
    setTimeout(() => { const d = UI.duel; if (d && d.quick === q && d.phase === 'lobby') duelEnd(d, 'Соперник не подключился. Запустите поиск ещё раз.'); }, 45000);
  }

  // ---- комната
  function duelNew(role, room) {
    return { role, room, side: role === 'host' ? 0 : 1, phase: 'lobby', status: 'signal', foe: '', card: null, rate: null, calls: {}, cfg: null, formation: null, sentReady: false, game: 0, seq: 0, mine: null, foeTurn: null, foeReady: false, busy: false, last: null, state: null, again: false, foeAgain: false, left: false, note: '', clock: null, flag: -1, goSeq: -1, goSent: -1, turnAt: 0 };
  }
  function duelHost(room, cfg, quick) {
    if (!FC.DuelNet.supported()) { toast('Этот браузер не умеет соединяться напрямую'); return; }
    if (quick) { duelLeave(); UI.match = null; UI.anim = null; UI.state = 'menu'; $('scoreboard').classList.add('hidden'); }
    const d = UI.duel = duelNew('host', typeof room === 'string' ? room : FC.DuelNet.random(16));
    d.cfg = FC.Duel.cleanCfg(quick ? cfg : duelCfg());
    d.quick = quick || null;
    const call = UI.inviteTo; UI.inviteTo = null;
    d.net = FC.DuelNet.host(d.room, {
      status: (s) => { if (UI.duel !== d) return; d.status = s; if (d.phase === 'lobby' && !d.foe) renderDuel(); },
      hello: (m) => { if (UI.duel === d) duelHello(d, m); },
      message: (m) => { if (UI.duel === d) duelSafe(d, m, duelFromGuest); },
      lost: (quiet) => { if (UI.duel !== d) return; duelClockRefund(d, quiet); duelLost(d); duelClockSync(d); }
    });
    UI.show('duel');
    if (call) duelInvite(d, call);
  }
  function duelJoin(room, quick) {
    if (!FC.DuelNet.supported()) { UI.show('duel'); toast('Этот браузер не умеет соединяться напрямую'); return; }
    duelLeave();
    UI.match = null; UI.anim = null; UI.state = 'menu'; $('scoreboard').classList.add('hidden');
    const d = UI.duel = duelNew('guest', room);
    if (quick) { d.quick = quick; d.formation = quick.formation; }
    d.net = FC.DuelNet.join(room, {
      hello: () => ({ name: duelName(), card: FC.Friends.card(), game: d.game, seq: d.seq }),
      status: (s) => { if (UI.duel !== d) return; d.status = s; if (d.phase === 'lobby') renderDuel(); else duelPaint(); },
      message: (m) => { if (UI.duel === d) duelSafe(d, m, duelFromHost); },
      lost: () => { if (UI.duel === d) duelLost(d); }
    });
    UI.show('duel');
  }
  function duelSafe(d, m, fn) { try { fn(d, m); } catch (e) { console.error('Сообщение матча отклонено:', e); } }
  function duelLost(d) {
    if (d.phase === 'end') return;
    if (d.phase === 'lobby') { if (d.role === 'host') d.foe = ''; d.sentReady = false; d.status = d.role === 'host' ? 'ready' : 'signal'; renderDuel(); } else { d.status = 'signal'; duelPaint(); }
  }
  // Выход из комнаты. Вызывается при каждом возврате в меню.
  function duelLeave() {
    const d = UI.duel; if (!d) { UI.inviteTo = null; return; }
    const m = UI.match, resign = duelResigns();
    if (d.phase === 'match' && m?.duel && m.over && !m.done) finishMatch(m);
    if (d.phase === 'match' && m && m.duel && !m.over && d.seq > 0) {
      // вышли сами, пока связь была, — поражение; связь пропала раньше — матч просто не доигран
      if (resign) m.resign = m.userTeam;
      m.over = true;
      const r = finishMatch(m, resign ? '' : 'cut');
      toast(resign ? 'Вы вышли из матча: поражение' + (r.elo ? ', Эло −' + Math.abs(r.elo.delta) : '') : 'Матч не доигран и не засчитан');
    }
    duelCallsEnd(d);
    if (UI.match && UI.match.duel) {
      UI.match = null; UI.comboDraft = null; UI.comboQueue = null; UI.anim = null; UI.viewPrev = false;
      FC.Sound.crowd(false); $('scoreboard').classList.add('hidden');
    }
    UI.duel = null; duelClockPaint();
    d.net.send({ t: 'leave', resign }); d.net.close();
    if (FC.DuelNet.roomFrom(location.hash) === d.room) { try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* открыто как файл */ } }
    duelBar();
  }
  function duelEnd(d, note) {
    if (d.phase === 'end' || d.left) return;
    d.net.close();
    if (d.phase === 'match' && UI.match && UI.match.over) { d.left = true; duelAgainPaint(); return; }
    if (d.phase === 'match') { FC.Sound.crowd(false); UI.backStack = []; }
    d.phase = 'end'; d.note = note; duelBar(); UI.show('duel');
  }

  // ---- сообщения
  const duelStartMsg = (d) => ({ t: 'start', name: duelName(), card: FC.Friends.card(), rate: d.rate, game: d.game, seq: d.seq, cfg: d.cfg, state: d.state });
  function duelHello(d, m) {
    d.foe = FC.Duel.cleanName(m.name); duelCard(d, m);
    if (d.phase === 'lobby') { d.net.send({ t: 'lobby', name: duelName(), card: FC.Friends.card(), cfg: d.cfg }); d.sentLogin = null; duelLobbyCard(); renderDuel(); return; }
    if (m.game === d.game && m.seq === d.seq) d.net.send({ t: 'sync' });
    else if (m.game === d.game && m.seq === d.seq - 1 && d.last) d.net.send({ t: 'result', game: d.game, seq: d.seq - 1, packet: d.last });
    else { d.foeTurn = null; d.foeReady = false; d.net.send(duelStartMsg(d)); }
    if (d.decision) d.net.send(d.decision);
    else duelOfferSync(d);
    if (d.mine) d.net.send({ t: 'foe', game: d.game, seq: d.seq, ready: true });
    if (d.again) d.net.send({ t: 'again', game: d.game, card: FC.Friends.card() });
    if (d.flag >= 0) d.net.send({ t: 'flag', game: d.game, side: d.flag });
    duelClockSync(d, true);
    duelPaint();
  }
  function duelFromGuest(d, m) {
    if (m.t === 'leave') { if (!duelFoeResigned(d, m)) duelEnd(d, 'Матч окончен: ' + d.foe + ' больше не в игре.'); return; }
    if (m.t === 'friend') { duelFriend(d); return; }
    if (m.t === 'card' && d.phase === 'lobby') { d.foe = FC.Duel.cleanName(m.name); duelCard(d, m); renderDuel(); return; }
    if (m.t === 'ready' && d.phase === 'lobby') {
      d.foe = FC.Duel.cleanName(m.name); duelCard(d, m);
      d.cfg = FC.Duel.cleanCfg(Object.assign({}, d.cfg, { oppFormation: m.formation }));
      if (d.cfg.rated && !duelRateable(d)) {
        d.net.send({ t: 'lobby', name: duelName(), card: FC.Friends.card(), cfg: d.cfg });
        renderDuel(); return;
      }
      duelBegin(d);
    } else if (m.game !== d.game || d.phase !== 'match') return;
    else if (m.t === 'again') { duelCard(d, m); d.foeAgain = true; duelAgainNote(d); duelAgainTry(d); }
    else if (d.flag >= 0 || d.decision) return;
    else if (m.t === 'decision' && m.seq === d.seq) duelDecide(d,1,m.action);
    else if (m.t === 'go' && m.seq === d.seq) { d.goSeq = d.seq; duelClockSync(d); }
    else if (m.t === 'turn' && m.seq === d.seq) { d.foeTurn = { input: m.input, tactics: m.tactics, shared: FC.Presentation.readShare(m.shared) }; d.foeReady = true; duelClockSync(d); duelPaint(); duelTry(d); }
    else if (m.t === 'unready' && m.seq === d.seq && !d.busy) { d.foeTurn = null; d.foeReady = false; duelClockSync(d); duelPaint(); }
  }
  function duelFromHost(d, m) {
    if (d.phase === 'end') return;
    if (m.t === 'busy') { duelEnd(d, 'В этом матче уже играют двое. Попросите друга создать новый.'); return; }
    if (m.t === 'version') { duelEnd(d, 'У вас и у друга разные версии игры. Обновите страницу у обоих.'); return; }
    if (m.t === 'leave') { if (!duelFoeResigned(d, m)) duelEnd(d, 'Матч окончен: ' + (d.foe || 'друг') + ' больше не в игре.'); return; }
    if (m.t === 'friend') { duelFriend(d); return; }
    if (m.t === 'lobby' && d.phase === 'lobby') {
      d.foe = FC.Duel.cleanName(m.name); duelCard(d, m); d.cfg = FC.Duel.cleanCfg(m.cfg); d.sentReady = false;
      if (d.sentLogin == null) duelLobbyCard();
      if (!d.formation || !FC.FORMATIONS[d.cfg.mode][d.formation]) d.formation = Object.keys(FC.FORMATIONS[d.cfg.mode])[0];
      if (d.quick && d.cfg.rated && !duelRateable(d)) d.quick = null;
      if (d.quick && !d.sentReady) d.sentReady = d.net.send({ t: 'ready', formation: d.formation, name: duelName(), card: FC.Friends.card() });
      renderDuel();
    } else if (m.t === 'start') {
      d.foe = FC.Duel.cleanName(m.name); duelCard(d, m); d.cfg = FC.Duel.cleanCfg(m.cfg);
      d.rate = duelRateable(d) ? FC.Duel.cleanRate(m.rate) : null;
      duelStart(d, Math.floor(+m.game) || 1, Math.floor(+m.seq) || 0, m.state);
    } else if (d.phase !== 'match') return;
    else if (m.t === 'sync') { d.goSent = -1; if (d.mine) duelSend(d); duelPaint(); }
    else if (m.game !== d.game) return;
    else if (m.t === 'settled' && m.seq === d.seq && (m.loser === -1 || m.loser === 0 || m.loser === 1)) duelSettle(d,m);
    else if (m.t === 'offer' && m.seq === d.seq && !d.decision && [-1,0,1].includes(m.side)) {
      if (m.side === -1 && d.offer === d.side) toast('Соперник отклонил ничью');
      d.offer = m.side;
      if (d.offer >= 0) d.offeredAt = d.seq;
      duelBar();
    }
    else if (m.t === 'foe' && m.seq === d.seq) { d.foeReady = !!m.ready; duelPaint(); }
    else if (m.t === 'again') { d.foeAgain = true; duelAgainPaint(); duelAgainNote(d); }
    else if (m.t === 'clock') { if (d.clock) { d.clock = FC.Duel.Clock.clean(m, Date.now()); duelClockPaint(); } }
    else if (m.t === 'flag') duelFlag(d, m.side === 1 ? 1 : 0);
    else if (m.t === 'result' && m.seq === d.seq) {
      const pk = FC.Duel.cleanPacket(UI.comboDraft ? UI.comboDraft.base : UI.match, m.packet);
      d.seq++; d.offer = -1; d.mine = null; d.foeReady = false; duelPlay(pk);
    }
  }

  // ---- матч
  function duelBegin(d) {
    // рейтинги фиксируются на старте: у обоих игроков изменение Эло выйдет одинаковым
    d.rate = duelRateable(d) ? [FC.Friends.card().elo, d.card.elo] : null;
    duelCallsEnd(d);
    d.cfg.first = d.game % 2; // первый мяч по очереди: сначала белые, в реванше чёрные
    duelStart(d, d.game + 1, 0, null);
    d.net.send(duelStartMsg(d));
    duelClockSync(d, true);
  }
  function duelStart(d, game, seq, state) {
    if (UI.state === 'replay') closeReplay();
    Object.assign(d, { phase: 'match', game, seq, offer:-1, offeredAt:-1, decision:null, mine: null, foeTurn: null, foeReady: false, busy: false, last: null, again: false, foeAgain: false, clock: FC.Duel.Clock.create(d.cfg.clock, Date.now()), flag: -1, goSeq: -1, goSent: -1, turnAt: Date.now() });
    UI.backStack = [];
    startMatch(Object.assign({}, d.cfg, { control: 'team', level: 'oracle', scenario: 'match', duel: true, side: d.side }));
    if (state) { FC.Duel.apply(UI.match, FC.Duel.cleanState(UI.match, state)); UI._W = null; resetPlan(); refreshAll(); }
    d.state = FC.Duel.snapshot(UI.match);
    duelPaint();
    if (UI.match.over) { const m = UI.match; setTimeout(() => { if (UI.match === m) showReview(); }, 300); }
  }
  const duelSend = (d) => d.net.send(Object.assign({ t: 'turn', game: d.game }, d.mine));
  function duelSubmit(input) {
    const d = UI.duel; if (!d || d.phase !== 'match') return;
    d.mine = FC.Combos.copy({ seq: d.seq, input, tactics: UI.match.tactics, shared: FC.Presentation.share() });
    UI.state = 'waiting'; closePassMenu(); UI.drag = null; UI.pending = null; UI.dirty = true;
    if (d.role === 'host') d.net.send({ t: 'foe', game: d.game, seq: d.seq, ready: true }); else duelSend(d);
    duelClockSync(d); renderActions(); renderHint(); duelPaint();
    duelTry(d);
  }
  // Передумали: пока соперник не походил, приказы можно поправить.
  function duelEdit() {
    const d = UI.duel; if (!d || UI.state !== 'waiting' || d.busy) return;
    d.mine = null; UI.state = 'play'; UI.dirty = true;
    d.net.send(d.role === 'host' ? { t: 'foe', game: d.game, seq: d.seq, ready: false } : { t: 'unready', game: d.game, seq: d.seq });
    duelClockSync(d); renderActions(); renderHint(); duelPaint();
  }
  function duelTry(d) {
    if (d.role !== 'host' || d.busy || d.flag >= 0 || !d.mine || !d.foeTurn) return;
    d.busy = true; UI.state = 'thinking'; renderActions(); duelPaint();
    const m = UI.match;
    setTimeout(() => {
      if (UI.duel !== d || UI.match !== m) return;
      let pk;
      try { pk = FC.Duel.resolve(m, [d.mine.input, d.foeTurn.input], [d.mine.tactics, d.foeTurn.tactics], d.clock); } catch (e) {
        console.error(e); toast('Ход не удалось рассчитать, дайте приказы заново');
        Object.assign(d, { busy: false, mine: null, foeTurn: null, foeReady: false }); UI.state = 'play';
        d.net.send(duelStartMsg(d)); duelClockSync(d, true);
        refreshAll(); duelPaint(); return;
      }
      pk[1].shared = d.mine.shared;
      pk[0].shared = d.foeTurn.shared;
      d.last = pk[1]; d.state = pk[0].state;
      d.net.send({ t: 'result', game: d.game, seq: d.seq, packet: pk[1] });
      Object.assign(d, { seq: d.seq + 1, offer:-1, mine: null, foeTurn: null, foeReady: false, busy: false, turnAt: Date.now() });
      if (d.clock && !pk[0].state.over) { FC.Duel.Clock.add(d.clock, d.cfg.clock, Date.now()); duelClockSync(d, true); }
      duelPlay(FC.Duel.cleanPacket(m, pk[0]));
    }, 30);
  }
  // Показ разыгранного хода: оценка своих приказов, затем анимация — одинаково у хозяина и гостя.
  async function duelPlay(pk) {
    if (UI.comboDraft) comboCancel();
    const m = UI.match, pos = P();
    const raw = { pre: FC.Duel.snapshot(m), pk: { orders: pk.orders, graded: pk.graded, acts: pk.acts, tactics: pk.tactics } };
    UI.drag = null; UI.pending = null; UI.viewPrev = false; $('viewbanner').classList.add('hidden');
    const before = { x: pos.x, y: pos.y, ball: Object.assign({}, m.ball), minute: FC.Engine.minute(m), down: m.players.map((p) => p.down) };
    UI.state = 'thinking'; closePassMenu(); renderActions(); duelPaint();
    const hint = (t) => { if (UI.match === m) $('hintbar').innerHTML = '<span>Оба походили. Анализ решений' + t + '</span>'; };
    hint('…');
    let orders = {}, ev = { team: true, items: [], acc: null, cls: null, targets: { x: pos.x, y: pos.y } };
    try { const r = await FC.Duel.evaluate(m, pk, (a, b) => hint(`: ${a}/${b}…`)); orders = r.orders; ev = r.eval; } catch (e) { console.error(e); }
    if (UI.match !== m) return;
    const shared = FC.Presentation.readShare(pk.shared);
    let foeResult;
    if (shared) {
      try { foeResult = await FC.Duel.evaluateFoe(m, raw.pre, raw.pk); } catch (e) { console.error(e); }
      if (UI.match !== m) return;
    }
    FC.Duel.apply(m, pk.state); UI._W = null;
    if (m.agreedDraw || m.resign >= 0 || (UI.duel && UI.duel.flag >= 0)) m.over = true; // время вышло, пока этот ход ещё показывали
    m.history.push({ turn: m.turn - 1, minute: before.minute, orders, eval: ev, events: pk.events, score: m.score.slice() });
    const desc = ev.items.length ? 'Оценено игроков: ' + ev.items.length : 'Без оценки: игроки играли сами';
    UI.lastTurn = { before, orders, eval: ev, desc, events: pk.events, anim: pk.anim, goalFor: pk.goalFor, team: true, targets: ev.targets };
    // приказы соперника храним для разбора: до конца матча они нигде не показываются
    const foe = {}; Object.keys(pk.orders).forEach((k) => { if (m.players[k].team !== m.userTeam) foe[k] = pk.orders[k]; });
    if (foeResult) {
      UI.lastTurn.shared = shared;
      UI.lastTurn.sharedPlayers = foeResult.eval.items.filter(it => ['great','brilliant'].includes(it.ev.cls)).map(it => it.i);
    }
    UI.turnLog.push(Object.assign(UI.lastTurn, { foe: { orders: foe, eval: foeResult?.eval || null }, raw: foeResult ? null : raw })); FC.Social.castTurn();
    if (m.over) finishMatch(m);
    UI.history.unshift({ minute: before.minute, cls: ev.cls, acc: ev.acc, items: ev.items.map((it) => ({ num: it.num, cls: it.ev.cls })), desc, events: pk.events.filter((e) => e.type !== 'pass').map((e) => e.text) });
    UI.undo = null;
    startAnim({ res: { act: pk.act, anim: pk.anim, o: { via: pk.via ? { kind: pk.viaKind } : null } } });
    duelPaint();
  }

  // ---- часы. Часы стороны идут, пока она думает: после показа прошлого хода и до отправки приказов.
  // Гость сам сообщает, что начал думать ('go'), поэтому медленный телефон и сеть время не съедают.
  // В свёрнутой вкладке браузер останавливает анимацию: там думать начинают сразу, иначе часы бы не пошли.
  const duelThinking = () => ['play', 'waiting'].includes(UI.state) || (document.hidden && ['anim', 'goal'].includes(UI.state));
  function duelClockSync(d, force) {
    const c = d.clock, now = Date.now(); if (!c || d.role !== 'host' || !UI.match) return;
    const fallen = FC.Duel.Clock.fallen(c, now);
    if (fallen >= 0 && d.flag < 0 && !UI.match.over && d.net.connected() && !(fallen === 1 && d.net.quiet() > 5000)) {
      if (d.state) d.state.over = true;
      d.net.send({ t: 'flag', game: d.game, side: fallen });
      duelFlag(d, fallen);
      force = true;
    }
    const live = !d.state?.over && d.phase === 'match' && d.flag < 0 && !d.busy && !UI.match.over && d.net.connected();
    const go = [duelThinking(), d.goSeq === d.seq || now - d.turnAt > 60000];
    const run = [live && go[0] && !d.mine, live && go[1] && !d.foeTurn];
    if (!force && run[0] === c.run[0] && run[1] === c.run[1]) return;
    FC.Duel.Clock.set(c, run, now);
    d.net.send({ t: 'clock', game: d.game, ms: c.ms, run: c.run });
    duelClockPaint();
  }
  // Обрыв связи заметен не сразу: время тишины возвращаем гостю.
  function duelClockRefund(d, quiet) {
    const c = d.clock, now = Date.now(); if (!c || !c.run[1]) return;
    const back = Math.min(quiet || 0, now - c.t);
    FC.Duel.Clock.set(c, c.run, now); c.ms[1] += back;
  }
  function duelTick() {
    const d = UI.duel; if (!d || !d.clock || d.phase !== 'match' || !UI.match) return;
    if (d.role === 'guest') {
      if (duelThinking() && d.flag < 0 && d.goSent !== d.seq && d.net.send({ t: 'go', game: d.game, seq: d.seq })) d.goSent = d.seq;
    } else {
      duelClockSync(d);
    }
    duelClockPaint();
  }
  function duelFlag(d, side) {
    if (d.flag >= 0 || d.phase !== 'match') return;
    if (UI.comboDraft) comboCancel();
    const m = UI.match, was = m.over;
    d.flag = m.flag = side; m.over = true;
    if (was || !['play', 'waiting'].includes(UI.state)) return; // итоги откроются после показа хода
    UI.state = 'flag'; UI.drag = null; UI.pending = null; closePassMenu(); closeMobileWindow(); UI.dirty = true;
    toast(side === m.userTeam ? 'Ваше время вышло' : d.foe + ': время вышло');
    renderActions(); duelPaint();
    setTimeout(() => { if (UI.match === m) showReview(); }, 1100);
  }
  function duelClockPaint() {
    const d = UI.duel, c = duelOn() && d.phase === 'match' ? d.clock : null, now = Date.now();
    ['tcW', 'tcB'].forEach((id, s) => {
      const el = $(id); el.classList.toggle('hidden', !c); if (!c) return;
      const ms = FC.Duel.Clock.left(c, s, now), text = FC.Duel.Clock.text(ms);
      if (el.textContent !== text) el.textContent = text;
      const sec=FC.CLOCKS[d.cfg.clock].inc/1000;
      const bonus='+'+sec+' с/ход';
      if (el.dataset.inc!==bonus) {
        el.dataset.inc=bonus;
        el.title=(s?'Время чёрных':'Время белых')+'. Перед каждым следующим ходом обоим игрокам добавляется '+sec+' с. После отправки приказов ваши часы стоят.';
      }
      el.classList.toggle('run', c.run[s]); el.classList.toggle('low', ms < 20000);
      if (s === d.side && c.run[s] && ms < 10000 && ms > 0) { const n = Math.ceil(ms / 1000); if (d.beep !== n) { d.beep = n; FC.Sound.click(); } }
    });
    document.body.classList.toggle('timed', !!c);
  }

  // ---- состояние соперника поверх поля и в панели
  function duelStatus() {
    const d = UI.duel;
    if (!d.net.connected()) return ['bad', d.role === 'host' ? `${d.foe}: связь потеряна, ждём возвращения…` : d.status === 'absent' ? `${d.foe}: игра закрыта или нет связи, пробуем снова…` : 'Связь потеряна, восстанавливаем…'];
    if (UI.state === 'waiting') return ['wait', `Ждём ход: ${d.foe}`];
    return d.foeReady ? ['ok', `${d.foe}: ход готов, очередь за вами`] : ['', `${d.foe} думает…`];
  }
  // Окончательное решение принимает хост. Предложение действует до розыгрыша хода.
  function duelChoices() {
    const d = UI.duel, active = duelResigns(), ready = active && !d.busy && ['play','waiting'].includes(UI.state);
    const incoming = ready && d.offer === 1-d.side;
    $('duelChoices').classList.toggle('hidden', !ready);
    $('duelAnswer').classList.toggle('hidden', !incoming);
    if (incoming) $('duelbar').classList.add('hidden');
    $('pauseDraw').classList.toggle('hidden', !active);
    for (const b of [$('pauseDraw'), $('duelChoices').firstElementChild]) {
      b.disabled = !ready || (!incoming && d.offeredAt === d.seq);
      b.textContent = incoming ? 'Ответить на предложение ничьей' : ready && d.offer === d.side ? 'Ничья предложена' :
        ready && d.offeredAt === d.seq ? 'Ничья отклонена' : 'Предложить ничью';
    }
    $('btnQuit').textContent = active ? 'Сдаться' : duelQuitText();
    $('btnQuit').disabled = !!(active && !ready);
  }
  function duelDecision(action) {
    const d = UI.duel;
    if (!duelResigns() || d.busy || !['play','waiting'].includes(UI.state)) return;
    if (action === 'resign' && !confirm('Сдаться? Вам будет засчитано поражение' +
      (d.rate ? ' (−' + Math.abs(FC.Duel.eloDelta(d.rate[d.side],d.rate[1-d.side],0)) + ' Эло)' : '') + '.')) return;
    if (UI.screen === 'pause') go('back');
    if (action === 'offer' && d.offer >= 0) return;
    if (d.role === 'host') duelDecide(d,0,action);
    else if (!d.net.send({t:'decision',game:d.game,seq:d.seq,action})) toast('Нет связи с соперником');
  }
  function duelOfferSync(d) {
    d.net.send({t:'offer',game:d.game,seq:d.seq,side:d.offer});
    duelBar();
  }
  function duelDecide(d,side,action) {
    if (!duelResigns() || d.busy || d.state?.over) return;
    duelClockSync(d);
    if (d.flag >= 0) return;
    if (action === 'offer' && d.offeredAt !== d.seq) {
      d.offer = side; d.offeredAt = d.seq; duelOfferSync(d);
      return;
    }
    if (action !== 'resign') {
      if (d.offer !== 1-side) return;
      if (action === 'decline') {
        d.offer = -1; duelOfferSync(d);
        if (side === 1) toast('Соперник отклонил ничью');
        return;
      }
      if (action !== 'accept') return;
    }
    const msg = {t:'settled',game:d.game,seq:d.seq,loser:action === 'resign' ? side : -1};
    if (d.net.send(msg)) duelSettle(d,msg);
    else toast('Нет связи с соперником');
  }
  function duelSettle(d,msg) {
    if (d.decision || d.flag >= 0 || !UI.match || UI.match.over) return;
    if (UI.comboDraft) comboCancel();
    const m = UI.match;
    d.decision = msg; d.offer = -1;
    if (msg.loser === -1) m.agreedDraw = true;
    else m.resign = msg.loser;
    m.over = true;
    if (d.state) d.state.over = true;
    duelClockSync(d,true);
    UI.backStack = []; UI.comboQueue = null;
    if (!['play','waiting'].includes(UI.state)) return;
    UI.state = 'flag'; UI.drag = null; UI.pending = null;
    closePassMenu(); closeMobileWindow(); duelBar(); showReview();
  }
  function duelBar() {
    const el = $('duelbar'), show = duelOn() && UI.duel.phase === 'match' && !UI.match.over && ['play', 'waiting'].includes(UI.state);
    if (show) { const [cls, text] = duelStatus(); el.className = 'duelbar ' + cls; el.textContent = text; }
    el.classList.toggle('hidden', !show);
    duelChoices();
  }
  function duelPaint() {
    duelBar(); duelClockPaint(); syncMobile(); duelAgainPaint();
    if (duelOn() && !UI.screen && UI.state !== 'replay') renderSit();
  }
  function duelAgainPaint() {
    const b = $('btnAgain'), d = UI.duel; if (!b || !duelOn() || UI.screen !== 'review') return;
    b.disabled = d.left || d.again;
    b.textContent = d.left ? 'Соперник вышел' : d.again ? 'Ждём: ' + d.foe : d.foeAgain ? 'Принять реванш' : 'Реванш';
  }
  function duelAgain() {
    const d = UI.duel; if (!d || d.left || d.again) return;
    d.again = true; d.net.send({ t: 'again', game: d.game, card: FC.Friends.card() }); duelAgainPaint(); duelAgainTry(d);
  }
  function duelAgainTry(d) {
    if (d.role === 'host' && d.again && d.foeAgain && UI.match && UI.match.over) {
      if (d.cfg.rated && !duelRateable(d)) { toast('Для рейтингового реванша проверьте вход в оба аккаунта.'); d.again = false; duelAgainPaint(); return; }
      duelBegin(d);
    } else duelAgainPaint();
  }
  function bindDuel() {
    const open = () => {
      const r = FC.DuelNet.roomFrom(location.hash), f = /[#&]friend=/.test(location.hash) && FC.Friends.uidFrom(location.hash);
      // ссылка на запись партии: #game=123 — повтор поверх меню
      const gm = /[#&]game=(\d{1,9})\b/.exec(location.hash);
      if (gm) {
        try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* открыто как файл */ }
        if (FC.Social && FC.Social.playGame) FC.Social.playGame(+gm[1]);
        return;
      }
      if (f) {
        try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* открыто как файл */ }
        if (UI.match && !UI.match.over && UI.screen !== 'menu') { toast('Добавить друга можно после матча'); return; }
        UI.friendAsk = f; if (UI.screen !== 'friends') go('friends'); else renderFriends();
        return;
      }
      if (!r || (UI.duel && UI.duel.room === r)) return;
      if (duelResigns() && !confirm('Выйти из текущего матча? Это будет поражение.')) return;
      duelJoin(r);
    };
    window.addEventListener('hashchange', open);
    setInterval(duelTick, 100);
    window.addEventListener('beforeunload', (e) => { const d = UI.duel; if (d && d.phase !== 'end' && !d.left && (d.role === 'host' || d.phase === 'match')) e.preventDefault(); });
    open();
  }

  // ============================================================ друзья, приглашения и рейтинг матчей
  // Карточка соперника: код игрока, имя и Эло. Без неё матч играется, но без рейтинга.
  function duelCard(d, m) { const c = m.card ? FC.Friends.cleanCard(m.card) : null; d.card = c && c.uid ? c : null; }
  // Эло считается, если оба вошли в аккаунт (рейтинг на сервере) или оба без аккаунта (рейтинг в браузере).
  const duelRateable = (d) => { const me = FC.Friends.card(); return d.cfg.rated !== false && !!d.card && d.card.uid !== me.uid && !!me.login === !!d.card.login && (!me.login || me.login !== d.card.login); };
  function duelRateNote(d) {
    if (!d.cfg || d.cfg.rated === false || duelRateable(d)) return '';
    if (!d.card) return d.foe ? '<p class="note">Ждём профиль соперника для расчёта Эло.</p>' : '';
    const me = FC.Friends.card();
    const why = !me.login && d.card.login ? 'у соперника есть аккаунт, а вы не вошли' : me.login && !d.card.login ? 'вы вошли в аккаунт, а соперник нет. Чтобы играть на Эло, ему нужно войти' : 'вы играете сами с собой';
    return `<p class="duel-status friend-offer"><span>Рейтинговый матч пока недоступен — ${why}.</span>${!me.login && FC.Account.on() ? '<button data-go="account">Войти или зарегистрироваться</button>' : ''}</p>`;
  }
  // Вошли в аккаунт прямо из комнаты: соперник должен увидеть новое имя и Эло до старта.
  function duelLobbyCard() {
    const d = UI.duel, c = FC.Friends.card(); if (!d || d.phase !== 'lobby' || !d.foe || d.sentLogin === c.login) return;
    const first = d.sentLogin == null; d.sentLogin = c.login;
    if (!first) { d.net.send(d.role === 'host' ? { t: 'lobby', name: duelName(), card: c, cfg: d.cfg } : { t: 'card', name: duelName(), card: c }); renderDuel(); }
  }
  // Выход прямо сейчас будет сдачей: матч идёт, хотя бы один ход сыгран, соперник на связи.
  const duelResigns = () => duelOn() && UI.duel.phase === 'match' && !UI.match.over && UI.duel.seq > 0 && UI.duel.net.connected();
  function duelQuitText() {
    if (!duelResigns()) return 'Выйти в меню (матч не засчитается)';
    const d = UI.duel, s = UI.match.userTeam;
    return 'Сдаться и выйти (поражение' + (d.rate ? ', Эло −' + Math.abs(FC.Duel.eloDelta(d.rate[s], d.rate[1 - s], 0)) : '') + ')';
  }
  // Соперник сдался: ему поражение, вам победа и обычные итоги матча.
  function duelFoeResigned(d, msg) {
    const m = UI.match;
    if (msg.resign !== true || d.phase !== 'match' || d.seq < 1 || !m || m.over) return false;
    if (UI.comboDraft) comboCancel();
    d.left = true; d.net.close(); m.resign = 1 - m.userTeam; m.over = true;
    toast(d.foe + ': выход из матча. Победа ваша');
    if (!['play', 'waiting'].includes(UI.state)) return true; // итоги откроются после показа хода
    UI.state = 'flag'; UI.drag = null; UI.pending = null; closePassMenu(); closeMobileWindow(); UI.dirty = true;
    UI.backStack = []; renderActions(); duelPaint();
    setTimeout(() => { if (UI.match === m) showReview(); }, 1100);
    return true;
  }
  function duelAgainNote(d) { if (UI.screen !== 'review' && UI.match && UI.match.over && !d.again) toast(d.foe + ' предлагает реванш: кнопка в итогах матча'); }

  // ---- «добавить в друзья» после матча
  function friendOffer() {
    const c = UI.duel && UI.duel.card; if (!c || c.uid === FC.Profile.cur().uid) return '';
    const x = FC.Friends.get(c.uid);
    if (x && x.friend) return `<p class="friend-offer">👥 ${esc(x.name)} у вас в друзьях. Личный счёт: ${x.w}–${x.l}${x.d ? ', ничьих ' + x.d : ''}.</p>`;
    return `<p class="friend-offer"><span>${x && x.asks ? '👥 ' + esc(c.name) + ': заявка в друзья' : '👥 Добавьте соперника в друзья, чтобы звать его в один клик'}</span><button id="btnAddFriend">${x && x.asks ? 'Принять' : 'Добавить: ' + esc(c.name)}</button></p>`;
  }
  function bindFriendOffer() {
    const b = $('btnAddFriend'); if (!b) return;
    b.onclick = () => { const d = UI.duel, c = d && d.card; if (!c) return; FC.Friends.touch(c); FC.Friends.add(c.uid); if (!d.left) d.net.send({ t: 'friend' }); paintFriendOffer(); };
  }
  function paintFriendOffer() { const el = $('reviewFriend'); if (el && duelOn() && UI.match.over) { el.innerHTML = friendOffer(); bindFriendOffer(); } }
  function duelFriend(d) {
    const x = d.card && FC.Friends.touch(d.card); if (!x) return;
    x.mutual = true; if (!x.friend && !x.asks && !x.off) { x.asks = true; requestNotice(x); }
    FC.Profile.save(); paintFriendOffer();
  }

  // ---- позвать друга в созданную комнату
  const CALL = { ask: 'доставляем приглашение…', got: 'приглашение на экране, ждём ответа', yes: 'принято, подключается…', no: 'сейчас не хочет играть', busy: 'занят другим матчем', version: 'другая версия игры', absent: 'нет связи с другом, отправьте ссылку' };
  function duelInvite(d, uid) {
    const old = d.calls[uid]; if (old && old.close) old.close();
    const c = d.calls[uid] = { st: 'ask' };
    const a = FC.Friends.call(uid, d.room, duelDesc(d.cfg), (s) => { if (UI.duel !== d || d.calls[uid] !== c) return; c.st = s; paintInvites(); });
    c.close = () => a.close(); paintInvites();
  }
  function duelCallsEnd(d) { Object.values(d.calls).forEach((c) => c.close && c.close()); d.calls = {}; }
  function paintInvites() {
    const el = $('duelInvites'), d = UI.duel; if (!el) return;
    const list = d && d.role === 'host' && !d.foe ? FC.Friends.list() : [];
    if (!list.length) { el.innerHTML = ''; return; }
    el.innerHTML = '<h3 class="an-h">Или позовите друга</h3>' + list.map((x) => { const c = d.calls[x.uid], wait = c && ['ask', 'got', 'yes'].includes(c.st); return `<div class="match-row"><div class="mr-main"><b>${esc(x.name)}</b> ${FC.Views.live(x.uid)}<small>${c ? CALL[c.st] : 'Эло ' + x.elo}</small></div><button data-inv="${x.uid}" ${wait ? 'disabled' : ''}>${c && !wait ? 'Позвать ещё раз' : 'Позвать'}</button></div>`; }).join('');
    el.querySelectorAll('[data-inv]').forEach((b) => (b.onclick = () => duelInvite(d, b.dataset.inv)));
  }

  // ---- экран «Аккаунт»: вход и регистрация
  function renderAccount() {
    const A = FC.Account, me = A.me(), p = FC.Profile.cur(), reg = UI.accReg !== false && !(p.acc && UI.accReg == null), old = p.acc ? p.acc.login : '';
    $('accHead').textContent = me ? 'Аккаунт' : reg ? 'Регистрация' : 'Вход';
    if (me) {
      $('accountBody').innerHTML = `<p>Вы вошли как <b>${esc(me.login)}</b>.</p>
        <div class="stat-big"><div><b>${p.elo}</b><span>Единый рейтинг</span></div><div><b>${p.games}</b><span>матчей</span></div><div><b>${p.wins}/${p.draws}/${p.losses}</b><span>В/Н/П</span></div></div>
        ${me.sent.length ? '<p class="note" role="status">Последний результат отправлен, ждём подтверждения от соперника.</p>' : ''}
        <p class="note">Войдите с этим логином на другом устройстве, и Эло будет то же. Матч идёт в рейтинг, если соперник тоже вошёл в аккаунт.</p>
        <div class="panel-foot"><button id="accOut">Выйти из аккаунта</button><button class="primary" data-go="back">Готово</button></div>`;
      $('accOut').onclick = () => { A.logout(); UI.accReg = false; renderAccount(); };
      return;
    }
    $('accountBody').innerHTML = `<div class="tabs"><button id="accTabReg" class="${reg ? 'on' : ''}">Регистрация</button><button id="accTabIn" class="${reg ? '' : 'on'}">Вход</button></div>
      <form id="accForm" class="acc-form">
        <p id="accErr" class="acc-err" role="alert"></p>
        <label>Логин<input type="text" id="accLogin" name="username" maxlength="20" autocomplete="username" autocapitalize="none" spellcheck="false" required value="${esc(reg ? '' : old)}"></label>
        <label>Пароль<input type="password" id="accPass" name="password" maxlength="100" autocomplete="${reg ? 'new-password' : 'current-password'}" required></label>
        ${reg ? '<label>Пароль ещё раз<input type="password" id="accPass2" maxlength="100" autocomplete="new-password" required></label>' : ''}
        <p class="note">${reg ? 'Логин: от 3 до 20 латинских букв, цифр или _. Пароль: от 8 символов. Почта не нужна, поэтому восстановить забытый пароль нельзя: запишите его.' : 'Эло подтянется с сервера.'}</p>
        <div class="panel-foot"><button type="button" data-go="back">Назад</button><button type="submit" class="primary" id="accGo">${reg ? 'Зарегистрироваться' : 'Войти'}</button></div>
      </form>`;
    $('accTabReg').onclick = () => { UI.accReg = true; renderAccount(); };
    $('accTabIn').onclick = () => { UI.accReg = false; renderAccount(); };
    $('accForm').onsubmit = async (e) => {
      e.preventDefault();
      const btn = $('accGo'), err = $('accErr'), pass = $('accPass').value, text = btn.textContent;
      if (btn.disabled) return;
      if (reg && pass !== $('accPass2').value) { err.textContent = 'Пароли не совпадают'; return; }
      err.textContent = ''; btn.disabled = true; btn.textContent = 'Секунду…';
      try { await (reg ? A.register : A.login)($('accLogin').value, pass); UI.accReg = null; friendsSync(); toast('Вы вошли как ' + A.me().login); if (UI.screen === 'account') { if (UI.duel) go('back'); else renderAccount(); } } catch (x) {
        if (btn.isConnected) { err.textContent = x.message; err.scrollIntoView({ block: 'center' }); btn.disabled = false; btn.textContent = text; } else console.error(x);
      }
    };
  }
  function bindAccount() {
    const A = FC.Account;
    A.onchange = () => {
      friendsSync(); duelLobbyCard();
      if (UI.screen === 'account' && A.me()) renderAccount();
      if (UI.screen === 'review' && UI.match?.done && $('reviewRating')) $('reviewRating').innerHTML = ratingHtml(UI.match.done.entry, UI.match);
      if (UI.screen === 'matches') renderMatches();
      if (UI.screen === 'menu') renderMenu();
    };
    A.onexpire = () => toast('Войдите в аккаунт снова: вход устарел');
    A.sync();
  }

  // ---- экран «Друзья»
  const friendLink = () => (location.protocol === 'file:' ? PUBLIC_URL : location.origin + location.pathname) + '#friend=' + FC.Profile.cur().uid;
  async function copyFrom(input, button) {
    try { await navigator.clipboard.writeText(input.value); } catch (e) { input.focus(); input.select(); if (!document.execCommand('copy')) { toast('Скопируйте выделенную ссылку вручную'); return; } }
    if (button.isConnected) button.textContent = 'Скопировано ✓';
  }
  function renderFriends() {
    const F = FC.Friends, me = F.card();
    if (UI.friendAsk === me.uid) { UI.friendAsk = null; toast('Это ваша собственная ссылка: отправьте её другу'); }
    const known = UI.friendAsk && F.get(UI.friendAsk);
    if (known && known.friend) UI.friendAsk = null;
    $('friendsBody').innerHTML = `
      ${UI.friendAsk ? `<div class="duel-status friend-offer"><span>Добавить игрока${known ? ' ' + esc(known.name) : ''} по ссылке в друзья?</span><button class="primary" id="frYes">Добавить</button><button id="frNo">Нет</button></div>` : ''}
      <div class="setup-sec"><h3>Ваше имя для друзей</h3><div class="form-row duel-row"><input type="text" id="frName" maxlength="24" value="${esc(me.name)}" aria-label="Ваше имя для друзей"><span class="badge">🤝 Эло ${me.elo}</span></div></div>
      <div class="setup-sec"><h3>Ваша ссылка для друзей</h3><div class="form-row duel-row"><input type="text" id="frLink" readonly value="${esc(friendLink())}" aria-label="Ваша ссылка для друзей"><button class="primary" id="frCopy">Скопировать</button></div></div>
      <div class="setup-sec"><h3>Добавить друга</h3><div class="form-row duel-row"><input type="text" id="frPaste" placeholder="Вставьте ссылку друга" autocomplete="off" aria-label="Ссылка друга"><button id="frAdd">Добавить</button></div></div>
      <div class="setup-sec"><h3>Список</h3><div id="friendsList"></div></div>
      <p class="note">Друзья и история матчей хранятся в этом браузере: у сайта и у копии на компьютере они свои. Эло с аккаунтом одно везде. Статус виден, когда игра открыта у обоих.</p>`;
    $('frName').onchange = (e) => { FC.Profile.settings().duelName = FC.Duel.cleanName(e.target.value); FC.Profile.save(); F.refresh(); };
    $('frCopy').onclick = () => copyFrom($('frLink'), $('frCopy'));
    const add = (u) => { F.add(u); toast(F.hub ? 'Друг добавлен. Отправляем заявку.' : 'Друг добавлен. Включите видимость для друзей в настройках.'); renderFriends(); };
    const paste = () => { const u = F.uidFrom($('frPaste').value); if (!u) toast('Это не похоже на ссылку друга'); else if (u === me.uid) toast('Это ваша собственная ссылка'); else add(u); };
    $('frAdd').onclick = paste; $('frPaste').onkeydown = (e) => { if (e.key === 'Enter') paste(); };
    if (UI.friendAsk) { $('frYes').onclick = () => { const u = UI.friendAsk; UI.friendAsk = null; add(u); }; $('frNo').onclick = () => { UI.friendAsk = null; renderFriends(); }; }
    paintFriends(); F.refresh();
  }
  function paintFriends() {
    const el = $('friendsList'), F = FC.Friends; if (!el) return;
    el.innerHTML = FC.Views.friends();
    const on = (k, fn) => el.querySelectorAll('[data-' + k + ']').forEach((b) => (b.onclick = () => fn(b.getAttribute('data-' + k))));
    on('fadd', (u) => { F.add(u); paintFriends(); });
    on('fno', (u) => { F.remove(u); paintFriends(); });
    on('fdel', (u) => { if (confirm('Удалить из друзей: ' + F.get(u).name + '?')) { F.remove(u); paintFriends(); } });
    on('fcall', (u) => { UI.inviteTo = u; go('duel'); });
    on('fwatch', (u) => FC.Social.watch(u, (F.get(u) || {}).name));
  }

  // ---- входящее приглашение поверх любого экрана
  function paintInvite(inv) {
    if (inv) UI.notice('invite', inv.name + ' зовёт на матч');
    else clearNotice('invite');
    const el = $('invite'); el.classList.toggle('hidden', !inv); if (!inv) { el.innerHTML = ''; return; }
    el.innerHTML = `<div><b>🤝 ${esc(inv.name)} (Эло ${inv.elo}) зовёт на матч</b><small>${esc(inv.text)}</small></div><button class="primary" id="invYes">Играть</button><button id="invNo">Не сейчас</button>`;
    $('invYes').onclick = () => {
      if (UI.match && !UI.match.over && !UI.match.puzzle && !UI.match.lesson && !UI.match.duel && UI.screen !== 'menu' && !confirm('Текущий матч с ИИ не засчитается. Перейти к матчу с другом?')) return;
      $('mlModal')?.querySelector('.ml-close')?.click();
      inv.answer(true); paintInvite(null); UI.backStack = []; duelJoin(inv.room);
    };
    $('invNo').onclick = () => { inv.answer(false); paintInvite(null); };
    FC.Sound.whistle(1);
  }
  function friendsSync() { if (FC.Profile.settings().online !== false) FC.Friends.start(); else FC.Friends.stop(); friendsPaint(); }
  function friendsPaint() {
    if (!FC.Friends.invite && !$('invite').classList.contains('hidden')) paintInvite(null);
    if (UI.screen === 'friends') paintFriends(); else if (UI.screen === 'menu') renderMenu(); else if (UI.screen === 'duel') paintInvites();
  }
  function bindFriends() {
    const F = FC.Friends;
    F.isBusy = () => { const d = UI.duel; return !!d && !d.left && (d.phase === 'match' ? !!UI.match && !UI.match.over : d.phase === 'lobby' && (d.role === 'guest' || !!d.foe)); };
    F.onchange = friendsPaint; F.oninvite = paintInvite;
    F.onrequest = requestNotice;
    const resume = () => {
      if (document.hidden) return;
      for (const key of notices.keys()) clearNotice(key);
      F.retryRequests();
    };
    window.addEventListener('focus', resume);
    document.addEventListener('visibilitychange', resume);
    setInterval(() => { if (!document.hidden && UI.screen !== 'friends') F.retryRequests(); }, 45000);
    setInterval(() => { if (!document.hidden && (UI.screen === 'friends' || (UI.screen === 'duel' && UI.duel && !UI.duel.foe))) F.refresh(); }, 20000);
    // Вторая вкладка с игрой пишет в тот же профиль: берём свежие данные, чтобы не затереть их старыми.
    window.addEventListener('storage', (e) => { if ((e.key === 'matchlab.v2' || e.key === 'shahigol.v1') && e.newValue) { FC.Profile.load(); applyTheme(); friendsSync(); if (UI.screen === 'matches') renderMatches(); } });
    friendsSync();
  }

})(typeof window !== 'undefined' ? window : globalThis);

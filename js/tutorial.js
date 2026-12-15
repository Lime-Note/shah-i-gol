/* MatchLab — обучение: шесть коротких уроков на готовых позициях.
   Каждый урок — один ход: подсказка, цель на поле, проверка вашего приказа и разбор того, что вышло. */
(function (G) {
  'use strict';
  const FC = G.FC, T = FC.Tutorial = {};
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const BASE = { mode: '5v5', rules: 'fifa', level: 'pawn', formation: 'Ромб 1-2-1', oppFormation: 'Квадрат 2-2' };

  // Позиции: 10 игроков [x, y]. 0–4 — ваша команда (0 — вратарь), 5–9 — соперник (5 — вратарь).
  // Поле 40×24 м, вы атакуете вправо. user — ваш игрок, owner — у кого мяч.
  T.STEPS = [
    {
      id: 'move', title: 'Бег без мяча', user: 2, owner: 1,
      players: [[1.5, 12], [10, 10], [14, 16], [18, 6], [22, 12], [38.5, 12], [31, 8], [31, 16], [34, 10], [34, 15]],
      goal: { kind: 'move', x: 16.5, y: 13.5, r: 1.3 },
      script: { 3: { tx: 20, ty: 7 }, 4: { tx: 24, ty: 11 }, 6: { tx: 29, ty: 9 }, 7: { tx: 29, ty: 15 }, 8: { tx: 32.5, ty: 11 }, 9: { tx: 32.5, ty: 14 } },
      text: 'Ваш игрок — в жёлтом кольце. Потяните от него стрелку в зелёный круг и нажмите «Сделать ход».',
      tip: 'Пунктирный круг вокруг игрока — сколько он пробежит за ход. Короткий забег заканчивается раньше длинного.',
      done: 'Все игроки ходят одновременно — ваши, партнёры и соперники. Приказ отдаётся заранее, как в шахматах, только ходы делаются в одну и ту же секунду.'
    },
    {
      id: 'pass', title: 'Пас', user: 2, owner: 2,
      players: [[1.5, 12], [8, 8], [14, 12], [16, 18], [22, 10], [38.5, 12], [31, 7], [31, 17], [34, 11], [35, 15]],
      goal: { kind: 'pass', to: 4 },
      script: { 3: { tx: 18, ty: 17 }, 6: { tx: 29.5, ty: 8 }, 7: { tx: 29.5, ty: 16 }, 8: { tx: 32, ty: 11 }, 9: { tx: 33, ty: 14 } },
      text: 'Мяч у вас. Кликните по партнёру с зелёным кольцом и выберите «Пас низом».',
      tip: 'Красное пятно у цели — разброс паса: чем дальше пас, тем оно больше. Линию паса может перехватить любой соперник рядом с ней.',
      done: 'Пас низом — самый точный. Навесы перелетают через защитников, но их труднее принять.'
    },
    {
      id: 'dribble', title: 'Ведение', user: 2, owner: 2,
      players: [[1.5, 12], [8, 8], [16, 12], [14, 18], [24, 6], [38.5, 12], [31, 7], [31, 17], [34, 11], [35, 15]],
      goal: { kind: 'dribble', x: 18.4, y: 11, r: 1 },
      script: { 4: { tx: 26, ty: 7 }, 6: { tx: 29, ty: 8 }, 7: { tx: 29, ty: 16 }, 8: { tx: 32, ty: 11 } },
      text: 'Протяните стрелку от игрока с мячом в зелёный круг — он поведёт мяч.',
      tip: 'С мячом бегут медленнее, поэтому круг меньше. Финты из списка «Дриблинг» помогают пройти защитника, но у каждого есть перезарядка.',
      done: 'Защитник, который успеет к вам на пути, отберёт мяч. Ведите туда, где соперник не достанет.'
    },
    {
      id: 'shot', title: 'Удар', user: 4, owner: 4,
      players: [[1.5, 12], [12, 8], [16, 16], [20, 6], [34, 13.5], [38.6, 13.3], [26, 8], [26, 17], [22, 11], [21, 15]],
      goal: { kind: 'shot', y0: 10.3, y1: 11.6 }, seed: 7001,
      script: { 6: { tx: 29, ty: 9 }, 7: { tx: 29, ty: 16 }, 3: { tx: 24, ty: 7 } },
      text: 'Вратарь прикрыл ближний угол. Нажмите «⚽ Удар», выберите «На точность» и кликните в дальний угол — у зелёной отметки.',
      tip: 'Оранжевый конус — разброс удара, подпись — шанс попасть в створ. Бейте туда, куда вратарь не успеет дотянуться.',
      done: 'Удар — единственное действие, где решает кубик: вы видите шансы заранее, а исход выпадает при ходе.'
    },
    {
      id: 'carry', title: 'Ведение, потом пас', user: 2, owner: 2,
      players: [[1.5, 12], [12, 6], [20, 12], [16, 18], [30, 12], [38.5, 12], [25.5, 10.8], [29, 4.5], [33, 18.5], [36, 9]],
      goal: { kind: 'carryPass', to: 4, x: 20.4, y: 13.6, r: 0.55, tol: 0.15 },
      script: {},
      text: 'Защитник перекрыл линию паса. Сначала протяните стрелку ведения в зелёный круг, потом кликните по партнёру и выберите «Пас низом».',
      tip: 'Пас уйдёт из конца стрелки, когда игрок туда добежит. Отойдя в сторону, вы открываете линию — но соперники за это время тоже смещаются.',
      done: 'То же работает с ударом: стрелка ведения, потом «Удар». Кнопка «↗ Сначала ведение» включает и выключает шаг перед пасом.'
    },
    {
      id: 'poke', title: 'Отбор', user: 1, owner: 8,
      players: [[1.5, 12], [19.4, 12], [13, 17], [14, 7], [24, 18], [38.5, 12], [30, 8], [30, 16], [23.4, 12], [27, 5]],
      goal: { kind: 'poke', x: 21.5, y: 12.5, r: 0.6, tol: 0.05 },
      script: { 8: { tx: 20.6, ty: 12.6, ball: { kind: 'dribble', dtype: 'carry', tx: 20.6, ty: 12.6 } } },
      show: 8,
      text: 'Мяч у соперника, красная стрелка — куда он поведёт. Нажмите «🦵 Отбор» и потяните стрелку ему навстречу, в зелёный круг.',
      tip: 'В конце стрелки появится короткая жёлтая линия. Если владелец мяча пересечёт её после того, как вы добежали, — мяч отлетит, даже если он финтит.',
      done: 'После отбора приём перезаряжается два хода. Ещё есть подкат (дальше, но игрок падает) и «второй этаж» — для борьбы за навесы.'
    }
  ];

  // ------------------------------------------------------------ позиция урока
  T.load = function (k) {
    const s = T.STEPS[k];
    const m = FC.Engine.createMatch(Object.assign({}, BASE, { userSlot: s.user, control: 'single', turns: 40, seed: 7100 + k }));
    s.players.forEach((q, i) => { const p = m.players[i]; p.x = q[0]; p.y = q[1]; p.down = 0; p.cd = {}; });
    const o = m.players[s.owner];
    m.ball = { owner: s.owner, x: o.x, y: o.y };
    m.restart = null; m.pendingReturn = null;
    m.score = [0, 0]; m.turn = 6; m.maxTurns = m.turn + 1;
    // арсенал — как у «Пешки» (меньше кнопок), но соперник играет в полную силу: уроки показывают настоящую механику
    m.skill = [0, 1].map(() => ({ pass: 1, intercept: 1, tackle: 1, gk: 1, shot: 1 }));
    m.lesson = { k, id: s.id };
    if (s.seed) m.seed = s.seed;
    // все, кроме вас, действуют по сценарию урока — так результат зависит только от вашего хода
    m.script = {};
    m.players.forEach((p, i) => { if (i !== m.userIdx) m.script[i] = (s.script && s.script[i]) || {}; });
    return m;
  };

  // ------------------------------------------------------------ проверка приказа
  const near = (x, y, g) => x != null && Math.hypot(x - g.x, y - g.y) <= g.r + (g.tol != null ? g.tol : 0.35);
  const G2 = (s) => s.goal;
  T.check = function (UI) {
    const m = UI.match, s = m && m.lesson && T.STEPS[m.lesson.k];
    if (!s) return { ok: true };
    const pl = UI.plan || {}, b = pl.ball, g = s.goal, num = (i) => '№' + m.players[i].num;
    if (g.kind === 'move') {
      if (pl.move && near(pl.move.tx, pl.move.ty, g)) return { ok: true };
      return { ok: false, msg: pl.move ? 'Чуть-чуть мимо: конец стрелки должен быть в зелёном круге' : 'Потяните стрелку от своего игрока в зелёный круг' };
    }
    if (g.kind === 'pass') {
      if (b && b.kind === 'pass' && b.to === g.to) return { ok: true };
      return { ok: false, msg: 'Кликните по партнёру ' + num(g.to) + ' (зелёное кольцо) и выберите «Пас низом»' };
    }
    if (g.kind === 'dribble') {
      if (b && b.kind === 'dribble' && near(b.tx, b.ty, g)) return { ok: true };
      return { ok: false, msg: b && b.kind === 'dribble' ? 'Конец стрелки должен быть в зелёном круге' : 'Потяните стрелку от игрока с мячом в зелёный круг' };
    }
    if (g.kind === 'shot') {
      if (b && b.kind === 'shot' && (g.y0 == null || (b.aimY >= g.y0 && b.aimY <= g.y1))) return { ok: true };
      return { ok: false, msg: b && b.kind === 'shot' ? 'Цельтесь в дальний угол — у зелёной отметки, подальше от вратаря' : 'Нажмите «⚽ Удар», выберите удар и кликните в дальний угол ворот' };
    }
    if (g.kind === 'carryPass') {
      if (b && b.kind === 'pass' && b.mx != null && b.to === g.to && near(b.mx, b.my, g)) return { ok: true };
      if (b && b.kind === 'pass' && b.mx != null) return { ok: false, msg: b.to !== g.to ? 'Пас — партнёру ' + num(g.to) + ' с зелёным кольцом' : 'Конец стрелки ведения — в зелёный круг: отойдите с мячом подальше от защитника' };
      if (b && b.kind === 'pass') return { ok: false, msg: 'Пас уйдёт с места. Нажмите «↗ Сначала ведение» или сначала нарисуйте стрелку ведения, потом пас' };
      return { ok: false, msg: 'Сначала стрелка ведения в зелёный круг, потом клик по партнёру ' + num(g.to) };
    }
    if (g.kind === 'poke') {
      if (pl.poke && pl.move && near(pl.move.tx, pl.move.ty, G2(s))) return { ok: true };
      if (pl.poke && pl.move) return { ok: false, msg: 'Конец стрелки — в зелёный круг, прямо на пути соперника' };
      return { ok: false, msg: pl.poke ? 'Теперь потяните стрелку навстречу сопернику — в зелёный круг' : 'Нажмите «🦵 Отбор» в панели действий, затем потяните стрелку' };
    }
    return { ok: true };
  };

  // ------------------------------------------------------------ подсказки на поле
  T.draw = function (R, m, now) {
    const s = m.lesson && T.STEPS[m.lesson.k];
    if (!s || !R || !R.ctx) return;
    const g = R.ctx, k = 0.5 + 0.5 * Math.sin((now || 0) / 260), G2 = s.goal;
    g.save();
    const ring = (x, y, r, col, fill) => {
      g.beginPath(); g.arc(R.X(x), R.Y(y), r, 0, Math.PI * 2);
      if (fill) { g.fillStyle = fill; g.fill(); }
      g.lineWidth = 3; g.strokeStyle = col; g.setLineDash([6, 5]); g.lineDashOffset = -(now || 0) / 40; g.stroke(); g.setLineDash([]);
    };
    const green = 'rgba(204,248,117,' + (0.65 + 0.35 * k) + ')';
    if (G2.x != null) ring(G2.x, G2.y, G2.r * R.s, green, 'rgba(204,248,117,' + (0.18 + 0.12 * k) + ')');
    if (G2.to != null) { const p = m.players[G2.to]; ring(p.x, p.y, R.pr + 7 + 3 * k, green); }
    if (G2.kind === 'poke' && m.ball.owner >= 0) { const p = m.players[m.ball.owner]; ring(p.x, p.y, R.pr + 7 + 3 * k, 'rgba(255,110,90,' + (0.6 + 0.4 * k) + ')'); }
    // замысел соперника: красная стрелка его ведения
    const sh = s.show != null && s.script && s.script[s.show];
    if (sh && sh.tx != null && R.arrow) { const p = m.players[s.show]; R.arrow(p.x, p.y, sh.tx, sh.ty, 'rgba(230,70,50,0.9)', { wavy: true, width: 3, trimStart: R.pr + 2 }); }
    if (G2.kind === 'shot') {
      const gx = m.userTeam === 0 ? m.m.L : 0, gw = m.m.goalW;
      g.lineWidth = 6; g.strokeStyle = green; g.lineCap = 'round';
      const y0 = G2.y0 != null ? G2.y0 : m.m.W / 2 - gw / 2, y1 = G2.y1 != null ? G2.y1 : m.m.W / 2 + gw / 2;
      g.beginPath(); g.moveTo(R.X(gx), R.Y(y0)); g.lineTo(R.X(gx), R.Y(y1)); g.stroke();
    }
    g.restore();
  };

  // ------------------------------------------------------------ карточка урока в панели
  T.card = function (lesson) {
    const s = T.STEPS[lesson.k], n = T.STEPS.length;
    const dots = T.STEPS.map((x, i) => `<i class="${i < lesson.k ? 'done' : i === lesson.k ? 'on' : ''}"></i>`).join('');
    return `<div class="tut-card"><div class="tut-top"><b>Урок ${lesson.k + 1} из ${n} · ${esc(s.title)}</b><span class="tut-dots">${dots}</span></div>
      <p class="tut-text">${esc(s.text)}</p><p class="tut-tip">${esc(s.tip)}</p></div>`;
  };

  // Что вышло после хода — коротко, по событиям хода и тому, у кого мяч.
  function outcome(UI, s) {
    const m = UI.match, ev = (UI.lastTurn && UI.lastTurn.events) || [], has = (re) => ev.some((e) => re.test(e.text));
    const ours = m.ball.owner >= 0 && m.players[m.ball.owner].team === m.userTeam;
    switch (s.goal.kind) {
      case 'move': return 'Игрок на месте.';
      case 'pass': return ours ? 'Пас дошёл до партнёра.' : 'Пас перехватили — так бывает, когда соперник успевает к линии паса.';
      case 'dribble': return ours ? 'Мяч остался у вас.' : 'Мяч отобрали — защитник успел на ваш путь.';
      case 'shot': return has(/^ГОЛ/) ? 'Гол!' : has(/Сейв|вратарь/i) ? 'Вратарь взял. Шанс был виден по конусу — попробуйте в другой угол.' : 'Мимо — разброс удара. Попробуйте ещё раз.';
      case 'carryPass': return ours ? 'После ведения линия открылась, и пас прошёл.' : 'Пас не прошёл: защитник успел сместиться. Попробуйте отвести мяч дальше в сторону.';
      case 'poke': return ours || has(/Отбор/) ? 'Мяч выбит!' : 'Соперник обошёл линию. Линия срабатывает, только если он пересечёт её после того, как вы добежали.';
      default: return '';
    }
  }

  // ------------------------------------------------------------ ход урока закончен
  T.after = function (UI) {
    const m = UI.match, k = m.lesson.k, s = T.STEPS[k], last = k === T.STEPS.length - 1;
    const $ = (id) => document.getElementById(id);
    UI.state = 'puzzleDone';
    T.progress(k + 1);
    if (last) T.markDone();
    $('sitcard').innerHTML = `<div class="tut-card tut-ok"><div class="tut-top"><b>✓ ${esc(s.title)}</b><span>урок ${k + 1} из ${T.STEPS.length}</span></div>
      <p class="tut-text"><b>${esc(outcome(UI, s))}</b></p><p class="tut-tip">${esc(s.done)}</p></div>`;
    $('actions').innerHTML = last
      ? `<div class="tut-final"><b>Основы пройдены</b><p>Дальше — матч с ИИ уровня «Пешка»: у вас будут только базовые пасы и удары. Новые приёмы открываются с уровнем соперника: «Ладья», «Ферзь», «Оракул».</p></div>
         <button id="tutPlay" class="primary" style="width:100%">Сыграть матч с «Пешкой»</button>
         <div class="act-row" style="margin-top:8px"><button id="tutAgain">Ещё раз этот урок</button><button id="tutMenu">В меню</button></div>`
      : `<button id="tutNext" class="primary" style="width:100%">Дальше: ${esc(T.STEPS[k + 1].title)} → <kbd>Enter</kbd></button>
         <div class="act-row" style="margin-top:8px"><button id="tutAgain">Ещё раз</button><button id="tutView">Позиция до хода</button><button id="tutMenu">Выйти</button></div>`;
    $('hintbar').innerHTML = last ? '<span>Обучение пройдено</span>' : '<span><kbd>Enter</kbd> — следующий урок</span><span><kbd>H</kbd> — позиция до хода</span>';
    const bind = (id, f) => { const b = $(id); if (b) b.onclick = f; };
    bind('tutNext', () => T.start(k + 1));
    bind('tutAgain', () => T.start(k));
    bind('tutView', () => UI.toggleView && UI.toggleView());
    bind('tutMenu', () => UI.toMenu());
    bind('tutPlay', () => UI.startMatch({ mode: '5v5', rules: 'fifa', level: 'pawn', control: 'single', length: 'short', formation: 'Ромб 1-2-1', idle: 'auto' }));
    T.enter = last ? null : () => T.start(k + 1);
    T.result = { k, html: `<b>✓ ${esc(s.title)}: ${esc(outcome(UI, s))}</b><p>${esc(s.done)}</p>` };
    T.banner(UI);
    if (UI.syncMobile) UI.syncMobile();
  };
  // Подсказка урока под полем — там, где боковая панель спрятана (телефон, узкое окно).
  T.banner = function (UI) {
    const el = document.getElementById('tutBanner'); if (!el) return;
    const m = UI.match, s = m && m.lesson && T.STEPS[m.lesson.k];
    if (!s) { el.classList.add('hidden'); el.innerHTML = ''; return; }
    const done = UI.state === 'puzzleDone' && T.result && T.result.k === m.lesson.k;
    el.classList.remove('hidden'); el.classList.toggle('ok', done);
    el.innerHTML = done ? T.result.html : `<b>Урок ${m.lesson.k + 1} из ${T.STEPS.length} · ${esc(s.title)}</b><p>${esc(s.text)}</p>`;
    el.onclick = () => el.classList.toggle('min');
  };

  T.start = function (k) {
    k = Math.max(0, Math.min(T.STEPS.length - 1, k | 0));
    T.enter = null; T.result = null;
    FC.UI.startLesson(T.load(k), `<span class="badge">Обучение</span><span class="badge">Урок ${k + 1} из ${T.STEPS.length}</span>`);
  };
  // сколько уроков пройдено — чтобы карточка в меню продолжала с нужного места
  T.progress = (n) => { try { const p = FC.Profile.cur(); if ((p.tutStep || 0) < n) { p.tutStep = n; FC.Profile.save(); } } catch (e) { /* без профиля */ } };
  T.isDone = () => { try { return !!FC.Profile.cur().tutorial; } catch (e) { return false; } };
  T.markDone = () => { try { const p = FC.Profile.cur(); if (!p.tutorial) { p.tutorial = Date.now(); FC.Profile.save(); } } catch (e) { /* без профиля — не страшно */ } };
})(typeof window !== 'undefined' ? window : globalThis);

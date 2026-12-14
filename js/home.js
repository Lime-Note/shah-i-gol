/* MatchLab — главное меню: карточки «Обучение» и «Задача дня», лента «Что нового», подвал
   и плавное появление кнопок. Разметка меню — в index.html, оформление — css/look.css. */
(function (G) {
  'use strict';
  const FC = G.FC, H = FC.Home = {};
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  H.BUILD = '15.12.2026';

  // ------------------------------------------------------------ что нового (новое — сверху)
  FC.NEWS = [
    { d: '2026-12-15', t: 'Обучение за шесть ходов', s: 'Бег, пас, ведение, удар, ведение с пасом и отбор — по одному ходу на готовой позиции. Соперники в уроках делают одно и то же, так что исход зависит только от вас.' },
    { d: '2026-12-15', t: 'Задача дня', s: 'Одна задача в день — одна и та же для всех. Засчитывается первая попытка, серия растёт, если заходить каждый день.' },
    { d: '2026-12-15', t: 'Ведение, потом пас', s: 'Игрок с мячом может сначала сместиться и только потом отдать пас: так открывают перекрытую линию. Кнопка «↗ Сначала ведение» в меню паса.' },
    { d: '2026-12-15', t: 'Линия отбора и второй этаж', s: 'Отбор оставляет короткую линию: владелец мяча пересёк её после вашего прихода — мяч выбит. Навесы можно оспорить в воздухе.' },
    { d: '2026-12-15', t: 'Скорость зависит от дистанции', s: 'Короткий забег заканчивается раньше длинного. Кто ближе к мячу, тот и успевает первым.' },
    { d: '2026-12-15', t: 'Партии топа и «жаркие» партии', s: 'Сохраняются партии сильнейших игроков и матчи, где было десять и больше гениальных ходов. Любую партию можно отправить ссылкой — кнопка «🔗 Ссылка» в повторе. Первые десять игроков получили звание «Основатель».' },
    { d: '2026-12-14', t: 'Живые анимации матча', s: 'Вратари тянутся, ловят и отбивают в момент касания; ведение, полёт мяча и отборы анимированы и в повторах.' },
    { d: '2026-12-14', t: 'Друзья и вызовы поверх меню', s: 'Заявки в друзья и приглашения на матч всплывают на любом экране и доходят даже при обрыве связи.' },
    { d: '2026-12-14', t: 'Гениальные ходы · 48 часов', s: 'Справа в меню — ходы игроков с оценкой «!!» за двое суток, с повтором прямо на поле.' },
    { d: '2026-12-14', t: 'Тренировочный матч', s: 'Подсказки, видимые планы соперника и отмена ходов без ограничений — в «Матче с ИИ».' }
  ];
  const NKEY = 'matchlab.newsSeen';
  const nid = (n) => n.d + '|' + n.t;
  const months = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
  const dShort = (d) => { const [, m, day] = d.split('-').map(Number); return day + ' ' + months[m - 1]; };
  // сколько новостей ещё не видели (0 — всё прочитано)
  H.unseen = function () {
    let seen = null; try { seen = localStorage.getItem(NKEY); } catch (e) { return 0; }
    const i = FC.NEWS.findIndex((n) => nid(n) === seen);
    return i < 0 ? FC.NEWS.length : i;
  };
  H.markSeen = function () { try { localStorage.setItem(NKEY, nid(FC.NEWS[0])); } catch (e) { /* хранилище недоступно */ } };

  // ------------------------------------------------------------ задача дня
  const pad = (n) => String(n).padStart(2, '0');
  const dayKey = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  H.today = () => dayKey(new Date());
  const yesterday = () => { const d = new Date(); d.setDate(d.getDate() - 1); return dayKey(d); };
  const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
  // одна задача на календарный день — у всех одинаковая
  H.dailyPuzzle = function () {
    const L = FC.PUZZLES || []; if (!L.length) return null;
    return L[hash('matchlab-daily:' + H.today()) % L.length];
  };
  H.daysWord = (n) => { const a = n % 10, b = n % 100; return a === 1 && b !== 11 ? 'день' : a >= 2 && a <= 4 && (b < 12 || b > 14) ? 'дня' : 'дней'; };
  const dailyOf = (p) => (p.daily && typeof p.daily === 'object' ? p.daily : (p.daily = { d: '', ok: false, streak: 0, best: 0, solved: 0 }));
  // Текущая серия: заходили сегодня или вчера — серия жива, иначе прервалась.
  H.daily = function () {
    let p; try { p = FC.Profile.cur(); } catch (e) { return null; }
    const d = dailyOf(p), t = H.today(), alive = d.d === t || d.d === yesterday();
    return { done: d.d === t, ok: d.d === t && d.ok, streak: alive ? d.streak : 0, best: d.best || 0, solved: d.solved || 0 };
  };
  // Первая попытка задачи дня: записать результат и продлить серию.
  H.dailyDone = function (solved) {
    let p; try { p = FC.Profile.cur(); } catch (e) { return null; }
    const d = dailyOf(p), t = H.today();
    if (d.d === t) return { fresh: false, streak: d.streak };
    d.streak = d.d === yesterday() ? (d.streak || 0) + 1 : 1;
    d.best = Math.max(d.best || 0, d.streak);
    d.d = t; d.ok = !!solved; if (solved) d.solved = (d.solved || 0) + 1;
    FC.Profile.save();
    return { fresh: true, streak: d.streak };
  };

  // ------------------------------------------------------------ карточки «Тренировки»
  function todayHtml() {
    const T = FC.Tutorial, n = T ? T.STEPS.length : 0;
    let p = null; try { p = FC.Profile.cur(); } catch (e) { /* без профиля */ }
    const tutDone = T && T.isDone(), step = Math.min(n, (p && p.tutStep) || 0);
    const fresh = p && !(+p.games) && !tutDone;
    let h = '';
    if (T && !tutDone) {
      const dots = T.STEPS.map((s, i) => `<i class="${i < step ? 'done' : ''}" title="${esc(s.title)}"></i>`).join('');
      h += `<button id="homeTut" class="tile today tut${fresh ? ' fresh' : ''}" data-ico="cap"><span><b>Обучение</b>
        <small>${step ? 'Пройдено ' + step + ' из ' + n : n + ' уроков · 3 минуты'}</small><span class="tc-dots">${dots}</span></span>
        <em class="tc-go" aria-hidden="true">→</em></button>`;
    }
    const pz = H.dailyPuzzle(), st = H.daily();
    if (pz && st) {
      const fire = st.streak ? `<span class="tc-streak" title="Серия: дней подряд с задачей дня. Рекорд: ${st.best}">🔥 ${st.streak}</span>` : '';
      const sub = st.done ? (st.ok ? 'Решена ✓ · новая завтра' : 'Не вышло · новая завтра') : 'Сложность ' + pz.rating + (st.streak ? '' : ' · начните серию');
      h += `<button id="homeDaily" class="tile today daily${st.done ? ' is-done' : ''}" data-ico="calendar" title="${esc(pz.theme)}"><span><b>Задача дня ${fire}</b>
        <small>${sub}</small></span><em class="tc-go" aria-hidden="true">→</em></button>`;
    }
    if (T && tutDone) h += `<button id="homeTut" class="tile today tut is-done" data-ico="cap"><span><b>Обучение</b><small>Пройдено ✓ · повторить уроки</small></span></button>`;
    return h;
  }

  function newsHtml() {
    const fresh = H.unseen();
    const items = FC.NEWS.slice(0, 2).map((n, i) => `<li class="${i < fresh ? 'new' : ''}"><time>${dShort(n.d)}</time><b>${esc(n.t)}</b><span>${esc(n.s)}</span></li>`).join('');
    return `<div class="hn-head"><b data-ico="news">Что нового${fresh ? ' <i class="dot" aria-label="есть новое"></i>' : ''}</b><button class="ghost" data-go="news">Все новости →</button></div><ul>${items}</ul>`;
  }

  // ------------------------------------------------------------ меню целиком
  H.render = function () {
    const today = $('homeToday'), news = $('homeNews'), foot = $('homeFoot');
    if (today) {
      today.innerHTML = todayHtml();
      const tut = $('homeTut'); if (tut) tut.onclick = () => { let p = null; try { p = FC.Profile.cur(); } catch (e) { /* */ } const n = FC.Tutorial.STEPS.length, k = FC.Tutorial.isDone() ? 0 : Math.min(n - 1, (p && p.tutStep) || 0); FC.Tutorial.start(k); };
      const dl = $('homeDaily'); if (dl) dl.onclick = () => { const pz = H.dailyPuzzle(); if (pz && FC.UI.startDaily) FC.UI.startDaily(pz); };
    }
    if (news) news.innerHTML = newsHtml();
    if (foot) { const b = $('homeBuild'), nl = $('homeNewsLink'); if (b) b.textContent = H.BUILD; if (nl) nl.classList.toggle('has-new', H.unseen() > 0); }
    // порядок появления: каждый блок — со своей задержкой
    let i = 0;
    document.querySelectorAll('#screen-menu .menu-card > .title, #screen-menu .menu-card > .menu-profile, #screen-menu .menu-buttons > *, #screen-menu .home-today > *, #screen-menu .home-grid > *, #screen-menu .home-side > *, #screen-menu .home-foot')
      .forEach((el) => el.style.setProperty('--i', String(i++)));
  };

  // ------------------------------------------------------------ экран «Что нового»
  H.renderNews = function (box) {
    if (!box) return;
    const fresh = H.unseen(), by = {};
    FC.NEWS.forEach((n, i) => { (by[n.d] = by[n.d] || []).push([n, i]); });
    box.innerHTML = Object.keys(by).map((d) => `<section class="news-day"><h3>${dShort(d)}</h3>${by[d].map(([n, i]) =>
      `<article class="news-item${i < fresh ? ' new' : ''}" style="--i:${i}"><b>${esc(n.t)}</b><p>${esc(n.s)}</p></article>`).join('')}</section>`).join('') +
      '<p class="note">Записи о больших изменениях. Мелкие правки баланса и исправления сюда не попадают.</p>';
    H.markSeen();
  };
})(typeof window !== 'undefined' ? window : globalThis);

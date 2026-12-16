/* MatchLab — разметка экранов «Разбор партии», «Мои матчи» и «Друзья». Только строки HTML, без обработчиков. */
(function (G) {
  'use strict';
  const FC = G.FC, A = FC.Analysis;
  const V = FC.Views = {};
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const dot = (cls) => { const c = cls && FC.CLASSES[cls]; return `<span class="cls-dot" style="background:${c ? c.color : '#9aa3ad'}" title="${c ? c.name : 'Без оценки'}">${c ? c.sym : '–'}</span>`; };
  const pct = (v) => (v == null ? '—' : A.fmt(v) + '%');
  const cost = (ev) => (ev.delta >= 0.95 ? 'цена ≈ целый гол' : ev.delta >= 0.002 ? 'цена ≈ ' + A.fmt(ev.delta * 100) + '% шанса гола' : '');
  V.delta = (e) => (e ? `<span class="${e.delta >= 0 ? 'delta-pos' : 'delta-neg'}">${e.delta > 0 ? '+' : e.delta < 0 ? '−' : '±'}${Math.abs(e.delta)}</span>` : '');
  V.date = (t) => new Date(t).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  V.result = (e) => (e.result === 1 ? (e.why === 'resign' ? 'Победа: соперник сдался' : ['flag','clock'].includes(e.why) ? 'Победа по времени' : 'Победа') : e.result === 0.5 ? (e.why === 'agreement' ? 'Ничья по соглашению' : 'Ничья') : e.result === 0 ? (e.why === 'resign' ? 'Поражение: вы сдались' : ['flag','clock'].includes(e.why) ? 'Поражение по времени' : 'Поражение') : 'Не доигран');
  V.score = (e) => (e.side === 1 ? e.score[1] + ' : ' + e.score[0] : e.score[0] + ' : ' + e.score[1]);
  const pill = (r) => `<span class="res-pill ${r === 1 ? 'w' : r === 0 ? 'l' : 'd'}">${r === 1 ? 'В' : r === 0.5 ? 'Н' : r === 0 ? 'П' : '–'}</span>`;

  // ------------------------------------------------------------ разбор партии
  // Строка со ссылкой на ход: клик открывает повтор на этом месте.
  const row = (x, side, minute, extra) => `<button class="km" data-rk="${x.k}" data-rs="${side}">${dot(x.ev.cls)}<span class="min">${minute}'</span><span><b>№${x.num}</b> ${esc(FC.ROLES[x.role].short)}: ${esc(x.ev.desc || '')}${extra ? `<small>${extra}</small>` : ''}</span></button>`;
  const better = (ev) => ((ev.text || []).find((t) => t.startsWith('Лучше:')) || '').replace(/ \(шанс «[^»]+» — 0%\)/, '').replace(/\.$/, '');
  const bars = (list, foe, key) => `<table class="an-bars"><tr><th></th><th>Вы</th>${foe ? '<th>Соперник</th>' : ''}</tr>${list.map((x) => {
    const y = foe && foe.find((z) => z[key] === x[key]);
    const cell = (v) => (v ? `<td><div class="bar"><i style="width:${v.acc}%"></i></div><b>${pct(v.acc)}</b><small>${v.n} реш. · ошибок ${v.err}</small></td>` : '<td><small>не было</small></td>');
    return `<tr><td>${esc(x.name)}</td>${cell(x)}${foe ? cell(y) : ''}</tr>`;
  }).join('')}</table>`;

  // o: { foeName, graph, progress: null | [готово, всего], moments }
  V.report = function (r, g, o) {
    const me = r.me, foe = r.foe, min = (k) => g.turnLog[k].before.minute;
    const wait = o.progress ? `<p class="duel-status" role="status">Разбираем ходы соперника: ${o.progress[0]} из ${o.progress[1]}…</p>` : '';
    const cls = FC.CLASS_ORDER.map((k) => `<tr><td>${dot(k)}</td><td>${FC.CLASSES[k].name}</td><td>${me.counts[k]}</td>${foe ? `<td>${foe.counts[k]}</td>` : ''}</tr>`).join('');
    const goals = r.goals.map((x) => `<div class="an-goal"><button class="km" data-rk="${x.k}" data-rs="me"><span>⚽</span><span class="min">${x.minute}'</span><span><b>${x.ours ? 'Ваш гол' : 'Гол соперника'}</b> · ${esc(x.text)}</span></button>${x.root ? `<p class="note">Что привело: ${min(x.root.k)}', ${x.ours ? 'соперник, ' : ''}№${x.root.num}, ${FC.CLASSES[x.root.ev.cls].name.toLowerCase()}. ${esc(x.root.ev.desc || '')}${cost(x.root.ev) ? ' (' + cost(x.root.ev) + ')' : ''}.</p>` : ''}</div>`).join('');
    const sw = r.swings.map((x) => `<button class="km" data-rk="${x.k}" data-rs="${x.blame ? x.who : 'me'}"><span class="${x.d > 0 ? 'delta-pos' : 'delta-neg'}">${x.d > 0 ? '▲' : '▼'}</span><span class="min">${x.minute}'</span><span><b>${x.d > 0 ? 'В вашу пользу' : 'В пользу соперника'}</b>: оценка ${sgn(x.from)} → ${sgn(x.to)}${x.goal >= 0 ? ', гол' : ''}${x.blame ? `<small>${x.who === 'me' ? 'Ваш' : 'Соперник,'} №${x.blame.num}: ${esc(x.blame.ev.desc || '')}, ${FC.CLASSES[x.blame.ev.cls].name.toLowerCase()}</small>` : ''}</span></button>`).join('');
    const errs = (s, side) => (s.costly.length ? s.costly.slice(0, 6).map((x) => row(x, side, min(x.k), [esc(better(x.ev)), cost(x.ev)].filter(Boolean).join(' · '))).join('') : '<p class="note">Серьёзных ошибок нет.</p>');
    const players = (s, side) => `<table class="lb an-pl"><tr><th>Игрок</th><th>Точность</th><th>Решений</th><th>Ошибок</th><th>Худший момент</th></tr>${s.players.map((p) => `<tr><td><b>№${p.num}</b> ${esc(FC.ROLES[p.role].short)}</td><td><b>${pct(p.acc)}</b></td><td>${p.n}</td><td>${p.err}</td><td>${p.worst ? `<button class="link" data-rk="${p.worst.k}" data-rs="${side}">${min(p.worst.k)}' ${FC.CLASSES[p.worst.cls].name.toLowerCase()}</button>` : '—'}</td></tr>`).join('')}</table>`;
    const h = (t) => `<h3 class="an-h">${t}</h3>`;
    return `${wait}
      <div class="stat-big"><div><b>${pct(me.acc)}</b><span>ваша точность</span></div>${foe ? `<div><b>${pct(foe.acc)}</b><span>${esc(o.foeName)}</span></div>` : ''}<div><b>${me.errors.length}</b><span>ваших ошибок и зевков</span></div>${foe ? `<div><b>${foe.errors.length}</b><span>ошибок соперника</span></div>` : ''}</div>
      ${o.graph}
      ${h('Над чем поработать')}<ul class="an-tips">${r.tips.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
      ${goals ? h('Голы') + '<div class="review-km">' + goals + '</div>' : ''}
      ${sw ? h('Переломные моменты') + '<div class="review-km">' + sw + '</div>' : ''}
      <div class="review-grid">
        <div>${h('Ваши самые дорогие ошибки')}<div class="review-km">${errs(me, 'me')}</div></div>
        <div>${foe ? h('Ошибки соперника') + '<div class="review-km">' + errs(foe, 'foe') + '</div>' : h('Лучшие ваши решения') + '<div class="review-km">' + best(me, min) + '</div>'}</div>
      </div>
      <div class="review-grid">
        <div>${h('По ситуациям')}${bars(me.sits, foe && foe.sits, 'sit')}${h('По отрезкам матча')}${bars(me.parts, foe && foe.parts, 'name')}</div>
        <div>${h('Оценки решений')}<table class="cls"><tr><td></td><td></td><td><b>Вы</b></td>${foe ? '<td><b>Соперник</b></td>' : ''}</tr>${cls}</table></div>
      </div>
      ${me.players.length > 1 ? h('Ваши игроки') + players(me, 'me') : ''}
      ${foe && foe.players.length > 1 ? `<details class="an-more"><summary>Игроки соперника</summary>${players(foe, 'foe')}</details>` : ''}`;
  };
  const sgn = (v) => (Math.abs(v) < 0.05 ? '0,0' : (v > 0 ? '+' : '−') + Math.abs(v).toFixed(1).replace('.', ','));
  V.sgn = sgn;
  const best = (s, min) => {
    const l = [].concat(...s.byTurn).filter((x) => ['brilliant', 'great'].includes(x.ev.cls)).slice(0, 6);
    return l.length ? l.map((x) => row(x, 'me', min(x.k), '')).join('') : '<p class="note">Блестящих и отличных решений в этой партии не было.</p>';
  };

  // ------------------------------------------------------------ мои матчи
  const KIND = { duel: '🤝 С другом', team: '📋 Тренер', single: '⚽ Один игрок' };
  const foeElo = (e) => (e.sides && e.sides[1 - e.side] && e.sides[1 - e.side].elo) || '';
  V.matches = function (list, tab, p, spark) {
    const shown = tab === 'duel' ? list.filter((e) => e.kind === 'duel') : list;
    const rows = shown.map((e) => `<div class="match-row">${pill(e.result)}
        <div class="mr-main"><b>${esc(e.foe)}</b>${foeElo(e) ? ` <span class="mr-foe">${foeElo(e)}</span>` : ''}<small>${KIND[e.kind] || ''} · ${FC.MODES[e.mode] ? FC.MODES[e.mode].title : ''} · ${V.date(e.t)}</small><small>${V.result(e)}${e.acc != null ? ' · точность ' + pct(e.acc) : ''}</small></div>
        <div class="mr-score">${V.score(e)}</div>
        <div class="mr-elo">${e.ratingState === 'wait' || e.ratingState === 'queued' ? '<small>Эло ожидается</small>' : e.elo ? V.delta(e.elo) + `<small>${e.elo.after}</small>` : '<small>без Эло</small>'}</div>
        <button data-open="${esc(e.id)}" ${e.rep ? '' : 'disabled title="Запись не сохранилась: хранятся последние ' + FC.Archive.keep + ' партий"'}>Разбор</button></div>`).join('');
    return `<div class="tabs"><button data-mtab="all" class="${tab === 'all' ? 'on' : ''}">Все</button><button data-mtab="duel" class="${tab === 'duel' ? 'on' : ''}">С друзьями</button></div>
      ${tab === 'duel' ? `<div class="stat-big"><div><b>${p.elo}</b><span>Единый рейтинг</span></div><div><b>${p.games}</b><span>рейтинговых матчей</span></div><div><b>${p.wins}/${p.draws}/${p.losses}</b><span>В/Н/П</span></div></div>${p.games ? spark : ''}` : ''}
      ${rows || '<p class="note">Здесь появятся сыгранные матчи: счёт, изменение Эло и разбор.</p>'}
      <p class="note">Счёт: сначала ваши голы. Хранятся последние ${FC.Profile.recentMax} матчей, разбор есть у последних ${FC.Archive.keep}.</p>`;
  };

  // ------------------------------------------------------------ друзья
  const LIVE = { on: ['ok', 'в игре'], busy: ['busy', 'играет матч'], off: ['', 'не в игре'], ask: ['', 'проверяем…'], unknown: ['', 'проверяем…'], version: ['busy', 'другая версия игры'] };
  V.live = (uid) => { const [c, t] = LIVE[FC.Friends.status(uid)] || LIVE.unknown; return `<span class="live ${c}">${t}</span>`; };
  V.friends = function () {
    const F = FC.Friends, list = F.list(), ask = F.requests();
    const h2h = (x) => (x.w + x.d + x.l ? `Личный счёт: ${x.w}–${x.l}${x.d ? ', ничьих ' + x.d : ''}` : 'Вы ещё не играли');
    const reqs = ask.map((x) => `<div class="match-row ask"><div class="mr-main"><b>${esc(x.name)}</b><small>Эло ${x.elo} · заявка в друзья</small></div><button class="primary" data-fadd="${x.uid}">Принять</button><button data-fno="${x.uid}">Отклонить</button></div>`).join('');
    const order = { on: 0, busy: 1 };
    const rows = list.sort((a, b) => (order[F.status(a.uid)] ?? 2) - (order[F.status(b.uid)] ?? 2) || b.elo - a.elo).map((x) => `<div class="match-row"><div class="mr-main"><b>${esc(x.name)}</b> ${V.live(x.uid)}<small>Эло ${x.elo} · ${h2h(x)}${x.mutual ? '' : ' · ждём, пока вас добавят в ответ'}</small></div><button class="primary" data-fcall="${x.uid}">Позвать</button><button data-fwatch="${x.uid}" title="Смотреть матч друга с задержкой 2 хода">👁 Смотреть</button><button class="ghost" data-fdel="${x.uid}" title="Удалить из друзей" aria-label="Удалить из друзей: ${esc(x.name)}">✕</button></div>`).join('');
    const net = { on: '', connect: 'Подключаемся к сети… Статусы появятся через несколько секунд.', taken: 'Игра открыта ещё в одной вкладке: приглашения приходят туда.', off: 'Вы скрыты: друзья не видят вас и не могут позвать. Включается в настройках.', no: 'Этот браузер не умеет соединяться напрямую.' }[F.state];
    return `${net ? `<p class="note" role="status">${net}</p>` : ''}${reqs}${rows || '<p class="note">Пока никого. Отправьте другу свою ссылку или добавьте его после матча.</p>'}`;
  };
})(typeof window !== 'undefined' ? window : globalThis);

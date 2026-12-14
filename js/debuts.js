/* MatchLab — дебюты: заранее заготовленное начало матча в один клик.
   Дебют — приказы на первые ходы с разыгрыша мяча в центре (до 4 фаз, как у комбинации).
   Хранится в настройках профиля, привязан к формату и расстановке. Записывается «как за белых»
   (атака слева направо, номера игроков — по порядку в команде), поэтому подходит и за чёрных. */
(function (G) {
  'use strict';
  const FC = G.FC;
  const D = FC.Debuts = { max: 24 };
  const X = { tx: 1, qx: 1, mx: 1, x: 1 }, Y = { ty: 1, qy: 1, my: 1, y: 1, aimY: 1 }, DXY = { dx: 1, dy: 1 }, IDX = { to: 1, passTo: 1, owner: 1 };

  const store = () => {
    const st = FC.Profile.settings();
    if (!Array.isArray(st.debuts)) st.debuts = [];
    return st.debuts;
  };
  const keyOf = (match) => (match.cfg ? match.cfg.mode + '|' + match.cfg.formation : '');
  const teamIdx = (match, t) => match.players.map((p, i) => i).filter((i) => match.players[i].team === t);

  // Разыгрыш в центре: в начале матча или после гола. own — мяч у вашей команды.
  D.atKickoff = (match) => !!(match && !match.over && match.restart && match.restart.type === 'kick' && match.cfg);
  D.ownKick = (match) => match.ball.owner >= 0 && match.players[match.ball.owner].team === match.userTeam;

  // Перевод приказов между «своими» координатами и записью дебюта (кадр белых, номера по порядку в команде).
  function convert(v, match, toRecord) {
    const m = match.m, flip = match.userTeam === 1, list = teamIdx(match, match.userTeam);
    const idx = (i) => (toRecord ? list.indexOf(i) : (i >= 0 && i < list.length ? list[i] : -1));
    const walk = (o) => {
      if (Array.isArray(o)) return o.map(walk);
      if (!o || typeof o !== 'object') return o;
      const r = {};
      for (const k of Object.keys(o)) {
        const val = o[k];
        if (typeof val === 'number' && X[k]) r[k] = flip ? m.L - val : val;
        else if (typeof val === 'number' && Y[k]) r[k] = flip ? m.W - val : val;
        else if (typeof val === 'number' && DXY[k]) r[k] = flip ? -val : val;
        else if (Number.isInteger(val) && IDX[k] && val >= 0) r[k] = idx(val);
        else r[k] = walk(val);
      }
      return r;
    };
    return walk(v);
  }
  function convertPhases(phases, match, toRecord) {
    const list = teamIdx(match, match.userTeam);
    return phases.map((ph) => {
      const orders = {};
      for (const k of Object.keys(ph.orders || {})) {
        const i = +k, j = toRecord ? list.indexOf(i) : list[i];
        if (j == null || j < 0) continue;
        orders[j] = convert(ph.orders[k], match, toRecord);
      }
      const owner = ph.owner >= 0 ? (toRecord ? list.indexOf(ph.owner) : (list[ph.owner] != null ? list[ph.owner] : -1)) : -1;
      return { owner, orders };
    });
  }

  // Дебюты для этого формата и расстановки, со своим или чужим мячом.
  D.list = (match) => (D.atKickoff(match) ? store().filter((d) => d.key === keyOf(match) && d.own === D.ownKick(match)) : []);
  D.save = function (match, name, phases) {
    if (!D.atKickoff(match) || !phases || !phases.length) return null;
    const all = store();
    const d = { id: 'd' + Date.now().toString(36), name: String(name || 'Дебют').slice(0, 32), key: keyOf(match), own: D.ownKick(match), phases: convertPhases(phases, match, true), t: Date.now() };
    all.push(d);
    while (all.length > D.max) all.shift();
    FC.Profile.save();
    return d;
  };
  D.update = function(match,id,name,phases) {
    const d=D.list(match).find(item=>item.id===id);
    if(!d||!name.trim()||!phases.length)return false;
    const updated=convertPhases(phases,match,true);
    d.name=name.trim().slice(0,32);
    d.phases=updated;
    FC.Profile.save();
    return true;
  };
  D.remove = function (id) {
    const all = store(), k = all.findIndex((d) => d.id === id);
    if (k >= 0) { all.splice(k, 1); FC.Profile.save(); }
  };
  // Все свои дебюты (для публикации в разделе «Дебюты»).
  D.all = () => store().slice();
  // Дебют из общего раздела: d — { name, mode, formation, login, data: { phases, own } } с сервера.
  // Берём только числа, строки и флаги — приказы потом всё равно проверяет движок.
  const plain = (v, depth) => {
    if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
    if (typeof v === 'string') return v.slice(0, 40);
    if (typeof v === 'boolean' || v == null) return v;
    if (depth > 5 || typeof v !== 'object') return null;
    if (Array.isArray(v)) return v.slice(0, 40).map((x) => plain(x, depth + 1));
    const o = {};
    for (const k of Object.keys(v).slice(0, 40)) if (/^[A-Za-z0-9_]{1,24}$/.test(k)) o[k] = plain(v[k], depth + 1);
    return o;
  };
  D.addShared = function (d) {
    if (!d || !FC.MODES[d.mode] || !FC.FORMATIONS[d.mode][d.formation] || !d.data || !Array.isArray(d.data.phases) || !d.data.phases.length) return null;
    const all = store();
    const x = { id: 'd' + Date.now().toString(36), name: String(d.name || 'Дебют').slice(0, 32), key: d.mode + '|' + d.formation, own: !!d.data.own, phases: plain(d.data.phases.slice(0, 4), 0), t: Date.now(), from: String(d.login || '').slice(0, 20) };
    all.push(x);
    while (all.length > D.max) all.shift();
    FC.Profile.save();
    return x;
  };
  // Фазы дебюта в координатах текущего матча (или null, если не подходит к позиции).
  D.phases = function (match, id) {
    const d = store().find((x) => x.id === id);
    if (!d || d.key !== keyOf(match) || d.own !== D.ownKick(match)) return null;
    const ph = convertPhases(d.phases, match, false);
    if (d.own && ph[0].owner !== match.ball.owner) return null;
    return ph;
  };
})(typeof window !== 'undefined' ? window : globalThis);

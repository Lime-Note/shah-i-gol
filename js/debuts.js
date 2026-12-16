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
  // sy — во сколько раз поле шире того, на котором записан дебют (поперечные координаты растягиваются вместе с расстановкой).
  function convert(v, match, toRecord, sy = 1) {
    const m = match.m, flip = match.userTeam === 1, list = teamIdx(match, match.userTeam);
    const idx = (i) => (toRecord ? list.indexOf(i) : (i >= 0 && i < list.length ? list[i] : -1));
    const walk = (o) => {
      if (Array.isArray(o)) return o.map(walk);
      if (!o || typeof o !== 'object') return o;
      const r = {};
      for (const k of Object.keys(o)) {
        const val = o[k];
        if ((k === 'type' || k === 'passType') && val === 'onetwo') { r[k] = 'ground'; continue; }
        if (typeof val === 'number' && X[k]) r[k] = flip ? m.L - val : val;
        else if (typeof val === 'number' && Y[k]) { const y = toRecord ? val : val * sy; r[k] = flip ? m.W - y : y; }
        else if (typeof val === 'number' && DXY[k]) { const d = !toRecord && k === 'dy' ? val * sy : val; r[k] = flip ? -d : d; }
        else if (Number.isInteger(val) && IDX[k] && val >= 0) r[k] = idx(val);
        else r[k] = walk(val);
      }
      return r;
    };
    return walk(v);
  }
  function convertPhases(phases, match, toRecord, sy) {
    const list = teamIdx(match, match.userTeam);
    return phases.map((ph) => {
      const orders = {};
      for (const k of Object.keys(ph.orders || {})) {
        const i = +k, j = toRecord ? list.indexOf(i) : list[i];
        if (j == null || j < 0) continue;
        orders[j] = convert(ph.orders[k], match, toRecord, sy);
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
    const d = { id: 'd' + Date.now().toString(36), name: String(name || 'Дебют').slice(0, 32), key: keyOf(match), own: D.ownKick(match), phases: convertPhases(phases, match, true), W: match.m.W, t: Date.now() };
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
    d.phases=updated; d.W=match.m.W;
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
    const x = { id: 'd' + Date.now().toString(36), name: String(d.name || 'Дебют').slice(0, 32), key: d.mode + '|' + d.formation, own: !!d.data.own, phases: plain(d.data.phases.slice(0, 4), 0), W: +d.data.W > 0 ? +d.data.W : undefined, t: Date.now(), from: String(d.login || '').slice(0, 20) };
    all.push(x);
    while (all.length > D.max) all.shift();
    FC.Profile.save();
    return x;
  };
  // ------------------------------------------------------------ базовые дебюты
  // Есть у всех с самого начала, подходят к любому формату и расстановке: приказы строятся
  // по позициям игроков на разыгрыше. Первый ход — по заготовке, дальше — сами.
  D.BASIC = [
    { id: 'b:back', own: true, name: 'Под контроль', desc: 'Откат в опорную зону. Два партнёра открываются по краям, разыгрывающий уводит за собой защитника.' },
    { id: 'b:wing', own: true, name: 'Треугольник', desc: 'Через опорного в одно касание на ближний фланг. Центральный нападающий открывается под обратный пас.' },
    { id: 'b:deep', own: true, name: 'Смена фланга', desc: 'Короткий пас в сторону и диагональ верхом в одно касание на противоположный край.' },
    { id: 'b:third', own: true, name: 'Третий лишний', desc: 'Три передачи низом. Через край и опорного на ход партнёру с другой стороны.' },
    { id: 'b:press', own: false, name: 'Прессинг с подстраховкой', desc: 'Ближний идёт на мяч, второй отрезает боковой пас, защитники прикрывают центр.' },
    { id: 'b:block', own: false, name: 'Компактный блок', desc: 'Все полевые отходят и сужаются к центру. Соперник разыгрывает мяч, но перед ним стена.' }
  ];
  D.basic = function (match) {
    if (!D.atKickoff(match)) return [];
    const own = D.ownKick(match), t = match.userTeam, dir = t === 0 ? 1 : -1, m = match.m, ps = match.players, M = FC.M;
    const field = teamIdx(match, t).filter((i) => !ps[i].gk), c = match.ball.owner;
    const R = m.moveR * 0.92, f = (i) => dir * ps[i].x, side = (i) => (ps[i].y >= m.W / 2 ? 1 : -1);
    const allowed = match.lvl.arsenal.recv;
    const order = (i, dx, dy, ball) => {
      const o = { move: { tx: M.clamp(ps[i].x + dir * dx, 0.6, m.L - 0.6), ty: M.clamp(ps[i].y + dy, 0.6, m.W - 0.6) }, ball: ball || null, slide: false, slideOut: false, dive: false, poke: false, air: false, dtype: 'carry', mode: 'idle', passTo: ball ? ball.to : -1, passType: ball ? ball.type : null, shotType: null, shotOpen: false, touched: true };
      const l = Math.hypot(o.move.tx - ps[i].x, o.move.ty - ps[i].y), lim = ball ? m.moveR * 0.68 : R;
      if (l > lim) { o.move.tx = ps[i].x + (o.move.tx - ps[i].x) * lim / l; o.move.ty = ps[i].y + (o.move.ty - ps[i].y) * lim / l; }
      return o;
    };
    const make = (b) => {
      const orders = {}, rest = field.filter((i) => i !== c).sort((a, z) => f(z) - f(a));
      if (!rest.length) return null;
      if (own) {
        if (rest.length < 3) return null;
        const mid=m.W/2, width=i=>Math.abs(ps[i].y-mid);
        const anchor=rest.slice().sort((i,j)=>width(i)-width(j)+.32*(f(i)-f(j)) || dir*(ps[j].y-ps[i].y))[0];
        const lanes=rest.filter(i=>i!==anchor);
        const wide=(sign,exclude)=>lanes.filter(i=>i!==exclude).sort((i,j)=>sign*(ps[j].y-ps[i].y)+.72*(f(j)-f(i)))[0];
        const left=wide(-dir), right=wide(dir,left);

        const near=f(left)>=f(right)?left:right, far=near===left?right:left;
        const switchPlay=b.id==='b:deep', triangle=b.id==='b:wing', third=b.id==='b:third';
        const first=triangle || b.id==='b:back' ? anchor : near;
        for(const i of rest) orders[i]=order(i,f(i)<f(anchor) ? .12*R : .38*R, (mid-ps[i].y)*.06);
        orders[anchor]=order(anchor,.19*R,(mid-ps[anchor].y)*.24);
        for(const i of [near,far]){
          const relay=i===first, launch=i===(triangle?near:far);
          orders[i]=order(i,R*(relay ? .24 : launch ? .91 : .64),side(i)*R*(switchPlay && m.L>80 ? -.45 : relay ? -.16 : .32));
        }
        orders[c]=order(c,.54*R,side(near)*R*(triangle ? -.37 : .34),{kind:'pass',type:'ground',to:first});
        const link=(i,to,type='onetouch')=>{
          if (!allowed.includes(type)) return false;
          const a=orders[i].move, z=orders[to].move;
          const range=FC.passRange(m,FC.PASS_TYPES[type==='onetouchHigh'?'firstLoft':'first']);
          if(Math.hypot(a.tx-z.tx,a.ty-z.ty)>range) return false;
          orders[i].recv={type,to};
          return true;
        };
        if (triangle && !link(anchor,near)) return null;
        if (switchPlay && !link(near,far,'onetouchHigh')) return null;
        if (third && !(link(near,anchor)&&link(anchor,far))) return null;
      } else if (b.id === 'b:press') {
        const dist=i=>Math.hypot(match.ball.x-ps[i].x,match.ball.y-ps[i].y);
        field.slice().sort((a,z)=>dist(a)-dist(z)).forEach((i,k)=>{
          if (!k) orders[i]=order(i,dir*(match.ball.x-ps[i].x),match.ball.y-ps[i].y);
          else if(k===1) orders[i]=order(i,.78*R,side(i)*.27*R);
          else orders[i]=order(i,.21*R,(m.W/2-ps[i].y)*.2);
        });
      } else if (b.id === 'b:block' && !own) {
        field.forEach((i) => { orders[i] = order(i, -R * 0.5, (m.W / 2 - ps[i].y) * 0.35); });
      } else return null;
      return [{ owner: own ? c : -1, orders }];
    };
    return D.BASIC.filter((b) => b.own === own).map((b) => { const ph = make(b); return ph && Object.assign({ base: true, phases: ph }, b); }).filter(Boolean);
  };
  // Фазы дебюта в координатах текущего матча (или null, если не подходит к позиции).
  D.phases = function (match, id) {
    if (String(id).startsWith('b:')) { const b = D.basic(match).find((x) => x.id === id); return b ? FC.Combos.copy(b.phases) : null; }
    const d = store().find((x) => x.id === id);
    if (!d || d.key !== keyOf(match) || d.own !== D.ownKick(match)) return null;
    const ph = convertPhases(d.phases, match, false, match.m.W / FC.fieldW(match.cfg.mode, d.W));
    if (d.own && ph[0].owner !== match.ball.owner) return null;
    return ph;
  };
})(typeof window !== 'undefined' ? window : globalThis);

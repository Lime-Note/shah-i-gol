/* MatchLab — друзья: код игрока, список, кто сейчас в игре, приглашения в матч.
   Список хранится в профиле этого браузера, а браузеры друзей спрашивают друг друга напрямую,
   пока игра открыта у обоих. Аккаунт (js/account.js) хранит на сервере только код игрока и Эло. */
(function (G) {
  'use strict';
  const FC = G.FC;
  const F = FC.Friends = { hub: null, state: 'off', live: {}, invite: null };
  const UID = /^[a-z0-9]{20}$/;
  F.isUid = (s) => typeof s === 'string' && UID.test(s);
  F.newUid = function () {
    const abc = 'abcdefghijkmnpqrstuvwxyz23456789', b = new Uint8Array(20);
    G.crypto.getRandomValues(b);
    return Array.from(b, (v) => abc[v % 32]).join('');
  };
  F.uidFrom = function (text) {
    const s = String(text || '').trim(), m = /[#&]friend=([a-z0-9]{20})(?![a-z0-9])/.exec(s) || /^([a-z0-9]{20})$/.exec(s);
    return m ? m[1] : null;
  };
  const elo = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(FC.M.clamp(v, 100, 4000)) : 1200);
  // Карточку присылает другой игрок, поэтому верим только формату.
  F.cleanCard = (c) => ({ uid: c && F.isUid(c.uid) ? c.uid : '', name: FC.Duel.cleanName(c && c.name), elo: elo(c && c.elo), avatar: FC.Social?.cleanAvatar(c?.avatar) || '', login: FC.Account.cleanLogin(c && c.login) });
  F.card = function (withAvatar = true) {
    const p = FC.Profile.cur();
    return { uid: p.uid, avatar: withAvatar ? FC.Social?.cleanAvatar(FC.Social.card(p).avatar) || '' : '', name: FC.Duel.cleanName(FC.Profile.settings().duelName || p.name), elo: elo(p.elo), login: FC.Account.me() ? FC.Account.me().login : '' };
  };

  // ------------------------------------------------------------ люди: друзья и те, с кем играли
  const book = () => { const p = FC.Profile.cur(); return p.people || (p.people = {}); };
  F.get = (uid) => (Object.prototype.hasOwnProperty.call(book(), uid) ? book()[uid] : null);
  F.list = () => Object.values(book()).filter((x) => x.friend).sort((a, b) => b.elo - a.elo);
  F.requests = () => Object.values(book()).filter((x) => x.asks && !x.friend);
  F.touch = function (card) {
    const c = F.cleanCard(card); if (!c.uid || c.uid === FC.Profile.cur().uid) return null;
    const b = book(), x = F.get(c.uid) || (b[c.uid] = { uid: c.uid, w: 0, d: 0, l: 0 });
    x.name = c.name; x.elo = c.elo; x.t = Date.now();
    const rest = Object.values(b).filter((y) => !y.friend).sort((p, q) => q.t - p.t);
    rest.slice(60).forEach((y) => delete b[y.uid]);
    return x;
  };
  F.add = function (uid, name) {
    if (!F.isUid(uid) || uid === FC.Profile.cur().uid) return null;
    const x = F.get(uid) || F.touch({ uid, name: name || 'Друг', elo: 1200 });
    x.friend = true; x.asks = false; x.off = false;
    FC.Profile.save(); F.start(); F.ping(uid);
    return x;
  };
  F.remove = function (uid) { const x = F.get(uid); if (x) { x.friend = false; x.asks = false; x.mutual = false; x.off = true; FC.Profile.save(); } };

  // ------------------------------------------------------------ связь
  const changed = () => { if (F.onchange) F.onchange(); };
  const mark = (uid, st) => { F.live[uid] = { st, t: Date.now() }; changed(); };
  F.status = (uid) => (F.live[uid] ? F.live[uid].st : 'unknown');
  F.start = function () {
    const uid = FC.Profile.cur().uid;
    if (FC.Profile.settings().online === false || (F.hub && F.uid === uid)) return;
    F.stop(); if (!FC.DuelNet.supported()) { F.state = 'no'; return; }
    F.uid = uid; F.state = 'connect';
    const hub = F.hub = FC.DuelNet.hub(uid, {
      status(s) {
        if (F.hub !== hub) return;
        F.state = s; changed();
        // кто ещё не знает, что мы добавили его в друзья, узнает при первой встрече
        if (s === 'on') F.retryRequests();
      },
      message(from, d, reply, link) { if (F.hub === hub) F.receive(from, d, reply, link); }
    });
  };
  F.stop = function () { const h = F.hub; F.hub = null; F.state = 'off'; F.live = {}; if (h) h.close(); };
  const hi = (uid) => { const x = F.get(uid); return { card: F.card(false), f: !!(x && x.friend), busy: !!(F.isBusy && F.isBusy()) }; };
  // Ответ адресата: from проверен сервером знакомств, а не взят из письма.
  const learn = function (from, d) {
    const x0 = F.get(from), known = !!x0;
    if (!known && !d.f) return null;
    const x = F.touch(Object.assign({}, d.card, { uid: from })); if (!x) return null;
    if (d.f && !x.friend && !x.off && !x.asks) { x.asks = true; if (F.onrequest) F.onrequest(x); }
    if (!d.f && x.asks) x.asks = false;
    x.mutual = !!d.f; FC.Profile.save();
    return x;
  };
  F.receive = function (from, d, reply, link) {
    if (d.v !== FC.DuelNet.version) { reply({ t: 'version' }); return; }
    const x = learn(from, d);
    if (d.t === 'hi') { reply(Object.assign({ t: 'here', v: FC.DuelNet.version }, hi(from))); if (x && x.friend) mark(from, d.busy ? 'busy' : 'on'); else changed(); return; }
    if (d.t !== 'invite') return;
    const room = FC.DuelNet.roomFrom(d.room);
    if (!room || !x || !x.friend) { reply({ t: 'no' }); return; }
    if (F.invite || (F.isBusy && F.isBusy())) { reply({ t: 'busy' }); return; }
    reply({ t: 'got' });
    const inv = F.invite = { from, room, name: x.name, elo: x.elo, text: String(d.text || '').replace(/[\u0000-\u001f]/g, ' ').slice(0, 200), answer(yes) { if (F.invite !== inv) return; F.invite = null; clearTimeout(inv.timer); reply({ t: yes ? 'yes' : 'no' }); changed(); } };
    inv.timer = setTimeout(() => inv.answer(false), 60000);
    link.ondrop = () => { if (F.invite === inv) { F.invite = null; clearTimeout(inv.timer); changed(); if (F.oninvite) F.oninvite(null); } };
    if (F.oninvite) F.oninvite(inv);
  };
  F.ping = function (uid) {
    if (!F.hub) return;
    if (['unknown','off'].includes(F.status(uid))) mark(uid, 'ask');
    F.hub.ask(uid, Object.assign({ t: 'hi', v: FC.DuelNet.version }, hi(uid)), {
      reply(d, a) { a.close(); if (d.t === 'here') { learn(uid, d); mark(uid, d.busy ? 'busy' : 'on'); } else if (d.t === 'version') mark(uid, 'version'); },
      fail: () => mark(uid, 'off')
    });
  };
  // Friends can open the site after the initial request. Retry only unanswered contacts.
  F.retryRequests = () => {
    if (!F.hub || F.state !== 'on') return;
    F.list().filter(x => !x.mutual && (!F.live[x.uid] ||
      (F.live[x.uid].st === 'off' && Date.now()-F.live[x.uid].t >= 30000)))
      .sort((a,b) => (F.live[a.uid]?.t || 0) - (F.live[b.uid]?.t || 0))
      .slice(0, 6).forEach(x => F.ping(x.uid));
  };
  F.refresh = () => F.list().slice(0, 30).forEach((x) => F.ping(x.uid));
  // Зовёт друга в комнату. on(состояние): got, yes, no, busy, version, absent.
  F.call = function (uid, room, text, on) {
    if (!F.hub) { on('absent'); return { close() {} }; }
    let last = '', tries = 0, timer, active, stopped = false;
    const set = (s) => { if (last !== s) { last = s; on(s); } };
    const hub = F.hub;
    function send() {
      if (stopped) return;
      if (F.hub !== hub) { set('absent'); return; }
      tries++;
      active = hub.ask(uid, Object.assign({ t: 'invite', v: FC.DuelNet.version, room, text }, hi(uid)), {
        reply(d, a) {
          if (stopped) return;
          if (['got', 'yes', 'no', 'busy', 'version'].includes(d.t)) set(d.t);
          if (d.t !== 'got') a.close();
        },
        fail() {
          if (stopped) return;
          if (!last && tries < 3) timer = setTimeout(send, 2500 * tries);
          else if (!last || last === 'got') set('absent');
        }
      });
    }
    send();
    return { close() { stopped = true; clearTimeout(timer); active?.close(); } };
  };
})(typeof window !== 'undefined' ? window : globalThis);

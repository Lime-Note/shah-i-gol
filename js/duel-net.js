/* MatchLab — соединение двух браузеров напрямую (WebRTC).
   Бесплатный сервер PeerJS нужен только для знакомства: через него проходят случайные номера комнат и
   технические данные соединения (включая сетевые адреса). Имена, приказы и ходы идут между игроками
   зашифрованным каналом, а если сети не пускают прямое соединение — через наш сервер (server/accounts). Хозяин создаёт комнату, гость подключается и сам восстанавливает связь. */
(function (G) {
  'use strict';
  const FC = G.FC;
  const N = FC.DuelNet = {
    version: 8, // 8 — поле 5×5 стало 40×24: со старой версией позиции не совпадут
    signal: 'wss://0.peerjs.com/peerjs',
    ice: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }],
    // Запасной путь: если прямой не открылся за relayMs, те же сообщения идут через сервер.
    relay: 'wss://shahigol.shah-i-gol.workers.dev/relay/', relayMs: 2500,
    pingMs: 3000, deadMs: 16000, tryMs: 20000
  };
  const PREFIX = 'shahigol-';
  N.supported = () => typeof G.RTCPeerConnection !== 'undefined' && typeof G.WebSocket !== 'undefined';
  N.random = function (len) {
    const abc = 'abcdefghijkmnpqrstuvwxyz23456789', b = new Uint8Array(len);
    G.crypto.getRandomValues(b);
    return Array.from(b, (v) => abc[v % 32]).join('');
  };
  N.roomFrom = function (text) {
    const s = String(text || '').trim(), m = /[#&]duel=([a-z0-9]{12,32})(?![a-z0-9])/.exec(s) || /^([a-z0-9]{12,32})$/.exec(s);
    return m ? m[1] : null;
  };

  // ------------------------------------------------------------ знакомство через сервер
  function openSignal(id, on) {
    const token = N.random(16);
    let ws = null, beat = 0, retry = 0, delay = 1000, closed = false, open = false;
    const queue = [];
    const connect = () => {
      if (closed) return;
      try { ws = new WebSocket(`${N.signal}?key=peerjs&id=${encodeURIComponent(id)}&token=${token}&version=1.5.4`); } catch (e) { again(); return; }
      const me = ws;
      me.onmessage = (ev) => {
        if (me !== ws) return;
        let d; try { d = JSON.parse(ev.data); } catch (e) { return; }
        if (d.type === 'OPEN') {
          open = true; delay = 1000;
          clearInterval(beat); beat = setInterval(() => raw({ type: 'HEARTBEAT' }), 5000);
          queue.splice(0).forEach(raw);
          on.open();
        } else if (d.type === 'OFFER' || d.type === 'ANSWER' || d.type === 'CANDIDATE') { if (d.src && d.payload) on.signal(d.type, d.src, { cid: d.payload.connectionId, sdp: d.payload.sdp, candidate: d.payload.candidate }); }
        else if (d.type === 'EXPIRE') on.absent(d.src);
        else if (d.type === 'ID-TAKEN' && on.taken) on.taken();
      };
      me.onclose = () => { if (me === ws) { open = false; clearInterval(beat); on.down(); again(); } };
    };
    const again = () => { if (closed) return; clearTimeout(retry); retry = setTimeout(connect, delay); delay = Math.min(delay * 2, 10000); };
    const raw = (o) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); };
    connect();
    return {
      // Поля сообщений заданы протоколом PeerJS: на незнакомый формат сервер закрывает соединение.
      send(type, dst, p) {
        const payload = { type: 'data', connectionId: p.cid };
        if (p.sdp) payload.sdp = p.sdp; else payload.candidate = p.candidate;
        if (type === 'OFFER') Object.assign(payload, { label: 'duel', reliable: true, serialization: 'json', metadata: null });
        const o = { type, dst, payload }; if (open) raw(o); else if (queue.length < 60) queue.push(o);
      },
      close() { closed = true; clearTimeout(retry); clearInterval(beat); const w = ws; ws = null; if (w) w.close(); }
    };
  }

  // Соединение + канал. Кандидаты, пришедшие раньше описания, ждут в очереди.
  function makeLink(cid, sendSignal, on) {
    const pc = new RTCPeerConnection({ iceServers: N.ice });
    const L = { cid, pc, ch: null, dead: false, seen: Date.now() };
    const early = []; let ready = false, timer = 0, ws = null;
    const wait = setTimeout(() => relay(), N.relayMs);
    pc.onicecandidate = (e) => { if (e.candidate && !L.dead) sendSignal('CANDIDATE', { cid, candidate: e.candidate.toJSON() }); };
    pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed' && !L.dead) { if (L.ch && L.ch !== ws) L.drop('failed'); else relay(); } };
    L.candidate = (c) => { if (!ready) early.push(c); else pc.addIceCandidate(c).catch(() => {}); };
    L.remote = async (sdp) => { await pc.setRemoteDescription(sdp); ready = true; early.splice(0).forEach((c) => pc.addIceCandidate(c).catch(() => {})); };
    // Слушаем оба пути, а отправляем в тот, что открылся первым: сторонам не нужно договариваться.
    const opened = (ch) => {
        if (L.dead || L.ch) return;
        L.ch = ch; L.seen = Date.now(); clearTimeout(wait);
        timer = setInterval(() => { if (Date.now() - L.seen > N.deadMs) L.drop('silent'); else L.send({ t: 'ping' }); }, N.pingMs);
        on.open(L);
    };
    function relay() {
      if (ws || L.dead || L.ch || !N.relay || !/^[a-z0-9]{12}$/.test(cid)) return;
      try { ws = new WebSocket(N.relay + cid); } catch (e) { return; }
      L.use(ws);
    }
    L.use = (ch) => {
      ch.onopen = () => { if (ch !== ws) opened(ch); }; // сервер открыт сразу, но второй игрок ещё не там
      ch.onmessage = (e) => {
        if (L.dead) return;
        L.seen = Date.now();
        let d; try { d = JSON.parse(e.data); } catch (err) { return; }
        if (d && d.t === 'relay') { if (ch === ws) opened(ch); return; }
        if (d && typeof d.t === 'string' && d.t !== 'ping') on.message(L, d);
      };
      ch.onclose = () => { if (L.ch === ch) L.drop('closed'); };
      if (ch.readyState === 'open') ch.onopen();
    };
    L.send = (o) => { if (L.dead || !L.ch || (L.ch.readyState !== 'open' && L.ch.readyState !== 1)) return false; try { L.ch.send(JSON.stringify(o)); return true; } catch (e) { return false; } };
    L.drop = (why, quiet) => {
      if (L.dead) return; L.dead = true; clearInterval(timer); clearTimeout(wait);
      // дать последнему сообщению («вышел») уйти до закрытия
      setTimeout(() => { try { pc.close(); if (ws) ws.close(); } catch (e) { /* уже закрыто */ } }, quiet ? 400 : 0);
      if (!quiet) on.drop(L, why);
    };
    return L;
  }

  // ------------------------------------------------------------ хозяин
  // h: status(имя), hello(сообщение), message(m), lost(сколько мс до обрыва от гостя ничего не приходило)
  N.host = function (room, h) {
    const links = new Map(); let cur = null, guest = null, closed = false;
    const on = {
      open() {},
      message(L, d) {
        if (closed) return;
        if (L === cur) { h.message(d); return; }
        if (d.t !== 'hello') return;
        if (guest && d.token !== guest) { L.send({ t: 'busy' }); setTimeout(() => L.drop('busy', true), 300); return; }
        if (d.v !== N.version) { L.send({ t: 'version' }); setTimeout(() => L.drop('version', true), 300); return; }
        guest = String(d.token); const old = cur; cur = L; if (old) old.drop('replaced', true);
        h.hello(d);
      },
      drop(L) { links.delete(L.cid); if (L === cur) { cur = null; if (!closed) h.lost(Date.now() - L.seen); } }
    };
    const sig = openSignal(PREFIX + room, {
      open: () => h.status('ready'), down: () => h.status('signal'), absent() {},
      async signal(type, src, p) {
        if (closed || typeof p.cid !== 'string') return;
        if (type === 'OFFER') {
          if (links.has(p.cid) || links.size > 6) return;
          const L = makeLink(p.cid, (t, x) => sig.send(t, src, x), on);
          links.set(p.cid, L);
          L.pc.ondatachannel = (e) => L.use(e.channel);
          setTimeout(() => { if (L !== cur) L.drop('timeout', true), links.delete(p.cid); }, 30000);
          try { await L.remote(p.sdp); await L.pc.setLocalDescription(await L.pc.createAnswer()); sig.send('ANSWER', src, { cid: p.cid, sdp: L.pc.localDescription.toJSON() }); } catch (e) { L.drop('sdp'); }
        } else if (type === 'CANDIDATE') { const L = links.get(p.cid); if (L) L.candidate(p.candidate); }
      }
    });
    return {
      send: (o) => !!cur && cur.send(o), connected: () => !!cur, quiet: () => (cur ? Date.now() - cur.seen : Infinity),
      close() { closed = true; links.forEach((L) => L.drop('bye', true)); links.clear(); cur = null; setTimeout(() => sig.close(), 100); }
    };
  };

  // ------------------------------------------------------------ почтовый ящик игрока: «кто в игре» и приглашения
  // h: status('on' | 'connect' | 'taken'), message(от кого, d, reply, link).
  // Отправителя называет сервер знакомств: занять чужой код, пока его хозяин в игре, нельзя.
  N.hub = function (uid, h) {
    const BOX = PREFIX + 'u-', out = new Map(), inn = new Map(); let closed = false;
    const peer = (src) => (String(src).startsWith(BOX) ? String(src).slice(BOX.length) : null);
    const finish = (a, why) => { if (a.over) return; a.over = true; clearTimeout(a.timer); out.delete(a.L.cid); a.L.drop(why || 'done', true); };
    const fail = (a, why) => { if (a.over) return; finish(a, why); if (!closed) a.cb.fail(why); };
    const sig = openSignal(BOX + uid, {
      open: () => h.status('on'), down: () => h.status('connect'), taken: () => h.status('taken'),
      absent(src) { [...out.values()].forEach((a) => { if (BOX + a.to === src && !a.open) fail(a, 'absent'); }); },
      async signal(type, src, p) {
        if (closed || typeof p.cid !== 'string') return;
        const a = out.get(p.cid), from = peer(src);
        if (a) {
          if (from !== a.to) return;
          if (type === 'ANSWER') a.L.remote(p.sdp).catch(() => fail(a, 'sdp')); else if (type === 'CANDIDATE') a.L.candidate(p.candidate);
          return;
        }
        if (type === 'OFFER') {
          if (!from || inn.has(p.cid) || inn.size > 11) return;
          const L = makeLink(p.cid, (t, x) => sig.send(t, src, x), {
            open() {}, message(l, d) { if (!closed) h.message(from, d, (o) => l.send(o), l); },
            drop(l) { inn.delete(l.cid); if (l.ondrop) l.ondrop(); }
          });
          inn.set(p.cid, L);
          L.pc.ondatachannel = (e) => L.use(e.channel);
          setTimeout(() => L.drop('old'), 90000);
          try { await L.remote(p.sdp); await L.pc.setLocalDescription(await L.pc.createAnswer()); sig.send('ANSWER', src, { cid: p.cid, sdp: L.pc.localDescription.toJSON() }); } catch (e) { L.drop('sdp'); }
        } else if (type === 'CANDIDATE') { const L = inn.get(p.cid); if (L) L.candidate(p.candidate); }
      }
    });
    return {
      ask(to, msg, cb) {
        const a = { to, cb, over: false, open: false, close: () => finish(a, 'done') };
        a.L = makeLink(N.random(12), (t, x) => sig.send(t, BOX + to, x), {
          open(L) { a.open = true; clearTimeout(a.timer); L.send(msg); },
          message(L, d) { if (!a.over && !closed) cb.reply(d, a); },
          drop() { fail(a, 'lost'); }
        });
        out.set(a.L.cid, a);
        a.L.use(a.L.pc.createDataChannel('duel'));
        a.timer = setTimeout(() => fail(a, 'timeout'), 15000);
        (async () => { try { await a.L.pc.setLocalDescription(await a.L.pc.createOffer()); sig.send('OFFER', BOX + to, { cid: a.L.cid, sdp: a.L.pc.localDescription.toJSON() }); } catch (e) { fail(a, 'sdp'); } })();
        return a;
      },
      close() { closed = true; [...out.values()].forEach((a) => finish(a, 'bye')); inn.forEach((L) => L.drop('bye', true)); inn.clear(); setTimeout(() => sig.close(), 300); }
    };
  };

  // ------------------------------------------------------------ гость
  // h: hello() → данные приветствия; status(имя); message(m); lost()
  N.join = function (room, h) {
    const key = 'shahigol.duel.' + room; let token = null;
    try { token = sessionStorage.getItem(key); } catch (e) { /* хранилище недоступно */ }
    if (!token) { token = N.random(20); try { sessionStorage.setItem(key, token); } catch (e) { /* хранилище недоступно */ } }
    let cur = null, up = false, closed = false, timer = 0, fails = 0;
    const host = PREFIX + room;
    const later = (ms) => { clearTimeout(timer); if (!closed) timer = setTimeout(attempt, ms); };
    const on = {
      open(L) { if (L !== cur || closed) return; up = true; fails = 0; clearTimeout(timer); L.send(Object.assign({ t: 'hello', v: N.version, token }, h.hello())); h.status('open'); },
      message(L, d) { if (L === cur && !closed) h.message(d); },
      drop(L) { if (L !== cur || closed) return; const was = up; cur = null; up = false; if (was) h.lost(); else if (++fails >= 2) h.status('blocked'); later(was ? 500 : 2500); }
    };
    async function attempt() {
      if (closed || up) return;
      if (cur) { const old = cur; cur = null; old.drop('retry', true); if (++fails >= 2) h.status('blocked'); }
      const L = cur = makeLink(N.random(12), (t, x) => sig.send(t, host, x), on);
      L.use(L.pc.createDataChannel('duel'));
      later(N.tryMs);
      try { await L.pc.setLocalDescription(await L.pc.createOffer()); if (L === cur) sig.send('OFFER', host, { cid: L.cid, sdp: L.pc.localDescription.toJSON() }); } catch (e) { L.drop('sdp'); }
    }
    const sig = openSignal(PREFIX + 'g-' + N.random(16), {
      open() { if (!up && !cur) attempt(); },
      down() { if (!up) h.status('signal'); },
      absent() { if (!up && !closed) { const old = cur; cur = null; fails = 0; if (old) old.drop('absent', true); h.status('absent'); later(4000); } },
      signal(type, src, p) {
        if (src !== host || !cur || p.cid !== cur.cid) return;
        if (type === 'ANSWER') { h.status('found'); cur.remote(p.sdp).catch(() => { if (cur) cur.drop('sdp'); }); } else if (type === 'CANDIDATE') cur.candidate(p.candidate);
      }
    });
    return {
      send: (o) => up && !!cur && cur.send(o), connected: () => up,
      close() { closed = true; clearTimeout(timer); if (cur) cur.drop('bye', true); cur = null; up = false; setTimeout(() => sig.close(), 100); }
    };
  };
})(typeof window !== 'undefined' ? window : globalThis);

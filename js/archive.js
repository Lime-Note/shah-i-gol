/* Шах и Гол — полные записи партий для повтора. Лежат в IndexedDB этого браузера, никуда не отправляются. */
(function (G) {
  'use strict';
  const FC = G.FC;
  const V = FC.Archive = { keep: 20 };
  let open = null;
  const db = () => open || (open = new Promise((res, rej) => {
    if (!G.indexedDB) { rej(new Error('Хранилище недоступно')); return; }
    const q = G.indexedDB.open('shahigol', 1);
    q.onupgradeneeded = () => q.result.createObjectStore('games', { keyPath: 'id' });
    q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); q.onblocked = () => rej(new Error('Хранилище занято'));
  }).catch((e) => { open = null; throw e; }));
  const run = async (mode, fn) => {
    const d = await db();
    return new Promise((res, rej) => {
      const tx = d.transaction('games', mode), q = fn(tx.objectStore('games'));
      tx.oncomplete = () => res(q && q.result); tx.onerror = tx.onabort = () => rej(tx.error || new Error('Запись не удалась'));
    });
  };
  // Функции и списки вариантов для повтора не нужны: они только раздувают запись.
  const slim = (ev) => {
    if (!ev) return ev;
    const cut = (e) => Object.assign({}, e, { chosenList: null, bestList: null });
    return ev.team ? Object.assign({}, ev, { items: ev.items.map((it) => Object.assign({}, it, { ev: cut(it.ev) })) }) : cut(ev);
  };
  V.pack = function (id, g) {
    const m = Object.assign({}, g.match, { rng: null, done: null, foeJob: false, history: g.match.history.map((h) => ({ turn: h.turn, minute: h.minute, score: h.score.slice() })) });
    const turnLog = g.turnLog.map((lt) => Object.assign({}, lt, { eval: slim(lt.eval), foe: lt.foe ? { orders: lt.foe.orders, eval: slim(lt.foe.eval) } : null, raw: lt.foe && !lt.foe.eval ? lt.raw : null }));
    return { id, t: Date.now(), match: m, turnLog, advHist: g.advHist, cfg: g.cfg };
  };
  V.put = (rec) => run('readwrite', (s) => s.put(rec));
  V.get = (id) => run('readonly', (s) => s.get(id));
  V.del = (id) => run('readwrite', (s) => s.delete(id));
  V.trim = (ids) => run('readwrite', (s) => { const q = s.getAllKeys(); q.onsuccess = () => q.result.forEach((k) => { if (!ids.includes(k)) s.delete(k); }); return q; });
})(typeof window !== 'undefined' ? window : globalThis);

/* Шах и Гол — сервер аккаунтов: регистрация, вход и Эло матчей с друзьями.
   Cloudflare Worker + база D1. Как развернуть — README.md рядом.
   Пароль сюда не приходит: браузер присылает ключ, выведенный из него (см. js/account.js).
   Эло меняется, только когда результат матча одинаково сообщили оба игрока. */
const DAY = 86400000, SESSION = 180 * DAY;
const HEADERS = {
  'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
  'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Max-Age': '86400'
};
class Fail extends Error { constructor(code, text) { super(text); this.code = code; } }
const hex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
const sha = async (s) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
const random = (n) => hex(crypto.getRandomValues(new Uint8Array(n)));
const same = (a, b) => { let d = a.length ^ b.length; for (let i = 0; i < a.length && i < b.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };
const view = (u) => ({ login: u.login, uid: u.uid, elo: u.elo, games: u.games, wins: u.wins, draws: u.draws, losses: u.losses });

// Та же формула, что в js/duel.js (FC.Duel.eloDelta). Совпадение проверяет tools/check-accounts.mjs.
export function eloDelta(mine, foe, result) {
  const v = 32 * (result - 1 / (1 + Math.pow(10, (foe - mine) / 400)));
  return Math.sign(v) * Math.max(result === 0.5 ? 0 : 1, Math.round(Math.abs(v))) || 0;
}

async function body(req) {
  const text = await req.text();
  if (text.length > 2000) throw new Fail(413, 'Слишком большой запрос');
  let b = null; try { b = JSON.parse(text); } catch (e) { /* ниже */ }
  if (!b || typeof b !== 'object') throw new Fail(400, 'Неверный запрос');
  return b;
}
function creds(b) {
  const login = typeof b.login === 'string' ? b.login.trim().toLowerCase() : '';
  if (!/^[a-z0-9_]{3,20}$/.test(login)) throw new Fail(400, 'Логин: от 3 до 20 латинских букв, цифр или _');
  if (typeof b.key !== 'string' || !/^[0-9a-f]{64}$/.test(b.key)) throw new Fail(400, 'Неверный запрос');
  return { login, key: b.key };
}
// Счётчик попыток: не больше max за время span.
async function limit(db, key, max, span) {
  const now = Date.now(), old = now - span;
  const r = await db.prepare('INSERT INTO tries (k, n, t) VALUES (?1, 1, ?2) ON CONFLICT (k) DO UPDATE SET n = CASE WHEN t < ?3 THEN 1 ELSE n + 1 END, t = CASE WHEN t < ?3 THEN ?2 ELSE t END RETURNING n').bind(await sha(key), now, old).first();
  if (r.n > max) throw new Fail(429, 'Слишком много попыток. Подождите немного и попробуйте снова');
}
const place = (req) => { const ip = req.headers.get('CF-Connecting-IP') || 'local'; return ip.includes(':') ? ip.split(':').slice(0, 4).join(':') : ip; };

async function session(db, user) {
  const token = random(32);
  await db.prepare('INSERT INTO sessions (hash, user, t) VALUES (?1, ?2, ?3)').bind(await sha(token), user.id, Date.now()).run();
  return { token, user: view(user) };
}
async function auth(db, req) {
  const m = /^Bearer ([0-9a-f]{64})$/.exec(req.headers.get('Authorization') || '');
  const u = m && await db.prepare('SELECT users.* FROM sessions JOIN users ON users.id = sessions.user WHERE sessions.hash = ?1 AND sessions.t > ?2').bind(await sha(m[1]), Date.now() - SESSION).first();
  if (!u) throw new Fail(401, 'Войдите в аккаунт снова');
  return u;
}
const byId = (db, id) => db.prepare('SELECT * FROM users WHERE id = ?1').bind(id).first();

async function register(db, req) {
  const b = await body(req), { login, key } = creds(b), now = Date.now();
  await limit(db, 'reg ' + place(req), 20, 3600000);
  await db.batch([db.prepare('DELETE FROM tries WHERE t < ?1').bind(now - DAY), db.prepare('DELETE FROM sessions WHERE t < ?1').bind(now - SESSION), db.prepare('DELETE FROM matches WHERE t < ?1').bind(now - 30 * DAY)]);
  // код игрока берём из браузера, чтобы старые друзья не потеряли; занятый заменяем новым
  let uid = typeof b.uid === 'string' && /^[a-z0-9]{20}$/.test(b.uid) ? b.uid : random(10);
  if (await db.prepare('SELECT 1 AS x FROM users WHERE uid = ?1').bind(uid).first()) uid = random(10);
  const salt = random(16);
  const u = await db.prepare('INSERT INTO users (login, uid, salt, hash, elo, t) VALUES (?1, ?2, ?3, ?4, COALESCE((SELECT elo FROM grants WHERE login = ?1), 1200), ?5) ON CONFLICT (login) DO NOTHING RETURNING *').bind(login, uid, salt, await sha(salt + key), now).first();
  if (!u) throw new Fail(409, 'Этот логин уже занят');
  return session(db, u);
}
async function enter(db, req) {
  const { login, key } = creds(await body(req)), ip = place(req);
  await limit(db, 'in ' + ip, 60, 900000); await limit(db, 'in ' + ip + ' ' + login, 10, 900000);
  const u = await db.prepare('SELECT * FROM users WHERE login = ?1').bind(login).first();
  const h = await sha((u ? u.salt : 'x') + key);
  if (!u || !same(h, u.hash)) throw new Fail(403, 'Неверный логин или пароль');
  return session(db, u);
}
async function leave(db, req) {
  await auth(db, req);
  await db.prepare('DELETE FROM sessions WHERE hash = ?1').bind(await sha(req.headers.get('Authorization').slice(7))).run();
  return { ok: true };
}

// Каждый сообщает свой результат: 1, 0.5 или 0. Повторный запрос безопасен и возвращает итог.
async function match(db, req) {
  const me = await auth(db, req), b = await body(req), id = b.id, result = b.result;
  if (typeof id !== 'string' || !/^[a-z0-9]{16}-[0-9]{1,4}$/.test(id) || ![0, 1].includes(b.side) || ![0, 0.5, 1].includes(result)) throw new Fail(400, 'Неверный запрос');
  const my = b.side ? 'b' : 'w', other = b.side ? 'w' : 'b';
  await db.prepare('INSERT OR IGNORE INTO matches (id, t) VALUES (?1, ?2)').bind(id, Date.now()).run();
  await db.prepare(`UPDATE matches SET ${my} = ?1, r${my} = ?2 WHERE id = ?3 AND ${my} IS NULL AND (${other} IS NULL OR ${other} <> ?1)`).bind(me.id, result, id).run();
  const get = () => db.prepare('SELECT * FROM matches WHERE id = ?1').bind(id).first();
  let m = await get();
  if (m[my] !== me.id) throw new Fail(409, 'Этот матч играли другие игроки');
  if (!m.done && m[other] != null) {
    if (m.rw + m.rb !== 1) await db.prepare('UPDATE matches SET done = 2 WHERE id = ?1 AND done = 0').bind(id).run();
    else {
      const w = await byId(db, m.w), k = await byId(db, m.b), dw = eloDelta(w.elo, k.elo, m.rw), dk = eloDelta(k.elo, w.elo, m.rb);
      const pay = (u, d, r) => db.prepare(`UPDATE users SET elo = MAX(100, elo + ?1), games = games + 1, ${r === 1 ? 'wins = wins' : r ? 'draws = draws' : 'losses = losses'} + 1 WHERE id = ?2 AND EXISTS (SELECT 1 FROM matches WHERE id = ?3 AND done = 0)`).bind(d, u.id, id);
      // всё вместе или ничего; второй одновременный запрос уже увидит done = 1
      await db.batch([pay(w, dw, m.rw), pay(k, dk, m.rb), db.prepare('UPDATE matches SET done = 1, dw = ?1, db = ?2 WHERE id = ?3 AND done = 0').bind(dw, dk, id)]);
    }
    m = await get();
  }
  return { state: ['wait', 'done', 'void'][m.done], delta: m.done === 1 ? m['d' + my] : 0, user: view(await byId(db, me.id)) };
}
const top = async (db) => (await db.prepare('SELECT login, elo, games FROM users ORDER BY elo DESC, games DESC LIMIT 50').all()).results;

const ROUTES = {
  'POST /api/register': register, 'POST /api/login': enter, 'POST /api/logout': leave, 'POST /api/match': match,
  'GET /api/me': async (db, req) => ({ user: view(await auth(db, req)) }), 'GET /api/top': top
};
// Посредник для матчей, когда сети игроков не пускают прямое соединение: два сокета с общим
// случайным номером, всё пришедшее от одного уходит другому. Ничего не хранится.
export class Relay {
  constructor(ctx) { this.ctx = ctx; }
  async fetch(req) {
    if (req.headers.get('Upgrade') !== 'websocket') return new Response(null, { status: 426 });
    const old = this.ctx.getWebSockets(); if (old.length > 1) return new Response(null, { status: 409 });
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    if (old.length) [...old, server].forEach((w) => w.send('{"t":"relay"}'));
    return new Response(null, { status: 101, webSocket: client });
  }
  others(ws, fn) { this.ctx.getWebSockets().forEach((w) => { if (w !== ws) try { fn(w); } catch (e) { /* уже закрыт */ } }); }
  webSocketMessage(ws, msg) { if (typeof msg !== 'string' || msg.length > 300000) ws.close(1009); else this.others(ws, (w) => w.send(msg)); }
  webSocketClose(ws) { this.others(ws, (w) => w.close(1000)); }
  webSocketError(ws) { this.others(ws, (w) => w.close(1000)); }
}
export default {
  async fetch(req, env) {
    const relay = /^\/relay\/([a-z0-9]{12})$/.exec(new URL(req.url).pathname);
    if (relay && env.RELAY) return env.RELAY.get(env.RELAY.idFromName(relay[1])).fetch(req);
    const send = (code, data) => new Response(data === null ? null : JSON.stringify(data), { status: code, headers: HEADERS });
    if (req.method === 'OPTIONS') return send(204, null);
    const fn = ROUTES[req.method + ' ' + new URL(req.url).pathname];
    if (!fn) return send(404, { error: 'Нет такого адреса' });
    try { return send(200, await fn(env.DB, req)); } catch (e) {
      if (e instanceof Fail) return send(e.code, { error: e.message });
      console.error(e); return send(500, { error: 'Сервер не справился, попробуйте ещё раз' });
    }
  }
};

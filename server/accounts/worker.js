/* MatchLab — сервер аккаунтов: регистрация, вход и Эло матчей с друзьями.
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

async function body(req, max = 2000) {
  const text = await req.text();
  if (text.length > max) throw new Fail(413, 'Слишком большой запрос');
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
// ------------------------------------------------------------ профиль, общий рейтинг, дебюты
const clean = (v, n) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f<>\u202a-\u202e\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim().slice(0, n) : '');
const ROLES = ['', 'GK', 'DEF', 'MID', 'ATT'], MODES = ['4v4', '5v5', '11v11'];
// Аватар — номер картинки и цвета из готовых наборов (js/social.js): чужие картинки сервер не принимает.
function cardOf(b) {
  return {
    avatar: typeof b.avatar === 'string' && b.avatar.length <= 11000 && /^v1\|(plain|tide|nova|frost|ember|pulse|prism|gold)\|(?:\/9j\/[a-zA-Z0-9+/]+={0,2})?$/.test(b.avatar) ? b.avatar : '',
    country: typeof b.country === 'string' && /^[A-Z]{2}$/.test(b.country) ? b.country : '',
    club: clean(b.club, 24), role: ROLES.includes(b.role) ? b.role : '', about: clean(b.about, 160)
  };
}
// Основатели: первые 10 зарегистрированных аккаунтов. og — номер (1–10), у остальных null.
const OG = 'CASE WHEN users.id IN (SELECT id FROM users ORDER BY id LIMIT 10) THEN (SELECT COUNT(*) FROM users AS u2 WHERE u2.id <= users.id) END AS og';
const PUBLIC = 'users.login, users.elo, users.games, users.wins, users.draws, users.losses, cards.avatar, cards.country, cards.club, cards.role, ' + OG;
async function saveCard(db, req) {
  const me = await auth(db, req), c = cardOf(await body(req, 13000));
  await limit(db, 'card ' + me.id, 30, 3600000);
  await db.prepare('INSERT INTO cards (user, avatar, country, club, role, about, t) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7) ON CONFLICT (user) DO UPDATE SET avatar = ?2, country = ?3, club = ?4, role = ?5, about = ?6, t = ?7')
    .bind(me.id, c.avatar, c.country, c.club, c.role, c.about, Date.now()).run();
  return { card: c };
}
async function player(db, req) {
  const login = clean(new URL(req.url).searchParams.get('login'), 20).toLowerCase();
  const u = await db.prepare(`SELECT ${PUBLIC}, cards.about FROM users LEFT JOIN cards ON cards.user = users.id WHERE users.login = ?1`).bind(login).first();
  if (!u) throw new Fail(404, 'Нет такого игрока');
  const p = await db.prepare('SELECT COUNT(*) AS n FROM users WHERE elo > ?1').bind(u.elo).first();
  return { player: u, place: p.n + 1 };
}
const top = async (db) => (await db.prepare(`SELECT ${PUBLIC} FROM users LEFT JOIN cards ON cards.user = users.id ORDER BY users.elo DESC, users.games DESC LIMIT 100`).all()).results;
// Рейтинг один на все режимы. Матчи с ИИ считает браузер (js/profile.js), сервер ограничивает шаг и частоту,
// а повтор того же отчёта (id) не засчитывает дважды. Матчи с друзьями по-прежнему идут через /api/match.
async function rate(db, req) {
  const me = await auth(db, req), b = await body(req), d = b.delta, r = b.result;
  if (typeof b.id !== 'string' || !/^[a-z0-9-]{6,40}$/.test(b.id) || !Number.isInteger(d) || Math.abs(d) > 64 || ![0, 0.5, 1].includes(r)) throw new Fail(400, 'Неверный запрос');
  if (await db.prepare('INSERT INTO rated (user, id, t) VALUES (?1, ?2, ?3) ON CONFLICT DO NOTHING RETURNING id').bind(me.id, b.id, Date.now()).first()) {
    await limit(db, 'rate ' + me.id, 40, 3600000);
    await db.prepare(`UPDATE users SET elo = MAX(100, elo + ?1), games = games + 1, ${r === 1 ? 'wins = wins' : r ? 'draws = draws' : 'losses = losses'} + 1 WHERE id = ?2`).bind(d, me.id).run();
  }
  return { user: view(await byId(db, me.id)) };
}
const debutId = (v) => { const id = Number(v); if (!Number.isInteger(id) || id < 1) throw new Fail(400, 'Неверный запрос'); return id; };
async function debuts(db, req) {
  const q = new URL(req.url).searchParams, mode = MODES.includes(q.get('mode')) ? q.get('mode') : null;
  const order = q.get('sort') === 'top' ? 'debuts.likes DESC, debuts.t DESC' : 'debuts.t DESC';
  return { list: (await db.prepare(`SELECT debuts.id, debuts.name, debuts.about, debuts.mode, debuts.formation, debuts.likes, debuts.comments, debuts.t, users.login, cards.avatar, ${OG} FROM debuts JOIN users ON users.id = debuts.user LEFT JOIN cards ON cards.user = users.id WHERE ?1 IS NULL OR debuts.mode = ?1 ORDER BY ${order} LIMIT 60`).bind(mode).all()).results };
}
async function debut(db, req) {
  const id = debutId(new URL(req.url).searchParams.get('id'));
  const d = await db.prepare('SELECT debuts.id, debuts.name, debuts.about, debuts.mode, debuts.formation, debuts.data, debuts.likes, debuts.comments, debuts.t, users.login, cards.avatar FROM debuts JOIN users ON users.id = debuts.user LEFT JOIN cards ON cards.user = users.id WHERE debuts.id = ?1').bind(id).first();
  if (!d) throw new Fail(404, 'Этот дебют удалён');
  const comments = (await db.prepare('SELECT comments.id, comments.text, comments.t, users.login, cards.avatar FROM comments JOIN users ON users.id = comments.user LEFT JOIN cards ON cards.user = users.id WHERE comments.debut = ?1 ORDER BY comments.t LIMIT 300').bind(id).all()).results;
  let liked = false;
  if (req.headers.get('Authorization')) { const me = await auth(db, req).catch(() => null); liked = !!(me && await db.prepare('SELECT 1 AS x FROM likes WHERE debut = ?1 AND user = ?2').bind(id, me.id).first()); }
  return { debut: Object.assign(d, { data: JSON.parse(d.data) }), comments, liked };
}
async function debutAdd(db, req) {
  const me = await auth(db, req), b = await body(req, 16000), name = clean(b.name, 40), about = clean(b.about, 400), formation = clean(b.formation, 30);
  if (!name) throw new Fail(400, 'Дайте дебюту название');
  const data = b.data, json = JSON.stringify(data || null);
  if (!MODES.includes(b.mode) || !formation || !data || typeof data !== 'object' || !Array.isArray(data.phases) || !data.phases.length || data.phases.length > 4 || json.length > 12000) throw new Fail(400, 'Неверный дебют');
  await limit(db, 'debut ' + me.id, 10, DAY);
  const r = await db.prepare('INSERT INTO debuts (user, name, about, mode, formation, data, t) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7) RETURNING id').bind(me.id, name, about, b.mode, formation, json, Date.now()).first();
  return { id: r.id };
}
async function debutDel(db, req) {
  const me = await auth(db, req), id = debutId((await body(req)).id);
  if (!await db.prepare('DELETE FROM debuts WHERE id = ?1 AND user = ?2 RETURNING id').bind(id, me.id).first()) throw new Fail(404, 'Удалить можно только свой дебют');
  await db.batch([db.prepare('DELETE FROM comments WHERE debut = ?1').bind(id), db.prepare('DELETE FROM likes WHERE debut = ?1').bind(id)]);
  return { ok: true };
}
async function like(db, req) {
  const me = await auth(db, req), id = debutId((await body(req)).id);
  if (!await db.prepare('SELECT 1 AS x FROM debuts WHERE id = ?1').bind(id).first()) throw new Fail(404, 'Этот дебют удалён');
  const added = await db.prepare('INSERT INTO likes (debut, user) VALUES (?1, ?2) ON CONFLICT DO NOTHING RETURNING debut').bind(id, me.id).first();
  if (!added) await db.prepare('DELETE FROM likes WHERE debut = ?1 AND user = ?2').bind(id, me.id).run();
  const r = await db.prepare('UPDATE debuts SET likes = (SELECT COUNT(*) FROM likes WHERE debut = ?1) WHERE id = ?1 RETURNING likes').bind(id).first();
  return { likes: r.likes, liked: !!added };
}
async function say(db, req) {
  const me = await auth(db, req), b = await body(req), id = debutId(b.id), text = clean(b.text, 500);
  if (!text) throw new Fail(400, 'Напишите комментарий');
  await limit(db, 'say ' + me.id, 30, 3600000);
  if (!await db.prepare('SELECT 1 AS x FROM debuts WHERE id = ?1').bind(id).first()) throw new Fail(404, 'Этот дебют удалён');
  await db.batch([db.prepare('INSERT INTO comments (debut, user, text, t) VALUES (?1, ?2, ?3, ?4)').bind(id, me.id, text, Date.now()), db.prepare('UPDATE debuts SET comments = comments + 1 WHERE id = ?1').bind(id)]);
  return { ok: true };
}
// Свой комментарий удаляет автор, любой комментарий под своим дебютом — автор дебюта.
async function unsay(db, req) {
  const me = await auth(db, req), id = debutId((await body(req)).id);
  const c = await db.prepare('DELETE FROM comments WHERE id = ?1 AND (user = ?2 OR debut IN (SELECT id FROM debuts WHERE user = ?2)) RETURNING debut').bind(id, me.id).first();
  if (!c) throw new Fail(404, 'Удалить можно свой комментарий или комментарий под своим дебютом');
  await db.prepare('UPDATE debuts SET comments = MAX(0, comments - 1) WHERE id = ?1').bind(c.debut).run();
  return { ok: true };
}

// Гениальные ходы игроков для витрины на главной: один сыгранный ход — расстановка, движение игроков и мяча,
// описание. Хранятся последние 500; публикует сам игрок (из игры, если он вошёл), удалить может только автор.
const nums = (a) => Array.isArray(a) && a.length >= 8 && a.length <= 22 && a.every((v) => typeof v === 'number' && Number.isFinite(v));
// ?h=48 — только ходы за последние 48 часов.
const brilList = async (db, req) => ({ list: (await db.prepare('SELECT brilliant.id, brilliant.mode, brilliant.data, brilliant.t, users.login, users.elo, cards.avatar, cards.country, ' + OG + ' FROM brilliant JOIN users ON users.id = brilliant.user LEFT JOIN cards ON cards.user = users.id WHERE brilliant.t >= ?1 ORDER BY brilliant.t DESC LIMIT 30').bind(Date.now() - Math.min(720, Math.max(1, Number(new URL(req.url).searchParams.get('h')) || 720)) * 3600000).all()).results.map((r) => Object.assign(r, { data: JSON.parse(r.data) })) });
async function brilAdd(db, req) {
  const me = await auth(db, req), b = await body(req, 12000), d = b.data, json = JSON.stringify(d || null);
  const a = d && d.anim, ok = MODES.includes(b.mode) && d && typeof d === 'object' && a && a.from && a.to && nums(a.from.x) && nums(a.from.y) && nums(a.to.x) && nums(a.to.y) && Array.isArray(d.pl) && d.pl.length === a.from.x.length && Number.isInteger(d.u) && d.u >= 0 && d.u < d.pl.length;
  if (!ok || json.length > 10000) throw new Fail(400, 'Неверный ход');
  await limit(db, 'bril ' + me.id, 5, DAY);
  const r = await db.prepare('INSERT INTO brilliant (user, mode, data, t) VALUES (?1, ?2, ?3, ?4) RETURNING id').bind(me.id, b.mode, json, Date.now()).first();
  await db.prepare('DELETE FROM brilliant WHERE id NOT IN (SELECT id FROM brilliant ORDER BY t DESC LIMIT 500)').run();
  return { id: r.id };
}
// Записи партий для просмотра: позиции до хода, движение игроков и мяча, события и счёт (без приказов и оценок).
// Хранятся последние 30 партий каждого игрока; «жаркие» (от 10 гениальных ходов на обе команды) — дольше, до 300.
const GAME_MAX = 900000;
// Размеры поля и бег за ход (как FC.MODES в js/core.js) — для проверки записей партий.
const FIELD = { '4v4': { n: 4, L: 32, W: 20, run: 3.84 }, '5v5': { n: 5, L: 40, W: 24, run: 4.16 }, '11v11': { n: 11, L: 105, W: 68, run: 8 } };
// Запись партии правдоподобна: игроки на поле, за ход никто не пролетел полполя, счёт сходится с голами,
// по одной оценке на игрока за ход. Приказов в записи нет, поэтому заново сыграть её сервер не может.
function plausible(mode, turns, s, brill) {
  const f = FIELD[mode], n = 2 * f.n, far = 3 * f.run + 1;
  const inside = (xs, ys) => xs.length === n && ys.length === n && xs.every((x) => x >= -6 && x <= f.L + 6) && ys.every((y) => y >= -6 && y <= f.W + 6);
  const goals = [0, 0];
  const marked = turns.some(t => t.marks !== undefined);
  let count = 0;
  for (const t of turns) {
    if (marked) {
      if (!Array.isArray(t.marks) || t.marks.length > n) return false;
      const seen = new Set();
      for (const mark of t.marks) {
        if (!Array.isArray(mark) || mark.length !== 2) return false;
        const [i, grade] = mark;
        if (!Number.isInteger(i) || i < 0 || i >= n || seen.has(i) || (grade !== 1 && grade !== 2)) return false;
        seen.add(i);
        if (grade === 2) count++;
      }
    }
    const a = t.anim, fx = a.from.x, fy = a.from.y, tx = a.to.x, ty = a.to.y;
    if (!nums(fy) || !nums(ty) || !inside(fx, fy) || !inside(tx, ty)) return false;
    for (let i = 0; i < n; i++) if (Math.hypot(tx[i] - fx[i], ty[i] - fy[i]) > far) return false;
    if (t.goalFor === 0 || t.goalFor === 1) goals[t.goalFor]++;
  }
  const last = turns[turns.length - 1], hs = last && last.h && Array.isArray(last.h.score) ? last.h.score : null;
  const byGoals = goals[0] === s[0] && goals[1] === s[1], byHist = !!hs && hs[0] === s[0] && hs[1] === s[1];
  return (byGoals || byHist) && (marked ? brill === count : brill <= turns.length);
}
// Сообщение в канал Discord (если задан секрет DISCORD_WEBHOOK): без упоминаний и без ожидания ответа игроку.
function discord(env, ctx, text) {
  if (!env || !env.DISCORD_WEBHOOK) return;
  const p = fetch(env.DISCORD_WEBHOOK, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content: text.slice(0, 1900), allowed_mentions: { parse: [] } }) })
    .catch((e) => console.error('discord', e));
  if (ctx && ctx.waitUntil) ctx.waitUntil(p);
}
const SITE = (env) => (env && env.SITE_URL) || 'https://lime-note.github.io/shah-i-gol/';
async function gameAdd(db, req, env, ctx) {
  const me = await auth(db, req), b = await body(req, GAME_MAX), d = b.data;
  const turns = d && Array.isArray(d.turns) ? d.turns : null, json = JSON.stringify(d || null);
  const brill = Number.isInteger(b.brill) && b.brill >= 0 && b.brill <= 600 * 22 ? b.brill : 0;
  const sc = Array.isArray(b.score) && b.score.length === 2 && b.score.every((v) => Number.isInteger(v) && v >= 0 && v <= 99) ? b.score : null, score = sc && sc.join(':');
  if (!MODES.includes(b.mode) || !turns || turns.length < 3 || turns.length > 600 || !score || json.length > GAME_MAX - 2000 ||
      !turns.every((t) => t && t.anim && t.anim.from && t.anim.to && nums(t.anim.from.x) && nums(t.anim.to.x))) throw new Fail(400, 'Неверная запись партии');
  if (!plausible(b.mode, turns, sc, brill)) throw new Fail(400, 'Запись партии не сходится: счёт, позиции или число гениальных ходов');
  await limit(db, 'game ' + me.id, 15, DAY);
  const r = await db.prepare('INSERT INTO games (user, mode, rules, vs, score, side, brill, turns, data, t) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10) RETURNING id')
    .bind(me.id, b.mode, clean(b.rules, 10), clean(b.vs, 40), score, b.side === 1 ? 1 : 0, brill, turns.length, json, Date.now()).first();
  await db.prepare('DELETE FROM games WHERE user = ?1 AND brill < 10 AND id NOT IN (SELECT id FROM games WHERE user = ?1 ORDER BY t DESC LIMIT 30)').bind(me.id).run();
  await db.prepare('DELETE FROM games WHERE brill >= 10 AND id NOT IN (SELECT id FROM games WHERE brill >= 10 ORDER BY t DESC LIMIT 300)').run();
  if (brill >= 10) {
    const vs = clean(b.vs, 40) || 'соперник', shown = b.side === 1 ? sc.slice().reverse().join(':') : score;
    discord(env, ctx, '🔥 Жаркая партия: **' + me.login + '** против ' + vs + ', ' + shown + ' · 💎 ' + brill + ' гениальных ходов\n' + SITE(env) + '#game=' + r.id);
  }
  return { id: r.id };
}
const GAME_ROW = 'games.id, games.mode, games.rules, games.vs, games.score, games.side, games.brill, games.turns, games.t, users.login, users.elo, cards.avatar, cards.country, ' + OG;
async function gameList(db, req) {
  const login = clean(new URL(req.url).searchParams.get('login'), 20).toLowerCase();
  return { list: (await db.prepare('SELECT ' + GAME_ROW + ' FROM games JOIN users ON users.id = games.user LEFT JOIN cards ON cards.user = users.id WHERE users.login = ?1 ORDER BY games.t DESC LIMIT 30').bind(login).all()).results };
}
const hot = async (db) => ({ list: (await db.prepare('SELECT ' + GAME_ROW + ' FROM games JOIN users ON users.id = games.user LEFT JOIN cards ON cards.user = users.id WHERE games.brill >= 10 ORDER BY games.brill DESC, games.t DESC LIMIT 40').all()).results });
async function game(db, req) {
  const id = debutId(new URL(req.url).searchParams.get('id'));
  const g = await db.prepare('SELECT ' + GAME_ROW + ', games.data FROM games JOIN users ON users.id = games.user LEFT JOIN cards ON cards.user = users.id WHERE games.id = ?1').bind(id).first();
  if (!g) throw new Fail(404, 'Эта запись уже удалена');
  return { game: Object.assign(g, { data: JSON.parse(g.data) }) };
}
async function brilDel(db, req) {
  const me = await auth(db, req), id = debutId((await body(req)).id);
  if (!await db.prepare('DELETE FROM brilliant WHERE id = ?1 AND user = ?2 RETURNING id').bind(id, me.id).first()) throw new Fail(404, 'Удалить можно только свой ход');
  return { ok: true };
}
const ROUTES = {
  'POST /api/register': register, 'POST /api/login': enter, 'POST /api/logout': leave, 'POST /api/match': match,
  'GET /api/me': async (db, req) => ({ user: view(await auth(db, req)), card: await db.prepare('SELECT avatar, country, club, role, about FROM cards WHERE user = (SELECT user FROM sessions WHERE hash = ?1)').bind(await sha((req.headers.get('Authorization') || '').slice(7))).first() }),
  'GET /api/top': top, 'GET /api/player': player, 'POST /api/card': saveCard, 'POST /api/rate': rate,
  'GET /api/debuts': debuts, 'GET /api/debut': debut, 'POST /api/debut': debutAdd, 'POST /api/debut/delete': debutDel,
  'POST /api/debut/like': like, 'POST /api/debut/comment': say, 'POST /api/comment/delete': unsay,
  'GET /api/brilliant': brilList, 'POST /api/brilliant': brilAdd, 'POST /api/brilliant/delete': brilDel,
  'POST /api/game': gameAdd, 'GET /api/games': gameList, 'GET /api/game': game, 'GET /api/hot': hot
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
// Трансляция матча друзьям. Игрок (/watch/<код>/host?k=ключ) шлёт уже сыгранные ходы, зрители (/watch/<код>)
// их получают. Зритель может только сказать «привет» — тогда игрок пришлёт запись целиком. Ключ игрока
// запоминается при первом подключении, чтобы чужой не вещал от его имени. Ходы здесь не хранятся.
export class Watch {
  constructor(ctx) { this.ctx = ctx; }
  async fetch(req) {
    if (req.headers.get('Upgrade') !== 'websocket') return new Response(null, { status: 426 });
    const url = new URL(req.url), host = url.pathname.endsWith('/host');
    if (host) {
      const k = url.searchParams.get('k') || '';
      if (!/^[0-9a-f]{32}$/.test(k)) return new Response(null, { status: 403 });
      const h = await sha(k), own = await this.ctx.storage.get('key');
      if (own && own !== h) return new Response(null, { status: 403 });
      if (!own) await this.ctx.storage.put('key', h);
      this.ctx.getWebSockets('host').forEach((w) => { try { w.close(1000); } catch (e) { /* уже закрыт */ } });
    } else if (this.ctx.getWebSockets('view').length >= 50) return new Response(null, { status: 409 });
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server, [host ? 'host' : 'view']);
    const hosts = this.ctx.getWebSockets('host').filter((w) => w !== server);
    if (!host) { if (hosts.length) this.tell(hosts, '{"t":"hello"}'); else server.send('{"t":"idle"}'); }
    else if (this.ctx.getWebSockets('view').length) server.send('{"t":"hello"}');
    return new Response(null, { status: 101, webSocket: client });
  }
  tell(list, msg) { list.forEach((w) => { try { w.send(msg); } catch (e) { /* уже закрыт */ } }); }
  webSocketMessage(ws, msg) {
    if (typeof msg !== 'string' || msg.length > 900000) { ws.close(1009); return; }
    if (this.ctx.getTags(ws).includes('host')) this.tell(this.ctx.getWebSockets('view'), msg);
    else this.tell(this.ctx.getWebSockets('host'), '{"t":"hello"}');
  }
  webSocketClose(ws) { if (this.ctx.getTags(ws).includes('host')) this.tell(this.ctx.getWebSockets('view'), '{"t":"idle"}'); }
  webSocketError(ws) { this.webSocketClose(ws); }
}
// Подбор соперника: одна общая очередь (/match). Игрок присылает {t:'join', elo, name, uid, token?}; если он
// вошёл в аккаунт, рейтинг берём из базы. Пару ищем среди близких по рейтингу: окно ±100 и шире на 25 за
// каждую секунду ожидания (до ±800). Нашли — обоим уходит номер новой комнаты, дальше обычный матч двоих.
const ROOM = 'abcdefghijkmnpqrstuvwxyz23456789';
export class Lobby {
  constructor(ctx, env) { this.ctx = ctx; this.env = env; this.q = new Map(); this.timer = 0; }
  async fetch(req) {
    if (req.headers.get('Upgrade') !== 'websocket') return new Response(null, { status: 426 });
    if (this.q.size >= 500) return new Response(null, { status: 409 });
    const [client, server] = Object.values(new WebSocketPair());
    server.accept();
    const me = { ws: server, elo: 1200, name: 'Игрок', login: '', uid: '', since: Date.now(), ready: false };
    this.q.set(server, me);
    server.addEventListener('message', (ev) => this.join(me, ev.data).catch(() => this.drop(server, true)));
    server.addEventListener('close', () => this.drop(server));
    server.addEventListener('error', () => this.drop(server));
    return new Response(null, { status: 101, webSocket: client });
  }
  async join(me, msg) {
    if (me.ready || typeof msg !== 'string' || msg.length > 600) return;
    const b = JSON.parse(msg);
    if (!b || b.t !== 'join') return;
    me.name = clean(b.name, 24) || 'Игрок';
    me.elo = Math.max(100, Math.min(4000, Math.round(+b.elo) || 1200));
    me.uid = typeof b.uid === 'string' && /^[a-z0-9]{20}$/.test(b.uid) ? b.uid : '';
    if (typeof b.token === 'string' && /^[0-9a-f]{64}$/.test(b.token) && this.env && this.env.DB) {
      const u = await this.env.DB.prepare('SELECT users.login, users.elo FROM sessions JOIN users ON users.id = sessions.user WHERE sessions.hash = ?1 AND sessions.t > ?2').bind(await sha(b.token), Date.now() - SESSION).first();
      if (u) { me.login = u.login; me.elo = u.elo; }
    }
    if (!this.q.has(me.ws)) return;
    me.ready = true; me.since = Date.now();
    this.pair();
    if (!this.timer) this.timer = setInterval(() => this.pair(), 2000);
  }
  span(p, now) { return Math.min(800, 100 + (now - p.since) / 40); }
  pair(now = Date.now()) {
    const list = [...this.q.values()].filter((p) => p.ready).sort((a, b) => a.since - b.since), used = new Set();
    for (const a of list) {
      if (used.has(a)) continue;
      let best = null, bd = Infinity;
      for (const b of list) {
        if (b === a || used.has(b) || (a.login && a.login === b.login) || (a.uid && a.uid === b.uid)) continue;
        const d = Math.abs(a.elo - b.elo);
        if (d <= Math.max(this.span(a, now), this.span(b, now)) && d < bd) { best = b; bd = d; }
      }
      if (!best) continue;
      used.add(a); used.add(best);
      const room = Array.from(crypto.getRandomValues(new Uint8Array(16)), (v) => ROOM[v % 32]).join('');
      this.send(a, { t: 'match', room, role: 'host', foe: { name: best.name, elo: best.elo } });
      this.send(best, { t: 'match', room, role: 'guest', foe: { name: a.name, elo: a.elo } });
      this.drop(a.ws, true); this.drop(best.ws, true);
    }
    const left = [...this.q.values()].filter((p) => p.ready);
    left.forEach((p) => this.send(p, { t: 'wait', n: left.length, span: Math.round(this.span(p, now)) }));
    if (!this.q.size && this.timer) { clearInterval(this.timer); this.timer = 0; }
  }
  send(p, o) { try { p.ws.send(JSON.stringify(o)); } catch (e) { /* уже закрыт */ } }
  drop(ws, close) { this.q.delete(ws); if (close) try { ws.close(1000); } catch (e) { /* уже закрыт */ } }
}
export default {
  async fetch(req, env, ctx) {
    const relay = /^\/relay\/([a-z0-9]{12})$/.exec(new URL(req.url).pathname);
    if (relay && env.RELAY) return env.RELAY.get(env.RELAY.idFromName(relay[1])).fetch(req);
    const watch = /^\/watch\/([a-z0-9]{20})(\/host)?$/.exec(new URL(req.url).pathname);
    if (watch && env.WATCH) return env.WATCH.get(env.WATCH.idFromName(watch[1])).fetch(req);
    if (new URL(req.url).pathname === '/match' && env.LOBBY) return env.LOBBY.get(env.LOBBY.idFromName('global')).fetch(req);
    const send = (code, data) => new Response(data === null ? null : JSON.stringify(data), { status: code, headers: HEADERS });
    if (req.method === 'OPTIONS') return send(204, null);
    const fn = ROUTES[req.method + ' ' + new URL(req.url).pathname];
    if (!fn) return send(404, { error: 'Нет такого адреса' });
    try { return send(200, await fn(env.DB, req, env, ctx)); } catch (e) {
      if (e instanceof Fail) return send(e.code, { error: e.message });
      console.error(e); return send(500, { error: 'Сервер не справился, попробуйте ещё раз' });
    }
  }
};

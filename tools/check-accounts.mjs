// Проверка аккаунтов: node tools/check-accounts.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import worker, { eloDelta } from '../server/accounts/worker.js';
import { openDb } from '../server/accounts/local.mjs';
const require = createRequire(import.meta.url);
for (const n of ['core', 'tactics', 'model', 'evalfn', 'rules', 'ai', 'engine', 'duel', 'duel-net', 'friends', 'account', 'profile']) require('../js/' + n + '.js');
const FC = globalThis.FC, env = { DB: openDb() }, sql = env.DB.sql;
const call = async (method, path, data, token, ip) => {
  const r = await worker.fetch(new Request('http://x' + path, { method, headers: { ...(token && { Authorization: 'Bearer ' + token }), 'CF-Connecting-IP': ip || '1.1.1.1' }, body: data && (typeof data === 'string' ? data : JSON.stringify(data)) }), env);
  return { code: r.status, ...(r.status === 204 ? {} : await r.json()) };
};
const key = (c) => c.repeat(64), room = (c) => c.repeat(16) + '-1';

for (let a = 100; a <= 4000; a += 130) for (let b = 100; b <= 4000; b += 170) for (const r of [0, 0.5, 1]) assert.equal(eloDelta(a, b, r), FC.Duel.eloDelta(a, b, r));

// регистрация и вход
sql.exec("INSERT INTO grants VALUES ('boss', 2000)");
const boss = await call('POST', '/api/register', { login: ' Boss ', key: key('a'), uid: 'abcdefghijkmnpqrstuv' });
assert.deepEqual(boss.user, { login: 'boss', uid: 'abcdefghijkmnpqrstuv', elo: 2000, games: 0, wins: 0, draws: 0, losses: 0 });
const pal = await call('POST', '/api/register', { login: 'pal', key: key('b'), uid: 'abcdefghijkmnpqrstuv' });
assert.equal(pal.user.elo, 1200); assert.notEqual(pal.user.uid, boss.user.uid); assert.ok(FC.Friends.isUid(pal.user.uid));
assert.equal((await call('POST', '/api/register', { login: 'BOSS', key: key('c') })).code, 409);
for (const bad of [{ login: 'ab', key: key('a') }, { login: 'имя', key: key('a') }, { login: 'okay', key: 'x' }, { login: {}, key: key('a') }, '[', 'null', '1']) assert.equal((await call('POST', '/api/register', bad)).code, 400);
assert.equal((await call('POST', '/api/register', 'x'.repeat(3000))).code, 413);
assert.equal((await call('POST', '/api/login', { login: 'boss', key: key('b') })).code, 403);
assert.equal((await call('POST', '/api/login', { login: 'nobody', key: key('b') })).code, 403);
const again = await call('POST', '/api/login', { login: 'boss', key: key('a') });
assert.equal(again.code, 200); assert.equal((await call('GET', '/api/me', null, again.token)).user.elo, 2000);
assert.equal((await call('POST', '/api/logout', {}, again.token)).code, 200);
assert.equal((await call('GET', '/api/me', null, again.token)).code, 401);
assert.equal((await call('GET', '/api/me')).code, 401);
const dump = JSON.stringify([sql.prepare('SELECT * FROM users').all(), sql.prepare('SELECT * FROM sessions').all()]);
assert.ok(!dump.includes(key('a')) && !dump.includes(boss.token), 'ни ключей, ни токенов в открытом виде');
for (let i = 0; i < 10; i++) await call('POST', '/api/login', { login: 'pal', key: key('0') }, null, '9.9.9.9');
assert.equal((await call('POST', '/api/login', { login: 'pal', key: key('b') }, null, '9.9.9.9')).code, 429);
assert.equal((await call('POST', '/api/login', { login: 'pal', key: key('b') }, null, '8.8.8.8')).code, 200, 'перебор с чужого адреса не запирает владельца');

// матч: нужны оба подтверждения, считается один раз
const say = (who, id, side, result) => call('POST', '/api/match', { id, side, result }, who.token);
assert.equal((await say(pal, room('a'), 1, 1)).state, 'wait');
assert.equal((await call('GET', '/api/me', null, pal.token)).user.elo, 1200);
let r = await say(boss, room('a'), 0, 0);
assert.deepEqual([r.state, r.delta, r.user.elo, r.user.losses], ['done', -32, 1968, 1]);
for (let i = 0; i < 3; i++) { r = await say(pal, room('a'), 1, 1); assert.deepEqual([r.state, r.delta, r.user.elo, r.user.games, r.user.wins], ['done', 32, 1232, 1, 1]); }
await say(boss, room('b'), 0, 0.5); r = await say(pal, room('b'), 1, 0.5); assert.equal(r.user.draws, 1); assert.ok(r.delta > 0);
const both = await Promise.all([say(boss, room('c'), 1, 1), say(pal, room('c'), 0, 0)]);
assert.ok(both.some((x) => x.state === 'done')); assert.equal((await call('GET', '/api/me', null, boss.token)).user.games, 3);
// спор, игра с самим собой, посторонний, мусор
await say(boss, room('d'), 0, 1); assert.equal((await say(pal, room('d'), 1, 1)).state, 'void');
await say(boss, room('e'), 0, 1); assert.equal((await say(boss, room('e'), 1, 0)).code, 409);
const alien = await call('POST', '/api/register', { login: 'alien', key: key('d') });
assert.equal((await say(alien, room('a'), 0, 1)).code, 409); assert.equal((await say(alien, 'zz', 0, 1)).code, 400); assert.equal((await say(alien, room('f'), 0, 2)).code, 400);
assert.equal((await say({ token: key('e') }, room('f'), 0, 1)).code, 401);
const [a, b] = [boss, pal].map((u) => sql.prepare('SELECT elo FROM users WHERE login = ?').get(u.user.login).elo); assert.equal(a + b, 3200, 'сумма рейтингов не меняется');
const list = Object.values(await call('GET', '/api/top')).filter((x) => x && x.login); assert.deepEqual(Object.keys(list[0]), ['login', 'elo', 'games']);
assert.equal((await call('OPTIONS', '/api/me')).code, 204); assert.equal((await call('GET', '/x')).code, 404);

// браузерная часть: ключ зависит от логина, а результат без сети не теряется
const store = {}; globalThis.localStorage = { getItem: (k) => store[k] || null, setItem: (k, v) => { store[k] = v; } };
let net = true;
globalThis.fetch = async (url, o) => { if (!net) throw new Error('нет сети'); return worker.fetch(new Request(url, o), env); };
FC.Profile.load(); FC.Account.url = 'http://x'; const A = FC.Account, P = FC.Profile;
assert.notEqual(await A.key('one', 'password1'), await A.key('two', 'password1'));
const idle = async () => { for (let i = 0; i < 20; i++) await new Promise((f) => setTimeout(f, 5)); };
await assert.rejects(A.register('me', 'password1'), /Логин/); await assert.rejects(A.register('player', 'short'), /Пароль/);
const was = P.cur().uid; P.cur().eloD = 3999;
await A.register('Player', 'password1'); await idle();
assert.equal(A.me().login, 'player'); assert.equal(P.cur().eloD, 1200, 'рейтинг берётся с сервера'); assert.equal(P.cur().uid, was); assert.equal(FC.Friends.card().login, 'player');
P.addRecent({ id: room('g'), elo: { before: 1200, after: 1216, delta: 16 } }); net = false; A.report(room('g'), 0, 1); await idle();
assert.equal(A.me().sent.length, 1); net = true; await say(alien, room('g'), 1, 0); await A.sync(); await idle();
assert.equal(A.me().sent.length, 0); assert.deepEqual(P.findRecent(room('g')).elo, { before: 1200, after: 1216, delta: 16 }); assert.equal(P.cur().eloD, 1216);
A.logout(); assert.equal(A.me(), null); assert.equal(FC.Friends.card().login, '');
await assert.rejects(A.login('player', 'password2'), /Неверный/);
const id1 = P.data.current; await A.register('second', 'password1'); assert.notEqual(P.data.current, id1, 'у каждого аккаунта свой профиль');
A.logout(); await A.login('player', 'password1'); assert.equal(P.data.current, id1);
console.log('PASS регистрация, вход, подтверждение результата, споры, перебор паролей, работа без сети');
process.exit(0);

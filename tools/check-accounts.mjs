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
const list = Object.values(await call('GET', '/api/top')).filter((x) => x && x.login); assert.deepEqual(Object.keys(list[0]), ['login', 'elo', 'games', 'wins', 'draws', 'losses', 'avatar', 'country', 'club', 'role', 'og']);
assert.equal((await call('OPTIONS', '/api/me')).code, 204); assert.equal((await call('GET', '/x')).code, 404);

// браузерная часть: ключ зависит от логина, а результат без сети не теряется
const store = {}; globalThis.localStorage = { getItem: (k) => store[k] || null, setItem: (k, v) => { store[k] = v; } };
let net = true;
const nodeFetch = globalThis.fetch; // настоящий fetch — для проверки Discord ниже
globalThis.fetch = async (url, o) => { if (!net) throw new Error('нет сети'); return worker.fetch(new Request(url, o), env); };
FC.Profile.load(); FC.Account.url = 'http://x'; const A = FC.Account, P = FC.Profile;
assert.notEqual(await A.key('one', 'password1'), await A.key('two', 'password1'));
const idle = async () => { for (let i = 0; i < 20; i++) await new Promise((f) => setTimeout(f, 5)); };
await assert.rejects(A.register('me', 'password1'), /Логин/); await assert.rejects(A.register('player', 'short'), /Пароль/);
const was = P.cur().uid; P.cur().elo = 3999;
await A.register('Player', 'password1'); await idle();
assert.equal(A.me().login, 'player'); assert.equal(P.cur().elo, 1200, 'рейтинг берётся с сервера'); assert.equal(P.cur().uid, was); assert.equal(FC.Friends.card().login, 'player');
P.addRecent({ id: room('g'), elo: { before: 1200, after: 1216, delta: 16 } }); net = false; A.report(room('g'), 0, 1); await idle();
A.report(room('g'), 0, 1); assert.equal(A.me().sent.length, 1); net = true; await say(alien, room('g'), 1, 0); await A.sync(); await idle();
assert.equal(A.me().sent.length, 0); assert.deepEqual(P.findRecent(room('g')).elo, { before: 1200, after: 1216, delta: 16 }); assert.equal(P.cur().elo, 1216);
assert.equal(P.findRecent(room('g')).ratingState, 'done');
A.logout(); assert.equal(A.me(), null); assert.equal(FC.Friends.card().login, '');
await assert.rejects(A.login('player', 'password2'), /Неверный/);
const id1 = P.data.current; await A.register('second', 'password1'); assert.notEqual(P.data.current, id1, 'у каждого аккаунта свой профиль');
A.logout(); await A.login('player', 'password1'); assert.equal(P.data.current, id1);
// профиль, общий рейтинг за матчи с ИИ, топ и дебюты с обсуждением
{
  const u1 = await call('POST', '/api/register', { login: 'cardy', key: key('d') }, null, '7.7.7.1'), u2 = await call('POST', '/api/register', { login: 'other', key: key('e') }, null, '7.7.7.2');
  const card = await call('POST', '/api/card', { avatar: 'v1|plain|/9j/AAAA', country: 'KZ', club: 'Клуб <b>', role: 'MID', about: 'привет\u0000 мир', extra: 1 }, u1.token);
  assert.deepEqual(card.card, { avatar: 'v1|plain|/9j/AAAA', country: 'KZ', club: 'Клуб b', role: 'MID', about: 'привет мир' });
  assert.deepEqual((await call('POST', '/api/card', { avatar: '<img>', country: 'kz', role: 'BOSS' }, u1.token)).card, { avatar: '', country: '', club: '', role: '', about: '' });
  await call('POST', '/api/card', { avatar: 'v1|plain|/9j/AAAA', country: 'KZ' }, u1.token);
  assert.equal((await call('GET', '/api/me', null, u1.token)).card.avatar, 'v1|plain|/9j/AAAA');
  const rate = (d, r, id) => call('POST', '/api/rate', { id, delta: d, result: r }, u1.token);
  assert.equal((await rate(12, 1, 'game-1')).user.elo, 1212);
  assert.equal((await rate(12, 1, 'game-1')).user.elo, 1212, 'повтор отчёта не засчитывается');
  assert.equal((await rate(-200, 0, 'game-2')).code, 400);
  const st = (await rate(-5, 0, 'game-3')).user; assert.equal(st.elo, 1207); assert.equal(st.games, 2); assert.equal(st.losses, 1);
  const list = await call('GET', '/api/top');
  const row = Object.values(list).find((r) => r && r.login === 'cardy');
  assert.ok(row && row.avatar === 'v1|plain|/9j/AAAA' && row.country === 'KZ' && !('uid' in row) && !('hash' in row), 'в топе нет закрытых данных');
  assert.equal((await call('GET', '/api/player?login=cardy')).player.club, '');
  assert.equal((await call('GET', '/api/player?login=nobody')).code, 404);
  const phases = [{ orders: { 1: { tx: 3, ty: 4 } } }];
  assert.equal((await call('POST', '/api/debut', { name: '', mode: '5v5', formation: 'Ромб', data: { phases } }, u1.token)).code, 400);
  assert.equal((await call('POST', '/api/debut', { name: 'x', mode: '9v9', formation: 'Ромб', data: { phases } }, u1.token)).code, 400);
  assert.equal((await call('POST', '/api/debut', { name: 'x', mode: '5v5', formation: 'Ромб', data: { phases } })).code, 401);
  const d = await call('POST', '/api/debut', { name: 'Стенка <слева>', about: 'Быстрый выход', mode: '5v5', formation: 'Ромб 1-2-1', data: { phases, own: true } }, u1.token);
  assert.ok(d.id > 0);
  assert.equal((await call('GET', '/api/debuts?mode=5v5')).list[0].name, 'Стенка слева');
  assert.equal((await call('GET', '/api/debuts?mode=11v11')).list.length, 0);
  assert.deepEqual(await call('POST', '/api/debut/like', { id: d.id }, u2.token), { code: 200, likes: 1, liked: true });
  assert.deepEqual(await call('POST', '/api/debut/like', { id: d.id }, u2.token), { code: 200, likes: 0, liked: false });
  await call('POST', '/api/debut/like', { id: d.id }, u2.token);
  await call('POST', '/api/debut/comment', { id: d.id, text: 'Работает против прессинга' }, u2.token);
  assert.equal((await call('POST', '/api/debut/comment', { id: d.id, text: '   ' }, u2.token)).code, 400);
  const one = await call('GET', '/api/debut?id=' + d.id, null, u2.token);
  assert.equal(one.liked, true); assert.equal(one.debut.likes, 1); assert.equal(one.debut.comments, 1); assert.deepEqual(one.debut.data.phases, phases);
  assert.equal(one.comments[0].login, 'other'); assert.ok(!('user' in one.debut));
  assert.equal((await call('POST', '/api/comment/delete', { id: one.comments[0].id }, boss.token)).code, 404, 'чужой комментарий не удалить');
  assert.equal((await call('POST', '/api/comment/delete', { id: one.comments[0].id }, u1.token)).code, 200, 'автор дебюта чистит обсуждение');
  assert.equal((await call('POST', '/api/debut/delete', { id: d.id }, u2.token)).code, 404, 'чужой дебют не удалить');
  assert.equal((await call('POST', '/api/debut/delete', { id: d.id }, u1.token)).code, 200);
  assert.equal((await call('GET', '/api/debut?id=' + d.id)).code, 404);
  assert.equal((await call('POST', '/api/debut', { name: 'big', mode: '5v5', formation: 'Ромб', data: { phases: [{ orders: { 1: { tx: 'x'.repeat(13000) } } }] } }, u1.token)).code, 400);
}
console.log('PASS профиль, общий рейтинг, топ, дебюты, лайки и обсуждение');

// гениальные ходы для витрины и подбор соперника
{
  const u1 = await call('POST', '/api/register', { login: 'brill', key: key('f') }, null, '7.7.7.7');
  const u2 = await call('POST', '/api/register', { login: 'brill2', key: key('9') }, null, '7.7.7.8');
  const xs = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], pl = xs.map((v, i) => [i < 5 ? 0 : 1, i + 1, 'ST']);
  const good = { mode: '5v5', data: { u: 2, pl, desc: 'Пас вразрез', anim: { from: { x: xs, y: xs }, to: { x: xs, y: xs }, ball: [] } } };
  assert.equal((await call('POST', '/api/brilliant', good)).code, 401, 'без входа не публикуется');
  assert.equal((await call('POST', '/api/brilliant', { ...good, mode: '9v9' }, u1.token)).code, 400);
  assert.equal((await call('POST', '/api/brilliant', { mode: '5v5', data: { ...good.data, u: 40 } }, u1.token)).code, 400);
  assert.equal((await call('POST', '/api/brilliant', { mode: '5v5', data: { ...good.data, anim: { from: { x: ['a'], y: xs }, to: { x: xs, y: xs } } } }, u1.token)).code, 400);
  const b = await call('POST', '/api/brilliant', good, u1.token);
  assert.ok(b.id > 0);
  const list = (await call('GET', '/api/brilliant')).list;
  assert.equal(list[0].login, 'brill'); assert.equal(list[0].data.desc, 'Пас вразрез'); assert.ok(!('user' in list[0]));
  assert.equal((await call('POST', '/api/brilliant/delete', { id: b.id }, u2.token)).code, 404, 'чужой ход не удалить');
  assert.equal((await call('POST', '/api/brilliant/delete', { id: b.id }, u1.token)).code, 200);
  for (let i = 0; i < 5; i++) await call('POST', '/api/brilliant', good, u1.token);
  assert.equal((await call('POST', '/api/brilliant', good, u1.token)).code, 429, 'не больше 5 в сутки');

  // подбор: поддельные сокеты, сама логика очереди
  const { Lobby } = await import('../server/accounts/worker.js');
  const L = new Lobby({}, env), sent = new Map();
  const sock = (name) => { const ws = { name, closed: false, send: (m) => sent.get(ws).push(JSON.parse(m)), close() { this.closed = true; } }; sent.set(ws, []); return ws; };
  const add = async (name, elo, extra) => { const ws = sock(name); L.q.set(ws, { ws, elo: 1200, name: '', login: '', uid: '', since: 0, ready: false }); await L.join(L.q.get(ws), JSON.stringify({ t: 'join', name, elo, ...extra })); return ws; };
  const a = await add('Аня', 1200), far = await add('Далеко', 1900);
  assert.ok(!sent.get(a).some((m) => m.t === 'match'), 'далёкий по рейтингу сразу не подходит');
  assert.equal(sent.get(a).at(-1).n, 2, 'видно, сколько людей в поиске');
  const b2 = await add('Боря', 1260);
  const ma = sent.get(a).find((m) => m.t === 'match'), mb = sent.get(b2).find((m) => m.t === 'match');
  assert.ok(ma && mb && ma.room === mb.room && /^[a-z2-9]{16}$/.test(ma.room), 'близкие по рейтингу получили одну комнату');
  assert.deepEqual([ma.role, mb.role], ['host', 'guest']); assert.equal(ma.foe.name, 'Боря'); assert.equal(mb.foe.elo, 1200);
  assert.ok(a.closed && b2.closed && !far.closed); assert.equal(L.q.size, 1);
  L.drop(far, true);
  const twin = await add('Клон', 1900, { uid: 'abcdefghijkmnpqrstuv' }), twin2 = await add('Клон', 1900, { uid: 'abcdefghijkmnpqrstuv' });
  assert.ok(!sent.get(twin).some((m) => m.t === 'match'), 'сам с собой не играет');
  const logged = await add('Чужой', 3000, { token: u2.token });
  assert.equal(L.q.get(logged).elo, 1200, 'у вошедшего рейтинг берётся из базы');
  L.q.get(twin).since = Date.now() - 60000; L.pair();
  assert.ok(sent.get(twin).some((m) => m.t === 'match') && sent.get(logged).some((m) => m.t === 'match'), 'чем дольше ждут, тем шире окно');
  [twin2].forEach((w) => L.drop(w, true)); L.pair();
  assert.equal(L.timer, 0, 'пустая очередь не крутит таймер');
}
console.log('PASS гениальные ходы и подбор соперника');

// записи партий, «жаркие» партии, ходы за 48 часов, основатели
{
  const u1 = await call('POST', '/api/register', { login: 'gamer', key: key('7') }, null, '8.8.8.1');
  const xs = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], turn = { anim: { from: { x: xs, y: xs }, to: { x: xs, y: xs }, ball: [] }, events: [{ type: 'pass', text: 'Пас' }], h: { minute: 1, score: [0, 0] } };
  // счёт 2:1 — в записи три хода с голом (goalFor), а у последнего хода счёт после него
  const turnsOf = (n) => Array.from({ length: n }, (_, i) => Object.assign({}, turn, i === 2 || i === 4 ? { goalFor: 0 } : i === 5 ? { goalFor: 1 } : {}, i === n - 1 ? { h: { minute: 9, score: [2, 1] } } : {}));
  const rec = (brill, n = 16) => ({ mode: '5v5', rules: 'cup', vs: 'ИИ «Ладья»', side: 0, score: [2, 1], brill, data: { cfg: { mode: '5v5', rules: 'cup' }, names: ['gamer', 'ИИ'], turns: turnsOf(n) } });
  // правдоподобие записи: счёт, бег за ход, поле, число гениальных ходов
  assert.equal((await call('POST', '/api/game', { ...rec(3), score: [5, 1] }, u1.token)).code, 400, 'счёт не сходится с голами');
  const jump = turnsOf(16); jump[3] = { ...turn, anim: { from: { x: xs, y: xs }, to: { x: xs.map((v, i) => (i === 2 ? v + 25 : v)), y: xs }, ball: [] } };
  assert.equal((await call('POST', '/api/game', { ...rec(3), data: { turns: jump } }, u1.token)).code, 400, 'игрок пролетел 25 м за ход');
  const out = turnsOf(16); out[1] = { ...turn, anim: { from: { x: xs, y: xs.map((v) => v + 40) }, to: { x: xs, y: xs.map((v) => v + 40) }, ball: [] } };
  assert.equal((await call('POST', '/api/game', { ...rec(3), data: { turns: out } }, u1.token)).code, 400, 'игроки за пределами поля');
  assert.equal((await call('POST', '/api/game', rec(17), u1.token)).code, 400, 'гениальных ходов больше, чем ходов');
  assert.equal((await call('POST', '/api/game', { ...rec(3), mode: '11v11' }, u1.token)).code, 400, 'в 11×11 игроков 22, а не 10');
  assert.equal((await call('POST', '/api/game', rec(3))).code, 401, 'без входа не записать');
  assert.equal((await call('POST', '/api/game', { ...rec(3), mode: '9v9' }, u1.token)).code, 400);
  assert.equal((await call('POST', '/api/game', rec(3, 2), u1.token)).code, 400, 'слишком короткая');
  assert.equal((await call('POST', '/api/game', { ...rec(3), score: [1] }, u1.token)).code, 400);
  assert.equal((await call('POST', '/api/game', { ...rec(3), data: { turns: Array(8).fill({ anim: { from: { x: ['a'] }, to: { x: xs } } }) } }, u1.token)).code, 400);
  // о «жаркой» партии сервер пишет в Discord, если задан DISCORD_WEBHOOK (здесь не задан — и ничего не ломается)
  const g1 = await call('POST', '/api/game', rec(3), u1.token), g2 = await call('POST', '/api/game', rec(12), u1.token);
  assert.ok(g1.id > 0 && g2.id > g1.id);
  const mine = (await call('GET', '/api/games?login=GAMER')).list;
  assert.equal(mine.length, 2); assert.equal(mine[0].score, '2:1'); assert.equal(mine[0].turns, 16); assert.ok(!('data' in mine[0]) && !('user' in mine[0]));
  const hot = (await call('GET', '/api/hot')).list;
  assert.deepEqual(hot.map((g) => g.id), [g2.id], 'в жарких — только от 10 гениальных ходов');
  const one = (await call('GET', '/api/game?id=' + g2.id)).game;
  assert.equal(one.data.turns.length, 16); assert.equal(one.brill, 12); assert.equal(one.login, 'gamer');
  assert.equal((await call('GET', '/api/game?id=999999')).code, 404);
  // Discord: о «жаркой» партии уходит одно сообщение со ссылкой, без упоминаний
  {
    const { createServer } = await import('node:http'), got = [];
    const hook = createServer((q, s) => { let b = ''; q.on('data', (c) => (b += c)); q.on('end', () => { got.push(JSON.parse(b)); s.end('ok'); }); });
    await new Promise((ok) => hook.listen(0, '127.0.0.1', ok));
    env.DISCORD_WEBHOOK = 'http://127.0.0.1:' + hook.address().port + '/hook'; env.SITE_URL = 'https://example.test/ml/';
    const stub = globalThis.fetch; globalThis.fetch = (url, o) => (String(url).startsWith(env.DISCORD_WEBHOOK) ? nodeFetch(url, o) : stub(url, o));
    const g3 = await call('POST', '/api/game', { ...rec(11), vs: '@everyone' }, u1.token);
    await call('POST', '/api/game', rec(4), u1.token);
    for (let i = 0; i < 50 && got.length < 1; i++) await new Promise((ok) => setTimeout(ok, 20));
    delete env.DISCORD_WEBHOOK; delete env.SITE_URL; hook.close(); globalThis.fetch = stub;
    assert.equal(got.length, 1, 'только о партии с 10+ гениальными ходами');
    assert.ok(got[0].content.includes('https://example.test/ml/#game=' + g3.id) && got[0].content.includes('💎 11') && got[0].content.includes('2:1'));
    assert.deepEqual(got[0].allowed_mentions, { parse: [] });
    await call('POST', '/api/game', rec(3), u1.token);
  }
  assert.equal((await call('POST', '/api/game', 'x'.repeat(910000), u1.token)).code, 413);
  const marked = rec(12, 6);
  marked.data.turns = marked.data.turns.map(t => ({ ...t, marks: [[1,2],[6,2],[2,1]] }));
  const saved = await call('POST', '/api/game', marked, u1.token);
  assert.ok(saved.id && (await call('GET', '/api/hot')).list.some(g => g.id === saved.id && g.brill === 12));
  assert.equal((await call('POST', '/api/game', { ...marked, brill: 13 }, u1.token)).code, 400);
  marked.data.turns[0].marks[0][0] = 6;
  assert.equal((await call('POST', '/api/game', marked, u1.token)).code, 400);
  // за 48 часов: старый ход не показывается
  const xs10 = xs, pl = xs.map((v, i) => [i < 5 ? 0 : 1, i + 1, 'ST']);
  await call('POST', '/api/brilliant', { mode: '5v5', data: { u: 1, pl, anim: { from: { x: xs10, y: xs10 }, to: { x: xs10, y: xs10 }, ball: [] } } }, u1.token);
  sql.exec("UPDATE brilliant SET t = t - 3 * 86400000 WHERE id = (SELECT MAX(id) FROM brilliant)");
  const recent = (await call('GET', '/api/brilliant?h=48')).list, all = (await call('GET', '/api/brilliant')).list;
  assert.ok(all.length > recent.length && recent.every((b) => Date.now() - b.t < 48 * 3600000));
  // основатели: первые 10 аккаунтов, с номерами
  const top = Object.values(await call('GET', '/api/top')).filter((r) => r && r.login);
  const ogs = top.filter((r) => r.og != null).map((r) => r.og).sort((a, b) => a - b);
  assert.deepEqual(ogs, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].slice(0, ogs.length)); assert.ok(ogs.length === Math.min(10, top.length));
  assert.equal(top.find((r) => r.login === 'boss').og, 1);
  assert.equal((await call('GET', '/api/player?login=boss')).player.og, 1);
  assert.equal(mine[0].og == null, top.findIndex((r) => r.login === 'gamer') < 0 || top.find((r) => r.login === 'gamer').og == null);
}
console.log('PASS записи партий, жаркие партии, ходы за 48 часов, основатели');
console.log('PASS регистрация, вход, подтверждение результата, споры, перебор паролей, работа без сети');
process.exit(0);

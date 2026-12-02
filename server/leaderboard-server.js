// Шах и Гол — сервер для публикации: раздаёт игру и хранит онлайн-таблицу лидеров.
// Запуск: node server/leaderboard-server.js [порт]   (по умолчанию 8080)
// В настройках игры укажите адрес сервера, например http://localhost:8080
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = +(process.argv[2] || process.env.PORT || 8080);
const ROOT = path.resolve(__dirname, '..');
const DB = path.join(__dirname, 'leaderboard.json');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json', '.svg': 'image/svg+xml' };

let board = {};
try { board = JSON.parse(fs.readFileSync(DB, 'utf8')); } catch (e) { board = {}; }
let saveTimer = null;
const save = () => { clearTimeout(saveTimer); saveTimer = setTimeout(() => fs.writeFile(DB, JSON.stringify(board), () => {}), 300); };

function send(res, code, body, type) {
  res.writeHead(code, { 'Content-Type': type || 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' });
  res.end(body);
}
const clean = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u001f<>]/g, '').slice(0, n);
const num = (v, lo, hi) => { v = Number(v); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v * 10) / 10)) : 0; };

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (req.method === 'OPTIONS') return send(res, 204, '');
  if (url.pathname === '/api/top' && req.method === 'GET') {
    const limit = Math.min(500, Math.max(1, +(url.searchParams.get('limit') || 100)));
    const rows = Object.values(board).sort((a, b) => b.elo - a.elo).slice(0, limit);
    return send(res, 200, JSON.stringify(rows));
  }
  if (url.pathname === '/api/score' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => { body += c; if (body.length > 4096) req.destroy(); });
    req.on('end', () => {
      try {
        const d = JSON.parse(body);
        const id = clean(d.id, 40);
        if (!id) return send(res, 400, '{"error":"id"}');
        board[id] = {
          id, name: clean(d.name, 24) || 'Игрок', elo: num(d.elo, 0, 4000), games: num(d.games, 0, 1e6),
          wins: num(d.wins, 0, 1e6), draws: num(d.draws, 0, 1e6), losses: num(d.losses, 0, 1e6), bestAcc: num(d.bestAcc, 0, 100),
          eloT: num(d.eloT, 0, 4000), gamesT: num(d.gamesT, 0, 1e6), bestAccT: num(d.bestAccT, 0, 100), t: Date.now()
        };
        save();
        send(res, 200, '{"ok":true}');
      } catch (e) { send(res, 400, '{"error":"json"}'); }
    });
    return;
  }
  // статика
  let p = decodeURIComponent(url.pathname);
  if (p === '/') p = '/index.html';
  const file = path.resolve(ROOT, '.' + p);
  if (!file.startsWith(ROOT + path.sep) || file.includes(path.sep + 'server' + path.sep)) return send(res, 403, 'Forbidden', 'text/plain');
  fs.readFile(file, (err, data) => {
    if (err) return send(res, 404, 'Not found', 'text/plain');
    send(res, 200, data, TYPES[path.extname(file)] || 'application/octet-stream');
  });
}).listen(PORT, () => console.log('Шах и Гол: http://localhost:' + PORT));

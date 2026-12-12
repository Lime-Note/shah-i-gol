// Сервер аккаунтов без Cloudflare: база в памяти или файле. Нужен для проверок (Node 22.13 и новее).
// Запуск: node server/accounts/local.mjs [порт] [файл базы]
import { DatabaseSync } from 'node:sqlite';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import worker from './worker.js';

// То немногое из D1, чем пользуется worker.js.
export function openDb(file = ':memory:') {
  const sql = new DatabaseSync(file);
  sql.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));
  const prepare = (text) => {
    let args = {};
    const st = sql.prepare(text), self = {
      bind(...a) { args = Object.fromEntries(a.map((v, i) => ['?' + (i + 1), v])); return self; },
      exec: () => st.all(args), first: async () => st.get(args) || null, all: async () => ({ results: st.all(args) }), run: async () => st.run(args)
    };
    return self;
  };
  return {
    sql, prepare,
    async batch(list) { sql.exec('BEGIN'); try { const r = list.map((s) => ({ results: s.exec() })); sql.exec('COMMIT'); return r; } catch (e) { sql.exec('ROLLBACK'); throw e; } }
  };
}
export async function answer(req, res, env) {
  const parts = []; for await (const c of req) parts.push(c);
  const r = await worker.fetch(new Request('http://local' + req.url, { method: req.method, headers: req.headers, body: parts.length ? Buffer.concat(parts) : undefined }), env);
  res.writeHead(r.status, Object.fromEntries(r.headers)); res.end(Buffer.from(await r.arrayBuffer()));
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const env = { DB: openDb(process.argv[3]) }, port = +process.argv[2] || 8787;
  createServer((req, res) => answer(req, res, env)).listen(port, '127.0.0.1', () => console.log('http://localhost:' + port));
}

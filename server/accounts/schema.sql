-- Шах и Гол: аккаунты и Эло матчей с друзьями (Cloudflare D1 / SQLite).
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT, login TEXT NOT NULL UNIQUE, uid TEXT NOT NULL UNIQUE,
  salt TEXT NOT NULL, hash TEXT NOT NULL, elo INTEGER NOT NULL DEFAULT 1200,
  games INTEGER NOT NULL DEFAULT 0, wins INTEGER NOT NULL DEFAULT 0, draws INTEGER NOT NULL DEFAULT 0, losses INTEGER NOT NULL DEFAULT 0,
  t INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS users_elo ON users (elo);
CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, user INTEGER NOT NULL, t INTEGER NOT NULL);
-- w, b — игроки; rw, rb — что каждый сообщил о своём результате; done: 0 ждём, 1 засчитан, 2 спорный
CREATE TABLE IF NOT EXISTS matches (id TEXT PRIMARY KEY, w INTEGER, b INTEGER, rw REAL, rb REAL, done INTEGER NOT NULL DEFAULT 0, dw INTEGER, db INTEGER, t INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS tries (k TEXT PRIMARY KEY, n INTEGER NOT NULL, t INTEGER NOT NULL);
-- начальный рейтинг для отдельных логинов, если он не 1200
CREATE TABLE IF NOT EXISTS grants (login TEXT PRIMARY KEY, elo INTEGER NOT NULL);
-- карточка профиля: аватар (номер картинки:цвета), страна, клуб, позиция, о себе
CREATE TABLE IF NOT EXISTS cards (user INTEGER PRIMARY KEY, avatar TEXT NOT NULL DEFAULT '', country TEXT NOT NULL DEFAULT '', club TEXT NOT NULL DEFAULT '', role TEXT NOT NULL DEFAULT '', about TEXT NOT NULL DEFAULT '', t INTEGER NOT NULL);
-- отчёты о рейтинговых матчах с ИИ, чтобы повтор не засчитывался дважды
CREATE TABLE IF NOT EXISTS rated (user INTEGER NOT NULL, id TEXT NOT NULL, t INTEGER NOT NULL, PRIMARY KEY (user, id));
-- дебюты, которыми делятся игроки, их лайки и обсуждение
CREATE TABLE IF NOT EXISTS debuts (id INTEGER PRIMARY KEY AUTOINCREMENT, user INTEGER NOT NULL, name TEXT NOT NULL, about TEXT NOT NULL DEFAULT '', mode TEXT NOT NULL, formation TEXT NOT NULL, data TEXT NOT NULL, likes INTEGER NOT NULL DEFAULT 0, comments INTEGER NOT NULL DEFAULT 0, t INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS debuts_t ON debuts (t);
CREATE TABLE IF NOT EXISTS likes (debut INTEGER NOT NULL, user INTEGER NOT NULL, PRIMARY KEY (debut, user));
CREATE TABLE IF NOT EXISTS comments (id INTEGER PRIMARY KEY AUTOINCREMENT, debut INTEGER NOT NULL, user INTEGER NOT NULL, text TEXT NOT NULL, t INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS comments_debut ON comments (debut, t);
-- гениальные ходы для витрины на главной
CREATE TABLE IF NOT EXISTS brilliant (id INTEGER PRIMARY KEY AUTOINCREMENT, user INTEGER NOT NULL, mode TEXT NOT NULL, data TEXT NOT NULL, t INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS brilliant_t ON brilliant (t);
-- Записи партий для просмотра (без приказов и оценок): последние 30 у игрока, «жаркие» (brill ≥ 10) — дольше.
CREATE TABLE IF NOT EXISTS games (id INTEGER PRIMARY KEY AUTOINCREMENT, user INTEGER NOT NULL, mode TEXT NOT NULL, rules TEXT NOT NULL DEFAULT '', vs TEXT NOT NULL DEFAULT '', score TEXT NOT NULL, side INTEGER NOT NULL DEFAULT 0, brill INTEGER NOT NULL DEFAULT 0, turns INTEGER NOT NULL DEFAULT 0, data TEXT NOT NULL, t INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS games_user ON games (user, t);
CREATE INDEX IF NOT EXISTS games_hot ON games (brill, t);

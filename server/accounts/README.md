# Сервер аккаунтов

Регистрация, вход и Эло матчей с друзьями. Работает на бесплатном тарифе Cloudflare: Worker и база D1.

## Развернуть

```
cd server/accounts
npx wrangler login
npx wrangler d1 create shahigol            # id базы вписать в wrangler.jsonc
npx wrangler d1 execute shahigol --remote --file schema.sql
npx wrangler deploy                        # адрес сервера вписать в js/account.js, поле url
```

## Как устроено

- Пароль не покидает браузер: из него и логина выводится ключ (PBKDF2, 600 000 повторов). В базе лежит только хеш ключа с солью.
- Эло меняется, когда результат одинаково сообщили оба игрока. Если ответы расходятся, матч не засчитывается.
- Накрутку двумя своими аккаунтами сервер не ловит.
- Почты нет, поэтому восстановить забытый пароль нельзя.

Начальный рейтинг для будущего логина задаёт таблица `grants`, поменять его у существующего можно так:

```
npx wrangler d1 execute shahigol --remote --command "UPDATE users SET elo = 1500 WHERE login = 'имя'"
```

Проверка без облака: `node tools/check-accounts.mjs`. Локальный сервер: `node server/accounts/local.mjs 8787`.

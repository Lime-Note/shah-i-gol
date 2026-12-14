/* MatchLab — раздел сообщества: «Зал славы» игроков и команд сцены.
   Добавлять сюда кого-либо можно ТОЛЬКО с его письменного согласия (сообщение, письмо) — дату согласия
   записывайте в поле consent. Без фотографий, логотипов и чужих материалов: только ник, команда и
   короткая подпись своими словами. Пример записи:
   { nick: 'Ник', team: 'Команда', note: 'За что благодарим', consent: '2026-12-20' } */
(function (G) {
  'use strict';
  const FC = G.FC;
  FC.Community = {
    site: 'https://rematchcis.ru/',
    hall: []
  };
  FC.Community.list = () => FC.Community.hall.filter((x) => x && x.nick && x.consent);
})(typeof window !== 'undefined' ? window : globalThis);

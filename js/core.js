/* Шах и Гол — ядро: математика, ГСЧ, конфигурация режимов, ролей, типов действий, уровней. */
(function (G) {
  'use strict';
  const FC = G.FC = G.FC || {};

  // ---------------------------------------------------------------- math
  const M = FC.M = {};
  M.clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  M.lerp = (a, b, t) => a + (b - a) * t;
  M.sig = (x) => 1 / (1 + Math.exp(-x));
  M.erf = function (x) {
    const s = x < 0 ? -1 : 1; x = Math.abs(x);
    const t = 1 / (1 + 0.3275911 * x);
    const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
    return s * y;
  };
  M.Phi = (x) => 0.5 * (1 + M.erf(x / Math.SQRT2));
  M.segDist = function (px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay; const L2 = dx * dx + dy * dy;
    let u = L2 > 1e-9 ? ((px - ax) * dx + (py - ay) * dy) / L2 : 0;
    u = u < 0 ? 0 : u > 1 ? 1 : u;
    const qx = ax + u * dx, qy = ay + u * dy;
    return { d: Math.hypot(px - qx, py - qy), u, qx, qy };
  };

  FC.rng = function (seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };
  FC.gauss = function (rng) {
    let u = 0, v = 0; while (u === 0) u = rng(); while (v === 0) v = rng();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };

  // ---------------------------------------------------------------- modes
  // Все размеры в метрах. moveR — сколько игрок пробегает за ход, dribR — с мячом.
  FC.MODES = {
    '11v11': {
      id: '11v11', title: '11 × 11', sub: 'Большое поле, классика', n: 11,
      L: 105, W: 68, goalW: 7.32, boxD: 16.5, boxW: 40.32, sixD: 5.5, sixW: 18.32, penD: 11, centerR: 9.15,
      moveR: 10, dribR: 7, passMax: 46, loftMax: 60, shotMax: 34, throwMax: 22,
      reach: 1.25, ctrlR: 1.8, tackleR: 1.9, pressR: 3.2, markR: 3.0, minSpace: 7, restDist: 9.15,
      gk: true, restNeed: 3, sigMult: 1.0, minutes: 90, futsal: false, stripes: 12
    },
    '5v5': {
      id: '5v5', title: '5 × 5', sub: 'Мини-футбол с вратарями', n: 5,
      L: 40, W: 20, goalW: 3, boxD: 6, boxW: 15.2, sixD: 0, sixW: 0, penD: 6, centerR: 3,
      moveR: 5.2, dribR: 3.7, passMax: 28, loftMax: 32, shotMax: 22, throwMax: 14,
      reach: 1.0, ctrlR: 1.3, tackleR: 1.45, pressR: 2.0, markR: 1.9, minSpace: 3.8, restDist: 5,
      gk: true, restNeed: 1, sigMult: 1.15, minutes: 40, futsal: true, stripes: 8
    },
    '4v4': {
      id: '4v4', title: '4 × 4', sub: 'Без вратарей, мини-ворота', n: 4,
      L: 32, W: 20, goalW: 1.8, boxD: 0, boxW: 0, sixD: 0, sixW: 0, penD: 0, centerR: 3,
      moveR: 4.8, dribR: 3.5, passMax: 24, loftMax: 26, shotMax: 17, throwMax: 12,
      reach: 1.0, ctrlR: 1.3, tackleR: 1.45, pressR: 2.0, markR: 1.9, minSpace: 3.5, restDist: 4,
      gk: false, restNeed: 1, sigMult: 1.9, minutes: 30, futsal: false, stripes: 8
    }
  };

  FC.RULES = {
    fifa: { id: 'fifa', title: 'По правилам FIFA', desc: 'Офсайд, ауты, угловые, удары от ворот, фолы и пенальти.' },
    street: { id: 'street', title: 'Дворовый', desc: 'Никаких офсайдов и аутов — мяч отскакивает от бортов, фолов нет. Только фантазия.' }
  };

  // ---------------------------------------------------------------- roles
  FC.ROLES = {
    GK: { name: 'Вратарь', short: 'ВРТ', line: 'GK', duty: 'Держите ворота: стойте на биссектрисе угла удара, без нужды не покидайте штрафную. Атакующие забеги — грубая ошибка.' },
    LB: { name: 'Левый защитник', short: 'ЛЗ', line: 'DEF', duty: 'Оборона фланга, страховка центральных. В атаке можно подключаться по флангу, но не бросать зону при потере.' },
    RB: { name: 'Правый защитник', short: 'ПЗ', line: 'DEF', duty: 'Оборона фланга, страховка центральных. В атаке можно подключаться по флангу, но не бросать зону при потере.' },
    CB: { name: 'Центральный защитник', short: 'ЦЗ', line: 'DEF', duty: 'Держите линию обороны и опекайте нападающих. Уход вперёд без страховки оценивается строго.' },
    LWB: { name: 'Левый латераль', short: 'ЛЛ', line: 'MID', duty: 'Весь левый фланг: и подключения, и возвраты.' },
    RWB: { name: 'Правый латераль', short: 'ПЛ', line: 'MID', duty: 'Весь правый фланг: и подключения, и возвраты.' },
    CDM: { name: 'Опорный полузащитник', short: 'ОП', line: 'MID', duty: 'Связка между обороной и атакой, перекрытие линий паса в центре.' },
    CM: { name: 'Центральный полузащитник', short: 'ЦП', line: 'MID', duty: 'Открывайтесь между линиями, поддерживайте атаку и прессинг.' },
    LM: { name: 'Левый полузащитник', short: 'ЛП', line: 'MID', duty: 'Ширина в атаке, возврат в оборону по флангу.' },
    RM: { name: 'Правый полузащитник', short: 'ПП', line: 'MID', duty: 'Ширина в атаке, возврат в оборону по флангу.' },
    LW: { name: 'Левый вингер', short: 'ЛВ', line: 'ATT', duty: 'Растягивайте оборону, ищите забегания за спину и вход в штрафную.' },
    RW: { name: 'Правый вингер', short: 'ПВ', line: 'ATT', duty: 'Растягивайте оборону, ищите забегания за спину и вход в штрафную.' },
    ST: { name: 'Нападающий', short: 'НАП', line: 'ATT', duty: 'Игра на последней линии, забегания в разрез, удары. Следите за офсайдом.' },
    FIX: { name: 'Фиксо (последний защитник)', short: 'ФИК', line: 'DEF', duty: 'Последний рубеж: страховка и опека пивота соперника.' },
    ALA: { name: 'Фланговый (ала)', short: 'АЛА', line: 'MID', duty: 'Фланг: ширина, обыгрыш, возврат.' },
    PIV: { name: 'Пивот (нападающий)', short: 'ПИВ', line: 'ATT', duty: 'Игра спиной к воротам, открывания на последней линии, удары.' }
  };
  // Насколько строго роль привязана к своей зоне (A — атака, D — оборона). tol в метрах для 105-м поля.
  FC.LINE_DISC = {
    GK: { tolA: 6, tolD: 2.6, wA: 4, wD: 9 },
    DEF: { tolA: 11, tolD: 6.5, wA: 1.1, wD: 2.2 },
    MID: { tolA: 12, tolD: 8.5, wA: 0.7, wD: 1.4 },
    ATT: { tolA: 14, tolD: 14, wA: 0.5, wD: 0.55 }
  };

  // y — поперёк (0 — левый фланг), dA/dD — глубина в блоке команды в атаке/обороне (0 — линия защиты, 1 — острие)
  FC.FORMATIONS = {
    '11v11': {
      '4-3-3': [
        { r: 'GK', n: 1 }, { r: 'LB', y: .12, dA: .32, dD: 0, n: 3 }, { r: 'CB', y: .37, dA: 0, dD: 0, n: 4 }, { r: 'CB', y: .63, dA: 0, dD: 0, n: 5 },
        { r: 'RB', y: .88, dA: .32, dD: 0, n: 2 }, { r: 'CDM', y: .5, dA: .24, dD: .24, n: 6 }, { r: 'CM', y: .3, dA: .55, dD: .45, n: 8 },
        { r: 'CM', y: .7, dA: .55, dD: .45, n: 10 }, { r: 'LW', y: .12, dA: .9, dD: .72, n: 11 }, { r: 'ST', y: .5, dA: 1, dD: .88, n: 9 },
        { r: 'RW', y: .88, dA: .9, dD: .72, n: 7 }
      ],
      '4-4-2': [
        { r: 'GK', n: 1 }, { r: 'LB', y: .12, dA: .3, dD: 0, n: 3 }, { r: 'CB', y: .37, dA: 0, dD: 0, n: 4 }, { r: 'CB', y: .63, dA: 0, dD: 0, n: 5 },
        { r: 'RB', y: .88, dA: .3, dD: 0, n: 2 }, { r: 'LM', y: .12, dA: .66, dD: .45, n: 11 }, { r: 'CM', y: .38, dA: .45, dD: .4, n: 8 },
        { r: 'CM', y: .62, dA: .45, dD: .4, n: 6 }, { r: 'RM', y: .88, dA: .66, dD: .45, n: 7 }, { r: 'ST', y: .4, dA: 1, dD: .85, n: 9 },
        { r: 'ST', y: .6, dA: .97, dD: .85, n: 10 }
      ],
      '3-5-2': [
        { r: 'GK', n: 1 }, { r: 'CB', y: .26, dA: 0, dD: 0, n: 4 }, { r: 'CB', y: .5, dA: 0, dD: 0, n: 5 }, { r: 'CB', y: .74, dA: 0, dD: 0, n: 3 },
        { r: 'LWB', y: .07, dA: .6, dD: .12, n: 11 }, { r: 'RWB', y: .93, dA: .6, dD: .12, n: 2 }, { r: 'CDM', y: .5, dA: .28, dD: .28, n: 6 },
        { r: 'CM', y: .32, dA: .55, dD: .45, n: 8 }, { r: 'CM', y: .68, dA: .55, dD: .45, n: 10 }, { r: 'ST', y: .4, dA: 1, dD: .85, n: 9 },
        { r: 'ST', y: .6, dA: .97, dD: .85, n: 7 }
      ]
    },
    '5v5': {
      'Ромб 1-2-1': [
        { r: 'GK', n: 1 }, { r: 'FIX', y: .5, dA: 0, dD: 0, n: 4 }, { r: 'ALA', y: .15, dA: .5, dD: .38, n: 7 },
        { r: 'ALA', y: .85, dA: .5, dD: .38, n: 8 }, { r: 'PIV', y: .5, dA: 1, dD: .78, n: 9 }
      ],
      'Квадрат 2-2': [
        { r: 'GK', n: 1 }, { r: 'FIX', y: .28, dA: 0, dD: 0, n: 4 }, { r: 'FIX', y: .72, dA: 0, dD: 0, n: 5 },
        { r: 'PIV', y: .3, dA: 1, dD: .75, n: 9 }, { r: 'PIV', y: .7, dA: 1, dD: .75, n: 10 }
      ]
    },
    '4v4': {
      'Ромб': [
        { r: 'FIX', y: .5, dA: 0, dD: 0, n: 4 }, { r: 'ALA', y: .15, dA: .5, dD: .4, n: 7 },
        { r: 'ALA', y: .85, dA: .5, dD: .4, n: 8 }, { r: 'PIV', y: .5, dA: 1, dD: .8, n: 9 }
      ],
      'Квадрат': [
        { r: 'FIX', y: .3, dA: 0, dD: 0, n: 4 }, { r: 'FIX', y: .7, dA: 0, dD: 0, n: 5 },
        { r: 'PIV', y: .3, dA: 1, dD: .75, n: 9 }, { r: 'PIV', y: .7, dA: 1, dD: .75, n: 10 }
      ]
    }
  };

  // ---------------------------------------------------------------- action types
  // sig — относительный разброс (доля дистанции), react — сколько времени у защиты на реакцию,
  // ctrl — сложность приёма, t0 — задержка (финт), maxK — множитель дальности.
  FC.PASS_TYPES = {
    ground: { name: 'Пас низом', short: 'Низом', sig: 0.028, react: 1.0, ctrl: 0.0, maxK: 1, desc: 'Быстрый и точный. Опасен, если на линии паса стоит соперник.' },
    through: { name: 'Разрез', short: 'Разрез', sig: 0.035, react: 1.0, ctrl: 0.06, maxK: 1, space: true, desc: 'Пас на ход в свободную зону — партнёр бежит на мяч. Ломает линию обороны.' },
    lofted: { name: 'Навес', short: 'Навес', loft: true, sig: 0.055, react: 0.9, ctrl: 0.16, maxK: 1, space: true, desc: 'Верхом над защитниками. В середине не перехватить, но на приёме — борьба за верховой мяч.' },
    driven: { name: 'Прострел', short: 'Прострел', sig: 0.045, react: 0.6, ctrl: 0.12, maxK: 0.85, desc: 'Сильный низовой пас: у защиты почти нет времени среагировать, но точность ниже.' },
    long: { name: 'Длинный заброс', short: 'Заброс', loft: true, sig: 0.07, react: 0.9, ctrl: 0.22, maxK: 1.15, minK: 0.35, space: true, desc: 'Через всё поле за спину обороне. Разброс большой.' },
    feint: { name: 'Пас + финт', short: 'Финт+пас', sig: 0.033, react: 1.0, ctrl: 0.02, maxK: 0.9, t0: 0.22, feint: true, desc: 'Сначала финт: ближайший соперник «покупается» и не мешает пасу. Если финт не пройдёт — потеря мяча.' },
    onetwo: { name: 'Стенка (1-2)', short: 'Стенка', sig: 0.028, react: 1.0, ctrl: 0.02, maxK: 0.55, oneTwo: true, desc: 'Отдайте и бегите: в следующий ход партнёр обязательно вернёт мяч вам на ход.' },
    chip: { name: 'Парашют', short: 'Парашют', loft: true, sig: 0.05, react: 0.8, ctrl: 0.1, maxK: 0.45, space: true, desc: 'Короткий пас верхом через ближнего соперника.' },
    backheel: { name: 'Пяткой', short: 'Пяткой', sig: 0.06, react: 0.5, ctrl: 0.1, maxK: 0.38, backheel: true, desc: 'Неожиданный пас назад-в сторону: защита реагирует с опозданием. Неточный.' },
    // служебные — вторая передача при приёме мяча (в меню пасов не показываются)
    first: { name: 'В одно касание', short: '1 касание', sig: 0.036, react: 0.55, ctrl: 0.06, maxK: 0.7, hidden: true, desc: '' },
    dummy: { name: 'Пропуск', short: 'Пропуск', sig: 0.03, react: 0.75, ctrl: 0.04, maxK: 0.6, hidden: true, desc: '' }
  };
  // Приёмы мяча: приказ игроку «если пас придёт ко мне».
  FC.RECV_TYPES = {
    touch: { name: 'Приём на ход', short: 'на ход', done: 'приём на ход', pick: 'point', desc: 'Первым касанием убрать мяч в выбранную сторону (кликните точку): выигрываете время и метры, но рядом с соперником можно потерять мяч.' },
    onetouch: { name: 'В одно касание', short: '1 касание', done: 'в одно касание', pick: 'mate', desc: 'Сразу отдать мяч партнёру, не останавливая (кликните по партнёру): защита не успевает перестроиться, но пас менее точный.' },
    dummy: { name: 'Пропустить мяч', short: 'пропуск', done: 'пропуск', pick: 'both', desc: 'Не трогать мяч: он катится дальше — к партнёру за спиной (клик по партнёру) или в свободную зону, куда вы убегаете (клик в точку). Обманывает опекуна.' },
    flick: { name: 'Перебросить', short: 'переброс', done: 'переброс', pick: 'point', desc: 'Подбросить мяч через плотно стоящего защитника и убежать за спину (кликните точку). Эффектно, но рискованно.' }
  };
  FC.SHOT_TYPES = {
    power: { name: 'Подъёмом', v: 27, sig: 0.1, high: 0.08, block: 1.0, gkReach: 1.0, desc: 'Мощно: вратарь едва успевает среагировать, но разброс большой.' },
    placed: { name: 'На точность', v: 22, sig: 0.047, high: 0.035, block: 1.0, gkReach: 1.0, desc: 'Резаный в угол: точнее, но медленнее.' },
    sidefoot: { name: 'Щёчкой', v: 17, sig: 0.034, high: 0.02, block: 1.0, gkReach: 1.12, maxK: 0.55, desc: 'С близкой дистанции почти не промахнуться, но удар слабый.' },
    toe: { name: 'Пыром', v: 25, sig: 0.085, high: 0.07, block: 0.85, gkReach: 0.9, gkReact: 0.12, press: 0.45, desc: 'Без замаха: прессинг почти не мешает, вратарь не успевает «прочитать» удар.' },
    trivela: { name: 'Тривела', v: 24, sig: 0.066, high: 0.05, block: 0.55, gkReach: 0.94, wide: true, desc: 'Внешней стороной с подкруткой: обходит блок, хороша с острого угла.' },
    chip: { name: 'Парашют', v: 13, sig: 0.06, high: 0.0, block: 0.15, chip: true, desc: 'Перекинуть вратаря. Отлично, если он вышел далеко, и бесполезно, если стоит в воротах.' },
    feintShot: { name: 'Финт + удар', v: 24, sig: 0.055, high: 0.04, block: 0.4, gkReach: 0.92, feint: true, desc: 'Ложный замах уводит блокирующего и вратаря. Финт может сорваться.' }
  };
  // Калибровка вратаря: базовый охват, скорость прыжка, реакция, максимальный охват.
  FC.SHOTCAL = { base: 1.5, dive: 4.4, react: 0.18, maxR: 4.0, cap: 0.95, soft: 0.33 };
  FC.DRIBBLE_TYPES = {
    carry: { name: 'Ведение', rK: 1.0, tackle: 1.0, first: 1.0, desc: 'Обычное ведение мяча.' },
    feint: { name: 'Финт-обводка', rK: 0.8, tackle: 1.0, first: 0.5, desc: 'Короче, но первого соперника на пути обыграть вдвое легче.' },
    knock: { name: 'Прокидка', rK: 1.35, tackle: 1.12, first: 1.0, knock: true, desc: 'Прокинуть на скорость: дальше, но мяч уходит от ноги — риск выше.' }
  };

  // ---------------------------------------------------------------- levels
  // opp — параметры ИИ соперника. temp — «шум» решений с мячом, noise — неточность позиционирования (м),
  // cand — сколько вариантов перебирает, skill — множители техники.
  FC.LEVELS = {
    pawn: {
      id: 'pawn', name: 'Пешка', icon: '♟', tag: 'Дворовая лига', elo: 900,
      desc: 'Соперник часто теряет позицию и отдаёт неточные пасы. Ваш арсенал — базовые пасы и удары.',
      opp: { temp: 0.035, noise: 3.2, cand: 1, skill: { pass: 1.35, intercept: 0.8, tackle: 0.8, gk: 0.86, shot: 1.3 } },
      arsenal: { pass: ['ground', 'through', 'lofted'], shot: ['power', 'placed'], dribble: ['carry'], slide: false, recv: ['touch', 'onetouch'] }
    },
    rook: {
      id: 'rook', name: 'Ладья', icon: '♜', tag: 'Полупрофи', elo: 1400,
      desc: 'Соперник держит структуру, но иногда ошибается. Открываются финты, прострелы и подкаты.',
      opp: { temp: 0.016, noise: 1.6, cand: 2, skill: { pass: 1.12, intercept: 0.92, tackle: 0.92, gk: 0.95, shot: 1.12 } },
      arsenal: { pass: ['ground', 'through', 'lofted', 'feint', 'driven', 'long'], shot: ['power', 'placed', 'sidefoot', 'toe'], dribble: ['carry', 'feint'], slide: true, recv: ['touch', 'onetouch', 'dummy'] }
    },
    queen: {
      id: 'queen', name: 'Ферзь', icon: '♛', tag: 'Элита', elo: 1900,
      desc: 'Сильный соперник: прессинг, перекрытие линий, точные передачи. Доступны стенка, парашют, тривела.',
      opp: { search: 1, temp: 0.006, noise: 0.7, cand: 3, skill: { pass: 1.0, intercept: 1.0, tackle: 1.0, gk: 1.0, shot: 1.0 } },
      arsenal: { pass: ['ground', 'through', 'lofted', 'feint', 'driven', 'long', 'onetwo', 'chip'], shot: ['power', 'placed', 'sidefoot', 'toe', 'trivela', 'chip'], dribble: ['carry', 'feint', 'knock'], slide: true, recv: ['touch', 'onetouch', 'dummy', 'flick'] }
    },
    oracle: {
      id: 'oracle', name: 'Оракул', icon: '♚', tag: 'Глубокий расчёт', elo: 2600,
      desc: 'ИИ проверяет ответы соперника и продолжение атаки. Полный арсенал, включая пас пяткой и финт перед ударом.',
      opp: { search: 2, temp: 0, noise: 0, cand: 3, skill: { pass: 0.9, intercept: 1.1, tackle: 1.08, gk: 1.08, shot: 0.9 } },
      arsenal: { pass: ['ground', 'through', 'lofted', 'feint', 'driven', 'long', 'onetwo', 'chip', 'backheel'], shot: ['power', 'placed', 'sidefoot', 'toe', 'trivela', 'chip', 'feintShot'], dribble: ['carry', 'feint', 'knock'], slide: true, recv: ['touch', 'onetouch', 'dummy', 'flick'] }
    }
  };
  // ИИ партнёров по команде: всегда отдаёт мяч тому, кто в лучшей позиции (без памяти о прошлом).
  FC.TEAM_AI = { temp: 0, noise: 0.5, cand: 3, skill: { pass: 1.0, intercept: 1.0, tackle: 1.0, gk: 1.0, shot: 1.0 } };

  // Матч двух людей: у обеих команд одинаковая техника и полный арсенал.
  FC.DUEL_LEVEL = { id: 'duel', name: 'Друг', icon: '🤝', tag: 'Матч с другом', elo: 1200, opp: FC.TEAM_AI, arsenal: FC.LEVELS.oracle.arsenal };

  FC.LENGTHS = {
    short: { id: 'short', name: 'Короткий', turns: 30 },
    normal: { id: 'normal', name: 'Обычный', turns: 50 },
    long: { id: 'long', name: 'Длинный', turns: 80 }
  };

  // Часы для матча с другом: запас на весь матч и добавка за каждый разыгранный ход, мс.
  FC.CLOCKS = {
    none: { id: 'none', name: 'Без часов', desc: 'Думайте сколько угодно', base: 0, inc: 0 },
    bullet: { id: 'bullet', name: 'Пуля 2+3', desc: '2 минуты на матч и 3 секунды за ход', base: 120000, inc: 3000 },
    blitz: { id: 'blitz', name: 'Блиц 5+5', desc: '5 минут на матч и 5 секунд за ход', base: 300000, inc: 5000 },
    rapid: { id: 'rapid', name: 'Рапид 10+10', desc: '10 минут на матч и 10 секунд за ход', base: 600000, inc: 10000 }
  };

  // Классы оценки хода (как в шахматах).
  FC.CLASSES = {
    brilliant: { key: 'brilliant', sym: '!!', name: 'Гениальный ход', color: '#1baca6', acc: 100 },
    great: { key: 'great', sym: '!', name: 'Отличный ход', color: '#5b8baf', acc: 100 },
    best: { key: 'best', sym: '★', name: 'Лучший ход', color: '#81b64c', acc: 100 },
    good: { key: 'good', sym: '✓', name: 'Хороший ход', color: '#77a15a', acc: 0 },
    interesting: { key: 'interesting', sym: '!?', name: 'Интересный ход', color: '#d29a2a', acc: 0 },
    inaccuracy: { key: 'inaccuracy', sym: '?!', name: 'Неточность', color: '#e9b53a', acc: 0 },
    mistake: { key: 'mistake', sym: '?', name: 'Ошибка', color: '#e3812b', acc: 0 },
    blunder: { key: 'blunder', sym: '??', name: 'Грубый зевок', color: '#ca3431', acc: 0 }
  };
  FC.CLASS_ORDER = ['brilliant', 'great', 'best', 'good', 'interesting', 'inaccuracy', 'mistake', 'blunder'];
})(typeof window !== 'undefined' ? window : globalThis);

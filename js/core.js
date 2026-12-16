/* MatchLab — ядро: математика, ГСЧ, конфигурация режимов, ролей, типов действий, уровней. */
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
  // goalW — ширина ворот (увеличена, чтобы вратарь в центре не закрывал всё), gkRef — эталон
  // для охвата вратаря (охват не растёт вместе с воротами). sureD — с такой дистанции удар
  // всегда идёт в створ (половина глубины штрафной). gkDive — длина прыжка вратаря.
  FC.MODES = {
    '11v11': {
      id: '11v11', title: '11 × 11', sub: 'Большое поле, классика', n: 11,
      L: 105, W: 68, goalW: 9.2, gkRef: 7.32, boxD: 16.5, boxW: 40.32, sixD: 5.5, sixW: 18.32, penD: 11, centerR: 9.15,
      moveR: 8, dribR: 5.6, passMax: 46, loftMax: 60, shotMax: 34, throwMax: 22, sureD: 8.25, gkDive: 3.4,
      reach: 1.25, ctrlR: 1.8, tackleR: 1.9, pressR: 3.2, markR: 3.0, minSpace: 7, restDist: 9.15,
      gk: true, restNeed: 3, sigMult: 1.0, minutes: 90, futsal: false, stripes: 12
    },
    '5v5': {
      id: '5v5', title: '5 × 5', sub: 'Мини-футбол с вратарями', n: 5,
      L: 40, W: 24, goalW: 3.8, gkRef: 3, boxD: 6.5, boxW: 14, sixD: 0, sixW: 0, penD: 4.6, centerR: 3,
      moveR: 4.16, dribR: 2.96, passMax: 28, loftMax: 32, shotMax: 22, throwMax: 14, sureD: 3.25, gkDive: 1.5,
      reach: 1.0, ctrlR: 1.3, tackleR: 1.45, pressR: 2.0, markR: 1.9, minSpace: 3.8, restDist: 5,
      gk: true, restNeed: 1, sigMult: 1.15, minutes: 40, futsal: false, stripes: 8
    },
    '4v4': {
      id: '4v4', title: '4 × 4', sub: 'Без вратарей, мини-ворота', n: 4,
      L: 32, W: 20, goalW: 2.3, gkRef: 1.8, boxD: 0, boxW: 0, sixD: 0, sixW: 0, penD: 0, centerR: 3,
      moveR: 3.84, dribR: 2.8, passMax: 24, loftMax: 26, shotMax: 17, throwMax: 12, sureD: 3, gkDive: 0,
      reach: 1.0, ctrlR: 1.3, tackleR: 1.45, pressR: 2.0, markR: 1.9, minSpace: 3.5, restDist: 4,
      gk: false, restNeed: 1, sigMult: 1.9, minutes: 30, futsal: false, stripes: 8
    }
  };
  // До 15.12.2026 поле 5×5 было 40×20 м. Записи без поля W (партии, гениальные ходы, дебюты) сыграны на нём,
  // поэтому их показываем на поле той ширины, на которой они сыграны.
  FC.LEGACY_W = { '5v5': 20 };
  FC.fieldW = (mode, W) => (W > 0 ? W : FC.LEGACY_W[mode] || (FC.MODES[mode] && FC.MODES[mode].W));
  FC.modeWithW = function (mode, W) {
    const m = FC.MODES[mode], w = FC.fieldW(mode, W);
    if (!m || !w || Math.abs(w - m.W) < 1e-9) return m;
    return Object.assign({}, m, { W: w, boxW: Math.round(m.boxW * w / m.W * 10) / 10 });
  };
  // Масштаб охвата вратаря относительно ворот 11×11 (не зависит от увеличения ворот).
  FC.gkScale = (m) => Math.sqrt((m.gkRef || m.goalW) / 7.32);

  // Турнирный регламент 5×5: правило пощады — разница 6 голов;
  // не больше одного паса на своего вратаря за атаку (атака идёт, пока мяча не коснулась обороняющаяся
  // команда), иначе мяч сразу переходит сопернику; одновременно 4 полевых в своей штрафной или рядом — нарушение.
  // Турнирный регламент 5×5. last — «последняя защита»: мяч не дальше этих метров от своей штрафной;
  // stall — сколько ходов подряд можно держать мяч, не продвигаясь вперёд хотя бы на progress метров.
  FC.CUP = { mercy: 6, gkPasses: 1, boxMax: 3, near: 1.5, last: 4, stall: 3, progress: 1, minutes: 10 };
  FC.CUP_STAGES = {
    group: { id: 'group', title: 'Групповой этап', desc: '10 минут, ничья возможна.' },
    playoff: { id: 'playoff', title: 'Плей-офф', desc: '10 минут, при ничьей — дополнительное время до первого гола.' }
  };
  FC.RULES = {
    fifa: { id: 'fifa', title: 'По правилам FIFA', desc: 'Офсайд, ауты, угловые, удары от ворот, фолы и пенальти.' },
    cup: { id: 'cup', title: 'Турнирный', only: '5v5', desc: 'Правила турниров с сайта rematchcis.ru: без офсайдов, аутов и фолов, матч 10 минут, пощада при разнице 6 голов, не больше 1 паса на вратаря за атаку, не больше 3 полевых у своей штрафной, без затягивания.' },
    street: { id: 'street', title: 'Дворовый', desc: 'Никаких офсайдов и аутов — мяч отскакивает от бортов, фолов нет. Только фантазия.' }
  };

  // ---------------------------------------------------------------- roles
  FC.ROLES = {
    GK: { en: 'GK', name: 'Вратарь', short: 'ВРТ', line: 'GK', duty: 'Держите ворота: стойте на биссектрисе угла удара, без нужды не покидайте штрафную. Атакующие забеги — грубая ошибка.' },
    LB: { en: 'LB', name: 'Левый защитник', short: 'ЛЗ', line: 'DEF', duty: 'Оборона фланга, страховка центральных. В атаке можно подключаться по флангу, но не бросать зону при потере.' },
    RB: { en: 'RB', name: 'Правый защитник', short: 'ПЗ', line: 'DEF', duty: 'Оборона фланга, страховка центральных. В атаке можно подключаться по флангу, но не бросать зону при потере.' },
    CB: { en: 'CB', name: 'Центральный защитник', short: 'ЦЗ', line: 'DEF', duty: 'Держите линию обороны и опекайте нападающих. Уход вперёд без страховки оценивается строго.' },
    LWB: { en: 'LWB', name: 'Левый латераль', short: 'ЛЛ', line: 'MID', duty: 'Весь левый фланг: и подключения, и возвраты.' },
    RWB: { en: 'RWB', name: 'Правый латераль', short: 'ПЛ', line: 'MID', duty: 'Весь правый фланг: и подключения, и возвраты.' },
    CDM: { en: 'CDM', name: 'Опорный полузащитник', short: 'ОП', line: 'MID', duty: 'Связка между обороной и атакой, перекрытие линий паса в центре.' },
    CM: { en: 'CM', name: 'Центральный полузащитник', short: 'ЦП', line: 'MID', duty: 'Открывайтесь между линиями, поддерживайте атаку и прессинг.' },
    LM: { en: 'LM', name: 'Левый полузащитник', short: 'ЛП', line: 'MID', duty: 'Ширина в атаке, возврат в оборону по флангу.' },
    RM: { en: 'RM', name: 'Правый полузащитник', short: 'ПП', line: 'MID', duty: 'Ширина в атаке, возврат в оборону по флангу.' },
    LW: { en: 'LW', name: 'Левый вингер', short: 'ЛВ', line: 'ATT', duty: 'Растягивайте оборону, ищите забегания за спину и вход в штрафную.' },
    RW: { en: 'RW', name: 'Правый вингер', short: 'ПВ', line: 'ATT', duty: 'Растягивайте оборону, ищите забегания за спину и вход в штрафную.' },
    ST: { en: 'ST', name: 'Нападающий', short: 'НАП', line: 'ATT', duty: 'Игра на последней линии, забегания в разрез, удары. Следите за офсайдом.' },
    FIX: { en: 'CB', name: 'Фиксо (последний защитник)', short: 'ФИК', line: 'DEF', duty: 'Последний рубеж: страховка и опека пивота соперника.' },
    ALA: { en: 'W', name: 'Фланговый (ала)', short: 'АЛА', line: 'MID', duty: 'Фланг: ширина, обыгрыш, возврат.' },
    PIV: { en: 'ST', name: 'Пивот (нападающий)', short: 'ПИВ', line: 'ATT', duty: 'Игра спиной к воротам, открывания на последней линии, удары.' }
  };
  // Позиция по-английски над головой игрока. Фланговый футзала (ALA) — LW/RW по своему флангу.
  FC.posName = (p) => (p.role === 'ALA' ? (p.slot && p.slot.y < 0.5 ? 'LW' : 'RW') : FC.ROLES[p.role].en);
  // Навыки по линиям: чем ближе игрок к атаке, тем больше финтов и тем точнее удар.
  // acc — множитель разброса удара (меньше — точнее).
  FC.LINE_SKILLS = {
    GK: { dribble: ['carry'], shot: ['power', 'placed', 'sidefoot', 'toe'], acc: 1.5, title: 'вратарь: только ведение, удар неточный' },
    DEF: { dribble: ['carry', 'knock', 'feint'], shot: ['power', 'placed', 'sidefoot', 'toe'], acc: 1.2, title: 'защитник: базовые финты, удар ниже среднего' },
    MID: { dribble: ['carry', 'knock', 'feint', 'roulette', 'longFeint'], shot: ['power', 'placed', 'sidefoot', 'toe', 'trivela', 'chip'], acc: 1.0, title: 'полузащитник: + рулетка, тривела и парашют' },
    ATT: { dribble: ['carry', 'knock', 'feint', 'roulette', 'elastico', 'rainbow', 'longFeint'], shot: ['power', 'placed', 'sidefoot', 'toe', 'trivela', 'chip', 'feintShot'], acc: 0.8, title: 'нападающий: все финты, самый точный удар' }
  };
  FC.lineOf = (role) => FC.ROLES[role].line;
  // Что из арсенала (уровня или карьеры) доступно этому игроку по его роли.
  FC.playerArsenal = function (ars, role) {
    const L = FC.LINE_SKILLS[FC.lineOf(role)] || FC.LINE_SKILLS.MID;
    return { pass: ars.pass, recv: ars.recv || [], slide: ars.slide, dribble: ars.dribble.filter((k) => L.dribble.includes(k)), shot: ars.shot.filter((k) => L.shot.includes(k)) };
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
  // spd — скорость полёта мяча словами (для описания), остальное — параметры модели.
  FC.PASS_TYPES = {
    ground: { name: 'Пас низом', short: 'Низом', spd: 'быстрый', sig: 0.028, react: 1.0, ctrl: 0.0, maxK: 1, desc: 'Базовый пас по газону: быстрый, самый точный, мяч легко принять. Минус — перехватит любой соперник, стоящий на линии паса.' },
    through: { name: 'Разрез', short: 'Разрез', spd: 'быстрый', sig: 0.035, react: 1.0, ctrl: 0.06, maxK: 1, space: true, desc: 'Тот же пас низом, но в зону перед партнёром: он бежит на мяч. Чуть менее точный. Ломает линию обороны.' },
    lofted: { name: 'Навес длинный', short: 'Длинный навес', loft: true, spd: 'быстрее и ниже короткого', sig: 0.055, react: 0.9, ctrl: 0.16, stripes: 3, hardMax: true, space: true, lowU: 0.22, gkClaim: 0.8, desc: 'Навес до 3 полос — фланг, смена направления, подача издалека. Летит быстрее и ниже короткого: защитник успевает срезать его на первой четверти пути, мяч жёстче и принять его трудно. Зато вратарь забирает его реже — мяч приходит быстро.' },
    driven: { name: 'Прострел', short: 'Прострел', spd: 'самый быстрый', sig: 0.045, react: 0.6, ctrl: 0.12, maxK: 0.85, desc: 'Сильный пас низом: самый быстрый, защита почти не успевает среагировать. Зато точность ниже, принять сложнее, дальность меньше. Для острой передачи вдоль ворот.' },
    long: { name: 'Длинный заброс', short: 'Заброс', loft: true, spd: 'медленный, высокий', sig: 0.07, react: 0.9, ctrl: 0.22, stripes: 4.5, hardMax: true, minK: 0.35, space: true, desc: 'Самый дальний пас верхом — на 4,5 полосы за спину обороне. Самый неточный, и принять его труднее всего. Вблизи не работает.' },
    feint: { name: 'Пас + финт', short: 'Финт+пас', cd: 2, spd: 'быстрый, с паузой на финт', sig: 0.033, react: 1.0, ctrl: 0.02, maxK: 0.9, t0: 0.22, feint: true, desc: 'Как финт корпусом, только с пасом: ближайший соперник «покупается» и весь ход стоит на месте, вы с мячом смещаетесь в сторону и пасуете уже оттуда — мимо него. Плата — шаг занимает время: остальные защитники успевают сместиться, а после паса вы остаётесь в точке финта.' },
    chip: { name: 'Навес короткий', short: 'Короткий навес', loft: true, high: true, spd: 'медленный, очень высокий', sig: 0.04, react: 0.8, ctrl: 0.03, maxK: 0.245, close: 1, hardMax: true, space: true, lowU: 0.08, gkClaim: 1.2, desc: 'Мяч сразу уходит вверх. Перехват возможен только в пределах метра от точки подачи или приёма.' },
    backheel: { name: 'Пяткой', short: 'Пяткой', spd: 'средний', sig: 0.06, react: 0.5, ctrl: 0.1, maxK: 0.38, backheel: true, desc: 'Неожиданный пас назад-в сторону: защита реагирует с опозданием. Короткий и неточный, только назад.' },
    // служебные — вторая передача при приёме мяча (в меню пасов не показываются)
    first: { name: 'В одно касание', short: '1 касание', sig: 0.036, react: 0.55, ctrl: 0.06, maxK: 0.7, hidden: true, desc: '' },
    firstLoft: { name: 'В одно касание верхом', short: '1 касание верхом', loft: true, high: true, sig: 0.05, react: 0.5, ctrl: 0.1, maxK: 0.65, hidden: true, desc: '' },
    dummy: { name: 'Пропуск', short: 'Пропуск', sig: 0.03, react: 0.75, ctrl: 0.04, maxK: 0.6, hidden: true, desc: '' }
  };
  // Характеристики паса одной строкой: траектория, скорость, дальность, точность, перехват, приём.
  // Верховая передача остаётся в кадре даже вдоль дальней бровки.
  FC.flightHeight = (len,high,y0,y1) => {
    const peak=high ? Math.min(7,1.3+len*.28) : Math.min(5,len*.18);
    // Максимум параболы ограничен свободным местом над обоими концами.
    const room=(Math.sqrt(Math.max(0,y0)+.7)+Math.sqrt(Math.max(0,y1)+.7))**2/4;
    return Math.min(peak,room);
  };
  FC.relayScale = ball => 1 + .42 * (ball || []).filter(k=>k.touch!=null).length;
  FC.passRange = (m, T) => T.stripes ? m.L * T.stripes / m.stripes : (T.loft ? m.loftMax : m.passMax) * (T.maxK || 1);
  FC.passInfo = function (m, key) {
    const T = FC.PASS_TYPES[key];
    const maxD = Number(FC.passRange(m,T).toFixed(2)).toString().replace('.', ',');
    const minD = T.minK ? Math.round(T.minK * m.loftMax) : 0;
    const acc = T.sig <= 0.03 ? 'высокая' : T.sig <= 0.04 ? 'хорошая' : T.sig <= 0.05 ? 'средняя' : T.sig <= 0.06 ? 'ниже средней' : 'низкая';
    const recv = (T.ctrl || 0) <= 0.03 ? 'лёгкий' : T.ctrl <= 0.1 ? 'средний' : T.ctrl <= 0.16 ? 'трудный' : 'очень трудный';
    const lowU = T.lowU || 0.16;
    const cut = T.close ? "только в упор при подаче и приёме (до 1 м)" : T.loft ? (lowU <= 0.1 ? 'почти невозможен — мяч сразу уходит вверх' : lowU >= 0.2 ? 'на первой четверти пути' : 'только рядом с пасующим') : T.react < 0.7 ? 'по линии, но защите почти некогда' : 'по всей линии паса';
    const out = [(T.loft ? 'Верхом' : 'Низом') + ', ' + T.spd, 'дальность ' + (minD ? minD + '–' : 'до ') + maxD + ' м', 'точность ' + acc, 'перехват ' + cut, 'приём ' + recv];
    if (T.loft) out.push('вратарь в своей штрафной забирает ' + ((T.gkClaim || 1) > 1.05 ? 'часто' : (T.gkClaim || 1) < 0.95 ? 'реже' : 'обычно'));
    return out;
  };
  // Приёмы мяча: приказ игроку «если пас придёт ко мне».
  FC.RECV_TYPES = {
    touch: { name: 'Приём на ход', short: 'на ход', done: 'приём на ход', pick: 'point', desc: 'Первым касанием убрать мяч в выбранную сторону (кликните точку): выигрываете время и метры, но рядом с соперником можно потерять мяч.' },
    onetouch: { name: 'В одно касание', short: '1 касание', done: 'в одно касание', pick: 'mate', desc: 'Сразу отдать мяч партнёру или в свободную зону (кликните по игроку или по полю): защита не успевает перестроиться, но пас менее точный.' },
    onetouchHigh: { name: 'В касание верхом', short: '1 касание верхом', done: 'в одно касание верхом', pick: 'mate', desc: 'Сразу отдать мяч верхом партнёру или в свободную зону (кликните по игроку или по полю): мяч летит над ногами соперников, перехватить его можно только у самого приёмщика, но принять верховой мяч сложнее, а в штрафной его может забрать вратарь.' },
    dummy: { name: 'Пропустить мяч', short: 'пропуск', done: 'пропуск', pick: 'both', desc: 'Не трогать мяч: он катится дальше — к партнёру за спиной (клик по партнёру) или в свободную зону, куда вы убегаете (клик в точку). Обманывает опекуна.' },
    flick: { name: 'Перебросить', short: 'переброс', done: 'переброс', pick: 'point', desc: 'Подбросить мяч через плотно стоящего защитника и убежать за спину (кликните точку). Эффектно, но рискованно.' },
    volley: { name: 'Удар с лёта / головой', short: 'удар', done: 'удар с лёта', pick: 'aim', desc: 'Если пас придёт к вам — сразу бить по воротам (кликните точку в воротах). На навес — головой: удар слабее, но в упор почти всегда в створ. На пас низом — удар с лёта. Даже вблизи возможен промах, особенно под давлением. Защитник рядом может выиграть борьбу за мяч.' }
  };
  FC.SHOT_TYPES = {
    power: { name: 'Подъёмом', v: 27, sig: 0.1, high: 0.08, block: 1.0, gkReach: 1.0, desc: 'Мощно: вратарь едва успевает среагировать, но разброс большой.' },
    placed: { name: 'На точность', v: 22, sig: 0.047, high: 0.035, block: 1.0, gkReach: 1.0, desc: 'Резаный в угол: точнее, но медленнее.' },
    sidefoot: { name: 'Щёчкой', v: 17, sig: 0.034, high: 0.02, block: 1.0, gkReach: 1.12, maxK: 0.55, desc: 'С близкой дистанции почти не промахнуться, но удар слабый.' },
    toe: { name: 'Пыром', v: 25, sig: 0.085, high: 0.07, block: 0.85, gkReach: 0.9, gkReact: 0.12, press: 0.45, desc: 'Без замаха: прессинг почти не мешает, вратарь не успевает «прочитать» удар.' },
    trivela: { name: 'Тривела', v: 24, sig: 0.066, high: 0.05, block: 0.55, gkReach: 0.94, wide: true, desc: 'Внешней стороной с подкруткой: обходит блок, хороша с острого угла.' },
    chip: { name: 'Парашют', v: 13, sig: 0.06, high: 0.0, block: 0.15, chip: true, desc: 'Перекинуть вратаря. Отлично, если он вышел далеко, и бесполезно, если стоит в воротах.' },
    feintShot: { name: 'Финт + удар', v: 24, cd: 2, sig: 0.055, high: 0.04, block: 0.4, gkReach: 0.92, feint: true, desc: 'Ложный замах и шаг в сторону с мячом: ближайший защитник «покупается» и стоит, вы уходите с линии удара и бьёте с новой точки (её можно задать, потянув от игрока). Защитник не блокирует, вратарь реагирует хуже, а вратарь в прыжке уже не успевает вернуться.' },
    // служебные — удар сразу после приёма (в кнопках ударов не показываются)
    header: { name: 'Головой', v: 19, sig: 0.085, high: 0.04, block: 0.6, gkReach: 0.97, gkReact: 0.09, press: 0.8, hidden: true, desc: 'Удар головой после навеса.' },
    volley: { name: 'С лёта', v: 28, sig: 0.09, high: 0.105, block: 1, gkReach: 0.88, gkReact: 0.09, press: 1.05, hidden: true, desc: 'Удар с лёта после паса.' }
  };
  // Калибровка вратаря: базовый охват, скорость прыжка, реакция, максимальный охват.
  FC.SHOTCAL = { base: 1.5, dive: 4.4, react: 0.18, maxR: 4.0, cap: 0.95, soft: 0.33 };
  // Дриблинг. Правила борьбы за мяч (для всех типов):
  // Финт защищает на пути, но не в точке завершения.
  // knock — мяч далеко от ноги: даже простой выход на вас даёт сопернику 50/50,
  // rainbow — мяч над соперниками: все спереди обыграны, но при борьбе мяч может стать ничейным.
  FC.DRIBBLE_TYPES = {
    carry: { name: 'Ведение', rK: 1.0, desc: 'Если соперник успеет перекрыть путь или встретит вас в конце ведения, он заберёт мяч.' },
    knock: { name: 'Прокидка', rK: 1.35, knock: true, desc: 'Прокинуть на скорость: на треть дальше, но мяч уходит от ноги — даже простой выход соперника на вас даёт ему 50/50.' },
    feint: { name: 'Финт корпусом', rK: 0.8, beat: 1, cd: 2, desc: 'Короче обычного (80%), но обходите первого соперника на пути. В конце финта мяч снова уязвим.' },
    roulette: { name: 'Рулетка', rK: 0.6, beat: 1, second: 0.25, cd: 2, desc: 'Разворот с мячом на коротком отрезке (60%): обходите первого по пути и снижаете шанс отбора у второго. Выбирайте свободную точку выхода.' },
    elastico: { name: 'Эластико', rK: 1.0, beat: 1, cd: 2, desc: 'Финт на полную длину ведения: обходите первого соперника на пути, кроме точки выхода. Только для нападающих.' },
    rainbow: { name: 'Радуга', rK: 1.0, rainbow: true, cd: 2, desc: 'Перебросить мяч через себя и соперника: все соперники перед вами обыграны, но если кто-то был рядом — в 1 случае из 3 мяч приземляется ничейным. Соперник сзади может отобрать (50/50).' },
    longFeint: { name: 'Длинный финт', rK: 1.5, beat: 1, stun: true, recovery: .9, cd: 2, desc: 'На 50% дальше обычного ведения. Обходите первого полевого на пути, но на выходе мяч уязвим. На следующем ходу доступно 90% движения, отбор недоступен.' }
  };  // Перезарядка финтов: у каждого игрока своя и на каждый финт отдельно. cd — сколько следующих ходов
  // этот финт недоступен именно этому игроку (другие финты и другие игроки — без ограничений).
  FC.cdKey = (b) => (!b ? null : (b.kind === 'dribble' || b.kind === 'hold') ? 'd:' + (b.dtype || 'carry') : b.kind === 'pass' ? 'p:' + b.type : b.kind === 'shot' ? 's:' + b.type : null);
  FC.cdOf = function (b) {
    if (!b) return 0;
    const T = (b.kind === 'dribble' || b.kind === 'hold') ? FC.DRIBBLE_TYPES[b.dtype] : b.kind === 'pass' ? FC.PASS_TYPES[b.type] : b.kind === 'shot' ? FC.SHOT_TYPES[b.type] : null;
    return (T && T.cd) || 0;
  };
  FC.cdLeft = (cd, key) => (cd && key && cd[key] > 0 ? cd[key] : 0);
  // Отбор: короткая линия поперёк бега защитника в конце его пробежки (если стоит — поперёк направления на мяч).
  // Кто с мячом окажется на ней после того, как защитник добежал (даже финтом), теряет мяч: он отлетает
  // в случайную сторону. half — половина длины линии в долях радиуса отбора, width — насколько близко
  // к линии нужно пройти, cd — сколько следующих ходов отбор недоступен этому игроку.
  FC.POKE = { half: 0.85, width: 0.35, desc: 'Короткая линия поперёк вашего бега в конце стрелки. Если владелец мяча пройдёт через неё после того, как вы добежали, — даже финтом, — мяч отлетит в случайную сторону. Отбор доступен каждый ход.' };
  // Игра на втором этаже: игрок встаёт под верховой мяч. Выигрывает борьбу в воздухе чаще (defK для защитника,
  // attK — множитель шанса защитника, если в воздух идёт и нападающий), достаёт навес дальше (reach, м),
  // зато на пасы низом и обводку реагирует хуже (ground — доля обычного охвата, отбор с ходу недоступен).
  // duel — шанс защитника, стоящего точно в точке приземления, выиграть мяч у бьющего головой; duelR — как быстро
  // этот шанс падает с расстоянием (в радиусах отбора).
  FC.AIR = { priority: 1, duel: 0.7, duelR: 1.0, defK: 1.35, attK: 0.8, reach: 0.9, ground: 0.55, desc: 'Поставьте круг на точку приёма навеса. В радиусе 1 м вы заберёте верховой мяч до удара головой, если соперник не прыгнул. Если прыгают оба, преимущество у того, кто ближе к мячу, при равенстве — кто раньше добежал. На земле отбор слабее.' };
  FC.cleanCd = function (cd) {
    const o = {};
    if (cd && typeof cd === 'object') for (const k of Object.keys(cd).slice(0, 16)) if (/^[dpst]:[A-Za-z]{1,16}$/.test(k) && Number.isInteger(cd[k]) && cd[k] > 0 && cd[k] <= 9) o[k] = cd[k];
    return Object.keys(o).length ? o : null;
  };


  // ---------------------------------------------------------------- levels
  // opp — параметры ИИ соперника. temp — «шум» решений с мячом, noise — неточность позиционирования (м),
  // cand — сколько вариантов перебирает, skill — множители техники.
  FC.LEVELS = {
    pawn: {
      id: 'pawn', name: 'Пешка', icon: '♟', tag: 'Дворовая лига', elo: 900,
      desc: 'Соперник часто теряет позицию и отдаёт неточные пасы. Ваш арсенал — базовые пасы и удары.',
      opp: { temp: 0.035, noise: 3.2, cand: 1, skill: { pass: 1.35, intercept: 0.8, tackle: 0.8, gk: 0.86, shot: 1.3 } },
      arsenal: { pass: ['ground', 'through', 'lofted'], shot: ['power', 'placed'], dribble: ['carry'], slide: false, recv: ['touch', 'onetouch', 'onetouchHigh'] }
    },
    rook: {
      id: 'rook', name: 'Ладья', icon: '♜', tag: 'Полупрофи', elo: 1400,
      desc: 'Соперник держит структуру, но иногда ошибается. Открываются финты, прострелы и подкаты.',
      opp: { temp: 0.016, noise: 1.6, cand: 2, skill: { pass: 1.12, intercept: 0.92, tackle: 0.92, gk: 0.95, shot: 1.12 } },
      arsenal: { pass: ['ground', 'through', 'lofted', 'feint', 'driven', 'long'], shot: ['power', 'placed', 'sidefoot', 'toe'], dribble: ['carry', 'knock', 'feint'], slide: true, recv: ['touch', 'onetouch', 'onetouchHigh', 'dummy', 'volley'] }
    },
    queen: {
      id: 'queen', name: 'Ферзь', icon: '♛', tag: 'Элита', elo: 1900,
      desc: 'Сильный соперник: прессинг, перекрытие линий, точные передачи. Доступны короткий навес, парашют и тривела.',
      opp: { search: 1, temp: 0.006, noise: 0.7, cand: 3, skill: { pass: 1.0, intercept: 1.0, tackle: 1.0, gk: 1.0, shot: 1.0 } },
      arsenal: { pass: ['ground', 'through', 'lofted', 'feint', 'driven', 'long', 'chip'], shot: ['power', 'placed', 'sidefoot', 'toe', 'trivela', 'chip'], dribble: ['carry', 'knock', 'feint', 'roulette', 'longFeint'], slide: true, recv: ['touch', 'onetouch', 'onetouchHigh', 'dummy', 'flick', 'volley'] }
    },
    oracle: {
      id: 'oracle', name: 'Оракул', icon: '♚', tag: 'Глубокий расчёт', elo: 2600,
      desc: 'ИИ проверяет ответы соперника и продолжение атаки. Полный арсенал, включая пас пяткой и финт перед ударом.',
      opp: { search: 2, temp: 0, noise: 0, cand: 3, skill: { pass: 0.9, intercept: 1.1, tackle: 1.08, gk: 1.08, shot: 0.9 } },
      arsenal: { pass: ['ground', 'through', 'lofted', 'feint', 'driven', 'long', 'chip', 'backheel'], shot: ['power', 'placed', 'sidefoot', 'toe', 'trivela', 'chip', 'feintShot'], dribble: ['carry', 'knock', 'feint', 'roulette', 'elastico', 'rainbow', 'longFeint'], slide: true, recv: ['touch', 'onetouch', 'onetouchHigh', 'dummy', 'flick', 'volley'] }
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

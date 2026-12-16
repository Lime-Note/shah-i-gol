/* MatchLab — правила: исходы событий, ауты, угловые, удары от ворот, штрафные, офсайд, борта (дворовый режим). */
(function (G) {
  'use strict';
  const FC = G.FC, M = FC.M, Model = FC.Model;
  const R = FC.Rules = {};

  R.restartSpot = function (W, type, team, x, y) {
    const m = W.m, L = W.L, Wd = W.Wd;
    switch (type) {
      case 'throw': return { x: M.clamp(x, 0.6, L - 0.6), y: y < Wd / 2 ? 0.25 : Wd - 0.25 };
      case 'corner': return { x: x < L / 2 ? 0.35 : L - 0.35, y: y < Wd / 2 ? 0.35 : Wd - 0.35 };
      case 'goalkick': {
        const d = m.sixD || Math.max(1.5, m.boxD * 0.4) || 2;
        const gx = team === 0 ? d : L - d;
        const off = Math.min(m.sixW ? m.sixW / 2 - 1 : m.goalW, m.goalW) * 0.6;
        return { x: gx, y: Wd / 2 + (y > Wd / 2 ? off : -off) };
      }
      case 'kick': return { x: L / 2, y: Wd / 2 };
      default: return { x: M.clamp(x, 0.5, L - 0.5), y: M.clamp(y, 0.5, Wd - 0.5) };
    }
  };

  // Ставит исполнителя стандарта на точку и отодвигает соперников. Возвращает состояние мяча.
  R.placeRestart = function (W, px, py, type, team, x, y, prefer) {
    const m = W.m;
    let taker = -1;
    if ((type === 'goalkick' || type === 'gk') && W.gkIdx[team] >= 0) taker = W.gkIdx[team];
    else if (prefer >= 0 && W.team[prefer] === team) taker = prefer;
    else {
      let bd = 1e9;
      for (let i = 0; i < W.n; i++) {
        if (W.team[i] !== team || W.gk[i]) continue;
        const d = Math.hypot(px[i] - x, py[i] - y);
        if (d < bd) { bd = d; taker = i; }
      }
      if (taker < 0) for (let i = 0; i < W.n; i++) if (W.team[i] === team) { taker = i; break; }
    }
    px[taker] = x; py[taker] = y;
    const rd = type === 'throw' ? 2 : m.restDist;
    for (let i = 0; i < W.n; i++) {
      if (W.team[i] === team) continue;
      const dx = px[i] - x, dy = py[i] - y, d = Math.hypot(dx, dy);
      if (d < rd) {
        let ux, uy;
        if (d > 0.05) { ux = dx / d; uy = dy / d; } else { ux = W.team[i] === 0 ? -1 : 1; uy = 0; }
        px[i] = M.clamp(x + ux * rd, 0.3, W.L - 0.3); py[i] = M.clamp(y + uy * rd, 0.3, W.Wd - 0.3);
      }
    }
    // свои не стоят вплотную к точке
    for (let i = 0; i < W.n; i++) {
      if (i === taker || W.team[i] !== team) continue;
      const d = Math.hypot(px[i] - x, py[i] - y);
      if (d < 1.2) { px[i] = M.clamp(px[i] + (team === 0 ? -1.5 : 1.5), 0.3, W.L - 0.3); }
    }
    return { owner: taker, x, y, restart: type };
  };

  R.outOfPlay = function (W, x, y, lastTeam) {
    const L = W.L;
    if (x >= 0 && x <= L) return { type: 'throw', team: 1 - lastTeam };
    const defTeam = x < 0 ? 0 : 1;
    if (lastTeam === defTeam) return { type: 'corner', team: 1 - defTeam };
    return { type: 'goalkick', team: defTeam };
  };

  R.reflect = function (W, x, y) {
    const L = W.L, Wd = W.Wd, b = 0.5;
    if (x < b) x = b + (b - x) * 0.5;
    if (x > L - b) x = L - b - (x - (L - b)) * 0.5;
    if (y < b) y = b + (b - y) * 0.5;
    if (y > Wd - b) y = Wd - b - (y - (Wd - b)) * 0.5;
    return [M.clamp(x, b, L - b), M.clamp(y, b, Wd - b)];
  };

  // S (необязательно) — траектории хода: из тех, кто к концу хода рядом с мячом, его забирает
  // тот, кто добежал первым (а не тот, кто ближе в последний миг).
  R.looseAt = function (W, px, py, x, y, lastTeam, res, S, close) {
    if (!Model.inPitch(W, x, y)) {
      if (W.rules === 'fifa') {
        const op = R.outOfPlay(W, x, y, lastTeam < 0 ? 0 : lastTeam);
        const sp = R.restartSpot(W, op.type, op.team, x, y);
        res.ball = R.placeRestart(W, px, py, op.type, op.team, sp.x, sp.y, -1);
        res.restart = op.type;
        return;
      }
      res.outside = { x, y };
      [x, y] = R.reflect(W, x, y);
      res.rebound = true;
    }
    let bi = -1, bd = W.m.ctrlR, ba = 2;
    for (let i = 0; i < W.n; i++) {
      const d = Math.hypot(px[i] - x, py[i] - y);
      if (d > W.m.ctrlR || (close && W.team[i] !== lastTeam && d > close)) continue;
      const a = S ? R.reachTime(W, S, px, py, i, x, y) : 1;
      if (a < ba - 1e-8 || (Math.abs(a - ba) <= 1e-8 && d <= bd)) { ba = a; bd = d; bi = i; }
    }
    res.ball = bi >= 0 ? { owner: bi, x: px[bi], y: py[bi] } : { owner: -1, x, y };
  };

  // Доля хода, когда игрок i впервые оказался в зоне приёма мяча в точке (x, y).
  // Если исход сдвинул игрока (например, после подката), считаем, что он там только в конце хода.
  R.reachTime = function (W, S, px, py, i, x, y) {
    if (Math.abs(px[i] - S.ex[i]) > 0.05 || Math.abs(py[i] - S.ey[i]) > 0.05) return 1;
    return Math.min(1, Model.ballTime(W,S,i,x,y,W.m.ctrlR));
  };
  // Применяет исход o события игрока c к траекториям S. rng = null — детерминированно (для оценки хода).
  R.applyOutcome = function (W, S, c, o, rng) {
    const px = Float64Array.from(S.ex), py = Float64Array.from(S.ey);
    const res = { px, py, ball: null, goalFor: -1, penFor: -1, k: o.k, by: o.by, restart: null, x: o.x, y: o.y };
    const tc = c >= 0 ? W.team[c] : -1;
    const sp = (s) => (rng ? FC.gauss(rng) * s : 0);
    // Координаты мяча не являются приказом на движение. При раннем контакте
    // обрезаем свой маршрут, а в точке приёма остаёмся на конце стрелки.
    const stopDefender = i => {
      if (o.cross) { px[i] = o.x; py[i] = o.y; }
      else if (o.s != null && !o.via && !o.poke) [px[i],py[i]] = Model.posAt(S,i,o.s);
    };
    switch (o.k) {
      case 'keep': res.ball = { owner: c, x: px[c], y: py[c] }; break;
      case 'tkl': {
        const dx = S.ex[c] - S.sx[c], dy = S.ey[c] - S.sy[c], l = Math.hypot(dx, dy) || 1;
        stopDefender(o.by);
        px[c] = o.x - dx / l * 0.9; py[c] = o.y - dy / l * 0.9;
        res.ball = { owner: o.by, x: px[o.by], y: py[o.by] };
        break;
      }
      case 'foul': {
        px[c] = o.x; py[c] = o.y;
        if (W.rules === 'fifa' && Model.inOwnBox(W, 1 - tc, o.x, o.y)) {
          res.penFor = tc;
          res.ball = { owner: c, x: o.x, y: o.y };
        } else {
          res.ball = R.placeRestart(W, px, py, 'free', tc, M.clamp(o.x, 0.5, W.L - 0.5), M.clamp(o.y, 0.5, W.Wd - 0.5), c);
          res.restart = 'free';
        }
        break;
      }
      case 'ok':
        px[o.by] = o.x; py[o.by] = o.y;
        res.ball = { owner: o.by, x: o.x, y: o.y };
        break;
      case 'int':
        stopDefender(o.by);
        res.ball = { owner: o.by, x: px[o.by], y: py[o.by] };
        break;
      case 'lost':
        stopDefender(o.by); px[c] = S.sx[c]; py[c] = S.sy[c];
        res.ball = { owner: o.by, x: px[o.by], y: py[o.by] };
        break;
      case 'off':
        res.ball = R.placeRestart(W, px, py, 'free', 1 - tc, M.clamp(o.x, 0.5, W.L - 0.5), M.clamp(o.y, 0.5, W.Wd - 0.5), -1);
        res.restart = 'free';
        break;
      case 'clear': {
        // подкат в аут: защитник выбивает мяч за ближнюю боковую
        const dx = S.ex[c] - S.sx[c], dy = S.ey[c] - S.sy[c], l = Math.hypot(dx, dy) || 1;
        stopDefender(o.by);
        px[c] = M.clamp(o.x - dx / l * 0.9, 0.3, W.L - 0.3); py[c] = M.clamp(o.y - dy / l * 0.9, 0.3, W.Wd - 0.3);
        R.looseAt(W, px, py, M.clamp(o.x, 0.6, W.L - 0.6), o.y < W.Wd / 2 ? -1 : W.Wd + 1, 1 - tc, res);
        break;
      }
      case 'loose': case 'parry': case 'block': {
        const s = o.spread || 1;
        const last = o.last != null ? o.last : o.k === 'loose' ? tc : 1 - tc;
        if (o.tackler != null && o.at) {
          // мяч отлетел после подката: подкатывавший и владелец остаются в точке стыка
          const dx = S.ex[c] - S.sx[c], dy = S.ey[c] - S.sy[c], l = Math.hypot(dx, dy) || 1;
          stopDefender(o.tackler);
          px[c] = M.clamp(o.at.x - dx / l * 0.9, 0.3, W.L - 0.3); py[c] = M.clamp(o.at.y - dy / l * 0.9, 0.3, W.Wd - 0.3);
        }
        const jit = o.k === 'loose' ? 0 : s; // неточный пас — без кубика: мяч ложится в предсказанную точку
        R.looseAt(W, px, py, o.x + sp(jit), o.y + sp(jit), last, res, S);
        // для оценки (без кубика) ничейный мяч с большим разбросом — почти 50/50
        // No uncertainty spread: the landing point is exact.
        break;
      }
      case 'free': R.looseAt(W, px, py, o.x, o.y, tc, res, S, o.close); break;
      case 'none': R.looseAt(W, px, py, o.x, o.y, -1, res, S); break;
      case 'goal': res.goalFor = tc; break;
      case 'held': {
        // вратарь поймал мяч: соперники отходят, он спокойно вводит мяч в игру
        res.ball = R.placeRestart(W, px, py, 'gk', W.team[o.by], px[o.by], py[o.by], o.by);
        res.restart = 'gk';
        break;
      }
      case 'miss': {
        if (W.rules === 'fifa') {
          const sp2 = R.restartSpot(W, 'goalkick', 1 - tc, 0, o.y);
          res.ball = R.placeRestart(W, px, py, 'goalkick', 1 - tc, sp2.x, sp2.y, -1);
          res.restart = 'goalkick';
        } else {
          const gx = tc === 0 ? W.L - 2.5 : 2.5;
          R.looseAt(W, px, py, gx + sp(1), M.clamp(o.y + sp(3), 1, W.Wd - 1), -1, res);
          res.rebound = true;
        }
        break;
      }
      case 'gain': res.ball = { owner: o.by, x: px[o.by], y: py[o.by] }; break;
      default: res.ball = { owner: -1, x: o.x || W.L / 2, y: o.y || W.Wd / 2 };
    }
    return res;
  };
})(typeof window !== 'undefined' ? window : globalThis);

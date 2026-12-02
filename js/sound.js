/* Шах и Гол — звук. Всё синтезируется Web Audio (без файлов): удары по мячу, свисток, трибуны,
   рёв на гол и отдельные звуки для оценок ходов. Включается после первого действия пользователя. */
(function (G) {
  'use strict';
  const FC = G.FC;
  const S = FC.Sound = { ctx: null, master: null, crowdNode: null };

  const st = () => (FC.Profile && FC.Profile.data ? FC.Profile.settings() : { sound: true, volume: 0.7, crowd: true });
  S.enabled = () => st().sound !== false;

  function ctx() {
    if (!S.enabled()) return null;
    if (!S.ctx) {
      const AC = G.AudioContext || G.webkitAudioContext;
      if (!AC) return null;
      S.ctx = new AC();
      S.master = S.ctx.createGain();
      S.master.connect(S.ctx.destination);
      S.noiseBuf = makeNoise(S.ctx, 2);
    }
    if (S.ctx.state === 'suspended') S.ctx.resume();
    S.master.gain.value = (st().volume != null ? st().volume : 0.7) * 0.6;
    return S.ctx;
  }
  function makeNoise(c, sec) {
    const b = c.createBuffer(1, c.sampleRate * sec, c.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return b;
  }
  // огибающая громкости: быстрая атака, экспоненциальный спад
  function env(g, t, a, peak, dur) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + dur);
  }
  function tone(freq, t, dur, type, peak, slideTo) {
    const c = S.ctx, o = c.createOscillator(), g = c.createGain();
    o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    env(g, t, 0.01, peak || 0.3, dur);
    o.connect(g); g.connect(S.master); o.start(t); o.stop(t + dur + 0.05);
  }
  function noise(t, dur, filt, f0, f1, peak, q, attack) {
    const c = S.ctx, n = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    n.buffer = S.noiseBuf; n.loop = true;
    f.type = filt; f.frequency.setValueAtTime(f0, t); if (f1) f.frequency.exponentialRampToValueAtTime(f1, t + dur); f.Q.value = q || 1;
    env(g, t, attack || 0.01, peak, dur);
    n.connect(f); f.connect(g); g.connect(S.master); n.start(t); n.stop(t + dur + (attack || 0.01) + 0.1);
  }

  // ---------------------------------------------------------------- события
  S.kick = function (power, delay) {
    const c = ctx(); if (!c) return;
    const t = c.currentTime + (delay || 0), p = Math.max(0.2, Math.min(1, power || 0.6));
    tone(140, t, 0.09, 'sine', 0.55 * p, 55);          // глухой «тук»
    noise(t, 0.05, 'highpass', 1800, 0, 0.18 * p, 0.7);  // шлепок
  };
  S.whistle = function (times, long) {
    const c = ctx(); if (!c) return;
    let t = c.currentTime;
    for (let k = 0; k < (times || 1); k++) {
      const dur = long ? 0.55 : 0.22;
      const o = c.createOscillator(), lfo = c.createOscillator(), lg = c.createGain(), g = c.createGain();
      o.type = 'sine'; o.frequency.value = 2950;
      lfo.frequency.value = 38; lg.gain.value = 70; lfo.connect(lg); lg.connect(o.frequency);
      env(g, t, 0.015, 0.16, dur);
      o.connect(g); g.connect(S.master); o.start(t); lfo.start(t); o.stop(t + dur + 0.05); lfo.stop(t + dur + 0.05);
      t += dur + 0.12;
    }
  };
  S.goal = function (ours) {
    const c = ctx(); if (!c) return;
    const t = c.currentTime;
    if (ours) {
      noise(t, 2.6, 'bandpass', 700, 1100, 0.5, 0.6, 0.35);   // рёв трибун
      noise(t + 0.1, 2.2, 'bandpass', 2200, 1600, 0.18, 1.2, 0.3);
      [523, 659, 784].forEach((f) => tone(f, t + 0.15, 0.9, 'sawtooth', 0.05)); // «дудки»
    } else {
      noise(t, 1.6, 'lowpass', 900, 300, 0.3, 0.7, 0.2);       // разочарованный гул
    }
  };
  S.ooh = function () { // «у-у-у» трибун: сейв, промах, штанга
    const c = ctx(); if (!c) return;
    noise(c.currentTime, 1.0, 'bandpass', 900, 450, 0.25, 2.5, 0.12);
  };
  S.tackle = function () {
    const c = ctx(); if (!c) return;
    const t = c.currentTime;
    tone(90, t, 0.12, 'triangle', 0.35, 50);
    noise(t, 0.08, 'lowpass', 900, 0, 0.15, 0.7);
  };
  S.click = function () {
    const c = ctx(); if (!c) return;
    tone(1200, c.currentTime, 0.035, 'triangle', 0.06);
  };

  // звук оценки хода — как в шахматном разборе: яркий на «!!», глухой на зевок
  S.grade = function (cls) {
    const c = ctx(); if (!c || !cls) return;
    const t = c.currentTime + 0.05;
    switch (cls) {
      case 'brilliant': [1047, 1319, 1568, 2093].forEach((f, k) => tone(f, t + k * 0.07, 0.35, 'triangle', 0.16)); break;
      case 'great': [880, 1319].forEach((f, k) => tone(f, t + k * 0.08, 0.3, 'triangle', 0.15)); break;
      case 'best': tone(1175, t, 0.25, 'sine', 0.13); break;
      case 'good': tone(880, t, 0.16, 'sine', 0.09); break;
      case 'interesting': tone(740, t, 0.12, 'triangle', 0.1); tone(988, t + 0.09, 0.14, 'triangle', 0.1); break;
      case 'inaccuracy': tone(520, t, 0.14, 'triangle', 0.1); break;
      case 'mistake': tone(440, t, 0.14, 'triangle', 0.12); tone(330, t + 0.11, 0.2, 'triangle', 0.12); break;
      case 'blunder': tone(150, t, 0.4, 'sawtooth', 0.12, 90); tone(155, t, 0.4, 'square', 0.05, 92); break;
    }
  };

  // ---------------------------------------------------------------- фон трибун
  S.crowd = function (on) {
    const c = ctx();
    if (!c) { S.stopCrowd(); return; }
    if (!on || st().crowd === false) { S.stopCrowd(); return; }
    if (S.crowdNode) return;
    const n = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), lfo = c.createOscillator(), lg = c.createGain();
    n.buffer = S.noiseBuf; n.loop = true;
    f.type = 'bandpass'; f.frequency.value = 650; f.Q.value = 0.5;
    g.gain.value = 0.035; lfo.frequency.value = 0.15; lg.gain.value = 0.015;
    lfo.connect(lg); lg.connect(g.gain);
    n.connect(f); f.connect(g); g.connect(S.master); n.start(); lfo.start();
    S.crowdNode = { n, lfo, g };
  };
  S.stopCrowd = function () {
    if (!S.crowdNode) return;
    try { S.crowdNode.n.stop(); S.crowdNode.lfo.stop(); } catch (e) { /* уже остановлен */ }
    S.crowdNode = null;
  };
})(typeof window !== 'undefined' ? window : globalThis);

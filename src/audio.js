// Tüm sesler WebAudio ile sentezlenir (lisans ve dosya yok). Ana hat sıkıştırıcı + hafif yankı içerir; müzik ayrı kapatılabilir.
const SCALE = [0, 2, 4, 7, 9];                                    // majör pentatonik
const midi = (n) => 440 * Math.pow(2, (n - 69) / 12);

export class Sound {
  constructor() { this.ctx = null; this.sound = true; this.music = true; this.vibe = true; this.last = {}; this.tempo = 1; this.pop = 0; this.popAt = 0; }
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return; try { this.ctx = new AC({ latencyHint: 'interactive' }); } catch { return; }
      const c = this.ctx; const comp = c.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 5; comp.attack.value = 0.003; comp.release.value = 0.16; comp.connect(c.destination);
      this.fx = c.createGain(); this.fx.gain.value = 0.95; this.fx.connect(comp); this.mus = c.createGain(); this.mus.gain.value = 0; this.mus.connect(comp);
      const n = Math.floor(c.sampleRate * 1.1), ir = c.createBuffer(2, n, c.sampleRate); for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3.2); }
      const rv = c.createConvolver(); rv.buffer = ir; this.wet = c.createGain(); this.wet.gain.value = 0.22; this.wet.connect(rv); rv.connect(comp);
      const m = Math.floor(c.sampleRate); this.nb = c.createBuffer(1, m, c.sampleRate); const d = this.nb.getChannelData(0); for (let i = 0; i < m; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }
  setSound(b) { this.sound = b; if (!b) this.stopMusic(); else if (this.wantMusic) this.startMusic(); }
  setMusic(b) { this.music = b; if (!b) this.stopMusic(); else if (this.wantMusic) this.startMusic(); }
  setVibe(b) { this.vibe = b; }
  setTempo(t) { this.tempo = t; }
  haptic(ms = 12) { if (!this.vibe) return; try { const h = window.Capacitor?.Plugins?.Haptics; if (h?.vibrate) { h.vibrate({ duration: ms }); return; } navigator.vibrate?.(ms); } catch { /* yok */ } }
  tone(f, dur, { type = 'sine', vol = 0.18, to = 0, delay = 0, attack = 0.004, lp = 0, wet = 0, bus = null, at = 0 } = {}) {
    const c = this.ctx; if (!c) return; const t0 = at || c.currentTime + delay; const o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.setValueAtTime(f, t0); if (to) o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + attack); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur); let nd = o; if (lp) { const q = c.createBiquadFilter(); q.type = 'lowpass'; q.frequency.value = lp; o.connect(q); nd = q; }
    nd.connect(g); g.connect(bus || this.fx); if (wet) { const w = c.createGain(); w.gain.value = wet; g.connect(w); w.connect(this.wet); } o.start(t0); o.stop(t0 + dur + 0.03);
  }
  noise(dur, { vol = 0.12, lp = 600, to = 0, hp = 0, delay = 0, wet = 0, bus = null, at = 0 } = {}) {
    const c = this.ctx; if (!c) return; const t0 = at || c.currentTime + delay; const s = c.createBufferSource(); s.buffer = this.nb; s.loop = true; const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(lp, t0); if (to) f.frequency.exponentialRampToValueAtTime(to, t0 + dur);
    const g = c.createGain(); g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur); s.connect(f); let nd = f; if (hp) { const h = c.createBiquadFilter(); h.type = 'highpass'; h.frequency.value = hp; f.connect(h); nd = h; } nd.connect(g); g.connect(bus || this.fx); if (wet) { const w = c.createGain(); w.gain.value = wet; g.connect(w); w.connect(this.wet); }
    s.start(t0, Math.random() * 0.5); s.stop(t0 + dur + 0.02);
  }
  throttled(k, ms) { const n = performance.now(); if (n - (this.last[k] || -1e9) < ms) return false; this.last[k] = n; return true; }

  play(name, v = 0) {
    if (!this.sound) { if (name === 'error') this.haptic(40); return; }
    this.unlock(); if (!this.ctx) return; const T = (...a) => this.tone(...a), N = (...a) => this.noise(...a);
    switch (name) {
      case 'click': T(620, 0.06, { type: 'triangle', vol: 0.16, to: 980 }); break;
      case 'engine': if (!this.throttled(name, 90)) return; T(170, 0.22, { type: 'sawtooth', vol: 0.09, to: 420, lp: 900 }); N(0.24, { vol: 0.13, lp: 500, to: 2200 }); T(740, 0.05, { type: 'square', vol: 0.035, delay: 0.01 }); break;
      case 'depart': N(0.5, { vol: 0.12, lp: 700, to: 2800 }); T(150, 0.5, { type: 'sawtooth', vol: 0.07, to: 480, lp: 800 }); for (const d of [0.02, 0.15]) { T(587, 0.09, { type: 'square', vol: 0.05, delay: d, lp: 2600 }); T(740, 0.09, { type: 'square', vol: 0.05, delay: d, lp: 2600 }); } break;
      case 'park': T(190, 0.14, { vol: 0.28, to: 70 }); N(0.07, { vol: 0.12, lp: 1600 }); T(880, 0.07, { type: 'triangle', vol: 0.07, delay: 0.05, wet: 0.5 }); this.haptic(16); break;
      case 'board': {                                                // dolduça tizleşen "pop" dizisi
        if (!this.throttled(name, 42)) return; const i = Math.round(v * 14); const n = 60 + 12 * Math.floor(i / 5) + SCALE[i % 5]; const f = midi(n);
        T(f, 0.1, { vol: 0.2, to: f * 1.5, attack: 0.002 }); T(f * 2, 0.05, { type: 'triangle', vol: 0.05 }); if (this.throttled('hb', 130)) this.haptic(6); break; }
      case 'step': if (!this.throttled(name, 60)) return; N(0.025, { vol: 0.05, lp: 3800, hp: 900 }); break;
      case 'tunnel': T(130, 0.25, { vol: 0.16, to: 320 }); N(0.3, { vol: 0.09, lp: 400, to: 1800, wet: 0.6 }); break;
      case 'bump': T(130, 0.2, { type: 'square', vol: 0.2, to: 45, lp: 700 }); N(0.12, { vol: 0.24, lp: 2400 }); T(392, 0.13, { type: 'square', vol: 0.05, delay: 0.1, lp: 1800 }); T(330, 0.18, { type: 'square', vol: 0.05, delay: 0.2, lp: 1800 }); this.haptic(60); break;
      case 'error': T(220, 0.12, { type: 'square', vol: 0.09, to: 170, lp: 1100 }); T(165, 0.18, { type: 'square', vol: 0.09, to: 120, lp: 1000, delay: 0.1 }); this.haptic(40); break;
      case 'coin': T(988, 0.07, { type: 'square', vol: 0.06 }); T(1319, 0.24, { type: 'square', vol: 0.06, delay: 0.07, wet: 0.5 }); break;
      case 'vip': [0, 4, 7, 12, 16, 19].forEach((n, i) => T(midi(64 + n), 0.32, { type: 'triangle', vol: 0.13, delay: i * 0.05, wet: 0.7 })); N(0.5, { vol: 0.05, lp: 9000, hp: 4000, wet: 0.6 }); this.haptic(35); break;
      case 'vipFly': T(110, 1.3, { type: 'sawtooth', vol: 0.09, to: 440, lp: 900, wet: 0.4 }); T(165, 1.3, { type: 'triangle', vol: 0.1, to: 660, wet: 0.4 }); N(1.2, { vol: 0.12, lp: 600, to: 3800, wet: 0.4 }); [0, 7, 12, 16, 19, 24].forEach((n, i) => T(midi(67 + n), 0.3, { type: 'triangle', vol: 0.07, delay: 0.1 + i * 0.09, wet: 0.9 })); this.haptic(30); break;
      case 'vipOut': N(1.1, { vol: 0.15, lp: 900, to: 6000, wet: 0.5 }); T(220, 1.1, { type: 'sawtooth', vol: 0.08, to: 880, lp: 1400, wet: 0.4 }); [72, 76, 79, 84, 88, 91].forEach((n, i) => T(midi(n), 0.4, { type: 'triangle', vol: 0.12, delay: i * 0.07, wet: 0.9 })); this.haptic(45); break;
      case 'reveal': if (!this.throttled(name, 90)) return; T(660, 0.12, { type: 'triangle', vol: 0.1, to: 990, wet: 0.5 }); T(1320, 0.2, { type: 'triangle', vol: 0.07, delay: 0.08, wet: 0.6 }); break;
      case 'undo': T(740, 0.2, { type: 'triangle', vol: 0.13, to: 330, wet: 0.3 }); N(0.22, { vol: 0.08, lp: 3000, to: 500 }); break;
      case 'hard': for (const d of [0, 0.34]) { T(73, 0.5, { vol: 0.32, to: 48, delay: d }); N(0.16, { vol: 0.2, lp: 700, delay: d }); } [50, 53, 56, 62].forEach((n, i) => T(midi(n), 0.9, { type: 'sawtooth', vol: 0.05, lp: 1200, delay: 0.68 + i * 0.03, wet: 0.7 })); this.haptic(80); break;
      case 'unlock': T(320, 0.35, { vol: 0.14, to: 1280 }); [76, 80, 83, 88].forEach((n, i) => T(midi(n), 0.24, { type: 'triangle', vol: 0.08, delay: 0.16 + i * 0.06, wet: 0.6 })); this.haptic(25); break;
      case 'whoosh': N(0.42, { vol: 0.16, lp: 500, to: 4200, hp: 250, wet: 0.3 }); break;
      case 'shuffle': N(0.6, { vol: 0.14, lp: 700, to: 5200, hp: 300, wet: 0.5 }); for (let i = 0; i < 9; i++) T(midi(72 + SCALE[(i * 3) % 5] + (i % 3) * 5), 0.09, { type: 'triangle', vol: 0.08, delay: i * 0.05, wet: 0.4 }); break;
      case 'full': { const up = Math.min(5, Math.max(0, (v || 1) - 1)) * 2; [72, 76, 79, 84].forEach((n, i) => T(midi(n + up), 0.26, { type: 'triangle', vol: 0.15, delay: i * 0.045, wet: 0.6 })); T(midi(48 + up), 0.3, { vol: 0.2 }); N(0.25, { vol: 0.05, lp: 11000, hp: 5000, delay: 0.1 }); this.haptic(28); break; }
      case 'win': [60, 64, 67, 72, 67, 72, 76, 84].forEach((n, i) => { T(midi(n), 0.34, { type: 'triangle', vol: 0.16, delay: i * 0.09, wet: 0.7 }); T(midi(n - 12), 0.3, { vol: 0.1, delay: i * 0.09 }); }); [60, 64, 67, 72].forEach((n) => T(midi(n), 1.1, { type: 'triangle', vol: 0.08, delay: 0.78, wet: 0.9 })); this.haptic(70); break;
      case 'alarm': if (!this.throttled(name, 4000)) return; for (const d of [0, 0.22]) { T(880, 0.1, { type: 'square', vol: 0.06, delay: d, lp: 2600 }); T(660, 0.1, { type: 'square', vol: 0.05, delay: d + 0.1, lp: 2600 }); } this.haptic(45); break;
      case 'lose': [64, 60, 57, 52].forEach((n, i) => T(midi(n), 0.36, { type: 'triangle', vol: 0.16, delay: i * 0.16, to: midi(n - 1), wet: 0.6 })); this.haptic(90); break;
      default: break;
    }
  }

  // ---- hafif döngü müzik: bas + arpej + shaker (110 bpm)
  startMusic() {
    this.wantMusic = true; if (!this.music || !this.sound || this.mt) return; this.unlock(); if (!this.ctx) return; const c = this.ctx; this.mus.gain.cancelScheduledValues(c.currentTime); this.mus.gain.setTargetAtTime(0.42, c.currentTime, 0.8);
    const CH = [[48, 0, 4, 7, 11], [45, 0, 3, 7, 10], [41, 0, 4, 7, 11], [43, 0, 4, 7, 9]]; const PAT = [0, 2, 1, 3, 2, 4, 1, 2, 0, 3, 2, 4, 3, 1, 2, 4]; let st = 0, next = c.currentTime + 0.1;
    this.mt = setInterval(() => {
      if (c.state !== 'running') { next = c.currentTime + 0.1; return; }
      if (next < c.currentTime - 0.3) next = c.currentTime + 0.05;
      while (next < c.currentTime + 0.25) {
        const ch = CH[Math.floor(st / 16) % 4], i = st % 16, bus = this.mus, b = 60 / 110 / 4 / this.tempo; const root = ch[0];
        if (i % 8 === 0 || i === 6 || i === 14) this.tone(midi(root), 0.26, { type: 'triangle', vol: 0.26, at: next, bus, lp: 700 });
        if (PAT[i] && (i % 2 === 0 || (Math.floor(st / 64) % 2 && i % 4 === 3))) this.tone(midi(root + 24 + ch[PAT[i]] ), 0.2, { type: 'triangle', vol: 0.085, at: next, bus, wet: 0.35 });
        if (i % 4 === 2) this.noise(0.045, { vol: 0.06, lp: 9000, hp: 5200, at: next, bus });
        if (i % 8 === 4) this.noise(0.09, { vol: 0.07, lp: 3200, hp: 900, at: next, bus });
        if (i % 8 === 0) this.tone(120, 0.12, { vol: 0.26, to: 46, at: next, bus });
        next += b; st++;
      }
    }, 90);
  }
  stopMusic() { clearInterval(this.mt); this.mt = null; if (this.ctx) this.mus.gain.setTargetAtTime(0, this.ctx.currentTime, 0.1); }
  duck(sec) { if (!this.ctx || !this.mt) return; const t = this.ctx.currentTime; this.mus.gain.setTargetAtTime(0.1, t, 0.1); this.mus.gain.setTargetAtTime(0.42, t + sec, 0.5); }
  suspend() { this.ctx?.suspend(); } resume() { if (this.ctx) this.ctx.resume(); }
}

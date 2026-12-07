export class FoleyEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.noiseBuffer = null;
    this.enabled = true;

    this.pairTimestamps = new Map();
    this.activeVoices = 0;
    this.maxVoices = 10;

    // Moldeo continuo
    this.moldNodes = null;

    // Fractura carga continua
    this.fractureNodes = null;

    // Grabadora de Canica Sonora
    this.mediaRecorder = null;
    this.recordStream = null;
    this.recordChunks = [];
    this.recordTimer = null;
    this.recordAnalyser = null;
    this.recordSource = null;
    this.recordStartedAt = 0;
    this.recordMimeType = '';

    // Reproducción de Canica Sonora
    this.currentAudioEl = null;
    this.currentAudioUrl = null;
    this.playRaf = null;

    // Detector de soplido
    this.blowStream = null;
    this.blowSource = null;
    this.blowAnalyser = null;
    this.blowRaf = null;
    this.blowActive = false;

    // Aguja geológica sonora
    this.needleNodes = null;
  }

  setEnabled(enabled) {
    this.enabled = Boolean(enabled);
    if (!this.enabled) {
      this.stopMoldTone();
      this.stopFractureCharge();
      this.stopStrataNeedle();
    }
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.enabled ? 0.78 : 0.0, this.ctx.currentTime, 0.02);
    }
  }

  ensureContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -16;
      comp.knee.value = 18;
      comp.ratio.value = 6;
      comp.attack.value = 0.003;
      comp.release.value = 0.14;

      this.master = this.ctx.createGain();
      this.master.gain.value = this.enabled ? 0.78 : 0.0;
      comp.connect(this.master);
      this.master.connect(this.ctx.destination);
      this.comp = comp;

      // 1.5s white noise buffer reusable
      const len = Math.floor(this.ctx.sampleRate * 1.5);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = buf;
    }
    return this.ctx;
  }

  async unlock() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        // Ignorar si aún no hay interacción válida
      }
    }
  }

  _canSpawnVoice() {
    return this.enabled && this.ctx && this.ctx.state === 'running' && this.activeVoices < this.maxVoices;
  }

  _trackVoice(durationSec) {
    this.activeVoices++;
    setTimeout(() => {
      this.activeVoices = Math.max(0, this.activeVoices - 1);
    }, Math.max(30, durationSec * 1000 + 20));
  }

  playCollision(matA, matB, relSpeed, massA = 2, massB = 2, pairKey = '') {
    if (!this.enabled) return;
    if (relSpeed < 1.15) return;

    const nowMs = performance.now();
    if (pairKey) {
      const last = this.pairTimestamps.get(pairKey) || 0;
      if (nowMs - last < 65) return;
      this.pairTimestamps.set(pairKey, nowMs);
      if (this.pairTimestamps.size > 160) {
        // Limpieza ligera
        for (const [k, ts] of this.pairTimestamps) {
          if (nowMs - ts > 1200) this.pairTimestamps.delete(k);
        }
      }
    }

    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== 'running') return;
    if (!this._canSpawnVoice()) return;

    const intensity = Math.min(1, Math.max(0.06, (relSpeed - 1.0) / 14));
    const dominant =
      matA === 'brass' || matB === 'brass'
        ? 'brass'
        : matA === 'wall'
          ? matB
          : matB === 'wall'
            ? matA
            : massA >= massB
              ? matA
              : matB;

    const avgMass = Math.max(0.6, Math.min(8, (massA + massB) * 0.5));
    const massPitch = Math.pow(2.2 / avgMass, 0.24);
    const t = ctx.currentTime;

    if (dominant === 'brass') {
      this._playBrassStrike(t, intensity, massPitch);
    } else if (dominant === 'cinnabar') {
      this._playCinnabarTap(t, intensity, massPitch);
    } else if (dominant === 'ochre') {
      this._playOchreThud(t, intensity, massPitch);
    } else if (dominant === 'copper') {
      this._playCopperClank(t, intensity, massPitch);
    } else if (dominant === 'cobalt') {
      this._playCobaltChime(t, intensity, massPitch);
    } else if (dominant === 'obsidian') {
      this._playObsidianClick(t, intensity, massPitch);
    } else {
      this._playOchreThud(t, intensity * 0.8, massPitch);
    }
  }

  _playCinnabarTap(t, intensity, massPitch) {
    const ctx = this.ctx;
    const dur = 0.075;
    this._trackVoice(dur);

    // Cerámica seca aguda: bandpass 1600-2400Hz + pulso triangular
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = Math.min(3400, (1750 + Math.random() * 550) * massPitch);
    bp.Q.value = 5.5;

    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.28 * intensity, t);
    ng.gain.exponentialRampToValueAtTime(0.001, t + dur);

    noise.connect(bp).connect(ng).connect(this.comp);
    noise.start(t);
    noise.stop(t + dur);

    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    const f0 = 1920 * massPitch;
    osc.frequency.setValueAtTime(f0, t);
    osc.frequency.exponentialRampToValueAtTime(f0 * 0.62, t + 0.045);

    const og = ctx.createGain();
    og.gain.setValueAtTime(0.16 * intensity, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 0.048);

    osc.connect(og).connect(this.comp);
    osc.start(t);
    osc.stop(t + 0.05);
  }

  _playOchreThud(t, intensity, massPitch) {
    const ctx = this.ctx;
    const dur = 0.095;
    this._trackVoice(dur);

    // Arenisca cálida mate: bandpass 600-950Hz + pulso grave amortiguado
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = (650 + Math.random() * 260) * massPitch;
    bp.Q.value = 2.4;

    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.24 * intensity, t);
    ng.gain.exponentialRampToValueAtTime(0.001, t + dur);

    noise.connect(bp).connect(ng).connect(this.comp);
    noise.start(t);
    noise.stop(t + dur);

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    const f0 = 210 * massPitch;
    osc.frequency.setValueAtTime(f0, t);
    osc.frequency.exponentialRampToValueAtTime(85, t + 0.065);

    const og = ctx.createGain();
    og.gain.setValueAtTime(0.2 * intensity, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 0.07);

    osc.connect(og).connect(this.comp);
    osc.start(t);
    osc.stop(t + 0.075);
  }

  _playCopperClank(t, intensity, massPitch) {
    const ctx = this.ctx;
    const dur = 0.16;
    this._trackVoice(dur);

    // Resonancia metálica sorda grave: 220Hz + 347Hz inarmónicos
    const freqs = [220 * massPitch, 347 * massPitch];
    for (let i = 0; i < freqs.length; i++) {
      const osc = ctx.createOscillator();
      osc.type = i === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freqs[i], t);

      const g = ctx.createGain();
      g.gain.setValueAtTime((i === 0 ? 0.19 : 0.12) * intensity, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur * (i === 0 ? 1 : 0.78));

      osc.connect(g).connect(this.comp);
      osc.start(t);
      osc.stop(t + dur);
    }
  }

  _playCobaltChime(t, intensity, massPitch) {
    const ctx = this.ctx;
    const dur = 0.2;
    this._trackVoice(dur);

    // Tintineo cristalino limpio 2800-3600Hz
    const f0 = (2880 + Math.random() * 620) * Math.max(0.85, Math.min(1.15, massPitch));
    const osc1 = ctx.createOscillator();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(f0, t);

    const osc2 = ctx.createOscillator();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(f0 * 1.49, t);

    const g1 = ctx.createGain();
    g1.gain.setValueAtTime(0.16 * intensity, t);
    g1.gain.exponentialRampToValueAtTime(0.0008, t + dur);

    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(0.07 * intensity, t);
    g2.gain.exponentialRampToValueAtTime(0.0008, t + dur * 0.65);

    osc1.connect(g1).connect(this.comp);
    osc2.connect(g2).connect(this.comp);
    osc1.start(t);
    osc2.start(t);
    osc1.stop(t + dur);
    osc2.stop(t + dur * 0.7);
  }

  _playObsidianClick(t, intensity, massPitch) {
    const ctx = this.ctx;
    const dur = 0.065;
    this._trackVoice(dur);

    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 3900;

    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.24 * intensity, t);
    ng.gain.exponentialRampToValueAtTime(0.001, t + 0.045);

    noise.connect(hp).connect(ng).connect(this.comp);
    noise.start(t);
    noise.stop(t + 0.05);

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(4350 * massPitch, t);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.12 * intensity, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + dur);

    osc.connect(og).connect(this.comp);
    osc.start(t);
    osc.stop(t + dur);
  }

  _playBrassStrike(t, intensity, massPitch) {
    const ctx = this.ctx;
    const dur = 0.24;
    this._trackVoice(dur);

    const partials = [1180, 2740, 4210];
    const gains = [0.14, 0.09, 0.05];
    partials.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f * Math.max(0.85, Math.min(1.15, massPitch)), t);
      const g = ctx.createGain();
      g.gain.setValueAtTime(gains[idx] * intensity, t);
      g.gain.exponentialRampToValueAtTime(0.0008, t + dur / (1 + idx * 0.35));
      osc.connect(g).connect(this.comp);
      osc.start(t);
      osc.stop(t + dur);
    });
  }

  startMoldTone() {
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== 'running') return;
    this.stopMoldTone();

    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(140, t);

    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(70, t);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(420, t);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(0.11, t + 0.12);

    osc.connect(filter);
    sub.connect(filter);
    filter.connect(gain).connect(this.comp);

    osc.start(t);
    sub.start(t);

    this.moldNodes = { osc, sub, filter, gain };
  }

  updateMoldTone(progress01) {
    if (!this.moldNodes || !this.ctx) return;
    const p = Math.max(0, Math.min(1, progress01));
    const t = this.ctx.currentTime;
    const freq = 135 + p * 260;
    this.moldNodes.osc.frequency.setTargetAtTime(freq, t, 0.03);
    this.moldNodes.sub.frequency.setTargetAtTime(freq * 0.5, t, 0.03);
    this.moldNodes.filter.frequency.setTargetAtTime(380 + p * 1200, t, 0.04);
  }

  stopMoldTone() {
    if (!this.moldNodes || !this.ctx) {
      this.moldNodes = null;
      return;
    }
    const { osc, sub, gain } = this.moldNodes;
    const t = this.ctx.currentTime;
    try {
      gain.gain.cancelScheduledValues(t);
      gain.gain.setTargetAtTime(0.0001, t, 0.03);
      osc.stop(t + 0.12);
      sub.stop(t + 0.12);
    } catch {
      // ignore
    }
    this.moldNodes = null;
  }

  startFractureCharge() {
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== 'running') return;
    this.stopFractureCharge();

    const t = ctx.currentTime;
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    noise.loop = true;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(360, t);
    bp.Q.value = 3.2;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(0.14, t + 0.25);

    noise.connect(bp).connect(gain).connect(this.comp);
    noise.start(t);
    this.fractureNodes = { noise, bp, gain };
  }

  updateFractureCharge(progress01) {
    if (!this.fractureNodes || !this.ctx) return;
    const p = Math.max(0, Math.min(1, progress01));
    const t = this.ctx.currentTime;
    this.fractureNodes.bp.frequency.setTargetAtTime(360 + p * 1650, t, 0.03);
    this.fractureNodes.gain.gain.setTargetAtTime(0.04 + p * 0.16, t, 0.03);
  }

  stopFractureCharge() {
    if (!this.fractureNodes || !this.ctx) {
      this.fractureNodes = null;
      return;
    }
    const { noise, gain } = this.fractureNodes;
    const t = this.ctx.currentTime;
    try {
      gain.gain.cancelScheduledValues(t);
      gain.gain.setTargetAtTime(0.0001, t, 0.02);
      noise.stop(t + 0.09);
    } catch {
      // ignore
    }
    this.fractureNodes = null;
  }

  playFractureExplosion(material = 'ochre', grams = 50) {
    this.stopFractureCharge();
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== 'running') return;

    const t = ctx.currentTime;
    const scale = Math.min(1.25, Math.max(0.7, grams / 55));

    // Crujido inicial seco
    const snap = ctx.createBufferSource();
    snap.buffer = this.noiseBuffer;
    const hp = ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.value = material === 'cinnabar' ? 1900 : material === 'copper' ? 920 : 1350;
    hp.Q.value = 1.6;
    const sg = ctx.createGain();
    sg.gain.setValueAtTime(0.38 * scale, t);
    sg.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
    snap.connect(hp).connect(sg).connect(this.comp);
    snap.start(t);
    snap.stop(t + 0.15);

    // Lluvia granulada de arena (22 micro-granos en cascada)
    const grainCount = 22;
    for (let i = 0; i < grainCount; i++) {
      const delay = 0.03 + Math.pow(Math.random(), 1.3) * 0.42;
      const gt = t + delay;
      const grain = ctx.createBufferSource();
      grain.buffer = this.noiseBuffer;
      const gbp = ctx.createBiquadFilter();
      gbp.type = 'bandpass';
      gbp.frequency.value = 950 + Math.random() * 2400;
      gbp.Q.value = 4.2;
      const gg = ctx.createGain();
      const amp = (0.04 + Math.random() * 0.06) * scale;
      gg.gain.setValueAtTime(amp, gt);
      gg.gain.exponentialRampToValueAtTime(0.001, gt + 0.035);
      grain.connect(gbp).connect(gg).connect(this.comp);
      grain.start(gt, Math.random() * 0.6, 0.04);
    }
  }

  playObsidianShatter() {
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== 'running') return;

    const t = ctx.currentTime;
    // Estallido cortante de cristal fino
    for (let i = 0; i < 12; i++) {
      const gt = t + Math.random() * 0.14;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(2600 + Math.random() * 3800, gt);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.11, gt);
      g.gain.exponentialRampToValueAtTime(0.0008, gt + 0.055);
      osc.connect(g).connect(this.comp);
      osc.start(gt);
      osc.stop(gt + 0.06);
    }

    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 3200;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.3, t);
    ng.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
    noise.connect(hp).connect(ng).connect(this.comp);
    noise.start(t);
    noise.stop(t + 0.24);
  }

  playTectonicWeld() {
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== 'running') return;

    const t = ctx.currentTime;
    // Retumbo grave sub-bajo + fricción mineral
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(98, t);
    osc.frequency.exponentialRampToValueAtTime(34, t + 0.36);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.42, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.38);

    osc.connect(g).connect(this.comp);
    osc.start(t);
    osc.stop(t + 0.4);

    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(520, t);
    bp.frequency.linearRampToValueAtTime(240, t + 0.28);
    bp.Q.value = 2.0;

    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.22, t);
    ng.gain.exponentialRampToValueAtTime(0.001, t + 0.3);

    noise.connect(bp).connect(ng).connect(this.comp);
    noise.start(t);
    noise.stop(t + 0.32);
  }

  playCrustCrack() {
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== 'running') return;

    const t = ctx.currentTime;
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 2400;
    bp.Q.value = 2.8;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.3, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
    noise.connect(bp).connect(g).connect(this.comp);
    noise.start(t);
    noise.stop(t + 0.09);
  }

  playSieveSlide(opening) {
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== 'running') return;

    const t = ctx.currentTime;
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(opening ? 1300 : 1800, t);
    bp.frequency.linearRampToValueAtTime(opening ? 1850 : 1050, t + 0.14);
    bp.Q.value = 4.5;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.14, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);

    noise.connect(bp).connect(g).connect(this.comp);
    noise.start(t);
    noise.stop(t + 0.17);
  }

  playWindGust(strength01 = 0.7) {
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== 'running') return;

    const t = ctx.currentTime;
    const dur = 0.45;
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(420, t);
    bp.frequency.exponentialRampToValueAtTime(980, t + 0.18);
    bp.frequency.exponentialRampToValueAtTime(340, t + dur);
    bp.Q.value = 1.4;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.22 * Math.max(0.25, strength01), t + 0.08);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);

    noise.connect(bp).connect(g).connect(this.comp);
    noise.start(t);
    noise.stop(t + dur + 0.02);
  }

  // =========================================================================
  // CANICAS SONORAS: GRABACIÓN Y REPRODUCCIÓN (MediaRecorder)
  // =========================================================================
  async startVoiceRecording(onSample, onAutoStop) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('Micrófono no disponible en este navegador');
    }

    const ctx = this.ensureContext();
    if (ctx && ctx.state === 'suspended') {
      await ctx.resume().catch(() => {});
    }

    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    this.recordStream = stream;
    this.recordChunks = [];

    const candidates = [
      'audio/webm;codecs=opus',
      'audio/webm',
      'audio/mp4',
      'audio/ogg;codecs=opus',
    ];
    let mimeType = '';
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported) {
      mimeType = candidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';
    }
    this.recordMimeType = mimeType;

    const recorder = mimeType
      ? new MediaRecorder(stream, { mimeType })
      : new MediaRecorder(stream);

    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) {
        this.recordChunks.push(e.data);
      }
    };

    this.mediaRecorder = recorder;
    this.recordStartedAt = performance.now();

    if (ctx) {
      this.recordSource = ctx.createMediaStreamSource(stream);
      this.recordAnalyser = ctx.createAnalyser();
      this.recordAnalyser.fftSize = 128;
      this.recordSource.connect(this.recordAnalyser);
    }

    const livePeaks = [];
    const sampleBuf = this.recordAnalyser
      ? new Uint8Array(this.recordAnalyser.frequencyBinCount)
      : null;

    const poll = () => {
      if (!this.mediaRecorder || this.mediaRecorder.state !== 'recording') return;
      const elapsed = (performance.now() - this.recordStartedAt) / 1000;
      let level = 0.15;
      if (this.recordAnalyser && sampleBuf) {
        this.recordAnalyser.getByteTimeDomainData(sampleBuf);
        let maxDev = 0;
        for (let i = 0; i < sampleBuf.length; i++) {
          const dev = Math.abs(sampleBuf[i] - 128) / 128;
          if (dev > maxDev) maxDev = dev;
        }
        level = Math.min(1, maxDev * 2.2);
      }
      livePeaks.push(level);
      if (onSample) onSample(elapsed, level, livePeaks);
      this.recordTimer = requestAnimationFrame(poll);
    };

    recorder.start(100);
    this.recordTimer = requestAnimationFrame(poll);

    this.recordAutoTimeout = setTimeout(() => {
      if (onAutoStop) onAutoStop();
    }, 6000);
  }

  async stopVoiceRecording() {
    if (this.recordTimer) {
      cancelAnimationFrame(this.recordTimer);
      this.recordTimer = null;
    }
    if (this.recordAutoTimeout) {
      clearTimeout(this.recordAutoTimeout);
      this.recordAutoTimeout = null;
    }

    const duration = Math.min(
      6.0,
      Math.max(0.25, (performance.now() - this.recordStartedAt) / 1000)
    );

    const recorder = this.mediaRecorder;
    if (!recorder) return null;

    const blob = await new Promise((resolve) => {
      if (recorder.state === 'inactive') {
        resolve(new Blob(this.recordChunks, { type: this.recordMimeType || 'audio/webm' }));
        return;
      }
      recorder.onstop = () => {
        resolve(
          new Blob(this.recordChunks, {
            type: recorder.mimeType || this.recordMimeType || 'audio/webm',
          })
        );
      };
      try {
        recorder.stop();
      } catch {
        resolve(new Blob(this.recordChunks, { type: 'audio/webm' }));
      }
    });

    if (this.recordSource) {
      try {
        this.recordSource.disconnect();
      } catch {
        // ignore
      }
      this.recordSource = null;
    }
    this.recordAnalyser = null;

    if (this.recordStream) {
      this.recordStream.getTracks().forEach((tr) => tr.stop());
      this.recordStream = null;
    }
    this.mediaRecorder = null;

    const waveform = await this.extractWaveform(blob, 48);
    return {
      blob,
      mimeType: blob.type || 'audio/webm',
      duration,
      waveform,
    };
  }

  async extractWaveform(blob, bins = 48) {
    const fallback = () => {
      const arr = [];
      for (let i = 0; i < bins; i++) {
        arr.push(0.22 + 0.55 * Math.abs(Math.sin(i * 0.43 + 0.7)));
      }
      return arr;
    };
    if (!blob || blob.size === 0) return fallback();

    try {
      const ctx = this.ensureContext();
      if (!ctx) return fallback();
      const buf = await blob.arrayBuffer();
      const audioBuf = await ctx.decodeAudioData(buf);
      const data = audioBuf.getChannelData(0);
      const step = Math.max(1, Math.floor(data.length / bins));
      const peaks = [];
      let globalMax = 0.001;
      for (let i = 0; i < bins; i++) {
        let peak = 0;
        const start = i * step;
        const end = Math.min(data.length, start + step);
        for (let j = start; j < end; j++) {
          const v = Math.abs(data[j]);
          if (v > peak) peak = v;
        }
        if (peak > globalMax) globalMax = peak;
        peaks.push(peak);
      }
      return peaks.map((p) => Math.max(0.1, Math.min(1, p / globalMax)));
    } catch {
      return fallback();
    }
  }

  playAudioBlob(blob, onProgress, onEnd) {
    this.stopAudioPlayback();
    if (!blob) {
      if (onEnd) onEnd();
      return;
    }

    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    this.currentAudioEl = audio;
    this.currentAudioUrl = url;

    const tick = () => {
      if (!this.currentAudioEl) return;
      const dur = audio.duration && isFinite(audio.duration) ? audio.duration : 1;
      const prog = Math.max(0, Math.min(1, audio.currentTime / dur));
      if (onProgress) onProgress(prog);
      if (!audio.paused && !audio.ended) {
        this.playRaf = requestAnimationFrame(tick);
      }
    };

    audio.onplay = () => {
      this.playRaf = requestAnimationFrame(tick);
    };

    const cleanup = () => {
      if (this.playRaf) {
        cancelAnimationFrame(this.playRaf);
        this.playRaf = null;
      }
      if (this.currentAudioUrl === url) {
        URL.revokeObjectURL(url);
        this.currentAudioUrl = null;
        this.currentAudioEl = null;
      }
      if (onEnd) onEnd();
    };

    audio.onended = cleanup;
    audio.onerror = cleanup;
    audio.play().catch(cleanup);
  }

  stopAudioPlayback() {
    if (this.playRaf) {
      cancelAnimationFrame(this.playRaf);
      this.playRaf = null;
    }
    if (this.currentAudioEl) {
      try {
        this.currentAudioEl.pause();
      } catch {
        // ignore
      }
      this.currentAudioEl = null;
    }
    if (this.currentAudioUrl) {
      URL.revokeObjectURL(this.currentAudioUrl);
      this.currentAudioUrl = null;
    }
  }

  // =========================================================================
  // DETECTOR DE SOPLIDO AL MICRÓFONO
  // =========================================================================
  async startBlowDetector(onWind) {
    if (this.blowActive) return { ok: true };
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      return { ok: false, reason: 'Sin acceso a micrófono' };
    }

    try {
      const ctx = this.ensureContext();
      if (ctx && ctx.state === 'suspended') {
        await ctx.resume().catch(() => {});
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });
      this.blowStream = stream;
      this.blowSource = ctx.createMediaStreamSource(stream);
      this.blowAnalyser = ctx.createAnalyser();
      this.blowAnalyser.fftSize = 512;
      this.blowAnalyser.smoothingTimeConstant = 0.65;
      this.blowSource.connect(this.blowAnalyser);
      this.blowActive = true;

      const freqData = new Uint8Array(this.blowAnalyser.frequencyBinCount);
      let sustainedFrames = 0;

      const loop = () => {
        if (!this.blowActive || !this.blowAnalyser) return;
        this.blowAnalyser.getByteFrequencyData(freqData);

        let lowEnergy = 0;
        let midEnergy = 0;
        let highEnergy = 0;
        const n = freqData.length;
        for (let i = 1; i < n; i++) {
          const v = freqData[i];
          if (i < 16) lowEnergy += v;
          else if (i < 64) midEnergy += v;
          else highEnergy += v;
        }
        lowEnergy /= 15;
        midEnergy /= 48;
        highEnergy /= Math.max(1, n - 64);

        const total = lowEnergy * 0.4 + midEnergy * 0.4 + highEnergy * 0.2;
        const flatness = Math.min(lowEnergy, midEnergy) / (Math.max(lowEnergy, midEnergy) + 1);

        // El soplido tiene energía de banda ancha continua (bajos + medios)
        if (total > 34 && flatness > 0.25) {
          sustainedFrames++;
          if (sustainedFrames >= 5) {
            const strength = Math.min(1, (total - 30) / 110);
            if (onWind) onWind(strength);
          }
        } else {
          sustainedFrames = Math.max(0, sustainedFrames - 1);
        }

        this.blowRaf = requestAnimationFrame(loop);
      };

      this.blowRaf = requestAnimationFrame(loop);
      return { ok: true };
    } catch (err) {
      this.stopBlowDetector();
      return { ok: false, reason: err?.message || 'Permiso de micrófono denegado' };
    }
  }

  stopBlowDetector() {
    this.blowActive = false;
    if (this.blowRaf) {
      cancelAnimationFrame(this.blowRaf);
      this.blowRaf = null;
    }
    if (this.blowSource) {
      try {
        this.blowSource.disconnect();
      } catch {
        // ignore
      }
      this.blowSource = null;
    }
    this.blowAnalyser = null;
    if (this.blowStream) {
      this.blowStream.getTracks().forEach((t) => t.stop());
      this.blowStream = null;
    }
  }

  // =========================================================================
  // AGUJA GEOLÓGICA SONORA (SCRUBBER DE ESTRATOS)
  // =========================================================================
  startStrataNeedle() {
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== 'running') return;
    if (this.needleNodes) return;

    const t = ctx.currentTime;
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    noise.loop = true;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(280, t);
    bp.Q.setValueAtTime(3.2, t);

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(140, t);

    const oscGain = ctx.createGain();
    oscGain.gain.setValueAtTime(0.035, t);

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.001, t);
    masterGain.gain.linearRampToValueAtTime(0.16, t + 0.06);

    noise.connect(bp).connect(masterGain);
    osc.connect(oscGain).connect(masterGain);
    masterGain.connect(this.comp);

    noise.start(t);
    osc.start(t);
    this.needleNodes = { noise, bp, osc, oscGain, masterGain };
  }

  updateStrataNeedle(stratum) {
    if (!this.enabled) return;
    if (!this.needleNodes) this.startStrataNeedle();
    if (!this.needleNodes || !this.ctx) return;

    const t = this.ctx.currentTime;
    const mats = stratum?.materials || {};
    const total = Math.max(1, stratum?.totalGrams || 1);

    const cinnabarRatio = (mats.cinnabar || 0) / total;
    const copperRatio = (mats.copper || 0) / total;
    const cobaltRatio = (mats.cobalt || 0) / total;
    const ashRatio = Math.min(0.6, (stratum?.ashGrams || 0) / Math.max(40, total));

    // Peso y proporción mineral determinan frecuencia, rugosidad Q y tono armónico
    const massNorm = Math.min(1, total / 350);
    const freq = 180 + cinnabarRatio * 540 + cobaltRatio * 720 - copperRatio * 80 + (1 - massNorm) * 140;
    const q = 1.6 + copperRatio * 4.5 + ashRatio * 3.0;
    const oscFreq = 92 + cobaltRatio * 180 + cinnabarRatio * 95 + massNorm * 45;

    this.needleNodes.bp.frequency.setTargetAtTime(Math.max(120, Math.min(1800, freq)), t, 0.04);
    this.needleNodes.bp.Q.setTargetAtTime(q, t, 0.04);
    this.needleNodes.osc.frequency.setTargetAtTime(oscFreq, t, 0.04);
    this.needleNodes.oscGain.gain.setTargetAtTime(0.02 + cobaltRatio * 0.045, t, 0.04);
  }

  stopStrataNeedle() {
    if (!this.needleNodes || !this.ctx) {
      this.needleNodes = null;
      return;
    }
    const { noise, osc, masterGain } = this.needleNodes;
    const t = this.ctx.currentTime;
    try {
      masterGain.gain.cancelScheduledValues(t);
      masterGain.gain.setTargetAtTime(0.0001, t, 0.04);
      noise.stop(t + 0.14);
      osc.stop(t + 0.14);
    } catch {
      // ignore
    }
    this.needleNodes = null;
  }
}

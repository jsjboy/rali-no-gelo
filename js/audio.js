export class RallyAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.initialized = false;

    this.masterGain = null;
    this.engineGain = null;
    this.engineOscA = null;
    this.engineOscB = null;
    this.engineFilter = null;

    this.skidGain = null;
    this.skidFilter = null;
  }

  ensureContext() {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    try {
      const ctx = new AudioCtx();
      this.ctx = ctx;

      this.masterGain = ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.42;
      this.masterGain.connect(ctx.destination);

      // Motor boxer/turbo procedural
      this.engineOscA = ctx.createOscillator();
      this.engineOscA.type = 'sawtooth';
      this.engineOscA.frequency.value = 58;

      this.engineOscB = ctx.createOscillator();
      this.engineOscB.type = 'triangle';
      this.engineOscB.frequency.value = 116;

      this.engineFilter = ctx.createBiquadFilter();
      this.engineFilter.type = 'lowpass';
      this.engineFilter.frequency.value = 260;
      this.engineFilter.Q.value = 3.2;

      this.engineGain = ctx.createGain();
      this.engineGain.gain.value = 0.0;

      this.engineOscA.connect(this.engineFilter);
      this.engineOscB.connect(this.engineFilter);
      this.engineFilter.connect(this.engineGain);
      this.engineGain.connect(this.masterGain);

      this.engineOscA.start();
      this.engineOscB.start();

      // Derrapagem na neve (ruído filtrado)
      const bufferSize = ctx.sampleRate * 2;
      const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const output = noiseBuffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        output[i] = Math.random() * 2 - 1;
      }

      const noiseSource = ctx.createBufferSource();
      noiseSource.buffer = noiseBuffer;
      noiseSource.loop = true;

      this.skidFilter = ctx.createBiquadFilter();
      this.skidFilter.type = 'bandpass';
      this.skidFilter.frequency.value = 950;
      this.skidFilter.Q.value = 1.6;

      this.skidGain = ctx.createGain();
      this.skidGain.gain.value = 0.0;

      noiseSource.connect(this.skidFilter);
      this.skidFilter.connect(this.skidGain);
      this.skidGain.connect(this.masterGain);
      noiseSource.start();

      this.initialized = true;
    } catch {
      // Navegador bloqueou ou não suporta Web Audio API
    }
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.42, this.ctx.currentTime, 0.04);
    }
    return this.muted;
  }

  setEngineState(rpmNorm, throttle, slipNorm, isPaused = false) {
    if (!this.initialized || !this.ctx) return;
    const now = this.ctx.currentTime;

    if (isPaused) {
      this.engineGain.gain.setTargetAtTime(0, now, 0.12);
      this.skidGain.gain.setTargetAtTime(0, now, 0.08);
      return;
    }

    const r = Math.min(1.2, Math.max(0, rpmNorm));
    const thr = Math.min(1, Math.max(0, throttle));
    const slip = Math.min(1, Math.max(0, slipNorm));

    const baseFreq = 50 + r * 145;
    this.engineOscA.frequency.setTargetAtTime(baseFreq, now, 0.05);
    this.engineOscB.frequency.setTargetAtTime(baseFreq * 1.98, now, 0.05);
    this.engineFilter.frequency.setTargetAtTime(220 + r * 920 + thr * 420, now, 0.06);
    this.engineGain.gain.setTargetAtTime(0.08 + thr * 0.12 + r * 0.07, now, 0.06);

    this.skidFilter.frequency.setTargetAtTime(750 + slip * 900, now, 0.06);
    this.skidGain.gain.setTargetAtTime(slip * 0.22, now, 0.05);
  }

  playTone(freq, duration, type = 'sine', gainLevel = 0.24, delay = 0) {
    if (!this.initialized || !this.ctx || this.muted) return;
    const start = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(gainLevel, start + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(start);
    osc.stop(start + duration + 0.03);
  }

  playCountdown(isGo = false) {
    this.ensureContext();
    if (isGo) {
      this.playTone(880, 0.36, 'triangle', 0.35);
      this.playTone(1320, 0.28, 'sine', 0.22, 0.04);
    } else {
      this.playTone(440, 0.18, 'square', 0.18);
    }
  }

  playCheckpoint() {
    this.playTone(620, 0.09, 'sine', 0.12);
    this.playTone(780, 0.11, 'sine', 0.1, 0.055);
  }

  playLap() {
    this.playTone(523.25, 0.12, 'triangle', 0.24, 0);
    this.playTone(659.25, 0.12, 'triangle', 0.24, 0.1);
    this.playTone(783.99, 0.24, 'triangle', 0.28, 0.2);
  }

  playFinish() {
    this.playTone(523.25, 0.16, 'triangle', 0.28, 0);
    this.playTone(659.25, 0.16, 'triangle', 0.28, 0.12);
    this.playTone(783.99, 0.18, 'triangle', 0.3, 0.24);
    this.playTone(1046.5, 0.45, 'triangle', 0.34, 0.38);
  }

  playBump(strength = 0.5) {
    if (!this.initialized || !this.ctx || this.muted) return;
    const s = Math.min(1, Math.max(0.15, strength));
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(120 + s * 40, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.16);
    gain.gain.setValueAtTime(0.3 * s, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.2);
  }
}

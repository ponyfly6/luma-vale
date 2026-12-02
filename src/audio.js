const GROUP_PROFILE = Object.freeze({
  grass: { freq: 520, q: 1.4, dur: 0.085, gain: 0.14, pitch: 185 },
  dirt: { freq: 410, q: 1.1, dur: 0.09, gain: 0.15, pitch: 150 },
  sand: { freq: 1450, q: 0.9, dur: 0.095, gain: 0.11, pitch: 240 },
  stone: { freq: 1120, q: 2.2, dur: 0.075, gain: 0.16, pitch: 310 },
  wood: { freq: 620, q: 2.0, dur: 0.095, gain: 0.17, pitch: 215 },
  leaves: { freq: 2100, q: 1.0, dur: 0.075, gain: 0.095, pitch: 440 },
  glass: { freq: 2900, q: 3.8, dur: 0.11, gain: 0.13, pitch: 760 },
  water: { freq: 760, q: 0.8, dur: 0.16, gain: 0.13, pitch: 290 },
});

export class SoundEngine {
  constructor({ muted = false } = {}) {
    this.muted = Boolean(muted);
    this.context = null;
    this.noiseBuffer = null;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
  }

  unlock() {
    if (this.muted) return null;
    const AudioCtx = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AudioCtx) return null;

    if (!this.context) {
      try {
        this.context = new AudioCtx();
      } catch {
        return null;
      }
    }

    if (this.context.state === 'suspended') {
      this.context.resume?.().catch(() => {});
    }

    if (!this.noiseBuffer && this.context) {
      const length = Math.floor(this.context.sampleRate * 0.35);
      const buffer = this.context.createBuffer(1, length, this.context.sampleRate);
      const channel = buffer.getChannelData(0);
      for (let i = 0; i < length; i += 1) {
        channel[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = buffer;
    }

    return this.context;
  }

  _noiseBurst({ freq = 800, q = 1.2, duration = 0.08, gain = 0.12, type = 'bandpass', delay = 0 }) {
    const ctx = this.unlock();
    if (!ctx || !this.noiseBuffer) return;

    const now = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(freq, now);
    filter.Q.setValueAtTime(q, now);

    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0.0001, now);
    amp.gain.linearRampToValueAtTime(gain, now + 0.006);
    amp.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    src.connect(filter);
    filter.connect(amp);
    amp.connect(ctx.destination);
    src.start(now);
    src.stop(now + duration + 0.015);
  }

  _tone({ freq = 320, endFreq = freq, duration = 0.09, gain = 0.08, type = 'triangle', delay = 0 }) {
    const ctx = this.unlock();
    if (!ctx) return;

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + duration);
    }

    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0.0001, now);
    amp.gain.linearRampToValueAtTime(gain, now + 0.008);
    amp.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(amp);
    amp.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playMine(soundGroup = 'stone') {
    if (this.muted) return;
    const profile = GROUP_PROFILE[soundGroup] ?? GROUP_PROFILE.stone;
    const jitter = 0.9 + Math.random() * 0.22;
    this._noiseBurst({
      freq: profile.freq * jitter,
      q: profile.q,
      duration: profile.dur,
      gain: profile.gain,
    });
    this._tone({
      freq: profile.pitch * jitter,
      endFreq: profile.pitch * 0.58 * jitter,
      duration: profile.dur * 0.9,
      gain: profile.gain * 0.48,
      type: soundGroup === 'glass' ? 'sine' : 'triangle',
    });
  }

  playPlace(soundGroup = 'stone') {
    if (this.muted) return;
    const profile = GROUP_PROFILE[soundGroup] ?? GROUP_PROFILE.stone;
    const jitter = 0.92 + Math.random() * 0.16;
    this._noiseBurst({
      freq: profile.freq * 0.8 * jitter,
      q: profile.q,
      duration: profile.dur * 0.72,
      gain: profile.gain * 0.78,
    });
    this._tone({
      freq: profile.pitch * 0.85 * jitter,
      endFreq: profile.pitch * 1.15 * jitter,
      duration: 0.065,
      gain: profile.gain * 0.42,
      type: 'triangle',
    });
  }

  playStep(soundGroup = 'grass') {
    if (this.muted) return;
    const profile = GROUP_PROFILE[soundGroup] ?? GROUP_PROFILE.grass;
    const jitter = 0.86 + Math.random() * 0.28;
    this._noiseBurst({
      freq: profile.freq * 0.72 * jitter,
      q: 1.0,
      duration: 0.055,
      gain: profile.gain * 0.32,
      type: 'lowpass',
    });
  }

  playJump() {
    if (this.muted) return;
    this._tone({ freq: 180, endFreq: 310, duration: 0.085, gain: 0.055, type: 'sine' });
  }

  playLand(soundGroup = 'grass') {
    if (this.muted) return;
    const profile = GROUP_PROFILE[soundGroup] ?? GROUP_PROFILE.grass;
    this._noiseBurst({
      freq: profile.freq * 0.65,
      q: 0.9,
      duration: 0.075,
      gain: profile.gain * 0.45,
      type: 'lowpass',
    });
  }

  playSplash() {
    if (this.muted) return;
    this._noiseBurst({ freq: 920, q: 0.7, duration: 0.18, gain: 0.12, type: 'bandpass' });
    this._tone({ freq: 340, endFreq: 190, duration: 0.14, gain: 0.05, type: 'sine' });
  }

  playCraft() {
    if (this.muted) return;
    const notes = [392, 523.25, 659.25];
    notes.forEach((freq, idx) => {
      this._tone({ freq, duration: 0.14, gain: 0.065, type: 'triangle', delay: idx * 0.05 });
    });
  }

  playFeed() {
    if (this.muted) return;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      this._tone({ freq, duration: 0.16, gain: 0.055, type: 'sine', delay: idx * 0.055 });
    });
  }

  playBlocked() {
    if (this.muted) return;
    this._tone({ freq: 175, endFreq: 115, duration: 0.09, gain: 0.07, type: 'sawtooth' });
  }
}

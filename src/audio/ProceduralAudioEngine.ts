/**
 * Procedural Web Audio API Engine (Zero external/copyrighted audio files!)
 * Starts strictly after an explicit user interaction to respect browser autoplay policies.
 */

class ProceduralAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private ambientGain: GainNode | null = null;
  private rainGain: GainNode | null = null;
  private sirenOsc: OscillatorNode | null = null;
  private sirenGain: GainNode | null = null;
  private sirenInterval: number | null = null;
  private sirenHigh = false;
  private started = false;

  enable(): boolean {
    if (this.started && this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return true;
    }
    try {
      const AC = window.AudioContext || (window as any).webkitAudioContext;
      if (!AC) return false;
      this.ctx = new AC();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.4;
      this.masterGain.connect(this.ctx.destination);

      // Subtle low urban ambient hum (dual detuned oscillators through low-pass filter)
      this.ambientGain = this.ctx.createGain();
      this.ambientGain.gain.value = 0.08;
      const ambFilter = this.ctx.createBiquadFilter();
      ambFilter.type = 'lowpass';
      ambFilter.frequency.value = 180;
      const oscA = this.ctx.createOscillator();
      oscA.type = 'sawtooth';
      oscA.frequency.value = 55;
      const oscB = this.ctx.createOscillator();
      oscB.type = 'triangle';
      oscB.frequency.value = 82.4;
      oscA.connect(ambFilter);
      oscB.connect(ambFilter);
      ambFilter.connect(this.ambientGain);
      this.ambientGain.connect(this.masterGain);
      oscA.start();
      oscB.start();

      // Filtered white noise buffer for procedural rain
      const bufSize = this.ctx.sampleRate * 2;
      const noiseBuf = this.ctx.createBuffer(1, bufSize, this.ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < bufSize; i++) data[i] = Math.random() * 2 - 1;
      const rainSrc = this.ctx.createBufferSource();
      rainSrc.buffer = noiseBuf;
      rainSrc.loop = true;
      const rainFilter = this.ctx.createBiquadFilter();
      rainFilter.type = 'bandpass';
      rainFilter.frequency.value = 950;
      rainFilter.Q.value = 0.7;
      this.rainGain = this.ctx.createGain();
      this.rainGain.gain.value = 0;
      rainSrc.connect(rainFilter);
      rainFilter.connect(this.rainGain);
      this.rainGain.connect(this.masterGain);
      rainSrc.start();

      this.started = true;
      return true;
    } catch {
      return false;
    }
  }

  updateLevels(opts: {
    muted: boolean;
    masterVolume: number;
    ambient: boolean;
    weather: boolean;
    isRaining: boolean;
    isStorm: boolean;
  }): void {
    if (!this.ctx || !this.masterGain || !this.ambientGain || !this.rainGain) return;
    const now = this.ctx.currentTime;
    this.masterGain.gain.setTargetAtTime(opts.muted ? 0 : opts.masterVolume, now, 0.08);
    this.ambientGain.gain.setTargetAtTime(opts.ambient ? 0.08 : 0, now, 0.15);
    const rainTarget = opts.weather && opts.isRaining ? (opts.isStorm ? 0.28 : 0.15) : 0;
    this.rainGain.gain.setTargetAtTime(rainTarget, now, 0.25);
  }

  playUiClick(): void {
    if (!this.ctx || !this.masterGain || this.ctx.state !== 'running') return;
    try {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(660, this.ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(420, this.ctx.currentTime + 0.055);
      gain.gain.setValueAtTime(0.06, this.ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + 0.06);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start();
      osc.stop(this.ctx.currentTime + 0.065);
    } catch {
      // ignore
    }
  }

  playCrashImpact(): void {
    if (!this.started) this.enable();
    if (!this.ctx || !this.masterGain) return;
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    try {
      const now = this.ctx.currentTime;
      // Low metallic crunch thud
      const osc = this.ctx.createOscillator();
      const thudGain = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(140, now);
      osc.frequency.exponentialRampToValueAtTime(34, now + 0.45);
      thudGain.gain.setValueAtTime(0.32, now);
      thudGain.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
      osc.connect(thudGain);
      thudGain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.52);

      // Glass/metal crunch noise burst
      const len = Math.floor(this.ctx.sampleRate * 0.48);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const ch = buf.getChannelData(0);
      for (let i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.25));
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 1350;
      filter.Q.value = 0.85;
      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(0.35, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
      src.connect(filter);
      filter.connect(nGain);
      nGain.connect(this.ctx.destination);
      src.start(now);
    } catch {
      // ignore autoplay blocks cleanly
    }
  }

  startEmergencySiren(muted = false): void {
    if (muted) {
      this.stopEmergencySiren();
      return;
    }
    if (!this.started) this.enable();
    if (!this.ctx || !this.masterGain) return;
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    if (this.sirenOsc) {
      if (this.sirenGain) this.sirenGain.gain.setTargetAtTime(0.11, this.ctx.currentTime, 0.06);
      return;
    }
    try {
      const osc = this.ctx.createOscillator();
      const filter = this.ctx.createBiquadFilter();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = 680;
      filter.type = 'lowpass';
      filter.frequency.value = 1800;
      gain.gain.value = 0.001;
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start();
      gain.gain.setTargetAtTime(0.11, this.ctx.currentTime, 0.08);
      this.sirenOsc = osc;
      this.sirenGain = gain;
      this.sirenHigh = false;
      this.sirenInterval = window.setInterval(() => {
        if (!this.ctx || !this.sirenOsc) return;
        this.sirenHigh = !this.sirenHigh;
        this.sirenOsc.frequency.setTargetAtTime(this.sirenHigh ? 920 : 620, this.ctx.currentTime, 0.16);
      }, 650);
    } catch {
      // ignore
    }
  }

  stopEmergencySiren(): void {
    if (this.sirenInterval !== null) {
      window.clearInterval(this.sirenInterval);
      this.sirenInterval = null;
    }
    if (this.sirenOsc && this.sirenGain && this.ctx) {
      const osc = this.sirenOsc;
      const g = this.sirenGain;
      try {
        g.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.04);
        window.setTimeout(() => {
          try {
            osc.stop();
            osc.disconnect();
            g.disconnect();
          } catch {
            // already stopped
          }
        }, 120);
      } catch {
        // ignore
      }
    }
    this.sirenOsc = null;
    this.sirenGain = null;
  }

  dispose(): void {
    this.stopEmergencySiren();
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
      this.started = false;
    }
  }
}

export const audioEngine = new ProceduralAudioEngine();

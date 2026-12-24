/**
 * Procedural Web Audio API Engine (Zero external/copyrighted audio files!)
 * Starts strictly after an explicit user interaction to respect browser autoplay policies.
 */

class ProceduralAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private ambientGain: GainNode | null = null;
  private rainGain: GainNode | null = null;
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
      gain.connect(this.masterGain);
      osc.start();
      osc.stop(this.ctx.currentTime + 0.065);
    } catch {
      // ignore
    }
  }

  dispose(): void {
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
      this.started = false;
    }
  }
}

export const audioEngine = new ProceduralAudioEngine();

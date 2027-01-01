/**
 * Zero-dependency Web Audio API procedural sound engine for Apex Highway.
 * Unlocks cleanly on first user gesture and never fetches external files.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineOsc1: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private tireGain: GainNode | null = null;
  private tireFilter: BiquadFilterNode | null = null;
  private nitroGain: GainNode | null = null;
  private nitroFilter: BiquadFilterNode | null = null;
  private muted = false;
  private initialized = false;

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(mute: boolean): void {
    this.muted = mute;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(mute ? 0 : 0.36, this.ctx.currentTime, 0.04);
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  public unlock(): void {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }

    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      const ctx = new AudioCtx();
      this.ctx = ctx;

      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 0.36;
      master.connect(ctx.destination);
      this.masterGain = master;

      // Engine harmonic drone (dual detuned saw/triangle filtered warmly)
      const engineFilter = ctx.createBiquadFilter();
      engineFilter.type = 'lowpass';
      engineFilter.frequency.value = 260;
      engineFilter.Q.value = 1.6;

      const engineGain = ctx.createGain();
      engineGain.gain.value = 0.0;

      const osc1 = ctx.createOscillator();
      osc1.type = 'sawtooth';
      osc1.frequency.value = 65;

      const osc2 = ctx.createOscillator();
      osc2.type = 'triangle';
      osc2.frequency.value = 130.5;

      osc1.connect(engineFilter);
      osc2.connect(engineFilter);
      engineFilter.connect(engineGain);
      engineGain.connect(master);

      osc1.start();
      osc2.start();

      this.engineOsc1 = osc1;
      this.engineOsc2 = osc2;
      this.engineFilter = engineFilter;
      this.engineGain = engineGain;

      // Reusable noise buffer for wind, tire screech, and nitro jet
      const noiseLen = ctx.sampleRate * 2;
      const noiseBuffer = ctx.createBuffer(1, noiseLen, ctx.sampleRate);
      const output = noiseBuffer.getChannelData(0);
      for (let i = 0; i < noiseLen; i++) {
        output[i] = Math.random() * 2 - 1;
      }

      // Wind rush
      const windSource = ctx.createBufferSource();
      windSource.buffer = noiseBuffer;
      windSource.loop = true;
      const windFilter = ctx.createBiquadFilter();
      windFilter.type = 'bandpass';
      windFilter.frequency.value = 420;
      windFilter.Q.value = 0.8;
      const windGain = ctx.createGain();
      windGain.gain.value = 0;
      windSource.connect(windFilter);
      windFilter.connect(windGain);
      windGain.connect(master);
      windSource.start();
      this.windFilter = windFilter;
      this.windGain = windGain;

      // Tire drift screech
      const tireSource = ctx.createBufferSource();
      tireSource.buffer = noiseBuffer;
      tireSource.loop = true;
      const tireFilter = ctx.createBiquadFilter();
      tireFilter.type = 'bandpass';
      tireFilter.frequency.value = 1480;
      tireFilter.Q.value = 4.2;
      const tireGain = ctx.createGain();
      tireGain.gain.value = 0;
      tireSource.connect(tireFilter);
      tireFilter.connect(tireGain);
      tireGain.connect(master);
      tireSource.start();
      this.tireFilter = tireFilter;
      this.tireGain = tireGain;

      // Nitro whoosh
      const nitroSource = ctx.createBufferSource();
      nitroSource.buffer = noiseBuffer;
      nitroSource.loop = true;
      const nitroFilter = ctx.createBiquadFilter();
      nitroFilter.type = 'lowpass';
      nitroFilter.frequency.value = 950;
      nitroFilter.Q.value = 1.8;
      const nitroGain = ctx.createGain();
      nitroGain.gain.value = 0;
      nitroSource.connect(nitroFilter);
      nitroFilter.connect(nitroGain);
      nitroGain.connect(master);
      nitroSource.start();
      this.nitroFilter = nitroFilter;
      this.nitroGain = nitroGain;

      this.initialized = true;
    } catch {
      // Ignore audio errors on restricted environments
    }
  }

  public update(speedRatio: number, gear: number, active: boolean, boosting: boolean, drifting: boolean): void {
    if (!this.initialized || !this.ctx || !this.engineGain || !this.engineOsc1 || !this.engineOsc2 || !this.engineFilter) {
      return;
    }
    const now = this.ctx.currentTime;
    const clampedSpeed = Math.max(0, Math.min(1.4, speedRatio));

    if (!active) {
      // Quiet idle purr in garage / pause
      this.engineGain.gain.setTargetAtTime(0.035, now, 0.12);
      this.engineOsc1.frequency.setTargetAtTime(52, now, 0.12);
      this.engineOsc2.frequency.setTargetAtTime(104, now, 0.12);
      this.engineFilter.frequency.setTargetAtTime(190, now, 0.12);
      this.windGain?.gain.setTargetAtTime(0, now, 0.1);
      this.tireGain?.gain.setTargetAtTime(0, now, 0.08);
      this.nitroGain?.gain.setTargetAtTime(0, now, 0.08);
      return;
    }

    // Simulated RPM tooth-saw curve per gear
    const gearMod = ((clampedSpeed * 6.2) % 1) * 0.65 + 0.35;
    const baseFreq = 58 + gear * 10 + gearMod * 72 + (boosting ? 28 : 0);
    this.engineOsc1.frequency.setTargetAtTime(baseFreq, now, 0.05);
    this.engineOsc2.frequency.setTargetAtTime(baseFreq * 1.995, now, 0.05);
    this.engineFilter.frequency.setTargetAtTime(240 + clampedSpeed * 520 + (boosting ? 380 : 0), now, 0.06);
    this.engineGain.gain.setTargetAtTime(0.09 + clampedSpeed * 0.11 + (boosting ? 0.04 : 0), now, 0.06);

    if (this.windGain && this.windFilter) {
      this.windFilter.frequency.setTargetAtTime(320 + clampedSpeed * 780, now, 0.08);
      this.windGain.gain.setTargetAtTime(Math.max(0, clampedSpeed - 0.18) * 0.18, now, 0.08);
    }

    if (this.tireGain && this.tireFilter) {
      this.tireFilter.frequency.setTargetAtTime(1320 + clampedSpeed * 420, now, 0.05);
      this.tireGain.gain.setTargetAtTime(drifting && clampedSpeed > 0.2 ? 0.085 : 0, now, 0.04);
    }

    if (this.nitroGain && this.nitroFilter) {
      this.nitroFilter.frequency.setTargetAtTime(boosting ? 1400 : 400, now, 0.08);
      this.nitroGain.gain.setTargetAtTime(boosting ? 0.22 : 0, now, 0.06);
    }
  }

  public playNearMiss(combo: number): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    const base = 390 + Math.min(combo, 10) * 48;
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * 1.45, now + 0.14);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.22, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.28);
  }

  public playScrape(): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(75, now + 0.12);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.14);
  }

  public playHorn(): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1450, now);
    filter.connect(this.masterGain);

    // Realistic dual-tone car horn chord (F#4/G#4 automotive blend)
    for (const freq of [415, 510]) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.11, now + 0.025);
      gain.gain.setValueAtTime(0.11, now + 0.24);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
      osc.connect(gain);
      gain.connect(filter);
      osc.start(now);
      osc.stop(now + 0.36);
    }
  }

  public playCrash(): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(125, now);
    osc.frequency.exponentialRampToValueAtTime(32, now + 0.36);

    gain.gain.setValueAtTime(0.45, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.44);
  }

  public dispose(): void {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.initialized = false;
  }
}

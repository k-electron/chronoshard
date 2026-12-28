import { TIME_SCALE_SLOW, type VfxEvent } from "../sim/types";

const MIN_FILTER_HZ = 900;
const MAX_FILTER_HZ = 18000;

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private ambientGain: GainNode | null = null;
  private uiGain: GainNode | null = null;
  private lowpassFilter: BiquadFilterNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private ambientOscA: OscillatorNode | null = null;
  private ambientOscB: OscillatorNode | null = null;
  private ambientOscSub: OscillatorNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private muted = false;
  private volume = 0.72;
  private timeScale = TIME_SCALE_SLOW;
  private destroyed = false;

  // Cooldown timestamps (in ms via performance.now) to prevent audio spam
  private lastHitAt = 0;
  private lastGrazeAt = 0;
  private lastShockwaveAt = 0;
  private lastHoverAt = 0;

  unlock(): void {
    if (this.destroyed) return;
    try {
      if (!this.ctx) {
        const AudioCtor =
          window.AudioContext ??
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtor) return;
        this.ctx = new AudioCtor();
        this.buildGraph(this.ctx);
      }
      if (this.ctx.state === "suspended") {
        void this.ctx.resume().catch(() => {
          // Ignore autoplay rejection cleanly
        });
      }
    } catch {
      // Gracefully no-op in restricted/headless environments
      this.ctx = null;
    }
  }

  private buildGraph(ctx: AudioContext): void {
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -10;
    compressor.knee.value = 18;
    compressor.ratio.value = 6;
    compressor.attack.value = 0.004;
    compressor.release.value = 0.16;
    compressor.connect(ctx.destination);

    const masterGain = ctx.createGain();
    masterGain.gain.value = this.muted ? 0 : this.volume * this.volume;
    masterGain.connect(compressor);

    const lowpassFilter = ctx.createBiquadFilter();
    lowpassFilter.type = "lowpass";
    lowpassFilter.frequency.value = this.targetFilterFreq(this.timeScale);
    lowpassFilter.Q.value = 0.9;
    lowpassFilter.connect(masterGain);

    const sfxGain = ctx.createGain();
    sfxGain.gain.value = 0.85;
    sfxGain.connect(lowpassFilter);

    const ambientGain = ctx.createGain();
    ambientGain.gain.value = 0.085;
    ambientGain.connect(lowpassFilter);

    const uiGain = ctx.createGain();
    uiGain.gain.value = 0.55;
    uiGain.connect(masterGain);

    this.compressor = compressor;
    this.masterGain = masterGain;
    this.lowpassFilter = lowpassFilter;
    this.sfxGain = sfxGain;
    this.ambientGain = ambientGain;
    this.uiGain = uiGain;

    // Shared 1.2s white noise buffer (no per-event allocations)
    const sampleRate = ctx.sampleRate;
    const bufferLen = Math.floor(sampleRate * 1.2);
    const buffer = ctx.createBuffer(1, bufferLen, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferLen; i += 1) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;

    // Subtle crystalline obsidian drone (detuned dual-sine + warm sub)
    const oscA = ctx.createOscillator();
    oscA.type = "sine";
    oscA.frequency.value = 110;
    const gainA = ctx.createGain();
    gainA.gain.value = 0.35;
    oscA.connect(gainA);
    gainA.connect(ambientGain);

    const oscB = ctx.createOscillator();
    oscB.type = "triangle";
    oscB.frequency.value = 165.4;
    const gainB = ctx.createGain();
    gainB.gain.value = 0.2;
    oscB.connect(gainB);
    gainB.connect(ambientGain);

    const oscSub = ctx.createOscillator();
    oscSub.type = "sine";
    oscSub.frequency.value = 55;
    const gainSub = ctx.createGain();
    gainSub.gain.value = 0.45;
    oscSub.connect(gainSub);
    gainSub.connect(ambientGain);

    oscA.start();
    oscB.start();
    oscSub.start();

    this.ambientOscA = oscA;
    this.ambientOscB = oscB;
    this.ambientOscSub = oscSub;
  }

  private targetFilterFreq(scale: number): number {
    const t = clamp((scale - TIME_SCALE_SLOW) / (1.0 - TIME_SCALE_SLOW), 0, 1);
    // Exponential feel between ~900Hz in slow-mo and ~18000Hz at full speed
    return MIN_FILTER_HZ * (MAX_FILTER_HZ / MIN_FILTER_HZ) ** t;
  }

  setTimeScale(timeScale: number): void {
    this.timeScale = clamp(timeScale, 0.01, 1.5);
    if (!this.ctx || !this.lowpassFilter) return;
    const now = this.ctx.currentTime;
    const targetHz = this.targetFilterFreq(this.timeScale);
    this.lowpassFilter.frequency.setTargetAtTime(targetHz, now, 0.08);

    // Subtle pitch shift of crystalline ambient drone between slow-mo and kinetic flow
    const pitchMult = 0.88 + 0.16 * clamp((this.timeScale - TIME_SCALE_SLOW) / 0.95, 0, 1);
    this.ambientOscA?.frequency.setTargetAtTime(110 * pitchMult, now, 0.14);
    this.ambientOscB?.frequency.setTargetAtTime(165.4 * pitchMult, now, 0.14);
    this.ambientOscSub?.frequency.setTargetAtTime(55 * pitchMult, now, 0.14);
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyMasterGain();
  }

  isMuted(): boolean {
    return this.muted;
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    this.applyMasterGain();
    return this.muted;
  }

  setVolume(volume: number): void {
    this.volume = clamp(volume, 0, 1);
    this.applyMasterGain();
  }

  private applyMasterGain(): void {
    if (!this.ctx || !this.masterGain) return;
    // Perceptual squared slider curve, true silence when muted
    const target = this.muted ? 0 : this.volume * this.volume;
    this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.02);
  }

  playEvents(events: readonly VfxEvent[]): void {
    if (this.destroyed || this.muted || !this.ctx || this.ctx.state !== "running") return;
    const nowMs = performance.now();

    for (let i = 0; i < events.length; i += 1) {
      const ev = events[i];
      if (!ev) continue;

      switch (ev.type) {
        case "cardCast":
          this.playCardCast(ev.element);
          break;
        case "hit":
          if (nowMs - this.lastHitAt >= 32) {
            this.lastHitAt = nowMs;
            this.playHit(ev.crit, ev.element);
          }
          break;
        case "kill":
          this.playKill(ev.isBoss, ev.isElite);
          break;
        case "dash":
          this.playDash();
          break;
        case "graze":
          if (nowMs - this.lastGrazeAt >= 55) {
            this.lastGrazeAt = nowMs;
            this.playGraze(ev.comboCount);
          }
          break;
        case "cascade":
          this.playCascade(ev.breakdown.steps.length, ev.breakdown.crit);
          break;
        case "telegraphFire":
          this.playTelegraphFire();
          break;
        case "bossPhase":
          this.playBossPhase();
          break;
        case "timeSnap":
          this.playTimeSnap(ev.toActive);
          break;
        case "pickup":
          this.playPickup(ev.kind);
          break;
        case "playerHurt":
          this.playPlayerHurt(ev.damage <= 0 && ev.blocked > 0);
          break;
        case "levelClear":
          this.playLevelClear(ev.arenaCleared);
          break;
        case "shockwave":
          if (nowMs - this.lastShockwaveAt >= 75) {
            this.lastShockwaveAt = nowMs;
            this.playShockwave(ev.radius);
          }
          break;
      }
    }
  }

  private playTone(
    freqStart: number,
    freqEnd: number,
    duration: number,
    gainPeak: number,
    type: OscillatorType,
    bus: GainNode | null,
    delay = 0,
  ): void {
    if (!this.ctx || !bus) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freqStart), t0);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t0 + duration);
    }
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(gainPeak, t0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    osc.connect(g);
    g.connect(bus);
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
  }

  private playNoise(
    duration: number,
    filterFreqStart: number,
    filterFreqEnd: number,
    gainPeak: number,
    type: BiquadFilterType,
    q = 1.2,
    delay = 0,
  ): void {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer) return;
    const t0 = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(Math.max(40, filterFreqStart), t0);
    if (filterFreqEnd !== filterFreqStart) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, filterFreqEnd), t0 + duration);
    }
    filter.Q.value = q;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(gainPeak, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

    src.connect(filter);
    filter.connect(g);
    g.connect(this.sfxGain);
    src.start(t0);
    src.stop(t0 + duration + 0.02);
  }

  private playCardCast(element: "chrono" | "pyro" | "aegis" | "kinetic"): void {
    const jitter = 0.94 + Math.random() * 0.12;
    switch (element) {
      case "chrono":
        this.playTone(520 * jitter, 880 * jitter, 0.14, 0.16, "triangle", this.sfxGain);
        this.playTone(780 * jitter, 1170 * jitter, 0.12, 0.09, "sine", this.sfxGain, 0.03);
        break;
      case "pyro":
        this.playTone(210 * jitter, 95 * jitter, 0.16, 0.2, "sawtooth", this.sfxGain);
        this.playNoise(0.18, 2200, 480, 0.14, "bandpass", 1.1);
        break;
      case "aegis":
        this.playTone(330 * jitter, 495 * jitter, 0.2, 0.15, "sine", this.sfxGain);
        this.playTone(660 * jitter, 660 * jitter, 0.22, 0.09, "triangle", this.sfxGain, 0.02);
        break;
      case "kinetic":
        this.playTone(380 * jitter, 190 * jitter, 0.11, 0.16, "triangle", this.sfxGain);
        this.playNoise(0.09, 3200, 900, 0.1, "highpass", 0.8);
        break;
    }
  }

  private playHit(crit: boolean, element: "chrono" | "pyro" | "aegis" | "kinetic"): void {
    const jitter = 0.92 + Math.random() * 0.16;
    const base =
      element === "chrono" ? 640 : element === "pyro" ? 280 : element === "aegis" ? 420 : 340;
    this.playTone(
      base * jitter,
      base * 0.55 * jitter,
      0.065,
      crit ? 0.17 : 0.11,
      "triangle",
      this.sfxGain,
    );
    if (crit) {
      this.playTone(1040 * jitter, 1560 * jitter, 0.13, 0.12, "sine", this.sfxGain, 0.015);
    }
  }

  private playKill(isBoss: boolean, isElite: boolean): void {
    const jitter = 0.95 + Math.random() * 0.1;
    if (isBoss) {
      this.playTone(140, 38, 0.72, 0.3, "sawtooth", this.sfxGain);
      this.playTone(440, 880, 0.5, 0.18, "triangle", this.sfxGain, 0.05);
      this.playTone(660, 1320, 0.55, 0.14, "sine", this.sfxGain, 0.14);
      this.playNoise(0.6, 3600, 260, 0.22, "bandpass", 0.9);
      return;
    }
    this.playTone(
      (isElite ? 220 : 300) * jitter,
      75,
      isElite ? 0.32 : 0.2,
      isElite ? 0.22 : 0.15,
      "triangle",
      this.sfxGain,
    );
    this.playNoise(isElite ? 0.28 : 0.18, 4200, 620, isElite ? 0.16 : 0.11, "highpass", 1.2);
  }

  private playDash(): void {
    this.playNoise(0.14, 900, 3200, 0.13, "bandpass", 1.4);
    this.playTone(220, 420, 0.1, 0.08, "sine", this.sfxGain);
  }

  private playGraze(comboCount: number): void {
    const semitone = Math.min(12, Math.max(0, comboCount - 1));
    const freq = 740 * 2 ** (semitone / 12);
    this.playTone(freq, freq * 1.28, 0.12, 0.12, "sine", this.sfxGain);
    this.playTone(freq * 2, freq * 2.1, 0.09, 0.05, "triangle", this.sfxGain, 0.02);
  }

  private playCascade(stepCount: number, crit: boolean): void {
    const count = Math.min(5, Math.max(1, stepCount));
    const pentatonic = [523.25, 587.33, 659.25, 783.99, 1046.5, 1174.66];
    for (let i = 0; i < count; i += 1) {
      const freq = pentatonic[i % pentatonic.length] ?? 523.25;
      this.playTone(freq, freq * 1.03, 0.13, 0.09, "sine", this.sfxGain, i * 0.055);
    }
    if (crit) {
      this.playTone(1318.5, 1567.98, 0.18, 0.1, "triangle", this.sfxGain, count * 0.055);
    }
  }

  private playTelegraphFire(): void {
    const jitter = 0.94 + Math.random() * 0.12;
    this.playTone(460 * jitter, 240 * jitter, 0.085, 0.085, "sawtooth", this.sfxGain);
  }

  private playBossPhase(): void {
    this.playTone(130, 46, 0.55, 0.28, "sawtooth", this.sfxGain);
    this.playTone(220, 440, 0.48, 0.16, "triangle", this.sfxGain, 0.04);
    this.playNoise(0.42, 1800, 320, 0.16, "bandpass", 1.3);
  }

  private playTimeSnap(toActive: boolean): void {
    if (toActive) {
      this.playTone(180, 520, 0.14, 0.14, "triangle", this.sfxGain);
      this.playNoise(0.11, 1400, 4800, 0.09, "highpass", 0.8);
    } else {
      this.playTone(480, 140, 0.16, 0.12, "sine", this.sfxGain);
    }
  }

  private playPickup(kind: "flux_shard" | "repair_mote" | "gold_coin"): void {
    if (kind === "gold_coin") {
      this.playTone(988, 1318, 0.09, 0.11, "sine", this.sfxGain);
      this.playTone(1318, 1568, 0.11, 0.08, "sine", this.sfxGain, 0.045);
    } else if (kind === "repair_mote") {
      this.playTone(440, 554, 0.1, 0.1, "sine", this.sfxGain);
      this.playTone(659, 880, 0.15, 0.1, "triangle", this.sfxGain, 0.06);
    } else {
      this.playTone(880, 1175, 0.08, 0.085, "sine", this.sfxGain);
    }
  }

  private playPlayerHurt(blockedOnly: boolean): void {
    if (blockedOnly) {
      this.playTone(620, 420, 0.12, 0.14, "triangle", this.sfxGain);
      this.playTone(930, 720, 0.1, 0.08, "sine", this.sfxGain, 0.015);
    } else {
      this.playTone(165, 58, 0.22, 0.26, "sawtooth", this.sfxGain);
      this.playNoise(0.15, 1600, 320, 0.16, "lowpass", 1.1);
    }
  }

  private playLevelClear(arenaCleared: boolean): void {
    const notes = arenaCleared ? [523.25, 659.25, 783.99, 1046.5] : [440, 554.37, 659.25];
    for (let i = 0; i < notes.length; i += 1) {
      const freq = notes[i] ?? 523.25;
      this.playTone(freq, freq, 0.28, 0.12, "triangle", this.sfxGain, i * 0.075);
    }
  }

  private playShockwave(radius: number): void {
    const weight = clamp(radius / 140, 0.5, 1.3);
    this.playTone(150 / weight, 55, 0.18, 0.1 * Math.min(1, weight), "sine", this.sfxGain);
  }

  playUiClick(): void {
    if (this.destroyed || this.muted || !this.ctx || this.ctx.state !== "running") return;
    this.playTone(680, 920, 0.055, 0.14, "triangle", this.uiGain);
  }

  playUiHover(): void {
    if (this.destroyed || this.muted || !this.ctx || this.ctx.state !== "running") return;
    const nowMs = performance.now();
    if (nowMs - this.lastHoverAt < 50) return;
    this.lastHoverAt = nowMs;
    this.playTone(540, 620, 0.032, 0.05, "sine", this.uiGain);
  }

  playRewardSelect(): void {
    if (this.destroyed || this.muted || !this.ctx || this.ctx.state !== "running") return;
    this.playTone(523.25, 659.25, 0.12, 0.14, "triangle", this.uiGain);
    this.playTone(783.99, 1046.5, 0.22, 0.14, "sine", this.uiGain, 0.065);
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    try {
      this.ambientOscA?.stop();
      this.ambientOscB?.stop();
      this.ambientOscSub?.stop();
    } catch {
      // Already stopped
    }
    this.ambientOscA = null;
    this.ambientOscB = null;
    this.ambientOscSub = null;
    this.masterGain?.disconnect();
    this.sfxGain?.disconnect();
    this.ambientGain?.disconnect();
    this.uiGain?.disconnect();
    this.lowpassFilter?.disconnect();
    this.compressor?.disconnect();
    this.noiseBuffer = null;

    if (this.ctx) {
      void this.ctx.close().catch(() => {
        // Ignore close errors
      });
      this.ctx = null;
    }
  }
}

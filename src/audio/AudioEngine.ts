import {
  type PillarKind,
  type ReactionKind,
  TIME_SCALE_SLOW,
  type TelegraphType,
  type VfxEvent,
} from "../sim/types";

const MIN_FILTER_HZ = 900;
const MAX_FILTER_HZ = 18000;

export type MusicMode = "title" | "map" | "combat" | "boss" | "tutorial";

// Act-specific modal palettes (Hz)
// Act 1 — D Dorian (crystalline arpeggio)
const ARP_ACT1 = [293.66, 349.23, 440.0, 523.25, 493.88, 440.0, 392.0, 329.63];
const BASS_ACT1 = [73.42, 73.42, 65.41, 98.0]; // D2, D2, C2, G2
// Act 2 — C Phrygian Dominant (molten furnace pulse)
const ARP_ACT2 = [261.63, 277.18, 329.63, 392.0, 415.3, 392.0, 329.63, 277.18];
const BASS_ACT2 = [65.41, 65.41, 69.3, 58.27]; // C2, C2, Db2, Bb1
// Act 3 — F# Lydian (cosmic pulse)
const ARP_ACT3 = [369.99, 466.16, 523.25, 554.37, 622.25, 554.37, 523.25, 415.3];
const BASS_ACT3 = [92.5, 92.5, 103.83, 77.78]; // F#2, F#2, G#2, D#2

const ACT_MOTIFS: Record<
  1 | 2 | 3,
  { arp: readonly number[]; bass: readonly number[]; drone: readonly [number, number, number] }
> = {
  1: { arp: ARP_ACT1, bass: BASS_ACT1, drone: [146.83, 220.0, 73.42] },
  2: { arp: ARP_ACT2, bass: BASS_ACT2, drone: [130.81, 196.0, 65.41] },
  3: { arp: ARP_ACT3, bass: BASS_ACT3, drone: [185.0, 277.18, 92.5] },
};

const SFX_VARIATIONS: ReadonlyArray<{ pitch: number; gain: number }> = [
  { pitch: 0.95, gain: 0.93 },
  { pitch: 0.99, gain: 1.05 },
  { pitch: 1.03, gain: 0.96 },
  { pitch: 1.06, gain: 1.01 },
];

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function clampAct(act: number): 1 | 2 | 3 {
  const rounded = Math.round(clamp(act, 1, 3));
  return rounded === 2 ? 2 : rounded === 3 ? 3 : 1;
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicDuckGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private ambientGain: GainNode | null = null;
  private uiGain: GainNode | null = null;
  private sfxLowpass: BiquadFilterNode | null = null;
  private musicLowpass: BiquadFilterNode | null = null;
  private masterLimiter: DynamicsCompressorNode | null = null;
  private ambientOscA: OscillatorNode | null = null;
  private ambientOscB: OscillatorNode | null = null;
  private ambientOscSub: OscillatorNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private muted = false;
  private masterVolume = 0.72;
  private musicVolume = 0.55;
  private sfxVolume = 0.85;
  private timeScale = TIME_SCALE_SLOW;
  private musicMode: MusicMode = "title";
  private musicAct: 1 | 2 | 3 = 1;
  private bossPhase = 1;
  private pendingMode: MusicMode | null = null;
  private pendingAct: (1 | 2 | 3) | null = null;
  private smoothedIntensity = 0;
  private intensityTier = 0;
  private lastContextAtMs = 0;
  private lastMusicFilterHz = 0;
  private destroyed = false;

  // Lookahead music scheduler state
  private musicTimer: number | null = null;
  private duckResetTimer: number | null = null;
  private nextStepTime = 0;
  private stepIndex = 0;
  private lastVariationIdx = -1;

  // Cooldown timestamps (in ms via performance.now) to prevent audio spam
  private lastHitAt = 0;
  private lastGrazeAt = 0;
  private lastShockwaveAt = 0;
  private lastHoverAt = 0;
  private lastShieldDeflectAt = 0;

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
      this.startSequencer();
    } catch {
      // Gracefully no-op in restricted/headless environments
      this.ctx = null;
    }
  }

  private buildGraph(ctx: AudioContext): void {
    // Master safety limiter (-1.5 dBFS threshold, fast attack)
    const masterLimiter = ctx.createDynamicsCompressor();
    masterLimiter.threshold.value = -1.5;
    masterLimiter.knee.value = 6;
    masterLimiter.ratio.value = 12;
    masterLimiter.attack.value = 0.002;
    masterLimiter.release.value = 0.12;
    masterLimiter.connect(ctx.destination);

    const masterGain = ctx.createGain();
    masterGain.gain.value = this.muted ? 0 : this.masterVolume * this.masterVolume;
    masterGain.connect(masterLimiter);

    // Dedicated music duck bus so ducking never overwrites the player's music slider
    const musicDuckGain = ctx.createGain();
    musicDuckGain.gain.value = 1.0;
    musicDuckGain.connect(masterGain);

    const musicLowpass = ctx.createBiquadFilter();
    musicLowpass.type = "lowpass";
    musicLowpass.frequency.value = 1400;
    musicLowpass.Q.value = 0.7;
    musicLowpass.connect(musicDuckGain);

    const musicGain = ctx.createGain();
    musicGain.gain.value = this.musicVolume * this.musicVolume * 0.42;
    musicGain.connect(musicLowpass);

    const ambientGain = ctx.createGain();
    ambientGain.gain.value = 0.095;
    ambientGain.connect(musicGain);

    const sfxLowpass = ctx.createBiquadFilter();
    sfxLowpass.type = "lowpass";
    sfxLowpass.frequency.value = this.targetFilterFreq(this.timeScale);
    sfxLowpass.Q.value = 0.9;
    sfxLowpass.connect(masterGain);

    const sfxGain = ctx.createGain();
    sfxGain.gain.value = this.sfxVolume * this.sfxVolume;
    sfxGain.connect(sfxLowpass);

    const uiGain = ctx.createGain();
    uiGain.gain.value = 0.55 * this.sfxVolume * this.sfxVolume;
    uiGain.connect(masterGain);

    this.masterLimiter = masterLimiter;
    this.masterGain = masterGain;
    this.musicDuckGain = musicDuckGain;
    this.musicLowpass = musicLowpass;
    this.musicGain = musicGain;
    this.ambientGain = ambientGain;
    this.sfxLowpass = sfxLowpass;
    this.sfxGain = sfxGain;
    this.uiGain = uiGain;
    this.lastMusicFilterHz = 0;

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
    const drone = ACT_MOTIFS[this.musicAct].drone;
    const oscA = ctx.createOscillator();
    oscA.type = "sine";
    oscA.frequency.value = drone[0];
    const gainA = ctx.createGain();
    gainA.gain.value = 0.3;
    oscA.connect(gainA);
    gainA.connect(ambientGain);

    const oscB = ctx.createOscillator();
    oscB.type = "triangle";
    oscB.frequency.value = drone[1];
    const gainB = ctx.createGain();
    gainB.gain.value = 0.16;
    oscB.connect(gainB);
    gainB.connect(ambientGain);

    const oscSub = ctx.createOscillator();
    oscSub.type = "sine";
    oscSub.frequency.value = drone[2];
    const gainSub = ctx.createGain();
    gainSub.gain.value = 0.42;
    oscSub.connect(gainSub);
    gainSub.connect(ambientGain);

    oscA.start();
    oscB.start();
    oscSub.start();

    this.ambientOscA = oscA;
    this.ambientOscB = oscB;
    this.ambientOscSub = oscSub;
    this.updateAmbientDrone();
    this.updateMusicFilter();
  }

  private startSequencer(): void {
    if (this.musicTimer !== null || this.destroyed || !this.ctx) return;
    this.nextStepTime = this.ctx.currentTime + 0.08;
    this.musicTimer = window.setInterval(() => {
      this.scheduleMusic();
    }, 90);
  }

  handleVisibilityChange(hidden: boolean): void {
    if (this.destroyed || hidden || !this.ctx) return;
    this.nextStepTime = this.ctx.currentTime + 0.08;
  }

  duckMusic(depthDb = -6, holdSec = 0.08, releaseSec = 0.36): void {
    if (this.destroyed || !this.ctx || !this.musicDuckGain) return;
    const targetGain = clamp(10 ** (depthDb / 20), 0.1, 1);
    const attackSec = 0.015;
    const safeHold = Math.max(0, holdSec);
    const safeRelease = Math.max(0.05, releaseSec);
    const now = this.ctx.currentTime;
    const holdEnd = now + attackSec + safeHold;
    const releaseEnd = holdEnd + safeRelease;

    const param = this.musicDuckGain.gain;
    param.cancelScheduledValues(now);
    param.setValueAtTime(clamp(param.value, 0.1, 1), now);
    param.linearRampToValueAtTime(targetGain, now + attackSec);
    param.setValueAtTime(targetGain, holdEnd);
    param.linearRampToValueAtTime(1.0, releaseEnd);

    if (this.duckResetTimer !== null) {
      window.clearTimeout(this.duckResetTimer);
    }
    this.duckResetTimer = window.setTimeout(
      () => {
        this.duckResetTimer = null;
        if (!this.destroyed && this.ctx && this.musicDuckGain) {
          this.musicDuckGain.gain.setValueAtTime(1.0, this.ctx.currentTime);
        }
      },
      Math.ceil((attackSec + safeHold + safeRelease + 0.05) * 1000),
    );
  }

  private getStepDuration(): number {
    if (this.musicMode === "boss") {
      if (this.bossPhase >= 3) return 0.165;
      if (this.bossPhase === 2) return 0.19;
      return 0.22;
    }
    if (this.musicMode === "combat") return 0.24;
    if (this.musicMode === "tutorial") return 0.28;
    return 0.36;
  }

  private scheduleMusic(): void {
    if (
      this.destroyed ||
      this.muted ||
      this.musicVolume <= 0.001 ||
      !this.ctx ||
      this.ctx.state !== "running" ||
      !this.musicGain
    ) {
      if (this.ctx) this.nextStepTime = this.ctx.currentTime + 0.1;
      return;
    }

    const lookahead = 0.18;
    const active = this.timeScale > 0.3;

    while (this.nextStepTime < this.ctx.currentTime + lookahead) {
      const idx = this.stepIndex;

      // Bar-aligned motif switching on step 0 of each 8-step bar
      if (idx % 8 === 0) {
        let switched = false;
        if (this.pendingMode !== null) {
          this.musicMode = this.pendingMode;
          this.pendingMode = null;
          switched = true;
        }
        if (this.pendingAct !== null) {
          this.musicAct = this.pendingAct;
          this.pendingAct = null;
          this.updateAmbientDrone();
          switched = true;
        }
        if (switched) {
          this.updateMusicFilter();
        }
      }

      const stepDur = this.getStepDuration();
      const motif = ACT_MOTIFS[this.musicAct];
      const arp = motif.arp;
      const bassRoots = motif.bass;
      const bar = Math.floor(idx / 8) % bassRoots.length;
      const isBoss = this.musicMode === "boss";
      const isCombat = this.musicMode === "combat";

      // Crisp 16-bit chiptune arpeggio
      const playArp =
        this.musicMode === "title" || this.musicMode === "map"
          ? idx % 2 === 0
          : active || idx % 2 === 0;
      if (playArp) {
        const arpOffset = isBoss && this.bossPhase >= 2 && idx % 4 === 3 ? 2 : 0;
        const note = arp[(idx + arpOffset) % arp.length] ?? 293.66;
        const vol = active ? (isBoss ? 0.088 : 0.072) : 0.042;
        this.playToneAt(
          note,
          note,
          stepDur * (isBoss ? 0.56 : 0.62),
          vol,
          isBoss ? "sawtooth" : idx % 4 === 0 ? "square" : "triangle",
          this.musicGain,
          this.nextStepTime,
        );
      }

      // Mechanical clockwork tick-tock in slow-mo tactical mode
      if (!active && (isCombat || this.musicMode === "tutorial") && idx % 2 === 0) {
        const hi = idx % 4 === 0;
        this.playToneAt(
          hi ? 1680 : 1280,
          hi ? 740 : 560,
          0.022,
          0.052,
          "square",
          this.musicGain,
          this.nextStepTime,
        );
      }

      // Punchy chiptune bass with rapid octave pitch snap on beats 0 and 4
      if (idx % 4 === 0 && (isCombat || isBoss || idx % 8 === 0)) {
        const root = bassRoots[bar] ?? 73.42;
        const bassVol = isBoss ? 0.2 : active ? 0.16 : 0.095;
        this.playToneAt(
          root * 1.12,
          root,
          stepDur * 1.4,
          bassVol,
          isBoss ? "sawtooth" : "square",
          this.musicGain,
          this.nextStepTime,
        );
      }

      // Snappy kick/snare/hat percussion layer
      const percActive = (isBoss && this.bossPhase >= 2) || (isCombat && this.intensityTier >= 1);
      if (percActive && (active || isBoss)) {
        const percScale = active ? 1.0 : 0.55;
        if (idx % 4 === 0 || (isBoss && this.bossPhase >= 3 && idx % 8 === 6)) {
          this.playPercussionAt("kick", this.nextStepTime, (isBoss ? 0.22 : 0.17) * percScale);
        }
        if ((isBoss && idx % 2 === 1) || (isCombat && idx % 4 === 2)) {
          this.playPercussionAt("hat", this.nextStepTime, (isBoss ? 0.085 : 0.062) * percScale);
        }
      }

      // Crisp square counter-harmony shimmer at higher intensity
      if (this.intensityTier >= 1 && idx % 4 === 2 && active) {
        const shimmer = (arp[(idx + 2) % arp.length] ?? 440) * 2;
        this.playToneAt(
          shimmer,
          shimmer,
          stepDur * 0.42,
          0.036,
          "square",
          this.musicGain,
          this.nextStepTime,
        );
      }

      // High chiptune octave lead in Boss Phase 3
      if (isBoss && this.bossPhase >= 3 && (active || idx % 2 === 0)) {
        const counterNote = (arp[(idx + 4) % arp.length] ?? 440) * 2;
        this.playToneAt(
          counterNote,
          counterNote,
          stepDur * 0.48,
          active ? 0.048 : 0.028,
          "square",
          this.musicGain,
          this.nextStepTime,
        );
      }

      this.nextStepTime += stepDur;
      this.stepIndex = (this.stepIndex + 1) % 64;
    }
  }

  private playPercussionAt(kind: "kick" | "hat", t0: number, gainPeak: number): void {
    if (!this.ctx || !this.musicGain) return;
    if (kind === "kick") {
      this.playToneAt(165, 38, 0.085, gainPeak, "triangle", this.musicGain, t0);
      return;
    }
    if (!this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = "highpass";
    filter.frequency.setValueAtTime(5200, t0);
    filter.Q.value = 1.4;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(gainPeak, t0 + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.034);

    src.connect(filter);
    filter.connect(g);
    g.connect(this.musicGain);
    src.start(t0);
    src.stop(t0 + 0.048);
  }

  private targetFilterFreq(scale: number): number {
    const t = clamp((scale - TIME_SCALE_SLOW) / (1.0 - TIME_SCALE_SLOW), 0, 1);
    // Exponential feel between ~900Hz in slow-mo and ~18000Hz at full speed
    return MIN_FILTER_HZ * (MAX_FILTER_HZ / MIN_FILTER_HZ) ** t;
  }

  setMusicContext(mode: MusicMode, combo = 0, act = 1, bossPhase = 1): void {
    const clampedAct = clampAct(act);
    const clampedPhase = Math.round(clamp(bossPhase, 1, 3));
    const comboVal = Math.max(0, combo);
    const nowMs = performance.now();
    const dt =
      this.lastContextAtMs > 0 ? clamp((nowMs - this.lastContextAtMs) / 1000, 0.001, 0.5) : 0.25;
    this.lastContextAtMs = nowMs;

    this.bossPhase = clampedPhase;

    // Smoothed intensity with hysteresis (up > 0.6, down < 0.4) to avoid layer chatter
    const rawIntensity = mode === "title" || mode === "map" ? 0 : clamp(comboVal / 8, 0, 1);
    this.smoothedIntensity += (rawIntensity - this.smoothedIntensity) * (1 - Math.exp(-3.0 * dt));
    if (this.intensityTier < 1 && this.smoothedIntensity > 0.6) {
      this.intensityTier = 1;
    } else if (this.intensityTier >= 1 && this.smoothedIntensity < 0.4) {
      this.intensityTier = 0;
    }

    const leavingQuiet =
      (this.musicMode === "title" || this.musicMode === "map") &&
      (mode === "combat" || mode === "boss");
    const schedulerStopped = !this.ctx || this.ctx.state !== "running" || this.musicTimer === null;
    const applyNow = leavingQuiet || this.stepIndex % 8 === 0 || schedulerStopped;

    let actChangedNow = false;
    if (mode !== this.musicMode) {
      if (applyNow) {
        this.musicMode = mode;
        this.pendingMode = null;
      } else {
        this.pendingMode = mode;
      }
    } else {
      this.pendingMode = null;
    }

    if (clampedAct !== this.musicAct) {
      if (applyNow) {
        this.musicAct = clampedAct;
        this.pendingAct = null;
        actChangedNow = true;
      } else {
        this.pendingAct = clampedAct;
      }
    } else {
      this.pendingAct = null;
    }

    if (actChangedNow) {
      this.updateAmbientDrone();
    }
    this.updateMusicFilter();
  }

  getMusicState(): {
    mode: MusicMode;
    act: number;
    bossPhase: number;
    intensityTier: number;
  } {
    return {
      mode: this.musicMode,
      act: this.musicAct,
      bossPhase: this.bossPhase,
      intensityTier: this.intensityTier,
    };
  }

  private updateAmbientDrone(): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const drone = ACT_MOTIFS[this.musicAct].drone;
    const pitchMult = 0.88 + 0.16 * clamp((this.timeScale - TIME_SCALE_SLOW) / 0.95, 0, 1);
    this.ambientOscA?.frequency.setTargetAtTime(drone[0] * pitchMult, now, 0.14);
    this.ambientOscB?.frequency.setTargetAtTime(drone[1] * pitchMult, now, 0.14);
    this.ambientOscSub?.frequency.setTargetAtTime(drone[2] * pitchMult, now, 0.14);
  }

  private updateMusicFilter(): void {
    if (!this.ctx || !this.musicLowpass) return;
    const base =
      this.musicMode === "boss"
        ? 3400 + (this.bossPhase - 1) * 450
        : this.musicMode === "combat"
          ? 2400
          : this.musicMode === "tutorial"
            ? 1900
            : 1100;
    const flowBoost = clamp((this.timeScale - TIME_SCALE_SLOW) / 0.95, 0, 1);
    const intensityBoost = this.smoothedIntensity * 1400;
    const target = 620 + (base - 620) * (0.35 + flowBoost * 0.65) + intensityBoost;
    if (Math.abs(target - this.lastMusicFilterHz) <= 1) return;
    this.lastMusicFilterHz = target;
    this.musicLowpass.frequency.setTargetAtTime(target, this.ctx.currentTime, 0.14);
  }

  setTimeScale(timeScale: number): void {
    this.timeScale = clamp(timeScale, 0.01, 1.5);
    if (!this.ctx || !this.sfxLowpass) return;
    const now = this.ctx.currentTime;
    const targetHz = this.targetFilterFreq(this.timeScale);
    this.sfxLowpass.frequency.setTargetAtTime(targetHz, now, 0.08);
    this.updateMusicFilter();
    this.updateAmbientDrone();
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyBusGains();
  }

  isMuted(): boolean {
    return this.muted;
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    this.applyBusGains();
    return this.muted;
  }

  setVolume(volume: number): void {
    this.masterVolume = clamp(volume, 0, 1);
    this.applyBusGains();
  }

  setVolumes(master: number, music: number, sfx: number): void {
    this.masterVolume = clamp(master, 0, 1);
    this.musicVolume = clamp(music, 0, 1);
    this.sfxVolume = clamp(sfx, 0, 1);
    this.applyBusGains();
  }

  private applyBusGains(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    // Perceptual squared slider curve, true silence when muted or 0
    const masterTarget = this.muted ? 0 : this.masterVolume * this.masterVolume;
    this.masterGain.gain.setTargetAtTime(masterTarget, now, 0.02);
    this.musicGain?.gain.setTargetAtTime(this.musicVolume * this.musicVolume * 0.42, now, 0.03);
    this.sfxGain?.gain.setTargetAtTime(this.sfxVolume * this.sfxVolume, now, 0.03);
    this.uiGain?.gain.setTargetAtTime(0.55 * this.sfxVolume * this.sfxVolume, now, 0.03);
  }

  playEvents(events: readonly VfxEvent[]): void {
    if (this.destroyed || this.muted || !this.ctx || this.ctx.state !== "running") return;
    const nowMs = performance.now();

    for (let i = 0; i < events.length; i += 1) {
      const ev = events[i];
      if (!ev) continue;

      switch (ev.type) {
        case "cardCast":
          if (ev.cardDefId === "cycle_hand") {
            this.playCardCycle();
          } else {
            this.playCardCast(ev.element);
          }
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
        case "reaction":
          this.duckMusic(-4.5, 0.06, 0.3);
          this.playReaction(ev.reaction);
          break;
        case "tutorialStep":
          this.playTutorialStep(ev.completed);
          break;
        case "telegraphFire":
          this.playTelegraphFire(ev.telegraphType);
          break;
        case "bossPhase":
          this.duckMusic(-7, 0.12, 0.45);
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
          this.duckMusic(-5, 0.1, 0.38);
          this.playLevelClear(ev.arenaCleared);
          break;
        case "shockwave":
          if (nowMs - this.lastShockwaveAt >= 75) {
            this.lastShockwaveAt = nowMs;
            this.playShockwave(ev.radius);
          }
          break;
        case "pillarBreak":
          this.playPillarBreak(ev.kind);
          break;
        case "shieldDeflect":
          if (nowMs - this.lastShieldDeflectAt >= 70) {
            this.lastShieldDeflectAt = nowMs;
            this.playShieldDeflect();
          }
          break;
        case "summon":
          this.playSummon();
          break;
      }
    }
  }

  private playToneAt(
    freqStart: number,
    freqEnd: number,
    duration: number,
    gainPeak: number,
    type: OscillatorType,
    bus: GainNode | null,
    t0: number,
    attackSec = 0.003,
  ): void {
    if (!this.ctx || !bus) return;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    const atk = Math.max(0.001, Math.min(attackSec, duration * 0.25));
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freqStart), t0);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t0 + duration);
    }
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(gainPeak, t0 + atk);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    osc.connect(g);
    g.connect(bus);
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
  }

  private playTone(
    freqStart: number,
    freqEnd: number,
    duration: number,
    gainPeak: number,
    type: OscillatorType,
    bus: GainNode | null,
    delay = 0,
    attackSec = 0.003,
  ): void {
    if (!this.ctx || !bus) return;
    this.playToneAt(
      freqStart,
      freqEnd,
      duration,
      gainPeak,
      type,
      bus,
      this.ctx.currentTime + delay,
      attackSec,
    );
  }

  private playNoise(
    duration: number,
    filterFreqStart: number,
    filterFreqEnd: number,
    gainPeak: number,
    type: BiquadFilterType,
    q = 1.2,
    delay = 0,
    attackSec = 0.003,
  ): void {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer) return;
    const t0 = this.ctx.currentTime + delay;
    const atk = Math.max(0.001, Math.min(attackSec, duration * 0.25));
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
    g.gain.linearRampToValueAtTime(gainPeak, t0 + atk);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

    src.connect(filter);
    filter.connect(g);
    g.connect(this.sfxGain);
    src.start(t0);
    src.stop(t0 + duration + 0.02);
  }

  private nextVariation(): { pitch: number; gain: number } {
    const count = SFX_VARIATIONS.length;
    const offset = 1 + Math.floor(Math.random() * (count - 1));
    const idx =
      this.lastVariationIdx < 0
        ? Math.floor(Math.random() * count)
        : (this.lastVariationIdx + offset) % count;
    this.lastVariationIdx = idx;
    return SFX_VARIATIONS[idx] ?? { pitch: 1, gain: 1 };
  }

  private playCardCast(element: "chrono" | "pyro" | "aegis" | "kinetic"): void {
    const { pitch, gain } = this.nextVariation();
    switch (element) {
      case "chrono":
        this.playTone(940 * pitch, 280 * pitch, 0.068, 0.14 * gain, "square", this.sfxGain);
        this.playTone(1320 * pitch, 660 * pitch, 0.06, 0.11 * gain, "triangle", this.sfxGain, 0.01);
        this.playNoise(0.042, 3200 * pitch, 1400 * pitch, 0.11 * gain, "bandpass", 2.1);
        break;
      case "pyro":
        this.playTone(280 * pitch, 66 * pitch, 0.12, 0.2 * gain, "sawtooth", this.sfxGain);
        this.playTone(540 * pitch, 150 * pitch, 0.05, 0.11 * gain, "square", this.sfxGain);
        this.playNoise(0.14, 2600 * pitch, 420 * pitch, 0.18 * gain, "bandpass", 1.25);
        break;
      case "aegis":
        this.playTone(390 * pitch, 240 * pitch, 0.095, 0.14 * gain, "square", this.sfxGain);
        this.playTone(780 * pitch, 560 * pitch, 0.11, 0.12 * gain, "triangle", this.sfxGain, 0.012);
        this.playNoise(0.038, 2400 * pitch, 1200 * pitch, 0.1 * gain, "bandpass", 2.0);
        break;
      case "kinetic":
        this.playTone(460 * pitch, 78 * pitch, 0.072, 0.2 * gain, "triangle", this.sfxGain);
        this.playTone(980 * pitch, 250 * pitch, 0.032, 0.12 * gain, "square", this.sfxGain);
        this.playNoise(0.075, 3400 * pitch, 860 * pitch, 0.16 * gain, "bandpass", 1.15);
        break;
    }
  }

  private playHit(crit: boolean, element: "chrono" | "pyro" | "aegis" | "kinetic"): void {
    const { pitch, gain } = this.nextVariation();
    const base =
      element === "chrono" ? 680 : element === "pyro" ? 260 : element === "aegis" ? 410 : 340;
    this.playTone(
      base * pitch,
      base * 0.28 * pitch,
      0.052,
      (crit ? 0.17 : 0.12) * gain,
      crit ? "square" : "triangle",
      this.sfxGain,
    );
    this.playNoise(
      crit ? 0.055 : 0.034,
      (crit ? 3600 : 2800) * pitch,
      820 * pitch,
      (crit ? 0.15 : 0.1) * gain,
      "bandpass",
      1.4,
    );
    if (crit) {
      this.playTone(
        1046.5 * pitch,
        1567.98 * pitch,
        0.068,
        0.12 * gain,
        "square",
        this.sfxGain,
        0.01,
      );
      this.playTone(
        2093 * pitch,
        1760 * pitch,
        0.062,
        0.09 * gain,
        "triangle",
        this.sfxGain,
        0.032,
      );
    }
  }

  private playKill(isBoss: boolean, isElite: boolean): void {
    const jitter = 0.94 + Math.random() * 0.12;
    if (isBoss) {
      this.playTone(165, 32, 0.62, 0.28, "sawtooth", this.sfxGain);
      this.playTone(120, 40, 0.18, 0.18, "square", this.sfxGain, 0.07);
      this.playTone(95, 28, 0.22, 0.2, "square", this.sfxGain, 0.16);
      this.playNoise(0.56, 3800, 210, 0.25, "bandpass", 0.85);
      this.playTone(523.25, 523.25, 0.14, 0.14, "square", this.sfxGain, 0.08);
      this.playTone(783.99, 783.99, 0.16, 0.14, "triangle", this.sfxGain, 0.18);
      this.playTone(1046.5, 1318.5, 0.34, 0.16, "triangle", this.sfxGain, 0.28);
      return;
    }
    this.playTone(
      (isElite ? 280 : 380) * jitter,
      52,
      isElite ? 0.22 : 0.14,
      isElite ? 0.24 : 0.18,
      "triangle",
      this.sfxGain,
    );
    this.playTone(
      (isElite ? 420 : 520) * jitter,
      88,
      isElite ? 0.1 : 0.072,
      isElite ? 0.14 : 0.11,
      "square",
      this.sfxGain,
    );
    this.playNoise(
      isElite ? 0.2 : 0.115,
      isElite ? 3000 : 3600,
      460,
      isElite ? 0.2 : 0.15,
      "bandpass",
      1.1,
    );
  }

  private playDash(): void {
    const { pitch, gain } = this.nextVariation();
    this.playNoise(0.095, 1100 * pitch, 3800 * pitch, 0.14 * gain, "bandpass", 1.8);
    this.playTone(230 * pitch, 560 * pitch, 0.07, 0.11 * gain, "triangle", this.sfxGain);
    this.playTone(160 * pitch, 72 * pitch, 0.04, 0.1 * gain, "square", this.sfxGain);
  }

  private playGraze(comboCount: number): void {
    const { pitch, gain } = this.nextVariation();
    const semitone = Math.min(12, Math.max(0, comboCount - 1));
    const freq = 783.99 * 2 ** (semitone / 12) * pitch;
    this.playTone(freq, freq * 1.02, 0.048, 0.11 * gain, "square", this.sfxGain);
    this.playTone(freq * 1.5, freq * 2, 0.078, 0.09 * gain, "triangle", this.sfxGain, 0.022);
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

  private playTelegraphFire(telegraphType?: TelegraphType): void {
    const jitter = 0.94 + Math.random() * 0.12;
    switch (telegraphType) {
      case "laser_sweep":
        this.playTone(920 * jitter, 340 * jitter, 0.24, 0.14, "sawtooth", this.sfxGain);
        this.playTone(1380 * jitter, 690 * jitter, 0.2, 0.1, "sine", this.sfxGain, 0.02);
        this.playNoise(0.14, 4200, 1600, 0.08, "highpass", 1.2);
        break;
      case "gravity_well":
        this.playTone(215 * jitter, 46, 0.38, 0.22, "sine", this.sfxGain);
        this.playNoise(0.32, 820, 180, 0.13, "lowpass", 1.4);
        break;
      case "chrono_warp":
        this.playTone(587.33 * jitter, 415.3 * jitter, 0.22, 0.12, "triangle", this.sfxGain);
        this.playTone(880 * jitter, 1046.5 * jitter, 0.24, 0.09, "sine", this.sfxGain, 0.04);
        break;
      case "lava_zone":
        this.playTone(175 * jitter, 62, 0.26, 0.18, "sawtooth", this.sfxGain);
        this.playNoise(0.24, 1200, 340, 0.13, "bandpass", 1.1);
        break;
      case "summon":
        this.playTone(220 * jitter, 360 * jitter, 0.16, 0.1, "sine", this.sfxGain);
        break;
      default:
        this.playTone(460 * jitter, 240 * jitter, 0.085, 0.085, "sawtooth", this.sfxGain);
        break;
    }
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
    const { pitch, gain } = this.nextVariation();
    if (kind === "gold_coin") {
      this.playTone(987.77 * pitch, 987.77 * pitch, 0.048, 0.1 * gain, "square", this.sfxGain);
      this.playTone(
        1318.51 * pitch,
        1567.98 * pitch,
        0.095,
        0.1 * gain,
        "triangle",
        this.sfxGain,
        0.042,
      );
    } else if (kind === "repair_mote") {
      this.playTone(523.25 * pitch, 523.25 * pitch, 0.058, 0.11 * gain, "triangle", this.sfxGain);
      this.playTone(
        783.99 * pitch,
        1046.5 * pitch,
        0.12,
        0.11 * gain,
        "triangle",
        this.sfxGain,
        0.048,
      );
    } else {
      this.playTone(880 * pitch, 932 * pitch, 0.038, 0.09 * gain, "square", this.sfxGain);
      this.playTone(
        1318.51 * pitch,
        1396.91 * pitch,
        0.068,
        0.09 * gain,
        "triangle",
        this.sfxGain,
        0.032,
      );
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

  private playCardCycle(): void {
    this.playNoise(0.16, 2600, 900, 0.1, "bandpass", 1.5);
    this.playTone(440, 659.25, 0.08, 0.09, "triangle", this.sfxGain);
    this.playTone(587.33, 880, 0.1, 0.08, "sine", this.sfxGain, 0.045);
  }

  private playReaction(reaction: ReactionKind): void {
    switch (reaction) {
      case "shatter":
        this.playTone(1318.5, 659.25, 0.08, 0.14, "square", this.sfxGain);
        this.playTone(2093, 1568, 0.095, 0.12, "triangle", this.sfxGain, 0.025);
        this.playNoise(0.15, 5200, 1200, 0.18, "bandpass", 1.6);
        break;
      case "meltdown":
        this.playTone(220, 40, 0.3, 0.25, "sawtooth", this.sfxGain);
        this.playTone(140, 36, 0.24, 0.16, "square", this.sfxGain);
        this.playNoise(0.28, 2600, 280, 0.22, "bandpass", 0.9);
        break;
      case "thermal_shock":
        this.playTone(1046.5, 220, 0.09, 0.14, "square", this.sfxGain);
        this.playTone(1568, 440, 0.08, 0.12, "square", this.sfxGain, 0.032);
        this.playNoise(0.09, 4400, 1600, 0.13, "bandpass", 2.0);
        break;
      case "bastion_pulse":
        this.playTone(293.66, 78, 0.18, 0.2, "triangle", this.sfxGain);
        this.playTone(587.33, 440, 0.12, 0.12, "square", this.sfxGain, 0.015);
        this.playTone(880, 880, 0.18, 0.12, "triangle", this.sfxGain, 0.04);
        break;
    }
  }

  private playTutorialStep(completed: boolean): void {
    if (completed) {
      this.playTone(523.25, 523.25, 0.16, 0.13, "triangle", this.uiGain, 0);
      this.playTone(659.25, 659.25, 0.18, 0.13, "triangle", this.uiGain, 0.08);
      this.playTone(783.99, 1046.5, 0.28, 0.15, "sine", this.uiGain, 0.16);
    } else {
      this.playTone(440, 587.33, 0.14, 0.11, "sine", this.uiGain);
    }
  }

  private playPillarBreak(kind: PillarKind): void {
    const jitter = 0.94 + Math.random() * 0.12;
    if (kind === "heat_vent") {
      // Deep explosive metallic hiss & boom
      this.playTone(145 * jitter, 36, 0.42, 0.28, "sawtooth", this.sfxGain);
      this.playNoise(0.36, 1400, 260, 0.22, "bandpass", 1.0);
      this.playNoise(0.44, 4600, 1600, 0.14, "highpass", 1.5, 0.05);
      return;
    }
    if (kind === "crystal") {
      // Glassy high crystalline shatter
      this.playTone(1568 * jitter, 988 * jitter, 0.16, 0.14, "triangle", this.sfxGain);
      this.playTone(2093 * jitter, 1318 * jitter, 0.14, 0.11, "sine", this.sfxGain, 0.025);
      this.playTone(2637 * jitter, 1760 * jitter, 0.12, 0.08, "sine", this.sfxGain, 0.05);
      this.playNoise(0.24, 5800, 1800, 0.16, "highpass", 1.6);
      return;
    }
    this.playTone(180 * jitter, 60, 0.22, 0.18, "triangle", this.sfxGain);
    this.playNoise(0.2, 1200, 280, 0.14, "lowpass", 1.1);
  }

  private playShieldDeflect(): void {
    const jitter = 0.95 + Math.random() * 0.1;
    // Short metallic damped clang
    this.playTone(860 * jitter, 660 * jitter, 0.095, 0.14, "triangle", this.sfxGain);
    this.playTone(1320 * jitter, 1180 * jitter, 0.08, 0.085, "sine", this.sfxGain, 0.008);
    this.playNoise(0.045, 4200, 2200, 0.09, "highpass", 1.5);
  }

  private playSummon(): void {
    const jitter = 0.96 + Math.random() * 0.08;
    // Rising ethereal rift chime
    this.playTone(293.66 * jitter, 587.33 * jitter, 0.28, 0.13, "sine", this.sfxGain);
    this.playTone(440 * jitter, 880 * jitter, 0.26, 0.11, "triangle", this.sfxGain, 0.045);
    this.playTone(1174.66 * jitter, 1318.5 * jitter, 0.2, 0.075, "sine", this.sfxGain, 0.09);
    this.playNoise(0.26, 650, 2200, 0.09, "bandpass", 1.6);
  }

  playUiClick(): void {
    if (this.destroyed || this.muted || !this.ctx || this.ctx.state !== "running") return;
    this.playTone(840, 260, 0.028, 0.12, "square", this.uiGain);
    this.playTone(1420, 980, 0.018, 0.08, "triangle", this.uiGain, 0.014);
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
    this.playTone(260, 120, 0.042, 0.12, "triangle", this.uiGain);
    this.playTone(523.25, 523.25, 0.056, 0.11, "square", this.uiGain);
    this.playTone(659.25, 659.25, 0.06, 0.11, "square", this.uiGain, 0.048);
    this.playTone(1046.5, 1046.5, 0.16, 0.14, "triangle", this.uiGain, 0.098);
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.musicTimer !== null) {
      window.clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
    if (this.duckResetTimer !== null) {
      window.clearTimeout(this.duckResetTimer);
      this.duckResetTimer = null;
    }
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
    this.musicDuckGain?.disconnect();
    this.sfxGain?.disconnect();
    this.musicGain?.disconnect();
    this.ambientGain?.disconnect();
    this.uiGain?.disconnect();
    this.sfxLowpass?.disconnect();
    this.musicLowpass?.disconnect();
    this.masterLimiter?.disconnect();
    this.noiseBuffer = null;

    if (this.ctx) {
      void this.ctx.close().catch(() => {
        // Ignore close errors
      });
      this.ctx = null;
    }
  }
}

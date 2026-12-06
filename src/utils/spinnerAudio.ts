/**
 * Synthesizes realistic tactile spinner / prize-wheel ratchet ticks using Web Audio API.
 * Requires no external audio assets and respects browser autoplay policies via explicit unlock().
 */
class SpinnerSoundEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private lastTickAt = 0;
  private muted = false;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    return this.ctx;
  }

  private ensureNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    const length = Math.max(1, Math.floor(ctx.sampleRate * 0.025));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (length * 0.28));
    }
    this.noiseBuffer = buffer;
    return buffer;
  }

  public unlock(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  /**
   * Plays a crisp mechanical click scaled naturally to current angular speed (deg/s).
   * Higher speeds sound brighter and slightly punchier; slower speeds drop in pitch & level.
   */
  public playTick(angularSpeedDegPerSec = 180): void {
    if (this.muted) return;
    const nowMs = performance.now();
    if (nowMs - this.lastTickAt < 22) return;
    this.lastTickAt = nowMs;

    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== 'running') return;

    const speedNorm = Math.max(0.08, Math.min(1, Math.abs(angularSpeedDegPerSec) / 1400));
    const now = ctx.currentTime;

    // 1. Tactile wooden/plastic click transient
    const osc = ctx.createOscillator();
    const oscGain = ctx.createGain();
    osc.type = 'triangle';
    const startFreq = 540 + speedNorm * 580;
    const endFreq = 140 + speedNorm * 90;
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(endFreq, now + 0.019);

    const bodyLevel = 0.09 + speedNorm * 0.11;
    oscGain.gain.setValueAtTime(0.001, now);
    oscGain.gain.linearRampToValueAtTime(bodyLevel, now + 0.0015);
    oscGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.024);

    osc.connect(oscGain);
    oscGain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.026);

    // 2. Crisp mechanical bearing snap
    try {
      const noiseSrc = ctx.createBufferSource();
      noiseSrc.buffer = this.ensureNoiseBuffer(ctx);
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1750 + speedNorm * 1450, now);
      filter.Q.setValueAtTime(3.2, now);

      const noiseGain = ctx.createGain();
      const snapLevel = 0.07 + speedNorm * 0.09;
      noiseGain.gain.setValueAtTime(snapLevel, now);
      noiseGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.015);

      noiseSrc.connect(filter);
      filter.connect(noiseGain);
      noiseGain.connect(ctx.destination);
      noiseSrc.start(now);
      noiseSrc.stop(now + 0.017);
    } catch {
      // Non-critical if noise burst creation is skipped on older WebKit builds
    }
  }
}

export const spinnerAudio = new SpinnerSoundEngine();

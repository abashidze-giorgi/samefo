import { readLocalAssetBlob } from '../game/assetDownloader.ts';

class TacticalAudioEngine {
  private ctx: AudioContext | null = null;
  private decodedBuffers = new Map<string, AudioBuffer>();
  public muted = false;

  private ensureContext(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx?.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  /**
   * Loads an audio file directly from local OPFS disk / Cache Storage (0ms disk read)
   * with network fallback, decodes it once, and keeps it ready for playback.
   */
  public async preloadCachedAudio(url: string): Promise<AudioBuffer | null> {
    const existing = this.decodedBuffers.get(url);
    if (existing) return existing;

    const ctx = this.ensureContext();
    if (!ctx) return null;

    try {
      let arrayBuf: ArrayBuffer | null = null;
      const localBlob = await readLocalAssetBlob(url, 'audio');
      if (localBlob) {
        arrayBuf = await localBlob.arrayBuffer();
      } else {
        const response = await fetch(url);
        if (!response.ok) return null;
        arrayBuf = await response.arrayBuffer();
      }
      const decoded = await ctx.decodeAudioData(arrayBuf.slice(0));
      this.decodedBuffers.set(url, decoded);
      return decoded;
    } catch {
      return null;
    }
  }

  public async playCachedAudio(url: string, volume = 0.7): Promise<boolean> {
    const ctx = this.ensureContext();
    if (!ctx) return false;
    const buffer = await this.preloadCachedAudio(url);
    if (!buffer) return false;

    const src = ctx.createBufferSource();
    const gain = ctx.createGain();
    src.buffer = buffer;
    gain.gain.setValueAtTime(Math.max(0, Math.min(1, volume)), ctx.currentTime);
    src.connect(gain);
    gain.connect(ctx.destination);
    src.start(0);
    return true;
  }

  public play(kind: 'click' | 'build' | 'combat' | 'save' | 'error'): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);

    if (kind === 'click') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(340, now + 0.06);
      gain.gain.setValueAtTime(0.05, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
      osc.start(now);
      osc.stop(now + 0.065);
    } else if (kind === 'build') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(220, now);
      osc.frequency.exponentialRampToValueAtTime(440, now + 0.14);
      gain.gain.setValueAtTime(0.07, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
      osc.start(now);
      osc.stop(now + 0.16);
    } else if (kind === 'combat') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(290, now);
      osc.frequency.exponentialRampToValueAtTime(110, now + 0.09);
      gain.gain.setValueAtTime(0.045, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
      osc.start(now);
      osc.stop(now + 0.11);
    } else if (kind === 'save') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(440, now);
      osc.frequency.setValueAtTime(587.3, now + 0.08);
      gain.gain.setValueAtTime(0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      osc.start(now);
      osc.stop(now + 0.23);
    } else {
      osc.type = 'square';
      osc.frequency.setValueAtTime(160, now);
      gain.gain.setValueAtTime(0.04, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      osc.start(now);
      osc.stop(now + 0.13);
    }
  }
}

export const tacticalAudio = new TacticalAudioEngine();

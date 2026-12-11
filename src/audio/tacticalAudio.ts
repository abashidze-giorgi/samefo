import {
  readLocalAssetBlob,
  toGitHubRawAssetUrl,
} from '../game/assetDownloader.ts';
import {
  AUDIO_CHANNEL_ORDER,
  getBundledAudioUrl,
  resolveSharedAudioSpec,
  type AudioChannelId,
  type AudioCueId,
} from './audioPathResolver.ts';

export interface AudioChannelState {
  volume: number; // 0..1
  enabled: boolean;
}

export interface AudioMixerSettings {
  masterVolume: number; // 0..1
  masterMuted: boolean;
  channels: Record<AudioChannelId, AudioChannelState>;
}

const STORAGE_KEY = 'samefo_audio_mixer_v1';

export const DEFAULT_AUDIO_MIXER_SETTINGS: AudioMixerSettings = {
  masterVolume: 0.8,
  masterMuted: false,
  channels: {
    ambient: { volume: 0.45, enabled: true },
    combat: { volume: 0.78, enabled: true },
    construction: { volume: 0.72, enabled: true },
    ui: { volume: 0.65, enabled: true },
  },
};

function clamp01(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(0, Math.min(1, value));
}

function cloneDefaultSettings(): AudioMixerSettings {
  return {
    masterVolume: DEFAULT_AUDIO_MIXER_SETTINGS.masterVolume,
    masterMuted: DEFAULT_AUDIO_MIXER_SETTINGS.masterMuted,
    channels: {
      ambient: { ...DEFAULT_AUDIO_MIXER_SETTINGS.channels.ambient },
      combat: { ...DEFAULT_AUDIO_MIXER_SETTINGS.channels.combat },
      construction: { ...DEFAULT_AUDIO_MIXER_SETTINGS.channels.construction },
      ui: { ...DEFAULT_AUDIO_MIXER_SETTINGS.channels.ui },
    },
  };
}

function loadSavedSettings(): AudioMixerSettings {
  if (typeof window === 'undefined') return cloneDefaultSettings();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return cloneDefaultSettings();
    const parsed = JSON.parse(raw) as Partial<AudioMixerSettings>;
    const base = cloneDefaultSettings();
    base.masterVolume = clamp01(parsed.masterVolume, base.masterVolume);
    base.masterMuted = Boolean(parsed.masterMuted);
    for (const ch of AUDIO_CHANNEL_ORDER) {
      const inc = parsed.channels?.[ch];
      if (inc && typeof inc === 'object') {
        base.channels[ch] = {
          volume: clamp01(inc.volume, base.channels[ch].volume),
          enabled: typeof inc.enabled === 'boolean' ? inc.enabled : base.channels[ch].enabled,
        };
      }
    }
    return base;
  } catch {
    return cloneDefaultSettings();
  }
}

type MixerListener = (settings: AudioMixerSettings) => void;

class TacticalAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private channelGains: Partial<Record<AudioChannelId, GainNode>> = {};
  private decodedBuffers = new Map<string, AudioBuffer>();
  private noiseBuffer: AudioBuffer | null = null;
  private lastPlayedAt = new Map<AudioCueId, number>();
  private settings: AudioMixerSettings = loadSavedSettings();
  private listeners = new Set<MixerListener>();

  // Ambient nature soundscape state
  private ambientWanted = false;
  private ambientActive = false;
  private ambientNodes: AudioNode[] = [];
  private ambientBirdTimer: number | null = null;

  public get muted(): boolean {
    return this.settings.masterMuted;
  }

  public set muted(val: boolean) {
    this.setMasterMuted(val);
  }

  public getSettings(): AudioMixerSettings {
    return {
      masterVolume: this.settings.masterVolume,
      masterMuted: this.settings.masterMuted,
      channels: {
        ambient: { ...this.settings.channels.ambient },
        combat: { ...this.settings.channels.combat },
        construction: { ...this.settings.channels.construction },
        ui: { ...this.settings.channels.ui },
      },
    };
  }

  public subscribe(listener: MixerListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emitAndPersist(): void {
    const snap = this.getSettings();
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(snap));
      } catch {
        // Ignore storage quota / privacy mode errors
      }
    }
    this.syncMixerGains();
    this.syncAmbientState();
    for (const fn of this.listeners) {
      fn(snap);
    }
  }

  public setMasterVolume(volume: number): void {
    const next = clamp01(volume, this.settings.masterVolume);
    this.settings.masterVolume = next;
    if (next > 0 && this.settings.masterMuted) {
      this.settings.masterMuted = false;
    }
    this.emitAndPersist();
  }

  public setMasterMuted(muted: boolean): void {
    this.settings.masterMuted = Boolean(muted);
    this.emitAndPersist();
  }

  public setChannelVolume(channel: AudioChannelId, volume: number): void {
    const next = clamp01(volume, this.settings.channels[channel].volume);
    this.settings.channels[channel].volume = next;
    if (next > 0 && !this.settings.channels[channel].enabled) {
      this.settings.channels[channel].enabled = true;
    }
    this.emitAndPersist();
  }

  public setChannelEnabled(channel: AudioChannelId, enabled: boolean): void {
    this.settings.channels[channel].enabled = Boolean(enabled);
    this.emitAndPersist();
  }

  public resetDefaults(): void {
    this.settings = cloneDefaultSettings();
    this.emitAndPersist();
  }

  public isChannelAudible(channel: AudioChannelId): boolean {
    if (this.settings.masterMuted || this.settings.masterVolume <= 0.001) return false;
    const ch = this.settings.channels[channel];
    return ch.enabled && ch.volume > 0.001;
  }

  /**
   * Unlocks Web Audio after first user interaction and starts ambient nature if active.
   */
  public unlockFromGesture(): void {
    const ctx = this.ensureContext(true);
    if (ctx && this.ambientWanted) {
      this.syncAmbientState();
    }
  }

  /**
   * Enables or pauses the continuous ambient nature soundscape (active while viewing the estate map).
   */
  public setAmbientActive(active: boolean): void {
    this.ambientWanted = active;
    this.syncAmbientState();
  }

  private ensureContext(allowWhenMuted = false): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!allowWhenMuted && (this.settings.masterMuted || this.settings.masterVolume <= 0.001)) {
      return null;
    }
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.connect(this.ctx.destination);
      for (const ch of AUDIO_CHANNEL_ORDER) {
        const g = this.ctx.createGain();
        g.connect(this.masterGain);
        this.channelGains[ch] = g;
      }
      this.syncMixerGains();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private getChannelGain(channel: AudioChannelId): GainNode | null {
    const ctx = this.ensureContext();
    if (!ctx) return null;
    return this.channelGains[channel] ?? this.masterGain ?? null;
  }

  private syncMixerGains(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const masterTarget = this.settings.masterMuted ? 0 : this.settings.masterVolume;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setTargetAtTime(masterTarget, now, 0.03);

    for (const ch of AUDIO_CHANNEL_ORDER) {
      const node = this.channelGains[ch];
      if (!node) continue;
      const st = this.settings.channels[ch];
      const target = st.enabled ? st.volume : 0;
      node.gain.cancelScheduledValues(now);
      node.gain.setTargetAtTime(target, now, 0.03);
    }
  }

  private ensureNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    const len = ctx.sampleRate * 3;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    // Warm pink-tinted noise for realistic wind, metallic scrapes, and timber impacts
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.95 * b2 + white * 0.048;
      data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.18) * 1.4));
    }
    this.noiseBuffer = buf;
    return buf;
  }

  private syncAmbientState(): void {
    const shouldPlay =
      this.ambientWanted && this.isChannelAudible('ambient');
    if (!shouldPlay) {
      this.stopAmbientSoundscape();
      return;
    }
    if (!this.ambientActive) {
      this.startAmbientSoundscape();
    }
  }

  private startAmbientSoundscape(): void {
    if (this.ambientActive) return;
    const ctx = this.ensureContext();
    const bus = this.channelGains.ambient;
    if (!ctx || !bus) return;

    this.ambientActive = true;
    const bundledUrl = getBundledAudioUrl('ambient_valley');
    if (bundledUrl) {
      void this.startBundledAmbientLoop(bundledUrl, bus);
      return;
    }

    const now = ctx.currentTime;
    const noise = this.ensureNoiseBuffer(ctx);

    // Master ambient bed envelope (gentle 0.9s fade-in)
    const bedGain = ctx.createGain();
    bedGain.gain.setValueAtTime(0.0001, now);
    bedGain.gain.linearRampToValueAtTime(0.42, now + 0.9);
    bedGain.connect(bus);

    // Layer 1: Gentle valley breeze (warm lowpass wind swell)
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = noise;
    windSrc.loop = true;

    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.setValueAtTime(320, now);
    windFilter.Q.setValueAtTime(1.1, now);

    const windLfo = ctx.createOscillator();
    windLfo.type = 'sine';
    windLfo.frequency.setValueAtTime(0.11, now);
    const windLfoGain = ctx.createGain();
    windLfoGain.gain.setValueAtTime(135, now);
    windLfo.connect(windLfoGain);
    windLfoGain.connect(windFilter.frequency);

    const windLevel = ctx.createGain();
    windLevel.gain.setValueAtTime(0.22, now);

    windSrc.connect(windFilter);
    windFilter.connect(windLevel);
    windLevel.connect(bedGain);

    // Layer 2: Soft woodland leaves rustle
    const leafSrc = ctx.createBufferSource();
    leafSrc.buffer = noise;
    leafSrc.loop = true;

    const leafFilter = ctx.createBiquadFilter();
    leafFilter.type = 'bandpass';
    leafFilter.frequency.setValueAtTime(1750, now);
    leafFilter.Q.setValueAtTime(2.2, now);

    const leafLfo = ctx.createOscillator();
    leafLfo.type = 'sine';
    leafLfo.frequency.setValueAtTime(0.19, now);
    const leafLfoGain = ctx.createGain();
    leafLfoGain.gain.setValueAtTime(0.032, now);

    const leafLevel = ctx.createGain();
    leafLevel.gain.setValueAtTime(0.045, now);
    leafLfo.connect(leafLfoGain);
    leafLfoGain.connect(leafLevel.gain);

    leafSrc.connect(leafFilter);
    leafFilter.connect(leafLevel);
    leafLevel.connect(bedGain);

    windSrc.start(now);
    windLfo.start(now);
    leafSrc.start(now, 1.1);
    leafLfo.start(now);

    this.ambientNodes = [
      windSrc,
      windFilter,
      windLfo,
      windLfoGain,
      windLevel,
      leafSrc,
      leafFilter,
      leafLfo,
      leafLfoGain,
      leafLevel,
      bedGain,
    ];

    // Layer 3: Subtle distant woodland birdsong chirps
    const scheduleBird = () => {
      if (!this.ambientActive) return;
      const delayMs = 3200 + Math.random() * 5400;
      this.ambientBirdTimer = window.setTimeout(() => {
        if (!this.ambientActive || !this.isChannelAudible('ambient')) return;
        this.playBirdChirp();
        scheduleBird();
      }, delayMs);
    };
    scheduleBird();
  }

  private async startBundledAmbientLoop(url: string, bus: GainNode): Promise<void> {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const buffer = await this.preloadCachedAudio(url);
    if (!buffer || !this.ambientActive) return;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    const gain = ctx.createGain();
    const now = ctx.currentTime;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.55, now + 0.8);
    src.connect(gain);
    gain.connect(bus);
    src.start(now);
    this.ambientNodes = [src, gain];
  }

  private playBirdChirp(): void {
    const ctx = this.ctx;
    const bus = this.channelGains.ambient;
    if (!ctx || !bus || ctx.state !== 'running') return;

    const now = ctx.currentTime;
    const notes = 2 + Math.floor(Math.random() * 2);
    const baseFreq = 2500 + Math.random() * 1100;

    for (let i = 0; i < notes; i++) {
      const t0 = now + i * (0.095 + Math.random() * 0.045);
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      const f0 = baseFreq * (1 + (Math.random() - 0.5) * 0.16);
      osc.frequency.setValueAtTime(f0, t0);
      osc.frequency.exponentialRampToValueAtTime(f0 * (1.22 + Math.random() * 0.15), t0 + 0.045);
      osc.frequency.exponentialRampToValueAtTime(f0 * 0.92, t0 + 0.085);

      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.linearRampToValueAtTime(0.032, t0 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.09);

      osc.connect(gain);
      gain.connect(bus);
      osc.start(t0);
      osc.stop(t0 + 0.095);
    }
  }

  private stopAmbientSoundscape(): void {
    if (this.ambientBirdTimer != null) {
      window.clearTimeout(this.ambientBirdTimer);
      this.ambientBirdTimer = null;
    }
    this.ambientActive = false;
    for (const node of this.ambientNodes) {
      try {
        if ('stop' in node && typeof (node as AudioScheduledSourceNode).stop === 'function') {
          (node as AudioScheduledSourceNode).stop();
        }
      } catch {
        // Already stopped
      }
      try {
        node.disconnect();
      } catch {
        // Ignore
      }
    }
    this.ambientNodes = [];
  }

  /**
   * Loads a shared audio file directly from local OPFS disk / Cache Storage (0ms disk read)
   * with dev/CDN fallback, decodes it once, and keeps it ready for playback.
   */
  public async preloadCachedAudio(url: string): Promise<AudioBuffer | null> {
    const existing = this.decodedBuffers.get(url);
    if (existing) return existing;

    const ctx = this.ensureContext(true);
    if (!ctx) return null;

    try {
      let arrayBuf: ArrayBuffer | null = null;
      const localBlob = await readLocalAssetBlob(url, 'audio');
      if (localBlob) {
        arrayBuf = await localBlob.arrayBuffer();
      } else {
        const isDev = Boolean(import.meta.env?.DEV);
        const primaryUrl = isDev ? url : toGitHubRawAssetUrl(url);
        const response = await fetch(primaryUrl);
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

  public async playCachedAudio(
    url: string,
    volume = 0.7,
    channel: AudioChannelId = 'ui',
    pitchRate = 1,
  ): Promise<boolean> {
    if (!this.isChannelAudible(channel)) return false;
    const ctx = this.ensureContext();
    const bus = this.getChannelGain(channel);
    if (!ctx || !bus) return false;
    const buffer = await this.preloadCachedAudio(url);
    if (!buffer) return false;

    const src = ctx.createBufferSource();
    const gain = ctx.createGain();
    src.buffer = buffer;
    src.playbackRate.setValueAtTime(Math.max(0.5, Math.min(2, pitchRate)), ctx.currentTime);
    gain.gain.setValueAtTime(Math.max(0, Math.min(1, volume)), ctx.currentTime);
    src.connect(gain);
    gain.connect(bus);
    src.start(0);
    return true;
  }

  /**
   * Plays a structured shared audio cue on its assigned mixer channel.
   * Uses bundled / OPFS audio file if registered in AVAILABLE_AUDIO_PATHS,
   * otherwise uses multi-layered procedural Web Audio synthesis with zero 404 overhead.
   */
  public playCue(cueId: AudioCueId, opts?: { ignoreCooldown?: boolean; volumeScale?: number }): void {
    const spec = resolveSharedAudioSpec(cueId);
    if (!this.isChannelAudible(spec.channel)) return;

    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (!opts?.ignoreCooldown && spec.cooldownMs > 0) {
      const prev = this.lastPlayedAt.get(cueId) ?? -10000;
      if (nowMs - prev < spec.cooldownMs) return;
    }
    this.lastPlayedAt.set(cueId, nowMs);

    const pitch =
      spec.pitchJitter > 0
        ? 1 + (Math.random() * 2 - 1) * spec.pitchJitter
        : 1;
    const vol = Math.max(0, Math.min(1, spec.baseVolume * (opts?.volumeScale ?? 1)));

    if (cueId === 'ambient_valley') {
      // One-shot gentle breeze + bird preview when clicked from the mixer panel
      this.playAmbientPreview(vol);
      return;
    }

    const bundledUrl = getBundledAudioUrl(cueId);
    if (bundledUrl) {
      void this.playCachedAudio(bundledUrl, vol, spec.channel, pitch).then((ok) => {
        if (!ok) this.synthesizeCue(cueId, vol, pitch);
      });
      return;
    }

    this.synthesizeCue(cueId, vol, pitch);
  }

  /**
   * Backwards-compatible shorthand for existing UI/gameplay callers.
   */
  public play(kind: 'click' | 'build' | 'combat' | 'save' | 'error'): void {
    switch (kind) {
      case 'click':
        this.playCue('ui_click');
        break;
      case 'build':
        this.playCue('build_place');
        break;
      case 'combat':
        this.playCue('sword_clash');
        break;
      case 'save':
        this.playCue('ui_save');
        break;
      case 'error':
        this.playCue('ui_error');
        break;
    }
  }

  private playAmbientPreview(vol: number): void {
    const ctx = this.ensureContext();
    const bus = this.getChannelGain('ambient');
    if (!ctx || !bus) return;

    const now = ctx.currentTime;
    const noise = this.ensureNoiseBuffer(ctx);
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(420, now);
    filter.Q.setValueAtTime(1.2, now);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.18 * vol, now + 0.12);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.72);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(bus);
    src.start(now);
    src.stop(now + 0.75);

    this.playBirdChirp();
  }

  private synthesizeCue(cueId: AudioCueId, vol: number, pitch: number): void {
    const spec = resolveSharedAudioSpec(cueId);
    const ctx = this.ensureContext();
    const bus = this.getChannelGain(spec.channel);
    if (!ctx || !bus) return;

    const now = ctx.currentTime;

    switch (cueId) {
      case 'sword_clash': {
        // Metallic blade clash: crisp high-band noise scrape + 3 inharmonic steel partials
        const noise = this.ensureNoiseBuffer(ctx);
        const nSrc = ctx.createBufferSource();
        nSrc.buffer = noise;
        const nFilter = ctx.createBiquadFilter();
        nFilter.type = 'bandpass';
        nFilter.frequency.setValueAtTime(3400 * pitch, now);
        nFilter.Q.setValueAtTime(2.6, now);
        const nGain = ctx.createGain();
        nGain.gain.setValueAtTime(0.24 * vol, now);
        nGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.065);
        nSrc.connect(nFilter);
        nFilter.connect(nGain);
        nGain.connect(bus);
        nSrc.start(now);
        nSrc.stop(now + 0.075);

        const steelPartials = [
          { f: 1460, amp: 0.1, dur: 0.16 },
          { f: 2340, amp: 0.075, dur: 0.19 },
          { f: 3720, amp: 0.055, dur: 0.13 },
        ];
        for (const p of steelPartials) {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(p.f * pitch, now);
          osc.frequency.exponentialRampToValueAtTime(p.f * pitch * 0.94, now + p.dur);
          g.gain.setValueAtTime(p.amp * vol, now);
          g.gain.exponentialRampToValueAtTime(0.0005, now + p.dur);
          osc.connect(g);
          g.connect(bus);
          osc.start(now);
          osc.stop(now + p.dur + 0.01);
        }
        break;
      }

      case 'arrow_loose': {
        // Bowstring twang + brief wind whoosh
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(210 * pitch, now);
        osc.frequency.exponentialRampToValueAtTime(92 * pitch, now + 0.085);
        g.gain.setValueAtTime(0.11 * vol, now);
        g.gain.exponentialRampToValueAtTime(0.0008, now + 0.09);
        osc.connect(g);
        g.connect(bus);
        osc.start(now);
        osc.stop(now + 0.095);

        const nSrc = ctx.createBufferSource();
        nSrc.buffer = this.ensureNoiseBuffer(ctx);
        const nf = ctx.createBiquadFilter();
        nf.type = 'bandpass';
        nf.frequency.setValueAtTime(2200 * pitch, now);
        nf.frequency.exponentialRampToValueAtTime(850 * pitch, now + 0.12);
        nf.Q.setValueAtTime(1.8, now);
        const ng = ctx.createGain();
        ng.gain.setValueAtTime(0.14 * vol, now);
        ng.gain.exponentialRampToValueAtTime(0.0008, now + 0.13);
        nSrc.connect(nf);
        nf.connect(ng);
        ng.connect(bus);
        nSrc.start(now);
        nSrc.stop(now + 0.14);
        break;
      }

      case 'battle_horn': {
        // Warm medieval Georgian war horn fifth
        const freqs = [174.6, 261.6];
        for (const f of freqs) {
          const osc = ctx.createOscillator();
          const filter = ctx.createBiquadFilter();
          const g = ctx.createGain();
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(f * pitch, now);
          filter.type = 'lowpass';
          filter.frequency.setValueAtTime(760, now);
          g.gain.setValueAtTime(0.0001, now);
          g.gain.linearRampToValueAtTime(0.075 * vol, now + 0.09);
          g.gain.exponentialRampToValueAtTime(0.0008, now + 0.58);
          osc.connect(filter);
          filter.connect(g);
          g.connect(bus);
          osc.start(now);
          osc.stop(now + 0.6);
        }
        break;
      }

      case 'hammer_strike': {
        // Construction hammering: woody impact thud + sharp mallet/nail click
        const body = ctx.createOscillator();
        const bodyG = ctx.createGain();
        body.type = 'triangle';
        body.frequency.setValueAtTime(255 * pitch, now);
        body.frequency.exponentialRampToValueAtTime(108 * pitch, now + 0.085);
        bodyG.gain.setValueAtTime(0.22 * vol, now);
        bodyG.gain.exponentialRampToValueAtTime(0.0008, now + 0.095);
        body.connect(bodyG);
        bodyG.connect(bus);
        body.start(now);
        body.stop(now + 0.105);

        const crack = ctx.createBufferSource();
        crack.buffer = this.ensureNoiseBuffer(ctx);
        const cf = ctx.createBiquadFilter();
        cf.type = 'bandpass';
        cf.frequency.setValueAtTime(1450 * pitch, now);
        cf.Q.setValueAtTime(1.5, now);
        const cg = ctx.createGain();
        cg.gain.setValueAtTime(0.2 * vol, now);
        cg.gain.exponentialRampToValueAtTime(0.0008, now + 0.04);
        crack.connect(cf);
        cf.connect(cg);
        cg.connect(bus);
        crack.start(now);
        crack.stop(now + 0.05);
        break;
      }

      case 'build_place': {
        // Foundation stone/timber placement thump + subtle hammer double-tap
        const thud = ctx.createOscillator();
        const tg = ctx.createGain();
        thud.type = 'sine';
        thud.frequency.setValueAtTime(150 * pitch, now);
        thud.frequency.exponentialRampToValueAtTime(64 * pitch, now + 0.13);
        tg.gain.setValueAtTime(0.24 * vol, now);
        tg.gain.exponentialRampToValueAtTime(0.0008, now + 0.14);
        thud.connect(tg);
        tg.connect(bus);
        thud.start(now);
        thud.stop(now + 0.15);

        const grit = ctx.createBufferSource();
        grit.buffer = this.ensureNoiseBuffer(ctx);
        const gf = ctx.createBiquadFilter();
        gf.type = 'lowpass';
        gf.frequency.setValueAtTime(900 * pitch, now);
        const gg = ctx.createGain();
        gg.gain.setValueAtTime(0.16 * vol, now);
        gg.gain.exponentialRampToValueAtTime(0.0008, now + 0.09);
        grit.connect(gf);
        gf.connect(gg);
        gg.connect(bus);
        grit.start(now);
        grit.stop(now + 0.1);
        break;
      }

      case 'build_complete': {
        // Warm medieval D-major completion triad
        const notes = [293.66, 369.99, 440.0];
        notes.forEach((f, idx) => {
          const t0 = now + idx * 0.065;
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(f * pitch, t0);
          g.gain.setValueAtTime(0.0001, t0);
          g.gain.linearRampToValueAtTime(0.11 * vol, t0 + 0.015);
          g.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.28);
          osc.connect(g);
          g.connect(bus);
          osc.start(t0);
          osc.stop(t0 + 0.3);
        });
        break;
      }

      case 'gather_work': {
        // Subtle axe chop / pickaxe tap
        const chop = ctx.createBufferSource();
        chop.buffer = this.ensureNoiseBuffer(ctx);
        const f = ctx.createBiquadFilter();
        f.type = 'bandpass';
        f.frequency.setValueAtTime(1050 * pitch, now);
        f.Q.setValueAtTime(2.0, now);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.11 * vol, now);
        g.gain.exponentialRampToValueAtTime(0.0008, now + 0.045);
        chop.connect(f);
        f.connect(g);
        g.connect(bus);
        chop.start(now);
        chop.stop(now + 0.055);
        break;
      }

      case 'unit_select': {
        // Tactile shared unit selection acknowledgement (all factions)
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(380 * pitch, now);
        osc.frequency.exponentialRampToValueAtTime(510 * pitch, now + 0.055);
        g.gain.setValueAtTime(0.095 * vol, now);
        g.gain.exponentialRampToValueAtTime(0.0008, now + 0.065);
        osc.connect(g);
        g.connect(bus);
        osc.start(now);
        osc.stop(now + 0.07);
        break;
      }

      case 'unit_move': {
        // Tactile shared unit move-order confirmation (all factions)
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(310 * pitch, now);
        osc.frequency.exponentialRampToValueAtTime(215 * pitch, now + 0.065);
        g.gain.setValueAtTime(0.1 * vol, now);
        g.gain.exponentialRampToValueAtTime(0.0008, now + 0.075);
        osc.connect(g);
        g.connect(bus);
        osc.start(now);
        osc.stop(now + 0.08);
        break;
      }

      case 'unit_death': {
        // Low muffled fall thud
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(135 * pitch, now);
        osc.frequency.exponentialRampToValueAtTime(52 * pitch, now + 0.16);
        g.gain.setValueAtTime(0.15 * vol, now);
        g.gain.exponentialRampToValueAtTime(0.0008, now + 0.18);
        osc.connect(g);
        g.connect(bus);
        osc.start(now);
        osc.stop(now + 0.19);
        break;
      }

      case 'ui_click': {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(520 * pitch, now);
        osc.frequency.exponentialRampToValueAtTime(340 * pitch, now + 0.055);
        g.gain.setValueAtTime(0.08 * vol, now);
        g.gain.exponentialRampToValueAtTime(0.0008, now + 0.06);
        osc.connect(g);
        g.connect(bus);
        osc.start(now);
        osc.stop(now + 0.065);
        break;
      }

      case 'ui_save': {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(440, now);
        osc.frequency.setValueAtTime(587.3, now + 0.075);
        g.gain.setValueAtTime(0.095 * vol, now);
        g.gain.exponentialRampToValueAtTime(0.0008, now + 0.21);
        osc.connect(g);
        g.connect(bus);
        osc.start(now);
        osc.stop(now + 0.22);
        break;
      }

      case 'ui_error': {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'square';
        osc.frequency.setValueAtTime(165, now);
        osc.frequency.exponentialRampToValueAtTime(130, now + 0.11);
        g.gain.setValueAtTime(0.055 * vol, now);
        g.gain.exponentialRampToValueAtTime(0.0008, now + 0.12);
        osc.connect(g);
        g.connect(bus);
        osc.start(now);
        osc.stop(now + 0.13);
        break;
      }

      default:
        break;
    }
  }
}

export const tacticalAudio = new TacticalAudioEngine();

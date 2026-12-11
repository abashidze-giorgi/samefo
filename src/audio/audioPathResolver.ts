/**
 * Unified Faction-Agnostic Audio Path Resolver & Registry (Zero Duplication)
 *
 * Canonical Shared Directory & URL Standard:
 *   /public/audio/{category}/{cue}.ogg
 *   Public URL (served locally in dev and via GitHub Raw CDN in production):
 *   /audio/{category}/{cue}.ogg
 *
 * Design Rule (Zero Duplication):
 *   Unlike architectural sprites (which differ across the 12 Georgian principalities),
 *   game sound effects — including ALL unit voice/action sounds, sword clashes, bow shots,
 *   building construction hammering, ambient nature, and UI clicks — are strictly shared
 *   across all factions and principalities.
 *
 * Categories (5):
 *   - ambient:      valley_nature, river_stream
 *   - combat:       sword_clash, arrow_loose, battle_horn
 *   - construction: hammer_strike, build_place, build_complete, gather_work
 *   - units:        select, move_order, death
 *   - ui:           click, save, error
 */

export type AudioChannelId = 'ambient' | 'combat' | 'construction' | 'ui';

export type AudioCategory =
  | 'ambient'
  | 'combat'
  | 'construction'
  | 'units'
  | 'ui';

export type AudioCueId =
  | 'ambient_valley'
  | 'ambient_river'
  | 'sword_clash'
  | 'arrow_loose'
  | 'battle_horn'
  | 'hammer_strike'
  | 'build_place'
  | 'build_complete'
  | 'gather_work'
  | 'unit_select'
  | 'unit_move'
  | 'unit_death'
  | 'ui_click'
  | 'ui_save'
  | 'ui_error';

export interface AudioCueSpec {
  id: AudioCueId;
  category: AudioCategory;
  /** Mixer bus that controls volume & mute for this cue */
  channel: AudioChannelId;
  /** Canonical faction-agnostic URL under /audio/{category}/{file} */
  url: string;
  /** Minimum interval (ms) between consecutive triggers to prevent audio clipping in big battles */
  cooldownMs: number;
  /** Nominal gain multiplier (0..1) before channel & master gains */
  baseVolume: number;
  /** Pitch variation range (+/- fraction, e.g. 0.08 = +/-8%) for natural non-repetitive playback */
  pitchJitter: number;
  /** Whether this cue is a looping soundscape */
  loop?: boolean;
}

export const AUDIO_CHANNEL_ORDER: readonly AudioChannelId[] = [
  'ambient',
  'combat',
  'construction',
  'ui',
] as const;

export const AUDIO_CHANNEL_META: Record<
  AudioChannelId,
  {
    id: AudioChannelId;
    labelKa: string;
    descriptionKa: string;
    previewCue: AudioCueId;
  }
> = {
  ambient: {
    id: 'ambient',
    labelKa: 'ბუნება',
    descriptionKa: 'ხეობის ქარი, ფოთლების შრიალი და ფრინველების ხმა',
    previewCue: 'ambient_valley',
  },
  combat: {
    id: 'combat',
    labelKa: 'ბრძოლა და ხმლები',
    descriptionKa: 'ხმლების ჭახუნი, ისრების სროლა და საბრძოლო საყვირი',
    previewCue: 'sword_clash',
  },
  construction: {
    id: 'construction',
    labelKa: 'მშენებლობა',
    descriptionKa: 'ჩაქუჩის დარტყმა, საძირკვლის ჩაყრა, აშენება და მოპოვება',
    previewCue: 'hammer_strike',
  },
  ui: {
    id: 'ui',
    labelKa: 'ინტერფეისი და იუნიტები',
    descriptionKa: 'მენიუს ღილაკები, იუნიტების მონიშვნა და ბრძანებები',
    previewCue: 'unit_select',
  },
};

/**
 * Canonical shared audio cue catalog — single entry per sound across ALL factions.
 */
export const AUDIO_CUE_REGISTRY: Record<AudioCueId, AudioCueSpec> = {
  ambient_valley: {
    id: 'ambient_valley',
    category: 'ambient',
    channel: 'ambient',
    url: '/audio/ambient/valley_nature.ogg',
    cooldownMs: 0,
    baseVolume: 0.55,
    pitchJitter: 0,
    loop: true,
  },
  ambient_river: {
    id: 'ambient_river',
    category: 'ambient',
    channel: 'ambient',
    url: '/audio/ambient/river_stream.ogg',
    cooldownMs: 0,
    baseVolume: 0.35,
    pitchJitter: 0,
    loop: true,
  },
  sword_clash: {
    id: 'sword_clash',
    category: 'combat',
    channel: 'combat',
    url: '/audio/combat/sword_clash.ogg',
    cooldownMs: 95,
    baseVolume: 0.82,
    pitchJitter: 0.09,
  },
  arrow_loose: {
    id: 'arrow_loose',
    category: 'combat',
    channel: 'combat',
    url: '/audio/combat/arrow_loose.ogg',
    cooldownMs: 110,
    baseVolume: 0.68,
    pitchJitter: 0.08,
  },
  battle_horn: {
    id: 'battle_horn',
    category: 'combat',
    channel: 'combat',
    url: '/audio/combat/battle_horn.ogg',
    cooldownMs: 1400,
    baseVolume: 0.78,
    pitchJitter: 0.02,
  },
  hammer_strike: {
    id: 'hammer_strike',
    category: 'construction',
    channel: 'construction',
    url: '/audio/construction/hammer_strike.ogg',
    cooldownMs: 160,
    baseVolume: 0.76,
    pitchJitter: 0.1,
  },
  build_place: {
    id: 'build_place',
    category: 'construction',
    channel: 'construction',
    url: '/audio/construction/build_place.ogg',
    cooldownMs: 120,
    baseVolume: 0.8,
    pitchJitter: 0.06,
  },
  build_complete: {
    id: 'build_complete',
    category: 'construction',
    channel: 'construction',
    url: '/audio/construction/build_complete.ogg',
    cooldownMs: 350,
    baseVolume: 0.75,
    pitchJitter: 0.02,
  },
  gather_work: {
    id: 'gather_work',
    category: 'construction',
    channel: 'construction',
    url: '/audio/construction/gather_work.ogg',
    cooldownMs: 260,
    baseVolume: 0.48,
    pitchJitter: 0.12,
  },
  unit_select: {
    id: 'unit_select',
    category: 'units',
    channel: 'ui',
    url: '/audio/units/select.ogg',
    cooldownMs: 70,
    baseVolume: 0.65,
    pitchJitter: 0.05,
  },
  unit_move: {
    id: 'unit_move',
    category: 'units',
    channel: 'ui',
    url: '/audio/units/move_order.ogg',
    cooldownMs: 85,
    baseVolume: 0.65,
    pitchJitter: 0.06,
  },
  unit_death: {
    id: 'unit_death',
    category: 'units',
    channel: 'combat',
    url: '/audio/units/death.ogg',
    cooldownMs: 180,
    baseVolume: 0.65,
    pitchJitter: 0.08,
  },
  ui_click: {
    id: 'ui_click',
    category: 'ui',
    channel: 'ui',
    url: '/audio/ui/click.ogg',
    cooldownMs: 45,
    baseVolume: 0.58,
    pitchJitter: 0.04,
  },
  ui_save: {
    id: 'ui_save',
    category: 'ui',
    channel: 'ui',
    url: '/audio/ui/save.ogg',
    cooldownMs: 200,
    baseVolume: 0.68,
    pitchJitter: 0.01,
  },
  ui_error: {
    id: 'ui_error',
    category: 'ui',
    channel: 'ui',
    url: '/audio/ui/error.ogg',
    cooldownMs: 160,
    baseVolume: 0.62,
    pitchJitter: 0.02,
  },
};

/**
 * Registry of bundled static audio files currently present under /public/audio/...
 * When custom .ogg / .mp3 recordings are added to /public/audio/{category}/{cue}.ogg,
 * register their key here so TacticalAudioEngine loads & caches them via OPFS automatically,
 * while unlisted cues use the layered Web Audio procedural synthesis with zero 404 requests.
 */
export const AVAILABLE_AUDIO_PATHS: Readonly<Partial<Record<AudioCueId, string>>> = {};

/**
 * Resolves the canonical shared audio path for a cue.
 * Explicitly faction-agnostic so unit, combat, construction, ambient, and UI audio
 * are never duplicated per principality.
 */
export function resolveSharedAudioSpec(cueId: AudioCueId): AudioCueSpec {
  return AUDIO_CUE_REGISTRY[cueId];
}

export function getBundledAudioUrl(cueId: AudioCueId): string | null {
  return AVAILABLE_AUDIO_PATHS[cueId] ?? null;
}

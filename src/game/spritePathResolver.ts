/**
 * Unified Multi-Level Hierarchical Sprite Path Resolver, Sub-State & 8-Direction Engine
 *
 * Canonical Directory & URL Standard (4 to 6 levels):
 *   /public/assets/sprites/{principality}/{category}/{elementId}/{state}/[{subState}/][{direction8}/]sprite.jpg
 *   Public URL:
 *   /assets/sprites/{principality}/{category}/{elementId}/{state}/[{subState}/][{direction8}/]sprite.jpg
 *
 * 1. Principalities (12 — unified with GlobalRegionId on the Georgia map):
 *    adjara, guria, samegrelo, abkhazia, svaneti, racha_lechkhumi,
 *    imereti, samtskhe_javakheti, shida_kartli, kvemo_kartli,
 *    mtskheta_mtianeti, kakheti
 *
 * 2. Categories (3):
 *    - units: worker_male, worker_female, swordsman, spearman, archer, crossbowman, cavalry, heavy_cavalry
 *      States: idle, walk, work, attack, death
 *      Work Sub-States: chop_wood, mine_stone, seed, harvest, build, repair
 *      Attack Sub-States: melee_slash, spear_thrust, bow_shot, crossbow_shot, cavalry_charge, cannon_fire
 *      8 Directions: n (უკან), ne, e (მარჯვნივ), se, s (წინ), sw, w (მარცხნივ), nw
 *    - buildings (14): samamasakhliso, house, warehouse, farm, market, coal_mine, iron_mine, gold_mine,
 *                      smithy, infantry_barracks, archer_barracks, cavalry_barracks, academy, artillery_foundry
 *      States: constructing, active, working, damaged, destroying, ruins, fallow
 *    - resources (6): food, wood, stone, iron, gold, coal
 *      States: full, partial, depleted
 */

import type {
  EntityInstance,
  RegionalStyleId,
  ResourceId,
  TerrainType,
  WorkerGender,
} from '../core/types.ts';
import { AVAILABLE_SPRITE_PATHS } from './generatedSpriteIndex.ts';

export const PRINCIPALITY_IDS: readonly RegionalStyleId[] = [
  'adjara',
  'guria',
  'samegrelo',
  'abkhazia',
  'svaneti',
  'racha_lechkhumi',
  'imereti',
  'samtskhe_javakheti',
  'shida_kartli',
  'kvemo_kartli',
  'mtskheta_mtianeti',
  'kakheti',
] as const;

export const HISTORICAL_PRINCIPALITIES = PRINCIPALITY_IDS;

export type PrincipalityId = RegionalStyleId;

export const PRINCIPALITY_NAMES_KA: Record<PrincipalityId, string> = {
  adjara: 'აჭარა',
  guria: 'გურია',
  samegrelo: 'სამეგრელო',
  abkhazia: 'აფხაზეთი',
  svaneti: 'სვანეთი',
  racha_lechkhumi: 'რაჭა-ლეჩხუმი',
  imereti: 'იმერეთი',
  samtskhe_javakheti: 'სამცხე-ჯავახეთი',
  shida_kartli: 'შიდა ქართლი',
  kvemo_kartli: 'ქვემო ქართლი',
  mtskheta_mtianeti: 'მცხეთა-მთიანეთი',
  kakheti: 'კახეთი',
};

export type SpriteCategory = 'units' | 'buildings' | 'resources';

export type UnitSpriteState = 'idle' | 'walk' | 'work' | 'attack' | 'death';
export const UNIT_SPRITE_STATES: readonly UnitSpriteState[] = [
  'idle',
  'walk',
  'work',
  'attack',
  'death',
] as const;

export type WorkerWorkSubState =
  | 'chop_wood'
  | 'mine_stone'
  | 'seed'
  | 'harvest'
  | 'build'
  | 'repair';

export const WORKER_WORK_SUB_STATES: readonly WorkerWorkSubState[] = [
  'chop_wood',
  'mine_stone',
  'seed',
  'harvest',
  'build',
  'repair',
] as const;

export type UnitAttackSubState =
  | 'melee_slash'
  | 'spear_thrust'
  | 'bow_shot'
  | 'crossbow_shot'
  | 'cavalry_charge'
  | 'cannon_fire';

export const UNIT_ATTACK_SUB_STATES: readonly UnitAttackSubState[] = [
  'melee_slash',
  'spear_thrust',
  'bow_shot',
  'crossbow_shot',
  'cavalry_charge',
  'cannon_fire',
] as const;

export type UnitActionSubState = WorkerWorkSubState | UnitAttackSubState;

export type SpriteDirection8 =
  | 'n'
  | 'ne'
  | 'e'
  | 'se'
  | 's'
  | 'sw'
  | 'w'
  | 'nw';

export const SPRITE_DIRECTIONS_8: readonly SpriteDirection8[] = [
  'n',
  'ne',
  'e',
  'se',
  's',
  'sw',
  'w',
  'nw',
] as const;

export const SPRITE_DIRECTION_LABELS_KA: Record<SpriteDirection8, string> = {
  n: 'უკნიდან (N)',
  ne: 'უკან-მარჯვნივ (NE)',
  e: 'მარჯვნივ (E)',
  se: 'წინ-მარჯვნივ (SE)',
  s: 'წინ (S)',
  sw: 'წინ-მარცხნივ (SW)',
  w: 'მარცხნივ (W)',
  nw: 'უკან-მარცხნივ (NW)',
};

export type BuildingSpriteState =
  | 'constructing'
  | 'active'
  | 'working'
  | 'damaged'
  | 'destroying'
  | 'ruins'
  | 'fallow';

export const BUILDING_SPRITE_STATES: readonly BuildingSpriteState[] = [
  'constructing',
  'active',
  'working',
  'damaged',
  'destroying',
  'ruins',
  'fallow',
] as const;

export type ResourceSpriteState = 'full' | 'partial' | 'depleted';
export const RESOURCE_SPRITE_STATES: readonly ResourceSpriteState[] = [
  'full',
  'partial',
  'depleted',
] as const;

export type ElementSpriteState =
  | UnitSpriteState
  | BuildingSpriteState
  | ResourceSpriteState;

export type UnitSpriteElementId =
  | 'worker_male'
  | 'worker_female'
  | 'swordsman'
  | 'spearman'
  | 'archer'
  | 'crossbowman'
  | 'cavalry'
  | 'heavy_cavalry'
  | 'cannon'
  | 'monaspa_infantry'
  | 'kipchak_horse_archer'
  | 'monaspa_cavalry'
  | 'multi_barrel_organ'
  | 'siege_bombard';

export type BuildingSpriteElementId =
  | 'samamasakhliso'
  | 'house'
  | 'warehouse'
  | 'farm'
  | 'market'
  | 'coal_mine'
  | 'iron_mine'
  | 'gold_mine'
  | 'smithy'
  | 'infantry_barracks'
  | 'archer_barracks'
  | 'cavalry_barracks'
  | 'academy'
  | 'monastery'
  | 'artillery_foundry'
  | 'palisade'
  | 'stone_wall'
  | 'wood_gate'
  | 'gate'
  | 'watchtower';

export function hasIndexedSpriteForElement(
  category: SpriteCategory,
  elementId: string,
): boolean {
  const needle = `/${category}/${elementId}/`;
  return Object.keys(AVAILABLE_SPRITE_PATHS).some((k) => k.includes(needle));
}

export type ResourceSpriteElementId = ResourceId;

export interface SpriteLookupQuery {
  principality?: string | null;
  category: SpriteCategory;
  elementId: string;
  state?: string | null;
  subState?: string | null;
  direction?: SpriteDirection8 | string | null;
}

/**
 * Normalizes any region/principality identifier (including JSON region IDs & legacy aliases)
 * into one of the 12 canonical sprite principalities.
 */
export function normalizePrincipalityId(
  raw: string | undefined | null,
): PrincipalityId {
  if (!raw) return 'adjara';
  const clean = raw.trim().toLowerCase();
  if ((PRINCIPALITY_IDS as readonly string[]).includes(clean)) {
    return clean as PrincipalityId;
  }
  if (clean === 'tbilisi' || clean === 'kartli') return 'shida_kartli';
  if (clean === 'samegrelo_zemo_svaneti') return 'samegrelo';
  if (clean === 'racha_lechkhumi_kvemo_svaneti') return 'racha_lechkhumi';
  if (clean === 'meskheti') return 'samtskhe_javakheti';
  if (clean === 'racha' || clean === 'lechkhumi') return 'racha_lechkhumi';
  if (clean === 'tusheti' || clean === 'khevsureti') return 'mtskheta_mtianeti';
  return 'adjara';
}

/**
 * Maps a unit moduleId + optional gender into its canonical sprite element folder name.
 */
export function resolveUnitElementId(
  unitModuleId: string,
  gender?: WorkerGender,
): UnitSpriteElementId {
  if (unitModuleId === 'worker') {
    return gender === 'female' ? 'worker_female' : 'worker_male';
  }
  if (
    unitModuleId === 'worker_male' ||
    unitModuleId === 'worker_female' ||
    unitModuleId === 'swordsman' ||
    unitModuleId === 'spearman' ||
    unitModuleId === 'archer' ||
    unitModuleId === 'crossbowman' ||
    unitModuleId === 'cavalry' ||
    unitModuleId === 'heavy_cavalry' ||
    unitModuleId === 'cannon' ||
    unitModuleId === 'monaspa_infantry' ||
    unitModuleId === 'kipchak_horse_archer' ||
    unitModuleId === 'monaspa_cavalry' ||
    unitModuleId === 'multi_barrel_organ' ||
    unitModuleId === 'siege_bombard'
  ) {
    return unitModuleId;
  }
  return 'swordsman';
}

function getDefaultBaseState(category: SpriteCategory): ElementSpriteState {
  if (category === 'units') return 'idle';
  if (category === 'resources') return 'full';
  return 'active';
}

/**
 * Returns the exact canonical directory URL where a sprite file for the given
 * (principality, category, elementId, state, optional subState, optional direction8) belongs:
 *   /assets/sprites/{principality}/{category}/{elementId}/{state}/[{subState}/][{direction8}/]sprite.jpg
 */
export function getCanonicalSpriteUrl(
  principality: string | undefined | null,
  category: SpriteCategory,
  elementId: string,
  state?: string | null,
  subState?: string | null,
  direction?: string | null,
  fileName = 'sprite.jpg',
): string {
  const p = normalizePrincipalityId(principality);
  const st = (state && state.trim()) || getDefaultBaseState(category);
  const segments = [p, category, elementId, st];
  if (subState && subState.trim()) segments.push(subState.trim());
  if (direction && direction.trim()) segments.push(direction.trim());
  return `/assets/sprites/${segments.join('/')}/${fileName}`;
}

function buildCandidateKeysForPrincipality(
  p: string,
  category: SpriteCategory,
  elementId: string,
  requestedState: string,
  baseState: string,
  subState?: string | null,
  direction?: string | null,
): string[] {
  const sub = subState?.trim() || '';
  const dir = direction?.trim().toLowerCase() || '';
  const keys: string[] = [];

  if (sub && dir) {
    keys.push(`${p}/${category}/${elementId}/${requestedState}/${sub}/${dir}`);
  }
  if (sub) {
    keys.push(`${p}/${category}/${elementId}/${requestedState}/${sub}`);
  }
  if (requestedState !== baseState && sub) {
    if (dir) {
      keys.push(`${p}/${category}/${elementId}/${baseState}/${sub}/${dir}`);
    }
    keys.push(`${p}/${category}/${elementId}/${baseState}/${sub}`);
  }
  if (dir) {
    keys.push(`${p}/${category}/${elementId}/${requestedState}/${dir}`);
  }
  keys.push(`${p}/${category}/${elementId}/${requestedState}`);

  if (requestedState !== baseState) {
    if (dir) {
      keys.push(`${p}/${category}/${elementId}/${baseState}/${dir}`);
    }
    keys.push(`${p}/${category}/${elementId}/${baseState}`);
  }

  return keys;
}

/**
 * UNIFIED 6-STEP FALLBACK SPRITE RESOLVER
 * Single universal function used across all principalities, categories, elements, states, sub-states, and 8 directions.
 * Resolution order:
 *   1. {p}/{cat}/{el}/{state}/{subState}/{direction8}
 *   2. {p}/{cat}/{el}/{state}/{subState}
 *   3. {p}/{cat}/{el}/{state}/{direction8}
 *   4. {p}/{cat}/{el}/{state}
 *   5. {p}/{cat}/{el}/{baseState}[/{direction8}]
 *   6. Same 1..5 hierarchy under 'adjara' reference principality (+ cross-tier class fallback)
 */
export function resolveElementSpritePath(query: SpriteLookupQuery): string {
  const p = normalizePrincipalityId(query.principality);
  const category = query.category;
  const elementId = query.elementId.trim();
  const baseState = getDefaultBaseState(category);
  const requestedState = (query.state && query.state.trim()) || baseState;

  const candidateKeys: string[] = [
    ...buildCandidateKeysForPrincipality(
      p,
      category,
      elementId,
      requestedState,
      baseState,
      query.subState,
      query.direction,
    ),
  ];

  if (p !== 'adjara') {
    candidateKeys.push(
      ...buildCandidateKeysForPrincipality(
        'adjara',
        category,
        elementId,
        requestedState,
        baseState,
        query.subState,
        query.direction,
      ),
    );
  }

  // Cross-tier element fallbacks if a derived unit/mine shares a base sprite
  if (category === 'units' && elementId === 'crossbowman') {
    candidateKeys.push(
      ...buildCandidateKeysForPrincipality(
        p,
        'units',
        'archer',
        requestedState,
        'idle',
        query.subState,
        query.direction,
      ),
      ...buildCandidateKeysForPrincipality(
        'adjara',
        'units',
        'archer',
        requestedState,
        'idle',
        query.subState,
        query.direction,
      ),
    );
  } else if (
    category === 'units' &&
    (elementId === 'heavy_cavalry' ||
      elementId === 'monaspa_cavalry' ||
      elementId === 'kipchak_horse_archer')
  ) {
    candidateKeys.push(
      ...buildCandidateKeysForPrincipality(
        p,
        'units',
        'cavalry',
        requestedState,
        'idle',
        query.subState,
        query.direction,
      ),
      ...buildCandidateKeysForPrincipality(
        'adjara',
        'units',
        'cavalry',
        requestedState,
        'idle',
        query.subState,
        query.direction,
      ),
    );
  } else if (category === 'units' && elementId === 'monaspa_infantry') {
    candidateKeys.push(
      ...buildCandidateKeysForPrincipality(
        p,
        'units',
        'swordsman',
        requestedState,
        'idle',
        query.subState,
        query.direction,
      ),
      ...buildCandidateKeysForPrincipality(
        'adjara',
        'units',
        'swordsman',
        requestedState,
        'idle',
        query.subState,
        query.direction,
      ),
    );
  } else if (
    category === 'buildings' &&
    (elementId === 'iron_mine' || elementId === 'gold_mine')
  ) {
    candidateKeys.push(
      `${p}/buildings/coal_mine/${requestedState}`,
      `${p}/buildings/coal_mine/active`,
      `adjara/buildings/coal_mine/active`,
    );
  }

  for (const key of candidateKeys) {
    const found = AVAILABLE_SPRITE_PATHS[key];
    if (found) return found;
  }

  return getCanonicalSpriteUrl('adjara', category, elementId, baseState);
}

/**
 * Positional helper wrapper around resolveElementSpritePath for concise call sites.
 */
export function getStandardSpritePath(
  principality: string | undefined | null = 'adjara',
  category: SpriteCategory,
  elementType: string,
  state?: string | null,
  subState?: string | null,
  direction?: SpriteDirection8 | string | null,
): string {
  return resolveElementSpritePath({
    principality,
    category,
    elementId: elementType,
    state,
    subState,
    direction,
  });
}

/**
 * Determines the live visual state of a building entity on the map:
 *   - constructing: !completed
 *   - fallow:       completed farm that is depleted
 *   - destroying:   hp <= 15% of maxHp
 *   - damaged:      hp <= 55% of maxHp
 *   - working:      actively training units, researching tech, upgrading, or reseeding
 *   - active:       default operational state
 */
export function resolveBuildingSpriteState(
  ent: Pick<
    EntityInstance,
    | 'completed'
    | 'moduleId'
    | 'hp'
    | 'maxHp'
    | 'level'
    | 'gateOpen'
    | 'farmDepleted'
    | 'reseeding'
    | 'sowing'
    | 'upgrading'
    | 'researching'
    | 'trainingQueue'
  >,
): BuildingSpriteState {
  if (!ent.completed) return 'constructing';
  if (ent.moduleId === 'watchtower') {
    return (ent.level || 1) >= 2 ? 'working' : 'active';
  }
  if (ent.moduleId === 'gate' || ent.moduleId === 'wood_gate') {
    return ent.gateOpen ? 'working' : 'active';
  }
  if (ent.moduleId === 'farm' && ent.farmDepleted && !ent.reseeding && !ent.sowing) {
    return 'fallow';
  }
  const hpRatio = ent.hp / Math.max(1, ent.maxHp);
  if (hpRatio <= 0.15) return 'destroying';
  if (hpRatio <= 0.55) return 'damaged';
  if (
    (ent.trainingQueue && ent.trainingQueue.length > 0) ||
    ent.researching != null ||
    ent.upgrading != null ||
    ent.reseeding != null ||
    ent.sowing != null
  ) {
    return 'working';
  }
  return 'active';
}

/**
 * Determines the live primary state of a unit entity on the map:
 *   - death:  hp <= 0
 *   - attack: targeting a hostile entity or attackCooldown > 0
 *   - work:   building, repairing, or gathering resources/farms
 *   - walk:   moving toward a tile or dropoff target
 *   - idle:   standing ready
 */
export function resolveUnitSpriteState(
  ent: Pick<
    EntityInstance,
    | 'hp'
    | 'targetEntityId'
    | 'attackCooldown'
    | 'buildTargetId'
    | 'buildBridgeTargetId'
    | 'buildRoadTargetId'
    | 'repairTargetId'
    | 'gatherTile'
    | 'gatherFarmId'
    | 'sowFarmTargetId'
    | 'targetX'
    | 'targetY'
    | 'dropoffTargetId'
  >,
): UnitSpriteState {
  if (ent.hp <= 0) return 'death';
  if (ent.targetEntityId != null || (ent.attackCooldown ?? 0) > 0) {
    return 'attack';
  }
  if (
    ent.buildTargetId != null ||
    ent.buildBridgeTargetId != null ||
    ent.buildRoadTargetId != null ||
    ent.repairTargetId != null ||
    ent.gatherTile != null ||
    ent.gatherFarmId != null ||
    ent.sowFarmTargetId != null
  ) {
    return 'work';
  }
  if (
    ent.targetX != null ||
    ent.targetY != null ||
    ent.dropoffTargetId != null
  ) {
    return 'walk';
  }
  return 'idle';
}

/**
 * Determines the specific action sub-state of a unit:
 *   - When state === 'work' (worker):
 *     • buildTargetId / buildBridgeTargetId != null -> 'build'
 *     • repairTargetId != null -> 'repair'
 *     • sowFarmTargetId != null -> 'seed'
 *     • gatherFarmId != null   -> 'seed' (if farm is reseeding) or 'harvest'
 *     • gatherTile != null     -> 'mine_stone' (if quarry) or 'chop_wood' (if forest)
 *   - When state === 'attack':
 *     • spearman        -> 'spear_thrust'
 *     • archer          -> 'bow_shot'
 *     • crossbowman     -> 'crossbow_shot'
 *     • cavalry/heavy   -> 'cavalry_charge'
 *     • swordsman/other -> 'melee_slash'
 */
export function resolveUnitActionSubState(
  ent: Pick<
    EntityInstance,
    | 'moduleId'
    | 'hp'
    | 'targetEntityId'
    | 'attackCooldown'
    | 'buildTargetId'
    | 'buildBridgeTargetId'
    | 'buildRoadTargetId'
    | 'repairTargetId'
    | 'gatherTile'
    | 'gatherFarmId'
    | 'sowFarmTargetId'
    | 'targetX'
    | 'targetY'
    | 'dropoffTargetId'
  >,
  context?: {
    gatherTileTerrain?: TerrainType | null;
    targetFarmReseeding?: boolean;
  },
): UnitActionSubState | null {
  const primary = resolveUnitSpriteState(ent);

  if (primary === 'work') {
    if (
      ent.buildTargetId != null ||
      ent.buildBridgeTargetId != null ||
      ent.buildRoadTargetId != null
    ) {
      return 'build';
    }
    if (ent.repairTargetId != null) return 'repair';
    if (ent.sowFarmTargetId != null) return 'seed';
    if (ent.gatherFarmId != null) {
      return context?.targetFarmReseeding ? 'seed' : 'harvest';
    }
    if (ent.gatherTile != null) {
      if (context?.gatherTileTerrain === 'quarry') return 'mine_stone';
      return 'chop_wood';
    }
    return 'chop_wood';
  }

  if (primary === 'attack') {
    if (ent.moduleId === 'spearman') return 'spear_thrust';
    if (ent.moduleId === 'archer' || ent.moduleId === 'kipchak_horse_archer') return 'bow_shot';
    if (ent.moduleId === 'crossbowman') return 'crossbow_shot';
    if (
      ent.moduleId === 'cannon' ||
      ent.moduleId === 'multi_barrel_organ' ||
      ent.moduleId === 'siege_bombard'
    ) {
      return 'cannon_fire';
    }
    if (
      ent.moduleId === 'cavalry' ||
      ent.moduleId === 'heavy_cavalry' ||
      ent.moduleId === 'monaspa_cavalry'
    ) {
      return 'cavalry_charge';
    }
    return 'melee_slash';
  }

  return null;
}

/**
 * Computes the 8-way isometric screen compass direction ('n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'nw')
 * from an entity's current tile (x, y) toward its active destination or target tile.
 * Defaults to 's' (front-facing) when stationary with no target.
 */
export function resolveEntityDirection8(
  ent: Pick<EntityInstance, 'x' | 'y' | 'targetX' | 'targetY' | 'gatherTile'>,
  targetPosition?: { x: number; y: number } | null,
): SpriteDirection8 {
  const tx =
    targetPosition?.x ?? ent.targetX ?? ent.gatherTile?.x ?? null;
  const ty =
    targetPosition?.y ?? ent.targetY ?? ent.gatherTile?.y ?? null;

  if (tx == null || ty == null) return 's';

  const gx = tx - ent.x;
  const gy = ty - ent.y;
  if (Math.hypot(gx, gy) < 0.04) return 's';

  // Convert grid delta (gx, gy) into 2.5D isometric screen space vector (sx, sy)
  // where +sx is screen-right (East) and +sy is screen-down (South/Front)
  const sx = gx - gy;
  const sy = (gx + gy) * 0.5;

  // Angle in degrees where 0° = East (+sx), 90° = South (+sy), -90° = North (-sy), ±180° = West (-sx)
  const deg = (Math.atan2(sy, sx) * 180) / Math.PI;

  if (deg >= -22.5 && deg < 22.5) return 'e';
  if (deg >= 22.5 && deg < 67.5) return 'se';
  if (deg >= 67.5 && deg < 112.5) return 's';
  if (deg >= 112.5 && deg < 157.5) return 'sw';
  if (deg >= 157.5 || deg < -157.5) return 'w';
  if (deg >= -157.5 && deg < -112.5) return 'nw';
  if (deg >= -112.5 && deg < -67.5) return 'n';
  return 'ne';
}

/**
 * Determines the visual state of a resource node based on remaining reserve vs max reserve.
 */
export function resolveResourceSpriteState(
  remaining: number,
  maxReserve: number,
): ResourceSpriteState {
  if (remaining <= 0) return 'depleted';
  if (remaining / Math.max(1, maxReserve) <= 0.5) return 'partial';
  return 'full';
}

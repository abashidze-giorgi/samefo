import type {
  GameParameters,
  GlobalRegionId,
  MapGenerationConfig,
  TerrainType,
} from '../types.ts';
import { getRegionById } from './georgiaGlobalMap.ts';
import { resolveHierarchyContextForSector } from './georgiaHierarchy.ts';

export function tileKey(x: number, y: number): string {
  return `${x},${y}`;
}

export function isOreDepositTerrain(t: TerrainType | string): boolean {
  return (
    t === 'gold_deposit' ||
    t === 'coal_deposit' ||
    t === 'iron_deposit' ||
    t === 'deposit'
  );
}

export function isDepletableTerrain(t: TerrainType | string): boolean {
  return t === 'forest' || t === 'quarry';
}

export function isRoadTerrain(t: TerrainType | string): boolean {
  return t === 'road_dirt' || t === 'road_cobble' || t === 'road_royal';
}

export function isRiverTerrain(t: TerrainType | string): boolean {
  return t === 'river';
}

export function isBridgeTerrain(t: TerrainType | string): boolean {
  return t === 'bridge';
}

export function isMountainTerrain(t: TerrainType | string): boolean {
  return t === 'mountain';
}

/**
 * Unified terrain passability predicate used by pathfinding, movement clamping,
 * woodcutting edge resolution, and HUD tooltips.
 * - Rivers and Mountains are always impassable.
 * - Forest defaults to impassable unless `params.terrain.forest.passable === true`.
 */
export function isTerrainImpassable(
  t: TerrainType,
  params?: GameParameters,
): boolean {
  if (t === 'river' || t === 'mountain') return true;
  if (t === 'bridge') return false;
  const info = params?.terrain?.[t];
  if (t === 'forest') {
    if (info && typeof info.passable === 'boolean') {
      return !info.passable;
    }
    return true;
  }
  if (info && info.passable === false) return true;
  if (info && info.speedModifierPercent <= -100) return true;
  return false;
}

export function getRoadTier(t: TerrainType | string): 0 | 1 | 2 | 3 {
  if (t === 'road_dirt') return 1;
  if (t === 'road_cobble') return 2;
  if (t === 'road_royal') return 3;
  return 0;
}

export function normalizeTerrainType(t: string | undefined): TerrainType {
  if (
    t === 'plain' ||
    t === 'hill' ||
    t === 'mountain' ||
    t === 'forest' ||
    t === 'quarry' ||
    t === 'gold_deposit' ||
    t === 'coal_deposit' ||
    t === 'iron_deposit' ||
    t === 'road_dirt' ||
    t === 'road_cobble' ||
    t === 'road_royal' ||
    t === 'river' ||
    t === 'bridge'
  ) {
    return t;
  }
  if (t === 'deposit') {
    return 'iron_deposit';
  }
  return 'plain';
}

export const CODE_TO_TERRAIN: TerrainType[] = [
  'plain',
  'forest',
  'hill',
  'quarry',
  'gold_deposit',
  'coal_deposit',
  'iron_deposit',
  'road_dirt',
  'road_cobble',
  'road_royal',
  'river',
  'bridge',
  'mountain',
];

export const TERRAIN_TO_CODE: Record<TerrainType, number> = {
  plain: 0,
  forest: 1,
  hill: 2,
  quarry: 3,
  gold_deposit: 4,
  coal_deposit: 5,
  iron_deposit: 6,
  road_dirt: 7,
  road_cobble: 8,
  road_royal: 9,
  river: 10,
  bridge: 11,
  mountain: 12,
};

export function hash2D(ix: number, iy: number, seed: number): number {
  let n =
    Math.imul(ix, 374761393) +
    Math.imul(iy, 668265263) +
    Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}

export function sampleValueNoise2D(
  x: number,
  y: number,
  scale: number,
  seed: number,
): number {
  const fx = x / scale;
  const fy = y / scale;
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  const tx = smoothstep(fx - ix);
  const ty = smoothstep(fy - iy);

  const v00 = hash2D(ix, iy, seed);
  const v10 = hash2D(ix + 1, iy, seed);
  const v01 = hash2D(ix, iy + 1, seed);
  const v11 = hash2D(ix + 1, iy + 1, seed);

  const top = v00 + (v10 - v00) * tx;
  const bot = v01 + (v11 - v01) * tx;
  return top + (bot - top) * ty;
}

/** Deterministic Mulberry32 PRNG */
function createRng(seed: number): () => number {
  let a = (seed >>> 0) || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randInt(rng: () => number, min: number, max: number): number {
  const lo = Math.min(min, max);
  const hi = Math.max(min, max);
  return Math.floor(lo + rng() * (hi - lo + 1));
}

export const DEFAULT_MAP_GENERATION: MapGenerationConfig = {
  seed: 1980,
  starterClearingRadius: 10,
  forestClusters: { minCount: 30, maxCount: 50, minSize: 30, maxSize: 120 },
  quarryClusters: { minCount: 20, maxCount: 50, minSize: 20, maxSize: 50 },
  hillClusters: { minCount: 14, maxCount: 24, minSize: 12, maxSize: 32 },
  mountainClusters: { minCount: 7, maxCount: 13, minSize: 10, maxSize: 24 },
  goldDeposits: { minCount: 4, maxCount: 7 },
  ironDeposits: { minCount: 5, maxCount: 9 },
  coalDeposits: { minCount: 5, maxCount: 9 },
  tileReserves: {
    woodMin: 2000,
    woodMax: 5000,
    stoneMin: 2000,
    stoneMax: 5000,
  },
  farmEconomy: {
    initialFoodReserve: 3000,
    reseedWoodCost: 100,
    sowTimeSec: 30,
    reseedTimeSec: 60,
    farmRetryIntervalSec: 5,
  },
};

import {
  rasterizeSlotContinuousBase,
  sampleContinuousBiomeTile,
} from './continuousWorld.ts';

interface CachedTerrainGrid {
  sig: string;
  width: number;
  height: number;
  grid: Uint8Array;
  preBuiltRoadMask: Uint8Array;
  spawnCenter: { x: number; y: number };
  raidEntryPoint: { x: number; y: number };
}

const gridCache = new Map<string, CachedTerrainGrid>();
const MAX_CACHED_GRIDS = 24;

let hotEntry: CachedTerrainGrid | null = null;
let hotWidth = -1;
let hotHeight = -1;
let hotSeed = -1;
let hotCfgRef: MapGenerationConfig | undefined = undefined;
let hotRegionId: GlobalRegionId | undefined = undefined;
let hotSectorId: string | undefined = undefined;

function hashStringDeterministic(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function buildGenSignature(
  width: number,
  height: number,
  seed: number,
  gen: MapGenerationConfig,
  regionId?: GlobalRegionId,
  sectorId?: string,
): string {
  return [
    'v7',
    width,
    height,
    seed,
    regionId ?? 'adjara',
    sectorId ?? '',
    gen.starterClearingRadius,
    gen.forestClusters.minCount,
    gen.forestClusters.maxCount,
    gen.forestClusters.minSize,
    gen.forestClusters.maxSize,
    gen.quarryClusters.minCount,
    gen.quarryClusters.maxCount,
    gen.quarryClusters.minSize,
    gen.quarryClusters.maxSize,
    gen.hillClusters.minCount,
    gen.hillClusters.maxCount,
    gen.hillClusters.minSize,
    gen.hillClusters.maxSize,
    gen.mountainClusters?.minCount ?? DEFAULT_MAP_GENERATION.mountainClusters.minCount,
    gen.mountainClusters?.maxCount ?? DEFAULT_MAP_GENERATION.mountainClusters.maxCount,
    gen.mountainClusters?.minSize ?? DEFAULT_MAP_GENERATION.mountainClusters.minSize,
    gen.mountainClusters?.maxSize ?? DEFAULT_MAP_GENERATION.mountainClusters.maxSize,
    gen.goldDeposits.minCount,
    gen.goldDeposits.maxCount,
    gen.ironDeposits.minCount,
    gen.ironDeposits.maxCount,
    gen.coalDeposits.minCount,
    gen.coalDeposits.maxCount,
  ].join('|');
}

function isOreCode(c: number): boolean {
  return (
    c === TERRAIN_TO_CODE.gold_deposit ||
    c === TERRAIN_TO_CODE.coal_deposit ||
    c === TERRAIN_TO_CODE.iron_deposit
  );
}

function buildOrGetCachedEntry(
  width: number,
  height: number,
  seed?: number,
  genConfig?: MapGenerationConfig,
  regionId?: GlobalRegionId,
  sectorId?: string,
): CachedTerrainGrid {
  const cfg = genConfig ?? DEFAULT_MAP_GENERATION;
  const effectiveSeed = seed ?? cfg.seed ?? 1011;
  if (
    hotEntry !== null &&
    width === hotWidth &&
    height === hotHeight &&
    effectiveSeed === hotSeed &&
    cfg === hotCfgRef &&
    regionId === hotRegionId &&
    sectorId === hotSectorId
  ) {
    return hotEntry;
  }
  const sig = buildGenSignature(width, height, effectiveSeed, cfg, regionId, sectorId);
  const existing = gridCache.get(sig);
  if (existing) {
    hotEntry = existing;
    hotWidth = width;
    hotHeight = height;
    hotSeed = effectiveSeed;
    hotCfgRef = cfg;
    hotRegionId = regionId;
    hotSectorId = sectorId;
    return existing;
  }

  const grid = new Uint8Array(width * height); // Step 2 baseline: 0 = plain (grass)
  const preBuiltRoadMask = new Uint8Array(width * height);
  const hCtx = resolveHierarchyContextForSector(sectorId);
  const sectorHash = hashStringDeterministic(sectorId ?? `${regionId ?? 'adjara'}_${effectiveSeed}`);
  const rng = createRng((effectiveSeed ^ sectorHash) >>> 0);
  const region = getRegionById(regionId ?? hCtx.region.id);
  const bias = region.biomeBias;

  const setTile = (x: number, y: number, code: number) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    grid[y * width + x] = code;
  };

  const getTile = (x: number, y: number): number => {
    if (x < 0 || y < 0 || x >= width || y >= height) return 0;
    return grid[y * width + x];
  };

  // Continuous 10x10 Georgian river & hierarchical road geometry clipped cleanly to this slot
  const continuous = rasterizeSlotContinuousBase({
    villageId: hCtx.village.id,
    slotIndex: hCtx.slotIndex,
    slotW: width,
    slotH: height,
  });

  // ---------------------------------------------------------------------------
  // STEP 1: Rivers FIRST (2 to 10 tiles wide, smooth curves along Georgia rivers)
  // STEP 2: Everything else is covered with meadow grass (grid initializes to 0 = plain)
  // ---------------------------------------------------------------------------
  const riverTiles = continuous.riverMask;
  for (let i = 0; i < width * height; i++) {
    if (riverTiles[i] === 1) {
      grid[i] = TERRAIN_TO_CODE.river;
    }
  }

  // ---------------------------------------------------------------------------
  // STEP 3: Remaining Landscape Features (Hills, Mountains, Forests, Quarries, Ores)
  //   - First apply seamless continuous 10x10 village macro-biome (hills, forests, peaks)
  //     respecting rivers and river banks so adjacent slots continue naturally.
  // ---------------------------------------------------------------------------
  const slotCol = hCtx.slotIndex % 10;
  const slotRow = Math.floor(hCtx.slotIndex / 10);
  const macroSeed = hCtx.village.defaultSeed || effectiveSeed;
  const macroOx = slotCol * width;
  const macroOy = slotRow * height;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      if (riverTiles[idx] === 1) continue;
      const macro = sampleContinuousBiomeTile(macroOx + x, macroOy + y, macroSeed, {
        forestBias: bias.forestBias,
        hillBias: bias.hillBias,
      });
      if (macro === 'plain') continue;
      if (macro === 'mountain') {
        let nearRiver = false;
        for (let wy = -1; wy <= 1 && !nearRiver; wy++) {
          for (let wx = -1; wx <= 1; wx++) {
            const nx = x + wx;
            const ny = y + wy;
            if (nx >= 0 && ny >= 0 && nx < width && ny < height) {
              if (riverTiles[ny * width + nx] === 1) {
                nearRiver = true;
                break;
              }
            }
          }
        }
        if (nearRiver) {
          grid[idx] = TERRAIN_TO_CODE.hill;
        } else {
          grid[idx] = TERRAIN_TO_CODE.mountain;
        }
      } else if (macro === 'forest') {
        grid[idx] = TERRAIN_TO_CODE.forest;
      } else if (macro === 'hill') {
        grid[idx] = TERRAIN_TO_CODE.hill;
      }
    }
  }
  const growCluster = (
    startX: number,
    startY: number,
    targetSize: number,
    code: number,
    avoidNonPlain: boolean,
  ) => {
    const frontier: Array<[number, number]> = [[startX, startY]];
    const visited = new Set<string>([`${startX},${startY}`]);
    let placed = 0;

    while (frontier.length > 0 && placed < targetSize) {
      const idx = Math.floor(rng() * frontier.length);
      const [cx, cy] = frontier.splice(idx, 1)[0];
      if (cx < 2 || cy < 2 || cx >= width - 2 || cy >= height - 2) continue;
      const cellIdx = cy * width + cx;
      if (riverTiles[cellIdx] === 1) continue;
      const cur = getTile(cx, cy);
      if (cur === TERRAIN_TO_CODE.river) continue;
      if (avoidNonPlain && cur !== 0) continue;

      setTile(cx, cy, code);
      placed++;

      const dirs: Array<[number, number]> = [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ];
      for (const [dx, dy] of dirs) {
        const nx = cx + dx;
        const ny = cy + dy;
        const k = `${nx},${ny}`;
        if (!visited.has(k) && rng() < 0.78) {
          visited.add(k);
          frontier.push([nx, ny]);
        }
      }
    }
  };

  const place2x2Deposit = (px: number, py: number, code: number): boolean => {
    if (px < 3 || py < 3 || px >= width - 4 || py >= height - 4) return false;
    for (let dy = -1; dy <= 2; dy++) {
      for (let dx = -1; dx <= 2; dx++) {
        const cx = px + dx;
        const cy = py + dy;
        const cIdx = cy * width + cx;
        if (riverTiles[cIdx] === 1) return false;
        const existingCode = getTile(cx, cy);
        if (dx >= 0 && dx <= 1 && dy >= 0 && dy <= 1) {
          if (existingCode >= 3) return false;
        } else if (isOreCode(existingCode)) {
          return false;
        }
      }
    }
    setTile(px, py, code);
    setTile(px + 1, py, code);
    setTile(px, py + 1, code);
    setTile(px + 1, py + 1, code);
    return true;
  };

  const areaScale = Math.max(0.25, Math.min(8.0, (width * height) / (128 * 128)));
  const scaledCount = (minC: number, maxC: number, biomeMult: number): number => {
    const raw = randInt(rng, minC, maxC);
    return Math.max(1, Math.round(raw * biomeMult * areaScale));
  };

  // 3.1 Hills
  const hillCount = scaledCount(
    cfg.hillClusters.minCount,
    cfg.hillClusters.maxCount,
    bias.hillBias,
  );
  for (let i = 0; i < hillCount; i++) {
    const cx = randInt(rng, 4, width - 5);
    const cy = randInt(rng, 4, height - 5);
    const sz = randInt(rng, cfg.hillClusters.minSize, cfg.hillClusters.maxSize);
    growCluster(cx, cy, sz, TERRAIN_TO_CODE.hill, false);
  }

  // 3.2 Rocky Limestone Mountain Ridges (kept 1 tile clear of rivers so tall cliff sprites don't overlap water)
  const mtnCfg = cfg.mountainClusters ?? DEFAULT_MAP_GENERATION.mountainClusters;
  const growMountainRidge = (startX: number, startY: number, targetSize: number) => {
    const axis = rng() < 0.5 ? 0 : 1;
    const frontier: Array<[number, number]> = [[startX, startY]];
    const visited = new Set<string>([`${startX},${startY}`]);
    let placed = 0;

    while (frontier.length > 0 && placed < targetSize) {
      const idx = Math.floor(rng() * frontier.length);
      const [cx, cy] = frontier.splice(idx, 1)[0];
      if (cx < 3 || cy < 3 || cx >= width - 3 || cy >= height - 3) continue;
      if (riverTiles[cy * width + cx] === 1) continue;

      let nearRiver = false;
      for (let wy = -1; wy <= 1 && !nearRiver; wy++) {
        for (let wx = -1; wx <= 1; wx++) {
          if (riverTiles[(cy + wy) * width + (cx + wx)] === 1) {
            nearRiver = true;
            break;
          }
        }
      }
      if (nearRiver) continue;

      setTile(cx, cy, TERRAIN_TO_CODE.mountain);
      placed++;

      const dirs: Array<[number, number, number]> =
        axis === 0
          ? [
              [1, 0, 0.88],
              [-1, 0, 0.88],
              [0, 1, 0.62],
              [0, -1, 0.62],
            ]
          : [
              [0, 1, 0.88],
              [0, -1, 0.88],
              [1, 0, 0.62],
              [-1, 0, 0.62],
            ];
      for (const [dx, dy, prob] of dirs) {
        const nx = cx + dx;
        const ny = cy + dy;
        const k = `${nx},${ny}`;
        if (!visited.has(k) && rng() < prob) {
          visited.add(k);
          frontier.push([nx, ny]);
        }
      }
    }
  };

  if (mtnCfg.maxCount > 0 && mtnCfg.maxSize > 0) {
    const mountainCount = scaledCount(
      mtnCfg.minCount,
      mtnCfg.maxCount,
      bias.hillBias,
    );
    for (let i = 0; i < mountainCount; i++) {
      const cx = randInt(rng, 6, width - 7);
      const cy = randInt(rng, 6, height - 7);
      const sz = randInt(rng, mtnCfg.minSize, mtnCfg.maxSize);
      growMountainRidge(cx, cy, sz);
    }
  }

  // 3.3 Forests
  const forestCount = scaledCount(
    cfg.forestClusters.minCount,
    cfg.forestClusters.maxCount,
    bias.forestBias,
  );
  for (let i = 0; i < forestCount; i++) {
    const cx = randInt(rng, 3, width - 4);
    const cy = randInt(rng, 3, height - 4);
    const sz = randInt(rng, cfg.forestClusters.minSize, cfg.forestClusters.maxSize);
    growCluster(cx, cy, sz, TERRAIN_TO_CODE.forest, true);
  }

  // 3.4 Stone Quarries
  const quarryCount = scaledCount(
    cfg.quarryClusters.minCount,
    cfg.quarryClusters.maxCount,
    bias.quarryBias,
  );
  for (let i = 0; i < quarryCount; i++) {
    const cx = randInt(rng, 4, width - 5);
    const cy = randInt(rng, 4, height - 5);
    const sz = randInt(rng, cfg.quarryClusters.minSize, cfg.quarryClusters.maxSize);
    growCluster(cx, cy, sz, TERRAIN_TO_CODE.quarry, true);
  }

  // 3.5 Ore Deposits (strictly 2x2)
  const placeOreGroup = (minC: number, maxC: number, code: number) => {
    const target = Math.max(2, scaledCount(minC, maxC, bias.oreBias));
    let placed = 0;
    for (let attempt = 0; attempt < target * 32 && placed < target; attempt++) {
      const px = randInt(rng, 5, width - 7);
      const py = randInt(rng, 5, height - 7);
      if (place2x2Deposit(px, py, code)) {
        placed++;
      }
    }
  };
  placeOreGroup(cfg.goldDeposits.minCount, cfg.goldDeposits.maxCount, TERRAIN_TO_CODE.gold_deposit);
  placeOreGroup(cfg.ironDeposits.minCount, cfg.ironDeposits.maxCount, TERRAIN_TO_CODE.iron_deposit);
  placeOreGroup(cfg.coalDeposits.minCount, cfg.coalDeposits.maxCount, TERRAIN_TO_CODE.coal_deposit);

  // ---------------------------------------------------------------------------
  // STEP 4: Roads & Initially Wooden Bridges LAST
  //   - Wherever ANY road passes, erase any landscape feature underneath (stone, trees, mountains, ores).
  //   - If a road meets a river, place a bridge (all initial bridges start wooden).
  //   - Village roads = 1 tile wide (road_dirt), Bridges = 1 tile wide.
  //   - Central roads (12 regions -> municipalities -> between villages) = 2 tiles wide (road_cobble), Bridges = 2 tiles wide.
  // ---------------------------------------------------------------------------
  const clearClippedOreCluster = (rx: number, ry: number, oreCode: number) => {
    const stack: Array<[number, number]> = [[rx, ry]];
    while (stack.length > 0) {
      const [cx, cy] = stack.pop()!;
      if (cx < 0 || cy < 0 || cx >= width || cy >= height) continue;
      if (getTile(cx, cy) !== oreCode) continue;
      setTile(cx, cy, TERRAIN_TO_CODE.plain);
      stack.push([cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]);
    }
  };

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      const isCentral = continuous.centralRoadMask[idx] === 1;
      const isVillage = continuous.villageRoadMask[idx] === 1;
      if (!isCentral && !isVillage) continue;

      if (riverTiles[idx] === 1) {
        // Road meets river -> wooden bridge (extractInitialBridgesFromGrid reads contiguous bridge widths 1 or 2)
        setTile(x, y, TERRAIN_TO_CODE.bridge);
      } else {
        // Clear any landscape feature underneath (if an ore deposit is intersected, clear all its 2x2 tiles cleanly)
        const existing = getTile(x, y);
        if (isOreCode(existing)) {
          clearClippedOreCluster(x, y, existing);
        }
        setTile(
          x,
          y,
          isCentral ? TERRAIN_TO_CODE.road_cobble : TERRAIN_TO_CODE.road_dirt,
        );
        preBuiltRoadMask[idx] = 1;
      }
    }
  }

  // Guarantee at least 1 each of gold, iron, coal on untouched valid 2x2 land if roads clipped rare ores
  const ensureOreType = (code: number) => {
    let foundCount = 0;
    for (let i = 0; i < grid.length; i++) {
      if (grid[i] === code) foundCount++;
    }
    if (foundCount >= 4) return;
    for (let attempt = 0; attempt < 180; attempt++) {
      const px = randInt(rng, 5, width - 7);
      const py = randInt(rng, 5, height - 7);
      let ok = true;
      for (let dy = -1; dy <= 2 && ok; dy++) {
        for (let dx = -1; dx <= 2; dx++) {
          const tx = px + dx;
          const ty = py + dy;
          const tIdx = ty * width + tx;
          if (
            riverTiles[tIdx] === 1 ||
            continuous.centralRoadMask[tIdx] === 1 ||
            continuous.villageRoadMask[tIdx] === 1
          ) {
            ok = false;
            break;
          }
          const c = getTile(tx, ty);
          if (c !== TERRAIN_TO_CODE.plain && c !== TERRAIN_TO_CODE.hill) {
            ok = false;
            break;
          }
        }
      }
      if (ok) {
        setTile(px, py, code);
        setTile(px + 1, py, code);
        setTile(px, py + 1, code);
        setTile(px + 1, py + 1, code);
        return;
      }
    }
  };
  ensureOreType(TERRAIN_TO_CODE.coal_deposit);
  ensureOreType(TERRAIN_TO_CODE.iron_deposit);
  ensureOreType(TERRAIN_TO_CODE.gold_deposit);

  // ---------------------------------------------------------------------------
  // STEP 5 & 6: Random Player Spawn & Raid Entry strictly on open Meadow ('plain')
  // ---------------------------------------------------------------------------
  const isPurePlainNeighborhood = (cx: number, cy: number, r: number): boolean => {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const tx = cx + dx;
        const ty = cy + dy;
        if (tx < 2 || ty < 2 || tx >= width - 2 || ty >= height - 2) return false;
        if (getTile(tx, ty) !== TERRAIN_TO_CODE.plain) return false;
      }
    }
    return true;
  };

  let spawnCenter: { x: number; y: number } | null = null;
  const marginX = Math.max(8, Math.min(36, Math.floor(width * 0.14)));
  const marginY = Math.max(8, Math.min(36, Math.floor(height * 0.14)));

  // Randomized meadow search across the whole sector (not fixed corner!)
  for (let attempt = 0; attempt < 420; attempt++) {
    const cx = randInt(rng, marginX, Math.max(marginX, width - marginX - 1));
    const cy = randInt(rng, marginY, Math.max(marginY, height - marginY - 1));
    if (isPurePlainNeighborhood(cx, cy, 3)) {
      spawnCenter = { x: cx, y: cy };
      break;
    }
  }
  if (!spawnCenter) {
    for (let attempt = 0; attempt < 420; attempt++) {
      const cx = randInt(rng, 4, Math.max(4, width - 5));
      const cy = randInt(rng, 4, Math.max(4, height - 5));
      if (isPurePlainNeighborhood(cx, cy, 1)) {
        spawnCenter = { x: cx, y: cy };
        break;
      }
    }
  }
  if (!spawnCenter) {
    outer: for (let y = 3; y < height - 3; y++) {
      for (let x = 3; x < width - 3; x++) {
        if (getTile(x, y) === TERRAIN_TO_CODE.plain) {
          spawnCenter = { x, y };
          break outer;
        }
      }
    }
  }
  if (!spawnCenter) {
    spawnCenter = { x: Math.floor(width * 0.5), y: Math.floor(height * 0.5) };
  }

  let raidEntryPoint: { x: number; y: number } | null = null;
  const minRaidDist = Math.max(12, Math.floor(Math.min(width, height) * 0.38));
  for (let attempt = 0; attempt < 360; attempt++) {
    const cx = randInt(rng, 5, Math.max(5, width - 6));
    const cy = randInt(rng, 5, Math.max(5, height - 6));
    if (Math.hypot(cx - spawnCenter.x, cy - spawnCenter.y) < minRaidDist) continue;
    if (isPurePlainNeighborhood(cx, cy, 2)) {
      raidEntryPoint = { x: cx, y: cy };
      break;
    }
  }
  if (!raidEntryPoint) {
    let bestDist = -1;
    for (let y = 4; y < height - 4; y += 2) {
      for (let x = 4; x < width - 4; x += 2) {
        if (getTile(x, y) !== TERRAIN_TO_CODE.plain) continue;
        const d = Math.hypot(x - spawnCenter.x, y - spawnCenter.y);
        if (d > bestDist) {
          bestDist = d;
          raidEntryPoint = { x, y };
        }
      }
    }
  }
  if (!raidEntryPoint) {
    raidEntryPoint = {
      x: Math.max(4, width - spawnCenter.x - 1),
      y: Math.max(4, height - spawnCenter.y - 1),
    };
  }

  const entry: CachedTerrainGrid = {
    sig,
    width,
    height,
    grid,
    preBuiltRoadMask,
    spawnCenter,
    raidEntryPoint,
  };
  if (gridCache.size >= MAX_CACHED_GRIDS) {
    const oldestKey = gridCache.keys().next().value;
    if (oldestKey) gridCache.delete(oldestKey);
  }
  gridCache.set(sig, entry);
  hotEntry = entry;
  hotWidth = width;
  hotHeight = height;
  hotSeed = effectiveSeed;
  hotCfgRef = cfg;
  hotRegionId = regionId;
  hotSectorId = sectorId;
  return entry;
}

export function getSpawnCenter(
  width: number,
  height: number,
  seed?: number,
  genConfig?: MapGenerationConfig,
  regionId?: GlobalRegionId,
  sectorId?: string,
): { x: number; y: number } {
  return buildOrGetCachedEntry(width, height, seed, genConfig, regionId, sectorId).spawnCenter;
}

export function getRaidEntryPoint(
  width: number,
  height: number,
  seed?: number,
  genConfig?: MapGenerationConfig,
  regionId?: GlobalRegionId,
  sectorId?: string,
): { x: number; y: number } {
  return buildOrGetCachedEntry(width, height, seed, genConfig, regionId, sectorId).raidEntryPoint;
}

export function getBaseTerrainGrid(
  width: number,
  height: number,
  seed?: number,
  genConfig?: MapGenerationConfig,
  regionId?: GlobalRegionId,
  sectorId?: string,
): Uint8Array {
  return buildOrGetCachedEntry(width, height, seed, genConfig, regionId, sectorId).grid;
}

export function isPreBuiltRoadTile(
  x: number,
  y: number,
  width: number,
  height: number,
  seed?: number,
  genConfig?: MapGenerationConfig,
  regionId?: GlobalRegionId,
  sectorId?: string,
): boolean {
  if (x < 0 || y < 0 || x >= width || y >= height) return false;
  const entry = buildOrGetCachedEntry(width, height, seed, genConfig, regionId, sectorId);
  return entry.preBuiltRoadMask[y * width + x] === 1;
}

export function getBaseTerrainAt(
  x: number,
  y: number,
  width: number,
  height: number,
  seed?: number,
  genConfig?: MapGenerationConfig,
  regionId?: GlobalRegionId,
  sectorId?: string,
): TerrainType {
  if (x < 0 || y < 0 || x >= width || y >= height) return 'plain';
  const grid = getBaseTerrainGrid(width, height, seed, genConfig, regionId, sectorId);
  const code = grid[y * width + x] ?? 0;
  return CODE_TO_TERRAIN[code] ?? 'plain';
}

export function getEffectiveTerrainFromGrid(
  x: number,
  y: number,
  width: number,
  height: number,
  baseGrid: Uint8Array,
  overrides: Record<string, TerrainType>,
  hasOverrides: boolean,
): TerrainType {
  if (x < 0 || y < 0 || x >= width || y >= height) return 'plain';
  if (hasOverrides) {
    const raw = overrides[`${x},${y}`];
    if (raw !== undefined) {
      return normalizeTerrainType(raw);
    }
  }
  return CODE_TO_TERRAIN[baseGrid[y * width + x] ?? 0] ?? 'plain';
}

export function getEffectiveTerrainAt(
  x: number,
  y: number,
  width: number,
  height: number,
  overrides: Record<string, TerrainType>,
  seed?: number,
  genConfig?: MapGenerationConfig,
  regionId?: GlobalRegionId,
  sectorId?: string,
): TerrainType {
  const key = tileKey(x, y);
  const raw = overrides[key];
  if (raw !== undefined) {
    return normalizeTerrainType(raw);
  }
  return getBaseTerrainAt(x, y, width, height, seed, genConfig, regionId, sectorId);
}

export function getInitialTileReserve(
  x: number,
  y: number,
  terrain: TerrainType,
  seed: number,
  params: GameParameters,
): number {
  const reserves = params.mapGeneration?.tileReserves ?? DEFAULT_MAP_GENERATION.tileReserves;
  const h = hash2D(x, y, (seed || 1011) ^ 0x9e3779b9);
  if (terrain === 'forest') {
    const lo = Math.max(10, Math.min(reserves.woodMin, reserves.woodMax));
    const hi = Math.max(lo, reserves.woodMax);
    return Math.round(lo + h * (hi - lo));
  }
  if (terrain === 'quarry') {
    const lo = Math.max(10, Math.min(reserves.stoneMin, reserves.stoneMax));
    const hi = Math.max(lo, reserves.stoneMax);
    return Math.round(lo + h * (hi - lo));
  }
  return 0;
}

export function getRemainingTileReserve(
  x: number,
  y: number,
  terrain: TerrainType,
  tileReserves: Record<string, number> | undefined,
  seed: number,
  params: GameParameters,
): number {
  if (!isDepletableTerrain(terrain)) return 0;
  const key = tileKey(x, y);
  if (tileReserves && tileReserves[key] !== undefined) {
    return Math.max(0, tileReserves[key]);
  }
  return getInitialTileReserve(x, y, terrain, seed, params);
}

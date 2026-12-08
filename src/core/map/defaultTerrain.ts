import type {
  GameParameters,
  GlobalRegionId,
  MapGenerationConfig,
  TerrainType,
} from '../types.ts';
import { getRegionById } from './georgiaGlobalMap.ts';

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

export function normalizeTerrainType(t: string | undefined): TerrainType {
  if (
    t === 'plain' ||
    t === 'hill' ||
    t === 'forest' ||
    t === 'quarry' ||
    t === 'gold_deposit' ||
    t === 'coal_deposit' ||
    t === 'iron_deposit'
  ) {
    return t;
  }
  if (t === 'deposit') {
    return 'iron_deposit';
  }
  return 'plain';
}

const CODE_TO_TERRAIN: TerrainType[] = [
  'plain',
  'forest',
  'hill',
  'quarry',
  'gold_deposit',
  'coal_deposit',
  'iron_deposit',
];

const TERRAIN_TO_CODE: Record<TerrainType, number> = {
  plain: 0,
  forest: 1,
  hill: 2,
  quarry: 3,
  gold_deposit: 4,
  coal_deposit: 5,
  iron_deposit: 6,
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
  seed: 1011,
  starterClearingRadius: 10,
  forestClusters: { minCount: 24, maxCount: 38, minSize: 12, maxSize: 30 },
  quarryClusters: { minCount: 10, maxCount: 18, minSize: 4, maxSize: 10 },
  hillClusters: { minCount: 14, maxCount: 24, minSize: 12, maxSize: 32 },
  goldDeposits: { minCount: 4, maxCount: 7 },
  ironDeposits: { minCount: 5, maxCount: 9 },
  coalDeposits: { minCount: 5, maxCount: 9 },
  tileReserves: {
    woodMin: 140,
    woodMax: 260,
    stoneMin: 220,
    stoneMax: 420,
  },
  farmEconomy: {
    initialFoodReserve: 600,
    reseedWoodCost: 40,
    reseedTimeSec: 4,
    farmRetryIntervalSec: 5,
  },
};

interface CachedTerrainGrid {
  sig: string;
  width: number;
  height: number;
  grid: Uint8Array;
}

const gridCache = new Map<string, CachedTerrainGrid>();
const MAX_CACHED_GRIDS = 12;

function buildGenSignature(
  width: number,
  height: number,
  seed: number,
  gen: MapGenerationConfig,
  regionId?: GlobalRegionId,
): string {
  return [
    width,
    height,
    seed,
    regionId ?? 'adjara',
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
    gen.goldDeposits.minCount,
    gen.goldDeposits.maxCount,
    gen.ironDeposits.minCount,
    gen.ironDeposits.maxCount,
    gen.coalDeposits.minCount,
    gen.coalDeposits.maxCount,
  ].join('|');
}

export function getSpawnCenter(width: number, height: number): { x: number; y: number } {
  // Primary estate owner spawns in a spacious, scenic clearing near NW-center
  const margin = Math.max(8, Math.min(20, Math.floor(Math.min(width, height) * 0.18)));
  return { x: margin, y: margin };
}

export function getRaidEntryPoint(width: number, height: number): { x: number; y: number } {
  // Attacking raid armies enter near the opposite SE frontier
  const margin = Math.max(6, Math.min(14, Math.floor(Math.min(width, height) * 0.12)));
  return { x: width - margin - 1, y: height - margin - 1 };
}

/**
 * Generates (and caches) a balanced, uncrowded Cossacks-style Georgian estate map
 * using configurable Min-Max cluster counts and sizes.
 * Supports 128x128 (16,384 tiles) in ~1-2ms with O(1) subsequent lookups.
 */
export function getBaseTerrainGrid(
  width: number,
  height: number,
  seed?: number,
  genConfig?: MapGenerationConfig,
  regionId?: GlobalRegionId,
): Uint8Array {
  const cfg = genConfig ?? DEFAULT_MAP_GENERATION;
  const effectiveSeed = seed ?? cfg.seed ?? 1011;
  const sig = buildGenSignature(width, height, effectiveSeed, cfg, regionId);
  const existing = gridCache.get(sig);
  if (existing) {
    return existing.grid;
  }

  const grid = new Uint8Array(width * height); // 0 = plain
  const rng = createRng(effectiveSeed);
  const region = getRegionById(regionId);
  const bias = region.biomeBias;

  const setTile = (x: number, y: number, code: number) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    grid[y * width + x] = code;
  };

  const getTile = (x: number, y: number): number => {
    if (x < 0 || y < 0 || x >= width || y >= height) return 0;
    return grid[y * width + x];
  };

  const spawn = getSpawnCenter(width, height);
  const raidEntry = getRaidEntryPoint(width, height);
  const clearingR = Math.max(5, Math.min(20, Math.round(cfg.starterClearingRadius || 10)));

  const isInProtectedClearing = (x: number, y: number): boolean => {
    if (Math.hypot(x - spawn.x, y - spawn.y) <= clearingR) return true;
    if (Math.hypot(x - raidEntry.x, y - raidEntry.y) <= 7) return true;
    return false;
  };

  // Helper: organic random-walk cluster grower (produces natural groves, hills, quarries)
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
      if (isInProtectedClearing(cx, cy)) continue;
      if (avoidNonPlain && getTile(cx, cy) !== 0) continue;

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

  // Helper: place clean 2x2 ore deposit vein with breathing room around it
  const place2x2Deposit = (px: number, py: number, code: number): boolean => {
    if (px < 3 || py < 3 || px >= width - 4 || py >= height - 4) return false;
    for (let dy = -2; dy <= 3; dy++) {
      for (let dx = -2; dx <= 3; dx++) {
        const cx = px + dx;
        const cy = py + dy;
        if (isInProtectedClearing(cx, cy)) return false;
        const existingCode = getTile(cx, cy);
        if (existingCode >= 3) return false; // keep deposits & quarries separated
      }
    }
    setTile(px, py, code);
    setTile(px + 1, py, code);
    setTile(px, py + 1, code);
    setTile(px + 1, py + 1, code);
    return true;
  };

  // Scale cluster count softly if admin picked a smaller map (e.g., 48x48 vs 128x128)
  const areaScale = Math.max(0.25, Math.min(2.5, (width * height) / (128 * 128)));

  const scaledCount = (minC: number, maxC: number, biomeMult: number): number => {
    const raw = randInt(rng, minC, maxC);
    return Math.max(1, Math.round(raw * biomeMult * Math.sqrt(areaScale)));
  };

  // 1. Hills (smooth scenic elevation)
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

  // 2. Forests (distinct Cossacks-style groves leaving generous sunlit meadows between them)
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

  // 3. Stone Quarries (compact limestone pockets)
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

  // 4. Ore Deposits (scarce strategic 2x2 veins for gold, iron, coal)
  const placeOreGroup = (minC: number, maxC: number, code: number) => {
    const target = scaledCount(minC, maxC, bias.oreBias);
    let placed = 0;
    for (let attempt = 0; attempt < target * 18 && placed < target; attempt++) {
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

  // 5. Guaranteed balanced starter cluster right outside the owner's spawn clearing
  const sx = spawn.x;
  const sy = spawn.y;
  const ring = clearingR + 2;

  // Nearby starter grove (north-east of spawn)
  growCluster(
    Math.min(width - 5, sx + ring),
    Math.max(3, sy - Math.floor(clearingR * 0.45)),
    Math.max(8, Math.min(18, cfg.forestClusters.minSize)),
    TERRAIN_TO_CODE.forest,
    false,
  );
  // Nearby starter quarry (south-west of spawn)
  growCluster(
    Math.max(3, sx - Math.floor(clearingR * 0.45)),
    Math.min(height - 5, sy + ring),
    Math.max(4, Math.min(7, cfg.quarryClusters.minSize)),
    TERRAIN_TO_CODE.quarry,
    false,
  );

  // Guaranteed 1 coal, 1 iron, 1 gold 2x2 vein at comfortable mid-range distance from spawn
  const force2x2 = (px: number, py: number, code: number) => {
    const cx = Math.max(3, Math.min(width - 5, px));
    const cy = Math.max(3, Math.min(height - 5, py));
    setTile(cx, cy, code);
    setTile(cx + 1, cy, code);
    setTile(cx, cy + 1, code);
    setTile(cx + 1, cy + 1, code);
  };
  force2x2(sx + ring + 1, sy + 2, TERRAIN_TO_CODE.coal_deposit);
  force2x2(sx + 3, sy + ring + 1, TERRAIN_TO_CODE.iron_deposit);
  force2x2(sx + ring + 3, sy + ring + 2, TERRAIN_TO_CODE.gold_deposit);

  // Ensure immediate spawn clearing & raid entry clearing stay 100% open flat plain
  for (let y = Math.max(0, sy - clearingR); y <= Math.min(height - 1, sy + clearingR); y++) {
    for (let x = Math.max(0, sx - clearingR); x <= Math.min(width - 1, sx + clearingR); x++) {
      if (Math.hypot(x - sx, y - sy) <= clearingR - 0.5) {
        setTile(x, y, 0);
      }
    }
  }
  for (
    let y = Math.max(0, raidEntry.y - 6);
    y <= Math.min(height - 1, raidEntry.y + 6);
    y++
  ) {
    for (
      let x = Math.max(0, raidEntry.x - 6);
      x <= Math.min(width - 1, raidEntry.x + 6);
      x++
    ) {
      if (Math.hypot(x - raidEntry.x, y - raidEntry.y) <= 5.5) {
        setTile(x, y, 0);
      }
    }
  }

  if (gridCache.size >= MAX_CACHED_GRIDS) {
    const oldestKey = gridCache.keys().next().value;
    if (oldestKey) gridCache.delete(oldestKey);
  }
  gridCache.set(sig, { sig, width, height, grid });
  return grid;
}

export function getBaseTerrainAt(
  x: number,
  y: number,
  width: number,
  height: number,
  seed?: number,
  genConfig?: MapGenerationConfig,
  regionId?: GlobalRegionId,
): TerrainType {
  if (x < 0 || y < 0 || x >= width || y >= height) return 'plain';
  const grid = getBaseTerrainGrid(width, height, seed, genConfig, regionId);
  const code = grid[y * width + x] ?? 0;
  return CODE_TO_TERRAIN[code] ?? 'plain';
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
): TerrainType {
  const key = tileKey(x, y);
  const raw = overrides[key];
  if (raw !== undefined) {
    return normalizeTerrainType(raw);
  }
  return getBaseTerrainAt(x, y, width, height, seed, genConfig, regionId);
}

/**
 * Deterministic initial reserve for a depletable forest or quarry tile,
 * drawn cleanly inside the admin-configured [min..max] range.
 */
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

/**
 * Returns remaining reserve on a tile (checks delta map first, else deterministic initial reserve).
 */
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

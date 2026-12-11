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
  seed: 1011,
  starterClearingRadius: 10,
  forestClusters: { minCount: 24, maxCount: 38, minSize: 12, maxSize: 30 },
  quarryClusters: { minCount: 10, maxCount: 18, minSize: 4, maxSize: 10 },
  hillClusters: { minCount: 14, maxCount: 24, minSize: 12, maxSize: 32 },
  mountainClusters: { minCount: 7, maxCount: 13, minSize: 10, maxSize: 24 },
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
  preBuiltRoadMask: Uint8Array;
}

const gridCache = new Map<string, CachedTerrainGrid>();
const MAX_CACHED_GRIDS = 12;

function hasMajorRiverForLocation(
  regionId?: GlobalRegionId,
  sectorId?: string,
): boolean {
  if (sectorId) {
    const ctx = resolveHierarchyContextForSector(sectorId);
    if (ctx.village) return ctx.village.hasMajorRiver;
  }
  if (!regionId) return false;
  return (
    regionId === 'tbilisi' ||
    regionId === 'shida_kartli' ||
    regionId === 'kvemo_kartli' ||
    regionId === 'samegrelo_zemo_svaneti' ||
    regionId === 'samegrelo' ||
    regionId === 'imereti' ||
    regionId === 'kakheti' ||
    regionId === 'mtskheta_mtianeti'
  );
}

function buildGenSignature(
  width: number,
  height: number,
  seed: number,
  gen: MapGenerationConfig,
  regionId?: GlobalRegionId,
  sectorId?: string,
): string {
  const hasRiver = hasMajorRiverForLocation(regionId, sectorId) ? 'r1' : 'r0';
  return [
    width,
    height,
    seed,
    regionId ?? 'adjara',
    hasRiver,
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

export function getSpawnCenter(width: number, height: number): { x: number; y: number } {
  const margin = Math.max(8, Math.min(20, Math.floor(Math.min(width, height) * 0.18)));
  return { x: margin, y: margin };
}

export function getRaidEntryPoint(width: number, height: number): { x: number; y: number } {
  const margin = Math.max(6, Math.min(14, Math.floor(Math.min(width, height) * 0.12)));
  return { x: width - margin - 1, y: height - margin - 1 };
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
  const sig = buildGenSignature(width, height, effectiveSeed, cfg, regionId, sectorId);
  const existing = gridCache.get(sig);
  if (existing) {
    return existing;
  }

  const grid = new Uint8Array(width * height); // 0 = plain
  const preBuiltRoadMask = new Uint8Array(width * height); // 1 = initial pre-built dirt road
  const rng = createRng(effectiveSeed);
  const region = getRegionById(regionId);
  const bias = region.biomeBias;
  const hasRiver = hasMajorRiverForLocation(regionId, sectorId);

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

  const place2x2Deposit = (px: number, py: number, code: number): boolean => {
    if (px < 3 || py < 3 || px >= width - 4 || py >= height - 4) return false;
    for (let dy = -2; dy <= 3; dy++) {
      for (let dx = -2; dx <= 3; dx++) {
        const cx = px + dx;
        const cy = py + dy;
        if (isInProtectedClearing(cx, cy)) return false;
        const existingCode = getTile(cx, cy);
        if (existingCode >= 3) return false;
      }
    }
    setTile(px, py, code);
    setTile(px + 1, py, code);
    setTile(px, py + 1, code);
    setTile(px + 1, py + 1, code);
    return true;
  };

  const areaScale = Math.max(0.25, Math.min(2.5, (width * height) / (128 * 128)));
  const scaledCount = (minC: number, maxC: number, biomeMult: number): number => {
    const raw = randInt(rng, minC, maxC);
    return Math.max(1, Math.round(raw * biomeMult * Math.sqrt(areaScale)));
  };

  // 1. Hills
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

  // 1.5 Rocky Limestone Mountain Ridges (impassable cliff massifs)
  const mtnCfg = cfg.mountainClusters ?? DEFAULT_MAP_GENERATION.mountainClusters;
  const growMountainRidge = (startX: number, startY: number, targetSize: number) => {
    // Elongated ridge bias along NW-SE or NE-SW axis so cliffs read like dramatic mountain escarpments
    const axis = rng() < 0.5 ? 0 : 1;
    const frontier: Array<[number, number]> = [[startX, startY]];
    const visited = new Set<string>([`${startX},${startY}`]);
    let placed = 0;

    while (frontier.length > 0 && placed < targetSize) {
      const idx = Math.floor(rng() * frontier.length);
      const [cx, cy] = frontier.splice(idx, 1)[0];
      if (cx < 3 || cy < 3 || cx >= width - 3 || cy >= height - 3) continue;
      if (Math.hypot(cx - spawn.x, cy - spawn.y) <= clearingR + 4) continue;
      if (Math.hypot(cx - raidEntry.x, cy - raidEntry.y) <= 9) continue;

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
    // Scenic limestone escarpment framing the starter valley (just outside starter clearing, never blocking roads)
    const scenicMx = Math.min(width - 8, spawn.x + clearingR + 6);
    const scenicMy = Math.max(5, spawn.y - Math.floor(clearingR * 0.6));
    growMountainRidge(
      scenicMx,
      scenicMy,
      Math.max(10, Math.min(18, Math.round((mtnCfg.minSize + mtnCfg.maxSize) * 0.5))),
    );
  }

  // 2. Forests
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

  // 3. Stone Quarries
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

  // 3.5 Major Georgian River (generated BEFORE ore deposits so rivers never slice a 2x2 deposit)
  const riverTiles = new Uint8Array(width * height);
  if (hasRiver && width >= 40 && height >= 40) {
    let prevCenterX = Math.round(width * 0.72);
    for (let y = 0; y < height; y++) {
      const wave = Math.sin(y * 0.085 + (effectiveSeed % 9)) * 4.2;
      const cx = Math.max(
        Math.round(width * 0.16),
        Math.min(Math.round(width * 0.86), Math.round(width * 0.74 - y * 0.44 + wave)),
      );
      const minX = Math.min(prevCenterX, cx) - 1;
      const maxX = Math.max(prevCenterX, cx) + 1;
      for (let x = Math.max(0, minX); x <= Math.min(width - 1, maxX); x++) {
        // Keep river outside immediate spawn & raid clearing
        if (Math.hypot(x - spawn.x, y - spawn.y) > clearingR + 2 && Math.hypot(x - raidEntry.x, y - raidEntry.y) > 7) {
          riverTiles[y * width + x] = 1;
          setTile(x, y, TERRAIN_TO_CODE.river);
        }
      }
      prevCenterX = cx;
    }
  }

  // 4. Ore Deposits (strictly 2x2 = 4 tiles, never touching rivers or other ore deposits)
  const placeOreGroup = (minC: number, maxC: number, code: number) => {
    const target = scaledCount(minC, maxC, bias.oreBias);
    let placed = 0;
    for (let attempt = 0; attempt < target * 24 && placed < target; attempt++) {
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

  // 5. Guaranteed balanced starter cluster right outside owner's spawn clearing
  const sx = spawn.x;
  const sy = spawn.y;
  const ring = clearingR + 2;

  growCluster(
    Math.min(width - 5, sx + ring),
    Math.max(3, sy - Math.floor(clearingR * 0.45)),
    Math.max(8, Math.min(18, cfg.forestClusters.minSize)),
    TERRAIN_TO_CODE.forest,
    true,
  );
  growCluster(
    Math.max(3, sx - Math.floor(clearingR * 0.45)),
    Math.min(height - 5, sy + ring),
    Math.max(4, Math.min(7, cfg.quarryClusters.minSize)),
    TERRAIN_TO_CODE.quarry,
    true,
  );

  const isOreCode = (c: number) =>
    c === TERRAIN_TO_CODE.gold_deposit ||
    c === TERRAIN_TO_CODE.coal_deposit ||
    c === TERRAIN_TO_CODE.iron_deposit;

  const canForce2x2At = (cx: number, cy: number): boolean => {
    if (cx < 3 || cy < 3 || cx >= width - 4 || cy >= height - 4) return false;
    for (let dy = -1; dy <= 2; dy++) {
      for (let dx = -1; dx <= 2; dx++) {
        const cur = getTile(cx + dx, cy + dy);
        if (
          cur === TERRAIN_TO_CODE.river ||
          cur === TERRAIN_TO_CODE.bridge ||
          cur === TERRAIN_TO_CODE.mountain ||
          isOreCode(cur)
        ) {
          return false;
        }
      }
    }
    return true;
  };

  const force2x2 = (px: number, py: number, code: number) => {
    const baseX = Math.max(3, Math.min(width - 5, px));
    const baseY = Math.max(3, Math.min(height - 5, py));
    let chosenX = baseX;
    let chosenY = baseY;
    let found = canForce2x2At(baseX, baseY);
    for (let r = 1; !found && r <= 12; r++) {
      for (let dy = -r; !found && dy <= r; dy++) {
        for (let dx = -r; !found && dx <= r; dx++) {
          if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
          const tx = baseX + dx;
          const ty = baseY + dy;
          if (canForce2x2At(tx, ty)) {
            chosenX = tx;
            chosenY = ty;
            found = true;
          }
        }
      }
    }
    setTile(chosenX, chosenY, code);
    setTile(chosenX + 1, chosenY, code);
    setTile(chosenX, chosenY + 1, code);
    setTile(chosenX + 1, chosenY + 1, code);
  };
  force2x2(sx + ring + 1, sy + 2, TERRAIN_TO_CODE.coal_deposit);
  force2x2(sx + 3, sy + ring + 1, TERRAIN_TO_CODE.iron_deposit);
  force2x2(sx + ring + 3, sy + ring + 2, TERRAIN_TO_CODE.gold_deposit);

  // 7. Pre-Built Initial Narrow Dirt Roads ('road_dirt') + Strategic Bridges across River
  const paintRoadLine = (x0: number, y0: number, x1: number, y1: number) => {
    const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1) * 2;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const px = Math.round(x0 + (x1 - x0) * t);
      const py = Math.round(y0 + (y1 - y0) * t);
      // 2-tile wide road track with slight natural curve
      for (let dy = 0; dy <= 1; dy++) {
        for (let dx = 0; dx <= 1; dx++) {
          const rx = px + dx;
          const ry = py + dy;
          if (rx < 0 || ry < 0 || rx >= width || ry >= height) continue;
          // Preserve inner spawn center so Darbazi & starter houses have unobstructed meadow
          if (Math.hypot(rx - sx, ry - sy) < Math.max(4, clearingR - 3)) continue;
          if (riverTiles[ry * width + rx] === 1) {
            // Convert river intersection + 1-tile neighbors into a crisp 3-tile strategic bridge deck
            for (let by = ry - 1; by <= ry + 1; by++) {
              for (let bx = rx - 1; bx <= rx + 1; bx++) {
                if (bx >= 0 && by >= 0 && bx < width && by < height && riverTiles[by * width + bx] === 1) {
                  setTile(bx, by, TERRAIN_TO_CODE.bridge);
                }
              }
            }
          } else {
            const cur = getTile(rx, ry);
            // Don't overwrite ore deposits or bridges
            if (
              cur !== TERRAIN_TO_CODE.bridge &&
              cur !== TERRAIN_TO_CODE.gold_deposit &&
              cur !== TERRAIN_TO_CODE.iron_deposit &&
              cur !== TERRAIN_TO_CODE.coal_deposit
            ) {
              setTile(rx, ry, TERRAIN_TO_CODE.road_dirt);
              preBuiltRoadMask[ry * width + rx] = 1;
            }
          }
        }
      }
    }
  };

  // Main arterial road skirting right past starter clearing -> crossing center -> raid frontier
  const way1X = Math.min(width - 6, sx + clearingR - 1);
  const way1Y = Math.min(height - 6, sy + clearingR - 1);
  const midX = Math.round(width * 0.52);
  const midY = Math.round(height * 0.52);
  const endX = Math.max(6, raidEntry.x - 4);
  const endY = Math.max(6, raidEntry.y - 4);

  paintRoadLine(0, way1Y, way1X, way1Y);
  paintRoadLine(way1X, way1Y, midX, midY);
  paintRoadLine(midX, midY, endX, endY);
  paintRoadLine(endX, endY, width - 1, endY);

  // Secondary cross-trade road (SW <-> NE)
  paintRoadLine(Math.round(width * 0.18), height - 1, midX, midY);
  paintRoadLine(midX, midY, Math.round(width * 0.86), 0);

  // Clear inner spawn & raid clearings (leaving prebuilt road along outer clearing ring intact)
  for (let y = Math.max(0, sy - (clearingR - 3)); y <= Math.min(height - 1, sy + (clearingR - 3)); y++) {
    for (let x = Math.max(0, sx - (clearingR - 3)); x <= Math.min(width - 1, sx + (clearingR - 3)); x++) {
      if (Math.hypot(x - sx, y - sy) <= clearingR - 3.5) {
        setTile(x, y, 0);
        preBuiltRoadMask[y * width + x] = 0;
      }
    }
  }
  for (let y = Math.max(0, raidEntry.y - 4); y <= Math.min(height - 1, raidEntry.y + 4); y++) {
    for (let x = Math.max(0, raidEntry.x - 4); x <= Math.min(width - 1, raidEntry.x + 4); x++) {
      if (Math.hypot(x - raidEntry.x, y - raidEntry.y) <= 3.8) {
        if (getTile(x, y) !== TERRAIN_TO_CODE.road_dirt && getTile(x, y) !== TERRAIN_TO_CODE.bridge) {
          setTile(x, y, 0);
        }
      }
    }
  }

  const entry: CachedTerrainGrid = { sig, width, height, grid, preBuiltRoadMask };
  if (gridCache.size >= MAX_CACHED_GRIDS) {
    const oldestKey = gridCache.keys().next().value;
    if (oldestKey) gridCache.delete(oldestKey);
  }
  gridCache.set(sig, entry);
  return entry;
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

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
    sowTimeSec: 3,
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
    'v4',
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
  const riverTiles = new Uint8Array(width * height); // 1 = river channel (including beneath bridges)
  const roadCorridorMask = new Uint8Array(width * height); // 1 = road/bridge + protective shoulder
  const riverCorridorMask = new Uint8Array(width * height); // 1 = river/bridge + protective bank margin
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

  const clampX = (x: number) => Math.max(0, Math.min(width - 1, Math.round(x)));
  const clampY = (y: number) => Math.max(0, Math.min(height - 1, Math.round(y)));

  const spawn = getSpawnCenter(width, height);
  const raidEntry = getRaidEntryPoint(width, height);
  const sx = spawn.x;
  const sy = spawn.y;
  const clearingR = Math.max(5, Math.min(20, Math.round(cfg.starterClearingRadius || 10)));

  const isInProtectedClearing = (x: number, y: number): boolean => {
    if (Math.hypot(x - sx, y - sy) <= clearingR) return true;
    if (Math.hypot(x - raidEntry.x, y - raidEntry.y) <= 7) return true;
    return false;
  };

  // ---------------------------------------------------------------------------
  // 1. Major Georgian Mountain River (carved FIRST with smooth natural S-bend)
  // ---------------------------------------------------------------------------
  const riverCenterXAtRow = new Int16Array(height).fill(-1);
  const riverCenterYAtCol = new Int16Array(width).fill(-1);

  if (hasRiver && width >= 40 && height >= 40) {
    const jitter = ((effectiveSeed % 13) - 6) * 0.0035;
    // Control points create an upper N-S reach (clean NW-SE stone bridge)
    // and a lower gentle E-W oxbow bend (clean NE-SW wooden village bridge).
    const ctrl: Array<[number, number]> = [
      [width * (0.74 + jitter), -2],
      [width * (0.65 + jitter), height * 0.24],
      [width * (0.62 + jitter), height * 0.44],
      [width * (0.58 + jitter), height * 0.60],
      [width * (0.37 - jitter), height * 0.67],
      [width * (0.28 - jitter), height + 2],
    ];

    const evalCatmull = (p0: number, p1: number, p2: number, p3: number, t: number) => {
      const t2 = t * t;
      const t3 = t2 * t;
      return (
        0.5 *
        (2 * p1 +
          (-p0 + p2) * t +
          (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
          (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
      );
    };

    const rowSumX = new Float64Array(height);
    const rowCnt = new Uint16Array(height);
    const colSumY = new Float64Array(width);
    const colCnt = new Uint16Array(width);

    const segs = ctrl.length - 1;
    const samplesPerSeg = Math.max(48, Math.round((width + height) * 0.65));
    for (let s = 0; s < segs; s++) {
      const p0 = ctrl[Math.max(0, s - 1)];
      const p1 = ctrl[s];
      const p2 = ctrl[s + 1];
      const p3 = ctrl[Math.min(segs, s + 2)];
      for (let i = 0; i <= samplesPerSeg; i++) {
        const t = i / samplesPerSeg;
        const baseX = evalCatmull(p0[0], p1[0], p2[0], p3[0], t);
        const baseY = evalCatmull(p0[1], p1[1], p2[1], p3[1], t);
        // Gentle organic meander ripple
        const meander = Math.sin((s + t) * 4.4 + (effectiveSeed % 7)) * 1.1;
        const rx = baseX + meander;
        const ry = baseY;

        const ryi = Math.round(ry);
        const rxi = Math.round(rx);
        if (ryi >= 0 && ryi < height) {
          rowSumX[ryi] += rx;
          rowCnt[ryi]++;
        }
        if (rxi >= 0 && rxi < width) {
          colSumY[rxi] += ry;
          colCnt[rxi]++;
        }

        // Paint crisp ~3-tile wide continuous channel disk
        const riverHalfWidth = 1.42;
        const minX = Math.max(0, Math.floor(rx - 2));
        const maxX = Math.min(width - 1, Math.ceil(rx + 2));
        const minY = Math.max(0, Math.floor(ry - 2));
        const maxY = Math.min(height - 1, Math.ceil(ry + 2));
        for (let py = minY; py <= maxY; py++) {
          for (let px = minX; px <= maxX; px++) {
            if (Math.hypot(px - rx, py - ry) <= riverHalfWidth) {
              if (
                Math.hypot(px - sx, py - sy) > clearingR + 4 &&
                Math.hypot(px - raidEntry.x, py - raidEntry.y) > 8
              ) {
                riverTiles[py * width + px] = 1;
                setTile(px, py, TERRAIN_TO_CODE.river);
              }
            }
          }
        }
      }
    }

    for (let y = 0; y < height; y++) {
      if (rowCnt[y] > 0) riverCenterXAtRow[y] = Math.round(rowSumX[y] / rowCnt[y]);
    }
    for (let x = 0; x < width; x++) {
      if (colCnt[x] > 0) riverCenterYAtCol[x] = Math.round(colSumY[x] / colCnt[x]);
    }
  }

  // ---------------------------------------------------------------------------
  // 2. Organic Road Network & Single-Axis Bridges (carved BEFORE resources!)
  //    Rule: NEVER create a crossroads or junction on or near a bridge.
  // ---------------------------------------------------------------------------
  const paintDryRoadSegment = (x0: number, y0: number, x1: number, y1: number) => {
    const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1) * 2;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const px = Math.round(x0 + (x1 - x0) * t);
      const py = Math.round(y0 + (y1 - y0) * t);
      for (let dy = 0; dy <= 1; dy++) {
        for (let dx = 0; dx <= 1; dx++) {
          const rx = px + dx;
          const ry = py + dy;
          if (rx < 0 || ry < 0 || rx >= width || ry >= height) continue;
          if (Math.hypot(rx - sx, ry - sy) < Math.max(4, clearingR - 3)) continue;
          if (riverTiles[ry * width + rx] === 1) continue;
          if (getTile(rx, ry) === TERRAIN_TO_CODE.bridge) continue;
          setTile(rx, ry, TERRAIN_TO_CODE.road_dirt);
          preBuiltRoadMask[ry * width + rx] = 1;
        }
      }
    }
  };

  // Straight single-axis river crossing: road runs cleanly straight across the water
  // along either Grid-X (NW-SE) or Grid-Y (NE-SW) with zero turns or forks near water.
  // Every initial bridge starts as a narrow 1-lane wooden bridge (`w === 0`), preserving
  // the full natural river width and leaving clean adjacent lanes for future 2x/3x widening.
  const paintStraightCrossing = (
    axis: 'grid_x' | 'grid_y',
    fixedCoord: number,
    startCoord: number,
    endCoord: number,
  ) => {
    const lo = Math.min(startCoord, endCoord);
    const hi = Math.max(startCoord, endCoord);
    for (let c = lo; c <= hi; c++) {
      for (let w = 0; w <= 1; w++) {
        const rx = axis === 'grid_x' ? c : fixedCoord + w;
        const ry = axis === 'grid_x' ? fixedCoord + w : c;
        if (rx < 0 || ry < 0 || rx >= width || ry >= height) continue;
        if (riverTiles[ry * width + rx] === 1) {
          if (w === 0) {
            setTile(rx, ry, TERRAIN_TO_CODE.bridge);
          }
        } else if (w === 0) {
          setTile(rx, ry, TERRAIN_TO_CODE.road_dirt);
          preBuiltRoadMask[ry * width + rx] = 1;
        } else {
          // Taper 2-wide dry country road cleanly onto the narrow 1-lane bridge abutment
          const adjRiver =
            (axis === 'grid_x' &&
              ((c - 1 >= 0 && riverTiles[ry * width + (c - 1)] === 1) ||
                (c + 1 < width && riverTiles[ry * width + (c + 1)] === 1))) ||
            (axis === 'grid_y' &&
              ((c - 1 >= 0 && riverTiles[(c - 1) * width + rx] === 1) ||
                (c + 1 < height && riverTiles[(c + 1) * width + rx] === 1)));
          if (!adjRiver) {
            setTile(rx, ry, TERRAIN_TO_CODE.road_dirt);
            preBuiltRoadMask[ry * width + rx] = 1;
          }
        }
      }
    }
  };

  const way1X = Math.min(width - 8, sx + clearingR - 1);
  const way1Y = Math.min(height - 8, sy + clearingR - 1);
  const endX = Math.max(8, raidEntry.x - 4);
  const endY = Math.max(8, raidEntry.y - 4);

  if (hasRiver && width >= 40 && height >= 40) {
    // Upper Main Crossing (Grid-X -> screen NW-SE, Georgian Stone Arched Bridge)
    const y1 = clampY(Math.max(way1Y + 4, Math.round(height * 0.34)));
    const riverX1 =
      riverCenterXAtRow[y1] >= 0 ? riverCenterXAtRow[y1] : Math.round(width * 0.63);
    const westJuncX = Math.max(way1X + 4, Math.min(riverX1 - 11, Math.round(riverX1 - width * 0.11)));
    const eastJuncX = Math.min(width - 9, Math.max(riverX1 + 11, Math.round(riverX1 + width * 0.11)));

    // Lower Village Crossing across horizontal river S-bend (Grid-Y -> screen NE-SW, Rustic Wooden Bridge)
    const x2 = clampX(Math.round(width * 0.47));
    const riverY2 =
      riverCenterYAtCol[x2] >= 0 ? riverCenterYAtCol[x2] : Math.round(height * 0.64);
    const northApproachY = Math.max(way1Y + 12, Math.min(riverY2 - 10, Math.round(riverY2 - height * 0.09)));
    const southJuncY = Math.min(height - 10, Math.max(riverY2 + 10, Math.round(riverY2 + height * 0.10)));

    // 1) West edge -> Starter clearing -> West Bank Junction A (dry meadow)
    paintDryRoadSegment(0, way1Y, way1X, way1Y);
    paintDryRoadSegment(way1X, way1Y, westJuncX, y1);

    // 2) North edge -> joins West Bank Junction A on dry meadow (separate fork well west of river)
    const northEntryX = clampX(Math.min(westJuncX - 6, Math.round(width * 0.40)));
    const northBendX = clampX(Math.min(westJuncX - 3, northEntryX + 4));
    const northBendY = clampY(Math.max(8, y1 - 14));
    paintDryRoadSegment(northEntryX, 0, northBendX, northBendY);
    paintDryRoadSegment(northBendX, northBendY, westJuncX, y1);

    // 3) Straight Crossing #1 (Upper Stone Arched Bridge along Grid-X / NW-SE)
    paintStraightCrossing('grid_x', y1, westJuncX, eastJuncX);

    // 4) East Bank Junction A -> East-North edge AND Raid Frontier (dry eastern meadow)
    const neEdgeY = clampY(Math.max(10, Math.round(height * 0.22)));
    paintDryRoadSegment(eastJuncX, y1, width - 1, neEdgeY);
    const eastMidX = clampX(Math.max(eastJuncX + 4, Math.round(width * 0.80)));
    const eastMidY = clampY(Math.round(height * 0.60));
    const eastRaidJuncX = clampX(Math.max(x2 + 18, Math.round(width * 0.72)));
    const eastRaidJuncY = clampY(Math.min(endY - 2, Math.max(southJuncY + 4, Math.round(height * 0.82))));
    paintDryRoadSegment(eastJuncX, y1, eastMidX, eastMidY);
    paintDryRoadSegment(eastMidX, eastMidY, eastRaidJuncX, eastRaidJuncY);
    paintDryRoadSegment(eastRaidJuncX, eastRaidJuncY, endX, endY);
    paintDryRoadSegment(endX, endY, width - 1, endY);

    // 5) Lower Village Spur: Starter clearing -> dry meadow -> Straight Crossing #2 (Wooden Bridge along Grid-Y / NE-SW)
    const westMidX = clampX(Math.round((way1X + x2) * 0.52));
    const westMidY = clampY(Math.round((way1Y + northApproachY) * 0.54));
    paintDryRoadSegment(way1X, way1Y, westMidX, westMidY);
    paintDryRoadSegment(westMidX, westMidY, x2, northApproachY);
    paintStraightCrossing('grid_y', x2, northApproachY, southJuncY);

    // 6) South Bank Junction -> South edge AND joins East Raid Junction on dry meadow
    const southEdgeX = clampX(Math.max(x2 - 4, Math.round(width * 0.44)));
    paintDryRoadSegment(x2, southJuncY, southEdgeX, height - 1);
    paintDryRoadSegment(x2, southJuncY, eastRaidJuncX, eastRaidJuncY);
  } else {
    // Non-river regions: organic staggered dry-land forks (never a rigid center X)
    const fork1X = clampX(Math.round(width * 0.42));
    const fork1Y = clampY(Math.round(height * 0.36));
    const fork2X = clampX(Math.round(width * 0.62));
    const fork2Y = clampY(Math.round(height * 0.64));

    paintDryRoadSegment(0, way1Y, way1X, way1Y);
    paintDryRoadSegment(way1X, way1Y, fork1X, fork1Y);
    paintDryRoadSegment(fork1X, fork1Y, fork2X, fork2Y);
    paintDryRoadSegment(fork2X, fork2Y, endX, endY);
    paintDryRoadSegment(endX, endY, width - 1, endY);

    // Separate North & South trade branches meeting at different forks
    paintDryRoadSegment(clampX(width * 0.46), 0, fork1X, fork1Y);
    paintDryRoadSegment(clampX(width * 0.24), height - 1, fork2X, fork2Y);
  }

  // Clear inner spawn & raid centers so buildings spawn on open meadow
  for (let y = Math.max(0, sy - (clearingR - 3)); y <= Math.min(height - 1, sy + (clearingR - 3)); y++) {
    for (let x = Math.max(0, sx - (clearingR - 3)); x <= Math.min(width - 1, sx + (clearingR - 3)); x++) {
      if (Math.hypot(x - sx, y - sy) <= clearingR - 3.5) {
        setTile(x, y, 0);
        preBuiltRoadMask[y * width + x] = 0;
      }
    }
  }

  // Build strict protective corridor masks so NO resource or mountain ever overlaps roads or rivers
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const code = getTile(x, y);
      if (code === TERRAIN_TO_CODE.road_dirt || code === TERRAIN_TO_CODE.bridge) {
        const pad = code === TERRAIN_TO_CODE.bridge ? 2 : 1;
        for (let dy = -pad; dy <= pad; dy++) {
          for (let dx = -pad; dx <= pad; dx++) {
            const nx = x + dx;
            const ny = y + dy;
            if (nx >= 0 && ny >= 0 && nx < width && ny < height) {
              roadCorridorMask[ny * width + nx] = 1;
            }
          }
        }
      }
      if (riverTiles[y * width + x] === 1 || code === TERRAIN_TO_CODE.bridge) {
        for (let dy = -2; dy <= 2; dy++) {
          for (let dx = -2; dx <= 2; dx++) {
            const nx = x + dx;
            const ny = y + dy;
            if (nx >= 0 && ny >= 0 && nx < width && ny < height) {
              riverCorridorMask[ny * width + nx] = 1;
            }
          }
        }
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 3. Natural Features & Resources (strictly respecting road & river corridors)
  // ---------------------------------------------------------------------------
  const growCluster = (
    startX: number,
    startY: number,
    targetSize: number,
    code: number,
    avoidNonPlain: boolean,
    avoidRoadCorridor: boolean,
    avoidRiverCorridor: boolean,
  ) => {
    const frontier: Array<[number, number]> = [[startX, startY]];
    const visited = new Set<string>([`${startX},${startY}`]);
    let placed = 0;

    while (frontier.length > 0 && placed < targetSize) {
      const idx = Math.floor(rng() * frontier.length);
      const [cx, cy] = frontier.splice(idx, 1)[0];
      if (cx < 2 || cy < 2 || cx >= width - 2 || cy >= height - 2) continue;
      if (isInProtectedClearing(cx, cy)) continue;
      const cellIdx = cy * width + cx;
      if (riverTiles[cellIdx] === 1) continue;
      if (avoidRoadCorridor && roadCorridorMask[cellIdx] === 1) continue;
      if (avoidRiverCorridor && riverCorridorMask[cellIdx] === 1) continue;
      const cur = getTile(cx, cy);
      if (cur === TERRAIN_TO_CODE.road_dirt || cur === TERRAIN_TO_CODE.bridge || cur === TERRAIN_TO_CODE.river) {
        continue;
      }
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
    for (let dy = -2; dy <= 3; dy++) {
      for (let dx = -2; dx <= 3; dx++) {
        const cx = px + dx;
        const cy = py + dy;
        if (isInProtectedClearing(cx, cy)) return false;
        const cIdx = cy * width + cx;
        // Strict clearance: never place any ore on or touching roads, rivers, or bridges
        if (
          dx >= -1 &&
          dx <= 2 &&
          dy >= -1 &&
          dy <= 2 &&
          (roadCorridorMask[cIdx] === 1 || riverCorridorMask[cIdx] === 1)
        ) {
          return false;
        }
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

  // 3.1 Hills (walkable elevated terrain, never overwriting river/road/bridge)
  const hillCount = scaledCount(
    cfg.hillClusters.minCount,
    cfg.hillClusters.maxCount,
    bias.hillBias,
  );
  for (let i = 0; i < hillCount; i++) {
    const cx = randInt(rng, 4, width - 5);
    const cy = randInt(rng, 4, height - 5);
    const sz = randInt(rng, cfg.hillClusters.minSize, cfg.hillClusters.maxSize);
    growCluster(cx, cy, sz, TERRAIN_TO_CODE.hill, false, true, true);
  }

  // 3.2 Rocky Limestone Mountain Ridges (impassable cliffs, strictly clear of rivers & roads)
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
      if (Math.hypot(cx - sx, cy - sy) <= clearingR + 4) continue;
      if (Math.hypot(cx - raidEntry.x, cy - raidEntry.y) <= 9) continue;
      const cIdx = cy * width + cx;
      if (roadCorridorMask[cIdx] === 1 || riverCorridorMask[cIdx] === 1) continue;
      // Extra 1-tile cliff setback from water so tall cliff sprites never overlap riverbanks
      let nearWaterOrRoad = false;
      for (let wy = -1; wy <= 1 && !nearWaterOrRoad; wy++) {
        for (let wx = -1; wx <= 1; wx++) {
          const nIdx = (cy + wy) * width + (cx + wx);
          if (riverCorridorMask[nIdx] === 1 || roadCorridorMask[nIdx] === 1) {
            nearWaterOrRoad = true;
            break;
          }
        }
      }
      if (nearWaterOrRoad) continue;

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
    // Scenic limestone escarpment framing the starter valley (strictly outside roads/clearing)
    const scenicMx = Math.min(width - 8, sx + clearingR + 6);
    const scenicMy = Math.max(5, sy - Math.floor(clearingR * 0.6));
    growMountainRidge(
      scenicMx,
      scenicMy,
      Math.max(10, Math.min(18, Math.round((mtnCfg.minSize + mtnCfg.maxSize) * 0.5))),
    );
  }

  // 3.3 Forests (never growing on roads or riverbanks)
  const forestCount = scaledCount(
    cfg.forestClusters.minCount,
    cfg.forestClusters.maxCount,
    bias.forestBias,
  );
  for (let i = 0; i < forestCount; i++) {
    const cx = randInt(rng, 3, width - 4);
    const cy = randInt(rng, 3, height - 4);
    const sz = randInt(rng, cfg.forestClusters.minSize, cfg.forestClusters.maxSize);
    growCluster(cx, cy, sz, TERRAIN_TO_CODE.forest, true, true, true);
  }

  // 3.4 Stone Quarries (never growing on roads or riverbanks)
  const quarryCount = scaledCount(
    cfg.quarryClusters.minCount,
    cfg.quarryClusters.maxCount,
    bias.quarryBias,
  );
  for (let i = 0; i < quarryCount; i++) {
    const cx = randInt(rng, 4, width - 5);
    const cy = randInt(rng, 4, height - 5);
    const sz = randInt(rng, cfg.quarryClusters.minSize, cfg.quarryClusters.maxSize);
    growCluster(cx, cy, sz, TERRAIN_TO_CODE.quarry, true, true, true);
  }

  // 3.5 Ore Deposits (strictly 2x2 = 4 tiles, never touching roads, rivers, bridges, or mountains)
  const placeOreGroup = (minC: number, maxC: number, code: number) => {
    const target = scaledCount(minC, maxC, bias.oreBias);
    let placed = 0;
    for (let attempt = 0; attempt < target * 28 && placed < target; attempt++) {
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

  // 3.6 Guaranteed balanced starter cluster right outside owner's spawn clearing (clear of roads!)
  const ring = clearingR + 2;

  growCluster(
    Math.min(width - 5, sx + ring),
    Math.max(3, sy - Math.floor(clearingR * 0.45)),
    Math.max(8, Math.min(18, cfg.forestClusters.minSize)),
    TERRAIN_TO_CODE.forest,
    true,
    true,
    true,
  );
  growCluster(
    Math.max(3, sx - Math.floor(clearingR * 0.45)),
    Math.min(height - 5, sy + ring + 3),
    Math.max(4, Math.min(7, cfg.quarryClusters.minSize)),
    TERRAIN_TO_CODE.quarry,
    true,
    true,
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
        const tx = cx + dx;
        const ty = cy + dy;
        const tIdx = ty * width + tx;
        if (roadCorridorMask[tIdx] === 1 || riverCorridorMask[tIdx] === 1) {
          return false;
        }
        const cur = getTile(tx, ty);
        if (
          cur === TERRAIN_TO_CODE.river ||
          cur === TERRAIN_TO_CODE.bridge ||
          cur === TERRAIN_TO_CODE.road_dirt ||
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
    for (let r = 1; !found && r <= 18; r++) {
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
    if (!found) return;
    setTile(chosenX, chosenY, code);
    setTile(chosenX + 1, chosenY, code);
    setTile(chosenX, chosenY + 1, code);
    setTile(chosenX + 1, chosenY + 1, code);
  };
  force2x2(sx + ring + 2, sy - 2, TERRAIN_TO_CODE.coal_deposit);
  force2x2(sx + 3, sy + ring + 4, TERRAIN_TO_CODE.iron_deposit);
  force2x2(sx + ring + 4, sy + ring + 4, TERRAIN_TO_CODE.gold_deposit);

  // Clean raid clearing without touching prebuilt roads/bridges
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

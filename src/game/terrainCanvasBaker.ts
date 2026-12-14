import type {
  GlobalRegionId,
  MapGenerationConfig,
  TerrainType,
  WorldSnapshot,
} from '../core/types.ts';
import {
  DEFAULT_MAP_GENERATION,
  getEffectiveTerrainAt,
  sampleValueNoise2D,
} from '../core/map/defaultTerrain.ts';
import type { CameraState } from './isometricRenderer.ts';
import { gridToScreen, screenToGrid } from './isometricRenderer.ts';
import {
  getPhotorealisticGrassTextures,
  type LoadedGrassTextures,
} from './spriteManager.ts';

const ISO_TILE_W = 64;
const ISO_TILE_H = 32;

const CHUNK_TILES = 16;
const BAKE_TILE_W = 48;
const BAKE_TILE_H = 24;
const BAKE_HALF_W = BAKE_TILE_W / 2;
const BAKE_HALF_H = BAKE_TILE_H / 2;
const SCALE_TO_ISO = ISO_TILE_W / BAKE_TILE_W;
const SKIRT_H_PX = 14;
const CHUNK_PAD_PX = 4;
const MAX_CACHED_CHUNKS = 256;
const MAX_BAKES_PER_FRAME = 1;
const MAX_BAKE_BUDGET_MS = 4.5;

export interface VisibleTerrainChunkDraw {
  key: string;
  sig: string;
  canvas: HTMLCanvasElement;
  drawX: number;
  drawY: number;
  drawW: number;
  drawH: number;
}

interface BakedChunk {
  key: string;
  sig: string;
  cx0: number;
  cy0: number;
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  /** Pixel position inside chunk canvas corresponding to grid (cx0, cy0) */
  anchorX: number;
  anchorY: number;
}

let cachedWorldSig = '';
const chunkCache = new Map<string, BakedChunk>();

const CODE_MAP: Record<TerrainType, number> = {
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

function smoothstep(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

function microHash(px: number, py: number): number {
  let n = Math.imul(px, 374761393) + Math.imul(py, 668265263);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

/**
 * Fast deterministic Voronoi cell sampler in continuous world space for hand-laid
 * village stepping stones & cobbles (zero seams across tile or chunk borders).
 */
function sampleStoneCell(
  sx: number,
  sy: number,
  seed: number,
): { dist: number; edge: number; shade: number } {
  const ix = Math.floor(sx);
  const iy = Math.floor(sy);
  let d1 = 99;
  let d2 = 99;
  let bestShade = 0.5;

  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const cx = ix + dx;
      const cy = iy + dy;
      const h1 = microHash(cx + seed * 17, cy - seed * 31);
      const h2 = microHash(cx * 3 - seed * 13, cy * 5 + seed * 29);
      const px = cx + 0.16 + h1 * 0.68;
      const py = cy + 0.16 + h2 * 0.68;
      const ddx = sx - px;
      const ddy = sy - py;
      const dist = Math.hypot(ddx, ddy);
      if (dist < d1) {
        d2 = d1;
        d1 = dist;
        bestShade = microHash(cx * 7 + 19, cy * 11 + 37);
      } else if (dist < d2) {
        d2 = dist;
      }
    }
  }
  return { dist: d1, edge: d2 - d1, shade: bestShade };
}

let _grassR = 0;
let _grassG = 0;
let _grassB = 0;

/**
 * Seamless power-of-two wrapped 4-tap bilinear texture sampler (zero heap allocations).
 * Writes filtered RGB into module scratch registers _grassR/_grassG/_grassB.
 */
function sampleGrassBilinear(
  buf: Uint8ClampedArray,
  stride: number,
  mask: number,
  u: number,
  v: number,
): void {
  const x0f = Math.floor(u);
  const y0f = Math.floor(v);
  const fx = u - x0f;
  const fy = v - y0f;
  const x0 = x0f & mask;
  const y0 = y0f & mask;
  const x1 = (x0 + 1) & mask;
  const y1 = (y0 + 1) & mask;

  const row0 = y0 * stride;
  const row1 = y1 * stride;
  const i00 = (row0 + x0) << 2;
  const i10 = (row0 + x1) << 2;
  const i01 = (row1 + x0) << 2;
  const i11 = (row1 + x1) << 2;

  const w00 = (1 - fx) * (1 - fy);
  const w10 = fx * (1 - fy);
  const w01 = (1 - fx) * fy;
  const w11 = fx * fy;

  _grassR = buf[i00] * w00 + buf[i10] * w10 + buf[i01] * w01 + buf[i11] * w11;
  _grassG = buf[i00 + 1] * w00 + buf[i10 + 1] * w10 + buf[i01 + 1] * w01 + buf[i11 + 1] * w11;
  _grassB = buf[i00 + 2] * w00 + buf[i10 + 2] * w10 + buf[i01 + 2] * w01 + buf[i11 + 2] * w11;
}

function computeGenSig(gen?: MapGenerationConfig): string {
  const g = gen ?? DEFAULT_MAP_GENERATION;
  const m = g.mountainClusters ?? DEFAULT_MAP_GENERATION.mountainClusters;
  return [
    'v8',
    g.seed,
    g.starterClearingRadius,
    g.forestClusters.minCount,
    g.forestClusters.maxCount,
    g.forestClusters.minSize,
    g.forestClusters.maxSize,
    g.quarryClusters.minCount,
    g.quarryClusters.maxCount,
    g.quarryClusters.minSize,
    g.quarryClusters.maxSize,
    g.hillClusters.minCount,
    g.hillClusters.maxCount,
    g.hillClusters.minSize,
    g.hillClusters.maxSize,
    m.minCount,
    m.maxCount,
    m.minSize,
    m.maxSize,
    g.goldDeposits.minCount,
    g.goldDeposits.maxCount,
    g.ironDeposits.minCount,
    g.ironDeposits.maxCount,
    g.coalDeposits.minCount,
    g.coalDeposits.maxCount,
  ].join(',');
}

function computeChunkOverrideSig(
  cx0: number,
  cy0: number,
  cx1: number,
  cy1: number,
  overrides: Record<string, TerrainType>,
): string {
  let sig = '';
  const minX = cx0 - 2;
  const maxX = cx1 + 1;
  const minY = cy0 - 2;
  const maxY = cy1 + 1;
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const k = `${x},${y}`;
      const v = overrides[k];
      if (v !== undefined) {
        sig += `${k}:${v};`;
      }
    }
  }
  return sig;
}

function bakeTerrainChunk(
  cx0: number,
  cy0: number,
  mapW: number,
  mapH: number,
  overrides: Record<string, TerrainType>,
  mapSeed: number,
  genConfig: MapGenerationConfig | undefined,
  regionId: GlobalRegionId | undefined,
  sectorId: string | undefined,
  chunkSig: string,
  grassTex: LoadedGrassTextures,
): BakedChunk {
  const cx1 = Math.min(mapW, cx0 + CHUNK_TILES);
  const cy1 = Math.min(mapH, cy0 + CHUNK_TILES);
  const tilesX = cx1 - cx0;
  const tilesY = cy1 - cy0;

  // Local continuous grid bounds relative to (cx0, cy0):
  // tile (cx0, cy0) spans [-0.5 .. 0.5] in local grid space
  const lgxMin = -0.5;
  const lgxMax = tilesX - 0.5;
  const lgyMin = -0.5;
  const lgyMax = tilesY - 0.5;

  const hasSouthSkirt = cx1 === mapW || cy1 === mapH;

  // Isometric pixel span for this chunk diamond relative to (cx0, cy0)
  const minIsoX = (lgxMin - lgyMax) * BAKE_HALF_W;
  const maxIsoX = (lgxMax - lgyMin) * BAKE_HALF_W;
  const minIsoY = (lgxMin + lgyMin) * BAKE_HALF_H;
  const maxIsoY = (lgxMax + lgyMax) * BAKE_HALF_H + (hasSouthSkirt ? SKIRT_H_PX : 0);

  const width = Math.ceil(maxIsoX - minIsoX + CHUNK_PAD_PX * 2);
  const height = Math.ceil(maxIsoY - minIsoY + CHUNK_PAD_PX * 2);
  const anchorX = -minIsoX + CHUNK_PAD_PX;
  const anchorY = -minIsoY + CHUNK_PAD_PX;

  // Pre-build small padded terrain lookup table for this chunk (+2 halo on all sides)
  const halo = 2;
  const gridMinX = cx0 - halo;
  const gridMinY = cy0 - halo;
  const gridW = tilesX + halo * 2 + 1;
  const gridH = tilesY + halo * 2 + 1;
  const localGrid = new Uint8Array(gridW * gridH);

  for (let ly = 0; ly < gridH; ly++) {
    const gy = Math.max(0, Math.min(mapH - 1, gridMinY + ly));
    for (let lx = 0; lx < gridW; lx++) {
      const gx = Math.max(0, Math.min(mapW - 1, gridMinX + lx));
      const t = getEffectiveTerrainAt(gx, gy, mapW, mapH, overrides, mapSeed, genConfig, regionId, sectorId);
      localGrid[ly * gridW + lx] = CODE_MAP[t] ?? 0;
    }
  }

  const sampleCode = (ix: number, iy: number): number => {
    const lx = Math.max(0, Math.min(gridW - 1, ix - gridMinX));
    const ly = Math.max(0, Math.min(gridH - 1, iy - gridMinY));
    return localGrid[ly * gridW + lx];
  };

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  const imgData = ctx.createImageData(width, height);
  const data = imgData.data;

  // Solid ~1.8px overlap across neighbor boundaries; with WebGL2 Premultiplied Alpha blending
  // identical world-space colors blend as (0.5*C + 0.5*C = C) -> mathematically zero seam!
  const seamPad = 0.055;
  const worldGxMin = cx0 - 0.5;
  const worldGxMax = cx1 - 0.5;
  const worldGyMin = cy0 - 0.5;
  const worldGyMax = cy1 - 0.5;

  const meadowData = grassTex.meadow?.data ?? null;
  const pastureData = grassTex.pasture?.data ?? null;
  const grassStride = grassTex.meadow?.size ?? grassTex.pasture?.size ?? 64;
  const grassMask = grassStride - 1;

  for (let py = 0; py < height; py++) {
    const ry = py - anchorY;
    for (let px = 0; px < width; px++) {
      const rx = px - anchorX;
      const lgx = (rx / BAKE_HALF_W + ry / BAKE_HALF_H) * 0.5;
      const lgy = (ry / BAKE_HALF_H - rx / BAKE_HALF_W) * 0.5;
      const gx = cx0 + lgx;
      const gy = cy0 + lgy;

      const idx = (py * width + px) * 4;

      // Global world-space pixel coords for seamless noise grain across chunks
      const worldPx = Math.round((gx - gy) * BAKE_HALF_W);
      const worldPy = Math.round((gx + gy) * BAKE_HALF_H);

      const inChunkX = gx >= worldGxMin - (cx0 > 0 ? seamPad : 0) && gx <= worldGxMax + (cx1 < mapW ? seamPad : 0);
      const inChunkY = gy >= worldGyMin - (cy0 > 0 ? seamPad : 0) && gy <= worldGyMax + (cy1 < mapH ? seamPad : 0);
      const inWorldX = gx >= -0.5 && gx <= mapW - 0.5;
      const inWorldY = gy >= -0.5 && gy <= mapH - 0.5;

      if (!inChunkX || !inChunkY || !inWorldX || !inWorldY) {
        if (hasSouthSkirt) {
          const ryUp = ry - SKIRT_H_PX;
          const gxUp = cx0 + (rx / BAKE_HALF_W + ryUp / BAKE_HALF_H) * 0.5;
          const gyUp = cy0 + (ryUp / BAKE_HALF_H - rx / BAKE_HALF_W) * 0.5;
          const upInChunk =
            gxUp >= worldGxMin - 0.05 &&
            gxUp <= worldGxMax + 0.05 &&
            gyUp >= worldGyMin - 0.05 &&
            gyUp <= worldGyMax + 0.05;
          if (
            upInChunk &&
            gxUp >= -0.5 &&
            gxUp <= mapW - 0.5 &&
            gyUp >= -0.5 &&
            gyUp <= mapH - 0.5 &&
            (gx > mapW - 0.5 || gy > mapH - 0.5)
          ) {
            const isRightFace = gx > mapW - 0.5;
            const g = microHash(worldPx, worldPy) * 14 - 7;
            data[idx] = Math.max(0, Math.min(255, (isRightFace ? 56 : 74) + g));
            data[idx + 1] = Math.max(0, Math.min(255, (isRightFace ? 46 : 60) + g));
            data[idx + 2] = Math.max(0, Math.min(255, (isRightFace ? 34 : 44) + g));
            data[idx + 3] = 255;
          }
        }
        continue;
      }

      // Organic domain-warp perturbation (world-space deterministic -> seamless across chunk borders!)
      const warpX = (sampleValueNoise2D(gx, gy, 1.55, 311) - 0.5) * 0.44;
      const warpY = (sampleValueNoise2D(gx, gy, 1.55, 521) - 0.5) * 0.44;
      const wx = gx + warpX;
      const wy = gy + warpY;

      const x0 = Math.floor(wx);
      const y0 = Math.floor(wy);
      const fx = smoothstep(wx - x0);
      const fy = smoothstep(wy - y0);

      const w00 = (1 - fx) * (1 - fy);
      const w10 = fx * (1 - fy);
      const w01 = (1 - fx) * fy;
      const w11 = fx * fy;

      const c00 = sampleCode(x0, y0);
      const c10 = sampleCode(x0 + 1, y0);
      const c01 = sampleCode(x0, y0 + 1);
      const c11 = sampleCode(x0 + 1, y0 + 1);

      let wForest = 0;
      let wHill = 0;
      let wQuarry = 0;
      let wGold = 0;
      let wCoal = 0;
      let wIron = 0;
      let wMountain = 0;

      const addCode = (code: number, weight: number) => {
        if (code === 1) wForest += weight;
        else if (code === 2) wHill += weight;
        else if (code === 3) wQuarry += weight;
        else if (code === 4) wGold += weight;
        else if (code === 5) wCoal += weight;
        else if (code === 6) wIron += weight;
        else if (code === 12) wMountain += weight;
      };
      addCode(c00, w00);
      addCode(c10, w10);
      addCode(c01, w01);
      addCode(c11, w11);

      // Multi-octave sunlight & biome fields (deterministic world-space -> 100% seamless across chunk borders)
      const macroGlade = sampleValueNoise2D(gx + warpX * 0.8, gy + warpY * 0.8, 11.5, 11);
      const midMeadow = sampleValueNoise2D(gx, gy, 4.6, 47);
      const turfClump = sampleValueNoise2D(gx, gy, 1.65, 29);
      const fineTuft = sampleValueNoise2D(gx, gy, 0.38, 73);
      const bladeStreak =
        (microHash(worldPx, Math.floor(worldPy * 0.55)) * 0.65 +
          microHash(worldPx, worldPy) * 0.35 -
          0.5) *
        2;
      const grain = microHash(worldPx, worldPy);

      const sunRaw = macroGlade * 0.58 + midMeadow * 0.30 + turfClump * 0.12;
      const sunMix = smoothstep((sunRaw - 0.22) / 0.56);

      let r: number;
      let g: number;
      let b: number;

      if (meadowData || pastureData) {
        // Photorealistic ~3.5x finer isometric-foreshortened bilinear grass sampling
        // (zero pixel noise, zero tiling grid, zero chunk seams)
        const primary = meadowData ?? pastureData!;
        const secondary = pastureData ?? meadowData!;

        // Primary sunlit summer meadow foreshortened (~1.8:1) to lie flat on the 2:1 isometric ground plane
        sampleGrassBilinear(primary, grassStride, grassMask, worldPx * 0.88, worldPy * 1.58);
        const r1 = _grassR;
        const g1 = _grassG;
        const b1 = _grassB;

        // Rotated & incommensurate secondary meadow layer breaks periodic wallpaper repetition at every zoom
        sampleGrassBilinear(
          primary,
          grassStride,
          grassMask,
          worldPx * 0.56 + worldPy * 0.68 + 19.3,
          worldPy * 1.04 - worldPx * 0.44 + 37.7,
        );

        let mr = r1 * 0.68 + _grassR * 0.32;
        let mg = g1 * 0.68 + _grassG * 0.32;
        let mb = b1 * 0.68 + _grassB * 0.32;

        // Lush clover-pasture patches blended organically into the golden-green summer meadow
        const cloverMask = smoothstep((midMeadow * 0.62 + turfClump * 0.38 - 0.36) / 0.34) * 0.52;
        if (cloverMask > 0.01) {
          sampleGrassBilinear(
            secondary,
            grassStride,
            grassMask,
            worldPx * 0.78 + 23.1,
            worldPy * 1.41 + 41.7,
          );
          mr = mr * (1 - cloverMask) + _grassR * cloverMask;
          mg = mg * (1 - cloverMask) + _grassG * cloverMask;
          mb = mb * (1 - cloverMask) + _grassB * cloverMask;
        }

        // Warm sunlit summer daylight lift & rolling cloud-sun glades harmonizing with Darbazi sprites
        const sunLift = 1.04 + (sunMix - 0.42) * 0.44;
        const warmR = 1.24 + sunMix * 0.14;
        const warmG = 1.18 + sunMix * 0.08;
        const warmB = 0.92 + sunMix * 0.06;

        r = mr * sunLift * warmR + (fineTuft - 0.5) * 8;
        g = mg * sunLift * warmG + (fineTuft - 0.5) * 9;
        b = mb * sunLift * warmB + (fineTuft - 0.5) * 4;
      } else {
        // Warm sunlit summer meadow fallback while photorealistic ground textures finish decoding
        if (sunMix < 0.52) {
          const t = sunMix / 0.52;
          r = 86 + (122 - 86) * t;
          g = 108 + (142 - 108) * t;
          b = 34 + (44 - 34) * t;
        } else {
          const t = (sunMix - 0.52) / 0.48;
          r = 122 + (156 - 122) * t;
          g = 142 + (168 - 142) * t;
          b = 44 + (54 - 44) * t;
        }
        const tuftDelta = (fineTuft - 0.5) * 18 + bladeStreak * 10;
        r += tuftDelta * 0.95;
        g += tuftDelta * 1.08;
        b += tuftDelta * 0.42;
      }

      // Soft directional canopy shadow cast by nearby forests to the lower-right/south-east
      if (wForest < 0.95) {
        const shGx = gx - 0.55;
        const shGy = gy - 0.22;
        const sx0 = Math.floor(shGx);
        const sy0 = Math.floor(shGy);
        const sfx = smoothstep(shGx - sx0);
        const sfy = smoothstep(shGy - sy0);
        const forestShadow =
          (sampleCode(sx0, sy0) === 1 ? (1 - sfx) * (1 - sfy) : 0) +
          (sampleCode(sx0 + 1, sy0) === 1 ? sfx * (1 - sfy) : 0) +
          (sampleCode(sx0, sy0 + 1) === 1 ? (1 - sfx) * sfy : 0) +
          (sampleCode(sx0 + 1, sy0 + 1) === 1 ? sfx * sfy : 0);
        if (forestShadow > 0.02) {
          const shadeAmt = smoothstep(Math.min(1, forestShadow * 1.15)) * 0.32;
          r *= 1 - shadeAmt * 1.10;
          g *= 1 - shadeAmt * 0.92;
          b *= 1 - shadeAmt * 0.84;
        }
      }

      // Mossy woodland floor preserving photorealistic grass & fern texture under shaded canopy
      if (wForest > 0.01) {
        const fEdge = smoothstep(Math.min(1, wForest * 1.25));
        const mossPatch = sampleValueNoise2D(gx, gy, 0.95, 193);
        const fR = r * (0.50 + mossPatch * 0.14) + 14 + (grain - 0.5) * 8;
        const fG = g * (0.58 + mossPatch * 0.16) + 18 + (grain - 0.5) * 10;
        const fB = b * (0.52 + mossPatch * 0.12) + 8 + (grain - 0.5) * 6;
        r = r * (1 - fEdge) + fR * fEdge;
        g = g * (1 - fEdge) + fG * fEdge;
        b = b * (1 - fEdge) + fB * fEdge;
      }

      // Walkable sunlit grassy hills (warm sunlit NW ridge, deeper olive-emerald SE slope over real grass)
      if (wHill > 0.01) {
        const hL = sampleCode(x0 - 1, y0) === 2 ? 1 : 0;
        const hR = sampleCode(x0 + 1, y0) === 2 ? 1 : 0;
        const hU = sampleCode(x0, y0 - 1) === 2 ? 1 : 0;
        const hD = sampleCode(x0, y0 + 1) === 2 ? 1 : 0;
        const slopeLight = (hR + hD - hL - hU) * 0.15 + (macroGlade - 0.5) * 0.18;
        const hillLift = 1.04 + slopeLight;

        const hRcol = r * hillLift + 8 * wHill;
        const hGcol = g * hillLift + 6 * wHill;
        const hBcol = b * hillLift + 3 * wHill;
        r = r * (1 - wHill) + hRcol * wHill;
        g = g * (1 - wHill) + hGcol * wHill;
        b = b * (1 - wHill) + hBcol * wHill;
      }

      // Limestone Mountain Cliff base & dusty scree/pebble apron (matches reference top-right cliffs)
      const talusGx = gx - 0.28;
      const talusGy = gy - 0.35;
      const tx0 = Math.floor(talusGx);
      const ty0 = Math.floor(talusGy);
      const tfx = smoothstep(talusGx - tx0);
      const tfy = smoothstep(talusGy - ty0);
      const talusSpill =
        (sampleCode(tx0, ty0) === 12 ? (1 - tfx) * (1 - tfy) : 0) +
        (sampleCode(tx0 + 1, ty0) === 12 ? tfx * (1 - tfy) : 0) +
        (sampleCode(tx0, ty0 + 1) === 12 ? (1 - tfx) * tfy : 0) +
        (sampleCode(tx0 + 1, ty0 + 1) === 12 ? tfx * tfy : 0);
      const screeMask = Math.max(wMountain, talusSpill * 0.85);

      if (screeMask > 0.02) {
        const screeEdge = smoothstep(Math.min(1, (screeMask - 0.04) * 1.45));
        const pebble = sampleStoneCell(gx * 5.2, gy * 5.2, 41);
        const isPebble = pebble.dist < 0.34 && (grain > 0.25 || screeMask > 0.38);
        // Warm dusty talus earth dotted with crisp pale limestone scree
        let mR = 172 + fineTuft * 26 + (grain - 0.5) * 18;
        let mG = 152 + fineTuft * 22 + (grain - 0.5) * 16;
        let mB = 124 + fineTuft * 18 + (grain - 0.5) * 14;
        if (isPebble) {
          const rockBright = 192 + pebble.shade * 34;
          const rim = pebble.edge < 0.09 ? -34 : 0;
          mR = rockBright + rim;
          mG = rockBright - 5 + rim;
          mB = rockBright - 14 + rim;
        }
        if (wMountain > 0.55) {
          // Exposed stratified limestone rock floor directly under the cliff wall
          const bedMix = smoothstep((wMountain - 0.55) / 0.35);
          const rockR = 188 + fineTuft * 24 + (grain - 0.5) * 20;
          const rockG = 181 + fineTuft * 22 + (grain - 0.5) * 18;
          const rockB = 169 + fineTuft * 20 + (grain - 0.5) * 16;
          mR = mR * (1 - bedMix) + rockR * bedMix;
          mG = mG * (1 - bedMix) + rockG * bedMix;
          mB = mB * (1 - bedMix) + rockB * bedMix;
        }
        r = r * (1 - screeEdge) + mR * screeEdge;
        g = g * (1 - screeEdge) + mG * screeEdge;
        b = b * (1 - screeEdge) + mB * screeEdge;
      }

      if (wQuarry > 0.01) {
        const qEdge = smoothstep(wQuarry * 1.35);
        const qR = 154 + fineTuft * 34 + (grain - 0.5) * 22;
        const qG = 146 + fineTuft * 32 + (grain - 0.5) * 20;
        const qB = 124 + fineTuft * 26 + (grain - 0.5) * 18;
        r = r * (1 - qEdge) + qR * qEdge;
        g = g * (1 - qEdge) + qG * qEdge;
        b = b * (1 - qEdge) + qB * qEdge;
      }

      if (wGold > 0.01) {
        const dEdge = smoothstep(wGold * 1.35);
        const dR = 116 + fineTuft * 28 + (grain - 0.5) * 22;
        const dG = 104 + fineTuft * 24 + (grain - 0.5) * 20;
        const dB = 76 + fineTuft * 16 + (grain - 0.5) * 16;
        r = r * (1 - dEdge) + dR * dEdge;
        g = g * (1 - dEdge) + dG * dEdge;
        b = b * (1 - dEdge) + dB * dEdge;
      }

      if (wCoal > 0.01) {
        const dEdge = smoothstep(wCoal * 1.35);
        const dR = 64 + fineTuft * 22 + (grain - 0.5) * 18;
        const dG = 60 + fineTuft * 20 + (grain - 0.5) * 18;
        const dB = 55 + fineTuft * 18 + (grain - 0.5) * 16;
        r = r * (1 - dEdge) + dR * dEdge;
        g = g * (1 - dEdge) + dG * dEdge;
        b = b * (1 - dEdge) + dB * dEdge;
      }

      if (wIron > 0.01) {
        const dEdge = smoothstep(wIron * 1.35);
        const dR = 96 + fineTuft * 26 + (grain - 0.5) * 20;
        const dG = 100 + fineTuft * 26 + (grain - 0.5) * 20;
        const dB = 104 + fineTuft * 28 + (grain - 0.5) * 20;
        r = r * (1 - dEdge) + dR * dEdge;
        g = g * (1 - dEdge) + dG * dEdge;
        b = b * (1 - dEdge) + dB * dEdge;
      }

      // Structured Roads (7=village dirt+stone, 8=cobble, 9=royal), Rivers (10), Bridges (11)
      const tileGx = Math.round(gx);
      const tileGy = Math.round(gy);
      const tileCode = sampleCode(tileGx, tileGy);
      const localU = gx - tileGx; // -0.5..0.5
      const localV = gy - tileGy; // -0.5..0.5

      // 8-directional continuous road field (vertical, horizontal, diagonals & rounded corners)
      // Fast 3x3 neighborhood check skips 95%+ of map pixels with zero segment math
      const cC = tileCode;
      const cN = sampleCode(tileGx, tileGy - 1);
      const cS = sampleCode(tileGx, tileGy + 1);
      const cW = sampleCode(tileGx - 1, tileGy);
      const cE = sampleCode(tileGx + 1, tileGy);
      const cNW = sampleCode(tileGx - 1, tileGy - 1);
      const cNE = sampleCode(tileGx + 1, tileGy - 1);
      const cSW = sampleCode(tileGx - 1, tileGy + 1);
      const cSE = sampleCode(tileGx + 1, tileGy + 1);

      const isRoadCode = (c: number) => c === 7 || c === 8 || c === 9 || c === 11;

      let wRoadDirt = 0;
      let wRoadCobble = 0;
      let wRoadRoyal = 0;

      if (
        isRoadCode(cC) ||
        isRoadCode(cN) ||
        isRoadCode(cS) ||
        isRoadCode(cW) ||
        isRoadCode(cE) ||
        isRoadCode(cNW) ||
        isRoadCode(cNE) ||
        isRoadCode(cSW) ||
        isRoadCode(cSE)
      ) {
        const roadWarpX = (sampleValueNoise2D(gx, gy, 1.45, 613) - 0.5) * 0.16;
        const roadWarpY = (sampleValueNoise2D(gx, gy, 1.45, 743) - 0.5) * 0.16;
        const px = localU + roadWarpX;
        const py = localV + roadWarpY;

        const addCapsuleWeight = (code: number, w: number) => {
          if (w <= 0) return;
          if (code === 7) {
            if (w > wRoadDirt) wRoadDirt = w;
          } else if (code === 8) {
            if (w > wRoadCobble) wRoadCobble = w;
          } else if (code === 9) {
            if (w > wRoadRoyal) wRoadRoyal = w;
          } else if (code === 11) {
            const bw = w * 0.92;
            if (bw > wRoadDirt) wRoadDirt = bw;
          }
        };

        const evalDisc = (cx: number, cy: number, code: number, radius: number) => {
          if (!isRoadCode(code)) return;
          const d = Math.hypot(px - cx, py - cy);
          if (d < radius) {
            const w = smoothstep((radius - d) / (radius * 0.42));
            addCapsuleWeight(code, w);
          }
        };

        const evalSeg = (
          ax: number,
          ay: number,
          codeA: number,
          bx: number,
          by: number,
          codeB: number,
          radius: number,
        ) => {
          if (!isRoadCode(codeA) || !isRoadCode(codeB)) return;
          const abx = bx - ax;
          const aby = by - ay;
          const lenSq = abx * abx + aby * aby;
          const t = Math.max(0, Math.min(1, ((px - ax) * abx + (py - ay) * aby) / lenSq));
          const qx = ax + abx * t;
          const qy = ay + aby * t;
          const d = Math.hypot(px - qx, py - qy);
          if (d < radius) {
            const w = smoothstep((radius - d) / (radius * 0.42));
            // Pick dominant tier along the segment so upgrades blend smoothly at tile boundaries
            const segCode = t < 0.5 ? codeA : codeB;
            addCapsuleWeight(segCode, w);
          }
        };

        const nodeR = 0.54;
        const segR = 0.52;

        // Corner/endpoint rounded discs for center & active neighbors
        evalDisc(0, 0, cC, nodeR);
        evalDisc(0, -1, cN, nodeR);
        evalDisc(0, 1, cS, nodeR);
        evalDisc(-1, 0, cW, nodeR);
        evalDisc(1, 0, cE, nodeR);
        evalDisc(-1, -1, cNW, nodeR);
        evalDisc(1, -1, cNE, nodeR);
        evalDisc(-1, 1, cSW, nodeR);
        evalDisc(1, 1, cSE, nodeR);

        // All 8 directional segments radiating from center tile C
        if (isRoadCode(cC)) {
          evalSeg(0, 0, cC, 0, -1, cN, segR);
          evalSeg(0, 0, cC, 0, 1, cS, segR);
          evalSeg(0, 0, cC, -1, 0, cW, segR);
          evalSeg(0, 0, cC, 1, 0, cE, segR);
          evalSeg(0, 0, cC, -1, -1, cNW, segR);
          evalSeg(0, 0, cC, 1, -1, cNE, segR);
          evalSeg(0, 0, cC, -1, 1, cSW, segR);
          evalSeg(0, 0, cC, 1, 1, cSE, segR);
        }

        // Cross-corner diagonal segments passing adjacent to tile C (eliminates all diagonal pinching!)
        evalSeg(0, -1, cN, 1, 0, cE, segR);
        evalSeg(1, 0, cE, 0, 1, cS, segR);
        evalSeg(0, 1, cS, -1, 0, cW, segR);
        evalSeg(-1, 0, cW, 0, -1, cN, segR);
      }

      const wRoadTotal = Math.max(wRoadDirt, wRoadCobble, wRoadRoyal);

      // Smooth organic domain-warped river field (treats river=10 and bridge=11 as continuous water beneath bridges)
      const isWaterTile = (c: number) => c === 10 || c === 11;
      const wWarpX = (sampleValueNoise2D(gx, gy, 1.35, 811) - 0.5) * 0.34;
      const wWarpY = (sampleValueNoise2D(gx, gy, 1.35, 887) - 0.5) * 0.34;
      const wgx = gx + wWarpX;
      const wgy = gy + wWarpY;
      const wx0 = Math.floor(wgx);
      const wy0 = Math.floor(wgy);
      const wfx = smoothstep(wgx - wx0);
      const wfy = smoothstep(wgy - wy0);

      const wCore =
        (isWaterTile(sampleCode(wx0, wy0)) ? (1 - wfx) * (1 - wfy) : 0) +
        (isWaterTile(sampleCode(wx0 + 1, wy0)) ? wfx * (1 - wfy) : 0) +
        (isWaterTile(sampleCode(wx0, wy0 + 1)) ? (1 - wfx) * wfy : 0) +
        (isWaterTile(sampleCode(wx0 + 1, wy0 + 1)) ? wfx * wfy : 0);

      // Soften corners with cardinal ring samples so riverbanks curve organically with zero diamond stair-steps
      const wRing =
        (isWaterTile(sampleCode(tileGx - 1, tileGy)) ? 0.25 : 0) +
        (isWaterTile(sampleCode(tileGx + 1, tileGy)) ? 0.25 : 0) +
        (isWaterTile(sampleCode(tileGx, tileGy - 1)) ? 0.25 : 0) +
        (isWaterTile(sampleCode(tileGx, tileGy + 1)) ? 0.25 : 0);
      const wWater = wCore * 0.78 + wRing * 0.22;

      // 1) Organic sandy-pebble riverbank transition (applies smoothly on dry shore before roads & water)
      if (wWater > 0.06 && wWater < 0.52) {
        const bankNoise = (fineTuft - 0.5) * 0.09 + (grain - 0.5) * 0.03;
        const sandMask = smoothstep((wWater - 0.11 + bankNoise) / 0.24);
        if (sandMask > 0.01) {
          const wetBand = smoothstep((wWater - 0.33) / 0.14);
          let rBank = 212 - wetBand * 44 + (fineTuft - 0.5) * 18 + (grain - 0.5) * 16;
          let gBank = 186 - wetBand * 42 + (fineTuft - 0.5) * 16 + (grain - 0.5) * 14;
          let bBank = 138 - wetBand * 34 + (fineTuft - 0.5) * 12 + (grain - 0.5) * 12;

          // Scattered smooth river pebbles along the sandy shore
          const pebblePatch = sampleValueNoise2D(gx, gy, 3.4, 941);
          if (pebblePatch > 0.44 && wWater > 0.16 && wWater < 0.46) {
            const pCell = sampleStoneCell(gx * 5.2, gy * 5.2, 53);
            if (pCell.dist < 0.26 && pCell.edge > 0.06) {
              const pW = smoothstep((0.26 - pCell.dist) * 8) * sandMask * 0.85;
              const pShade = 136 + pCell.shade * 52 - wetBand * 22;
              rBank = rBank * (1 - pW) + (pShade + 6) * pW;
              gBank = gBank * (1 - pW) + (pShade + 2) * pW;
              bBank = bBank * (1 - pW) + (pShade - 8) * pW;
            }
          }

          r = r * (1 - sandMask) + rBank * sandMask;
          g = g * (1 - sandMask) + gBank * sandMask;
          b = b * (1 - sandMask) + bBank * sandMask;
        }
      }

      // 2) Roads (painted onto dry meadow & right up onto sandy bridge approaches, cleanly beneath river channel)
      if (wRoadTotal > 0.16 && wMountain < 0.45 && wWater < 0.46) {
        const edgeNoise = (fineTuft - 0.5) * 0.12 + (grain - 0.5) * 0.04;
        const waterFade = wWater > 0.32 ? 1 - smoothstep((wWater - 0.32) / 0.14) : 1;
        const roadBlend = smoothstep((wRoadTotal - 0.22 + edgeNoise) / 0.34) * waterFade;

        if (roadBlend > 0.01) {
          const dominantRoyal = wRoadRoyal >= wRoadCobble && wRoadRoyal >= wRoadDirt;
          const dominantCobble = !dominantRoyal && wRoadCobble >= wRoadDirt;

          if (!dominantRoyal && !dominantCobble) {
            // Primary Village Road (სოფლის გზა): warm sandy-ochre dirt lane with organic pale limestone stepping stones
            const coreMask = smoothstep((wRoadTotal - 0.42) / 0.32);
            const dustyShoulder = 1 - coreMask;
            let rDirt = 198 - dustyShoulder * 24 + (fineTuft - 0.5) * 20 + (grain - 0.5) * 18;
            let gDirt = 166 - dustyShoulder * 22 + (fineTuft - 0.5) * 18 + (grain - 0.5) * 16;
            let bDirt = 122 - dustyShoulder * 18 + (fineTuft - 0.5) * 14 + (grain - 0.5) * 12;

            const stoneCluster = sampleValueNoise2D(gx, gy, 2.9, 907);
            if (coreMask > 0.18 && stoneCluster > 0.30) {
              const cell = sampleStoneCell(gx * 3.6, gy * 3.6, 17);
              const stoneRadius = 0.28 + stoneCluster * 0.16;
              if (cell.dist < stoneRadius && cell.edge > 0.065) {
                const stoneWeight = smoothstep(
                  Math.min(1, (stoneRadius - cell.dist) * 8) *
                    Math.min(1, (cell.edge - 0.065) * 14) *
                    coreMask,
                );
                const sLit = 196 + cell.shade * 32 + (grain - 0.5) * 10;
                const bevel = cell.edge < 0.13 ? -22 : 6;
                const sR = sLit + bevel;
                const sG = sLit - 8 + bevel;
                const sB = sLit - 22 + bevel;
                rDirt = rDirt * (1 - stoneWeight) + sR * stoneWeight;
                gDirt = gDirt * (1 - stoneWeight) + sG * stoneWeight;
                bDirt = bDirt * (1 - stoneWeight) + sB * stoneWeight;
              } else if (cell.dist < stoneRadius + 0.07) {
                rDirt -= 22 * coreMask;
                gDirt -= 20 * coreMask;
                bDirt -= 16 * coreMask;
              }
            }

            r = r * (1 - roadBlend) + rDirt * roadBlend;
            g = g * (1 - roadBlend) + gDirt * roadBlend;
            b = b * (1 - roadBlend) + bDirt * roadBlend;
          } else if (dominantCobble) {
            const cell = sampleStoneCell(gx * 4.4, gy * 4.4, 23);
            const isMortar = cell.edge < 0.075;
            const sBase = isMortar ? 92 : 158 + cell.shade * 34;
            const rCob = sBase + (grain - 0.5) * 14;
            const gCob = sBase - 4 + (grain - 0.5) * 14;
            const bCob = sBase - 12 + (grain - 0.5) * 12;
            r = r * (1 - roadBlend) + rCob * roadBlend;
            g = g * (1 - roadBlend) + gCob * roadBlend;
            b = b * (1 - roadBlend) + bCob * roadBlend;
          } else {
            const isCurb = wRoadTotal < 0.56;
            const cell = sampleStoneCell(gx * 2.8, gy * 2.8, 31);
            const isJoint = cell.edge < 0.055;
            const slab = isJoint ? -28 : (cell.shade - 0.5) * 20;
            const rRoy = isCurb
              ? 212 + (grain - 0.5) * 12
              : 196 + slab + (grain - 0.5) * 12;
            const gRoy = isCurb
              ? 174 + (grain - 0.5) * 12
              : 180 + slab + (grain - 0.5) * 12;
            const bRoy = isCurb
              ? 94 + (grain - 0.5) * 10
              : 142 + slab + (grain - 0.5) * 10;
            r = r * (1 - roadBlend) + rRoy * roadBlend;
            g = g * (1 - roadBlend) + gRoy * roadBlend;
            b = b * (1 - roadBlend) + bRoy * roadBlend;
          }
        }
      }

      // 3) Clear Georgian Mountain River Channel (smooth turquoise shoals -> deep flowing alpine azure)
      //    Bridge structures are drawn cleanly above this continuous water surface in bridgeRenderer.ts!
      if (wWater > 0.36) {
        const edgeRipple = (fineTuft - 0.5) * 0.05;
        const waterAlpha = smoothstep((wWater - 0.38 + edgeRipple) / 0.14);
        if (waterAlpha > 0.01) {
          const depth = smoothstep((wWater - 0.48) / 0.34);
          // Elongated flow streaks following river stream
          const currentFlow = sampleValueNoise2D(
            gx * 0.65 + gy * 0.55,
            gx * 0.55 - gy * 0.65,
            2.9,
            977,
          );
          const wave = Math.sin(gx * 4.2 + gy * 2.9 + currentFlow * 3.4) * 0.5 + 0.5;
          const foamGlint =
            wWater > 0.41 && wWater < 0.52 && currentFlow > 0.58
              ? smoothstep((currentFlow - 0.58) / 0.25) * 0.36
              : 0;

          // Turquoise shallow shoal -> deep alpine cobalt-blue channel
          let rWat = 76 * (1 - depth) + 26 * depth + wave * 12 + (currentFlow - 0.5) * 18 + (grain - 0.5) * 6;
          let gWat = 172 * (1 - depth) + 114 * depth + wave * 16 + (currentFlow - 0.5) * 18 + (grain - 0.5) * 8;
          let bWat = 186 * (1 - depth) + 162 * depth + wave * 18 + (currentFlow - 0.5) * 16 + (grain - 0.5) * 8;

          if (foamGlint > 0.01) {
            rWat = rWat * (1 - foamGlint) + 224 * foamGlint;
            gWat = gWat * (1 - foamGlint) + 242 * foamGlint;
            bWat = bWat * (1 - foamGlint) + 248 * foamGlint;
          }

          // Subtle bridge water shadow directly under bridge tiles for 3D depth
          if (tileCode === 11) {
            rWat *= 0.72;
            gWat *= 0.76;
            bWat *= 0.80;
          }

          r = r * (1 - waterAlpha) + rWat * waterAlpha;
          g = g * (1 - waterAlpha) + gWat * waterAlpha;
          b = b * (1 - waterAlpha) + bWat * waterAlpha;
        }
      }

      const edgeDist = Math.min(gx + 0.5, mapW - 0.5 - gx, gy + 0.5, mapH - 0.5 - gy);
      if (edgeDist < 0.45) {
        const edgeShade = 0.84 + 0.16 * (edgeDist / 0.45);
        r *= edgeShade;
        g *= edgeShade;
        b *= edgeShade;
      }

      data[idx] = Math.max(0, Math.min(255, Math.round(r)));
      data[idx + 1] = Math.max(0, Math.min(255, Math.round(g)));
      data[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(imgData, 0, 0);

  return {
    key: `${cx0},${cy0}`,
    sig: chunkSig,
    cx0,
    cy0,
    canvas,
    width,
    height,
    anchorX,
    anchorY,
  };
}

/**
 * Collects all visible 16x16 baked terrain chunks for either the WebGL2 GPU terrain renderer
 * or the 2D Canvas fallback, baking at most 1 nearest missing chunk per frame within a strict
 * 4.5ms time budget and skipping 100%-unexplored chunks under Fog of War.
 */
export function collectVisibleTerrainChunks(
  canvasWidth: number,
  canvasHeight: number,
  camera: CameraState,
  snapshot: WorldSnapshot,
  overrideMap?: Record<string, TerrainType>,
  isChunkExplored?: (cx0: number, cy0: number, cx1: number, cy1: number) => boolean,
): VisibleTerrainChunkDraw[] {
  const mapW = snapshot.mapWidth;
  const mapH = snapshot.mapHeight;
  const mapSeed = snapshot.mapSeed ?? snapshot.parameters.mapGeneration?.seed ?? 1011;
  const regionId = snapshot.regionId;
  const sectorId = snapshot.sectorId;
  const genConfig = snapshot.parameters.mapGeneration;
  const overrides = overrideMap ?? snapshot.terrainOverrides;

  const grassTex = getPhotorealisticGrassTextures();
  const worldSig = `${mapW}x${mapH}|${mapSeed}|${regionId ?? ''}|${sectorId ?? ''}|${computeGenSig(genConfig)}|g${grassTex.version}`;
  if (worldSig !== cachedWorldSig) {
    chunkCache.clear();
    cachedWorldSig = worldSig;
  }

  // Determine visible grid range from the 4 screen corners
  const padPx = 96;
  const cTL = screenToGrid(-padPx, -padPx, camera, canvasWidth, canvasHeight);
  const cTR = screenToGrid(canvasWidth + padPx, -padPx, camera, canvasWidth, canvasHeight);
  const cBR = screenToGrid(canvasWidth + padPx, canvasHeight + padPx, camera, canvasWidth, canvasHeight);
  const cBL = screenToGrid(-padPx, canvasHeight + padPx, camera, canvasWidth, canvasHeight);

  const minGx = Math.max(0, Math.floor(Math.min(cTL.gx, cTR.gx, cBR.gx, cBL.gx)) - 1);
  const maxGx = Math.min(mapW - 1, Math.ceil(Math.max(cTL.gx, cTR.gx, cBR.gx, cBL.gx)) + 1);
  const minGy = Math.max(0, Math.floor(Math.min(cTL.gy, cTR.gy, cBR.gy, cBL.gy)) - 1);
  const maxGy = Math.min(mapH - 1, Math.ceil(Math.max(cTL.gy, cTR.gy, cBR.gy, cBL.gy)) + 1);

  if (minGx > maxGx || minGy > maxGy) return [];

  const chunkMinX = Math.floor(minGx / CHUNK_TILES);
  const chunkMaxX = Math.floor(maxGx / CHUNK_TILES);
  const chunkMinY = Math.floor(minGy / CHUNK_TILES);
  const chunkMaxY = Math.floor(maxGy / CHUNK_TILES);

  const scale = SCALE_TO_ISO * camera.zoom;
  const halfViewW = canvasWidth * 0.5;
  const halfViewH = canvasHeight * 0.5;

  const readyDraws: VisibleTerrainChunkDraw[] = [];
  const missingCandidates: Array<{
    cx0: number;
    cy0: number;
    key: string;
    chunkSig: string;
    distSq: number;
  }> = [];

  for (let cyIdx = chunkMinY; cyIdx <= chunkMaxY; cyIdx++) {
    const cy0 = cyIdx * CHUNK_TILES;
    const cy1 = Math.min(mapH, cy0 + CHUNK_TILES);
    for (let cxIdx = chunkMinX; cxIdx <= chunkMaxX; cxIdx++) {
      const cx0 = cxIdx * CHUNK_TILES;
      const cx1 = Math.min(mapW, cx0 + CHUNK_TILES);

      // Skip chunks that are 100% unexplored pure black under Fog of War (huge CPU & VRAM savings!)
      if (isChunkExplored && !isChunkExplored(cx0, cy0, cx1, cy1)) {
        continue;
      }

      // Quick diamond frustum rejection for this chunk
      const centerPos = gridToScreen(
        (cx0 + cx1) * 0.5,
        (cy0 + cy1) * 0.5,
        camera,
        canvasWidth,
        canvasHeight,
      );
      const chunkHalfSpanX = ((cx1 - cx0) + (cy1 - cy0)) * (ISO_TILE_W * camera.zoom) * 0.35 + 120;
      const chunkHalfSpanY = ((cx1 - cx0) + (cy1 - cy0)) * (ISO_TILE_H * camera.zoom) * 0.35 + 120;
      if (
        centerPos.sx + chunkHalfSpanX < 0 ||
        centerPos.sx - chunkHalfSpanX > canvasWidth ||
        centerPos.sy + chunkHalfSpanY < 0 ||
        centerPos.sy - chunkHalfSpanY > canvasHeight
      ) {
        continue;
      }

      const key = `${cx0},${cy0}`;
      const chunkSig = computeChunkOverrideSig(cx0, cy0, cx1, cy1, overrides);
      const chunk = chunkCache.get(key);

      if (chunk && chunk.sig === chunkSig) {
        // Refresh LRU order
        chunkCache.delete(key);
        chunkCache.set(key, chunk);
        const anchorScreen = gridToScreen(cx0, cy0, camera, canvasWidth, canvasHeight);
        readyDraws.push({
          key,
          sig: chunk.sig,
          canvas: chunk.canvas,
          drawX: anchorScreen.sx - chunk.anchorX * scale,
          drawY: anchorScreen.sy - chunk.anchorY * scale,
          drawW: chunk.width * scale,
          drawH: chunk.height * scale,
        });
      } else {
        const dx = centerPos.sx - halfViewW;
        const dy = centerPos.sy - halfViewH;
        missingCandidates.push({
          cx0,
          cy0,
          key,
          chunkSig,
          distSq: dx * dx + dy * dy,
        });
      }
    }
  }

  // Bake nearest visible chunk first within strict per-frame budget (zero panning stutter!)
  if (missingCandidates.length > 0) {
    missingCandidates.sort((a, b) => a.distSq - b.distSq);
    const t0 = performance.now();
    let baked = 0;
    for (const cand of missingCandidates) {
      if (baked >= MAX_BAKES_PER_FRAME) break;
      if (baked > 0 && performance.now() - t0 >= MAX_BAKE_BUDGET_MS) break;
      const chunk = bakeTerrainChunk(
        cand.cx0,
        cand.cy0,
        mapW,
        mapH,
        overrides,
        mapSeed,
        genConfig,
        regionId,
        sectorId,
        cand.chunkSig,
        grassTex,
      );
      baked++;
      chunkCache.delete(cand.key);
      chunkCache.set(cand.key, chunk);
      while (chunkCache.size > MAX_CACHED_CHUNKS) {
        const oldestKey = chunkCache.keys().next().value;
        if (!oldestKey) break;
        chunkCache.delete(oldestKey);
      }
      const anchorScreen = gridToScreen(cand.cx0, cand.cy0, camera, canvasWidth, canvasHeight);
      readyDraws.push({
        key: cand.key,
        sig: chunk.sig,
        canvas: chunk.canvas,
        drawX: anchorScreen.sx - chunk.anchorX * scale,
        drawY: anchorScreen.sy - chunk.anchorY * scale,
        drawW: chunk.width * scale,
        drawH: chunk.height * scale,
      });
    }
  }

  return readyDraws;
}

/**
 * Draws the visible 16x16 isometric terrain chunks on 2D Canvas (used as fallback when WebGL2 is unavailable).
 */
export function drawVisibleTerrainChunks(
  ctx: CanvasRenderingContext2D,
  canvasWidth: number,
  canvasHeight: number,
  camera: CameraState,
  snapshot: WorldSnapshot,
  overrideMap?: Record<string, TerrainType>,
  isChunkExplored?: (cx0: number, cy0: number, cx1: number, cy1: number) => boolean,
): void {
  const mapW = snapshot.mapWidth;
  const mapH = snapshot.mapHeight;

  // Paint instant seamless sunlit meadow diamond underneath (covers unbaked chunks during fast pan/zoom)
  const pTop = gridToScreen(-0.5, -0.5, camera, canvasWidth, canvasHeight);
  const pRight = gridToScreen(mapW - 0.5, -0.5, camera, canvasWidth, canvasHeight);
  const pBottom = gridToScreen(mapW - 0.5, mapH - 0.5, camera, canvasWidth, canvasHeight);
  const pLeft = gridToScreen(-0.5, mapH - 0.5, camera, canvasWidth, canvasHeight);

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(pTop.sx, pTop.sy);
  ctx.lineTo(pRight.sx, pRight.sy);
  ctx.lineTo(pBottom.sx, pBottom.sy);
  ctx.lineTo(pLeft.sx, pLeft.sy);
  ctx.closePath();
  ctx.fillStyle = '#6F8736';
  ctx.fill();
  ctx.restore();

  const draws = collectVisibleTerrainChunks(
    canvasWidth,
    canvasHeight,
    camera,
    snapshot,
    overrideMap,
    isChunkExplored,
  );
  ctx.imageSmoothingEnabled = true;
  for (const d of draws) {
    ctx.drawImage(d.canvas, d.drawX, d.drawY, d.drawW, d.drawH);
  }
}

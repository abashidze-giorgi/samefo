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
const MAX_CACHED_CHUNKS = 96;
const MAX_BAKES_PER_FRAME = 6;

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

function computeGenSig(gen?: MapGenerationConfig): string {
  const g = gen ?? DEFAULT_MAP_GENERATION;
  return [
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
  chunkSig: string,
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
      const t = getEffectiveTerrainAt(gx, gy, mapW, mapH, overrides, mapSeed, genConfig, regionId);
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

  // Tiny overlap (~0.045 tile = ~1.5px) guarantees zero subpixel cracks between adjacent chunks
  const seamPad = 0.045;
  const worldGxMin = cx0 - 0.5;
  const worldGxMax = cx1 - 0.5;
  const worldGyMin = cy0 - 0.5;
  const worldGyMax = cy1 - 0.5;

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
      const warpX = (sampleValueNoise2D(gx, gy, 1.35, 311) - 0.5) * 0.42;
      const warpY = (sampleValueNoise2D(gx, gy, 1.35, 521) - 0.5) * 0.42;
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

      const addCode = (code: number, weight: number) => {
        if (code === 1) wForest += weight;
        else if (code === 2) wHill += weight;
        else if (code === 3) wQuarry += weight;
        else if (code === 4) wGold += weight;
        else if (code === 5) wCoal += weight;
        else if (code === 6) wIron += weight;
      };
      addCode(c00, w00);
      addCode(c10, w10);
      addCode(c01, w01);
      addCode(c11, w11);

      const wPlain = Math.max(0, 1 - wForest - wHill - wQuarry - wGold - wCoal - wIron);

      const macroSun = sampleValueNoise2D(gx, gy, 6.5, 11);
      const turfClump = sampleValueNoise2D(gx, gy, 1.6, 29);
      const fineTuft = sampleValueNoise2D(gx, gy, 0.4, 73);
      const grain = microHash(worldPx, worldPy);

      let r = 104 + macroSun * 30 + turfClump * 20 + (fineTuft - 0.5) * 22 + (grain - 0.5) * 16;
      let g = 154 + macroSun * 32 + turfClump * 22 + (fineTuft - 0.5) * 24 + (grain - 0.5) * 18;
      let b = 40 + macroSun * 14 + turfClump * 10 + (fineTuft - 0.5) * 12 + (grain - 0.5) * 10;

      if (wPlain > 0.7 && grain > 0.965 && turfClump > 0.55) {
        r += 26;
        g += 22;
        b += 6;
      }

      if (wForest > 0.01) {
        const fR = 62 + turfClump * 18 + (grain - 0.5) * 14;
        const fG = 104 + turfClump * 24 + (grain - 0.5) * 16;
        const fB = 34 + turfClump * 10 + (grain - 0.5) * 8;
        r = r * (1 - wForest) + fR * wForest;
        g = g * (1 - wForest) + fG * wForest;
        b = b * (1 - wForest) + fB * wForest;
      }

      if (wHill > 0.01) {
        const hL = sampleCode(x0 - 1, y0) === 2 ? 1 : 0;
        const hR = sampleCode(x0 + 1, y0) === 2 ? 1 : 0;
        const hU = sampleCode(x0, y0 - 1) === 2 ? 1 : 0;
        const hD = sampleCode(x0, y0 + 1) === 2 ? 1 : 0;
        const slopeLight = (hR + hD - hL - hU) * 0.12 + (macroSun - 0.5) * 0.25;
        const hillLift = 1 + slopeLight;

        const hRcol = (124 + turfClump * 20) * hillLift + (grain - 0.5) * 14;
        const hGcol = (162 + turfClump * 22) * hillLift + (grain - 0.5) * 16;
        const hBcol = (58 + turfClump * 12) * hillLift + (grain - 0.5) * 10;
        r = r * (1 - wHill) + hRcol * wHill;
        g = g * (1 - wHill) + hGcol * wHill;
        b = b * (1 - wHill) + hBcol * wHill;
      }

      if (wQuarry > 0.01) {
        const qEdge = smoothstep(wQuarry * 1.35);
        const qR = 148 + fineTuft * 34 + (grain - 0.5) * 22;
        const qG = 140 + fineTuft * 32 + (grain - 0.5) * 20;
        const qB = 114 + fineTuft * 26 + (grain - 0.5) * 18;
        r = r * (1 - qEdge) + qR * qEdge;
        g = g * (1 - qEdge) + qG * qEdge;
        b = b * (1 - qEdge) + qB * qEdge;
      }

      if (wGold > 0.01) {
        const dEdge = smoothstep(wGold * 1.35);
        const dR = 148 + fineTuft * 30 + (grain - 0.5) * 20;
        const dG = 124 + fineTuft * 24 + (grain - 0.5) * 18;
        const dB = 64 + fineTuft * 14 + (grain - 0.5) * 14;
        r = r * (1 - dEdge) + dR * dEdge;
        g = g * (1 - dEdge) + dG * dEdge;
        b = b * (1 - dEdge) + dB * dEdge;
      }

      if (wCoal > 0.01) {
        const dEdge = smoothstep(wCoal * 1.35);
        const dR = 68 + fineTuft * 22 + (grain - 0.5) * 18;
        const dG = 64 + fineTuft * 20 + (grain - 0.5) * 18;
        const dB = 58 + fineTuft * 18 + (grain - 0.5) * 16;
        r = r * (1 - dEdge) + dR * dEdge;
        g = g * (1 - dEdge) + dG * dEdge;
        b = b * (1 - dEdge) + dB * dEdge;
      }

      if (wIron > 0.01) {
        const dEdge = smoothstep(wIron * 1.35);
        const dR = 104 + fineTuft * 26 + (grain - 0.5) * 20;
        const dG = 108 + fineTuft * 26 + (grain - 0.5) * 20;
        const dB = 112 + fineTuft * 28 + (grain - 0.5) * 20;
        r = r * (1 - dEdge) + dR * dEdge;
        g = g * (1 - dEdge) + dG * dEdge;
        b = b * (1 - dEdge) + dB * dEdge;
      }

      // Structured Roads (7=dirt, 8=cobble, 9=royal), Rivers (10), Bridges (11)
      const tileGx = Math.round(gx);
      const tileGy = Math.round(gy);
      const tileCode = sampleCode(tileGx, tileGy);
      const localU = gx - tileGx; // -0.5..0.5
      const localV = gy - tileGy; // -0.5..0.5

      if (tileCode === 10) {
        // Georgian mountain river with muddy gravel bank fringe & deep flowing stream
        const isRiverN = sampleCode(tileGx, tileGy - 1) === 10 || sampleCode(tileGx, tileGy - 1) === 11;
        const isRiverS = sampleCode(tileGx, tileGy + 1) === 10 || sampleCode(tileGx, tileGy + 1) === 11;
        const isRiverW = sampleCode(tileGx - 1, tileGy) === 10 || sampleCode(tileGx - 1, tileGy) === 11;
        const isRiverE = sampleCode(tileGx + 1, tileGy) === 10 || sampleCode(tileGx + 1, tileGy) === 11;
        const bankDist = Math.min(
          isRiverN ? 1 : localV + 0.5,
          isRiverS ? 1 : 0.5 - localV,
          isRiverW ? 1 : localU + 0.5,
          isRiverE ? 1 : 0.5 - localU,
        );
        const wave = Math.sin(gx * 4.5 + gy * 3.1) * 0.5 + 0.5;
        if (bankDist < 0.14) {
          // Wet pebbled shoreline
          r = 96 + grain * 24;
          g = 90 + grain * 22;
          b = 72 + grain * 18;
        } else {
          const depth = smoothstep(Math.min(1, (bankDist - 0.14) * 3.2));
          r = 28 + wave * 14 + (grain - 0.5) * 10 - depth * 6;
          g = 96 + wave * 20 + (grain - 0.5) * 12 + depth * 10;
          b = 148 + wave * 24 + (grain - 0.5) * 14 + depth * 22;
        }
      } else if (tileCode === 11) {
        // Medieval Timber & Stone Bridge spanning river
        const plank = Math.sin((gx + gy) * 18) > 0 ? 10 : -8;
        const curb = Math.abs(localU) > 0.39 || Math.abs(localV) > 0.39;
        if (curb) {
          r = 98 + (grain - 0.5) * 12;
          g = 86 + (grain - 0.5) * 12;
          b = 70 + (grain - 0.5) * 10;
        } else {
          r = 152 + plank + (grain - 0.5) * 12;
          g = 114 + plank + (grain - 0.5) * 10;
          b = 68 + plank * 0.6 + (grain - 0.5) * 8;
        }
      } else if (tileCode === 7 || tileCode === 8 || tileCode === 9) {
        const edgeJitter = (fineTuft - 0.5) * 0.08;
        const hasRoadNeighbor = (dx: number, dy: number) => {
          const c = sampleCode(tileGx + dx, tileGy + dy);
          return c === 7 || c === 8 || c === 9 || c === 11;
        };
        const edgeDistRoad = Math.min(
          hasRoadNeighbor(0, -1) ? 1 : localV + 0.5,
          hasRoadNeighbor(0, 1) ? 1 : 0.5 - localV,
          hasRoadNeighbor(-1, 0) ? 1 : localU + 0.5,
          hasRoadNeighbor(1, 0) ? 1 : 0.5 - localU,
        );
        const roadBlend = smoothstep(Math.min(1, (edgeDistRoad + 0.08 + edgeJitter) * 3.8));

        if (tileCode === 7) {
          // Road Dirt (გრუნტის ვიწრო გზა): warm compacted earth & wagon rut
          const rut = Math.abs(localU) < 0.14 ? -12 : 0;
          const rDirt = 148 + rut + fineTuft * 16 + (grain - 0.5) * 18;
          const gDirt = 118 + rut + fineTuft * 14 + (grain - 0.5) * 16;
          const bDirt = 76 + rut * 0.6 + fineTuft * 10 + (grain - 0.5) * 12;
          r = r * (1 - roadBlend) + rDirt * roadBlend;
          g = g * (1 - roadBlend) + gDirt * roadBlend;
          b = b * (1 - roadBlend) + bDirt * roadBlend;
        } else if (tileCode === 8) {
          // Road Cobble (ქვაფენილის გზა): chiseled river cobble pattern
          const stoneGrid =
            Math.sin(gx * 16) * Math.cos(gy * 16) > -0.35 ? 14 : -24;
          const rCob = 142 + stoneGrid + (grain - 0.5) * 18;
          const gCob = 138 + stoneGrid + (grain - 0.5) * 18;
          const bCob = 128 + stoneGrid + (grain - 0.5) * 16;
          r = r * (1 - roadBlend) + rCob * roadBlend;
          g = g * (1 - roadBlend) + gCob * roadBlend;
          b = b * (1 - roadBlend) + bCob * roadBlend;
        } else {
          // Road Royal (სამეფო გზა): dressed sandstone flagstones + gold-ochre royal curb
          const isCurb = edgeDistRoad < 0.12;
          const slab = Math.sin(gx * 10) * Math.sin(gy * 10) > -0.6 ? 10 : -16;
          const rRoy = isCurb
            ? 206 + (grain - 0.5) * 12
            : 186 + slab + (grain - 0.5) * 14;
          const gRoy = isCurb
            ? 166 + (grain - 0.5) * 12
            : 170 + slab + (grain - 0.5) * 14;
          const bRoy = isCurb
            ? 84 + (grain - 0.5) * 10
            : 132 + slab + (grain - 0.5) * 12;
          r = r * (1 - roadBlend) + rRoy * roadBlend;
          g = g * (1 - roadBlend) + gRoy * roadBlend;
          b = b * (1 - roadBlend) + bRoy * roadBlend;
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
 * Draws the visible 16x16 isometric terrain chunks for maps up to 256x256 at 60 FPS.
 * Bakes chunks lazily (capped per frame) with an instant meadow base underneath so
 * panning, zooming, and regenerating 128x128 maps never freeze the browser.
 */
export function drawVisibleTerrainChunks(
  ctx: CanvasRenderingContext2D,
  canvasWidth: number,
  canvasHeight: number,
  camera: CameraState,
  snapshot: WorldSnapshot,
): void {
  const mapW = snapshot.mapWidth;
  const mapH = snapshot.mapHeight;
  const mapSeed = snapshot.mapSeed ?? snapshot.parameters.mapGeneration?.seed ?? 1011;
  const regionId = snapshot.regionId;
  const genConfig = snapshot.parameters.mapGeneration;
  const overrides = snapshot.terrainOverrides;

  const worldSig = `${mapW}x${mapH}|${mapSeed}|${regionId ?? ''}|${computeGenSig(genConfig)}`;
  if (worldSig !== cachedWorldSig) {
    chunkCache.clear();
    cachedWorldSig = worldSig;
  }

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
  ctx.fillStyle = '#7AA932';
  ctx.fill();
  ctx.restore();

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

  if (minGx > maxGx || minGy > maxGy) return;

  const chunkMinX = Math.floor(minGx / CHUNK_TILES);
  const chunkMaxX = Math.floor(maxGx / CHUNK_TILES);
  const chunkMinY = Math.floor(minGy / CHUNK_TILES);
  const chunkMaxY = Math.floor(maxGy / CHUNK_TILES);

  const scale = SCALE_TO_ISO * camera.zoom;
  let bakesThisFrame = 0;

  ctx.imageSmoothingEnabled = true;

  for (let cyIdx = chunkMinY; cyIdx <= chunkMaxY; cyIdx++) {
    const cy0 = cyIdx * CHUNK_TILES;
    const cy1 = Math.min(mapH, cy0 + CHUNK_TILES);
    for (let cxIdx = chunkMinX; cxIdx <= chunkMaxX; cxIdx++) {
      const cx0 = cxIdx * CHUNK_TILES;
      const cx1 = Math.min(mapW, cx0 + CHUNK_TILES);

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
      let chunk = chunkCache.get(key);

      if (!chunk || chunk.sig !== chunkSig) {
        if (bakesThisFrame < MAX_BAKES_PER_FRAME) {
          chunk = bakeTerrainChunk(
            cx0,
            cy0,
            mapW,
            mapH,
            overrides,
            mapSeed,
            genConfig,
            regionId,
            chunkSig,
          );
          bakesThisFrame++;
          chunkCache.delete(key);
          chunkCache.set(key, chunk);
          while (chunkCache.size > MAX_CACHED_CHUNKS) {
            const oldestKey = chunkCache.keys().next().value;
            if (!oldestKey) break;
            chunkCache.delete(oldestKey);
          }
        }
      } else {
        // Refresh LRU order
        chunkCache.delete(key);
        chunkCache.set(key, chunk);
      }

      if (!chunk) continue;

      const anchorScreen = gridToScreen(cx0, cy0, camera, canvasWidth, canvasHeight);
      const drawX = anchorScreen.sx - chunk.anchorX * scale;
      const drawY = anchorScreen.sy - chunk.anchorY * scale;
      ctx.drawImage(chunk.canvas, drawX, drawY, chunk.width * scale, chunk.height * scale);
    }
  }
}

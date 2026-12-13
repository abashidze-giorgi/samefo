import type { EntityInstance, GameParameters, TerrainType, WorldSnapshot } from '../core/types.ts';
import { getBuildingFootprint } from '../core/parameters.ts';
import { getEffectiveTerrainAt } from '../core/map/defaultTerrain.ts';

export type FarmWheatPhase = 'depleted' | 'sowing' | 'growing' | 'mature';

export interface FarmWheatTileData {
  gx: number;
  gy: number;
  phase: FarmWheatPhase;
  /** 0..1 progress for sowing/growing, or remaining foodRatio for mature */
  ratio: number;
  /** Farm grid center for radial harvest thinning and fence clipping */
  farmX: number;
  farmY: number;
  /** Visual fence bounds around the farm courtyard */
  fenceMinX: number;
  fenceMaxX: number;
  fenceMinY: number;
  fenceMaxY: number;
}

export interface FarmFenceBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/**
 * Exact grid-space bounds of the wooden fenced courtyard of the Adjarian farm sprite,
 * used identically for the green selection/placement diamond, plowed-soil inner cutout,
 * and preventing outer wheat stalks from poking inside the courtyard.
 */
export function getFarmFenceBounds(
  cx: number,
  cy: number,
  visualScale = 3.8,
): FarmFenceBounds {
  const scale = Math.max(0.6, Math.min(2.0, visualScale / 3.8));
  return {
    minX: cx - 0.64 * scale,
    maxX: cx + 0.96 * scale,
    minY: cy - 0.64 * scale,
    maxY: cy + 0.96 * scale,
  };
}

export function isPointInsideFarmFence(
  wx: number,
  wy: number,
  bounds: FarmFenceBounds,
  pad = 0,
): boolean {
  return (
    wx >= bounds.minX - pad &&
    wx <= bounds.maxX + pad &&
    wy >= bounds.minY - pad &&
    wy <= bounds.maxY + pad
  );
}

export function resolveFarmWheatState(
  ent: EntityInstance,
  params: GameParameters,
): { phase: FarmWheatPhase; ratio: number } {
  if (ent.sowing) {
    return {
      phase: 'sowing',
      ratio: Math.max(
        0,
        Math.min(1, 1 - ent.sowing.remainingSec / Math.max(0.1, ent.sowing.totalSec)),
      ),
    };
  }
  if (ent.reseeding) {
    return {
      phase: 'growing',
      ratio: Math.max(
        0,
        Math.min(1, 1 - ent.reseeding.remainingSec / Math.max(0.1, ent.reseeding.totalSec)),
      ),
    };
  }
  if (ent.farmDepleted) {
    return { phase: 'depleted', ratio: 0 };
  }
  const maxFood = Math.max(
    1,
    ent.farmFoodMax ?? params.mapGeneration?.farmEconomy?.initialFoodReserve ?? 600,
  );
  const remFood = Math.max(0, ent.farmFoodRemaining ?? maxFood);
  return {
    phase: remFood <= 0 ? 'depleted' : 'mature',
    ratio: Math.max(0, Math.min(1, remFood / maxFood)),
  };
}

export function buildBuildingOwnerByTile(
  entities: EntityInstance[],
  params: GameParameters,
): Map<string, string> {
  const map = new Map<string, string>();
  for (const ent of entities) {
    if (ent.entityType !== 'building') continue;
    const fp = getBuildingFootprint(params.buildings[ent.moduleId], ent.orientation);
    const cx = Math.round(ent.x);
    const cy = Math.round(ent.y);
    const minX = cx - Math.floor((fp.w - 1) / 2);
    const minY = cy - Math.floor((fp.h - 1) / 2);
    for (let dx = 0; dx < fp.w; dx++) {
      for (let dy = 0; dy < fp.h; dy++) {
        map.set(`${minX + dx},${minY + dy}`, ent.id);
      }
    }
  }
  return map;
}

/**
 * Collects every valid plain walkable tile belonging to completed farm wheat fields:
 * starts immediately outside the wooden fence (covering the 8 perimeter tiles of the
 * 3x3 footprint outside the courtyard) and extends continuously across the outer 1-tile belt,
 * leaving zero bare grass gap around the building.
 */
export function collectCompletedFarmWheatTiles(args: {
  snapshot: WorldSnapshot;
  allEntities: EntityInstance[];
  buildingOwnerByTile: Map<string, string>;
  minVisX?: number;
  maxVisX?: number;
  minVisY?: number;
  maxVisY?: number;
}): Map<string, FarmWheatTileData> {
  const { snapshot, allEntities, buildingOwnerByTile } = args;
  const params = snapshot.parameters;
  const mapW = snapshot.mapWidth;
  const mapH = snapshot.mapHeight;
  const mapSeed = snapshot.mapSeed ?? params.mapGeneration?.seed ?? 1011;
  const genConfig = params.mapGeneration;
  const regionId = snapshot.regionId;
  const sectorId = snapshot.sectorId;

  const minVisX = args.minVisX ?? 0;
  const maxVisX = args.maxVisX ?? mapW - 1;
  const minVisY = args.minVisY ?? 0;
  const maxVisY = args.maxVisY ?? mapH - 1;

  const wheatTiles = new Map<string, FarmWheatTileData>();
  const phasePriority: Record<FarmWheatPhase, number> = {
    depleted: 0,
    sowing: 1,
    growing: 2,
    mature: 3,
  };

  for (const ent of allEntities) {
    if (ent.entityType !== 'building' || ent.moduleId !== 'farm' || !ent.completed) {
      continue;
    }
    const bParams = params.buildings[ent.moduleId];
    const { w: fw, h: fh } = getBuildingFootprint(bParams);
    const fcx = Math.round(ent.x);
    const fcy = Math.round(ent.y);
    const left = fcx - Math.floor((fw - 1) / 2);
    const top = fcy - Math.floor((fh - 1) / 2);
    const right = left + fw - 1;
    const bottom = top + fh - 1;

    const { phase, ratio } = resolveFarmWheatState(ent, params);
    const fence = getFarmFenceBounds(fcx, fcy, bParams?.visualScale ?? 3.8);

    for (let ty = top - 1; ty <= bottom + 1; ty++) {
      for (let tx = left - 1; tx <= right + 1; tx++) {
        // Center tile under the farmhouse itself stays untouched
        if (tx === fcx && ty === fcy) continue;
        if (tx < 0 || ty < 0 || tx >= mapW || ty >= mapH) continue;
        if (tx < minVisX - 1 || tx > maxVisX + 1 || ty < minVisY - 1 || ty > maxVisY + 1) {
          continue;
        }
        const key = `${tx},${ty}`;
        const occupantId = buildingOwnerByTile.get(key);
        if (occupantId && occupantId !== ent.id) continue;

        const tileTerrain: TerrainType = getEffectiveTerrainAt(
          tx,
          ty,
          mapW,
          mapH,
          snapshot.terrainOverrides,
          mapSeed,
          genConfig,
          regionId,
          sectorId,
        );
        if (tileTerrain !== 'plain') continue;

        const prev = wheatTiles.get(key);
        if (
          !prev ||
          phasePriority[phase] > phasePriority[prev.phase] ||
          (phase === prev.phase && ratio > prev.ratio)
        ) {
          wheatTiles.set(key, {
            gx: tx,
            gy: ty,
            phase,
            ratio,
            farmX: fcx,
            farmY: fcy,
            fenceMinX: fence.minX,
            fenceMaxX: fence.maxX,
            fenceMinY: fence.minY,
            fenceMaxY: fence.maxY,
          });
        }
      }
    }
  }

  return wheatTiles;
}

/**
 * Resolves clicks/taps anywhere on a completed farm's plowed wheat field
 * back to the owning farm entity so players can select the farm or send workers
 * to harvest/sow by clicking directly on any wheat tile.
 */
export function pickFarmAtWheatGrid(
  gx: number,
  gy: number,
  snapshot: WorldSnapshot,
): EntityInstance | null {
  const tx = Math.round(gx);
  const ty = Math.round(gy);
  if (tx < 0 || ty < 0 || tx >= snapshot.mapWidth || ty >= snapshot.mapHeight) {
    return null;
  }

  const params = snapshot.parameters;
  const mapSeed = snapshot.mapSeed ?? params.mapGeneration?.seed ?? 1011;
  const tileTerrain = getEffectiveTerrainAt(
    tx,
    ty,
    snapshot.mapWidth,
    snapshot.mapHeight,
    snapshot.terrainOverrides,
    mapSeed,
    params.mapGeneration,
    snapshot.regionId,
    snapshot.sectorId,
  );
  if (tileTerrain !== 'plain') {
    return null;
  }

  const allEntities = Object.values(snapshot.entities);
  const buildingOwnerByTile = buildBuildingOwnerByTile(allEntities, params);
  const key = `${tx},${ty}`;
  const occupantId = buildingOwnerByTile.get(key);

  let bestFarm: EntityInstance | null = null;
  let bestDist = Infinity;

  for (const ent of allEntities) {
    if (ent.entityType !== 'building' || ent.moduleId !== 'farm' || !ent.completed) {
      continue;
    }
    if (occupantId && occupantId !== ent.id) continue;

    const bParams = params.buildings[ent.moduleId];
    const { w: fw, h: fh } = getBuildingFootprint(bParams);
    const fcx = Math.round(ent.x);
    const fcy = Math.round(ent.y);
    const left = fcx - Math.floor((fw - 1) / 2);
    const top = fcy - Math.floor((fh - 1) / 2);
    const right = left + fw - 1;
    const bottom = top + fh - 1;

    if (tx >= left - 1 && tx <= right + 1 && ty >= top - 1 && ty <= bottom + 1) {
      const dist = Math.hypot(gx - ent.x, gy - ent.y);
      if (dist < bestDist) {
        bestDist = dist;
        bestFarm = ent;
      }
    }
  }

  return bestFarm;
}

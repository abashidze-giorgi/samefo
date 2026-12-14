import {
  type EntityInstance,
  type GameParameters,
  type GlobalRegionId,
  RESOURCE_IDS,
  type ResourceBundle,
  type RoadBuildOrder,
  type RoadTerrainType,
  type TerrainType,
} from '../types.ts';
import {
  addResources,
  canAfford,
  createEmptyResources,
  getBuildingFootprint,
  getGateEntranceRoadCells,
  getRoadBuildConfig,
  subtractResources,
} from '../parameters.ts';
import {
  getEffectiveTerrainAt,
  isOreDepositTerrain,
  tileKey,
} from './defaultTerrain.ts';

export interface LineBlueprintTile {
  x: number;
  y: number;
  affordable: boolean;
  alreadySatisfied: boolean;
  unitCost: ResourceBundle;
  cumulativeCost: ResourceBundle;
}

export interface LineBlueprintPlan {
  kind: 'road' | 'wall';
  targetId: string;
  start: { x: number; y: number };
  end: { x: number; y: number };
  resolvedEnd: { x: number; y: number };
  /** Ordered resolved vertices for multi-waypoint (A -> B -> C -> D...) lines */
  resolvedWaypoints?: Array<{ x: number; y: number }>;
  tiles: LineBlueprintTile[];
  affordableTiles: Array<{ x: number; y: number }>;
  unaffordableTiles: Array<{ x: number; y: number }>;
  affordableCost: ResourceBundle;
  totalCost: ResourceBundle;
  missingForAll: ResourceBundle;
  reroutedAroundObstacle: boolean;
  error: string | null;
}

const ROAD_RANK: Record<RoadTerrainType, number> = {
  road_dirt: 1,
  road_cobble: 2,
  road_royal: 3,
};

function getRoadRank(t: TerrainType): number {
  if (t === 'road_dirt') return 1;
  if (t === 'road_cobble') return 2;
  if (t === 'road_royal') return 3;
  return 0;
}

function buildBlockedTileSet(args: {
  kind: 'road' | 'wall';
  targetId: string;
  entities: Record<string, EntityInstance>;
  params: GameParameters;
}): Set<string> {
  const blocked = new Set<string>();
  const gap =
    args.kind === 'wall'
      ? Math.max(0, Math.round(args.params.general.buildingMinSpacingTiles ?? 1))
      : 0;
  const selfParams =
    args.kind === 'wall' ? args.params.buildings[args.targetId] : undefined;

  for (const entity of Object.values(args.entities)) {
    if (entity.entityType !== 'building') continue;
    const bParams = args.params.buildings[entity.moduleId];
    const fp = getBuildingFootprint(bParams, entity.orientation);
    const minX = Math.round(entity.x) - Math.floor((fp.w - 1) / 2);
    const maxX = minX + fp.w - 1;
    const minY = Math.round(entity.y) - Math.floor((fp.h - 1) / 2);
    const maxY = minY + fp.h - 1;

    const effectiveGap =
      args.kind === 'wall' && !(selfParams?.allowAdjacentWall && bParams?.allowAdjacentWall)
        ? gap
        : 0;

    const gateArchKeys =
      args.kind === 'road' && bParams?.isGate
        ? new Set(
            getGateEntranceRoadCells(
              Math.round(entity.x),
              Math.round(entity.y),
              entity.orientation ?? 'ew',
              bParams.footprintW,
              bParams.footprintH,
            ).archTiles.map((c) => tileKey(c.x, c.y)),
          )
        : null;

    for (let x = minX - effectiveGap; x <= maxX + effectiveGap; x++) {
      for (let y = minY - effectiveGap; y <= maxY + effectiveGap; y++) {
        // Allow road lines to run straight through any gate's center archway (1-lane wood or 2-lane stone)
        if (gateArchKeys?.has(tileKey(x, y))) {
          continue;
        }
        blocked.add(tileKey(x, y));
      }
    }
  }
  return blocked;
}

/**
 * Shared A* obstacle-avoiding line blueprint planner for Roads (village/cobble/royal)
 * and Fortification Walls (palisade / stone_wall).
 *
 * - Routes smoothly from Start -> End in all 8 directions (vertical, horizontal, diagonals & corners).
 * - Automatically detours around forests, mountains, rivers, quarries, ore deposits, and buildings.
 * - Computes live cumulative resource affordability: GREEN up to wallet limit, RED beyond.
 */
export function planLineBlueprint(args: {
  kind: 'road' | 'wall';
  targetId: string;
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  wallet: ResourceBundle;
  mapWidth: number;
  mapHeight: number;
  terrainOverrides: Record<string, TerrainType>;
  entities: Record<string, EntityInstance>;
  roadBuilds?: RoadBuildOrder[];
  params: GameParameters;
  mapSeed?: number;
  regionId?: GlobalRegionId;
  sectorId?: string;
  maxTiles?: number;
}): LineBlueprintPlan {
  const {
    kind,
    targetId,
    mapWidth,
    mapHeight,
    terrainOverrides,
    entities,
    roadBuilds = [],
    params,
    mapSeed,
    regionId,
    sectorId,
    wallet,
  } = args;

  const maxTiles = Math.max(10, Math.min(180, args.maxTiles ?? 120));
  const sx = Math.max(0, Math.min(mapWidth - 1, Math.round(args.startX)));
  const sy = Math.max(0, Math.min(mapHeight - 1, Math.round(args.startY)));
  const ex = Math.max(0, Math.min(mapWidth - 1, Math.round(args.endX)));
  const ey = Math.max(0, Math.min(mapHeight - 1, Math.round(args.endY)));

  const emptyPlan = (error: string | null): LineBlueprintPlan => ({
    kind,
    targetId,
    start: { x: sx, y: sy },
    end: { x: ex, y: ey },
    resolvedEnd: { x: ex, y: ey },
    tiles: [],
    affordableTiles: [],
    unaffordableTiles: [],
    affordableCost: createEmptyResources(),
    totalCost: createEmptyResources(),
    missingForAll: createEmptyResources(),
    reroutedAroundObstacle: false,
    error,
  });

  const targetRoadTier =
    kind === 'road' ? (targetId as RoadTerrainType) : null;
  const targetRoadRank = targetRoadTier ? ROAD_RANK[targetRoadTier] ?? 1 : 0;

  const perTileCost: ResourceBundle =
    kind === 'road' && targetRoadTier
      ? getRoadBuildConfig(params, targetRoadTier).cost
      : (() => {
          const c = createEmptyResources();
          const raw = params.buildings[targetId]?.cost;
          if (raw) {
            for (const rid of RESOURCE_IDS) {
              c[rid] = Math.max(0, Math.round(raw[rid] ?? 0));
            }
          }
          return c;
        })();

  const blockedBuildings = buildBlockedTileSet({
    kind,
    targetId,
    entities,
    params,
  });

  const pendingRoadRankByKey = new Map<string, number>();
  if (kind === 'road') {
    for (const rb of roadBuilds) {
      const k = tileKey(rb.gridX, rb.gridY);
      const r = ROAD_RANK[rb.targetTerrain] ?? 1;
      pendingRoadRankByKey.set(k, Math.max(pendingRoadRankByKey.get(k) ?? 0, r));
    }
  }

  const terrainCache = new Map<string, TerrainType>();
  const getTerrain = (gx: number, gy: number): TerrainType => {
    const k = tileKey(gx, gy);
    const cached = terrainCache.get(k);
    if (cached) return cached;
    const t = getEffectiveTerrainAt(
      gx,
      gy,
      mapWidth,
      mapHeight,
      terrainOverrides,
      mapSeed,
      params.mapGeneration,
      regionId,
      sectorId,
    );
    terrainCache.set(k, t);
    return t;
  };

  const isTileBuildable = (gx: number, gy: number): boolean => {
    if (gx < 0 || gy < 0 || gx >= mapWidth || gy >= mapHeight) return false;
    const k = tileKey(gx, gy);
    if (blockedBuildings.has(k)) return false;
    const t = getTerrain(gx, gy);
    if (isOreDepositTerrain(t)) return false;

    if (kind === 'road') {
      if (t === 'plain' || t === 'hill') return true;
      const r = getRoadRank(t);
      // Allow passing over or upgrading any existing road (higher-or-equal tier costs 0)
      return r > 0;
    }

    // Wall (palisade / stone_wall) — roads NEVER block walls!
    return Boolean(params.terrain[t]?.buildable || getRoadRank(t) > 0);
  };

  const isTileAlreadySatisfied = (gx: number, gy: number): boolean => {
    if (kind !== 'road') return false;
    const t = getTerrain(gx, gy);
    const currentRank = Math.max(
      getRoadRank(t),
      pendingRoadRankByKey.get(tileKey(gx, gy)) ?? 0,
    );
    return currentRank >= targetRoadRank;
  };

  if (!isTileBuildable(sx, sy)) {
    return emptyPlan('საწყისი წერტილი დაბრკოლებულია (აირჩიე თავისუფალი ადგილი).');
  }

  // If the cursor end tile is blocked (forest, building, mountain, river), snap to nearest buildable tile
  let resolvedEx = ex;
  let resolvedEy = ey;
  if (!isTileBuildable(resolvedEx, resolvedEy)) {
    let bestDist = Infinity;
    let found = false;
    for (let radius = 1; radius <= 6 && !found; radius++) {
      for (let dy = -radius; dy <= radius; dy++) {
        for (let dx = -radius; dx <= radius; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== radius) continue;
          const cx = ex + dx;
          const cy = ey + dy;
          if (!isTileBuildable(cx, cy)) continue;
          const d = Math.hypot(cx - ex, cy - ey) + Math.hypot(cx - sx, cy - sy) * 0.05;
          if (d < bestDist) {
            bestDist = d;
            resolvedEx = cx;
            resolvedEy = cy;
            found = true;
          }
        }
      }
    }
    if (!found) {
      return emptyPlan('დანიშნულების წერტილთან მისასვლელი თავისუფალი უჯრა ვერ მოიძებნა.');
    }
  }

  // Fast bounded 8-directional A* search (cardinal + diagonal + gentle turn penalty for crisp lines & corners)
  const pad = 20;
  const minBoundX = Math.max(0, Math.min(sx, resolvedEx) - pad);
  const maxBoundX = Math.min(mapWidth - 1, Math.max(sx, resolvedEx) + pad);
  const minBoundY = Math.max(0, Math.min(sy, resolvedEy) - pad);
  const maxBoundY = Math.min(mapHeight - 1, Math.max(sy, resolvedEy) + pad);

  const dirs: ReadonlyArray<readonly [number, number, number]> = [
    [1, 0, 1],
    [-1, 0, 1],
    [0, 1, 1],
    [0, -1, 1],
    [1, 1, Math.SQRT2],
    [1, -1, Math.SQRT2],
    [-1, 1, Math.SQRT2],
    [-1, -1, Math.SQRT2],
  ];

  interface AStarNode {
    x: number;
    y: number;
    g: number;
    f: number;
    dirIdx: number;
    parentKey: string | null;
  }

  const startKey = tileKey(sx, sy);
  const endKey = tileKey(resolvedEx, resolvedEy);

  const gScore = new Map<string, number>();
  const cameFrom = new Map<string, { x: number; y: number }>();
  const closed = new Set<string>();
  const open: AStarNode[] = [];

  const heuristic = (x: number, y: number): number => {
    const adx = Math.abs(x - resolvedEx);
    const ady = Math.abs(y - resolvedEy);
    const octile = Math.max(adx, ady) + (Math.SQRT2 - 1) * Math.min(adx, ady);
    // Tiny cross-product tie-breaker keeps straight & diagonal runs tidy
    const dx1 = x - resolvedEx;
    const dy1 = y - resolvedEy;
    const dx2 = sx - resolvedEx;
    const dy2 = sy - resolvedEy;
    const cross = Math.abs(dx1 * dy2 - dx2 * dy1);
    return octile + cross * 0.001;
  };

  gScore.set(startKey, 0);
  open.push({
    x: sx,
    y: sy,
    g: 0,
    f: heuristic(sx, sy),
    dirIdx: -1,
    parentKey: null,
  });

  let reachedEnd = sx === resolvedEx && sy === resolvedEy;
  let bestFallbackKey = startKey;
  let bestFallbackH = heuristic(sx, sy);
  let expanded = 0;
  const MAX_EXPANDED = 2600;

  while (open.length > 0 && expanded < MAX_EXPANDED && !reachedEnd) {
    // Pop lowest f
    let bestIdx = 0;
    for (let i = 1; i < open.length; i++) {
      if (open[i].f < open[bestIdx].f) bestIdx = i;
    }
    const cur = open[bestIdx];
    open[bestIdx] = open[open.length - 1];
    open.pop();

    const ck = tileKey(cur.x, cur.y);
    if (closed.has(ck)) continue;
    closed.add(ck);
    expanded++;

    const curH = heuristic(cur.x, cur.y);
    if (curH < bestFallbackH) {
      bestFallbackH = curH;
      bestFallbackKey = ck;
    }

    if (ck === endKey) {
      reachedEnd = true;
      break;
    }

    for (let dIdx = 0; dIdx < dirs.length; dIdx++) {
      const [dx, dy, stepCost] = dirs[dIdx];
      const nx = cur.x + dx;
      const ny = cur.y + dy;
      if (nx < minBoundX || nx > maxBoundX || ny < minBoundY || ny > maxBoundY) {
        continue;
      }
      const nk = tileKey(nx, ny);
      if (closed.has(nk)) continue;
      if (!isTileBuildable(nx, ny)) continue;

      // Prevent diagonal squeezing between two blocked corner-touching obstacles
      if (dx !== 0 && dy !== 0) {
        const sideA = isTileBuildable(cur.x + dx, cur.y);
        const sideB = isTileBuildable(cur.x, cur.y + dy);
        if (!sideA && !sideB) continue;
      }

      const turnCost = cur.dirIdx !== -1 && cur.dirIdx !== dIdx ? 0.09 : 0;
      const tentativeG = cur.g + stepCost + turnCost;
      const prevG = gScore.get(nk);
      if (prevG === undefined || tentativeG < prevG) {
        gScore.set(nk, tentativeG);
        cameFrom.set(nk, { x: cur.x, y: cur.y });
        open.push({
          x: nx,
          y: ny,
          g: tentativeG,
          f: tentativeG + heuristic(nx, ny),
          dirIdx: dIdx,
          parentKey: ck,
        });
      }
    }
  }

  // Reconstruct path from start -> end (or closest reachable tile if completely enclosed)
  const finalTargetKey = reachedEnd ? endKey : bestFallbackKey;
  const rawPath: Array<{ x: number; y: number }> = [];
  let traceKey: string | null = finalTargetKey;
  let safety = 0;
  while (traceKey && safety < 500) {
    safety++;
    const [pxStr, pyStr] = traceKey.split(',');
    rawPath.push({ x: Number(pxStr), y: Number(pyStr) });
    if (traceKey === startKey) break;
    const prev = cameFrom.get(traceKey);
    traceKey = prev ? tileKey(prev.x, prev.y) : null;
  }
  rawPath.reverse();

  const trimmedPath = rawPath.slice(0, maxTiles);
  const lastTile = trimmedPath[trimmedPath.length - 1] ?? { x: sx, y: sy };
  const chebyshevSteps = Math.max(Math.abs(lastTile.x - sx), Math.abs(lastTile.y - sy)) + 1;
  const reroutedAroundObstacle =
    trimmedPath.length > chebyshevSteps ||
    resolvedEx !== ex ||
    resolvedEy !== ey ||
    !reachedEnd;

  // Compute live cumulative affordability from Start -> End
  let remainingWallet: ResourceBundle = { ...wallet };
  let runningTotalCost = createEmptyResources();
  let affordableCost = createEmptyResources();
  let stillAffording = true;

  const tiles: LineBlueprintTile[] = [];
  const affordableTiles: Array<{ x: number; y: number }> = [];
  const unaffordableTiles: Array<{ x: number; y: number }> = [];

  for (const pt of trimmedPath) {
    const satisfied = isTileAlreadySatisfied(pt.x, pt.y);
    const unitCost = satisfied ? createEmptyResources() : { ...perTileCost };
    runningTotalCost = addResources(runningTotalCost, unitCost);

    let affordable = false;
    if (satisfied) {
      affordable = stillAffording;
    } else if (stillAffording && canAfford(remainingWallet, unitCost)) {
      remainingWallet = subtractResources(remainingWallet, unitCost);
      affordableCost = addResources(affordableCost, unitCost);
      affordable = true;
      affordableTiles.push({ x: pt.x, y: pt.y });
    } else {
      stillAffording = false;
      affordable = false;
      unaffordableTiles.push({ x: pt.x, y: pt.y });
    }

    tiles.push({
      x: pt.x,
      y: pt.y,
      affordable,
      alreadySatisfied: satisfied,
      unitCost,
      cumulativeCost: { ...runningTotalCost },
    });
  }

  const missingForAll = createEmptyResources();
  for (const rid of RESOURCE_IDS) {
    const need = runningTotalCost[rid] ?? 0;
    const have = wallet[rid] ?? 0;
    missingForAll[rid] = Math.max(0, Math.ceil(need - have));
  }

  return {
    kind,
    targetId,
    start: { x: sx, y: sy },
    end: { x: ex, y: ey },
    resolvedEnd: lastTile,
    resolvedWaypoints: [
      { x: sx, y: sy },
      ...(lastTile.x !== sx || lastTile.y !== sy ? [lastTile] : []),
    ],
    tiles,
    affordableTiles,
    unaffordableTiles,
    affordableCost,
    totalCost: runningTotalCost,
    missingForAll,
    reroutedAroundObstacle,
    error: null,
  };
}

/**
 * Multi-waypoint (A -> B -> C -> D ...) obstacle-avoiding line blueprint planner
 * for Roads and Fortification Walls. Chains consecutive A* segments from each
 * resolved vertex to the next, deduplicates shared/crossing tiles, and computes
 * one unified cumulative wallet affordability pass across the entire chain.
 */
export function planMultiSegmentLineBlueprint(args: {
  kind: 'road' | 'wall';
  targetId: string;
  waypoints: Array<{ x: number; y: number }>;
  wallet: ResourceBundle;
  mapWidth: number;
  mapHeight: number;
  terrainOverrides: Record<string, TerrainType>;
  entities: Record<string, EntityInstance>;
  roadBuilds?: RoadBuildOrder[];
  params: GameParameters;
  mapSeed?: number;
  regionId?: GlobalRegionId;
  sectorId?: string;
  maxTiles?: number;
}): LineBlueprintPlan {
  const {
    kind,
    targetId,
    waypoints,
    wallet,
    mapWidth,
    mapHeight,
    terrainOverrides,
    entities,
    roadBuilds = [],
    params,
    mapSeed,
    regionId,
    sectorId,
  } = args;

  const maxTotalTiles = Math.max(20, Math.min(360, args.maxTiles ?? 260));

  if (waypoints.length === 0) {
    return {
      kind,
      targetId,
      start: { x: 0, y: 0 },
      end: { x: 0, y: 0 },
      resolvedEnd: { x: 0, y: 0 },
      resolvedWaypoints: [],
      tiles: [],
      affordableTiles: [],
      unaffordableTiles: [],
      affordableCost: createEmptyResources(),
      totalCost: createEmptyResources(),
      missingForAll: createEmptyResources(),
      reroutedAroundObstacle: false,
      error: null,
    };
  }

  if (waypoints.length === 1) {
    const p0 = waypoints[0];
    const single = planLineBlueprint({
      kind,
      targetId,
      startX: p0.x,
      startY: p0.y,
      endX: p0.x,
      endY: p0.y,
      wallet,
      mapWidth,
      mapHeight,
      terrainOverrides,
      entities,
      roadBuilds,
      params,
      mapSeed,
      regionId,
      sectorId,
      maxTiles: maxTotalTiles,
    });
    return {
      ...single,
      resolvedWaypoints: single.tiles.length > 0 ? [single.tiles[0]] : [p0],
    };
  }

  // Chain consecutive A* segments from each resolved waypoint to the next
  const combinedTiles: Array<{ x: number; y: number; alreadySatisfied: boolean; unitCost: ResourceBundle }> = [];
  const seenKeys = new Set<string>();
  const resolvedWaypoints: Array<{ x: number; y: number }> = [];
  let anyRerouted = false;
  let currentStart = waypoints[0];

  for (let i = 0; i < waypoints.length - 1; i++) {
    const nextTarget = waypoints[i + 1];
    const seg = planLineBlueprint({
      kind,
      targetId,
      startX: currentStart.x,
      startY: currentStart.y,
      endX: nextTarget.x,
      endY: nextTarget.y,
      wallet,
      mapWidth,
      mapHeight,
      terrainOverrides,
      entities,
      roadBuilds,
      params,
      mapSeed,
      regionId,
      sectorId,
      maxTiles: 160,
    });

    if (seg.error && i === 0) {
      return {
        ...seg,
        resolvedWaypoints: [waypoints[0]],
      };
    }
    if (seg.tiles.length === 0) {
      continue;
    }

    if (i === 0) {
      resolvedWaypoints.push({ x: seg.tiles[0].x, y: seg.tiles[0].y });
    }
    resolvedWaypoints.push({ x: seg.resolvedEnd.x, y: seg.resolvedEnd.y });
    if (seg.reroutedAroundObstacle) anyRerouted = true;

    for (const t of seg.tiles) {
      if (combinedTiles.length >= maxTotalTiles) break;
      const k = tileKey(t.x, t.y);
      if (seenKeys.has(k)) continue;
      seenKeys.add(k);
      combinedTiles.push({
        x: t.x,
        y: t.y,
        alreadySatisfied: t.alreadySatisfied,
        unitCost: t.unitCost,
      });
    }

    currentStart = seg.resolvedEnd;
    if (combinedTiles.length >= maxTotalTiles) break;
  }

  // Unified cumulative affordability pass from Waypoint A through final Waypoint
  let remainingWallet: ResourceBundle = { ...wallet };
  let runningTotalCost = createEmptyResources();
  let affordableCost = createEmptyResources();
  let stillAffording = true;

  const tiles: LineBlueprintTile[] = [];
  const affordableTiles: Array<{ x: number; y: number }> = [];
  const unaffordableTiles: Array<{ x: number; y: number }> = [];

  for (const pt of combinedTiles) {
    runningTotalCost = addResources(runningTotalCost, pt.unitCost);
    let affordable = false;
    if (pt.alreadySatisfied) {
      affordable = stillAffording;
    } else if (stillAffording && canAfford(remainingWallet, pt.unitCost)) {
      remainingWallet = subtractResources(remainingWallet, pt.unitCost);
      affordableCost = addResources(affordableCost, pt.unitCost);
      affordable = true;
      affordableTiles.push({ x: pt.x, y: pt.y });
    } else {
      stillAffording = false;
      affordable = false;
      unaffordableTiles.push({ x: pt.x, y: pt.y });
    }

    tiles.push({
      x: pt.x,
      y: pt.y,
      affordable,
      alreadySatisfied: pt.alreadySatisfied,
      unitCost: pt.unitCost,
      cumulativeCost: { ...runningTotalCost },
    });
  }

  const missingForAll = createEmptyResources();
  for (const rid of RESOURCE_IDS) {
    const need = runningTotalCost[rid] ?? 0;
    const have = wallet[rid] ?? 0;
    missingForAll[rid] = Math.max(0, Math.ceil(need - have));
  }

  const first = tiles[0] ?? waypoints[0];
  const last = tiles[tiles.length - 1] ?? waypoints[waypoints.length - 1];

  return {
    kind,
    targetId,
    start: { x: first.x, y: first.y },
    end: waypoints[waypoints.length - 1],
    resolvedEnd: { x: last.x, y: last.y },
    resolvedWaypoints,
    tiles,
    affordableTiles,
    unaffordableTiles,
    affordableCost,
    totalCost: runningTotalCost,
    missingForAll,
    reroutedAroundObstacle: anyRerouted,
    error: null,
  };
}

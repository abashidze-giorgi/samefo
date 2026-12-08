import rawParameters from '../../config/game-parameters.json' with { type: 'json' };
import {
  type BuildingParam,
  type DiplomaticRelation,
  type EntityInstance,
  type GameParameters,
  type GlobalRegionId,
  type MapClusterRange,
  type MapDepositRange,
  type PlayerState,
  RESOURCE_IDS,
  type ResourceBundle,
  type ResourceId,
  type TechnologyEffectKind,
  type TerrainType,
  type UnitBranch,
  type UnitCombatStance,
} from './types.ts';
import {
  DEFAULT_MAP_GENERATION,
  getEffectiveTerrainAt,
  isOreDepositTerrain,
} from './map/defaultTerrain.ts';

export const UNIT_STANCE_LABELS: Record<UnitCombatStance, string> = {
  stand_ground: 'დარაჯი',
  pursuit: 'ადევნება',
  defend_area: 'პოზიციის დაცვა',
  self_defense: 'თავდაცვა',
  skirmish: 'თავის არიდება',
  patrol: 'პატრული',
};

export function getDefaultUnitStance(
  branch: UnitBranch | undefined,
): UnitCombatStance {
  if (branch === 'ranged') return 'skirmish';
  if (branch === 'infantry' || branch === 'cavalry') return 'pursuit';
  return 'self_defense';
}

export function getDefaultParameters(): GameParameters {
  return JSON.parse(JSON.stringify(rawParameters)) as GameParameters;
}

export function createEmptyResources(): ResourceBundle {
  return {
    food: 0,
    wood: 0,
    stone: 0,
    iron: 0,
    gold: 0,
    coal: 0,
  };
}

export function createStartingResources(params: GameParameters): ResourceBundle {
  const bundle = createEmptyResources();
  for (const id of RESOURCE_IDS) {
    bundle[id] = Math.max(0, Number(params.resources[id]?.startingAmount ?? 0));
  }
  return bundle;
}

export function canAfford(
  wallet: ResourceBundle,
  cost: ResourceBundle,
): boolean {
  return RESOURCE_IDS.every((id) => (wallet[id] ?? 0) >= (cost[id] ?? 0));
}

export function subtractResources(
  wallet: ResourceBundle,
  cost: ResourceBundle,
): ResourceBundle {
  const next = { ...wallet };
  for (const id of RESOURCE_IDS) {
    next[id] = Math.max(0, (next[id] ?? 0) - (cost[id] ?? 0));
  }
  return next;
}

export function addResources(
  wallet: ResourceBundle,
  delta: ResourceBundle,
): ResourceBundle {
  const next = { ...wallet };
  for (const id of RESOURCE_IDS) {
    next[id] = (next[id] ?? 0) + (delta[id] ?? 0);
  }
  return next;
}

export function hasNonZeroResources(bundle: ResourceBundle): boolean {
  return RESOURCE_IDS.some((id) => (bundle[id] ?? 0) > 0);
}

export function formatResourceCost(
  bundle: ResourceBundle,
  params: GameParameters,
): Array<{ id: ResourceId; name: string; amount: number; color: string }> {
  return RESOURCE_IDS.filter((id) => (bundle[id] ?? 0) > 0).map((id) => ({
    id,
    name: params.resources[id]?.name ?? id,
    amount: Math.round(bundle[id]),
    color: params.resources[id]?.color ?? '#D99B26',
  }));
}

export const MARKET_TRADE_QUANTITIES = [10, 50, 100, 500, 1000] as const;

export const MARKET_BASE_WEIGHTS: Record<ResourceId, number> = {
  food: 1.0,
  wood: 1.0,
  stone: 1.35,
  coal: 1.85,
  iron: 2.25,
  gold: 3.0,
};

export const MARKET_MIN_RATE = 0.35;
export const MARKET_MAX_RATE = 2.8;
export const MARKET_FEE_FACTOR = 0.86;

export function createDefaultMarketRates(): Record<ResourceId, number> {
  return {
    food: 1,
    wood: 1,
    stone: 1,
    iron: 1,
    gold: 1,
    coal: 1,
  };
}

export interface MarketTradeQuote {
  sellResourceId: ResourceId;
  buyResourceId: ResourceId;
  sellAmount: number;
  receiveAmount: number;
  effectiveRatePer100: number;
  sellPriceIndex: number;
  buyPriceIndex: number;
  nextRates: Record<ResourceId, number>;
}

/**
 * Cossacks-style dynamic market exchange quote & post-trade rate transition:
 * - Selling a resource drives its price index down; buying a resource drives its price index up.
 * - Integrates in 10-unit steps so trading 1000 at once equals 10x100 trades (no batching exploit).
 */
export function calculateMarketTradeQuote(args: {
  sellResourceId: ResourceId;
  buyResourceId: ResourceId;
  sellAmount: number;
  marketRates?: Partial<Record<ResourceId, number>> | null;
}): MarketTradeQuote {
  const { sellResourceId, buyResourceId } = args;
  const sellAmount = Math.max(10, Math.min(1000, Math.round(args.sellAmount)));
  const baseRates = createDefaultMarketRates();
  const currentRates: Record<ResourceId, number> = {
    ...baseRates,
    ...(args.marketRates ?? {}),
  };
  for (const id of RESOURCE_IDS) {
    const val = Number(currentRates[id]);
    currentRates[id] = Number.isFinite(val)
      ? Math.max(MARKET_MIN_RATE, Math.min(MARKET_MAX_RATE, val))
      : 1;
  }

  const startSellRate = currentRates[sellResourceId];
  const startBuyRate = currentRates[buyResourceId];

  if (sellResourceId === buyResourceId) {
    return {
      sellResourceId,
      buyResourceId,
      sellAmount,
      receiveAmount: sellAmount,
      effectiveRatePer100: 100,
      sellPriceIndex: Math.round(startSellRate * 100),
      buyPriceIndex: Math.round(startBuyRate * 100),
      nextRates: currentRates,
    };
  }

  const nextRates = { ...currentRates };
  const sellBase = MARKET_BASE_WEIGHTS[sellResourceId] ?? 1;
  const buyBase = MARKET_BASE_WEIGHTS[buyResourceId] ?? 1;

  let remaining = sellAmount;
  let totalReceivedRaw = 0;

  while (remaining > 0) {
    const step = Math.min(10, remaining);
    const sRate = nextRates[sellResourceId];
    const bRate = nextRates[buyResourceId];

    const stepValue = step * sellBase * sRate * MARKET_FEE_FACTOR;
    const stepBought = stepValue / Math.max(0.05, buyBase * bRate);
    totalReceivedRaw += stepBought;

    const scale = step / 10;
    nextRates[sellResourceId] = Math.max(
      MARKET_MIN_RATE,
      Number((sRate * Math.pow(0.9935, scale)).toFixed(4)),
    );
    nextRates[buyResourceId] = Math.min(
      MARKET_MAX_RATE,
      Number((bRate * Math.pow(1.0075, scale)).toFixed(4)),
    );

    remaining -= step;
  }

  const receiveAmount = Math.max(1, Math.round(totalReceivedRaw));
  const effectiveRatePer100 = Math.max(
    1,
    Math.round((totalReceivedRaw / sellAmount) * 100),
  );

  return {
    sellResourceId,
    buyResourceId,
    sellAmount,
    receiveAmount,
    effectiveRatePer100,
    sellPriceIndex: Math.round(startSellRate * 100),
    buyPriceIndex: Math.round(startBuyRate * 100),
    nextRates,
  };
}

export function getBuildingUpgradeCost(
  bParams: BuildingParam,
  currentLevel: number,
): ResourceBundle {
  const stepIndex = Math.max(0, currentLevel - 1);
  const mult = Math.pow(Math.max(1, bParams.upgradeCostMultiplier || 1.5), stepIndex);
  const out = createEmptyResources();
  for (const id of RESOURCE_IDS) {
    out[id] = Math.round((bParams.upgradeBaseCost?.[id] ?? 0) * mult);
  }
  return out;
}

export function getBuildingFootprint(
  bParams: BuildingParam | undefined,
): { w: number; h: number } {
  return {
    w: Math.max(1, Math.round(bParams?.footprintW ?? 2)),
    h: Math.max(1, Math.round(bParams?.footprintH ?? 2)),
  };
}

export function getBuildingRadius(bParams: BuildingParam | undefined): number {
  const { w, h } = getBuildingFootprint(bParams);
  return Math.max(w, h) * 0.55;
}

export function getFootprintCells(
  cx: number,
  cy: number,
  footprintW: number,
  footprintH: number,
): Array<{ x: number; y: number }> {
  const minX = cx - Math.floor((footprintW - 1) / 2);
  const minY = cy - Math.floor((footprintH - 1) / 2);
  const cells: Array<{ x: number; y: number }> = [];
  for (let dx = 0; dx < footprintW; dx++) {
    for (let dy = 0; dy < footprintH; dy++) {
      cells.push({ x: minX + dx, y: minY + dy });
    }
  }
  return cells;
}

/**
 * Shared authoritative building placement check used identically by server validation
 * and client isometric placement ghost preview:
 * - Enforces map bounds
 * - Enforces strict ore-deposit placement for mines (gold/coal/iron) and blocks regular buildings on ore
 * - Enforces no overlap AND mandatory building-to-building spacing gap (default 1 tile)
 */
export function validateBuildingPlacementShared(args: {
  gx: number;
  gy: number;
  buildingModuleId: string;
  mapWidth: number;
  mapHeight: number;
  terrainOverrides: Record<string, TerrainType>;
  entities: Record<string, EntityInstance>;
  params: GameParameters;
  mapSeed?: number;
  regionId?: GlobalRegionId;
}): { ok: boolean; error?: string } {
  const {
    gx,
    gy,
    buildingModuleId,
    mapWidth,
    mapHeight,
    terrainOverrides,
    entities,
    params,
    mapSeed,
    regionId,
  } = args;
  const bParams = params.buildings[buildingModuleId];
  if (!bParams) return { ok: false, error: 'უცნობი შენობა.' };

  const { w, h } = getBuildingFootprint(bParams);
  const cells = getFootprintCells(gx, gy, w, h);
  const requiredTerrain = bParams.requiredTerrain ?? null;

  let matchedRequiredOre = false;

  for (const c of cells) {
    if (c.x < 0 || c.y < 0 || c.x >= mapWidth || c.y >= mapHeight) {
      return {
        ok: false,
        error: `შენობა (${w}×${h}) რუკის საზღვრებს სცდება.`,
      };
    }

    const terrain = getEffectiveTerrainAt(
      c.x,
      c.y,
      mapWidth,
      mapHeight,
      terrainOverrides,
      mapSeed,
      params.mapGeneration,
      regionId,
    );
    const terrainName = params.terrain[terrain]?.name ?? terrain;

    if (requiredTerrain) {
      // Mine placement: every cell must be either its required ore deposit or open buildable terrain (plain/hill)
      if (terrain === requiredTerrain) {
        matchedRequiredOre = true;
      } else if (isOreDepositTerrain(terrain)) {
        const reqName = params.terrain[requiredTerrain]?.name ?? requiredTerrain;
        return {
          ok: false,
          error: `${bParams.shortName} იდგმება მხოლოდ ${reqName}-ზე (აქ ${terrainName}ა).`,
        };
      } else if (!params.terrain[terrain]?.buildable) {
        return {
          ok: false,
          error: `ამ ადგილას (${terrainName}) ${bParams.shortName} ვერ დაიდგმება.`,
        };
      }
    } else {
      // Regular non-mine building: cannot be placed on ore deposits or unbuildable terrain
      if (isOreDepositTerrain(terrain)) {
        return {
          ok: false,
          error: `${terrainName}-ზე მხოლოდ შესაბამისი შახტა იდგმება.`,
        };
      }
      if (!params.terrain[terrain]?.buildable) {
        return {
          ok: false,
          error: `ამ ადგილას (${terrainName}) მშენებლობა შეუძლებელია.`,
        };
      }
    }
  }

  if (requiredTerrain && !matchedRequiredOre) {
    const reqName = params.terrain[requiredTerrain]?.name ?? requiredTerrain;
    return {
      ok: false,
      error: `${bParams.shortName} იდგმება მხოლოდ ${reqName}-ზე.`,
    };
  }

  const gap = Math.max(0, Math.round(params.general.buildingMinSpacingTiles ?? 1));
  const minX = gx - Math.floor((w - 1) / 2);
  const maxX = minX + w - 1;
  const minY = gy - Math.floor((h - 1) / 2);
  const maxY = minY + h - 1;

  for (const other of Object.values(entities)) {
    if (other.entityType !== 'building') continue;
    const otherFp = getBuildingFootprint(params.buildings[other.moduleId]);
    const ox0 = Math.round(other.x) - Math.floor((otherFp.w - 1) / 2);
    const ox1 = ox0 + otherFp.w - 1;
    const oy0 = Math.round(other.y) - Math.floor((otherFp.h - 1) / 2);
    const oy1 = oy0 + otherFp.h - 1;

    const overlapsDirectly =
      minX <= ox1 && maxX >= ox0 && minY <= oy1 && maxY >= oy0;
    if (overlapsDirectly) {
      return {
        ok: false,
        error: 'ეს ადგილი უკვე დაკავებულია სხვა შენობით.',
      };
    }

    if (gap > 0) {
      const violatesGap =
        minX <= ox1 + gap &&
        maxX >= ox0 - gap &&
        minY <= oy1 + gap &&
        maxY >= oy0 - gap;
      if (violatesGap) {
        return {
          ok: false,
          error: `შენობები ერთმანეთთან მიდებით არ იდგმება (საჭიროა ${gap} უჯრა დაშორება).`,
        };
      }
    }
  }

  return { ok: true };
}

export function getTechBonusTotal(
  researchedTechs: string[] | undefined,
  effectKind: TechnologyEffectKind,
  params: GameParameters,
): number {
  if (!researchedTechs || researchedTechs.length === 0) return 0;
  let total = 0;
  for (const techId of researchedTechs) {
    const tech = params.technologies?.[techId];
    if (tech && tech.effectKind === effectKind) {
      total += Number(tech.value ?? 0);
    }
  }
  return total;
}

export function resolveDiplomaticRelation(
  entity: Pick<EntityInstance, 'ownerUid' | 'faction'>,
  viewerUid: string,
  players?: Record<string, PlayerState>,
): DiplomaticRelation {
  if (entity.ownerUid === viewerUid) return 'own';
  if (entity.faction === 'neutral') return 'neutral';
  if (entity.faction === 'ally') return 'ally';
  if (entity.faction === 'enemy') return 'enemy';
  const viewer = players?.[viewerUid];
  if (viewer?.alliedUids?.includes(entity.ownerUid)) return 'ally';
  return 'enemy';
}

export function getDiplomaticColor(
  relation: DiplomaticRelation,
  params: GameParameters,
  fallbackOwnColor?: string,
): string {
  switch (relation) {
    case 'own':
      return params.factions.ownColor || fallbackOwnColor || '#22C55E';
    case 'ally':
      return params.factions.allyColor || '#2563EB';
    case 'enemy':
      return params.factions.enemyColor || '#DC2626';
    case 'neutral':
    default:
      return params.factions.neutralColor || '#A8A29E';
  }
}

export function getDiplomaticLabel(relation: DiplomaticRelation): string {
  switch (relation) {
    case 'own':
      return 'საკუთარი';
    case 'ally':
      return 'მოკავშირე';
    case 'enemy':
      return 'მტერი';
    case 'neutral':
    default:
      return 'ნეიტრალური';
  }
}

export function sanitizeParameters(
  candidate: Partial<GameParameters> | null | undefined,
): GameParameters {
  const base = getDefaultParameters();
  if (!candidate || typeof candidate !== 'object') {
    return base;
  }

  const incomingVersion =
    typeof candidate.version === 'number' && Number.isFinite(candidate.version)
      ? candidate.version
      : 1;
  const isLegacyV1 = incomingVersion < 2;
  const isLegacyPreV4 = incomingVersion < 4;
  const isLegacyPreV5 = incomingVersion < 5;
  const isLegacyPreV6 = incomingVersion < 6;
  const isLegacyPreV7 = incomingVersion < 7;
  const isLegacyPreV8 = incomingVersion < 8;

  const rawMinZoom = clampNumber(
    isLegacyPreV8 ? base.general.minZoom : candidate.general?.minZoom,
    0.15,
    1.5,
    base.general.minZoom,
  );
  const rawMaxZoom = clampNumber(
    candidate.general?.maxZoom,
    Math.max(rawMinZoom + 0.2, 0.8),
    5.0,
    base.general.maxZoom,
  );
  const rawDefaultZoom = clampNumber(
    candidate.general?.defaultZoom,
    rawMinZoom,
    rawMaxZoom,
    base.general.defaultZoom,
  );

  const sanitizeClusterRange = (
    raw: Partial<MapClusterRange> | undefined,
    fb: MapClusterRange,
  ): MapClusterRange => {
    const minCount = clampInt(raw?.minCount, 0, 200, fb.minCount);
    const maxCount = clampInt(raw?.maxCount, minCount, 250, Math.max(minCount, fb.maxCount));
    const minSize = clampInt(raw?.minSize, 1, 80, fb.minSize);
    const maxSize = clampInt(raw?.maxSize, minSize, 120, Math.max(minSize, fb.maxSize));
    return { minCount, maxCount, minSize, maxSize };
  };

  const sanitizeDepositRange = (
    raw: Partial<MapDepositRange> | undefined,
    fb: MapDepositRange,
  ): MapDepositRange => {
    const minCount = clampInt(raw?.minCount, 0, 50, fb.minCount);
    const maxCount = clampInt(raw?.maxCount, minCount, 60, Math.max(minCount, fb.maxCount));
    return { minCount, maxCount };
  };

  const baseGen = base.mapGeneration ?? DEFAULT_MAP_GENERATION;
  const incGen = candidate.mapGeneration;
  const woodMin = clampInt(incGen?.tileReserves?.woodMin, 20, 5000, baseGen.tileReserves.woodMin);
  const woodMax = clampInt(
    incGen?.tileReserves?.woodMax,
    woodMin,
    10000,
    Math.max(woodMin, baseGen.tileReserves.woodMax),
  );
  const stoneMin = clampInt(incGen?.tileReserves?.stoneMin, 20, 5000, baseGen.tileReserves.stoneMin);
  const stoneMax = clampInt(
    incGen?.tileReserves?.stoneMax,
    stoneMin,
    10000,
    Math.max(stoneMin, baseGen.tileReserves.stoneMax),
  );

  const merged: GameParameters = {
    version: Math.max(incomingVersion, base.version),
    general: {
      ...base.general,
      ...(candidate.general ?? {}),
      defaultRegionalStyle: 'adjara',
      mapWidth: isLegacyPreV8
        ? base.general.mapWidth
        : clampInt(candidate.general?.mapWidth, 24, 256, base.general.mapWidth),
      mapHeight: isLegacyPreV8
        ? base.general.mapHeight
        : clampInt(candidate.general?.mapHeight, 24, 256, base.general.mapHeight),
      tickRateMs: clampInt(candidate.general?.tickRateMs, 50, 500, base.general.tickRateMs),
      startingWorkersCount: clampInt(
        candidate.general?.startingWorkersCount,
        1,
        20,
        base.general.startingWorkersCount,
      ),
      startingBuildingsCount: clampInt(
        candidate.general?.startingBuildingsCount,
        0,
        5,
        base.general.startingBuildingsCount,
      ),
      basePopulationCap: isLegacyPreV5
        ? Math.max(base.general.basePopulationCap, candidate.general?.basePopulationCap ?? 0)
        : clampInt(
            candidate.general?.basePopulationCap,
            3,
            100,
            base.general.basePopulationCap,
          ),
      gatherRange: isLegacyPreV5
        ? base.general.gatherRange
        : clampNumber(candidate.general?.gatherRange, 0.3, 4, base.general.gatherRange),
      buildRange: isLegacyPreV5
        ? base.general.buildRange
        : clampNumber(candidate.general?.buildRange, 0.3, 4, base.general.buildRange),
      dropoffRange: isLegacyPreV5
        ? base.general.dropoffRange
        : clampNumber(candidate.general?.dropoffRange, 0.3, 4, base.general.dropoffRange),
      farmGatherAmount: clampInt(
        candidate.general?.farmGatherAmount,
        1,
        200,
        base.general.farmGatherAmount,
      ),
      repairHpPerSecond: clampNumber(
        candidate.general?.repairHpPerSecond,
        1,
        200,
        base.general.repairHpPerSecond,
      ),
      unitVisualScale: clampNumber(
        candidate.general?.unitVisualScale,
        0.5,
        2.0,
        base.general.unitVisualScale,
      ),
      unitMinSpacing: clampNumber(
        candidate.general?.unitMinSpacing,
        0.2,
        1.2,
        base.general.unitMinSpacing,
      ),
      darbaziDropoffDurationSec: clampNumber(
        candidate.general?.darbaziDropoffDurationSec,
        0.2,
        5.0,
        base.general.darbaziDropoffDurationSec,
      ),
      buildingCollisionScale: clampNumber(
        candidate.general?.buildingCollisionScale,
        0.4,
        1.0,
        base.general.buildingCollisionScale,
      ),
      buildingMinSpacingTiles: clampInt(
        candidate.general?.buildingMinSpacingTiles,
        0,
        4,
        base.general.buildingMinSpacingTiles,
      ),
      defaultAggroRange: clampNumber(
        candidate.general?.defaultAggroRange,
        2,
        24,
        base.general.defaultAggroRange ?? 6.5,
      ),
      defendAreaLeashRange: clampNumber(
        candidate.general?.defendAreaLeashRange,
        3,
        30,
        base.general.defendAreaLeashRange ?? 7.5,
      ),
      skirmishRetreatRatio: clampNumber(
        candidate.general?.skirmishRetreatRatio,
        0.2,
        0.85,
        base.general.skirmishRetreatRatio ?? 0.5,
      ),
      minZoom: rawMinZoom,
      maxZoom: rawMaxZoom,
      defaultZoom: rawDefaultZoom,
      workerGenderLabels: {
        ...base.general.workerGenderLabels,
        ...(candidate.general?.workerGenderLabels ?? {}),
      },
    },
    mapGeneration: {
      seed: clampInt(incGen?.seed, 1, 9999999, baseGen.seed),
      starterClearingRadius: clampInt(
        incGen?.starterClearingRadius,
        4,
        24,
        baseGen.starterClearingRadius,
      ),
      forestClusters: sanitizeClusterRange(incGen?.forestClusters, baseGen.forestClusters),
      quarryClusters: sanitizeClusterRange(incGen?.quarryClusters, baseGen.quarryClusters),
      hillClusters: sanitizeClusterRange(incGen?.hillClusters, baseGen.hillClusters),
      goldDeposits: sanitizeDepositRange(incGen?.goldDeposits, baseGen.goldDeposits),
      ironDeposits: sanitizeDepositRange(incGen?.ironDeposits, baseGen.ironDeposits),
      coalDeposits: sanitizeDepositRange(incGen?.coalDeposits, baseGen.coalDeposits),
      tileReserves: {
        woodMin,
        woodMax,
        stoneMin,
        stoneMax,
      },
      farmEconomy: {
        initialFoodReserve: clampInt(
          incGen?.farmEconomy?.initialFoodReserve,
          50,
          20000,
          baseGen.farmEconomy.initialFoodReserve,
        ),
        reseedWoodCost: clampInt(
          incGen?.farmEconomy?.reseedWoodCost,
          0,
          2000,
          baseGen.farmEconomy.reseedWoodCost,
        ),
        reseedTimeSec: clampNumber(
          incGen?.farmEconomy?.reseedTimeSec,
          0.5,
          60,
          baseGen.farmEconomy.reseedTimeSec,
        ),
        farmRetryIntervalSec: clampNumber(
          incGen?.farmEconomy?.farmRetryIntervalSec,
          1,
          60,
          baseGen.farmEconomy?.farmRetryIntervalSec ?? 5,
        ),
      },
    },
    limits: {
      maxTotalBuildingsPerPlayer: clampInt(
        candidate.limits?.maxTotalBuildingsPerPlayer,
        5,
        500,
        base.limits.maxTotalBuildingsPerPlayer,
      ),
      maxTotalUnitsPerPlayer: clampInt(
        candidate.limits?.maxTotalUnitsPerPlayer,
        5,
        500,
        base.limits.maxTotalUnitsPerPlayer,
      ),
      maxBuildingCounts: {
        ...base.limits.maxBuildingCounts,
        ...(candidate.limits?.maxBuildingCounts ?? {}),
      },
      maxUnitCounts: {
        ...base.limits.maxUnitCounts,
        ...(candidate.limits?.maxUnitCounts ?? {}),
      },
    },
    resources: { ...base.resources },
    terrain: { ...base.terrain },
    buildings: { ...base.buildings },
    units: { ...base.units },
    technologies: { ...base.technologies },
    modifiers: {
      ...base.modifiers,
      ...(candidate.modifiers ?? {}),
    },
    factions: {
      ...base.factions,
      ...(candidate.factions ?? {}),
    },
  };

  // In v4, buildings no longer grant passive combat buffs (only researched technologies do)
  if (isLegacyPreV4) {
    merged.modifiers.smithyAttackBonusPercent = 0;
    merged.modifiers.smithyDefenseBonusPercent = 0;
    merged.modifiers.smithyMaxStacks = 0;
    merged.factions.ownColor = base.factions.ownColor;
    merged.factions.allyColor = base.factions.allyColor;
    merged.factions.enemyColor = base.factions.enemyColor;
    merged.factions.neutralColor = base.factions.neutralColor;
  }

  for (const resId of RESOURCE_IDS) {
    if (candidate.resources?.[resId]) {
      merged.resources[resId] = {
        ...base.resources[resId],
        ...candidate.resources[resId],
        id: resId,
        startingAmount: clampNumber(
          candidate.resources[resId].startingAmount,
          0,
          100000,
          base.resources[resId].startingAmount,
        ),
        gatherSpeedPerSec: clampNumber(
          candidate.resources[resId].gatherSpeedPerSec,
          0.1,
          200,
          base.resources[resId].gatherSpeedPerSec,
        ),
      };
    }
  }

  merged.modifiers.mineOutputBonusPerLevelPercent = clampNumber(
    merged.modifiers.mineOutputBonusPerLevelPercent,
    0,
    300,
    base.modifiers.mineOutputBonusPerLevelPercent,
  );

  for (const terrainKey of Object.keys(base.terrain) as Array<keyof GameParameters['terrain']>) {
    if (candidate.terrain?.[terrainKey]) {
      merged.terrain[terrainKey] = {
        ...base.terrain[terrainKey],
        ...candidate.terrain[terrainKey],
        id: terrainKey,
      };
      if (isLegacyV1 && terrainKey === 'plain') {
        merged.terrain[terrainKey].gatherResource = base.terrain[terrainKey].gatherResource;
        merged.terrain[terrainKey].gatherAmount = base.terrain[terrainKey].gatherAmount;
      }
      if (isLegacyPreV7 && isOreDepositTerrain(terrainKey)) {
        merged.terrain[terrainKey].buildable = false;
      }
    }
  }

  for (const bKey of Object.keys(base.buildings)) {
    const incomingB = candidate.buildings?.[bKey];
    if (incomingB) {
      merged.buildings[bKey] = {
        ...base.buildings[bKey],
        ...incomingB,
        id: bKey,
        isDropoff: incomingB.isDropoff ?? base.buildings[bKey].isDropoff,
        footprintW: clampInt(incomingB.footprintW, 1, 5, base.buildings[bKey].footprintW),
        footprintH: clampInt(incomingB.footprintH, 1, 5, base.buildings[bKey].footprintH),
        visualScale: clampNumber(incomingB.visualScale, 1.5, 10, base.buildings[bKey].visualScale),
        maxLevel: clampInt(incomingB.maxLevel, 1, 5, base.buildings[bKey].maxLevel),
        upgradeTimeSec: clampInt(incomingB.upgradeTimeSec, 2, 180, base.buildings[bKey].upgradeTimeSec),
        upgradeCostMultiplier: clampNumber(
          incomingB.upgradeCostMultiplier,
          1,
          4,
          base.buildings[bKey].upgradeCostMultiplier,
        ),
        hpBonusPerLevelPercent: clampNumber(
          incomingB.hpBonusPerLevelPercent,
          0,
          200,
          base.buildings[bKey].hpBonusPerLevelPercent,
        ),
        populationBonus: clampInt(
          incomingB.populationBonus,
          0,
          50,
          base.buildings[bKey].populationBonus,
        ),
        mineOreVisual:
          incomingB.mineOreVisual !== undefined
            ? incomingB.mineOreVisual
            : base.buildings[bKey].mineOreVisual,
        requiredTerrain:
          isLegacyPreV7
            ? base.buildings[bKey].requiredTerrain ?? null
            : incomingB.requiredTerrain !== undefined
              ? incomingB.requiredTerrain
              : base.buildings[bKey].requiredTerrain ?? null,
        extractsResources: Array.isArray(incomingB.extractsResources)
          ? incomingB.extractsResources.filter((r) => RESOURCE_IDS.includes(r))
          : [...(base.buildings[bKey].extractsResources ?? [])],
        cost: {
          ...base.buildings[bKey].cost,
          ...(incomingB.cost ?? {}),
        },
        upgradeBaseCost: {
          ...base.buildings[bKey].upgradeBaseCost,
          ...(incomingB.upgradeBaseCost ?? {}),
        },
        productionPerCycle: {
          ...base.buildings[bKey].productionPerCycle,
          ...(incomingB.productionPerCycle ?? {}),
        },
      };
      if (isLegacyPreV4 && bKey === 'smithy') {
        merged.buildings[bKey].trainsUnits = [];
        merged.buildings[bKey].requiresBuildings = [...base.buildings[bKey].requiresBuildings];
        merged.buildings[bKey].description = base.buildings[bKey].description;
      }
      if (isLegacyV1 && bKey === 'farm') {
        merged.buildings[bKey].productionPerCycle.food = 0;
        merged.buildings[bKey].description = base.buildings[bKey].description;
      }
      if (isLegacyPreV6) {
        if (bKey === 'samamasakhliso') {
          merged.buildings[bKey].name = base.buildings[bKey].name;
          merged.buildings[bKey].shortName = base.buildings[bKey].shortName;
          merged.buildings[bKey].description = base.buildings[bKey].description;
        } else if (bKey === 'warehouse' || bKey === 'farm') {
          merged.buildings[bKey].description = base.buildings[bKey].description;
        }
      }
      if (isLegacyPreV7 && (bKey === 'coal_mine' || bKey === 'iron_mine' || bKey === 'gold_mine')) {
        merged.buildings[bKey].description = base.buildings[bKey].description;
        merged.buildings[bKey].requiredTerrain = base.buildings[bKey].requiredTerrain;
      }
      if (bKey === 'market') {
        // Market is strictly a resource-exchange building: no levels, no passive gold, no worker drop-off
        merged.buildings[bKey].maxLevel = 1;
        merged.buildings[bKey].isDropoff = false;
        merged.buildings[bKey].extractsResources = [];
        merged.buildings[bKey].productionPerCycle = createEmptyResources();
        merged.buildings[bKey].description = base.buildings[bKey].description;
      }
    }
  }

  for (const uKey of Object.keys(base.units)) {
    const incomingU = candidate.units?.[uKey];
    if (incomingU) {
      merged.units[uKey] = {
        ...base.units[uKey],
        ...incomingU,
        id: uKey,
        branch: incomingU.branch ?? base.units[uKey].branch,
        requiredBuildingLevel: clampInt(
          incomingU.requiredBuildingLevel,
          1,
          5,
          base.units[uKey].requiredBuildingLevel,
        ),
        carryCapacity: clampInt(
          incomingU.carryCapacity,
          0,
          500,
          base.units[uKey].carryCapacity,
        ),
        cost: {
          ...base.units[uKey].cost,
          ...(incomingU.cost ?? {}),
        },
      };
      if (isLegacyPreV6 && uKey === 'worker') {
        merged.units[uKey].name = base.units[uKey].name;
        merged.units[uKey].description = base.units[uKey].description;
      }
    }
  }

  for (const tKey of Object.keys(base.technologies)) {
    const incomingT = candidate.technologies?.[tKey];
    if (incomingT) {
      merged.technologies[tKey] = {
        ...base.technologies[tKey],
        ...incomingT,
        id: tKey,
        requiredBuildingLevel: clampInt(
          incomingT.requiredBuildingLevel,
          1,
          5,
          base.technologies[tKey].requiredBuildingLevel,
        ),
        researchTimeSec: clampInt(
          incomingT.researchTimeSec,
          2,
          240,
          base.technologies[tKey].researchTimeSec,
        ),
        value: clampNumber(
          incomingT.value,
          0,
          500,
          base.technologies[tKey].value,
        ),
        cost: {
          ...base.technologies[tKey].cost,
          ...(incomingT.cost ?? {}),
        },
      };
      if (isLegacyPreV6 && tKey === 'tech_wheelbarrows') {
        merged.technologies[tKey].description = base.technologies[tKey].description;
      }
      if (isLegacyPreV7 && tKey === 'tech_deep_shafts') {
        merged.technologies[tKey].buildingModuleId = 'smithy';
      }
    }
  }

  // Ensure no technology remains assigned to the pure-exchange Market building
  for (const tKey of Object.keys(merged.technologies)) {
    if (merged.technologies[tKey]?.buildingModuleId === 'market') {
      delete merged.technologies[tKey];
    }
  }

  return merged;
}

function clampInt(
  val: unknown,
  min: number,
  max: number,
  fallback: number,
): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function clampNumber(
  val: unknown,
  min: number,
  max: number,
  fallback: number,
): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

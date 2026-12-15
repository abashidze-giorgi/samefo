import { RAW_GAME_PARAMETERS as rawParameters } from './defaultParametersData.ts';
import {
  type BridgeMaterial,
  type BridgeTierConfig,
  type BuildingParam,
  type BuildingUpgradeLevelParam,
  type DiplomaticRelation,
  type EntityInstance,
  type GameParameters,
  type GateOrientation,
  type GlobalRegionId,
  type MapClusterRange,
  type MapDepositRange,
  type OreDepositTerrain,
  type PlayerState,
  type PrerequisiteRule,
  RESOURCE_IDS,
  type ResourceBundle,
  type ResourceId,
  type RoadBuildTierConfig,
  type RoadTerrainType,
  type TechnologyEffectKind,
  type TechnologyParam,
  type TerrainType,
  type UnitBranch,
  type UnitCombatStance,
  type UnitParam,
  type UnitStatUpgradesMap,
  type UnitUpgradeConfig,
  type UnitUpgradeStat,
  type UpgradeEffectKind,
  type UpgradeLevelEffect,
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

export const DEFAULT_UNIT_UPGRADE_CONFIG: Required<UnitUpgradeConfig> = {
  maxLevel: 12,
  bonusPerLevelPercent: 10,
  researchTimeSec: 15,
  baseGoldCost: 50,
  baseSecondaryCost: 50,
  costMultiplier: 1.75,
  levelAmounts: [50, 90, 155, 270, 475, 830, 1450, 2540, 4450, 7800, 13600, 23800],
};

export function getUnitUpgradeConfig(
  paramsOrConfig?: GameParameters | UnitUpgradeConfig | null,
): Required<UnitUpgradeConfig> {
  const raw =
    paramsOrConfig && 'unitUpgradeConfig' in paramsOrConfig
      ? paramsOrConfig.unitUpgradeConfig
      : paramsOrConfig && 'maxLevel' in paramsOrConfig
        ? paramsOrConfig
        : undefined;
  const maxLevel = clampInt(raw?.maxLevel, 1, 20, DEFAULT_UNIT_UPGRADE_CONFIG.maxLevel);
  const bonusPerLevelPercent = clampNumber(
    raw?.bonusPerLevelPercent,
    1,
    100,
    DEFAULT_UNIT_UPGRADE_CONFIG.bonusPerLevelPercent,
  );
  const researchTimeSec = clampInt(
    raw?.researchTimeSec,
    2,
    300,
    DEFAULT_UNIT_UPGRADE_CONFIG.researchTimeSec,
  );
  const baseGoldCost = clampInt(
    raw?.baseGoldCost,
    1,
    50000,
    DEFAULT_UNIT_UPGRADE_CONFIG.baseGoldCost,
  );
  const baseSecondaryCost = clampInt(
    raw?.baseSecondaryCost,
    1,
    50000,
    DEFAULT_UNIT_UPGRADE_CONFIG.baseSecondaryCost,
  );
  const costMultiplier = clampNumber(
    raw?.costMultiplier,
    1,
    10,
    DEFAULT_UNIT_UPGRADE_CONFIG.costMultiplier,
  );
  const levelAmounts =
    Array.isArray(raw?.levelAmounts) && raw.levelAmounts.length >= maxLevel
      ? raw.levelAmounts
          .slice(0, maxLevel)
          .map((n, idx) =>
            clampInt(n, 1, 500000, DEFAULT_UNIT_UPGRADE_CONFIG.levelAmounts[idx] ?? 50),
          )
      : [...DEFAULT_UNIT_UPGRADE_CONFIG.levelAmounts];
  return {
    maxLevel,
    bonusPerLevelPercent,
    researchTimeSec,
    baseGoldCost,
    baseSecondaryCost,
    costMultiplier,
    levelAmounts,
  };
}

export function isUnitEligibleForStatUpgrades(uParams: UnitParam | undefined | null): boolean {
  return Boolean(
    uParams &&
      uParams.branch !== 'civilian' &&
      uParams.branch !== 'artillery' &&
      !uParams.canBuild,
  );
}

export function getUnitStatUpgradeLevel(
  unitUpgrades: UnitStatUpgradesMap | undefined | null,
  unitModuleId: string,
  stat: UnitUpgradeStat,
  maxLevel = DEFAULT_UNIT_UPGRADE_CONFIG.maxLevel,
): number {
  const raw = unitUpgrades?.[unitModuleId]?.[stat];
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 0;
  return Math.max(0, Math.min(maxLevel, Math.floor(raw)));
}

export function getUnitUpgradeMultiplier(
  level: number,
  bonusPerLevelPercent = DEFAULT_UNIT_UPGRADE_CONFIG.bonusPerLevelPercent,
): number {
  const safeLevel = Math.max(0, Math.min(20, Math.floor(level)));
  if (safeLevel <= 0) return 1;
  return Math.pow(1 + bonusPerLevelPercent / 100, safeLevel);
}

export function getUnitUpgradeCost(
  paramsOrConfig: GameParameters | UnitUpgradeConfig | null | undefined,
  stat: UnitUpgradeStat,
  targetLevel: number,
): ResourceBundle {
  const cfg = getUnitUpgradeConfig(paramsOrConfig);
  const lv = Math.max(1, Math.min(cfg.maxLevel, Math.floor(targetLevel)));
  const usesDefaultAmounts =
    cfg.baseGoldCost === DEFAULT_UNIT_UPGRADE_CONFIG.baseGoldCost &&
    cfg.baseSecondaryCost === DEFAULT_UNIT_UPGRADE_CONFIG.baseSecondaryCost &&
    Math.abs(cfg.costMultiplier - DEFAULT_UNIT_UPGRADE_CONFIG.costMultiplier) < 0.001 &&
    cfg.levelAmounts.length >= lv;
  const goldAmount = usesDefaultAmounts
    ? cfg.levelAmounts[lv - 1]
    : Math.max(1, Math.round(cfg.baseGoldCost * Math.pow(cfg.costMultiplier, lv - 1)));
  const secondaryAmount = usesDefaultAmounts
    ? cfg.levelAmounts[lv - 1]
    : Math.max(1, Math.round(cfg.baseSecondaryCost * Math.pow(cfg.costMultiplier, lv - 1)));
  const cost = createEmptyResources();
  cost.gold = goldAmount;
  if (stat === 'attack') {
    cost.iron = secondaryAmount;
  } else {
    cost.coal = secondaryAmount;
  }
  return cost;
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

export function normalizeExpeditionSupplies(
  raw?: Partial<ResourceBundle> | null,
): ResourceBundle {
  const out = createEmptyResources();
  if (!raw) return out;
  for (const id of RESOURCE_IDS) {
    out[id] = Math.max(0, Math.floor(Number(raw[id] ?? 0) || 0));
  }
  return out;
}

export function createStartingResources(params: GameParameters): ResourceBundle {
  const bundle = createEmptyResources();
  for (const id of RESOURCE_IDS) {
    bundle[id] = Math.max(0, Number(params.resources[id]?.startingAmount ?? 0));
  }
  return bundle;
}

export const ROAD_BUILD_COSTS: Record<RoadTerrainType, ResourceBundle> = {
  road_dirt: { food: 0, wood: 2, stone: 2, iron: 0, gold: 0, coal: 0 },
  road_cobble: { food: 0, wood: 0, stone: 8, iron: 0, gold: 0, coal: 0 },
  road_royal: { food: 0, wood: 0, stone: 14, iron: 0, gold: 3, coal: 0 },
};

export const DEFAULT_ROAD_CONSTRUCTION: Record<RoadTerrainType, RoadBuildTierConfig> = {
  road_dirt: {
    cost: { ...ROAD_BUILD_COSTS.road_dirt },
    buildTimeSec: 1,
    speedBonusPercent: 25,
    hp: 150,
    prerequisites: [{ kind: 'building', buildingId: 'samamasakhliso', minLevel: 1 }],
    canUpgradeTo: 'road_cobble',
  },
  road_cobble: {
    cost: { ...ROAD_BUILD_COSTS.road_cobble },
    buildTimeSec: 2,
    speedBonusPercent: 50,
    hp: 350,
    prerequisites: [{ kind: 'building', buildingId: 'smithy', minLevel: 1 }],
    canUpgradeTo: 'road_royal',
  },
  road_royal: {
    cost: { ...ROAD_BUILD_COSTS.road_royal },
    buildTimeSec: 3,
    speedBonusPercent: 80,
    hp: 600,
    prerequisites: [
      { kind: 'building', buildingId: 'academy', minLevel: 1 },
      { kind: 'tech', techId: 'tech_royal_roads' },
    ],
    canUpgradeTo: null,
  },
};

export const DEFAULT_BRIDGE_CONSTRUCTION: Record<BridgeMaterial, BridgeTierConfig> = {
  wood: {
    costPerTile: { food: 0, wood: 350, stone: 0, iron: 0, gold: 0, coal: 0 },
    buildTimePerTileSec: 75,
    speedBonusPercent: 15,
    hpPerTile: 400,
    blocksHeavyArtillery: true,
    prerequisites: [{ kind: 'building', buildingId: 'samamasakhliso', minLevel: 1 }],
  },
  stone: {
    costPerTile: { food: 0, wood: 150, stone: 550, iron: 0, gold: 0, coal: 0 },
    buildTimePerTileSec: 105,
    speedBonusPercent: 45,
    hpPerTile: 1400,
    blocksHeavyArtillery: false,
    prerequisites: [
      { kind: 'building', buildingId: 'academy', minLevel: 1 },
      { kind: 'tech', techId: 'tech_stone_bridges' },
    ],
  },
};

export function getRoadBuildConfig(
  params: Pick<GameParameters, 'roadConstruction'> | undefined,
  roadType: RoadTerrainType,
): RoadBuildTierConfig {
  const fallback = DEFAULT_ROAD_CONSTRUCTION[roadType];
  const cfg = params?.roadConstruction?.[roadType];
  if (!cfg) {
    return {
      cost: { ...fallback.cost },
      buildTimeSec: fallback.buildTimeSec,
      speedBonusPercent: fallback.speedBonusPercent,
      hp: fallback.hp,
      prerequisites: [...(fallback.prerequisites ?? [])],
      canUpgradeTo: fallback.canUpgradeTo,
    };
  }
  const cost = createEmptyResources();
  for (const rid of RESOURCE_IDS) {
    cost[rid] = Math.max(0, Math.round(cfg.cost?.[rid] ?? fallback.cost[rid] ?? 0));
  }
  return {
    cost,
    buildTimeSec: Math.max(0.5, Number(cfg.buildTimeSec ?? fallback.buildTimeSec)),
    speedBonusPercent: Number(cfg.speedBonusPercent ?? fallback.speedBonusPercent ?? 25),
    hp: Math.max(50, Math.round(cfg.hp ?? fallback.hp ?? 150)),
    prerequisites: Array.isArray(cfg.prerequisites) ? cfg.prerequisites : [...(fallback.prerequisites ?? [])],
    canUpgradeTo: cfg.canUpgradeTo !== undefined ? cfg.canUpgradeTo : fallback.canUpgradeTo,
  };
}

export function getBridgeTierConfig(
  params: Pick<GameParameters, 'bridgeConstruction'> | undefined,
  material: BridgeMaterial,
): BridgeTierConfig {
  const fallback = DEFAULT_BRIDGE_CONSTRUCTION[material];
  const cfg = params?.bridgeConstruction?.[material];
  if (!cfg) {
    return {
      ...fallback,
      costPerTile: { ...fallback.costPerTile },
      prerequisites: [...(fallback.prerequisites ?? [])],
    };
  }
  const costPerTile = createEmptyResources();
  for (const rid of RESOURCE_IDS) {
    costPerTile[rid] = Math.max(0, Math.round(cfg.costPerTile?.[rid] ?? fallback.costPerTile[rid] ?? 0));
  }
  return {
    costPerTile,
    buildTimePerTileSec: Math.max(0.5, Number(cfg.buildTimePerTileSec ?? fallback.buildTimePerTileSec)),
    speedBonusPercent: Number(cfg.speedBonusPercent ?? fallback.speedBonusPercent),
    hpPerTile: Math.max(100, Math.round(cfg.hpPerTile ?? fallback.hpPerTile)),
    blocksHeavyArtillery: Boolean(cfg.blocksHeavyArtillery ?? fallback.blocksHeavyArtillery),
    prerequisites: Array.isArray(cfg.prerequisites) ? cfg.prerequisites : [...(fallback.prerequisites ?? [])],
  };
}

export function computeDemolishRefund(
  cost: Partial<ResourceBundle> | undefined,
  refundRatio = 0.5,
): ResourceBundle {
  const ratio = Math.max(0, Math.min(1, Number.isFinite(refundRatio) ? refundRatio : 0.5));
  const out = createEmptyResources();
  if (!cost || ratio <= 0) return out;
  for (const rid of RESOURCE_IDS) {
    const val = Number(cost[rid] ?? 0);
    if (val > 0) {
      out[rid] = Math.floor(val * ratio);
    }
  }
  return out;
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
  baseFeePercent?: number;
  priceShiftPer100?: number;
}): MarketTradeQuote {
  const { sellResourceId, buyResourceId } = args;
  const sellAmount = Math.max(10, Math.min(1000, Math.round(args.sellAmount)));
  const feePct = Math.max(0, Math.min(60, Number(args.baseFeePercent ?? 20)));
  const feeFactor = Math.max(0.2, 1 - feePct / 100);
  const shiftPer100 = Math.max(0.005, Math.min(0.25, Number(args.priceShiftPer100 ?? 0.05)));
  const stepDownFactor = Math.max(0.8, 1 - shiftPer100 / 10);
  const stepUpFactor = 1 + shiftPer100 / 10;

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

    const stepValue = step * sellBase * sRate * feeFactor;
    const stepBought = stepValue / Math.max(0.05, buyBase * bRate);
    totalReceivedRaw += stepBought;

    const scale = step / 10;
    nextRates[sellResourceId] = Math.max(
      MARKET_MIN_RATE,
      Number((sRate * Math.pow(stepDownFactor, scale)).toFixed(4)),
    );
    nextRates[buyResourceId] = Math.min(
      MARKET_MAX_RATE,
      Number((bRate * Math.pow(stepUpFactor, scale)).toFixed(4)),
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

export const UPGRADE_EFFECT_LABELS: Record<
  UpgradeEffectKind,
  { label: string; suffix: string }
> = {
  hp_percent: { label: 'შენობის სიცოცხლე (HP)', suffix: '%' },
  defense_flat: { label: 'შენობის დაცვა', suffix: '' },
  population_flat: { label: 'მოსახლეობის ლიმიტი', suffix: '' },
  production_percent: { label: 'წარმოება / მოპოვება', suffix: '%' },
  train_speed_percent: { label: 'წვრთნის აჩქარება', suffix: '%' },
  resource_reserve_flat: { label: 'რესურსის მარაგი (+)', suffix: '' },
  dropoff_bonus_percent: { label: 'ჩაბარებული რესურსის ბონუსი', suffix: '%' },
  tower_attack_flat: { label: 'კოშკის შეტევა (+)', suffix: '' },
  tower_range_flat: { label: 'კოშკის რადიუსი (+)', suffix: '' },
  tower_cannonballs: { label: 'ზარბაზნის ბირთვების სროლა', suffix: '' },
  heal_rate_percent: { label: 'მონასტრის მკურნალობის სიჩქარე (+)', suffix: '%' },
  heal_radius_flat: { label: 'მონასტრის სამკურნალო რადიუსი (+)', suffix: '' },
  monastery_heal_allies: { label: 'მოკავშირეების მკურნალობის გახსნა', suffix: '' },
};

export const TECH_EFFECT_LABELS: Record<
  TechnologyEffectKind,
  { label: string; suffix: string }
> = {
  attack_percent: { label: 'საერთო შეტევა', suffix: '%' },
  melee_cavalry_attack_percent: { label: 'ხელჩართული და კავალერიის შეტევა', suffix: '%' },
  defense_percent: { label: 'ბიოლოგიური ჯარის დაცვა', suffix: '%' },
  infantry_attack_percent: { label: 'ქვეითების შეტევა', suffix: '%' },
  infantry_ranged_defense_flat: { label: 'ქვეითების დაცვა ისრებისგან (+)', suffix: '' },
  ranged_attack_percent: { label: 'მსროლელების შეტევა', suffix: '%' },
  ranged_range_flat: { label: 'მსროლელების სროლის მანძილი (+)', suffix: '' },
  ranged_reload_percent: { label: 'მსროლელების გადატენის აჩქარება (-)', suffix: '%' },
  cavalry_speed_percent: { label: 'კავალერიის სიჩქარე', suffix: '%' },
  cavalry_hp_percent: { label: 'კავალერიის სიცოცხლე (HP)', suffix: '%' },
  gather_speed_percent: { label: 'გლეხების ყველა მოპოვება', suffix: '%' },
  stone_gather_percent: { label: 'ქვის მოპოვების სიჩქარე', suffix: '%' },
  farm_gather_percent: { label: 'საჭმლის მოპოვება (ფერმა)', suffix: '%' },
  mine_output_percent: { label: 'მაღაროების მოპოვება', suffix: '%' },
  carry_capacity_flat: { label: 'ტვირთამწეობა (+)', suffix: '' },
  build_speed_percent: { label: 'მშენებლობის და შეკეთების სიჩქარე', suffix: '%' },
  building_hp_percent: { label: 'შენობების გამძლეობა', suffix: '%' },
  stone_bridges: { label: 'ქვის ხიდების გახსნა', suffix: '' },
  royal_roads: { label: 'სამეფო გზის გახსნა', suffix: '' },
  artillery_attack_percent: { label: 'არტილერიის შეტევა', suffix: '%' },
  artillery_reload_percent: { label: 'არტილერიის გადატენის აჩქარება (-)', suffix: '%' },
  artillery_close_aoe_percent: { label: 'არტილერიის ახლო AoE გაშლა', suffix: '%' },
  gold_upkeep_reduction_percent: { label: 'ოქროს შენახვის ხარჯის შემცირება (-)', suffix: '%' },
  heal_rate_percent: { label: 'მონასტრის მკურნალობის სიჩქარე (+)', suffix: '%' },
  heal_radius_flat: { label: 'მონასტრის სამკურნალო რადიუსი (+)', suffix: '' },
  monastery_heal_allies: { label: 'მონასტრის მიერ მოკავშირეების მკურნალობა', suffix: '' },
};

export function synthesizeLegacyUpgradeLevels(
  bParams: BuildingParam,
  modifiers?: GameParameters['modifiers'],
): BuildingUpgradeLevelParam[] {
  const maxLvl = Math.max(1, Math.min(10, Math.round(bParams.maxLevel || 1)));
  if (maxLvl <= 1) return [];
  const levels: BuildingUpgradeLevelParam[] = [];
  const isMine = Boolean(bParams.extractsResources && bParams.extractsResources.length > 0);
  const mineBonusPct = modifiers?.mineOutputBonusPerLevelPercent ?? 50;

  for (let targetLvl = 2; targetLvl <= maxLvl; targetLvl++) {
    const stepIndex = targetLvl - 2;
    const mult = Math.pow(Math.max(1, bParams.upgradeCostMultiplier || 1.5), stepIndex);
    const cost = createEmptyResources();
    for (const id of RESOURCE_IDS) {
      cost[id] = Math.round((bParams.upgradeBaseCost?.[id] ?? 0) * mult);
    }
    const effects: UpgradeLevelEffect[] = [];
    if ((bParams.hpBonusPerLevelPercent ?? 0) > 0) {
      effects.push({ kind: 'hp_percent', value: bParams.hpBonusPerLevelPercent });
    }
    if ((bParams.populationBonus ?? 0) > 0) {
      effects.push({ kind: 'population_flat', value: bParams.populationBonus });
    }
    if (isMine && mineBonusPct > 0) {
      effects.push({ kind: 'production_percent', value: mineBonusPct });
    }
    levels.push({
      level: targetLvl,
      name: `დონე ${targetLvl}`,
      description: '',
      upgradeTimeSec: Math.max(2, Math.round(bParams.upgradeTimeSec || 10)),
      cost,
      effects,
      requirements: [],
    });
  }
  return levels;
}

export function getEffectiveBuildingUpgradeLevels(
  bParams: BuildingParam | undefined,
  modifiers?: GameParameters['modifiers'],
): BuildingUpgradeLevelParam[] {
  if (!bParams) return [];
  if (Array.isArray(bParams.upgradeLevels)) {
    return [...bParams.upgradeLevels].sort((a, b) => a.level - b.level);
  }
  return synthesizeLegacyUpgradeLevels(bParams, modifiers);
}

export function getBuildingMaxLevel(bParams: BuildingParam | undefined): number {
  if (!bParams) return 1;
  if (Array.isArray(bParams.upgradeLevels)) {
    if (bParams.upgradeLevels.length === 0) return 1;
    return Math.max(1, ...bParams.upgradeLevels.map((u) => u.level));
  }
  return Math.max(1, Math.round(bParams.maxLevel || 1));
}

export function getBuildingUpgradeLevelDef(
  bParams: BuildingParam | undefined,
  targetLevel: number,
  modifiers?: GameParameters['modifiers'],
): BuildingUpgradeLevelParam | null {
  if (!bParams) return null;
  const levels = getEffectiveBuildingUpgradeLevels(bParams, modifiers);
  return levels.find((u) => u.level === targetLevel) ?? null;
}

export function getBuildingUpgradeCost(
  bParams: BuildingParam,
  currentLevel: number,
): ResourceBundle {
  const def = getBuildingUpgradeLevelDef(bParams, currentLevel + 1);
  if (def) {
    const out = createEmptyResources();
    for (const id of RESOURCE_IDS) {
      out[id] = Math.max(0, Math.round(def.cost?.[id] ?? 0));
    }
    return out;
  }
  const stepIndex = Math.max(0, currentLevel - 1);
  const mult = Math.pow(Math.max(1, bParams.upgradeCostMultiplier || 1.5), stepIndex);
  const out = createEmptyResources();
  for (const id of RESOURCE_IDS) {
    out[id] = Math.round((bParams.upgradeBaseCost?.[id] ?? 0) * mult);
  }
  return out;
}

export function getBuildingUpgradeDuration(
  bParams: BuildingParam,
  currentLevel: number,
): number {
  const def = getBuildingUpgradeLevelDef(bParams, currentLevel + 1);
  if (def) {
    return Math.max(2, Math.round(def.upgradeTimeSec || bParams.upgradeTimeSec || 10));
  }
  return Math.max(2, Math.round(bParams.upgradeTimeSec || 10));
}

export function getBuildingLevelEffectTotal(
  bParams: BuildingParam | undefined,
  currentLevel: number,
  kind: UpgradeEffectKind,
  modifiers?: GameParameters['modifiers'],
): number {
  if (!bParams) return 0;
  const lvl = Math.max(1, currentLevel || 1);
  if (lvl <= 1) return 0;
  if (Array.isArray(bParams.upgradeLevels)) {
    let total = 0;
    for (const step of bParams.upgradeLevels) {
      if (step.level <= lvl) {
        for (const eff of step.effects ?? []) {
          if (eff.kind === kind) {
            total += Number(eff.value ?? 0);
          }
        }
      }
    }
    return total;
  }
  const steps = lvl - 1;
  switch (kind) {
    case 'hp_percent':
      return steps * (bParams.hpBonusPerLevelPercent ?? 0);
    case 'population_flat':
      return steps * (bParams.populationBonus ?? 0);
    case 'production_percent': {
      const isMine = Boolean(bParams.extractsResources && bParams.extractsResources.length > 0);
      if (!isMine) return 0;
      return steps * (modifiers?.mineOutputBonusPerLevelPercent ?? 50);
    }
    default:
      return 0;
  }
}

export function getFarmMaxFoodReserve(
  farmLevel: number,
  params: GameParameters,
): number {
  const base = Math.max(
    50,
    Math.round(params.mapGeneration?.farmEconomy?.initialFoodReserve || 600),
  );
  const bonus = Math.max(
    0,
    Math.round(
      getBuildingLevelEffectTotal(
        params.buildings?.farm,
        Math.max(1, farmLevel || 1),
        'resource_reserve_flat',
        params.modifiers,
      ),
    ),
  );
  return base + bonus;
}

export function formatUpgradeEffectsSummary(
  effects: UpgradeLevelEffect[] | undefined,
): Array<{ label: string; value: string }> {
  if (!effects || effects.length === 0) return [];
  return effects
    .filter((eff) => Number(eff.value) !== 0)
    .map((eff) => {
      const meta = UPGRADE_EFFECT_LABELS[eff.kind] ?? { label: eff.kind, suffix: '' };
      return {
        label: meta.label,
        value: `${eff.value > 0 ? '+' : ''}${eff.value}${meta.suffix}`,
      };
    });
}

export function checkPrerequisites(args: {
  rules?: PrerequisiteRule[];
  legacyRequiresBuildings?: string[];
  ownerUid: string;
  allEntities: Record<string, EntityInstance>;
  researchedTechs: string[];
  params: GameParameters;
}): { ok: boolean; missingLabels: string[]; missingBuildingIds: string[] } {
  const {
    rules = [],
    legacyRequiresBuildings = [],
    ownerUid,
    allEntities,
    researchedTechs,
    params,
  } = args;

  const ownedBuildings = Object.values(allEntities).filter(
    (e) => e.ownerUid === ownerUid && e.entityType === 'building' && e.completed,
  );
  const highestLevelByBuilding = new Map<string, number>();
  for (const b of ownedBuildings) {
    const prev = highestLevelByBuilding.get(b.moduleId) ?? 0;
    highestLevelByBuilding.set(b.moduleId, Math.max(prev, b.level || 1));
  }

  const combinedRules: PrerequisiteRule[] = [...rules];
  for (const bId of legacyRequiresBuildings) {
    if (!combinedRules.some((r) => r.kind === 'building' && r.buildingId === bId)) {
      combinedRules.push({ kind: 'building', buildingId: bId, minLevel: 1 });
    }
  }

  const missingLabels: string[] = [];
  const missingBuildingIds: string[] = [];

  for (const rule of combinedRules) {
    if (rule.kind === 'building') {
      if (!params.buildings[rule.buildingId]) continue;
      const ownedLvl = highestLevelByBuilding.get(rule.buildingId) ?? 0;
      const reqLvl = Math.max(1, rule.minLevel || 1);
      if (ownedLvl < reqLvl) {
        const bName = params.buildings[rule.buildingId]?.shortName ?? rule.buildingId;
        missingLabels.push(reqLvl > 1 ? `${bName} (დონე ${reqLvl})` : bName);
        if (!missingBuildingIds.includes(rule.buildingId)) {
          missingBuildingIds.push(rule.buildingId);
        }
      }
    } else if (rule.kind === 'tech') {
      const tech = params.technologies?.[rule.techId];
      if (!tech) continue;
      if (!researchedTechs.includes(rule.techId)) {
        missingLabels.push(`გამოგონება: ${tech.name}`);
      }
    }
  }

  return {
    ok: missingLabels.length === 0,
    missingLabels,
    missingBuildingIds,
  };
}

export function getBuildingFootprint(
  bParams: BuildingParam | undefined,
  orientation?: GateOrientation,
): { w: number; h: number } {
  const baseW = Math.max(1, Math.round(bParams?.footprintW ?? 2));
  const baseH = Math.max(1, Math.round(bParams?.footprintH ?? 2));
  if (bParams?.isGate && orientation === 'ns') {
    return { w: baseH, h: baseW };
  }
  return { w: baseW, h: baseH };
}

export function getBuildingRadius(
  bParams: BuildingParam | undefined,
  orientation?: GateOrientation,
): number {
  const { w, h } = getBuildingFootprint(bParams, orientation);
  return Math.max(w, h) * 0.55;
}

export interface BuildingWallBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

interface CalibratedWallSpec {
  refVisualScale: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/**
 * Pixel-calibrated tight wall bounds in isometric grid units relative to (ent.x, ent.y)
 * for every building sprite. Strictly wraps the building's actual stone/timber walls
 * while leaving exterior cobblestone aprons and walkways outside as passable ground.
 */
const BUILDING_WALL_BOUNDS_SPECS: Record<string, CalibratedWallSpec> = {
  samamasakhliso:    { refVisualScale: 5.6, minX: -0.52, maxX: 0.88, minY: -0.52, maxY: 0.90 },
  warehouse:         { refVisualScale: 3.8, minX: -0.64, maxX: 0.56, minY: -0.58, maxY: 0.48 },
  house:             { refVisualScale: 3.4, minX: -0.46, maxX: 0.44, minY: -0.46, maxY: 0.46 },
  farm:              { refVisualScale: 3.8, minX: -0.64, maxX: 0.96, minY: -0.64, maxY: 0.96 },
  market:            { refVisualScale: 4.2, minX: -0.50, maxX: 0.70, minY: -0.52, maxY: 0.68 },
  smithy:            { refVisualScale: 4.0, minX: -0.64, maxX: 0.50, minY: -0.56, maxY: 0.46 },
  infantry_barracks: { refVisualScale: 4.8, minX: -0.78, maxX: 1.02, minY: -0.78, maxY: 1.02 },
  archer_barracks:   { refVisualScale: 4.2, minX: -0.72, maxX: 0.84, minY: -0.70, maxY: 0.84 },
  cavalry_barracks:  { refVisualScale: 4.6, minX: -0.64, maxX: 0.98, minY: -0.64, maxY: 1.02 },
  academy:           { refVisualScale: 5.2, minX: -0.58, maxX: 0.86, minY: -0.58, maxY: 0.86 },
  monastery:         { refVisualScale: 4.8, minX: -0.60, maxX: 0.88, minY: -0.60, maxY: 0.88 },
  artillery_foundry: { refVisualScale: 4.8, minX: -0.62, maxX: 0.96, minY: -0.62, maxY: 0.96 },
  watchtower:        { refVisualScale: 4.5, minX: -0.20, maxX: 0.40, minY: -0.20, maxY: 0.40 },
  coal_mine:         { refVisualScale: 3.6, minX: -0.48, maxX: 0.68, minY: -0.48, maxY: 0.68 },
  iron_mine:         { refVisualScale: 3.6, minX: -0.48, maxX: 0.68, minY: -0.48, maxY: 0.68 },
  gold_mine:         { refVisualScale: 3.6, minX: -0.48, maxX: 0.68, minY: -0.48, maxY: 0.68 },
};

export function hasTightBuildingWallBounds(moduleId: string): boolean {
  return Boolean(BUILDING_WALL_BOUNDS_SPECS[moduleId]);
}

/**
 * Returns the exact impassable wall bounds (used identically for green selection diamonds,
 * unit wall collision, pathfinding obstacle cells, and exterior stand/drop-off points).
 * Exterior flagstones outside the walls remain walkable; building placement spacing rules
 * continue to use the full integer tile footprint.
 */
export function getBuildingWallBounds(
  x: number,
  y: number,
  moduleId: string,
  bParams: BuildingParam | undefined,
  orientation?: GateOrientation,
): BuildingWallBounds {
  const spec = BUILDING_WALL_BOUNDS_SPECS[moduleId];
  if (spec) {
    const rawScale = (bParams?.visualScale ?? spec.refVisualScale) / spec.refVisualScale;
    const scale = Math.max(0.6, Math.min(2.0, Number.isFinite(rawScale) ? rawScale : 1));
    return {
      minX: x + spec.minX * scale,
      maxX: x + spec.maxX * scale,
      minY: y + spec.minY * scale,
      maxY: y + spec.maxY * scale,
    };
  }

  const { w, h } = getBuildingFootprint(bParams, orientation);
  if (bParams?.isGate) {
    const centerX = Math.round(x) - Math.floor((w - 1) / 2) + (w - 1) * 0.5;
    const centerY = Math.round(y) - Math.floor((h - 1) / 2) + (h - 1) * 0.5;
    // Keep full span along wall tangent for flanking towers, tight wall thickness along pass normal
    const halfW = orientation === 'ns' ? 0.44 : w * 0.5;
    const halfH = orientation === 'ns' ? h * 0.5 : 0.44;
    return {
      minX: centerX - halfW,
      maxX: centerX + halfW,
      minY: centerY - halfH,
      maxY: centerY + halfH,
    };
  }

  if (bParams?.isFortification) {
    return {
      minX: x - 0.46,
      maxX: x + 0.46,
      minY: y - 0.46,
      maxY: y + 0.46,
    };
  }

  const halfW = w * 0.36;
  const halfH = h * 0.36;
  return {
    minX: x - halfW,
    maxX: x + halfW,
    minY: y - halfH,
    maxY: y + halfH,
  };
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

export function getEntityFootprintCells(
  cx: number,
  cy: number,
  bParams: BuildingParam | undefined,
  orientation?: GateOrientation,
): Array<{ x: number; y: number }> {
  if (bParams?.isGate && (orientation === 'horiz' || orientation === 'vert')) {
    const span = Math.max(2, Math.round(bParams.footprintW ?? 3));
    const minOff = -Math.floor((span - 1) / 2);
    const stepX = 1;
    const stepY = orientation === 'horiz' ? -1 : 1;
    const cells: Array<{ x: number; y: number }> = [];
    for (let i = 0; i < span; i++) {
      const k = minOff + i;
      cells.push({ x: cx + k * stepX, y: cy + k * stepY });
    }
    return cells;
  }
  const fp = getBuildingFootprint(bParams, orientation);
  return getFootprintCells(cx, cy, fp.w, fp.h);
}

export function normalizeGateOrientation(
  raw: unknown,
): GateOrientation | undefined {
  if (raw === 'ew' || raw === 'ns' || raw === 'horiz' || raw === 'vert') {
    return raw;
  }
  return undefined;
}

/**
 * Automatically chooses gate orientation ('ew', 'ns', 'horiz' SW-NE, or 'vert' NW-SE)
 * for any gate width (3×1 wooden gate OR 4×1 stone gate) by inspecting
 * walls underneath the candidate span AND walls at both outer attachment ends.
 */
export function resolveAutoGateOrientation(
  gx: number,
  gy: number,
  entities: Record<string, EntityInstance>,
  params: GameParameters,
  footprintW = 3,
): GateOrientation {
  const wallSet = new Set<string>();
  for (const ent of Object.values(entities)) {
    if (ent.entityType !== 'building') continue;
    const bp = params.buildings[ent.moduleId];
    if (!bp?.allowAdjacentWall) continue;
    for (const c of getEntityFootprintCells(Math.round(ent.x), Math.round(ent.y), bp, ent.orientation)) {
      wallSet.add(`${c.x},${c.y}`);
    }
  }

  const span = Math.max(2, Math.round(footprintW));
  const minOff = -Math.floor((span - 1) / 2);
  const maxOff = minOff + span - 1;

  const candidates: Array<{ orient: GateOrientation; stepX: number; stepY: number }> = [
    { orient: 'ew', stepX: 1, stepY: 0 },
    { orient: 'ns', stepX: 0, stepY: 1 },
    { orient: 'horiz', stepX: 1, stepY: -1 },
    { orient: 'vert', stepX: 1, stepY: 1 },
  ];

  let bestOrient: GateOrientation = 'ew';
  let bestScore = -1;

  for (const cand of candidates) {
    let score = 0;
    for (let k = minOff; k <= maxOff; k++) {
      if (k === 0) continue;
      if (wallSet.has(`${gx + k * cand.stepX},${gy + k * cand.stepY}`)) {
        score += 4;
      }
    }
    // Outer attachment ends directly collinear with the wall run
    const endBeforeX = gx + (minOff - 1) * cand.stepX;
    const endBeforeY = gy + (minOff - 1) * cand.stepY;
    const endAfterX = gx + (maxOff + 1) * cand.stepX;
    const endAfterY = gy + (maxOff + 1) * cand.stepY;
    if (wallSet.has(`${endBeforeX},${endBeforeY}`)) score += 3;
    if (wallSet.has(`${endAfterX},${endAfterY}`)) score += 3;

    // Secondary corner turn cues beside outer ends
    for (let oy = -1; oy <= 1; oy++) {
      for (let ox = -1; ox <= 1; ox++) {
        if (ox === 0 && oy === 0) continue;
        if (wallSet.has(`${endBeforeX + ox},${endBeforeY + oy}`)) {
          score += 0.5;
          break;
        }
      }
    }
    for (let oy = -1; oy <= 1; oy++) {
      for (let ox = -1; ox <= 1; ox++) {
        if (ox === 0 && oy === 0) continue;
        if (wallSet.has(`${endAfterX + ox},${endAfterY + oy}`)) {
          score += 0.5;
          break;
        }
      }
    }

    if (score > bestScore) {
      bestScore = score;
      bestOrient = cand.orient;
    }
  }

  return bestScore > 0 ? bestOrient : 'ew';
}

const isRoadTerrain = (t: TerrainType | undefined): boolean =>
  t === 'road_dirt' || t === 'road_cobble' || t === 'road_royal';

/**
 * Legacy-save auto-alignment helper for gates saved prior to orientation persistence.
 * Inspects surrounding walls/towers (including 1–2 tile corner gaps) AND perpendicular
 * entrance roads while ignoring un-oriented gates so legacy gates align cleanly on load.
 */
export function resolveLegacyGateOrientation(
  gx: number,
  gy: number,
  entities: Record<string, EntityInstance>,
  params: GameParameters,
  footprintW = 3,
  footprintH = 1,
  ignoreEntityId?: string,
  terrainAt?: (x: number, y: number) => TerrainType,
): GateOrientation {
  const wallSet = new Set<string>();
  for (const ent of Object.values(entities)) {
    if (ent.entityType !== 'building' || ent.hp <= 0) continue;
    if (ignoreEntityId && ent.id === ignoreEntityId) continue;
    const bp = params.buildings[ent.moduleId];
    if (!bp?.allowAdjacentWall) continue;
    // Skip other gates that do not yet have an orientation so they do not bias alignment
    if (bp.isGate && !normalizeGateOrientation(ent.orientation)) continue;
    for (const c of getEntityFootprintCells(Math.round(ent.x), Math.round(ent.y), bp, ent.orientation)) {
      wallSet.add(`${c.x},${c.y}`);
    }
  }

  const span = Math.max(2, Math.round(footprintW));
  const minOff = -Math.floor((span - 1) / 2);
  const maxOff = minOff + span - 1;

  const candidates: Array<{ orient: GateOrientation; stepX: number; stepY: number }> = [
    { orient: 'ew', stepX: 1, stepY: 0 },
    { orient: 'ns', stepX: 0, stepY: 1 },
    { orient: 'horiz', stepX: 1, stepY: -1 },
    { orient: 'vert', stepX: 1, stepY: 1 },
  ];

  let bestOrient: GateOrientation = 'ew';
  let bestScore = -1;

  for (const cand of candidates) {
    let score = 0;
    for (let k = minOff; k <= maxOff; k++) {
      if (k === 0) continue;
      if (wallSet.has(`${gx + k * cand.stepX},${gy + k * cand.stepY}`)) {
        score += 4;
      }
    }

    const endBeforeX = gx + (minOff - 1) * cand.stepX;
    const endBeforeY = gy + (minOff - 1) * cand.stepY;
    const endAfterX = gx + (maxOff + 1) * cand.stepX;
    const endAfterY = gy + (maxOff + 1) * cand.stepY;
    if (wallSet.has(`${endBeforeX},${endBeforeY}`)) score += 3;
    if (wallSet.has(`${endAfterX},${endAfterY}`)) score += 3;

    // 1–2 tile gap collinear extension (e.g. gate between corner watchtowers)
    for (let gap = 1; gap <= 2; gap++) {
      const bonus = gap === 1 ? 1.8 : 0.9;
      if (wallSet.has(`${endBeforeX - gap * cand.stepX},${endBeforeY - gap * cand.stepY}`)) {
        score += bonus;
      }
      if (wallSet.has(`${endAfterX + gap * cand.stepX},${endAfterY + gap * cand.stepY}`)) {
        score += bonus;
      }
    }

    // Secondary corner turn cues beside outer ends
    let hasBeforeTurn = false;
    for (let oy = -1; oy <= 1 && !hasBeforeTurn; oy++) {
      for (let ox = -1; ox <= 1; ox++) {
        if (ox === 0 && oy === 0) continue;
        if (wallSet.has(`${endBeforeX + ox},${endBeforeY + oy}`)) {
          hasBeforeTurn = true;
          score += 0.5;
          break;
        }
      }
    }
    let hasAfterTurn = false;
    for (let oy = -1; oy <= 1 && !hasAfterTurn; oy++) {
      for (let ox = -1; ox <= 1; ox++) {
        if (ox === 0 && oy === 0) continue;
        if (wallSet.has(`${endAfterX + ox},${endAfterY + oy}`)) {
          hasAfterTurn = true;
          score += 0.5;
          break;
        }
      }
    }

    // Road passage alignment: roads should run perpendicularly into the gate entrances,
    // NOT collinearly into the gate piers.
    if (terrainAt) {
      const { entrances } = getGateEntranceRoadCells(gx, gy, cand.orient, span, footprintH);
      const halfEnt = Math.ceil(entrances.length / 2);
      let frontHits = 0;
      let backHits = 0;
      entrances.forEach((cell, idx) => {
        if (isRoadTerrain(terrainAt(cell.x, cell.y))) {
          if (idx < halfEnt) frontHits += 1;
          else backHits += 1;
        }
      });
      score += (frontHits + backHits) * 1.1;
      if (frontHits > 0 && backHits > 0) {
        score += 1.6;
      }
    }

    if (score > bestScore) {
      bestScore = score;
      bestOrient = cand.orient;
    }
  }

  return bestScore > 0 ? bestOrient : 'ew';
}

/**
 * Returns a gate's footprint tiles, center archway tiles (1 lane for 3×1 wood gate,
 * 2 parallel lanes for 4×1 stone gate), outer solid pier tiles, and the corresponding
 * entrance road tiles on BOTH sides of the archway across all 4 gate orientations.
 */
export function getGateEntranceRoadCells(
  gx: number,
  gy: number,
  orientation: GateOrientation = 'ew',
  footprintW = 3,
  footprintH = 1,
): {
  footprint: Array<{ x: number; y: number }>;
  archTile: { x: number; y: number };
  archTiles: Array<{ x: number; y: number }>;
  pierTiles: Array<{ x: number; y: number }>;
  entrances: Array<{ x: number; y: number }>;
} {
  if (orientation === 'horiz' || orientation === 'vert') {
    const span = Math.max(2, Math.round(footprintW));
    const minOff = -Math.floor((span - 1) / 2);
    const stepX = 1;
    const stepY = orientation === 'horiz' ? -1 : 1;
    // Perpendicular road passage vectors:
    // 'horiz' wall (dx=+1, dy=-1) is crossed along (-1,-1) <-> (+1,+1) (up/down on screen)
    // 'vert' wall (dx=+1, dy=+1) is crossed along (-1,+1) <-> (+1,-1) (left/right on screen)
    const passX = orientation === 'horiz' ? 1 : 1;
    const passY = orientation === 'horiz' ? 1 : -1;

    const footprint: Array<{ x: number; y: number }> = [];
    const archTiles: Array<{ x: number; y: number }> = [];
    const pierTiles: Array<{ x: number; y: number }> = [];

    for (let i = 0; i < span; i++) {
      const k = minOff + i;
      const cell = { x: gx + k * stepX, y: gy + k * stepY };
      footprint.push(cell);
      if (span >= 3 && (i === 0 || i === span - 1)) {
        pierTiles.push(cell);
      } else {
        archTiles.push(cell);
      }
    }

    const archTile = archTiles[0] ?? { x: gx, y: gy };
    const entrances: Array<{ x: number; y: number }> = [];
    for (const ac of archTiles) {
      entrances.push({ x: ac.x - passX, y: ac.y - passY });
      entrances.push({ x: ac.x + passX, y: ac.y + passY });
    }
    return { footprint, archTile, archTiles, pierTiles, entrances };
  }

  const w = orientation === 'ns' ? footprintH : footprintW;
  const h = orientation === 'ns' ? footprintW : footprintH;
  const minX = gx - Math.floor((w - 1) / 2);
  const maxX = minX + w - 1;
  const minY = gy - Math.floor((h - 1) / 2);
  const maxY = minY + h - 1;

  const footprint = getFootprintCells(gx, gy, w, h);
  const archTiles: Array<{ x: number; y: number }> = [];
  const pierTiles: Array<{ x: number; y: number }> = [];

  if (orientation === 'ns') {
    for (const c of footprint) {
      if (h >= 3 && (c.y === minY || c.y === maxY)) {
        pierTiles.push(c);
      } else {
        archTiles.push(c);
      }
    }
  } else {
    for (const c of footprint) {
      if (w >= 3 && (c.x === minX || c.x === maxX)) {
        pierTiles.push(c);
      } else {
        archTiles.push(c);
      }
    }
  }

  const archTile =
    archTiles[0] ?? { x: Math.floor((minX + maxX) / 2), y: Math.floor((minY + maxY) / 2) };

  const entrances: Array<{ x: number; y: number }> = [];
  if (orientation === 'ns') {
    for (const ac of archTiles) {
      entrances.push({ x: minX - 1, y: ac.y });
      entrances.push({ x: maxX + 1, y: ac.y });
    }
  } else {
    for (const ac of archTiles) {
      entrances.push({ x: ac.x, y: minY - 1 });
      entrances.push({ x: ac.x, y: maxY + 1 });
    }
  }

  return { footprint, archTile, archTiles, pierTiles, entrances };
}

export const UNIFIED_MINE_BUILD_ID = 'mine' as const;

export const MINE_MODULE_IDS = ['coal_mine', 'iron_mine', 'gold_mine'] as const;
export type MineModuleId = (typeof MINE_MODULE_IDS)[number];

export const ORE_TO_MINE_MODULE: Record<OreDepositTerrain, MineModuleId> = {
  coal_deposit: 'coal_mine',
  iron_deposit: 'iron_mine',
  gold_deposit: 'gold_mine',
};

export function isMineModuleId(moduleId: string | null | undefined): moduleId is MineModuleId {
  return (
    moduleId === 'coal_mine' ||
    moduleId === 'iron_mine' ||
    moduleId === 'gold_mine'
  );
}

export interface MineDepositSnapResult {
  ok: boolean;
  gx: number;
  gy: number;
  oreTerrain: OreDepositTerrain | null;
  mineModuleId: MineModuleId | null;
  matchedTiles: number;
}

/**
 * Given ANY tile (gx, gy) of a 2x2 (4-tile) ore deposit, resolves the exact 2x2 footprint origin
 * (matching getFootprintCells(cx, cy, 2, 2)) and the corresponding mine module ID.
 */
export function resolveMineDepositSnap(args: {
  gx: number;
  gy: number;
  mapWidth: number;
  mapHeight: number;
  terrainOverrides: Record<string, TerrainType>;
  params: GameParameters;
  mapSeed?: number;
  regionId?: GlobalRegionId;
  sectorId?: string;
}): MineDepositSnapResult {
  const {
    gx,
    gy,
    mapWidth,
    mapHeight,
    terrainOverrides,
    params,
    mapSeed,
    regionId,
    sectorId,
  } = args;

  const getT = (x: number, y: number): TerrainType | null => {
    if (x < 0 || y < 0 || x >= mapWidth || y >= mapHeight) return null;
    return getEffectiveTerrainAt(
      x,
      y,
      mapWidth,
      mapHeight,
      terrainOverrides,
      mapSeed,
      params.mapGeneration,
      regionId,
      sectorId,
    );
  };

  const clickedTerrain = getT(gx, gy);
  if (!clickedTerrain || !isOreDepositTerrain(clickedTerrain)) {
    return {
      ok: false,
      gx,
      gy,
      oreTerrain: null,
      mineModuleId: null,
      matchedTiles: 0,
    };
  }

  // Because getFootprintCells(cx, cy, 2, 2) covers (cx,cy), (cx+1,cy), (cx,cy+1), (cx+1,cy+1),
  // any tile (gx,gy) belongs to one of 4 possible 2x2 origins.
  const candidates: Array<[number, number]> = [
    [gx, gy],
    [gx - 1, gy],
    [gx, gy - 1],
    [gx - 1, gy - 1],
  ];

  let bestCx = gx;
  let bestCy = gy;
  let bestCount = -1;

  for (const [cx, cy] of candidates) {
    if (cx < 0 || cy < 0 || cx + 1 >= mapWidth || cy + 1 >= mapHeight) continue;
    let count = 0;
    let hasOtherOre = false;
    for (let dx = 0; dx < 2; dx++) {
      for (let dy = 0; dy < 2; dy++) {
        const t = getT(cx + dx, cy + dy);
        if (t === clickedTerrain) count++;
        else if (t && isOreDepositTerrain(t)) hasOtherOre = true;
      }
    }
    if (hasOtherOre) continue;
    if (count > bestCount) {
      bestCount = count;
      bestCx = cx;
      bestCy = cy;
    }
    if (count === 4) break;
  }

  const oreTerrain = clickedTerrain as OreDepositTerrain;

  return {
    ok: bestCount === 4,
    gx: bestCx,
    gy: bestCy,
    oreTerrain,
    mineModuleId: ORE_TO_MINE_MODULE[oreTerrain],
    matchedTiles: Math.max(0, bestCount),
  };
}

/**
 * Shared authoritative building placement check used identically by server validation
 * and client isometric placement ghost preview:
 * - Supports unified 'mine' build mode by auto-snapping onto all 4 tiles of any 2x2 ore deposit
 * - Enforces map bounds
 * - Enforces strict 4-tile ore-deposit placement for mines (gold/coal/iron) and blocks regular buildings on ore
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
  sectorId?: string;
  orientation?: GateOrientation;
  ownerUid?: string;
}): {
  ok: boolean;
  error?: string;
  resolvedModuleId?: string;
  snappedGx?: number;
  snappedGy?: number;
  resolvedOrientation?: GateOrientation;
  replacedWallIds?: string[];
} {
  const {
    mapWidth,
    mapHeight,
    terrainOverrides,
    entities,
    params,
    mapSeed,
    regionId,
    sectorId,
  } = args;

  let gx = args.gx;
  let gy = args.gy;
  let buildingModuleId = args.buildingModuleId;

  if (buildingModuleId === UNIFIED_MINE_BUILD_ID || isMineModuleId(buildingModuleId)) {
    const snap = resolveMineDepositSnap({
      gx,
      gy,
      mapWidth,
      mapHeight,
      terrainOverrides,
      params,
      mapSeed,
      regionId,
      sectorId,
    });
    if (buildingModuleId === UNIFIED_MINE_BUILD_ID) {
      if (!snap.mineModuleId) {
        return {
          ok: false,
          error: 'მაღარო იდგმება მხოლოდ 4-უჯრიან მადნის საბადოზე (ნახშირი, რკინა ან ოქრო).',
        };
      }
      if (!snap.ok) {
        return {
          ok: false,
          error: 'მაღაროსთვის საჭიროა სრული 4-უჯრიანი (2×2) მადნის საბადო.',
          resolvedModuleId: snap.mineModuleId,
          snappedGx: snap.gx,
          snappedGy: snap.gy,
        };
      }
      buildingModuleId = snap.mineModuleId;
      gx = snap.gx;
      gy = snap.gy;
    } else if (snap.ok && snap.mineModuleId === buildingModuleId) {
      gx = snap.gx;
      gy = snap.gy;
    }
  }
  const bParams = params.buildings[buildingModuleId];
  if (!bParams) return { ok: false, error: 'უცნობი შენობა.' };

  const resolvedOrientation: GateOrientation | undefined = bParams.isGate
    ? args.orientation ??
      resolveAutoGateOrientation(gx, gy, entities, params, bParams.footprintW)
    : undefined;
  const { w, h } = getBuildingFootprint(bParams, resolvedOrientation);
  const cells = getEntityFootprintCells(gx, gy, bParams, resolvedOrientation);
  const requiredTerrain = bParams.requiredTerrain ?? null;

  let matchedOreCount = 0;

  for (const c of cells) {
    if (c.x < 0 || c.y < 0 || c.x >= mapWidth || c.y >= mapHeight) {
      return {
        ok: false,
        error: `შენობა (${w}×${h}) რუკის საზღვრებს სცდება.`,
        resolvedModuleId: buildingModuleId,
        snappedGx: gx,
        snappedGy: gy,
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
      sectorId,
    );
    const terrainName = params.terrain[terrain]?.name ?? terrain;

    if (requiredTerrain) {
      // Mine placement: ALL 4 cells of the 2x2 mine must sit squarely on its 4-tile ore deposit
      if (terrain === requiredTerrain) {
        matchedOreCount++;
      } else if (isOreDepositTerrain(terrain)) {
        const reqName = params.terrain[requiredTerrain]?.name ?? requiredTerrain;
        return {
          ok: false,
          error: `${bParams.shortName} იდგმება მხოლოდ ${reqName}-ზე (აქ ${terrainName}ა).`,
          resolvedModuleId: buildingModuleId,
          snappedGx: gx,
          snappedGy: gy,
        };
      } else {
        const reqName = params.terrain[requiredTerrain]?.name ?? requiredTerrain;
        return {
          ok: false,
          error: `${bParams.shortName} სრულად უნდა განლაგდეს 4-უჯრიან ${reqName}-ზე.`,
          resolvedModuleId: buildingModuleId,
          snappedGx: gx,
          snappedGy: gy,
        };
      }
    } else {
      // Regular non-mine building: cannot be placed on ore deposits or unbuildable terrain
      if (isOreDepositTerrain(terrain)) {
        return {
          ok: false,
          error: `${terrainName}-ზე მხოლოდ მაღარო იდგმება.`,
        };
      }
      const isRoadTile =
        terrain === 'road_dirt' || terrain === 'road_cobble' || terrain === 'road_royal';
      if (!params.terrain[terrain]?.buildable && !(bParams.isFortification && isRoadTile)) {
        return {
          ok: false,
          error: `ამ ადგილას (${terrainName}) მშენებლობა შეუძლებელია.`,
        };
      }
    }
  }

  if (requiredTerrain && matchedOreCount < cells.length) {
    const reqName = params.terrain[requiredTerrain]?.name ?? requiredTerrain;
    return {
      ok: false,
      error: `${bParams.shortName} იდგმება მხოლოდ 4-უჯრიან ${reqName}-ზე.`,
      resolvedModuleId: buildingModuleId,
      snappedGx: gx,
      snappedGy: gy,
    };
  }

  const gap = Math.max(0, Math.round(params.general.buildingMinSpacingTiles ?? 1));
  const cellSet = new Set(cells.map((c) => `${c.x},${c.y}`));
  const replacedWallIds: string[] = [];

  for (const other of Object.values(entities)) {
    if (other.entityType !== 'building') continue;
    const otherParams = params.buildings[other.moduleId];
    const otherCells = getEntityFootprintCells(
      Math.round(other.x),
      Math.round(other.y),
      otherParams,
      other.orientation,
    );

    const overlapsDirectly = otherCells.some((oc) => cellSet.has(`${oc.x},${oc.y}`));
    if (overlapsDirectly) {
      const canReplaceWallWithGate =
        bParams.isGate &&
        (other.moduleId === 'palisade' || other.moduleId === 'stone_wall') &&
        (!args.ownerUid || other.ownerUid === args.ownerUid);
      if (canReplaceWallWithGate) {
        replacedWallIds.push(other.id);
        continue;
      }
      return {
        ok: false,
        error: 'ეს ადგილი უკვე დაკავებულია სხვა შენობით.',
      };
    }

    const effectiveGap =
      bParams.allowAdjacentWall && otherParams?.allowAdjacentWall ? 0 : gap;

    if (effectiveGap > 0) {
      const violatesGap = cells.some((c) =>
        otherCells.some(
          (oc) =>
            Math.abs(c.x - oc.x) <= effectiveGap &&
            Math.abs(c.y - oc.y) <= effectiveGap,
        ),
      );
      if (violatesGap) {
        return {
          ok: false,
          error: `შენობები ერთმანეთთან მიდებით არ იდგმება (საჭიროა ${effectiveGap} უჯრა დაშორება).`,
        };
      }
    }
  }

  return {
    ok: true,
    resolvedModuleId: buildingModuleId,
    snappedGx: gx,
    snappedGy: gy,
    resolvedOrientation,
    replacedWallIds,
  };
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

export function getUnitEffectiveMaxHp(
  uParams: UnitParam | undefined,
  researchedTechs: string[] | undefined,
  params: GameParameters,
): number {
  if (!uParams) return 100;
  let hp = uParams.maxHp;
  if (uParams.branch === 'cavalry' || uParams.isMounted) {
    const pct = getTechBonusTotal(researchedTechs, 'cavalry_hp_percent', params);
    if (pct > 0) hp = Math.round(hp * (1 + pct / 100));
  }
  return Math.max(1, hp);
}

export function getUnitEffectiveRange(
  uParams: UnitParam | undefined,
  researchedTechs: string[] | undefined,
  params: GameParameters,
  terrain?: TerrainType,
): number {
  if (!uParams) return 1;
  let range = uParams.attackRange;
  if (uParams.branch === 'ranged') {
    range += getTechBonusTotal(researchedTechs, 'ranged_range_flat', params);
    if (terrain === 'hill') {
      range += Math.max(0, Number(uParams.highGroundRangeBonus ?? 0));
    }
  }
  return Math.max(0.5, Number(range.toFixed(2)));
}

export function getUnitMinAttackRange(uParams: UnitParam | undefined): number {
  if (!uParams || uParams.branch !== 'ranged') return 0;
  return Math.max(0, Number(uParams.minAttackRange ?? 0));
}

export function getUnitEffectiveReloadSec(
  uParams: UnitParam | undefined,
  researchedTechs: string[] | undefined,
  params: GameParameters,
): number {
  if (!uParams) return 1.2;
  let cd = uParams.attackCooldownSec;
  if (uParams.branch === 'artillery') {
    const reductionPct = Math.min(
      75,
      getTechBonusTotal(researchedTechs, 'artillery_reload_percent', params),
    );
    if (reductionPct > 0) {
      cd = cd * (1 - reductionPct / 100);
    }
  } else if (uParams.branch === 'ranged') {
    const reductionPct = Math.min(
      75,
      getTechBonusTotal(researchedTechs, 'ranged_reload_percent', params),
    );
    if (reductionPct > 0) {
      cd = cd * (1 - reductionPct / 100);
    }
  }
  return Math.max(0.35, Number(cd.toFixed(2)));
}

export function getBuildingEffectiveHealing(
  bParams: BuildingParam | undefined,
  buildingLevel: number,
  researchedTechs: string[] | undefined,
  params: GameParameters,
): { healRadius: number; healHpPerSec: number; healAllies: boolean } {
  const baseRadius = Math.max(0, Number(bParams?.healRadius ?? 0));
  const baseRate = Math.max(0, Number(bParams?.healHpPerSec ?? 0));
  if (baseRadius <= 0 || baseRate <= 0) {
    return { healRadius: 0, healHpPerSec: 0, healAllies: false };
  }
  const lvlRadiusFlat = getBuildingLevelEffectTotal(
    bParams,
    buildingLevel,
    'heal_radius_flat',
    params.modifiers,
  );
  const techRadiusFlat = getTechBonusTotal(researchedTechs, 'heal_radius_flat', params);
  const lvlRatePct = getBuildingLevelEffectTotal(
    bParams,
    buildingLevel,
    'heal_rate_percent',
    params.modifiers,
  );
  const techRatePct = getTechBonusTotal(researchedTechs, 'heal_rate_percent', params);
  const lvlHealAllies =
    getBuildingLevelEffectTotal(
      bParams,
      buildingLevel,
      'monastery_heal_allies',
      params.modifiers,
    ) > 0;
  const techHealAllies =
    getTechBonusTotal(researchedTechs, 'monastery_heal_allies', params) > 0;

  return {
    healRadius: Number(Math.max(0, baseRadius + lvlRadiusFlat + techRadiusFlat).toFixed(2)),
    healHpPerSec: Number(
      Math.max(0, baseRate * (1 + (lvlRatePct + techRatePct) / 100)).toFixed(2),
    ),
    healAllies: Boolean(bParams?.healAllies || lvlHealAllies || techHealAllies),
  };
}

export function getPlayerUpkeepPerSec(
  ownerUid: string,
  entities: Record<string, EntityInstance>,
  researchedTechs: string[] | undefined,
  params: GameParameters,
): { food: number; gold: number } {
  let food = 0;
  let gold = 0;
  const goldReductionPct = Math.min(
    80,
    getTechBonusTotal(researchedTechs, 'gold_upkeep_reduction_percent', params),
  );
  const goldMult = Math.max(0.2, 1 - goldReductionPct / 100);
  for (const entity of Object.values(entities)) {
    if (entity.entityType !== 'unit' || entity.ownerUid !== ownerUid) continue;
    const uParams = params.units?.[entity.moduleId];
    if (!uParams?.upkeepPerSec) continue;
    food += Number(uParams.upkeepPerSec.food ?? 0);
    gold += Number(uParams.upkeepPerSec.gold ?? 0) * goldMult;
  }
  return {
    food: Number(food.toFixed(3)),
    gold: Number(gold.toFixed(3)),
  };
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
  const isLegacyPreV14 = incomingVersion < 14;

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

  const isLegacyPreV17 = incomingVersion < 17;
  const isLegacyPreV18 = incomingVersion < 18;
  const isLegacyPreV19 = incomingVersion < 19;
  const isLegacyPreV20 = incomingVersion < 20;
  const isLegacyPreV21 = incomingVersion < 21;
  const isLegacyPreV22 = incomingVersion < 22;
  const isLegacyPreV23 = incomingVersion < 23;
  const isLegacyPreV24 = incomingVersion < 24;
  const isLegacyPreV25 = incomingVersion < 25;
  const isLegacyPreV26 = incomingVersion < 26;
  const isLegacyPreV27 = incomingVersion < 27;
  const legacyDim128 =
    isLegacyPreV17 &&
    candidate.general?.mapWidth === 128 &&
    candidate.general?.mapHeight === 128;

  const baseGen = base.mapGeneration ?? DEFAULT_MAP_GENERATION;
  const incGen = isLegacyPreV18 ? baseGen : candidate.mapGeneration;
  const incFarmEco = isLegacyPreV20 ? baseGen.farmEconomy : incGen?.farmEconomy;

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
      mapWidth:
        isLegacyPreV8 || legacyDim128
          ? base.general.mapWidth
          : clampInt(candidate.general?.mapWidth, 24, 256, base.general.mapWidth),
      mapHeight:
        isLegacyPreV8 || legacyDim128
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
      mountainClusters: sanitizeClusterRange(incGen?.mountainClusters, baseGen.mountainClusters),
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
          incFarmEco?.initialFoodReserve,
          50,
          20000,
          baseGen.farmEconomy.initialFoodReserve,
        ),
        reseedWoodCost: clampInt(
          incFarmEco?.reseedWoodCost,
          0,
          2000,
          baseGen.farmEconomy.reseedWoodCost,
        ),
        sowTimeSec: clampNumber(
          incFarmEco?.sowTimeSec,
          0.5,
          300,
          baseGen.farmEconomy?.sowTimeSec ?? 12,
        ),
        reseedTimeSec: clampNumber(
          incFarmEco?.reseedTimeSec,
          0.5,
          300,
          baseGen.farmEconomy?.reseedTimeSec ?? 15,
        ),
        farmRetryIntervalSec: clampNumber(
          incFarmEco?.farmRetryIntervalSec,
          1,
          60,
          baseGen.farmEconomy?.farmRetryIntervalSec ?? 5,
        ),
      },
    },
    limits: {
      maxTotalBuildingsPerPlayer: clampInt(
        isLegacyPreV20 ? base.limits.maxTotalBuildingsPerPlayer : candidate.limits?.maxTotalBuildingsPerPlayer,
        5,
        500,
        base.limits.maxTotalBuildingsPerPlayer,
      ),
      maxTotalUnitsPerPlayer: clampInt(
        isLegacyPreV20 ? base.limits.maxTotalUnitsPerPlayer : candidate.limits?.maxTotalUnitsPerPlayer,
        5,
        500,
        base.limits.maxTotalUnitsPerPlayer,
      ),
      maxBuildingCounts: {
        ...base.limits.maxBuildingCounts,
        ...(isLegacyPreV20 ? {} : candidate.limits?.maxBuildingCounts ?? {}),
      },
      maxUnitCounts: {
        ...base.limits.maxUnitCounts,
        ...(isLegacyPreV20 ? {} : candidate.limits?.maxUnitCounts ?? {}),
      },
    },
    resources: { ...base.resources },
    terrain: { ...base.terrain },
    unitUpgradeConfig: getUnitUpgradeConfig(candidate.unitUpgradeConfig ?? base.unitUpgradeConfig),
    roadConstruction: {
      road_dirt: {
        ...DEFAULT_ROAD_CONSTRUCTION.road_dirt,
        cost: { ...DEFAULT_ROAD_CONSTRUCTION.road_dirt.cost },
      },
      road_cobble: {
        ...DEFAULT_ROAD_CONSTRUCTION.road_cobble,
        cost: { ...DEFAULT_ROAD_CONSTRUCTION.road_cobble.cost },
      },
      road_royal: {
        ...DEFAULT_ROAD_CONSTRUCTION.road_royal,
        cost: { ...DEFAULT_ROAD_CONSTRUCTION.road_royal.cost },
      },
    },
    bridgeConstruction: {
      wood: {
        ...DEFAULT_BRIDGE_CONSTRUCTION.wood,
        costPerTile: { ...DEFAULT_BRIDGE_CONSTRUCTION.wood.costPerTile },
      },
      stone: {
        ...DEFAULT_BRIDGE_CONSTRUCTION.stone,
        costPerTile: { ...DEFAULT_BRIDGE_CONSTRUCTION.stone.costPerTile },
      },
    },
    buildings: { ...base.buildings },
    units: { ...base.units },
    technologies: { ...base.technologies },
    modifiers: {
      ...base.modifiers,
      ...(isLegacyPreV20 ? {} : candidate.modifiers ?? {}),
    },
    factions: {
      ...base.factions,
      ...(candidate.factions ?? {}),
    },
  };

  for (const rTier of ['road_dirt', 'road_cobble', 'road_royal'] as const) {
    const incomingTier = isLegacyPreV20 ? undefined : candidate.roadConstruction?.[rTier];
    const fbTier = base.roadConstruction?.[rTier] ?? DEFAULT_ROAD_CONSTRUCTION[rTier];
    const sanitizedCost = createEmptyResources();
    for (const rid of RESOURCE_IDS) {
      sanitizedCost[rid] = clampInt(
        incomingTier?.cost?.[rid],
        0,
        100000,
        fbTier.cost[rid] ?? 0,
      );
    }
    merged.roadConstruction![rTier] = {
      cost: sanitizedCost,
      buildTimeSec: clampNumber(
        incomingTier?.buildTimeSec,
        0.5,
        120,
        fbTier.buildTimeSec,
      ),
      speedBonusPercent: clampNumber(
        incomingTier?.speedBonusPercent,
        0,
        300,
        fbTier.speedBonusPercent ?? 25,
      ),
      hp: clampInt(incomingTier?.hp, 50, 10000, fbTier.hp ?? 150),
      prerequisites: Array.isArray(incomingTier?.prerequisites)
        ? incomingTier.prerequisites
        : [...(fbTier.prerequisites ?? [])],
      canUpgradeTo:
        incomingTier?.canUpgradeTo !== undefined
          ? incomingTier.canUpgradeTo
          : fbTier.canUpgradeTo ?? null,
    };
  }

  for (const mat of ['wood', 'stone'] as const) {
    const incomingBridge =
      isLegacyPreV20 || isLegacyPreV27 ? undefined : candidate.bridgeConstruction?.[mat];
    const fbBridge = base.bridgeConstruction?.[mat] ?? DEFAULT_BRIDGE_CONSTRUCTION[mat];
    const sanitizedCost = createEmptyResources();
    for (const rid of RESOURCE_IDS) {
      sanitizedCost[rid] = clampInt(
        incomingBridge?.costPerTile?.[rid],
        0,
        100000,
        fbBridge.costPerTile[rid] ?? 0,
      );
    }
    merged.bridgeConstruction![mat] = {
      costPerTile: sanitizedCost,
      buildTimePerTileSec: clampNumber(
        incomingBridge?.buildTimePerTileSec,
        0.5,
        600,
        fbBridge.buildTimePerTileSec,
      ),
      speedBonusPercent: clampNumber(
        incomingBridge?.speedBonusPercent,
        0,
        300,
        fbBridge.speedBonusPercent,
      ),
      hpPerTile: clampInt(incomingBridge?.hpPerTile, 100, 10000, fbBridge.hpPerTile),
      blocksHeavyArtillery:
        typeof incomingBridge?.blocksHeavyArtillery === 'boolean'
          ? incomingBridge.blocksHeavyArtillery
          : fbBridge.blocksHeavyArtillery,
      prerequisites: Array.isArray(incomingBridge?.prerequisites)
        ? incomingBridge.prerequisites
        : [...(fbBridge.prerequisites ?? [])],
    };
  }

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
    if (!isLegacyPreV20 && candidate.resources?.[resId]) {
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

  const isLegacyPreV15 = incomingVersion < 15;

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
      if (
        terrainKey === 'road_dirt' ||
        terrainKey === 'road_cobble' ||
        terrainKey === 'road_royal' ||
        terrainKey === 'river' ||
        terrainKey === 'bridge' ||
        terrainKey === 'mountain'
      ) {
        merged.terrain[terrainKey].buildable = false;
      }
      if (terrainKey === 'river' || terrainKey === 'mountain') {
        merged.terrain[terrainKey].passable = false;
        merged.terrain[terrainKey].speedModifierPercent = -100;
      }
      if (
        terrainKey === 'forest' &&
        isLegacyPreV15 &&
        typeof candidate.terrain[terrainKey]?.passable !== 'boolean'
      ) {
        merged.terrain[terrainKey].passable = false;
      }
    } else {
      merged.terrain[terrainKey] = { ...base.terrain[terrainKey] };
    }
  }

  const isLegacyPreV12 = incomingVersion < 12;

  const validUpgradeEffectKinds: readonly UpgradeEffectKind[] = [
    'hp_percent',
    'defense_flat',
    'population_flat',
    'production_percent',
    'train_speed_percent',
    'resource_reserve_flat',
    'dropoff_bonus_percent',
    'tower_attack_flat',
    'tower_range_flat',
    'tower_cannonballs',
    'heal_rate_percent',
    'heal_radius_flat',
    'monastery_heal_allies',
  ];
  const validTechEffectKinds: readonly TechnologyEffectKind[] = [
    'attack_percent',
    'melee_cavalry_attack_percent',
    'defense_percent',
    'infantry_attack_percent',
    'infantry_ranged_defense_flat',
    'ranged_attack_percent',
    'ranged_range_flat',
    'ranged_reload_percent',
    'cavalry_speed_percent',
    'cavalry_hp_percent',
    'gather_speed_percent',
    'stone_gather_percent',
    'farm_gather_percent',
    'mine_output_percent',
    'carry_capacity_flat',
    'build_speed_percent',
    'building_hp_percent',
    'stone_bridges',
    'royal_roads',
    'artillery_attack_percent',
    'artillery_reload_percent',
    'artillery_close_aoe_percent',
    'gold_upkeep_reduction_percent',
    'heal_rate_percent',
    'heal_radius_flat',
    'monastery_heal_allies',
  ];

  const sanitizePrerequisiteRules = (rawRules: unknown): PrerequisiteRule[] => {
    if (!Array.isArray(rawRules)) return [];
    const out: PrerequisiteRule[] = [];
    for (const r of rawRules) {
      if (!r || typeof r !== 'object') continue;
      const obj = r as Record<string, unknown>;
      if (obj.kind === 'building' && typeof obj.buildingId === 'string' && obj.buildingId.trim()) {
        out.push({
          kind: 'building',
          buildingId: obj.buildingId.trim(),
          minLevel: clampInt(obj.minLevel, 1, 10, 1),
        });
      } else if (obj.kind === 'tech' && typeof obj.techId === 'string' && obj.techId.trim()) {
        out.push({
          kind: 'tech',
          techId: obj.techId.trim(),
        });
      }
    }
    return out;
  };

  for (const bKey of Object.keys(base.buildings)) {
    const incomingB = isLegacyPreV20 ? undefined : candidate.buildings?.[bKey];
    if (incomingB) {
      const sanitizedUpgradeLevels: BuildingUpgradeLevelParam[] | undefined = Array.isArray(
        incomingB.upgradeLevels,
      )
        ? incomingB.upgradeLevels
            .filter((u): u is BuildingUpgradeLevelParam => Boolean(u && typeof u === 'object'))
            .map((u, idx) => {
              const cost = createEmptyResources();
              for (const rid of RESOURCE_IDS) {
                cost[rid] = clampInt(u.cost?.[rid], 0, 100000, 0);
              }
              const effects: UpgradeLevelEffect[] = Array.isArray(u.effects)
                ? u.effects
                    .filter(
                      (ef): ef is UpgradeLevelEffect =>
                        Boolean(
                          ef &&
                            typeof ef === 'object' &&
                            validUpgradeEffectKinds.includes(ef.kind),
                        ),
                    )
                    .map((ef) => ({
                      kind: ef.kind,
                      value: clampNumber(ef.value, -500, 1000, 0),
                    }))
                : [];
              return {
                level: clampInt(u.level, 2, 10, idx + 2),
                name: typeof u.name === 'string' ? u.name.slice(0, 80) : `დონე ${idx + 2}`,
                description: typeof u.description === 'string' ? u.description.slice(0, 240) : '',
                upgradeTimeSec: clampInt(u.upgradeTimeSec, 2, 600, 12),
                cost,
                effects,
                requirements: sanitizePrerequisiteRules(u.requirements),
              };
            })
            .sort((a, b) => a.level - b.level)
        : undefined;

      const resolvedMaxLevel = sanitizedUpgradeLevels
        ? sanitizedUpgradeLevels.length > 0
          ? Math.max(1, ...sanitizedUpgradeLevels.map((u) => u.level))
          : 1
        : clampInt(incomingB.maxLevel, 1, 10, base.buildings[bKey].maxLevel);

      const resolvedMineOreVisual =
        incomingB.mineOreVisual !== undefined
          ? incomingB.mineOreVisual
          : base.buildings[bKey].mineOreVisual;

      const sanitizedBuilding: BuildingParam = {
        ...base.buildings[bKey],
        ...incomingB,
        id: bKey,
        isDropoff: incomingB.isDropoff ?? base.buildings[bKey].isDropoff ?? false,
        requiresBuildings: Array.isArray(incomingB.requiresBuildings)
          ? incomingB.requiresBuildings.filter(
              (id): id is string => typeof id === 'string' && id in base.buildings,
            )
          : [...base.buildings[bKey].requiresBuildings],
        requirements: Array.isArray(incomingB.requirements)
          ? sanitizePrerequisiteRules(incomingB.requirements)
          : sanitizePrerequisiteRules(base.buildings[bKey].requirements),
        trainsUnits: Array.isArray(incomingB.trainsUnits)
          ? incomingB.trainsUnits.filter(
              (id): id is string => typeof id === 'string' && id in base.units,
            )
          : [...base.buildings[bKey].trainsUnits],
        footprintW: clampInt(incomingB.footprintW, 1, 5, base.buildings[bKey].footprintW),
        footprintH: clampInt(incomingB.footprintH, 1, 5, base.buildings[bKey].footprintH),
        visualScale: clampNumber(incomingB.visualScale, 1.5, 10, base.buildings[bKey].visualScale),
        maxLevel: resolvedMaxLevel,
        upgradeTimeSec: clampInt(incomingB.upgradeTimeSec, 2, 300, base.buildings[bKey].upgradeTimeSec),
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
          100,
          base.buildings[bKey].populationBonus,
        ),
        healRadius:
          incomingB.healRadius !== undefined
            ? clampNumber(incomingB.healRadius, 0, 20, base.buildings[bKey].healRadius ?? 0)
            : base.buildings[bKey].healRadius,
        healHpPerSec:
          incomingB.healHpPerSec !== undefined
            ? clampNumber(incomingB.healHpPerSec, 0, 100, base.buildings[bKey].healHpPerSec ?? 0)
            : base.buildings[bKey].healHpPerSec,
        healAllies: incomingB.healAllies ?? base.buildings[bKey].healAllies,
        isFortification: incomingB.isFortification ?? base.buildings[bKey].isFortification,
        isGate: incomingB.isGate ?? base.buildings[bKey].isGate,
        allowAdjacentWall: incomingB.allowAdjacentWall ?? base.buildings[bKey].allowAdjacentWall,
        attackDamage:
          incomingB.attackDamage !== undefined
            ? clampNumber(incomingB.attackDamage, 0, 500, base.buildings[bKey].attackDamage ?? 0)
            : base.buildings[bKey].attackDamage,
        attackRange:
          incomingB.attackRange !== undefined
            ? clampNumber(incomingB.attackRange, 0, 24, base.buildings[bKey].attackRange ?? 0)
            : base.buildings[bKey].attackRange,
        attackCooldownSec:
          incomingB.attackCooldownSec !== undefined
            ? clampNumber(incomingB.attackCooldownSec, 0.2, 30, base.buildings[bKey].attackCooldownSec ?? 1.5)
            : base.buildings[bKey].attackCooldownSec,
        projectileStyle:
          incomingB.projectileStyle === 'arc' || incomingB.projectileStyle === 'flat'
            ? incomingB.projectileStyle
            : base.buildings[bKey].projectileStyle,
        projectileSpeed:
          incomingB.projectileSpeed !== undefined
            ? clampNumber(incomingB.projectileSpeed, 3, 40, base.buildings[bKey].projectileSpeed ?? 12)
            : base.buildings[bKey].projectileSpeed,
        projectileAccuracy:
          incomingB.projectileAccuracy !== undefined
            ? clampNumber(incomingB.projectileAccuracy, 0.2, 1, base.buildings[bKey].projectileAccuracy ?? 0.92)
            : base.buildings[bKey].projectileAccuracy,
        projectileArcHeight:
          incomingB.projectileArcHeight !== undefined
            ? clampNumber(incomingB.projectileArcHeight, 0.05, 4, base.buildings[bKey].projectileArcHeight ?? 1.5)
            : base.buildings[bKey].projectileArcHeight,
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
      if (sanitizedUpgradeLevels) {
        sanitizedBuilding.upgradeLevels = sanitizedUpgradeLevels;
      } else {
        delete sanitizedBuilding.upgradeLevels;
      }
      if (resolvedMineOreVisual !== undefined) {
        sanitizedBuilding.mineOreVisual = resolvedMineOreVisual;
      } else {
        delete sanitizedBuilding.mineOreVisual;
      }
      merged.buildings[bKey] = sanitizedBuilding;
      if (isLegacyPreV4 && bKey === 'smithy') {
        merged.buildings[bKey].trainsUnits = [];
        merged.buildings[bKey].requiresBuildings = [...base.buildings[bKey].requiresBuildings];
        merged.buildings[bKey].description = base.buildings[bKey].description;
      }
      if (isLegacyPreV19 && bKey === 'artillery_foundry' && merged.buildings[bKey].trainsUnits.length === 0) {
        merged.buildings[bKey].trainsUnits = [...base.buildings[bKey].trainsUnits];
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
      if (isLegacyPreV14 && (bKey === 'coal_mine' || bKey === 'iron_mine' || bKey === 'gold_mine')) {
        merged.buildings[bKey].cost = { ...base.buildings[bKey].cost };
      }
      if (isLegacyPreV21 && (bKey === 'watchtower' || bKey === 'gate')) {
        merged.buildings[bKey].footprintW = base.buildings[bKey].footprintW;
        merged.buildings[bKey].footprintH = base.buildings[bKey].footprintH;
        merged.buildings[bKey].visualScale = base.buildings[bKey].visualScale;
        merged.buildings[bKey].description = base.buildings[bKey].description;
      }
      if (isLegacyPreV22 && bKey === 'gate') {
        merged.buildings[bKey].footprintW = base.buildings[bKey].footprintW;
        merged.buildings[bKey].footprintH = base.buildings[bKey].footprintH;
        merged.buildings[bKey].visualScale = base.buildings[bKey].visualScale;
        merged.buildings[bKey].description = base.buildings[bKey].description;
      }
      if (isLegacyPreV23 && (bKey === 'gate' || bKey === 'wood_gate')) {
        merged.buildings[bKey] = {
          ...base.buildings[bKey],
          cost: { ...base.buildings[bKey].cost },
          upgradeBaseCost: { ...base.buildings[bKey].upgradeBaseCost },
          productionPerCycle: { ...base.buildings[bKey].productionPerCycle },
          requiresBuildings: [...(base.buildings[bKey].requiresBuildings ?? [])],
          requirements: [...(base.buildings[bKey].requirements ?? [])],
          extractsResources: [...(base.buildings[bKey].extractsResources ?? [])],
          trainsUnits: [...(base.buildings[bKey].trainsUnits ?? [])],
          upgradeLevels: [...(base.buildings[bKey].upgradeLevels ?? [])],
        };
      }
      if (
        isLegacyPreV27 &&
        (bKey === 'palisade' ||
          bKey === 'stone_wall' ||
          bKey === 'wood_gate' ||
          bKey === 'gate' ||
          bKey === 'watchtower')
      ) {
        merged.buildings[bKey].maxHp = base.buildings[bKey].maxHp;
        if (bKey === 'stone_wall') {
          merged.buildings[bKey].description = base.buildings[bKey].description;
        }
      }
      if (bKey === 'market') {
        // Market is strictly a resource-exchange building: no levels, no passive gold, no worker drop-off
        merged.buildings[bKey].maxLevel = 1;
        merged.buildings[bKey].upgradeLevels = [];
        merged.buildings[bKey].isDropoff = false;
        merged.buildings[bKey].extractsResources = [];
        merged.buildings[bKey].productionPerCycle = createEmptyResources();
        merged.buildings[bKey].description = base.buildings[bKey].description;
      }
    }
  }

  for (const uKey of Object.keys(base.units)) {
    const incomingU = isLegacyPreV20 ? undefined : candidate.units?.[uKey];
    if (incomingU) {
      merged.units[uKey] = {
        ...base.units[uKey],
        ...incomingU,
        id: uKey,
        branch: incomingU.branch ?? base.units[uKey].branch,
        requiredBuildingLevel: clampInt(
          incomingU.requiredBuildingLevel,
          1,
          10,
          base.units[uKey].requiredBuildingLevel,
        ),
        requirements: Array.isArray(incomingU.requirements)
          ? sanitizePrerequisiteRules(incomingU.requirements)
          : sanitizePrerequisiteRules(base.units[uKey].requirements),
        carryCapacity: clampInt(
          incomingU.carryCapacity,
          0,
          500,
          base.units[uKey].carryCapacity,
        ),
        splashRadius:
          incomingU.splashRadius !== undefined
            ? clampNumber(incomingU.splashRadius, 0, 8, base.units[uKey].splashRadius ?? 0)
            : base.units[uKey].splashRadius,
        buildingDamageMultiplier:
          incomingU.buildingDamageMultiplier !== undefined
            ? clampNumber(
                incomingU.buildingDamageMultiplier,
                0.5,
                10,
                base.units[uKey].buildingDamageMultiplier ?? 1,
              )
            : base.units[uKey].buildingDamageMultiplier,
        minAttackRange:
          incomingU.minAttackRange !== undefined
            ? clampNumber(incomingU.minAttackRange, 0, 5, base.units[uKey].minAttackRange ?? 0)
            : base.units[uKey].minAttackRange,
        highGroundRangeBonus:
          incomingU.highGroundRangeBonus !== undefined
            ? clampNumber(incomingU.highGroundRangeBonus, 0, 5, base.units[uKey].highGroundRangeBonus ?? 0)
            : base.units[uKey].highGroundRangeBonus,
        projectileStyle:
          incomingU.projectileStyle === 'arc' || incomingU.projectileStyle === 'flat'
            ? incomingU.projectileStyle
            : base.units[uKey].projectileStyle,
        projectileSpeed:
          incomingU.projectileSpeed !== undefined
            ? clampNumber(incomingU.projectileSpeed, 3, 40, base.units[uKey].projectileSpeed ?? 10)
            : base.units[uKey].projectileSpeed,
        projectileAccuracy:
          incomingU.projectileAccuracy !== undefined
            ? clampNumber(incomingU.projectileAccuracy, 0.2, 1, base.units[uKey].projectileAccuracy ?? 0.85)
            : base.units[uKey].projectileAccuracy,
        projectileArcHeight:
          incomingU.projectileArcHeight !== undefined
            ? clampNumber(incomingU.projectileArcHeight, 0.05, 4, base.units[uKey].projectileArcHeight ?? 1.2)
            : base.units[uKey].projectileArcHeight,
        baseSpeed: clampNumber(
          incomingU.baseSpeed,
          0.1,
          12,
          base.units[uKey].baseSpeed,
        ),
        cost: {
          ...base.units[uKey].cost,
          ...(incomingU.cost ?? {}),
        },
      };
      if (isLegacyPreV26 && base.units[uKey].branch !== 'civilian') {
        merged.units[uKey].baseSpeed = clampNumber(
          Math.round((merged.units[uKey].baseSpeed / 2) * 1000) / 1000,
          0.1,
          12,
          base.units[uKey].baseSpeed,
        );
      }
      if (isLegacyPreV24 && (uKey === 'archer' || uKey === 'crossbowman' || uKey === 'kipchak_horse_archer')) {
        merged.units[uKey].description = base.units[uKey].description;
      }
      if (isLegacyPreV6 && uKey === 'worker') {
        merged.units[uKey].name = base.units[uKey].name;
        merged.units[uKey].description = base.units[uKey].description;
      }
    }
  }

  // Dynamic Technologies: in v12+ respect admin-added & admin-deleted techs; for legacy configs (<v12) merge defaults cleanly
  const normalizeTech = (tKey: string, incomingT: Partial<TechnologyParam>, fallback?: TechnologyParam): TechnologyParam => {
    const fb = fallback ?? {
      id: tKey,
      name: incomingT.name || tKey,
      description: incomingT.description || '',
      buildingModuleId: 'smithy',
      requiredBuildingLevel: 1,
      researchTimeSec: 15,
      cost: createEmptyResources(),
      effectKind: 'attack_percent' as TechnologyEffectKind,
      value: 10,
      requirements: [],
    };
    const safeCost = createEmptyResources();
    for (const rid of RESOURCE_IDS) {
      safeCost[rid] = clampInt(incomingT.cost?.[rid], 0, 100000, fb.cost?.[rid] ?? 0);
    }
    const effectKind = validTechEffectKinds.includes(incomingT.effectKind as TechnologyEffectKind)
      ? (incomingT.effectKind as TechnologyEffectKind)
      : fb.effectKind;
    const buildingModuleId =
      typeof incomingT.buildingModuleId === 'string' && incomingT.buildingModuleId in merged.buildings
        ? incomingT.buildingModuleId
        : fb.buildingModuleId;
    return {
      id: tKey,
      name: typeof incomingT.name === 'string' && incomingT.name.trim() ? incomingT.name.slice(0, 100) : fb.name,
      description: typeof incomingT.description === 'string' ? incomingT.description.slice(0, 320) : fb.description,
      buildingModuleId,
      requiredBuildingLevel: clampInt(incomingT.requiredBuildingLevel, 1, 10, fb.requiredBuildingLevel),
      researchTimeSec: clampInt(incomingT.researchTimeSec, 2, 300, fb.researchTimeSec),
      value: clampNumber(incomingT.value, 0, 500, fb.value),
      effectKind,
      cost: safeCost,
      requirements: sanitizePrerequisiteRules(incomingT.requirements),
    };
  };

  if (isLegacyPreV20) {
    merged.technologies = {};
    for (const [tKey, baseTech] of Object.entries(base.technologies)) {
      merged.technologies[tKey] = {
        ...baseTech,
        cost: { ...baseTech.cost },
        requirements: [...(baseTech.requirements ?? [])],
      };
    }
  } else if (!isLegacyPreV12 && candidate.technologies && typeof candidate.technologies === 'object') {
    merged.technologies = {};
    for (const [tKey, incomingT] of Object.entries(candidate.technologies)) {
      if (!incomingT || typeof incomingT !== 'object') continue;
      merged.technologies[tKey] = normalizeTech(tKey, incomingT, base.technologies[tKey]);
    }
  } else {
    for (const tKey of Object.keys(base.technologies)) {
      const incomingT = candidate.technologies?.[tKey];
      if (incomingT) {
        merged.technologies[tKey] = normalizeTech(tKey, incomingT, base.technologies[tKey]);
        if (isLegacyPreV6 && tKey === 'tech_wheelbarrows') {
          merged.technologies[tKey].description = base.technologies[tKey].description;
        }
        if (isLegacyPreV7 && tKey === 'tech_deep_shafts') {
          merged.technologies[tKey].buildingModuleId = 'smithy';
        }
      }
    }
    if (candidate.technologies && typeof candidate.technologies === 'object') {
      for (const [tKey, incomingT] of Object.entries(candidate.technologies)) {
        if (!merged.technologies[tKey] && incomingT && typeof incomingT === 'object') {
          merged.technologies[tKey] = normalizeTech(tKey, incomingT);
        }
      }
    }
  }

  // Seed new v16 Academy technology (Stone Bridges) into existing pre-v16 configs
  if (incomingVersion < 16 && !merged.technologies.tech_stone_bridges && base.technologies.tech_stone_bridges) {
    merged.technologies.tech_stone_bridges = { ...base.technologies.tech_stone_bridges };
  }

  // v25: Relocate military barracks/arsenal technologies into smithy & academy and refresh descriptions
  if (isLegacyPreV25) {
    const v25Relocations: Record<string, { buildingModuleId: string; requiredBuildingLevel: number }> = {
      tech_infantry_drill: { buildingModuleId: 'academy', requiredBuildingLevel: 1 },
      tech_heavy_shields: { buildingModuleId: 'smithy', requiredBuildingLevel: 2 },
      tech_fletching: { buildingModuleId: 'smithy', requiredBuildingLevel: 1 },
      tech_extended_bow_range: { buildingModuleId: 'academy', requiredBuildingLevel: 2 },
      tech_stirrups: { buildingModuleId: 'academy', requiredBuildingLevel: 1 },
      tech_horse_barding: { buildingModuleId: 'smithy', requiredBuildingLevel: 3 },
      tech_bronze_ordnance: { buildingModuleId: 'smithy', requiredBuildingLevel: 2 },
      tech_grapeshot_canister: { buildingModuleId: 'smithy', requiredBuildingLevel: 3 },
    };
    for (const [tKey, targetLoc] of Object.entries(v25Relocations)) {
      if (merged.technologies[tKey]) {
        merged.technologies[tKey].buildingModuleId = targetLoc.buildingModuleId;
        merged.technologies[tKey].requiredBuildingLevel = targetLoc.requiredBuildingLevel;
      } else if (base.technologies[tKey]) {
        merged.technologies[tKey] = {
          ...base.technologies[tKey],
          cost: { ...base.technologies[tKey].cost },
          requirements: [...(base.technologies[tKey].requirements ?? [])],
        };
      }
    }
    for (const bKey of [
      'smithy',
      'academy',
      'infantry_barracks',
      'archer_barracks',
      'cavalry_barracks',
      'artillery_foundry',
    ]) {
      if (merged.buildings[bKey] && base.buildings[bKey]) {
        merged.buildings[bKey].description = base.buildings[bKey].description;
      }
    }
  }

  // Ensure no technology remains assigned to the pure-exchange Market building
  for (const tKey of Object.keys(merged.technologies)) {
    if (merged.technologies[tKey]?.buildingModuleId === 'market') {
      delete merged.technologies[tKey];
    }
  }

  return stripUndefinedDeep(merged);
}

function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return value;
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

export type ResourceId = 'food' | 'wood' | 'stone' | 'iron' | 'gold' | 'coal';

export const RESOURCE_IDS: ResourceId[] = [
  'food',
  'wood',
  'stone',
  'iron',
  'gold',
  'coal',
];

export type ResourceBundle = Record<ResourceId, number>;

export type OreDepositTerrain = 'gold_deposit' | 'coal_deposit' | 'iron_deposit';

export type RoadTerrainType = 'road_dirt' | 'road_cobble' | 'road_royal';
export type RoadTier = 1 | 2 | 3;

export type BridgeOrientation = 'NW_SE' | 'NE_SW' | 'E_W' | 'N_S';
export type GateOrientation = 'ew' | 'ns' | 'horiz' | 'vert';
export type BridgeMaterial = 'wood' | 'stone';
export type BridgeWidthTier = 1 | 2 | 3;

export interface BridgeGridPoint {
  x: number;
  y: number;
}

export interface RoadBuildTierConfig {
  cost: ResourceBundle;
  buildTimeSec: number;
  speedBonusPercent?: number;
  hp?: number;
  prerequisites?: PrerequisiteRule[];
  canUpgradeTo?: RoadTerrainType | null;
}

export interface BridgeTierConfig {
  costPerTile: ResourceBundle;
  buildTimePerTileSec: number;
  speedBonusPercent: number;
  hpPerTile: number;
  blocksHeavyArtillery: boolean;
  prerequisites?: PrerequisiteRule[];
}

export interface RoadBuildOrder {
  id: string;
  ownerUid: string;
  gridX: number;
  gridY: number;
  targetTerrain: RoadTerrainType;
  progress: number; // 0..1
}

export interface BridgeWideningState {
  targetWidthTier: BridgeWidthTier;
  buildProgress: number; // 0..1
  deckTiles: BridgeGridPoint[];
  portalTilesA: BridgeGridPoint[];
  portalTilesB: BridgeGridPoint[];
}

export interface BridgeStructure {
  id: string;
  ownerUid: string;
  bankA: BridgeGridPoint;
  bankB: BridgeGridPoint;
  orientation: BridgeOrientation;
  /** Integer grid step from bankA toward bankB along bridge axis */
  stepX: number;
  stepY: number;
  /** Integer grid perpendicular step used for widening to 2 or 3 parallel lanes */
  perpX: number;
  perpY: number;
  /** Exact count of modular river sections spanning between bankA and bankB */
  sectionCount: number;
  /** Parallel deck lanes: 1 (narrow), 2 (wide), 3 (grand 3-section width) */
  widthTier: BridgeWidthTier;
  material: BridgeMaterial;
  completed: boolean;
  buildProgress: number; // 0..1
  hp: number;
  maxHp: number;
  isPreBuilt?: boolean;
  widening?: BridgeWideningState | null;
  /** Exact walkable water deck tiles belonging to this bridge */
  deckTiles: BridgeGridPoint[];
  /** Dry-land entry/exit portal tiles on bank A side */
  portalTilesA: BridgeGridPoint[];
  /** Dry-land entry/exit portal tiles on bank B side */
  portalTilesB: BridgeGridPoint[];
}

export type TerrainType =
  | 'plain'
  | 'hill'
  | 'mountain'
  | 'forest'
  | 'quarry'
  | 'gold_deposit'
  | 'coal_deposit'
  | 'iron_deposit'
  | 'road_dirt'
  | 'road_cobble'
  | 'road_royal'
  | 'river'
  | 'bridge';

export const TERRAIN_TYPES: TerrainType[] = [
  'plain',
  'hill',
  'mountain',
  'forest',
  'quarry',
  'gold_deposit',
  'coal_deposit',
  'iron_deposit',
  'road_dirt',
  'road_cobble',
  'road_royal',
  'river',
  'bridge',
];

export type RegionalStyleId =
  | 'adjara'
  | 'guria'
  | 'samegrelo'
  | 'abkhazia'
  | 'svaneti'
  | 'racha_lechkhumi'
  | 'imereti'
  | 'samtskhe_javakheti'
  | 'shida_kartli'
  | 'kvemo_kartli'
  | 'mtskheta_mtianeti'
  | 'kakheti';

export type GlobalRegionId =
  | RegionalStyleId
  | 'tbilisi'
  | 'samegrelo_zemo_svaneti'
  | 'racha_lechkhumi_kvemo_svaneti';

export interface GlobalRegionDef {
  id: GlobalRegionId;
  name: string;
  subtitle: string;
  path: string;
  labelX: number;
  labelY: number;
  fill: string;
  biomeBias: {
    forestBias: number; // multiplier around 1.0
    quarryBias: number;
    hillBias: number;
    oreBias: number;
  };
}

export interface GlobalSectorDef {
  id: string;
  regionId: GlobalRegionId;
  name: string;
  x: number;
  y: number;
  defaultSeed: number;
}

export interface GlobalSectorRecord {
  sectorId: string;
  regionId: GlobalRegionId;
  villageId?: string;
  slotIndex?: number;
  sectorName: string;
  ownerUid: string;
  ownerName: string;
  kingdomName?: string;
  allianceId?: string | null;
  allianceName?: string | null;
  allianceKingdomName?: string | null;
  houseColor: string;
  buildingsCount: number;
  unitsCount: number;
  defensePower: number;
  underRaid?: boolean;
  updatedAtMs: number;
}

export interface UserProfileDoc {
  uid: string;
  displayName: string;
  playerNameChanged: boolean;
  kingdomName: string;
  kingdomNameChanged: boolean;
  houseColor: string;
  allianceId: string | null;
  allianceName: string | null;
  allianceKingdomName: string | null;
  homeSectorId?: string | null;
  email?: string;
  updatedAtMs: number;
}

export interface AllianceRecord {
  id: string;
  name: string;
  kingdomName: string;
  leaderUid: string;
  leaderName: string;
  color: string;
  memberCount: number;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface AllianceMemberRecord {
  uid: string;
  displayName: string;
  kingdomName: string;
  role: 'leader' | 'member';
  joinedAtMs: number;
}

export interface VillageSlotEntry {
  slotIndex: number;
  ownerUid: string;
  ownerName: string;
  kingdomName: string;
  allianceId: string | null;
  allianceKingdomName: string | null;
  houseColor: string;
  claimedAtMs: number;
}

export interface VillageRegistryDoc {
  villageId: string;
  regionId: GlobalRegionId;
  municipalityId: string;
  unitId: string;
  villageName: string;
  occupiedCount: number;
  roadTier: RoadTier;
  /** Key: String(slotIndex 0..99) -> compact owner summary */
  slots: Record<string, VillageSlotEntry>;
  updatedAtMs: number;
}

export interface GeorgiaHierarchyVillage {
  id: string;
  name: string;
  unitId: string;
  unitName: string;
  unitType: string;
  municipalityId: string;
  municipalityName: string;
  regionId: GlobalRegionId;
  regionName: string;
  styleId: RegionalStyleId;
  x: number;
  y: number;
  defaultSeed: number;
  hasMajorRiver: boolean;
  riverNames: string[];
}

export interface GeorgiaHierarchyAdminUnit {
  id: string;
  name: string;
  type: string;
  municipalityId: string;
  municipalityName: string;
  regionId: GlobalRegionId;
  x: number;
  y: number;
  villageIds: string[];
}

export interface GeorgiaHierarchyMunicipality {
  id: string;
  name: string;
  type: string;
  lat: number;
  lon: number;
  regionId: GlobalRegionId;
  styleId: RegionalStyleId;
  x: number;
  y: number;
  hasMajorRiver: boolean;
  riverNames: string[];
  adminUnitIds: string[];
  villageIds: string[];
}

export interface GeorgiaHierarchyRegion {
  id: GlobalRegionId;
  name: string;
  type: string;
  lat: number;
  lon: number;
  styleId: RegionalStyleId;
  path: string;
  labelX: number;
  labelY: number;
  fill: string;
  subtitle: string;
  biomeBias: {
    forestBias: number;
    quarryBias: number;
    hillBias: number;
    oreBias: number;
  };
  municipalityIds: string[];
  villageIds: string[];
}

export interface GeorgiaRiverDef {
  id: string;
  name: string;
  points: Array<{ x: number; y: number }>;
  bridges: Array<{ x: number; y: number; name: string }>;
}

export interface GlobalRoadEdge {
  id: string;
  fromId: string;
  toId: string;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  tier: RoadTier;
}

export interface SovereigntyLabelResult {
  originalName: string;
  displayName: string;
  isMasked: boolean;
  sovereigntyKind: 'none' | 'player' | 'alliance';
  ownerUid: string | null;
  ownerName: string | null;
  allianceId: string | null;
  color: string | null;
}

export interface MapClusterRange {
  minCount: number;
  maxCount: number;
  minSize: number;
  maxSize: number;
}

export interface MapDepositRange {
  minCount: number;
  maxCount: number;
}

export interface MapGenerationConfig {
  seed: number;
  starterClearingRadius: number;
  forestClusters: MapClusterRange;
  quarryClusters: MapClusterRange;
  hillClusters: MapClusterRange;
  mountainClusters: MapClusterRange;
  goldDeposits: MapDepositRange;
  ironDeposits: MapDepositRange;
  coalDeposits: MapDepositRange;
  tileReserves: {
    woodMin: number;
    woodMax: number;
    stoneMin: number;
    stoneMax: number;
  };
  farmEconomy: {
    initialFoodReserve: number;
    reseedWoodCost: number;
    sowTimeSec: number;
    reseedTimeSec: number;
    farmRetryIntervalSec: number;
  };
}

export type WorkerGender = 'male' | 'female';

export type EntityCategory = 'building' | 'unit';

export type FactionType = 'player' | 'ally' | 'enemy' | 'neutral';

export type DiplomaticRelation = 'own' | 'ally' | 'enemy' | 'neutral';

export type UnitBranch =
  | 'civilian'
  | 'infantry'
  | 'ranged'
  | 'cavalry'
  | 'artillery';

export type UnitCombatStance =
  | 'stand_ground'
  | 'pursuit'
  | 'defend_area'
  | 'self_defense'
  | 'skirmish'
  | 'patrol';

export type MineOreVisual = 'coal' | 'iron' | 'gold';

export type TechnologyEffectKind =
  | 'attack_percent'
  | 'melee_cavalry_attack_percent'
  | 'defense_percent'
  | 'infantry_attack_percent'
  | 'infantry_ranged_defense_flat'
  | 'ranged_attack_percent'
  | 'ranged_range_flat'
  | 'ranged_reload_percent'
  | 'cavalry_speed_percent'
  | 'cavalry_hp_percent'
  | 'gather_speed_percent'
  | 'stone_gather_percent'
  | 'farm_gather_percent'
  | 'mine_output_percent'
  | 'carry_capacity_flat'
  | 'build_speed_percent'
  | 'building_hp_percent'
  | 'stone_bridges'
  | 'royal_roads'
  | 'artillery_attack_percent'
  | 'artillery_reload_percent'
  | 'artillery_close_aoe_percent'
  | 'gold_upkeep_reduction_percent'
  | 'heal_rate_percent'
  | 'heal_radius_flat'
  | 'monastery_heal_allies';

export type PrerequisiteRule =
  | {
      kind: 'building';
      buildingId: string;
      minLevel: number;
    }
  | {
      kind: 'tech';
      techId: string;
    };

export type UpgradeEffectKind =
  | 'hp_percent'
  | 'defense_flat'
  | 'population_flat'
  | 'production_percent'
  | 'train_speed_percent'
  | 'resource_reserve_flat'
  | 'dropoff_bonus_percent'
  | 'tower_attack_flat'
  | 'tower_range_flat'
  | 'tower_cannonballs'
  | 'heal_rate_percent'
  | 'heal_radius_flat'
  | 'monastery_heal_allies';

export interface UpgradeLevelEffect {
  kind: UpgradeEffectKind;
  value: number;
}

export interface BuildingUpgradeLevelParam {
  level: number; // 2, 3, 4, ...
  name?: string;
  description?: string;
  upgradeTimeSec: number;
  cost: ResourceBundle;
  effects: UpgradeLevelEffect[];
  requirements: PrerequisiteRule[];
}

export interface TechnologyParam {
  id: string;
  name: string;
  description: string;
  buildingModuleId: string;
  requiredBuildingLevel: number;
  researchTimeSec: number;
  cost: ResourceBundle;
  effectKind: TechnologyEffectKind;
  value: number;
  requirements?: PrerequisiteRule[];
}

export interface ResourceParam {
  id: ResourceId;
  name: string;
  color: string;
  startingAmount: number;
  gatherSpeedPerSec: number;
}

export interface TerrainParam {
  id: TerrainType;
  name: string;
  speedModifierPercent: number;
  attackModifierPercent: number;
  defenseModifierPercent: number;
  buildable: boolean;
  /** Whether ground units may walk through this terrain (defaults to true except river/mountain and forest=false) */
  passable?: boolean;
  gatherResource: ResourceId | null;
  gatherAmount: number;
}

export interface BuildingParam {
  id: string;
  name: string;
  shortName: string;
  description: string;
  requiresBuildings: string[];
  requirements?: PrerequisiteRule[];
  isDropoff?: boolean;
  footprintW: number;
  footprintH: number;
  visualScale: number; // height multiplier vs 1.0H human
  maxLevel: number;
  upgradeTimeSec: number;
  upgradeBaseCost: ResourceBundle;
  upgradeCostMultiplier: number;
  hpBonusPerLevelPercent: number;
  populationBonus: number;
  /** Optional passive healing radius in grid tiles (e.g. Monastery) */
  healRadius?: number;
  /** Optional passive HP restored per second to wounded units in radius */
  healHpPerSec?: number;
  /** Whether passive healing also applies to allied units (future upgrade/tech foundation) */
  healAllies?: boolean;
  upgradeLevels?: BuildingUpgradeLevelParam[];
  mineOreVisual?: MineOreVisual | null;
  requiredTerrain?: OreDepositTerrain | null;
  isFortification?: boolean;
  isGate?: boolean;
  allowAdjacentWall?: boolean;
  placementMode?: 'single' | 'drag_line_tile';
  costMultiplierPerExisting?: number;
  demolishable?: boolean;
  demolishRefundRatio?: number;
  maxWorkers?: number;
  acceptsResources?: ResourceId[];
  attackDamage?: number;
  attackRange?: number;
  attackCooldownSec?: number;
  projectileStyle?: ProjectileStyle;
  projectileSpeed?: number;
  projectileAccuracy?: number;
  projectileArcHeight?: number;
  maxHp: number;
  baseDefense: number;
  buildTimeSec: number;
  cost: ResourceBundle;
  productionPerCycle: ResourceBundle;
  productionCycleSec: number;
  extractsResources?: ResourceId[];
  trainsUnits: string[];
}

export type ProjectileStyle = 'arc' | 'flat';

export interface UnitParam {
  id: string;
  name: string;
  description: string;
  branch: UnitBranch;
  requiredBuildingLevel: number;
  requirements?: PrerequisiteRule[];
  maxHp: number;
  baseAttack: number;
  baseDefense: number;
  baseSpeed: number;
  attackRange: number;
  minAttackRange?: number;
  highGroundRangeBonus?: number;
  attackCooldownSec: number;
  trainTimeSec: number;
  canBuild: boolean;
  gatherCycleSec: number;
  carryCapacity: number;
  splashRadius?: number;
  buildingDamageMultiplier?: number;
  vsCavalryAttackAdd?: number;
  highGroundDamageMult?: number;
  armorPiercing?: number;
  fireWhileMoving?: boolean;
  projectileStyle?: ProjectileStyle;
  projectileSpeed?: number;
  projectileAccuracy?: number;
  projectileArcHeight?: number;
  capturableWhenUnguarded?: boolean;
  isHeavyArtillery?: boolean;
  isMounted?: boolean;
  upkeepPerSec?: Partial<ResourceBundle>;
  ammoCostPerShot?: Partial<ResourceBundle>;
  cost: ResourceBundle;
}

export interface ModifiersParam {
  smithyAttackBonusPercent: number;
  smithyDefenseBonusPercent: number;
  smithyMaxStacks: number;
  extraWorkerBuildSpeedPercent: number;
  mineOnDepositBonusPercent: number;
  mineOutputBonusPerLevelPercent: number;
  farmAdjacentHallBonusPercent: number;
  defenseMitigationPercentPerPoint: number;
  maxDefenseMitigationPercent: number;
  minimumDamage: number;
  bulkBuildingCostIncreasePercent: number;
  gatherVillageBonusPercent: number;
  demolishRefundRatio?: number;
  starvationHpLossPerSec?: number;
  bankruptcyAttackPenalty?: number;
  marketBaseFeePercent?: number;
  marketPriceShiftPer100?: number;
}

export type UnitUpgradeStat = 'attack' | 'defense';

export interface UnitStatUpgradeLevels {
  attack: number;
  defense: number;
}

export type UnitStatUpgradesMap = Record<string, UnitStatUpgradeLevels>;

export interface UnitUpgradeConfig {
  maxLevel: number;
  bonusPerLevelPercent: number;
  researchTimeSec: number;
  baseGoldCost: number;
  baseSecondaryCost: number;
  costMultiplier: number;
  levelAmounts?: number[];
}

export interface GameParameters {
  version: number;
  general: {
    gameTitle: string;
    gameSubtitle: string;
    defaultRegionalStyle: RegionalStyleId;
    mapWidth: number;
    mapHeight: number;
    tickRateMs: number;
    speedMultipliers: number[];
    startingWorkersCount: number;
    startingBuildingsCount: number;
    basePopulationCap: number;
    workerGenderLabels: Record<WorkerGender, string>;
    gatherRange: number;
    buildRange: number;
    dropoffRange: number;
    farmGatherAmount: number;
    repairHpPerSecond: number;
    spawnRadius: number;
    unitVisualScale: number;
    unitMinSpacing: number;
    darbaziDropoffDurationSec: number;
    buildingCollisionScale: number;
    buildingMinSpacingTiles: number;
    defaultAggroRange: number;
    defendAreaLeashRange: number;
    skirmishRetreatRatio: number;
    minZoom: number;
    maxZoom: number;
    defaultZoom: number;
  };
  mapGeneration: MapGenerationConfig;
  limits: {
    maxTotalBuildingsPerPlayer: number;
    maxTotalUnitsPerPlayer: number;
    maxBuildingCounts: Record<string, number>;
    maxUnitCounts: Record<string, number>;
  };
  resources: Record<ResourceId, ResourceParam>;
  terrain: Record<TerrainType, TerrainParam>;
  roadConstruction?: Record<RoadTerrainType, RoadBuildTierConfig>;
  bridgeConstruction?: Record<BridgeMaterial, BridgeTierConfig>;
  buildings: Record<string, BuildingParam>;
  units: Record<string, UnitParam>;
  technologies: Record<string, TechnologyParam>;
  modifiers: ModifiersParam;
  unitUpgradeConfig?: UnitUpgradeConfig;
  factions: {
    playerHouseColors: string[];
    ownColor: string;
    allyColor: string;
    enemyColor: string;
    neutralColor: string;
    allyFactionName: string;
    enemyFactionName: string;
    neutralFactionName: string;
  };
}

export interface EntityInstance {
  id: string;
  moduleId: string;
  entityType: EntityCategory;
  ownerUid: string;
  ownerName: string;
  faction: FactionType;
  regionalStyle?: RegionalStyleId;
  color: string;
  gender?: WorkerGender;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  level: number;
  completed: boolean;
  buildProgress: number; // 0..1
  upgrading?: {
    targetLevel: number;
    remainingSec: number;
    totalSec: number;
  } | null;
  researching?: {
    techId: string;
    remainingSec: number;
    totalSec: number;
    unitUpgrade?: {
      unitModuleId: string;
      stat: UnitUpgradeStat;
      targetLevel: number;
    };
  } | null;
  // Depletable farm state
  farmFoodRemaining?: number;
  farmFoodMax?: number;
  farmDepleted?: boolean;
  autoReseed?: boolean;
  outOfAmmo?: boolean;
  reseeding?: {
    remainingSec: number;
    totalSec: number;
  } | null;
  sowing?: {
    workerId: string;
    remainingSec: number;
    totalSec: number;
  } | null;
  targetX?: number | null;
  targetY?: number | null;
  targetEntityId?: string | null;
  hasExplicitAttackOrder?: boolean;
  stance?: UnitCombatStance;
  stanceAnchor?: { x: number; y: number } | null;
  patrolRoute?: {
    fromX: number;
    fromY: number;
    toX: number;
    toY: number;
    headingToStart?: boolean;
  } | null;
  lastAttackerId?: string | null;
  lastAttackedAtTick?: number;
  buildTargetId?: string | null;
  buildBridgeTargetId?: string | null;
  buildRoadTargetId?: string | null;
  repairTargetId?: string | null;
  gateOpen?: boolean;
  gateLocked?: boolean;
  gateHoldTimer?: number;
  orientation?: GateOrientation;
  gatherTile?: { x: number; y: number } | null;
  gatherFarmId?: string | null;
  sowFarmTargetId?: string | null;
  sowTimer?: number;
  sowWoodPaid?: boolean;
  farmRetryTimer?: number;
  isWaitingForFarm?: boolean;
  /** Set when a unit's only route to its destination is blocked by a locked friendly gate */
  waitingForGateId?: string | null;
  dropoffTargetId?: string | null;
  dropoffInsideBuildingId?: string | null;
  dropoffTimer?: number;
  rallyPoint?: {
    x: number;
    y: number;
    farmEntityId?: string | null;
  } | null;
  carriedResource?: ResourceId | null;
  carriedAmount?: number;
  attackCooldown: number;
  /** Simulation tick when this unit was most recently healed by a Monastery */
  healedAtTick?: number;
  productionTimer: number;
  gatherTimer: number;
  trainingQueue: Array<{
    unitModuleId: string;
    gender?: WorkerGender;
    remainingSec: number;
    totalSec: number;
  }>;
  expeditionId?: string | null;
  isPermanentEditorElement?: boolean;
}

export interface PlayerState {
  uid: string;
  displayName: string;
  kingdomName?: string;
  allianceId?: string | null;
  allianceName?: string | null;
  allianceKingdomName?: string | null;
  color: string;
  regionalStyle: RegionalStyleId;
  isAdmin: boolean;
  connected: boolean;
  resources: ResourceBundle;
  upkeepPerSec?: { food: number; gold: number };
  isStarving?: boolean;
  isBankrupt?: boolean;
  marketRates?: Record<ResourceId, number>;
  researchedTechs: string[];
  unitUpgrades?: UnitStatUpgradesMap;
  alliedUids?: string[];
  spawnX: number;
  spawnY: number;
  joinedAt: number;
}

export interface CombatEffect {
  id: string;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  damage: number;
  kind:
    | 'melee'
    | 'arrow'
    | 'arrow_miss'
    | 'cannonball'
    | 'build'
    | 'gather'
    | 'deposit'
    | 'repair'
    | 'upgrade';
  label?: string;
  createdAt: number;
}

export interface WorldProjectile {
  id: string;
  kind: 'arrow' | 'bolt';
  style: ProjectileStyle;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  progress: number;
  durationSec: number;
  arcHeight: number;
  startedAtMs: number;
}

export interface ExpeditionSupplyBundle {
  food: number;
  gold: number;
  coal: number;
}

export interface ExpeditionUnitSnapshot {
  sourceEntityId: string;
  moduleId: string;
  hp: number;
  maxHp: number;
  level: number;
  gender?: WorkerGender;
  stance?: UnitCombatStance;
}

export type ExpeditionStatus = 'deployed' | 'marching' | 'returning';

export interface ExpeditionRecord {
  id: string;
  ownerUid: string;
  ownerName: string;
  homeSectorId: string;
  homeRegionId: GlobalRegionId;
  targetSectorId: string;
  targetRegionId: GlobalRegionId;
  targetSectorName: string;
  targetOwnerUid: string | null;
  targetOwnerName: string | null;
  status: ExpeditionStatus;
  createdAtMs: number;
  deployedAtMs: number;
  supplies: ExpeditionSupplyBundle;
  unitCount: number;
  unitCountsByModule: Record<string, number>;
}

export interface ActiveRaidInfo {
  attackerUid: string;
  attackerName: string;
  startedAt: number;
}

export interface WorldSnapshot {
  tick: number;
  paused: boolean;
  speed: number;
  sectorId: string;
  sectorName?: string;
  regionId: GlobalRegionId;
  estateOwnerUid: string | null;
  estateOwnerName: string | null;
  mapSeed: number;
  mapWidth: number;
  mapHeight: number;
  terrainOverrides: Record<string, TerrainType>;
  tileReserves: Record<string, number>;
  bridges?: BridgeStructure[];
  roadBuilds?: RoadBuildOrder[];
  players: Record<string, PlayerState>;
  entities: Record<string, EntityInstance>;
  recentEffects: CombatEffect[];
  projectiles?: WorldProjectile[];
  activeRaid?: ActiveRaidInfo | null;
  parameters: GameParameters;
}

export type WorldDeltaSnapshot = Omit<
  WorldSnapshot,
  'parameters' | 'terrainOverrides' | 'tileReserves'
> & {
  parameters?: GameParameters;
  terrainOverrides?: Record<string, TerrainType>;
  tileReserves?: Record<string, number>;
};

export interface EstateSaveProof {
  v: 1;
  sig: string;
  nonceTick: number;
  issuedAtMs: number;
  saveSeq: number;
}

export interface SavedCameraState {
  gx: number;
  gy: number;
  zoom: number;
  updatedAtMs?: number;
}

export interface SavedEstateSnapshot {
  sectorId: string;
  regionId: GlobalRegionId;
  sectorName: string;
  ownerUid: string;
  ownerName: string;
  kingdomName?: string;
  allianceId?: string | null;
  allianceName?: string | null;
  allianceKingdomName?: string | null;
  houseColor: string;
  mapSeed: number;
  mapWidth: number;
  mapHeight: number;
  terrainOverrides: Record<string, TerrainType>;
  tileReserves: Record<string, number>;
  bridges?: BridgeStructure[];
  roadBuilds?: RoadBuildOrder[];
  resources: ResourceBundle;
  researchedTechs: string[];
  unitUpgrades?: UnitStatUpgradesMap;
  spawnX: number;
  spawnY: number;
  lastCamera?: SavedCameraState;
  entities: EntityInstance[];
  savedAtMs: number;
  proof?: EstateSaveProof;
}

export interface PermanentMapElement {
  id: string;
  moduleId: string;
  entityType: EntityCategory;
  faction: 'admin' | 'ally' | 'enemy' | 'neutral';
  gender: 'male' | 'female' | 'none';
  gridX: number;
  gridY: number;
  orientation?: GateOrientation;
  createdBy: string;
}

export interface WorldMapMeta {
  name: string;
  gridWidth: number;
  gridHeight: number;
  terrainOverrides: Record<string, TerrainType>;
  updatedBy: string;
}

export interface CalculationStep {
  moduleId: string;
  label: string;
  delta: number;
  valueAfter?: number;
  reason: string;
}

export interface CalculationResult<TValue = number> {
  value: TValue;
  steps: CalculationStep[];
}

export interface CostCalculationResult {
  cost: ResourceBundle;
  steps: CalculationStep[];
}

export interface ProductionCalculationResult {
  production: ResourceBundle;
  steps: CalculationStep[];
}

export interface LimitCheckResult {
  allowed: boolean;
  reason: string | null;
  missingRequirements: string[];
  currentCount: number;
  maxCount: number;
  totalCount: number;
  maxTotalCount: number;
}

export interface CouncilEvaluationResult {
  defenseReady: {
    probability: number;
    confidence: number;
  };
  economyBalanced: {
    probability: number;
    confidence: number;
  };
  nextPriority: {
    choice: string;
    label: string;
    confidence: number;
    probabilities: Record<string, number>;
  };
  strongholdScore: {
    score: number;
    maxScore: number;
    normalized: number;
    topLabel: string;
    confidence: number;
    legend: Record<string, string>;
  };
  evaluatedAt: number;
}

// Client -> Server WebSocket Commands
export type ClientCommand =
  | {
      type: 'player:join';
      idToken: string;
      uid?: string;
      displayName: string;
      kingdomName?: string;
      allianceId?: string | null;
      allianceName?: string | null;
      allianceKingdomName?: string | null;
      email?: string;
      emailVerified?: boolean;
      sectorId?: string;
      regionId?: GlobalRegionId;
      savedEstate?: SavedEstateSnapshot | null;
    }
  | {
      type: 'player:update_identity';
      displayName: string;
      kingdomName: string;
      allianceId?: string | null;
      allianceName?: string | null;
      allianceKingdomName?: string | null;
    }
  | {
      type: 'estate:enter';
      sectorId: string;
      regionId: GlobalRegionId;
      savedEstate?: SavedEstateSnapshot | null;
      releaseSectorIds?: string[];
      freshStart?: boolean;
    }
  | {
      type: 'estate:raid';
      targetSectorId: string;
      targetRegionId: GlobalRegionId;
      targetEstate?: SavedEstateSnapshot | null;
      homeSectorId?: string;
      homeRegionId?: GlobalRegionId;
      homeEstate?: SavedEstateSnapshot | null;
      raidForce?: Array<{ moduleId: string; count: number }>;
      supplies?: ExpeditionSupplyBundle;
      enterAfterDispatch?: boolean;
    }
  | {
      type: 'estate:view_expedition';
      expeditionId: string;
      targetEstate?: SavedEstateSnapshot | null;
    }
  | {
      type: 'estate:retreat';
      expeditionId?: string;
      homeSectorId: string;
      homeRegionId: GlobalRegionId;
      homeEstate?: SavedEstateSnapshot | null;
      returnToHomeView?: boolean;
    }
  | {
      type: 'estate:request_save';
      requestId: string;
    }
  | {
      type: 'estate:recover';
      sectorId: string;
      regionId: GlobalRegionId;
      savedEstate: SavedEstateSnapshot;
    }
  | {
      type: 'command:move';
      unitIds: string[];
      targetX: number;
      targetY: number;
    }
  | {
      type: 'command:attack';
      unitIds: string[];
      targetEntityId: string;
    }
  | {
      type: 'command:gather';
      unitIds: string[];
      tileX: number;
      tileY: number;
    }
  | {
      type: 'command:gather_building';
      unitIds: string[];
      buildingEntityId: string;
    }
  | {
      type: 'command:reseed_farm';
      buildingEntityId: string;
    }
  | {
      type: 'command:repair';
      workerIds: string[];
      buildingEntityId: string;
    }
  | {
      type: 'command:return_cargo';
      workerIds: string[];
      dropoffEntityId?: string;
    }
  | {
      type: 'command:stop';
      unitIds: string[];
    }
  | {
      type: 'command:set_stance';
      unitIds: string[];
      stance: UnitCombatStance;
    }
  | {
      type: 'command:patrol';
      unitIds: string[];
      targetX: number;
      targetY: number;
    }
  | {
      type: 'command:build';
      workerIds: string[];
      buildingModuleId: string;
      gridX: number;
      gridY: number;
      orientation?: GateOrientation;
    }
  | {
      type: 'command:assign_builder';
      workerIds: string[];
      buildingEntityId: string;
    }
  | {
      type: 'command:train';
      buildingEntityId: string;
      unitModuleId: string;
      gender?: WorkerGender;
      count?: number;
    }
  | {
      type: 'command:upgrade_building';
      buildingEntityId: string;
    }
  | {
      type: 'command:research_tech';
      buildingEntityId: string;
      techId: string;
    }
  | {
      type: 'command:research_unit_upgrade';
      buildingEntityId: string;
      unitModuleId: string;
      stat: UnitUpgradeStat;
    }
  | {
      type: 'command:cancel_building_action';
      buildingEntityId: string;
      action: 'train' | 'upgrade' | 'research' | 'reseed';
      unitModuleId?: string;
      techId?: string;
      count?: number;
    }
  | {
      type: 'command:destroy_entities';
      entityIds: string[];
    }
  | {
      type: 'command:market_trade';
      buildingEntityId: string;
      sellResourceId: ResourceId;
      buyResourceId: ResourceId;
      sellAmount: number;
    }
  | {
      type: 'command:set_rally_point';
      buildingEntityId: string;
      targetX: number | null;
      targetY: number | null;
      farmEntityId?: string | null;
    }
  | {
      type: 'command:manage_road';
      action: 'build_or_upgrade' | 'delete';
      gridX: number;
      gridY: number;
      workerIds?: string[];
    }
  | {
      type: 'command:build_road_line';
      targetTerrain: RoadTerrainType;
      tiles: Array<{ x: number; y: number }>;
      workerIds?: string[];
    }
  | {
      type: 'command:build_line';
      buildingModuleId: string;
      tiles: Array<{ x: number; y: number }>;
      workerIds?: string[];
    }
  | {
      type: 'command:toggle_farm_auto_reseed';
      buildingEntityId: string;
      enabled: boolean;
    }
  | {
      type: 'command:build_bridge';
      bankAX: number;
      bankAY: number;
      bankBX: number;
      bankBY: number;
      material?: BridgeMaterial;
      workerIds?: string[];
    }
  | {
      type: 'command:assign_bridge_builder';
      workerIds: string[];
      bridgeId: string;
    }
  | {
      type: 'command:upgrade_bridge';
      bridgeId: string;
      upgradeKind: 'widen' | 'stone';
    }
  | {
      type: 'command:cancel_bridge_widen';
      bridgeId: string;
    }
  | {
      type: 'command:demolish_bridge';
      bridgeId: string;
    }
  | {
      type: 'command:toggle_gate';
      buildingEntityId: string;
    }
  | {
      type: 'admin:set_time';
      paused: boolean;
      speed: number;
    }
  | {
      type: 'admin:update_config';
      parameters: GameParameters;
    }
  | {
      type: 'admin:regenerate_map';
      seed?: number;
      parameters?: GameParameters;
    }
  | {
      type: 'admin:sync_editor_element';
      action: 'upsert' | 'delete';
      element: PermanentMapElement;
    }
  | {
      type: 'admin:sync_terrain';
      terrainOverrides: Record<string, TerrainType>;
    }
  | {
      type: 'admin:bootstrap_world';
      terrainOverrides: Record<string, TerrainType>;
      elements: PermanentMapElement[];
      parameters?: GameParameters;
    }
  | {
      type: 'admin:reset_player_session';
    };

// Server -> Client WebSocket Messages
export type ServerMessage =
  | {
      type: 'world:init';
      snapshot: WorldSnapshot;
      hydrationStatus?: 'hydrated' | 'fresh' | 'rejected';
      hydrationMessage?: string;
      hydrationReason?:
        | 'bad_signature'
        | 'missing_proof'
        | 'identity_mismatch'
        | 'invalid_payload'
        | 'rollback'
        | 'resigned'
        | 'error';
    }
  | {
      type: 'world:delta';
      snapshot: WorldDeltaSnapshot;
    }
  | {
      type: 'raid:alert';
      sectorId: string;
      attackerName: string;
    }
  | {
      type: 'command:error';
      message: string;
    }
  | {
      type: 'command:notice';
      message: string;
    }
  | {
      type: 'config:updated';
      parameters: GameParameters;
    }
  | {
      type: 'estate:signed_snapshot';
      requestId: string;
      savedEstate: SavedEstateSnapshot;
    }
  | {
      type: 'expeditions:sync';
      expeditions: ExpeditionRecord[];
      homeSectorId?: string | null;
      homeUnitCounts?: Record<string, number>;
      homeResources?: ExpeditionSupplyBundle;
    };

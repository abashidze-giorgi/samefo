import {
  type ActiveRaidInfo,
  type BridgeStructure,
  type ClientCommand,
  type CombatEffect,
  type EntityInstance,
  type GameParameters,
  type GlobalRegionId,
  type PermanentMapElement,
  type PlayerState,
  RESOURCE_IDS,
  type RoadBuildOrder,
  type SavedEstateSnapshot,
  type TerrainType,
  type UnitCombatStance,
  type WorkerGender,
  type WorldSnapshot,
} from '../core/types.ts';
import {
  addResources,
  calculateMarketTradeQuote,
  canAfford,
  checkPrerequisites,
  createDefaultMarketRates,
  createStartingResources,
  getBuildingFootprint,
  getBuildingLevelEffectTotal,
  getBuildingMaxLevel,
  getBuildingRadius,
  getBuildingUpgradeCost,
  getBuildingUpgradeDuration,
  getBuildingUpgradeLevelDef,
  getDefaultParameters,
  getDefaultUnitStance,
  getFarmMaxFoodReserve,
  getFootprintCells,
  getRoadBuildConfig,
  getTechBonusTotal,
  hasNonZeroResources,
  MARKET_TRADE_QUANTITIES,
  resolveDiplomaticRelation,
  sanitizeParameters,
  subtractResources,
  UNIT_STANCE_LABELS,
  UNIFIED_MINE_BUILD_ID,
  validateBuildingPlacementShared,
} from '../core/parameters.ts';
import { registerAllModules } from '../core/modules/registerAllModules.ts';
import { EntityRegistry } from '../core/registry/entityRegistry.ts';
import {
  getEffectiveTerrainAt,
  getRaidEntryPoint,
  getRemainingTileReserve,
  getSpawnCenter,
  isDepletableTerrain,
  isOreDepositTerrain,
  isPreBuiltRoadTile,
  isRoadTerrain,
  isTerrainImpassable,
  normalizeTerrainType,
  tileKey,
} from '../core/map/defaultTerrain.ts';
import {
  type BridgeCollisionIndex,
  buildBridgeCollisionIndex,
  clampPositionInsideBridgeRailing,
  computeBridgeBuildCost,
  computeBridgeBuildTimeSec,
  computeBridgeMaxHp,
  computeBridgeStoneUpgradeCost,
  computeBridgeWidenCost,
  extractInitialBridgesFromGrid,
  hasStoneBridgeTech,
  isBridgeStepAllowed,
  planBridgeBlueprint,
  planBridgeWiden,
} from '../core/map/bridges.ts';
import {
  DEFAULT_REGION_ID,
  DEFAULT_SECTOR_ID,
  getSectorById,
} from '../core/map/georgiaGlobalMap.ts';
import { resolveHierarchyContextForSector } from '../core/map/georgiaHierarchy.ts';
import { normalizePrincipalityId } from '../game/spritePathResolver.ts';
import { getFarmFenceBounds } from '../game/farmWheatField.ts';
import { ROAD_BUILD_COSTS } from '../core/parameters.ts';
import { calculateCost } from '../core/actions/cost.action.ts';
import { calculateBuildDuration } from '../core/actions/build.action.ts';
import { calculateSpeed } from '../core/actions/speed.action.ts';
import { calculateAttack } from '../core/actions/attack.action.ts';
import { calculateDefense } from '../core/actions/defense.action.ts';
import { calculateProduction } from '../core/actions/production.action.ts';
import { calculateGather } from '../core/actions/gather.action.ts';
import { checkLimitsAndUnlocks } from '../core/actions/limits.action.ts';

registerAllModules();

const ADMIN_EMAIL = (
  process.env.ADMIN_EMAIL ||
  process.env.VITE_ADMIN_EMAIL ||
  'gabashidze99@gmail.com'
).toLowerCase();

let nextIdCounter = 1;
function genId(prefix: string): string {
  nextIdCounter += 1;
  return `${prefix}_${Date.now().toString(36)}_${nextIdCounter}`;
}

export class WorldSimulationEngine {
  private parameters: GameParameters;
  private tick = 0;
  private paused = false;
  private speed = 1;
  private sectorId: string;
  private sectorName: string;
  private regionId: GlobalRegionId;
  private estateOwnerUid: string | null = null;
  private estateOwnerName: string | null = null;
  private mapSeed: number;
  private terrainOverrides: Record<string, TerrainType> = {};
  private tileReserves: Record<string, number> = {};
  private bridges: Map<string, BridgeStructure> = new Map();
  private bridgeIndex: BridgeCollisionIndex = buildBridgeCollisionIndex([]);
  private roadBuilds: Map<string, RoadBuildOrder> = new Map();
  private players: Record<string, PlayerState> = {};
  private entities: Record<string, EntityInstance> = {};
  private recentEffects: CombatEffect[] = [];
  private activeRaid: ActiveRaidInfo | null = null;
  private bootstrapped = false;
  private hydratedFromSave = false;
  private pathFlowCache = new Map<string, Int16Array>();
  private patrolStallState = new Map<
    string,
    { lastX: number; lastY: number; stuckSec: number }
  >();

  constructor(
    initialParams?: GameParameters,
    sectorId: string = DEFAULT_SECTOR_ID,
    regionId: GlobalRegionId = DEFAULT_REGION_ID,
  ) {
    this.parameters = sanitizeParameters(initialParams ?? getDefaultParameters());
    this.sectorId = sectorId;
    const hCtx = resolveHierarchyContextForSector(sectorId);
    this.regionId = regionId ?? hCtx.region.id ?? DEFAULT_REGION_ID;
    const secDef = getSectorById(sectorId);
    this.sectorName = secDef.name || sectorId;
    this.mapSeed = secDef.defaultSeed || this.parameters.mapGeneration.seed || 1011;
    this.initBridgesFromTerrain();
  }

  private rebuildBridgeIndex(): void {
    this.bridgeIndex = buildBridgeCollisionIndex(Array.from(this.bridges.values()));
  }

  private initBridgesFromTerrain(savedBridges?: BridgeStructure[]): void {
    this.bridges.clear();
    const mapW = this.parameters.general.mapWidth;
    const mapH = this.parameters.general.mapHeight;
    const extracted = extractInitialBridgesFromGrid(
      mapW,
      mapH,
      (gx, gy) => this.terrainAt(gx, gy),
      this.estateOwnerUid ?? 'neutral',
    );

    if (Array.isArray(savedBridges) && savedBridges.length > 0) {
      const coveredDeckKeys = new Set<string>();
      for (const b of savedBridges) {
        if (!b || !b.id || !Array.isArray(b.deckTiles) || b.deckTiles.length === 0) continue;
        // Prune stale unmodified prebuilt bridges that no longer sit on river/bridge terrain after map update
        if (b.isPreBuilt && b.material === 'wood' && b.widthTier === 1) {
          const touchesUpdatedCrossing = b.deckTiles.some((p) => {
            const t = this.terrainAt(p.x, p.y);
            return t === 'bridge' || t === 'river';
          });
          if (!touchesUpdatedCrossing) continue;
        }
        const clone: BridgeStructure = {
          ...b,
          deckTiles: b.deckTiles.map((p) => ({ x: p.x, y: p.y })),
          portalTilesA: (b.portalTilesA ?? []).map((p) => ({ x: p.x, y: p.y })),
          portalTilesB: (b.portalTilesB ?? []).map((p) => ({ x: p.x, y: p.y })),
        };
        this.bridges.set(clone.id, clone);
        for (const p of clone.deckTiles) {
          coveredDeckKeys.add(tileKey(p.x, p.y));
        }
      }
      // Add any newly generated continuous river crossing wooden bridges not yet covered
      for (const initBr of extracted) {
        const overlapsExisting = initBr.deckTiles.some((p) =>
          coveredDeckKeys.has(tileKey(p.x, p.y)),
        );
        if (!overlapsExisting) {
          this.bridges.set(initBr.id, initBr);
        }
      }
    } else {
      for (const b of extracted) {
        this.bridges.set(b.id, b);
      }
    }
    this.rebuildBridgeIndex();
  }

  public getSectorId(): string {
    return this.sectorId;
  }

  public getEstateOwnerUid(): string | null {
    return this.estateOwnerUid;
  }

  public isHydrated(): boolean {
    return this.hydratedFromSave || Object.keys(this.entities).length > 0;
  }

  public getMilitaryUnitCountsForPlayer(uid: string): Record<string, number> {
    const counts: Record<string, number> = {};
    for (const ent of Object.values(this.entities)) {
      if (ent.ownerUid !== uid || ent.entityType !== 'unit' || ent.hp <= 0) continue;
      const uParam = this.parameters.units[ent.moduleId];
      if (!uParam || uParam.branch === 'civilian') continue;
      counts[ent.moduleId] = (counts[ent.moduleId] ?? 0) + 1;
    }
    return counts;
  }

  public updatePlayerIdentity(
    uid: string,
    identity: {
      displayName?: string;
      kingdomName?: string;
      allianceId?: string | null;
      allianceName?: string | null;
      allianceKingdomName?: string | null;
    },
  ): void {
    const p = this.players[uid];
    if (!p) return;
    if (identity.displayName) {
      p.displayName = identity.displayName.slice(0, 80);
      if (this.estateOwnerUid === uid) {
        this.estateOwnerName = p.displayName;
      }
    }
    if (identity.kingdomName !== undefined) {
      p.kingdomName = identity.kingdomName.slice(0, 80);
    }
    if (identity.allianceId !== undefined) p.allianceId = identity.allianceId;
    if (identity.allianceName !== undefined) p.allianceName = identity.allianceName;
    if (identity.allianceKingdomName !== undefined) {
      p.allianceKingdomName = identity.allianceKingdomName;
    }
  }

  public getParameters(): GameParameters {
    return this.parameters;
  }

  private terrainAt(x: number, y: number): TerrainType {
    return getEffectiveTerrainAt(
      x,
      y,
      this.parameters.general.mapWidth,
      this.parameters.general.mapHeight,
      this.terrainOverrides,
      this.mapSeed,
      this.parameters.mapGeneration,
      this.regionId,
      this.sectorId,
    );
  }

  public getSnapshot(): WorldSnapshot {
    return {
      tick: this.tick,
      paused: this.paused,
      speed: this.speed,
      sectorId: this.sectorId,
      sectorName: this.sectorName,
      regionId: this.regionId,
      estateOwnerUid: this.estateOwnerUid,
      estateOwnerName: this.estateOwnerName,
      mapSeed: this.mapSeed,
      mapWidth: this.parameters.general.mapWidth,
      mapHeight: this.parameters.general.mapHeight,
      terrainOverrides: { ...this.terrainOverrides },
      tileReserves: { ...this.tileReserves },
      bridges: Array.from(this.bridges.values()),
      roadBuilds: Array.from(this.roadBuilds.values()),
      players: this.players,
      entities: this.entities,
      recentEffects: this.recentEffects,
      activeRaid: this.activeRaid,
      parameters: this.parameters,
    };
  }

  public isAdminCredentials(email: string, emailVerified: boolean): boolean {
    return emailVerified && email.toLowerCase() === ADMIN_EMAIL;
  }

  public hydrateFromSavedEstate(saved: SavedEstateSnapshot): boolean {
    if (this.hydratedFromSave || Object.keys(this.entities).length > 0) {
      return false;
    }
    if (!saved || !saved.ownerUid) return false;

    this.sectorId = saved.sectorId || this.sectorId;
    this.regionId = saved.regionId || this.regionId;
    this.sectorName = saved.sectorName || this.sectorName;
    this.estateOwnerUid = saved.ownerUid;
    this.estateOwnerName = saved.ownerName || 'ფეოდალი';
    if (Number.isFinite(saved.mapSeed) && saved.mapSeed > 0) {
      this.mapSeed = Math.round(saved.mapSeed);
    }

    const cleanOverrides: Record<string, TerrainType> = {};
    for (const [k, v] of Object.entries(saved.terrainOverrides ?? {})) {
      cleanOverrides[k] = normalizeTerrainType(v);
    }
    this.terrainOverrides = cleanOverrides;
    this.initBridgesFromTerrain(saved.bridges);
    this.roadBuilds.clear();
    for (const rb of saved.roadBuilds ?? []) {
      if (
        rb &&
        rb.id &&
        rb.ownerUid &&
        (rb.targetTerrain === 'road_dirt' ||
          rb.targetTerrain === 'road_cobble' ||
          rb.targetTerrain === 'road_royal')
      ) {
        this.roadBuilds.set(rb.id, {
          id: rb.id,
          ownerUid: rb.ownerUid,
          gridX: Math.round(rb.gridX),
          gridY: Math.round(rb.gridY),
          targetTerrain: rb.targetTerrain,
          progress: clamp(Number(rb.progress ?? 0), 0, 0.999),
        });
      }
    }
    this.pathFlowCache.clear();

    const cleanReserves: Record<string, number> = {};
    for (const [k, v] of Object.entries(saved.tileReserves ?? {})) {
      if (Number.isFinite(v) && v >= 0) {
        cleanReserves[k] = Math.round(v);
      }
    }
    this.tileReserves = cleanReserves;

    const spawn = getSpawnCenter(
      this.parameters.general.mapWidth,
      this.parameters.general.mapHeight,
      this.mapSeed,
      this.parameters.mapGeneration,
      this.regionId,
      this.sectorId,
    );
    const hCtx = resolveHierarchyContextForSector(this.sectorId);
    const baseStart = createStartingResources(this.parameters);
    const rawRes = saved.resources ?? ({} as Partial<Record<(typeof RESOURCE_IDS)[number], number>>);
    const sanitizedResources = { ...baseStart };
    for (const rId of RESOURCE_IDS) {
      const val = Number(rawRes[rId]);
      sanitizedResources[rId] =
        Number.isFinite(val) && val >= 0 ? Math.floor(val) : baseStart[rId];
    }

    this.players[saved.ownerUid] = {
      uid: saved.ownerUid,
      displayName: (saved.ownerName || 'ფეოდალი').slice(0, 80),
      kingdomName: saved.kingdomName ? saved.kingdomName.slice(0, 80) : undefined,
      allianceId: saved.allianceId ?? null,
      allianceName: saved.allianceName ?? null,
      allianceKingdomName: saved.allianceKingdomName ?? null,
      color: saved.houseColor || this.parameters.factions.playerHouseColors[0] || '#9E2A2B',
      regionalStyle: normalizePrincipalityId(hCtx.village.styleId || this.regionId),
      isAdmin: false,
      connected: false,
      resources: sanitizedResources,
      marketRates: createDefaultMarketRates(),
      researchedTechs: Array.isArray(saved.researchedTechs) ? [...saved.researchedTechs] : [],
      alliedUids: [],
      spawnX: Number.isFinite(saved.spawnX) ? saved.spawnX : spawn.x,
      spawnY: Number.isFinite(saved.spawnY) ? saved.spawnY : spawn.y,
      joinedAt: saved.savedAtMs || Date.now(),
    };

    const maxW = this.parameters.general.mapWidth - 1;
    const maxH = this.parameters.general.mapHeight - 1;
    this.patrolStallState.clear();
    for (const rawEnt of saved.entities ?? []) {
      if (!rawEnt || !rawEnt.id || !rawEnt.moduleId) continue;
      if (
        (rawEnt.isPermanentEditorElement ||
          String(rawEnt.id).startsWith('perm_')) &&
        rawEnt.faction === 'enemy'
      ) {
        continue;
      }
      const isBuilding = rawEnt.entityType === 'building';
      const isValidModule = isBuilding
        ? Boolean(this.parameters.buildings[rawEnt.moduleId])
        : Boolean(this.parameters.units[rawEnt.moduleId]);
      if (!isValidModule) continue;

      const isFarm = isBuilding && rawEnt.moduleId === 'farm';
      const uParams = !isBuilding ? this.parameters.units[rawEnt.moduleId] : undefined;
      const clampedX = clamp(rawEnt.x, 0, maxW);
      const clampedY = clamp(rawEnt.y, 0, maxH);
      const lvl = Math.max(1, Math.round(Number(rawEnt.level ?? 1) || 1));
      const farmMax = getFarmMaxFoodReserve(lvl, this.parameters);
      this.entities[rawEnt.id] = {
        ...rawEnt,
        x: clampedX,
        y: clampedY,
        level: lvl,
        stance:
          rawEnt.entityType === 'unit'
            ? (rawEnt.stance ?? getDefaultUnitStance(uParams?.branch))
            : undefined,
        stanceAnchor:
          rawEnt.entityType === 'unit'
            ? (rawEnt.stanceAnchor ?? { x: clampedX, y: clampedY })
            : undefined,
        farmFoodMax: isFarm
          ? Math.max(farmMax, rawEnt.farmFoodMax ?? farmMax)
          : rawEnt.farmFoodMax,
        farmFoodRemaining: isFarm
          ? (rawEnt.farmFoodRemaining ?? farmMax)
          : rawEnt.farmFoodRemaining,
        farmDepleted: isFarm ? Boolean(rawEnt.farmDepleted) : rawEnt.farmDepleted,
        upgrading: rawEnt.upgrading ?? null,
        researching: rawEnt.researching ?? null,
        reseeding: rawEnt.reseeding ?? null,
        sowing: rawEnt.sowing ?? null,
        rallyPoint: rawEnt.rallyPoint ?? null,
        trainingQueue: Array.isArray(rawEnt.trainingQueue) ? rawEnt.trainingQueue : [],
      };
    }

    // Sanitize cross-entity references after hydrating all saved entities & bridges
    for (const ent of Object.values(this.entities)) {
      if (ent.entityType === 'building') {
        if (ent.sowing) {
          const sower = this.entities[ent.sowing.workerId];
          if (
            !sower ||
            sower.entityType !== 'unit' ||
            sower.hp <= 0 ||
            sower.sowFarmTargetId !== ent.id
          ) {
            ent.sowing = null;
          }
        }
        if (ent.rallyPoint?.farmEntityId) {
          const rf = this.entities[ent.rallyPoint.farmEntityId];
          if (!rf || rf.entityType !== 'building' || rf.moduleId !== 'farm') {
            ent.rallyPoint = { x: ent.rallyPoint.x, y: ent.rallyPoint.y, farmEntityId: null };
          }
        }
        continue;
      }

      // Unit reference validation
      if (ent.buildTargetId) {
        const b = this.entities[ent.buildTargetId];
        if (!b || b.entityType !== 'building' || b.completed) {
          ent.buildTargetId = null;
        }
      }
      if (ent.buildBridgeTargetId) {
        const br = this.bridges.get(ent.buildBridgeTargetId);
        if (!br || br.completed) {
          ent.buildBridgeTargetId = null;
        }
      }
      if (ent.buildRoadTargetId) {
        const rb = this.roadBuilds.get(ent.buildRoadTargetId);
        if (!rb || rb.progress >= 1) {
          ent.buildRoadTargetId = null;
        }
      }
      if (ent.repairTargetId) {
        const b = this.entities[ent.repairTargetId];
        if (!b || b.entityType !== 'building' || !b.completed || b.hp >= b.maxHp) {
          ent.repairTargetId = null;
        }
      }
      if (ent.gatherFarmId) {
        const f = this.entities[ent.gatherFarmId];
        if (!f || f.entityType !== 'building' || f.moduleId !== 'farm' || !f.completed) {
          ent.gatherFarmId = null;
        }
      }
      if (ent.sowFarmTargetId) {
        const f = this.entities[ent.sowFarmTargetId];
        if (
          !f ||
          f.entityType !== 'building' ||
          f.moduleId !== 'farm' ||
          !f.completed ||
          !f.farmDepleted ||
          f.reseeding
        ) {
          ent.sowFarmTargetId = null;
          ent.sowTimer = 0;
          ent.sowWoodPaid = false;
        }
      }
      if (ent.dropoffTargetId) {
        const d = this.entities[ent.dropoffTargetId];
        if (!d || d.entityType !== 'building' || !d.completed) {
          ent.dropoffTargetId = null;
        }
      }
      if (ent.dropoffInsideBuildingId) {
        const d = this.entities[ent.dropoffInsideBuildingId];
        if (!d || d.entityType !== 'building' || !d.completed) {
          ent.dropoffInsideBuildingId = null;
          ent.dropoffTimer = 0;
        }
      }
      if (ent.targetX != null && ent.targetY != null) {
        ent.targetX = clamp(ent.targetX, 0.2, maxW - 0.2);
        ent.targetY = clamp(ent.targetY, 0.2, maxH - 0.2);
      }
      if (ent.stance === 'patrol' && !ent.patrolRoute) {
        const uParams = this.parameters.units[ent.moduleId];
        ent.stance = getDefaultUnitStance(uParams?.branch);
      }
      if (ent.patrolRoute) {
        ent.patrolRoute = {
          fromX: clamp(ent.patrolRoute.fromX, 0.2, maxW - 0.2),
          fromY: clamp(ent.patrolRoute.fromY, 0.2, maxH - 0.2),
          toX: clamp(ent.patrolRoute.toX, 0.2, maxW - 0.2),
          toY: clamp(ent.patrolRoute.toY, 0.2, maxH - 0.2),
          headingToStart: Boolean(ent.patrolRoute.headingToStart),
        };
      }
    }

    this.migrateEntitiesOffChangedTerrain(saved.ownerUid);
    this.hydratedFromSave = true;
    return true;
  }

  /**
   * Relocates any saved buildings or units that now overlap updated rivers, roads,
   * bridges, mountains, or forests onto the nearest free meadow ('plain') tile.
   */
  private migrateEntitiesOffChangedTerrain(ownerUid: string): void {
    const mapW = this.parameters.general.mapWidth;
    const mapH = this.parameters.general.mapHeight;

    const ownerPlayer = this.players[ownerUid];
    if (ownerPlayer) {
      const sx = Math.round(ownerPlayer.spawnX);
      const sy = Math.round(ownerPlayer.spawnY);
      if (this.terrainAt(sx, sy) !== 'plain') {
        const safeSpawn = this.findNearestPlainTile(sx, sy, false);
        ownerPlayer.spawnX = safeSpawn.x;
        ownerPlayer.spawnY = safeSpawn.y;
      }
    }

    const buildings = Object.values(this.entities).filter(
      (e) => e.entityType === 'building' && e.hp > 0,
    );

    const isBuildingFootprintBlocked = (
      cx: number,
      cy: number,
      moduleId: string,
      ignoreEntityId: string,
    ): boolean => {
      const bParams = this.parameters.buildings[moduleId];
      if (!bParams) return true;
      const fp = getBuildingFootprint(bParams);
      const cells = getFootprintCells(cx, cy, fp.w, fp.h);
      let hasMatchingOre = false;
      for (const cell of cells) {
        if (cell.x < 1 || cell.y < 1 || cell.x >= mapW - 1 || cell.y >= mapH - 1) {
          return true;
        }
        const t = this.terrainAt(cell.x, cell.y);
        if (bParams.requiredTerrain) {
          if (t === bParams.requiredTerrain) {
            hasMatchingOre = true;
          } else if (t !== 'plain' && t !== 'hill') {
            return true;
          }
        } else if (t !== 'plain') {
          return true;
        }
      }
      if (bParams.requiredTerrain && !hasMatchingOre) {
        return true;
      }
      for (const other of Object.values(this.entities)) {
        if (other.entityType !== 'building' || other.hp <= 0 || other.id === ignoreEntityId) {
          continue;
        }
        const otherFp = getBuildingFootprint(this.parameters.buildings[other.moduleId]);
        const otherCells = getFootprintCells(other.x, other.y, otherFp.w, otherFp.h);
        for (const c1 of cells) {
          for (const c2 of otherCells) {
            if (c1.x === c2.x && c1.y === c2.y) {
              return true;
            }
          }
        }
      }
      return false;
    };

    const isPurePlainFootprintFree = (
      cx: number,
      cy: number,
      w: number,
      h: number,
      ignoreEntityId: string,
    ): boolean => {
      const cells = getFootprintCells(cx, cy, w, h);
      for (const cell of cells) {
        if (cell.x < 1 || cell.y < 1 || cell.x >= mapW - 1 || cell.y >= mapH - 1) {
          return false;
        }
        if (this.terrainAt(cell.x, cell.y) !== 'plain') {
          return false;
        }
      }
      for (const other of Object.values(this.entities)) {
        if (other.entityType !== 'building' || other.hp <= 0 || other.id === ignoreEntityId) {
          continue;
        }
        const otherFp = getBuildingFootprint(this.parameters.buildings[other.moduleId]);
        const otherCells = getFootprintCells(other.x, other.y, otherFp.w, otherFp.h);
        for (const c1 of cells) {
          for (const c2 of otherCells) {
            if (c1.x === c2.x && c1.y === c2.y) {
              return false;
            }
          }
        }
      }
      return true;
    };

    for (const b of buildings) {
      if (!isBuildingFootprintBlocked(b.x, b.y, b.moduleId, b.id)) {
        continue;
      }
      const bParams = this.parameters.buildings[b.moduleId];
      const fp = getBuildingFootprint(bParams);
      const originX = Math.round(b.x);
      const originY = Math.round(b.y);
      let relocated = false;

      // For mines displaced by river/road, try nearby valid ore deposit first
      if (bParams?.requiredTerrain) {
        const searchR = 36;
        let bestOre: { x: number; y: number; d: number } | null = null;
        for (let dy = -searchR; dy <= searchR; dy++) {
          for (let dx = -searchR; dx <= searchR; dx++) {
            const nx = originX + dx;
            const ny = originY + dy;
            if (nx < 1 || ny < 1 || nx >= mapW - 1 || ny >= mapH - 1) continue;
            if (this.terrainAt(nx, ny) !== bParams.requiredTerrain) continue;
            if (!isBuildingFootprintBlocked(nx, ny, b.moduleId, b.id)) {
              const d = Math.hypot(dx, dy);
              if (!bestOre || d < bestOre.d) {
                bestOre = { x: nx, y: ny, d };
              }
            }
          }
        }
        if (bestOre) {
          b.x = bestOre.x;
          b.y = bestOre.y;
          relocated = true;
        }
      }

      if (!relocated) {
        const maxR = Math.max(mapW, mapH);
        outerB: for (let r = 1; r <= maxR; r++) {
          for (let dy = -r; dy <= r; dy++) {
            for (let dx = -r; dx <= r; dx++) {
              if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
              const nx = originX + dx;
              const ny = originY + dy;
              if (isPurePlainFootprintFree(nx, ny, fp.w, fp.h, b.id)) {
                b.x = nx;
                b.y = ny;
                relocated = true;
                break outerB;
              }
            }
          }
        }
      }

      if (relocated && b.rallyPoint) {
        const rx = Math.round(b.rallyPoint.x);
        const ry = Math.round(b.rallyPoint.y);
        if (this.isImpassableAt(rx, ry)) {
          const safeRally = this.findNearestPlainTile(b.x, b.y, true);
          b.rallyPoint = {
            x: safeRally.x,
            y: safeRally.y,
            farmEntityId: b.rallyPoint.farmEntityId ?? null,
          };
        }
      }
    }

    // Relocate any unit stranded on water, road-blocked/mountain/forest, or inside a moved building
    for (const ent of Object.values(this.entities)) {
      if (ent.entityType !== 'unit' || ent.hp <= 0) continue;
      if (ent.dropoffInsideBuildingId && this.entities[ent.dropoffInsideBuildingId]) {
        continue;
      }
      const ux = Math.round(ent.x);
      const uy = Math.round(ent.y);
      const t = this.terrainAt(ux, uy);
      const blocked =
        t === 'river' ||
        this.isImpassableAt(ux, uy) ||
        Boolean(this.findBlockingBuilding(ent.x, ent.y));
      if (blocked) {
        const safe = this.findNearestPlainTile(ux, uy, true);
        ent.x = safe.x;
        ent.y = safe.y;
        ent.stanceAnchor = { x: safe.x, y: safe.y };
        if (ent.targetX != null && ent.targetY != null) {
          const tx = Math.round(ent.targetX);
          const ty = Math.round(ent.targetY);
          if (this.isImpassableAt(tx, ty)) {
            ent.targetX = null;
            ent.targetY = null;
          }
        }
      }
    }
  }

  public handlePlayerJoin(
    uid: string,
    displayName: string,
    email: string,
    emailVerified: boolean,
    identity?: {
      kingdomName?: string;
      allianceId?: string | null;
      allianceName?: string | null;
      allianceKingdomName?: string | null;
    },
  ): { player: PlayerState; isNew: boolean } {
    const isAdmin = this.isAdminCredentials(email, emailVerified);
    if (!this.estateOwnerUid) {
      this.estateOwnerUid = uid;
      this.estateOwnerName = displayName || 'ფეოდალი';
    }

    const existing = this.players[uid];
    if (existing) {
      existing.connected = true;
      existing.displayName = displayName || existing.displayName;
      if (identity?.kingdomName !== undefined) existing.kingdomName = identity.kingdomName;
      if (identity?.allianceId !== undefined) existing.allianceId = identity.allianceId;
      if (identity?.allianceName !== undefined) existing.allianceName = identity.allianceName;
      if (identity?.allianceKingdomName !== undefined) {
        existing.allianceKingdomName = identity.allianceKingdomName;
      }
      existing.isAdmin = isAdmin;
      if (this.estateOwnerUid === uid) {
        this.estateOwnerName = existing.displayName;
      }
      return { player: existing, isNew: false };
    }

    const playerIndex = Object.keys(this.players).length;
    const colors = this.parameters.factions.playerHouseColors;
    const color = colors[playerIndex % colors.length] || '#9E2A2B';
    const spawn = this.pickSpawnPoint(playerIndex);
    const hCtx = resolveHierarchyContextForSector(this.sectorId);

    const player: PlayerState = {
      uid,
      displayName: displayName || 'ფეოდალი',
      kingdomName: identity?.kingdomName || undefined,
      allianceId: identity?.allianceId ?? null,
      allianceName: identity?.allianceName ?? null,
      allianceKingdomName: identity?.allianceKingdomName ?? null,
      color,
      regionalStyle: normalizePrincipalityId(hCtx.village.styleId || this.regionId),
      isAdmin,
      connected: true,
      resources: createStartingResources(this.parameters),
      marketRates: createDefaultMarketRates(),
      researchedTechs: [],
      alliedUids: [],
      spawnX: spawn.x,
      spawnY: spawn.y,
      joinedAt: Date.now(),
    };

    this.players[uid] = player;
    this.spawnInitialWorkersForPlayer(player);

    return { player, isNew: true };
  }

  public enterAsRaider(
    attackerUid: string,
    attackerName: string,
    email: string,
    emailVerified: boolean,
    raidForce?: Array<{ moduleId: string; count: number }>,
  ): { entryX: number; entryY: number } {
    if (this.estateOwnerUid && attackerUid === this.estateOwnerUid) {
      const ownSpawn = getSpawnCenter(
        this.parameters.general.mapWidth,
        this.parameters.general.mapHeight,
        this.mapSeed,
        this.parameters.mapGeneration,
        this.regionId,
        this.sectorId,
      );
      return { entryX: ownSpawn.x, entryY: ownSpawn.y };
    }
    const isAdmin = this.isAdminCredentials(email, emailVerified);
    const entry = getRaidEntryPoint(
      this.parameters.general.mapWidth,
      this.parameters.general.mapHeight,
      this.mapSeed,
      this.parameters.mapGeneration,
      this.regionId,
      this.sectorId,
    );
    const hCtx = resolveHierarchyContextForSector(this.sectorId);

    const existing = this.players[attackerUid];
    if (existing) {
      existing.connected = true;
      existing.displayName = attackerName || existing.displayName;
      existing.isAdmin = isAdmin;
      existing.spawnX = entry.x;
      existing.spawnY = entry.y;
    } else {
      this.players[attackerUid] = {
        uid: attackerUid,
        displayName: attackerName || 'ლაშქარი',
        color: this.parameters.factions.enemyColor || '#DC2626',
        regionalStyle: normalizePrincipalityId(hCtx.village.styleId || this.regionId),
        isAdmin,
        connected: true,
        resources: createStartingResources(this.parameters),
        marketRates: createDefaultMarketRates(),
        researchedTechs: [],
        alliedUids: [],
        spawnX: entry.x,
        spawnY: entry.y,
        joinedAt: Date.now(),
      };
    }

    // Clear any stale units of this attacker before deploying fresh expedition
    const existingAttackerUnits = Object.values(this.entities).filter(
      (e) => e.ownerUid === attackerUid && e.entityType === 'unit',
    );
    if (existingAttackerUnits.length === 0) {
      const force =
        raidForce && raidForce.length > 0
          ? raidForce
          : [
              { moduleId: 'swordsman', count: 5 },
              { moduleId: 'archer', count: 4 },
              { moduleId: 'cavalry', count: 3 },
            ];
      const attackerPlayer = this.players[attackerUid];
      for (const group of force) {
        const uParams = this.parameters.units[group.moduleId];
        if (!uParams) continue;
        const count = Math.max(1, Math.min(20, Math.round(group.count)));
        for (let i = 0; i < count; i++) {
          const spot = this.findFreeSpawnNear(entry.x, entry.y, group.moduleId);
          const id = genId('raid');
          this.entities[id] = {
            id,
            moduleId: group.moduleId,
            entityType: 'unit',
            ownerUid: attackerUid,
            ownerName: attackerPlayer.displayName,
            faction: 'player',
            regionalStyle: attackerPlayer.regionalStyle,
            color: attackerPlayer.color,
            x: spot.x,
            y: spot.y,
            hp: uParams.maxHp,
            maxHp: uParams.maxHp,
            level: 1,
            completed: true,
            buildProgress: 1,
            stance: getDefaultUnitStance(uParams.branch),
            stanceAnchor: { x: spot.x, y: spot.y },
            upgrading: null,
            researching: null,
            carriedResource: null,
            carriedAmount: 0,
            attackCooldown: 0,
            productionTimer: 0,
            gatherTimer: 0,
            trainingQueue: [],
          };
        }
      }
    }

    this.activeRaid = {
      attackerUid,
      attackerName: attackerName || 'ფეოდალი',
      startedAt: Date.now(),
    };
    return { entryX: entry.x, entryY: entry.y };
  }

  public retreatRaider(attackerUid: string): void {
    if (attackerUid !== this.estateOwnerUid) {
      for (const [id, ent] of Object.entries(this.entities)) {
        if (ent.ownerUid === attackerUid && ent.entityType === 'unit') {
          delete this.entities[id];
        }
      }
      if (this.players[attackerUid]) {
        this.players[attackerUid].connected = false;
      }
    }
    if (this.activeRaid?.attackerUid === attackerUid) {
      this.activeRaid = null;
    }
  }

  public handlePlayerDisconnect(uid: string): void {
    if (this.players[uid]) {
      this.players[uid].connected = false;
    }
    if (this.activeRaid?.attackerUid === uid) {
      this.retreatRaider(uid);
    }
  }

  private pickSpawnPoint(index: number): { x: number; y: number } {
    const w = this.parameters.general.mapWidth;
    const h = this.parameters.general.mapHeight;
    if (index === 0) {
      return getSpawnCenter(
        w,
        h,
        this.mapSeed,
        this.parameters.mapGeneration,
        this.regionId,
        this.sectorId,
      );
    }
    return getRaidEntryPoint(
      w,
      h,
      this.mapSeed,
      this.parameters.mapGeneration,
      this.regionId,
      this.sectorId,
    );
  }

  private getEffectiveCarryCapacity(ownerUid: string, unitModuleId: string): number {
    const uParams = this.parameters.units[unitModuleId];
    const base = Math.max(1, uParams?.carryCapacity ?? 25);
    const techs = this.players[ownerUid]?.researchedTechs ?? [];
    const flatBonus = getTechBonusTotal(techs, 'carry_capacity_flat', this.parameters);
    return Math.max(1, Math.round(base + flatBonus));
  }

  private computeBuildingMaxHp(
    buildingModuleId: string,
    level: number,
    ownerUid: string,
  ): number {
    const bParams = this.parameters.buildings[buildingModuleId];
    if (!bParams) return 200;
    const lvl = Math.max(1, level || 1);
    const levelHpPct = getBuildingLevelEffectTotal(
      bParams,
      lvl,
      'hp_percent',
      this.parameters.modifiers,
    );
    const levelMult = 1 + levelHpPct / 100;
    const techs = this.players[ownerUid]?.researchedTechs ?? [];
    const techPct = getTechBonusTotal(techs, 'building_hp_percent', this.parameters);
    return Math.max(20, Math.round(bParams.maxHp * levelMult * (1 + techPct / 100)));
  }

  private validateBuildingPlacement(
    gx: number,
    gy: number,
    buildingModuleId: string,
  ): {
    ok: boolean;
    error?: string;
    resolvedModuleId?: string;
    snappedGx?: number;
    snappedGy?: number;
  } {
    return validateBuildingPlacementShared({
      gx,
      gy,
      buildingModuleId,
      mapWidth: this.parameters.general.mapWidth,
      mapHeight: this.parameters.general.mapHeight,
      terrainOverrides: this.terrainOverrides,
      entities: this.entities,
      params: this.parameters,
      mapSeed: this.mapSeed,
      regionId: this.regionId,
      sectorId: this.sectorId,
    });
  }

  private isImpassableAt(gx: number, gy: number): boolean {
    const b = this.bridgeIndex.deckMap.get(tileKey(gx, gy));
    if (b && !b.completed) return true;
    return isTerrainImpassable(this.terrainAt(gx, gy), this.parameters);
  }

  private hasPassableNeighbor(tx: number, ty: number): boolean {
    const w = this.parameters.general.mapWidth;
    const h = this.parameters.general.mapHeight;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = tx + dx;
        const ny = ty + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        if (!this.isImpassableAt(nx, ny)) {
          return true;
        }
      }
    }
    return false;
  }

  private findBestAdjacentStandPoint(
    unit: EntityInstance,
    tileX: number,
    tileY: number,
  ): { x: number; y: number } {
    const w = this.parameters.general.mapWidth;
    const h = this.parameters.general.mapHeight;
    let best: { x: number; y: number; score: number } | null = null;

    let hash = 0;
    for (let i = 0; i < unit.id.length; i++) {
      hash = (hash * 31 + unit.id.charCodeAt(i)) | 0;
    }
    const jitter = ((Math.abs(hash) % 7) - 3) * 0.045;

    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = tileX + dx;
        const ny = tileY + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        if (this.isImpassableAt(nx, ny)) continue;
        // Stand slightly closer to the tree boundary inside the passable neighbor tile
        const sx = clamp(nx - dx * 0.16 + (dy !== 0 ? jitter : 0), 0.15, w - 1.15);
        const sy = clamp(ny - dy * 0.16 + (dx !== 0 ? jitter : 0), 0.15, h - 1.15);
        if (this.findBlockingBuilding(sx, sy)) continue;
        const cardinalBias = dx === 0 || dy === 0 ? 0 : 0.12;
        const score = Math.hypot(sx - unit.x, sy - unit.y) + cardinalBias;
        if (!best || score < best.score) {
          best = { x: sx, y: sy, score };
        }
      }
    }

    if (best) return { x: best.x, y: best.y };
    return this.findNearestPassableTile(tileX, tileY);
  }

  private findNearestGatherTile(
    originX: number,
    originY: number,
    targetTerrain: 'forest' | 'quarry',
    maxRadius = 14,
  ): { x: number; y: number } | null {
    const w = this.parameters.general.mapWidth;
    const h = this.parameters.general.mapHeight;
    const requireEdge = isTerrainImpassable(targetTerrain, this.parameters);
    let best: { x: number; y: number } | null = null;
    let bestDist = Infinity;

    const minX = Math.max(0, Math.round(originX) - maxRadius);
    const maxX = Math.min(w - 1, Math.round(originX) + maxRadius);
    const minY = Math.max(0, Math.round(originY) - maxRadius);
    const maxY = Math.min(h - 1, Math.round(originY) + maxRadius);

    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        if (this.terrainAt(x, y) !== targetTerrain) continue;
        if (requireEdge && !this.hasPassableNeighbor(x, y)) continue;
        const d = Math.hypot(x - originX, y - originY);
        if (d < bestDist) {
          bestDist = d;
          best = { x, y };
        }
      }
    }
    return best;
  }

  /**
   * Tight collision bounds centered accurately on the building's rendered base
   * (scaled by buildingCollisionScale so units never bump into empty meadow outside walls).
   */
  private getBuildingBounds(building: EntityInstance): {
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
  } {
    if (building.moduleId === 'farm') {
      return getFarmFenceBounds(
        building.x,
        building.y,
        this.parameters.buildings[building.moduleId]?.visualScale ?? 3.8,
      );
    }
    const bParams = this.parameters.buildings[building.moduleId];
    const { w, h } = getBuildingFootprint(bParams);
    const scale = bParams?.isFortification
      ? 1.0
      : clamp(this.parameters.general.buildingCollisionScale ?? 0.72, 0.4, 1.0);
    const halfW = w * 0.5 * scale;
    const halfH = h * 0.5 * scale;
    return {
      minX: building.x - halfW,
      maxX: building.x + halfW,
      minY: building.y - halfH,
      maxY: building.y + halfH,
    };
  }

  private isInsideBuilding(
    px: number,
    py: number,
    building: EntityInstance,
    pad = 0,
  ): boolean {
    const b = this.getBuildingBounds(building);
    return (
      px > b.minX - pad &&
      px < b.maxX + pad &&
      py > b.minY - pad &&
      py < b.maxY + pad
    );
  }

  private getPerimeterDistance(
    unitX: number,
    unitY: number,
    target: EntityInstance,
  ): number {
    if (target.entityType !== 'building') {
      return Math.hypot(target.x - unitX, target.y - unitY);
    }
    const b = this.getBuildingBounds(target);
    const dx = Math.max(b.minX - unitX, 0, unitX - b.maxX);
    const dy = Math.max(b.minY - unitY, 0, unitY - b.maxY);
    return Math.hypot(dx, dy);
  }

  private getExteriorStandPoint(
    unitX: number,
    unitY: number,
    building: EntityInstance,
    margin = 0.35,
    unitId?: string,
  ): { x: number; y: number } {
    const b = this.getBuildingBounds(building);
    const outMinX = b.minX - margin;
    const outMaxX = b.maxX + margin;
    const outMinY = b.minY - margin;
    const outMaxY = b.maxY + margin;

    const maxW = this.parameters.general.mapWidth - 1;
    const maxH = this.parameters.general.mapHeight - 1;

    // Slight deterministic spread per worker so multiple workers stand neatly around exterior walls
    let jitter = 0;
    if (unitId) {
      let hash = 0;
      for (let i = 0; i < unitId.length; i++) {
        hash = (hash * 31 + unitId.charCodeAt(i)) | 0;
      }
      jitter = ((Math.abs(hash) % 9) - 4) * 0.14;
    }

    const inside =
      unitX >= outMinX && unitX <= outMaxX && unitY >= outMinY && unitY <= outMaxY;

    if (!inside) {
      const clampedX = clamp(unitX, outMinX, outMaxX);
      const clampedY = clamp(unitY, outMinY, outMaxY);
      return {
        x: clamp(clampedX, 0.1, maxW - 0.1),
        y: clamp(clampedY, 0.1, maxH - 0.1),
      };
    }

    // If inside or on edge, project cleanly to nearest exterior wall
    const dLeft = Math.abs(unitX - outMinX);
    const dRight = Math.abs(outMaxX - unitX);
    const dTop = Math.abs(unitY - outMinY);
    const dBottom = Math.abs(outMaxY - unitY);
    const minD = Math.min(dLeft, dRight, dTop, dBottom);

    let sx = unitX;
    let sy = unitY;
    if (minD === dBottom) {
      sy = outMaxY;
      sx = clamp(unitX + jitter, outMinX, outMaxX);
    } else if (minD === dRight) {
      sx = outMaxX;
      sy = clamp(unitY + jitter, outMinY, outMaxY);
    } else if (minD === dTop) {
      sy = outMinY;
      sx = clamp(unitX + jitter, outMinX, outMaxX);
    } else {
      sx = outMinX;
      sy = clamp(unitY + jitter, outMinY, outMaxY);
    }

    return {
      x: clamp(sx, 0.1, maxW - 0.1),
      y: clamp(sy, 0.1, maxH - 0.1),
    };
  }

  private isUnitInFarmWheat(unit: EntityInstance, farm: EntityInstance): boolean {
    const fcx = Math.round(farm.x);
    const fcy = Math.round(farm.y);
    const utx = Math.round(unit.x);
    const uty = Math.round(unit.y);
    if (Math.abs(utx - fcx) > 2 || Math.abs(uty - fcy) > 2) {
      return false;
    }
    if (this.terrainAt(utx, uty) !== 'plain') {
      return false;
    }
    if (this.findBlockingBuilding(unit.x, unit.y)) {
      return false;
    }
    return this.getPerimeterDistance(unit.x, unit.y, farm) <= 0.72;
  }

  private getFarmWheatWorkPoint(
    unit: EntityInstance,
    farm: EntityInstance,
  ): { x: number; y: number; inWheat: boolean } {
    const fcx = Math.round(farm.x);
    const fcy = Math.round(farm.y);
    const fence = getFarmFenceBounds(
      farm.x,
      farm.y,
      this.parameters.buildings[farm.moduleId]?.visualScale ?? 3.8,
    );
    const maxW = this.parameters.general.mapWidth - 1;
    const maxH = this.parameters.general.mapHeight - 1;

    const rawCandidates: Array<{ x: number; y: number }> = [];
    const xs = [fence.minX + 0.16, (fence.minX + fence.maxX) * 0.5, fence.maxX - 0.16];
    const ys = [fence.minY + 0.16, (fence.minY + fence.maxY) * 0.5, fence.maxY - 0.16];

    for (const d of [0.26, 0.52]) {
      for (const x of xs) {
        rawCandidates.push({ x, y: fence.minY - d });
        rawCandidates.push({ x, y: fence.maxY + d });
      }
      for (const y of ys) {
        rawCandidates.push({ x: fence.minX - d, y });
        rawCandidates.push({ x: fence.maxX + d, y });
      }
    }
    rawCandidates.push(
      { x: fence.minX - 0.34, y: fence.minY - 0.34 },
      { x: fence.maxX + 0.34, y: fence.minY - 0.34 },
      { x: fence.minX - 0.34, y: fence.maxY + 0.34 },
      { x: fence.maxX + 0.34, y: fence.maxY + 0.34 },
    );

    const valid: Array<{ x: number; y: number }> = [];
    for (const c of rawCandidates) {
      const px = clamp(c.x, 0.25, maxW - 0.25);
      const py = clamp(c.y, 0.25, maxH - 0.25);
      const tx = Math.round(px);
      const ty = Math.round(py);
      if (Math.abs(tx - fcx) > 2 || Math.abs(ty - fcy) > 2) continue;
      if (this.terrainAt(tx, ty) !== 'plain') continue;
      if (this.isImpassableAt(tx, ty)) continue;
      if (this.findBlockingBuilding(px, py)) continue;
      valid.push({ x: px, y: py });
    }

    if (valid.length > 0) {
      let unitHash = 0;
      for (let i = 0; i < unit.id.length; i++) {
        unitHash = (unitHash * 31 + unit.id.charCodeAt(i)) | 0;
      }
      const workers = Object.values(this.entities).filter(
        (other) =>
          other.id !== unit.id &&
          other.entityType === 'unit' &&
          other.hp > 0 &&
          !other.dropoffInsideBuildingId &&
          Math.abs(other.x - fcx) <= 3.5 &&
          Math.abs(other.y - fcy) <= 3.5,
      );
      let best = valid[0];
      let bestScore = Infinity;
      for (let idx = 0; idx < valid.length; idx++) {
        const c = valid[idx];
        const penalty = (Math.abs((unitHash + idx * 17) % 11) / 10) * 0.62;
        const occupied = workers.some((w) => Math.hypot(w.x - c.x, w.y - c.y) < 0.36);
        const score = Math.hypot(c.x - unit.x, c.y - unit.y) + penalty + (occupied ? 1.5 : 0);
        if (score < bestScore) {
          bestScore = score;
          best = c;
        }
      }
      return { x: best.x, y: best.y, inWheat: true };
    }

    const fallback = this.getExteriorStandPoint(unit.x, unit.y, farm, 0.22, unit.id);
    return { x: fallback.x, y: fallback.y, inWheat: false };
  }

  private pushUnitOutsideBuilding(
    unit: EntityInstance,
    building: EntityInstance,
    margin = 0.18,
  ): void {
    if (this.isInsideBuilding(unit.x, unit.y, building, 0.02)) {
      const p = this.getExteriorStandPoint(unit.x, unit.y, building, margin, unit.id);
      unit.x = p.x;
      unit.y = p.y;
    }
  }

  private getUnitSpacingRadius(moduleId: string): number {
    const base = Math.max(0.24, this.parameters.general.unitMinSpacing ?? 0.42);
    if (moduleId === 'cavalry' || moduleId === 'heavy_cavalry') {
      return base * 1.35;
    }
    return base;
  }

  /**
   * Front arched doorway coordinate right outside the south-front wall of a building.
   */
  private getBuildingDoorPoint(building: EntityInstance): { x: number; y: number } {
    const b = this.getBuildingBounds(building);
    const maxW = this.parameters.general.mapWidth - 1;
    const maxH = this.parameters.general.mapHeight - 1;
    return {
      x: clamp(building.x - 0.08, 0.2, maxW - 0.2),
      y: clamp(b.maxY + 0.2, 0.2, maxH - 0.2),
    };
  }

  /**
   * Finds the nearest non-overlapping point outside buildings and clear of other visible units.
   */
  private findFreeSpawnNear(
    originX: number,
    originY: number,
    unitModuleId: string,
    ignoreUnitId?: string,
  ): { x: number; y: number } {
    const maxW = this.parameters.general.mapWidth - 1;
    const maxH = this.parameters.general.mapHeight - 1;
    const mySpacing = this.getUnitSpacingRadius(unitModuleId);

    const isClear = (cx: number, cy: number): boolean => {
      if (cx < 0.15 || cy < 0.15 || cx > maxW - 0.15 || cy > maxH - 0.15) return false;
      if (this.isImpassableAt(Math.round(cx), Math.round(cy))) return false;
      if (this.findBlockingBuilding(cx, cy)) return false;
      for (const other of Object.values(this.entities)) {
        if (
          other.entityType !== 'unit' ||
          other.hp <= 0 ||
          other.id === ignoreUnitId ||
          other.dropoffInsideBuildingId
        ) {
          continue;
        }
        const minDist = (mySpacing + this.getUnitSpacingRadius(other.moduleId)) * 0.5;
        if (Math.hypot(other.x - cx, other.y - cy) < minDist * 0.95) {
          return false;
        }
      }
      return true;
    };

    const startX = clamp(originX, 0.2, maxW - 0.2);
    const startY = clamp(originY, 0.2, maxH - 0.2);
    if (isClear(startX, startY)) {
      return { x: startX, y: startY };
    }

    const ringStep = Math.max(0.38, mySpacing * 1.05);
    for (let ring = 1; ring <= 6; ring++) {
      const r = ring * ringStep;
      const samples = 8 + ring * 4;
      for (let i = 0; i < samples; i++) {
        const ang = (i / samples) * Math.PI * 2 + ring * 0.35;
        const cx = clamp(startX + Math.cos(ang) * r, 0.2, maxW - 0.2);
        const cy = clamp(startY + Math.sin(ang) * r, 0.2, maxH - 0.2);
        if (isClear(cx, cy)) {
          return { x: cx, y: cy };
        }
      }
    }

    return { x: startX, y: startY };
  }

  /**
   * Game Bible Law 4:
   * Every player starts with 0 buildings and ONLY `startingWorkersCount` (default 3)
   * male/female workers, and starting wood & food from parameters.
   */
  private spawnInitialWorkersForPlayer(player: PlayerState): void {
    const count = this.parameters.general.startingWorkersCount;
    const workerParams = this.parameters.units.worker;
    const offsets = [
      { dx: 0, dy: 0 },
      { dx: 1, dy: 0 },
      { dx: 0, dy: 1 },
      { dx: 1, dy: 1 },
      { dx: -1, dy: 0 },
      { dx: 0, dy: -1 },
      { dx: -1, dy: -1 },
      { dx: 1, dy: -1 },
      { dx: -1, dy: 1 },
      { dx: 2, dy: 0 },
      { dx: 0, dy: 2 },
      { dx: -2, dy: 0 },
    ];

    const safeCenter = this.findNearestPlainTile(
      Math.round(player.spawnX),
      Math.round(player.spawnY),
      true,
    );
    player.spawnX = safeCenter.x;
    player.spawnY = safeCenter.y;

    const usedTiles = new Set<string>();
    for (let i = 0; i < count; i++) {
      const off = offsets[i % offsets.length];
      const gender: WorkerGender = i % 2 === 0 ? 'male' : 'female';
      const rawX = clamp(Math.round(player.spawnX) + off.dx, 0, this.parameters.general.mapWidth - 1);
      const rawY = clamp(Math.round(player.spawnY) + off.dy, 0, this.parameters.general.mapHeight - 1);
      const spot = this.findNearestPlainTile(rawX, rawY, true, usedTiles);
      usedTiles.add(tileKey(spot.x, spot.y));
      const x = spot.x;
      const y = spot.y;
      const id = genId('wrk');
      this.entities[id] = {
        id,
        moduleId: 'worker',
        entityType: 'unit',
        ownerUid: player.uid,
        ownerName: player.displayName,
        faction: 'player',
        regionalStyle: player.regionalStyle,
        color: player.color,
        gender,
        x,
        y,
        hp: workerParams.maxHp,
        maxHp: workerParams.maxHp,
        level: 1,
        completed: true,
        buildProgress: 1,
        stance: getDefaultUnitStance(workerParams.branch),
        stanceAnchor: { x, y },
        upgrading: null,
        researching: null,
        carriedResource: null,
        carriedAmount: 0,
        attackCooldown: 0,
        productionTimer: 0,
        gatherTimer: 0,
        trainingQueue: [],
      };
    }
  }

  private clearUnitOrders(unit: EntityInstance): void {
    if (unit.dropoffInsideBuildingId) {
      const insideB = this.entities[unit.dropoffInsideBuildingId];
      if (insideB) {
        const door = this.getBuildingDoorPoint(insideB);
        const spot = this.findFreeSpawnNear(door.x, door.y, unit.moduleId, unit.id);
        unit.x = spot.x;
        unit.y = spot.y;
      }
      unit.dropoffInsideBuildingId = null;
      unit.dropoffTimer = 0;
    }
    this.releaseWorkerSowAssignment(unit, true);
    unit.targetX = null;
    unit.targetY = null;
    unit.targetEntityId = null;
    unit.hasExplicitAttackOrder = false;
    unit.patrolRoute = null;
    this.patrolStallState.delete(unit.id);
    if (unit.stance === 'patrol') {
      const uParams = this.parameters.units[unit.moduleId];
      unit.stance = getDefaultUnitStance(uParams?.branch);
    }
    unit.buildTargetId = null;
    unit.buildBridgeTargetId = null;
    unit.buildRoadTargetId = null;
    unit.repairTargetId = null;
    unit.gatherTile = null;
    unit.gatherFarmId = null;
    unit.isWaitingForFarm = false;
    unit.farmRetryTimer = 0;
    unit.dropoffTargetId = null;
  }

  private getFarmMaxFood(farm: EntityInstance): number {
    return getFarmMaxFoodReserve(farm.level || 1, this.parameters);
  }

  private isFarmBeingSownByOther(farmId: string, excludeWorkerId?: string): boolean {
    const farm = this.entities[farmId];
    if (farm?.sowing && farm.sowing.workerId !== excludeWorkerId) {
      const activeWorker = this.entities[farm.sowing.workerId];
      if (
        activeWorker &&
        activeWorker.entityType === 'unit' &&
        activeWorker.hp > 0 &&
        activeWorker.sowFarmTargetId === farmId
      ) {
        return true;
      }
      farm.sowing = null;
    }
    for (const ent of Object.values(this.entities)) {
      if (
        ent.entityType === 'unit' &&
        ent.hp > 0 &&
        ent.id !== excludeWorkerId &&
        ent.sowFarmTargetId === farmId
      ) {
        return true;
      }
    }
    return false;
  }

  private canWorkerStartSowingFarm(
    ownerUid: string,
    farm: EntityInstance,
    workerId: string,
  ): boolean {
    if (
      farm.entityType !== 'building' ||
      farm.moduleId !== 'farm' ||
      farm.ownerUid !== ownerUid ||
      !farm.completed ||
      !farm.farmDepleted ||
      farm.reseeding ||
      farm.upgrading
    ) {
      return false;
    }
    if (this.isFarmBeingSownByOther(farm.id, workerId)) {
      return false;
    }
    const owner = this.players[ownerUid];
    const woodCost = Math.max(0, this.parameters.mapGeneration.farmEconomy.reseedWoodCost || 0);
    return Boolean(owner && (owner.resources.wood ?? 0) >= woodCost);
  }

  private findNearestDepletedSowableFarm(
    ownerUid: string,
    fromX: number,
    fromY: number,
    workerId: string,
  ): EntityInstance | null {
    let best: EntityInstance | null = null;
    let bestDist = Infinity;
    for (const ent of Object.values(this.entities)) {
      if (!this.canWorkerStartSowingFarm(ownerUid, ent, workerId)) continue;
      const d = Math.hypot(ent.x - fromX, ent.y - fromY);
      if (d < bestDist) {
        bestDist = d;
        best = ent;
      }
    }
    return best;
  }

  private releaseWorkerSowAssignment(unit: EntityInstance, refundIfPaid = false): void {
    if (!unit.sowFarmTargetId && !unit.sowWoodPaid) return;
    if (unit.sowFarmTargetId) {
      const farm = this.entities[unit.sowFarmTargetId];
      if (farm?.sowing?.workerId === unit.id) {
        farm.sowing = null;
      }
    }
    if (refundIfPaid && unit.sowWoodPaid) {
      const owner = this.players[unit.ownerUid];
      const woodCost = Math.max(0, this.parameters.mapGeneration.farmEconomy.reseedWoodCost || 0);
      if (owner && woodCost > 0) {
        owner.resources.wood = (owner.resources.wood ?? 0) + woodCost;
      }
    }
    unit.sowFarmTargetId = null;
    unit.sowTimer = 0;
    unit.sowWoodPaid = false;
  }

  private resolvePassablePatrolPoint(
    rawX: number,
    rawY: number,
    refX: number,
    refY: number,
    unitId: string,
  ): { x: number; y: number } {
    const maxW = this.parameters.general.mapWidth - 1.2;
    const maxH = this.parameters.general.mapHeight - 1.2;
    let px = clamp(rawX, 0.2, maxW);
    let py = clamp(rawY, 0.2, maxH);
    const blocker = this.findBlockingBuilding(px, py);
    if (blocker) {
      const stand = this.getExteriorStandPoint(refX, refY, blocker, 0.24, unitId);
      px = clamp(stand.x, 0.2, maxW);
      py = clamp(stand.y, 0.2, maxH);
    }
    if (this.isImpassableAt(Math.round(px), Math.round(py))) {
      const snapped = this.findNearestPassableTile(Math.round(px), Math.round(py));
      px = clamp(snapped.x, 0.2, maxW);
      py = clamp(snapped.y, 0.2, maxH);
    }
    return { x: px, y: py };
  }

  private findNearestDropoff(
    ownerUid: string,
    fromX: number,
    fromY: number,
  ): EntityInstance | null {
    let best: EntityInstance | null = null;
    let bestDist = Infinity;
    for (const ent of Object.values(this.entities)) {
      if (
        ent.entityType !== 'building' ||
        ent.ownerUid !== ownerUid ||
        !ent.completed
      ) {
        continue;
      }
      const bParam = this.parameters.buildings[ent.moduleId];
      if (!bParam?.isDropoff) continue;
      const d = Math.hypot(ent.x - fromX, ent.y - fromY);
      if (d < bestDist) {
        bestDist = d;
        best = ent;
      }
    }
    return best;
  }

  private findNearestActiveFarm(
    ownerUid: string,
    fromX: number,
    fromY: number,
  ): EntityInstance | null {
    let best: EntityInstance | null = null;
    let bestDist = Infinity;
    for (const ent of Object.values(this.entities)) {
      if (
        ent.entityType !== 'building' ||
        ent.ownerUid !== ownerUid ||
        !ent.completed ||
        ent.moduleId !== 'farm' ||
        ent.farmDepleted ||
        ent.reseeding ||
        ent.sowing
      ) {
        continue;
      }
      const d = Math.hypot(ent.x - fromX, ent.y - fromY);
      if (d < bestDist) {
        bestDist = d;
        best = ent;
      }
    }
    return best;
  }

  public resetPlayerSession(uid: string): { ok: boolean; message?: string } {
    const player = this.players[uid];
    if (!player) return { ok: false, message: 'მოთამაშე ვერ მოიძებნა.' };

    for (const [id, ent] of Object.entries(this.entities)) {
      if (ent.ownerUid === uid && !ent.isPermanentEditorElement) {
        delete this.entities[id];
      }
    }
    player.resources = createStartingResources(this.parameters);
    player.marketRates = createDefaultMarketRates();
    player.researchedTechs = [];
    this.spawnInitialWorkersForPlayer(player);
    return {
      ok: true,
      message: `${player.displayName} დაბრუნდა სასტარტო მდგომარეობაზე (0 შენობა, ${this.parameters.general.startingWorkersCount} გლეხი).`,
    };
  }

  public applyPermanentElement(
    action: 'upsert' | 'delete',
    element: PermanentMapElement,
  ): void {
    const entityId = `perm_${element.id}`;
    if (action === 'delete') {
      delete this.entities[entityId];
      return;
    }

    const isBuilding = element.entityType === 'building';
    const bParams = isBuilding ? this.parameters.buildings[element.moduleId] : undefined;
    const uParams = !isBuilding ? this.parameters.units[element.moduleId] : undefined;
    if (!bParams && !uParams) return;

    const maxHp = bParams ? bParams.maxHp : uParams!.maxHp;
    const faction = element.faction === 'admin' ? 'player' : element.faction;
    const color =
      element.faction === 'enemy'
        ? this.parameters.factions.enemyColor
        : element.faction === 'ally'
          ? this.parameters.factions.allyColor
          : element.faction === 'neutral'
            ? this.parameters.factions.neutralColor
            : this.parameters.factions.ownColor;
    const ownerName =
      element.faction === 'enemy'
        ? this.parameters.factions.enemyFactionName
        : element.faction === 'ally'
          ? this.parameters.factions.allyFactionName
          : element.faction === 'neutral'
            ? this.parameters.factions.neutralFactionName
            : 'სამეფო დომენი';

    const clampedX = clamp(element.gridX, 0, this.parameters.general.mapWidth - 1);
    const clampedY = clamp(element.gridY, 0, this.parameters.general.mapHeight - 1);
    this.entities[entityId] = {
      id: entityId,
      moduleId: element.moduleId,
      entityType: element.entityType,
      ownerUid: element.faction === 'admin' ? element.createdBy : element.faction,
      ownerName,
      faction,
      regionalStyle: normalizePrincipalityId(
        resolveHierarchyContextForSector(this.sectorId).village.styleId ||
          this.regionId,
      ),
      color,
      gender:
        element.gender === 'male' || element.gender === 'female'
          ? element.gender
          : undefined,
      x: clampedX,
      y: clampedY,
      hp: maxHp,
      maxHp,
      level: 1,
      completed: true,
      buildProgress: 1,
      stance: uParams ? getDefaultUnitStance(uParams.branch) : undefined,
      stanceAnchor: uParams ? { x: clampedX, y: clampedY } : undefined,
      upgrading: null,
      researching: null,
      attackCooldown: 0,
      productionTimer: 0,
      gatherTimer: 0,
      trainingQueue: [],
      isPermanentEditorElement: true,
    };
  }

  public bootstrapFromFirestore(
    terrainOverrides: Record<string, TerrainType>,
    elements: PermanentMapElement[],
    parameters?: GameParameters,
  ): void {
    if (parameters) {
      this.parameters = sanitizeParameters(parameters);
    }
    if (
      !this.hydratedFromSave &&
      terrainOverrides &&
      Object.keys(terrainOverrides).length > 0
    ) {
      this.terrainOverrides = { ...terrainOverrides };
      this.initBridgesFromTerrain();
      this.pathFlowCache.clear();
    }

    // Remove stale permanent elements (and all legacy permanent enemy units)
    const incomingIds = new Set(
      elements.filter((e) => e.faction !== 'enemy').map((e) => `perm_${e.id}`),
    );
    for (const [id, ent] of Object.entries(this.entities)) {
      if (
        ent.isPermanentEditorElement &&
        (ent.faction === 'enemy' || !incomingIds.has(id))
      ) {
        delete this.entities[id];
      }
    }
    // Only apply non-enemy permanent elements on initial un-hydrated room bootstrap
    // so killed or cleared entities never respawn on reconnect or relocation.
    if (!this.bootstrapped && !this.hydratedFromSave) {
      for (const el of elements) {
        if (el.faction === 'enemy') continue;
        if (!this.entities[`perm_${el.id}`]) {
          this.applyPermanentElement('upsert', el);
        }
      }
    }
    this.bootstrapped = true;
  }

  public updateParameters(nextParams: GameParameters): GameParameters {
    this.parameters = sanitizeParameters(nextParams);
    this.pathFlowCache.clear();
    // Sync maxHp proportionally on existing entities if maxHp / level / tech bonus changed
    for (const ent of Object.values(this.entities)) {
      const targetMaxHp =
        ent.entityType === 'building'
          ? this.computeBuildingMaxHp(ent.moduleId, ent.level || 1, ent.ownerUid)
          : this.parameters.units[ent.moduleId]?.maxHp;
      if (targetMaxHp && targetMaxHp > 0 && targetMaxHp !== ent.maxHp) {
        const ratio = ent.hp / Math.max(1, ent.maxHp);
        ent.maxHp = targetMaxHp;
        ent.hp = Math.max(1, Math.min(targetMaxHp, Math.round(targetMaxHp * ratio)));
      }
    }
    return this.parameters;
  }

  public handleCommand(
    senderUid: string,
    cmd: ClientCommand,
  ): { ok: boolean; error?: string; notice?: string; configUpdated?: boolean } {
    const player = this.players[senderUid];
    if (!player) {
      return { ok: false, error: 'ჯერ გაიარეთ ავტორიზაცია და შეუერთდით სამყაროს.' };
    }

    switch (cmd.type) {
      case 'player:update_identity': {
        const cleanName = (cmd.displayName ?? '').trim().slice(0, 48);
        const cleanKingdom = (cmd.kingdomName ?? '').trim().slice(0, 64);
        if (cleanName) {
          player.displayName = cleanName;
        }
        if (cleanKingdom) {
          player.kingdomName = cleanKingdom;
        }
        if (cmd.allianceId !== undefined) player.allianceId = cmd.allianceId;
        if (cmd.allianceName !== undefined) player.allianceName = cmd.allianceName;
        if (cmd.allianceKingdomName !== undefined) {
          player.allianceKingdomName = cmd.allianceKingdomName;
        }
        if (this.estateOwnerUid === senderUid) {
          this.estateOwnerName = player.displayName;
        }
        for (const ent of Object.values(this.entities)) {
          if (ent.ownerUid === senderUid) {
            ent.ownerName = player.displayName;
          }
        }
        return { ok: true, notice: 'მმართველისა და სამეფოს სახელი განახლდა.' };
      }

      case 'command:move': {
        const rawTx = clamp(cmd.targetX, 0, this.parameters.general.mapWidth - 1);
        const rawTy = clamp(cmd.targetY, 0, this.parameters.general.mapHeight - 1);
        const passable = this.findNearestPassableTile(Math.round(rawTx), Math.round(rawTy));
        const clickedBlocked = this.isImpassableAt(Math.round(rawTx), Math.round(rawTy));
        const tx = clickedBlocked ? passable.x : rawTx;
        const ty = clickedBlocked ? passable.y : rawTy;

        const validUnits = cmd.unitIds
          .map((id) => this.entities[id])
          .filter(
            (u): u is EntityInstance =>
              Boolean(u && u.entityType === 'unit' && u.ownerUid === senderUid),
          );
        const cols = Math.max(1, Math.ceil(Math.sqrt(validUnits.length)));
        const formationStep = Math.max(0.56, (this.parameters.general.unitMinSpacing ?? 0.42) * 1.3);
        validUnits.forEach((unit, idx) => {
          this.clearUnitOrders(unit);
          const col = idx % cols;
          const row = Math.floor(idx / cols);
          const ox = validUnits.length > 1 ? (col - (cols - 1) / 2) * formationStep : 0;
          const oy = validUnits.length > 1 ? (row - Math.floor((validUnits.length - 1) / cols) / 2) * formationStep : 0;
          let destX = clamp(tx + ox, 0.2, this.parameters.general.mapWidth - 1.2);
          let destY = clamp(ty + oy, 0.2, this.parameters.general.mapHeight - 1.2);
          if (this.isImpassableAt(Math.round(destX), Math.round(destY))) {
            const snapped = this.findNearestPassableTile(Math.round(destX), Math.round(destY));
            destX = snapped.x;
            destY = snapped.y;
          }
          unit.targetX = destX;
          unit.targetY = destY;
          unit.stanceAnchor = { x: destX, y: destY };
        });
        return validUnits.length > 0
          ? { ok: true }
          : { ok: false, error: 'აირჩიეთ თქვენი იუნიტი გადასაადგილებლად.' };
      }

      case 'command:manage_road': {
        const w = this.parameters.general.mapWidth;
        const h = this.parameters.general.mapHeight;
        const gx = Math.round(clamp(cmd.gridX, 0, w - 1));
        const gy = Math.round(clamp(cmd.gridY, 0, h - 1));
        const key = tileKey(gx, gy);
        const curTerrain = this.terrainAt(gx, gy);

        const findRoadOrderAtTile = (): RoadBuildOrder | null => {
          for (const rb of this.roadBuilds.values()) {
            if (rb.gridX === gx && rb.gridY === gy) return rb;
          }
          return null;
        };

        if (cmd.action === 'delete') {
          const pendingOrder = findRoadOrderAtTile();
          if (pendingOrder && (pendingOrder.ownerUid === senderUid || player.isAdmin)) {
            this.roadBuilds.delete(pendingOrder.id);
            for (const u of Object.values(this.entities)) {
              if (u.entityType === 'unit' && u.buildRoadTargetId === pendingOrder.id) {
                u.buildRoadTargetId = null;
                u.targetX = null;
                u.targetY = null;
              }
            }
            return {
              ok: true,
              notice: 'გზის მშენებლობა გაუქმდა.',
            };
          }
          if (
            isPreBuiltRoadTile(
              gx,
              gy,
              w,
              h,
              this.mapSeed,
              this.parameters.mapGeneration,
              this.regionId,
              this.sectorId,
            )
          ) {
            return {
              ok: false,
              error: 'საწყისი გზის წაშლა შეუძლებელია — შეგიძლიათ მხოლოდ გააუმჯობესოთ.',
            };
          }
          if (!isRoadTerrain(curTerrain) || !this.terrainOverrides[key]) {
            return { ok: false, error: 'ამ უჯრაზე მოთამაშის დაგებული გზა არ არის.' };
          }
          delete this.terrainOverrides[key];
          this.pathFlowCache.clear();
          return {
            ok: true,
            notice: 'გზა დაშლილია (რესურსების დაბრუნების გარეშე).',
          };
        }

        // build_or_upgrade
        if (this.findBlockingBuilding(gx, gy)) {
          return { ok: false, error: 'შენობაზე გზის დაგება შეუძლებელია.' };
        }

        const collectWorkers = (): EntityInstance[] => {
          const assigned: EntityInstance[] = [];
          for (const wid of cmd.workerIds ?? []) {
            const unit = this.entities[wid];
            if (
              unit &&
              unit.entityType === 'unit' &&
              unit.ownerUid === senderUid &&
              unit.hp > 0 &&
              this.parameters.units[unit.moduleId]?.canBuild
            ) {
              assigned.push(unit);
            }
          }
          if (assigned.length === 0) {
            let bestWorker: EntityInstance | null = null;
            let bestDist = Infinity;
            for (const ent of Object.values(this.entities)) {
              if (
                ent.entityType !== 'unit' ||
                ent.ownerUid !== senderUid ||
                ent.hp <= 0 ||
                !this.parameters.units[ent.moduleId]?.canBuild
              ) {
                continue;
              }
              const busyPenalty =
                ent.buildTargetId ||
                ent.buildBridgeTargetId ||
                ent.buildRoadTargetId ||
                ent.gatherTile
                  ? 18
                  : 0;
              const d = Math.hypot(ent.x - gx, ent.y - gy) + busyPenalty;
              if (d < bestDist) {
                bestDist = d;
                bestWorker = ent;
              }
            }
            if (bestWorker) assigned.push(bestWorker);
          }
          return assigned;
        };

        const existingOrder = findRoadOrderAtTile();
        if (existingOrder) {
          if (existingOrder.ownerUid !== senderUid) {
            return { ok: false, error: 'ამ უჯრაზე გზა უკვე შენდება.' };
          }
          const helpers = collectWorkers();
          if (helpers.length === 0) {
            return { ok: false, error: 'გზის დასაგებად საჭიროა მინიმუმ ერთი გლეხი.' };
          }
          for (const worker of helpers) {
            this.clearUnitOrders(worker);
            worker.buildRoadTargetId = existingOrder.id;
          }
          return {
            ok: true,
            notice: `${helpers.length} გლეხი გაიგზავნა გზის დასასრულებლად.`,
          };
        }

        let nextRoad: 'road_dirt' | 'road_cobble' | 'road_royal' | null = null;
        if (curTerrain === 'plain' || curTerrain === 'hill') {
          nextRoad = 'road_dirt';
        } else if (curTerrain === 'road_dirt') {
          nextRoad = 'road_cobble';
        } else if (curTerrain === 'road_cobble') {
          nextRoad = 'road_royal';
        } else if (curTerrain === 'road_royal') {
          return { ok: false, error: 'გზა უკვე მაქსიმალურ (სამეფო) დონეზეა.' };
        } else {
          return {
            ok: false,
            error: 'ამ რელიეფზე გზის დაგება ან გაუმჯობესება შეუძლებელია.',
          };
        }

        const assignedWorkers = collectWorkers();
        if (assignedWorkers.length === 0) {
          return { ok: false, error: 'გზის დასაგებად საჭიროა მინიმუმ ერთი გლეხი.' };
        }

        const roadCfg = getRoadBuildConfig(this.parameters, nextRoad);
        if (!canAfford(player.resources, roadCfg.cost)) {
          return { ok: false, error: 'არასაკმარისი რესურსები გზისთვის.' };
        }
        player.resources = subtractResources(player.resources, roadCfg.cost);

        const order: RoadBuildOrder = {
          id: genId('road'),
          ownerUid: senderUid,
          gridX: gx,
          gridY: gy,
          targetTerrain: nextRoad,
          progress: 0,
        };
        this.roadBuilds.set(order.id, order);

        for (const worker of assignedWorkers) {
          this.clearUnitOrders(worker);
          worker.buildRoadTargetId = order.id;
        }

        return {
          ok: true,
          notice: `დაიწყო მშენებლობა: ${this.parameters.terrain[nextRoad]?.name ?? nextRoad} (${roadCfg.buildTimeSec} წმ)`,
        };
      }

      case 'command:build_bridge': {
        const w = this.parameters.general.mapWidth;
        const h = this.parameters.general.mapHeight;
        const material = cmd.material === 'stone' ? 'stone' : 'wood';

        if (material === 'stone' && !hasStoneBridgeTech(player.researchedTechs)) {
          return {
            ok: false,
            error: 'ქვის ხიდის ასაშენებლად ჯერ აკადემიაში გამოიგონე „ქვის ხიდების არქიტექტურა“.',
          };
        }

        const plan = planBridgeBlueprint({
          bankAX: Math.round(cmd.bankAX),
          bankAY: Math.round(cmd.bankAY),
          targetX: Math.round(cmd.bankBX),
          targetY: Math.round(cmd.bankBY),
          material,
          ownerUid: senderUid,
          mapW: w,
          mapH: h,
          getTerrainAt: (gx, gy) => this.terrainAt(gx, gy),
          existingBridges: Array.from(this.bridges.values()),
          isBlockedByBuilding: (gx, gy) => Boolean(this.findBlockingBuilding(gx, gy)),
        });

        if (!plan.valid || !plan.preview) {
          return {
            ok: false,
            error: plan.reason || 'ამ ადგილას ხიდის აშენება შეუძლებელია.',
          };
        }

        if (!canAfford(player.resources, plan.cost)) {
          return {
            ok: false,
            error: 'არასაკმარისი რესურსები ამ სიგრძის ხიდისთვის.',
          };
        }

        player.resources = subtractResources(player.resources, plan.cost);

        const maxHp = computeBridgeMaxHp(plan.sectionCount, material, 1);
        const bridge: BridgeStructure = {
          ...plan.preview,
          id: genId('bridge'),
          ownerUid: senderUid,
          material,
          widthTier: 1,
          completed: false,
          buildProgress: 0,
          hp: Math.max(15, Math.round(maxHp * 0.15)),
          maxHp,
          isPreBuilt: false,
        };

        this.bridges.set(bridge.id, bridge);
        this.rebuildBridgeIndex();
        this.pathFlowCache.clear();

        // Assign requested workers, or auto-pick nearest idle worker of this player
        const assigned: EntityInstance[] = [];
        for (const wid of cmd.workerIds ?? []) {
          const unit = this.entities[wid];
          if (
            unit &&
            unit.entityType === 'unit' &&
            unit.ownerUid === senderUid &&
            this.parameters.units[unit.moduleId]?.canBuild
          ) {
            assigned.push(unit);
          }
        }
        if (assigned.length === 0) {
          let bestWorker: EntityInstance | null = null;
          let bestDist = Infinity;
          for (const ent of Object.values(this.entities)) {
            if (
              ent.entityType !== 'unit' ||
              ent.ownerUid !== senderUid ||
              ent.hp <= 0 ||
              !this.parameters.units[ent.moduleId]?.canBuild
            ) {
              continue;
            }
            const busyPenalty =
              ent.buildTargetId || ent.buildBridgeTargetId || ent.gatherTile ? 18 : 0;
            const d = Math.hypot(ent.x - bridge.bankA.x, ent.y - bridge.bankA.y) + busyPenalty;
            if (d < bestDist) {
              bestDist = d;
              bestWorker = ent;
            }
          }
          if (bestWorker) assigned.push(bestWorker);
        }

        for (const worker of assigned) {
          this.clearUnitOrders(worker);
          worker.buildBridgeTargetId = bridge.id;
        }

        return {
          ok: true,
          notice: `${material === 'stone' ? 'ქვის' : 'ხის'} ხიდის მშენებლობა დაიწყო (${bridge.sectionCount} სექცია) — გლეხები ააშენებენ ნაპირიდან.`,
        };
      }

      case 'command:assign_bridge_builder': {
        const bridge = this.bridges.get(cmd.bridgeId);
        if (!bridge) {
          return { ok: false, error: 'ხიდი ვერ მოიძებნა.' };
        }
        if (bridge.completed) {
          return { ok: false, error: 'ეს ხიდი უკვე აშენებულია.' };
        }
        let assigned = 0;
        for (const wid of cmd.workerIds ?? []) {
          const unit = this.entities[wid];
          if (
            unit &&
            unit.entityType === 'unit' &&
            unit.ownerUid === senderUid &&
            this.parameters.units[unit.moduleId]?.canBuild
          ) {
            this.clearUnitOrders(unit);
            unit.buildBridgeTargetId = bridge.id;
            assigned++;
          }
        }
        return assigned > 0
          ? { ok: true, notice: `${assigned} გლეხი გაიგზავნა ხიდის მშენებლობაზე.` }
          : { ok: false, error: 'აირჩიეთ გლეხი ხიდის ასაშენებლად.' };
      }

      case 'command:upgrade_bridge': {
        const bridge = this.bridges.get(cmd.bridgeId);
        if (!bridge) {
          return { ok: false, error: 'ხიდი ვერ მოიძებნა.' };
        }
        if (!bridge.completed) {
          return { ok: false, error: 'ჯერ დაასრულეთ ხიდის მშენებლობა.' };
        }

        if (cmd.upgradeKind === 'widen') {
          const plan = planBridgeWiden({
            bridge,
            mapW: this.parameters.general.mapWidth,
            mapH: this.parameters.general.mapHeight,
            getTerrainAt: (gx, gy) => this.terrainAt(gx, gy),
            existingBridges: Array.from(this.bridges.values()),
            isBlockedByBuilding: (gx, gy) => Boolean(this.findBlockingBuilding(gx, gy)),
          });
          if (!plan.ok || !plan.nextWidthTier || !plan.deckTiles) {
            return { ok: false, error: plan.error || 'ხიდის გაფართოება შეუძლებელია.' };
          }
          const cost = computeBridgeWidenCost(bridge.sectionCount, bridge.material);
          if (!canAfford(player.resources, cost)) {
            return { ok: false, error: 'არასაკმარისი რესურსები ხიდის გასაფართოებლად.' };
          }
          player.resources = subtractResources(player.resources, cost);

          const prevRatio = bridge.hp / Math.max(1, bridge.maxHp);
          bridge.widthTier = plan.nextWidthTier;
          bridge.deckTiles = plan.deckTiles;
          bridge.portalTilesA = plan.portalTilesA ?? bridge.portalTilesA;
          bridge.portalTilesB = plan.portalTilesB ?? bridge.portalTilesB;
          bridge.maxHp = computeBridgeMaxHp(bridge.sectionCount, bridge.material, bridge.widthTier);
          bridge.hp = Math.max(1, Math.round(bridge.maxHp * prevRatio));

          for (const d of bridge.deckTiles) {
            const dk = tileKey(d.x, d.y);
            this.terrainOverrides[dk] = 'bridge';
            delete this.tileReserves[dk];
          }
          this.rebuildBridgeIndex();
          this.pathFlowCache.clear();

          const mid = bridge.deckTiles[Math.floor(bridge.deckTiles.length / 2)] ?? bridge.bankA;
          this.pushEffect({
            fromX: mid.x,
            fromY: mid.y,
            toX: mid.x,
            toY: mid.y,
            damage: 0,
            kind: 'upgrade',
            label: `ხიდი გაფართოვდა (${bridge.widthTier}/3 ზოლი)`,
          });
          return {
            ok: true,
            notice: `ხიდი გაფართოვდა (${bridge.widthTier}/3 ზოლი).`,
          };
        }

        // upgrade === 'stone'
        if (bridge.material === 'stone') {
          return { ok: false, error: 'ეს ხიდი უკვე ქვის თაღოვანია.' };
        }
        if (!hasStoneBridgeTech(player.researchedTechs)) {
          return {
            ok: false,
            error: 'ქვის ხიდზე გადასაყვანად ჯერ აკადემიაში გამოიგონე „ქვის ხიდების არქიტექტურა“.',
          };
        }
        const cost = computeBridgeStoneUpgradeCost(bridge.sectionCount, bridge.widthTier);
        if (!canAfford(player.resources, cost)) {
          return { ok: false, error: 'არასაკმარისი რესურსები ქვის ხიდად გადასაკეთებლად.' };
        }
        player.resources = subtractResources(player.resources, cost);

        bridge.material = 'stone';
        bridge.maxHp = computeBridgeMaxHp(bridge.sectionCount, 'stone', bridge.widthTier);
        bridge.hp = bridge.maxHp;

        const mid = bridge.deckTiles[Math.floor(bridge.deckTiles.length / 2)] ?? bridge.bankA;
        this.pushEffect({
          fromX: mid.x,
          fromY: mid.y,
          toX: mid.x,
          toY: mid.y,
          damage: 0,
          kind: 'upgrade',
          label: 'ქვის თაღოვანი ხიდი',
        });
        return {
          ok: true,
          notice: 'ხიდი გადაკეთდა გამძლე ქვის თაღოვან ხიდად!',
        };
      }

      case 'command:demolish_bridge': {
        const bridge = this.bridges.get(cmd.bridgeId);
        if (!bridge) {
          return { ok: false, error: 'ხიდი ვერ მოიძებნა.' };
        }

        const deckKeySet = new Set(bridge.deckTiles.map((d) => tileKey(d.x, d.y)));
        for (const d of bridge.deckTiles) {
          const dk = tileKey(d.x, d.y);
          this.terrainOverrides[dk] = 'river';
          delete this.tileReserves[dk];
        }

        const portals = [...bridge.portalTilesA, ...bridge.portalTilesB];
        for (const ent of Object.values(this.entities)) {
          if (ent.entityType !== 'unit') continue;
          if (ent.buildBridgeTargetId === bridge.id) {
            ent.buildBridgeTargetId = null;
          }
          if (deckKeySet.has(tileKey(Math.round(ent.x), Math.round(ent.y)))) {
            // Relocate stranded units safely onto nearest dry riverbank portal
            let bestPortal = portals[0] ?? bridge.bankA;
            let bestDist = Infinity;
            for (const p of portals) {
              const d = Math.hypot(ent.x - p.x, ent.y - p.y);
              if (d < bestDist) {
                bestDist = d;
                bestPortal = p;
              }
            }
            const safe = this.findNearestPassableTile(bestPortal.x, bestPortal.y);
            ent.x = safe.x;
            ent.y = safe.y;
            ent.targetX = null;
            ent.targetY = null;
          }
        }

        const mid = bridge.deckTiles[Math.floor(bridge.deckTiles.length / 2)] ?? bridge.bankA;
        this.bridges.delete(bridge.id);
        this.rebuildBridgeIndex();
        this.pathFlowCache.clear();

        this.pushEffect({
          fromX: mid.x,
          fromY: mid.y,
          toX: mid.x,
          toY: mid.y,
          damage: 0,
          kind: 'melee',
          label: 'ხიდი დაინგრა',
        });
        return {
          ok: true,
          notice: 'ხიდი დანგრეულია — მდინარის კალაპოტი აღდგა.',
        };
      }

      case 'command:stop': {
        let stopped = 0;
        for (const id of cmd.unitIds) {
          const unit = this.entities[id];
          if (!unit || unit.entityType !== 'unit' || unit.ownerUid !== senderUid) {
            continue;
          }
          this.clearUnitOrders(unit);
          unit.stanceAnchor = { x: unit.x, y: unit.y };
          stopped++;
        }
        return stopped > 0 ? { ok: true } : { ok: false, error: 'აირჩიეთ იუნიტი.' };
      }

      case 'command:set_stance': {
        let updated = 0;
        for (const id of cmd.unitIds) {
          const unit = this.entities[id];
          if (!unit || unit.entityType !== 'unit' || unit.ownerUid !== senderUid) {
            continue;
          }
          unit.stance = cmd.stance;
          unit.stanceAnchor = { x: unit.x, y: unit.y };
          unit.patrolRoute = null;
          if (cmd.stance === 'stand_ground' || cmd.stance === 'self_defense') {
            unit.targetX = null;
            unit.targetY = null;
            if (!unit.hasExplicitAttackOrder) {
              unit.targetEntityId = null;
            }
          }
          updated++;
        }
        return updated > 0
          ? {
              ok: true,
              notice: `საბრძოლო რეჟიმი: ${UNIT_STANCE_LABELS[cmd.stance] ?? cmd.stance}`,
            }
          : { ok: false, error: 'აირჩიეთ იუნიტი საბრძოლო რეჟიმის შესაცვლელად.' };
      }

      case 'command:patrol': {
        const tx = clamp(cmd.targetX, 0.2, this.parameters.general.mapWidth - 1.2);
        const ty = clamp(cmd.targetY, 0.2, this.parameters.general.mapHeight - 1.2);
        const validUnits = cmd.unitIds
          .map((id) => this.entities[id])
          .filter(
            (u): u is EntityInstance =>
              Boolean(u && u.entityType === 'unit' && u.ownerUid === senderUid),
          );
        const cols = Math.max(1, Math.ceil(Math.sqrt(validUnits.length)));
        const formationStep = Math.max(0.56, (this.parameters.general.unitMinSpacing ?? 0.42) * 1.3);
        validUnits.forEach((unit, idx) => {
          this.clearUnitOrders(unit);
          const col = idx % cols;
          const row = Math.floor(idx / cols);
          const ox = validUnits.length > 1 ? (col - (cols - 1) / 2) * formationStep : 0;
          const oy =
            validUnits.length > 1
              ? (row - Math.floor((validUnits.length - 1) / cols) / 2) * formationStep
              : 0;
          const fromPt = this.resolvePassablePatrolPoint(unit.x, unit.y, tx, ty, unit.id);
          let toPt = this.resolvePassablePatrolPoint(tx + ox, ty + oy, unit.x, unit.y, unit.id);
          if (Math.hypot(toPt.x - fromPt.x, toPt.y - fromPt.y) < 0.85) {
            const dx = tx - fromPt.x;
            const dy = ty - fromPt.y;
            const dLen = Math.hypot(dx, dy);
            const ux = dLen > 0.05 ? dx / dLen : 1;
            const uy = dLen > 0.05 ? dy / dLen : 0;
            toPt = this.resolvePassablePatrolPoint(
              fromPt.x + ux * 1.5,
              fromPt.y + uy * 1.5,
              fromPt.x,
              fromPt.y,
              unit.id,
            );
          }
          unit.stance = 'patrol';
          unit.stanceAnchor = { x: fromPt.x, y: fromPt.y };
          unit.patrolRoute = {
            fromX: fromPt.x,
            fromY: fromPt.y,
            toX: toPt.x,
            toY: toPt.y,
            headingToStart: false,
          };
          this.patrolStallState.set(unit.id, {
            lastX: unit.x,
            lastY: unit.y,
            stuckSec: 0,
          });
        });
        return validUnits.length > 0
          ? { ok: true, notice: 'პატრულირების მარშრუტი დაინიშნა.' }
          : { ok: false, error: 'აირჩიეთ იუნიტი პატრულირებისთვის.' };
      }

      case 'command:attack': {
        const target = this.entities[cmd.targetEntityId];
        if (!target) {
          return { ok: false, error: 'სამიზნე აღარ არსებობს.' };
        }
        if (target.ownerUid === senderUid) {
          return { ok: false, error: 'საკუთარ ობიექტზე შეტევა შეუძლებელია.' };
        }
        const rel = resolveDiplomaticRelation(target, senderUid, this.players);
        if (rel === 'ally') {
          return { ok: false, error: 'მოკავშირეზე შეტევა შეუძლებელია.' };
        }
        let ordered = 0;
        for (const id of cmd.unitIds) {
          const unit = this.entities[id];
          if (!unit || unit.entityType !== 'unit' || unit.ownerUid !== senderUid) {
            continue;
          }
          this.clearUnitOrders(unit);
          unit.targetEntityId = target.id;
          unit.hasExplicitAttackOrder = true;
          ordered++;
        }
        return ordered > 0
          ? { ok: true }
          : { ok: false, error: 'აირჩიეთ იუნიტები შეტევისთვის.' };
      }

      case 'command:gather': {
        const gx = Math.round(clamp(cmd.tileX, 0, this.parameters.general.mapWidth - 1));
        const gy = Math.round(clamp(cmd.tileY, 0, this.parameters.general.mapHeight - 1));
        const terrain = this.terrainAt(gx, gy);
        if (isOreDepositTerrain(terrain)) {
          const tName = this.parameters.terrain[terrain]?.name ?? 'მადანი';
          return {
            ok: false,
            error: `${tName} მოიპოვება მხოლოდ შესაბამისი შახტით — ააშენე მაღარო ზედ.`,
          };
        }
        const terrainInfo = this.parameters.terrain[terrain];
        const resId = terrainInfo?.gatherResource;
        if (!resId || (resId !== 'wood' && resId !== 'stone' && resId !== 'food')) {
          return { ok: false, error: 'ამ უჯრაზე გლეხისთვის მოსაპოვებელი რესურსი არ არის.' };
        }

        let assigned = 0;
        for (const id of cmd.unitIds) {
          const unit = this.entities[id];
          const uParams = unit ? this.parameters.units[unit.moduleId] : undefined;
          if (
            !unit ||
            unit.entityType !== 'unit' ||
            unit.ownerUid !== senderUid ||
            !uParams?.canBuild
          ) {
            continue;
          }
          this.clearUnitOrders(unit);
          if (unit.carriedResource && unit.carriedResource !== resId) {
            unit.carriedResource = null;
            unit.carriedAmount = 0;
          }
          let gatherTarget = { x: gx, y: gy };
          if (
            (terrain === 'forest' || terrain === 'quarry') &&
            this.isImpassableAt(gx, gy) &&
            !this.hasPassableNeighbor(gx, gy)
          ) {
            const edgeTile = this.findNearestGatherTile(gx, gy, terrain, 14);
            if (edgeTile) {
              gatherTarget = edgeTile;
            }
          }
          unit.gatherTile = gatherTarget;
          const cap = this.getEffectiveCarryCapacity(senderUid, unit.moduleId);
          if ((unit.carriedAmount ?? 0) >= cap) {
            const dropoff = this.findNearestDropoff(senderUid, unit.x, unit.y);
            if (dropoff) {
              unit.dropoffTargetId = dropoff.id;
            }
          }
          assigned++;
        }
        return assigned > 0
          ? {
              ok: true,
              notice: `გლეხები გაიგზავნენ (${this.parameters.resources[resId].name}).`,
            }
          : { ok: false, error: 'რესურსის შესაგროვებლად აირჩიეთ გლეხი.' };
      }

      case 'command:gather_building': {
        const farm = this.entities[cmd.buildingEntityId];
        if (
          !farm ||
          farm.entityType !== 'building' ||
          farm.ownerUid !== senderUid ||
          !farm.completed ||
          farm.moduleId !== 'farm'
        ) {
          return { ok: false, error: 'აშენებული ფერმა ვერ მოიძებნა.' };
        }
        if (farm.reseeding) {
          return {
            ok: false,
            error: 'ყანა უკვე იზრდება — დაელოდეთ მოსავლის მომწიფებას.',
          };
        }

        let assigned = 0;
        let assignedSower = false;
        for (const id of cmd.unitIds) {
          const unit = this.entities[id];
          const uParams = unit ? this.parameters.units[unit.moduleId] : undefined;
          if (
            !unit ||
            unit.entityType !== 'unit' ||
            unit.ownerUid !== senderUid ||
            !uParams?.canBuild
          ) {
            continue;
          }
          this.clearUnitOrders(unit);
          if (unit.carriedResource && unit.carriedResource !== 'food') {
            unit.carriedResource = null;
            unit.carriedAmount = 0;
          }
          if (farm.farmDepleted) {
            if (!assignedSower && this.canWorkerStartSowingFarm(senderUid, farm, unit.id)) {
              unit.sowFarmTargetId = farm.id;
              unit.sowTimer = 0;
              unit.sowWoodPaid = false;
              assignedSower = true;
              assigned++;
            } else {
              const altFarm = this.findNearestActiveFarm(senderUid, unit.x, unit.y);
              if (altFarm) {
                unit.gatherFarmId = altFarm.id;
                assigned++;
              } else {
                unit.isWaitingForFarm = true;
                assigned++;
              }
            }
          } else {
            unit.gatherFarmId = farm.id;
            const cap = this.getEffectiveCarryCapacity(senderUid, unit.moduleId);
            if ((unit.carriedAmount ?? 0) >= cap) {
              const dropoff = this.findNearestDropoff(senderUid, unit.x, unit.y);
              if (dropoff) {
                unit.dropoffTargetId = dropoff.id;
              }
            }
            assigned++;
          }
        }
        if (assigned === 0) {
          return { ok: false, error: 'ფერმაზე სამუშაოდ აირჩიეთ გლეხი.' };
        }
        if (farm.farmDepleted) {
          if (assignedSower) {
            return { ok: true, notice: 'გლეხი გაიგზავნა გამოფიტული ფერმის დასათესად.' };
          }
          const woodCost = Math.max(0, this.parameters.mapGeneration.farmEconomy.reseedWoodCost || 0);
          return {
            ok: true,
            notice:
              (player.resources.wood ?? 0) < woodCost
                ? `დასათესად საჭიროა ${woodCost} ხე — გლეხები ეძებენ სხვა ფერმას ან ელოდებიან.`
                : 'ფერმა უკვე ითესება — დანარჩენი გლეხები გადამისამართდნენ.',
          };
        }
        return {
          ok: true,
          notice: `გლეხები გაიგზავნენ ფერმაზე (${this.parameters.resources.food.name}).`,
        };
      }

      case 'command:reseed_farm': {
        const farm = this.entities[cmd.buildingEntityId];
        if (
          !farm ||
          farm.entityType !== 'building' ||
          farm.ownerUid !== senderUid ||
          !farm.completed ||
          farm.moduleId !== 'farm'
        ) {
          return { ok: false, error: 'საკუთარი ფერმა ვერ მოიძებნა.' };
        }
        const econ = this.parameters.mapGeneration.farmEconomy;
        const woodCost = Math.max(0, econ.reseedWoodCost || 0);

        // Already growing or being actively sown -> do not double charge
        if (farm.reseeding) {
          return { ok: false, error: 'ყანა უკვე იზრდება.' };
        }
        if (farm.sowing) {
          return { ok: false, error: 'გლეხი უკვე თესავს ამ ფერმას.' };
        }

        // Mutual exclusion: block if another operation is running on this building
        if (farm.upgrading) {
          return {
            ok: false,
            error: 'შენობა დაკავებულია: მიმდინარეობს შენობის განვითარება.',
          };
        }
        if (farm.researching) {
          return {
            ok: false,
            error: 'შენობა დაკავებულია: მიმდინარეობს გამოგონების კვლევა.',
          };
        }
        if (farm.trainingQueue.length > 0) {
          return {
            ok: false,
            error: 'შენობა დაკავებულია: მიმდინარეობს იუნიტის წვრთნა.',
          };
        }

        const maxFood = this.getFarmMaxFood(farm);
        const curFood = farm.farmFoodRemaining ?? maxFood;
        if (!farm.farmDepleted && curFood >= maxFood) {
          return { ok: false, error: 'ფერმას მოსავლის მარაგი სრული აქვს.' };
        }
        if ((player.resources.wood ?? 0) < woodCost) {
          return {
            ok: false,
            error: `ხელახლა დათესვისთვის საჭიროა ${woodCost} ხე.`,
          };
        }
        // Release any worker still walking to sow this farm (no wood paid yet) so wood is never double-charged
        for (const u of Object.values(this.entities)) {
          if (u.entityType === 'unit' && u.sowFarmTargetId === farm.id) {
            this.releaseWorkerSowAssignment(u, true);
            const altFarm = this.findNearestActiveFarm(u.ownerUid, u.x, u.y);
            if (altFarm) {
              u.gatherFarmId = altFarm.id;
              u.isWaitingForFarm = false;
            } else {
              u.isWaitingForFarm = true;
            }
          }
        }
        player.resources.wood = Math.max(0, (player.resources.wood ?? 0) - woodCost);
        const dur = Math.max(0.5, econ.reseedTimeSec || 4);
        farm.farmFoodMax = maxFood;
        farm.reseeding = { remainingSec: dur, totalSec: dur };
        return {
          ok: true,
          notice: `დაიწყო ფერმის ხელახლა დათესვა (-${woodCost} ხე).`,
        };
      }

      case 'command:build': {
        let gx = Math.round(clamp(cmd.gridX, 0, this.parameters.general.mapWidth - 1));
        let gy = Math.round(clamp(cmd.gridY, 0, this.parameters.general.mapHeight - 1));

        // 1. Validate multi-tile building footprint terrain & occupancy (auto-snaps & resolves unified 'mine' onto 4-tile ore deposit)
        const placement = this.validateBuildingPlacement(gx, gy, cmd.buildingModuleId);
        if (!placement.ok) {
          return {
            ok: false,
            error: placement.error ?? 'ამ ადგილას მშენებლობა შეუძლებელია.',
          };
        }

        const resolvedBuildingId =
          placement.resolvedModuleId ??
          (cmd.buildingModuleId === UNIFIED_MINE_BUILD_ID ? 'coal_mine' : cmd.buildingModuleId);
        if (typeof placement.snappedGx === 'number' && typeof placement.snappedGy === 'number') {
          gx = placement.snappedGx;
          gy = placement.snappedGy;
        }

        const bMod = EntityRegistry.getBuilding(resolvedBuildingId);
        if (!bMod) {
          return { ok: false, error: 'უცნობი შენობის მოდული.' };
        }
        const bParams = bMod.getParams(this.parameters);

        // 2. Check selected workers
        const workers = cmd.workerIds
          .map((id) => this.entities[id])
          .filter(
            (u): u is EntityInstance =>
              Boolean(
                u &&
                  u.entityType === 'unit' &&
                  u.ownerUid === senderUid &&
                  this.parameters.units[u.moduleId]?.canBuild,
              ),
          );
        if (workers.length === 0) {
          return { ok: false, error: 'მშენებლობისთვის აირჩიეთ მინიმუმ ერთი გლეხი.' };
        }

        // 3. Check Cossacks prerequisites & max limits via Limits Dispatcher
        const limitCheck = checkLimitsAndUnlocks({
          ownerUid: senderUid,
          moduleId: resolvedBuildingId,
          entityType: 'building',
          allEntities: this.entities,
          params: this.parameters,
          researchedTechs: player.researchedTechs,
        });
        if (!limitCheck.allowed) {
          return { ok: false, error: limitCheck.reason ?? 'მშენებლობა შეზღუდულია.' };
        }

        // 4. Calculate dynamic cost via Cost Dispatcher
        const costResult = calculateCost({
          moduleId: resolvedBuildingId,
          entityType: 'building',
          existingSameTypeCount: limitCheck.currentCount,
          params: this.parameters,
        });
        if (!canAfford(player.resources, costResult.cost)) {
          return { ok: false, error: 'არასაკმარისი რესურსები მშენებლობისთვის.' };
        }

        // 5. Deduct resources & spawn building foundation
        player.resources = subtractResources(player.resources, costResult.cost);
        const buildingId = genId('bld');
        const fullMaxHp = this.computeBuildingMaxHp(resolvedBuildingId, 1, senderUid);
        const isFarm = resolvedBuildingId === 'farm';
        const initialFarmFood = getFarmMaxFoodReserve(1, this.parameters);
        this.entities[buildingId] = {
          id: buildingId,
          moduleId: resolvedBuildingId,
          entityType: 'building',
          ownerUid: senderUid,
          ownerName: player.displayName,
          faction: 'player',
          regionalStyle: player.regionalStyle,
          color: player.color,
          x: gx,
          y: gy,
          hp: Math.max(20, Math.round(fullMaxHp * 0.15)),
          maxHp: fullMaxHp,
          level: 1,
          completed: false,
          buildProgress: 0.05,
          upgrading: null,
          researching: null,
          farmFoodMax: isFarm ? initialFarmFood : undefined,
          farmFoodRemaining: isFarm ? initialFarmFood : undefined,
          farmDepleted: isFarm ? false : undefined,
          gateOpen: bParams.isGate ? false : undefined,
          reseeding: null,
          attackCooldown: 0,
          productionTimer: 0,
          gatherTimer: 0,
          trainingQueue: [],
        };

        // 5b. Immediately relocate any units standing inside the new building's tight walls
        const newBuilding = this.entities[buildingId];
        for (const u of Object.values(this.entities)) {
          if (u.entityType === 'unit') {
            this.pushUnitOutsideBuilding(u, newBuilding, 0.2);
          }
        }

        // 6. Send selected workers to construct from exterior perimeter (never interior center)
        for (const w of workers) {
          this.clearUnitOrders(w);
          w.buildTargetId = buildingId;
        }

        return {
          ok: true,
          notice: `დაიწყო მშენებლობა: ${bParams.shortName}`,
        };
      }

      case 'command:toggle_gate': {
        const building = this.entities[cmd.buildingEntityId];
        if (
          !building ||
          building.entityType !== 'building' ||
          building.ownerUid !== senderUid
        ) {
          return { ok: false, error: 'საკუთარი კარიბჭე ვერ მოიძებნა.' };
        }
        const bParams = this.parameters.buildings[building.moduleId];
        if (!bParams?.isGate) {
          return { ok: false, error: 'ეს ნაგებობა კარიბჭე არ არის.' };
        }
        if (!building.completed) {
          return { ok: false, error: 'ჯერ დაასრულეთ კარიბჭის მშენებლობა.' };
        }
        building.gateOpen = !Boolean(building.gateOpen);
        if (!building.gateOpen) {
          for (const u of Object.values(this.entities)) {
            if (u.entityType === 'unit' && u.hp > 0) {
              this.pushUnitOutsideBuilding(u, building, 0.22);
            }
          }
        }
        return {
          ok: true,
          notice: building.gateOpen ? 'კარიბჭე გაიღო.' : 'კარიბჭე დაიკეტა.',
        };
      }

      case 'command:assign_builder': {
        const building = this.entities[cmd.buildingEntityId];
        if (
          !building ||
          building.entityType !== 'building' ||
          building.ownerUid !== senderUid ||
          building.completed
        ) {
          return { ok: false, error: 'მშენებარე შენობა ვერ მოიძებნა.' };
        }
        let assigned = 0;
        for (const id of cmd.workerIds) {
          const w = this.entities[id];
          if (
            w &&
            w.entityType === 'unit' &&
            w.ownerUid === senderUid &&
            this.parameters.units[w.moduleId]?.canBuild
          ) {
            this.clearUnitOrders(w);
            w.buildTargetId = building.id;
            assigned++;
          }
        }
        return assigned > 0
          ? { ok: true }
          : { ok: false, error: 'აირჩიეთ გლეხები მშენებლობაზე დასამატებლად.' };
      }

      case 'command:repair': {
        const building = this.entities[cmd.buildingEntityId];
        if (
          !building ||
          building.entityType !== 'building' ||
          building.ownerUid !== senderUid ||
          !building.completed ||
          building.hp >= building.maxHp
        ) {
          return { ok: false, error: 'შესაკეთებელი შენობა ვერ მოიძებნა.' };
        }
        let assigned = 0;
        for (const id of cmd.workerIds) {
          const w = this.entities[id];
          if (
            w &&
            w.entityType === 'unit' &&
            w.ownerUid === senderUid &&
            this.parameters.units[w.moduleId]?.canBuild
          ) {
            this.clearUnitOrders(w);
            w.repairTargetId = building.id;
            assigned++;
          }
        }
        return assigned > 0
          ? {
              ok: true,
              notice: `გლეხები გაიგზავნენ შესაკეთებლად (${this.parameters.buildings[building.moduleId]?.shortName ?? building.moduleId}).`,
            }
          : { ok: false, error: 'შეკეთებისთვის აირჩიეთ გლეხი.' };
      }

      case 'command:return_cargo': {
        let assigned = 0;
        for (const id of cmd.workerIds) {
          const w = this.entities[id];
          if (
            !w ||
            w.entityType !== 'unit' ||
            w.ownerUid !== senderUid ||
            !this.parameters.units[w.moduleId]?.canBuild ||
            !w.carriedResource ||
            (w.carriedAmount ?? 0) <= 0
          ) {
            continue;
          }
          let dropoff: EntityInstance | null = null;
          if (cmd.dropoffEntityId) {
            const candidate = this.entities[cmd.dropoffEntityId];
            if (
              candidate &&
              candidate.entityType === 'building' &&
              candidate.ownerUid === senderUid &&
              candidate.completed &&
              this.parameters.buildings[candidate.moduleId]?.isDropoff
            ) {
              dropoff = candidate;
            }
          }
          if (!dropoff) {
            dropoff = this.findNearestDropoff(senderUid, w.x, w.y);
          }
          if (!dropoff) {
            return {
              ok: false,
              error: 'ჩასაბარებლად ააშენეთ დარბაზი ან საწყობი.',
            };
          }
          w.targetX = null;
          w.targetY = null;
          w.targetEntityId = null;
          w.buildTargetId = null;
          w.repairTargetId = null;
          w.dropoffTargetId = dropoff.id;
          assigned++;
        }
        return assigned > 0
          ? { ok: true, notice: 'გლეხებს მიაქვთ ტვირთი ჩასაბარებლად.' }
          : { ok: false, error: 'არჩეულ გლეხებს ტვირთი არ აქვთ.' };
      }

      case 'command:train': {
        const building = this.entities[cmd.buildingEntityId];
        if (
          !building ||
          building.entityType !== 'building' ||
          building.ownerUid !== senderUid ||
          !building.completed
        ) {
          return { ok: false, error: 'დასრულებული შენობა ვერ მოიძებნა.' };
        }

        const bParams = this.parameters.buildings[building.moduleId];
        if (!bParams?.trainsUnits.includes(cmd.unitModuleId)) {
          return { ok: false, error: 'ეს შენობა ამ იუნიტს არ წვრთნის.' };
        }

        const uMod = EntityRegistry.getUnit(cmd.unitModuleId);
        if (!uMod) {
          return { ok: false, error: 'უცნობი იუნიტის მოდული.' };
        }
        const uParams = uMod.getParams(this.parameters);

        const reqLvl = Math.max(1, uParams.requiredBuildingLevel ?? 1);
        if ((building.level || 1) < reqLvl) {
          return {
            ok: false,
            error: `ამ იუნიტისთვის საჭიროა შენობის დონე ${reqLvl} (ამჟამად დონე ${building.level || 1}).`,
          };
        }

        // Mutual exclusion: block if building is upgrading, researching, reseeding, or training a different unit type
        if (building.upgrading) {
          return {
            ok: false,
            error: 'შენობა დაკავებულია: მიმდინარეობს შენობის განვითარება.',
          };
        }
        if (building.researching) {
          return {
            ok: false,
            error: 'შენობა დაკავებულია: მიმდინარეობს გამოგონების კვლევა.',
          };
        }
        if (building.reseeding) {
          return {
            ok: false,
            error: 'შენობა დაკავებულია: მიმდინარეობს ფერმის დათესვა.',
          };
        }
        if (
          building.trainingQueue.length > 0 &&
          building.trainingQueue[0].unitModuleId !== cmd.unitModuleId
        ) {
          const activeUnitId = building.trainingQueue[0].unitModuleId;
          const activeUnitName =
            this.parameters.units[activeUnitId]?.name ?? activeUnitId;
          return {
            ok: false,
            error: `შენობა დაკავებულია: მიმდინარეობს ${activeUnitName}-ის წვრთნა.`,
          };
        }

        const requestedCount = Math.min(
          5,
          Math.max(1, Math.floor(cmd.count ?? 1)),
        );

        let queuedNow = 0;
        let lastFailReason: string | null = null;
        let singleGenderLabel = '';

        const trainSpeedPct = getBuildingLevelEffectTotal(
          bParams,
          building.level || 1,
          'train_speed_percent',
          this.parameters.modifiers,
        );
        const effectiveTrainSec = Math.max(
          0.5,
          Number((uParams.trainTimeSec / (1 + Math.max(0, trainSpeedPct) / 100)).toFixed(2)),
        );

        for (let i = 0; i < requestedCount; i++) {
          const limitCheck = checkLimitsAndUnlocks({
            ownerUid: senderUid,
            moduleId: cmd.unitModuleId,
            entityType: 'unit',
            allEntities: this.entities,
            params: this.parameters,
            researchedTechs: player.researchedTechs,
          });
          if (!limitCheck.allowed) {
            lastFailReason = limitCheck.reason ?? 'ლიმიტი ამოწურულია.';
            break;
          }

          const costRes = calculateCost({
            moduleId: cmd.unitModuleId,
            entityType: 'unit',
            existingSameTypeCount: limitCheck.currentCount,
            params: this.parameters,
          });
          if (!canAfford(player.resources, costRes.cost)) {
            lastFailReason = 'არასაკმარისი რესურსები იუნიტის გამოსაშვებად.';
            break;
          }

          player.resources = subtractResources(player.resources, costRes.cost);
          const chosenGender: WorkerGender | undefined = uMod.supportsGender
            ? cmd.gender ?? (Math.random() < 0.5 ? 'male' : 'female')
            : undefined;
          if (queuedNow === 0 && chosenGender) {
            singleGenderLabel = ` (${this.parameters.general.workerGenderLabels[chosenGender]})`;
          }

          building.trainingQueue.push({
            unitModuleId: cmd.unitModuleId,
            gender: chosenGender,
            remainingSec: effectiveTrainSec,
            totalSec: effectiveTrainSec,
          });
          queuedNow += 1;
        }

        if (queuedNow === 0) {
          return {
            ok: false,
            error: lastFailReason ?? 'არასაკმარისი რესურსები იუნიტის გამოსაშვებად.',
          };
        }

        return {
          ok: true,
          notice:
            queuedNow > 1
              ? `წვრთნის რიგშია: ${uParams.name} (×${queuedNow})`
              : `წვრთნის რიგშია: ${uParams.name}${singleGenderLabel}`,
        };
      }

      case 'command:upgrade_building': {
        const building = this.entities[cmd.buildingEntityId];
        if (
          !building ||
          building.entityType !== 'building' ||
          building.ownerUid !== senderUid ||
          !building.completed
        ) {
          return { ok: false, error: 'დასრულებული საკუთარი შენობა ვერ მოიძებნა.' };
        }
        const bParams = this.parameters.buildings[building.moduleId];
        if (!bParams) {
          return { ok: false, error: 'უცნობი შენობა.' };
        }
        const curLevel = Math.max(1, building.level || 1);
        const maxLevel = getBuildingMaxLevel(bParams);
        const cost = getBuildingUpgradeCost(bParams, curLevel);

        // Already upgrading -> do not cancel on left-click
        if (building.upgrading) {
          return { ok: false, error: 'შენობის განვითარება უკვე მიმდინარეობს.' };
        }

        if (curLevel >= maxLevel) {
          return { ok: false, error: 'შენობა უკვე მაქსიმალურ დონეზეა.' };
        }

        const nextUpgradeDef = getBuildingUpgradeLevelDef(
          bParams,
          curLevel + 1,
          this.parameters.modifiers,
        );
        if (nextUpgradeDef?.requirements && nextUpgradeDef.requirements.length > 0) {
          const prereq = checkPrerequisites({
            rules: nextUpgradeDef.requirements,
            ownerUid: senderUid,
            allEntities: this.entities,
            researchedTechs: player.researchedTechs,
            params: this.parameters,
          });
          if (!prereq.ok) {
            return {
              ok: false,
              error: `განვითარებისთვის საჭიროა: ${prereq.missingLabels.join(', ')}.`,
            };
          }
        }

        // Mutual exclusion: block if another operation is running on this building
        if (building.researching) {
          return {
            ok: false,
            error: 'შენობა დაკავებულია: მიმდინარეობს გამოგონების კვლევა.',
          };
        }
        if (building.trainingQueue.length > 0) {
          return {
            ok: false,
            error: 'შენობა დაკავებულია: მიმდინარეობს იუნიტის წვრთნა.',
          };
        }
        if (building.reseeding) {
          return {
            ok: false,
            error: 'შენობა დაკავებულია: მიმდინარეობს ფერმის დათესვა.',
          };
        }

        if (!canAfford(player.resources, cost)) {
          return { ok: false, error: 'არასაკმარისი რესურსები განვითარებისთვის.' };
        }
        player.resources = subtractResources(player.resources, cost);
        const durationSec = getBuildingUpgradeDuration(bParams, curLevel);
        building.upgrading = {
          targetLevel: curLevel + 1,
          remainingSec: durationSec,
          totalSec: durationSec,
        };
        return {
          ok: true,
          notice: `დაიწყო განვითარება: ${bParams.shortName} → დონე ${curLevel + 1}`,
        };
      }

      case 'command:research_tech': {
        const building = this.entities[cmd.buildingEntityId];
        if (
          !building ||
          building.entityType !== 'building' ||
          building.ownerUid !== senderUid ||
          !building.completed
        ) {
          return { ok: false, error: 'დასრულებული საკუთარი შენობა ვერ მოიძებნა.' };
        }
        const tech = this.parameters.technologies?.[cmd.techId];
        if (!tech) {
          return { ok: false, error: 'უცნობი გამოგონება.' };
        }
        if (tech.buildingModuleId !== building.moduleId) {
          return { ok: false, error: 'ეს გამოგონება სხვა შენობაში იკვლევა.' };
        }

        // Already researching this tech -> do not cancel on left-click
        if (building.researching?.techId === tech.id) {
          return { ok: false, error: 'ამ გამოგონების კვლევა უკვე მიმდინარეობს.' };
        }

        if ((building.level || 1) < tech.requiredBuildingLevel) {
          return {
            ok: false,
            error: `საჭიროა შენობის დონე ${tech.requiredBuildingLevel}.`,
          };
        }
        if (player.researchedTechs.includes(tech.id)) {
          return { ok: false, error: 'ეს გამოგონება უკვე გამოკვლეულია.' };
        }

        if (tech.requirements && tech.requirements.length > 0) {
          const prereq = checkPrerequisites({
            rules: tech.requirements,
            ownerUid: senderUid,
            allEntities: this.entities,
            researchedTechs: player.researchedTechs,
            params: this.parameters,
          });
          if (!prereq.ok) {
            return {
              ok: false,
              error: `კვლევისთვის საჭიროა: ${prereq.missingLabels.join(', ')}.`,
            };
          }
        }

        // Mutual exclusion: block if another operation is running on this building
        if (building.researching) {
          return { ok: false, error: 'ამ შენობაში უკვე მიმდინარეობს სხვა კვლევა.' };
        }
        if (building.upgrading) {
          return {
            ok: false,
            error: 'შენობა დაკავებულია: მიმდინარეობს შენობის განვითარება.',
          };
        }
        if (building.trainingQueue.length > 0) {
          return {
            ok: false,
            error: 'შენობა დაკავებულია: მიმდინარეობს იუნიტის წვრთნა.',
          };
        }
        if (building.reseeding) {
          return {
            ok: false,
            error: 'შენობა დაკავებულია: მიმდინარეობს ფერმის დათესვა.',
          };
        }

        const alreadyResearchingElsewhere = Object.values(this.entities).some(
          (e) =>
            e.ownerUid === senderUid &&
            e.entityType === 'building' &&
            e.researching?.techId === tech.id,
        );
        if (alreadyResearchingElsewhere) {
          return { ok: false, error: 'ეს გამოგონება უკვე კვლევის პროცესშია.' };
        }
        if (!canAfford(player.resources, tech.cost)) {
          return { ok: false, error: 'არასაკმარისი რესურსები გამოგონებისთვის.' };
        }
        player.resources = subtractResources(player.resources, tech.cost);
        building.researching = {
          techId: tech.id,
          remainingSec: Math.max(2, tech.researchTimeSec),
          totalSec: Math.max(2, tech.researchTimeSec),
        };
        return {
          ok: true,
          notice: `დაიწყო გამოგონება: ${tech.name}`,
        };
      }

      case 'command:cancel_building_action': {
        const building = this.entities[cmd.buildingEntityId];
        if (
          !building ||
          building.entityType !== 'building' ||
          building.ownerUid !== senderUid ||
          !building.completed
        ) {
          return { ok: false, error: 'დასრულებული საკუთარი შენობა ვერ მოიძებნა.' };
        }
        const bParams = this.parameters.buildings[building.moduleId];
        if (!bParams) {
          return { ok: false, error: 'უცნობი შენობა.' };
        }

        switch (cmd.action) {
          case 'upgrade': {
            if (!building.upgrading) {
              return { ok: false, error: 'განვითარება არ მიმდინარეობს.' };
            }
            const curLevel = Math.max(1, building.level || 1);
            const cost = getBuildingUpgradeCost(bParams, curLevel);
            building.upgrading = null;
            player.resources = addResources(player.resources, cost);
            return {
              ok: true,
              notice: `განვითარება გაუქმდა: ${bParams.shortName} (რესურსები დაბრუნდა).`,
            };
          }

          case 'research': {
            if (!building.researching) {
              return { ok: false, error: 'გამოგონების კვლევა არ მიმდინარეობს.' };
            }
            if (cmd.techId && building.researching.techId !== cmd.techId) {
              return { ok: false, error: 'ეს გამოგონება არ იკვლევა.' };
            }
            const tech = this.parameters.technologies?.[building.researching.techId];
            building.researching = null;
            if (tech) {
              player.resources = addResources(player.resources, tech.cost);
            }
            return {
              ok: true,
              notice: `კვლევა გაუქმდა: ${tech?.name ?? ''} (რესურსები დაბრუნდა).`,
            };
          }

          case 'reseed': {
            if (building.moduleId !== 'farm' || (!building.reseeding && !building.sowing)) {
              return { ok: false, error: 'ფერმის დათესვა არ მიმდინარეობს.' };
            }
            const woodCost = Math.max(
              0,
              this.parameters.mapGeneration.farmEconomy.reseedWoodCost || 0,
            );
            if (building.sowing) {
              const sower = this.entities[building.sowing.workerId];
              if (sower && sower.entityType === 'unit') {
                this.releaseWorkerSowAssignment(sower, true);
              } else {
                building.sowing = null;
                player.resources.wood = (player.resources.wood ?? 0) + woodCost;
              }
              return {
                ok: true,
                notice: `ფერმის დათესვა გაუქმდა (+${woodCost} ხე დაბრუნდა).`,
              };
            }
            building.reseeding = null;
            player.resources.wood = (player.resources.wood ?? 0) + woodCost;
            return {
              ok: true,
              notice: `ფერმის დათესვა გაუქმდა (+${woodCost} ხე დაბრუნდა).`,
            };
          }

          case 'train': {
            if (building.trainingQueue.length === 0) {
              return { ok: false, error: 'წვრთნის რიგი ცარიელია.' };
            }
            const cancelCount = Math.max(
              1,
              Math.min(5, Math.floor(cmd.count ?? 1)),
            );
            const targetUnitId =
              cmd.unitModuleId ?? building.trainingQueue[0].unitModuleId;
            let removedCount = 0;

            // Remove matching units from the back of the queue first so active training continues smoothly unless removed
            for (
              let i = building.trainingQueue.length - 1;
              i >= 0 && removedCount < cancelCount;
              i--
            ) {
              if (building.trainingQueue[i].unitModuleId !== targetUnitId) {
                continue;
              }
              const [removedItem] = building.trainingQueue.splice(i, 1);
              const refundRes = calculateCost({
                moduleId: removedItem.unitModuleId,
                entityType: 'unit',
                existingSameTypeCount: 0,
                params: this.parameters,
              });
              player.resources = addResources(player.resources, refundRes.cost);
              removedCount += 1;
            }

            if (removedCount === 0) {
              return { ok: false, error: 'ეს იუნიტი წვრთნის რიგში არ არის.' };
            }
            const uName =
              this.parameters.units[targetUnitId]?.name ?? targetUnitId;
            return {
              ok: true,
              notice:
                removedCount > 1
                  ? `წვრთნა გაუქმდა: ${uName} (×${removedCount}, რესურსები დაბრუნდა).`
                  : `წვრთნა გაუქმდა: ${uName} (რესურსები დაბრუნდა).`,
            };
          }
        }
      }

      case 'command:market_trade': {
        const market = this.entities[cmd.buildingEntityId];
        if (
          !market ||
          market.entityType !== 'building' ||
          market.ownerUid !== senderUid ||
          !market.completed ||
          market.moduleId !== 'market'
        ) {
          return { ok: false, error: 'დასრულებული საკუთარი ბაზარი ვერ მოიძებნა.' };
        }

        const sellId = cmd.sellResourceId;
        const buyId = cmd.buyResourceId;
        if (!RESOURCE_IDS.includes(sellId) || !RESOURCE_IDS.includes(buyId)) {
          return { ok: false, error: 'არასწორი რესურსის ტიპი.' };
        }
        if (sellId === buyId) {
          return { ok: false, error: 'აირჩიეთ სხვადასხვა გასაყიდი და საყიდელი რესურსი.' };
        }

        const allowedAmounts: readonly number[] = MARKET_TRADE_QUANTITIES;
        const sellAmount = allowedAmounts.includes(cmd.sellAmount)
          ? cmd.sellAmount
          : 100;

        const sellName = this.parameters.resources[sellId]?.name ?? sellId;
        const buyName = this.parameters.resources[buyId]?.name ?? buyId;
        const haveAmount = player.resources[sellId] ?? 0;

        if (haveAmount < sellAmount) {
          return {
            ok: false,
            error: `არასაკმარისი ${sellName} (${Math.floor(haveAmount)} / ${sellAmount}).`,
          };
        }

        const quote = calculateMarketTradeQuote({
          sellResourceId: sellId,
          buyResourceId: buyId,
          sellAmount,
          marketRates: player.marketRates,
        });

        player.resources[sellId] = Math.max(0, haveAmount - sellAmount);
        player.resources[buyId] = (player.resources[buyId] ?? 0) + quote.receiveAmount;
        player.marketRates = quote.nextRates;

        this.pushEffect({
          fromX: market.x,
          fromY: market.y,
          toX: market.x,
          toY: market.y,
          damage: quote.receiveAmount,
          kind: 'deposit',
          label: `+${quote.receiveAmount} ${buyName}`,
        });

        return {
          ok: true,
          notice: `ბაზარი: -${sellAmount} ${sellName} → +${quote.receiveAmount} ${buyName}`,
        };
      }

      case 'command:set_rally_point': {
        const building = this.entities[cmd.buildingEntityId];
        if (
          !building ||
          building.entityType !== 'building' ||
          building.ownerUid !== senderUid ||
          !building.completed
        ) {
          return { ok: false, error: 'დასრულებული საკუთარი შენობა ვერ მოიძებნა.' };
        }
        const bParams = this.parameters.buildings[building.moduleId];
        if (!bParams || bParams.trainsUnits.length === 0) {
          return { ok: false, error: 'ამ შენობას შეკრების ადგილი არ სჭირდება.' };
        }
        if (cmd.targetX == null || cmd.targetY == null) {
          building.rallyPoint = null;
          return {
            ok: true,
            notice: `${bParams.shortName}: შეკრების ადგილი დაბრუნდა კარის წინ (დეფოლტი).`,
          };
        }
        const rx = clamp(cmd.targetX, 0.2, this.parameters.general.mapWidth - 1.2);
        const ry = clamp(cmd.targetY, 0.2, this.parameters.general.mapHeight - 1.2);
        let validFarmId: string | null = null;
        if (cmd.farmEntityId) {
          const farm = this.entities[cmd.farmEntityId];
          if (
            farm &&
            farm.entityType === 'building' &&
            farm.ownerUid === senderUid &&
            farm.completed &&
            farm.moduleId === 'farm'
          ) {
            validFarmId = farm.id;
          }
        }
        building.rallyPoint = {
          x: rx,
          y: ry,
          farmEntityId: validFarmId,
        };
        return {
          ok: true,
          notice: `${bParams.shortName}: შეკრების ადგილი დაყენებულია.`,
        };
      }

      case 'command:destroy_entities': {
        const ids = Array.isArray(cmd.entityIds) ? cmd.entityIds : [];
        if (ids.length === 0) {
          return { ok: false, error: 'წასაშლელი ობიექტი არ არის არჩეული.' };
        }

        const removedIds = new Set<string>();
        let removedBuildings = 0;
        let removedUnits = 0;

        for (const id of ids) {
          const ent = this.entities[id];
          if (!ent || ent.ownerUid !== senderUid || ent.isPermanentEditorElement) {
            continue;
          }
          removedIds.add(id);
          if (ent.entityType === 'building') removedBuildings += 1;
          else removedUnits += 1;

          if (removedBuildings + removedUnits <= 6) {
            this.pushEffect({
              fromX: ent.x,
              fromY: ent.y,
              toX: ent.x,
              toY: ent.y,
              damage: 0,
              kind: ent.entityType === 'building' ? 'build' : 'melee',
              label: ent.entityType === 'building' ? 'დანგრეულია' : 'დათხოვნილია',
            });
          }
          delete this.entities[id];
        }

        if (removedIds.size === 0) {
          return { ok: false, error: 'საკუთარი შენობა ან იუნიტი ვერ მოიძებნა.' };
        }

        // Clean any dangling references on remaining entities (no resource refund)
        for (const rem of Object.values(this.entities)) {
          if (rem.targetEntityId && removedIds.has(rem.targetEntityId)) {
            rem.targetEntityId = null;
          }
          if (rem.buildTargetId && removedIds.has(rem.buildTargetId)) {
            rem.buildTargetId = null;
          }
          if (rem.repairTargetId && removedIds.has(rem.repairTargetId)) {
            rem.repairTargetId = null;
          }
          if (rem.gatherFarmId && removedIds.has(rem.gatherFarmId)) {
            rem.gatherFarmId = null;
          }
          if (rem.dropoffTargetId && removedIds.has(rem.dropoffTargetId)) {
            rem.dropoffTargetId = null;
          }
          if (
            rem.dropoffInsideBuildingId &&
            removedIds.has(rem.dropoffInsideBuildingId)
          ) {
            rem.dropoffInsideBuildingId = null;
          }
          if (
            rem.rallyPoint?.farmEntityId &&
            removedIds.has(rem.rallyPoint.farmEntityId)
          ) {
            rem.rallyPoint = {
              x: rem.rallyPoint.x,
              y: rem.rallyPoint.y,
              farmEntityId: null,
            };
          }
        }

        const parts: string[] = [];
        if (removedBuildings > 0) parts.push(`დანგრეულია ${removedBuildings} შენობა`);
        if (removedUnits > 0) parts.push(`დათხოვნილია ${removedUnits} იუნიტი`);
        return {
          ok: true,
          notice: parts.join(' · '),
        };
      }

      case 'admin:set_time': {
        if (!player.isAdmin) {
          return { ok: false, error: 'მხოლოდ ადმინს შეუძლია სამყაროს დროის მართვა.' };
        }
        this.paused = Boolean(cmd.paused);
        const allowedSpeeds = this.parameters.general.speedMultipliers;
        this.speed = allowedSpeeds.includes(cmd.speed) ? cmd.speed : allowedSpeeds[0] ?? 1;
        return { ok: true };
      }

      case 'admin:sync_editor_element': {
        if (!player.isAdmin) {
          return { ok: false, error: 'მხოლოდ ადმინს აქვს რედაქტორზე წვდომა.' };
        }
        this.applyPermanentElement(cmd.action, cmd.element);
        return { ok: true };
      }

      case 'admin:sync_terrain': {
        if (!player.isAdmin) {
          return { ok: false, error: 'მხოლოდ ადმინს შეუძლია რელიეფის შეცვლა.' };
        }
        const normalized: Record<string, TerrainType> = {};
        for (const [k, v] of Object.entries(cmd.terrainOverrides ?? {})) {
          const nt = normalizeTerrainType(v);
          normalized[k] = nt;
          if (
            nt === 'road_dirt' ||
            nt === 'road_cobble' ||
            nt === 'road_royal' ||
            nt === 'bridge' ||
            nt === 'river' ||
            nt === 'plain'
          ) {
            delete this.tileReserves[k];
          }
        }
        this.terrainOverrides = normalized;
        this.initBridgesFromTerrain();
        this.pathFlowCache.clear();
        return { ok: true };
      }

      case 'admin:update_config': {
        if (!player.isAdmin) {
          return { ok: false, error: 'მხოლოდ ადმინს შეუძლია თამაშის პარამეტრების შეცვლა.' };
        }
        this.updateParameters(cmd.parameters);
        return {
          ok: true,
          configUpdated: true,
          notice: 'თამაშის პარამეტრები განახლდა ყველა მოთამაშისთვის.',
        };
      }

      case 'admin:bootstrap_world': {
        if (!player.isAdmin) {
          return { ok: false, error: 'მხოლოდ ადმინს შეუძლია სამყაროს სინქრონიზაცია.' };
        }
        this.bootstrapFromFirestore(
          cmd.terrainOverrides,
          cmd.elements,
          cmd.parameters,
        );
        return { ok: true, configUpdated: Boolean(cmd.parameters) };
      }

      case 'admin:regenerate_map': {
        if (!player.isAdmin) {
          return { ok: false, error: 'მხოლოდ ადმინს შეუძლია რუკის ხელახალი გენერაცია.' };
        }
        if (cmd.parameters) {
          this.updateParameters(cmd.parameters);
        }
        const nextSeed =
          typeof cmd.seed === 'number' && Number.isFinite(cmd.seed) && cmd.seed > 0
            ? Math.round(cmd.seed)
            : Math.floor(1000 + Math.random() * 900000);
        this.mapSeed = nextSeed;
        this.parameters.mapGeneration.seed = nextSeed;
        this.terrainOverrides = {};
        this.tileReserves = {};
        this.roadBuilds.clear();
        for (const ent of Object.values(this.entities)) {
          if (ent.entityType === 'unit') ent.buildRoadTargetId = null;
        }
        this.initBridgesFromTerrain();
        this.pathFlowCache.clear();
        // Re-center owner spawn inside new clearing if map size changed
        const spawn = getSpawnCenter(
          this.parameters.general.mapWidth,
          this.parameters.general.mapHeight,
          this.mapSeed,
          this.parameters.mapGeneration,
          this.regionId,
          this.sectorId,
        );
        player.spawnX = spawn.x;
        player.spawnY = spawn.y;
        return {
          ok: true,
          configUpdated: true,
          notice: `რუკა ხელახლა დაგენერირდა (${this.parameters.general.mapWidth}×${this.parameters.general.mapHeight}, Seed #${nextSeed}).`,
        };
      }

      case 'admin:reset_player_session': {
        if (!player.isAdmin) {
          return { ok: false, error: 'მხოლოდ ადმინს შეუძლია სესიის განულება.' };
        }
        const res = this.resetPlayerSession(senderUid);
        return res.ok ? { ok: true, notice: res.message } : { ok: false, error: res.message };
      }

      default:
        return { ok: false, error: 'უცნობი ბრძანება.' };
    }
  }

  public step(realDtSec: number): boolean {
    const now = Date.now();
    this.recentEffects = this.recentEffects.filter((e) => now - e.createdAt < 750);

    if (this.paused) {
      return false;
    }

    const dt = realDtSec * this.speed;
    this.tick += 1;

    // Gentle Cossacks-style market price equilibrium recovery toward 1.0 over time
    for (const p of Object.values(this.players)) {
      if (!p.marketRates) {
        p.marketRates = createDefaultMarketRates();
        continue;
      }
      for (const rId of RESOURCE_IDS) {
        const cur = p.marketRates[rId] ?? 1;
        if (Math.abs(cur - 1) > 0.002) {
          const next = cur + (1 - cur) * Math.min(1, dt * 0.008);
          p.marketRates[rId] = Number(next.toFixed(4));
        } else if (cur !== 1) {
          p.marketRates[rId] = 1;
        }
      }
    }

    const allEntities = Object.values(this.entities);
    const deadIds: string[] = [];

    // Precompute completed hall list per owner
    const hallsByOwner = new Map<string, EntityInstance[]>();

    for (const ent of allEntities) {
      if (ent.entityType === 'building' && ent.completed && ent.moduleId === 'samamasakhliso') {
        const list = hallsByOwner.get(ent.ownerUid) ?? [];
        list.push(ent);
        hallsByOwner.set(ent.ownerUid, list);
      }
    }

    // Map active builders per unfinished building (using building perimeter distance)
    const activeBuildersByBuilding = new Map<string, EntityInstance[]>();
    for (const ent of allEntities) {
      if (ent.entityType === 'unit' && ent.buildTargetId) {
        const b = this.entities[ent.buildTargetId];
        if (!b || b.completed) {
          ent.buildTargetId = null;
          continue;
        }
        const dist = this.getPerimeterDistance(ent.x, ent.y, b);
        if (dist <= this.parameters.general.buildRange) {
          const list = activeBuildersByBuilding.get(b.id) ?? [];
          list.push(ent);
          activeBuildersByBuilding.set(b.id, list);
        }
      }
    }

    // 1. Buildings: Construction progress, Level Upgrades, Tech Research, Production, Training
    for (const ent of allEntities) {
      if (ent.entityType !== 'building') continue;
      const ownerPlayer = this.players[ent.ownerUid];
      const ownerTechs = ownerPlayer?.researchedTechs ?? [];

      if (!ent.completed) {
        const builders = activeBuildersByBuilding.get(ent.id) ?? [];
        if (builders.length > 0) {
          const buildDur = calculateBuildDuration({
            buildingModuleId: ent.moduleId,
            activeWorkersCount: builders.length,
            researchedTechs: ownerTechs,
            params: this.parameters,
          });
          const progressDelta = dt / Math.max(0.5, buildDur.value);
          ent.buildProgress = Math.min(1, ent.buildProgress + progressDelta);
          ent.hp = Math.min(
            ent.maxHp,
            Math.max(ent.hp, Math.round(ent.maxHp * ent.buildProgress)),
          );
          if (this.tick % 6 === 0) {
            this.pushEffect({
              fromX: builders[0].x,
              fromY: builders[0].y,
              toX: ent.x,
              toY: ent.y,
              damage: 0,
              kind: 'build',
            });
          }
          if (ent.buildProgress >= 1) {
            ent.completed = true;
            ent.hp = ent.maxHp;
            for (const u of allEntities) {
              if (u.entityType !== 'unit') continue;
              if (u.buildTargetId === ent.id) {
                u.buildTargetId = null;
                u.targetX = null;
                u.targetY = null;
              }
              this.pushUnitOutsideBuilding(u, ent, 0.2);
            }
          }
        }
        continue;
      }

      // 1a. Building Level Upgrade timer
      if (ent.upgrading) {
        ent.upgrading.remainingSec -= dt;
        if (ent.upgrading.remainingSec <= 0) {
          const prevLevel = Math.max(1, ent.level || 1);
          ent.level = ent.upgrading.targetLevel;
          ent.upgrading = null;
          const nextMaxHp = this.computeBuildingMaxHp(
            ent.moduleId,
            ent.level,
            ent.ownerUid,
          );
          const hpGain = Math.max(0, nextMaxHp - ent.maxHp);
          ent.maxHp = nextMaxHp;
          ent.hp = Math.min(nextMaxHp, ent.hp + hpGain);

          let reserveDelta = 0;
          if (ent.moduleId === 'farm') {
            const bParamsFarm = this.parameters.buildings.farm;
            const prevBonus = getBuildingLevelEffectTotal(
              bParamsFarm,
              prevLevel,
              'resource_reserve_flat',
              this.parameters.modifiers,
            );
            const nextBonus = getBuildingLevelEffectTotal(
              bParamsFarm,
              ent.level,
              'resource_reserve_flat',
              this.parameters.modifiers,
            );
            reserveDelta = Math.max(0, Math.round(nextBonus - prevBonus));
            const nextMaxFood = this.getFarmMaxFood(ent);
            ent.farmFoodMax = nextMaxFood;
            if (reserveDelta > 0) {
              const curRem = Math.max(0, Math.round(ent.farmFoodRemaining ?? 0));
              ent.farmFoodRemaining = Math.min(nextMaxFood, curRem + reserveDelta);
              if (ent.farmFoodRemaining > 0 && ent.farmDepleted && !ent.reseeding && !ent.sowing) {
                ent.farmDepleted = false;
                for (const w of allEntities) {
                  if (
                    w.entityType === 'unit' &&
                    w.ownerUid === ent.ownerUid &&
                    w.isWaitingForFarm &&
                    !w.gatherFarmId &&
                    !w.sowFarmTargetId
                  ) {
                    w.gatherFarmId = ent.id;
                    w.isWaitingForFarm = false;
                    w.farmRetryTimer = 0;
                  }
                }
              }
            }
          }

          this.pushEffect({
            fromX: ent.x,
            fromY: ent.y,
            toX: ent.x,
            toY: ent.y,
            damage: 0,
            kind: 'upgrade',
            label:
              reserveDelta > 0
                ? `დონე ${ent.level}! (+${reserveDelta} მარაგი)`
                : `დონე ${ent.level}!`,
          });
        }
      }

      // 1b. Technology Research timer
      if (ent.researching && ownerPlayer) {
        ent.researching.remainingSec -= dt;
        if (ent.researching.remainingSec <= 0) {
          const finishedTechId = ent.researching.techId;
          ent.researching = null;
          if (!ownerPlayer.researchedTechs.includes(finishedTechId)) {
            ownerPlayer.researchedTechs.push(finishedTechId);
          }
          const tech = this.parameters.technologies?.[finishedTechId];
          if (tech?.effectKind === 'building_hp_percent') {
            for (const ownedEnt of Object.values(this.entities)) {
              if (
                ownedEnt.entityType === 'building' &&
                ownedEnt.ownerUid === ent.ownerUid
              ) {
                const nextMax = this.computeBuildingMaxHp(
                  ownedEnt.moduleId,
                  ownedEnt.level || 1,
                  ownedEnt.ownerUid,
                );
                const gain = Math.max(0, nextMax - ownedEnt.maxHp);
                ownedEnt.maxHp = nextMax;
                ownedEnt.hp = Math.min(nextMax, ownedEnt.hp + gain);
              }
            }
          }
          this.pushEffect({
            fromX: ent.x,
            fromY: ent.y,
            toX: ent.x,
            toY: ent.y,
            damage: 0,
            kind: 'upgrade',
            label: `✓ ${tech?.name ?? finishedTechId}`,
          });
        }
      }

      // 1b2. Farm Crop Growth (Reseeding) timer
      if (ent.reseeding && ent.moduleId === 'farm') {
        ent.reseeding.remainingSec -= dt;
        if (ent.reseeding.remainingSec <= 0) {
          const maxFood = this.getFarmMaxFood(ent);
          ent.farmFoodMax = maxFood;
          ent.farmFoodRemaining = maxFood;
          ent.farmDepleted = false;
          ent.reseeding = null;
          ent.sowing = null;
          this.pushEffect({
            fromX: ent.x,
            fromY: ent.y,
            toX: ent.x,
            toY: ent.y,
            damage: 0,
            kind: 'upgrade',
            label: 'მოსავალი გაიზარდა!',
          });
          // Immediately wake any waiting workers for this owner so they resume harvesting
          for (const w of allEntities) {
            if (
              w.entityType === 'unit' &&
              w.ownerUid === ent.ownerUid &&
              w.isWaitingForFarm &&
              !w.gatherFarmId &&
              !w.sowFarmTargetId
            ) {
              w.gatherFarmId = ent.id;
              w.isWaitingForFarm = false;
              w.farmRetryTimer = 0;
            }
          }
        }
      }

      // 1c. Completed building: resource production via Production Dispatcher
      const bParams = this.parameters.buildings[ent.moduleId];
      const extractsAny =
        Boolean(bParams?.extractsResources && bParams.extractsResources.length > 0) ||
        Boolean(bParams && hasNonZeroResources(bParams.productionPerCycle));
      if (bParams && ownerPlayer && extractsAny) {
        ent.productionTimer += dt;
        if (ent.productionTimer >= Math.max(1, bParams.productionCycleSec)) {
          ent.productionTimer = 0;
          let terrain = this.terrainAt(Math.round(ent.x), Math.round(ent.y));
          if (bParams.requiredTerrain && terrain !== bParams.requiredTerrain) {
            const fp = getBuildingFootprint(bParams);
            const cells = getFootprintCells(Math.round(ent.x), Math.round(ent.y), fp.w, fp.h);
            for (const c of cells) {
              const ct = this.terrainAt(c.x, c.y);
              if (ct === bParams.requiredTerrain) {
                terrain = ct;
                break;
              }
            }
          }
          const ownerHalls = hallsByOwner.get(ent.ownerUid) ?? [];
          const nearHall = ownerHalls.some(
            (h) => Math.hypot(h.x - ent.x, h.y - ent.y) <= 5.5,
          );
          const prodRes = calculateProduction({
            building: ent,
            terrain,
            nearSamamasakhliso: nearHall,
            researchedTechs: ownerTechs,
            params: this.parameters,
          });
          ownerPlayer.resources = addResources(
            ownerPlayer.resources,
            prodRes.production,
          );
        }
      }

      // 1d. Completed building: unit training queue (spawn cleanly at doorway + apply Rally Point)
      if (ent.trainingQueue.length > 0 && ownerPlayer) {
        const front = ent.trainingQueue[0];
        front.remainingSec -= dt;
        if (front.remainingSec <= 0) {
          ent.trainingQueue.shift();
          const uParams = this.parameters.units[front.unitModuleId];
          if (uParams) {
            const door = this.getBuildingDoorPoint(ent);
            const spawnPos = this.findFreeSpawnNear(door.x, door.y, front.unitModuleId);
            const newId = genId('unt');
            const spawnedUnit: EntityInstance = {
              id: newId,
              moduleId: front.unitModuleId,
              entityType: 'unit',
              ownerUid: ent.ownerUid,
              ownerName: ownerPlayer.displayName,
              faction: 'player',
              regionalStyle: ownerPlayer.regionalStyle,
              color: ownerPlayer.color,
              gender: front.gender,
              x: spawnPos.x,
              y: spawnPos.y,
              hp: uParams.maxHp,
              maxHp: uParams.maxHp,
              level: 1,
              completed: true,
              buildProgress: 1,
              stance: getDefaultUnitStance(uParams.branch),
              stanceAnchor: { x: spawnPos.x, y: spawnPos.y },
              upgrading: null,
              researching: null,
              carriedResource: null,
              carriedAmount: 0,
              attackCooldown: 0,
              productionTimer: 0,
              gatherTimer: 0,
              trainingQueue: [],
            };

            // Dispatch newly trained unit to the building's Rally Point if set!
            if (ent.rallyPoint) {
              const rp = ent.rallyPoint;
              if (uParams.canBuild) {
                const farm = rp.farmEntityId ? this.entities[rp.farmEntityId] : null;
                if (
                  farm &&
                  farm.entityType === 'building' &&
                  farm.ownerUid === ent.ownerUid &&
                  farm.completed &&
                  farm.moduleId === 'farm'
                ) {
                  spawnedUnit.gatherFarmId = farm.id;
                } else {
                  const gx = Math.round(clamp(rp.x, 0, this.parameters.general.mapWidth - 1));
                  const gy = Math.round(clamp(rp.y, 0, this.parameters.general.mapHeight - 1));
                  const rpTerrain = this.terrainAt(gx, gy);
                  if (rpTerrain === 'forest' || rpTerrain === 'quarry') {
                    spawnedUnit.gatherTile = { x: gx, y: gy };
                  } else {
                    const rallyDest = this.findFreeSpawnNear(rp.x, rp.y, front.unitModuleId, newId);
                    spawnedUnit.targetX = rallyDest.x;
                    spawnedUnit.targetY = rallyDest.y;
                    spawnedUnit.stanceAnchor = { x: rallyDest.x, y: rallyDest.y };
                  }
                }
              } else {
                const rallyDest = this.findFreeSpawnNear(rp.x, rp.y, front.unitModuleId, newId);
                spawnedUnit.targetX = rallyDest.x;
                spawnedUnit.targetY = rallyDest.y;
                spawnedUnit.stanceAnchor = { x: rallyDest.x, y: rallyDest.y };
              }
            }

            this.entities[newId] = spawnedUnit;
          }
        }
      }

      // 1e. Defensive Watchtower / Fortification auto-attack
      if (
        (bParams?.attackDamage ?? 0) > 0 &&
        (bParams?.attackRange ?? 0) > 0 &&
        ent.hp > 0
      ) {
        ent.attackCooldown = Math.max(0, (ent.attackCooldown ?? 0) - dt);
        if (ent.attackCooldown <= 0) {
          const towerRange = bParams.attackRange ?? 6.5;
          const towerTarget = this.pickRandomHostileInRange(ent, allEntities, towerRange);
          if (towerTarget) {
            const targetTerrain = this.terrainAt(
              Math.round(towerTarget.x),
              Math.round(towerTarget.y),
            );
            const defRes = calculateDefense({
              entity: towerTarget,
              terrain: targetTerrain,
              researchedTechs: this.players[towerTarget.ownerUid]?.researchedTechs ?? [],
              params: this.parameters,
            });
            const rawPct =
              defRes.value * this.parameters.modifiers.defenseMitigationPercentPerPoint;
            const cappedPct = Math.min(
              this.parameters.modifiers.maxDefenseMitigationPercent,
              Math.max(0, rawPct),
            );
            const rawDamage = bParams.attackDamage ?? 18;
            const damage = Math.round(
              Math.max(
                this.parameters.modifiers.minimumDamage,
                rawDamage * (1 - cappedPct / 100),
              ),
            );
            towerTarget.hp = Math.max(0, towerTarget.hp - damage);
            towerTarget.lastAttackerId = ent.id;
            towerTarget.lastAttackedAtTick = this.tick;
            ent.attackCooldown = Math.max(0.3, bParams.attackCooldownSec ?? 1.5);
            this.pushEffect({
              fromX: ent.x,
              fromY: ent.y,
              toX: towerTarget.x,
              toY: towerTarget.y,
              damage,
              kind: 'arrow',
            });
            if (towerTarget.hp <= 0 && !deadIds.includes(towerTarget.id)) {
              deadIds.push(towerTarget.id);
            }
          }
        }
      }
    }

    // 1f. Timed Road Construction Orders (built progressively by dispatched workers)
    if (this.roadBuilds.size > 0) {
      const roadWorkDist = Math.max(0.75, this.parameters.general.buildRange + 0.15);
      for (const order of Array.from(this.roadBuilds.values())) {
        const activeWorkers = allEntities.filter(
          (u) =>
            u.entityType === 'unit' &&
            u.hp > 0 &&
            u.buildRoadTargetId === order.id &&
            Math.hypot(order.gridX - u.x, order.gridY - u.y) <= roadWorkDist,
        );
        if (activeWorkers.length === 0) continue;

        const roadCfg = getRoadBuildConfig(this.parameters, order.targetTerrain);
        const ownerTechs = this.players[order.ownerUid]?.researchedTechs ?? [];
        const extraPct = Math.max(
          0,
          this.parameters.modifiers.extraWorkerBuildSpeedPercent ?? 45,
        );
        const techPct = getTechBonusTotal(
          ownerTechs,
          'build_speed_percent',
          this.parameters,
        );
        const speedMult =
          (1 + Math.max(0, activeWorkers.length - 1) * (extraPct / 100)) *
          (1 + techPct / 100);

        order.progress = Math.min(
          1,
          order.progress + (dt / Math.max(0.5, roadCfg.buildTimeSec)) * speedMult,
        );

        if (this.tick % 8 === 0) {
          this.pushEffect({
            fromX: activeWorkers[0].x,
            fromY: activeWorkers[0].y,
            toX: order.gridX,
            toY: order.gridY,
            damage: 0,
            kind: 'build',
          });
        }

        if (order.progress >= 1) {
          const rKey = tileKey(order.gridX, order.gridY);
          if (!this.findBlockingBuilding(order.gridX, order.gridY)) {
            this.terrainOverrides[rKey] = order.targetTerrain;
            delete this.tileReserves[rKey];
            this.pathFlowCache.clear();
          }
          this.roadBuilds.delete(order.id);
          this.pushEffect({
            fromX: order.gridX,
            fromY: order.gridY,
            toX: order.gridX,
            toY: order.gridY,
            damage: 0,
            kind: 'upgrade',
            label: this.parameters.terrain[order.targetTerrain]?.name ?? order.targetTerrain,
          });
          for (const u of allEntities) {
            if (u.entityType === 'unit' && u.buildRoadTargetId === order.id) {
              u.buildRoadTargetId = null;
              u.targetX = null;
              u.targetY = null;
            }
          }
        }
      }
    }

    // 2. Units: Movement, Gathering, Autonomous Combat AI, and 6 Tactical Stances

    for (const unit of allEntities) {
      if (unit.entityType !== 'unit' || unit.hp <= 0) continue;

      const uParams = this.parameters.units[unit.moduleId];
      if (!uParams) continue;

      if (unit.attackCooldown > 0) {
        unit.attackCooldown = Math.max(0, unit.attackCooldown - dt);
      }

      if (!unit.stance) {
        unit.stance = getDefaultUnitStance(uParams.branch);
      }
      if (!unit.stanceAnchor) {
        unit.stanceAnchor = { x: unit.x, y: unit.y };
      }

      const stance: UnitCombatStance = unit.stance;
      const unitTerrain = this.terrainAt(Math.round(unit.x), Math.round(unit.y));
      const aggroRange = Math.max(
        this.parameters.general.defaultAggroRange ?? 6.5,
        uParams.attackRange + 1.5,
      );
      const leashRange = Math.max(
        aggroRange,
        this.parameters.general.defendAreaLeashRange ?? 7.5,
      );
      const retreatRatio = clamp(
        this.parameters.general.skirmishRetreatRatio ?? 0.5,
        0.2,
        0.85,
      );

      const hasCivilianJob = Boolean(
        unit.buildTargetId ||
          unit.buildBridgeTargetId ||
          unit.buildRoadTargetId ||
          unit.repairTargetId ||
          unit.dropoffInsideBuildingId ||
          unit.dropoffTargetId ||
          unit.sowFarmTargetId ||
          unit.gatherTile ||
          unit.gatherFarmId ||
          unit.isWaitingForFarm,
      );

      // 2a. Skirmish / Kiting Stance (4. თავის არიდების რეჟიმი — სროლა უკან დახევისას)
      // When a ranged unit is in skirmish mode and an enemy gets closer than half its attack range,
      // fire an immediate parting shot if off cooldown, then move in the opposite direction away from the enemy!
      if (!hasCivilianJob && stance === 'skirmish' && uParams.attackRange >= 2.0) {
        const retreatThreshold = uParams.attackRange * retreatRatio;
        const closestThreat = this.findNearestHostileUnit(unit, allEntities, retreatThreshold);
        if (closestThreat) {
          if (unit.attackCooldown <= 0) {
            const killed = this.fireUnitAttack(unit, closestThreat.enemy, unitTerrain, deadIds);
            if (!killed && !unit.hasExplicitAttackOrder) {
              unit.targetEntityId = closestThreat.enemy.id;
            }
          } else if (!unit.hasExplicitAttackOrder) {
            unit.targetEntityId = closestThreat.enemy.id;
          }

          if (closestThreat.enemy.hp > 0) {
            let rdx = unit.x - closestThreat.enemy.x;
            let rdy = unit.y - closestThreat.enemy.y;
            let rlen = Math.hypot(rdx, rdy);
            if (rlen < 0.01) {
              rdx = 1;
              rdy = 0;
              rlen = 1;
            }
            const stepOut = 2.0;
            const maxW = this.parameters.general.mapWidth - 1;
            const maxH = this.parameters.general.mapHeight - 1;
            const retreatX = clamp(unit.x + (rdx / rlen) * stepOut, 0.25, maxW - 0.25);
            const retreatY = clamp(unit.y + (rdy / rlen) * stepOut, 0.25, maxH - 0.25);
            this.moveUnitToward(unit, retreatX, retreatY, unitTerrain, dt);
            continue;
          }
        }
      }

      // 2b. Autonomous Target Acquisition (when unit has no current target or current target died)
      if (unit.targetEntityId) {
        const curTarget = this.entities[unit.targetEntityId];
        if (!curTarget || curTarget.hp <= 0) {
          unit.targetEntityId = null;
          unit.hasExplicitAttackOrder = false;
        }
      }

      // Check if unit should auto-acquire a hostile target according to its stance
      const canAutoAcquire =
        !hasCivilianJob &&
        !unit.targetEntityId &&
        (unit.targetX == null ||
          stance === 'patrol' ||
          this.hasHostileWithinRadius(unit, allEntities, uParams.attackRange + 0.35));

      if (canAutoAcquire) {
        let picked: EntityInstance | null = null;
        if (stance === 'stand_ground') {
          // 1. დარაჯის რეჟიმი: only attack enemies inside immediate attack range (random if multiple)
          picked = this.pickRandomHostileInRange(unit, allEntities, uParams.attackRange);
        } else if (stance === 'pursuit' || stance === 'skirmish' || stance === 'patrol') {
          // 2. ადევნების / 4. თავის არიდების / 6. პატრულირების რეჟიმი: pick random enemy in aggroRange
          picked = this.pickRandomHostileInRange(unit, allEntities, aggroRange);
        } else if (stance === 'defend_area') {
          // 5. პოზიციის დაცვის რეჟიმი: pick random enemy in aggroRange within leash of stanceAnchor
          const anchor = unit.stanceAnchor ?? { x: unit.x, y: unit.y };
          picked = this.pickRandomHostileInRange(unit, allEntities, aggroRange, {
            x: anchor.x,
            y: anchor.y,
            maxLeash: leashRange,
          });
        } else if (stance === 'self_defense') {
          // 3. დაცვის რეჟიმი: only retaliate if attacked first
          picked = this.findRetaliationTarget(unit, allEntities, aggroRange);
        }

        if (picked) {
          unit.targetEntityId = picked.id;
          unit.hasExplicitAttackOrder = false;
        }
      }

      // A. Combat execution via Attack Dispatcher + Stance movement rules
      if (unit.targetEntityId) {
        let target: EntityInstance | null = this.entities[unit.targetEntityId] ?? null;
        if (!target || target.hp <= 0) {
          unit.targetEntityId = null;
          unit.hasExplicitAttackOrder = false;
        } else {
          let dist = this.getPerimeterDistance(unit.x, unit.y, target);

          // Enforce stance constraints on non-explicit targets
          if (!unit.hasExplicitAttackOrder) {
            if (stance === 'stand_ground' && dist > uParams.attackRange + 0.08) {
              // Switch to another random enemy inside attack range if available, else hold position
              const altInReach = this.pickRandomHostileInRange(
                unit,
                allEntities,
                uParams.attackRange,
              );
              if (altInReach) {
                unit.targetEntityId = altInReach.id;
                target = altInReach;
                dist = this.getPerimeterDistance(unit.x, unit.y, target);
              } else {
                unit.targetEntityId = null;
                target = null;
              }
            } else if (stance === 'defend_area') {
              const anchor = unit.stanceAnchor ?? { x: unit.x, y: unit.y };
              const distUnitFromAnchor = Math.hypot(unit.x - anchor.x, unit.y - anchor.y);
              const distTargetFromAnchor = this.getPerimeterDistance(anchor.x, anchor.y, target);
              if (
                distUnitFromAnchor > leashRange ||
                distTargetFromAnchor > leashRange + uParams.attackRange * 0.6
              ) {
                unit.targetEntityId = null;
                target = null;
                unit.targetX = anchor.x;
                unit.targetY = anchor.y;
              }
            }
          }

          if (target) {
            if (dist <= uParams.attackRange) {
              if (unit.attackCooldown <= 0) {
                const killed = this.fireUnitAttack(unit, target, unitTerrain, deadIds);
                if (killed) {
                  unit.targetEntityId = null;
                  unit.hasExplicitAttackOrder = false;
                }
              }
            } else if (stance !== 'stand_ground') {
              // In stand_ground (დარაჯის რეჟიმი), unit holds its ground and never runs after distant targets
              this.moveUnitToward(unit, target.x, target.y, unitTerrain, dt);
            }
            continue;
          }
        }
      }

      // B. Building construction movement (strictly along exterior perimeter)
      if (unit.buildTargetId) {
        const targetB = this.entities[unit.buildTargetId];
        if (!targetB || targetB.completed) {
          unit.buildTargetId = null;
          unit.targetX = null;
          unit.targetY = null;
        } else {
          if (this.isInsideBuilding(unit.x, unit.y, targetB, 0.02)) {
            this.pushUnitOutsideBuilding(unit, targetB, 0.18);
          }
          const dist = this.getPerimeterDistance(unit.x, unit.y, targetB);
          const workRange = Math.max(0.45, this.parameters.general.buildRange);
          if (dist > workRange * 0.85) {
            const stand = this.getExteriorStandPoint(unit.x, unit.y, targetB, 0.16, unit.id);
            this.moveUnitToward(unit, stand.x, stand.y, unitTerrain, dt);
          }
          continue;
        }
      }

      // B1. Bridge construction from dry riverbank (strictly progressive 0 -> 100%)
      if (unit.buildBridgeTargetId) {
        const targetBridge = this.bridges.get(unit.buildBridgeTargetId);
        if (!targetBridge || targetBridge.completed) {
          unit.buildBridgeTargetId = null;
        } else {
          const portals = [...targetBridge.portalTilesA, ...targetBridge.portalTilesB];
          let nearestPortal = portals[0] ?? targetBridge.bankA;
          let nearestDist = Infinity;
          for (const p of portals) {
            const d = Math.hypot(unit.x - p.x, unit.y - p.y);
            if (d < nearestDist) {
              nearestDist = d;
              nearestPortal = p;
            }
          }
          if (nearestDist > 1.45) {
            this.moveUnitToward(unit, nearestPortal.x, nearestPortal.y, unitTerrain, dt);
          } else {
            const buildTimeSec = Math.max(
              2,
              computeBridgeBuildTimeSec(targetBridge.sectionCount, targetBridge.material),
            );
            const buildSpeedPct = getTechBonusTotal(
              this.players[unit.ownerUid]?.researchedTechs ?? [],
              'build_speed_percent',
              this.parameters,
            );
            const progressStep = (dt / buildTimeSec) * (1 + buildSpeedPct / 100);
            targetBridge.buildProgress = Math.min(1, targetBridge.buildProgress + progressStep);
            targetBridge.hp = Math.max(
              1,
              Math.round(targetBridge.maxHp * Math.max(0.15, targetBridge.buildProgress)),
            );
            if (this.tick % 8 === 0) {
              const mid =
                targetBridge.deckTiles[Math.floor(targetBridge.deckTiles.length / 2)] ??
                targetBridge.bankA;
              this.pushEffect({
                fromX: unit.x,
                fromY: unit.y,
                toX: mid.x,
                toY: mid.y,
                damage: 0,
                kind: 'build',
              });
            }
            if (targetBridge.buildProgress >= 1) {
              targetBridge.completed = true;
              targetBridge.buildProgress = 1;
              targetBridge.hp = targetBridge.maxHp;
              for (const d of targetBridge.deckTiles) {
                const dk = tileKey(d.x, d.y);
                this.terrainOverrides[dk] = 'bridge';
                delete this.tileReserves[dk];
              }
              this.rebuildBridgeIndex();
              this.pathFlowCache.clear();
              const mid =
                targetBridge.deckTiles[Math.floor(targetBridge.deckTiles.length / 2)] ??
                targetBridge.bankA;
              this.pushEffect({
                fromX: mid.x,
                fromY: mid.y,
                toX: mid.x,
                toY: mid.y,
                damage: 0,
                kind: 'upgrade',
                label:
                  targetBridge.material === 'stone' ? 'ქვის ხიდი აშენდა' : 'ხის ხიდი აშენდა',
              });
              unit.buildBridgeTargetId = null;
            }
          }
          continue;
        }
      }

      // B1b. Road construction travel & positioning
      if (unit.buildRoadTargetId) {
        const roadOrder = this.roadBuilds.get(unit.buildRoadTargetId);
        if (!roadOrder || roadOrder.progress >= 1) {
          unit.buildRoadTargetId = null;
        } else {
          const dist = Math.hypot(roadOrder.gridX - unit.x, roadOrder.gridY - unit.y);
          const workRange = Math.max(0.65, this.parameters.general.buildRange);
          if (dist > workRange) {
            this.moveUnitToward(unit, roadOrder.gridX, roadOrder.gridY, unitTerrain, dt);
          }
          continue;
        }
      }

      // B2. Building repair (strictly from exterior perimeter)
      if (unit.repairTargetId) {
        const targetB = this.entities[unit.repairTargetId];
        if (!targetB || !targetB.completed || targetB.hp >= targetB.maxHp) {
          unit.repairTargetId = null;
        } else {
          if (this.isInsideBuilding(unit.x, unit.y, targetB, 0.02)) {
            this.pushUnitOutsideBuilding(unit, targetB, 0.18);
          }
          const dist = this.getPerimeterDistance(unit.x, unit.y, targetB);
          const workRange = Math.max(0.45, this.parameters.general.buildRange);
          if (dist > workRange) {
            const stand = this.getExteriorStandPoint(unit.x, unit.y, targetB, 0.16, unit.id);
            this.moveUnitToward(unit, stand.x, stand.y, unitTerrain, dt);
          } else {
            const heal = Math.max(1, this.parameters.general.repairHpPerSecond) * dt;
            targetB.hp = Math.min(targetB.maxHp, targetB.hp + heal);
            if (this.tick % 6 === 0) {
              this.pushEffect({
                fromX: unit.x,
                fromY: unit.y,
                toX: targetB.x,
                toY: targetB.y,
                damage: 0,
                kind: 'repair',
              });
            }
            if (targetB.hp >= targetB.maxHp) {
              targetB.hp = targetB.maxHp;
              unit.repairTargetId = null;
            }
          }
          continue;
        }
      }

      // B3. Peasant currently INSIDE Darbazi delivering cargo (1.0s doorway animation!)
      if (unit.dropoffInsideBuildingId) {
        const hall = this.entities[unit.dropoffInsideBuildingId];
        if (!hall || hall.hp <= 0) {
          unit.dropoffInsideBuildingId = null;
          unit.dropoffTimer = 0;
          unit.dropoffTargetId = null;
        } else {
          unit.dropoffTimer = Math.max(0, (unit.dropoffTimer ?? 0) - dt);
          if (unit.dropoffTimer <= 0) {
            const ownerPlayer = this.players[unit.ownerUid];
            const carriedAmt = unit.carriedAmount ?? 0;
            const carriedRes = unit.carriedResource ?? null;
            if (ownerPlayer && carriedRes && carriedAmt > 0) {
              const depositAmt = Math.round(carriedAmt);
              ownerPlayer.resources[carriedRes] += depositAmt;
              this.pushEffect({
                fromX: hall.x,
                fromY: hall.y,
                toX: hall.x,
                toY: hall.y,
                damage: depositAmt,
                kind: 'deposit',
                label: `+${depositAmt} ${this.parameters.resources[carriedRes].name}`,
              });
            }
            unit.carriedAmount = 0;
            unit.carriedResource = null;
            unit.dropoffTargetId = null;
            unit.dropoffInsideBuildingId = null;
            unit.dropoffTimer = 0;
            // Emerge cleanly outside Darbazi's front arched doorway (non-overlapping!)
            const door = this.getBuildingDoorPoint(hall);
            const exitPos = this.findFreeSpawnNear(door.x, door.y, unit.moduleId, unit.id);
            unit.x = exitPos.x;
            unit.y = exitPos.y;
          }
          continue;
        }
      }

      // C. Cargo Drop-Off Delivery (Darbazi: enter front doorway for 1s; Warehouse: immediate exterior drop-off)
      if (unit.dropoffTargetId) {
        let dropoff: EntityInstance | null = this.entities[unit.dropoffTargetId] ?? null;
        if (
          !dropoff ||
          dropoff.entityType !== 'building' ||
          !dropoff.completed ||
          !this.parameters.buildings[dropoff.moduleId]?.isDropoff
        ) {
          dropoff = this.findNearestDropoff(unit.ownerUid, unit.x, unit.y);
          unit.dropoffTargetId = dropoff ? dropoff.id : null;
        }

        const carriedAmt = unit.carriedAmount ?? 0;
        const carriedRes = unit.carriedResource ?? null;

        if (!dropoff || !carriedRes || carriedAmt <= 0) {
          unit.dropoffTargetId = null;
        } else if (dropoff.moduleId === 'samamasakhliso') {
          // Walk directly to Darbazi's arched front door and step inside for darbaziDropoffDurationSec (default 1.0s)
          const door = this.getBuildingDoorPoint(dropoff);
          const distToDoor = Math.hypot(door.x - unit.x, door.y - unit.y);
          const enterRange = Math.max(0.35, Math.min(0.6, this.parameters.general.dropoffRange * 0.72));
          if (distToDoor > enterRange) {
            this.moveUnitToward(unit, door.x, door.y, unitTerrain, dt);
          } else {
            unit.dropoffInsideBuildingId = dropoff.id;
            unit.dropoffTimer = Math.max(
              0.2,
              this.parameters.general.darbaziDropoffDurationSec ?? 1.0,
            );
            unit.x = door.x;
            unit.y = door.y;
          }
          continue;
        } else {
          // Warehouse exterior drop-off
          const dist = this.getPerimeterDistance(unit.x, unit.y, dropoff);
          const dropRange = Math.max(0.45, this.parameters.general.dropoffRange);
          if (dist > dropRange) {
            const stand = this.getExteriorStandPoint(unit.x, unit.y, dropoff, 0.32, unit.id);
            this.moveUnitToward(unit, stand.x, stand.y, unitTerrain, dt);
          } else {
            const ownerPlayer = this.players[unit.ownerUid];
            if (ownerPlayer) {
              const depositAmt = Math.round(carriedAmt);
              ownerPlayer.resources[carriedRes] += depositAmt;
              this.pushEffect({
                fromX: dropoff.x,
                fromY: dropoff.y,
                toX: dropoff.x,
                toY: dropoff.y,
                damage: depositAmt,
                kind: 'deposit',
                label: `+${depositAmt} ${this.parameters.resources[carriedRes].name}`,
              });
            }
            unit.carriedAmount = 0;
            unit.carriedResource = null;
            unit.dropoffTargetId = null;
          }
          continue;
        }
      }

      // C3. Worker sowing a depleted farm (walk -> deduct wood -> sowTimeSec -> start crop growth reseedTimeSec -> switch to active farm or wait)
      if (unit.sowFarmTargetId) {
        const farm = this.entities[unit.sowFarmTargetId];
        const ownerPlayer = this.players[unit.ownerUid];
        const econ = this.parameters.mapGeneration.farmEconomy;
        const woodCost = Math.max(0, econ.reseedWoodCost || 0);
        const sowDur = Math.max(0.5, econ.sowTimeSec ?? 3);
        const growDur = Math.max(0.5, econ.reseedTimeSec || 4);

        if (
          !farm ||
          farm.entityType !== 'building' ||
          farm.moduleId !== 'farm' ||
          !farm.completed ||
          farm.ownerUid !== unit.ownerUid ||
          !farm.farmDepleted ||
          farm.reseeding ||
          farm.upgrading ||
          (farm.sowing && farm.sowing.workerId !== unit.id)
        ) {
          this.releaseWorkerSowAssignment(unit, true);
          const altFarm = this.findNearestActiveFarm(unit.ownerUid, unit.x, unit.y);
          if (altFarm) {
            unit.gatherFarmId = altFarm.id;
            unit.isWaitingForFarm = false;
          } else {
            unit.isWaitingForFarm = true;
          }
          continue;
        }

        const sowWorkPt = this.getFarmWheatWorkPoint(unit, farm);
        const distToWorkPt = Math.hypot(sowWorkPt.x - unit.x, sowWorkPt.y - unit.y);
        const distToFence = this.getPerimeterDistance(unit.x, unit.y, farm);
        const arrivedAtSowSpot = sowWorkPt.inWheat
          ? distToWorkPt <= 0.34 || (this.isUnitInFarmWheat(unit, farm) && distToWorkPt <= 0.65)
          : distToFence <= 0.42;
        if (!arrivedAtSowSpot) {
          this.moveUnitToward(unit, sowWorkPt.x, sowWorkPt.y, unitTerrain, dt);
          continue;
        }

        if (!unit.sowWoodPaid) {
          if (!ownerPlayer || (ownerPlayer.resources.wood ?? 0) < woodCost) {
            this.releaseWorkerSowAssignment(unit, false);
            const altFarm = this.findNearestActiveFarm(unit.ownerUid, unit.x, unit.y);
            if (altFarm) {
              unit.gatherFarmId = altFarm.id;
              unit.isWaitingForFarm = false;
            } else {
              unit.isWaitingForFarm = true;
            }
            continue;
          }
          ownerPlayer.resources.wood = Math.max(0, (ownerPlayer.resources.wood ?? 0) - woodCost);
          unit.sowWoodPaid = true;
          unit.sowTimer = 0;
          farm.sowing = {
            workerId: unit.id,
            remainingSec: sowDur,
            totalSec: sowDur,
          };
          this.pushEffect({
            fromX: farm.x,
            fromY: farm.y,
            toX: farm.x,
            toY: farm.y,
            damage: 0,
            kind: 'gather',
            label: woodCost > 0 ? `თესვა (-${woodCost} ხე)` : 'თესვა...',
          });
        }

        unit.sowTimer = (unit.sowTimer ?? 0) + dt;
        const remainingSow = Math.max(0, sowDur - unit.sowTimer);
        farm.sowing = {
          workerId: unit.id,
          remainingSec: remainingSow,
          totalSec: sowDur,
        };

        if (unit.sowTimer >= sowDur) {
          farm.sowing = null;
          farm.farmFoodMax = this.getFarmMaxFood(farm);
          farm.reseeding = {
            remainingSec: growDur,
            totalSec: growDur,
          };
          unit.sowFarmTargetId = null;
          unit.sowTimer = 0;
          unit.sowWoodPaid = false;

          this.pushEffect({
            fromX: farm.x,
            fromY: farm.y,
            toX: farm.x,
            toY: farm.y,
            damage: 0,
            kind: 'upgrade',
            label: 'დაითესა — იზრდება!',
          });

          const altFarm = this.findNearestActiveFarm(unit.ownerUid, unit.x, unit.y);
          if (altFarm) {
            unit.gatherFarmId = altFarm.id;
            unit.isWaitingForFarm = false;
            const carryCap = this.getEffectiveCarryCapacity(unit.ownerUid, unit.moduleId);
            if ((unit.carriedAmount ?? 0) >= carryCap && unit.carriedResource) {
              const dropoff = this.findNearestDropoff(unit.ownerUid, unit.x, unit.y);
              if (dropoff) unit.dropoffTargetId = dropoff.id;
            }
          } else {
            unit.gatherFarmId = null;
            unit.isWaitingForFarm = true;
            if ((unit.carriedAmount ?? 0) > 0 && unit.carriedResource) {
              const dropoff = this.findNearestDropoff(unit.ownerUid, unit.x, unit.y);
              if (dropoff) unit.dropoffTargetId = dropoff.id;
            }
          }
        }
        continue;
      }

      // If worker is waiting for a farm or has no gather target while farming
      if (!unit.gatherTile && !unit.gatherFarmId && unit.isWaitingForFarm) {
        unit.farmRetryTimer = (unit.farmRetryTimer ?? 0) + dt;
        const retryInterval = this.parameters.mapGeneration.farmEconomy.farmRetryIntervalSec ?? 5;
        if (unit.farmRetryTimer >= retryInterval) {
          unit.farmRetryTimer = 0;
          const altFarm = this.findNearestActiveFarm(unit.ownerUid, unit.x, unit.y);
          if (altFarm) {
            unit.gatherFarmId = altFarm.id;
            unit.isWaitingForFarm = false;
          } else {
            const sowableFarm = this.findNearestDepletedSowableFarm(
              unit.ownerUid,
              unit.x,
              unit.y,
              unit.id,
            );
            if (sowableFarm) {
              unit.sowFarmTargetId = sowableFarm.id;
              unit.sowTimer = 0;
              unit.sowWoodPaid = false;
              unit.isWaitingForFarm = false;
            }
          }
        }
        continue;
      }

      // D. Resource gathering (Forest wood, Quarry stone, or Completed Farm food — tight proximity!)
      if (unit.gatherTile || unit.gatherFarmId) {
        const carryCap = this.getEffectiveCarryCapacity(unit.ownerUid, unit.moduleId);
        const currentCargo = unit.carriedAmount ?? 0;

        // If worker is already full, send to nearest Warehouse / Samamasakhliso
        if (currentCargo >= carryCap && unit.carriedResource) {
          const dropoff = this.findNearestDropoff(unit.ownerUid, unit.x, unit.y);
          if (dropoff) {
            unit.dropoffTargetId = dropoff.id;
            const stand = this.getExteriorStandPoint(unit.x, unit.y, dropoff, 0.32, unit.id);
            this.moveUnitToward(unit, stand.x, stand.y, unitTerrain, dt);
          }
          continue;
        }

        let targetX = 0;
        let targetY = 0;
        let isFarmSource = false;
        let farmEntity: EntityInstance | null = null;

        if (unit.gatherFarmId) {
          const f = this.entities[unit.gatherFarmId];
          if (
            !f ||
            f.entityType !== 'building' ||
            !f.completed ||
            f.moduleId !== 'farm' ||
            f.farmDepleted ||
            f.reseeding ||
            f.sowing
          ) {
            if (f && this.canWorkerStartSowingFarm(unit.ownerUid, f, unit.id)) {
              unit.sowFarmTargetId = f.id;
              unit.sowTimer = 0;
              unit.sowWoodPaid = false;
              unit.gatherFarmId = null;
              unit.isWaitingForFarm = false;
              continue;
            }
            const altFarm = this.findNearestActiveFarm(unit.ownerUid, unit.x, unit.y);
            if (altFarm) {
              unit.gatherFarmId = altFarm.id;
              unit.isWaitingForFarm = false;
              isFarmSource = true;
              farmEntity = altFarm;
              targetX = altFarm.x;
              targetY = altFarm.y;
            } else {
              unit.gatherFarmId = null;
              unit.isWaitingForFarm = true;
              if ((unit.carriedAmount ?? 0) > 0 && unit.carriedResource) {
                const dropoff = this.findNearestDropoff(unit.ownerUid, unit.x, unit.y);
                if (dropoff) unit.dropoffTargetId = dropoff.id;
              }
              continue;
            }
          } else {
            isFarmSource = true;
            farmEntity = f;
            targetX = f.x;
            targetY = f.y;
          }
        } else if (unit.gatherTile) {
          const curTileT = this.terrainAt(unit.gatherTile.x, unit.gatherTile.y);
          if (curTileT !== 'forest' && curTileT !== 'quarry') {
            // Tile already depleted — auto-retask to nearest tree or quarry of same resource!
            const wanted: 'forest' | 'quarry' =
              unit.carriedResource === 'stone' ? 'quarry' : 'forest';
            const nextTile = this.findNearestGatherTile(
              unit.gatherTile.x,
              unit.gatherTile.y,
              wanted,
              14,
            );
            if (nextTile) {
              unit.gatherTile = nextTile;
              targetX = nextTile.x;
              targetY = nextTile.y;
            } else {
              unit.gatherTile = null;
              if ((unit.carriedAmount ?? 0) > 0 && unit.carriedResource) {
                const dropoff = this.findNearestDropoff(unit.ownerUid, unit.x, unit.y);
                if (dropoff) unit.dropoffTargetId = dropoff.id;
              }
              continue;
            }
          } else {
            targetX = unit.gatherTile.x;
            targetY = unit.gatherTile.y;
          }
        }

        const tileIsImpassable =
          !farmEntity && this.isImpassableAt(Math.round(targetX), Math.round(targetY));
        if (tileIsImpassable && unit.gatherTile && !this.hasPassableNeighbor(unit.gatherTile.x, unit.gatherTile.y)) {
          const wanted: 'forest' | 'quarry' =
            this.terrainAt(unit.gatherTile.x, unit.gatherTile.y) === 'quarry' ? 'quarry' : 'forest';
          const edgeTile = this.findNearestGatherTile(unit.gatherTile.x, unit.gatherTile.y, wanted, 14);
          if (edgeTile) {
            unit.gatherTile = edgeTile;
            targetX = edgeTile.x;
            targetY = edgeTile.y;
          }
        }

        const effectiveGatherRange = tileIsImpassable
          ? Math.max(1.38, this.parameters.general.gatherRange)
          : Math.max(0.35, this.parameters.general.gatherRange);
        const farmWorkPt = farmEntity ? this.getFarmWheatWorkPoint(unit, farmEntity) : null;
        const needMove = farmEntity && farmWorkPt
          ? farmWorkPt.inWheat
            ? Math.hypot(farmWorkPt.x - unit.x, farmWorkPt.y - unit.y) > 0.34 &&
              !(
                this.isUnitInFarmWheat(unit, farmEntity) &&
                Math.hypot(farmWorkPt.x - unit.x, farmWorkPt.y - unit.y) <= 0.65
              )
            : this.getPerimeterDistance(unit.x, unit.y, farmEntity) > 0.42
          : Math.hypot(targetX - unit.x, targetY - unit.y) > effectiveGatherRange;
        if (needMove) {
          if (farmEntity && farmWorkPt) {
            this.moveUnitToward(unit, farmWorkPt.x, farmWorkPt.y, unitTerrain, dt);
          } else if (tileIsImpassable) {
            const stand = this.findBestAdjacentStandPoint(
              unit,
              Math.round(targetX),
              Math.round(targetY),
            );
            this.moveUnitToward(unit, stand.x, stand.y, unitTerrain, dt);
          } else {
            let h = 0;
            for (let i = 0; i < unit.id.length; i++) {
              h = (h * 31 + unit.id.charCodeAt(i)) | 0;
            }
            const ang = ((Math.abs(h) % 12) / 12) * Math.PI * 2;
            const ringR = Math.min(0.28, effectiveGatherRange * 0.42);
            this.moveUnitToward(
              unit,
              targetX + Math.cos(ang) * ringR,
              targetY + Math.sin(ang) * ringR,
              unitTerrain,
              dt,
            );
          }
        } else {
          const tileX = Math.round(targetX);
          const tileY = Math.round(targetY);
          const gatherTerrain = this.terrainAt(tileX, tileY);
          const ownerHalls = hallsByOwner.get(unit.ownerUid) ?? [];
          const hasHall = ownerHalls.length > 0;
          const nearHall =
            isFarmSource && farmEntity
              ? ownerHalls.some(
                  (h) => Math.hypot(h.x - farmEntity!.x, h.y - farmEntity!.y) <= 5.5,
                )
              : false;

          const gatherRes = calculateGather({
            source: isFarmSource ? 'farm' : 'terrain',
            terrain: gatherTerrain,
            hasSamamasakhliso: hasHall,
            nearSamamasakhliso: nearHall,
            farmLevel: farmEntity?.level ?? 1,
            researchedTechs: this.players[unit.ownerUid]?.researchedTechs ?? [],
            cycleSec: Math.max(0.6, uParams.gatherCycleSec),
            params: this.parameters,
          });

          unit.gatherTimer += dt;
          if (unit.gatherTimer >= gatherRes.outcome.effectiveCycleSec) {
            unit.gatherTimer = 0;

            if (gatherRes.outcome.resourceId && gatherRes.outcome.amount > 0) {
              const resId = gatherRes.outcome.resourceId;
              if (unit.carriedResource && unit.carriedResource !== resId) {
                unit.carriedAmount = 0;
              }
              unit.carriedResource = resId;
              const capacityRoom = Math.max(0, carryCap - (unit.carriedAmount ?? 0));
              let harvested = Math.min(capacityRoom, gatherRes.outcome.amount);
              let sourceDepleted = false;

              if (isFarmSource && farmEntity) {
                const farmMax = Math.max(
                  this.getFarmMaxFood(farmEntity),
                  farmEntity.farmFoodMax ?? 0,
                );
                const farmRem = farmEntity.farmFoodRemaining ?? farmMax;
                harvested = Math.min(harvested, farmRem);
                const nextFarmRem = Math.max(0, farmRem - harvested);
                farmEntity.farmFoodMax = farmMax;
                farmEntity.farmFoodRemaining = Math.round(nextFarmRem);
                if (nextFarmRem <= 0) {
                  farmEntity.farmDepleted = true;
                  sourceDepleted = true;
                  if (this.canWorkerStartSowingFarm(unit.ownerUid, farmEntity, unit.id)) {
                    unit.sowFarmTargetId = farmEntity.id;
                    unit.sowTimer = 0;
                    unit.sowWoodPaid = false;
                    unit.gatherFarmId = null;
                    unit.isWaitingForFarm = false;
                  } else {
                    const altFarm = this.findNearestActiveFarm(unit.ownerUid, unit.x, unit.y);
                    if (altFarm) {
                      unit.gatherFarmId = altFarm.id;
                      unit.isWaitingForFarm = false;
                    } else {
                      unit.gatherFarmId = null;
                      unit.isWaitingForFarm = true;
                    }
                  }
                  this.pushEffect({
                    fromX: farmEntity.x,
                    fromY: farmEntity.y,
                    toX: farmEntity.x,
                    toY: farmEntity.y,
                    damage: 0,
                    kind: 'gather',
                    label: 'ფერმა გამოიფიტა!',
                  });
                }
              } else if (isDepletableTerrain(gatherTerrain)) {
                const rem = getRemainingTileReserve(
                  tileX,
                  tileY,
                  gatherTerrain,
                  this.tileReserves,
                  this.mapSeed,
                  this.parameters,
                );
                harvested = Math.min(harvested, rem);
                const nextRem = Math.max(0, rem - harvested);
                const k = tileKey(tileX, tileY);
                if (nextRem <= 0) {
                  delete this.tileReserves[k];
                  this.terrainOverrides[k] = 'plain';
                  this.pathFlowCache.clear();
                  sourceDepleted = true;
                  const nextNeighbor = this.findNearestGatherTile(
                    tileX,
                    tileY,
                    gatherTerrain as 'forest' | 'quarry',
                    14,
                  );
                  unit.gatherTile = nextNeighbor;
                } else {
                  this.tileReserves[k] = Math.round(nextRem);
                }
              }

              const nextCargo = (unit.carriedAmount ?? 0) + harvested;
              unit.carriedAmount = nextCargo;

              if (harvested > 0) {
                this.pushEffect({
                  fromX: unit.x,
                  fromY: unit.y,
                  toX: targetX,
                  toY: targetY,
                  damage: harvested,
                  kind: 'gather',
                  label: `${Math.round(nextCargo)}/${carryCap}`,
                });
              }

              // Head to nearest Warehouse or Darbazi once full (unless worker just started sowing the depleted farm first!)
              if (
                !unit.sowFarmTargetId &&
                (nextCargo >= carryCap ||
                  (sourceDepleted && nextCargo > 0 && !unit.gatherTile && !unit.gatherFarmId))
              ) {
                const dropoff = this.findNearestDropoff(unit.ownerUid, unit.x, unit.y);
                if (dropoff) {
                  unit.dropoffTargetId = dropoff.id;
                }
              }
            }
          }
        }
        continue;
      }

      // E. Free movement, Patrol route loop, or Defend Area return to anchor
      if (unit.targetX != null && unit.targetY != null) {
        const arrived = this.moveUnitToward(
          unit,
          unit.targetX,
          unit.targetY,
          unitTerrain,
          dt,
        );
        if (arrived) {
          unit.targetX = null;
          unit.targetY = null;
        }
      } else if (stance === 'patrol' && unit.patrolRoute) {
        const rawDestX = unit.patrolRoute.headingToStart
          ? unit.patrolRoute.fromX
          : unit.patrolRoute.toX;
        const rawDestY = unit.patrolRoute.headingToStart
          ? unit.patrolRoute.fromY
          : unit.patrolRoute.toY;
        const resolvedDest = this.resolvePassablePatrolPoint(
          rawDestX,
          rawDestY,
          unit.x,
          unit.y,
          unit.id,
        );
        const prevX = unit.x;
        const prevY = unit.y;
        const arrived = this.moveUnitToward(
          unit,
          resolvedDest.x,
          resolvedDest.y,
          unitTerrain,
          dt,
        );
        const distToDest = Math.hypot(unit.x - resolvedDest.x, unit.y - resolvedDest.y);
        const movedDist = Math.hypot(unit.x - prevX, unit.y - prevY);

        let stall = this.patrolStallState.get(unit.id);
        if (!stall) {
          stall = { lastX: unit.x, lastY: unit.y, stuckSec: 0 };
          this.patrolStallState.set(unit.id, stall);
        }
        const progressSinceCheck = Math.hypot(unit.x - stall.lastX, unit.y - stall.lastY);
        if (progressSinceCheck >= 0.12 || movedDist >= 0.04) {
          stall.lastX = unit.x;
          stall.lastY = unit.y;
          stall.stuckSec = 0;
        } else {
          stall.stuckSec += dt;
        }

        const reachedWaypoint = arrived || distToDest <= 0.55;
        const stalledAtWaypoint =
          (distToDest <= 1.85 && stall.stuckSec >= 0.45) || stall.stuckSec >= 1.25;

        if (reachedWaypoint || stalledAtWaypoint) {
          unit.patrolRoute.headingToStart = !unit.patrolRoute.headingToStart;
          stall.lastX = unit.x;
          stall.lastY = unit.y;
          stall.stuckSec = 0;
        }
      } else if (stance === 'defend_area' && unit.stanceAnchor) {
        if (Math.hypot(unit.x - unit.stanceAnchor.x, unit.y - unit.stanceAnchor.y) > 0.45) {
          this.moveUnitToward(
            unit,
            unit.stanceAnchor.x,
            unit.stanceAnchor.y,
            unitTerrain,
            dt,
          );
        }
      }
    }

    for (const id of deadIds) {
      const deadEnt = this.entities[id];
      if (deadEnt?.entityType === 'unit') {
        this.releaseWorkerSowAssignment(deadEnt, false);
        this.patrolStallState.delete(id);
      }
      delete this.entities[id];
    }

    // 3. Strict Unit-to-Unit Personal Space Separation (prevents two units from ever sharing one coordinate!)
    this.resolveUnitSeparations();

    return true;
  }

  private isHostileToUnit(unit: EntityInstance, other: EntityInstance): boolean {
    if (other.hp <= 0 || other.id === unit.id) return false;
    if (other.entityType === 'unit' && other.dropoffInsideBuildingId) return false;
    if (unit.faction === 'neutral' || other.faction === 'neutral') return false;
    if (unit.faction === 'enemy') {
      return other.faction === 'player' || other.faction === 'ally';
    }
    return resolveDiplomaticRelation(other, unit.ownerUid, this.players) === 'enemy';
  }

  private hasHostileWithinRadius(
    unit: EntityInstance,
    allEntities: EntityInstance[],
    radius: number,
  ): boolean {
    for (const other of allEntities) {
      if (!this.isHostileToUnit(unit, other)) continue;
      if (this.getPerimeterDistance(unit.x, unit.y, other) <= radius) {
        return true;
      }
    }
    return false;
  }

  private findNearestHostileUnit(
    unit: EntityInstance,
    allEntities: EntityInstance[],
    maxRadius: number,
  ): { enemy: EntityInstance; dist: number } | null {
    let bestEnemy: EntityInstance | null = null;
    let bestDist = Infinity;
    for (const other of allEntities) {
      if (other.entityType !== 'unit' || !this.isHostileToUnit(unit, other)) continue;
      const d = Math.hypot(other.x - unit.x, other.y - unit.y);
      if (d <= maxRadius && d < bestDist) {
        bestDist = d;
        bestEnemy = other;
      }
    }
    return bestEnemy ? { enemy: bestEnemy, dist: bestDist } : null;
  }

  /**
   * Picks a random hostile target within `maxDist` (prioritizing hostile units over buildings).
   */
  private pickRandomHostileInRange(
    unit: EntityInstance,
    allEntities: EntityInstance[],
    maxDist: number,
    anchorFilter?: { x: number; y: number; maxLeash: number },
  ): EntityInstance | null {
    const hostileUnits: EntityInstance[] = [];
    const hostileBuildings: EntityInstance[] = [];

    for (const other of allEntities) {
      if (!this.isHostileToUnit(unit, other)) continue;
      const d = this.getPerimeterDistance(unit.x, unit.y, other);
      if (d > maxDist) continue;
      if (anchorFilter) {
        const dAnchor = this.getPerimeterDistance(anchorFilter.x, anchorFilter.y, other);
        if (dAnchor > anchorFilter.maxLeash) continue;
      }
      if (other.entityType === 'unit') {
        hostileUnits.push(other);
      } else {
        hostileBuildings.push(other);
      }
    }

    const pool = hostileUnits.length > 0 ? hostileUnits : hostileBuildings;
    if (pool.length === 0) return null;
    return pool[Math.floor(Math.random() * pool.length)];
  }

  /**
   * Used by `self_defense` (დაცვის რეჟიმი): only engages an enemy that recently attacked this unit
   * or an adjacent allied unit/building within 2.6 tiles.
   */
  private findRetaliationTarget(
    unit: EntityInstance,
    allEntities: EntityInstance[],
    maxDist: number,
  ): EntityInstance | null {
    if (
      unit.lastAttackerId &&
      this.tick - (unit.lastAttackedAtTick ?? -999) <= 65
    ) {
      const directAttacker = this.entities[unit.lastAttackerId];
      if (
        directAttacker &&
        this.isHostileToUnit(unit, directAttacker) &&
        this.getPerimeterDistance(unit.x, unit.y, directAttacker) <= maxDist
      ) {
        return directAttacker;
      }
    }

    const nearbyAttackers: EntityInstance[] = [];
    for (const ally of allEntities) {
      if (ally.hp <= 0 || ally.ownerUid !== unit.ownerUid) continue;
      if (Math.hypot(ally.x - unit.x, ally.y - unit.y) > 2.6) continue;
      if (
        ally.lastAttackerId &&
        this.tick - (ally.lastAttackedAtTick ?? -999) <= 45
      ) {
        const attacker = this.entities[ally.lastAttackerId];
        if (
          attacker &&
          this.isHostileToUnit(unit, attacker) &&
          this.getPerimeterDistance(unit.x, unit.y, attacker) <= maxDist
        ) {
          nearbyAttackers.push(attacker);
        }
      }
    }
    if (nearbyAttackers.length === 0) return null;
    return nearbyAttackers[Math.floor(Math.random() * nearbyAttackers.length)];
  }

  private fireUnitAttack(
    unit: EntityInstance,
    target: EntityInstance,
    unitTerrain: TerrainType,
    deadIds: string[],
  ): boolean {
    const uParams = this.parameters.units[unit.moduleId];
    if (!uParams) return false;
    const targetTerrain = this.terrainAt(Math.round(target.x), Math.round(target.y));
    const attackerTechs = this.players[unit.ownerUid]?.researchedTechs ?? [];
    const atkResult = calculateAttack({
      attacker: unit,
      defender: target,
      attackerTerrain: unitTerrain,
      defenderTerrain: targetTerrain,
      attackerResearchedTechs: attackerTechs,
      defenderResearchedTechs: this.players[target.ownerUid]?.researchedTechs ?? [],
      params: this.parameters,
    });
    const damage = Math.round(atkResult.value);
    target.hp = Math.max(0, target.hp - damage);
    target.lastAttackerId = unit.id;
    target.lastAttackedAtTick = this.tick;
    unit.attackCooldown = uParams.attackCooldownSec;

    const isArtillery = uParams.branch === 'artillery';
    this.pushEffect({
      fromX: unit.x,
      fromY: unit.y,
      toX: target.x,
      toY: target.y,
      damage,
      kind: isArtillery ? 'cannonball' : uParams.attackRange > 2 ? 'arrow' : 'melee',
    });

    const splashRadius = uParams.splashRadius ?? 0;
    if (splashRadius > 0) {
      for (const other of Object.values(this.entities)) {
        if (other.id === target.id || other.id === unit.id) continue;
        if (!this.isHostileToUnit(unit, other)) continue;
        const dSplash = this.getPerimeterDistance(target.x, target.y, other);
        if (dSplash <= splashRadius) {
          const otherTerrain = this.terrainAt(Math.round(other.x), Math.round(other.y));
          const splashAtk = calculateAttack({
            attacker: unit,
            defender: other,
            attackerTerrain: unitTerrain,
            defenderTerrain: otherTerrain,
            attackerResearchedTechs: attackerTechs,
            defenderResearchedTechs: this.players[other.ownerUid]?.researchedTechs ?? [],
            params: this.parameters,
          });
          const falloff = Math.max(0.35, 1 - (dSplash / Math.max(0.1, splashRadius)) * 0.55);
          const splashDamage = Math.max(1, Math.round(splashAtk.value * 0.65 * falloff));
          other.hp = Math.max(0, other.hp - splashDamage);
          other.lastAttackerId = unit.id;
          other.lastAttackedAtTick = this.tick;
          if (other.hp <= 0 && !deadIds.includes(other.id)) {
            deadIds.push(other.id);
          }
        }
      }
    }

    if (target.hp <= 0) {
      if (!deadIds.includes(target.id)) {
        deadIds.push(target.id);
      }
      return true;
    }
    return false;
  }

  private resolveUnitSeparations(): void {
    const units = Object.values(this.entities).filter(
      (e) =>
        e.entityType === 'unit' &&
        e.hp > 0 &&
        !e.dropoffInsideBuildingId,
    );
    if (units.length < 2) return;

    const maxW = this.parameters.general.mapWidth - 1;
    const maxH = this.parameters.general.mapHeight - 1;

    for (let iter = 0; iter < 3; iter++) {
      for (let i = 0; i < units.length; i++) {
        const a = units[i];
        const radA = this.getUnitSpacingRadius(a.moduleId);
        for (let j = i + 1; j < units.length; j++) {
          const b = units[j];
          const radB = this.getUnitSpacingRadius(b.moduleId);
          const minDist = (radA + radB) * 0.5;

          let dx = b.x - a.x;
          let dy = b.y - a.y;
          let dist = Math.hypot(dx, dy);

          if (dist >= minDist) continue;

          // Deterministic tie-breaker if two units are at the exact same coordinate
          if (dist < 0.001) {
            let h = 0;
            const pairKey = a.id < b.id ? `${a.id}:${b.id}` : `${b.id}:${a.id}`;
            for (let k = 0; k < pairKey.length; k++) {
              h = (h * 33 + pairKey.charCodeAt(k)) | 0;
            }
            const ang = ((Math.abs(h) % 360) * Math.PI) / 180;
            dx = Math.cos(ang);
            dy = Math.sin(ang);
            dist = 1;
          }

          const nx = dx / dist;
          const ny = dy / dist;
          const overlap = (minDist - dist) + 0.008;
          const push = overlap * 0.52;

          const ax = clamp(a.x - nx * push, 0.15, maxW - 0.15);
          const ay = clamp(a.y - ny * push, 0.15, maxH - 0.15);
          const bx = clamp(b.x + nx * push, 0.15, maxW - 0.15);
          const by = clamp(b.y + ny * push, 0.15, maxH - 0.15);

          const aPrevX = Math.round(a.x);
          const aPrevY = Math.round(a.y);
          const aNextX = Math.round(ax);
          const aNextY = Math.round(ay);
          if (
            !this.findBlockingBuilding(ax, ay, a) &&
            !this.isImpassableAt(aNextX, aNextY) &&
            ((aPrevX === aNextX && aPrevY === aNextY) ||
              isBridgeStepAllowed(aPrevX, aPrevY, aNextX, aNextY, this.bridgeIndex))
          ) {
            const bridgeA = this.bridgeIndex.deckMap.get(tileKey(aNextX, aNextY));
            if (bridgeA) {
              const clamped = clampPositionInsideBridgeRailing(ax, ay, bridgeA);
              a.x = clamped.x;
              a.y = clamped.y;
            } else {
              a.x = ax;
              a.y = ay;
            }
          }
          const bPrevX = Math.round(b.x);
          const bPrevY = Math.round(b.y);
          const bNextX = Math.round(bx);
          const bNextY = Math.round(by);
          if (
            !this.findBlockingBuilding(bx, by, b) &&
            !this.isImpassableAt(bNextX, bNextY) &&
            ((bPrevX === bNextX && bPrevY === bNextY) ||
              isBridgeStepAllowed(bPrevX, bPrevY, bNextX, bNextY, this.bridgeIndex))
          ) {
            const bridgeB = this.bridgeIndex.deckMap.get(tileKey(bNextX, bNextY));
            if (bridgeB) {
              const clamped = clampPositionInsideBridgeRailing(bx, by, bridgeB);
              b.x = clamped.x;
              b.y = clamped.y;
            } else {
              b.x = bx;
              b.y = by;
            }
          }
        }
      }
    }
  }

  private findBlockingBuilding(
    px: number,
    py: number,
    mover?: EntityInstance,
  ): EntityInstance | null {
    for (const ent of Object.values(this.entities)) {
      if (ent.entityType !== 'building') continue;
      if (!this.isInsideBuilding(px, py, ent, 0.02)) continue;
      if (mover && mover.entityType === 'unit') {
        const bParams = this.parameters.buildings[ent.moduleId];
        if (bParams?.isGate && ent.completed && ent.gateOpen === true) {
          const sameOrAlly =
            mover.ownerUid === ent.ownerUid ||
            (mover.faction === 'enemy' && ent.faction === 'enemy') ||
            (mover.faction !== 'enemy' &&
              ent.faction !== 'enemy' &&
              resolveDiplomaticRelation(ent, mover.ownerUid, this.players) === 'ally');
          if (sameOrAlly) continue;
        }
      }
      return ent;
    }
    return null;
  }

  private findNearestPassableTile(tx: number, ty: number): { x: number; y: number } {
    const w = this.parameters.general.mapWidth;
    const h = this.parameters.general.mapHeight;
    const cx = Math.max(0, Math.min(w - 1, tx));
    const cy = Math.max(0, Math.min(h - 1, ty));
    if (!this.isImpassableAt(cx, cy)) {
      return { x: cx, y: cy };
    }
    for (let r = 1; r <= 16; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
          const nx = cx + dx;
          const ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          if (!this.isImpassableAt(nx, ny)) {
            return { x: nx, y: ny };
          }
        }
      }
    }
    return { x: cx, y: cy };
  }

  private findNearestPlainTile(
    tx: number,
    ty: number,
    avoidBuildings = true,
    avoidTileKeys?: Set<string>,
  ): { x: number; y: number } {
    const w = this.parameters.general.mapWidth;
    const h = this.parameters.general.mapHeight;
    const cx = Math.max(0, Math.min(w - 1, tx));
    const cy = Math.max(0, Math.min(h - 1, ty));
    const isOk = (nx: number, ny: number): boolean => {
      if (nx < 1 || ny < 1 || nx >= w - 1 || ny >= h - 1) return false;
      if (this.terrainAt(nx, ny) !== 'plain') return false;
      if (avoidTileKeys?.has(tileKey(nx, ny))) return false;
      if (avoidBuildings && this.findBlockingBuilding(nx, ny)) return false;
      return true;
    };
    if (isOk(cx, cy)) return { x: cx, y: cy };
    const maxR = Math.max(24, Math.min(48, Math.max(w, h)));
    for (let r = 1; r <= maxR; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
          const nx = cx + dx;
          const ny = cy + dy;
          if (isOk(nx, ny)) return { x: nx, y: ny };
        }
      }
    }
    return this.findNearestPassableTile(cx, cy);
  }

  private segmentCrossesImpassable(x0: number, y0: number, x1: number, y1: number): boolean {
    const dist = Math.hypot(x1 - x0, y1 - y0);
    const steps = Math.max(1, Math.ceil(dist * 2.5));
    let prevX = Math.round(x0);
    let prevY = Math.round(y0);
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const sx = Math.round(x0 + (x1 - x0) * t);
      const sy = Math.round(y0 + (y1 - y0) * t);
      if (this.isImpassableAt(sx, sy)) {
        return true;
      }
      if (sx !== prevX || sy !== prevY) {
        if (!isBridgeStepAllowed(prevX, prevY, sx, sy, this.bridgeIndex)) {
          return true;
        }
        prevX = sx;
        prevY = sy;
      }
    }
    return false;
  }

  private getFlowFieldTo(goalX: number, goalY: number): Int16Array {
    const w = this.parameters.general.mapWidth;
    const h = this.parameters.general.mapHeight;
    const gx = Math.max(0, Math.min(w - 1, goalX));
    const gy = Math.max(0, Math.min(h - 1, goalY));
    const cacheKey = `${gx},${gy}`;
    const existing = this.pathFlowCache.get(cacheKey);
    if (existing) {
      return existing;
    }

    const distField = new Int16Array(w * h);
    distField.fill(-1);
    const queue = new Uint32Array(w * h);
    let head = 0;
    let tail = 0;

    const startIdx = gy * w + gx;
    distField[startIdx] = 0;
    queue[tail++] = startIdx;

    const dirs: Array<[number, number]> = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
      [1, 1],
      [1, -1],
      [-1, 1],
      [-1, -1],
    ];

    while (head < tail) {
      const curIdx = queue[head++];
      const cx = curIdx % w;
      const cy = Math.floor(curIdx / w);
      const nextDist = distField[curIdx] + 1;

      for (const [dx, dy] of dirs) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const nIdx = ny * w + nx;
        if (distField[nIdx] !== -1) continue;
        if (this.isImpassableAt(nx, ny)) continue;
        // Enforce strict bridge side railings: flow field expands backwards (unit walks nx,ny -> cx,cy)
        if (!isBridgeStepAllowed(nx, ny, cx, cy, this.bridgeIndex)) continue;
        if (dx !== 0 && dy !== 0) {
          // Prevent diagonal corner-cutting across rivers, mountains, or impassable forests
          if (
            this.isImpassableAt(cx + dx, cy) ||
            this.isImpassableAt(cx, cy + dy)
          ) {
            continue;
          }
        }
        distField[nIdx] = nextDist;
        queue[tail++] = nIdx;
      }
    }

    if (this.pathFlowCache.size >= 24) {
      const oldest = this.pathFlowCache.keys().next().value;
      if (oldest) this.pathFlowCache.delete(oldest);
    }
    this.pathFlowCache.set(cacheKey, distField);
    return distField;
  }

  private moveUnitToward(
    unit: EntityInstance,
    destX: number,
    destY: number,
    terrain: TerrainType,
    dt: number,
  ): boolean {
    const destBlocker = this.findBlockingBuilding(destX, destY, unit);
    if (destBlocker) {
      const stand = this.getExteriorStandPoint(unit.x, unit.y, destBlocker, 0.18, unit.id);
      destX = stand.x;
      destY = stand.y;
    }

    if (this.isImpassableAt(Math.round(destX), Math.round(destY))) {
      const snapped = this.findNearestPassableTile(Math.round(destX), Math.round(destY));
      destX = snapped.x;
      destY = snapped.y;
    }

    let stepTargetX = destX;
    let stepTargetY = destY;

    // If a river, mountain, or impassable forest blocks straight-line movement, follow cached flow-field waypoint
    if (this.segmentCrossesImpassable(unit.x, unit.y, destX, destY)) {
      const w = this.parameters.general.mapWidth;
      const h = this.parameters.general.mapHeight;
      const field = this.getFlowFieldTo(Math.round(destX), Math.round(destY));
      const ux = Math.max(0, Math.min(w - 1, Math.round(unit.x)));
      const uy = Math.max(0, Math.min(h - 1, Math.round(unit.y)));
      let bestX = ux;
      let bestY = uy;
      let bestDist = field[uy * w + ux];
      if (bestDist < 0) bestDist = 30000;

      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = ux + dx;
          const ny = uy + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const d = field[ny * w + nx];
          if (d >= 0 && d < bestDist) {
            if (!isBridgeStepAllowed(ux, uy, nx, ny, this.bridgeIndex)) continue;
            if (dx !== 0 && dy !== 0) {
              if (
                this.isImpassableAt(ux + dx, uy) ||
                this.isImpassableAt(ux, uy + dy)
              ) {
                continue;
              }
            }
            bestDist = d;
            bestX = nx;
            bestY = ny;
          }
        }
      }
      if (bestX !== ux || bestY !== uy) {
        stepTargetX = bestX;
        stepTargetY = bestY;
      }
    }

    const finalDx = destX - unit.x;
    const finalDy = destY - unit.y;
    const finalDist = Math.hypot(finalDx, finalDy);
    if (finalDist <= 0.14) {
      if (
        !this.findBlockingBuilding(destX, destY, unit) &&
        !this.isImpassableAt(Math.round(destX), Math.round(destY))
      ) {
        unit.x = destX;
        unit.y = destY;
      }
      return true;
    }

    if (finalDist <= this.getUnitSpacingRadius(unit.moduleId) * 1.15) {
      const destOccupied = Object.values(this.entities).some(
        (other) =>
          other.id !== unit.id &&
          other.entityType === 'unit' &&
          other.hp > 0 &&
          !other.dropoffInsideBuildingId &&
          other.targetX == null &&
          Math.hypot(other.x - destX, other.y - destY) <
            this.getUnitSpacingRadius(other.moduleId) * 0.55,
      );
      if (destOccupied) {
        return true;
      }
    }

    const dx = stepTargetX - unit.x;
    const dy = stepTargetY - unit.y;
    const dist = Math.hypot(dx, dy);
    if (dist <= 0.01) {
      return false;
    }

    const speedRes = calculateSpeed({
      unit,
      terrain: isTerrainImpassable(terrain, this.parameters) ? 'plain' : terrain,
      researchedTechs: this.players[unit.ownerUid]?.researchedTechs ?? [],
      params: this.parameters,
    });
    const stepDist = speedRes.value * dt;
    const maxW = this.parameters.general.mapWidth - 1;
    const maxH = this.parameters.general.mapHeight - 1;

    const candX = clamp(
      stepDist >= dist ? stepTargetX : unit.x + (dx / dist) * stepDist,
      0,
      maxW,
    );
    const candY = clamp(
      stepDist >= dist ? stepTargetY : unit.y + (dy / dist) * stepDist,
      0,
      maxH,
    );

    const prevTx = Math.round(unit.x);
    const prevTy = Math.round(unit.y);
    const candTx = Math.round(candX);
    const candTy = Math.round(candY);
    const candBlocked = this.isImpassableAt(candTx, candTy);
    const candBridgeAllowed =
      (prevTx === candTx && prevTy === candTy) ||
      isBridgeStepAllowed(prevTx, prevTy, candTx, candTy, this.bridgeIndex);
    const blocker = this.findBlockingBuilding(candX, candY, unit);
    if (!blocker && !candBlocked && candBridgeAllowed) {
      const destBridge = this.bridgeIndex.deckMap.get(tileKey(candTx, candTy));
      if (destBridge) {
        const clamped = clampPositionInsideBridgeRailing(candX, candY, destBridge);
        unit.x = clamped.x;
        unit.y = clamped.y;
      } else {
        unit.x = candX;
        unit.y = candY;
      }
      return stepTargetX === destX && stepTargetY === destY && stepDist >= finalDist;
    }

    // Slide smoothly around building exterior walls, cliffs, forests, or bridge railings
    const slideXTx = Math.round(candX);
    const slideXAllowed =
      slideXTx === prevTx || isBridgeStepAllowed(prevTx, prevTy, slideXTx, prevTy, this.bridgeIndex);
    if (
      !this.findBlockingBuilding(candX, unit.y, unit) &&
      !this.isImpassableAt(slideXTx, prevTy) &&
      slideXAllowed &&
      Math.abs(candX - unit.x) > 0.005
    ) {
      const bSlideX = this.bridgeIndex.deckMap.get(tileKey(slideXTx, prevTy));
      if (bSlideX) {
        const clamped = clampPositionInsideBridgeRailing(candX, unit.y, bSlideX);
        unit.x = clamped.x;
        unit.y = clamped.y;
      } else {
        unit.x = candX;
      }
      return false;
    }
    const slideYTy = Math.round(candY);
    const slideYAllowed =
      slideYTy === prevTy || isBridgeStepAllowed(prevTx, prevTy, prevTx, slideYTy, this.bridgeIndex);
    if (
      !this.findBlockingBuilding(unit.x, candY, unit) &&
      !this.isImpassableAt(prevTx, slideYTy) &&
      slideYAllowed &&
      Math.abs(candY - unit.y) > 0.005
    ) {
      const bSlideY = this.bridgeIndex.deckMap.get(tileKey(prevTx, slideYTy));
      if (bSlideY) {
        const clamped = clampPositionInsideBridgeRailing(unit.x, candY, bSlideY);
        unit.x = clamped.x;
        unit.y = clamped.y;
      } else {
        unit.y = candY;
      }
      return false;
    }

    if (blocker) {
      this.pushUnitOutsideBuilding(unit, blocker, 0.18);
    }
    return false;
  }

  private pushEffect(effect: Omit<CombatEffect, 'id' | 'createdAt'>): void {
    this.recentEffects.push({
      ...effect,
      id: genId('fx'),
      createdAt: Date.now(),
    });
    if (this.recentEffects.length > 24) {
      this.recentEffects = this.recentEffects.slice(-24);
    }
  }
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

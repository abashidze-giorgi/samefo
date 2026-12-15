import type {
  BridgeStructure,
  EntityInstance,
  GameParameters,
  TerrainType,
  WorldSnapshot,
} from '../core/types.ts';
import {
  getEntityFootprintCells,
  resolveDiplomaticRelation,
} from '../core/parameters.ts';

/**
 * 0 = Unexplored (covered by drifting clouds)
 * 1 = Explored but currently out of vision (dimmed fog + stale remembered terrain/buildings, no live units)
 * 2 = Currently visible (live terrain, live buildings, live units)
 */
export type FogTileState = 0 | 1 | 2;

export interface FogRenderableBuilding {
  entity: EntityInstance;
  isMemoryGhost: boolean;
}

interface PersistedFogPayload {
  v: 1;
  mapW: number;
  mapH: number;
  exploredB64: string;
  overrides: Record<string, TerrainType>;
  reserves: Record<string, number>;
  buildings: Record<string, EntityInstance>;
  bridges: Record<string, BridgeStructure>;
}

const FOW_STORAGE_PREFIX = 'feodalebi_fow_v1:';
const SAVE_DEBOUNCE_MS = 12000;

/** Precomputed circular disk offsets (dx, dy pairs) per integer radius*2 key */
const diskOffsetCache = new Map<number, Int16Array>();

function getDiskOffsets(radius: number): Int16Array {
  const key = Math.max(2, Math.round(radius * 2));
  const cached = diskOffsetCache.get(key);
  if (cached) return cached;

  const r = key / 2;
  const r2 = r * r + 0.35;
  const ceilR = Math.ceil(r);
  const coords: number[] = [];
  for (let dy = -ceilR; dy <= ceilR; dy++) {
    for (let dx = -ceilR; dx <= ceilR; dx++) {
      if (dx * dx + dy * dy <= r2) {
        coords.push(dx, dy);
      }
    }
  }
  const arr = new Int16Array(coords);
  diskOffsetCache.set(key, arr);
  return arr;
}

/**
 * Computes sight radius in grid tiles for any friendly or allied unit/building.
 */
export function getEntitySightRadius(
  ent: EntityInstance,
  params: GameParameters,
): number {
  const level = Math.max(1, ent.level || 1);
  if (ent.entityType === 'building') {
    if (!ent.completed) {
      return 5.5;
    }
    const id = ent.moduleId;
    if (id === 'watchtower') return 16 + (level - 1) * 2;
    if (id === 'citadel' || id === 'fortress' || id === 'castle') {
      return 15 + (level - 1) * 1.5;
    }
    if (id === 'darbazi' || id === 'town_hall') {
      return 13 + (level - 1);
    }
    const bParams = params.buildings[id];
    if (bParams?.isGate) return 9.5;
    if (id === 'stone_wall' || id === 'palisade') return 6.5;
    if (bParams?.isFortification) return 10;
    return 9.5 + Math.min(2, (level - 1) * 0.75);
  }

  // Units
  const uParams = params.units[ent.moduleId];
  if (!uParams) return 8;
  if (uParams.branch === 'civilian') return 7.5;
  if (uParams.branch === 'ranged') return 10.5;
  if (
    uParams.branch === 'cavalry' ||
    uParams.isMounted ||
    uParams.baseSpeed >= 1.35 ||
    ent.moduleId.includes('cavalry') ||
    ent.moduleId.includes('scout')
  ) {
    return 11.5;
  }
  return 9.0;
}

function encodeBitsetBase64(grid: Uint8Array): string {
  const byteLen = Math.ceil(grid.length / 8);
  const bytes = new Uint8Array(byteLen);
  for (let i = 0; i < grid.length; i++) {
    if (grid[i] > 0) {
      bytes[i >> 3] |= 1 << (i & 7);
    }
  }
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function decodeBitsetBase64(b64: string, outGrid: Uint8Array): boolean {
  try {
    const bin = atob(b64);
    const len = outGrid.length;
    for (let i = 0; i < len; i++) {
      const byteIdx = i >> 3;
      if (byteIdx >= bin.length) break;
      if ((bin.charCodeAt(byteIdx) & (1 << (i & 7))) !== 0) {
        outGrid[i] = 1;
      }
    }
    return true;
  } catch {
    return false;
  }
}

function cloneBuildingForMemory(ent: EntityInstance): EntityInstance {
  return {
    ...ent,
    // Strip transient combat/production telemetry so stale buildings stay static
    trainingQueue: [],
    upgrading: undefined,
    researching: undefined,
  };
}

/**
 * Per-player, per-sector 3-state Fog of War & Stale Memory Manager.
 * - Tracks explored vs live vision tiles in a flat Uint8Array (0=cloud, 1=fog, 2=visible).
 * - Maintains stale remembered terrain overrides, tile reserves, buildings, and bridges
 *   so explored-but-unseen areas always show the player's last-observed state until re-scouted.
 * - Persists explored map & memory snapshot in localStorage keyed by (uid, sectorId, mapSeed).
 */
export class FogOfWarManager {
  public storageKey = '';
  public mapW = 0;
  public mapH = 0;
  /** 0 = unexplored cloud, 1 = explored fog, 2 = live vision */
  public grid: Uint8Array = new Uint8Array(0);
  /** Increments whenever visibility/exploration grid changes (triggers fog/cloud mask refresh) */
  public gridVersion = 0;
  /** Increments whenever remembered terrain overrides change (triggers terrain/minimap refresh) */
  public terrainMemoryVersion = 0;

  /** Remembered terrain overrides (only updated on visible === 2 tiles) */
  public rememberedTerrainOverrides: Record<string, TerrainType> = {};
  /** Remembered resource tile reserves (only updated on visible === 2 tiles) */
  public rememberedTileReserves: Record<string, number> = {};
  /** Remembered buildings keyed by entity ID (stale snapshot preserved in fog until re-scouted) */
  public rememberedBuildings: Record<string, EntityInstance> = {};
  /** Remembered bridges keyed by bridge ID */
  public rememberedBridges: Record<string, BridgeStructure> = {};

  private lastVisionSig = '';
  private lastVisionUpdateMs = 0;
  private dirtyForSave = false;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private cachedRenderableBuildings: FogRenderableBuilding[] = [];
  private cachedRenderableKey = '';

  public ensureWorld(
    uid: string,
    snapshot: WorldSnapshot,
  ): void {
    const mapSeed = snapshot.mapSeed ?? snapshot.parameters.mapGeneration?.seed ?? 1011;
    const nextKey = `${FOW_STORAGE_PREFIX}${uid || 'guest'}|${snapshot.regionId ?? 'r'}|${snapshot.sectorId ?? 's'}|${snapshot.mapWidth}x${snapshot.mapHeight}|${mapSeed}`;
    if (
      nextKey === this.storageKey &&
      this.mapW === snapshot.mapWidth &&
      this.mapH === snapshot.mapHeight
    ) {
      return;
    }

    // Flush previous world before switching sectors
    if (this.storageKey && this.dirtyForSave) {
      this.flushPersist();
    }

    this.storageKey = nextKey;
    this.mapW = snapshot.mapWidth;
    this.mapH = snapshot.mapHeight;
    this.grid = new Uint8Array(this.mapW * this.mapH);
    this.rememberedTerrainOverrides = {};
    this.rememberedTileReserves = {};
    this.rememberedBuildings = {};
    this.rememberedBridges = {};
    this.lastVisionSig = '';
    this.lastVisionUpdateMs = 0;
    this.cachedRenderableKey = '';
    this.dirtyForSave = false;

    this.loadPersisted();
    this.gridVersion++;
    this.terrainMemoryVersion++;
  }

  public getTileState(gx: number, gy: number): FogTileState {
    const x = Math.round(gx);
    const y = Math.round(gy);
    if (x < 0 || y < 0 || x >= this.mapW || y >= this.mapH) return 0;
    return this.grid[y * this.mapW + x] as FogTileState;
  }

  public isTileVisible(gx: number, gy: number): boolean {
    return this.getTileState(gx, gy) === 2;
  }

  public isTileExplored(gx: number, gy: number): boolean {
    return this.getTileState(gx, gy) >= 1;
  }

  /** Fast check used by terrain baker to skip baking 16x16 chunks that are 100% unexplored pure black */
  public isRectAnyExplored(x0: number, y0: number, x1: number, y1: number): boolean {
    const sx = Math.max(0, x0);
    const sy = Math.max(0, y0);
    const ex = Math.min(this.mapW, x1);
    const ey = Math.min(this.mapH, y1);
    const grid = this.grid;
    const w = this.mapW;
    for (let y = sy; y < ey; y++) {
      const row = y * w;
      for (let x = sx; x < ex; x++) {
        if (grid[row + x] > 0) return true;
      }
    }
    return false;
  }

  /**
   * Recomputes live vision circles from own + allied entities, reveals newly seen tiles,
   * and refreshes stale memory ONLY for tiles that are currently visible (state === 2).
   */
  public update(
    snapshot: WorldSnapshot,
    currentUid: string,
    nowMs: number,
  ): void {
    this.ensureWorld(currentUid, snapshot);
    if (this.mapW <= 0 || this.mapH <= 0) return;

    const params = snapshot.parameters;
    const entities = Object.values(snapshot.entities);

    // Build compact signature of friendly/allied vision providers + world changes
    const visionProviders: Array<{ cx: number; cy: number; r: number }> = [];
    let providerSig = `${snapshot.tick}|${entities.length}|${Object.keys(snapshot.terrainOverrides).length}|${snapshot.bridges?.length ?? 0}`;

    for (const ent of entities) {
      if (ent.entityType === 'unit' && ent.dropoffInsideBuildingId) continue;
      const rel = resolveDiplomaticRelation(ent, currentUid, snapshot.players);
      if (rel !== 'own' && rel !== 'ally') continue;

      const r = getEntitySightRadius(ent, params);
      const cx = Math.round(ent.x);
      const cy = Math.round(ent.y);
      visionProviders.push({ cx, cy, r });
      providerSig += `;${cx},${cy},${r}`;
    }

    // Skip redundant recomputation if nothing moved within the throttle window
    if (
      providerSig === this.lastVisionSig &&
      nowMs - this.lastVisionUpdateMs < 250
    ) {
      return;
    }
    this.lastVisionSig = providerSig;
    this.lastVisionUpdateMs = nowMs;

    const grid = this.grid;
    const total = this.mapW * this.mapH;
    const prevGrid = new Uint8Array(grid);

    // Demote previously visible (2) tiles to explored fog (1); keep unexplored (0) as 0
    for (let i = 0; i < total; i++) {
      if (grid[i] === 2) {
        grid[i] = 1;
      }
    }

    // Stamp live vision disks for every own & allied unit/building
    for (const p of visionProviders) {
      const offsets = getDiskOffsets(p.r);
      for (let k = 0; k < offsets.length; k += 2) {
        const tx = p.cx + offsets[k];
        const ty = p.cy + offsets[k + 1];
        if (tx < 0 || ty < 0 || tx >= this.mapW || ty >= this.mapH) continue;
        grid[ty * this.mapW + tx] = 2;
      }
    }

    let gridChanged = false;
    let newlyExplored = false;
    for (let i = 0; i < total; i++) {
      if (grid[i] !== prevGrid[i]) {
        gridChanged = true;
        if (prevGrid[i] === 0 && grid[i] > 0) {
          newlyExplored = true;
        }
      }
    }

    // Refresh stale memory ONLY on currently visible tiles (state === 2)
    let terrainChanged = false;
    let memoryMutated = newlyExplored;

    // 1. Terrain overrides on currently visible tiles
    //    a) Add/update overrides currently present on visible tiles
    for (const [tKey, tVal] of Object.entries(snapshot.terrainOverrides)) {
      const comma = tKey.indexOf(',');
      if (comma <= 0) continue;
      const tx = Number(tKey.slice(0, comma));
      const ty = Number(tKey.slice(comma + 1));
      if (tx < 0 || ty < 0 || tx >= this.mapW || ty >= this.mapH) continue;
      if (grid[ty * this.mapW + tx] === 2) {
        if (this.rememberedTerrainOverrides[tKey] !== tVal) {
          this.rememberedTerrainOverrides[tKey] = tVal;
          terrainChanged = true;
          memoryMutated = true;
        }
      }
    }
    //    b) Remove previously remembered overrides if the tile is currently visible and no longer overridden
    for (const tKey of Object.keys(this.rememberedTerrainOverrides)) {
      if (snapshot.terrainOverrides[tKey] !== undefined) continue;
      const comma = tKey.indexOf(',');
      if (comma <= 0) continue;
      const tx = Number(tKey.slice(0, comma));
      const ty = Number(tKey.slice(comma + 1));
      if (tx < 0 || ty < 0 || tx >= this.mapW || ty >= this.mapH) continue;
      if (grid[ty * this.mapW + tx] === 2) {
        delete this.rememberedTerrainOverrides[tKey];
        terrainChanged = true;
        memoryMutated = true;
      }
    }

    // 2. Resource tile reserves on currently visible tiles
    if (snapshot.tileReserves) {
      for (const [rKey, rVal] of Object.entries(snapshot.tileReserves)) {
        const comma = rKey.indexOf(',');
        if (comma <= 0) continue;
        const tx = Number(rKey.slice(0, comma));
        const ty = Number(rKey.slice(comma + 1));
        if (tx < 0 || ty < 0 || tx >= this.mapW || ty >= this.mapH) continue;
        if (grid[ty * this.mapW + tx] === 2) {
          if (this.rememberedTileReserves[rKey] !== rVal) {
            this.rememberedTileReserves[rKey] = rVal;
            memoryMutated = true;
          }
        }
      }
      for (const rKey of Object.keys(this.rememberedTileReserves)) {
        if (snapshot.tileReserves[rKey] !== undefined) continue;
        const comma = rKey.indexOf(',');
        if (comma <= 0) continue;
        const tx = Number(rKey.slice(0, comma));
        const ty = Number(rKey.slice(comma + 1));
        if (tx < 0 || ty < 0 || tx >= this.mapW || ty >= this.mapH) continue;
        if (grid[ty * this.mapW + tx] === 2) {
          delete this.rememberedTileReserves[rKey];
          memoryMutated = true;
        }
      }
    }

    // 3. Buildings stale memory snapshot
    const liveBuildingIds = new Set<string>();
    const isFootprintAnyVisible = (ent: EntityInstance): boolean => {
      const bp = params.buildings[ent.moduleId];
      const cells = getEntityFootprintCells(
        Math.round(ent.x),
        Math.round(ent.y),
        bp,
        ent.orientation,
      );
      for (const c of cells) {
        if (c.x >= 0 && c.y >= 0 && c.x < this.mapW && c.y < this.mapH) {
          if (grid[c.y * this.mapW + c.x] === 2) return true;
        }
      }
      return false;
    };

    for (const ent of entities) {
      if (ent.entityType !== 'building') continue;
      liveBuildingIds.add(ent.id);
      if (isFootprintAnyVisible(ent)) {
        const prev = this.rememberedBuildings[ent.id];
        const changed =
          !prev ||
          prev.level !== ent.level ||
          prev.completed !== ent.completed ||
          Math.abs(prev.buildProgress - ent.buildProgress) > 0.05 ||
          prev.gateOpen !== ent.gateOpen ||
          prev.ownerUid !== ent.ownerUid ||
          prev.moduleId !== ent.moduleId ||
          Math.abs(prev.hp - ent.hp) > 1;
        if (changed) {
          this.rememberedBuildings[ent.id] = cloneBuildingForMemory(ent);
          memoryMutated = true;
        }
      }
    }

    // Remove destroyed/deleted buildings from memory ONLY once player actually looks at their spot again!
    for (const [memId, memEnt] of Object.entries(this.rememberedBuildings)) {
      if (liveBuildingIds.has(memId)) continue;
      const bp = params.buildings[memEnt.moduleId];
      const cells = getEntityFootprintCells(
        Math.round(memEnt.x),
        Math.round(memEnt.y),
        bp,
        memEnt.orientation,
      );
      // Clear if center or any footprint cell is currently visible
      const cx = Math.round(memEnt.x);
      const cy = Math.round(memEnt.y);
      const centerVis =
        cx >= 0 && cy >= 0 && cx < this.mapW && cy < this.mapH && grid[cy * this.mapW + cx] === 2;
      const anyVis =
        centerVis ||
        cells.some(
          (c) =>
            c.x >= 0 &&
            c.y >= 0 &&
            c.x < this.mapW &&
            c.y < this.mapH &&
            grid[c.y * this.mapW + c.x] === 2,
        );
      if (anyVis) {
        delete this.rememberedBuildings[memId];
        memoryMutated = true;
      }
    }

    // 4. Bridges stale memory snapshot
    const liveBridges = snapshot.bridges ?? [];
    const liveBridgeIds = new Set<string>();
    const isBridgeVisible = (br: BridgeStructure): boolean => {
      if (br.deckTiles && br.deckTiles.length > 0) {
        if (br.deckTiles.some((t) => this.isTileVisible(t.x, t.y))) return true;
      }
      return (
        this.isTileVisible(br.bankA.x, br.bankA.y) ||
        this.isTileVisible(br.bankB.x, br.bankB.y) ||
        this.isTileVisible((br.bankA.x + br.bankB.x) * 0.5, (br.bankA.y + br.bankB.y) * 0.5)
      );
    };

    for (const br of liveBridges) {
      liveBridgeIds.add(br.id);
      if (isBridgeVisible(br)) {
        const prev = this.rememberedBridges[br.id];
        if (
          !prev ||
          prev.material !== br.material ||
          prev.widthTier !== br.widthTier ||
          prev.completed !== br.completed ||
          Math.abs(prev.buildProgress - br.buildProgress) > 0.05 ||
          prev.deckTiles.length !== br.deckTiles.length ||
          Boolean(prev.widening) !== Boolean(br.widening) ||
          Math.abs((prev.widening?.buildProgress ?? 0) - (br.widening?.buildProgress ?? 0)) > 0.05
        ) {
          this.rememberedBridges[br.id] = {
            ...br,
            deckTiles: br.deckTiles.map((t) => ({ ...t })),
            portalTilesA: br.portalTilesA.map((t) => ({ ...t })),
            portalTilesB: br.portalTilesB.map((t) => ({ ...t })),
            widening: br.widening
              ? {
                  ...br.widening,
                  deckTiles: br.widening.deckTiles.map((t) => ({ ...t })),
                  portalTilesA: br.widening.portalTilesA.map((t) => ({ ...t })),
                  portalTilesB: br.widening.portalTilesB.map((t) => ({ ...t })),
                }
              : null,
          };
          memoryMutated = true;
        }
      }
    }
    for (const [brId, memBr] of Object.entries(this.rememberedBridges)) {
      if (liveBridgeIds.has(brId)) continue;
      if (isBridgeVisible(memBr)) {
        delete this.rememberedBridges[brId];
        memoryMutated = true;
      }
    }

    if (gridChanged) {
      this.gridVersion++;
    }
    if (terrainChanged) {
      this.terrainMemoryVersion++;
    }
    if (gridChanged || memoryMutated) {
      this.cachedRenderableKey = '';
    }
    if (memoryMutated) {
      this.schedulePersist();
    }
  }

  /**
   * Returns all buildings the player should currently see:
   * - Live buildings touching any currently visible tile (isMemoryGhost = false)
   * - Stale remembered buildings in explored-but-unseen fog (isMemoryGhost = true)
   * - Never reveals buildings in unexplored clouds or newly built unseen enemy buildings!
   */
  public getRenderableBuildings(snapshot: WorldSnapshot): FogRenderableBuilding[] {
    const cacheKey = `${this.gridVersion}|${snapshot.tick}`;
    if (this.cachedRenderableKey === cacheKey) {
      return this.cachedRenderableBuildings;
    }
    const params = snapshot.parameters;
    const out: FogRenderableBuilding[] = [];
    const addedIds = new Set<string>();

    // Live visible buildings
    for (const ent of Object.values(snapshot.entities)) {
      if (ent.entityType !== 'building') continue;
      const bp = params.buildings[ent.moduleId];
      const cells = getEntityFootprintCells(
        Math.round(ent.x),
        Math.round(ent.y),
        bp,
        ent.orientation,
      );
      const anyVisible = cells.some((c) => this.isTileVisible(c.x, c.y));
      if (anyVisible) {
        out.push({ entity: ent, isMemoryGhost: false });
        addedIds.add(ent.id);
      }
    }

    // Stale remembered buildings in explored-but-unseen fog
    for (const [memId, memEnt] of Object.entries(this.rememberedBuildings)) {
      if (addedIds.has(memId)) continue;
      const bp = params.buildings[memEnt.moduleId];
      const cells = getEntityFootprintCells(
        Math.round(memEnt.x),
        Math.round(memEnt.y),
        bp,
        memEnt.orientation,
      );
      const anyExplored =
        this.isTileExplored(memEnt.x, memEnt.y) ||
        cells.some((c) => this.isTileExplored(c.x, c.y));
      if (anyExplored) {
        out.push({ entity: memEnt, isMemoryGhost: true });
        addedIds.add(memId);
      }
    }

    this.cachedRenderableBuildings = out;
    this.cachedRenderableKey = cacheKey;
    return out;
  }

  /**
   * Returns bridges visible or remembered in fog.
   */
  public getRenderableBridges(snapshot: WorldSnapshot): BridgeStructure[] {
    const out: BridgeStructure[] = [];
    const seen = new Set<string>();
    for (const br of snapshot.bridges ?? []) {
      const visible =
        (br.deckTiles && br.deckTiles.some((t) => this.isTileVisible(t.x, t.y))) ||
        this.isTileVisible(br.bankA.x, br.bankA.y) ||
        this.isTileVisible(br.bankB.x, br.bankB.y);
      if (visible) {
        out.push(br);
        seen.add(br.id);
      }
    }
    for (const [id, memBr] of Object.entries(this.rememberedBridges)) {
      if (seen.has(id)) continue;
      const explored =
        (memBr.deckTiles && memBr.deckTiles.some((t) => this.isTileExplored(t.x, t.y))) ||
        this.isTileExplored(memBr.bankA.x, memBr.bankA.y) ||
        this.isTileExplored(memBr.bankB.x, memBr.bankB.y);
      if (explored) {
        out.push(memBr);
      }
    }
    return out;
  }

  /**
   * Returns true if a live entity is currently visible to the player (units require live vision === 2).
   */
  public isEntityVisibleLive(
    ent: EntityInstance,
    params: GameParameters,
  ): boolean {
    if (ent.entityType === 'unit') {
      return this.isTileVisible(ent.x, ent.y);
    }
    const bp = params.buildings[ent.moduleId];
    const cells = getEntityFootprintCells(
      Math.round(ent.x),
      Math.round(ent.y),
      bp,
      ent.orientation,
    );
    return cells.some((c) => this.isTileVisible(c.x, c.y));
  }

  private schedulePersist(): void {
    this.dirtyForSave = true;
    if (this.saveTimer !== null) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      const win = typeof window !== 'undefined' ? (window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }) : null;
      if (win && typeof win.requestIdleCallback === 'function') {
        win.requestIdleCallback(() => this.flushPersist(), { timeout: 2500 });
      } else {
        this.flushPersist();
      }
    }, SAVE_DEBOUNCE_MS);
  }

  public flushPersist(): void {
    if (!this.dirtyForSave || !this.storageKey || typeof localStorage === 'undefined') return;
    this.dirtyForSave = false;
    try {
      const payload: PersistedFogPayload = {
        v: 1,
        mapW: this.mapW,
        mapH: this.mapH,
        exploredB64: encodeBitsetBase64(this.grid),
        overrides: this.rememberedTerrainOverrides,
        reserves: this.rememberedTileReserves,
        buildings: this.rememberedBuildings,
        bridges: this.rememberedBridges,
      };
      localStorage.setItem(this.storageKey, JSON.stringify(payload));
    } catch {
      // Ignore storage quota errors gracefully
    }
  }

  private loadPersisted(): void {
    if (!this.storageKey || typeof localStorage === 'undefined') return;
    try {
      const raw = localStorage.getItem(this.storageKey);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<PersistedFogPayload>;
      if (
        parsed.v !== 1 ||
        parsed.mapW !== this.mapW ||
        parsed.mapH !== this.mapH ||
        typeof parsed.exploredB64 !== 'string'
      ) {
        return;
      }
      decodeBitsetBase64(parsed.exploredB64, this.grid);
      if (parsed.overrides && typeof parsed.overrides === 'object') {
        this.rememberedTerrainOverrides = { ...parsed.overrides };
      }
      if (parsed.reserves && typeof parsed.reserves === 'object') {
        this.rememberedTileReserves = { ...parsed.reserves };
      }
      if (parsed.buildings && typeof parsed.buildings === 'object') {
        this.rememberedBuildings = { ...parsed.buildings };
      }
      if (parsed.bridges && typeof parsed.bridges === 'object') {
        this.rememberedBridges = { ...parsed.bridges };
      }
    } catch {
      // Corrupt entry — start fresh
    }
  }

  /**
   * Clears explored tiles, remembered terrain overrides, remembered buildings, and bridges
   * for the active sector both in memory and in localStorage (used on genuine estate resets/relocations).
   */
  public resetCurrentSectorMemory(): void {
    if (this.saveTimer !== null) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    this.dirtyForSave = false;
    if (this.storageKey && typeof localStorage !== 'undefined') {
      try {
        localStorage.removeItem(this.storageKey);
      } catch {
        // Ignore storage errors
      }
    }
    this.grid = new Uint8Array(Math.max(0, this.mapW * this.mapH));
    this.rememberedTerrainOverrides = {};
    this.rememberedTileReserves = {};
    this.rememberedBuildings = {};
    this.rememberedBridges = {};
    this.lastVisionSig = '';
    this.lastVisionUpdateMs = 0;
    this.cachedRenderableKey = '';
    this.cachedRenderableBuildings = [];
    this.gridVersion++;
    this.terrainMemoryVersion++;
  }

  public dispose(): void {
    if (this.saveTimer !== null) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    this.flushPersist();
  }
}

/**
 * Removes all persisted Fog of War entries in localStorage for a specific player & sector.
 * Keeps fog memory strictly synchronized when an estate genuinely resets or relocates.
 */
export function clearPersistedFogForSector(uid: string, sectorId: string): void {
  if (!sectorId || typeof localStorage === 'undefined') return;
  try {
    const userPrefix = `${FOW_STORAGE_PREFIX}${uid || 'guest'}|`;
    const sectorNeedle = `|${sectorId}|`;
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith(userPrefix) && key.includes(sectorNeedle)) {
        keysToRemove.push(key);
      }
    }
    for (const key of keysToRemove) {
      localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage access errors
  }
}

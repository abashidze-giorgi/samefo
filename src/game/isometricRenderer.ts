import {
  CombatEffect,
  EntityInstance,
  GameParameters,
  GateOrientation,
  MineOreVisual,
  RoadBuildOrder,
  TerrainType,
  WorldProjectile,
  WorldSnapshot,
} from '../core/types.ts';
import {
  getBuildingEffectiveHealing,
  getBuildingFootprint,
  getBuildingWallBounds,
  getDiplomaticColor,
  getEntityFootprintCells,
  getGateEntranceRoadCells,
  getUnitEffectiveRange,
  getUnitEffectiveReloadSec,
  getUnitMinAttackRange,
  hasTightBuildingWallBounds,
  resolveDiplomaticRelation,
} from '../core/parameters.ts';
import {
  getBaseTerrainGrid,
  getEffectiveTerrainAt,
  getEffectiveTerrainFromGrid,
  getInitialTileReserve,
  getRemainingTileReserve,
} from '../core/map/defaultTerrain.ts';
import { drawVisibleTerrainChunks } from './terrainCanvasBaker.ts';
import { renderBridgeBlueprint, renderMapBridges } from './bridgeRenderer.ts';
import type { BridgeBlueprintResult } from '../core/map/bridges.ts';
import type { LineBlueprintPlan } from '../core/map/lineBlueprint.ts';
import type { BridgeGridPoint, BridgeMaterial } from '../core/types.ts';
import type { FogOfWarManager } from './fogOfWar.ts';
import { renderFogAndCloudsOverlay } from './fogOfWarRenderer.ts';
import {
  getBuildingSprite,
  getForestTreeSprites,
  getPalisadePartSprite,
  getStoneWallPartSprite,
  getUnitSprite,
  type LoadedForestTreeSprites,
} from './spriteManager.ts';
import {
  resolveBuildingSpriteState,
  resolveEntityDirection8,
  resolveUnitActionSubState,
  resolveUnitSpriteState,
  type SpriteDirection8,
} from './spritePathResolver.ts';
import {
  type FarmFenceBounds,
  type FarmWheatTileData,
  buildBuildingOwnerByTile,
  collectCompletedFarmWheatTiles,
  getFarmFenceBounds,
} from './farmWheatField.ts';
import {
  getBakedWheatStamp,
  WHEAT_BAKER_SCALE,
  WHEAT_STAMP_H,
  WHEAT_STAMP_ORIGIN_X,
  WHEAT_STAMP_ORIGIN_Y,
  WHEAT_STAMP_W,
} from './wheatTileBaker.ts';

export const ISO_TILE_W = 64;
export const ISO_TILE_H = 32;

/** Cossacks human reference height at zoom=1 (1.0H) */
export const HUMAN_REF_HEIGHT_PX = 19;

export interface CameraState {
  offsetX: number;
  offsetY: number;
  zoom: number;
}

export function gridToScreen(
  gx: number,
  gy: number,
  camera: CameraState,
  canvasWidth: number,
  canvasHeight: number,
): { sx: number; sy: number } {
  const halfW = (ISO_TILE_W * camera.zoom) / 2;
  const halfH = (ISO_TILE_H * camera.zoom) / 2;
  const sx = (gx - gy) * halfW + canvasWidth / 2 + camera.offsetX;
  const sy = (gx + gy) * halfH + canvasHeight * 0.14 + camera.offsetY;
  return { sx, sy };
}

/**
 * Width-fits multi-tile isometric gate sprites (wood_gate 3x1, stone gate 4x1)
 * directly to their exact isometric footprint diamond span so outer piers/wings
 * join adjoining palisades and stone walls flush with zero green side gaps.
 */
function computeGateSpriteRect(
  moduleId: string,
  fw: number,
  fh: number,
  spriteAspect: number,
  groundAnchorY: number,
  centerSx: number,
  centerSy: number,
  z: number,
  orientation: GateOrientation = 'ew',
): { drawLeft: number; drawTop: number; drawW: number; drawH: number } {
  if (orientation === 'horiz') {
    if (moduleId === 'wood_gate') {
      // Exact 1:1 closed/open parity; outer palisade wings align flush with palisade/horiz height (37*z) & baseline (cy + 4*z)
      const drawW = 194 * z;
      const drawH = 96 * z;
      const anchor = 0.89;
      const footLift = 4.5 * z;
      return {
        drawLeft: centerSx - drawW / 2,
        drawTop: centerSy + footLift - drawH * anchor,
        drawW,
        drawH,
      };
    }
    const drawW = 258 * z;
    const drawH = drawW / Math.max(0.5, spriteAspect);
    const anchor = 0.96;
    const footLift = 11.0 * z;
    return {
      drawLeft: centerSx - drawW / 2,
      drawTop: centerSy + footLift - drawH * anchor,
      drawW,
      drawH,
    };
  }
  if (orientation === 'vert') {
    if (moduleId === 'wood_gate') {
      const drawH = 136 * z;
      const drawW = drawH * Math.max(0.12, spriteAspect);
      const anchor = 0.88;
      const footLift = 51 * z;
      return {
        drawLeft: centerSx - drawW / 2,
        drawTop: centerSy + footLift - drawH * anchor,
        drawW,
        drawH,
      };
    }
    const drawH = 162 * z;
    const drawW = drawH * Math.max(0.12, spriteAspect);
    const anchor = 0.97;
    const footLift = 56 * z;
    return {
      drawLeft: centerSx - drawW / 2,
      drawTop: centerSy + footLift - drawH * anchor,
      drawW,
      drawH,
    };
  }
  if (moduleId === 'wood_gate') {
    // Stub-free 1:1 diagonal wood gate: outer palisade wings (35*z tall) align flush with palisade/iso (37*z) & exact 3-tile slope
    const drawW = 114 * z;
    const drawH = 98 * z;
    return {
      drawLeft: centerSx - drawW / 2,
      drawTop: centerSy + 4.0 * z - drawH * 0.715,
      drawW,
      drawH,
    };
  }
  const footprintScreenW = (fw + fh) * (ISO_TILE_W * 0.5) * z;
  const drawW = footprintScreenW * 1.04;
  const drawH = drawW / Math.max(0.5, spriteAspect);
  const footLift = ((fw + fh) * (ISO_TILE_H * 0.25) + 1.5) * z;
  return {
    drawLeft: centerSx - drawW / 2,
    drawTop: centerSy + footLift - drawH * groundAnchorY,
    drawW,
    drawH,
  };
}

export function screenToGrid(
  sx: number,
  sy: number,
  camera: CameraState,
  canvasWidth: number,
  canvasHeight: number,
): { gx: number; gy: number } {
  const halfW = (ISO_TILE_W * camera.zoom) / 2;
  const halfH = (ISO_TILE_H * camera.zoom) / 2;
  const rx = sx - canvasWidth / 2 - camera.offsetX;
  const ry = sy - canvasHeight * 0.14 - camera.offsetY;
  const gx = (rx / halfW + ry / halfH) / 2;
  const gy = (ry / halfH - rx / halfW) / 2;
  return { gx, gy };
}

export interface RenderOptions {
  snapshot: WorldSnapshot;
  camera: CameraState;
  selectedIds: Set<string>;
  hoverTile: { x: number; y: number } | null;
  placementPreview?: {
    moduleId: string;
    entityType: 'building' | 'unit';
    footprintW: number;
    footprintH: number;
    valid: boolean;
    label: string;
    /** Optional snapped tile center (e.g. 2x2 ore deposit center for unified mine placement) */
    gx?: number;
    gy?: number;
    orientation?: GateOrientation;
    pinned?: boolean;
    regionalStyle?: string;
  } | null;
  roadPreview?: {
    action: 'build_or_upgrade' | 'delete';
    valid: boolean;
  } | null;
  bridgeBlueprintPreview?: {
    bankA: BridgeGridPoint | null;
    bankAValid: boolean;
    blueprint: BridgeBlueprintResult | null;
    material: BridgeMaterial;
  } | null;
  lineBlueprintPreview?: {
    mode: 'road' | 'wall';
    targetId: string;
    waypoints: Array<{ x: number; y: number }>;
    pinnedPlan: LineBlueprintPlan | null;
    cursorPreviewPlan: LineBlueprintPlan | null;
    label: string;
  } | null;
  selectedBridgeId?: string | null;
  editorMode: boolean;
  currentUid: string;
  selectionBox?: { x1: number; y1: number; x2: number; y2: number } | null;
  rallyPlacementBuildingId?: string | null;
  fogOfWar?: FogOfWarManager | null;
  /** True when the bottom hardware WebGL2 canvas already rendered backdrop & terrain chunks */
  skipTerrainAndBackdrop?: boolean;
  /** True when the top hardware WebGL2 canvas renders the GPU GLSL Fog of War overlay */
  skipFogOverlay?: boolean;
  /** True when the marquee selection box is rendered above the WebGL2 fog canvas */
  skipSelectionBox?: boolean;
}

interface CachedPropStamp {
  canvas: HTMLCanvasElement;
  w: number;
  h: number;
  ax: number;
  ay: number;
}

const PROP_STAMP_ZOOM = 1.5;
const propStampCache = new Map<string, CachedPropStamp>();
let cachedForestSpriteVersion = -1;
let reusableOccupiedMask = new Uint8Array(0);

function getOrBakePropStamp(
  terrain: 'forest' | 'quarry' | 'gold_deposit' | 'coal_deposit' | 'iron_deposit',
  gx: number,
  gy: number,
  reserveRatio: number,
): CachedPropStamp {
  const isForest = terrain === 'forest';
  const treeSprites = isForest ? getForestTreeSprites() : null;
  if (isForest && treeSprites && treeSprites.version !== cachedForestSpriteVersion) {
    // Evict older procedural/partial forest stamps as photorealistic tree sprites finish loading
    for (const k of Array.from(propStampCache.keys())) {
      if (k.startsWith('forest|')) propStampCache.delete(k);
    }
    cachedForestSpriteVersion = treeSprites.version;
  }

  const tier =
    isForest
      ? reserveRatio > 0.66
        ? 2
        : reserveRatio > 0.33
          ? 1
          : 0
      : terrain === 'quarry'
        ? reserveRatio > 0.66
          ? 2
          : reserveRatio > 0.33
            ? 1
            : 0
        : 0;
  const variantCount = isForest ? 16 : terrain === 'quarry' ? 8 : 4;
  const variant = ((gx * 73 + gy * 137) & 0x7fffffff) % variantCount;
  const key = isForest
    ? `${terrain}|${variant}|${tier}|t${treeSprites?.version ?? 0}`
    : `${terrain}|${variant}|${tier}`;
  const cached = propStampCache.get(key);
  if (cached) return cached;

  const w = isForest ? 228 : 124;
  const h = isForest ? 208 : 96;
  const ax = isForest ? 114 : 62;
  const ay = isForest ? 156 : 62;

  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const sctx = c.getContext('2d')!;
  sctx.imageSmoothingEnabled = true;
  sctx.imageSmoothingQuality = 'high';
  const synthGx = variant * 7 + 3;
  const synthGy = variant * 11 + 5;
  const ratioRep = tier === 2 ? 1.0 : tier === 1 ? 0.5 : 0.15;

  if (terrain === 'forest') {
    drawColchianForestCluster(sctx, ax, ay, PROP_STAMP_ZOOM, synthGx, synthGy, ratioRep, treeSprites ?? undefined);
  } else if (terrain === 'quarry') {
    drawLimestoneQuarry(sctx, ax, ay, PROP_STAMP_ZOOM, synthGx, synthGy, ratioRep);
  } else if (terrain === 'gold_deposit') {
    drawOreDepositOutcrop(sctx, ax, ay, PROP_STAMP_ZOOM, synthGx, synthGy, 'gold');
  } else if (terrain === 'coal_deposit') {
    drawOreDepositOutcrop(sctx, ax, ay, PROP_STAMP_ZOOM, synthGx, synthGy, 'coal');
  } else {
    drawOreDepositOutcrop(sctx, ax, ay, PROP_STAMP_ZOOM, synthGx, synthGy, 'iron');
  }

  const stamp: CachedPropStamp = { canvas: c, w, h, ax, ay };
  propStampCache.set(key, stamp);
  return stamp;
}

type RenderQueueItem =
  | {
      kind: 'prop';
      depth: number;
      gx: number;
      gy: number;
      terrain: TerrainType;
      reserveRatio: number;
      neighborMask?: number;
    }
  | {
      kind: 'wheat_tile';
      depth: number;
      wheat: FarmWheatTileData;
    }
  | {
      kind: 'entity';
      depth: number;
      entity: EntityInstance;
      renderX: number;
      renderY: number;
      motion?: UnitMotionSample;
      isFogMemory?: boolean;
    };

export function renderIsometricWorld(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  opts: RenderOptions,
): void {
  const { snapshot, camera, selectedIds, hoverTile, placementPreview, roadPreview, editorMode, currentUid } = opts;
  const params = snapshot.parameters;
  const mapW = snapshot.mapWidth;
  const mapH = snapshot.mapHeight;
  const z = camera.zoom;
  const nowSec = performance.now() / 1000;

  const activeFog = !editorMode ? (opts.fogOfWar ?? null) : null;
  const effectiveTerrainOverrides = activeFog
    ? activeFog.rememberedTerrainOverrides
    : snapshot.terrainOverrides;
  const effectiveTileReserves = activeFog
    ? activeFog.rememberedTileReserves
    : snapshot.tileReserves;

  // 1 & 2. Backdrop + pre-baked 16x16 terrain chunks (offloaded to bottom WebGL2 GPU canvas when available)
  if (opts.skipTerrainAndBackdrop) {
    ctx.clearRect(0, 0, width, height);
  } else {
    if (activeFog) {
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, width, height);
    } else {
      const bgGrad = ctx.createRadialGradient(
        width * 0.5,
        height * 0.44,
        80,
        width * 0.5,
        height * 0.5,
        Math.max(width, height) * 0.82,
      );
      bgGrad.addColorStop(0, '#1D291C');
      bgGrad.addColorStop(1, '#0F1510');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, width, height);
    }
    drawVisibleTerrainChunks(
      ctx,
      width,
      height,
      camera,
      snapshot,
      effectiveTerrainOverrides,
      activeFog ? (x0, y0, x1, y1) => activeFog.isRectAnyExplored(x0, y0, x1, y1) : undefined,
    );
  }

  const mapSeed = snapshot.mapSeed ?? params.mapGeneration?.seed ?? 1011;
  const genConfig = params.mapGeneration;
  const regionId = snapshot.regionId;
  const sectorId = snapshot.sectorId;
  const baseTerrainGrid = getBaseTerrainGrid(mapW, mapH, mapSeed, genConfig, regionId, sectorId);
  const hasTerrainOverrides = Object.keys(effectiveTerrainOverrides).length > 0;

  // 3. Subtle placement / road footprint preview (supports mobile pinned blueprints even when hoverTile is null)
  if (placementPreview || (hoverTile && (roadPreview || editorMode))) {
    const fw = placementPreview ? placementPreview.footprintW : 1;
    const fh = placementPreview ? placementPreview.footprintH : 1;
    const isRoadDelete = roadPreview?.action === 'delete';
    const isValid = placementPreview
      ? placementPreview.valid
      : roadPreview
        ? roadPreview.valid
        : true;
    const fillCol = roadPreview
      ? isValid
        ? isRoadDelete
          ? 'rgba(239, 68, 68, 0.34)'
          : 'rgba(218, 175, 58, 0.34)'
        : 'rgba(220, 38, 38, 0.36)'
      : placementPreview
        ? placementPreview.valid
          ? placementPreview.pinned
            ? 'rgba(34, 197, 94, 0.32)'
            : 'rgba(218, 175, 58, 0.30)'
          : 'rgba(220, 38, 38, 0.38)'
        : 'rgba(242, 233, 216, 0.16)';
    const strokeCol = roadPreview
      ? isValid
        ? isRoadDelete
          ? '#FCA5A5'
          : '#F0C952'
        : '#EF4444'
      : placementPreview
        ? placementPreview.valid
          ? placementPreview.pinned
            ? '#4ADE80'
            : '#F0C952'
          : '#EF4444'
        : 'rgba(242, 233, 216, 0.72)';

    const previewGx = placementPreview?.gx ?? hoverTile?.x ?? 0;
    const previewGy = placementPreview?.gy ?? hoverTile?.y ?? 0;

    if (
      placementPreview?.entityType === 'building' &&
      hasTightBuildingWallBounds(placementPreview.moduleId)
    ) {
      const wallBounds = getBuildingWallBounds(
        previewGx,
        previewGy,
        placementPreview.moduleId,
        params.buildings[placementPreview.moduleId],
        placementPreview.orientation,
      );
      drawBoundsOutline(
        ctx,
        wallBounds.minX,
        wallBounds.maxX,
        wallBounds.minY,
        wallBounds.maxY,
        camera,
        width,
        height,
        fillCol,
        strokeCol,
        placementPreview.pinned ? 2.6 : 2,
      );
    } else {
      const previewGateParams = placementPreview?.moduleId
        ? params.buildings[placementPreview.moduleId]
        : undefined;
      drawEntityFootprintHighlight(
        ctx,
        previewGx,
        previewGy,
        previewGateParams,
        placementPreview?.orientation,
        fw,
        fh,
        camera,
        width,
        height,
        fillCol,
        strokeCol,
        placementPreview?.pinned ? 2.6 : 2,
      );
      if (previewGateParams?.isGate && placementPreview?.orientation) {
        const { archTiles, entrances } = getGateEntranceRoadCells(
          previewGx,
          previewGy,
          placementPreview.orientation,
          previewGateParams.footprintW ?? 3,
          previewGateParams.footprintH ?? 1,
        );
        const roadFill = placementPreview.valid
          ? 'rgba(214, 179, 108, 0.36)'
          : 'rgba(239, 68, 68, 0.18)';
        const roadStroke = placementPreview.valid
          ? 'rgba(245, 208, 122, 0.90)'
          : 'rgba(248, 113, 113, 0.55)';
        for (const ec of entrances) {
          drawFootprintOutline(
            ctx,
            ec.x,
            ec.y,
            1,
            1,
            camera,
            width,
            height,
            roadFill,
            roadStroke,
            1.6,
          );
        }
        // Highlight center archway passage lane(s) distinctly from flanking solid piers
        for (const at of archTiles) {
          drawFootprintOutline(
            ctx,
            at.x,
            at.y,
            1,
            1,
            camera,
            width,
            height,
            placementPreview.valid ? 'rgba(74, 222, 128, 0.28)' : 'rgba(239, 68, 68, 0.22)',
            placementPreview.valid ? '#86EFAC' : '#FCA5A5',
            1.8,
          );
        }
      }
    }

    // Translucent building sprite preview so players can inspect exact orientation & fit before confirming
    if (placementPreview && placementPreview.entityType === 'building') {
      const previewBParams = params.buildings[placementPreview.moduleId];
      const previewSubState =
        previewBParams?.isGate &&
        (placementPreview.orientation === 'horiz' || placementPreview.orientation === 'vert')
          ? placementPreview.orientation
          : null;
      const previewSprite = getBuildingSprite(
        placementPreview.regionalStyle ?? 'adjara',
        placementPreview.moduleId,
        'active',
        previewSubState,
      );
      if (previewSprite && previewBParams) {
        const z = camera.zoom;
        const aspect = previewSprite.width / Math.max(1, previewSprite.height);
        let anchorGx = previewGx;
        let anchorGy = previewGy;
        if (previewBParams.isGate) {
          const gateCells = getEntityFootprintCells(
            Math.round(previewGx),
            Math.round(previewGy),
            previewBParams,
            placementPreview.orientation,
          );
          if (gateCells.length > 0) {
            anchorGx = gateCells.reduce((s, c) => s + c.x, 0) / gateCells.length;
            anchorGy = gateCells.reduce((s, c) => s + c.y, 0) / gateCells.length;
          }
        }
        const centerPt = gridToScreen(anchorGx, anchorGy, camera, width, height);
        let drawW: number;
        let drawH: number;
        let drawLeft: number;
        let drawTop: number;
        if (previewBParams.isGate) {
          const rect = computeGateSpriteRect(
            placementPreview.moduleId,
            fw,
            fh,
            aspect,
            previewSprite.spec.groundAnchorY,
            centerPt.sx,
            centerPt.sy,
            z,
            placementPreview.orientation ?? 'ew',
          );
          drawLeft = rect.drawLeft;
          drawTop = rect.drawTop;
          drawW = rect.drawW;
          drawH = rect.drawH;
        } else {
          const targetH = HUMAN_REF_HEIGHT_PX * z * (previewBParams.visualScale ?? 4.0);
          drawH = targetH;
          drawW = drawH * aspect;
          const footLift =
            placementPreview.moduleId === 'watchtower'
              ? 13.5 * z
              : (fw + fh) * 3.8 * z;
          drawLeft = centerPt.sx - drawW / 2;
          drawTop = centerPt.sy + footLift - drawH * previewSprite.spec.groundAnchorY;
        }
        const mirrorNS = Boolean(previewBParams.isGate && placementPreview.orientation === 'ns');

        ctx.save();
        ctx.globalAlpha = placementPreview.pinned
          ? placementPreview.valid
            ? 0.84
            : 0.56
          : placementPreview.valid
            ? 0.62
            : 0.44;
        ctx.imageSmoothingEnabled = true;
        if (mirrorNS) {
          ctx.translate(centerPt.sx, 0);
          ctx.scale(-1, 1);
          ctx.translate(-centerPt.sx, 0);
        }
        ctx.drawImage(previewSprite.canvas, drawLeft, drawTop, drawW, drawH);
        ctx.restore();
      }
      if (previewBParams && (previewBParams.healHpPerSec ?? 0) > 0) {
        const previewTechs = snapshot.players[currentUid ?? '']?.researchedTechs ?? [];
        const healCfg = getBuildingEffectiveHealing(previewBParams, 1, previewTechs, params);
        if (healCfg.healRadius > 0) {
          const halfW = (ISO_TILE_W * z) / 2;
          const halfH = (ISO_TILE_H * z) / 2;
          const auraCenter = gridToScreen(previewGx, previewGy, camera, width, height);
          ctx.save();
          ctx.fillStyle = 'rgba(34, 197, 94, 0.09)';
          ctx.strokeStyle = 'rgba(74, 222, 128, 0.72)';
          ctx.lineWidth = Math.max(1.2, 1.6 * z);
          ctx.setLineDash([6 * z, 4 * z]);
          ctx.beginPath();
          ctx.ellipse(
            auraCenter.sx,
            auraCenter.sy,
            healCfg.healRadius * Math.SQRT2 * halfW,
            healCfg.healRadius * Math.SQRT2 * halfH,
            0,
            0,
            Math.PI * 2,
          );
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }
      }
    }
  }

  // Build occupied footprint lookup so trees/rocks don't poke through buildings
  const allLiveEntities = Object.values(snapshot.entities);
  const renderableBuildings = activeFog
    ? activeFog.getRenderableBuildings(snapshot)
    : allLiveEntities
        .filter((e) => e.entityType === 'building')
        .map((entity) => ({ entity, isMemoryGhost: false }));
  const renderedBuildingEntities = renderableBuildings.map((b) => b.entity);
  const buildingOwnerByTile = buildBuildingOwnerByTile(renderedBuildingEntities, params);
  const totalTiles = mapW * mapH;
  if (reusableOccupiedMask.length !== totalTiles) {
    reusableOccupiedMask = new Uint8Array(totalTiles);
  } else {
    reusableOccupiedMask.fill(0);
  }
  for (const tileKeyStr of buildingOwnerByTile.keys()) {
    const comma = tileKeyStr.indexOf(',');
    if (comma <= 0) continue;
    const bx = Number(tileKeyStr.slice(0, comma));
    const by = Number(tileKeyStr.slice(comma + 1));
    if (bx >= 0 && by >= 0 && bx < mapW && by < mapH) {
      reusableOccupiedMask[by * mapW + bx] = 1;
    }
  }

  // 4. Unified Y-sorted render queue with strict viewport frustum culling (critical for 128x128!)
  const queue: RenderQueueItem[] = [];
  const cullPad = 120 * Math.max(0.6, z);
  const cTL = screenToGrid(-cullPad, -cullPad, camera, width, height);
  const cTR = screenToGrid(width + cullPad, -cullPad, camera, width, height);
  const cBR = screenToGrid(width + cullPad, height + cullPad, camera, width, height);
  const cBL = screenToGrid(-cullPad, height + cullPad, camera, width, height);

  const minVisX = Math.max(0, Math.floor(Math.min(cTL.gx, cTR.gx, cBR.gx, cBL.gx)) - 2);
  const maxVisX = Math.min(mapW - 1, Math.ceil(Math.max(cTL.gx, cTR.gx, cBR.gx, cBL.gx)) + 2);
  const minVisY = Math.max(0, Math.floor(Math.min(cTL.gy, cTR.gy, cBR.gy, cBL.gy)) - 2);
  const maxVisY = Math.min(mapH - 1, Math.ceil(Math.max(cTL.gy, cTR.gy, cBR.gy, cBL.gy)) + 2);

  for (let y = minVisY; y <= maxVisY; y++) {
    const rowOff = y * mapW;
    for (let x = minVisX; x <= maxVisX; x++) {
      // Skip completely unexplored tiles — they are fully covered by solid black shroud
      if (activeFog && !activeFog.isTileExplored(x, y)) {
        continue;
      }
      const terrain = getEffectiveTerrainFromGrid(
        x,
        y,
        mapW,
        mapH,
        baseTerrainGrid,
        effectiveTerrainOverrides,
        hasTerrainOverrides,
      );
      if (terrain === 'river') {
        const pos = gridToScreen(x, y, camera, width, height);
        if (pos.sx >= -cullPad && pos.sx <= width + cullPad && pos.sy >= -cullPad && pos.sy <= height + cullPad) {
          const shimmer = Math.sin(nowSec * 2.2 + x * 0.65 + y * 0.85) * 0.5 + 0.5;
          ctx.fillStyle = `rgba(218, 244, 255, ${(0.07 + shimmer * 0.13).toFixed(3)})`;
          ctx.beginPath();
          ctx.ellipse(
            pos.sx + Math.sin(nowSec * 1.4 + y * 0.8) * 3.5 * z,
            pos.sy + Math.cos(nowSec * 1.1 + x * 0.6) * 1.2 * z,
            9.5 * z,
            2.1 * z,
            0.26,
            0,
            Math.PI * 2,
          );
          ctx.fill();
        }
        continue;
      }
      if (terrain === 'bridge') {
        // Unified architectural bridges are rendered as complete spans by renderMapBridges()
        continue;
      }
      if (
        terrain !== 'forest' &&
        terrain !== 'mountain' &&
        terrain !== 'quarry' &&
        terrain !== 'gold_deposit' &&
        terrain !== 'coal_deposit' &&
        terrain !== 'iron_deposit'
      ) {
        continue;
      }
      if (reusableOccupiedMask[rowOff + x] === 1) {
        continue;
      }
      const pos = gridToScreen(x, y, camera, width, height);
      if (
        pos.sx < -cullPad ||
        pos.sx > width + cullPad ||
        pos.sy < -cullPad ||
        pos.sy > height + cullPad
      ) {
        continue;
      }
      let reserveRatio = 1;
      let neighborMask = 0;
      if (terrain === 'forest' || terrain === 'quarry') {
        const initRes = Math.max(1, getInitialTileReserve(x, y, terrain, mapSeed, params));
        const remRes = getRemainingTileReserve(
          x,
          y,
          terrain,
          effectiveTileReserves,
          mapSeed,
          params,
        );
        reserveRatio = Math.max(0, Math.min(1, remRes / initRes));
      } else if (terrain === 'mountain') {
        const isMtn = (nx: number, ny: number) =>
          nx >= 0 &&
          ny >= 0 &&
          nx < mapW &&
          ny < mapH &&
          getEffectiveTerrainFromGrid(
            nx,
            ny,
            mapW,
            mapH,
            baseTerrainGrid,
            effectiveTerrainOverrides,
            hasTerrainOverrides,
          ) === 'mountain';
        if (isMtn(x, y - 1)) neighborMask |= 1;
        if (isMtn(x + 1, y)) neighborMask |= 2;
        if (isMtn(x, y + 1)) neighborMask |= 4;
        if (isMtn(x - 1, y)) neighborMask |= 8;
      }
      queue.push({
        kind: 'prop',
        depth: x + y + (terrain === 'mountain' ? 0.16 : 0),
        gx: x,
        gy: y,
        terrain,
        reserveRatio,
        neighborMask,
      });
    }
  }

  // 4.1 Unified modular sectional wooden & stone arched bridges (drawn above river water, below units/props)
  const renderBridges = activeFog ? activeFog.getRenderableBridges(snapshot) : snapshot.bridges;
  renderMapBridges(
    ctx,
    camera,
    width,
    height,
    mapW,
    mapH,
    effectiveTerrainOverrides,
    mapSeed,
    genConfig,
    regionId,
    sectorId,
    renderBridges,
    opts.selectedBridgeId,
  );

  // 4.2 Live bank-to-bank bridge blueprint overlay (red until snapping cleanly to opposite bank, green when valid)
  if (opts.bridgeBlueprintPreview) {
    renderBridgeBlueprint(ctx, camera, width, height, {
      bankA: opts.bridgeBlueprintPreview.bankA,
      hoverTile,
      bankAValid: opts.bridgeBlueprintPreview.bankAValid,
      blueprint: opts.bridgeBlueprintPreview.blueprint,
      material: opts.bridgeBlueprintPreview.material,
    });
  }

  // 4.2a Live Start-to-End A* road & wall line blueprint (GREEN affordable prefix, RED unaffordable tail)
  if (opts.lineBlueprintPreview) {
    renderLineBlueprint(
      ctx,
      camera,
      width,
      height,
      z,
      nowSec,
      hoverTile,
      opts.lineBlueprintPreview,
    );
  }

  // 4.2b In-progress worker road construction jobs (stakes, foundation & progress bar)
  if (snapshot.roadBuilds) {
    for (const rb of Object.values(snapshot.roadBuilds)) {
      if (
        rb.gridX < minVisX ||
        rb.gridX > maxVisX ||
        rb.gridY < minVisY ||
        rb.gridY > maxVisY
      ) {
        continue;
      }
      if (activeFog && !activeFog.isTileVisible(rb.gridX, rb.gridY)) {
        continue;
      }
      drawRoadBuildOrderMarker(ctx, rb, camera, width, height, z, nowSec);
    }
  }

  const nowMs = nowSec * 1000;
  const baseTickMs = Math.max(60, Math.min(250, params.general.tickRateMs || 120));
  if (unitMotionCache.size > 800) {
    for (const id of unitMotionCache.keys()) {
      if (!snapshot.entities[id]) unitMotionCache.delete(id);
    }
  }

  // 4.3 Collect valid continuous wheat field plots around every completed farm (right up to the fence, never covering roads/water/bridges/resources/other buildings)
  const completedFarmFences: FarmFenceBounds[] = [];
  for (const ent of renderedBuildingEntities) {
    if (ent.entityType !== 'building' || ent.moduleId !== 'farm' || !ent.completed) {
      continue;
    }
    const bParams = params.buildings[ent.moduleId];
    completedFarmFences.push(
      getFarmFenceBounds(
        Math.round(ent.x),
        Math.round(ent.y),
        bParams?.visualScale ?? 3.8,
      ),
    );
  }
  const wheatRingTiles = collectCompletedFarmWheatTiles({
    snapshot: activeFog
      ? { ...snapshot, terrainOverrides: effectiveTerrainOverrides }
      : snapshot,
    allEntities: renderedBuildingEntities,
    buildingOwnerByTile,
    minVisX,
    maxVisX,
    minVisY,
    maxVisY,
  });

  // Draw plowed soil foundation for all visible/explored farm wheat tiles BEFORE depth-sorted units & stalks
  for (const wt of wheatRingTiles.values()) {
    if (activeFog && !activeFog.isTileExplored(wt.gx, wt.gy)) {
      continue;
    }
    const pos = gridToScreen(wt.gx, wt.gy, camera, width, height);
    if (
      pos.sx < -cullPad ||
      pos.sx > width + cullPad ||
      pos.sy < -cullPad ||
      pos.sy > height + cullPad
    ) {
      continue;
    }
    drawFarmWheatSoilBase(ctx, wt, z, camera, width, height);
    queue.push({
      kind: 'wheat_tile',
      depth: wt.gx + wt.gy - 0.04,
      wheat: wt,
    });
  }

  // Queue visible & stale-remembered buildings (never reveal unseen enemy buildings or unexplored buildings)
  for (const { entity: ent, isMemoryGhost } of renderableBuildings) {
    const bParams = params.buildings[ent.moduleId];
    let depthBias = 0;
    if (bParams?.isGate && (ent.orientation === 'horiz' || ent.orientation === 'vert')) {
      const gateCells = getEntityFootprintCells(
        Math.round(ent.x),
        Math.round(ent.y),
        bParams,
        ent.orientation,
      );
      if (gateCells.length > 0) {
        const avgX = gateCells.reduce((s, c) => s + c.x, 0) / gateCells.length;
        const avgY = gateCells.reduce((s, c) => s + c.y, 0) / gateCells.length;
        depthBias = avgX + avgY - (ent.x + ent.y) + 0.08;
      }
    } else {
      const fp = getBuildingFootprint(bParams, ent.orientation);
      depthBias = (fp.w + fp.h - 2) * 0.14;
    }
    queue.push({
      kind: 'entity',
      depth: ent.x + ent.y + depthBias,
      entity: ent,
      renderX: ent.x,
      renderY: ent.y,
      isFogMemory: isMemoryGhost,
    });
  }

  // Queue ONLY live units inside currently visible tiles (state === 2); units are completely hidden in fog & clouds!
  for (const ent of allLiveEntities) {
    if (ent.entityType !== 'unit') continue;
    // Hide peasants while they are temporarily inside Darbazi delivering cargo
    if (ent.dropoffInsideBuildingId) {
      continue;
    }
    const motion = updateUnitVisualMotion(ent, nowMs, baseTickMs);
    const renderX = motion.renderX;
    const renderY = motion.renderY;
    if (activeFog && !activeFog.isTileVisible(renderX, renderY)) {
      continue;
    }
    queue.push({
      kind: 'entity',
      depth: renderX + renderY,
      entity: ent,
      renderX,
      renderY,
      motion,
    });
  }

  queue.sort((a, b) => a.depth - b.depth);

  const stampScale = z / PROP_STAMP_ZOOM;
  for (const item of queue) {
    if (item.kind === 'prop') {
      const { sx, sy } = gridToScreen(item.gx, item.gy, camera, width, height);
      if (item.terrain === 'mountain') {
        drawLimestoneMountain(ctx, sx, sy, z, item.gx, item.gy, item.neighborMask ?? 0);
      } else if (
        item.terrain === 'forest' ||
        item.terrain === 'quarry' ||
        item.terrain === 'gold_deposit' ||
        item.terrain === 'coal_deposit' ||
        item.terrain === 'iron_deposit'
      ) {
        const stamp = getOrBakePropStamp(item.terrain, item.gx, item.gy, item.reserveRatio);
        ctx.drawImage(
          stamp.canvas,
          sx - stamp.ax * stampScale,
          sy - stamp.ay * stampScale,
          stamp.w * stampScale,
          stamp.h * stampScale,
        );
      }
    } else if (item.kind === 'wheat_tile') {
      drawFarmWheatStalksTile(
        ctx,
        item.wheat,
        completedFarmFences,
        z,
        camera,
        width,
        height,
        nowSec,
      );
    } else {
      const ent = item.entity;
      const { sx, sy } = gridToScreen(item.renderX, item.renderY, camera, width, height);
      if (
        sx < -220 * z ||
        sx > width + 220 * z ||
        sy < -220 * z ||
        sy > height + 220 * z
      ) {
        continue;
      }
      const isSelected = !item.isFogMemory && selectedIds.has(ent.id);
      const relation = resolveDiplomaticRelation(ent, currentUid, snapshot.players);
      const dipColor = getDiplomaticColor(relation, params, ent.color);

      if (ent.entityType === 'building') {
        drawAdjarianBuilding(
          ctx,
          sx,
          sy,
          z,
          ent,
          isSelected,
          dipColor,
          params,
          camera,
          width,
          height,
          nowSec,
          renderedBuildingEntities,
          Boolean(item.isFogMemory),
          snapshot.players[ent.ownerUid]?.researchedTechs,
        );
      } else {
        const unitTerrain = getEffectiveTerrainFromGrid(
          Math.round(item.renderX),
          Math.round(item.renderY),
          mapW,
          mapH,
          baseTerrainGrid,
          effectiveTerrainOverrides,
          hasTerrainOverrides,
        );
        const bridgeLift = unitTerrain === 'bridge' ? 5.2 * z : 0;
        drawGeorgianUnit(
          ctx,
          sx,
          sy - bridgeLift,
          z,
          ent,
          isSelected,
          dipColor,
          params,
          snapshot,
          nowSec,
          camera,
          width,
          height,
          item.motion,
          unitTerrain,
        );
      }
    }
  }

  // 4.5 Rally Point flags & dashed paths (ONLY visible while the owning building is selected!)
  for (const ent of renderedBuildingEntities) {
    if (
      ent.entityType !== 'building' ||
      !ent.completed ||
      ent.ownerUid !== currentUid ||
      !selectedIds.has(ent.id)
    ) {
      continue;
    }
    const isPlacingRally = opts.rallyPlacementBuildingId === ent.id && hoverTile != null;
    const rp = isPlacingRally
      ? { x: hoverTile!.x, y: hoverTile!.y }
      : ent.rallyPoint ?? null;
    if (!rp) continue;

    const fp = getBuildingFootprint(params.buildings[ent.moduleId], ent.orientation);
    const cScale = Math.max(0.4, Math.min(1.0, params.general.buildingCollisionScale ?? 0.72));
    const doorX = ent.x - 0.08;
    const doorY = ent.y + fp.h * 0.5 * cScale + 0.2;
    const fromPt = gridToScreen(doorX, doorY, camera, width, height);
    const toPt = gridToScreen(rp.x, rp.y, camera, width, height);
    const relation = resolveDiplomaticRelation(ent, currentUid, snapshot.players);
    const dipColor = getDiplomaticColor(relation, params, ent.color);

    drawRallyPointOverlay(
      ctx,
      fromPt.sx,
      fromPt.sy,
      toPt.sx,
      toPt.sy,
      z,
      isPlacingRally ? '#F5D36C' : dipColor,
      nowSec,
      isPlacingRally,
    );
  }

  // 5. Combat, build, repair, gather, deposit & upgrade floating effects (only in live vision!)
  for (const fx of snapshot.recentEffects) {
    if (
      activeFog &&
      !activeFog.isTileVisible(fx.toX, fx.toY) &&
      !activeFog.isTileVisible(fx.fromX, fx.fromY)
    ) {
      continue;
    }
    drawEffect(ctx, fx, camera, width, height, z);
  }

  // 5.2 Smoothly interpolated ballistic arrows & bolts in mid-flight
  if (snapshot.projectiles && snapshot.projectiles.length > 0) {
    syncProjectileRenderClock(snapshot.tick);
    for (const proj of snapshot.projectiles) {
      const midX = proj.fromX + (proj.toX - proj.fromX) * proj.progress;
      const midY = proj.fromY + (proj.toY - proj.fromY) * proj.progress;
      if (
        activeFog &&
        !activeFog.isTileVisible(midX, midY) &&
        !activeFog.isTileVisible(proj.fromX, proj.fromY) &&
        !activeFog.isTileVisible(proj.toX, proj.toY)
      ) {
        continue;
      }
      drawWorldProjectile(ctx, proj, snapshot, camera, width, height, z);
    }
  }

  // 5.5 Pure-black Fog of War overlay (offloaded to top WebGL2 GPU shader canvas when available)
  if (activeFog && !opts.skipFogOverlay) {
    renderFogAndCloudsOverlay(ctx, width, height, camera, activeFog, nowSec);
  }

  // 6. Marquee area selection box (drawn above WebGL2 fog via CSS overlay when skipSelectionBox is set)
  if (opts.selectionBox && !opts.skipSelectionBox) {
    const { x1, y1, x2, y2 } = opts.selectionBox;
    const rx = Math.min(x1, x2);
    const ry = Math.min(y1, y2);
    const rw = Math.abs(x2 - x1);
    const rh = Math.abs(y2 - y1);
    if (rw > 3 || rh > 3) {
      ctx.save();
      ctx.fillStyle = 'rgba(218, 175, 58, 0.16)';
      ctx.strokeStyle = '#F0C952';
      ctx.lineWidth = 1.5;
      ctx.fillRect(rx, ry, rw, rh);
      ctx.strokeRect(rx, ry, rw, rh);
      ctx.restore();
    }
  }
}

function drawBoundsOutline(
  ctx: CanvasRenderingContext2D,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  camera: CameraState,
  canvasWidth: number,
  canvasHeight: number,
  fillStyle: string,
  strokeStyle: string,
  lineWidth: number,
): void {
  const pTop = gridToScreen(minX, minY, camera, canvasWidth, canvasHeight);
  const pRight = gridToScreen(maxX, minY, camera, canvasWidth, canvasHeight);
  const pBottom = gridToScreen(maxX, maxY, camera, canvasWidth, canvasHeight);
  const pLeft = gridToScreen(minX, maxY, camera, canvasWidth, canvasHeight);

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(pTop.sx, pTop.sy);
  ctx.lineTo(pRight.sx, pRight.sy);
  ctx.lineTo(pBottom.sx, pBottom.sy);
  ctx.lineTo(pLeft.sx, pLeft.sy);
  ctx.closePath();
  if (fillStyle !== 'transparent') {
    ctx.fillStyle = fillStyle;
    ctx.fill();
  }
  ctx.strokeStyle = strokeStyle;
  ctx.lineWidth = lineWidth;
  ctx.stroke();
  ctx.restore();
}

function drawFootprintOutline(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  fw: number,
  fh: number,
  camera: CameraState,
  canvasWidth: number,
  canvasHeight: number,
  fillStyle: string,
  strokeStyle: string,
  lineWidth: number,
): void {
  const minX = cx - Math.floor((fw - 1) / 2) - 0.5;
  const maxX = minX + fw;
  const minY = cy - Math.floor((fh - 1) / 2) - 0.5;
  const maxY = minY + fh;
  drawBoundsOutline(
    ctx,
    minX,
    maxX,
    minY,
    maxY,
    camera,
    canvasWidth,
    canvasHeight,
    fillStyle,
    strokeStyle,
    lineWidth,
  );
}

function drawEntityFootprintHighlight(
  ctx: CanvasRenderingContext2D,
  gx: number,
  gy: number,
  bParams: GameParameters['buildings'][string] | undefined,
  orientation: GateOrientation | undefined,
  fw: number,
  fh: number,
  camera: CameraState,
  canvasWidth: number,
  canvasHeight: number,
  fillStyle: string,
  strokeStyle: string,
  lineWidth: number,
): void {
  if (bParams?.isGate && (orientation === 'horiz' || orientation === 'vert')) {
    const cells = getEntityFootprintCells(Math.round(gx), Math.round(gy), bParams, orientation);
    for (const c of cells) {
      drawFootprintOutline(
        ctx,
        c.x,
        c.y,
        1,
        1,
        camera,
        canvasWidth,
        canvasHeight,
        fillStyle,
        strokeStyle,
        lineWidth,
      );
    }
    return;
  }
  drawFootprintOutline(
    ctx,
    gx,
    gy,
    fw,
    fh,
    camera,
    canvasWidth,
    canvasHeight,
    fillStyle,
    strokeStyle,
    lineWidth,
  );
}

function tileSeed(gx: number, gy: number, salt: number): number {
  let n = Math.imul(gx + 13, 374761393) + Math.imul(gy + 31, 668265263) + salt * 19349663;
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

/**
 * Painterly multi-species Colchian woodland cluster:
 * mixes towering scalloped spruces, broad billowing oaks, slender sunlit beeches,
 * and low forest understory with crisp directional shadows matching the valley sunlight.
 */
function drawColchianForestCluster(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  z: number,
  gx: number,
  gy: number,
  reserveRatio = 1,
  treeSprites?: LoadedForestTreeSprites,
): void {
  const standingCount = reserveRatio > 0.66 ? 4 : reserveRatio > 0.33 ? 2 : 1;
  // Back-to-front isometric slots so foreground trees naturally overlap background canopies
  const slots = [
    { dx: -15, dy: -8, s: 0.96 },
    { dx: 13, dy: -6, s: 1.02 },
    { dx: -4, dy: 2, s: 1.12 },
    { dx: 10, dy: 6, s: 0.88 },
  ];

  // Draw realistic cut timber stumps for harvested slots
  for (let i = standingCount; i < 4; i++) {
    const slot = slots[i];
    const jx = (tileSeed(gx, gy, i * 3 + 1) - 0.5) * 6;
    const jy = (tileSeed(gx, gy, i * 3 + 2) - 0.5) * 4;
    const tx = cx + (slot.dx + jx) * z;
    const ty = cy + (slot.dy + jy) * z;

    // Subtle ground contact shadow around stump
    ctx.fillStyle = 'rgba(18, 24, 10, 0.34)';
    ctx.beginPath();
    ctx.ellipse(tx + 2.2 * z, ty + 0.8 * z, 4.6 * z, 2.0 * z, 0.1, 0, Math.PI * 2);
    ctx.fill();

    // Bark body
    ctx.fillStyle = '#4B3420';
    ctx.beginPath();
    ctx.moveTo(tx - 3.0 * z, ty + 1.1 * z);
    ctx.lineTo(tx - 2.3 * z, ty - 2.6 * z);
    ctx.lineTo(tx + 2.3 * z, ty - 2.6 * z);
    ctx.lineTo(tx + 3.2 * z, ty + 1.1 * z);
    ctx.closePath();
    ctx.fill();

    // Fresh pale sapwood cut top & inner heartwood ring
    ctx.fillStyle = '#D2B07E';
    ctx.beginPath();
    ctx.ellipse(tx, ty - 2.5 * z, 2.4 * z, 1.15 * z, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#A9824F';
    ctx.beginPath();
    ctx.ellipse(tx, ty - 2.5 * z, 1.3 * z, 0.58 * z, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  const anyPhotoSprite = Boolean(
    treeSprites && (treeSprites.oak || treeSprites.beech || treeSprites.spruce || treeSprites.grove),
  );

  if (anyPhotoSprite && treeSprites) {
    // 1st pass: soft layered directional ground shadows underneath the whole woodland cluster
    for (let i = 0; i < standingCount; i++) {
      const slot = slots[i];
      const jx = (tileSeed(gx, gy, i * 5 + 1) - 0.5) * 7;
      const jy = (tileSeed(gx, gy, i * 5 + 2) - 0.5) * 4.5;
      const tx = cx + (slot.dx + jx) * z;
      const ty = cy + (slot.dy + jy) * z;
      const scale = slot.s * (0.88 + tileSeed(gx, gy, i * 5 + 3) * 0.24);
      const isGroveSlot = i === 3 && tileSeed(gx, gy, i * 7 + 41) < 0.45;
      const radX = (isGroveSlot ? 12 : 18) * z * scale;
      const radY = (isGroveSlot ? 5.2 : 7.6) * z * scale;

      ctx.fillStyle = 'rgba(15, 24, 9, 0.16)';
      ctx.beginPath();
      ctx.ellipse(tx + 10.5 * z * scale, ty + 3.4 * z * scale, radX * 1.24, radY * 1.22, 0.16, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = 'rgba(12, 20, 7, 0.30)';
      ctx.beginPath();
      ctx.ellipse(tx + 7.2 * z * scale, ty + 2.2 * z * scale, radX * 0.88, radY * 0.84, 0.16, 0, Math.PI * 2);
      ctx.fill();
    }

    // 2nd pass: photorealistic mixed Georgian forest trees (Colchian oak, highland beech, Caucasian spruce, grove)
    for (let i = 0; i < standingCount; i++) {
      const slot = slots[i];
      const jx = (tileSeed(gx, gy, i * 5 + 1) - 0.5) * 7;
      const jy = (tileSeed(gx, gy, i * 5 + 2) - 0.5) * 4.5;
      const tx = cx + (slot.dx + jx) * z;
      const ty = cy + (slot.dy + jy) * z;
      const scale = slot.s * (0.88 + tileSeed(gx, gy, i * 5 + 3) * 0.24);
      const speciesRoll = tileSeed(gx, gy, i * 7 + 41);
      const flipX = tileSeed(gx, gy, i * 11 + 19) > 0.5;

      const wanted: 'oak' | 'beech' | 'spruce' | 'grove' =
        i === 3 && speciesRoll < 0.45
          ? 'grove'
          : speciesRoll > 0.68
            ? 'spruce'
            : speciesRoll > 0.32
              ? 'oak'
              : 'beech';

      const sprite =
        treeSprites[wanted] ??
        treeSprites.oak ??
        treeSprites.beech ??
        treeSprites.spruce ??
        treeSprites.grove;
      if (!sprite) continue;

      const baseTargetH =
        wanted === 'spruce'
          ? 68
          : wanted === 'beech'
            ? 64
            : wanted === 'oak'
              ? 60
              : 46;
      const targetH = baseTargetH * z * scale;
      const aspect = sprite.width / Math.max(1, sprite.height);
      const targetW = targetH * aspect;
      const drawY = ty - targetH * 0.94;

      ctx.save();
      if (flipX) {
        ctx.translate(tx, drawY);
        ctx.scale(-1, 1);
        ctx.drawImage(sprite.canvas, -targetW * 0.5, 0, targetW, targetH);
      } else {
        ctx.drawImage(sprite.canvas, tx - targetW * 0.5, drawY, targetW, targetH);
      }
      ctx.restore();
    }
    return;
  }

  for (let i = 0; i < standingCount; i++) {
    const slot = slots[i];
    const jx = (tileSeed(gx, gy, i * 5 + 1) - 0.5) * 7;
    const jy = (tileSeed(gx, gy, i * 5 + 2) - 0.5) * 4.5;
    const tx = cx + (slot.dx + jx) * z;
    const ty = cy + (slot.dy + jy) * z;
    const scale = slot.s * (0.9 + tileSeed(gx, gy, i * 5 + 3) * 0.28);
    const speciesRoll = tileSeed(gx, gy, i * 7 + 41);
    const species: 'spruce' | 'oak' | 'beech' | 'bush' =
      i === 3 && speciesRoll < 0.55
        ? 'bush'
        : speciesRoll > 0.64
          ? 'spruce'
          : speciesRoll > 0.28
            ? 'oak'
            : 'beech';

    // Crisp elongated directional ground drop shadow toward lower-right
    ctx.fillStyle = 'rgba(15, 29, 9, 0.38)';
    ctx.beginPath();
    ctx.ellipse(
      tx + (species === 'bush' ? 4 : 8.5) * z * scale,
      ty + (species === 'bush' ? 1.8 : 3.2) * z * scale,
      (species === 'bush' ? 8.5 : 14.5) * z * scale,
      (species === 'bush' ? 3.8 : 6.2) * z * scale,
      0.16,
      0,
      Math.PI * 2,
    );
    ctx.fill();

    if (species === 'bush') {
      const r = 7.2 * z * scale;
      const by = ty - 4.2 * z * scale;
      ctx.fillStyle = '#183A14';
      ctx.beginPath();
      ctx.arc(tx + 1.5 * z * scale, by + 1.2 * z * scale, r * 0.95, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#2F681D';
      ctx.beginPath();
      ctx.arc(tx - 2.6 * z * scale, by + 0.5 * z * scale, r * 0.72, 0, Math.PI * 2);
      ctx.arc(tx + 2.6 * z * scale, by + 0.6 * z * scale, r * 0.68, 0, Math.PI * 2);
      ctx.arc(tx, by - 1.8 * z * scale, r * 0.76, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#5F9A29';
      ctx.beginPath();
      ctx.arc(tx - 2.2 * z * scale, by - 2.4 * z * scale, r * 0.44, 0, Math.PI * 2);
      ctx.arc(tx + 0.8 * z * scale, by - 3.2 * z * scale, r * 0.34, 0, Math.PI * 2);
      ctx.fill();
      continue;
    }

    // Tapered gnarled bark trunk with subtle root flare
    const trunkH = (species === 'beech' ? 14.5 : species === 'spruce' ? 11 : 12.5) * z * scale;
    const trunkW = (species === 'oak' ? 4.4 : 3.2) * z * scale;
    ctx.fillStyle = '#3B2819';
    ctx.beginPath();
    ctx.moveTo(tx - trunkW * 0.68, ty + 1.4 * z * scale);
    ctx.lineTo(tx - trunkW * 0.42, ty - trunkH);
    ctx.lineTo(tx + trunkW * 0.44, ty - trunkH);
    ctx.lineTo(tx + trunkW * 0.72, ty + 1.4 * z * scale);
    ctx.closePath();
    ctx.fill();

    // Sunlit NW bark highlight
    ctx.fillStyle = '#6C4D33';
    ctx.beginPath();
    ctx.moveTo(tx - trunkW * 0.58, ty + 0.8 * z * scale);
    ctx.lineTo(tx - trunkW * 0.40, ty - trunkH);
    ctx.lineTo(tx - trunkW * 0.04, ty - trunkH);
    ctx.lineTo(tx - trunkW * 0.08, ty + 0.8 * z * scale);
    ctx.closePath();
    ctx.fill();

    if (species === 'spruce') {
      // Sculpted 5-tier Caucasian spruce/fir with scalloped needle boughs
      const tiers = [
        { yOff: 8.5, w: 12.4, h: 11.5, dark: '#132D14', mid: '#1E461C', lit: '#336B27' },
        { yOff: 15.2, w: 10.6, h: 10.5, dark: '#173617', mid: '#25521F', lit: '#3F7B2C' },
        { yOff: 21.5, w: 8.4, h: 9.8, dark: '#1C3F19', mid: '#2D6022', lit: '#4E8C31' },
        { yOff: 27.2, w: 6.1, h: 8.6, dark: '#214A1C', mid: '#387026', lit: '#63A136' },
        { yOff: 32.0, w: 3.7, h: 7.4, dark: '#28571E', mid: '#47842C', lit: '#7BB63E' },
      ];
      for (const tier of tiers) {
        const baseY = ty - tier.yOff * z * scale;
        const tw = tier.w * z * scale;
        const th = tier.h * z * scale;

        // Scalloped dark evergreen bough silhouette
        ctx.fillStyle = tier.dark;
        ctx.beginPath();
        ctx.moveTo(tx, baseY - th);
        ctx.lineTo(tx + tw * 0.52, baseY - th * 0.34);
        ctx.lineTo(tx + tw, baseY + 1.2 * z * scale);
        ctx.lineTo(tx + tw * 0.45, baseY - 0.6 * z * scale);
        ctx.lineTo(tx, baseY + 1.5 * z * scale);
        ctx.lineTo(tx - tw * 0.45, baseY - 0.6 * z * scale);
        ctx.lineTo(tx - tw, baseY + 1.2 * z * scale);
        ctx.lineTo(tx - tw * 0.52, baseY - th * 0.34);
        ctx.closePath();
        ctx.fill();

        // Mid-tone central bough volume
        ctx.fillStyle = tier.mid;
        ctx.beginPath();
        ctx.moveTo(tx, baseY - th);
        ctx.lineTo(tx + tw * 0.38, baseY - 0.2 * z * scale);
        ctx.lineTo(tx - tw * 0.08, baseY + 1.1 * z * scale);
        ctx.lineTo(tx - tw * 0.88, baseY + 0.6 * z * scale);
        ctx.lineTo(tx - tw * 0.45, baseY - th * 0.4);
        ctx.closePath();
        ctx.fill();

        // Sunlit upper-left needle fronds
        ctx.fillStyle = tier.lit;
        ctx.beginPath();
        ctx.moveTo(tx, baseY - th);
        ctx.lineTo(tx + tw * 0.06, baseY - th * 0.25);
        ctx.lineTo(tx - tw * 0.34, baseY - 0.8 * z * scale);
        ctx.lineTo(tx - tw * 0.78, baseY + 0.1 * z * scale);
        ctx.lineTo(tx - tw * 0.42, baseY - th * 0.44);
        ctx.closePath();
        ctx.fill();
      }
    } else if (species === 'beech') {
      // Tall sunlit Georgian beech/hornbeam (airy multi-tiered vertical deciduous crown)
      const r = 9.4 * z * scale;
      const topY = ty - 22.5 * z * scale;

      ctx.fillStyle = '#183C14';
      ctx.beginPath();
      ctx.arc(tx + 2.4 * z * scale, topY + 5.5 * z * scale, r * 0.88, 0, Math.PI * 2);
      ctx.arc(tx + 1.8 * z * scale, topY - 1.5 * z * scale, r * 0.78, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#2F671D';
      ctx.beginPath();
      ctx.arc(tx - 4.4 * z * scale, topY + 4.2 * z * scale, r * 0.74, 0, Math.PI * 2);
      ctx.arc(tx + 4.2 * z * scale, topY + 3.2 * z * scale, r * 0.68, 0, Math.PI * 2);
      ctx.arc(tx - 2.6 * z * scale, topY - 2.4 * z * scale, r * 0.74, 0, Math.PI * 2);
      ctx.arc(tx + 2.5 * z * scale, topY - 3.6 * z * scale, r * 0.62, 0, Math.PI * 2);
      ctx.arc(tx, topY - 8.2 * z * scale, r * 0.64, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#579628';
      ctx.beginPath();
      ctx.arc(tx - 4.0 * z * scale, topY + 1.5 * z * scale, r * 0.52, 0, Math.PI * 2);
      ctx.arc(tx - 2.2 * z * scale, topY - 4.6 * z * scale, r * 0.56, 0, Math.PI * 2);
      ctx.arc(tx + 0.6 * z * scale, topY - 9.0 * z * scale, r * 0.46, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#89C035';
      ctx.beginPath();
      ctx.arc(tx - 4.6 * z * scale, topY - 4.2 * z * scale, r * 0.30, 0, Math.PI * 2);
      ctx.arc(tx - 1.2 * z * scale, topY - 10.2 * z * scale, r * 0.32, 0, Math.PI * 2);
      ctx.arc(tx - 5.4 * z * scale, topY + 0.4 * z * scale, r * 0.24, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Broad billowing Colchian oak (dense multi-lobe crown matching reference deciduous canopy)
      const r = 12.2 * z * scale;
      const topY = ty - 19.5 * z * scale;
      const tintShift = tileSeed(gx, gy, i + 91) > 0.5;

      // Deep shaded lower & right canopy volume
      ctx.fillStyle = '#153411';
      ctx.beginPath();
      ctx.arc(tx + 2.8 * z * scale, topY + 3.8 * z * scale, r * 0.92, 0, Math.PI * 2);
      ctx.arc(tx - 3.2 * z * scale, topY + 4.4 * z * scale, r * 0.72, 0, Math.PI * 2);
      ctx.fill();

      // Rich forest-green mid-foliage clusters
      ctx.fillStyle = tintShift ? '#285A19' : '#2D621C';
      ctx.beginPath();
      ctx.arc(tx - 6.0 * z * scale, topY + 2.2 * z * scale, r * 0.72, 0, Math.PI * 2);
      ctx.arc(tx + 5.8 * z * scale, topY + 1.8 * z * scale, r * 0.68, 0, Math.PI * 2);
      ctx.arc(tx - 2.4 * z * scale, topY - 3.0 * z * scale, r * 0.80, 0, Math.PI * 2);
      ctx.arc(tx + 3.4 * z * scale, topY - 2.4 * z * scale, r * 0.66, 0, Math.PI * 2);
      ctx.arc(tx + 0.2 * z * scale, topY - 6.6 * z * scale, r * 0.68, 0, Math.PI * 2);
      ctx.fill();

      // Sunlit emerald-olive foliage puffs
      ctx.fillStyle = tintShift ? '#4B8924' : '#559627';
      ctx.beginPath();
      ctx.arc(tx - 5.4 * z * scale, topY - 0.8 * z * scale, r * 0.54, 0, Math.PI * 2);
      ctx.arc(tx - 1.2 * z * scale, topY - 4.8 * z * scale, r * 0.60, 0, Math.PI * 2);
      ctx.arc(tx + 3.0 * z * scale, topY - 4.6 * z * scale, r * 0.44, 0, Math.PI * 2);
      ctx.arc(tx - 0.4 * z * scale, topY - 8.4 * z * scale, r * 0.46, 0, Math.PI * 2);
      ctx.fill();

      // Warm sunlit lime-gold upper-left leaf tufts
      ctx.fillStyle = tintShift ? '#7DB831' : '#8FC636';
      ctx.beginPath();
      ctx.arc(tx - 6.2 * z * scale, topY - 2.4 * z * scale, r * 0.30, 0, Math.PI * 2);
      ctx.arc(tx - 2.6 * z * scale, topY - 6.6 * z * scale, r * 0.34, 0, Math.PI * 2);
      ctx.arc(tx - 0.2 * z * scale, topY - 9.8 * z * scale, r * 0.28, 0, Math.PI * 2);
      ctx.arc(tx + 2.2 * z * scale, topY - 6.4 * z * scale, r * 0.22, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/**
 * Connected stratified pale-limestone mountain cliffs matching the reference top-right escarpment:
 * vertical rock faces, sunlit cream ledges, deep geological fissures, moss crevices, and base boulders.
 */
function drawLimestoneMountain(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  z: number,
  gx: number,
  gy: number,
  neighborMask: number,
): void {
  const hasN = (neighborMask & 1) !== 0;
  const hasE = (neighborMask & 2) !== 0;
  const hasS = (neighborMask & 4) !== 0;
  const hasW = (neighborMask & 8) !== 0;
  const neighborCount = (hasN ? 1 : 0) + (hasE ? 1 : 0) + (hasS ? 1 : 0) + (hasW ? 1 : 0);

  const s1 = tileSeed(gx, gy, 101);
  const s2 = tileSeed(gx, gy, 203);
  const s3 = tileSeed(gx, gy, 307);

  // Ridge height scales organically higher toward interior of mountain massif
  const peakH = (32 + neighborCount * 7.5 + s1 * 14) * z;
  const halfW = (28 + (hasE || hasW ? 6 : 0) + s2 * 4) * z;
  const baseDrop = (13 + (hasS ? 3 : 0)) * z;

  // 1. Broad directional cliff drop shadow cast onto meadow/scree toward SE
  if (!hasS || !hasE) {
    ctx.fillStyle = 'rgba(26, 24, 18, 0.34)';
    ctx.beginPath();
    ctx.ellipse(
      cx + 12 * z,
      cy + 8 * z,
      halfW * 1.04,
      14 * z,
      0.14,
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }

  // Build 2–3 layered vertical limestone cliff buttresses per tile so clusters fuse into a massive rock wall
  const pillars = [
    {
      ox: (s2 - 0.5) * 14 * z,
      oy: -5 * z,
      w: halfW * 0.96,
      h: peakH,
      topW: halfW * 0.56,
    },
    {
      ox: -halfW * 0.42 + s3 * 5 * z,
      oy: 4 * z,
      w: halfW * 0.66,
      h: peakH * (0.68 + s3 * 0.14),
      topW: halfW * 0.38,
    },
    {
      ox: halfW * 0.38 - s1 * 5 * z,
      oy: 5 * z,
      w: halfW * 0.62,
      h: peakH * (0.62 + s2 * 0.16),
      topW: halfW * 0.34,
    },
  ];

  for (let pIdx = 0; pIdx < pillars.length; pIdx++) {
    const p = pillars[pIdx];
    const px = cx + p.ox;
    const py = cy + p.oy;
    const topY = py - p.h;
    const ridgeX = px + (s1 - 0.5) * 5 * z;

    // Shadowed SE/right vertical limestone cliff face
    ctx.fillStyle = pIdx === 0 ? '#968D80' : '#857C70';
    ctx.beginPath();
    ctx.moveTo(ridgeX, topY + 3 * z);
    ctx.lineTo(px + p.topW * 0.85, topY + 6 * z);
    ctx.lineTo(px + p.w * 0.95, py + baseDrop * 0.35);
    ctx.lineTo(px + p.w * 0.12, py + baseDrop * 0.92);
    ctx.lineTo(ridgeX - 2 * z, py + baseDrop * 0.72);
    ctx.closePath();
    ctx.fill();

    // Sunlit NW/left vertical stratified rock face (warm cream-limestone)
    ctx.fillStyle = pIdx === 0 ? '#D4CCC0' : '#C6BEB1';
    ctx.beginPath();
    ctx.moveTo(px - p.w * 0.96, py + baseDrop * 0.25);
    ctx.lineTo(px - p.topW * 0.88, topY + 5 * z);
    ctx.lineTo(ridgeX, topY + 3 * z);
    ctx.lineTo(ridgeX - 2 * z, py + baseDrop * 0.72);
    ctx.lineTo(px - p.w * 0.38, py + baseDrop * 0.86);
    ctx.closePath();
    ctx.fill();

    // Sunlit flat-topped fractured limestone cap ledge (bright warm ivory)
    ctx.fillStyle = '#E7E0D4';
    ctx.beginPath();
    ctx.moveTo(px - p.topW * 0.88, topY + 5 * z);
    ctx.lineTo(px - p.topW * 0.22, topY - 2 * z);
    ctx.lineTo(px + p.topW * 0.54, topY + 1 * z);
    ctx.lineTo(px + p.topW * 0.85, topY + 6 * z);
    ctx.lineTo(ridgeX, topY + 9 * z);
    ctx.closePath();
    ctx.fill();

    // Vertical dark rock fissures & horizontal bedding strata lines
    ctx.strokeStyle = 'rgba(58, 51, 44, 0.56)';
    ctx.lineWidth = Math.max(0.8, 1.25 * z);
    ctx.beginPath();
    // Main central vertical fault
    ctx.moveTo(ridgeX, topY + 6 * z);
    ctx.lineTo(ridgeX - 2.4 * z, py + baseDrop * 0.65);
    // Secondary vertical cracks
    ctx.moveTo(px - p.w * 0.42, topY + p.h * 0.26);
    ctx.lineTo(px - p.w * 0.48, py + baseDrop * 0.52);
    ctx.moveTo(px + p.w * 0.36, topY + p.h * 0.32);
    ctx.lineTo(px + p.w * 0.44, py + baseDrop * 0.48);
    ctx.stroke();

    // Horizontal stepped limestone strata shadow ledges
    ctx.strokeStyle = 'rgba(76, 68, 59, 0.38)';
    ctx.lineWidth = Math.max(0.7, 1.0 * z);
    const shelfY1 = topY + p.h * 0.42;
    const shelfY2 = topY + p.h * 0.70;
    ctx.beginPath();
    ctx.moveTo(px - p.w * 0.72, shelfY1);
    ctx.lineTo(ridgeX - 1 * z, shelfY1 + 2.5 * z);
    ctx.lineTo(px + p.w * 0.68, shelfY1 - 1 * z);
    ctx.moveTo(px - p.w * 0.84, shelfY2);
    ctx.lineTo(ridgeX - 2 * z, shelfY2 + 3 * z);
    ctx.lineTo(px + p.w * 0.78, shelfY2 + 0.5 * z);
    ctx.stroke();

    // Crisp sunlit ledge highlight edges
    ctx.strokeStyle = 'rgba(248, 244, 236, 0.55)';
    ctx.lineWidth = Math.max(0.6, 0.9 * z);
    ctx.beginPath();
    ctx.moveTo(px - p.w * 0.70, shelfY1 - 1.1 * z);
    ctx.lineTo(ridgeX - 1 * z, shelfY1 + 1.4 * z);
    ctx.stroke();
  }

  // 2. Hardy mountain moss tuft tucked into a sunlit rock crevice (matches reference cliff details)
  if (s3 > 0.52) {
    ctx.fillStyle = '#4B7222';
    ctx.beginPath();
    ctx.ellipse(
      cx - 8 * z + s1 * 12 * z,
      cy + 4 * z,
      4.5 * z,
      2.4 * z,
      -0.2,
      0,
      Math.PI * 2,
    );
    ctx.fill();
    ctx.fillStyle = '#73A232';
    ctx.beginPath();
    ctx.ellipse(
      cx - 9 * z + s1 * 12 * z,
      cy + 3.2 * z,
      2.4 * z,
      1.3 * z,
      -0.2,
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }

  // 3. Fallen limestone base boulders along exposed southern/western cliff edges
  if (!hasS || !hasW) {
    const boulders = [
      { bx: -16 + s1 * 8, by: 10 + s2 * 4, r: 4.8 },
      { bx: 6 + s3 * 12, by: 12 + s1 * 3, r: 4.0 },
      { bx: -3 + s2 * 7, by: 14, r: 3.1 },
    ];
    for (const b of boulders) {
      const bx = cx + b.bx * z;
      const by = cy + b.by * z;
      const br = b.r * z;
      ctx.fillStyle = 'rgba(28, 24, 18, 0.3)';
      ctx.beginPath();
      ctx.ellipse(bx + 1.5 * z, by + 1.4 * z, br * 1.1, br * 0.55, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#B8AFA1';
      ctx.beginPath();
      ctx.ellipse(bx, by, br, br * 0.7, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#E5DDD0';
      ctx.beginPath();
      ctx.ellipse(bx - br * 0.25, by - br * 0.22, br * 0.55, br * 0.36, -0.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawLimestoneQuarry(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  z: number,
  gx: number,
  gy: number,
  reserveRatio = 1,
): void {
  const rockCount = reserveRatio > 0.66 ? 3 : reserveRatio > 0.33 ? 2 : 1;
  // Soft ground shadow
  ctx.fillStyle = 'rgba(26, 24, 18, 0.28)';
  ctx.beginPath();
  ctx.ellipse(
    cx + 3 * z,
    cy + 4 * z,
    (11 + 7 * reserveRatio) * z,
    (5 + 3 * reserveRatio) * z,
    0,
    0,
    Math.PI * 2,
  );
  ctx.fill();

  const flip = tileSeed(gx, gy, 9) > 0.5 ? 1 : -1;
  const rocks = [
    { dx: 0, dy: -2, w: 13, h: 12, lit: '#DDD6C4', mid: '#B7B09E', dark: '#857F71' },
    { dx: -9 * flip, dy: 1, w: 15, h: 10, lit: '#D0C9B8', mid: '#ABA492', dark: '#7C7669' },
    { dx: 8 * flip, dy: 3, w: 13, h: 8, lit: '#C5BEA9', mid: '#9B9584', dark: '#6F6A5E' },
  ];

  for (let i = 0; i < rockCount; i++) {
    const r = rocks[i];
    const rx = cx + r.dx * z;
    const ry = cy + r.dy * z;
    const rw = (r.w * z) / 2;
    const rh = r.h * z;

    // Shadowed right facet
    ctx.fillStyle = r.dark;
    ctx.beginPath();
    ctx.moveTo(rx, ry - rh);
    ctx.lineTo(rx + rw, ry);
    ctx.lineTo(rx, ry + rh * 0.32);
    ctx.closePath();
    ctx.fill();

    // Mid-lit left facet
    ctx.fillStyle = r.mid;
    ctx.beginPath();
    ctx.moveTo(rx, ry - rh);
    ctx.lineTo(rx, ry + rh * 0.32);
    ctx.lineTo(rx - rw, ry);
    ctx.closePath();
    ctx.fill();

    // Sunlit top ridge highlight
    ctx.fillStyle = r.lit;
    ctx.beginPath();
    ctx.moveTo(rx, ry - rh);
    ctx.lineTo(rx + rw * 0.35, ry - rh * 0.42);
    ctx.lineTo(rx - rw * 0.55, ry - rh * 0.24);
    ctx.closePath();
    ctx.fill();
  }
}

function drawOreDepositOutcrop(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  z: number,
  gx: number,
  gy: number,
  oreKind: 'gold' | 'coal' | 'iron',
): void {
  // Ground shadow
  ctx.fillStyle = 'rgba(18, 16, 14, 0.34)';
  ctx.beginPath();
  ctx.ellipse(cx + 3 * z, cy + 4 * z, 18 * z, 8.5 * z, 0, 0, Math.PI * 2);
  ctx.fill();

  const flip = tileSeed(gx, gy, 15) > 0.5 ? 1 : -1;

  const palettes = {
    gold: {
      rockLit: '#9B8962',
      rockDark: '#594C32',
      veinMain: '#F4C542',
      veinBright: '#FFF3B0',
      veinAccent: '#C98A1A',
    },
    coal: {
      rockLit: '#3D3B39',
      rockDark: '#1A1918',
      veinMain: '#121110',
      veinBright: '#5E5B57',
      veinAccent: '#2A2826',
    },
    iron: {
      rockLit: '#7A8C9B',
      rockDark: '#424E59',
      veinMain: '#9EB5C9',
      veinBright: '#D5E3EE',
      veinAccent: '#A65B32',
    },
  } as const;
  const p = palettes[oreKind];

  const crags = [
    { dx: -8 * flip, dy: 1, w: 15, h: 10 },
    { dx: 7 * flip, dy: 3, w: 13, h: 8.5 },
    { dx: 0, dy: -3, w: 14, h: 11.5 },
  ];

  for (const r of crags) {
    const rx = cx + r.dx * z;
    const ry = cy + r.dy * z;
    const rw = (r.w * z) / 2;
    const rh = r.h * z;
    ctx.fillStyle = p.rockDark;
    ctx.beginPath();
    ctx.moveTo(rx, ry - rh);
    ctx.lineTo(rx + rw, ry);
    ctx.lineTo(rx, ry + rh * 0.3);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = p.rockLit;
    ctx.beginPath();
    ctx.moveTo(rx, ry - rh);
    ctx.lineTo(rx, ry + rh * 0.3);
    ctx.lineTo(rx - rw, ry);
    ctx.closePath();
    ctx.fill();
  }

  // Distinct ore seams & faceted chunks for instant readability
  const nuggets = [
    { dx: -5 * flip, dy: -4, r: 2.7, col: p.veinMain },
    { dx: 5 * flip, dy: -1, r: 2.5, col: p.veinAccent },
    { dx: -1, dy: -7, r: 2.6, col: p.veinMain },
    { dx: 2 * flip, dy: 2.5, r: 2.1, col: p.veinMain },
    { dx: -2.5 * flip, dy: -1, r: 1.4, col: p.veinBright },
    { dx: 0.5 * flip, dy: -8, r: 1.2, col: p.veinBright },
  ];
  for (const n of nuggets) {
    ctx.fillStyle = n.col;
    ctx.beginPath();
    ctx.arc(cx + n.dx * z, cy + n.dy * z, n.r * z, 0, Math.PI * 2);
    ctx.fill();
  }
}

function wheatTileHash(x: number, y: number, salt: number): number {
  let h = (x * 374761393 + y * 668265263 + salt * 2147483647) | 0;
  h = ((h ^ (h >>> 13)) * 1274126177) | 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

/**
 * Draws a rich dark plowed-soil bed with crisp isometric furrows across every wheat tile,
 * clipped cleanly outside the farm's fenced courtyard so dark soil meets the wooden fence
 * without bleeding into the grass yard.
 */
function drawFarmWheatSoilBase(
  ctx: CanvasRenderingContext2D,
  wt: FarmWheatTileData,
  z: number,
  camera: CameraState,
  canvasWidth: number,
  canvasHeight: number,
): void {
  const pad = 0.506;
  const p0 = gridToScreen(wt.gx - pad, wt.gy - pad, camera, canvasWidth, canvasHeight);
  const p1 = gridToScreen(wt.gx + pad, wt.gy - pad, camera, canvasWidth, canvasHeight);
  const p2 = gridToScreen(wt.gx + pad, wt.gy + pad, camera, canvasWidth, canvasHeight);
  const p3 = gridToScreen(wt.gx - pad, wt.gy + pad, camera, canvasWidth, canvasHeight);

  const f0 = gridToScreen(wt.fenceMinX, wt.fenceMinY, camera, canvasWidth, canvasHeight);
  const f1 = gridToScreen(wt.fenceMaxX, wt.fenceMinY, camera, canvasWidth, canvasHeight);
  const f2 = gridToScreen(wt.fenceMaxX, wt.fenceMaxY, camera, canvasWidth, canvasHeight);
  const f3 = gridToScreen(wt.fenceMinX, wt.fenceMaxY, camera, canvasWidth, canvasHeight);

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(p0.sx, p0.sy);
  ctx.lineTo(p1.sx, p1.sy);
  ctx.lineTo(p2.sx, p2.sy);
  ctx.lineTo(p3.sx, p3.sy);
  ctx.closePath();

  // Subtract the farm courtyard interior using even-odd clipping
  ctx.moveTo(f0.sx, f0.sy);
  ctx.lineTo(f1.sx, f1.sy);
  ctx.lineTo(f2.sx, f2.sy);
  ctx.lineTo(f3.sx, f3.sy);
  ctx.closePath();
  ctx.clip('evenodd');

  // Permanent dark tilled soil tone (slightly darker when freshly turned for sowing)
  ctx.fillStyle =
    wt.phase === 'sowing'
      ? 'rgba(64, 41, 21, 0.96)'
      : wt.phase === 'depleted'
        ? 'rgba(72, 47, 25, 0.94)'
        : 'rgba(78, 52, 27, 0.94)';
  ctx.beginPath();
  ctx.moveTo(p0.sx, p0.sy);
  ctx.lineTo(p1.sx, p1.sy);
  ctx.lineTo(p2.sx, p2.sy);
  ctx.lineTo(p3.sx, p3.sy);
  ctx.closePath();
  ctx.fill();

  // Crisp alternating plowed soil furrows and sunlit earth ridges
  const furrows = 7;
  for (let i = 0; i < furrows; i++) {
    const t0 = i / furrows;
    const t1 = (i + 0.55) / furrows;
    const lx = p0.sx + (p3.sx - p0.sx) * t0;
    const ly = p0.sy + (p3.sy - p0.sy) * t0;
    const rx = p1.sx + (p2.sx - p1.sx) * t0;
    const ry = p1.sy + (p2.sy - p1.sy) * t0;

    // Deep furrow shadow groove
    ctx.strokeStyle = 'rgba(38, 22, 10, 0.65)';
    ctx.lineWidth = Math.max(1.0, 1.85 * z);
    ctx.beginPath();
    ctx.moveTo(lx, ly);
    ctx.lineTo(rx, ry);
    ctx.stroke();

    // Sunlit turned soil ridge beside the furrow
    const rlx = p0.sx + (p3.sx - p0.sx) * t1;
    const rly = p0.sy + (p3.sy - p0.sy) * t1;
    const rrx = p1.sx + (p2.sx - p1.sx) * t1;
    const rry = p1.sy + (p2.sy - p1.sy) * t1;
    ctx.strokeStyle = 'rgba(116, 82, 46, 0.42)';
    ctx.lineWidth = Math.max(0.75, 1.15 * z);
    ctx.beginPath();
    ctx.moveTo(rlx, rly);
    ctx.lineTo(rrx, rry);
    ctx.stroke();
  }

  // Subtle earthen clod speckles so tilled soil feels organic at zoom
  for (let s = 0; s < 8; s++) {
    const u = wheatTileHash(wt.gx, wt.gy, 200 + s * 3);
    const v = wheatTileHash(wt.gx, wt.gy, 201 + s * 3);
    const cx =
      p0.sx * (1 - u) * (1 - v) +
      p1.sx * u * (1 - v) +
      p2.sx * u * v +
      p3.sx * (1 - u) * v;
    const cy =
      p0.sy * (1 - u) * (1 - v) +
      p1.sy * u * (1 - v) +
      p2.sy * u * v +
      p3.sy * (1 - u) * v;
    ctx.fillStyle = s % 2 === 0 ? 'rgba(42, 24, 11, 0.48)' : 'rgba(130, 94, 54, 0.34)';
    ctx.beginPath();
    ctx.ellipse(cx, cy, 1.5 * z, 0.85 * z, 0.25, 0, Math.PI * 2);
    ctx.fill();
  }

  // Soft warm ambient bed shadow under mature golden crops
  if (wt.phase === 'mature' && wt.ratio > 0.15) {
    ctx.fillStyle = `rgba(54, 34, 12, ${(0.18 * wt.ratio).toFixed(2)})`;
    ctx.fillRect(
      Math.min(p0.sx, p3.sx) - 2,
      Math.min(p0.sy, p1.sy) - 2,
      Math.abs(p1.sx - p3.sx) + 4,
      Math.abs(p2.sy - p0.sy) + 4,
    );
  }
  ctx.restore();
}

/**
 * Draws a cached 3x-supersampled painterly wheat carpet tile matching the dense golden wheat
 * inside the Adjarian farm courtyard sprite:
 *  - depleted: dark plowed furrows with crisp short cut golden-tan stubble
 *  - sowing:   fresh golden seed flecks & tiny green buds revealed progressively as workers sow
 *  - growing:  dense young green shoots rising smoothly & ripening into warm golden wheat
 *  - mature:   dense velvety golden wheat carpet with feathery awns & subtle wind sway, thinning organically as harvested
 */
function drawFarmWheatStalksTile(
  ctx: CanvasRenderingContext2D,
  wt: FarmWheatTileData,
  farmFences: FarmFenceBounds[],
  z: number,
  camera: CameraState,
  canvasWidth: number,
  canvasHeight: number,
  nowSec: number,
): void {
  const variant = ((wt.gx * 7 + wt.gy * 13) & 1);
  const stamp = getBakedWheatStamp(wt.phase, wt.ratio, variant);

  const pt = gridToScreen(wt.gx, wt.gy, camera, canvasWidth, canvasHeight);
  const drawW = (WHEAT_STAMP_W / WHEAT_BAKER_SCALE) * z;
  const drawH = (WHEAT_STAMP_H / WHEAT_BAKER_SCALE) * z;
  const originX = (WHEAT_STAMP_ORIGIN_X / WHEAT_BAKER_SCALE) * z;
  const originY = (WHEAT_STAMP_ORIGIN_Y / WHEAT_BAKER_SCALE) * z;

  const overlappingFences: FarmFenceBounds[] = [];
  for (let i = 0; i < farmFences.length; i++) {
    const f = farmFences[i];
    if (
      wt.gx + 0.62 >= f.minX &&
      wt.gx - 0.62 <= f.maxX &&
      wt.gy + 0.62 >= f.minY &&
      wt.gy - 0.62 <= f.maxY
    ) {
      overlappingFences.push(f);
    }
  }

  ctx.save();

  // Clip wheat strictly outside adjacent farm courtyard fences so stalks sit flush against rails without poking inside
  if (overlappingFences.length > 0) {
    const pad = 10 * z;
    ctx.beginPath();
    ctx.rect(
      pt.sx - originX - pad,
      pt.sy - originY - pad,
      drawW + pad * 2,
      drawH + pad * 2,
    );
    for (let i = 0; i < overlappingFences.length; i++) {
      const f = overlappingFences[i];
      const f0 = gridToScreen(f.minX - 0.02, f.minY - 0.02, camera, canvasWidth, canvasHeight);
      const f1 = gridToScreen(f.maxX + 0.02, f.minY - 0.02, camera, canvasWidth, canvasHeight);
      const f2 = gridToScreen(f.maxX + 0.02, f.maxY + 0.02, camera, canvasWidth, canvasHeight);
      const f3 = gridToScreen(f.minX - 0.02, f.maxY + 0.02, camera, canvasWidth, canvasHeight);
      ctx.moveTo(f0.sx, f0.sy);
      ctx.lineTo(f1.sx, f1.sy);
      ctx.lineTo(f2.sx, f2.sy);
      ctx.lineTo(f3.sx, f3.sy);
      ctx.closePath();
    }
    ctx.clip('evenodd');
  }

  const swayShear =
    z >= 0.45 && (wt.phase === 'growing' || wt.phase === 'mature')
      ? Math.sin(nowSec * 2.1 + wt.gx * 0.8 + wt.gy * 0.6) *
        (wt.phase === 'mature' ? 0.036 : 0.02 + wt.ratio * 0.016)
      : 0;

  ctx.translate(pt.sx, pt.sy);
  if (swayShear !== 0) {
    ctx.transform(1, 0, swayShear, 1, 0, 0);
  }
  ctx.drawImage(stamp, -originX, -originY, drawW, drawH);

  ctx.restore();
}

/**
 * Draws distinctive colored ore piles right in front of Coal, Iron, and Gold mines!
 */
function drawMineOreOverlay(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  z: number,
  ore: MineOreVisual,
): void {
  const palettes: Record<
    MineOreVisual,
    { base: string; mid: string; glint: string; stroke: string }
  > = {
    coal: {
      base: '#181716',
      mid: '#2E2C2A',
      glint: '#5C5855',
      stroke: '#0D0C0B',
    },
    iron: {
      base: '#5C6F80',
      mid: '#8DA2B5',
      glint: '#DCE8F2',
      stroke: '#36424D',
    },
    gold: {
      base: '#B88110',
      mid: '#E8B62C',
      glint: '#FFF4A8',
      stroke: '#6E4B06',
    },
  };
  const pal = palettes[ore];

  // Two rich ore mounds flanking the front courtyard of the mine shaft
  const mounds = [
    { dx: -16, dy: 12, rx: 11, ry: 6.2 },
    { dx: 15, dy: 13, rx: 9.5, ry: 5.5 },
    { dx: 1, dy: 17, rx: 8, ry: 4.5 },
  ];

  ctx.save();
  for (const m of mounds) {
    const mx = cx + m.dx * z;
    const my = cy + m.dy * z;
    // Shadow
    ctx.fillStyle = 'rgba(12, 12, 10, 0.35)';
    ctx.beginPath();
    ctx.ellipse(mx + 2 * z, my + 2.5 * z, m.rx * z, m.ry * z, 0, 0, Math.PI * 2);
    ctx.fill();

    // Base mound
    ctx.fillStyle = pal.base;
    ctx.strokeStyle = pal.stroke;
    ctx.lineWidth = Math.max(0.8, 1 * z);
    ctx.beginPath();
    ctx.moveTo(mx - m.rx * z, my + m.ry * 0.25 * z);
    ctx.quadraticCurveTo(mx - m.rx * 0.35 * z, my - m.ry * 1.45 * z, mx, my - m.ry * 1.2 * z);
    ctx.quadraticCurveTo(mx + m.rx * 0.45 * z, my - m.ry * 1.25 * z, mx + m.rx * z, my + m.ry * 0.25 * z);
    ctx.quadraticCurveTo(mx, my + m.ry * 0.9 * z, mx - m.rx * z, my + m.ry * 0.25 * z);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Faceted chunks & metallic glints
    const chunks = [
      { ox: -3.2, oy: -2.2, r: 2.3, c: pal.mid },
      { ox: 2.4, oy: -1.6, r: 2.0, c: pal.mid },
      { ox: -0.5, oy: -3.8, r: 1.8, c: pal.glint },
      { ox: 4.2, oy: 0.4, r: 1.5, c: pal.glint },
      { ox: -4.4, oy: 0.6, r: 1.4, c: pal.glint },
    ];
    for (const ch of chunks) {
      ctx.fillStyle = ch.c;
      ctx.beginPath();
      ctx.arc(mx + ch.ox * z, my + ch.oy * z, ch.r * z, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawRoadBuildOrderMarker(
  ctx: CanvasRenderingContext2D,
  rb: RoadBuildOrder,
  camera: CameraState,
  canvasWidth: number,
  canvasHeight: number,
  z: number,
  nowSec: number,
): void {
  const pTop = gridToScreen(rb.gridX - 0.44, rb.gridY - 0.44, camera, canvasWidth, canvasHeight);
  const pRight = gridToScreen(rb.gridX + 0.44, rb.gridY - 0.44, camera, canvasWidth, canvasHeight);
  const pBottom = gridToScreen(rb.gridX + 0.44, rb.gridY + 0.44, camera, canvasWidth, canvasHeight);
  const pLeft = gridToScreen(rb.gridX - 0.44, rb.gridY + 0.44, camera, canvasWidth, canvasHeight);
  const center = gridToScreen(rb.gridX, rb.gridY, camera, canvasWidth, canvasHeight);
  const ratio = Math.max(0, Math.min(1, rb.progress));

  const fillCol =
    rb.targetTerrain === 'road_royal'
      ? 'rgba(212, 175, 55, 0.34)'
      : rb.targetTerrain === 'road_cobble'
        ? 'rgba(148, 163, 184, 0.36)'
        : 'rgba(180, 134, 78, 0.36)';
  const strokeCol =
    rb.targetTerrain === 'road_royal'
      ? '#FACC15'
      : rb.targetTerrain === 'road_cobble'
        ? '#CBD5E1'
        : '#D9A76A';

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(pTop.sx, pTop.sy);
  ctx.lineTo(pRight.sx, pRight.sy);
  ctx.lineTo(pBottom.sx, pBottom.sy);
  ctx.lineTo(pLeft.sx, pLeft.sy);
  ctx.closePath();
  ctx.fillStyle = fillCol;
  ctx.fill();
  ctx.strokeStyle = strokeCol;
  ctx.lineWidth = Math.max(1.2, 1.5 * z);
  ctx.setLineDash([4 * z, 3 * z]);
  ctx.lineDashOffset = -nowSec * 10 * z;
  ctx.stroke();
  ctx.setLineDash([]);

  // Corner wooden survey stakes
  for (const pt of [pTop, pRight, pBottom, pLeft]) {
    ctx.strokeStyle = '#6D411E';
    ctx.lineWidth = Math.max(1.2, 1.8 * z);
    ctx.beginPath();
    ctx.moveTo(pt.sx, pt.sy);
    ctx.lineTo(pt.sx, pt.sy - 6 * z);
    ctx.stroke();
    ctx.fillStyle = strokeCol;
    ctx.beginPath();
    ctx.arc(pt.sx, pt.sy - 6 * z, 1.4 * z, 0, Math.PI * 2);
    ctx.fill();
  }

  // Progress bar over tile
  const bw = Math.max(24, 28 * z);
  drawProgressBar(ctx, center.sx, center.sy - 12 * z, bw, Math.max(0.05, ratio), '#E5B942');
  ctx.restore();
}

function drawAdjarianBuilding(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  z: number,
  ent: EntityInstance,
  isSelected: boolean,
  dipColor: string,
  params: GameParameters,
  camera: CameraState,
  canvasWidth: number,
  canvasHeight: number,
  nowSec: number,
  allEntities: EntityInstance[],
  isFogMemory = false,
  ownerResearchedTechs?: string[],
): void {
  const bParams = params.buildings[ent.moduleId];
  const { w: fw, h: fh } = getBuildingFootprint(bParams, ent.orientation);
  const visualScale = bParams?.visualScale ?? 4.0;
  const targetH = HUMAN_REF_HEIGHT_PX * z * visualScale;

  // For multi-tile gates, anchor visual center cleanly on the geometric midpoint of all occupied tiles
  let drawCx = cx;
  let drawCy = cy;
  if (bParams?.isGate) {
    const gateCells = getEntityFootprintCells(
      Math.round(ent.x),
      Math.round(ent.y),
      bParams,
      ent.orientation,
    );
    if (gateCells.length > 1) {
      const avgX = gateCells.reduce((s, c) => s + c.x, 0) / gateCells.length;
      const avgY = gateCells.reduce((s, c) => s + c.y, 0) / gateCells.length;
      const midPt = gridToScreen(avgX, avgY, camera, canvasWidth, canvasHeight);
      drawCx = midPt.sx;
      drawCy = midPt.sy;
    }
  }

  // 1. Selection diamond strictly aligned to each building's actual walls (exterior flagstones stay outside)
  if (isSelected) {
    if (hasTightBuildingWallBounds(ent.moduleId)) {
      const wallBounds = getBuildingWallBounds(
        ent.x,
        ent.y,
        ent.moduleId,
        bParams,
        ent.orientation,
      );
      drawBoundsOutline(
        ctx,
        wallBounds.minX,
        wallBounds.maxX,
        wallBounds.minY,
        wallBounds.maxY,
        camera,
        canvasWidth,
        canvasHeight,
        'transparent',
        dipColor,
        2.6,
      );
    } else {
      drawEntityFootprintHighlight(
        ctx,
        Math.round(ent.x),
        Math.round(ent.y),
        bParams,
        ent.orientation,
        fw,
        fh,
        camera,
        canvasWidth,
        canvasHeight,
        'transparent',
        dipColor,
        2.6,
      );
    }
    if (!isFogMemory && ent.completed && bParams && (bParams.healHpPerSec ?? 0) > 0) {
      const bOwnerTechs = ownerResearchedTechs ?? [];
      const healCfg = getBuildingEffectiveHealing(
        bParams,
        ent.level || 1,
        bOwnerTechs,
        params,
      );
      if (healCfg.healRadius > 0) {
        const halfW = (ISO_TILE_W * z) / 2;
        const halfH = (ISO_TILE_H * z) / 2;
        ctx.save();
        ctx.fillStyle = 'rgba(34, 197, 94, 0.08)';
        ctx.strokeStyle = 'rgba(74, 222, 128, 0.74)';
        ctx.lineWidth = Math.max(1.2, 1.5 * z);
        ctx.setLineDash([6 * z, 4 * z]);
        ctx.beginPath();
        ctx.ellipse(
          drawCx,
          drawCy,
          healCfg.healRadius * Math.SQRT2 * halfW,
          healCfg.healRadius * Math.SQRT2 * halfH,
          0,
          0,
          Math.PI * 2,
        );
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  // 3. Draw high-res principality & state-aware pre-rendered building sprite
  const buildingState = resolveBuildingSpriteState(ent);
  const gateSubState =
    bParams?.isGate && (ent.orientation === 'horiz' || ent.orientation === 'vert')
      ? ent.orientation
      : null;
  const sprite = getBuildingSprite(
    ent.regionalStyle,
    ent.moduleId,
    buildingState,
    gateSubState,
  );
  let flagX = drawCx;
  let flagY = drawCy - targetH * 0.78;
  let topBarY = drawCy - targetH * 0.88;

  if (sprite) {
    const aspect = sprite.width / Math.max(1, sprite.height);
    let drawW: number;
    let drawH: number;
    let drawLeft: number;
    let drawTop: number;
    if (bParams?.isGate) {
      const rect = computeGateSpriteRect(
        ent.moduleId,
        fw,
        fh,
        aspect,
        sprite.spec.groundAnchorY,
        drawCx,
        drawCy,
        z,
        ent.orientation ?? 'ew',
      );
      drawLeft = rect.drawLeft;
      drawTop = rect.drawTop;
      drawW = rect.drawW;
      drawH = rect.drawH;
    } else {
      drawH = targetH;
      drawW = drawH * aspect;
      const footLift =
        ent.moduleId === 'watchtower'
          ? 13.5 * z
          : (fw + fh) * 3.8 * z;
      drawLeft = drawCx - drawW / 2;
      drawTop = drawCy + footLift - drawH * sprite.spec.groundAnchorY;
    }
    const mirrorGateNS = Boolean(bParams?.isGate && ent.orientation === 'ns');

    flagX = mirrorGateNS
      ? drawLeft + drawW * (1 - sprite.spec.flagAnchorX)
      : drawLeft + drawW * sprite.spec.flagAnchorX;
    flagY = drawTop + drawH * sprite.spec.flagAnchorY;
    topBarY = drawTop - 10 * z;

    ctx.save();
    if (!ent.completed) {
      // Progressive construction reveal from foundation up + subtle blueprint transparency
      ctx.globalAlpha = 0.72 + ent.buildProgress * 0.25;
      const revealH = drawH * Math.max(0.18, ent.buildProgress);
      ctx.beginPath();
      ctx.rect(drawLeft - 4, drawTop + (drawH - revealH), drawW + 8, revealH + 6);
      ctx.clip();
    }
    ctx.imageSmoothingEnabled = true;
    if (mirrorGateNS) {
      ctx.translate(drawCx, 0);
      ctx.scale(-1, 1);
      ctx.translate(-drawCx, 0);
    }
    ctx.drawImage(sprite.canvas, drawLeft, drawTop, drawW, drawH);

    // Open-passage doorway visual & swung-open oak doors for vertical ('vert') stone gate (wood_gate has dedicated working/vert sprite)
    if (ent.moduleId === 'gate' && ent.orientation === 'vert' && ent.completed && ent.gateOpen) {
      const archCy = drawTop + drawH * 0.50;
      const halfPassW = Math.max(12 * z, drawW * 0.62);
      const passH = 15 * z;
      ctx.fillStyle = 'rgba(214, 184, 118, 0.62)';
      ctx.beginPath();
      ctx.ellipse(drawCx, archCy, halfPassW, passH * 0.45, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#5B3418';
      ctx.strokeStyle = '#241307';
      ctx.lineWidth = Math.max(0.8, 1.0 * z);
      const wingW = 4.2 * z;
      const wingH = passH * 0.92;
      ctx.fillRect(drawCx - drawW * 0.48 - wingW, archCy - wingH * 0.65, wingW, wingH);
      ctx.strokeRect(drawCx - drawW * 0.48 - wingW, archCy - wingH * 0.65, wingW, wingH);
      ctx.fillRect(drawCx + drawW * 0.48, archCy - wingH * 0.65, wingW, wingH);
      ctx.strokeRect(drawCx + drawW * 0.48, archCy - wingH * 0.65, wingW, wingH);
    }
    ctx.restore();

    if (!ent.completed) {
      drawConstructionScaffolding(ctx, drawLeft, drawTop, drawW, drawH, ent.buildProgress, z);
    }

    // Subtle lock/auto state marker above the health bar on selected completed gates (keeps archway clear!)
    if (bParams?.isGate && ent.completed && isSelected) {
      ctx.save();
      const pillY = topBarY - 12 * z;
      const label = ent.gateLocked
        ? 'დალუქული'
        : ent.gateOpen
          ? 'ავტო · ღია'
          : 'ავტო · დახურული';
      ctx.font = `700 ${Math.max(9, Math.round(10 * z))}px "Noto Sans Georgian", sans-serif`;
      const tw = ctx.measureText(label).width;
      const padX = 6 * z;
      ctx.fillStyle = 'rgba(18, 15, 11, 0.88)';
      ctx.strokeStyle = ent.gateLocked
        ? '#EF4444'
        : ent.gateOpen
          ? '#4ADE80'
          : '#F59E0B';
      ctx.lineWidth = 1.2;
      ctx.fillRect(drawCx - tw / 2 - padX, pillY - 7 * z, tw + padX * 2, 14 * z);
      ctx.strokeRect(drawCx - tw / 2 - padX, pillY - 7 * z, tw + padX * 2, 14 * z);
      ctx.fillStyle = ent.gateLocked
        ? '#FCA5A5'
        : ent.gateOpen
          ? '#86EFAC'
          : '#FDE68A';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, drawCx, pillY);
      ctx.restore();
    }
  } else if (
    ent.moduleId === 'palisade' ||
    ent.moduleId === 'stone_wall' ||
    ent.moduleId === 'wood_gate' ||
    ent.moduleId === 'gate' ||
    ent.moduleId === 'watchtower'
  ) {
    const res = drawProceduralFortification({
      ctx,
      cx,
      cy,
      z,
      ent,
      dipColor,
      params,
      camera,
      canvasWidth,
      canvasHeight,
      allEntities,
    });
    flagX = res.flagX;
    flagY = res.flagY;
    topBarY = res.topBarY;
  } else {
    // Minimal architectural fallback only during the first ~100ms while sprite loads
    ctx.save();
    ctx.globalAlpha = ent.completed ? 0.9 : 0.6;
    const bw = 20 * fw * z;
    const bh = 10 * fh * z;
    ctx.fillStyle = '#9C7A54';
    ctx.beginPath();
    ctx.moveTo(cx, cy - bh);
    ctx.lineTo(cx + bw, cy);
    ctx.lineTo(cx, cy + bh);
    ctx.lineTo(cx - bw, cy);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // 4. Mine Ore Piles distinguishing Coal (black) / Iron (steel) / Gold (bright gold)
  if (ent.completed && bParams?.mineOreVisual) {
    drawMineOreOverlay(ctx, cx, cy + 5 * z, z, bParams.mineOreVisual);
  }

  // 5. Animated Waving Rooftop Diplomatic Flag (frozen/muted on remembered fog buildings)
  if (!isFogMemory && ent.completed && ent.moduleId !== 'palisade' && ent.moduleId !== 'stone_wall') {
    drawWavingDiplomaticFlag(ctx, flagX, flagY, z, dipColor, nowSec + (ent.x * 0.7 + ent.y * 0.4));
  }

  // 6. Building Level Badge (I / II / III) when upgraded or selected
  const level = Math.max(1, ent.level || 1);
  if (!isFogMemory && ent.completed && (level > 1 || isSelected)) {
    const roman = level === 1 ? 'I' : level === 2 ? 'II' : level === 3 ? 'III' : `${level}`;
    ctx.save();
    const bx = flagX + 12 * z;
    const by = flagY - 6 * z;
    ctx.fillStyle = 'rgba(20, 17, 13, 0.88)';
    ctx.strokeStyle = dipColor;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(bx, by, 7.5 * Math.max(0.75, z), 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.font = `700 ${Math.max(8, Math.round(9 * z))}px "Noto Sans Georgian", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#F7E7B8';
    ctx.fillText(roman, bx, by + 0.5);
    ctx.restore();
  }

  // 7. Construction / Upgrade / Research / Farm Reseeding / Health Bars (never leak live HP/progress in fog memory!)
  const barW = Math.max(38, 22 * Math.max(fw, fh)) * z;
  const isUnstartedWallTile =
    !ent.completed &&
    ent.buildProgress <= 0.001 &&
    (ent.moduleId === 'palisade' || ent.moduleId === 'stone_wall');
  if (!isFogMemory) {
    if (!ent.completed) {
      if (!isUnstartedWallTile || isSelected) {
        drawProgressBar(ctx, drawCx, topBarY, barW, ent.buildProgress, '#E5B942');
      }
    } else {
      if (ent.hp < ent.maxHp || isSelected) {
        drawHealthBar(ctx, drawCx, topBarY, barW, ent.hp / Math.max(1, ent.maxHp), dipColor);
      }
      if (ent.upgrading) {
        const pct = 1 - ent.upgrading.remainingSec / Math.max(0.1, ent.upgrading.totalSec);
        drawProgressBar(ctx, drawCx, topBarY - 7 * z, barW, pct, '#38BDF8');
      } else if (ent.researching) {
        const pct = 1 - ent.researching.remainingSec / Math.max(0.1, ent.researching.totalSec);
        drawProgressBar(ctx, drawCx, topBarY - 7 * z, barW, pct, '#A855F7');
      } else if (ent.sowing) {
        const pct = 1 - ent.sowing.remainingSec / Math.max(0.1, ent.sowing.totalSec);
        drawProgressBar(ctx, drawCx, topBarY - 7 * z, barW, pct, '#FACC15');
      } else if (ent.reseeding) {
        const pct = 1 - ent.reseeding.remainingSec / Math.max(0.1, ent.reseeding.totalSec);
        drawProgressBar(ctx, drawCx, topBarY - 7 * z, barW, pct, '#4ADE80');
      }
    }
  }

  // 7.5 Explicit fallow/sowing/growth label for depleted farms (readable without relying on color alone)
  if (
    !isFogMemory &&
    ent.moduleId === 'farm' &&
    ent.completed &&
    (ent.farmDepleted || ent.sowing || ent.reseeding)
  ) {
    const isSowingNow = Boolean(ent.sowing);
    const isGrowingNow = Boolean(ent.reseeding);
    const tag = isSowingNow ? 'ითესება...' : isGrowingNow ? 'იზრდება...' : 'გამოფიტული';
    ctx.save();
    ctx.font = `700 ${Math.max(9, Math.round(10 * z))}px "Noto Sans Georgian", sans-serif`;
    ctx.textAlign = 'center';
    const tw = ctx.measureText(tag).width + 10;
    const ty = topBarY - (isSowingNow || isGrowingNow ? 14 : 6) * z;
    ctx.fillStyle = isSowingNow
      ? 'rgba(66, 46, 14, 0.92)'
      : isGrowingNow
        ? 'rgba(20, 48, 26, 0.90)'
        : 'rgba(64, 28, 16, 0.92)';
    ctx.fillRect(cx - tw / 2, ty - 11 * z, tw, 14 * z);
    ctx.strokeStyle = isSowingNow ? '#FACC15' : isGrowingNow ? '#4ADE80' : '#F59E0B';
    ctx.lineWidth = 1;
    ctx.strokeRect(cx - tw / 2, ty - 11 * z, tw, 14 * z);
    ctx.fillStyle = isSowingNow ? '#FEF08A' : isGrowingNow ? '#BBF7D0' : '#FDE68A';
    ctx.fillText(tag, cx, ty - 1 * z);
    ctx.restore();
  }

  // 8. Clean Georgian building name tag when selected
  if (isSelected) {
    const label = bParams?.shortName ?? ent.moduleId;
    ctx.save();
    ctx.font = `600 ${Math.max(10, Math.round(11 * z))}px "Noto Sans Georgian", sans-serif`;
    ctx.textAlign = 'center';
    const tw = ctx.measureText(label).width + 12;
    const ly = cy + (fh * 10 + 12) * z;
    ctx.fillStyle = 'rgba(20, 17, 13, 0.85)';
    ctx.fillRect(cx - tw / 2, ly - 10 * z, tw, 15 * z);
    ctx.strokeStyle = dipColor;
    ctx.lineWidth = 1;
    ctx.strokeRect(cx - tw / 2, ly - 10 * z, tw, 15 * z);
    ctx.fillStyle = '#F5EDD9';
    ctx.fillText(label, cx, ly + 1.5 * z);
    ctx.restore();
  }
}

function drawConstructionScaffolding(
  ctx: CanvasRenderingContext2D,
  left: number,
  top: number,
  w: number,
  h: number,
  progress: number,
  z: number,
): void {
  ctx.save();
  ctx.strokeStyle = '#7C542D';
  ctx.lineWidth = Math.max(1.2, 2.1 * z);
  const base = top + h * 0.88;
  const scafH = h * (0.35 + progress * 0.52);
  const cols = [left + w * 0.2, left + w * 0.5, left + w * 0.8];

  for (const x of cols) {
    ctx.beginPath();
    ctx.moveTo(x, base);
    ctx.lineTo(x, base - scafH);
    ctx.stroke();
  }
  // Cross beams
  ctx.strokeStyle = '#A67540';
  ctx.lineWidth = Math.max(1, 1.5 * z);
  for (let i = 1; i <= 2; i++) {
    const y = base - (scafH * i) / 2.4;
    ctx.beginPath();
    ctx.moveTo(cols[0], y);
    ctx.lineTo(cols[2], y);
    ctx.stroke();
  }
  ctx.restore();
}

function drawWavingDiplomaticFlag(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  z: number,
  color: string,
  phase: number,
): void {
  const poleH = 22 * z;
  const flagW = 16 * z;
  const flagH = 9.5 * z;
  const wave1 = Math.sin(phase * 4.5) * 2.1 * z;
  const wave2 = Math.cos(phase * 4.5 + 1.2) * 2.6 * z;

  ctx.save();
  // Wooden flagpole
  ctx.strokeStyle = '#3B2818';
  ctx.lineWidth = Math.max(1.4, 2.2 * z);
  ctx.beginPath();
  ctx.moveTo(x, y + 3 * z);
  ctx.lineTo(x, y - poleH);
  ctx.stroke();

  // Golden spear finial
  ctx.fillStyle = '#F2C94C';
  ctx.beginPath();
  ctx.arc(x, y - poleH - 1.5 * z, 2.2 * z, 0, Math.PI * 2);
  ctx.fill();

  // Waving swallowtail heraldic banner
  const topY = y - poleH + 1 * z;
  ctx.fillStyle = color;
  ctx.strokeStyle = 'rgba(18, 14, 10, 0.85)';
  ctx.lineWidth = Math.max(0.8, 1.1 * z);
  ctx.beginPath();
  ctx.moveTo(x, topY);
  ctx.quadraticCurveTo(x + flagW * 0.5, topY + wave1, x + flagW, topY + wave2);
  ctx.lineTo(x + flagW * 0.76, topY + flagH * 0.5 + wave2 * 0.85);
  ctx.lineTo(x + flagW, topY + flagH + wave2);
  ctx.quadraticCurveTo(x + flagW * 0.5, topY + flagH + wave1, x, topY + flagH);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Crisp light Georgian cross-bar accent on banner for extra contrast
  ctx.strokeStyle = 'rgba(255, 248, 226, 0.72)';
  ctx.lineWidth = Math.max(0.8, 1.1 * z);
  ctx.beginPath();
  ctx.moveTo(x + 2 * z, topY + flagH * 0.5);
  ctx.lineTo(x + flagW * 0.65, topY + flagH * 0.5 + wave1 * 0.6);
  ctx.stroke();
  ctx.restore();
}

interface UnitMotionSample {
  fromX: number;
  fromY: number;
  targetX: number;
  targetY: number;
  stepStartMs: number;
  stepDurationMs: number;
  renderX: number;
  renderY: number;
  lastMoveMs: number;
  vx: number;
  vy: number;
  walkPhaseFrames: number;
  actionPhaseFrames: number;
  lastDir8: SpriteDirection8;
  lastRenderMs: number;
}

const unitMotionCache = new Map<string, UnitMotionSample>();

function hashUnitPhase(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 1000) / 1000;
}

function updateUnitVisualMotion(
  ent: EntityInstance,
  nowMs: number,
  baseTickMs: number,
): UnitMotionSample {
  let motion = unitMotionCache.get(ent.id);
  if (!motion) {
    motion = {
      fromX: ent.x,
      fromY: ent.y,
      targetX: ent.x,
      targetY: ent.y,
      stepStartMs: nowMs,
      stepDurationMs: baseTickMs,
      renderX: ent.x,
      renderY: ent.y,
      lastMoveMs: -10000,
      vx: 0,
      vy: 0,
      walkPhaseFrames: hashUnitPhase(ent.id) * 8,
      actionPhaseFrames: hashUnitPhase(ent.id) * 8,
      lastDir8: 's',
      lastRenderMs: nowMs,
    };
    unitMotionCache.set(ent.id, motion);
    return motion;
  }

  const dx = ent.x - motion.targetX;
  const dy = ent.y - motion.targetY;
  const dist = Math.hypot(dx, dy);

  if (dist > 3.5) {
    // Teleport or sector reset — snap immediately without sliding across the map
    motion.fromX = ent.x;
    motion.fromY = ent.y;
    motion.targetX = ent.x;
    motion.targetY = ent.y;
    motion.renderX = ent.x;
    motion.renderY = ent.y;
    motion.stepStartMs = nowMs;
    motion.lastRenderMs = nowMs;
    return motion;
  }

  if (dist > 0.0008) {
    const dtStep = nowMs - motion.stepStartMs;
    if (motion.lastMoveMs > 0 && dtStep >= 45 && dtStep <= 380) {
      motion.stepDurationMs = Math.max(
        75,
        Math.min(220, motion.stepDurationMs * 0.65 + dtStep * 0.35),
      );
    } else {
      motion.stepDurationMs = baseTickMs;
    }
    motion.fromX = motion.renderX;
    motion.fromY = motion.renderY;
    motion.targetX = ent.x;
    motion.targetY = ent.y;
    motion.stepStartMs = nowMs;
    motion.vx = motion.lastMoveMs < 0 ? dx : motion.vx * 0.68 + dx * 0.32;
    motion.vy = motion.lastMoveMs < 0 ? dy : motion.vy * 0.68 + dy * 0.32;
    motion.lastMoveMs = nowMs;
  }

  const elapsed = Math.max(0, nowMs - motion.stepStartMs);
  const t =
    motion.stepDurationMs > 0
      ? Math.min(1, elapsed / motion.stepDurationMs)
      : 1;
  motion.renderX = motion.fromX + (motion.targetX - motion.fromX) * t;
  motion.renderY = motion.fromY + (motion.targetY - motion.fromY) * t;

  return motion;
}

function vectorToDirection8(gx: number, gy: number): SpriteDirection8 {
  const sx = gx - gy;
  const sy = (gx + gy) * 0.5;
  const deg = (Math.atan2(sy, sx) * 180) / Math.PI;
  if (deg >= -22.5 && deg < 22.5) return 'e';
  if (deg >= 22.5 && deg < 67.5) return 'se';
  if (deg >= 67.5 && deg < 112.5) return 's';
  if (deg >= 112.5 && deg < 157.5) return 'sw';
  if (deg >= 157.5 || deg < -157.5) return 'w';
  if (deg >= -157.5 && deg < -112.5) return 'nw';
  if (deg >= -112.5 && deg < -67.5) return 'n';
  return 'ne';
}

/**
 * Cossacks-scale 2.5D Georgian Units rendered from high-detail transparent sprites
 * with selection-only rings, 60fps interpolated movement, 8-way walk animation, and Tier-2 accents!
 */
function drawGeorgianUnit(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  z: number,
  ent: EntityInstance,
  isSelected: boolean,
  dipColor: string,
  params: GameParameters,
  snapshot: WorldSnapshot,
  nowSec: number,
  camera: CameraState,
  canvasWidth: number,
  canvasHeight: number,
  providedMotion?: UnitMotionSample,
  unitTerrain?: TerrainType,
): void {
  const isCavalry =
    ent.moduleId === 'cavalry' ||
    ent.moduleId === 'heavy_cavalry' ||
    ent.moduleId === 'kipchak_horse_archer' ||
    ent.moduleId === 'monaspa_cavalry';
  const isCannon =
    ent.moduleId === 'cannon' ||
    ent.moduleId === 'multi_barrel_organ' ||
    ent.moduleId === 'siege_bombard';
  const nowMs = nowSec * 1000;
  const baseTickMs = Math.max(60, Math.min(250, params.general.tickRateMs || 120));
  const motion = providedMotion ?? updateUnitVisualMotion(ent, nowMs, baseTickMs);

  const isPhysicallyMoving =
    nowMs - motion.lastMoveMs < Math.max(300, motion.stepDurationMs * 2.4);

  const isWorking =
    !isPhysicallyMoving &&
    (ent.buildTargetId != null ||
      ent.buildBridgeTargetId != null ||
      ent.buildRoadTargetId != null ||
      ent.repairTargetId != null ||
      ent.gatherTile != null ||
      ent.gatherFarmId != null ||
      ent.sowFarmTargetId != null);
  const isMoving =
    isPhysicallyMoving ||
    ent.targetX != null ||
    ent.dropoffTargetId != null ||
    (ent.stance === 'patrol' && ent.patrolRoute != null);

  const unitParam = params.units[ent.moduleId];
  const walkTempoScale =
    unitParam && unitParam.branch !== 'civilian' ? 0.5 : 1;

  const phase =
    nowSec * (8.5 * walkTempoScale) + hashUnitPhase(ent.id) * Math.PI * 2;
  const bob = isMoving ? Math.abs(Math.sin(phase)) * 1.4 * z : 0;
  const workSwing = isWorking ? Math.sin(nowSec * 10 + hashUnitPhase(ent.id) * 12) * 0.045 : 0;

  const linkedEntityId =
    ent.targetEntityId ??
    ent.buildTargetId ??
    ent.repairTargetId ??
    ent.sowFarmTargetId ??
    ent.gatherFarmId ??
    ent.dropoffTargetId ??
    null;
  const linkedEntity = linkedEntityId ? snapshot.entities[linkedEntityId] : undefined;
  const targetPos = linkedEntity
    ? { x: linkedEntity.x, y: linkedEntity.y }
    : ent.gatherTile
      ? { x: ent.gatherTile.x, y: ent.gatherTile.y }
      : ent.targetX != null && ent.targetY != null
        ? { x: ent.targetX, y: ent.targetY }
        : ent.stance === 'patrol' && ent.patrolRoute
          ? ent.patrolRoute.headingToStart
            ? { x: ent.patrolRoute.fromX, y: ent.patrolRoute.fromY }
            : { x: ent.patrolRoute.toX, y: ent.patrolRoute.toY }
          : null;

  // Determine screen facing (flip left when moving/working toward screen-left)
  let faceLeft = false;
  const destX = targetPos?.x ?? null;
  const destY = targetPos?.y ?? null;
  if (destX != null && destY != null) {
    const isoDx = (destX - motion.renderX) - (destY - motion.renderY);
    if (isoDx < -0.06) faceLeft = true;
  }

  const unitScale = Math.max(0.5, params.general.unitVisualScale ?? 1.0);
  const s = z * unitScale;

  // 1. Selection ring + tactical range/dead-zone rings + optional patrol A<->B indicator ONLY when unit is explicitly selected
  if (isSelected) {
    const uParam = params.units[ent.moduleId];
    if (uParam && uParam.branch === 'ranged') {
      const ownerTechs = snapshot.players[ent.ownerUid]?.researchedTechs;
      const effRange = getUnitEffectiveRange(uParam, ownerTechs, params, unitTerrain);
      const minRange = getUnitMinAttackRange(uParam);
      const halfW = (ISO_TILE_W * z) / 2;
      const halfH = (ISO_TILE_H * z) / 2;
      ctx.save();
      // Outer effective firing perimeter (includes high-ground hill bonus when standing on hill)
      ctx.strokeStyle =
        unitTerrain === 'hill' ? 'rgba(134, 239, 172, 0.34)' : 'rgba(245, 211, 108, 0.28)';
      ctx.lineWidth = Math.max(1.0, 1.25 * z);
      ctx.setLineDash([5 * z, 4 * z]);
      ctx.beginPath();
      ctx.ellipse(
        cx,
        cy + 1.8 * s,
        effRange * Math.SQRT2 * halfW,
        effRange * Math.SQRT2 * halfH,
        0,
        0,
        Math.PI * 2,
      );
      ctx.stroke();

      // Inner close-range dead-zone circle where arrow firing is strictly blocked
      if (minRange > 0) {
        ctx.strokeStyle = 'rgba(239, 68, 68, 0.45)';
        ctx.fillStyle = 'rgba(239, 68, 68, 0.06)';
        ctx.lineWidth = Math.max(1.0, 1.15 * z);
        ctx.setLineDash([3 * z, 3 * z]);
        ctx.beginPath();
        ctx.ellipse(
          cx,
          cy + 1.8 * s,
          minRange * Math.SQRT2 * halfW,
          minRange * Math.SQRT2 * halfH,
          0,
          0,
          Math.PI * 2,
        );
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }

    if (ent.stance === 'patrol' && ent.patrolRoute) {
      const pA = gridToScreen(
        ent.patrolRoute.fromX,
        ent.patrolRoute.fromY,
        camera,
        canvasWidth,
        canvasHeight,
      );
      const pB = gridToScreen(
        ent.patrolRoute.toX,
        ent.patrolRoute.toY,
        camera,
        canvasWidth,
        canvasHeight,
      );
      ctx.save();
      ctx.strokeStyle = 'rgba(192, 132, 252, 0.78)';
      ctx.lineWidth = Math.max(1.5, 2 * z);
      ctx.setLineDash([6 * z, 4 * z]);
      ctx.beginPath();
      ctx.moveTo(pA.sx, pA.sy);
      ctx.lineTo(pB.sx, pB.sy);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#C084FC';
      for (const pt of [pA, pB]) {
        ctx.beginPath();
        ctx.arc(pt.sx, pt.sy, Math.max(3, 3.8 * z), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
    ctx.save();
    const ringRx = (isCavalry ? 10.8 : 7.2) * s;
    const ringRy = (isCavalry ? 5.3 : 3.5) * s;
    ctx.fillStyle = `${dipColor}30`;
    ctx.beginPath();
    ctx.ellipse(cx, cy + 1.8 * s, ringRx * 1.14, ringRy * 1.14, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = dipColor;
    ctx.lineWidth = Math.max(1.5, 2.0 * z);
    ctx.beginPath();
    ctx.ellipse(cx, cy + 1.8 * s, ringRx * 1.14, ringRy * 1.14, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // 2. Ground cast shadow
  ctx.fillStyle = 'rgba(14, 22, 10, 0.34)';
  ctx.beginPath();
  ctx.ellipse(
    cx + 1.4 * s,
    cy + 2.2 * s,
    (isCavalry ? 9.0 : 5.8) * s,
    (isCavalry ? 3.8 : 2.6) * s,
    0,
    0,
    Math.PI * 2,
  );
  ctx.fill();

  const uy = cy - bob * 0.75;
  const rawUnitState = resolveUnitSpriteState(ent);
  const unitState =
    isPhysicallyMoving && rawUnitState !== 'death' && (ent.attackCooldown ?? 0) <= 0
      ? 'walk'
      : rawUnitState;
  const gatherTileTerrain = ent.gatherTile
    ? getEffectiveTerrainAt(
        ent.gatherTile.x,
        ent.gatherTile.y,
        params.general.mapWidth,
        params.general.mapHeight,
        snapshot.terrainOverrides,
        snapshot.mapSeed ?? params.mapGeneration?.seed ?? 1011,
        params.mapGeneration,
        snapshot.regionId,
        snapshot.sectorId,
      )
    : null;
  const targetFarmReseeding =
    ent.gatherFarmId != null
      ? Boolean(snapshot.entities[ent.gatherFarmId]?.reseeding)
      : false;
  const unitSubState =
    unitState === 'walk'
      ? null
      : resolveUnitActionSubState(ent, {
          gatherTileTerrain,
          targetFarmReseeding,
        });
  const unitDir8 =
    isPhysicallyMoving && Math.hypot(motion.vx, motion.vy) > 0.002
      ? vectorToDirection8(motion.vx, motion.vy)
      : resolveEntityDirection8(ent, targetPos);
  motion.lastDir8 = unitDir8;

  const sprite = getUnitSprite(
    ent.moduleId,
    ent.gender,
    ent.regionalStyle,
    unitState,
    unitSubState,
    unitDir8,
  );
  let topBarY = uy - (isCavalry ? 32 : 22) * s;

  if (sprite) {
    const hasSpriteFrames = sprite.frameCount > 1;
    const renderY = hasSpriteFrames ? cy : uy;
    const visibleCharH = HUMAN_REF_HEIGHT_PX * s * sprite.spec.heightMultiplier;
    const drawH = visibleCharH / Math.max(0.35, sprite.contentHeightRatio || 1);
    const aspect = sprite.width / Math.max(1, sprite.height);
    const drawW = drawH * aspect;
    const anchorYFrac = sprite.contentAnchorY ?? sprite.spec.groundAnchorY;
    const anchorBottomY = renderY + 2.6 * s;
    topBarY = anchorBottomY - visibleCharH - 4 * z;

    const dtRenderSec = Math.min(0.08, Math.max(0, (nowMs - motion.lastRenderMs) / 1000));
    motion.lastRenderMs = nowMs;
    if (hasSpriteFrames) {
      if (unitState === 'walk' && isPhysicallyMoving) {
        const walkFps = (sprite.frameCount >= 8 ? 9.6 : 5.4) * walkTempoScale;
        motion.walkPhaseFrames = (motion.walkPhaseFrames + dtRenderSec * walkFps) % 10000;
      } else if (unitState === 'work' && isWorking) {
        const workFps = 7.5;
        motion.actionPhaseFrames = (motion.actionPhaseFrames + dtRenderSec * workFps) % 10000;
      }
    }
    const activePhase =
      unitState === 'work' ? motion.actionPhaseFrames : motion.walkPhaseFrames;
    const frameIdx = hasSpriteFrames
      ? Math.floor(activePhase) % sprite.frameCount
      : 0;
    const frameCanvas = sprite.frames[frameIdx] ?? sprite.canvas;

    // Only mirror horizontally when falling back to a single/non-directional sprite
    const shouldFlipLeft = !sprite.spec.isDirectional && faceLeft;

    ctx.save();
    ctx.translate(cx, anchorBottomY);
    if (workSwing !== 0 && !hasSpriteFrames) {
      ctx.rotate(workSwing);
    }
    if (shouldFlipLeft) {
      ctx.scale(-1, 1);
    }
    ctx.drawImage(
      frameCanvas,
      -drawW / 2,
      -drawH * anchorYFrac,
      drawW,
      drawH,
    );

    // Tier-2 distinct metallic/heraldic visual accents for Crossbowman & Heavy Cavalry
    if (sprite.spec.tier2Overlay === 'crossbow') {
      ctx.strokeStyle = '#6D4420';
      ctx.lineWidth = Math.max(1.1, 1.5 * s);
      ctx.beginPath();
      ctx.moveTo(1.5 * s, -visibleCharH * 0.56);
      ctx.lineTo(7.5 * s, -visibleCharH * 0.56);
      ctx.stroke();
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = Math.max(1.0, 1.3 * s);
      ctx.beginPath();
      ctx.moveTo(5.8 * s, -visibleCharH * 0.68);
      ctx.lineTo(5.8 * s, -visibleCharH * 0.44);
      ctx.stroke();
    } else if (sprite.spec.tier2Overlay === 'heavy_cavalry') {
      ctx.fillStyle = dipColor;
      ctx.strokeStyle = '#F2C94C';
      ctx.lineWidth = Math.max(0.8, 1.0 * s);
      ctx.beginPath();
      ctx.moveTo(drawW * 0.14, -visibleCharH * 0.86);
      ctx.lineTo(drawW * 0.36, -visibleCharH * 0.8);
      ctx.lineTo(drawW * 0.1, -visibleCharH * 0.74);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (sprite.spec.tier2Overlay === 'monaspa_infantry') {
      // Royal Monaspa golden-trimmed crimson tower shield & crown crest
      ctx.fillStyle = '#9E2A2B';
      ctx.strokeStyle = '#F2C94C';
      ctx.lineWidth = Math.max(1.0, 1.3 * s);
      ctx.beginPath();
      ctx.roundRect(1.2 * s, -visibleCharH * 0.64, 5.2 * s, 8.6 * s, 1.4 * s);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#F2C94C';
      ctx.beginPath();
      ctx.arc(3.8 * s, -visibleCharH * 0.48, 1.1 * s, 0, Math.PI * 2);
      ctx.fill();
    } else if (sprite.spec.tier2Overlay === 'kipchak_horse_archer') {
      // Steppe curved composite bow accent on rider
      ctx.strokeStyle = '#F59E0B';
      ctx.lineWidth = Math.max(1.2, 1.5 * s);
      ctx.beginPath();
      ctx.arc(3.2 * s, -visibleCharH * 0.56, 4.6 * s, -Math.PI * 0.42, Math.PI * 0.42);
      ctx.stroke();
      ctx.strokeStyle = '#F8FAFC';
      ctx.lineWidth = Math.max(0.6, 0.8 * s);
      ctx.beginPath();
      ctx.moveTo(4.2 * s, -visibleCharH * 0.56 - 4.4 * s);
      ctx.lineTo(4.2 * s, -visibleCharH * 0.56 + 4.4 * s);
      ctx.stroke();
    } else if (sprite.spec.tier2Overlay === 'monaspa_cavalry') {
      // Elite Royal Monaspa Guard double-tailed golden war banner & lance
      ctx.strokeStyle = '#FDE68A';
      ctx.lineWidth = Math.max(1.1, 1.3 * s);
      ctx.beginPath();
      ctx.moveTo(drawW * 0.14, -visibleCharH * 0.98);
      ctx.lineTo(drawW * 0.14, -visibleCharH * 0.35);
      ctx.stroke();
      ctx.fillStyle = '#B91C1C';
      ctx.strokeStyle = '#F2C94C';
      ctx.lineWidth = Math.max(0.9, 1.1 * s);
      ctx.beginPath();
      ctx.moveTo(drawW * 0.14, -visibleCharH * 0.96);
      ctx.lineTo(drawW * 0.44, -visibleCharH * 0.9);
      ctx.lineTo(drawW * 0.3, -visibleCharH * 0.84);
      ctx.lineTo(drawW * 0.44, -visibleCharH * 0.78);
      ctx.lineTo(drawW * 0.14, -visibleCharH * 0.75);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    ctx.restore();

    // Compact carried resource badge tucked neatly beside peasant's hip/back
    if (ent.moduleId === 'worker' && ent.carriedResource && (ent.carriedAmount ?? 0) > 0) {
      const cargoColor = params.resources[ent.carriedResource]?.color ?? '#E5B942';
      const facingWestSide =
        unitDir8 === 'w' || unitDir8 === 'nw' || unitDir8 === 'sw' || shouldFlipLeft;
      const clampedS = Math.min(s, 2.5);
      const badgeR = Math.max(1.2, 1.25 * clampedS);
      ctx.save();
      ctx.fillStyle = cargoColor;
      ctx.strokeStyle = '#1B1611';
      ctx.lineWidth = Math.max(0.65, 0.75 * clampedS);
      ctx.beginPath();
      ctx.arc(
        cx + (facingWestSide ? 4.2 : -4.2) * clampedS,
        renderY - visibleCharH * 0.42,
        badgeR,
        0,
        Math.PI * 2,
      );
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  } else if (isCannon) {
    drawProceduralCannon(
      ctx,
      cx,
      uy,
      s,
      dipColor,
      unitDir8,
      ent.attackCooldown ?? 0,
      ent.moduleId,
    );
    topBarY = uy - (ent.moduleId === 'siege_bombard' ? 28 : 24) * s;
  } else {
    // Crisp fallback silhouette during the first ~100ms while sprite loads
    ctx.fillStyle = dipColor;
    ctx.fillRect(cx - 3 * s, uy - 10 * s, 6 * s, 9 * s);
    ctx.fillStyle = '#E8C5A0';
    ctx.beginPath();
    ctx.arc(cx, uy - 12 * s, 2.4 * s, 0, Math.PI * 2);
    ctx.fill();
  }

  const unitParamForBars = params.units[ent.moduleId];
  const showReloadBar = Boolean(
    ent.hp > 0 &&
      unitParamForBars &&
      (unitParamForBars.branch === 'ranged' || unitParamForBars.branch === 'artillery'),
  );
  const hasHealthBar = ent.hp < ent.maxHp || isSelected;
  const unitBarW = Math.max(16, (isCavalry || isCannon ? 22 : 16) * s);

  if (ent.outOfAmmo) {
    ctx.save();
    const badgeY = topBarY - (showReloadBar ? 17 : 12) * z;
    ctx.font = `700 ${Math.max(8, Math.round(9.5 * z))}px system-ui, sans-serif`;
    const warnTxt = '⚠ უტყვიოდ';
    const tw = ctx.measureText(warnTxt).width;
    ctx.fillStyle = 'rgba(127, 29, 29, 0.92)';
    ctx.strokeStyle = '#F87171';
    ctx.lineWidth = 1;
    ctx.fillRect(cx - tw / 2 - 4, badgeY - 9, tw + 8, 13);
    ctx.strokeRect(cx - tw / 2 - 4, badgeY - 9, tw + 8, 13);
    ctx.fillStyle = '#FEE2E2';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(warnTxt, cx, badgeY - 2.5);
    ctx.restore();
  }

  if (ent.healedAtTick != null && snapshot.tick - ent.healedAtTick <= 4 && ent.hp > 0) {
    ctx.save();
    const pulseY = topBarY - (showReloadBar ? 9 : 5) * z;
    const plusX = cx + unitBarW / 2 + 5 * z;
    ctx.fillStyle = '#4ADE80';
    ctx.strokeStyle = '#052E16';
    ctx.lineWidth = 1.6;
    ctx.font = `900 ${Math.max(10, Math.round(11 * z))}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.strokeText('+', plusX, pulseY);
    ctx.fillText('+', plusX, pulseY);
    ctx.restore();
  }

  if (hasHealthBar) {
    drawHealthBar(
      ctx,
      cx,
      topBarY,
      unitBarW,
      ent.hp / Math.max(1, ent.maxHp),
      dipColor,
    );
  }

  if (showReloadBar && unitParamForBars) {
    const ownerTechs = snapshot.players[ent.ownerUid]?.researchedTechs ?? [];
    const maxReloadSec = Math.max(
      0.2,
      getUnitEffectiveReloadSec(unitParamForBars, ownerTechs, params),
    );
    const remSec = Math.max(0, ent.attackCooldown ?? 0);
    const isReady = remSec <= 0.001;
    const reloadRatio = isReady ? 1 : Math.max(0, Math.min(1, 1 - remSec / maxReloadSec));
    const reloadBarY = hasHealthBar ? topBarY - 4.4 : topBarY;
    const reloadH = 3.0;
    ctx.fillStyle = 'rgba(10, 14, 20, 0.88)';
    ctx.fillRect(cx - unitBarW / 2, reloadBarY, unitBarW, reloadH);
    ctx.fillStyle = isReady ? '#F59E0B' : '#38BDF8';
    ctx.fillRect(
      cx - unitBarW / 2 + 0.5,
      reloadBarY + 0.5,
      Math.max(0, (unitBarW - 1) * reloadRatio),
      reloadH - 1,
    );
  }
}

function drawRallyPointOverlay(
  ctx: CanvasRenderingContext2D,
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  z: number,
  color: string,
  nowSec: number,
  isPreview: boolean,
): void {
  ctx.save();
  // Dashed tactical path from building doorway to rally flag
  ctx.strokeStyle = isPreview ? 'rgba(245, 211, 108, 0.85)' : 'rgba(245, 224, 152, 0.78)';
  ctx.lineWidth = Math.max(1.3, 1.8 * z);
  ctx.setLineDash([6 * z, 4 * z]);
  ctx.lineDashOffset = -nowSec * 16 * z;
  ctx.beginPath();
  ctx.moveTo(fromX, fromY);
  ctx.lineTo(toX, toY);
  ctx.stroke();
  ctx.setLineDash([]);

  // Ground anchor ring at rally spot
  ctx.strokeStyle = color;
  ctx.fillStyle = `${color}30`;
  ctx.lineWidth = Math.max(1.4, 1.8 * z);
  ctx.beginPath();
  ctx.ellipse(toX, toY, 9.5 * z, 4.8 * z, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Waving Cossacks Rally Flag planted at the spot
  drawWavingDiplomaticFlag(ctx, toX, toY, z * 0.95, color, nowSec * 1.15);
  ctx.restore();
}

function drawHealthBar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  y: number,
  w: number,
  ratio: number,
  accent: string,
): void {
  const h = 4.2;
  ctx.fillStyle = 'rgba(15, 13, 11, 0.88)';
  ctx.fillRect(cx - w / 2, y, w, h);
  ctx.fillStyle = ratio > 0.3 ? accent : '#EF4444';
  ctx.fillRect(
    cx - w / 2 + 0.6,
    y + 0.6,
    Math.max(0, (w - 1.2) * Math.max(0, Math.min(1, ratio))),
    h - 1.2,
  );
}

function drawProgressBar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  y: number,
  w: number,
  ratio: number,
  color: string,
): void {
  const h = 4.5;
  ctx.fillStyle = 'rgba(15, 13, 11, 0.88)';
  ctx.fillRect(cx - w / 2, y, w, h);
  ctx.fillStyle = color;
  ctx.fillRect(
    cx - w / 2 + 0.6,
    y + 0.6,
    Math.max(0, (w - 1.2) * Math.max(0, Math.min(1, ratio))),
    h - 1.2,
  );
}

let lastProjSyncTick = -1;
let lastProjSyncMs = 0;

function syncProjectileRenderClock(tick: number): void {
  if (tick !== lastProjSyncTick) {
    lastProjSyncTick = tick;
    lastProjSyncMs = performance.now();
  }
}

function drawWorldProjectile(
  ctx: CanvasRenderingContext2D,
  proj: WorldProjectile,
  snapshot: WorldSnapshot,
  camera: CameraState,
  width: number,
  height: number,
  z: number,
): void {
  const from = gridToScreen(proj.fromX, proj.fromY, camera, width, height);
  const to = gridToScreen(proj.toX, proj.toY, camera, width, height);
  const elapsedSec = snapshot.paused
    ? 0
    : Math.max(0, (performance.now() - lastProjSyncMs) / 1000) * Math.max(0.5, snapshot.speed || 1);
  const t = Math.max(
    0,
    Math.min(1, proj.progress + elapsedSec / Math.max(0.05, proj.durationSec)),
  );

  const launchLift = 11 * z;
  const endLift = 5 * z;
  const arcScale = 32 * z;

  const evalPos = (u: number): { sx: number; sy: number; gx: number; gy: number; lift: number } => {
    const gx = from.sx + (to.sx - from.sx) * u;
    const gy = from.sy + (to.sy - from.sy) * u;
    const parabolicLift = proj.arcHeight * arcScale * 4 * u * (1 - u);
    const bodyHeight = launchLift * (1 - u) + endLift * u;
    return {
      sx: gx,
      sy: gy - bodyHeight - parabolicLift,
      gx,
      gy,
      lift: bodyHeight + parabolicLift,
    };
  };

  const cur = evalPos(t);
  const ahead = evalPos(Math.min(1, t + 0.035));
  const behind = evalPos(Math.max(0, t - 0.045));
  let angle = Math.atan2(ahead.sy - cur.sy, ahead.sx - cur.sx);
  if (Math.abs(ahead.sy - cur.sy) + Math.abs(ahead.sx - cur.sx) < 0.001) {
    angle = Math.atan2(to.sy - from.sy, to.sx - from.sx);
  }

  ctx.save();
  // Ground shadow directly below flying projectile
  const shadowScale = Math.max(0.45, 1 - cur.lift / (90 * z));
  ctx.fillStyle = `rgba(15, 23, 42, ${(0.28 * shadowScale).toFixed(2)})`;
  ctx.beginPath();
  ctx.ellipse(
    cur.gx,
    cur.gy,
    Math.max(2.0, 4.2 * z * shadowScale),
    Math.max(1.0, 1.8 * z * shadowScale),
    Math.atan2(to.sy - from.sy, to.sx - from.sx),
    0,
    Math.PI * 2,
  );
  ctx.fill();

  // Subtle air streak trail
  ctx.strokeStyle =
    proj.kind === 'bolt' ? 'rgba(226, 232, 240, 0.48)' : 'rgba(254, 240, 138, 0.36)';
  ctx.lineWidth = Math.max(1.0, (proj.kind === 'bolt' ? 1.8 : 1.3) * z);
  ctx.beginPath();
  ctx.moveTo(behind.sx, behind.sy);
  ctx.lineTo(cur.sx, cur.sy);
  ctx.stroke();

  // Oriented arrow or crossbow bolt body
  ctx.translate(cur.sx, cur.sy);
  ctx.rotate(angle);
  if (proj.kind === 'bolt') {
    const halfLen = Math.max(4.5, 6.2 * z);
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = Math.max(1.6, 2.2 * z);
    ctx.beginPath();
    ctx.moveTo(-halfLen, 0);
    ctx.lineTo(halfLen * 0.65, 0);
    ctx.stroke();

    // Heavy steel bolt tip
    ctx.fillStyle = '#E2E8F0';
    ctx.beginPath();
    ctx.moveTo(halfLen * 1.15, 0);
    ctx.lineTo(halfLen * 0.35, -2.1 * z);
    ctx.lineTo(halfLen * 0.35, 2.1 * z);
    ctx.closePath();
    ctx.fill();
  } else {
    const halfLen = Math.max(5.5, 8.0 * z);
    // Wooden arrow shaft
    ctx.strokeStyle = '#D99B52';
    ctx.lineWidth = Math.max(1.2, 1.5 * z);
    ctx.beginPath();
    ctx.moveTo(-halfLen, 0);
    ctx.lineTo(halfLen * 0.72, 0);
    ctx.stroke();

    // Feather fletching
    ctx.strokeStyle = '#F8FAFC';
    ctx.lineWidth = Math.max(1.0, 1.2 * z);
    ctx.beginPath();
    ctx.moveTo(-halfLen, 0);
    ctx.lineTo(-halfLen - 2.2 * z, -1.8 * z);
    ctx.moveTo(-halfLen, 0);
    ctx.lineTo(-halfLen - 2.2 * z, 1.8 * z);
    ctx.stroke();

    // Steel arrowhead
    ctx.fillStyle = '#F8FAFC';
    ctx.beginPath();
    ctx.moveTo(halfLen * 1.1, 0);
    ctx.lineTo(halfLen * 0.55, -1.7 * z);
    ctx.lineTo(halfLen * 0.55, 1.7 * z);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function drawEffect(
  ctx: CanvasRenderingContext2D,
  fx: CombatEffect,
  camera: CameraState,
  width: number,
  height: number,
  z: number,
): void {
  const from = gridToScreen(fx.fromX, fx.fromY, camera, width, height);
  const to = gridToScreen(fx.toX, fx.toY, camera, width, height);

  if (fx.kind === 'arrow') {
    const ageMs = Math.max(0, Date.now() - fx.createdAt);
    const fade = Math.max(0, 1 - ageMs / 380);
    if (fade <= 0) return;
    const hitAngle = Math.atan2(to.sy - from.sy, to.sx - from.sx);
    ctx.save();
    ctx.globalAlpha = fade;
    ctx.translate(to.sx, to.sy - 10 * z);
    // Crisp impact spark ring
    ctx.strokeStyle = '#FDE047';
    ctx.lineWidth = Math.max(1.1, 1.5 * z);
    ctx.beginPath();
    ctx.arc(0, 0, (3.2 + (1 - fade) * 5) * z, 0, Math.PI * 2);
    ctx.stroke();

    // Short arrow stub flash on target
    ctx.rotate(hitAngle);
    ctx.strokeStyle = '#FEF08A';
    ctx.lineWidth = Math.max(1.2, 1.6 * z);
    ctx.beginPath();
    ctx.moveTo(-9 * z, 0);
    ctx.lineTo(1.5 * z, 0);
    ctx.stroke();
    ctx.restore();
  } else if (fx.kind === 'arrow_miss') {
    const ageMs = Math.max(0, Date.now() - fx.createdAt);
    const fade = Math.max(0, 1 - Math.max(0, ageMs - 500) / 1100);
    if (fade <= 0) return;
    const dirAngle = Math.atan2(to.sy - from.sy, to.sx - from.sx);
    ctx.save();
    // Initial small turf dust ring
    if (ageMs < 320) {
      const dustT = ageMs / 320;
      ctx.strokeStyle = `rgba(214, 201, 180, ${(0.55 * (1 - dustT)).toFixed(2)})`;
      ctx.lineWidth = Math.max(1, 1.2 * z);
      ctx.beginPath();
      ctx.ellipse(
        to.sx,
        to.sy,
        (3 + dustT * 6) * z,
        (1.6 + dustT * 3) * z,
        0,
        0,
        Math.PI * 2,
      );
      ctx.stroke();
    }
    // Tilted arrow embedded into the ground
    ctx.globalAlpha = fade;
    const tailDx = -Math.cos(dirAngle) * 7.5 * z;
    const tailDy = -Math.sin(dirAngle) * 3.8 * z - 5.8 * z;
    ctx.strokeStyle = '#C98A46';
    ctx.lineWidth = Math.max(1.1, 1.4 * z);
    ctx.beginPath();
    ctx.moveTo(to.sx, to.sy);
    ctx.lineTo(to.sx + tailDx, to.sy + tailDy);
    ctx.stroke();

    // White feather tip sticking up
    ctx.fillStyle = '#E2E8F0';
    ctx.beginPath();
    ctx.arc(to.sx + tailDx, to.sy + tailDy, Math.max(1.0, 1.3 * z), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  } else if (fx.kind === 'cannonball') {
    const progress = Math.max(0, Math.min(1, (Date.now() - fx.createdAt) / 550));
    const midX = (from.sx + to.sx) * 0.5;
    const arcLift = Math.max(16, Math.hypot(to.sx - from.sx, to.sy - from.sy) * 0.25) * z;
    const curX = from.sx + (to.sx - from.sx) * progress;
    const curY =
      from.sy - 9 * z + (to.sy - from.sy) * progress - Math.sin(progress * Math.PI) * arcLift;

    ctx.save();
    // Smoke trail line
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.35)';
    ctx.lineWidth = Math.max(1.2, 2.2 * z);
    ctx.beginPath();
    ctx.moveTo(from.sx, from.sy - 9 * z);
    ctx.quadraticCurveTo(midX, (from.sy + to.sy) * 0.5 - arcLift - 9 * z, to.sx, to.sy - 6 * z);
    ctx.stroke();

    // Muzzle flash near start
    if (progress < 0.35) {
      ctx.fillStyle = 'rgba(251, 146, 60, 0.72)';
      ctx.beginPath();
      ctx.arc(from.sx, from.sy - 9 * z, 5.5 * z, 0, Math.PI * 2);
      ctx.fill();
    }

    // Iron/bronze cannonball projectile
    ctx.fillStyle = '#1E293B';
    ctx.strokeStyle = '#F59E0B';
    ctx.lineWidth = Math.max(0.9, 1.1 * z);
    ctx.beginPath();
    ctx.arc(curX, curY, Math.max(2.6, 3.2 * z), 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Impact shockwave & flame burst
    if (progress > 0.55) {
      const impT = (progress - 0.55) / 0.45;
      ctx.strokeStyle = `rgba(249, 115, 22, ${(1 - impT * 0.7).toFixed(2)})`;
      ctx.lineWidth = Math.max(1.4, 2.2 * z);
      ctx.beginPath();
      ctx.ellipse(to.sx, to.sy - 4 * z, (6 + impT * 14) * z, (3 + impT * 7) * z, 0, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = `rgba(250, 204, 21, ${(0.7 - impT * 0.5).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(to.sx, to.sy - 7 * z, (4.5 + impT * 4) * z, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  } else if (fx.kind === 'melee') {
    ctx.save();
    ctx.strokeStyle = '#EF4444';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(to.sx, to.sy - 11 * z, 8 * z, 0, Math.PI * 1.4);
    ctx.stroke();
    ctx.restore();
  } else if (fx.kind === 'gather' && fx.label) {
    ctx.save();
    ctx.font = '600 10.5px "Noto Sans Georgian", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#F7E7B8';
    ctx.fillText(fx.label, from.sx, from.sy - 24 * z);
    ctx.restore();
  } else if (fx.kind === 'deposit' && fx.label) {
    ctx.save();
    ctx.font = '700 12px "Noto Sans Georgian", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#FDE047';
    ctx.fillText(fx.label, from.sx, from.sy - 42 * z);
    ctx.restore();
  } else if (fx.kind === 'upgrade' && fx.label) {
    ctx.save();
    ctx.font = '700 12.5px "Noto Sans Georgian", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#38BDF8';
    ctx.fillText(fx.label, from.sx, from.sy - 56 * z);
    ctx.restore();
  } else if (fx.kind === 'build' || fx.kind === 'repair') {
    ctx.save();
    ctx.fillStyle = fx.kind === 'repair' ? '#34D399' : '#F2C94C';
    ctx.beginPath();
    ctx.arc(to.sx, to.sy - 16 * z, 3.5 * z, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

function drawProceduralFortification(args: {
  ctx: CanvasRenderingContext2D;
  cx: number;
  cy: number;
  z: number;
  ent: EntityInstance;
  dipColor: string;
  params: GameParameters;
  camera: CameraState;
  canvasWidth: number;
  canvasHeight: number;
  allEntities: EntityInstance[];
}): { flagX: number; flagY: number; topBarY: number } {
  const { ctx, cx, cy, z, ent, dipColor, params, camera, canvasWidth, canvasHeight, allEntities } =
    args;
  const ex = Math.round(ent.x);
  const ey = Math.round(ent.y);
  const level = Math.max(1, ent.level || 1);

  // Completed wall/palisade tiles only connect to completed neighbors so the last finished tile keeps its
  // endpoint bastion/turret until the adjacent segment finishes building (100% completed).
  // Uncompleted tiles see all neighboring wall/palisade tiles so blueprints and rising segments align cleanly.
  const hasWallNeighbor = (nx: number, ny: number): boolean =>
    allEntities.some((other) => {
      if (other.id === ent.id || other.entityType !== 'building') return false;
      const bp = params.buildings[other.moduleId];
      if (!bp?.isFortification && !bp?.allowAdjacentWall) return false;
      if (ent.completed && !other.completed) return false;
      const ox = Math.round(other.x);
      const oy = Math.round(other.y);
      return getEntityFootprintCells(ox, oy, bp, other.orientation).some(
        (c) => c.x === nx && c.y === ny,
      );
    });

  // All 8 grid directions: N, E, S, W + NE, SE, SW, NW (supports horizontal, vertical, diagonals & corners).
  // Suppress diagonal shortcuts whenever EITHER adjacent cardinal neighbor is present (prevents triple turrets & diagonal bridges on 90° L-corners).
  const connN = hasWallNeighbor(ex, ey - 1);
  const connE = hasWallNeighbor(ex + 1, ey);
  const connS = hasWallNeighbor(ex, ey + 1);
  const connW = hasWallNeighbor(ex - 1, ey);
  const connNE = hasWallNeighbor(ex + 1, ey - 1) && !(connN || connE);
  const connSE = hasWallNeighbor(ex + 1, ey + 1) && !(connS || connE);
  const connSW = hasWallNeighbor(ex - 1, ey + 1) && !(connS || connW);
  const connNW = hasWallNeighbor(ex - 1, ey - 1) && !(connN || connW);

  const alpha = ent.completed ? 1 : 0.65 + ent.buildProgress * 0.3;

  if (ent.moduleId === 'watchtower') {
    const heightScale = (1 + (level - 1) * 0.14) * (ent.completed ? 1 : 0.4 + 0.6 * ent.buildProgress);
    const towerH = 54 * z * heightScale;
    const baseHalfW = 28 * z;
    const baseHalfH = 14 * z;
    const topHalfW = 21 * z;
    const topHalfH = 10.5 * z;

    ctx.save();
    ctx.globalAlpha = alpha;

    // Cast ground shadow
    ctx.fillStyle = 'rgba(14, 20, 10, 0.36)';
    ctx.beginPath();
    ctx.ellipse(cx + 12 * z, cy + 7 * z, 36 * z, 18 * z, 0.12, 0, Math.PI * 2);
    ctx.fill();

    // Left sunlit stone face (SW-facing wall in iso)
    ctx.fillStyle = '#C9C0B1';
    ctx.strokeStyle = '#332C24';
    ctx.lineWidth = Math.max(0.9, 1.1 * z);
    ctx.beginPath();
    ctx.moveTo(cx - baseHalfW, cy);
    ctx.lineTo(cx, cy + baseHalfH);
    ctx.lineTo(cx, cy + topHalfH - towerH);
    ctx.lineTo(cx - topHalfW, cy - towerH);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Right shaded stone face (SE-facing wall)
    ctx.fillStyle = '#92887A';
    ctx.beginPath();
    ctx.moveTo(cx, cy + baseHalfH);
    ctx.lineTo(cx + baseHalfW, cy);
    ctx.lineTo(cx + topHalfW, cy - towerH);
    ctx.lineTo(cx, cy + topHalfH - towerH);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Stone masonry courses & dark arrow slits
    ctx.fillStyle = '#181410';
    ctx.fillRect(cx - 12 * z, cy - towerH * 0.56, 2.5 * z, 7.5 * z);
    ctx.fillRect(cx + 8 * z, cy - towerH * 0.56, 2.5 * z, 7.5 * z);

    // Timber overhanging hoarding / balcony gallery near top
    const galleryY = cy - towerH;
    ctx.fillStyle = '#6D4423';
    ctx.beginPath();
    ctx.moveTo(cx - 24 * z, galleryY);
    ctx.lineTo(cx, galleryY + 12 * z);
    ctx.lineTo(cx, galleryY + 6 * z);
    ctx.lineTo(cx - 24 * z, galleryY - 6 * z);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#4B2E17';
    ctx.beginPath();
    ctx.moveTo(cx, galleryY + 12 * z);
    ctx.lineTo(cx + 24 * z, galleryY);
    ctx.lineTo(cx + 24 * z, galleryY - 6 * z);
    ctx.lineTo(cx, galleryY + 6 * z);
    ctx.closePath();
    ctx.fill();

    // Pitched Georgian timber & shingle roof
    const roofPeakY = galleryY - 22 * z;
    ctx.fillStyle = '#8A3E24';
    ctx.beginPath();
    ctx.moveTo(cx, roofPeakY);
    ctx.lineTo(cx - 26 * z, galleryY - 4 * z);
    ctx.lineTo(cx, galleryY + 8 * z);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#632917';
    ctx.beginPath();
    ctx.moveTo(cx, roofPeakY);
    ctx.lineTo(cx, galleryY + 8 * z);
    ctx.lineTo(cx + 26 * z, galleryY - 4 * z);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Diplomatic trim ring on balcony
    ctx.strokeStyle = dipColor;
    ctx.lineWidth = Math.max(1.2, 1.8 * z);
    ctx.beginPath();
    ctx.moveTo(cx - 23 * z, galleryY - 2 * z);
    ctx.lineTo(cx, galleryY + 9.5 * z);
    ctx.lineTo(cx + 23 * z, galleryY - 2 * z);
    ctx.stroke();

    ctx.restore();
    if (!ent.completed) {
      drawConstructionScaffolding(ctx, cx - 28 * z, roofPeakY, 56 * z, towerH + 22 * z, ent.buildProgress, z);
    }
    return {
      flagX: cx,
      flagY: roofPeakY + 2 * z,
      topBarY: roofPeakY - 26 * z,
    };
  }

  if (ent.moduleId === 'gate' || ent.moduleId === 'wood_gate') {
    const orientNS = connN || connS || (!connE && !connW);
    const axisDir = orientNS ? { dx: 0, dy: 0.48 } : { dx: 0.48, dy: 0 };
    const pA = gridToScreen(ex - axisDir.dx, ey - axisDir.dy, camera, canvasWidth, canvasHeight);
    const pB = gridToScreen(ex + axisDir.dx, ey + axisDir.dy, camera, canvasWidth, canvasHeight);
    const gateH = 26 * z * (ent.completed ? 1 : 0.45 + 0.55 * ent.buildProgress);
    const archW = 6 * z;

    ctx.save();
    ctx.globalAlpha = alpha;

    // Cobblestone threshold underneath gate
    ctx.fillStyle = 'rgba(130, 125, 118, 0.72)';
    ctx.beginPath();
    ctx.ellipse(cx, cy + 1 * z, 18 * z, 9 * z, 0, 0, Math.PI * 2);
    ctx.fill();

    // Draw two stone gatehouse piers (further pier first, nearer pier second)
    const firstPier = pA.sy <= pB.sy ? pA : pB;
    const secondPier = pA.sy <= pB.sy ? pB : pA;

    const drawPier = (px: number, py: number) => {
      ctx.fillStyle = '#C9C0B0';
      ctx.strokeStyle = '#2B251D';
      ctx.lineWidth = Math.max(0.8, 1.0 * z);
      ctx.fillRect(px - archW, py - gateH, archW, gateH);
      ctx.strokeRect(px - archW, py - gateH, archW, gateH);
      ctx.fillStyle = '#928879';
      ctx.fillRect(px, py - gateH, archW, gateH);
      ctx.strokeRect(px, py - gateH, archW, gateH);
      // Crenellation cap
      ctx.fillStyle = '#DED7C8';
      ctx.fillRect(px - archW * 1.15, py - gateH - 3.5 * z, archW * 2.3, 4 * z);
      ctx.strokeRect(px - archW * 1.15, py - gateH - 3.5 * z, archW * 2.3, 4 * z);
    };

    drawPier(firstPier.sx, firstPier.sy);

    // Gate Doors (Closed vs Open!)
    if (!ent.gateOpen) {
      ctx.fillStyle = '#6E421E';
      ctx.strokeStyle = '#2B1809';
      ctx.lineWidth = Math.max(0.9, 1.1 * z);
      ctx.beginPath();
      ctx.moveTo(firstPier.sx, firstPier.sy);
      ctx.lineTo(secondPier.sx, secondPier.sy);
      ctx.lineTo(secondPier.sx, secondPier.sy - gateH * 0.78);
      ctx.lineTo(firstPier.sx, firstPier.sy - gateH * 0.78);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Iron cross straps
      ctx.strokeStyle = '#94A3B8';
      ctx.lineWidth = Math.max(1, 1.3 * z);
      ctx.beginPath();
      ctx.moveTo(firstPier.sx, firstPier.sy - gateH * 0.25);
      ctx.lineTo(secondPier.sx, secondPier.sy - gateH * 0.25);
      ctx.moveTo(firstPier.sx, firstPier.sy - gateH * 0.55);
      ctx.lineTo(secondPier.sx, secondPier.sy - gateH * 0.55);
      ctx.stroke();
    } else {
      // Swung-open oak leaves tucked beside piers + glowing passable chevron dot
      ctx.fillStyle = '#5B3516';
      ctx.fillRect(firstPier.sx - 2 * z, firstPier.sy - gateH * 0.72, 4 * z, gateH * 0.72);
      ctx.fillRect(secondPier.sx - 2 * z, secondPier.sy - gateH * 0.72, 4 * z, gateH * 0.72);
      ctx.fillStyle = '#4ADE80';
      ctx.beginPath();
      ctx.arc(cx, cy + 1 * z, 2.5 * z, 0, Math.PI * 2);
      ctx.fill();
    }

    drawPier(secondPier.sx, secondPier.sy);

    // Overhead stone lintel & timber watch-bridge connecting piers
    ctx.fillStyle = '#B8AF9F';
    ctx.strokeStyle = '#2B251D';
    ctx.lineWidth = Math.max(0.9, 1.1 * z);
    ctx.beginPath();
    ctx.moveTo(firstPier.sx, firstPier.sy - gateH * 0.76);
    ctx.lineTo(secondPier.sx, secondPier.sy - gateH * 0.76);
    ctx.lineTo(secondPier.sx, secondPier.sy - gateH * 1.02);
    ctx.lineTo(firstPier.sx, firstPier.sy - gateH * 1.02);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.restore();
    return {
      flagX: cx,
      flagY: cy - gateH * 1.05,
      topBarY: cy - gateH - 22 * z,
    };
  }

  // PALISADE or STONE WALL (Full 8-directional auto-tiling: horizontal, vertical, diagonals & reinforced corners)
  const isStone = ent.moduleId === 'stone_wall';
  const wallH =
    (isStone ? 24 + (level - 1) * 3 : 37 + (level - 1) * 2.5) *
    z *
    (ent.completed ? 1 : 0.35 + 0.65 * ent.buildProgress);

  // Ordered back-to-front in isometric depth (dx + dy ascending)
  const backDirs: Array<{ active: boolean; dx: number; dy: number; isDiag: boolean }> = [
    { active: connNW, dx: -0.5, dy: -0.5, isDiag: true },
    { active: connN, dx: 0, dy: -0.5, isDiag: false },
    { active: connW, dx: -0.5, dy: 0, isDiag: false },
    { active: connNE, dx: 0.5, dy: -0.5, isDiag: true },
    { active: connSW, dx: -0.5, dy: 0.5, isDiag: true },
  ];
  const frontDirs: Array<{ active: boolean; dx: number; dy: number; isDiag: boolean }> = [
    { active: connE, dx: 0.5, dy: 0, isDiag: false },
    { active: connS, dx: 0, dy: 0.5, isDiag: false },
    { active: connSE, dx: 0.5, dy: 0.5, isDiag: true },
  ];

  const activeDirs = [...backDirs, ...frontDirs].filter((d) => d.active);
  const activeCount = activeDirs.length;
  // Detect whether this tile forms a corner or junction (not a straight collinear pair)
  const isStraightPair =
    activeCount === 2 &&
    Math.abs(activeDirs[0].dx + activeDirs[1].dx) < 0.01 &&
    Math.abs(activeDirs[0].dy + activeDirs[1].dy) < 0.01;
  const isCornerOrJunction = activeCount === 0 || activeCount === 1 || activeCount >= 3 || !isStraightPair;

  // Unstarted queued wall/palisade tiles (0% buildProgress): draw a clean subtle isometric blueprint contour
  // instead of chopped-off partial sprites so the finished end-turret/post stands cleanly beside the planned line.
  if (!ent.completed && ent.buildProgress <= 0.001) {
    ctx.save();
    const hw = 28 * z;
    const hh = 14 * z;
    const strokeMain = isStone ? 'rgba(226, 222, 210, 0.72)' : 'rgba(229, 191, 122, 0.72)';
    const fillSoft = isStone ? 'rgba(214, 210, 198, 0.14)' : 'rgba(217, 179, 116, 0.14)';
    const lineAccent = isStone ? 'rgba(235, 231, 220, 0.82)' : 'rgba(238, 198, 126, 0.82)';

    // Subtle isometric tile ground contour
    ctx.fillStyle = fillSoft;
    ctx.strokeStyle = strokeMain;
    ctx.lineWidth = Math.max(1, 1.35 * z);
    ctx.setLineDash([4 * z, 3 * z]);
    ctx.beginPath();
    ctx.moveTo(cx, cy - hh);
    ctx.lineTo(cx + hw, cy);
    ctx.lineTo(cx, cy + hh);
    ctx.lineTo(cx - hw, cy);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Directional blueprint alignment guide along planned wall path
    ctx.setLineDash([]);
    ctx.strokeStyle = lineAccent;
    ctx.lineWidth = Math.max(1.4, (isStone ? 3.2 : 2.4) * z);
    ctx.lineCap = 'round';
    for (const d of activeDirs) {
      const edgePt = gridToScreen(ex + d.dx, ey + d.dy, camera, canvasWidth, canvasHeight);
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(edgePt.sx, edgePt.sy);
      ctx.stroke();
    }

    // Center stake / foundation peg marker (slightly bolder on planned corners/endpoints)
    const pegR = (isCornerOrJunction ? (isStone ? 4.4 : 3.6) : 2.4) * z;
    ctx.fillStyle = lineAccent;
    ctx.strokeStyle = 'rgba(24, 20, 14, 0.55)';
    ctx.lineWidth = Math.max(0.8, 1.0 * z);
    ctx.beginPath();
    ctx.ellipse(cx, cy, pegR, pegR * 0.55, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.restore();
    return {
      flagX: cx,
      flagY: cy - 16 * z,
      topBarY: cy - 22 * z,
    };
  }

  // High-resolution painterly Adjarian wooden palisade sprite compositor (all 8 directions + corner log bastions)
  if (!isStone) {
    const isoSprite = getPalisadePartSprite('iso');
    const horizSprite = getPalisadePartSprite('horiz');
    const vertSprite = getPalisadePartSprite('vert');
    const postSprite = getPalisadePartSprite('post');

    if (isoSprite && horizSprite && vertSprite && postSprite) {
      const logH = (37 + (level - 1) * 2.5) * z;

      // In iso/sprite.jpg (cropped 788x993): logs span u=0..0.945 (excluding protruding right rail stub at 0.945..1.00).
      // Each individual log is 0.6274 of sprite height -> isoH = logH / 0.6274 so log height matches horiz/gate wings.
      // Centers of log 1..12 span 0.933 of cropped width across 33.2*z screen width (~0.6*z bark overlap per seam).
      // Applying vertical shearY = -0.1636 keeps every log 100% upright while aligning bottom/top slopes to exact 2:1 (dy/dx = 0.5000).
      const isoCropFrac = 0.945;
      const isoW = 35.6 * z;
      const isoH = logH / 0.6274;
      const isoLeft = cx - isoW * 0.49;
      const isoTop = cy + 4.0 * z - 0.812 * isoH;

      // In horiz/sprite.jpg (1144x811): logs span u=0.025..0.975 (outermost rail tips occupy outer 2% each side).
      // Cropping to 0.02..0.98 removes dangling outer rail tabs while spanning 65.2*z (exact 64*z tile + 0.6*z overlap per side).
      const horizCropStart = 0.02;
      const horizCropSpan = 0.96;
      const horizW = 65.2 * z;
      const horizLeft = cx - horizW / 2;
      const horizTop = cy + 4.0 * z - logH;

      // In vert/sprite.jpg (68x1177): front-most log shaft+tip spans bottom 53% (0.47..1.00),
      // while cascading stepped spear tips behind it span top 47% (32.8*z ≈ full 32*z vertical tile height).
      const vertW = 12.2 * z;
      const vertFullH = logH / 0.53;

      // Check if wall terminates straight into a wood_gate / gatehouse flank (flush attachment, no extra tall end bastion)
      const neighborIsGate = (nx: number, ny: number): boolean =>
        allEntities.some((other) => {
          if (other.id === ent.id || other.entityType !== 'building') return false;
          const bp = params.buildings[other.moduleId];
          if (!bp?.isGate) return false;
          const ox = Math.round(other.x);
          const oy = Math.round(other.y);
          return getEntityFootprintCells(ox, oy, bp, other.orientation).some(
            (c) => c.x === nx && c.y === ny,
          );
        });

      const touchesGateStraight =
        activeCount === 1 &&
        ((connN && neighborIsGate(ex, ey - 1)) ||
          (connE && neighborIsGate(ex + 1, ey)) ||
          (connS && neighborIsGate(ex, ey + 1)) ||
          (connW && neighborIsGate(ex - 1, ey)) ||
          (connNE && neighborIsGate(ex + 1, ey - 1)) ||
          (connNW && neighborIsGate(ex - 1, ey - 1)) ||
          (connSE && neighborIsGate(ex + 1, ey + 1)) ||
          (connSW && neighborIsGate(ex - 1, ey + 1)));

      const drawBastion = isCornerOrJunction && !touchesGateStraight;

      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.globalAlpha = ent.completed ? 1 : 0.72 + ent.buildProgress * 0.25;

      // Continuous flat ground cast shadows (butt caps avoid dark polka-dot overlaps at tile joints)
      ctx.strokeStyle = 'rgba(16, 22, 10, 0.20)';
      ctx.lineWidth = Math.max(2, 5.6 * z);
      ctx.lineCap = 'butt';
      for (const d of activeDirs) {
        const edgePt = gridToScreen(ex + d.dx, ey + d.dy, camera, canvasWidth, canvasHeight);
        ctx.beginPath();
        ctx.moveTo(cx + 2.5 * z, cy + 3.2 * z);
        ctx.lineTo(edgePt.sx + 2.5 * z, edgePt.sy + 3.2 * z);
        ctx.stroke();
      }
      if (drawBastion) {
        ctx.fillStyle = 'rgba(16, 22, 10, 0.22)';
        ctx.beginPath();
        ctx.ellipse(cx + 2.5 * z, cy + 5.0 * z, 12.2 * z, 6.1 * z, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      // Progressive bottom-up reveal while villagers are raising the palisade
      if (!ent.completed) {
        const bottomY = cy + 16 * z;
        const totalRevealH = logH + 26 * z;
        const shownH = totalRevealH * Math.max(0.12, ent.buildProgress);
        ctx.beginPath();
        ctx.rect(cx - 56 * z, bottomY - shownH, 112 * z, shownH + 8 * z);
        ctx.clip();
      }

      const drawIsoSlice = (mirror: boolean, half: 'full' | 'left' | 'right') => {
        const sw = isoSprite.width;
        const sh = isoSprite.height;
        const usableSw = sw * isoCropFrac;
        const uStart = half === 'right' ? 0.45 : 0;
        const uSpan = half === 'full' ? 1 : half === 'left' ? 0.55 : 0.55;
        ctx.save();
        ctx.translate(cx, cy + 4.0 * z);
        if (mirror) {
          ctx.scale(-1, 1);
        }
        // Vertical shear tilts log baseline to exact 2:1 isometric tile slope (dy/dx = 0.5000) while keeping logs vertical
        ctx.transform(1, -0.1636, 0, 1, 0, 0);
        ctx.translate(-cx, -(cy + 4.0 * z));
        ctx.drawImage(
          isoSprite.canvas,
          usableSw * uStart,
          0,
          usableSw * uSpan,
          sh,
          isoLeft + isoW * uStart,
          isoTop,
          isoW * uSpan,
          isoH,
        );
        ctx.restore();
      };

      const drawHorizSlice = (half: 'full' | 'left' | 'right') => {
        const sw = horizSprite.width;
        const sh = horizSprite.height;
        const uStart = half === 'right' ? 0.47 : 0;
        const uSpan = half === 'full' ? 1 : 0.53;
        const sx = sw * (horizCropStart + horizCropSpan * uStart);
        const sWidth = sw * (horizCropSpan * uSpan);
        ctx.drawImage(
          horizSprite.canvas,
          sx,
          0,
          sWidth,
          sh,
          horizLeft + horizW * uStart,
          horizTop,
          horizW * uSpan,
          logH,
        );
      };

      const drawVertSegment = (mode: 'full' | 'nw' | 'se') => {
        const sw = vertSprite.width;
        const sh = vertSprite.height;
        if (mode === 'full') {
          // Single unified vertical cascade spanning the full 32*z N-S tile run at true logH height
          const baseY = cy + 20.0 * z;
          ctx.drawImage(
            vertSprite.canvas,
            0,
            0,
            sw,
            sh,
            cx - vertW / 2,
            baseY - vertFullH,
            vertW,
            vertFullH,
          );
          return;
        }
        if (mode === 'nw') {
          const baseY = cy + 5.5 * z;
          const nwH = logH + 17.5 * z;
          ctx.drawImage(
            vertSprite.canvas,
            0,
            0,
            sw,
            sh,
            cx - vertW / 2,
            baseY - nwH,
            vertW,
            nwH,
          );
          return;
        }
        // mode === 'se' exiting a corner bastion: crop upper 26% so front cascade begins cleanly below the bastion's parapet
        const srcY = sh * 0.26;
        const srcH = sh * 0.74;
        const drawH = logH + 14.5 * z;
        const baseY = cy + 20.0 * z;
        ctx.drawImage(
          vertSprite.canvas,
          0,
          srcY,
          sw,
          srcH,
          cx - vertW / 2,
          baseY - drawH,
          vertW,
          drawH,
        );
      };

      if (isStraightPair && connW && connE) {
        drawIsoSlice(false, 'full');
      } else if (isStraightPair && connN && connS) {
        drawIsoSlice(true, 'full');
      } else if (isStraightPair && connSW && connNE) {
        drawHorizSlice('full');
      } else if (isStraightPair && connNW && connSE) {
        drawVertSegment('full');
      } else {
        // Back & tucking half-segments (all palisade stubs tuck cleanly into the square corner/endpoint log bastion)
        if (connNW) drawVertSegment('nw');
        if (connN) drawIsoSlice(true, drawBastion ? 'left' : 'full');
        if (connW) drawIsoSlice(false, drawBastion ? 'left' : 'full');
        if (connNE) drawHorizSlice(drawBastion ? 'right' : 'full');
        if (connSW) drawHorizSlice(drawBastion ? 'left' : 'full');
        if (drawBastion) {
          if (connE) drawIsoSlice(false, 'right');
          if (connS) drawIsoSlice(true, 'right');
          if (connSE) drawVertSegment('se');
        }

        // Sturdy Adjarian corner/junction/endpoint square wooden log bastion (slightly taller than palisade)
        if (drawBastion) {
          const postH = logH * 1.24;
          const postAspect = postSprite.width / Math.max(1, postSprite.height);
          const postW = postH * postAspect;
          ctx.drawImage(
            postSprite.canvas,
            cx - postW / 2,
            cy + 8.8 * z - postH,
            postW,
            postH,
          );
        } else {
          // Flush gate join (no extra bastion): draw full palisade curtain in front order
          if (connE) drawIsoSlice(false, 'full');
          if (connS) drawIsoSlice(true, 'full');
          if (connSE) drawVertSegment('full');
        }
      }

      ctx.restore();
      return {
        flagX: cx,
        flagY: cy - logH - 6 * z,
        topBarY: cy - logH - 12 * z,
      };
    }
  }

  // Photorealistic Adjarian river-stone wall sprite compositor (all 8 directions + crenellated corner stone turrets)
  if (isStone) {
    const isoSprite = getStoneWallPartSprite('iso');
    const horizSprite = getStoneWallPartSprite('horiz');
    const vertSprite = getStoneWallPartSprite('vert');
    const postSprite = getStoneWallPartSprite('post');

    if (isoSprite && horizSprite && vertSprite && postSprite) {
      const stoneH = (44 + (level - 1) * 3) * z;

      // In stone_wall/iso/sprite.jpg (trimmed 942x836):
      // - Masonry body spans 0.6854 of trimmed height; bottom edge sits at vBot = 0.8509 at u = 0.50.
      // - Bottom edge UV slope dvBot/du = 0.48637 (raw dy/dx = +0.43164, true W->E down-right isometric).
      // - Cropping u=0.264..0.736 (span 0.472) advances by exactly 3 merlons per 32*z tile step with 1*z overlap each side,
      //   while dynamic isoShearY locks top & bottom courses to exact 2:1 isometric tile slope (dy/dx = 0.5000) at every level.
      const isoCropStart = 0.264;
      const isoCropSpan = 0.472;
      const isoW = 34.0 * z;
      const isoH = stoneH / 0.6854;
      const isoBaseY = cy + 6.0 * z;
      const isoLeft = cx - isoW * 0.5;
      const isoTop = isoBaseY - 0.8509 * isoH;
      const isoDrawnSlope = 0.48637 * ((isoCropSpan * isoH) / isoW);
      const isoShearY = 0.5 - isoDrawnSlope;

      // In stone_wall/horiz/sprite.jpg (trimmed 620x583): pure de-sheared interior of iso sprite.
      // Full SW->NE span is 64*z center-to-center (+2*z anti-seam overlap = 66*z).
      const horizCropStart = 0.0;
      const horizCropSpan = 1.0;
      const horizW = 66.0 * z;
      const horizH = stoneH * 1.02;
      const horizLeft = cx - horizW * 0.5;
      const horizTop = cy + 6.0 * z - horizH;

      // In stone_wall/vert/sprite.jpg (trimmed 303x1150): straight 90° vertical N-S wall with twin crenellations & front ashlar end-face.
      // Front ashlar face occupies bottom ~25% of sprite; cropping the bottom 58% yields 2.5 merlon pairs + full front face at 1:1 scale.
      const vertW = 24.5 * z;
      const vertFullH = stoneH + 34.0 * z;

      // Flush attachment into stone/wood gatehouse flanks without redundant corner bastion
      const neighborIsGate = (nx: number, ny: number): boolean =>
        allEntities.some((other) => {
          if (other.id === ent.id || other.entityType !== 'building') return false;
          const bp = params.buildings[other.moduleId];
          if (!bp?.isGate) return false;
          const ox = Math.round(other.x);
          const oy = Math.round(other.y);
          return getEntityFootprintCells(ox, oy, bp, other.orientation).some(
            (c) => c.x === nx && c.y === ny,
          );
        });

      const touchesGateStraight =
        activeCount === 1 &&
        ((connN && neighborIsGate(ex, ey - 1)) ||
          (connE && neighborIsGate(ex + 1, ey)) ||
          (connS && neighborIsGate(ex, ey + 1)) ||
          (connW && neighborIsGate(ex - 1, ey)) ||
          (connNE && neighborIsGate(ex + 1, ey - 1)) ||
          (connNW && neighborIsGate(ex - 1, ey - 1)) ||
          (connSE && neighborIsGate(ex + 1, ey + 1)) ||
          (connSW && neighborIsGate(ex - 1, ey + 1)));

      const drawTurret = isCornerOrJunction && !touchesGateStraight;

      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.globalAlpha = ent.completed ? 1 : 0.72 + ent.buildProgress * 0.25;

      // Ground cast shadow strip beneath stone curtain & corner turrets
      ctx.strokeStyle = 'rgba(16, 20, 12, 0.24)';
      ctx.lineWidth = Math.max(3, 9.0 * z);
      ctx.lineCap = 'butt';
      for (const d of activeDirs) {
        const edgePt = gridToScreen(ex + d.dx, ey + d.dy, camera, canvasWidth, canvasHeight);
        ctx.beginPath();
        ctx.moveTo(cx + 3.0 * z, cy + 4.5 * z);
        ctx.lineTo(edgePt.sx + 3.0 * z, edgePt.sy + 4.5 * z);
        ctx.stroke();
      }
      if (drawTurret) {
        ctx.fillStyle = 'rgba(16, 20, 12, 0.25)';
        ctx.beginPath();
        ctx.ellipse(cx + 3.5 * z, cy + 7.5 * z, 19.0 * z, 9.5 * z, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      if (!ent.completed) {
        const bottomY = cy + 20 * z;
        const totalRevealH = stoneH + 36 * z;
        const shownH = totalRevealH * Math.max(0.12, ent.buildProgress);
        ctx.beginPath();
        ctx.rect(cx - 56 * z, bottomY - shownH, 112 * z, shownH + 8 * z);
        ctx.clip();
      }

      const drawStoneIsoSlice = (mirror: boolean, half: 'full' | 'left' | 'right') => {
        const sw = isoSprite.width;
        const sh = isoSprite.height;
        const uStart = half === 'right' ? 0.44 : 0;
        const uSpan = half === 'full' ? 1 : 0.56;
        const srcX = sw * (isoCropStart + isoCropSpan * uStart);
        const srcW = sw * (isoCropSpan * uSpan);
        ctx.save();
        ctx.translate(cx, isoBaseY);
        if (mirror) {
          ctx.scale(-1, 1);
        }
        ctx.transform(1, isoShearY, 0, 1, 0, 0);
        ctx.translate(-cx, -isoBaseY);
        ctx.drawImage(
          isoSprite.canvas,
          srcX,
          0,
          srcW,
          sh,
          isoLeft + isoW * uStart,
          isoTop,
          isoW * uSpan,
          isoH,
        );
        ctx.restore();
      };

      const drawStoneHorizSlice = (half: 'full' | 'left' | 'right') => {
        const sw = horizSprite.width;
        const sh = horizSprite.height;
        const uStart = half === 'right' ? 0.46 : 0;
        const uSpan = half === 'full' ? 1 : 0.54;
        const sx = sw * (horizCropStart + horizCropSpan * uStart);
        const sWidth = sw * (horizCropSpan * uSpan);
        ctx.drawImage(
          horizSprite.canvas,
          sx,
          0,
          sWidth,
          sh,
          horizLeft + horizW * uStart,
          horizTop,
          horizW * uSpan,
          horizH,
        );
      };

      const drawStoneVertSegment = (mode: 'full' | 'nw' | 'se') => {
        const sw = vertSprite.width;
        const sh = vertSprite.height;
        if (mode === 'full') {
          const srcY = sh * 0.42;
          const srcH = sh * 0.58;
          const baseY = cy + 22.0 * z;
          ctx.drawImage(
            vertSprite.canvas,
            0,
            srcY,
            sw,
            srcH,
            cx - vertW / 2,
            baseY - vertFullH,
            vertW,
            vertFullH,
          );
          return;
        }
        if (mode === 'nw') {
          const srcY = sh * 0.48;
          const srcH = sh * 0.52;
          const baseY = cy + 6.5 * z;
          const nwH = stoneH + 19.0 * z;
          ctx.drawImage(
            vertSprite.canvas,
            0,
            srcY,
            sw,
            srcH,
            cx - vertW / 2,
            baseY - nwH,
            vertW,
            nwH,
          );
          return;
        }
        const srcY = sh * 0.54;
        const srcH = sh * 0.46;
        const drawH = stoneH + 17.5 * z;
        const baseY = cy + 22.0 * z;
        ctx.drawImage(
          vertSprite.canvas,
          0,
          srcY,
          sw,
          srcH,
          cx - vertW / 2,
          baseY - drawH,
          vertW,
          drawH,
        );
      };

      if (isStraightPair && connW && connE) {
        drawStoneIsoSlice(false, 'full');
      } else if (isStraightPair && connN && connS) {
        drawStoneIsoSlice(true, 'full');
      } else if (isStraightPair && connSW && connNE) {
        drawStoneHorizSlice('full');
      } else if (isStraightPair && connNW && connSE) {
        drawStoneVertSegment('full');
      } else {
        // Back & tucking half-segments (all curtain stubs tuck cleanly into projecting corner/endpoint stone bastion)
        if (connNW) drawStoneVertSegment('nw');
        if (connN) drawStoneIsoSlice(true, drawTurret ? 'left' : 'full');
        if (connW) drawStoneIsoSlice(false, drawTurret ? 'left' : 'full');
        if (connNE) drawStoneHorizSlice(drawTurret ? 'right' : 'full');
        if (connSW) drawStoneHorizSlice(drawTurret ? 'left' : 'full');
        if (drawTurret) {
          if (connE) drawStoneIsoSlice(false, 'right');
          if (connS) drawStoneIsoSlice(true, 'right');
          if (connSE) drawStoneVertSegment('se');
        }

        // Crenellated Adjarian stone corner/junction/endpoint turret matching stone gatehouse towers
        // In stone_wall/post/sprite.jpg (trimmed 859x1135, aspect 0.7568):
        // Isometric base center sits at y = 78% of sprite height; bottom apron tip is at y = 100% (+0.22 * postH below cy).
        if (drawTurret) {
          const postH = stoneH * 1.34;
          const postAspect = postSprite.width / Math.max(1, postSprite.height);
          const postW = postH * postAspect;
          ctx.drawImage(
            postSprite.canvas,
            cx - postW / 2,
            cy + postH * 0.22 - postH,
            postW,
            postH,
          );
        } else {
          // Flush gate join (no turret): draw full curtain segment in front order
          if (connE) drawStoneIsoSlice(false, 'full');
          if (connS) drawStoneIsoSlice(true, 'full');
          if (connSE) drawStoneVertSegment('full');
        }
      }

      ctx.restore();
      return {
        flagX: cx,
        flagY: cy - stoneH - 12 * z,
        topBarY: cy - stoneH - 18 * z,
      };
    }
  }

  ctx.save();
  ctx.globalAlpha = alpha;

  const drawSegment = (x1: number, y1: number, x2: number, y2: number, isDiag: boolean) => {
    const segLen = Math.hypot(x2 - x1, y2 - y1);
    if (segLen < 0.5) return;

    // Ground cast shadow under wall segment
    ctx.strokeStyle = 'rgba(18, 22, 12, 0.28)';
    ctx.lineWidth = Math.max(2, (isStone ? 8.5 : 5.5) * z);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x1 + 2.5 * z, y1 + 2.2 * z);
    ctx.lineTo(x2 + 2.5 * z, y2 + 2.2 * z);
    ctx.stroke();

    if (isStone) {
      const halfThick = 5.0 * z;
      // Warm sunlit vs shaded river-stone face according to screen-space slope
      const sunlit = x2 - x1 >= 0 ? y2 - y1 <= 0 : y2 - y1 >= 0;
      const bodyFill = sunlit ? '#C4B9A6' : '#9B907E';
      const courseStroke = sunlit ? 'rgba(92, 82, 68, 0.42)' : 'rgba(54, 47, 38, 0.48)';

      ctx.fillStyle = bodyFill;
      ctx.strokeStyle = '#2E271E';
      ctx.lineWidth = Math.max(0.85, 1.05 * z);
      ctx.beginPath();
      ctx.moveTo(x1, y1 + halfThick * 0.48);
      ctx.lineTo(x2, y2 + halfThick * 0.48);
      ctx.lineTo(x2, y2 - wallH);
      ctx.lineTo(x1, y1 - wallH);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Horizontal ashlar stone masonry courses
      ctx.strokeStyle = courseStroke;
      ctx.lineWidth = Math.max(0.6, 0.8 * z);
      for (const frac of [0.33, 0.66]) {
        ctx.beginPath();
        ctx.moveTo(x1, y1 - wallH * frac);
        ctx.lineTo(x2, y2 - wallH * frac);
        ctx.stroke();
      }

      // Top parapet walk & carved stone coping
      ctx.fillStyle = '#E2D9C9';
      ctx.strokeStyle = '#332C22';
      ctx.lineWidth = Math.max(0.8, 0.95 * z);
      ctx.beginPath();
      ctx.moveTo(x1, y1 - wallH);
      ctx.lineTo(x2, y2 - wallH);
      ctx.lineTo(x2, y2 - wallH - 3.6 * z);
      ctx.lineTo(x1, y1 - wallH - 3.6 * z);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Crenellation merlons along the top
      const merlons = isDiag && segLen > 24 * z ? 3 : 2;
      for (let i = 0; i < merlons; i++) {
        const t0 = (i + 0.14) / merlons;
        const t1 = (i + 0.66) / merlons;
        const mx0 = x1 + (x2 - x1) * t0;
        const my0 = y1 + (y2 - y1) * t0;
        const mx1 = x1 + (x2 - x1) * t1;
        const my1 = y1 + (y2 - y1) * t1;
        ctx.fillStyle = sunlit ? '#D9CFC0' : '#B5AA98';
        ctx.beginPath();
        ctx.moveTo(mx0, my0 - wallH - 3.2 * z);
        ctx.lineTo(mx1, my1 - wallH - 3.2 * z);
        ctx.lineTo(mx1, my1 - wallH - 6.8 * z);
        ctx.lineTo(mx0, my0 - wallH - 6.8 * z);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    } else {
      // Adjarian sharpened chestnut palisade: dense stakes sorted back-to-front + double lashed crossbeams
      const stakes = Math.max(4, Math.min(7, Math.round(segLen / Math.max(4, 6.2 * z))));
      // Order stakes from higher screen Y (back) to lower screen Y (front)
      const reverseStakes = y2 < y1;
      for (let step = 0; step <= stakes; step++) {
        const i = reverseStakes ? stakes - step : step;
        const t = i / stakes;
        const sx = x1 + (x2 - x1) * t;
        const sy = y1 + (y2 - y1) * t;
        const hJitter = ((i * 7 + ex * 3 + ey * 5) % 3 - 1) * 1.1 * z;
        const sh = wallH + hJitter;
        const sw = 2.45 * z;

        // Left sunlit half & right shaded half of timber log
        ctx.fillStyle = i % 2 === 0 ? '#915E30' : '#7B4D24';
        ctx.strokeStyle = '#361E0C';
        ctx.lineWidth = Math.max(0.7, 0.85 * z);
        ctx.beginPath();
        ctx.moveTo(sx - sw, sy + 1 * z);
        ctx.lineTo(sx - sw, sy - sh + 4.2 * z);
        ctx.lineTo(sx, sy - sh - 2.2 * z);
        ctx.lineTo(sx + sw, sy - sh + 4.2 * z);
        ctx.lineTo(sx + sw, sy + 1 * z);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Sunlit sharpened bevel highlight on tip
        ctx.fillStyle = '#C9955A';
        ctx.beginPath();
        ctx.moveTo(sx - sw * 0.72, sy - sh + 4.0 * z);
        ctx.lineTo(sx, sy - sh - 1.9 * z);
        ctx.lineTo(sx + sw * 0.25, sy - sh + 3.6 * z);
        ctx.closePath();
        ctx.fill();
      }

      // Double horizontal lashed timber rails
      for (const railFrac of [0.32, 0.64]) {
        ctx.strokeStyle = '#4A2B12';
        ctx.lineWidth = Math.max(1.8, 2.8 * z);
        ctx.beginPath();
        ctx.moveTo(x1, y1 - wallH * railFrac);
        ctx.lineTo(x2, y2 - wallH * railFrac);
        ctx.stroke();

        ctx.strokeStyle = '#B2773D';
        ctx.lineWidth = Math.max(1.0, 1.5 * z);
        ctx.beginPath();
        ctx.moveTo(x1, y1 - wallH * railFrac - 0.5 * z);
        ctx.lineTo(x2, y2 - wallH * railFrac - 0.5 * z);
        ctx.stroke();
      }
    }
  };

  for (const d of backDirs) {
    if (!d.active) continue;
    const edgePt = gridToScreen(ex + d.dx, ey + d.dy, camera, canvasWidth, canvasHeight);
    drawSegment(cx, cy, edgePt.sx, edgePt.sy, d.isDiag);
  }

  // Central pier / reinforced corner bastion (larger & detailed on corners, endpoints, and T/X junctions)
  if (isStone) {
    const pw = isCornerOrJunction ? 8.8 * z : 6.4 * z;
    const ph = wallH + (isCornerOrJunction ? 4.2 * z : 2.0 * z);
    // Corner ground shadow
    ctx.fillStyle = 'rgba(18, 22, 12, 0.30)';
    ctx.beginPath();
    ctx.ellipse(cx + 3 * z, cy + 3 * z, pw * 1.25, pw * 0.6, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#CEC5B5';
    ctx.strokeStyle = '#2E271E';
    ctx.lineWidth = Math.max(0.9, 1.05 * z);
    ctx.fillRect(cx - pw, cy - ph, pw, ph + 2.5 * z);
    ctx.strokeRect(cx - pw, cy - ph, pw, ph + 2.5 * z);

    ctx.fillStyle = '#978C7B';
    ctx.fillRect(cx, cy - ph, pw, ph + 2.5 * z);
    ctx.strokeRect(cx, cy - ph, pw, ph + 2.5 * z);

    // Stepped stone corner cap + warm Adjarian terracotta accent on corners
    ctx.fillStyle = isCornerOrJunction ? '#A84B2A' : '#E5DDD0';
    ctx.fillRect(cx - pw * 1.1, cy - ph - 3.8 * z, pw * 2.2, 4.2 * z);
    ctx.strokeRect(cx - pw * 1.1, cy - ph - 3.8 * z, pw * 2.2, 4.2 * z);

    // Diplomatic color shield stripe
    ctx.fillStyle = dipColor;
    ctx.fillRect(cx - 2.6 * z, cy - ph + 3.2 * z, 5.2 * z, 3.2 * z);
  } else {
    if (activeCount === 0) {
      // Isolated palisade segment looks like a short stockade barrier
      const pL = gridToScreen(ex - 0.38, ey + 0.38, camera, canvasWidth, canvasHeight);
      const pR = gridToScreen(ex + 0.38, ey - 0.38, camera, canvasWidth, canvasHeight);
      drawSegment(pL.sx, pL.sy, pR.sx, pR.sy, true);
    } else if (isCornerOrJunction) {
      // Reinforced corner timber post with pointed cap & rope lashing
      const pw = 4.4 * z;
      const ph = wallH + 4.0 * z;
      ctx.fillStyle = '#6E411C';
      ctx.strokeStyle = '#321B0A';
      ctx.lineWidth = Math.max(0.9, 1.05 * z);
      ctx.beginPath();
      ctx.moveTo(cx - pw, cy + 1.5 * z);
      ctx.lineTo(cx - pw, cy - ph + 3.5 * z);
      ctx.lineTo(cx, cy - ph - 2.5 * z);
      ctx.lineTo(cx + pw, cy - ph + 3.5 * z);
      ctx.lineTo(cx + pw, cy + 1.5 * z);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Iron / rope lashing band + diplomatic marker
      ctx.fillStyle = '#C8A878';
      ctx.fillRect(cx - pw, cy - wallH * 0.66, pw * 2, 2.2 * z);
      ctx.fillStyle = dipColor;
      ctx.fillRect(cx - 2.3 * z, cy - wallH * 0.85, 4.6 * z, 3.0 * z);
    } else {
      ctx.fillStyle = '#734520';
      ctx.strokeStyle = '#361E0C';
      ctx.lineWidth = Math.max(0.85, 0.95 * z);
      ctx.fillRect(cx - 3.0 * z, cy - wallH - 1.5 * z, 6.0 * z, wallH + 2.5 * z);
      ctx.strokeRect(cx - 3.0 * z, cy - wallH - 1.5 * z, 6.0 * z, wallH + 2.5 * z);
    }
  }

  for (const d of frontDirs) {
    if (!d.active) continue;
    const edgePt = gridToScreen(ex + d.dx, ey + d.dy, camera, canvasWidth, canvasHeight);
    drawSegment(cx, cy, edgePt.sx, edgePt.sy, d.isDiag);
  }

  ctx.restore();
  return {
    flagX: cx,
    flagY: cy - wallH - 6 * z,
    topBarY: cy - wallH - 12 * z,
  };
}

function drawProceduralCannon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  uy: number,
  s: number,
  dipColor: string,
  dir8: SpriteDirection8,
  cooldown: number,
  variant: string = 'cannon',
): void {
  const dirAngleMap: Record<SpriteDirection8, number> = {
    e: 0,
    se: Math.PI * 0.25,
    s: Math.PI * 0.5,
    sw: Math.PI * 0.75,
    w: Math.PI,
    nw: -Math.PI * 0.75,
    n: -Math.PI * 0.5,
    ne: -Math.PI * 0.25,
  };
  const angle = dirAngleMap[dir8] ?? 0;
  const recoil = cooldown > 1.8 ? -2.8 * s : 0;
  const isOrgan = variant === 'multi_barrel_organ';
  const isBombard = variant === 'siege_bombard';
  const scaleMult = isBombard ? 1.24 : 1.0;

  ctx.save();
  ctx.translate(cx, uy - 2.5 * s);
  ctx.scale(scaleMult, scaleMult);

  // Stacked cannonballs near rear wheel
  ctx.fillStyle = isBombard ? '#1E293B' : '#334155';
  ctx.beginPath();
  ctx.arc(-7 * s, 3 * s, (isBombard ? 2.1 : 1.7) * s, 0, Math.PI * 2);
  ctx.arc(-4.2 * s, 3 * s, (isBombard ? 2.1 : 1.7) * s, 0, Math.PI * 2);
  ctx.arc(-5.6 * s, 0.8 * s, (isBombard ? 2.1 : 1.7) * s, 0, Math.PI * 2);
  ctx.fill();

  ctx.rotate(angle * 0.45);
  const flip = Math.cos(angle) < 0 ? -1 : 1;
  ctx.scale(flip, 1);
  ctx.translate(recoil, 0);

  // Oak gun carriage trail
  ctx.fillStyle = isBombard ? '#5C3416' : '#7C4A21';
  ctx.strokeStyle = '#3B210E';
  ctx.lineWidth = Math.max(0.8, 1.0 * s);
  ctx.beginPath();
  ctx.moveTo(-11 * s, 3.2 * s);
  ctx.lineTo(4.5 * s, -2 * s);
  ctx.lineTo(5.5 * s, 1.6 * s);
  ctx.lineTo(-9.5 * s, 4.8 * s);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  if (isOrgan) {
    // 4-barrel Ribauldequin multi-barrel bronze volley gun
    for (let i = 0; i < 4; i++) {
      const yOff = (-6.2 + i * 1.9) * s;
      ctx.fillStyle = i % 2 === 0 ? '#EAB308' : '#CA8A04';
      ctx.strokeStyle = '#4A310B';
      ctx.lineWidth = Math.max(0.6, 0.8 * s);
      ctx.fillRect(-3.5 * s, yOff, 15.5 * s, 1.5 * s);
      ctx.strokeRect(-3.5 * s, yOff, 15.5 * s, 1.5 * s);
    }
    ctx.fillStyle = '#7C4A21';
    ctx.fillRect(3 * s, -6.8 * s, 2.5 * s, 8.2 * s);
  } else if (isBombard) {
    // Colossal dark-iron Siege Bombard barrel with iron reinforcing hoops
    const grad = ctx.createLinearGradient(0, -8 * s, 0, 1.5 * s);
    grad.addColorStop(0, '#94A3B8');
    grad.addColorStop(0.45, '#334155');
    grad.addColorStop(1, '#0F172A');
    ctx.fillStyle = grad;
    ctx.strokeStyle = '#020617';
    ctx.beginPath();
    ctx.moveTo(-5.5 * s, -7.2 * s);
    ctx.lineTo(13.5 * s, -6.4 * s);
    ctx.lineTo(13.5 * s, -0.4 * s);
    ctx.lineTo(-5.5 * s, 0.4 * s);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Reinforcing iron bands
    ctx.fillStyle = '#CBD5E1';
    ctx.fillRect(-1.5 * s, -7.2 * s, 1.8 * s, 7.6 * s);
    ctx.fillRect(4.5 * s, -6.9 * s, 1.8 * s, 7.0 * s);
    ctx.fillRect(11.2 * s, -6.8 * s, 2.6 * s, 6.8 * s);
  } else {
    // Heavy cast-bronze cannon barrel
    const grad = ctx.createLinearGradient(0, -6 * s, 0, 1 * s);
    grad.addColorStop(0, '#FCE79C');
    grad.addColorStop(0.5, '#C89B3C');
    grad.addColorStop(1, '#785318');
    ctx.fillStyle = grad;
    ctx.strokeStyle = '#4A310B';
    ctx.beginPath();
    ctx.moveTo(-4 * s, -5.2 * s);
    ctx.lineTo(13 * s, -4.4 * s);
    ctx.lineTo(13 * s, -1.0 * s);
    ctx.lineTo(-4 * s, -0.4 * s);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Muzzle swell ring & cascabel knob
    ctx.fillStyle = '#EAB308';
    ctx.fillRect(11.5 * s, -5.0 * s, 2.3 * s, 4.6 * s);
    ctx.beginPath();
    ctx.arc(-5.2 * s, -2.8 * s, 1.5 * s, 0, Math.PI * 2);
    ctx.fill();
  }

  // Spoked oak wheel with iron rim & diplomatic hubcap
  ctx.fillStyle = '#1C1610';
  ctx.strokeStyle = isBombard ? '#94A3B8' : '#A66D38';
  ctx.lineWidth = Math.max(1.2, 1.8 * s);
  ctx.beginPath();
  ctx.arc(1.5 * s, 0.8 * s, 5.2 * s, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = '#6D411E';
  ctx.lineWidth = Math.max(0.7, 1.0 * s);
  ctx.beginPath();
  ctx.moveTo(1.5 * s, -4.4 * s);
  ctx.lineTo(1.5 * s, 6.0 * s);
  ctx.moveTo(-3.7 * s, 0.8 * s);
  ctx.lineTo(6.7 * s, 0.8 * s);
  ctx.stroke();
  ctx.fillStyle = dipColor;
  ctx.beginPath();
  ctx.arc(1.5 * s, 0.8 * s, 1.8 * s, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

const WAYPOINT_LABELS = ['ა', 'ბ', 'ც', 'დ', 'ე', 'ვ', 'ზ', 'თ', 'ი', 'კ', 'ლ', 'მ'];

function getWaypointLabel(index: number): string {
  return WAYPOINT_LABELS[index] ?? String(index + 1);
}

function renderLineBlueprint(
  ctx: CanvasRenderingContext2D,
  camera: CameraState,
  width: number,
  height: number,
  z: number,
  nowSec: number,
  hoverTile: { x: number; y: number } | null,
  preview: {
    mode: 'road' | 'wall';
    targetId: string;
    waypoints: Array<{ x: number; y: number }>;
    pinnedPlan: LineBlueprintPlan | null;
    cursorPreviewPlan: LineBlueprintPlan | null;
    label: string;
  },
): void {
  const halfW = (ISO_TILE_W * z) / 2;
  const halfH = (ISO_TILE_H * z) / 2;

  const drawDiamond = (
    gx: number,
    gy: number,
    fill: string,
    stroke: string,
    glyph?: string,
    hatched?: boolean,
  ) => {
    const p = gridToScreen(gx, gy, camera, width, height);
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(p.sx, p.sy - halfH);
    ctx.lineTo(p.sx + halfW, p.sy);
    ctx.lineTo(p.sx, p.sy + halfH);
    ctx.lineTo(p.sx - halfW, p.sy);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    if (hatched) {
      ctx.clip();
      ctx.strokeStyle = 'rgba(254, 202, 202, 0.45)';
      ctx.lineWidth = Math.max(1, 1.3 * z);
      for (let d = -halfW; d <= halfW; d += Math.max(5, 7 * z)) {
        ctx.beginPath();
        ctx.moveTo(p.sx + d - halfH, p.sy - halfH);
        ctx.lineTo(p.sx + d + halfH, p.sy + halfH);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(p.sx, p.sy - halfH);
      ctx.lineTo(p.sx + halfW, p.sy);
      ctx.lineTo(p.sx, p.sy + halfH);
      ctx.lineTo(p.sx - halfW, p.sy);
      ctx.closePath();
    }
    ctx.strokeStyle = stroke;
    ctx.lineWidth = Math.max(1.4, 2.0 * z);
    ctx.stroke();

    if (glyph && z >= 0.45) {
      ctx.font = `700 ${Math.max(9, Math.round(11 * z))}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle =
        glyph === '✕'
          ? '#FEE2E2'
          : glyph === '✓'
            ? '#DCFCE7'
            : '#FEF3C7';
      ctx.fillText(glyph, p.sx, p.sy);
    }
    ctx.restore();
  };

  const drawPin = (gx: number, gy: number, letter: string, bg: string, alpha = 1) => {
    const p = gridToScreen(gx, gy, camera, width, height);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = bg;
    ctx.strokeStyle = '#181410';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(p.sx, p.sy - halfH * 0.75, Math.max(8, 9.2 * z), 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#181410';
    ctx.font = `800 ${Math.max(9, Math.round(10 * z))}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(letter, p.sx, p.sy - halfH * 0.75 + 0.5);
    ctx.restore();
  };

  // Phase 1: waiting for Start tile (ა)
  if (preview.waypoints.length === 0) {
    if (hoverTile) {
      const pulse = 0.28 + Math.sin(nowSec * 6) * 0.08;
      drawDiamond(
        hoverTile.x,
        hoverTile.y,
        `rgba(245, 198, 72, ${pulse.toFixed(2)})`,
        '#F5C648',
        'ა',
      );
    }
    return;
  }

  const pinnedPlan = preview.pinnedPlan;
  const cursorPlan = preview.cursorPreviewPlan;

  if ((!pinnedPlan || pinnedPlan.tiles.length === 0) && (!cursorPlan || cursorPlan.tiles.length === 0)) {
    const p0 = preview.waypoints[0];
    drawDiamond(p0.x, p0.y, 'rgba(239, 68, 68, 0.35)', '#EF4444', '✕', true);
    return;
  }

  // Track pinned tile keys so the live cursor tail renders cleanly without double-darkening pinned tiles
  const pinnedKeys = new Set<string>();
  if (pinnedPlan) {
    for (const step of pinnedPlan.tiles) {
      pinnedKeys.add(`${step.x},${step.y}`);
    }
  }

  // 1) Softer live preview tail from last pinned waypoint -> cursor (not built until clicked!)
  if (cursorPlan && cursorPlan.tiles.length > 0) {
    for (const step of cursorPlan.tiles) {
      if (pinnedKeys.has(`${step.x},${step.y}`)) continue;
      if (step.alreadySatisfied) {
        drawDiamond(
          step.x,
          step.y,
          'rgba(148, 163, 184, 0.14)',
          'rgba(203, 213, 225, 0.42)',
        );
      } else if (step.affordable) {
        drawDiamond(
          step.x,
          step.y,
          'rgba(74, 222, 128, 0.19)',
          'rgba(134, 239, 172, 0.65)',
        );
      } else {
        drawDiamond(
          step.x,
          step.y,
          'rgba(248, 113, 113, 0.20)',
          'rgba(252, 165, 165, 0.68)',
          undefined,
          true,
        );
      }
    }

    if (cursorPlan.tiles.length >= 2) {
      ctx.save();
      ctx.strokeStyle = 'rgba(253, 224, 71, 0.42)';
      ctx.lineWidth = Math.max(1.2, 1.7 * z);
      ctx.setLineDash([4 * z, 5 * z]);
      ctx.lineDashOffset = -nowSec * 14 * z;
      ctx.beginPath();
      cursorPlan.tiles.forEach((pt, idx) => {
        const sp = gridToScreen(pt.x, pt.y, camera, width, height);
        if (idx === 0) ctx.moveTo(sp.sx, sp.sy);
        else ctx.lineTo(sp.sx, sp.sy);
      });
      ctx.stroke();
      ctx.restore();
    }
  }

  // 2) Crisp pinned segments (ა -> ბ -> ც -> დ ...) that WILL be built on Confirm
  if (pinnedPlan && pinnedPlan.tiles.length > 0) {
    for (const step of pinnedPlan.tiles) {
      if (step.alreadySatisfied) {
        drawDiamond(
          step.x,
          step.y,
          'rgba(148, 163, 184, 0.24)',
          'rgba(203, 213, 225, 0.70)',
        );
      } else if (step.affordable) {
        drawDiamond(
          step.x,
          step.y,
          preview.mode === 'wall'
            ? 'rgba(34, 197, 94, 0.44)'
            : 'rgba(34, 197, 94, 0.36)',
          '#4ADE80',
          '✓',
        );
      } else {
        drawDiamond(
          step.x,
          step.y,
          'rgba(239, 68, 68, 0.40)',
          '#F87171',
          '✕',
          true,
        );
      }
    }

    if (pinnedPlan.tiles.length >= 2) {
      ctx.save();
      ctx.strokeStyle = 'rgba(253, 224, 71, 0.90)';
      ctx.lineWidth = Math.max(1.6, 2.3 * z);
      ctx.setLineDash([6 * z, 4 * z]);
      ctx.lineDashOffset = -nowSec * 18 * z;
      ctx.beginPath();
      pinnedPlan.tiles.forEach((pt, idx) => {
        const sp = gridToScreen(pt.x, pt.y, camera, width, height);
        if (idx === 0) ctx.moveTo(sp.sx, sp.sy);
        else ctx.lineTo(sp.sx, sp.sy);
      });
      ctx.stroke();
      ctx.restore();
    }
  }

  // 3) Draw numbered Georgian badges (ა, ბ, ც, დ...) for all pinned waypoints + translucent next-point badge on cursor
  const pinVertices =
    pinnedPlan?.resolvedWaypoints && pinnedPlan.resolvedWaypoints.length > 0
      ? pinnedPlan.resolvedWaypoints
      : preview.waypoints;

  pinVertices.forEach((wp, idx) => {
    const bg = idx === 0 ? '#F5C648' : '#22C55E';
    drawPin(wp.x, wp.y, getWaypointLabel(idx), bg, 1);
  });

  if (cursorPlan && cursorPlan.tiles.length > 0) {
    const cursorEnd = cursorPlan.tiles[cursorPlan.tiles.length - 1];
    const lastPinned = pinVertices[pinVertices.length - 1];
    if (!lastPinned || cursorEnd.x !== lastPinned.x || cursorEnd.y !== lastPinned.y) {
      drawPin(
        cursorEnd.x,
        cursorEnd.y,
        getWaypointLabel(pinVertices.length),
        cursorEnd.affordable ? '#86EFAC' : '#FCA5A5',
        0.78,
      );
    }
  }
}

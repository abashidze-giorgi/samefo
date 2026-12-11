import {
  CombatEffect,
  EntityInstance,
  GameParameters,
  MineOreVisual,
  TerrainType,
  WorldSnapshot,
} from '../core/types.ts';
import {
  getBuildingFootprint,
  getDiplomaticColor,
  resolveDiplomaticRelation,
} from '../core/parameters.ts';
import {
  getEffectiveTerrainAt,
  getInitialTileReserve,
  getRemainingTileReserve,
} from '../core/map/defaultTerrain.ts';
import { drawVisibleTerrainChunks } from './terrainCanvasBaker.ts';
import { renderBridgeBlueprint, renderMapBridges } from './bridgeRenderer.ts';
import type { BridgeBlueprintResult } from '../core/map/bridges.ts';
import type { BridgeGridPoint, BridgeMaterial } from '../core/types.ts';
import { getBuildingSprite, getUnitSprite } from './spriteManager.ts';
import {
  resolveBuildingSpriteState,
  resolveEntityDirection8,
  resolveUnitActionSubState,
  resolveUnitSpriteState,
  type SpriteDirection8,
} from './spritePathResolver.ts';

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
  selectedBridgeId?: string | null;
  editorMode: boolean;
  currentUid: string;
  selectionBox?: { x1: number; y1: number; x2: number; y2: number } | null;
  rallyPlacementBuildingId?: string | null;
}

type FarmWheatPhase = 'depleted' | 'sowing' | 'growing' | 'mature';

interface FarmWheatTileData {
  gx: number;
  gy: number;
  phase: FarmWheatPhase;
  /** 0..1 progress for sowing/growing, or remaining foodRatio for mature */
  ratio: number;
  /** Farm center for subtle radial harvest ordering */
  farmX: number;
  farmY: number;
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

  // 1. Atmospheric dark woodland-slate backdrop outside the valley island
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

  // 2. Draw visible 16x16 seamless pre-baked terrain chunks (scales smoothly to 128x128+)
  drawVisibleTerrainChunks(ctx, width, height, camera, snapshot);

  const mapSeed = snapshot.mapSeed ?? params.mapGeneration?.seed ?? 1011;
  const genConfig = params.mapGeneration;
  const regionId = snapshot.regionId;
  const sectorId = snapshot.sectorId;

  // 3. Subtle placement / road footprint preview
  if (hoverTile && (placementPreview || roadPreview || editorMode)) {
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
          ? 'rgba(218, 175, 58, 0.30)'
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
          ? '#F0C952'
          : '#EF4444'
        : 'rgba(242, 233, 216, 0.72)';

    const previewGx = placementPreview?.gx ?? hoverTile.x;
    const previewGy = placementPreview?.gy ?? hoverTile.y;

    drawFootprintOutline(
      ctx,
      previewGx,
      previewGy,
      fw,
      fh,
      camera,
      width,
      height,
      fillCol,
      strokeCol,
      2,
    );
  }

  // Build occupied footprint lookup so trees/rocks don't poke through buildings
  const buildingOccupiedTiles = new Set<string>();
  const allEntities = Object.values(snapshot.entities);
  for (const ent of allEntities) {
    if (ent.entityType !== 'building') continue;
    const fp = getBuildingFootprint(params.buildings[ent.moduleId]);
    const cx = Math.round(ent.x);
    const cy = Math.round(ent.y);
    const minX = cx - Math.floor((fp.w - 1) / 2);
    const minY = cy - Math.floor((fp.h - 1) / 2);
    for (let dx = 0; dx < fp.w; dx++) {
      for (let dy = 0; dy < fp.h; dy++) {
        buildingOccupiedTiles.add(`${minX + dx},${minY + dy}`);
      }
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
    for (let x = minVisX; x <= maxVisX; x++) {
      const terrain = getEffectiveTerrainAt(
        x,
        y,
        mapW,
        mapH,
        snapshot.terrainOverrides,
        mapSeed,
        genConfig,
        regionId,
        sectorId,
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
      if (buildingOccupiedTiles.has(`${x},${y}`)) {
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
          snapshot.tileReserves,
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
          getEffectiveTerrainAt(
            nx,
            ny,
            mapW,
            mapH,
            snapshot.terrainOverrides,
            mapSeed,
            genConfig,
            regionId,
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
  renderMapBridges(
    ctx,
    camera,
    width,
    height,
    mapW,
    mapH,
    snapshot.terrainOverrides,
    mapSeed,
    genConfig,
    regionId,
    sectorId,
    snapshot.bridges,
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

  const nowMs = nowSec * 1000;
  const baseTickMs = Math.max(60, Math.min(250, params.general.tickRateMs || 120));
  if (unitMotionCache.size > 800) {
    for (const id of unitMotionCache.keys()) {
      if (!snapshot.entities[id]) unitMotionCache.delete(id);
    }
  }

  // 4.3 Collect valid 1-tile outer ring wheat field plots around every completed farm (strictly plain walkable tiles, never covering roads/water/bridges/resources/buildings)
  const wheatRingTiles = new Map<string, FarmWheatTileData>();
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

    let phase: FarmWheatPhase = 'mature';
    let ratio = 1;
    if (ent.sowing) {
      phase = 'sowing';
      ratio = Math.max(
        0,
        Math.min(1, 1 - ent.sowing.remainingSec / Math.max(0.1, ent.sowing.totalSec)),
      );
    } else if (ent.reseeding) {
      phase = 'growing';
      ratio = Math.max(
        0,
        Math.min(1, 1 - ent.reseeding.remainingSec / Math.max(0.1, ent.reseeding.totalSec)),
      );
    } else if (ent.farmDepleted) {
      phase = 'depleted';
      ratio = 0;
    } else {
      const maxFood = Math.max(
        1,
        ent.farmFoodMax ?? params.mapGeneration?.farmEconomy?.initialFoodReserve ?? 600,
      );
      const remFood = Math.max(0, ent.farmFoodRemaining ?? maxFood);
      phase = remFood <= 0 ? 'depleted' : 'mature';
      ratio = Math.max(0, Math.min(1, remFood / maxFood));
    }

    for (let ty = top - 1; ty <= bottom + 1; ty++) {
      for (let tx = left - 1; tx <= right + 1; tx++) {
        // Only the 1-tile outer ring around the farm's footprint
        if (tx >= left && tx <= right && ty >= top && ty <= bottom) continue;
        if (tx < 0 || ty < 0 || tx >= mapW || ty >= mapH) continue;
        if (tx < minVisX - 1 || tx > maxVisX + 1 || ty < minVisY - 1 || ty > maxVisY + 1) {
          continue;
        }
        const key = `${tx},${ty}`;
        if (buildingOccupiedTiles.has(key)) continue;
        const tileTerrain = getEffectiveTerrainAt(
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

        const prev = wheatRingTiles.get(key);
        if (
          !prev ||
          phasePriority[phase] > phasePriority[prev.phase] ||
          (phase === prev.phase && ratio > prev.ratio)
        ) {
          wheatRingTiles.set(key, {
            gx: tx,
            gy: ty,
            phase,
            ratio,
            farmX: fcx,
            farmY: fcy,
          });
        }
      }
    }
  }

  // Draw plowed soil foundation for all visible farm wheat ring tiles BEFORE depth-sorted units & stalks
  for (const wt of wheatRingTiles.values()) {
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

  for (const ent of allEntities) {
    // Hide peasants while they are temporarily inside Darbazi delivering cargo
    if (ent.entityType === 'unit' && ent.dropoffInsideBuildingId) {
      continue;
    }
    let renderX = ent.x;
    let renderY = ent.y;
    let motion: UnitMotionSample | undefined;
    if (ent.entityType === 'unit') {
      motion = updateUnitVisualMotion(ent, nowMs, baseTickMs);
      renderX = motion.renderX;
      renderY = motion.renderY;
    }
    // Slightly bias building depth by bottom edge of its footprint for natural foreground sorting
    let depthBias = 0;
    if (ent.entityType === 'building') {
      const fp = getBuildingFootprint(params.buildings[ent.moduleId]);
      depthBias = (fp.w + fp.h - 2) * 0.12;
    }
    queue.push({
      kind: 'entity',
      depth: renderX + renderY + depthBias,
      entity: ent,
      renderX,
      renderY,
      motion,
    });
  }

  queue.sort((a, b) => a.depth - b.depth);

  for (const item of queue) {
    if (item.kind === 'prop') {
      const { sx, sy } = gridToScreen(item.gx, item.gy, camera, width, height);
      if (item.terrain === 'forest') {
        drawColchianForestCluster(ctx, sx, sy, z, item.gx, item.gy, item.reserveRatio);
      } else if (item.terrain === 'mountain') {
        drawLimestoneMountain(ctx, sx, sy, z, item.gx, item.gy, item.neighborMask ?? 0);
      } else if (item.terrain === 'quarry') {
        drawLimestoneQuarry(ctx, sx, sy, z, item.gx, item.gy, item.reserveRatio);
      } else if (item.terrain === 'gold_deposit') {
        drawOreDepositOutcrop(ctx, sx, sy, z, item.gx, item.gy, 'gold');
      } else if (item.terrain === 'coal_deposit') {
        drawOreDepositOutcrop(ctx, sx, sy, z, item.gx, item.gy, 'coal');
      } else if (item.terrain === 'iron_deposit') {
        drawOreDepositOutcrop(ctx, sx, sy, z, item.gx, item.gy, 'iron');
      }
    } else if (item.kind === 'wheat_tile') {
      drawFarmWheatStalksTile(
        ctx,
        item.wheat,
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
      const isSelected = selectedIds.has(ent.id);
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
        );
      } else {
        const unitTerrain = getEffectiveTerrainAt(
          Math.round(item.renderX),
          Math.round(item.renderY),
          mapW,
          mapH,
          snapshot.terrainOverrides,
          mapSeed,
          genConfig,
          regionId,
          sectorId,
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
        );
      }
    }
  }

  // 4.5 Rally Point flags & dashed paths (ONLY visible while the owning building is selected!)
  for (const ent of allEntities) {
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

    const fp = getBuildingFootprint(params.buildings[ent.moduleId]);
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

  // 5. Combat, build, repair, gather, deposit & upgrade floating effects
  for (const fx of snapshot.recentEffects) {
    drawEffect(ctx, fx, camera, width, height, z);
  }

  // 6. Marquee area selection box
  if (opts.selectionBox) {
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
): void {
  const standingCount = reserveRatio > 0.66 ? 4 : reserveRatio > 0.33 ? 2 : 1;
  const slots = [
    { dx: -14, dy: -6, s: 0.96 },
    { dx: 12, dy: -5, s: 1.02 },
    { dx: -4, dy: 2, s: 1.12 },
    { dx: 9, dy: 5, s: 0.86 },
  ];

  // Draw small cut timber stumps for harvested slots
  for (let i = standingCount; i < 4; i++) {
    const slot = slots[i];
    const jx = (tileSeed(gx, gy, i * 3 + 1) - 0.5) * 6;
    const jy = (tileSeed(gx, gy, i * 3 + 2) - 0.5) * 4;
    const tx = cx + (slot.dx + jx) * z;
    const ty = cy + (slot.dy + jy) * z;
    ctx.fillStyle = '#4B3420';
    ctx.fillRect(tx - 2.3 * z, ty - 2.2 * z, 4.6 * z, 3.2 * z);
    ctx.fillStyle = '#C6A372';
    ctx.beginPath();
    ctx.ellipse(tx, ty - 2.1 * z, 2.3 * z, 1.1 * z, 0, 0, Math.PI * 2);
    ctx.fill();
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

function lerpRgb(
  a: [number, number, number],
  b: [number, number, number],
  t: number,
): string {
  const k = Math.max(0, Math.min(1, t));
  const r = Math.round(a[0] + (b[0] - a[0]) * k);
  const g = Math.round(a[1] + (b[1] - a[1]) * k);
  const bl = Math.round(a[2] + (b[2] - a[2]) * k);
  return `rgb(${r},${g},${bl})`;
}

/**
 * Draws the tilled earthen soil bed and furrows for a 1x1 outer-ring wheat tile
 * beneath all depth-sorted stalks and walking units.
 */
function drawFarmWheatSoilBase(
  ctx: CanvasRenderingContext2D,
  wt: FarmWheatTileData,
  z: number,
  camera: CameraState,
  canvasWidth: number,
  canvasHeight: number,
): void {
  const pad = 0.49;
  const p0 = gridToScreen(wt.gx - pad, wt.gy - pad, camera, canvasWidth, canvasHeight);
  const p1 = gridToScreen(wt.gx + pad, wt.gy - pad, camera, canvasWidth, canvasHeight);
  const p2 = gridToScreen(wt.gx + pad, wt.gy + pad, camera, canvasWidth, canvasHeight);
  const p3 = gridToScreen(wt.gx - pad, wt.gy + pad, camera, canvasWidth, canvasHeight);

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(p0.sx, p0.sy);
  ctx.lineTo(p1.sx, p1.sy);
  ctx.lineTo(p2.sx, p2.sy);
  ctx.lineTo(p3.sx, p3.sy);
  ctx.closePath();

  if (wt.phase === 'sowing') {
    ctx.fillStyle = 'rgba(72, 48, 26, 0.78)';
  } else if (wt.phase === 'depleted') {
    ctx.fillStyle = 'rgba(86, 61, 36, 0.72)';
  } else if (wt.phase === 'growing') {
    ctx.fillStyle = 'rgba(78, 56, 30, 0.76)';
  } else {
    ctx.fillStyle = 'rgba(102, 74, 34, 0.72)';
  }
  ctx.fill();

  // Soft plowed soil furrows along the isometric tile axis
  const furrows = 5;
  ctx.lineWidth = Math.max(0.8, 1.35 * z);
  for (let i = 1; i < furrows; i++) {
    const t = i / furrows;
    const lx = p0.sx + (p3.sx - p0.sx) * t;
    const ly = p0.sy + (p3.sy - p0.sy) * t;
    const rx = p1.sx + (p2.sx - p1.sx) * t;
    const ry = p1.sy + (p2.sy - p1.sy) * t;
    ctx.strokeStyle =
      i % 2 === 0 ? 'rgba(54, 35, 18, 0.48)' : 'rgba(128, 96, 52, 0.28)';
    ctx.beginPath();
    ctx.moveTo(lx, ly);
    ctx.lineTo(rx, ry);
    ctx.stroke();
  }

  // Soft warm ambient bed shadow under dense grown wheat
  if (wt.phase === 'mature' && wt.ratio > 0.15) {
    ctx.fillStyle = `rgba(92, 62, 16, ${(0.22 * wt.ratio).toFixed(2)})`;
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Draws dense, lush 3D vertical wheat stalks matching the farm sprite's inner wheat corner:
 *  - depleted: cut golden-tan stubble on dark tilled soil
 *  - sowing:   fresh seed dots & emerging tiny green buds as the worker sows
 *  - growing:  young green shoots rising smoothly in height & ripening to sunlit gold
 *  - mature:   thick swaying golden wheat stalks with plump grain heads, thinning patch-by-patch as harvested
 */
function drawFarmWheatStalksTile(
  ctx: CanvasRenderingContext2D,
  wt: FarmWheatTileData,
  z: number,
  camera: CameraState,
  canvasWidth: number,
  canvasHeight: number,
  nowSec: number,
): void {
  const { gx, gy, phase, ratio } = wt;
  const gridN = 6; // 36 staggered dense stalk clusters per tile (back-to-front)
  const cellSpan = 0.88 / gridN;
  const baseStart = -0.44 + cellSpan * 0.5;

  // Palette interpolation for growing phase (green sprouts -> ripening yellow-green -> sunlit gold)
  const stemYoung: [number, number, number] = [66, 128, 42];
  const stemMid: [number, number, number] = [148, 152, 44];
  const stemRipe: [number, number, number] = [166, 114, 28];

  const tipYoung: [number, number, number] = [132, 206, 72];
  const tipMid: [number, number, number] = [212, 198, 66];
  const tipRipe: [number, number, number] = [245, 206, 74];

  const headRipe: [number, number, number] = [255, 232, 122];

  let stemColor = '#A8741C';
  let stalkMidColor = '#D9A42C';
  let earColor = '#F4CA4C';
  let earHighlight = '#FFE784';

  if (phase === 'growing') {
    if (ratio < 0.55) {
      const k = ratio / 0.55;
      stemColor = lerpRgb(stemYoung, stemMid, k);
      stalkMidColor = lerpRgb([96, 168, 52], [180, 178, 54], k);
      earColor = lerpRgb(tipYoung, tipMid, k);
      earHighlight = lerpRgb([172, 232, 108], [232, 220, 96], k);
    } else {
      const k = (ratio - 0.55) / 0.45;
      stemColor = lerpRgb(stemMid, stemRipe, k);
      stalkMidColor = lerpRgb([180, 178, 54], [218, 164, 44], k);
      earColor = lerpRgb(tipMid, tipRipe, k);
      earHighlight = lerpRgb([232, 220, 96], headRipe, k);
    }
  }

  // Slight radial bias so outer patches thin organically as food is harvested
  const distNorm = Math.min(
    1,
    Math.hypot(gx - wt.farmX, gy - wt.farmY) / 3.2,
  );

  ctx.save();
  ctx.lineCap = 'round';

  // Iterate back-to-front in isometric order (r + c increasing)
  for (let diag = 0; diag <= (gridN - 1) * 2; diag++) {
    const rMin = Math.max(0, diag - (gridN - 1));
    const rMax = Math.min(gridN - 1, diag);
    for (let r = rMin; r <= rMax; r++) {
      const c = diag - r;
      const salt = r * 17 + c * 31;
      const jx = (wheatTileHash(gx, gy, salt + 1) - 0.5) * cellSpan * 0.78;
      const jy = (wheatTileHash(gx, gy, salt + 2) - 0.5) * cellSpan * 0.78;
      const wx = gx + baseStart + c * cellSpan + jx;
      const wy = gy + baseStart + r * cellSpan + jy;
      const pt = gridToScreen(wx, wy, camera, canvasWidth, canvasHeight);
      const hRand = wheatTileHash(gx, gy, salt + 3);
      const leanRand = (wheatTileHash(gx, gy, salt + 4) - 0.5) * 2.2;

      // Subtle patch-clustered harvest threshold (0..1)
      const patchHash = wheatTileHash(
        gx * 2 + Math.floor(c / 2),
        gy * 2 + Math.floor(r / 2),
        97,
      );
      const harvestThreshold =
        patchHash * 0.55 + hRand * 0.3 + (1 - distNorm) * 0.15;

      if (phase === 'depleted') {
        // Sparse cut stubble blades on fallow soil
        if (hRand < 0.42) continue;
        const stubH = (2.2 + hRand * 2.4) * z;
        ctx.strokeStyle = hRand > 0.7 ? 'rgba(178, 138, 66, 0.72)' : 'rgba(138, 102, 46, 0.65)';
        ctx.lineWidth = Math.max(0.8, 1.15 * z);
        ctx.beginPath();
        ctx.moveTo(pt.sx, pt.sy);
        ctx.lineTo(pt.sx + leanRand * 0.65 * z, pt.sy - stubH);
        ctx.stroke();
        continue;
      }

      if (phase === 'sowing') {
        // Fresh seeds & emerging first buds revealed progressively with sowing progress
        const appearAt = (r * gridN + c) / (gridN * gridN) * 0.75 + hRand * 0.25;
        if (ratio < appearAt) {
          if (hRand > 0.65) {
            ctx.strokeStyle = 'rgba(148, 110, 52, 0.45)';
            ctx.lineWidth = Math.max(0.7, 1.0 * z);
            ctx.beginPath();
            ctx.moveTo(pt.sx, pt.sy);
            ctx.lineTo(pt.sx + leanRand * 0.4 * z, pt.sy - 2.2 * z);
            ctx.stroke();
          }
          continue;
        }
        // Golden seed speckle + tiny sprouting shoot
        ctx.fillStyle = '#EBD07A';
        ctx.beginPath();
        ctx.arc(pt.sx, pt.sy, Math.max(0.9, 1.2 * z), 0, Math.PI * 2);
        ctx.fill();
        if (ratio > appearAt + 0.18) {
          const sproutH = (2.6 + (ratio - appearAt) * 4.2) * z;
          ctx.strokeStyle = '#7EC850';
          ctx.lineWidth = Math.max(0.9, 1.25 * z);
          ctx.beginPath();
          ctx.moveTo(pt.sx, pt.sy);
          ctx.lineTo(pt.sx + leanRand * 0.55 * z, pt.sy - sproutH);
          ctx.stroke();
        }
        continue;
      }

      // If mature and this patch has already been harvested -> cut golden stubble
      if (phase === 'mature' && ratio < harvestThreshold) {
        const stubH = (2.6 + hRand * 2.8) * z;
        ctx.strokeStyle = hRand > 0.55 ? 'rgba(198, 152, 58, 0.78)' : 'rgba(154, 114, 42, 0.68)';
        ctx.lineWidth = Math.max(0.85, 1.25 * z);
        ctx.beginPath();
        ctx.moveTo(pt.sx - 0.8 * z, pt.sy);
        ctx.lineTo(pt.sx - 0.8 * z + leanRand * 0.5 * z, pt.sy - stubH);
        ctx.moveTo(pt.sx + 0.9 * z, pt.sy + 0.3 * z);
        ctx.lineTo(pt.sx + 0.9 * z + leanRand * 0.4 * z, pt.sy - stubH * 0.85);
        ctx.stroke();
        continue;
      }

      // Living growing or mature lush wheat tuft (2 intertwined stalks + plump ear head)
      const growthScale = phase === 'growing' ? 0.24 + ratio * 0.76 : 1.0;
      const windWave =
        Math.sin(nowSec * 2.35 + wx * 0.95 + wy * 0.72) *
        (1.65 * growthScale) *
        z;
      const stalkH = (12.5 + hRand * 5.2) * growthScale * z;
      const tipX = pt.sx + leanRand * 0.95 * z + windWave;
      const tipY = pt.sy - stalkH;
      const ctrlX = pt.sx + (tipX - pt.sx) * 0.38;
      const ctrlY = pt.sy - stalkH * 0.58;

      // Secondary backing blade for lush volume (just like the dense inner farm corner)
      const tip2X = pt.sx - 1.4 * z + (leanRand * 0.55 - 0.8) * z + windWave * 0.85;
      const tip2Y = pt.sy - stalkH * 0.84;
      ctx.strokeStyle = stemColor;
      ctx.lineWidth = Math.max(1.0, 1.65 * z);
      ctx.beginPath();
      ctx.moveTo(pt.sx - 1.1 * z, pt.sy + 0.4 * z);
      ctx.quadraticCurveTo(pt.sx - 1.3 * z, pt.sy - stalkH * 0.45, tip2X, tip2Y);
      ctx.stroke();

      // Primary sunlit stalk
      ctx.strokeStyle = stalkMidColor;
      ctx.lineWidth = Math.max(1.05, 1.75 * z);
      ctx.beginPath();
      ctx.moveTo(pt.sx + 0.4 * z, pt.sy + 0.2 * z);
      ctx.quadraticCurveTo(ctrlX, ctrlY, tipX, tipY);
      ctx.stroke();

      // Plump golden wheat ear/head (visible when mature or past 45% growth)
      const earFactor =
        phase === 'mature' ? 1.0 : Math.max(0, (ratio - 0.42) / 0.58);
      if (earFactor > 0.08) {
        const earLen = (4.2 + hRand * 1.8) * earFactor * z;
        const earW = (1.65 + hRand * 0.45) * earFactor * z;
        const earAngle = Math.atan2(tipY - ctrlY, tipX - ctrlX) + 0.14;
        const earCx = tipX - Math.cos(earAngle) * (earLen * 0.35);
        const earCy = tipY - Math.sin(earAngle) * (earLen * 0.35);

        ctx.fillStyle = earColor;
        ctx.beginPath();
        ctx.ellipse(earCx, earCy, earLen * 0.55, earW * 0.55, earAngle, 0, Math.PI * 2);
        ctx.fill();

        // Sunlit top grain glint on the wheat ear
        if (hRand > 0.3) {
          ctx.fillStyle = earHighlight;
          ctx.beginPath();
          ctx.ellipse(
            earCx - 0.35 * z,
            earCy - 0.55 * z,
            earLen * 0.32,
            earW * 0.3,
            earAngle,
            0,
            Math.PI * 2,
          );
          ctx.fill();
        }
      }
    }
  }
  ctx.restore();
}

/**
 * Draws subtle earthen yard grounding under a completed Farm's 3x3 footprint,
 * letting the real 3D golden wheat stalks in the outer ring shine cleanly without flat yellow neon stripes.
 */
function drawFarmWheatAura(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  z: number,
  fw: number,
  fh: number,
  camera: CameraState,
  canvasWidth: number,
  canvasHeight: number,
  depleted: boolean,
  reseeding: boolean,
  foodRatio: number,
): void {
  const minX = cx - Math.floor((fw - 1) / 2) - 0.46;
  const maxX = minX + fw - 0.08;
  const minY = cy - Math.floor((fh - 1) / 2) - 0.46;
  const maxY = minY + fh - 0.08;

  const p0 = gridToScreen(minX, minY, camera, canvasWidth, canvasHeight);
  const p1 = gridToScreen(maxX, minY, camera, canvasWidth, canvasHeight);
  const p2 = gridToScreen(maxX, maxY, camera, canvasWidth, canvasHeight);
  const p3 = gridToScreen(minX, maxY, camera, canvasWidth, canvasHeight);

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(p0.sx, p0.sy);
  ctx.lineTo(p1.sx, p1.sy);
  ctx.lineTo(p2.sx, p2.sy);
  ctx.lineTo(p3.sx, p3.sy);
  ctx.closePath();
  if (reseeding) {
    ctx.fillStyle = 'rgba(76, 110, 44, 0.24)';
  } else if (depleted) {
    ctx.fillStyle = 'rgba(78, 54, 34, 0.32)';
  } else {
    const alpha = 0.14 + 0.1 * Math.max(0.2, foodRatio);
    ctx.fillStyle = `rgba(164, 126, 48, ${alpha.toFixed(2)})`;
  }
  ctx.fill();
  ctx.strokeStyle = 'rgba(92, 68, 36, 0.28)';
  ctx.lineWidth = Math.max(0.8, 1.2 * z);
  ctx.stroke();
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
): void {
  const bParams = params.buildings[ent.moduleId];
  const { w: fw, h: fh } = getBuildingFootprint(bParams);
  const visualScale = bParams?.visualScale ?? 4.0;
  const targetH = HUMAN_REF_HEIGHT_PX * z * visualScale;

  // 1. Wheat / Fallow field aura for completed farms
  if (ent.moduleId === 'farm' && ent.completed) {
    const maxFood = Math.max(
      1,
      ent.farmFoodMax ?? params.mapGeneration?.farmEconomy?.initialFoodReserve ?? 900,
    );
    const remFood = ent.farmFoodRemaining ?? maxFood;
    drawFarmWheatAura(
      ctx,
      Math.round(ent.x),
      Math.round(ent.y),
      z,
      fw,
      fh,
      camera,
      canvasWidth,
      canvasHeight,
      Boolean(ent.farmDepleted),
      Boolean(ent.reseeding),
      remFood / maxFood,
    );
  }

  // 2. Selection diamond around multi-tile footprint in diplomatic color
  if (isSelected) {
    drawFootprintOutline(
      ctx,
      Math.round(ent.x),
      Math.round(ent.y),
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

  // 3. Draw high-res principality & state-aware pre-rendered building sprite
  const buildingState = resolveBuildingSpriteState(ent);
  const sprite = getBuildingSprite(ent.regionalStyle, ent.moduleId, buildingState);
  let flagX = cx;
  let flagY = cy - targetH * 0.78;
  let topBarY = cy - targetH * 0.88;

  if (sprite) {
    const aspect = sprite.width / Math.max(1, sprite.height);
    const drawH = targetH;
    const drawW = drawH * aspect;
    const footLift = (fw + fh) * 3.8 * z;
    const drawLeft = cx - drawW / 2;
    const drawTop = cy + footLift - drawH * sprite.spec.groundAnchorY;

    flagX = drawLeft + drawW * sprite.spec.flagAnchorX;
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
    ctx.drawImage(sprite.canvas, drawLeft, drawTop, drawW, drawH);
    ctx.restore();

    if (!ent.completed) {
      drawConstructionScaffolding(ctx, drawLeft, drawTop, drawW, drawH, ent.buildProgress, z);
    }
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

  // 5. Animated Waving Rooftop Diplomatic Flag (distinguishes Own / Ally / Enemy / Neutral!)
  if (ent.completed) {
    drawWavingDiplomaticFlag(ctx, flagX, flagY, z, dipColor, nowSec + (ent.x * 0.7 + ent.y * 0.4));
  }

  // 6. Building Level Badge (I / II / III) when upgraded or selected
  const level = Math.max(1, ent.level || 1);
  if (ent.completed && (level > 1 || isSelected)) {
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

  // 7. Construction / Upgrade / Research / Farm Reseeding / Health Bars
  const barW = Math.max(38, 22 * fw) * z;
  if (!ent.completed) {
    drawProgressBar(ctx, cx, topBarY, barW, ent.buildProgress, '#E5B942');
  } else {
    if (ent.hp < ent.maxHp || isSelected) {
      drawHealthBar(ctx, cx, topBarY, barW, ent.hp / Math.max(1, ent.maxHp), dipColor);
    }
    if (ent.upgrading) {
      const pct = 1 - ent.upgrading.remainingSec / Math.max(0.1, ent.upgrading.totalSec);
      drawProgressBar(ctx, cx, topBarY - 7 * z, barW, pct, '#38BDF8');
    } else if (ent.researching) {
      const pct = 1 - ent.researching.remainingSec / Math.max(0.1, ent.researching.totalSec);
      drawProgressBar(ctx, cx, topBarY - 7 * z, barW, pct, '#A855F7');
    } else if (ent.sowing) {
      const pct = 1 - ent.sowing.remainingSec / Math.max(0.1, ent.sowing.totalSec);
      drawProgressBar(ctx, cx, topBarY - 7 * z, barW, pct, '#FACC15');
    } else if (ent.reseeding) {
      const pct = 1 - ent.reseeding.remainingSec / Math.max(0.1, ent.reseeding.totalSec);
      drawProgressBar(ctx, cx, topBarY - 7 * z, barW, pct, '#4ADE80');
    }
  }

  // 7.5 Explicit fallow/sowing/growth label for depleted farms (readable without relying on color alone)
  if (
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
    motion.vx = motion.lastMoveMs < 0 ? dx : motion.vx * 0.45 + dx * 0.55;
    motion.vy = motion.lastMoveMs < 0 ? dy : motion.vy * 0.45 + dy * 0.55;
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
): void {
  const isCavalry =
    ent.moduleId === 'cavalry' || ent.moduleId === 'heavy_cavalry';
  const nowMs = nowSec * 1000;
  const baseTickMs = Math.max(60, Math.min(250, params.general.tickRateMs || 120));
  const motion = providedMotion ?? updateUnitVisualMotion(ent, nowMs, baseTickMs);

  const isPhysicallyMoving =
    nowMs - motion.lastMoveMs < Math.max(280, motion.stepDurationMs * 2.2);

  const isWorking =
    !isPhysicallyMoving &&
    (ent.buildTargetId != null ||
      ent.buildBridgeTargetId != null ||
      ent.repairTargetId != null ||
      ent.gatherTile != null ||
      ent.gatherFarmId != null ||
      ent.sowFarmTargetId != null);
  const isMoving =
    isPhysicallyMoving ||
    ent.targetX != null ||
    ent.dropoffTargetId != null ||
    (ent.stance === 'patrol' && ent.patrolRoute != null);

  const phase = nowSec * 8.5 + hashUnitPhase(ent.id) * Math.PI * 2;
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

  // 1. Selection ring + optional patrol A<->B indicator ONLY when unit is explicitly selected
  if (isSelected) {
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
    const hasWalkFrames = sprite.frameCount > 1;
    const renderY = hasWalkFrames ? cy : uy;
    const visibleCharH = HUMAN_REF_HEIGHT_PX * s * sprite.spec.heightMultiplier;
    const drawH = visibleCharH / Math.max(0.35, sprite.contentHeightRatio || 1);
    const aspect = sprite.width / Math.max(1, sprite.height);
    const drawW = drawH * aspect;
    const anchorYFrac = sprite.contentAnchorY ?? sprite.spec.groundAnchorY;
    const anchorBottomY = renderY + 2.6 * s;
    topBarY = anchorBottomY - visibleCharH - 4 * z;

    const dtRenderSec = Math.min(0.08, Math.max(0, (nowMs - motion.lastRenderMs) / 1000));
    motion.lastRenderMs = nowMs;
    const walkFps = sprite.frameCount >= 8 ? 9.6 : 5.4;
    if (hasWalkFrames && isPhysicallyMoving) {
      motion.walkPhaseFrames = (motion.walkPhaseFrames + dtRenderSec * walkFps) % 10000;
    }
    const frameIdx = hasWalkFrames
      ? Math.floor(motion.walkPhaseFrames) % sprite.frameCount
      : 0;
    const frameCanvas = sprite.frames[frameIdx] ?? sprite.canvas;

    // Only mirror horizontally when falling back to a single non-directional sprite
    const shouldFlipLeft = !sprite.spec.isDirectional && faceLeft;

    ctx.save();
    ctx.translate(cx, anchorBottomY);
    if (workSwing !== 0) {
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
  } else {
    // Crisp fallback silhouette during the first ~100ms while sprite loads
    ctx.fillStyle = dipColor;
    ctx.fillRect(cx - 3 * s, uy - 10 * s, 6 * s, 9 * s);
    ctx.fillStyle = '#E8C5A0';
    ctx.beginPath();
    ctx.arc(cx, uy - 12 * s, 2.4 * s, 0, Math.PI * 2);
    ctx.fill();
  }

  if (ent.hp < ent.maxHp || isSelected) {
    drawHealthBar(
      ctx,
      cx,
      topBarY,
      Math.max(16, (isCavalry ? 21 : 16) * s),
      ent.hp / Math.max(1, ent.maxHp),
      dipColor,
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
    ctx.save();
    ctx.strokeStyle = '#FEF08A';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(from.sx, from.sy - 12 * z);
    ctx.lineTo(to.sx, to.sy - 11 * z);
    ctx.stroke();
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

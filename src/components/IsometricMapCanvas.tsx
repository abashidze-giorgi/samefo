import React, { useEffect, useRef, useState } from 'react';
import {
  BridgeGridPoint,
  BridgeMaterial,
  EntityInstance,
  GateOrientation,
  WorldSnapshot,
} from '../core/types.ts';
import {
  CameraState,
  HUMAN_REF_HEIGHT_PX,
  gridToScreen,
  renderIsometricWorld,
  screenToGrid,
} from '../game/isometricRenderer.ts';
import { FogOfWarManager } from '../game/fogOfWar.ts';
import { renderMinimapFogOverlay } from '../game/fogOfWarRenderer.ts';
import {
  WebGL2FogRenderer,
  WebGL2TerrainRenderer,
} from '../game/webgl2WorldRenderer.ts';
import { pickFarmAtWheatGrid } from '../game/farmWheatField.ts';
import {
  getBuildingFootprint,
  getEntityFootprintCells,
  resolveAutoGateOrientation,
  UNIFIED_MINE_BUILD_ID,
  validateBuildingPlacementShared,
} from '../core/parameters.ts';
import {
  getEffectiveTerrainAt,
  getRemainingTileReserve,
  isBridgeTerrain,
  isDepletableTerrain,
  isMountainTerrain,
  isPreBuiltRoadTile,
  isRiverTerrain,
  isRoadTerrain,
  isTerrainImpassable,
} from '../core/map/defaultTerrain.ts';
import {
  isTileAdjacentToRiver,
  isValidBridgeBankTerrain,
  planBridgeBlueprint,
} from '../core/map/bridges.ts';
import {
  type LineBlueprintPlan,
  planMultiSegmentLineBlueprint,
} from '../core/map/lineBlueprint.ts';
import {
  getCachedHardwareSettings,
  isDesktopApp,
  resolveEffectiveDpr,
  subscribeHardwareSettings,
} from '../desktop/desktopBridge.ts';

interface IsometricMapCanvasProps {
  snapshot: WorldSnapshot;
  /** Optional live snapshot ref updated at full server tick rate so 120+ FPS rendering bypasses React HUD throttling */
  liveSnapshotRef?: React.MutableRefObject<WorldSnapshot>;
  currentUid: string;
  selectedIds: Set<string>;
  onSelectEntities: (ids: string[], additive?: boolean) => void;
  editorMode: boolean;
  pendingBuildModuleId: string | null;
  pendingBuildTile?: { x: number; y: number } | null;
  pendingGateOrientation?: GateOrientation | 'auto';
  pendingRoadAction?: 'build_or_upgrade' | 'delete' | null;
  bridgePlacement?: {
    active: boolean;
    bankA: BridgeGridPoint | null;
    bankB: BridgeGridPoint | null;
    material: BridgeMaterial;
  } | null;
  linePlacement?: {
    active: boolean;
    mode: 'road' | 'wall';
    targetId: string;
    waypoints: Array<{ x: number; y: number }>;
  } | null;
  onLinePlanChange?: (plan: LineBlueprintPlan | null) => void;
  selectedBridgeId?: string | null;
  pendingRallyBuildingId?: string | null;
  pendingPatrolMode?: boolean;
  editorPlacementLabel?: string | null;
  editorPlacementFootprint?: { w: number; h: number } | null;
  onTileLeftClick: (
    gx: number,
    gy: number,
    clickedEntity: EntityInstance | null,
    shiftKey: boolean,
  ) => void;
  onTileRightClick: (
    gx: number,
    gy: number,
    clickedEntity: EntityInstance | null,
  ) => void;
  focusTarget?: { x: number; y: number; zoom?: number; seq: number } | null;
  fogResetSeq?: number;
  onCameraChange?: (cam: { gx: number; gy: number; zoom: number }) => void;
}

export const IsometricMapCanvas: React.FC<IsometricMapCanvasProps> = ({
  snapshot,
  liveSnapshotRef,
  currentUid,
  selectedIds,
  onSelectEntities,
  editorMode,
  pendingBuildModuleId,
  pendingBuildTile = null,
  pendingGateOrientation = 'auto',
  pendingRoadAction = null,
  bridgePlacement = null,
  linePlacement = null,
  onLinePlanChange,
  selectedBridgeId = null,
  pendingRallyBuildingId = null,
  pendingPatrolMode = false,
  editorPlacementLabel,
  editorPlacementFootprint,
  onTileLeftClick,
  onTileRightClick,
  focusTarget,
  fogResetSeq = 0,
  onCameraChange,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [minimapSizeMode, setMinimapSizeMode] = useState<'1x' | '2x' | '4x'>(() => {
    try {
      const saved = localStorage.getItem('feodalebi_minimap_size_mode');
      if (saved === '2x' || saved === '4x' || saved === '1x') return saved;
    } catch {}
    return '1x';
  });

  const cycleMinimapSize = () => {
    setMinimapSizeMode((prev) => {
      const next = prev === '1x' ? '2x' : prev === '2x' ? '4x' : '1x';
      try {
        localStorage.setItem('feodalebi_minimap_size_mode', next);
      } catch {}
      return next;
    });
  };

  const minimapClickStartRef = useRef<{ x: number; y: number } | null>(null);

  const mmWidth = minimapSizeMode === '4x' ? 672 : minimapSizeMode === '2x' ? 336 : 168;
  const mmHeight = minimapSizeMode === '4x' ? 384 : minimapSizeMode === '2x' ? 192 : 96;
  const mmCssClass =
    minimapSizeMode === '4x'
      ? 'w-[504px] h-[288px] sm:w-[672px] sm:h-[384px]'
      : minimapSizeMode === '2x'
        ? 'w-[252px] h-[144px] sm:w-[336px] sm:h-[192px]'
        : 'w-[126px] h-[72px] sm:w-[168px] sm:h-[96px]';


  const glTerrainCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const glFogCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const marqueeDivRef = useRef<HTMLDivElement | null>(null);
  const glTerrainRendererRef = useRef<WebGL2TerrainRenderer | null>(null);
  const glFogRendererRef = useRef<WebGL2FogRenderer | null>(null);
  const minimapCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const minimapTerrainCacheRef = useRef<{ sig: string; canvas: HTMLCanvasElement } | null>(null);
  const minimapPingRef = useRef<{ gx: number; gy: number; createdAt: number } | null>(null);
  const minimapTouchRef = useRef<{
    startX: number;
    startY: number;
    timer: number | null;
    longPressFired: boolean;
    moved: boolean;
  } | null>(null);
  const fogOfWarRef = useRef<FogOfWarManager | null>(null);
  if (!fogOfWarRef.current) {
    fogOfWarRef.current = new FogOfWarManager();
  }
  const lastLinePlanSigRef = useRef<string>('');
  const [size, setSize] = useState({ width: 960, height: 540 });

  useEffect(() => {
    const flush = () => fogOfWarRef.current?.flushPersist();
    const onVis = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('beforeunload', flush);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.removeEventListener('beforeunload', flush);
      document.removeEventListener('visibilitychange', onVis);
      fogOfWarRef.current?.dispose();
    };
  }, []);

  const lastFogResetSeqRef = useRef<number>(fogResetSeq);
  useEffect(() => {
    if (fogResetSeq > 0 && fogResetSeq !== lastFogResetSeqRef.current) {
      lastFogResetSeqRef.current = fogResetSeq;
      fogOfWarRef.current?.resetCurrentSectorMemory();
    }
  }, [fogResetSeq]);
  const minZoom = Math.max(0.2, snapshot.parameters.general.minZoom ?? 0.25);
  const maxZoom = Math.max(minZoom + 0.2, snapshot.parameters.general.maxZoom ?? 2.5);
  const defaultZoom = Math.max(
    minZoom,
    Math.min(maxZoom, snapshot.parameters.general.defaultZoom ?? 1.0),
  );

  const cameraRef = useRef<CameraState>({ offsetX: 0, offsetY: -40, zoom: defaultZoom });
  const initialZoomAppliedRef = useRef(false);
  const lastAppliedFocusSeqRef = useRef<number>(-1);
  const sizeRef = useRef(size);
  sizeRef.current = size;
  const onCameraChangeRef = useRef(onCameraChange);
  onCameraChangeRef.current = onCameraChange;
  const lastCameraEmitMsRef = useRef(0);
  const emitCameraChange = (force = false) => {
    const now = Date.now();
    if (!force && now - lastCameraEmitMsRef.current < 220) return;
    lastCameraEmitMsRef.current = now;
    const s = sizeRef.current;
    const cam = cameraRef.current;
    const center = screenToGrid(s.width / 2, s.height / 2, cam, s.width, s.height);
    onCameraChangeRef.current?.({
      gx: Math.round(center.gx * 100) / 100,
      gy: Math.round(center.gy * 100) / 100,
      zoom: Math.round(cam.zoom * 1000) / 1000,
    });
  };
  const [hoverTile, setHoverTile] = useState<{ x: number; y: number } | null>(null);
  const hoverTileRef = useRef<{ x: number; y: number } | null>(null);
  const lastHoverBadgeMsRef = useRef<number>(0);

  const updateHoverTileFast = (next: { x: number; y: number } | null, forceHud = false) => {
    const prev = hoverTileRef.current;
    const same =
      (prev === null && next === null) ||
      (prev !== null && next !== null && prev.x === next.x && prev.y === next.y);
    hoverTileRef.current = next;
    if (same && !forceHud) return;
    // Skip React HUD badge churn while actively panning/dragging camera
    if (!forceHud && mouseRef.current.kind !== 'none' && mouseRef.current.moved) return;
    const now = performance.now();
    if (!forceHud && now - lastHoverBadgeMsRef.current < 85) return;
    lastHoverBadgeMsRef.current = now;
    setHoverTile(next);
  };

  // Keep camera zoom clamped within admin-configured minZoom..maxZoom (and apply defaultZoom once)
  useEffect(() => {
    if (!initialZoomAppliedRef.current) {
      cameraRef.current.zoom = defaultZoom;
      initialZoomAppliedRef.current = true;
    } else {
      cameraRef.current.zoom = Math.max(
        minZoom,
        Math.min(maxZoom, cameraRef.current.zoom),
      );
    }
  }, [minZoom, maxZoom, defaultZoom]);

  const selectionBoxRef = useRef<{
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  } | null>(null);

  const hasSelectedOwnedUnits = Array.from(selectedIds).some((id) => {
    const ent = snapshot.entities[id];
    return ent && ent.ownerUid === currentUid && ent.entityType === 'unit';
  });

  const hasSelectedRallyBuilding = Array.from(selectedIds).some((id) => {
    const ent = snapshot.entities[id];
    if (
      !ent ||
      ent.ownerUid !== currentUid ||
      ent.entityType !== 'building' ||
      !ent.completed
    ) {
      return false;
    }
    return (snapshot.parameters.buildings[ent.moduleId]?.trainsUnits.length ?? 0) > 0;
  });

  const hasSelectedOrderTarget = hasSelectedOwnedUnits || hasSelectedRallyBuilding;
  const lastTouchEndTimeRef = useRef<number>(0);

  // Clear active marquee box when entering placement/editor modes
  useEffect(() => {
    if (
      editorMode ||
      pendingBuildModuleId ||
      pendingRoadAction ||
      bridgePlacement?.active ||
      pendingRallyBuildingId ||
      pendingPatrolMode
    ) {
      selectionBoxRef.current = null;
    }
  }, [
    editorMode,
    pendingBuildModuleId,
    pendingRoadAction,
    bridgePlacement?.active,
    pendingRallyBuildingId,
    pendingPatrolMode,
  ]);

  const mouseRef = useRef<{
    kind: 'none' | 'box' | 'pan_left' | 'pan_right' | 'pan_mid';
    moved: boolean;
    startClientX: number;
    startClientY: number;
    startLocalX: number;
    startLocalY: number;
    origOffsetX: number;
    origOffsetY: number;
    suppressNextContextMenu: boolean;
  }>({
    kind: 'none',
    moved: false,
    startClientX: 0,
    startClientY: 0,
    startLocalX: 0,
    startLocalY: 0,
    origOffsetX: 0,
    origOffsetY: 0,
    suppressNextContextMenu: false,
  });

  const touchStateRef = useRef<{
    mode: 'none' | 'pan' | 'box' | 'pinch';
    moved: boolean;
    longPressFired: boolean;
    startX: number;
    startY: number;
    startLocalX: number;
    startLocalY: number;
    origOffsetX: number;
    origOffsetY: number;
    pinchStartDist: number;
    pinchStartZoom: number;
    pinchAnchorGx: number;
    pinchAnchorGy: number;
    longPressTimer: number | null;
  }>({
    mode: 'none',
    moved: false,
    longPressFired: false,
    startX: 0,
    startY: 0,
    startLocalX: 0,
    startLocalY: 0,
    origOffsetX: 0,
    origOffsetY: 0,
    pinchStartDist: 0,
    pinchStartZoom: 1,
    pinchAnchorGx: 0,
    pinchAnchorGy: 0,
    longPressTimer: null,
  });

  // Resize observer — keeps the current viewport center pinned rather than jumping back to spawn
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const nextW = Math.max(240, Math.floor(entry.contentRect.width));
        const nextH = Math.max(180, Math.floor(entry.contentRect.height));
        setSize((prev) => {
          if (nextW === prev.width && nextH === prev.height) return prev;
          const cam = cameraRef.current;
          const center = screenToGrid(
            prev.width / 2,
            prev.height / 2,
            cam,
            prev.width,
            prev.height,
          );
          const { sx: sx0, sy: sy0 } = gridToScreen(
            center.gx,
            center.gy,
            { offsetX: 0, offsetY: 0, zoom: cam.zoom },
            nextW,
            nextH,
          );
          cameraRef.current = {
            ...cam,
            offsetX: nextW / 2 - sx0,
            offsetY: nextH / 2 - sy0,
          };
          return { width: nextW, height: nextH };
        });
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Center camera ONLY when a new focusTarget sequence arrives (never on resize or re-render)
  useEffect(() => {
    if (!focusTarget) return;
    if (focusTarget.seq === lastAppliedFocusSeqRef.current) return;
    lastAppliedFocusSeqRef.current = focusTarget.seq;
    const s = sizeRef.current;
    const cam = cameraRef.current;
    const nextZoom =
      typeof focusTarget.zoom === 'number' && Number.isFinite(focusTarget.zoom)
        ? Math.max(minZoom, Math.min(maxZoom, focusTarget.zoom))
        : cam.zoom;
    const zeroCam: CameraState = { offsetX: 0, offsetY: 0, zoom: nextZoom };
    const { sx, sy } = gridToScreen(
      focusTarget.x,
      focusTarget.y,
      zeroCam,
      s.width,
      s.height,
    );
    cameraRef.current = {
      zoom: nextZoom,
      offsetX: s.width / 2 - sx,
      offsetY: s.height / 2 - sy,
    };
    emitCameraChange(true);
  }, [focusTarget, minZoom, maxZoom]);

  // Keyboard panning (WASD / Arrow keys)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      const step = 34;
      let moved = false;
      if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
        cameraRef.current.offsetY += step;
        moved = true;
      } else if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') {
        cameraRef.current.offsetY -= step;
        moved = true;
      } else if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        cameraRef.current.offsetX += step;
        moved = true;
      } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        cameraRef.current.offsetX -= step;
        moved = true;
      }
      if (moved) emitCameraChange();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const hardwareSettingsRef = useRef(getCachedHardwareSettings());
  useEffect(() => {
    return subscribeHardwareSettings((next) => {
      hardwareSettingsRef.current = next;
    });
  }, []);

  // Pack latest React props into a single ref read by the permanent zero-teardown rAF loop
  const renderPropsRef = useRef({
    snapshot,
    liveSnapshotRef,
    currentUid,
    selectedIds,
    editorMode,
    pendingBuildModuleId,
    pendingBuildTile,
    pendingGateOrientation,
    pendingRoadAction,
    bridgePlacement,
    linePlacement,
    onLinePlanChange,
    selectedBridgeId,
    pendingRallyBuildingId,
    editorPlacementLabel,
    editorPlacementFootprint,
    minimapSizeMode,
    mmWidth,
    mmHeight,
  });
  renderPropsRef.current = {
    snapshot,
    liveSnapshotRef,
    currentUid,
    selectedIds,
    editorMode,
    pendingBuildModuleId,
    pendingBuildTile,
    pendingGateOrientation,
    pendingRoadAction,
    bridgePlacement,
    linePlacement,
    onLinePlanChange,
    selectedBridgeId,
    pendingRallyBuildingId,
    editorPlacementLabel,
    editorPlacementFootprint,
    minimapSizeMode,
    mmWidth,
    mmHeight,
  };

  // Permanent zero-teardown GPU WebGL2 + 2D overlay render loop (NEVER restarts on mouse move or ticks!)
  useEffect(() => {
    let rafId = 0;
    let lastPaintedMs = 0;
    let lastMinimapPaintMs = 0;
    let lastMinimapCamSig = '';

    const glTerrain = new WebGL2TerrainRenderer();
    const glFog = new WebGL2FogRenderer();
    glTerrainRendererRef.current = glTerrain;
    glFogRendererRef.current = glFog;

    if (glTerrainCanvasRef.current) {
      glTerrain.init(glTerrainCanvasRef.current);
    }
    if (glFogCanvasRef.current) {
      glFog.init(glFogCanvasRef.current);
    }

    const draw = (nowMs: number) => {
      rafId = requestAnimationFrame(draw);

      const hw = hardwareSettingsRef.current;
      if (hw.targetFps > 0 && lastPaintedMs > 0) {
        const minIntervalMs = 1000 / hw.targetFps - 1.5;
        if (nowMs - lastPaintedMs < minIntervalMs) {
          return;
        }
      }
      lastPaintedMs = nowMs;

      const rp = renderPropsRef.current;
      const snapshot = rp.liveSnapshotRef?.current ?? rp.snapshot;
      const currentUid = rp.currentUid;
      const selectedIds = rp.selectedIds;
      const editorMode = rp.editorMode;
      const pendingBuildModuleId = rp.pendingBuildModuleId;
      const pendingBuildTile = rp.pendingBuildTile;
      const pendingGateOrientation = rp.pendingGateOrientation;
      const pendingRoadAction = rp.pendingRoadAction;
      const bridgePlacement = rp.bridgePlacement;
      const linePlacement = rp.linePlacement;
      const onLinePlanChange = rp.onLinePlanChange;
      const selectedBridgeId = rp.selectedBridgeId;
      const pendingRallyBuildingId = rp.pendingRallyBuildingId;
      const editorPlacementLabel = rp.editorPlacementLabel;
      const editorPlacementFootprint = rp.editorPlacementFootprint;
      const hoverTile = hoverTileRef.current;
      const size = sizeRef.current;

      const canvas = canvasRef.current;
      if (canvas) {
        const dpr = resolveEffectiveDpr(hw.renderQuality);
        const targetW = Math.max(1, Math.floor(size.width * dpr));
        const targetH = Math.max(1, Math.floor(size.height * dpr));
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }

        // Lazy-reinit WebGL2 layers if canvases mounted slightly later
        if (glTerrainCanvasRef.current && !glTerrain.isReady()) {
          glTerrain.init(glTerrainCanvasRef.current);
        }
        if (glFogCanvasRef.current && !glFog.isReady()) {
          glFog.init(glFogCanvasRef.current);
        }

        const ctx = canvas.getContext('2d', {
          alpha: true,
        });
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

          let placementPreview = null;
          const activePreviewTile = pendingBuildModuleId
            ? pendingBuildTile ?? hoverTile
            : hoverTile;
          if (activePreviewTile && (pendingBuildModuleId || editorPlacementLabel)) {
            const isUnifiedMine = pendingBuildModuleId === UNIFIED_MINE_BUILD_ID;
            const bParams =
              pendingBuildModuleId && !isUnifiedMine
                ? snapshot.parameters.buildings[pendingBuildModuleId]
                : undefined;
            const requestedGateOrientation: GateOrientation | undefined = bParams?.isGate
              ? pendingGateOrientation === 'auto'
                ? resolveAutoGateOrientation(
                    activePreviewTile.x,
                    activePreviewTile.y,
                    snapshot.entities,
                    snapshot.parameters,
                    bParams.footprintW,
                  )
                : pendingGateOrientation
              : undefined;

            let valid = true;
            let previewGx = activePreviewTile.x;
            let previewGy = activePreviewTile.y;
            let resolvedId = pendingBuildModuleId ?? 'editor';
            let resolvedOrientation = requestedGateOrientation;
            if (pendingBuildModuleId) {
              const check = validateBuildingPlacementShared({
                gx: activePreviewTile.x,
                gy: activePreviewTile.y,
                buildingModuleId: pendingBuildModuleId,
                mapWidth: snapshot.mapWidth,
                mapHeight: snapshot.mapHeight,
                terrainOverrides: snapshot.terrainOverrides,
                entities: snapshot.entities,
                params: snapshot.parameters,
                mapSeed: snapshot.mapSeed,
                regionId: snapshot.regionId,
                sectorId: snapshot.sectorId,
                orientation: requestedGateOrientation,
                ownerUid: currentUid,
              });
              valid = check.ok;
              if (check.resolvedModuleId) resolvedId = check.resolvedModuleId;
              if (check.resolvedOrientation) resolvedOrientation = check.resolvedOrientation;
              if (typeof check.snappedGx === 'number' && typeof check.snappedGy === 'number') {
                previewGx = check.snappedGx;
                previewGy = check.snappedGy;
              }
            } else if (editorPlacementFootprint && editorPlacementFootprint.w === 2 && editorPlacementFootprint.h === 2) {
              previewGx = Math.min(activePreviewTile.x, Math.max(0, snapshot.mapWidth - 2));
              previewGy = Math.min(activePreviewTile.y, Math.max(0, snapshot.mapHeight - 2));
            }

            const fp = pendingBuildModuleId
              ? isUnifiedMine
                ? { w: 2, h: 2 }
                : getBuildingFootprint(bParams, resolvedOrientation)
              : editorPlacementFootprint ?? { w: 1, h: 1 };

            placementPreview = {
              moduleId: resolvedId,
              entityType: 'building' as const,
              footprintW: fp.w,
              footprintH: fp.h,
              valid,
              label: editorPlacementLabel ?? resolvedId,
              gx: previewGx,
              gy: previewGy,
              orientation: resolvedOrientation,
              pinned: Boolean(pendingBuildModuleId && pendingBuildTile),
              regionalStyle: snapshot.players[currentUid]?.regionalStyle ?? 'adjara',
            };
          }

          let roadPreview: {
            action: 'build_or_upgrade' | 'delete';
            valid: boolean;
          } | null = null;
          if (hoverTile && pendingRoadAction && !editorMode) {
            const mapSeed = snapshot.mapSeed ?? snapshot.parameters.mapGeneration?.seed ?? 1011;
            const terrain = getEffectiveTerrainAt(
              hoverTile.x,
              hoverTile.y,
              snapshot.mapWidth,
              snapshot.mapHeight,
              snapshot.terrainOverrides,
              mapSeed,
              snapshot.parameters.mapGeneration,
              snapshot.regionId,
              snapshot.sectorId,
            );
            const existingRoadBuild = snapshot.roadBuilds?.find(
              (rb) => rb.gridX === hoverTile.x && rb.gridY === hoverTile.y,
            );
            const valid =
              pendingRoadAction === 'delete'
                ? (isRoadTerrain(terrain) || Boolean(existingRoadBuild)) &&
                  !isPreBuiltRoadTile(
                    hoverTile.x,
                    hoverTile.y,
                    snapshot.mapWidth,
                    snapshot.mapHeight,
                    mapSeed,
                    snapshot.parameters.mapGeneration,
                    snapshot.regionId,
                    snapshot.sectorId,
                  )
                : terrain === 'plain' ||
                  terrain === 'hill' ||
                  terrain === 'road_dirt' ||
                  terrain === 'road_cobble' ||
                  Boolean(existingRoadBuild);
            roadPreview = { action: pendingRoadAction, valid };
          }

          let bridgeBlueprintPreview: {
            bankA: BridgeGridPoint | null;
            bankAValid: boolean;
            blueprint: ReturnType<typeof planBridgeBlueprint> | null;
            material: BridgeMaterial;
          } | null = null;

          if (bridgePlacement?.active && !editorMode) {
            const mapSeed = snapshot.mapSeed ?? snapshot.parameters.mapGeneration?.seed ?? 1011;
            const getT = (gx: number, gy: number) =>
              getEffectiveTerrainAt(
                gx,
                gy,
                snapshot.mapWidth,
                snapshot.mapHeight,
                snapshot.terrainOverrides,
                mapSeed,
                snapshot.parameters.mapGeneration,
                snapshot.regionId,
                snapshot.sectorId,
              );
            const isBlockedByBuilding = (gx: number, gy: number) =>
              Object.values(snapshot.entities).some((ent) => {
                if (ent.entityType !== 'building') return false;
                const cells = getEntityFootprintCells(
                  Math.round(ent.x),
                  Math.round(ent.y),
                  snapshot.parameters.buildings[ent.moduleId],
                  ent.orientation,
                );
                return cells.some(
                  (c) => Math.abs(gx - c.x) <= 0.65 && Math.abs(gy - c.y) <= 0.65,
                );
              });

            const bankAValid = hoverTile
              ? isValidBridgeBankTerrain(getT(hoverTile.x, hoverTile.y)) &&
                isTileAdjacentToRiver(hoverTile.x, hoverTile.y, snapshot.mapWidth, snapshot.mapHeight, getT) &&
                !isBlockedByBuilding(hoverTile.x, hoverTile.y)
              : false;

            let blueprint: ReturnType<typeof planBridgeBlueprint> | null = null;
            const aimTarget = bridgePlacement.bankB ?? hoverTile;
            if (bridgePlacement.bankA && aimTarget) {
              blueprint = planBridgeBlueprint({
                bankAX: bridgePlacement.bankA.x,
                bankAY: bridgePlacement.bankA.y,
                targetX: aimTarget.x,
                targetY: aimTarget.y,
                material: bridgePlacement.material,
                ownerUid: currentUid,
                mapW: snapshot.mapWidth,
                mapH: snapshot.mapHeight,
                getTerrainAt: getT,
                existingBridges: snapshot.bridges ?? [],
                isBlockedByBuilding,
                params: snapshot.parameters,
              });
            }

            bridgeBlueprintPreview = {
              bankA: bridgePlacement.bankA,
              bankAValid,
              blueprint,
              material: bridgePlacement.material,
            };
          }

          let lineBlueprintPreview: {
            mode: 'road' | 'wall';
            targetId: string;
            waypoints: Array<{ x: number; y: number }>;
            pinnedPlan: LineBlueprintPlan | null;
            cursorPreviewPlan: LineBlueprintPlan | null;
            label: string;
          } | null = null;

          if (linePlacement?.active && !editorMode) {
            const wps = linePlacement.waypoints;
            const curPlayer = snapshot.players[currentUid];
            let pinnedPlan: LineBlueprintPlan | null = null;
            let cursorPreviewPlan: LineBlueprintPlan | null = null;

            if (wps.length >= 1 && curPlayer) {
              pinnedPlan = planMultiSegmentLineBlueprint({
                kind: linePlacement.mode,
                targetId: linePlacement.targetId,
                waypoints: wps,
                wallet: curPlayer.resources,
                mapWidth: snapshot.mapWidth,
                mapHeight: snapshot.mapHeight,
                terrainOverrides: snapshot.terrainOverrides,
                entities: snapshot.entities,
                roadBuilds: snapshot.roadBuilds,
                params: snapshot.parameters,
                mapSeed: snapshot.mapSeed,
                regionId: snapshot.regionId,
                sectorId: snapshot.sectorId,
              });

              const lastWp = wps[wps.length - 1];
              if (hoverTile && (hoverTile.x !== lastWp.x || hoverTile.y !== lastWp.y)) {
                cursorPreviewPlan = planMultiSegmentLineBlueprint({
                  kind: linePlacement.mode,
                  targetId: linePlacement.targetId,
                  waypoints: [...wps, hoverTile],
                  wallet: curPlayer.resources,
                  mapWidth: snapshot.mapWidth,
                  mapHeight: snapshot.mapHeight,
                  terrainOverrides: snapshot.terrainOverrides,
                  entities: snapshot.entities,
                  roadBuilds: snapshot.roadBuilds,
                  params: snapshot.parameters,
                  mapSeed: snapshot.mapSeed,
                  regionId: snapshot.regionId,
                  sectorId: snapshot.sectorId,
                });
              }
            }

            const label =
              linePlacement.mode === 'road'
                ? snapshot.parameters.terrain[linePlacement.targetId as keyof typeof snapshot.parameters.terrain]?.name ??
                  linePlacement.targetId
                : snapshot.parameters.buildings[linePlacement.targetId]?.shortName ??
                  linePlacement.targetId;
            lineBlueprintPreview = {
              mode: linePlacement.mode,
              targetId: linePlacement.targetId,
              waypoints: wps,
              pinnedPlan,
              cursorPreviewPlan,
              label,
            };

            // Report pinned chain plan to HUD once 2+ waypoints are placed; show live cursor preview while aiming B from A
            const reportedPlan = wps.length >= 2 ? pinnedPlan : (cursorPreviewPlan ?? pinnedPlan);
            const wpSig = wps.map((p) => `${p.x},${p.y}`).join(';');
            const sig = reportedPlan
              ? `${linePlacement.mode}|${linePlacement.targetId}|${wpSig}|${wps.length < 2 && hoverTile ? `${hoverTile.x},${hoverTile.y}` : 'pin'}|${reportedPlan.affordableTiles.length}|${reportedPlan.unaffordableTiles.length}|${Math.floor(curPlayer?.resources.wood ?? 0)}|${Math.floor(curPlayer?.resources.stone ?? 0)}|${Math.floor(curPlayer?.resources.gold ?? 0)}`
              : `none|${linePlacement.mode}|${linePlacement.targetId}|${wpSig}`;
            if (onLinePlanChange && sig !== lastLinePlanSigRef.current) {
              lastLinePlanSigRef.current = sig;
              onLinePlanChange(reportedPlan);
            }
          } else if (lastLinePlanSigRef.current !== '') {
            lastLinePlanSigRef.current = '';
            if (onLinePlanChange) onLinePlanChange(null);
          }

          const activeFog = !editorMode && !snapshot.activeRaid ? fogOfWarRef.current : null;
          if (activeFog) {
            activeFog.update(snapshot, currentUid, nowMs);
          }

          const effectiveOverridesForGl = activeFog
            ? activeFog.rememberedTerrainOverrides
            : snapshot.terrainOverrides;

          // Layer 1 (Bottom GPU WebGL2): Backdrop + Meadow + VRAM-cached 16x16 Terrain Chunks
          const glTerrainOk = glTerrain.render(
            size.width,
            size.height,
            dpr,
            cameraRef.current,
            snapshot,
            effectiveOverridesForGl,
            Boolean(activeFog),
            activeFog ? (x0, y0, x1, y1) => activeFog.isRectAnyExplored(x0, y0, x1, y1) : undefined,
          );

          // Layer 3 readiness check (Top GPU WebGL2 GLSL Gaussian Fog of War)
          const glFogOk = glFog.isReady();

          // Layer 2 (Middle Transparent 2D): Y-sorted entities, cached props, bridges, previews, effects
          renderIsometricWorld(ctx, size.width, size.height, {
            snapshot,
            camera: cameraRef.current,
            selectedIds,
            hoverTile,
            placementPreview: lineBlueprintPreview ? null : placementPreview,
            roadPreview: lineBlueprintPreview ? null : roadPreview,
            bridgeBlueprintPreview,
            lineBlueprintPreview,
            selectedBridgeId,
            editorMode,
            currentUid,
            selectionBox: selectionBoxRef.current,
            rallyPlacementBuildingId: pendingRallyBuildingId,
            fogOfWar: activeFog,
            skipTerrainAndBackdrop: glTerrainOk,
            skipFogOverlay: glFogOk,
            skipSelectionBox: glFogOk,
          });

          // Layer 3 (Top GPU WebGL2): GLSL 9-Tap Gaussian Pure-Black Fog of War
          if (glFogOk) {
            if (activeFog) {
              glFog.render(size.width, size.height, dpr, cameraRef.current, activeFog);
            } else {
              glFog.clear(size.width, size.height, dpr);
            }
          }

          // Update top marquee selection box DOM overlay above WebGL2 fog (0 React re-renders!)
          const marqueeEl = marqueeDivRef.current;
          if (marqueeEl) {
            const sb = selectionBoxRef.current;
            if (glFogOk && sb) {
              const rx = Math.min(sb.x1, sb.x2);
              const ry = Math.min(sb.y1, sb.y2);
              const rw = Math.abs(sb.x2 - sb.x1);
              const rh = Math.abs(sb.y2 - sb.y1);
              if (rw > 3 || rh > 3) {
                marqueeEl.style.display = 'block';
                marqueeEl.style.left = `${rx}px`;
                marqueeEl.style.top = `${ry}px`;
                marqueeEl.style.width = `${rw}px`;
                marqueeEl.style.height = `${rh}px`;
              } else {
                marqueeEl.style.display = 'none';
              }
            } else {
              marqueeEl.style.display = 'none';
            }
          }
        }
      }

      // Draw interactive isometric minimap (throttled to ~20Hz unless camera/size/fog changed for 144Hz headroom)
      const mm = minimapCanvasRef.current;
      if (mm) {
        const mmW = mm.width;
        const mmH = mm.height;
        const camNow = cameraRef.current;
        const activeFogCheck = !editorMode ? fogOfWarRef.current : null;
        const mmCamSig = `${mmW}x${mmH}|${Math.round(camNow.offsetX)}|${Math.round(camNow.offsetY)}|${camNow.zoom.toFixed(3)}|${activeFogCheck?.gridVersion ?? -1}|${editorMode ? 1 : 0}`;
        const activePing = minimapPingRef.current;
        const hasActivePing = Boolean(activePing && nowMs - activePing.createdAt < 780);
        if (activePing && !hasActivePing) {
          minimapPingRef.current = null;
        }
        const shouldPaintMinimap =
          hasActivePing || mmCamSig !== lastMinimapCamSig || nowMs - lastMinimapPaintMs >= 50;
        const mctx = shouldPaintMinimap ? mm.getContext('2d') : null;
        if (mctx) {
          lastMinimapPaintMs = nowMs;
          lastMinimapCamSig = mmCamSig;
          const activeFog = !editorMode && !snapshot.activeRaid ? fogOfWarRef.current : null;
          const mapW = snapshot.mapWidth;
          const mapH = snapshot.mapHeight;
          const mapSeed = snapshot.mapSeed ?? snapshot.parameters.mapGeneration?.seed ?? 1011;
          const effectiveOverrides = activeFog
            ? activeFog.rememberedTerrainOverrides
            : snapshot.terrainOverrides;
          const overrideCount = Object.keys(effectiveOverrides).length;
          const bridgeCount = activeFog
            ? Object.keys(activeFog.rememberedBridges).length
            : (snapshot.bridges?.length ?? 0);
          const mc = snapshot.parameters.mapGeneration?.mountainClusters;
          const fogMemSig = activeFog ? `f${activeFog.terrainMemoryVersion}` : 'ed';
          const terrainSig = `v6|${mmW}x${mmH}|${mapW}x${mapH}|${mapSeed}|${snapshot.regionId ?? ''}|${snapshot.sectorId ?? ''}|${overrideCount}|${bridgeCount}|${fogMemSig}|${mc?.minCount ?? 0}-${mc?.maxCount ?? 0}`;

          const pad = Math.max(6, Math.round(Math.min(mmW, mmH) * 0.045));
          const halfW = (mmW - pad * 2) / (mapW + mapH);
          const halfH = (mmH - pad * 2) / (mapW + mapH);
          const ox = mmW * 0.5;
          const oy = pad;

          let base = minimapTerrainCacheRef.current;
          if (!base || base.sig !== terrainSig || base.canvas.width !== mmW || base.canvas.height !== mmH) {
            const off = document.createElement('canvas');
            off.width = mmW;
            off.height = mmH;
            const octx = off.getContext('2d')!;
            octx.clearRect(0, 0, mmW, mmH);

            // Paint & clip to exact seamless base island diamond so high-res 2x/4x minimaps have zero pinholes or exterior bleed
            octx.beginPath();
            octx.moveTo(ox, oy);
            octx.lineTo(ox + mapW * halfW, oy + mapW * halfH);
            octx.lineTo(ox + (mapW - mapH) * halfW, oy + (mapW + mapH) * halfH);
            octx.lineTo(ox - mapH * halfW, oy + mapH * halfH);
            octx.closePath();
            octx.fillStyle = '#79A92A';
            octx.fill();
            octx.clip();

            const step = mmW >= 336 ? 1 : mapW > 96 ? 2 : 1;
            const stampW = Math.max(1.8, halfW * step * 2.15);
            const stampH = Math.max(1.4, halfH * step * 2.15);

            for (let y = 0; y < mapH; y += step) {
              for (let x = 0; x < mapW; x += step) {
                const t = getEffectiveTerrainAt(
                  x,
                  y,
                  mapW,
                  mapH,
                  effectiveOverrides,
                  mapSeed,
                  snapshot.parameters.mapGeneration,
                  snapshot.regionId,
                  snapshot.sectorId,
                );
                if (t === 'plain') continue;
                let col = '#79A92A';
                if (t === 'forest') col = '#26581D';
                else if (t === 'hill') col = '#95B548';
                else if (t === 'mountain') col = '#D8D1C4';
                else if (t === 'quarry') col = '#B7AFA0';
                else if (t === 'gold_deposit') col = '#EAB308';
                else if (t === 'coal_deposit') col = '#292624';
                else if (t === 'iron_deposit') col = '#7C93A6';
                else if (t === 'road_dirt') col = '#CBB084';
                else if (t === 'road_cobble') col = '#9499A1';
                else if (t === 'road_royal') col = '#D4AF37';
                else if (t === 'river') col = '#2471A3';
                else if (t === 'bridge') col = '#B5824C';

                const px = ox + (x - y) * halfW;
                const py = oy + (x + y) * halfH;
                octx.fillStyle = col;
                octx.fillRect(px - stampW * 0.5, py - stampH * 0.5, stampW, stampH);
              }
            }
            base = { sig: terrainSig, canvas: off };
            minimapTerrainCacheRef.current = base;
          }

          mctx.fillStyle = activeFog ? '#000000' : '#131812';
          mctx.fillRect(0, 0, mmW, mmH);
          mctx.drawImage(base.canvas, 0, 0, mmW, mmH);

          const toMM = (gx: number, gy: number) => ({
            x: ox + (gx - gy) * halfW,
            y: oy + (gx + gy) * halfH,
          });
          const mmScale = Math.sqrt(mmW / 168);
          const bldDotSz = Math.max(3.0, 3.2 * mmScale);
          const unitDotSz = Math.max(1.8, 1.9 * mmScale);

          // Draw buildings on minimap (live + stale remembered in fog; never unexplored or unseen new enemy buildings)
          const mmBuildings = activeFog
            ? activeFog.getRenderableBuildings(snapshot).map((b) => b.entity)
            : Object.values(snapshot.entities).filter((e) => e.entityType === 'building');
          for (const ent of mmBuildings) {
            const p = toMM(ent.x, ent.y);
            const isMine = ent.ownerUid === currentUid;
            const isNeutral = ent.ownerUid === 'neutral';
            mctx.fillStyle = isMine ? '#38BDF8' : isNeutral ? '#D6C7A9' : '#EF4444';
            mctx.fillRect(p.x - bldDotSz / 2, p.y - bldDotSz / 2, bldDotSz, bldDotSz);
          }

          // Draw units on minimap ONLY inside currently visible tiles (state === 2)
          for (const ent of Object.values(snapshot.entities)) {
            if (ent.entityType !== 'unit' || ent.dropoffInsideBuildingId) continue;
            if (activeFog && !activeFog.isTileVisible(ent.x, ent.y)) continue;
            const p = toMM(ent.x, ent.y);
            const isMine = ent.ownerUid === currentUid;
            const isNeutral = ent.ownerUid === 'neutral';
            mctx.fillStyle = isMine ? '#7DD3FC' : isNeutral ? '#D6C7A9' : '#F87171';
            mctx.fillRect(p.x - unitDotSz / 2, p.y - unitDotSz / 2, unitDotSz, unitDotSz);
          }

          // Overlay pure-black unexplored shroud & 45% black explored fog filter on minimap
          if (activeFog) {
            renderMinimapFogOverlay(mctx, mmW, mmH, activeFog);
          }

          // Subtle thin muted-gray diamond outline so map bounds remain visible against pure black
          mctx.save();
          mctx.strokeStyle = 'rgba(156, 163, 175, 0.38)';
          mctx.lineWidth = 1;
          mctx.beginPath();
          mctx.moveTo(ox, oy);
          mctx.lineTo(ox + mapW * halfW, oy + mapW * halfH);
          mctx.lineTo(ox + (mapW - mapH) * halfW, oy + (mapW + mapH) * halfH);
          mctx.lineTo(ox - mapH * halfW, oy + mapH * halfH);
          mctx.closePath();
          mctx.stroke();
          mctx.restore();

          // Draw live viewport camera quadrilateral on top of fog/clouds
          const cam = cameraRef.current;
          const v0 = screenToGrid(0, 0, cam, size.width, size.height);
          const v1 = screenToGrid(size.width, 0, cam, size.width, size.height);
          const v2 = screenToGrid(size.width, size.height, cam, size.width, size.height);
          const v3 = screenToGrid(0, size.height, cam, size.width, size.height);
          const m0 = toMM(v0.gx, v0.gy);
          const m1 = toMM(v1.gx, v1.gy);
          const m2 = toMM(v2.gx, v2.gy);
          const m3 = toMM(v3.gx, v3.gy);

          mctx.strokeStyle = '#F7E7B8';
          mctx.lineWidth = Math.max(1.25, 1.15 * mmScale);
          mctx.beginPath();
          mctx.moveTo(m0.x, m0.y);
          mctx.lineTo(m1.x, m1.y);
          mctx.lineTo(m2.x, m2.y);
          mctx.lineTo(m3.x, m3.y);
          mctx.closePath();
          mctx.stroke();

          // Animated confirmation pulse ring for unit orders issued on the minimap (visible above black fog too)
          const ping = minimapPingRef.current;
          if (ping) {
            const elapsed = nowMs - ping.createdAt;
            const duration = 780;
            if (elapsed >= 0 && elapsed < duration) {
              const t = elapsed / duration;
              const easeOut = 1 - (1 - t) * (1 - t);
              const fade = 1 - t;
              const pp = toMM(ping.gx, ping.gy);
              const outerR = (2.5 + easeOut * 11.5) * mmScale;
              const innerR = (1.2 + easeOut * 6.5) * mmScale;

              mctx.save();
              mctx.strokeStyle = `rgba(110, 231, 183, ${(fade * 0.95).toFixed(3)})`;
              mctx.lineWidth = Math.max(1.4, 1.5 * mmScale);
              mctx.beginPath();
              mctx.arc(pp.x, pp.y, outerR, 0, Math.PI * 2);
              mctx.stroke();

              mctx.strokeStyle = `rgba(253, 224, 71, ${(fade * 0.85).toFixed(3)})`;
              mctx.lineWidth = Math.max(1.0, 1.1 * mmScale);
              mctx.beginPath();
              mctx.arc(pp.x, pp.y, innerR, 0, Math.PI * 2);
              mctx.stroke();

              mctx.fillStyle = `rgba(254, 240, 138, ${Math.min(1, fade * 1.35).toFixed(3)})`;
              mctx.beginPath();
              mctx.arc(pp.x, pp.y, Math.max(1.8, 2.0 * mmScale), 0, Math.PI * 2);
              mctx.fill();
              mctx.restore();
            } else {
              minimapPingRef.current = null;
            }
          }
        }
      }
    };
    rafId = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(rafId);
      glTerrain.dispose();
      glFog.dispose();
      glTerrainRendererRef.current = null;
      glFogRendererRef.current = null;
    };
  }, []);

  const pickEntityAtScreen = (sx: number, sy: number): EntityInstance | null => {
    const cam = cameraRef.current;
    const curSnap = liveSnapshotRef?.current ?? snapshot;
    const activeFog = !editorMode && !curSnap.activeRaid ? fogOfWarRef.current : null;
    const entities = Object.values(curSnap.entities).sort(
      (a, b) => b.x + b.y - (a.x + a.y),
    );
    for (const ent of entities) {
      if (ent.entityType === 'unit' && ent.dropoffInsideBuildingId) {
        continue;
      }
      if (activeFog && !activeFog.isEntityVisibleLive(ent, curSnap.parameters)) {
        continue;
      }
      if (ent.entityType === 'building') {
        const bParams = curSnap.parameters.buildings[ent.moduleId];
        const fp = getBuildingFootprint(bParams, ent.orientation);
        let anchorX = ent.x;
        let anchorY = ent.y;
        if (bParams?.isGate) {
          const gateCells = getEntityFootprintCells(
            Math.round(ent.x),
            Math.round(ent.y),
            bParams,
            ent.orientation,
          );
          if (gateCells.length > 0) {
            anchorX = gateCells.reduce((s, c) => s + c.x, 0) / gateCells.length;
            anchorY = gateCells.reduce((s, c) => s + c.y, 0) / gateCells.length;
          }
        }
        const pos = gridToScreen(anchorX, anchorY, cam, size.width, size.height);
        const visualH = HUMAN_REF_HEIGHT_PX * cam.zoom * (bParams?.visualScale ?? 4.0);
        const isVertGate = Boolean(bParams?.isGate && ent.orientation === 'vert');
        const isHorizGate = Boolean(bParams?.isGate && ent.orientation === 'horiz');
        const rx =
          ent.moduleId === 'farm'
            ? 52 * cam.zoom
            : isVertGate
              ? 24 * cam.zoom
              : isHorizGate
                ? (ent.moduleId === 'wood_gate' ? 98 : 130) * cam.zoom
                : Math.max(30, Math.max(fp.w, fp.h) * 22 + 8) * cam.zoom;
        const ry =
          ent.moduleId === 'farm'
            ? Math.max(22, visualH * 0.42)
            : isVertGate
              ? (ent.moduleId === 'wood_gate' ? 74 : 82) * cam.zoom
              : isHorizGate
                ? (ent.moduleId === 'wood_gate' ? 46 : 68) * cam.zoom
                : Math.max(26, visualH * 0.48);
        const centerY = isVertGate
          ? pos.sy - 20 * cam.zoom
          : pos.sy - visualH * 0.34;
        const nx = (sx - pos.sx) / rx;
        const ny = (sy - centerY) / ry;
        if (nx * nx + ny * ny <= 1) {
          return ent;
        }
      } else {
        const pos = gridToScreen(ent.x, ent.y, cam, size.width, size.height);
        const hitRadius = 15 * cam.zoom;
        const dy = sy - (pos.sy - 7 * cam.zoom);
        const dx = sx - pos.sx;
        if (Math.hypot(dx, dy) <= hitRadius) {
          return ent;
        }
      }
    }

    // Fallback: clicking or right-clicking anywhere on a completed farm's plowed wheat field targets that farm
    const gridPos = screenToGrid(sx, sy, cam, size.width, size.height);
    if (activeFog && !activeFog.isTileVisible(gridPos.gx, gridPos.gy)) {
      return null;
    }
    const farmBySoil = pickFarmAtWheatGrid(gridPos.gx, gridPos.gy, curSnap);
    if (farmBySoil) {
      return farmBySoil;
    }
    const stalkBaseGrid = screenToGrid(sx, sy + 4.5 * cam.zoom, cam, size.width, size.height);
    return pickFarmAtWheatGrid(stalkBaseGrid.gx, stalkBaseGrid.gy, curSnap);
  };

  const selectEntitiesInBox = (
    box: { x1: number; y1: number; x2: number; y2: number },
    additive: boolean,
  ) => {
    const minX = Math.min(box.x1, box.x2);
    const maxX = Math.max(box.x1, box.x2);
    const minY = Math.min(box.y1, box.y2);
    const maxY = Math.max(box.y1, box.y2);
    const cam = cameraRef.current;

    const matchedUnits: string[] = [];
    const matchedBuildings: string[] = [];

    const curSnap = liveSnapshotRef?.current ?? snapshot;
    for (const ent of Object.values(curSnap.entities)) {
      if (ent.ownerUid !== currentUid) continue;
      if (ent.entityType === 'unit' && ent.dropoffInsideBuildingId) continue;
      const pos = gridToScreen(ent.x, ent.y, cam, size.width, size.height);
      const cy = pos.sy - 7 * cam.zoom;
      if (pos.sx >= minX && pos.sx <= maxX && cy >= minY && cy <= maxY) {
        if (ent.entityType === 'unit') {
          matchedUnits.push(ent.id);
        } else {
          matchedBuildings.push(ent.id);
        }
      }
    }

    // Classic RTS marquee priority: select all owned units inside box; fallback to buildings if no units
    const chosen = matchedUnits.length > 0 ? matchedUnits : matchedBuildings;
    onSelectEntities(chosen, additive);
  };

  const getLocalCoordsFromClient = (clientX: number, clientY: number) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return { sx: 0, sy: 0 };
    return {
      sx: clientX - rect.left,
      sy: clientY - rect.top,
    };
  };

  const resolveTileAction = (
    clientX: number,
    clientY: number,
    action: 'left' | 'right',
    shiftKey = false,
  ) => {
    const { sx, sy } = getLocalCoordsFromClient(clientX, clientY);
    const { gx, gy } = screenToGrid(
      sx,
      sy,
      cameraRef.current,
      size.width,
      size.height,
    );
    const rx = Math.round(gx);
    const ry = Math.round(gy);
    if (rx < 0 || ry < 0 || rx >= snapshot.mapWidth || ry >= snapshot.mapHeight) {
      return;
    }
    setHoverTile({ x: rx, y: ry });
    const clickedEntity = pickEntityAtScreen(sx, sy);
    if (action === 'right') {
      onTileRightClick(rx, ry, clickedEntity);
    } else {
      onTileLeftClick(rx, ry, clickedEntity, shiftKey);
    }
  };

  /**
   * Zooms smoothly around any screen pivot point (mouse cursor, pinch midpoint, or viewport center)
   * so the exact world tile beneath the pivot stays stationary on screen.
   */
  const zoomAtPoint = (nextZoomRaw: number, pivotX: number, pivotY: number) => {
    const prevCam = cameraRef.current;
    const clampedZoom = Math.max(minZoom, Math.min(maxZoom, nextZoomRaw));
    if (Math.abs(clampedZoom - prevCam.zoom) < 1e-5) return;
    const { gx, gy } = screenToGrid(pivotX, pivotY, prevCam, size.width, size.height);
    const { sx: sx0, sy: sy0 } = gridToScreen(
      gx,
      gy,
      { offsetX: 0, offsetY: 0, zoom: clampedZoom },
      size.width,
      size.height,
    );
    cameraRef.current = {
      zoom: clampedZoom,
      offsetX: pivotX - sx0,
      offsetY: pivotY - sy0,
    };
    emitCameraChange();
  };

  const panCameraToGrid = (gx: number, gy: number) => {
    const cam = cameraRef.current;
    const clampedX = Math.max(0, Math.min(snapshot.mapWidth - 1, gx));
    const clampedY = Math.max(0, Math.min(snapshot.mapHeight - 1, gy));
    const { sx, sy } = gridToScreen(
      clampedX,
      clampedY,
      { offsetX: 0, offsetY: 0, zoom: cam.zoom },
      size.width,
      size.height,
    );
    cameraRef.current = {
      ...cam,
      offsetX: size.width / 2 - sx,
      offsetY: size.height / 2 - sy,
    };
    emitCameraChange();
  };

  const handleMinimapSecondaryAction = (clientX: number, clientY: number) => {
    const mm = minimapCanvasRef.current;
    if (!mm) return;
    const rect = mm.getBoundingClientRect();
    const px = ((clientX - rect.left) / Math.max(1, rect.width)) * mm.width;
    const py = ((clientY - rect.top) / Math.max(1, rect.height)) * mm.height;
    const snap = liveSnapshotRef?.current ?? snapshot;
    const mapW = snap.mapWidth;
    const mapH = snap.mapHeight;
    const pad = Math.max(6, Math.round(Math.min(mm.width, mm.height) * 0.045));
    const halfW = (mm.width - pad * 2) / (mapW + mapH);
    const halfH = (mm.height - pad * 2) / (mapW + mapH);
    const rx = px - mm.width * 0.5;
    const ry = py - pad;
    const rawGx = (rx / halfW + ry / halfH) * 0.5;
    const rawGy = (ry / halfH - rx / halfW) * 0.5;
    // Ignore clicks outside the isometric map diamond border
    if (rawGx < -0.5 || rawGx > mapW - 0.5 || rawGy < -0.5 || rawGy > mapH - 0.5) {
      return;
    }
    const gx = Math.max(0, Math.min(mapW - 1, Math.round(rawGx)));
    const gy = Math.max(0, Math.min(mapH - 1, Math.round(rawGy)));

    const hasOwnedUnitSelected = Array.from(selectedIds).some((id) => {
      const ent = snap.entities[id];
      return ent && ent.ownerUid === currentUid && ent.entityType === 'unit';
    });

    if (!editorMode && (hasOwnedUnitSelected || Boolean(pendingRallyBuildingId))) {
      // Dispatches unit move/patrol/rally command directly to target (including unexplored black fog) without moving camera
      onTileRightClick(gx, gy, null);
      minimapPingRef.current = { gx, gy, createdAt: performance.now() };
    } else {
      // No unit selected: jump camera directly to the clicked minimap location
      panCameraToGrid(rawGx, rawGy);
    }
  };

  const clearMinimapTouchTimer = () => {
    const t = minimapTouchRef.current;
    if (t && t.timer !== null) {
      window.clearTimeout(t.timer);
      t.timer = null;
    }
  };

  // Mouse handlers (PC: Left-drag = Marquee Box Selection; Right/Middle-drag = Map Pan; Right-click = Action)
  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (Date.now() - lastTouchEndTimeRef.current < 550) return;
    const { sx, sy } = getLocalCoordsFromClient(e.clientX, e.clientY);

    if (e.button === 0) {
      const canBoxSelect =
        !editorMode &&
        !pendingBuildModuleId &&
        !pendingRoadAction &&
        !bridgePlacement?.active &&
        !pendingRallyBuildingId &&
        !pendingPatrolMode;
      mouseRef.current = {
        kind: canBoxSelect ? 'box' : 'pan_left',
        moved: false,
        startClientX: e.clientX,
        startClientY: e.clientY,
        startLocalX: sx,
        startLocalY: sy,
        origOffsetX: cameraRef.current.offsetX,
        origOffsetY: cameraRef.current.offsetY,
        suppressNextContextMenu: false,
      };
    } else if (e.button === 1) {
      e.preventDefault();
      mouseRef.current = {
        kind: 'pan_mid',
        moved: false,
        startClientX: e.clientX,
        startClientY: e.clientY,
        startLocalX: sx,
        startLocalY: sy,
        origOffsetX: cameraRef.current.offsetX,
        origOffsetY: cameraRef.current.offsetY,
        suppressNextContextMenu: false,
      };
    } else if (e.button === 2) {
      mouseRef.current = {
        kind: 'pan_right',
        moved: false,
        startClientX: e.clientX,
        startClientY: e.clientY,
        startLocalX: sx,
        startLocalY: sy,
        origOffsetX: cameraRef.current.offsetX,
        origOffsetY: cameraRef.current.offsetY,
        suppressNextContextMenu: false,
      };
    }
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const { sx, sy } = getLocalCoordsFromClient(e.clientX, e.clientY);
    const m = mouseRef.current;

    if (m.kind !== 'none') {
      const dx = e.clientX - m.startClientX;
      const dy = e.clientY - m.startClientY;
      if (Math.hypot(dx, dy) > 8) {
        m.moved = true;
        if (m.kind === 'box') {
          selectionBoxRef.current = {
            x1: m.startLocalX,
            y1: m.startLocalY,
            x2: sx,
            y2: sy,
          };
        } else {
          cameraRef.current.offsetX = m.origOffsetX + dx;
          cameraRef.current.offsetY = m.origOffsetY + dy;
          if (m.kind === 'pan_right') {
            m.suppressNextContextMenu = true;
          }
        }
      }
    }

    const curSnap = liveSnapshotRef?.current ?? snapshot;
    const { gx, gy } = screenToGrid(
      sx,
      sy,
      cameraRef.current,
      size.width,
      size.height,
    );
    const rx = Math.round(gx);
    const ry = Math.round(gy);
    if (rx >= 0 && ry >= 0 && rx < curSnap.mapWidth && ry < curSnap.mapHeight) {
      updateHoverTileFast({ x: rx, y: ry });
    } else {
      updateHoverTileFast(null);
    }
  };

  const handleMouseUp = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (Date.now() - lastTouchEndTimeRef.current < 550) {
      mouseRef.current.kind = 'none';
      mouseRef.current.moved = false;
      selectionBoxRef.current = null;
      return;
    }
    const m = mouseRef.current;
    const prevKind = m.kind;
    const wasMoved = m.moved;
    const box = selectionBoxRef.current;

    mouseRef.current.kind = 'none';
    mouseRef.current.moved = false;
    selectionBoxRef.current = null;

    if (e.button === 0) {
      if (prevKind === 'pan_left' && wasMoved) {
        emitCameraChange(true);
      }
      if (prevKind === 'box' && wasMoved && box) {
        selectEntitiesInBox(box, e.shiftKey);
        return;
      }
      if (!wasMoved) {
        resolveTileAction(e.clientX, e.clientY, 'left', e.shiftKey);
      }
    } else if (e.button === 2 && prevKind === 'pan_right') {
      if (wasMoved) {
        emitCameraChange(true);
      } else {
        mouseRef.current.suppressNextContextMenu = true;
        resolveTileAction(e.clientX, e.clientY, 'right', false);
      }
    } else if (e.button === 1 && prevKind === 'pan_mid' && wasMoved) {
      emitCameraChange(true);
    }
  };

  const handleContextMenu = (e: React.MouseEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    if (mouseRef.current.suppressNextContextMenu) {
      mouseRef.current.suppressNextContextMenu = false;
      return;
    }
    clearLongPressTimer();
    if (touchStateRef.current.mode !== 'none') {
      lastTouchEndTimeRef.current = Date.now();
      if (touchStateRef.current.longPressFired) {
        return;
      }
      touchStateRef.current.longPressFired = true;
      selectionBoxRef.current = null;
    }
    resolveTileAction(e.clientX, e.clientY, 'right', false);
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    const { sx, sy } = getLocalCoordsFromClient(e.clientX, e.clientY);
    const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
    zoomAtPoint(cameraRef.current.zoom * factor, sx, sy);
  };

  // Touch handlers (Mobile / Tablet / Foldable: toggle between Pan, Box Select, and Order + Long-Press Empty Terrain Box Select + Pinch Zoom)
  const clearLongPressTimer = () => {
    if (touchStateRef.current.longPressTimer !== null) {
      window.clearTimeout(touchStateRef.current.longPressTimer);
      touchStateRef.current.longPressTimer = null;
    }
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLCanvasElement>) => {
    lastTouchEndTimeRef.current = Date.now();
    clearLongPressTimer();
    if (e.touches.length === 2) {
      selectionBoxRef.current = null;
      const t0 = e.touches[0];
      const t1 = e.touches[1];
      const dist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
      const mid = getLocalCoordsFromClient(
        (t0.clientX + t1.clientX) * 0.5,
        (t0.clientY + t1.clientY) * 0.5,
      );
      const anchor = screenToGrid(mid.sx, mid.sy, cameraRef.current, size.width, size.height);
      touchStateRef.current = {
        ...touchStateRef.current,
        mode: 'pinch',
        moved: true,
        longPressFired: false,
        pinchStartDist: Math.max(1, dist),
        pinchStartZoom: cameraRef.current.zoom,
        pinchAnchorGx: anchor.gx,
        pinchAnchorGy: anchor.gy,
      };
      return;
    }

    if (e.touches.length === 1) {
      const t = e.touches[0];
      const { sx, sy } = getLocalCoordsFromClient(t.clientX, t.clientY);
      const canBoxSelect =
        !editorMode &&
        !pendingBuildModuleId &&
        !pendingRoadAction &&
        !bridgePlacement?.active &&
        !pendingRallyBuildingId &&
        !pendingPatrolMode;
      touchStateRef.current = {
        ...touchStateRef.current,
        mode: 'pan',
        moved: false,
        longPressFired: false,
        startX: t.clientX,
        startY: t.clientY,
        startLocalX: sx,
        startLocalY: sy,
        origOffsetX: cameraRef.current.offsetX,
        origOffsetY: cameraRef.current.offsetY,
      };

      // Long-press on empty terrain activates marquee box selection starting from that exact point.
      // Long-press directly on an entity while units are selected fires contextual right-click action.
      if (canBoxSelect) {
        const cx = t.clientX;
        const cy = t.clientY;
        const touchedEntity = pickEntityAtScreen(sx, sy);
        touchStateRef.current.longPressTimer = window.setTimeout(() => {
          if (
            (touchStateRef.current.mode === 'pan' ||
              touchStateRef.current.mode === 'box') &&
            !touchStateRef.current.moved
          ) {
            if (!touchedEntity) {
              touchStateRef.current.mode = 'box';
              touchStateRef.current.longPressFired = false;
              selectionBoxRef.current = {
                x1: sx,
                y1: sy,
                x2: sx,
                y2: sy,
              };
            } else if (hasSelectedOrderTarget) {
              touchStateRef.current.longPressFired = true;
              selectionBoxRef.current = null;
              resolveTileAction(cx, cy, 'right', false);
            }
          }
        }, 360);
      }
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLCanvasElement>) => {
    if (e.touches.length === 2 && touchStateRef.current.mode === 'pinch') {
      const t0 = e.touches[0];
      const t1 = e.touches[1];
      const dist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
      const scale = dist / touchStateRef.current.pinchStartDist;
      const nextZoom = Math.max(
        minZoom,
        Math.min(maxZoom, touchStateRef.current.pinchStartZoom * scale),
      );
      const mid = getLocalCoordsFromClient(
        (t0.clientX + t1.clientX) * 0.5,
        (t0.clientY + t1.clientY) * 0.5,
      );
      const { sx: sx0, sy: sy0 } = gridToScreen(
        touchStateRef.current.pinchAnchorGx,
        touchStateRef.current.pinchAnchorGy,
        { offsetX: 0, offsetY: 0, zoom: nextZoom },
        size.width,
        size.height,
      );
      cameraRef.current = {
        zoom: nextZoom,
        offsetX: mid.sx - sx0,
        offsetY: mid.sy - sy0,
      };
      return;
    }

    if (e.touches.length === 1) {
      const t = e.touches[0];
      const dx = t.clientX - touchStateRef.current.startX;
      const dy = t.clientY - touchStateRef.current.startY;
      if (Math.hypot(dx, dy) > 8) {
        clearLongPressTimer();
        touchStateRef.current.moved = true;
        if (touchStateRef.current.mode === 'box') {
          const { sx, sy } = getLocalCoordsFromClient(t.clientX, t.clientY);
          selectionBoxRef.current = {
            x1: touchStateRef.current.startLocalX,
            y1: touchStateRef.current.startLocalY,
            x2: sx,
            y2: sy,
          };
        } else if (touchStateRef.current.mode === 'pan') {
          cameraRef.current.offsetX = touchStateRef.current.origOffsetX + dx;
          cameraRef.current.offsetY = touchStateRef.current.origOffsetY + dy;
        }
      }
    }
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLCanvasElement>) => {
    lastTouchEndTimeRef.current = Date.now();
    clearLongPressTimer();
    const state = touchStateRef.current;
    const box = selectionBoxRef.current;
    selectionBoxRef.current = null;

    if (state.mode === 'box' && !state.longPressFired) {
      if (
        box &&
        (state.moved || Math.hypot(box.x2 - box.x1, box.y2 - box.y1) > 4)
      ) {
        selectEntitiesInBox(box, false);
      } else if (hasSelectedOrderTarget && e.changedTouches.length > 0) {
        const t = e.changedTouches[0];
        resolveTileAction(t.clientX, t.clientY, 'right', false);
      }
    } else if (
      state.mode === 'pan' &&
      !state.moved &&
      !state.longPressFired &&
      e.changedTouches.length > 0
    ) {
      const t = e.changedTouches[0];
      resolveTileAction(t.clientX, t.clientY, 'left', false);
    }

    if (state.mode === 'pinch' || (state.mode === 'pan' && state.moved)) {
      emitCameraChange(true);
    }
    if (e.touches.length === 0) {
      touchStateRef.current.mode = 'none';
      touchStateRef.current.moved = false;
      touchStateRef.current.longPressFired = false;
    }
  };

  return (
    <div ref={containerRef} className="relative w-full h-full overflow-hidden select-none">
      {/* Layer 1 (Bottom GPU WebGL2): Hardware-accelerated backdrop & VRAM terrain chunks */}
      <canvas
        ref={glTerrainCanvasRef}
        style={{ width: size.width, height: size.height }}
        className="pointer-events-none absolute inset-0 block"
      />
      {/* Layer 2 (Middle Interactive 2D): Y-sorted entities, cached props, bridges, selection rings, previews */}
      <canvas
        ref={canvasRef}
        style={{ width: size.width, height: size.height }}
        className={`relative block touch-none ${
          pendingBuildModuleId ||
          pendingRoadAction ||
          bridgePlacement?.active ||
          pendingRallyBuildingId ||
          pendingPatrolMode ||
          editorMode
            ? 'cursor-crosshair'
            : 'cursor-default'
        }`}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={() => {
          mouseRef.current.kind = 'none';
          selectionBoxRef.current = null;
          updateHoverTileFast(null, true);
        }}
        onContextMenu={handleContextMenu}
        onWheel={handleWheel}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={() => {
          clearLongPressTimer();
          selectionBoxRef.current = null;
        }}
      />
      {/* Layer 3 (Top GPU WebGL2): Hardware GLSL 9-tap Gaussian pure-black Fog of War */}
      <canvas
        ref={glFogCanvasRef}
        style={{ width: size.width, height: size.height }}
        className="pointer-events-none absolute inset-0 block"
      />
      {/* Marquee drag-selection box rendered above WebGL2 fog with zero React re-renders */}
      <div
        ref={marqueeDivRef}
        style={{ display: 'none' }}
        className="pointer-events-none absolute border border-[#F0C952] bg-[#DAAF3A]/15"
      />

      {/* Pending build placement banner is unified into the floating confirmation bar in App.tsx */}
      {pendingRoadAction && !pendingBuildModuleId && !pendingRallyBuildingId && !editorMode && (
        <div
          className={`pointer-events-none absolute top-14 sm:top-2.5 left-1/2 -translate-x-1/2 bg-[#24201B]/95 border px-3.5 py-1.5 rounded text-xs font-semibold whitespace-nowrap z-10 max-w-[92vw] truncate ${
            pendingRoadAction === 'delete'
              ? 'border-[#EF4444] text-[#FCA5A5]'
              : 'border-[#C89B3C] text-[#F7DC8C]'
          }`}
        >
          {pendingRoadAction === 'delete'
            ? 'შეეხე მოთამაშის გაყვანილ გზას წასაშლელად (საწყისი გზა დაცულია)'
            : 'შეეხე რუკას გზის დასაგებად ან გასაუმჯობესებლად (მარჯვენა კლიკით გაუქმება)'}
        </div>
      )}
      {bridgePlacement?.active && !pendingBuildModuleId && !pendingRoadAction && !editorMode && (
        <div className="pointer-events-none absolute top-14 sm:top-2.5 left-1/2 -translate-x-1/2 bg-[#24201B]/95 border border-[#4ADE80]/80 px-3.5 py-1.5 rounded text-xs font-semibold text-[#D9F99D] whitespace-nowrap z-10 max-w-[92vw] truncate">
          {!bridgePlacement.bankA
            ? 'ხიდის აშენება — დააჭირე მდინარის პირველ მშრალ ნაპირზე (მარჯვენა კლიკით გაუქმება)'
            : !bridgePlacement.bankB
              ? 'მიიყვანე კურსორი მოპირდაპირე ნაპირამდე — მწვანე ბლუპრინტზე დააჭირე დასაფიქსირებლად'
              : 'ხიდის ბლუპრინტი დაფიქსირდა — დაადასტურე ან უარყავი ქვედა პანელში'}
        </div>
      )}
      {pendingRallyBuildingId && !pendingBuildModuleId && !editorMode && (
        <div className="pointer-events-none absolute top-14 sm:top-2.5 left-1/2 -translate-x-1/2 bg-[#24201B]/95 border border-[#F2C94C] px-3.5 py-1.5 rounded text-xs font-semibold text-[#F7DC8C] whitespace-nowrap z-10">
          შეეხე რუკას „შეკრების ადგილის“ დროშის დასაყენებლად
        </div>
      )}
      {pendingPatrolMode && !pendingRallyBuildingId && !pendingBuildModuleId && !editorMode && (
        <div className="pointer-events-none absolute top-14 sm:top-2.5 left-1/2 -translate-x-1/2 bg-[#24201B]/95 border border-[#60A5FA] px-3.5 py-1.5 rounded text-xs font-semibold text-[#93C5FD] whitespace-nowrap z-10">
          შეეხე რუკას პატრულირების მეორე წერტილის დასანიშნად
        </div>
      )}

      {/* Compact coordinate, terrain & depletable reserve readout in bottom-left */}
      {hoverTile && (() => {
        const activeFog = !editorMode && !snapshot.activeRaid ? fogOfWarRef.current : null;
        const fogState = activeFog ? activeFog.getTileState(hoverTile.x, hoverTile.y) : 2;
        if (fogState === 0) {
          return (
            <div className="pointer-events-none absolute bottom-2 left-2.5 bg-[#24201B]/90 border border-[#DAC8A8]/20 px-2.5 py-1 rounded text-[11px] text-[#F2E9D8] flex items-center gap-2">
              <span className="font-numeric tabular-nums text-[#C89B3C]">
                {hoverTile.x}, {hoverTile.y}
              </span>
              <span className="text-[#DAC8A8]/40">·</span>
              <span className="text-[#CBD5E1]">დაუზვერავი ტერიტორია</span>
            </div>
          );
        }
        const mapSeed = snapshot.mapSeed ?? snapshot.parameters.mapGeneration?.seed ?? 1011;
        const effectiveOverrides = activeFog
          ? activeFog.rememberedTerrainOverrides
          : snapshot.terrainOverrides;
        const effectiveReserves = activeFog
          ? activeFog.rememberedTileReserves
          : snapshot.tileReserves;
        const terrain = getEffectiveTerrainAt(
          hoverTile.x,
          hoverTile.y,
          snapshot.mapWidth,
          snapshot.mapHeight,
          effectiveOverrides,
          mapSeed,
          snapshot.parameters.mapGeneration,
          snapshot.regionId,
          snapshot.sectorId,
        );
        const tInfo = snapshot.parameters.terrain[terrain];
        const remReserve = isDepletableTerrain(terrain)
          ? Math.round(
              getRemainingTileReserve(
                hoverTile.x,
                hoverTile.y,
                terrain,
                effectiveReserves,
                mapSeed,
                snapshot.parameters,
              ),
            )
          : null;
        const prebuiltRoad =
          isRoadTerrain(terrain) &&
          isPreBuiltRoadTile(
            hoverTile.x,
            hoverTile.y,
            snapshot.mapWidth,
            snapshot.mapHeight,
            mapSeed,
            snapshot.parameters.mapGeneration,
            snapshot.regionId,
            snapshot.sectorId,
          );
        const activeRoadBuild =
          fogState === 2
            ? snapshot.roadBuilds?.find(
                (rb) => rb.gridX === hoverTile.x && rb.gridY === hoverTile.y,
              )
            : undefined;
        return (
          <div className="pointer-events-none absolute bottom-2 left-2.5 bg-[#24201B]/90 border border-[#DAC8A8]/20 px-2.5 py-1 rounded text-[11px] text-[#F2E9D8] flex items-center gap-2">
            <span className="font-numeric tabular-nums text-[#C89B3C]">
              {hoverTile.x}, {hoverTile.y}
            </span>
            <span className="text-[#DAC8A8]/40">·</span>
            <span>{tInfo?.name ?? terrain}</span>
            {isRiverTerrain(terrain) && (
              <>
                <span className="text-[#DAC8A8]/40">·</span>
                <span className="text-[#93C5FD]">გადაუვალია ხიდის გარეშე</span>
              </>
            )}
            {isMountainTerrain(terrain) && (
              <>
                <span className="text-[#DAC8A8]/40">·</span>
                <span className="text-[#E7E0D2]">გაუვალია</span>
              </>
            )}
            {terrain === 'forest' &&
              isTerrainImpassable(terrain, snapshot.parameters) && (
                <>
                  <span className="text-[#DAC8A8]/40">·</span>
                  <span className="text-[#86EFAC]">გაუვალია · ჭრა კიდიდან</span>
                </>
              )}
            {(isRoadTerrain(terrain) || isBridgeTerrain(terrain)) && tInfo && (
              <>
                <span className="text-[#DAC8A8]/40">·</span>
                <span className="font-numeric tabular-nums text-[#86EFAC]">
                  +{tInfo.speedModifierPercent}% სიჩქარე
                </span>
              </>
            )}
            {prebuiltRoad && (
              <>
                <span className="text-[#DAC8A8]/40">·</span>
                <span className="text-[#B8AA92]">საწყისი გზა</span>
              </>
            )}
            {activeRoadBuild && (
              <>
                <span className="text-[#DAC8A8]/40">·</span>
                <span className="font-numeric tabular-nums text-[#F2C94C]">
                  გზა შენდება:{' '}
                  {Math.min(
                    100,
                    Math.max(0, Math.round(activeRoadBuild.progress * 100)),
                  )}
                  %
                </span>
              </>
            )}
            {remReserve !== null && (
              <>
                <span className="text-[#DAC8A8]/40">·</span>
                <span className="font-numeric tabular-nums text-[#E5D3A6]">
                  მარაგი: {remReserve}
                </span>
              </>
            )}
          </div>
        );
      })()}



      {/* Interactive Minimap — Left-click/tap: resize (1x->2x->4x); Right-click/long-press: send units (or pan camera if no unit selected) */}
      <div className="absolute bottom-2 lg:bottom-9 right-2.5 z-10 bg-[#1B1713]/92 border border-[#DAC8A8]/25 rounded p-1 shadow-lg">
        <canvas
          ref={minimapCanvasRef}
          width={mmWidth}
          height={mmHeight}
          className={`${mmCssClass} block cursor-pointer rounded-sm select-none touch-none`}
          title="მინირუკა — მარცხენა კლიკი / შეხება: ზომის შეცვლა (1x→2x→4x) · მარჯვენა კლიკი / ხანგრძლივი დაჭერა: იუნიტების გაგზავნა (ან კამერის გადატანა თუ იუნიტი არაა მონიშნული)"
          onMouseDown={(e) => {
            e.stopPropagation();
            if (Date.now() - lastTouchEndTimeRef.current < 550) return;
            if (e.button === 2) {
              e.preventDefault();
              handleMinimapSecondaryAction(e.clientX, e.clientY);
              return;
            }
            if (e.button === 0) {
              minimapClickStartRef.current = { x: e.clientX, y: e.clientY };
            }
          }}
          onMouseUp={(e) => {
            e.stopPropagation();
            if (Date.now() - lastTouchEndTimeRef.current < 550) return;
            const start = minimapClickStartRef.current;
            minimapClickStartRef.current = null;
            if (start && e.button === 0 && Math.hypot(e.clientX - start.x, e.clientY - start.y) < 8) {
              cycleMinimapSize();
            }
          }}
          onMouseLeave={() => {
            minimapClickStartRef.current = null;
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
          onTouchStart={(e) => {
            e.stopPropagation();
            clearMinimapTouchTimer();
            const touch = e.touches[0];
            if (!touch) return;
            const startX = touch.clientX;
            const startY = touch.clientY;
            const state = {
              startX,
              startY,
              timer: window.setTimeout(() => {
                if (!minimapTouchRef.current || minimapTouchRef.current.moved) return;
                minimapTouchRef.current.longPressFired = true;
                minimapTouchRef.current.timer = null;
                try {
                  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
                    navigator.vibrate(18);
                  }
                } catch {}
                handleMinimapSecondaryAction(startX, startY);
              }, 340),
              longPressFired: false,
              moved: false,
            };
            minimapTouchRef.current = state;
          }}
          onTouchMove={(e) => {
            e.stopPropagation();
            const touch = e.touches[0];
            const state = minimapTouchRef.current;
            if (!touch || !state) return;
            if (Math.hypot(touch.clientX - state.startX, touch.clientY - state.startY) > 12) {
              state.moved = true;
              clearMinimapTouchTimer();
            }
          }}
          onTouchEnd={(e) => {
            e.stopPropagation();
            e.preventDefault();
            lastTouchEndTimeRef.current = Date.now();
            const state = minimapTouchRef.current;
            clearMinimapTouchTimer();
            minimapTouchRef.current = null;
            if (state && !state.longPressFired && !state.moved) {
              cycleMinimapSize();
            }
          }}
          onTouchCancel={(e) => {
            e.stopPropagation();
            clearMinimapTouchTimer();
            minimapTouchRef.current = null;
          }}
        />
      </div>

      {/* Desktop RTS control hint in bottom-right */}
      <div className="hidden lg:block pointer-events-none absolute bottom-2 right-2.5 bg-[#24201B]/85 border border-[#DAC8A8]/15 px-3 py-1 rounded text-[11px] text-[#B8AA92]">
        {editorMode
          ? 'მარცხენა კლიკი: დამატება/წაშლა · ჩათრევა: რუკის მოძრაობა · გორგოლაჭი: ზუმი მაუსზე'
          : 'მარცხენა ჩათრევა: ჩარჩოთი მონიშვნა · მარჯვენა კლიკი: მოქმედება · გორგოლაჭი: ზუმი მაუსზე'}
      </div>
    </div>
  );
};

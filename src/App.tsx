import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Anchor, ArrowUpCircle, Check, Lock, RotateCw, Route, Trash2, Wrench, X } from 'lucide-react';
import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithCredential,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  auth,
  db,
  googleProvider,
  isAdminUser,
} from './firebase/client.ts';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import {
  claimOrUpdateGlobalSectorInFirestore,
  claimVillagePlotInFirestore,
  createAllianceInFirestore,
  deleteEstateFromBrowser,
  deleteLocalCameraForSector,
  deletePermanentElementFromFirestore,
  ensureWorldMapExists,
  joinAllianceInFirestore,
  leaveAllianceInFirestore,
  loadAllAlliancesFromFirestore,
  loadAllGlobalSectorsFromFirestore,
  loadEstateBackupFromFirestore,
  loadEstateFromBrowser,
  loadEstateFromFirestore,
  loadEstateFromLocalDisk,
  loadLiveGameConfigFromFirestore,
  loadLocalCameraForSector,
  loadLocalLiveGameConfig,
  loadLocalUserProfile,
  loadMyClaimedSectorId,
  loadOccupiedVillagesFromFirestore,
  loadPermanentWorldFromFirestore,
  pickRandomAvailableVillageAndPlot,
  purgeLegacyEnemyElementsFromFirestore,
  releasePlayerOldLocationsInFirestore,
  sanitizeSavedCamera,
  saveEstateToBrowser,
  saveEstateToFirestore,
  saveLiveGameConfigToFirestore,
  saveLocalCameraForSector,
  saveMyClaimedSectorId,
  savePermanentElementToFirestore,
  setUserHomeSectorInFirestore,
  syncUserProfile,
  updateAllianceKingdomInFirestore,
  updatePlayerIdentityOneTime,
  upgradeVillageGlobalRoadTier,
} from './firebase/worldRepository.ts';
import {
  computeEstateMetrics,
  isLikelyEmptyStarterEstate,
  isSuspiciousEstateCollapse,
  loadEstateVaultBackups,
  loadSectorWatermark,
  rankHealthyEstateCandidates,
  recordEstateBackupInVault,
  wrapEstateAsCandidate,
  type SectorProgressWatermark,
  type VaultBackupEntry,
} from './firebase/estateBackupVault.ts';
import { clearPersistedFogForSector } from './game/fogOfWar.ts';
import type {
  AllianceRecord,
  BridgeGridPoint,
  BridgeMaterial,
  ClientCommand,
  CouncilEvaluationResult,
  EntityInstance,
  ExpeditionRecord,
  ExpeditionSupplyBundle,
  GameParameters,
  GateOrientation,
  GlobalRegionId,
  GlobalSectorDef,
  GlobalSectorRecord,
  PermanentMapElement,
  RoadTier,
  SavedCameraState,
  SavedEstateSnapshot,
  ServerMessage,
  UserProfileDoc,
  VillageRegistryDoc,
  WorkerGender,
  WorldSnapshot,
} from './core/types.ts';
import {
  canAfford,
  checkPrerequisites,
  createEmptyResources,
  formatResourceCost,
  getBuildingFootprint,
  getDefaultParameters,
  getEntityFootprintCells,
  getRoadBuildConfig,
  normalizeExpeditionSupplies,
  resolveDiplomaticRelation,
  sanitizeParameters,
  UNIFIED_MINE_BUILD_ID,
  validateBuildingPlacementShared,
} from './core/parameters.ts';
import { registerAllModules } from './core/modules/registerAllModules.ts';
import {
  getEffectiveTerrainAt,
  isOreDepositTerrain,
  tileKey,
} from './core/map/defaultTerrain.ts';
import {
  computeBridgeBuildTimeSec,
  computeBridgeStoneUpgradeCost,
  computeBridgeWidenCost,
  hasStoneBridgeTech,
  isTileAdjacentToRiver,
  isValidBridgeBankTerrain,
  planBridgeBlueprint,
} from './core/map/bridges.ts';
import {
  type LineBlueprintPlan,
  planMultiSegmentLineBlueprint,
} from './core/map/lineBlueprint.ts';

const WAYPOINT_BADGES = ['ა', 'ბ', 'ც', 'დ', 'ე', 'ვ', 'ზ', 'თ', 'ი', 'კ', 'ლ', 'მ'];

/**
 * Only fortifications & infrastructure require an explicit confirmation step:
 * Roads (linePlacement), Walls (linePlacement), Bridges (bridgePlacement), Gates, and Towers.
 * All regular economic/military/civic buildings place immediately on click/tap.
 */
function requiresBuildConfirmation(
  moduleId: string,
  params: GameParameters,
): boolean {
  const b = params.buildings[moduleId];
  if (!b) return false;
  if (b.isGate) return true;
  if (b.allowAdjacentWall || moduleId === 'palisade' || moduleId === 'stone_wall') return true;
  if (moduleId === 'watchtower' || moduleId.includes('tower')) return true;
  return false;
}
import { pickBridgeAtGrid } from './game/bridgeRenderer.ts';
import {
  DEFAULT_REGION_ID,
  DEFAULT_SECTOR_ID,
  getSectorById,
} from './core/map/georgiaGlobalMap.ts';
import {
  makeVillagePlotId,
  parseVillagePlotId,
  resolveHierarchyContextForSector,
} from './core/map/georgiaHierarchy.ts';
import { tacticalAudio } from './audio/tacticalAudio.ts';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { TitleScreen } from './components/TitleScreen.tsx';
import { TopFloatingHud } from './components/TopFloatingHud.tsx';
import { BottomResourceBar } from './components/BottomResourceBar.tsx';
import { IsometricMapCanvas } from './components/IsometricMapCanvas.tsx';
import { BottomRtsHud } from './components/BottomRtsHud.tsx';
import {
  AdminEditorPanel,
  type EditorSelectionState,
} from './components/AdminEditorPanel.tsx';
import { GeorgiaGlobalMapView } from './components/GeorgiaGlobalMapView.tsx';
import { PlayerIdentityModal } from './components/PlayerIdentityModal.tsx';
import { InstallPromptGate } from './components/InstallPromptGate.tsx';
import { AssetLoaderScreen } from './components/AssetLoaderScreen.tsx';
import { OfflineIndicator } from './components/OfflineIndicator.tsx';
import { AppUpdateBanner } from './components/AppUpdateBanner.tsx';
import {
  StorageManagerModal,
  type ModalTab as SettingsModalTab,
} from './components/StorageManagerModal.tsx';
import { GameMenuModal } from './components/GameMenuModal.tsx';
import { EstateRecoveryModal } from './components/EstateRecoveryModal.tsx';
import { getDesktopBridge, isDesktopApp, loadHardwareSettings } from './desktop/desktopBridge.ts';
import { checkServerBuildVersion } from './game/appUpdater.ts';
import {
  checkAndDownloadAssets,
  clearLocalAssetCache,
  formatBytesHuman,
  getLocalCacheStats,
  loadCachedGameParameters,
  requestPersistentStorage,
  type LocalCacheStats,
  type SyncProgress,
} from './game/assetDownloader.ts';

registerAllModules();

function buildInitialEmptySnapshot(params: GameParameters): WorldSnapshot {
  return {
    tick: 0,
    paused: false,
    speed: 1,
    sectorId: DEFAULT_SECTOR_ID,
    regionId: DEFAULT_REGION_ID,
    estateOwnerUid: null,
    estateOwnerName: null,
    mapSeed: params.mapGeneration?.seed ?? 1011,
    mapWidth: params.general.mapWidth,
    mapHeight: params.general.mapHeight,
    terrainOverrides: {},
    tileReserves: {},
    players: {},
    entities: {},
    recentEffects: [],
    projectiles: [],
    parameters: params,
  };
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [desktopBrowserAuthPending, setDesktopBrowserAuthPending] = useState(false);

  const [screen, setScreen] = useState<'title' | 'global_map' | 'world'>('title');
  const [mode, setMode] = useState<'play' | 'editor'>('play');
  const [syncProgress, setSyncProgress] = useState<SyncProgress | null>(null);
  const [cacheStats, setCacheStats] = useState<LocalCacheStats | null>(null);
  const [syncingAssets, setSyncingAssets] = useState(false);
  const [storageModalOpen, setStorageModalOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsModalTab>('disk');
  const [gameMenuOpen, setGameMenuOpen] = useState(false);

  const refreshCacheStats = useCallback(async () => {
    const stats = await getLocalCacheStats();
    setCacheStats(stats);
    return stats;
  }, []);

  const handleOpenStorageManager = useCallback(
    (tab: SettingsModalTab = 'disk') => {
      setSettingsTab(tab);
      setStorageModalOpen(true);
      void refreshCacheStats();
    },
    [refreshCacheStats],
  );

  const handleRequestPersistentStorage = useCallback(async () => {
    const granted = await requestPersistentStorage();
    await refreshCacheStats();
    return granted;
  }, [refreshCacheStats]);

  const handleClearLocalStorage = useCallback(async () => {
    await clearLocalAssetCache();
    await refreshCacheStats();
  }, [refreshCacheStats]);

  const toastCallbackRef = useRef<
    (text: string, tone?: 'info' | 'error') => void
  >(() => {});

  const runAssetSync = useCallback(async (userTriggered = false) => {
    setSyncingAssets(true);
    try {
      if (userTriggered) {
        void checkServerBuildVersion(true);
      }
      const finalState = await checkAndDownloadAssets((prog) => {
        setSyncProgress(prog);
      });

      await refreshCacheStats();

      const cachedParams = await loadCachedGameParameters<GameParameters>();
      if (cachedParams) {
        const sanitized = sanitizeParameters(cachedParams);
        setSnapshot((prev) => {
          const next = prev.tick === 0 ? { ...prev, parameters: sanitized } : prev;
          snapshotRef.current = next;
          return next;
        });
      }

      if (finalState.isComplete && !finalState.hasError) {
        if (userTriggered) {
          if (finalState.wasUpToDate) {
            toastCallbackRef.current('ყველა რესურსი უახლესია — ჩამოსატვირთი არაფერია.');
          } else if (finalState.isDeltaUpdate) {
            toastCallbackRef.current(
              `განახლდა ${finalState.deltaTotalFiles ?? 0} ფაილი (${formatBytesHuman(finalState.deltaTotalBytes ?? 0)})`,
            );
          }
        }
        const delayMs = finalState.wasUpToDate ? 120 : 380;
        window.setTimeout(() => setSyncProgress(null), delayMs);
      }
    } catch (err) {
      console.error('Asset sync error:', err);
      setSyncProgress(null);
    } finally {
      setSyncingAssets(false);
    }
  }, [refreshCacheStats]);

  useEffect(() => {
    void runAssetSync(false);
  }, [runAssetSync]);

  const [snapshot, setSnapshot] = useState<WorldSnapshot>(() =>
    buildInitialEmptySnapshot(getDefaultParameters()),
  );
  const [permanentElements, setPermanentElements] = useState<
    PermanentMapElement[]
  >([]);

  // Player Profile, Alliances, Global Georgia Atlas & 100-Slot Villages State
  const [userProfile, setUserProfile] = useState<UserProfileDoc | null>(null);
  const [alliances, setAlliances] = useState<AllianceRecord[]>([]);
  const [villageRegistries, setVillageRegistries] = useState<
    Record<string, VillageRegistryDoc>
  >({});
  const [identityModalOpen, setIdentityModalOpen] = useState(false);
  const [identityBusy, setIdentityBusy] = useState(false);
  const [identityError, setIdentityError] = useState<string | null>(null);

  const [mySectorId, setMySectorId] = useState<string | null>(null);
  const [activeSectorId, setActiveSectorId] = useState<string>(DEFAULT_SECTOR_ID);
  const activeSectorIdRef = useRef(activeSectorId);
  activeSectorIdRef.current = activeSectorId;
  const [globalSectors, setGlobalSectors] = useState<
    Record<string, GlobalSectorRecord>
  >({});
  const [isRaiding, setIsRaiding] = useState(false);
  const isRaidingRef = useRef(isRaiding);
  isRaidingRef.current = isRaiding;
  const [activeExpeditions, setActiveExpeditions] = useState<ExpeditionRecord[]>([]);
  const [syncedHomeUnitCounts, setSyncedHomeUnitCounts] = useState<Record<string, number>>({});
  const [syncedHomeResources, setSyncedHomeResources] = useState<ExpeditionSupplyBundle>(() =>
    createEmptyResources(),
  );
  const [raidAlert, setRaidAlert] = useState<{
    sectorId: string;
    attackerName: string;
  } | null>(null);
  const [savingEstate, setSavingEstate] = useState(false);
  const [globalMapBusy, setGlobalMapBusy] = useState(false);
  const [saveGuardBlocked, setSaveGuardBlocked] = useState(false);
  const [menuBackups, setMenuBackups] = useState<VaultBackupEntry[]>([]);
  const [loadingBackups, setLoadingBackups] = useState(false);
  const [restoringBackup, setRestoringBackup] = useState(false);
  const [recoveryModalState, setRecoveryModalState] = useState<{
    open: boolean;
    sectorId: string;
    sectorName: string;
    reasonMessage: string;
  } | null>(null);
  const [fogResetSeq, setFogResetSeq] = useState(0);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [pendingBuildModuleId, setPendingBuildModuleId] = useState<string | null>(
    null,
  );
  const [pendingBuildTile, setPendingBuildTile] = useState<{
    x: number;
    y: number;
  } | null>(null);
  const [pendingGateOrientation, setPendingGateOrientation] = useState<
    GateOrientation | 'auto'
  >('auto');
  const [pendingRoadAction, setPendingRoadAction] = useState<
    'build_or_upgrade' | 'delete' | null
  >(null);
  const [bridgePlacement, setBridgePlacement] = useState<{
    active: boolean;
    bankA: BridgeGridPoint | null;
    bankB: BridgeGridPoint | null;
    material: BridgeMaterial;
  }>({
    active: false,
    bankA: null,
    bankB: null,
    material: 'wood',
  });
  const [linePlacement, setLinePlacement] = useState<{
    active: boolean;
    mode: 'road' | 'wall';
    targetId: string;
    waypoints: Array<{ x: number; y: number }>;
  }>({
    active: false,
    mode: 'road',
    targetId: 'road_dirt',
    waypoints: [],
  });
  const [lineBlueprintPlan, setLineBlueprintPlan] = useState<LineBlueprintPlan | null>(
    null,
  );
  const [selectedBridgeId, setSelectedBridgeId] = useState<string | null>(null);
  const [confirmDemolishBridgeId, setConfirmDemolishBridgeId] = useState<string | null>(null);
  const [pendingRallyBuildingId, setPendingRallyBuildingId] = useState<
    string | null
  >(null);
  const [pendingPatrolMode, setPendingPatrolMode] = useState(false);
  const [focusTarget, setFocusTarget] = useState<{
    x: number;
    y: number;
    zoom?: number;
    seq: number;
  } | null>(null);

  const [editorState, setEditorState] = useState<EditorSelectionState>({
    tool: 'place_entity',
    moduleId: 'swordsman',
    entityType: 'unit',
    faction: 'enemy',
    gender: 'male',
    terrain: 'forest',
  });

  const [savingBusy, setSavingBusy] = useState(false);
  const [mobilePanelOpen, setMobilePanelOpen] = useState(false);
  const [mapEditorEnabled, setMapEditorEnabled] = useState(false);
  const [toast, setToast] = useState<{
    text: string;
    tone: 'info' | 'error';
  } | null>(null);

  const [councilLoading, setCouncilLoading] = useState(false);
  const [councilError, setCouncilError] = useState<string | null>(null);
  const [councilResult, setCouncilResult] =
    useState<CouncilEvaluationResult | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const centeredOnceRef = useRef(false);
  const restoredCameraSectorRef = useRef<string | null>(null);
  const pendingRestoreCamBySectorRef = useRef<Map<string, SavedCameraState>>(
    new Map(),
  );
  const liveCameraRef = useRef<SavedCameraState | null>(null);
  const lastLocalCamSaveMsRef = useRef<number>(0);
  const lastProgressedCloudSigRef = useRef<string>('');
  const pendingFreshClaimCloudSyncRef = useRef<string | null>(null);
  const snapshotRef = useRef<WorldSnapshot>(snapshot);
  const lastHudSnapshotFlushMsRef = useRef<number>(0);
  const hudFlushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastCloudSaveMsRef = useRef<number>(0);
  const wasPausedBeforeEditorRef = useRef<boolean>(false);
  const latestSignedEstateRef = useRef<SavedEstateSnapshot | null>(null);
  const pendingSaveResolversRef = useRef<
    Map<string, (saved: SavedEstateSnapshot | null) => void>
  >(new Map());
  const saveRequestSeqRef = useRef<number>(0);
  const seenEffectIdsRef = useRef<Set<string>>(new Set());
  const seenProjectileIdsRef = useRef<Set<string>>(new Set());
  const saveGuardBlockedRef = useRef<boolean>(false);
  const recoveryCandidatesBySectorRef = useRef<Map<string, VaultBackupEntry[]>>(
    new Map(),
  );
  const sectorWatermarkRef = useRef<Map<string, SectorProgressWatermark>>(
    new Map(),
  );
  const autoRecoveryAttemptedSigsRef = useRef<Set<string>>(new Set());
  const pendingIntentionalFreshSectorRef = useRef<string | null>(null);
  const recoveryModalTimeoutRef = useRef<number | null>(null);
  const restoringBackupRef = useRef<boolean>(false);
  restoringBackupRef.current = restoringBackup;

  const admin = isAdminUser(user);

  const showToast = useCallback((text: string, tone: 'info' | 'error' = 'info') => {
    setToast({ text, tone });
    if (tone === 'error') tacticalAudio.play('error');
  }, []);
  toastCallbackRef.current = showToast;

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 3500);
    return () => window.clearTimeout(t);
  }, [toast]);

  // Guard: non-admin can never stay in editor mode
  useEffect(() => {
    if (!admin && mode === 'editor') {
      setMode('play');
    }
  }, [admin, mode]);

  // Unlock Web Audio on first user interaction
  useEffect(() => {
    const unlock = () => {
      tacticalAudio.unlockFromGesture();
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock);
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  // Toggle ambient nature soundscape while viewing the playable estate map
  useEffect(() => {
    tacticalAudio.setAmbientActive(Boolean(user && screen === 'world'));
    return () => {
      tacticalAudio.setAmbientActive(false);
    };
  }, [user, screen]);

  // Trigger structured faction-agnostic combat, construction, and gathering cues from live simulation effects
  useEffect(() => {
    const effects = snapshot.recentEffects;
    if (!effects || effects.length === 0) return;
    const seen = seenEffectIdsRef.current;

    if (screen === 'world') {
      for (const fx of effects) {
        if (seen.has(fx.id)) continue;
        seen.add(fx.id);
        switch (fx.kind) {
          case 'melee':
            tacticalAudio.playCue('sword_clash');
            break;
          case 'build':
          case 'repair':
            tacticalAudio.playCue('hammer_strike');
            break;
          case 'upgrade':
            tacticalAudio.playCue('build_complete');
            break;
          case 'gather':
            tacticalAudio.playCue('gather_work');
            break;
          default:
            break;
        }
      }
    } else {
      for (const fx of effects) {
        seen.add(fx.id);
      }
    }

    if (seen.size > 400) {
      const activeIds = new Set(effects.map((e) => e.id));
      seenEffectIdsRef.current = activeIds;
    }
  }, [snapshot.recentEffects, screen]);

  // Play bow/crossbow loose audio when a new ballistic projectile launches
  useEffect(() => {
    const projectiles = snapshot.projectiles;
    if (!projectiles || projectiles.length === 0) return;
    const seen = seenProjectileIdsRef.current;
    if (screen === 'world') {
      for (const p of projectiles) {
        if (seen.has(p.id)) continue;
        seen.add(p.id);
        tacticalAudio.playCue('arrow_loose');
      }
    } else {
      for (const p of projectiles) {
        seen.add(p.id);
      }
    }
    if (seen.size > 400) {
      seenProjectileIdsRef.current = new Set(projectiles.map((p) => p.id));
    }
  }, [snapshot.projectiles, screen]);

  const sendCommand = useCallback((cmd: ClientCommand) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(cmd));
    }
  }, []);

  // Automatically pause when entering editor mode, and automatically resume when returning to play mode (unless it was already paused beforehand)
  const handleSwitchGameMode = useCallback(
    (nextMode: 'play' | 'editor') => {
      if (nextMode === 'editor') {
        if (!admin) return;
        if (mode !== 'editor') {
          wasPausedBeforeEditorRef.current = snapshotRef.current.paused;
        }
        setPendingBuildModuleId(null);
        setPendingRoadAction(null);
        setPendingRallyBuildingId(null);
        setPendingPatrolMode(false);
        setMapEditorEnabled(false);
        setMode('editor');
        if (!snapshotRef.current.paused) {
          sendCommand({
            type: 'admin:set_time',
            paused: true,
            speed: snapshotRef.current.speed,
          });
          snapshotRef.current = { ...snapshotRef.current, paused: true };
          setSnapshot(snapshotRef.current);
        }
      } else {
        setPendingBuildModuleId(null);
        setPendingRoadAction(null);
        setPendingRallyBuildingId(null);
        setPendingPatrolMode(false);
        setMapEditorEnabled(false);
        const returningFromEditor = mode === 'editor';
        setMode('play');
        if (returningFromEditor && admin && !wasPausedBeforeEditorRef.current) {
          sendCommand({
            type: 'admin:set_time',
            paused: false,
            speed: snapshotRef.current.speed,
          });
          snapshotRef.current = { ...snapshotRef.current, paused: false };
          setSnapshot(snapshotRef.current);
        }
      }
    },
    [admin, mode, sendCommand],
  );

  // Merge Firestore globalSectors + live server rooms status (/api/sectors/live) + 100-slot villages & alliances
  const refreshGlobalSectors = useCallback(async (forceRefresh = false) => {
    setGlobalMapBusy(true);
    try {
      const [cloudSectors, liveResp, villagesMap, alliancesList] =
        await Promise.all([
          loadAllGlobalSectorsFromFirestore(forceRefresh),
          fetch('/api/sectors/live')
            .then((r) => (r.ok ? r.json() : { sectors: [] }))
            .catch(() => ({ sectors: [] })),
          loadOccupiedVillagesFromFirestore(forceRefresh),
          loadAllAlliancesFromFirestore(forceRefresh),
        ]);

      setVillageRegistries(villagesMap);
      setAlliances(alliancesList);

      const merged: Record<string, GlobalSectorRecord> = { ...cloudSectors };
      const liveList = Array.isArray(liveResp?.sectors) ? liveResp.sectors : [];
      for (const live of liveList) {
        const sid = String(live.sectorId ?? '');
        if (!sid) continue;
        const prev = merged[sid];
        const secDef = getSectorById(sid);
        const ctx = resolveHierarchyContextForSector(sid);
        const parsed = parseVillagePlotId(sid);
        const bCount = prev?.buildingsCount ?? Number(live.buildingsCount ?? 0);
        const uCount = prev?.unitsCount ?? Number(live.unitsCount ?? 0);
        merged[sid] = {
          sectorId: sid,
          regionId: prev?.regionId ?? live.regionId ?? ctx.region.id ?? DEFAULT_REGION_ID,
          villageId: prev?.villageId ?? parsed?.villageId ?? ctx.village.id,
          slotIndex: prev?.slotIndex ?? parsed?.slotIndex ?? ctx.slotIndex,
          sectorName:
            prev?.sectorName ??
            secDef?.name ??
            `${ctx.village.name} · ნაკვეთი #${ctx.slotIndex + 1}`,
          ownerUid: prev?.ownerUid || String(live.ownerUid ?? ''),
          ownerName: prev?.ownerName || String(live.ownerName ?? ''),
          kingdomName: prev?.kingdomName,
          allianceId: prev?.allianceId ?? null,
          allianceName: prev?.allianceName ?? null,
          allianceKingdomName: prev?.allianceKingdomName ?? null,
          houseColor: prev?.houseColor ?? '#3B82F6',
          buildingsCount: bCount,
          unitsCount: uCount,
          defensePower: prev?.defensePower ?? bCount * 10 + uCount * 5,
          underRaid: Boolean(live.underRaid),
          updatedAtMs: Math.max(prev?.updatedAtMs ?? 0, Date.now()),
        };
      }
      setGlobalSectors(merged);
      return { merged, villagesMap };
    } finally {
      setGlobalMapBusy(false);
    }
  }, []);

  // Hydrate desktop hardware/graphics preferences once on boot
  useEffect(() => {
    void loadHardwareSettings();
  }, []);

  // Gather and rank all estate candidates across IndexedDB 5-slot vault, localStorage/disk,
  // Firestore primary, and Firestore backup so built estates ALWAYS beat empty starter wipeouts.
  const loadRankedEstateCandidates = useCallback(
    async (
      sectorId: string,
    ): Promise<{
      candidates: VaultBackupEntry[];
      watermark: SectorProgressWatermark | null;
    }> => {
      const [local, vaultBackups, cloud, cloudBackup, watermark] =
        await Promise.all([
          loadEstateFromLocalDisk(sectorId).catch(() => null),
          loadEstateVaultBackups(sectorId).catch(() => [] as VaultBackupEntry[]),
          loadEstateFromFirestore(sectorId).catch(() => null),
          loadEstateBackupFromFirestore(sectorId, 'latest').catch(() => null),
          loadSectorWatermark(sectorId).catch(() => null),
        ]);

      if (watermark) {
        sectorWatermarkRef.current.set(sectorId, watermark);
      }

      const localCam = loadLocalCameraForSector(sectorId);
      const estateCamCandidates: Array<{ cam: SavedCameraState; ts: number }> = [];
      if (localCam) {
        estateCamCandidates.push({
          cam: localCam,
          ts: localCam.updatedAtMs ?? local?.savedAtMs ?? 0,
        });
      }
      const camSources: Array<SavedEstateSnapshot | null | undefined> = [
        local,
        cloud,
        cloudBackup,
        vaultBackups[0]?.estate,
      ];
      for (const src of camSources) {
        if (src?.lastCamera) {
          const clean = sanitizeSavedCamera(src.lastCamera);
          if (clean) {
            estateCamCandidates.push({
              cam: clean,
              ts: clean.updatedAtMs ?? src.savedAtMs ?? 0,
            });
          }
        }
      }
      if (estateCamCandidates.length > 0) {
        estateCamCandidates.sort((a, b) => b.ts - a.ts);
        pendingRestoreCamBySectorRef.current.set(
          sectorId,
          estateCamCandidates[0].cam,
        );
      }

      const rawCandidates: VaultBackupEntry[] = [...vaultBackups];
      if (local) {
        rawCandidates.push(wrapEstateAsCandidate(local, 'local_storage'));
      }
      if (cloud) {
        rawCandidates.push(wrapEstateAsCandidate(cloud, 'cloud_primary'));
      }
      if (cloudBackup) {
        rawCandidates.push(wrapEstateAsCandidate(cloudBackup, 'cloud_backup'));
      }

      const candidates = rankHealthyEstateCandidates(rawCandidates, watermark);
      recoveryCandidatesBySectorRef.current.set(sectorId, candidates);
      return { candidates, watermark };
    },
    [],
  );

  const loadBestSavedEstate = useCallback(
    async (sectorId: string): Promise<SavedEstateSnapshot | null> => {
      const { candidates } = await loadRankedEstateCandidates(sectorId);
      return candidates[0]?.estate ?? null;
    },
    [loadRankedEstateCandidates],
  );

  const refreshMenuBackups = useCallback(
    async (sectorId: string) => {
      if (!sectorId) return;
      setLoadingBackups(true);
      try {
        const { candidates } = await loadRankedEstateCandidates(sectorId);
        setMenuBackups(candidates);
      } finally {
        setLoadingBackups(false);
      }
    },
    [loadRankedEstateCandidates],
  );

  const attemptAutoRecoveryForSector = useCallback(
    async (sectorId: string, regionId?: GlobalRegionId): Promise<boolean> => {
      if (!user || isRaidingRef.current) return false;
      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN) return false;

      let candidates = recoveryCandidatesBySectorRef.current.get(sectorId) ?? [];
      if (candidates.length === 0) {
        const loaded = await loadRankedEstateCandidates(sectorId);
        candidates = loaded.candidates;
      }

      const nextHealthy = candidates.find((c) => {
        if (c.estate.ownerUid !== user.uid) return false;
        if (isLikelyEmptyStarterEstate(c.metrics)) return false;
        const attemptKey = c.estate.proof?.sig || c.id;
        return !autoRecoveryAttemptedSigsRef.current.has(attemptKey);
      });

      if (!nextHealthy) {
        return false;
      }

      const attemptKey = nextHealthy.estate.proof?.sig || nextHealthy.id;
      autoRecoveryAttemptedSigsRef.current.add(attemptKey);

      const ctx = resolveHierarchyContextForSector(sectorId);
      const secDef = getSectorById(sectorId);
      try {
        ws.send(
          JSON.stringify({
            type: 'estate:recover',
            sectorId,
            regionId:
              regionId ||
              nextHealthy.estate.regionId ||
              secDef?.regionId ||
              ctx.region.id ||
              DEFAULT_REGION_ID,
            savedEstate: nextHealthy.estate,
          } satisfies ClientCommand),
        );
        showToast(
          'ცარიელი გადაწერა დაიბლოკა — მიმდინარეობს სარეზერვო ასლიდან აღდგენა...',
          'info',
        );
        return true;
      } catch {
        return false;
      }
    },
    [user, loadRankedEstateCandidates, showToast],
  );

  const handleRestoreBackup = useCallback(
    (entry: VaultBackupEntry) => {
      if (!user || isRaiding) return;
      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN) {
        showToast('სერვერთან კავშირი არ არის — სცადეთ წამში.', 'error');
        return;
      }
      setRestoringBackup(true);
      autoRecoveryAttemptedSigsRef.current.clear();
      pendingIntentionalFreshSectorRef.current = null;
      latestSignedEstateRef.current = entry.estate;

      const targetSecId = entry.estate.sectorId || activeSectorId;
      const ctx = resolveHierarchyContextForSector(targetSecId);
      const secDef = getSectorById(targetSecId);

      // Sync Fog of War memory to the restored estate timeline so stale ghosts never linger
      clearPersistedFogForSector(user.uid, targetSecId);
      setFogResetSeq((s) => s + 1);

      ws.send(
        JSON.stringify({
          type: 'estate:recover',
          sectorId: targetSecId,
          regionId:
            entry.estate.regionId ||
            secDef?.regionId ||
            ctx.region.id ||
            DEFAULT_REGION_ID,
          savedEstate: entry.estate,
        } satisfies ClientCommand),
      );
      setGameMenuOpen(false);
      showToast('მიმდინარეობს სამფლობელოს აღდგენა სარეზერვო ასლიდან...');
      window.setTimeout(() => setRestoringBackup(false), 3000);
    },
    [user, isRaiding, activeSectorId, showToast],
  );

  const handleRetryCloudRecovery = useCallback(async () => {
    if (!user || isRaiding) return;
    const targetSecId = recoveryModalState?.sectorId || activeSectorId;
    if (!targetSecId) return;
    setLoadingBackups(true);
    try {
      const { candidates } = await loadRankedEstateCandidates(targetSecId);
      setMenuBackups(candidates);
      const best =
        candidates.find(
          (c) => c.estate.ownerUid === user.uid && !isLikelyEmptyStarterEstate(c.metrics),
        ) ?? candidates.find((c) => c.estate.ownerUid === user.uid);
      if (best) {
        handleRestoreBackup(best);
      } else {
        showToast('ღრუბელში დასაბრუნებელი ასლი ვერ მოიძებნა.', 'error');
      }
    } finally {
      setLoadingBackups(false);
    }
  }, [
    user,
    isRaiding,
    recoveryModalState?.sectorId,
    activeSectorId,
    loadRankedEstateCandidates,
    handleRestoreBackup,
    showToast,
  ]);

  const handleConfirmFreshStartFromRecovery = useCallback(() => {
    if (!user) return;
    const targetSecId =
      recoveryModalState?.sectorId ||
      snapshotRef.current.sectorId ||
      activeSectorId ||
      DEFAULT_SECTOR_ID;
    const ctx = resolveHierarchyContextForSector(targetSecId);
    const secDef = getSectorById(targetSecId);

    if (recoveryModalTimeoutRef.current !== null) {
      window.clearTimeout(recoveryModalTimeoutRef.current);
      recoveryModalTimeoutRef.current = null;
    }
    setRecoveryModalState(null);
    pendingIntentionalFreshSectorRef.current = targetSecId;
    saveGuardBlockedRef.current = false;
    setSaveGuardBlocked(false);
    autoRecoveryAttemptedSigsRef.current.clear();
    deleteEstateFromBrowser(targetSecId);
    sectorWatermarkRef.current.delete(targetSecId);
    recoveryCandidatesBySectorRef.current.delete(targetSecId);
    clearPersistedFogForSector(user.uid, targetSecId);
    setFogResetSeq((s) => s + 1);

    sendCommand({
      type: 'estate:enter',
      sectorId: targetSecId,
      regionId: secDef?.regionId ?? ctx.region.id ?? DEFAULT_REGION_ID,
      savedEstate: undefined,
      freshStart: true,
    });
    showToast('დაიწყო ახალი საწყისი სამფლობელო.');
  }, [user, recoveryModalState?.sectorId, activeSectorId, sendCommand, showToast]);

  // Refresh backup list whenever the Game Menu opens
  useEffect(() => {
    if (gameMenuOpen && screen === 'world' && activeSectorId && user) {
      void refreshMenuBackups(activeSectorId);
    }
  }, [gameMenuOpen, screen, activeSectorId, user, refreshMenuBackups]);

  const getMatchingCachedSignedEstate = useCallback(
    (sectorId: string, ownerUid: string): SavedEstateSnapshot | null => {
      const cached = latestSignedEstateRef.current;
      if (
        cached &&
        cached.proof?.sig &&
        cached.sectorId === sectorId &&
        cached.ownerUid === ownerUid
      ) {
        return cached;
      }
      return null;
    },
    [],
  );

  const requestSignedEstateFromServer = useCallback(
    (timeoutMs = 1800): Promise<SavedEstateSnapshot | null> => {
      if (!user || isRaiding) return Promise.resolve(null);
      const snap = snapshotRef.current;
      if (!snap.sectorId || snap.tick <= 0) return Promise.resolve(null);
      if (mySectorId && snap.sectorId !== mySectorId) return Promise.resolve(null);
      if (snap.estateOwnerUid && snap.estateOwnerUid !== user.uid) {
        return Promise.resolve(null);
      }

      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN) {
        return Promise.resolve(getMatchingCachedSignedEstate(snap.sectorId, user.uid));
      }

      const reqId = `save_${Date.now().toString(36)}_${++saveRequestSeqRef.current}`;
      return new Promise<SavedEstateSnapshot | null>((resolve) => {
        const timer = window.setTimeout(() => {
          pendingSaveResolversRef.current.delete(reqId);
          resolve(getMatchingCachedSignedEstate(snap.sectorId, user.uid));
        }, timeoutMs);

        pendingSaveResolversRef.current.set(reqId, (signed) => {
          window.clearTimeout(timer);
          resolve(signed ?? getMatchingCachedSignedEstate(snap.sectorId, user.uid));
        });

        try {
          ws.send(
            JSON.stringify({
              type: 'estate:request_save',
              requestId: reqId,
            } satisfies ClientCommand),
          );
        } catch {
          window.clearTimeout(timer);
          pendingSaveResolversRef.current.delete(reqId);
          resolve(getMatchingCachedSignedEstate(snap.sectorId, user.uid));
        }
      });
    },
    [user, isRaiding, mySectorId, getMatchingCachedSignedEstate],
  );

  // Persist server-signed estate to IndexedDB 5-slot Vault, Browser localStorage & Firestore
  const persistOwnEstate = useCallback(
    async (opts?: { toCloud?: boolean; notify?: boolean; synchronous?: boolean }) => {
      if (!user || isRaiding) return;
      if (saveGuardBlockedRef.current) {
        if (opts?.notify) {
          showToast(
            'ცარიელი გადაწერა დაბლოკილია — აღადგინეთ სამფლობელო მენიუ → სარეზერვო ასლებიდან.',
            'error',
          );
        }
        return;
      }
      const snap = snapshotRef.current;
      if (!snap.sectorId || snap.tick <= 0) return;
      if (mySectorId && snap.sectorId !== mySectorId) return;
      if (snap.estateOwnerUid && snap.estateOwnerUid !== user.uid) return;

      const rawSaved = opts?.synchronous
        ? getMatchingCachedSignedEstate(snap.sectorId, user.uid)
        : await requestSignedEstateFromServer();

      if (!rawSaved) {
        if (opts?.notify) {
          showToast(
            'სერვერული ხელმოწერის მიღება ვერ მოხერხდა — სცადეთ თავიდან.',
            'error',
          );
        }
        return;
      }

      const activeCam =
        liveCameraRef.current ?? loadLocalCameraForSector(rawSaved.sectorId);
      const saved: SavedEstateSnapshot = activeCam
        ? {
            ...rawSaved,
            lastCamera: {
              ...activeCam,
              updatedAtMs: activeCam.updatedAtMs ?? Date.now(),
            },
          }
        : rawSaved;

      const isIntentionalFresh =
        pendingIntentionalFreshSectorRef.current === saved.sectorId;
      const metrics = computeEstateMetrics(saved);
      const cachedWm = sectorWatermarkRef.current.get(saved.sectorId);

      // Synchronous guard before touching localStorage / Firestore on tab-hide
      if (
        !isIntentionalFresh &&
        isSuspiciousEstateCollapse(metrics, cachedWm)
      ) {
        saveGuardBlockedRef.current = true;
        setSaveGuardBlocked(true);
        showToast(
          'ცარიელი მდგომარეობის შენახვა დაიბლოკა — ძველი სამფლობელო დაცულია.',
          'error',
        );
        void attemptAutoRecoveryForSector(saved.sectorId, saved.regionId);
        return;
      }

      // Record into 5-slot IndexedDB rolling vault (also enforces async watermark protection)
      if (!opts?.synchronous) {
        const vaultRes = await recordEstateBackupInVault(saved, {
          allowEmpty: isIntentionalFresh,
        });
        if (vaultRes.watermark) {
          sectorWatermarkRef.current.set(saved.sectorId, vaultRes.watermark);
        }
        if (vaultRes.blocked) {
          saveGuardBlockedRef.current = true;
          setSaveGuardBlocked(true);
          showToast(
            'ცარიელი გადაწერა დაიბლოკა — სარეზერვო ასლი დაცულია.',
            'error',
          );
          void attemptAutoRecoveryForSector(saved.sectorId, saved.regionId);
          return;
        }
      } else {
        void recordEstateBackupInVault(saved, { allowEmpty: isIntentionalFresh });
      }

      if (isIntentionalFresh && (!isLikelyEmptyStarterEstate(metrics) || opts?.toCloud)) {
        pendingIntentionalFreshSectorRef.current = null;
      }

      saveEstateToBrowser(saved);

      if (opts?.toCloud) {
        setSavingEstate(true);
        try {
          const me = snap.players[user.uid];
          const ownerName =
            userProfile?.displayName ||
            me?.displayName ||
            saved.ownerName ||
            user.displayName ||
            'ფეოდალი';
          const bCount = metrics.buildingsCount;
          const uCount = metrics.unitsCount;
          const parsedPlot = parseVillagePlotId(saved.sectorId);

          await Promise.all([
            saveEstateToFirestore(saved, { forceBackup: Boolean(opts.notify) }),
            claimOrUpdateGlobalSectorInFirestore({
              sectorId: saved.sectorId,
              regionId: saved.regionId,
              villageId: parsedPlot?.villageId,
              slotIndex: parsedPlot?.slotIndex,
              sectorName: saved.sectorName,
              ownerUid: user.uid,
              ownerName,
              kingdomName: me?.kingdomName ?? userProfile?.kingdomName,
              allianceId: me?.allianceId ?? userProfile?.allianceId ?? null,
              allianceName: me?.allianceName ?? userProfile?.allianceName ?? null,
              allianceKingdomName:
                me?.allianceKingdomName ?? userProfile?.allianceKingdomName ?? null,
              houseColor: me?.color ?? userProfile?.houseColor ?? '#3B82F6',
              buildingsCount: bCount,
              unitsCount: uCount,
              defensePower: bCount * 10 + uCount * 5,
              underRaid: Boolean(snap.activeRaid),
              updatedAtMs: saved.savedAtMs,
            }),
          ]);
          lastCloudSaveMsRef.current = Date.now();
          if (opts.notify) {
            tacticalAudio.play('save');
            showToast('სამფლობელო შენახულია (ლოკალური + ღრუბლის ბექაფი).');
          }
        } catch (err) {
          if (opts.notify) {
            showToast(
              err instanceof Error
                ? err.message
                : 'ღრუბელში შენახვა ვერ მოხერხდა (ლოკალურად შენახულია).',
              'error',
            );
          }
        } finally {
          setSavingEstate(false);
        }
      }
    },
    [
      user,
      isRaiding,
      mySectorId,
      userProfile,
      showToast,
      getMatchingCachedSignedEstate,
      requestSignedEstateFromServer,
      attemptAutoRecoveryForSector,
    ],
  );

  // Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthLoading(false);
      if (!nextUser) {
        setScreen('title');
        setMode('play');
        setUserProfile(null);
        setAlliances([]);
        setVillageRegistries({});
        setIdentityModalOpen(false);
        setPendingRoadAction(null);
        setMySectorId(null);
        setIsRaiding(false);
        setRaidAlert(null);
        setRecoveryModalState(null);
        latestSignedEstateRef.current = null;
        centeredOnceRef.current = false;
        restoredCameraSectorRef.current = null;
        pendingRestoreCamBySectorRef.current.clear();
        liveCameraRef.current = null;
      }
    });
    return unsub;
  }, []);

  // Periodic local save every 5s + quota-safe cloud sync every 90s (and on structural changes / tab exit)
  useEffect(() => {
    if (!user || screen !== 'world' || isRaiding) return;
    const CLOUD_AUTOSAVE_INTERVAL_MS = 90_000;
    const EXIT_SAVE_COOLDOWN_MS = 4_000;

    // Warm up an initial server-signed snapshot (and sync fresh claims to Firestore right away)
    const warmupTimer = window.setTimeout(() => {
      if (saveGuardBlockedRef.current) return;
      const shouldInitialCloudSync =
        pendingFreshClaimCloudSyncRef.current === activeSectorId ||
        lastCloudSaveMsRef.current === 0;
      if (shouldInitialCloudSync) {
        pendingFreshClaimCloudSyncRef.current = null;
      }
      void persistOwnEstate({ toCloud: shouldInitialCloudSync, notify: false });
    }, 2_200);

    const localTimer = window.setInterval(() => {
      const now = Date.now();
      const shouldSyncCloud =
        now - lastCloudSaveMsRef.current >= CLOUD_AUTOSAVE_INTERVAL_MS;
      void persistOwnEstate({ toCloud: shouldSyncCloud, notify: false });
    }, 5_000);

    const flushOnLeave = () => {
      const now = Date.now();
      const shouldSyncCloud =
        now - lastCloudSaveMsRef.current >= EXIT_SAVE_COOLDOWN_MS;
      void persistOwnEstate({
        toCloud: shouldSyncCloud,
        notify: false,
        synchronous: true,
      });
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushOnLeave();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pagehide', flushOnLeave);

    return () => {
      window.clearTimeout(warmupTimer);
      window.clearInterval(localTimer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', flushOnLeave);
    };
  }, [user, screen, isRaiding, activeSectorId, persistOwnEstate]);

  // Fast debounced cloud sync whenever structural progression changes (buildings, units, bridges, techs, roads)
  const structuralProgressSig = useMemo(() => {
    if (!user || isRaiding || !snapshot.sectorId) return '';
    if (snapshot.estateOwnerUid && snapshot.estateOwnerUid !== user.uid) return '';
    let buildings = 0;
    let units = 0;
    for (const ent of Object.values(snapshot.entities)) {
      if (ent.ownerUid !== user.uid) continue;
      if (ent.entityType === 'building') {
        buildings += ent.completed ? 10 : 1;
      } else {
        units++;
      }
    }
    const me = snapshot.players[user.uid];
    const techLen = me?.researchedTechs?.length ?? 0;
    const bridgeLen = snapshot.bridges?.length ?? 0;
    const terrainLen = Object.keys(snapshot.terrainOverrides ?? {}).length;
    return `${snapshot.sectorId}|${buildings}|${units}|${techLen}|${bridgeLen}|${terrainLen}`;
  }, [
    user,
    isRaiding,
    snapshot.sectorId,
    snapshot.estateOwnerUid,
    snapshot.entities,
    snapshot.players,
    snapshot.bridges,
    snapshot.terrainOverrides,
  ]);

  useEffect(() => {
    if (!user || screen !== 'world' || isRaiding || !structuralProgressSig) return;
    if (!lastProgressedCloudSigRef.current) {
      lastProgressedCloudSigRef.current = structuralProgressSig;
      return;
    }
    if (structuralProgressSig === lastProgressedCloudSigRef.current) return;
    const timer = window.setTimeout(() => {
      if (saveGuardBlockedRef.current) return;
      lastProgressedCloudSigRef.current = structuralProgressSig;
      void persistOwnEstate({ toCloud: true, notify: false });
    }, 12_000);
    return () => window.clearTimeout(timer);
  }, [user, screen, isRaiding, structuralProgressSig, persistOwnEstate]);

  // Real-time Multiplayer WebSocket + Dual Persistence Bootstrap on Auth
  useEffect(() => {
    if (!user) {
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      return;
    }

    let cancelled = false;

    const connectSocket = () => {
      if (cancelled) return;
      const CENTRAL_MULTIPLAYER_HOST = 'samefo-448980144596.europe-west1.run.app';
      const targetHost = isDesktopApp() ? CENTRAL_MULTIPLAYER_HOST : window.location.host;
      const protocol = targetHost.includes('localhost') || targetHost.includes('127.0.0.1') ? 'ws:' : 'wss:';
      const ws = new WebSocket(`${protocol}//${targetHost}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        void (async () => {
          try {
            const [refreshRes, worldData, liveConfig, syncedProfile] =
              await Promise.all([
                refreshGlobalSectors(),
                loadPermanentWorldFromFirestore().catch(() => ({
                  meta: null,
                  elements: [] as PermanentMapElement[],
                })),
                loadLiveGameConfigFromFirestore().catch(() => loadLocalLiveGameConfig()),
                syncUserProfile(user, '#9E2A2B').catch(() =>
                  loadLocalUserProfile(user.uid),
                ),
              ]);
            if (cancelled || ws.readyState !== WebSocket.OPEN) return;

            const sectorsMap = refreshRes.merged;
            const villagesMap = refreshRes.villagesMap;
            let cleanPermanentElements = worldData.elements;
            if (
              isAdminUser(user) &&
              worldData.elements.some((el) => el.faction === 'enemy')
            ) {
              cleanPermanentElements = await purgeLegacyEnemyElementsFromFirestore(
                worldData.elements,
              ).catch(() => worldData.elements.filter((el) => el.faction !== 'enemy'));
            }
            setPermanentElements(cleanPermanentElements);
            if (syncedProfile) {
              setUserProfile(syncedProfile);
            }

            // Resolve user's active home plot (cross-device profile homeSectorId first, then newest village plot, then newest owned sector)
            let resolvedSectorId: string | null = null;
            const profileHome = syncedProfile?.homeSectorId ?? null;
            if (profileHome) {
              const homeRec = sectorsMap[profileHome];
              const parsedHome = parseVillagePlotId(profileHome);
              const homeSlot = parsedHome
                ? villagesMap[parsedHome.villageId]?.slots?.[String(parsedHome.slotIndex)]
                : null;
              const ownedByOther =
                (homeRec?.ownerUid && homeRec.ownerUid !== user.uid) ||
                (homeSlot?.ownerUid && homeSlot.ownerUid !== user.uid);
              if (!ownedByOther) {
                resolvedSectorId = profileHome;
              }
            }

            if (!resolvedSectorId) {
              const ownedCandidates: Array<{
                sectorId: string;
                isVillagePlot: boolean;
                updatedAtMs: number;
              }> = [];
              for (const rec of Object.values(sectorsMap)) {
                if (rec.ownerUid === user.uid) {
                  ownedCandidates.push({
                    sectorId: rec.sectorId,
                    isVillagePlot: Boolean(parseVillagePlotId(rec.sectorId)),
                    updatedAtMs: rec.updatedAtMs || 0,
                  });
                }
              }
              for (const reg of Object.values(villagesMap)) {
                for (const slot of Object.values(reg.slots ?? {})) {
                  if (slot.ownerUid === user.uid) {
                    const plotId = makeVillagePlotId(reg.villageId, slot.slotIndex);
                    ownedCandidates.push({
                      sectorId: plotId,
                      isVillagePlot: true,
                      updatedAtMs: slot.claimedAtMs || reg.updatedAtMs || 0,
                    });
                  }
                }
              }
              if (ownedCandidates.length > 0) {
                ownedCandidates.sort((a, b) => {
                  if (a.isVillagePlot !== b.isVillagePlot) {
                    return a.isVillagePlot ? -1 : 1;
                  }
                  return b.updatedAtMs - a.updatedAtMs;
                });
                resolvedSectorId = ownedCandidates[0].sectorId;
              }
            }
            if (!resolvedSectorId) {
              resolvedSectorId = loadMyClaimedSectorId(user.uid);
            }
            if (!resolvedSectorId) {
              try {
                const ownedSnap = await getDocs(
                  query(
                    collection(db, 'globalSectors'),
                    where('ownerUid', '==', user.uid),
                    limit(5),
                  ),
                );
                let bestSectorId: string | null = null;
                let latestMs = 0;
                ownedSnap.forEach((docSnap) => {
                  const d = docSnap.data();
                  const sId = String(d.sectorId ?? docSnap.id);
                  const ms = Number(d.updatedAtMs ?? 0);
                  if (ms >= latestMs) {
                    latestMs = ms;
                    bestSectorId = sId;
                  }
                });
                if (bestSectorId) {
                  resolvedSectorId = bestSectorId;
                }
              } catch {
                // Ignore query errors
              }
            }
            if (!resolvedSectorId) {
              const defaultRec = sectorsMap[DEFAULT_SECTOR_ID];
              if (!defaultRec?.ownerUid || defaultRec.ownerUid === user.uid) {
                resolvedSectorId = DEFAULT_SECTOR_ID;
              } else {
                const picked = pickRandomAvailableVillageAndPlot(villagesMap);
                resolvedSectorId = picked.sectorId;
              }
            }

            setMySectorId(resolvedSectorId);
            setActiveSectorId(resolvedSectorId);
            saveMyClaimedSectorId(user.uid, resolvedSectorId);
            if (syncedProfile && syncedProfile.homeSectorId !== resolvedSectorId) {
              void setUserHomeSectorInFirestore(user.uid, resolvedSectorId).then(
                (updatedProf) => {
                  if (updatedProf) setUserProfile(updatedProf);
                },
              );
            }

            const ctx = resolveHierarchyContextForSector(resolvedSectorId);
            const secDef = getSectorById(resolvedSectorId);
            const [savedEstate, idToken] = await Promise.all([
              loadBestSavedEstate(resolvedSectorId),
              user.getIdToken(),
            ]);
            if (cancelled || ws.readyState !== WebSocket.OPEN) return;

            ws.send(
              JSON.stringify({
                type: 'player:join',
                idToken,
                displayName:
                  syncedProfile?.displayName || user.displayName || 'ფეოდალი',
                kingdomName: syncedProfile?.kingdomName,
                allianceId: syncedProfile?.allianceId ?? null,
                allianceName: syncedProfile?.allianceName ?? null,
                allianceKingdomName: syncedProfile?.allianceKingdomName ?? null,
                sectorId: resolvedSectorId,
                regionId: secDef?.regionId ?? ctx.region.id ?? DEFAULT_REGION_ID,
                savedEstate: savedEstate ?? undefined,
              } satisfies ClientCommand),
            );

            if (isAdminUser(user) && liveConfig) {
              ws.send(
                JSON.stringify({
                  type: 'admin:bootstrap_world',
                  terrainOverrides: {},
                  elements: [],
                  parameters: liveConfig,
                } satisfies ClientCommand),
              );
            }
          } catch (err) {
            console.warn('World bootstrap fallback join:', err);
            const localProf = loadLocalUserProfile(user.uid);
            const fallbackSectorId =
              loadMyClaimedSectorId(user.uid) ||
              localProf?.homeSectorId ||
              activeSectorIdRef.current ||
              DEFAULT_SECTOR_ID;
            const fallbackCtx = resolveHierarchyContextForSector(fallbackSectorId);
            const fallbackDef = getSectorById(fallbackSectorId);
            const [fallbackToken, fallbackRanked] = await Promise.all([
              user.getIdToken().catch(() => ''),
              loadRankedEstateCandidates(fallbackSectorId).catch(() => ({
                candidates: [] as VaultBackupEntry[],
                watermark: null,
              })),
            ]);
            const fallbackSaved =
              fallbackRanked.candidates[0]?.estate ??
              loadEstateFromBrowser(fallbackSectorId);
            setMySectorId(fallbackSectorId);
            setActiveSectorId(fallbackSectorId);
            if (ws.readyState === WebSocket.OPEN && fallbackToken) {
              ws.send(
                JSON.stringify({
                  type: 'player:join',
                  idToken: fallbackToken,
                  displayName:
                    localProf?.displayName || user.displayName || 'ფეოდალი',
                  kingdomName: localProf?.kingdomName,
                  allianceId: localProf?.allianceId ?? null,
                  allianceName: localProf?.allianceName ?? null,
                  allianceKingdomName: localProf?.allianceKingdomName ?? null,
                  sectorId: fallbackSectorId,
                  regionId:
                    fallbackDef?.regionId ??
                    fallbackCtx.region.id ??
                    DEFAULT_REGION_ID,
                  savedEstate: fallbackSaved ?? undefined,
                } satisfies ClientCommand),
              );
            }
          }
        })();
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data)) as ServerMessage;
          if (msg.type === 'estate:signed_snapshot') {
            latestSignedEstateRef.current = msg.savedEstate;
            const snapSecId = msg.savedEstate.sectorId;
            if (
              (msg.requestId === 'auto_resign' && !isRaidingRef.current) ||
              msg.requestId === 'expedition_home_sync'
            ) {
              saveGuardBlockedRef.current = false;
              setSaveGuardBlocked(false);
              setRecoveryModalState(null);
              saveEstateToBrowser(msg.savedEstate);
              void recordEstateBackupInVault(msg.savedEstate, { allowEmpty: true }).then((res) => {
                if (res.watermark) {
                  sectorWatermarkRef.current.set(snapSecId, res.watermark);
                }
              });
              void saveEstateToFirestore(msg.savedEstate, {
                forceBackup: msg.requestId === 'auto_resign',
              }).catch(() => {});
            } else {
              const wm = sectorWatermarkRef.current.get(snapSecId);
              const metrics = computeEstateMetrics(msg.savedEstate);
              const isIntentionalFresh =
                pendingIntentionalFreshSectorRef.current === snapSecId;
              if (
                !saveGuardBlockedRef.current &&
                (isIntentionalFresh || !isSuspiciousEstateCollapse(metrics, wm))
              ) {
                saveEstateToBrowser(msg.savedEstate);
              }
            }
            const resolver = pendingSaveResolversRef.current.get(msg.requestId);
            if (resolver) {
              pendingSaveResolversRef.current.delete(msg.requestId);
              resolver(msg.savedEstate);
            }
            return;
          }
          if (msg.type === 'expeditions:sync') {
            setActiveExpeditions(msg.expeditions ?? []);
            if (msg.homeUnitCounts) {
              setSyncedHomeUnitCounts(msg.homeUnitCounts);
            }
            if (msg.homeResources) {
              setSyncedHomeResources(normalizeExpeditionSupplies(msg.homeResources));
            }
            return;
          }
          if (msg.type === 'world:init' || msg.type === 'world:delta') {
            const incoming = msg.snapshot;
            const incomingParams = incoming.parameters;
            const resolvedParams = incomingParams
              ? incomingParams.version >= 28 &&
                incomingParams.unitUpgradeConfig &&
                incomingParams.buildings?.house &&
                incomingParams.buildings?.market &&
                incomingParams.buildings?.monastery &&
                incomingParams.buildings?.artillery_foundry &&
                incomingParams.buildings?.palisade &&
                incomingParams.buildings?.stone_wall &&
                incomingParams.buildings?.gate &&
                incomingParams.buildings?.watchtower &&
                incomingParams.units?.cannon &&
                incomingParams.terrain?.road_dirt &&
                incomingParams.terrain?.river &&
                incomingParams.terrain?.bridge &&
                incomingParams.technologies?.tech_stone_bridges &&
                incomingParams.bridgeConstruction &&
                incomingParams.roadConstruction &&
                incomingParams.mapGeneration
                ? incomingParams
                : sanitizeParameters(incomingParams)
              : null;

            const prevSnap = snapshotRef.current;
            const mergedSnap: WorldSnapshot = {
              ...incoming,
              parameters: resolvedParams ?? prevSnap.parameters,
              projectiles: incoming.projectiles ?? [],
              terrainOverrides:
                incoming.terrainOverrides !== undefined
                  ? incoming.terrainOverrides
                  : prevSnap.terrainOverrides,
              tileReserves:
                incoming.tileReserves !== undefined
                  ? incoming.tileReserves
                  : prevSnap.tileReserves,
              bridges:
                incoming.bridges !== undefined
                  ? incoming.bridges
                  : prevSnap.bridges,
              roadBuilds:
                incoming.roadBuilds !== undefined
                  ? incoming.roadBuilds
                  : prevSnap.roadBuilds,
            };
            // Always update live ref at 0ms latency so the 120-144 FPS WebGL2 canvas stays silky-smooth
            snapshotRef.current = mergedSnap;

            const prevEntCount = Object.keys(prevSnap.entities).length;
            const nextEntCount = Object.keys(mergedSnap.entities).length;
            const urgentHudChange =
              msg.type === 'world:init' ||
              prevEntCount !== nextEntCount ||
              prevSnap.paused !== mergedSnap.paused ||
              prevSnap.speed !== mergedSnap.speed ||
              prevSnap.sectorId !== mergedSnap.sectorId ||
              incoming.terrainOverrides !== undefined ||
              incoming.bridges !== undefined ||
              incoming.roadBuilds !== undefined;

            const nowPerf = performance.now();
            if (urgentHudChange || nowPerf - lastHudSnapshotFlushMsRef.current >= 180) {
              if (hudFlushTimerRef.current !== null) {
                clearTimeout(hudFlushTimerRef.current);
                hudFlushTimerRef.current = null;
              }
              lastHudSnapshotFlushMsRef.current = nowPerf;
              setSnapshot(mergedSnap);
            } else if (hudFlushTimerRef.current === null) {
              hudFlushTimerRef.current = setTimeout(() => {
                hudFlushTimerRef.current = null;
                lastHudSnapshotFlushMsRef.current = performance.now();
                setSnapshot(snapshotRef.current);
              }, 180);
            }

            if (incoming.sectorId) {
              setActiveSectorId(incoming.sectorId);
              if (
                msg.type === 'world:init' &&
                latestSignedEstateRef.current?.sectorId !== incoming.sectorId
              ) {
                latestSignedEstateRef.current = null;
              }
            }
            const me = incoming.players[user.uid];
            const incomingSecId =
              incoming.sectorId || activeSectorIdRef.current || DEFAULT_SECTOR_ID;

            // Empty-overwrite protection & automatic recovery check on every home world:init
            if (
              msg.type === 'world:init' &&
              !isRaidingRef.current &&
              (!incoming.estateOwnerUid || incoming.estateOwnerUid === user.uid)
            ) {
              setRestoringBackup(false);
              const isIntentionalFresh =
                pendingIntentionalFreshSectorRef.current === incomingSecId;
              const liveMetrics = computeEstateMetrics({
                ownerUid: user.uid,
                entities: incoming.entities,
                researchedTechs: me?.researchedTechs ?? [],
                terrainOverrides: incoming.terrainOverrides ?? {},
                bridges: incoming.bridges ?? [],
              });
              const wm = sectorWatermarkRef.current.get(incomingSecId);
              const cachedCandidates =
                recoveryCandidatesBySectorRef.current.get(incomingSecId) ?? [];
              const hasHealthyBackup = cachedCandidates.some(
                (c) =>
                  c.estate.ownerUid === user.uid &&
                  !isLikelyEmptyStarterEstate(c.metrics),
              );
              const suspiciousCollapse =
                !isIntentionalFresh &&
                (isSuspiciousEstateCollapse(liveMetrics, wm) ||
                  (isLikelyEmptyStarterEstate(liveMetrics) && hasHealthyBackup));

              if (recoveryModalTimeoutRef.current !== null) {
                window.clearTimeout(recoveryModalTimeoutRef.current);
                recoveryModalTimeoutRef.current = null;
              }

              if (
                !isIntentionalFresh &&
                (msg.hydrationStatus === 'rejected' ||
                  (msg.hydrationStatus === 'fresh' && suspiciousCollapse))
              ) {
                saveGuardBlockedRef.current = true;
                setSaveGuardBlocked(true);
                const reasonText =
                  msg.hydrationMessage ||
                  'ღრუბლიდან სამფლობელოს დადასტურება ვერ მოხერხდა — ცარიელი რუკის ჩართვა დაიბლოკა.';
                const targetSecName =
                  incoming.sectorName ||
                  getSectorById(incomingSecId)?.name ||
                  incomingSecId;
                void refreshMenuBackups(incomingSecId);
                void attemptAutoRecoveryForSector(
                  incomingSecId,
                  incoming.regionId,
                ).then((dispatched) => {
                  if (!dispatched) {
                    setRecoveryModalState({
                      open: true,
                      sectorId: incomingSecId,
                      sectorName: targetSecName,
                      reasonMessage: reasonText,
                    });
                  } else {
                    recoveryModalTimeoutRef.current = window.setTimeout(() => {
                      recoveryModalTimeoutRef.current = null;
                      if (saveGuardBlockedRef.current) {
                        setRecoveryModalState({
                          open: true,
                          sectorId: incomingSecId,
                          sectorName: targetSecName,
                          reasonMessage: reasonText,
                        });
                      }
                    }, 3500);
                  }
                });
              } else if (
                msg.hydrationStatus === 'hydrated' ||
                !isLikelyEmptyStarterEstate(liveMetrics) ||
                isIntentionalFresh
              ) {
                const wasBlocked = saveGuardBlockedRef.current;
                saveGuardBlockedRef.current = false;
                setSaveGuardBlocked(false);
                setRecoveryModalState(null);
                autoRecoveryAttemptedSigsRef.current.clear();
                if (msg.hydrationReason === 'resigned') {
                  tacticalAudio.play('save');
                  showToast('სამფლობელო აღდგა და ციფრული ხელმოწერა განახლდა!');
                } else if (wasBlocked && msg.hydrationStatus === 'hydrated') {
                  tacticalAudio.play('save');
                  showToast('სამფლობელო წარმატებით აღდგა სარეზერვო ასლიდან!');
                }
              }
            }

            if (me && restoredCameraSectorRef.current !== incomingSecId) {
              restoredCameraSectorRef.current = incomingSecId;
              centeredOnceRef.current = true;
              const rememberedCam =
                !isRaidingRef.current
                  ? pendingRestoreCamBySectorRef.current.get(incomingSecId) ??
                    loadLocalCameraForSector(incomingSecId)
                  : null;
              if (rememberedCam) {
                liveCameraRef.current = rememberedCam;
                setFocusTarget({
                  x: rememberedCam.gx,
                  y: rememberedCam.gy,
                  zoom: rememberedCam.zoom,
                  seq: Date.now(),
                });
              } else {
                setFocusTarget({ x: me.spawnX, y: me.spawnY, seq: Date.now() });
              }
              void syncUserProfile(user, me.color)
                .then((prof) => setUserProfile(prof))
                .catch(() => {});
            } else if (me && !centeredOnceRef.current) {
              centeredOnceRef.current = true;
              setFocusTarget({ x: me.spawnX, y: me.spawnY, seq: Date.now() });
            }
          } else if (msg.type === 'config:updated') {
            const safeParams = sanitizeParameters(msg.parameters);
            snapshotRef.current = { ...snapshotRef.current, parameters: safeParams };
            setSnapshot(snapshotRef.current);
          } else if (msg.type === 'raid:alert') {
            setRaidAlert({
              sectorId: msg.sectorId,
              attackerName: msg.attackerName,
            });
            tacticalAudio.playCue('battle_horn');
            showToast(
              `განგაში! ${msg.attackerName} თავს დაესხა თქვენს სამფლობელოს!`,
              'error',
            );
          } else if (msg.type === 'command:error') {
            showToast(msg.message, 'error');
            if (restoringBackupRef.current || saveGuardBlockedRef.current) {
              setRestoringBackup(false);
              const errSecId =
                snapshotRef.current.sectorId || activeSectorIdRef.current || DEFAULT_SECTOR_ID;
              const errSecName =
                snapshotRef.current.sectorName ||
                getSectorById(errSecId)?.name ||
                errSecId;
              void refreshMenuBackups(errSecId);
              setRecoveryModalState({
                open: true,
                sectorId: errSecId,
                sectorName: errSecName,
                reasonMessage: msg.message,
              });
            }
          } else if (msg.type === 'command:notice') {
            showToast(msg.message, 'info');
          }
        } catch (err) {
          console.error('WS parse error:', err);
        }
      };

      ws.onclose = () => {
        for (const [reqId, resolver] of pendingSaveResolversRef.current.entries()) {
          pendingSaveResolversRef.current.delete(reqId);
          resolver(null);
        }
        if (!cancelled) {
          reconnectTimerRef.current = window.setTimeout(connectSocket, 1800);
        }
      };
    };

    connectSocket();

    return () => {
      cancelled = true;
      if (recoveryModalTimeoutRef.current !== null) {
        window.clearTimeout(recoveryModalTimeoutRef.current);
        recoveryModalTimeoutRef.current = null;
      }
      for (const [reqId, resolver] of pendingSaveResolversRef.current.entries()) {
        pendingSaveResolversRef.current.delete(reqId);
        resolver(null);
      }
      if (reconnectTimerRef.current) {
        window.clearTimeout(reconnectTimerRef.current);
      }
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [
    user,
    showToast,
    refreshGlobalSectors,
    loadBestSavedEstate,
    loadRankedEstateCandidates,
    attemptAutoRecoveryForSector,
    refreshMenuBackups,
  ]);

  const currentPlayer = user ? snapshot.players[user.uid] : undefined;

  const isViewingHomeBase = Boolean(
    user &&
      !isRaiding &&
      (!snapshot.estateOwnerUid || snapshot.estateOwnerUid === user.uid) &&
      (!mySectorId || snapshot.sectorId === mySectorId),
  );

  const effectiveHomeUnitCounts = useMemo(() => {
    if (!isViewingHomeBase || !user) return syncedHomeUnitCounts;
    const counts: Record<string, number> = {};
    for (const ent of Object.values(snapshot.entities)) {
      if (ent.ownerUid !== user.uid || ent.entityType !== 'unit' || ent.hp <= 0) continue;
      counts[ent.moduleId] = (counts[ent.moduleId] ?? 0) + 1;
    }
    return counts;
  }, [isViewingHomeBase, user, snapshot.entities, syncedHomeUnitCounts]);

  const effectiveHomeResources = useMemo<ExpeditionSupplyBundle>(() => {
    if (!isViewingHomeBase || !currentPlayer) {
      return normalizeExpeditionSupplies(syncedHomeResources);
    }
    return normalizeExpeditionSupplies(currentPlayer.resources);
  }, [isViewingHomeBase, currentPlayer, syncedHomeResources]);

  const selectedEntities = useMemo(() => {
    const list: EntityInstance[] = [];
    for (const id of selectedIds) {
      const ent = snapshot.entities[id];
      if (ent) list.push(ent);
    }
    return list;
  }, [selectedIds, snapshot.entities]);

  // One-Time Identity, Kingdom Name & Alliances Handlers
  const ensureActiveProfile = useCallback(async (): Promise<UserProfileDoc | null> => {
    if (!user) return null;
    if (userProfile) return userProfile;
    const synced = await syncUserProfile(
      user,
      currentPlayer?.color ?? '#9E2A2B',
    ).catch(() => loadLocalUserProfile(user.uid));
    if (synced) setUserProfile(synced);
    return synced;
  }, [user, userProfile, currentPlayer?.color]);

  const handleOpenIdentityModal = () => {
    setIdentityError(null);
    setIdentityModalOpen(true);
    void ensureActiveProfile();
    void loadAllAlliancesFromFirestore().then(setAlliances).catch(() => {});
  };

  const handleSaveIdentity = async (
    newDisplayName: string,
    newKingdomName: string,
  ) => {
    if (!user) return;
    const profile = await ensureActiveProfile();
    if (!profile) return;
    setIdentityBusy(true);
    setIdentityError(null);
    try {
      const updated = await updatePlayerIdentityOneTime({
        uid: user.uid,
        currentProfile: profile,
        newDisplayName,
        newKingdomName,
        isAdmin: admin,
        mySectorId,
      });
      setUserProfile(updated);
      sendCommand({
        type: 'player:update_identity',
        displayName: updated.displayName,
        kingdomName: updated.kingdomName,
        allianceId: updated.allianceId ?? null,
        allianceName: updated.allianceName ?? null,
        allianceKingdomName: updated.allianceKingdomName ?? null,
      });
      tacticalAudio.play('save');
      showToast('სახელი და სამეფოს მონაცემები განახლდა.');
      setIdentityModalOpen(false);
      void refreshGlobalSectors();
    } catch (err) {
      setIdentityError(
        err instanceof Error ? err.message : 'მონაცემების შენახვა ვერ მოხერხდა.',
      );
    } finally {
      setIdentityBusy(false);
    }
  };

  const handleCreateAlliance = async (
    name: string,
    kingdomName: string,
    color: string,
  ) => {
    if (!user) return;
    const profile = await ensureActiveProfile();
    if (!profile) return;
    setIdentityBusy(true);
    setIdentityError(null);
    try {
      const { alliance, updatedProfile } = await createAllianceInFirestore({
        profile,
        name,
        kingdomName,
        color,
        mySectorId,
      });
      setUserProfile(updatedProfile);
      setAlliances((prev) => [alliance, ...prev]);
      sendCommand({
        type: 'player:update_identity',
        displayName: updatedProfile.displayName,
        kingdomName: updatedProfile.kingdomName,
        allianceId: updatedProfile.allianceId ?? null,
        allianceName: updatedProfile.allianceName ?? null,
        allianceKingdomName: updatedProfile.allianceKingdomName ?? null,
      });
      tacticalAudio.play('save');
      showToast(`ალიანსი „${alliance.name}“ შეიქმნა.`);
      void refreshGlobalSectors();
    } catch (err) {
      setIdentityError(
        err instanceof Error ? err.message : 'ალიანსის შექმნა ვერ მოხერხდა.',
      );
    } finally {
      setIdentityBusy(false);
    }
  };

  const handleJoinAlliance = async (alliance: AllianceRecord) => {
    if (!user) return;
    const profile = await ensureActiveProfile();
    if (!profile) return;
    setIdentityBusy(true);
    setIdentityError(null);
    try {
      const { alliance: nextAl, updatedProfile } = await joinAllianceInFirestore({
        alliance,
        profile,
        mySectorId,
      });
      setUserProfile(updatedProfile);
      setAlliances((prev) =>
        prev.map((a) => (a.id === nextAl.id ? nextAl : a)),
      );
      sendCommand({
        type: 'player:update_identity',
        displayName: updatedProfile.displayName,
        kingdomName: updatedProfile.kingdomName,
        allianceId: updatedProfile.allianceId ?? null,
        allianceName: updatedProfile.allianceName ?? null,
        allianceKingdomName: updatedProfile.allianceKingdomName ?? null,
      });
      tacticalAudio.play('save');
      showToast(`შეუერთდით ალიანსს „${nextAl.name}“.`);
      void refreshGlobalSectors();
    } catch (err) {
      setIdentityError(
        err instanceof Error ? err.message : 'ალიანსში გაწევრიანება ვერ მოხერხდა.',
      );
    } finally {
      setIdentityBusy(false);
    }
  };

  const handleLeaveAlliance = async (allianceId: string) => {
    if (!user) return;
    const profile = await ensureActiveProfile();
    if (!profile) return;
    setIdentityBusy(true);
    setIdentityError(null);
    try {
      const updatedProfile = await leaveAllianceInFirestore({
        allianceId,
        profile,
        mySectorId,
      });
      setUserProfile(updatedProfile);
      sendCommand({
        type: 'player:update_identity',
        displayName: updatedProfile.displayName,
        kingdomName: updatedProfile.kingdomName,
        allianceId: null,
        allianceName: null,
        allianceKingdomName: null,
      });
      tacticalAudio.play('click');
      showToast('დატოვეთ ალიანსი.');
      void refreshGlobalSectors();
    } catch (err) {
      setIdentityError(
        err instanceof Error ? err.message : 'ალიანსიდან გასვლა ვერ მოხერხდა.',
      );
    } finally {
      setIdentityBusy(false);
    }
  };

  const handleUpdateAlliance = async (
    alliance: AllianceRecord,
    name: string,
    kingdomName: string,
    color: string,
  ) => {
    if (!user) return;
    const profile = await ensureActiveProfile();
    if (!profile) return;
    setIdentityBusy(true);
    setIdentityError(null);
    try {
      const { alliance: nextAl, updatedProfile } =
        await updateAllianceKingdomInFirestore({
          alliance,
          profile,
          name,
          kingdomName,
          color,
          mySectorId,
        });
      setUserProfile(updatedProfile);
      setAlliances((prev) =>
        prev.map((a) => (a.id === nextAl.id ? nextAl : a)),
      );
      sendCommand({
        type: 'player:update_identity',
        displayName: updatedProfile.displayName,
        kingdomName: updatedProfile.kingdomName,
        allianceId: updatedProfile.allianceId ?? null,
        allianceName: updatedProfile.allianceName ?? null,
        allianceKingdomName: updatedProfile.allianceKingdomName ?? null,
      });
      tacticalAudio.play('save');
      showToast('ალიანსის სამეფო განახლდა.');
      void refreshGlobalSectors();
    } catch (err) {
      setIdentityError(
        err instanceof Error ? err.message : 'ალიანსის განახლება ვერ მოხერხდა.',
      );
    } finally {
      setIdentityBusy(false);
    }
  };

  // Global Map Handlers: Open, Claim 100-Slot Plot, Random Start, Village Road Upgrade, Enter Home, Launch Raid, Retreat
  const handleOpenGlobalMap = () => {
    setPendingBuildModuleId(null);
    setPendingRoadAction(null);
    setPendingRallyBuildingId(null);
    setPendingPatrolMode(false);
    setSelectedIds(new Set());
    setScreen('global_map');
    tacticalAudio.play('click');

    if (!isRaiding) {
      void persistOwnEstate({ toCloud: true, notify: false });
    }
    void refreshGlobalSectors();
  };

  const handleClaimSector = async (sector: GlobalSectorDef) => {
    if (!user) return;
    setGlobalMapBusy(true);
    try {
      const profile = (await ensureActiveProfile()) ?? {
        uid: user.uid,
        displayName: user.displayName || 'ფეოდალი',
        playerNameChanged: false,
        kingdomName: `${user.displayName || 'ფეოდალი'}-ს სამეფო`,
        kingdomNameChanged: false,
        houseColor: currentPlayer?.color ?? '#3B82F6',
        allianceId: null,
        allianceName: null,
        allianceKingdomName: null,
        homeSectorId: mySectorId,
        updatedAtMs: Date.now(),
      };

      const parsed = parseVillagePlotId(sector.id);
      if (parsed) {
        try {
          const { registry } = await claimVillagePlotInFirestore({
            villageId: parsed.villageId,
            slotIndex: parsed.slotIndex,
            profile,
          });
          setVillageRegistries((prev) => ({
            ...prev,
            [registry.villageId]: registry,
          }));
        } catch (err) {
          showToast(
            err instanceof Error ? err.message : 'ნაკვეთის დაკავება ვერ მოხერხდა.',
            'error',
          );
          void refreshGlobalSectors();
          return;
        }
      }

      // Relocation / new-game cleanup: delete all previous locations, village slots, sectors, and estates owned by this player
      const knownOldIds = [
        mySectorId,
        activeSectorId,
        profile.homeSectorId ?? null,
      ].filter((id): id is string => Boolean(id && id !== sector.id));

      const { releasedSectorIds, updatedVillages } =
        await releasePlayerOldLocationsInFirestore({
          uid: user.uid,
          keepSectorId: sector.id,
          knownOldSectorIds: knownOldIds,
          globalSectorsMap: globalSectors,
          villageRegistriesMap: villageRegistries,
        });

      // Clear any leftover local estate, vault, fog memory & camera cache on the newly claimed plot so relocation starts clean
      deleteEstateFromBrowser(sector.id);
      deleteLocalCameraForSector(sector.id);
      clearPersistedFogForSector(user.uid, sector.id);
      for (const oldId of releasedSectorIds) {
        clearPersistedFogForSector(user.uid, oldId);
      }
      setFogResetSeq((s) => s + 1);
      sectorWatermarkRef.current.delete(sector.id);
      recoveryCandidatesBySectorRef.current.delete(sector.id);
      autoRecoveryAttemptedSigsRef.current.clear();
      pendingIntentionalFreshSectorRef.current = sector.id;
      saveGuardBlockedRef.current = false;
      setSaveGuardBlocked(false);
      pendingRestoreCamBySectorRef.current.delete(sector.id);
      restoredCameraSectorRef.current = null;
      liveCameraRef.current = null;
      pendingFreshClaimCloudSyncRef.current = sector.id;
      lastCloudSaveMsRef.current = 0;

      if (Object.keys(updatedVillages).length > 0) {
        setVillageRegistries((prev) => ({
          ...prev,
          ...updatedVillages,
        }));
      }

      const newSectorRecord: GlobalSectorRecord = {
        sectorId: sector.id,
        regionId: sector.regionId,
        villageId: parsed?.villageId,
        slotIndex: parsed?.slotIndex,
        sectorName: sector.name,
        ownerUid: user.uid,
        ownerName: profile.displayName,
        kingdomName: profile.kingdomName,
        allianceId: profile.allianceId ?? null,
        allianceName: profile.allianceName ?? null,
        allianceKingdomName: profile.allianceKingdomName ?? null,
        houseColor: profile.houseColor || currentPlayer?.color || '#3B82F6',
        buildingsCount: 0,
        unitsCount: snapshot.parameters.general.startingWorkersCount || 10,
        defensePower: 20,
        underRaid: false,
        updatedAtMs: Date.now(),
      };

      setGlobalSectors((prev) => {
        const next = { ...prev };
        for (const oldId of releasedSectorIds) {
          delete next[oldId];
        }
        next[sector.id] = newSectorRecord;
        return next;
      });

      setMySectorId(sector.id);
      setActiveSectorId(sector.id);
      setIsRaiding(false);
      setRaidAlert(null);
      saveMyClaimedSectorId(user.uid, sector.id);

      const updatedProfile = await setUserHomeSectorInFirestore(user.uid, sector.id);
      if (updatedProfile) {
        setUserProfile(updatedProfile);
      } else {
        setUserProfile((prev) => (prev ? { ...prev, homeSectorId: sector.id } : prev));
      }

      sendCommand({
        type: 'estate:enter',
        sectorId: sector.id,
        regionId: sector.regionId,
        savedEstate: undefined,
        releaseSectorIds: releasedSectorIds,
        freshStart: true,
      });

      setMode('play');
      setScreen('world');
      showToast(
        releasedSectorIds.length > 0
          ? `გადასახლდით „${sector.name}“-ზე — ძველი სამფლობელო წაიშალა.`
          : `თქვენ დაიკავეთ „${sector.name}“.`,
      );
      tacticalAudio.play('save');

      void claimOrUpdateGlobalSectorInFirestore(newSectorRecord).catch(() => {});
    } finally {
      setGlobalMapBusy(false);
    }
  };

  const handleRandomStart = async () => {
    const picked = pickRandomAvailableVillageAndPlot(villageRegistries);
    const secDef: GlobalSectorDef = {
      id: picked.sectorId,
      regionId: picked.village.regionId,
      name: `${picked.village.name} · ნაკვეთი #${picked.slotIndex + 1}`,
      x: picked.village.x,
      y: picked.village.y,
      defaultSeed: picked.village.defaultSeed + picked.slotIndex * 17,
    };
    await handleClaimSector(secDef);
  };

  const handleUpgradeVillageRoad = async (
    villageId: string,
    nextTier: RoadTier,
  ) => {
    setGlobalMapBusy(true);
    try {
      const updated = await upgradeVillageGlobalRoadTier(villageId, nextTier);
      if (updated) {
        setVillageRegistries((prev) => ({ ...prev, [villageId]: updated }));
        tacticalAudio.play('save');
        showToast(`სოფლის გლობალური გზა განახლდა დონეზე ${nextTier}.`);
      }
    } finally {
      setGlobalMapBusy(false);
    }
  };

  const handleEnterMySector = async (sector: GlobalSectorDef) => {
    if (!user) return;
    setGlobalMapBusy(true);
    try {
      setIsRaiding(false);
      setActiveSectorId(sector.id);
      restoredCameraSectorRef.current = null;
      if (raidAlert?.sectorId === sector.id) {
        setRaidAlert(null);
      }
      const saved = await loadBestSavedEstate(sector.id).catch(() =>
        loadEstateFromBrowser(sector.id),
      );
      sendCommand({
        type: 'estate:enter',
        sectorId: sector.id,
        regionId: sector.regionId,
        savedEstate: saved ?? undefined,
      });
      setMode('play');
      setScreen('world');
      tacticalAudio.play('click');
    } finally {
      setGlobalMapBusy(false);
    }
  };

  const handleLaunchRaid = async (
    targetSector: GlobalSectorDef,
    raidForce: { moduleId: string; count: number }[],
    supplies: ExpeditionSupplyBundle,
    enterAfterDispatch = true,
  ) => {
    if (!user) return;
    const homeId = mySectorId || DEFAULT_SECTOR_ID;
    const homeDef = getSectorById(homeId);
    const homeCtx = resolveHierarchyContextForSector(homeId);
    const homeRegionId = homeDef?.regionId ?? homeCtx.region.id ?? DEFAULT_REGION_ID;
    setGlobalMapBusy(true);
    try {
      if (!isRaiding) {
        await persistOwnEstate({ toCloud: true, notify: false });
      }
      const [targetEstate, homeEstate] = await Promise.all([
        loadEstateFromFirestore(targetSector.id).catch(() =>
          loadEstateFromBrowser(targetSector.id),
        ),
        loadBestSavedEstate(homeId).catch(() => loadEstateFromBrowser(homeId)),
      ]);

      if (enterAfterDispatch) {
        setIsRaiding(true);
        setActiveSectorId(targetSector.id);
        restoredCameraSectorRef.current = null;
        setMode('play');
        setSelectedIds(new Set());
        setPendingBuildModuleId(null);
        setPendingRoadAction(null);
        setPendingRallyBuildingId(null);
        setPendingPatrolMode(false);
      }

      sendCommand({
        type: 'estate:raid',
        targetSectorId: targetSector.id,
        targetRegionId: targetSector.regionId,
        targetEstate: targetEstate ?? undefined,
        homeSectorId: homeId,
        homeRegionId,
        homeEstate: homeEstate ?? undefined,
        raidForce,
        supplies,
        enterAfterDispatch,
      });

      if (enterAfterDispatch) {
        setScreen('world');
      }
      tacticalAudio.play('combat');
    } finally {
      setGlobalMapBusy(false);
    }
  };

  const handleViewExpedition = async (exp: ExpeditionRecord) => {
    if (!user) return;
    setGlobalMapBusy(true);
    try {
      if (!isRaiding) {
        await persistOwnEstate({ toCloud: true, notify: false });
      }
      const targetEstate = await loadEstateFromFirestore(exp.targetSectorId).catch(
        () => loadEstateFromBrowser(exp.targetSectorId),
      );
      setIsRaiding(true);
      setActiveSectorId(exp.targetSectorId);
      restoredCameraSectorRef.current = null;
      setMode('play');
      setSelectedIds(new Set());
      setPendingBuildModuleId(null);
      setPendingRoadAction(null);
      setPendingRallyBuildingId(null);
      setPendingPatrolMode(false);
      sendCommand({
        type: 'estate:view_expedition',
        expeditionId: exp.id,
        targetEstate: targetEstate ?? undefined,
      });
      setScreen('world');
      tacticalAudio.play('click');
    } finally {
      setGlobalMapBusy(false);
    }
  };

  const handleSwitchToHomeView = async () => {
    if (!user) return;
    const homeId = mySectorId || DEFAULT_SECTOR_ID;
    const homeDef = getSectorById(homeId);
    const ctx = resolveHierarchyContextForSector(homeId);
    const secDef: GlobalSectorDef = homeDef ?? {
      id: homeId,
      regionId: ctx.region.id ?? DEFAULT_REGION_ID,
      name: `${ctx.village.name} · ნაკვეთი #${ctx.slotIndex + 1}`,
      x: ctx.village.x,
      y: ctx.village.y,
      defaultSeed: ctx.village.defaultSeed + ctx.slotIndex * 17,
    };
    await handleEnterMySector(secDef);
  };

  const handleRetreatExpedition = async (
    expeditionId?: string,
    returnToHomeView = true,
  ) => {
    if (!user) return;
    const homeId = mySectorId || DEFAULT_SECTOR_ID;
    const homeDef = getSectorById(homeId);
    const ctx = resolveHierarchyContextForSector(homeId);
    const homeEstate = await loadBestSavedEstate(homeId).catch(() =>
      loadEstateFromBrowser(homeId),
    );
    if (returnToHomeView) {
      restoredCameraSectorRef.current = null;
      setIsRaiding(false);
      setActiveSectorId(homeId);
      setSelectedIds(new Set());
      setPendingRoadAction(null);
      setPendingPatrolMode(false);
      setScreen('world');
    }
    sendCommand({
      type: 'estate:retreat',
      expeditionId,
      homeSectorId: homeId,
      homeRegionId: homeDef?.regionId ?? ctx.region.id ?? DEFAULT_REGION_ID,
      homeEstate: homeEstate ?? undefined,
      returnToHomeView,
    });
    tacticalAudio.play('click');
  };

  const handleRetreatHome = async () => {
    await handleRetreatExpedition(undefined, true);
  };

  const handleDefendHomeEstate = async () => {
    if (!raidAlert) return;
    const ctx = resolveHierarchyContextForSector(raidAlert.sectorId);
    const secDef =
      getSectorById(raidAlert.sectorId) ?? {
        id: raidAlert.sectorId,
        regionId: ctx.region.id,
        name: `${ctx.village.name} · ნაკვეთი #${ctx.slotIndex + 1}`,
        x: ctx.village.x,
        y: ctx.village.y,
        defaultSeed: ctx.village.defaultSeed + ctx.slotIndex * 17,
      };
    await handleEnterMySector(secDef);
  };

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    const desktop = getDesktopBridge();
    if (desktop) {
      setDesktopBrowserAuthPending(true);
      try {
        const result = await desktop.signInWithGoogle();
        if (result.canceled) {
          return;
        }
        if (!result.ok || (!result.idToken && !result.accessToken)) {
          setAuthError(result.error || 'Google ავტორიზაცია ვერ შესრულდა.');
          return;
        }
        const credential = result.accessToken
          ? GoogleAuthProvider.credential(null, result.accessToken)
          : GoogleAuthProvider.credential(result.idToken ?? null, null);
        await signInWithCredential(auth, credential);
        tacticalAudio.play('save');
      } catch (err) {
        setAuthError(
          err instanceof Error
            ? err.message
            : 'Google ავტორიზაცია ვერ შესრულდა.',
        );
      } finally {
        setDesktopBrowserAuthPending(false);
      }
      return;
    }

    try {
      await signInWithPopup(auth, googleProvider);
      tacticalAudio.play('save');
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Google ავტორიზაცია ვერ შესრულდა.';
      if (msg.includes('auth/unauthorized-domain')) {
        setAuthError(
          'ეს მისამართი არ არის დამატებული Firebase Authorized Domains-ში (auth/unauthorized-domain). განაახლეთ აპლიკაცია ან გახსენით ავტორიზებული ვერსიიდან.',
        );
      } else {
        setAuthError(msg);
      }
    }
  };

  const handleReopenDesktopBrowserAuth = async () => {
    await getDesktopBridge()?.reopenGoogleSignInBrowser();
  };

  const handleCancelDesktopBrowserAuth = async () => {
    await getDesktopBridge()?.cancelGoogleSignIn();
    setDesktopBrowserAuthPending(false);
  };

  const handleSignOut = async () => {
    setGameMenuOpen(false);
    await persistOwnEstate({ toCloud: true, notify: false });
    await signOut(auth);
    setSelectedIds(new Set());
    setPendingBuildModuleId(null);
    setPendingRallyBuildingId(null);
    setIsRaiding(false);
    setActiveExpeditions([]);
    setSyncedHomeUnitCounts({});
    setSyncedHomeResources(createEmptyResources());
    setRaidAlert(null);
    setScreen('title');
  };

  const handleExitToTitle = useCallback(() => {
    setGameMenuOpen(false);
    setPendingBuildModuleId(null);
    setPendingRoadAction(null);
    setBridgePlacement({ active: false, bankA: null, bankB: null, material: 'wood' });
    setPendingRallyBuildingId(null);
    setPendingPatrolMode(false);
    if (!isRaidingRef.current) {
      void persistOwnEstate({ toCloud: true, notify: false });
    }
    setScreen('title');
    tacticalAudio.play('click');
  }, [persistOwnEstate]);

  const handleFocusSelection = useCallback(() => {
    if (selectedEntities.length === 0) return;
    let sumX = 0;
    let sumY = 0;
    for (const ent of selectedEntities) {
      sumX += ent.x;
      sumY += ent.y;
    }
    setFocusTarget({
      x: sumX / selectedEntities.length,
      y: sumY / selectedEntities.length,
      seq: Date.now(),
    });
    tacticalAudio.play('click');
  }, [selectedEntities]);

  const handleSelectAllMyWorkers = () => {
    if (!user) return;
    const workerIds = Object.values(snapshot.entities)
      .filter(
        (e) =>
          e.ownerUid === user.uid &&
          e.entityType === 'unit' &&
          !e.isPermanentEditorElement &&
          snapshot.parameters.units[e.moduleId]?.canBuild,
      )
      .map((e) => e.id);
    setPendingRallyBuildingId(null);
    setSelectedIds(new Set(workerIds));
    tacticalAudio.play('click');
  };

  const handleSelectIdleMyWorkers = () => {
    if (!user) return;
    const idleIds = Object.values(snapshot.entities)
      .filter(
        (e) =>
          e.ownerUid === user.uid &&
          e.entityType === 'unit' &&
          !e.isPermanentEditorElement &&
          snapshot.parameters.units[e.moduleId]?.canBuild &&
          e.targetX == null &&
          e.targetY == null &&
          !e.targetEntityId &&
          !e.buildTargetId &&
          !e.buildBridgeTargetId &&
          !e.buildRoadTargetId &&
          !e.sowFarmTargetId &&
          !e.repairTargetId &&
          !e.gatherTile &&
          !e.gatherFarmId &&
          !e.dropoffTargetId &&
          !e.dropoffInsideBuildingId,
      )
      .map((e) => e.id);
    setPendingRallyBuildingId(null);
    if (idleIds.length === 0) {
      showToast('უსაქმური გლეხი არ არის.');
      return;
    }
    setSelectedIds(new Set(idleIds));
    tacticalAudio.play('click');
  };

  // Left click on map (Play mode OR Admin Map Editor mode)
  const handleTileLeftClick = async (
    gx: number,
    gy: number,
    clickedEntity: EntityInstance | null,
    shiftKey: boolean,
  ) => {
    if (!user) return;

    // 1. ADMIN MAP EDITOR ACTIONS (Strictly guarded & only when Map Editor is explicitly enabled!)
    if (mode === 'editor' && admin && mapEditorEnabled) {
      if (editorState.tool === 'paint_terrain') {
        const nextOverrides: Record<string, typeof editorState.terrain> = {
          ...snapshot.terrainOverrides,
        };
        if (isOreDepositTerrain(editorState.terrain)) {
          // Ore deposits for mines are always 4-tile (2x2) blocks
          const ox = Math.min(gx, Math.max(0, snapshot.mapWidth - 2));
          const oy = Math.min(gy, Math.max(0, snapshot.mapHeight - 2));
          nextOverrides[tileKey(ox, oy)] = editorState.terrain;
          nextOverrides[tileKey(ox + 1, oy)] = editorState.terrain;
          nextOverrides[tileKey(ox, oy + 1)] = editorState.terrain;
          nextOverrides[tileKey(ox + 1, oy + 1)] = editorState.terrain;
        } else {
          nextOverrides[tileKey(gx, gy)] = editorState.terrain;
        }
        setSavingBusy(true);
        try {
          await ensureWorldMapExists(
            user.uid,
            snapshot.mapWidth,
            snapshot.mapHeight,
            nextOverrides,
          );
          sendCommand({
            type: 'admin:sync_terrain',
            terrainOverrides: nextOverrides,
          });
          tacticalAudio.play('save');
        } catch (err) {
          showToast(
            err instanceof Error ? err.message : 'რელიეფის შენახვა ვერ მოხერხდა.',
            'error',
          );
        } finally {
          setSavingBusy(false);
        }
        return;
      }

      if (editorState.tool === 'delete_entity') {
        if (!clickedEntity || !clickedEntity.isPermanentEditorElement) {
          showToast('წასაშლელად დააკლიკე რედაქტორიდან დამატებულ ელემენტზე.', 'error');
          return;
        }
        const rawId = clickedEntity.id.replace(/^perm_/, '');
        await handleDeletePermanentElement(rawId);
        return;
      }

      const newId = `el_${Date.now().toString(36)}_${Math.floor(Math.random() * 999)}`;
      const element: PermanentMapElement = {
        id: newId,
        moduleId: editorState.moduleId,
        entityType: editorState.entityType,
        faction: editorState.faction,
        gender:
          editorState.entityType === 'unit' && editorState.moduleId === 'worker'
            ? editorState.gender
            : 'none',
        gridX: gx,
        gridY: gy,
        createdBy: user.uid,
      };

      if (element.faction === 'enemy') {
        sendCommand({
          type: 'admin:sync_editor_element',
          action: 'upsert',
          element,
        });
        tacticalAudio.play('save');
        showToast('მტრის ელემენტი ჩაისვა მიმდინარე სესიაში (მუდმივად არ ინახება).');
        return;
      }

      setSavingBusy(true);
      try {
        await savePermanentElementToFirestore(
          user.uid,
          element,
          snapshot.mapWidth,
          snapshot.mapHeight,
          snapshot.terrainOverrides,
        );
        setPermanentElements((prev) => [...prev, element]);
        sendCommand({
          type: 'admin:sync_editor_element',
          action: 'upsert',
          element,
        });
        tacticalAudio.play('save');
        showToast('ელემენტი სამუდამოდ შეინახა რუკაზე.');
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'ელემენტის შენახვა ვერ მოხერხდა.',
          'error',
        );
      } finally {
        setSavingBusy(false);
      }
      return;
    }

    // 2.0 PLAY MODE: Multi-Waypoint A -> B -> C -> D ... Line Blueprint (Roads & Walls)
    if (linePlacement.active) {
      const rx = Math.round(gx);
      const ry = Math.round(gy);
      tacticalAudio.play('click');
      setLinePlacement((prev) => {
        const last = prev.waypoints[prev.waypoints.length - 1];
        if (last && last.x === rx && last.y === ry) {
          return prev;
        }
        if (prev.waypoints.length >= 24) {
          return prev;
        }
        return {
          ...prev,
          waypoints: [...prev.waypoints, { x: rx, y: ry }],
        };
      });
      return;
    }

    // 2. PLAY MODE: Instant placement for regular buildings; Pin -> Confirm ONLY for gates, towers & walls
    if (pendingBuildModuleId) {
      const rx = Math.round(gx);
      const ry = Math.round(gy);
      const isGatePending = Boolean(
        snapshot.parameters.buildings[pendingBuildModuleId]?.isGate,
      );
      const requestedOrient =
        isGatePending && pendingGateOrientation !== 'auto'
          ? pendingGateOrientation
          : undefined;
      const check = validateBuildingPlacementShared({
        gx: rx,
        gy: ry,
        buildingModuleId: pendingBuildModuleId,
        mapWidth: snapshot.mapWidth,
        mapHeight: snapshot.mapHeight,
        terrainOverrides: snapshot.terrainOverrides,
        entities: snapshot.entities,
        params: snapshot.parameters,
        mapSeed: snapshot.mapSeed,
        regionId: snapshot.regionId,
        sectorId: snapshot.sectorId,
        orientation: requestedOrient,
        ownerUid: user.uid,
      });

      if (requiresBuildConfirmation(pendingBuildModuleId, snapshot.parameters)) {
        const pinX = check.snappedGx ?? rx;
        const pinY = check.snappedGy ?? ry;
        setPendingBuildTile({ x: pinX, y: pinY });
        tacticalAudio.play('click');
        return;
      }

      // Regular building: place immediately without confirmation step!
      if (!check.ok) {
        showToast(check.error ?? 'აქ მშენებლობა შეუძლებელია.', 'error');
        return;
      }
      const workerIds = selectedEntities
        .filter(
          (ent) =>
            ent.ownerUid === user.uid &&
            ent.entityType === 'unit' &&
            snapshot.parameters.units[ent.moduleId]?.canBuild,
        )
        .map((ent) => ent.id);
      const finalModuleId =
        pendingBuildModuleId === UNIFIED_MINE_BUILD_ID
          ? check.resolvedModuleId ?? UNIFIED_MINE_BUILD_ID
          : pendingBuildModuleId;
      sendCommand({
        type: 'command:build',
        workerIds,
        buildingModuleId: finalModuleId,
        gridX: check.snappedGx ?? rx,
        gridY: check.snappedGy ?? ry,
      });
      tacticalAudio.play('build');
      if (!shiftKey) {
        setPendingBuildModuleId(null);
        setPendingBuildTile(null);
        setPendingGateOrientation('auto');
      }
      return;
    }

    // 2a. PLAY MODE: Pending Road Build / Upgrade / Delete
    if (pendingRoadAction) {
      const workerIds = selectedEntities
        .filter(
          (e) =>
            e.ownerUid === user.uid &&
            e.entityType === 'unit' &&
            snapshot.parameters.units[e.moduleId]?.canBuild,
        )
        .map((e) => e.id);
      sendCommand({
        type: 'command:manage_road',
        action: pendingRoadAction,
        gridX: gx,
        gridY: gy,
        workerIds,
      });
      tacticalAudio.play('build');
      return;
    }

    // 2a-bridge. PLAY MODE: Sectional Bank-to-Bank Bridge Blueprint Placement
    if (bridgePlacement.active) {
      const mapSeed = snapshot.mapSeed ?? snapshot.parameters.mapGeneration?.seed ?? 1011;
      const getT = (tx: number, ty: number) =>
        getEffectiveTerrainAt(
          tx,
          ty,
          snapshot.mapWidth,
          snapshot.mapHeight,
          snapshot.terrainOverrides,
          mapSeed,
          snapshot.parameters.mapGeneration,
          snapshot.regionId,
          snapshot.sectorId,
        );
      const isBlockedByBuilding = (tx: number, ty: number) =>
        Object.values(snapshot.entities).some((ent) => {
          if (ent.entityType !== 'building') return false;
          const cells = getEntityFootprintCells(
            Math.round(ent.x),
            Math.round(ent.y),
            snapshot.parameters.buildings[ent.moduleId],
            ent.orientation,
          );
          return cells.some(
            (c) => Math.abs(tx - c.x) <= 0.65 && Math.abs(ty - c.y) <= 0.65,
          );
        });

      const rx = Math.round(gx);
      const ry = Math.round(gy);
      if (!bridgePlacement.bankA) {
        const okBankA =
          isValidBridgeBankTerrain(getT(rx, ry)) &&
          isTileAdjacentToRiver(rx, ry, snapshot.mapWidth, snapshot.mapHeight, getT) &&
          !isBlockedByBuilding(rx, ry);
        if (!okBankA) {
          showToast('აირჩიე მდინარის მშრალი ნაპირი (წყალთან მიმდებარე).', 'error');
          return;
        }
        tacticalAudio.play('click');
        setBridgePlacement((prev) => ({
          ...prev,
          bankA: { x: rx, y: ry },
          bankB: null,
        }));
        return;
      }

      const plan = planBridgeBlueprint({
        bankAX: bridgePlacement.bankA.x,
        bankAY: bridgePlacement.bankA.y,
        targetX: rx,
        targetY: ry,
        material: bridgePlacement.material,
        ownerUid: user.uid,
        mapW: snapshot.mapWidth,
        mapH: snapshot.mapHeight,
        getTerrainAt: getT,
        existingBridges: snapshot.bridges ?? [],
        isBlockedByBuilding,
        params: snapshot.parameters,
      });

      if (!plan.valid || !plan.preview) {
        showToast(plan.reason || 'მეორე ნაპირს სწორად უნდა მიებას.', 'error');
        return;
      }

      tacticalAudio.play('click');
      setBridgePlacement((prev) => ({
        ...prev,
        bankB: plan.preview!.bankB,
      }));
      return;
    }

    // 2b. PLAY MODE: Pending Rally Point placement
    if (pendingRallyBuildingId) {
      const clickedFarmId =
        clickedEntity &&
        clickedEntity.entityType === 'building' &&
        clickedEntity.ownerUid === user.uid &&
        clickedEntity.completed &&
        clickedEntity.moduleId === 'farm'
          ? clickedEntity.id
          : null;
      sendCommand({
        type: 'command:set_rally_point',
        buildingEntityId: pendingRallyBuildingId,
        targetX: gx,
        targetY: gy,
        farmEntityId: clickedFarmId,
      });
      tacticalAudio.play('click');
      setSelectedIds((prev) =>
        prev.has(pendingRallyBuildingId) ? prev : new Set([pendingRallyBuildingId]),
      );
      setPendingRallyBuildingId(null);
      return;
    }

    // 2c. PLAY MODE: Pending Patrol destination click
    if (pendingPatrolMode) {
      const myUnitIds = selectedEntities
        .filter((e) => e.ownerUid === user.uid && e.entityType === 'unit')
        .map((e) => e.id);
      if (myUnitIds.length > 0) {
        sendCommand({
          type: 'command:patrol',
          unitIds: myUnitIds,
          targetX: gx,
          targetY: gy,
        });
        tacticalAudio.play('click');
      }
      setPendingPatrolMode(false);
      return;
    }

    // 3. PLAY MODE: Select / multi-select entity or inspect a Bridge
    setPendingRallyBuildingId(null);
    setPendingPatrolMode(false);
    setPendingRoadAction(null);
    if (clickedEntity) {
      setSelectedBridgeId(null);
      setConfirmDemolishBridgeId(null);
      tacticalAudio.play('click');
      if (shiftKey) {
        setSelectedIds((prev) => {
          const next = new Set(prev);
          if (next.has(clickedEntity.id)) {
            next.delete(clickedEntity.id);
          } else {
            next.add(clickedEntity.id);
          }
          return next;
        });
      } else {
        setSelectedIds(new Set([clickedEntity.id]));
      }
    } else {
      const clickedBridge = pickBridgeAtGrid(gx, gy, snapshot.bridges);
      if (clickedBridge) {
        tacticalAudio.play('click');
        setSelectedIds(new Set());
        setSelectedBridgeId(clickedBridge.id);
        setConfirmDemolishBridgeId(null);
      } else {
        setSelectedIds(new Set());
        setSelectedBridgeId(null);
        setConfirmDemolishBridgeId(null);
      }
    }
  };

  // Right click in Play mode: Smart RTS context order
  const handleTileRightClick = (
    gx: number,
    gy: number,
    clickedEntity: EntityInstance | null,
  ) => {
    if (!user || mode === 'editor') return;

    if (linePlacement.active) {
      if (linePlacement.waypoints.length > 0) {
        setLinePlacement((prev) => ({
          ...prev,
          waypoints: prev.waypoints.slice(0, -1),
        }));
        if (linePlacement.waypoints.length <= 1) {
          setLineBlueprintPlan(null);
        }
        tacticalAudio.play('click');
      } else {
        setLinePlacement((prev) => ({ ...prev, active: false, waypoints: [] }));
        setLineBlueprintPlan(null);
        setPendingBuildModuleId(null);
        setPendingRoadAction(null);
        tacticalAudio.play('click');
      }
      return;
    }
    if (pendingBuildModuleId) {
      if (pendingBuildTile) {
        setPendingBuildTile(null);
      } else {
        setPendingBuildModuleId(null);
        setPendingGateOrientation('auto');
      }
      return;
    }
    if (pendingRoadAction) {
      setPendingRoadAction(null);
      return;
    }
    if (bridgePlacement.active) {
      if (bridgePlacement.bankB) {
        setBridgePlacement((prev) => ({ ...prev, bankB: null }));
      } else if (bridgePlacement.bankA) {
        setBridgePlacement((prev) => ({ ...prev, bankA: null, bankB: null }));
      } else {
        setBridgePlacement({ active: false, bankA: null, bankB: null, material: 'wood' });
      }
      return;
    }
    if (pendingRallyBuildingId) {
      setPendingRallyBuildingId(null);
      return;
    }
    if (pendingPatrolMode) {
      const myPatrolIds = selectedEntities
        .filter((e) => e.ownerUid === user.uid && e.entityType === 'unit')
        .map((e) => e.id);
      if (myPatrolIds.length > 0) {
        sendCommand({
          type: 'command:patrol',
          unitIds: myPatrolIds,
          targetX: gx,
          targetY: gy,
        });
        tacticalAudio.playCue('unit_move');
      }
      setPendingPatrolMode(false);
      return;
    }

    const myUnitIds = selectedEntities
      .filter((e) => e.ownerUid === user.uid && e.entityType === 'unit')
      .map((e) => e.id);

    if (myUnitIds.length === 0) {
      const selectedHallOrBarracks = selectedEntities.find(
        (e) =>
          e.entityType === 'building' &&
          e.ownerUid === user.uid &&
          e.completed &&
          (snapshot.parameters.buildings[e.moduleId]?.trainsUnits.length ?? 0) > 0,
      );
      if (selectedHallOrBarracks) {
        const clickedFarmId =
          clickedEntity &&
          clickedEntity.entityType === 'building' &&
          clickedEntity.ownerUid === user.uid &&
          clickedEntity.completed &&
          clickedEntity.moduleId === 'farm'
            ? clickedEntity.id
            : null;
        sendCommand({
          type: 'command:set_rally_point',
          buildingEntityId: selectedHallOrBarracks.id,
          targetX: gx,
          targetY: gy,
          farmEntityId: clickedFarmId,
        });
        tacticalAudio.play('click');
      }
      return;
    }

    // 1. Right click on hostile entity → Attack
    if (clickedEntity && clickedEntity.ownerUid !== user.uid) {
      const rel = resolveDiplomaticRelation(
        clickedEntity,
        user.uid,
        snapshot.players,
      );
      if (rel === 'ally') {
        showToast('მოკავშირეზე შეტევა შეუძლებელია.', 'error');
        return;
      }
      sendCommand({
        type: 'command:attack',
        unitIds: myUnitIds,
        targetEntityId: clickedEntity.id,
      });
      tacticalAudio.play('combat');
      return;
    }

    const myWorkers = selectedEntities.filter(
      (e) =>
        e.ownerUid === user.uid &&
        e.entityType === 'unit' &&
        snapshot.parameters.units[e.moduleId]?.canBuild,
    );
    const myWorkerIds = myWorkers.map((e) => e.id);

    // 1.5 Right click on an unfinished bridge with workers → Assign workers to build bridge from riverbank
    if (!clickedEntity && myWorkerIds.length > 0) {
      const targetBridge = pickBridgeAtGrid(gx, gy, snapshot.bridges);
      if (targetBridge && !targetBridge.completed) {
        sendCommand({
          type: 'command:assign_bridge_builder',
          workerIds: myWorkerIds,
          bridgeId: targetBridge.id,
        });
        tacticalAudio.play('build');
        return;
      }
    }

    // 2. Right click on own building with workers → Build / Repair / Harvest Farm / Return Cargo
    if (
      clickedEntity &&
      clickedEntity.ownerUid === user.uid &&
      clickedEntity.entityType === 'building' &&
      myWorkerIds.length > 0
    ) {
      if (!clickedEntity.completed) {
        sendCommand({
          type: 'command:assign_builder',
          workerIds: myWorkerIds,
          buildingEntityId: clickedEntity.id,
        });
        tacticalAudio.play('build');
        return;
      }

      if (clickedEntity.hp < clickedEntity.maxHp) {
        sendCommand({
          type: 'command:repair',
          workerIds: myWorkerIds,
          buildingEntityId: clickedEntity.id,
        });
        tacticalAudio.play('build');
        return;
      }

      if (clickedEntity.moduleId === 'farm') {
        sendCommand({
          type: 'command:gather_building',
          unitIds: myWorkerIds,
          buildingEntityId: clickedEntity.id,
        });
        tacticalAudio.playCue('unit_move');
        return;
      }

      const bDef = snapshot.parameters.buildings[clickedEntity.moduleId];
      if (bDef?.isDropoff) {
        const carryingIds = myWorkers
          .filter((w) => (w.carriedAmount ?? 0) > 0)
          .map((w) => w.id);
        if (carryingIds.length > 0) {
          sendCommand({
            type: 'command:return_cargo',
            workerIds: carryingIds,
            dropoffEntityId: clickedEntity.id,
          });
          tacticalAudio.playCue('unit_move');
          return;
        }
      }
    }

    // 3. Right click on forest/quarry with workers → Chop wood / Mine stone
    const terrain = getEffectiveTerrainAt(
      gx,
      gy,
      snapshot.mapWidth,
      snapshot.mapHeight,
      snapshot.terrainOverrides,
      snapshot.mapSeed,
      snapshot.parameters.mapGeneration,
      snapshot.regionId,
      snapshot.sectorId,
    );
    if (myWorkerIds.length > 0 && (terrain === 'forest' || terrain === 'quarry')) {
      sendCommand({
        type: 'command:gather',
        unitIds: myWorkerIds,
        tileX: gx,
        tileY: gy,
      });
      tacticalAudio.playCue('unit_move');
      return;
    }

    // 4. Right click on ore deposit with workers → Inform that matching Mine is required
    if (myWorkerIds.length > 0 && isOreDepositTerrain(terrain)) {
      const oreName = snapshot.parameters.terrain[terrain]?.name ?? 'მადანი';
      showToast(
        `${oreName} მოიპოვება მხოლოდ შესაბამისი შახტით — ააშენე მაღარო ზედ.`,
        'error',
      );
      return;
    }

    // 5. Default: Move units
    sendCommand({
      type: 'command:move',
      unitIds: myUnitIds,
      targetX: gx,
      targetY: gy,
    });
    tacticalAudio.playCue('unit_move');
  };

  const handleDeletePermanentElement = async (elementId: string) => {
    if (!admin) return;
    setSavingBusy(true);
    try {
      await deletePermanentElementFromFirestore(elementId);
      const removed = permanentElements.find((e) => e.id === elementId);
      setPermanentElements((prev) => prev.filter((e) => e.id !== elementId));
      sendCommand({
        type: 'admin:sync_editor_element',
        action: 'delete',
        element: removed ?? {
          id: elementId,
          moduleId: 'samamasakhliso',
          entityType: 'building',
          faction: 'neutral',
          gender: 'none',
          gridX: 0,
          gridY: 0,
          createdBy: user?.uid ?? '',
        },
      });
      tacticalAudio.play('click');
      showToast('ელემენტი სამუდამოდ წაიშალა რუკიდან.');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'წაშლა ვერ შესრულდა.',
        'error',
      );
    } finally {
      setSavingBusy(false);
    }
  };

  const formatCloudSaveFailure = (err: unknown): { isTimeout: boolean; detail: string } => {
    const raw = err instanceof Error ? err.message : String(err);
    let msg = raw;
    try {
      const parsed = JSON.parse(raw) as { error?: string };
      if (parsed && typeof parsed.error === 'string') {
        msg = parsed.error;
      }
    } catch {
      // keep raw message
    }
    const lower = msg.toLowerCase();
    const isTimeout =
      lower.includes('timed out') ||
      lower.includes('offline') ||
      lower.includes('unavailable') ||
      lower.includes('deadline');
    return { isTimeout, detail: msg };
  };

  const handleSaveParameters = async (nextParams: GameParameters) => {
    if (!user || !admin) return;
    const cleanParams = sanitizeParameters(nextParams);
    setSavingBusy(true);
    sendCommand({ type: 'admin:update_config', parameters: cleanParams });
    try {
      await saveLiveGameConfigToFirestore(user.uid, cleanParams);
      tacticalAudio.play('save');
      showToast('პარამეტრები შენახულია და გამოყენებულია სამყაროში.');
    } catch (err) {
      const { isTimeout, detail } = formatCloudSaveFailure(err);
      showToast(
        isTimeout
          ? 'პარამეტრები ჩაირთო თამაშში და შეინახა ლოკალურად, თუმცა ღრუბლოვან ბაზასთან კავშირი დაგვიანდა.'
          : `პარამეტრები ჩაირთო ლოკალურად, ღრუბლოვანი შენახვა ვერ მოხერხდა: ${detail}`,
        'error',
      );
    } finally {
      setSavingBusy(false);
    }
  };

  const handleRegenerateMap = async (nextParams: GameParameters, newSeed?: number) => {
    if (!user || !admin) return;
    const seedToUse = newSeed ?? Math.floor(1000 + Math.random() * 899999);
    const updatedParams: GameParameters = sanitizeParameters({
      ...nextParams,
      mapGeneration: {
        ...nextParams.mapGeneration,
        seed: seedToUse,
      },
    });
    setSavingBusy(true);
    sendCommand({ type: 'admin:update_config', parameters: updatedParams });
    sendCommand({ type: 'admin:regenerate_map', seed: seedToUse });
    try {
      await saveLiveGameConfigToFirestore(user.uid, updatedParams);
      tacticalAudio.play('save');
      showToast(`რუკა ხელახლა დაგენერირდა (Seed: ${seedToUse}).`);
    } catch (err) {
      const { isTimeout, detail } = formatCloudSaveFailure(err);
      showToast(
        isTimeout
          ? `რუკა დაგენერირდა (Seed: ${seedToUse}) და შეინახა ლოკალურად — ღრუბლოვანი ბაზა დაგვიანდა.`
          : `რუკა დაგენერირდა, მაგრამ ღრუბლოვანი შენახვა ვერ მოხერხდა: ${detail}`,
        'error',
      );
    } finally {
      setSavingBusy(false);
    }
  };

  const handleEvaluateCouncil = async () => {
    if (!user || !currentPlayer) return;
    setCouncilLoading(true);
    setCouncilError(null);
    try {
      const all = Object.values(snapshot.entities);
      const buildings: Record<string, number> = {};
      const units: Record<string, number> = {};
      let enemyUnitsCount = 0;
      let enemyBuildingsCount = 0;

      for (const e of all) {
        if (e.ownerUid === user.uid) {
          if (e.entityType === 'building') {
            buildings[e.moduleId] = (buildings[e.moduleId] ?? 0) + 1;
          } else {
            units[e.moduleId] = (units[e.moduleId] ?? 0) + 1;
          }
        } else if (e.faction === 'enemy' || e.faction === 'player') {
          if (e.entityType === 'unit') enemyUnitsCount++;
          else enemyBuildingsCount++;
        }
      }

      const idToken = await user.getIdToken();
      const resp = await fetch('/api/decisions/evaluate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          mode,
          playerName: currentPlayer.displayName,
          resources: currentPlayer.resources,
          buildings,
          units,
          enemyUnitsCount,
          enemyBuildingsCount,
          onlinePlayersCount: Object.values(snapshot.players).filter(
            (p) => p.connected,
          ).length,
          mapPermanentElementsCount: permanentElements.length,
        }),
      });

      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || 'სავაზირეო შეფასება ვერ შესრულდა.');
      }
      setCouncilResult(data as CouncilEvaluationResult);
      tacticalAudio.play('save');
    } catch (err) {
      setCouncilError(
        err instanceof Error ? err.message : 'შეფასების შეცდომა.',
      );
    } finally {
      setCouncilLoading(false);
    }
  };

  const onlineCount = Object.values(snapshot.players).filter(
    (p) => p.connected,
  ).length;

  useEffect(() => {
    const onGlobalKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (storageModalOpen) {
          e.preventDefault();
          setStorageModalOpen(false);
          return;
        }
        if (identityModalOpen) {
          e.preventDefault();
          setIdentityModalOpen(false);
          return;
        }
        if (screen === 'world' && user) {
          e.preventDefault();
          if (gameMenuOpen) {
            setGameMenuOpen(false);
            tacticalAudio.play('click');
            return;
          }
          if (
            linePlacement.active ||
            pendingBuildModuleId ||
            pendingRoadAction ||
            bridgePlacement.active ||
            pendingRallyBuildingId ||
            pendingPatrolMode
          ) {
            setLinePlacement((prev) => ({
              ...prev,
              active: false,
              waypoints: [],
            }));
            setLineBlueprintPlan(null);
            setPendingBuildModuleId(null);
            setPendingBuildTile(null);
            setPendingGateOrientation('auto');
            setPendingRoadAction(null);
            setBridgePlacement({ active: false, bankA: null, bankB: null, material: 'wood' });
            setPendingRallyBuildingId(null);
            setPendingPatrolMode(false);
            tacticalAudio.play('click');
            return;
          }
          setGameMenuOpen(true);
          tacticalAudio.play('click');
        }
        return;
      }

      if (screen !== 'world' || !user) return;
      if (storageModalOpen || identityModalOpen || gameMenuOpen) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      const targetEl = e.target as HTMLElement | null;
      if (
        targetEl instanceof HTMLInputElement ||
        targetEl instanceof HTMLTextAreaElement ||
        targetEl instanceof HTMLSelectElement ||
        targetEl?.isContentEditable
      ) {
        return;
      }

      if (
        (e.ctrlKey || e.metaKey) &&
        (e.code === 'KeyP' || e.key === 'p' || e.key === 'P' || e.key === 'პ')
      ) {
        e.preventDefault();
        handleSelectIdleMyWorkers();
        return;
      }

      if (e.code === 'Delete' || e.key === 'Delete' || e.key === 'Del') {
        if (selectedEntities.length > 0) {
          e.preventDefault();
          const entityIds = selectedEntities.map((ent) => ent.id);
          sendCommand({ type: 'command:destroy_entities', entityIds });
          setSelectedIds(new Set());
          tacticalAudio.play('click');
        }
        return;
      }

      if (e.ctrlKey || e.metaKey || e.altKey) return;

      if (
        pendingBuildModuleId &&
        Boolean(snapshotRef.current.parameters.buildings[pendingBuildModuleId]?.isGate) &&
        (e.code === 'KeyR' || e.key === 'r' || e.key === 'R' || e.key === 'რ')
      ) {
        e.preventDefault();
        setPendingGateOrientation((prev) =>
          prev === 'ew'
            ? 'horiz'
            : prev === 'horiz'
              ? 'ns'
              : prev === 'ns'
                ? 'vert'
                : 'ew',
        );
        tacticalAudio.play('click');
        return;
      }

      if (
        pendingBuildModuleId &&
        !linePlacement.active &&
        pendingBuildTile &&
        e.key === 'Enter'
      ) {
        e.preventDefault();
        const curSnap = snapshotRef.current;
        const isGatePending = Boolean(
          curSnap.parameters.buildings[pendingBuildModuleId]?.isGate,
        );
        const requestedOrient =
          isGatePending && pendingGateOrientation !== 'auto'
            ? pendingGateOrientation
            : undefined;
        const check = validateBuildingPlacementShared({
          gx: pendingBuildTile.x,
          gy: pendingBuildTile.y,
          buildingModuleId: pendingBuildModuleId,
          mapWidth: curSnap.mapWidth,
          mapHeight: curSnap.mapHeight,
          terrainOverrides: curSnap.terrainOverrides,
          entities: curSnap.entities,
          params: curSnap.parameters,
          mapSeed: curSnap.mapSeed,
          regionId: curSnap.regionId,
          sectorId: curSnap.sectorId,
          orientation: requestedOrient,
          ownerUid: user.uid,
        });
        if (!check.ok) {
          showToast(check.error ?? 'აქ მშენებლობა შეუძლებელია.', 'error');
          return;
        }
        const workerIds = selectedEntities
          .filter(
            (ent) =>
              ent.ownerUid === user.uid &&
              ent.entityType === 'unit' &&
              curSnap.parameters.units[ent.moduleId]?.canBuild,
          )
          .map((ent) => ent.id);
        const finalModuleId =
          pendingBuildModuleId === UNIFIED_MINE_BUILD_ID
            ? check.resolvedModuleId ?? UNIFIED_MINE_BUILD_ID
            : pendingBuildModuleId;
        sendCommand({
          type: 'command:build',
          workerIds,
          buildingModuleId: finalModuleId,
          gridX: check.snappedGx ?? pendingBuildTile.x,
          gridY: check.snappedGy ?? pendingBuildTile.y,
          orientation: curSnap.parameters.buildings[finalModuleId]?.isGate
            ? check.resolvedOrientation ?? requestedOrient
            : undefined,
        });
        tacticalAudio.play('build');
        setPendingBuildModuleId(null);
        setPendingBuildTile(null);
        setPendingGateOrientation('auto');
        return;
      }

      if (
        linePlacement.active &&
        linePlacement.waypoints.length >= 2 &&
        e.key === 'Enter'
      ) {
        e.preventDefault();
        const curSnap = snapshotRef.current;
        const curPlayerNow = curSnap.players[user.uid];
        if (!curPlayerNow) return;
        const plan = planMultiSegmentLineBlueprint({
          kind: linePlacement.mode,
          targetId: linePlacement.targetId,
          waypoints: linePlacement.waypoints,
          wallet: curPlayerNow.resources,
          mapWidth: curSnap.mapWidth,
          mapHeight: curSnap.mapHeight,
          terrainOverrides: curSnap.terrainOverrides,
          entities: curSnap.entities,
          roadBuilds: curSnap.roadBuilds,
          params: curSnap.parameters,
          mapSeed: curSnap.mapSeed,
          regionId: curSnap.regionId,
          sectorId: curSnap.sectorId,
        });
        if (plan.error || plan.affordableTiles.length === 0) {
          showToast(
            plan.error || 'ამ ხაზზე ასაშენებელი ხელმისაწვდომი უჯრა არ არის ან რესურსი არ ჰყოფნის.',
            'error',
          );
          return;
        }
        const workerIds = selectedEntities
          .filter(
            (ent) =>
              ent.ownerUid === user.uid &&
              ent.entityType === 'unit' &&
              curSnap.parameters.units[ent.moduleId]?.canBuild,
          )
          .map((ent) => ent.id);
        if (linePlacement.mode === 'road') {
          sendCommand({
            type: 'command:build_road_line',
            targetTerrain: linePlacement.targetId as 'road_dirt' | 'road_cobble' | 'road_royal',
            tiles: plan.affordableTiles,
            workerIds,
          });
        } else {
          sendCommand({
            type: 'command:build_line',
            buildingModuleId: linePlacement.targetId as 'palisade' | 'stone_wall',
            tiles: plan.affordableTiles,
            workerIds,
          });
        }
        tacticalAudio.play('build');
        setLinePlacement((prev) => ({ ...prev, active: false, waypoints: [] }));
        setLineBlueprintPlan(null);
        setPendingBuildModuleId(null);
        setPendingRoadAction(null);
        return;
      }

      if (
        e.code === 'KeyF' ||
        e.key === 'f' ||
        e.key === 'F' ||
        e.key === 'ფ'
      ) {
        if (selectedEntities.length > 0) {
          e.preventDefault();
          handleFocusSelection();
        }
        return;
      }

      if (
        e.code === 'KeyP' ||
        e.key === 'p' ||
        e.key === 'P' ||
        e.key === 'პ'
      ) {
        e.preventDefault();
        if (!admin) {
          showToast('სამყაროს პაუზას მართავს ადმინისტრატორი.', 'info');
          return;
        }
        const nextPaused = !snapshotRef.current.paused;
        if (mode === 'editor') {
          wasPausedBeforeEditorRef.current = nextPaused;
        }
        sendCommand({
          type: 'admin:set_time',
          paused: nextPaused,
          speed: snapshotRef.current.speed,
        });
        tacticalAudio.play('click');
      }
    };

    window.addEventListener('keydown', onGlobalKeyDown);
    return () => window.removeEventListener('keydown', onGlobalKeyDown);
  }, [
    user,
    screen,
    admin,
    mode,
    storageModalOpen,
    identityModalOpen,
    gameMenuOpen,
    pendingBuildModuleId,
    pendingBuildTile,
    pendingGateOrientation,
    pendingRoadAction,
    linePlacement,
    bridgePlacement.active,
    pendingRallyBuildingId,
    pendingPatrolMode,
    selectedEntities,
    handleFocusSelection,
    handleSelectIdleMyWorkers,
    sendCommand,
    showToast,
  ]);

  useEffect(() => {
    setPendingBuildTile(null);
  }, [pendingBuildModuleId]);

  return (
    <ErrorBoundary>
      <OfflineIndicator />
      <AppUpdateBanner />
      <InstallPromptGate
        isAdmin={admin}
        userEmail={user?.email ?? null}
        onAdminGoogleSignIn={handleGoogleSignIn}
      >
        {syncProgress && (!syncProgress.isComplete || syncProgress.hasError) ? (
          <AssetLoaderScreen
            progress={syncProgress}
            onRetry={() => void runAssetSync(true)}
            onContinueOffline={() => setSyncProgress(null)}
          />
        ) : screen === 'title' || !user ? (
        <TitleScreen
          user={user}
          authLoading={authLoading}
          isAdmin={admin}
          onlineCount={onlineCount}
          parameters={snapshot.parameters}
          authError={authError}
          cacheStats={cacheStats}
          syncingAssets={syncingAssets}
          onCheckAssetUpdates={() => runAssetSync(true)}
          onOpenStorageManager={() => handleOpenStorageManager('disk')}
          onGoogleSignIn={handleGoogleSignIn}
          desktopBrowserAuthPending={desktopBrowserAuthPending}
          onReopenBrowserAuth={handleReopenDesktopBrowserAuth}
          onCancelBrowserAuth={handleCancelDesktopBrowserAuth}
          onSignOut={handleSignOut}
          onEnterGame={() => {
            handleSwitchGameMode('play');
            setScreen('world');
            setMobilePanelOpen(false);
            const activeId = snapshotRef.current.sectorId || activeSectorId;
            const cam =
              liveCameraRef.current ??
              pendingRestoreCamBySectorRef.current.get(activeId) ??
              loadLocalCameraForSector(activeId);
            if (cam) {
              setFocusTarget({ x: cam.gx, y: cam.gy, zoom: cam.zoom, seq: Date.now() });
            } else if (currentPlayer) {
              setFocusTarget({
                x: currentPlayer.spawnX,
                y: currentPlayer.spawnY,
                seq: Date.now(),
              });
            }
            tacticalAudio.play('click');
          }}
          onEnterEditor={() => {
            if (!admin) return;
            handleSwitchGameMode('editor');
            setScreen('world');
            setMobilePanelOpen(false);
            const activeId = snapshotRef.current.sectorId || activeSectorId;
            const cam =
              liveCameraRef.current ??
              pendingRestoreCamBySectorRef.current.get(activeId) ??
              loadLocalCameraForSector(activeId);
            if (cam) {
              setFocusTarget({ x: cam.gx, y: cam.gy, zoom: cam.zoom, seq: Date.now() });
            } else if (currentPlayer) {
              setFocusTarget({
                x: currentPlayer.spawnX,
                y: currentPlayer.spawnY,
                seq: Date.now(),
              });
            }
            tacticalAudio.play('click');
          }}
        />
      ) : screen === 'global_map' ? (
        <GeorgiaGlobalMapView
          currentUid={user.uid}
          userProfile={userProfile}
          mySectorId={mySectorId}
          activeSectorId={activeSectorId}
          globalSectors={globalSectors}
          villageRegistries={villageRegistries}
          raidAlert={raidAlert}
          busy={globalMapBusy}
          activeExpeditions={activeExpeditions}
          homeUnitCounts={effectiveHomeUnitCounts}
          homeResources={effectiveHomeResources}
          unitDefinitions={snapshot.parameters.units}
          resourceDefinitions={snapshot.parameters.resources}
          onRefreshSectors={() => void refreshGlobalSectors(true)}
          onOpenIdentityModal={handleOpenIdentityModal}
          onRandomStart={() => void handleRandomStart()}
          onUpgradeVillageRoad={(vId, nextTier) =>
            void handleUpgradeVillageRoad(vId, nextTier)
          }
          onClaimSector={(sec) => void handleClaimSector(sec)}
          onEnterMySector={(sec) => void handleEnterMySector(sec)}
          onLaunchRaid={(sec, force, supplies, enterAfterDispatch) =>
            void handleLaunchRaid(sec, force, supplies, enterAfterDispatch)
          }
          onViewExpedition={(exp) => void handleViewExpedition(exp)}
          onRetreatExpedition={(expId) =>
            void handleRetreatExpedition(expId, screen !== 'global_map')
          }
          onReturnToActiveEstate={() => {
            setScreen('world');
            tacticalAudio.play('click');
          }}
        />
      ) : (
        <div
          className={`h-dvh w-screen flex flex-col bg-[#1B241E] text-[#F2E9D8] overflow-hidden ${
            recoveryModalState?.open ? 'pointer-events-none select-none' : ''
          }`}
        >
          <div
            className={`flex-1 flex min-h-0 relative overflow-hidden ${
              mode === 'editor' && admin && mapEditorEnabled ? 'flex-row' : 'flex-col'
            }`}
          >
            <main className="flex-1 relative min-w-0 min-h-0">
              <TopFloatingHud
                snapshot={snapshot}
                isRaiding={isRaiding}
                gameMenuOpen={gameMenuOpen}
                raidAlert={raidAlert}
                activeExpeditions={activeExpeditions}
                onOpenGlobalMap={() => {
                  setGameMenuOpen(false);
                  void handleOpenGlobalMap();
                }}
                onOpenGameMenu={() => {
                  setGameMenuOpen((prev) => !prev);
                  tacticalAudio.play('click');
                }}
                onRetreatHome={() => void handleRetreatHome()}
                onSwitchToHome={() => void handleSwitchToHomeView()}
                onSelectExpedition={(exp) => void handleViewExpedition(exp)}
                onRetreatExpedition={(expId) => void handleRetreatExpedition(expId, true)}
                onDefendHomeEstate={() => void handleDefendHomeEstate()}
              />
              <IsometricMapCanvas
                snapshot={snapshot}
                liveSnapshotRef={snapshotRef}
                currentUid={user.uid}
                selectedIds={selectedIds}
                onSelectEntities={(ids, additive) => {
                  if (ids.length > 0) {
                    const hasUnit = ids.some(
                      (id) => snapshotRef.current.entities[id]?.entityType === 'unit',
                    );
                    tacticalAudio.playCue(hasUnit ? 'unit_select' : 'ui_click');
                  }
                  setPendingPatrolMode(false);
                  setPendingRoadAction(null);
                  setSelectedBridgeId(null);
                  setConfirmDemolishBridgeId(null);
                  setSelectedIds((prev) => {
                    if (additive) {
                      const next = new Set(prev);
                      for (const id of ids) next.add(id);
                      return next;
                    }
                    return new Set(ids);
                  });
                }}
                editorMode={mode === 'editor' && admin && mapEditorEnabled}
                pendingBuildModuleId={mode === 'play' ? pendingBuildModuleId : null}
                pendingBuildTile={mode === 'play' ? pendingBuildTile : null}
                pendingGateOrientation={pendingGateOrientation}
                pendingRoadAction={mode === 'play' ? pendingRoadAction : null}
                bridgePlacement={mode === 'play' ? bridgePlacement : null}
                linePlacement={mode === 'play' ? linePlacement : null}
                onLinePlanChange={setLineBlueprintPlan}
                selectedBridgeId={mode === 'play' ? selectedBridgeId : null}
                pendingRallyBuildingId={
                  mode === 'play' ? pendingRallyBuildingId : null
                }
                pendingPatrolMode={mode === 'play' ? pendingPatrolMode : false}
                editorPlacementLabel={
                  mode === 'editor' && admin && mapEditorEnabled
                    ? editorState.tool === 'paint_terrain'
                      ? editorState.terrain
                      : editorState.moduleId
                    : null
                }
                editorPlacementFootprint={
                  mode === 'editor' &&
                  admin &&
                  mapEditorEnabled &&
                  editorState.tool === 'paint_terrain' &&
                  isOreDepositTerrain(editorState.terrain)
                    ? { w: 2, h: 2 }
                    : null
                }
                onTileLeftClick={(gx, gy, ent, shift) =>
                  void handleTileLeftClick(gx, gy, ent, shift)
                }
                onTileRightClick={handleTileRightClick}
                focusTarget={focusTarget}
                fogResetSeq={fogResetSeq}
                onCameraChange={(cam) => {
                  const nextCam: SavedCameraState = {
                    gx: cam.gx,
                    gy: cam.gy,
                    zoom: cam.zoom,
                    updatedAtMs: Date.now(),
                  };
                  liveCameraRef.current = nextCam;
                  const targetSec = snapshotRef.current.sectorId || activeSectorId;
                  if (targetSec && !isRaiding) {
                    const now = Date.now();
                    if (now - lastLocalCamSaveMsRef.current >= 500) {
                      lastLocalCamSaveMsRef.current = now;
                      saveLocalCameraForSector(targetSec, nextCam);
                    }
                  }
                }}
              />

              {/* Active Raid Context Banner */}
              {isRaiding && mode === 'play' && (
                <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 bg-[#5C1A1B]/95 border border-[#EF4444]/70 px-4 py-1.5 rounded text-xs font-semibold text-[#FEE2E2] whitespace-nowrap z-10">
                  ლაშქრობის რეჟიმი — {snapshot.estateOwnerName ?? 'თავისუფალი სექტორი'}
                </div>
              )}

              {/* Paused banner overlay (non-blocking) */}
              {snapshot.paused && mode === 'play' && !isRaiding && (
                <div className="pointer-events-none absolute top-14 left-1/2 -translate-x-1/2 bg-[#24201B]/95 border border-[#C89B3C]/50 px-4 py-1.5 rounded text-xs font-semibold text-[#C89B3C] whitespace-nowrap z-10">
                  სამყარო დაპაუზებულია
                </div>
              )}

              {/* Toast notification */}
              {toast && (
                <div
                  className={`absolute top-14 right-3 px-3.5 py-2 rounded text-xs font-semibold border transition-opacity max-w-[280px] z-10 ${
                    toast.tone === 'error'
                      ? 'bg-[#4A1C24]/95 border-[#EF4444]/60 text-[#F2E9D8]'
                      : 'bg-[#24201B]/95 border-[#C89B3C]/50 text-[#F2E9D8]'
                  }`}
                >
                  {toast.text}
                </div>
              )}

              {/* Mobile / Tablet floating button to open Map Editor drawer when Map Editor is active */}
              {mode === 'editor' && admin && mapEditorEnabled && !mobilePanelOpen && (
                <button
                  type="button"
                  onClick={() => setMobilePanelOpen(true)}
                  className="lg:hidden absolute bottom-3 right-3 z-20 py-2.5 px-4 rounded font-semibold text-xs flex items-center gap-2 border shadow-lg cursor-pointer transition-colors whitespace-nowrap bg-[#C89B3C] text-[#1A1612] border-[#E5B942]"
                >
                  <Wrench className="w-4 h-4 shrink-0" />
                  <span>რუკის რედაქტორი</span>
                </button>
              )}

              {/* Floating Bridge Blueprint Confirmation Bar (appears when Bank A + Bank B lock cleanly in green) */}
              {mode === 'play' &&
                user &&
                currentPlayer &&
                bridgePlacement.active &&
                bridgePlacement.bankA &&
                bridgePlacement.bankB &&
                (() => {
                  const mapSeed = snapshot.mapSeed ?? snapshot.parameters.mapGeneration?.seed ?? 1011;
                  const getT = (tx: number, ty: number) =>
                    getEffectiveTerrainAt(
                      tx,
                      ty,
                      snapshot.mapWidth,
                      snapshot.mapHeight,
                      snapshot.terrainOverrides,
                      mapSeed,
                      snapshot.parameters.mapGeneration,
                      snapshot.regionId,
                      snapshot.sectorId,
                    );
                  const isBlockedByBuilding = (tx: number, ty: number) =>
                    Object.values(snapshot.entities).some((ent) => {
                      if (ent.entityType !== 'building') return false;
                      const cells = getEntityFootprintCells(
                        Math.round(ent.x),
                        Math.round(ent.y),
                        snapshot.parameters.buildings[ent.moduleId],
                        ent.orientation,
                      );
                      return cells.some(
                        (c) => Math.abs(tx - c.x) <= 0.65 && Math.abs(ty - c.y) <= 0.65,
                      );
                    });
                  const plan = planBridgeBlueprint({
                    bankAX: bridgePlacement.bankA.x,
                    bankAY: bridgePlacement.bankA.y,
                    targetX: bridgePlacement.bankB.x,
                    targetY: bridgePlacement.bankB.y,
                    material: bridgePlacement.material,
                    ownerUid: user.uid,
                    mapW: snapshot.mapWidth,
                    mapH: snapshot.mapHeight,
                    getTerrainAt: getT,
                    existingBridges: snapshot.bridges ?? [],
                    isBlockedByBuilding,
                    params: snapshot.parameters,
                  });
                  const stoneUnlocked = hasStoneBridgeTech(currentPlayer.researchedTechs);
                  const affordable = plan.valid && canAfford(currentPlayer.resources, plan.cost);
                  const canConfirm =
                    plan.valid &&
                    affordable &&
                    (bridgePlacement.material === 'wood' || stoneUnlocked);
                  const costItems = formatResourceCost(plan.cost, snapshot.parameters);
                  const costLabel = costItems.map((c) => `${c.amount} ${c.name}`).join(' · ');
                  const estBuildSec = computeBridgeBuildTimeSec(
                    plan.sectionCount,
                    bridgePlacement.material,
                    snapshot.parameters,
                  );
                  const estMins = Math.floor(estBuildSec / 60);
                  const estRemSec = estBuildSec % 60;
                  const estTimeLabel =
                    estMins > 0
                      ? estRemSec > 0
                        ? `${estMins} წთ ${estRemSec} წმ`
                        : `${estMins} წთ`
                      : `${estRemSec} წმ`;

                  return (
                    <div className="pointer-events-auto absolute bottom-[174px] sm:bottom-[184px] left-1/2 -translate-x-1/2 z-30 w-[min(94vw,540px)] bg-[#1F1A14]/96 border border-[#4ADE80]/75 rounded shadow-2xl px-3.5 py-2.5 text-[#F2E9D8]">
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#6B4A27]/60">
                        <div className="flex items-center gap-2 min-w-0">
                          <Anchor className="w-4 h-4 text-[#86EFAC] shrink-0" />
                          <span className="text-xs font-bold truncate">
                            {bridgePlacement.material === 'stone'
                              ? 'ქვის თაღოვანი ხიდი'
                              : 'ხის ვიწრო ხიდი'}{' '}
                            · <span className="font-numeric tabular-nums text-[#D9F99D]">{plan.sectionCount} სექცია · ~{estTimeLabel}</span>
                          </span>
                        </div>

                        {/* Material selector: locked to Wood until Stone Bridges researched in Academy */}
                        <div className="flex items-center border border-[#7A5730]/80 rounded overflow-hidden text-[11px] font-semibold">
                          <button
                            type="button"
                            onClick={() =>
                              setBridgePlacement((prev) => ({ ...prev, material: 'wood' }))
                            }
                            className={`px-2.5 py-1 whitespace-nowrap cursor-pointer transition-colors ${
                              bridgePlacement.material === 'wood'
                                ? 'bg-[#7A5730] text-[#FFF8E7]'
                                : 'bg-[#191510] text-[#C8B99F] hover:text-white'
                            }`}
                          >
                            ხის ხიდი
                          </button>
                          <button
                            type="button"
                            disabled={!stoneUnlocked}
                            title={
                              stoneUnlocked
                                ? 'ქვის თაღოვანი ხიდი'
                                : 'იხსნება აკადემიაში: ქვის ხიდების არქიტექტურა'
                            }
                            onClick={() => {
                              if (!stoneUnlocked) return;
                              setBridgePlacement((prev) => ({ ...prev, material: 'stone' }));
                            }}
                            className={`px-2.5 py-1 flex items-center gap-1 whitespace-nowrap transition-colors ${
                              !stoneUnlocked
                                ? 'bg-[#17130F] text-[#8E816D] cursor-not-allowed'
                                : bridgePlacement.material === 'stone'
                                  ? 'bg-[#5B6770] text-white cursor-pointer'
                                  : 'bg-[#191510] text-[#C8B99F] hover:text-white cursor-pointer'
                            }`}
                          >
                            {!stoneUnlocked && <Lock className="w-3 h-3 shrink-0" />}
                            <span>ქვის ხიდი</span>
                          </button>
                        </div>
                      </div>

                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                        <div className="text-xs font-numeric tabular-nums">
                          <span className="text-[#C8B99F] mr-1.5">ფასი:</span>
                          <span className={affordable ? 'text-[#F6D365] font-semibold' : 'text-[#FCA5A5] font-semibold'}>
                            {costLabel}
                          </span>
                          {!affordable && (
                            <span className="ml-2 text-[11px] text-[#FCA5A5] font-semibold">
                              (არასაკმარისი რესურსი)
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              setBridgePlacement({
                                active: false,
                                bankA: null,
                                bankB: null,
                                material: 'wood',
                              })
                            }
                            className="px-3 py-1.5 rounded text-xs font-semibold bg-[#2E261E] hover:bg-[#3F3327] border border-[#7A5730]/80 text-[#E6DAC3] flex items-center gap-1 cursor-pointer whitespace-nowrap"
                          >
                            <X className="w-3.5 h-3.5" />
                            <span>უარყოფა</span>
                          </button>
                          <button
                            type="button"
                            disabled={!canConfirm}
                            onClick={() => {
                              if (!canConfirm || !bridgePlacement.bankA || !bridgePlacement.bankB) return;
                              const workerIds = selectedEntities
                                .filter(
                                  (e) =>
                                    e.ownerUid === user.uid &&
                                    e.entityType === 'unit' &&
                                    snapshot.parameters.units[e.moduleId]?.canBuild,
                                )
                                .map((e) => e.id);
                              sendCommand({
                                type: 'command:build_bridge',
                                bankAX: bridgePlacement.bankA.x,
                                bankAY: bridgePlacement.bankA.y,
                                bankBX: bridgePlacement.bankB.x,
                                bankBY: bridgePlacement.bankB.y,
                                material: bridgePlacement.material,
                                workerIds,
                              });
                              tacticalAudio.play('build');
                              setBridgePlacement({
                                active: false,
                                bankA: null,
                                bankB: null,
                                material: 'wood',
                              });
                            }}
                            className={`px-3.5 py-1.5 rounded text-xs font-bold flex items-center gap-1 whitespace-nowrap border ${
                              canConfirm
                                ? 'bg-[#1E6B38] hover:bg-[#248244] border-[#4ADE80]/80 text-white cursor-pointer'
                                : 'bg-[#2A221B] border-[#6B543D]/60 text-[#8F806C] cursor-not-allowed'
                            }`}
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>დადასტურება</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })()}

              {/* Universal Building Placement Confirmation Bar (Pin -> Move / Rotate -> Confirm for ALL buildings) */}
              {mode === 'play' &&
                user &&
                currentPlayer &&
                pendingBuildModuleId &&
                !linePlacement.active &&
                (() => {
                  const needsConfirm = requiresBuildConfirmation(
                    pendingBuildModuleId,
                    snapshot.parameters,
                  );
                  const isGateBuild = Boolean(
                    snapshot.parameters.buildings[pendingBuildModuleId]?.isGate,
                  );
                  const isUnifiedMine = pendingBuildModuleId === UNIFIED_MINE_BUILD_ID;
                  const requestedOrient =
                    isGateBuild && pendingGateOrientation !== 'auto'
                      ? pendingGateOrientation
                      : undefined;
                  const pinCheck =
                    needsConfirm && pendingBuildTile
                      ? validateBuildingPlacementShared({
                          gx: pendingBuildTile.x,
                          gy: pendingBuildTile.y,
                          buildingModuleId: pendingBuildModuleId,
                          mapWidth: snapshot.mapWidth,
                          mapHeight: snapshot.mapHeight,
                          terrainOverrides: snapshot.terrainOverrides,
                          entities: snapshot.entities,
                          params: snapshot.parameters,
                          mapSeed: snapshot.mapSeed,
                          regionId: snapshot.regionId,
                          sectorId: snapshot.sectorId,
                          orientation: requestedOrient,
                          ownerUid: user.uid,
                        })
                      : null;
                  const resolvedId = pinCheck?.resolvedModuleId ?? pendingBuildModuleId;
                  const bParam =
                    resolvedId !== UNIFIED_MINE_BUILD_ID
                      ? snapshot.parameters.buildings[resolvedId]
                      : undefined;
                  const gateSpan = bParam?.footprintW ?? 3;
                  const title = isGateBuild
                    ? `${bParam?.name ?? 'კარიბჭე'} (${gateSpan}×1 / 1×${gateSpan})`
                    : isUnifiedMine && !bParam
                      ? 'მაღარო (ნახშირი / რკინა / ოქრო)'
                      : bParam?.name ?? resolvedId;
                  const activeOrient =
                    pinCheck?.resolvedOrientation ??
                    (pendingGateOrientation === 'auto' ? 'ew' : pendingGateOrientation);
                  const canConfirmBuild = Boolean(needsConfirm && pendingBuildTile && pinCheck?.ok);
                  const reqT = bParam?.requiredTerrain
                    ? snapshot.parameters.terrain[bParam.requiredTerrain]?.name
                    : null;
                  const replacedWallCount = pinCheck?.replacedWallIds?.length ?? 0;

                  const confirmNow = () => {
                    if (!pendingBuildTile || !pinCheck?.ok) {
                      showToast(
                        pinCheck?.error ?? 'ჯერ მონიშნეთ დასაშვები ადგილი რუკაზე.',
                        'error',
                      );
                      return;
                    }
                    const workerIds = selectedEntities
                      .filter(
                        (ent) =>
                          ent.ownerUid === user.uid &&
                          ent.entityType === 'unit' &&
                          snapshot.parameters.units[ent.moduleId]?.canBuild,
                      )
                      .map((ent) => ent.id);
                    const finalModuleId = isUnifiedMine
                      ? pinCheck.resolvedModuleId ?? UNIFIED_MINE_BUILD_ID
                      : pendingBuildModuleId;
                    sendCommand({
                      type: 'command:build',
                      workerIds,
                      buildingModuleId: finalModuleId,
                      gridX: pinCheck.snappedGx ?? pendingBuildTile.x,
                      gridY: pinCheck.snappedGy ?? pendingBuildTile.y,
                      orientation: snapshot.parameters.buildings[finalModuleId]?.isGate
                        ? pinCheck.resolvedOrientation ?? requestedOrient
                        : undefined,
                    });
                    tacticalAudio.play('build');
                    setPendingBuildModuleId(null);
                    setPendingBuildTile(null);
                    setPendingGateOrientation('auto');
                  };

                  return (
                    <div className="pointer-events-auto absolute bottom-[174px] sm:bottom-[184px] left-1/2 -translate-x-1/2 z-30 w-[min(95vw,600px)] bg-[#1F1A14]/96 border border-[#C89B3C]/80 rounded shadow-2xl px-3.5 py-2.5 text-[#F2E9D8]">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-bold text-[#F5D36C] flex items-center gap-1.5 flex-wrap">
                            <span className="truncate">{title}</span>
                            {isGateBuild && (
                              <span className="text-[11px] font-semibold text-[#C8B99F]">
                                ·{' '}
                                {(() => {
                                  const labelFor = (o: GateOrientation) =>
                                    o === 'horiz'
                                      ? `${gateSpan}×1 (ჰორიზ ─)`
                                      : o === 'vert'
                                        ? `${gateSpan}×1 (ვერტ │)`
                                        : o === 'ns'
                                          ? `1×${gateSpan} (ჩრდ–სამხ ╱)`
                                          : `${gateSpan}×1 (აღმ–დას ╲)`;
                                  return pendingGateOrientation === 'auto'
                                    ? `ავტო · ${labelFor(activeOrient)}`
                                    : labelFor(pendingGateOrientation);
                                })()}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] mt-0.5 truncate">
                            {!needsConfirm ? (
                              <span className="text-[#C8B99F]">
                                {isUnifiedMine
                                  ? 'დააწკაპუნეთ 4-უჯრიან საბადოზე დაუყოვნებლივ დასადგმელად'
                                  : reqT
                                    ? `დააწკაპუნეთ ${reqT}-ზე დასადგმელად · Shift: რამდენიმე`
                                    : 'დააწკაპუნეთ რუკაზე დაუყოვნებლივ დასადგმელად · Shift: რამდენიმე'}
                              </span>
                            ) : !pendingBuildTile ? (
                              <span className="text-[#C8B99F]">
                                დააწკაპუნეთ რუკაზე პოზიციის ასარჩევად
                              </span>
                            ) : pinCheck?.ok ? (
                              <span className="text-[#86EFAC]">
                                {replacedWallCount > 0
                                  ? `მზადაა · ჩაანაცვლებს ${replacedWallCount} ღობეს (+50% რესურსი)`
                                  : 'მზადაა ასაშენებლად · გადასაადგილებლად შეეხეთ სხვა უჯრას'}
                              </span>
                            ) : (
                              <span className="text-[#FCA5A5]">
                                {pinCheck?.error ?? 'აქ მშენებლობა შეუძლებელია.'}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {isGateBuild && (
                            <button
                              type="button"
                              onClick={() => {
                                setPendingGateOrientation((prev) =>
                                  prev === 'ew'
                                    ? 'horiz'
                                    : prev === 'horiz'
                                      ? 'ns'
                                      : prev === 'ns'
                                        ? 'vert'
                                        : 'ew',
                                );
                                tacticalAudio.play('click');
                              }}
                              className="min-h-[44px] sm:min-h-[36px] px-3 py-1.5 rounded text-xs font-semibold bg-[#7A5730] hover:bg-[#936A3A] border border-[#D4A64A]/80 text-[#FFF8E7] flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                            >
                              <RotateCw className="w-3.5 h-3.5 shrink-0" />
                              <span>შებრუნება (R)</span>
                            </button>
                          )}
                          {needsConfirm && (
                            <button
                              type="button"
                              disabled={!canConfirmBuild}
                              onClick={confirmNow}
                              className={`min-h-[44px] sm:min-h-[36px] px-3.5 py-1.5 rounded text-xs font-bold flex items-center gap-1 whitespace-nowrap shrink-0 border ${
                                canConfirmBuild
                                  ? 'bg-[#1E6B38] hover:bg-[#248244] border-[#4ADE80]/80 text-white cursor-pointer'
                                  : 'bg-[#2A221B] border-[#6B543D]/60 text-[#8F806C] cursor-not-allowed'
                              }`}
                            >
                              <Check className="w-3.5 h-3.5 shrink-0" />
                              <span>დასტური</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setPendingBuildModuleId(null);
                              setPendingBuildTile(null);
                              setPendingGateOrientation('auto');
                              tacticalAudio.play('click');
                            }}
                            className="min-h-[44px] sm:min-h-[36px] px-2.5 py-1.5 rounded text-xs font-semibold bg-[#2E261E] hover:bg-[#3F3327] border border-[#7A5730]/80 text-[#E6DAC3] flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                          >
                            <X className="w-3.5 h-3.5 shrink-0" />
                            <span>გაუქმება</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })()}

              {mode === 'play' &&
                user &&
                currentPlayer &&
                linePlacement.active &&
                (() => {
                  const roadTiers: Array<'road_dirt' | 'road_cobble' | 'road_royal'> = [
                    'road_dirt',
                    'road_cobble',
                    'road_royal',
                  ];
                  const activeTitle =
                    linePlacement.mode === 'road'
                      ? snapshot.parameters.terrain[
                          linePlacement.targetId as 'road_dirt' | 'road_cobble' | 'road_royal'
                        ]?.name ?? linePlacement.targetId
                      : snapshot.parameters.buildings[linePlacement.targetId]?.shortName ??
                        linePlacement.targetId;
                  const affordableCount = lineBlueprintPlan?.affordableTiles.length ?? 0;
                  const unaffordableCount = lineBlueprintPlan?.unaffordableTiles.length ?? 0;
                  const costItems = lineBlueprintPlan
                    ? formatResourceCost(lineBlueprintPlan.affordableCost, snapshot.parameters)
                    : [];
                  const costLabel = costItems
                    .map((c) => `${c.amount} ${c.name}`)
                    .join(' · ');
                  const wps = linePlacement.waypoints;
                  const canConfirmLine = Boolean(
                    wps.length >= 2 &&
                      lineBlueprintPlan &&
                      !lineBlueprintPlan.error &&
                      affordableCount > 0,
                  );

                  const wpChainLabel = wps
                    .map((_, idx) => WAYPOINT_BADGES[idx] ?? String(idx + 1))
                    .join('→');
                  const nextLabel = WAYPOINT_BADGES[wps.length] ?? String(wps.length + 1);
                  const stepPrompt =
                    wps.length === 0
                      ? '1. აირჩიეთ საწყისი წერტილი (ა)'
                      : wps.length === 1
                        ? '2. აირჩიეთ შემდეგი წერტილი (ბ)'
                        : `${wpChainLabel} · დაამატეთ (${nextLabel}) ან დაადასტურეთ`;

                  const commitLineBlueprint = () => {
                    if (wps.length < 2) return;
                    const plan = planMultiSegmentLineBlueprint({
                      kind: linePlacement.mode,
                      targetId: linePlacement.targetId,
                      waypoints: wps,
                      wallet: currentPlayer.resources,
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
                    if (plan.error || plan.affordableTiles.length === 0) {
                      showToast(
                        plan.error ||
                          'ამ ხაზზე ასაშენებელი ხელმისაწვდომი უჯრა არ არის ან რესურსი არ ჰყოფნის.',
                        'error',
                      );
                      return;
                    }
                    const workerIds = selectedEntities
                      .filter(
                        (e) =>
                          e.ownerUid === user.uid &&
                          e.entityType === 'unit' &&
                          snapshot.parameters.units[e.moduleId]?.canBuild,
                      )
                      .map((e) => e.id);
                    if (linePlacement.mode === 'road') {
                      sendCommand({
                        type: 'command:build_road_line',
                        targetTerrain: linePlacement.targetId as
                          | 'road_dirt'
                          | 'road_cobble'
                          | 'road_royal',
                        tiles: plan.affordableTiles,
                        workerIds,
                      });
                    } else {
                      sendCommand({
                        type: 'command:build_line',
                        buildingModuleId: linePlacement.targetId as 'palisade' | 'stone_wall',
                        tiles: plan.affordableTiles,
                        workerIds,
                      });
                    }
                    tacticalAudio.play('build');
                    setLinePlacement((prev) => ({
                      ...prev,
                      active: false,
                      waypoints: [],
                    }));
                    setLineBlueprintPlan(null);
                    setPendingBuildModuleId(null);
                    setPendingRoadAction(null);
                  };

                  return (
                    <div className="pointer-events-auto absolute bottom-[174px] sm:bottom-[184px] left-1/2 -translate-x-1/2 z-30 w-[min(96vw,680px)] bg-[#1F1A14]/96 border border-[#C89B3C]/80 rounded shadow-2xl px-3.5 py-2.5 text-[#F2E9D8]">
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#6B4A27]/60">
                        <div className="flex items-center gap-2 min-w-0">
                          <Route className="w-4 h-4 text-[#F5C648] shrink-0" />
                          <span className="text-xs font-bold truncate">
                            {activeTitle} ·{' '}
                            <span className="text-[#E6DAC3] font-medium">
                              {stepPrompt}
                            </span>
                          </span>
                        </div>

                        {linePlacement.mode === 'road' && (
                          <div className="flex items-center border border-[#7A5730]/80 rounded overflow-hidden text-[11px] font-semibold">
                            {roadTiers.map((tierId) => {
                              const cfg = getRoadBuildConfig(snapshot.parameters, tierId);
                              const prereq =
                                cfg.prerequisites && cfg.prerequisites.length > 0
                                  ? checkPrerequisites({
                                      rules: cfg.prerequisites,
                                      ownerUid: user.uid,
                                      allEntities: snapshot.entities,
                                      researchedTechs: currentPlayer.researchedTechs ?? [],
                                      params: snapshot.parameters,
                                    })
                                  : { ok: true, missingLabels: [] as string[] };
                              const isSelected = linePlacement.targetId === tierId;
                              const tierLabel =
                                tierId === 'road_dirt'
                                  ? 'სოფლის'
                                  : tierId === 'road_cobble'
                                    ? 'ფილაქნის'
                                    : 'სამეფო';
                              return (
                                <button
                                  key={tierId}
                                  type="button"
                                  disabled={!prereq.ok}
                                  title={
                                    prereq.ok
                                      ? `${snapshot.parameters.terrain[tierId]?.name ?? tierLabel}`
                                      : `საჭიროა: ${prereq.missingLabels.join(', ')}`
                                  }
                                  onClick={() => {
                                    if (!prereq.ok) return;
                                    setLinePlacement((prev) => ({ ...prev, targetId: tierId }));
                                  }}
                                  className={`min-h-[36px] px-2.5 py-1 flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors ${
                                    !prereq.ok
                                      ? 'bg-[#17130F] text-[#8E816D] cursor-not-allowed'
                                      : isSelected
                                        ? 'bg-[#7A5730] text-[#FFF8E7] cursor-pointer'
                                        : 'bg-[#191510] text-[#C8B99F] hover:text-white cursor-pointer'
                                  }`}
                                >
                                  {!prereq.ok && <Lock className="w-3 h-3 shrink-0" />}
                                  <span>{tierLabel}</span>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2.5 text-xs font-numeric tabular-nums">
                          {wps.length >= 1 && lineBlueprintPlan ? (
                            <>
                              <span className="text-[#4ADE80] font-bold">
                                ✓ აშენდება: {affordableCount}
                              </span>
                              {unaffordableCount > 0 && (
                                <span className="text-[#F87171] font-bold">
                                  ✕ არ ჰყოფნის: {unaffordableCount}
                                </span>
                              )}
                              {lineBlueprintPlan.reroutedAroundObstacle && (
                                <span className="text-[#FCD34D] text-[11px] font-semibold">
                                  ↻ შემოვლითი
                                </span>
                              )}
                              {costLabel && (
                                <span className="text-[#F6D365] font-semibold">
                                  · {costLabel}
                                </span>
                              )}
                            </>
                          ) : (
                            <span className="text-[#C8B99F]">
                              მარცხენა კლიკი: ა→ბ→ც→დ წერტილები · მარჯვენა: ბოლოს წაშლა
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {wps.length > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setLinePlacement((prev) => ({
                                  ...prev,
                                  waypoints: prev.waypoints.slice(0, -1),
                                }));
                                if (wps.length <= 1) setLineBlueprintPlan(null);
                                tacticalAudio.play('click');
                              }}
                              className="min-h-[44px] sm:min-h-[36px] px-2.5 py-1.5 rounded text-xs font-semibold bg-[#2A221A] hover:bg-[#3A2F24] border border-[#7A5730]/70 text-[#E6DAC3] flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                            >
                              <span>← ბოლო</span>
                            </button>
                          )}

                          {wps.length >= 2 && (
                            <button
                              type="button"
                              onClick={() => {
                                setLinePlacement((prev) => ({
                                  ...prev,
                                  waypoints: [],
                                }));
                                setLineBlueprintPlan(null);
                                tacticalAudio.play('click');
                              }}
                              className="min-h-[44px] sm:min-h-[36px] px-2.5 py-1.5 rounded text-xs font-semibold bg-[#2A221A] hover:bg-[#3A2F24] border border-[#7A5730]/70 text-[#E6DAC3] flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                            >
                              <RotateCw className="w-3.5 h-3.5 shrink-0" />
                              <span>თავიდან</span>
                            </button>
                          )}

                          <button
                            type="button"
                            disabled={!canConfirmLine}
                            onClick={commitLineBlueprint}
                            className={`min-h-[44px] sm:min-h-[36px] px-3.5 py-1.5 rounded text-xs font-bold border flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                              canConfirmLine
                                ? 'bg-[#15803D] hover:bg-[#16A34A] border-[#4ADE80]/80 text-white cursor-pointer shadow-md'
                                : 'bg-[#1D241E] border-[#374151]/70 text-[#86918A] cursor-not-allowed'
                            }`}
                          >
                            <Check className="w-4 h-4 shrink-0" />
                            <span>დასტური</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setLinePlacement((prev) => ({
                                ...prev,
                                active: false,
                                waypoints: [],
                              }));
                              setLineBlueprintPlan(null);
                              setPendingBuildModuleId(null);
                              setPendingRoadAction(null);
                            }}
                            className="min-h-[44px] sm:min-h-[36px] px-3 py-1.5 rounded text-xs font-semibold bg-[#2E261E] hover:bg-[#3F3327] border border-[#7A5730]/80 text-[#E6DAC3] flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                          >
                            <X className="w-3.5 h-3.5 shrink-0" />
                            <span>გაუქმება</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })()}

              {/* Floating Selected Bridge Inspector (Widen 1->2->3, Upgrade Wood->Stone, Demolish ANY bridge) */}
              {mode === 'play' &&
                user &&
                currentPlayer &&
                !bridgePlacement.active &&
                selectedBridgeId &&
                (() => {
                  const bridge = (snapshot.bridges ?? []).find((b) => b.id === selectedBridgeId);
                  if (!bridge) return null;
                  const stoneUnlocked = hasStoneBridgeTech(currentPlayer.researchedTechs);
                  const widenCost =
                    bridge.widthTier < 3
                      ? computeBridgeWidenCost(
                          bridge.sectionCount,
                          bridge.material,
                          snapshot.parameters,
                        )
                      : null;
                  const canAffordWiden = widenCost
                    ? canAfford(currentPlayer.resources, widenCost)
                    : false;
                  const stoneCost =
                    bridge.material === 'wood'
                      ? computeBridgeStoneUpgradeCost(
                          bridge.sectionCount,
                          bridge.widthTier,
                          snapshot.parameters,
                        )
                      : null;
                  const canAffordStone = stoneCost
                    ? canAfford(currentPlayer.resources, stoneCost)
                    : false;
                  const isConfirmingDemolish = confirmDemolishBridgeId === bridge.id;
                  const bridgeDurSec = computeBridgeBuildTimeSec(
                    bridge.sectionCount,
                    bridge.material,
                    snapshot.parameters,
                  );
                  const bridgeDurMins = Math.floor(bridgeDurSec / 60);
                  const bridgeDurRem = bridgeDurSec % 60;
                  const bridgeDurLabel =
                    bridgeDurMins > 0
                      ? bridgeDurRem > 0
                        ? `${bridgeDurMins} წთ ${bridgeDurRem} წმ`
                        : `${bridgeDurMins} წთ`
                      : `${bridgeDurRem} წმ`;

                  return (
                    <div className="pointer-events-auto absolute bottom-[174px] sm:bottom-[184px] left-1/2 -translate-x-1/2 z-30 w-[min(94vw,560px)] bg-[#1F1A14]/96 border border-[#C89B3C]/80 rounded shadow-2xl px-3.5 py-2.5 text-[#F2E9D8]">
                      <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#6B4A27]/60">
                        <div className="flex items-center gap-2 min-w-0">
                          <Anchor className="w-4 h-4 text-[#E5C169] shrink-0" />
                          <span className="text-xs font-bold truncate">
                            {bridge.material === 'stone' ? 'ქვის თაღოვანი ხიდი' : 'ხის ხიდი'}
                          </span>
                          <span className="text-[11px] font-numeric tabular-nums text-[#D6C9B4] border-l border-[#6B4A27] pl-2 whitespace-nowrap">
                            {bridge.sectionCount} სექცია · სიგანე {bridge.widthTier}/3 · HP {Math.round(bridge.hp)}/{bridge.maxHp}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedBridgeId(null);
                            setConfirmDemolishBridgeId(null);
                          }}
                          className="p-1 text-[#C8B99F] hover:text-white cursor-pointer"
                          aria-label="დახურვა"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>

                      {!bridge.completed ? (
                        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                          <div className="flex-1 min-w-[180px]">
                            <div className="flex justify-between text-[11px] text-[#E5C169] font-semibold mb-1 font-numeric tabular-nums">
                              <span>მშენებლობა მიმდინარეობს ნაპირიდან</span>
                              <span>{Math.round(bridge.buildProgress * 100)}%</span>
                            </div>
                            <div className="w-full h-2 bg-[#14100C] border border-[#6B4A27] overflow-hidden">
                              <div
                                className="h-full bg-[#EAB308] transition-all"
                                style={{ width: `${Math.max(4, Math.round(bridge.buildProgress * 100))}%` }}
                              />
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                const workers = Object.values(snapshot.entities)
                                  .filter(
                                    (e) =>
                                      e.ownerUid === user.uid &&
                                      e.entityType === 'unit' &&
                                      e.hp > 0 &&
                                      snapshot.parameters.units[e.moduleId]?.canBuild,
                                  )
                                  .sort(
                                    (a, b) =>
                                      Math.hypot(a.x - bridge.bankA.x, a.y - bridge.bankA.y) -
                                      Math.hypot(b.x - bridge.bankA.x, b.y - bridge.bankA.y),
                                  );
                                if (workers.length === 0) {
                                  showToast('გლეხი ვერ მოიძებნა.', 'error');
                                  return;
                                }
                                sendCommand({
                                  type: 'command:assign_bridge_builder',
                                  bridgeId: bridge.id,
                                  workerIds: [workers[0].id],
                                });
                                tacticalAudio.play('build');
                              }}
                              className="px-2.5 py-1.5 rounded text-xs font-semibold bg-[#7A5730] hover:bg-[#91693B] border border-[#C89B3C] text-white cursor-pointer whitespace-nowrap"
                            >
                              გლეხის გაგზავნა
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                sendCommand({
                                  type: 'command:demolish_bridge',
                                  bridgeId: bridge.id,
                                });
                                setSelectedBridgeId(null);
                              }}
                              className="px-2.5 py-1.5 rounded text-xs font-semibold bg-[#5C1A1B] hover:bg-[#7A2324] border border-[#EF4444]/70 text-[#FEE2E2] cursor-pointer whitespace-nowrap"
                            >
                              გაუქმება
                            </button>
                          </div>
                        </div>
                      ) : bridge.widening ? (
                        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                          <div className="flex-1 min-w-[180px]">
                            <div className="flex justify-between text-[11px] text-[#86EFAC] font-semibold mb-1 font-numeric tabular-nums">
                              <span>
                                გაფართოება ({bridge.widthTier}→{bridge.widening.targetWidthTier} ზოლი)
                              </span>
                              <span>{Math.round(bridge.widening.buildProgress * 100)}%</span>
                            </div>
                            <div className="w-full h-2 bg-[#14100C] border border-[#6B4A27] overflow-hidden">
                              <div
                                className="h-full bg-[#4ADE80] transition-all"
                                style={{
                                  width: `${Math.max(4, Math.round(bridge.widening.buildProgress * 100))}%`,
                                }}
                              />
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                const workers = Object.values(snapshot.entities)
                                  .filter(
                                    (e) =>
                                      e.ownerUid === user.uid &&
                                      e.entityType === 'unit' &&
                                      e.hp > 0 &&
                                      snapshot.parameters.units[e.moduleId]?.canBuild,
                                  )
                                  .sort(
                                    (a, b) =>
                                      Math.hypot(a.x - bridge.bankA.x, a.y - bridge.bankA.y) -
                                      Math.hypot(b.x - bridge.bankA.x, b.y - bridge.bankA.y),
                                  );
                                if (workers.length === 0) {
                                  showToast('გლეხი ვერ მოიძებნა.', 'error');
                                  return;
                                }
                                sendCommand({
                                  type: 'command:assign_bridge_builder',
                                  bridgeId: bridge.id,
                                  workerIds: [workers[0].id],
                                });
                                tacticalAudio.play('build');
                              }}
                              className="px-2.5 py-1.5 rounded text-xs font-semibold bg-[#7A5730] hover:bg-[#91693B] border border-[#C89B3C] text-white cursor-pointer whitespace-nowrap"
                            >
                              გლეხის გაგზავნა
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                sendCommand({
                                  type: 'command:cancel_bridge_widen',
                                  bridgeId: bridge.id,
                                });
                                tacticalAudio.play('click');
                              }}
                              className="px-2.5 py-1.5 rounded text-xs font-semibold bg-[#5C1A1B] hover:bg-[#7A2324] border border-[#EF4444]/70 text-[#FEE2E2] cursor-pointer whitespace-nowrap"
                            >
                              გაუქმება
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            {/* Upgrade 1: Widen Bridge (1 -> 2 -> 3 parallel sections) */}
                            {bridge.widthTier < 3 && widenCost ? (
                              <button
                                type="button"
                                disabled={!canAffordWiden}
                                title={`ხანგრძლივობა: ~${bridgeDurLabel}`}
                                onClick={() => {
                                  sendCommand({
                                    type: 'command:upgrade_bridge',
                                    bridgeId: bridge.id,
                                    upgradeKind: 'widen',
                                  });
                                  tacticalAudio.play('build');
                                }}
                                className={`px-2.5 py-1.5 rounded text-xs font-semibold flex items-center gap-1.5 border whitespace-nowrap ${
                                  canAffordWiden
                                    ? 'bg-[#2B3E2B] hover:bg-[#355235] border-[#4ADE80]/70 text-[#E7F9E7] cursor-pointer'
                                    : 'bg-[#26201A] border-[#6B543D]/60 text-[#998B77] cursor-not-allowed'
                                }`}
                              >
                                <ArrowUpCircle className="w-3.5 h-3.5 shrink-0" />
                                <span>
                                  გაფართოება ({bridge.widthTier}→{bridge.widthTier + 1} ზოლი)
                                </span>
                                <span className="text-[11px] font-numeric tabular-nums opacity-90">
                                  ({formatResourceCost(widenCost, snapshot.parameters).map((c) => `${c.amount} ${c.name}`).join(' · ')} · ~{bridgeDurLabel})
                                </span>
                              </button>
                            ) : (
                              <span className="px-2.5 py-1.5 rounded text-xs font-semibold bg-[#221D17] border border-[#6B4A27]/60 text-[#A89A84] whitespace-nowrap">
                                მაქსიმალური სიგანე (3/3 ზოლი)
                              </span>
                            )}

                            {/* Upgrade 2: Wood -> Stone Arched Bridge (gated by Academy tech) */}
                            {bridge.material === 'wood' && stoneCost && (
                              <button
                                type="button"
                                disabled={!stoneUnlocked || !canAffordStone}
                                title={
                                  stoneUnlocked
                                    ? 'ქვის თაღოვან ხიდად გადაკეთება'
                                    : 'ჯერ აკადემიაში გამოიგონე „ქვის ხიდების არქიტექტურა“'
                                }
                                onClick={() => {
                                  if (!stoneUnlocked || !canAffordStone) return;
                                  sendCommand({
                                    type: 'command:upgrade_bridge',
                                    bridgeId: bridge.id,
                                    upgradeKind: 'stone',
                                  });
                                  tacticalAudio.play('build');
                                }}
                                className={`px-2.5 py-1.5 rounded text-xs font-semibold flex items-center gap-1.5 border whitespace-nowrap ${
                                  stoneUnlocked && canAffordStone
                                    ? 'bg-[#3C4650] hover:bg-[#4B5864] border-[#CBD5E1]/70 text-white cursor-pointer'
                                    : 'bg-[#26201A] border-[#6B543D]/60 text-[#998B77] cursor-not-allowed'
                                }`}
                              >
                                {!stoneUnlocked ? (
                                  <>
                                    <Lock className="w-3.5 h-3.5 shrink-0" />
                                    <span>ქვის ხიდი (აკადემია)</span>
                                  </>
                                ) : (
                                  <>
                                    <ArrowUpCircle className="w-3.5 h-3.5 shrink-0" />
                                    <span>ქვის ხიდად გადაკეთება</span>
                                    <span className="text-[11px] font-numeric tabular-nums opacity-90">
                                      ({formatResourceCost(stoneCost, snapshot.parameters).map((c) => `${c.amount} ${c.name}`).join(' · ')})
                                    </span>
                                  </>
                                )}
                              </button>
                            )}
                          </div>

                          {/* Demolish ANY Bridge (tactical destruction of pre-built or player-built bridges) */}
                          <div className="flex items-center gap-1.5 shrink-0">
                            {isConfirmingDemolish ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    sendCommand({
                                      type: 'command:demolish_bridge',
                                      bridgeId: bridge.id,
                                    });
                                    tacticalAudio.play('combat');
                                    setSelectedBridgeId(null);
                                    setConfirmDemolishBridgeId(null);
                                  }}
                                  className="px-2.5 py-1.5 rounded text-xs font-bold bg-[#991B1B] hover:bg-[#B91C1C] border border-[#FCA5A5] text-white cursor-pointer whitespace-nowrap"
                                >
                                  დადასტურება
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDemolishBridgeId(null)}
                                  className="px-2 py-1.5 rounded text-xs font-semibold bg-[#2E261E] hover:bg-[#3F3327] border border-[#7A5730] text-[#E6DAC3] cursor-pointer whitespace-nowrap"
                                >
                                  გაუქმება
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDemolishBridgeId(bridge.id)}
                                className="px-2.5 py-1.5 rounded text-xs font-semibold bg-[#4E1A1B] hover:bg-[#6D2224] border border-[#EF4444]/70 text-[#FECACA] flex items-center gap-1 cursor-pointer whitespace-nowrap"
                              >
                                <Trash2 className="w-3.5 h-3.5 shrink-0" />
                                <span>დანგრევა</span>
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}

              {/* Cossacks-style translucent floating bottom HUD */}
              {!(mode === 'editor' && admin) && !recoveryModalState?.open && (
                <BottomRtsHud
                  snapshot={snapshot}
                  currentPlayer={currentPlayer}
                  selectedEntities={selectedEntities}
                  pendingBuildModuleId={pendingBuildModuleId}
                  pendingRoadAction={pendingRoadAction}
                  pendingBridgeBuildActive={bridgePlacement.active}
                  pendingRallyBuildingId={pendingRallyBuildingId}
                  pendingPatrolMode={pendingPatrolMode}
                  onStartBuildPlacement={(bId) => {
                    setPendingRoadAction(null);
                    setBridgePlacement({ active: false, bankA: null, bankB: null, material: 'wood' });
                    setSelectedBridgeId(null);
                    setPendingRallyBuildingId(null);
                    setPendingPatrolMode(false);
                    setPendingGateOrientation('auto');
                    if (bId === 'palisade' || bId === 'stone_wall') {
                      const alreadySame =
                        linePlacement.active &&
                        linePlacement.mode === 'wall' &&
                        linePlacement.targetId === bId;
                      if (alreadySame) {
                        setLinePlacement((prev) => ({
                          ...prev,
                          active: false,
                          waypoints: [],
                        }));
                        setLineBlueprintPlan(null);
                        setPendingBuildModuleId(null);
                      } else {
                        setLinePlacement({
                          active: true,
                          mode: 'wall',
                          targetId: bId,
                          waypoints: [],
                        });
                        setLineBlueprintPlan(null);
                        setPendingBuildModuleId(bId);
                      }
                    } else {
                      setLinePlacement((prev) => ({
                        ...prev,
                        active: false,
                        waypoints: [],
                      }));
                      setLineBlueprintPlan(null);
                      setPendingBuildTile(null);
                      setPendingGateOrientation('auto');
                      setPendingBuildModuleId(bId);
                    }
                  }}
                  onStartRoadAction={(action) => {
                    setPendingBuildModuleId(null);
                    setPendingGateOrientation('auto');
                    setBridgePlacement({ active: false, bankA: null, bankB: null, material: 'wood' });
                    setSelectedBridgeId(null);
                    setPendingRallyBuildingId(null);
                    setPendingPatrolMode(false);
                    if (action === 'build_or_upgrade') {
                      setLinePlacement({
                        active: true,
                        mode: 'road',
                        targetId: 'road_dirt',
                        waypoints: [],
                      });
                      setLineBlueprintPlan(null);
                      setPendingRoadAction('build_or_upgrade');
                    } else {
                      setLinePlacement((prev) => ({
                        ...prev,
                        active: false,
                        waypoints: [],
                      }));
                      setLineBlueprintPlan(null);
                      setPendingRoadAction(action);
                    }
                  }}
                  onToggleBridgeBuildMode={() => {
                    setPendingBuildModuleId(null);
                    setPendingGateOrientation('auto');
                    setPendingRoadAction(null);
                    setLinePlacement((prev) => ({
                      ...prev,
                      active: false,
                      waypoints: [],
                    }));
                    setLineBlueprintPlan(null);
                    setPendingRallyBuildingId(null);
                    setPendingPatrolMode(false);
                    setSelectedBridgeId(null);
                    setConfirmDemolishBridgeId(null);
                    setBridgePlacement((prev) =>
                      prev.active
                        ? { active: false, bankA: null, bankB: null, material: 'wood' }
                        : { active: true, bankA: null, bankB: null, material: 'wood' },
                    );
                  }}
                  onStartRallyPlacement={(bEntityId) => {
                    setPendingBuildModuleId(null);
                    setPendingGateOrientation('auto');
                    setPendingRoadAction(null);
                    setLinePlacement((prev) => ({
                      ...prev,
                      active: false,
                      waypoints: [],
                    }));
                    setLineBlueprintPlan(null);
                    setBridgePlacement({ active: false, bankA: null, bankB: null, material: 'wood' });
                    setPendingPatrolMode(false);
                    setPendingRallyBuildingId(bEntityId);
                  }}
                  onStartPatrolPlacement={(active) => {
                    setPendingBuildModuleId(null);
                    setPendingGateOrientation('auto');
                    setPendingRoadAction(null);
                    setLinePlacement((prev) => ({
                      ...prev,
                      active: false,
                      waypoints: [],
                    }));
                    setLineBlueprintPlan(null);
                    setBridgePlacement({ active: false, bankA: null, bankB: null, material: 'wood' });
                    setPendingRallyBuildingId(null);
                    setPendingPatrolMode(active);
                  }}
                  onResetRallyPoint={(bEntityId) => {
                    setPendingRallyBuildingId(null);
                    sendCommand({
                      type: 'command:set_rally_point',
                      buildingEntityId: bEntityId,
                      targetX: null,
                      targetY: null,
                    });
                    tacticalAudio.play('click');
                  }}
                  onSelectAllMyWorkers={handleSelectAllMyWorkers}
                  onSelectIdleMyWorkers={handleSelectIdleMyWorkers}
                  onFocusSingleEntity={(ent) => {
                    setPendingRallyBuildingId(null);
                    setPendingPatrolMode(false);
                    setSelectedIds(new Set([ent.id]));
                    setFocusTarget({ x: ent.x, y: ent.y, seq: Date.now() });
                    tacticalAudio.play('click');
                  }}
                  onFocusSelection={handleFocusSelection}
                  onTrainUnit={(
                    buildingEntityId,
                    unitModuleId,
                    gender?: WorkerGender,
                    count?: number,
                  ) => {
                    sendCommand({
                      type: 'command:train',
                      buildingEntityId,
                      unitModuleId,
                      gender,
                      count,
                    });
                    tacticalAudio.play('build');
                  }}
                  onUpgradeBuilding={(buildingEntityId) => {
                    sendCommand({
                      type: 'command:upgrade_building',
                      buildingEntityId,
                    });
                    tacticalAudio.play('save');
                  }}
                  onReseedFarm={(buildingEntityId) => {
                    sendCommand({
                      type: 'command:reseed_farm',
                      buildingEntityId,
                    });
                    tacticalAudio.play('build');
                  }}
                  onToggleFarmAutoReseed={(buildingEntityId) => {
                    const currentEnabled =
                      snapshot.entities[buildingEntityId]?.autoReseed !== false;
                    sendCommand({
                      type: 'command:toggle_farm_auto_reseed',
                      buildingEntityId,
                      enabled: !currentEnabled,
                    });
                    tacticalAudio.play('click');
                  }}
                  onResearchTech={(buildingEntityId, techId) => {
                    sendCommand({
                      type: 'command:research_tech',
                      buildingEntityId,
                      techId,
                    });
                    tacticalAudio.play('save');
                  }}
                  onResearchUnitUpgrade={(buildingEntityId, unitModuleId, stat) => {
                    sendCommand({
                      type: 'command:research_unit_upgrade',
                      buildingEntityId,
                      unitModuleId,
                      stat,
                    });
                    tacticalAudio.play('save');
                  }}
                  onCancelBuildingAction={(args) => {
                    sendCommand({
                      type: 'command:cancel_building_action',
                      buildingEntityId: args.buildingEntityId,
                      action: args.action,
                      unitModuleId: args.unitModuleId,
                      techId: args.techId,
                      count: args.count,
                    });
                    tacticalAudio.play('click');
                  }}
                  onMarketTrade={(
                    buildingEntityId,
                    sellResourceId,
                    buyResourceId,
                    sellAmount,
                  ) => {
                    sendCommand({
                      type: 'command:market_trade',
                      buildingEntityId,
                      sellResourceId,
                      buyResourceId,
                      sellAmount,
                    });
                    tacticalAudio.play('save');
                  }}
                  onStopUnits={(unitIds) => {
                    sendCommand({ type: 'command:stop', unitIds });
                    tacticalAudio.play('click');
                  }}
                  onSetUnitsStance={(unitIds, stance) => {
                    sendCommand({ type: 'command:set_stance', unitIds, stance });
                    tacticalAudio.play('click');
                  }}
                  onReturnCargo={(workerIds) => {
                    sendCommand({ type: 'command:return_cargo', workerIds });
                    tacticalAudio.play('click');
                  }}
                  onDestroyEntities={(entityIds) => {
                    sendCommand({ type: 'command:destroy_entities', entityIds });
                    tacticalAudio.play('click');
                  }}
                  onToggleGate={(buildingEntityId) => {
                    sendCommand({ type: 'command:toggle_gate', buildingEntityId });
                    tacticalAudio.play('click');
                  }}
                  onEvaluateCouncil={handleEvaluateCouncil}
                  councilLoading={councilLoading}
                  councilError={councilError}
                  councilResult={councilResult}
                />
              )}
            </main>

            {/* Centered Near-Fullscreen Admin Modal (Default when Editor mode is open) */}
            {mode === 'editor' && admin && !mapEditorEnabled && (
              <div className="fixed inset-0 z-30 flex items-stretch md:items-center justify-center bg-black/70 p-0 md:p-5 overflow-hidden md:overflow-y-auto">
                <AdminEditorPanel
                  parameters={snapshot.parameters}
                  permanentElements={permanentElements}
                  editorState={editorState}
                  savingBusy={savingBusy}
                  mapEditorEnabled={false}
                  onToggleMapEditor={(enabled) => {
                    setMapEditorEnabled(enabled);
                    if (enabled) setMobilePanelOpen(true);
                  }}
                  onChangeEditorState={setEditorState}
                  onDeletePermanentElement={handleDeletePermanentElement}
                  onSaveParameters={handleSaveParameters}
                  onRegenerateMap={handleRegenerateMap}
                  onResetMySession={() => {
                    const targetSec = snapshotRef.current.sectorId || activeSectorId;
                    pendingIntentionalFreshSectorRef.current = targetSec;
                    saveGuardBlockedRef.current = false;
                    setSaveGuardBlocked(false);
                    deleteEstateFromBrowser(targetSec);
                    sectorWatermarkRef.current.delete(targetSec);
                    recoveryCandidatesBySectorRef.current.delete(targetSec);
                    if (user) clearPersistedFogForSector(user.uid, targetSec);
                    setFogResetSeq((s) => s + 1);
                    sendCommand({ type: 'admin:reset_player_session' });
                  }}
                  onCheckAssetUpdates={() => runAssetSync(true)}
                  onOpenStorageManager={() => handleOpenStorageManager('disk')}
                  syncingAssets={syncingAssets}
                  onExitEditorMode={() => handleSwitchGameMode('play')}
                />
              </div>
            )}

            {/* Compact Right-Hand Map Editor Sidebar (Only when user activates Map Editor) */}
            {mode === 'editor' && admin && mapEditorEnabled && (
              <>
                {mobilePanelOpen && (
                  <div
                    onClick={() => setMobilePanelOpen(false)}
                    className="lg:hidden absolute inset-0 bg-black/55 z-20"
                  />
                )}
                <div
                  className={`${
                    mobilePanelOpen
                      ? 'absolute lg:static inset-y-0 right-0 z-30 w-[min(92vw,370px)] lg:w-auto flex'
                      : 'hidden lg:flex'
                  } h-full shrink-0`}
                >
                  <AdminEditorPanel
                    parameters={snapshot.parameters}
                    permanentElements={permanentElements}
                    editorState={editorState}
                    savingBusy={savingBusy}
                    mapEditorEnabled={true}
                    onToggleMapEditor={(enabled) => {
                      setMapEditorEnabled(enabled);
                      setMobilePanelOpen(false);
                    }}
                    onChangeEditorState={setEditorState}
                    onDeletePermanentElement={handleDeletePermanentElement}
                    onSaveParameters={handleSaveParameters}
                    onRegenerateMap={handleRegenerateMap}
                    onResetMySession={() => {
                      const targetSec = snapshotRef.current.sectorId || activeSectorId;
                      pendingIntentionalFreshSectorRef.current = targetSec;
                      saveGuardBlockedRef.current = false;
                      setSaveGuardBlocked(false);
                      deleteEstateFromBrowser(targetSec);
                      sectorWatermarkRef.current.delete(targetSec);
                      recoveryCandidatesBySectorRef.current.delete(targetSec);
                      if (user) clearPersistedFogForSector(user.uid, targetSec);
                      setFogResetSeq((s) => s + 1);
                      sendCommand({ type: 'admin:reset_player_session' });
                    }}
                    onCheckAssetUpdates={() => runAssetSync(true)}
                    onOpenStorageManager={() => handleOpenStorageManager('disk')}
                    syncingAssets={syncingAssets}
                    onClose={() => setMobilePanelOpen(false)}
                    onExitEditorMode={() => handleSwitchGameMode('play')}
                  />
                </div>
              </>
            )}
          </div>
          <BottomResourceBar snapshot={snapshot} currentPlayer={currentPlayer} />
        </div>
      )}
      <GameMenuModal
        open={gameMenuOpen && screen === 'world' && Boolean(user)}
        isAdmin={admin}
        mode={mode}
        isRaiding={isRaiding}
        savingEstate={savingEstate}
        overwriteProtectionActive={saveGuardBlocked}
        backups={menuBackups}
        loadingBackups={loadingBackups}
        restoringBackup={restoringBackup}
        allianceLabel={
          currentPlayer?.allianceKingdomName ||
          userProfile?.allianceKingdomName ||
          currentPlayer?.kingdomName ||
          userProfile?.kingdomName ||
          currentPlayer?.displayName ||
          userProfile?.displayName ||
          'ფეოდალი'
        }
        onClose={() => setGameMenuOpen(false)}
        onOpenIdentityModal={() => {
          setGameMenuOpen(false);
          handleOpenIdentityModal();
          tacticalAudio.play('click');
        }}
        onOpenSettings={() => {
          setGameMenuOpen(false);
          handleOpenStorageManager('audio');
          tacticalAudio.play('click');
        }}
        onToggleEditor={() => {
          setGameMenuOpen(false);
          handleSwitchGameMode(mode === 'editor' ? 'play' : 'editor');
          tacticalAudio.play('click');
        }}
        onSaveEstateNow={() => {
          setGameMenuOpen(false);
          void persistOwnEstate({ toCloud: true, notify: true });
        }}
        onRefreshBackups={() => {
          void refreshMenuBackups(activeSectorId);
        }}
        onRestoreBackup={handleRestoreBackup}
        onExitToTitle={handleExitToTitle}
      />
      <EstateRecoveryModal
        open={Boolean(recoveryModalState?.open && screen === 'world' && user)}
        sectorName={
          recoveryModalState?.sectorName ||
          snapshot.sectorName ||
          activeSectorId
        }
        reasonMessage={
          recoveryModalState?.reasonMessage ||
          'ღრუბლიდან სამფლობელოს დადასტურება ვერ მოხერხდა.'
        }
        backups={menuBackups}
        loadingBackups={loadingBackups}
        restoringBackup={restoringBackup}
        onRetryCloud={() => void handleRetryCloudRecovery()}
        onRestoreBackup={handleRestoreBackup}
        onGoToGlobalMap={() => {
          setRecoveryModalState(null);
          setScreen('global_map');
          void refreshGlobalSectors();
        }}
        onConfirmFreshStart={handleConfirmFreshStartFromRecovery}
      />
      <StorageManagerModal
        open={storageModalOpen}
        stats={cacheStats}
        syncingAssets={syncingAssets}
        initialTab={settingsTab}
        onClose={() => setStorageModalOpen(false)}
        onCheckUpdates={() => runAssetSync(true)}
        onRequestPersistentStorage={handleRequestPersistentStorage}
        onClearStorage={handleClearLocalStorage}
        onRefreshStats={async () => {
          const fresh = await getLocalCacheStats();
          setCacheStats(fresh);
        }}
      />
      <PlayerIdentityModal
        open={identityModalOpen}
        isAdmin={admin}
        profile={userProfile}
        alliances={alliances}
        busy={identityBusy}
        errorMsg={identityError}
        onClose={() => setIdentityModalOpen(false)}
        onSaveIdentity={(dName, kName) => void handleSaveIdentity(dName, kName)}
        onCreateAlliance={(name, kName, color) =>
          void handleCreateAlliance(name, kName, color)
        }
        onJoinAlliance={(al) => void handleJoinAlliance(al)}
        onLeaveAlliance={(alId) => void handleLeaveAlliance(alId)}
        onUpdateAlliance={(al, name, kName, color) =>
          void handleUpdateAlliance(al, name, kName, color)
        }
      />
      </InstallPromptGate>
    </ErrorBoundary>
  );
}

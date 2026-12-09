import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import {
  db,
  handleFirestoreError,
  isFirestoreWriteQuotaExhausted,
  OperationType,
} from './client.ts';
import type {
  GameParameters,
  GlobalRegionId,
  GlobalSectorRecord,
  PermanentMapElement,
  SavedEstateSnapshot,
  TerrainType,
  WorldMapMeta,
  WorldSnapshot,
} from '../core/types.ts';
import { sanitizeParameters } from '../core/parameters.ts';
import {
  DEFAULT_REGION_ID,
  DEFAULT_SECTOR_ID,
  getSectorById,
} from '../core/map/georgiaGlobalMap.ts';

const MAIN_MAP_ID = 'main';
const LIVE_CONFIG_ID = 'live';
const LOCAL_ESTATE_PREFIX = 'samefo_estate_v8_';
const LOCAL_SECTOR_PREFIX = 'samefo_my_sector_v8_';
const LOCAL_LIVE_CONFIG_KEY = 'samefo_live_config_v12';

const syncedUsersCache = new Map<string, string>();
const lastSectorWriteSignature = new Map<string, string>();
const lastEstateWriteSignature = new Map<string, string>();
let liveConfigExistsInCloud: boolean | null = null;

export async function syncUserProfile(
  user: User,
  houseColor: string,
): Promise<void> {
  if (isFirestoreWriteQuotaExhausted()) return;
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  const safeName = (user.displayName || 'ფეოდალი').slice(0, 80);
  const safeColor = /^#[0-9a-fA-F]{6}$/.test(houseColor) ? houseColor : '#9E2A2B';
  const cacheSig = `${safeName}|${safeColor}`;
  if (syncedUsersCache.get(user.uid) === cacheSig) return;

  try {
    const snap = await withCloudTimeout(getDoc(ref));
    if (!snap.exists()) {
      if (isFirestoreWriteQuotaExhausted()) return;
      await withCloudTimeout(
        setDoc(ref, {
          uid: user.uid,
          displayName: safeName,
          houseColor: safeColor,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
      );
    } else {
      const existingData = snap.data();
      if (existingData?.displayName !== safeName) {
        if (isFirestoreWriteQuotaExhausted()) return;
        await withCloudTimeout(
          updateDoc(ref, {
            displayName: safeName,
            updatedAt: serverTimestamp(),
          }),
        );
      }
    }
    syncedUsersCache.set(user.uid, cacheSig);
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.WRITE, path);
    } catch {
      // Do not interrupt gameplay if profile sync is throttled
    }
  }
}

/* ============================================================================
 * Browser localStorage + Firestore Dual Persistence for Individual Estates
 * ============================================================================ */

export function extractSavedEstateFromSnapshot(
  snapshot: WorldSnapshot,
  ownerUid: string,
  ownerName: string,
): SavedEstateSnapshot {
  const ownerPlayer = snapshot.players[ownerUid];
  const entities = Object.values(snapshot.entities).filter(
    (ent) =>
      ent.ownerUid === ownerUid ||
      ent.ownerUid === 'neutral' ||
      ent.isPermanentEditorElement,
  );
  const sectorId = snapshot.sectorId || DEFAULT_SECTOR_ID;
  const secDef = getSectorById(sectorId);

  return {
    sectorId,
    regionId: snapshot.regionId || DEFAULT_REGION_ID,
    sectorName: secDef?.name ?? sectorId,
    ownerUid,
    ownerName: ownerName.slice(0, 80),
    houseColor: ownerPlayer?.color ?? '#3B82F6',
    mapWidth: snapshot.mapWidth,
    mapHeight: snapshot.mapHeight,
    mapSeed: snapshot.mapSeed ?? snapshot.parameters.mapGeneration?.seed ?? 1011,
    terrainOverrides: snapshot.terrainOverrides ?? {},
    tileReserves: snapshot.tileReserves ?? {},
    resources: ownerPlayer?.resources ?? {
      food: 300,
      wood: 300,
      stone: 200,
      iron: 100,
      gold: 100,
      coal: 100,
    },
    researchedTechs: ownerPlayer?.researchedTechs ?? [],
    spawnX: ownerPlayer?.spawnX ?? Math.floor(snapshot.mapWidth / 2),
    spawnY: ownerPlayer?.spawnY ?? Math.floor(snapshot.mapHeight / 2),
    entities,
    savedAtMs: Date.now(),
  };
}

export function saveMyClaimedSectorId(uid: string, sectorId: string): void {
  try {
    window.localStorage.setItem(`${LOCAL_SECTOR_PREFIX}${uid}`, sectorId);
  } catch {
    // Ignore storage quota / private mode failures
  }
}

export function loadMyClaimedSectorId(uid: string): string | null {
  try {
    return window.localStorage.getItem(`${LOCAL_SECTOR_PREFIX}${uid}`);
  } catch {
    return null;
  }
}

export function saveEstateToBrowser(estate: SavedEstateSnapshot): void {
  try {
    window.localStorage.setItem(
      `${LOCAL_ESTATE_PREFIX}${estate.sectorId}`,
      JSON.stringify(estate),
    );
  } catch (err) {
    console.warn('Local estate cache save skipped:', err);
  }
}

const CLOUD_OP_TIMEOUT_MS = 6000;
const CLOUD_WRITE_TIMEOUT_MS = 15000;

function withCloudTimeout<T>(
  promise: Promise<T>,
  timeoutMs = CLOUD_OP_TIMEOUT_MS,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = globalThis.setTimeout(() => {
      reject(new Error('Cloud operation timed out'));
    }, timeoutMs);
    promise.then(
      (val) => {
        globalThis.clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        globalThis.clearTimeout(timer);
        reject(err);
      },
    );
  });
}

function normalizeSavedRegionId(
  rawRegionId: unknown,
  sectorId?: string,
): GlobalRegionId {
  const secDef = sectorId ? getSectorById(sectorId) : undefined;
  if (secDef?.regionId) return secDef.regionId;
  const clean = String(rawRegionId ?? '').trim().toLowerCase();
  if (clean === 'kartli') return 'shida_kartli';
  if (clean === 'meskheti') return 'samtskhe_javakheti';
  if (clean === 'racha' || clean === 'lechkhumi') return 'racha_lechkhumi';
  if (clean === 'tusheti' || clean === 'khevsureti') return 'mtskheta_mtianeti';
  const validRegions: readonly GlobalRegionId[] = [
    'adjara',
    'guria',
    'samegrelo',
    'abkhazia',
    'svaneti',
    'racha_lechkhumi',
    'imereti',
    'samtskhe_javakheti',
    'shida_kartli',
    'kvemo_kartli',
    'mtskheta_mtianeti',
    'kakheti',
  ];
  if ((validRegions as readonly string[]).includes(clean)) {
    return clean as GlobalRegionId;
  }
  return DEFAULT_REGION_ID;
}

export function loadEstateFromBrowser(sectorId: string): SavedEstateSnapshot | null {
  try {
    const raw = window.localStorage.getItem(`${LOCAL_ESTATE_PREFIX}${sectorId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SavedEstateSnapshot;
    if (!parsed || typeof parsed !== 'object' || parsed.sectorId !== sectorId) {
      return null;
    }
    return {
      ...parsed,
      regionId: normalizeSavedRegionId(parsed.regionId, sectorId),
    };
  } catch {
    return null;
  }
}

export async function loadAllGlobalSectorsFromFirestore(): Promise<
  Record<string, GlobalSectorRecord>
> {
  const path = 'globalSectors';
  const result: Record<string, GlobalSectorRecord> = {};
  try {
    const q = query(collection(db, 'globalSectors'), limit(100));
    const snap = await withCloudTimeout(getDocs(q));
    snap.forEach((docSnap) => {
      const d = docSnap.data();
      const sectorId = String(d.sectorId ?? docSnap.id);
      const secDef = getSectorById(sectorId);
      const bCount = Number(d.buildingsCount ?? 0);
      const uCount = Number(d.unitsCount ?? 0);
      result[sectorId] = {
        sectorId,
        regionId: normalizeSavedRegionId(d.regionId, sectorId),
        sectorName: secDef?.name ?? sectorId,
        ownerUid: String(d.ownerUid ?? ''),
        ownerName: String(d.ownerName ?? ''),
        houseColor: String(d.ownerColor ?? '#3B82F6'),
        buildingsCount: bCount,
        unitsCount: uCount,
        defensePower: bCount * 10 + uCount * 5,
        underRaid: Boolean(d.underRaid),
        updatedAtMs: Number(d.updatedAtMs ?? 0),
      };
    });
  } catch (error) {
    console.warn('Global sectors read warning:', error);
    try {
      handleFirestoreError(error, OperationType.LIST, path);
    } catch {
      // Fall back gracefully if rules are being deployed or offline
    }
  }
  return result;
}

export async function claimOrUpdateGlobalSectorInFirestore(
  record: GlobalSectorRecord,
): Promise<void> {
  if (isFirestoreWriteQuotaExhausted()) return;
  const safeId = record.sectorId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
  const path = `globalSectors/${safeId}`;
  const ref = doc(db, 'globalSectors', safeId);

  const normalizedRegion = normalizeSavedRegionId(record.regionId, safeId);
  const safeName = (record.ownerName || 'ფეოდალი').slice(0, 80);
  const safeColor =
    record.houseColor && /^#[0-9a-fA-F]{6}$/.test(record.houseColor)
      ? record.houseColor
      : '#3B82F6';
  const bCount = Math.max(0, Math.floor(record.buildingsCount || 0));
  const uCount = Math.max(0, Math.floor(record.unitsCount || 0));
  const raidFlag = Boolean(record.underRaid);

  // Skip no-op writes when sector summary has not changed
  const writeSig = `${record.ownerUid}|${safeName}|${safeColor}|${bCount}|${uCount}|${raidFlag}`;
  if (lastSectorWriteSignature.get(safeId) === writeSig) return;

  const payload = {
    sectorId: safeId,
    regionId: normalizedRegion,
    ownerUid: record.ownerUid || '',
    ownerName: safeName,
    ownerColor: safeColor,
    buildingsCount: bCount,
    unitsCount: uCount,
    underRaid: raidFlag,
    updatedAtMs: Date.now(),
  };

  try {
    const existing = await withCloudTimeout(getDoc(ref));
    if (isFirestoreWriteQuotaExhausted()) return;
    if (!existing.exists()) {
      await withCloudTimeout(
        setDoc(ref, {
          ...payload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
        CLOUD_WRITE_TIMEOUT_MS,
      );
    } else {
      await withCloudTimeout(
        updateDoc(ref, {
          ...payload,
          updatedAt: serverTimestamp(),
        }),
        CLOUD_WRITE_TIMEOUT_MS,
      );
    }
    lastSectorWriteSignature.set(safeId, writeSig);
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.WRITE, path);
    } catch {
      // Do not block UI flow when cloud write fails or times out
    }
  }
}

export async function saveEstateToFirestore(
  estate: SavedEstateSnapshot,
): Promise<void> {
  if (isFirestoreWriteQuotaExhausted()) return;
  const safeId = estate.sectorId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
  const path = `estates/${safeId}`;
  const ref = doc(db, 'estates', safeId);

  // Compact entities & omit bulky default tileReserves from Firestore document
  // (tileReserves remain in free localStorage; stripping them cuts Firestore write units by ~85%)
  const compactEntities = (estate.entities ?? []).map((ent) => ({
    id: ent.id,
    moduleId: ent.moduleId,
    entityType: ent.entityType,
    ownerUid: ent.ownerUid,
    ownerName: ent.ownerName,
    faction: ent.faction,
    regionalStyle: ent.regionalStyle,
    color: ent.color,
    gender: ent.gender,
    x: Math.round(ent.x * 100) / 100,
    y: Math.round(ent.y * 100) / 100,
    hp: Math.round(ent.hp),
    maxHp: Math.round(ent.maxHp),
    level: ent.level,
    completed: ent.completed,
    buildProgress: Math.round(ent.buildProgress * 100) / 100,
    stance: ent.stance,
    attackCooldown: 0,
    productionTimer: 0,
    gatherTimer: 0,
    trainingQueue: ent.trainingQueue ?? [],
    isPermanentEditorElement: ent.isPermanentEditorElement,
  }));

  const roundedResources = {
    food: Math.floor(estate.resources?.food ?? 0),
    wood: Math.floor(estate.resources?.wood ?? 0),
    stone: Math.floor(estate.resources?.stone ?? 0),
    iron: Math.floor(estate.resources?.iron ?? 0),
    gold: Math.floor(estate.resources?.gold ?? 0),
    coal: Math.floor(estate.resources?.coal ?? 0),
  };

  const compactPayload = JSON.stringify({
    houseColor: estate.houseColor,
    terrainOverrides: estate.terrainOverrides,
    entities: compactEntities,
    resources: roundedResources,
    researchedTechs: estate.researchedTechs,
    spawnX: estate.spawnX,
    spawnY: estate.spawnY,
  });

  if (lastEstateWriteSignature.get(safeId) === compactPayload) {
    return;
  }

  if (compactPayload.length > 750_000) {
    console.warn('Estate payload approaching Firestore limit; skipping cloud write.');
    return;
  }

  const baseFields = {
    sectorId: safeId,
    regionId: normalizeSavedRegionId(estate.regionId, safeId),
    ownerUid: estate.ownerUid,
    ownerName: estate.ownerName.slice(0, 80),
    mapWidth: Math.max(24, Math.min(256, Math.round(estate.mapWidth))),
    mapHeight: Math.max(24, Math.min(256, Math.round(estate.mapHeight))),
    mapSeed: Math.round(estate.mapSeed || 1011),
    savedAtMs: estate.savedAtMs || Date.now(),
    payloadJson: compactPayload,
  };

  try {
    const existing = await withCloudTimeout(getDoc(ref));
    if (isFirestoreWriteQuotaExhausted()) return;
    if (!existing.exists()) {
      await withCloudTimeout(
        setDoc(ref, {
          ...baseFields,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
        CLOUD_WRITE_TIMEOUT_MS,
      );
    } else {
      await withCloudTimeout(
        updateDoc(ref, {
          ...baseFields,
          updatedAt: serverTimestamp(),
        }),
        CLOUD_WRITE_TIMEOUT_MS,
      );
    }
    lastEstateWriteSignature.set(safeId, compactPayload);
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.WRITE, path);
    } catch {
      // Do not block UI flow when cloud save fails or times out
    }
  }
}

export async function loadEstateFromFirestore(
  sectorId: string,
): Promise<SavedEstateSnapshot | null> {
  const safeId = sectorId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
  const path = `estates/${safeId}`;
  try {
    const snap = await withCloudTimeout(getDoc(doc(db, 'estates', safeId)), 2400);
    if (!snap.exists()) return null;
    const d = snap.data();
    const parsed =
      typeof d.payloadJson === 'string' ? JSON.parse(d.payloadJson) : {};
    const resolvedId = String(d.sectorId ?? safeId);
    const secDef = getSectorById(resolvedId);
    const mapW = Number(d.mapWidth ?? 128);
    const mapH = Number(d.mapHeight ?? 128);
    const entitiesList = Array.isArray(parsed.entities)
      ? parsed.entities
      : parsed.entities && typeof parsed.entities === 'object'
        ? Object.values(parsed.entities)
        : [];
    return {
      sectorId: resolvedId,
      regionId: normalizeSavedRegionId(d.regionId, resolvedId),
      sectorName: secDef?.name ?? resolvedId,
      ownerUid: String(d.ownerUid ?? ''),
      ownerName: String(d.ownerName ?? 'ფეოდალი'),
      houseColor: String(parsed.houseColor ?? '#3B82F6'),
      mapWidth: mapW,
      mapHeight: mapH,
      mapSeed: Number(d.mapSeed ?? 1011),
      terrainOverrides: parsed.terrainOverrides ?? {},
      tileReserves: parsed.tileReserves ?? {},
      entities: entitiesList,
      resources: parsed.resources ?? {
        food: 300,
        wood: 300,
        stone: 200,
        iron: 100,
        gold: 100,
        coal: 100,
      },
      researchedTechs: Array.isArray(parsed.researchedTechs)
        ? parsed.researchedTechs
        : [],
      spawnX: Number(parsed.spawnX ?? Math.floor(mapW / 2)),
      spawnY: Number(parsed.spawnY ?? Math.floor(mapH / 2)),
      savedAtMs: Number(d.savedAtMs ?? 0),
    };
  } catch (error) {
    console.warn('Estate cloud read warning:', error);
    try {
      handleFirestoreError(error, OperationType.GET, path);
    } catch {
      // Gracefully fall back to browser cache
    }
    return null;
  }
}

/* ============================================================================
 * Permanent Admin Map & Live Game Config
 * ============================================================================ */

export async function loadPermanentWorldFromFirestore(): Promise<{
  meta: WorldMapMeta | null;
  elements: PermanentMapElement[];
}> {
  const mapPath = `worldMaps/${MAIN_MAP_ID}`;
  let meta: WorldMapMeta | null = null;
  try {
    const metaSnap = await withCloudTimeout(getDoc(doc(db, 'worldMaps', MAIN_MAP_ID)));
    if (metaSnap.exists()) {
      const d = metaSnap.data();
      meta = {
        name: String(d.name ?? 'ქართლის სამეფო'),
        gridWidth: Number(d.gridWidth ?? 128),
        gridHeight: Number(d.gridHeight ?? 128),
        terrainOverrides: (d.terrainOverrides ?? {}) as Record<string, TerrainType>,
        updatedBy: String(d.updatedBy ?? ''),
      };
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, mapPath);
  }

  const elementsPath = `worldMaps/${MAIN_MAP_ID}/elements`;
  const elements: PermanentMapElement[] = [];
  try {
    const q = query(
      collection(db, 'worldMaps', MAIN_MAP_ID, 'elements'),
      where('entityType', 'in', ['building', 'unit']),
      limit(250),
    );
    const snap = await withCloudTimeout(getDocs(q));
    snap.forEach((docSnap) => {
      const d = docSnap.data();
      elements.push({
        id: String(d.id ?? docSnap.id),
        moduleId: String(d.moduleId ?? 'samamasakhliso'),
        entityType: d.entityType === 'unit' ? 'unit' : 'building',
        faction:
          d.faction === 'enemy' || d.faction === 'neutral' || d.faction === 'ally'
            ? d.faction
            : 'admin',
        gender:
          d.gender === 'male' || d.gender === 'female' ? d.gender : 'none',
        gridX: Number(d.gridX ?? 0),
        gridY: Number(d.gridY ?? 0),
        createdBy: String(d.createdBy ?? ''),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, elementsPath);
  }

  return { meta, elements };
}

export async function ensureWorldMapExists(
  adminUid: string,
  gridWidth: number,
  gridHeight: number,
  terrainOverrides: Record<string, TerrainType>,
): Promise<void> {
  if (isFirestoreWriteQuotaExhausted()) return;
  const mapPath = `worldMaps/${MAIN_MAP_ID}`;
  const ref = doc(db, 'worldMaps', MAIN_MAP_ID);
  try {
    const snap = await withCloudTimeout(getDoc(ref));
    if (isFirestoreWriteQuotaExhausted()) return;
    if (!snap.exists()) {
      await withCloudTimeout(
        setDoc(ref, {
          name: 'ქართლის სამეფო',
          gridWidth,
          gridHeight,
          terrainOverrides,
          updatedBy: adminUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
        CLOUD_WRITE_TIMEOUT_MS,
      );
    } else {
      await withCloudTimeout(
        updateDoc(ref, {
          gridWidth,
          gridHeight,
          terrainOverrides,
          updatedBy: adminUid,
          updatedAt: serverTimestamp(),
        }),
        CLOUD_WRITE_TIMEOUT_MS,
      );
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, mapPath);
  }
}

export async function savePermanentElementToFirestore(
  adminUid: string,
  element: PermanentMapElement,
  gridWidth: number,
  gridHeight: number,
  terrainOverrides: Record<string, TerrainType>,
): Promise<void> {
  if (isFirestoreWriteQuotaExhausted()) return;
  await ensureWorldMapExists(adminUid, gridWidth, gridHeight, terrainOverrides);

  const safeId = element.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  const path = `worldMaps/${MAIN_MAP_ID}/elements/${safeId}`;
  const ref = doc(db, 'worldMaps', MAIN_MAP_ID, 'elements', safeId);

  try {
    const existing = await withCloudTimeout(getDoc(ref));
    if (isFirestoreWriteQuotaExhausted()) return;
    if (!existing.exists()) {
      await withCloudTimeout(
        setDoc(ref, {
          id: safeId,
          moduleId: element.moduleId,
          entityType: element.entityType,
          faction: element.faction,
          gender: element.gender,
          gridX: Math.round(element.gridX),
          gridY: Math.round(element.gridY),
          createdBy: adminUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
        CLOUD_WRITE_TIMEOUT_MS,
      );
    } else {
      await withCloudTimeout(
        updateDoc(ref, {
          moduleId: element.moduleId,
          entityType: element.entityType,
          faction: element.faction,
          gender: element.gender,
          gridX: Math.round(element.gridX),
          gridY: Math.round(element.gridY),
          updatedAt: serverTimestamp(),
        }),
        CLOUD_WRITE_TIMEOUT_MS,
      );
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deletePermanentElementFromFirestore(
  elementId: string,
): Promise<void> {
  if (isFirestoreWriteQuotaExhausted()) return;
  const safeId = elementId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  const path = `worldMaps/${MAIN_MAP_ID}/elements/${safeId}`;
  try {
    await withCloudTimeout(
      deleteDoc(doc(db, 'worldMaps', MAIN_MAP_ID, 'elements', safeId)),
      CLOUD_WRITE_TIMEOUT_MS,
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function saveLocalLiveGameConfig(params: GameParameters): void {
  try {
    window.localStorage.setItem(LOCAL_LIVE_CONFIG_KEY, JSON.stringify(params));
  } catch {
    // Ignore localStorage quota / private mode failures
  }
}

export function loadLocalLiveGameConfig(): GameParameters | null {
  try {
    const raw = window.localStorage.getItem(LOCAL_LIVE_CONFIG_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<GameParameters>;
    return sanitizeParameters(parsed);
  } catch {
    return null;
  }
}

export async function loadLiveGameConfigFromFirestore(): Promise<GameParameters | null> {
  const path = `gameConfig/${LIVE_CONFIG_ID}`;
  try {
    const snap = await withCloudTimeout(getDoc(doc(db, 'gameConfig', LIVE_CONFIG_ID)));
    liveConfigExistsInCloud = snap.exists();
    if (!snap.exists()) return null;
    const clean = sanitizeParameters(snap.data() as Partial<GameParameters>);
    saveLocalLiveGameConfig(clean);
    return clean;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveLiveGameConfigToFirestore(
  adminUid: string,
  params: GameParameters,
): Promise<void> {
  const clean = sanitizeParameters(params);
  saveLocalLiveGameConfig(clean);
  if (isFirestoreWriteQuotaExhausted()) return;
  const path = `gameConfig/${LIVE_CONFIG_ID}`;
  const ref = doc(db, 'gameConfig', LIVE_CONFIG_ID);

  try {
    if (liveConfigExistsInCloud === null) {
      const existing = await withCloudTimeout(getDoc(ref), CLOUD_OP_TIMEOUT_MS);
      liveConfigExistsInCloud = existing.exists();
      if (isFirestoreWriteQuotaExhausted()) return;
    }

    if (!liveConfigExistsInCloud) {
      await withCloudTimeout(
        setDoc(ref, {
          ...clean,
          updatedBy: adminUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
        CLOUD_WRITE_TIMEOUT_MS,
      );
      liveConfigExistsInCloud = true;
    } else {
      try {
        await withCloudTimeout(
          updateDoc(ref, {
            ...clean,
            updatedBy: adminUid,
            updatedAt: serverTimestamp(),
          }),
          CLOUD_WRITE_TIMEOUT_MS,
        );
      } catch (updateErr) {
        const msg = updateErr instanceof Error ? updateErr.message.toLowerCase() : '';
        if (msg.includes('not-found') || msg.includes('no document to update')) {
          liveConfigExistsInCloud = false;
          await withCloudTimeout(
            setDoc(ref, {
              ...clean,
              updatedBy: adminUid,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            }),
            CLOUD_WRITE_TIMEOUT_MS,
          );
          liveConfigExistsInCloud = true;
        } else {
          throw updateErr;
        }
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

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
import { db, handleFirestoreError, OperationType } from './client.ts';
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

export async function syncUserProfile(
  user: User,
  houseColor: string,
): Promise<void> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  const safeName = (user.displayName || 'ფეოდალი').slice(0, 80);
  const safeColor = /^#[0-9a-fA-F]{6}$/.test(houseColor) ? houseColor : '#9E2A2B';

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        displayName: safeName,
        houseColor: safeColor,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        displayName: safeName,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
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

const CLOUD_OP_TIMEOUT_MS = 3200;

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
  const safeId = record.sectorId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
  const path = `globalSectors/${safeId}`;
  const ref = doc(db, 'globalSectors', safeId);

  const payload = {
    sectorId: safeId,
    regionId: normalizeSavedRegionId(record.regionId, safeId),
    ownerUid: record.ownerUid || '',
    ownerName: (record.ownerName || 'ფეოდალი').slice(0, 80),
    ownerColor:
      record.houseColor && /^#[0-9a-fA-F]{6}$/.test(record.houseColor)
        ? record.houseColor
        : '#3B82F6',
    buildingsCount: Math.max(0, Math.floor(record.buildingsCount || 0)),
    unitsCount: Math.max(0, Math.floor(record.unitsCount || 0)),
    underRaid: Boolean(record.underRaid),
    updatedAtMs: Date.now(),
  };

  try {
    const existing = await withCloudTimeout(getDoc(ref));
    if (!existing.exists()) {
      await withCloudTimeout(
        setDoc(ref, {
          ...payload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
      );
    } else {
      await withCloudTimeout(
        updateDoc(ref, {
          ...payload,
          updatedAt: serverTimestamp(),
        }),
      );
    }
  } catch (error) {
    console.warn('Global sector cloud sync warning:', error);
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
  const safeId = estate.sectorId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
  const path = `estates/${safeId}`;
  const ref = doc(db, 'estates', safeId);

  const compactPayload = JSON.stringify({
    houseColor: estate.houseColor,
    terrainOverrides: estate.terrainOverrides,
    tileReserves: estate.tileReserves,
    entities: estate.entities,
    resources: estate.resources,
    researchedTechs: estate.researchedTechs,
    spawnX: estate.spawnX,
    spawnY: estate.spawnY,
  });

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
    if (!existing.exists()) {
      await withCloudTimeout(
        setDoc(ref, {
          ...baseFields,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
      );
    } else {
      await withCloudTimeout(
        updateDoc(ref, {
          ...baseFields,
          updatedAt: serverTimestamp(),
        }),
      );
    }
  } catch (error) {
    console.warn('Estate cloud save warning:', error);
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
  const mapPath = `worldMaps/${MAIN_MAP_ID}`;
  const ref = doc(db, 'worldMaps', MAIN_MAP_ID);
  try {
    const snap = await withCloudTimeout(getDoc(ref));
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
  await ensureWorldMapExists(adminUid, gridWidth, gridHeight, terrainOverrides);

  const safeId = element.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  const path = `worldMaps/${MAIN_MAP_ID}/elements/${safeId}`;
  const ref = doc(db, 'worldMaps', MAIN_MAP_ID, 'elements', safeId);

  try {
    const existing = await withCloudTimeout(getDoc(ref));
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
      );
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deletePermanentElementFromFirestore(
  elementId: string,
): Promise<void> {
  const safeId = elementId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  const path = `worldMaps/${MAIN_MAP_ID}/elements/${safeId}`;
  try {
    await withCloudTimeout(deleteDoc(doc(db, 'worldMaps', MAIN_MAP_ID, 'elements', safeId)));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function loadLiveGameConfigFromFirestore(): Promise<GameParameters | null> {
  const path = `gameConfig/${LIVE_CONFIG_ID}`;
  try {
    const snap = await withCloudTimeout(getDoc(doc(db, 'gameConfig', LIVE_CONFIG_ID)));
    if (!snap.exists()) return null;
    return sanitizeParameters(snap.data() as Partial<GameParameters>);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveLiveGameConfigToFirestore(
  adminUid: string,
  params: GameParameters,
): Promise<void> {
  const path = `gameConfig/${LIVE_CONFIG_ID}`;
  const ref = doc(db, 'gameConfig', LIVE_CONFIG_ID);
  const clean = sanitizeParameters(params);

  try {
    const existing = await getDoc(ref);
    if (!existing.exists()) {
      await setDoc(ref, {
        ...clean,
        updatedBy: adminUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        ...clean,
        updatedBy: adminUid,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

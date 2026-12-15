import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import {
  auth,
  db,
  handleFirestoreError,
  isFirestoreWriteQuotaExhausted,
  OperationType,
} from './client.ts';
import {
  clearSectorVaultAndWatermark,
  computeEstateMetrics,
  isLikelyEmptyStarterEstate,
} from './estateBackupVault.ts';
import { getDesktopBridge } from '../desktop/desktopBridge.ts';
import type {
  AllianceRecord,
  GameParameters,
  GeorgiaHierarchyVillage,
  GlobalRegionId,
  GlobalSectorRecord,
  PermanentMapElement,
  RoadTier,
  SavedCameraState,
  SavedEstateSnapshot,
  TerrainType,
  UserProfileDoc,
  VillageRegistryDoc,
  VillageSlotEntry,
  WorldMapMeta,
  WorldSnapshot,
} from '../core/types.ts';
import {
  normalizeGateOrientation,
  sanitizeParameters,
} from '../core/parameters.ts';
import {
  DEFAULT_REGION_ID,
  DEFAULT_SECTOR_ID,
  getSectorById,
} from '../core/map/georgiaGlobalMap.ts';
import {
  HIERARCHY_VILLAGES,
  makeVillagePlotId,
  normalizeGlobalRegionId,
  parseVillagePlotId,
  resolveHierarchyContextForSector,
  VILLAGE_MAP,
  VILLAGE_SLOT_CAPACITY,
} from '../core/map/georgiaHierarchy.ts';

const MAIN_MAP_ID = 'main';
const LIVE_CONFIG_ID = 'live';
const LOCAL_ESTATE_PREFIX = 'samefo_estate_v8_';
const LOCAL_SECTOR_PREFIX = 'samefo_my_sector_v8_';
const LOCAL_CAMERA_PREFIX = 'samefo_cam_v1_';
const LOCAL_LIVE_CONFIG_KEY = 'samefo_live_config_v13';
const LOCAL_PROFILE_PREFIX = 'samefo_profile_v1_';

const profileCache = new Map<string, UserProfileDoc>();
const profileSyncedAtMs = new Map<string, number>();
const lastSectorWriteSignature = new Map<string, string>();
const lastEstateWriteSignature = new Map<string, string>();
const lastCloudBackupMeta = new Map<
  string,
  { writtenAtMs: number; buildingsCount: number; sig: string }
>();
const knownExistingEstates = new Set<string>();
const knownExistingEstateBackups = new Set<string>();
const knownExistingGlobalSectors = new Set<string>();
let liveConfigExistsInCloud: boolean | null = null;
const CLOUD_BACKUP_MIN_INTERVAL_MS = 180_000;

const GLOBAL_SECTORS_TTL_MS = 120_000;
const VILLAGES_TTL_MS = 120_000;
const ALLIANCES_TTL_MS = 120_000;
const PERMANENT_WORLD_TTL_MS = 300_000;
const LIVE_CONFIG_TTL_MS = 300_000;
const PROFILE_TTL_MS = 300_000;

let cachedGlobalSectors: {
  data: Record<string, GlobalSectorRecord>;
  fetchedAtMs: number;
} | null = null;
let cachedVillages: {
  data: Record<string, VillageRegistryDoc>;
  fetchedAtMs: number;
} | null = null;
let cachedAlliances: {
  data: AllianceRecord[];
  fetchedAtMs: number;
} | null = null;
let cachedPermanentWorld: {
  data: { meta: WorldMapMeta | null; elements: PermanentMapElement[] };
  fetchedAtMs: number;
} | null = null;
let cachedLiveConfig: {
  data: GameParameters | null;
  fetchedAtMs: number;
} | null = null;

function isFirestoreNotFoundError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = String((err as { code?: unknown }).code ?? '').toLowerCase();
  const msg = String((err as { message?: unknown }).message ?? '').toLowerCase();
  return (
    code === 'not-found' ||
    msg.includes('no document to update') ||
    msg.includes('not-found')
  );
}

export function invalidateGlobalMapCaches(): void {
  cachedGlobalSectors = null;
  cachedVillages = null;
  cachedAlliances = null;
}

function defaultKingdomNameFor(displayName: string): string {
  const clean = displayName.trim() || 'ფეოდალი';
  return `${clean}-ს სამეფო`.slice(0, 80);
}

function saveLocalUserProfile(profile: UserProfileDoc): void {
  profileCache.set(profile.uid, profile);
  try {
    window.localStorage.setItem(
      `${LOCAL_PROFILE_PREFIX}${profile.uid}`,
      JSON.stringify(profile),
    );
  } catch {
    // Ignore storage errors
  }
}

export function loadLocalUserProfile(uid: string): UserProfileDoc | null {
  const mem = profileCache.get(uid);
  if (mem) return mem;
  try {
    const raw = window.localStorage.getItem(`${LOCAL_PROFILE_PREFIX}${uid}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as UserProfileDoc;
    if (parsed && parsed.uid === uid) {
      profileCache.set(uid, parsed);
      return parsed;
    }
  } catch {
    // Ignore JSON parse errors
  }
  return null;
}

function docToUserProfile(uid: string, d: Record<string, unknown>, fallbackName: string, fallbackColor: string): UserProfileDoc {
  const displayName = String(d.displayName ?? fallbackName).slice(0, 80) || fallbackName;
  const kingdomName = String(d.kingdomName ?? defaultKingdomNameFor(displayName)).slice(0, 80);
  return {
    uid,
    displayName,
    playerNameChanged: Boolean(d.playerNameChanged),
    kingdomName,
    kingdomNameChanged: Boolean(d.kingdomNameChanged),
    houseColor:
      typeof d.houseColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(d.houseColor)
        ? d.houseColor
        : fallbackColor,
    allianceId: typeof d.allianceId === 'string' && d.allianceId.trim() ? d.allianceId : null,
    allianceName: typeof d.allianceName === 'string' && d.allianceName.trim() ? d.allianceName : null,
    allianceKingdomName:
      typeof d.allianceKingdomName === 'string' && d.allianceKingdomName.trim()
        ? d.allianceKingdomName
        : null,
    homeSectorId:
      typeof d.homeSectorId === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(d.homeSectorId.trim())
        ? d.homeSectorId.trim()
        : null,
    updatedAtMs: Date.now(),
  };
}

/**
 * Loads or creates `/users/{uid}`.
 * CRITICAL: Never overwrites `displayName` once created (one-time player rename protection).
 */
export async function syncUserProfile(
  user: User,
  houseColor: string,
  forceRefresh = false,
): Promise<UserProfileDoc> {
  const safeName = (user.displayName || 'ფეოდალი').trim().slice(0, 80) || 'ფეოდალი';
  const safeColor = /^#[0-9a-fA-F]{6}$/.test(houseColor) ? houseColor : '#9E2A2B';
  const cached = loadLocalUserProfile(user.uid);
  const lastSync = profileSyncedAtMs.get(user.uid) ?? 0;
  if (
    cached &&
    (isFirestoreWriteQuotaExhausted() ||
      (!forceRefresh && Date.now() - lastSync < PROFILE_TTL_MS))
  ) {
    return cached;
  }

  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);

  try {
    const snap = await withCloudTimeout(getDoc(ref));
    if (!snap.exists()) {
      const fresh: UserProfileDoc = {
        uid: user.uid,
        displayName: safeName,
        playerNameChanged: false,
        kingdomName: defaultKingdomNameFor(safeName),
        kingdomNameChanged: false,
        houseColor: safeColor,
        allianceId: null,
        allianceName: null,
        allianceKingdomName: null,
        homeSectorId: null,
        email: user.email ?? undefined,
        updatedAtMs: Date.now(),
      };
      saveLocalUserProfile(fresh);
      if (!isFirestoreWriteQuotaExhausted()) {
        await withCloudTimeout(
          setDoc(ref, {
            uid: fresh.uid,
            displayName: fresh.displayName,
            playerNameChanged: false,
            kingdomName: fresh.kingdomName,
            kingdomNameChanged: false,
            houseColor: fresh.houseColor,
            allianceId: null,
            allianceName: null,
            allianceKingdomName: null,
            homeSectorId: null,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }),
        );
      }
      profileSyncedAtMs.set(user.uid, Date.now());
      return fresh;
    }

    const existingData = snap.data() as Record<string, unknown>;
    const profile = docToUserProfile(user.uid, existingData, safeName, safeColor);
    profile.email = user.email ?? undefined;
    saveLocalUserProfile(profile);
    profileSyncedAtMs.set(user.uid, Date.now());

    // Backfill legacy user docs without overwriting displayName or flags
    const needsBackfill =
      !('playerNameChanged' in existingData) ||
      !('kingdomName' in existingData) ||
      !('kingdomNameChanged' in existingData) ||
      !('allianceId' in existingData);

    if (needsBackfill && !isFirestoreWriteQuotaExhausted()) {
      await withCloudTimeout(
        updateDoc(ref, {
          displayName: profile.displayName,
          playerNameChanged: profile.playerNameChanged,
          kingdomName: profile.kingdomName,
          kingdomNameChanged: profile.kingdomNameChanged,
          houseColor: profile.houseColor,
          allianceId: profile.allianceId,
          allianceName: profile.allianceName,
          allianceKingdomName: profile.allianceKingdomName,
          homeSectorId: profile.homeSectorId ?? null,
          updatedAt: serverTimestamp(),
        }),
      );
    }

    return profile;
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.WRITE, path);
    } catch {
      // Fall back gracefully
    }
    if (cached) return cached;
    const fallback: UserProfileDoc = {
      uid: user.uid,
      displayName: safeName,
      playerNameChanged: false,
      kingdomName: defaultKingdomNameFor(safeName),
      kingdomNameChanged: false,
      houseColor: safeColor,
      allianceId: null,
      allianceName: null,
      allianceKingdomName: null,
      homeSectorId: null,
      email: user.email ?? undefined,
      updatedAtMs: Date.now(),
    };
    saveLocalUserProfile(fallback);
    return fallback;
  }
}

export async function setUserHomeSectorInFirestore(
  uid: string,
  homeSectorId: string,
): Promise<UserProfileDoc | null> {
  const safeId = homeSectorId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  if (!safeId) return null;
  saveMyClaimedSectorId(uid, safeId);

  const cached = loadLocalUserProfile(uid);
  const updated: UserProfileDoc | null = cached
    ? { ...cached, homeSectorId: safeId, updatedAtMs: Date.now() }
    : null;
  if (updated) {
    saveLocalUserProfile(updated);
  }

  if (isFirestoreWriteQuotaExhausted()) return updated;
  try {
    await withCloudTimeout(
      updateDoc(doc(db, 'users', uid), {
        homeSectorId: safeId,
        updatedAt: serverTimestamp(),
      }),
      CLOUD_WRITE_TIMEOUT_MS,
    );
  } catch (err) {
    console.warn('Could not persist homeSectorId to user profile:', err);
  }
  return updated;
}

export async function updatePlayerIdentityOneTime(params: {
  uid: string;
  currentProfile: UserProfileDoc;
  newDisplayName?: string;
  newKingdomName?: string;
  isAdmin?: boolean;
  mySectorId?: string | null;
}): Promise<UserProfileDoc> {
  const { uid, currentProfile, newDisplayName, newKingdomName, isAdmin, mySectorId } = params;
  const trimmedName = newDisplayName?.trim().slice(0, 80);
  const trimmedKingdom = newKingdomName?.trim().slice(0, 80);

  const wantsNameChange = Boolean(trimmedName && trimmedName !== currentProfile.displayName);
  const wantsKingdomChange = Boolean(trimmedKingdom && trimmedKingdom !== currentProfile.kingdomName);

  if (wantsNameChange && currentProfile.playerNameChanged && !isAdmin) {
    throw new Error('მოთამაშის სახელის უფასო შეცვლა უკვე გამოყენებულია (მომავალში ფასიანი).');
  }
  if (wantsKingdomChange && currentProfile.kingdomNameChanged && !isAdmin) {
    throw new Error('სამეფოს სახელის უფასო შეცვლა უკვე გამოყენებულია (მომავალში ფასიანი).');
  }

  const nextProfile: UserProfileDoc = {
    ...currentProfile,
    displayName: wantsNameChange && trimmedName ? trimmedName : currentProfile.displayName,
    playerNameChanged: currentProfile.playerNameChanged || wantsNameChange,
    kingdomName: wantsKingdomChange && trimmedKingdom ? trimmedKingdom : currentProfile.kingdomName,
    kingdomNameChanged: currentProfile.kingdomNameChanged || wantsKingdomChange,
    updatedAtMs: Date.now(),
  };

  saveLocalUserProfile(nextProfile);

  if (!isFirestoreWriteQuotaExhausted()) {
    const ref = doc(db, 'users', uid);
    try {
      const snap = await withCloudTimeout(getDoc(ref));
      if (!snap.exists()) {
        await withCloudTimeout(
          setDoc(ref, {
            uid,
            displayName: nextProfile.displayName,
            playerNameChanged: nextProfile.playerNameChanged,
            kingdomName: nextProfile.kingdomName,
            kingdomNameChanged: nextProfile.kingdomNameChanged,
            houseColor: nextProfile.houseColor,
            allianceId: nextProfile.allianceId,
            allianceName: nextProfile.allianceName,
            allianceKingdomName: nextProfile.allianceKingdomName,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }),
          CLOUD_WRITE_TIMEOUT_MS,
        );
      } else {
        await withCloudTimeout(
          updateDoc(ref, {
            displayName: nextProfile.displayName,
            playerNameChanged: nextProfile.playerNameChanged,
            kingdomName: nextProfile.kingdomName,
            kingdomNameChanged: nextProfile.kingdomNameChanged,
            houseColor: nextProfile.houseColor,
            allianceId: nextProfile.allianceId,
            allianceName: nextProfile.allianceName,
            allianceKingdomName: nextProfile.allianceKingdomName,
            updatedAt: serverTimestamp(),
          }),
          CLOUD_WRITE_TIMEOUT_MS,
        );
      }

      if (nextProfile.allianceId) {
        const memberRef = doc(db, 'alliances', nextProfile.allianceId, 'members', uid);
        const mSnap = await withCloudTimeout(getDoc(memberRef)).catch(() => null);
        if (mSnap?.exists()) {
          await withCloudTimeout(
            updateDoc(memberRef, {
              displayName: nextProfile.displayName,
              kingdomName: nextProfile.kingdomName,
              updatedAt: serverTimestamp(),
            }),
          ).catch(() => {});
        }
      }

      if (mySectorId) {
        const parsed = parseVillagePlotId(mySectorId);
        if (parsed) {
          await syncPlayerIdentityToVillageSlot(parsed.villageId, parsed.slotIndex, nextProfile);
        }
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
    }
  }

  return nextProfile;
}

/* ============================================================================
 * Alliances CRUD
 * ============================================================================ */

export async function loadAllAlliancesFromFirestore(
  forceRefresh = false,
): Promise<AllianceRecord[]> {
  if (
    !forceRefresh &&
    cachedAlliances &&
    Date.now() - cachedAlliances.fetchedAtMs < ALLIANCES_TTL_MS
  ) {
    return cachedAlliances.data;
  }
  const result: AllianceRecord[] = [];
  try {
    const q = query(
      collection(db, 'alliances'),
      where('memberCount', '>=', 1),
      limit(100),
    );
    const snap = await withCloudTimeout(getDocs(q));
    snap.forEach((docSnap) => {
      const d = docSnap.data();
      result.push({
        id: String(d.id ?? docSnap.id),
        name: String(d.name ?? 'ალიანსი'),
        kingdomName: String(d.kingdomName ?? d.name ?? 'ალიანსის სამეფო'),
        leaderUid: String(d.leaderUid ?? ''),
        leaderName: String(d.leaderName ?? 'ლიდერი'),
        color: String(d.color ?? '#C8A24A'),
        memberCount: Number(d.memberCount ?? 1),
        createdAtMs: Number(d.createdAtMs ?? 0),
        updatedAtMs: Number(d.updatedAtMs ?? 0),
      });
    });
    const sorted = result.sort((a, b) => b.memberCount - a.memberCount);
    cachedAlliances = { data: sorted, fetchedAtMs: Date.now() };
    return sorted;
  } catch (err) {
    console.warn('Alliances load warning:', err);
  }
  return result.sort((a, b) => b.memberCount - a.memberCount);
}

export async function createAllianceInFirestore(params: {
  profile: UserProfileDoc;
  name: string;
  kingdomName: string;
  color: string;
  mySectorId?: string | null;
}): Promise<{ alliance: AllianceRecord; updatedProfile: UserProfileDoc }> {
  const { profile, name, kingdomName, color, mySectorId } = params;
  const cleanName = name.trim().slice(0, 80);
  const cleanKingdom = kingdomName.trim().slice(0, 80);
  if (cleanName.length < 2 || cleanKingdom.length < 2) {
    throw new Error('ალიანსისა და სამეფოს სახელი უნდა შეიცავდეს მინიმუმ 2 სიმბოლოს.');
  }
  const safeColor = /^#[0-9a-fA-F]{6}$/.test(color) ? color : '#C8A24A';
  const allianceId = `al_${profile.uid.slice(0, 12)}_${Date.now().toString(36)}`.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  const now = Date.now();

  const alliance: AllianceRecord = {
    id: allianceId,
    name: cleanName,
    kingdomName: cleanKingdom,
    leaderUid: profile.uid,
    leaderName: profile.displayName,
    color: safeColor,
    memberCount: 1,
    createdAtMs: now,
    updatedAtMs: now,
  };

  const updatedProfile: UserProfileDoc = {
    ...profile,
    allianceId,
    allianceName: cleanName,
    allianceKingdomName: cleanKingdom,
    updatedAtMs: now,
  };

  const alRef = doc(db, 'alliances', allianceId);
  const memRef = doc(db, 'alliances', allianceId, 'members', profile.uid);
  const userRef = doc(db, 'users', profile.uid);

  await withCloudTimeout(
    setDoc(alRef, {
      ...alliance,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }),
    CLOUD_WRITE_TIMEOUT_MS,
  );

  await withCloudTimeout(
    setDoc(memRef, {
      uid: profile.uid,
      displayName: profile.displayName,
      kingdomName: profile.kingdomName,
      role: 'leader',
      joinedAtMs: now,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }),
    CLOUD_WRITE_TIMEOUT_MS,
  );

  await withCloudTimeout(
    updateDoc(userRef, {
      allianceId,
      allianceName: cleanName,
      allianceKingdomName: cleanKingdom,
      updatedAt: serverTimestamp(),
    }),
    CLOUD_WRITE_TIMEOUT_MS,
  );

  saveLocalUserProfile(updatedProfile);
  if (mySectorId) {
    const parsed = parseVillagePlotId(mySectorId);
    if (parsed) {
      await syncPlayerIdentityToVillageSlot(parsed.villageId, parsed.slotIndex, updatedProfile).catch(() => {});
    }
  }

  cachedAlliances = null;
  cachedVillages = null;
  return { alliance, updatedProfile };
}

export async function joinAllianceInFirestore(params: {
  alliance: AllianceRecord;
  profile: UserProfileDoc;
  mySectorId?: string | null;
}): Promise<{ alliance: AllianceRecord; updatedProfile: UserProfileDoc }> {
  const { alliance, profile, mySectorId } = params;
  const now = Date.now();
  const alRef = doc(db, 'alliances', alliance.id);
  const memRef = doc(db, 'alliances', alliance.id, 'members', profile.uid);
  const userRef = doc(db, 'users', profile.uid);

  await withCloudTimeout(
    setDoc(memRef, {
      uid: profile.uid,
      displayName: profile.displayName,
      kingdomName: profile.kingdomName,
      role: 'member',
      joinedAtMs: now,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }),
    CLOUD_WRITE_TIMEOUT_MS,
  );

  const nextCount = Math.min(200, Math.max(1, alliance.memberCount + 1));
  await withCloudTimeout(
    updateDoc(alRef, {
      memberCount: nextCount,
      updatedAtMs: now,
      updatedAt: serverTimestamp(),
    }),
    CLOUD_WRITE_TIMEOUT_MS,
  );

  const updatedProfile: UserProfileDoc = {
    ...profile,
    allianceId: alliance.id,
    allianceName: alliance.name,
    allianceKingdomName: alliance.kingdomName,
    updatedAtMs: now,
  };

  await withCloudTimeout(
    updateDoc(userRef, {
      allianceId: alliance.id,
      allianceName: alliance.name,
      allianceKingdomName: alliance.kingdomName,
      updatedAt: serverTimestamp(),
    }),
    CLOUD_WRITE_TIMEOUT_MS,
  );

  saveLocalUserProfile(updatedProfile);
  if (mySectorId) {
    const parsed = parseVillagePlotId(mySectorId);
    if (parsed) {
      await syncPlayerIdentityToVillageSlot(parsed.villageId, parsed.slotIndex, updatedProfile).catch(() => {});
    }
  }

  cachedAlliances = null;
  cachedVillages = null;
  return {
    alliance: { ...alliance, memberCount: nextCount, updatedAtMs: now },
    updatedProfile,
  };
}

export async function leaveAllianceInFirestore(params: {
  allianceId: string;
  profile: UserProfileDoc;
  mySectorId?: string | null;
}): Promise<UserProfileDoc> {
  const { allianceId, profile, mySectorId } = params;
  const now = Date.now();
  const alRef = doc(db, 'alliances', allianceId);
  const memRef = doc(db, 'alliances', allianceId, 'members', profile.uid);
  const userRef = doc(db, 'users', profile.uid);

  await withCloudTimeout(deleteDoc(memRef)).catch(() => {});

  const alSnap = await withCloudTimeout(getDoc(alRef)).catch(() => null);
  if (alSnap?.exists()) {
    const d = alSnap.data();
    const curCount = Number(d.memberCount ?? 1);
    const nextCount = Math.max(0, curCount - 1);
    if (d.leaderUid === profile.uid && nextCount === 0) {
      await withCloudTimeout(deleteDoc(alRef)).catch(() => {});
    } else {
      await withCloudTimeout(
        updateDoc(alRef, {
          memberCount: nextCount,
          updatedAtMs: now,
          updatedAt: serverTimestamp(),
        }),
      ).catch(() => {});
    }
  }

  const updatedProfile: UserProfileDoc = {
    ...profile,
    allianceId: null,
    allianceName: null,
    allianceKingdomName: null,
    updatedAtMs: now,
  };

  await withCloudTimeout(
    updateDoc(userRef, {
      allianceId: null,
      allianceName: null,
      allianceKingdomName: null,
      updatedAt: serverTimestamp(),
    }),
  ).catch(() => {});

  saveLocalUserProfile(updatedProfile);
  if (mySectorId) {
    const parsed = parseVillagePlotId(mySectorId);
    if (parsed) {
      await syncPlayerIdentityToVillageSlot(parsed.villageId, parsed.slotIndex, updatedProfile).catch(() => {});
    }
  }

  cachedAlliances = null;
  cachedVillages = null;
  return updatedProfile;
}

export async function updateAllianceKingdomInFirestore(params: {
  alliance: AllianceRecord;
  profile: UserProfileDoc;
  name: string;
  kingdomName: string;
  color: string;
  mySectorId?: string | null;
}): Promise<{ alliance: AllianceRecord; updatedProfile: UserProfileDoc }> {
  const { alliance, profile, name, kingdomName, color, mySectorId } = params;
  const cleanName = name.trim().slice(0, 80);
  const cleanKingdom = kingdomName.trim().slice(0, 80);
  const safeColor = /^#[0-9a-fA-F]{6}$/.test(color) ? color : alliance.color;
  const now = Date.now();

  const alRef = doc(db, 'alliances', alliance.id);
  await withCloudTimeout(
    updateDoc(alRef, {
      name: cleanName,
      kingdomName: cleanKingdom,
      color: safeColor,
      updatedAtMs: now,
      updatedAt: serverTimestamp(),
    }),
    CLOUD_WRITE_TIMEOUT_MS,
  );

  const userRef = doc(db, 'users', profile.uid);
  const updatedProfile: UserProfileDoc = {
    ...profile,
    allianceId: alliance.id,
    allianceName: cleanName,
    allianceKingdomName: cleanKingdom,
    updatedAtMs: now,
  };

  await withCloudTimeout(
    updateDoc(userRef, {
      allianceId: alliance.id,
      allianceName: cleanName,
      allianceKingdomName: cleanKingdom,
      updatedAt: serverTimestamp(),
    }),
  ).catch(() => {});

  saveLocalUserProfile(updatedProfile);
  if (mySectorId) {
    const parsed = parseVillagePlotId(mySectorId);
    if (parsed) {
      await syncPlayerIdentityToVillageSlot(parsed.villageId, parsed.slotIndex, updatedProfile).catch(() => {});
    }
  }

  cachedAlliances = null;
  cachedVillages = null;
  return {
    alliance: {
      ...alliance,
      name: cleanName,
      kingdomName: cleanKingdom,
      color: safeColor,
      updatedAtMs: now,
    },
    updatedProfile,
  };
}

/* ============================================================================
 * 100-Slot Villages Registry & Random Start
 * ============================================================================ */

function docToVillageRegistry(id: string, d: Record<string, unknown>): VillageRegistryDoc {
  const meta = VILLAGE_MAP.get(id);
  const rawSlots = (d.slots && typeof d.slots === 'object' ? d.slots : {}) as Record<string, VillageSlotEntry>;
  const occupiedCount = Object.keys(rawSlots).length;
  const rawTier = Number(d.roadTier ?? 1);
  const roadTier: RoadTier = rawTier === 3 ? 3 : rawTier === 2 ? 2 : 1;
  return {
    villageId: id,
    regionId: normalizeGlobalRegionId(String(d.regionId ?? meta?.regionId ?? DEFAULT_REGION_ID)),
    municipalityId: String(d.municipalityId ?? meta?.municipalityId ?? ''),
    unitId: String(d.unitId ?? meta?.unitId ?? ''),
    villageName: String(d.villageName ?? meta?.name ?? id),
    occupiedCount: Math.min(VILLAGE_SLOT_CAPACITY, Math.max(0, Number(d.occupiedCount ?? occupiedCount))),
    roadTier,
    slots: rawSlots,
    updatedAtMs: Number(d.updatedAtMs ?? 0),
  };
}

export async function loadOccupiedVillagesFromFirestore(
  forceRefresh = false,
): Promise<Record<string, VillageRegistryDoc>> {
  if (
    !forceRefresh &&
    cachedVillages &&
    Date.now() - cachedVillages.fetchedAtMs < VILLAGES_TTL_MS
  ) {
    return cachedVillages.data;
  }
  const result: Record<string, VillageRegistryDoc> = {};
  if (!auth.currentUser) return result;
  try {
    const q = query(
      collection(db, 'villages'),
      where('occupiedCount', '>=', 0),
      where('occupiedCount', '<=', VILLAGE_SLOT_CAPACITY),
      limit(100),
    );
    const snap = await withCloudTimeout(getDocs(q));
    snap.forEach((docSnap) => {
      const vId = String(docSnap.data().villageId ?? docSnap.id);
      result[vId] = docToVillageRegistry(vId, docSnap.data() as Record<string, unknown>);
    });
    cachedVillages = { data: result, fetchedAtMs: Date.now() };
  } catch (err) {
    console.warn('Villages registry load warning:', err);
  }
  return result;
}

export async function loadVillageRegistryFromFirestore(
  villageId: string,
): Promise<VillageRegistryDoc | null> {
  try {
    const snap = await withCloudTimeout(getDoc(doc(db, 'villages', villageId)), 3000);
    if (!snap.exists()) return null;
    return docToVillageRegistry(villageId, snap.data() as Record<string, unknown>);
  } catch {
    return null;
  }
}

export async function claimVillagePlotInFirestore(params: {
  villageId: string;
  slotIndex: number;
  profile: UserProfileDoc;
}): Promise<{ registry: VillageRegistryDoc; sectorId: string }> {
  const { villageId, slotIndex, profile } = params;
  const villageMeta = VILLAGE_MAP.get(villageId);
  if (!villageMeta) {
    throw new Error('არჩეული სოფელი ვერ მოიძებნა.');
  }
  const safeSlot = Math.max(0, Math.min(VILLAGE_SLOT_CAPACITY - 1, Math.floor(slotIndex)));
  const sectorId = makeVillagePlotId(villageId, safeSlot);
  const vRef = doc(db, 'villages', villageId);
  const now = Date.now();

  const slotEntry: VillageSlotEntry = {
    slotIndex: safeSlot,
    ownerUid: profile.uid,
    ownerName: profile.displayName,
    kingdomName: profile.kingdomName,
    allianceId: profile.allianceId,
    allianceKingdomName: profile.allianceKingdomName,
    houseColor: profile.houseColor,
    claimedAtMs: now,
  };

  const registry = await withCloudTimeout(
    runTransaction(db, async (tx) => {
      const snap = await tx.get(vRef);
      if (!snap.exists()) {
        const slots: Record<string, VillageSlotEntry> = {
          [String(safeSlot)]: slotEntry,
        };
        const created: VillageRegistryDoc = {
          villageId,
          regionId: villageMeta.regionId,
          municipalityId: villageMeta.municipalityId,
          unitId: villageMeta.unitId,
          villageName: villageMeta.name,
          occupiedCount: 1,
          roadTier: 1,
          slots,
          updatedAtMs: now,
        };
        tx.set(vRef, {
          ...created,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        return created;
      }

      const current = docToVillageRegistry(villageId, snap.data() as Record<string, unknown>);
      const nextSlots: Record<string, VillageSlotEntry> = { ...current.slots };
      const existingAtSlot = nextSlots[String(safeSlot)];
      if (existingAtSlot && existingAtSlot.ownerUid !== profile.uid) {
        throw new Error('ეს ნაკვეთი უკვე დაკავებულია სხვა ფეოდალის მიერ!');
      }
      if (!existingAtSlot && current.occupiedCount >= VILLAGE_SLOT_CAPACITY) {
        throw new Error('ეს სოფელი სავსეა (100/100)! აირჩიეთ სხვა სოფელი.');
      }

      nextSlots[String(safeSlot)] = slotEntry;
      const nextCount = Math.min(VILLAGE_SLOT_CAPACITY, Object.keys(nextSlots).length);
      tx.update(vRef, {
        villageName: villageMeta.name,
        occupiedCount: nextCount,
        slots: nextSlots,
        updatedAtMs: now,
        updatedAt: serverTimestamp(),
      });
      return {
        ...current,
        occupiedCount: nextCount,
        slots: nextSlots,
        updatedAtMs: now,
      };
    }),
    CLOUD_WRITE_TIMEOUT_MS,
  );

  cachedVillages = null;
  cachedGlobalSectors = null;
  return { registry, sectorId };
}

export async function syncPlayerIdentityToVillageSlot(
  villageId: string,
  slotIndex: number,
  profile: UserProfileDoc,
): Promise<void> {
  if (isFirestoreWriteQuotaExhausted()) return;
  const vRef = doc(db, 'villages', villageId);
  const snap = await withCloudTimeout(getDoc(vRef)).catch(() => null);
  if (!snap?.exists()) return;
  const current = docToVillageRegistry(villageId, snap.data() as Record<string, unknown>);
  const key = String(slotIndex);
  const existing = current.slots[key];
  if (!existing || existing.ownerUid !== profile.uid) return;
  const nextSlots: Record<string, VillageSlotEntry> = {
    ...current.slots,
    [key]: {
      ...existing,
      ownerName: profile.displayName,
      kingdomName: profile.kingdomName,
      allianceId: profile.allianceId,
      allianceKingdomName: profile.allianceKingdomName,
      houseColor: profile.houseColor,
    },
  };
  await withCloudTimeout(
    updateDoc(vRef, {
      slots: nextSlots,
      updatedAtMs: Date.now(),
      updatedAt: serverTimestamp(),
    }),
  ).catch(() => {});
}

export async function upgradeVillageGlobalRoadTier(
  villageId: string,
  nextTier: RoadTier,
): Promise<VillageRegistryDoc | null> {
  const villageMeta = VILLAGE_MAP.get(villageId);
  if (!villageMeta) return null;
  const vRef = doc(db, 'villages', villageId);
  const now = Date.now();
  try {
    const snap = await withCloudTimeout(getDoc(vRef));
    if (!snap.exists()) {
      const created: VillageRegistryDoc = {
        villageId,
        regionId: villageMeta.regionId,
        municipalityId: villageMeta.municipalityId,
        unitId: villageMeta.unitId,
        villageName: villageMeta.name,
        occupiedCount: 0,
        roadTier: nextTier,
        slots: {},
        updatedAtMs: now,
      };
      await withCloudTimeout(
        setDoc(vRef, {
          ...created,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
      );
      return created;
    }
    const current = docToVillageRegistry(villageId, snap.data() as Record<string, unknown>);
    await withCloudTimeout(
      updateDoc(vRef, {
        roadTier: nextTier,
        updatedAtMs: now,
        updatedAt: serverTimestamp(),
      }),
    );
    cachedVillages = null;
    return { ...current, roadTier: nextTier, updatedAtMs: now };
  } catch (err) {
    console.warn('Global village road upgrade warning:', err);
    return null;
  }
}

/**
 * Picks a random non-full village (< 100 occupied slots) and a random free plot index inside it.
 */
export function pickRandomAvailableVillageAndPlot(
  villagesMap: Record<string, VillageRegistryDoc>,
): {
  village: GeorgiaHierarchyVillage;
  slotIndex: number;
  sectorId: string;
} {
  const openVillages = HIERARCHY_VILLAGES.filter((v) => {
    const reg = villagesMap[v.id];
    return !reg || reg.occupiedCount < VILLAGE_SLOT_CAPACITY;
  });
  const pool = openVillages.length > 0 ? openVillages : HIERARCHY_VILLAGES;
  const chosenVillage = pool[Math.floor(Math.random() * pool.length)];
  const existingSlots = villagesMap[chosenVillage.id]?.slots ?? {};
  const freeIndices: number[] = [];
  for (let i = 0; i < VILLAGE_SLOT_CAPACITY; i++) {
    if (!existingSlots[String(i)]) {
      freeIndices.push(i);
    }
  }
  const slotIndex =
    freeIndices.length > 0
      ? freeIndices[Math.floor(Math.random() * freeIndices.length)]
      : 0;
  return {
    village: chosenVillage,
    slotIndex,
    sectorId: makeVillagePlotId(chosenVillage.id, slotIndex),
  };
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
      (ent.ownerUid === ownerUid ||
        ent.ownerUid === 'neutral' ||
        (ent.isPermanentEditorElement && ent.faction !== 'enemy')) &&
      !(ent.isPermanentEditorElement && ent.faction === 'enemy'),
  );
  const sectorId = snapshot.sectorId || DEFAULT_SECTOR_ID;
  const secDef = getSectorById(sectorId);
  const ctx = resolveHierarchyContextForSector(sectorId);

  return {
    sectorId,
    regionId: normalizeSavedRegionId(snapshot.regionId, sectorId),
    sectorName: secDef?.name ?? `${ctx.village.name} · ნაკვეთი #${ctx.slotIndex + 1}`,
    ownerUid,
    ownerName: ownerName.slice(0, 80),
    kingdomName: ownerPlayer?.kingdomName,
    allianceId: ownerPlayer?.allianceId ?? null,
    allianceName: ownerPlayer?.allianceName ?? null,
    allianceKingdomName: ownerPlayer?.allianceKingdomName ?? null,
    houseColor: ownerPlayer?.color ?? '#3B82F6',
    mapWidth: snapshot.mapWidth,
    mapHeight: snapshot.mapHeight,
    mapSeed: snapshot.mapSeed ?? snapshot.parameters.mapGeneration?.seed ?? 1011,
    terrainOverrides: snapshot.terrainOverrides ?? {},
    tileReserves: snapshot.tileReserves ?? {},
    ...(Array.isArray(snapshot.bridges) ? { bridges: snapshot.bridges } : {}),
    ...(Array.isArray(snapshot.roadBuilds) ? { roadBuilds: snapshot.roadBuilds } : {}),
    resources: ownerPlayer?.resources ?? {
      food: 300,
      wood: 300,
      stone: 200,
      iron: 100,
      gold: 100,
      coal: 100,
    },
    researchedTechs: ownerPlayer?.researchedTechs ?? [],
    ...(ownerPlayer?.unitUpgrades && Object.keys(ownerPlayer.unitUpgrades).length > 0
      ? { unitUpgrades: ownerPlayer.unitUpgrades }
      : {}),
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

export function sanitizeSavedCamera(raw: unknown): SavedCameraState | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const gx = Number(r.gx);
  const gy = Number(r.gy);
  const zoom = Number(r.zoom);
  if (!Number.isFinite(gx) || !Number.isFinite(gy) || !Number.isFinite(zoom)) {
    return undefined;
  }
  const updatedAtMs = Number(r.updatedAtMs);
  return {
    gx: Math.round(gx * 100) / 100,
    gy: Math.round(gy * 100) / 100,
    zoom: Math.max(0.15, Math.min(3.5, Math.round(zoom * 1000) / 1000)),
    ...(Number.isFinite(updatedAtMs) && updatedAtMs > 0
      ? { updatedAtMs: Math.round(updatedAtMs) }
      : {}),
  };
}

export function saveLocalCameraForSector(
  sectorId: string,
  cam: SavedCameraState,
): void {
  const clean = sanitizeSavedCamera(cam);
  if (!clean || !sectorId) return;
  const safeId = sectorId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  try {
    window.localStorage.setItem(
      `${LOCAL_CAMERA_PREFIX}${safeId}`,
      JSON.stringify({ ...clean, updatedAtMs: clean.updatedAtMs ?? Date.now() }),
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function loadLocalCameraForSector(
  sectorId: string,
): SavedCameraState | null {
  if (!sectorId) return null;
  const safeId = sectorId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  try {
    const raw = window.localStorage.getItem(`${LOCAL_CAMERA_PREFIX}${safeId}`);
    if (!raw) return null;
    return sanitizeSavedCamera(JSON.parse(raw)) ?? null;
  } catch {
    return null;
  }
}

export function deleteLocalCameraForSector(sectorId: string): void {
  if (!sectorId) return;
  const safeId = sectorId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  try {
    window.localStorage.removeItem(`${LOCAL_CAMERA_PREFIX}${safeId}`);
  } catch {
    // Ignore storage errors
  }
}

export function saveEstateToBrowser(estate: SavedEstateSnapshot): void {
  const desktop = getDesktopBridge();
  if (desktop) {
    void desktop.writeEstateSave(estate.sectorId, estate).catch(() => {});
  }
  try {
    window.localStorage.setItem(
      `${LOCAL_ESTATE_PREFIX}${estate.sectorId}`,
      JSON.stringify(estate),
    );
  } catch (err) {
    if (!desktop) {
      console.warn('Local estate cache save skipped:', err);
    }
  }
}

export async function loadEstateFromLocalDisk(
  sectorId: string,
): Promise<SavedEstateSnapshot | null> {
  const browserSnap = loadEstateFromBrowser(sectorId);
  const desktop = getDesktopBridge();
  if (!desktop) return browserSnap;
  try {
    const diskSnap = await desktop.readEstateSave<SavedEstateSnapshot>(sectorId);
    if (diskSnap && typeof diskSnap === 'object' && diskSnap.sectorId === sectorId) {
      if (!browserSnap || (diskSnap.savedAtMs ?? 0) >= (browserSnap.savedAtMs ?? 0)) {
        return {
          ...diskSnap,
          regionId: normalizeSavedRegionId(diskSnap.regionId, sectorId),
        };
      }
    }
  } catch {
    // Fall back to browser cache
  }
  return browserSnap;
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
  if (sectorId) {
    const ctx = resolveHierarchyContextForSector(sectorId);
    if (ctx?.region?.id) return ctx.region.id;
  }
  const clean = String(rawRegionId ?? '').trim().toLowerCase();
  if (clean === 'kartli') return 'shida_kartli';
  if (clean === 'meskheti') return 'samtskhe_javakheti';
  if (clean === 'tusheti' || clean === 'khevsureti') return 'mtskheta_mtianeti';
  return normalizeGlobalRegionId(clean || DEFAULT_REGION_ID);
}

export function deleteEstateFromBrowser(sectorId: string): void {
  const safeId = sectorId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  lastEstateWriteSignature.delete(safeId);
  lastCloudBackupMeta.delete(safeId);
  lastSectorWriteSignature.delete(safeId);
  knownExistingEstates.delete(safeId);
  knownExistingEstateBackups.delete(`${safeId}/latest`);
  knownExistingGlobalSectors.delete(safeId);
  deleteLocalCameraForSector(sectorId);
  void clearSectorVaultAndWatermark(sectorId);
  const desktop = getDesktopBridge();
  if (desktop && safeId) {
    void desktop.deleteEstateSave(safeId).catch(() => {});
  }
  try {
    window.localStorage.removeItem(`${LOCAL_ESTATE_PREFIX}${sectorId}`);
    if (safeId !== sectorId) {
      window.localStorage.removeItem(`${LOCAL_ESTATE_PREFIX}${safeId}`);
    }
  } catch {
    // Ignore storage errors
  }
}

export async function releasePlayerOldLocationsInFirestore(params: {
  uid: string;
  keepSectorId: string;
  knownOldSectorIds?: string[];
  globalSectorsMap?: Record<string, GlobalSectorRecord>;
  villageRegistriesMap?: Record<string, VillageRegistryDoc>;
}): Promise<{
  releasedSectorIds: string[];
  updatedVillages: Record<string, VillageRegistryDoc>;
}> {
  const {
    uid,
    keepSectorId,
    knownOldSectorIds = [],
    globalSectorsMap = {},
    villageRegistriesMap = {},
  } = params;

  const keepParsed = parseVillagePlotId(keepSectorId);
  const oldSectorIds = new Set<string>();
  const affectedVillageIds = new Set<string>();

  for (const id of knownOldSectorIds) {
    if (id && id !== keepSectorId) {
      oldSectorIds.add(id);
      const parsed = parseVillagePlotId(id);
      if (parsed) affectedVillageIds.add(parsed.villageId);
    }
  }

  for (const rec of Object.values(globalSectorsMap)) {
    if (rec.ownerUid === uid && rec.sectorId !== keepSectorId) {
      oldSectorIds.add(rec.sectorId);
      const parsed = parseVillagePlotId(rec.sectorId);
      if (parsed) affectedVillageIds.add(parsed.villageId);
      else if (rec.villageId) affectedVillageIds.add(rec.villageId);
    }
  }

  for (const reg of Object.values(villageRegistriesMap)) {
    for (const slot of Object.values(reg.slots ?? {})) {
      if (slot.ownerUid !== uid) continue;
      const plotSectorId = makeVillagePlotId(reg.villageId, slot.slotIndex);
      if (plotSectorId !== keepSectorId) {
        oldSectorIds.add(plotSectorId);
        affectedVillageIds.add(reg.villageId);
      }
    }
  }

  // Also query Firestore directly for any owned globalSectors missed in local state
  try {
    const ownedSnap = await withCloudTimeout(
      getDocs(
        query(
          collection(db, 'globalSectors'),
          where('ownerUid', '==', uid),
          limit(100),
        ),
      ),
    );
    ownedSnap.forEach((docSnap) => {
      const sId = String(docSnap.data().sectorId ?? docSnap.id);
      if (sId && sId !== keepSectorId) {
        oldSectorIds.add(sId);
        const parsed = parseVillagePlotId(sId);
        if (parsed) affectedVillageIds.add(parsed.villageId);
      }
    });
  } catch (err) {
    console.warn('Could not query owned globalSectors during relocation:', err);
  }

  const updatedVillages: Record<string, VillageRegistryDoc> = {};

  // 1. Free all old village slots owned by this player (keeping only keepSectorId if in same village)
  if (!isFirestoreWriteQuotaExhausted()) {
    await Promise.all(
      Array.from(affectedVillageIds).map(async (villageId) => {
        const vRef = doc(db, 'villages', villageId);
        try {
          const updated = await withCloudTimeout(
            runTransaction(db, async (tx) => {
              const snap = await tx.get(vRef);
              if (!snap.exists()) return null;
              const current = docToVillageRegistry(
                villageId,
                snap.data() as Record<string, unknown>,
              );
              const nextSlots: Record<string, VillageSlotEntry> = { ...current.slots };
              let removedAny = false;
              for (const [slotKey, entry] of Object.entries(nextSlots)) {
                if (entry.ownerUid !== uid) continue;
                const isKeptPlot =
                  keepParsed &&
                  keepParsed.villageId === villageId &&
                  keepParsed.slotIndex === entry.slotIndex;
                if (!isKeptPlot) {
                  delete nextSlots[slotKey];
                  removedAny = true;
                }
              }
              if (!removedAny) return current;
              const nextCount = Math.min(
                VILLAGE_SLOT_CAPACITY,
                Object.keys(nextSlots).length,
              );
              const now = Date.now();
              tx.update(vRef, {
                occupiedCount: nextCount,
                slots: nextSlots,
                updatedAtMs: now,
                updatedAt: serverTimestamp(),
              });
              return {
                ...current,
                occupiedCount: nextCount,
                slots: nextSlots,
                updatedAtMs: now,
              };
            }),
            CLOUD_WRITE_TIMEOUT_MS,
          );
          if (updated) {
            updatedVillages[villageId] = updated;
          }
        } catch (err) {
          console.warn(`Could not release old village slots in ${villageId}:`, err);
        }
      }),
    );
  }

  // 2. Delete all old globalSectors, estates, and localStorage snapshots
  const releasedList = Array.from(oldSectorIds);
  await Promise.all(
    releasedList.map(async (oldSectorId) => {
      deleteEstateFromBrowser(oldSectorId);
      const safeId = oldSectorId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
      if (!safeId || isFirestoreWriteQuotaExhausted()) return;
      await Promise.all([
        withCloudTimeout(
          deleteDoc(doc(db, 'globalSectors', safeId)),
          CLOUD_WRITE_TIMEOUT_MS,
        ).catch(() => {}),
        withCloudTimeout(
          deleteDoc(doc(db, 'estates', safeId, 'backups', 'latest')),
          CLOUD_WRITE_TIMEOUT_MS,
        ).catch(() => {}),
        withCloudTimeout(
          deleteDoc(doc(db, 'estates', safeId)),
          CLOUD_WRITE_TIMEOUT_MS,
        ).catch(() => {}),
      ]);
    }),
  );

  invalidateGlobalMapCaches();
  return {
    releasedSectorIds: releasedList,
    updatedVillages,
  };
}

export function loadEstateFromBrowser(sectorId: string): SavedEstateSnapshot | null {
  try {
    const raw = window.localStorage.getItem(`${LOCAL_ESTATE_PREFIX}${sectorId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SavedEstateSnapshot;
    if (!parsed || typeof parsed !== 'object' || parsed.sectorId !== sectorId) {
      return null;
    }
    const cleanedEntities = Array.isArray(parsed.entities)
      ? parsed.entities.filter(
          (ent) =>
            !(
              (ent?.isPermanentEditorElement ||
                String(ent?.id ?? '').startsWith('perm_')) &&
              ent?.faction === 'enemy'
            ),
        )
      : [];
    return {
      ...parsed,
      entities: cleanedEntities,
      regionId: normalizeSavedRegionId(parsed.regionId, sectorId),
    };
  } catch {
    return null;
  }
}

export async function loadAllGlobalSectorsFromFirestore(
  forceRefresh = false,
): Promise<Record<string, GlobalSectorRecord>> {
  if (
    !forceRefresh &&
    cachedGlobalSectors &&
    Date.now() - cachedGlobalSectors.fetchedAtMs < GLOBAL_SECTORS_TTL_MS
  ) {
    return cachedGlobalSectors.data;
  }
  const path = 'globalSectors';
  const result: Record<string, GlobalSectorRecord> = {};
  try {
    const q = query(collection(db, 'globalSectors'), limit(100));
    const snap = await withCloudTimeout(getDocs(q));
    snap.forEach((docSnap) => {
      const d = docSnap.data();
      const sectorId = String(d.sectorId ?? docSnap.id);
      knownExistingGlobalSectors.add(docSnap.id);
      const secDef = getSectorById(sectorId);
      const ctx = resolveHierarchyContextForSector(sectorId);
      const bCount = Number(d.buildingsCount ?? 0);
      const uCount = Number(d.unitsCount ?? 0);
      result[sectorId] = {
        sectorId,
        regionId: normalizeSavedRegionId(d.regionId, sectorId),
        villageId: typeof d.villageId === 'string' ? d.villageId : ctx.village.id,
        slotIndex: typeof d.slotIndex === 'number' ? d.slotIndex : ctx.slotIndex,
        sectorName: secDef?.name ?? `${ctx.village.name} · ნაკვეთი #${ctx.slotIndex + 1}`,
        ownerUid: String(d.ownerUid ?? ''),
        ownerName: String(d.ownerName ?? ''),
        kingdomName: typeof d.kingdomName === 'string' ? d.kingdomName : undefined,
        allianceId: typeof d.allianceId === 'string' ? d.allianceId : null,
        allianceName: typeof d.allianceName === 'string' ? d.allianceName : null,
        allianceKingdomName:
          typeof d.allianceKingdomName === 'string' ? d.allianceKingdomName : null,
        houseColor: String(d.ownerColor ?? '#3B82F6'),
        buildingsCount: bCount,
        unitsCount: uCount,
        defensePower: bCount * 10 + uCount * 5,
        underRaid: Boolean(d.underRaid),
        updatedAtMs: Number(d.updatedAtMs ?? 0),
      };
    });
    cachedGlobalSectors = { data: result, fetchedAtMs: Date.now() };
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
  const safeId = record.sectorId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  const path = `globalSectors/${safeId}`;
  const ref = doc(db, 'globalSectors', safeId);

  const normalizedRegion = normalizeSavedRegionId(record.regionId, safeId);
  const parsed = parseVillagePlotId(safeId);
  const safeName = (record.ownerName || 'ფეოდალი').slice(0, 80);
  const safeKingdom = record.kingdomName ? record.kingdomName.slice(0, 80) : null;
  const safeColor =
    record.houseColor && /^#[0-9a-fA-F]{6}$/.test(record.houseColor)
      ? record.houseColor
      : '#3B82F6';
  const bCount = Math.max(0, Math.floor(record.buildingsCount || 0));
  const uCount = Math.max(0, Math.floor(record.unitsCount || 0));
  const raidFlag = Boolean(record.underRaid);

  const writeSig = `${record.ownerUid}|${safeName}|${safeKingdom ?? ''}|${record.allianceId ?? ''}|${record.allianceKingdomName ?? ''}|${safeColor}|${bCount}|${uCount}|${raidFlag}`;
  if (lastSectorWriteSignature.get(safeId) === writeSig) return;

  const payload = {
    sectorId: safeId,
    regionId: normalizedRegion,
    villageId: record.villageId ?? parsed?.villageId ?? null,
    slotIndex: record.slotIndex ?? parsed?.slotIndex ?? null,
    ownerUid: record.ownerUid || '',
    ownerName: safeName,
    kingdomName: safeKingdom,
    allianceId: record.allianceId ?? null,
    allianceName: record.allianceName ? record.allianceName.slice(0, 80) : null,
    allianceKingdomName: record.allianceKingdomName
      ? record.allianceKingdomName.slice(0, 80)
      : null,
    ownerColor: safeColor,
    buildingsCount: bCount,
    unitsCount: uCount,
    underRaid: raidFlag,
    updatedAtMs: Date.now(),
  };

  try {
    const writeNewSector = async () => {
      await withCloudTimeout(
        setDoc(ref, {
          ...payload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
        CLOUD_WRITE_TIMEOUT_MS,
      );
      knownExistingGlobalSectors.add(safeId);
    };

    const updateExistingSector = async () => {
      await withCloudTimeout(
        updateDoc(ref, {
          ...payload,
          updatedAt: serverTimestamp(),
        }),
        CLOUD_WRITE_TIMEOUT_MS,
      );
      knownExistingGlobalSectors.add(safeId);
    };

    if (knownExistingGlobalSectors.has(safeId)) {
      try {
        await updateExistingSector();
      } catch (updateErr) {
        if (isFirestoreNotFoundError(updateErr)) {
          knownExistingGlobalSectors.delete(safeId);
          await writeNewSector();
        } else {
          throw updateErr;
        }
      }
    } else {
      const existing = await withCloudTimeout(getDoc(ref));
      if (isFirestoreWriteQuotaExhausted()) return;
      if (!existing.exists()) {
        await writeNewSector();
      } else {
        await updateExistingSector();
      }
    }

    lastSectorWriteSignature.set(safeId, writeSig);
    if (cachedGlobalSectors) {
      cachedGlobalSectors.data[safeId] = {
        ...record,
        sectorId: safeId,
        regionId: normalizedRegion,
        ownerName: safeName,
        kingdomName: safeKingdom ?? undefined,
        houseColor: safeColor,
        buildingsCount: bCount,
        unitsCount: uCount,
        defensePower: bCount * 10 + uCount * 5,
        underRaid: raidFlag,
        updatedAtMs: payload.updatedAtMs,
      };
    }
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.WRITE, path);
    } catch {
      // Do not block UI flow when cloud write fails or times out
    }
  }
}

function serializeEstateCompactPayload(estate: SavedEstateSnapshot): {
  contentSig: string;
  compactPayload: string;
} {
  const compactEntities = (estate.entities ?? []).map((ent) => {
    const roundedHp = Math.round(ent.hp);
    const roundedMaxHp = Math.round(ent.maxHp);
    const compact: Record<string, unknown> = {
      id: ent.id,
      moduleId: ent.moduleId,
      entityType: ent.entityType,
      ownerUid: ent.ownerUid,
      ownerName: ent.ownerName,
      faction: ent.faction,
      color: ent.color,
      x: Math.round(ent.x * 100) / 100,
      y: Math.round(ent.y * 100) / 100,
      maxHp: roundedMaxHp,
      completed: ent.completed,
    };
    if (roundedHp !== roundedMaxHp) compact.hp = roundedHp;
    if (ent.level && ent.level !== 1) compact.level = ent.level;
    if (!ent.completed) {
      compact.buildProgress = Math.round(ent.buildProgress * 100) / 100;
    }
    if (ent.regionalStyle) compact.regionalStyle = ent.regionalStyle;
    if (ent.gender) compact.gender = ent.gender;
    if (ent.stance) compact.stance = ent.stance;
    if (ent.stanceAnchor) compact.stanceAnchor = ent.stanceAnchor;
    if (typeof ent.targetX === 'number' && typeof ent.targetY === 'number') {
      compact.targetX = ent.targetX;
      compact.targetY = ent.targetY;
    }
    if (ent.patrolRoute) compact.patrolRoute = ent.patrolRoute;
    if (ent.buildTargetId) compact.buildTargetId = ent.buildTargetId;
    if (ent.buildBridgeTargetId) compact.buildBridgeTargetId = ent.buildBridgeTargetId;
    if (ent.buildRoadTargetId) compact.buildRoadTargetId = ent.buildRoadTargetId;
    if (ent.repairTargetId) compact.repairTargetId = ent.repairTargetId;
    if (ent.gateOpen !== undefined) compact.gateOpen = Boolean(ent.gateOpen);
    if (ent.gateLocked !== undefined) compact.gateLocked = Boolean(ent.gateLocked);
    const validOrient = normalizeGateOrientation(ent.orientation);
    if (validOrient) compact.orientation = validOrient;
    if (ent.gatherTile) compact.gatherTile = ent.gatherTile;
    if (ent.gatherFarmId) compact.gatherFarmId = ent.gatherFarmId;
    if (ent.sowFarmTargetId) {
      compact.sowFarmTargetId = ent.sowFarmTargetId;
      compact.sowTimer = ent.sowTimer ?? 0;
      if (ent.sowWoodPaid) compact.sowWoodPaid = true;
    }
    if (ent.isWaitingForFarm) {
      compact.isWaitingForFarm = true;
      compact.farmRetryTimer = ent.farmRetryTimer ?? 0;
    }
    if (ent.carriedResource && (ent.carriedAmount ?? 0) > 0) {
      compact.carriedResource = ent.carriedResource;
      compact.carriedAmount = ent.carriedAmount;
    }
    if (ent.dropoffTargetId) compact.dropoffTargetId = ent.dropoffTargetId;
    if (ent.dropoffInsideBuildingId) {
      compact.dropoffInsideBuildingId = ent.dropoffInsideBuildingId;
      compact.dropoffTimer = ent.dropoffTimer ?? 0;
    }
    if (ent.upgrading) compact.upgrading = ent.upgrading;
    if (ent.researching) compact.researching = ent.researching;
    if (ent.reseeding) compact.reseeding = ent.reseeding;
    if (ent.sowing) compact.sowing = ent.sowing;
    if (ent.rallyPoint) compact.rallyPoint = ent.rallyPoint;
    if (typeof ent.farmFoodMax === 'number') {
      compact.farmFoodMax = Math.round(ent.farmFoodMax);
    }
    if (typeof ent.farmFoodRemaining === 'number') {
      compact.farmFoodRemaining = Math.round(ent.farmFoodRemaining);
    }
    if (ent.farmDepleted) {
      compact.farmDepleted = true;
    }
    if (ent.trainingQueue && ent.trainingQueue.length > 0) {
      compact.trainingQueue = ent.trainingQueue;
    }
    if (ent.isPermanentEditorElement) {
      compact.isPermanentEditorElement = true;
    }
    return compact;
  });

  const roundedResources = {
    food: Math.floor(estate.resources?.food ?? 0),
    wood: Math.floor(estate.resources?.wood ?? 0),
    stone: Math.floor(estate.resources?.stone ?? 0),
    iron: Math.floor(estate.resources?.iron ?? 0),
    gold: Math.floor(estate.resources?.gold ?? 0),
    coal: Math.floor(estate.resources?.coal ?? 0),
  };

  const compactObj: Record<string, unknown> = {
    houseColor: estate.houseColor,
    entities: compactEntities,
    resources: roundedResources,
    spawnX: estate.spawnX,
    spawnY: estate.spawnY,
  };
  if (estate.kingdomName) compactObj.kingdomName = estate.kingdomName;
  if (estate.allianceId) compactObj.allianceId = estate.allianceId;
  if (estate.allianceName) compactObj.allianceName = estate.allianceName;
  if (estate.allianceKingdomName) {
    compactObj.allianceKingdomName = estate.allianceKingdomName;
  }
  if (
    estate.terrainOverrides &&
    Object.keys(estate.terrainOverrides).length > 0
  ) {
    compactObj.terrainOverrides = estate.terrainOverrides;
  }
  if (
    estate.tileReserves &&
    Object.keys(estate.tileReserves).length > 0
  ) {
    compactObj.tileReserves = estate.tileReserves;
  }
  if (Array.isArray(estate.bridges) && estate.bridges.length > 0) {
    compactObj.bridges = estate.bridges;
  }
  if (Array.isArray(estate.roadBuilds) && estate.roadBuilds.length > 0) {
    compactObj.roadBuilds = estate.roadBuilds;
  }
  if (estate.researchedTechs && estate.researchedTechs.length > 0) {
    compactObj.researchedTechs = estate.researchedTechs;
  }
  if (estate.unitUpgrades && Object.keys(estate.unitUpgrades).length > 0) {
    compactObj.unitUpgrades = estate.unitUpgrades;
  }
  const cleanCam = sanitizeSavedCamera(estate.lastCamera);
  if (cleanCam) {
    compactObj.lastCamera = {
      gx: Math.round(cleanCam.gx * 10) / 10,
      gy: Math.round(cleanCam.gy * 10) / 10,
      zoom: Math.round(cleanCam.zoom * 100) / 100,
    };
  }

  const contentSig = JSON.stringify(compactObj);
  if (cleanCam) {
    compactObj.lastCamera = cleanCam;
  }
  if (estate.proof) {
    compactObj.proof = estate.proof;
  }
  const compactPayload = JSON.stringify(compactObj);
  return { contentSig, compactPayload };
}

function parseEstateFromFirestoreData(
  safeId: string,
  d: Record<string, unknown>,
): SavedEstateSnapshot {
  const parsed =
    typeof d.payloadJson === 'string' ? JSON.parse(d.payloadJson) : {};
  const resolvedId = String(d.sectorId ?? safeId);
  const secDef = getSectorById(resolvedId);
  const ctx = resolveHierarchyContextForSector(resolvedId);
  const mapW = Number(d.mapWidth ?? 128);
  const mapH = Number(d.mapHeight ?? 128);
  const rawEntitiesList = Array.isArray(parsed.entities)
    ? parsed.entities
    : parsed.entities && typeof parsed.entities === 'object'
      ? Object.values(parsed.entities)
      : [];
  const entitiesList = rawEntitiesList
    .filter((raw: Record<string, unknown>) => {
      const isLegacyPerm =
        Boolean(raw.isPermanentEditorElement) ||
        String(raw.id ?? '').startsWith('perm_');
      return !(isLegacyPerm && raw.faction === 'enemy');
    })
    .map((raw: Record<string, unknown>) => {
      const { orientation: rawOrient, ...restRaw } = raw;
      const maxHp = Number(raw.maxHp ?? raw.hp ?? 100);
      const completed = Boolean(raw.completed);
      const validOrientation = normalizeGateOrientation(rawOrient);
      const hasLocked = raw.gateLocked !== undefined;
      const gateLocked = hasLocked ? Boolean(raw.gateLocked) : undefined;
      return {
        ...restRaw,
        hp: raw.hp !== undefined ? Number(raw.hp) : maxHp,
        maxHp,
        level: raw.level !== undefined ? Number(raw.level) : 1,
        completed,
        buildProgress:
          raw.buildProgress !== undefined
            ? Number(raw.buildProgress)
            : completed
              ? 1
              : 0,
        ...(typeof raw.farmFoodMax === 'number' ? { farmFoodMax: raw.farmFoodMax } : {}),
        ...(typeof raw.farmFoodRemaining === 'number'
          ? { farmFoodRemaining: raw.farmFoodRemaining }
          : {}),
        ...(raw.farmDepleted !== undefined
          ? { farmDepleted: Boolean(raw.farmDepleted) }
          : {}),
        ...(validOrientation ? { orientation: validOrientation } : {}),
        ...(gateLocked !== undefined ? { gateLocked } : {}),
        ...(raw.gateOpen !== undefined
          ? { gateOpen: gateLocked ? false : Boolean(raw.gateOpen) }
          : {}),
        attackCooldown: 0,
        productionTimer: 0,
        gatherTimer: 0,
        trainingQueue: Array.isArray(raw.trainingQueue) ? raw.trainingQueue : [],
        isPermanentEditorElement: Boolean(raw.isPermanentEditorElement),
      };
    });

  const rawProof = parsed.proof;
  const validProof =
    rawProof &&
    typeof rawProof === 'object' &&
    rawProof.v === 1 &&
    typeof rawProof.sig === 'string' &&
    typeof rawProof.nonceTick === 'number' &&
    typeof rawProof.issuedAtMs === 'number' &&
    typeof rawProof.saveSeq === 'number'
      ? {
          v: 1 as const,
          sig: rawProof.sig,
          nonceTick: rawProof.nonceTick,
          issuedAtMs: rawProof.issuedAtMs,
          saveSeq: rawProof.saveSeq,
        }
      : undefined;

  return {
    sectorId: resolvedId,
    regionId: normalizeSavedRegionId(d.regionId, resolvedId),
    sectorName: secDef?.name ?? `${ctx.village.name} · ნაკვეთი #${ctx.slotIndex + 1}`,
    ownerUid: String(d.ownerUid ?? ''),
    ownerName: String(d.ownerName ?? 'ფეოდალი'),
    kingdomName: typeof parsed.kingdomName === 'string' ? parsed.kingdomName : undefined,
    allianceId: typeof parsed.allianceId === 'string' ? parsed.allianceId : null,
    allianceName: typeof parsed.allianceName === 'string' ? parsed.allianceName : null,
    allianceKingdomName:
      typeof parsed.allianceKingdomName === 'string' ? parsed.allianceKingdomName : null,
    houseColor: String(parsed.houseColor ?? '#3B82F6'),
    mapWidth: mapW,
    mapHeight: mapH,
    mapSeed: Number(d.mapSeed ?? 1011),
    terrainOverrides: parsed.terrainOverrides ?? {},
    tileReserves: parsed.tileReserves ?? {},
    ...(Array.isArray(parsed.bridges) ? { bridges: parsed.bridges } : {}),
    ...(Array.isArray(parsed.roadBuilds) ? { roadBuilds: parsed.roadBuilds } : {}),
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
    ...(parsed.unitUpgrades && typeof parsed.unitUpgrades === 'object'
      ? { unitUpgrades: parsed.unitUpgrades }
      : {}),
    spawnX: Number(parsed.spawnX ?? Math.floor(mapW / 2)),
    spawnY: Number(parsed.spawnY ?? Math.floor(mapH / 2)),
    ...(sanitizeSavedCamera(parsed.lastCamera)
      ? { lastCamera: sanitizeSavedCamera(parsed.lastCamera) }
      : {}),
    savedAtMs: Number(d.savedAtMs ?? 0),
    proof: validProof,
  };
}

export async function saveEstateBackupToFirestore(
  estate: SavedEstateSnapshot,
  opts?: { force?: boolean; slot?: 'latest' | 'milestone' },
): Promise<boolean> {
  if (isFirestoreWriteQuotaExhausted()) return false;
  const metrics = computeEstateMetrics(estate);
  // Never overwrite protected cloud backup with an empty starter estate
  if (isLikelyEmptyStarterEstate(metrics)) return false;

  const safeId = estate.sectorId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  const slot = opts?.slot ?? 'latest';
  if (!safeId || !knownExistingEstates.has(safeId)) return false;

  const { contentSig, compactPayload } = serializeEstateCompactPayload(estate);
  if (compactPayload.length > 750_000) return false;

  const prev = lastCloudBackupMeta.get(safeId);
  const now = Date.now();
  if (!opts?.force && prev) {
    if (prev.sig === contentSig) return false;
    const buildingsGrew = metrics.buildingsCount > prev.buildingsCount;
    if (!buildingsGrew && now - prev.writtenAtMs < CLOUD_BACKUP_MIN_INTERVAL_MS) {
      return false;
    }
  }

  const path = `estates/${safeId}/backups/${slot}`;
  const ref = doc(db, 'estates', safeId, 'backups', slot);
  const backupKey = `${safeId}/${slot}`;
  const mutableFields = {
    ownerName: estate.ownerName.slice(0, 80),
    mapWidth: Math.max(24, Math.min(256, Math.round(estate.mapWidth))),
    mapHeight: Math.max(24, Math.min(256, Math.round(estate.mapHeight))),
    mapSeed: Math.round(estate.mapSeed || 1011),
    savedAtMs: estate.savedAtMs || now,
    buildingsCount: Math.max(0, Math.min(5000, metrics.buildingsCount)),
    unitsCount: Math.max(0, Math.min(5000, metrics.unitsCount)),
    payloadJson: compactPayload,
  };

  try {
    const createBackup = async () => {
      await withCloudTimeout(
        setDoc(ref, {
          sectorId: safeId,
          regionId: normalizeSavedRegionId(estate.regionId, safeId),
          ownerUid: estate.ownerUid,
          ...mutableFields,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
        CLOUD_WRITE_TIMEOUT_MS,
      );
      knownExistingEstateBackups.add(backupKey);
    };

    const updateBackup = async () => {
      await withCloudTimeout(
        updateDoc(ref, {
          ...mutableFields,
          updatedAt: serverTimestamp(),
        }),
        CLOUD_WRITE_TIMEOUT_MS,
      );
      knownExistingEstateBackups.add(backupKey);
    };

    if (knownExistingEstateBackups.has(backupKey)) {
      try {
        await updateBackup();
      } catch (updateErr) {
        if (isFirestoreNotFoundError(updateErr)) {
          knownExistingEstateBackups.delete(backupKey);
          await createBackup();
        } else {
          throw updateErr;
        }
      }
    } else {
      const existing = await withCloudTimeout(getDoc(ref));
      if (isFirestoreWriteQuotaExhausted()) return false;
      if (!existing.exists()) {
        await createBackup();
      } else {
        await updateBackup();
      }
    }

    lastCloudBackupMeta.set(safeId, {
      writtenAtMs: now,
      buildingsCount: metrics.buildingsCount,
      sig: contentSig,
    });
    return true;
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.WRITE, path);
    } catch {
      // Never block UI flow when cloud backup fails
    }
    return false;
  }
}

export async function loadEstateBackupFromFirestore(
  sectorId: string,
  slot: 'latest' | 'milestone' = 'latest',
): Promise<SavedEstateSnapshot | null> {
  const safeId = sectorId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  if (!safeId) return null;
  const path = `estates/${safeId}/backups/${slot}`;
  try {
    const snap = await withCloudTimeout(
      getDoc(doc(db, 'estates', safeId, 'backups', slot)),
      7000,
    );
    if (!snap.exists()) return null;
    knownExistingEstateBackups.add(`${safeId}/${slot}`);
    return parseEstateFromFirestoreData(safeId, snap.data() as Record<string, unknown>);
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.GET, path);
    } catch {
      // Gracefully return null if backup doesn't exist or read fails
    }
    return null;
  }
}

export async function saveEstateToFirestore(
  estate: SavedEstateSnapshot,
  opts?: { forceBackup?: boolean },
): Promise<void> {
  if (isFirestoreWriteQuotaExhausted()) return;
  const safeId = estate.sectorId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  const path = `estates/${safeId}`;
  const ref = doc(db, 'estates', safeId);

  const { contentSig, compactPayload } = serializeEstateCompactPayload(estate);
  const fullSig = `${contentSig}|${estate.proof?.sig ?? ''}`;

  if (lastEstateWriteSignature.get(safeId) === fullSig && !opts?.forceBackup) {
    return;
  }

  if (compactPayload.length > 750_000) {
    console.warn('Estate payload approaching Firestore limit; skipping cloud write.');
    return;
  }

  const mutableFields = {
    ownerName: estate.ownerName.slice(0, 80),
    mapWidth: Math.max(24, Math.min(256, Math.round(estate.mapWidth))),
    mapHeight: Math.max(24, Math.min(256, Math.round(estate.mapHeight))),
    mapSeed: Math.round(estate.mapSeed || 1011),
    savedAtMs: estate.savedAtMs || Date.now(),
    payloadJson: compactPayload,
  };

  try {
    const writeNewEstate = async () => {
      await withCloudTimeout(
        setDoc(ref, {
          sectorId: safeId,
          regionId: normalizeSavedRegionId(estate.regionId, safeId),
          ownerUid: estate.ownerUid,
          ...mutableFields,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
        CLOUD_WRITE_TIMEOUT_MS,
      );
      knownExistingEstates.add(safeId);
    };

    const updateExistingEstate = async () => {
      await withCloudTimeout(
        updateDoc(ref, {
          ...mutableFields,
          updatedAt: serverTimestamp(),
        }),
        CLOUD_WRITE_TIMEOUT_MS,
      );
      knownExistingEstates.add(safeId);
    };

    if (knownExistingEstates.has(safeId)) {
      try {
        await updateExistingEstate();
      } catch (updateErr) {
        if (isFirestoreNotFoundError(updateErr)) {
          knownExistingEstates.delete(safeId);
          await writeNewEstate();
        } else {
          throw updateErr;
        }
      }
    } else {
      const existing = await withCloudTimeout(getDoc(ref));
      if (isFirestoreWriteQuotaExhausted()) return;
      if (!existing.exists()) {
        await writeNewEstate();
      } else {
        await updateExistingEstate();
      }
    }
    lastEstateWriteSignature.set(safeId, fullSig);

    // Mirror healthy progressed estates to protected cloud backup subcollection (throttled)
    void saveEstateBackupToFirestore(estate, { force: opts?.forceBackup });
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
  const safeId = sectorId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  const path = `estates/${safeId}`;
  try {
    const snap = await withCloudTimeout(getDoc(doc(db, 'estates', safeId)), 7000);
    if (!snap.exists()) return null;
    knownExistingEstates.add(safeId);
    return parseEstateFromFirestoreData(safeId, snap.data() as Record<string, unknown>);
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

export async function loadPermanentWorldFromFirestore(
  forceRefresh = false,
): Promise<{
  meta: WorldMapMeta | null;
  elements: PermanentMapElement[];
}> {
  if (
    !forceRefresh &&
    cachedPermanentWorld &&
    Date.now() - cachedPermanentWorld.fetchedAtMs < PERMANENT_WORLD_TTL_MS
  ) {
    return cachedPermanentWorld.data;
  }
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
      const validOrient = normalizeGateOrientation(d.orientation);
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
        ...(validOrient ? { orientation: validOrient } : {}),
        createdBy: String(d.createdBy ?? ''),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, elementsPath);
  }

  const data = { meta, elements };
  cachedPermanentWorld = { data, fetchedAtMs: Date.now() };
  return data;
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

  const validOrient = normalizeGateOrientation(element.orientation);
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
          ...(validOrient ? { orientation: validOrient } : {}),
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
          ...(validOrient ? { orientation: validOrient } : {}),
          updatedAt: serverTimestamp(),
        }),
        CLOUD_WRITE_TIMEOUT_MS,
      );
    }
    cachedPermanentWorld = null;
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
    cachedPermanentWorld = null;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function purgeLegacyEnemyElementsFromFirestore(
  elements: PermanentMapElement[],
): Promise<PermanentMapElement[]> {
  const legacyEnemies = elements.filter((el) => el.faction === 'enemy');
  if (legacyEnemies.length === 0) return elements;

  if (!isFirestoreWriteQuotaExhausted()) {
    await Promise.all(
      legacyEnemies.map((el) => {
        const safeId = el.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
        if (!safeId) return Promise.resolve();
        return withCloudTimeout(
          deleteDoc(doc(db, 'worldMaps', MAIN_MAP_ID, 'elements', safeId)),
          CLOUD_WRITE_TIMEOUT_MS,
        ).catch(() => {});
      }),
    );
  }

  const remaining = elements.filter((el) => el.faction !== 'enemy');
  cachedPermanentWorld = null;
  return remaining;
}

export function saveLocalLiveGameConfig(params: GameParameters): void {
  const desktop = getDesktopBridge();
  if (desktop) {
    void desktop.writeConfigJson('game-parameters', params).catch(() => {});
  }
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

export async function loadLiveGameConfigFromFirestore(
  forceRefresh = false,
): Promise<GameParameters | null> {
  if (
    !forceRefresh &&
    cachedLiveConfig &&
    Date.now() - cachedLiveConfig.fetchedAtMs < LIVE_CONFIG_TTL_MS
  ) {
    return cachedLiveConfig.data;
  }
  const path = `gameConfig/${LIVE_CONFIG_ID}`;
  try {
    const snap = await withCloudTimeout(getDoc(doc(db, 'gameConfig', LIVE_CONFIG_ID)));
    liveConfigExistsInCloud = snap.exists();
    if (!snap.exists()) {
      cachedLiveConfig = { data: null, fetchedAtMs: Date.now() };
      return null;
    }
    const clean = sanitizeParameters(snap.data() as Partial<GameParameters>);
    saveLocalLiveGameConfig(clean);
    cachedLiveConfig = { data: clean, fetchedAtMs: Date.now() };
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
  cachedLiveConfig = { data: clean, fetchedAtMs: Date.now() };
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

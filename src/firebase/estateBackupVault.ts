import type { EntityInstance, SavedEstateSnapshot } from '../core/types.ts';

export interface EstateProgressMetrics {
  buildingsCount: number;
  completedBuildingsCount: number;
  unitsCount: number;
  researchedTechsCount: number;
  terrainOverridesCount: number;
  bridgesCount: number;
  score: number;
}

export type BackupSourceKind =
  | 'local_vault'
  | 'local_storage'
  | 'cloud_primary'
  | 'cloud_backup';

export interface VaultBackupEntry {
  id: string;
  source: BackupSourceKind;
  savedAtMs: number;
  saveSeq: number;
  metrics: EstateProgressMetrics;
  estate: SavedEstateSnapshot;
}

export interface SectorProgressWatermark {
  sectorId: string;
  ownerUid: string;
  maxBuildings: number;
  maxUnits: number;
  maxScore: number;
  lastHealthySavedAtMs: number;
  updatedAtMs: number;
}

interface SectorVaultRecord {
  sectorId: string;
  watermark: SectorProgressWatermark | null;
  backups: VaultBackupEntry[];
}

const VAULT_DB_NAME = 'feodalebi_estate_vault_v1';
const VAULT_DB_VERSION = 1;
const VAULT_STORE_NAME = 'sectorVaults';
const MAX_LOCAL_BACKUPS = 5;
const DISTINCT_SLOT_INTERVAL_MS = 45_000;
const WATERMARK_LS_PREFIX = 'feodalebi_estate_wm_v1_';

let cachedDbPromise: Promise<IDBDatabase | null> | null = null;

function openVaultDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  if (cachedDbPromise) return cachedDbPromise;

  cachedDbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const req = indexedDB.open(VAULT_DB_NAME, VAULT_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(VAULT_STORE_NAME)) {
          db.createObjectStore(VAULT_STORE_NAME, { keyPath: 'sectorId' });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onclose = () => {
          cachedDbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        cachedDbPromise = null;
        resolve(null);
      };
      req.onblocked = () => {
        resolve(null);
      };
    } catch {
      cachedDbPromise = null;
      resolve(null);
    }
  });

  return cachedDbPromise;
}

function readLocalWatermarkFallback(sectorId: string): SectorProgressWatermark | null {
  try {
    const raw = window.localStorage.getItem(`${WATERMARK_LS_PREFIX}${sectorId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SectorProgressWatermark;
    if (!parsed || parsed.sectorId !== sectorId) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeLocalWatermarkFallback(wm: SectorProgressWatermark): void {
  try {
    window.localStorage.setItem(
      `${WATERMARK_LS_PREFIX}${wm.sectorId}`,
      JSON.stringify(wm),
    );
  } catch {
    // Ignore localStorage quota failures — IndexedDB is primary
  }
}

function deleteLocalWatermarkFallback(sectorId: string): void {
  try {
    window.localStorage.removeItem(`${WATERMARK_LS_PREFIX}${sectorId}`);
  } catch {
    // Ignore storage failures
  }
}

export function computeEstateMetrics(
  estate: Pick<
    SavedEstateSnapshot,
    'ownerUid' | 'researchedTechs' | 'terrainOverrides' | 'bridges'
  > & {
    entities?: EntityInstance[] | Record<string, EntityInstance>;
  },
): EstateProgressMetrics {
  let buildingsCount = 0;
  let completedBuildingsCount = 0;
  let unitsCount = 0;

  const entities: EntityInstance[] = Array.isArray(estate.entities)
    ? estate.entities
    : estate.entities && typeof estate.entities === 'object'
      ? Object.values(estate.entities)
      : [];
  for (const ent of entities) {
    if (!ent) continue;
    if (estate.ownerUid && ent.ownerUid !== estate.ownerUid) continue;
    if (ent.entityType === 'building') {
      buildingsCount += 1;
      if (ent.completed) completedBuildingsCount += 1;
    } else if (ent.entityType === 'unit') {
      unitsCount += 1;
    }
  }

  const researchedTechsCount = Array.isArray(estate.researchedTechs)
    ? estate.researchedTechs.length
    : 0;
  const terrainOverridesCount = estate.terrainOverrides
    ? Object.keys(estate.terrainOverrides).length
    : 0;
  const bridgesCount = Array.isArray(estate.bridges)
    ? estate.bridges.filter((b) => b && !b.isPreBuilt).length
    : 0;

  const score =
    buildingsCount * 100 +
    completedBuildingsCount * 50 +
    unitsCount * 10 +
    researchedTechsCount * 60 +
    bridgesCount * 40 +
    Math.min(200, terrainOverridesCount * 2);

  return {
    buildingsCount,
    completedBuildingsCount,
    unitsCount,
    researchedTechsCount,
    terrainOverridesCount,
    bridgesCount,
    score,
  };
}

/**
 * Detects a freshly spawned starter estate (0 buildings, 0 techs, only initial starting workers).
 */
export function isLikelyEmptyStarterEstate(
  metrics: EstateProgressMetrics,
): boolean {
  return (
    metrics.buildingsCount === 0 &&
    metrics.researchedTechsCount === 0 &&
    metrics.bridgesCount === 0 &&
    metrics.terrainOverridesCount <= 2 &&
    metrics.unitsCount <= 12
  );
}

/**
 * Returns true if saving `metrics` would wipe out a previously built estate with an empty starter village.
 */
export function isSuspiciousEstateCollapse(
  metrics: EstateProgressMetrics,
  watermark: SectorProgressWatermark | null | undefined,
): boolean {
  if (!watermark) return false;
  if (watermark.maxBuildings >= 1 && isLikelyEmptyStarterEstate(metrics)) {
    return true;
  }
  if (watermark.maxBuildings >= 3 && metrics.buildingsCount === 0) {
    return true;
  }
  return false;
}

async function readSectorVaultRecord(
  sectorId: string,
): Promise<SectorVaultRecord | null> {
  const db = await openVaultDb();
  if (!db) {
    const wm = readLocalWatermarkFallback(sectorId);
    return wm ? { sectorId, watermark: wm, backups: [] } : null;
  }
  return new Promise<SectorVaultRecord | null>((resolve) => {
    try {
      const tx = db.transaction(VAULT_STORE_NAME, 'readonly');
      const store = tx.objectStore(VAULT_STORE_NAME);
      const req = store.get(sectorId);
      req.onsuccess = () => {
        const res = req.result as SectorVaultRecord | undefined;
        resolve(res ?? null);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function writeSectorVaultRecord(record: SectorVaultRecord): Promise<boolean> {
  if (record.watermark) {
    writeLocalWatermarkFallback(record.watermark);
  }
  const db = await openVaultDb();
  if (!db) return false;
  return new Promise<boolean>((resolve) => {
    try {
      const tx = db.transaction(VAULT_STORE_NAME, 'readwrite');
      const store = tx.objectStore(VAULT_STORE_NAME);
      const req = store.put(record);
      req.onsuccess = () => resolve(true);
      req.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function loadSectorWatermark(
  sectorId: string,
): Promise<SectorProgressWatermark | null> {
  if (!sectorId) return null;
  const rec = await readSectorVaultRecord(sectorId);
  const lsWm = readLocalWatermarkFallback(sectorId);
  if (rec?.watermark && lsWm) {
    return {
      sectorId,
      ownerUid: rec.watermark.ownerUid || lsWm.ownerUid,
      maxBuildings: Math.max(rec.watermark.maxBuildings, lsWm.maxBuildings),
      maxUnits: Math.max(rec.watermark.maxUnits, lsWm.maxUnits),
      maxScore: Math.max(rec.watermark.maxScore, lsWm.maxScore),
      lastHealthySavedAtMs: Math.max(
        rec.watermark.lastHealthySavedAtMs,
        lsWm.lastHealthySavedAtMs,
      ),
      updatedAtMs: Math.max(rec.watermark.updatedAtMs, lsWm.updatedAtMs),
    };
  }
  return rec?.watermark ?? lsWm ?? null;
}

export async function loadEstateVaultBackups(
  sectorId: string,
): Promise<VaultBackupEntry[]> {
  if (!sectorId) return [];
  const rec = await readSectorVaultRecord(sectorId);
  if (!rec || !Array.isArray(rec.backups)) return [];
  return rec.backups
    .filter((b) => b && b.estate && b.estate.sectorId === sectorId)
    .map((b) => ({
      ...b,
      metrics: b.metrics ?? computeEstateMetrics(b.estate),
    }))
    .sort((a, b) => b.savedAtMs - a.savedAtMs);
}

export async function recordEstateBackupInVault(
  estate: SavedEstateSnapshot,
  opts?: { allowEmpty?: boolean },
): Promise<{ saved: boolean; blocked: boolean; watermark: SectorProgressWatermark | null }> {
  if (!estate || !estate.sectorId) {
    return { saved: false, blocked: false, watermark: null };
  }

  const sectorId = estate.sectorId;
  const metrics = computeEstateMetrics(estate);
  const existing = (await readSectorVaultRecord(sectorId)) ?? {
    sectorId,
    watermark: readLocalWatermarkFallback(sectorId),
    backups: [],
  };

  const prevWm = existing.watermark;
  if (!opts?.allowEmpty && isSuspiciousEstateCollapse(metrics, prevWm)) {
    return { saved: false, blocked: true, watermark: prevWm };
  }

  const now = estate.savedAtMs || Date.now();
  const isHealthy = !isLikelyEmptyStarterEstate(metrics);

  const nextWatermark: SectorProgressWatermark = {
    sectorId,
    ownerUid: estate.ownerUid,
    maxBuildings: Math.max(prevWm?.maxBuildings ?? 0, metrics.buildingsCount),
    maxUnits: Math.max(prevWm?.maxUnits ?? 0, metrics.unitsCount),
    maxScore: Math.max(prevWm?.maxScore ?? 0, metrics.score),
    lastHealthySavedAtMs: isHealthy
      ? Math.max(prevWm?.lastHealthySavedAtMs ?? 0, now)
      : (prevWm?.lastHealthySavedAtMs ?? 0),
    updatedAtMs: now,
  };

  const entry: VaultBackupEntry = {
    id: `${now}_${estate.proof?.saveSeq ?? 0}`,
    source: 'local_vault',
    savedAtMs: now,
    saveSeq: estate.proof?.saveSeq ?? 0,
    metrics,
    estate,
  };

  const existingBackups = Array.isArray(existing.backups)
    ? [...existing.backups].sort((a, b) => b.savedAtMs - a.savedAtMs)
    : [];

  // Replace top slot in-place when consecutive autosaves are close in time and structurally unchanged
  // so the 5 slots preserve real chronological history instead of 5 identical saves from the last 25s
  const top = existingBackups[0];
  let nextBackups: VaultBackupEntry[];
  if (
    top &&
    (Math.abs(now - top.savedAtMs) < DISTINCT_SLOT_INTERVAL_MS ||
      (entry.saveSeq > 0 && entry.saveSeq === top.saveSeq)) &&
    top.metrics.buildingsCount === metrics.buildingsCount &&
    top.metrics.unitsCount === metrics.unitsCount &&
    top.metrics.researchedTechsCount === metrics.researchedTechsCount
  ) {
    nextBackups = [entry, ...existingBackups.slice(1)];
  } else {
    nextBackups = [entry, ...existingBackups];
  }

  // Keep up to MAX_LOCAL_BACKUPS (5), always preserving the highest-building milestone if it would be evicted
  if (nextBackups.length > MAX_LOCAL_BACKUPS) {
    const kept = nextBackups.slice(0, MAX_LOCAL_BACKUPS);
    const evicted = nextBackups.slice(MAX_LOCAL_BACKUPS);
    let bestEvicted: VaultBackupEntry | null = null;
    for (const item of evicted) {
      if (
        item.metrics.buildingsCount > 0 &&
        (!bestEvicted || item.metrics.score > bestEvicted.metrics.score)
      ) {
        bestEvicted = item;
      }
    }
    const maxKeptScore = kept.reduce((m, item) => Math.max(m, item.metrics.score), 0);
    if (bestEvicted && bestEvicted.metrics.score > maxKeptScore) {
      kept[MAX_LOCAL_BACKUPS - 1] = bestEvicted;
    }
    nextBackups = kept;
  }

  const saved = await writeSectorVaultRecord({
    sectorId,
    watermark: nextWatermark,
    backups: nextBackups,
  });

  return { saved, blocked: false, watermark: nextWatermark };
}

export async function clearSectorVaultAndWatermark(
  sectorId: string,
): Promise<void> {
  if (!sectorId) return;
  deleteLocalWatermarkFallback(sectorId);
  const db = await openVaultDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(VAULT_STORE_NAME, 'readwrite');
      const store = tx.objectStore(VAULT_STORE_NAME);
      const req = store.delete(sectorId);
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export function wrapEstateAsCandidate(
  estate: SavedEstateSnapshot,
  source: BackupSourceKind,
): VaultBackupEntry {
  const metrics = computeEstateMetrics(estate);
  return {
    id: `${source}_${estate.savedAtMs || 0}_${estate.proof?.saveSeq ?? 0}`,
    source,
    savedAtMs: estate.savedAtMs || 0,
    saveSeq: estate.proof?.saveSeq ?? 0,
    metrics,
    estate,
  };
}

/**
 * Ranks all available estate candidates (IndexedDB 5-slot vault, localStorage, Firestore primary,
 * Firestore backup) so a built estate ALWAYS beats an accidental empty starter wipeout,
 * even if the empty wipeout has a newer timestamp.
 */
export function rankHealthyEstateCandidates(
  candidates: VaultBackupEntry[],
  watermark?: SectorProgressWatermark | null,
): VaultBackupEntry[] {
  const valid = candidates.filter(
    (c) => c && c.estate && typeof c.estate.sectorId === 'string' && c.estate.ownerUid,
  );
  if (valid.length === 0) return [];

  // Deduplicate identical signature / identical saveSeq+timestamp snapshots while preserving best source metadata
  const seen = new Set<string>();
  const deduped: VaultBackupEntry[] = [];
  for (const item of valid) {
    const sigKey = item.estate.proof?.sig
      ? `sig:${item.estate.proof.sig}`
      : `raw:${item.savedAtMs}:${item.metrics.score}:${item.metrics.buildingsCount}:${item.metrics.unitsCount}`;
    if (seen.has(sigKey)) continue;
    seen.add(sigKey);
    deduped.push(item);
  }

  const anyHasBuildings =
    deduped.some((c) => c.metrics.buildingsCount >= 1) ||
    (watermark?.maxBuildings ?? 0) >= 1;

  return deduped.sort((a, b) => {
    const aSigned = Boolean(a.estate.proof?.sig);
    const bSigned = Boolean(b.estate.proof?.sig);
    if (aSigned !== bSigned) return aSigned ? -1 : 1;

    // Crucial anti-wipeout rule: if any candidate (or watermark) proves this sector had buildings,
    // NEVER let a 0-building empty starter wipeout outrank a built estate just because it is newer!
    if (anyHasBuildings) {
      const aEmpty = isLikelyEmptyStarterEstate(a.metrics);
      const bEmpty = isLikelyEmptyStarterEstate(b.metrics);
      if (aEmpty !== bEmpty) return aEmpty ? 1 : -1;
    }

    // Prefer newer healthy timestamp first, then higher saveSeq, then higher progression score
    if (b.savedAtMs !== a.savedAtMs) return b.savedAtMs - a.savedAtMs;
    if (b.saveSeq !== a.saveSeq) return b.saveSeq - a.saveSeq;
    return b.metrics.score - a.metrics.score;
  });
}

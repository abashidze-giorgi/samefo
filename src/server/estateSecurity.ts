import crypto from 'node:crypto';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import firebaseConfig from '../../firebase-applet-config.json' with { type: 'json' };
import {
  RESOURCE_IDS,
  type EntityInstance,
  type EstateSaveProof,
  type GameParameters,
  type ResourceBundle,
  type SavedEstateSnapshot,
  type TerrainType,
  type WorldSnapshot,
} from '../core/types.ts';
import { DEFAULT_SECTOR_ID, getSectorById } from '../core/map/georgiaGlobalMap.ts';
import { resolveHierarchyContextForSector } from '../core/map/georgiaHierarchy.ts';

const adminApp = getApps().length
  ? getApp()
  : initializeApp({ projectId: firebaseConfig.projectId });
const adminAuth = getAuth(adminApp);

const ENV_SIGNING_SECRET = process.env.ESTATE_SIGNING_SECRET?.trim() ?? '';
const RUNTIME_SIGNING_SECRET =
  ENV_SIGNING_SECRET || crypto.randomBytes(32).toString('hex');

export function isPersistentSigningSecretConfigured(): boolean {
  return ENV_SIGNING_SECRET.length >= 16;
}

export interface VerifiedFirebaseIdentity {
  uid: string;
  email: string;
  emailVerified: boolean;
  name: string;
}

export async function verifyFirebaseIdToken(
  idToken: unknown,
): Promise<VerifiedFirebaseIdentity> {
  if (typeof idToken !== 'string' || idToken.trim().length < 20 || idToken.length > 8192) {
    throw new Error('ავტორიზაციის ტოკენი აკლია ან არასწორია.');
  }
  const decoded = await adminAuth.verifyIdToken(idToken.trim());
  if (!decoded.uid) {
    throw new Error('ავტორიზაციის ტოკენში მომხმარებელი ვერ მოიძებნა.');
  }
  return {
    uid: decoded.uid,
    email: typeof decoded.email === 'string' ? decoded.email : '',
    emailVerified: Boolean(decoded.email_verified),
    name: typeof decoded.name === 'string' ? decoded.name.slice(0, 80) : '',
  };
}

export function isValidSectorId(sectorId: unknown): sectorId is string {
  return typeof sectorId === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(sectorId);
}

function round2(val: unknown, fallback = 0): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.round(n * 100) / 100;
}

function normalizeResourcesForSave(raw: Partial<ResourceBundle> | undefined): ResourceBundle {
  return {
    food: Math.max(0, Math.floor(Number(raw?.food ?? 0) || 0)),
    wood: Math.max(0, Math.floor(Number(raw?.wood ?? 0) || 0)),
    stone: Math.max(0, Math.floor(Number(raw?.stone ?? 0) || 0)),
    iron: Math.max(0, Math.floor(Number(raw?.iron ?? 0) || 0)),
    gold: Math.max(0, Math.floor(Number(raw?.gold ?? 0) || 0)),
    coal: Math.max(0, Math.floor(Number(raw?.coal ?? 0) || 0)),
  };
}

function normalizeTrainingQueue(
  queue: EntityInstance['trainingQueue'] | undefined,
): EntityInstance['trainingQueue'] {
  if (!Array.isArray(queue)) return [];
  return queue
    .filter((q) => q && typeof q.unitModuleId === 'string' && q.unitModuleId.length > 0)
    .map((q) => ({
      unitModuleId: q.unitModuleId,
      ...(q.gender === 'male' || q.gender === 'female' ? { gender: q.gender } : {}),
      remainingSec: Math.max(0, round2(q.remainingSec, 0)),
      totalSec: Math.max(0.1, round2(q.totalSec, 1)),
    }));
}

function normalizeEntityForSave(ent: EntityInstance): EntityInstance {
  const roundedHp = Math.max(0, Math.round(Number(ent.hp ?? 0) || 0));
  const roundedMaxHp = Math.max(1, Math.round(Number(ent.maxHp ?? roundedHp) || 1));
  const completed = Boolean(ent.completed);
  const isFarm = ent.entityType === 'building' && ent.moduleId === 'farm';

  return {
    id: ent.id,
    moduleId: ent.moduleId,
    entityType: ent.entityType,
    ownerUid: ent.ownerUid,
    ownerName: String(ent.ownerName ?? '').slice(0, 80),
    faction: ent.faction,
    ...(ent.regionalStyle ? { regionalStyle: ent.regionalStyle } : {}),
    color: ent.color,
    ...(ent.gender === 'male' || ent.gender === 'female' ? { gender: ent.gender } : {}),
    x: round2(ent.x, 0),
    y: round2(ent.y, 0),
    hp: roundedHp,
    maxHp: roundedMaxHp,
    level: Math.max(1, Math.round(Number(ent.level ?? 1) || 1)),
    completed,
    buildProgress: completed ? 1 : Math.max(0, Math.min(1, round2(ent.buildProgress, 0))),
    ...(ent.stance ? { stance: ent.stance } : {}),
    ...(isFarm && typeof ent.farmFoodMax === 'number'
      ? { farmFoodMax: Math.max(0, Math.round(ent.farmFoodMax)) }
      : {}),
    ...(isFarm && typeof ent.farmFoodRemaining === 'number'
      ? { farmFoodRemaining: Math.max(0, Math.round(ent.farmFoodRemaining)) }
      : {}),
    ...(isFarm && ent.farmDepleted !== undefined
      ? { farmDepleted: Boolean(ent.farmDepleted) }
      : {}),
    attackCooldown: 0,
    productionTimer: 0,
    gatherTimer: 0,
    trainingQueue: normalizeTrainingQueue(ent.trainingQueue),
    ...(ent.isPermanentEditorElement ? { isPermanentEditorElement: true } : {}),
  };
}

function canonicalizeEstatePayloadForHmac(
  estate: SavedEstateSnapshot,
  proofMeta: Pick<EstateSaveProof, 'v' | 'nonceTick' | 'issuedAtMs' | 'saveSeq'>,
): string {
  const resources = normalizeResourcesForSave(estate.resources);
  const orderedResources = RESOURCE_IDS.map((r) => [r, resources[r]]);

  const terrainEntries = Object.entries(estate.terrainOverrides ?? {})
    .filter(([k, v]) => typeof k === 'string' && typeof v === 'string')
    .sort(([a], [b]) => a.localeCompare(b));

  const reserveEntries = Object.entries(estate.tileReserves ?? {})
    .filter(([, v]) => typeof v === 'number' && Number.isFinite(v) && v >= 0)
    .map(([k, v]) => [k, Math.round(v)] as const)
    .sort(([a], [b]) => a.localeCompare(b));

  const techs = Array.isArray(estate.researchedTechs)
    ? Array.from(new Set(estate.researchedTechs.map((t) => String(t)))).sort()
    : [];

  const canonicalEntities = (Array.isArray(estate.entities) ? estate.entities : [])
    .filter((e) => e && typeof e.id === 'string' && typeof e.moduleId === 'string')
    .map((e) => {
      const norm = normalizeEntityForSave(e);
      const isFarm = norm.entityType === 'building' && norm.moduleId === 'farm';
      return {
        id: norm.id,
        moduleId: norm.moduleId,
        entityType: norm.entityType,
        ownerUid: norm.ownerUid,
        faction: norm.faction,
        x: norm.x,
        y: norm.y,
        hp: norm.hp,
        maxHp: norm.maxHp,
        level: norm.level,
        completed: norm.completed,
        buildProgress: norm.buildProgress,
        farmFoodMax:
          isFarm && typeof norm.farmFoodMax === 'number' ? norm.farmFoodMax : null,
        farmFoodRemaining:
          isFarm && typeof norm.farmFoodRemaining === 'number'
            ? norm.farmFoodRemaining
            : null,
        farmDepleted: isFarm ? Boolean(norm.farmDepleted) : false,
        trainingQueue: norm.trainingQueue.map((q) => ({
          unitModuleId: q.unitModuleId,
          gender: q.gender ?? null,
          remainingSec: q.remainingSec,
          totalSec: q.totalSec,
        })),
        perm: Boolean(norm.isPermanentEditorElement),
      };
    })
    .sort((a, b) => a.id.localeCompare(b.id));

  return JSON.stringify({
    v: proofMeta.v,
    nonceTick: Math.round(proofMeta.nonceTick),
    issuedAtMs: Math.round(proofMeta.issuedAtMs),
    saveSeq: Math.round(proofMeta.saveSeq),
    sectorId: estate.sectorId,
    regionId: estate.regionId,
    ownerUid: estate.ownerUid,
    mapSeed: Math.round(Number(estate.mapSeed || 1011)),
    mapWidth: Math.round(Number(estate.mapWidth || 128)),
    mapHeight: Math.round(Number(estate.mapHeight || 128)),
    spawnX: round2(estate.spawnX, 0),
    spawnY: round2(estate.spawnY, 0),
    resources: orderedResources,
    researchedTechs: techs,
    terrainOverrides: terrainEntries,
    tileReserves: reserveEntries,
    entities: canonicalEntities,
  });
}

function computeHmacHex(canonicalPayload: string): string {
  return crypto
    .createHmac('sha256', RUNTIME_SIGNING_SECRET)
    .update(canonicalPayload)
    .digest('hex');
}

export function buildSignedSavedEstateFromSnapshot(
  snapshot: WorldSnapshot,
  ownerUid: string,
  ownerName: string,
  saveSeq: number,
): SavedEstateSnapshot {
  const ownerPlayer = snapshot.players[ownerUid];
  const sectorId = snapshot.sectorId || DEFAULT_SECTOR_ID;
  const secDef = getSectorById(sectorId);
  const ctx = resolveHierarchyContextForSector(sectorId);

  const entities = Object.values(snapshot.entities)
    .filter(
      (ent) =>
        (ent.ownerUid === ownerUid ||
          ent.ownerUid === 'neutral' ||
          (ent.isPermanentEditorElement && ent.faction !== 'enemy')) &&
        !(ent.isPermanentEditorElement && ent.faction === 'enemy'),
    )
    .map((ent) => normalizeEntityForSave(ent));

  const cleanOverrides: Record<string, TerrainType> = {};
  for (const [k, v] of Object.entries(snapshot.terrainOverrides ?? {})) {
    cleanOverrides[k] = v;
  }

  const cleanReserves: Record<string, number> = {};
  for (const [k, v] of Object.entries(snapshot.tileReserves ?? {})) {
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0) {
      cleanReserves[k] = Math.round(v);
    }
  }

  const now = Date.now();
  const baseEstate: SavedEstateSnapshot = {
    sectorId,
    regionId: snapshot.regionId ?? ctx.region.id,
    sectorName: secDef?.name ?? `${ctx.village.name} · ნაკვეთი #${ctx.slotIndex + 1}`,
    ownerUid,
    ownerName: (ownerPlayer?.displayName || ownerName || 'ფეოდალი').slice(0, 80),
    kingdomName: ownerPlayer?.kingdomName,
    allianceId: ownerPlayer?.allianceId ?? null,
    allianceName: ownerPlayer?.allianceName ?? null,
    allianceKingdomName: ownerPlayer?.allianceKingdomName ?? null,
    houseColor: ownerPlayer?.color ?? '#3B82F6',
    mapSeed: Math.round(snapshot.mapSeed ?? snapshot.parameters.mapGeneration?.seed ?? 1011),
    mapWidth: Math.round(snapshot.mapWidth),
    mapHeight: Math.round(snapshot.mapHeight),
    terrainOverrides: cleanOverrides,
    tileReserves: cleanReserves,
    bridges: Array.isArray(snapshot.bridges) ? snapshot.bridges.map((b) => ({ ...b })) : [],
    resources: normalizeResourcesForSave(ownerPlayer?.resources),
    researchedTechs: Array.isArray(ownerPlayer?.researchedTechs)
      ? Array.from(new Set(ownerPlayer.researchedTechs)).sort()
      : [],
    spawnX: round2(ownerPlayer?.spawnX ?? Math.floor(snapshot.mapWidth / 2), 0),
    spawnY: round2(ownerPlayer?.spawnY ?? Math.floor(snapshot.mapHeight / 2), 0),
    entities,
    savedAtMs: now,
  };

  const proofMeta = {
    v: 1 as const,
    nonceTick: Math.max(0, Math.round(snapshot.tick)),
    issuedAtMs: now,
    saveSeq: Math.max(1, Math.round(saveSeq)),
  };
  const canonical = canonicalizeEstatePayloadForHmac(baseEstate, proofMeta);
  const sig = computeHmacHex(canonical);

  return {
    ...baseEstate,
    proof: {
      ...proofMeta,
      sig,
    },
  };
}

export type EstateVerificationResult =
  | { ok: true }
  | {
      ok: false;
      reason:
        | 'invalid_payload'
        | 'identity_mismatch'
        | 'missing_proof'
        | 'bad_signature'
        | 'rollback';
      message: string;
    };

export function verifySignedEstateSnapshot(
  saved: SavedEstateSnapshot | null | undefined,
  opts: {
    expectedSectorId: string;
    expectedOwnerUid?: string;
    minSaveSeq?: number;
  },
): EstateVerificationResult {
  if (!saved || typeof saved !== 'object') {
    return {
      ok: false,
      reason: 'invalid_payload',
      message: 'შენახული სამფლობელოს ფორმატი არასწორია.',
    };
  }
  if (!isValidSectorId(saved.sectorId) || saved.sectorId !== opts.expectedSectorId) {
    return {
      ok: false,
      reason: 'identity_mismatch',
      message: 'სამფლობელოს სექტორის იდენტიფიკატორი არ ემთხვევა.',
    };
  }
  if (!saved.ownerUid || (opts.expectedOwnerUid && saved.ownerUid !== opts.expectedOwnerUid)) {
    return {
      ok: false,
      reason: 'identity_mismatch',
      message: 'სამფლობელოს მფლობელი არ ემთხვევა ავტორიზებულ მოთამაშეს.',
    };
  }

  const proof = saved.proof;
  if (
    !proof ||
    typeof proof !== 'object' ||
    proof.v !== 1 ||
    typeof proof.sig !== 'string' ||
    !/^[0-9a-f]{64}$/i.test(proof.sig) ||
    !Number.isFinite(proof.nonceTick) ||
    !Number.isFinite(proof.issuedAtMs) ||
    !Number.isFinite(proof.saveSeq)
  ) {
    return {
      ok: false,
      reason: 'missing_proof',
      message: 'შენახული სამფლობელოს სერვერული ხელმოწერა ვერ მოიძებნა — დაიწყო ახალი დაცული სესია.',
    };
  }

  const canonical = canonicalizeEstatePayloadForHmac(saved, {
    v: 1,
    nonceTick: proof.nonceTick,
    issuedAtMs: proof.issuedAtMs,
    saveSeq: proof.saveSeq,
  });
  const expectedSig = computeHmacHex(canonical);
  const actualBuf = Buffer.from(proof.sig.toLowerCase(), 'hex');
  const expectedBuf = Buffer.from(expectedSig, 'hex');

  if (actualBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(actualBuf, expectedBuf)) {
    return {
      ok: false,
      reason: 'bad_signature',
      message: 'სამფლობელოს შენახვის ციფრული ხელმოწერა არ ემთხვევა — შეცვლილი მონაცემი დაიბლოკა.',
    };
  }

  if (
    opts.minSaveSeq !== undefined &&
    Math.round(proof.saveSeq) < Math.round(opts.minSaveSeq)
  ) {
    return {
      ok: false,
      reason: 'rollback',
      message: 'ძველი შენახვის დაბრუნების მცდელობა (rollback) დაიბლოკა.',
    };
  }

  return { ok: true };
}

const DEFAULT_EXPEDITION_CAPS: Record<string, number> = {
  swordsman: 6,
  archer: 4,
  cavalry: 3,
};

export function resolveAuthoritativeRaidForce(opts: {
  requestedForce?: Array<{ moduleId: string; count: number }>;
  homeMilitaryCounts: Record<string, number>;
  parameters: GameParameters;
}): Array<{ moduleId: string; count: number }> {
  const { requestedForce, homeMilitaryCounts, parameters } = opts;

  const fallbackForce: Array<{ moduleId: string; count: number }> = [
    { moduleId: 'swordsman', count: 6 },
    { moduleId: 'archer', count: 4 },
    { moduleId: 'cavalry', count: 3 },
  ];

  const sourceList =
    Array.isArray(requestedForce) && requestedForce.length > 0
      ? requestedForce
      : fallbackForce;

  const resolved: Array<{ moduleId: string; count: number }> = [];
  const usedModules = new Set<string>();
  let totalTroops = 0;
  const maxTotalRaidTroops = 25;

  for (const item of sourceList) {
    if (!item || typeof item.moduleId !== 'string' || usedModules.has(item.moduleId)) {
      continue;
    }
    const uParam = parameters.units[item.moduleId];
    if (!uParam || uParam.branch === 'civilian') continue;

    const homeCount = Math.max(0, Math.floor(homeMilitaryCounts[item.moduleId] ?? 0));
    const baselineCap = DEFAULT_EXPEDITION_CAPS[item.moduleId] ?? 0;
    const allowedMax = Math.max(baselineCap, homeCount);
    if (allowedMax <= 0) continue;

    const requestedCount = Math.max(0, Math.floor(Number(item.count ?? 0) || 0));
    const clamped = Math.min(allowedMax, requestedCount, maxTotalRaidTroops - totalTroops);
    if (clamped <= 0) continue;

    usedModules.add(item.moduleId);
    resolved.push({ moduleId: item.moduleId, count: clamped });
    totalTroops += clamped;
    if (totalTroops >= maxTotalRaidTroops) break;
  }

  return resolved.length > 0 ? resolved : fallbackForce;
}

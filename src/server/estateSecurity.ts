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
const PROJECT_FALLBACK_SECRET = crypto
  .createHmac('sha256', 'feodalebi_samefo_estate_hmac_v1')
  .update(
    `${firebaseConfig.projectId || 'samefo'}|${firebaseConfig.appId || 'app'}|${firebaseConfig.apiKey || 'key'}`,
  )
  .digest('hex');
const RUNTIME_SIGNING_SECRET =
  ENV_SIGNING_SECRET.length >= 16 ? ENV_SIGNING_SECRET : PROJECT_FALLBACK_SECRET;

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
  const isBuilding = ent.entityType === 'building';
  const isUnit = ent.entityType === 'unit';
  const isFarm = isBuilding && ent.moduleId === 'farm';

  const validCarriedRes =
    typeof ent.carriedResource === 'string' &&
    (RESOURCE_IDS as readonly string[]).includes(ent.carriedResource)
      ? ent.carriedResource
      : null;
  const carriedAmount =
    validCarriedRes && typeof ent.carriedAmount === 'number' && Number.isFinite(ent.carriedAmount)
      ? Math.max(0, round2(ent.carriedAmount, 0))
      : 0;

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
    // Building active timers & rally point
    ...(isBuilding &&
    ent.upgrading &&
    Number.isFinite(ent.upgrading.targetLevel) &&
    Number.isFinite(ent.upgrading.remainingSec)
      ? {
          upgrading: {
            targetLevel: Math.max(2, Math.round(ent.upgrading.targetLevel)),
            remainingSec: Math.max(0, round2(ent.upgrading.remainingSec, 0)),
            totalSec: Math.max(0.5, round2(ent.upgrading.totalSec, 1)),
          },
        }
      : {}),
    ...(isBuilding &&
    ent.researching &&
    typeof ent.researching.techId === 'string' &&
    ent.researching.techId.length > 0
      ? {
          researching: {
            techId: ent.researching.techId,
            remainingSec: Math.max(0, round2(ent.researching.remainingSec, 0)),
            totalSec: Math.max(0.5, round2(ent.researching.totalSec, 1)),
          },
        }
      : {}),
    ...(isFarm && typeof ent.farmFoodMax === 'number'
      ? { farmFoodMax: Math.max(0, Math.round(ent.farmFoodMax)) }
      : {}),
    ...(isFarm && typeof ent.farmFoodRemaining === 'number'
      ? { farmFoodRemaining: Math.max(0, Math.round(ent.farmFoodRemaining)) }
      : {}),
    ...(isFarm && ent.farmDepleted !== undefined
      ? { farmDepleted: Boolean(ent.farmDepleted) }
      : {}),
    ...(isFarm && ent.reseeding && Number.isFinite(ent.reseeding.remainingSec)
      ? {
          reseeding: {
            remainingSec: Math.max(0, round2(ent.reseeding.remainingSec, 0)),
            totalSec: Math.max(0.5, round2(ent.reseeding.totalSec, 1)),
          },
        }
      : {}),
    ...(isFarm &&
    ent.sowing &&
    typeof ent.sowing.workerId === 'string' &&
    ent.sowing.workerId.length > 0
      ? {
          sowing: {
            workerId: ent.sowing.workerId,
            remainingSec: Math.max(0, round2(ent.sowing.remainingSec, 0)),
            totalSec: Math.max(0.5, round2(ent.sowing.totalSec, 1)),
          },
        }
      : {}),
    ...(isBuilding &&
    ent.rallyPoint &&
    Number.isFinite(ent.rallyPoint.x) &&
    Number.isFinite(ent.rallyPoint.y)
      ? {
          rallyPoint: {
            x: round2(ent.rallyPoint.x, 0),
            y: round2(ent.rallyPoint.y, 0),
            ...(typeof ent.rallyPoint.farmEntityId === 'string' &&
            ent.rallyPoint.farmEntityId.length > 0
              ? { farmEntityId: ent.rallyPoint.farmEntityId }
              : {}),
          },
        }
      : {}),
    // Unit combat stance, movement, patrol, worker tasks & cargo
    ...(isUnit && ent.stance ? { stance: ent.stance } : {}),
    ...(isUnit &&
    ent.stanceAnchor &&
    Number.isFinite(ent.stanceAnchor.x) &&
    Number.isFinite(ent.stanceAnchor.y)
      ? {
          stanceAnchor: {
            x: round2(ent.stanceAnchor.x, 0),
            y: round2(ent.stanceAnchor.y, 0),
          },
        }
      : {}),
    ...(isUnit &&
    typeof ent.targetX === 'number' &&
    Number.isFinite(ent.targetX) &&
    typeof ent.targetY === 'number' &&
    Number.isFinite(ent.targetY)
      ? {
          targetX: round2(ent.targetX, 0),
          targetY: round2(ent.targetY, 0),
        }
      : {}),
    ...(isUnit &&
    ent.patrolRoute &&
    Number.isFinite(ent.patrolRoute.fromX) &&
    Number.isFinite(ent.patrolRoute.fromY) &&
    Number.isFinite(ent.patrolRoute.toX) &&
    Number.isFinite(ent.patrolRoute.toY)
      ? {
          patrolRoute: {
            fromX: round2(ent.patrolRoute.fromX, 0),
            fromY: round2(ent.patrolRoute.fromY, 0),
            toX: round2(ent.patrolRoute.toX, 0),
            toY: round2(ent.patrolRoute.toY, 0),
            headingToStart: Boolean(ent.patrolRoute.headingToStart),
          },
        }
      : {}),
    ...(isUnit && typeof ent.buildTargetId === 'string' && ent.buildTargetId.length > 0
      ? { buildTargetId: ent.buildTargetId }
      : {}),
    ...(isUnit && typeof ent.buildBridgeTargetId === 'string' && ent.buildBridgeTargetId.length > 0
      ? { buildBridgeTargetId: ent.buildBridgeTargetId }
      : {}),
    ...(isUnit && typeof ent.repairTargetId === 'string' && ent.repairTargetId.length > 0
      ? { repairTargetId: ent.repairTargetId }
      : {}),
    ...(isUnit &&
    ent.gatherTile &&
    Number.isFinite(ent.gatherTile.x) &&
    Number.isFinite(ent.gatherTile.y)
      ? {
          gatherTile: {
            x: Math.round(ent.gatherTile.x),
            y: Math.round(ent.gatherTile.y),
          },
        }
      : {}),
    ...(isUnit && typeof ent.gatherFarmId === 'string' && ent.gatherFarmId.length > 0
      ? { gatherFarmId: ent.gatherFarmId }
      : {}),
    ...(isUnit && typeof ent.sowFarmTargetId === 'string' && ent.sowFarmTargetId.length > 0
      ? {
          sowFarmTargetId: ent.sowFarmTargetId,
          sowTimer: Math.max(0, round2(ent.sowTimer, 0)),
          sowWoodPaid: Boolean(ent.sowWoodPaid),
        }
      : {}),
    ...(isUnit && ent.isWaitingForFarm
      ? {
          isWaitingForFarm: true,
          farmRetryTimer: Math.max(0, round2(ent.farmRetryTimer, 0)),
        }
      : {}),
    ...(isUnit && validCarriedRes && carriedAmount > 0
      ? {
          carriedResource: validCarriedRes,
          carriedAmount,
        }
      : {}),
    ...(isUnit && typeof ent.dropoffTargetId === 'string' && ent.dropoffTargetId.length > 0
      ? { dropoffTargetId: ent.dropoffTargetId }
      : {}),
    ...(isUnit &&
    typeof ent.dropoffInsideBuildingId === 'string' &&
    ent.dropoffInsideBuildingId.length > 0
      ? {
          dropoffInsideBuildingId: ent.dropoffInsideBuildingId,
          dropoffTimer: Math.max(0, round2(ent.dropoffTimer, 0)),
        }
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
    roadBuilds: Array.isArray(snapshot.roadBuilds)
      ? snapshot.roadBuilds.map((rb) => ({ ...rb }))
      : [],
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
    allowRollbackRecovery?: boolean;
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

  const proofMeta = {
    v: 1 as const,
    nonceTick: proof.nonceTick,
    issuedAtMs: proof.issuedAtMs,
    saveSeq: proof.saveSeq,
  };
  const actualBuf = Buffer.from(proof.sig.toLowerCase(), 'hex');

  const matchesHmac = (candidateEstate: SavedEstateSnapshot): boolean => {
    const canonical = canonicalizeEstatePayloadForHmac(candidateEstate, proofMeta);
    const expectedSig = computeHmacHex(canonical);
    const expectedBuf = Buffer.from(expectedSig, 'hex');
    return (
      actualBuf.length === expectedBuf.length &&
      crypto.timingSafeEqual(actualBuf, expectedBuf)
    );
  };

  let sigValid = matchesHmac(saved);

  // Backward compatibility if a legacy region alias was normalized after signing
  if (!sigValid) {
    const legacyRegionAliases: Record<string, string[]> = {
      shida_kartli: ['kartli'],
      samtskhe_javakheti: ['meskheti'],
      mtskheta_mtianeti: ['tusheti', 'khevsureti'],
    };
    const aliases = legacyRegionAliases[saved.regionId] ?? [];
    for (const alias of aliases) {
      if (matchesHmac({ ...saved, regionId: alias as SavedEstateSnapshot['regionId'] })) {
        sigValid = true;
        break;
      }
    }
  }

  if (!sigValid) {
    return {
      ok: false,
      reason: 'bad_signature',
      message: 'სამფლობელოს შენახვის ციფრული ხელმოწერა არ ემთხვევა — შეცვლილი მონაცემი დაიბლოკა.',
    };
  }

  if (
    !opts.allowRollbackRecovery &&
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

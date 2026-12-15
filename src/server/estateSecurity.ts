import crypto from 'node:crypto';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import firebaseConfig from '../../firebase-applet-config.json' with { type: 'json' };
import {
  RESOURCE_IDS,
  TERRAIN_TYPES,
  type EntityInstance,
  type EstateSaveProof,
  type GameParameters,
  type ResourceBundle,
  type SavedEstateSnapshot,
  type TerrainType,
  type UnitStatUpgradesMap,
  type WorldSnapshot,
} from '../core/types.ts';
import {
  DEFAULT_UNIT_UPGRADE_CONFIG,
  isUnitEligibleForStatUpgrades,
  normalizeGateOrientation,
} from '../core/parameters.ts';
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

const EXTRA_LEGACY_SECRETS = (process.env.ESTATE_LEGACY_SIGNING_SECRETS ?? '')
  .split(',')
  .map((s) => s.trim())
  .filter((s) => s.length >= 16);

const LEGACY_SIGNING_SECRETS = Array.from(
  new Set([PROJECT_FALLBACK_SECRET, ...EXTRA_LEGACY_SECRETS]),
).filter((secret) => secret !== RUNTIME_SIGNING_SECRET);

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

function normalizeUnitUpgradesForSave(
  raw: unknown,
  maxLevel = 20,
): UnitStatUpgradesMap {
  const out: UnitStatUpgradesMap = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [unitId, val] of Object.entries(raw as Record<string, unknown>)) {
    if (!unitId || typeof unitId !== 'string' || !val || typeof val !== 'object') continue;
    const obj = val as Record<string, unknown>;
    const attack = Math.max(
      0,
      Math.min(maxLevel, Math.floor(Number(obj.attack ?? 0) || 0)),
    );
    const defense = Math.max(
      0,
      Math.min(maxLevel, Math.floor(Number(obj.defense ?? 0) || 0)),
    );
    if (attack > 0 || defense > 0) {
      out[unitId] = { attack, defense };
    }
  }
  return out;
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

  const validGateOrientation = isBuilding
    ? normalizeGateOrientation(ent.orientation)
    : undefined;
  const gateLocked =
    isBuilding && ent.gateLocked !== undefined
      ? Boolean(ent.gateLocked)
      : undefined;
  const gateOpen =
    isBuilding && ent.gateOpen !== undefined
      ? gateLocked
        ? false
        : Boolean(ent.gateOpen)
      : undefined;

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
            ...(ent.researching.unitUpgrade &&
            typeof ent.researching.unitUpgrade.unitModuleId === 'string' &&
            (ent.researching.unitUpgrade.stat === 'attack' ||
              ent.researching.unitUpgrade.stat === 'defense') &&
            Number.isFinite(ent.researching.unitUpgrade.targetLevel)
              ? {
                  unitUpgrade: {
                    unitModuleId: ent.researching.unitUpgrade.unitModuleId,
                    stat: ent.researching.unitUpgrade.stat,
                    targetLevel: Math.max(
                      1,
                      Math.min(20, Math.round(ent.researching.unitUpgrade.targetLevel)),
                    ),
                  },
                }
              : {}),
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
    ...(validGateOrientation ? { orientation: validGateOrientation } : {}),
    ...(gateOpen !== undefined ? { gateOpen } : {}),
    ...(gateLocked !== undefined ? { gateLocked } : {}),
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
        ...(norm.orientation ? { orientation: norm.orientation } : {}),
        ...(norm.gateLocked ? { gateLocked: true } : {}),
      };
    })
    .sort((a, b) => a.id.localeCompare(b.id));

  const unitUpgradeEntries = Object.entries(normalizeUnitUpgradesForSave(estate.unitUpgrades))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([unitId, lvls]) => [unitId, lvls.attack, lvls.defense] as const);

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
    ...(unitUpgradeEntries.length > 0 ? { unitUpgrades: unitUpgradeEntries } : {}),
    terrainOverrides: terrainEntries,
    tileReserves: reserveEntries,
    entities: canonicalEntities,
  });
}

function computeHmacHex(canonicalPayload: string, secret = RUNTIME_SIGNING_SECRET): string {
  return crypto
    .createHmac('sha256', secret)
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
    ...(Object.keys(normalizeUnitUpgradesForSave(ownerPlayer?.unitUpgrades)).length > 0
      ? { unitUpgrades: normalizeUnitUpgradesForSave(ownerPlayer?.unitUpgrades) }
      : {}),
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
  | { ok: true; needsResign?: boolean; recoveredViaSanitization?: boolean }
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
      message: 'შენახული სამფლობელოს სერვერული ხელმოწერა ვერ მოიძებნა — საჭიროა განახლება.',
    };
  }

  const proofMeta = {
    v: 1 as const,
    nonceTick: proof.nonceTick,
    issuedAtMs: proof.issuedAtMs,
    saveSeq: proof.saveSeq,
  };
  const actualBuf = Buffer.from(proof.sig.toLowerCase(), 'hex');

  const matchesHmacWithSecret = (
    candidateEstate: SavedEstateSnapshot,
    secret: string,
  ): boolean => {
    const canonical = canonicalizeEstatePayloadForHmac(candidateEstate, proofMeta);
    const expectedSig = computeHmacHex(canonical, secret);
    const expectedBuf = Buffer.from(expectedSig, 'hex');
    return (
      actualBuf.length === expectedBuf.length &&
      crypto.timingSafeEqual(actualBuf, expectedBuf)
    );
  };

  const legacyRegionAliases: Record<string, string[]> = {
    shida_kartli: ['kartli'],
    samtskhe_javakheti: ['meskheti'],
    mtskheta_mtianeti: ['tusheti', 'khevsureti'],
  };

  const matchesAnyRegionVariant = (secret: string): boolean => {
    if (matchesHmacWithSecret(saved, secret)) return true;
    const aliases = legacyRegionAliases[saved.regionId] ?? [];
    for (const alias of aliases) {
      if (
        matchesHmacWithSecret(
          { ...saved, regionId: alias as SavedEstateSnapshot['regionId'] },
          secret,
        )
      ) {
        return true;
      }
    }
    return false;
  };

  let sigValid = matchesAnyRegionVariant(RUNTIME_SIGNING_SECRET);
  let usedLegacySecret = false;

  if (!sigValid && LEGACY_SIGNING_SECRETS.length > 0) {
    for (const legacySecret of LEGACY_SIGNING_SECRETS) {
      if (matchesAnyRegionVariant(legacySecret)) {
        sigValid = true;
        usedLegacySecret = true;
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

  return { ok: true, ...(usedLegacySecret ? { needsResign: true } : {}) };
}

const VALID_TERRAIN_SET = new Set<string>(TERRAIN_TYPES);
const MAX_RECOVERED_RESOURCE_PER_KIND = 500_000;
const MAX_RECOVERED_ENTITIES = 800;
const MAX_RECOVERED_TRAINING_QUEUE = 35;

export function sanitizeRecoveredOwnerEstate(
  saved: SavedEstateSnapshot,
  parameters: GameParameters,
  verifiedOwnerUid: string,
): SavedEstateSnapshot {
  const mapW = Math.max(24, Math.min(256, Math.round(parameters.general.mapWidth || saved.mapWidth || 128)));
  const mapH = Math.max(24, Math.min(256, Math.round(parameters.general.mapHeight || saved.mapHeight || 128)));
  const ctx = resolveHierarchyContextForSector(saved.sectorId);
  const secDef = getSectorById(saved.sectorId);

  const safeResources = normalizeResourcesForSave(saved.resources);
  for (const rId of RESOURCE_IDS) {
    safeResources[rId] = Math.min(MAX_RECOVERED_RESOURCE_PER_KIND, Math.max(0, safeResources[rId]));
  }

  const validTechSet = new Set(Object.keys(parameters.technologies ?? {}));
  const safeTechs = Array.isArray(saved.researchedTechs)
    ? Array.from(
        new Set(
          saved.researchedTechs
            .map((t) => String(t))
            .filter((t) => validTechSet.has(t)),
        ),
      ).sort()
    : [];

  const maxUpgradeLv =
    parameters.unitUpgradeConfig?.maxLevel ?? DEFAULT_UNIT_UPGRADE_CONFIG.maxLevel;
  const rawSafeUpgrades = normalizeUnitUpgradesForSave(saved.unitUpgrades, maxUpgradeLv);
  const safeUnitUpgrades: UnitStatUpgradesMap = {};
  for (const [unitId, lvls] of Object.entries(rawSafeUpgrades)) {
    const uParam = parameters.units[unitId];
    if (uParam && isUnitEligibleForStatUpgrades(uParam)) {
      safeUnitUpgrades[unitId] = lvls;
    }
  }

  const safeOverrides: Record<string, TerrainType> = {};
  if (saved.terrainOverrides && typeof saved.terrainOverrides === 'object') {
    let count = 0;
    for (const [k, v] of Object.entries(saved.terrainOverrides)) {
      if (count >= mapW * mapH) break;
      const parts = k.split(',');
      if (parts.length !== 2) continue;
      const gx = Number(parts[0]);
      const gy = Number(parts[1]);
      if (!Number.isInteger(gx) || !Number.isInteger(gy) || gx < 0 || gy < 0 || gx >= mapW || gy >= mapH) {
        continue;
      }
      if (typeof v === 'string' && VALID_TERRAIN_SET.has(v)) {
        safeOverrides[`${gx},${gy}`] = v as TerrainType;
        count += 1;
      }
    }
  }

  const safeReserves: Record<string, number> = {};
  if (saved.tileReserves && typeof saved.tileReserves === 'object') {
    let count = 0;
    for (const [k, v] of Object.entries(saved.tileReserves)) {
      if (count >= mapW * mapH) break;
      const parts = k.split(',');
      if (parts.length !== 2) continue;
      const gx = Number(parts[0]);
      const gy = Number(parts[1]);
      if (!Number.isInteger(gx) || !Number.isInteger(gy) || gx < 0 || gy < 0 || gx >= mapW || gy >= mapH) {
        continue;
      }
      const num = Number(v);
      if (Number.isFinite(num) && num >= 0) {
        safeReserves[`${gx},${gy}`] = Math.min(50_000, Math.round(num));
        count += 1;
      }
    }
  }

  const rawEntities: EntityInstance[] = Array.isArray(saved.entities)
    ? saved.entities
    : saved.entities && typeof saved.entities === 'object'
      ? (Object.values(saved.entities as Record<string, EntityInstance>) as EntityInstance[])
      : [];
  const seenEntIds = new Set<string>();
  const safeEntities: EntityInstance[] = [];

  for (const raw of rawEntities) {
    if (safeEntities.length >= MAX_RECOVERED_ENTITIES) break;
    if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !raw.id || typeof raw.moduleId !== 'string') {
      continue;
    }
    if (seenEntIds.has(raw.id)) continue;

    const isBuilding = raw.entityType === 'building';
    const isUnit = raw.entityType === 'unit';
    if (!isBuilding && !isUnit) continue;

    const bParam = isBuilding ? parameters.buildings[raw.moduleId] : undefined;
    const uParam = isUnit ? parameters.units[raw.moduleId] : undefined;
    if (!bParam && !uParam) continue;

    const isPerm = Boolean(raw.isPermanentEditorElement);
    if (isPerm && raw.faction === 'enemy') continue;

    // Only allow verified owner's entities, neutral world entities, or non-enemy permanent elements
    if (
      raw.ownerUid !== verifiedOwnerUid &&
      raw.ownerUid !== 'neutral' &&
      !(isPerm && raw.faction !== 'enemy')
    ) {
      continue;
    }
    const safeOwnerUid = raw.ownerUid;

    const level = Math.max(1, Math.min(10, Math.round(Number(raw.level ?? 1) || 1)));
    const baseMaxHp = bParam?.maxHp ?? uParam?.maxHp ?? 100;
    const generousCapMaxHp = Math.max(200, Math.round(baseMaxHp * (1 + (level - 1) * 0.6) * 4));
    const safeMaxHp = Math.max(1, Math.min(generousCapMaxHp, Math.round(Number(raw.maxHp ?? baseMaxHp) || baseMaxHp)));
    const safeHp = Math.max(1, Math.min(safeMaxHp, Math.round(Number(raw.hp ?? safeMaxHp) || safeMaxHp)));

    const normalized = normalizeEntityForSave({
      ...raw,
      ownerUid: safeOwnerUid,
      x: Math.max(0, Math.min(mapW - 1, Number(raw.x ?? 0) || 0)),
      y: Math.max(0, Math.min(mapH - 1, Number(raw.y ?? 0) || 0)),
      level,
      maxHp: safeMaxHp,
      hp: safeHp,
      ...(isBuilding && raw.moduleId === 'farm' && typeof raw.farmFoodMax === 'number'
        ? { farmFoodMax: Math.max(0, Math.min(50_000, Math.round(raw.farmFoodMax))) }
        : {}),
      ...(isBuilding && raw.moduleId === 'farm' && typeof raw.farmFoodRemaining === 'number'
        ? { farmFoodRemaining: Math.max(0, Math.min(50_000, Math.round(raw.farmFoodRemaining))) }
        : {}),
      orientation: bParam?.isGate
        ? normalizeGateOrientation(raw.orientation)
        : undefined,
      gateLocked:
        bParam?.isGate && raw.gateLocked !== undefined
          ? Boolean(raw.gateLocked)
          : undefined,
      gateOpen: bParam?.isGate
        ? raw.gateLocked
          ? false
          : raw.gateOpen !== undefined
            ? Boolean(raw.gateOpen)
            : false
        : undefined,
      ...(isUnit && typeof raw.carriedAmount === 'number'
        ? { carriedAmount: Math.max(0, Math.min(500, raw.carriedAmount)) }
        : {}),
      trainingQueue: Array.isArray(raw.trainingQueue)
        ? raw.trainingQueue
            .filter((q) => q && typeof q.unitModuleId === 'string' && Boolean(parameters.units[q.unitModuleId]))
            .slice(0, MAX_RECOVERED_TRAINING_QUEUE)
        : [],
    });
    seenEntIds.add(normalized.id);
    safeEntities.push(normalized);
  }

  const safeBridges = Array.isArray(saved.bridges)
    ? saved.bridges
        .filter(
          (b) =>
            b &&
            typeof b.id === 'string' &&
            Array.isArray(b.deckTiles) &&
            b.deckTiles.length > 0 &&
            b.deckTiles.length <= 200,
        )
        .slice(0, 64)
        .map((b) => ({
          ...b,
          ownerUid: b.isPreBuilt ? b.ownerUid : verifiedOwnerUid,
          widthTier: Math.max(1, Math.min(3, Math.round(Number(b.widthTier ?? 1) || 1))) as 1 | 2 | 3,
          material: b.material === 'stone' ? ('stone' as const) : ('wood' as const),
          buildProgress: b.completed ? 1 : Math.max(0, Math.min(1, round2(b.buildProgress, 0))),
          ...(b.widening &&
          typeof b.widening === 'object' &&
          Array.isArray(b.widening.deckTiles) &&
          b.widening.deckTiles.length > 0
            ? {
                widening: {
                  targetWidthTier: Math.max(
                    2,
                    Math.min(3, Math.round(Number(b.widening.targetWidthTier ?? 2) || 2)),
                  ) as 1 | 2 | 3,
                  buildProgress: Math.max(
                    0,
                    Math.min(0.999, round2(b.widening.buildProgress, 0)),
                  ),
                  deckTiles: b.widening.deckTiles.slice(0, 200),
                  portalTilesA: Array.isArray(b.widening.portalTilesA)
                    ? b.widening.portalTilesA.slice(0, 20)
                    : b.portalTilesA,
                  portalTilesB: Array.isArray(b.widening.portalTilesB)
                    ? b.widening.portalTilesB.slice(0, 20)
                    : b.portalTilesB,
                },
              }
            : {}),
        }))
    : [];

  const safeRoadBuilds = Array.isArray(saved.roadBuilds)
    ? saved.roadBuilds
        .filter(
          (rb) =>
            rb &&
            typeof rb.id === 'string' &&
            Number.isFinite(rb.gridX) &&
            Number.isFinite(rb.gridY) &&
            rb.gridX >= 0 &&
            rb.gridY >= 0 &&
            rb.gridX < mapW &&
            rb.gridY < mapH &&
            (rb.targetTerrain === 'road_dirt' ||
              rb.targetTerrain === 'road_cobble' ||
              rb.targetTerrain === 'road_royal'),
        )
        .slice(0, 400)
        .map((rb) => ({
          ...rb,
          ownerUid: verifiedOwnerUid,
          gridX: Math.round(rb.gridX),
          gridY: Math.round(rb.gridY),
          progress: Math.max(0, Math.min(0.999, round2(rb.progress, 0))),
        }))
    : [];

  const rawSeed = Math.round(Number(saved.mapSeed || 1011));
  const safeSeed = Number.isFinite(rawSeed) && rawSeed > 0 ? rawSeed : 1011;
  const fallbackSpawnX = Math.floor(mapW / 2);
  const fallbackSpawnY = Math.floor(mapH / 2);

  return {
    ...saved,
    sectorId: saved.sectorId,
    regionId: saved.regionId || ctx.region.id || secDef.regionId,
    sectorName: secDef?.name ?? saved.sectorName ?? `${ctx.village.name} · ნაკვეთი #${ctx.slotIndex + 1}`,
    ownerUid: verifiedOwnerUid,
    ownerName: String(saved.ownerName || 'ფეოდალი').slice(0, 80),
    mapSeed: safeSeed,
    mapWidth: mapW,
    mapHeight: mapH,
    spawnX: Math.max(1, Math.min(mapW - 2, round2(saved.spawnX, fallbackSpawnX))),
    spawnY: Math.max(1, Math.min(mapH - 2, round2(saved.spawnY, fallbackSpawnY))),
    resources: safeResources,
    researchedTechs: safeTechs,
    ...(Object.keys(safeUnitUpgrades).length > 0 ? { unitUpgrades: safeUnitUpgrades } : {}),
    terrainOverrides: safeOverrides,
    tileReserves: safeReserves,
    bridges: safeBridges,
    roadBuilds: safeRoadBuilds,
    entities: safeEntities,
    savedAtMs: Number.isFinite(saved.savedAtMs) && saved.savedAtMs > 0 ? saved.savedAtMs : Date.now(),
  };
}

export type OwnerVerificationOrRecoveryResult =
  | {
      ok: true;
      estate: SavedEstateSnapshot;
      needsResign: boolean;
      recoveredViaSanitization: boolean;
    }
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

export function verifyOrRecoverOwnerEstate(
  saved: SavedEstateSnapshot | null | undefined,
  opts: {
    expectedSectorId: string;
    expectedOwnerUid?: string;
    minSaveSeq?: number;
    allowRollbackRecovery?: boolean;
    allowOwnerSanitizedRecovery?: boolean;
    parameters?: GameParameters;
  },
): OwnerVerificationOrRecoveryResult {
  const check = verifySignedEstateSnapshot(saved, opts);
  if (check.ok && saved) {
    return {
      ok: true,
      estate: saved,
      needsResign: Boolean(check.needsResign),
      recoveredViaSanitization: false,
    };
  }

  if (
    !check.ok &&
    saved &&
    opts.allowOwnerSanitizedRecovery &&
    opts.expectedOwnerUid &&
    opts.parameters &&
    (check.reason === 'bad_signature' || check.reason === 'missing_proof') &&
    saved.sectorId === opts.expectedSectorId &&
    saved.ownerUid === opts.expectedOwnerUid
  ) {
    const sanitized = sanitizeRecoveredOwnerEstate(
      saved,
      opts.parameters,
      opts.expectedOwnerUid,
    );
    return {
      ok: true,
      estate: sanitized,
      needsResign: true,
      recoveredViaSanitization: true,
    };
  }

  return check as Extract<EstateVerificationResult, { ok: false }>;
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

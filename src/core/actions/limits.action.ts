import type {
  EntityCategory,
  EntityInstance,
  GameParameters,
  LimitCheckResult,
} from '../types.ts';
import { EntityRegistry } from '../registry/entityRegistry.ts';

export interface LimitCheckContext {
  ownerUid: string;
  moduleId: string;
  entityType: EntityCategory;
  allEntities: Record<string, EntityInstance>;
  params: GameParameters;
}

/**
 * Computes dynamic Cossacks-style population capacity from base cap + completed Houses & Village Halls.
 */
export function getEffectivePopulationCap(
  ownerUid: string,
  allEntities: Record<string, EntityInstance>,
  params: GameParameters,
): number {
  let bonus = 0;
  for (const ent of Object.values(allEntities)) {
    if (
      ent.ownerUid === ownerUid &&
      ent.entityType === 'building' &&
      ent.completed
    ) {
      const bParams = params.buildings[ent.moduleId];
      if (bParams && bParams.populationBonus > 0) {
        bonus += bParams.populationBonus * Math.max(1, ent.level || 1);
      }
    }
  }
  const baseCap = Math.max(1, params.general.basePopulationCap ?? 10);
  const hardMax = Math.max(baseCap, params.limits.maxTotalUnitsPerPlayer ?? 120);
  return Math.min(hardMax, baseCap + bonus);
}

/**
 * Counts current units + units currently queued for training.
 */
export function getUsedPopulationCount(
  ownerUid: string,
  allEntities: Record<string, EntityInstance>,
): number {
  let count = 0;
  for (const ent of Object.values(allEntities)) {
    if (ent.ownerUid !== ownerUid) continue;
    if (ent.entityType === 'unit' && !ent.isPermanentEditorElement) {
      count += 1;
    } else if (ent.entityType === 'building') {
      count += ent.trainingQueue.length;
    }
  }
  return count;
}

/**
 * Standalone callable dispatcher for Cossacks-style Building Unlocks & Max Entity Limits.
 * Reads every prerequisite and max limit strictly from GameParameters.
 */
export function checkLimitsAndUnlocks(ctx: LimitCheckContext): LimitCheckResult {
  const owned = Object.values(ctx.allEntities).filter(
    (e) => e.ownerUid === ctx.ownerUid,
  );
  const ownedBuildings = owned.filter((e) => e.entityType === 'building');
  const completedBuildingIds = new Set(
    ownedBuildings.filter((b) => b.completed).map((b) => b.moduleId),
  );
  const ownedUnits = owned.filter(
    (e) => e.entityType === 'unit' && !e.isPermanentEditorElement,
  );

  if (ctx.entityType === 'building') {
    const bMod = EntityRegistry.getBuilding(ctx.moduleId);
    const bParams = bMod?.getParams(ctx.params);
    const reqs = bParams?.requiresBuildings ?? [];
    const missingRequirements = reqs.filter((reqId) => !completedBuildingIds.has(reqId));

    const currentCount = ownedBuildings.filter(
      (b) => b.moduleId === ctx.moduleId,
    ).length;
    const maxCount =
      ctx.params.limits.maxBuildingCounts[ctx.moduleId] ??
      ctx.params.limits.maxTotalBuildingsPerPlayer;
    const totalCount = ownedBuildings.length;
    const maxTotalCount = ctx.params.limits.maxTotalBuildingsPerPlayer;

    if (missingRequirements.length > 0) {
      const names = missingRequirements
        .map((id) => ctx.params.buildings[id]?.shortName ?? id)
        .join(', ');
      return {
        allowed: false,
        reason: `ჯერ ასაშენებელია: ${names}`,
        missingRequirements,
        currentCount,
        maxCount,
        totalCount,
        maxTotalCount,
      };
    }

    if (currentCount >= maxCount) {
      return {
        allowed: false,
        reason: `ამ შენობის ლიმიტი ამოწურულია (${currentCount}/${maxCount})`,
        missingRequirements: [],
        currentCount,
        maxCount,
        totalCount,
        maxTotalCount,
      };
    }

    if (totalCount >= maxTotalCount) {
      return {
        allowed: false,
        reason: `შენობების საერთო ლიმიტი ამოწურულია (${totalCount}/${maxTotalCount})`,
        missingRequirements: [],
        currentCount,
        maxCount,
        totalCount,
        maxTotalCount,
      };
    }

    return {
      allowed: true,
      reason: null,
      missingRequirements: [],
      currentCount,
      maxCount,
      totalCount,
      maxTotalCount,
    };
  }

  // Unit limits (including units currently in training queues + dynamic House population cap)
  const queuedSameType = ownedBuildings.reduce(
    (sum, b) =>
      sum + b.trainingQueue.filter((q) => q.unitModuleId === ctx.moduleId).length,
    0,
  );
  const queuedTotal = ownedBuildings.reduce(
    (sum, b) => sum + b.trainingQueue.length,
    0,
  );

  const currentCount =
    ownedUnits.filter((u) => u.moduleId === ctx.moduleId).length + queuedSameType;
  const maxCount =
    ctx.params.limits.maxUnitCounts[ctx.moduleId] ??
    ctx.params.limits.maxTotalUnitsPerPlayer;
  const totalCount = ownedUnits.length + queuedTotal;
  const effectivePopCap = getEffectivePopulationCap(
    ctx.ownerUid,
    ctx.allEntities,
    ctx.params,
  );

  if (currentCount >= maxCount) {
    return {
      allowed: false,
      reason: `ამ იუნიტის ლიმიტი ამოწურულია (${currentCount}/${maxCount})`,
      missingRequirements: [],
      currentCount,
      maxCount,
      totalCount,
      maxTotalCount: effectivePopCap,
    };
  }

  if (totalCount >= effectivePopCap) {
    const hardMax = ctx.params.limits.maxTotalUnitsPerPlayer;
    const hint =
      effectivePopCap < hardMax ? ' — ააშენეთ სახლი (მოსახლეობის ლიმიტი)!' : '';
    return {
      allowed: false,
      reason: `მოსახლეობის ლიმიტი ამოწურულია (${totalCount}/${effectivePopCap})${hint}`,
      missingRequirements: [],
      currentCount,
      maxCount,
      totalCount,
      maxTotalCount: effectivePopCap,
    };
  }

  return {
    allowed: true,
    reason: null,
    missingRequirements: [],
    currentCount,
    maxCount,
    totalCount,
    maxTotalCount: effectivePopCap,
  };
}

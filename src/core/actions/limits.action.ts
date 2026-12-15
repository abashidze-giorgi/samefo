import type {
  EntityCategory,
  EntityInstance,
  GameParameters,
  LimitCheckResult,
} from '../types.ts';
import {
  checkPrerequisites,
  getBuildingLevelEffectTotal,
} from '../parameters.ts';
import { EntityRegistry } from '../registry/entityRegistry.ts';

export interface LimitCheckContext {
  ownerUid: string;
  moduleId: string;
  entityType: EntityCategory;
  allEntities: Record<string, EntityInstance>;
  params: GameParameters;
  researchedTechs?: string[];
  enforcePopCap?: boolean;
  includeTrainingQueue?: boolean;
}

/**
 * Computes dynamic Cossacks-style population capacity from base cap + completed Houses & Village Halls + level upgrade effects.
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
      if (!bParams) continue;
      const lvl = Math.max(1, ent.level || 1);
      if (Array.isArray(bParams.upgradeLevels)) {
        bonus += Math.max(0, bParams.populationBonus || 0);
        bonus += getBuildingLevelEffectTotal(
          bParams,
          lvl,
          'population_flat',
          params.modifiers,
        );
      } else if (bParams.populationBonus > 0) {
        bonus += bParams.populationBonus * lvl;
      }
    }
  }
  const baseCap = Math.max(1, params.general.basePopulationCap ?? 10);
  const hardMax = Math.max(baseCap, params.limits.maxTotalUnitsPerPlayer ?? 120);
  return Math.min(hardMax, baseCap + bonus);
}

/**
 * Counts only currently spawned units on the map (queued units do not reserve population until trained & spawned).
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
    }
  }
  return count;
}

/**
 * Standalone callable dispatcher for Cossacks-style Building Unlocks & Max Entity Limits.
 * Reads every prerequisite (buildings/levels & technologies) and max limit strictly from GameParameters.
 */
export function checkLimitsAndUnlocks(ctx: LimitCheckContext): LimitCheckResult {
  const owned = Object.values(ctx.allEntities).filter(
    (e) => e.ownerUid === ctx.ownerUid,
  );
  const ownedBuildings = owned.filter((e) => e.entityType === 'building');
  const ownedUnits = owned.filter(
    (e) => e.entityType === 'unit' && !e.isPermanentEditorElement,
  );

  if (ctx.entityType === 'building') {
    const bMod = EntityRegistry.getBuilding(ctx.moduleId);
    const bParams = bMod?.getParams(ctx.params);
    const prereq = checkPrerequisites({
      rules: bParams?.requirements,
      legacyRequiresBuildings: bParams?.requiresBuildings ?? [],
      ownerUid: ctx.ownerUid,
      allEntities: ctx.allEntities,
      researchedTechs: ctx.researchedTechs ?? [],
      params: ctx.params,
    });

    const currentCount = ownedBuildings.filter(
      (b) => b.moduleId === ctx.moduleId,
    ).length;
    const maxCount =
      ctx.params.limits.maxBuildingCounts[ctx.moduleId] ??
      ctx.params.limits.maxTotalBuildingsPerPlayer;
    const totalCount = ownedBuildings.length;
    const maxTotalCount = ctx.params.limits.maxTotalBuildingsPerPlayer;

    if (!prereq.ok) {
      return {
        allowed: false,
        reason: `საჭიროა: ${prereq.missingLabels.join(', ')}`,
        missingRequirements: prereq.missingLabels,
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

  // Unit limits: training queues do NOT consume population until the unit spawns onto the map
  const includeQueue = Boolean(ctx.includeTrainingQueue);
  const queuedSameType = includeQueue
    ? ownedBuildings.reduce(
        (sum, b) =>
          sum + b.trainingQueue.filter((q) => q.unitModuleId === ctx.moduleId).length,
        0,
      )
    : 0;
  const queuedTotal = includeQueue
    ? ownedBuildings.reduce((sum, b) => sum + b.trainingQueue.length, 0)
    : 0;

  const currentCount =
    ownedUnits.filter((u) => u.moduleId === ctx.moduleId).length + queuedSameType;
  const explicitUnitCap = ctx.params.limits.maxUnitCounts[ctx.moduleId];
  const maxCount = explicitUnitCap ?? ctx.params.limits.maxTotalUnitsPerPlayer;
  const totalCount = ownedUnits.length + queuedTotal;
  const effectivePopCap = getEffectivePopulationCap(
    ctx.ownerUid,
    ctx.allEntities,
    ctx.params,
  );

  // Only block queuing if an explicit finite per-unit cap is lower than total unit limit
  if (explicitUnitCap !== undefined && currentCount >= maxCount) {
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

  if (ctx.enforcePopCap && totalCount >= effectivePopCap) {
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

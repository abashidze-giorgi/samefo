import type {
  CalculationResult,
  GameParameters,
  ResourceId,
  TerrainType,
} from '../types.ts';
import { getBuildingLevelEffectTotal, getTechBonusTotal } from '../parameters.ts';
import { ActionPipeline, type CalculatorModule } from './actionPipeline.ts';

export interface GatherContext {
  source: 'terrain' | 'farm';
  terrain: TerrainType;
  hasSamamasakhliso: boolean;
  nearSamamasakhliso?: boolean;
  farmLevel?: number;
  researchedTechs?: string[];
  cycleSec?: number;
  params: GameParameters;
}

export interface GatherOutcome {
  resourceId: ResourceId | null;
  baseRatePerSec: number;
  ratePerSec: number;
  bonusPercent: number;
  amount: number;
  effectiveCycleSec: number;
}

export const gatherPipeline = new ActionPipeline<GatherContext, number>('gather');

function resolveGatherResourceId(ctx: GatherContext): ResourceId | null {
  if (ctx.source === 'farm') return 'food';
  const tRes = ctx.params.terrain[ctx.terrain]?.gatherResource ?? null;
  if (tRes === 'wood' || tRes === 'stone' || tRes === 'food') {
    return tRes;
  }
  return null;
}

export const baseSourceGatherCalculator: CalculatorModule<GatherContext, number> = {
  id: 'gather_source_base',
  label: 'რესურსის მოპოვების სიჩქარე (ერთ./წმ)',
  order: 10,
  compute: (ctx) => {
    const resId = resolveGatherResourceId(ctx);
    if (!resId) {
      return {
        value: 0,
        delta: 0,
        reason: 'გლეხი აქ ხელით არ მოიპოვებს (მადანი მოიპოვება მაღაროში)',
      };
    }

    const resParam = ctx.params.resources[resId];
    const baseRate = Math.max(0.1, Number(resParam?.gatherSpeedPerSec ?? 2));
    const sourceLabel =
      ctx.source === 'farm'
        ? ctx.params.buildings.farm?.shortName ?? 'ფერმა'
        : ctx.params.terrain[ctx.terrain]?.name ?? ctx.terrain;

    return {
      value: baseRate,
      delta: baseRate,
      reason: `${sourceLabel} → ${resParam?.name ?? resId} (${baseRate.toFixed(1)} ერთ./წმ)`,
    };
  },
};

export const villageHallGatherBonusCalculator: CalculatorModule<
  GatherContext,
  number
> = {
  id: 'gather_village_bonus',
  label: 'დარბაზის ორგანიზების ბონუსი',
  order: 20,
  compute: (ctx, current) => {
    if (!ctx.hasSamamasakhliso || current <= 0) {
      return { value: current, delta: 0, skipIfZero: true };
    }
    const pct = ctx.params.modifiers.gatherVillageBonusPercent;
    const extra = Number(((current * pct) / 100).toFixed(3));
    return {
      value: Number((current + extra).toFixed(3)),
      delta: extra,
      reason: `დარბაზი აშენებულია (+${pct}%)`,
      skipIfZero: true,
    };
  },
};

export const farmAdjacentHallGatherBonusCalculator: CalculatorModule<
  GatherContext,
  number
> = {
  id: 'gather_farm_adjacent_hall',
  label: 'ფერმის სიახლოვე დარბაზთან',
  order: 30,
  compute: (ctx, current) => {
    if (ctx.source !== 'farm' || !ctx.nearSamamasakhliso || current <= 0) {
      return { value: current, delta: 0, skipIfZero: true };
    }
    const pct = ctx.params.modifiers.farmAdjacentHallBonusPercent;
    const extra = Number(((current * pct) / 100).toFixed(3));
    return {
      value: Number((current + extra).toFixed(3)),
      delta: extra,
      reason: `ფერმა დარბაზთან ახლოს (+${pct}%)`,
      skipIfZero: true,
    };
  },
};

export const farmLevelUpgradeGatherBonusCalculator: CalculatorModule<
  GatherContext,
  number
> = {
  id: 'gather_farm_level_bonus',
  label: 'ფერმის დონის მოსავლიანობა',
  order: 35,
  compute: (ctx, current) => {
    if (ctx.source !== 'farm' || current <= 0) {
      return { value: current, delta: 0, skipIfZero: true };
    }
    const lvl = Math.max(1, ctx.farmLevel ?? 1);
    const pct = getBuildingLevelEffectTotal(
      ctx.params.buildings.farm,
      lvl,
      'production_percent',
      ctx.params.modifiers,
    );
    if (pct <= 0) {
      return { value: current, delta: 0, skipIfZero: true };
    }
    const extra = Number(((current * pct) / 100).toFixed(3));
    return {
      value: Number((current + extra).toFixed(3)),
      delta: extra,
      reason: `ფერმის დონე ${lvl} (+${pct}%)`,
      skipIfZero: true,
    };
  },
};

export const researchedGatherTechCalculator: CalculatorModule<
  GatherContext,
  number
> = {
  id: 'gather_tech_bonus',
  label: 'სამეურნეო გამოგონებები',
  order: 40,
  compute: (ctx, current) => {
    if (current <= 0 || !ctx.researchedTechs?.length) {
      return { value: current, delta: 0, skipIfZero: true };
    }
    let pct = getTechBonusTotal(
      ctx.researchedTechs,
      'gather_speed_percent',
      ctx.params,
    );
    const resId = resolveGatherResourceId(ctx);
    if (ctx.source === 'farm' || resId === 'food') {
      pct += getTechBonusTotal(
        ctx.researchedTechs,
        'farm_gather_percent',
        ctx.params,
      );
    }
    if (resId === 'stone') {
      pct += getTechBonusTotal(
        ctx.researchedTechs,
        'stone_gather_percent',
        ctx.params,
      );
    }
    if (pct <= 0) {
      return { value: current, delta: 0, skipIfZero: true };
    }
    const extra = Number(((current * pct) / 100).toFixed(3));
    return {
      value: Number((current + extra).toFixed(3)),
      delta: extra,
      reason: `გამოკვლეული ტექნოლოგიები (+${pct}%)`,
      skipIfZero: true,
    };
  },
};

export function registerGatherCalculators(): void {
  gatherPipeline.register(baseSourceGatherCalculator);
  gatherPipeline.register(villageHallGatherBonusCalculator);
  gatherPipeline.register(farmAdjacentHallGatherBonusCalculator);
  gatherPipeline.register(farmLevelUpgradeGatherBonusCalculator);
  gatherPipeline.register(researchedGatherTechCalculator);
}

/**
 * Standalone callable dispatcher for Worker Gathering speed & per-cycle yield.
 * Uses `params.resources[id].gatherSpeedPerSec` as the single source of truth
 * and scales `effectiveCycleSec = amount / ratePerSec` so every percentage bonus
 * (+10%, +20%, +25%, +35%, etc.) delivers its exact throughput without rounding loss.
 */
export function calculateGather(
  ctx: GatherContext,
): { outcome: GatherOutcome; details: CalculationResult<number> } {
  const details = gatherPipeline.execute(ctx, 0);
  const resourceId = resolveGatherResourceId(ctx);
  const baseRatePerSec = resourceId
    ? Math.max(0.1, Number(ctx.params.resources[resourceId]?.gatherSpeedPerSec ?? 2))
    : 0;
  const ratePerSec = Math.max(0, Number(details.value.toFixed(3)));
  const baseCycleSec = Math.max(
    0.4,
    ctx.cycleSec ?? ctx.params.units.worker?.gatherCycleSec ?? 3,
  );

  if (!resourceId || ratePerSec <= 0) {
    return {
      outcome: {
        resourceId,
        baseRatePerSec,
        ratePerSec: 0,
        bonusPercent: 0,
        amount: 0,
        effectiveCycleSec: baseCycleSec,
      },
      details,
    };
  }

  const amount = Math.max(1, Math.floor(baseRatePerSec * baseCycleSec));
  const effectiveCycleSec = Math.max(0.08, amount / ratePerSec);
  const bonusPercent =
    baseRatePerSec > 0
      ? Math.round(((ratePerSec - baseRatePerSec) / baseRatePerSec) * 100)
      : 0;

  return {
    outcome: {
      resourceId,
      baseRatePerSec,
      ratePerSec,
      bonusPercent,
      amount,
      effectiveCycleSec,
    },
    details,
  };
}

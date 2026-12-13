import {
  type CostCalculationResult,
  type EntityCategory,
  type GameParameters,
  RESOURCE_IDS,
  type ResourceBundle,
} from '../types.ts';
import { createEmptyResources } from '../parameters.ts';
import { EntityRegistry } from '../registry/entityRegistry.ts';
import { ActionPipeline, type CalculatorModule } from './actionPipeline.ts';

export interface CostContext {
  moduleId: string;
  entityType: EntityCategory;
  existingSameTypeCount: number;
  params: GameParameters;
}

export const costPipeline = new ActionPipeline<CostContext, ResourceBundle>('cost');

export const baseCostCalculator: CalculatorModule<CostContext, ResourceBundle> = {
  id: 'cost_base',
  label: 'საბაზისო ღირებულება',
  order: 10,
  compute: (ctx) => {
    const bundle = createEmptyResources();
    let totalSum = 0;
    if (ctx.entityType === 'building') {
      const bMod = EntityRegistry.getBuilding(ctx.moduleId);
      const raw = bMod?.getParams(ctx.params)?.cost;
      if (raw) {
        for (const id of RESOURCE_IDS) {
          bundle[id] = raw[id] ?? 0;
          totalSum += bundle[id];
        }
      }
    } else {
      const uMod = EntityRegistry.getUnit(ctx.moduleId);
      const raw = uMod?.getParams(ctx.params)?.cost;
      if (raw) {
        for (const id of RESOURCE_IDS) {
          bundle[id] = raw[id] ?? 0;
          totalSum += bundle[id];
        }
      }
    }
    return {
      value: bundle,
      delta: totalSum,
      reason: 'საბაზისო ფასი პარამეტრებიდან',
    };
  },
};

export const bulkBuildingScalingCostCalculator: CalculatorModule<
  CostContext,
  ResourceBundle
> = {
  id: 'cost_bulk_building_scaling',
  label: 'მრავალი შენობის მასშტაბირება',
  order: 20,
  compute: (ctx, current) => {
    const pctPerExtra = ctx.params.modifiers.bulkBuildingCostIncreasePercent;
    const bParams = EntityRegistry.getBuilding(ctx.moduleId)?.getParams(ctx.params);
    if (
      ctx.entityType !== 'building' ||
      bParams?.isFortification ||
      ctx.existingSameTypeCount <= 0 ||
      pctPerExtra <= 0
    ) {
      return { value: current, delta: 0, skipIfZero: true };
    }
    const totalPct = ctx.existingSameTypeCount * pctPerExtra;
    const next = { ...current };
    let addedTotal = 0;
    for (const id of RESOURCE_IDS) {
      if (next[id] > 0) {
        const extra = Math.round((next[id] * totalPct) / 100);
        next[id] += extra;
        addedTotal += extra;
      }
    }
    return {
      value: next,
      delta: addedTotal,
      reason: `უკვე აშენებულია ${ctx.existingSameTypeCount} (+${totalPct}%)`,
      skipIfZero: true,
    };
  },
};

export function registerCostCalculators(): void {
  costPipeline.register(baseCostCalculator);
  costPipeline.register(bulkBuildingScalingCostCalculator);
}

/**
 * Standalone callable dispatcher for Building/Unit Cost calculation.
 */
export function calculateCost(ctx: CostContext): CostCalculationResult {
  const res = costPipeline.execute(ctx, createEmptyResources());
  return {
    cost: res.value,
    steps: res.steps,
  };
}

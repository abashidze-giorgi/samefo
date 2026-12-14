import {
  type EntityInstance,
  type GameParameters,
  type ProductionCalculationResult,
  RESOURCE_IDS,
  type ResourceBundle,
  type TerrainType,
} from '../types.ts';
import {
  createEmptyResources,
  getBuildingLevelEffectTotal,
  getTechBonusTotal,
} from '../parameters.ts';
import { isOreDepositTerrain } from '../map/defaultTerrain.ts';
import { EntityRegistry } from '../registry/entityRegistry.ts';
import { ActionPipeline, type CalculatorModule } from './actionPipeline.ts';

export interface ProductionContext {
  building: EntityInstance;
  terrain: TerrainType;
  nearSamamasakhliso: boolean;
  researchedTechs?: string[];
  params: GameParameters;
}

export const productionPipeline = new ActionPipeline<
  ProductionContext,
  ResourceBundle
>('production');

export const baseProductionCalculator: CalculatorModule<
  ProductionContext,
  ResourceBundle
> = {
  id: 'production_base',
  label: 'რესურსების მოპოვების სიჩქარე (ციკლში)',
  order: 10,
  compute: (ctx) => {
    const bMod = EntityRegistry.getBuilding(ctx.building.moduleId);
    const bParams = bMod?.getParams(ctx.params);
    const bundle = createEmptyResources();
    let total = 0;

    if (bParams?.extractsResources && bParams.extractsResources.length > 0) {
      const cycleSec = Math.max(0.5, bParams.productionCycleSec || 1);
      const rateParts: string[] = [];
      for (const id of bParams.extractsResources) {
        const resParam = ctx.params.resources[id];
        const explicitPerCycle = Number(bParams.productionPerCycle?.[id] ?? 0);
        const speed =
          explicitPerCycle > 0
            ? explicitPerCycle / cycleSec
            : Math.max(0, Number(resParam?.gatherSpeedPerSec ?? 0));
        const amt = explicitPerCycle > 0 ? explicitPerCycle : Number((speed * cycleSec).toFixed(2));
        bundle[id] = amt;
        total += amt;
        if (speed > 0 && resParam) {
          rateParts.push(`${resParam.name} ${speed.toFixed(1)}/წმ`);
        }
      }
      return {
        value: bundle,
        delta: total,
        reason: `${rateParts.join(' · ')} × ${cycleSec} წმ`,
      };
    }

    const raw = bParams?.productionPerCycle;
    if (raw) {
      for (const id of RESOURCE_IDS) {
        bundle[id] = raw[id] ?? 0;
        total += bundle[id];
      }
    }
    return {
      value: bundle,
      delta: total,
      reason: 'შენობის საბაზისო გამომუშავება',
    };
  },
};

export const mineLevelUpgradeBonusCalculator: CalculatorModule<
  ProductionContext,
  ResourceBundle
> = {
  id: 'production_mine_level_bonus',
  label: 'შენობის დონის წარმოების ბონუსი',
  order: 15,
  compute: (ctx, current) => {
    const bParams = EntityRegistry.getBuilding(ctx.building.moduleId)?.getParams(
      ctx.params,
    );
    const lvl = Math.max(1, ctx.building.level || 1);
    const totalPct = getBuildingLevelEffectTotal(
      bParams,
      lvl,
      'production_percent',
      ctx.params.modifiers,
    );
    if (totalPct <= 0) {
      return { value: current, delta: 0, skipIfZero: true };
    }
    const next = { ...current };
    let added = 0;
    for (const id of RESOURCE_IDS) {
      if (next[id] > 0) {
        const extra = Number(((next[id] * totalPct) / 100).toFixed(2));
        next[id] = Number((next[id] + extra).toFixed(2));
        added += extra;
      }
    }
    return {
      value: next,
      delta: Number(added.toFixed(2)),
      reason: `შენობის დონე ${lvl} (+${totalPct}%)`,
      skipIfZero: true,
    };
  },
};

export const mineDepositBonusCalculator: CalculatorModule<
  ProductionContext,
  ResourceBundle
> = {
  id: 'production_mine_deposit_bonus',
  label: 'მადნის საბადოს ბონუსი',
  order: 20,
  compute: (ctx, current) => {
    const bParams = EntityRegistry.getBuilding(ctx.building.moduleId)?.getParams(
      ctx.params,
    );
    const isMine = Boolean(bParams?.extractsResources && bParams.extractsResources.length > 0);
    const onDeposit =
      bParams?.requiredTerrain
        ? ctx.terrain === bParams.requiredTerrain || isOreDepositTerrain(ctx.terrain)
        : isOreDepositTerrain(ctx.terrain);
    if (!isMine || !onDeposit) {
      return { value: current, delta: 0, skipIfZero: true };
    }
    const pct = ctx.params.modifiers.mineOnDepositBonusPercent;
    if (pct <= 0) {
      return { value: current, delta: 0, skipIfZero: true };
    }
    const next = { ...current };
    let added = 0;
    for (const id of RESOURCE_IDS) {
      if (next[id] > 0) {
        const extra = Number(((next[id] * pct) / 100).toFixed(2));
        next[id] = Number((next[id] + extra).toFixed(2));
        added += extra;
      }
    }
    return {
      value: next,
      delta: Number(added.toFixed(2)),
      reason: `მაღარო საბადოზე (+${pct}%)`,
      skipIfZero: true,
    };
  },
};

export const mineOutputTechCalculator: CalculatorModule<
  ProductionContext,
  ResourceBundle
> = {
  id: 'production_mine_tech_bonus',
  label: 'სამჭედლოს სამთო გამოგონება',
  order: 25,
  compute: (ctx, current) => {
    const bParams = EntityRegistry.getBuilding(ctx.building.moduleId)?.getParams(
      ctx.params,
    );
    const isMine = Boolean(bParams?.extractsResources && bParams.extractsResources.length > 0);
    if (!isMine || !ctx.researchedTechs?.length) {
      return { value: current, delta: 0, skipIfZero: true };
    }
    const pct = getTechBonusTotal(
      ctx.researchedTechs,
      'mine_output_percent',
      ctx.params,
    );
    if (pct <= 0) {
      return { value: current, delta: 0, skipIfZero: true };
    }
    const next = { ...current };
    let added = 0;
    for (const id of RESOURCE_IDS) {
      if (next[id] > 0) {
        const extra = Number(((next[id] * pct) / 100).toFixed(2));
        next[id] = Number((next[id] + extra).toFixed(2));
        added += extra;
      }
    }
    return {
      value: next,
      delta: Number(added.toFixed(2)),
      reason: `ღრმა შახტის გამაგრება (+${pct}%)`,
      skipIfZero: true,
    };
  },
};

export const farmHallAdjacencyBonusCalculator: CalculatorModule<
  ProductionContext,
  ResourceBundle
> = {
  id: 'production_farm_hall_bonus',
  label: 'დარბაზის სიახლოვის ბონუსი',
  order: 30,
  compute: (ctx, current) => {
    if (ctx.building.moduleId !== 'farm' || !ctx.nearSamamasakhliso) {
      return { value: current, delta: 0, skipIfZero: true };
    }
    const pct = ctx.params.modifiers.farmAdjacentHallBonusPercent;
    const next = { ...current };
    const extra = Number(((next.food * pct) / 100).toFixed(2));
    next.food = Number((next.food + extra).toFixed(2));
    return {
      value: next,
      delta: extra,
      reason: `ფერმა დარბაზთან ახლოს (+${pct}%)`,
      skipIfZero: true,
    };
  },
};

export function registerProductionCalculators(): void {
  productionPipeline.register(baseProductionCalculator);
  productionPipeline.register(mineLevelUpgradeBonusCalculator);
  productionPipeline.register(mineDepositBonusCalculator);
  productionPipeline.register(mineOutputTechCalculator);
  productionPipeline.register(farmHallAdjacencyBonusCalculator);
}

/**
 * Standalone callable dispatcher for Building Resource Production.
 */
export function calculateProduction(
  ctx: ProductionContext,
): ProductionCalculationResult {
  const res = productionPipeline.execute(ctx, createEmptyResources());
  return {
    production: res.value,
    steps: res.steps,
  };
}

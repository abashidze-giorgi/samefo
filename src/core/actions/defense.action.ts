import type {
  CalculationResult,
  EntityInstance,
  GameParameters,
  TerrainType,
  UnitStatUpgradesMap,
} from '../types.ts';
import {
  getBuildingLevelEffectTotal,
  getTechBonusTotal,
  getUnitStatUpgradeLevel,
  getUnitUpgradeConfig,
  getUnitUpgradeMultiplier,
  isUnitEligibleForStatUpgrades,
} from '../parameters.ts';
import { EntityRegistry } from '../registry/entityRegistry.ts';
import { ActionPipeline, type CalculatorModule } from './actionPipeline.ts';

export interface DefenseContext {
  entity: EntityInstance;
  terrain: TerrainType;
  researchedTechs?: string[];
  unitUpgrades?: UnitStatUpgradesMap;
  /** @deprecated Passive Smithy stacks disabled in v4; bonuses come from researched technologies. */
  smithyCount?: number;
  params: GameParameters;
}

export const defensePipeline = new ActionPipeline<DefenseContext, number>(
  'defense',
);

export const baseDefenseCalculator: CalculatorModule<DefenseContext, number> = {
  id: 'defense_base',
  label: 'საბაზისო დაცვა',
  order: 10,
  compute: (ctx) => {
    if (ctx.entity.entityType === 'building') {
      const bMod = EntityRegistry.getBuilding(ctx.entity.moduleId);
      const bParams = bMod?.getParams(ctx.params);
      const base = bParams?.baseDefense ?? 0;
      const lvlBonus = getBuildingLevelEffectTotal(
        bParams,
        ctx.entity.level || 1,
        'defense_flat',
        ctx.params.modifiers,
      );
      const total = base + lvlBonus;
      return {
        value: total,
        delta: total,
        reason:
          lvlBonus > 0
            ? `შენობის კედლები (+${lvlBonus} დონის ბონუსი)`
            : 'შენობის კედლები',
      };
    }
    const uMod = EntityRegistry.getUnit(ctx.entity.moduleId);
    const base = uMod?.getParams(ctx.params)?.baseDefense ?? 0;
    return { value: base, delta: base, reason: 'იუნიტის აბჯარი' };
  },
};

export const unitUpgradeDefenseBonusCalculator: CalculatorModule<
  DefenseContext,
  number
> = {
  id: 'defense_unit_upgrade_bonus',
  label: 'იუნიტის დაცვის განვითარება (Lv 1–12)',
  order: 18,
  compute: (ctx, current) => {
    if (ctx.entity.entityType !== 'unit' || current <= 0) {
      return { value: current, delta: 0, skipIfZero: true };
    }
    const uParams = EntityRegistry.getUnit(ctx.entity.moduleId)?.getParams(ctx.params);
    if (!isUnitEligibleForStatUpgrades(uParams)) {
      return { value: current, delta: 0, skipIfZero: true };
    }
    const cfg = getUnitUpgradeConfig(ctx.params);
    const level = getUnitStatUpgradeLevel(
      ctx.unitUpgrades,
      ctx.entity.moduleId,
      'defense',
      cfg.maxLevel,
    );
    if (level <= 0) {
      return { value: current, delta: 0, skipIfZero: true };
    }
    const mult = getUnitUpgradeMultiplier(level, cfg.bonusPerLevelPercent);
    const after = current * mult;
    return {
      value: after,
      delta: after - current,
      reason: `დაცვის განვითარება (Lv ${level}/${cfg.maxLevel}, ×${mult.toFixed(2)})`,
      skipIfZero: true,
    };
  },
};

export const researchedTechDefenseBonusCalculator: CalculatorModule<
  DefenseContext,
  number
> = {
  id: 'defense_tech_bonus',
  label: 'გამოგონებების დაცვის ბონუსი',
  order: 20,
  compute: (ctx, current) => {
    if (ctx.entity.entityType !== 'unit' || current <= 0) {
      return { value: current, delta: 0, skipIfZero: true };
    }
    const uParams = EntityRegistry.getUnit(ctx.entity.moduleId)?.getParams(ctx.params);
    if (uParams?.branch === 'artillery') {
      return { value: current, delta: 0, skipIfZero: true };
    }
    const pct = getTechBonusTotal(
      ctx.researchedTechs,
      'defense_percent',
      ctx.params,
    );
    if (pct <= 0) {
      return { value: current, delta: 0, skipIfZero: true };
    }
    const delta = (current * pct) / 100;
    return {
      value: current + delta,
      delta,
      reason: `გამოკვლეული აბჯარი (+${pct}%)`,
      skipIfZero: true,
    };
  },
};

export const terrainDefenseBonusCalculator: CalculatorModule<
  DefenseContext,
  number
> = {
  id: 'defense_terrain_bonus',
  label: 'რელიეფის დაცვითი ბონუსი',
  order: 30,
  compute: (ctx, current) => {
    const terrain = ctx.params.terrain[ctx.terrain];
    const pct = terrain?.defenseModifierPercent ?? 0;
    const delta = (current * pct) / 100;
    return {
      value: current + delta,
      delta,
      reason: `${terrain?.name ?? ctx.terrain} (${pct >= 0 ? '+' : ''}${pct}%)`,
      skipIfZero: true,
    };
  },
};

export function registerDefenseCalculators(): void {
  defensePipeline.register(baseDefenseCalculator);
  defensePipeline.register(unitUpgradeDefenseBonusCalculator);
  defensePipeline.register(researchedTechDefenseBonusCalculator);
  defensePipeline.register(terrainDefenseBonusCalculator);
}

/**
 * Standalone callable dispatcher for Defense calculation.
 */
export function calculateDefense(ctx: DefenseContext): CalculationResult<number> {
  return defensePipeline.execute(ctx, 0);
}

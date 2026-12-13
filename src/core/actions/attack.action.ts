import type {
  CalculationResult,
  EntityInstance,
  GameParameters,
  TerrainType,
} from '../types.ts';
import { getTechBonusTotal } from '../parameters.ts';
import { EntityRegistry } from '../registry/entityRegistry.ts';
import { ActionPipeline, type CalculatorModule } from './actionPipeline.ts';
import { calculateDefense } from './defense.action.ts';

export interface AttackContext {
  attacker: EntityInstance;
  defender?: EntityInstance;
  attackerTerrain: TerrainType;
  defenderTerrain?: TerrainType;
  attackerResearchedTechs?: string[];
  defenderResearchedTechs?: string[];
  /** @deprecated Passive Smithy stacks disabled in v4; bonuses come from researched technologies. */
  attackerSmithyCount?: number;
  /** @deprecated Passive Smithy stacks disabled in v4; bonuses come from researched technologies. */
  defenderSmithyCount?: number;
  params: GameParameters;
}

export const attackPipeline = new ActionPipeline<AttackContext, number>('attack');

export const baseAttackCalculator: CalculatorModule<AttackContext, number> = {
  id: 'attack_base',
  label: 'საბაზისო შეტევა',
  order: 10,
  compute: (ctx) => {
    const unitMod = EntityRegistry.getUnit(ctx.attacker.moduleId);
    const uParams = unitMod?.getParams(ctx.params);
    const base = uParams?.baseAttack ?? 0;
    return {
      value: base,
      delta: base,
      reason: `${uParams?.name ?? ctx.attacker.moduleId} — საბაზისო`,
    };
  },
};

export const researchedTechAttackBonusCalculator: CalculatorModule<
  AttackContext,
  number
> = {
  id: 'attack_tech_bonus',
  label: 'გამოგონებების შეტევის ბონუსი',
  order: 20,
  compute: (ctx, current) => {
    const techs = ctx.attackerResearchedTechs ?? [];
    if (techs.length === 0 || current <= 0) {
      return { value: current, delta: 0, skipIfZero: true };
    }
    const uParams = EntityRegistry.getUnit(ctx.attacker.moduleId)?.getParams(
      ctx.params,
    );
    let pct = getTechBonusTotal(techs, 'attack_percent', ctx.params);
    if (uParams?.branch === 'infantry') {
      pct += getTechBonusTotal(techs, 'infantry_attack_percent', ctx.params);
    } else if (uParams?.branch === 'ranged') {
      pct += getTechBonusTotal(techs, 'ranged_attack_percent', ctx.params);
    }
    if (pct <= 0) {
      return { value: current, delta: 0, skipIfZero: true };
    }
    const delta = (current * pct) / 100;
    return {
      value: current + delta,
      delta,
      reason: `გამოკვლეული იარაღი/ტაქტიკა (+${pct}%)`,
      skipIfZero: true,
    };
  },
};

export const terrainAttackBonusCalculator: CalculatorModule<AttackContext, number> = {
  id: 'attack_terrain_bonus',
  label: 'რელიეფის საბრძოლო უპირატესობა',
  order: 30,
  compute: (ctx, current) => {
    const terrain = ctx.params.terrain[ctx.attackerTerrain];
    const pct = terrain?.attackModifierPercent ?? 0;
    const delta = (current * pct) / 100;
    return {
      value: current + delta,
      delta,
      reason: `${terrain?.name ?? ctx.attackerTerrain} (${pct >= 0 ? '+' : ''}${pct}%)`,
      skipIfZero: true,
    };
  },
};

export const siegeBuildingMultiplierCalculator: CalculatorModule<
  AttackContext,
  number
> = {
  id: 'attack_siege_building_bonus',
  label: 'საალყო უპირატესობა ნაგებობებზე',
  order: 35,
  compute: (ctx, current) => {
    if (ctx.defender?.entityType !== 'building' || current <= 0) {
      return { value: current, delta: 0, skipIfZero: true };
    }
    const uParams = EntityRegistry.getUnit(ctx.attacker.moduleId)?.getParams(
      ctx.params,
    );
    const mult = Number(uParams?.buildingDamageMultiplier ?? 1);
    if (!Number.isFinite(mult) || mult <= 1) {
      return { value: current, delta: 0, skipIfZero: true };
    }
    const after = current * mult;
    return {
      value: after,
      delta: after - current,
      reason: `საალყო იერიში ნაგებობაზე (×${mult.toFixed(1)})`,
      skipIfZero: true,
    };
  },
};

export const defenseMitigationCalculator: CalculatorModule<AttackContext, number> = {
  id: 'attack_defense_mitigation',
  label: 'მტრის დაცვის შემცირება',
  order: 40,
  compute: (ctx, current) => {
    if (!ctx.defender) {
      return { value: current, delta: 0, skipIfZero: true };
    }
    const defRes = calculateDefense({
      entity: ctx.defender,
      terrain: ctx.defenderTerrain ?? 'plain',
      researchedTechs: ctx.defenderResearchedTechs ?? [],
      params: ctx.params,
    });
    const rawPct =
      defRes.value * ctx.params.modifiers.defenseMitigationPercentPerPoint;
    const cappedPct = Math.min(
      ctx.params.modifiers.maxDefenseMitigationPercent,
      Math.max(0, rawPct),
    );
    const reduction = (current * cappedPct) / 100;
    const after = Math.max(ctx.params.modifiers.minimumDamage, current - reduction);
    return {
      value: after,
      delta: after - current,
      reason: `დაცვა ${defRes.value.toFixed(1)} (-${cappedPct.toFixed(0)}%)`,
    };
  },
};

export function registerAttackCalculators(): void {
  attackPipeline.register(baseAttackCalculator);
  attackPipeline.register(researchedTechAttackBonusCalculator);
  attackPipeline.register(terrainAttackBonusCalculator);
  attackPipeline.register(siegeBuildingMultiplierCalculator);
  attackPipeline.register(defenseMitigationCalculator);
}

/**
 * Standalone callable dispatcher for Attack calculation.
 */
export function calculateAttack(ctx: AttackContext): CalculationResult<number> {
  return attackPipeline.execute(ctx, 0);
}

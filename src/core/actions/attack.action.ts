import type {
  CalculationResult,
  EntityInstance,
  GameParameters,
  TerrainType,
  UnitStatUpgradesMap,
} from '../types.ts';
import {
  getTechBonusTotal,
  getUnitStatUpgradeLevel,
  getUnitUpgradeConfig,
  getUnitUpgradeMultiplier,
  isUnitEligibleForStatUpgrades,
} from '../parameters.ts';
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
  attackerUnitUpgrades?: UnitStatUpgradesMap;
  defenderUnitUpgrades?: UnitStatUpgradesMap;
  attackerIsBankrupt?: boolean;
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

export const vsCavalryBonusCalculator: CalculatorModule<AttackContext, number> = {
  id: 'attack_vs_cavalry_bonus',
  label: 'კავალერიის წინააღმდეგ უპირატესობა',
  order: 15,
  compute: (ctx, current) => {
    if (!ctx.defender || ctx.defender.entityType !== 'unit' || current <= 0) {
      return { value: current, delta: 0, skipIfZero: true };
    }
    const attackerParams = EntityRegistry.getUnit(ctx.attacker.moduleId)?.getParams(ctx.params);
    const bonus = Number(attackerParams?.vsCavalryAttackAdd ?? 0);
    if (bonus <= 0) {
      return { value: current, delta: 0, skipIfZero: true };
    }
    const defenderParams = EntityRegistry.getUnit(ctx.defender.moduleId)?.getParams(ctx.params);
    const isDefenderCavalry =
      defenderParams?.branch === 'cavalry' || Boolean(defenderParams?.isMounted);
    if (!isDefenderCavalry) {
      return { value: current, delta: 0, skipIfZero: true };
    }
    return {
      value: current + bonus,
      delta: bonus,
      reason: `შუბის დარტყმა კავალერიაზე (+${bonus})`,
      skipIfZero: true,
    };
  },
};

export const unitUpgradeAttackBonusCalculator: CalculatorModule<
  AttackContext,
  number
> = {
  id: 'attack_unit_upgrade_bonus',
  label: 'იუნიტის შეტევის განვითარება (Lv 1–12)',
  order: 18,
  compute: (ctx, current) => {
    if (ctx.attacker.entityType !== 'unit' || current <= 0) {
      return { value: current, delta: 0, skipIfZero: true };
    }
    const uParams = EntityRegistry.getUnit(ctx.attacker.moduleId)?.getParams(ctx.params);
    if (!isUnitEligibleForStatUpgrades(uParams)) {
      return { value: current, delta: 0, skipIfZero: true };
    }
    const cfg = getUnitUpgradeConfig(ctx.params);
    const level = getUnitStatUpgradeLevel(
      ctx.attackerUnitUpgrades,
      ctx.attacker.moduleId,
      'attack',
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
      reason: `შეტევის განვითარება (Lv ${level}/${cfg.maxLevel}, ×${mult.toFixed(2)})`,
      skipIfZero: true,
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
    if (uParams?.branch === 'infantry' || uParams?.branch === 'cavalry') {
      pct += getTechBonusTotal(techs, 'melee_cavalry_attack_percent', ctx.params);
    }
    if (uParams?.branch === 'infantry') {
      pct += getTechBonusTotal(techs, 'infantry_attack_percent', ctx.params);
    } else if (uParams?.branch === 'ranged') {
      pct += getTechBonusTotal(techs, 'ranged_attack_percent', ctx.params);
    } else if (uParams?.branch === 'artillery') {
      pct += getTechBonusTotal(techs, 'artillery_attack_percent', ctx.params);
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
    const uParams = EntityRegistry.getUnit(ctx.attacker.moduleId)?.getParams(ctx.params);
    // Archers get explicit highGroundDamageMult (1.25x = +25%) on hills instead of standard terrain %
    if (
      ctx.attackerTerrain === 'hill' &&
      uParams?.highGroundDamageMult &&
      uParams.highGroundDamageMult > 1
    ) {
      const after = current * uParams.highGroundDamageMult;
      return {
        value: after,
        delta: after - current,
        reason: `მაღლობიდან სროლა (×${uParams.highGroundDamageMult.toFixed(2)})`,
        skipIfZero: true,
      };
    }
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

export const bankruptcyPenaltyCalculator: CalculatorModule<AttackContext, number> = {
  id: 'attack_bankruptcy_penalty',
  label: 'ხაზინის გაკოტრების პენალტი',
  order: 38,
  compute: (ctx, current) => {
    if (!ctx.attackerIsBankrupt || current <= 0) {
      return { value: current, delta: 0, skipIfZero: true };
    }
    const uParams = EntityRegistry.getUnit(ctx.attacker.moduleId)?.getParams(ctx.params);
    const hasGoldUpkeep = Number(uParams?.upkeepPerSec?.gold ?? 0) > 0;
    if (!hasGoldUpkeep) {
      return { value: current, delta: 0, skipIfZero: true };
    }
    const penalty = Math.max(0.1, Math.min(0.9, Number(ctx.params.modifiers.bankruptcyAttackPenalty ?? 0.5)));
    const after = current * (1 - penalty);
    return {
      value: after,
      delta: after - current,
      reason: `ოქროს დეფიციტი (-${Math.round(penalty * 100)}% შეტევა)`,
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
    const attackerParams = EntityRegistry.getUnit(ctx.attacker.moduleId)?.getParams(ctx.params);
    const defenderParams =
      ctx.defender.entityType === 'unit'
        ? EntityRegistry.getUnit(ctx.defender.moduleId)?.getParams(ctx.params)
        : undefined;
    const defRes = calculateDefense({
      entity: ctx.defender,
      terrain: ctx.defenderTerrain ?? 'plain',
      researchedTechs: ctx.defenderResearchedTechs ?? [],
      unitUpgrades: ctx.defenderUnitUpgrades,
      params: ctx.params,
    });
    let effectiveDef = defRes.value;
    // Heavy Shields tech: +5 ranged defense bonus for infantry vs ranged attackers
    if (
      attackerParams?.branch === 'ranged' &&
      defenderParams?.branch === 'infantry' &&
      ctx.defenderResearchedTechs?.length
    ) {
      effectiveDef += getTechBonusTotal(
        ctx.defenderResearchedTechs,
        'infantry_ranged_defense_flat',
        ctx.params,
      );
    }
    // Crossbowman armor piercing (e.g. 0.5 ignores 50% of defender armor)
    const pierce = Math.max(0, Math.min(0.95, Number(attackerParams?.armorPiercing ?? 0)));
    if (pierce > 0) {
      effectiveDef = effectiveDef * (1 - pierce);
    }

    const rawPct =
      effectiveDef * ctx.params.modifiers.defenseMitigationPercentPerPoint;
    const cappedPct = Math.min(
      ctx.params.modifiers.maxDefenseMitigationPercent,
      Math.max(0, rawPct),
    );
    const reduction = (current * cappedPct) / 100;
    const after = Math.max(ctx.params.modifiers.minimumDamage, current - reduction);
    return {
      value: after,
      delta: after - current,
      reason:
        pierce > 0
          ? `დაცვა ${effectiveDef.toFixed(1)} (გამჭოლი -${Math.round(pierce * 100)}%, -${cappedPct.toFixed(0)}%)`
          : `დაცვა ${effectiveDef.toFixed(1)} (-${cappedPct.toFixed(0)}%)`,
    };
  },
};

export function registerAttackCalculators(): void {
  attackPipeline.register(baseAttackCalculator);
  attackPipeline.register(vsCavalryBonusCalculator);
  attackPipeline.register(unitUpgradeAttackBonusCalculator);
  attackPipeline.register(researchedTechAttackBonusCalculator);
  attackPipeline.register(terrainAttackBonusCalculator);
  attackPipeline.register(siegeBuildingMultiplierCalculator);
  attackPipeline.register(bankruptcyPenaltyCalculator);
  attackPipeline.register(defenseMitigationCalculator);
}

/**
 * Standalone callable dispatcher for Attack calculation.
 */
export function calculateAttack(ctx: AttackContext): CalculationResult<number> {
  return attackPipeline.execute(ctx, 0);
}

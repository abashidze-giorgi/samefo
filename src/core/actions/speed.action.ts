import type {
  CalculationResult,
  EntityInstance,
  GameParameters,
  TerrainType,
} from '../types.ts';
import { getRoadBuildConfig, getTechBonusTotal } from '../parameters.ts';
import { isTerrainImpassable } from '../map/defaultTerrain.ts';
import { EntityRegistry } from '../registry/entityRegistry.ts';
import { ActionPipeline, type CalculatorModule } from './actionPipeline.ts';

export interface SpeedContext {
  unit: EntityInstance;
  terrain: TerrainType;
  researchedTechs?: string[];
  params: GameParameters;
}

export const speedPipeline = new ActionPipeline<SpeedContext, number>('speed');

export const baseSpeedCalculator: CalculatorModule<SpeedContext, number> = {
  id: 'speed_base',
  label: 'საბაზისო სიჩქარე',
  order: 10,
  compute: (ctx) => {
    const uMod = EntityRegistry.getUnit(ctx.unit.moduleId);
    const uParams = uMod?.getParams(ctx.params);
    const base = uParams?.baseSpeed ?? 0;
    return {
      value: base,
      delta: base,
      reason: `${uParams?.name ?? ctx.unit.moduleId} (უჯრა/წმ)`,
    };
  },
};

export const cavalrySpeedTechCalculator: CalculatorModule<
  SpeedContext,
  number
> = {
  id: 'speed_cavalry_tech',
  label: 'მხედრობის სისწრაფის გამოგონება',
  order: 15,
  compute: (ctx, current) => {
    const uParams = EntityRegistry.getUnit(ctx.unit.moduleId)?.getParams(
      ctx.params,
    );
    if ((uParams?.branch !== 'cavalry' && !uParams?.isMounted) || current <= 0) {
      return { value: current, delta: 0, skipIfZero: true };
    }
    const pct = getTechBonusTotal(
      ctx.researchedTechs,
      'cavalry_speed_percent',
      ctx.params,
    );
    if (pct <= 0) {
      return { value: current, delta: 0, skipIfZero: true };
    }
    const delta = (current * pct) / 100;
    return {
      value: current + delta,
      delta,
      reason: `უზანგები და ნალები (+${pct}%)`,
      skipIfZero: true,
    };
  },
};

export const terrainSpeedModifierCalculator: CalculatorModule<
  SpeedContext,
  number
> = {
  id: 'speed_terrain_modifier',
  label: 'რელიეფის გავლენა სიჩქარეზე',
  order: 20,
  compute: (ctx, current) => {
    const terrain = ctx.params.terrain[ctx.terrain];
    if (isTerrainImpassable(ctx.terrain, ctx.params)) {
      return {
        value: 0,
        delta: -current,
        reason: `${terrain?.name ?? ctx.terrain} (გაუვალი)`,
        skipIfZero: false,
      };
    }
    const pct =
      ctx.terrain === 'road_dirt' ||
      ctx.terrain === 'road_cobble' ||
      ctx.terrain === 'road_royal'
        ? (getRoadBuildConfig(ctx.params, ctx.terrain).speedBonusPercent ?? 0)
        : (terrain?.speedModifierPercent ?? 0);
    const delta = (current * pct) / 100;
    const next = Math.max(0.15, current + delta);
    return {
      value: next,
      delta: next - current,
      reason: `${terrain?.name ?? ctx.terrain} (${pct >= 0 ? '+' : ''}${pct}%)`,
      skipIfZero: true,
    };
  },
};

export function registerSpeedCalculators(): void {
  speedPipeline.register(baseSpeedCalculator);
  speedPipeline.register(cavalrySpeedTechCalculator);
  speedPipeline.register(terrainSpeedModifierCalculator);
}

/**
 * Standalone callable dispatcher for Movement Speed calculation.
 */
export function calculateSpeed(ctx: SpeedContext): CalculationResult<number> {
  return speedPipeline.execute(ctx, 0);
}

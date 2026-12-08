import type { CalculationResult, GameParameters } from '../types.ts';
import { getTechBonusTotal } from '../parameters.ts';
import { EntityRegistry } from '../registry/entityRegistry.ts';
import { ActionPipeline, type CalculatorModule } from './actionPipeline.ts';

export interface BuildContext {
  buildingModuleId: string;
  activeWorkersCount: number;
  researchedTechs?: string[];
  params: GameParameters;
}

export const buildDurationPipeline = new ActionPipeline<BuildContext, number>(
  'build',
);

export const baseBuildDurationCalculator: CalculatorModule<BuildContext, number> = {
  id: 'build_base_duration',
  label: 'საბაზისო მშენებლობის დრო',
  order: 10,
  compute: (ctx) => {
    const bMod = EntityRegistry.getBuilding(ctx.buildingModuleId);
    const baseSec = bMod?.getParams(ctx.params)?.buildTimeSec ?? 10;
    return {
      value: baseSec,
      delta: baseSec,
      reason: '1 გლეხის სტანდარტული დრო (წმ)',
    };
  },
};

export const multiWorkerBuildSpeedCalculator: CalculatorModule<
  BuildContext,
  number
> = {
  id: 'build_multi_worker_bonus',
  label: 'დამატებითი გლეხების აჩქარება',
  order: 20,
  compute: (ctx, current) => {
    const extraWorkers = Math.max(0, ctx.activeWorkersCount - 1);
    if (extraWorkers === 0) {
      return { value: current, delta: 0, skipIfZero: true };
    }
    const speedBoostPct =
      extraWorkers * ctx.params.modifiers.extraWorkerBuildSpeedPercent;
    const multiplier = 1 + speedBoostPct / 100;
    const effectiveDuration = Math.max(1.5, current / multiplier);
    return {
      value: effectiveDuration,
      delta: effectiveDuration - current,
      reason: `${ctx.activeWorkersCount} გლეხი (+${speedBoostPct}% ტემპი)`,
    };
  },
};

export const architectureBuildSpeedTechCalculator: CalculatorModule<
  BuildContext,
  number
> = {
  id: 'build_tech_speed_bonus',
  label: 'სამშენებლო ტექნოლოგია',
  order: 30,
  compute: (ctx, current) => {
    const pct = getTechBonusTotal(
      ctx.researchedTechs,
      'build_speed_percent',
      ctx.params,
    );
    if (pct <= 0) {
      return { value: current, delta: 0, skipIfZero: true };
    }
    const next = Math.max(1.2, current / (1 + pct / 100));
    return {
      value: next,
      delta: next - current,
      reason: `ხუროთმოძღვრება (+${pct}% სისწრაფე)`,
      skipIfZero: true,
    };
  },
};

export function registerBuildCalculators(): void {
  buildDurationPipeline.register(baseBuildDurationCalculator);
  buildDurationPipeline.register(multiWorkerBuildSpeedCalculator);
  buildDurationPipeline.register(architectureBuildSpeedTechCalculator);
}

/**
 * Standalone callable dispatcher for Building Construction Duration (seconds).
 */
export function calculateBuildDuration(
  ctx: BuildContext,
): CalculationResult<number> {
  return buildDurationPipeline.execute(ctx, 0);
}

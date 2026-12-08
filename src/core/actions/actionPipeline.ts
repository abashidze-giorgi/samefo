import type { CalculationResult, CalculationStep } from '../types.ts';

export interface CalculatorModule<TContext, TValue = number> {
  id: string;
  label: string;
  order: number;
  compute: (
    ctx: TContext,
    currentValue: TValue,
  ) => {
    value: TValue;
    delta: number;
    reason?: string;
    skipIfZero?: boolean;
  };
}

export class ActionPipeline<TContext, TValue = number> {
  private calculators = new Map<string, CalculatorModule<TContext, TValue>>();
  public readonly actionId: string;

  constructor(actionId: string) {
    this.actionId = actionId;
  }

  register(calc: CalculatorModule<TContext, TValue>): void {
    this.calculators.set(calc.id, calc);
  }

  listCalculators(): CalculatorModule<TContext, TValue>[] {
    return Array.from(this.calculators.values()).sort((a, b) => a.order - b.order);
  }

  execute(ctx: TContext, initialValue: TValue): CalculationResult<TValue> {
    let current = initialValue;
    const steps: CalculationStep[] = [];

    for (const calc of this.listCalculators()) {
      const outcome = calc.compute(ctx, current);
      current = outcome.value;
      if (outcome.skipIfZero && outcome.delta === 0) {
        continue;
      }
      steps.push({
        moduleId: calc.id,
        label: calc.label,
        delta: Number(outcome.delta.toFixed(2)),
        valueAfter: typeof current === 'number' ? Number(current.toFixed(2)) : 0,
        reason: outcome.reason ?? calc.label,
      });
    }

    return {
      value: current,
      steps,
    };
  }
}

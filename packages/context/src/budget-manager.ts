export interface ModelContextProfile {
  readonly providerRef: string;
  readonly modelRef: string;
  readonly contextWindowTokens: number;
  readonly maxOutputTokens: number;
  readonly safetyMarginTokens: number;
  readonly tokenizerRef?: string;
  /** Explicit conservative model input limit for requests without a verified full token count. */
  readonly unmeasuredInputLimitBytes?: number;
}

export type ContextMeasurement = {
  readonly scope: 'full_provider_request' | 'goal_only' | 'visible_transport_request';
  readonly characterCount: number;
  readonly utf8Bytes: number;
} & (
  | {readonly state: 'measured'; readonly inputTokens: number; readonly tokenizerRef: string}
  | {readonly state: 'estimated'; readonly inputTokens: number}
  | {readonly state: 'unmeasured'}
);

interface BudgetReservation {
  readonly contextWindowTokens: number;
  readonly reservedOutputTokens: number;
  readonly safetyMarginTokens: number;
}

export type ContextBudgetPlan = BudgetReservation & (
  | {
    readonly unit: 'tokens';
    readonly tokenizerRef: string;
    readonly fixedInputTokens: number;
    readonly availableInputTokens: number;
  }
  | {
    readonly unit: 'utf8_bytes';
    readonly fixedInputBytes: number;
    readonly availableInputBytes: number;
  }
);

function validCount(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0;
}

function inputSize(measurement: ContextMeasurement, tokenizerRef?: string): number {
  if (measurement.scope !== 'full_provider_request'
    && !(measurement.scope === 'visible_transport_request' && measurement.state === 'unmeasured' && tokenizerRef === undefined)) {
    throw new TypeError('Context budget requires a full provider request');
  }
  if (!validCount(measurement.characterCount) || !validCount(measurement.utf8Bytes)
    || measurement.utf8Bytes < measurement.characterCount
    || (measurement.state !== 'unmeasured' && !validCount(measurement.inputTokens))) {
    throw new TypeError('Invalid context measurement');
  }
  if (tokenizerRef === undefined) return measurement.utf8Bytes;
  if (measurement.state !== 'measured' || measurement.tokenizerRef !== tokenizerRef) {
    throw new TypeError('Context token measurement changed');
  }
  return measurement.inputTokens;
}

export const contextBudgetManager = {
  plan(profile: ModelContextProfile, fixedInput: ContextMeasurement): ContextBudgetPlan {
    const {contextWindowTokens, maxOutputTokens, safetyMarginTokens, tokenizerRef} = profile;
    const limit = contextWindowTokens - maxOutputTokens - safetyMarginTokens;
    if (!profile.providerRef.trim() || !profile.modelRef.trim()
      || !validCount(contextWindowTokens) || !validCount(maxOutputTokens) || maxOutputTokens === 0
      || !validCount(safetyMarginTokens) || limit <= 0 || tokenizerRef?.trim() === '') {
      throw new TypeError('Invalid model context profile');
    }
    const reservation = {contextWindowTokens, reservedOutputTokens: maxOutputTokens, safetyMarginTokens};
    if (fixedInput.state === 'measured') {
      if (tokenizerRef === undefined) throw new TypeError('Model tokenizer is not configured');
      const fixedInputTokens = inputSize(fixedInput, tokenizerRef);
      if (fixedInputTokens > limit) throw new RangeError('Fixed request exceeds context token budget');
      return {
        ...reservation, unit: 'tokens', tokenizerRef,
        fixedInputTokens, availableInputTokens: limit - fixedInputTokens
      };
    }
    const byteLimit = profile.unmeasuredInputLimitBytes;
    if (byteLimit === undefined || !validCount(byteLimit) || byteLimit === 0) {
      throw new TypeError('Model requires a conservative byte limit without full token measurement');
    }
    const fixedInputBytes = inputSize(fixedInput);
    if (fixedInputBytes > byteLimit) throw new RangeError('Fixed request exceeds context byte budget');
    return {...reservation, unit: 'utf8_bytes', fixedInputBytes, availableInputBytes: byteLimit - fixedInputBytes};
  },

  fits(plan: ContextBudgetPlan, measurement: ContextMeasurement): boolean {
    const tokenLimit = plan.contextWindowTokens - plan.reservedOutputTokens - plan.safetyMarginTokens;
    if (plan.unit === 'tokens') return inputSize(measurement, plan.tokenizerRef) <= tokenLimit;
    const bytes = inputSize(measurement);
    return bytes <= plan.fixedInputBytes + plan.availableInputBytes
      && (measurement.state !== 'measured' || measurement.inputTokens <= tokenLimit);
  },

  assertFits(plan: ContextBudgetPlan, measurement: ContextMeasurement): void {
    if (!contextBudgetManager.fits(plan, measurement)) {
      throw new RangeError('Provider request exceeds context budget');
    }
  }
};

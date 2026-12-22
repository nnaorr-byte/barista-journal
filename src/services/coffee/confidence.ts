export type ConfidenceLevel = 'high' | 'medium' | 'low';
export type ConfidenceReason =
  | 'recipe' | 'grinder-learned' | 'enough-shots'
  | 'pressurized-basket' | 'not-comparable' | 'missing-measurement' | 'unclear-taste' | 'few-shots';

export interface Confidence {
  level: ConfidenceLevel;
  reason: ConfidenceReason;
}

export function rateConfidence(p: {
  measured: boolean; // ארבע המדידות קיימות וניתנות להשוואה
  unclearTaste: boolean;
  usesLearnedGrinder: boolean;
  hasRecipe: boolean;
  comparableShots: number;
  pressurized: boolean;
  notComparable: boolean; // העצירה נמדדה, אבל רחוקה מדי מנקודת הייחוס
}): Confidence {
  if (p.pressurized) return { level: 'low', reason: 'pressurized-basket' };
  if (p.notComparable) return { level: 'low', reason: 'not-comparable' };
  if (!p.measured) return { level: 'low', reason: 'missing-measurement' };
  if (p.unclearTaste) return { level: 'low', reason: 'unclear-taste' };
  if (p.usesLearnedGrinder) return { level: 'high', reason: 'grinder-learned' };
  if (p.hasRecipe) return { level: 'high', reason: 'recipe' };
  if (p.comparableShots >= 3) return { level: 'medium', reason: 'enough-shots' };
  return { level: 'low', reason: 'few-shots' };
}

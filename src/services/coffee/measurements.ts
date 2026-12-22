import type { Shot } from '../../domain/types';
import { isAnalyzable } from '../shotFilter';

// כל המספרים שנגזרים מארבע המדידות של שוט. אף מסך לא מחשב בעצמו.

export const FIRST_DROPS_SEC = 6; // הנחה, לא מדידה: ההשהיה עד הטיפות הראשונות
export const DEFAULT_DRIP_GRAMS = 3.5;
const MIN_DRIP_SHOTS = 3;
const DRIP_SAMPLE = 10;
const MIN_SCALE = 0.7;
const MAX_SCALE = 1.4;

export const round1 = (x: number): number => Math.round(x * 10) / 10;
export const round2 = (x: number): number => Math.round(x * 100) / 100;

export function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

// null כשהעצירה לא נמדדה, או כשהערך הישן אינו אפשרי
export function measuredStop(s: Pick<Shot, 'yieldStopGrams' | 'yieldGrams'>): number | null {
  const stop = s.yieldStopGrams;
  return stop != null && stop > 0 && stop <= s.yieldGrams ? stop : null;
}

export interface ShotMetrics {
  dose: number;
  stop: number | null;
  final: number;
  time: number;
  ratio: number | null;
  drip: number | null;
  flow: number | null; // גרם לשנייה בזמן שהמשאבה עבדה
}

export function shotMetrics(
  s: Pick<Shot, 'doseGrams' | 'yieldStopGrams' | 'yieldGrams' | 'brewTimeSec'>,
): ShotMetrics {
  const stop = measuredStop(s);
  return {
    dose: s.doseGrams,
    stop,
    final: s.yieldGrams,
    time: s.brewTimeSec,
    ratio: s.doseGrams > 0 && s.yieldGrams > 0 ? s.yieldGrams / s.doseGrams : null,
    drip: stop === null ? null : s.yieldGrams - stop,
    flow: stop === null || !(s.brewTimeSec > 0) ? null : stop / s.brewTimeSec,
  };
}

export type ComparableTime =
  | { status: 'ok'; sec: number }
  | { status: 'too-fast'; sec: number }
  | { status: 'not-comparable' }
  | { status: 'unmeasured' };

// הזמן שהשוט היה לוקח אילו נעצר בנקודת הייחוס
export function comparableTime(s: Shot, refStop: number): ComparableTime {
  const stop = measuredStop(s);
  const t = s.brewTimeSec;
  if (stop === null || !(t > 0)) return { status: 'unmeasured' };
  if (t <= FIRST_DROPS_SEC) return { status: 'too-fast', sec: t };
  const scale = refStop / stop;
  if (scale < MIN_SCALE || scale > MAX_SCALE) return { status: 'not-comparable' };
  return { status: 'ok', sec: FIRST_DROPS_SEC + (t - FIRST_DROPS_SEC) * scale };
}

export function isPressurized(basketType: string): boolean {
  return /^pressurized/i.test(basketType.trim());
}

// אותה סלסלה נשמרה לאורך הזמן בכמה כתיבים ("IMS/מקצועית", "IMS / מקצועית")
export function basketKey(basketType: string): string {
  return isPressurized(basketType) ? 'pressurized' : basketType.replace(/\s+/g, '');
}

export interface TypicalDrip {
  grams: number;
  estimated: boolean;
}

export function typicalDrip(
  shots: Shot[], machineId: string, basketType: string,
): TypicalDrip {
  const drips = shots
    .filter((s) => isAnalyzable(s) && s.machineId === machineId
      && basketKey(s.basketType) === basketKey(basketType))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((s) => shotMetrics(s).drip)
    .filter((d): d is number => d !== null)
    .slice(0, DRIP_SAMPLE);
  return drips.length < MIN_DRIP_SHOTS
    ? { grams: DEFAULT_DRIP_GRAMS, estimated: true }
    : { grams: round1(median(drips)), estimated: false };
}

// ---- הגנה על הקלט ----

export interface MeasurementInput {
  dose: number | null;
  stop: number | null;
  stopNotMeasured: boolean;
  final: number | null;
  time: number | null;
}

export type InputError =
  | 'dose-missing' | 'stop-missing' | 'final-missing' | 'time-missing' | 'stop-above-final';
export type InputWarning =
  | 'drip-high' | 'time-short' | 'time-long' | 'ratio-low' | 'ratio-high' | 'dose-unusual';

const positive = (x: number | null): x is number => x !== null && Number.isFinite(x) && x > 0;

// errors חוסמים שמירה, warnings מבקשים אישור
export function validateMeasurements(
  input: MeasurementInput, usualDose: number,
): { errors: InputError[]; warnings: InputWarning[] } {
  const errors: InputError[] = [];
  const warnings: InputWarning[] = [];
  const { dose, final, time } = input;
  const stop = input.stopNotMeasured ? null : input.stop;

  if (!positive(dose)) errors.push('dose-missing');
  if (!input.stopNotMeasured && !positive(stop)) errors.push('stop-missing');
  if (!positive(final)) errors.push('final-missing');
  if (!positive(time)) errors.push('time-missing');

  if (positive(stop) && positive(final)) {
    if (stop > final) errors.push('stop-above-final');
    else if (round1(final - stop) > 8) warnings.push('drip-high');
  }
  if (positive(time)) {
    if (time < 8) warnings.push('time-short');
    else if (time > 70) warnings.push('time-long');
  }
  if (positive(dose) && positive(final)) {
    if (final / dose < 1) warnings.push('ratio-low');
    else if (final / dose > 4) warnings.push('ratio-high');
  }
  if (positive(dose) && round1(Math.abs(dose - usualDose)) > 2) warnings.push('dose-unusual');
  return { errors, warnings };
}

import type { Grinder, Shot } from '../../domain/types';
import { chokeFloor, fineLimit } from '../shotFilter';
import { grindIncrement, type GrinderResponse } from './grinderResponse';
import { round2 } from './measurements';

// כמה להזיז את הטחינה. כל הגדלים ביחידות החוגה, ומספר נמוך = דק

const MAX_LEARNED_STEPS = 3;
const TASTE_STEPS = 0.6;
const BIG_GAP_SEC = 10;
const EPS = 1e-6;

export type Direction = 'finer' | 'coarser';
export interface GrindChange {
  kind: 'grind';
  direction: Direction;
  steps: number; // המהלך בפועל חלקי צעד, ולכן לפעמים שבר
  from: number;
  to: number;
}

export interface Dial {
  step: number; // צעד המטחנה כפי שהוגדר
  increment: number; // המהלך הקטן ביותר
  min: number; // הדק ביותר שמותר: תחתית הסקאלה או מעל קיר החניקה
  max: number;
}

export function grindDial(grinder: Grinder, shots: Shot[], wallShots: Shot[]): Dial {
  const step = grinder.scaleStep || 1;
  const increment = grindIncrement(grinder, shots);
  const wall = fineLimit(chokeFloor(wallShots), increment) ?? grinder.scaleMin;
  return { step, increment, min: Math.max(grinder.scaleMin, wall), max: grinder.scaleMax };
}

// זמן מחוץ לטווח. gap = השניות עד היעד
export function flowSize(dial: Dial, gap: number, response: GrinderResponse | null): number {
  if (!response) return (gap >= BIG_GAP_SEC ? 2 : 1) * dial.step;
  const perStep = dial.step / dial.increment;
  const wanted = Math.round((gap / response.secPerStep) * perStep);
  const most = Math.floor(MAX_LEARNED_STEPS * perStep + EPS);
  return Math.min(most, Math.max(1, wanted)) * dial.increment;
}

// תיקון טעם: 0.6 צעד, או צעד שלם כשאין מהלכים קטנים ממנו
export function tasteSize(dial: Dial): number {
  const perStep = dial.step / dial.increment;
  // בלי מהלכים קטנים perStep הוא 1, ו-0.6 מתעגל לצעד שלם
  return Math.round(TASTE_STEPS * perStep + EPS) * dial.increment;
}

export function moveGrind(
  dial: Dial, from: number, direction: Direction, size: number,
): GrindChange | null {
  const wanted = direction === 'finer' ? from - size : from + size;
  // גם מהלך גס לא נוחת בתוך קיר החניקה
  const to = round2(direction === 'finer'
    ? Math.max(wanted, dial.min)
    : Math.min(Math.max(wanted, dial.min), dial.max));
  const moved = direction === 'finer' ? from - to : to - from;
  if (moved < EPS) return null;
  return { kind: 'grind', direction, steps: round2(moved / dial.step), from, to };
}

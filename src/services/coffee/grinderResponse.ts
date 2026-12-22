import type { Bag, Grinder, Shot } from '../../domain/types';
import { isAnalyzable } from '../shotFilter';
import { ageAdjust } from './consistency';
import { comparableTime, isPressurized, median } from './measurements';

const MIN_SHOTS = 6;
// קשר חלש מזה לא מספיק: גודל המהלך מחולק בשיפוע, ושיפוע מטושטש מגדיל אותו
const MIN_CORRELATION = 0.7;
const MIN_SEC_PER_STEP = 0.5;
const DOSE_TOLERANCE = 0.3;
const FINE_INCREMENT = 0.1;
const MIN_BETWEEN_SHOTS = 3;
const EPS = 1e-6;

export interface GrinderResponse {
  secPerStep: number; // כמה שניות מוסיף צעד אחד דק יותר (מספר נמוך = דק)
  shots: number;
}

// האם שני רגעים באותו צד של החלפת המספור בחוגה. בלי b: האם a במספור הנוכחי.
// מספרי טחינה משני הצדדים לא משווים זה לזה
export function sameNumbering(grinder: Grinder, a: string, b?: string): boolean {
  if (!grinder.dialResetAt) return true;
  const reset = Date.parse(grinder.dialResetAt);
  const isNew = (at: string) => Date.parse(at) >= reset;
  return isNew(a) === (b === undefined || isNew(b));
}

// המהלך הקטן ביותר שמציעים. מי שכבר טחן בין הצעדים מקבל עשיריות
export function grindIncrement(grinder: Grinder, shots: Shot[]): number {
  const step = grinder.scaleStep || 1;
  if (step <= FINE_INCREMENT) return step;
  const between = shots.filter((s) => s.grinderId === grinder.id
    && Math.abs(s.grindSetting / step - Math.round(s.grindSetting / step)) > EPS);
  return between.length >= MIN_BETWEEN_SHOTS ? FINE_INCREMENT : step;
}

// רגרסיה בתוך כל שקית, אחרי ניכוי הממוצע שלה, כדי שהבדלים בין פולים
// לא ייחשבו כהשפעה של הטחינה. null = אין עדיין קשר ברור.
export function learnGrinderResponse(
  shots: Shot[], grinder: Grinder, bags: Bag[], refStop: number,
): GrinderResponse | null {
  const byBag = new Map<string, { shot: Shot; sec: number }[]>();
  for (const s of shots) {
    if (!isAnalyzable(s) || s.grinderId !== grinder.id || isPressurized(s.basketType)) continue;
    if (s.grindSetting < grinder.scaleMin || s.grindSetting > grinder.scaleMax) continue;
    const c = comparableTime(s, refStop);
    if (c.status !== 'ok') continue;
    byBag.set(s.bagId, [...(byBag.get(s.bagId) ?? []), { shot: s, sec: c.sec }]);
  }

  let n = 0;
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (const [bagId, all] of byBag) {
    const dose = median(all.map((x) => x.shot.doseGrams));
    const group = all.filter((x) => Math.abs(x.shot.doseGrams - dose) <= DOSE_TOLERANCE + EPS);
    if (new Set(group.map((x) => x.shot.grindSetting)).size < 2) continue;
    const secs = ageAdjust(
      group.map((x) => x.shot), group.map((x) => x.sec), bags.find((b) => b.id === bagId),
    );
    const mg = group.reduce((a, x) => a + x.shot.grindSetting, 0) / group.length;
    const mt = secs.reduce((a, t) => a + t, 0) / secs.length;
    group.forEach((x, i) => {
      const dg = x.shot.grindSetting - mg;
      const dt = secs[i] - mt;
      sxx += dg * dg;
      sxy += dg * dt;
      syy += dt * dt;
      n++;
    });
  }
  if (n < MIN_SHOTS || sxx <= 0 || syy <= 0) return null;
  const secPerStep = (-sxy / sxx) * (grinder.scaleStep || 1);
  const r = sxy / Math.sqrt(sxx * syy);
  return secPerStep >= MIN_SEC_PER_STEP && r <= -MIN_CORRELATION ? { secPerStep, shots: n } : null;
}

const JUMP_STEPS = 4;

// שוטים שבהם דרגת הטחינה קפצה — מועמדים לרגע שבו השתנה המספור בחוגה
export function dialJumps(shots: Shot[], grinder: Grinder): { at: string; from: number; to: number }[] {
  const mine = shots
    .filter((s) => s.grinderId === grinder.id)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return mine.flatMap((s, i) => {
    const before = mine[i - 1];
    return before && Math.abs(s.grindSetting - before.grindSetting) >= JUMP_STEPS * (grinder.scaleStep || 1) - EPS
      ? [{ at: s.createdAt, from: before.grindSetting, to: s.grindSetting }]
      : [];
  });
}

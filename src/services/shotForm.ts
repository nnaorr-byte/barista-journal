import type { Bag, Bean, Grinder, Shot } from '../domain/types';
import { sameNumbering } from './coffee/grinderResponse';
import { validateMeasurements, type InputError, type InputWarning } from './coffee/measurements';

// בדיקת הטופס לפני שמירה — אותה בדיקה בשוט חדש ובעריכה.
// missing ו-errors חוסמים שמירה, warnings מבקשים אישור.

export interface ShotFields {
  dose: string;
  stop: string;
  stopNotMeasured: boolean;
  final: string;
  time: string;
  grind: string;
}

export interface ShotCheck {
  missing: string[];
  errors: string[];
  warnings: string[];
}

export function parseNumber(text: string): number | null {
  const n = Number.parseFloat(text.replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

const MISSING: Record<Exclude<InputError, 'stop-above-final'>, { field: keyof ShotFields; name: string }> = {
  'dose-missing': { field: 'dose', name: 'גרם נכנס' },
  'stop-missing': { field: 'stop', name: 'משקל בעצירה' },
  'final-missing': { field: 'final', name: 'משקל סופי בכוס' },
  'time-missing': { field: 'time', name: 'זמן חליטה' },
};

export const STOP_ABOVE_FINAL = 'המשקל בעצירה גבוה מהמשקל הסופי. אחרי העצירה הכוס רק מתמלאת.';

const WARNING: Record<InputWarning, string> = {
  'drip-high': 'הטפטוף אחרי העצירה גדול מ-8 גרם',
  'time-short': 'הזמן קצר מ-8 שניות',
  'time-long': 'הזמן ארוך מ-70 שניות',
  'ratio-low': 'בכוס יש פחות גרם ממה שנכנס',
  'ratio-high': 'בכוס יש יותר מפי ארבעה ממה שנכנס',
  'dose-unusual': 'המנה רחוקה ביותר מ-2 גרם מהרגיל',
};

export function checkShot(
  f: ShotFields, p: { usualDose: number; rating: number; choked: boolean; excluded?: boolean },
): ShotCheck {
  const missing: string[] = [];
  const errors: string[] = [];
  const noGrind = parseNumber(f.grind) === null;

  // שוט חנוק לא נמדד: המידע שלו הוא המנה והטחינה
  if (p.choked) {
    if (!((parseNumber(f.dose) ?? 0) > 0)) missing.push('גרם נכנס');
    if (noGrind) missing.push('דרגת טחינה');
    return { missing, errors, warnings: [] };
  }

  const result = validateMeasurements({
    dose: parseNumber(f.dose), stop: parseNumber(f.stop), stopNotMeasured: f.stopNotMeasured,
    final: parseNumber(f.final), time: parseNumber(f.time),
  }, p.usualDose);
  for (const e of result.errors) {
    if (e === 'stop-above-final') {
      errors.push(STOP_ABOVE_FINAL);
      continue;
    }
    const { field, name } = MISSING[e];
    // שדה מלא עם אפס או מינוס הוא טעות, לא שדה חסר
    if (String(f[field]).trim() === '') missing.push(name);
    else errors.push(`${name}: צריך מספר גדול מאפס.`);
  }
  if (noGrind) missing.push('דרגת טחינה');
  if (p.rating === 0 && !p.excluded) missing.push('דירוג אישי');
  return { missing, errors, warnings: result.warnings.map((w) => WARNING[w]) };
}

// ---- מה שהטופס של שוט חדש מתחיל ממנו ----

// typed: מנה שהוקלדה או הועתקה, והיא נשארת. null = המנה באה מההמלצה, ולפניה מברירת המחדל
export function formDose(
  typed: string | null, recommended: number | undefined, defaultDose: number | undefined,
): string {
  return typed ?? String(recommended ?? defaultDose ?? 16);
}

// שוט מהיר מתחיל משני המשקלים של השוט הקודם, לבקשת נאור, והם ניתנים לתיקון.
// משקל שלא נמדד נשאר ריק. זמן, טעם ודירוג לא מועתקים
export function quickWeights(previous: Shot): { stop: string; final: string } {
  const text = (v: number | null | undefined) => (v ? String(v) : '');
  return { stop: text(previous.yieldStopGrams), final: text(previous.yieldGrams) };
}

// המנה שחוזרת מטיוטה. מנה שלא נגעו בה תבוא שוב מההמלצה.
// טיוטה ישנה בלי doseTyped נחשבת כאילו הוקלדה
export function draftDose(d: { dose?: string; doseTyped?: boolean }): string | null {
  return d.doseTyped === false ? null : d.dose ?? null;
}

// המטחנה שנבחרה, ובלעדיה זו של השוט האחרון, כמו במסך הבית. מטחנה שנמחקה לא נחשבת.
// shots: מהחדש לישן
export function formGrinder(chosenId: string, shots: Shot[], grinders: Grinder[]): Grinder | undefined {
  return grinders.find((g) => g.id === chosenId)
    ?? grinders.find((g) => g.id === shots[0]?.grinderId)
    ?? grinders.find((g) => g.isDefault) ?? grinders[0];
}

// המתכון השמור של הפולים. דרגה ממספור קודם או ממטחנה שנמחקה כבר לא אומרת כלום על החוגה.
// shots: מהחדש לישן
export function savedRecipe(shots: Shot[], beanId: string, grinders: Grinder[]): Shot | null {
  return shots.find((s) => {
    const grinder = grinders.find((g) => g.id === s.grinderId);
    return s.favorite && s.beanId === beanId && !!grinder && sameNumbering(grinder, s.createdAt);
  }) ?? null;
}

// מה מהבחירה של הטיוטה כבר לא זמין. beans ו-bags: אלה שאפשר לבחור עכשיו
export function draftProblem(beanId: string, bagId: string, beans: Bean[], bags: Bag[]): 'bean' | 'bag' | null {
  if (beanId && !beans.some((b) => b.id === beanId)) return 'bean';
  return bagId && !bags.some((b) => b.id === bagId) ? 'bag' : null;
}

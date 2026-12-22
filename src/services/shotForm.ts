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

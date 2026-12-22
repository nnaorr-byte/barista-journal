import type { Bag, Shot } from '../domain/types';
import { isAnalyzable } from './shotFilter';

// ============================================================
// הזדקנות הפולים
// ============================================================
// פולים טריים משחררים CO₂ שמאט את הזרימה, וככל שהם מתיישנים הזמן מתקצר
// בלי שנגעת בכלום. פיזור ההכנה (coffee/consistency.ts) ולמידת המטחנה
// (coffee/grinderResponse.ts) מנטרלים את זה לפני שהם מודדים.
//
// השיפוע *נמדד לכל שקית*, לא נגזר מעקומה מובנית. שקית טרייה תיתן שיפוע
// תלול, שקית בת חודש תיתן אפס, ושקית שנקנתה מיושנת תיתן אפס מהיום
// הראשון — בלי מקרה מיוחד לאף אחד מהם.

export interface SettingGroup {
  grindSetting: number;
  doseGrams: number;
  shots: Shot[];
  ages: number[]; // גיל הקלייה בכל שוט
  times: number[]; // זמן החליטה בכל שוט
}

export interface AgingSlope {
  secPerDay: number; // שלילי = הזמן מתקצר עם הגיל
  r: number; // מתאם פירסון על השאריות
  shots: number; // כמה שוטים נכנסו למדידה
  groups: number; // כמה קבוצות הגדרות
  ageFrom: number;
  ageTo: number;
  // שלוש תוצאות ולא שתיים. "נמדד ויצא אפס" הוא ממצא בפני עצמו — הוא אומר
  // שהזמן לא נודד ושכל פער שנשאר הוא ההכנה. פולים שנקנו מיושנים אמורים
  // להגיע לשם מהיום הראשון, ואסור שזה ייראה כמו "אין מספיק נתונים".
  measured: boolean; // מדגם מספיק כדי להגיד משהו
  meaningful: boolean; // השיפוע גדול מספיק כדי להרגיש אותו
}

// מינימום שוטים בקבוצת הגדרות זהות כדי שהיא תיחשב מדידה ולא צירוף מקרים
const MIN_GROUP = 3;
export function roastAgeDays(shot: Shot, bag: Bag | undefined): number | null {
  if (!bag?.roastDate) return null;
  const ms = new Date(shot.createdAt).getTime() - new Date(bag.roastDate).getTime();
  return Number.isNaN(ms) ? null : Math.floor(ms / 86_400_000);
}

// קיבוץ לפי הגדרות זהות בדיוק. רק בתוך קבוצה כזו אפשר לדעת שהזמן זז
// מסיבה שאינה שינוי שעשינו בכוונה.
export function groupBySettings(shots: Shot[], bags: Bag[]): SettingGroup[] {
  const bagMap = new Map(bags.map((b) => [b.id, b]));
  const map = new Map<string, SettingGroup>();
  for (const s of shots) {
    // שוט פסול או חנוק אינו מדידה של זמן — והמדידה כאן היא כולה זמן
    if (!s.brewTimeSec || !isAnalyzable(s)) continue;
    const age = roastAgeDays(s, bagMap.get(s.bagId));
    if (age === null) continue;
    const key = `${s.grindSetting}|${s.doseGrams}`;
    let g = map.get(key);
    if (!g) {
      g = { grindSetting: s.grindSetting, doseGrams: s.doseGrams, shots: [], ages: [], times: [] };
      map.set(key, g);
    }
    g.shots.push(s);
    g.ages.push(age);
    g.times.push(s.brewTimeSec);
  }
  return [...map.values()];
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

// ---- שיפוע ההזדקנות ----
// רגרסיה עם אפקטים קבועים לכל קבוצת הגדרות: מחסרים מכל קבוצה את הממוצע
// שלה ומאחדים את השאריות. כך שינוי טחינה בין קבוצות לא נכנס לחישוב, ורק
// התנועה *בתוך* הגדרות זהות — כלומר הזמן — נמדדת.
// הדעיכה של Degassing אינה לינארית: ‎-1.6 שנ׳ ליום ביום 17 מול אפס ביום 27.
// שיפוע אחד על כל חיי השקית היה ממוצע שאינו נכון לאף נקודה בה. לכן
// המדידה מקומית בציר הגיל — רק שוטים בסביבת הגיל שמעניין אותנו עכשיו.
// ±5 ולא ±7: בנתונים אמיתיים חלון של שבוע לכל צד גלש מתקופת הדריפט
// התלול אל התקופה השטוחה והחזיר ‎-1.1 שנ׳/יום לגיל שבו כבר אין דריפט.
const AGE_WINDOW_DAYS = 5;
// שיפוע קטן מזה לא מורגש בכוס וגם לא יציב מספיק כדי לדווח עליו
const MEANINGFUL_SEC_PER_DAY = 0.3;
export function computeAgingSlope(
  shots: Shot[], bags: Bag[], focusAge?: number | null,
): AgingSlope | null {
  const bagMap = new Map(bags.map((b) => [b.id, b]));
  const scoped = focusAge == null ? shots : shots.filter((s) => {
    const a = roastAgeDays(s, bagMap.get(s.bagId));
    return a !== null && Math.abs(a - focusAge) <= AGE_WINDOW_DAYS;
  });
  const groups = groupBySettings(scoped, bags).filter((g) => g.shots.length >= MIN_GROUP);
  if (groups.length === 0) return null;

  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  let n = 0;
  let ageFrom = Infinity;
  let ageTo = -Infinity;
  for (const g of groups) {
    // קבוצה שכל השוטים בה מאותו יום לא תורמת מידע על גיל
    if (new Set(g.ages).size < 2) continue;
    const ma = mean(g.ages);
    const mt = mean(g.times);
    for (let i = 0; i < g.ages.length; i++) {
      const da = g.ages[i] - ma;
      const dt = g.times[i] - mt;
      sxy += da * dt;
      sxx += da * da;
      syy += dt * dt;
      n++;
      ageFrom = Math.min(ageFrom, g.ages[i]);
      ageTo = Math.max(ageTo, g.ages[i]);
    }
  }
  if (sxx <= 0 || n < MIN_GROUP + 1) return null;

  const secPerDay = sxy / sxx;
  const r = syy > 0 ? sxy / Math.sqrt(sxx * syy) : 0;
  return {
    secPerDay: Math.round(secPerDay * 100) / 100,
    r: Math.round(r * 100) / 100,
    shots: n,
    groups: groups.length,
    ageFrom,
    ageTo,
    measured: n >= 6,
    meaningful:
      n >= 6 && Math.abs(secPerDay) >= MEANINGFUL_SEC_PER_DAY && Math.abs(r) >= 0.4,
  };
}

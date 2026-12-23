import { shotRatio, type Bag, type Bean, type Grinder, type Shot } from '../domain/types';
import { analyzable, chokeFloor } from './shotFilter';
import { roastAgeDays } from './aging';
import type { InRange } from './coffee/context';
import { learnGrinderResponse, sameNumbering, type GrinderResponse } from './coffee/grinderResponse';
import { comparableSec } from './coffee/summary';
import { TARGET_RATING } from './stats';

// ============================================================
// ניתוח טחינה — מה דרגת הטחינה תרמה, על פולים אחד
// ============================================================
// השאלה: מבין דרגות הטחינה שניסית על הפולים האלה, איזו עבדה, כמה שניות
// שווה צעד אחד, ומה המסקנה. כל השקיות של אותם פולים נכנסות, אבל רק מטחנה
// אחת ומספור אחד של החוגה: 9 לפני החלפת המספור אינו 9 שאחריה.
//
// הזמנים מושווים אחרי תיקון לאותה עצירה: שוט שנעצר מאוחר לקח יותר זמן
// בלי קשר לטחינה. הקשר בין הטחינה לזמן נלקח מאותה למידה שהמנוע ממליץ לפיה.
//
// לכן המודול הזה **מסרב להכריז מנצחת** כשההפרש קטן מהרעש. "אין הכרעה"
// הוא תשובה תקפה, ולעיתים קרובות התשובה הנכונה.

// פער דירוג מינימלי שנחשב מורגש בכוס. מתחת לזה גם מדגם ענק לא מעניין.
const MIN_RATING_GAP = 0.4;
// כמה שגיאות תקן צריך הפער לעבור כדי שלא יהיה צירוף מקרים
const SE_MULTIPLIER = 2;
// דרגה נכנסת להשוואה רק עם מספיק שוטים. שני שוטים באותו דירוג נראים
// כמו מדידה בלי שגיאה, ומכריזים על מנצחת במקרה
const MIN_SHOTS_PER_GRIND = 3;
// פיזור הדירוג לחישוב שגיאת התקן לא יורד מזה: שלושה דירוגים זהים אינם מדידה בלי שגיאה,
// ושלושה מול שלושה בהפרש של נקודה אחת עדיין לא מכריעים
const MIN_RATING_STDEV = 0.7;
// מתחת לזה אחוז ה"בטווח" לא מספיק כדי לקרוא לדרגה עקבית יותר
const MIN_JUDGED_SHOTS = 3;
export const NO_RESPONSE_TEXT = 'הקשר בין הטחינה לזמן עדיין לא ברור. צריך לפחות 6 שוטים עם משקל עצירה, '
  + 'בשקית אחת ובכמה דרגות טחינה, וגם אז הקשר צריך להיות עקבי.';

export interface GrindRow {
  grindSetting: number;
  shots: number;
  avgRating: number;
  ratingStdev: number;
  // הזמן כפי שנמדד, בלי תיקון: העמודה הזאת היא מה שקרה בכוס
  avgTimeSec: number | null;
  minTimeSec: number | null;
  maxTimeSec: number | null;
  avgRatio: number | null;
  excellentPct: number;
  inTargetPct: number | null;
  judgedShots: number; // כמה שוטים אפשר היה לשפוט, המכנה של inTargetPct
  isCurrent: boolean;
}

/** רצועת זמן חילוץ אחת, עם הטחינה שייצרה אותה */
export interface TimeBand {
  from: number;
  to: number;
  shots: number;
  avgRating: number;
  ratingStdev: number;
  grindMode: number;
  grindMin: number;
  grindMax: number;
  grindMajority: boolean; // האם grindMode מחזיקה יותר מחצי מהשוטים ברצועה
}

/**
 * זמן החילוץ המנצח — לא "איפה נחתו הטובים" אלא ההפך: מחלקים את **כל**
 * השוטים לרצועות זמן ושואלים איזו רצועה מייצרת את הדירוג הגבוה ביותר.
 * ההבדל מהותי: SweetSpot מסתכל על הטובים ומתאר אותם, וזה מסתכל על הכול
 * ומשווה. רצועה עם דירוג גבוה ושוט אחד לא תנצח כאן.
 */
export interface WinningTime {
  bands: TimeBand[]; // ממוינות מהדירוג הגבוה לנמוך
  best: TimeBand;
  runnerUp: TimeBand | null;
  decisive: boolean;
  delta: number;
  se: number;
  needed: number; // הפער שצריך כדי להכריז. לא מעוגל, כמו ב-GrindVerdict
}

/** האזור שבו נחתו השוטים הטובים — טווח טחינה וטווח זמן, לא נקודה אחת */
export interface SweetSpot {
  shots: number;
  minRating: number;
  grindMin: number;
  grindMax: number;
  grindMode: number; // הדרגה שחוזרת הכי הרבה בין הטובים
  grindMajority: boolean; // האם היא מחזיקה יותר מחצי מהם
  timeMin: number;
  timeMax: number;
  timeAvg: number;
}

export interface GrindVerdict {
  decisive: boolean;
  best: number;
  other: number;
  deltaRating: number;
  se: number;
  needed: number; // הפער שצריך לעבור. לא מעוגל, כדי שלא ייראה שווה לפער שלא הספיק
  bestInTargetPct: number | null;
  otherInTargetPct: number | null;
}

export interface BestShotPick {
  shot: Shot;
  roastAge: number | null;
}

export interface GrindAnalysis {
  beanName: string;
  grinderName: string;
  totalShots: number;
  untimed: number; // שוטים ברי-ניתוח בלי זמן שאפשר להשוות
  rows: GrindRow[];
  response: GrinderResponse | null; // null = הקשר בין הטחינה לזמן עוד לא ברור
  verdict: GrindVerdict | null;
  best: BestShotPick | null;
  sweetSpot: SweetSpot | null;
  winningTime: WinningTime | null;
  floor: number | null;
  points: { shot: Shot; sec: number }[]; // לגרף: הזמן המתוקן של כל שוט
  conclusions: string[];
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

function stdev(xs: number[]): number {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  return Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1));
}

const round1 = (n: number) => Math.round(n * 10) / 10;

// שגיאת התקן של הפער בין שני ממוצעי דירוג
function gapError(a: { ratingStdev: number; shots: number }, b: { ratingStdev: number; shots: number }): number {
  const part = (x: { ratingStdev: number; shots: number }) =>
    Math.max(x.ratingStdev, MIN_RATING_STDEV) ** 2 / x.shots;
  return Math.sqrt(part(a) + part(b));
}

// ---- ניתוח ----
// shots: כל היומן. הקשר בין טחינה לזמן נלמד מכל הפולים על המטחנה, כמו במנוע,
// וכל השאר מחושב רק מהשוטים של beanId.
export function analyzeGrind({
  shots, beanId, bags, beans, grinders, inRange, refStop,
}: {
  shots: Shot[];
  beanId: string;
  bags: Bag[];
  beans: Bean[];
  grinders: Grinder[];
  inRange: InRange;
  refStop: number;
}): GrindAnalysis | null {
  const ofBean = shots.filter((s) => s.beanId === beanId);
  const newestFirst = [...ofBean].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const grinder = currentGrinder(newestFirst, grinders);
  if (!grinder) return null;
  const sameDial = (s: Shot) => sameNumbering(grinder, s.createdAt);
  // השוטים החנוקים נחוצים לקיר הדק, ולכן מסוננים רק אחרי זה
  const rawShots = newestFirst.filter((s) => s.grinderId === grinder.id && sameDial(s));
  const usable = analyzable(rawShots).filter((s) => s.grindSetting > 0 && s.rating > 0);
  const byGrind = new Map<number, Shot[]>();
  for (const s of usable) {
    const list = byGrind.get(s.grindSetting);
    if (list) list.push(s);
    else byGrind.set(s.grindSetting, [s]);
  }
  // פחות משתי דרגות = לא שינית טחינה, ואין מה להשוות
  if (byGrind.size < 2) return null;

  const bagMap = new Map(bags.map((b) => [b.id, b]));
  const points = usable.flatMap((shot) => {
    const sec = comparableSec(shot, refStop);
    return sec === null ? [] : [{ shot, sec }];
  });

  // ---- שורות הטבלה ----
  const currentGrind = usable[0]?.grindSetting;
  const rows: GrindRow[] = [...byGrind.entries()]
    .map(([grindSetting, list]) => {
      const withTime = list.filter((s) => s.brewTimeSec > 0);
      const times = withTime.map((s) => s.brewTimeSec);
      const ratings = list.map((s) => s.rating);
      const judged = list.filter((s) => inRange(s) !== null);
      const inTarget = judged.filter((s) => inRange(s) && s.rating >= TARGET_RATING).length;
      return {
        grindSetting,
        shots: list.length,
        avgRating: round1(mean(ratings)),
        ratingStdev: stdev(ratings),
        avgTimeSec: times.length ? round1(mean(times)) : null,
        minTimeSec: times.length ? Math.min(...times) : null,
        maxTimeSec: times.length ? Math.max(...times) : null,
        avgRatio: withTime.length ? round1(mean(withTime.map((s) => shotRatio(s)))) : null,
        excellentPct: Math.round((list.filter((s) => s.rating >= TARGET_RATING).length / list.length) * 100),
        inTargetPct: judged.length ? Math.round((inTarget / judged.length) * 100) : null,
        judgedShots: judged.length,
        isCurrent: grindSetting === currentGrind,
      };
    })
    // דק→גס. זו הקריאה הטבעית של הסקאלה: למעלה חונקים, למטה זורם מהר
    .sort((a, b) => a.grindSetting - b.grindSetting);

  // ---- כמה שניות שווה צעד טחינה ----
  const response = learnGrinderResponse(shots.filter(sameDial), grinder, bags, refStop);

  // ---- מי טובה יותר ----
  const verdict = compareTopTwo(rows);

  // ---- השוט הכי טוב, והאזור שבו נחתו הטובים ----
  const best = pickBestShot(usable, inRange, bagMap);
  const sweetSpot = findSweetSpot(points);
  const winningTime = findWinningTime(points);

  const floor = chokeFloor(rawShots);
  return {
    beanName: beans.find((b) => b.id === beanId)?.name ?? 'פולים שנמחקו',
    grinderName: grinder.name,
    totalShots: usable.length,
    untimed: usable.length - points.length,
    rows,
    response,
    verdict,
    best,
    sweetSpot,
    winningTime,
    floor,
    points,
    conclusions: buildConclusions({ rows, response, verdict, best, sweetSpot, winningTime, floor, refStop }),
  };
}

// ---- זמן החילוץ המנצח ----
// מחלקים את כל השוטים לרצועות זמן ומשווים את הדירוג הממוצע ביניהן.
// הרצועות נגזרות מהטווח שלך בפועל ולא מסולם קבוע: מי שכל השוטים שלו
// בין 29 ל-36 היה מקבל מסולם קבוע רצועה אחת ותשובה ריקה.
const TARGET_BAND_SEC = 3; // רוחב רצועה מבוקש
const MAX_BANDS = 4;
const MIN_BAND_SHOTS = 3;

type TimedShot = { shot: Shot; sec: number };

function findWinningTime(timed: TimedShot[]): WinningTime | null {
  if (timed.length < 4) return null;
  const times = timed.map((p) => p.sec);
  const lo = Math.min(...times);
  const hi = Math.max(...times);
  const span = hi - lo;
  if (span < 2) return null; // כל השוטים באותו זמן — אין מה להשוות

  const count = Math.max(2, Math.min(MAX_BANDS, Math.round(span / TARGET_BAND_SEC)));
  const width = span / count;
  const buckets: Shot[][] = Array.from({ length: count }, () => []);
  for (const p of timed) {
    const idx = Math.min(count - 1, Math.floor((p.sec - lo) / width));
    buckets[idx].push(p.shot);
  }

  const bands: TimeBand[] = buckets
    .map((list, i) => {
      if (list.length < MIN_BAND_SHOTS) return null;
      const grinds = list.map((s) => s.grindSetting);
      const counts = new Map<number, number>();
      for (const g of grinds) counts.set(g, (counts.get(g) ?? 0) + 1);
      const ratings = list.map((s) => s.rating);
      return {
        // גבולות מעוגלים לשנייה — רצועה של 29.4–32.7 אינה הוראה שאפשר לפעול לפיה
        from: Math.round(lo + i * width),
        to: Math.round(lo + (i + 1) * width),
        shots: list.length,
        avgRating: round1(mean(ratings)),
        ratingStdev: stdev(ratings),
        grindMode: [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0],
        grindMin: Math.min(...grinds),
        grindMax: Math.max(...grinds),
        grindMajority: Math.max(...counts.values()) * 2 > list.length,
      };
    })
    .filter((b): b is TimeBand => b !== null)
    .sort((a, b) => b.avgRating - a.avgRating);

  if (bands.length === 0) return null;
  const [bestBand, runnerUp = null] = bands;
  const se = runnerUp ? gapError(bestBand, runnerUp) : 0;
  // מעוגל, כי 9.0-8.6 ו-8.1-7.7 לא יוצאים אותו מספר במחשב
  const delta = runnerUp ? round1(bestBand.avgRating - runnerUp.avgRating) : 0;
  const needed = Math.max(MIN_RATING_GAP, SE_MULTIPLIER * se);
  return {
    bands,
    best: bestBand,
    runnerUp,
    decisive: !!runnerUp && delta > needed,
    delta,
    se: round1(se),
    needed,
  };
}

// ---- האזור המנצח ----
// לא נקודה אחת אלא טווח: באיזו טחינה ובאיזה זמן נחתו השוטים הטובים.
// הסף הוא 8+, ואם אין מספיק כאלה יורדים לשלושת הטובים ביותר — כדי
// שהתשובה תהיה קיימת גם למי שעדיין לא הגיע ל-8.
function findSweetSpot(timed: TimedShot[]): SweetSpot | null {
  if (timed.length < 3) return null;
  const sorted = [...timed].sort((a, b) => b.shot.rating - a.shot.rating);
  const top = sorted[0].shot.rating;
  // הסף הוא הרמה העליונה שלך, לא "טוב" באופן כללי: 8+ על יומן שכולו 8–10
  // מחזיר כמעט הכול, וטווח שמכיל את כל השוטים אינו אזור מנצח אלא הרשימה.
  let picked = sorted.filter((p) => p.shot.rating >= Math.max(TARGET_RATING, top - 1));
  // עדיין רוב היומן? מעלים לרמה העליונה בלבד
  if (picked.length > timed.length * 0.6) {
    const tighter = sorted.filter((p) => p.shot.rating >= top);
    if (tighter.length >= 2) picked = tighter;
  }
  // כולל כל מי שדורג כמו השלישי: הכרטיס אומר "שוטים 7+", ולכן אף אחד מהם לא נשמט
  if (picked.length < 3) picked = sorted.filter((p) => p.shot.rating >= sorted[2].shot.rating);
  if (picked.length < 2) return null;

  const grinds = picked.map((p) => p.shot.grindSetting);
  const times = picked.map((p) => Math.round(p.sec));
  const counts = new Map<number, number>();
  for (const g of grinds) counts.set(g, (counts.get(g) ?? 0) + 1);
  const grindMode = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];

  return {
    shots: picked.length,
    minRating: Math.min(...picked.map((p) => p.shot.rating)),
    grindMin: Math.min(...grinds),
    grindMax: Math.max(...grinds),
    grindMode,
    grindMajority: counts.get(grindMode)! * 2 > picked.length,
    timeMin: Math.min(...times),
    timeMax: Math.max(...times),
    timeAvg: round1(mean(times)),
  };
}

// המטחנה של השוט החדש ביותר בפולים האלה שהמטחנה שלו עדיין קיימת.
// מספרים של שתי מטחנות לא משווים
function currentGrinder(newestFirst: Shot[], grinders: Grinder[]): Grinder | undefined {
  for (const s of newestFirst) {
    const grinder = grinders.find((g) => g.id === s.grinderId);
    if (grinder) return grinder;
  }
  return undefined;
}

// השוואת שתי הדרגות המדורגות הכי גבוה. הפער נחשב אמיתי רק אם הוא עובר
// גם את שגיאת התקן המשולבת וגם רצפה מוחלטת — מדגם גדול הופך כל פער
// למובהק סטטיסטית, וזה לא אומר שמרגישים אותו בכוס.
function compareTopTwo(rows: GrindRow[]): GrindVerdict | null {
  const eligible = rows.filter((r) => r.shots >= MIN_SHOTS_PER_GRIND);
  if (eligible.length < 2) return null;
  const [a, b] = [...eligible].sort((x, y) => y.avgRating - x.avgRating);
  const se = gapError(a, b);
  const delta = round1(a.avgRating - b.avgRating);
  return {
    decisive: delta >= MIN_RATING_GAP && delta > SE_MULTIPLIER * se,
    best: a.grindSetting,
    other: b.grindSetting,
    deltaRating: delta,
    se: round1(se),
    needed: SE_MULTIPLIER * se,
    bestInTargetPct: a.inTargetPct,
    otherInTargetPct: b.inTargetPct,
  };
}

// הדירוג דחוס בקצה העליון, ולכן שובר השוויון הראשון הוא הזמן: מבין שני
// שוטי 10, זה שנחת בטווח הוא זה שאפשר לחזור עליו.
function pickBestShot(shots: Shot[], inRange: InRange, bagMap: Map<string, Bag>): BestShotPick | null {
  if (shots.length === 0) return null;
  const scored = shots.map((s) => ({ s, off: inRange(s) ? 0 : 1 }));
  scored.sort((x, y) =>
    y.s.rating - x.s.rating
    || x.off - y.off
    || y.s.createdAt.localeCompare(x.s.createdAt));
  const shot = scored[0].s;
  return { shot, roastAge: roastAgeDays(shot, bagMap.get(shot.bagId)) };
}

// ---- המסקנה ----
// נגזרת מהמספרים, לא טקסט קבוע. כשאין הכרעה זה נאמר במפורש — זו מסקנה
// ולא היעדר מסקנה.
function buildConclusions({
  rows, response, verdict, best, sweetSpot, winningTime, floor, refStop,
}: {
  rows: GrindRow[];
  response: GrinderResponse | null;
  verdict: GrindVerdict | null;
  best: BestShotPick | null;
  sweetSpot: SweetSpot | null;
  winningTime: WinningTime | null;
  floor: number | null;
  refStop: number;
}): string[] {
  const out: string[] = [];
  const at = `(זמן מתוקן ל-${refStop} גרם)`;
  const needed = winningTime && `כדי להכריז צריך פער גדול מ-${winningTime.needed.toFixed(2)}.`;

  if (winningTime) {
    const w = winningTime.best;
    const grindPart = w.grindMin === w.grindMax
      ? `טחינה ${w.grindMin}`
      : `טחינה ${w.grindMin}–${w.grindMax}${w.grindMajority ? `, רובם ${w.grindMode}` : ''}`;
    if (winningTime.decisive && winningTime.runnerUp) {
      out.push(
        `זמן החילוץ המנצח שלך: ${w.from}–${w.to} שניות ${at}, דירוג ממוצע ${w.avgRating.toFixed(1)} `
        + `(${w.shots} שוטים, ${grindPart}). הרצועה הבאה אחריה, ${winningTime.runnerUp.from}–`
        + `${winningTime.runnerUp.to} שניות, מקבלת ${winningTime.runnerUp.avgRating.toFixed(1)} — `
        + `פער של ${winningTime.delta.toFixed(1)} נקודות. ${needed}`,
      );
    } else if (winningTime.runnerUp) {
      out.push(
        `הרצועה הטובה ביותר בזמן החילוץ היא ${w.from}–${w.to} שניות ${at}, בדירוג ${w.avgRating.toFixed(1)} `
        + `(${w.shots} שוטים, ${grindPart}), אבל היא לא נפרדת מ-${winningTime.runnerUp.from}–`
        + `${winningTime.runnerUp.to} שניות: הפער ${winningTime.delta.toFixed(1)}. ${needed} `
        + `הזמן לבדו עדיין לא מסביר את הדירוג אצלך.`,
      );
    } else {
      out.push(
        `רק ברצועה אחת, ${w.from}–${w.to} שניות, יש לפחות ${MIN_BAND_SHOTS} שוטים שאפשר להשוות. אין רצועה שנייה להשוות אליה.`,
      );
    }
  }

  if (sweetSpot) {
    const grindPart = sweetSpot.grindMin === sweetSpot.grindMax
      ? `טחינה ${sweetSpot.grindMin}`
      : `טחינה ${sweetSpot.grindMin}–${sweetSpot.grindMax}${sweetSpot.grindMajority ? ` (רובם על ${sweetSpot.grindMode})` : ''}`;
    const timePart = sweetSpot.timeMin === sweetSpot.timeMax
      ? `${sweetSpot.timeMin} שניות`
      : `${sweetSpot.timeMin}–${sweetSpot.timeMax} שניות`;
    out.push(
      `${sweetSpot.shots} השוטים הטובים שלך (${sweetSpot.minRating}+) יצאו ב${grindPart}, `
      + `בזמן של ${timePart} ${at}, בממוצע ${sweetSpot.timeAvg}.`,
    );
  }

  if (verdict?.decisive) {
    out.push(
      `טחינה ${verdict.best} עדיפה על ${verdict.other} בפער של ${verdict.deltaRating} נקודות — `
      + `גדול מספיק כדי לא להיות מקרה (פי שניים משגיאת המדידה: ${verdict.needed.toFixed(2)}). זו הדרגה לחזור אליה.`,
    );
  } else if (verdict) {
    out.push(
      `אין הכרעה בין טחינה ${verdict.best} ל-${verdict.other}: ההפרש ${verdict.deltaRating} נקודות `
      + `קטן מדי. צריך יותר מפי שניים משגיאת המדידה (${verdict.needed.toFixed(2)}) וגם ${MIN_RATING_GAP} לפחות. מהשוטים האלה אי אפשר לדעת אם אחת מהן טובה יותר.`,
    );
  }

  // ההצלבה המעניינת: מי שמנצחת בדירוג לא בהכרח מנצחת בחזרתיות
  const enoughJudged = (grind: number) =>
    rows.some((r) => r.grindSetting === grind && r.judgedShots >= MIN_JUDGED_SHOTS);
  if (verdict && verdict.bestInTargetPct !== null && verdict.otherInTargetPct !== null
      && enoughJudged(verdict.best) && enoughJudged(verdict.other)
      && verdict.bestInTargetPct + 15 < verdict.otherInTargetPct) {
    out.push(
      `שים לב להיפוך: טחינה ${verdict.other} נוחתת בטווח עם דירוג 8+ ב-${verdict.otherInTargetPct}% `
      + `מהפעמים מול ${verdict.bestInTargetPct}% בטחינה ${verdict.best}. היא פחות מרשימה בשיא `
      + `ויותר צפויה — ולזה קוראים עקביות.`,
    );
  }

  if (response) {
    out.push(
      `כל צעד דק יותר מאריך אצלך את זמן החליטה בערך ב-${round1(response.secPerStep)} שניות `
      + `(${response.shots} שוטים על המטחנה הזו). ההמלצות משתמשות באותו מספר.`,
    );
  } else {
    out.push(NO_RESPONSE_TEXT);
  }

  if (floor !== null) {
    out.push(`הקיר הדק שלך בפולים האלה הוא ${floor} — שם המכונה נחנקה. אין טעם לרדת לשם או מתחת.`);
  }

  if (best && best.roastAge !== null) {
    const row = rows.find((r) => r.grindSetting === best.shot.grindSetting);
    out.push(
      `השוט הטוב ביותר יצא בטחינה ${best.shot.grindSetting} ביום ${best.roastAge} מהקלייה`
      + `${row && row.shots >= MIN_SHOTS_PER_GRIND ? '' : ` — אבל יש פחות מ-${MIN_SHOTS_PER_GRIND} שוטים בדרגה הזו, כך שהוא עדיין לא הוכחה`}.`,
    );
  }

  return out;
}

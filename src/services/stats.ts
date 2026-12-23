import { shotRatio, type Bag, type Bean, type Shot } from '../domain/types';
import { analyzable } from './shotFilter';
import type { InRange } from './coffee/context';

// שירות סטטיסטיקה: חישובי Dashboard, צריכת פולים ועלות לשוט.
//
// מדדי איכות (דירוג, עקביות, "בחלון היעד") מסננים שוטים פסולים וחנוקים.
// computeBagUsage מכוון לא מסנן: הקפה של שוט שנחנק באמת יצא מהשקית,
// והמלאי חייב לדעת את זה.

export interface BagUsage {
  bag: Bag;
  shotsCount: number;
  gramsUsed: number;
  gramsLeft: number;
  costPerShot: number | null;
}

export function computeBagUsage(bag: Bag, shots: Shot[]): BagUsage {
  const bagShots = shots.filter((s) => s.bagId === bag.id);
  const gramsUsed = bagShots.reduce((a, s) => a + s.doseGrams, 0);
  const gramsLeft = Math.max(0, bag.weightGrams - gramsUsed);
  const costPerShot =
    bag.price !== null && bag.weightGrams > 0 && bagShots.length > 0
      ? (bag.price * (gramsUsed / bag.weightGrams)) / bagShots.length
      : null;
  return { bag, shotsCount: bagShots.length, gramsUsed, gramsLeft, costPerShot };
}

export interface MonthlyStats {
  month: string; // "2026-07"
  shots: number;
  avgRating: number | null; // null = אין בחודש שוט שנכנס לחישוב
}

export function monthlyBreakdown(shots: Shot[]): MonthlyStats[] {
  const byMonth = new Map<string, Shot[]>();
  for (const s of shots) {
    const month = s.createdAt.slice(0, 7);
    const arr = byMonth.get(month) ?? [];
    arr.push(s);
    byMonth.set(month, arr);
  }
  return [...byMonth.entries()]
    .map(([month, arr]) => {
      const rated = analyzable(arr);
      return {
        month,
        shots: arr.length,
        avgRating: rated.length ? rated.reduce((a, s) => a + s.rating, 0) / rated.length : null,
      };
    })
    .sort((a, b) => a.month.localeCompare(b.month));
}

export interface BeanComparison {
  bean: Bean;
  shots: number;
  avgRating: number;
  bestRating: number;
  avgRatio: number;
  avgTime: number;
}

export function compareBeans(beans: Bean[], shots: Shot[]): BeanComparison[] {
  const rated = analyzable(shots);
  return beans
    .map((bean) => {
      const beanShots = rated.filter((s) => s.beanId === bean.id);
      if (beanShots.length === 0) return null;
      return {
        bean,
        shots: beanShots.length,
        avgRating: beanShots.reduce((a, s) => a + s.rating, 0) / beanShots.length,
        bestRating: Math.max(...beanShots.map((s) => s.rating)),
        avgRatio: beanShots.reduce((a, s) => a + shotRatio(s), 0) / beanShots.length,
        avgTime: beanShots.reduce((a, s) => a + s.brewTimeSec, 0) / beanShots.length,
      };
    })
    .filter((b): b is BeanComparison => b !== null)
    .sort((a, b) => b.avgRating - a.avgRating);
}

export function topShots(shots: Shot[], n: number, worst = false): Shot[] {
  const sorted = analyzable(shots).sort((a, b) =>
    worst ? a.rating - b.rating : b.rating - a.rating,
  );
  return sorted.slice(0, n);
}

// זיהוי מגמה בתוך השקית האחרונה: עד 10 השוטים האחרונים שלה מול אלה שלפניהם.
// לא חוצים שקיות: שוטי הכיול של שקית חדשה מול סוף השקית הקודמת נראו כמו ירידה.
export interface Trend {
  direction: 'up' | 'down' | 'stable' | 'insufficient';
  recentAvg: number;
  previousAvg: number;
}

// ===== בטווח היעד ("הדופק שלך") =====
// שוט "בטווח היעד" = גם הזרימה בטווח שהמנוע שופט לפיו, וגם דירוג מצוין.
// לא רק שוט טוב במקרה, אלא שוט מכוון שהצליח. הטווח מגיע מ-makeInRange.

export const TARGET_RATING = 8;

// ===== סיכום שבועי =====
// שבוע ישראלי: ראשון–שבת, בזמן מקומי.

export function weekStart(d: Date): Date {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  x.setDate(x.getDate() - x.getDay());
  return x;
}

export interface WeeklySummary {
  start: Date;
  end: Date; // לא כולל (תחילת השבוע הבא)
  count: number;
  avgRating: number | null;
  bestShot: Shot | null;
  days: number[]; // שוטים לכל יום, א'–ש'
  dayAvgRatings: (number | null)[]; // דירוג ממוצע לכל יום
  daysWithCoffee: number;
  prevCount: number;
  prevAvg: number | null;
  // הדופק שלך: אחוז השוטים בטווח היעד (זמן בטווח + דירוג 8+), מתוך measurable
  measurable: number; // שוטים שאפשר לשפוט את הזמן שלהם
  inTargetCount: number;
  inTargetPct: number | null;
  prevInTargetPct: number | null;
}

// offset=0 → השבוע הנוכחי, 1 → שעבר, וכן הלאה
export function weeklySummary(
  rawShots: Shot[],
  offset = 0,
  inRange: InRange = () => null,
): WeeklySummary {
  const shots = analyzable(rawShots);
  const start = weekStart(new Date());
  start.setDate(start.getDate() - 7 * offset);
  const end = new Date(start);
  end.setDate(end.getDate() + 7);
  const prevStart = new Date(start);
  prevStart.setDate(prevStart.getDate() - 7);

  const within = (s: Shot, a: Date, b: Date) => {
    const t = new Date(s.createdAt);
    return t >= a && t < b;
  };
  const wk = shots.filter((s) => within(s, start, end));
  const prev = shots.filter((s) => within(s, prevStart, start));

  const days = Array(7).fill(0) as number[];
  const sums = Array(7).fill(0) as number[];
  const cnts = Array(7).fill(0) as number[];
  for (const s of wk) {
    const d = new Date(s.createdAt).getDay();
    days[d] += 1;
    if (s.rating > 0) { sums[d] += s.rating; cnts[d] += 1; }
  }
  const rated = wk.filter((s) => s.rating > 0);
  const prevRated = prev.filter((s) => s.rating > 0);
  // שוט בלי עצירה מדודה לא נספר לא כהצלחה ולא ככישלון
  const pulse = (list: Shot[]) => {
    const measurable = list.filter((s) => inRange(s) !== null);
    const hits = measurable.filter((s) => inRange(s) && s.rating >= TARGET_RATING).length;
    return {
      measurable: measurable.length, hits,
      pct: measurable.length ? Math.round((hits / measurable.length) * 100) : null,
    };
  };
  const now = pulse(wk);
  return {
    start,
    end,
    count: wk.length,
    avgRating: rated.length ? rated.reduce((a, s) => a + s.rating, 0) / rated.length : null,
    bestShot: rated.length ? [...rated].sort((a, b) => b.rating - a.rating)[0] : null,
    days,
    dayAvgRatings: cnts.map((c, i) => (c ? sums[i] / c : null)),
    daysWithCoffee: days.filter(Boolean).length,
    prevCount: prev.length,
    prevAvg: prevRated.length ? prevRated.reduce((a, s) => a + s.rating, 0) / prevRated.length : null,
    measurable: now.measurable,
    inTargetCount: now.hits,
    inTargetPct: now.pct,
    prevInTargetPct: pulse(prev).pct,
  };
}

// כמה שבועות אחורה יש נתונים (לגבולות הדפדוף במסך הסיכום)
export function weeksBackWithData(shots: Shot[]): number {
  if (shots.length === 0) return 0;
  const oldest = shots.reduce((m, s) => (s.createdAt < m ? s.createdAt : m), shots[0].createdAt);
  const cur = weekStart(new Date()).getTime();
  const old = weekStart(new Date(oldest)).getTime();
  return Math.max(0, Math.round((cur - old) / (7 * 86400000)));
}

export function ratingTrend(rawNewestFirst: Shot[]): Trend {
  const bagId = rawNewestFirst[0]?.bagId;
  const shotsNewestFirst = analyzable(rawNewestFirst).filter((s) => s.bagId === bagId);
  if (shotsNewestFirst.length < 6) {
    return { direction: 'insufficient', recentAvg: 0, previousAvg: 0 };
  }
  const half = Math.min(10, Math.floor(shotsNewestFirst.length / 2));
  const recent = shotsNewestFirst.slice(0, half);
  const previous = shotsNewestFirst.slice(half, half * 2);
  const recentAvg = recent.reduce((a, s) => a + s.rating, 0) / recent.length;
  const previousAvg = previous.reduce((a, s) => a + s.rating, 0) / previous.length;
  const diff = recentAvg - previousAvg;
  return {
    direction: diff > 0.4 ? 'up' : diff < -0.4 ? 'down' : 'stable',
    recentAvg,
    previousAvg,
  };
}

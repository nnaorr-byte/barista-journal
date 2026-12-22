import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/database';
import {
  shotRatio, shotFlowRate,
  type Bag, type Bean, type DialInSession, type Grinder, type Shot,
} from '../domain/types';
import { BarChart, LineChart, ScatterChart, Histogram, type Point, type ScatterPoint } from './charts';
import { CountUp, Field, StatTile, EmptyState, ScreenSkeleton } from './components';
import { computeWinningWindow, shotAgeRatings } from '../services/freshness';
import { auditAllAdvice } from '../services/adviceAudit';
import { analyzeRecurringProblems } from '../services/recurringProblems';
import { analyzable } from '../services/shotFilter';
import { formatDateTime, shotWeights } from './labels';
import { DashboardScreen } from './DashboardScreen';
import { GrindAnalysisCard } from './GrindAnalysisCard';
import { BeanIcon, BrainIcon, BulbIcon, ChartIcon, CoinIcon, CupIcon, FlameIcon, GearIcon, GiftIcon, LeafIcon, MedalIcon, ScaleIcon, SettingsIcon, StarIcon, TargetIcon, TasteIcon, TimerIcon, TrendIcon, TrophyIcon } from './icons';

// ===== Coffee Shot Analytics =====
// ניתוח ויזואלי של איכות ועקביות ההכנה, מהנתונים הקיימים בלבד.

const GOOD_RATING = 8; // סף "שוט מצוין"

// תג לכרטיס שמתעלם ממסנן הפולים בכוונה — הוא מודד אותך, לא את השקית.
// מוצג רק כשהמסנן פעיל, אחרת אין לו מה להבחין ממנו.
function AllTimeBadge({ on }: { on: boolean }) {
  return on ? <span className="badge" style={{ marginInlineStart: 6 }}>כל הזמנים</span> : null;
}

// קטגוריות לסינון מסך הניתוח — מקבצות את הכרטיסים לפי כוונה.
// "מבט על" (ה-Dashboard לשעבר) היא קטגוריה כאן — מסך נתונים אחד, לא שניים.
type AnalyticsCat = 'overview' | 'quality' | 'trends' | 'grind' | 'consistency' | 'cost' | 'all';
const ANALYTICS_CATS: { value: AnalyticsCat; label: string }[] = [
  { value: 'overview', label: 'מבט על' },
  { value: 'quality', label: 'איכות' },
  { value: 'trends', label: 'מגמות' },
  { value: 'grind', label: 'טחינה' },
  { value: 'consistency', label: 'עקביות' },
  { value: 'cost', label: 'עלות' },
  { value: 'all', label: 'הכל' },
];

function movingAvg(values: number[], window = 5): (number | null)[] {
  return values.map((_, i) => {
    if (i < window - 1) return null;
    const slice = values.slice(i - window + 1, i + 1);
    return Math.round((slice.reduce((a, b) => a + b, 0) / window) * 100) / 100;
  });
}

function mean(xs: number[]): number {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
}

function stddev(xs: number[]): number {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  return Math.sqrt(mean(xs.map((x) => (x - m) ** 2)));
}

// ציון עקביות 0–100: כמה צמודים השוטים זה לזה בזמן חליטה וביחס.
// CV (סטיית תקן יחסית) של 5% ≈ ציון 85, של 20% ≈ ציון 40.
function consistencyScore(shots: Shot[]): number | null {
  const valid = shots.filter((s) => s.brewTimeSec > 0 && s.doseGrams > 0);
  if (valid.length < 4) return null;
  const times = valid.map((s) => s.brewTimeSec);
  const ratios = valid.map((s) => shotRatio(s));
  const cvTime = stddev(times) / mean(times);
  const cvRatio = stddev(ratios) / mean(ratios);
  const score = 100 - ((cvTime + cvRatio) / 2) * 300;
  return Math.max(0, Math.min(100, Math.round(score)));
}

interface Insight {
  icon: string;
  text: string;
}

// ===== מפת חום: טחינה × זמן — "האזור החם" שלך =====
const TIME_BUCKETS = [
  { label: '<22', test: (t: number) => t < 22 },
  { label: '22–25', test: (t: number) => t >= 22 && t < 25 },
  { label: '25–28', test: (t: number) => t >= 25 && t < 28 },
  { label: '28–32', test: (t: number) => t >= 28 && t <= 32 },
  { label: '32+', test: (t: number) => t > 32 },
];

function GrindTimeHeatmap({ shots }: { shots: Shot[] }) {
  const withGrind = shots.filter((s) => s.grindSetting > 0 && s.brewTimeSec > 0);
  if (withGrind.length < 4) return null;

  const grindValues = [...new Set(withGrind.map((s) => s.grindSetting))].sort((a, b) => b - a);
  if (grindValues.length < 2) return null;

  const cells = grindValues.map((g) =>
    TIME_BUCKETS.map((b) => {
      const inCell = withGrind.filter((s) => s.grindSetting === g && b.test(s.brewTimeSec));
      return inCell.length
        ? { avg: mean(inCell.map((s) => s.rating)), count: inCell.length }
        : null;
    }),
  );

  return (
    <div className="card">
      <h2><FlameIcon size={20} /> מפת חום: טחינה × זמן</h2>
      <p className="muted small" style={{ marginTop: 0 }}>
        כל תא = דירוג ממוצע. כהה יותר = טעים יותר. חפש את "האזור החם" שלך.
      </p>
      <div style={{ overflowX: 'auto' }}>
        <table className="data" style={{ minWidth: 320 }}>
          <thead>
            <tr>
              <th>טחינה \ זמן</th>
              {TIME_BUCKETS.map((b) => <th key={b.label} style={{ textAlign: 'center' }}>{b.label}s</th>)}
            </tr>
          </thead>
          <tbody>
            {grindValues.map((g, gi) => (
              <tr key={g}>
                <td style={{ fontWeight: 700 }}>{g}</td>
                {cells[gi].map((cell, ci) => (
                  <td key={ci} style={{ textAlign: 'center' }}>
                    {cell ? (
                      <span
                        title={`${cell.count} שוטים`}
                        style={{
                          display: 'inline-block',
                          minWidth: 42,
                          padding: '5px 6px',
                          borderRadius: 8,
                          fontWeight: 700,
                          /* מקסימום 45% — מעבר לזה הטקסט טובע ברקע הענברי */
                          background: `color-mix(in srgb, var(--accent) ${Math.round((cell.avg / 10) * 45)}%, transparent)`,
                        }}
                      >
                        {cell.avg.toFixed(1)}
                        <span style={{ fontWeight: 400, opacity: 0.85 }}> ×{cell.count}</span>
                      </span>
                    ) : (
                      <span className="muted">—</span>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ===== היסטוריית סשני כיול =====
// beanId מסנן את הסשנים לפי הפולים של השקית שכוילה. רשימת השוטים
// נשארת מלאה — היא משמשת רק לספירת השוטים בתוך כל סשן.
function DialInHistory({ sessions: allSessions, shots, bags, beans, beanId = '' }: {
  sessions: DialInSession[];
  shots: Shot[];
  bags: Bag[];
  beans: Bean[];
  beanId?: string;
}) {
  const bagMap = new Map(bags.map((b) => [b.id, b]));
  const beanMap = new Map(beans.map((b) => [b.id, b]));
  const sessions = beanId
    ? allSessions.filter((s) => bagMap.get(s.bagId)?.beanId === beanId)
    : allSessions;
  if (sessions.length === 0) return null;
  const sorted = [...sessions].sort((a, b) => b.startedAt.localeCompare(a.startedAt));

  const statusLabel = (s: DialInSession) =>
    s.status === 'dialed-in' ? { text: '✓ מכויל', cls: 'good' }
    : s.status === 'active' ? { text: 'פעיל', cls: 'accent' }
    : { text: 'ננטש', cls: 'warn' };

  // האם אתה מתכייל מהר יותר? ממוצע שוטים-עד-כיול, ראשונים מול אחרונים
  const dialed = sorted.filter((s) => s.status === 'dialed-in').reverse(); // ישן→חדש
  const shotsToDialed = dialed.map((s) => {
    const sessionShots = shots.filter((x) => x.dialInSessionId === s.id);
    return sessionShots.length;
  });
  let speedInsight: string | null = null;
  if (shotsToDialed.length >= 4) {
    const half = Math.floor(shotsToDialed.length / 2);
    const early = mean(shotsToDialed.slice(0, half));
    const late = mean(shotsToDialed.slice(half));
    if (early - late >= 0.8) {
      speedInsight = `אתה מתכייל מהר יותר: בעבר נדרשו לך בממוצע ${early.toFixed(1)} שוטים לכיול, היום ${late.toFixed(1)}. הניסיון עובד!`;
    }
  }

  return (
    <div className="card">
      <h2><SettingsIcon size={20} /> סשני הכיול שלי</h2>
      {speedInsight && <p className="small" style={{ color: 'var(--good)' }}>📈 {speedInsight}</p>}
      {sorted.slice(0, 8).map((s) => {
        const sessionShots = shots.filter((x) => x.dialInSessionId === s.id);
        const bag = bagMap.get(s.bagId);
        const bean = bag ? beanMap.get(bag.beanId) : null;
        const best = s.bestShotId ? shots.find((x) => x.id === s.bestShotId) : null;
        const st = statusLabel(s);
        return (
          <div key={s.id} className="shot-item" style={{ cursor: 'default' }}>
            <div style={{ flex: 1 }}>
              <div>
                {bean?.name ?? 'פולים'} <span className={`badge ${st.cls}`}>{st.text}</span>
              </div>
              <div className="muted small">
                {new Date(s.startedAt).toLocaleDateString('he-IL')} · {sessionShots.length} שוטים בסשן
                {best && ` · השוט המנצח: ${best.rating}/10 (טחינה ${best.grindSetting}, ${best.brewTimeSec} שניות)`}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ===== דשבורד עלויות =====
const CAFE_ESPRESSO_PRICE = 12; // ₪ — הנחת מחיר אספרסו ממוצע בבית קפה

// beanId: מסנן הפולים של המסך. ריק = כל הפולים. כשהוא מסונן — גם השוטים
// וגם השקיות מצומצמות לאותם פולים, כך ש"הושקע בפולים" מדבר על אותה שקית.
function CostDashboard({ shots: allShots, bags: allBags, beans, beanId = '' }: {
  shots: Shot[]; bags: Bag[]; beans: Bean[]; beanId?: string;
}) {
  const beanMap = new Map(beans.map((b) => [b.id, b]));
  const bags = beanId ? allBags.filter((b) => b.beanId === beanId) : allBags;
  const shots = beanId ? allShots.filter((s) => s.beanId === beanId) : allShots;
  const scopeName = beanId ? beanMap.get(beanId)?.name ?? 'פולים שנמחקו' : null;
  const bagMap = new Map(bags.map((b) => [b.id, b]));
  const pricedShots = shots.filter((s) => {
    const bag = bagMap.get(s.bagId);
    return bag && bag.price !== null && bag.weightGrams > 0;
  });
  if (pricedShots.length < 2) {
    if (!beanId) return null;
    return (
      <div className="card">
        <h2><CoinIcon size={20} /> עלויות הקפה שלי — {scopeName}</h2>
        <p className="muted small">
          אין מספיק שוטים עם מחיר בפולים האלה ({pricedShots.length}). הזן מחיר לשקית
          במסך הפולים, או בחר "כל הפולים יחד" כדי לראות את התמונה המלאה.
        </p>
      </div>
    );
  }

  const shotCost = (s: Shot) => {
    const bag = bagMap.get(s.bagId)!;
    return (bag.price! / bag.weightGrams) * s.doseGrams;
  };
  const totalConsumed = pricedShots.reduce((a, s) => a + shotCost(s), 0);
  const avgCost = totalConsumed / pricedShots.length;
  const totalBagSpend = bags.filter((b) => b.price !== null).reduce((a, b) => a + b.price!, 0);
  const savings = pricedShots.length * CAFE_ESPRESSO_PRICE - totalConsumed;

  // הפולים הכי משתלמים: ₪ שנצרך מכל סוג פולים ÷ מספר השוטים המצוינים (8+).
  // נמוך = משתלם — כל שוט מעולה מהפולים האלה עלה לך פחות.
  const byBean = new Map<string, { cost: number; excellent: number; total: number }>();
  for (const s of pricedShots) {
    const beanId = bagMap.get(s.bagId)!.beanId;
    const e = byBean.get(beanId) ?? { cost: 0, excellent: 0, total: 0 };
    e.cost += shotCost(s);
    e.total += 1;
    if (s.rating >= 8) e.excellent += 1;
    byBean.set(beanId, e);
  }
  const beanValue = [...byBean.entries()]
    .map(([beanId, e]) => ({
      beanId,
      name: beanMap.get(beanId)?.name ?? 'פולים שנמחקו',
      costPerExcellent: e.excellent > 0 ? e.cost / e.excellent : null,
      hitRate: Math.round((e.excellent / e.total) * 100),
      excellent: e.excellent,
      total: e.total,
    }))
    .filter((x): x is typeof x & { costPerExcellent: number } => x.costPerExcellent !== null)
    .sort((a, b) => a.costPerExcellent - b.costPerExcellent);

  // פילוח חודשי
  const byMonth = new Map<string, number>();
  for (const s of pricedShots) {
    const month = s.createdAt.slice(0, 7);
    byMonth.set(month, (byMonth.get(month) ?? 0) + shotCost(s));
  }
  const monthly = [...byMonth.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .slice(-6)
    .map(([month, cost]) => ({ label: month, value: Math.round(cost) }));

  return (
    <div className="card">
      <h2><CoinIcon size={20} /> עלויות הקפה שלי{scopeName ? ` — ${scopeName}` : ''}</h2>
      <div className="stat-grid">
        <StatTile value={<CountUp value={avgCost} decimals={1} prefix="₪" />} label="עלות לשוט" />
        <StatTile value={<CountUp value={totalConsumed} decimals={0} prefix="₪" />} label="קפה שנצרך" />
        <StatTile value={<CountUp value={totalBagSpend} decimals={0} prefix="₪" />} label="הושקע בפולים" />
        <StatTile value={<CountUp value={savings} decimals={0} prefix="₪" />} label="חיסכון מול בית קפה" />
      </div>
      {monthly.length > 1 && (
        <>
          <h3>הוצאה חודשית (₪, לפי צריכה בפועל)</h3>
          <BarChart points={monthly} unit="₪" />
        </>
      )}

      {beanValue.length > 0 && (
        <>
          <h3>{beanId ? '₪ לשוט מצוין' : 'הפולים הכי משתלמים — ₪ לשוט מצוין'}</h3>
          <p className="muted small" style={{ marginTop: 0 }}>
            כמה עלה לך כל שוט מצוין (8+) מכל סוג פולים — הקפה שנצרך חלקי מספר השוטים המעולים. נמוך = משתלם.
          </p>
          <table className="data">
            <thead>
              <tr><th>פולים</th><th>₪ לשוט מצוין</th><th>שיעור 8+</th></tr>
            </thead>
            <tbody>
              {beanValue.map((b, i) => (
                <tr key={b.beanId}>
                  <td>{i === 0 && !beanId ? '🏆 ' : ''}{b.name}</td>
                  <td>₪{b.costPerExcellent.toFixed(1)}</td>
                  <td>{b.hitRate}% ({b.excellent}/{b.total})</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      <p className="muted small" style={{ marginTop: 8 }}>
        החיסכון מחושב מול אספרסו ממוצע בבית קפה (~₪{CAFE_ESPRESSO_PRICE}). מבוסס רק על שוטים משקיות שהוזן להן מחיר.
      </p>
    </div>
  );
}

// ===== Coffee Wrapped — סיכום השנה =====
function CoffeeWrapped({ shots, beans, onBack }: { shots: Shot[]; beans: Bean[]; onBack: () => void }) {
  const year = new Date().getFullYear();
  const yearShots = shots.filter((s) => s.createdAt.startsWith(String(year)));
  const beanMap = new Map(beans.map((b) => [b.id, b]));

  if (yearShots.length === 0) {
    return (
      <div className="card">
        <h2><GiftIcon size={20} /> Coffee Wrapped {year}</h2>
        <EmptyState icon={<GiftIcon size={40} />} text={`עדיין אין שוטים ב-${year}`} hint="ברגע שתתעד — הסיכום יתמלא." />
        <button className="btn block" onClick={onBack}>→ חזרה לניתוח</button>
      </div>
    );
  }

  const totalCoffee = yearShots.reduce((a, s) => a + s.doseGrams, 0);
  const totalEspresso = yearShots.reduce((a, s) => a + s.yieldGrams, 0);
  const distinctBeans = new Set(yearShots.map((s) => s.beanId)).size;
  const avgRating = mean(yearShots.map((s) => s.rating));
  const best = [...yearShots].sort((a, b) => b.rating - a.rating)[0];

  // הפול של השנה: הכי הרבה שוטים
  const byBean = new Map<string, number>();
  for (const s of yearShots) byBean.set(s.beanId, (byBean.get(s.beanId) ?? 0) + 1);
  const topBeanId = [...byBean.entries()].sort((a, b) => b[1] - a[1])[0][0];

  // החודש הפעיל ביותר
  const byMonth = new Map<number, number>();
  for (const s of yearShots) {
    const m = new Date(s.createdAt).getMonth();
    byMonth.set(m, (byMonth.get(m) ?? 0) + 1);
  }
  const topMonth = [...byMonth.entries()].sort((a, b) => b[1] - a[1])[0];
  const monthName = new Date(year, topMonth[0], 1).toLocaleDateString('he-IL', { month: 'long' });

  // שיפור: מחצית ראשונה מול שנייה
  const half = Math.floor(yearShots.length / 2);
  const firstAvg = half >= 3 ? mean(yearShots.slice(0, half).map((s) => s.rating)) : null;
  const secondAvg = half >= 3 ? mean(yearShots.slice(half).map((s) => s.rating)) : null;

  return (
    <div>
      <div className="card accent">
        <h2><GiftIcon size={20} /> Coffee Wrapped {year}</h2>
        <p className="muted small" style={{ marginTop: 0 }}>השנה שלך באספרסו, במספרים.</p>
        <div className="stat-grid">
          <StatTile value={<CountUp value={yearShots.length} />} label="שוטים השנה" />
          <StatTile value={<CountUp value={totalCoffee / 1000} decimals={2} suffix=" ק״ג" />} label="קפה נטחן" />
          <StatTile value={<CountUp value={totalEspresso / 1000} decimals={1} suffix=" ליטר" />} label="אספרסו בכוס" />
          <StatTile value={<CountUp value={distinctBeans} />} label="סוגי פולים" />
          <StatTile value={<CountUp value={avgRating} decimals={1} />} label="דירוג ממוצע" />
        </div>
      </div>

      <div className="card">
        <h2><TrophyIcon size={20} /> השוט של השנה</h2>
        <p style={{ margin: '4px 0' }}>
          <strong>{best.rating}/10</strong> · {beanMap.get(best.beanId)?.name ?? 'פולים'} ·{' '}
          {shotWeights(best)} ב-{best.brewTimeSec} שניות
        </p>
        <p className="muted small">{formatDateTime(best.createdAt)}</p>
      </div>

      <div className="card">
        <h2><BeanIcon size={20} /> הפול של השנה</h2>
        <p style={{ margin: '4px 0' }}>
          <strong>{beanMap.get(topBeanId)?.name ?? 'פולים'}</strong>
          {beanMap.get(topBeanId)?.roastery && ` · ${beanMap.get(topBeanId)!.roastery}`}
          {' — '}{byBean.get(topBeanId)} שוטים
        </p>
        <p className="muted small">החודש החזק שלך: {monthName} ({topMonth[1]} שוטים)</p>
      </div>

      {firstAvg !== null && secondAvg !== null && (
        <div className="card">
          <h2><TrendIcon size={20} /> המסע שלך</h2>
          <div className="stat-grid">
            <StatTile value={<CountUp value={firstAvg} decimals={1} />} label="ממוצע — תחילת השנה" />
            <StatTile value={<CountUp value={secondAvg} decimals={1} />} label="ממוצע — ההמשך" />
          </div>
          <p className="muted small" style={{ marginTop: 8 }}>
            {secondAvg > firstAvg + 0.3
              ? `📈 השתפרת ב-${(secondAvg - firstAvg).toFixed(1)} נקודות במהלך השנה — הכיול והתיעוד עובדים!`
              : secondAvg < firstAvg - 0.3
                ? 'שווה להציץ מה השתנה — אולי הפולים או שגרת התחזוקה.'
                : '➡️ יציבות לאורך השנה — עקביות היא סימן של בריסטה אמיתי.'}
          </p>
        </div>
      )}

      <button className="btn block" onClick={onBack}>→ חזרה לניתוח</button>
    </div>
  );
}

function buildInsights(shots: Shot[]): Insight[] {
  const insights: Insight[] = [];
  const rated = shots.filter((s) => s.brewTimeSec > 0);

  // הטווח המנצח של זמן חליטה
  const timeBuckets: { label: string; test: (t: number) => boolean }[] = [
    { label: 'מתחת ל-22 שניות', test: (t) => t < 22 },
    { label: '22–25 שניות', test: (t) => t >= 22 && t < 25 },
    { label: '25–28 שניות', test: (t) => t >= 25 && t < 28 },
    { label: '28–32 שניות', test: (t) => t >= 28 && t <= 32 },
    { label: 'מעל 32 שניות', test: (t) => t > 32 },
  ];
  const timeStats = timeBuckets
    .map((b) => {
      const inBucket = rated.filter((s) => b.test(s.brewTimeSec));
      return { label: b.label, count: inBucket.length, avg: mean(inBucket.map((s) => s.rating)) };
    })
    .filter((b) => b.count >= 3)
    .sort((a, b) => b.avg - a.avg);
  if (timeStats.length >= 2) {
    insights.push({
      icon: '⏱️',
      text: `הטווח המנצח שלך: שוטים של ${timeStats[0].label} מקבלים דירוג ממוצע ${timeStats[0].avg.toFixed(1)} (${timeStats[0].count} שוטים). זה הטווח לכוון אליו.`,
    });
  }

  // היחס המנצח
  const ratioBuckets: { label: string; test: (r: number) => boolean }[] = [
    { label: 'קצר מ-1:1.8', test: (r) => r < 1.8 },
    { label: '1:1.8–1:2.1', test: (r) => r >= 1.8 && r < 2.1 },
    { label: '1:2.1–1:2.4', test: (r) => r >= 2.1 && r < 2.4 },
    { label: 'ארוך מ-1:2.4', test: (r) => r >= 2.4 },
  ];
  const ratioStats = ratioBuckets
    .map((b) => {
      const inBucket = shots.filter((s) => shotRatio(s) > 0 && b.test(shotRatio(s)));
      return { label: b.label, count: inBucket.length, avg: mean(inBucket.map((s) => s.rating)) };
    })
    .filter((b) => b.count >= 3)
    .sort((a, b) => b.avg - a.avg);
  if (ratioStats.length >= 2) {
    insights.push({
      icon: '⚖️',
      text: `יחס החליטה שעובד לך: ${ratioStats[0].label} עם ממוצע ${ratioStats[0].avg.toFixed(1)} (${ratioStats[0].count} שוטים).`,
    });
  }

  // בוקר מול אחר הצהריים
  const morning = shots.filter((s) => new Date(s.createdAt).getHours() < 12);
  const afternoon = shots.filter((s) => new Date(s.createdAt).getHours() >= 12);
  if (morning.length >= 3 && afternoon.length >= 3) {
    const mAvg = mean(morning.map((s) => s.rating));
    const aAvg = mean(afternoon.map((s) => s.rating));
    const diff = Math.abs(mAvg - aAvg);
    if (diff >= 0.5) {
      insights.push({
        icon: mAvg > aAvg ? '🌅' : '🌇',
        text: mAvg > aAvg
          ? `שוטי הבוקר שלך טובים יותר: ממוצע ${mAvg.toFixed(1)} מול ${aAvg.toFixed(1)} אחר הצהריים. ייתכן שקשור לשגרת החימום של המכונה.`
          : `דווקא אחר הצהריים אתה מצטיין: ממוצע ${aAvg.toFixed(1)} מול ${mAvg.toFixed(1)} בבוקר.`,
      });
    }
  }

  // אחוז הצלחה מצטבר
  const excellent = shots.filter((s) => s.rating >= GOOD_RATING).length;
  if (shots.length >= 5) {
    const pct = Math.round((excellent / shots.length) * 100);
    insights.push({
      icon: '🎯',
      text: `${pct}% מהשוטים שלך מצוינים (דירוג ${GOOD_RATING}+). ${pct >= 50 ? 'רמה של בריסטה רציני!' : 'עם כל סשן כיול המספר הזה יטפס.'}`,
    });
  }

  // עקביות: 10 אחרונים מול 10 קודמים
  const newest = [...shots].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  if (newest.length >= 14) {
    const recent = consistencyScore(newest.slice(0, 10));
    const previous = consistencyScore(newest.slice(10, 20));
    if (recent !== null && previous !== null && Math.abs(recent - previous) >= 5) {
      insights.push({
        icon: recent > previous ? '📈' : '📉',
        text: recent > previous
          ? `העקביות שלך משתפרת: ציון ${recent} ב-10 השוטים האחרונים לעומת ${previous} בעשרה שלפניהם.`
          : `העקביות ירדה מ-${previous} ל-${recent}. בדוק אם משהו השתנה — פולים מתיישנים? טחינה לא אחידה?`,
      });
    }
  }

  return insights;
}

// ===== עקומת הטריות: דירוג מול גיל קלייה =====
// כל שוט ממופה לגיל הפולים ביום ההכנה (לפי תאריך הקלייה של השקית).
// חישוב הנקודות והחלון המנצח חי ב-services/freshness.ts — משותף עם מסך הבית.
function FreshnessCurve({ shots, bags, allTime = false }: {
  shots: Shot[]; bags: Bag[]; allTime?: boolean;
}) {
  const points: ScatterPoint[] = shotAgeRatings(shots, bags).map((p) => ({
    x: p.age,
    y: p.rating,
    highlight: p.rating >= GOOD_RATING,
    label: `יום ${p.age} מהקלייה: דירוג ${p.rating}`,
  }));
  if (points.length < 3) return null;

  const winning = computeWinningWindow(shots, bags);

  return (
    <div className="card">
      <h2><LeafIcon size={20} /> עקומת הטריות — דירוג מול גיל קלייה<AllTimeBadge on={allTime} /></h2>
      <ScatterChart points={points} xLabel="ימים מהקלייה" yLabel="דירוג" />
      <p className="muted small">
        ● מלא = שוט מצוין ({GOOD_RATING}+) · ○ מתאר = שאר השוטים. איפה שהמלאים מתקבצים — שם הפולים שלך בשיא.
      </p>
      {winning ? (
        <p className="small" style={{ color: 'var(--crema)' }}>
          חלון הטריות המנצח שלך: ימים {winning.label} מהקלייה — ממוצע {winning.avg.toFixed(1)} ({winning.count} שוטים).
        </p>
      ) : (
        <p className="muted small">
          עדיין אין טווח גיל אחד שבולט מעל השאר: ההפרש בין הטווחים הטובים קטן מהרעש
          במדידה. עד שיהיה הפרש אמיתי עדיף לא להכריז על מנצח — ההמלצות נשענות
          בינתיים על החלון המקצועי.
        </p>
      )}
      {winning && winning.from > 30 && (
        <p className="muted small">
          שים לב: חלון שמתחיל אחרי יום 30 חשוד כהטיה — סביר שהטכניקה שלך השתפרה עם הזמן,
          לא שהפולים טובים יותר ישנים. ככל שתתעד שוטים על שקיות טריות, התמונה תתאזן.
        </p>
      )}
    </div>
  );
}

// ===== הבעיה החוזרת שלך =====
// המוח מנתח שוט מול שוט; הכרטיס הזה מסתכל על כל ההיסטוריה ואומר מה
// חוזר, באיזה הקשר, ומה מבין התיקונים באמת פתר את זה אצלך בפועל.
function RecurringProblemsCard({ shots, beans, bags }: { shots: Shot[]; beans: Bean[]; bags: Bag[] }) {
  const problems = analyzeRecurringProblems({ shots, beans, bags });
  if (problems.length === 0) return null;

  const [top, ...rest] = problems;
  const overIndexed = top.contexts.filter((c) => c.overIndexed);
  const multiFix = top.fixes.find((f) => f.kind === 'multi');

  return (
    <div className="card">
      <h2><TasteIcon size={20} /> הבעיה החוזרת שלך</h2>

      <p className="small" style={{ margin: '2px 0 8px' }}>
        הבעיה שחוזרת אליך יותר מכל היא <b>{top.label}</b> —{' '}
        <b>{top.count}</b> שוטים ({top.share}% מהמדורגים), בדירוג ממוצע{' '}
        {top.avgRating.toFixed(1)}.
      </p>

      {overIndexed.length > 0 ? (
        <p className="small" style={{ margin: '2px 0 8px' }}>
          מרוכזת במיוחד ב־
          {overIndexed.map((c, i) => (
            <span key={c.label}>
              {i > 0 && ' וב־'}
              <b style={{ color: 'var(--crema)' }}>{c.label}</b> ({c.share}% מהמופעים)
            </span>
          ))}
          {' '}— שם כדאי לצפות לה מראש.
        </p>
      ) : (
        top.contexts.length > 0 && (
          <p className="muted small" style={{ margin: '2px 0 8px' }}>
            מפוזרת על כל סוגי הפולים והגילים — לא תלויה בהקשר מסוים,
            כלומר כנראה עניין של כיול או טכניקה ולא של הפולים.
          </p>
        )
      )}

      {top.bestFix ? (
        <div style={{ background: 'var(--bg-elevated)', borderRadius: 10, padding: '9px 12px', margin: '8px 0' }}>
          <div className="coach-label" style={{ marginBottom: 4 }}>
            <BulbIcon size={15} /> מה עבד לך בפועל
          </div>
          <p className="small" style={{ margin: '3px 0' }}>
            <b>{top.bestFix.label}</b> פתר את הבעיה ב-{top.bestFix.resolveRate}% מהפעמים
            ({top.bestFix.resolved} מתוך {top.bestFix.attempts}).
          </p>
        </div>
      ) : (
        <p className="muted small" style={{ margin: '2px 0 8px' }}>
          עדיין אין תיקון עם רקורד מוכח על הבעיה הזו — צריך עוד נסיונות
          כדי לדעת מה עובד. חשוב לשנות משתנה אחד בכל פעם, אחרת לא נדע מה השפיע.
        </p>
      )}

      {top.fixes.length > 1 && (
        <div style={{ overflowX: 'auto' }}>
          <table className="data">
            <thead>
              <tr><th>מה שינית</th><th>נסיונות</th><th>נפתר</th><th>אחוז</th></tr>
            </thead>
            <tbody>
              {top.fixes.map((f) => (
                <tr key={f.kind}>
                  <th>{f.label}</th>
                  <td>{f.attempts}</td>
                  <td>{f.resolved}</td>
                  <td style={{ color: f.resolveRate >= 50 ? 'var(--good)' : 'var(--text-muted)', fontWeight: 600 }}>
                    {f.resolveRate}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {multiFix && multiFix.attempts >= 2 && (
        <p className="small" style={{ margin: '8px 0 0', color: 'var(--warn)' }}>
          שים לב: ב-{multiFix.attempts} מהפעמים שינית כמה פרמטרים יחד. גם אם זה עבד,
          אי אפשר לדעת מה מהם עשה את העבודה — ולכן הידע הזה לא מצטבר.
        </p>
      )}

      {rest.length > 0 && (
        <p className="muted small" style={{ marginTop: 10 }}>
          בעיות נוספות: {rest.map((p) => `${p.label} (${p.count})`).join(' · ')}
        </p>
      )}
    </div>
  );
}

// ===== מדד אמינות המוח: כמה מההמלצות שיושמו באמת עבדו =====
// shots כבר מסונן לפולים שנבחרו. auditAllAdvice מקבץ בלאו הכי לפי
// פולים+מטחנה, ולכן הסינון לא שובר זוגות שוט-והשוט-שאחריו.
function AdviceReliabilityCard({ shots, grinders, scopeName = null }: {
  shots: Shot[]; grinders: Grinder[]; scopeName?: string | null;
}) {
  // grinders נדרש כדי לפסול המלצות שחושבו מול סקאלת מטחנה שהשתנתה מאז
  const outcomes = auditAllAdvice(shots, grinders);
  // הפרדה קריטית: "אל תשנה דבר" מול שינוי פרמטר ממשי.
  // עד אוגוסט 2026 שתיהן נספרו יחד, ובנתונים אמיתיים 17 מתוך 23 ההמלצות
  // שיושמו היו "אל תשנה" — קלות לקיים, ו"הצלחה" בהן היא רק שהדירוג לא
  // ירד. המדד היה מנופח ורובו מדד כלום. רק שינויים ממשיים מעידים על
  // איכות ההמלצות, ולכן רק הם נספרים.
  const realChanges = outcomes.filter((o) => o.changeKind !== 'none');
  const keeps = outcomes.filter((o) => o.changeKind === 'none' && o.followed);
  const followed = realChanges.filter((o) => o.followed);
  const notFollowed = realChanges.length - followed.length;
  if (followed.length < 5) {
    // מתחת לזה אחוז הוא רעש, לא רקורד
    if (!scopeName) return null;
    return (
      <div className="card">
        <h2><BrainIcon size={20} /> מדד אמינות המוח — {scopeName}</h2>
        <p className="muted small">
          יישמת עד כה {followed.length} שינויי פרמטר בפולים האלה — מעט מדי לרקורד.
          בחר "כל הפולים יחד" כדי לראות את המדד על כל ההיסטוריה.
        </p>
      </div>
    );
  }

  const succeeded = followed.filter((o) => o.improved).length;
  const pct = Math.round((succeeded / followed.length) * 100);
  const thin = followed.length < 10;

  return (
    <div className="card">
      <h2><BrainIcon size={20} /> מדד אמינות המוח{scopeName ? ` — ${scopeName}` : ''}</h2>
      <div className="stat-grid">
        <StatTile value={<CountUp value={followed.length} />} label="שינויים שיישמת" />
        <StatTile value={<CountUp value={succeeded} />} label="מהם שיפרו" />
        <StatTile value={<CountUp value={pct} suffix="%" />} label="אחוז הצלחה" />
      </div>
      <p className="muted small" style={{ marginTop: 10 }}>
        המוח בודק את עצמו על <b>שינויי פרמטר בלבד</b> — טחינה, Yield, מנה או טמפרטורה.
        המלצות "אל תשנה דבר" אינן נספרות: קל לקיים אותן, והן לא מעידות על איכות ההמלצות.
        {keeps.length > 0 && ` (${keeps.length} פעמים המוח אמר לשמור על המתכון ושמרת.)`}
        {notFollowed > 0 && ` ${notFollowed} שינויים שהומלצו לא יושמו.`}
      </p>
      {thin ? (
        <p className="muted small" style={{ marginTop: 6 }}>
          המדגם עדיין קטן ({followed.length} שינויים) — האחוז יתייצב עם עוד שוטים.
        </p>
      ) : (
        <p className="muted small" style={{ marginTop: 6 }}>
          {pct >= 70 && 'רקורד חזק — ההמלצות עובדות בשבילך.'}
          {pct < 50 && 'רקורד חלש מהרצוי — ייתכן שהטעמים לא תמיד מתויגים מדויק, או שהפאק לא אחיד (תיעול מטשטש כל כיול).'}
        </p>
      )}
    </div>
  );
}

export function AnalyticsScreen() {
  const data = useLiveQuery(async () => {
    const [shots, grinders, beans, bags, sessions, users] = await Promise.all([
      db.shots.orderBy('createdAt').toArray(), // ישן→חדש
      db.grinders.toArray(),
      db.beans.toArray(),
      db.bags.toArray(),
      db.dialInSessions.toArray(),
      db.users.toArray(),
    ]);
    return { shots, grinders, beans, bags, sessions, user: users[0] };
  });
  const [wrapped, setWrapped] = useState(false);
  // מסנן קטגוריות — במקום מפל של 15 כרטיסים, מציגים קבוצה אחת בכל פעם
  const [cat, setCat] = useState<AnalyticsCat>('overview');
  // מסנן פולים. null = טרם נבחר, ולכן ברירת המחדל: הפולים שבשימוש עכשיו.
  // '' = כל הפולים. אחרת מזהה פולים ספציפיים.
  const [scope, setScope] = useState<string | null>(null);
  // איזו החלפה הובילה לרינדור הזה — קובע את התנועה, ולכן נקבע במקום שבו
  // ההחלפה קורית ולא נגזר מ-ref בזמן רינדור (StrictMode מרנדר פעמיים).
  const [swap, setSwap] = useState<'cat' | 'scope'>('cat');

  if (!data) return <ScreenSkeleton cards={3} tiles={4} />;
  const { shots, grinders, beans, bags, sessions, user } = data;

  if (wrapped) {
    return <CoffeeWrapped shots={shots} beans={beans} onBack={() => setWrapped(false)} />;
  }

  if (shots.length < 2) {
    return (
      <div>
        <DashboardScreen />
        <div className="card">
          <h2><TrendIcon size={20} /> ניתוח מתקדם</h2>
          <EmptyState
            icon={<TrendIcon size={40} />}
            text="הניתוח מתעורר אחרי 2 שוטים לפחות"
            hint="ככל שתתעד יותר, התמונה תהיה חדה יותר — מגמות, עקביות ותובנות אישיות."
          />
        </div>
      </div>
    );
  }

  // ---- היקף הניתוח ----
  // דרגת טחינה, זמן חליטה ויחס תלויים בפולים: ערבוב שתי שקיות שונות בגרף
  // אחד מייצר "סחיפה" שהיא בסך הכול החלפת פולים. לכן הכרטיסים האלה
  // מסוננים, וברירת המחדל היא הפולים שבשימוש עכשיו. כרטיסים שמודדים
  // *אותך* (עקביות, אמינות המוח, עקומת הטריות, עלות) נשארים גלובליים תמיד.
  const beanMap = new Map(beans.map((b) => [b.id, b]));
  const beanName = (id: string) => beanMap.get(id)?.name ?? 'פולים שנמחקו';
  const activeBeanId = shots[shots.length - 1]?.beanId ?? '';
  const scopeId = scope === null ? activeBeanId : scope;
  // שוטים שסומנו כלא-מייצגים או שנחנקו יוצאים מכל מדד איכות ומגמה.
  // דשבורד העלויות מקבל את הרשימה הגולמית — הקפה הזה באמת נצרך.
  const scoped = analyzable(scopeId ? shots.filter((s) => s.beanId === scopeId) : shots);
  const scopedEnough = scoped.length >= 2;
  // רשימת הפולים לבחירה — לפי סדר השימוש האחרון
  const beanOptions = [...new Map(
    [...shots].reverse().map((s) => [s.beanId, beanName(s.beanId)]),
  ).entries()];

  const valid = scoped.filter((s) => s.brewTimeSec > 0 && s.doseGrams > 0);
  const last30 = scoped.slice(-30);
  const dateLabel = (s: Shot) =>
    new Date(s.createdAt).toLocaleDateString('he-IL', { day: '2-digit', month: '2-digit' });

  // KPI
  const avgRating = mean(scoped.map((s) => s.rating));
  const avgTime = mean(valid.map((s) => s.brewTimeSec));
  const avgRatio = mean(valid.map((s) => shotRatio(s)));
  const avgDose = mean(valid.map((s) => s.doseGrams));
  const avgYield = mean(valid.map((s) => s.yieldGrams));
  const avgFlow = mean(valid.filter((s) => s.brewTimeSec > 0).map((s) => shotFlowRate(s)));

  // סדרות
  const ratingPoints: Point[] = last30.map((s) => ({ label: dateLabel(s), value: s.rating }));
  const ratingMA = movingAvg(last30.map((s) => s.rating), 5);
  const timePoints: Point[] = last30.filter((s) => s.brewTimeSec > 0).map((s) => ({ label: dateLabel(s), value: s.brewTimeSec }));
  const ratioPoints: Point[] = last30
    .filter((s) => shotRatio(s) > 0)
    .map((s) => ({ label: dateLabel(s), value: Math.round(shotRatio(s) * 100) / 100 }));

  // טחינה — לפי המטחנה עם הכי הרבה שוטים
  const grinderCounts = new Map<string, number>();
  for (const s of shots) grinderCounts.set(s.grinderId, (grinderCounts.get(s.grinderId) ?? 0) + 1);
  const topGrinderId = [...grinderCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  const topGrinder = grinders.find((g) => g.id === topGrinderId);
  const grindShots = scoped
    .filter((s) => s.grinderId === topGrinderId && s.grindSetting > 0)
    .slice(-30);
  const grindPoints: Point[] = grindShots.map((s) => ({ label: dateLabel(s), value: s.grindSetting }));
  // קווי הפרדה בכל החלפת פולים — כשמציגים הכול, הקפיצה היא פולים חדשים
  const grindMarkers = grindShots
    .map((s, i) => (i > 0 && s.beanId !== grindShots[i - 1].beanId
      ? { index: i, label: beanName(s.beanId) }
      : null))
    .filter((m): m is { index: number; label: string } => m !== null);

  // פיזור Dose-Yield
  const scatterPoints = valid.slice(-60).map((s) => ({
    x: s.doseGrams,
    y: s.yieldGrams,
    highlight: s.rating >= GOOD_RATING,
    label: `${s.doseGrams}g ← ${s.yieldGrams}g · ${s.brewTimeSec}s · דירוג ${s.rating}`,
  }));

  // התפלגות הצלחה
  const excellent = scoped.filter((s) => s.rating >= 8).length;
  const good = scoped.filter((s) => s.rating >= 6 && s.rating < 8).length;
  const weak = scoped.filter((s) => s.rating < 6).length;
  const distTotal = scoped.length;
  const pct = (n: number) => Math.round((n / distTotal) * 100);

  // היסטוגרמת דירוגים
  const histBins: Point[] = Array.from({ length: 10 }, (_, i) => ({
    label: String(i + 1),
    value: scoped.filter((s) => s.rating === i + 1).length,
  }));

  // עקביות — מסוננת כמו כל השאר: השוואת "10 אחרונים מול 10 קודמים" שמערבבת
  // שתי שקיות מודדת גם את החלפת הפולים, לא רק את היד. scoped כבר ממוין
  // ישן→חדש ומסונן לשוטים ברי-ניתוח.
  const newest = [...scoped].reverse();
  const consistency = consistencyScore(newest.slice(0, 10));
  const prevConsistency = newest.length >= 14 ? consistencyScore(newest.slice(10, 20)) : null;

  const insights = buildInsights(scoped);
  const show = (c: AnalyticsCat) => cat === 'all' || cat === c;

  return (
    <div>
      <div className="card accent">
        <h2><TrendIcon size={20} /> הנתונים שלי</h2>
        <p className="muted small" style={{ marginTop: 0 }}>
          {shots.length} שוטים מתועדים — מבט על, איכות, מגמות, טחינה, עקביות ועלות.
        </p>
        <button className="btn secondary block" style={{ marginBottom: 12 }} onClick={() => setWrapped(true)}>
          <GiftIcon size={18} /> Coffee Wrapped — סיכום השנה שלי
        </button>
        {/* סינון קטגוריות — כדי שלא הכל ייפול בבת אחת */}
        <div className="chips" role="group" aria-label="סינון הנתונים לפי קטגוריה">
          {ANALYTICS_CATS.map((c) => (
            <button
              key={c.value}
              type="button"
              className={`chip ${cat === c.value ? 'selected' : ''}`}
              aria-pressed={cat === c.value}
              onClick={() => { setSwap('cat'); setCat(c.value); }}
            >
              {c.label}
            </button>
          ))}
        </div>

        {/* מסנן פולים — רלוונטי רק כשיש יותר מסוג אחד בהיסטוריה */}
        {beanOptions.length > 1 && (
          <div style={{ marginTop: 12 }}>
            <Field label="הפולים בניתוח">
              <select value={scopeId} onChange={(e) => { setSwap('scope'); setScope(e.target.value); }}>
                {beanOptions.map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}{id === activeBeanId ? ' — בשימוש עכשיו' : ''}
                  </option>
                ))}
                <option value="">כל הפולים יחד</option>
              </select>
            </Field>
            <p className="muted small" style={{ marginTop: -2 }}>
              {scopeId
                ? `${scoped.length} שוטים בפולים האלה. כל הקטגוריות מחושבות עליהם בלבד. היחיד שנשאר על כל ההיסטוריה הוא עקומת הטריות, כי היא לומדת בכמה ימים מהקלייה הפולים בשיא אצלך, ולזה צריך את כל השקיות. ניתוח הטחינה מכסה את השוטים של הפולים האלה על המטחנה והמספור הנוכחיים.`
                : 'כל השוטים יחד. בגרף הטחינה יופיע קו מפריד בכל החלפת פולים — הקפיצה שם היא פולים חדשים, לא סחיפה.'}
            </p>
            {scopeId && !scopedEnough && (
              <p className="small" style={{ color: 'var(--warn)', marginTop: 4 }}>
                עדיין {scoped.length} שוטים בפולים האלה — הגרפים והממוצעים יתמלאו מהשוט השני.
              </p>
            )}
          </div>
        )}
      </div>

      {/* המפתח כולל גם את הפולים, כדי שהחלפת מסנן תריץ תנועה — אבל לא את
          אותה תנועה: החלפת קטגוריה מחליפה אילו כרטיסים מוצגים (כניסה
          מדורגת), החלפת פולים משאירה אותם ומחליפה את משמעות המספרים
          (הצלבה קצרה, בלי להזיז תוכן שנקרא ברגע זה). */}
      <div className={swap === 'cat' ? 'cat-swap' : 'scope-swap'} key={`${cat}|${scopeId}`}>

      {/* מבט על — ה-Dashboard המלא, מסונן לפולים שנבחרו */}
      {show('overview') && <DashboardScreen beanId={scopeId} />}

      {/* ממוצעי הכנה */}
      {show('quality') && scopedEnough && (
        <div className="card">
          <h2>
            <ScaleIcon size={20} /> ממוצעי ההכנה
            {scopeId ? ` — ${beanName(scopeId)}` : ' שלי'}
          </h2>
          <div className="stat-grid">
            <StatTile value={<CountUp value={avgRating} decimals={1} />} label="דירוג ממוצע" />
            <StatTile value={<CountUp value={avgTime} decimals={0} suffix="s" />} label="זמן ממוצע" />
            <StatTile value={<CountUp value={avgRatio} decimals={1} prefix="1:" />} label="יחס ממוצע" />
            <StatTile value={<CountUp value={avgDose} decimals={1} suffix="g" />} label="מנה ממוצעת" />
            <StatTile value={<CountUp value={avgYield} decimals={1} suffix="g" />} label="יוצא בכוס (Yield)" />
            <StatTile value={<CountUp value={avgFlow} decimals={1} />} label="זרימה (גרם/שנ')" />
          </div>
        </div>
      )}

      {/* עקביות */}
      {show('consistency') && consistency === null && (
        <div className="card">
          <h2><TargetIcon size={20} /> מדד העקביות שלי{scopeId ? ` — ${beanName(scopeId)}` : ''}</h2>
          <p className="muted small">
            צריך לפחות 4 שוטים עם זמן חליטה ומנה בפולים האלה כדי לחשב ציון עקביות.
            כרגע יש {newest.length}.
          </p>
        </div>
      )}
      {show('consistency') && consistency !== null && (
        <div className="card">
          <h2><TargetIcon size={20} /> מדד העקביות שלי{scopeId ? ` — ${beanName(scopeId)}` : ''}</h2>
          <div className="stat-grid">
            <StatTile value={<CountUp value={consistency} />} label="ציון עקביות (10 אחרונים)" />
            {prevConsistency !== null && <StatTile value={<CountUp value={prevConsistency} />} label="10 הקודמים" />}
          </div>
          <p className="muted small" style={{ marginTop: 10 }}>
            המדד בודק כמה השוטים שלך צמודים זה לזה בזמן החליטה וביחס (0–100).
            בריסטה עקבי מייצר את אותו שוט כל בוקר — לא רק שוט טוב אחד במקרה.
            {consistency >= 75 && ' ציון מעולה — יש לך יד יציבה!'}
            {consistency < 50 && ' יש מקום לשיפור — נסה להקפיד על פיזור אחיד של הקפה במחט (WDT) וטמפינג ישר.'}
          </p>
        </div>
      )}

      {/* ניתוח טחינה — מסונן לפולים שנבחרו, על פני כל השקיות שלהם */}
      {show('grind') && (
        <GrindAnalysisCard beanId={scopeId} shots={shots} bags={bags} beans={beans} grinders={grinders} user={user} />
      )}

      {/* מדד אמינות המוח: המוח בודק את עצמו */}
      {show('quality') && <RecurringProblemsCard shots={scoped} beans={beans} bags={bags} />}

      {show('consistency') && (
        <AdviceReliabilityCard
          shots={scopeId ? shots.filter((s) => s.beanId === scopeId) : shots}
          grinders={grinders}
          scopeName={scopeId ? beanName(scopeId) : null}
        />
      )}

      {/* דירוג לאורך זמן */}
      {show('quality') && scopedEnough && (
        <div className="card">
          <h2><StarIcon size={20} /> דירוג לאורך זמן</h2>
          <LineChart points={ratingPoints} overlay={ratingMA} overlayLabel="ממוצע נע (5 שוטים)" />
          <p className="muted small">הקו המקווקו הוא הממוצע הנע — הוא מראה את המגמה האמיתית בלי רעש של שוט בודד.</p>
        </div>
      )}

      {/* זמן חליטה */}
      {show('trends') && timePoints.length >= 2 && (
        <div className="card">
          <h2><TimerIcon size={20} /> זמן חליטה לאורך זמן</h2>
          <LineChart points={timePoints} unit="s" band={{ from: 25, to: 32, label: 'טווח יעד 25–32' }} />
          <p className="muted small">הרצועה המודגשת היא טווח היעד הקלאסי לאספרסו. שוטים מחוץ לה — סימן לכיול נדרש.</p>
        </div>
      )}

      {/* יחס חליטה */}
      {show('trends') && ratioPoints.length >= 2 && (
        <div className="card">
          <h2><ScaleIcon size={20} /> יחס חליטה (Brew Ratio) לאורך זמן</h2>
          <LineChart points={ratioPoints} band={{ from: 1.8, to: 2.4, label: 'טווח קלאסי 1:1.8–1:2.4' }} />
        </div>
      )}

      {/* דרגת טחינה */}
      {show('trends') && grindPoints.length >= 2 && topGrinder && (
        <div className="card">
          <h2><GearIcon size={20} /> דרגת טחינה לאורך זמן — {topGrinder.name}</h2>
          <LineChart points={grindPoints} markers={grindMarkers} />
          <p className="muted small">
            מסע הכיול שלך: שינויי הטחינה מספרים איך התאמת את עצמך לפולים ולטריות שלהם.
            {grindMarkers.length > 0 && ' הקו המקווקו האנכי = החלפת פולים. הקפיצה שאחריו היא כיול חדש, לא סחיפה.'}
          </p>
        </div>
      )}

      {/* Dose מול Yield */}
      {show('quality') && scatterPoints.length >= 2 && (
        <div className="card">
          <h2><CupIcon size={20} /> מנה (Dose) מול תוצאה (Yield)</h2>
          <ScatterChart points={scatterPoints} xLabel="גרם נכנס (Dose)" yLabel="גרם יוצא (Yield)" />
          <p className="muted small">
            ● עיגול מלא = שוט מצוין (דירוג {GOOD_RATING}+) · ○ מתאר = שאר השוטים.
            איפה שהעיגולים המלאים מתקבצים — שם "האזור המנצח" שלך.
          </p>
        </div>
      )}

      {/* מפת חום: טחינה × זמן */}
      {show('quality') && <GrindTimeHeatmap shots={valid} />}

      {/* עקומת הטריות: דירוג מול גיל קלייה — גלובלית בכוונה, היא לומדת עליך */}
      {show('trends') && <FreshnessCurve shots={shots} bags={bags} allTime={!!scopeId} />}

      {/* היסטוריית סשני כיול */}
      {show('consistency') && <DialInHistory sessions={sessions} shots={shots} bags={bags} beans={beans} beanId={scopeId} />}

      {/* עלויות — העלות נמדדת על השוטים הגולמיים: הקפה נצרך גם בשוט חנוק */}
      {show('cost') && <CostDashboard shots={shots} bags={bags} beans={beans} beanId={scopeId} />}

      {/* התפלגות הצלחה */}
      {show('quality') && (
      <div className="card">
        <h2><MedalIcon size={20} /> התפלגות הצלחה</h2>
        <div className="dist-bar" role="img" aria-label={`התפלגות הצלחה: ${excellent} מצוינים, ${good} טובים, ${weak} חלשים`}>
          {excellent > 0 && (
            <div className="dist-seg" style={{ flex: excellent, background: 'var(--good)' }}>
              {pct(excellent) >= 12 ? `${pct(excellent)}%` : ''}
            </div>
          )}
          {good > 0 && (
            <div className="dist-seg" style={{ flex: good, background: 'var(--warn)' }}>
              {pct(good) >= 12 ? `${pct(good)}%` : ''}
            </div>
          )}
          {weak > 0 && (
            <div className="dist-seg" style={{ flex: weak, background: 'var(--bad)' }}>
              {pct(weak) >= 12 ? `${pct(weak)}%` : ''}
            </div>
          )}
        </div>
        <div className="dist-legend">
          <span><span className="dist-dot" style={{ background: 'var(--good)' }} />מצוינים 8–10 ({excellent})</span>
          <span><span className="dist-dot" style={{ background: 'var(--warn)' }} />טובים 6–7 ({good})</span>
          <span><span className="dist-dot" style={{ background: 'var(--bad)' }} />חלשים 1–5 ({weak})</span>
        </div>
      </div>
      )}

      {/* היסטוגרמת דירוגים */}
      {show('quality') && (
        <div className="card">
          <h2><ChartIcon size={20} /> התפלגות הדירוגים</h2>
          <Histogram bins={histBins} />
        </div>
      )}

      {/* תובנות */}
      {show('quality') && insights.length > 0 && (
        <div className="card accent">
          <h2><BulbIcon size={20} /> תובנות אישיות</h2>
          {insights.map((ins, i) => (
            <div key={i} className="insight-item">
              <span className="insight-icon" aria-hidden="true">{ins.icon}</span>
              <span>{ins.text}</span>
            </div>
          ))}
        </div>
      )}

      </div>
    </div>
  );
}

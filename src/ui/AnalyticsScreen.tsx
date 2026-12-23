import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/database';
import {
  shotRatio,
  type Bag, type Bean, type DialInSession, type Grinder, type Shot, type UserProfile,
} from '../domain/types';
import { BarChart, LineChart, ScatterChart, Histogram, type Point, type ScatterPoint } from './charts';
import { CountUp, Field, StatTile, EmptyState, ScreenSkeleton } from './components';
import { computeWinningWindow, shotAgeRatings } from '../services/freshness';
import { auditAllAdvice, summarizeAudit } from '../services/adviceAudit';
import { ENGINE_VERSION } from '../services/coffee/decide';
import { sameNumbering } from '../services/coffee/grinderResponse';
import { averageFlow, comparableSec, latestPrepSpread, timeBands, timedShots } from '../services/coffee/summary';
import { DEFAULT_STOP_GRAMS, DEFAULT_TIME_MAX_SEC, DEFAULT_TIME_MIN_SEC } from '../services/coffee/target';
import { analyzeRecurringProblems } from '../services/recurringProblems';
import { analyzable } from '../services/shotFilter';
import { formatDateTime, shotsText, shotWeights, untimedText } from './labels';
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

interface Insight {
  icon: string;
  text: string;
}

// ===== מפת חום: טחינה × זמן — "האזור החם" שלך =====
// shots: ממטחנה אחת ומספור אחד. הזמן מתוקן לנקודת הייחוס של המשתמש
function GrindTimeHeatmap({ shots, grinder, user }: {
  shots: Shot[]; grinder: Grinder; user: UserProfile | undefined;
}) {
  const refStop = user?.preferredStopGrams ?? DEFAULT_STOP_GRAMS;
  const bands = timeBands(user);
  const withGrind = shots.flatMap((s) => {
    const sec = comparableSec(s, refStop);
    return s.grindSetting > 0 && sec !== null ? [{ grindSetting: s.grindSetting, rating: s.rating, sec }] : [];
  });
  const { missing } = timedShots(shots.filter((s) => s.grindSetting > 0), refStop);
  const grindValues = [...new Set(withGrind.map((s) => s.grindSetting))].sort((a, b) => b - a);
  if (withGrind.length < 4 || grindValues.length < 2) {
    return missing > 0 ? (
      <div className="card">
        <h2><FlameIcon size={20} /> מפת חום: טחינה × זמן</h2>
        <p className="muted small">{untimedText(missing)}</p>
      </div>
    ) : null;
  }

  const cells = grindValues.map((g) =>
    bands.map((b) => {
      const inCell = withGrind.filter((s) => s.grindSetting === g && b.test(s.sec));
      return inCell.length
        ? { avg: mean(inCell.map((s) => s.rating)), count: inCell.length }
        : null;
    }),
  );

  return (
    <div className="card">
      <h2><FlameIcon size={20} /> מפת חום: טחינה × זמן</h2>
      <p className="muted small" style={{ marginTop: 0 }}>
        כל תא = דירוג ממוצע. כהה יותר = טעים יותר. הזמן בשניות, מתוקן לעצירה ב-{refStop} גרם.
        {' '}המטחנה: {grinder.name}.{grinder.dialResetAt && ' רק שוטים מהמספור הנוכחי.'}
      </p>
      <div style={{ overflowX: 'auto' }}>
        <table className="data" style={{ minWidth: 320 }}>
          <thead>
            <tr>
              <th>טחינה \ זמן</th>
              {bands.map((b) => <th key={b.label} style={{ textAlign: 'center' }}>{b.label}</th>)}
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
      {missing > 0 && <p className="muted small" style={{ marginTop: 8 }}>{untimedText(missing)}</p>}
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
  // שוט חנוק נשמר בדירוג 0, ולכן הממוצעים רק על שוטים שנכנסים לחישוב
  const rated = analyzable(yearShots);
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
  const half = Math.floor(rated.length / 2);
  const firstAvg = half >= 3 ? mean(rated.slice(0, half).map((s) => s.rating)) : null;
  const secondAvg = half >= 3 ? mean(rated.slice(half).map((s) => s.rating)) : null;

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
          <StatTile value={rated.length ? <CountUp value={mean(rated.map((s) => s.rating))} decimals={1} /> : '—'} label="דירוג ממוצע" />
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

function buildInsights(shots: Shot[], user: UserProfile | undefined): Insight[] {
  const insights: Insight[] = [];
  const refStop = user?.preferredStopGrams ?? DEFAULT_STOP_GRAMS;

  // הזמן שמקבל את הדירוג הגבוה, אחרי תיקון לאותה עצירה
  const timeStats = timeBands(user)
    .map((b) => {
      const inBand = shots.filter((s) => {
        const sec = comparableSec(s, refStop);
        return sec !== null && b.test(sec);
      });
      return { label: b.label, count: inBand.length, avg: mean(inBand.map((s) => s.rating)) };
    })
    .filter((b) => b.count >= 3)
    .sort((a, b) => b.avg - a.avg);
  if (timeStats.length >= 2) {
    insights.push({
      icon: '⏱️',
      text: `הדירוג הממוצע הגבוה ביותר עד כה: שוטים של ${timeStats[0].label} שניות (מתוקן ל-${refStop} גרם), ${timeStats[0].avg.toFixed(1)} (${timeStats[0].count} שוטים). זה עדיין לא מוכיח שהזמן הוא הסיבה.`,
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
function RecurringProblemsCard({ shots, beans, bags, grinders }: {
  shots: Shot[]; beans: Bean[]; bags: Bag[]; grinders: Grinder[];
}) {
  const problems = analyzeRecurringProblems({ shots, beans, bags, grinders });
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

// ===== אמינות ההמלצות: כמה מהשינויים שיושמו שיפרו =====
// shots כבר מסונן לפולים שנבחרו. המנוע הקודם נספר בנפרד: התוצאות שלו לא
// מעידות על ההמלצות של היום.
const MIN_FOLLOWED = 5; // מתחת לזה אחוז הוא רעש, לא רקורד

const changesText = (n: number) => (n === 1 ? 'שינוי אחד' : `${n} שינויים`);

function AdviceReliabilityCard({ shots, grinders, scopeName = null }: {
  shots: Shot[]; grinders: Grinder[]; scopeName?: string | null;
}) {
  const outcomes = auditAllAdvice(shots, grinders);
  if (outcomes.length === 0) return null;
  const now = summarizeAudit(outcomes.filter((o) => o.engineVersion === ENGINE_VERSION));
  const old = summarizeAudit(outcomes.filter((o) => o.engineVersion !== ENGINE_VERSION));

  return (
    <div className="card">
      <h2><BrainIcon size={20} /> אמינות ההמלצות{scopeName ? ` — ${scopeName}` : ''}</h2>
      {now.followed >= MIN_FOLLOWED ? (
        <div className="stat-grid">
          <StatTile value={<CountUp value={now.followed} />} label="שינויים שיישמת" />
          <StatTile value={<CountUp value={now.improved} />} label="מהם שיפרו" />
          <StatTile value={<CountUp value={Math.round((now.improved / now.followed) * 100)} suffix="%" />} label="אחוז הצלחה" />
        </div>
      ) : (
        <p className="small" style={{ margin: '2px 0' }}>
          במנוע הנוכחי יישמת עד כה {changesText(now.followed)}. האחוז יופיע אחרי {MIN_FOLLOWED}.
        </p>
      )}
      <p className="muted small" style={{ marginTop: 10 }}>
        נספרים רק שינויים ממשיים: טחינה, טמפרטורה, עצירה או חזרה להגדרות קודמות.
        {now.kept > 0 && ` ${now.kept === 1 ? 'פעם אחת' : `${now.kept} פעמים`} ההמלצה הייתה לשמור על המתכון ושמרת.`}
        {now.notFollowed > 0 && ` ${changesText(now.notFollowed)} ${now.notFollowed === 1 ? 'שהומלץ לא יושם' : 'שהומלצו לא יושמו'}.`}
      </p>
      {old.followed > 0 && (
        <p className="muted small" style={{ marginTop: 6 }}>
          המנוע הקודם, לא נספר כאן: {old.followed === 1
            ? `השינוי היחיד שיישמת ${old.improved ? 'שיפר' : 'לא שיפר'}.`
            : `${old.improved} מתוך ${changesText(old.followed)} שיישמת שיפרו.`}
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
  const refStop = user?.preferredStopGrams ?? DEFAULT_STOP_GRAMS;
  const times = timedShots(valid, refStop);
  const avgTime = times.sec.length ? mean(times.sec) : null;
  const avgRatio = mean(valid.map((s) => shotRatio(s)));
  const avgDose = mean(valid.map((s) => s.doseGrams));
  const avgYield = mean(valid.map((s) => s.yieldGrams));
  const { flow: avgFlow, missing: noFlow } = averageFlow(valid);

  // סדרות
  const ratingPoints: Point[] = last30.map((s) => ({ label: dateLabel(s), value: s.rating }));
  const ratingMA = movingAvg(last30.map((s) => s.rating), 5);
  // הזמנים מתוקנים לאותה עצירה, אחרת הרצועה של הטווח לא אומרת עליהם כלום
  const timeMin = user?.preferredTimeMinSec ?? DEFAULT_TIME_MIN_SEC;
  const timeMax = user?.preferredTimeMaxSec ?? DEFAULT_TIME_MAX_SEC;
  const timePoints: Point[] = last30.flatMap((s) => {
    const sec = comparableSec(s, refStop);
    return sec === null ? [] : [{ label: dateLabel(s), value: Math.round(sec * 10) / 10 }];
  });
  const { missing: untimedPoints } = timedShots(last30, refStop);
  const ratioPoints: Point[] = last30
    .filter((s) => shotRatio(s) > 0)
    .map((s) => ({ label: dateLabel(s), value: Math.round(shotRatio(s) * 100) / 100 }));

  // טחינה — לפי המטחנה של השוט החדש ביותר בפולים המוצגים
  const grindGrinderId = scoped[scoped.length - 1]?.grinderId;
  const grindGrinder = grinders.find((g) => g.id === grindGrinderId);
  const grindShots = scoped
    .filter((s) => s.grinderId === grindGrinderId && s.grindSetting > 0)
    .slice(-30);
  const grindPoints: Point[] = grindShots.map((s) => ({ label: dateLabel(s), value: s.grindSetting }));
  // קווי הפרדה בכל החלפת פולים — כשמציגים הכול, הקפיצה היא פולים חדשים
  const grindMarkers = grindShots
    .map((s, i) => {
      const before = grindShots[i - 1];
      if (!before) return null;
      if (s.beanId !== before.beanId) return { index: i, label: beanName(s.beanId) };
      return grindGrinder && !sameNumbering(grindGrinder, before.createdAt, s.createdAt)
        ? { index: i, label: 'מספור חדש' } : null;
    })
    .filter((m): m is { index: number; label: string } => m !== null);

  // מפת החום משווה מספרי טחינה, ולכן רק מטחנה אחת והמספור הנוכחי שלה
  const heatShots = grindGrinder
    ? valid.filter((s) => s.grinderId === grindGrinderId && sameNumbering(grindGrinder, s.createdAt))
    : [];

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

  const spread = latestPrepSpread(scoped, bags, grinders);

  const insights = buildInsights(scoped, user);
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
            <StatTile value={avgTime === null ? '—' : <CountUp value={avgTime} decimals={0} suffix="s" />} label={`זמן ממוצע (ל-${refStop} גרם)`} />
            <StatTile value={<CountUp value={avgRatio} decimals={1} prefix="1:" />} label="יחס ממוצע" />
            <StatTile value={<CountUp value={avgDose} decimals={1} suffix="g" />} label="מנה ממוצעת" />
            <StatTile value={<CountUp value={avgYield} decimals={1} suffix="g" />} label="יוצא בכוס (Yield)" />
            <StatTile value={avgFlow === null ? '—' : <CountUp value={avgFlow} decimals={2} />} label="זרימה (גרם/שנ')" />
          </div>
          {times.missing > 0 && (
            <p className="muted small" style={{ marginTop: 8 }}>{untimedText(times.missing)}</p>
          )}
          {noFlow > 0 && (
            <p className="muted small" style={{ marginTop: 8 }}>
              {shotsText(noFlow)} {noFlow === 1
                ? 'לא נכלל בזרימה, כי משקל העצירה שלו לא נמדד.'
                : 'לא נכללו בזרימה, כי משקל העצירה שלהם לא נמדד.'}
            </p>
          )}
        </div>
      )}

      {/* עקביות */}
      {show('consistency') && (
        <div className="card">
          <h2><TargetIcon size={20} /> פיזור ההכנה{scopeId ? ` — ${beanName(scopeId)}` : ''}</h2>
          {spread ? (
            <>
              <div className="stat-grid">
                <StatTile value={<CountUp value={spread.sdSec} decimals={1} prefix="±" suffix="s" />} label="פיזור בזמן" />
                <StatTile value={<CountUp value={spread.shots} />} label="שוטים זהים" />
              </div>
              <p className="muted small" style={{ marginTop: 10 }}>
                בטחינה {spread.grind} ומנה {spread.dose} גרם: כמה הזמן זז כשאותה טחינה, מנה, עצירה וטמפרטורה חוזרות באותה שקית, אחרי תיקון לגיל הפולים, כשאפשר למדוד אותו.
                {spread.unstable
                  ? ' זה הרבה. כדאי להקפיד על פיזור אחיד (WDT) והידוק ישר.'
                  : ' זו הכנה יציבה.'}
              </p>
            </>
          ) : (
            <p className="muted small">
              פיזור ההכנה נמדד על ההגדרות של השוט האחרון שנרשם בו משקל עצירה, ומופיע כשיש באותה שקית שישה שוטים בהגדרות האלה. בסלסלה מלחיצה הוא לא נמדד.
            </p>
          )}
        </div>
      )}

      {/* ניתוח טחינה — הפולים שנבחרו מכל השקיות שלהם, אבל רק במטחנה ובמספור הנוכחיים.
          הקשר בין הטחינה לזמן נלמד מכל הפולים, ולכן מועבר כל היומן */}
      {show('grind') && (
        <GrindAnalysisCard beanId={scopeId} shots={shots} bags={bags} beans={beans} grinders={grinders} user={user} />
      )}

      {show('quality') && <RecurringProblemsCard shots={scoped} beans={beans} bags={bags} grinders={grinders} />}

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
      {show('trends') && (timePoints.length >= 2 || untimedPoints > 0) && (
        <div className="card">
          <h2><TimerIcon size={20} /> זמן חליטה לאורך זמן</h2>
          {timePoints.length >= 2 && (
            <>
              <LineChart points={timePoints} unit="s" band={{ from: timeMin, to: timeMax, label: `הטווח שלך ${timeMin}–${timeMax}` }} />
              <p className="muted small">
                הזמנים מתוקנים לעצירה ב-{refStop} גרם, והרצועה היא הטווח שהגדרת. הזמן שנמדד בפועל מופיע ביומן.
              </p>
            </>
          )}
          {untimedPoints > 0 && <p className="muted small">{untimedText(untimedPoints)}</p>}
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
      {show('trends') && grindPoints.length >= 2 && grindGrinder && (
        <div className="card">
          <h2><GearIcon size={20} /> דרגת טחינה לאורך זמן — {grindGrinder.name}</h2>
          <LineChart points={grindPoints} markers={grindMarkers} />
          <p className="muted small">
            מסע הכיול שלך: שינויי הטחינה מספרים איך התאמת את עצמך לפולים ולטריות שלהם.
            {grindMarkers.length > 0 && ' הקו המקווקו האנכי = החלפת פולים או מספור חדש בחוגה. הקפיצה שאחריו אינה סחיפה.'}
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
      {show('quality') && grindGrinder && <GrindTimeHeatmap shots={heatShots} grinder={grindGrinder} user={user} />}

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

import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/database';
import { weeklySummary, weeksBackWithData, TARGET_RATING } from '../services/stats';
import { makeInRange } from '../services/coffee/context';
import { DEFAULT_STOP_GRAMS } from '../services/coffee/target';
import { shotRatio } from '../domain/types';
import { CountUp, ScreenSkeleton, StatTile } from './components';
import { formatDateTime, rangeText, ratingClass, shotsText, shotWeights } from './labels';
import { BackIcon, BulbIcon, ForwardIcon } from './icons';

// ===== סיכום שבועי =====
// המוטיב: טבעת הטיימר החתומה של האפליקציה בתפקיד חדש — מד הממוצע השבועי.
// נבחר בפרוטוטייפ (וריאציה C): כניסה מבאנר שקט במסך הבית.

const DAY_NAMES = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'];
const FULL_DAY_NAMES = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
const RING_R = 62;
const RING_C = 2 * Math.PI * RING_R;

function weekLabel(start: Date, end: Date): string {
  const opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long' };
  const last = new Date(end.getTime() - 86400000);
  const sameMonth = start.getMonth() === last.getMonth();
  const to = last.toLocaleDateString('he-IL', opts);
  // באותו חודש הטווח הוא שני מספרים, ונקרא משמאל לימין. בין חודשים הוא משפט עברי
  return sameMonth
    ? to.replace(String(last.getDate()), rangeText(start.getDate(), last.getDate()))
    : `${start.toLocaleDateString('he-IL', opts)} עד ${to}`;
}

export function WeeklySummaryScreen() {
  const data = useLiveQuery(async () => {
    const [shots, beans, grinders, users] = await Promise.all([
      db.shots.orderBy('createdAt').toArray(),
      db.beans.toArray(),
      db.grinders.toArray(),
      db.users.toArray(),
    ]);
    return { shots, beans, grinders, user: users[0] };
  });
  const [offset, setOffset] = useState(0);

  if (!data) return <ScreenSkeleton cards={2} tiles={4} />;
  const { shots, beans, grinders, user } = data;
  const beanMap = new Map(beans.map((b) => [b.id, b]));

  const maxBack = weeksBackWithData(shots);
  const wk = weeklySummary(shots, offset, makeInRange(user, beans, grinders, shots));
  const unmeasured = wk.count - wk.measurable;
  const refStop = user?.preferredStopGrams ?? DEFAULT_STOP_GRAMS;
  const week = offset === 0 ? 'השבוע' : 'בשבוע ההוא';
  const diff = wk.avgRating !== null && wk.prevAvg !== null
    ? Math.round((wk.avgRating - wk.prevAvg) * 10) / 10
    : null;
  const maxDay = Math.max(...wk.days, 1);

  // תובנה: היום החזק של השבוע (דירוג ממוצע גבוה ביותר, לפחות שוט מדורג אחד)
  let insight: string | null = null;
  if (wk.count >= 2) {
    let bestDay = -1;
    let bestAvg = 0;
    wk.dayAvgRatings.forEach((avg, i) => {
      if (avg !== null && avg > bestAvg) { bestAvg = avg; bestDay = i; }
    });
    if (bestDay >= 0 && wk.daysWithCoffee > 1) {
      insight = `יום ${FULL_DAY_NAMES[bestDay]} הוא היום החזק של השבוע — ממוצע ${bestAvg.toFixed(1)} על ${wk.days[bestDay]} ${wk.days[bestDay] === 1 ? 'שוט' : 'שוטים'}.`;
    }
  }

  // הדופק שלך: שינוי אחוז חלון-היעד מול השבוע שעבר
  const pulseDiff =
    wk.inTargetPct !== null && wk.prevInTargetPct !== null
      ? wk.inTargetPct - wk.prevInTargetPct
      : null;
  const pulseNote =
    wk.inTargetPct === null
      ? ''
      : wk.inTargetPct >= 60 && wk.inTargetCount * 2 > wk.count
        ? 'יד יציבה — רוב השוטים שלך נוחתים בול. זו הרמה של בריסטה עקבי.'
        : pulseDiff !== null && pulseDiff >= 10
          ? 'העקביות שלך בעלייה — ממשיכים באותה הכנה.'
          : pulseDiff !== null && pulseDiff <= -10
            ? 'ירידה בעקביות — שווה לחזור להכנה מוקפדת (WDT, טמפינג ישר) לפני ניסויים.'
            : 'כל שוט בטווח היעד מעלה את המספר הזה.';

  const ringValue = wk.avgRating ?? 0;
  const dash = (ringValue / 10) * RING_C;

  return (
    <div>
      <div className="card">
        <div className="wk-nav">
          <button
            type="button" className="round-btn"
            aria-label="שבוע קודם"
            disabled={offset >= maxBack}
            onClick={() => setOffset(offset + 1)}
          >
            <BackIcon size={20} />
          </button>
          <span className="wk-range">
            {weekLabel(wk.start, wk.end)}
            {offset === 0 && <span className="muted small" style={{ display: 'block' }}>השבוע</span>}
          </span>
          <button
            type="button" className="round-btn"
            aria-label="שבוע הבא"
            disabled={offset === 0}
            onClick={() => setOffset(offset - 1)}
          >
            <ForwardIcon size={20} />
          </button>
        </div>

        {wk.count === 0 ? (
          <p className="muted" style={{ textAlign: 'center', padding: '18px 0' }}>
            אין שוטים בשבוע הזה.
          </p>
        ) : (
          <>
            {/* טבעת הממוצע — אחותה של טבעת הטיימר */}
            {wk.avgRating !== null && (
              <div className="wk-ring" dir="ltr">
                <svg width="164" height="164" viewBox="0 0 164 164" aria-hidden="true">
                  <circle cx="82" cy="82" r={RING_R} fill="none" stroke="var(--bg-elevated)" strokeWidth="9" />
                  <circle
                    cx="82" cy="82" r={RING_R} fill="none"
                    stroke="var(--accent)" strokeWidth="9" strokeLinecap="round"
                    strokeDasharray={`${dash} ${RING_C}`}
                    transform="rotate(-90 82 82)"
                  />
                </svg>
                <div className="wk-ring-num">
                  <span className="n">{wk.avgRating.toFixed(1)}</span>
                  <span className="l" dir="rtl">
                    ממוצע שבועי
                    {diff !== null && diff !== 0 && (
                      <b style={{ display: 'block', color: diff > 0 ? 'var(--good)' : 'var(--warn)' }}>
                        {diff > 0 ? '‎↑' : '‎↓'}{Math.abs(diff).toFixed(1)}
                      </b>
                    )}
                  </span>
                </div>
              </div>
            )}

            <div className="stat-grid">
              <StatTile value={<CountUp value={wk.count} />} label="שוטים" />
              <StatTile value={wk.bestShot ? <CountUp value={wk.bestShot.rating} /> : '—'} label="הכי טוב" />
              <StatTile value={<CountUp value={wk.daysWithCoffee} />} label="ימים עם קפה" />
              <StatTile
                value={wk.inTargetPct !== null ? <CountUp value={wk.inTargetPct} suffix="%" /> : '—'}
                label="בטווח היעד"
              />
            </div>
          </>
        )}
      </div>

      {/* הדופק שלך — טרנד עקביות מול השבוע שעבר */}
      {wk.count > 0 && (
        <div className="card">
          <h2>הדופק שלך</h2>
          {wk.inTargetPct === null ? (
            <p className="small" style={{ margin: 0 }}>
              אי אפשר לשפוט את הזמן של השוטים {week}. כדי להשוות צריך משקל עצירה קרוב ל-{refStop} גרם, בסלסלה שאינה מלחיצה.
            </p>
          ) : (
            <>
              <p className="small" style={{ margin: '2px 0 8px' }}>
                <b>{wk.inTargetPct}%</b> מהשוטים שאפשר היה לשפוט {week} היו בטווח היעד
                {' '}({wk.inTargetCount} מתוך {wk.measurable}): הזמן, מתוקן ל-{refStop} גרם, בטווח שלך עם סטייה של עד 2 שניות או בטווח של מתכון מאושר, <b>וגם</b> דירוג {TARGET_RATING}+.
                {unmeasured > 0 && ` ${shotsText(unmeasured)} ${unmeasured === 1
                  ? 'לא נספר, כי אין איך להשוות את הזמן שלו.'
                  : 'לא נספרו, כי אין איך להשוות את הזמן שלהם.'}`}
                {pulseDiff !== null && pulseDiff !== 0 && (
                  <b style={{ color: pulseDiff > 0 ? 'var(--good)' : 'var(--warn)' }}>
                    {' '}{pulseDiff > 0 ? '‎↑' : '‎↓'}{Math.abs(pulseDiff)} נק' {offset === 0 ? 'מול שבוע שעבר' : 'מול השבוע שלפניו'}.
                  </b>
                )}
              </p>
              <p className="muted small" style={{ margin: 0 }}>
                {pulseNote}
              </p>
            </>
          )}
        </div>
      )}

      {wk.count > 0 && (
        <div className="card">
          <h2>שוטים לפי יום</h2>
          <div className="wk-days">
            {wk.days.map((n, i) => (
              <span className="wk-day" key={i}>
                <i
                  className={n ? '' : 'z'}
                  style={{ height: n ? 16 + (n / maxDay) * 58 : 6 }}
                  title={`${DAY_NAMES[i]}: ${n} שוטים`}
                />
                <em>{DAY_NAMES[i]}</em>
              </span>
            ))}
          </div>
        </div>
      )}

      {wk.bestShot && (
        <div className="card">
          <h2>השוט של השבוע</h2>
          <div className="shot-item" style={{ cursor: 'default' }}>
            <span className={`shot-rating ${ratingClass(wk.bestShot.rating)}`}>{wk.bestShot.rating}</span>
            <span style={{ flex: 1 }}>
              <span style={{ display: 'block' }}>{beanMap.get(wk.bestShot.beanId)?.name ?? 'פולים שנמחקו'}</span>
              <span className="muted small" style={{ display: 'block' }}>
                {shotWeights(wk.bestShot)} · {wk.bestShot.brewTimeSec} שניות · יחס 1:{shotRatio(wk.bestShot).toFixed(1)}
              </span>
              <span className="muted small" style={{ display: 'block' }}>{formatDateTime(wk.bestShot.createdAt)}</span>
            </span>
          </div>
        </div>
      )}

      {insight && (
        <div className="one-var-banner" style={{ display: 'flex', gap: 8, alignItems: 'flex-start', marginBottom: 12 }}>
          <BulbIcon size={18} /> <span>{insight}</span>
        </div>
      )}
    </div>
  );
}

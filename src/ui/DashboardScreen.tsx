import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/database';
import { compareBeans, monthlyBreakdown, topShots, ratingTrend } from '../services/stats';
import { computeInsights } from '../services/learning';
import { timedShots } from '../services/coffee/summary';
import { DEFAULT_STOP_GRAMS } from '../services/coffee/target';
import { analyzable } from '../services/shotFilter';
import { shotRatio, type RoastLevel, type Shot } from '../domain/types';
import { BarChart, type Point } from './charts';
import { CountUp, StatTile, EmptyState, ScreenSkeleton } from './components';
import { TASTE_LABELS, formatDateTime, ratingClass, roastLabel, shotWeights, untimedText } from './labels';
import { BeanIcon, CalendarIcon, ChartIcon, FlameIcon, GearIcon, TasteIcon, TrendDownIcon, TrendIcon, TrophyIcon } from './icons';

// "מבט על" — נטמע כקטגוריה בתוך מסך הניתוח (AnalyticsScreen);
// גרפי המגמה לאורך זמן חיים בקטגוריית "מגמות" שם, לא כאן.
//
// beanId: מסנן הפולים של מסך הניתוח. ריק = כל הפולים. כשהוא מסונן,
// כל המדדים כאן מחושבים על אותם פולים בלבד — כולל ה-KPI, הפילוחים
// והטופ/פלופ. השוואת הפולים היא היחידה שנעלמת: אין מה להשוות לעצמך.
export function DashboardScreen({ beanId = '' }: { beanId?: string }) {
  const data = useLiveQuery(async () => {
    const [shots, beans, grinders, users] = await Promise.all([
      db.shots.orderBy('createdAt').toArray(), // ישן→חדש לגרפים
      db.beans.toArray(),
      db.grinders.toArray(),
      db.users.toArray(),
    ]);
    return { shots, beans, grinders, user: users[0] };
  });

  if (!data) return <ScreenSkeleton cards={2} tiles={4} />;
  const { shots: allShots, beans, grinders, user } = data;
  const refStop = user?.preferredStopGrams ?? DEFAULT_STOP_GRAMS;
  const shots = beanId ? allShots.filter((s) => s.beanId === beanId) : allShots;

  if (shots.length === 0) {
    return (
      <div className="card">
        {beanId ? (
          <EmptyState icon={<ChartIcon size={40} />} text="אין עדיין שוטים בפולים האלה" hint="בחר פולים אחרים במסנן, או תעד שוט ראשון מהשקית הזו." />
        ) : (
          <EmptyState icon={<ChartIcon size={40} />} text="ה-Dashboard יתעורר לחיים אחרי השוטים הראשונים" hint="כל שוט שתתעד יוסיף נתונים לגרפים ולתובנות." />
        )}
      </div>
    );
  }

  const beanMap = new Map(beans.map((b) => [b.id, b]));
  const scopeName = beanId ? beanMap.get(beanId)?.name ?? 'פולים שנמחקו' : null;
  const roastMap = new Map<string, RoastLevel>(beans.map((b) => [b.id, b.roastLevel]));
  const newestFirst = [...shots].reverse();
  const insights = computeInsights(shots, roastMap, refStop);
  const { missing: untimed } = timedShots(analyzable(shots), refStop);
  const trend = ratingTrend(newestFirst);

  const beanComparison = compareBeans(beans, shots);
  const monthly = monthlyBreakdown(shots);

  // פילוח לפי מטחנה
  const grinderPoints: Point[] = grinders
    .map((g) => {
      const gShots = analyzable(shots).filter((s) => s.grinderId === g.id);
      if (gShots.length === 0) return null;
      return {
        label: `${g.name} (${gShots.length})`,
        value: Math.round((gShots.reduce((a, s) => a + s.rating, 0) / gShots.length) * 10) / 10,
      };
    })
    .filter((p): p is Point => p !== null);

  // פילוח לפי קלייה
  const roastPoints: Point[] = insights.roastPreference.map((r) => ({
    label: `${roastLabel(r.roastLevel)} (${r.count})`,
    value: Math.round(r.avgRating * 10) / 10,
  }));

  const best10 = topShots(shots, 10);
  const worst5 = topShots(shots, 5, true).filter((s) => s.rating <= 5);

  return (
    <div>
      <div className="card">
        <h2><ChartIcon size={20} /> מבט על{scopeName ? ` — ${scopeName}` : ''}</h2>
        <div className="stat-grid">
          <StatTile value={<CountUp value={shots.length} />} label="שוטים ביומן" />
          <StatTile value={insights.shotCount ? <CountUp value={insights.avgRating} decimals={1} /> : '—'} label="דירוג ממוצע" />
          <StatTile
            value={insights.sweetSpot.ratio ? <CountUp value={insights.sweetSpot.ratio} decimals={1} prefix="1:" /> : '—'}
            label="היחס המנצח שלי"
          />
          <StatTile
            value={insights.sweetSpot.brewTime ? <CountUp value={Math.round(insights.sweetSpot.brewTime)} suffix="s" /> : '—'}
            label={`הזמן המנצח שלי (ל-${refStop} גרם)`}
          />
        </div>
        {untimed > 0 && (
          <p className="muted small" style={{ marginTop: 8 }}>{untimedText(untimed)}</p>
        )}
        {trend.direction !== 'insufficient' && (
          <p className="muted small" style={{ marginTop: 8, display: 'flex', gap: 7, alignItems: 'center' }}>
            {trend.direction === 'up' && <><TrendIcon size={17} strokeWidth={2} /> <span>מגמה חיובית בשקית האחרונה: {trend.previousAvg.toFixed(1)} ← {trend.recentAvg.toFixed(1)}</span></>}
            {trend.direction === 'down' && <><TrendDownIcon size={17} strokeWidth={2} /> <span>מגמה שלילית בשקית האחרונה: {trend.previousAvg.toFixed(1)} ← {trend.recentAvg.toFixed(1)}</span></>}
            {trend.direction === 'stable' && <span>יציב סביב {trend.recentAvg.toFixed(1)} בשקית האחרונה</span>}
          </p>
        )}
      </div>

      {!beanId && beanComparison.length > 0 && (
        <div className="card">
          <h2><BeanIcon size={20} /> השוואת פולים (דירוג ממוצע)</h2>
          <BarChart
            points={beanComparison.map((b) => ({
              label: `${b.bean.name} (${b.shots})`,
              value: Math.round(b.avgRating * 10) / 10,
            }))}
            maxValue={10}
          />
        </div>
      )}

      {roastPoints.length > 1 && (
        <div className="card">
          <h2><FlameIcon size={20} /> השוואת קליות (דירוג ממוצע)</h2>
          <BarChart points={roastPoints} maxValue={10} />
        </div>
      )}

      {grinderPoints.length > 1 && (
        <div className="card">
          <h2><GearIcon size={20} /> פילוח לפי מטחנה (דירוג ממוצע)</h2>
          <BarChart points={grinderPoints} maxValue={10} />
        </div>
      )}

      {monthly.length > 1 && (
        <div className="card">
          <h2><CalendarIcon size={20} /> פילוח חודשי (שוטים)</h2>
          <BarChart
            points={monthly.slice(-12).map((m) => ({
              label: m.avgRating === null ? m.month : `${m.month} (ממוצע ${m.avgRating.toFixed(1)})`,
              value: m.shots,
            }))}
          />
        </div>
      )}

      {insights.tasteProfile.length > 0 && (
        <div className="card">
          <h2><TasteIcon size={20} /> פרופיל הטעם שלי</h2>
          <p className="muted small">אילו טעמים מופיעים בשוטים שלך, ומה הדירוג הממוצע כשהם מופיעים:</p>
          {insights.tasteProfile.length > 0 && (
            <table className="data">
              <thead>
                <tr><th>טעם</th><th>הופעות</th><th>דירוג ממוצע</th></tr>
              </thead>
              <tbody>
                {insights.tasteProfile.map((t) => (
                  <tr key={t.tag}>
                    <td>{TASTE_LABELS[t.tag]}</td>
                    <td>{t.count}</td>
                    <td>{t.avgRating.toFixed(1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      <div className="card">
        <h2><TrophyIcon size={20} /> Top 10 שוטים</h2>
        {best10.map((s) => <ShotRow key={s.id} shot={s} beanName={beanMap.get(s.beanId)?.name} />)}
      </div>

      {worst5.length > 0 && (
        <div className="card">
          <h2><TrendDownIcon size={20} /> השוטים הפחות מוצלחים</h2>
          <p className="muted small">כדאי להציץ מה השתבש — לרוב יש דפוס חוזר.</p>
          {worst5.map((s) => <ShotRow key={s.id} shot={s} beanName={beanMap.get(s.beanId)?.name} />)}
        </div>
      )}
    </div>
  );
}

function ShotRow({ shot, beanName }: { shot: Shot; beanName?: string }) {
  return (
    <div className="shot-item" style={{ cursor: 'default' }}>
      <div className={`shot-rating ${ratingClass(shot.rating)}`}>{shot.rating}</div>
      <div style={{ flex: 1 }}>
        <div>{beanName ?? 'פולים שנמחקו'}</div>
        <div className="muted small">
          {shotWeights(shot)} · {shot.brewTimeSec} שניות · יחס 1:{shotRatio(shot).toFixed(1)}
        </div>
        <div className="muted small">{formatDateTime(shot.createdAt)}</div>
      </div>
    </div>
  );
}

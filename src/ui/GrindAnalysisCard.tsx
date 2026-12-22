import { useMemo } from 'react';
import type { Bag, Bean, Grinder, Shot, UserProfile } from '../domain/types';
import { analyzeGrind, NO_RESPONSE_TEXT } from '../services/grindAnalysis';
import { makeInRange } from '../services/coffee/context';
import { DEFAULT_STOP_GRAMS } from '../services/coffee/target';
import { ScatterChart } from './charts';
import { CountUp, EmptyState, StatTile } from './components';
import { formatDateTime, shotWeights } from './labels';
import { BulbIcon, GearIcon, TargetIcon, TimerIcon, TrophyIcon } from './icons';

// ===== ניתוח טחינה =====
// כרטיס אחד לכל השאלה "מה הטחינה תרמה בפולים האלה": טבלת הדרגות, שער
// ההמרה בין צעד טחינה לשניות, מי טובה יותר (או שאין הכרעה), השוט הטוב
// ביותר, והמסקנה. החישוב כולו ב-services/grindAnalysis.ts.
//
// beanId ריק = "כל הפולים יחד" במסנן. השוואת טחינה בין זני פולים שונים
// חסרת משמעות — לכל זן קיר דק אחר וחלון זמן אחר — ולכן נעצרים כאן.
export function GrindAnalysisCard({ beanId, shots, bags, beans, grinders, user }: {
  beanId: string;
  shots: Shot[];
  bags: Bag[];
  beans: Bean[];
  grinders: Grinder[];
  user: UserProfile | undefined;
}) {
  const refStop = user?.preferredStopGrams ?? DEFAULT_STOP_GRAMS;
  const analysis = useMemo(() => {
    if (!beanId) return null;
    return analyzeGrind({
      shots, beanId, bags, beans, grinders, refStop,
      inRange: makeInRange(user, beans, grinders, shots),
    });
  }, [beanId, shots, bags, beans, grinders, user, refStop]);

  if (!beanId) {
    return (
      <div className="card">
        <h2><GearIcon size={20} /> ניתוח טחינה</h2>
        <EmptyState
          icon={<GearIcon size={40} />}
          text="בחר פולים בודדים כדי לנתח טחינה"
          hint="לכל זן פולים קיר דק אחר וחלון זמן אחר — השוואת דרגות טחינה בין זנים שונים לא אומרת כלום."
        />
      </div>
    );
  }

  if (!analysis) {
    return (
      <div className="card">
        <h2><GearIcon size={20} /> ניתוח טחינה</h2>
        <EmptyState
          icon={<GearIcon size={40} />}
          text="אין עדיין שתי דרגות טחינה להשוות במטחנה ובמספור הנוכחיים."
        />
      </div>
    );
  }

  const { rows, response, verdict, best, sweetSpot, winningTime, floor, points, conclusions, beanName, grinderName, totalShots, untimed } = analysis;

  const scatter = points.map(({ shot, sec }) => ({
    x: shot.grindSetting,
    y: sec,
    highlight: shot.rating >= 8,
    label: `טחינה ${shot.grindSetting}: ${shot.brewTimeSec} שניות`
      + `${Math.round(sec) === Math.round(shot.brewTimeSec) ? '' : `, שהן ${Math.round(sec)} ל-${refStop} גרם`}`
      + ` · דירוג ${shot.rating}`,
  }));

  const neededText = winningTime && `כדי להכריז צריך פער של ${winningTime.needed.toFixed(2)} לפחות.`;

  return (
    <>
      <div className="card">
        <h2><GearIcon size={20} /> ניתוח טחינה — {beanName}</h2>
        <p className="muted small" style={{ marginTop: 0 }}>
          {totalShots} שוטים ברי-ניתוח על {rows.length} דרגות טחינה: השוטים של הפולים האלה על המטחנה והמספור הנוכחיים.
          המטחנה: {grinderName}. הזמן בטבלה הוא מה שנמדד בפועל, ממוצע כשיש כמה שוטים על אותה דרגה.
        </p>

        <div style={{ overflowX: 'auto' }}>
          <table className="data">
            <thead>
              <tr>
                <th>טחינה</th>
                <th>שוטים</th>
                <th>דירוג</th>
                <th>זמן עצירה</th>
                <th>יחס</th>
                <th>בטווח</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.grindSetting}>
                  <th style={{ whiteSpace: 'nowrap' }}>
                    {r.grindSetting}
                    {r.isCurrent && <span className="badge accent" style={{ marginInlineStart: 6 }}>עכשיו</span>}
                    {floor !== null && r.grindSetting <= floor
                      && <span className="badge warn" style={{ marginInlineStart: 6 }}>נחנק</span>}
                  </th>
                  <td>{r.shots}</td>
                  <td style={{ fontWeight: 700 }}>{r.avgRating.toFixed(1)}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    {r.avgTimeSec !== null ? `${r.avgTimeSec.toFixed(1)}s` : '—'}
                    {/* טווח, כדי ששוט בודד לא ייראה כמו ממוצע ושפיזור לא ייעלם בממוצע */}
                    {r.minTimeSec !== null && r.maxTimeSec !== null && r.minTimeSec !== r.maxTimeSec && (
                      <span className="muted small" style={{ display: 'block' }}>
                        {r.minTimeSec}–{r.maxTimeSec}
                      </span>
                    )}
                  </td>
                  <td>{r.avgRatio !== null ? `1:${r.avgRatio.toFixed(1)}` : '—'}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    {r.inTargetPct !== null ? `${r.inTargetPct}%` : '—'}
                    {/* בשורה משלו: באותה שורה העמודה נחתכת בטלפון */}
                    {r.inTargetPct !== null && (
                      <span className="muted small" style={{ display: 'block' }}>{r.judgedShots}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="muted small" style={{ marginTop: 8 }}>
          המספר הקטן מתחת לזמן הוא הטווח בפועל — הכי מהיר עד הכי איטי על אותה דרגה.
          "בטווח" = אחוז השוטים שהזמן שלהם היה בטווח שלך, עם מרווח של 2 שניות מסביב לטווח (ורחב יותר כשמתכון מאושר של הפולים רחוק ממנו), וגם קיבלו 8+,
          מתוך השוטים שאפשר להשוות. המספר הקטן מתחת לאחוז הוא כמה כאלה היו.
        </p>
      </div>

      {/* מי טובה יותר — או שאין הכרעה */}
      {verdict && (
        <div className={`card${verdict.decisive ? ' accent' : ''}`}>
          <h2><TrophyIcon size={20} /> {verdict.decisive ? `הדרגה שעבדה: ${verdict.best}` : 'אין הכרעה בין הדרגות'}</h2>
          <div className="stat-grid cols-3">
            <StatTile value={<CountUp value={verdict.best} />} label="מובילה" />
            <StatTile value={<CountUp value={verdict.deltaRating} decimals={1} />} label={`פער מ-${verdict.other}`} />
            <StatTile value={<CountUp value={verdict.se} decimals={1} />} label="שגיאת המדידה" />
          </div>
          <p className="muted small" style={{ marginTop: 10 }}>
            טחינה {verdict.best} מובילה מבין הדרגות עם 3 שוטים ומעלה.{' '}
            {verdict.decisive
              ? `הפער גדול מפי שניים משגיאת המדידה — הוא לא צירוף מקרים.`
              : `כדי להכריז על מנצחת צריך פער של לפחות ${verdict.needed.toFixed(2)} נקודות (פי שניים משגיאת המדידה) וגם 0.4 לפחות. כאן הוא ${verdict.deltaRating.toFixed(1)}.`}
          </p>
        </div>
      )}

      {/* צעד טחינה → שניות. אותו מספר שההמלצות משתמשות בו */}
      <div className="card">
          <h2><TimerIcon size={20} /> מה הטחינה עושה לזמן</h2>
          {response ? (
            <div className="stat-grid">
              <StatTile
                value={<CountUp value={response.secPerStep} decimals={1} prefix="+" suffix="s" />}
                label="לכל צעד דק יותר"
              />
              <StatTile value={<CountUp value={response.shots} />} label="שוטים במדידה" />
            </div>
          ) : (
            <p className="small" style={{ color: 'var(--warn)' }}>
              {NO_RESPONSE_TEXT}
            </p>
          )}
          {untimed > 0 && (
            <p className="muted small">
              {untimed === 1
                ? `שוט אחד לא נכנס לחישובי הזמן: לא נרשם בו משקל עצירה, העצירה רחוקה מדי מ-${refStop} גרם, או שהסלסלה מלחיצה.`
                : `${untimed} שוטים לא נכנסו לחישובי הזמן: לא נרשם בהם משקל עצירה, העצירה רחוקה מדי מ-${refStop} גרם, או שהסלסלה מלחיצה.`}
            </p>
          )}
          {scatter.length >= 2 && (
            <>
              <ScatterChart points={scatter} xLabel="דרגת טחינה" yLabel={`זמן ל-${refStop} גרם (שנ')`} />
              <p className="muted small">
                ● מלא = שוט מצוין (8+) · ○ מתאר = השאר. שיפוע ברור משמאל לימין הוא הטחינה;
                עמודה מפוזרת על דרגה אחת היא ההכנה.
              </p>
            </>
          )}
      </div>

      {/* זמן החילוץ המנצח — משווה רצועות זמן לפי הדירוג שהן מייצרות */}
      {winningTime && (
        <div className={`card${winningTime.decisive ? ' accent' : ''}`}>
          <h2><TimerIcon size={20} /> {winningTime.decisive ? 'זמן החילוץ המנצח' : 'זמני חילוץ'}</h2>
          <p className="muted small" style={{ marginTop: 0 }}>הזמנים כאן מתוקנים לעצירה ב-{refStop} גרם.</p>
          <div className="stat-grid cols-3">
            {/* טווח = שני מספרים, ולכן שתי ספירות. הקו ביניהם נשאר במקומו */}
            <StatTile
              value={<><CountUp value={winningTime.best.from} />–<CountUp value={winningTime.best.to} suffix="s" /></>}
              label="רצועת הזמן"
            />
            <StatTile value={<CountUp value={winningTime.best.avgRating} decimals={1} />} label="דירוג ממוצע" />
            {/* בלי רוב לדרגה אחת, דרגה בודדת הייתה מטעה */}
            <StatTile
              value={winningTime.best.grindMajority
                ? <CountUp value={winningTime.best.grindMode} />
                : <><CountUp value={winningTime.best.grindMin} />–<CountUp value={winningTime.best.grindMax} /></>}
              label="הטחינה שם"
            />
          </div>

          {winningTime.bands.length > 1 && (
            <div style={{ overflowX: 'auto', marginTop: 12 }}>
              <table className="data">
                <thead>
                  <tr>
                    <th>זמן חילוץ</th>
                    <th>שוטים</th>
                    <th>דירוג</th>
                    <th>טחינה</th>
                  </tr>
                </thead>
                <tbody>
                  {winningTime.bands.map((b) => (
                    <tr key={`${b.from}-${b.to}`}>
                      <th style={{ whiteSpace: 'nowrap' }}>
                        {b.from}–{b.to}s
                        {b === winningTime.best && winningTime.decisive
                          && <span className="badge accent" style={{ marginInlineStart: 6 }}>מנצחת</span>}
                      </th>
                      <td>{b.shots}</td>
                      <td style={{ fontWeight: 700 }}>{b.avgRating.toFixed(1)}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        {b.grindMin === b.grindMax ? b.grindMin : `${b.grindMin}–${b.grindMax}`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <p className="muted small" style={{ marginTop: 10 }}>
            {winningTime.decisive
              ? `הפער מהרצועה הבאה הוא ${winningTime.delta.toFixed(1)} נקודות. ${neededText} זו רצועת זמן אמיתית ולא מקרה.`
              : winningTime.runnerUp
                ? `הפער מהרצועה הבאה הוא ${winningTime.delta.toFixed(1)} נקודות. ${neededText} הרצועה מובילה, אבל עדיין לא מוכחת.`
                : `רק ברצועה אחת, ${winningTime.best.from}–${winningTime.best.to} שניות, יש לפחות 3 שוטים שאפשר להשוות. אין רצועה שנייה להשוות אליה.`}
            {' '}הרצועות נגזרות מטווח הזמנים שלך בפועל, לא מסולם קבוע.
          </p>
        </div>
      )}

      {/* האזור המנצח — טווח טחינה וזמן, לא נקודה אחת */}
      {sweetSpot && (
        <div className="card">
          <h2><TargetIcon size={20} /> איפה יצאו השוטים הכי טובים</h2>
          <div className="stat-grid cols-3">
            <StatTile
              value={sweetSpot.grindMin === sweetSpot.grindMax
                ? <CountUp value={sweetSpot.grindMin} />
                : <><CountUp value={sweetSpot.grindMin} />–<CountUp value={sweetSpot.grindMax} /></>}
              label="טווח טחינה"
            />
            <StatTile
              value={sweetSpot.timeMin === sweetSpot.timeMax
                ? <CountUp value={sweetSpot.timeMin} suffix="s" />
                : <><CountUp value={sweetSpot.timeMin} />–<CountUp value={sweetSpot.timeMax} suffix="s" /></>}
              label={`טווח זמן ל-${refStop} גרם`}
            />
            <StatTile value={<CountUp value={sweetSpot.shots} />} label={`שוטים ${sweetSpot.minRating}+`} />
          </div>
          <p className="muted small" style={{ marginTop: 10 }}>
            {sweetSpot.grindMajority
              ? <>רוב השוטים הטובים נחתו על טחינה <b>{sweetSpot.grindMode}</b></>
              : <>השוטים הטובים נחתו על טחינה <b>{sweetSpot.grindMin}–{sweetSpot.grindMax}</b></>}, בזמן ממוצע של{' '}
            <b>{sweetSpot.timeAvg} שניות</b>, מתוקן לעצירה ב-{refStop} גרם.
          </p>
        </div>
      )}

      {/* השוט הטוב ביותר */}
      {best && (
        <div className="card">
          <h2><TrophyIcon size={20} /> השוט הטוב ביותר בפולים האלה</h2>
          <p style={{ margin: '4px 0' }}>
            <strong>{best.shot.rating}/10</strong> · טחינה {best.shot.grindSetting} ·{' '}
            {shotWeights(best.shot)} ב-{best.shot.brewTimeSec} שניות
          </p>
          <p className="muted small">
            {formatDateTime(best.shot.createdAt)}
            {best.roastAge !== null && ` · יום ${best.roastAge} מהקלייה`}
          </p>
        </div>
      )}

      {/* המסקנה */}
      {conclusions.length > 0 && (
        <div className="card">
          <h2><BulbIcon size={20} /> המסקנה</h2>
          {conclusions.map((c, i) => (
            <p key={i} className="small" style={{ margin: '6px 0' }}>{c}</p>
          ))}
        </div>
      )}
    </>
  );
}

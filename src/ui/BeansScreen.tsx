import { Fragment, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/database';
import { bagRepo, beanRepo } from '../db/repositories';
import { computeBagUsage } from '../services/stats';
import { AGED_OPTIMAL_DAYS, computeFreshness, formatDeadline, resolveRoastType } from '../services/freshness';
import { DEFAULT_STOP_GRAMS } from '../services/coffee/target';
import { analyzable } from '../services/shotFilter';
import type { Bag, Bean, RoastLevel, RoastType, Shot } from '../domain/types';
import { ConfirmButton, EmptyState, Field, FreshTrack, ScreenSkeleton, Segmented, StatTile } from './components';
import { Sheet } from './Sheet';
import { ROAST_LEVELS, formatDate, ratingClass, shotsText } from './labels';
import { BeanIcon, CalendarIcon, ChevronDownIcon, PlusIcon, SaveIcon, TrashIcon, UndoIcon, WarnIcon } from './icons';

// אפשרויות כמות מוכנות לשקית קפה
const BAG_SIZES = [
  { grams: 250, label: '250 גרם' },
  { grams: 500, label: '500 גרם' },
  { grams: 1000, label: 'קילו (1000 גרם)' },
];

function bagSizeLabel(grams: number): string {
  return BAG_SIZES.find((s) => s.grams === grams)?.label ?? `${grams} גרם`;
}

const ROAST_TYPES = [
  { value: 'fresh' as const, label: 'קלייה טרייה' },
  { value: 'aged' as const, label: 'קלייה ישנה' },
];

// פס טריות: 0 עד 60 יום. הירוק הוא חלון השימוש הטוב, והסמן הוא היום.
//
// שני שעונים, אותו רכיב. בקלייה טרייה יום 0 הוא הקלייה: עד יום 5 הפולים
// משחררים גזים, ומ-45 הטעם יורד. בקלייה ישנה יום 0 הוא פתיחת השקית:
// אין שלב גזים, והשימוש מיטבי עד 30. אותם גבולות כמו ב-services/freshness.
function FreshnessBar({ ageDays, scaleDays, clock }: {
  ageDays: number;
  scaleDays: number;
  clock: 'roast' | 'opened' | 'unknown';
}) {
  const opened = clock === 'opened';
  const [from, to] = opened ? [0, AGED_OPTIMAL_DAYS] : [5, 45];
  const pct = (n: number) => `${Math.max(0, Math.min(100, (n / scaleDays) * 100))}%`;
  return (
    <div className="fresh-bar">
      <FreshTrack windowStart={pct(from)} windowWidth={pct(to - from)} todayAt={pct(ageDays)} />
      <div className="fresh-label muted">
        <span>{opened ? 'פתיחה' : 'קלייה'}</span>
        <span>{opened ? `מיטבי עד יום ${to}` : 'שיא סביב יום 14'}</span>
        <span>דד-ליין, יום {scaleDays}</span>
      </div>
    </div>
  );
}

export function BeansScreen() {
  const data = useLiveQuery(async () => {
    const [beans, bags, shots, users] = await Promise.all([
      db.beans.toArray(),
      db.bags.toArray(),
      db.shots.toArray(),
      db.users.toArray(),
    ]);
    return { beans, bags, shots, user: users[0] };
  });

  const [showForm, setShowForm] = useState(false);
  const [addingBagFor, setAddingBagFor] = useState<string | null>(null);
  // "תעודת סיום" לשקית שסומנה כרגע כנגמרה
  const [farewellBagId, setFarewellBagId] = useState<string | null>(null);
  // שקיות שנגמרו הן היסטוריה, ולכן מקופלות
  const [showFinished, setShowFinished] = useState<Record<string, boolean>>({});

  if (!data) return <ScreenSkeleton cards={3} tiles={0} />;
  const { beans, bags, shots, user } = data;
  const fixedStop = user?.preferredStopGrams ?? DEFAULT_STOP_GRAMS;

  // סדר הרשימה: הפולים של השוט האחרון ראשונים. lastUsedAt נגזר מהשוטים
  // ולא נשמר כשדה — שדה מקביל היה יכול להיפרד מהאמת (מחיקת שוט, ייבוא
  // גיבוי, עריכת תאריך), וכאן הוא תמיד נכון. פולים בלי שוטים נופלים
  // לסוף לפי סדר ההוספה, מהחדש לישן.
  const lastUsed = new Map<string, string>();
  for (const s of shots) {
    const cur = lastUsed.get(s.beanId);
    if (!cur || s.createdAt > cur) lastUsed.set(s.beanId, s.createdAt);
  }
  const activeBeans = beans
    .filter((b) => !b.archived)
    .sort((a, b) => {
      const ua = lastUsed.get(a.id);
      const ub = lastUsed.get(b.id);
      if (ua && ub) return ub.localeCompare(ua);
      if (ua) return -1;
      if (ub) return 1;
      return b.createdAt.localeCompare(a.createdAt);
    });

  const farewellBag = bags.find((b) => b.id === farewellBagId);

  return (
    <div>
      <button className="btn secondary block" style={{ marginBottom: 14 }} onClick={() => setShowForm(true)}>
        <PlusIcon size={20} /> פולים חדשים
      </button>
      {showForm && (
        <Sheet locked title="פולים חדשים" onClose={() => setShowForm(false)}>
          {(close) => <NewBeanForm onClose={() => close()} />}
        </Sheet>
      )}
      {addingBagFor && (
        <Sheet locked title="שקית חדשה" onClose={() => setAddingBagFor(null)}>
          {(close) => <NewBagForm beanId={addingBagFor} onClose={() => close()} />}
        </Sheet>
      )}
      {farewellBag && (
        <Sheet title="השקית נגמרה" onClose={() => setFarewellBagId(null)}>
          {(close) => (
            <BagFarewell
              bag={farewellBag} shots={shots}
              beanName={beans.find((b) => b.id === farewellBag.beanId)?.name ?? ''}
              onNewBag={() => close(() => setAddingBagFor(farewellBag.beanId))}
              onClose={() => close()}
            />
          )}
        </Sheet>
      )}

      {activeBeans.length === 0 && (
        <div className="card">
          <EmptyState icon={<BeanIcon size={40} />} text="אין פולים במערכת" hint="הוסף את הפולים הראשונים כדי להתחיל לתעד שוטים." />
        </div>
      )}

      {activeBeans.map((bean) => {
        const beanBags = bags.filter((b) => b.beanId === bean.id);
        const finishedCount = beanBags.filter((b) => b.finished).length;
        const finishedOpen = showFinished[bean.id] ?? false;
        const beanShots = shots.filter((s) => s.beanId === bean.id);
        const rated = analyzable(beanShots);
        const avgRating = rated.length
          ? rated.reduce((a, s) => a + s.rating, 0) / rated.length
          : null;

        return (
          <div key={bean.id} className="card">
            <h2>
              <span style={{ flex: 1 }}>{bean.name}</span>
              {avgRating !== null && (
                <span className={`shot-rating ${ratingClass(avgRating)}`}>{avgRating.toFixed(1)}</span>
              )}
            </h2>
            <p className="muted" style={{ margin: '0 0 6px' }}>
              {[bean.roastery, bean.originCountry, bean.variety, bean.process,
                `קלייה ${ROAST_LEVELS.find((r) => r.value === bean.roastLevel)?.label ?? ''}`,
                shotsText(beanShots.length)].filter(Boolean).join(' · ')}
            </p>
            {bean.notes && <p className="small">{bean.notes}</p>}

            {/* סוג הקלייה — קובע מאיזה תאריך נספרת הטריות */}
            <RoastTypePicker bean={bean} />

            {/* עצירה שאושרה וזהה לקבועה אינה מיוחדת, ואין לאן לחזור ממנה */}
            {bean.acceptedStopGrams != null && bean.acceptedStopGrams !== fixedStop && (
              <p className="small" style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <span>עצירה מיוחדת לפולים האלה: {bean.acceptedStopGrams} גרם</span>
                <button className="btn small secondary" onClick={() => beanRepo.put({ ...bean, acceptedStopGrams: null })}>
                  חזור לעצירה הקבועה
                </button>
              </p>
            )}

            {[...beanBags].sort((a, b) => Number(a.finished) - Number(b.finished)).map((bag, i) => {
              const toggle = bag.finished && i === beanBags.length - finishedCount && (
                <button
                  type="button" className="bean-group-btn bag" aria-expanded={finishedOpen}
                  onClick={() => setShowFinished((p) => ({ ...p, [bean.id]: !finishedOpen }))}
                >
                  <span style={{ flex: 1, textAlign: 'start' }}>{finishedCount === 1 ? 'שקית אחת שנגמרה' : `${finishedCount} שקיות שנגמרו`}</span>
                  <span className="chev-turn" aria-hidden="true"><ChevronDownIcon size={18} /></span>
                </button>
              );
              if (bag.finished && !finishedOpen) return <Fragment key={bag.id}>{toggle}</Fragment>;
              const usage = computeBagUsage(bag, shots);
              const fresh = computeFreshness(bag.roastDate, bag.openDate, bean.roastType);
              return (
                <Fragment key={bag.id}>
                {toggle}
                <div className="bag">
                  <div>
                    <strong>שקית {bagSizeLabel(bag.weightGrams)}</strong>
                    {bag.finished && <span className="badge" style={{ marginInlineStart: 6 }}>נגמרה</span>}
                    {!bag.finished && fresh.stage !== 'unknown' && (
                      <span className={`badge ${fresh.cls}`} style={{ marginInlineStart: 6 }}>{fresh.label}</span>
                    )}
                  </div>
                  <div className="muted small">
                    נקלתה: {formatDate(bag.roastDate)} · נפתחה: {formatDate(bag.openDate)}
                    {bag.price !== null && ` · ₪${bag.price}`}
                  </div>
                  {/* גיל הקלייה וגיל הטריות הם שני מספרים שונים בקלייה
                      ישנה, ולכן שניהם מוצגים במפורש ולא נגזרים זה מזה */}
                  {!bag.finished && fresh.clock === 'opened' && fresh.ageDays !== null && (
                    <div className="muted small">
                      גיל קלייה: {fresh.ageDays} ימים (מידע רקע)
                      {fresh.freshnessAgeDays !== null && ` · גיל טריות: ${fresh.freshnessAgeDays} ימים מהפתיחה`}
                    </div>
                  )}
                  {!bag.finished && fresh.deadlineDate && (
                    <div className="small" style={{ margin: '4px 0', color: fresh.stage === 'expired' ? 'var(--bad)' : 'var(--text)', display: 'flex', gap: 6, alignItems: 'center' }}>
                      {fresh.stage === 'expired' ? <WarnIcon size={16} /> : <CalendarIcon size={16} />}
                      <span>דד-ליין טריות: {formatDeadline(fresh.deadlineDate)}
                      {fresh.daysToDeadline !== null && fresh.daysToDeadline > 0 && ` · עוד ${fresh.daysToDeadline} ימים`}</span>
                    </div>
                  )}
                  {/* פס טריות ויזואלי — 0 עד 60 יום, מנקודת ההתחלה של החלון */}
                  {!bag.finished && fresh.freshnessAgeDays !== null && (
                    <FreshnessBar
                      ageDays={fresh.freshnessAgeDays}
                      scaleDays={fresh.freshnessScaleDays}
                      clock={fresh.clock}
                    />
                  )}
                  {!bag.finished && fresh.clock === 'opened' && !bag.openDate && (
                    <p className="small" style={{ color: 'var(--warn)', margin: '4px 0' }}>
                      הפולים מסומנים כקלייה ישנה, וחלון הטריות נספר מפתיחת השקית — הוסף
                      תאריך פתיחה כדי שהפס והדד-ליין יתחילו לספור.
                    </p>
                  )}
                  <div className="muted small">
                    {shotsText(usage.shotsCount)} · נצרכו {usage.gramsUsed.toFixed(0)} גרם · נשארו ~{usage.gramsLeft.toFixed(0)} גרם
                    {usage.costPerShot !== null && ` · ₪${usage.costPerShot.toFixed(1)} לשוט`}
                  </div>
                  {!bag.finished ? (
                    <button
                      className="btn small secondary" style={{ marginTop: 6 }}
                      onClick={async () => {
                        await bagRepo.put({ ...bag, finished: true });
                        setFarewellBagId(bag.id); // תעודת סיום
                      }}
                    >
                      סמן כנגמרה
                    </button>
                  ) : (
                    <div className="btn-row" style={{ marginTop: 6 }}>
                      <button
                        className="btn small secondary"
                        onClick={() => bagRepo.put({ ...bag, finished: false })}
                      >
                        <UndoIcon size={17} /> החזר שקית
                      </button>
                      <ConfirmButton
                        className="btn small danger"
                        label={<><TrashIcon size={17} /> מחק שקית</>}
                        confirmLabel="למחוק? העלויות לא ייספרו יותר — אישור"
                        onConfirm={() => { void bagRepo.remove(bag.id); }}
                      />
                    </div>
                  )}
                </div>
                </Fragment>
              );
            })}

              <div className="btn-row">
                <button className="btn small secondary" onClick={() => setAddingBagFor(bean.id)}>
                  <PlusIcon size={17} /> שקית חדשה
                </button>
                <ConfirmButton
                  className="btn small danger"
                  label={<><TrashIcon size={17} /> מחיקת פולים</>}
                  confirmLabel="למחוק הכל? בלתי הפיך — לחץ לאישור"
                  onConfirm={() => { void beanRepo.remove(bean.id); }}
                />
              </div>
          </div>
        );
      })}
    </div>
  );
}

// ===== סוג הקלייה =====
// שתי אפשרויות, ובחירה אחת קובעת מאיזה תאריך נספר חלון הטריות. לא נגזר
// אוטומטית: פולים שנקלו לפני חודשיים ונפתחו מיד אינם אותו דבר כמו פולים
// שנקנו כבר ישנים, ורק המשתמש יודע איזה מהם קרה. פולים ישנים שעדיין לא
// נבחר להם סוג ממשיכים בזיהוי האוטומטי שהיה עד היום.
function RoastTypePicker({ bean }: { bean: Bean }) {
  const current = resolveRoastType(bean.roastType, null, null);
  const explicit = bean.roastType !== undefined;
  const set = (t: RoastType) => { void beanRepo.put({ ...bean, roastType: t }); };
  return (
    <div style={{ margin: '8px 0' }}>
      <Segmented label="סוג הקלייה" options={ROAST_TYPES} value={explicit ? current : null} onChange={set} />
      <p className="muted small" style={{ marginTop: 8 }}>
        {explicit
          ? (current === 'aged'
            ? 'חלון הטריות נספר מפתיחת השקית: מיטבי עד יום 30, אחר כך ירידה, ודד-ליין ביום 60.'
            : 'חלון הטריות נספר מתאריך הקלייה.')
          : 'לא נבחר סוג — הטריות נקבעת אוטומטית לפי הפער בין הקלייה לפתיחה, כמו עד היום.'}
      </p>
    </div>
  );
}

// ===== "תעודת סיום" לשקית: סיכום קטן ברגע שהיא מסומנת כנגמרה =====
// עוזר להחליט אם לקנות שוב את הפולים, ומקצר את הדרך לפתיחת שקית חדשה.
function BagFarewell({
  bag, beanName, shots, onNewBag, onClose,
}: {
  bag: Bag;
  beanName: string;
  shots: Shot[];
  onNewBag: () => void;
  onClose: () => void;
}) {
  const bagShots = shots.filter((s) => s.bagId === bag.id);
  const usage = computeBagUsage(bag, shots);
  const rated = analyzable(bagShots).filter((s) => s.rating > 0);
  const avg = rated.length ? rated.reduce((a, s) => a + s.rating, 0) / rated.length : null;
  const best = rated.length ? [...rated].sort((a, b) => b.rating - a.rating)[0] : null;
  const daysOpen = bag.openDate
    ? Math.max(1, Math.floor((Date.now() - new Date(bag.openDate).getTime()) / 86400000))
    : null;

  return (
    <div className="card">
      <h2>{beanName}</h2>
      <div className="stat-grid">
        <StatTile value={usage.shotsCount} label="שוטים" />
        <StatTile value={avg !== null ? avg.toFixed(1) : '—'} label="דירוג ממוצע" />
        {usage.costPerShot !== null && (
          <StatTile value={`₪${usage.costPerShot.toFixed(1)}`} label="עלות לשוט" />
        )}
        {daysOpen !== null && <StatTile value={daysOpen} label="ימים מהפתיחה" />}
      </div>
      {best && (
        <p className="small" style={{ margin: '10px 0 4px', color: 'var(--text)' }}>
          השוט הכי טוב: {best.doseGrams}←{best.yieldGrams} גרם · טחינה {best.grindSetting} · {best.brewTimeSec} שניות · דירוג {best.rating}/10
        </p>
      )}
      {avg !== null && (
        <p className="muted small" style={{ margin: '2px 0 8px' }}>
          {avg >= 7.5 ? 'שקית מוצלחת — שווה לקנות את הפולים האלה שוב!' :
            avg >= 6 ? 'שקית סבירה — אולי ננסה משהו חדש בפעם הבאה?' :
            'השקית הזו לא התרוממה — כדאי לנסות פולים אחרים.'}
        </p>
      )}
      <div className="btn-row" style={{ marginTop: 4 }}>
        <button className="btn" style={{ flex: 1 }} onClick={onNewBag}><PlusIcon size={18} /> פתח שקית חדשה</button>
        <button className="btn secondary" onClick={onClose}>סגור</button>
      </div>
    </div>
  );
}

function NewBeanForm({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState('');
  const [roastery, setRoastery] = useState('');
  const [origin, setOrigin] = useState('');
  const [variety, setVariety] = useState('');
  const [process, setProcess] = useState('');
  const [roastLevel, setRoastLevel] = useState<RoastLevel>('medium');
  const [roastType, setRoastType] = useState<RoastType>('fresh');
  const [notes, setNotes] = useState('');

  return (
    <div>
      <Field label="שם הפולים *">
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="למשל: Ethiopia Yirgacheffe" />
      </Field>
      <div className="field-row">
        <Field label="בית קלייה">
          <input value={roastery} onChange={(e) => setRoastery(e.target.value)} />
        </Field>
        <Field label="מדינת מקור">
          <input value={origin} onChange={(e) => setOrigin(e.target.value)} />
        </Field>
      </div>
      <div className="field-row">
        <Field label="זן">
          <input value={variety} onChange={(e) => setVariety(e.target.value)} placeholder="Heirloom, Bourbon…" />
        </Field>
        <Field label="Process">
          <input value={process} onChange={(e) => setProcess(e.target.value)} placeholder="Washed, Natural…" />
        </Field>
      </div>
      <Field label="רמת קלייה">
        <select value={roastLevel} onChange={(e) => setRoastLevel(e.target.value as RoastLevel)}>
          {ROAST_LEVELS.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
        </select>
      </Field>
      <div className="field">
        <span className="field-label">סוג הקלייה</span>
        <Segmented label="סוג הקלייה" options={ROAST_TYPES} value={roastType} onChange={setRoastType} />
      </div>
      <p className="muted small" style={{ marginTop: -4 }}>
        {roastType === 'aged'
          ? 'נקנו כשכבר היו ישנים — חלון הטריות ייספר מפתיחת השקית (מיטבי עד יום 30, דד-ליין ביום 60).'
          : 'נקנו סמוך לקלייה — חלון הטריות נספר מתאריך הקלייה.'}
      </p>

      <Field label="הערות">
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="תווי טעם מהאריזה, רשמים…" />
      </Field>
      <div className="btn-row">
        <button
          className="btn block" disabled={!name.trim()}
          onClick={async () => {
            const user = (await db.users.toArray())[0];
            await beanRepo.create({
              userId: user.id, name: name.trim(), roastery, originCountry: origin,
              variety, process, roastLevel, roastType, notes,
            });
            onClose();
          }}
        >
          <SaveIcon size={18} /> שמירת פולים
        </button>
      </div>
    </div>
  );
}

function NewBagForm({ beanId, onClose }: { beanId: string; onClose: () => void }) {
  const [roastDate, setRoastDate] = useState('');
  // ברירת מחדל היום: פותחים שקית ברגע שמוסיפים אותה. בקלייה ישנה זו
  // נקודת האפס של חלון הטריות, ולכן חבל שתישאר ריקה בטעות. נשמר פעם
  // אחת ביצירה ולא מתעדכן אחר כך.
  const [openDate, setOpenDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [weight, setWeight] = useState(250);
  const [customWeight, setCustomWeight] = useState('');
  const [price, setPrice] = useState('');

  const isCustom = !BAG_SIZES.some((s) => s.grams === weight);
  const effectiveWeight = isCustom ? parseInt(customWeight) || 0 : weight;

  return (
    <div>
      <div className="field-row">
        <Field label="תאריך קלייה">
          <input type="date" value={roastDate} onChange={(e) => setRoastDate(e.target.value)} />
        </Field>
        <Field label="תאריך פתיחה">
          <input type="date" value={openDate} onChange={(e) => setOpenDate(e.target.value)} />
        </Field>
      </div>

      <div className="field">
        <span className="field-label">כמות בשקית</span>
        <Segmented
          label="כמות בשקית" value={isCustom ? 'other' : String(weight)}
          options={[
            { value: '250', label: '250 גרם' }, { value: '500', label: '500 גרם' },
            { value: '1000', label: 'קילו' }, { value: 'other', label: 'אחר' },
          ]}
          onChange={(v) => setWeight(v === 'other' ? -1 : Number(v))}
        />
      </div>
      {isCustom && (
        <Field label="משקל מותאם (גרם)">
          <input type="number" inputMode="numeric" value={customWeight} onChange={(e) => setCustomWeight(e.target.value)} placeholder="למשל: 340" />
        </Field>
      )}

      <Field label="מחיר (₪)">
        <input type="number" step="0.5" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="מחיר השקית" />
      </Field>
      {price && effectiveWeight > 0 && (
        <p className="muted small" style={{ marginTop: -4 }}>
          ₪{(parseFloat(price) / effectiveWeight * 100).toFixed(1)} ל-100 גרם
        </p>
      )}

      <div className="btn-row">
        <button
          className="btn block" disabled={effectiveWeight <= 0}
          onClick={async () => {
            await bagRepo.create({
              beanId,
              roastDate: roastDate || null,
              openDate: openDate || null,
              price: price ? parseFloat(price) : null,
              weightGrams: effectiveWeight,
            });
            onClose();
          }}
        >
          <PlusIcon size={17} /> הוספת שקית
        </button>
      </div>
    </div>
  );
}

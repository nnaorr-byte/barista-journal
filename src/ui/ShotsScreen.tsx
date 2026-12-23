import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/database';
import { shotRepo } from '../db/repositories';
import { adviceOutcomeForShot, isAdviceCurrent } from '../services/adviceAudit';
import { newestFirst } from '../services/coffee/consistency';
import { sameNumbering } from '../services/coffee/grinderResponse';
import { shotMetrics } from '../services/coffee/measurements';
import { adviceForShot, nextShotRecommendation } from '../services/nextShot';
import { keepAdvice } from '../services/shotEdit';
import { checkShot, parseNumber, STOP_ABOVE_FINAL } from '../services/shotForm';
import type {
  AiAdvice, Bag, Bean, DialInSession, FlowSeen, Grinder, MachineTempSetting,
  QualityLevel, Shot, Strength, TasteTag, UserProfile,
} from '../domain/types';
import { AdviceBasis } from './AdviceParts';
import { ShotCheckMessages, StrengthAndFlow, WeightFields } from './ShotInputs';
import { Chips, EmptyState, Field, RatingPicker, ScreenSkeleton, VsPreviousPicker } from './components';
import { FLOW_LABELS, QUALITY_LABELS, STRENGTH_LABELS, TASTE_LABELS, TEMP_LABELS, VS_PREVIOUS_LABELS, confidenceText, formatDateTime, ratingClass, shotWeights } from './labels';
import { BanIcon, BeanIcon, BrainIcon, ChevronDownIcon, EditIcon, JournalIcon, SaveIcon, ScaleIcon, SearchIcon, StarIcon, TargetIcon, TrashIcon, TrophyIcon, UndoIcon } from './icons';

const TASTE_OPTIONS = (Object.entries(TASTE_LABELS) as [TasteTag, string][]).map(([value, label]) => ({ value, label }));

// מה שנגזר מהמדידות. בלי משקל עצירה אין זרימה ואין טפטוף, ולא ממציאים אותם.
// בשוט חנוק אין מה לומר על העצירה והטפטוף: הם לא נשאלו
function metricsText(s: Shot): string {
  const m = shotMetrics(s);
  const noDrip = (s.yieldStopGrams ?? 0) > s.yieldGrams
    ? 'העצירה שנרשמה גבוהה מהמשקל הסופי' : 'העצירה לא נמדדה';
  return [
    m.ratio === null ? '' : `יחס 1:${m.ratio.toFixed(1)}`,
    m.flow === null ? '' : `זרימה ${m.flow.toFixed(2)} גרם לשנייה`,
    s.choked ? '' : m.drip === null ? noDrip : `טפטוף ${m.drip.toFixed(1)} גרם`,
    s.basketType, s.portafilterType,
  ].filter(Boolean).join(' · ');
}

const QUALITY_OPTIONS = (Object.entries(QUALITY_LABELS) as [QualityLevel, string][]).map(([value, label]) => ({ value, label }));

export function ShotsScreen() {
  const data = useLiveQuery(async () => {
    const [shots, beans, grinders, bags, sessions, users] = await Promise.all([
      db.shots.orderBy('createdAt').reverse().toArray(),
      db.beans.toArray(),
      db.grinders.toArray(),
      db.bags.toArray(),
      db.dialInSessions.toArray(),
      db.users.toArray(),
    ]);
    return { shots, beans, grinders, bags, sessions, user: users[0] };
  });

  const [query, setQuery] = useState('');
  const [minRating, setMinRating] = useState(0);
  const [tasteFilter, setTasteFilter] = useState<TasteTag | ''>('');
  const [editing, setEditing] = useState<Shot | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  // היומן מקובץ לפי סוג פולים: הפולים שבשימוש עכשיו פתוחים, כל השאר
  // מקופלים מאחורי כפתור מסגרת. שקית שנייה מאותם פולים נכנסת לאותה קבוצה —
  // הפולים הם ההקשר, לא השקית. undefined = ברירת המחדל (הראשונה פתוחה).
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  // ברירת מחדל: 10 שוטים אחרונים בכל קבוצה. השאר מאחורי כפתור הרחבה.
  const [showAllIn, setShowAllIn] = useState<Record<string, boolean>>({});

  // השוואת שוטים: עד שני שוטים נבחרים — טבלת "מה שונה" מעל היומן
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const toggleCompare = (id: string) =>
    setCompareIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id].slice(-2)));

  // ביטול מחיקה: השוט האחרון שנמחק נשמר בצד 6 שניות עם אפשרות שחזור.
  // הטוסט יוצא באנימציה קצרה לפני שהוא מוסר (closing).
  const [deletedShot, setDeletedShot] = useState<Shot | null>(null);
  const [toastClosing, setToastClosing] = useState(false);
  const undoTimerRef = useRef<number | null>(null);
  useEffect(() => () => {
    if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
  }, []);

  async function deleteWithUndo(s: Shot) {
    await shotRepo.remove(s.id);
    setDeletedShot(s);
    setToastClosing(false);
    if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    undoTimerRef.current = window.setTimeout(() => {
      setToastClosing(true); // אנימציית יציאה, ואז הסרה בפועל
      undoTimerRef.current = window.setTimeout(() => {
        setDeletedShot(null);
        setToastClosing(false);
      }, 190);
    }, 6000);
  }

  async function undoDelete() {
    if (!deletedShot) return;
    if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    await shotRepo.put(deletedShot); // אותו id — השוט חוזר למקומו
    setDeletedShot(null);
    setToastClosing(false);
  }

  const beanMap = useMemo(
    () => new Map((data?.beans ?? []).map((b) => [b.id, b])),
    [data?.beans],
  );

  // שוטים ששייכים לכיול שעדיין רץ. עד שהכיול נסגר בפועל הם לא "עוד שוט
  // ביומן" אלא צעד בתהליך — והיומן אומר את זה. אחרי הסגירה הסימון יורד:
  // מאותו רגע השוט נשפט כמו כל שוט אחר.
  const activeSessionIds = useMemo(
    () => new Set((data?.sessions ?? []).filter((s) => s.status === 'active').map((s) => s.id)),
    [data?.sessions],
  );

  if (!data) return <ScreenSkeleton cards={4} tiles={0} />;

  const filtered = data.shots.filter((s) => {
    if (minRating > 0 && s.rating < minRating) return false;
    if (tasteFilter && !s.tasteTags.includes(tasteFilter)) return false;
    if (query.trim()) {
      const q = query.trim().toLowerCase();
      const bean = beanMap.get(s.beanId);
      const haystack = [
        bean?.name ?? '', bean?.roastery ?? '', s.notes, s.tasteOther,
        new Date(s.createdAt).toLocaleDateString('he-IL'),
        String(s.rating), String(s.brewTimeSec), String(s.yieldGrams), String(s.grindSetting),
      ].join(' ').toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });

  // חיפוש וסינון חוצים את כל הקבוצות: רשימה שטוחה של כל התוצאות, בלי
  // קיבוץ. הקיבוץ קיים כדי לענות על "מה קורה עכשיו", והחיפוש שואל אחרת.
  const isFiltering = query.trim() !== '' || minRating > 0 || tasteFilter !== '';

  // קיבוץ לפי פולים, לפי סדר השימוש האחרון (filtered כבר מהחדש לישן)
  const groups: { beanId: string; name: string; shots: Shot[] }[] = [];
  const groupIdx = new Map<string, number>();
  for (const s of filtered) {
    let i = groupIdx.get(s.beanId);
    if (i === undefined) {
      i = groups.length;
      groupIdx.set(s.beanId, i);
      groups.push({ beanId: s.beanId, name: beanMap.get(s.beanId)?.name ?? 'פולים שנמחקו', shots: [] });
    }
    groups[i].shots.push(s);
  }

  if (editing) {
    const previous = data.shots.find((s) => s.bagId === editing.bagId && s.createdAt < editing.createdAt) ?? null;
    return (
      <EditShotForm
        shot={editing} previous={previous} usualDose={data.user?.defaultDoseGrams ?? 16}
        onClose={() => setEditing(null)}
      />
    );
  }

  return (
    <div>
      <div className="card">
        <h2><SearchIcon size={20} /> חיפוש ביומן</h2>
        <Field label="חיפוש חופשי (פולים, הערות, תאריך, דירוג…)">
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="למשל: אתיופיה, מר, 8…" />
        </Field>
        <div className="field-row">
          <Field label="דירוג מינימלי">
            <select value={minRating} onChange={(e) => setMinRating(Number(e.target.value))}>
              <option value={0}>הכול</option>
              {[5, 6, 7, 8, 9, 10].map((n) => <option key={n} value={n}>{n}+</option>)}
            </select>
          </Field>
          <Field label="טעם">
            <select value={tasteFilter} onChange={(e) => setTasteFilter(e.target.value as TasteTag | '')}>
              <option value="">הכול</option>
              {(Object.entries(TASTE_LABELS) as [TasteTag, string][]).map(([v, l]) => (
                <option key={v} value={v}>{l}</option>
              ))}
            </select>
          </Field>
        </div>
      </div>

      {compareIds.length === 2 && (() => {
        const a = data.shots.find((s) => s.id === compareIds[0]);
        const b = data.shots.find((s) => s.id === compareIds[1]);
        if (!a || !b) return null;
        return (
          <ShotCompare
            a={a} b={b}
            beanName={(id: string) => beanMap.get(id)?.name ?? 'פולים שנמחקו'}
            grinderName={(id: string) => data.grinders.find((g) => g.id === id)?.name ?? '—'}
            onClose={() => setCompareIds([])}
          />
        );
      })()}

      <div className="card">
        <h2><JournalIcon size={20} /> היומן ({filtered.length} שוטים)</h2>
        {compareIds.length === 1 && (
          <p className="muted small" style={{ marginTop: 0 }}>
            נבחר שוט אחד להשוואה — פתח שוט נוסף ולחץ "השווה".
          </p>
        )}
        {filtered.length === 0 && (
          <EmptyState icon={<SearchIcon size={40} />} text="אין שוטים תואמים" hint="נסה לשנות את הסינון או להכין שוט חדש." />
        )}
        {renderList()}
      </div>

      {/* טוסט ביטול מחיקה — לא גונב פוקוס, מוכרז לקורא מסך */}
      {deletedShot && (
        <div className={`undo-toast ${toastClosing ? 'closing' : ''}`} role="status">
          <span>השוט נמחק</span>
          <button className="btn small" onClick={undoDelete}><UndoIcon size={17} /> ביטול</button>
        </div>
      )}
    </div>
  );

  // ---- רשימת השוטים: מקובצת לפי פולים, או שטוחה כשמסננים ----
  function renderList() {
    if (isFiltering) {
      return filtered.map((s) => renderShot(s));
    }
    return groups.map((g, gi) => {
      const open = openGroups[g.beanId] ?? gi === 0;
      const showAll = showAllIn[g.beanId] ?? false;
      const visible = showAll ? g.shots : g.shots.slice(0, 10);
      const hidden = g.shots.length - visible.length;
      return (
        <div key={g.beanId} className="bean-group">
          <button
            type="button"
            className={`bean-group-btn ${open ? 'open' : ''}`}
            onClick={() => setOpenGroups((p) => ({ ...p, [g.beanId]: !open }))}
            aria-expanded={open}
          >
            <span className="icon" aria-hidden="true"><BeanIcon size={17} /></span>
            <span style={{ flex: 1, textAlign: 'start' }}>
              {g.name}
              <span className="muted small" style={{ display: 'block' }}>
                {gi === 0 ? 'בשימוש עכשיו · ' : ''}{g.shots.length} שוטים
              </span>
            </span>
            <span
              className="muted" aria-hidden="true"
              style={{ display: 'flex', transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.22s var(--spring)' }}
            >
              <ChevronDownIcon size={18} />
            </span>
          </button>
          {open && (
            <div className="bean-group-body">
              {visible.map((s) => renderShot(s))}
              {hidden > 0 && (
                <button
                  type="button"
                  className="btn secondary block"
                  style={{ marginTop: 8 }}
                  onClick={() => setShowAllIn((p) => ({ ...p, [g.beanId]: true }))}
                >
                  <ChevronDownIcon size={17} /> הצג עוד {hidden} שוטים ישנים יותר
                </button>
              )}
              {showAll && g.shots.length > 10 && (
                <button
                  type="button"
                  className="btn secondary block"
                  style={{ marginTop: 8 }}
                  onClick={() => setShowAllIn((p) => ({ ...p, [g.beanId]: false }))}
                >
                  הצג פחות
                </button>
              )}
            </div>
          )}
        </div>
      );
    });
  }

  function renderShot(s: Shot) {
    // הפונקציה מוצהרת אחרי ה-return ולכן TS לא זוכר את הבדיקה שלמעלה
    if (!data) return null;
    return (
          <div key={s.id}>
            <button
              type="button"
              className="shot-item"
              onClick={() => setExpanded(expanded === s.id ? null : s.id)}
              aria-expanded={expanded === s.id}
            >
              <span className={`shot-rating ${ratingClass(s.rating)}`}>{s.rating}</span>
              <span style={{ flex: 1 }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                  {s.favorite && <span style={{ color: 'var(--accent-strong)', display: 'inline-flex' }} title="מתכון שמור"><StarIcon size={15} filled /></span>}
                  {beanMap.get(s.beanId)?.name ?? 'פולים שנמחקו'}
                  {s.dialInSessionId && activeSessionIds.has(s.dialInSessionId) && (
                    <span className="badge accent">במסגרת כיול</span>
                  )}
                  {s.choked && <span className="badge warn">נחנק</span>}
                  {s.excluded && <span className="badge">לא בחישוב</span>}
                </span>
                <span className="muted small" style={{ display: 'block' }}>
                  {shotWeights(s)} · {s.brewTimeSec} שניות · טחינה {s.grindSetting}
                </span>
                <span className="muted small" style={{ display: 'block' }}>{formatDateTime(s.createdAt)}</span>
              </span>
              <span
                className="muted" aria-hidden="true"
                style={{ display: 'flex', transform: expanded === s.id ? 'rotate(180deg)' : 'none', transition: 'transform 0.22s var(--spring)' }}
              >
                <ChevronDownIcon size={18} />
              </span>
            </button>
            {expanded === s.id && (
              <div className="shot-detail-in" style={{ padding: '4px 8px 12px' }}>
                <p className="small" style={{ margin: '4px 0' }}>
                  {metricsText(s)}
                </p>
                {s.tasteTags.length > 0 && (
                  <p className="small" style={{ margin: '4px 0' }}>
                    טעמים: {s.tasteTags.map((t) => TASTE_LABELS[t]).join(', ')}
                    {s.tasteOther && ` (${s.tasteOther})`}
                  </p>
                )}
                {(s.strength || s.flowSeen) && (
                  <p className="small" style={{ margin: '4px 0' }}>
                    {[s.strength ? `עוצמה: ${STRENGTH_LABELS[s.strength]}` : '',
                      s.flowSeen ? `זרימה: ${FLOW_LABELS[s.flowSeen]}` : ''].filter(Boolean).join(' · ')}
                  </p>
                )}
                {s.vsPrevious && (
                  <p className="small" style={{ margin: '4px 0' }}>
                    לעומת השוט הקודם:{' '}
                    <b style={{
                      color: s.vsPrevious === 'better' ? 'var(--good)'
                        : s.vsPrevious === 'worse' ? 'var(--warn)' : 'var(--text-muted)',
                    }}>
                      {VS_PREVIOUS_LABELS[s.vsPrevious]}
                    </b>
                  </p>
                )}
                {s.dialInSessionId && activeSessionIds.has(s.dialInSessionId) && (
                  <p className="small" style={{ margin: '4px 0', color: 'var(--accent-strong)', display: 'flex', alignItems: 'center', gap: 5 }}>
                    <TargetIcon size={15} />
                    <span>
                      שוט במסגרת כיול שעדיין רץ
                      {s.aiAdvice?.dialIn ? ` · ${s.aiAdvice.dialIn.phaseLabel} · שוט ${s.aiAdvice.dialIn.shotIndex} בסשן` : ''}.
                      {' '}הסימון ירד כשתאשר את המתכון.
                    </span>
                  </p>
                )}
                {(s.choked || s.excluded) && (
                  <p className="small" style={{ margin: '4px 0', color: 'var(--warn)' }}>
                    {s.choked && !s.excluded
                      ? 'המכונה נחנקה. השוט לא נכנס לממוצעים ולמדידות, אבל דרגת הטחינה שלו מסמנת את הקצה הדק של הפולים האלה.'
                      : 'סומן כלא מייצג את הפולים האלה. לא נכנס להמלצה, למדידת ההזדקנות ולביקורת ההמלצות.'}
                  </p>
                )}
                {s.notes && <p className="small muted" style={{ margin: '4px 0' }}>"{s.notes}"</p>}
                <ShotAdviceBlock shot={s} {...data} />
                <div className="btn-row">
                  <button
                    className="btn small secondary"
                    onClick={async () => {
                      if (s.favorite) {
                        await shotRepo.put({ ...s, favorite: false });
                      } else {
                        // מתכון אחד לכל פולים — מסירים סימון קודם
                        const prev = data.shots.filter((x) => x.beanId === s.beanId && x.favorite);
                        for (const p of prev) await shotRepo.put({ ...p, favorite: false });
                        await shotRepo.put({ ...s, favorite: true });
                      }
                    }}
                  >
                    {s.favorite ? <><StarIcon size={17} filled /> הסר מתכון</> : <><StarIcon size={17} /> שמור כמתכון</>}
                  </button>
                  <button className="btn small secondary" onClick={() => setEditing(s)}><EditIcon size={17} /> עריכה</button>
                  {/* פסילה — השוט נשאר ביומן ויוצא מכל חישוב. הכלי שחסר
                      כשהשוט הראשון אחרי מעבר פולים נושא שאריות במטחנה. */}
                  <button
                    className="btn small secondary"
                    onClick={() => shotRepo.put({
                      ...s,
                      excluded: s.excluded ? undefined : true,
                      excludedReason: s.excluded ? undefined : 'סומן ביומן כלא מייצג',
                    })}
                  >
                    <BanIcon size={17} /> {s.excluded ? 'החזר לחישוב' : 'סמן כלא מייצג'}
                  </button>
                  <button className="btn small secondary" onClick={() => toggleCompare(s.id)}>
                    <ScaleIcon size={17} /> {compareIds.includes(s.id) ? 'הסר מהשוואה' : 'השווה'}
                  </button>
                  <button
                    className="btn small danger"
                    onClick={() => deleteWithUndo(s)}
                  >
                    <TrashIcon size={17} /> מחיקה
                  </button>
                </div>
              </div>
            )}
          </div>
    );
  }
}

// ===== השוואת שני שוטים: טבלת "מה שונה" =====
// הבדלים מודגשים — כך רואים מיד איזה משתנה עשה את ההבדל בין שוט טוב לפחות טוב.
function ShotCompare({
  a, b, beanName, grinderName, onClose,
}: {
  a: Shot;
  b: Shot;
  beanName: (beanId: string) => string;
  grinderName: (grinderId: string) => string;
  onClose: () => void;
}) {
  const ma = shotMetrics(a);
  const mb = shotMetrics(b);
  const num = (x: number | null, digits: number) => (x === null ? '—' : x.toFixed(digits));
  const rows: { label: string; va: string; vb: string }[] = [
    { label: 'פולים', va: beanName(a.beanId), vb: beanName(b.beanId) },
    { label: 'תאריך', va: formatDateTime(a.createdAt), vb: formatDateTime(b.createdAt) },
    { label: 'דירוג', va: `${a.rating}/10`, vb: `${b.rating}/10` },
    { label: 'מנה (גרם)', va: String(a.doseGrams), vb: String(b.doseGrams) },
    { label: 'עצירה (גרם)', va: num(ma.stop, 1), vb: num(mb.stop, 1) },
    { label: 'סופי בכוס (גרם)', va: String(a.yieldGrams), vb: String(b.yieldGrams) },
    { label: 'יחס', va: ma.ratio === null ? '—' : `1:${ma.ratio.toFixed(1)}`, vb: mb.ratio === null ? '—' : `1:${mb.ratio.toFixed(1)}` },
    { label: 'זמן (שניות)', va: String(a.brewTimeSec), vb: String(b.brewTimeSec) },
    { label: 'זרימה (גרם/שנ׳)', va: num(ma.flow, 2), vb: num(mb.flow, 2) },
    { label: 'טחינה', va: `${a.grindSetting} (${grinderName(a.grinderId)})`, vb: `${b.grindSetting} (${grinderName(b.grinderId)})` },
    { label: 'טמפרטורה', va: TEMP_LABELS[a.machineTemp], vb: TEMP_LABELS[b.machineTemp] },
    { label: 'סלסלה', va: a.basketType, vb: b.basketType },
    { label: 'טעמים', va: a.tasteTags.map((t) => TASTE_LABELS[t]).join(', ') || '—', vb: b.tasteTags.map((t) => TASTE_LABELS[t]).join(', ') || '—' },
    { label: 'עוצמה', va: a.strength ? STRENGTH_LABELS[a.strength] : '—', vb: b.strength ? STRENGTH_LABELS[b.strength] : '—' },
  ];
  const better = a.rating === b.rating ? null : a.rating > b.rating ? 'a' : 'b';
  const diffStyle = { color: 'var(--accent-strong)', fontWeight: 700 } as const;

  return (
    <div className="card accent">
      <h2><ScaleIcon size={20} /> השוואת שוטים</h2>
      <div style={{ overflowX: 'auto' }}>
        <table className="data">
          <thead>
            <tr>
              <th></th>
              <th>שוט א׳{better === 'a' && <> <TrophyIcon size={15} /></>}</th>
              <th>שוט ב׳{better === 'b' && <> <TrophyIcon size={15} /></>}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const diff = r.va !== r.vb;
              return (
                <tr key={r.label}>
                  <th>{r.label}</th>
                  <td style={diff ? diffStyle : undefined}>{r.va}</td>
                  <td style={diff ? diffStyle : undefined}>{r.vb}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="muted small" style={{ marginTop: 8 }}>
        ערכים מודגשים = שונים בין השוטים. שם מסתתרת התשובה למה שוט אחד עבד יותר טוב.
      </p>
      <button className="btn small secondary" onClick={onClose}>סגור השוואה</button>
    </div>
  );
}

// ההמלצה על השוט: בשוט האחרון של שקית פתוחה היא מחושבת עכשיו, כמו במסך
// הבית. בכל שוט אחר היא תיעוד: מה שנאמר אז, או מה שהמנוע אומר על שוט שנשמר בלי המלצה.
function ShotAdviceBlock({ shot, shots, beans, grinders, bags, sessions, user }: {
  shot: Shot; shots: Shot[]; beans: Bean[]; grinders: Grinder[]; bags: Bag[];
  sessions: DialInSession[]; user: UserProfile | undefined;
}) {
  const grinder = grinders.find((g) => g.id === shot.grinderId);
  const bean = beans.find((b) => b.id === shot.beanId);
  const bag = bags.find((b) => b.id === shot.bagId);
  const complete = user && bean && bag && grinder ? { user, bean, bag, bags, grinder } : null;
  const newest = shots.filter((s) => s.bagId === shot.bagId && !s.excluded).sort(newestFirst)[0];

  const stored = shot.aiAdvice ?? null;
  const live = complete && !complete.bag.finished && newest?.id === shot.id
    ? nextShotRecommendation({ ...complete, shots, grinders, sessions, grinderId: shot.grinderId }).advice
    : null;
  // בדיעבד רק בתוך המספור הנוכחי: שוט מלפני שינוי בחוגה היה נשפט על הסקאלה של היום
  const afterwards = complete && sameNumbering(complete.grinder, shot.createdAt)
    ? adviceForShot({ ...complete, shot, shots }) : null;
  const advice: AiAdvice | null = live ?? stored ?? afterwards;
  if (!advice) return null;

  const title = live ? 'ההמלצה לשוט הבא — מחושבת עכשיו'
    : !stored ? 'מה שהמנוע אומר על השוט הזה (לא נשמרה המלצה)'
      : stored.engineVersion ? 'מה שהומלץ אחרי השוט הזה' : 'מה שהומלץ אז, במנוע הקודם';
  // מספר טחינה שנאמר לפני שינוי בסקאלה או במספור לא תואם את החוגה של היום
  const renumbered = !live && !!grinder && !sameNumbering(grinder, shot.createdAt);
  const rescaled = !live && !!grinder && !renumbered
    && !!advice.grinderScale && !isAdviceCurrent(advice, grinder);

  // מה קרה להמלצה בשוט הבא. רק למה שבאמת נאמר, לא לחישוב בדיעבד
  const outcome = live ? null : adviceOutcomeForShot(shot, shots, grinder);
  let outcomeLine: { text: string; color: string } | null = null;
  if (outcome) {
    const delta = `מ-${outcome.ratingFrom} ל-${outcome.ratingTo}`;
    if (!outcome.followed) {
      outcomeLine = { text: `ההמלצה לא יושמה בשוט הבא (דירוג ${delta}).`, color: 'var(--text-muted)' };
    } else if (outcome.improved) {
      outcomeLine = {
        text: outcome.ratingTo > outcome.ratingFrom
          ? `✓ יישמת את ההמלצה — הדירוג עלה ${delta}.`
          : `✓ יישמת את ההמלצה — הרמה נשמרה (${outcome.ratingTo}).`,
        color: 'var(--good)',
      };
    } else {
      outcomeLine = { text: `יישמת את ההמלצה אך הדירוג לא עלה (${delta}).`, color: 'var(--warn)' };
    }
  }

  return (
    <div style={{ background: 'var(--bg-elevated)', borderRadius: 10, padding: '9px 12px', margin: '6px 0' }}>
      <div className="coach-label" style={{ marginBottom: 4 }}>
        <BrainIcon size={15} /> {title}
      </div>
      <p className="small" style={{ margin: '3px 0' }}>{advice.diagnosis}</p>
      <p className="small" style={{ margin: '3px 0', fontWeight: 600 }}>
        {advice.changeKind === 'none' ? '✓ ' : '← '}{advice.instruction}
      </p>
      {advice.engineVersion
        ? <AdviceBasis advice={advice} />
        : <p className="muted small" style={{ margin: '3px 0' }}>{confidenceText(advice)}</p>}
      {renumbered && (
        <p className="muted small" style={{ margin: '3px 0' }}>
          מספרי המטחנה השתנו מאז, ולכן מספר הטחינה כאן לא תואם את החוגה של היום.
        </p>
      )}
      {rescaled && (
        <p className="muted small" style={{ margin: '3px 0' }}>
          הגדרות הסקאלה של המטחנה השתנו מאז ההמלצה.
        </p>
      )}
      {!live && advice.editedAfter && (
        <p className="muted small" style={{ margin: '3px 0' }}>
          השוט נערך אחרי שההמלצה ניתנה, ולכן היא לא בהכרח מתאימה למספרים שלמעלה.
        </p>
      )}
      {outcomeLine && (
        <p className="small" style={{ margin: '3px 0', color: outcomeLine.color, fontWeight: 600 }}>
          {outcomeLine.text}
        </p>
      )}
    </div>
  );
}

function EditShotForm({ shot, previous, usualDose, onClose }: {
  shot: Shot; previous: Shot | null; usualDose: number; onClose: () => void;
}) {
  const [dose, setDose] = useState(String(shot.doseGrams));
  const [yieldStop, setYieldStop] = useState(shot.yieldStopGrams ? String(shot.yieldStopGrams) : '');
  const [stopNotMeasured, setStopNotMeasured] = useState(!shot.yieldStopGrams);
  const [yieldG, setYieldG] = useState(String(shot.yieldGrams));
  const [time, setTime] = useState(String(shot.brewTimeSec));
  const [grind, setGrind] = useState(String(shot.grindSetting));
  const [temp, setTemp] = useState<MachineTempSetting>(shot.machineTemp);
  const [basketType, setBasketType] = useState(shot.basketType);
  const [portafilterType, setPortafilterType] = useState(shot.portafilterType);
  const [tasteTags, setTasteTags] = useState<TasteTag[]>(shot.tasteTags);
  const [tasteOther, setTasteOther] = useState(shot.tasteOther);
  const [body, setBody] = useState<QualityLevel | null>(shot.body);
  const [crema, setCrema] = useState<QualityLevel | null>(shot.crema);
  const [aftertaste, setAftertaste] = useState<QualityLevel | null>(shot.aftertaste);
  const [strength, setStrength] = useState<Strength | null>(shot.strength ?? null);
  const [flowSeen, setFlowSeen] = useState<FlowSeen | null>(shot.flowSeen ?? null);
  const [vsPrevious, setVsPrevious] = useState(shot.vsPrevious ?? null);
  const [notes, setNotes] = useState(shot.notes);
  const [rating, setRating] = useState(shot.rating);
  const [choked, setChoked] = useState(!!shot.choked);
  const [excluded, setExcluded] = useState(!!shot.excluded);
  const [seenWarnings, setSeenWarnings] = useState('');

  const check = checkShot(
    { dose, stop: yieldStop, stopNotMeasured, final: yieldG, time, grind },
    { usualDose, rating, choked, excluded },
  );
  const asking = seenWarnings !== '' && seenWarnings === check.warnings.join('|');
  // בשוט ישן עצירה מעל המשקל הסופי כבר שמורה כך. היא לא חוסמת עריכה שלא נוגעת במדידות
  const sameNumbers = parseNumber(dose) === shot.doseGrams && parseNumber(yieldStop) === shot.yieldStopGrams
    && parseNumber(yieldG) === shot.yieldGrams && parseNumber(time) === shot.brewTimeSec;
  const blocking = sameNumbers ? check.errors.filter((e) => e !== STOP_ABOVE_FINAL) : check.errors;
  // "מימי" נרשם היום בשאלת העוצמה, ומופיע רק בשוט ישן שכבר סומן בו
  const tasteOptions = TASTE_OPTIONS.filter((o) => o.value !== 'watery' || shot.tasteTags.includes('watery'));

  async function save() {
    if (check.warnings.length > 0 && !asking) {
      setSeenWarnings(check.warnings.join('|'));
      return;
    }
    const after: Shot = {
      ...shot,
      doseGrams: parseNumber(dose) ?? shot.doseGrams,
      yieldStopGrams: stopNotMeasured ? null : parseNumber(yieldStop),
      yieldGrams: parseNumber(yieldG) ?? shot.yieldGrams,
      brewTimeSec: Math.round(parseNumber(time) ?? shot.brewTimeSec),
      grindSetting: parseNumber(grind) ?? shot.grindSetting,
      machineTemp: temp,
      basketType,
      portafilterType,
      tasteTags,
      tasteOther: tasteTags.includes('other') ? tasteOther : '',
      body,
      crema,
      aftertaste,
      // בלי שדה = השאלה לא נשאלה. null = נשאלה ולא נענתה
      strength: strength ?? (shot.strength === undefined ? undefined : null),
      flowSeen,
      vsPrevious,
      notes,
      rating,
      choked: choked || undefined,
      excluded: excluded || undefined,
      excludedReason: excluded ? (shot.excludedReason ?? 'סומן ביומן כלא מייצג') : undefined,
    };
    await shotRepo.put({ ...after, aiAdvice: keepAdvice(shot, after) });
    onClose();
  }

  return (
    <div className="card">
      <h2><EditIcon size={20} /> עריכת שוט — {formatDateTime(shot.createdAt)}</h2>
      <WeightFields
        dose={dose} onDose={setDose} stop={yieldStop} onStop={setYieldStop}
        stopNotMeasured={stopNotMeasured} onStopNotMeasured={setStopNotMeasured}
        final={yieldG} onFinal={setYieldG}
      />
      <div className="field-row thirds">
        <Field label="זמן (שניות)"><input type="number" value={time} onChange={(e) => setTime(e.target.value)} /></Field>
        <Field label="דרגת טחינה"><input type="number" step="0.1" inputMode="decimal" value={grind} onChange={(e) => setGrind(e.target.value)} /></Field>
        <Field label="טמפרטורה">
          <select value={temp} onChange={(e) => setTemp(e.target.value as MachineTempSetting)}>
            {(Object.entries(TEMP_LABELS) as [MachineTempSetting, string][]).map(([v, l]) => (
              <option key={v} value={v}>{l}</option>
            ))}
          </select>
        </Field>
      </div>
      <div className="field-row">
        <Field label="סוג סלסלה">
          <select value={basketType} onChange={(e) => setBasketType(e.target.value)}>
            {['סטנדרטית', 'Pressurized (מקורית)', 'IMS / מקצועית', shot.basketType]
              .filter((v, i, a) => a.indexOf(v) === i)
              .map((b) => <option key={b} value={b}>{b}</option>)}
          </select>
        </Field>
        <Field label="פורטפילטר">
          <select value={portafilterType} onChange={(e) => setPortafilterType(e.target.value)}>
            {['Bottomless', 'Standard', shot.portafilterType]
              .filter((v, i, a) => a.indexOf(v) === i)
              .map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
        </Field>
      </div>

      <h3>טעם</h3>
      <Chips
        groupLabel="טעם"
        options={tasteOptions} selected={tasteTags}
        onToggle={(t) => setTasteTags((prev) => (prev.includes(t) ? prev.filter((x) => x !== t) : [...prev, t]))}
      />
      {tasteTags.includes('other') && (
        <div style={{ marginTop: 8 }}>
          <input aria-label="תיאור הטעם" placeholder="תאר את הטעם…" value={tasteOther} onChange={(e) => setTasteOther(e.target.value)} />
        </div>
      )}

      <StrengthAndFlow strength={strength} onStrength={setStrength} flowSeen={flowSeen} onFlowSeen={setFlowSeen} />
      <VsPreviousPicker value={vsPrevious} onChange={setVsPrevious} previous={previous} />

      <h3>Body</h3>
      <Chips groupLabel="גוף" multi={false} options={QUALITY_OPTIONS} selected={body ? [body] : []} onToggle={(v) => setBody(body === v ? null : v)} />
      <h3>Crema</h3>
      <Chips groupLabel="קרמה" multi={false} options={QUALITY_OPTIONS} selected={crema ? [crema] : []} onToggle={(v) => setCrema(crema === v ? null : v)} />
      <h3>Aftertaste</h3>
      <Chips groupLabel="אחרית חיך" multi={false} options={QUALITY_OPTIONS} selected={aftertaste ? [aftertaste] : []} onToggle={(v) => setAftertaste(aftertaste === v ? null : v)} />

      <Field label="הערות"><textarea value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>

      <h3>אמינות הרשומה</h3>
      <label className="flag-toggle">
        <input type="checkbox" checked={choked} onChange={(e) => setChoked(e.target.checked)} />
        <span>המכונה נחנקה — דרגת הטחינה נרשמת כקצה הדק</span>
      </label>
      <label className="flag-toggle">
        <input type="checkbox" checked={excluded} onChange={(e) => setExcluded(e.target.checked)} />
        <span>לא מייצג את הפולים — הוצא מכל חישוב</span>
      </label>
      <p className="muted small" style={{ marginTop: 4 }}>
        שוט מסומן נשאר ביומן ונספר בצריכת השקית, ולא נכנס למדידת ההזדקנות. שוט שלא מייצג לא משפיע על ההמלצה. בשוט חנוק דרגת הטחינה קובעת את הקצה הדק של הפולים.
      </p>

      <h3>דירוג</h3>
      <RatingPicker value={rating} onChange={setRating} />
      <ShotCheckMessages check={check} asking={asking} />
      <div className="btn-row">
        <button className="btn secondary" onClick={onClose}>ביטול</button>
        <button
          className="btn" style={{ flex: 1 }}
          disabled={check.missing.length > 0 || blocking.length > 0}
          onClick={save}
        >
          <SaveIcon size={18} /> שמירה
        </button>
      </div>
    </div>
  );
}

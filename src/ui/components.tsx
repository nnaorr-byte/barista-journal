import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, PointerEvent, ReactNode, Ref } from 'react';
import type { Shot } from '../domain/types';
import { parseNumber } from '../services/shotForm';
import { dialInStepLine, formatDateTime } from './labels';
import { ForwardIcon, MinusIcon, PlusIcon } from './icons';

// מסלול הכיול — כיול הוא רצף, ומסך שמראה פריים אחד ממנו מסתיר את ההיגיון.
// כל שורה: מה הוזן, ולאן המוח שלח אחריו. השורה האחרונה מודגשת.
// limit חותך לשורות האחרונות (מסך הבית צר) ומכריז כמה הושמטו.
export function DialInLadder({ shots, limit }: { shots: Shot[]; limit?: number }) {
  if (shots.length === 0) return null;
  const hidden = limit && shots.length > limit ? shots.length - limit : 0;
  const rows = hidden ? shots.slice(-limit!) : shots;
  return (
    <>
      {hidden > 0 && (
        <p className="muted small dial-in-ladder-more">
          {hidden === 1 ? 'שוט קודם אחד' : `${hidden} שוטים קודמים`} לפני אלה
        </p>
      )}
      <ol className="dial-in-ladder">
        {rows.map((s, i) => {
          const line = dialInStepLine(s);
          const n = (hidden || 0) + i + 1;
          const isLast = i === rows.length - 1;
          // שוט שהוצא מהחישוב עדיין חלק מהרצף — הוא באמת קרה — אבל אסור
          // שייראה כמו מדידה שהכיול נשען עליה. עמום ומסומן.
          const skipped = !!s.excluded || !!s.choked;
          return (
            <li
              key={s.id}
              className={`${isLast ? 'now' : ''}${skipped ? ' skipped' : ''}`.trim() || undefined}
              aria-current={isLast ? 'step' : undefined}
            >
              <span className="ladder-n">{n}</span>
              <span className="ladder-in">
                {line.input}
                {skipped && <span className="badge">{s.choked ? 'נחנק' : 'לא בחישוב'}</span>}
              </span>
              <span className="ladder-next" aria-label={`ההמלצה שניתנה: ${line.next}`}>
                <span aria-hidden="true">← </span>{line.next}
              </span>
            </li>
          );
        })}
      </ol>
    </>
  );
}

// השוואה לשוט הקודם. הדירוג המוחלט דחוס בקצה העליון — 9 אחד לא נבדל
// מ-9 אחר — וההשוואה תופסת את ההפרש שהמספר מחמיץ. אופציונלי בכוונה:
// שדה חובה נוסף בטופס היה מאט את התיעוד.
const VS_OPTIONS = [
  { value: 'worse' as const, label: 'פחות טוב' },
  { value: 'same' as const, label: 'זהה' },
  { value: 'better' as const, label: 'טוב יותר' },
];

export function VsPreviousPicker({ value, onChange, previous }: {
  previous: Shot | null; // השוט שמולו משווים: הקודם מאותה שקית
  value: 'better' | 'same' | 'worse' | null;
  onChange: (v: 'better' | 'same' | 'worse' | null) => void;
}) {
  if (!previous) return null;
  return (
    <div style={{ marginTop: 18 }}>
      <p className="muted" style={{ margin: '0 0 8px' }}>
        לעומת השוט הקודם ({formatDateTime(previous.createdAt)}, טחינה {previous.grindSetting})
      </p>
      {/* לחיצה חוזרת מבטלת — השדה אופציונלי ואי אפשר להיתקע עם בחירה */}
      <Segmented
        label="השוואה לשוט הקודם" options={VS_OPTIONS} value={value}
        onChange={(v) => onChange(value === v ? null : v)}
      />
    </div>
  );
}

// כותרת המסך הגדולה. ביצת פסחא: 5 הקשות רצופות מגבירות את גשם הפולים לרגע
export function LargeTitle({ children, ref }: { children: ReactNode; ref?: Ref<HTMLHeadingElement> }) {
  const taps = useRef({ n: 0, t: 0 });
  const onTap = () => {
    const now = Date.now();
    const c = taps.current;
    c.n = now - c.t > 800 ? 1 : c.n + 1;
    c.t = now;
    if (c.n >= 5) {
      c.n = 0;
      window.dispatchEvent(new Event('beans-burst'));
    }
  };
  return <h1 ref={ref} tabIndex={-1} className="large-title" onClick={onTap}>{children}</h1>;
}

// טווח מספרים. נקרא משמאל לימין גם בתוך משפט עברי
export function Range({ from, to, suffix = '' }: { from: ReactNode; to: ReactNode; suffix?: string }) {
  return <bdi dir="ltr">{from}–{to}{suffix}</bdi>;
}

// המרשם: מנה, עצירה וכוס. count = המספרים נספרים בכניסה (מסך הבית בלבד;
// ליד טיימר או בתוך גיליון הם צריכים להיות נכונים מהרגע הראשון)
export function RecipeRow({ dose, stop, cup, count = false }: {
  dose: number; stop: number | null; cup: number; count?: boolean;
}) {
  const show = (v: number) => (count ? <CountUp value={v} /> : v);
  const sep = <span className="recipe-sep" aria-hidden="true"><ForwardIcon size={16} /></span>;
  return (
    <div className="recipe-row">
      <div className="recipe-num">
        <span className="recipe-label">מנה</span>
        <span className="recipe-value">{show(dose)}</span>
      </div>
      {stop !== null && (
        <>
          {sep}
          <div className="recipe-num stop">
            <span className="recipe-label">עצירה</span>
            <span className="recipe-value">{show(stop)}</span>
          </div>
        </>
      )}
      {sep}
      <div className="recipe-num">
        <span className="recipe-label">בכוס, גרם</span>
        <span className="recipe-value">{show(cup)}</span>
      </div>
    </div>
  );
}

// בורר מקטעים: תשובה אחת מתוך מעט אפשרויות קצרות. null = עוד לא נבחר
export function Segmented<T extends string>({ options, value, onChange, label }: {
  options: { value: T; label: string }[];
  value: T | null;
  onChange: (value: T) => void;
  label: string;
}) {
  const i = options.findIndex((o) => o.value === value);
  return (
    <div
      className="seg" role="group" aria-label={label}
      style={{ '--n': options.length, '--i': Math.max(0, i) } as CSSProperties}
    >
      <i className={i < 0 ? 'off' : undefined} aria-hidden="true" />
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

// מתג אייפון
export function Switch({ checked, onChange, children }: {
  checked: boolean; onChange: (v: boolean) => void; children: ReactNode;
}) {
  return (
    <label className="flag-toggle">
      <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{children}</span>
    </label>
  );
}

// שורת מספר: תווית, ושדה הקלדה עם − ו-+ כשנתון step. שדה ריק נשאר ריק:
// הכפתורים לא ממציאים ערך שלא נמדד, ולכן הם נעולים עד שמקלידים מספר.
export function NumberRow({ label, sub, value, onChange, step, placeholder, disabled = false }: {
  label: string;
  sub?: string;
  value: string;
  onChange: (v: string) => void;
  step?: number;
  placeholder?: string;
  disabled?: boolean;
}) {
  const id = useId();
  const n = parseNumber(value);
  const nudge = (d: number) => {
    if (n !== null) onChange(String(Math.max(0, Math.round((n + d) * 10) / 10)));
  };
  return (
    <div className="form-row">
      <label className="form-label" htmlFor={id}>
        {label}
        {sub && <small>{sub}</small>}
      </label>
      <div className={`stepper ${step ? '' : 'plain'}`}>
        {step && (
          <button type="button" aria-label={`פחות ${label}`} disabled={n === null} onClick={() => nudge(-step)}>
            <MinusIcon size={20} />
          </button>
        )}
        <input
          id={id} type="number" step="any" inputMode="decimal"
          disabled={disabled} placeholder={placeholder}
          value={value} onChange={(e) => onChange(e.target.value)}
        />
        {step && (
          <button type="button" aria-label={`יותר ${label}`} disabled={n === null} onClick={() => nudge(step)}>
            <PlusIcon size={20} />
          </button>
        )}
      </div>
    </div>
  );
}

export function StatTile({ value, label }: { value: ReactNode; label: string }) {
  return (
    <div className="stat-tile">
      <div className="label">{label}</div>
      <div className="value">{value}</div>
    </div>
  );
}

export function Chips<T extends string>({
  options, selected, onToggle, multi = true, groupLabel,
}: {
  options: { value: T; label: string }[];
  selected: T[];
  onToggle: (value: T) => void;
  multi?: boolean;
  // תווית הקבוצה לקורא מסך — למשל "טעם" במקום "בחירה מרובה" הגנרי
  groupLabel?: string;
}) {
  if (!multi) {
    return (
      <Segmented
        label={groupLabel ?? 'בחירה יחידה'} options={options}
        value={selected[0] ?? null} onChange={onToggle}
      />
    );
  }
  return (
    <div className="chips" role="group" aria-label={groupLabel ?? 'בחירה מרובה'}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          className={`chip ${selected.includes(o.value) ? 'selected' : ''}`}
          aria-pressed={selected.includes(o.value)}
          onClick={() => onToggle(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

// דירוג 1–10 בפס אחד: הקשה או גרירה, והמספר מתחלף תוך כדי. 0 = עוד לא דורג.
// גלילה אנכית שמתחילה על הפס מבטלת את המגע, ואז חוזרים לדירוג הקודם.
export function RatingPicker({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  const before = useRef<number | null>(null);
  const set = (n: number) => {
    const next = Math.min(10, Math.max(1, n));
    if (next !== value) onChange(next);
  };
  const follow = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    set(Math.ceil(((box.right - e.clientX) / box.width) * 10));
  };
  return (
    <div
      className={`rate ${value <= 4 ? 'low' : value <= 6 ? 'mid' : ''}`}
      role="slider"
      tabIndex={0}
      aria-label="דירוג אישי מ-1 עד 10"
      aria-valuemin={1}
      aria-valuemax={10}
      aria-valuenow={value || undefined}
      aria-valuetext={value ? `${value} מתוך 10` : 'עוד לא דורג'}
      onPointerDown={(e) => {
        before.current = value;
        e.currentTarget.setPointerCapture(e.pointerId);
        follow(e);
      }}
      onPointerMove={(e) => { if (before.current !== null) follow(e); }}
      onPointerUp={() => { before.current = null; }}
      onPointerCancel={() => {
        if (before.current !== null) onChange(before.current);
        before.current = null;
      }}
      onKeyDown={(e) => {
        // בפריסה RTL חץ שמאלה מתקדם
        const d = { ArrowLeft: 1, ArrowUp: 1, ArrowRight: -1, ArrowDown: -1 }[e.key];
        if (d) { e.preventDefault(); set((value || 0) + d); }
      }}
    >
      <i style={{ transform: `translateX(${100 - value * 10}%)` }} aria-hidden="true" />
      <span aria-hidden="true">
        {Array.from({ length: 10 }, (_, i) => (
          <em key={i} className={i < value ? 'in' : undefined}>{i + 1}</em>
        ))}
      </span>
    </div>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
    </label>
  );
}

export function EmptyState({ icon, text, hint }: { icon: ReactNode; text: string; hint?: string }) {
  return (
    <div className="empty-state">
      <div className="big" aria-hidden="true">{icon}</div>
      <div><b>{text}</b></div>
      {hint && <div className="small" style={{ marginTop: 6 }}>{hint}</div>}
    </div>
  );
}

// מספר שנספר אל הערך החדש. בכניסה למסך — מאפס (~0.6 שניות, ease-out-quart);
// אחר כך **מהערך שהוצג עד עכשיו**, ב-260ms. הגרסה הקודמת התחילה תמיד מאפס,
// ולכן שוט חדש שהזיז ממוצע מ-8.4 ל-8.6 הפיל את המספר ל-0.0 והטיס אותו חזרה —
// זה נקרא "הנתונים נטענים מחדש", לא "הערך השתנה".
// מכבד "הפחתת תנועה" — במצב כזה מציג את הערך הסופי מיד.
const UPDATE_MS = 260; // שינוי ערך חי — טווח ה-150–250ms של שינויי מצב

export function CountUp({ value, decimals, prefix = '', suffix = '', duration = 600 }: {
  value: number;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  duration?: number;
}) {
  const dec = decimals ?? (Number.isInteger(value) ? 0 : 1);
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const [display, setDisplay] = useState(() => (reduced() ? value : 0));
  // המספר שמוצג ברגע זה. אנימציה שנקטעת באמצע ממשיכה מכאן ולא קופצת.
  const fromRef = useRef(reduced() ? value : 0);
  // האם הריצה הקודמת הייתה כשהמספר היה נראה. המעבר "לא נראה"→"נראה" הוא
  // כניסה (מאפס, איטי), ושינוי ערך בזמן שהוא נראה הוא עדכון (מהערך הנוכחי, מהיר).
  const wasVisible = useRef(false);
  // אותה חשיפה-בגלילה של הגרפים: כל כניסה מחדש לתצוגה מריצה את הספירה שוב
  const { ref, revealed } = useRevealOnView<HTMLSpanElement>({ repeat: true });

  useEffect(() => {
    if (reduced()) {
      fromRef.current = value;
      setDisplay(value);
      return;
    }
    // מחוץ לתצוגה — מתאפס ומחכה. האיפוס קורה כשאף אחד לא מסתכל, ולכן
    // מה שנראה בכניסה הבאה הוא ספירה מלאה ולא קפיצה מהערך הישן.
    if (!revealed) {
      wasVisible.current = false;
      fromRef.current = 0;
      setDisplay(0);
      return;
    }
    const from = fromRef.current;
    const ms = wasVisible.current ? UPDATE_MS : duration;
    wasVisible.current = true;
    if (from === value) {
      setDisplay(value);
      return;
    }
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min((now - start) / ms, 1);
      const eased = 1 - Math.pow(1 - t, 4); // ease-out-quart
      const current = from + (value - from) * eased;
      fromRef.current = current;
      setDisplay(current);
      if (t < 1) raf = requestAnimationFrame(tick);
      else fromRef.current = value;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, duration, revealed]);

  // span ולא fragment: צריך אלמנט אמיתי כדי לדעת מתי הוא נכנס לתצוגה
  return <span ref={ref}>{prefix}{display.toFixed(dec)}{suffix}</span>;
}

// ---- חשיפה בגלילה ----
// גרף שיושב מתחת לקו הקיפול סיים להנפיש את עצמו לפני שהעין הגיעה אליו.
// ההנפשה כאן היא חשיפת נתונים ולא קישוט, ולכן היא צריכה לרוץ ברגע שהגרף
// נכנס לתצוגה — לא ברגע שהוא נכנס ל-DOM.
//
// המצב "מחכה" נכתב ל-DOM ב-useLayoutEffect (לפני הציור הראשון, בלי הבהוב)
// **ורק** כשיש IntersectionObserver והמשתמש לא ביקש פחות תנועה — כלומר
// אותו קוד שמסתיר מתחייב גם לחשוף. בלעדיו האלמנט פשוט מוצג במלואו.
// כמה מרווח נסלח על כל קצה לפני שנחשיב אלמנט כ"לא שלם במסך". בלי זה
// גרף שהקצה התחתון שלו חורג בפיקסל אחד לא היה מתחיל לעולם.
const REVEAL_SLACK_PX = 6;

// האם האלמנט **כולו** בתוך המסך. אלמנט גבוה מהמסך לא יכול להיכנס כולו,
// ולכן עבורו התנאי המקביל הוא שהוא ממלא את המסך מקצה לקצה — אחרת הוא
// לא היה מונפש לעולם.
function fullyInView(rect: DOMRect | DOMRectReadOnly, top: number, bottom: number): boolean {
  if (rect.height > bottom - top) return rect.top <= top && rect.bottom >= bottom;
  return rect.top >= top - REVEAL_SLACK_PX && rect.bottom <= bottom + REVEAL_SLACK_PX;
}

// ה-viewport אינו השטח הנראה. הכותרת דביקה למעלה וסרגל הניווט קבוע למטה,
// ושניהם מכסים תוכן שנמצא "בתוך המסך" מבחינת הדפדפן. בלי הקיזוז הזה גרף
// שהקצה התחתון שלו יושב מאחורי סרגל הניווט נחשב נראה במלואו, ההנפשה רצה,
// והמשתמש ראה רק את החלק העליון שלו — בדיוק התחושה של "מתחיל מוקדם מדי".
// נמדד מה-DOM ולא מקבוע: הגבהים תלויים ב-safe-area של המכשיר.
function visibleBand() {
  const vh = window.innerHeight || document.documentElement.clientHeight;
  const bar = document.querySelector('.topbar');
  const nav = document.querySelector('.bottom-nav');
  return {
    top: bar ? Math.max(0, bar.getBoundingClientRect().bottom) : 0,
    bottom: nav ? Math.min(vh, nav.getBoundingClientRect().top) : vh,
  };
}

// repeat=false — פעם אחת ודי (מד הטריות: הנסיעה מספרת סיפור שנאמר כבר).
// repeat=true  — הנפשה בכל כניסה לתצוגה (הגרפים במסך הנתונים).
//
// היסטרזיס: **נחשף** רק כשהאלמנט כולו בתוך המסך, אבל **מתאפס** רק כשהוא
// יצא ממנו לגמרי. קודם הסף לכניסה היה רבע מהאלמנט, ובפועל הגרף רץ ברגע
// שהכותרת שמעליו נכנסה — הציור הסתיים כשעדיין רק החלק העליון שלו נראה.
// שני ספים רחוקים גם מונעים הבהוב מתזוזת גלילה קטנה על גבול המסך,
// ומוודאים שהאיפוס תמיד קורה מחוץ לשדה הראייה ולא מול העיניים.
export function useRevealOnView<T extends HTMLElement>({ repeat = false } = {}) {
  const ref = useRef<T | null>(null);
  const [revealed, setRevealed] = useState(false);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced || typeof IntersectionObserver === 'undefined') {
      setRevealed(true);
      return;
    }
    const show = () => {
      if (el.dataset.reveal === 'in') return; // כתיבה חוזרת לא מריצה מחדש
      el.dataset.reveal = 'in';
      setRevealed(true);
    };
    const hide = () => {
      if (el.dataset.reveal === 'pending') return;
      el.dataset.reveal = 'pending';
      setRevealed(false);
    };

    let io: IntersectionObserver | null = null;

    // ה-rootMargin מכווץ את שטח הבדיקה לרצועה שבאמת נראית, ובלעדיו היחס
    // מגיע ל-1 כבר מאחורי סרגל הניווט ואינו משתנה יותר — כלומר אין נקודת
    // מדידה נוספת בהמשך הגלילה. הוא נקבע ברגע יצירת ה-observer, ולכן
    // נבנה מחדש בשינוי גודל או סיבוב מסך.
    const setup = () => {
      io?.disconnect();
      const band = visibleBand();

      // כבר כולו ברצועה הנראית ברגע הרכיבה? מנפישים מיד, בלי לחכות למסירה
      // הראשונה של ה-observer. זה גם מה שמגן על התוכן שמעל הקיפול:
      // IntersectionObserver לא מוסר קריאות כשהדף אינו מצויר (טאב מוסתר,
      // headless), והבדיקה הסינכרונית כאן לא תלויה בזה.
      const visibleNow = fullyInView(el.getBoundingClientRect(), band.top, band.bottom);
      if (visibleNow) show();
      else hide();
      if (visibleNow && !repeat) return; // אין מה לצפות יותר

      const vh = window.innerHeight || document.documentElement.clientHeight;
      io = new IntersectionObserver(
        (entries) => {
          for (const e of entries) {
            // rootBounds כבר מכווץ לפי ה-rootMargin. חסר בחלק מהדפדפנים,
            // ואז נופלים לרצועה שחושבה בזמן ההתקנה.
            const top = e.rootBounds?.top ?? band.top;
            const bottom = e.rootBounds?.bottom ?? band.bottom;
            if (fullyInView(e.boundingClientRect, top, bottom)) {
              show();
              if (!repeat) io?.unobserve(el);
            } else if (repeat && !e.isIntersecting) {
              hide();
            }
          }
        },
        {
          rootMargin: `-${Math.round(band.top)}px 0px -${Math.round(vh - band.bottom)}px 0px`,
          // מדרגות ביניים אינן הסף עצמו — הן רק נקודות דגימה, כדי שהבדיקה
          // הגאומטרית תיבחן גם באלמנט גבוה שלא מגיע ליחס 1 לעולם.
          threshold: [0, 0.25, 0.5, 0.75, 0.95, 1],
        },
      );
      io.observe(el);
    };

    setup();
    window.addEventListener('resize', setup);
    window.addEventListener('orientationchange', setup);
    return () => {
      io?.disconnect();
      window.removeEventListener('resize', setup);
      window.removeEventListener('orientationchange', setup);
    };
  }, [repeat]);

  return { ref, revealed };
}

// מסילת הטריות. רכיב נפרד ולא JSX בתוך ה-IIFE, כי הוא מריץ hook — וגם
// כי החשיפה שלו היא שלו: החלון גדל מתחילתו, ואז הסמן נוסע מיום 0 עד היום.
export function FreshTrack({ windowStart, windowWidth, todayAt }: {
  windowStart: string;
  windowWidth: string;
  todayAt: string;
}) {
  const { ref, revealed } = useRevealOnView<HTMLDivElement>();
  return (
    <div className="fresh-track" ref={ref}>
      <div className="fresh-window" style={{ insetInlineStart: windowStart, width: windowWidth }} />
      {/* לפני החשיפה הסמן יושב על יום 0; ה-transition עושה את הנסיעה */}
      <div className="fresh-today" style={{ insetInlineStart: revealed ? todayAt : '0%' }} />
    </div>
  );
}

// ---- שלד טעינה ----
// useLiveQuery מחזיר undefined בפריים הראשון. בלי שלד המסך ריק ואז קופץ
// לתוכן מלא — בטלפון עם DB אמיתי זה הבהוב. השלד שומר את הצורה של מה שבא.
export function Skeleton({ height = 16, width = '100%', radius = 8 }: {
  height?: number | string;
  width?: number | string;
  radius?: number;
}) {
  return (
    <span
      className="skeleton"
      aria-hidden="true"
      style={{ height, width, borderRadius: radius }}
    />
  );
}

// שלד של כרטיס: כותרת + כמה שורות. rows=0 לכרטיס כותרת בלבד.
export function SkeletonCard({ rows = 3, tiles = 0 }: { rows?: number; tiles?: number }) {
  return (
    <div className="card skeleton-card" aria-hidden="true">
      <Skeleton height={20} width="42%" />
      {tiles > 0 && (
        <div className="stat-grid" style={{ marginTop: 12 }}>
          {Array.from({ length: tiles }, (_, i) => (
            <div key={i} className="stat-tile">
              <Skeleton height={26} width="60%" />
              <Skeleton height={11} width="80%" />
            </div>
          ))}
        </div>
      )}
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} height={13} width={i === rows - 1 ? '58%' : '100%'} />
      ))}
    </div>
  );
}

// מסך בטעינה: כותרת + N כרטיסים. `aria-busy` כדי שקורא מסך לא יקריא שלד.
export function ScreenSkeleton({ cards = 2, tiles = 4 }: { cards?: number; tiles?: number }) {
  return (
    <div aria-busy="true" role="status" aria-label="טוען נתונים">
      <SkeletonCard rows={1} tiles={tiles} />
      {Array.from({ length: Math.max(0, cards - 1) }, (_, i) => (
        <SkeletonCard key={i} rows={3} />
      ))}
    </div>
  );
}

// כפתור אישור דו-שלבי — תחליף עקבי ל-confirm() הנטיבי של הדפדפן.
// לחיצה ראשונה "דורכת" את הכפתור ומציגה את שאלת האישור;
// בלי לחיצה שנייה תוך 5 שניות הוא חוזר למצב הרגיל.
export function ConfirmButton({
  label, confirmLabel, onConfirm, className = 'btn danger',
}: {
  label: ReactNode;
  confirmLabel: string;
  onConfirm: () => void;
  className?: string;
}) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 5000);
    return () => clearTimeout(t);
  }, [armed]);
  return (
    <button
      type="button"
      className={`${className}${armed ? ' armed' : ''}`}
      aria-live="polite"
      onClick={() => {
        if (armed) { setArmed(false); onConfirm(); } else { setArmed(true); }
      }}
    >
      {armed ? confirmLabel : label}
    </button>
  );
}

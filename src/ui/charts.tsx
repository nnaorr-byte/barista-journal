// רכיבי גרף SVG קלים, חד-סדרתיים בכוונה: זהות לפי תוויות ציר,
// לא לפי צבע — כך הגרפים נגישים גם לעיוורי צבעים בלי מקרא.
//
// ---- תנועה ----
// הגרף מצייר את עצמו בכניסה: הקו נמשך, הברים גדלים מהבסיס, הנקודות עולות
// בסטאגר. הכיתובים והמצב הסופי הם מצב המנוחה של ה-CSS (ה-keyframes מגדיר
// רק `from`), ולכן גרף שהאנימציה שלו לא רצה — reduced-motion, דפדפן ישן,
// טאב מוסתר שמקפיא rAF — עדיין מוצג במלואו. ה-stagger נשלט דרך `--i`.

import type { CSSProperties, ReactNode } from 'react';
import { useRevealOnView } from './components';

// אינדקס הסטאגר לאלמנט. התקרה עצמה יושבת ב-CSS (min(var(--i), N)).
const stagger = (i: number) => ({ '--i': i }) as CSSProperties;

const ACCENT = 'var(--accent)';
const GRID = 'var(--border)';
const INK_MUTED = 'var(--text-muted)';

// ה-viewBox ברוחב הכרטיס בטלפון, ולכן גודל הטקסט כאן הוא הגודל שרואים.
// ב-640 הוא התכווץ פי שניים ולא היה קריא.
const W = 312;
const H = 196;
const M = { top: 20, right: 10, bottom: 24, left: 32 };
const FS = 12.5;

export interface Point {
  label: string; // תווית ציר X (תאריך וכו')
  value: number;
}

function niceTicks(min: number, max: number, count = 4): number[] {
  if (min === max) {
    min = min - 1;
    max = max + 1;
  }
  const span = max - min;
  const step = Math.pow(10, Math.floor(Math.log10(span / count)));
  const err = (span / count) / step;
  const mult = err >= 7.5 ? 10 : err >= 3.5 ? 5 : err >= 1.5 ? 2 : 1;
  const niceStep = step * mult;
  const start = Math.ceil(min / niceStep) * niceStep;
  const ticks: number[] = [];
  for (let v = start; v <= max + 1e-9; v += niceStep) ticks.push(Number(v.toFixed(6)));
  return ticks;
}

// קו הפרדה אנכי בתוך הסדרה. נועד לסמן החלפת הקשר (פולים חדשים) בגרף
// שנשאר גלובלי בכוונה: הקפיצה שאחריו אינה סחיפה אלא התחלה חדשה.
export interface ChartMarker {
  index: number; // הנקודה הראשונה בהקשר החדש
  label?: string;
}

export function LineChart({
  points, unit = '', band, overlay, overlayLabel, markers,
}: {
  points: Point[];
  unit?: string;
  band?: { from: number; to: number; label?: ReactNode }; // רצועת יעד ברקע
  overlay?: (number | null)[]; // סדרה נלווית (ממוצע נע) — קו מקווקו באותו גוון
  overlayLabel?: string;
  markers?: ChartMarker[];
}) {
  // repeat: הגרף מנפיש את עצמו בכל כניסה לתצוגה, לא רק בראשונה.
  // ה-hook חייב לרוץ לפני כל return מוקדם — כלל ההוקים של React
  const reveal = useRevealOnView<HTMLDivElement>({ repeat: true });
  if (points.length < 2) {
    return <p className="muted small">צריך לפחות 2 שוטים כדי להציג מגמה.</p>;
  }
  const values = points.map((p) => p.value);
  const overlayVals = (overlay ?? []).filter((v): v is number => v !== null);
  const rawMin = Math.min(...values, ...(band ? [band.from] : []), ...overlayVals);
  const rawMax = Math.max(...values, ...(band ? [band.to] : []), ...overlayVals);
  const pad = (rawMax - rawMin) * 0.15 || 1;
  const min = rawMin - pad;
  const max = rawMax + pad;

  const iw = W - M.left - M.right;
  const ih = H - M.top - M.bottom;
  const x = (i: number) => M.left + (i / (points.length - 1)) * iw;
  const y = (v: number) => M.top + ih - ((v - min) / (max - min)) * ih;

  const path = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ');
  const ticks = niceTicks(min, max);
  const shownMarkers = (markers ?? []).filter((m) => m.index > 0 && m.index < points.length);

  // תוויות X: ראשונה, אמצעית, אחרונה בלבד — נמנע מהתנגשויות
  const xLabelIdx = points.length <= 4
    ? points.map((_, i) => i)
    : [0, Math.floor(points.length / 2), points.length - 1];

  const overlayPath = overlay
    ? overlay
        .map((v, i) => (v === null ? null : `${x(i).toFixed(1)},${y(v).toFixed(1)}`))
        .reduce((acc, p, i, arr) => {
          if (p === null) return acc;
          const prev = i > 0 ? arr[i - 1] : null;
          return acc + (prev === null ? `M${p}` : `L${p}`);
        }, '')
    : null;

  return (
    <div className="chart-wrap" dir="ltr" ref={reveal.ref}>
      <svg
        className="chart-svg" viewBox={`0 0 ${W} ${H}`} role="img"
        aria-label={`גרף מגמה, ${points.length} נקודות — ערך אחרון ${points[points.length - 1].value}${unit}`}
      >
        {band && (
          <g>
            <rect
              x={M.left} width={W - M.left - M.right}
              y={y(band.to)} height={Math.max(0, y(band.from) - y(band.to))}
              fill={ACCENT} opacity="0.09"
            />
          </g>
        )}
        {ticks.map((t) => (
          <g key={t} className="chart-axis">
            <line x1={M.left} x2={W - M.right} y1={y(t)} y2={y(t)} stroke={GRID} strokeWidth="1" opacity="0.5" />
            <text x={M.left - 6} y={y(t) + 4} textAnchor="end" fontSize={FS} fill={INK_MUTED}>
              {t}
            </text>
          </g>
        ))}
        {/* קווי הפרדה — מצוירים לפני הסדרה כדי שלא יחצו את הקו עצמו */}
        {shownMarkers.map((m, n) => {
          const mx = (x(m.index) + x(m.index - 1)) / 2;
          return (
            <g key={`mk${m.index}`}>
              <line
                x1={mx} x2={mx} y1={M.top} y2={M.top + ih}
                stroke={INK_MUTED} strokeWidth="1" strokeDasharray="3 4" opacity="0.6"
              />
              {m.label && (
                <text x={mx} y={M.top - 6} textAnchor="middle" fontSize={FS} fontWeight="700" fill={INK_MUTED}>{n + 1}</text>
              )}
            </g>
          );
        })}
        {/* pathLength=1 מנרמל את אורך הקו, כך שה-CSS מושך אותו בלי למדוד ב-JS */}
        <path
          className="chart-line" pathLength={1}
          d={path} fill="none" stroke={ACCENT} strokeWidth="2" strokeLinejoin="round"
        />
        {overlayPath && (
          /* הממוצע הנע כבר מקווקו — משיכת dash-offset הייתה מתנגשת בו, ולכן דהייה */
          <path className="chart-line-overlay" d={overlayPath} fill="none" stroke={ACCENT} strokeWidth="2" strokeDasharray="6 5" opacity="0.65" strokeLinejoin="round" />
        )}
        {points.map((p, i) => (
          <circle className="chart-dot" style={stagger(i)} key={i} cx={x(i)} cy={y(p.value)} r={points.length > 20 ? 2.4 : 3.2} fill={ACCENT}>
            <title>{`${p.label}: ${p.value}${unit}`}</title>
          </circle>
        ))}
        {xLabelIdx.map((i) => (
          <text className="chart-axis" key={i} x={x(i)} y={H - 6} fontSize={FS} fill={INK_MUTED}
            // בקצוות התווית נצמדת לשוליים, אחרת חציה מחוץ לגרף
            textAnchor={i === 0 ? 'start' : i === points.length - 1 ? 'end' : 'middle'}
          >
            {points[i].label}
          </text>
        ))}
        {/* תווית ערך אחרון בלבד — תווית ישירה סלקטיבית */}
        <text
          className="chart-ink" style={stagger(points.length)}
          x={W - M.right + 4} y={y(points[points.length - 1].value) - 9}
          textAnchor="end" fontSize="13.5" fontWeight="700" fill="var(--text)"
        >
          {points[points.length - 1].value}{unit}
        </text>
      </svg>
      {/* המקרא מתחת לגרף ולא בתוכו: שמות פולים ארוכים לא נחתכים ולא עולים על הקו */}
      {(band?.label || overlayLabel || shownMarkers.some((m) => m.label)) && (
        <div className="chart-legend" dir="rtl">
          {band?.label && <span><i className="band" aria-hidden="true" />{band.label}</span>}
          {overlayPath && overlayLabel && <span><i className="dash" aria-hidden="true" />{overlayLabel}</span>}
          {shownMarkers.map((m, n) => m.label && <span key={m.index}><b>{n + 1}</b>{m.label}</span>)}
        </div>
      )}
    </div>
  );
}

export function BarChart({ points, unit = '', maxValue }: { points: Point[]; unit?: string; maxValue?: number }) {
  // repeat: הגרף מנפיש את עצמו בכל כניסה לתצוגה, לא רק בראשונה.
  // ה-hook חייב לרוץ לפני כל return מוקדם — כלל ההוקים של React
  const reveal = useRevealOnView<HTMLDivElement>({ repeat: true });
  if (points.length === 0) return <p className="muted small">אין נתונים עדיין.</p>;

  const max = maxValue ?? Math.max(...points.map((p) => p.value)) * 1.05;

  // HTML ולא SVG: השם בשורה משלו ונשבר כשהוא ארוך, במקום להיחתך
  return (
    <div
      className="chart-wrap" ref={reveal.ref} role="img"
      aria-label={`גרף השוואה: ${points.map((p) => `${p.label} ${formatVal(p.value)}${unit}`).join(', ')}`}
    >
      {points.map((p, i) => (
        <div key={i} className="hbar" style={stagger(i)}>
          <div className="hbar-head">
            <span>{p.label}</span>
            <b><bdi>{formatVal(p.value)}{unit}</bdi></b>
          </div>
          <div className="hbar-track">
            <i className="chart-bar-x" style={{ width: `${Math.max(2, (p.value / max) * 100)}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}

// תרשים פיזור: Dose מול Yield. שוטים מוצלחים (8+) מלאים, השאר קווי מתאר —
// זהות לפי צורה ולא לפי צבע (נגיש לעיוורי צבעים).
export interface ScatterPoint {
  x: number;
  y: number;
  highlight: boolean;
  label: string;
}

export function ScatterChart({
  points, xLabel, yLabel,
}: {
  points: ScatterPoint[];
  xLabel: string;
  yLabel: string;
}) {
  // repeat: הגרף מנפיש את עצמו בכל כניסה לתצוגה, לא רק בראשונה.
  // ה-hook חייב לרוץ לפני כל return מוקדם — כלל ההוקים של React
  const reveal = useRevealOnView<HTMLDivElement>({ repeat: true });
  if (points.length < 2) return <p className="muted small">צריך לפחות 2 שוטים להצגת פיזור.</p>;

  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const padX = (Math.max(...xs) - Math.min(...xs)) * 0.15 || 0.5;
  const padY = (Math.max(...ys) - Math.min(...ys)) * 0.15 || 2;
  const minX = Math.min(...xs) - padX;
  const maxX = Math.max(...xs) + padX;
  const minY = Math.min(...ys) - padY;
  const maxY = Math.max(...ys) + padY;

  const iw = W - M.left - M.right;
  const ih = H - M.top - M.bottom;
  const px = (v: number) => M.left + ((v - minX) / (maxX - minX)) * iw;
  const py = (v: number) => M.top + ih - ((v - minY) / (maxY - minY)) * ih;

  const xTicks = niceTicks(minX, maxX, 4);
  const yTicks = niceTicks(minY, maxY, 4);

  return (
    <div className="chart-wrap" dir="ltr" ref={reveal.ref}>
      <svg
        className="chart-svg" viewBox={`0 0 ${W} ${H}`} role="img"
        aria-label={`תרשים פיזור: ${yLabel} מול ${xLabel}, ${points.length} שוטים`}
      >
        {yTicks.map((t) => (
          <g key={`y${t}`} className="chart-axis">
            <line x1={M.left} x2={W - M.right} y1={py(t)} y2={py(t)} stroke={GRID} strokeWidth="1" opacity="0.5" />
            <text x={M.left - 6} y={py(t) + 4} textAnchor="end" fontSize={FS} fill={INK_MUTED}>{t}</text>
          </g>
        ))}
        {xTicks.map((t) => (
          <text className="chart-axis" key={`x${t}`} x={px(t)} y={H - 6} textAnchor="middle" fontSize={FS} fill={INK_MUTED}>{t}</text>
        ))}
        {points.map((p, i) => (
          <circle
            className="chart-dot" style={stagger(i)}
            key={i} cx={px(p.x)} cy={py(p.y)} r={p.highlight ? 5 : 3.6}
            fill={p.highlight ? ACCENT : 'none'}
            stroke={ACCENT} strokeWidth="1.6"
            opacity={p.highlight ? 1 : 0.55}
          >
            <title>{p.label}</title>
          </circle>
        ))}
      </svg>
      <div className="chart-legend" dir="rtl">
        <span>לגובה: {yLabel}</span>
        <span>לרוחב: {xLabel}</span>
      </div>
    </div>
  );
}

// היסטוגרמה אנכית (התפלגות דירוגים 1–10)
export function Histogram({ bins, unit = '' }: { bins: Point[]; unit?: string }) {
  // repeat: הגרף מנפיש את עצמו בכל כניסה לתצוגה, לא רק בראשונה.
  // ה-hook חייב לרוץ לפני כל return מוקדם — כלל ההוקים של React
  const reveal = useRevealOnView<HTMLDivElement>({ repeat: true });
  if (bins.every((b) => b.value === 0)) return <p className="muted small">אין נתונים עדיין.</p>;
  const max = Math.max(...bins.map((b) => b.value));
  // בלי ציר Y: המספר כתוב מעל כל עמודה
  const left = 6;
  const iw = W - left * 2;
  const ih = H - M.top - M.bottom;
  const barW = (iw / bins.length) * 0.72;
  const gap = iw / bins.length;

  return (
    <div className="chart-wrap" dir="ltr" ref={reveal.ref}>
      <svg
        className="chart-svg" viewBox={`0 0 ${W} ${H}`} role="img"
        aria-label={`היסטוגרמת התפלגות: ${bins.filter((b) => b.value > 0).map((b) => `${b.label}: ${b.value}${unit}`).join(', ')}`}
      >
        {bins.map((b, i) => {
          const h = max > 0 ? (b.value / max) * ih : 0;
          const cx = left + gap * i + gap / 2;
          return (
            <g key={b.label} style={stagger(i)}>
              <rect
                className="chart-bar-y"
                x={cx - barW / 2} y={M.top + ih - h}
                width={barW} height={Math.max(h, b.value > 0 ? 3 : 0)} rx="4"
                fill={ACCENT}
              >
                <title>{`${b.label}: ${b.value}${unit}`}</title>
              </rect>
              {b.value > 0 && (
                <text className="chart-ink" x={cx} y={M.top + ih - h - 6} textAnchor="middle" fontSize={FS} fontWeight="700" fill="var(--text)">
                  {b.value}
                </text>
              )}
              <text className="chart-axis" x={cx} y={H - 6} textAnchor="middle" fontSize={FS} fill={INK_MUTED}>{b.label}</text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function formatVal(v: number): string {
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
}

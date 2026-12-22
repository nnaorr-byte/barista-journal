import type { AiAdvice, DialInState, Grinder, MachineTempSetting, Shot } from '../../domain/types';
import type { Change, Decision, Reason } from './decide';
import { STOP_TOLERANCE } from './consistency';
import { FIRST_DROPS_SEC, isPressurized, measuredStop, round1, round2 } from './measurements';
import { timerRange, type Target } from './target';
import { readTaste } from './taste';

// כל הניסוחים של המנוע במקום אחד. המספרים מגיעים מההחלטה, ושום דבר לא מחושב כאן מחדש

const g = (x: number) => String(round1(x));
// דרגת טחינה בשתי ספרות, כמו שהמנוע מחשב אותה
const dial = (x: number) => String(round2(x));
const sec = (x: number) => String(Math.round(x));
export const TEMP: Record<MachineTempSetting, string> = { low: 'נמוכה', medium: 'בינונית', high: 'גבוהה' };

// הזמן של השוט הזה אילו נעצר בעצירה של הפולים. null = הזמן לא מעיד על הזרימה
function timeAtStop(d: Decision, shot: Shot): number | null {
  const { comparable, target } = d.basis;
  if (shot.choked || isPressurized(shot.basketType) || comparable.status !== 'ok') return null;
  return FIRST_DROPS_SEC + (comparable.sec - FIRST_DROPS_SEC) * (target.stop / target.refStop);
}

// הזמן של שוט טוב שיצא מחוץ לטווח שמוצג, או null. "להשאיר" אומר לצפות לאותו זמן.
// משווים מספרים מעוגלים, כמו שהם נראים, כדי שהטקסט לא יסתור את הטווח
export function goodTimeOutside(d: Decision, shot: Shot): number | null {
  if (d.reason !== 'good') return null;
  const { comparable, target } = d.basis;
  const t = comparable.status === 'too-fast' && !isPressurized(shot.basketType)
    ? comparable.sec : timeAtStop(d, shot);
  if (t === null) return null;
  const r = timerRange(target);
  return Math.round(t) < Math.round(r.min) || Math.round(t) > Math.round(r.max) ? t : null;
}

// ", והשוט הזה שווה ל-22 שניות", רק כשהזמן באמת שונה מהזמן שנמדד
function sameAt(s: Shot, d: Decision): string {
  const t = timeAtStop(d, s);
  return t !== null && sec(t) !== sec(d.basis.metrics.time) ? `, והשוט הזה שווה ל-${sec(t)} שניות` : '';
}

export function rangeText(t: Target): string {
  const r = timerRange(t);
  return `${sec(r.min)}–${sec(r.max)}`;
}

function complaint(shot: Shot): string {
  const { flavour, strength } = readTaste(shot);
  const words = [
    flavour === 'mixed' ? 'חמוץ ומר יחד'
      : flavour === 'sour' ? 'חמוץ'
        : flavour === 'bitter' ? 'מר או יבש'
          : flavour === 'flat' ? 'חסר מתיקות'
            : flavour === 'balanced' ? 'מאוזן' : '',
    strength === 'thin' ? 'דליל' : strength === 'strong' ? 'חזק מדי' : '',
  ].filter(Boolean);
  return words.join(', ');
}

// האם השוט נעצר במקום שבו צריך לעצור גם בשוט הבא
function sameStop(shot: Shot, d: Decision): boolean {
  const m = measuredStop(shot);
  return m !== null && Math.abs(m - d.next.stop) <= STOP_TOLERANCE + 1e-6;
}

// "טחן דק יותר: מ-9.5 ל-9.2"
function changeText(c: Change, d: Decision, shot: Shot): string {
  switch (c.kind) {
    case 'keep': return sameStop(shot, d)
      ? `אל תשנה דבר. עצור שוב ב-${g(d.next.stop)} גרם.`
      : `אל תשנה את ההגדרות. עצור ב-${g(d.next.stop)} גרם.`;
    case 'repeat': return `חזור על אותן הגדרות ועצור ב-${g(d.next.stop)} גרם.`;
    case 'grind': return `טחן ${c.direction === 'finer' ? 'דק' : 'גס'} יותר: מ-${dial(c.from)} ל-${dial(c.to)}. כל השאר נשאר.`;
    case 'temp': return `שנה את הטמפרטורה מ${TEMP[c.from]} ל${TEMP[c.to]}. כל השאר נשאר.`;
    case 'offer-stop': return c.to === d.basis.target.refStop
      ? `אפשר לחזור לעצירה הקבועה שלך, ${g(c.to)} גרם, במקום ${g(c.from)}. ההחלטה שלך.`
      : `אפשר לנסות לעצור ב-${g(c.to)} גרם במקום ${g(c.from)}, רק בפולים האלה. ההחלטה שלך.`;
    case 'go-back': return `חזור להגדרות של השוט הקודם: טחינה ${dial(d.next.grind)}, טמפרטורה ${TEMP[d.next.temp]}.`;
  }
}

export const KEEP_RECIPE = 'שמור על המתכון';

function changeLabel(c: Change, d: Decision, shot: Shot): string {
  switch (c.kind) {
    // כשההוראה מבקשת עצירה אחרת, המתכון לא נשאר כולו
    case 'keep': return sameStop(shot, d) ? KEEP_RECIPE : 'שמור על ההגדרות';
    case 'repeat': return 'חזור על אותן הגדרות';
    case 'grind': return `טחינה ${dial(c.to)}`;
    case 'temp': return `טמפרטורה ${TEMP[c.to]}`;
    case 'offer-stop': return `הצעה: עצירה ב-${g(c.to)} גרם`;
    case 'go-back': return 'חזרה להגדרות הקודמות';
  }
}

const PREP = 'לפני השוט: פזר היטב (WDT), יישר והדק ישר.';

// השוט כבר הגיע לעצירה המוצעת או עבר אותה, ולכן אי אפשר להבטיח שהיא תתקן
function reachedOffer(s: Shot, d: Decision): number | null {
  const stop = measuredStop(s);
  if (stop === null || d.change.kind !== 'offer-stop') return null;
  const { from, to } = d.change;
  return (stop - to) * Math.sign(to - from) >= -1e-6 ? stop : null;
}

type Texts = Record<Reason, (shot: Shot, d: Decision) => { why: string; extra?: string }>;

const REASONS: Texts = {
  excluded: () => ({ why: 'השוט סומן כלא מייצג, ולכן לא מסיקים ממנו דבר.' }),
  choked: (s, d) => ({
    why: `המכונה נחנקה בטחינה ${dial(s.grindSetting)}. זה הקצה הדק של הפולים האלה.`,
    // אין לאן לטחון גס יותר, ולכן הסיבה היא כנראה לא הטחינה
    extra: d.change.kind === 'repeat'
      ? 'המטחנה כבר בקצה הגס של הסקאלה: בדוק את כמות הקפה ואת ההידוק.' : undefined,
  }),
  'uneven-flow': () => ({
    why: 'הזרימה התיזה או נטתה לצד אחד, ולכן הזמן והטעם לא מעידים על הטחינה.', extra: PREP,
  }),
  'uneven-flow-twice': () => ({
    why: 'זו הפעם השנייה ברצף שהזרימה לא אחידה, למרות ההקפדה על ההכנה.', extra: PREP,
  }),
  good: (s, d) => ({
    why: `דירוג ${s.rating} בלי תלונה על הטעם. הכוס קובעת${goodTimeOutside(d, s) === null ? '' : ', גם אם הזמן חריג'}.`,
  }),
  'dose-off': (s, d) => ({
    why: `המנה הייתה ${g(s.doseGrams)} גרם במקום ${g(d.next.dose)}, ולכן אי אפשר ללמוד מהשוט על הטחינה.`,
    extra: `שקול ${g(d.next.dose)} גרם.`,
  }),
  'stop-far-off': (s, d) => ({
    why: `השוט נעצר ב-${g(s.yieldStopGrams ?? 0)} גרם, רחוק מדי מ-${g(d.basis.target.refStop)} כדי להשוות את הזמן.`,
  }),
  'too-fast': (s, d) => ({ why: `מהיר מדי: הטווח שלך הוא ${rangeText(d.basis.target)} שניות עד ${g(d.basis.target.stop)} גרם${sameAt(s, d)}.` }),
  'too-slow': (s, d) => ({ why: `איטי מדי: הטווח שלך הוא ${rangeText(d.basis.target)} שניות עד ${g(d.basis.target.stop)} גרם${sameAt(s, d)}.` }),
  'grind-limit': (_s, d) => {
    const c = d.basis.comparable;
    const fast = 'sec' in c && c.sec < d.basis.target.minSec;
    return {
      why: fast
        ? 'השוט מהיר מדי, אבל אי אפשר לטחון דק יותר בלי להיחנק או לצאת מהסקאלה.'
        : 'השוט איטי מדי, אבל המטחנה כבר בקצה הגס של הסקאלה.',
      extra: PREP,
    };
  },
  'worse-than-previous': () => ({ why: 'סימנת שהשוט יצא פחות טוב מהקודם.' }),
  'taste-missing': (s, d) => ({
    why: timeAtStop(d, s) === null
      ? 'לא נרשם אם הטעם חמוץ, מאוזן או מר, ולכן אין לפי מה לכוון.'
      : 'הזמן בסדר, אבל לא נרשם אם הטעם חמוץ, מאוזן או מר, ולכן אין לפי מה לכוון.',
    extra: 'סמן את הטעם בשוט הבא.',
  }),
  'sour-and-bitter': () => ({ why: 'חמוץ ומר יחד הם בדרך כלל סימן למים שעברו לא אחיד דרך הקפה.', extra: PREP }),
  'sour-and-bitter-twice': () => ({ why: 'חמוץ ומר יחד פעם שנייה ברצף, למרות ההקפדה על ההכנה.', extra: PREP }),
  'not-sweet': () => ({ why: 'הטעם חסר מתיקות. זה סימן חלש, ולכן גם ההמלצה זהירה.' }),
  sour: () => ({ why: 'חמוץ: הקפה לא מוצה מספיק.' }),
  bitter: () => ({ why: 'מר או יבש: הקפה מוצה יותר מדי.' }),
  thin: (s, d) => {
    const stop = reachedOffer(s, d);
    return {
      why: stop === null
        ? 'הטעם מאוזן אבל דליל. פחות נוזל בכוס יחזק אותו בלי לגעת בטעם.'
        : `הטעם מאוזן אבל דליל, גם כשהשוט נעצר ב-${g(stop)} גרם.`,
    };
  },
  strong: (s, d) => {
    const stop = reachedOffer(s, d);
    return {
      why: stop === null
        ? 'הטעם מאוזן אבל חזק מדי. מעט יותר נוזל בכוס ירכך אותו בלי לגעת בטעם.'
        : `הטעם מאוזן אבל חזק מדי, גם כשהשוט נעצר ב-${g(stop)} גרם.`,
    };
  },
  balanced: (s, d) => ({
    why: timeAtStop(d, s) === null
      ? 'הטעם מאוזן. אין סיבה לשנות.'
      : 'הזמן בטווח והטעם מאוזן. אין סיבה לשנות.',
  }),
  'measure-stop-first': (s) => ({
    why: `הטעם: ${complaint(s)}. כדי להמשיך צריך לדעת איפה השוט נעצר.`, extra: 'רשום את המשקל ברגע העצירה.',
  }),
  'stop-missed': (s, d) => ({
    why: `השוט נעצר ב-${g(measuredStop(s) ?? 0)} גרם, והעצירה לפולים האלה היא ${g(d.next.stop)}.`,
  }),
  'stop-declined': (s) => ({ why: `הטעם: ${complaint(s)}. בחרת להשאיר את העצירה בשקית הזו כמו שהיא.` }),
  'nothing-left': (s) => ({
    why: readTaste(s).flavour === 'balanced'
      ? `הטעם: ${complaint(s)}. אין עצירה אחרת להציע בפולים האלה.`
      : `הטעם: ${complaint(s)}. טחינה, טמפרטורה ועצירה כבר נוסו מההגדרות האלה, או שאין להן לאן לזוז.`,
    extra: 'ייתכן שזה האופי של הפולים.',
  }),
};

// הזמן הצפוי על הטיימר: אחרי מהלך טחינה כשתגובת המטחנה נלמדה, או כמו בשוט טוב חריג
function expected(d: Decision, grinder: Grinder, shot: Shot): string {
  const { target, grinder: learned } = d.basis;
  const cup = `בכוס בערך ${g(d.next.expectedFinal)} גרם${d.next.finalEstimated ? ' (הערכה)' : ''}`;
  const odd = goodTimeOutside(d, shot);
  if (odd !== null) return `צפוי: בערך ${sec(odd)} שניות עד ${g(target.stop)} גרם, כמו בשוט הזה, ${cup}.`;
  const t = timeAtStop(d, shot);
  if (d.change.kind === 'grind' && learned && t !== null && d.reason !== 'uneven-flow-twice') {
    const steps = (d.change.from - d.change.to) / (grinder.scaleStep || 1);
    const timer = t + steps * learned.secPerStep * (target.stop / target.refStop);
    return `צפוי: בערך ${sec(timer)} שניות, ${cup}.`;
  }
  if (isPressurized(shot.basketType)) return `המטרה: עצירה ב-${g(target.stop)} גרם, ${cup}.`;
  return `המטרה: ${rangeText(target)} שניות עד ${g(target.stop)} גרם, ${cup}.`;
}

export function basisLines(d: Decision, shot: Shot): string[] {
  const m = d.basis.metrics;
  const { target } = d.basis;
  if (shot.choked) return [`${g(m.dose)} גרם נכנס · המכונה נחנקה`];
  const lines = [
    [`${g(m.dose)} גרם נכנס`, m.stop === null ? 'העצירה לא נמדדה' : `עצירה ב-${g(m.stop)}`,
      `${g(m.final)} בכוס`, `${sec(m.time)} שניות`].join(' · '),
    [m.ratio === null ? '' : `יחס 1:${m.ratio.toFixed(1)}`,
      m.drip === null ? '' : `טפטוף ${g(m.drip)} גרם`,
      m.flow === null ? '' : `זרימה ${m.flow.toFixed(2)} גרם לשנייה`].filter(Boolean).join(' · '),
  ];
  const t = timeAtStop(d, shot);
  if (t !== null && sec(t) !== sec(m.time)) {
    lines.push(`שווה ערך ל-${sec(t)} שניות עד ${g(target.stop)} גרם`);
  }
  return lines.filter(Boolean);
}

function confidenceText(d: Decision, shot: Shot): string {
  const { grinder: learned, recipe } = d.basis;
  switch (d.confidence.reason) {
    case 'grinder-learned':
      return `צעד טחינה אחד מזיז אצלך בערך ${g(learned?.secPerStep ?? 0)} שניות, לפי ${learned?.shots ?? 0} שוטים.`;
    case 'recipe': return `נשען על מתכון מאושר מ-${recipe?.shotIds.length ?? 0} שוטים טובים.`;
    case 'enough-shots': return 'יש לפחות שלושה שוטים שאפשר להשוות.';
    case 'pressurized-basket': return 'בסלסלה מלחיצה הזמן לא מעיד על הטחינה.';
    case 'not-comparable': return 'העצירה רחוקה מדי מהרגיל כדי להשוות את הזמן.';
    case 'missing-measurement':
      if (shot.choked) return 'המכונה נחנקה, ולכן אין זמן ומשקל להשוות.';
      return measuredStop(shot) === null && !isPressurized(shot.basketType)
        ? 'משקל העצירה לא נמדד.' : 'חסרה מדידה.';
    case 'unclear-taste': return 'הטעם לא מצביע על כיוון ברור.';
    case 'few-shots': return 'עוד אין מספיק שוטים להשוואה.';
  }
}

const KIND: Record<Change['kind'], AiAdvice['changeKind']> = {
  keep: 'none', repeat: 'repeat', grind: 'grind', temp: 'temp', 'offer-stop': 'stop', 'go-back': 'back',
};

export function explain(p: {
  decision: Decision; shot: Shot; grinder: Grinder; dialIn: DialInState | null;
}): AiAdvice {
  const { decision: d, shot, grinder, dialIn } = p;
  const { why, extra } = REASONS[d.reason](shot, d);
  const c = d.change;
  const basis = basisLines(d, shot);
  return {
    engineVersion: d.engineVersion,
    tone: c.kind === 'keep' ? 'good' : c.kind === 'repeat' || c.kind === 'offer-stop' ? 'info' : 'warn',
    lastShotSummary: basis[0],
    diagnosis: why,
    changeKind: KIND[c.kind],
    changeLabel: changeLabel(c, d, shot),
    instruction: [changeText(c, d, shot), extra].filter(Boolean).join(' '),
    targets: {
      doseGrams: d.next.dose,
      yieldGrams: d.next.expectedFinal,
      stopGrams: d.next.stop,
      grindSetting: d.next.grind,
      machineTemp: d.next.temp,
    },
    expectedResult: expected(d, grinder, shot),
    confidenceLevel: d.confidence.level,
    confidenceReasons: [confidenceText(d, shot)],
    basis,
    stopOffer: c.kind === 'offer-stop' ? { from: c.from, to: c.to } : null,
    warnings: [],
    recipeNote: null,
    reminder: '',
    dialIn,
    grinderScale: { min: grinder.scaleMin, max: grinder.scaleMax, step: grinder.scaleStep },
  };
}

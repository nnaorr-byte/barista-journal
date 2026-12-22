import type { AiAdvice, DialInState, Grinder, MachineTempSetting, Shot } from '../../domain/types';
import type { Change, Decision, Reason } from './decide';
import { FIRST_DROPS_SEC, isPressurized, measuredStop, round1 } from './measurements';
import { timerRange, type Target } from './target';
import { readTaste } from './taste';

// כל הניסוחים של המנוע במקום אחד. המספרים מגיעים מההחלטה, ושום דבר לא מחושב כאן מחדש

const g = (x: number) => String(round1(x));
const sec = (x: number) => String(Math.round(x));
const TEMP: Record<MachineTempSetting, string> = { low: 'נמוכה', medium: 'בינונית', high: 'גבוהה' };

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

// "טחן דק יותר: מ-9.5 ל-9.2"
function changeText(c: Change, d: Decision): string {
  switch (c.kind) {
    case 'keep': return `אל תשנה דבר. עצור שוב ב-${g(d.next.stop)} גרם.`;
    case 'repeat': return `חזור על אותן הגדרות ועצור ב-${g(d.next.stop)} גרם.`;
    case 'grind': return `טחן ${c.direction === 'finer' ? 'דק' : 'גס'} יותר: מ-${g(c.from)} ל-${g(c.to)}. כל השאר נשאר.`;
    case 'temp': return `שנה את הטמפרטורה מ${TEMP[c.from]} ל${TEMP[c.to]}. כל השאר נשאר.`;
    case 'offer-stop': return `אפשר לנסות לעצור ב-${g(c.to)} גרם במקום ${g(c.from)}, רק בפולים האלה. ההחלטה שלך.`;
    case 'go-back': return `חזור להגדרות של השוט הקודם: טחינה ${g(d.next.grind)}, טמפרטורה ${TEMP[d.next.temp]}.`;
  }
}

function changeLabel(c: Change): string {
  switch (c.kind) {
    case 'keep': return 'שמור על המתכון';
    case 'repeat': return 'חזור על אותן הגדרות';
    case 'grind': return `טחינה ${g(c.to)}`;
    case 'temp': return `טמפרטורה ${TEMP[c.to]}`;
    case 'offer-stop': return `הצעה: עצירה ב-${g(c.to)} גרם`;
    case 'go-back': return 'חזרה להגדרות הקודמות';
  }
}

const PREP = 'לפני השוט: פזר היטב (WDT), יישר והדק ישר.';

type Texts = Record<Reason, (shot: Shot, d: Decision) => { why: string; extra?: string }>;

const REASONS: Texts = {
  excluded: () => ({ why: 'השוט סומן כלא מייצג, ולכן לא מסיקים ממנו דבר.' }),
  choked: (s) => ({ why: `המכונה נחנקה בטחינה ${g(s.grindSetting)}. זה הקצה הדק של הפולים האלה.` }),
  'uneven-flow': () => ({
    why: 'הזרימה התיזה או נטתה לצד אחד, ולכן הזמן והטעם לא מעידים על הטחינה.', extra: PREP,
  }),
  'uneven-flow-twice': () => ({
    why: 'זו הפעם השנייה ברצף שהזרימה לא אחידה, למרות ההקפדה על ההכנה.', extra: PREP,
  }),
  good: (s) => ({ why: `דירוג ${s.rating} בלי תלונה על הטעם. הכוס קובעת, גם אם הזמן חריג.` }),
  'dose-off': (s, d) => ({
    why: `המנה הייתה ${g(s.doseGrams)} גרם במקום ${g(d.next.dose)}, ולכן אי אפשר ללמוד מהשוט על הטחינה.`,
    extra: `שקול ${g(d.next.dose)} גרם.`,
  }),
  'stop-far-off': (s, d) => ({
    why: `השוט נעצר ב-${g(s.yieldStopGrams ?? 0)} גרם, רחוק מדי מ-${g(d.basis.target.refStop)} כדי להשוות את הזמן.`,
  }),
  'too-fast': (_s, d) => ({ why: `מהיר מדי: הטווח שלך הוא ${rangeText(d.basis.target)} שניות.` }),
  'too-slow': (_s, d) => ({ why: `איטי מדי: הטווח שלך הוא ${rangeText(d.basis.target)} שניות.` }),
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
  'worse-than-previous': () => ({ why: 'סימנת שהשוט יצא פחות טוב מהקודם, אחרי שהגדרה אחת השתנתה.' }),
  'taste-missing': () => ({ why: 'הזמן בסדר, אבל לא נרשם טעם, ולכן אין לפי מה לכוון.', extra: 'סמן את הטעם בשוט הבא.' }),
  'sour-and-bitter': () => ({ why: 'חמוץ ומר יחד הם בדרך כלל סימן למים שעברו לא אחיד דרך הקפה.', extra: PREP }),
  'sour-and-bitter-twice': () => ({ why: 'חמוץ ומר יחד פעם שנייה ברצף, למרות ההקפדה על ההכנה.', extra: PREP }),
  'not-sweet': () => ({ why: 'הטעם חסר מתיקות, בלי תלונה אחרת. זה סימן חלש, ולכן גם ההמלצה זהירה.' }),
  sour: () => ({ why: 'חמוץ: הקפה לא מוצה מספיק.' }),
  bitter: () => ({ why: 'מר או יבש: הקפה מוצה יותר מדי.' }),
  thin: () => ({ why: 'הטעם מאוזן אבל דליל. פחות נוזל בכוס יחזק אותו בלי לגעת בטעם.' }),
  strong: () => ({ why: 'הטעם מאוזן אבל חזק מדי. מעט יותר נוזל בכוס ירכך אותו בלי לגעת בטעם.' }),
  balanced: () => ({ why: 'הזמן בטווח והטעם מאוזן. אין סיבה לשנות.' }),
  'measure-stop-first': (s) => ({
    why: `הטעם: ${complaint(s)}. כדי להמשיך צריך לדעת איפה השוט נעצר.`, extra: 'רשום את המשקל ברגע העצירה.',
  }),
  'stop-missed': (s, d) => ({
    why: `השוט נעצר ב-${g(measuredStop(s) ?? 0)} גרם, והעצירה לפולים האלה היא ${g(d.next.stop)}.`,
  }),
  'stop-declined': (s) => ({ why: `הטעם: ${complaint(s)}. בחרת להשאיר את העצירה בשקית הזו כמו שהיא.` }),
  'nothing-left': (s) => ({
    why: `הטעם: ${complaint(s)}. טחינה, טמפרטורה ועצירה כבר נוסו מההגדרות האלה, או שאין להן לאן לזוז.`,
    extra: 'ייתכן שזה האופי של הפולים.',
  }),
};

// הזמן הצפוי על הטיימר אחרי מהלך טחינה, רק כשתגובת המטחנה נלמדה
function expected(d: Decision, grinder: Grinder): string {
  const { comparable, target, grinder: learned } = d.basis;
  const cup = `בכוס בערך ${g(d.next.expectedFinal)} גרם${d.next.finalEstimated ? ' (הערכה)' : ''}`;
  if (d.change.kind === 'grind' && learned && comparable.status === 'ok') {
    const steps = (d.change.from - d.change.to) / (grinder.scaleStep || 1);
    const at28 = comparable.sec + steps * learned.secPerStep;
    const timer = FIRST_DROPS_SEC + (at28 - FIRST_DROPS_SEC) * (target.stop / target.refStop);
    return `צפוי: בערך ${sec(timer)} שניות, ${cup}.`;
  }
  return `המטרה: ${rangeText(target)} שניות עד ${g(target.stop)} גרם, ${cup}.`;
}

export function basisLines(d: Decision): string[] {
  const m = d.basis.metrics;
  const { comparable, target } = d.basis;
  const lines = [
    [`${g(m.dose)} גרם נכנס`, m.stop === null ? 'העצירה לא נמדדה' : `עצירה ב-${g(m.stop)}`,
      `${g(m.final)} בכוס`, `${sec(m.time)} שניות`].join(' · '),
    [m.ratio === null ? '' : `יחס 1:${m.ratio.toFixed(1)}`,
      m.drip === null ? '' : `טפטוף ${g(m.drip)} גרם`,
      m.flow === null ? '' : `זרימה ${m.flow.toFixed(2)} גרם לשנייה`].filter(Boolean).join(' · '),
  ];
  if (comparable.status === 'ok' && Math.abs(comparable.sec - m.time) >= 0.5) {
    lines.push(`שווה ערך ל-${sec(comparable.sec)} שניות עד ${g(target.refStop)} גרם`);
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
  const basis = basisLines(d);
  return {
    engineVersion: d.engineVersion,
    tone: c.kind === 'keep' ? 'good' : c.kind === 'repeat' || c.kind === 'offer-stop' ? 'info' : 'warn',
    lastShotSummary: basis[0],
    diagnosis: why,
    changeKind: KIND[c.kind],
    changeLabel: changeLabel(c),
    instruction: [changeText(c, d), extra].filter(Boolean).join(' '),
    targets: {
      doseGrams: d.next.dose,
      yieldGrams: d.next.expectedFinal,
      stopGrams: d.next.stop,
      grindSetting: d.next.grind,
      machineTemp: d.next.temp,
    },
    expectedResult: expected(d, grinder),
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

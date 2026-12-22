import type {
  AiAdvice, Bag, Bean, DialInSession, Grinder, Shot, ShotRecommendation, UserProfile,
} from '../domain/types';
import { beanNotes } from './beanNotes';
import { newestFirst } from './coffee/consistency';
import { decide, type DecideInput, type Decision } from './coffee/decide';
import { dialInState, sessionRecipe } from './coffee/dialIn';
import { explain, goodTimeOutside, rangeText, TEMP } from './coffee/explain';
import { sameNumbering } from './coffee/grinderResponse';
import { round1, round2 } from './coffee/measurements';
import { startRecipe, type StartRecipe, type StartSource } from './coffee/start';
import { timerRange, type Target } from './coffee/target';
import { analyzable } from './shotFilter';

// ============================================================
// "ההמלצה לשוט הבא" — מקור אחד לכל המסכים
// ============================================================
// מסך הבית, שלב ההכנה, השמירה והשוט האחרון ביומן שואלים את אותה שאלה, ולכן
// כולם קוראים לכאן. ההמלצה מחושבת תמיד מהיומן כמו שהוא עכשיו: מה שנשמר עם
// השוט הוא תיעוד של מה שנאמר, לא מקור.

export interface NextShot {
  recommendation: ShotRecommendation;
  advice: AiAdvice | null; // null = אין עדיין שוט לשפוט בשקית הזו
  judged: Shot | null; // השוט שההמלצה נשענת עליו
  start: StartSource | null; // מאיפה נלקחה נקודת הפתיחה כשאין שוט לשפוט
  session: DialInSession | null;
  sessionShots: Shot[]; // מהישן לחדש
}

// המשפט על נקודת הפתיחה. beanSeen: יש ביומן שוט כלשהו של הפולים האלה
function startText(start: StartRecipe, beanSeen: boolean): string {
  if (start.moved === 'choke') {
    return 'המכונה כבר נחנקה בפולים האלה, ולכן מתחילים מעט גס מהדרגה שנחנקה.';
  }
  if (start.moved === 'scale') {
    return 'הדרגה מהשוטים הקודמים מחוץ לסקאלה של המטחנה, ולכן מתחילים מהקצה שלה.';
  }
  if (start.source === 'recipe') {
    return 'פולים מוכרים: מתחילים מהטחינה ומהטמפרטורה של המתכון המאושר שלהם.';
  }
  if (start.source === 'bean') {
    return start.knownGood
      ? 'פולים מוכרים: מתחילים מהטחינה של השוט הטוב האחרון שלהם על המטחנה הזו.'
      : 'פולים מוכרים: מתחילים מהטחינה האחרונה שלהם על המטחנה הזו.';
  }
  if (start.source === 'grinder') {
    return beanSeen
      ? 'אין עדיין שוט תקין של הפולים האלה על המטחנה הזו: מתחילים מהדרגה של השוט התקין האחרון עליה, והזמן של השוט הראשון יכוון.'
      : 'פולים חדשים: מתחילים מהדרגה של השוט התקין האחרון על המטחנה, והזמן של השוט הראשון יכוון.';
  }
  return 'אין על המטחנה הזו שוט שאפשר להתחיל ממנו. התחל מאמצע הסקאלה, והזמן של השוט הראשון יכוון.';
}

function range(t: Target): Pick<ShotRecommendation, 'brewTimeSecMin' | 'brewTimeSecMax'> {
  const r = timerRange(t);
  return { brewTimeSecMin: Math.round(r.min), brewTimeSecMax: Math.round(r.max) };
}

// הטווח נמתח לזמן של שוט טוב שיצא ממנו, כדי שהטיימר לא יסתור את "אל תשנה דבר"
function rangeAfter(
  decision: Decision, judged: Shot,
): Pick<ShotRecommendation, 'brewTimeSecMin' | 'brewTimeSecMax' | 'widenedBy'> {
  const usual = range(decision.basis.target);
  const odd = goodTimeOutside(decision, judged);
  if (odd === null) return usual;
  const { brewTimeSecMin: min, brewTimeSecMax: max } = usual;
  return {
    brewTimeSecMin: Math.min(min, Math.round(odd)),
    brewTimeSecMax: Math.max(max, Math.round(odd)),
    widenedBy: { shotId: judged.id, min, max },
  };
}

export function nextShotRecommendation(p: {
  user: UserProfile;
  bean: Bean;
  bag: Bag;
  bags: Bag[];
  shots: Shot[];
  grinders: Grinder[];
  sessions: DialInSession[];
  grinderId?: string;
  leadReason?: string | null; // שורת הסבר בראש הנימוקים ("עברת לשקית חדשה")
}): NextShot {
  const { user, bean, bag, bags, grinders } = p;
  const shots = [...p.shots].sort(newestFirst);
  const defaultGrinder = grinders.find((x) => x.isDefault) ?? grinders[0];
  const grinder = grinders.find((x) => x.id === (p.grinderId ?? shots[0]?.grinderId))
    ?? defaultGrinder;

  const session = p.sessions.find((s) => s.status === 'active' && s.bagId === bag.id) ?? null;
  const sessionShots = session
    ? shots.filter((s) => s.dialInSessionId === session.id).reverse()
    : [];

  const lead = p.leadReason ? [p.leadReason] : [];
  const notes = beanNotes(bean, bag, shots);
  const basedOnShots = analyzable(shots).filter((s) => s.beanId === bean.id).length;

  // שוט שהוצא מהחישוב לא נשפט: ממשיכים מהאחרון שכן מייצג את השקית
  const judged = grinder
    ? shots.find((s) => s.bagId === bag.id && s.grinderId === grinder.id && !s.excluded
      && sameNumbering(grinder, s.createdAt)) ?? null
    : null;

  if (!judged || !grinder) {
    const start = startRecipe({ user, bean, shots, grinder });
    return {
      recommendation: {
        doseGrams: start.dose,
        yieldGrams: start.expectedFinal,
        stopAtGrams: start.stop,
        ...range(start.target),
        ratio: start.dose > 0 ? round1(start.expectedFinal / start.dose) : 0,
        grindSetting: start.grind,
        machineTemp: start.temp,
        confidence: start.source === 'recipe' ? 'medium' : start.source === 'bean' ? 'low' : 'rules',
        basedOnShots,
        reasons: [
          ...lead, startText(start, shots.some((s) => s.beanId === bean.id)),
          `עצור ב-${start.stop} גרם. המטרה: ${rangeText(start.target)} שניות.`,
        ],
        beanNotes: notes,
      },
      advice: null, judged: null, start: start.source, session, sessionShots,
    };
  }

  const decision = decide({ shot: judged, shots, user, bean, bag, bags, grinder });
  const recipe = session ? sessionRecipe({ shot: judged, sessionShots, user, bean, grinder }) : null;
  const dialIn = session ? dialInState({ decision, recipe, session, sessionShots }) : null;
  const explained = explain({ decision, shot: judged, grinder, dialIn });
  // כשהמטחנה כבר לא עומדת איפה שהשוט הנשפט השאיר אותה, אומרים על מה נשענים
  const latest = shots.find((s) => s.grinderId === grinder.id && sameNumbering(grinder, s.createdAt));
  const grindMoved = !!latest && latest.grindSetting !== judged.grindSetting;
  const movedSince = grindMoved || (!!latest && latest.machineTemp !== judged.machineTemp);
  const { next, change } = decision;
  // "אותן הגדרות" הן של השוט הנשפט, והחוגה כבר לא שם
  const turnBack = !!latest && (change.kind === 'keep' || change.kind === 'repeat')
    && next.grind !== latest.grindSetting;
  const advice = movedSince
    ? {
      ...explained,
      diagnosis: `ההמלצה נשענת על השוט מ-${new Date(judged.createdAt).toLocaleDateString('he-IL')}`
        + (grindMoved ? ` בטחינה ${round2(judged.grindSetting)}` : `, בטמפרטורה ${TEMP[judged.machineTemp]}`)
        + `, ולא על השוט האחרון במטחנה. ${explained.diagnosis}`,
      instruction: `${turnBack ? `כוון את המטחנה בחזרה ל-${round2(next.grind)}. ` : ''}${explained.instruction}`,
    }
    : explained;
  return {
    recommendation: {
      doseGrams: next.dose,
      yieldGrams: next.expectedFinal,
      stopAtGrams: next.stop,
      ...rangeAfter(decision, judged),
      ratio: next.dose > 0 ? round1(next.expectedFinal / next.dose) : 0,
      grindSetting: next.grind,
      machineTemp: next.temp,
      confidence: decision.confidence.level,
      basedOnShots,
      reasons: [...lead, `${advice.diagnosis} ${advice.instruction}`, ...(advice.basis ?? []), ...advice.confidenceReasons],
      beanNotes: notes,
    },
    advice, judged, start: null, session, sessionShots,
  };
}

// מה המנוע אומר על שוט ישן שנשמר בלי המלצה: השוטים הם אלה של אותו רגע,
// וההגדרות והעצירה שאושרה הן של היום
export function adviceForShot(p: DecideInput): AiAdvice {
  return explain({ decision: decide(p), shot: p.shot, grinder: p.grinder, dialIn: null });
}

// חזרה על הגדרות של שוט קיים (שוט מהיר, מתכון שמור). העצירה והטווח נשארים
// הרגילים: זמן של שוט אחד אינו יעד. טווח שנמתח שייך רק לשוט שמתח אותו
export function repeatShot(shot: Shot, base: ShotRecommendation, reason: string): ShotRecommendation {
  const { widenedBy } = base;
  return {
    ...base,
    ...(widenedBy && widenedBy.shotId !== shot.id
      ? { brewTimeSecMin: widenedBy.min, brewTimeSecMax: widenedBy.max, widenedBy: undefined } : {}),
    doseGrams: shot.doseGrams,
    ratio: shot.doseGrams > 0 ? round1(base.yieldGrams / shot.doseGrams) : base.ratio,
    grindSetting: shot.grindSetting,
    machineTemp: shot.machineTemp,
    reasons: [reason],
  };
}

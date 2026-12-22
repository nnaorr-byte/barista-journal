import type { AiAdvice, Grinder, Shot } from '../domain/types';
import { STOP_TOLERANCE } from './coffee/consistency';
import { sameNumbering } from './coffee/grinderResponse';
import { basketKey, measuredStop } from './coffee/measurements';
import { analyzable, isAnalyzable } from './shotFilter';

// ---- תקפות המלצה שנשמרה מול הסקאלה הנוכחית של המטחנה ----
// יעדי הטחינה מוצמדים לגבולות הסקאלה. אם הסקאלה הוגדרה לא נכון ותוקנה
// אחר כך, המספרים שנשמרו בינתיים לא תקפים. המלצה בלי חותם נשמרה לפני
// שהחותם נוסף, ולכן גם היא אינה תקפה.
export function isAdviceCurrent(advice: AiAdvice, grinder?: Grinder): boolean {
  if (!advice.grinderScale) return false;
  if (!grinder) return true; // אין מול מה להשוות — לא מכריזים על שגיאה
  const s = advice.grinderScale;
  return s.min === grinder.scaleMin && s.max === grinder.scaleMax && s.step === grinder.scaleStep;
}

// ===== ביקורת המלצות: המנוע בודק את עצמו =====
// כל שוט נושא את ההמלצה שניתנה עליו (aiAdvice). השוט הבא באותם
// פולים+מטחנה מגלה אם ההמלצה יושמה — ואם היא עבדה.

export interface AdviceOutcome {
  shotId: string; // השוט שעליו ניתנה ההמלצה
  nextShotId: string; // השוט שבו נבחנה
  engineVersion: number | null; // null = המנוע הישן
  changeKind: AiAdvice['changeKind'];
  changeLabel: string;
  followed: boolean; // הפרמטרים של השוט הבא תואמים את היעדים
  improved: boolean; // הדירוג עלה (או נשמר, כשההמלצה הייתה "ללא שינוי")
  ratingFrom: number;
  ratingTo: number;
}

// prep ו-recipe של המנוע הישן ו-repeat של החדש לא מבקשים שינוי שאפשר לבדוק
const MEASURABLE: AiAdvice['changeKind'][] = ['none', 'grind', 'yield', 'dose', 'temp', 'stop', 'back'];
// המלצות שהיעד שלהן הוא מספר על חוגת המטחנה
const ON_THE_DIAL: AiAdvice['changeKind'][] = ['none', 'grind', 'back'];
const DOSE_TOLERANCE = 0.3;
const GRIND_TOLERANCE = 0.05;
const EPS = 1e-6;

// המלצות שנשמרו לפני המנוע החדש נשפטות בסובלנות שהייתה להן
function followedOldAdvice(advice: AiAdvice, next: Shot): boolean {
  const t = advice.targets;
  switch (advice.changeKind) {
    case 'grind':
      return Math.abs(next.grindSetting - t.grindSetting) <= 0.26;
    case 'yield':
      return Math.abs(next.yieldGrams - t.yieldGrams) <= 2;
    case 'dose':
      return Math.abs(next.doseGrams - t.doseGrams) <= DOSE_TOLERANCE;
    case 'temp':
      return t.machineTemp != null && next.machineTemp === t.machineTemp;
    case 'none':
      return (
        Math.abs(next.grindSetting - t.grindSetting) <= 0.01 &&
        Math.abs(next.doseGrams - t.doseGrams) <= 0.5 &&
        Math.abs(next.yieldGrams - t.yieldGrams) <= 2.5
      );
    default:
      return false;
  }
}

// האם השוט הבא יישם את יעדי ההמלצה. null = אין איך לדעת
export function isAdviceFollowed(advice: AiAdvice, shot: Shot, next: Shot): boolean | null {
  // ההמלצה ניתנה על מספרים שכבר אינם אלה של השוט
  if (advice.editedAfter) return null;
  if (!advice.engineVersion) return followedOldAdvice(advice, next);
  const t = advice.targets;
  // מהלך של עשירית לא נחשב מיושם כשלא זזו: הסובלנות היא שליש מהמהלך
  const grindTolerance = Math.max(GRIND_TOLERANCE, Math.abs(t.grindSetting - shot.grindSetting) / 3);
  const grind = Math.abs(next.grindSetting - t.grindSetting) <= grindTolerance + EPS;
  const temp = next.machineTemp === t.machineTemp;
  const stopped = measuredStop(next);
  // הצעת עצירה לא נכנסת ליעדים עד שהיא מאושרת, ולכן נשפטת מול ההצעה עצמה
  const stopTarget = advice.stopOffer?.to ?? t.stopGrams;
  // הצעה קטנה לא נחשבת מיושמת כשהעצירה כמעט לא זזה: שליש מהמהלך, כמו בטחינה
  const offer = advice.stopOffer;
  const stopTolerance = offer
    ? Math.min(STOP_TOLERANCE, Math.abs(offer.to - offer.from) / 3) : STOP_TOLERANCE;
  const stop = stopped === null || stopTarget == null
    ? null : Math.abs(stopped - stopTarget) <= stopTolerance + EPS;
  switch (advice.changeKind) {
    case 'grind': return grind;
    case 'temp': return temp;
    case 'back': return grind && temp;
    case 'stop': return stop;
    case 'none':
      if (!grind || !temp || Math.abs(next.doseGrams - t.doseGrams) > DOSE_TOLERANCE + EPS) return false;
      return stop;
    default: return null;
  }
}

function judge(shot: Shot, advice: AiAdvice, next: Shot, grinder?: Grinder): AdviceOutcome | null {
  if (!MEASURABLE.includes(advice.changeKind) || !shot.rating || !next.rating) return null;
  // בשקית או בסלסלה אחרת הדירוג משתנה גם בלי קשר להמלצה
  if (shot.bagId !== next.bagId || basketKey(shot.basketType) !== basketKey(next.basketType)) return null;
  // אחרי שינוי בסקאלה או במספור החוגה, מספר הטחינה שהומלץ כבר לא אומר דבר
  if (ON_THE_DIAL.includes(advice.changeKind)
    && (!isAdviceCurrent(advice, grinder)
      || (grinder && !sameNumbering(grinder, shot.createdAt, next.createdAt)))) return null;
  const followed = isAdviceFollowed(advice, shot, next);
  if (followed === null) return null;
  return {
    shotId: shot.id,
    nextShotId: next.id,
    engineVersion: advice.engineVersion ?? null,
    changeKind: advice.changeKind,
    changeLabel: advice.changeLabel,
    followed,
    // "שמור על המתכון" מצליחה אם הרמה נשמרה
    improved: advice.changeKind === 'none' ? next.rating >= shot.rating : next.rating > shot.rating,
    ratingFrom: shot.rating,
    ratingTo: next.rating,
  };
}

// ביקורת על היסטוריה אחת (אותם פולים+מטחנה), מהישן לחדש. שוט פסול או חנוק
// לא שופט המלצה ולא נשפט בעצמו: שורה אחת כזו הופכת המלצה טובה ל"נכשלה"
export function auditAdviceHistory(rawHistory: Shot[], grinder?: Grinder): AdviceOutcome[] {
  const history = analyzable(rawHistory);
  return history.slice(0, -1).flatMap((s, i) => {
    const outcome = s.aiAdvice && judge(s, s.aiAdvice, history[i + 1], grinder);
    return outcome ? [outcome] : [];
  });
}

// כל ההמלצות שנשמרו, לפי פולים+מטחנה
export function auditAllAdvice(shots: Shot[], grinders: Grinder[]): AdviceOutcome[] {
  const byId = new Map(grinders.map((g) => [g.id, g]));
  const groups = new Map<string, Shot[]>();
  for (const s of [...shots].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    const k = `${s.beanId}|${s.grinderId}`;
    groups.set(k, [...(groups.get(k) ?? []), s]);
  }
  return [...groups.values()].flatMap((g) => auditAdviceHistory(g, byId.get(g[0].grinderId)));
}

export interface AuditSummary {
  followed: number; // שינויים שיושמו
  improved: number; // מתוכם, כמה העלו את הדירוג
  notFollowed: number;
  kept: number; // "שמור על המתכון" שנשמר
}

// רק שינוי ממשי מעיד על איכות ההמלצות. "אל תשנה דבר" קל לקיים, ולכן נספר בנפרד
export function summarizeAudit(outcomes: AdviceOutcome[]): AuditSummary {
  const changes = outcomes.filter((o) => o.changeKind !== 'none');
  const followed = changes.filter((o) => o.followed);
  return {
    followed: followed.length,
    improved: followed.filter((o) => o.improved).length,
    notFollowed: changes.length - followed.length,
    kept: outcomes.filter((o) => o.changeKind === 'none' && o.followed).length,
  };
}

// התוצאה עבור שוט בודד ביומן: מה קרה להמלצה שניתנה עליו
export function adviceOutcomeForShot(shot: Shot, allShots: Shot[], grinder?: Grinder): AdviceOutcome | null {
  if (!shot.aiAdvice || !isAnalyzable(shot)) return null;
  const next = analyzable(allShots)
    .filter((s) => s.beanId === shot.beanId && s.grinderId === shot.grinderId && s.createdAt > shot.createdAt)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];
  return next ? judge(shot, shot.aiAdvice, next, grinder) : null;
}

import type {
  AiAdvice, FlowSeen, MachineTempSetting, QualityLevel, RoastLevel, Shot, ShotRecommendation, Strength, TasteTag,
} from '../domain/types';
import { STOP_TOLERANCE } from '../services/coffee/consistency';
import { measuredStop } from '../services/coffee/measurements';

export const TASTE_LABELS: Record<TasteTag, string> = {
  sour: 'חמוץ',
  bitter: 'מר',
  balanced: 'מאוזן',
  sweet: 'מתוק',
  dry: 'יבש',
  watery: 'מימי',
  flat: 'חסר מתיקות',
  other: 'אחר',
};

export const STRENGTH_LABELS: Record<Strength, string> = {
  thin: 'דליל',
  right: 'בדיוק',
  strong: 'חזק מדי',
};

export const FLOW_LABELS: Record<FlowSeen, string> = {
  even: 'אחידה',
  spurting: 'התיזה',
  'one-sided': 'נטתה לצד אחד',
};

export const VS_PREVIOUS_LABELS: Record<'better' | 'same' | 'worse', string> = {
  better: 'טוב יותר',
  same: 'זהה',
  worse: 'פחות טוב',
};

export const QUALITY_LABELS: Record<QualityLevel, string> = {
  poor: 'חלש',
  ok: 'סביר',
  good: 'טוב',
  excellent: 'מצוין',
};

export const TEMP_LABELS: Record<MachineTempSetting, string> = {
  low: 'נמוכה',
  medium: 'בינונית (Medium)',
  high: 'גבוהה',
};

export const ROAST_LEVELS: { value: RoastLevel; label: string }[] = [
  { value: 'light', label: 'בהירה' },
  { value: 'light-medium', label: 'בהירה-בינונית' },
  { value: 'medium', label: 'בינונית' },
  { value: 'medium-dark', label: 'בינונית-כהה' },
  { value: 'dark', label: 'כהה' },
];

export function roastLabel(level: RoastLevel): string {
  return ROAST_LEVELS.find((r) => r.value === level)?.label ?? level;
}

export function shotsText(n: number): string {
  return n === 1 ? 'שוט אחד' : `${n} שוטים`;
}

// שוטים שנשארו מחוץ לחישוב זמן
export function untimedText(n: number): string {
  return `${shotsText(n)} ${n === 1 ? 'לא נכלל' : 'לא נכללו'} בזמן, כי אין איך להשוות אותו.`;
}

// המנוע החדש נותן שלוש רמות, המלצות ישנות נשמרו עם אחוז
export function confidenceText(a: Pick<AiAdvice, 'confidenceLevel' | 'confidencePct'>): string {
  switch (a.confidenceLevel) {
    case 'high': return 'ביטחון גבוה';
    case 'medium': return 'ביטחון בינוני';
    case 'low': return 'ביטחון נמוך';
    default: return `ביטחון ${a.confidencePct ?? 0}%`;
  }
}

export function recommendationConfidence(r: Pick<ShotRecommendation, 'confidence' | 'basedOnShots'>): string {
  if (r.confidence !== 'rules') {
    // השוט הראשון של הפולים נחנק: יש המלצה, אבל אין שוט לספור
    if (r.basedOnShots === 0) return confidenceText({ confidenceLevel: r.confidence });
    return `${confidenceText({ confidenceLevel: r.confidence })} · ${shotsText(r.basedOnShots)} בפולים האלה`;
  }
  return r.basedOnShots === 0
    ? 'נקודת פתיחה בלבד: אין עדיין שוטים ללמוד מהם בפולים האלה.'
    : 'נקודת פתיחה בלבד: אין שוט תקין של הפולים האלה על המטחנה והמספור הנוכחיים.';
}

export function formatDate(iso: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('he-IL');
}

export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString('he-IL', {
    day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit',
  });
}

export function ratingClass(rating: number): string {
  return rating >= 7 ? 'good' : rating >= 5 ? 'mid' : 'bad';
}

// שורה אחת במסלול הכיול: מה הוזן בשוט, ולאן המוח שלח אחריו.
// ה"לאן" נגזר מהיעדים שנשמרו עם השוט ולא מ-changeLabel — כי המספר עצמו
// ("טחינה 18") הוא מה שמעניין במבט לאחור, לא שם הפעולה.
export function dialInStepLine(shot: Shot): { input: string; next: string } {
  const taste = shot.tasteTags.map((t) => TASTE_LABELS[t]).filter(Boolean).join(', ');
  const input =
    `${shot.brewTimeSec || '—'}ש · טחינה ${shot.grindSetting} · ${shot.yieldGrams}ג · ` +
    `${taste || 'לא תויג'} ${shot.rating}/10`;

  const t = shot.aiAdvice?.targets;
  if (!t) return { input, next: '—' };
  // היעדים נאמרו על המספרים שלפני העריכה, וההפרש מולם כבר לא אומר מה הומלץ
  if (shot.aiAdvice?.editedAfter) return { input, next: 'השוט נערך אחרי ההמלצה' };
  const moves: string[] = [];
  if (Math.abs(t.grindSetting - shot.grindSetting) >= 0.01) moves.push(`טחינה ${t.grindSetting}`);
  // המנוע הישן כיוון לפי המשקל הסופי, החדש לפי נקודת העצירה
  if (t.stopGrams == null) {
    if (Math.abs(t.yieldGrams - shot.yieldGrams) >= 0.5) moves.push(`Yield ${t.yieldGrams}`);
  } else {
    const stop = measuredStop(shot);
    if (stop !== null && Math.abs(t.stopGrams - stop) > STOP_TOLERANCE) moves.push(`עצירה ${t.stopGrams}`);
    if (t.machineTemp && t.machineTemp !== shot.machineTemp) moves.push(`טמפרטורה ${TEMP_LABELS[t.machineTemp]}`);
  }
  if (Math.abs(t.doseGrams - shot.doseGrams) >= 0.1) moves.push(`מנה ${t.doseGrams}`);
  if (shot.aiAdvice?.stopOffer) moves.push(`הצעה: עצירה ${shot.aiAdvice.stopOffer.to}`);
  if (moves.length === 0) {
    const kind = shot.aiAdvice?.changeKind;
    return { input, next: kind === 'prep' ? 'הכנה' : kind === 'repeat' ? 'חזרה' : 'ללא שינוי' };
  }
  return { input, next: moves.join(' · ') };
}

// תצוגת משקלים אחידה: "16←36 גרם" + ציון העצירה בפועל אם תועדה
export function shotWeights(s: {
  doseGrams: number;
  yieldGrams: number;
  yieldStopGrams?: number | null;
}): string {
  const stop = s.yieldStopGrams ? ` (עצירה ב-${s.yieldStopGrams})` : '';
  return `${s.doseGrams}←${s.yieldGrams} גרם${stop}`;
}

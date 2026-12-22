import type { Bean, DialInPhase, DialInSession, DialInState, Grinder, Shot, UserProfile } from '../../domain/types';
import { isAnalyzable } from '../shotFilter';
import { confirmedRecipe, newestFirst, type ConfirmedRecipe } from './consistency';
import { sameSetup } from './context';
import type { Decision, Reason } from './decide';
import { beanStop, targetFor } from './target';

// שלבי הכיול: זרימה, טעם, אישור. נגזרים מההחלטה של המנוע ולא מחזיקים מצב משלהם

const FLOW_REASONS: Reason[] = [
  'excluded', 'choked', 'uneven-flow', 'uneven-flow-twice', 'dose-off',
  'stop-far-off', 'too-fast', 'too-slow', 'grind-limit',
];

const STAGE: Record<Exclude<DialInPhase, 'sweet-spot'>, { step: 1 | 2 | 3; label: string }> = {
  window: { step: 1, label: 'שלב 1 מתוך 3 — זרימה: טוחנים עד שהזמן בטווח' },
  taste: { step: 2, label: 'שלב 2 מתוך 3 — טעם: הזמן בטווח, מכוונים לפי הטעם' },
  confirm: { step: 3, label: 'שלב 3 מתוך 3 — אישור: שני שוטים טובים באותן הגדרות' },
};

// התווית לא מבטיחה מה שלא נמדד: בלי זמן להשוות אין "בטווח", ובלי משקל עצירה אין מתכון
function stageLabel(phase: Exclude<DialInPhase, 'sweet-spot'>, decision: Decision, ready: boolean): string {
  const { comparable, metrics } = decision.basis;
  // בסלסלה מלחיצה הזמן נמדד, אבל לא מעיד על הזרימה
  const pressurized = decision.confidence.reason === 'pressurized-basket';
  if (phase === 'taste' && (pressurized || comparable.status !== 'ok')) return 'שלב 2 מתוך 3 — טעם: מכוונים לפי הטעם';
  if (phase === 'confirm' && !ready && metrics.stop === null) {
    return 'שלב 3 מתוך 3 — אישור: שני שוטים טובים באותן הגדרות, עם משקל עצירה';
  }
  return STAGE[phase].label;
}

// מתכון מאושר מתוך שוטי הכיול בלבד. מתכון משקית קודמת לא סוגר כיול של שקית חדשה
export function sessionRecipe(p: {
  shot: Shot; sessionShots: Shot[]; user: UserProfile; bean: Bean; grinder: Grinder;
}): ConfirmedRecipe | null {
  const { shot, sessionShots, user, bean, grinder } = p;
  return confirmedRecipe(
    sessionShots.filter((s) => sameSetup(s, shot, grinder)),
    beanStop(user, bean), targetFor(user, bean, null).refStop,
  );
}

export function dialInState(p: {
  decision: Decision; recipe: ConfirmedRecipe | null; session: DialInSession; sessionShots: Shot[];
}): DialInState {
  const { decision, recipe, session, sessionShots } = p;
  const phase = recipe || decision.reason === 'good' ? 'confirm'
    : FLOW_REASONS.includes(decision.reason) ? 'window' : 'taste';
  return {
    kind: session.kind ?? 'full',
    phase,
    phaseStep: STAGE[phase].step,
    phaseLabel: stageLabel(phase, decision, recipe !== null),
    shotIndex: sessionShots.length,
    readyToConfirm: recipe !== null,
    lockedDoseGrams: decision.next.dose,
  };
}

// השוט שיישמר כמתכון: החדש במתכון המאושר, ובלעדיו הטוב ביותר בסשן
export function shotToKeep(sessionShots: Shot[], recipe: ConfirmedRecipe | null): Shot | null {
  const newest = sessionShots.filter(isAnalyzable).sort(newestFirst);
  if (recipe) return newest.find((s) => recipe.shotIds.includes(s.id)) ?? null;
  return newest.reduce<Shot | null>((best, s) => (!best || s.rating > best.rating ? s : best), null);
}

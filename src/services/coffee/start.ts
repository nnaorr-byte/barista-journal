import type { Bean, Grinder, MachineTempSetting, Shot, UserProfile } from '../../domain/types';
import { isAnalyzable } from '../shotFilter';
import { confirmedRecipe, newestFirst } from './consistency';
import { sameSetup } from './context';
import { sameNumbering } from './grinderResponse';
import { grindDial } from './grindMove';
import { DEFAULT_DRIP_GRAMS, round1, round2, typicalDrip } from './measurements';
import { beanStop, targetFor, type Target } from './target';
import { isGoodShot } from './taste';

// נקודת הפתיחה לשקית שעוד אין בה שוט לשפוט

export type StartSource =
  | 'recipe' // מתכון מאושר של אותם פולים
  | 'bean' // הפולים מוכרים, בלי מתכון מאושר
  | 'grinder' // פולים חדשים: הדרגה שהמטחנה עומדת עליה
  | 'none';

export interface StartRecipe {
  source: StartSource;
  dose: number;
  stop: number;
  expectedFinal: number;
  finalEstimated: boolean;
  grind: number | null;
  moved: 'choke' | 'scale' | null; // למה דרגת הפתיחה שונה מהדרגה הרצויה
  knownGood: boolean; // הדרגה מגיעה משוט טוב
  temp: MachineTempSetting;
  target: Target;
}

// גם הפתיחה לא נוחתת בקיר החניקה של הפולים או מחוץ לסקאלה
function withinDial(grind: number, grinder: Grinder, onDial: Shot[], ofBeanRaw: Shot[]): number {
  const dial = grindDial(grinder, onDial, ofBeanRaw);
  return round2(Math.min(Math.max(grind, dial.min), dial.max));
}

export function startRecipe(p: {
  user: UserProfile; bean: Bean; shots: Shot[]; grinder: Grinder | undefined;
}): StartRecipe {
  const { user, bean, grinder } = p;
  const refStop = targetFor(user, bean, null).refStop;
  const newest = [...p.shots].sort(newestFirst);
  // מספרים ממטחנה אחרת או מלפני החלפת המספור לא אומרים כלום על החוגה של היום
  const sameDial = grinder
    ? newest.filter((s) => s.grinderId === grinder.id && sameNumbering(grinder, s.createdAt))
    : [];
  const onDial = sameDial.filter(isAnalyzable);
  const ofBeanRaw = sameDial.filter((s) => s.beanId === bean.id);
  const ofBean = onDial.filter((s) => s.beanId === bean.id);
  const last = ofBean[0];
  const recipe = grinder && last
    ? confirmedRecipe(ofBean.filter((s) => sameSetup(s, last, grinder)), beanStop(user, bean), refStop)
    : null;
  const known = ofBean.find(isGoodShot) ?? last;
  const base = last ?? onDial[0] ?? newest.find(isAnalyzable);
  const drip = base
    ? typicalDrip(newest, base.machineId, base.basketType)
    : { grams: DEFAULT_DRIP_GRAMS, estimated: true };
  const target = targetFor(user, bean, recipe);
  const wanted = recipe?.grind ?? known?.grindSetting ?? onDial[0]?.grindSetting ?? null;
  const grind = grinder && wanted !== null ? withinDial(wanted, grinder, onDial, ofBeanRaw) : wanted;
  // הדרגה הועלתה בגלל קיר החניקה, או נחתכה בקצה הסקאלה
  let moved: StartRecipe['moved'] = null;
  if (grinder && grind !== null && wanted !== null && grind !== round2(wanted)) {
    const wall = grindDial(grinder, onDial, ofBeanRaw).min > grinder.scaleMin;
    moved = grind > wanted && wall ? 'choke' : 'scale';
  }
  return {
    source: recipe ? 'recipe' : known ? 'bean' : onDial[0] ? 'grinder' : 'none',
    dose: round1(recipe?.dose ?? user.defaultDoseGrams),
    stop: target.stop,
    expectedFinal: round1(target.stop + drip.grams),
    finalEstimated: drip.estimated,
    grind,
    moved,
    knownGood: !!known && isGoodShot(known),
    temp: recipe?.temp ?? known?.machineTemp ?? 'medium',
    target,
  };
}

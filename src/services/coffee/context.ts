import type { Bean, Grinder, Shot, UserProfile } from '../../domain/types';
import { confirmedRecipe, type ConfirmedRecipe } from './consistency';
import { sameNumbering } from './grinderResponse';
import { basketKey, comparableTime, isPressurized, type ComparableTime } from './measurements';
import { beanStop, targetFor, type Target } from './target';

// אותם פולים, מטחנה, מכונה וסלסלה, ובאותו מספור של החוגה
export function sameSetup(a: Shot, b: Shot, grinder: Grinder): boolean {
  return a.beanId === b.beanId
    && a.grinderId === b.grinderId
    && a.machineId === b.machineId
    && basketKey(a.basketType) === basketKey(b.basketType)
    && sameNumbering(grinder, a.createdAt, b.createdAt);
}

export interface TargetAt {
  recipe: ConfirmedRecipe | null;
  target: Target;
  comparable: ComparableTime;
}

// היעד לשוט הזה. הטווח נקבע משוטים קודמים בלבד: שוט לא משפיע על הטווח של עצמו.
// העצירה הקבועה והעצירה שאושרה לפולים הן של היום, גם בשוט ישן
export function targetAt(
  shot: Shot, shots: Shot[], user: UserProfile, bean: Bean, grinder: Grinder,
): TargetAt {
  const refStop = targetFor(user, bean, null).refStop;
  const before = shots.filter((s) => s.id !== shot.id && s.createdAt < shot.createdAt
    && sameSetup(s, shot, grinder));
  const recipe = confirmedRecipe(before, beanStop(user, bean), refStop);
  return { recipe, target: targetFor(user, bean, recipe), comparable: comparableTime(shot, refStop) };
}

export type InRange = (shot: Shot) => boolean | null;

// האם הזרימה של השוט הייתה בטווח, באותם גבולות שהמנוע שופט לפיהם.
// null = אין איך לדעת: העצירה לא נמדדה, הסלסלה מלחיצה, או שהרשומות חסרות
export function makeInRange(
  user: UserProfile | undefined, beans: Bean[], grinders: Grinder[], shots: Shot[],
): InRange {
  const beanMap = new Map(beans.map((b) => [b.id, b]));
  const grinderMap = new Map(grinders.map((g) => [g.id, g]));
  return (shot) => {
    const bean = beanMap.get(shot.beanId);
    const grinder = grinderMap.get(shot.grinderId);
    if (!user || !bean || !grinder || isPressurized(shot.basketType)) return null;
    const { target, comparable } = targetAt(shot, shots, user, bean, grinder);
    if (comparable.status === 'too-fast') return false;
    if (comparable.status !== 'ok') return null;
    return comparable.sec >= target.flowMinSec - 1e-6 && comparable.sec <= target.flowMaxSec + 1e-6;
  };
}

import type { Bean, RoastLevel, UserProfile } from '../../domain/types';
import type { ConfirmedRecipe } from './consistency';
import { FIRST_DROPS_SEC } from './measurements';

export const DEFAULT_STOP_GRAMS = 28;
export const DEFAULT_TIME_MIN_SEC = 27;
export const DEFAULT_TIME_MAX_SEC = 32;
const TOLERANCE_SEC = 2; // שוטים זהים נבדלים בכמה שניות מעצמם
const RECIPE_HALF_RANGE_SEC = 3;

// מיקום היעד בתוך הטווח (0 = הקצה המהיר). ב-27–32: 31, 29.5, 28
const AIM_POSITION: Record<RoastLevel, number> = {
  light: 0.8,
  'light-medium': 0.8,
  medium: 0.5,
  'medium-dark': 0.2,
  dark: 0.2,
};

export interface Target {
  refStop: number; // נקודת הייחוס להשוואת זמנים — תמיד ההעדפה הכללית
  stop: number; // איפה לעצור בפולים האלה
  minSec: number; // הטווח למהלכי טעם ול"פעמיים ברצף"
  maxSec: number;
  flowMinSec: number; // מחוץ לגבולות האלה הזרימה עצמה לא בסדר
  flowMaxSec: number;
  aimSec: number;
  source: 'preference' | 'recipe';
}

export function beanStop(user: UserProfile, bean: Bean): number {
  return bean.acceptedStopGrams ?? user.preferredStopGrams ?? DEFAULT_STOP_GRAMS;
}

export function targetFor(
  user: UserProfile, bean: Bean, recipe: ConfirmedRecipe | null,
): Target {
  const prefMin = user.preferredTimeMinSec ?? DEFAULT_TIME_MIN_SEC;
  const prefMax = user.preferredTimeMaxSec ?? DEFAULT_TIME_MAX_SEC;
  // בלי מתכון הטווח הוא ההעדפה. מתכון מאושר רק מרחיב אותו, גם בבדיקת הזרימה
  const own = recipe
    ? { min: recipe.comparableSec - RECIPE_HALF_RANGE_SEC, max: recipe.comparableSec + RECIPE_HALF_RANGE_SEC }
    : { min: prefMin, max: prefMax };
  return {
    refStop: user.preferredStopGrams ?? DEFAULT_STOP_GRAMS,
    stop: beanStop(user, bean),
    minSec: Math.min(own.min, prefMin),
    maxSec: Math.max(own.max, prefMax),
    flowMinSec: Math.min(own.min, prefMin - TOLERANCE_SEC),
    flowMaxSec: Math.max(own.max, prefMax + TOLERANCE_SEC),
    aimSec: recipe?.comparableSec ?? prefMin + (prefMax - prefMin) * AIM_POSITION[bean.roastLevel],
    source: recipe ? 'recipe' : 'preference',
  };
}

// הטווח כפי שייראה על הטיימר כשעוצרים ב-stop ולא בנקודת הייחוס
export function timerRange(t: Target): { min: number; max: number } {
  const raw = (sec: number) => FIRST_DROPS_SEC + (sec - FIRST_DROPS_SEC) * (t.stop / t.refStop);
  return { min: raw(t.minSec), max: raw(t.maxSec) };
}

// בדיקת ההגדרות לפני שמירה. null = תקין
export function targetSettingsError(stop: number | null, min: number | null, max: number | null): string | null {
  if (stop === null || stop < 10 || stop > 60) return 'משקל העצירה צריך להיות בין 10 ל-60 גרם.';
  if (min === null || max === null || min < 10 || max > 60) return 'הזמן צריך להיות בין 10 ל-60 שניות.';
  if (max - min < 2) return 'הזמן המרבי צריך להיות גדול מהמזערי בשתי שניות לפחות.';
  return null;
}

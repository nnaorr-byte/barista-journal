import type { Bean, RoastLevel, UserProfile } from '../../domain/types';
import type { ConfirmedRecipe } from './consistency';
import { FIRST_DROPS_SEC } from './measurements';

export const DEFAULT_STOP_GRAMS = 28;
export const DEFAULT_TIME_MIN_SEC = 27;
export const DEFAULT_TIME_MAX_SEC = 32;
const TOLERANCE_SEC = 2;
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
  minSec: number;
  maxSec: number;
  aimSec: number;
  toleranceSec: number;
  source: 'preference' | 'recipe';
}

export function beanStop(user: UserProfile, bean: Bean): number {
  return bean.acceptedStopGrams ?? user.preferredStopGrams ?? DEFAULT_STOP_GRAMS;
}

export function targetFor(
  user: UserProfile, bean: Bean, recipe: ConfirmedRecipe | null,
): Target {
  const base = {
    refStop: user.preferredStopGrams ?? DEFAULT_STOP_GRAMS,
    stop: beanStop(user, bean),
  };
  const minSec = user.preferredTimeMinSec ?? DEFAULT_TIME_MIN_SEC;
  const maxSec = user.preferredTimeMaxSec ?? DEFAULT_TIME_MAX_SEC;
  if (recipe) {
    return {
      ...base,
      // המתכון מרחיב את הטווח המועדף ולא מחליף אותו
      minSec: Math.min(recipe.comparableSec - RECIPE_HALF_RANGE_SEC, minSec),
      maxSec: Math.max(recipe.comparableSec + RECIPE_HALF_RANGE_SEC, maxSec),
      aimSec: recipe.comparableSec,
      toleranceSec: 0,
      source: 'recipe',
    };
  }
  return {
    ...base,
    minSec,
    maxSec,
    aimSec: minSec + (maxSec - minSec) * AIM_POSITION[bean.roastLevel],
    toleranceSec: TOLERANCE_SEC,
    source: 'preference',
  };
}

// הטווח כפי שייראה על הטיימר כשעוצרים ב-stop ולא בנקודת הייחוס
export function timerRange(t: Target): { min: number; max: number } {
  const raw = (sec: number) => FIRST_DROPS_SEC + (sec - FIRST_DROPS_SEC) * (t.stop / t.refStop);
  return { min: raw(t.minSec), max: raw(t.maxSec) };
}

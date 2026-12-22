import type { Shot, Strength } from '../../domain/types';

// שני צירים: טעם ועוצמה. תגיות ישנות ממופות בקריאה, ושום שוט לא נכתב מחדש.

export type Flavour = 'sour' | 'balanced' | 'bitter' | 'mixed' | 'flat';

export interface Taste {
  flavour: Flavour | null; // null = לא נרשם טעם
  strength: Strength | null;
}

export function readTaste(s: Shot): Taste {
  const has = (t: Shot['tasteTags'][number]) => s.tasteTags.includes(t);
  const sour = has('sour');
  const bitter = has('bitter') || has('dry');
  const flavour: Flavour | null =
    sour && bitter ? 'mixed'
      : sour ? 'sour'
        : bitter ? 'bitter'
          : has('flat') ? 'flat'
            : has('balanced') || has('sweet') ? 'balanced'
              : null;
  const strength = s.strength ?? (has('watery') || s.body === 'poor' ? 'thin' : null);
  return { flavour, strength };
}

export function hasComplaint(s: Shot): boolean {
  const { flavour, strength } = readTaste(s);
  return (flavour !== null && flavour !== 'balanced') || strength === 'thin' || strength === 'strong';
}

export const GOOD_RATING = 8;

export function isGoodShot(s: Shot): boolean {
  return s.rating >= GOOD_RATING && !hasComplaint(s);
}

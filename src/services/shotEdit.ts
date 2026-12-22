import type { AiAdvice, Shot } from '../domain/types';

// ההמלצה נאמרה על המספרים שנשמרו אז. אחרי עריכה של אחד מהם היא מסומנת,
// כדי שהיומן לא ייחס אותה למספרים החדשים ולא ישפוט לפיה
const JUDGED_FIELDS = [
  'doseGrams', 'yieldStopGrams', 'yieldGrams', 'brewTimeSec', 'grindSetting', 'machineTemp',
  'basketType', 'strength', 'flowSeen', 'rating', 'vsPrevious',
] as const;

export function keepAdvice(before: Shot, after: Shot): AiAdvice | null | undefined {
  const advice = before.aiAdvice;
  if (!advice) return advice;
  const tastes = (s: Shot) => [...new Set(s.tasteTags)].sort().join('|');
  const changed = JUDGED_FIELDS.some((f) => (before[f] ?? null) !== (after[f] ?? null))
    || !!before.choked !== !!after.choked
    || !!before.excluded !== !!after.excluded
    || tastes(before) !== tastes(after);
  return changed ? { ...advice, editedAfter: true } : advice;
}

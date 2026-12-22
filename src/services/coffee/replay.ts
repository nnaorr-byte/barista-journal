import type { Bag, Bean, Grinder, Shot, UserProfile } from '../../domain/types';
import { computeAgingSlope, computeRepeatability, roastAgeDays } from '../aging';
import { aiRecommend } from '../aiEngine';
import { isAnalyzable } from '../shotFilter';
import { computeTargetWindow } from '../targetWindow';
import { prepSpread } from './consistency';
import { decide, type Change, type Decision } from './decide';
import { learnGrinderResponse } from './grinderResponse';
import { comparableTime, measuredStop, median, round1, shotMetrics } from './measurements';
import { DEFAULT_TIME_MAX_SEC, DEFAULT_TIME_MIN_SEC, targetFor } from './target';
import { isGoodShot } from './taste';

// כלי פיתוח: מריץ את שני המנועים על יומן מיוצא. לא מיובא מהאפליקציה.

export interface Journal {
  user: UserProfile;
  beans: Bean[];
  bags: Bag[];
  grinders: Grinder[];
  shots: Shot[];
}

export function readBackup(json: string): Journal {
  const file = JSON.parse(json) as { app?: string; tables?: Record<string, unknown[]> };
  const t = file.tables;
  if (file.app !== 'barista-journal' || !t?.users?.length || !t.shots) {
    throw new Error('Not a Barista Journal backup');
  }
  return {
    user: t.users[0] as UserProfile,
    beans: (t.beans ?? []) as Bean[],
    bags: (t.bags ?? []) as Bag[],
    grinders: (t.grinders ?? []) as Grinder[],
    shots: (t.shots as Shot[]).slice().sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
  };
}

export type Direction = 'finer' | 'coarser' | 'more yield' | 'less yield' | 'hotter' | 'cooler' | 'no change';

function newDirection(c: Change): Direction | 'go back' {
  switch (c.kind) {
    case 'grind': return c.direction;
    case 'temp': return c.to === 'high' || c.from === 'low' ? 'hotter' : 'cooler';
    case 'offer-stop': return c.to > c.from ? 'more yield' : 'less yield';
    case 'go-back': return 'go back';
    default: return 'no change';
  }
}

function oldDirection(shot: Shot, j: Journal): Direction | 'error' {
  const bag = j.bags.find((b) => b.id === shot.bagId);
  const bean = j.beans.find((b) => b.id === shot.beanId);
  const history = j.shots.filter((s) => s.createdAt <= shot.createdAt
    && s.beanId === shot.beanId && s.grinderId === shot.grinderId);
  const inBag = history.filter((s) => s.bagId === shot.bagId);
  const age = roastAgeDays(shot, bag);
  try {
    const t = aiRecommend({
      lastShot: shot,
      beanShots: history,
      grinder: j.grinders.find((g) => g.id === shot.grinderId),
      roastAgeDays: age,
      targetWindow: computeTargetWindow({
        roastLevel: bean?.roastLevel ?? 'medium', roastAgeDays: age, beanShots: history,
      }),
      prepSpread: bag ? computeRepeatability(inBag, [bag], computeAgingSlope(inBag, [bag])) : null,
    }).targets;
    if (Math.abs(t.grindSetting - shot.grindSetting) > 0.01) {
      return t.grindSetting < shot.grindSetting ? 'finer' : 'coarser';
    }
    if (t.machineTemp && t.machineTemp !== shot.machineTemp) {
      return t.machineTemp === 'high' || shot.machineTemp === 'low' ? 'hotter' : 'cooler';
    }
    if (Math.abs(t.yieldGrams - shot.yieldGrams) >= 0.5) {
      return t.yieldGrams > shot.yieldGrams ? 'more yield' : 'less yield';
    }
    return 'no change';
  } catch {
    return 'error';
  }
}

export interface ReplayRow {
  shot: Shot;
  decision: Decision;
  before: Direction | 'error';
  after: Direction | 'go back';
}

export function replay(j: Journal): { rows: ReplayRow[]; skipped: number } {
  const rows: ReplayRow[] = [];
  let skipped = 0;
  for (const shot of j.shots) {
    const bean = j.beans.find((b) => b.id === shot.beanId);
    const bag = j.bags.find((b) => b.id === shot.bagId);
    const grinder = j.grinders.find((g) => g.id === shot.grinderId);
    if (!bean || !bag || !grinder || shot.excluded) {
      skipped++;
      continue;
    }
    const decision = decide({ shot, shots: j.shots, user: j.user, bean, bag, bags: j.bags, grinder });
    rows.push({ shot, decision, before: oldDirection(shot, j), after: newDirection(decision.change) });
  }
  return { rows, skipped };
}

// שוט שכל המשקלים, הטעם והדירוג שלו זהים לקודם — אולי הועתק ב"חזרה מהירה"
export function possibleCopies(shots: Shot[]): Shot[] {
  const key = (s: Shot) => JSON.stringify([
    s.beanId, s.doseGrams, s.yieldStopGrams ?? null, s.yieldGrams, [...s.tasteTags].sort(), s.rating,
  ]);
  return shots.filter((s, i) => i > 0 && key(s) === key(shots[i - 1]));
}

export function replayReport(j: Journal): string {
  const { rows, skipped } = replay(j);
  const refStop = j.beans.length ? targetFor(j.user, j.beans[0], null).refStop : 28;
  const usable = j.shots.filter(isAnalyzable);
  const measured = usable.filter((s) => measuredStop(s) !== null);
  const secs = (list: Shot[]) => list.flatMap((s) => {
    const c = comparableTime(s, refStop);
    return c.status === 'ok' ? [c.sec] : [];
  });
  const good = secs(usable.filter(isGoodShot));
  const other = secs(usable.filter((s) => !isGoodShot(s)));
  const lo = j.user.preferredTimeMinSec ?? DEFAULT_TIME_MIN_SEC;
  const hi = j.user.preferredTimeMaxSec ?? DEFAULT_TIME_MAX_SEC;
  const summary = (xs: number[]) => (xs.length === 0 ? 'none'
    : `${xs.length} shots, median ${round1(median(xs))} s, ${xs.filter((x) => x >= lo && x <= hi).length} inside ${lo}–${hi} s`);
  const drips = measured.map((s) => shotMetrics(s).drip!);
  const spreads = usable.flatMap((s) => {
    const p = prepSpread(s, usable, j.bags.find((b) => b.id === s.bagId));
    return p ? [p.sdSec] : [];
  });
  const differ = rows.filter((r) => r.before !== r.after);
  const when = (s: Shot) => s.createdAt.slice(0, 16).replace('T', ' ');

  return [
    '# Engine replay',
    '',
    `- Shots: ${j.shots.length}, replayed ${rows.length}, skipped ${skipped}`,
    `- Stop weight measured: ${measured.length} of ${usable.length}`,
    `- Typical drip: ${drips.length ? `${round1(median(drips))} g` : 'none'}`,
    `- Good shots (8+, no complaint): ${summary(good)}`,
    `- Other shots: ${summary(other)}`,
    ...j.grinders.map((g) => {
      const r = learnGrinderResponse(j.shots, g, j.bags, refStop);
      return `- Grinder "${g.name}": ${r ? `${round1(r.secPerStep)} s per step, ${r.shots} shots` : 'not learned'}`;
    }),
    `- Prep spread: ${spreads.length ? `${round1(Math.min(...spreads))}–${round1(Math.max(...spreads))} s SD` : 'no group of 5'}`,
    `- Different direction: ${differ.length} of ${rows.length}`,
    '',
    '## Possible quick-repeat copies',
    '',
    ...(possibleCopies(j.shots).map((s) => `- ${when(s)}`)),
    '',
    '## Every shot',
    '',
    '| Date | In | Stop | Final | Time | Comparable | Taste | Rating | Old | New | Reason | Confidence |',
    '|---|---|---|---|---|---|---|---|---|---|---|---|',
    ...rows.map(({ shot: s, decision: d, before, after }) => {
      const c = d.basis.comparable;
      return `| ${[
        when(s), s.doseGrams, measuredStop(s) ?? '-', s.yieldGrams, s.brewTimeSec,
        c.status === 'ok' ? round1(c.sec) : c.status, s.tasteTags.join('+') || '-', s.rating,
        before, before === after ? after : `**${after}**`, d.reason, d.confidence.level,
      ].join(' | ')} |`;
    }),
    '',
  ].join('\n');
}

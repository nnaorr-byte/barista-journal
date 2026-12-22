import { isAbsolute, relative, sep } from 'node:path';
import type { Bag, Bean, Grinder, Shot, UserProfile } from '../../domain/types';
import { isAnalyzable } from '../shotFilter';
import { prepSpread } from './consistency';
import { decide, type Change, type Decision } from './decide';
import { learnGrinderResponse, sameNumbering } from './grinderResponse';
import { comparableTime, isPressurized, measuredStop, median, round1, shotMetrics } from './measurements';
import { DEFAULT_STOP_GRAMS, DEFAULT_TIME_MAX_SEC, DEFAULT_TIME_MIN_SEC } from './target';
import { isGoodShot } from './taste';

// כלי פיתוח: מריץ את המנוע על יומן מיוצא. לא מיובא מהאפליקציה.

export interface Journal {
  user: UserProfile;
  beans: Bean[];
  bags: Bag[];
  grinders: Grinder[];
  shots: Shot[];
}

// הגיבוי אישי והמאגר ציבורי, ולכן קובץ בתוך המאגר נדחה.
// '..' לבד או לפני מפריד הוא יציאה החוצה; שם קובץ שמתחיל בשתי נקודות אינו.
export function assertOutsideRepo(file: string, repo: string): void {
  const inner = relative(repo, file);
  if (inner !== '..' && !inner.startsWith(`..${sep}`) && !isAbsolute(inner)) {
    throw new Error('Keep the backup outside the repository');
  }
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

// הגיבוי עדיין לא יודע מתי הוחלף המספור, ולכן הכלי מקבל את הזמן מבחוץ
export function withDialReset(j: Journal, at: string | undefined): Journal {
  if (!at) return j;
  if (Number.isNaN(Date.parse(at))) throw new Error('REPLAY_DIAL_RESET must be an ISO time');
  return { ...j, grinders: j.grinders.map((g) => ({ ...g, dialResetAt: at })) };
}

export type Direction =
  | 'finer' | 'coarser' | 'more yield' | 'less yield' | 'hotter' | 'cooler' | 'go back' | 'no change';

function directionOf(c: Change): Direction {
  switch (c.kind) {
    case 'grind': return c.direction;
    case 'temp': return c.to === 'high' || c.from === 'low' ? 'hotter' : 'cooler';
    case 'offer-stop': return c.to > c.from ? 'more yield' : 'less yield';
    case 'go-back': return 'go back';
    default: return 'no change';
  }
}

export interface ReplayRow {
  shot: Shot;
  decision: Decision;
  direction: Direction;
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
    rows.push({ shot, decision, direction: directionOf(decision.change) });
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

// הכיוון ולצדו הערך המוצע
function suggestion({ decision: d, direction }: ReplayRow): string {
  const c = d.change;
  if (c.kind === 'grind' || c.kind === 'temp' || c.kind === 'offer-stop') return `${direction} ${c.from} > ${c.to}`;
  if (c.kind === 'go-back') return `${direction} ${d.next.grind}, ${d.next.temp}`;
  return direction;
}

const ISRAEL_TIME = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

// קו אנכי או ירידת שורה בתוך תא שוברים את הטבלה
const cell = (x: string | number) => String(x).replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ');

export function replayReport(j: Journal): string {
  const { rows, skipped } = replay(j);
  const refStop = j.user.preferredStopGrams ?? DEFAULT_STOP_GRAMS;
  const usable = j.shots.filter(isAnalyzable);
  const measured = usable.filter((s) => measuredStop(s) !== null);
  const secs = (list: Shot[]) => list.flatMap((s) => {
    const c = comparableTime(s, refStop);
    return c.status === 'ok' ? [c.sec] : [];
  });
  // בסלסלה מלחיצה הזמן לא אומר כלום על הזרימה
  const timed = usable.filter((s) => !isPressurized(s.basketType));
  const good = secs(timed.filter(isGoodShot));
  const other = secs(timed.filter((s) => !isGoodShot(s)));
  const lo = j.user.preferredTimeMinSec ?? DEFAULT_TIME_MIN_SEC;
  const hi = j.user.preferredTimeMaxSec ?? DEFAULT_TIME_MAX_SEC;
  const summary = (xs: number[]) => (xs.length === 0 ? 'none'
    : `${xs.length} shots, median ${round1(median(xs))} s, ${xs.filter((x) => x >= lo && x <= hi).length} inside ${lo}–${hi} s`);
  const drips = measured.map((s) => shotMetrics(s).drip!);
  const spreads = usable.flatMap((s) => {
    const g = j.grinders.find((x) => x.id === s.grinderId);
    const numbered = g ? usable.filter((x) => sameNumbering(g, x.createdAt, s.createdAt)) : usable;
    const p = prepSpread(s, numbered, j.bags.find((b) => b.id === s.bagId));
    return p ? [p.sdSec] : [];
  });
  const resets = j.grinders.flatMap((g) => g.dialResetAt ?? []);
  const copies = possibleCopies(j.shots);
  const when = (s: Shot) => ISRAEL_TIME.format(new Date(s.createdAt));

  return [
    '# Engine replay',
    '',
    `- Shots: ${j.shots.length}, replayed ${rows.length}, skipped ${skipped}`,
    `- Stop weight measured: ${measured.length} of ${usable.length}`,
    ...(resets.length ? [`- Dial reset: ${[...new Set(resets)].join(', ')}, applied to ${resets.length} grinders`] : []),
    `- Typical drip: ${drips.length ? `${round1(median(drips))} g` : 'none'}`,
    `- Good shots (8+, no complaint): ${summary(good)}`,
    `- Other shots: ${summary(other)}`,
    ...j.grinders.map((g) => {
      const current = j.shots.filter((s) => sameNumbering(g, s.createdAt));
      const r = learnGrinderResponse(current, g, j.bags, refStop);
      return `- Grinder "${g.name}": ${r ? `${round1(r.secPerStep)} s per step, ${r.shots} shots` : 'not learned'}`;
    }),
    `- Prep spread: ${spreads.length ? `${round1(Math.min(...spreads))}–${round1(Math.max(...spreads))} s SD` : 'no group of 6'}`,
    '',
    '## Possible quick-repeat copies',
    '',
    ...(copies.length ? copies.map((s) => `- ${when(s)}`) : ['none']),
    '',
    '## Every shot',
    '',
    '| Date | Bean | Grinder | Grind | Temp | In | Stop | Final | Time | Comparable | Taste | Rating | Advice | Reason | Confidence |',
    '|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|',
    ...rows.map((r) => {
      const { shot: s, decision: d } = r;
      const c = d.basis.comparable;
      return `| ${[
        when(s),
        j.beans.find((b) => b.id === s.beanId)!.name,
        j.grinders.find((g) => g.id === s.grinderId)!.name,
        s.grindSetting, s.machineTemp,
        s.doseGrams, measuredStop(s) ?? '-', s.yieldGrams, s.brewTimeSec,
        c.status === 'ok' ? round1(c.sec) : c.status, s.tasteTags.join('+') || '-', s.rating,
        suggestion(r),
        d.reason, d.confidence.level,
      ].map(cell).join(' | ')} |`;
    }),
    '',
  ].join('\n');
}

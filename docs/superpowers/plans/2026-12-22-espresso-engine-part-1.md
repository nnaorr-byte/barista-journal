# Espresso Engine, Part 1: Engine and Replay Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build and test the new espresso engine beside the current one, then compare both on Naor's real shots before any screen changes.

**Architecture:** Pure functions in `src/services/coffee/`, with no database or UI access. `decide()` takes one shot plus the journal and returns one structured change with the measurements behind it. A replay tool runs the old and new engines over an exported backup and writes a comparison report.

**Tech Stack:** TypeScript 5.8, Vite 7, Vitest 5 (new, free, development only).

**Design:** `docs/superpowers/specs/2026-12-22-espresso-engine-design.md`

> **Note:** reviews corrected several modules after this plan was written. The code in
> `src/services/coffee/` is the truth, not the code blocks below.

## Why two parts

The design requires reviewing the thresholds against real shots before the screens
switch. That review can change numbers the screens would show, so the switch gets its
own plan afterwards. **At the end of Part 1 the app looks and behaves exactly as today.**

Part 2 covers:

- Input form: required stop weight, "not measured" option, warnings, strength and flow questions, no copied values in quick repeat
- Settings for the stop and time range, and accepting or declining a stop offer
- `nextShot.ts` and all screens on the new engine, with Hebrew text and the "based on" line
- Dial-in stages: flow, taste, confirm
- Corrected flow in the journal, Analytics and exports (`shotFlowRate` in `types.ts`)
- Engine version stamp on saved advice
- Retiring `aiEngine.ts`, `dialInEngine.ts`, `recommendation.ts` and `targetWindow.ts`, replacing the two old guides, then backup and release

## Global Constraints

- Preferred stop 28 g. Preferred time 27–32 s, with 2 s tolerance. First drops 6 s. Default drip 3.5 g.
- Aim inside the range: light and light-medium 31 s, medium 29.5 s, medium-dark and dark 28 s.
- On both grinders a lower number is finer.
- Never display an extraction percentage or TDS.
- No old shot is rewritten. New stored fields are optional, so no database version change is needed.
- No file outside `src/services/coffee/` may import from it in Part 1.
- Every external tool must be free, with no credit card.
- The backup is personal and the repository is public. The backup and the report stay outside the repository.
- Commit only as `nnaorr-byte <nnaorr-byte@users.noreply.github.com>`. Stage only the files named in each task, because the working folder holds unrelated untracked files.
- Work on branch `espresso-engine`. Do not push or deploy.
- Code comments are in Hebrew, matching the project.

---

### Task 1: Test setup and measurements

**Files:**
- Modify: `package.json`, `package-lock.json`, `tsconfig.node.json`, `src/domain/types.ts`
- Create: `vitest.config.ts`, `src/services/coffee/testData.ts`, `src/services/coffee/measurements.ts`
- Test: `src/services/coffee/measurements.test.ts`

**Interfaces:**
- Consumes: `isAnalyzable(shot): boolean` from `src/services/shotFilter.ts`
- Produces: `shotMetrics(shot): ShotMetrics`, `comparableTime(shot, refStop): ComparableTime`, `measuredStop(shot): number | null`, `typicalDrip(shots, machineId, basketType): TypicalDrip`, `validateMeasurements(input, usualDose): { errors, warnings }`, `isPressurized(basketType)`, `basketKey(basketType)`, `median(xs)`, `round1(x)`, `round2(x)`, `FIRST_DROPS_SEC`
- Produces test data: `user`, `grinder`, `bean`, `bag`, `shot(n, overrides)`, `learned4`

- [ ] **Step 1: Create the branch and check the commit identity**

```bash
git switch -c espresso-engine
git config user.name && git config user.email
```

Expected: `nnaorr-byte` and `nnaorr-byte@users.noreply.github.com`. If not, set both with `git config` in this repository only.

- [ ] **Step 2: Install Vitest and add the script**

```bash
npm install --save-dev vitest@^5.1.2
npm pkg set scripts.test="vitest run"
```

**`vitest.config.ts`**, separate from `vite.config.ts` so tests skip the PWA plugin:

```ts
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
})
```

In `tsconfig.node.json` change the last entry to:

```json
  "include": ["vite.config.ts", "vitest.config.ts"]
```

- [ ] **Step 3: Add the optional fields to `src/domain/types.ts`**

In `UserProfile`, after `doseRangeMax`:

```ts
  preferredStopGrams?: number; // נקודת העצירה הקבועה. חסר = 28
  preferredTimeMinSec?: number; // חסר = 27
  preferredTimeMaxSec?: number; // חסר = 32
```

In `Bean`, after `notes`:

```ts
  acceptedStopGrams?: number | null; // עצירה שאושרה לפולים האלה בלבד
```

In `Bag`, after `finished`:

```ts
  stopOfferDeclined?: boolean; // הצעת עצירה נדחתה — לא מציעים שוב בשקית הזו
```

Directly above `export interface Shot`:

```ts
export type Strength = 'thin' | 'right' | 'strong';
export type FlowSeen = 'even' | 'spurting' | 'one-sided';
```

In `Shot`, after `crema`:

```ts
  strength?: Strength | null; // עוצמה שנטעמה, לא נמדדה
  flowSeen?: FlowSeen | null; // איך נראתה הזרימה
```

- [ ] **Step 4: Add the shared test data**

**`src/services/coffee/testData.ts`**

```ts
import type { Bag, Bean, Grinder, Shot, UserProfile } from '../../domain/types';

// נתונים בדויים לבדיקות בלבד. לא מיובא מקוד האפליקציה.

export const user: UserProfile = {
  id: 'u', name: 'Test', defaultDoseGrams: 16, doseRangeMin: 15.8, doseRangeMax: 16.5,
  createdAt: '2026-01-01T00:00:00.000Z',
};
export const grinder: Grinder = {
  id: 'g', userId: 'u', name: 'Test', type: 'manual',
  scaleMin: 0, scaleMax: 40, scaleStep: 1, isDefault: true,
};
export const bean: Bean = {
  id: 'b', userId: 'u', name: 'Test', roastery: '', originCountry: '', variety: '', process: '',
  roastLevel: 'medium', notes: '', createdAt: '2026-01-01T00:00:00.000Z', archived: false,
};
export const bag: Bag = {
  id: 'bag', beanId: 'b', roastDate: null, openDate: null, price: null,
  weightGrams: 250, finished: false, createdAt: '2026-01-01T00:00:00.000Z',
};

// n קובע את הסדר בזמן: שוט אחד בכל יום
export function shot(n: number, over: Partial<Shot> = {}): Shot {
  return {
    id: `s${n}`, userId: 'u', machineId: 'm', grinderId: 'g', beanId: 'b', bagId: 'bag',
    dialInSessionId: null,
    createdAt: new Date(Date.UTC(2026, 0, 1 + n, 8)).toISOString(),
    doseGrams: 16, yieldStopGrams: 28, yieldGrams: 31.5, brewTimeSec: 29,
    grindSetting: 15, machineTemp: 'medium', basketType: 'IMS/מקצועית',
    portafilterType: 'Bottomless', tasteTags: [], tasteOther: '',
    body: null, crema: null, aftertaste: null, notes: '', rating: 6, ...over,
  };
}

// מטחנה שנלמדה בדיוק על 4 שניות לצעד, משקית אחרת של אותם פולים
export const learned4: Shot[] = [14, 15, 16, 14, 15, 16].map((grindSetting, i) =>
  shot(i, {
    id: `learn${i}`, bagId: 'old', grindSetting,
    brewTimeSec: 29 + (15 - grindSetting) * 4, tasteTags: ['sour'],
  }));
```

- [ ] **Step 5: Write the failing test**

**`src/services/coffee/measurements.test.ts`**

```ts
import { describe, expect, it } from 'vitest';
import {
  basketKey, comparableTime, isPressurized, shotMetrics, typicalDrip, validateMeasurements,
} from './measurements';
import { shot } from './testData';

const ok = { dose: 16, stop: 28, stopNotMeasured: false, final: 31.5, time: 29 };

describe('shotMetrics', () => {
  it('uses the stop weight for flow and the final weight for ratio', () => {
    const m = shotMetrics(shot(1, { yieldStopGrams: 28.5, yieldGrams: 32, brewTimeSec: 24 }));
    expect(m.flow).toBeCloseTo(1.1875);
    expect(m.ratio).toBeCloseTo(2);
    expect(m.drip).toBeCloseTo(3.5);
  });
  it('gives no flow or drip without a usable stop', () => {
    for (const yieldStopGrams of [null, undefined, 0, 40]) {
      const m = shotMetrics(shot(1, { yieldStopGrams }));
      expect(m.flow).toBeNull();
      expect(m.drip).toBeNull();
    }
  });
});

describe('comparableTime', () => {
  const sec = (stop: number, time: number) =>
    comparableTime(shot(1, { yieldStopGrams: stop, yieldGrams: stop + 3.5, brewTimeSec: time }), 28);
  it('leaves a 28 g stop unchanged', () => expect(sec(28, 29)).toEqual({ status: 'ok', sec: 29 }));
  it('corrects a long shot', () => {
    const c = sec(38, 28);
    expect(c.status === 'ok' && c.sec).toBeCloseTo(22.21, 2);
  });
  it('corrects a late stop', () => {
    const c = sec(30, 29);
    expect(c.status === 'ok' && c.sec).toBeCloseTo(27.47, 2);
  });
  it('flags shots it cannot convert', () => {
    expect(sec(28, 6)).toEqual({ status: 'too-fast', sec: 6 });
    expect(sec(19, 28)).toEqual({ status: 'not-comparable' });
    expect(sec(41, 28)).toEqual({ status: 'not-comparable' });
    expect(sec(28, 0)).toEqual({ status: 'unmeasured' });
    expect(comparableTime(shot(1, { yieldStopGrams: null }), 28)).toEqual({ status: 'unmeasured' });
  });
});

describe('typicalDrip', () => {
  it('estimates 3.5 g until three shots were measured', () => {
    const two = [shot(1), shot(2)];
    expect(typicalDrip(two, 'm', 'IMS/מקצועית')).toEqual({ grams: 3.5, estimated: true });
  });
  it('takes the median of the last ten on the same basket, whatever its spelling', () => {
    const old = shot(0, { yieldGrams: 36 });
    const ten = Array.from({ length: 10 }, (_, i) => shot(i + 1, { yieldGrams: 32 }));
    const other = shot(20, { basketType: 'Pressurized', yieldGrams: 35 });
    expect(typicalDrip([old, ...ten, other], 'm', 'IMS / מקצועית')).toEqual({ grams: 4, estimated: false });
  });
  it('recognises both names of the pressurized basket', () => {
    expect(isPressurized('Pressurized (מקורית)')).toBe(true);
    expect(basketKey('Pressurized')).toBe(basketKey('Pressurized (מקורית)'));
  });
});

describe('validateMeasurements', () => {
  const check = (over: object) => validateMeasurements({ ...ok, ...over }, 16);
  it('accepts a normal shot', () => expect(check({})).toEqual({ errors: [], warnings: [] }));
  it('requires all four measurements', () => {
    expect(check({ dose: null, stop: null, final: null, time: null }).errors)
      .toEqual(['dose-missing', 'stop-missing', 'final-missing', 'time-missing']);
    expect(check({ time: 0 }).errors).toEqual(['time-missing']);
  });
  it('allows an explicit unmeasured stop', () => {
    expect(check({ stop: null, stopNotMeasured: true }).errors).toEqual([]);
  });
  it('blocks a stop above the final weight', () => {
    expect(check({ stop: 33 }).errors).toEqual(['stop-above-final']);
  });
  it('asks about unlikely values', () => {
    expect(check({ final: 37 }).warnings).toEqual(['drip-high']);
    expect(check({ time: 7 }).warnings).toEqual(['time-short']);
    expect(check({ time: 71 }).warnings).toEqual(['time-long']);
    expect(check({ stop: 12, final: 15 }).warnings).toEqual(['ratio-low']);
    expect(check({ stop: 62, final: 65 }).warnings).toEqual(['ratio-high']);
    expect(check({ dose: 18.5 }).warnings).toEqual(['dose-unusual']);
  });
});
```

- [ ] **Step 6: Run it to make sure it fails**

Run: `npm test -- measurements`
Expected: FAIL, "./measurements" cannot be resolved

- [ ] **Step 7: Write the implementation**

**`src/services/coffee/measurements.ts`**

```ts
import type { Shot } from '../../domain/types';
import { isAnalyzable } from '../shotFilter';

// כל המספרים שנגזרים מארבע המדידות של שוט. אף מסך לא מחשב בעצמו.

export const FIRST_DROPS_SEC = 6; // הנחה, לא מדידה: ההשהיה עד הטיפות הראשונות
export const DEFAULT_DRIP_GRAMS = 3.5;
const MIN_DRIP_SHOTS = 3;
const DRIP_SAMPLE = 10;
const MIN_SCALE = 0.7;
const MAX_SCALE = 1.4;

export const round1 = (x: number): number => Math.round(x * 10) / 10;
export const round2 = (x: number): number => Math.round(x * 100) / 100;

export function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

// null כשהעצירה לא נמדדה, או כשהערך הישן אינו אפשרי
export function measuredStop(s: Shot): number | null {
  const stop = s.yieldStopGrams;
  return stop != null && stop > 0 && stop <= s.yieldGrams ? stop : null;
}

export interface ShotMetrics {
  dose: number;
  stop: number | null;
  final: number;
  time: number;
  ratio: number | null;
  drip: number | null;
  flow: number | null; // גרם לשנייה בזמן שהמשאבה עבדה
}

export function shotMetrics(s: Shot): ShotMetrics {
  const stop = measuredStop(s);
  return {
    dose: s.doseGrams,
    stop,
    final: s.yieldGrams,
    time: s.brewTimeSec,
    ratio: s.doseGrams > 0 && s.yieldGrams > 0 ? s.yieldGrams / s.doseGrams : null,
    drip: stop === null ? null : s.yieldGrams - stop,
    flow: stop === null || !(s.brewTimeSec > 0) ? null : stop / s.brewTimeSec,
  };
}

export type ComparableTime =
  | { status: 'ok'; sec: number }
  | { status: 'too-fast'; sec: number }
  | { status: 'not-comparable' }
  | { status: 'unmeasured' };

// הזמן שהשוט היה לוקח אילו נעצר בנקודת הייחוס
export function comparableTime(s: Shot, refStop: number): ComparableTime {
  const stop = measuredStop(s);
  const t = s.brewTimeSec;
  if (stop === null || !(t > 0)) return { status: 'unmeasured' };
  if (t <= FIRST_DROPS_SEC) return { status: 'too-fast', sec: t };
  const scale = refStop / stop;
  if (scale < MIN_SCALE || scale > MAX_SCALE) return { status: 'not-comparable' };
  return { status: 'ok', sec: FIRST_DROPS_SEC + (t - FIRST_DROPS_SEC) * scale };
}

export function isPressurized(basketType: string): boolean {
  return /^pressurized/i.test(basketType.trim());
}

// אותה סלסלה נשמרה לאורך הזמן בכמה כתיבים ("IMS/מקצועית", "IMS / מקצועית")
export function basketKey(basketType: string): string {
  return isPressurized(basketType) ? 'pressurized' : basketType.replace(/\s+/g, '');
}

export interface TypicalDrip {
  grams: number;
  estimated: boolean;
}

export function typicalDrip(
  shots: Shot[], machineId: string, basketType: string,
): TypicalDrip {
  const drips = shots
    .filter((s) => isAnalyzable(s) && s.machineId === machineId
      && basketKey(s.basketType) === basketKey(basketType))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((s) => shotMetrics(s).drip)
    .filter((d): d is number => d !== null)
    .slice(0, DRIP_SAMPLE);
  return drips.length < MIN_DRIP_SHOTS
    ? { grams: DEFAULT_DRIP_GRAMS, estimated: true }
    : { grams: round1(median(drips)), estimated: false };
}

// ---- הגנה על הקלט ----

export interface MeasurementInput {
  dose: number | null;
  stop: number | null;
  stopNotMeasured: boolean;
  final: number | null;
  time: number | null;
}

export type InputError =
  | 'dose-missing' | 'stop-missing' | 'final-missing' | 'time-missing' | 'stop-above-final';
export type InputWarning =
  | 'drip-high' | 'time-short' | 'time-long' | 'ratio-low' | 'ratio-high' | 'dose-unusual';

const positive = (x: number | null): x is number => x !== null && Number.isFinite(x) && x > 0;

// errors חוסמים שמירה, warnings מבקשים אישור
export function validateMeasurements(
  input: MeasurementInput, usualDose: number,
): { errors: InputError[]; warnings: InputWarning[] } {
  const errors: InputError[] = [];
  const warnings: InputWarning[] = [];
  const { dose, final, time } = input;
  const stop = input.stopNotMeasured ? null : input.stop;

  if (!positive(dose)) errors.push('dose-missing');
  if (!input.stopNotMeasured && !positive(stop)) errors.push('stop-missing');
  if (!positive(final)) errors.push('final-missing');
  if (!positive(time)) errors.push('time-missing');

  if (positive(stop) && positive(final)) {
    if (stop > final) errors.push('stop-above-final');
    else if (final - stop > 8) warnings.push('drip-high');
  }
  if (positive(time)) {
    if (time < 8) warnings.push('time-short');
    else if (time > 70) warnings.push('time-long');
  }
  if (positive(dose) && positive(final)) {
    if (final / dose < 1) warnings.push('ratio-low');
    else if (final / dose > 4) warnings.push('ratio-high');
  }
  if (positive(dose) && Math.abs(dose - usualDose) > 2) warnings.push('dose-unusual');
  return { errors, warnings };
}
```

- [ ] **Step 8: Run the test**

Run: `npm test -- measurements`
Expected: PASS, 14 tests

- [ ] **Step 9: Commit**

```bash
git add package.json package-lock.json tsconfig.node.json vitest.config.ts src/domain/types.ts src/services/coffee
git commit -m "feat: מדידות השוט במקום אחד, עם בדיקות" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```


### Task 2: Taste on two axes

**Files:**
- Create: `src/services/coffee/taste.ts`
- Test: `src/services/coffee/taste.test.ts`

**Interfaces:**
- Consumes: nothing from earlier tasks except test data
- Produces: `readTaste(shot): { flavour, strength }`, `hasComplaint(shot)`, `isGoodShot(shot)`

- [ ] **Step 1: Write the failing test**

**`src/services/coffee/taste.test.ts`**

```ts
import { describe, expect, it } from 'vitest';
import type { Shot } from '../../domain/types';
import { isGoodShot, readTaste } from './taste';
import { shot } from './testData';

const taste = (over: Partial<Shot>) => readTaste(shot(1, over));

describe('readTaste', () => {
  it('maps old tags onto two axes', () => {
    expect(taste({ tasteTags: ['sour'] }).flavour).toBe('sour');
    expect(taste({ tasteTags: ['dry'] }).flavour).toBe('bitter');
    expect(taste({ tasteTags: ['sour', 'bitter'] }).flavour).toBe('mixed');
    expect(taste({ tasteTags: ['flat'] }).flavour).toBe('flat');
    expect(taste({ tasteTags: ['sweet'] }).flavour).toBe('balanced');
    expect(taste({ tasteTags: ['watery'] })).toEqual({ flavour: null, strength: 'thin' });
    expect(taste({ body: 'poor' }).strength).toBe('thin');
    expect(taste({})).toEqual({ flavour: null, strength: null });
  });
  it('prefers the new strength answer over an old tag', () => {
    expect(taste({ tasteTags: ['watery'], strength: 'right' }).strength).toBe('right');
  });
});

describe('isGoodShot', () => {
  it('needs 8+ and no complaint', () => {
    expect(isGoodShot(shot(1, { rating: 8 }))).toBe(true);
    expect(isGoodShot(shot(1, { rating: 4, tasteTags: ['sweet'] }))).toBe(false);
    expect(isGoodShot(shot(1, { rating: 9, tasteTags: ['sour'] }))).toBe(false);
    expect(isGoodShot(shot(1, { rating: 9, strength: 'strong' }))).toBe(false);
  });
});
```

- [ ] **Step 2: Run it to make sure it fails**

Run: `npm test -- taste`
Expected: FAIL, "./taste" cannot be resolved

- [ ] **Step 3: Write the implementation**

**`src/services/coffee/taste.ts`**

```ts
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
```

- [ ] **Step 4: Run the test**

Run: `npm test -- taste`
Expected: PASS, 3 tests

- [ ] **Step 5: Commit**

```bash
git add src/services/coffee/taste.ts src/services/coffee/taste.test.ts
git commit -m "feat: קריאת הטעם על שני צירים" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```


### Task 3: Same recipe, confirmed recipe and prep spread

**Files:**
- Create: `src/services/coffee/consistency.ts`
- Test: `src/services/coffee/consistency.test.ts`

**Interfaces:**
- Consumes: `measuredStop`, `comparableTime`, `median`, `basketKey` (Task 1), `isGoodShot` (Task 2), `computeAgingSlope` and `roastAgeDays` from `src/services/aging.ts`
- Produces: `sameRecipe(a, b)`, `confirmedRecipe(shots, beanStop, refStop): ConfirmedRecipe | null`, `ageAdjust(shots, times, bag): number[]`, `prepSpread(shot, shots, bag): PrepSpread | null`, `newestFirst`, `STOP_TOLERANCE`

- [ ] **Step 1: Write the failing test**

**`src/services/coffee/consistency.test.ts`**

```ts
import { describe, expect, it } from 'vitest';
import { ageAdjust, confirmedRecipe, prepSpread, sameRecipe } from './consistency';
import { bag, shot } from './testData';

describe('sameRecipe', () => {
  it('requires the same grind, temperature, dose and stop', () => {
    const a = shot(1);
    expect(sameRecipe(a, shot(2, { doseGrams: 16.2, yieldStopGrams: 29 }))).toBe(true);
    expect(sameRecipe(a, shot(2, { doseGrams: 16.3 }))).toBe(false);
    expect(sameRecipe(a, shot(2, { yieldStopGrams: 29.1 }))).toBe(false);
    expect(sameRecipe(a, shot(2, { grindSetting: 14 }))).toBe(false);
    expect(sameRecipe(a, shot(2, { machineTemp: 'high' }))).toBe(false);
    expect(sameRecipe(a, shot(2, { yieldStopGrams: null }))).toBe(false);
  });
});

describe('confirmedRecipe', () => {
  it('needs two good matching shots', () => {
    expect(confirmedRecipe([shot(1, { rating: 9 })], 28, 28)).toBeNull();
    expect(confirmedRecipe([shot(1, { rating: 9 }), shot(2, { rating: 7 })], 28, 28)).toBeNull();
    const r = confirmedRecipe(
      [shot(1, { rating: 9, brewTimeSec: 28 }), shot(2, { rating: 8, brewTimeSec: 30 })], 28, 28,
    );
    expect(r).toMatchObject({ dose: 16, stop: 28, time: 29, comparableSec: 29, grind: 15, temp: 'medium' });
  });
  it('ignores shots stopped more than 1 g from the bean stop', () => {
    const at30 = [1, 2].map((n) => shot(n, { rating: 9, yieldStopGrams: 30, yieldGrams: 33 }));
    expect(confirmedRecipe(at30, 28, 28)).toBeNull();
    expect(confirmedRecipe(at30, 30, 28)?.stop).toBe(30);
  });
  it('prefers the newest confirmed settings', () => {
    const shots = [1, 2, 3, 4].map((n) => shot(n, { rating: 9, grindSetting: n < 3 ? 15 : 14 }));
    expect(confirmedRecipe(shots, 28, 28)?.grind).toBe(14);
  });
});

describe('prepSpread', () => {
  const run = (times: number[]) => {
    const shots = times.map((brewTimeSec, i) => shot(i, { brewTimeSec }));
    return prepSpread(shots[0], shots, bag);
  };
  it('needs five shots', () => expect(run([27, 29, 31, 29])).toBeNull());
  it('does not flag a steady barista however many shots there are', () => {
    const r = run(Array.from({ length: 20 }, (_, i) => 29 + [-2, 0, 2, 0][i % 4]));
    expect(r?.unstable).toBe(false);
  });
  it('flags a spread of 3 s or more', () => {
    expect(run([24, 33, 25, 34, 29])?.unstable).toBe(true);
  });
});

describe('ageAdjust', () => {
  it('removes a drift caused by bean age', () => {
    const shots = Array.from({ length: 8 }, (_, i) => shot(i));
    const drifting = shots.map((_, i) => 32 - i);
    const out = ageAdjust(shots, drifting, { ...bag, roastDate: '2025-12-25' });
    expect(Math.max(...out) - Math.min(...out)).toBeLessThan(0.5);
    expect(ageAdjust(shots, drifting, bag)).toEqual(drifting);
  });
});
```

- [ ] **Step 2: Run it to make sure it fails**

Run: `npm test -- consistency`
Expected: FAIL, "./consistency" cannot be resolved

- [ ] **Step 3: Write the implementation**

**`src/services/coffee/consistency.ts`**

```ts
import type { Bag, MachineTempSetting, Shot } from '../../domain/types';
import { computeAgingSlope, roastAgeDays } from '../aging';
import { isAnalyzable } from '../shotFilter';
import { basketKey, comparableTime, measuredStop, median } from './measurements';
import { isGoodShot } from './taste';

const DOSE_TOLERANCE = 0.2;
export const STOP_TOLERANCE = 1;
const EPS = 1e-6;
const MIN_SPREAD_SHOTS = 5;
export const UNSTABLE_SD_SEC = 3;

export const newestFirst = (a: Shot, b: Shot): number => b.createdAt.localeCompare(a.createdAt);

export function sameRecipe(a: Shot, b: Shot): boolean {
  const sa = measuredStop(a);
  const sb = measuredStop(b);
  return sa !== null && sb !== null
    && a.beanId === b.beanId
    && a.grinderId === b.grinderId
    && a.machineId === b.machineId
    && basketKey(a.basketType) === basketKey(b.basketType)
    && Math.abs(a.grindSetting - b.grindSetting) < EPS
    && a.machineTemp === b.machineTemp
    && Math.abs(a.doseGrams - b.doseGrams) <= DOSE_TOLERANCE + EPS
    && Math.abs(sa - sb) <= STOP_TOLERANCE + EPS;
}

export interface ConfirmedRecipe {
  dose: number;
  stop: number;
  final: number;
  time: number;
  comparableSec: number;
  grind: number;
  temp: MachineTempSetting;
  shotIds: string[];
}

// שני שוטים טובים באותן הגדרות. המתכון העדכני ביותר קובע.
export function confirmedRecipe(
  shots: Shot[], beanStop: number, refStop: number,
): ConfirmedRecipe | null {
  const good = shots
    .filter((s) => {
      const stop = measuredStop(s);
      return isAnalyzable(s) && isGoodShot(s) && stop !== null
        && Math.abs(stop - beanStop) <= STOP_TOLERANCE + EPS
        && comparableTime(s, refStop).status === 'ok';
    })
    .sort(newestFirst);
  for (const anchor of good) {
    const group = good.filter((s) => sameRecipe(anchor, s));
    if (group.length < 2) continue;
    return {
      dose: median(group.map((s) => s.doseGrams)),
      stop: median(group.map((s) => measuredStop(s)!)),
      final: median(group.map((s) => s.yieldGrams)),
      time: median(group.map((s) => s.brewTimeSec)),
      comparableSec: median(group.map((s) => {
        const c = comparableTime(s, refStop);
        return c.status === 'ok' ? c.sec : s.brewTimeSec;
      })),
      grind: anchor.grindSetting,
      temp: anchor.machineTemp,
      shotIds: group.map((s) => s.id),
    };
  }
  return null;
}

// מנטרל את השפעת הגיל מתוך ערכי זמן של שוטים משקית אחת
export function ageAdjust(shots: Shot[], times: number[], bag: Bag | undefined): number[] {
  if (!bag) return times;
  const slope = computeAgingSlope(shots.map((s, i) => ({ ...s, brewTimeSec: times[i] })), [bag]);
  const ages = shots.map((s) => roastAgeDays(s, bag));
  if (!slope?.meaningful || ages.some((a) => a === null)) return times;
  const known = ages as number[];
  const mean = known.reduce((a, b) => a + b, 0) / known.length;
  return times.map((t, i) => t - slope.secPerDay * (known[i] - mean));
}

export interface PrepSpread {
  sdSec: number;
  shots: number;
  unstable: boolean;
}

// סטיית תקן של הזמן בשוטים זהים לשוט הנתון, מאותה שקית. null = פחות מ-5
export function prepSpread(shot: Shot, shots: Shot[], bag: Bag | undefined): PrepSpread | null {
  const group = shots.filter(
    (s) => isAnalyzable(s) && s.bagId === shot.bagId && s.brewTimeSec > 0 && sameRecipe(shot, s),
  );
  if (group.length < MIN_SPREAD_SHOTS) return null;
  const times = ageAdjust(group, group.map((s) => s.brewTimeSec), bag);
  const mean = times.reduce((a, b) => a + b, 0) / times.length;
  const sd = Math.sqrt(times.reduce((a, t) => a + (t - mean) ** 2, 0) / (times.length - 1));
  return { sdSec: sd, shots: group.length, unstable: sd >= UNSTABLE_SD_SEC - EPS };
}
```

- [ ] **Step 4: Run the test**

Run: `npm test -- consistency`
Expected: PASS, 8 tests

- [ ] **Step 5: Commit**

```bash
git add src/services/coffee/consistency.ts src/services/coffee/consistency.test.ts
git commit -m "feat: מתכון מאושר ויציבות הכנה לפי סטיית תקן" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```


### Task 4: The 28 g target

**Files:**
- Create: `src/services/coffee/target.ts`
- Test: `src/services/coffee/target.test.ts`

**Interfaces:**
- Consumes: `FIRST_DROPS_SEC` (Task 1), `ConfirmedRecipe` (Task 3)
- Produces: `beanStop(user, bean): number`, `targetFor(user, bean, recipe): Target`, `timerRange(target): { min, max }`, `DEFAULT_TIME_MIN_SEC`, `DEFAULT_TIME_MAX_SEC`

- [ ] **Step 1: Write the failing test**

**`src/services/coffee/target.test.ts`**

```ts
import { describe, expect, it } from 'vitest';
import type { RoastLevel } from '../../domain/types';
import { confirmedRecipe } from './consistency';
import { targetFor, timerRange } from './target';
import { bean, shot, user } from './testData';

describe('targetFor', () => {
  it('starts at 28 g and 27–32 s, with the aim set by roast', () => {
    const aim = (roastLevel: RoastLevel) => targetFor(user, { ...bean, roastLevel }, null).aimSec;
    expect(targetFor(user, bean, null)).toMatchObject({
      refStop: 28, stop: 28, minSec: 27, maxSec: 32, toleranceSec: 2, source: 'preference',
    });
    expect(aim('light')).toBeCloseTo(31);
    expect(aim('medium')).toBeCloseTo(29.5);
    expect(aim('dark')).toBeCloseTo(28);
  });
  it('follows edited settings', () => {
    const t = targetFor(
      { ...user, preferredStopGrams: 30, preferredTimeMinSec: 25, preferredTimeMaxSec: 30 }, bean, null,
    );
    expect(t).toMatchObject({ refStop: 30, stop: 30, minSec: 25, maxSec: 30, aimSec: 27.5 });
  });
  it('centres on a confirmed recipe, without extra tolerance', () => {
    const recipe = confirmedRecipe([1, 2].map((n) => shot(n, { rating: 9, brewTimeSec: 26 })), 28, 28);
    expect(targetFor(user, bean, recipe)).toMatchObject({
      minSec: 23, maxSec: 29, aimSec: 26, toleranceSec: 0, source: 'recipe',
    });
  });
  it('keeps the reference at 28 g for a bean with its own stop', () => {
    const t = targetFor(user, { ...bean, acceptedStopGrams: 30 }, null);
    expect(t).toMatchObject({ refStop: 28, stop: 30, minSec: 27, maxSec: 32 });
    expect(timerRange(t).min).toBeCloseTo(28.5);
    expect(timerRange(t).max).toBeCloseTo(33.86, 2);
  });
});
```

- [ ] **Step 2: Run it to make sure it fails**

Run: `npm test -- target`
Expected: FAIL, "./target" cannot be resolved

- [ ] **Step 3: Write the implementation**

**`src/services/coffee/target.ts`**

```ts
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
  if (recipe) {
    return {
      ...base,
      minSec: recipe.comparableSec - RECIPE_HALF_RANGE_SEC,
      maxSec: recipe.comparableSec + RECIPE_HALF_RANGE_SEC,
      aimSec: recipe.comparableSec,
      toleranceSec: 0,
      source: 'recipe',
    };
  }
  const minSec = user.preferredTimeMinSec ?? DEFAULT_TIME_MIN_SEC;
  const maxSec = user.preferredTimeMaxSec ?? DEFAULT_TIME_MAX_SEC;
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
```

- [ ] **Step 4: Run the test**

Run: `npm test -- target`
Expected: PASS, 4 tests

- [ ] **Step 5: Commit**

```bash
git add src/services/coffee/target.ts src/services/coffee/target.test.ts
git commit -m "feat: יעד קבוע של 28 גרם ו-27 עד 32 שניות" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```


### Task 5: Learn the grinder

**Files:**
- Create: `src/services/coffee/grinderResponse.ts`
- Test: `src/services/coffee/grinderResponse.test.ts`

**Interfaces:**
- Consumes: `comparableTime`, `isPressurized`, `median` (Task 1), `ageAdjust` (Task 3)
- Produces: `learnGrinderResponse(shots, grinder, bags, refStop): GrinderResponse | null`

- [ ] **Step 1: Write the failing test**

**`src/services/coffee/grinderResponse.test.ts`**

```ts
import { describe, expect, it } from 'vitest';
import { learnGrinderResponse } from './grinderResponse';
import { bag, grinder, learned4, shot } from './testData';

const learn = (shots = learned4, g = grinder) => learnGrinderResponse(shots, g, [bag], 28);

describe('learnGrinderResponse', () => {
  it('learns the seconds one finer step adds', () => {
    expect(learn()?.secPerStep).toBeCloseTo(4);
    expect(learn()?.shots).toBe(6);
  });
  it('scales to the grinder step', () => {
    expect(learn(learned4, { ...grinder, scaleStep: 0.5 })?.secPerStep).toBeCloseTo(2);
  });
  it('needs six shots and two settings', () => {
    expect(learn(learned4.slice(0, 5))).toBeNull();
    expect(learn(learned4.map((s) => ({ ...s, grindSetting: 15 })))).toBeNull();
  });
  it('rejects an unclear or reversed relationship', () => {
    expect(learn(learned4.map((s, i) => ({ ...s, brewTimeSec: 25 + (i % 2) * 6 })))).toBeNull();
    expect(learn(learned4.map((s) => ({ ...s, brewTimeSec: 14 + s.grindSetting })))).toBeNull();
  });
  it('does not mistake a slower bag for a grind effect', () => {
    const shots = Array.from({ length: 8 }, (_, i) => shot(i, {
      bagId: i < 4 ? 'a' : 'z', grindSetting: i < 4 ? 14 : 16, brewTimeSec: i < 4 ? 34 : 24,
    }));
    expect(learn(shots)).toBeNull();
  });
  it('ignores the pressurized basket', () => {
    expect(learn(learned4.map((s) => ({ ...s, basketType: 'Pressurized' })))).toBeNull();
  });
});
```

- [ ] **Step 2: Run it to make sure it fails**

Run: `npm test -- grinderResponse`
Expected: FAIL, "./grinderResponse" cannot be resolved

- [ ] **Step 3: Write the implementation**

**`src/services/coffee/grinderResponse.ts`**

```ts
import type { Bag, Grinder, Shot } from '../../domain/types';
import { isAnalyzable } from '../shotFilter';
import { ageAdjust } from './consistency';
import { comparableTime, isPressurized, median } from './measurements';

const MIN_SHOTS = 6;
const MIN_CORRELATION = 0.5;
const MIN_SEC_PER_STEP = 0.5;
const DOSE_TOLERANCE = 0.3;
const EPS = 1e-6;

export interface GrinderResponse {
  secPerStep: number; // כמה שניות מוסיף צעד אחד דק יותר (מספר נמוך = דק)
  shots: number;
}

// רגרסיה בתוך כל שקית, אחרי ניכוי הממוצע שלה, כדי שהבדלים בין פולים
// לא ייחשבו כהשפעה של הטחינה. null = אין עדיין קשר ברור.
export function learnGrinderResponse(
  shots: Shot[], grinder: Grinder, bags: Bag[], refStop: number,
): GrinderResponse | null {
  const byBag = new Map<string, { shot: Shot; sec: number }[]>();
  for (const s of shots) {
    if (!isAnalyzable(s) || s.grinderId !== grinder.id || isPressurized(s.basketType)) continue;
    if (s.grindSetting < grinder.scaleMin || s.grindSetting > grinder.scaleMax) continue;
    const c = comparableTime(s, refStop);
    if (c.status !== 'ok') continue;
    byBag.set(s.bagId, [...(byBag.get(s.bagId) ?? []), { shot: s, sec: c.sec }]);
  }

  let n = 0;
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (const [bagId, all] of byBag) {
    const dose = median(all.map((x) => x.shot.doseGrams));
    const group = all.filter((x) => Math.abs(x.shot.doseGrams - dose) <= DOSE_TOLERANCE + EPS);
    if (new Set(group.map((x) => x.shot.grindSetting)).size < 2) continue;
    const secs = ageAdjust(
      group.map((x) => x.shot), group.map((x) => x.sec), bags.find((b) => b.id === bagId),
    );
    const mg = group.reduce((a, x) => a + x.shot.grindSetting, 0) / group.length;
    const mt = secs.reduce((a, t) => a + t, 0) / secs.length;
    group.forEach((x, i) => {
      const dg = x.shot.grindSetting - mg;
      const dt = secs[i] - mt;
      sxx += dg * dg;
      sxy += dg * dt;
      syy += dt * dt;
      n++;
    });
  }
  if (n < MIN_SHOTS || sxx <= 0 || syy <= 0) return null;
  const secPerStep = (-sxy / sxx) * (grinder.scaleStep || 1);
  const r = sxy / Math.sqrt(sxx * syy);
  return secPerStep >= MIN_SEC_PER_STEP && r <= -MIN_CORRELATION ? { secPerStep, shots: n } : null;
}
```

- [ ] **Step 4: Run the test**

Run: `npm test -- grinderResponse`
Expected: PASS, 6 tests

- [ ] **Step 5: Commit**

```bash
git add src/services/coffee/grinderResponse.ts src/services/coffee/grinderResponse.test.ts
git commit -m "feat: למידת התגובה של המטחנה" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```


### Task 6: Confidence and the decision

**Files:**
- Create: `src/services/coffee/confidence.ts`, `src/services/coffee/decide.ts`
- Test: `src/services/coffee/confidence.test.ts`, `src/services/coffee/decide.test.ts`

**Interfaces:**
- Consumes: everything produced by Tasks 1–5, plus `chokeFloor` and `fineLimit` from `src/services/shotFilter.ts`
- Produces: `rateConfidence(p): Confidence`, `decide(input: DecideInput): Decision`, types `Change`, `Reason`, `Decision`, constant `ENGINE_VERSION`

- [ ] **Step 1: Write the failing confidence test**

**`src/services/coffee/confidence.test.ts`**

```ts
import { expect, it } from 'vitest';
import { rateConfidence } from './confidence';

const base = {
  measured: true, unclearTaste: false, usesLearnedGrinder: false, hasRecipe: false, comparableShots: 1,
};

it('rates confidence from evidence, with a reason', () => {
  expect(rateConfidence(base)).toEqual({ level: 'low', reason: 'few-shots' });
  expect(rateConfidence({ ...base, comparableShots: 3 })).toEqual({ level: 'medium', reason: 'enough-shots' });
  expect(rateConfidence({ ...base, hasRecipe: true })).toEqual({ level: 'high', reason: 'recipe' });
  expect(rateConfidence({ ...base, usesLearnedGrinder: true })).toEqual({ level: 'high', reason: 'grinder-learned' });
  expect(rateConfidence({ ...base, hasRecipe: true, unclearTaste: true }).level).toBe('low');
  expect(rateConfidence({ ...base, hasRecipe: true, measured: false }).level).toBe('low');
});
```

- [ ] **Step 2: Run it to make sure it fails**

Run: `npm test -- confidence`
Expected: FAIL, "./confidence" cannot be resolved

- [ ] **Step 3: Write the confidence rules**

**`src/services/coffee/confidence.ts`**

```ts
export type ConfidenceLevel = 'high' | 'medium' | 'low';
export type ConfidenceReason =
  | 'recipe' | 'grinder-learned' | 'enough-shots'
  | 'missing-measurement' | 'unclear-taste' | 'few-shots';

export interface Confidence {
  level: ConfidenceLevel;
  reason: ConfidenceReason;
}

export function rateConfidence(p: {
  measured: boolean; // ארבע המדידות קיימות וניתנות להשוואה
  unclearTaste: boolean;
  usesLearnedGrinder: boolean;
  hasRecipe: boolean;
  comparableShots: number;
}): Confidence {
  if (!p.measured) return { level: 'low', reason: 'missing-measurement' };
  if (p.unclearTaste) return { level: 'low', reason: 'unclear-taste' };
  if (p.usesLearnedGrinder) return { level: 'high', reason: 'grinder-learned' };
  if (p.hasRecipe) return { level: 'high', reason: 'recipe' };
  if (p.comparableShots >= 3) return { level: 'medium', reason: 'enough-shots' };
  return { level: 'low', reason: 'few-shots' };
}
```

- [ ] **Step 4: Run the test**

Run: `npm test -- confidence`
Expected: PASS, 1 test

- [ ] **Step 5: Write the failing test**

**`src/services/coffee/decide.test.ts`**

```ts
import { describe, expect, it } from 'vitest';
import type { Bag, Bean, Shot } from '../../domain/types';
import { decide } from './decide';
import { bag, bean, grinder, learned4, shot, user } from './testData';

const run = (
  s: Shot, before: Shot[] = [], over: { bean?: Partial<Bean>; bag?: Partial<Bag> } = {},
) => {
  const theBag = { ...bag, ...over.bag };
  return decide({
    shot: s, shots: [...before, s], user, grinder,
    bean: { ...bean, ...over.bean }, bag: theBag, bags: [theBag],
  });
};
const at = (brewTimeSec: number, over: Partial<Shot> = {}) => shot(20, { brewTimeSec, ...over });

describe('worked examples from the design', () => {
  it('19 s, sour, learned grinder: 3 steps finer', () => {
    const d = run(at(19, { tasteTags: ['sour'] }), learned4);
    expect(d.change).toMatchObject({ kind: 'grind', direction: 'finer', steps: 3, to: 12 });
    expect(d.reason).toBe('too-fast');
    expect(d.confidence).toEqual({ level: 'high', reason: 'grinder-learned' });
  });
  it('14 s, rated 6 or 7, unknown grinder: 2 steps finer', () => {
    for (const rating of [5, 6, 7]) {
      expect(run(at(14, { rating, tasteTags: ['sour'] })).change)
        .toMatchObject({ kind: 'grind', direction: 'finer', steps: 2 });
    }
  });
  it('38 g in 28 s: too fast', () => {
    expect(run(at(28, { yieldStopGrams: 38, yieldGrams: 41.5, tasteTags: ['sour'] })).reason).toBe('too-fast');
  });
  it('30 g in 29 s, balanced: keep', () => {
    const d = run(at(29, { yieldStopGrams: 30, yieldGrams: 33.5, tasteTags: ['balanced'], strength: 'right' }));
    expect(d.change.kind).toBe('keep');
    expect(d.next).toMatchObject({ stop: 28, expectedFinal: 31.5, finalEstimated: true });
  });
  it('28 s, sour, learned: 1 step finer', () => {
    expect(run(at(28, { tasteTags: ['sour'] }), learned4).change).toMatchObject({ kind: 'grind', steps: 1, to: 14 });
  });
  it('31 s, sour, learned: hotter, because finer would overshoot', () => {
    expect(run(at(31, { tasteTags: ['sour'] }), learned4).change).toEqual({ kind: 'temp', from: 'medium', to: 'high' });
  });
  it('29 s, balanced but thin: offer 26 g, without changing the recipe', () => {
    const d = run(at(29, { tasteTags: ['balanced'], strength: 'thin' }));
    expect(d.change).toEqual({ kind: 'offer-stop', from: 28, to: 26 });
    expect(d.next.stop).toBe(28);
  });
  it('21 s, sweet, rated 9: keep', () => {
    expect(run(at(21, { tasteTags: ['sweet'], rating: 9 }))).toMatchObject({ change: { kind: 'keep' }, reason: 'good' });
  });
});

describe('step 1: valid measurement', () => {
  it('goes coarser after a choke and never back to the wall', () => {
    const choked = shot(19, { choked: true, grindSetting: 14 });
    expect(run(choked).change).toMatchObject({ kind: 'grind', direction: 'coarser', to: 15 });
    expect(run(at(14, { grindSetting: 16 }), [choked]).change).toMatchObject({ kind: 'grind', steps: 1, to: 15 });
    expect(run(at(14, { grindSetting: 15 }), [choked])).toMatchObject({ change: { kind: 'repeat' }, reason: 'grind-limit' });
  });
  it('repeats once for uneven flow, then goes coarser', () => {
    const s = at(29, { flowSeen: 'spurting', tasteTags: ['sour'] });
    expect(run(s)).toMatchObject({ change: { kind: 'repeat' }, reason: 'uneven-flow' });
    const before = [shot(19, { flowSeen: 'one-sided' })];
    expect(run(s, before).change).toMatchObject({ kind: 'grind', direction: 'coarser' });
    expect(run({ ...s, rating: 9, tasteTags: ['sweet'] }, before).change.kind).toBe('repeat');
  });
  it('uses taste at low confidence when the stop is missing', () => {
    const d = run(at(14, { yieldStopGrams: null, tasteTags: ['bitter'] }));
    expect(d.change).toMatchObject({ kind: 'grind', direction: 'coarser', steps: 1 });
    expect(d.confidence).toEqual({ level: 'low', reason: 'missing-measurement' });
  });
  it('does not judge flow on a pressurized basket', () => {
    expect(run(at(14, { basketType: 'Pressurized (מקורית)', tasteTags: ['balanced'] })).change.kind).toBe('keep');
  });
  it('stops chasing grind after two moves without a usable time', () => {
    const s = (n: number, grindSetting: number) =>
      shot(n, { yieldStopGrams: null, tasteTags: ['sour'], grindSetting });
    expect(run(s(20, 13), [s(18, 15), s(19, 14)]).change.kind).toBe('temp');
  });
  it('asks for a repeat when the stop was too far off', () => {
    expect(run(at(28, { yieldStopGrams: 18, yieldGrams: 21 })).reason).toBe('stop-far-off');
  });
  it('draws no conclusion when the dose is off', () => {
    expect(run(at(19, { doseGrams: 16.5 }))).toMatchObject({ change: { kind: 'repeat' }, reason: 'dose-off' });
    expect(run(at(19, { doseGrams: 16.3 })).reason).toBe('too-fast');
  });
});

describe('step 3: flow', () => {
  it('allows 2 s of tolerance around 27–32 s', () => {
    const t = { tasteTags: ['balanced' as const] };
    expect(run(at(25, t)).change.kind).toBe('keep');
    expect(run(at(34, t)).change.kind).toBe('keep');
    expect(run(at(24, t)).reason).toBe('too-fast');
    expect(run(at(35, t)).reason).toBe('too-slow');
  });
  it('does not let the judged shot shape its own range', () => {
    expect(run(at(50, { rating: 7, tasteTags: ['bitter'] })).change).toMatchObject({ kind: 'grind', direction: 'coarser', steps: 2 });
  });
  it('uses a confirmed recipe range from earlier shots', () => {
    const recipe = [10, 11].map((n) => shot(n, { rating: 9, brewTimeSec: 24 }));
    expect(run(at(24, { tasteTags: ['balanced'] }), recipe).change.kind).toBe('keep');
    expect(run(at(28, { tasteTags: ['balanced'] }), recipe).reason).toBe('too-slow');
  });
  it('gives the same answer whatever came later', () => {
    const s = at(24, { tasteTags: ['balanced'] });
    const later = [30, 31].map((n) => shot(n, { rating: 9, brewTimeSec: 24 }));
    expect(run(s, later)).toEqual(run(s));
  });
});

describe('step 4: every taste cell', () => {
  const cell = (tag: Shot['tasteTags'][number], strength: 'thin' | 'right' | 'strong', sec = 29) => {
    const c = run(at(sec, { tasteTags: [tag], strength })).change;
    return c.kind === 'grind' ? c.direction : c.kind === 'offer-stop' ? c.to : c.kind;
  };
  it.each([
    ['sour', 'thin', 'finer'], ['sour', 'right', 'finer'], ['sour', 'strong', 'finer'],
    ['balanced', 'thin', 26], ['balanced', 'right', 'keep'], ['balanced', 'strong', 30],
  ] as const)('%s and %s: %s', (tag, strength, expected) => {
    expect(cell(tag, strength)).toBe(expected);
  });
  it.each(['thin', 'right', 'strong'] as const)('bitter and %s: coarser', (strength) => {
    expect(cell('bitter', strength, 31)).toBe('coarser');
  });
  it('handles unclear tastes', () => {
    expect(run(at(29)).reason).toBe('taste-missing');
    const mixed = at(29, { tasteTags: ['sour', 'bitter'] });
    expect(run(mixed).change.kind).toBe('repeat');
    expect(run(mixed, [shot(19, { tasteTags: ['sour', 'dry'] })]).change).toMatchObject({ direction: 'coarser' });
    const flat = run(at(28, { tasteTags: ['flat'] }));
    expect(flat.change).toMatchObject({ direction: 'finer' });
    expect(flat.confidence.level).toBe('low');
    expect(run(at(31, { tasteTags: ['flat'] })).change).toMatchObject({ direction: 'coarser' });
  });
});

describe('order of changes', () => {
  const hot = at(31, { tasteTags: ['sour'], machineTemp: 'high' });
  it('offers a stop once temperature was tried', () => {
    expect(run(hot, [shot(19, { brewTimeSec: 31, tasteTags: ['sour'] })]).change)
      .toEqual({ kind: 'offer-stop', from: 28, to: 30 });
    expect(run(at(28, { tasteTags: ['bitter'], machineTemp: 'low' })).change)
      .toEqual({ kind: 'offer-stop', from: 28, to: 26 });
  });
  it('does not repeat a declined or already accepted offer', () => {
    expect(run(hot, [], { bag: { stopOfferDeclined: true } }).reason).toBe('stop-declined');
    const at30 = { ...hot, yieldStopGrams: 30, yieldGrams: 33.5, brewTimeSec: 33 };
    expect(run(at30, [], { bean: { acceptedStopGrams: 30 } }).reason).toBe('nothing-left');
  });
  it('asks for an accurate stop before offering another', () => {
    const thin = { tasteTags: ['balanced' as const], strength: 'thin' as const };
    expect(run(at(30, { ...thin, yieldStopGrams: 30, yieldGrams: 33.5 })).reason).toBe('stop-missed');
    expect(run(at(30, { ...thin, yieldStopGrams: null })).reason).toBe('measure-stop-first');
  });
  it('goes back after a worse shot and does not suggest the failed move again', () => {
    const first = shot(18, { brewTimeSec: 28, tasteTags: ['sour'] });
    const worse = shot(19, { brewTimeSec: 31, grindSetting: 14, tasteTags: ['bitter'], vsPrevious: 'worse' });
    const back = run(worse, [first]);
    expect(back.change).toEqual({ kind: 'go-back', toShotId: first.id });
    expect(back.next.grind).toBe(15);
    expect(run(at(28, { tasteTags: ['sour'] }), [first, worse]).change.kind).toBe('temp');
  });
  it('does not go back to a shot whose own flow was wrong', () => {
    const fast = shot(19, { brewTimeSec: 14, grindSetting: 17 });
    expect(run(at(28, { tasteTags: ['sour'], vsPrevious: 'worse' }), [fast]).change.kind).toBe('grind');
  });
  it('offers the fixed stop back when an accepted stop was worse', () => {
    const s = at(31, { yieldStopGrams: 30, yieldGrams: 33.5, tasteTags: ['bitter'], vsPrevious: 'worse' });
    expect(run(s, [shot(19)], { bean: { acceptedStopGrams: 30 } }).change)
      .toEqual({ kind: 'offer-stop', from: 30, to: 28 });
  });
});
```

- [ ] **Step 6: Run it to make sure it fails**

Run: `npm test -- decide`
Expected: FAIL, "./decide" cannot be resolved

- [ ] **Step 7: Write the implementation**

**`src/services/coffee/decide.ts`**

```ts
import type {
  Bag, Bean, Grinder, MachineTempSetting, Shot, UserProfile,
} from '../../domain/types';
import { chokeFloor, fineLimit, isAnalyzable } from '../shotFilter';
import { rateConfidence, type Confidence } from './confidence';
import { STOP_TOLERANCE, confirmedRecipe, newestFirst, type ConfirmedRecipe } from './consistency';
import { learnGrinderResponse, type GrinderResponse } from './grinderResponse';
import {
  comparableTime, isPressurized, measuredStop, median, round1, round2, shotMetrics, typicalDrip,
  type ComparableTime, type ShotMetrics,
} from './measurements';
import { beanStop, targetFor, type Target } from './target';
import { isGoodShot, readTaste } from './taste';

export const ENGINE_VERSION = 3;

const DOSE_TOLERANCE = 0.3;
const STOP_MOVE = 2;
const MAX_LEARNED_STEPS = 3;
const BIG_GAP_SEC = 10;
const MAX_BLIND_GRIND_MOVES = 2; // בלי זמן להישען עליו לא טוחנים לאותו כיוון בלי סוף
const EPS = 1e-6;
const TEMPS: MachineTempSetting[] = ['low', 'medium', 'high'];

type Direction = 'finer' | 'coarser';

export type Change =
  | { kind: 'keep' }
  | { kind: 'repeat' }
  | { kind: 'grind'; direction: Direction; steps: number; from: number; to: number }
  | { kind: 'temp'; from: MachineTempSetting; to: MachineTempSetting }
  | { kind: 'offer-stop'; from: number; to: number }
  | { kind: 'go-back'; toShotId: string };

export type Reason =
  | 'excluded' | 'choked' | 'uneven-flow' | 'uneven-flow-twice' | 'good' | 'dose-off'
  | 'stop-far-off' | 'too-fast' | 'too-slow' | 'grind-limit' | 'worse-than-previous'
  | 'taste-missing' | 'sour-and-bitter' | 'sour-and-bitter-twice' | 'not-sweet'
  | 'sour' | 'bitter' | 'thin' | 'strong' | 'balanced' | 'measure-stop-first'
  | 'stop-missed' | 'stop-declined' | 'nothing-left';

export interface NextRecipe {
  dose: number;
  stop: number;
  expectedFinal: number;
  finalEstimated: boolean;
  grind: number;
  temp: MachineTempSetting;
}

export interface Decision {
  engineVersion: number;
  change: Change;
  reason: Reason;
  next: NextRecipe;
  confidence: Confidence;
  basis: {
    metrics: ShotMetrics;
    comparable: ComparableTime;
    target: Target;
    grinder: GrinderResponse | null;
    recipe: ConfirmedRecipe | null;
  };
}

export interface DecideInput {
  shot: Shot;
  shots: Shot[]; // כל היומן, בכל סדר. שוטים מאוחרים מ-shot לא נקראים
  user: UserProfile;
  bean: Bean;
  bag: Bag;
  bags: Bag[];
  grinder: Grinder;
}

export function decide(input: DecideInput): Decision {
  const { shot, user, bean, bag, bags, grinder } = input;
  const prior = input.shots
    .filter((s) => s.id !== shot.id && s.createdAt < shot.createdAt)
    .sort(newestFirst);
  const onSetup = prior.filter((s) => s.beanId === bean.id && s.grinderId === shot.grinderId);
  const inBag = onSetup.filter((s) => s.bagId === shot.bagId && isAnalyzable(s));
  const previous = inBag[0] ?? null;

  // המתכון נקבע משוטים קודמים בלבד: השוט הנשפט לא משפיע על הטווח של עצמו
  const refStop = targetFor(user, bean, null).refStop;
  const recipe = confirmedRecipe(onSetup, beanStop(user, bean), refStop);
  const target = targetFor(user, bean, recipe);
  const comparable = comparableTime(shot, refStop);
  const response = learnGrinderResponse([...prior, shot], grinder, bags, refStop);
  const drip = typicalDrip([...prior, shot], shot.machineId, shot.basketType);
  const usualDose = recipe?.dose
    ?? (inBag.length >= 3 ? median(inBag.slice(0, 5).map((s) => s.doseGrams)) : user.defaultDoseGrams);

  const step = grinder.scaleStep || 1;
  const hardFineLimit = Math.max(
    grinder.scaleMin,
    fineLimit(chokeFloor([...onSetup, shot]), step) ?? grinder.scaleMin,
  );

  const flowUsable = !isPressurized(shot.basketType)
    && (comparable.status === 'ok' || comparable.status === 'too-fast');
  const sec = flowUsable && 'sec' in comparable ? comparable.sec : null;
  const taste = readTaste(shot);

  const finish = (change: Change, reason: Reason, unclearTaste = false): Decision => {
    const back = change.kind === 'go-back' ? previous : null;
    // הצעת עצירה אינה משנה את המתכון עד שהיא מאושרת
    const next: NextRecipe = {
      dose: round1(usualDose),
      stop: target.stop,
      expectedFinal: round1(target.stop + drip.grams),
      finalEstimated: drip.estimated,
      grind: back?.grindSetting ?? (change.kind === 'grind' ? change.to : shot.grindSetting),
      temp: back?.machineTemp ?? (change.kind === 'temp' ? change.to : shot.machineTemp),
    };
    const comparableShots = [shot, ...inBag]
      .filter((s) => comparableTime(s, refStop).status === 'ok').length;
    return {
      engineVersion: ENGINE_VERSION,
      change,
      reason,
      next,
      confidence: rateConfidence({
        measured: flowUsable && shot.doseGrams > 0,
        unclearTaste,
        usesLearnedGrinder: change.kind === 'grind' && response !== null,
        hasRecipe: recipe !== null,
        comparableShots,
      }),
      basis: { metrics: shotMetrics(shot), comparable, target, grinder: response, recipe },
    };
  };

  const grindMove = (direction: Direction, steps: number): Change | null => {
    const from = shot.grindSetting;
    const wanted = direction === 'finer' ? from - steps * step : from + steps * step;
    const to = direction === 'finer'
      ? Math.max(wanted, hardFineLimit)
      : Math.min(wanted, grinder.scaleMax);
    const moved = direction === 'finer' ? from - to : to - from;
    if (moved < EPS) return null;
    return { kind: 'grind', direction, steps: round2(moved / step), from, to: round2(to) };
  };

  const coarserOrRepeat = (reason: Reason): Decision =>
    finish(grindMove('coarser', 1) ?? { kind: 'repeat' }, reason);

  // ---- שלב 1: האם השוט הוא מדידה ----
  if (shot.excluded) return finish({ kind: 'repeat' }, 'excluded');
  if (shot.choked) return coarserOrRepeat('choked');

  const good = isGoodShot(shot);
  const uneven = (s: Shot | null) => s?.flowSeen === 'spurting' || s?.flowSeen === 'one-sided';
  if (uneven(shot)) {
    return !good && uneven(previous)
      ? coarserOrRepeat('uneven-flow-twice')
      : finish({ kind: 'repeat' }, 'uneven-flow');
  }

  // ---- שלב 2: האם כבר טוב ----
  if (good) return finish({ kind: 'keep' }, 'good');

  if (Math.abs(shot.doseGrams - usualDose) > DOSE_TOLERANCE + EPS) {
    return finish({ kind: 'repeat' }, 'dose-off');
  }

  // ---- שלב 3: הזרימה ----
  const inFlow = (t: number) =>
    t >= target.minSec - target.toleranceSec - EPS && t <= target.maxSec + target.toleranceSec + EPS;

  if (!isPressurized(shot.basketType) && comparable.status === 'not-comparable') {
    return finish({ kind: 'repeat' }, 'stop-far-off');
  }
  if (sec !== null && !inFlow(sec)) {
    const direction: Direction = sec < target.minSec ? 'finer' : 'coarser';
    const gap = Math.abs(target.aimSec - sec);
    const steps = response
      ? Math.min(MAX_LEARNED_STEPS, Math.max(1, Math.round(gap / response.secPerStep)))
      : gap >= BIG_GAP_SEC ? 2 : 1;
    const move = grindMove(direction, steps);
    return move
      ? finish(move, direction === 'finer' ? 'too-fast' : 'too-slow')
      : finish({ kind: 'repeat' }, 'grind-limit');
  }

  // ---- שלב 4: הטעם ----
  const changed = (a: Shot, b: Shot) =>
    Math.abs(a.grindSetting - b.grindSetting) > EPS || a.machineTemp !== b.machineTemp;
  if (shot.vsPrevious === 'worse' && previous && changed(previous, shot)) {
    const before = comparableTime(previous, refStop);
    // לא חוזרים אל שוט שהזרימה שלו עצמה הייתה מחוץ לטווח
    if (before.status === 'unmeasured' || (before.status === 'ok' && inFlow(before.sec))) {
      return finish({ kind: 'go-back', toShotId: previous.id }, 'worse-than-previous');
    }
  }

  // עצירה שאושרה לפולים ויצאה פחות טוב: מציעים לחזור לעצירה הקבועה
  const stopNow = measuredStop(shot);
  const stopBefore = previous && measuredStop(previous);
  if (shot.vsPrevious === 'worse' && stopNow !== null && stopBefore != null
    && Math.abs(target.stop - target.refStop) > EPS
    && Math.abs(stopNow - target.stop) <= STOP_TOLERANCE + EPS
    && Math.abs(stopBefore - target.refStop) < Math.abs(stopBefore - target.stop)) {
    return finish({ kind: 'offer-stop', from: target.stop, to: target.refStop }, 'worse-than-previous');
  }

  // צעד שכבר נוסה מההגדרות האלה וסומן "פחות טוב" לא מוצע שוב
  const failed = (test: (from: Shot, to: Shot) => boolean) => inBag.some((to, i) => {
    const from = inBag[i + 1];
    return from !== undefined && to.vsPrevious === 'worse' && !changed(from, shot) && test(from, to);
  });
  const tempIndex = (s: Shot) => TEMPS.indexOf(s.machineTemp);

  const blindMoves = (direction: Direction): number => {
    const chain = [shot, ...inBag];
    let count = 0;
    for (let i = 0; i + 1 < chain.length; i++) {
      const delta = chain[i].grindSetting - chain[i + 1].grindSetting;
      if (direction === 'finer' ? delta < -EPS : delta > EPS) count++;
      else break;
    }
    return count;
  };

  const hasRoom = (direction: Direction): boolean => {
    if (failed((a, b) => (direction === 'finer'
      ? b.grindSetting < a.grindSetting - EPS
      : b.grindSetting > a.grindSetting + EPS))) return false;
    if (sec === null) return blindMoves(direction) < MAX_BLIND_GRIND_MOVES;
    if (response) {
      // שניות נרשמות כמספר שלם, ולכן גם התחזית מעוגלת
      const expected = Math.round(sec + (direction === 'finer' ? 1 : -1) * response.secPerStep);
      return direction === 'finer' ? expected <= target.maxSec : expected >= target.minSec;
    }
    const middle = (target.minSec + target.maxSec) / 2;
    return direction === 'finer' ? sec <= middle : sec >= middle;
  };

  const offerStop = (delta: number, reason: Reason): Decision => {
    const limit = target.refStop + delta;
    const to = delta > 0
      ? Math.min(limit, target.stop + STOP_MOVE)
      : Math.max(limit, target.stop - STOP_MOVE);
    const stop = measuredStop(shot);
    if (Math.abs(to - target.stop) < EPS) return finish({ kind: 'repeat' }, 'nothing-left');
    if (bag.stopOfferDeclined) return finish({ kind: 'keep' }, 'stop-declined');
    if (stop === null) return finish({ kind: 'repeat' }, 'measure-stop-first');
    if (Math.abs(stop - target.stop) > STOP_TOLERANCE + EPS) {
      return finish({ kind: 'repeat' }, 'stop-missed');
    }
    return finish({ kind: 'offer-stop', from: target.stop, to }, reason);
  };

  const fixExtraction = (direction: Direction, reason: Reason): Decision => {
    const move = hasRoom(direction) ? grindMove(direction, 1) : null;
    if (move) return finish(move, reason);

    // מעלה אחת של טמפרטורה: חם יותר לחמוץ, קר יותר למר
    const delta = direction === 'finer' ? 1 : -1;
    const to = TEMPS[tempIndex(shot) + delta];
    const lastTempChange = [shot, ...inBag].find(
      (s, i, all) => all[i + 1] !== undefined && s.machineTemp !== all[i + 1].machineTemp,
    );
    const beforeChange = lastTempChange && inBag[[shot, ...inBag].indexOf(lastTempChange)];
    const alreadyMoved = lastTempChange !== undefined && beforeChange !== undefined
      && Math.sign(tempIndex(lastTempChange) - tempIndex(beforeChange)) === delta;
    const tempFailed = failed((a, b) => Math.sign(tempIndex(b) - tempIndex(a)) === delta);
    if (to && !alreadyMoved && !tempFailed) {
      return finish({ kind: 'temp', from: shot.machineTemp, to }, reason);
    }
    return offerStop(delta * STOP_MOVE, reason);
  };

  switch (taste.flavour) {
    case null:
      return finish({ kind: 'repeat' }, 'taste-missing', true);
    case 'mixed':
      return previous && readTaste(previous).flavour === 'mixed'
        ? coarserOrRepeat('sour-and-bitter-twice')
        : finish({ kind: 'repeat' }, 'sour-and-bitter');
    case 'flat': {
      if (sec === null) return finish({ kind: 'repeat' }, 'not-sweet', true);
      const direction: Direction = sec <= (target.minSec + target.maxSec) / 2 ? 'finer' : 'coarser';
      const move = hasRoom(direction) ? grindMove(direction, 1) : null;
      return finish(move ?? { kind: 'repeat' }, 'not-sweet', true);
    }
    case 'sour':
      return fixExtraction('finer', 'sour');
    case 'bitter':
      return fixExtraction('coarser', 'bitter');
    case 'balanced':
      if (taste.strength === 'thin') return offerStop(-STOP_MOVE, 'thin');
      if (taste.strength === 'strong') return offerStop(STOP_MOVE, 'strong');
      return finish({ kind: 'keep' }, 'balanced');
  }
}
```

- [ ] **Step 8: Run the test**

Run: `npm test -- decide`
Expected: PASS, 35 tests

- [ ] **Step 9: Commit**

```bash
git add src/services/coffee/confidence.ts src/services/coffee/confidence.test.ts src/services/coffee/decide.ts src/services/coffee/decide.test.ts
git commit -m "feat: מנוע ההחלטה החדש סביב עצירה קבועה" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```


### Task 7: Replay both engines on real shots

**Files:**
- Create: `src/services/coffee/replay.ts`
- Test: `src/services/coffee/replay.test.ts`

**Interfaces:**
- Consumes: Tasks 1–6, plus the current `aiRecommend`, `computeTargetWindow`, `computeRepeatability` and `computeAgingSlope`
- Produces: `readBackup(json): Journal`, `replay(journal)`, `possibleCopies(shots): Shot[]`, `replayReport(journal): string`

- [ ] **Step 1: Write the failing test**

**`src/services/coffee/replay.test.ts`**

```ts
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, isAbsolute, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { possibleCopies, readBackup, replay, replayReport } from './replay';
import { bag, bean, grinder, shot, user } from './testData';

const shots = [
  shot(1, { brewTimeSec: 14, rating: 6, tasteTags: ['sour'] }),
  shot(2, { brewTimeSec: 29, rating: 9, tasteTags: ['sweet'], grindSetting: 13 }),
  shot(3, { brewTimeSec: 30, rating: 9, tasteTags: ['sweet'], grindSetting: 13 }),
];
const json = JSON.stringify({
  app: 'barista-journal',
  tables: { users: [user], beans: [bean], bags: [bag], grinders: [grinder], shots },
});

describe('replay', () => {
  it('runs both engines and shows the fault the redesign fixes', () => {
    const { rows, skipped } = replay(readBackup(json));
    expect(skipped).toBe(0);
    expect(rows).toHaveLength(3);
    expect(rows[0].before).toBe('more yield');
    expect(rows[0].after).toBe('finer');
  });
  it('lists possible quick-repeat copies', () => {
    expect(possibleCopies(shots).map((s) => s.id)).toEqual(['s3']);
  });
  it('writes a report', () => {
    expect(replayReport(readBackup(json))).toContain('Stop weight measured: 3 of 3');
  });
});

// REPLAY_FILE=<נתיב לגיבוי> npm test -- replay
// הגיבוי אישי והמאגר ציבורי, ולכן קובץ בתוך המאגר נדחה.
const file = process.env.REPLAY_FILE;
it.skipIf(!file)('replays a real backup', () => {
  const path = resolve(file!);
  const fromRepo = relative(process.cwd(), path);
  if (!fromRepo.startsWith('..') && !isAbsolute(fromRepo)) {
    throw new Error('Keep the backup outside the repository');
  }
  writeFileSync(join(dirname(path), 'engine-replay.md'), replayReport(readBackup(readFileSync(path, 'utf8'))));
});
```

- [ ] **Step 2: Run it to make sure it fails**

Run: `npm test -- replay`
Expected: FAIL, "./replay" cannot be resolved

- [ ] **Step 3: Write the implementation**

**`src/services/coffee/replay.ts`**

```ts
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
```

- [ ] **Step 4: Run the test**

Run: `npm test -- replay`
Expected: PASS, 3 tests and 1 skipped

- [ ] **Step 5: Commit**

```bash
git add src/services/coffee/replay.ts src/services/coffee/replay.test.ts
git commit -m "feat: השוואת המנוע הישן והחדש על יומן אמיתי" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

- [ ] **Step 6: Check the whole project**

Run: `npm test`
Expected: PASS, 74 tests and 1 skipped

Run: `npm run build`
Expected: the build succeeds.

Run: `grep -rn "services/coffee\|from './coffee" src --include=*.ts --include=*.tsx | grep -v "^src/services/coffee/"`
Expected: no output, so the app does not use the new engine yet.

- [ ] **Step 7: Replay Naor's journal**

Naor exports a JSON backup from Settings and saves it outside the project, for example in
`C:\coffee-backup\`. Then, in PowerShell:

```powershell
$env:REPLAY_FILE='C:\coffee-backup\backup.json'; npm test -- replay; Remove-Item Env:REPLAY_FILE
```

Expected: PASS, and `engine-replay.md` appears beside the backup. The old column is the
current code in daily mode. It does not recreate past dial-in sessions.

- [ ] **Step 8: Review the report with Naor**

Settle these before writing Part 2:

1. Are Naor's good shots really concentrated in 27–32 s once compared at 28 g?
2. Is the learned seconds per step believable for each grinder?
3. For each different recommendation, which one would Naor have followed?
4. Which possible quick-repeat copies should be excluded?
5. Do the 2 s tolerance, 3 s prep spread or roast aims need changing?

Any changed number goes into the design first, then into the code and its test.


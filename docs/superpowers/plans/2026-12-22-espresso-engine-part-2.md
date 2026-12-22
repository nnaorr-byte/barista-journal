# Espresso Engine, Part 2: The App Uses the New Engine

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move every screen, insight and export to the new engine, so that all of them come from the four real measurements, and then remove the old engine.

**Architecture:** `src/services/nextShot.ts` stays the single entry point for "what next". It calls `decide()` for the decision and `explain()` for the Hebrew wording. Data screens take their figures from `coffee/context.ts` and `coffee/summary.ts` and do no arithmetic of their own.

**Tech Stack:** React 19, TypeScript 5.8, Vite 7, Dexie 4, Vitest 5. No new dependencies.

**Design:** `docs/superpowers/specs/2026-12-22-espresso-engine-design.md`

## What changes for Naor

| Screen | Change |
|---|---|
| New shot | Dose, stop weight, final weight and time are all required. "I did not measure the stop" is one tap. The previous weights are only a grey hint. |
| New shot | Two new one-tap questions, both optional: strength, and how the flow looked. |
| New shot | Impossible numbers block saving. Unusual ones ask for a second tap. |
| After saving, Home | One change at a time, with the measurements behind it and high, medium or low confidence in place of a percentage. |
| Stop offer | "Stop at 26 g for this bean" changes nothing until it is accepted. |
| Dial-in | Three stages: flow, taste, confirm. Two good shots with the same settings confirm a recipe. |
| Settings | Stop weight and time range can be edited (28 g, 27–32 s). The grinder form can mark the shot where the dial numbering changed. |
| Journal | Old advice stays as it was said, marked as coming from the previous engine. Flow uses the stop weight. |
| Analytics | Times are corrected to a 28 g stop and compared with Naor's range. Shots without a stop weight are counted apart. |
| Reliability | Starts again from zero for the new engine. The old result stays visible in one line. |

The look of the app does not change here. The visual design review is the next project.

## Global Constraints

- Preferred stop 28 g. Preferred time 27–32 s, with 2 s tolerance. First drops 6 s. Default drip 3.5 g.
- Aim inside the range: light and light-medium 31 s, medium 29.5 s, medium-dark and dark 28 s.
- On both grinders a lower number is finer.
- Never display an extraction percentage or TDS.
- No old shot is rewritten. New stored fields are optional, so no database version change is needed.
- Every external tool must be free, with no credit card. Do not add packages.
- The backup is personal and the repository is public. The backup and every report stay outside the repository.
- Commit only as `nnaorr-byte <nnaorr-byte@users.noreply.github.com>`. Stage only the files named in each task, because the working folder holds unrelated untracked files.
- Work on branch `espresso-engine`. Do not merge, push or deploy without Naor's explicit request.
- Code comments and app text are in Hebrew. The app is right to left.
- Keep the line endings of each file. In this checkout these have CRLF: `types.ts`, `aiEngine.ts`, `dialInEngine.ts`, `AnalyticsScreen.tsx`, `BeansScreen.tsx`, `HomeScreen.tsx`, `SettingsScreen.tsx`, `ShotsScreen.tsx`, `charts.tsx`.

## File structure

| File | Responsibility |
|---|---|
| `src/services/coffee/context.ts` | The target that applied to a shot, and whether its flow was in range |
| `src/services/coffee/start.ts` | The first shot of a bag |
| `src/services/coffee/dialIn.ts` | Dial-in stages and the recipe a session confirms |
| `src/services/coffee/explain.ts` | All Hebrew wording of the engine |
| `src/services/coffee/summary.ts` | Figures over many shots, for the data screens |
| `src/services/nextShot.ts` | The next shot, for every screen |
| `src/services/beanNotes.ts` | Notes about freshness and earlier bags, moved from `recommendation.ts` |
| `src/services/shotForm.ts` | Checks a shot form before saving |
| `src/ui/ShotInputs.tsx` | Fields shared by the new shot and edit forms |
| `src/ui/AdviceParts.tsx` | "Based on" lines and the stop offer |
| `src/ui/TargetSettings.tsx` | Stop and time range in Settings |

## Using the code blocks

All the code below was built and tested task by task in a scratch copy of this branch.
"Create" blocks hold a whole file. "Change" blocks are patches against the state after
the previous task. To apply the blocks of one step without retyping them, save this as
`.superpowers/sdd/apply-step.py` (the folder is ignored by git):

```python
import re, subprocess, sys
from pathlib import Path

plan, task, step = Path(sys.argv[1]).read_text(encoding='utf-8'), sys.argv[2], sys.argv[3]
body = re.search(rf'^### Task {task}: .*?(?=^### Task |\Z)', plan, re.S | re.M).group(0)
part = re.search(rf'^- \[.\] \*\*Step {step}: .*?(?=^- \[.\] \*\*Step |\Z)', body, re.S | re.M).group(0)
for path, code in re.findall(r'^Create `([^`]+)`:\n\n````\w+\n(.*?)^````$', part, re.S | re.M):
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    Path(path).write_text(code, encoding='utf-8', newline='\n')
    print('created', path)
for patch in re.findall(r'^````diff\n(.*?)^````$', part, re.S | re.M):
    subprocess.run(['git', 'apply', '--ignore-whitespace', '--verbose', '-'], input=patch.encode(), check=True)
```

and run it from the repository root, for example for Task 1, Step 1:

```bash
python .superpowers/sdd/apply-step.py docs/superpowers/plans/2026-12-22-espresso-engine-part-2.md 1 1
```

Read each block before applying it. If a patch does not apply, stop and find out what
changed. Do not force it.

---

### Task 1: Advice format and the target of each shot

Saved advice needs a version stamp and a place for the new kinds of change. The target that applied to a shot moves into one function, so the engine and the data screens cannot disagree. A stop the user accepted but then missed is now asked for again.

**Files:**
- Create: `src/services/coffee/context.ts`
- Modify: `src/domain/types.ts`, `src/services/coffee/decide.ts`, `src/ui/NewShotScreen.tsx`
- Test: `src/services/coffee/context.test.ts`

**Interfaces:**
- Consumes: `confirmedRecipe`, `sameNumbering`, `targetFor`, `beanStop`, `comparableTime`, `basketKey` (part 1)
- Produces: `sameSetup(a: Shot, b: Shot, grinder: Grinder): boolean`
- Produces: `targetAt(shot, shots, user, bean, grinder): { recipe, target, comparable }`
- Produces: `type InRange = (shot: Shot) => boolean | null` and `makeInRange(user, beans, grinders, shots): InRange`
- Produces: `AiAdvice.engineVersion?`, `confidenceLevel?`, `basis?`, `stopOffer?`; `AiTargets.stopGrams?`; `changeKind` adds `stop`, `repeat`, `back`

- [ ] **Step 1: Write the failing tests**

Create `src/services/coffee/context.test.ts`:

````ts
import { describe, expect, it } from 'vitest';
import type { Grinder, Shot } from '../../domain/types';
import { makeInRange, sameSetup, targetAt } from './context';
import { decide } from './decide';
import { bag, bean, grinder, shot, user } from './testData';

const good = (n: number, over: Partial<Shot> = {}) =>
  shot(n, { rating: 9, tasteTags: ['balanced'], brewTimeSec: 38, ...over });

describe('sameSetup', () => {
  const a = shot(1);
  it('needs the same bean, grinder, machine and basket', () => {
    expect(sameSetup(a, shot(2), grinder)).toBe(true);
    for (const over of [{ beanId: 'x' }, { grinderId: 'x' }, { machineId: 'x' }, { basketType: 'Pressurized' }]) {
      expect(sameSetup(a, shot(2, over), grinder)).toBe(false);
    }
  });
  it('separates the two sides of a dial change', () => {
    const reset: Grinder = { ...grinder, dialResetAt: shot(2).createdAt };
    expect(sameSetup(a, shot(2), reset)).toBe(false);
    expect(sameSetup(shot(2), shot(3), reset)).toBe(true);
  });
});

describe('targetAt', () => {
  it('uses earlier shots only, never the shot itself', () => {
    const all = [good(1), good(2), good(3)];
    expect(targetAt(all[1], all, user, bean, grinder).recipe).toBeNull();
    expect(targetAt(all[2], all, user, bean, grinder).recipe?.shotIds).toHaveLength(2);
  });
});

describe('makeInRange', () => {
  const inRange = (s: Shot, before: Shot[] = []) =>
    makeInRange(user, [bean], [grinder], [...before, s])(s);
  it('judges with the engine limits: 25–34 s at 28 g', () => {
    expect([24, 25, 34, 35].map((t) => inRange(shot(9, { brewTimeSec: t })))).toEqual([false, true, true, false]);
  });
  it('widens to a confirmed recipe', () => {
    expect(inRange(shot(9, { brewTimeSec: 40 }))).toBe(false);
    expect(inRange(shot(9, { brewTimeSec: 40 }), [good(1), good(2)])).toBe(true);
  });
  it('says so when it cannot know', () => {
    expect(inRange(shot(9, { yieldStopGrams: null }))).toBeNull();
    expect(inRange(shot(9, { basketType: 'Pressurized' }))).toBeNull();
    expect(inRange(shot(9, { beanId: 'gone' }))).toBeNull();
    expect(makeInRange(undefined, [bean], [grinder], [])(shot(9))).toBeNull();
  });
  it('counts a shot under 6 s as out of range', () => {
    expect(inRange(shot(9, { brewTimeSec: 5 }))).toBe(false);
  });
});

// אחרי שמאשרים עצירה חדשה, השוט האחרון עדיין נעצר בישנה
describe('an accepted stop that was not tried yet', () => {
  const run = (over: Partial<Shot>, acceptedStopGrams: number | null) => decide({
    shot: shot(5, over), shots: [shot(5, over)], user, bean: { ...bean, acceptedStopGrams },
    bag, bags: [bag], grinder,
  });
  it('asks for the new stop instead of saying nothing is left', () => {
    const thin = run({ tasteTags: ['balanced'], strength: 'thin' }, 26);
    expect(thin).toMatchObject({ change: { kind: 'repeat' }, reason: 'stop-missed', next: { stop: 26 } });
    const strong = run({ tasteTags: ['balanced'], strength: 'strong' }, 30);
    expect(strong).toMatchObject({ change: { kind: 'repeat' }, reason: 'stop-missed', next: { stop: 30 } });
  });
});
````

- [ ] **Step 2: Run them to see them fail**

```bash
npx vitest run context
```

Expected: FAIL. `Cannot find module './context'`.

- [ ] **Step 3: Implement**

Change `src/domain/types.ts`:

````diff
diff --git a/src/domain/types.ts b/src/domain/types.ts
--- a/src/domain/types.ts
+++ b/src/domain/types.ts
@@ -167,18 +167,26 @@ export interface AiTargets {
   yieldGrams: number;
   grindSetting: number;
   machineTemp?: MachineTempSetting; // יעד טמפרטורה (כשהמוח ממליץ לשנות אותה)
+  stopGrams?: number; // איפה לעצור. חסר = המלצה של המנוע הישן
 }
 
 export interface AiAdvice {
+  engineVersion?: number; // חסר = המנוע הישן
   tone: 'good' | 'warn' | 'bad' | 'info';
   lastShotSummary: string; // 1. סיכום השוט האחרון
   diagnosis: string; // 2. אבחון
-  changeKind: 'none' | 'grind' | 'yield' | 'dose' | 'temp' | 'prep' | 'recipe';
+  // yield, dose, prep, recipe — רק בהמלצות של המנוע הישן
+  // stop, repeat, back — רק במנוע החדש
+  changeKind: 'none' | 'grind' | 'yield' | 'dose' | 'temp' | 'prep' | 'recipe'
+    | 'stop' | 'repeat' | 'back';
   changeLabel: string; // 3. השינוי היחיד
   instruction: string;
   targets: AiTargets; // הפרמטרים המומלצים לשוט הבא
   expectedResult: string; // 4. תוצאה צפויה
-  confidencePct: number; // 5. רמת ביטחון 0–100
+  confidencePct?: number; // רק במנוע הישן
+  confidenceLevel?: 'high' | 'medium' | 'low'; // 5. רמת ביטחון במנוע החדש
+  basis?: string[]; // המדידות שמאחורי ההמלצה
+  stopOffer?: { from: number; to: number } | null; // מחכה לאישור של המשתמש
   confidenceReasons: string[];
   warnings: string[];
   recipeNote: string | null;
@@ -200,13 +208,11 @@ export type DialInStatus = 'active' | 'dialed-in' | 'abandoned';
 //           מהמתכון השמור. רק תאריך הקלייה השתנה, לא הפולים.
 export type DialInKind = 'full' | 'recheck';
 
-// שלבי המדריך. שלב 2 ("הערכת הטעם") הוא פעולה של המשתמש ולא של המנוע,
-// ולכן אינו מצב במכונה — הוא מה שקורה בין 'window' ל-'taste'.
 export type DialInPhase =
-  | 'window' // שלב 1 — טחינה בלבד עד כניסה לחלון הזמן
-  | 'taste' // שלב 3 — כוונון עדין, בעיקר Yield
-  | 'sweet-spot' // שלב 4 — פתיחת טחינה עד שהאיכות יורדת
-  | 'confirm'; // ממתין לאישור המתכון
+  | 'window' // זרימה — טחינה עד שהזמן בטווח
+  | 'taste' // טעם
+  | 'sweet-spot' // רק בסשנים ישנים — השלב בוטל
+  | 'confirm'; // שוט טוב אחד, או מתכון שמחכה לאישור
 
 export interface DialInSession {
   id: ID;
@@ -230,13 +236,13 @@ export interface DialInSession {
 export interface DialInState {
   kind: DialInKind;
   phase: DialInPhase;
-  phaseStep: 1 | 3 | 4; // מספר השלב במדריך (2 הוא פעולת המשתמש)
+  phaseStep: 1 | 2 | 3 | 4; // במנוע החדש 1 עד 3
   phaseLabel: string;
   shotIndex: number; // כמה שוטים נעשו בסשן הזה, כולל הנוכחי
   readyToConfirm: boolean; // יש שוט טוב מספיק — אפשר לאשר את המתכון
-  targetYieldGrams: number;
+  targetYieldGrams?: number; // רק במנוע הישן
   lockedDoseGrams: number;
-  sweetSpotBestShotId: ID | null;
+  sweetSpotBestShotId?: ID | null; // רק במנוע הישן
 }
 
 // --- תמונות מצב אוטומטיות ---
````

Create `src/services/coffee/context.ts`:

````ts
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

// היעד שהיה תקף לשוט הזה. נקבע משוטים קודמים בלבד: שוט לא משפיע על הטווח של עצמו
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
````

Change `src/services/coffee/decide.ts`:

````diff
diff --git a/src/services/coffee/decide.ts b/src/services/coffee/decide.ts
--- a/src/services/coffee/decide.ts
+++ b/src/services/coffee/decide.ts
@@ -3,16 +3,17 @@ import type {
 } from '../../domain/types';
 import { isAnalyzable } from '../shotFilter';
 import { rateConfidence, type Confidence } from './confidence';
-import { STOP_TOLERANCE, confirmedRecipe, newestFirst, type ConfirmedRecipe } from './consistency';
+import { STOP_TOLERANCE, newestFirst, type ConfirmedRecipe } from './consistency';
+import { sameSetup, targetAt } from './context';
 import {
   flowSize, grindDial, moveGrind, tasteSize, type Direction, type GrindChange,
 } from './grindMove';
 import { learnGrinderResponse, sameNumbering, type GrinderResponse } from './grinderResponse';
 import {
-  basketKey, comparableTime, isPressurized, measuredStop, median, round1, shotMetrics, typicalDrip,
+  comparableTime, isPressurized, measuredStop, median, round1, shotMetrics, typicalDrip,
   type ComparableTime, type ShotMetrics,
 } from './measurements';
-import { beanStop, targetFor, type Target } from './target';
+import type { Target } from './target';
 import { isGoodShot, readTaste } from './taste';
 
 export const ENGINE_VERSION = 3;
@@ -87,14 +88,8 @@ export function decide(input: DecideInput): Decision {
   const inBag = onSetup.filter((s) => s.bagId === shot.bagId && isAnalyzable(s));
   const previous = inBag[0] ?? null;
 
-  // המתכון נקבע משוטים קודמים בלבד: השוט הנשפט לא משפיע על הטווח של עצמו
-  const refStop = targetFor(user, bean, null).refStop;
-  // זמנים ממכונה או מסלסלה אחרת לא ברי השוואה. קיר החניקה נשאר לפולים ולמטחנה
-  const sameGear = (s: Shot) => s.machineId === shot.machineId
-    && basketKey(s.basketType) === basketKey(shot.basketType);
-  const recipe = confirmedRecipe(onSetup.filter(sameGear), beanStop(user, bean), refStop);
-  const target = targetFor(user, bean, recipe);
-  const comparable = comparableTime(shot, refStop);
+  const { recipe, target, comparable } = targetAt(shot, input.shots, user, bean, grinder);
+  const refStop = target.refStop;
   const response = learnGrinderResponse([...comparableDial, shot], grinder, bags, refStop);
   const drip = typicalDrip([...prior, shot], shot.machineId, shot.basketType);
   const usualDose = recipe?.dose
@@ -123,9 +118,9 @@ export function decide(input: DecideInput): Decision {
       grind: back?.grindSetting ?? (change.kind === 'grind' ? change.to : shot.grindSetting),
       temp: back?.machineTemp ?? (change.kind === 'temp' ? change.to : shot.machineTemp),
     };
-    // סלסלה מלחיצה היא תמיד סלסלה אחרת מהרגילה, ולכן sameGear מסנן גם אותה
+    // סלסלה מלחיצה היא תמיד סלסלה אחרת מהרגילה, ולכן sameSetup מסנן גם אותה
     const comparableShots = [shot, ...inBag]
-      .filter((s) => sameGear(s) && comparableTime(s, refStop).status === 'ok').length;
+      .filter((s) => sameSetup(s, shot, grinder) && comparableTime(s, refStop).status === 'ok').length;
     return {
       engineVersion: ENGINE_VERSION,
       change,
@@ -270,6 +265,9 @@ export function decide(input: DecideInput): Decision {
       ? Math.min(limit, target.stop + STOP_MOVE)
       : Math.max(limit, target.stop - STOP_MOVE);
     const stop = measuredStop(shot);
+    const missed = stop !== null && Math.abs(stop - target.stop) > STOP_TOLERANCE + EPS;
+    // העצירה של הפולים זזה אחרי השוט הזה, או שהיא הוחמצה: קודם בודקים אותה
+    if (missed && !bag.stopOfferDeclined) return finish({ kind: 'repeat' }, 'stop-missed');
     // אין עצירה שזזה בכיוון המבוקש
     if ((to - target.stop) * delta < EPS) return finish({ kind: 'repeat' }, 'nothing-left');
     const near = (s: Shot, grams: number) => {
@@ -301,9 +299,6 @@ export function decide(input: DecideInput): Decision {
       return finish({ kind: taste.flavour === 'balanced' ? 'keep' : 'repeat' }, 'stop-declined');
     }
     if (stop === null) return finish({ kind: 'repeat' }, 'measure-stop-first');
-    if (Math.abs(stop - target.stop) > STOP_TOLERANCE + EPS) {
-      return finish({ kind: 'repeat' }, 'stop-missed');
-    }
     return finish({ kind: 'offer-stop', from: target.stop, to }, reason);
   };
 
````

Change `src/ui/NewShotScreen.tsx`:

````diff
diff --git a/src/ui/NewShotScreen.tsx b/src/ui/NewShotScreen.tsx
--- a/src/ui/NewShotScreen.tsx
+++ b/src/ui/NewShotScreen.tsx
@@ -1132,7 +1132,7 @@ export function NewShotScreen({ navigate }: { navigate: (s: Screen) => void }) {
           <div className="coach-section">
             <div className="coach-label">5 · רמת ביטחון: {advice.confidencePct}%</div>
             <div className="conf-bar" dir="ltr" aria-hidden="true">
-              <div className="conf-bar-fill" style={{ transform: `scaleX(${advice.confidencePct / 100})` }} />
+              <div className="conf-bar-fill" style={{ transform: `scaleX(${(advice.confidencePct ?? 0) / 100})` }} />
             </div>
             {advice.confidenceReasons.map((r, i) => (
               <p key={i} className="muted small" style={{ margin: '3px 0' }}>• {r}</p>
````

- [ ] **Step 4: Run the type check and all tests together**

```bash
npx tsc -b & npm test; wait $!
```

Expected: no type errors, 299 tests passed, 1 skipped.

- [ ] **Step 5: Commit**

```bash
git add src/services/coffee/context.test.ts src/domain/types.ts src/services/coffee/context.ts src/services/coffee/decide.ts src/ui/NewShotScreen.tsx
git commit -m "feat: היעד של כל שוט מחושב במקום אחד, והמלצה נושאת גרסת מנוע" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

---

### Task 2: First shot of a bag and dial-in stages

A new bag starts from the confirmed recipe of the bean, then from the last grind that worked, then from the grinder. Dial-in has three stages derived from the decision, with no state of its own.

**Files:**
- Create: `src/services/coffee/dialIn.ts`, `src/services/coffee/start.ts`
- Test: `src/services/coffee/dialIn.test.ts`, `src/services/coffee/start.test.ts`

**Interfaces:**
- Consumes: `sameSetup` (Task 1), `confirmedRecipe`, `Decision`, `targetFor`
- Produces: `startRecipe({ user, bean, shots, grinder }): StartRecipe` with `source: 'recipe' | 'bean' | 'grinder' | 'none'`
- Produces: `sessionRecipe({ shot, sessionShots, user, bean, grinder }): ConfirmedRecipe | null`
- Produces: `dialInState({ decision, recipe, session, sessionShots }): DialInState`
- Produces: `shotToKeep(sessionShots, recipe): Shot | null`

- [ ] **Step 1: Write the failing tests**

Create `src/services/coffee/dialIn.test.ts`:

````ts
import { describe, expect, it } from 'vitest';
import type { DialInSession, Shot } from '../../domain/types';
import { decide } from './decide';
import { dialInState, sessionRecipe, shotToKeep } from './dialIn';
import { bag, bean, grinder, shot, user } from './testData';

const session: DialInSession = {
  id: 'd', userId: 'u', bagId: 'bag', status: 'active', startedAt: '', completedAt: null, bestShotId: null,
};
const state = (sessionShots: Shot[], before: Shot[] = []) => {
  const last = sessionShots[sessionShots.length - 1];
  const decision = decide({ shot: last, shots: [...before, ...sessionShots], user, bean, bag, bags: [bag], grinder });
  const recipe = sessionRecipe({ shot: last, sessionShots, user, bean, grinder });
  return dialInState({ decision, recipe, session, sessionShots });
};
const good = (n: number, over: Partial<Shot> = {}) => shot(n, { rating: 9, tasteTags: ['balanced'], ...over });

describe('dialInState', () => {
  it('flow first', () => {
    expect(state([shot(1, { brewTimeSec: 15 })])).toMatchObject({ phase: 'window', phaseStep: 1, readyToConfirm: false });
    expect(state([shot(1, { choked: true })]).phase).toBe('window');
  });
  it('then taste', () => {
    expect(state([shot(1, { tasteTags: ['sour'] })])).toMatchObject({ phase: 'taste', phaseStep: 2 });
  });
  it('one good shot waits for a second one', () => {
    expect(state([good(1)])).toMatchObject({ phase: 'confirm', phaseStep: 3, readyToConfirm: false });
    expect(state([good(1), good(2)])).toMatchObject({ phase: 'confirm', readyToConfirm: true, shotIndex: 2 });
  });
  it('a recipe from an earlier bag does not close a new dial-in', () => {
    const old = [good(1, { bagId: 'old' }), good(2, { bagId: 'old' })];
    expect(state([shot(5, { tasteTags: ['sour'] })], old).readyToConfirm).toBe(false);
  });
  it('a recipe stays ready after a weaker shot', () => {
    expect(state([good(1), good(2), shot(3, { tasteTags: ['sour'] })]).readyToConfirm).toBe(true);
  });
});

describe('shotToKeep', () => {
  it('takes the newest shot of the recipe', () => {
    const shots = [good(1), good(2), good(3, { rating: 10, grindSetting: 12 })];
    const recipe = sessionRecipe({ shot: shots[2], sessionShots: shots, user, bean, grinder });
    expect(shotToKeep(shots, recipe)?.id).toBe('s2');
  });
  it('without a recipe takes the best rated, the later one on a tie', () => {
    expect(shotToKeep([shot(1, { rating: 7 }), shot(2, { rating: 7 }), shot(3, { rating: 9, excluded: true })], null)?.id).toBe('s2');
    expect(shotToKeep([], null)).toBeNull();
  });
});
````

Create `src/services/coffee/start.test.ts`:

````ts
import { describe, expect, it } from 'vitest';
import type { Grinder, Shot } from '../../domain/types';
import { startRecipe } from './start';
import { bean, grinder, shot, user } from './testData';

const start = (shots: Shot[], g: Grinder | undefined = grinder, b = bean) =>
  startRecipe({ user, bean: b, shots, grinder: g });
const good = (n: number, over: Partial<Shot> = {}) =>
  shot(n, { rating: 9, tasteTags: ['balanced'], bagId: 'old', ...over });

describe('startRecipe', () => {
  it('a returning bean starts from its confirmed grind and temperature', () => {
    const s = start([good(1, { grindSetting: 12, machineTemp: 'high' }), good(2, { grindSetting: 12, machineTemp: 'high' }),
      shot(3, { bagId: 'old', grindSetting: 18 })]);
    expect(s).toMatchObject({ source: 'recipe', grind: 12, temp: 'high', stop: 28 });
  });
  it('one good shot is not a recipe, but beats a later weak one', () => {
    expect(start([good(1, { grindSetting: 12 }), shot(2, { grindSetting: 18 })]))
      .toMatchObject({ source: 'bean', grind: 12 });
  });
  it('a new bean starts where the grinder stands, at medium temperature', () => {
    expect(start([shot(1, { beanId: 'other', grindSetting: 9.5, machineTemp: 'high' })]))
      .toMatchObject({ source: 'grinder', grind: 9.5, temp: 'medium' });
  });
  it('ignores numbers from before a dial change and from other grinders', () => {
    const reset: Grinder = { ...grinder, dialResetAt: shot(5).createdAt };
    expect(start([good(1), good(2)], reset)).toMatchObject({ source: 'none', grind: null });
    expect(start([good(1, { grinderId: 'x' })])).toMatchObject({ source: 'none', grind: null });
  });
  it('skips choked and excluded shots', () => {
    expect(start([shot(1, { grindSetting: 14 }), shot(2, { grindSetting: 5, choked: true }),
      shot(3, { grindSetting: 6, excluded: true })])).toMatchObject({ grind: 14 });
  });
  it('works with an empty journal', () => {
    expect(start([], undefined)).toMatchObject({
      source: 'none', dose: 16, stop: 28, expectedFinal: 31.5, finalEstimated: true, grind: null, temp: 'medium',
    });
  });
  it('uses the stop accepted for the bean and the measured drip', () => {
    const s = start([1, 2, 3].map((n) => shot(n, { yieldGrams: 32 })), grinder, { ...bean, acceptedStopGrams: 26 });
    expect(s).toMatchObject({ stop: 26, expectedFinal: 30, finalEstimated: false });
  });
});
````

- [ ] **Step 2: Run them to see them fail**

```bash
npx vitest run dialIn start
```

Expected: FAIL. `Cannot find module './start'` and `Cannot find module './dialIn'`.

- [ ] **Step 3: Implement**

Create `src/services/coffee/dialIn.ts`:

````ts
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
    phaseLabel: STAGE[phase].label,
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
````

Create `src/services/coffee/start.ts`:

````ts
import type { Bean, Grinder, MachineTempSetting, Shot, UserProfile } from '../../domain/types';
import { isAnalyzable } from '../shotFilter';
import { confirmedRecipe, newestFirst } from './consistency';
import { sameSetup } from './context';
import { sameNumbering } from './grinderResponse';
import { DEFAULT_DRIP_GRAMS, round1, typicalDrip } from './measurements';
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
  temp: MachineTempSetting;
  target: Target;
}

export function startRecipe(p: {
  user: UserProfile; bean: Bean; shots: Shot[]; grinder: Grinder | undefined;
}): StartRecipe {
  const { user, bean, grinder } = p;
  const refStop = targetFor(user, bean, null).refStop;
  const newest = [...p.shots].sort(newestFirst);
  // מספרים ממטחנה אחרת או מלפני החלפת המספור לא אומרים כלום על החוגה של היום
  const onDial = grinder
    ? newest.filter((s) => s.grinderId === grinder.id && isAnalyzable(s)
      && sameNumbering(grinder, s.createdAt))
    : [];
  const ofBean = onDial.filter((s) => s.beanId === bean.id);
  const last = ofBean[0];
  const recipe = grinder && last
    ? confirmedRecipe(ofBean.filter((s) => sameSetup(s, last, grinder)), beanStop(user, bean), refStop)
    : null;
  const known = ofBean.find(isGoodShot) ?? last;
  const drip = newest[0]
    ? typicalDrip(newest, newest[0].machineId, newest[0].basketType)
    : { grams: DEFAULT_DRIP_GRAMS, estimated: true };
  const target = targetFor(user, bean, recipe);
  return {
    source: recipe ? 'recipe' : known ? 'bean' : onDial[0] ? 'grinder' : 'none',
    dose: round1(recipe?.dose ?? user.defaultDoseGrams),
    stop: target.stop,
    expectedFinal: round1(target.stop + drip.grams),
    finalEstimated: drip.estimated,
    grind: recipe?.grind ?? known?.grindSetting ?? onDial[0]?.grindSetting ?? null,
    temp: recipe?.temp ?? known?.machineTemp ?? 'medium',
    target,
  };
}
````

- [ ] **Step 4: Run the type check and all tests together**

```bash
npx tsc -b & npm test; wait $!
```

Expected: no type errors, 313 tests passed, 1 skipped.

- [ ] **Step 5: Commit**

```bash
git add src/services/coffee/dialIn.test.ts src/services/coffee/start.test.ts src/services/coffee/dialIn.ts src/services/coffee/start.ts
git commit -m "feat: נקודת פתיחה לשקית חדשה ושלושה שלבי כיול" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

---

### Task 3: Hebrew wording and the "based on" lines

All wording of the engine sits in one file. Numbers come from the decision and are not calculated again.

**Files:**
- Create: `src/services/coffee/explain.ts`
- Test: `src/services/coffee/explain.test.ts`

**Interfaces:**
- Consumes: `Decision`, `Change`, `Reason`, `timerRange`, `readTaste`
- Produces: `explain({ decision, shot, grinder, dialIn }): AiAdvice`
- Produces: `rangeText(target: Target): string`
- Produces: `basisLines(decision: Decision): string[]`

- [ ] **Step 1: Write the failing tests**

Create `src/services/coffee/explain.test.ts`:

````ts
import { describe, expect, it } from 'vitest';
import type { Bag, Bean, Shot } from '../../domain/types';
import { decide } from './decide';
import { explain } from './explain';
import { bag, bean, grinder, learned4, shot, user } from './testData';

const run = (over: Partial<Shot>, before: Shot[] = [], b: Partial<Bean> = {}, g: Partial<Bag> = {}) => {
  const s = shot(20, over);
  const theBag = { ...bag, ...g };
  const decision = decide({
    shot: s, shots: [...before, s], user, bean: { ...bean, ...b }, bag: theBag, bags: [theBag], grinder,
  });
  return { decision, advice: explain({ decision, shot: s, grinder, dialIn: null }) };
};
const sour = { tasteTags: ['sour' as const] };
const balanced = { tasteTags: ['balanced' as const] };

describe('explain', () => {
  it('19 s with a learned grinder: the move, the expected time and why it is trusted', () => {
    const { advice } = run({ brewTimeSec: 19, ...sour }, learned4);
    expect(advice).toMatchObject({
      engineVersion: 3, changeKind: 'grind', changeLabel: 'טחינה 12', tone: 'warn', confidenceLevel: 'high',
      targets: { grindSetting: 12, stopGrams: 28, doseGrams: 16 },
      basis: ['16 גרם נכנס · עצירה ב-28 · 31.5 בכוס · 19 שניות', 'יחס 1:2.0 · טפטוף 3.5 גרם · זרימה 1.47 גרם לשנייה'],
    });
    expect(advice.diagnosis).toContain('27–32');
    expect(advice.instruction).toContain('טחן דק יותר: מ-15 ל-12');
    expect(advice.expectedResult).toContain('בערך 31 שניות');
    expect(advice.confidenceReasons[0]).toContain('4 שניות');
  });
  it('without a learned grinder shows the range, not a guess', () => {
    expect(run({ brewTimeSec: 19 }).advice.expectedResult).toContain('המטרה: 27–32 שניות עד 28 גרם');
  });
  it('shows the comparable time only when it differs from the measured one', () => {
    expect(run({ brewTimeSec: 28, yieldStopGrams: 38, yieldGrams: 41.5 }).advice.basis?.[2]).toContain('22 שניות עד 28 גרם');
    expect(run({}).advice.basis).toHaveLength(2);
  });
  it('a missing stop: no flow and no drip, and it says so', () => {
    const { advice } = run({ yieldStopGrams: null, ...balanced });
    expect(advice.basis).toEqual(['16 גרם נכנס · העצירה לא נמדדה · 31.5 בכוס · 29 שניות', 'יחס 1:2.0']);
    expect(advice.confidenceLevel).toBe('low');
    expect(advice.confidenceReasons[0]).toContain('העצירה');
  });
  it('a stop offer waits for an answer and does not change the target', () => {
    const { advice } = run({ ...balanced, strength: 'thin' });
    expect(advice).toMatchObject({ changeKind: 'stop', stopOffer: { from: 28, to: 26 }, targets: { stopGrams: 28 } });
  });
  it('names the original complaint when nothing is left or the offer was declined', () => {
    const declined = run({ ...balanced, strength: 'thin' }, [], {}, { stopOfferDeclined: true });
    expect(declined.decision.reason).toBe('stop-declined');
    expect(declined.advice.diagnosis).toContain('מאוזן, דליל');
  });
  it('an accepted stop shows its own time range', () => {
    expect(run({ brewTimeSec: 15, yieldStopGrams: 30, yieldGrams: 33.5 }, [], { acceptedStopGrams: 30 }).advice.diagnosis)
      .toContain('29–34');
  });
  it('every situation reads as a full sentence, with no broken values and no extraction claims', () => {
    const cases: Parameters<typeof run>[] = [
      [{ excluded: true }], [{ choked: true, brewTimeSec: 0, yieldGrams: 0, yieldStopGrams: null }],
      [{ flowSeen: 'spurting' }], [{ flowSeen: 'one-sided' }, [shot(19, { flowSeen: 'spurting' })]],
      [{ rating: 9, ...balanced }], [{ doseGrams: 17 }], [{ yieldStopGrams: 45, yieldGrams: 48 }],
      [{ brewTimeSec: 15 }], [{ brewTimeSec: 45 }], [{ brewTimeSec: 45, grindSetting: 40 }],
      [{ vsPrevious: 'worse', grindSetting: 14 }, [shot(19)]], [{}], [{ tasteTags: ['sour', 'bitter'] }],
      [{ tasteTags: ['sour', 'bitter'] }, [shot(19, { tasteTags: ['sour', 'bitter'] })]],
      [{ tasteTags: ['flat'] }], [sour], [{ tasteTags: ['bitter'] }], [{ ...balanced, strength: 'strong' }],
      [balanced], [{ ...balanced, strength: 'thin', yieldStopGrams: null }],
      [{ ...balanced, strength: 'thin', yieldStopGrams: 31, yieldGrams: 34 }],
      [{ basketType: 'Pressurized', ...sour }], [{ brewTimeSec: 5 }],
    ];
    const seen = new Set<string>();
    for (const c of cases) {
      const { decision, advice } = run(...c);
      seen.add(decision.reason);
      const all = [advice.diagnosis, advice.instruction, advice.changeLabel, advice.expectedResult,
        ...advice.confidenceReasons, ...(advice.basis ?? [])];
      for (const text of all) {
        expect(text.length, decision.reason).toBeGreaterThan(3);
        expect(text, decision.reason).not.toMatch(/undefined|null|NaN|Infinity|%|TDS/);
      }
    }
    expect(seen.size).toBeGreaterThanOrEqual(19);
  });
});
````

- [ ] **Step 2: Run them to see them fail**

```bash
npx vitest run explain
```

Expected: FAIL. `Cannot find module './explain'`.

- [ ] **Step 3: Implement**

Create `src/services/coffee/explain.ts`:

````ts
import type { AiAdvice, DialInState, Grinder, MachineTempSetting, Shot } from '../../domain/types';
import type { Change, Decision, Reason } from './decide';
import { FIRST_DROPS_SEC, isPressurized, measuredStop, round1 } from './measurements';
import { timerRange, type Target } from './target';
import { readTaste } from './taste';

// כל הניסוחים של המנוע במקום אחד. המספרים מגיעים מההחלטה, ושום דבר לא מחושב כאן מחדש

const g = (x: number) => String(round1(x));
const sec = (x: number) => String(Math.round(x));
const TEMP: Record<MachineTempSetting, string> = { low: 'נמוכה', medium: 'בינונית', high: 'גבוהה' };

export function rangeText(t: Target): string {
  const r = timerRange(t);
  return `${sec(r.min)}–${sec(r.max)}`;
}

function complaint(shot: Shot): string {
  const { flavour, strength } = readTaste(shot);
  const words = [
    flavour === 'mixed' ? 'חמוץ ומר יחד'
      : flavour === 'sour' ? 'חמוץ'
        : flavour === 'bitter' ? 'מר או יבש'
          : flavour === 'flat' ? 'חסר מתיקות'
            : flavour === 'balanced' ? 'מאוזן' : '',
    strength === 'thin' ? 'דליל' : strength === 'strong' ? 'חזק מדי' : '',
  ].filter(Boolean);
  return words.join(', ');
}

// "טחן דק יותר: מ-9.5 ל-9.2"
function changeText(c: Change, d: Decision): string {
  switch (c.kind) {
    case 'keep': return `אל תשנה דבר. עצור שוב ב-${g(d.next.stop)} גרם.`;
    case 'repeat': return `חזור על אותן הגדרות ועצור ב-${g(d.next.stop)} גרם.`;
    case 'grind': return `טחן ${c.direction === 'finer' ? 'דק' : 'גס'} יותר: מ-${g(c.from)} ל-${g(c.to)}. כל השאר נשאר.`;
    case 'temp': return `שנה את הטמפרטורה מ${TEMP[c.from]} ל${TEMP[c.to]}. כל השאר נשאר.`;
    case 'offer-stop': return `אפשר לנסות לעצור ב-${g(c.to)} גרם במקום ${g(c.from)}, רק בפולים האלה. ההחלטה שלך.`;
    case 'go-back': return `חזור להגדרות של השוט הקודם: טחינה ${g(d.next.grind)}, טמפרטורה ${TEMP[d.next.temp]}.`;
  }
}

function changeLabel(c: Change): string {
  switch (c.kind) {
    case 'keep': return 'שמור על המתכון';
    case 'repeat': return 'חזור על אותן הגדרות';
    case 'grind': return `טחינה ${g(c.to)}`;
    case 'temp': return `טמפרטורה ${TEMP[c.to]}`;
    case 'offer-stop': return `הצעה: עצירה ב-${g(c.to)} גרם`;
    case 'go-back': return 'חזרה להגדרות הקודמות';
  }
}

const PREP = 'לפני השוט: פזר היטב (WDT), יישר והדק ישר.';

type Texts = Record<Reason, (shot: Shot, d: Decision) => { why: string; extra?: string }>;

const REASONS: Texts = {
  excluded: () => ({ why: 'השוט סומן כלא מייצג, ולכן לא מסיקים ממנו דבר.' }),
  choked: (s) => ({ why: `המכונה נחנקה בטחינה ${g(s.grindSetting)}. זה הקצה הדק של הפולים האלה.` }),
  'uneven-flow': () => ({
    why: 'הזרימה התיזה או נטתה לצד אחד, ולכן הזמן והטעם לא מעידים על הטחינה.', extra: PREP,
  }),
  'uneven-flow-twice': () => ({
    why: 'זו הפעם השנייה ברצף שהזרימה לא אחידה, למרות ההקפדה על ההכנה.', extra: PREP,
  }),
  good: (s) => ({ why: `דירוג ${s.rating} בלי תלונה על הטעם. הכוס קובעת, גם אם הזמן חריג.` }),
  'dose-off': (s, d) => ({
    why: `המנה הייתה ${g(s.doseGrams)} גרם במקום ${g(d.next.dose)}, ולכן אי אפשר ללמוד מהשוט על הטחינה.`,
    extra: `שקול ${g(d.next.dose)} גרם.`,
  }),
  'stop-far-off': (s, d) => ({
    why: `השוט נעצר ב-${g(s.yieldStopGrams ?? 0)} גרם, רחוק מדי מ-${g(d.basis.target.refStop)} כדי להשוות את הזמן.`,
  }),
  'too-fast': (_s, d) => ({ why: `מהיר מדי: הטווח שלך הוא ${rangeText(d.basis.target)} שניות.` }),
  'too-slow': (_s, d) => ({ why: `איטי מדי: הטווח שלך הוא ${rangeText(d.basis.target)} שניות.` }),
  'grind-limit': (_s, d) => {
    const c = d.basis.comparable;
    const fast = 'sec' in c && c.sec < d.basis.target.minSec;
    return {
      why: fast
        ? 'השוט מהיר מדי, אבל אי אפשר לטחון דק יותר בלי להיחנק או לצאת מהסקאלה.'
        : 'השוט איטי מדי, אבל המטחנה כבר בקצה הגס של הסקאלה.',
      extra: PREP,
    };
  },
  'worse-than-previous': () => ({ why: 'סימנת שהשוט יצא פחות טוב מהקודם, אחרי שהגדרה אחת השתנתה.' }),
  'taste-missing': () => ({ why: 'הזמן בסדר, אבל לא נרשם טעם, ולכן אין לפי מה לכוון.', extra: 'סמן את הטעם בשוט הבא.' }),
  'sour-and-bitter': () => ({ why: 'חמוץ ומר יחד הם בדרך כלל סימן למים שעברו לא אחיד דרך הקפה.', extra: PREP }),
  'sour-and-bitter-twice': () => ({ why: 'חמוץ ומר יחד פעם שנייה ברצף, למרות ההקפדה על ההכנה.', extra: PREP }),
  'not-sweet': () => ({ why: 'הטעם חסר מתיקות, בלי תלונה אחרת. זה סימן חלש, ולכן גם ההמלצה זהירה.' }),
  sour: () => ({ why: 'חמוץ: הקפה לא מוצה מספיק.' }),
  bitter: () => ({ why: 'מר או יבש: הקפה מוצה יותר מדי.' }),
  thin: () => ({ why: 'הטעם מאוזן אבל דליל. פחות נוזל בכוס יחזק אותו בלי לגעת בטעם.' }),
  strong: () => ({ why: 'הטעם מאוזן אבל חזק מדי. מעט יותר נוזל בכוס ירכך אותו בלי לגעת בטעם.' }),
  balanced: () => ({ why: 'הזמן בטווח והטעם מאוזן. אין סיבה לשנות.' }),
  'measure-stop-first': (s) => ({
    why: `הטעם: ${complaint(s)}. כדי להמשיך צריך לדעת איפה השוט נעצר.`, extra: 'רשום את המשקל ברגע העצירה.',
  }),
  'stop-missed': (s, d) => ({
    why: `השוט נעצר ב-${g(measuredStop(s) ?? 0)} גרם, והעצירה לפולים האלה היא ${g(d.next.stop)}.`,
  }),
  'stop-declined': (s) => ({ why: `הטעם: ${complaint(s)}. בחרת להשאיר את העצירה בשקית הזו כמו שהיא.` }),
  'nothing-left': (s) => ({
    why: `הטעם: ${complaint(s)}. טחינה, טמפרטורה ועצירה כבר נוסו מההגדרות האלה, או שאין להן לאן לזוז.`,
    extra: 'ייתכן שזה האופי של הפולים.',
  }),
};

// הזמן הצפוי על הטיימר אחרי מהלך טחינה, רק כשתגובת המטחנה נלמדה
function expected(d: Decision, grinder: Grinder): string {
  const { comparable, target, grinder: learned } = d.basis;
  const cup = `בכוס בערך ${g(d.next.expectedFinal)} גרם${d.next.finalEstimated ? ' (הערכה)' : ''}`;
  if (d.change.kind === 'grind' && learned && comparable.status === 'ok') {
    const steps = (d.change.from - d.change.to) / (grinder.scaleStep || 1);
    const at28 = comparable.sec + steps * learned.secPerStep;
    const timer = FIRST_DROPS_SEC + (at28 - FIRST_DROPS_SEC) * (target.stop / target.refStop);
    return `צפוי: בערך ${sec(timer)} שניות, ${cup}.`;
  }
  return `המטרה: ${rangeText(target)} שניות עד ${g(target.stop)} גרם, ${cup}.`;
}

export function basisLines(d: Decision): string[] {
  const m = d.basis.metrics;
  const { comparable, target } = d.basis;
  const lines = [
    [`${g(m.dose)} גרם נכנס`, m.stop === null ? 'העצירה לא נמדדה' : `עצירה ב-${g(m.stop)}`,
      `${g(m.final)} בכוס`, `${sec(m.time)} שניות`].join(' · '),
    [m.ratio === null ? '' : `יחס 1:${m.ratio.toFixed(1)}`,
      m.drip === null ? '' : `טפטוף ${g(m.drip)} גרם`,
      m.flow === null ? '' : `זרימה ${m.flow.toFixed(2)} גרם לשנייה`].filter(Boolean).join(' · '),
  ];
  if (comparable.status === 'ok' && Math.abs(comparable.sec - m.time) >= 0.5) {
    lines.push(`שווה ערך ל-${sec(comparable.sec)} שניות עד ${g(target.refStop)} גרם`);
  }
  return lines.filter(Boolean);
}

function confidenceText(d: Decision, shot: Shot): string {
  const { grinder: learned, recipe } = d.basis;
  switch (d.confidence.reason) {
    case 'grinder-learned':
      return `צעד טחינה אחד מזיז אצלך בערך ${g(learned?.secPerStep ?? 0)} שניות, לפי ${learned?.shots ?? 0} שוטים.`;
    case 'recipe': return `נשען על מתכון מאושר מ-${recipe?.shotIds.length ?? 0} שוטים טובים.`;
    case 'enough-shots': return 'יש לפחות שלושה שוטים שאפשר להשוות.';
    case 'pressurized-basket': return 'בסלסלה מלחיצה הזמן לא מעיד על הטחינה.';
    case 'not-comparable': return 'העצירה רחוקה מדי מהרגיל כדי להשוות את הזמן.';
    case 'missing-measurement':
      return measuredStop(shot) === null && !isPressurized(shot.basketType)
        ? 'משקל העצירה לא נמדד.' : 'חסרה מדידה.';
    case 'unclear-taste': return 'הטעם לא מצביע על כיוון ברור.';
    case 'few-shots': return 'עוד אין מספיק שוטים להשוואה.';
  }
}

const KIND: Record<Change['kind'], AiAdvice['changeKind']> = {
  keep: 'none', repeat: 'repeat', grind: 'grind', temp: 'temp', 'offer-stop': 'stop', 'go-back': 'back',
};

export function explain(p: {
  decision: Decision; shot: Shot; grinder: Grinder; dialIn: DialInState | null;
}): AiAdvice {
  const { decision: d, shot, grinder, dialIn } = p;
  const { why, extra } = REASONS[d.reason](shot, d);
  const c = d.change;
  const basis = basisLines(d);
  return {
    engineVersion: d.engineVersion,
    tone: c.kind === 'keep' ? 'good' : c.kind === 'repeat' || c.kind === 'offer-stop' ? 'info' : 'warn',
    lastShotSummary: basis[0],
    diagnosis: why,
    changeKind: KIND[c.kind],
    changeLabel: changeLabel(c),
    instruction: [changeText(c, d), extra].filter(Boolean).join(' '),
    targets: {
      doseGrams: d.next.dose,
      yieldGrams: d.next.expectedFinal,
      stopGrams: d.next.stop,
      grindSetting: d.next.grind,
      machineTemp: d.next.temp,
    },
    expectedResult: expected(d, grinder),
    confidenceLevel: d.confidence.level,
    confidenceReasons: [confidenceText(d, shot)],
    basis,
    stopOffer: c.kind === 'offer-stop' ? { from: c.from, to: c.to } : null,
    warnings: [],
    recipeNote: null,
    reminder: '',
    dialIn,
    grinderScale: { min: grinder.scaleMin, max: grinder.scaleMax, step: grinder.scaleStep },
  };
}
````

- [ ] **Step 4: Run the type check and all tests together**

```bash
npx tsc -b & npm test; wait $!
```

Expected: no type errors, 321 tests passed, 1 skipped.

- [ ] **Step 5: Commit**

```bash
git add src/services/coffee/explain.test.ts src/services/coffee/explain.ts
git commit -m "feat: ניסוח ההמלצות ושורות \"על מה זה מבוסס\"" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

---

### Task 4: One source for the next shot

`nextShot.ts` moves to the new engine. From this commit the home screen and the new shot screen show the new advice.

**Files:**
- Create: `src/services/beanNotes.ts`
- Modify: `src/services/nextShot.ts`, `src/ui/HomeScreen.tsx`, `src/ui/NewShotScreen.tsx`
- Test: `src/services/nextShot.test.ts`

**Interfaces:**
- Consumes: `startRecipe`, `dialInState`, `sessionRecipe` (Task 2), `explain`, `rangeText` (Task 3), `decide`
- Produces: `nextShotRecommendation({ user, bean, bag, bags, shots, grinders, sessions, grinderId?, leadReason? }): NextShot`
- Produces: `NextShot = { recommendation, advice, judged, start, session, sessionShots }`
- Produces: `repeatShot(shot, base, reason): ShotRecommendation`
- Produces: `beanNotes(bean, bag, shots): string[]`

- [ ] **Step 1: Write the failing tests**

Create `src/services/nextShot.test.ts`:

````ts
import { describe, expect, it } from 'vitest';
import type { DialInSession, Grinder, Shot } from '../domain/types';
import { bag, bean, grinder, shot, user } from './coffee/testData';
import { nextShotRecommendation, repeatShot } from './nextShot';

const next = (shots: Shot[], over: Partial<Parameters<typeof nextShotRecommendation>[0]> = {}) =>
  nextShotRecommendation({ user, bean, bag, bags: [bag], shots, grinders: [grinder], sessions: [], ...over });

describe('nextShotRecommendation', () => {
  it('judges the last shot of the bag, in any input order', () => {
    const shots = [shot(1, { brewTimeSec: 40 }), shot(3, { brewTimeSec: 15 }), shot(2)];
    const n = next(shots);
    expect(n.judged?.id).toBe('s3');
    expect(n.advice?.changeKind).toBe('grind');
    expect(n.recommendation).toMatchObject({
      doseGrams: 16, stopAtGrams: 28, yieldGrams: 31.5, ratio: 2, brewTimeSecMin: 27, brewTimeSecMax: 32,
    });
    expect(n.recommendation.grindSetting).toBe(n.advice?.targets.grindSetting);
  });
  it('goes past an excluded shot, but not past a choked one', () => {
    expect(next([shot(1), shot(2, { excluded: true })]).judged?.id).toBe('s1');
    expect(next([shot(1), shot(2, { choked: true })]).judged?.id).toBe('s2');
  });
  it('a bag without shots gets a starting recipe and no advice', () => {
    const n = next([shot(1, { bagId: 'old', grindSetting: 13 })]);
    expect(n).toMatchObject({ advice: null, judged: null, start: 'bean' });
    expect(n.recommendation).toMatchObject({ grindSetting: 13, brewTimeSecMin: 27, brewTimeSecMax: 32 });
  });
  it('does not judge a shot from before the dial change', () => {
    const reset: Grinder = { ...grinder, dialResetAt: shot(2).createdAt };
    expect(next([shot(1)], { grinders: [reset] })).toMatchObject({ judged: null, start: 'none' });
  });
  it('a stop offer does not change the recipe until it is accepted', () => {
    const thin = [shot(1, { tasteTags: ['balanced'], strength: 'thin' })];
    const offered = next(thin);
    expect(offered.advice?.stopOffer).toEqual({ from: 28, to: 26 });
    expect(offered.recommendation.stopAtGrams).toBe(28);
    expect(next(thin, { bean: { ...bean, acceptedStopGrams: 26 } }).recommendation)
      .toMatchObject({ stopAtGrams: 26, brewTimeSecMin: 26, brewTimeSecMax: 30 });
  });
  it('adds the stage only while a dial-in of this bag is active', () => {
    const session: DialInSession = {
      id: 'd', userId: 'u', bagId: 'bag', status: 'active', startedAt: '', completedAt: null, bestShotId: null,
    };
    const shots = [shot(2, { dialInSessionId: 'd' }), shot(1, { dialInSessionId: 'd' })];
    const n = next(shots, { sessions: [session] });
    expect(n.sessionShots.map((s) => s.id)).toEqual(['s1', 's2']);
    expect(n.advice?.dialIn).toMatchObject({ shotIndex: 2 });
    expect(next(shots, { sessions: [{ ...session, status: 'dialed-in' }] }).advice?.dialIn).toBeNull();
    expect(next(shots, { sessions: [{ ...session, bagId: 'other' }] }).advice?.dialIn).toBeNull();
  });
  it('puts the lead reason first', () => {
    expect(next([shot(1)], { leadReason: 'שקית חדשה' }).recommendation.reasons[0]).toBe('שקית חדשה');
  });
});

describe('repeatShot', () => {
  it('keeps the normal stop and range, not those of the repeated shot', () => {
    const base = next([shot(1)]).recommendation;
    const old = shot(1, { grindSetting: 11, doseGrams: 16.2, brewTimeSec: 41, yieldStopGrams: 33 });
    expect(repeatShot(old, base, 'x')).toMatchObject({
      grindSetting: 11, doseGrams: 16.2, stopAtGrams: 28, brewTimeSecMin: 27, brewTimeSecMax: 32, reasons: ['x'],
    });
  });
});
````

- [ ] **Step 2: Run them to see them fail**

```bash
npx vitest run nextShot
```

Expected: FAIL. 7 of the 8 tests fail, because the old `nextShot.ts` takes other arguments.

- [ ] **Step 3: Implement**

Create `src/services/beanNotes.ts`:

````ts
import type { Bag, Bean, Shot } from '../domain/types';
import { daysSince } from './dates';
import { AGED_DEADLINE_DAYS, AGED_OPTIMAL_DAYS, resolveRoastType } from './freshness';
import { analyzable } from './shotFilter';

// הערות על מצב הפולים, לפי השעון שהם נמדדים בו, ומה שנכתב עליהם ביומן
export function beanNotes(bean: Bean, bag: Bag, shots: Shot[]): string[] {
  const notes: string[] = [];
  const roastAge = daysSince(bag.roastDate);
  const openAge = daysSince(bag.openDate);

  if (resolveRoastType(bean.roastType, bag.roastDate, bag.openDate) === 'aged') {
    if (openAge !== null) {
      if (openAge <= AGED_OPTIMAL_DAYS) {
        notes.push(`השקית נפתחה לפני ${openAge} ימים — בתוך חלון השימוש המיטבי (עד ${AGED_OPTIMAL_DAYS} יום מהפתיחה).`);
      } else if (openAge < AGED_DEADLINE_DAYS) {
        notes.push(`${openAge} ימים מהפתיחה — הטעם מתחיל לרדת. הדד-ליין ביום ${AGED_DEADLINE_DAYS}.`);
      } else {
        notes.push(`עברו ${openAge} ימים מהפתיחה — מעבר לדד-ליין. הארומטים כבר דהו.`);
      }
    }
    if (roastAge !== null) {
      notes.push(`הקלייה בת ${roastAge} ימים, אבל הפולים סומנו כקלייה ישנה: הגזים יצאו מזמן, והזמן שנמדד הוא מהפתיחה.`);
    }
  } else {
    if (roastAge !== null) {
      if (roastAge < 5) {
        notes.push(`הפולים בני ${roastAge} ימים בלבד — עדיין משחררים CO₂. צפה לקרמה תוססת ולזרימה לא יציבה.`);
      } else if (roastAge > 30) {
        notes.push(`עברו ${roastAge} ימים מהקלייה — הפולים מאבדים גזים וטעם, והזמן נוטה להתקצר.`);
      } else {
        notes.push(`הפולים בני ${roastAge} ימים — בחלון הטריות האידיאלי לאספרסו (5–30 יום).`);
      }
    }
    if (openAge !== null && openAge > 21) {
      notes.push(`השקית פתוחה כבר ${openAge} ימים — חמצון מואץ. שקול לסיים אותה בקרוב.`);
    }
  }

  const noted = analyzable(shots)
    .filter((s) => s.beanId === bean.id && s.notes.trim().length > 0)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 2);
  for (const s of noted) {
    notes.push(`מהיומן שלך (${new Date(s.createdAt).toLocaleDateString('he-IL')}): "${s.notes}"`);
  }
  return notes;
}
````

Change `src/services/nextShot.ts`:

````diff
diff --git a/src/services/nextShot.ts b/src/services/nextShot.ts
--- a/src/services/nextShot.ts
+++ b/src/services/nextShot.ts
@@ -1,144 +1,132 @@
 import type {
   AiAdvice, Bag, Bean, DialInSession, Grinder, Shot, ShotRecommendation, UserProfile,
 } from '../domain/types';
-import { aiRecommend } from './aiEngine';
-import { computeAgingSlope, computeRepeatability } from './aging';
-import { daysSince, recommendShot } from './recommendation';
-import { computeTargetWindow } from './targetWindow';
+import { beanNotes } from './beanNotes';
+import { newestFirst } from './coffee/consistency';
+import { decide } from './coffee/decide';
+import { dialInState, sessionRecipe } from './coffee/dialIn';
+import { explain, rangeText } from './coffee/explain';
+import { sameNumbering } from './coffee/grinderResponse';
+import { round1 } from './coffee/measurements';
+import { startRecipe, type StartSource } from './coffee/start';
+import { timerRange, type Target } from './coffee/target';
+import { analyzable } from './shotFilter';
 
 // ============================================================
-// "ההמלצה לשוט הבא" — מקור אחד
+// "ההמלצה לשוט הבא" — מקור אחד לכל המסכים
 // ============================================================
-// שלושה מסכים שואלים את אותה שאלה: מסך הבית, שלב ההכנה בשוט חדש, וה"מה
-// עכשיו" של השוט האחרון ביומן. עד עכשיו כל אחד הרכיב אותה בעצמו, וזה
-// נשבר בכל פעם מחדש: מסך אחד קרא המלצה שמורה בזמן שאחר חישב חי, ומסך
-// השוט קרא ל-recommendShot בלי הקשר הכיול — ולכן נתן טחינה 9 בזמן ששני
-// המסכים האחרים אמרו "הקטן Yield ב-1 גרם".
-//
-// כאן ההרכבה נעשית פעם אחת: המלצת הבסיס הסטטיסטית, ומעליה — כשיש כיול
-// פעיל לשקית הזו — יעדי הכיול, שגוברים על הממוצע. שני מקורות מספרים על
-// אותו מסך זו סתירה; שני מסכים עם מספרים שונים זה באג.
+// מסך הבית, שלב ההכנה, השמירה והשוט האחרון ביומן שואלים את אותה שאלה, ולכן
+// כולם קוראים לכאן. ההמלצה מחושבת תמיד מהיומן כמו שהוא עכשיו: מה שנשמר עם
+// השוט הוא תיעוד של מה שנאמר, לא מקור.
 
 export interface NextShot {
   recommendation: ShotRecommendation;
-  // ההמלצה המלאה של המוח בתוך כיול פעיל. null כשאין כיול על השקית הזו.
-  dialInAdvice: AiAdvice | null;
+  advice: AiAdvice | null; // null = אין עדיין שוט לשפוט בשקית הזו
+  judged: Shot | null; // השוט שההמלצה נשענת עליו
+  start: StartSource | null; // מאיפה נלקחה נקודת הפתיחה כשאין שוט לשפוט
   session: DialInSession | null;
   sessionShots: Shot[]; // מהישן לחדש
 }
 
+const START_TEXT: Record<StartSource, string> = {
+  recipe: 'פולים מוכרים: מתחילים מהטחינה ומהטמפרטורה של המתכון המאושר שלהם.',
+  bean: 'פולים מוכרים בלי מתכון מאושר: מתחילים מהטחינה האחרונה שעבדה בהם.',
+  grinder: 'פולים חדשים: מתחילים מהדרגה שהמטחנה עומדת עליה, והזמן של השוט הראשון יכוון.',
+  none: 'אין עדיין שוטים על המטחנה הזו. התחל מאמצע הסקאלה, והזמן של השוט הראשון יכוון.',
+};
+
+function range(t: Target): Pick<ShotRecommendation, 'brewTimeSecMin' | 'brewTimeSecMax'> {
+  const r = timerRange(t);
+  return { brewTimeSecMin: Math.round(r.min), brewTimeSecMax: Math.round(r.max) };
+}
+
 export function nextShotRecommendation(p: {
   user: UserProfile;
   bean: Bean;
   bag: Bag;
-  shots: Shot[]; // כל השוטים, מהחדש לישן
+  bags: Bag[];
+  shots: Shot[];
   grinders: Grinder[];
   sessions: DialInSession[];
   grinderId?: string;
-  doseGrams?: number;
-  // שורת הסבר שנדחפת לראש הנימוקים (למשל "עברת לשקית חדשה")
-  leadReason?: string | null;
+  leadReason?: string | null; // שורת הסבר בראש הנימוקים ("עברת לשקית חדשה")
 }): NextShot {
-  const { user, bean, bag, shots, grinders, sessions } = p;
-  const lastShot = shots[0];
-  const defaultGrinder = grinders.find((g) => g.isDefault) ?? grinders[0];
-  const gId = p.grinderId ?? lastShot?.grinderId ?? defaultGrinder?.id;
+  const { user, bean, bag, bags, grinders } = p;
+  const shots = [...p.shots].sort(newestFirst);
+  const defaultGrinder = grinders.find((x) => x.isDefault) ?? grinders[0];
+  const grinder = grinders.find((x) => x.id === (p.grinderId ?? shots[0]?.grinderId))
+    ?? defaultGrinder;
 
-  const base = recommendShot({
-    user,
-    bean,
-    bag,
-    beanShots: shots.filter((s) => s.beanId === bean.id),
-    grinderShots: shots.filter((s) => s.beanId === bean.id && s.grinderId === gId),
-    doseGrams: p.doseGrams,
-    grinder: grinders.find((g) => g.id === gId),
-    lastGrinderShot: shots.find((s) => s.grinderId === gId),
-  });
-
-  // הכיול שייך לשקית, לא למשתמש: סשן פעיל של שקית אחרת לא אמור לשנות
-  // את המספרים של זו שמכינים ממנה עכשיו.
-  const session = sessions.find((s) => s.status === 'active' && s.bagId === bag.id) ?? null;
+  const session = p.sessions.find((s) => s.status === 'active' && s.bagId === bag.id) ?? null;
   const sessionShots = session
-    ? shots
-        .filter((s) => s.dialInSessionId === session.id)
-        .slice()
-        .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
+    ? shots.filter((s) => s.dialInSessionId === session.id).reverse()
     : [];
-  const sessionLast = sessionShots[sessionShots.length - 1] ?? null;
 
-  // מחושב חי ולא נקרא מ-aiAdvice שנשמר: המלצה שמורה היא צילום רגע, והיא
-  // לא יודעת ששוט סומן כלא-מייצג מאז, שתועדה חניקה או שהמנוע התעדכן.
-  let dialInAdvice: AiAdvice | null = null;
-  if (session && sessionLast) {
-    const sgId = sessionLast.grinderId;
-    const beanHistory = shots
-      .filter((s) => s.beanId === bean.id && s.grinderId === sgId)
-      .slice()
-      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
-    const roastAge = daysSince(bag.roastDate);
-    const bagShots = shots.filter((s) => s.bagId === bag.id);
-    try {
-      dialInAdvice = aiRecommend({
-        lastShot: sessionLast,
-        beanShots: beanHistory,
-        grinder: grinders.find((g) => g.id === sgId),
-        roastAgeDays: roastAge,
-        targetWindow: computeTargetWindow({
-          roastLevel: bean.roastLevel,
-          roastAgeDays: roastAge,
-          beanShots: beanHistory,
-        }),
-        dialIn: { session, sessionShots },
-        prepSpread: computeRepeatability(bagShots, [bag], computeAgingSlope(bagShots, [bag])),
-      });
-    } catch {
-      dialInAdvice = sessionLast.aiAdvice ?? null; // מוטב המלצה ישנה מכרטיס ריק
-    }
-  }
+  const lead = p.leadReason ? [p.leadReason] : [];
+  const notes = beanNotes(bean, bag, shots);
+  const basedOnShots = analyzable(shots).filter((s) => s.beanId === bean.id).length;
 
-  const withLead = p.leadReason
-    ? { ...base, reasons: [p.leadReason, ...base.reasons] }
-    : base;
+  // שוט שהוצא מהחישוב לא נשפט: ממשיכים מהאחרון שכן מייצג את השקית
+  const judged = grinder
+    ? shots.find((s) => s.bagId === bag.id && s.grinderId === grinder.id && !s.excluded
+      && sameNumbering(grinder, s.createdAt)) ?? null
+    : null;
 
-  const state = dialInAdvice?.dialIn ?? null;
-  if (!state || !dialInAdvice) {
-    return { recommendation: withLead, dialInAdvice: null, session, sessionShots };
+  if (!judged || !grinder) {
+    const start = startRecipe({ user, bean, shots, grinder });
+    return {
+      recommendation: {
+        doseGrams: start.dose,
+        yieldGrams: start.expectedFinal,
+        stopAtGrams: start.stop,
+        ...range(start.target),
+        ratio: start.dose > 0 ? round1(start.expectedFinal / start.dose) : 0,
+        grindSetting: start.grind,
+        machineTemp: start.temp,
+        confidence: start.source === 'recipe' ? 'medium' : start.source === 'bean' ? 'low' : 'rules',
+        basedOnShots,
+        reasons: [
+          ...lead, START_TEXT[start.source],
+          `עצור ב-${start.stop} גרם. המטרה: ${rangeText(start.target)} שניות.`,
+        ],
+        beanNotes: notes,
+      },
+      advice: null, judged: null, start: start.source, session, sessionShots,
+    };
   }
 
-  // יעדי הכיול גוברים על הממוצע. הטפטוף שנמדד נשמר — רק היעד שהוא
-  // נגזר ממנו מתחלף.
-  const t = dialInAdvice.targets;
-  const drip = withLead.stopAtGrams !== null ? withLead.yieldGrams - withLead.stopAtGrams : null;
+  const decision = decide({ shot: judged, shots, user, bean, bag, bags, grinder });
+  const recipe = session ? sessionRecipe({ shot: judged, sessionShots, user, bean, grinder }) : null;
+  const dialIn = session ? dialInState({ decision, recipe, session, sessionShots }) : null;
+  const advice = explain({ decision, shot: judged, grinder, dialIn });
+  const { next } = decision;
   return {
     recommendation: {
-      ...withLead,
-      doseGrams: t.doseGrams,
-      yieldGrams: t.yieldGrams,
-      grindSetting: t.grindSetting,
-      stopAtGrams: drip !== null ? Math.round((t.yieldGrams - drip) * 10) / 10 : null,
-      // מעוגל כמו ב-recommendShot — אחרת מסך אחד הציג 1:1.9 והשני 1:1.8625
-      ratio: t.doseGrams > 0
-        ? Math.round((t.yieldGrams / t.doseGrams) * 10) / 10
-        : withLead.ratio,
-      machineTemp: t.machineTemp ?? withLead.machineTemp,
-      // שורת "🧠 מוח ה-AI" של הבסיס מוסרת: recommendShot מריץ את המוח
-      // בעץ ההחלטה היומיומי, בלי הקשר הכיול, ולכן היא אמרה "טחן גס יותר
-      // 8.5 ← 9" בדיוק מתחת להוראת הכיול שאמרה "הקטן Yield". שתי הוראות
-      // סותרות באותה מגירה. בכיול, קול הכיול הוא הקול היחיד.
-      reasons: [
-        `${state.phaseLabel}: המספרים כאן הם יעד הכיול, לא ממוצע ההיסטוריה. ${dialInAdvice.instruction}`,
-        // גם האזהרות מוחלפות: אלה של הבסיס נולדו מאותו ניתוח חסר-הקשר.
-        // ושורת הטפטוף של הבסיס יורדת כי היא חושבה מול ה-Yield של הבסיס
-        // ("עצור ב-27.1") בזמן שיעד הכיול הוא אחר ("עצור ב-26.1") —
-        // ההוראה של הכיול ממילא כוללת את נקודת העצירה הנכונה.
-        ...withLead.reasons.filter(
-          (r) => !r.startsWith('🧠') && !r.startsWith('⚠️') && !r.startsWith('הטפטוף הממוצע'),
-        ),
-        ...dialInAdvice.warnings.map((w) => `⚠️ ${w}`),
-      ],
+      doseGrams: next.dose,
+      yieldGrams: next.expectedFinal,
+      stopAtGrams: next.stop,
+      ...range(decision.basis.target),
+      ratio: next.dose > 0 ? round1(next.expectedFinal / next.dose) : 0,
+      grindSetting: next.grind,
+      machineTemp: next.temp,
+      confidence: decision.confidence.level,
+      basedOnShots,
+      reasons: [...lead, `${advice.diagnosis} ${advice.instruction}`, ...(advice.basis ?? []), ...advice.confidenceReasons],
+      beanNotes: notes,
     },
-    dialInAdvice,
-    session,
-    sessionShots,
+    advice, judged, start: null, session, sessionShots,
+  };
+}
+
+// חזרה על הגדרות של שוט קיים (שוט מהיר, מתכון שמור). העצירה והטווח נשארים
+// הרגילים: זמן של שוט אחד אינו יעד
+export function repeatShot(shot: Shot, base: ShotRecommendation, reason: string): ShotRecommendation {
+  return {
+    ...base,
+    doseGrams: shot.doseGrams,
+    ratio: shot.doseGrams > 0 ? round1(base.yieldGrams / shot.doseGrams) : base.ratio,
+    grindSetting: shot.grindSetting,
+    machineTemp: shot.machineTemp,
+    reasons: [reason],
   };
 }
````

Change `src/ui/HomeScreen.tsx`:

````diff
diff --git a/src/ui/HomeScreen.tsx b/src/ui/HomeScreen.tsx
--- a/src/ui/HomeScreen.tsx
+++ b/src/ui/HomeScreen.tsx
@@ -115,6 +115,7 @@ export function HomeScreen({ navigate }: { navigate: (s: Screen) => void }) {
         user,
         bean: activeBagBean,
         bag: activeBag,
+        bags,
         shots,
         grinders,
         sessions: dialInSessions,
@@ -126,7 +127,7 @@ export function HomeScreen({ navigate }: { navigate: (s: Screen) => void }) {
     : null;
 
   const recommendation = next?.recommendation ?? null;
-  const dialInAdvice = next?.dialInAdvice ?? null;
+  const dialInAdvice = next?.session ? next.advice : null;
   const dialInState = dialInAdvice?.dialIn ?? null;
   const dialInBean = next?.session ? activeBagBean : null;
   const dialInShots = next?.sessionShots ?? [];
@@ -432,8 +433,8 @@ export function HomeScreen({ navigate }: { navigate: (s: Screen) => void }) {
                   </span>
                   <span className="dial-in-count">שוט {dialInState.shotIndex}</span>
                 </div>
-                <ol className="dial-in-track" aria-label={`שלב ${dialInState.phaseStep} מתוך 4`}>
-                  {[1, 2, 3, 4].map((n) => (
+                <ol className="dial-in-track" aria-label={`שלב ${dialInState.phaseStep} מתוך 3`}>
+                  {[1, 2, 3].map((n) => (
                     <li
                       key={n}
                       className={
````

Change `src/ui/NewShotScreen.tsx`:

````diff
diff --git a/src/ui/NewShotScreen.tsx b/src/ui/NewShotScreen.tsx
--- a/src/ui/NewShotScreen.tsx
+++ b/src/ui/NewShotScreen.tsx
@@ -368,11 +368,11 @@ export function NewShotScreen({ navigate }: { navigate: (s: Screen) => void }) {
       user,
       bean: selectedBean,
       bag: selectedBag,
+      bags,
       shots,
       grinders,
       sessions,
       grinderId: gId,
-      doseGrams: parseFloat(dose) || user.defaultDoseGrams,
     }).recommendation;
     setRecommendation(rec);
     // דרגת הטחינה בשלב התוצאות: ברירת מחדל = הדרגה שהוזנה בפועל בשוט
````

- [ ] **Step 4: Run the type check and all tests together**

```bash
npx tsc -b & npm test; wait $!
```

Expected: no type errors, 329 tests passed, 1 skipped.

- [ ] **Step 5: Commit**

```bash
git add src/services/nextShot.test.ts src/services/beanNotes.ts src/services/nextShot.ts src/ui/HomeScreen.tsx src/ui/NewShotScreen.tsx
git commit -m "feat: ההמלצה לשוט הבא עוברת למנוע החדש" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

---

### Task 5: The new shot form

Section 3 of the design. The stop weight is required, with a "did not measure" option. Impossible values block saving and unusual ones need a second tap. Quick repeat no longer copies measurements, taste or rating. Strength and flow are one-tap questions, and "compared with the previous shot" names that shot.

**Files:**
- Create: `src/services/shotForm.ts`, `src/ui/ShotInputs.tsx`
- Modify: `src/services/coffee/measurements.ts`, `src/ui/NewShotScreen.tsx`, `src/ui/components.tsx`, `src/ui/labels.ts`
- Test: `src/services/shotForm.test.ts`

**Interfaces:**
- Consumes: `validateMeasurements` (part 1), `nextShotRecommendation`, `repeatShot` (Task 4)
- Produces: `checkShot(fields: ShotFields, { usualDose, rating, choked, excluded? }): ShotCheck` with `missing`, `errors`, `warnings`
- Produces: `parseNumber(text: string): number | null`
- Produces: `<WeightFields>`, `<StrengthAndFlow>`, `<ShotCheckMessages check asking />` in `ui/ShotInputs.tsx`
- Produces: `STRENGTH_LABELS`, `FLOW_LABELS`, `confidenceText(advice)` in `ui/labels.ts`
- Produces: `<VsPreviousPicker previous={Shot | null} />`

- [ ] **Step 1: Write the failing tests**

Create `src/services/shotForm.test.ts`:

````ts
import { describe, expect, it } from 'vitest';
import { checkShot, parseNumber, type ShotFields } from './shotForm';

const fields: ShotFields = { dose: '16', stop: '28', stopNotMeasured: false, final: '32', time: '29', grind: '9.5' };
const check = (over: Partial<ShotFields> = {}, p: Partial<Parameters<typeof checkShot>[1]> = {}) =>
  checkShot({ ...fields, ...over }, { usualDose: 16, rating: 9, choked: false, ...p });
const clean = { missing: [], errors: [], warnings: [] };

describe('checkShot', () => {
  it('a normal shot passes', () => expect(check()).toEqual(clean));
  it('asks for every empty field', () => {
    expect(check({ dose: '', stop: '', final: '', time: '', grind: '' }, { rating: 0 }).missing)
      .toEqual(['גרם נכנס', 'משקל בעצירה', 'משקל סופי בכוס', 'זמן חליטה', 'דרגת טחינה', 'דירוג אישי']);
  });
  it('"not measured" replaces the stop weight, even when a number was left behind', () => {
    expect(check({ stop: '', stopNotMeasured: true })).toEqual(clean);
    expect(check({ stop: '50', stopNotMeasured: true })).toEqual(clean);
  });
  it('zero or below is a mistake, not a missing field', () => {
    const r = check({ time: '0', dose: '-1' });
    expect(r.missing).toEqual([]);
    expect(r.errors).toHaveLength(2);
  });
  it('a stop above the final weight blocks', () => {
    expect(check({ stop: '33' }).errors).toHaveLength(1);
  });
  it('unlikely values only ask', () => {
    expect(check({ final: '37' })).toMatchObject({ errors: [], warnings: ['הטפטוף אחרי העצירה גדול מ-8 גרם'] });
    expect(check({ dose: '18.5' }).warnings).toHaveLength(1);
  });
  it('a choked shot needs dose and grind only', () => {
    expect(check({ stop: '', final: '', time: '' }, { choked: true, rating: 0 })).toEqual(clean);
    expect(check({ dose: '', grind: '' }, { choked: true }).missing).toEqual(['גרם נכנס', 'דרגת טחינה']);
  });
  it('an excluded shot needs no rating', () => expect(check({}, { rating: 0, excluded: true })).toEqual(clean));
  it('grind 0 is a real setting', () => expect(check({ grind: '0' })).toEqual(clean));
});

it('reads a decimal comma', () => expect(parseNumber('9,5')).toBe(9.5));
````

- [ ] **Step 2: Run them to see them fail**

```bash
npx vitest run shotForm
```

Expected: FAIL. `Cannot find module './shotForm'`.

- [ ] **Step 3: Implement**

Change `src/services/coffee/measurements.ts`:

````diff
diff --git a/src/services/coffee/measurements.ts b/src/services/coffee/measurements.ts
--- a/src/services/coffee/measurements.ts
+++ b/src/services/coffee/measurements.ts
@@ -20,7 +20,7 @@ export function median(xs: number[]): number {
 }
 
 // null כשהעצירה לא נמדדה, או כשהערך הישן אינו אפשרי
-export function measuredStop(s: Shot): number | null {
+export function measuredStop(s: Pick<Shot, 'yieldStopGrams' | 'yieldGrams'>): number | null {
   const stop = s.yieldStopGrams;
   return stop != null && stop > 0 && stop <= s.yieldGrams ? stop : null;
 }
@@ -35,7 +35,9 @@ export interface ShotMetrics {
   flow: number | null; // גרם לשנייה בזמן שהמשאבה עבדה
 }
 
-export function shotMetrics(s: Shot): ShotMetrics {
+export function shotMetrics(
+  s: Pick<Shot, 'doseGrams' | 'yieldStopGrams' | 'yieldGrams' | 'brewTimeSec'>,
+): ShotMetrics {
   const stop = measuredStop(s);
   return {
     dose: s.doseGrams,
````

Create `src/services/shotForm.ts`:

````ts
import { validateMeasurements, type InputError, type InputWarning } from './coffee/measurements';

// בדיקת הטופס לפני שמירה — אותה בדיקה בשוט חדש ובעריכה.
// missing ו-errors חוסמים שמירה, warnings מבקשים אישור.

export interface ShotFields {
  dose: string;
  stop: string;
  stopNotMeasured: boolean;
  final: string;
  time: string;
  grind: string;
}

export interface ShotCheck {
  missing: string[];
  errors: string[];
  warnings: string[];
}

export function parseNumber(text: string): number | null {
  const n = Number.parseFloat(text.replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

const MISSING: Record<Exclude<InputError, 'stop-above-final'>, { field: keyof ShotFields; name: string }> = {
  'dose-missing': { field: 'dose', name: 'גרם נכנס' },
  'stop-missing': { field: 'stop', name: 'משקל בעצירה' },
  'final-missing': { field: 'final', name: 'משקל סופי בכוס' },
  'time-missing': { field: 'time', name: 'זמן חליטה' },
};

const WARNING: Record<InputWarning, string> = {
  'drip-high': 'הטפטוף אחרי העצירה גדול מ-8 גרם',
  'time-short': 'הזמן קצר מ-8 שניות',
  'time-long': 'הזמן ארוך מ-70 שניות',
  'ratio-low': 'בכוס יש פחות גרם ממה שנכנס',
  'ratio-high': 'בכוס יש יותר מפי ארבעה ממה שנכנס',
  'dose-unusual': 'המנה רחוקה ביותר מ-2 גרם מהרגיל',
};

export function checkShot(
  f: ShotFields, p: { usualDose: number; rating: number; choked: boolean; excluded?: boolean },
): ShotCheck {
  const missing: string[] = [];
  const errors: string[] = [];
  const noGrind = parseNumber(f.grind) === null;

  // שוט חנוק לא נמדד: המידע שלו הוא המנה והטחינה
  if (p.choked) {
    if (!((parseNumber(f.dose) ?? 0) > 0)) missing.push('גרם נכנס');
    if (noGrind) missing.push('דרגת טחינה');
    return { missing, errors, warnings: [] };
  }

  const result = validateMeasurements({
    dose: parseNumber(f.dose), stop: parseNumber(f.stop), stopNotMeasured: f.stopNotMeasured,
    final: parseNumber(f.final), time: parseNumber(f.time),
  }, p.usualDose);
  for (const e of result.errors) {
    if (e === 'stop-above-final') {
      errors.push('המשקל בעצירה גבוה מהמשקל הסופי. אחרי העצירה הכוס רק מתמלאת.');
      continue;
    }
    const { field, name } = MISSING[e];
    // שדה מלא עם אפס או מינוס הוא טעות, לא שדה חסר
    if (String(f[field]).trim() === '') missing.push(name);
    else errors.push(`${name}: צריך מספר גדול מאפס.`);
  }
  if (noGrind) missing.push('דרגת טחינה');
  if (p.rating === 0 && !p.excluded) missing.push('דירוג אישי');
  return { missing, errors, warnings: result.warnings.map((w) => WARNING[w]) };
}
````

Change `src/ui/NewShotScreen.tsx`:

````diff
diff --git a/src/ui/NewShotScreen.tsx b/src/ui/NewShotScreen.tsx
--- a/src/ui/NewShotScreen.tsx
+++ b/src/ui/NewShotScreen.tsx
@@ -3,19 +3,22 @@ import { useLiveQuery } from 'dexie-react-hooks';
 import { db } from '../db/database';
 import { bagRepo, dialInRepo, shotRepo } from '../db/repositories';
 import { confidenceLabel } from '../services/recommendation';
-import { nextShotRecommendation } from '../services/nextShot';
+import { nextShotRecommendation, repeatShot } from '../services/nextShot';
+import { checkShot, parseNumber } from '../services/shotForm';
+import { shotMetrics } from '../services/coffee/measurements';
 import { aiRecommend, type AiAdvice } from '../services/aiEngine';
 import { DIAL_IN_DEFAULT_YIELD } from '../services/dialInEngine';
 import { computeAgingSlope, computeRepeatability } from '../services/aging';
 import { computeTargetWindow } from '../services/targetWindow';
 import { analyzable } from '../services/shotFilter';
 import type {
-  Bag, DialInSession, MachineTempSetting, QualityLevel, Shot, ShotRecommendation, TasteTag,
+  Bag, DialInSession, FlowSeen, MachineTempSetting, QualityLevel, Shot, ShotRecommendation, Strength, TasteTag,
 } from '../domain/types';
 import { Chips, CountUp, DialInLadder, Field, RatingPicker, ScreenSkeleton, StatTile, VsPreviousPicker } from './components';
 import { QUALITY_LABELS, TASTE_LABELS, TEMP_LABELS } from './labels';
 import { BoltIcon, BrainIcon, BulbIcon, CheckIcon, ChevronDownIcon, ClipboardIcon, CupIcon, PlusIcon, SaveIcon, StarIcon, TargetIcon, TimerIcon, TrophyIcon, WarnIcon } from './icons';
 import { Celebration } from './Celebration';
+import { ShotCheckMessages, StrengthAndFlow, WeightFields } from './ShotInputs';
 import type { Screen } from '../App';
 
 type Step = 'setup' | 'brew' | 'results' | 'coach';
@@ -54,7 +57,7 @@ function beep(times: number, freq: number) {
 
 const TASTE_OPTIONS = (Object.entries(TASTE_LABELS) as [TasteTag, string][]).map(
   ([value, label]) => ({ value, label }),
-);
+).filter((o) => o.value !== 'watery'); // "מימי" נרשם עכשיו בשאלת העוצמה
 const QUALITY_OPTIONS = (Object.entries(QUALITY_LABELS) as [QualityLevel, string][]).map(
   ([value, label]) => ({ value, label }),
 );
@@ -64,13 +67,13 @@ export function NewShotScreen({ navigate }: { navigate: (s: Screen) => void }) {
     const [user, beans, bags, shots, machines, grinders, sessions] = await Promise.all([
       db.users.toArray().then((u) => u[0]),
       db.beans.filter((b) => !b.archived).toArray(),
-      db.bags.filter((b) => !b.finished).toArray(),
+      db.bags.toArray(),
       db.shots.orderBy('createdAt').reverse().toArray(),
       db.machines.toArray(),
       db.grinders.toArray(),
       db.dialInSessions.toArray(),
     ]);
-    return { user, beans, bags, shots, machines, grinders, sessions };
+    return { user, beans, allBags: bags, bags: bags.filter((b) => !b.finished), shots, machines, grinders, sessions };
   });
 
   const [step, setStep] = useState<Step>('setup');
@@ -86,6 +89,7 @@ export function NewShotScreen({ navigate }: { navigate: (s: Screen) => void }) {
 
   // תוצאות
   const [yieldStop, setYieldStop] = useState(''); // גרם בעצירה בפועל
+  const [stopNotMeasured, setStopNotMeasured] = useState(false);
   const [yieldGrams, setYieldGrams] = useState(''); // גרם סופי אחרי טפטוף
   const [brewTime, setBrewTime] = useState('');
   const [quick, setQuick] = useState(false); // מצב "שוט מהיר"
@@ -99,6 +103,10 @@ export function NewShotScreen({ navigate }: { navigate: (s: Screen) => void }) {
   const [portafilterType, setPortafilterType] = useState('Bottomless');
   const [tasteTags, setTasteTags] = useState<TasteTag[]>([]);
   const [tasteOther, setTasteOther] = useState('');
+  const [strength, setStrength] = useState<Strength | null>(null);
+  const [flowSeen, setFlowSeen] = useState<FlowSeen | null>(null);
+  // החריגים שהמשתמש כבר ראה. שינוי במספרים מבקש אישור מחדש
+  const [seenWarnings, setSeenWarnings] = useState('');
   const [body, setBody] = useState<QualityLevel | null>(null);
   const [crema, setCrema] = useState<QualityLevel | null>(null);
   const [aftertaste, setAftertaste] = useState<QualityLevel | null>(null);
@@ -192,6 +200,7 @@ export function NewShotScreen({ navigate }: { navigate: (s: Screen) => void }) {
           setBody(d.body ?? null); setCrema(d.crema ?? null);
           setAftertaste(d.aftertaste ?? null); setNotes(d.notes ?? ''); setRating(d.rating ?? 0);
           setVsPrevious(d.vsPrevious ?? null);
+          setStopNotMeasured(!!d.stopNotMeasured); setStrength(d.strength ?? null); setFlowSeen(d.flowSeen ?? null);
           // טיוטה עם נתוני עומק — פותחים את מגירת הפירוט כדי שלא "ייעלמו"
           if (d.body || d.crema || d.aftertaste) setShowTasteDetail(true);
           // ציוד ששונה מברירת המחדל — פותחים את מגירת הציוד כדי שהשינוי לא "ייעלם"
@@ -220,6 +229,7 @@ export function NewShotScreen({ navigate }: { navigate: (s: Screen) => void }) {
       savedAt: Date.now(), step, beanId, bagId, grinderId, dose, recommendation,
       yieldStop, yieldGrams, brewTime, quick, choked, grindSetting, temp, basketType,
       portafilterType, tasteTags, tasteOther, body, crema, aftertaste, notes, rating, vsPrevious,
+      stopNotMeasured, strength, flowSeen,
     }));
   });
 
@@ -257,7 +267,7 @@ export function NewShotScreen({ navigate }: { navigate: (s: Screen) => void }) {
   }, [step]);
 
   if (!data) return <ScreenSkeleton cards={2} tiles={0} />;
-  const { user, beans, bags, shots, machines, grinders, sessions } = data;
+  const { user, beans, allBags, bags, shots, machines, grinders, sessions } = data;
   const machine = machines.find((m) => m.isDefault) ?? machines[0];
 
   const beanBags = bags.filter((b) => b.beanId === beanId);
@@ -265,6 +275,8 @@ export function NewShotScreen({ navigate }: { navigate: (s: Screen) => void }) {
   const selectedBag = bags.find((b) => b.id === bagId);
   const selectedGrinder = grinders.find((g) => g.id === grinderId);
   const lastShot = shots[0];
+  // "לעומת הקודם" משווה מול השוט הקודם באותה שקית, וכך גם המנוע קורא אותו
+  const previousInBag = shots.find((s) => s.bagId === bagId) ?? null;
 
   // ---- כיול צפוי ----
   // הסשן עצמו נפתח בשמירת השוט הראשון, אבל ההודעה צריכה להגיע לפני:
@@ -281,31 +293,31 @@ export function NewShotScreen({ navigate }: { navigate: (s: Screen) => void }) {
     ? shots.find((s) => s.beanId === beanId && s.favorite) ?? null
     : null;
 
+  const currentGrinderId = grinderId || (grinders.find((g) => g.isDefault) ?? grinders[0])?.id;
+
+  function recommendationFor(bean: typeof selectedBean, bag: Bag | undefined, gId: string | undefined) {
+    if (!bean || !bag || !user) return null;
+    return nextShotRecommendation({
+      user, bean, bag, bags: allBags, shots, grinders, sessions, grinderId: gId,
+    }).recommendation;
+  }
+
+  function applySettings(s: Shot) {
+    setGrinderId(s.grinderId);
+    setDose(String(s.doseGrams));
+    setGrindSetting(String(s.grindSetting));
+    setTemp(s.machineTemp);
+    setBasketType(s.basketType);
+    setPortafilterType(s.portafilterType);
+  }
+
+  // מתכון שמור מחזיר הגדרות בלבד. המדידות של השוט הבא נמדדות מחדש
   function applyRecipe() {
-    if (!recipeShot) return;
-    setGrinderId(recipeShot.grinderId);
-    setDose(String(recipeShot.doseGrams));
-    setGrindSetting(String(recipeShot.grindSetting));
-    setTemp(recipeShot.machineTemp);
-    setBasketType(recipeShot.basketType);
-    setPortafilterType(recipeShot.portafilterType);
-    setYieldGrams(String(recipeShot.yieldGrams));
-    setRecommendation({
-      doseGrams: recipeShot.doseGrams,
-      yieldGrams: recipeShot.yieldGrams,
-      stopAtGrams: recipeShot.yieldStopGrams ?? Math.round((recipeShot.yieldGrams - 3.5) * 10) / 10,
-      brewTimeSecMin: Math.max(1, recipeShot.brewTimeSec - 2),
-      brewTimeSecMax: recipeShot.brewTimeSec + 2,
-      ratio: Math.round((recipeShot.yieldGrams / recipeShot.doseGrams) * 10) / 10,
-      grindSetting: recipeShot.grindSetting,
-      machineTemp: recipeShot.machineTemp,
-      confidence: 'high',
-      basedOnShots: 1,
-      reasons: [
-        `⭐ המתכון השמור שלך מ-${new Date(recipeShot.createdAt).toLocaleDateString('he-IL')} (דירוג ${recipeShot.rating}/10). חזור עליו במדויק.`,
-      ],
-      beanNotes: recipeShot.notes ? [`מהמתכון: "${recipeShot.notes}"`] : [],
-    });
+    const base = recommendationFor(selectedBean, selectedBag, recipeShot?.grinderId);
+    if (!recipeShot || !base) return;
+    applySettings(recipeShot);
+    setRecommendation(repeatShot(recipeShot, base,
+      `המתכון השמור שלך מ-${new Date(recipeShot.createdAt).toLocaleDateString('he-IL')} (דירוג ${recipeShot.rating}/10): אותה טחינה, מנה וטמפרטורה.`));
     goStep('brew');
   }
 
@@ -313,84 +325,58 @@ export function NewShotScreen({ navigate }: { navigate: (s: Screen) => void }) {
     if (!lastShot) return;
     setBeanId(lastShot.beanId);
     setBagId(lastShot.bagId);
-    setGrinderId(lastShot.grinderId);
-    setDose(String(lastShot.doseGrams));
-    setGrindSetting(String(lastShot.grindSetting));
-    setTemp(lastShot.machineTemp);
-    setBasketType(lastShot.basketType);
-    setPortafilterType(lastShot.portafilterType);
+    applySettings(lastShot);
   }
 
-  // שוט מהיר: כבר עשית dial-in והאספרסו זורם באותו טעם.
-  // משכפלים הכול מהשוט האחרון (כולל הטעם המסומן), נכנסים לטיימר העגול,
-  // ובתוצאות מזינים מחדש רק מה שנמדד בפועל: עצירה / סופי / זמן.
+  // שוט מהיר: אותן הגדרות, טופס קצר. שום מדידה, טעם או דירוג לא מועתקים —
+  // שמירה בלי להקליד הייתה רושמת את השוט הקודם כאילו נמדד שוב.
   function startQuickShot() {
-    if (!lastShot) return;
-    applyLastShot(); // פולים, שקית, מטחנה, מנה, טחינה, טמפרטורה, ציוד
-    setYieldStop(lastShot.yieldStopGrams != null ? String(lastShot.yieldStopGrams) : '');
-    setYieldGrams(String(lastShot.yieldGrams));
-    setTasteTags(lastShot.tasteTags);
-    setTasteOther(lastShot.tasteOther ?? '');
-    setBody(lastShot.body ?? null);
-    setCrema(lastShot.crema ?? null);
-    setAftertaste(lastShot.aftertaste ?? null);
-    setNotes(lastShot.notes ?? '');
-    setRating(lastShot.rating);
-    setBrewTime(''); // הזמן נקבע בטיימר (או בהזנה ידנית בתוצאות)
-    // המלצה לתצוגה בעמוד הטיימר — חזרה מדויקת על השוט האחרון
-    setRecommendation({
-      doseGrams: lastShot.doseGrams,
-      yieldGrams: lastShot.yieldGrams,
-      stopAtGrams: lastShot.yieldStopGrams ?? Math.round((lastShot.yieldGrams - 3.5) * 10) / 10,
-      brewTimeSecMin: Math.max(1, lastShot.brewTimeSec - 2),
-      brewTimeSecMax: lastShot.brewTimeSec + 2,
-      ratio: Math.round((lastShot.yieldGrams / lastShot.doseGrams) * 10) / 10,
-      grindSetting: lastShot.grindSetting,
-      machineTemp: lastShot.machineTemp,
-      confidence: 'high',
-      basedOnShots: 1,
-      reasons: [
-        `שוט מהיר — חזרה מדויקת על השוט האחרון (דירוג ${lastShot.rating}/10). תזמן והזן משקל בלבד; שנה טעם רק אם השתנה.`,
-      ],
-      beanNotes: [],
-    });
+    const base = lastShot && recommendationFor(
+      beans.find((b) => b.id === lastShot.beanId), bags.find((b) => b.id === lastShot.bagId), lastShot.grinderId,
+    );
+    if (!lastShot || !base) {
+      setRestoreWarning('הפולים או השקית של השוט האחרון כבר לא פתוחים. בחר פולים ושקית כדי להתחיל.');
+      return;
+    }
+    applyLastShot();
+    clearResults();
+    setRecommendation(repeatShot(lastShot, base,
+      `חזרה על ההגדרות של השוט האחרון (דירוג ${lastShot.rating}/10). את המשקלים, הזמן והטעם מזינים מחדש.`));
     setQuick(true);
     goStep('brew');
   }
 
-  function computeRecommendation() {
-    if (!selectedBean || !selectedBag || !user) return;
-    const gId = grinderId || (grinders.find((g) => g.isDefault) ?? grinders[0])?.id;
-    // אותה הרכבה בדיוק שמסך הבית מציג. קודם נקראה כאן recommendShot לבדה,
-    // בלי הקשר הכיול — ולכן שלב ההכנה אמר "טחינה 9" בזמן שהבית והיומן
-    // אמרו "הקטן Yield ב-1 גרם". שני מסכים, שאלה אחת, תשובה אחת.
-    const rec = nextShotRecommendation({
-      user,
-      bean: selectedBean,
-      bag: selectedBag,
-      bags,
-      shots,
-      grinders,
-      sessions,
-      grinderId: gId,
-    }).recommendation;
+  // כל מה שנמדד או נטעם בשוט אחד. ההגדרות (פולים, מנה, טחינה, ציוד) נשארות
+  function clearResults() {
+    setYieldStop(''); setStopNotMeasured(false); setYieldGrams(''); setBrewTime('');
+    setTasteTags([]); setTasteOther(''); setStrength(null); setFlowSeen(null);
+    setBody(null); setCrema(null); setAftertaste(null);
+    setNotes(''); setRating(0); setVsPrevious(null); setChoked(false); setSeenWarnings('');
+    setShowTasteDetail(false); setShowEquipment(false);
+  }
+
+  function computeRecommendation(freshStart = false) {
+    const rec = recommendationFor(selectedBean, selectedBag, currentGrinderId);
+    if (!rec) return;
     setRecommendation(rec);
-    // דרגת הטחינה בשלב התוצאות: ברירת מחדל = הדרגה שהוזנה בפועל בשוט
-    // הקודם על אותה מטחנה (מה שהמטחנה מכוונת אליו כרגע) — לא המלצת ה-AI.
-    // אם דיאלת אחרת, פשוט משנים ידנית. נופלים להמלצה רק כשאין שוט קודם על המטחנה.
-    if (grindSetting === '') {
-      const lastOnGrinder = shots.find((s) => s.grinderId === gId);
-      if (lastOnGrinder) setGrindSetting(String(lastOnGrinder.grindSetting));
-      else if (rec.grindSetting !== null) setGrindSetting(String(rec.grindSetting));
+    if (freshStart || grindSetting === '') {
+      // המטחנה כבר עומדת על הדרגה המומלצת: ממלאים. צריך להזיז אותה: משאירים ריק,
+      // כדי שיירשם מה שכוונן בפועל ולא מה שהומלץ או מה שהיה קודם
+      const standing = shots.find((s) => s.grinderId === currentGrinderId)?.grindSetting;
+      setGrindSetting(rec.grindSetting !== null && rec.grindSetting === standing ? String(standing) : '');
     }
-    if (yieldGrams === '') setYieldGrams(String(rec.yieldGrams));
-    // כשהמוח ממליץ על טמפרטורה (או ממשיך את זו של השוט האחרון) — נטען מראש
     setTemp(rec.machineTemp);
     goStep('brew');
   }
 
   async function saveShot() {
     if (!selectedBean || !selectedBag || !user || saving) return;
+    if (check.missing.length > 0 || check.errors.length > 0) return;
+    const warnings = check.warnings.join('|');
+    if (warnings && warnings !== seenWarnings) {
+      setSeenWarnings(warnings);
+      return;
+    }
     // ציוד עלול לחסר (DB רוקן / נמחק) — לא נותנים לגישה לזרוק שגיאת "אחסון" מטעה
     const gId = grinderId || grinders.find((g) => g.isDefault)?.id || grinders[0]?.id;
     if (!machine || !gId) {
@@ -431,11 +417,11 @@ export function NewShotScreen({ navigate }: { navigate: (s: Screen) => void }) {
         beanId: selectedBean.id,
         bagId: selectedBag.id,
         dialInSessionId: session?.id ?? null,
-        doseGrams: parseFloat(dose) || 0,
-        yieldStopGrams: yieldStop ? parseFloat(yieldStop) : null,
-        yieldGrams: parseFloat(yieldGrams) || 0,
-        brewTimeSec: parseInt(brewTime) || 0,
-        grindSetting: parseFloat(grindSetting) || 0,
+        doseGrams: parseNumber(dose) ?? 0,
+        yieldStopGrams: stopNotMeasured ? null : parseNumber(yieldStop),
+        yieldGrams: parseNumber(yieldGrams) ?? 0,
+        brewTimeSec: Math.round(parseNumber(brewTime) ?? 0),
+        grindSetting: parseNumber(grindSetting) ?? 0,
         machineTemp: temp,
         choked: choked || undefined,
         basketType,
@@ -445,6 +431,8 @@ export function NewShotScreen({ navigate }: { navigate: (s: Screen) => void }) {
         body,
         crema,
         aftertaste,
+        strength,
+        flowSeen,
         notes,
         rating,
         vsPrevious,
@@ -582,15 +570,20 @@ export function NewShotScreen({ navigate }: { navigate: (s: Screen) => void }) {
   function discardDraft() {
     localStorage.removeItem(DRAFT_KEY);
     setBeanId(''); setBagId(''); setGrinderId(''); setDose('16'); setRecommendation(null);
-    setYieldStop(''); setYieldGrams(''); setBrewTime(''); setQuick(false); setChoked(false);
-    setGrindSetting(''); setTemp('medium'); setBasketType('IMS/מקצועית'); setPortafilterType('Bottomless');
-    setTasteTags([]); setTasteOther(''); setBody(null); setCrema(null); setAftertaste(null);
-    setNotes(''); setRating(0); setVsPrevious(null); setShowTasteDetail(false); setShowEquipment(false); setDraftRestored(false); setSaveError(null); setRestoreWarning(null);
+    clearResults();
+    setQuick(false); setGrindSetting(''); setTemp('medium');
+    setBasketType(DEFAULT_BASKET); setPortafilterType(DEFAULT_PORTAFILTER);
+    setDraftRestored(false); setSaveError(null); setRestoreWarning(null);
     stepDirRef.current = 'back';
     setStep('setup');
     history.replaceState({ screen: 'new-shot', step: 'setup' }, '');
   }
 
+  const check = checkShot(
+    { dose, stop: yieldStop, stopNotMeasured, final: yieldGrams, time: brewTime, grind: grindSetting },
+    { usualDose: recommendation?.doseGrams || user?.defaultDoseGrams || 16, rating, choked },
+  );
+
   // כיוון אנימציית הכניסה של השלב הנוכחי (key מפעיל אותה מחדש בכל מעבר)
   const stepAnim = stepDirRef.current === 'back' ? 'step-back' : 'step-fwd';
 
@@ -704,7 +697,7 @@ export function NewShotScreen({ navigate }: { navigate: (s: Screen) => void }) {
           <button
             className={`btn block ${recipeShot && bagId ? 'secondary' : ''}`}
             disabled={!beanId || !bagId || !dose}
-            onClick={computeRecommendation}
+            onClick={() => computeRecommendation()}
           >
             הצג המלצה והתחל חליטה ←
           </button>
@@ -732,41 +725,89 @@ export function NewShotScreen({ navigate }: { navigate: (s: Screen) => void }) {
 
   // --- שלב 3: תוצאות ---
   if (step === 'results') {
-    const ratioLine = dose && yieldGrams && (
+    // אותם מספרים שיופיעו ביומן, מאותו חישוב
+    const live = shotMetrics({
+      doseGrams: parseNumber(dose) ?? 0, yieldGrams: parseNumber(yieldGrams) ?? 0,
+      yieldStopGrams: stopNotMeasured ? null : parseNumber(yieldStop), brewTimeSec: parseNumber(brewTime) ?? 0,
+    });
+    const ratioLine = live.ratio !== null && (
       <p className="muted small">
-        יחס חליטה: 1:{(parseFloat(yieldGrams) / parseFloat(dose)).toFixed(1)}
-        {brewTime && parseInt(brewTime) > 0 &&
-          ` · זרימה: ${(parseFloat(yieldGrams) / parseInt(brewTime)).toFixed(1)} גרם/שנייה`}
-        {yieldStop && yieldGrams && parseFloat(yieldGrams) > parseFloat(yieldStop) &&
-          ` · טפטוף: ${(parseFloat(yieldGrams) - parseFloat(yieldStop)).toFixed(1)} גרם`}
+        יחס 1:{live.ratio.toFixed(1)}
+        {live.drip !== null && ` · טפטוף ${live.drip.toFixed(1)} גרם`}
+        {live.flow !== null && ` · זרימה ${live.flow.toFixed(2)} גרם לשנייה`}
       </p>
     );
 
     const weightFields = (
-      <div className="field-row thirds">
-        <Field label="גרם נכנס">
-          <input type="number" step="0.1" inputMode="decimal" value={dose} onChange={(e) => setDose(e.target.value)} />
-        </Field>
-        <Field label="עצירה בפועל (גרם)">
-          <input
-            type="number" step="0.1" inputMode="decimal" placeholder="לא חובה"
-            value={yieldStop} onChange={(e) => setYieldStop(e.target.value)}
-          />
-        </Field>
-        <Field label="סופי אחרי טפטוף (גרם)">
-          <input type="number" step="0.1" inputMode="decimal" value={yieldGrams} onChange={(e) => setYieldGrams(e.target.value)} />
-        </Field>
-      </div>
+      <WeightFields
+        dose={dose} onDose={setDose} stop={yieldStop} onStop={setYieldStop}
+        stopNotMeasured={stopNotMeasured} onStopNotMeasured={setStopNotMeasured}
+        final={yieldGrams} onFinal={setYieldGrams} previous={previousInBag}
+      />
     );
 
-    // מצב "שוט מהיר": טופס מינימלי — שאר הפרטים משוכפלים מהשוט הקודם
+    const tasteFields = (
+      <>
+        <Chips
+          groupLabel="טעם"
+          options={TASTE_OPTIONS}
+          selected={tasteTags}
+          onToggle={(t) =>
+            setTasteTags((prev) => (prev.includes(t) ? prev.filter((x) => x !== t) : [...prev, t]))
+          }
+        />
+        {tasteTags.includes('other') && (
+          <div style={{ marginTop: 8 }}>
+            <input aria-label="תיאור הטעם" placeholder="תאר את הטעם…" value={tasteOther} onChange={(e) => setTasteOther(e.target.value)} />
+          </div>
+        )}
+        <StrengthAndFlow strength={strength} onStrength={setStrength} flowSeen={flowSeen} onFlowSeen={setFlowSeen} />
+      </>
+    );
+
+    const ratingFields = (
+      <>
+        <h3>דירוג אישי (1–10)</h3>
+        <RatingPicker value={rating} onChange={setRating} />
+        {rating > 0 && rating <= 4 && (
+          <p className="muted small" style={{ margin: '6px 0 0' }}>
+            קורה לכולם — עכשיו נראה מה לכוונן בשוט הבא.
+          </p>
+        )}
+        <VsPreviousPicker value={vsPrevious} onChange={setVsPrevious} previous={previousInBag} />
+      </>
+    );
+
+    const asking = seenWarnings !== '' && seenWarnings === check.warnings.join('|');
+    const saveArea = (
+      <>
+        {saveError && (
+          <div className="one-var-banner" role="alert" style={{ borderColor: 'var(--bad)', marginTop: 10 }}>
+            {saveError}
+          </div>
+        )}
+        <ShotCheckMessages check={check} asking={asking} />
+        <div className="btn-row">
+          <button className="btn secondary" onClick={() => history.back()}>{quick ? '→ ביטול' : '→ חזרה'}</button>
+          <button
+            className="btn" style={{ flex: 1 }}
+            disabled={check.missing.length > 0 || check.errors.length > 0 || saving}
+            onClick={saveShot}
+          >
+            <SaveIcon size={18} /> {asking ? 'המספרים נכונים — שמור' : saveError ? 'נסה לשמור שוב' : 'שמור וקבל ניתוח'}
+          </button>
+        </div>
+      </>
+    );
+
+    // מצב "שוט מהיר": טופס קצר. ההגדרות מהשוט הקודם, המדידות מוזנות מחדש
     if (quick) {
       return (
         <div key="results" className={stepAnim}>
           <div className="card accent">
             <h2><BoltIcon size={20} /> שוט מהיר</h2>
             <p className="muted small" style={{ marginTop: 0 }}>
-              הכול שוכפל מהשוט הקודם — כולל הטעם. עדכן משקל, זמן וטעם רק אם השתנו.
+              אותן הגדרות כמו בשוט הקודם: טחינה {grindSetting}, טמפרטורה {TEMP_LABELS[temp]}. הזן את מה שנמדד עכשיו.
             </p>
             {weightFields}
             {ratioLine}
@@ -774,43 +815,9 @@ export function NewShotScreen({ navigate }: { navigate: (s: Screen) => void }) {
               <input type="number" inputMode="numeric" value={brewTime} onChange={(e) => setBrewTime(e.target.value)} />
             </Field>
             <h3>טעם</h3>
-            <Chips
-              groupLabel="טעם"
-              options={TASTE_OPTIONS}
-              selected={tasteTags}
-              onToggle={(t) =>
-                setTasteTags((prev) => (prev.includes(t) ? prev.filter((x) => x !== t) : [...prev, t]))
-              }
-            />
-            {tasteTags.includes('other') && (
-              <div style={{ marginTop: 8 }}>
-                <input aria-label="תיאור הטעם" placeholder="תאר את הטעם…" value={tasteOther} onChange={(e) => setTasteOther(e.target.value)} />
-              </div>
-            )}
-            <h3>דירוג אישי (1–10)</h3>
-            <RatingPicker value={rating} onChange={setRating} />
-            {rating > 0 && rating <= 4 && (
-              <p className="muted small" style={{ margin: '6px 0 0' }}>
-                קורה לכולם — עכשיו נראה מה לכוונן בשוט הבא.
-              </p>
-            )}
-            <VsPreviousPicker value={vsPrevious} onChange={setVsPrevious} />
-            {saveError && (
-              <div className="one-var-banner" role="alert" style={{ borderColor: 'var(--bad)', marginTop: 10 }}>
-                {saveError}
-              </div>
-            )}
-            <div className="btn-row">
-              <button className="btn secondary" onClick={() => history.back()}>→ ביטול</button>
-              <button
-                className="btn" style={{ flex: 1 }}
-                disabled={!dose || !yieldGrams || !brewTime || rating === 0 || saving}
-                onClick={saveShot}
-              >
-                <SaveIcon size={18} /> {saveError ? 'נסה לשמור שוב' : 'שמור וקבל ניתוח'}
-              </button>
-            </div>
-            <MissingFieldsHint dose={dose} yieldGrams={yieldGrams} brewTime={brewTime} rating={rating} />
+            {tasteFields}
+            {ratingFields}
+            {saveArea}
           </div>
         </div>
       );
@@ -838,7 +845,7 @@ export function NewShotScreen({ navigate }: { navigate: (s: Screen) => void }) {
               <input type="number" inputMode="numeric" value={brewTime} onChange={(e) => setBrewTime(e.target.value)} />
             </Field>
             <Field label={`דרגת טחינה (${selectedGrinder?.name ?? 'מטחנה'})`}>
-              <input type="number" step="0.5" inputMode="decimal" value={grindSetting} onChange={(e) => setGrindSetting(e.target.value)} />
+              <input type="number" step="0.1" inputMode="decimal" placeholder={recommendation?.grindSetting != null ? `מומלץ ${recommendation.grindSetting}` : ''} value={grindSetting} onChange={(e) => setGrindSetting(e.target.value)} />
             </Field>
             <Field label="טמפרטורת מכונה">
               <select value={temp} onChange={(e) => setTemp(e.target.value as MachineTempSetting)}>
@@ -908,19 +915,7 @@ export function NewShotScreen({ navigate }: { navigate: (s: Screen) => void }) {
           </div>
 
           <h3>טעם (אפשר לבחור כמה)</h3>
-          <Chips
-            groupLabel="טעם"
-            options={TASTE_OPTIONS}
-            selected={tasteTags}
-            onToggle={(t) =>
-              setTasteTags((prev) => (prev.includes(t) ? prev.filter((x) => x !== t) : [...prev, t]))
-            }
-          />
-          {tasteTags.includes('other') && (
-            <div style={{ marginTop: 8 }}>
-              <input aria-label="תיאור הטעם" placeholder="תאר את הטעם…" value={tasteOther} onChange={(e) => setTasteOther(e.target.value)} />
-            </div>
-          )}
+          {tasteFields}
 
           {/* פירוט טעם עמוק — מגירה מתקפלת שנפתחת ונסגרת בהחלקה.
               ערכים שנבחרו נשמרים גם כשהמגירה סגורה.
@@ -983,36 +978,8 @@ export function NewShotScreen({ navigate }: { navigate: (s: Screen) => void }) {
             value={notes} onChange={(e) => setNotes(e.target.value)}
           />
 
-          <h3>דירוג אישי (1–10)</h3>
-          <RatingPicker value={rating} onChange={setRating} />
-          {rating > 0 && rating <= 4 && (
-            <p className="muted small" style={{ margin: '6px 0 0' }}>
-              קורה לכולם — עכשיו נראה מה לכוונן בשוט הבא.
-            </p>
-          )}
-          <VsPreviousPicker value={vsPrevious} onChange={setVsPrevious} />
-
-          {saveError && (
-            <div className="one-var-banner" role="alert" style={{ borderColor: 'var(--bad)', marginTop: 10 }}>
-              {saveError}
-            </div>
-          )}
-          <div className="btn-row">
-            <button className="btn secondary" onClick={() => history.back()}>→ חזרה</button>
-            <button
-              className="btn" style={{ flex: 1 }}
-              // שוט חנוק לא נמדד, ולכן גם לא נדרש למלא את שדות המדידה
-              disabled={choked
-                ? (!dose || !grindSetting || saving)
-                : (!dose || !yieldGrams || !brewTime || rating === 0 || saving)}
-              onClick={saveShot}
-            >
-              <SaveIcon size={18} /> {saveError ? 'נסה לשמור שוב' : 'שמור וקבל ניתוח'}
-            </button>
-          </div>
-          {!choked && (
-            <MissingFieldsHint dose={dose} yieldGrams={yieldGrams} brewTime={brewTime} rating={rating} />
-          )}
+          {ratingFields}
+          {saveArea}
         </div>
       </div>
     );
@@ -1197,13 +1164,11 @@ export function NewShotScreen({ navigate }: { navigate: (s: Screen) => void }) {
               className="btn secondary"
               onClick={() => {
                 // שוט נוסף עם אותם פולים — איפוס תוצאות בלבד
-                setYieldStop(''); setYieldGrams(''); setBrewTime(''); setTasteTags([]); setTasteOther('');
-                setBody(null); setCrema(null); setAftertaste(null);
-                setNotes(''); setRating(0); setVsPrevious(null); setQuick(false); setChoked(false); setShowTasteDetail(false); setShowEquipment(false);
+                clearResults(); setQuick(false);
                 setAdvice(null); setMultiVarWarning(null); setSavedShotId(null); setMarkedFavorite(false);
                 setBeanRecord(null); setThinking(false); setCelebrate(false);
                 setDialInSession(null); setDialInClosed(null);
-                computeRecommendation();
+                computeRecommendation(true);
               }}
             >
               <CupIcon size={19} /> שוט נוסף
@@ -1217,26 +1182,6 @@ export function NewShotScreen({ navigate }: { navigate: (s: Screen) => void }) {
   return null;
 }
 
-// שורת עזרה מתחת לכפתור שמירה מנוטרל — אומרת בדיוק אילו שדות חסרים
-function MissingFieldsHint({
-  dose, yieldGrams, brewTime, rating,
-}: {
-  dose: string; yieldGrams: string; brewTime: string; rating: number;
-}) {
-  const missing = [
-    !dose && 'גרם נכנס',
-    !yieldGrams && 'גרם סופי בכוס',
-    !brewTime && 'זמן חליטה',
-    rating === 0 && 'דירוג אישי',
-  ].filter(Boolean);
-  if (missing.length === 0) return null;
-  return (
-    <p className="muted small" style={{ marginTop: 8, marginBottom: 0 }} role="status">
-      כדי לשמור נשאר להשלים: {missing.join(', ')}
-    </p>
-  );
-}
-
 async function checkOneVariable(shot: Shot, sessionId: string): Promise<string | null> {
   const sessionShots = await shotRepo.forSession(sessionId);
   const idx = sessionShots.findIndex((s) => s.id === shot.id);
@@ -1246,7 +1191,8 @@ async function checkOneVariable(shot: Shot, sessionId: string): Promise<string |
   const changes: string[] = [];
   if (Math.abs(shot.grindSetting - prev.grindSetting) > 0.01) changes.push('דרגת טחינה');
   if (Math.abs(shot.doseGrams - prev.doseGrams) > 0.3) changes.push('מנת קפה');
-  if (Math.abs(shot.yieldGrams - prev.yieldGrams) > 3) changes.push('Yield');
+  if (shot.yieldStopGrams && prev.yieldStopGrams
+    && Math.abs(shot.yieldStopGrams - prev.yieldStopGrams) > 1) changes.push('נקודת העצירה');
   if (shot.machineTemp !== prev.machineTemp) changes.push('טמפרטורה');
   if (shot.basketType !== prev.basketType) changes.push('סלסלה');
 
````

Create `src/ui/ShotInputs.tsx`:

````tsx
import type { FlowSeen, Shot, Strength } from '../domain/types';
import type { ShotCheck } from '../services/shotForm';
import { Chips, Field } from './components';
import { FLOW_LABELS, STRENGTH_LABELS } from './labels';
import { WarnIcon } from './icons';

const STRENGTHS = (Object.entries(STRENGTH_LABELS) as [Strength, string][]).map(([value, label]) => ({ value, label }));
const FLOWS = (Object.entries(FLOW_LABELS) as [FlowSeen, string][]).map(([value, label]) => ({ value, label }));

// שלושת המשקלים. הערכים של השוט הקודם מופיעים כרמז אפור בלבד, אף פעם לא כהזנה
export function WeightFields(p: {
  dose: string; onDose: (v: string) => void;
  stop: string; onStop: (v: string) => void;
  stopNotMeasured: boolean; onStopNotMeasured: (v: boolean) => void;
  final: string; onFinal: (v: string) => void;
  previous?: Shot | null;
}) {
  const hint = (v: number | null | undefined) => (v ? `קודם ${v}` : '');
  return (
    <>
      <div className="field-row thirds">
        <Field label="גרם נכנס">
          <input type="number" step="0.1" inputMode="decimal" value={p.dose} onChange={(e) => p.onDose(e.target.value)} />
        </Field>
        <Field label="משקל בעצירה">
          <input
            type="number" step="0.1" inputMode="decimal"
            disabled={p.stopNotMeasured}
            placeholder={p.stopNotMeasured ? 'לא נמדד' : hint(p.previous?.yieldStopGrams)}
            value={p.stopNotMeasured ? '' : p.stop} onChange={(e) => p.onStop(e.target.value)}
          />
        </Field>
        <Field label="סופי אחרי טפטוף">
          <input
            type="number" step="0.1" inputMode="decimal" placeholder={hint(p.previous?.yieldGrams)}
            value={p.final} onChange={(e) => p.onFinal(e.target.value)}
          />
        </Field>
      </div>
      <label className="flag-toggle">
        <input type="checkbox" checked={p.stopNotMeasured} onChange={(e) => p.onStopNotMeasured(e.target.checked)} />
        <span>לא מדדתי את המשקל בעצירה</span>
      </label>
    </>
  );
}

// שתי שאלות של הקשה אחת. לחיצה חוזרת מבטלת
export function StrengthAndFlow(p: {
  strength: Strength | null; onStrength: (v: Strength | null) => void;
  flowSeen: FlowSeen | null; onFlowSeen: (v: FlowSeen | null) => void;
}) {
  return (
    <>
      <h3>עוצמה</h3>
      <Chips
        groupLabel="עוצמה" multi={false} options={STRENGTHS} selected={p.strength ? [p.strength] : []}
        onToggle={(v) => p.onStrength(p.strength === v ? null : v)}
      />
      <h3>איך נראתה הזרימה?</h3>
      <Chips
        groupLabel="איך נראתה הזרימה" multi={false} options={FLOWS} selected={p.flowSeen ? [p.flowSeen] : []}
        onToggle={(v) => p.onFlowSeen(p.flowSeen === v ? null : v)}
      />
    </>
  );
}

// מה חסר, מה בלתי אפשרי ומה חריג. asking = המשתמש לחץ שמירה וצריך לאשר את החריגים
export function ShotCheckMessages({ check, asking }: { check: ShotCheck; asking: boolean }) {
  return (
    <div role="status">
      {check.errors.map((e) => (
        <p key={e} className="small" style={{ color: 'var(--bad)', margin: '8px 0 0' }}>{e}</p>
      ))}
      {check.missing.length > 0 && (
        <p className="muted small" style={{ margin: '8px 0 0' }}>
          כדי לשמור נשאר להשלים: {check.missing.join(', ')}
        </p>
      )}
      {asking && check.warnings.length > 0 && (
        <div className="one-var-banner" style={{ borderColor: 'var(--warn)', marginTop: 10, display: 'flex', gap: 8 }}>
          <WarnIcon size={18} />
          <span>{check.warnings.join('. ')}. אם המספרים נכונים, שמור שוב.</span>
        </div>
      )}
    </div>
  );
}
````

Change `src/ui/components.tsx`:

````diff
diff --git a/src/ui/components.tsx b/src/ui/components.tsx
--- a/src/ui/components.tsx
+++ b/src/ui/components.tsx
@@ -1,7 +1,7 @@
 import { useEffect, useLayoutEffect, useRef, useState } from 'react';
 import type { ReactNode } from 'react';
 import type { Shot } from '../domain/types';
-import { dialInStepLine } from './labels';
+import { dialInStepLine, formatDateTime } from './labels';
 
 // מסלול הכיול — כיול הוא רצף, ומסך שמראה פריים אחד ממנו מסתיר את ההיגיון.
 // כל שורה: מה הוזן, ולאן המוח שלח אחריו. השורה האחרונה מודגשת.
@@ -56,13 +56,17 @@ const VS_OPTIONS = [
   { value: 'better' as const, label: 'טוב יותר' },
 ];
 
-export function VsPreviousPicker({ value, onChange }: {
+export function VsPreviousPicker({ value, onChange, previous }: {
+  previous: Shot | null; // השוט שמולו משווים: הקודם מאותה שקית
   value: 'better' | 'same' | 'worse' | null;
   onChange: (v: 'better' | 'same' | 'worse' | null) => void;
 }) {
+  if (!previous) return null;
   return (
     <div className="vs-prev">
-      <span className="vs-prev-label">לעומת השוט הקודם</span>
+      <span className="vs-prev-label">
+        לעומת השוט הקודם ({formatDateTime(previous.createdAt)}, טחינה {previous.grindSetting})
+      </span>
       <div className="chips" role="group" aria-label="השוואה לשוט הקודם">
         {VS_OPTIONS.map((o) => (
           <button
````

Change `src/ui/labels.ts`:

````diff
diff --git a/src/ui/labels.ts b/src/ui/labels.ts
--- a/src/ui/labels.ts
+++ b/src/ui/labels.ts
@@ -1,4 +1,6 @@
-import type { MachineTempSetting, QualityLevel, RoastLevel, Shot, TasteTag } from '../domain/types';
+import type {
+  AiAdvice, FlowSeen, MachineTempSetting, QualityLevel, RoastLevel, Shot, Strength, TasteTag,
+} from '../domain/types';
 
 export const TASTE_LABELS: Record<TasteTag, string> = {
   sour: 'חמוץ',
@@ -11,6 +13,18 @@ export const TASTE_LABELS: Record<TasteTag, string> = {
   other: 'אחר',
 };
 
+export const STRENGTH_LABELS: Record<Strength, string> = {
+  thin: 'דליל',
+  right: 'בדיוק',
+  strong: 'חזק מדי',
+};
+
+export const FLOW_LABELS: Record<FlowSeen, string> = {
+  even: 'אחידה',
+  spurting: 'התיזה',
+  'one-sided': 'נטתה לצד אחד',
+};
+
 export const VS_PREVIOUS_LABELS: Record<'better' | 'same' | 'worse', string> = {
   better: 'טוב יותר',
   same: 'זהה',
@@ -38,6 +52,16 @@ export const ROAST_LEVELS: { value: RoastLevel; label: string }[] = [
   { value: 'dark', label: 'כהה' },
 ];
 
+// המנוע החדש נותן שלוש רמות, המלצות ישנות נשמרו עם אחוז
+export function confidenceText(a: Pick<AiAdvice, 'confidenceLevel' | 'confidencePct'>): string {
+  switch (a.confidenceLevel) {
+    case 'high': return 'ביטחון גבוה';
+    case 'medium': return 'ביטחון בינוני';
+    case 'low': return 'ביטחון נמוך';
+    default: return `ביטחון ${a.confidencePct ?? 0}%`;
+  }
+}
+
 export function formatDate(iso: string | null): string {
   if (!iso) return '—';
   return new Date(iso).toLocaleDateString('he-IL');
````

- [ ] **Step 4: Run the type check and all tests together**

```bash
npx tsc -b & npm test; wait $!
```

Expected: no type errors, 339 tests passed, 1 skipped.

- [ ] **Step 5: Commit**

```bash
git add src/services/shotForm.test.ts src/services/coffee/measurements.ts src/services/shotForm.ts src/ui/NewShotScreen.tsx src/ui/ShotInputs.tsx src/ui/components.tsx src/ui/labels.ts
git commit -m "feat: טופס השוט דורש מדידות אמיתיות ולא מעתיק מהשוט הקודם" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

---

### Task 6: Advice after saving, and the stop offer

The advice saved with a shot comes from the same call as every other screen. A stop offer changes nothing until it is tapped: accepting applies to the bean, declining to the bag. A dial-in is confirmed by two good shots with the same settings. This task changes screens only: the rules are tested in Tasks 2 and 4, and the screen is checked in Task 13.

**Files:**
- Create: `src/ui/AdviceParts.tsx`
- Modify: `src/db/repositories.ts`, `src/domain/types.ts`, `src/ui/NewShotScreen.tsx`

**Interfaces:**
- Consumes: `nextShotRecommendation` (Task 4), `sessionRecipe`, `shotToKeep` (Task 2), `confidenceText` (Task 5)
- Produces: `<AdviceBasis advice />` and `<StopOffer offer bean bag fixedStop />` in `ui/AdviceParts.tsx`
- Produces: `dialInRepo.start(userId, bagId, kind)`

- [ ] **Step 1: Implement**

Change `src/db/repositories.ts`:

````diff
diff --git a/src/db/repositories.ts b/src/db/repositories.ts
--- a/src/db/repositories.ts
+++ b/src/db/repositories.ts
@@ -165,12 +165,12 @@ export const dialInRepo = {
   async start(
     userId: string,
     bagId: string,
-    seed: Pick<DialInSession, 'kind' | 'targetYieldGrams' | 'lockedDoseGrams'>,
+    kind: DialInSession['kind'],
   ): Promise<DialInSession> {
     const session: DialInSession = {
       id: newId(), userId, bagId, status: 'active',
       startedAt: new Date().toISOString(), completedAt: null, bestShotId: null,
-      phase: 'window', sweetSpotBestShotId: null, ...seed,
+      phase: 'window', kind,
     };
     await db.dialInSessions.add(session);
     return session;
````

Change `src/domain/types.ts`:

````diff
diff --git a/src/domain/types.ts b/src/domain/types.ts
--- a/src/domain/types.ts
+++ b/src/domain/types.ts
@@ -203,9 +203,9 @@ export interface AiAdvice {
 
 export type DialInStatus = 'active' | 'dialed-in' | 'abandoned';
 
-// full    — פולים שלא הכרנו: התהליך המלא של DIAL IN v2.0.
-// recheck — שקית נוספת של פולים שכבר כוילו: אותם שלבים, אבל נזרעים
-//           מהמתכון השמור. רק תאריך הקלייה השתנה, לא הפולים.
+// full    — פולים בלי מתכון מאושר.
+// recheck — שקית נוספת של פולים עם מתכון מאושר: אותם שלבים, ומתחילים
+//           מהטחינה ומהטמפרטורה שלו.
 export type DialInKind = 'full' | 'recheck';
 
 export type DialInPhase =
@@ -226,9 +226,10 @@ export interface DialInSession {
   // כבר יושבים ב-IndexedDB בלי השדות האלה, ונופלים לברירות המחדל.
   kind?: DialInKind;
   phase?: DialInPhase;
-  targetYieldGrams?: number; // ה-Yield שאליו חוזרים כשמשנים טחינה
-  lockedDoseGrams?: number; // Dose קפוא עד סוף הכיול (עיקרון הזהב 3)
-  sweetSpotBestShotId?: ID | null; // הטוב ביותר עד כה בשלב הציד
+  // שלושת אלה נכתבו רק על ידי המנוע הישן
+  targetYieldGrams?: number;
+  lockedDoseGrams?: number;
+  sweetSpotBestShotId?: ID | null;
 }
 
 // מצב הכיול אחרי השוט הזה. נשמר בתוך ההמלצה של כל שוט, ומשמש גם
````

Create `src/ui/AdviceParts.tsx`:

````tsx
import { useState } from 'react';
import { bagRepo, beanRepo } from '../db/repositories';
import type { AiAdvice, Bag, Bean } from '../domain/types';
import { confidenceText } from './labels';

// שורות "על מה זה מבוסס": המדידות, הערכים שנגזרו מהן ורמת הביטחון עם הסיבה
export function AdviceBasis({ advice }: { advice: AiAdvice }) {
  return (
    <div className="muted small">
      {(advice.basis ?? []).map((line) => (
        <p key={line} style={{ margin: '3px 0' }}>{line}</p>
      ))}
      <p style={{ margin: '3px 0' }}>
        <b>{confidenceText(advice)}.</b> {advice.confidenceReasons.join(' ')}
      </p>
    </div>
  );
}

// הצעת עצירה לא משנה דבר עד שלוחצים. קבלה חלה על הפולים, דחייה על השקית
export function StopOffer({ offer, bean, bag, fixedStop }: {
  offer: { from: number; to: number };
  bean: Bean;
  bag: Bag;
  fixedStop: number; // העצירה הקבועה מההגדרות
}) {
  const [answer, setAnswer] = useState<'yes' | 'no' | null>(null);
  if (answer) {
    return (
      <p className="small" role="status">
        {answer === 'yes'
          ? `נקבע: עצירה ב-${offer.to} גרם בפולים האלה. חזור על אותן הגדרות.`
          : `נשארים ב-${offer.from} גרם. לא תוצע עצירה אחרת בשקית הזו.`}
      </p>
    );
  }
  return (
    <div className="btn-row">
      <button
        className="btn" style={{ flex: 1 }}
        onClick={async () => {
          // חזרה לעצירה הקבועה נשמרת כ"אין עצירה מיוחדת", כדי שתעקוב אחרי ההגדרות
          await beanRepo.put({ ...bean, acceptedStopGrams: offer.to === fixedStop ? null : offer.to });
          setAnswer('yes');
        }}
      >
        עצור ב-{offer.to} גרם
      </button>
      <button
        className="btn secondary"
        onClick={async () => {
          await bagRepo.put({ ...bag, stopOfferDeclined: true });
          setAnswer('no');
        }}
      >
        השאר {offer.from}
      </button>
    </div>
  );
}
````

Change `src/ui/NewShotScreen.tsx`:

````diff
diff --git a/src/ui/NewShotScreen.tsx b/src/ui/NewShotScreen.tsx
--- a/src/ui/NewShotScreen.tsx
+++ b/src/ui/NewShotScreen.tsx
@@ -6,18 +6,17 @@ import { confidenceLabel } from '../services/recommendation';
 import { nextShotRecommendation, repeatShot } from '../services/nextShot';
 import { checkShot, parseNumber } from '../services/shotForm';
 import { shotMetrics } from '../services/coffee/measurements';
-import { aiRecommend, type AiAdvice } from '../services/aiEngine';
-import { DIAL_IN_DEFAULT_YIELD } from '../services/dialInEngine';
-import { computeAgingSlope, computeRepeatability } from '../services/aging';
-import { computeTargetWindow } from '../services/targetWindow';
-import { analyzable } from '../services/shotFilter';
+import { sessionRecipe, shotToKeep } from '../services/coffee/dialIn';
+import { startRecipe } from '../services/coffee/start';
+import { DEFAULT_STOP_GRAMS } from '../services/coffee/target';
 import type {
-  Bag, DialInSession, FlowSeen, MachineTempSetting, QualityLevel, Shot, ShotRecommendation, Strength, TasteTag,
+  AiAdvice, Bag, DialInSession, FlowSeen, MachineTempSetting, QualityLevel, Shot, ShotRecommendation, Strength, TasteTag,
 } from '../domain/types';
 import { Chips, CountUp, DialInLadder, Field, RatingPicker, ScreenSkeleton, StatTile, VsPreviousPicker } from './components';
 import { QUALITY_LABELS, TASTE_LABELS, TEMP_LABELS } from './labels';
-import { BoltIcon, BrainIcon, BulbIcon, CheckIcon, ChevronDownIcon, ClipboardIcon, CupIcon, PlusIcon, SaveIcon, StarIcon, TargetIcon, TimerIcon, TrophyIcon, WarnIcon } from './icons';
+import { BoltIcon, BrainIcon, CheckIcon, ChevronDownIcon, ClipboardIcon, CupIcon, PlusIcon, SaveIcon, StarIcon, TargetIcon, TimerIcon, TrophyIcon, WarnIcon } from './icons';
 import { Celebration } from './Celebration';
+import { AdviceBasis, StopOffer } from './AdviceParts';
 import { ShotCheckMessages, StrengthAndFlow, WeightFields } from './ShotInputs';
 import type { Screen } from '../App';
 
@@ -282,18 +281,20 @@ export function NewShotScreen({ navigate }: { navigate: (s: Screen) => void }) {
   // הסשן עצמו נפתח בשמירת השוט הראשון, אבל ההודעה צריכה להגיע לפני:
   // שקית חדשה = תהליך, לא עוד שוט. אותה חוקיות בדיוק כמו בשמירה.
   const pendingDialIn = !!selectedBag && shots.every((s) => s.bagId !== selectedBag.id);
-  const pendingDialInKind =
-    pendingDialIn &&
-    shots.some((s) => s.beanId === beanId && s.bagId !== bagId && (s.favorite || s.rating >= 8))
-      ? 'recheck'
-      : 'full';
+  // "בדיקה חוזרת" רק כשיש לפולים מתכון מאושר להתחיל ממנו
+  const pendingDialInKind = pendingDialIn && user && selectedBean
+    && startRecipe({
+      user, bean: selectedBean, shots,
+      grinder: selectedGrinder ?? grinders.find((g) => g.isDefault) ?? grinders[0],
+    }).source === 'recipe' ? 'recheck' : 'full';
 
   // המתכון השמור (⭐) העדכני ביותר עבור הפולים שנבחרו
   const recipeShot = beanId
     ? shots.find((s) => s.beanId === beanId && s.favorite) ?? null
     : null;
 
-  const currentGrinderId = grinderId || (grinders.find((g) => g.isDefault) ?? grinders[0])?.id;
+  // מטחנה שנמחקה עדיין רשומה בשוט ישן — נופלים לברירת המחדל
+  const currentGrinderId = (selectedGrinder ?? grinders.find((g) => g.isDefault) ?? grinders[0])?.id;
 
   function recommendationFor(bean: typeof selectedBean, bag: Bag | undefined, gId: string | undefined) {
     if (!bean || !bag || !user) return null;
@@ -378,7 +379,7 @@ export function NewShotScreen({ navigate }: { navigate: (s: Screen) => void }) {
       return;
     }
     // ציוד עלול לחסר (DB רוקן / נמחק) — לא נותנים לגישה לזרוק שגיאת "אחסון" מטעה
-    const gId = grinderId || grinders.find((g) => g.isDefault)?.id || grinders[0]?.id;
+    const gId = currentGrinderId;
     if (!machine || !gId) {
       setSaveError('לא נמצא ציוד לשמירה (מכונה או מטחנה). הוסף מכונה ומטחנה בהגדרות ונסה שוב.');
       return;
@@ -387,27 +388,10 @@ export function NewShotScreen({ navigate }: { navigate: (s: Screen) => void }) {
     setSaveError(null);
     try {
 
-      // ---- תהליך ה-DIAL IN ----
-      // שקית חדשה בלי שוטים פותחת סשן כיול. פולים שכבר כוילו בעבר מקבלים
-      // "recheck": אותם שלבים, אבל נזרעים מהמתכון השמור — רק תאריך הקלייה
-      // השתנה, לא הפולים. הסשן נסגר רק באישור המשתמש (ראו confirmDialIn).
-      const bagShots = shots.filter((s) => s.bagId === selectedBag.id);
+      // שקית חדשה בלי שוטים פותחת כיול. הוא נסגר רק באישור המשתמש (confirmDialIn)
       let session = await dialInRepo.activeForBag(selectedBag.id);
-      if (!session && bagShots.length === 0) {
-        const priorBeanShots = shots.filter(
-          (s) => s.beanId === selectedBean.id && s.bagId !== selectedBag.id,
-        );
-        const savedRecipe =
-          priorBeanShots.find((s) => s.favorite) ??
-          priorBeanShots.filter((s) => s.rating >= 8).sort((a, b) => b.rating - a.rating)[0] ??
-          null;
-        session = await dialInRepo.start(user.id, selectedBag.id, {
-          kind: savedRecipe ? 'recheck' : 'full',
-          targetYieldGrams: savedRecipe?.yieldGrams ?? DIAL_IN_DEFAULT_YIELD,
-          // ה-Dose קפוא על מה שנמדד בפועל בשוט הראשון — זו נקודת הייחוס
-          // || ולא ?? — parseFloat על שדה ריק מחזיר NaN, לא null
-          lockedDoseGrams: savedRecipe?.doseGrams || parseFloat(dose) || user.defaultDoseGrams || 16,
-        });
+      if (!session && pendingDialIn) {
+        session = await dialInRepo.start(user.id, selectedBag.id, pendingDialInKind);
       }
 
       const shot = await shotRepo.create({
@@ -442,85 +426,32 @@ export function NewShotScreen({ navigate }: { navigate: (s: Screen) => void }) {
 
       // בדיקת "משתנה אחד בלבד" מול השוט הקודם באותו סשן
       setMultiVarWarning(session ? await checkOneVariable(shot, session.id) : null);
-      setDialInSession(session ?? null);
-      const openSession = session;
-      // שוטי הסשן מהישן לחדש, כולל זה שזה עתה נשמר
-      const sessionShots = openSession
-        ? [...shots.filter((s) => s.dialInSessionId === openSession.id), shot]
-            .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
-        : [];
-
-      // מוח ה-AI: היסטוריית הפולים על המטחנה הנוכחית בלבד (דרגות טחינה
-      // אינן ברות-השוואה בין מטחנות) + השוט שזה עתה נשמר
-      const beanAll = shots.filter((s) => s.beanId === selectedBean.id); // מהחדש לישן
-      const grinderChanged = beanAll.length > 0 && beanAll[0].grinderId !== gId;
-      const beanHistory = beanAll
-        .filter((s) => s.grinderId === gId)
-        .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
-      beanHistory.push(shot);
-      // נתוני הזדקנות: פער מהשוט הקודם על הפולים + גיל הקלייה בזמן השוט
-      const prevShot = beanHistory.length >= 2 ? beanHistory[beanHistory.length - 2] : null;
-      const agingGapDays = prevShot
-        ? Math.floor((new Date(shot.createdAt).getTime() - new Date(prevShot.createdAt).getTime()) / 86400000)
-        : null;
-      // פיזור על הגדרות זהות בשקית הזו, מנוטרל שיפוע ההזדקנות שלה.
-      // מחושב כאן ולא במנוע כי כאן יושבות השקיות — ואותו מספר מוצג
-      // גם כמדד החזרתיות במסך הבית.
-      const bagHistory = [...shots.filter((s) => s.bagId === selectedBag.id), shot];
-      const bagAgeNow = selectedBag.roastDate
-        ? Math.floor((new Date(shot.createdAt).getTime() - new Date(selectedBag.roastDate).getTime()) / 86400000)
-        : null;
-      const agingSlope = computeAgingSlope(bagHistory, [selectedBag], bagAgeNow);
-      const prepSpread = computeRepeatability(bagHistory, [selectedBag], agingSlope);
-
-      const roastAgeDays = selectedBag.roastDate
-        ? Math.floor((new Date(shot.createdAt).getTime() - new Date(selectedBag.roastDate).getTime()) / 86400000)
-        : null;
-      const newAdvice = aiRecommend({
-        lastShot: shot,
-        beanShots: beanHistory,
-        grinder: grinders.find((g) => g.id === gId),
-        grinderChanged,
-        agingGapDays,
-        roastAgeDays,
-        // אותו חלון יעד שההמלצה במסך הבית מציגה — כדי שהמוח לא יסתור אותה
-        targetWindow: computeTargetWindow({
-          roastLevel: selectedBean.roastLevel,
-          roastAgeDays,
-          beanShots: beanHistory,
-        }),
-        // עותק const: session הוא let שמתעדכן בהמשך, ו-TS לא מצמצם אותו בתוך callback
-        dialIn: openSession ? { session: openSession, sessionShots } : undefined,
-        prepSpread,
+
+      // אותה הרכבה בדיוק שמסך הבית והיומן מציגים, עם השוט שזה עתה נשמר
+      const next = nextShotRecommendation({
+        user, bean: selectedBean, bag: selectedBag, bags: allBags,
+        shots: [shot, ...shots], grinders, sessions: session ? [session] : [], grinderId: gId,
       });
-      // ההמלצה נשמרת עם השוט — תופיע גם ביומן לצד פרטי השוט
+      if (!next.advice) throw new Error('no advice for a saved shot');
+      const newAdvice = next.advice;
+      // ההמלצה נשמרת עם השוט כתיעוד של מה שנאמר עליו
       await shotRepo.put({ ...shot, aiAdvice: newAdvice });
       setAdvice(newAdvice);
-      // המסלול מציג את ההמלצה שניתנה על כל שוט — כולל זו שזה עתה חושבה
-      setDialInShots(sessionShots.map((s) => (s.id === shot.id ? { ...s, aiAdvice: newAdvice } : s)));
-
-      // מצב הכיול מתקדם יחד עם ההמלצה — מקור אחד, בלי עותק שני שיכול להיפרד
+      setDialInShots(next.sessionShots.map((s) => (s.id === shot.id ? { ...s, aiAdvice: newAdvice } : s)));
       if (session && newAdvice.dialIn) {
-        const d = newAdvice.dialIn;
-        session = {
-          ...session,
-          kind: d.kind,
-          phase: d.phase,
-          targetYieldGrams: d.targetYieldGrams,
-          lockedDoseGrams: d.lockedDoseGrams,
-          sweetSpotBestShotId: d.sweetSpotBestShotId,
-        };
+        session = { ...session, kind: newAdvice.dialIn.kind, phase: newAdvice.dialIn.phase };
         await dialInRepo.put(session);
-        setDialInSession(session);
       }
+      setDialInSession(session ?? null);
 
+      const beanAll = shots.filter((s) => s.beanId === selectedBean.id);
       // שיא אישי לפולים האלה? (יש לפחות שוט קודם אחד, והדירוג עוקף את כולם)
       const prevBest = beanAll.reduce((m, s) => Math.max(m, s.rating), 0);
       setBeanRecord(beanAll.length >= 1 && rating > prevBest ? { prevBest } : null);
 
       // רגעי delight — מדולגים כשהמשתמש ביקש הפחתת תנועה
       const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
-      setAnalyzed(beanHistory.length);
+      setAnalyzed(beanAll.length + 1);
       setThinking(!reduceMotion); // הבזק "חשיבה" קצר לפני חשיפת ההמלצה
       if (rating >= 9 && !reduceMotion) setCelebrate(true); // חגיגת שוט מושלם
 
@@ -537,19 +468,15 @@ export function NewShotScreen({ navigate }: { navigate: (s: Screen) => void }) {
   }
 
   // ---- סגירת הכיול: החלטה של המשתמש, לא של המנוע ----
-  // המתכון שנשמר הוא נקודת ה-Sweet Spot אם הציד רץ, אחרת השוט הטוב בסשן —
-  // ולא בהכרח השוט האחרון שהוזן.
   async function confirmDialIn() {
-    if (!dialInSession) return;
+    if (!dialInSession || !user || !selectedBean) return;
     const sessionShots = await shotRepo.forSession(dialInSession.id);
-    // המתכון הוא השוט הטוב ביותר שנמדד בסשן, בשוויון המאוחר יותר — אותה
-    // חוקיות בדיוק כמו במנוע. הסתמכות על sweetSpotBestShotId לבדו הייתה
-    // שומרת נקודה שננעלה לפני ששוט מאוחר יותר היכה אותה.
-    const chosen = analyzable(sessionShots).reduce<Shot | null>(
-      (b, s) => (b === null || s.rating > b.rating
-        || (s.rating === b.rating && s.createdAt > b.createdAt) ? s : b),
-      null,
-    );
+    const last = sessionShots[sessionShots.length - 1];
+    const grinder = grinders.find((g) => g.id === last?.grinderId);
+    const recipe = last && grinder
+      ? sessionRecipe({ shot: last, sessionShots, user, bean: selectedBean, grinder })
+      : null;
+    const chosen = shotToKeep(sessionShots, recipe);
     if (!chosen) return;
     // מתכון אחד לכל פולים — מסירים סימון קודם
     const prev = shots.filter((s) => s.beanId === chosen.beanId && s.favorite);
@@ -660,8 +587,8 @@ export function NewShotScreen({ navigate }: { navigate: (s: Screen) => void }) {
             <div className="one-var-banner" style={{ marginBottom: 12 }} role="status">
               <b>שקית חדשה — נכנסים לכיול.</b>{' '}
               {pendingDialInKind === 'full'
-                ? 'פולים שעוד לא כוילו. שלב 1 — טחינה בלבד עד שנכנסים לחלון הזמן. שלב 2 — אתה טועם ומתייג. שלב 3 — כוונון עדין ב-Yield לפי הטעם. שלב 4 — ציד ה-Sweet Spot.'
-                : 'פולים מוכרים בשקית חדשה — בדיקה מחודשת. מתחילים מהמתכון השמור; רק תאריך הקלייה השתנה.'}
+                ? 'שלושה שלבים: טוחנים עד שהזמן בטווח, מכוונים לפי הטעם, ומאשרים אחרי שני שוטים טובים באותן הגדרות.'
+                : 'לפולים האלה יש מתכון מאושר. מתחילים מהטחינה ומהטמפרטורה שלו ובודקים שהשקית החדשה מתנהגת אותו דבר.'}
               <span className="muted small" style={{ display: 'block', marginTop: 4 }}>
                 השוט נשמר ביומן כרגיל. הכיול נפתח עם השוט הראשון ונסגר רק באישור שלך.
               </span>
@@ -997,7 +924,7 @@ export function NewShotScreen({ navigate }: { navigate: (s: Screen) => void }) {
           <div className="card accent">
             <h2>
               <BrainIcon size={20} />
-              {dialInSession ? ' כיול הפולים' : ' מוח ה-AI'}
+              {dialInSession ? ' כיול הפולים' : ' ההמלצה לשוט הבא'}
             </h2>
             {/* אזור חי לקורא מסך — קיים בשני מצבי ה-coach, הטקסט מוכרז כשמשתנה */}
             <p className="sr-only" role="status">מנתח את השוט…</p>
@@ -1020,7 +947,7 @@ export function NewShotScreen({ navigate }: { navigate: (s: Screen) => void }) {
         <div className="card accent">
           <h2>
             <BrainIcon size={20} />
-            {advice.dialIn ? ' כיול הפולים — ההמלצה לשוט הבא' : ' מוח ה-AI — ההמלצה לשוט הבא'}
+            {advice.dialIn ? ' כיול הפולים — ההמלצה לשוט הבא' : ' ההמלצה לשוט הבא'}
           </h2>
           <p className="sr-only" role="status">
             הניתוח מוכן: {advice.changeKind === 'none' ? 'שמור על המתכון' : `השינוי הבא — ${advice.changeLabel}`}
@@ -1035,8 +962,8 @@ export function NewShotScreen({ navigate }: { navigate: (s: Screen) => void }) {
                   {advice.dialIn.kind === 'recheck' ? ' · בדיקה חוזרת' : ''}
                 </span>
               </div>
-              <ol className="dial-in-track" aria-label={`שלב ${advice.dialIn.phaseStep} מתוך 4`}>
-                {[1, 2, 3, 4].map((n) => (
+              <ol className="dial-in-track" aria-label={`שלב ${advice.dialIn.phaseStep} מתוך 3`}>
+                {[1, 2, 3].map((n) => (
                   <li
                     key={n}
                     className={
@@ -1050,8 +977,7 @@ export function NewShotScreen({ navigate }: { navigate: (s: Screen) => void }) {
               </ol>
               <DialInLadder shots={dialInShots} />
               <p className="muted small" style={{ margin: 0 }}>
-                המנה קפואה על {advice.dialIn.lockedDoseGrams} גרם לכל אורך הכיול — זו נקודת
-                הייחוס שכל שאר השינויים נמדדים מולה.
+                המנה נשארת {advice.dialIn.lockedDoseGrams} גרם לאורך הכיול, כדי שיהיה מול מה להשוות.
               </p>
             </div>
           )}
@@ -1071,42 +997,20 @@ export function NewShotScreen({ navigate }: { navigate: (s: Screen) => void }) {
               <WarnIcon size={18} /> <span>{multiVarWarning}</span>
             </div>
           )}
-          {advice.warnings.map((w, i) => (
-            <div key={i} className="one-var-banner" style={{ borderColor: 'var(--warn)', marginBottom: 10, display: 'flex', gap: 8, alignItems: 'flex-start' }}>
-              <WarnIcon size={18} /> <span>{w}</span>
-            </div>
-          ))}
-          {advice.recipeNote && (
-            <div className="one-var-banner" style={{ marginBottom: 10 }}>{advice.recipeNote}</div>
-          )}
-
-          <div className="coach-section">
-            <div className="coach-label">1 · סיכום השוט האחרון</div>
-            <p style={{ margin: '4px 0' }} className="muted small">{advice.lastShotSummary}</p>
-          </div>
           <div className="coach-section">
-            <div className="coach-label">2 · אבחון</div>
             <p style={{ margin: '4px 0' }}>{advice.diagnosis}</p>
-          </div>
-          <div className="coach-section">
-            <div className="coach-label">3 · השינוי — אחד בלבד</div>
             <p style={{ margin: '4px 0', fontWeight: 600 }}>{advice.instruction}</p>
-          </div>
-          <div className="coach-section">
-            <div className="coach-label">4 · תוצאה צפויה</div>
             <p style={{ margin: '4px 0' }}>{advice.expectedResult}</p>
           </div>
+          {advice.stopOffer && selectedBean && selectedBag && (
+            <StopOffer
+              offer={advice.stopOffer} bean={selectedBean} bag={selectedBag}
+              fixedStop={user?.preferredStopGrams ?? DEFAULT_STOP_GRAMS}
+            />
+          )}
           <div className="coach-section">
-            <div className="coach-label">5 · רמת ביטחון: {advice.confidencePct}%</div>
-            <div className="conf-bar" dir="ltr" aria-hidden="true">
-              <div className="conf-bar-fill" style={{ transform: `scaleX(${(advice.confidencePct ?? 0) / 100})` }} />
-            </div>
-            {advice.confidenceReasons.map((r, i) => (
-              <p key={i} className="muted small" style={{ margin: '3px 0' }}>• {r}</p>
-            ))}
-          </div>
-          <div className="one-var-banner" style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
-            <BulbIcon size={18} /> <span>{advice.reminder}</span>
+            <div className="coach-label">על מה זה מבוסס</div>
+            <AdviceBasis advice={advice} />
           </div>
 
           {/* סיום הכיול — רק בלחיצה שלך. המנוע ממליץ, לא סוגר. */}
@@ -1120,8 +1024,8 @@ export function NewShotScreen({ navigate }: { navigate: (s: Screen) => void }) {
               </button>
               <p className="muted small" style={{ margin: '6px 0 0' }}>
                 {advice.dialIn.readyToConfirm
-                  ? 'יש בסשן שוט טוב מספיק. אישור ישמור אותו כמתכון של הפולים האלה ויסגור את הכיול.'
-                  : 'אפשר לסגור בכל רגע — הכיול נועד לך, לא להפך. השוט הטוב ביותר בסשן יישמר כמתכון.'}
+                  ? 'שני שוטים טובים באותן הגדרות. אישור ישמור אותן כמתכון של הפולים האלה ויסגור את הכיול.'
+                  : 'אפשר לסגור בכל רגע. עדיין אין שני שוטים טובים באותן הגדרות, ולכן יישמר השוט הטוב ביותר בכיול.'}
               </p>
               <button className="btn secondary block" style={{ marginTop: 8 }} onClick={stopDialIn}>
                 עצור את הכיול בלי לשמור מתכון
@@ -1133,7 +1037,7 @@ export function NewShotScreen({ navigate }: { navigate: (s: Screen) => void }) {
               <CheckIcon size={18} />
               <span>
                 {dialInClosed === 'done'
-                  ? 'הכיול נסגר והמתכון נשמר. מכאן המוח חוזר למצב היומיומי על הפולים האלה.'
+                  ? 'הכיול נסגר והמתכון נשמר.'
                   : 'הכיול נעצר. השוטים נשמרו כרגיל, ולא נקבע מתכון.'}
               </span>
             </div>
````

- [ ] **Step 2: Run the type check and all tests together**

```bash
npx tsc -b & npm test; wait $!
```

Expected: no type errors, 339 tests passed, 1 skipped.

- [ ] **Step 3: Commit**

```bash
git add src/db/repositories.ts src/domain/types.ts src/ui/AdviceParts.tsx src/ui/NewShotScreen.tsx
git commit -m "feat: ההמלצה אחרי שמירה והצעת עצירה שמחכה לאישור" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

---

### Task 7: Settings: stop, time range and dial change

The stop and the range become editable and are checked before saving. The grinder form lists the shots where the grind number jumped by 4 steps or more, and Naor picks the one where the numbering changed. A bean with an accepted stop gets a button back to the fixed stop.

**Files:**
- Create: `src/ui/TargetSettings.tsx`
- Modify: `src/services/coffee/grinderResponse.ts`, `src/services/coffee/target.ts`, `src/ui/BeansScreen.tsx`, `src/ui/SettingsScreen.tsx`
- Test: `src/services/coffee/grinderResponse.test.ts`, `src/services/coffee/target.test.ts`

**Interfaces:**
- Consumes: `parseNumber` (Task 5), `grinder.dialResetAt` (part 1)
- Produces: `targetSettingsError(stop, min, max): string | null`
- Produces: `dialJumps(shots, grinder): { at: string; from: number; to: number }[]`
- Produces: `<TargetSettings user />`

- [ ] **Step 1: Write the failing tests**

Change `src/services/coffee/grinderResponse.test.ts`:

````diff
diff --git a/src/services/coffee/grinderResponse.test.ts b/src/services/coffee/grinderResponse.test.ts
--- a/src/services/coffee/grinderResponse.test.ts
+++ b/src/services/coffee/grinderResponse.test.ts
@@ -1,5 +1,5 @@
 import { describe, expect, it } from 'vitest';
-import { grindIncrement, learnGrinderResponse, sameNumbering } from './grinderResponse';
+import { dialJumps, grindIncrement, learnGrinderResponse, sameNumbering } from './grinderResponse';
 import { bag, grinder, learned4, shot } from './testData';
 
 const learn = (shots = learned4, g = grinder) => learnGrinderResponse(shots, g, [bag], 28);
@@ -158,3 +158,13 @@ describe('sameNumbering', () => {
     expect(sameNumbering(grinder, before)).toBe(true);
   });
 });
+
+describe('dialJumps', () => {
+  it('lists jumps of 4 steps or more on this grinder, in time order', () => {
+    const shots = [shot(3, { grindSetting: 8 }), shot(1, { grindSetting: 0.4 }), shot(2, { grindSetting: 30, grinderId: 'x' }),
+      shot(4, { grindSetting: 9 })];
+    expect(dialJumps(shots, grinder)).toEqual([{ at: shot(3).createdAt, from: 0.4, to: 8 }]);
+    expect(dialJumps([shot(1, { grindSetting: 5 }), shot(2, { grindSetting: 7 })], { ...grinder, scaleStep: 0.5 })).toHaveLength(1);
+    expect(dialJumps([], grinder)).toEqual([]);
+  });
+});
````

Change `src/services/coffee/target.test.ts`:

````diff
diff --git a/src/services/coffee/target.test.ts b/src/services/coffee/target.test.ts
--- a/src/services/coffee/target.test.ts
+++ b/src/services/coffee/target.test.ts
@@ -1,7 +1,7 @@
 import { describe, expect, it } from 'vitest';
 import type { RoastLevel } from '../../domain/types';
 import { confirmedRecipe } from './consistency';
-import { targetFor, timerRange } from './target';
+import { targetFor, targetSettingsError, timerRange } from './target';
 import { bean, shot, user } from './testData';
 
 describe('targetFor', () => {
@@ -60,3 +60,14 @@ describe('targetFor', () => {
     expect(timerRange(t).max).toBeCloseTo(33.86, 2);
   });
 });
+
+describe('targetSettingsError', () => {
+  it('accepts the defaults and rejects what cannot work', () => {
+    expect(targetSettingsError(28, 27, 32)).toBeNull();
+    expect(targetSettingsError(0, 27, 32)).toContain('העצירה');
+    expect(targetSettingsError(null, 27, 32)).toContain('העצירה');
+    expect(targetSettingsError(28, null, 32)).toContain('הזמן');
+    expect(targetSettingsError(28, 32, 27)).toContain('המרבי');
+    expect(targetSettingsError(28, 30, 31)).toContain('המרבי');
+  });
+});
````

- [ ] **Step 2: Run them to see them fail**

```bash
npx vitest run grinderResponse target
```

Expected: FAIL. 2 tests fail: `dialJumps is not a function` and `targetSettingsError is not a function`.

- [ ] **Step 3: Implement**

Change `src/services/coffee/grinderResponse.ts`:

````diff
diff --git a/src/services/coffee/grinderResponse.ts b/src/services/coffee/grinderResponse.ts
--- a/src/services/coffee/grinderResponse.ts
+++ b/src/services/coffee/grinderResponse.ts
@@ -76,3 +76,18 @@ export function learnGrinderResponse(
   const r = sxy / Math.sqrt(sxx * syy);
   return secPerStep >= MIN_SEC_PER_STEP && r <= -MIN_CORRELATION ? { secPerStep, shots: n } : null;
 }
+
+const JUMP_STEPS = 4;
+
+// שוטים שבהם דרגת הטחינה קפצה — מועמדים לרגע שבו השתנה המספור בחוגה
+export function dialJumps(shots: Shot[], grinder: Grinder): { at: string; from: number; to: number }[] {
+  const mine = shots
+    .filter((s) => s.grinderId === grinder.id)
+    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
+  return mine.flatMap((s, i) => {
+    const before = mine[i - 1];
+    return before && Math.abs(s.grindSetting - before.grindSetting) >= JUMP_STEPS * (grinder.scaleStep || 1) - EPS
+      ? [{ at: s.createdAt, from: before.grindSetting, to: s.grindSetting }]
+      : [];
+  });
+}
````

Change `src/services/coffee/target.ts`:

````diff
diff --git a/src/services/coffee/target.ts b/src/services/coffee/target.ts
--- a/src/services/coffee/target.ts
+++ b/src/services/coffee/target.ts
@@ -58,3 +58,11 @@ export function timerRange(t: Target): { min: number; max: number } {
   const raw = (sec: number) => FIRST_DROPS_SEC + (sec - FIRST_DROPS_SEC) * (t.stop / t.refStop);
   return { min: raw(t.minSec), max: raw(t.maxSec) };
 }
+
+// בדיקת ההגדרות לפני שמירה. null = תקין
+export function targetSettingsError(stop: number | null, min: number | null, max: number | null): string | null {
+  if (stop === null || stop < 10 || stop > 60) return 'משקל העצירה צריך להיות בין 10 ל-60 גרם.';
+  if (min === null || max === null || min < 10 || max > 60) return 'הזמן צריך להיות בין 10 ל-60 שניות.';
+  if (max - min < 2) return 'הזמן המרבי צריך להיות גדול מהמזערי בשתי שניות לפחות.';
+  return null;
+}
````

Change `src/ui/BeansScreen.tsx`:

````diff
diff --git a/src/ui/BeansScreen.tsx b/src/ui/BeansScreen.tsx
--- a/src/ui/BeansScreen.tsx
+++ b/src/ui/BeansScreen.tsx
@@ -151,6 +151,15 @@ export function BeansScreen() {
             {/* סוג הקלייה — קובע מאיזה תאריך נספרת הטריות */}
             <RoastTypePicker bean={bean} />
 
+            {bean.acceptedStopGrams != null && (
+              <p className="small" style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
+                <span>עצירה מיוחדת לפולים האלה: {bean.acceptedStopGrams} גרם</span>
+                <button className="btn small secondary" onClick={() => beanRepo.put({ ...bean, acceptedStopGrams: null })}>
+                  חזור לעצירה הקבועה
+                </button>
+              </p>
+            )}
+
             {beanBags.map((bag) => {
               const usage = computeBagUsage(bag, shots);
               const fresh = computeFreshness(bag.roastDate, bag.openDate, bean.roastType);
````

Change `src/ui/SettingsScreen.tsx`:

````diff
diff --git a/src/ui/SettingsScreen.tsx b/src/ui/SettingsScreen.tsx
--- a/src/ui/SettingsScreen.tsx
+++ b/src/ui/SettingsScreen.tsx
@@ -2,12 +2,14 @@ import { useRef, useState } from 'react';
 import { useLiveQuery } from 'dexie-react-hooks';
 import { db } from '../db/database';
 import { grinderRepo, machineRepo, maintenanceRepo, userRepo, wipeAllData } from '../db/repositories';
-import type { Grinder, GrinderType, Machine } from '../domain/types';
+import type { Grinder, GrinderType, Machine, Shot } from '../domain/types';
 import { seedIfEmpty } from '../db/database';
 import { MAINTENANCE_RULES, computeMaintenanceStatus } from '../services/maintenance';
 import { exportBackup, exportCsv, exportExcel, getLastBackupAt, restoreBackup, shareBackup } from '../services/importExport';
 import { createSnapshot, formatSize, listSnapshots, restoreSnapshot } from '../services/snapshots';
+import { dialJumps } from '../services/coffee/grinderResponse';
 import { ConfirmButton, Field } from './components';
+import { TargetSettings } from './TargetSettings';
 import { formatDate, formatDateTime } from './labels';
 import { ChartIcon, CheckIcon, ClipboardIcon, EditIcon, PackageIcon, PlusIcon, SaveIcon, SoapIcon, TimerIcon, ToolsIcon, TrashIcon, UserIcon, WarnIcon } from './icons';
 
@@ -64,8 +66,10 @@ export function SettingsScreen() {
         </div>
       </div>
 
+      <TargetSettings user={user} />
+
       {/* ציוד */}
-      <EquipmentCard machines={machines} grinders={grinders} userId={user.id} />
+      <EquipmentCard machines={machines} grinders={grinders} shots={shots} userId={user.id} />
 
 
       {/* תחזוקה */}
@@ -258,7 +262,8 @@ export function SettingsScreen() {
 }
 
 // ===== ניהול ציוד: מכונות ומטחנות =====
-function EquipmentCard({ machines, grinders, userId }: {
+function EquipmentCard({ machines, grinders, shots, userId }: {
+  shots: Shot[];
   machines: Machine[];
   grinders: Grinder[];
   userId: string;
@@ -353,6 +358,7 @@ function EquipmentCard({ machines, grinders, userId }: {
       {editingGrinder && (
         <GrinderForm
           initial={editingGrinder}
+          jumps={dialJumps(shots, editingGrinder)}
           onClose={() => setEditingGrinder(null)}
           onSave={async (fields) => {
             await grinderRepo.put({ ...editingGrinder, ...fields });
@@ -408,9 +414,10 @@ function MachineForm({ initial, onSave, onClose }: {
   );
 }
 
-function GrinderForm({ initial, onSave, onClose }: {
+function GrinderForm({ initial, jumps = [], onSave, onClose }: {
   initial?: Grinder;
-  onSave: (fields: { name: string; type: GrinderType; scaleMin: number; scaleMax: number; scaleStep: number }) => void;
+  jumps?: ReturnType<typeof dialJumps>;
+  onSave: (fields: Pick<Grinder, 'name' | 'type' | 'scaleMin' | 'scaleMax' | 'scaleStep' | 'dialResetAt'>) => void;
   onClose: () => void;
 }) {
   const [name, setName] = useState(initial?.name ?? '');
@@ -418,6 +425,13 @@ function GrinderForm({ initial, onSave, onClose }: {
   const [scaleMin, setScaleMin] = useState(String(initial?.scaleMin ?? 0));
   const [scaleMax, setScaleMax] = useState(String(initial?.scaleMax ?? 40));
   const [scaleStep, setScaleStep] = useState(String(initial?.scaleStep ?? 1));
+  const [dialResetAt, setDialResetAt] = useState(initial?.dialResetAt ?? '');
+  const resetOptions = [
+    ...jumps.map((j) => ({ at: j.at, label: `${formatDateTime(j.at)} — מ-${j.from} ל-${j.to}` })),
+    // הרגע השמור נשאר ברשימה גם אם השוט שלו נערך או נמחק
+    ...(dialResetAt && !jumps.some((j) => j.at === dialResetAt)
+      ? [{ at: dialResetAt, label: formatDateTime(dialResetAt) }] : []),
+  ];
   return (
     <div style={{ background: 'var(--bg-elevated)', borderRadius: 12, padding: 12, margin: '8px 0' }}>
       <div className="field-row">
@@ -442,6 +456,19 @@ function GrinderForm({ initial, onSave, onClose }: {
           <input type="number" step="0.1" value={scaleStep} onChange={(e) => setScaleStep(e.target.value)} />
         </Field>
       </div>
+      {resetOptions.length > 0 && (
+        <>
+          <Field label="המספור בחוגה השתנה החל מהשוט">
+            <select value={dialResetAt} onChange={(e) => setDialResetAt(e.target.value)}>
+              <option value="">לא השתנה</option>
+              {resetOptions.map((o) => <option key={o.at} value={o.at}>{o.label}</option>)}
+            </select>
+          </Field>
+          <p className="muted small" style={{ marginTop: 0 }}>
+            בחר רק אם המספרים עצמם זזו (כיול או ניקוי), לא כשעברת לפולים אחרים. דרגות מלפני הרגע הזה לא יושוו לדרגות של היום.
+          </p>
+        </>
+      )}
       <div className="btn-row">
         <button className="btn small secondary" onClick={onClose}>ביטול</button>
         <button
@@ -451,6 +478,7 @@ function GrinderForm({ initial, onSave, onClose }: {
             scaleMin: parseFloat(scaleMin) || 0,
             scaleMax: parseFloat(scaleMax) || 40,
             scaleStep: parseFloat(scaleStep) || 1,
+            dialResetAt: dialResetAt || undefined,
           })}
         >
           <SaveIcon size={18} /> שמירה
````

Create `src/ui/TargetSettings.tsx`:

````tsx
import { useState } from 'react';
import { userRepo } from '../db/repositories';
import type { UserProfile } from '../domain/types';
import {
  DEFAULT_STOP_GRAMS, DEFAULT_TIME_MAX_SEC, DEFAULT_TIME_MIN_SEC, targetSettingsError,
} from '../services/coffee/target';
import { parseNumber } from '../services/shotForm';
import { Field } from './components';
import { SaveIcon, TargetIcon } from './icons';

// העצירה והטווח שלפיהם נשפט כל שוט
export function TargetSettings({ user }: { user: UserProfile }) {
  const [stop, setStop] = useState(String(user.preferredStopGrams ?? DEFAULT_STOP_GRAMS));
  const [min, setMin] = useState(String(user.preferredTimeMinSec ?? DEFAULT_TIME_MIN_SEC));
  const [max, setMax] = useState(String(user.preferredTimeMaxSec ?? DEFAULT_TIME_MAX_SEC));
  const [saved, setSaved] = useState(false);
  const values = [parseNumber(stop), parseNumber(min), parseNumber(max)] as const;
  const error = targetSettingsError(...values);
  const edit = (set: (v: string) => void) => (e: { target: { value: string } }) => {
    set(e.target.value);
    setSaved(false);
  };
  return (
    <div className="card">
      <h2><TargetIcon size={20} /> העצירה והזמן שלי</h2>
      <div className="field-row thirds">
        <Field label="עצירה (גרם)">
          <input type="number" step="0.5" inputMode="decimal" value={stop} onChange={edit(setStop)} />
        </Field>
        <Field label="מ־ (שניות)">
          <input type="number" inputMode="numeric" value={min} onChange={edit(setMin)} />
        </Field>
        <Field label="עד (שניות)">
          <input type="number" inputMode="numeric" value={max} onChange={edit(setMax)} />
        </Field>
      </div>
      <p className="muted small" style={{ marginTop: 0 }}>
        כל שוט נשפט לפי הזמן שלוקח להגיע לעצירה הזו. הטפטוף שאחריה לא נספר.
      </p>
      {error && <p className="small" role="alert" style={{ color: 'var(--bad)' }}>{error}</p>}
      {saved && <p className="small" role="status" style={{ color: 'var(--good)' }}>נשמר.</p>}
      <button
        className="btn small" disabled={error !== null}
        onClick={async () => {
          const [preferredStopGrams, preferredTimeMinSec, preferredTimeMaxSec] = values as readonly [number, number, number];
          await userRepo.update({ ...user, preferredStopGrams, preferredTimeMinSec, preferredTimeMaxSec });
          setSaved(true);
        }}
      >
        <SaveIcon size={17} /> שמירה
      </button>
    </div>
  );
}
````

- [ ] **Step 4: Run the type check and all tests together**

```bash
npx tsc -b & npm test; wait $!
```

Expected: no type errors, 341 tests passed, 1 skipped.

- [ ] **Step 5: Commit**

```bash
git add src/services/coffee/grinderResponse.test.ts src/services/coffee/target.test.ts src/services/coffee/grinderResponse.ts src/services/coffee/target.ts src/ui/BeansScreen.tsx src/ui/SettingsScreen.tsx src/ui/TargetSettings.tsx
git commit -m "feat: הגדרות עצירה וטווח זמן, וסימון שינוי מספור בחוגה" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

---

### Task 8: Home screen

The home screen shows the instruction, the measurements behind it and the stop offer. Prep spread uses only truly identical shots.

**Files:**
- Create: `src/services/coffee/summary.ts`
- Modify: `src/ui/HomeScreen.tsx`
- Test: `src/services/coffee/summary.test.ts`

**Interfaces:**
- Consumes: `<AdviceBasis>`, `<StopOffer>` (Task 6), `prepSpread`, `sameNumbering`
- Produces: `latestPrepSpread(shots, bags, grinders): PrepSpread | null` in `coffee/summary.ts`

- [ ] **Step 1: Write the failing tests**

Create `src/services/coffee/summary.test.ts`:

````ts
import { describe, expect, it } from 'vitest';
import { latestPrepSpread } from './summary';
import { bag, grinder, shot } from './testData';

describe('latestPrepSpread', () => {
  const six = [28, 30, 28, 30, 28, 30].map((brewTimeSec, i) => shot(i + 1, { brewTimeSec }));
  it('measures the settings of the last measured shot', () => {
    const unmeasured = shot(9, { yieldStopGrams: null, grindSetting: 12 });
    const excluded = shot(8, { excluded: true, grindSetting: 12 });
    expect(latestPrepSpread([unmeasured, excluded, ...six], [bag], [grinder])).toMatchObject({ shots: 6, unstable: false });
    expect(latestPrepSpread([shot(9, { grindSetting: 12 }), ...six], [bag], [grinder])).toBeNull();
  });
  it('does not mix the two sides of a dial change', () => {
    const reset = { ...grinder, dialResetAt: shot(4).createdAt };
    expect(latestPrepSpread(six, [bag], [reset])).toBeNull();
  });
  it('is empty without shots or grinder', () => {
    expect(latestPrepSpread([], [bag], [grinder])).toBeNull();
    expect(latestPrepSpread(six, [bag], [])).toBeNull();
  });
});
````

- [ ] **Step 2: Run them to see them fail**

```bash
npx vitest run summary
```

Expected: FAIL. `Cannot find module './summary'`.

- [ ] **Step 3: Implement**

Create `src/services/coffee/summary.ts`:

````ts
import type { Bag, Grinder, Shot } from '../../domain/types';
import { isAnalyzable } from '../shotFilter';
import { newestFirst, prepSpread, type PrepSpread } from './consistency';
import { sameNumbering } from './grinderResponse';
import { measuredStop } from './measurements';

// סיכומים על הרבה שוטים, למסכי הנתונים. אותם מספרים שהמנוע עובד לפיהם

// הפיזור על ההגדרות של השוט המדוד האחרון ברשימה. מספרי טחינה מלפני
// החלפת המספור בחוגה לא נכנסים
export function latestPrepSpread(shots: Shot[], bags: Bag[], grinders: Grinder[]): PrepSpread | null {
  const last = shots.filter((s) => isAnalyzable(s) && measuredStop(s) !== null).sort(newestFirst)[0];
  const grinder = grinders.find((g) => g.id === last?.grinderId);
  if (!last || !grinder) return null;
  return prepSpread(
    last,
    shots.filter((s) => sameNumbering(grinder, s.createdAt, last.createdAt)),
    bags.find((b) => b.id === last.bagId),
  );
}
````

Change `src/ui/HomeScreen.tsx`:

````diff
diff --git a/src/ui/HomeScreen.tsx b/src/ui/HomeScreen.tsx
--- a/src/ui/HomeScreen.tsx
+++ b/src/ui/HomeScreen.tsx
@@ -2,17 +2,20 @@ import { useState, type ReactNode } from 'react';
 import { useLiveQuery } from 'dexie-react-hooks';
 import { db } from '../db/database';
 import { computeInsights } from '../services/learning';
-import { confidenceLabel, daysSince } from '../services/recommendation';
+import { daysSince } from '../services/dates';
 import { computeMaintenanceStatus } from '../services/maintenance';
 import { computeBackupStatus, shareBackup } from '../services/importExport';
 import { AGED_OPTIMAL_DAYS, computeFreshness, computeWinningWindow } from '../services/freshness';
 import { computeBagUsage, ratingTrend, weeklySummary } from '../services/stats';
-import { computeAgingSlope, computePrepTightness, computeRepeatability, prepTightnessTrend } from '../services/aging';
+import { computeAgingSlope } from '../services/aging';
+import { latestPrepSpread } from '../services/coffee/summary';
+import { DEFAULT_STOP_GRAMS } from '../services/coffee/target';
 import { makePersonalWindowResolver } from '../services/targetWindow';
 import { nextShotRecommendation } from '../services/nextShot';
 import type { RoastLevel, Shot } from '../domain/types';
+import { AdviceBasis, StopOffer } from './AdviceParts';
 import { CountUp, DialInLadder, StatTile, EmptyState, ScreenSkeleton, useRevealOnView } from './components';
-import { ratingClass } from './labels';
+import { confidenceText, ratingClass } from './labels';
 import { BeanIcon, ChevronDownIcon, CupIcon, LeafIcon, SaveIcon, SoapIcon, TargetIcon, TrendDownIcon, TrendIcon, WarnIcon } from './icons';
 import type { Screen } from '../App';
 
@@ -127,6 +130,7 @@ export function HomeScreen({ navigate }: { navigate: (s: Screen) => void }) {
     : null;
 
   const recommendation = next?.recommendation ?? null;
+  const advice = next?.advice ?? null;
   const dialInAdvice = next?.session ? next.advice : null;
   const dialInState = dialInAdvice?.dialIn ?? null;
   const dialInBean = next?.session ? activeBagBean : null;
@@ -149,9 +153,7 @@ export function HomeScreen({ navigate }: { navigate: (s: Screen) => void }) {
   const backupStatus = computeBackupStatus(shots);
 
   // ---- הזדקנות וחזרתיות לשקית הפעילה ----
-  // שני מדדים מאותה מדידה: כמה הזמן נודד בגלל הפולים, וכמה הוא נודד
-  // כשהם לא. השני הוא היחיד שבשליטתך, ולכן הוא שמחליף את "השוט הטוב
-  // ביותר" — מדד פסגה שלא אומר כלום על כמה בקרים יצאו כמו שרצית.
+  // כמה הזמן נודד בגלל הפולים, וכמה הוא נודד כשאותן הגדרות חוזרות.
   const activeBagForAge = lastBag && !lastBag.finished ? lastBag : null;
   const activeBagShots = activeBagForAge
     ? shots.filter((s) => s.bagId === activeBagForAge.id)
@@ -160,17 +162,7 @@ export function HomeScreen({ navigate }: { navigate: (s: Screen) => void }) {
   const agingSlope = activeBagForAge
     ? computeAgingSlope(activeBagShots, [activeBagForAge], activeBagAge)
     : null;
-  const repeatability = activeBagForAge
-    ? computeRepeatability(activeBagShots, [activeBagForAge], agingSlope)
-    : null;
-  // רמת ההידוק הכללית ומגמתה. הפער של קבוצה אחת רגיש לחריג בודד;
-  // סטיית התקן על כל הקבוצות היא המספר שאמור לרדת כשהפאק משתפר.
-  const tightness = activeBagForAge
-    ? computePrepTightness(activeBagShots, [activeBagForAge], agingSlope)
-    : null;
-  const tightnessTrend = activeBagForAge
-    ? prepTightnessTrend(activeBagShots, [activeBagForAge])
-    : null;
+  const spread = latestPrepSpread(activeBagShots, bags, grinders);
 
   // התראת טריות: איפה השקית הפעילה ביחס לחלון הטריות.
   // עדיפות לחלון האישי (מההיסטוריה) — אך רק אם הוא סביר (מתחיל עד יום 30).
@@ -524,6 +516,14 @@ export function HomeScreen({ navigate }: { navigate: (s: Screen) => void }) {
               )}
             </div>
 
+            {advice && <p className="small" style={{ margin: '0 0 8px' }}>{advice.instruction}</p>}
+            {advice?.stopOffer && activeBag && (
+              <StopOffer
+                key={activeBag.id}
+                offer={advice.stopOffer} bean={activeBagBean} bag={activeBag}
+                fixedStop={user?.preferredStopGrams ?? DEFAULT_STOP_GRAMS}
+              />
+            )}
             <button className="btn block" onClick={() => navigate('new-shot')}>
               <CupIcon size={20} /> התחל שוט חדש
             </button>
@@ -534,16 +534,16 @@ export function HomeScreen({ navigate }: { navigate: (s: Screen) => void }) {
                 {recommendation.grindSetting !== null && grindDelta !== 0
                   ? `למה טחינה ${recommendation.grindSetting}?`
                   : 'למה ההמלצה הזו?'}
-                {' · '}{shortConfidence(recommendation.confidence)}
+                {advice && ` · ${confidenceText(advice)}`}
               </summary>
-              {recommendation.reasons[0] && (
-                <p className="muted small" style={{ margin: '0 0 4px' }}>
-                  {recommendation.reasons[0].replace(/^🧠\s*/, '')}
-                </p>
-              )}
-              <p className="muted small" style={{ margin: 0 }}>
-                {confidenceLabel(recommendation.confidence, recommendation.basedOnShots)}
-              </p>
+              {advice ? (
+                <>
+                  <p className="muted small" style={{ margin: '0 0 4px' }}>{advice.diagnosis} {advice.expectedResult}</p>
+                  <AdviceBasis advice={advice} />
+                </>
+              ) : recommendation.reasons.map((r) => (
+                <p key={r} className="muted small" style={{ margin: '0 0 4px' }}>{r}</p>
+              ))}
             </details>
           </>
         ) : (
@@ -566,38 +566,21 @@ export function HomeScreen({ navigate }: { navigate: (s: Screen) => void }) {
         <div className="stat-grid cols-3">
           <StatTile value={<CountUp value={insights.shotCount} />} label="שוטים סה״כ" />
           <StatTile
-            value={tightness ? <CountUp value={tightness.stdevSec} decimals={1} prefix="±" /> : '—'}
+            value={spread ? <CountUp value={spread.sdSec} decimals={1} prefix="±" /> : '—'}
             label="פיזור ההכנה (שנ׳)"
           />
           <StatTile
-            value={
-              tightnessTrend
-                ? <CountUp value={tightnessTrend.deltaSec} decimals={1} prefix={tightnessTrend.deltaSec > 0 ? '+' : ''} />
-                : '—'
-            }
-            label={tightnessTrend && tightnessTrend.deltaSec < 0 ? 'מתהדק' : 'שינוי בפיזור'}
+            value={insights.shotCount ? <CountUp value={insights.avgRating} decimals={1} /> : '—'}
+            label="דירוג ממוצע"
           />
         </div>
-        {tightnessTrend && (
-          <p className="small" style={{ marginTop: 10 }}>
-            {tightnessTrend.deltaSec < -0.2
-              ? `ההכנה שלך מתהדקת: הפיזור ירד מ-±${tightnessTrend.previous} ל-±${tightnessTrend.recent} שניות.`
-              : tightnessTrend.deltaSec > 0.2
-                ? `הפיזור גדל מ-±${tightnessTrend.previous} ל-±${tightnessTrend.recent} שניות — שווה לחזור לבסיסי הפאק.`
-                : `הפיזור יציב סביב ±${tightnessTrend.recent} שניות.`}
-          </p>
-        )}
-        {repeatability && (
-          <p className="small" style={{ marginTop: 6 }}>
-            <b>{repeatability.shots} שוטים</b> על טחינה {repeatability.grindSetting} ומנה{' '}
-            {repeatability.doseGrams} גרם — אותן הגדרות בדיוק — נפרשו על{' '}
-            <b>{repeatability.spreadSec} שניות</b>
-            {repeatability.ageAdjusted ? ' (אחרי נטרול הזדקנות הפולים)' : ''}.{' '}
-            {repeatability.spreadSec >= 6
-              ? 'את הפער הזה לא גרמו ההגדרות ולא הפולים — הוא ההכנה.'
-              : 'זה הפיזור הטבעי שלך. כל שיפור מכאן מגיע מהפאק, לא מהמספרים.'}
-          </p>
-        )}
+        <p className="small" style={{ marginTop: 10 }}>
+          {spread
+            ? `${spread.shots} שוטים זהים, באותה טחינה, מנה, עצירה וטמפרטורה, נבדלים ב-±${spread.sdSec.toFixed(1)} שניות. ${spread.unstable
+              ? 'זה הרבה: כדאי לחזור לבסיס — פיזור אחיד והידוק ישר — לפני שמשנים הגדרות.'
+              : 'זו הכנה יציבה.'}`
+            : 'פיזור ההכנה יופיע אחרי שישה שוטים באותן הגדרות בשקית הנוכחית.'}
+        </p>
         {agingSlope?.measured && (
           <p className="muted small" style={{ marginTop: 6 }}>
             {agingSlope.meaningful
@@ -666,16 +649,6 @@ function timeGreeting(name?: string): { main: string; sub: string } {
   return { main: `ערב טוב${who}`, sub: 'שוט ערב — נהנים בכיף, רק שהקפאין לא יעיר אותך.' };
 }
 
-// תווית ביטחון קצרה ל-summary של "למה?" — הניסוח המלא נשאר בתוך הפירוט
-function shortConfidence(c: 'rules' | 'low' | 'medium' | 'high'): string {
-  switch (c) {
-    case 'rules': return 'כללים מקצועיים';
-    case 'low': return 'ביטחון נמוך';
-    case 'medium': return 'ביטחון בינוני';
-    case 'high': return 'ביטחון גבוה';
-  }
-}
-
 function shortMaintLabel(kind: string): string {
   switch (kind) {
     case 'machine-backflush': return 'שטיפת מכונה';
````

- [ ] **Step 4: Run the type check and all tests together**

```bash
npx tsc -b & npm test; wait $!
```

Expected: no type errors, 344 tests passed, 1 skipped.

- [ ] **Step 5: Commit**

```bash
git add src/services/coffee/summary.test.ts src/services/coffee/summary.ts src/ui/HomeScreen.tsx
git commit -m "feat: מסך הבית מציג את ההוראה ואת המדידות שמאחוריה" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

---

### Task 9: Journal and the advice check

Flow in the journal uses the stop weight and stays blank without one. The newest shot of an open bag shows live advice, and older shots show what was said then, marked when it came from the old engine. Editing uses the same fields and checks as a new shot. A small grind move counts as followed only if the dial really moved.

**Files:**
- Modify: `src/services/adviceAudit.ts`, `src/services/nextShot.ts`, `src/ui/ShotsScreen.tsx`, `src/ui/labels.ts`
- Test: `src/services/adviceAudit.test.ts`, `src/services/nextShot.test.ts`

**Interfaces:**
- Consumes: `nextShotRecommendation` (Task 4), `checkShot`, `<WeightFields>`, `<StrengthAndFlow>` (Task 5), `<AdviceBasis>` (Task 6)
- Produces: `adviceForShot(input: DecideInput): AiAdvice` in `nextShot.ts`
- Produces: `AdviceOutcome.engineVersion: number | null`
- Produces: `isAdviceFollowed(advice, shot, next): boolean | null`
- Produces: `adviceOutcomeForShot(shot, allShots, grinder?)`, `auditAllAdvice(shots, grinders)`

- [ ] **Step 1: Write the failing tests**

Create `src/services/adviceAudit.test.ts`:

````ts
import { describe, expect, it } from 'vitest';
import type { AiAdvice, Shot } from '../domain/types';
import { adviceOutcomeForShot, auditAllAdvice, isAdviceFollowed } from './adviceAudit';
import { grinder, shot } from './coffee/testData';

const scale = { min: grinder.scaleMin, max: grinder.scaleMax, step: grinder.scaleStep };

function advice(changeKind: AiAdvice['changeKind'], over: Partial<AiAdvice> = {}): AiAdvice {
  return {
    engineVersion: 3, tone: 'warn', lastShotSummary: '', diagnosis: '', changeKind, changeLabel: '',
    instruction: '', expectedResult: '', confidenceReasons: [], warnings: [], recipeNote: null,
    reminder: '', grinderScale: scale,
    targets: { doseGrams: 16, yieldGrams: 31.5, stopGrams: 28, grindSetting: 15, machineTemp: 'medium' },
    ...over,
  };
}
const targets = (over: Partial<AiAdvice['targets']>) => ({ targets: { ...advice('grind').targets, ...over } });

describe('isAdviceFollowed', () => {
  it('a small grind move counts only when the dial really moved', () => {
    const small = advice('grind', targets({ grindSetting: 14.8 }));
    expect(isAdviceFollowed(small, shot(1), shot(2, { grindSetting: 15 }))).toBe(false);
    expect(isAdviceFollowed(small, shot(1), shot(2, { grindSetting: 14.8 }))).toBe(true);
    const large = advice('grind', targets({ grindSetting: 12 }));
    expect(isAdviceFollowed(large, shot(1), shot(2, { grindSetting: 13 }))).toBe(true);
    expect(isAdviceFollowed(large, shot(1), shot(2, { grindSetting: 13.5 }))).toBe(false);
  });
  it('a stop is judged by the measured stop, and is unknown without it', () => {
    const stop = advice('stop', { stopOffer: { from: 28, to: 26 } });
    expect(isAdviceFollowed(stop, shot(1), shot(2, { yieldStopGrams: 27 }))).toBe(true);
    expect(isAdviceFollowed(stop, shot(1), shot(2, { yieldStopGrams: 28 }))).toBe(false);
    expect(isAdviceFollowed(stop, shot(1), shot(2, { yieldStopGrams: null }))).toBeNull();
  });
  it('going back means both grind and temperature', () => {
    const back = advice('back', targets({ grindSetting: 14, machineTemp: 'high' }));
    expect(isAdviceFollowed(back, shot(1), shot(2, { grindSetting: 14, machineTemp: 'high' }))).toBe(true);
    expect(isAdviceFollowed(back, shot(1), shot(2, { grindSetting: 14 }))).toBe(false);
  });
  it('keeping the recipe means the same grind, temperature, dose and stop', () => {
    expect(isAdviceFollowed(advice('none'), shot(1), shot(2))).toBe(true);
    expect(isAdviceFollowed(advice('none'), shot(1), shot(2, { yieldStopGrams: 31 }))).toBe(false);
    expect(isAdviceFollowed(advice('none'), shot(1), shot(2, { machineTemp: 'high' }))).toBe(false);
  });
  it('old advice keeps the tolerance it was given with', () => {
    const old = advice('grind', { engineVersion: undefined, ...targets({ grindSetting: 14.8 }) });
    expect(isAdviceFollowed(old, shot(1), shot(2, { grindSetting: 15 }))).toBe(true);
  });
});

describe('auditAllAdvice', () => {
  const finer = advice('grind', targets({ grindSetting: 14 }));
  const pair = (a: AiAdvice, next: Partial<Shot> = {}): Shot[] => [
    shot(2, { grindSetting: 14, rating: 8, ...next }), shot(1, { aiAdvice: a }),
  ];
  it('marks each result with its engine', () => {
    expect(auditAllAdvice(pair(finer), [grinder])).toMatchObject([
      { shotId: 's1', nextShotId: 's2', engineVersion: 3, followed: true, improved: true },
    ]);
    expect(auditAllAdvice(pair({ ...finer, engineVersion: undefined }), [grinder]))
      .toMatchObject([{ engineVersion: null }]);
  });
  it('leaves out what cannot be judged', () => {
    expect(auditAllAdvice(pair(advice('repeat')), [grinder])).toEqual([]);
    expect(auditAllAdvice(pair(finer, { excluded: true }), [grinder])).toEqual([]);
    expect(auditAllAdvice(pair(finer), [{ ...grinder, scaleStep: 0.5 }])).toEqual([]);
    expect(auditAllAdvice(pair(finer), [{ ...grinder, dialResetAt: shot(2).createdAt }])).toEqual([]);
  });
  it('one shot gives the same answer as the full list', () => {
    const shots = pair(finer);
    expect(adviceOutcomeForShot(shots[1], shots, grinder)).toEqual(auditAllAdvice(shots, [grinder])[0]);
    expect(adviceOutcomeForShot(shots[0], shots, grinder)).toBeNull();
  });
});
````

Change `src/services/nextShot.test.ts`:

````diff
diff --git a/src/services/nextShot.test.ts b/src/services/nextShot.test.ts
--- a/src/services/nextShot.test.ts
+++ b/src/services/nextShot.test.ts
@@ -1,7 +1,7 @@
 import { describe, expect, it } from 'vitest';
 import type { DialInSession, Grinder, Shot } from '../domain/types';
 import { bag, bean, grinder, shot, user } from './coffee/testData';
-import { nextShotRecommendation, repeatShot } from './nextShot';
+import { adviceForShot, nextShotRecommendation, repeatShot } from './nextShot';
 
 const next = (shots: Shot[], over: Partial<Parameters<typeof nextShotRecommendation>[0]> = {}) =>
   nextShotRecommendation({ user, bean, bag, bags: [bag], shots, grinders: [grinder], sessions: [], ...over });
@@ -63,3 +63,12 @@ describe('repeatShot', () => {
     });
   });
 });
+
+describe('adviceForShot', () => {
+  it('uses only what the journal held at that moment', () => {
+    const first = shot(1, { brewTimeSec: 40 });
+    const context = { user, bean, bag, bags: [bag], grinder };
+    expect(adviceForShot({ ...context, shot: first, shots: [first, shot(2), shot(3)] }))
+      .toEqual(adviceForShot({ ...context, shot: first, shots: [first] }));
+  });
+});
````

- [ ] **Step 2: Run them to see them fail**

```bash
npx vitest run adviceAudit nextShot
```

Expected: FAIL. 8 tests fail. The other 9 describe behaviour that stays.

- [ ] **Step 3: Implement**

Change `src/services/adviceAudit.ts`:

````diff
diff --git a/src/services/adviceAudit.ts b/src/services/adviceAudit.ts
--- a/src/services/adviceAudit.ts
+++ b/src/services/adviceAudit.ts
@@ -1,11 +1,13 @@
 import type { AiAdvice, Grinder, Shot } from '../domain/types';
+import { STOP_TOLERANCE } from './coffee/consistency';
+import { sameNumbering } from './coffee/grinderResponse';
+import { measuredStop } from './coffee/measurements';
 import { analyzable } from './shotFilter';
 
 // ---- תקפות המלצה שנשמרה מול הסקאלה הנוכחית של המטחנה ----
 // יעדי הטחינה מוצמדים לגבולות הסקאלה. אם הסקאלה הוגדרה לא נכון ותוקנה
-// אחר כך, ההמלצות שנשמרו בינתיים שגויות פעמיים: גם בטקסט ("הגעת לקצה
-// הגס, 6") וגם ביעד המספרי — וגם הביקורת כאן הייתה שופטת מולו.
-// המלצה בלי חותם נשמרה לפני שהחותם נוסף, ולכן גם היא אינה תקפה.
+// אחר כך, המספרים שנשמרו בינתיים לא תקפים. המלצה בלי חותם נשמרה לפני
+// שהחותם נוסף, ולכן גם היא אינה תקפה.
 export function isAdviceCurrent(advice: AiAdvice, grinder?: Grinder): boolean {
   if (!advice.grinderScale) return false;
   if (!grinder) return true; // אין מול מה להשוות — לא מכריזים על שגיאה
@@ -13,13 +15,14 @@ export function isAdviceCurrent(advice: AiAdvice, grinder?: Grinder): boolean {
   return s.min === grinder.scaleMin && s.max === grinder.scaleMax && s.step === grinder.scaleStep;
 }
 
-// ===== ביקורת המלצות: המוח בודק את עצמו =====
+// ===== ביקורת המלצות: המנוע בודק את עצמו =====
 // כל שוט נושא את ההמלצה שניתנה עליו (aiAdvice). השוט הבא באותם
 // פולים+מטחנה מגלה אם ההמלצה יושמה — ואם היא עבדה.
 
 export interface AdviceOutcome {
   shotId: string; // השוט שעליו ניתנה ההמלצה
   nextShotId: string; // השוט שבו נבחנה
+  engineVersion: number | null; // null = המנוע הישן
   changeKind: AiAdvice['changeKind'];
   changeLabel: string;
   followed: boolean; // הפרמטרים של השוט הבא תואמים את היעדים
@@ -28,11 +31,16 @@ export interface AdviceOutcome {
   ratingTo: number;
 }
 
-// המלצות מדידות בלבד — prep/recipe לא ניתנות לשיפוט מהפרמטרים
-const MEASURABLE: AiAdvice['changeKind'][] = ['none', 'grind', 'yield', 'dose', 'temp'];
+// prep ו-recipe של המנוע הישן ו-repeat של החדש לא מבקשים שינוי שאפשר לבדוק
+const MEASURABLE: AiAdvice['changeKind'][] = ['none', 'grind', 'yield', 'dose', 'temp', 'stop', 'back'];
+// המלצות שהיעד שלהן הוא מספר על חוגת המטחנה
+const ON_THE_DIAL: AiAdvice['changeKind'][] = ['none', 'grind', 'back'];
+const DOSE_TOLERANCE = 0.3;
+const GRIND_TOLERANCE = 0.05;
+const EPS = 1e-6;
 
-// האם השוט הבא יישם את יעדי ההמלצה (עם סובלנות מדידה סבירה)
-export function isAdviceFollowed(advice: AiAdvice, next: Shot): boolean {
+// המלצות שנשמרו לפני המנוע החדש נשפטות בסובלנות שהייתה להן
+function followedOldAdvice(advice: AiAdvice, next: Shot): boolean {
   const t = advice.targets;
   switch (advice.changeKind) {
     case 'grind':
@@ -40,11 +48,10 @@ export function isAdviceFollowed(advice: AiAdvice, next: Shot): boolean {
     case 'yield':
       return Math.abs(next.yieldGrams - t.yieldGrams) <= 2;
     case 'dose':
-      return Math.abs(next.doseGrams - t.doseGrams) <= 0.3;
+      return Math.abs(next.doseGrams - t.doseGrams) <= DOSE_TOLERANCE;
     case 'temp':
       return t.machineTemp != null && next.machineTemp === t.machineTemp;
     case 'none':
-      // "אל תשנה דבר" — יושם אם באמת לא שונה דבר מהותי
       return (
         Math.abs(next.grindSetting - t.grindSetting) <= 0.01 &&
         Math.abs(next.doseGrams - t.doseGrams) <= 0.5 &&
@@ -55,80 +62,79 @@ export function isAdviceFollowed(advice: AiAdvice, next: Shot): boolean {
   }
 }
 
-// ביקורת על היסטוריה אחת (אותם פולים+מטחנה), ממוינת מהישן לחדש
+// האם השוט הבא יישם את יעדי ההמלצה. null = אין איך לדעת
+export function isAdviceFollowed(advice: AiAdvice, shot: Shot, next: Shot): boolean | null {
+  if (!advice.engineVersion) return followedOldAdvice(advice, next);
+  const t = advice.targets;
+  // מהלך של עשירית לא נחשב מיושם כשלא זזו: הסובלנות היא שליש מהמהלך
+  const grindTolerance = Math.max(GRIND_TOLERANCE, Math.abs(t.grindSetting - shot.grindSetting) / 3);
+  const grind = Math.abs(next.grindSetting - t.grindSetting) <= grindTolerance + EPS;
+  const temp = next.machineTemp === t.machineTemp;
+  const stopped = measuredStop(next);
+  // הצעת עצירה לא נכנסת ליעדים עד שהיא מאושרת, ולכן נשפטת מול ההצעה עצמה
+  const stopTarget = advice.stopOffer?.to ?? t.stopGrams;
+  const stop = stopped === null || stopTarget == null
+    ? null : Math.abs(stopped - stopTarget) <= STOP_TOLERANCE + EPS;
+  switch (advice.changeKind) {
+    case 'grind': return grind;
+    case 'temp': return temp;
+    case 'back': return grind && temp;
+    case 'stop': return stop;
+    case 'none':
+      if (!grind || !temp || Math.abs(next.doseGrams - t.doseGrams) > DOSE_TOLERANCE + EPS) return false;
+      return stop;
+    default: return null;
+  }
+}
+
+function judge(shot: Shot, advice: AiAdvice, next: Shot, grinder?: Grinder): AdviceOutcome | null {
+  if (!MEASURABLE.includes(advice.changeKind) || !shot.rating || !next.rating) return null;
+  // אחרי שינוי בסקאלה או במספור החוגה, מספר הטחינה שהומלץ כבר לא אומר דבר
+  if (ON_THE_DIAL.includes(advice.changeKind)
+    && (!isAdviceCurrent(advice, grinder)
+      || (grinder && !sameNumbering(grinder, shot.createdAt, next.createdAt)))) return null;
+  const followed = isAdviceFollowed(advice, shot, next);
+  if (followed === null) return null;
+  return {
+    shotId: shot.id,
+    nextShotId: next.id,
+    engineVersion: advice.engineVersion ?? null,
+    changeKind: advice.changeKind,
+    changeLabel: advice.changeLabel,
+    followed,
+    // "שמור על המתכון" מצליחה אם הרמה נשמרה
+    improved: advice.changeKind === 'none' ? next.rating >= shot.rating : next.rating > shot.rating,
+    ratingFrom: shot.rating,
+    ratingTo: next.rating,
+  };
+}
+
+// ביקורת על היסטוריה אחת (אותם פולים+מטחנה), מהישן לחדש. שוט פסול או חנוק
+// לא שופט המלצה ולא נשפט בעצמו: שורה אחת כזו הופכת המלצה טובה ל"נכשלה"
 export function auditAdviceHistory(rawHistory: Shot[], grinder?: Grinder): AdviceOutcome[] {
-  // שוט פסול או חנוק לא שופט המלצה ולא נשפט בעצמו — אחרת שורה אחת
-  // מזוהמת הופכת המלצה טובה ל"נכשלה", וזה בדיוק מה שהמדד הזה מודד
   const history = analyzable(rawHistory);
-  const out: AdviceOutcome[] = [];
-  for (let i = 0; i < history.length - 1; i++) {
-    const advice = history[i].aiAdvice;
-    if (!advice || !MEASURABLE.includes(advice.changeKind)) continue;
-    // פסילה מול סקאלה שהשתנתה — אבל רק להמלצות שתלויות בה.
-    // יעד הטחינה הוצמד לגבולות הסקאלה, ולכן הוא חסר משמעות אחרי שינוי
-    // (וגם 'none', שנמדדת בהשוואת דרגת הטחינה). המלצת Yield, מנה או
-    // טמפרטורה לא הושפעה מהסקאלה כלל, ואין סיבה לזרוק אותה.
-    const scaleDependent = advice.changeKind === 'grind' || advice.changeKind === 'none';
-    if (scaleDependent && !isAdviceCurrent(advice, grinder)) continue;
-    const next = history[i + 1];
-    if (!history[i].rating || !next.rating) continue;
-    const followed = isAdviceFollowed(advice, next);
-    const improved = advice.changeKind === 'none'
-      ? next.rating >= history[i].rating // "שמור על המתכון" מצליחה אם הרמה נשמרה
-      : next.rating > history[i].rating;
-    out.push({
-      shotId: history[i].id,
-      nextShotId: next.id,
-      changeKind: advice.changeKind,
-      changeLabel: advice.changeLabel,
-      followed,
-      improved,
-      ratingFrom: history[i].rating,
-      ratingTo: next.rating,
-    });
-  }
-  return out;
+  return history.slice(0, -1).flatMap((s, i) => {
+    const outcome = s.aiAdvice && judge(s, s.aiAdvice, history[i + 1], grinder);
+    return outcome ? [outcome] : [];
+  });
 }
 
-// ביקורת גלובלית: מקבץ לפי פולים+מטחנה.
-// grinders נדרש כדי לפסול המלצות שחושבו מול סקאלה שהשתנתה מאז.
-export function auditAllAdvice(shots: Shot[], grinders: Grinder[] = []): AdviceOutcome[] {
+// כל ההמלצות שנשמרו, לפי פולים+מטחנה
+export function auditAllAdvice(shots: Shot[], grinders: Grinder[]): AdviceOutcome[] {
   const byId = new Map(grinders.map((g) => [g.id, g]));
   const groups = new Map<string, Shot[]>();
-  for (const s of shots) {
+  for (const s of [...shots].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
     const k = `${s.beanId}|${s.grinderId}`;
-    if (!groups.has(k)) groups.set(k, []);
-    groups.get(k)!.push(s);
+    groups.set(k, [...(groups.get(k) ?? []), s]);
   }
-  const out: AdviceOutcome[] = [];
-  for (const g of groups.values()) {
-    g.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
-    out.push(...auditAdviceHistory(g, byId.get(g[0].grinderId)));
-  }
-  return out;
+  return [...groups.values()].flatMap((g) => auditAdviceHistory(g, byId.get(g[0].grinderId)));
 }
 
 // התוצאה עבור שוט בודד ביומן: מה קרה להמלצה שניתנה עליו
-export function adviceOutcomeForShot(
-  shot: Shot,
-  advice: AiAdvice | null,
-  allShots: Shot[],
-): AdviceOutcome | null {
-  if (!advice || !MEASURABLE.includes(advice.changeKind) || !shot.rating) return null;
+export function adviceOutcomeForShot(shot: Shot, allShots: Shot[], grinder?: Grinder): AdviceOutcome | null {
+  if (!shot.aiAdvice) return null;
   const next = analyzable(allShots)
     .filter((s) => s.beanId === shot.beanId && s.grinderId === shot.grinderId && s.createdAt > shot.createdAt)
     .sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];
-  if (!next || !next.rating) return null;
-  const followed = isAdviceFollowed(advice, next);
-  const improved = advice.changeKind === 'none' ? next.rating >= shot.rating : next.rating > shot.rating;
-  return {
-    shotId: shot.id,
-    nextShotId: next.id,
-    changeKind: advice.changeKind,
-    changeLabel: advice.changeLabel,
-    followed,
-    improved,
-    ratingFrom: shot.rating,
-    ratingTo: next.rating,
-  };
+  return next ? judge(shot, shot.aiAdvice, next, grinder) : null;
 }
````

Change `src/services/nextShot.ts`:

````diff
diff --git a/src/services/nextShot.ts b/src/services/nextShot.ts
--- a/src/services/nextShot.ts
+++ b/src/services/nextShot.ts
@@ -3,7 +3,7 @@ import type {
 } from '../domain/types';
 import { beanNotes } from './beanNotes';
 import { newestFirst } from './coffee/consistency';
-import { decide } from './coffee/decide';
+import { decide, type DecideInput } from './coffee/decide';
 import { dialInState, sessionRecipe } from './coffee/dialIn';
 import { explain, rangeText } from './coffee/explain';
 import { sameNumbering } from './coffee/grinderResponse';
@@ -118,6 +118,11 @@ export function nextShotRecommendation(p: {
   };
 }
 
+// מה המנוע אומר על שוט ישן שנשמר בלי המלצה, לפי מה שהיה ביומן באותו רגע
+export function adviceForShot(p: DecideInput): AiAdvice {
+  return explain({ decision: decide(p), shot: p.shot, grinder: p.grinder, dialIn: null });
+}
+
 // חזרה על הגדרות של שוט קיים (שוט מהיר, מתכון שמור). העצירה והטווח נשארים
 // הרגילים: זמן של שוט אחד אינו יעד
 export function repeatShot(shot: Shot, base: ShotRecommendation, reason: string): ShotRecommendation {
````

Change `src/ui/ShotsScreen.tsx`:

````diff
diff --git a/src/ui/ShotsScreen.tsx b/src/ui/ShotsScreen.tsx
--- a/src/ui/ShotsScreen.tsx
+++ b/src/ui/ShotsScreen.tsx
@@ -2,32 +2,48 @@ import { useEffect, useMemo, useRef, useState } from 'react';
 import { useLiveQuery } from 'dexie-react-hooks';
 import { db } from '../db/database';
 import { shotRepo } from '../db/repositories';
-import { aiRecommend } from '../services/aiEngine';
-import { computeTargetWindow, makeWindowResolver, roastAgeAt, type TargetWindow, type WindowResolver } from '../services/targetWindow';
 import { adviceOutcomeForShot, isAdviceCurrent } from '../services/adviceAudit';
-import { computeAgingSlope, computeRepeatability } from '../services/aging';
-import {
-  shotRatio, shotFlowRate,
-  type AiAdvice, type Bag, type Bean, type DialInSession, type Grinder, type MachineTempSetting,
-  type QualityLevel, type Shot, type TasteTag,
+import { newestFirst } from '../services/coffee/consistency';
+import { sameNumbering } from '../services/coffee/grinderResponse';
+import { shotMetrics } from '../services/coffee/measurements';
+import { adviceForShot, nextShotRecommendation } from '../services/nextShot';
+import { checkShot, parseNumber } from '../services/shotForm';
+import type {
+  AiAdvice, Bag, Bean, DialInSession, FlowSeen, Grinder, MachineTempSetting,
+  QualityLevel, Shot, Strength, TasteTag, UserProfile,
 } from '../domain/types';
-import { Chips, EmptyState, Field, RatingPicker, ScreenSkeleton } from './components';
-import { QUALITY_LABELS, TASTE_LABELS, TEMP_LABELS, VS_PREVIOUS_LABELS, formatDateTime, ratingClass, shotWeights } from './labels';
+import { AdviceBasis } from './AdviceParts';
+import { ShotCheckMessages, StrengthAndFlow, WeightFields } from './ShotInputs';
+import { Chips, EmptyState, Field, RatingPicker, ScreenSkeleton, VsPreviousPicker } from './components';
+import { FLOW_LABELS, QUALITY_LABELS, STRENGTH_LABELS, TASTE_LABELS, TEMP_LABELS, VS_PREVIOUS_LABELS, confidenceText, formatDateTime, ratingClass, shotWeights } from './labels';
 import { BanIcon, BeanIcon, BrainIcon, ChevronDownIcon, EditIcon, JournalIcon, SaveIcon, ScaleIcon, SearchIcon, StarIcon, TargetIcon, TrashIcon, TrophyIcon, UndoIcon } from './icons';
 
 const TASTE_OPTIONS = (Object.entries(TASTE_LABELS) as [TasteTag, string][]).map(([value, label]) => ({ value, label }));
+
+// מה שנגזר מהמדידות. בלי משקל עצירה אין זרימה ואין טפטוף, ולא ממציאים אותם
+function metricsText(s: Shot): string {
+  const m = shotMetrics(s);
+  return [
+    m.ratio === null ? '' : `יחס 1:${m.ratio.toFixed(1)}`,
+    m.flow === null ? '' : `זרימה ${m.flow.toFixed(2)} גרם לשנייה`,
+    m.drip === null ? 'העצירה לא נמדדה' : `טפטוף ${m.drip.toFixed(1)} גרם`,
+    s.basketType, s.portafilterType,
+  ].filter(Boolean).join(' · ');
+}
+
 const QUALITY_OPTIONS = (Object.entries(QUALITY_LABELS) as [QualityLevel, string][]).map(([value, label]) => ({ value, label }));
 
 export function ShotsScreen() {
   const data = useLiveQuery(async () => {
-    const [shots, beans, grinders, bags, sessions] = await Promise.all([
+    const [shots, beans, grinders, bags, sessions, users] = await Promise.all([
       db.shots.orderBy('createdAt').reverse().toArray(),
       db.beans.toArray(),
       db.grinders.toArray(),
       db.bags.toArray(),
       db.dialInSessions.toArray(),
+      db.users.toArray(),
     ]);
-    return { shots, beans, grinders, bags, sessions };
+    return { shots, beans, grinders, bags, sessions, user: users[0] };
   });
 
   const [query, setQuery] = useState('');
@@ -91,12 +107,6 @@ export function ShotsScreen() {
     [data?.sessions],
   );
 
-  // חלון היעד לכל שוט — לשחזור המלצות היסטוריות לפי הקלייה שהייתה תקפה אז
-  const resolveWindow = useMemo(
-    () => makeWindowResolver(data?.beans ?? [], data?.bags ?? []),
-    [data?.beans, data?.bags],
-  );
-
   if (!data) return <ScreenSkeleton cards={4} tiles={0} />;
 
   const filtered = data.shots.filter((s) => {
@@ -133,7 +143,13 @@ export function ShotsScreen() {
   }
 
   if (editing) {
-    return <EditShotForm shot={editing} onClose={() => setEditing(null)} />;
+    const previous = data.shots.find((s) => s.bagId === editing.bagId && s.createdAt < editing.createdAt) ?? null;
+    return (
+      <EditShotForm
+        shot={editing} previous={previous} usualDose={data.user?.defaultDoseGrams ?? 16}
+        onClose={() => setEditing(null)}
+      />
+    );
   }
 
   return (
@@ -297,11 +313,7 @@ export function ShotsScreen() {
             {expanded === s.id && (
               <div className="shot-detail-in" style={{ padding: '4px 8px 12px' }}>
                 <p className="small" style={{ margin: '4px 0' }}>
-                  יחס 1:{shotRatio(s).toFixed(1)} · זרימה {shotFlowRate(s).toFixed(1)} גרם/שנייה
-                  {s.yieldStopGrams && s.yieldGrams > s.yieldStopGrams
-                    ? ` · טפטוף ${(s.yieldGrams - s.yieldStopGrams).toFixed(1)} גרם`
-                    : ''}
-                  {' · '}{s.basketType} · {s.portafilterType}
+                  {metricsText(s)}
                 </p>
                 {s.tasteTags.length > 0 && (
                   <p className="small" style={{ margin: '4px 0' }}>
@@ -309,6 +321,12 @@ export function ShotsScreen() {
                     {s.tasteOther && ` (${s.tasteOther})`}
                   </p>
                 )}
+                {(s.strength || s.flowSeen) && (
+                  <p className="small" style={{ margin: '4px 0' }}>
+                    {[s.strength ? `עוצמה: ${STRENGTH_LABELS[s.strength]}` : '',
+                      s.flowSeen ? `זרימה: ${FLOW_LABELS[s.flowSeen]}` : ''].filter(Boolean).join(' · ')}
+                  </p>
+                )}
                 {s.vsPrevious && (
                   <p className="small" style={{ margin: '4px 0' }}>
                     לעומת השוט הקודם:{' '}
@@ -333,12 +351,12 @@ export function ShotsScreen() {
                 {(s.choked || s.excluded) && (
                   <p className="small" style={{ margin: '4px 0', color: 'var(--warn)' }}>
                     {s.choked
-                      ? 'המכונה נחנקה. השוט לא נכנס לאף חישוב — אבל דרגת הטחינה שלו מסמנת למוח את הקצה הדק של הפולים האלה.'
-                      : 'סומן כלא מייצג את הפולים האלה. לא נכנס לחלון היעד, להמלצה, למדידת ההזדקנות ולביקורת ההמלצות.'}
+                      ? 'המכונה נחנקה. השוט לא נכנס לאף חישוב — אבל דרגת הטחינה שלו מסמנת את הקצה הדק של הפולים האלה.'
+                      : 'סומן כלא מייצג את הפולים האלה. לא נכנס להמלצה, למדידת ההזדקנות ולביקורת ההמלצות.'}
                   </p>
                 )}
                 {s.notes && <p className="small muted" style={{ margin: '4px 0' }}>"{s.notes}"</p>}
-                <ShotAdviceBlock shot={s} shots={data.shots} grinders={data.grinders} resolveWindow={resolveWindow} bags={data.bags} sessions={data.sessions} beans={data.beans} />
+                <ShotAdviceBlock shot={s} {...data} />
                 <div className="btn-row">
                   <button
                     className="btn small secondary"
@@ -396,19 +414,24 @@ function ShotCompare({
   grinderName: (grinderId: string) => string;
   onClose: () => void;
 }) {
+  const ma = shotMetrics(a);
+  const mb = shotMetrics(b);
+  const num = (x: number | null, digits: number) => (x === null ? '—' : x.toFixed(digits));
   const rows: { label: string; va: string; vb: string }[] = [
     { label: 'פולים', va: beanName(a.beanId), vb: beanName(b.beanId) },
     { label: 'תאריך', va: formatDateTime(a.createdAt), vb: formatDateTime(b.createdAt) },
     { label: 'דירוג', va: `${a.rating}/10`, vb: `${b.rating}/10` },
     { label: 'מנה (גרם)', va: String(a.doseGrams), vb: String(b.doseGrams) },
+    { label: 'עצירה (גרם)', va: num(ma.stop, 1), vb: num(mb.stop, 1) },
     { label: 'סופי בכוס (גרם)', va: String(a.yieldGrams), vb: String(b.yieldGrams) },
-    { label: 'יחס', va: `1:${shotRatio(a).toFixed(1)}`, vb: `1:${shotRatio(b).toFixed(1)}` },
+    { label: 'יחס', va: ma.ratio === null ? '—' : `1:${ma.ratio.toFixed(1)}`, vb: mb.ratio === null ? '—' : `1:${mb.ratio.toFixed(1)}` },
     { label: 'זמן (שניות)', va: String(a.brewTimeSec), vb: String(b.brewTimeSec) },
-    { label: 'זרימה (גרם/שנ׳)', va: shotFlowRate(a).toFixed(1), vb: shotFlowRate(b).toFixed(1) },
+    { label: 'זרימה (גרם/שנ׳)', va: num(ma.flow, 2), vb: num(mb.flow, 2) },
     { label: 'טחינה', va: `${a.grindSetting} (${grinderName(a.grinderId)})`, vb: `${b.grindSetting} (${grinderName(b.grinderId)})` },
     { label: 'טמפרטורה', va: TEMP_LABELS[a.machineTemp], vb: TEMP_LABELS[b.machineTemp] },
     { label: 'סלסלה', va: a.basketType, vb: b.basketType },
     { label: 'טעמים', va: a.tasteTags.map((t) => TASTE_LABELS[t]).join(', ') || '—', vb: b.tasteTags.map((t) => TASTE_LABELS[t]).join(', ') || '—' },
+    { label: 'עוצמה', va: a.strength ? STRENGTH_LABELS[a.strength] : '—', vb: b.strength ? STRENGTH_LABELS[b.strength] : '—' },
   ];
   const better = a.rating === b.rating ? null : a.rating > b.rating ? 'a' : 'b';
   const diffStyle = { color: 'var(--accent-strong)', fontWeight: 700 } as const;
@@ -447,110 +470,44 @@ function ShotCompare({
   );
 }
 
-// ההמלצה שמוח ה-AI נתן על השוט: מהתיעוד שנשמר איתו, או שחזור
-// מהנתונים ההיסטוריים עבור שוטים שנשמרו לפני שהמוח נוסף.
-function reconstructAdvice(
-  shot: Shot, shots: Shot[], grinders: Grinder[], resolveWindow: WindowResolver, bags: Bag[],
-  dialIn?: { session: DialInSession; sessionShots: Shot[] },
-  // חלון יעד מפורש. resolveWindow נותן את החלון *המקצועי* לפי הקלייה —
-  // נכון לשיפוט שוט היסטורי, אבל לא למה שיקרה עכשיו: שם החלון מכויל
-  // מהשוטים של הפולים האלה, וזה החלון שמסך הבית ומסך השוט עובדים מולו.
-  windowOverride?: TargetWindow,
-): AiAdvice | null {
-  try {
-    const history = shots
-      .filter((x) => x.beanId === shot.beanId && x.grinderId === shot.grinderId && x.createdAt <= shot.createdAt)
-      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
-    if (!history.some((x) => x.id === shot.id)) history.push(shot);
-    const prevBeanShot = shots
-      .filter((x) => x.beanId === shot.beanId && x.createdAt < shot.createdAt)
-      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
-    return aiRecommend({
-      lastShot: shot,
-      beanShots: history,
-      grinder: grinders.find((g) => g.id === shot.grinderId),
-      grinderChanged: !!prevBeanShot && prevBeanShot.grinderId !== shot.grinderId,
-      dialIn,
-      // חלון היעד שהיה תקף לשוט הזה — לפי הקלייה וגיל הקלייה שלו
-      targetWindow: windowOverride ?? resolveWindow(shot),
-      // אותו מודל רעש-הכנה כמו במסך השוט — מדידה אחת, לא שתיים
-      prepSpread: (() => {
-        const bag = bags.find((b) => b.id === shot.bagId);
-        if (!bag) return null;
-        const bagShots = shots.filter((x) => x.bagId === shot.bagId && x.createdAt <= shot.createdAt);
-        return computeRepeatability(bagShots, [bag], computeAgingSlope(bagShots, [bag]));
-      })(),
-    });
-  } catch {
-    return null;
-  }
-}
-
-// חלון היעד "החי" — מכויל מהשוטים של אותם פולים על אותה מטחנה, בדיוק
-// כמו במסך הבית ובמסך השוט. בלעדיו היומן היה שופט את ההמלצה הבאה מול
-// החלון המקצועי בלבד ומגיע למסקנה אחרת מהבית על אותו שוט.
-function liveTargetWindow(shot: Shot, shots: Shot[], beans: Bean[], bags: Bag[]): TargetWindow | undefined {
-  const bean = beans.find((b) => b.id === shot.beanId);
-  if (!bean) return undefined;
-  const roastDate = bags.find((b) => b.id === shot.bagId)?.roastDate ?? null;
-  return computeTargetWindow({
-    roastLevel: bean.roastLevel,
-    roastAgeDays: roastAgeAt(roastDate, shot.createdAt),
-    beanShots: shots.filter((s) => s.beanId === shot.beanId && s.grinderId === shot.grinderId),
-  });
-}
-
-function ShotAdviceBlock({ shot, shots, grinders, resolveWindow, bags, sessions, beans }: {
-  shot: Shot; shots: Shot[]; grinders: Grinder[]; resolveWindow: WindowResolver; bags: Bag[];
-  sessions: DialInSession[]; beans: Bean[];
+// ההמלצה על השוט: בשוט האחרון של שקית פתוחה היא מחושבת עכשיו, כמו במסך
+// הבית. בכל שוט אחר היא תיעוד: מה שנאמר אז, או מה שהמנוע אומר על שוט שנשמר בלי המלצה.
+function ShotAdviceBlock({ shot, shots, beans, grinders, bags, sessions, user }: {
+  shot: Shot; shots: Shot[]; beans: Bean[]; grinders: Grinder[]; bags: Bag[];
+  sessions: DialInSession[]; user: UserProfile | undefined;
 }) {
   const grinder = grinders.find((g) => g.id === shot.grinderId);
+  const bean = beans.find((b) => b.id === shot.beanId);
+  const bag = bags.find((b) => b.id === shot.bagId);
+  const complete = user && bean && bag && grinder ? { user, bean, bag, bags, grinder } : null;
+  const newest = shots.filter((s) => s.bagId === shot.bagId && !s.excluded).sort(newestFirst)[0];
 
-  // ---- השוט האחרון בכיול פעיל הוא הווה, לא היסטוריה ----
-  // ההמלצה שנשמרה איתו היא צילום רגע: היא לא יודעת ששוט סומן כלא-מייצג
-  // מאז, שנוספה תגית טעם בעריכה, או שהמנוע עצמו התעדכן. עליו — ורק עליו —
-  // מחשבים מחדש, בדיוק כמו במסך הבית, כדי ששני המסכים לא יסתרו זה את זה.
-  // שוטים קודמים בסשן שומרים את מה שנאמר עליהם בזמנו: זה התיעוד.
-  const activeSession = shot.dialInSessionId
-    ? sessions.find((s) => s.id === shot.dialInSessionId && s.status === 'active')
-    : undefined;
-  const sessionShots = activeSession
-    ? shots
-        .filter((s) => s.dialInSessionId === activeSession.id)
-        .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
-    : [];
-  const isLiveShot = !!activeSession && sessionShots[sessionShots.length - 1]?.id === shot.id;
-
-  // המלצה שנשמרה מול סקאלת מטחנה שהשתנתה מאז אינה תקפה — לא הטקסט
-  // ("הגעת לקצה הגס, 6") ולא היעד המספרי. במקרה כזה משחזרים מהנתונים
-  // הנוכחיים במקום להציג מספר שכבר לא קיים על המטחנה.
   const stored = shot.aiAdvice ?? null;
-  const live = isLiveShot && activeSession
-    ? reconstructAdvice(
-        shot, shots, grinders, resolveWindow, bags,
-        { session: activeSession, sessionShots },
-        // אותו חלון בדיוק שמסך הבית ומסך השוט מחשבים — מכויל מהפולים האלה
-        liveTargetWindow(shot, shots, beans, bags),
-      )
+  const live = complete && !complete.bag.finished && newest?.id === shot.id
+    ? nextShotRecommendation({ ...complete, shots, grinders, sessions, grinderId: shot.grinderId }).advice
     : null;
-  const advice = live
-    ?? (stored && isAdviceCurrent(stored, grinder)
-      ? stored
-      : reconstructAdvice(shot, shots, grinders, resolveWindow, bags));
+  const advice: AiAdvice | null = live ?? stored ?? (complete ? adviceForShot({ ...complete, shot, shots }) : null);
   if (!advice) return null;
 
-  // מה קרה להמלצה בשוט הבא — המוח בודק את עצמו
-  const outcome = adviceOutcomeForShot(shot, advice, shots);
+  const title = live ? 'ההמלצה לשוט הבא — מחושבת עכשיו'
+    : !stored ? 'מה שהמנוע אומר על השוט הזה (לא נשמרה המלצה)'
+      : stored.engineVersion ? 'מה שהומלץ אחרי השוט הזה' : 'מה שהומלץ אז, במנוע הקודם';
+  // מספר טחינה שנאמר לפני שינוי בסקאלה או במספור לא תואם את החוגה של היום
+  const dialChanged = !live && !!grinder
+    && ((!!advice.grinderScale && !isAdviceCurrent(advice, grinder)) || !sameNumbering(grinder, shot.createdAt));
+
+  // מה קרה להמלצה בשוט הבא. רק למה שבאמת נאמר, לא לחישוב בדיעבד
+  const outcome = live ? null : adviceOutcomeForShot(shot, shots, grinder);
   let outcomeLine: { text: string; color: string } | null = null;
   if (outcome) {
-    const delta = `${outcome.ratingFrom}→${outcome.ratingTo}`;
+    const delta = `מ-${outcome.ratingFrom} ל-${outcome.ratingTo}`;
     if (!outcome.followed) {
       outcomeLine = { text: `ההמלצה לא יושמה בשוט הבא (דירוג ${delta}).`, color: 'var(--text-muted)' };
     } else if (outcome.improved) {
       outcomeLine = {
         text: outcome.ratingTo > outcome.ratingFrom
           ? `✓ יישמת את ההמלצה — הדירוג עלה ${delta}.`
-          : `✓ יישמת את ההמלצה — הרמה נשמרה (${delta}).`,
+          : `✓ יישמת את ההמלצה — הרמה נשמרה (${outcome.ratingTo}).`,
         color: 'var(--good)',
       };
     } else {
@@ -561,16 +518,20 @@ function ShotAdviceBlock({ shot, shots, grinders, resolveWindow, bags, sessions,
   return (
     <div style={{ background: 'var(--bg-elevated)', borderRadius: 10, padding: '9px 12px', margin: '6px 0' }}>
       <div className="coach-label" style={{ marginBottom: 4 }}>
-        <BrainIcon size={15} />{' '}
-        {live
-          ? 'ההמלצה לשוט הבא — מחושבת עכשיו'
-          : `ההמלצה שקיבלת על השוט הזה${stored ? '' : ' (שחזור)'}`}
+        <BrainIcon size={15} /> {title}
       </div>
       <p className="small" style={{ margin: '3px 0' }}>{advice.diagnosis}</p>
       <p className="small" style={{ margin: '3px 0', fontWeight: 600 }}>
         {advice.changeKind === 'none' ? '✓ ' : '← '}{advice.instruction}
       </p>
-      <p className="muted small" style={{ margin: '3px 0' }}>רמת ביטחון: {advice.confidencePct}%</p>
+      {advice.engineVersion
+        ? <AdviceBasis advice={advice} />
+        : <p className="muted small" style={{ margin: '3px 0' }}>{confidenceText(advice)}</p>}
+      {dialChanged && (
+        <p className="muted small" style={{ margin: '3px 0' }}>
+          מספרי המטחנה השתנו מאז, ולכן מספר הטחינה כאן לא תואם את החוגה של היום.
+        </p>
+      )}
       {outcomeLine && (
         <p className="small" style={{ margin: '3px 0', color: outcomeLine.color, fontWeight: 600 }}>
           {outcomeLine.text}
@@ -580,9 +541,12 @@ function ShotAdviceBlock({ shot, shots, grinders, resolveWindow, bags, sessions,
   );
 }
 
-function EditShotForm({ shot, onClose }: { shot: Shot; onClose: () => void }) {
+function EditShotForm({ shot, previous, usualDose, onClose }: {
+  shot: Shot; previous: Shot | null; usualDose: number; onClose: () => void;
+}) {
   const [dose, setDose] = useState(String(shot.doseGrams));
   const [yieldStop, setYieldStop] = useState(shot.yieldStopGrams ? String(shot.yieldStopGrams) : '');
+  const [stopNotMeasured, setStopNotMeasured] = useState(!shot.yieldStopGrams);
   const [yieldG, setYieldG] = useState(String(shot.yieldGrams));
   const [time, setTime] = useState(String(shot.brewTimeSec));
   const [grind, setGrind] = useState(String(shot.grindSetting));
@@ -594,22 +558,66 @@ function EditShotForm({ shot, onClose }: { shot: Shot; onClose: () => void }) {
   const [body, setBody] = useState<QualityLevel | null>(shot.body);
   const [crema, setCrema] = useState<QualityLevel | null>(shot.crema);
   const [aftertaste, setAftertaste] = useState<QualityLevel | null>(shot.aftertaste);
+  const [strength, setStrength] = useState<Strength | null>(shot.strength ?? null);
+  const [flowSeen, setFlowSeen] = useState<FlowSeen | null>(shot.flowSeen ?? null);
+  const [vsPrevious, setVsPrevious] = useState(shot.vsPrevious ?? null);
   const [notes, setNotes] = useState(shot.notes);
   const [rating, setRating] = useState(shot.rating);
   const [choked, setChoked] = useState(!!shot.choked);
   const [excluded, setExcluded] = useState(!!shot.excluded);
+  const [seenWarnings, setSeenWarnings] = useState('');
+
+  const check = checkShot(
+    { dose, stop: yieldStop, stopNotMeasured, final: yieldG, time, grind },
+    { usualDose, rating, choked, excluded },
+  );
+  const asking = seenWarnings !== '' && seenWarnings === check.warnings.join('|');
+  // "מימי" נרשם היום בשאלת העוצמה, ומופיע רק בשוט ישן שכבר סומן בו
+  const tasteOptions = TASTE_OPTIONS.filter((o) => o.value !== 'watery' || shot.tasteTags.includes('watery'));
+
+  async function save() {
+    if (check.warnings.length > 0 && !asking) {
+      setSeenWarnings(check.warnings.join('|'));
+      return;
+    }
+    await shotRepo.put({
+      ...shot,
+      doseGrams: parseNumber(dose) ?? shot.doseGrams,
+      yieldStopGrams: stopNotMeasured ? null : parseNumber(yieldStop),
+      yieldGrams: parseNumber(yieldG) ?? shot.yieldGrams,
+      brewTimeSec: Math.round(parseNumber(time) ?? shot.brewTimeSec),
+      grindSetting: parseNumber(grind) ?? shot.grindSetting,
+      machineTemp: temp,
+      basketType,
+      portafilterType,
+      tasteTags,
+      tasteOther: tasteTags.includes('other') ? tasteOther : '',
+      body,
+      crema,
+      aftertaste,
+      strength,
+      flowSeen,
+      vsPrevious,
+      notes,
+      rating,
+      choked: choked || undefined,
+      excluded: excluded || undefined,
+      excludedReason: excluded ? (shot.excludedReason ?? 'סומן ביומן כלא מייצג') : undefined,
+    });
+    onClose();
+  }
 
   return (
     <div className="card">
       <h2><EditIcon size={20} /> עריכת שוט — {formatDateTime(shot.createdAt)}</h2>
-      <div className="field-row thirds">
-        <Field label="גרם נכנס"><input type="number" step="0.1" value={dose} onChange={(e) => setDose(e.target.value)} /></Field>
-        <Field label="עצירה בפועל (גרם)"><input type="number" step="0.1" placeholder="לא תועד" value={yieldStop} onChange={(e) => setYieldStop(e.target.value)} /></Field>
-        <Field label="סופי אחרי טפטוף"><input type="number" step="0.1" value={yieldG} onChange={(e) => setYieldG(e.target.value)} /></Field>
-      </div>
+      <WeightFields
+        dose={dose} onDose={setDose} stop={yieldStop} onStop={setYieldStop}
+        stopNotMeasured={stopNotMeasured} onStopNotMeasured={setStopNotMeasured}
+        final={yieldG} onFinal={setYieldG}
+      />
       <div className="field-row thirds">
         <Field label="זמן (שניות)"><input type="number" value={time} onChange={(e) => setTime(e.target.value)} /></Field>
-        <Field label="דרגת טחינה"><input type="number" step="0.5" value={grind} onChange={(e) => setGrind(e.target.value)} /></Field>
+        <Field label="דרגת טחינה"><input type="number" step="0.1" inputMode="decimal" value={grind} onChange={(e) => setGrind(e.target.value)} /></Field>
         <Field label="טמפרטורה">
           <select value={temp} onChange={(e) => setTemp(e.target.value as MachineTempSetting)}>
             {(Object.entries(TEMP_LABELS) as [MachineTempSetting, string][]).map(([v, l]) => (
@@ -638,7 +646,7 @@ function EditShotForm({ shot, onClose }: { shot: Shot; onClose: () => void }) {
       <h3>טעם</h3>
       <Chips
         groupLabel="טעם"
-        options={TASTE_OPTIONS} selected={tasteTags}
+        options={tasteOptions} selected={tasteTags}
         onToggle={(t) => setTasteTags((prev) => (prev.includes(t) ? prev.filter((x) => x !== t) : [...prev, t]))}
       />
       {tasteTags.includes('other') && (
@@ -647,6 +655,9 @@ function EditShotForm({ shot, onClose }: { shot: Shot; onClose: () => void }) {
         </div>
       )}
 
+      <StrengthAndFlow strength={strength} onStrength={setStrength} flowSeen={flowSeen} onFlowSeen={setFlowSeen} />
+      <VsPreviousPicker value={vsPrevious} onChange={setVsPrevious} previous={previous} />
+
       <h3>Body</h3>
       <Chips groupLabel="גוף" multi={false} options={QUALITY_OPTIONS} selected={body ? [body] : []} onToggle={(v) => setBody(body === v ? null : v)} />
       <h3>Crema</h3>
@@ -666,40 +677,19 @@ function EditShotForm({ shot, onClose }: { shot: Shot; onClose: () => void }) {
         <span>לא מייצג את הפולים — הוצא מכל חישוב</span>
       </label>
       <p className="muted small" style={{ marginTop: 4 }}>
-        שוט מסומן נשאר ביומן ונספר בצריכת השקית, אבל לא מכייל את חלון היעד, את ההמלצה
-        או את מדידת ההזדקנות.
+        שוט מסומן נשאר ביומן ונספר בצריכת השקית, אבל לא משפיע על ההמלצה
+        או על מדידת ההזדקנות.
       </p>
 
       <h3>דירוג</h3>
       <RatingPicker value={rating} onChange={setRating} />
+      <ShotCheckMessages check={check} asking={asking} />
       <div className="btn-row">
         <button className="btn secondary" onClick={onClose}>ביטול</button>
         <button
           className="btn" style={{ flex: 1 }}
-          onClick={async () => {
-            await shotRepo.put({
-              ...shot,
-              doseGrams: parseFloat(dose) || shot.doseGrams,
-              yieldStopGrams: yieldStop ? parseFloat(yieldStop) : null,
-              yieldGrams: parseFloat(yieldG) || shot.yieldGrams,
-              brewTimeSec: parseInt(time) || shot.brewTimeSec,
-              grindSetting: parseFloat(grind) || shot.grindSetting,
-              machineTemp: temp,
-              basketType,
-              portafilterType,
-              tasteTags,
-              tasteOther: tasteTags.includes('other') ? tasteOther : '',
-              body,
-              crema,
-              aftertaste,
-              notes,
-              rating,
-              choked: choked || undefined,
-              excluded: excluded || undefined,
-              excludedReason: excluded ? (shot.excludedReason ?? 'סומן ביומן כלא מייצג') : undefined,
-            });
-            onClose();
-          }}
+          disabled={check.missing.length > 0 || check.errors.length > 0}
+          onClick={save}
         >
           <SaveIcon size={18} /> שמירה
         </button>
````

Change `src/ui/labels.ts`:

````diff
diff --git a/src/ui/labels.ts b/src/ui/labels.ts
--- a/src/ui/labels.ts
+++ b/src/ui/labels.ts
@@ -1,6 +1,8 @@
 import type {
   AiAdvice, FlowSeen, MachineTempSetting, QualityLevel, RoastLevel, Shot, Strength, TasteTag,
 } from '../domain/types';
+import { STOP_TOLERANCE } from '../services/coffee/consistency';
+import { measuredStop } from '../services/coffee/measurements';
 
 export const TASTE_LABELS: Record<TasteTag, string> = {
   sour: 'חמוץ',
@@ -90,10 +92,18 @@ export function dialInStepLine(shot: Shot): { input: string; next: string } {
   if (!t) return { input, next: '—' };
   const moves: string[] = [];
   if (Math.abs(t.grindSetting - shot.grindSetting) >= 0.01) moves.push(`טחינה ${t.grindSetting}`);
-  if (Math.abs(t.yieldGrams - shot.yieldGrams) >= 0.5) moves.push(`Yield ${t.yieldGrams}`);
+  // המנוע הישן כיוון לפי המשקל הסופי, החדש לפי נקודת העצירה
+  if (t.stopGrams == null) {
+    if (Math.abs(t.yieldGrams - shot.yieldGrams) >= 0.5) moves.push(`Yield ${t.yieldGrams}`);
+  } else {
+    const stop = measuredStop(shot);
+    if (stop !== null && Math.abs(t.stopGrams - stop) > STOP_TOLERANCE) moves.push(`עצירה ${t.stopGrams}`);
+    if (t.machineTemp && t.machineTemp !== shot.machineTemp) moves.push(`טמפרטורה ${TEMP_LABELS[t.machineTemp]}`);
+  }
   if (Math.abs(t.doseGrams - shot.doseGrams) >= 0.1) moves.push(`מנה ${t.doseGrams}`);
   if (moves.length === 0) {
-    return { input, next: shot.aiAdvice?.changeKind === 'prep' ? 'הכנה' : 'ללא שינוי' };
+    const kind = shot.aiAdvice?.changeKind;
+    return { input, next: kind === 'prep' ? 'הכנה' : kind === 'repeat' ? 'חזרה' : 'ללא שינוי' };
   }
   return { input, next: moves.join(' · ') };
 }
````

- [ ] **Step 4: Run the type check and all tests together**

```bash
npx tsc -b & npm test; wait $!
```

Expected: no type errors, 353 tests passed, 1 skipped.

- [ ] **Step 5: Commit**

```bash
git add src/services/adviceAudit.test.ts src/services/nextShot.test.ts src/services/adviceAudit.ts src/services/nextShot.ts src/ui/ShotsScreen.tsx src/ui/labels.ts
git commit -m "feat: היומן מפריד בין המלצה חיה לתיעוד, וזרימה מחושבת מהעצירה" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

---

### Task 10: Grind analysis

Times are compared after correction to the same stop. Only one grinder and one dial numbering are compared. Seconds per step is the same number the engine uses. A grind needs 3 shots before it can win: on the real journal, two shots at 16 seconds were declared the best grind.

**Files:**
- Modify: `src/services/coffee/summary.ts`, `src/services/grindAnalysis.ts`, `src/ui/AnalyticsScreen.tsx`, `src/ui/GrindAnalysisCard.tsx`
- Test: `src/services/coffee/summary.test.ts`, `src/services/grindAnalysis.test.ts`

**Interfaces:**
- Consumes: `makeInRange` (Task 1), `learnGrinderResponse`, `sameNumbering`
- Produces: `comparableSec(shot, refStop): number | null` in `coffee/summary.ts`
- Produces: `analyzeGrind({ shots, beanId, bags, beans, grinders, inRange, refStop }): GrindAnalysis | null`
- Produces: `AnalyticsScreen` loads `user`

- [ ] **Step 1: Write the failing tests**

Change `src/services/coffee/summary.test.ts`:

````diff
diff --git a/src/services/coffee/summary.test.ts b/src/services/coffee/summary.test.ts
--- a/src/services/coffee/summary.test.ts
+++ b/src/services/coffee/summary.test.ts
@@ -1,5 +1,5 @@
 import { describe, expect, it } from 'vitest';
-import { latestPrepSpread } from './summary';
+import { comparableSec, latestPrepSpread } from './summary';
 import { bag, grinder, shot } from './testData';
 
 describe('latestPrepSpread', () => {
@@ -19,3 +19,13 @@ describe('latestPrepSpread', () => {
     expect(latestPrepSpread(six, [bag], [])).toBeNull();
   });
 });
+
+describe('comparableSec', () => {
+  it('corrects the time to the reference stop, or gives nothing', () => {
+    expect(comparableSec(shot(1, { brewTimeSec: 28, yieldStopGrams: 38, yieldGrams: 41 }), 28)).toBeCloseTo(22.2, 1);
+    expect(comparableSec(shot(1, { brewTimeSec: 5 }), 28)).toBe(5);
+    expect(comparableSec(shot(1, { yieldStopGrams: null }), 28)).toBeNull();
+    expect(comparableSec(shot(1, { yieldStopGrams: 15 }), 28)).toBeNull();
+    expect(comparableSec(shot(1, { basketType: 'Pressurized (מקורית)' }), 28)).toBeNull();
+  });
+});
````

Create `src/services/grindAnalysis.test.ts`:

````ts
import { describe, expect, it } from 'vitest';
import { makeInRange } from './coffee/context';
import { bag, bean, grinder, learned4, shot, user } from './coffee/testData';
import { analyzeGrind } from './grindAnalysis';
import type { Grinder, Shot } from '../domain/types';

const analyze = (shots: Shot[], g: Grinder = grinder) => analyzeGrind({
  shots, beanId: 'b', bags: [bag], beans: [bean], grinders: [g], refStop: 28,
  inRange: makeInRange(user, [bean], [g], shots),
});

describe('analyzeGrind', () => {
  it('shows the seconds per step the engine uses', () => {
    const result = analyze(learned4);
    expect(result?.response?.secPerStep).toBeCloseTo(4);
    expect(result?.rows.map((r) => r.grindSetting)).toEqual([14, 15, 16]);
  });
  it('keeps the measured time in the table and corrects it elsewhere', () => {
    const result = analyze([
      shot(1, { grindSetting: 14 }), shot(2, { grindSetting: 15, brewTimeSec: 28, yieldStopGrams: 38, yieldGrams: 41 }),
    ]);
    expect(result?.rows[1].avgTimeSec).toBe(28);
    expect(result?.points.find((p) => p.shot.id === 's2')?.sec).toBeCloseTo(22.2, 1);
  });
  it('uses one dial numbering and one grinder', () => {
    const shots = [shot(1, { grindSetting: 3 }), shot(2, { grindSetting: 9 }), shot(3, { grindSetting: 10 }),
      shot(4, { grindSetting: 30, grinderId: 'other' })];
    const result = analyze(shots, { ...grinder, dialResetAt: shot(2).createdAt });
    expect(result?.rows.map((r) => r.grindSetting)).toEqual([9, 10]);
  });
  it('counts the in-range share only over shots that can be judged', () => {
    const result = analyze([
      shot(1, { grindSetting: 14, rating: 8 }), shot(2, { grindSetting: 14, rating: 8, yieldStopGrams: null }),
      shot(3, { grindSetting: 15, yieldStopGrams: null }),
    ]);
    expect(result?.rows.map((r) => r.inTargetPct)).toEqual([100, null]);
  });
  it('does not name a winner from two shots', () => {
    const rated = (from: number, count: number, grindSetting: number, rating: number) =>
      Array.from({ length: count }, (_, i) => shot(from + i, { grindSetting, rating }));
    expect(analyze([...rated(1, 5, 14, 8), ...rated(6, 2, 15, 10)])?.verdict).toBeNull();
    expect(analyze([...rated(1, 5, 14, 8), ...rated(6, 3, 15, 10)])?.verdict).toMatchObject({ decisive: true, best: 15 });
  });
  it('needs two grind settings', () => {
    expect(analyze([shot(1), shot(2)])).toBeNull();
    expect(analyze([])).toBeNull();
  });
});
````

- [ ] **Step 2: Run them to see them fail**

```bash
npx vitest run summary grindAnalysis
```

Expected: FAIL. 7 tests fail. The other 3 describe behaviour that stays.

- [ ] **Step 3: Implement**

Change `src/services/coffee/summary.ts`:

````diff
diff --git a/src/services/coffee/summary.ts b/src/services/coffee/summary.ts
--- a/src/services/coffee/summary.ts
+++ b/src/services/coffee/summary.ts
@@ -2,7 +2,7 @@ import type { Bag, Grinder, Shot } from '../../domain/types';
 import { isAnalyzable } from '../shotFilter';
 import { newestFirst, prepSpread, type PrepSpread } from './consistency';
 import { sameNumbering } from './grinderResponse';
-import { measuredStop } from './measurements';
+import { comparableTime, isPressurized, measuredStop } from './measurements';
 
 // סיכומים על הרבה שוטים, למסכי הנתונים. אותם מספרים שהמנוע עובד לפיהם
 
@@ -18,3 +18,10 @@ export function latestPrepSpread(shots: Shot[], bags: Bag[], grinders: Grinder[]
     bags.find((b) => b.id === last.bagId),
   );
 }
+
+// הזמן המתוקן לנקודת הייחוס, כשאפשר להשוות אותו. null = לא נכנס לחישובי זמן
+export function comparableSec(shot: Shot, refStop: number): number | null {
+  if (isPressurized(shot.basketType)) return null;
+  const c = comparableTime(shot, refStop);
+  return c.status === 'ok' || c.status === 'too-fast' ? c.sec : null;
+}
````

Change `src/services/grindAnalysis.ts`:

````diff
diff --git a/src/services/grindAnalysis.ts b/src/services/grindAnalysis.ts
--- a/src/services/grindAnalysis.ts
+++ b/src/services/grindAnalysis.ts
@@ -1,20 +1,20 @@
 import { shotRatio, type Bag, type Bean, type Grinder, type Shot } from '../domain/types';
 import { analyzable, chokeFloor } from './shotFilter';
-import { computeAgingSlope, roastAgeDays, type AgingSlope } from './aging';
-import { isInTarget, TARGET_RATING } from './stats';
-import type { WindowResolver } from './targetWindow';
+import { roastAgeDays } from './aging';
+import type { InRange } from './coffee/context';
+import { learnGrinderResponse, sameNumbering, type GrinderResponse } from './coffee/grinderResponse';
+import { comparableSec } from './coffee/summary';
+import { TARGET_RATING } from './stats';
 
 // ============================================================
 // ניתוח טחינה — מה דרגת הטחינה תרמה, על פולים אחד
 // ============================================================
 // השאלה: מבין דרגות הטחינה שניסית על הפולים האלה, איזו עבדה, כמה שניות
-// שווה צעד אחד, ומה המסקנה. כל השקיות של אותם פולים נכנסות — לכל שוט
-// מחושב גיל הקלייה של השקית *שלו*, כך שערבוב שקיות לא מזייף את הזמן.
+// שווה צעד אחד, ומה המסקנה. כל השקיות של אותם פולים נכנסות, אבל רק מטחנה
+// אחת ומספור אחד של החוגה: 9 לפני החלפת המספור אינו 9 שאחריה.
 //
-// שני מקורות רעש עומדים בין הטחינה לבין הזמן, ושניהם נמדדו כאן קודם:
-//   1. גיל הקלייה. הגזים מאטים את הזרימה, והזמן מתקצר עם הימים בלי שנגעת
-//      בטחינה. מנוטרל דרך computeAgingSlope — כשהוא מדיד.
-//   2. ההכנה. הפיזור הטבעי על הגדרות זהות הוא 4–5 שניות.
+// הזמנים מושווים אחרי תיקון לאותה עצירה: שוט שנעצר מאוחר לקח יותר זמן
+// בלי קשר לטחינה. הקשר בין הטחינה לזמן נלקח מאותה למידה שהמנוע ממליץ לפיה.
 //
 // לכן המודול הזה **מסרב להכריז מנצחת** כשההפרש קטן מהרעש. "אין הכרעה"
 // הוא תשובה תקפה, ולעיתים קרובות התשובה הנכונה.
@@ -23,25 +23,15 @@ import type { WindowResolver } from './targetWindow';
 const MIN_RATING_GAP = 0.4;
 // כמה שגיאות תקן צריך הפער לעבור כדי שלא יהיה צירוף מקרים
 const SE_MULTIPLIER = 2;
-// דרגה נכנסת להשוואה רק עם מספיק שוטים — שוט בודד אינו ממוצע
-const MIN_SHOTS_PER_GRIND = 2;
-// מינימום לרגרסיית זמן-מול-טחינה
-const MIN_TIME_SHOTS = 6;
-const MIN_TIME_R = 0.5;
-// צעד טחינה שמזיז פחות משנייה אינו כלי עבודה
-const MIN_SEC_PER_STEP = 1;
-
+// דרגה נכנסת להשוואה רק עם מספיק שוטים. שני שוטים באותו דירוג נראים
+// כמו מדידה בלי שגיאה, ומכריזים על מנצחת במקרה
+const MIN_SHOTS_PER_GRIND = 3;
 export interface GrindRow {
   grindSetting: number;
   shots: number;
   avgRating: number;
   ratingStdev: number;
-  /**
-   * זמן העצירה **כפי שנמדד**, ממוצע כשיש כמה שוטים. גולמי בכוונה:
-   * העמודה הזאת היא מה שקרה בכוס, ומספר מתוקנן שמתחזה למדידה שולח
-   * לחפש שוט שלא היה. תיקון הגיל חי רק ברגרסיה למטה, שם הוא נחוץ
-   * כדי להפריד את הטחינה מהגזים.
-   */
+  // הזמן כפי שנמדד, בלי תיקון: העמודה הזאת היא מה שקרה בכוס
   avgTimeSec: number | null;
   minTimeSec: number | null;
   maxTimeSec: number | null;
@@ -90,15 +80,6 @@ export interface SweetSpot {
   timeAvg: number;
 }
 
-export interface TimeVsGrind {
-  secPerStep: number; // שניות לכל צעד אחד בסקאלת המטחנה
-  r: number;
-  shots: number;
-  grinds: number;
-  step: number; // צעד הסקאלה של המטחנה ששימשה
-  meaningful: boolean;
-}
-
 export interface GrindVerdict {
   decisive: boolean;
   best: number;
@@ -118,15 +99,13 @@ export interface GrindAnalysis {
   beanName: string;
   totalShots: number;
   rows: GrindRow[];
-  time: TimeVsGrind | null;
+  response: GrinderResponse | null; // null = הקשר בין הטחינה לזמן עוד לא ברור
   verdict: GrindVerdict | null;
   best: BestShotPick | null;
   sweetSpot: SweetSpot | null;
   winningTime: WinningTime | null;
   floor: number | null;
-  slope: AgingSlope | null;
-  /** האם הרגרסיה הצליחה לנטרל את שיפוע ההזדקנות (הטבלה תמיד גולמית) */
-  ageAdjusted: boolean;
+  points: { shot: Shot; sec: number }[]; // לגרף: הזמן המתוקן של כל שוט
   conclusions: string[];
 }
 
@@ -138,27 +117,32 @@ function stdev(xs: number[]): number {
   return Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1));
 }
 
-function median(xs: number[]): number {
-  if (xs.length === 0) return 0;
-  const s = [...xs].sort((a, b) => a - b);
-  const mid = Math.floor(s.length / 2);
-  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
-}
-
 const round1 = (n: number) => Math.round(n * 10) / 10;
 
 // ---- ניתוח ----
-// rawShots: כל השוטים של אותם פולים, גולמיים. השוטים החנוקים נחוצים
-// לקיר הדק ולכן אסור לסנן אותם לפני הכניסה לכאן.
+// shots: כל היומן. הקשר בין טחינה לזמן נלמד מכל הפולים על המטחנה, כמו במנוע,
+// וכל השאר מחושב רק מהשוטים של beanId.
 export function analyzeGrind({
-  rawShots, bags, bean, grinders, resolveWindow,
+  shots, beanId, bags, beans, grinders, inRange, refStop,
 }: {
-  rawShots: Shot[];
+  shots: Shot[];
+  beanId: string;
   bags: Bag[];
-  bean: Bean | undefined;
+  beans: Bean[];
   grinders: Grinder[];
-  resolveWindow: WindowResolver;
+  inRange: InRange;
+  refStop: number;
 }): GrindAnalysis | null {
+  const ofBean = shots.filter((s) => s.beanId === beanId);
+  const grinder = dominantGrinder(ofBean, grinders);
+  if (!grinder) return null;
+  const onGrinder = ofBean
+    .filter((s) => s.grinderId === grinder.id)
+    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
+  const newest = onGrinder[0];
+  const sameDial = (s: Shot) => sameNumbering(grinder, s.createdAt, newest.createdAt);
+  // השוטים החנוקים נחוצים לקיר הדק, ולכן מסוננים רק אחרי זה
+  const rawShots = onGrinder.filter(sameDial);
   const usable = analyzable(rawShots).filter((s) => s.grindSetting > 0 && s.rating > 0);
   const byGrind = new Map<number, Shot[]>();
   for (const s of usable) {
@@ -170,33 +154,20 @@ export function analyzeGrind({
   if (byGrind.size < 2) return null;
 
   const bagMap = new Map(bags.map((b) => [b.id, b]));
-  const timed = usable.filter((s) => s.brewTimeSec > 0);
-
-  // ---- נטרול גיל ----
-  // שיפוע גלובלי לפולים האלה ולא מקומי בציר הגיל: כאן מתקנים על פני כל
-  // טווח הגילאים שנצפה, ושיפוע מקומי לא היה חל על קצותיו. משמש רק כשהוא
-  // meaningful, ואחרת הזמנים נשארים גולמיים ונאמר כך בפירוש.
-  const slope = computeAgingSlope(timed, bags, null);
-  const ages = timed
-    .map((s) => roastAgeDays(s, bagMap.get(s.bagId)))
-    .filter((a): a is number => a !== null);
-  const refAge = median(ages);
-  const ageAdjusted = !!slope?.meaningful && ages.length > 0;
-  const adjTime = (s: Shot): number => {
-    if (!ageAdjusted || !slope) return s.brewTimeSec;
-    const age = roastAgeDays(s, bagMap.get(s.bagId));
-    if (age === null) return s.brewTimeSec;
-    return s.brewTimeSec - slope.secPerDay * (age - refAge);
-  };
+  const points = usable.flatMap((shot) => {
+    const sec = comparableSec(shot, refStop);
+    return sec === null ? [] : [{ shot, sec }];
+  });
 
   // ---- שורות הטבלה ----
-  const currentGrind = [...usable].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]?.grindSetting;
+  const currentGrind = usable[0]?.grindSetting;
   const rows: GrindRow[] = [...byGrind.entries()]
     .map(([grindSetting, list]) => {
       const withTime = list.filter((s) => s.brewTimeSec > 0);
       const times = withTime.map((s) => s.brewTimeSec);
       const ratings = list.map((s) => s.rating);
-      const inTarget = withTime.filter((s) => isInTarget(s, resolveWindow(s))).length;
+      const judged = list.filter((s) => inRange(s) !== null);
+      const inTarget = judged.filter((s) => inRange(s) && s.rating >= TARGET_RATING).length;
       return {
         grindSetting,
         shots: list.length,
@@ -207,7 +178,7 @@ export function analyzeGrind({
         maxTimeSec: times.length ? Math.max(...times) : null,
         avgRatio: withTime.length ? round1(mean(withTime.map((s) => shotRatio(s)))) : null,
         excellentPct: Math.round((list.filter((s) => s.rating >= TARGET_RATING).length / list.length) * 100),
-        inTargetPct: withTime.length ? Math.round((inTarget / withTime.length) * 100) : null,
+        inTargetPct: judged.length ? Math.round((inTarget / judged.length) * 100) : null,
         isCurrent: grindSetting === currentGrind,
       };
     })
@@ -215,31 +186,29 @@ export function analyzeGrind({
     .sort((a, b) => a.grindSetting - b.grindSetting);
 
   // ---- כמה שניות שווה צעד טחינה ----
-  const step = dominantGrinderStep(timed, grinders);
-  const time = regressTimeOnGrind(timed, adjTime, step);
+  const response = learnGrinderResponse(shots.filter(sameDial), grinder, bags, refStop);
 
   // ---- מי טובה יותר ----
   const verdict = compareTopTwo(rows);
 
   // ---- השוט הכי טוב, והאזור שבו נחתו הטובים ----
-  const best = pickBestShot(usable, resolveWindow, bagMap);
-  const sweetSpot = findSweetSpot(timed);
-  const winningTime = findWinningTime(timed);
+  const best = pickBestShot(usable, inRange, bagMap);
+  const sweetSpot = findSweetSpot(points);
+  const winningTime = findWinningTime(points);
 
   const floor = chokeFloor(rawShots);
   return {
-    beanName: bean?.name ?? 'פולים שנמחקו',
+    beanName: beans.find((b) => b.id === beanId)?.name ?? 'פולים שנמחקו',
     totalShots: usable.length,
     rows,
-    time,
+    response,
     verdict,
     best,
     sweetSpot,
     winningTime,
     floor,
-    slope,
-    ageAdjusted,
-    conclusions: buildConclusions({ rows, time, verdict, best, sweetSpot, winningTime, ageAdjusted, floor }),
+    points,
+    conclusions: buildConclusions({ rows, response, verdict, best, sweetSpot, winningTime, floor, refStop }),
   };
 }
 
@@ -251,9 +220,11 @@ const TARGET_BAND_SEC = 3; // רוחב רצועה מבוקש
 const MAX_BANDS = 4;
 const MIN_BAND_SHOTS = 2;
 
-function findWinningTime(timed: Shot[]): WinningTime | null {
+type TimedShot = { shot: Shot; sec: number };
+
+function findWinningTime(timed: TimedShot[]): WinningTime | null {
   if (timed.length < 4) return null;
-  const times = timed.map((s) => s.brewTimeSec);
+  const times = timed.map((p) => p.sec);
   const lo = Math.min(...times);
   const hi = Math.max(...times);
   const span = hi - lo;
@@ -262,9 +233,9 @@ function findWinningTime(timed: Shot[]): WinningTime | null {
   const count = Math.max(2, Math.min(MAX_BANDS, Math.round(span / TARGET_BAND_SEC)));
   const width = span / count;
   const buckets: Shot[][] = Array.from({ length: count }, () => []);
-  for (const s of timed) {
-    const idx = Math.min(count - 1, Math.floor((s.brewTimeSec - lo) / width));
-    buckets[idx].push(s);
+  for (const p of timed) {
+    const idx = Math.min(count - 1, Math.floor((p.sec - lo) / width));
+    buckets[idx].push(p.shot);
   }
 
   const bands: TimeBand[] = buckets
@@ -309,30 +280,30 @@ function findWinningTime(timed: Shot[]): WinningTime | null {
 // לא נקודה אחת אלא טווח: באיזו טחינה ובאיזה זמן נחתו השוטים הטובים.
 // הסף הוא 8+, ואם אין מספיק כאלה יורדים לשלושת הטובים ביותר — כדי
 // שהתשובה תהיה קיימת גם למי שעדיין לא הגיע ל-8.
-function findSweetSpot(timed: Shot[]): SweetSpot | null {
+function findSweetSpot(timed: TimedShot[]): SweetSpot | null {
   if (timed.length < 3) return null;
-  const sorted = [...timed].sort((a, b) => b.rating - a.rating);
-  const top = sorted[0].rating;
+  const sorted = [...timed].sort((a, b) => b.shot.rating - a.shot.rating);
+  const top = sorted[0].shot.rating;
   // הסף הוא הרמה העליונה שלך, לא "טוב" באופן כללי: 8+ על יומן שכולו 8–10
   // מחזיר כמעט הכול, וטווח שמכיל את כל השוטים אינו אזור מנצח אלא הרשימה.
-  let picked = sorted.filter((s) => s.rating >= Math.max(TARGET_RATING, top - 1));
+  let picked = sorted.filter((p) => p.shot.rating >= Math.max(TARGET_RATING, top - 1));
   // עדיין רוב היומן? מעלים לרמה העליונה בלבד
   if (picked.length > timed.length * 0.6) {
-    const tighter = sorted.filter((s) => s.rating >= top);
+    const tighter = sorted.filter((p) => p.shot.rating >= top);
     if (tighter.length >= 2) picked = tighter;
   }
   if (picked.length < 3) picked = sorted.slice(0, 3);
   if (picked.length < 2) return null;
 
-  const grinds = picked.map((s) => s.grindSetting);
-  const times = picked.map((s) => s.brewTimeSec);
+  const grinds = picked.map((p) => p.shot.grindSetting);
+  const times = picked.map((p) => Math.round(p.sec));
   const counts = new Map<number, number>();
   for (const g of grinds) counts.set(g, (counts.get(g) ?? 0) + 1);
   const grindMode = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];
 
   return {
     shots: picked.length,
-    minRating: Math.min(...picked.map((s) => s.rating)),
+    minRating: Math.min(...picked.map((p) => p.shot.rating)),
     grindMin: Math.min(...grinds),
     grindMax: Math.max(...grinds),
     grindMode,
@@ -342,52 +313,12 @@ function findSweetSpot(timed: Shot[]): SweetSpot | null {
   };
 }
 
-// צעד הסקאלה של המטחנה ששימשה הכי הרבה בשוטים האלה. הצעד הוא מה שהופך
-// "שניות לצעד" למספר שאפשר לפעול לפיו, ומטחנות שונות אינן באותה סקאלה.
-function dominantGrinderStep(shots: Shot[], grinders: Grinder[]): number {
+// המטחנה ששימשה הכי הרבה בפולים האלה. מספרים של שתי מטחנות לא משווים
+function dominantGrinder(shots: Shot[], grinders: Grinder[]): Grinder | undefined {
   const counts = new Map<string, number>();
   for (const s of shots) counts.set(s.grinderId, (counts.get(s.grinderId) ?? 0) + 1);
   const topId = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
-  const g = grinders.find((x) => x.id === topId);
-  return g && g.scaleStep > 0 ? g.scaleStep : 1;
-}
-
-// רגרסיה לינארית של זמן החליטה על דרגת הטחינה
-function regressTimeOnGrind(
-  shots: Shot[], adjTime: (s: Shot) => number, step: number,
-): TimeVsGrind | null {
-  const grinds = new Set(shots.map((s) => s.grindSetting));
-  if (shots.length < 2 || grinds.size < 2) return null;
-
-  const xs = shots.map((s) => s.grindSetting);
-  const ys = shots.map(adjTime);
-  const mx = mean(xs);
-  const my = mean(ys);
-  let sxy = 0;
-  let sxx = 0;
-  let syy = 0;
-  for (let i = 0; i < xs.length; i++) {
-    const dx = xs[i] - mx;
-    const dy = ys[i] - my;
-    sxy += dx * dy;
-    sxx += dx * dx;
-    syy += dy * dy;
-  }
-  if (sxx <= 0) return null;
-  const perUnit = sxy / sxx;
-  const r = syy > 0 ? sxy / Math.sqrt(sxx * syy) : 0;
-  const secPerStep = perUnit * step;
-  return {
-    secPerStep: round1(secPerStep),
-    r: Math.round(r * 100) / 100,
-    shots: shots.length,
-    grinds: grinds.size,
-    step,
-    meaningful:
-      shots.length >= MIN_TIME_SHOTS
-      && Math.abs(secPerStep) >= MIN_SEC_PER_STEP
-      && Math.abs(r) >= MIN_TIME_R,
-  };
+  return grinders.find((x) => x.id === topId);
 }
 
 // השוואת שתי הדרגות המדורגות הכי גבוה. הפער נחשב אמיתי רק אם הוא עובר
@@ -410,17 +341,11 @@ function compareTopTwo(rows: GrindRow[]): GrindVerdict | null {
   };
 }
 
-// הדירוג דחוס בקצה העליון, ולכן שובר השוויון הראשון הוא קרבה למרכז חלון
-// היעד: מבין שני שוטי 10, זה שנחת באמצע החלון הוא זה שאפשר לחזור עליו.
-function pickBestShot(
-  shots: Shot[], resolveWindow: WindowResolver, bagMap: Map<string, Bag>,
-): BestShotPick | null {
+// הדירוג דחוס בקצה העליון, ולכן שובר השוויון הראשון הוא הזמן: מבין שני
+// שוטי 10, זה שנחת בטווח הוא זה שאפשר לחזור עליו.
+function pickBestShot(shots: Shot[], inRange: InRange, bagMap: Map<string, Bag>): BestShotPick | null {
   if (shots.length === 0) return null;
-  const scored = shots.map((s) => {
-    const w = resolveWindow(s);
-    const center = (w.min + w.max) / 2;
-    return { s, off: s.brewTimeSec > 0 ? Math.abs(s.brewTimeSec - center) : Infinity };
-  });
+  const scored = shots.map((s) => ({ s, off: inRange(s) ? 0 : 1 }));
   scored.sort((x, y) =>
     y.s.rating - x.s.rating
     || x.off - y.off
@@ -433,18 +358,19 @@ function pickBestShot(
 // נגזרת מהמספרים, לא טקסט קבוע. כשאין הכרעה זה נאמר במפורש — זו מסקנה
 // ולא היעדר מסקנה.
 function buildConclusions({
-  rows, time, verdict, best, sweetSpot, winningTime, ageAdjusted, floor,
+  rows, response, verdict, best, sweetSpot, winningTime, floor, refStop,
 }: {
   rows: GrindRow[];
-  time: TimeVsGrind | null;
+  response: GrinderResponse | null;
   verdict: GrindVerdict | null;
   best: BestShotPick | null;
   sweetSpot: SweetSpot | null;
   winningTime: WinningTime | null;
-  ageAdjusted: boolean;
   floor: number | null;
+  refStop: number;
 }): string[] {
   const out: string[] = [];
+  const at = `(זמן מתוקן ל-${refStop} גרם)`;
 
   if (winningTime) {
     const w = winningTime.best;
@@ -453,17 +379,17 @@ function buildConclusions({
       : `טחינה ${w.grindMin}–${w.grindMax}, רובם ${w.grindMode}`;
     if (winningTime.decisive && winningTime.runnerUp) {
       out.push(
-        `זמן החילוץ המנצח שלך: ${w.from}–${w.to} שניות, דירוג ממוצע ${w.avgRating.toFixed(1)} `
+        `זמן החילוץ המנצח שלך: ${w.from}–${w.to} שניות ${at}, דירוג ממוצע ${w.avgRating.toFixed(1)} `
         + `(${w.shots} שוטים, ${grindPart}). הרצועה הבאה אחריה, ${winningTime.runnerUp.from}–`
         + `${winningTime.runnerUp.to} שניות, מקבלת ${winningTime.runnerUp.avgRating.toFixed(1)} — `
         + `פער של ${winningTime.delta.toFixed(1)} נקודות, גדול משגיאת המדידה.`,
       );
     } else if (winningTime.runnerUp) {
       out.push(
-        `הרצועה הטובה ביותר בזמן החילוץ היא ${w.from}–${w.to} שניות (${w.avgRating.toFixed(1)}, `
-        + `${w.shots} שוטים, ${grindPart}), אבל היא לא נפרדת מ-${winningTime.runnerUp.from}–`
-        + `${winningTime.runnerUp.to} שניות: הפער ${winningTime.delta.toFixed(1)} בתוך טווח השגיאה `
-        + `(${winningTime.se.toFixed(1)}). הזמן לבדו עדיין לא מסביר את הדירוג אצלך.`,
+        `הרצועה הטובה ביותר בזמן החילוץ היא ${w.from}–${w.to} שניות ${at}, בדירוג ${w.avgRating.toFixed(1)} `
+        + `(${w.shots} שוטים, ${grindPart}), אבל היא לא נפרדת מ-${winningTime.runnerUp.from}–`
+        + `${winningTime.runnerUp.to} שניות: הפער ${winningTime.delta.toFixed(1)} קטן מדי מול שגיאת `
+        + `המדידה (${winningTime.se.toFixed(1)}). הזמן לבדו עדיין לא מסביר את הדירוג אצלך.`,
       );
     } else {
       out.push(
@@ -482,7 +408,7 @@ function buildConclusions({
       : `${sweetSpot.timeMin}–${sweetSpot.timeMax} שניות`;
     out.push(
       `${sweetSpot.shots} השוטים הטובים שלך (${sweetSpot.minRating}+) יצאו ב${grindPart}, `
-      + `בזמן עצירה של ${timePart} — ממוצע ${sweetSpot.timeAvg}. זה האזור לכוון אליו.`,
+      + `בזמן של ${timePart} ${at}, בממוצע ${sweetSpot.timeAvg}.`,
     );
   }
 
@@ -493,8 +419,8 @@ function buildConclusions({
     );
   } else if (verdict) {
     out.push(
-      `אין הכרעה בין טחינה ${verdict.best} ל-${verdict.other}: ההפרש ${verdict.deltaRating} נקודות, `
-      + `בתוך טווח השגיאה (${verdict.se}). שתיהן עובדות לך באותה מידה, והבחירה ביניהן היא לא מה `
+      `אין הכרעה בין טחינה ${verdict.best} ל-${verdict.other}: ההפרש ${verdict.deltaRating} נקודות `
+      + `קטן מדי מול שגיאת המדידה (${verdict.se}). שתיהן עובדות לך באותה מידה, והבחירה ביניהן היא לא מה `
       + `שיזיז את הכוס — הפאק הוא כן.`,
     );
   }
@@ -503,30 +429,21 @@ function buildConclusions({
   if (verdict && verdict.bestInTargetPct !== null && verdict.otherInTargetPct !== null
       && verdict.bestInTargetPct + 15 < verdict.otherInTargetPct) {
     out.push(
-      `שים לב להיפוך: טחינה ${verdict.other} נוחתת בחלון היעד ב-${verdict.otherInTargetPct}% `
+      `שים לב להיפוך: טחינה ${verdict.other} נוחתת בטווח עם דירוג 8+ ב-${verdict.otherInTargetPct}% `
       + `מהפעמים מול ${verdict.bestInTargetPct}% בטחינה ${verdict.best}. היא פחות מרשימה בשיא `
       + `ויותר צפויה — ולזה קוראים עקביות.`,
     );
   }
 
-  if (time?.meaningful) {
-    const dir = time.secPerStep < 0 ? 'מקצר' : 'מאריך';
+  if (response) {
     out.push(
-      `כל צעד טחינה אחד ${dir} אצלך את זמן החליטה ב-${Math.abs(time.secPerStep)} שניות `
-      + `(${time.shots} שוטים, מתאם ${Math.abs(time.r)}). זה שער ההמרה שלך: אם אתה רחוק `
-      + `${Math.abs(time.secPerStep) * 2} שניות מהיעד — זה שני צעדים, לא ניחוש.`,
+      `כל צעד דק יותר מאריך אצלך את זמן החליטה בערך ב-${round1(response.secPerStep)} שניות `
+      + `(${response.shots} שוטים על המטחנה הזו). ההמלצות משתמשות באותו מספר.`,
     );
-  } else if (time) {
-    out.push(
-      `הקשר בין הטחינה לזמן החליטה עדיין לא יוצא מהרעש (${time.shots} שוטים, מתאם ${Math.abs(time.r)}). `
-      + `כדי למדוד אותו צריך כמה שוטים על אותה דרגה בדיוק, ולא דרגה חדשה בכל פעם.`,
-    );
-  }
-
-  if (!ageAdjusted && time) {
+  } else {
     out.push(
-      'שער ההמרה לא נוקה מהזדקנות הפולים: אין מספיק שוטים על הגדרות זהות בגילאי שקית שונים '
-      + 'כדי למדוד את השיפוע ולנטרל אותו. חלק מההפרש בזמן בין הדרגות עשוי להיות הגזים, לא הטחינה.',
+      'הקשר בין הטחינה לזמן החליטה עדיין לא ברור מהשוטים. כדי למדוד אותו צריך שוטים בשקית אחת '
+      + 'שנבדלים בטחינה בלבד. עד אז ההמלצות זזות בצעדים קטנים וקבועים.',
     );
   }
 
@@ -538,7 +455,7 @@ function buildConclusions({
     const row = rows.find((r) => r.grindSetting === best.shot.grindSetting);
     out.push(
       `השוט הטוב ביותר יצא בטחינה ${best.shot.grindSetting} ביום ${best.roastAge} מהקלייה`
-      + `${row && row.shots >= MIN_SHOTS_PER_GRIND ? '' : ' — אבל זו דרגה שניסית פעם אחת, כך שהוא עדיין לא הוכחה'}.`,
+      + `${row && row.shots >= MIN_SHOTS_PER_GRIND ? '' : ` — אבל יש פחות מ-${MIN_SHOTS_PER_GRIND} שוטים בדרגה הזו, כך שהוא עדיין לא הוכחה`}.`,
     );
   }
 
````

Change `src/ui/AnalyticsScreen.tsx`:

````diff
diff --git a/src/ui/AnalyticsScreen.tsx b/src/ui/AnalyticsScreen.tsx
--- a/src/ui/AnalyticsScreen.tsx
+++ b/src/ui/AnalyticsScreen.tsx
@@ -730,14 +730,15 @@ function AdviceReliabilityCard({ shots, grinders, scopeName = null }: {
 
 export function AnalyticsScreen() {
   const data = useLiveQuery(async () => {
-    const [shots, grinders, beans, bags, sessions] = await Promise.all([
+    const [shots, grinders, beans, bags, sessions, users] = await Promise.all([
       db.shots.orderBy('createdAt').toArray(), // ישן→חדש
       db.grinders.toArray(),
       db.beans.toArray(),
       db.bags.toArray(),
       db.dialInSessions.toArray(),
+      db.users.toArray(),
     ]);
-    return { shots, grinders, beans, bags, sessions };
+    return { shots, grinders, beans, bags, sessions, user: users[0] };
   });
   const [wrapped, setWrapped] = useState(false);
   // מסנן קטגוריות — במקום מפל של 15 כרטיסים, מציגים קבוצה אחת בכל פעם
@@ -750,7 +751,7 @@ export function AnalyticsScreen() {
   const [swap, setSwap] = useState<'cat' | 'scope'>('cat');
 
   if (!data) return <ScreenSkeleton cards={3} tiles={4} />;
-  const { shots, grinders, beans, bags, sessions } = data;
+  const { shots, grinders, beans, bags, sessions, user } = data;
 
   if (wrapped) {
     return <CoffeeWrapped shots={shots} beans={beans} onBack={() => setWrapped(false)} />;
@@ -898,7 +899,7 @@ export function AnalyticsScreen() {
             </Field>
             <p className="muted small" style={{ marginTop: -2 }}>
               {scopeId
-                ? `${scoped.length} שוטים בפולים האלה. כל הקטגוריות מחושבות עליהם בלבד. היחיד שנשאר על כל ההיסטוריה הוא עקומת הטריות, כי היא לומדת בכמה ימים מהקלייה הפולים בשיא אצלך, ולזה צריך את כל השקיות. ניתוח הטחינה מכסה את כל השקיות של הפולים שנבחרו, עם תיקון גיל לכל שוט.`
+                ? `${scoped.length} שוטים בפולים האלה. כל הקטגוריות מחושבות עליהם בלבד. היחיד שנשאר על כל ההיסטוריה הוא עקומת הטריות, כי היא לומדת בכמה ימים מהקלייה הפולים בשיא אצלך, ולזה צריך את כל השקיות. ניתוח הטחינה מכסה את כל השקיות של הפולים שנבחרו.`
                 : 'כל השוטים יחד. בגרף הטחינה יופיע קו מפריד בכל החלפת פולים — הקפיצה שם היא פולים חדשים, לא סחיפה.'}
             </p>
             {scopeId && !scopedEnough && (
@@ -965,7 +966,7 @@ export function AnalyticsScreen() {
 
       {/* ניתוח טחינה — מסונן לפולים שנבחרו, על פני כל השקיות שלהם */}
       {show('grind') && (
-        <GrindAnalysisCard beanId={scopeId} shots={shots} bags={bags} beans={beans} grinders={grinders} />
+        <GrindAnalysisCard beanId={scopeId} shots={shots} bags={bags} beans={beans} grinders={grinders} user={user} />
       )}
 
       {/* מדד אמינות המוח: המוח בודק את עצמו */}
````

Change `src/ui/GrindAnalysisCard.tsx`:

````diff
diff --git a/src/ui/GrindAnalysisCard.tsx b/src/ui/GrindAnalysisCard.tsx
--- a/src/ui/GrindAnalysisCard.tsx
+++ b/src/ui/GrindAnalysisCard.tsx
@@ -1,7 +1,8 @@
 import { useMemo } from 'react';
-import type { Bag, Bean, Grinder, Shot } from '../domain/types';
+import type { Bag, Bean, Grinder, Shot, UserProfile } from '../domain/types';
 import { analyzeGrind } from '../services/grindAnalysis';
-import { makePersonalWindowResolver } from '../services/targetWindow';
+import { makeInRange } from '../services/coffee/context';
+import { DEFAULT_STOP_GRAMS } from '../services/coffee/target';
 import { ScatterChart } from './charts';
 import { CountUp, EmptyState, StatTile } from './components';
 import { formatDateTime, shotWeights } from './labels';
@@ -14,24 +15,22 @@ import { BulbIcon, GearIcon, TargetIcon, TimerIcon, TrophyIcon } from './icons';
 //
 // beanId ריק = "כל הפולים יחד" במסנן. השוואת טחינה בין זני פולים שונים
 // חסרת משמעות — לכל זן קיר דק אחר וחלון זמן אחר — ולכן נעצרים כאן.
-export function GrindAnalysisCard({ beanId, shots, bags, beans, grinders }: {
+export function GrindAnalysisCard({ beanId, shots, bags, beans, grinders, user }: {
   beanId: string;
   shots: Shot[];
   bags: Bag[];
   beans: Bean[];
   grinders: Grinder[];
+  user: UserProfile | undefined;
 }) {
+  const refStop = user?.preferredStopGrams ?? DEFAULT_STOP_GRAMS;
   const analysis = useMemo(() => {
     if (!beanId) return null;
-    const beanShots = shots.filter((s) => s.beanId === beanId);
     return analyzeGrind({
-      rawShots: beanShots,
-      bags,
-      bean: beans.find((b) => b.id === beanId),
-      grinders,
-      resolveWindow: makePersonalWindowResolver(beans, bags, shots),
+      shots, beanId, bags, beans, grinders, refStop,
+      inRange: makeInRange(user, beans, grinders, shots),
     });
-  }, [beanId, shots, bags, beans, grinders]);
+  }, [beanId, shots, bags, beans, grinders, user, refStop]);
 
   if (!beanId) {
     return (
@@ -59,16 +58,14 @@ export function GrindAnalysisCard({ beanId, shots, bags, beans, grinders }: {
     );
   }
 
-  const { rows, time, verdict, best, sweetSpot, winningTime, floor, conclusions, beanName, totalShots } = analysis;
+  const { rows, response, verdict, best, sweetSpot, winningTime, floor, points, conclusions, beanName, totalShots } = analysis;
 
-  const scatter = shots
-    .filter((s) => s.beanId === beanId && s.grindSetting > 0 && s.brewTimeSec > 0 && !s.excluded && !s.choked)
-    .map((s) => ({
-      x: s.grindSetting,
-      y: s.brewTimeSec,
-      highlight: s.rating >= 8,
-      label: `טחינה ${s.grindSetting}: ${s.brewTimeSec} שניות · דירוג ${s.rating}`,
-    }));
+  const scatter = points.map(({ shot, sec }) => ({
+    x: shot.grindSetting,
+    y: sec,
+    highlight: shot.rating >= 8,
+    label: `טחינה ${shot.grindSetting}: ${shot.brewTimeSec} שניות, שהן ${Math.round(sec)} ל-${refStop} גרם · דירוג ${shot.rating}`,
+  }));
 
   return (
     <>
@@ -76,7 +73,7 @@ export function GrindAnalysisCard({ beanId, shots, bags, beans, grinders }: {
         <h2><GearIcon size={20} /> ניתוח טחינה — {beanName}</h2>
         <p className="muted small" style={{ marginTop: 0 }}>
           {totalShots} שוטים ברי-ניתוח על {rows.length} דרגות טחינה, מכל השקיות של הפולים האלה.
-          זמן העצירה בטבלה הוא מה שנמדד בפועל — ממוצע כשיש כמה שוטים על אותה דרגה.
+          רק המטחנה הראשית, ורק במספור הנוכחי שלה. הזמן בטבלה הוא מה שנמדד בפועל, ממוצע כשיש כמה שוטים על אותה דרגה.
         </p>
 
         <div style={{ overflowX: 'auto' }}>
@@ -88,7 +85,7 @@ export function GrindAnalysisCard({ beanId, shots, bags, beans, grinders }: {
                 <th>דירוג</th>
                 <th>זמן עצירה</th>
                 <th>יחס</th>
-                <th>בחלון</th>
+                <th>בטווח</th>
               </tr>
             </thead>
             <tbody>
@@ -120,8 +117,7 @@ export function GrindAnalysisCard({ beanId, shots, bags, beans, grinders }: {
         </div>
         <p className="muted small" style={{ marginTop: 8 }}>
           המספר הקטן מתחת לזמן הוא הטווח בפועל — הכי מהיר עד הכי איטי על אותה דרגה.
-          "בחלון" = אחוז השוטים שנחתו גם בזמן היעד של הפולים האלה וגם בדירוג 8+. הוא מפריד
-          טוב יותר מהדירוג לבדו, כי הדירוגים שלך דחוסים בקצה העליון.
+          "בטווח" = אחוז השוטים שהזמן שלהם היה בטווח שלך וגם קיבלו 8+, מתוך השוטים שאפשר להשוות.
         </p>
       </div>
 
@@ -142,40 +138,38 @@ export function GrindAnalysisCard({ beanId, shots, bags, beans, grinders }: {
         </div>
       )}
 
-      {/* שער ההמרה: צעד טחינה → שניות */}
-      {time && (
-        <div className="card">
+      {/* צעד טחינה → שניות. אותו מספר שההמלצות משתמשות בו */}
+      <div className="card">
           <h2><TimerIcon size={20} /> מה הטחינה עושה לזמן</h2>
-          {time.meaningful ? (
-            <div className="stat-grid cols-3">
+          {response ? (
+            <div className="stat-grid">
               <StatTile
-                value={<CountUp value={time.secPerStep} decimals={1} prefix={time.secPerStep > 0 ? '+' : ''} suffix="s" />}
-                label="לכל צעד טחינה"
+                value={<CountUp value={response.secPerStep} decimals={1} prefix="+" suffix="s" />}
+                label="לכל צעד דק יותר"
               />
-              <StatTile value={<CountUp value={Math.abs(time.r)} decimals={2} />} label="חוזק הקשר" />
-              <StatTile value={<CountUp value={time.shots} />} label="שוטים במדידה" />
+              <StatTile value={<CountUp value={response.shots} />} label="שוטים במדידה" />
             </div>
           ) : (
             <p className="small" style={{ color: 'var(--warn)' }}>
-              הקשר בין הטחינה לזמן עדיין לא יוצא מהרעש — {time.shots} שוטים, מתאם {Math.abs(time.r).toFixed(2)}.
+              הקשר בין הטחינה לזמן עדיין לא ברור מהשוטים.
             </p>
           )}
           {scatter.length >= 2 && (
             <>
-              <ScatterChart points={scatter} xLabel="דרגת טחינה" yLabel="זמן חליטה (שנ')" />
+              <ScatterChart points={scatter} xLabel="דרגת טחינה" yLabel={`זמן ל-${refStop} גרם (שנ')`} />
               <p className="muted small">
                 ● מלא = שוט מצוין (8+) · ○ מתאר = השאר. שיפוע ברור משמאל לימין הוא הטחינה;
                 עמודה מפוזרת על דרגה אחת היא ההכנה.
               </p>
             </>
           )}
-        </div>
-      )}
+      </div>
 
       {/* זמן החילוץ המנצח — משווה רצועות זמן לפי הדירוג שהן מייצרות */}
       {winningTime && (
         <div className={`card${winningTime.decisive ? ' accent' : ''}`}>
           <h2><TimerIcon size={20} /> זמן החילוץ המנצח</h2>
+          <p className="muted small" style={{ marginTop: 0 }}>הזמנים כאן מתוקנים לעצירה ב-{refStop} גרם.</p>
           <div className="stat-grid cols-3">
             {/* טווח = שני מספרים, ולכן שתי ספירות. הקו ביניהם נשאר במקומו */}
             <StatTile
@@ -221,7 +215,7 @@ export function GrindAnalysisCard({ beanId, shots, bags, beans, grinders }: {
             {winningTime.decisive
               ? `הפער מהרצועה הבאה הוא ${winningTime.delta.toFixed(1)} נקודות, גדול מפי שניים משגיאת המדידה (${winningTime.se.toFixed(1)}) — זו רצועת זמן אמיתית ולא מקרה.`
               : winningTime.runnerUp
-                ? `הפער מהרצועה הבאה הוא ${winningTime.delta.toFixed(1)} נקודות בלבד, בתוך טווח השגיאה (${winningTime.se.toFixed(1)}). הרצועה מובילה, אבל עדיין לא מוכחת.`
+                ? `הפער מהרצועה הבאה הוא ${winningTime.delta.toFixed(1)} נקודות, קטן מדי מול שגיאת המדידה (${winningTime.se.toFixed(1)}). הרצועה מובילה, אבל עדיין לא מוכחת.`
                 : 'כל השוטים שלך ברצועת זמן אחת — אין רצועה שנייה להשוות אליה.'}
             {' '}הרצועות נגזרות מטווח הזמנים שלך בפועל, לא מסולם קבוע.
           </p>
@@ -243,13 +237,13 @@ export function GrindAnalysisCard({ beanId, shots, bags, beans, grinders }: {
               value={sweetSpot.timeMin === sweetSpot.timeMax
                 ? <CountUp value={sweetSpot.timeMin} suffix="s" />
                 : <><CountUp value={sweetSpot.timeMin} />–<CountUp value={sweetSpot.timeMax} suffix="s" /></>}
-              label="טווח זמן עצירה"
+              label={`טווח זמן ל-${refStop} גרם`}
             />
             <StatTile value={<CountUp value={sweetSpot.shots} />} label={`שוטים ${sweetSpot.minRating}+`} />
           </div>
           <p className="muted small" style={{ marginTop: 10 }}>
-            רוב השוטים הטובים נחתו על טחינה <b>{sweetSpot.grindMode}</b>, בזמן עצירה ממוצע של{' '}
-            <b>{sweetSpot.timeAvg} שניות</b>. זה היעד — לא מספר בודד אלא חלון שאתה כבר יודע לפגוע בו.
+            רוב השוטים הטובים נחתו על טחינה <b>{sweetSpot.grindMode}</b>, בזמן ממוצע של{' '}
+            <b>{sweetSpot.timeAvg} שניות</b>, מתוקן לעצירה ב-{refStop} גרם.
           </p>
         </div>
       )}
````

- [ ] **Step 4: Run the type check and all tests together**

```bash
npx tsc -b & npm test; wait $!
```

Expected: no type errors, 360 tests passed, 1 skipped.

- [ ] **Step 5: Commit**

```bash
git add src/services/coffee/summary.test.ts src/services/grindAnalysis.test.ts src/services/coffee/summary.ts src/services/grindAnalysis.ts src/ui/AnalyticsScreen.tsx src/ui/GrindAnalysisCard.tsx
git commit -m "feat: ניתוח הטחינה משווה זמנים לאותה עצירה" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

---

### Task 11: Data screens and exports

Every chart and insight uses the corrected time, the range from Settings and flow from the stop weight. Shots that cannot be judged are counted and shown, not treated as failures. The reliability score counts only the new engine.

**Files:**
- Modify: `src/services/adviceAudit.ts`, `src/services/coffee/summary.ts`, `src/services/importExport.ts`, `src/services/learning.ts`, `src/services/recurringProblems.ts`, `src/services/stats.ts`, `src/ui/AnalyticsScreen.tsx`, `src/ui/DashboardScreen.tsx`, `src/ui/HomeScreen.tsx`, `src/ui/WeeklySummaryScreen.tsx`, `src/ui/labels.ts`
- Test: `src/services/adviceAudit.test.ts`, `src/services/coffee/summary.test.ts`, `src/services/importExport.test.ts`, `src/services/recurringProblems.test.ts`, `src/services/stats.test.ts`

**Interfaces:**
- Consumes: `InRange`, `makeInRange` (Task 1), `comparableSec`, `latestPrepSpread` (Tasks 8, 10), `auditAllAdvice` (Task 9)
- Produces: `bagAgingSlope(shots, bag, grinders, refStop, age)`, `timeBands(user)`, `averageFlow(shots): { flow, missing }`
- Produces: `weeklySummary(shots, offset, inRange)` with `measurable`
- Produces: `computeInsights(shots, roastLevels, refStop)`
- Produces: `summarizeAudit(outcomes): AuditSummary`
- Produces: `roastLabel(level)` in `ui/labels.ts`

- [ ] **Step 1: Write the failing tests**

Change `src/services/adviceAudit.test.ts`:

````diff
diff --git a/src/services/adviceAudit.test.ts b/src/services/adviceAudit.test.ts
--- a/src/services/adviceAudit.test.ts
+++ b/src/services/adviceAudit.test.ts
@@ -1,6 +1,6 @@
 import { describe, expect, it } from 'vitest';
 import type { AiAdvice, Shot } from '../domain/types';
-import { adviceOutcomeForShot, auditAllAdvice, isAdviceFollowed } from './adviceAudit';
+import { adviceOutcomeForShot, auditAllAdvice, isAdviceFollowed, summarizeAudit } from './adviceAudit';
 import { grinder, shot } from './coffee/testData';
 
 const scale = { min: grinder.scaleMin, max: grinder.scaleMax, step: grinder.scaleStep };
@@ -71,3 +71,14 @@ describe('auditAllAdvice', () => {
     expect(adviceOutcomeForShot(shots[0], shots, grinder)).toBeNull();
   });
 });
+
+describe('summarizeAudit', () => {
+  it('counts real changes apart from "keep"', () => {
+    const [change] = auditAllAdvice([
+      shot(1, { aiAdvice: advice('grind', targets({ grindSetting: 14 })) }), shot(2, { grindSetting: 14, rating: 8 }),
+    ], [grinder]);
+    expect(summarizeAudit([
+      change, { ...change, improved: false }, { ...change, followed: false }, { ...change, changeKind: 'none' },
+    ])).toEqual({ followed: 2, improved: 1, notFollowed: 1, kept: 1 });
+  });
+});
````

Change `src/services/coffee/summary.test.ts`:

````diff
diff --git a/src/services/coffee/summary.test.ts b/src/services/coffee/summary.test.ts
--- a/src/services/coffee/summary.test.ts
+++ b/src/services/coffee/summary.test.ts
@@ -1,6 +1,6 @@
 import { describe, expect, it } from 'vitest';
-import { comparableSec, latestPrepSpread } from './summary';
-import { bag, grinder, shot } from './testData';
+import { averageFlow, bagAgingSlope, comparableSec, latestPrepSpread, timeBands } from './summary';
+import { bag, grinder, shot, user } from './testData';
 
 describe('latestPrepSpread', () => {
   const six = [28, 30, 28, 30, 28, 30].map((brewTimeSec, i) => shot(i + 1, { brewTimeSec }));
@@ -29,3 +29,43 @@ describe('comparableSec', () => {
     expect(comparableSec(shot(1, { basketType: 'Pressurized (מקורית)' }), 28)).toBeNull();
   });
 });
+
+describe('timeBands', () => {
+  it('puts every time in exactly one band, around the range of the user', () => {
+    const bands = timeBands(user);
+    expect(bands.map((b) => b.label)).toEqual(['מתחת ל-22', '22–27', '27–32', '32–37', 'מעל 37']);
+    for (const sec of [10, 22, 26.9, 27, 32, 32.1, 37, 50]) {
+      expect(bands.filter((b) => b.test(sec))).toHaveLength(1);
+    }
+    expect(timeBands({ ...user, preferredTimeMinSec: 25, preferredTimeMaxSec: 30 })[2].label).toBe('25–30');
+  });
+});
+
+describe('averageFlow', () => {
+  it('uses the stop weight and counts what is missing', () => {
+    const result = averageFlow([
+      shot(1, { yieldStopGrams: 28, brewTimeSec: 28 }), shot(2, { yieldStopGrams: 28, brewTimeSec: 14 }),
+      shot(3, { yieldStopGrams: null }),
+    ]);
+    expect(result).toEqual({ flow: 1.5, missing: 1 });
+    expect(averageFlow([])).toEqual({ flow: null, missing: 0 });
+  });
+});
+
+describe('bagAgingSlope', () => {
+  const roasted = { ...bag, roastDate: '2025-12-25' };
+  it('does not take a later stop for ageing beans', () => {
+    // בכל יום עוד גרם, באותה זרימה בדיוק: הזמן עולה, הפולים לא השתנו
+    const shots = [0, 1, 2, 3, 4, 5].map((i) => shot(i + 1, {
+      yieldStopGrams: 28 + i, yieldGrams: 32 + i, brewTimeSec: 6 + (28 + i) * 0.82,
+    }));
+    const slope = bagAgingSlope(shots, roasted, [grinder], 28, null);
+    expect(slope).toMatchObject({ measured: true, meaningful: false });
+    expect(slope?.secPerDay).toBeCloseTo(0);
+  });
+  it('measures a real drift', () => {
+    const shots = [32, 31, 30, 29, 28, 27].map((brewTimeSec, i) => shot(i + 1, { brewTimeSec }));
+    expect(bagAgingSlope(shots, roasted, [grinder], 28, null)?.secPerDay).toBeCloseTo(-1);
+    expect(bagAgingSlope([], roasted, [grinder], 28, null)).toBeNull();
+  });
+});
````

Create `src/services/importExport.test.ts`:

````ts
import { describe, expect, it } from 'vitest';
import { bean, shot } from './coffee/testData';
import { SHOT_HEADERS, shotRows } from './importExport';

describe('shotRows', () => {
  const cell = (over: Parameters<typeof shot>[1], header: string) =>
    shotRows([shot(1, over)], new Map([[bean.id, bean]]))[0][SHOT_HEADERS.indexOf(header)];
  it('has one cell for each header', () => {
    expect(shotRows([shot(1)], new Map())[0]).toHaveLength(SHOT_HEADERS.length);
  });
  it('takes flow from the stop weight, and leaves it empty without one', () => {
    const flow = SHOT_HEADERS.find((h) => h.startsWith('זרימה'))!;
    expect(cell({ brewTimeSec: 28 }, flow)).toBe(1);
    expect(cell({ yieldStopGrams: null }, flow)).toBe('');
  });
  it('exports strength and how the flow looked', () => {
    expect(cell({ strength: 'thin' }, 'עוצמה')).toBe('thin');
    expect(cell({ flowSeen: 'spurting' }, 'איך נראתה הזרימה')).toBe('spurting');
  });
});
````

Create `src/services/recurringProblems.test.ts`:

````ts
import { describe, expect, it } from 'vitest';
import { bag, bean, grinder, shot } from './coffee/testData';
import { analyzeRecurringProblems, detectFix } from './recurringProblems';

describe('detectFix', () => {
  it('reads the stop weight, not the drip after it', () => {
    expect(detectFix(shot(1), shot(2, { yieldGrams: 34 }))).toBe('none');
    expect(detectFix(shot(1), shot(2, { yieldStopGrams: 26, yieldGrams: 31.5 }))).toBe('stop');
  });
  it('falls back to the final weight when a stop was not measured', () => {
    expect(detectFix(shot(1, { yieldStopGrams: null }), shot(2, { yieldGrams: 34 }))).toBe('stop');
  });
});

describe('analyzeRecurringProblems', () => {
  const run = (over: Parameters<typeof shot>[1][], g = grinder) => analyzeRecurringProblems({
    shots: over.map((o, i) => shot(i + 1, o)), beans: [bean], bags: [bag], grinders: [g],
  });
  it('knows strength from the new question and from the old tag', () => {
    const thin = { strength: 'thin' as const };
    const problems = run([thin, thin, { tasteTags: ['watery'] }, { strength: 'strong' }, { strength: 'strong' },
      { strength: 'strong' }, {}, {}]);
    expect(problems.map((p) => [p.kind, p.count])).toEqual([['watery', 3], ['strong', 3]]);
  });
  it('a new dial numbering is not a grind change', () => {
    const sour = { tasteTags: ['sour' as const], grindSetting: 3 };
    const shots = [sour, sour, sour, { grindSetting: 9 }, { grindSetting: 9 }, { grindSetting: 9 }, { grindSetting: 9 }, { grindSetting: 9 }];
    expect(run(shots)[0].fixes.map((f) => f.kind)).toContain('grind');
    expect(run(shots, { ...grinder, dialResetAt: shot(4).createdAt })[0].fixes.map((f) => f.kind)).toEqual(['none']);
  });
});
````

Create `src/services/stats.test.ts`:

````ts
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Shot } from '../domain/types';
import { shot } from './coffee/testData';
import { weeklySummary } from './stats';

describe('weeklySummary', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 5, 10, 12)); });
  afterEach(() => { vi.useRealTimers(); });

  const today = (n: number, over: Partial<Shot> = {}) =>
    shot(n, { createdAt: new Date(2026, 5, 10, 8 + n).toISOString(), rating: 8, ...over });

  it('takes the percentage only from shots that can be judged', () => {
    const shots = [today(0), today(1), today(2, { rating: 6 }), today(3)];
    const inRange = (s: Shot) => (s.id === 's3' ? null : s.id !== 's1');
    expect(weeklySummary(shots, 0, inRange))
      .toMatchObject({ count: 4, measurable: 3, inTargetCount: 1, inTargetPct: 33, prevInTargetPct: null });
  });
  it('has no percentage when nothing can be judged', () => {
    expect(weeklySummary([today(0)])).toMatchObject({ count: 1, measurable: 0, inTargetPct: null });
  });
});
````

- [ ] **Step 2: Run them to see them fail**

```bash
npx vitest run adviceAudit summary importExport recurringProblems stats
```

Expected: FAIL. 14 tests fail. The other 12 describe behaviour that stays.

- [ ] **Step 3: Implement**

Change `src/services/adviceAudit.ts`:

````diff
diff --git a/src/services/adviceAudit.ts b/src/services/adviceAudit.ts
--- a/src/services/adviceAudit.ts
+++ b/src/services/adviceAudit.ts
@@ -130,6 +130,25 @@ export function auditAllAdvice(shots: Shot[], grinders: Grinder[]): AdviceOutcom
   return [...groups.values()].flatMap((g) => auditAdviceHistory(g, byId.get(g[0].grinderId)));
 }
 
+export interface AuditSummary {
+  followed: number; // שינויים שיושמו
+  improved: number; // מתוכם, כמה העלו את הדירוג
+  notFollowed: number;
+  kept: number; // "שמור על המתכון" שנשמר
+}
+
+// רק שינוי ממשי מעיד על איכות ההמלצות. "אל תשנה דבר" קל לקיים, ולכן נספר בנפרד
+export function summarizeAudit(outcomes: AdviceOutcome[]): AuditSummary {
+  const changes = outcomes.filter((o) => o.changeKind !== 'none');
+  const followed = changes.filter((o) => o.followed);
+  return {
+    followed: followed.length,
+    improved: followed.filter((o) => o.improved).length,
+    notFollowed: changes.length - followed.length,
+    kept: outcomes.filter((o) => o.changeKind === 'none' && o.followed).length,
+  };
+}
+
 // התוצאה עבור שוט בודד ביומן: מה קרה להמלצה שניתנה עליו
 export function adviceOutcomeForShot(shot: Shot, allShots: Shot[], grinder?: Grinder): AdviceOutcome | null {
   if (!shot.aiAdvice) return null;
````

Change `src/services/coffee/summary.ts`:

````diff
diff --git a/src/services/coffee/summary.ts b/src/services/coffee/summary.ts
--- a/src/services/coffee/summary.ts
+++ b/src/services/coffee/summary.ts
@@ -1,8 +1,10 @@
-import type { Bag, Grinder, Shot } from '../../domain/types';
+import type { Bag, Grinder, Shot, UserProfile } from '../../domain/types';
+import { computeAgingSlope, type AgingSlope } from '../aging';
 import { isAnalyzable } from '../shotFilter';
 import { newestFirst, prepSpread, type PrepSpread } from './consistency';
 import { sameNumbering } from './grinderResponse';
-import { comparableTime, isPressurized, measuredStop } from './measurements';
+import { comparableTime, isPressurized, measuredStop, shotMetrics } from './measurements';
+import { DEFAULT_TIME_MAX_SEC, DEFAULT_TIME_MIN_SEC } from './target';
 
 // סיכומים על הרבה שוטים, למסכי הנתונים. אותם מספרים שהמנוע עובד לפיהם
 
@@ -25,3 +27,51 @@ export function comparableSec(shot: Shot, refStop: number): number | null {
   const c = comparableTime(shot, refStop);
   return c.status === 'ok' || c.status === 'too-fast' ? c.sec : null;
 }
+
+// כמה שניות ביום הזמן נודד בשקית הזו, סביב הגיל הנוכחי. הזמנים מתוקנים
+// לאותה עצירה, ורק ממטחנה אחת ומספור אחד: אחרת הנדידה אינה של הפולים
+export function bagAgingSlope(
+  shots: Shot[], bag: Bag, grinders: Grinder[], refStop: number, age: number | null,
+): AgingSlope | null {
+  const last = shots.filter((s) => s.bagId === bag.id).sort(newestFirst)[0];
+  const grinder = grinders.find((g) => g.id === last?.grinderId);
+  if (!last || !grinder) return null;
+  const comparable = shots
+    .filter((s) => s.bagId === bag.id && s.grinderId === grinder.id
+      && sameNumbering(grinder, s.createdAt, last.createdAt))
+    .flatMap((s) => {
+      const sec = comparableSec(s, refStop);
+      return sec === null ? [] : [{ ...s, brewTimeSec: sec }];
+    });
+  return computeAgingSlope(comparable, [bag], age);
+}
+
+export interface TimeBand {
+  label: string;
+  test: (sec: number) => boolean;
+}
+
+const BAND_SEC = 5;
+
+// רצועות זמן סביב הטווח של המשתמש, מהמהיר לאיטי. האמצעית היא הטווח עצמו
+export function timeBands(user: UserProfile | undefined): TimeBand[] {
+  const min = user?.preferredTimeMinSec ?? DEFAULT_TIME_MIN_SEC;
+  const max = user?.preferredTimeMaxSec ?? DEFAULT_TIME_MAX_SEC;
+  const [low, high] = [min - BAND_SEC, max + BAND_SEC];
+  return [
+    { label: `מתחת ל-${low}`, test: (t) => t < low },
+    { label: `${low}–${min}`, test: (t) => t >= low && t < min },
+    { label: `${min}–${max}`, test: (t) => t >= min && t <= max },
+    { label: `${max}–${high}`, test: (t) => t > max && t <= high },
+    { label: `מעל ${high}`, test: (t) => t > high },
+  ];
+}
+
+// זרימה ממוצעת, וכמה שוטים לא נכנסו אליה כי העצירה לא נמדדה
+export function averageFlow(shots: Shot[]): { flow: number | null; missing: number } {
+  const flows = shots.map((s) => shotMetrics(s).flow).filter((f): f is number => f !== null);
+  return {
+    flow: flows.length ? flows.reduce((a, f) => a + f, 0) / flows.length : null,
+    missing: shots.length - flows.length,
+  };
+}
````

Change `src/services/importExport.ts`:

````diff
diff --git a/src/services/importExport.ts b/src/services/importExport.ts
--- a/src/services/importExport.ts
+++ b/src/services/importExport.ts
@@ -1,15 +1,18 @@
 import { db } from '../db/database';
-import { shotRatio, shotFlowRate, type Bean, type Shot } from '../domain/types';
+import { shotRatio, type Bean, type Shot } from '../domain/types';
+import { round2, shotMetrics } from './coffee/measurements';
 
 // ייצוא CSV / Excel / גיבוי JSON מלא + שחזור.
 
-const SHOT_HEADERS = [
+export const SHOT_HEADERS = [
   'תאריך', 'פולים', 'גרם נכנס', 'גרם בעצירה', 'גרם סופי (אחרי טפטוף)', 'יחס', 'זמן (שניות)', 'זרימה (גרם/שניה)',
-  'טחינה', 'טמפרטורה', 'סלסלה', 'פורטפילטר', 'טעמים', 'Body', 'Crema', 'Aftertaste',
+  'טחינה', 'טמפרטורה', 'סלסלה', 'פורטפילטר', 'טעמים', 'עוצמה', 'איך נראתה הזרימה', 'Body', 'Crema', 'Aftertaste',
   'דירוג', 'הערות',
 ];
 
-function shotRows(shots: Shot[], beans: Map<string, Bean>): (string | number)[][] {
+export function shotRows(shots: Shot[], beans: Map<string, Bean>): (string | number)[][] {
+  // בלי עצירה מדודה הזרימה נשארת ריקה
+  const flow = (s: Shot) => shotMetrics(s).flow;
   return shots.map((s) => [
     new Date(s.createdAt).toLocaleString('he-IL'),
     beans.get(s.beanId)?.name ?? '',
@@ -18,12 +21,14 @@ function shotRows(shots: Shot[], beans: Map<string, Bean>): (string | number)[][
     s.yieldGrams,
     Number(shotRatio(s).toFixed(2)),
     s.brewTimeSec,
-    Number(shotFlowRate(s).toFixed(2)),
+    flow(s) === null ? '' : round2(flow(s)!),
     s.grindSetting,
     s.machineTemp,
     s.basketType,
     s.portafilterType,
     [...s.tasteTags, s.tasteOther].filter(Boolean).join(', '),
+    s.strength ?? '',
+    s.flowSeen ?? '',
     s.body ?? '',
     s.crema ?? '',
     s.aftertaste ?? '',
````

Change `src/services/learning.ts`:

````diff
diff --git a/src/services/learning.ts b/src/services/learning.ts
--- a/src/services/learning.ts
+++ b/src/services/learning.ts
@@ -1,4 +1,6 @@
-import { shotRatio, shotFlowRate, type Shot, type TasteTag, type RoastLevel } from '../domain/types';
+import { shotRatio, type Shot, type TasteTag, type RoastLevel } from '../domain/types';
+import { comparableSec } from './coffee/summary';
+import { DEFAULT_STOP_GRAMS } from './coffee/target';
 import { analyzable } from './shotFilter';
 
 // מנוע הלמידה האישית: מחלץ מההיסטוריה את הפרמטרים שמניבים
@@ -13,7 +15,7 @@ export interface PersonalInsights {
     dose: number | null;
     yield: number | null;
     ratio: number | null;
-    brewTime: number | null;
+    brewTime: number | null; // מתוקן לנקודת הייחוס
   };
   favoriteBeanIds: { beanId: string; avgRating: number; count: number }[];
   roastPreference: { roastLevel: RoastLevel; avgRating: number; count: number }[];
@@ -39,6 +41,7 @@ function weightedAvg(shots: Shot[], pick: (s: Shot) => number): number | null {
 export function computeInsights(
   rawShots: Shot[],
   beanRoastLevels: Map<string, RoastLevel>,
+  refStop = DEFAULT_STOP_GRAMS,
 ): PersonalInsights {
   // הלמידה מושכת ממוצע משוקלל מהשוטים — רשומה פסולה מזיזה אותו
   const shots = analyzable(rawShots);
@@ -104,7 +107,7 @@ export function computeInsights(
       dose: weightedAvg(shots, (s) => s.doseGrams),
       yield: weightedAvg(shots, (s) => s.yieldGrams),
       ratio: weightedAvg(shots, (s) => shotRatio(s)),
-      brewTime: weightedAvg(shots, (s) => s.brewTimeSec),
+      brewTime: weightedAvg(shots, (s) => comparableSec(s, refStop) ?? 0),
     },
     favoriteBeanIds,
     roastPreference,
@@ -120,4 +123,3 @@ export function learningConfidence(relevantShots: number): 'rules' | 'low' | 'me
   return 'high';
 }
 
-export { shotRatio, shotFlowRate };
````

Change `src/services/recurringProblems.ts`:

````diff
diff --git a/src/services/recurringProblems.ts b/src/services/recurringProblems.ts
--- a/src/services/recurringProblems.ts
+++ b/src/services/recurringProblems.ts
@@ -1,4 +1,7 @@
-import type { Bag, Bean, RoastLevel, Shot, TasteTag } from '../domain/types';
+import type { Bag, Bean, Grinder, RoastLevel, Shot, TasteTag } from '../domain/types';
+import { STOP_TOLERANCE } from './coffee/consistency';
+import { sameNumbering } from './coffee/grinderResponse';
+import { measuredStop } from './coffee/measurements';
 import { analyzable } from './shotFilter';
 
 // ============================================================
@@ -11,32 +14,32 @@ import { analyzable } from './shotFilter';
 // "מה עבד" נמדד מהפרמטרים בפועל ולא מההמלצה השמורה, כדי שגם שוטים
 // ישנים (לפני שהמוח נוסף) ייכנסו לניתוח.
 
-export type ProblemKind = 'sour' | 'bitter' | 'dry' | 'watery' | 'channeling';
+export type ProblemKind = 'sour' | 'bitter' | 'dry' | 'watery' | 'strong' | 'channeling';
 
 const PROBLEM_LABELS: Record<ProblemKind, string> = {
   sour: 'חמיצות',
   bitter: 'מרירות',
   dry: 'יובש / עפיצות',
-  watery: 'טעם מימי',
+  watery: 'טעם דליל',
+  strong: 'טעם חזק מדי',
   channeling: 'תיעול (חמוץ ומר יחד)',
 };
 
 // סוג השינוי שבוצע בין שוט לשוט — נגזר מהפרמטרים עצמם
-export type FixKind = 'grind' | 'yield' | 'dose' | 'temp' | 'multi' | 'none';
+export type FixKind = 'grind' | 'stop' | 'dose' | 'temp' | 'multi' | 'none';
 
 const FIX_LABELS: Record<FixKind, string> = {
   grind: 'שינוי דרגת טחינה',
-  yield: 'שינוי Yield',
+  stop: 'שינוי משקל העצירה',
   dose: 'שינוי מנה (Dose)',
   temp: 'שינוי טמפרטורה',
   multi: 'כמה שינויים יחד',
   none: 'חזרה על אותם פרמטרים',
 };
 
-// ספי זיהוי שינוי — זהים לאלה שבמוח (aiEngine/adviceAudit) כדי שלא
-// ייווצרו שתי הגדרות שונות ל"מה נחשב שינוי".
+// ספי זיהוי שינוי
 const GRIND_EPS = 0.01;
-const YIELD_EPS = 1.5;
+const FINAL_EPS = 1.5; // רק בשוטים ישנים שהעצירה שלהם לא נמדדה
 const DOSE_EPS = 0.4;
 
 export interface ProblemContext {
@@ -87,14 +90,21 @@ function hasProblem(s: Shot, kind: ProblemKind): boolean {
   if (kind === 'channeling') return tags.has('sour') && tags.has('bitter');
   // חמוץ+מר יחד מסווג כתיעול ולא כחמיצות/מרירות נפרדות — כמו במוח
   if (tags.has('sour') && tags.has('bitter')) return false;
-  return tags.has(kind as TasteTag);
+  // העוצמה נרשמת היום בשאלה נפרדת. "מימי" הוא התגית הישנה שלה
+  if (kind === 'strong') return s.strength === 'strong';
+  if (kind === 'watery') return s.strength ? s.strength === 'thin' : tags.has('watery');
+  return tags.has(kind);
 }
 
 // מה שונה בין שני שוטים עוקבים
 export function detectFix(prev: Shot, next: Shot): FixKind {
   const changed: FixKind[] = [];
   if (Math.abs(next.grindSetting - prev.grindSetting) > GRIND_EPS) changed.push('grind');
-  if (Math.abs(next.yieldGrams - prev.yieldGrams) >= YIELD_EPS) changed.push('yield');
+  const [from, to] = [measuredStop(prev), measuredStop(next)];
+  const stopChanged = from !== null && to !== null
+    ? Math.abs(to - from) > STOP_TOLERANCE
+    : Math.abs(next.yieldGrams - prev.yieldGrams) >= FINAL_EPS;
+  if (stopChanged) changed.push('stop');
   if (Math.abs(next.doseGrams - prev.doseGrams) >= DOSE_EPS) changed.push('dose');
   if (next.machineTemp !== prev.machineTemp) changed.push('temp');
   if (changed.length === 0) return 'none';
@@ -111,12 +121,14 @@ export function analyzeRecurringProblems(params: {
   shots: Shot[];
   beans: Bean[];
   bags: Bag[];
+  grinders: Grinder[];
 }): RecurringProblem[] {
   const rated = analyzable(params.shots).filter((s) => s.rating > 0);
   if (rated.length < MIN_SHOTS) return [];
 
   const beanMap = new Map(params.beans.map((b) => [b.id, b]));
   const bagMap = new Map(params.bags.map((b) => [b.id, b]));
+  const grinderMap = new Map(params.grinders.map((g) => [g.id, g]));
 
   const roastAgeAt = (s: Shot): number | null => {
     const roastDate = bagMap.get(s.bagId)?.roastDate;
@@ -130,7 +142,9 @@ export function analyzeRecurringProblems(params: {
   // רצפים לפי פולים+מטחנה, מהישן לחדש — כדי למצוא "השוט הבא" האמיתי
   const chains = new Map<string, Shot[]>();
   for (const s of rated) {
-    const k = `${s.beanId}|${s.grinderId}`;
+    const grinder = grinderMap.get(s.grinderId);
+    // החלפת המספור בחוגה פותחת רצף חדש: הקפיצה במספר היא לא שינוי טחינה
+    const k = `${s.beanId}|${s.grinderId}|${!grinder || sameNumbering(grinder, s.createdAt)}`;
     if (!chains.has(k)) chains.set(k, []);
     chains.get(k)!.push(s);
   }
@@ -152,7 +166,7 @@ export function analyzeRecurringProblems(params: {
     bumpBase(roastAgeBucket(roastAgeAt(s)));
   }
 
-  const kinds: ProblemKind[] = ['sour', 'bitter', 'dry', 'watery', 'channeling'];
+  const kinds: ProblemKind[] = ['sour', 'bitter', 'dry', 'watery', 'strong', 'channeling'];
   const out: RecurringProblem[] = [];
 
   for (const kind of kinds) {
````

Change `src/services/stats.ts`:

````diff
diff --git a/src/services/stats.ts b/src/services/stats.ts
--- a/src/services/stats.ts
+++ b/src/services/stats.ts
@@ -1,6 +1,6 @@
 import { shotRatio, type Bag, type Bean, type Shot } from '../domain/types';
 import { analyzable } from './shotFilter';
-import { DEFAULT_TARGET_WINDOW, type TargetWindow, type WindowResolver } from './targetWindow';
+import type { InRange } from './coffee/context';
 
 // שירות סטטיסטיקה: חישובי Dashboard, צריכת פולים ועלות לשוט.
 //
@@ -92,26 +92,11 @@ export interface Trend {
   previousAvg: number;
 }
 
-// ===== חלון היעד ("הדופק שלך") =====
-// שוט "בחלון היעד" = גם זמן החליטה בחלון של הפולים האלה, וגם דירוג מצוין.
-// זהו המדד ל"עקביות אמיתית" — לא רק שוט טוב במקרה, אלא שוט מכוון שהצליח.
-//
-// חלון הזמן אינו קבוע גלובלי: הוא נגזר מרמת הקלייה ומגיל הקלייה של השוט
-// (services/targetWindow.ts). קודם היה כאן 22–32 קבוע, וזה העניש שוטים
-// בקליות בהירות — שם היעד שהאפליקציה עצמה נותנת הוא 28–36 שניות.
-//
-// מי שקורא: מסך הסיכום מזרים לכאן את makePersonalWindowResolver — החלון
-// המכויל מהשוטים שקדמו לכל שוט. החלון המקצועי לפי הקלייה נשאר הגיבוי
-// כשאין מספיק היסטוריה.
-export const TARGET_RATING = 8;
+// ===== בטווח היעד ("הדופק שלך") =====
+// שוט "בטווח היעד" = גם הזרימה בטווח שהמנוע שופט לפיו, וגם דירוג מצוין.
+// לא רק שוט טוב במקרה, אלא שוט מכוון שהצליח. הטווח מגיע מ-makeInRange.
 
-export function isInTarget(s: Shot, window: TargetWindow): boolean {
-  return (
-    s.brewTimeSec >= window.min &&
-    s.brewTimeSec <= window.max &&
-    s.rating >= TARGET_RATING
-  );
-}
+export const TARGET_RATING = 8;
 
 // ===== סיכום שבועי =====
 // שבוע ישראלי: ראשון–שבת, בזמן מקומי.
@@ -134,19 +119,18 @@ export interface WeeklySummary {
   daysWithCoffee: number;
   prevCount: number;
   prevAvg: number | null;
-  // הדופק שלך: אחוז השוטים בחלון היעד (זמן בחלון של אותם פולים + דירוג 8+)
+  // הדופק שלך: אחוז השוטים בטווח היעד (זמן בטווח + דירוג 8+), מתוך measurable
+  measurable: number; // שוטים שאפשר לשפוט את הזמן שלהם
   inTargetCount: number;
   inTargetPct: number | null;
   prevInTargetPct: number | null;
 }
 
 // offset=0 → השבוע הנוכחי, 1 → שעבר, וכן הלאה
-// resolveWindow: חלון היעד לכל שוט (makeWindowResolver מ-targetWindow.ts).
-// בלעדיו נופלים לחלון ברירת מחדל — המדד עדיין עובד, פחות מדויק.
 export function weeklySummary(
   rawShots: Shot[],
   offset = 0,
-  resolveWindow: WindowResolver = () => DEFAULT_TARGET_WINDOW,
+  inRange: InRange = () => null,
 ): WeeklySummary {
   const shots = analyzable(rawShots);
   const start = weekStart(new Date());
@@ -156,12 +140,12 @@ export function weeklySummary(
   const prevStart = new Date(start);
   prevStart.setDate(prevStart.getDate() - 7);
 
-  const inRange = (s: Shot, a: Date, b: Date) => {
+  const within = (s: Shot, a: Date, b: Date) => {
     const t = new Date(s.createdAt);
     return t >= a && t < b;
   };
-  const wk = shots.filter((s) => inRange(s, start, end));
-  const prev = shots.filter((s) => inRange(s, prevStart, start));
+  const wk = shots.filter((s) => within(s, start, end));
+  const prev = shots.filter((s) => within(s, prevStart, start));
 
   const days = Array(7).fill(0) as number[];
   const sums = Array(7).fill(0) as number[];
@@ -173,7 +157,16 @@ export function weeklySummary(
   }
   const rated = wk.filter((s) => s.rating > 0);
   const prevRated = prev.filter((s) => s.rating > 0);
-  const inTargetCount = wk.filter((s) => isInTarget(s, resolveWindow(s))).length;
+  // שוט בלי עצירה מדודה לא נספר לא כהצלחה ולא ככישלון
+  const pulse = (list: Shot[]) => {
+    const measurable = list.filter((s) => inRange(s) !== null);
+    const hits = measurable.filter((s) => inRange(s) && s.rating >= TARGET_RATING).length;
+    return {
+      measurable: measurable.length, hits,
+      pct: measurable.length ? Math.round((hits / measurable.length) * 100) : null,
+    };
+  };
+  const now = pulse(wk);
   return {
     start,
     end,
@@ -185,11 +178,10 @@ export function weeklySummary(
     daysWithCoffee: days.filter(Boolean).length,
     prevCount: prev.length,
     prevAvg: prevRated.length ? prevRated.reduce((a, s) => a + s.rating, 0) / prevRated.length : null,
-    inTargetCount,
-    inTargetPct: wk.length ? Math.round((inTargetCount / wk.length) * 100) : null,
-    prevInTargetPct: prev.length
-      ? Math.round((prev.filter((s) => isInTarget(s, resolveWindow(s))).length / prev.length) * 100)
-      : null,
+    measurable: now.measurable,
+    inTargetCount: now.hits,
+    inTargetPct: now.pct,
+    prevInTargetPct: pulse(prev).pct,
   };
 }
 
````

Change `src/ui/AnalyticsScreen.tsx`:

````diff
diff --git a/src/ui/AnalyticsScreen.tsx b/src/ui/AnalyticsScreen.tsx
--- a/src/ui/AnalyticsScreen.tsx
+++ b/src/ui/AnalyticsScreen.tsx
@@ -2,13 +2,17 @@ import { useState } from 'react';
 import { useLiveQuery } from 'dexie-react-hooks';
 import { db } from '../db/database';
 import {
-  shotRatio, shotFlowRate,
-  type Bag, type Bean, type DialInSession, type Grinder, type Shot,
+  shotRatio,
+  type Bag, type Bean, type DialInSession, type Grinder, type Shot, type UserProfile,
 } from '../domain/types';
 import { BarChart, LineChart, ScatterChart, Histogram, type Point, type ScatterPoint } from './charts';
 import { CountUp, Field, StatTile, EmptyState, ScreenSkeleton } from './components';
 import { computeWinningWindow, shotAgeRatings } from '../services/freshness';
-import { auditAllAdvice } from '../services/adviceAudit';
+import { auditAllAdvice, summarizeAudit } from '../services/adviceAudit';
+import { ENGINE_VERSION } from '../services/coffee/decide';
+import { sameNumbering } from '../services/coffee/grinderResponse';
+import { averageFlow, comparableSec, latestPrepSpread, timeBands } from '../services/coffee/summary';
+import { DEFAULT_STOP_GRAMS, DEFAULT_TIME_MAX_SEC, DEFAULT_TIME_MIN_SEC } from '../services/coffee/target';
 import { analyzeRecurringProblems } from '../services/recurringProblems';
 import { analyzable } from '../services/shotFilter';
 import { formatDateTime, shotWeights } from './labels';
@@ -52,49 +56,28 @@ function mean(xs: number[]): number {
   return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
 }
 
-function stddev(xs: number[]): number {
-  if (xs.length < 2) return 0;
-  const m = mean(xs);
-  return Math.sqrt(mean(xs.map((x) => (x - m) ** 2)));
-}
-
-// ציון עקביות 0–100: כמה צמודים השוטים זה לזה בזמן חליטה וביחס.
-// CV (סטיית תקן יחסית) של 5% ≈ ציון 85, של 20% ≈ ציון 40.
-function consistencyScore(shots: Shot[]): number | null {
-  const valid = shots.filter((s) => s.brewTimeSec > 0 && s.doseGrams > 0);
-  if (valid.length < 4) return null;
-  const times = valid.map((s) => s.brewTimeSec);
-  const ratios = valid.map((s) => shotRatio(s));
-  const cvTime = stddev(times) / mean(times);
-  const cvRatio = stddev(ratios) / mean(ratios);
-  const score = 100 - ((cvTime + cvRatio) / 2) * 300;
-  return Math.max(0, Math.min(100, Math.round(score)));
-}
-
 interface Insight {
   icon: string;
   text: string;
 }
 
 // ===== מפת חום: טחינה × זמן — "האזור החם" שלך =====
-const TIME_BUCKETS = [
-  { label: '<22', test: (t: number) => t < 22 },
-  { label: '22–25', test: (t: number) => t >= 22 && t < 25 },
-  { label: '25–28', test: (t: number) => t >= 25 && t < 28 },
-  { label: '28–32', test: (t: number) => t >= 28 && t <= 32 },
-  { label: '32+', test: (t: number) => t > 32 },
-];
-
-function GrindTimeHeatmap({ shots }: { shots: Shot[] }) {
-  const withGrind = shots.filter((s) => s.grindSetting > 0 && s.brewTimeSec > 0);
+// shots: ממטחנה אחת ומספור אחד. הזמן מתוקן לנקודת הייחוס של המשתמש
+function GrindTimeHeatmap({ shots, user }: { shots: Shot[]; user: UserProfile | undefined }) {
+  const refStop = user?.preferredStopGrams ?? DEFAULT_STOP_GRAMS;
+  const bands = timeBands(user);
+  const withGrind = shots.flatMap((s) => {
+    const sec = comparableSec(s, refStop);
+    return s.grindSetting > 0 && sec !== null ? [{ grindSetting: s.grindSetting, rating: s.rating, sec }] : [];
+  });
   if (withGrind.length < 4) return null;
 
   const grindValues = [...new Set(withGrind.map((s) => s.grindSetting))].sort((a, b) => b - a);
   if (grindValues.length < 2) return null;
 
   const cells = grindValues.map((g) =>
-    TIME_BUCKETS.map((b) => {
-      const inCell = withGrind.filter((s) => s.grindSetting === g && b.test(s.brewTimeSec));
+    bands.map((b) => {
+      const inCell = withGrind.filter((s) => s.grindSetting === g && b.test(s.sec));
       return inCell.length
         ? { avg: mean(inCell.map((s) => s.rating)), count: inCell.length }
         : null;
@@ -105,14 +88,14 @@ function GrindTimeHeatmap({ shots }: { shots: Shot[] }) {
     <div className="card">
       <h2><FlameIcon size={20} /> מפת חום: טחינה × זמן</h2>
       <p className="muted small" style={{ marginTop: 0 }}>
-        כל תא = דירוג ממוצע. כהה יותר = טעים יותר. חפש את "האזור החם" שלך.
+        כל תא = דירוג ממוצע. כהה יותר = טעים יותר. הזמן בשניות, מתוקן לעצירה ב-{refStop} גרם.
       </p>
       <div style={{ overflowX: 'auto' }}>
         <table className="data" style={{ minWidth: 320 }}>
           <thead>
             <tr>
               <th>טחינה \ זמן</th>
-              {TIME_BUCKETS.map((b) => <th key={b.label} style={{ textAlign: 'center' }}>{b.label}s</th>)}
+              {bands.map((b) => <th key={b.label} style={{ textAlign: 'center' }}>{b.label}</th>)}
             </tr>
           </thead>
           <tbody>
@@ -433,29 +416,25 @@ function CoffeeWrapped({ shots, beans, onBack }: { shots: Shot[]; beans: Bean[];
   );
 }
 
-function buildInsights(shots: Shot[]): Insight[] {
+function buildInsights(shots: Shot[], user: UserProfile | undefined): Insight[] {
   const insights: Insight[] = [];
-  const rated = shots.filter((s) => s.brewTimeSec > 0);
-
-  // הטווח המנצח של זמן חליטה
-  const timeBuckets: { label: string; test: (t: number) => boolean }[] = [
-    { label: 'מתחת ל-22 שניות', test: (t) => t < 22 },
-    { label: '22–25 שניות', test: (t) => t >= 22 && t < 25 },
-    { label: '25–28 שניות', test: (t) => t >= 25 && t < 28 },
-    { label: '28–32 שניות', test: (t) => t >= 28 && t <= 32 },
-    { label: 'מעל 32 שניות', test: (t) => t > 32 },
-  ];
-  const timeStats = timeBuckets
+  const refStop = user?.preferredStopGrams ?? DEFAULT_STOP_GRAMS;
+
+  // הזמן שמקבל את הדירוג הגבוה, אחרי תיקון לאותה עצירה
+  const timeStats = timeBands(user)
     .map((b) => {
-      const inBucket = rated.filter((s) => b.test(s.brewTimeSec));
-      return { label: b.label, count: inBucket.length, avg: mean(inBucket.map((s) => s.rating)) };
+      const inBand = shots.filter((s) => {
+        const sec = comparableSec(s, refStop);
+        return sec !== null && b.test(sec);
+      });
+      return { label: b.label, count: inBand.length, avg: mean(inBand.map((s) => s.rating)) };
     })
     .filter((b) => b.count >= 3)
     .sort((a, b) => b.avg - a.avg);
   if (timeStats.length >= 2) {
     insights.push({
       icon: '⏱️',
-      text: `הטווח המנצח שלך: שוטים של ${timeStats[0].label} מקבלים דירוג ממוצע ${timeStats[0].avg.toFixed(1)} (${timeStats[0].count} שוטים). זה הטווח לכוון אליו.`,
+      text: `הזמן המנצח שלך: שוטים של ${timeStats[0].label} שניות (מתוקן ל-${refStop} גרם) מקבלים דירוג ממוצע ${timeStats[0].avg.toFixed(1)} (${timeStats[0].count} שוטים).`,
     });
   }
 
@@ -507,21 +486,6 @@ function buildInsights(shots: Shot[]): Insight[] {
     });
   }
 
-  // עקביות: 10 אחרונים מול 10 קודמים
-  const newest = [...shots].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
-  if (newest.length >= 14) {
-    const recent = consistencyScore(newest.slice(0, 10));
-    const previous = consistencyScore(newest.slice(10, 20));
-    if (recent !== null && previous !== null && Math.abs(recent - previous) >= 5) {
-      insights.push({
-        icon: recent > previous ? '📈' : '📉',
-        text: recent > previous
-          ? `העקביות שלך משתפרת: ציון ${recent} ב-10 השוטים האחרונים לעומת ${previous} בעשרה שלפניהם.`
-          : `העקביות ירדה מ-${previous} ל-${recent}. בדוק אם משהו השתנה — פולים מתיישנים? טחינה לא אחידה?`,
-      });
-    }
-  }
-
   return insights;
 }
 
@@ -572,8 +536,10 @@ function FreshnessCurve({ shots, bags, allTime = false }: {
 // ===== הבעיה החוזרת שלך =====
 // המוח מנתח שוט מול שוט; הכרטיס הזה מסתכל על כל ההיסטוריה ואומר מה
 // חוזר, באיזה הקשר, ומה מבין התיקונים באמת פתר את זה אצלך בפועל.
-function RecurringProblemsCard({ shots, beans, bags }: { shots: Shot[]; beans: Bean[]; bags: Bag[] }) {
-  const problems = analyzeRecurringProblems({ shots, beans, bags });
+function RecurringProblemsCard({ shots, beans, bags, grinders }: {
+  shots: Shot[]; beans: Bean[]; bags: Bag[]; grinders: Grinder[];
+}) {
+  const problems = analyzeRecurringProblems({ shots, beans, bags, grinders });
   if (problems.length === 0) return null;
 
   const [top, ...rest] = problems;
@@ -665,63 +631,41 @@ function RecurringProblemsCard({ shots, beans, bags }: { shots: Shot[]; beans: B
   );
 }
 
-// ===== מדד אמינות המוח: כמה מההמלצות שיושמו באמת עבדו =====
-// shots כבר מסונן לפולים שנבחרו. auditAllAdvice מקבץ בלאו הכי לפי
-// פולים+מטחנה, ולכן הסינון לא שובר זוגות שוט-והשוט-שאחריו.
+// ===== אמינות ההמלצות: כמה מהשינויים שיושמו שיפרו =====
+// shots כבר מסונן לפולים שנבחרו. המנוע הקודם נספר בנפרד: התוצאות שלו לא
+// מעידות על ההמלצות של היום.
+const MIN_FOLLOWED = 5; // מתחת לזה אחוז הוא רעש, לא רקורד
+
 function AdviceReliabilityCard({ shots, grinders, scopeName = null }: {
   shots: Shot[]; grinders: Grinder[]; scopeName?: string | null;
 }) {
-  // grinders נדרש כדי לפסול המלצות שחושבו מול סקאלת מטחנה שהשתנתה מאז
   const outcomes = auditAllAdvice(shots, grinders);
-  // הפרדה קריטית: "אל תשנה דבר" מול שינוי פרמטר ממשי.
-  // עד אוגוסט 2026 שתיהן נספרו יחד, ובנתונים אמיתיים 17 מתוך 23 ההמלצות
-  // שיושמו היו "אל תשנה" — קלות לקיים, ו"הצלחה" בהן היא רק שהדירוג לא
-  // ירד. המדד היה מנופח ורובו מדד כלום. רק שינויים ממשיים מעידים על
-  // איכות ההמלצות, ולכן רק הם נספרים.
-  const realChanges = outcomes.filter((o) => o.changeKind !== 'none');
-  const keeps = outcomes.filter((o) => o.changeKind === 'none' && o.followed);
-  const followed = realChanges.filter((o) => o.followed);
-  const notFollowed = realChanges.length - followed.length;
-  if (followed.length < 5) {
-    // מתחת לזה אחוז הוא רעש, לא רקורד
-    if (!scopeName) return null;
-    return (
-      <div className="card">
-        <h2><BrainIcon size={20} /> מדד אמינות המוח — {scopeName}</h2>
-        <p className="muted small">
-          יישמת עד כה {followed.length} שינויי פרמטר בפולים האלה — מעט מדי לרקורד.
-          בחר "כל הפולים יחד" כדי לראות את המדד על כל ההיסטוריה.
-        </p>
-      </div>
-    );
-  }
-
-  const succeeded = followed.filter((o) => o.improved).length;
-  const pct = Math.round((succeeded / followed.length) * 100);
-  const thin = followed.length < 10;
+  if (outcomes.length === 0) return null;
+  const now = summarizeAudit(outcomes.filter((o) => o.engineVersion === ENGINE_VERSION));
+  const old = summarizeAudit(outcomes.filter((o) => o.engineVersion !== ENGINE_VERSION));
 
   return (
     <div className="card">
-      <h2><BrainIcon size={20} /> מדד אמינות המוח{scopeName ? ` — ${scopeName}` : ''}</h2>
-      <div className="stat-grid">
-        <StatTile value={<CountUp value={followed.length} />} label="שינויים שיישמת" />
-        <StatTile value={<CountUp value={succeeded} />} label="מהם שיפרו" />
-        <StatTile value={<CountUp value={pct} suffix="%" />} label="אחוז הצלחה" />
-      </div>
+      <h2><BrainIcon size={20} /> אמינות ההמלצות{scopeName ? ` — ${scopeName}` : ''}</h2>
+      {now.followed >= MIN_FOLLOWED ? (
+        <div className="stat-grid">
+          <StatTile value={<CountUp value={now.followed} />} label="שינויים שיישמת" />
+          <StatTile value={<CountUp value={now.improved} />} label="מהם שיפרו" />
+          <StatTile value={<CountUp value={Math.round((now.improved / now.followed) * 100)} suffix="%" />} label="אחוז הצלחה" />
+        </div>
+      ) : (
+        <p className="small" style={{ margin: '2px 0' }}>
+          במנוע הנוכחי יישמת עד כה {now.followed} שינויים. האחוז יופיע אחרי {MIN_FOLLOWED}.
+        </p>
+      )}
       <p className="muted small" style={{ marginTop: 10 }}>
-        המוח בודק את עצמו על <b>שינויי פרמטר בלבד</b> — טחינה, Yield, מנה או טמפרטורה.
-        המלצות "אל תשנה דבר" אינן נספרות: קל לקיים אותן, והן לא מעידות על איכות ההמלצות.
-        {keeps.length > 0 && ` (${keeps.length} פעמים המוח אמר לשמור על המתכון ושמרת.)`}
-        {notFollowed > 0 && ` ${notFollowed} שינויים שהומלצו לא יושמו.`}
+        נספרים רק שינויים ממשיים: טחינה, טמפרטורה, עצירה או חזרה להגדרות קודמות.
+        {now.kept > 0 && ` ${now.kept} פעמים ההמלצה הייתה לשמור על המתכון ושמרת.`}
+        {now.notFollowed > 0 && ` ${now.notFollowed} שינויים שהומלצו לא יושמו.`}
       </p>
-      {thin ? (
-        <p className="muted small" style={{ marginTop: 6 }}>
-          המדגם עדיין קטן ({followed.length} שינויים) — האחוז יתייצב עם עוד שוטים.
-        </p>
-      ) : (
+      {old.followed > 0 && (
         <p className="muted small" style={{ marginTop: 6 }}>
-          {pct >= 70 && 'רקורד חזק — ההמלצות עובדות בשבילך.'}
-          {pct < 50 && 'רקורד חלש מהרצוי — ייתכן שהטעמים לא תמיד מתויגים מדויק, או שהפאק לא אחיד (תיעול מטשטש כל כיול).'}
+          המנוע הקודם, לא נספר כאן: {old.improved} מתוך {old.followed} שינויים שיישמת שיפרו.
         </p>
       )}
     </div>
@@ -802,12 +746,19 @@ export function AnalyticsScreen() {
   const avgRatio = mean(valid.map((s) => shotRatio(s)));
   const avgDose = mean(valid.map((s) => s.doseGrams));
   const avgYield = mean(valid.map((s) => s.yieldGrams));
-  const avgFlow = mean(valid.filter((s) => s.brewTimeSec > 0).map((s) => shotFlowRate(s)));
+  const { flow: avgFlow, missing: noFlow } = averageFlow(valid);
 
   // סדרות
   const ratingPoints: Point[] = last30.map((s) => ({ label: dateLabel(s), value: s.rating }));
   const ratingMA = movingAvg(last30.map((s) => s.rating), 5);
-  const timePoints: Point[] = last30.filter((s) => s.brewTimeSec > 0).map((s) => ({ label: dateLabel(s), value: s.brewTimeSec }));
+  // הזמנים מתוקנים לאותה עצירה, אחרת הרצועה של הטווח לא אומרת עליהם כלום
+  const refStop = user?.preferredStopGrams ?? DEFAULT_STOP_GRAMS;
+  const timeMin = user?.preferredTimeMinSec ?? DEFAULT_TIME_MIN_SEC;
+  const timeMax = user?.preferredTimeMaxSec ?? DEFAULT_TIME_MAX_SEC;
+  const timePoints: Point[] = last30.flatMap((s) => {
+    const sec = comparableSec(s, refStop);
+    return sec === null ? [] : [{ label: dateLabel(s), value: Math.round(sec * 10) / 10 }];
+  });
   const ratioPoints: Point[] = last30
     .filter((s) => shotRatio(s) > 0)
     .map((s) => ({ label: dateLabel(s), value: Math.round(shotRatio(s) * 100) / 100 }));
@@ -823,11 +774,22 @@ export function AnalyticsScreen() {
   const grindPoints: Point[] = grindShots.map((s) => ({ label: dateLabel(s), value: s.grindSetting }));
   // קווי הפרדה בכל החלפת פולים — כשמציגים הכול, הקפיצה היא פולים חדשים
   const grindMarkers = grindShots
-    .map((s, i) => (i > 0 && s.beanId !== grindShots[i - 1].beanId
-      ? { index: i, label: beanName(s.beanId) }
-      : null))
+    .map((s, i) => {
+      const before = grindShots[i - 1];
+      if (!before) return null;
+      if (s.beanId !== before.beanId) return { index: i, label: beanName(s.beanId) };
+      return topGrinder && !sameNumbering(topGrinder, before.createdAt, s.createdAt)
+        ? { index: i, label: 'מספור חדש' } : null;
+    })
     .filter((m): m is { index: number; label: string } => m !== null);
 
+  // מפת החום משווה מספרי טחינה, ולכן רק מטחנה אחת ומספור אחד
+  const newestGrind = grindShots[grindShots.length - 1];
+  const heatShots = topGrinder && newestGrind
+    ? valid.filter((s) => s.grinderId === topGrinderId
+      && sameNumbering(topGrinder, s.createdAt, newestGrind.createdAt))
+    : [];
+
   // פיזור Dose-Yield
   const scatterPoints = valid.slice(-60).map((s) => ({
     x: s.doseGrams,
@@ -849,14 +811,9 @@ export function AnalyticsScreen() {
     value: scoped.filter((s) => s.rating === i + 1).length,
   }));
 
-  // עקביות — מסוננת כמו כל השאר: השוואת "10 אחרונים מול 10 קודמים" שמערבבת
-  // שתי שקיות מודדת גם את החלפת הפולים, לא רק את היד. scoped כבר ממוין
-  // ישן→חדש ומסונן לשוטים ברי-ניתוח.
-  const newest = [...scoped].reverse();
-  const consistency = consistencyScore(newest.slice(0, 10));
-  const prevConsistency = newest.length >= 14 ? consistencyScore(newest.slice(10, 20)) : null;
+  const spread = latestPrepSpread(scoped, bags, grinders);
 
-  const insights = buildInsights(scoped);
+  const insights = buildInsights(scoped, user);
   const show = (c: AnalyticsCat) => cat === 'all' || cat === c;
 
   return (
@@ -933,34 +890,38 @@ export function AnalyticsScreen() {
             <StatTile value={<CountUp value={avgRatio} decimals={1} prefix="1:" />} label="יחס ממוצע" />
             <StatTile value={<CountUp value={avgDose} decimals={1} suffix="g" />} label="מנה ממוצעת" />
             <StatTile value={<CountUp value={avgYield} decimals={1} suffix="g" />} label="יוצא בכוס (Yield)" />
-            <StatTile value={<CountUp value={avgFlow} decimals={1} />} label="זרימה (גרם/שנ')" />
+            <StatTile value={avgFlow === null ? '—' : <CountUp value={avgFlow} decimals={2} />} label="זרימה (גרם/שנ')" />
           </div>
+          {noFlow > 0 && (
+            <p className="muted small" style={{ marginTop: 8 }}>
+              {noFlow} שוטים לא נכללו בזרימה, כי משקל העצירה שלהם לא נמדד.
+            </p>
+          )}
         </div>
       )}
 
       {/* עקביות */}
-      {show('consistency') && consistency === null && (
-        <div className="card">
-          <h2><TargetIcon size={20} /> מדד העקביות שלי{scopeId ? ` — ${beanName(scopeId)}` : ''}</h2>
-          <p className="muted small">
-            צריך לפחות 4 שוטים עם זמן חליטה ומנה בפולים האלה כדי לחשב ציון עקביות.
-            כרגע יש {newest.length}.
-          </p>
-        </div>
-      )}
-      {show('consistency') && consistency !== null && (
+      {show('consistency') && (
         <div className="card">
-          <h2><TargetIcon size={20} /> מדד העקביות שלי{scopeId ? ` — ${beanName(scopeId)}` : ''}</h2>
-          <div className="stat-grid">
-            <StatTile value={<CountUp value={consistency} />} label="ציון עקביות (10 אחרונים)" />
-            {prevConsistency !== null && <StatTile value={<CountUp value={prevConsistency} />} label="10 הקודמים" />}
-          </div>
-          <p className="muted small" style={{ marginTop: 10 }}>
-            המדד בודק כמה השוטים שלך צמודים זה לזה בזמן החליטה וביחס (0–100).
-            בריסטה עקבי מייצר את אותו שוט כל בוקר — לא רק שוט טוב אחד במקרה.
-            {consistency >= 75 && ' ציון מעולה — יש לך יד יציבה!'}
-            {consistency < 50 && ' יש מקום לשיפור — נסה להקפיד על פיזור אחיד של הקפה במחט (WDT) וטמפינג ישר.'}
-          </p>
+          <h2><TargetIcon size={20} /> פיזור ההכנה{scopeId ? ` — ${beanName(scopeId)}` : ''}</h2>
+          {spread ? (
+            <>
+              <div className="stat-grid">
+                <StatTile value={<CountUp value={spread.sdSec} decimals={1} prefix="±" suffix="s" />} label="פיזור בזמן" />
+                <StatTile value={<CountUp value={spread.shots} />} label="שוטים זהים" />
+              </div>
+              <p className="muted small" style={{ marginTop: 10 }}>
+                כמה הזמן זז כשאותה טחינה, מנה, עצירה וטמפרטורה חוזרות באותה שקית, אחרי תיקון לגיל הפולים.
+                {spread.unstable
+                  ? ' זה הרבה. כדאי להקפיד על פיזור אחיד (WDT) והידוק ישר לפני שמשנים הגדרות.'
+                  : ' זו הכנה יציבה.'}
+              </p>
+            </>
+          ) : (
+            <p className="muted small">
+              צריך שישה שוטים באותן הגדרות בשקית אחת כדי למדוד את הפיזור.
+            </p>
+          )}
         </div>
       )}
 
@@ -969,8 +930,7 @@ export function AnalyticsScreen() {
         <GrindAnalysisCard beanId={scopeId} shots={shots} bags={bags} beans={beans} grinders={grinders} user={user} />
       )}
 
-      {/* מדד אמינות המוח: המוח בודק את עצמו */}
-      {show('quality') && <RecurringProblemsCard shots={scoped} beans={beans} bags={bags} />}
+      {show('quality') && <RecurringProblemsCard shots={scoped} beans={beans} bags={bags} grinders={grinders} />}
 
       {show('consistency') && (
         <AdviceReliabilityCard
@@ -993,8 +953,10 @@ export function AnalyticsScreen() {
       {show('trends') && timePoints.length >= 2 && (
         <div className="card">
           <h2><TimerIcon size={20} /> זמן חליטה לאורך זמן</h2>
-          <LineChart points={timePoints} unit="s" band={{ from: 25, to: 32, label: 'טווח יעד 25–32' }} />
-          <p className="muted small">הרצועה המודגשת היא טווח היעד הקלאסי לאספרסו. שוטים מחוץ לה — סימן לכיול נדרש.</p>
+          <LineChart points={timePoints} unit="s" band={{ from: timeMin, to: timeMax, label: `הטווח שלך ${timeMin}–${timeMax}` }} />
+          <p className="muted small">
+            הזמנים מתוקנים לעצירה ב-{refStop} גרם, והרצועה היא הטווח שהגדרת. הזמן שנמדד בפועל מופיע ביומן.
+          </p>
         </div>
       )}
 
@@ -1013,7 +975,7 @@ export function AnalyticsScreen() {
           <LineChart points={grindPoints} markers={grindMarkers} />
           <p className="muted small">
             מסע הכיול שלך: שינויי הטחינה מספרים איך התאמת את עצמך לפולים ולטריות שלהם.
-            {grindMarkers.length > 0 && ' הקו המקווקו האנכי = החלפת פולים. הקפיצה שאחריו היא כיול חדש, לא סחיפה.'}
+            {grindMarkers.length > 0 && ' הקו המקווקו האנכי = החלפת פולים או מספור חדש בחוגה. הקפיצה שאחריו אינה סחיפה.'}
           </p>
         </div>
       )}
@@ -1031,7 +993,7 @@ export function AnalyticsScreen() {
       )}
 
       {/* מפת חום: טחינה × זמן */}
-      {show('quality') && <GrindTimeHeatmap shots={valid} />}
+      {show('quality') && <GrindTimeHeatmap shots={heatShots} user={user} />}
 
       {/* עקומת הטריות: דירוג מול גיל קלייה — גלובלית בכוונה, היא לומדת עליך */}
       {show('trends') && <FreshnessCurve shots={shots} bags={bags} allTime={!!scopeId} />}
````

Change `src/ui/DashboardScreen.tsx`:

````diff
diff --git a/src/ui/DashboardScreen.tsx b/src/ui/DashboardScreen.tsx
--- a/src/ui/DashboardScreen.tsx
+++ b/src/ui/DashboardScreen.tsx
@@ -2,11 +2,11 @@ import { useLiveQuery } from 'dexie-react-hooks';
 import { db } from '../db/database';
 import { compareBeans, monthlyBreakdown, topShots, ratingTrend } from '../services/stats';
 import { computeInsights } from '../services/learning';
-import { roastLabel } from '../services/recommendation';
+import { DEFAULT_STOP_GRAMS } from '../services/coffee/target';
 import { shotRatio, type RoastLevel, type Shot } from '../domain/types';
 import { BarChart, type Point } from './charts';
 import { CountUp, StatTile, EmptyState, ScreenSkeleton } from './components';
-import { TASTE_LABELS, formatDateTime, ratingClass, shotWeights } from './labels';
+import { TASTE_LABELS, formatDateTime, ratingClass, roastLabel, shotWeights } from './labels';
 import { BeanIcon, CalendarIcon, ChartIcon, FlameIcon, GearIcon, TasteIcon, TrendDownIcon, TrendIcon, TrophyIcon } from './icons';
 
 // "מבט על" — נטמע כקטגוריה בתוך מסך הניתוח (AnalyticsScreen);
@@ -17,16 +17,18 @@ import { BeanIcon, CalendarIcon, ChartIcon, FlameIcon, GearIcon, TasteIcon, Tren
 // והטופ/פלופ. השוואת הפולים היא היחידה שנעלמת: אין מה להשוות לעצמך.
 export function DashboardScreen({ beanId = '' }: { beanId?: string }) {
   const data = useLiveQuery(async () => {
-    const [shots, beans, grinders] = await Promise.all([
+    const [shots, beans, grinders, users] = await Promise.all([
       db.shots.orderBy('createdAt').toArray(), // ישן→חדש לגרפים
       db.beans.toArray(),
       db.grinders.toArray(),
+      db.users.toArray(),
     ]);
-    return { shots, beans, grinders };
+    return { shots, beans, grinders, user: users[0] };
   });
 
   if (!data) return <ScreenSkeleton cards={2} tiles={4} />;
-  const { shots: allShots, beans, grinders } = data;
+  const { shots: allShots, beans, grinders, user } = data;
+  const refStop = user?.preferredStopGrams ?? DEFAULT_STOP_GRAMS;
   const shots = beanId ? allShots.filter((s) => s.beanId === beanId) : allShots;
 
   if (shots.length === 0) {
@@ -45,7 +47,7 @@ export function DashboardScreen({ beanId = '' }: { beanId?: string }) {
   const scopeName = beanId ? beanMap.get(beanId)?.name ?? 'פולים שנמחקו' : null;
   const roastMap = new Map<string, RoastLevel>(beans.map((b) => [b.id, b.roastLevel]));
   const newestFirst = [...shots].reverse();
-  const insights = computeInsights(shots, roastMap);
+  const insights = computeInsights(shots, roastMap, refStop);
   const trend = ratingTrend(newestFirst);
 
   const beanComparison = compareBeans(beans, shots);
@@ -85,7 +87,7 @@ export function DashboardScreen({ beanId = '' }: { beanId?: string }) {
           />
           <StatTile
             value={insights.sweetSpot.brewTime ? <CountUp value={Math.round(insights.sweetSpot.brewTime)} suffix="s" /> : '—'}
-            label="הזמן המנצח שלי"
+            label={`הזמן המנצח שלי (ל-${refStop} גרם)`}
           />
         </div>
         {trend.direction !== 'insufficient' && (
````

Change `src/ui/HomeScreen.tsx`:

````diff
diff --git a/src/ui/HomeScreen.tsx b/src/ui/HomeScreen.tsx
--- a/src/ui/HomeScreen.tsx
+++ b/src/ui/HomeScreen.tsx
@@ -7,10 +7,8 @@ import { computeMaintenanceStatus } from '../services/maintenance';
 import { computeBackupStatus, shareBackup } from '../services/importExport';
 import { AGED_OPTIMAL_DAYS, computeFreshness, computeWinningWindow } from '../services/freshness';
 import { computeBagUsage, ratingTrend, weeklySummary } from '../services/stats';
-import { computeAgingSlope } from '../services/aging';
-import { latestPrepSpread } from '../services/coffee/summary';
+import { bagAgingSlope, latestPrepSpread } from '../services/coffee/summary';
 import { DEFAULT_STOP_GRAMS } from '../services/coffee/target';
-import { makePersonalWindowResolver } from '../services/targetWindow';
 import { nextShotRecommendation } from '../services/nextShot';
 import type { RoastLevel, Shot } from '../domain/types';
 import { AdviceBasis, StopOffer } from './AdviceParts';
@@ -84,7 +82,7 @@ export function HomeScreen({ navigate }: { navigate: (s: Screen) => void }) {
   // באנר הסיכום השבועי (וריאציה C מהפרוטוטייפ) — שקט, מעל ההמלצה
   // חלון היעד לכל שוט נגזר מהפולים והקלייה שלו, לא מקבוע גלובלי
   // אותו resolver כמו במסך הסיכום, כדי ששני המסכים לא יחשבו את אותו מדד אחרת
-  const week = weeklySummary(shots, 0, makePersonalWindowResolver(beans, bags, shots));
+  const week = weeklySummary(shots);
   const weekDiff = week.avgRating !== null && week.prevAvg !== null
     ? Math.round((week.avgRating - week.prevAvg) * 10) / 10
     : null;
@@ -160,7 +158,7 @@ export function HomeScreen({ navigate }: { navigate: (s: Screen) => void }) {
     : [];
   const activeBagAge = activeBagForAge ? daysSince(activeBagForAge.roastDate) : null;
   const agingSlope = activeBagForAge
-    ? computeAgingSlope(activeBagShots, [activeBagForAge], activeBagAge)
+    ? bagAgingSlope(activeBagShots, activeBagForAge, grinders, user?.preferredStopGrams ?? DEFAULT_STOP_GRAMS, activeBagAge)
     : null;
   const spread = latestPrepSpread(activeBagShots, bags, grinders);
 
````

Change `src/ui/WeeklySummaryScreen.tsx`:

````diff
diff --git a/src/ui/WeeklySummaryScreen.tsx b/src/ui/WeeklySummaryScreen.tsx
--- a/src/ui/WeeklySummaryScreen.tsx
+++ b/src/ui/WeeklySummaryScreen.tsx
@@ -2,7 +2,7 @@ import { useState } from 'react';
 import { useLiveQuery } from 'dexie-react-hooks';
 import { db } from '../db/database';
 import { weeklySummary, weeksBackWithData, TARGET_RATING } from '../services/stats';
-import { makePersonalWindowResolver } from '../services/targetWindow';
+import { makeInRange } from '../services/coffee/context';
 import { shotRatio } from '../domain/types';
 import { CountUp, ScreenSkeleton, StatTile } from './components';
 import { formatDateTime, ratingClass, shotWeights } from './labels';
@@ -29,22 +29,23 @@ function weekLabel(start: Date, end: Date): string {
 
 export function WeeklySummaryScreen() {
   const data = useLiveQuery(async () => {
-    const [shots, beans, bags] = await Promise.all([
+    const [shots, beans, grinders, users] = await Promise.all([
       db.shots.orderBy('createdAt').toArray(),
       db.beans.toArray(),
-      db.bags.toArray(),
+      db.grinders.toArray(),
+      db.users.toArray(),
     ]);
-    return { shots, beans, bags };
+    return { shots, beans, grinders, user: users[0] };
   });
   const [offset, setOffset] = useState(0);
 
   if (!data) return <ScreenSkeleton cards={2} tiles={4} />;
-  const { shots, beans, bags } = data;
+  const { shots, beans, grinders, user } = data;
   const beanMap = new Map(beans.map((b) => [b.id, b]));
 
   const maxBack = weeksBackWithData(shots);
-  // חלון היעד לכל שוט לפי הפולים והקלייה שלו — לא קבוע גלובלי
-  const wk = weeklySummary(shots, offset, makePersonalWindowResolver(beans, bags, shots));
+  const wk = weeklySummary(shots, offset, makeInRange(user, beans, grinders, shots));
+  const unmeasured = wk.count - wk.measurable;
   const diff = wk.avgRating !== null && wk.prevAvg !== null
     ? Math.round((wk.avgRating - wk.prevAvg) * 10) / 10
     : null;
@@ -77,9 +78,7 @@ export function WeeklySummaryScreen() {
           ? 'העקביות שלך בעלייה — ממשיכים באותה הכנה.'
           : pulseDiff !== null && pulseDiff <= -10
             ? 'ירידה בעקביות — שווה לחזור להכנה מוקפדת (WDT, טמפינג ישר) לפני ניסויים.'
-            // 22–32 היה קבוע גלובלי שבוטל כשחלון היעד עבר ל-targetWindow.ts.
-            // הטקסט נשאר מאחור והבטיח טווח שלא קיים באפליקציה.
-            : 'כל שוט שנוחת בחלון של אותם פולים עם דירוג 8+ מטפס את המספר הזה.';
+            : 'כל שוט בטווח שלך עם דירוג 8+ מעלה את המספר הזה.';
 
   const ringValue = wk.avgRating ?? 0;
   const dash = (ringValue / 10) * RING_C;
@@ -150,7 +149,7 @@ export function WeeklySummaryScreen() {
               <StatTile value={<CountUp value={wk.daysWithCoffee} />} label="ימים עם קפה" />
               <StatTile
                 value={wk.inTargetPct !== null ? <CountUp value={wk.inTargetPct} suffix="%" /> : '—'}
-                label="בחלון היעד"
+                label="בטווח היעד"
               />
             </div>
           </>
@@ -162,10 +161,9 @@ export function WeeklySummaryScreen() {
         <div className="card">
           <h2><TargetIcon size={20} /> הדופק שלך</h2>
           <p className="small" style={{ margin: '2px 0 8px' }}>
-            <b>{wk.inTargetPct}%</b> מהשוטים השבוע נחתו בחלון היעד
-            {' '}({wk.inTargetCount} מתוך {wk.count}) — כלומר זמן חליטה בחלון שלך לאותם פולים
-            {' '}(הזמן שבו יצאו לך השוטים הטובים; בלי היסטוריה — לפי רמת הקלייה)
-            {' '}<b>וגם</b> דירוג {TARGET_RATING}+.
+            <b>{wk.inTargetPct}%</b> מהשוטים השבוע היו בטווח היעד
+            {' '}({wk.inTargetCount} מתוך {wk.measurable}): הזמן בטווח שלך <b>וגם</b> דירוג {TARGET_RATING}+.
+            {unmeasured > 0 && ` ${unmeasured} שוטים לא נספרו, כי אין איך להשוות את הזמן שלהם.`}
             {pulseDiff !== null && pulseDiff !== 0 && (
               <b style={{ color: pulseDiff > 0 ? 'var(--good)' : 'var(--warn)' }}>
                 {' '}{pulseDiff > 0 ? '‎↑' : '‎↓'}{Math.abs(pulseDiff)} נק' מול שבוע שעבר.
````

Change `src/ui/labels.ts`:

````diff
diff --git a/src/ui/labels.ts b/src/ui/labels.ts
--- a/src/ui/labels.ts
+++ b/src/ui/labels.ts
@@ -54,6 +54,10 @@ export const ROAST_LEVELS: { value: RoastLevel; label: string }[] = [
   { value: 'dark', label: 'כהה' },
 ];
 
+export function roastLabel(level: RoastLevel): string {
+  return ROAST_LEVELS.find((r) => r.value === level)?.label ?? level;
+}
+
 // המנוע החדש נותן שלוש רמות, המלצות ישנות נשמרו עם אחוז
 export function confidenceText(a: Pick<AiAdvice, 'confidenceLevel' | 'confidencePct'>): string {
   switch (a.confidenceLevel) {
````

- [ ] **Step 4: Run the type check and all tests together**

```bash
npx tsc -b & npm test; wait $!
```

Expected: no type errors, 374 tests passed, 1 skipped.

- [ ] **Step 5: Commit**

```bash
git add src/services/adviceAudit.test.ts src/services/coffee/summary.test.ts src/services/importExport.test.ts src/services/recurringProblems.test.ts src/services/stats.test.ts src/services/adviceAudit.ts src/services/coffee/summary.ts src/services/importExport.ts src/services/learning.ts src/services/recurringProblems.ts src/services/stats.ts src/ui/AnalyticsScreen.tsx src/ui/DashboardScreen.tsx src/ui/HomeScreen.tsx src/ui/WeeklySummaryScreen.tsx src/ui/labels.ts
git commit -m "feat: מסכי הנתונים והייצוא מחושבים מהמדידות האמיתיות" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

---

### Task 12: Retire the old engine

No screen uses the old engine any more. It stays in the git history. The replay tool keeps working with the new engine only.

**Files:**
- Modify: `src/domain/types.ts`, `src/services/aging.ts`, `src/services/coffee/replay.ts`, `src/services/learning.ts`, `src/services/maintenance.ts`, `src/ui/NewShotScreen.tsx`, `src/ui/labels.ts`, `src/services/coffee/replay.test.ts`, `README.md`, `docs/superpowers/specs/2026-12-22-espresso-engine-design.md`
- Delete: `src/services/aiEngine.ts`, `src/services/dialInEngine.ts`, `src/services/recommendation.ts`, `src/services/targetWindow.ts`, `docs/Espresso_AI_Engine_Guide.md`, `docs/DIAL_IN_ENGINE.md`

**Interfaces:**
- Consumes: all earlier tasks
- Produces: `recommendationConfidence(recommendation): string` in `ui/labels.ts`
- Produces: `replay(journal)` rows have `direction` instead of `before` and `after`

- [ ] **Step 1: Check that nothing else imports the old engine, then delete it**

```bash
grep -rnE "from '.*(aiEngine|dialInEngine|/recommendation|targetWindow)'" src
```

Expected: only the four retired files themselves, `maintenance.ts`, `NewShotScreen.tsx`, `replay.ts` and `replay.test.ts`. The next step changes the last four.

```bash
git rm src/services/aiEngine.ts src/services/dialInEngine.ts src/services/recommendation.ts src/services/targetWindow.ts docs/Espresso_AI_Engine_Guide.md docs/DIAL_IN_ENGINE.md
```

- [ ] **Step 2: Update what is left**

Change `src/domain/types.ts`:

````diff
diff --git a/src/domain/types.ts b/src/domain/types.ts
--- a/src/domain/types.ts
+++ b/src/domain/types.ts
@@ -156,9 +156,6 @@ export interface Shot {
 export function shotRatio(s: Pick<Shot, 'doseGrams' | 'yieldGrams'>): number {
   return s.doseGrams > 0 ? s.yieldGrams / s.doseGrams : 0;
 }
-export function shotFlowRate(s: Pick<Shot, 'yieldGrams' | 'brewTimeSec'>): number {
-  return s.brewTimeSec > 0 ? s.yieldGrams / s.brewTimeSec : 0;
-}
 
 // --- המלצת מוח ה-AI (נשמרת עם כל שוט) ---
 
@@ -288,22 +285,8 @@ export interface ShotRecommendation {
   ratio: number;
   grindSetting: number | null; // null אם אין היסטוריה למטחנה
   machineTemp: MachineTempSetting;
-  confidence: 'rules' | 'low' | 'medium' | 'high'; // כללי / 1-4 שוטים / 5-14 / 15+
+  confidence: 'rules' | 'low' | 'medium' | 'high'; // rules = נקודת פתיחה, אין עדיין שוט לשפוט
   basedOnShots: number;
   reasons: string[]; // הסברים בעברית
   beanNotes: string[]; // הערות מהיסטוריה של הפולים האלה
 }
-
-export type ExtractionVerdict = 'under' | 'over' | 'balanced' | 'channeling' | 'unclear';
-
-export interface CoachAdvice {
-  verdict: ExtractionVerdict;
-  verdictLabel: string;
-  explanation: string; // למה הגענו למסקנה
-  changeVariable: string; // המשתנה היחיד לשינוי
-  changeInstruction: string; // מה בדיוק לעשות
-  whyThisVariable: string;
-  doNotChange: string[]; // מה לא לגעת בו
-  nextShotPreview: string; // איך ייראה הניסיון הבא
-  oneVariableReminder: string;
-}
````

Change `src/services/aging.ts`:

````diff
diff --git a/src/services/aging.ts b/src/services/aging.ts
--- a/src/services/aging.ts
+++ b/src/services/aging.ts
@@ -2,18 +2,11 @@ import type { Bag, Shot } from '../domain/types';
 import { isAnalyzable } from './shotFilter';
 
 // ============================================================
-// הזדקנות וחזרתיות — שני מדדים מאותה מדידה
+// הזדקנות הפולים
 // ============================================================
-// שני הדברים שמזיזים את זמן החליטה כשלא נגעת בכלום:
-//
-//   1. הפולים. פולים טריים משחררים CO₂ שמאט את הזרימה. ככל שהם
-//      מתיישנים הזמן מתקצר. נמדד אצל נאור: ‎-1.64 שנ׳ ליום סביב יום 17,
-//      ‎-0.55 סביב יום 22, ואפס מיום 27 — בדיוק צורת הדעיכה של Degassing.
-//   2. ההכנה. WDT, פילוס, טמפינג, לחץ. זה מה שנשאר אחרי שמנטרלים את (1).
-//
-// לכן שניהם מחושבים כאן ולא בשני מקומות: אי אפשר למדוד את ההכנה בלי
-// לנטרל קודם את הפולים. מדד חזרתיות שלא עושה את זה מאשים את הבריסטה
-// בדריפט שכולו גזים — וזו בדיוק הטעות שהמדידה הזו נועדה למנוע.
+// פולים טריים משחררים CO₂ שמאט את הזרימה, וככל שהם מתיישנים הזמן מתקצר
+// בלי שנגעת בכלום. פיזור ההכנה (coffee/consistency.ts) ולמידת המטחנה
+// (coffee/grinderResponse.ts) מנטרלים את זה לפני שהם מודדים.
 //
 // השיפוע *נמדד לכל שקית*, לא נגזר מעקומה מובנית. שקית טרייה תיתן שיפוע
 // תלול, שקית בת חודש תיתן אפס, ושקית שנקנתה מיושנת תיתן אפס מהיום
@@ -41,22 +34,8 @@ export interface AgingSlope {
   meaningful: boolean; // השיפוע גדול מספיק כדי להרגיש אותו
 }
 
-export interface Repeatability {
-  spreadSec: number; // הפער בין המהיר לאיטי, אחרי נטרול גיל
-  stdevSec: number;
-  grindSetting: number;
-  doseGrams: number;
-  shots: number;
-  ageAdjusted: boolean; // האם הופעל תיקון גיל בפועל
-}
-
 // מינימום שוטים בקבוצת הגדרות זהות כדי שהיא תיחשב מדידה ולא צירוף מקרים
 const MIN_GROUP = 3;
-// מעל זה, פיזור על הגדרות זהות הוא רעש הכנה ולא שונות טבעית.
-// מכויל מעל הפיזור הטבעי שנמדד (4–5 שנ׳) כדי שההתראה תסמן הרעה אמיתית
-// ולא את קו הבסיס. אותו סף כמו prepNoise במנוע הכיול.
-export const PREP_NOISE_SEC = 6;
-
 export function roastAgeDays(shot: Shot, bag: Bag | undefined): number | null {
   if (!bag?.roastDate) return null;
   const ms = new Date(shot.createdAt).getTime() - new Date(bag.roastDate).getTime();
@@ -100,9 +79,6 @@ const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
 const AGE_WINDOW_DAYS = 5;
 // שיפוע קטן מזה לא מורגש בכוס וגם לא יציב מספיק כדי לדווח עליו
 const MEANINGFUL_SEC_PER_DAY = 0.3;
-// קבוצת הגדרות נחשבת רלוונטית רק אם השתמשת בה לאחרונה
-const RECENT_DAYS = 14;
-
 export function computeAgingSlope(
   shots: Shot[], bags: Bag[], focusAge?: number | null,
 ): AgingSlope | null {
@@ -152,114 +128,3 @@ export function computeAgingSlope(
       n >= 6 && Math.abs(secPerDay) >= MEANINGFUL_SEC_PER_DAY && Math.abs(r) >= 0.4,
   };
 }
-
-// כמה שניות צפוי הזמן לזוז בין שני גילאים, לפי השיפוע שנמדד
-export function predictDrift(slope: AgingSlope | null, fromAge: number, toAge: number): number | null {
-  if (!slope?.meaningful) return null;
-  const delta = slope.secPerDay * (toAge - fromAge);
-  return Math.round(delta * 10) / 10;
-}
-
-// ---- חזרתיות ----
-// הפיזור בזמן החליטה על הגדרות זהות, אחרי נטרול השיפוע. זה מה שנשאר
-// כשמורידים גם את ההגדרות וגם את הפולים — כלומר ההכנה.
-export function computeRepeatability(
-  shots: Shot[], bags: Bag[], slope: AgingSlope | null,
-): Repeatability | null {
-  if (shots.length === 0) return null;
-  // שער עדכניות: קבוצת הגדרות שנטשת לפני שבועיים לא מתארת את מה שאתה
-  // עושה עכשיו. בלי זה, קבוצה ישנה עם 3+ שוטים גוברת על ההגדרות הנוכחיות
-  // רק בזכות הוותק — ובפועל הוצגה דרגת טחינה מסקאלה שכבר לא בשימוש.
-  const newestAll = shots.reduce((a, b) => (a.createdAt > b.createdAt ? a : b)).createdAt;
-  const cutoff = new Date(new Date(newestAll).getTime() - RECENT_DAYS * 86_400_000).toISOString();
-  const groups = groupBySettings(shots, bags).filter(
-    (g) => g.shots.length >= MIN_GROUP && g.shots.some((s) => s.createdAt >= cutoff),
-  );
-  if (groups.length === 0) return null;
-
-  const adjust = slope?.meaningful ? slope.secPerDay : 0;
-  const scored = groups.map((g) => {
-    const ma = mean(g.ages);
-    // הזמן שהיה מתקבל אילו כל השוטים בקבוצה נעשו באותו יום
-    const adj = g.times.map((t, i) => t - adjust * (g.ages[i] - ma));
-    const m = mean(adj);
-    return {
-      grindSetting: g.grindSetting,
-      doseGrams: g.doseGrams,
-      shots: g.shots.length,
-      spreadSec: Math.round((Math.max(...adj) - Math.min(...adj)) * 10) / 10,
-      stdevSec: Math.round(Math.sqrt(mean(adj.map((x) => (x - m) ** 2))) * 10) / 10,
-      ageAdjusted: adjust !== 0,
-      newest: g.shots.reduce((a, b) => (a.createdAt > b.createdAt ? a : b)).createdAt,
-    };
-  });
-  // הקבוצה שבה השתמשת לאחרונה — היא הרלוונטית למה שאתה עושה עכשיו
-  scored.sort((a, b) => b.newest.localeCompare(a.newest));
-  const { newest: _newest, ...best } = scored[0];
-  return best;
-}
-
-// ---- הידוק ההכנה ----
-// פער מקסימום-מינימום של קבוצה אחת רגיש לחריג בודד. למדד מצב כללי עדיף
-// סטיית התקן המשוקללת של *כל* השאריות: כמה כל שוט סוטה מממוצע קבוצת
-// ההגדרות שלו, על פני כל הקבוצות. זה המספר שאמור לרדת ככל שהפאק משתפר.
-export interface PrepTightness {
-  stdevSec: number;
-  shots: number;
-  groups: number;
-}
-
-function residuals(shots: Shot[], bags: Bag[], slope: AgingSlope | null): number[] {
-  const adjust = slope?.meaningful ? slope.secPerDay : 0;
-  const out: number[] = [];
-  for (const g of groupBySettings(shots, bags)) {
-    if (g.shots.length < MIN_GROUP) continue;
-    const ma = mean(g.ages);
-    const adj = g.times.map((t, i) => t - adjust * (g.ages[i] - ma));
-    const m = mean(adj);
-    for (const x of adj) out.push(x - m);
-  }
-  return out;
-}
-
-export function computePrepTightness(
-  shots: Shot[], bags: Bag[], slope: AgingSlope | null,
-): PrepTightness | null {
-  const res = residuals(shots, bags, slope);
-  if (res.length < 6) return null;
-  const groups = groupBySettings(shots, bags).filter((g) => g.shots.length >= MIN_GROUP).length;
-  return {
-    stdevSec: Math.round(Math.sqrt(mean(res.map((x) => x * x))) * 10) / 10,
-    shots: res.length,
-    groups,
-  };
-}
-
-// האם ההכנה מתהדקת? חצי ראשון מול חצי שני של ההיסטוריה.
-// דורש 6 שאריות בכל חצי — מתחת לזה ההפרש הוא רעש ולא מגמה.
-export function prepTightnessTrend(
-  shots: Shot[], bags: Bag[],
-): { recent: number; previous: number; deltaSec: number } | null {
-  const sorted = [...shots].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
-  const mid = Math.floor(sorted.length / 2);
-  const older = sorted.slice(0, mid);
-  const newer = sorted.slice(mid);
-  const a = computePrepTightness(older, bags, computeAgingSlope(older, bags));
-  const b = computePrepTightness(newer, bags, computeAgingSlope(newer, bags));
-  if (!a || !b) return null;
-  return {
-    recent: b.stdevSec,
-    previous: a.stdevSec,
-    deltaSec: Math.round((b.stdevSec - a.stdevSec) * 10) / 10,
-  };
-}
-
-// אי-יציבות הכנה: הגדרות זהות שנתנו זמנים רחוקים, אחרי נטרול גיל.
-// מחליף את המודל הישן שמדד פיזור על חמשת השוטים האחרונים בלי קשר
-// להגדרות — מודל שספר את השינויים המכוונים שלנו כאילו היו רעש.
-export function prepInstability(
-  shots: Shot[], bags: Bag[], slope: AgingSlope | null,
-): Repeatability | null {
-  const rep = computeRepeatability(shots, bags, slope);
-  return rep && rep.spreadSec >= PREP_NOISE_SEC ? rep : null;
-}
````

Change `src/services/coffee/replay.ts`:

````diff
diff --git a/src/services/coffee/replay.ts b/src/services/coffee/replay.ts
--- a/src/services/coffee/replay.ts
+++ b/src/services/coffee/replay.ts
@@ -1,9 +1,6 @@
 import { isAbsolute, relative, sep } from 'node:path';
 import type { Bag, Bean, Grinder, Shot, UserProfile } from '../../domain/types';
-import { computeAgingSlope, computeRepeatability, roastAgeDays } from '../aging';
-import { aiRecommend } from '../aiEngine';
 import { isAnalyzable } from '../shotFilter';
-import { computeTargetWindow } from '../targetWindow';
 import { prepSpread } from './consistency';
 import { decide, type Change, type Decision } from './decide';
 import { learnGrinderResponse, sameNumbering } from './grinderResponse';
@@ -11,7 +8,7 @@ import { comparableTime, isPressurized, measuredStop, median, round1, shotMetric
 import { DEFAULT_STOP_GRAMS, DEFAULT_TIME_MAX_SEC, DEFAULT_TIME_MIN_SEC } from './target';
 import { isGoodShot } from './taste';
 
-// כלי פיתוח: מריץ את שני המנועים על יומן מיוצא. לא מיובא מהאפליקציה.
+// כלי פיתוח: מריץ את המנוע על יומן מיוצא. לא מיובא מהאפליקציה.
 
 export interface Journal {
   user: UserProfile;
@@ -52,9 +49,10 @@ export function withDialReset(j: Journal, at: string | undefined): Journal {
   return { ...j, grinders: j.grinders.map((g) => ({ ...g, dialResetAt: at })) };
 }
 
-export type Direction = 'finer' | 'coarser' | 'more yield' | 'less yield' | 'hotter' | 'cooler' | 'no change';
+export type Direction =
+  | 'finer' | 'coarser' | 'more yield' | 'less yield' | 'hotter' | 'cooler' | 'go back' | 'no change';
 
-function newDirection(c: Change): Direction | 'go back' {
+function directionOf(c: Change): Direction {
   switch (c.kind) {
     case 'grind': return c.direction;
     case 'temp': return c.to === 'high' || c.from === 'low' ? 'hotter' : 'cooler';
@@ -64,46 +62,10 @@ function newDirection(c: Change): Direction | 'go back' {
   }
 }
 
-function oldDirection(shot: Shot, j: Journal): { before: Direction | 'error'; error?: string } {
-  const bag = j.bags.find((b) => b.id === shot.bagId);
-  const bean = j.beans.find((b) => b.id === shot.beanId);
-  const history = j.shots.filter((s) => s.createdAt <= shot.createdAt
-    && s.beanId === shot.beanId && s.grinderId === shot.grinderId);
-  // כמו באפליקציה: כל שוטי השקית עד השוט הנשפט, מכל המטחנות
-  const inBag = j.shots.filter((s) => s.bagId === shot.bagId && s.createdAt <= shot.createdAt);
-  const age = roastAgeDays(shot, bag);
-  try {
-    const t = aiRecommend({
-      lastShot: shot,
-      beanShots: history,
-      grinder: j.grinders.find((g) => g.id === shot.grinderId),
-      roastAgeDays: age,
-      targetWindow: computeTargetWindow({
-        roastLevel: bean?.roastLevel ?? 'medium', roastAgeDays: age, beanShots: history,
-      }),
-      prepSpread: bag ? computeRepeatability(inBag, [bag], computeAgingSlope(inBag, [bag])) : null,
-    }).targets;
-    if (Math.abs(t.grindSetting - shot.grindSetting) > 0.01) {
-      return { before: t.grindSetting < shot.grindSetting ? 'finer' : 'coarser' };
-    }
-    if (t.machineTemp && t.machineTemp !== shot.machineTemp) {
-      return { before: t.machineTemp === 'high' || shot.machineTemp === 'low' ? 'hotter' : 'cooler' };
-    }
-    if (Math.abs(t.yieldGrams - shot.yieldGrams) >= 0.5) {
-      return { before: t.yieldGrams > shot.yieldGrams ? 'more yield' : 'less yield' };
-    }
-    return { before: 'no change' };
-  } catch (e) {
-    return { before: 'error', error: e instanceof Error ? e.message : String(e) };
-  }
-}
-
 export interface ReplayRow {
   shot: Shot;
   decision: Decision;
-  before: Direction | 'error';
-  error?: string; // ההודעה של המנוע הישן כשנפל
-  after: Direction | 'go back';
+  direction: Direction;
 }
 
 export function replay(j: Journal): { rows: ReplayRow[]; skipped: number } {
@@ -118,7 +80,7 @@ export function replay(j: Journal): { rows: ReplayRow[]; skipped: number } {
       continue;
     }
     const decision = decide({ shot, shots: j.shots, user: j.user, bean, bag, bags: j.bags, grinder });
-    rows.push({ shot, decision, ...oldDirection(shot, j), after: newDirection(decision.change) });
+    rows.push({ shot, decision, direction: directionOf(decision.change) });
   }
   return { rows, skipped };
 }
@@ -132,11 +94,11 @@ export function possibleCopies(shots: Shot[]): Shot[] {
 }
 
 // הכיוון ולצדו הערך המוצע
-function suggestion({ decision: d, after }: ReplayRow): string {
+function suggestion({ decision: d, direction }: ReplayRow): string {
   const c = d.change;
-  if (c.kind === 'grind' || c.kind === 'temp' || c.kind === 'offer-stop') return `${after} ${c.from} > ${c.to}`;
-  if (c.kind === 'go-back') return `${after} ${d.next.grind}, ${d.next.temp}`;
-  return after;
+  if (c.kind === 'grind' || c.kind === 'temp' || c.kind === 'offer-stop') return `${direction} ${c.from} > ${c.to}`;
+  if (c.kind === 'go-back') return `${direction} ${d.next.grind}, ${d.next.temp}`;
+  return direction;
 }
 
 const ISRAEL_TIME = new Intl.DateTimeFormat('sv-SE', {
@@ -172,8 +134,6 @@ export function replayReport(j: Journal): string {
     return p ? [p.sdSec] : [];
   });
   const resets = j.grinders.flatMap((g) => g.dialResetAt ?? []);
-  const errors = rows.filter((r) => r.before === 'error').length;
-  const differs = (r: ReplayRow) => r.before !== 'error' && r.before !== r.after;
   const copies = possibleCopies(j.shots);
   const when = (s: Shot) => ISRAEL_TIME.format(new Date(s.createdAt));
 
@@ -192,9 +152,6 @@ export function replayReport(j: Journal): string {
       return `- Grinder "${g.name}": ${r ? `${round1(r.secPerStep)} s per step, ${r.shots} shots` : 'not learned'}`;
     }),
     `- Prep spread: ${spreads.length ? `${round1(Math.min(...spreads))}–${round1(Math.max(...spreads))} s SD` : 'no group of 6'}`,
-    `- Different direction: ${rows.filter(differs).length} of ${rows.length - errors}`,
-    `- Old engine errors: ${errors}`,
-    ...(resets.length ? ['- The old engine ignores the dial reset and still compares grind numbers across it'] : []),
     '',
     '## Possible quick-repeat copies',
     '',
@@ -202,8 +159,8 @@ export function replayReport(j: Journal): string {
     '',
     '## Every shot',
     '',
-    '| Date | Bean | Grinder | Grind | Temp | In | Stop | Final | Time | Comparable | Taste | Rating | Old | New | Reason | Confidence |',
-    '|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|',
+    '| Date | Bean | Grinder | Grind | Temp | In | Stop | Final | Time | Comparable | Taste | Rating | Advice | Reason | Confidence |',
+    '|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|',
     ...rows.map((r) => {
       const { shot: s, decision: d } = r;
       const c = d.basis.comparable;
@@ -214,8 +171,7 @@ export function replayReport(j: Journal): string {
         s.grindSetting, s.machineTemp,
         s.doseGrams, measuredStop(s) ?? '-', s.yieldGrams, s.brewTimeSec,
         c.status === 'ok' ? round1(c.sec) : c.status, s.tasteTags.join('+') || '-', s.rating,
-        r.error === undefined ? r.before : `error: ${r.error}`,
-        differs(r) ? `**${suggestion(r)}**` : suggestion(r),
+        suggestion(r),
         d.reason, d.confidence.level,
       ].map(cell).join(' | ')} |`;
     }),
````

Change `src/services/learning.ts`:

````diff
diff --git a/src/services/learning.ts b/src/services/learning.ts
--- a/src/services/learning.ts
+++ b/src/services/learning.ts
@@ -114,12 +114,3 @@ export function computeInsights(
     tasteProfile,
   };
 }
-
-// חוזק הלמידה לפי כמות נתונים — קובע כמה ההמלצה נשענת על ההיסטוריה
-export function learningConfidence(relevantShots: number): 'rules' | 'low' | 'medium' | 'high' {
-  if (relevantShots === 0) return 'rules';
-  if (relevantShots < 5) return 'low';
-  if (relevantShots < 15) return 'medium';
-  return 'high';
-}
-
````

Change `src/services/maintenance.ts`:

````diff
diff --git a/src/services/maintenance.ts b/src/services/maintenance.ts
--- a/src/services/maintenance.ts
+++ b/src/services/maintenance.ts
@@ -1,5 +1,5 @@
 import type { MaintenanceEvent, MaintenanceKind, MaintenanceRule } from '../domain/types';
-import { daysSince } from './recommendation';
+import { daysSince } from './dates';
 
 // כללי תחזוקה מותאמים ל-DeLonghi EC685 (מכונה ביתית, שימוש יומי)
 // ולמטחנות ביתיות.
````

Change `src/ui/NewShotScreen.tsx`:

````diff
diff --git a/src/ui/NewShotScreen.tsx b/src/ui/NewShotScreen.tsx
--- a/src/ui/NewShotScreen.tsx
+++ b/src/ui/NewShotScreen.tsx
@@ -2,7 +2,6 @@ import { useCallback, useEffect, useRef, useState } from 'react';
 import { useLiveQuery } from 'dexie-react-hooks';
 import { db } from '../db/database';
 import { bagRepo, dialInRepo, shotRepo } from '../db/repositories';
-import { confidenceLabel } from '../services/recommendation';
 import { nextShotRecommendation, repeatShot } from '../services/nextShot';
 import { checkShot, parseNumber } from '../services/shotForm';
 import { shotMetrics } from '../services/coffee/measurements';
@@ -13,7 +12,7 @@ import type {
   AiAdvice, Bag, DialInSession, FlowSeen, MachineTempSetting, QualityLevel, Shot, ShotRecommendation, Strength, TasteTag,
 } from '../domain/types';
 import { Chips, CountUp, DialInLadder, Field, RatingPicker, ScreenSkeleton, StatTile, VsPreviousPicker } from './components';
-import { QUALITY_LABELS, TASTE_LABELS, TEMP_LABELS } from './labels';
+import { QUALITY_LABELS, TASTE_LABELS, TEMP_LABELS, recommendationConfidence } from './labels';
 import { BoltIcon, BrainIcon, CheckIcon, ChevronDownIcon, ClipboardIcon, CupIcon, PlusIcon, SaveIcon, StarIcon, TargetIcon, TimerIcon, TrophyIcon, WarnIcon } from './icons';
 import { Celebration } from './Celebration';
 import { AdviceBasis, StopOffer } from './AdviceParts';
@@ -1296,11 +1295,11 @@ function BrewStep({
           )}
         </div>
         <p className="muted small" style={{ marginTop: 8 }}>
-          {confidenceLabel(recommendation.confidence, recommendation.basedOnShots)}
+          {recommendationConfidence(recommendation)}
         </p>
         {recommendation.reasons.length > 0 && (
           <>
-            {/* השורה הראשית (בד"כ שורת המוח 🧠) תמיד גלויה — השאר מתקפל */}
+            {/* השורה הראשית תמיד גלויה — השאר מתקפל */}
             <p className="muted small" style={{ margin: '4px 0' }}>• {recommendation.reasons[0]}</p>
             {recommendation.reasons.length > 1 && (
               <details className="why-details">
````

Change `src/ui/labels.ts`:

````diff
diff --git a/src/ui/labels.ts b/src/ui/labels.ts
--- a/src/ui/labels.ts
+++ b/src/ui/labels.ts
@@ -1,5 +1,5 @@
 import type {
-  AiAdvice, FlowSeen, MachineTempSetting, QualityLevel, RoastLevel, Shot, Strength, TasteTag,
+  AiAdvice, FlowSeen, MachineTempSetting, QualityLevel, RoastLevel, Shot, ShotRecommendation, Strength, TasteTag,
 } from '../domain/types';
 import { STOP_TOLERANCE } from '../services/coffee/consistency';
 import { measuredStop } from '../services/coffee/measurements';
@@ -68,6 +68,12 @@ export function confidenceText(a: Pick<AiAdvice, 'confidenceLevel' | 'confidence
   }
 }
 
+export function recommendationConfidence(r: Pick<ShotRecommendation, 'confidence' | 'basedOnShots'>): string {
+  return r.confidence === 'rules'
+    ? 'נקודת פתיחה בלבד: אין עדיין שוטים ללמוד מהם בפולים האלה.'
+    : `${confidenceText({ confidenceLevel: r.confidence })} · ${r.basedOnShots} שוטים בפולים האלה`;
+}
+
 export function formatDate(iso: string | null): string {
   if (!iso) return '—';
   return new Date(iso).toLocaleDateString('he-IL');
````

Change `src/services/coffee/replay.test.ts`:

````diff
diff --git a/src/services/coffee/replay.test.ts b/src/services/coffee/replay.test.ts
--- a/src/services/coffee/replay.test.ts
+++ b/src/services/coffee/replay.test.ts
@@ -4,20 +4,10 @@ import { describe, expect, it, vi } from 'vitest';
 import { assertOutsideRepo, possibleCopies, readBackup, replay, replayReport, withDialReset } from './replay';
 import { bag, bean, grinder, learned4, shot, user } from './testData';
 import type { Shot } from '../../domain/types';
-import { aiRecommend, type AiAdvice } from '../aiEngine';
-import { computeTargetWindow } from '../targetWindow';
 import { decide, type Change, type Decision } from './decide';
 import type { Journal } from './replay';
 
-// עוטפים את שני המנועים: כברירת מחדל הם אמיתיים, ובדיקה יכולה להכתיב תשובה אחת
-vi.mock('../aiEngine', async (original) => {
-  const real = await original<typeof import('../aiEngine')>();
-  return { ...real, aiRecommend: vi.fn(real.aiRecommend) };
-});
-vi.mock('../targetWindow', async (original) => {
-  const real = await original<typeof import('../targetWindow')>();
-  return { ...real, computeTargetWindow: vi.fn(real.computeTargetWindow) };
-});
+// כברירת מחדל המנוע אמיתי, ובדיקה יכולה להכתיב תשובה אחת
 vi.mock('./decide', async (original) => {
   const real = await original<typeof import('./decide')>();
   return { ...real, decide: vi.fn(real.decide) };
@@ -34,12 +24,10 @@ const json = JSON.stringify({
 });
 
 describe('replay', () => {
-  it('runs both engines and shows the fault the redesign fixes', () => {
+  it('replays every shot', () => {
     const { rows, skipped } = replay(readBackup(json));
     expect(skipped).toBe(0);
-    expect(rows).toHaveLength(3);
-    expect(rows[0].before).toBe('more yield');
-    expect(rows[0].after).toBe('finer');
+    expect(rows.map((r) => r.direction)).toEqual(['finer', 'no change', 'no change']);
   });
   it('lists possible quick-repeat copies', () => {
     expect(possibleCopies(shots).map((s) => s.id)).toEqual(['s3']);
@@ -73,10 +61,10 @@ describe('reading a backup', () => {
   });
 });
 
-describe('the new direction', () => {
+describe('the direction', () => {
   const after = (change: Change) => {
     vi.mocked(decide).mockReturnValueOnce({ change } as Decision);
-    return replay(journal([shot(1)])).rows[0].after;
+    return replay(journal([shot(1)])).rows[0].direction;
   };
   it('reads every kind of change', () => {
     const grind = { kind: 'grind', steps: 1, from: 15, to: 14 } as const;
@@ -100,84 +88,6 @@ describe('the new direction', () => {
   });
 });
 
-describe('the old direction', () => {
-  const before = (targets: Partial<AiAdvice['targets']>, over: Partial<Shot> = {}) => {
-    const s = shot(1, over);
-    vi.mocked(aiRecommend).mockReturnValueOnce({ targets: {
-      doseGrams: s.doseGrams, yieldGrams: s.yieldGrams,
-      grindSetting: s.grindSetting, machineTemp: s.machineTemp, ...targets,
-    } } as AiAdvice);
-    return replay(journal([s])).rows[0].before;
-  };
-  it('reads the grind first, above a 0.01 difference', () => {
-    expect(before({ grindSetting: 14, machineTemp: 'high', yieldGrams: 40 })).toBe('finer');
-    expect(before({ grindSetting: 16 })).toBe('coarser');
-    expect(before({ grindSetting: 0.01 }, { grindSetting: 0 })).toBe('no change');
-    expect(before({ grindSetting: 0.011 }, { grindSetting: 0 })).toBe('coarser');
-    expect(before({ grindSetting: 0.02 }, { grindSetting: 0 })).toBe('coarser');
-  });
-  it('then the temperature', () => {
-    expect(before({ machineTemp: 'high', yieldGrams: 20 })).toBe('hotter');
-    expect(before({ machineTemp: 'medium' }, { machineTemp: 'low' })).toBe('hotter');
-    expect(before({ machineTemp: 'low' })).toBe('cooler');
-    expect(before({ machineTemp: 'medium' }, { machineTemp: 'high' })).toBe('cooler');
-    expect(before({ machineTemp: undefined, yieldGrams: 35 })).toBe('more yield');
-  });
-  it('then the yield, from 0.5 g', () => {
-    expect(before({ yieldGrams: 32 })).toBe('more yield');
-    expect(before({ yieldGrams: 31 })).toBe('less yield');
-    expect(before({ yieldGrams: 31.99 })).toBe('no change');
-    expect(before({ yieldGrams: 31.01 })).toBe('no change');
-  });
-  it('records a crash of the old engine', () => {
-    vi.mocked(aiRecommend).mockImplementationOnce(() => { throw new Error('boom'); });
-    expect(replay(journal([shot(1)])).rows[0]).toMatchObject({ before: 'error', error: 'boom' });
-    vi.mocked(aiRecommend).mockImplementationOnce(() => { throw 'plain'; });
-    expect(replay(journal([shot(1)])).rows[0].error).toBe('plain');
-    expect(replay(journal([shot(1)])).rows[0].error).toBeUndefined();
-  });
-  it('gives the old engine only the history of the bean on the grinder up to the shot', () => {
-    const roasted = { ...bag, roastDate: '2025-12-25' };
-    const dark = { ...bean, roastLevel: 'dark' as const };
-    const list = [
-      shot(1), shot(2, { beanId: 'x' }), shot(3, { grinderId: 'x' }), shot(4), shot(5),
-    ];
-    vi.mocked(computeTargetWindow).mockClear();
-    vi.mocked(aiRecommend).mockClear();
-    replay(journal(list, { beans: [dark], bags: [roasted] }));
-    // השוט הרביעי: s2 ו-s3 לא על אותה מטחנה ופולים, s5 מאוחר ממנו
-    const call = vi.mocked(aiRecommend).mock.calls.find(([p]) => p.lastShot.id === 's4')![0];
-    expect(call.beanShots.map((s) => s.id)).toEqual(['s1', 's4']);
-    expect(call.grinder).toEqual(grinder);
-    expect(call.roastAgeDays).toBe(11);
-    expect(vi.mocked(computeTargetWindow).mock.calls.map(([p]) => p))
-      .toContainEqual({ roastLevel: 'dark', roastAgeDays: 11, beanShots: call.beanShots });
-    expect(call.targetWindow).toEqual(computeTargetWindow({
-      roastLevel: 'dark', roastAgeDays: 11, beanShots: call.beanShots,
-    }));
-  });
-  it('gives the old engine the prep spread of the bag, adjusted for age', () => {
-    vi.mocked(aiRecommend).mockClear();
-    const list = [20, 21, 22, 23, 24, 25].map((brewTimeSec, i) => shot(i + 1, { brewTimeSec }));
-    replay(journal(list, { bags: [{ ...bag, roastDate: '2025-12-25' }] }));
-    expect(vi.mocked(aiRecommend).mock.lastCall![0].prepSpread)
-      .toMatchObject({ shots: 6, stdevSec: 0, ageAdjusted: true });
-  });
-});
-
-describe('the prep spread of the old engine', () => {
-  it('uses every shot of the bag up to the judged one, on all grinders', () => {
-    vi.mocked(aiRecommend).mockClear();
-    const list = [1, 2, 3, 4, 5, 6].map((n) => shot(n, { grinderId: n % 2 ? 'g' : 'g2' }));
-    replay(journal(list, {
-      grinders: [grinder, { ...grinder, id: 'g2' }], bags: [{ ...bag, roastDate: '2025-12-25' }],
-    }));
-    const call = vi.mocked(aiRecommend).mock.calls.find(([p]) => p.lastShot.id === 's4')![0];
-    expect(call.beanShots.map((s) => s.id)).toEqual(['s2', 's4']);
-    expect(call.prepSpread).toMatchObject({ shots: 4 });
-  });
-});
-
 describe('skipping', () => {
   it('skips excluded shots and shots without a bean, a bag or a grinder', () => {
     for (const over of [{ excluded: true }, { beanId: 'x' }, { bagId: 'x' }, { grinderId: 'x' }]) {
@@ -246,7 +156,6 @@ describe('the report', () => {
     expect(report).toContain('- Good shots (8+, no complaint): none');
     expect(report).toContain('- Other shots: none');
     expect(report).toContain('- Prep spread: no group of 6');
-    expect(report).toContain('- Different direction: 0 of 0');
   });
   it('compares at 28 g when there are no beans', () => {
     expect(lines(journal([shot(1, { ...good, brewTimeSec: 29 })], { beans: [] })))
@@ -273,30 +182,23 @@ describe('the report', () => {
     ];
     expect(lines(journal([...same, ...off]))).toContain('- Prep spread: 0–0 s SD');
   });
-  it('lists the copies and one row per replayed shot, bold where the engines differ', () => {
+  it('lists the copies and one row per replayed shot', () => {
     const answer = (status: 'ok' | 'unmeasured') => vi.mocked(decide).mockReturnValueOnce({
       change: { kind: 'repeat' }, reason: 'good', confidence: { level: 'high' },
       basis: { comparable: status === 'ok' ? { status, sec: 29.44 } : { status } },
     } as Decision);
-    const old = (grindSetting: number) => vi.mocked(aiRecommend).mockReturnValueOnce({
-      targets: { doseGrams: 16, yieldGrams: 31.5, grindSetting, machineTemp: 'medium' },
-    } as AiAdvice);
     answer('ok');
-    old(15);
     answer('unmeasured');
-    old(14);
     const report = lines(journal([
       shot(1, { tasteTags: ['sweet', 'sour'] }),
       shot(2, { tasteTags: ['sweet', 'sour'], yieldStopGrams: 28 }),
     ]));
-    expect(report).toContain('- Different direction: 1 of 2');
-    expect(report).toContain('- Old engine errors: 0');
-    expect(report).toContain('| Date | Bean | Grinder | Grind | Temp | In | Stop | Final | Time | Comparable | Taste | Rating | Old | New | Reason | Confidence |');
-    expect(report).toContain('|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|');
+    expect(report).toContain('| Date | Bean | Grinder | Grind | Temp | In | Stop | Final | Time | Comparable | Taste | Rating | Advice | Reason | Confidence |');
+    expect(report).toContain('|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|');
     expect(report.slice(report.indexOf('## Possible quick-repeat copies')).slice(0, 4))
       .toEqual(['## Possible quick-repeat copies', '', '- 2026-01-03 10:00', '']);
-    expect(report).toContain('| 2026-01-02 10:00 | Test | Test | 15 | medium | 16 | 28 | 31.5 | 29 | 29.4 | sweet+sour | 6 | no change | no change | good | high |');
-    expect(report).toContain('| 2026-01-03 10:00 | Test | Test | 15 | medium | 16 | 28 | 31.5 | 29 | unmeasured | sweet+sour | 6 | finer | **no change** | good | high |');
+    expect(report).toContain('| 2026-01-02 10:00 | Test | Test | 15 | medium | 16 | 28 | 31.5 | 29 | 29.4 | sweet+sour | 6 | no change | good | high |');
+    expect(report).toContain('| 2026-01-03 10:00 | Test | Test | 15 | medium | 16 | 28 | 31.5 | 29 | unmeasured | sweet+sour | 6 | no change | good | high |');
   });
   it('dashes a missing stop weight and taste', () => {
     expect(replayReport(journal([shot(1, { yieldStopGrams: null })])))
@@ -312,9 +214,9 @@ describe('the report, settings and suggestions', () => {
     vi.mocked(decide).mockReturnValueOnce({
       change, next, reason: 'good', confidence: { level: 'high' }, basis: { comparable: { status: 'unmeasured' } },
     } as Decision);
-    return cells(journal([shot(1, { grindSetting: 7.8 })]))[0][13].replaceAll('**', '');
+    return cells(journal([shot(1, { grindSetting: 7.8 })]))[0][12];
   };
-  it('shows the suggested value in the new column', () => {
+  it('shows the suggested value', () => {
     const grind = { kind: 'grind', steps: 1, from: 7.8, to: 7.3 } as const;
     expect(suggest({ ...grind, direction: 'finer' })).toBe('finer 7.8 > 7.3');
     expect(suggest({ kind: 'temp', from: 'medium', to: 'high' })).toBe('hotter medium > high');
@@ -330,15 +232,6 @@ describe('the report, settings and suggestions', () => {
     expect(lines(j).find((l) => l.startsWith('| 2')))
       .toContain('| Kenya \\| AA | Niche Zero | 7.3 | high | 16 |');
   });
-  it('shows the message of the old engine and counts errors apart', () => {
-    vi.mocked(aiRecommend).mockImplementationOnce(() => { throw new Error('boom | bang'); });
-    const j = journal([shot(1, { tasteTags: ['sour'], brewTimeSec: 14 })]);
-    const report = replayReport(j);
-    expect(report).toContain('- Different direction: 0 of 0');
-    expect(report).toContain('- Old engine errors: 1');
-    expect(report).toContain('| error: boom \\| bang | finer');
-    expect(report).not.toContain('**');
-  });
   it('writes times in Israel, summer and winter, past local midnight', () => {
     const at = (createdAt: string) => cells(journal([shot(1, { createdAt })]))[0][0];
     expect(at('2026-07-01T09:00:00.000Z')).toBe('2026-07-01 12:00');
@@ -377,7 +270,6 @@ describe('a dial reset in the report', () => {
     expect(j.grinders.map((g) => g.dialResetAt)).toEqual([reset, reset]);
     expect(lines(j)).toContain(`- Dial reset: ${reset}, applied to 2 grinders`);
     expect(lines(withDialReset(journal([shot(1)]), reset))).toContain(`- Dial reset: ${reset}, applied to 1 grinders`);
-    expect(replayReport(j)).toContain('old engine ignores the dial reset');
     expect(replayReport(journal([shot(1)]))).not.toMatch(/dial reset/i);
   });
   it('rejects a date it cannot read, and changes nothing without one', () => {
````

Change `README.md` and the design:

````diff
diff --git a/README.md b/README.md
--- a/README.md
+++ b/README.md
@@ -14,10 +14,10 @@
 
 ## מה יש בפנים
 
-- **מסך בית** — המלצת השוט הבא (עם ציון ביטחון), סטטיסטיקה אישית, השוט הטוב ביותר, תזכורות תחזוקה.
-- **שוט חדש** — זרימה בארבעה שלבים: הגדרה ← המלצה + טיימר ← תוצאות ← ניתוח AI Coach.
-- **AI Coach** — אבחון Under/Over Extraction/Channeling, המשתנה היחיד לשינוי והסבר למה.
-- **Dial-In Session** — שקית חדשה פותחת סשן כיול שמוודא שינוי משתנה אחד בלבד בין שוטים.
+- **מסך בית** — המלצת השוט הבא (עם רמת ביטחון והמדידות שמאחוריה), סטטיסטיקה אישית, פיזור ההכנה, תזכורות תחזוקה.
+- **שוט חדש** — זרימה בארבעה שלבים: הגדרה ← המלצה + טיימר ← תוצאות ← ההמלצה הבאה.
+- **המלצות** — מחושבות מארבע מדידות: גרם נכנס, משקל בעצירה, משקל סופי וזמן. שינוי אחד בכל פעם, עם הסבר.
+- **כיול שקית חדשה** — שלושה שלבים: זרימה, טעם, אישור של שני שוטים טובים באותן הגדרות.
 - **ניהול פולים** — פולים ושקיות, מעקב טריות (ימים מקלייה), מלאי ועלות לשוט.
 - **Dashboard** — גרפים של דירוג/Yield/זמן/טחינה, השוואת פולים וקליות, פרופיל טעם, Top 10.
 - **ייצוא** — CSV, Excel, גיבוי JSON מלא ושחזור.
@@ -31,8 +31,8 @@
 │   ├── database.ts        # Dexie (IndexedDB) + זריעת ציוד ראשונית
 │   └── repositories.ts    # שכבת גישה לנתונים (מוכנה להחלפה בסנכרון ענן)
 ├── services/
-│   ├── recommendation.ts  # מנוע המלצות: חוקים ← טריות ← למידה אישית
-│   ├── dialInCoach.ts     # AI Coach — אבחון וייעוץ אחרי כל שוט
+│   ├── coffee/            # המנוע: מדידות, יעד, תגובת המטחנה, החלטה, ניסוח
+│   ├── nextShot.ts        # ההמלצה לשוט הבא — מקור אחד לכל המסכים
 │   ├── learning.ts        # למידת העדפות אישיות (ממוצע משוקלל לפי דירוג)
 │   ├── stats.ts           # חישובי Dashboard, מגמות, צריכה ועלות
 │   ├── maintenance.ts     # כללי תחזוקה ל-EC685 ולמטחנות
@@ -40,4 +40,4 @@
 └── ui/                    # מסכים ורכיבים (React, RTL, ערכת קפה כהה)
 ```
 
-כל שוט מקושר ל-`userId`/`machineId`/`grinderId` — הוספת מכונה, מטחנה או משתמש נוסף בעתיד אינה דורשת שינוי סכמה. מנוע ההמלצות בנוי כשרשרת מודולים עם נקודת חיבור מוכנה ל-Claude API.
+כל שוט מקושר ל-`userId`/`machineId`/`grinderId` — הוספת מכונה, מטחנה או משתמש נוסף בעתיד אינה דורשת שינוי סכמה. העיצוב של המנוע: `docs/superpowers/specs/2026-12-22-espresso-engine-design.md`.
diff --git a/docs/superpowers/specs/2026-12-22-espresso-engine-design.md b/docs/superpowers/specs/2026-12-22-espresso-engine-design.md
--- a/docs/superpowers/specs/2026-12-22-espresso-engine-design.md
+++ b/docs/superpowers/specs/2026-12-22-espresso-engine-design.md
@@ -1,11 +1,10 @@
 # Espresso engine redesign
 
-Status: approved by Naor on 2026-12-22. The engine and its
-replay tool are implemented (part 1). No screen uses them yet (part 2).
+Status: approved by Naor on 2026-12-22 and implemented. Every screen uses this engine.
 Date: 2026-12-22
 
-Once approved, this document replaces `docs/Espresso_AI_Engine_Guide.md` and
-`docs/DIAL_IN_ENGINE.md` as the source of truth for recommendations.
+This document is the source of truth for recommendations. It replaced the two older
+guides, which are in the git history.
 
 ## 1. Goal
 
@@ -333,8 +332,13 @@
 | `decide.ts` | Section 4, returning one change with its basis |
 | `confidence.ts` | Section 7 |
 
-- `aiEngine.ts`, `dialInEngine.ts`, `recommendation.ts` and `targetWindow.ts` are
-  retired once all screens have moved.
+- `context.ts`, `start.ts`, `dialIn.ts`, `explain.ts` and `summary.ts` connect the engine
+  to the screens: the target of each shot, the first shot of a bag, the dial-in stages,
+  all Hebrew wording, and the figures of the data screens.
+- `aiEngine.ts`, `dialInEngine.ts`, `recommendation.ts` and `targetWindow.ts` are retired.
+- The newest shot of an open bag shows live advice. Every other shot shows what was said
+  at the time, or, when nothing was saved, what this engine says about it.
+- The reliability score counts only this engine. Older advice is shown apart.
 - `nextShot.ts` stays as the single entry point for all screens.
 - Freshness, stock, costs, backup and maintenance do not change.
 
````

- [ ] **Step 3: Run the type check and all tests together**

```bash
npx tsc -b & npm test; wait $!
```

Expected: no type errors, 366 tests passed, 1 skipped.

- [ ] **Step 4: Build and check for leftovers**

```bash
npm run build
grep -rnE "aiEngine|dialInEngine|targetWindow|shotFlowRate|CoachAdvice|computeRepeatability" src
```

Expected: the build succeeds and `grep` prints nothing.

- [ ] **Step 5: Commit**

```bash
git add src/domain/types.ts src/services/aging.ts src/services/coffee/replay.ts src/services/learning.ts src/services/maintenance.ts src/ui/NewShotScreen.tsx src/ui/labels.ts src/services/coffee/replay.test.ts README.md docs/superpowers/specs/2026-12-22-espresso-engine-design.md
git commit -m "refactor: המנוע הישן והמדריכים שלו הוסרו" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

---

### Task 13: Check the whole app

No screen was opened in a browser while this plan was written, so this task is the first
check of how it looks and behaves.

**Files:** none, unless a fault is found.

- [ ] **Step 1: Replay the real backup**

```bash
REPLAY_DIAL_RESET=<ISO time of the first shot after the dial change> REPLAY_FILE=<backup outside the repository> npm test -- replay
```

Expected: `engine-replay.md` beside the backup, with one row for every shot and no crash.

- [ ] **Step 2: Open the app with the backup**

Start the preview server `barista-journal` (port 5173) and restore the backup in Settings.
Use the browser pane of the desktop app, which keeps its data apart from Chrome. If it already
holds shots, export them first, because a restore replaces them. Check that the console shows no errors on
Home, New shot, Journal, Beans, Analytics (each category), Weekly summary and Settings.

- [ ] **Step 3: Walk through one shot at phone width**

At 375 px wide, check each of these:

1. A quick repeat starts with empty weights, time, taste and rating. The previous weights show as hints.
2. Saving is blocked without a stop weight, and possible after "did not measure".
3. A stop above the final weight shows an error. A drip of 9 g asks for a second tap.
4. A shot of 16 g in, stop 28 g, final 31.5 g, 19 s, sour, says it is too fast and to grind finer, and shows 1.47 g per second.
5. Balanced and thin at 29 s offers a 26 g stop. Declining keeps 28 g. After accepting, the next recommendation says 26 g, and the Beans screen offers the way back.
6. Home, the saved advice and the newest journal entry say the same thing.
7. An old journal entry is marked as the previous engine.
8. Editing an old shot without a stop weight starts with "did not measure" selected.

- [ ] **Step 4: Fix what was found**

For each fault, write a failing test when the fault is in a service, fix it, run all tests and commit.

- [ ] **Step 5: Whole-branch review**

Use superpowers:requesting-code-review over the commits of this plan, against the design. Fix every important finding.

---

### Task 14: Release (only when Naor asks)

- [ ] **Step 1: Naor takes a backup on the phone**

Settings, full JSON backup. Do not continue until Naor confirms that the file exists.

- [ ] **Step 2: Merge, push and publish, after Naor's explicit approval**

Follow superpowers:finishing-a-development-branch, then:

```bash
git push origin main
GITHUB_PAGES=1 npm run build
npx gh-pages -d dist
```

- [ ] **Step 3: Naor marks the dial change**

On the phone: Settings, edit the grinder, choose the 26 July shot (0.4 to 8). The larger
jump in December is a different bean, not a new numbering, so it is not chosen.

- [ ] **Step 4: Check the phone**

The version in Settings is new, the number of shots is the same as before, and Home shows a recommendation.

To go back: publish the previous commit of `main` in the same way. The new fields are
optional, so the old version still reads the same data. Advice saved by the new version would
show `undefined%` as its confidence there, and nothing is lost.

---

## Known limits

- The time the grinder takes per step is not learned yet from Naor's shots, so flow moves use fixed sizes. Those sizes are not confirmed by data.
- Learning does not separate two baskets or machines used within one bag. Naor uses one of each.
- A choke recorded at grind 0 is ignored.
- A grinder that only has whole steps of about 11 s can alternate between two settings.
- Six shots spread over three bags are enough to learn a grinder, which is weak evidence.
- `npm audit` reports a fault in `xlsx` that has no fix in the free npm version. The app uses it only to write files.
- The new engine agrees better with what Naor did next in the journal. That is not proof of better coffee, and only new shots can show it.

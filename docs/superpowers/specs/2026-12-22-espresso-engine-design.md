# Espresso engine redesign

Status: approved by Naor on 2026-12-22 and implemented. Every screen uses this engine.
Date: 2026-12-22

This document is the source of truth for recommendations. It replaced the two older
guides, which are in the git history.

## 1. Goal

Every metric and recommendation must trace back to four numbers from the actual shot:

| Symbol | Measurement | Existing field | When it is read |
|---|---|---|---|
| `D` | Dose in (g) | `doseGrams` | Before brewing |
| `S` | Actual stop point (g) | `yieldStopGrams` | On the scale when the pump is stopped |
| `Y` | Final yield after dripping (g) | `yieldGrams` | When dripping has ended |
| `T` | Extraction time (s) | `brewTimeSec` | Pump start to pump stop |

Success means:

- No insight appears without the measurements behind it.
- The same shot gives the same numbers on every screen.
- The engine says "not enough data" instead of guessing.

### What four numbers can and cannot tell us

They describe the recipe and the flow exactly. They cannot say whether the coffee
tastes good, and they cannot give a true extraction percentage, which needs a
refractometer. So two other inputs keep a limited role:

- **Taste** judges the result. It never changes a measurement.
- **Grind setting** is the control we turn. It is not a result.

The app will never display an extraction percentage or TDS without a real reading.

### Naor's fixed stop

Naor stops the pump at 28 g and lets the rest drip into the cup. 27–32 s to that point
is usually perfect. The engine is built around this habit:

- **The stop is fixed at 28 g.** It is not calculated from the roast.
- **The time range is 27–32 s**, for every roast.
- **Grind is the main control**, because it moves the time inside that range.
- **Final yield and ratio are results.** With 16 g in and a 3.5 g drip, the cup holds
  about 31.5 g, a ratio of 1:2.0. They are shown and never used as a target.
- **Taste still decides.** A shot inside the range that tastes bad is not called good,
  and a great shot outside it is not called bad.

Both values can be edited in Settings.

## 2. The numbers derived from a shot

One module calculates these. No screen does its own arithmetic.

| Metric | Formula | Meaning |
|---|---|---|
| Brew ratio | `Y / D` | The drink that was actually made |
| Drip | `Y − S` | What fell after the stop |
| Average flow | `S / T` | Speed while the pump ran |
| Comparable time | see below | Time, corrected for how far the shot was run |

### Correction: average flow

The app currently calculates flow as `Y / T`. The timer stops at `S`, so the drip is
counted as if it flowed during brewing. For 16 g in, stop 28.5 g, final 32 g, 24 s,
it shows 1.33 g/s. The correct value is 28.5 / 24 = 1.19 g/s.

### Comparable time

28 seconds to reach 28 g and 28 seconds to reach 38 g are different flows. Judging
raw time would treat them as equal, and raising the yield would look like a grind
problem. Every shot is therefore converted to the time it would have taken to reach
one reference stop point:

```
reference stop  Sref = preferred stop (28 g)
comparable time Tc   = 6 + (T − 6) × (Sref / S)
```

- 6 s is the assumed delay before the first drops. It is an assumption, not a
  measurement, and is kept in one named constant.
- A shot stopped at exactly 28 g is not corrected at all: `Tc = T`. The formula only
  matters for a missed stop, or for older shots with another stop weight.
- `Sref` stays 28 g even for a bean with its own stop (section 4), so 27–32 s keeps
  one meaning everywhere.
- The correction is only trusted when `Sref / S` is between 0.7 and 1.4. Outside
  that range, the shot is "not comparable" and the engine asks for a repeat closer
  to the target.
- Shots of 6 s or less are always "too fast" and are not converted.

### Typical drip

- Median of `Y − S` over the last 10 measured shots with the same machine and basket.
- Needs 3 measured shots. Until then the app uses 3.5 g and labels it "estimated".
- Used only to predict the final weight: `expected Y = stop + typical drip`. It never
  affects the stop instruction or the comparable time.

## 3. Protecting the measurements

Reliable output needs reliable input.

1. **`D`, `S`, `Y` and `T` are all required** for a normal shot. Today `S` is optional.
   A "did not measure the stop" option stays available. The shot is saved, but flow
   insights are disabled for it.
2. **No copied values.** Quick repeat currently fills in the previous stop weight,
   final yield, taste, notes and rating. Saving without retyping them records the old
   shot as a new measurement. Previous values will appear only as a grey hint, never
   as an entry. Quick repeat also uses the normal time range, not last time ± 2 s.
   **Changed 2026-12-24 at Naor's request:** quick repeat fills in the stop weight and
   the final weight from the previous shot, and both can be edited. Time, taste, notes
   and rating are still never copied.
3. **Impossible values block saving:** `S > Y`, or any value of zero or less.
4. **Unlikely values ask for confirmation:** `Y − S` above 8 g, `T` below 8 s or above
   70 s, `Y / D` below 1 or above 4, `D` more than 2 g from the usual dose.
5. **Old shots are not altered.** Shots without `S` still count for ratio and taste,
   but not for flow.

`excluded` and `choked` keep their current behaviour, including the choke wall.

## 4. The decision

The checks run in order. The first one that applies decides, and it gives one change.

### Step 1: Is this shot a valid measurement?

| Situation | Result |
|---|---|
| Choked | Grind one step coarser and record the choke wall |
| `S` missing | The 28 g habit is not assumed to have been met. Skip step 3 and continue on taste at low confidence. Ask for the stop weight next time |
| Pressurized basket | Skip step 3 and continue on taste, because the basket controls the flow |
| Spurting or uneven flow seen | Repeat the same recipe with careful puck prep |
| Same, twice in a row | Grind one step coarser. Repeat instead if the shot was already good (step 2) or its comparable time is below the range |

"Flow seen" is one new optional field: even, spurting, or one-sided.

### Step 2: Was the shot already good?

Rating 8+ with no complaint: change nothing, including the dose, even if the time is
unusual. A pleasant
taste tag with a low rating no longer counts as success.

### Step 3: Is the flow right?

`Tc` is compared with the preferred range, 27–32 s, with a 2 s tolerance on each side
because identical shots naturally vary by a few seconds. Roast does not change the
range. It only sets where inside it the grind move aims:

| Roast | Aim (s) |
|---|---|
| Light, light-medium | 31 |
| Medium | 29.5 |
| Medium-dark, dark | 28 |

These aims are starting values: lighter roasts usually need more extraction, darker
ones less.

- Below the range and its tolerance: grind finer. Above: grind coarser.
- **The shot being judged never affects its own range.** A bean gets
  its own range only after its recipe is confirmed (section 5). It is then that
  recipe's `Tc` ± 3 s, widened to include the preferred range and its tolerance. A recipe
  can therefore only make the check more lenient, and a shot inside 27–32 s is never
  called too fast or too slow. The aim is that recipe's `Tc`. Room to move uses the same
  range without the tolerance.
- The 2 s shift for beans under 5 days old is removed, because sources disagree on it.

**Size of the grind move**

A *step* is the grinder's configured step (0.5 on Naor's grinder). The *increment* is the
smallest move suggested: 0.1 once at least 3 shots were ground between steps, otherwise
the full step.

| Move | Size |
|---|---|
| Too fast or too slow, grinder learned | (aim − `Tc`) / seconds per step, rounded to the increment, at most 3 steps |
| Too fast or too slow, not learned | 1 step, or 2 when the gap is 10 s or more |
| Taste | 0.6 of a step, rounded to the increment (0.3 for Naor). A full step without increments |
| After choking, or uneven flow or mixed taste twice | 1 step coarser |

- On Naor's shots since the dial change, moves of 0.1–0.4 changed the time by about 2 s
  (20 moves, give or take 0.6 s), after allowing for the way an unusually fast or slow
  shot tends to be followed by a normal one. That is why 0.3 is the taste move. Larger
  moves showed no clear effect in the same data (19 moves), so the size of the flow moves
  is not confirmed by it. Check again once more large moves are recorded.
- Seconds per step is learned per grinder, by comparing `Tc` between shots of the same
  bag and dose. It needs 6 shots, 2 grind settings, at least 0.5 s per step and
  a correlation of 0.7 or stronger. A weaker relationship must not set the size: the move
  is divided by the seconds per step, so a blurred, small value gives oversized moves.
- Never finer than one increment above the choke wall, and never outside the grinder's scale.

**When the dial numbering changes.** A grinder can hold the moment its numbering changed.
Grind numbers from the other side of that moment are never compared, so those shots do
not count towards the choke wall, confirmed recipes, failed moves, going back, usual dose
or learning the grinder. They still count towards the typical drip. Naor's changed on
2026-07-26, from 0.4 to 8.

### Step 4: Flow is right, so what does the taste say?

Two quick questions replace guessing from one tag:

- **Flavour:** sour, balanced, bitter or dry
- **Strength:** thin, right, too strong

| | Thin | Right | Too strong |
|---|---|---|---|
| **Sour** | Finer | Finer | Finer |
| **Balanced** | Offer a 26 g stop | Keep | Offer a 30 g stop |
| **Bitter or dry** | Coarser | Coarser | Coarser |

- **Room to move.** A taste-based grind move is made only if it should keep `Tc` inside
  the range. With a learned grinder, that is `Tc` plus or minus the seconds this move is expected to add.
  Otherwise, finer needs `Tc` in the lower half and coarser needs the upper half.
- Sour and bitter together: check puck prep and repeat. Twice in a row: 1 step coarser,
  or repeat again if the comparable time is below the range.
- Lacks sweetness, with no other complaint: finer if `Tc` is in the lower half of the
  range, otherwise coarser. Always shown as low confidence.
- Nothing entered: repeat and record the taste.

**When grind has no room:** change temperature by one level, up for sour and down for
bitter. If the complaint remains after that, or no level is left, offer a different stop:
30 g for sour, 26 g for bitter.

**The stop is offered, never changed silently.** Professional practice would often
change yield earlier, especially for sour and strong shots. Here it comes last because
the fixed stop is Naor's choice. The one exception is a balanced shot with the wrong
strength, where the stop is the direct control and changing grind could spoil the
flavour. An offer is 2 g, applies to that bean only, and needs a tap to accept. If
declined, no other stop is offered for that bag, and a sour or bitter shot is simply
repeated. An accepted stop shows its own raw time
range, for example 28.5–34 s at 30 g.

Strength is what was tasted. The app shows the ratio beside it but does not claim to
have measured strength.

**Order of changes** for a sour or bitter shot: grind while there is room, then
temperature, then an offered stop. Only a change that was actually followed counts as
tried.

**Going back.** If a change was followed and the shot was marked worse than the
previous one, return to the previous recipe, unless the previous shot's flow is known to
be out of range or its grind is inside the choke wall.

**Moves that failed.** A grind, temperature or stop move is not suggested again from the
same settings if the result was marked worse, or if it turned sour into bitter or bitter
into sour. A stop move also counts as failed if the two shots ask for opposite stops: sour
and strong ask for a longer shot, bitter and thin for a shorter one. Strength counts here
only when the flavour is balanced, except that thin turning into strong, or the reverse,
always counts. This rule belongs to the taste step. A shot outside the time range may still be
sent the same way, because time has to be fixed first.

If an accepted stop made it worse, the app offers the fixed stop back.

**Without a usable time** (no stop weight, or a pressurized basket), at most two grind
moves in the same direction are suggested before moving on to temperature.

### Dose

Dose stays fixed. If it differs from the recipe by more than 0.3 g, the app says so
and does not draw a grind conclusion from that shot.

## 5. When is a recipe confirmed?

Two shots with the same settings, both rated 8+ with no complaint. Their stops must
be within 1 g of the bean's stop. The recipe stores
the median `D`, `S`, `Y` and `T`, plus grind and temperature. One lucky cup is
no longer enough. Only shots on the same machine and basket count, and never the
pressurized basket.

**Dial-in** uses this same engine with three stages: flow, taste, confirm. The stop
is 28 g for every bean, unless a different stop was accepted for it. A returning bean
starts from its confirmed grind and temperature. The fixed 30 g final yield is removed.
The "sweet spot hunt" is removed, because it compared single
cups whose ratings vary more than the difference it was looking for.

## 6. Consistency

Shots count as the same recipe only when grind and temperature match, dose is within
0.2 g and stop weight is within 1 g. Today yield is ignored.

The measure is the standard deviation of `T`, corrected for bean age as it is now. The
app reports unstable prep at 3 s or more over at least 6 shots, because the bean-age
correction needs 6. With fewer, normal ageing could be mistaken for poor prep. The current method,
slowest minus fastest, grows with every extra shot and eventually flags everyone.

## 7. Confidence

The percentage is replaced by three levels, always with the reason.

| Level | Requires |
|---|---|
| High | All four measured, and a confirmed recipe or learned grinder response supports the advice |
| Medium | All four measured, and at least 3 comparable shots |
| Low | A missing measurement, a pressurized basket, a stop too far off to compare, an unclear taste, or fewer shots than that |

## 8. Showing the connection

Each recommendation has a "based on" line:

> 16.0 g in · stopped at 28.0 g · final 31.5 g · 19 s
> Ratio 1:2.0 · drip 3.5 g · flow 1.47 g/s
> Too fast: your range at 28 g is 27–32 s. Grind 3 steps finer: 15 to 12.
> Confidence: high. Your grinder moves about 4 s per step, learned from 9 shots.

The Analytics screens use the same metrics: flow from `S`, and grind and time
comparisons from `Tc`. Raw entered values always stay visible. Shots missing `S` are
counted and shown as "not included in flow".

## 9. Worked examples

Medium roast, 16 g dose, drip 3.5 g, range 27–32 s, aim 29.5 s. "Known" means a grinder
learned at 4 s per step, used only on full steps.

| Shot | `Tc` | Result |
|---|---|---|
| Stop 28, 19 s, sour. Known | 19.0 | 3 steps finer |
| Stop 28, 14 s, sour, rated 6. Not known | 14.0 | 2 steps finer. Today: "time is fine, add yield" |
| Stop 38, **28 s**, sour | 22.2 | Too fast. Raw 28 s looks perfect, but the shot ran long |
| Stop 30, 29 s, balanced, strength right | 27.5 | In range. The late stop is not blamed on the grind |
| Stop 28, 28 s, sour. Known | 28.0 | 1 step finer, expected about 32 s |
| Stop 28, 31 s, sour. Known | 31.0 | No room for finer (35 s). Temperature up one level |
| Stop 28, 29 s, balanced but thin | 29.0 | Offer a 26 g stop for this bean |
| Stop 28, 21 s, sweet, rated 9 | 21.0 | Keep it. Taste wins |

## 10. Structure

New folder `src/services/coffee/`, pure functions with no database or UI access:

| File | Responsibility |
|---|---|
| `measurements.ts` | Validation and the derived metrics |
| `target.ts` | Preferred stop and range, aim by roast, per-bean stop |
| `grinderResponse.ts` | Seconds per step |
| `taste.ts` | Maps taste entries, including old tags, onto the two axes |
| `consistency.ts` | Same-recipe groups and spread |
| `decide.ts` | Section 4, returning one change with its basis |
| `confidence.ts` | Section 7 |

- `context.ts`, `start.ts`, `dialIn.ts`, `explain.ts` and `summary.ts` connect the engine
  to the screens: the target of each shot, the first shot of a bag, the dial-in stages,
  all Hebrew wording, and the figures of the data screens.
- `aiEngine.ts`, `dialInEngine.ts`, `recommendation.ts` and `targetWindow.ts` are retired.
- The newest shot of an open bag shows live advice. Every other shot shows what was said
  at the time, or, when nothing was saved, what this engine says about it.
- The reliability score counts only this engine. Older advice is shown apart.
- `nextShot.ts` stays as the single entry point for all screens.
- Freshness, stock, costs, backup and maintenance do not change.

**Data.** Two optional shot fields are added: `strength` and `flowSeen`. Settings gain the
preferred stop (28 g) and time range (27–32 s). A bean gains an optional accepted stop. A grinder gains an optional dial change time. Old tags are
mapped when read: watery or weak body becomes thin, dry becomes bitter or dry. No old
shot is rewritten. Advice already saved stays as history and is marked with its
engine version, so old and new results are not mixed in the reliability score.

## 11. Testing and rollout

1. Add Vitest, a free development-only tool. The project has no tests today.
2. Test every formula, every table cell, each worked example and each fault found in
   the review.
3. Replay Naor's exported backup through both engines and review the differences
   together. Shots whose weights, taste and rating all equal the previous shot are
   listed as possible quick-repeat copies, and Naor decides whether to exclude them. The thresholds here (6 s delay, 2 s tolerance, 3 s spread, aims by roast)
   are starting values and are checked at this point.
4. Take a backup, then switch all screens in one release.

The backup contains personal data and the repository is public, so it must stay
outside the repository.

## 12. Not included

Refractometer support, pressure or flow profiles, cloud services, machine learning,
and the visual redesign. The redesign is the next project.

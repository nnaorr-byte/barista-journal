import { useEffect, useState } from 'react';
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
  // שחזור גיבוי באותו מסך מחליף את ההגדרות מתחת לטופס
  useEffect(() => {
    setStop(String(user.preferredStopGrams ?? DEFAULT_STOP_GRAMS));
    setMin(String(user.preferredTimeMinSec ?? DEFAULT_TIME_MIN_SEC));
    setMax(String(user.preferredTimeMaxSec ?? DEFAULT_TIME_MAX_SEC));
  }, [user.preferredStopGrams, user.preferredTimeMinSec, user.preferredTimeMaxSec]);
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

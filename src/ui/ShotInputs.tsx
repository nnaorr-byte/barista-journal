import type { FlowSeen, Shot, Strength } from '../domain/types';
import type { ShotCheck } from '../services/shotForm';
import { Chips, Field } from './components';
import { FLOW_LABELS, STRENGTH_LABELS } from './labels';
import { WarnIcon } from './icons';

const STRENGTHS = (Object.entries(STRENGTH_LABELS) as [Strength, string][]).map(([value, label]) => ({ value, label }));
const FLOWS = (Object.entries(FLOW_LABELS) as [FlowSeen, string][]).map(([value, label]) => ({ value, label }));

// שלושת המשקלים. הערכים של השוט הקודם מופיעים כרמז אפור. רק שוט מהיר ממלא אותם מראש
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

import { useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/database';
import { grinderRepo, machineRepo, maintenanceRepo, userRepo, wipeAllData } from '../db/repositories';
import type { Grinder, GrinderType, Machine, Shot } from '../domain/types';
import { seedIfEmpty } from '../db/database';
import { MAINTENANCE_RULES, computeMaintenanceStatus } from '../services/maintenance';
import { exportBackup, exportCsv, exportExcel, getLastBackupAt, restoreBackup, shareBackup } from '../services/importExport';
import { createSnapshot, formatSize, listSnapshots, restoreSnapshot } from '../services/snapshots';
import { dialJumps } from '../services/coffee/grinderResponse';
import { ConfirmButton, Field } from './components';
import { TargetSettings } from './TargetSettings';
import { formatDate, formatDateTime } from './labels';
import { ChartIcon, CheckIcon, ClipboardIcon, EditIcon, PackageIcon, PlusIcon, SaveIcon, SoapIcon, TimerIcon, ToolsIcon, TrashIcon, UserIcon, WarnIcon } from './icons';

export function SettingsScreen() {
  const data = useLiveQuery(async () => {
    const [user, machines, grinders, events, shots, beans, snapshots] = await Promise.all([
      db.users.toArray().then((u) => u[0]),
      db.machines.toArray(),
      db.grinders.toArray(),
      db.maintenanceEvents.toArray(),
      db.shots.orderBy('createdAt').reverse().toArray(),
      db.beans.toArray(),
      // רק המטא-דאטה — ה-payload הוא מגה-בייטים ואין לו מה לעשות ב-UI
      listSnapshots(),
    ]);
    return { user, machines, grinders, events, shots, beans, snapshots };
  });

  const fileRef = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState('');
  // קובץ גיבוי שנבחר וממתין לאישור שחזור (מחליף את confirm() הנטיבי)
  const [pendingRestore, setPendingRestore] = useState<File | null>(null);
  // תמונת מצב שנבחרה לשחזור — אותו דפוס אישור
  const [pendingSnapshot, setPendingSnapshot] = useState<string | null>(null);
  // שחזור פותח את הטופס מחדש: "נשמר" נאמר על הנתונים שהוחלפו
  const [restores, setRestores] = useState(0);

  if (!data?.user) return null;
  const { user, machines, grinders, events, shots, beans, snapshots } = data;
  const maintenance = computeMaintenanceStatus(events);

  return (
    <div>
      {/* פרופיל. שחזור פותח אותו מחדש, אחרת יציאה משדה כותבת את הערך הישן.
          המפתח של כל שדה: הנתונים החיים מתעדכנים רגע אחרי השחזור */}
      <div key={`profile-${restores}`} className="card">
        <h2><UserIcon size={20} /> הפרופיל שלי</h2>
        <div className="field-row thirds">
          <Field label="מנה ברירת מחדל (גרם)">
            <input
              key={user.defaultDoseGrams} type="number" step="0.1" defaultValue={user.defaultDoseGrams}
              onBlur={(e) => userRepo.update({ ...user, defaultDoseGrams: parseFloat(e.target.value) || 16 })}
            />
          </Field>
          <Field label="טווח מינימום">
            <input
              key={user.doseRangeMin} type="number" step="0.1" defaultValue={user.doseRangeMin}
              onBlur={(e) => userRepo.update({ ...user, doseRangeMin: parseFloat(e.target.value) || 15.8 })}
            />
          </Field>
          <Field label="טווח מקסימום">
            <input
              key={user.doseRangeMax} type="number" step="0.1" defaultValue={user.doseRangeMax}
              onBlur={(e) => userRepo.update({ ...user, doseRangeMax: parseFloat(e.target.value) || 16.5 })}
            />
          </Field>
        </div>
      </div>

      <TargetSettings key={restores} user={user} />

      {/* ציוד */}
      <EquipmentCard machines={machines} grinders={grinders} shots={shots} userId={user.id} />


      {/* תחזוקה */}
      <div className="card">
        <h2><SoapIcon size={20} /> תיעוד תחזוקה</h2>
        {maintenance.map((m) => (
          <div key={m.rule.kind} className="shot-item" style={{ cursor: 'default' }}>
            <div style={{ flex: 1 }}>
              <div>{m.rule.label}</div>
              <div className="muted small">
                {m.lastPerformed
                  ? `בוצע לאחרונה: ${formatDate(m.lastPerformed)} (לפני ${m.daysAgo} ימים)`
                  : 'לא תועד עדיין'}
                {' · '}מומלץ כל {m.rule.intervalDays} ימים
              </div>
            </div>
            <button
              className="btn small"
              onClick={() => {
                const rule = MAINTENANCE_RULES.find((r) => r.kind === m.rule.kind)!;
                const machine = machines[0];
                const grinder = grinders.find((g) => g.isDefault) ?? grinders[0];
                maintenanceRepo.log({
                  userId: user.id,
                  kind: rule.kind,
                  equipmentId: rule.kind === 'grinder-clean' ? grinder.id : machine.id,
                  performedAt: new Date().toISOString(),
                  notes: '',
                });
              }}
            >
              <CheckIcon size={17} /> בוצע עכשיו
            </button>
          </div>
        ))}
      </div>

      {/* ייצוא וגיבוי */}
      <div className="card">
        <h2><PackageIcon size={20} /> ייצוא וגיבוי</h2>
        <button
          className="btn block"
          onClick={async () => {
            const result = await shareBackup();
            if (result === 'shared') setMessage('הגיבוי שותף בהצלחה!');
            else if (result === 'fallback') setMessage('קובץ הגיבוי ירד למכשיר!');
          }}
        >
          <SaveIcon size={18} /> גבה ושתף (וואטסאפ / מייל)
        </button>
        <p className="muted small" style={{ margin: '6px 0 10px' }}>
          {getLastBackupAt()
            ? `גיבוי אחרון: ${formatDate(getLastBackupAt())}`
            : 'עוד לא בוצע גיבוי במכשיר הזה.'}
        </p>
        <div className="btn-row">
          <button className="btn secondary" onClick={() => exportCsv(shots, beans)}>
            <ClipboardIcon size={17} /> ייצוא CSV
          </button>
          <button className="btn secondary" onClick={() => exportExcel(shots, beans)}>
            <ChartIcon size={17} /> ייצוא Excel
          </button>
          <button className="btn secondary" onClick={async () => { await exportBackup(); setMessage('קובץ הגיבוי ירד למכשיר!'); }}>
            <SaveIcon size={17} /> גיבוי מלא (JSON)
          </button>
        </div>
        <hr className="sep" />
        <h3 style={{ marginTop: 0 }}>שחזור מגיבוי</h3>
        <p className="muted small">שחזור מחליף את כל הנתונים הקיימים בנתוני הגיבוי.</p>
        <input
          ref={fileRef} type="file" accept=".json,application/json"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) setPendingRestore(file);
            e.target.value = '';
          }}
        />
        {pendingRestore && (
          <div className="one-var-banner" role="alertdialog" aria-label="אישור שחזור מגיבוי">
            שחזור מ־"{pendingRestore.name}" ימחק את הנתונים הנוכחיים ויחליף אותם בגיבוי.
            <div className="btn-row">
              <button
                className="btn small danger"
                onClick={async () => {
                  const result = await restoreBackup(pendingRestore);
                  if (result.ok) setRestores((n) => n + 1);
                  setMessage(result.ok ? 'הגיבוי שוחזר בהצלחה!' : (result.error ?? 'השחזור נכשל'));
                  setPendingRestore(null);
                }}
              >
                <SaveIcon size={17} /> שחזר והחלף הכל
              </button>
              <button className="btn small secondary" onClick={() => setPendingRestore(null)}>
                ביטול
              </button>
            </div>
          </div>
        )}
        {message && <p className="small" style={{ marginTop: 8 }} role="status">{message}</p>}
      </div>

      {/* תמונות מצב אוטומטיות */}
      <div className="card">
        <h2><TimerIcon size={20} /> תמונות מצב אוטומטיות</h2>
        <p className="muted small" style={{ marginTop: 0 }}>
          האפליקציה שומרת לעצמה עותק מלא כל 3 ימים, ומחזיקה את חמשת האחרונים. בלי מגע.
          <br />
          <b>מה זה מציל:</b> מחיקה בטעות, שחזור מגיבוי שגוי, לחיצה על "מחיקת כל ההיסטוריה".
          <br />
          <b>מה זה לא מציל:</b> "נקה נתוני אתר", מחיקת האפליקציה או איפוס הטלפון — הם מוחקים
          גם את התמונות. מפני אלה מגן רק הגיבוי החיצוני שלמעלה.
        </p>
        {snapshots.length === 0 ? (
          <p className="muted small">עוד אין תמונות מצב. הראשונה תיווצר אחרי השוט הבא.</p>
        ) : (
          snapshots.map((s) => (
            <div key={s.id} className="shot-item" style={{ cursor: 'default' }}>
              <div style={{ flex: 1 }}>
                <div>{formatDateTime(s.createdAt)}</div>
                <div className="muted small">
                  {s.shotCount} שוטים · {formatSize(s.sizeBytes)}
                </div>
              </div>
              <button className="btn small secondary" onClick={() => setPendingSnapshot(s.id)}>
                שחזר
              </button>
            </div>
          ))
        )}
        {pendingSnapshot && (
          <div className="one-var-banner" role="alertdialog" aria-label="אישור שחזור מתמונת מצב">
            שחזור יחליף את כל הנתונים הנוכחיים. לפני הדריסה תישמר תמונת מצב של המצב הנוכחי,
            כדי שגם מהצעד הזה תהיה דרך חזרה.
            <div className="btn-row">
              <button
                className="btn small danger"
                onClick={async () => {
                  const result = await restoreSnapshot(pendingSnapshot);
                  if (result.ok) setRestores((n) => n + 1);
                  setMessage(result.ok ? 'הנתונים שוחזרו מתמונת המצב.' : (result.error ?? 'השחזור נכשל'));
                  setPendingSnapshot(null);
                }}
              >
                <SaveIcon size={17} /> שחזר והחלף הכל
              </button>
              <button className="btn small secondary" onClick={() => setPendingSnapshot(null)}>
                ביטול
              </button>
            </div>
          </div>
        )}
        <button
          className="btn secondary block"
          style={{ marginTop: 10 }}
          onClick={async () => {
            const snap = await createSnapshot();
            setMessage(`תמונת מצב נשמרה — ${snap.shotCount} שוטים, ${formatSize(snap.sizeBytes)}.`);
          }}
        >
          <PlusIcon size={17} /> צלם עכשיו
        </button>
      </div>

      {/* אזור מסוכן */}
      <div className="card warn">
        <h2><WarnIcon size={20} /> אזור מסוכן</h2>
        <p className="muted small">
          מחיקת כל ההיסטוריה — כל השוטים, הפולים והתיעודים. תמונת מצב תישמר אוטומטית לפני
          המחיקה, ותוכל לשחזר ממנה.
        </p>
        <ConfirmButton
          className="btn danger"
          label={<><TrashIcon size={17} /> מחיקת כל ההיסטוריה</>}
          confirmLabel="בטוח? לחיצה נוספת תמחק הכל לצמיתות"
          onConfirm={async () => {
            await wipeAllData();
            await seedIfEmpty();
            setMessage('כל הנתונים נמחקו. פרופיל הציוד נוצר מחדש.');
          }}
        />
      </div>

      <p className="muted small" style={{ textAlign: 'center' }}>
        יומן בריסטה חכם · הנתונים נשמרים מקומית במכשיר שלך בלבד
        <br />
        <span style={{ fontSize: '0.72rem' }}>
          גרסה {__APP_VERSION__}
        </span>
      </p>
    </div>
  );
}

// ===== ניהול ציוד: מכונות ומטחנות =====
function EquipmentCard({ machines, grinders, shots, userId }: {
  shots: Shot[];
  machines: Machine[];
  grinders: Grinder[];
  userId: string;
}) {
  const [editingMachine, setEditingMachine] = useState<Machine | null>(null);
  const [editingGrinder, setEditingGrinder] = useState<Grinder | null>(null);
  const [addingGrinder, setAddingGrinder] = useState(false);
  const [addingMachine, setAddingMachine] = useState(false);
  const [msg, setMsg] = useState('');

  async function removeGrinder(g: Grinder) {
    const result = await grinderRepo.removeIfUnused(g.id);
    if (result === 'in-use') setMsg(`אי אפשר למחוק את "${g.name}" — יש שוטים שתועדו איתה. ההיסטוריה שלך חשובה!`);
    else if (result === 'last-one') setMsg('חייבת להישאר מטחנה אחת לפחות.');
    else setMsg(`"${g.name}" נמחקה.`);
  }

  async function removeMachine(m: Machine) {
    const result = await machineRepo.removeIfUnused(m.id);
    if (result === 'in-use') setMsg(`אי אפשר למחוק את "${m.name}" — יש שוטים שתועדו איתה.`);
    else if (result === 'last-one') setMsg('חייבת להישאר מכונה אחת לפחות.');
    else setMsg(`"${m.name}" נמחקה.`);
  }

  return (
    <div className="card">
      <h2><ToolsIcon size={20} /> הציוד שלי</h2>

      <h3 style={{ marginTop: 4 }}>מכונות אספרסו</h3>
      {machines.map((m) => (
        <div key={m.id} className="shot-item" style={{ cursor: 'default' }}>
          <div style={{ flex: 1 }}>
            <strong>{m.name}</strong>
            {m.isDefault && <span className="badge accent" style={{ marginInlineStart: 6 }}>ברירת מחדל</span>}
            <div className="muted small">פורטפילטרים: {m.portafilterTypes.join(', ')}</div>
          </div>
          <div className="btn-row" style={{ marginTop: 0 }}>
            {!m.isDefault && (
              <button className="btn small secondary" onClick={() => machineRepo.setDefault(m.id)}>ברירת מחדל</button>
            )}
            <button className="btn small secondary" aria-label={`עריכת ${m.name}`} onClick={() => setEditingMachine(m)}><EditIcon size={18} /></button>
            {machines.length > 1 && (
              <button className="btn small danger" aria-label={`מחיקת ${m.name}`} onClick={() => removeMachine(m)}><TrashIcon size={18} /></button>
            )}
          </div>
        </div>
      ))}
      {editingMachine && (
        <MachineForm
          key={editingMachine.id}
          initial={editingMachine}
          onClose={() => setEditingMachine(null)}
          onSave={async (name, portafilters) => {
            // הרשומה יכלה להשתנות או להימחק מאז שהטופס נפתח
            const current = await db.machines.get(editingMachine.id);
            if (current) await machineRepo.put({ ...current, name, portafilterTypes: portafilters });
            setEditingMachine(null);
          }}
        />
      )}
      {addingMachine ? (
        <MachineForm
          onClose={() => setAddingMachine(false)}
          onSave={async (name, portafilters) => {
            await machineRepo.create({
              userId, name, brand: '', model: '', defaultTemp: 'medium',
              portafilterTypes: portafilters, accessories: [],
            });
            setAddingMachine(false);
          }}
        />
      ) : (
        <button className="btn small secondary" onClick={() => setAddingMachine(true)}><PlusIcon size={17} /> מכונה חדשה</button>
      )}

      <hr className="sep" />
      <h3 style={{ marginTop: 0 }}>מטחנות</h3>
      {grinders.map((g) => (
        <div key={g.id} className="shot-item" style={{ cursor: 'default' }}>
          <div style={{ flex: 1 }}>
            {g.name} <span className="muted small">({g.type === 'manual' ? 'ידנית' : 'חשמלית'} · סקאלה {g.scaleMin}–{g.scaleMax})</span>
            {g.isDefault && <span className="badge accent" style={{ marginInlineStart: 6 }}>ברירת מחדל</span>}
          </div>
          <div className="btn-row" style={{ marginTop: 0 }}>
            {!g.isDefault && (
              <button className="btn small secondary" onClick={() => grinderRepo.setDefault(g.id)}>ברירת מחדל</button>
            )}
            <button className="btn small secondary" aria-label={`עריכת ${g.name}`} onClick={() => setEditingGrinder(g)}><EditIcon size={18} /></button>
            {grinders.length > 1 && (
              <button className="btn small danger" aria-label={`מחיקת ${g.name}`} onClick={() => removeGrinder(g)}><TrashIcon size={18} /></button>
            )}
          </div>
        </div>
      ))}
      {editingGrinder && (
        <GrinderForm
          key={editingGrinder.id}
          initial={editingGrinder}
          jumps={dialJumps(shots, editingGrinder)}
          onClose={() => setEditingGrinder(null)}
          onSave={async (fields) => {
            // הרשומה יכלה להשתנות או להימחק מאז שהטופס נפתח
            const current = await db.grinders.get(editingGrinder.id);
            if (current) await grinderRepo.put({ ...current, ...fields });
            setEditingGrinder(null);
          }}
        />
      )}
      {addingGrinder ? (
        <GrinderForm
          onClose={() => setAddingGrinder(false)}
          onSave={async (fields) => {
            await grinderRepo.create({ userId, ...fields });
            setAddingGrinder(false);
          }}
        />
      ) : (
        <button className="btn small secondary" onClick={() => setAddingGrinder(true)}><PlusIcon size={17} /> מטחנה חדשה</button>
      )}

      {msg && <p className="small" style={{ marginTop: 10 }}>{msg}</p>}
      <p className="muted small" style={{ marginTop: 10 }}>
        דרגות הטחינה ביומן נשמרות ביחס למטחנה שנבחרה בכל שוט — לכל מטחנה סקאלה משלה.
      </p>
    </div>
  );
}

function MachineForm({ initial, onSave, onClose }: {
  initial?: Machine;
  onSave: (name: string, portafilters: string[]) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(initial?.name ?? '');
  const [portafilters, setPortafilters] = useState((initial?.portafilterTypes ?? ['Bottomless', 'Standard']).join(', '));
  return (
    <div style={{ background: 'var(--bg-elevated)', borderRadius: 12, padding: 12, margin: '8px 0' }}>
      <Field label="שם המכונה">
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="למשל: DeLonghi EC685" />
      </Field>
      <Field label="סוגי פורטפילטר (מופרדים בפסיק)">
        <input value={portafilters} onChange={(e) => setPortafilters(e.target.value)} />
      </Field>
      <div className="btn-row">
        <button className="btn small secondary" onClick={onClose}>ביטול</button>
        <button
          className="btn small" disabled={!name.trim()}
          onClick={() => onSave(name.trim(), portafilters.split(',').map((p) => p.trim()).filter(Boolean))}
        >
          <SaveIcon size={18} /> שמירה
        </button>
      </div>
    </div>
  );
}

function GrinderForm({ initial, jumps = [], onSave, onClose }: {
  initial?: Grinder;
  jumps?: ReturnType<typeof dialJumps>;
  onSave: (fields: Pick<Grinder, 'name' | 'type' | 'scaleMin' | 'scaleMax' | 'scaleStep' | 'dialResetAt'>) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(initial?.name ?? '');
  const [type, setType] = useState<GrinderType>(initial?.type ?? 'electric');
  const [scaleMin, setScaleMin] = useState(String(initial?.scaleMin ?? 0));
  const [scaleMax, setScaleMax] = useState(String(initial?.scaleMax ?? 40));
  const [scaleStep, setScaleStep] = useState(String(initial?.scaleStep ?? 1));
  const [dialResetAt, setDialResetAt] = useState(initial?.dialResetAt ?? '');
  const resetOptions = [
    ...jumps.map((j) => ({ at: j.at, label: `${formatDateTime(j.at)} — מ-${j.from} ל-${j.to}` })),
    // הרגע השמור נשאר ברשימה גם אם השוט שלו נערך או נמחק
    ...(dialResetAt && !jumps.some((j) => j.at === dialResetAt)
      ? [{ at: dialResetAt, label: formatDateTime(dialResetAt) }] : []),
  ];
  return (
    <div style={{ background: 'var(--bg-elevated)', borderRadius: 12, padding: 12, margin: '8px 0' }}>
      <div className="field-row">
        <Field label="שם המטחנה">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="למשל: Timemore C2" />
        </Field>
        <Field label="סוג">
          <select value={type} onChange={(e) => setType(e.target.value as GrinderType)}>
            <option value="manual">ידנית</option>
            <option value="electric">חשמלית</option>
          </select>
        </Field>
      </div>
      <div className="field-row thirds">
        <Field label="סקאלה — מינימום">
          <input type="number" value={scaleMin} onChange={(e) => setScaleMin(e.target.value)} />
        </Field>
        <Field label="מקסימום">
          <input type="number" value={scaleMax} onChange={(e) => setScaleMax(e.target.value)} />
        </Field>
        <Field label="קפיצת דרגה">
          <input type="number" step="0.1" value={scaleStep} onChange={(e) => setScaleStep(e.target.value)} />
        </Field>
      </div>
      {resetOptions.length > 0 && (
        <>
          <Field label="המספור בחוגה השתנה החל מהשוט">
            <select value={dialResetAt} onChange={(e) => setDialResetAt(e.target.value)}>
              <option value="">לא השתנה</option>
              {resetOptions.map((o) => <option key={o.at} value={o.at}>{o.label}</option>)}
            </select>
          </Field>
          <p className="muted small" style={{ marginTop: 0 }}>
            בחר רק אם המספרים עצמם זזו (כיול או ניקוי), לא כשעברת לפולים אחרים. דרגות מלפני הרגע הזה לא יושוו לדרגות של היום.
          </p>
        </>
      )}
      <div className="btn-row">
        <button className="btn small secondary" onClick={onClose}>ביטול</button>
        <button
          className="btn small" disabled={!name.trim()}
          onClick={() => onSave({
            name: name.trim(), type,
            scaleMin: parseFloat(scaleMin) || 0,
            scaleMax: parseFloat(scaleMax) || 40,
            scaleStep: parseFloat(scaleStep) || 1,
            dialResetAt: dialResetAt || undefined,
          })}
        >
          <SaveIcon size={18} /> שמירה
        </button>
      </div>
    </div>
  );
}

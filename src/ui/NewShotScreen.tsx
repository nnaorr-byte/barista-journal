import { useCallback, useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/database';
import { bagRepo, dialInRepo, shotRepo } from '../db/repositories';
import { nextShotRecommendation, repeatShot } from '../services/nextShot';
import { checkShot, draftDose, draftProblem, formDose, formGrinder, parseNumber, savedRecipe } from '../services/shotForm';
import { isPressurized, shotMetrics } from '../services/coffee/measurements';
import { sessionRecipe, shotToKeep } from '../services/coffee/dialIn';
import { KEEP_RECIPE } from '../services/coffee/explain';
import { startRecipe } from '../services/coffee/start';
import { beanStop, DEFAULT_STOP_GRAMS } from '../services/coffee/target';
import { isAnalyzable } from '../services/shotFilter';
import type {
  AiAdvice, Bag, DialInSession, FlowSeen, MachineTempSetting, QualityLevel, Shot, ShotRecommendation, Strength, TasteTag,
} from '../domain/types';
import { Chips, DialInLadder, Field, LargeTitle, NumberRow, Range, RatingPicker, RecipeRow, ScreenSkeleton, Segmented, Switch, VsPreviousPicker } from './components';
import { QUALITY_LABELS, TASTE_LABELS, TEMP_LABELS, isolateRanges, isolateText, recommendationConfidence } from './labels';
import { BoltIcon, CheckIcon, ChevronDownIcon, ClipboardIcon, CupIcon, PlusIcon, SaveIcon, StarIcon, TargetIcon, TrophyIcon, WarnIcon } from './icons';
import { Celebration } from './Celebration';
import { AdviceBasis, StopOffer } from './AdviceParts';
import { ShotCheckMessages, StrengthAndFlow, WeightFields } from './ShotInputs';
import type { Screen } from '../App';

type Step = 'setup' | 'brew' | 'results' | 'coach';

// טיוטה אוטומטית של הטופס — מגנה מאיבוד נתונים אם iOS הורג את האפליקציה
const DRAFT_KEY = 'shot-draft-v2'; // v1 החזיקה מדידות שהועתקו מהשוט הקודם
const DRAFT_MAX_AGE_MS = 12 * 60 * 60 * 1000; // 12 שעות
const DRAFT_WARNING = {
  bean: 'הפולים מהטיוטה כבר לא זמינים (אורכבו או נמחקו). בחר פולים מחדש כדי לשמור.',
  bag: 'השקית מהטיוטה נגמרה או הוסרה. בחר שקית מחדש כדי לשמור.',
};

// ---- צליל התראה לטיימר (Web Audio) ----
// באייפון אין רטט בדפדפן — צפצוף קצר הוא המשוב כשנכנסים/חורגים מחלון היעד.
let audioCtx: AudioContext | null = null;

// חייב להיקרא מתוך מחוות משתמש (לחיצת ההפעלה) — דרישת iOS לאודיו
function ensureAudio() {
  if (typeof AudioContext === 'undefined') return;
  audioCtx ??= new AudioContext();
  if (audioCtx.state === 'suspended') void audioCtx.resume();
}

function beep(times: number, freq: number) {
  if (!audioCtx || audioCtx.state !== 'running') return;
  for (let i = 0; i < times; i++) {
    const t = audioCtx.currentTime + i * 0.2;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.frequency.value = freq;
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.exponentialRampToValueAtTime(0.35, t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.13);
    osc.start(t);
    osc.stop(t + 0.16);
  }
}

const TASTE_OPTIONS = (Object.entries(TASTE_LABELS) as [TasteTag, string][]).map(
  ([value, label]) => ({ value, label }),
).filter((o) => o.value !== 'watery'); // "מימי" נרשם עכשיו בשאלת העוצמה
// קצר מספיק כדי ששני התאריכים ייכנסו לשורת הבחירה בטלפון
const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString('he-IL', { day: 'numeric', month: 'numeric', year: '2-digit' });
const TEMP_OPTIONS = (Object.entries(TEMP_LABELS) as [MachineTempSetting, string][]).map(
  ([value, label]) => ({ value, label }),
);
const QUALITY_OPTIONS = (Object.entries(QUALITY_LABELS) as [QualityLevel, string][]).map(
  ([value, label]) => ({ value, label }),
);

export function NewShotScreen({ navigate }: { navigate: (s: Screen) => void }) {
  const data = useLiveQuery(async () => {
    const [user, beans, bags, shots, machines, grinders, sessions] = await Promise.all([
      db.users.toArray().then((u) => u[0]),
      db.beans.filter((b) => !b.archived).toArray(),
      db.bags.toArray(),
      db.shots.orderBy('createdAt').reverse().toArray(),
      db.machines.toArray(),
      db.grinders.toArray(),
      db.dialInSessions.toArray(),
    ]);
    return { user, beans, allBags: bags, bags: bags.filter((b) => !b.finished), shots, machines, grinders, sessions };
  });

  const [step, setStep] = useState<Step>('setup');
  const stepRef = useRef(step);
  stepRef.current = step;
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  const [beanId, setBeanId] = useState('');
  const [bagId, setBagId] = useState('');
  const [grinderId, setGrinderId] = useState('');
  // מנה שהוקלדה או הועתקה משוט. null = המנה בטופס היא המומלצת
  const [typedDose, setTypedDose] = useState<string | null>(null);
  const [recommendation, setRecommendation] = useState<ShotRecommendation | null>(null);
  const dose = formDose(typedDose, recommendation?.doseGrams, data?.user?.defaultDoseGrams);

  // תוצאות
  const [yieldStop, setYieldStop] = useState(''); // גרם בעצירה בפועל
  const [stopNotMeasured, setStopNotMeasured] = useState(false);
  const [yieldGrams, setYieldGrams] = useState(''); // גרם סופי אחרי טפטוף
  const [brewTime, setBrewTime] = useState('');
  const [quick, setQuick] = useState(false); // מצב "שוט מהיר"
  // המכונה נחנקה: אין זמן, אין טעם, אין Yield אמיתי. השוט נשמר בכל זאת
  // כי דרגת הטחינה שלו היא המידע — הקצה הדק של הפולים האלה.
  const [choked, setChoked] = useState(false);
  const [grindSetting, setGrindSetting] = useState('');
  // השקית והמטחנה שהטחינה שבשדה נרשמה בשבילן. null = הועתקה משוט אחר ולא הוקלדה
  const grindForRef = useRef<{ bagId: string; grinderId: string } | null>(null);
  const [temp, setTemp] = useState<MachineTempSetting>('medium');
  // ברירת המחדל של נאור: סלסלת IMS מקצועית
  const [basketType, setBasketType] = useState('IMS/מקצועית');
  const [portafilterType, setPortafilterType] = useState('Bottomless');
  const [tasteTags, setTasteTags] = useState<TasteTag[]>([]);
  const [tasteOther, setTasteOther] = useState('');
  const [strength, setStrength] = useState<Strength | null>(null);
  const [flowSeen, setFlowSeen] = useState<FlowSeen | null>(null);
  // החריגים שהמשתמש כבר ראה. שינוי במספרים מבקש אישור מחדש
  const [seenWarnings, setSeenWarnings] = useState('');
  const [body, setBody] = useState<QualityLevel | null>(null);
  const [crema, setCrema] = useState<QualityLevel | null>(null);
  const [aftertaste, setAftertaste] = useState<QualityLevel | null>(null);
  const [notes, setNotes] = useState('');
  const [rating, setRating] = useState(0);
  // הדירוג המוחלט דחוס בקצה העליון; ההשוואה לקודם תופסת הפרשים שהוא מחמיץ
  const [vsPrevious, setVsPrevious] = useState<'better' | 'same' | 'worse' | null>(null);
  // ציוד, גוף, קרמה, אחרית חיך והערות: לא חובה וכמעט לא משתנים, ולכן במגירה אחת.
  // נפתחת לבד כשבטיוטה משוחזרת יש שם משהו, כדי שלא "ייעלם"
  const DEFAULT_BASKET = 'IMS/מקצועית';
  const DEFAULT_PORTAFILTER = 'Bottomless';
  const [showMore, setShowMore] = useState(false);

  // כיוון המעבר האחרון בין שלבים — קובע את כיוון אנימציית הכניסה (RTL)
  const stepDirRef = useRef<'fwd' | 'back'>('fwd');

  // אינטגרציית כפתור Back בתוך הזרימה: כל שלב נרשם ב-history,
  // Back חוזר שלב אחורה; מ-Coach (אחרי שמירה) — הביתה, לא בחזרה לטופס.
  useEffect(() => {
    history.replaceState({ screen: 'new-shot', step: 'setup' }, '');
    const onPop = (e: PopStateEvent) => {
      const st = e.state as { screen?: string; step?: Step } | null;
      if (st?.screen !== 'new-shot' || !st.step) return; // מעבר מסך — מטופל ב-App
      if (stepRef.current === 'coach') {
        navigateRef.current('home');
        return;
      }
      if (st.step === 'setup') setQuick(false);
      stepDirRef.current = 'back';
      setStep(st.step);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // מעבר שלב קדימה — נרשם בהיסטוריה
  function goStep(s: Step) {
    stepDirRef.current = 'fwd';
    setRestoreWarning(null); // המשיכו הלאה, והאזהרה כבר לא רלוונטית
    setSaveError(null);
    history.pushState({ screen: 'new-shot', step: s }, '');
    setStep(s);
  }

  const [advice, setAdvice] = useState<AiAdvice | null>(null);
  const [multiVarWarning, setMultiVarWarning] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // כשל שמירה (מכסת אחסון, מצב פרטי) — לעולם לא שקט: הטיוטה נשמרת ומוצגת שגיאה
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedShot, setSavedShot] = useState<Shot | null>(null);
  const [markedFavorite, setMarkedFavorite] = useState(false);
  // סשן הכיול הפעיל של השוט שנשמר — נסגר רק בלחיצה של המשתמש
  const [dialInSession, setDialInSession] = useState<DialInSession | null>(null);
  const [dialInClosed, setDialInClosed] = useState<'done' | 'stopped' | null>(null);
  // מונע לחיצה כפולה על סיום או עצירה של הכיול
  const [closing, setClosing] = useState(false);
  const [closeFailed, setCloseFailed] = useState(false);
  // שוטי הסשן מהישן לחדש — מזינים את מסלול הכיול בכרטיס ההמלצה
  const [dialInShots, setDialInShots] = useState<Shot[]>([]);
  // רגעי delight ב-Coach: הבזק "חשיבה", חגיגת שוט מושלם, שיא אישי לפולים
  const [thinking, setThinking] = useState(false);
  const [analyzed, setAnalyzed] = useState(0);
  const [celebrate, setCelebrate] = useState(false);
  const [beanRecord, setBeanRecord] = useState<{ prevBest: number } | null>(null);
  const stopCelebrate = useCallback(() => setCelebrate(false), []);

  // ===== טיוטה אוטומטית =====
  // iOS עלול להרוג את האפליקציה באמצע תיעוד — הטופס נשמר מקומית
  // בכל שינוי ומשוחזר בכניסה הבאה (עד 12 שעות אחורה).
  const [draftRestored, setDraftRestored] = useState(false);
  const [restoreWarning, setRestoreWarning] = useState<string | null>(null);
  // נשארת גם במעבר שלב, עד שבוחרים שוב פולים ושקית: בלעדיהם השוט לא יישמר
  const [draftWarning, setDraftWarning] = useState<string | null>(null);
  const draftReadyRef = useRef(false);
  useEffect(() => {
    try {
      localStorage.removeItem('shot-draft-v1');
      const raw = localStorage.getItem(DRAFT_KEY);
      if (raw) {
        const d = JSON.parse(raw);
        if (d.savedAt && Date.now() - d.savedAt < DRAFT_MAX_AGE_MS && d.beanId) {
          setBeanId(d.beanId); setBagId(d.bagId ?? ''); setGrinderId(d.grinderId ?? '');
          setTypedDose(draftDose(d)); setRecommendation(d.recommendation ?? null);
          setYieldStop(d.yieldStop ?? ''); setYieldGrams(d.yieldGrams ?? ''); setBrewTime(d.brewTime ?? '');
          setQuick(!!d.quick); setChoked(!!d.choked);
          setGrindSetting(d.grindSetting ?? ''); setTemp(d.temp ?? 'medium');
          grindForRef.current = { bagId: d.bagId ?? '', grinderId: d.grinderId ?? '' }; // כאילו הוקלדה
          setBasketType(d.basketType ?? 'IMS/מקצועית'); setPortafilterType(d.portafilterType ?? 'Bottomless');
          setTasteTags(d.tasteTags ?? []); setTasteOther(d.tasteOther ?? '');
          setBody(d.body ?? null); setCrema(d.crema ?? null);
          setAftertaste(d.aftertaste ?? null); setNotes(d.notes ?? ''); setRating(d.rating ?? 0);
          setVsPrevious(d.vsPrevious ?? null);
          setStopNotMeasured(!!d.stopNotMeasured); setStrength(d.strength ?? null); setFlowSeen(d.flowSeen ?? null);
          if (d.body || d.crema || d.aftertaste || d.notes
            || (d.basketType && d.basketType !== DEFAULT_BASKET)
            || (d.portafilterType && d.portafilterType !== DEFAULT_PORTAFILTER)) setShowMore(true);
          // חזרה לשלב שבו עצרנו — עם רשומת היסטוריה כדי ש-Back יעבוד
          if ((d.step === 'results' || (d.step === 'brew' && d.recommendation))) {
            setStep(d.step);
            history.pushState({ screen: 'new-shot', step: d.step }, '');
          }
          setDraftRestored(true);
        }
      }
    } catch { /* טיוטה פגומה — מתעלמים */ }
    draftReadyRef.current = true;
  }, []);

  // שמירה שקטה בכל שינוי (אחרי שהשחזור הסתיים)
  useEffect(() => {
    if (!draftReadyRef.current) return;
    // בחירה אוטומטית של השקית היחידה היא לא טיוטה: המשתמש עוד לא הזין כלום
    const untouched = step === 'setup' && autoBagRef.current === bagId && bagId !== ''
      && typedDose === null && grinderId === '' && grindSetting === '';
    if (step === 'coach' || !beanId || untouched) {
      localStorage.removeItem(DRAFT_KEY);
      return;
    }
    localStorage.setItem(DRAFT_KEY, JSON.stringify({
      savedAt: Date.now(), step, beanId, bagId, grinderId, dose, doseTyped: typedDose !== null, recommendation,
      yieldStop, yieldGrams, brewTime, quick, choked, grindSetting, temp, basketType,
      portafilterType, tasteTags, tasteOther, body, crema, aftertaste, notes, rating, vsPrevious,
      stopNotMeasured, strength, flowSeen,
    }));
  });

  // שקית אחת פתוחה: אין מה לבחור, והיא נבחרת לבד
  const autoBagRef = useRef('');
  useEffect(() => {
    if (!data || beanId || draftRestored || step !== 'setup' || data.bags.length !== 1) return;
    const [only] = data.bags;
    if (!data.beans.some((b) => b.id === only.beanId)) return;
    autoBagRef.current = only.id;
    setBeanId(only.beanId);
    setBagId(only.id);
  }, [data, beanId, draftRestored, step]);

  // הבזק ה"חשיבה" של ה-AI נמשך רגע קצר ואז נחשפת ההמלצה
  useEffect(() => {
    if (!thinking) return;
    const t = setTimeout(() => setThinking(false), 850);
    return () => clearTimeout(t);
  }, [thinking]);

  // אימות טיוטה משוחזרת מול הנתונים החיים: אם הפולים אורכבו או השקית נגמרה
  // בזמן שהטיוטה חיכתה, מבקשים לבחור מחדש. הבחירה הישנה נשארת בטיוטה, כדי
  // שהיא לא תימחק וכדי ששקית שתיפתח מחדש תחזור לבד.
  useEffect(() => {
    if (!draftRestored || !data) return;
    const problem = draftProblem(beanId, bagId, data.beans, data.bags);
    if (problem) setDraftWarning(DRAFT_WARNING[problem]);
    else if (beanId && bagId) setDraftWarning(null);
  }, [draftRestored, data, beanId, bagId]);

  // ניהול פוקוס במעברי שלב: מעבירים פוקוס לכותרת השלב החדש כדי שמשתמש
  // מקלדת/קורא-מסך לא יישאר על כפתור שנעלם, והשלב יוכרז. שלב ההתחלה
  // ו-coach (שמכריז בעצמו דרך role="status") פטורים. שלב brew מטפל בעצמו.
  const headingRef = useRef<HTMLHeadingElement>(null);
  const prevStepRef = useRef<Step | null>(null);
  useEffect(() => {
    if (prevStepRef.current !== null && prevStepRef.current !== step && step !== 'coach') {
      headingRef.current?.focus();
    }
    prevStepRef.current = step;
  }, [step]);

  if (!data) return <ScreenSkeleton cards={2} tiles={0} />;
  const { user, beans, allBags, bags, shots, machines, grinders, sessions } = data;
  const machine = machines.find((m) => m.isDefault) ?? machines[0];

  const beanBags = bags.filter((b) => b.beanId === beanId);
  const selectedBean = beans.find((b) => b.id === beanId);
  const selectedBag = bags.find((b) => b.id === bagId);
  const selectedGrinder = formGrinder(grinderId, shots, grinders);
  const currentGrinderId = selectedGrinder?.id;
  const lastShot = shots[0];
  // "לעומת הקודם" משווה מול השוט הקודם באותה שקית, וכך גם המנוע קורא אותו
  const previousInBag = shots.find((s) => s.bagId === bagId) ?? null;

  // ---- כיול צפוי ----
  // הסשן עצמו נפתח בשמירת השוט הראשון, אבל ההודעה צריכה להגיע לפני:
  // שקית חדשה = תהליך, לא עוד שוט. אותה חוקיות בדיוק כמו בשמירה.
  const pendingDialIn = !!selectedBean && !!selectedBag && shots.every((s) => s.bagId !== selectedBag.id);
  // "בדיקה חוזרת" רק כשיש לפולים מתכון מאושר להתחיל ממנו
  const pendingDialInKind = pendingDialIn && user
    && startRecipe({ user, bean: selectedBean, shots, grinder: selectedGrinder }).source === 'recipe'
    ? 'recheck' : 'full';

  // המתכון השמור (⭐) העדכני ביותר עבור הפולים שנבחרו
  const recipeShot = selectedBean && selectedBag ? savedRecipe(shots, beanId, grinders) : null;

  function recommendationFor(bean: typeof selectedBean, bag: Bag | undefined, gId: string | undefined) {
    if (!bean || !bag || !user) return null;
    return nextShotRecommendation({
      user, bean, bag, bags: allBags, shots, grinders, sessions, grinderId: gId,
    }).recommendation;
  }

  // ממלאים את הטחינה רק כשהמטחנה כבר עומדת על הדרגה הרצויה. אחרת השדה נשאר ריק,
  // כדי שיירשם מה שכוונן בפועל ולא מה שהומלץ או מה שהיה קודם
  function fillGrind(wanted: number | null, gId: string | undefined) {
    const standing = shots.find((s) => s.grinderId === gId)?.grindSetting;
    setGrindSetting(wanted !== null && wanted === standing ? String(standing) : '');
  }

  function applySettings(s: Shot) {
    setGrinderId(s.grinderId);
    setTypedDose(String(s.doseGrams));
    fillGrind(s.grindSetting, s.grinderId);
    grindForRef.current = null;
    setTemp(s.machineTemp);
    setBasketType(s.basketType);
    setPortafilterType(s.portafilterType);
  }

  // מתכון שמור מחזיר הגדרות בלבד. המדידות של השוט הבא נמדדות מחדש
  function applyRecipe() {
    const base = recommendationFor(selectedBean, selectedBag, recipeShot?.grinderId);
    if (!recipeShot || !base) return;
    applySettings(recipeShot);
    // ייתכן שהשקית התחלפה, ואז "השוט הקודם" הוא שוט אחר
    setVsPrevious(null);
    setRecommendation(repeatShot(recipeShot, base,
      `המתכון השמור שלך מ-${new Date(recipeShot.createdAt).toLocaleDateString('he-IL')} (דירוג ${recipeShot.rating}/10): אותה טחינה, מנה וטמפרטורה.`));
    goStep('brew');
  }

  function applyLastShot() {
    if (!lastShot) return;
    setBeanId(lastShot.beanId);
    setBagId(lastShot.bagId);
    applySettings(lastShot);
  }

  // שוט מהיר: אותן הגדרות, טופס קצר. שום מדידה, טעם או דירוג לא מועתקים —
  // שמירה בלי להקליד הייתה רושמת את השוט הקודם כאילו נמדד שוב.
  function startQuickShot() {
    const base = lastShot && recommendationFor(
      beans.find((b) => b.id === lastShot.beanId), bags.find((b) => b.id === lastShot.bagId), lastShot.grinderId,
    );
    if (!lastShot || !base) {
      setRestoreWarning('הפולים או השקית של השוט האחרון כבר לא פתוחים. בחר פולים ושקית כדי להתחיל.');
      return;
    }
    if (lastShot.choked) {
      setRestoreWarning('השוט האחרון נחנק, ולכן אין טעם לחזור עליו. התחל שוט רגיל כדי לקבל המלצה.');
      return;
    }
    applyLastShot();
    clearResults();
    setRecommendation(repeatShot(lastShot, base,
      `חזרה על ההגדרות של השוט האחרון (דירוג ${lastShot.rating}/10). את המשקלים, הזמן והטעם מזינים מחדש.`));
    setQuick(true);
    goStep('brew');
  }

  // כל מה שנמדד או נטעם בשוט אחד. ההגדרות (פולים, מנה, טחינה, ציוד) נשארות
  function clearResults() {
    setYieldStop(''); setStopNotMeasured(false); setYieldGrams(''); setBrewTime('');
    setTasteTags([]); setTasteOther(''); setStrength(null); setFlowSeen(null);
    setBody(null); setCrema(null); setAftertaste(null);
    setNotes(''); setRating(0); setVsPrevious(null); setChoked(false); setSeenWarnings('');
    setShowMore(false);
  }

  function computeRecommendation() {
    const rec = recommendationFor(selectedBean, selectedBag, currentGrinderId);
    if (!rec) return;
    setRecommendation(rec);
    // טחינה שהוקלדה לשקית ולמטחנה האלה נשארת גם כשמבקשים את ההמלצה שוב
    const keptFor = grindForRef.current;
    const keep = grindSetting.trim() !== '' && keptFor?.bagId === bagId
      && formGrinder(keptFor.grinderId, shots, grinders)?.id === currentGrinderId;
    if (!keep) {
      fillGrind(rec.grindSetting, currentGrinderId);
      grindForRef.current = { bagId, grinderId };
    }
    // ייתכן שהשקית התחלפה, ואז "השוט הקודם" הוא שוט אחר
    setVsPrevious(null);
    setTemp(rec.machineTemp);
    goStep('brew');
  }

  async function saveShot() {
    if (!user || saving) return;
    if (!selectedBean || !selectedBag) {
      setSaveError('השקית של השוט הזה כבר לא פתוחה. פתח אותה מחדש במסך הפולים, או חזור להכנה ובחר שקית. מה שהזנת נשמר בטיוטה.');
      return;
    }
    if (check.missing.length > 0 || check.errors.length > 0) return;
    if (warningKey && warningKey !== seenWarnings) {
      setSeenWarnings(warningKey);
      return;
    }
    // ציוד עלול לחסר (DB רוקן / נמחק) — לא נותנים לגישה לזרוק שגיאת "אחסון" מטעה
    const gId = currentGrinderId;
    if (!machine || !gId) {
      setSaveError('לא נמצא ציוד לשמירה (מכונה או מטחנה). הוסף מכונה ומטחנה בהגדרות ונסה שוב.');
      return;
    }
    setSaving(true);
    setSaveError(null);
    try {

      // שקית חדשה בלי שוטים פותחת כיול. הוא נסגר רק באישור המשתמש (confirmDialIn)
      let session = await dialInRepo.activeForBag(selectedBag.id);
      if (!session && pendingDialIn) {
        session = await dialInRepo.start(user.id, selectedBag.id, pendingDialInKind);
      }

      const shot = await shotRepo.create({
        userId: user.id,
        machineId: machine.id,
        grinderId: gId,
        beanId: selectedBean.id,
        bagId: selectedBag.id,
        dialInSessionId: session?.id ?? null,
        doseGrams: parseNumber(dose) ?? 0,
        yieldStopGrams: stopNotMeasured ? null : parseNumber(yieldStop),
        yieldGrams: parseNumber(yieldGrams) ?? 0,
        brewTimeSec: Math.round(parseNumber(brewTime) ?? 0),
        grindSetting: parseNumber(grindSetting) ?? 0,
        machineTemp: temp,
        choked: choked || undefined,
        basketType,
        portafilterType,
        tasteTags,
        tasteOther: tasteTags.includes('other') ? tasteOther : '',
        body,
        crema,
        aftertaste,
        strength,
        flowSeen,
        notes,
        rating,
        vsPrevious,
      });
      setSavedShot(shot);
      setMarkedFavorite(false);

      // בדיקת "משתנה אחד בלבד" מול השוט הקודם באותו סשן
      setMultiVarWarning(session ? await checkOneVariable(shot, session.id) : null);

      // אותה הרכבה בדיוק שמסך הבית והיומן מציגים, עם השוט שזה עתה נשמר
      const next = nextShotRecommendation({
        user, bean: selectedBean, bag: selectedBag, bags: allBags,
        shots: [shot, ...shots], grinders, sessions: session ? [session] : [], grinderId: gId,
      });
      if (!next.advice) throw new Error('no advice for a saved shot');
      const newAdvice = next.advice;
      // ההמלצה נשמרת עם השוט כתיעוד של מה שנאמר עליו
      await shotRepo.put({ ...shot, aiAdvice: newAdvice });
      setAdvice(newAdvice);
      setDialInShots(next.sessionShots.map((s) => (s.id === shot.id ? { ...s, aiAdvice: newAdvice } : s)));
      if (session && newAdvice.dialIn) {
        session = { ...session, kind: newAdvice.dialIn.kind, phase: newAdvice.dialIn.phase };
        await dialInRepo.put(session);
      }
      setDialInSession(session ?? null);

      const beanAll = shots.filter((s) => s.beanId === selectedBean.id);
      // שיא אישי לפולים האלה? (יש לפחות שוט קודם אחד, והדירוג עוקף את כולם)
      const prevBest = beanAll.reduce((m, s) => Math.max(m, s.rating), 0);
      setBeanRecord(beanAll.length >= 1 && rating > prevBest ? { prevBest } : null);

      // רגעי delight — מדולגים כשהמשתמש ביקש הפחתת תנועה
      const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
      setAnalyzed(beanAll.length + 1);
      setThinking(!reduceMotion); // הבזק "חשיבה" קצר לפני חשיפת ההמלצה
      if (rating >= 9 && !reduceMotion) setCelebrate(true); // חגיגת שוט מושלם

      stepDirRef.current = 'fwd';
      setStep('coach');
      // רשומת ה"תוצאות" מוחלפת ב"coach" — Back מכאן לא יחזיר לטופס שכבר נשמר
      history.replaceState({ screen: 'new-shot', step: 'coach' }, '');
    } catch {
      // הטופס נשאר מלא והטיוטה שמורה — שום נתון לא אבד
      setSaveError('השמירה נכשלה — הנתונים שלך עדיין כאן ושמורים גם בטיוטה. בדוק שיש מקום פנוי בדפדפן ונסה שוב.');
    } finally {
      setSaving(false);
    }
  }

  // ---- סגירת הכיול: החלטה של המשתמש, לא של המנוע ----
  async function confirmDialIn() {
    if (!dialInSession || !user || !selectedBean) return;
    setClosing(true);
    setCloseFailed(false);
    try {
      const sessionShots = await shotRepo.forSession(dialInSession.id);
      const last = sessionShots[sessionShots.length - 1];
      const grinder = grinders.find((g) => g.id === last?.grinderId);
      const recipe = last && grinder
        ? sessionRecipe({ shot: last, sessionShots, user, bean: selectedBean, grinder })
        : null;
      const chosen = shotToKeep(sessionShots, recipe);
      if (!chosen) return;
      // מתכון אחד לכל פולים — מסירים סימון קודם
      const prev = shots.filter((s) => s.beanId === chosen.beanId && s.favorite);
      for (const p of prev) await shotRepo.put({ ...p, favorite: false });
      await shotRepo.put({ ...chosen, favorite: true });
      await dialInRepo.complete(dialInSession, chosen.id);
      setDialInClosed('done');
      setMarkedFavorite(true);
    } catch {
      setCloseFailed(true);
    } finally {
      setClosing(false);
    }
  }

  async function stopDialIn() {
    if (!dialInSession) return;
    setClosing(true);
    setCloseFailed(false);
    try {
      await dialInRepo.abandon(dialInSession);
      setDialInClosed('stopped');
    } catch {
      setCloseFailed(true);
    } finally {
      setClosing(false);
    }
  }

  // מחיקת טיוטה משוחזרת והתחלה מאפס
  function discardDraft() {
    localStorage.removeItem(DRAFT_KEY);
    setBeanId(''); setBagId(''); setGrinderId(''); setTypedDose(null); setRecommendation(null);
    clearResults();
    setQuick(false); setGrindSetting(''); setTemp('medium');
    setBasketType(DEFAULT_BASKET); setPortafilterType(DEFAULT_PORTAFILTER);
    setDraftRestored(false); setSaveError(null); setRestoreWarning(null); setDraftWarning(null);
    stepDirRef.current = 'back';
    setStep('setup');
    history.replaceState({ screen: 'new-shot', step: 'setup' }, '');
  }

  const check = checkShot(
    { dose, stop: yieldStop, stopNotMeasured, final: yieldGrams, time: brewTime, grind: grindSetting },
    { usualDose: recommendation?.doseGrams || user?.defaultDoseGrams || 16, rating, choked },
  );
  // האישור תקף למספרים האלה בלבד. כל שינוי בהם מבקש אישור מחדש
  const warningKey = check.warnings.length > 0
    ? [dose, yieldStop, stopNotMeasured, yieldGrams, brewTime, ...check.warnings].join('|') : '';

  // כיוון אנימציית הכניסה של השלב הנוכחי (key מפעיל אותה מחדש בכל מעבר)
  const stepAnim = stepDirRef.current === 'back' ? 'step-back' : 'step-fwd';

  // --- שלב 1: הגדרה ---
  if (step === 'setup') {
    return (
      <div key="setup" className={stepAnim}>
        <LargeTitle ref={headingRef}>הכנה</LargeTitle>
        <div className="card">
          {[draftWarning, restoreWarning].map((warning, i) => warning && (
            <div key={i} className="one-var-banner" role="status" style={{ marginTop: 0, marginBottom: 12 }}>
              {warning}
            </div>
          ))}

          {draftRestored && (
            <div className="one-var-banner" style={{ marginTop: 0, marginBottom: 12 }}>
              שוחזרה טיוטה שלא הושלמה מהפעם הקודמת — אפשר להמשיך מאיפה שעצרת.
              <div className="btn-row">
                <button className="btn small secondary" onClick={discardDraft}>התחל שוט נקי</button>
              </div>
            </div>
          )}

          {lastShot && (
            <div className="btn-row" style={{ marginTop: 0, marginBottom: 12 }}>
              <button className="btn small secondary" style={{ flex: 1 }} onClick={applyLastShot}>
                <ClipboardIcon size={18} /> כמו הקודם
              </button>
              <button className="btn small secondary" style={{ flex: 1 }} onClick={startQuickShot}>
                <BoltIcon size={18} /> שוט מהיר
              </button>
            </div>
          )}

          <Field label="סוג פולים">
            <select value={selectedBean?.id ?? ''} onChange={(e) => {
              const open = bags.filter((b) => b.beanId === e.target.value);
              setBeanId(e.target.value);
              setBagId(open.length === 1 ? open[0].id : '');
            }}>
              <option value="">בחר פולים…</option>
              {beans.map((b) => (
                <option key={b.id} value={b.id}>{[b.name, b.roastery].filter(Boolean).join(' — ')}</option>
              ))}
            </select>
          </Field>

          {beans.length === 0 && (
            <p className="muted small">
              אין פולים במערכת. <button className="btn small secondary" onClick={() => navigate('beans')}>הוסף פולים</button>
            </p>
          )}

          {selectedBean && (
            <Field label="שקית">
              <select value={selectedBag?.id ?? ''} onChange={(e) => setBagId(e.target.value)}>
                <option value="">בחר שקית…</option>
                {beanBags.map((b) => (
                  <option key={b.id} value={b.id}>
                    {[b.roastDate && `נקלתה ${shortDate(b.roastDate)}`, b.openDate && `נפתחה ${shortDate(b.openDate)}`,
                      `${b.weightGrams} גרם`].filter(Boolean).join(' · ')}
                  </option>
                ))}
              </select>
            </Field>
          )}

          {selectedBean && beanBags.length === 0 && (
            <QuickBagForm beanId={beanId} onCreated={(bag) => setBagId(bag.id)} />
          )}

          {pendingDialIn && (
            <div className="one-var-banner" style={{ marginBottom: 12 }} role="status">
              <b>שקית חדשה — נכנסים לכיול.</b>{' '}
              {pendingDialInKind === 'full'
                ? 'שלושה שלבים: טוחנים עד שהזמן בטווח, מכוונים לפי הטעם, ומאשרים אחרי שני שוטים טובים באותן הגדרות.'
                : 'לפולים האלה יש מתכון מאושר. מתחילים מהטחינה ומהטמפרטורה שלו ובודקים שהשקית החדשה מתנהגת אותו דבר.'}
              <span className="muted small" style={{ display: 'block', marginTop: 4 }}>
                השוט נשמר ביומן כרגיל. הכיול נפתח עם השוט הראשון ונסגר רק באישור שלך.
              </span>
            </div>
          )}

          <Field label="מטחנה">
            <select value={currentGrinderId ?? ''} onChange={(e) => setGrinderId(e.target.value)}>
              {grinders.map((g) => (
                <option key={g.id} value={g.id}>{g.name}</option>
              ))}
            </select>
          </Field>
          <div className="form-list">
            <NumberRow label="מנה, גרם" value={dose} onChange={setTypedDose} step={0.1} />
          </div>
        </div>

          {recipeShot && (
            <>
              <button className="btn block" onClick={applyRecipe}>
                <StarIcon size={20} /> הכן לפי המתכון השמור
              </button>
              <p className="muted small" style={{ textAlign: 'center', margin: '8px 0 14px' }}>
                {recipeShot.doseGrams}←{recipeShot.yieldGrams} גרם
                {recipeShot.yieldStopGrams ? `, עצירה ב-${recipeShot.yieldStopGrams}` : ''} · טחינה {recipeShot.grindSetting} · דירוג {recipeShot.rating}/10
              </p>
            </>
          )}

          <button
            className={`btn block ${recipeShot ? 'secondary' : ''}`}
            disabled={!selectedBean || !selectedBag || !dose}
            onClick={() => computeRecommendation()}
          >
            הצג המלצה והתחל חליטה
          </button>
      </div>
    );
  }

  // --- שלב 2: חליטה + טיימר ---
  if (step === 'brew' && recommendation) {
    return (
      <div key="brew" className={stepAnim}>
        <BrewStep
          recommendation={recommendation}
          beanName={selectedBean?.name ?? ''}
          onDone={(seconds) => {
            if (seconds > 0) setBrewTime(String(seconds));
            goStep('results');
          }}
        />
      </div>
    );
  }

  // --- שלב 3: תוצאות ---
  if (step === 'results') {
    // אותם מספרים שיופיעו ביומן, מאותו חישוב
    const live = shotMetrics({
      doseGrams: parseNumber(dose) ?? 0, yieldGrams: parseNumber(yieldGrams) ?? 0,
      yieldStopGrams: stopNotMeasured ? null : parseNumber(yieldStop), brewTimeSec: parseNumber(brewTime) ?? 0,
    });
    const ratioLine = live.ratio !== null && (
      <p className="muted small" style={{ margin: '10px 0 0' }}>
        יחס 1:{live.ratio.toFixed(1)}
        {live.drip !== null && ` · טפטוף ${live.drip.toFixed(1)} גרם`}
        {live.flow !== null && ` · זרימה ${live.flow.toFixed(2)} גרם לשנייה`}
      </p>
    );

    const weightFields = (
      <WeightFields
        dose={dose} onDose={setTypedDose} stop={yieldStop} onStop={setYieldStop}
        stopNotMeasured={stopNotMeasured} onStopNotMeasured={setStopNotMeasured}
        final={yieldGrams} onFinal={setYieldGrams} previous={previousInBag}
      />
    );

    const tasteFields = (
      <>
        <Chips
          groupLabel="טעם"
          options={TASTE_OPTIONS}
          selected={tasteTags}
          onToggle={(t) =>
            setTasteTags((prev) => (prev.includes(t) ? prev.filter((x) => x !== t) : [...prev, t]))
          }
        />
        {tasteTags.includes('other') && (
          <div style={{ marginTop: 8 }}>
            <input aria-label="תיאור הטעם" placeholder="תאר את הטעם…" value={tasteOther} onChange={(e) => setTasteOther(e.target.value)} />
          </div>
        )}
        <StrengthAndFlow strength={strength} onStrength={setStrength} flowSeen={flowSeen} onFlowSeen={setFlowSeen} />
      </>
    );

    const ratingFields = (
      <>
        <h2 className="rate-head">דירוג <b>{rating || '—'}</b></h2>
        <RatingPicker value={rating} onChange={setRating} />
        {rating > 0 && rating <= 4 && (
          <p className="muted small" style={{ margin: '6px 0 0' }}>
            קורה לכולם — עכשיו נראה מה לכוונן בשוט הבא.
          </p>
        )}
        <VsPreviousPicker value={vsPrevious} onChange={setVsPrevious} previous={previousInBag} />
      </>
    );

    const asking = warningKey !== '' && seenWarnings === warningKey;
    const saveArea = (
      <>
        {saveError && (
          <div className="one-var-banner" role="alert" style={{ marginTop: 10 }}>
            {saveError}
          </div>
        )}
        <ShotCheckMessages check={check} asking={asking} />
        <div className="btn-row">
          <button
            className="btn block"
            disabled={check.missing.length > 0 || check.errors.length > 0 || saving}
            onClick={saveShot}
          >
            <SaveIcon size={18} /> {asking ? 'המספרים נכונים — שמור' : saveError ? 'נסה לשמור שוב' : 'שמור וקבל ניתוח'}
          </button>
        </div>
      </>
    );

    // מצב "שוט מהיר": טופס קצר. ההגדרות מהשוט הקודם, המדידות מוזנות מחדש
    if (quick) {
      return (
        <div key="results" className={stepAnim}>
          <LargeTitle ref={headingRef}>שוט מהיר</LargeTitle>
          <p className="title-sub">
            אותן הגדרות כמו בשוט הקודם: טחינה {grindSetting}, טמפרטורה {TEMP_LABELS[temp]}. הזן את מה שנמדד עכשיו.
          </p>
          <div className="card">
            <div className="form-list">
              {weightFields}
              <NumberRow label="זמן, שניות" value={brewTime} onChange={setBrewTime} step={1} />
            </div>
            {ratioLine}
          </div>
          <div className="card"><h2>טעם</h2>{tasteFields}</div>
          <div className="card">{ratingFields}</div>
          {saveArea}
        </div>
      );
    }

    return (
      <div key="results" className={stepAnim}>
        <LargeTitle ref={headingRef}>איך יצא?</LargeTitle>
        {draftRestored && (
          <div className="card">
            שוחזרה טיוטה שלא הושלמה. הנתונים שהזנת נשמרו.
            <div className="btn-row">
              <button className="btn small secondary" onClick={discardDraft}>התחל שוט נקי</button>
            </div>
          </div>
        )}

        <div className="card">
          <div className="form-list">
            {weightFields}
            <NumberRow label="זמן, שניות" value={brewTime} onChange={setBrewTime} step={1} />
            <NumberRow
              label="דרגת טחינה" sub={selectedGrinder?.name} step={selectedGrinder?.scaleStep || 1}
              placeholder={recommendation?.grindSetting != null ? `מומלץ ${recommendation.grindSetting}` : undefined}
              value={grindSetting}
              onChange={(v) => { setGrindSetting(v); grindForRef.current = { bagId, grinderId }; }}
            />
            {/* חניקה — לא תקלה בתיעוד אלא מדידה בפני עצמה: הקצה הדק */}
            <Switch checked={choked} onChange={setChoked}>
              המכונה נחנקה
              <small className="muted" style={{ display: 'block' }}>הזרימה לא התחילה או ירדה לטפטוף</small>
            </Switch>
          </div>
          {choked && (
            <p className="muted small" style={{ margin: '4px 0 0' }}>
              השוט יישמר ביומן ולא ייכנס לאף חישוב — חוץ מדבר אחד: דרגת הטחינה הזו נרשמת
              כקצה הדק של הפולים האלה, והמוח לא ישלח אליה שוב. אין צורך למלא זמן, טעם או דירוג.
            </p>
          )}
          {ratioLine}
          <h3>טמפרטורה</h3>
          <Segmented label="טמפרטורת מכונה" options={TEMP_OPTIONS} value={temp} onChange={setTemp} />
        </div>

        <div className="card">
          <h2>טעם</h2>
          {tasteFields}
        </div>

        <div className="card">{ratingFields}</div>

        <div className="card">
          <button
            type="button" className="bean-group-btn"
            aria-expanded={showMore} onClick={() => setShowMore(!showMore)}
          >
            <span style={{ flex: 1, textAlign: 'start' }}>
              <b>עוד פרטים</b>
              <span className="muted small" style={{ display: 'block' }}>
                גוף, קרמה, הערות וציוד: {isolateText(basketType)} · {isolateText(portafilterType)}
              </span>
            </span>
            <span className="chev-turn" aria-hidden="true"><ChevronDownIcon size={20} /></span>
          </button>
          <div className={`collapse ${showMore ? 'open' : ''}`}>
            <div className="collapse-inner">
              <h3>גוף (Body)</h3>
              <Chips groupLabel="גוף" multi={false} options={QUALITY_OPTIONS} selected={body ? [body] : []} onToggle={(v) => setBody(body === v ? null : v)} />
              <h3>קרמה (Crema)</h3>
              <Chips groupLabel="קרמה" multi={false} options={QUALITY_OPTIONS} selected={crema ? [crema] : []} onToggle={(v) => setCrema(crema === v ? null : v)} />
              <h3>אחרית חיך (Aftertaste)</h3>
              <Chips groupLabel="אחרית חיך" multi={false} options={QUALITY_OPTIONS} selected={aftertaste ? [aftertaste] : []} onToggle={(v) => setAftertaste(aftertaste === v ? null : v)} />
              <h3>הערות</h3>
              <textarea
                aria-label="הערות חופשיות"
                placeholder="ריח, מראה הזרימה מה-Bottomless, הרגשה כללית…"
                value={notes} onChange={(e) => setNotes(e.target.value)}
              />
              <h3>ציוד</h3>
              <div className="field-row">
                <Field label="סוג סלסלה">
                  <select value={basketType} onChange={(e) => setBasketType(e.target.value)}>
                    <option value="סטנדרטית">סטנדרטית</option>
                    <option value="Pressurized">Pressurized (מקורית)</option>
                    <option value="IMS/מקצועית">IMS / מקצועית</option>
                  </select>
                </Field>
                <Field label="פורטפילטר">
                  <select value={portafilterType} onChange={(e) => setPortafilterType(e.target.value)}>
                    {(machine?.portafilterTypes ?? ['Bottomless']).map((p) => (
                      <option key={p} value={p}>{p}</option>
                    ))}
                  </select>
                </Field>
              </div>
              <p className="muted small" style={{ margin: 0 }}>
                Bottomless = פורטפילטר פתוח מלמטה שמראה את הזרימה · Pressurized = סלסלת הלחץ המקורית, סלחנית לטחינה
              </p>
            </div>
          </div>
        </div>
        {saveArea}
      </div>
    );
  }

  // --- שלב 4: AI Coach ---
  if (step === 'coach' && advice) {
    const toneClass = { good: 'balanced', warn: 'under', bad: 'over', info: 'unclear' }[advice.tone];
    // "השינוי הבא" רק כשבאמת משנים משהו
    const nextStep = advice.changeKind === 'grind' || advice.changeKind === 'temp'
      ? `השינוי הבא: ${advice.changeLabel}`
      : advice.changeLabel;

    // הבזק "חשיבה" קצר לפני חשיפת ההמלצה (רגע delight — לא עיכוב אמיתי)
    if (thinking) {
      return (
        <div key="coach" className={stepAnim}>
          {celebrate && <Celebration onDone={stopCelebrate} />}
          <LargeTitle>{dialInSession ? 'כיול הפולים' : 'השוט הבא'}</LargeTitle>
          <div className="card">
            {/* אזור חי לקורא מסך — קיים בשני מצבי ה-coach, הטקסט מוכרז כשמשתנה */}
            <p className="sr-only" role="status">מנתח את השוט…</p>
            <div className="ai-thinking">
              <span className="ai-thinking-dots"><i /><i /><i /></span>
              <p>
                {analyzed > 1
                  ? `טוחן את ${analyzed} השוטים שלך על הפולים האלה…`
                  : 'מנתח את השוט הראשון שלך על הפולים האלה…'}
              </p>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div key="coach" className={stepAnim}>
        {celebrate && <Celebration onDone={stopCelebrate} />}
        <LargeTitle>{advice.dialIn ? 'כיול הפולים' : 'השוט הבא'}</LargeTitle>
        <div className="card">
          <p className="sr-only" role="status">
            הניתוח מוכן: {nextStep}
          </p>
          {advice.dialIn && (
            <div className="dial-in-strip">
              <div className="dial-in-head">
                <TargetIcon size={17} />
                <span>{advice.dialIn.phaseLabel}</span>
                <span className="dial-in-count">
                  שוט {advice.dialIn.shotIndex}
                  {advice.dialIn.kind === 'recheck' ? ' · בדיקה חוזרת' : ''}
                </span>
              </div>
              <ol className="dial-in-track" aria-label={`שלב ${advice.dialIn.phaseStep} מתוך 3`}>
                {[1, 2, 3].map((n) => (
                  <li
                    key={n}
                    className={
                      n < advice.dialIn!.phaseStep ? 'done'
                      : n === advice.dialIn!.phaseStep ? 'now'
                      : ''
                    }
                    aria-current={n === advice.dialIn!.phaseStep ? 'step' : undefined}
                  />
                ))}
              </ol>
              <DialInLadder shots={dialInShots} />
              <p className="muted small" style={{ margin: 0 }}>
                המנה נשארת {advice.dialIn.lockedDoseGrams} גרם לאורך הכיול, כדי שיהיה מול מה להשוות.
              </p>
            </div>
          )}
          {beanRecord && (
            <div className="record-banner">
              <TrophyIcon size={20} /> שיא אישי לפולים האלה! עברת את השיא הקודם ({beanRecord.prevBest}/10).
            </div>
          )}
          <div className={`coach-verdict ${toneClass}`} style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            {advice.changeKind === 'none'
              ? <><CheckIcon size={20} /> {nextStep}{advice.changeLabel === KEEP_RECIPE && ' — אין מה לשנות'}</>
              : nextStep}
          </div>

          {multiVarWarning && (
            <div className="one-var-banner" style={{ marginBottom: 10, display: 'flex', gap: 8, alignItems: 'flex-start' }}>
              <WarnIcon size={18} /> <span>{multiVarWarning}</span>
            </div>
          )}
          <div className="coach-section">
            <p style={{ margin: '4px 0' }}>{isolateRanges(advice.diagnosis)}</p>
            <p style={{ margin: '4px 0', fontWeight: 600 }}>{isolateRanges(advice.instruction)}</p>
            <p style={{ margin: '4px 0' }}>{isolateRanges(advice.expectedResult)}</p>
          </div>
          {advice.stopOffer && selectedBean && selectedBag && (
            <StopOffer
              offer={advice.stopOffer} bean={selectedBean} bag={selectedBag}
              fixedStop={user?.preferredStopGrams ?? DEFAULT_STOP_GRAMS}
              onAnswer={(bean, bag) => {
                if (!user) return;
                // השאילתה החיה עלולה עדיין לא לכלול את השוט שזה עתה נשמר
                const known = !savedShot || shots.some((s) => s.id === savedShot.id)
                  ? shots : [savedShot, ...shots];
                const again = nextShotRecommendation({
                  user, bean, bag, bags: allBags, shots: known, grinders, sessions, grinderId: currentGrinderId,
                }).advice;
                // כיול שכבר נסגר נשאר על הכרטיס
                if (again) setAdvice(dialInClosed && advice.dialIn ? { ...again, dialIn: advice.dialIn } : again);
              }}
            />
          )}
          <div className="coach-section">
            <div className="coach-label">על מה זה מבוסס</div>
            <AdviceBasis advice={advice} />
          </div>

          {/* סיום הכיול — רק בלחיצה שלך. המנוע ממליץ, לא סוגר. */}
          {advice.dialIn && dialInSession && !dialInClosed && (
            <div className="dial-in-close">
              {/* בלי אף שוט מדיד אין מה לשמור כמתכון */}
              {dialInShots.some(isAnalyzable) && (
                <>
                  <button
                    className={`btn block ${advice.dialIn.readyToConfirm ? '' : 'secondary'}`}
                    disabled={closing}
                    onClick={confirmDialIn}
                  >
                    <StarIcon size={18} /> זה המתכון — סיים את הכיול
                  </button>
                  <p className="muted small" style={{ margin: '6px 0 0' }}>
                    {advice.dialIn.readyToConfirm
                      ? 'שני שוטים טובים באותן הגדרות. אישור ישמור אותן כמתכון של הפולים האלה ויסגור את הכיול.'
                      : `אפשר לסגור בכל רגע. ${
                        advice.dialIn.kind === 'recheck' ? 'השקית הזו עוד לא אושרה' : 'עדיין אין מתכון מאושר'
                      }: צריך שני שוטים באותן הגדרות, בדירוג 8 ומעלה ובלי תלונה, שנעצרו ליד ${
                        user && selectedBean ? beanStop(user, selectedBean) : DEFAULT_STOP_GRAMS
                      } גרם. אם תסיים עכשיו, יישמר השוט בדירוג הגבוה ביותר.${
                        savedShot && isPressurized(savedShot.basketType) ? ' בסלסלה מלחיצה אין מתכון מאושר.' : ''
                      }`}
                  </p>
                </>
              )}
              <button className="btn secondary block" style={{ marginTop: 8 }} disabled={closing} onClick={stopDialIn}>
                עצור את הכיול בלי לשמור מתכון
              </button>
              {closeFailed && (
                <p className="small" role="alert" style={{ color: 'var(--bad)' }}>הכיול לא נסגר. נסה שוב.</p>
              )}
            </div>
          )}
          {dialInClosed && (
            <div className="one-var-banner" style={{ marginTop: 12, display: 'flex', gap: 8, alignItems: 'flex-start' }}>
              <CheckIcon size={18} />
              <span>
                {dialInClosed === 'done'
                  ? 'הכיול נסגר והמתכון נשמר.'
                  : 'הכיול נעצר. השוטים נשמרו כרגיל, ולא נקבע מתכון.'}
              </span>
            </div>
          )}

          {savedShot && !advice.dialIn && (
            <button
              className="btn block secondary"
              style={{ marginTop: 12 }}
              disabled={markedFavorite}
              onClick={async () => {
                const shot = await shotRepo.get(savedShot.id);
                if (!shot) return;
                // מתכון אחד לכל פולים — מסירים סימון קודם
                const prev = shots.filter((s) => s.beanId === shot.beanId && s.favorite);
                for (const p of prev) await shotRepo.put({ ...p, favorite: false });
                await shotRepo.put({ ...shot, favorite: true });
                setMarkedFavorite(true);
              }}
            >
              {markedFavorite ? <><CheckIcon size={18} /> נשמר כמתכון עבור הפולים האלה</> : <><StarIcon size={18} /> שמור כמתכון — זה השוט שאליו אחזור</>}
            </button>
          )}

          <div className="btn-row">
            <button
              // כשהמתכון מוכן לאישור, הוא הפעולה הראשית במסך
              className={`btn ${advice.dialIn?.readyToConfirm && !dialInClosed ? 'secondary' : ''}`}
              style={{ flex: 1 }} onClick={() => navigate('home')}
            >
              סיום
            </button>
            <button
              className="btn secondary"
              onClick={() => {
                // שוט נוסף עם אותם פולים — איפוס תוצאות בלבד
                clearResults(); setQuick(false); setTypedDose(null);
                grindForRef.current = null; // הטחינה שבשדה שייכת לשוט שכבר נשמר
                setAdvice(null); setMultiVarWarning(null); setSavedShot(null); setMarkedFavorite(false);
                setBeanRecord(null); setThinking(false); setCelebrate(false);
                setDialInSession(null); setDialInClosed(null); setCloseFailed(false);
                computeRecommendation();
              }}
            >
              <CupIcon size={19} /> שוט נוסף
            </button>
          </div>
        </div>
      </div>
    );
  }

  return null;
}

async function checkOneVariable(shot: Shot, sessionId: string): Promise<string | null> {
  const sessionShots = await shotRepo.forSession(sessionId);
  const idx = sessionShots.findIndex((s) => s.id === shot.id);
  const prev = idx > 0 ? sessionShots[idx - 1] : null;
  if (!prev) return null;

  const changes: string[] = [];
  if (Math.abs(shot.grindSetting - prev.grindSetting) > 0.01) changes.push('דרגת טחינה');
  if (Math.abs(shot.doseGrams - prev.doseGrams) > 0.3) changes.push('מנת קפה');
  if (shot.yieldStopGrams && prev.yieldStopGrams
    && Math.abs(shot.yieldStopGrams - prev.yieldStopGrams) > 1) changes.push('נקודת העצירה');
  if (shot.machineTemp !== prev.machineTemp) changes.push('טמפרטורה');
  if (shot.basketType !== prev.basketType) changes.push('סלסלה');

  if (changes.length > 1) {
    return `שינית ${changes.length} משתנים בבת אחת (${changes.join(', ')}). בסשן כיול קשה לדעת מה השפיע — בשוט הבא שנה משתנה אחד בלבד.`;
  }
  return null;
}

function BrewStep({
  recommendation, beanName, onDone,
}: {
  recommendation: ShotRecommendation;
  beanName: string;
  onDone: (seconds: number) => void;
}) {
  const [running, setRunning] = useState(false);
  // מעבר לשלב החליטה: פוקוס לכותרת כדי שהשלב יוכרז ומשתמש מקלדת לא יישאר על כפתור שנעלם
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => { headingRef.current?.focus(); }, []);
  // elapsed נמדד ברציפות (כולל שברירי שנייה) כדי שהטבעת תזרום חלק,
  // לא בקפיצות של שנייה. הספרות מעוגלות רק בתצוגה.
  const [elapsed, setElapsed] = useState(0);
  const startRef = useRef(0);
  const vibratedRef = useRef({ enter: false, exceed: false });

  const targetMin = recommendation.brewTimeSecMin;
  const targetMax = recommendation.brewTimeSecMax;

  useEffect(() => {
    if (!running) return;
    let raf = 0;
    const loop = () => {
      const sec = (Date.now() - startRef.current) / 1000;
      setElapsed(sec);
      // רטט (אנדרואיד) + צפצוף (עובד גם באייפון, שם אין רטט בדפדפן)
      if (sec >= targetMin && !vibratedRef.current.enter) {
        vibratedRef.current.enter = true;
        navigator.vibrate?.(120);
        beep(1, 880); // צפצוף יחיד — נכנסת לחלון היעד
      }
      if (sec > targetMax && !vibratedRef.current.exceed) {
        vibratedRef.current.exceed = true;
        navigator.vibrate?.([90, 70, 90]);
        beep(2, 660); // צפצוף כפול נמוך — חלון היעד חלף
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [running, targetMin, targetMax]);

  // Wake Lock: המסך לא נכבה בזמן שהטיימר רץ (נתמך באייפון מ-iOS 16.4).
  // הנעילה משתחררת אוטומטית כשהטאב מוסתר — לכן נרכשת מחדש בחזרה אליו.
  useEffect(() => {
    if (!running || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let active = true;
    const acquire = () => {
      if (lock && !lock.released) return;
      navigator.wakeLock.request('screen')
        .then((l) => {
          if (active) lock = l;
          else void l.release().catch(() => {});
        })
        .catch(() => { /* נדחה (חיסכון בסוללה וכו') — ממשיכים בלי */ });
    };
    acquire();
    const onVisible = () => {
      if (document.visibilityState === 'visible') acquire();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVisible);
      void lock?.release().catch(() => {});
    };
  }, [running]);


  // טבעת התקדמות: הסקאלה עד יעד-מקסימום + מרווח קטן
  const ringMax = targetMax + 8;
  const R = 88;
  const CIRC = 2 * Math.PI * R;
  const progress = Math.min(elapsed / ringMax, 1);
  const zoneStart = (targetMin / ringMax) * CIRC;
  const zoneLen = ((targetMax - targetMin) / ringMax) * CIRC;
  const inZone = elapsed >= targetMin && elapsed <= targetMax;
  const overZone = elapsed > targetMax;
  const progressColor = overZone ? 'var(--bad)' : inZone ? 'var(--good)' : 'var(--accent-strong)';
  // delight: הטבעת "מתרגשת" (זוהר פועם) בזמן שאתה בחלון היעד,
  // ופועמת פעם אחת ("בול!") אם עצרת בדיוק בתוכו.
  const zoneActive = running && inZone;
  const stoppedInZone = !running && elapsed >= targetMin && elapsed <= targetMax;

  // לחיצה על מרכז הטבעת: התחלה ← עצירה ← איפוס והתחלה מחדש
  function toggleTimer() {
    if (running) {
      setRunning(false);
      return;
    }
    ensureAudio(); // הפעלת אודיו מתוך מחוות המשתמש — דרישת iOS
    startRef.current = Date.now();
    setElapsed(0);
    vibratedRef.current = { enter: false, exceed: false };
    setRunning(true);
  }

  return (
    <div>
      <LargeTitle ref={headingRef}>חליטה</LargeTitle>
      {/* היעדים מעל הטיימר: מביטים בהם עם היד על המכונה, בלי לגלול */}
      <div className="card">
        <RecipeRow dose={recommendation.doseGrams} stop={recommendation.stopAtGrams} cup={recommendation.yieldGrams} />
        <div className="verify-row" style={{ marginBottom: 0 }}>
          <div className="verify-tile">
            <span className="verify-label">שניות</span>
            <span className="verify-value"><Range from={targetMin} to={targetMax} /></span>
          </div>
          {recommendation.grindSetting !== null && (
            <div className="verify-tile">
              <span className="verify-label">טחינה</span>
              <span className="verify-value">{recommendation.grindSetting}</span>
            </div>
          )}
          <div className="verify-tile">
            <span className="verify-label">יחס</span>
            <span className="verify-value">1:{recommendation.ratio.toFixed(1)}</span>
          </div>
          {recommendation.machineTemp !== 'medium' && (
            <div className="verify-tile">
              <span className="verify-label">טמפרטורה</span>
              <span className="verify-value">{TEMP_LABELS[recommendation.machineTemp]}</span>
            </div>
          )}
        </div>
      </div>

        <div
          className={`timer-ring-wrap ${zoneActive ? 'zone-active' : ''} ${stoppedInZone ? 'zone-hit' : ''}`}
          dir="ltr"
        >
          <svg viewBox="0 0 220 220" className="timer-ring">
            {/* מסילה */}
            <circle cx="110" cy="110" r={R} fill="none" stroke="var(--bg-elevated)" strokeWidth="11" />
            {/* אזור היעד */}
            <circle
              cx="110" cy="110" r={R} fill="none"
              stroke="var(--good)" strokeOpacity="0.6" strokeWidth="11"
              strokeDasharray={`${zoneLen} ${CIRC - zoneLen}`}
              strokeDashoffset={-zoneStart}
              transform="rotate(-90 110 110)"
            />
            {/* התקדמות */}
            <circle
              cx="110" cy="110" r={R} fill="none"
              stroke={progressColor} strokeWidth="11" strokeLinecap="round"
              strokeDasharray={`${progress * CIRC} ${CIRC}`}
              transform="rotate(-90 110 110)"
              style={{ transition: 'stroke 0.3s' }}
            />
          </svg>
          {/* כפתור ההפעלה בתוך הטבעת */}
          <button
            className="timer-center glass"
            onClick={toggleTimer}
            aria-label={running ? 'עצור טיימר' : 'התחל טיימר'}
          >
            {!running && elapsed === 0 ? (
              <>
                <svg className="timer-center-icon" viewBox="0 0 100 100" width="52" height="52" aria-hidden="true">
                  <polygon points="34,24 78,50 34,76" fill="currentColor" />
                </svg>
                <span className="timer-center-hint">התחל</span>
              </>
            ) : (
              <>
                <span
                  className="timer-display"
                  style={overZone && running ? { color: 'var(--bad)' } : inZone && running ? { color: 'var(--good)' } : undefined}
                >
                  {elapsed.toFixed(1)}
                </span>
                <span className="timer-center-hint">{running ? 'עצור' : 'מהתחלה'}</span>
              </>
            )}
          </button>
        </div>
      <p className="muted timer-note">
        {!running && elapsed === 0 && 'הקשת הירוקה היא חלון היעד'}
        {running && !inZone && !overZone && 'בדרך לחלון היעד…'}
        {running && inZone && 'בתוך חלון היעד!'}
        {running && overZone && 'חלון היעד חלף — שקול לעצור'}
        {!running && elapsed > 0 && `נעצר על ${elapsed.toFixed(1)} שניות`}
      </p>
      <button className={`btn block ${elapsed > 0 ? '' : 'secondary'}`} style={{ marginBottom: 14 }} onClick={() => onDone(Math.round(elapsed))}>
        {elapsed > 0 ? 'השוט מוכן, לתוצאות' : 'דלג והזן זמן ידנית'}
      </button>

      <div className="card">
        <h2>למה ככה</h2>
        <p className="muted small" style={{ marginTop: 0 }}>{beanName}</p>
        <p className="muted small" style={{ marginTop: 8 }}>
          {recommendationConfidence(recommendation)}
        </p>
        {recommendation.reasons.length > 0 && (
          <>
            {/* השורה הראשית תמיד גלויה — השאר מתקפל */}
            <p className="muted small" style={{ margin: '4px 0' }}>{isolateRanges(recommendation.reasons[0])}</p>
            {recommendation.reasons.length > 1 && (
              <details className="why-details">
                <summary>למה ההמלצה הזו? ({recommendation.reasons.length - 1})</summary>
                {recommendation.reasons.slice(1).map((r, i) => (
                  <p key={i} className="muted small" style={{ margin: '4px 0' }}>{isolateRanges(r)}</p>
                ))}
              </details>
            )}
          </>
        )}
        {recommendation.beanNotes.length > 0 && (
          <>
            <h3>הערות על הפולים</h3>
            {recommendation.beanNotes.map((n, i) => (
              <p key={i} className="small" style={{ margin: '4px 0', color: 'var(--text)' }}>{isolateRanges(n)}</p>
            ))}
          </>
        )}
      </div>
    </div>
  );
}

function QuickBagForm({ beanId, onCreated }: { beanId: string; onCreated: (bag: Bag) => void }) {
  const [roastDate, setRoastDate] = useState('');
  const [openDate, setOpenDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [weight, setWeight] = useState('250');
  const [price, setPrice] = useState('');

  return (
    <div style={{ marginBottom: 14 }}>
      <h3 style={{ marginTop: 0 }}>שקית חדשה לפולים האלה</h3>
      <div className="field-row">
        <Field label="תאריך קלייה (אם ידוע)">
          <input type="date" value={roastDate} onChange={(e) => setRoastDate(e.target.value)} />
        </Field>
        <Field label="תאריך פתיחת השקית">
          <input type="date" value={openDate} onChange={(e) => setOpenDate(e.target.value)} />
        </Field>
      </div>
      <div className="field-row">
        <Field label="משקל השקית (גרם)">
          <input type="number" inputMode="numeric" value={weight} onChange={(e) => setWeight(e.target.value)} />
        </Field>
        <Field label="מחיר (₪, לא חובה)">
          <input type="number" step="0.5" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
        </Field>
      </div>
      <button
        className="btn block"
        onClick={async () => {
          const bag = await bagRepo.create({
            beanId,
            roastDate: roastDate || null,
            openDate: openDate || null,
            price: price ? parseFloat(price) : null,
            weightGrams: parseInt(weight) || 250,
          });
          onCreated(bag);
        }}
      >
        <PlusIcon size={17} /> צור שקית
      </button>
    </div>
  );
}

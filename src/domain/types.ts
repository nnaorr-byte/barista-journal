// ===== ישויות הליבה של יומן הבריסטה =====
// כל ישות מקושרת ל-userId/machineId/grinderId כדי לאפשר בעתיד
// ריבוי משתמשים, מכונות ומטחנות בלי שינוי סכמה.

export type ID = string;

export interface UserProfile {
  id: ID;
  name: string;
  defaultDoseGrams: number; // ברירת מחדל 16
  doseRangeMin: number; // 15.8
  doseRangeMax: number; // 16.5
  preferredStopGrams?: number; // נקודת העצירה הקבועה. חסר = 28
  preferredTimeMinSec?: number; // חסר = 27
  preferredTimeMaxSec?: number; // חסר = 32
  createdAt: string; // ISO
}

export type MachineTempSetting = 'low' | 'medium' | 'high';

export interface Machine {
  id: ID;
  userId: ID;
  name: string; // "DeLonghi EC685"
  brand: string;
  model: string;
  defaultTemp: MachineTempSetting;
  portafilterTypes: string[]; // ["Bottomless", "Standard"]
  accessories: string[]; // ["WDT", "Tamper", "Puck Screen"]
  isDefault: boolean;
}

export type GrinderType = 'manual' | 'electric';

export interface Grinder {
  id: ID;
  userId: ID;
  name: string;
  type: GrinderType;
  scaleMin: number;
  scaleMax: number;
  scaleStep: number;
  dialResetAt?: string; // זמן ISO של השוט הראשון במספור החדש של החוגה
  isDefault: boolean;
}

export type RoastLevel = 'light' | 'light-medium' | 'medium' | 'medium-dark' | 'dark';

// איך נמדדת הטריות של הפולים האלה.
//   fresh — נקנו סמוך לקלייה. השעון הוא תאריך הקלייה, כמו תמיד.
//   aged  — נקנו כשכבר היו ישנים (Mauru נקלו 95 יום לפני הפתיחה). הגזים
//           כבר יצאו, ומה שנותר לשחוק הוא הארומטים — תהליך שמתחיל ברגע
//           שהשקית נפתחת. השעון הוא תאריך הפתיחה.
export type RoastType = 'fresh' | 'aged';

export interface Bean {
  id: ID;
  userId: ID;
  name: string;
  roastery: string; // בית קלייה
  originCountry: string;
  variety: string; // זן
  process: string; // Washed / Natural / Honey...
  roastLevel: RoastLevel;
  // חסר = פולים שנוצרו לפני שהשדה קיים. במקרה כזה הסוג נגזר אוטומטית
  // מהפער בין הקלייה לפתיחה, בדיוק כמו שהתנהג עד היום.
  roastType?: RoastType;
  notes: string;
  acceptedStopGrams?: number | null; // עצירה שאושרה לפולים האלה בלבד
  createdAt: string;
  archived: boolean;
}

export interface Bag {
  id: ID;
  beanId: ID;
  roastDate: string | null; // ISO date
  openDate: string | null;
  price: number | null; // ₪
  weightGrams: number; // משקל השקית
  finished: boolean;
  stopOfferDeclined?: boolean; // הצעת עצירה נדחתה — לא מציעים שוב בשקית הזו
  createdAt: string;
}

// --- שוט ---

export type TasteTag =
  | 'sour' // חמוץ
  | 'bitter' // מר
  | 'balanced' // מאוזן
  | 'sweet' // מתוק
  | 'dry' // יבש
  | 'watery' // מימי
  | 'flat' // חסר מתיקות — שטוח, בלי המתיקות שמאזנת (DIAL IN v2.0)
  | 'other';

// גלגל טעמים בהשראת SCA — שכבה נוספת מעל תגיות הטעם הבסיסיות

export type QualityLevel = 'poor' | 'ok' | 'good' | 'excellent';

export type Strength = 'thin' | 'right' | 'strong';
export type FlowSeen = 'even' | 'spurting' | 'one-sided';

export interface Shot {
  id: ID;
  userId: ID;
  machineId: ID;
  grinderId: ID;
  beanId: ID;
  bagId: ID;
  dialInSessionId: ID | null;
  createdAt: string; // ISO datetime

  doseGrams: number; // גרם נכנס
  yieldStopGrams?: number | null; // גרם בעצירה בפועל (לפני הטפטוף)
  yieldGrams: number; // גרם סופי בכוס, אחרי הטפטוף — הבסיס לכל החישובים
  brewTimeSec: number; // זמן חליטה
  grindSetting: number; // דרגת טחינה (ביחס למטחנה)
  machineTemp: MachineTempSetting;
  basketType: string; // סוג סלסלה
  portafilterType: string; // סוג פורטפילטר

  tasteTags: TasteTag[]; // רב-בחירה
  tasteOther: string;
  body: QualityLevel | null;
  crema: QualityLevel | null;
  strength?: Strength | null; // עוצמה שנטעמה, לא נמדדה
  flowSeen?: FlowSeen | null; // איך נראתה הזרימה
  aftertaste: QualityLevel | null;
  notes: string;
  rating: number; // 1-10
  // הדירוג המוחלט דחוס: 45 שוטים ראשונים נעו כולם בין 7 ל-10, ו-9 אחד
  // לא נבדל מ-9 אחר. ההשוואה לשוט הקודם תופסת הפרשים שהמספר מחמיץ.
  vsPrevious?: 'better' | 'same' | 'worse' | null;

  // ---- אמינות הרשומה ----
  // המוח סומך על היומן במאה אחוז, ולכן צריך דרך לומר לו "לא זה".
  //
  // excluded — השוט לא מייצג את הפולים האלה: מעבר פולים עם שאריות של
  // הקודמים במטחנה, ניסוי, טעות תיעוד. נשאר ביומן ומסומן, ולא נכנס לאף
  // חישוב (חלון יעד, המלצה, הזדקנות, ביקורת). הצריכה בגרמים כן נספרת —
  // הקפה הזה באמת יצא מהשקית.
  excluded?: boolean;
  excludedReason?: string;
  // choked — המכונה נחנקה: הזרימה נעצרה או ירדה לטפטוף. זמן החליטה של
  // שוט כזה חסר משמעות, ולכן גם הוא יוצא מהחישובים — אבל דרגת הטחינה
  // שלו היא המידע החשוב ביותר שיש: היא הקיר הדק של הפולים האלה.
  choked?: boolean;

  favorite?: boolean; // ⭐ מסומן כמתכון שמור
  aiAdvice?: AiAdvice | null; // ההמלצה שהמוח נתן על השוט הזה, כפי שנשמרה בזמן אמת
}

// ערכים נגזרים (מחושבים, לא נשמרים)
export function shotRatio(s: Pick<Shot, 'doseGrams' | 'yieldGrams'>): number {
  return s.doseGrams > 0 ? s.yieldGrams / s.doseGrams : 0;
}
export function shotFlowRate(s: Pick<Shot, 'yieldGrams' | 'brewTimeSec'>): number {
  return s.brewTimeSec > 0 ? s.yieldGrams / s.brewTimeSec : 0;
}

// --- המלצת מוח ה-AI (נשמרת עם כל שוט) ---

export interface AiTargets {
  doseGrams: number;
  yieldGrams: number;
  grindSetting: number;
  machineTemp?: MachineTempSetting; // יעד טמפרטורה (כשהמוח ממליץ לשנות אותה)
  stopGrams?: number; // איפה לעצור. חסר = המלצה של המנוע הישן
}

export interface AiAdvice {
  engineVersion?: number; // חסר = המנוע הישן
  tone: 'good' | 'warn' | 'bad' | 'info';
  lastShotSummary: string; // 1. סיכום השוט האחרון
  diagnosis: string; // 2. אבחון
  // yield, dose, prep, recipe — רק בהמלצות של המנוע הישן
  // stop, repeat, back — רק במנוע החדש
  changeKind: 'none' | 'grind' | 'yield' | 'dose' | 'temp' | 'prep' | 'recipe'
    | 'stop' | 'repeat' | 'back';
  changeLabel: string; // 3. השינוי היחיד
  instruction: string;
  targets: AiTargets; // הפרמטרים המומלצים לשוט הבא
  expectedResult: string; // 4. תוצאה צפויה
  confidencePct?: number; // רק במנוע הישן
  confidenceLevel?: 'high' | 'medium' | 'low'; // 5. רמת ביטחון במנוע החדש
  basis?: string[]; // המדידות שמאחורי ההמלצה
  stopOffer?: { from: number; to: number } | null; // מחכה לאישור של המשתמש
  confidenceReasons: string[];
  warnings: string[];
  recipeNote: string | null;
  reminder: string; // 6. תזכורת
  dialIn?: DialInState | null; // מלא רק כשההמלצה ניתנה בתוך תהליך כיול
  // סקאלת המטחנה שמולה חושבה ההמלצה. יעדי הטחינה מוצמדים לגבולות שלה,
  // ולכן המלצה שנשמרה מול סקאלה שהשתנתה מאז אינה תקפה — לא הטקסט
  // ("הגעת לקצה") ולא היעד המספרי. חסר = המלצה שנשמרה לפני שהחותם נוסף,
  // ונחשבת לא-תקפה כדי שתשוחזר מהנתונים הנוכחיים.
  grinderScale?: { min: number; max: number; step: number } | null;
}

// --- Dial-In Session ---

export type DialInStatus = 'active' | 'dialed-in' | 'abandoned';

// full    — פולים שלא הכרנו: התהליך המלא של DIAL IN v2.0.
// recheck — שקית נוספת של פולים שכבר כוילו: אותם שלבים, אבל נזרעים
//           מהמתכון השמור. רק תאריך הקלייה השתנה, לא הפולים.
export type DialInKind = 'full' | 'recheck';

export type DialInPhase =
  | 'window' // זרימה — טחינה עד שהזמן בטווח
  | 'taste' // טעם
  | 'sweet-spot' // רק בסשנים ישנים — השלב בוטל
  | 'confirm'; // שוט טוב אחד, או מתכון שמחכה לאישור

export interface DialInSession {
  id: ID;
  userId: ID;
  bagId: ID;
  status: DialInStatus;
  startedAt: string;
  completedAt: string | null;
  bestShotId: ID | null;
  // שדות הכיול המונחה. אופציונליים בכוונה: סשנים שנוצרו לפני DIAL IN v2.0
  // כבר יושבים ב-IndexedDB בלי השדות האלה, ונופלים לברירות המחדל.
  kind?: DialInKind;
  phase?: DialInPhase;
  targetYieldGrams?: number; // ה-Yield שאליו חוזרים כשמשנים טחינה
  lockedDoseGrams?: number; // Dose קפוא עד סוף הכיול (עיקרון הזהב 3)
  sweetSpotBestShotId?: ID | null; // הטוב ביותר עד כה בשלב הציד
}

// מצב הכיול אחרי השוט הזה. נשמר בתוך ההמלצה של כל שוט, ומשמש גם
// כמקור לעדכון ה-DialInSession — כך אין שני מקומות שמחזיקים את אותו מצב.
export interface DialInState {
  kind: DialInKind;
  phase: DialInPhase;
  phaseStep: 1 | 2 | 3 | 4; // במנוע החדש 1 עד 3
  phaseLabel: string;
  shotIndex: number; // כמה שוטים נעשו בסשן הזה, כולל הנוכחי
  readyToConfirm: boolean; // יש שוט טוב מספיק — אפשר לאשר את המתכון
  targetYieldGrams?: number; // רק במנוע הישן
  lockedDoseGrams: number;
  sweetSpotBestShotId?: ID | null; // רק במנוע הישן
}

// --- תמונות מצב אוטומטיות ---
// עותק מלא של כל הטבלאות, נשמר בתוך ה-IndexedDB עצמו. מגן מפני מחיקה
// בטעות, שחזור כושל או באג — לא מפני "נקה נתוני אתר" או איפוס מכשיר.
// להגנה מהאלה יש רק גיבוי חיצוני, ולכן שתי השכבות חיות זו לצד זו.
export interface DataSnapshot {
  id: ID;
  createdAt: string;
  shotCount: number;
  sizeBytes: number;
  payload: string; // JSON של קובץ הגיבוי — מחרוזת, לא אובייקט מקונן
}

// --- תחזוקה ---

export type MaintenanceKind = 'machine-backflush' | 'machine-descale' | 'grinder-clean';

export interface MaintenanceEvent {
  id: ID;
  userId: ID;
  kind: MaintenanceKind;
  equipmentId: ID; // machineId או grinderId
  performedAt: string; // ISO date
  notes: string;
}

export interface MaintenanceRule {
  kind: MaintenanceKind;
  label: string;
  intervalDays: number;
}

// --- המלצות ---

export interface ShotRecommendation {
  doseGrams: number;
  yieldGrams: number; // יעד סופי בכוס (אחרי טפטוף)
  stopAtGrams: number | null; // איפה לעצור בפועל — לפי הטפטוף הנמדד/משוער
  brewTimeSecMin: number;
  brewTimeSecMax: number;
  ratio: number;
  grindSetting: number | null; // null אם אין היסטוריה למטחנה
  machineTemp: MachineTempSetting;
  confidence: 'rules' | 'low' | 'medium' | 'high'; // כללי / 1-4 שוטים / 5-14 / 15+
  basedOnShots: number;
  reasons: string[]; // הסברים בעברית
  beanNotes: string[]; // הערות מהיסטוריה של הפולים האלה
}

export type ExtractionVerdict = 'under' | 'over' | 'balanced' | 'channeling' | 'unclear';

export interface CoachAdvice {
  verdict: ExtractionVerdict;
  verdictLabel: string;
  explanation: string; // למה הגענו למסקנה
  changeVariable: string; // המשתנה היחיד לשינוי
  changeInstruction: string; // מה בדיוק לעשות
  whyThisVariable: string;
  doNotChange: string[]; // מה לא לגעת בו
  nextShotPreview: string; // איך ייראה הניסיון הבא
  oneVariableReminder: string;
}

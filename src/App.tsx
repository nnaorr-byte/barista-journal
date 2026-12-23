import { Suspense, lazy, useEffect, useState } from 'react';
import { HomeScreen } from './ui/HomeScreen';
import { NewShotScreen } from './ui/NewShotScreen';
import { ShotsScreen } from './ui/ShotsScreen';
import { BeansScreen } from './ui/BeansScreen';
import { BeansBackground } from './ui/BeansBackground';
import { LargeTitle } from './ui/components';

// פיצול לפי מסך: בית, שוט חדש, יומן ופולים נטענים מיד (נתיב קריטי — נכנסים
// אליהם ישר מהניווט התחתון). הנתונים, הסיכום השבועי וההגדרות נטענים בעת
// הצורך, וכך הם יוצאים מהחבילה של הפתיחה הקרה. ה-service worker מקדים
// ומאחסן גם את ה-chunks האלה, כך שאחרי ההתקנה הראשונה המעבר מיידי.
const AnalyticsScreen = lazy(() =>
  import('./ui/AnalyticsScreen').then((m) => ({ default: m.AnalyticsScreen })));
const WeeklySummaryScreen = lazy(() =>
  import('./ui/WeeklySummaryScreen').then((m) => ({ default: m.WeeklySummaryScreen })));
const SettingsScreen = lazy(() =>
  import('./ui/SettingsScreen').then((m) => ({ default: m.SettingsScreen })));
import { BackIcon, BeanIcon, ChartIcon, CupIcon, HomeIcon, JournalIcon, SettingsIcon } from './ui/icons';
import type { CSSProperties, ReactNode } from 'react';

export type Screen = 'home' | 'new-shot' | 'shots' | 'beans' | 'dashboard' | 'settings' | 'weekly';

// ארבעת המסכים הקבועים בסרגל הצף. "שוט חדש" הוא כפתור נפרד לידו.
const TABS: { screen: Screen; icon: ReactNode; label: string }[] = [
  { screen: 'home', icon: <HomeIcon />, label: 'בית' },
  { screen: 'shots', icon: <JournalIcon />, label: 'יומן' },
  { screen: 'beans', icon: <BeanIcon />, label: 'פולים' },
  { screen: 'dashboard', icon: <ChartIcon />, label: 'נתונים' },
];

const TITLES: Record<Screen, string> = {
  home: 'בית',
  shots: 'יומן',
  beans: 'פולים',
  dashboard: 'נתונים',
  'new-shot': 'שוט חדש',
  weekly: 'סיכום שבועי',
  settings: 'הגדרות',
};

// מסכים שנכנסים אליהם ממסך אחר: כפתור חזרה במקום כפתור ההגדרות
const PUSHED: Screen[] = ['new-shot', 'weekly', 'settings'];

// מצב טעינה למסך מפוצל. שקט בכוונה: ה-chunk מקודם-אוחסן ב-service worker,
// כך שברוב המקרים הוא כלל לא נראה. שומר על גובה כדי שהעמוד לא יקפוץ.
function ScreenLoading() {
  return (
    <div className="card" role="status" aria-live="polite" style={{ minHeight: 140 }}>
      <p className="muted small" style={{ margin: 0 }}>טוען…</p>
    </div>
  );
}

export default function App() {
  const [screen, setScreenState] = useState<Screen>('home');
  const [theme, setTheme] = useState<'dark' | 'light'>(
    () => (localStorage.getItem('theme') as 'dark' | 'light') ?? 'dark',
  );

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('theme', theme);
    // צבע שורת הסטטוס (PWA/דפדפן) עוקב אחרי המצב הנוכחי
    document.querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', theme === 'dark' ? '#160d07' : '#f1e2cf');
  }, [theme]);

  // אינטגרציית כפתור Back: כל מסך נרשם ב-history של הדפדפן,
  // כך ש-Back (בדפדפן/אנדרואיד) חוזר מסך אחורה במקום לצאת מהאפליקציה.
  useEffect(() => {
    history.replaceState({ screen: 'home' }, '');
    const onPop = (e: PopStateEvent) => {
      const s = (e.state as { screen?: Screen } | null)?.screen;
      setScreenState(s ?? 'home');
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // ניווט קדימה — דוחף רשומת היסטוריה (לחיצה חוזרת על אותו מסך לא נרשמת).
  //
  // גלילה לראש העמוד בשני המקרים, מסיבות שונות:
  //   · אותו מסך — זו הפעולה עצמה. דפוס מוכר מסרגלי טאבים: הקשה על
  //     הפריט הפעיל מחזירה לראש. חלקה, כי המשתמש רואה את המסע.
  //   · מסך אחר — מסך חדש צריך להתחיל מלמעלה. בלי זה, מעבר מיומן גלול
  //     לבית נחת באמצע העמוד. מיידית, כי אין מה להראות בדרך.
  const scrollToTop = (smooth: boolean) => {
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: 0, behavior: smooth && !reduce ? 'smooth' : 'auto' });
  };

  const setScreen = (s: Screen) => {
    if (s === screen) {
      scrollToTop(true);
      return;
    }
    history.pushState({ screen: s }, '');
    setScreenState(s);
    scrollToTop(false);
  };

  // בראש העמוד רואים כותרת גדולה. בגלילה היא מתחלפת בכותרת קטנה בסרגל
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 36);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const pushed = PUSHED.includes(screen);
  const tab = TABS.findIndex((t) => t.screen === screen);

  return (
    <>
    <BeansBackground />
    <div className="app">
      <header className={`topbar ${scrolled ? 'scrolled' : ''}`}>
        {pushed && (
          <button className="round-btn glass" onClick={() => history.back()} aria-label="חזרה">
            <BackIcon />
          </button>
        )}
        <span className="bar-title" aria-hidden="true">{TITLES[screen]}</span>
        {!pushed && (
          <button className="round-btn glass" onClick={() => setScreen('settings')} aria-label="הגדרות">
            <SettingsIcon />
          </button>
        )}
      </header>

      {/* key על העטיפה מפעיל את אנימציית הכניסה בכל החלפת מסך */}
      <main key={screen} className="screen">
        {/* הבית והשוט החדש כותבים כותרת משלהם: ברכה, ושם השלב */}
        {screen !== 'home' && screen !== 'new-shot' && <LargeTitle>{TITLES[screen]}</LargeTitle>}
        {screen === 'home' && <HomeScreen navigate={setScreen} />}
        {screen === 'new-shot' && <NewShotScreen navigate={setScreen} />}
        {screen === 'shots' && <ShotsScreen />}
        {screen === 'beans' && <BeansScreen />}
        <Suspense fallback={<ScreenLoading />}>
          {/* עמוד הנתונים המאוחד — "מבט על" (הדשבורד) הוא קטגוריה בתוך הניתוח */}
          {screen === 'dashboard' && <AnalyticsScreen />}
          {/* סיכום שבועי — מסך צלילה מהבאנר בבית; Back מחזיר הביתה דרך ההיסטוריה */}
          {screen === 'weekly' && <WeeklySummaryScreen />}
          {screen === 'settings' && <SettingsScreen theme={theme} onTheme={setTheme} />}
        </Suspense>
      </main>

      {/* בזמן שוט אין סרגל: מסך אחד, משימה אחת, ובלי הקשה בטעות באמצע חליטה */}
      {screen !== 'new-shot' && (
        <nav className="bottom-nav" aria-label="ניווט ראשי">
          <div className="tabs glass">
            <i
              className={`lens ${tab < 0 ? 'off' : ''}`} aria-hidden="true"
              style={{ '--i': Math.max(0, tab) } as CSSProperties}
            />
            {TABS.map((t) => (
              <button
                key={t.screen}
                onClick={() => setScreen(t.screen)}
                aria-current={screen === t.screen ? 'page' : undefined}
              >
                {t.icon}
                {t.label}
              </button>
            ))}
          </div>
          <button className="nav-shot" onClick={() => setScreen('new-shot')} aria-label="שוט חדש">
            <CupIcon size={30} />
          </button>
        </nav>
      )}
    </div>
    </>
  );
}

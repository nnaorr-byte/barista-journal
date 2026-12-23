import { useCallback, useEffect, useRef } from 'react';
import type { PointerEvent, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { CloseIcon } from './icons';

// גיליון שעולה מלמטה, כמו באייפון. אפשר לתפוס אותו באמצע תנועה, לזרוק אותו
// למטה או להחזיר: הקפיץ מתחיל תמיד מהמקום שבו הגיליון נמצא ומהמהירות של האצבע.
//
// <dialog> נותן מיקוד כלוא, Esc ורקע שלא מגיב. הוא יושב בשכבה העליונה של
// הדפדפן, ולכן אנימציה של המסך שמתחתיו לא מזיזה אותו.

type Close = (after?: () => void) => void;

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function Sheet({ title, onClose, locked = false, children }: {
  title: string;
  onClose: () => void; // נקרא אחרי שהגיליון ירד, ואז ההורה מסיר אותו
  locked?: boolean; // טופס: נסגר רק מכפתור, כדי שהחלקה בטעות לא תמחק מה שהוקלד
  children: (close: Close) => ReactNode;
}) {
  const host = useRef<HTMLDialogElement>(null);
  const panel = useRef<HTMLElement>(null);
  const scrim = useRef<HTMLDivElement>(null);
  const m = useRef({ y: 0, h: 1, raf: 0, timer: 0, closing: false });
  const drag = useRef<{ offset: number; points: [number, number][] } | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const place = useCallback((y: number) => {
    m.current.y = y;
    if (panel.current) panel.current.style.transform = `translateY(${y}px)`;
    if (scrim.current) scrim.current.style.opacity = String(Math.max(0, Math.min(1, 1 - y / m.current.h)));
  }, []);

  const halt = useCallback(() => {
    cancelAnimationFrame(m.current.raf);
    clearTimeout(m.current.timer);
  }, []);

  const spring = useCallback((to: number, velocity: number, damping: number, done?: () => void) => {
    const s = m.current;
    halt();
    const finish = () => {
      halt();
      place(to);
      done?.();
    };
    if (reduced() || document.hidden) {
      finish();
      return;
    }
    // הקפיץ נרגע תוך כחצי שנייה. אם הדפדפן הפסיק לצייר פריימים (טאב ברקע,
    // חיסכון בסוללה), השעון מסיים במקומו כדי שגיליון לא יישאר תקוע וחוסם
    s.timer = window.setTimeout(finish, 1000);
    const w = (2 * Math.PI) / 0.34;
    let v = velocity;
    let last = performance.now();
    const frame = (now: number) => {
      let left = Math.min(0.3, Math.max(0, (now - last) / 1000));
      last = now;
      let y = s.y;
      while (left > 0) {
        const dt = Math.min(0.008, left);
        left -= dt;
        v += (-w * w * (y - to) - 2 * damping * w * v) * dt;
        y += v * dt;
      }
      if (Math.abs(y - to) < 0.5 && Math.abs(v) < 10) {
        finish();
        return;
      }
      place(y);
      s.raf = requestAnimationFrame(frame);
    };
    s.raf = requestAnimationFrame(frame);
  }, [halt, place]);

  const dismiss = useCallback((after?: () => void, velocity = 0) => {
    const s = m.current;
    if (s.closing) return;
    s.closing = true;
    spring(s.h + 20, velocity, 1, () => {
      onCloseRef.current();
      after?.();
    });
  }, [spring]);

  useEffect(() => {
    const el = host.current;
    const s = m.current;
    if (!el || !panel.current) return;
    s.closing = false;
    if (!el.open) el.showModal();
    s.h = panel.current.offsetHeight;
    place(s.h);
    spring(0, 0, 1);
    const root = document.documentElement;
    const before = root.style.overflow;
    root.style.overflow = 'hidden';
    return () => {
      halt();
      root.style.overflow = before;
      el.close();
    };
  }, [halt, place, spring]);

  function onDown(e: PointerEvent<HTMLDivElement>) {
    if (m.current.closing || (e.target as Element).closest('button')) return;
    halt();
    e.currentTarget.setPointerCapture(e.pointerId);
    m.current.h = panel.current?.offsetHeight ?? m.current.h; // התוכן יכול לגדול אחרי הפתיחה
    drag.current = { offset: e.clientY - m.current.y, points: [[e.timeStamp, e.clientY]] };
  }

  function onMove(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d) return;
    d.points = [...d.points.slice(-4), [e.timeStamp, e.clientY]];
    const y = e.clientY - d.offset;
    const h = m.current.h;
    // מעבר לקצה הגיליון מתנגד בהדרגה. גיליון נעול מתנגד לשני הכיוונים
    const resist = (over: number) => (over * h * 0.55) / (h + 0.55 * Math.abs(over)) * 0.35;
    place(y < 0 || locked ? resist(y) : y);
  }

  function onUp() {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    const first = d.points[0];
    const last = d.points[d.points.length - 1];
    const v = last[0] > first[0] ? ((last[1] - first[1]) / (last[0] - first[0])) * 1000 : 0;
    // לאן התנועה הולכת, לא איפה האצבע עזבה
    const landing = m.current.y + v * 0.125;
    if (!locked && landing > m.current.h * 0.45) dismiss(undefined, v);
    else spring(0, locked ? 0 : v, 0.82);
  }

  return createPortal(
    <dialog
      ref={host}
      className="sheet-host"
      aria-label={title}
      onCancel={(e) => {
        // cancel עולה גם מבורר קבצים שבתוך הגיליון
        if (e.target !== e.currentTarget) return;
        e.preventDefault();
        dismiss();
      }}
    >
      <div ref={scrim} className="sheet-scrim" onClick={() => { if (!locked) dismiss(); }} />
      <section ref={panel} className="sheet">
        <div className="sheet-grab" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
          <button type="button" className="round-btn" aria-label="סגירה" onClick={() => dismiss()}>
            <CloseIcon size={20} />
          </button>
          <h2>{title}</h2>
        </div>
        <div className="sheet-body">{children(dismiss)}</div>
      </section>
    </dialog>,
    document.body,
  );
}

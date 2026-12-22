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
export function StopOffer({ offer, bean, bag, fixedStop, onAnswer }: {
  offer: { from: number; to: number };
  bean: Bean;
  bag: Bag;
  fixedStop: number; // העצירה הקבועה מההגדרות
  onAnswer?: (bean: Bean, bag: Bag) => void; // אחרי הכתיבה, עם הרשומות המעודכנות
}) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  // אחרי הצלחה הכפתורים נשארים נעולים: ההמלצה המעודכנת כבר בלי ההצעה
  async function answer(accept: boolean) {
    setBusy(true);
    setFailed(false);
    // חזרה לעצירה הקבועה נשמרת כ"אין עצירה מיוחדת", כדי שתעקוב אחרי ההגדרות
    const nextBean = accept
      ? { ...bean, acceptedStopGrams: offer.to === fixedStop ? null : offer.to }
      : bean;
    const nextBag = accept ? bag : { ...bag, stopOfferDeclined: true };
    try {
      if (accept) await beanRepo.put(nextBean);
      else await bagRepo.put(nextBag);
    } catch {
      setBusy(false);
      setFailed(true);
      return;
    }
    onAnswer?.(nextBean, nextBag);
  }

  return (
    <>
      <div className="btn-row">
        <button className="btn" style={{ flex: 1 }} disabled={busy} onClick={() => answer(true)}>
          עצור ב-{offer.to} גרם
        </button>
        <button className="btn secondary" disabled={busy} onClick={() => answer(false)}>
          השאר {offer.from}
        </button>
      </div>
      {failed && (
        <p className="small" role="alert" style={{ color: 'var(--bad)' }}>התשובה לא נשמרה. נסה שוב.</p>
      )}
    </>
  );
}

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

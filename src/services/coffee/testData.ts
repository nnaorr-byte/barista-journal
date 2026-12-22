import type { Bag, Bean, Grinder, Shot, UserProfile } from '../../domain/types';

// נתונים בדויים לבדיקות בלבד. לא מיובא מקוד האפליקציה.

export const user: UserProfile = {
  id: 'u', name: 'Test', defaultDoseGrams: 16, doseRangeMin: 15.8, doseRangeMax: 16.5,
  createdAt: '2026-01-01T00:00:00.000Z',
};
export const grinder: Grinder = {
  id: 'g', userId: 'u', name: 'Test', type: 'manual',
  scaleMin: 0, scaleMax: 40, scaleStep: 1, isDefault: true,
};
export const bean: Bean = {
  id: 'b', userId: 'u', name: 'Test', roastery: '', originCountry: '', variety: '', process: '',
  roastLevel: 'medium', notes: '', createdAt: '2026-01-01T00:00:00.000Z', archived: false,
};
export const bag: Bag = {
  id: 'bag', beanId: 'b', roastDate: null, openDate: null, price: null,
  weightGrams: 250, finished: false, createdAt: '2026-01-01T00:00:00.000Z',
};

// n קובע את הסדר בזמן: שוט אחד בכל יום
export function shot(n: number, over: Partial<Shot> = {}): Shot {
  return {
    id: `s${n}`, userId: 'u', machineId: 'm', grinderId: 'g', beanId: 'b', bagId: 'bag',
    dialInSessionId: null,
    createdAt: new Date(Date.UTC(2026, 0, 1 + n, 8)).toISOString(),
    doseGrams: 16, yieldStopGrams: 28, yieldGrams: 31.5, brewTimeSec: 29,
    grindSetting: 15, machineTemp: 'medium', basketType: 'IMS/מקצועית',
    portafilterType: 'Bottomless', tasteTags: [], tasteOther: '',
    body: null, crema: null, aftertaste: null, notes: '', rating: 6, ...over,
  };
}

// מטחנה שנלמדה בדיוק על 4 שניות לצעד, משקית אחרת של אותם פולים
export const learned4: Shot[] = [14, 15, 16, 14, 15, 16].map((grindSetting, i) =>
  shot(i, {
    id: `learn${i}`, bagId: 'old', grindSetting,
    brewTimeSec: 29 + (15 - grindSetting) * 4, tasteTags: ['sour'],
  }));

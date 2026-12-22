import { describe, expect, it } from 'vitest';
import { bean, shot } from './coffee/testData';
import { SHOT_HEADERS, shotRows } from './importExport';

describe('shotRows', () => {
  const cell = (over: Parameters<typeof shot>[1], header: string) =>
    shotRows([shot(1, over)], new Map([[bean.id, bean]]))[0][SHOT_HEADERS.indexOf(header)];
  it('has one cell for each header', () => {
    expect(shotRows([shot(1)], new Map())[0]).toHaveLength(SHOT_HEADERS.length);
  });
  it('takes flow from the stop weight, and leaves it empty without one', () => {
    const flow = SHOT_HEADERS.find((h) => h.startsWith('זרימה'))!;
    expect(cell({ brewTimeSec: 28 }, flow)).toBe(1);
    expect(cell({ yieldStopGrams: null }, flow)).toBe('');
  });
  it('exports strength and how the flow looked', () => {
    expect(cell({ strength: 'thin' }, 'עוצמה')).toBe('thin');
    expect(cell({ flowSeen: 'spurting' }, 'איך נראתה הזרימה')).toBe('spurting');
  });
});

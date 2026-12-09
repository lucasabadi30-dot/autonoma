import { describe, expect, it } from 'vitest';
import { DISPLAY_TZ, SCHEDULE_TZ, buenosAiresDate } from './dates.js';

describe('time zones', () => {
  it('schedule zone is an ICU canonical name (accepted by Trigger.dev)', () => {
    expect(Intl.supportedValuesOf('timeZone')).toContain(SCHEDULE_TZ);
  });

  it('schedule and display zones are the same zone', () => {
    const instants = [new Date('2026-01-15T02:30:00Z'), new Date('2026-07-15T02:30:00Z')];
    for (const d of instants) {
      const fmt = (timeZone: string) =>
        new Intl.DateTimeFormat('en-CA', {
          timeZone,
          dateStyle: 'short',
          timeStyle: 'long',
        }).format(d);
      expect(fmt(SCHEDULE_TZ)).toBe(fmt(DISPLAY_TZ));
    }
    expect(buenosAiresDate(new Date('2026-12-09T02:00:00Z'))).toBe('2026-12-08');
  });
});

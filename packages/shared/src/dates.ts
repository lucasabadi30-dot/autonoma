/** Store in UTC; display in Buenos Aires (PROMPT_MAESTRO §4). */
export const DISPLAY_TZ = 'America/Argentina/Buenos_Aires';

/**
 * Same zone under its ICU canonical name. Schedulers that validate against
 * `Intl.supportedValuesOf('timeZone')` (Trigger.dev) reject the IANA name above.
 */
export const SCHEDULE_TZ = 'America/Buenos_Aires';

export function formatInBuenosAires(d: Date, opts: Intl.DateTimeFormatOptions = {}): string {
  return new Intl.DateTimeFormat('es-AR', {
    timeZone: DISPLAY_TZ,
    dateStyle: 'short',
    timeStyle: 'short',
    ...opts,
  }).format(d);
}

/** Calendar date (YYYY-MM-DD) of an instant as seen in Buenos Aires. */
export function buenosAiresDate(d: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: DISPLAY_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
  return parts;
}

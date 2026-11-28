/** Kancode's calendar: days and months start in Finnish time. */
export const TIME_ZONE = 'Europe/Helsinki';

/** The time zone's offset from UTC at `ts`, in milliseconds. */
function zoneOffset(ts: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  }).formatToParts(ts);
  const get = (type: string) =>
    Number(parts.find(part => part.type === type)?.value ?? 0);
  const asUtc = Date.UTC(
    get('year'),
    get('month') - 1,
    get('day'),
    get('hour'),
    get('minute'),
    get('second')
  );
  return asUtc - Math.floor(ts / 1000) * 1000;
}

/** Midnight in the time zone on the given local date. */
function localMidnight(
  year: number,
  month: number,
  day: number,
  timeZone: string
): number {
  const guess = Date.UTC(year, month, day);
  return guess - zoneOffset(guess - zoneOffset(guess, timeZone), timeZone);
}

function localDate(ts: number, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  }).formatToParts(ts);
  const get = (type: string) =>
    Number(parts.find(part => part.type === type)?.value ?? 0);
  return { year: get('year'), month: get('month') - 1, day: get('day') };
}

/** Start of the day containing `ts`, in the time zone. */
export function startOfDay(ts: number, timeZone = TIME_ZONE): number {
  const { year, month, day } = localDate(ts, timeZone);
  return localMidnight(year, month, day, timeZone);
}

/** Start of the month containing `ts`, in the time zone. */
export function startOfMonth(ts: number, timeZone = TIME_ZONE): number {
  const { year, month } = localDate(ts, timeZone);
  return localMidnight(year, month, 1, timeZone);
}

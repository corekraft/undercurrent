const MINUTE_MS = 60_000;
const MINUTES_IN_HOUR = 60;
const HOURS_BEFORE_DAYS = 48;
const HOURS_IN_DAY = 24;

export function ageOf(asOf: string, now: Date): string {
  const minutes = Math.floor((now.getTime() - Date.parse(asOf)) / MINUTE_MS);
  if (Number.isNaN(minutes)) return 'unknown';
  if (minutes < 1) return 'just now';
  if (minutes < MINUTES_IN_HOUR) return `${String(minutes)} min ago`;
  const hours = Math.floor(minutes / MINUTES_IN_HOUR);
  if (hours < HOURS_BEFORE_DAYS) return `${String(hours)} h ago`;
  return `${String(Math.floor(hours / HOURS_IN_DAY))} d ago`;
}

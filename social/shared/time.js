// All dates a person sees are calendar days in the configured timezone.
export const DEFAULT_TZ = 'Europe/Amsterdam';
const cache = new Map();
function parts(date, tz) {
  let f = cache.get(tz);
  if (!f) cache.set(tz, f = new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short' }));
  return Object.fromEntries(f.formatToParts(new Date(date)).map(p => [p.type, p.value]));
}
export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const WEEKDAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export function dayOf(date = new Date(), tz = DEFAULT_TZ) { const p = parts(date, tz); return `${p.year}-${p.month}-${p.day}`; }
export function hourOf(date, tz = DEFAULT_TZ) { return Number(parts(date, tz).hour); }
export function weekdayOf(date, tz = DEFAULT_TZ) { return WEEKDAYS.indexOf(parts(date, tz).weekday); }
export function addDays(day, n) { const d = new Date(`${day}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
export function daysBetween(a, b) { return Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 864e5); }
export function dayWeekday(day) { return (new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7; }
export function listDays(start, end) { const out = []; for (let d = start; d <= end; d = addDays(d, 1)) out.push(d); return out; }
/** UTC instant of local midnight at the start of `day`. */
export function dayStart(day, tz = DEFAULT_TZ) {
  const guess = Date.parse(`${day}T00:00:00Z`);
  for (let h = -14; h <= 14; h++) for (const m of [0, 30]) {
    const t = guess + (h * 60 + m) * 6e4, p = parts(t, tz);
    if (`${p.year}-${p.month}-${p.day}` === day && p.hour === '00' && p.minute === '00') return t;
  }
  return guess;
}
export function monthRange(ym) {
  const [y, m] = ym.split('-').map(Number);
  return { start: `${ym}-01`, end: new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10) };
}

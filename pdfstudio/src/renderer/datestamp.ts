// "Date" tool: the text for a text box pre-filled with today's date, in the format the person picked.
// Pure functions (no page access) so the scripts/t-date-stamp.js test can load and check them.

export type DateFormat = 'mdy' | 'mdyy' | 'long' | 'iso' | 'dmy' | 'short';

export const DATE_FORMATS: { id: DateFormat; label: string }[] = [
  { id: 'mdy', label: 'MM/DD/YYYY' },
  { id: 'mdyy', label: 'M/D/YY' },
  { id: 'long', label: 'Month Dth, YYYY' },
  { id: 'iso', label: 'YYYY-MM-DD' },
  { id: 'dmy', label: 'DD/MM/YYYY' },
  { id: 'short', label: 'Mon D, YYYY' },
];
export const DEFAULT_DATE_FORMAT: DateFormat = 'mdy';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const pad = (n: number) => String(n).padStart(2, '0');

/** 1st, 2nd, 3rd, 4th ... 11th, 12th, 13th ... 21st, 22nd, 23rd ... 31st */
export function ordinal(n: number): string {
  const r100 = n % 100;
  if (r100 >= 11 && r100 <= 13) return `${n}th`;
  switch (n % 10) { case 1: return `${n}st`; case 2: return `${n}nd`; case 3: return `${n}rd`; default: return `${n}th`; }
}

/** Format a date (uses the computer's local day, month and year). */
export function formatDate(d: Date, fmt: DateFormat): string {
  const day = d.getDate(), mon = d.getMonth(), year = d.getFullYear();
  switch (fmt) {
    case 'mdyy': return `${mon + 1}/${day}/${pad(year % 100)}`;
    case 'long': return `${MONTHS[mon]} ${ordinal(day)}, ${year}`;
    case 'iso': return `${year}-${pad(mon + 1)}-${pad(day)}`;
    case 'dmy': return `${pad(day)}/${pad(mon + 1)}/${year}`;
    case 'short': return `${MONTHS[mon].slice(0, 3)} ${day}, ${year}`;
    case 'mdy': default: return `${pad(mon + 1)}/${pad(day)}/${year}`;
  }
}

const KEY = 'pdfstudio.dateFormat';
export function getDateFormat(): DateFormat {
  try { const v = localStorage.getItem(KEY); if (DATE_FORMATS.some((f) => f.id === v)) return v as DateFormat; } catch { /* none */ }
  return DEFAULT_DATE_FORMAT;
}
export function setDateFormat(f: DateFormat) { try { localStorage.setItem(KEY, f); } catch { /* none */ } }

/** The text to put in a new date box: today's date (read at the moment of placing) in the remembered format. */
export function todayText(now: Date = new Date()): string { return formatDate(now, getDateFormat()); }

/**
 * Today's date as 'YYYY-MM-DD' in the computer's own time zone (IST in the office).
 * `new Date().toISOString()` is UTC, which gives yesterday's date before 5:30 am IST.
 */
export const localIsoDate = (d: Date = new Date()): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

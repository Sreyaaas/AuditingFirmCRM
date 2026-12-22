import { currentFyRange } from './date';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const QUARTERS = ['Q1 (Apr-Jun)', 'Q2 (Jul-Sep)', 'Q3 (Oct-Dec)', 'Q4 (Jan-Mar)'];

/** 'Dec 2026', 'December 2026' or '2026-12' → '2026-12'. Anything else → null. */
export const periodToMonthKey = (period?: string | null): string | null => {
  const p = (period || '').trim();
  if (/^\d{4}-(0[1-9]|1[0-2])$/.test(p)) return p;
  const m = /^([A-Za-z]{3,9})\s+(\d{4})$/.exec(p);
  if (!m) return null;
  const idx = MONTHS.findIndex((x) => x.toLowerCase() === m[1].slice(0, 3).toLowerCase());
  return idx < 0 ? null : `${m[2]}-${String(idx + 1).padStart(2, '0')}`;
};

/** '2026-12' → 'Dec 2026', the way task periods are stored. */
export const monthKeyToPeriod = (key: string): string => {
  const [y, m] = key.split('-').map(Number);
  return `${MONTHS[(m || 1) - 1]} ${y}`;
};

/** Text used to sort any kind of period (month, quarter or year), oldest first. */
export const periodSortKey = (period?: string | null): string => {
  const month = periodToMonthKey(period);
  if (month) return month;
  const p = (period || '').trim();
  const q = /^Q([1-4]).*?(\d{4})?(?:-\d{2})?$/.exec(p);
  if (q) return q[2] ? `${q[2]}-Q${q[1]}` : `0000-Q${q[1]}`;
  const y = /(\d{4})/.exec(p);
  return y ? `${y[1]}-~` : `~${p}`;
};

/** Same period written two ways ('Dec 2026' and 'December 2026') counts as one. */
export const samePeriod = (a?: string | null, b?: string | null): boolean => {
  const ka = periodToMonthKey(a);
  const kb = periodToMonthKey(b);
  return ka && kb ? ka === kb : (a || '').trim().toLowerCase() === (b || '').trim().toLowerCase();
};

/** Adds the financial year to a quarter that was saved without one: 'Q3 (Oct-Dec)' → 'Q3 (Oct-Dec) 2026-27'. */
export const quarterWithYear = (period: string, financialYear?: string): string => {
  const p = period.trim();
  if (!/^Q[1-4]/.test(p) || /\d{4}/.test(p)) return p;
  const fy = /(\d{4}-\d{2})/.exec(financialYear || '')?.[1];
  return fy ? `${p} ${fy}` : p;
};

/** All four quarters of a financial year. */
export const quartersOfYear = (fy: string): string[] => QUARTERS.map((q) => `${q} ${fy}`);

/** The quarter whose returns are being filed now, i.e. the one that has just ended. */
export const lastEndedQuarter = (d = new Date()): string => {
  const inQuarter = new Date(d.getFullYear(), d.getMonth() - 3, 1);
  const idx = [3, 0, 1, 2][Math.floor(inQuarter.getMonth() / 3)];
  return `${QUARTERS[idx]} ${currentFyRange(inQuarter).fy}`;
};

/** Short tag for a period: 'Dec 2026' stays, 'Q3 (Oct-Dec) 2026-27' → 'Q3 2026-27'. */
export const periodTag = (period?: string | null): string => {
  const key = periodToMonthKey(period);
  if (key) return monthKeyToPeriod(key);
  return (period || '').replace(/\s*\([^)]*\)/, '').trim();
};

/** '2026-27' for a month, quarter or 'FY 2026-27' period; '' when the period does not say. */
export const financialYearOfPeriod = (period?: string | null): string => {
  const key = periodToMonthKey(period);
  if (key) {
    const [y, m] = key.split('-').map(Number);
    return currentFyRange(new Date(y, m - 1, 15)).fy;
  }
  return /(\d{4}-\d{2})\s*$/.exec((period || '').trim())?.[1] || '';
};

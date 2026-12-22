/**
 * Today's date as 'YYYY-MM-DD' in the computer's own time zone (IST in the office).
 * `new Date().toISOString()` is UTC, which gives yesterday's date before 5:30 am IST.
 */
export const localIsoDate = (d: Date = new Date()): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Indian Apr–Mar financial year and assessment year labels in IST. */
export const currentFyRange = (d: Date = new Date()) => {
  let y = d.getFullYear();
  let m = d.getMonth() + 1;
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
    }).formatToParts(d);
    y = Number(parts.find((p) => p.type === 'year')?.value) || y;
    m = Number(parts.find((p) => p.type === 'month')?.value) || m;
  } catch {}
  const fyStart = m >= 4 ? y : y - 1;
  const fy = `${fyStart}-${String((fyStart + 1) % 100).padStart(2, '0')}`;
  const prevFy = `${fyStart - 1}-${String(fyStart % 100).padStart(2, '0')}`;
  const ay = `${fyStart + 1}-${String((fyStart + 2) % 100).padStart(2, '0')}`;
  return {
    fyStart,
    fy, // e.g. '2026-27'
    prevFy,
    fyLabel: `FY ${fy}`, // e.g. 'FY 2026-27'
    ayLabel: `AY ${ay}`, // e.g. 'AY 2027-28'
    prevFyLabel: `FY ${prevFy}`, // e.g. 'FY 2025-26'
    prevAyLabel: `AY ${fy}`, // e.g. 'AY 2026-27' (for filing last FY's return)
  };
};

/** Converts e.g. '2025-26' or 'FY 2025-26' into 'AY 2026-27'. */
export const fyToAyLabel = (fy: string): string => {
  const m = /(\d{4})\s*[-–/]\s*(\d{2,4})/.exec(fy || '');
  if (!m) return fy.startsWith('AY') ? fy : `AY ${fy}`;
  const start = Number(m[1]) + 1;
  return `AY ${start}-${String((start + 1) % 100).padStart(2, '0')}`;
};

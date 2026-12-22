const PAN = /^[A-Z]{5}\d{4}[A-Z]$/;
const GSTIN = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const CODE = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

export const cleanId = (v?: string | null): string => (v || '').replace(/\s+/g, '').toUpperCase();

export const isValidPan = (v?: string | null): boolean => PAN.test(cleanId(v));

/** Checks the layout and the check digit, so a portal username is never mistaken for a GSTIN. */
export const isValidGstin = (v?: string | null): boolean => {
  const s = cleanId(v);
  if (!GSTIN.test(s)) return false;
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const product = CODE.indexOf(s[i]) * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(product / 36) + (product % 36);
  }
  return CODE[(36 - (sum % 36)) % 36] === s[14];
};

/** What a portal username tells us about the client: a GSTIN, a PAN, or neither. */
export const idsFromUsername = (username?: string | null): { gstin: string; pan: string } => {
  const s = cleanId(username);
  if (isValidGstin(s)) return { gstin: s, pan: s.slice(2, 12) };
  if (isValidPan(s)) return { gstin: '', pan: s };
  return { gstin: '', pan: '' };
};

import type { FilingStatus, ITRFiling } from '../types/crm';

/** Bookkeeping, MIS and audits are completed; returns are filed. */
export const doneStatus = (filingType: string): FilingStatus => (/account|bookkeep|\bmis\b|audit/i.test(filingType) && !/^itr/i.test(filingType) ? 'Completed' : 'Filed');

export const statusesFor = (filingType: string): FilingStatus[] => ['Docs Pending', 'In Progress', 'Under Review', 'Draft Ready', doneStatus(filingType)];

/** 'GSTR-1 (Sales)' → 'GSTR-1' */
export const shortReturn = (filingType: string): string => filingType.replace(/\s*\((sales|summary)\)/gi, '').trim();

/** Whether a return belongs to a service group ("GST", "TDS Payment", …) or is that exact return. */
export const matchService = (filingType: string, service?: string): boolean => {
  if (!service || service === 'All') return true;
  if (!filingType) return false;
  const f = filingType.toLowerCase();
  const s = service.toLowerCase();
  if (f === s) return true;
  // A named return ("GSTR-1 (Sales)", "TDS Return (26Q …)") matches only itself.
  if (/^gstr-?\d|^cmp-08$|^iff$/.test(s)) return shortReturn(f) === shortReturn(s);
  if (/\(2[467]q( -[^)]*)?\)/.test(s)) return f.includes(/2[467]q/.exec(s)![0]);
  if (s.startsWith('gst')) return /gst|cmp-08|\biff\b|qrmp/.test(f);
  if (s.includes('tds')) return /tds|2[467]q/.test(f);
  if (/^pf\b/.test(s)) return /\bpf\b|provident/.test(f) || (s.includes('esi') && /\besi\b/.test(f));
  if (/^esi\b/.test(s)) return /\besi\b/.test(f);
  if (/account|bookkeeping/.test(s)) return /account|bookkeeping/.test(f);
  if (/\bmis\b/.test(s)) return /\bmis\b/.test(f);
  return f.includes(s) || s.includes(f);
};

/** The groups on the Annual Compliance page. */
export const ANNUAL_GROUPS: { group: string; items: string[] }[] = [
  { group: 'Income Tax Return', items: ['Individual', 'Business', 'Tax Audit', 'Company'] },
  { group: 'Audit', items: ['Tax Audit', 'Statutory Audit', 'GSTR-9', 'GSTR-9C'] },
  { group: 'ROC Compliance', items: ['AOC 4 & MGT 7/7A', 'DPT-3'] },
];

/** Which one of the annual groups a return belongs to. Each return is in exactly one. */
export const annualGroupOf = (form: string): string => {
  const f = form.toLowerCase();
  if (f.startsWith('itr')) return 'Income Tax Return';
  if (/\broc\b|aoc|mgt|dpt/.test(f)) return 'ROC Compliance';
  if (/audit|3ca|3cb|3cd|gstr-9/.test(f)) return 'Audit';
  return 'Income Tax Return';
};

export const matchAnnual = (item: Pick<ITRFiling, 'itrForm' | 'entityType'>, group: string, sub = 'All'): boolean => {
  if (!group || group === 'All') return true;
  const f = (item.itrForm || '').toLowerCase();
  if (annualGroupOf(f) !== group) return false;
  if (!sub || sub === 'All') return true;
  const s = sub.toLowerCase();
  if (group === 'Income Tax Return') {
    const entity = (item.entityType || '').toLowerCase();
    // Named services say what they are; plain form numbers go by the form.
    if (/individual|business|audit|company/.test(f)) return f.includes(s);
    if (s === 'individual') return f === 'itr-1' || f === 'itr-2';
    if (s === 'business') return f === 'itr-3' || f === 'itr-4';
    if (s === 'company') return f === 'itr-6';
    return f === 'itr-5' || (f === 'itr-3' && entity !== 'individual' && entity !== 'proprietorship');
  }
  if (s === 'gstr-9') return f.includes('gstr-9') && !f.includes('gstr-9c');
  if (s === 'gstr-9c') return f.includes('gstr-9c');
  if (s.includes('statutory')) return f.includes('statutory');
  if (s.includes('tax audit')) return /tax audit|3ca|3cb|3cd/.test(f);
  if (s.includes('dpt')) return f.includes('dpt');
  return /aoc|mgt/.test(f) || (f.includes('roc') && !f.includes('dpt'));
};

/** The return to preselect in "New Task" or "Import Clients" for a chosen annual group. */
export const annualServiceFor = (group: string, sub: string): string | undefined => {
  if (group === 'Income Tax Return') return sub === 'All' ? 'ITR - Individual' : `ITR - ${sub}`;
  if (group === 'Audit') return sub === 'All' || sub === 'Tax Audit' ? 'Tax Audit (3CA/3CB-3CD)' : sub;
  if (group === 'ROC Compliance') return sub.includes('DPT') ? 'ROC (DPT-3)' : 'ROC (AOC-4 & MGT-7)';
  return undefined;
};

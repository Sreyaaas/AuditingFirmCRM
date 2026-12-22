import type { OfficeBillingEntry } from '../types/crm';
import { invoiceBalanceDueOf, invoicePaidOf, invoiceTotalOf, isDraftInvoice, nextMonthKey, normalizeEntityName } from './debtors';
import { periodToMonthKey } from './period';

export const INVOICE_SERVICES = ['GST', 'Income Tax', 'TDS', 'Audit', 'ROC', 'Accounting', 'Other'] as const;
export type InvoiceService = (typeof INVOICE_SERVICES)[number];

/** Sorts a description of work into the firm's service types. More specific names are tested first. */
export const serviceOf = (text?: string): InvoiceService => {
  const s = (text || '').toLowerCase();
  if (/audit|3c[abd]/.test(s)) return 'Audit';
  if (/\btds\b|\btcs\b|24q|26q|27q/.test(s)) return 'TDS';
  if (/gst|cmp-?\s?08|\biff\b|qrmp/.test(s)) return 'GST';
  if (/\bitr\b|itr-?\d|income\s*tax|\btax return\b/.test(s)) return 'Income Tax';
  if (/\broc\b|\bmca\b|aoc|mgt|dpt|incorporat|\bdir-?\d/.test(s)) return 'ROC';
  if (/account|book\s?keep|\bmis\b/.test(s)) return 'Accounting';
  return 'Other';
};

/** 'YYYY-MM' the invoice belongs to: its date, or its register month for old imported rows. */
export const invoiceMonthOf = (b: Pick<OfficeBillingEntry, 'date' | 'period'>): string =>
  /^\d{4}-\d{2}/.test(b.date || '') ? b.date.slice(0, 7) : /^\d{4}-\d{2}$/.test(b.period || '') ? b.period! : '';

/** Professional fees on an invoice split by service; an invoice can cover several. */
export const feesByService = (b: OfficeBillingEntry): Partial<Record<InvoiceService, number>> => {
  const fee = Number(b.professionalIncome) || 0;
  const lines = (b.lineItems || []).filter((l) => l.itemType !== 'expense' && Number(l.amount));
  const sum = lines.reduce((n, l) => n + Number(l.amount), 0);
  // Lines are only trusted when they add up to the fee that was billed.
  if (lines.length === 0 || Math.abs(sum - fee) > 0.5) return fee ? { [serviceOf(b.natureOfService)]: fee } : {};
  const out: Partial<Record<InvoiceService, number>> = {};
  for (const l of lines) {
    const direct = serviceOf(l.description);
    const svc = direct === 'Other' ? serviceOf(b.natureOfService) : direct;
    out[svc] = (out[svc] || 0) + Number(l.amount);
  }
  return out;
};

export const invoiceHasService = (b: OfficeBillingEntry, service: InvoiceService | 'all'): boolean =>
  service === 'all' || service in feesByService(b) || (!Object.keys(feesByService(b)).length && serviceOf(b.natureOfService) === service);

export interface MonthRange {
  from: string;
  to: string;
}

export const inRange = (b: Pick<OfficeBillingEntry, 'date' | 'period'>, range: MonthRange | null): boolean => {
  if (!range) return true;
  const m = invoiceMonthOf(b);
  return Boolean(m) && m >= range.from && m <= range.to;
};

export const previousMonthKey = (key: string): string => {
  const [y, m] = key.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
};

export interface InvoiceTotals {
  count: number;
  fees: number;
  expenses: number;
  billed: number;
  collected: number;
  outstanding: number;
  drafts: number;
  byService: { service: InvoiceService; fees: number; count: number }[];
}

/** Totals for a set of invoices. Drafts are counted but not added: they are not billed yet. */
export const invoiceTotals = (list: OfficeBillingEntry[]): InvoiceTotals => {
  const t: InvoiceTotals = { count: 0, fees: 0, expenses: 0, billed: 0, collected: 0, outstanding: 0, drafts: 0, byService: [] };
  const services = new Map<InvoiceService, { fees: number; count: number }>();
  for (const b of list) {
    if (isDraftInvoice(b)) {
      t.drafts += 1;
      continue;
    }
    t.count += 1;
    t.fees += Number(b.professionalIncome) || 0;
    t.expenses += Number(b.oopExpenses) || 0;
    t.billed += invoiceTotalOf(b);
    // An advance can be larger than the invoice; only the part that settles it is counted.
    t.collected += Math.min(invoiceTotalOf(b), invoicePaidOf(b) + (Number(b.advanceReceived) || 0));
    t.outstanding += invoiceBalanceDueOf(b);
    for (const [svc, fee] of Object.entries(feesByService(b)) as [InvoiceService, number][]) {
      const cur = services.get(svc) || { fees: 0, count: 0 };
      services.set(svc, { fees: cur.fees + fee, count: cur.count + 1 });
    }
  }
  const r = (n: number) => Math.round(n * 100) / 100;
  return {
    ...t,
    fees: r(t.fees),
    expenses: r(t.expenses),
    billed: r(t.billed),
    collected: r(t.collected),
    outstanding: r(t.outstanding),
    byService: Array.from(services, ([service, v]) => ({ service, fees: r(v.fees), count: v.count })).sort((a, b) => b.fees - a.fees),
  };
};

export interface MonthRow extends InvoiceTotals {
  month: string;
  serviceFees: number;
}

/** One row per month, newest first, with the fees of one service (e.g. GST) picked out. */
export const monthlySummary = (list: OfficeBillingEntry[], service: InvoiceService | 'all' = 'all'): MonthRow[] => {
  const months = new Map<string, OfficeBillingEntry[]>();
  for (const b of list) {
    const m = invoiceMonthOf(b);
    if (m) months.set(m, [...(months.get(m) || []), b]);
  }
  return Array.from(months, ([month, rows]) => {
    const totals = invoiceTotals(rows);
    const serviceFees = service === 'all' ? totals.fees : totals.byService.find((s) => s.service === service)?.fees || 0;
    return { month, serviceFees, ...totals };
  }).sort((a, b) => b.month.localeCompare(a.month));
};

/** Next free number for a prefix, given numbers already used. */
export const nextInvoiceNumber = (used: (string | undefined | null)[], prefix: string, atLeast = 1): string => {
  const highest = used.reduce((max, no) => {
    if (!no || !no.startsWith(prefix)) return max;
    const m = /(\d+)$/.exec(no);
    return m ? Math.max(max, parseInt(m[1], 10)) : max;
  }, atLeast - 1);
  return `${prefix}${String(highest + 1).padStart(4, '0')}`;
};

export const lastMonths = (current: string, count: number): MonthRange => {
  let from = current;
  for (let i = 1; i < count; i++) from = previousMonthKey(from);
  return { from, to: current };
};

export const yearToMonths = (fyStart: number): MonthRange => ({ from: `${fyStart}-04`, to: `${fyStart + 1}-03` });
export { nextMonthKey };

/** Every month named on an invoice: its filing month, its lines and its description. */
const monthsNamedOn = (b: OfficeBillingEntry): string[] => {
  const texts = [b.filingMonth, b.natureOfService, ...(b.lineItems || []).flatMap((l) => [l.month, l.description])];
  const found = texts.flatMap((t) => [periodToMonthKey(t), ...((t || '').match(/[A-Za-z]{3,9}\s+\d{4}/g) || []).map(periodToMonthKey)]);
  return Array.from(new Set(found.filter((m): m is string => Boolean(m))));
};

/**
 * Whether an invoice already bills a finished return: same client, same kind of work, same period.
 * An invoice that names no month is taken to cover the month it was made in and the one before.
 */
export const invoiceCoversWork = (b: OfficeBillingEntry, work: { clientId?: string; name: string; service: string; period: string }): boolean => {
  const sameClient = b.clientId && work.clientId ? b.clientId === work.clientId : normalizeEntityName(b.clientName) === normalizeEntityName(work.name);
  if (!sameClient) return false;
  const text = [b.natureOfService, b.filingMonth, ...(b.lineItems || []).map((l) => l.description)].join(' ').toLowerCase();
  const kind = serviceOf(work.service);
  if (kind === 'Other' ? !text.includes(work.service.toLowerCase().split(/[\s(]/)[0]) : !invoiceHasService(b, kind)) return false;

  const month = periodToMonthKey(work.period);
  if (month) {
    const named = monthsNamedOn(b);
    if (named.length > 0) return named.includes(month);
    const made = invoiceMonthOf(b);
    return made === month || made === nextMonthKey(month);
  }
  const quarter = /^Q[1-4]/.exec(work.period)?.[0].toLowerCase();
  if (quarter && /\bq[1-4]\b/.test(text) && !text.includes(quarter)) return false;
  // Years are written as the financial year or as the assessment year that follows it.
  const years = text.match(/\d{4}-\d{2}/g);
  const fy = Number(/(\d{4})/.exec(work.period)?.[1]);
  if (!years || !fy) return true;
  const label = (y: number) => `${y}-${String((y + 1) % 100).padStart(2, '0')}`;
  return years.includes(label(fy)) || (!quarter && years.includes(label(fy + 1)));
};

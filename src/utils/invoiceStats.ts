import type { OfficeBillingEntry } from '../types/crm';
import { invoiceBalanceDueOf, invoicePaidOf, invoiceTotalOf, isDraftInvoice, nextMonthKey, normalizeEntityName } from './debtors';
import { periodToMonthKey } from './period';

export const INVOICE_SERVICES = ['GST', 'Income Tax', 'TDS', 'Audit', 'ROC', 'Accounting', 'Other'] as const;
export type InvoiceService = (typeof INVOICE_SERVICES)[number];
export const serviceLabel = (s: InvoiceService): string => (s === 'Other' ? 'Others' : s);

/** Sorts a description of work into the firm's service types. More specific names are tested first. */
export const serviceOf = (text?: string): InvoiceService => {
  const s = (text || '').toLowerCase();
  // The office shortened its Tax / Statutory Audit template to "Professional fees for Tax".
  if (/audit|3c[abd]|^professional fees for tax$/.test(s.trim())) return 'Audit';
  if (/\btds\b|\btcs\b|24q|26q|27q|lower deduction/.test(s)) return 'TDS';
  if (/gst|cmp-?\s?08|\biff\b|qrmp|\brcm\b/.test(s)) return 'GST';
  if (/\bitr\b|itr-?\d|income\s*tax|self[\s-]*assessment|\btax return\b/.test(s)) return 'Income Tax';
  if (/\broc\b|\bmca\b|aoc|mgt|dpt|incorporat|\bdir-?\d|\bdin\b|director/.test(s)) return 'ROC';
  if (/account|book\s?keep|\bmis\b/.test(s)) return 'Accounting';
  return 'Other';
};

/** 'YYYY-MM' the invoice belongs to: its date, or its register month for old imported rows. */
export const invoiceMonthOf = (b: Pick<OfficeBillingEntry, 'date' | 'period'>): string =>
  /^\d{4}-\d{2}/.test(b.date || '') ? b.date.slice(0, 7) : /^\d{4}-\d{2}$/.test(b.period || '') ? b.period! : '';

/** A line that does not say what the work was ("Professional fees"). */
const isUnnamedLine = (text?: string): boolean => /^(professional\s+(fees?|charges?|services?)|fees?|services?)?$/i.test((text || '').trim());

/** The service of one fee line. Only a line that names no work takes the invoice's description. */
const lineService = (description: string | undefined, b: OfficeBillingEntry): InvoiceService =>
  isUnnamedLine(description) ? serviceOf(b.natureOfService) : serviceOf(description);

/** Professional fees on an invoice split by service; an invoice can cover several. */
export const feesByService = (b: OfficeBillingEntry): Partial<Record<InvoiceService, number>> => {
  const fee = Number(b.professionalIncome) || 0;
  const lines = (b.lineItems || []).filter((l) => l.itemType !== 'expense' && Number(l.amount));
  const sum = lines.reduce((n, l) => n + Number(l.amount), 0);
  // Lines are only trusted when they add up to the fee that was billed.
  if (lines.length === 0 || Math.abs(sum - fee) > 0.5) return fee ? { [serviceOf(b.natureOfService)]: fee } : {};
  const out: Partial<Record<InvoiceService, number>> = {};
  for (const l of lines) {
    const svc = lineService(l.description, b);
    out[svc] = (out[svc] || 0) + Number(l.amount);
  }
  return out;
};

/**
 * Out-of-pocket expenses split by service. An expense that names no service ("Challan payment")
 * belongs to the work on its invoice when that is all of one kind, and is "Other" when it is not.
 */
export const expensesByService = (b: OfficeBillingEntry): Partial<Record<InvoiceService, number>> => {
  const total = Number(b.oopExpenses) || 0;
  if (!total) return {};
  const work = Object.keys(feesByService(b)) as InvoiceService[];
  const usual: InvoiceService = work.length === 1 ? work[0] : work.length === 0 ? serviceOf(b.natureOfService) : 'Other';
  const lines = (b.lineItems || []).filter((l) => l.itemType === 'expense' && Number(l.amount));
  const sum = lines.reduce((n, l) => n + Number(l.amount), 0);
  if (lines.length === 0 || Math.abs(sum - total) > 0.5) return { [usual]: total };
  const out: Partial<Record<InvoiceService, number>> = {};
  for (const l of lines) {
    const direct = serviceOf(l.description);
    const svc = direct === 'Other' ? usual : direct;
    out[svc] = (out[svc] || 0) + Number(l.amount);
  }
  return out;
};

const hasFeeFor = (b: OfficeBillingEntry, service: InvoiceService): boolean => {
  const fees = feesByService(b);
  return service in fees || (!Object.keys(fees).length && serviceOf(b.natureOfService) === service);
};

export const invoiceHasService = (b: OfficeBillingEntry, service: InvoiceService | 'all'): boolean =>
  service === 'all' || hasFeeFor(b, service) || service in expensesByService(b);

/** What an invoice shows for one service: its own fees, expenses and work, without the other services on it. */
export const invoicePart = (b: OfficeBillingEntry, service: InvoiceService | 'all'): { fees: number; expenses: number; work: string } => {
  const whole = { fees: Number(b.professionalIncome) || 0, expenses: Number(b.oopExpenses) || 0, work: b.natureOfService || 'Professional fees' };
  if (service === 'all') return whole;
  const fees = feesByService(b)[service] || 0;
  const expenses = expensesByService(b)[service] || 0;
  if (fees === whole.fees && expenses === whole.expenses) return whole;
  const named = (b.lineItems || [])
    .filter((l) => (l.itemType === 'expense' ? !fees && serviceOf(l.description) === service : Number(l.amount) && lineService(l.description, b) === service))
    .map((l) => [l.description?.trim(), l.month?.trim() ? `(${l.month.trim()})` : ''].filter(Boolean).join(' '));
  return { fees, expenses, work: Array.from(new Set(named.filter(Boolean))).join(', ') || whole.work };
};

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
  /** `collected` and `due` are this service's share, by amount, of what was paid on each invoice. */
  byService: { service: InvoiceService; fees: number; expenses: number; collected: number; due: number; count: number }[];
}

/** Totals for a set of invoices. Drafts are counted but not added: they are not billed yet. */
export const invoiceTotals = (list: OfficeBillingEntry[]): InvoiceTotals => {
  const t: InvoiceTotals = { count: 0, fees: 0, expenses: 0, billed: 0, collected: 0, outstanding: 0, drafts: 0, byService: [] };
  const services = new Map<InvoiceService, { fees: number; expenses: number; collected: number; count: number }>();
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
    const total = invoiceTotalOf(b);
    const collected = Math.min(total, invoicePaidOf(b) + (Number(b.advanceReceived) || 0));
    t.collected += collected;
    t.outstanding += invoiceBalanceDueOf(b);
    const fees = feesByService(b);
    const expenses = expensesByService(b);
    const parts = Array.from(new Set([...Object.keys(fees), ...Object.keys(expenses)] as InvoiceService[]));
    let left = collected;
    parts.forEach((svc, i) => {
      const billed = (fees[svc] || 0) + (expenses[svc] || 0);
      // The last part takes what is left, so the shares always add up to what was paid.
      const share = i === parts.length - 1 ? left : total > 0 ? Math.round(((collected * billed) / total) * 100) / 100 : 0;
      left = Math.round((left - share) * 100) / 100;
      const cur = services.get(svc) || { fees: 0, expenses: 0, collected: 0, count: 0 };
      services.set(svc, { fees: cur.fees + (fees[svc] || 0), expenses: cur.expenses + (expenses[svc] || 0), collected: cur.collected + share, count: cur.count + 1 });
    });
  }
  const r = (n: number) => Math.round(n * 100) / 100;
  return {
    ...t,
    fees: r(t.fees),
    expenses: r(t.expenses),
    billed: r(t.billed),
    collected: r(t.collected),
    outstanding: r(t.outstanding),
    byService: Array.from(services, ([service, v]) => ({ service, fees: r(v.fees), expenses: r(v.expenses), collected: r(v.collected), due: r(v.fees + v.expenses - v.collected), count: v.count })).sort((a, b) => b.fees - a.fees),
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
  const text = [b.natureOfService, b.filingMonth, ...(b.lineItems || []).flatMap((l) => [l.description, l.month])].join(' ').toLowerCase();
  const kind = serviceOf(work.service);
  if (kind === 'Other' ? !text.includes(work.service.toLowerCase().split(/[\s(]/)[0]) : !hasFeeFor(b, kind)) return false;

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

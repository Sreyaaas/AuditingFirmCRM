import { describe, expect, it } from 'vitest';
import type { Client, DebtorRecord, OfficeBillingEntry } from '../../src/types/crm';
import { autoAdvanceDebtorsToIST, currentMonthKey, findClientForDebtor, findDebtorForBilling, findDebtorForClient } from '../../src/utils/debtors';
import { expensesByService, feesByService, invoiceHasService, invoicePart, invoiceTotals } from '../../src/utils/invoiceStats';
import { DEFAULT_INVOICE_SERVICE_TEMPLATES, startingServiceLine } from '../../src/services/firmConfigService';
import { serviceOf } from '../../src/utils/invoiceStats';

const client = (id: string, name: string, o: Partial<Client> = {}) => ({ id, clientCode: id, name, tradeName: name, status: 'Active', ...o }) as Client;
const account = (id: string, clientName: string, clientId?: string, currentBalance = 0) => ({ id, clientName, clientId, currentBalance, months: [] }) as unknown as DebtorRecord;
const line = (description: string, amount: number, itemType: 'service' | 'expense' = 'service', month = '') => ({ id: description + amount + month, description, amount, itemType, month });
const bill = (o: Partial<OfficeBillingEntry>): OfficeBillingEntry => ({ serialNo: 1, date: '2026-12-10', clientName: 'A', natureOfService: '', professionalIncome: 0, billingStatus: 'Billed', user: '', ...o }) as OfficeBillingEntry;

describe('which account belongs to a client', () => {
  // An account linked to the wrong client, beside the client's own account without a link.
  const north = client('c1', 'North Global');
  const accounts = [account('a-other', 'Builders Ltd', 'c1', 0), account('a-own', 'North Global', undefined, 3500)];

  it("uses the client's own account, not the wrongly linked one", () => {
    expect(findDebtorForClient(accounts, north)?.id).toBe('a-own');
    expect(findDebtorForBilling(accounts, [north], { clientId: 'c1', clientName: 'North Global' })?.currentBalance).toBe(3500);
    expect(findClientForDebtor([north], accounts[1], accounts)?.id).toBe('c1');
    expect(findClientForDebtor([north], accounts[0], accounts)).toBeUndefined();
  });
  it('is not affected by the order of the accounts', () => {
    expect(findDebtorForClient([...accounts].reverse(), north)?.id).toBe('a-own');
  });
  it('sorts out links that were shifted along several clients', () => {
    const list = [client('k', 'Kite'), client('f', 'Fern'), client('g1', 'Gold'), client('g2', 'Gold')];
    const shifted = [account('a-fern', 'Fern', 'k'), account('a-kite', 'Kite', 'g1'), account('a-gold', 'Gold', 'g2')];
    expect(list.map((c) => findDebtorForClient(shifted, c, list)?.id)).toEqual(['a-kite', 'a-fern', 'a-gold', 'a-gold']);
  });
  it('keeps a link when the account is only spelled differently', () => {
    const nazar = client('n', 'Garden Stores');
    const typo = [account('a', 'Gardne Stores', 'n')];
    expect(findDebtorForClient(typo, nazar, [nazar])?.id).toBe('a');
    expect(findClientForDebtor([nazar], typo[0], typo)?.id).toBe('n');
  });
  it("never shows another client's account, even when the client has none of its own", () => {
    const list = [client('x', 'New One'), client('y', 'Old One')];
    expect(findDebtorForClient([account('a', 'Old One', 'x')], list[0], list)).toBeUndefined();
    expect(findDebtorForClient([account('a', 'Old One', 'x')], list[1], list)?.id).toBe('a');
  });
  it('keeps two clients of the same name on their own accounts', () => {
    const list = [client('r1', 'Raj'), client('r2', 'Raj')];
    const own = [account('a1', 'Raj Stores', 'r1'), account('a2', 'Raj', 'r2')];
    expect(list.map((c) => findDebtorForClient(own, c, list)?.id)).toEqual(['a1', 'a2']);
  });
});

describe('opening a new month', () => {
  const now = currentMonthKey();
  const old = (id: string, month: string, opening: number) => ({ ...account(id, id, undefined, opening), months: [{ month, opening, received: 0, billed: 0 }] }) as DebtorRecord;
  it('brings forward an account that was missed, although the others already have the month', () => {
    const list = [old('ready', now, 100), old('missed', '2026-08', 700)];
    const r = autoAdvanceDebtorsToIST(list);
    expect(r.changed.map((d) => d.id)).toEqual(['missed']);
    expect(r.updated[0]).toBe(list[0]);
    const months = r.updated[1].months;
    expect(months[months.length - 1]).toMatchObject({ month: now, opening: 700, received: 0, billed: 0 });
    expect(r.updated[1].currentBalance).toBe(700);
    expect(autoAdvanceDebtorsToIST(r.updated).changed).toEqual([]);
  });
});

describe('one service on an invoice that covers several', () => {
  const GST = 'Professional fees for GST Compliance & Return Filing';
  const mixed = bill({
    professionalIncome: 9000,
    natureOfService: `Professional fees for Income Tax Return Filing, ${GST}`,
    lineItems: [line('Professional fees for Income Tax Return Filing', 4500), line(GST, 1500, 'service', 'August'), line(GST, 3000, 'service', 'September')],
  });
  it('shows only the GST work and fee under GST', () => {
    expect(invoicePart(mixed, 'GST')).toEqual({ fees: 4500, expenses: 0, work: `${GST} (August), ${GST} (September)` });
    expect(invoicePart(mixed, 'Income Tax').work).toBe('Professional fees for Income Tax Return Filing');
    expect(invoicePart(mixed, 'all').fees).toBe(9000);
  });
  it('does not count unrelated lines as GST because GST is also on the invoice', () => {
    const b = bill({ professionalIncome: 5000, natureOfService: 'GST Registration, K-Swift Registration', lineItems: [line('GST Registration', 3000), line('K-Swift Registration', 2000)] });
    expect(feesByService(b)).toEqual({ GST: 3000, Other: 2000 });
  });
  it('lets an unnamed line take the work of its invoice', () => {
    expect(feesByService(bill({ professionalIncome: 500, natureOfService: 'GSTR-3B', lineItems: [line('Professional fees', 500)] }))).toEqual({ GST: 500 });
  });
  it('splits expenses by service, and every rupee is counted once', () => {
    const b = { ...mixed, oopExpenses: 700, lineItems: [...mixed.lineItems!, line('GST Return Late Fee', 500, 'expense'), line('Courier', 200, 'expense')] };
    expect(expensesByService(b)).toEqual({ GST: 500, Other: 200 });
    expect(expensesByService(bill({ professionalIncome: 1, natureOfService: 'GSTR-1', oopExpenses: 90 }))).toEqual({ GST: 90 });
    expect(invoiceHasService(b, 'Other')).toBe(true);
    const t = invoiceTotals([b, mixed]);
    expect(t.byService.reduce((n, s) => n + s.fees, 0)).toBe(t.fees);
    expect(t.byService.reduce((n, s) => n + s.expenses, 0)).toBe(t.expenses);
  });
});

describe('money by service', () => {
  const two = (o: Partial<OfficeBillingEntry>) =>
    bill({ professionalIncome: 1000, natureOfService: 'x', lineItems: [line('GSTR-3B filing', 700), line('ITR filing', 300)], ...o });
  it('shares a part payment by amount and never loses a rupee', () => {
    const t = invoiceTotals([two({ billingStatus: 'Partially Paid', receivedAmount: 100.01 }), two({ billingStatus: 'Received', receivedAmount: 1000 }), two({})]);
    const sum = (k: 'collected' | 'due') => Math.round(t.byService.reduce((n, s) => n + s[k], 0) * 100) / 100;
    expect(sum('collected')).toBe(t.collected);
    expect(sum('due')).toBe(t.outstanding);
    expect(t.byService.find((s) => s.service === 'GST')).toMatchObject({ fees: 2100, collected: 770.01 });
  });
  it('counts an advance once, and leaves drafts out', () => {
    const t = invoiceTotals([two({ advanceReceived: 1500 }), two({ billingStatus: 'Pending' })]);
    expect(t.drafts).toBe(1);
    expect(t.byService.reduce((n, s) => n + s.collected, 0)).toBe(1000);
  });
  it('knows the office wording for tax paid on behalf of clients', () => {
    expect(['RCM on rent', 'Self Assessment tax paid', 'Professional fees for Tax', 'Rent agreement drafting'].map(serviceOf)).toEqual(['GST', 'Income Tax', 'Audit', 'Other']);
  });
});

describe('first line of a new invoice', () => {
  const T = DEFAULT_INVOICE_SERVICE_TEMPLATES;
  it('uses the office wording for the work the client has', () => {
    expect(startingServiceLine(T).description).toBe('Professional fees for GST Compliance & Return Filing');
    expect(startingServiceLine(T, { isRecurringGST: true, monthlyAuditFee: 1200 })).toMatchObject({ description: 'Professional fees for GST Compliance & Return Filing', amount: 1200 });
    expect(startingServiceLine(T, { isRecurringGST: false }).description).toBe('Professional fees for Income Tax Return Filing');
  });
  it('every office template is counted under a named service', () => {
    expect(T.map((t) => serviceOf(t.description))).toEqual(['GST', 'Accounting', 'TDS', 'Income Tax', 'Audit', 'ROC']);
  });
});

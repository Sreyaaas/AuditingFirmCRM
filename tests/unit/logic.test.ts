import { describe, expect, it } from 'vitest';
import type { Client, DebtorRecord, DscRecord, MasterDataRecord, MonthlyTask, OfficeBillingEntry, PortalCredential } from '../../src/types/crm';
import { daysUntil, groupByClientAndPeriod, inWorkView, isDone, isDueSoon, isOverdue, topPriority, byPriorityThenDue, workViewTabs } from '../../src/utils/work';
import { financialYearOfPeriod, lastEndedQuarter, monthKeyToPeriod, periodSortKey, periodTag, periodToMonthKey, quarterWithYear, samePeriod } from '../../src/utils/period';
import { idsFromUsername, isValidGstin, isValidPan } from '../../src/utils/identifiers';
import { feesByService, inRange, invoiceCoversWork, invoiceHasService, invoiceTotals, lastMonths, monthlySummary, nextInvoiceNumber, previousMonthKey, serviceOf } from '../../src/utils/invoiceStats';
import { dscState, findCredential } from '../../src/utils/credentials';
import { alreadyAdded, buildImportTasks, debtorCandidates, defaultDueDate, masterCandidates } from '../../src/utils/workImport';
import { invoiceBalanceDueOf, invoicePaidOf, mergeDebtorChange } from '../../src/utils/debtors';
import { currentFyRange, fyToAyLabel } from '../../src/utils/date';

const TODAY = new Date(2026, 11, 23);
const task = (o: Partial<MonthlyTask> = {}): MonthlyTask =>
  ({ id: 't', clientId: 'c1', clientName: 'Alpha', tradeName: 'Alpha', gstin: '', filingType: 'GSTR-1 (Sales)', category: 'monthly', period: 'Dec 2026', assignedStaffId: '', status: 'Docs Pending', dueDate: '2027-01-11', daysRemaining: 19, phone: '', lastUpdated: '', docsReceived: false, ...o }) as MonthlyTask;
const client = (o: Partial<Client> = {}): Client => ({ id: 'c1', clientCode: 'C-001', name: 'Alpha', tradeName: 'Alpha', gstin: '', pan: '', phone: '', status: 'Active', entityType: 'Individual', assignedStaffId: '', ...o }) as Client;
const bill = (o: Partial<OfficeBillingEntry> = {}): OfficeBillingEntry => ({ serialNo: 1, date: '2026-12-10', clientName: 'Alpha', natureOfService: 'GSTR-3B filing', professionalIncome: 1000, billingStatus: 'Billed', user: '', ...o });

describe('work status', () => {
  it('knows finished from open', () => {
    for (const s of ['Filed', 'Completed', 'Filed & e-Verified', 'Resolved']) expect(isDone(s)).toBe(true);
    for (const s of ['Docs Pending', 'In Progress', 'Under Review', 'Draft Ready', 'Overdue', '', undefined]) expect(isDone(s)).toBe(false);
  });
  it('counts whole days', () => {
    expect(daysUntil('2026-12-23', TODAY)).toBe(0);
    expect(daysUntil('2026-12-22', TODAY)).toBe(-1);
    expect(daysUntil('2027-01-01', TODAY)).toBe(9);
  });
  it('is overdue by date, never when filed', () => {
    expect(isOverdue({ status: 'In Progress', dueDate: '2020-01-01' })).toBe(true);
    expect(isOverdue({ status: 'Filed', dueDate: '2020-01-01' })).toBe(false);
    expect(isDueSoon({ status: 'In Progress', dueDate: '2020-01-01' }, 7)).toBe(false);
  });
  it('hides finished work from Open and keeps it in Completed', () => {
    const list = [task(), task({ status: 'Filed' }), task({ status: 'Under Review' })];
    expect(list.filter((t) => inWorkView(t, 'open'))).toHaveLength(2);
    expect(list.filter((t) => inWorkView(t, 'done'))).toHaveLength(1);
    expect(workViewTabs(list).find((t) => t.value === 'all')?.count).toBe(3);
  });
  it('sorts by priority and then due date', () => {
    const sorted = [{ dueDate: '2026-01-01' }, { priority: 'High', dueDate: '2026-05-01' }, { priority: 'Medium', dueDate: '2026-01-01' }, { priority: 'High', dueDate: '2026-02-01' }].sort(byPriorityThenDue);
    expect(sorted.map((s) => `${s.priority}${s.dueDate}`)).toEqual(['High2026-02-01', 'High2026-05-01', 'Medium2026-01-01', 'undefined2026-01-01']);
    expect(topPriority([{ priority: 'Medium' }, { priority: 'High' }, {}])).toBe('High');
  });
  it('keeps months of one client apart and never merges different clients', () => {
    const groups = groupByClientAndPeriod(
      [task({ id: '1' }), task({ id: '2', filingType: 'GSTR-3B (Summary)' }), task({ id: '3', period: 'Nov 2026' }), task({ id: '4', clientId: '', tradeName: '', clientName: '' }), task({ id: '5', clientId: '', tradeName: '', clientName: '' })],
      (p) => periodToMonthKey(p) || p
    );
    expect(groups.map((g) => g.tasks.length).sort()).toEqual([1, 1, 1, 2]);
  });
});

describe('periods', () => {
  it('reads months in every stored form', () => {
    for (const p of ['Dec 2026', 'December 2026', '2026-12', 'dec 2026']) expect(periodToMonthKey(p)).toBe('2026-12');
    for (const p of ['FY 2026-27', 'Q3 (Oct-Dec)', '', null, 'Foo 2026']) expect(periodToMonthKey(p)).toBeNull();
    expect(monthKeyToPeriod('2027-01')).toBe('Jan 2027');
    expect(samePeriod('Dec 2026', 'December 2026')).toBe(true);
  });
  it('sorts across years', () => {
    expect(periodSortKey('Jan 2027') > periodSortKey('Dec 2026')).toBe(true);
    expect(periodSortKey('Q1 (Apr-Jun) 2026-27') > periodSortKey('Q4 (Jan-Mar) 2025-26')).toBe(true);
  });
  it('picks the quarter just ended, with its year', () => {
    expect(lastEndedQuarter(new Date(2026, 11, 23))).toBe('Q2 (Jul-Sep) 2026-27');
    expect(lastEndedQuarter(new Date(2027, 0, 5))).toBe('Q3 (Oct-Dec) 2026-27');
    expect(lastEndedQuarter(new Date(2027, 3, 1))).toBe('Q4 (Jan-Mar) 2026-27');
    expect(quarterWithYear('Q3 (Oct-Dec)', 'FY 2026-27')).toBe('Q3 (Oct-Dec) 2026-27');
    expect(periodTag('Q3 (Oct-Dec) 2026-27')).toBe('Q3 2026-27');
  });
  it('knows the financial year of a period', () => {
    expect(financialYearOfPeriod('Mar 2027')).toBe('2026-27');
    expect(financialYearOfPeriod('Apr 2027')).toBe('2027-28');
    expect(financialYearOfPeriod('FY 2025-26')).toBe('2025-26');
    expect(financialYearOfPeriod('Week 2 (Dec 2026)')).toBe('');
    expect(currentFyRange(TODAY).prevFy).toBe('2025-26');
    expect(currentFyRange(new Date(2099, 5, 1)).fy).toBe('2099-00');
    expect(fyToAyLabel('FY 2025-26')).toBe('AY 2026-27');
  });
});

describe('identifiers', () => {
  it('accepts a real GSTIN and rejects a bad check digit or a username', () => {
    expect(isValidGstin('27AAPFU0939F1ZV')).toBe(true);
    expect(isValidGstin('27AAPFU0939F1ZA')).toBe(false);
    expect(isValidPan('AAPFU0939F')).toBe(true);
    expect(idsFromUsername('27aapfu0939f1zv')).toEqual({ gstin: '27AAPFU0939F1ZV', pan: 'AAPFU0939F' });
    expect(idsFromUsername('sinan_electricals')).toEqual({ gstin: '', pan: '' });
  });
});

describe('invoices', () => {
  it('sorts work into services', () => {
    const cases: Record<string, string> = { 'GSTR-3B filing': 'GST', 'TDS 26Q': 'TDS', 'ITR-4 filing': 'Income Tax', 'GST audit': 'Audit', 'AOC-4': 'ROC', 'Accounts writing': 'Accounting', 'PF registration': 'Other' };
    for (const [text, svc] of Object.entries(cases)) expect(serviceOf(text)).toBe(svc);
  });
  it('splits a mixed invoice by line, and falls back when the lines do not add up', () => {
    const lineItems = [{ id: '1', description: 'GSTR-1', amount: 600 }, { id: '2', description: 'TDS payment', amount: 400 }, { id: '3', description: 'Stamp paper', amount: 100, itemType: 'expense' as const }];
    expect(feesByService(bill({ lineItems }))).toEqual({ GST: 600, TDS: 400 });
    expect(feesByService(bill({ professionalIncome: 5000, lineItems }))).toEqual({ GST: 5000 });
    expect(invoiceHasService(bill({ lineItems }), 'TDS')).toBe(true);
    expect(invoiceHasService(bill({ lineItems }), 'ROC')).toBe(false);
  });
  it('adds up billed, collected and due, without drafts', () => {
    const draft = bill({ billingStatus: 'Pending', lineItems: [{ id: '1', description: 'x', amount: 1000 }] });
    const t = invoiceTotals([bill({ oopExpenses: 200, receivedAmount: 500, billingStatus: 'Partially Paid' }), bill({ billingStatus: 'Received' }), draft]);
    expect(t).toMatchObject({ count: 2, drafts: 1, fees: 2000, expenses: 200, billed: 2200, collected: 1500, outstanding: 700 });
    expect(t.billed).toBe(t.collected + t.outstanding);
  });
  it('treats a fully received invoice as paid even with no amount written', () => {
    const b = bill({ billingStatus: 'Received', receivedAmount: 0 });
    expect(invoicePaidOf(b)).toBe(1000);
    expect(invoiceBalanceDueOf(b)).toBe(0);
  });
  it('filters by month across a year end', () => {
    expect(previousMonthKey('2027-01')).toBe('2026-12');
    expect(lastMonths('2027-01', 3)).toEqual({ from: '2026-11', to: '2027-01' });
    expect(inRange(bill(), { from: '2026-12', to: '2026-12' })).toBe(true);
    expect(inRange(bill({ date: '2027-01-01' }), { from: '2026-12', to: '2026-12' })).toBe(false);
    expect(monthlySummary([bill(), bill({ date: '2026-11-02', natureOfService: 'ITR' })], 'GST').map((m) => [m.month, m.serviceFees, m.fees])).toEqual([['2026-12', 1000, 1000], ['2026-11', 0, 1000]]);
  });
  it('gives the next free number', () => {
    expect(nextInvoiceNumber(['SA/0009', 'SA/0011', 'OLD/0500', undefined], 'SA/')).toBe('SA/0012');
    expect(nextInvoiceNumber([], 'SA/', 40)).toBe('SA/0040');
  });
  it('finds the invoice that covers a return, only for the same month', () => {
    const work = { clientId: 'c1', name: 'Alpha', service: 'GSTR-1 (Sales)', period: 'Nov 2026' };
    expect(invoiceCoversWork(bill({ natureOfService: 'GSTR-1 — Nov 2026' }), work)).toBe(true);
    expect(invoiceCoversWork(bill({ natureOfService: 'GSTR-1 — Oct 2026' }), work)).toBe(false);
    expect(invoiceCoversWork(bill({ natureOfService: 'GST filing' }), work)).toBe(true);
    expect(invoiceCoversWork(bill({ natureOfService: 'GST filing', date: '2027-03-01' }), work)).toBe(false);
    expect(invoiceCoversWork(bill({ natureOfService: 'TDS — Nov 2026' }), work)).toBe(false);
    expect(invoiceCoversWork(bill({ clientName: 'Alpha Traders', natureOfService: 'GSTR-1 — Nov 2026' }), work)).toBe(false);
    const itr = { name: 'Alpha', service: 'ITR-4', period: 'FY 2025-26' };
    expect(invoiceCoversWork(bill({ natureOfService: 'ITR filing AY 2026-27' }), itr)).toBe(true);
    expect(invoiceCoversWork(bill({ natureOfService: 'ITR filing AY 2024-25' }), itr)).toBe(false);
  });
});

describe('debtor accounts', () => {
  const acc = (received: number, billed: number): DebtorRecord =>
    ({ id: 'd1', sNo: 1, clientName: 'Alpha', phone: '', entityType: '', assignedStaff: '', status: 'Pending', agingBucket: '0-30 Days', months: [{ month: '2026-12', opening: 1000, received, billed }], currentBalance: 1000 - received + billed }) as DebtorRecord;
  it('keeps money another person booked at the same time', () => {
    const merged = mergeDebtorChange(acc(0, 0), acc(0, 500), acc(300, 0));
    expect(merged.months[0]).toMatchObject({ received: 300, billed: 500 });
    expect(merged.currentBalance).toBe(1200);
  });
});

describe('passwords and DSC', () => {
  const cred = (o: Partial<PortalCredential>) => ({ id: '1', category: 'gst', clientName: 'Alpha', username: 'a1', ...o }) as PortalCredential;
  it('never guesses between two logins', () => {
    const list = [cred({ id: '1' }), cred({ id: '2', username: 'a2' })];
    expect(findCredential(list, { category: 'gst', clientName: ' alpha ', username: 'A2' })?.id).toBe('2');
    expect(findCredential(list, { category: 'gst', clientName: 'Alpha' })).toBeUndefined();
    expect(findCredential(list, { category: 'mca', clientName: 'Alpha', username: 'a1' })).toBeUndefined();
  });
  it('counts days left on a DSC', () => {
    const d = (validTill: string) => dscState({ validTill } as DscRecord, TODAY);
    expect(d('2026-12-22')).toMatchObject({ state: 'expired', days: -1 });
    expect(d('2026-12-23')).toMatchObject({ state: 'soon', text: 'Expires today' });
    expect(d('2027-01-22').state).toBe('soon');
    expect(d('2027-01-23').state).toBe('valid');
    expect(d('').state).toBe('unknown');
  });
});

describe('adding work in bulk', () => {
  const days = { gstr1: 11, gstr3b: 20, tds: 7 };
  it('sets the usual due dates', () => {
    expect(defaultDueDate('GSTR-1 (Sales)', 'monthly', 'Dec 2026', days)).toBe('2027-01-11');
    expect(defaultDueDate('TDS Payment', 'monthly', 'Mar 2027', days)).toBe('2027-04-30');
    expect(defaultDueDate('TDS Return (26Q - Non-Salary)', 'quarterly', 'Q3 (Oct-Dec) 2026-27', days)).toBe('2027-01-31');
    expect(defaultDueDate('TDS Return (24Q - Salary)', 'quarterly', 'Q4 (Jan-Mar) 2026-27', days)).toBe('2027-05-31');
    expect(defaultDueDate('ITR - Individual', 'annual', 'FY 2025-26', days)).toBe('2026-07-31');
    expect(defaultDueDate('GSTR-9', 'annual', 'FY 2025-26', days)).toBe('2026-12-31');
  });
  const plan = { category: 'monthly' as const, period: 'Dec 2026', services: [{ filingType: 'GSTR-1 (Sales)', dueDate: '2027-01-11' }, { filingType: 'GSTR-3B (Summary)', dueDate: '2027-01-20' }] };
  it('leaves out returns a client already has, and repeated clients', () => {
    const c2 = client({ id: 'c2', name: 'Beta', tradeName: 'Beta' });
    const made = buildImportTasks([client(), c2, c2], plan, [task({ period: 'December 2026' })]);
    expect(made.map((t) => `${t.tradeName} ${t.filingType}`)).toEqual(['Alpha GSTR-3B (Summary)', 'Beta GSTR-1 (Sales)', 'Beta GSTR-3B (Summary)']);
    expect(alreadyAdded([task()], { key: 'c1', name: 'Alpha', client: client() }, 'GSTR-1 (Sales)', 'Nov 2026')).toBe(false);
  });
  it('lists each person once and links those already in Clients', () => {
    const rec = (id: string, clientName: string, o = {}) => ({ id, category: 'monthly-gst', clientName, legalConstitution: '', effectiveFrom: '2026-10', periodValues: {}, ...o }) as MasterDataRecord;
    const list = masterCandidates([rec('1', 'Alpha'), rec('2', 'ALPHA '), rec('3', 'Gamma'), rec('4', 'Gone', { removedFrom: '2026-11' })], [client()], 'monthly-gst', 'Dec 2026');
    expect(list.map((c) => [c.name, Boolean(c.client)])).toEqual([['Alpha', true], ['Gamma', false]]);
    expect(debtorCandidates([{ clientName: 'Alpha', clientId: 'c1' } as DebtorRecord], [client({ status: 'Archived' })])).toHaveLength(0);
  });
});

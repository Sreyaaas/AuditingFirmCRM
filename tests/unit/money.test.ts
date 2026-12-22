import { describe, expect, it } from 'vitest';
import type { DebtorRecord, MasterDataRecord, OfficeBillingEntry } from '../../src/types/crm';
import { invoiceBalanceDueOf, invoicePaidOf, invoiceTotalOf, keepLaterMonths, recalcDebtor, setDebtorBalance } from '../../src/utils/debtors';
import { billInvoice, correctBalance, payInvoice, rebillInvoice, settleInvoices, unbillInvoice } from '../../src/utils/money';
import { mergeMasterChange } from '../../src/utils/masterData';

const account = (opening = 0, over: Partial<DebtorRecord> = {}): DebtorRecord =>
  recalcDebtor({
    sNo: 1, id: 'a1', clientId: 'c1', clientName: 'Sample One', phone: '', entityType: '', assignedStaff: '',
    months: [{ month: '2026-11', opening, received: 0, billed: 0 }, { month: '2026-12', opening, received: 0, billed: 0 }],
    currentBalance: opening, status: 'Pending', agingBucket: '0-30 Days', ...over,
  });
const invoice = (fees: number, over: Partial<OfficeBillingEntry> = {}): OfficeBillingEntry => ({
  id: 'i1', serialNo: 1, date: '2026-12-10', period: '2026-12', clientId: 'c1', debtorId: 'a1', clientName: 'Sample One', natureOfService: 'GST filing',
  professionalIncome: fees, oopExpenses: 0, billingStatus: 'Billed', user: '', invoiceNumber: 'SA/0001', ...over,
});
const billed = (d: DebtorRecord) => d.months.reduce((n, m) => n + m.billed, 0);

describe('invoices and the client balance', () => {
  it('billing, paying and deleting an invoice returns the balance to where it was', () => {
    const start = account(500);
    const inv = invoice(1000, { oopExpenses: 250.5 });
    const on = billInvoice(start, inv).account;
    expect(on.currentBalance).toBe(1750.5);
    const paid = payInvoice(inv, 400, {}, '2026-12-12').change.after;
    expect(paid.billingStatus).toBe('Partially Paid');
    const after = unbillInvoice({ ...on, ...recalcDebtor({ ...on, months: on.months.map((m) => (m.month === '2026-12' ? { ...m, received: 400 } : m)) }) }, paid);
    expect(after.currentBalance).toBe(500);
  });
  it('an advance the client had already paid is not counted twice, and comes back when the invoice is deleted', () => {
    const start = account(-300);
    const inv = invoice(1000, { advanceReceived: 500 });
    const res = billInvoice(start, inv);
    expect(res.advanceBooked).toBe(200);
    expect(res.account.currentBalance).toBe(500);
    expect(unbillInvoice(res.account, { ...inv, advanceBooked: res.advanceBooked }).currentBalance).toBe(-300);
  });
  it('adding an advance while editing uses the credit the client already had', () => {
    const inv = invoice(1000);
    const on = billInvoice(account(-300), inv).account; // owes 700
    const res = rebillInvoice(on, inv, { ...inv, advanceReceived: 500 }, 0);
    expect(res.advanceBooked).toBe(200);
    expect(res.account.currentBalance).toBe(500);
  });
  it('saving an invoice again without a change leaves the account as it was', () => {
    const inv = invoice(1000, { advanceReceived: 100 });
    const res = billInvoice(account(200), inv);
    const saved = { ...inv, advanceBooked: res.advanceBooked };
    expect(rebillInvoice(res.account, saved, saved, 0).account).toEqual(res.account);
  });
  it('moving an invoice to another month moves only its bill', () => {
    const inv = invoice(1000, { period: '2026-11', date: '2026-11-20' });
    const on = billInvoice(account(0), inv).account;
    const moved = rebillInvoice(on, inv, { ...inv, period: '2026-12', date: '2026-12-01' }, 0).account;
    expect(moved.months.map((m) => m.billed)).toEqual([0, 1000]);
    expect(moved.currentBalance).toBe(1000);
  });
  it('an invoice dated before the account began keeps the opening balance', () => {
    const res = billInvoice(account(500), invoice(1000, { period: '2026-08' })).account;
    expect(res.currentBalance).toBe(1500);
  });
  it('correcting a balance never changes what was billed or received', () => {
    const on = billInvoice(account(500), invoice(1000)).account;
    const fixed = setDebtorBalance(on, 900);
    expect(fixed.currentBalance).toBe(900);
    expect(billed(fixed)).toBe(billed(on));
    expect(correctBalance(on, -600, '2026-12').currentBalance).toBe(900);
  });
  it('a payment settles the oldest invoices first and never more than is due', () => {
    const list = [
      invoice(1000, { id: 'new', date: '2026-12-10', invoiceNumber: 'SA/0003' }),
      invoice(400, { id: 'old', date: '2026-10-10', invoiceNumber: 'SA/0001' }),
      invoice(300, { id: 'other', clientId: 'c2', debtorId: 'a2', clientName: 'Sample Two' }),
    ];
    const changes = settleInvoices(list, { debtor: account(1400), clientName: 'Sample One' }, 900, { mode: 'UPI' }, '2026-12-20');
    expect(changes.map((c) => [c.after.id, c.after.receivedAmount, c.after.billingStatus])).toEqual([
      ['old', 400, 'Received'],
      ['new', 500, 'Partially Paid'],
    ]);
  });
  it('balance = opening + invoices - payments through 400 random office days', () => {
    let seed = 7;
    const rnd = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
    for (let run = 0; run < 400; run++) {
      const opening = rnd(3) === 0 ? -rnd(800) : rnd(2000);
      let acc = account(opening);
      let list: OfficeBillingEntry[] = [];
      let extra = 0; // money received that is not on an invoice
      for (let step = 0; step < 12; step++) {
        const act = rnd(5);
        const target = list[rnd(Math.max(1, list.length))];
        if (act <= 1 || !target) {
          const inv = invoice(rnd(300000) / 100, { id: `i${run}-${step}`, oopExpenses: rnd(5000) / 100, advanceReceived: rnd(3) ? 0 : rnd(300), period: rnd(2) ? '2026-11' : '2026-12' });
          const res = billInvoice(acc, inv);
          acc = res.account;
          list.push({ ...inv, advanceBooked: res.advanceBooked });
        } else if (act === 2) {
          const amount = 1 + rnd(1500);
          const changes = settleInvoices(list, { debtor: acc, clientName: 'Sample One' }, amount, {}, '2026-12-20');
          const used = changes.reduce((n, c) => n + invoicePaidOf(c.after) - invoicePaidOf(c.before!), 0);
          extra += amount - used;
          list = list.map((b) => changes.find((c) => c.after.id === b.id)?.after || b);
          acc = recalcDebtor({ ...acc, months: acc.months.map((m) => (m.month === '2026-12' ? { ...m, received: m.received + amount } : m)) });
        } else if (act === 3) {
          const paid = invoicePaidOf(target);
          const next: OfficeBillingEntry = { ...target, professionalIncome: invoiceTotalOf(target) + 1 + rnd(500), oopExpenses: 0, billingStatus: paid > 0 ? 'Partially Paid' : 'Billed' };
          const res = rebillInvoice(acc, target, next, 0);
          acc = res.account;
          list = list.map((b) => (b.id === target.id ? { ...next, advanceBooked: res.advanceBooked } : b));
        } else {
          acc = unbillInvoice(acc, target);
          list = list.filter((b) => b.id !== target.id);
        }
        const expected = opening + list.reduce((n, b) => n + invoiceTotalOf(b) - invoicePaidOf(b) - (b.advanceBooked || 0), 0) - extra;
        expect(Math.abs(acc.currentBalance - expected)).toBeLessThan(0.05);
        expect(list.every((b) => invoiceBalanceDueOf(b) >= 0)).toBe(true);
      }
    }
  });
});

describe('shared editing and imports', () => {
  const row = (over: Partial<MasterDataRecord> = {}): MasterDataRecord =>
    ({ id: 'm1', clientName: 'Sample One', username: 'old', periodValues: { '2026-12': { fees: 100, taxPayable: 50 } }, ...over } as unknown as MasterDataRecord);

  it('keeps what a colleague changed on the same Master Data row', () => {
    const before = row();
    const mine = row({ periodValues: { '2026-12': { fees: 100, taxPayable: 75 } } as any });
    const theirs = row({ username: 'new', periodValues: { '2026-12': { fees: 120, taxPayable: 50 } } as any } as any);
    const merged = mergeMasterChange(before, mine, theirs) as any;
    expect(merged.username).toBe('new');
    expect(merged.periodValues['2026-12']).toMatchObject({ fees: 120, taxPayable: 75 });
  });

  it('does not replace a month a colleague already opened', () => {
    const before = row();
    const opened = row({ periodValues: { ...before.periodValues, '2027-01': { fees: 100, taxPayable: 0 } } as any });
    const fresh = row({ periodValues: { ...before.periodValues, '2027-01': { fees: 100, taxPayable: 999 } } as any });
    expect((mergeMasterChange(before, opened, fresh, true) as any).periodValues['2027-01'].taxPayable).toBe(999);
  });

  it('keeps months after the last one in an imported workbook and carries the balance into them', () => {
    const stored = billInvoice(account(1000), invoice(500));
    const imported = recalcDebtor({ ...account(0), months: [{ month: '2026-11', opening: 1000, received: 300, billed: 0 }] });
    const kept = keepLaterMonths(imported, (stored as any).account ?? stored);
    expect(kept.months.map((m) => m.month)).toEqual(['2026-11', '2026-12']);
    expect(kept.currentBalance).toBe(1200);
  });
});

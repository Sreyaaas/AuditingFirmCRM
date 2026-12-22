import type { Client, DebtorRecord, OfficeBillingEntry } from '../types/crm';
import {
  adjustBilling,
  adjustPayment,
  applyBilling,
  applyPayment,
  billingMatchesParty,
  collectMonths,
  currentMonthKey,
  invoiceBalanceDueOf,
  invoicePaidOf,
  invoiceTotalOf,
  isDraftInvoice,
  normalizeEntityName,
  setDebtorBalance,
} from './debtors';

/**
 * What each invoice action does to the client's account. Pure calculations: `saveMoney` runs them
 * on the newest copy of the account and saves the result together with the invoice.
 */
const round2 = (n: number): number => Math.round((Number(n) || 0) * 100) / 100;

/** The part of the advance this invoice itself added to the account. Older invoices: all of it. */
export const advanceBookedOf = (b: OfficeBillingEntry): number => round2(b.advanceBooked ?? b.advanceReceived ?? 0);

/** The month a payment on this invoice was recorded in: its paid month if the account has it, else the latest. */
export const paymentMonthOf = (inv: OfficeBillingEntry, account: DebtorRecord): string => {
  const paid = inv.paidDate?.slice(0, 7);
  if (paid && account.months.some((m) => m.month === paid)) return paid;
  return collectMonths([account]).pop() || currentMonthKey();
};

/**
 * Bills a new invoice. An advance the client had already paid shows as a credit on the account, so
 * only the part that is not there yet is recorded. `received` is all money taken on the spot.
 */
export const billInvoice = (account: DebtorRecord, inv: OfficeBillingEntry, received = 0): { account: DebtorRecord; advanceBooked: number } => {
  const month = inv.period || currentMonthKey();
  const credit = Math.max(0, -account.currentBalance);
  const advanceBooked = round2(Math.max(0, (Number(inv.advanceReceived) || 0) - credit));
  let next = applyBilling(account, invoiceTotalOf(inv), month);
  if (advanceBooked > 0) next = applyPayment(next, advanceBooked, month);
  if (received > 0) next = applyPayment(next, received, month);
  return { account: next, advanceBooked };
};

/** Takes an invoice, with the payments recorded on it, off the account. Drafts were never on it. */
export const unbillInvoice = (account: DebtorRecord, inv: OfficeBillingEntry): DebtorRecord => {
  if (isDraftInvoice(inv)) return account;
  const settled = round2(invoicePaidOf(inv) + advanceBookedOf(inv));
  const next = adjustBilling(account, -invoiceTotalOf(inv), inv.period);
  return settled > 0 ? adjustPayment(next, -settled, paymentMonthOf(inv, account)) : next;
};

/** Changes an invoice that is already on the account. `paidChange` is money added (or taken back). */
export const rebillInvoice = (
  account: DebtorRecord,
  before: OfficeBillingEntry,
  after: OfficeBillingEntry,
  paidChange: number
): { account: DebtorRecord; advanceBooked: number } => {
  const month = after.period || currentMonthKey();
  const oldMonth = before.period || month;
  const oldTotal = invoiceTotalOf(before);
  const newTotal = invoiceTotalOf(after);
  const oldBooked = advanceBookedOf(before);
  const oldAdvance = round2(before.advanceReceived || 0);
  const newAdvance = round2(after.advanceReceived || 0);
  let next = account;

  if (oldMonth !== month) next = applyBilling(adjustBilling(next, -oldTotal, oldMonth), newTotal, month);
  else if (newTotal !== oldTotal) next = adjustBilling(next, round2(newTotal - oldTotal), month);

  if (paidChange) next = adjustPayment(next, round2(paidChange), paidChange < 0 ? paymentMonthOf(before, account) : month);

  let advanceBooked = oldBooked;
  if (newAdvance !== oldAdvance) {
    // The credit the client had without this invoice.
    const credit = Math.max(0, -round2(account.currentBalance - oldTotal + invoicePaidOf(before) + oldBooked));
    advanceBooked = round2(Math.max(0, newAdvance - credit));
    if (advanceBooked !== oldBooked) next = adjustPayment(next, round2(advanceBooked - oldBooked), month);
  }
  return { account: next, advanceBooked };
};

/** Corrects the balance by the difference the user typed, on whatever the account holds now. */
export const correctBalance = (account: DebtorRecord, change: number, month: string): DebtorRecord =>
  change ? setDebtorBalance(account, round2(account.currentBalance + change), month) : account;

export interface PaymentDetails {
  mode?: string;
  bankAccount?: string;
  reference?: string;
}

export interface InvoiceChange {
  after: OfficeBillingEntry;
  before?: OfficeBillingEntry;
}

/** Records `amount` on one invoice (never more than is due on it). */
export const payInvoice = (inv: OfficeBillingEntry, amount: number, pay: PaymentDetails, today: string): { change: InvoiceChange; left: number } => {
  const due = invoiceBalanceDueOf(inv);
  const applied = round2(Math.min(amount, due));
  return {
    left: round2(amount - applied),
    change: {
      before: inv,
      after: {
        ...inv,
        receivedAmount: round2(invoicePaidOf(inv) + applied),
        billingStatus: round2(due - applied) === 0 ? 'Received' : 'Partially Paid',
        paymentMode: pay.mode || inv.paymentMode,
        bankAccount: pay.bankAccount || inv.bankAccount,
        paymentRef: pay.reference || inv.paymentRef,
        paidDate: today,
      },
    },
  };
};

/** Uses a payment on the client's unpaid invoices, oldest first. */
export const settleInvoices = (
  billings: OfficeBillingEntry[],
  party: { debtor?: DebtorRecord | null; client?: Client | null; clientName?: string },
  amount: number,
  pay: PaymentDetails,
  today: string,
  skipIds: (string | undefined)[] = []
): InvoiceChange[] => {
  const debtor = party.debtor || null;
  const client = party.client || null;
  const name = normalizeEntityName(party.clientName);
  const open = billings
    .filter(
      (b) =>
        !skipIds.includes(b.id) &&
        !isDraftInvoice(b) &&
        (billingMatchesParty(b, { debtor, client }) || (Boolean(name) && normalizeEntityName(b.clientName) === name)) &&
        invoiceBalanceDueOf(b) > 0
    )
    .sort((a, b) => (a.date || '').localeCompare(b.date || '') || (a.serialNo || 0) - (b.serialNo || 0));
  const changes: InvoiceChange[] = [];
  let left = round2(amount);
  for (const inv of open) {
    if (left <= 0) break;
    const paid = payInvoice(inv, left, pay, today);
    changes.push(paid.change);
    left = paid.left;
  }
  return changes;
};

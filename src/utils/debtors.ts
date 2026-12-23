import { Client, DebtAgingBucket, DebtStatus, DebtorMonth, DebtorRecord, OfficeBillingEntry, StaffMember } from '../types/crm';

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** '2026-11' → 'November 2026' (or 'Nov 2026' when short). */
export const monthLabel = (key: string, short = false): string => {
  const [y, m] = key.split('-').map(Number);
  const name = MONTH_NAMES[(m || 1) - 1] || key;
  return `${short ? name.slice(0, 3) : name} ${y}`;
};

/** Current calendar month in IST (Asia/Kolkata) as 'YYYY-MM'. */
export const currentMonthKey = (d = new Date()): string => {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
    }).formatToParts(d);
    const y = parts.find((p) => p.type === 'year')?.value;
    const m = parts.find((p) => p.type === 'month')?.value;
    if (y && m) return `${y}-${m}`;
  } catch {}
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

/** Next calendar month after a 'YYYY-MM' key. */
export const nextMonthKey = (key: string): string => {
  const [y, m] = key.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
};

const round2 = (n: number): number => Math.round((Number(n) || 0) * 100) / 100;

export const closingOf = (m: DebtorMonth): number => round2(m.opening - m.received + m.billed);

/** All month keys present across records, oldest first. */
export const collectMonths = (records: DebtorRecord[]): string[] =>
  Array.from(new Set(records.flatMap((r) => r.months.map((m) => m.month)))).sort();

export const monthOf = (record: DebtorRecord, key: string): DebtorMonth | undefined => record.months.find((m) => m.month === key);

/**
 * Age of an outstanding balance, measured by how many consecutive recent months
 * carried a balance without any payment received.
 */
const agingFor = (months: DebtorMonth[], balance: number): DebtAgingBucket => {
  if (balance <= 0) return '0-30 Days';
  let unpaid = 0;
  for (let i = months.length - 1; i >= 0; i--) {
    const m = months[i];
    if (m.received > 0) break;
    if (m.opening > 0 || m.billed > 0) unpaid++;
  }
  if (unpaid <= 1) return '0-30 Days';
  if (unpaid === 2) return '31-60 Days';
  if (unpaid === 3) return '61-90 Days';
  return '90+ Days';
};

/**
 * Re-derives every opening balance from the first month, then balance, status and ageing.
 * Keeps the record internally consistent after a payment or bill is posted.
 */
export const recalcDebtor = (record: DebtorRecord): DebtorRecord => {
  const months = [...record.months].sort((a, b) => a.month.localeCompare(b.month));
  for (let i = 1; i < months.length; i++) {
    months[i] = { ...months[i], opening: closingOf(months[i - 1]) };
  }
  const latest = months[months.length - 1];
  const rawBalance = latest ? closingOf(latest) : 0;
  const balance = Math.abs(rawBalance) < 0.005 ? 0 : rawBalance;
  const agingBucket = agingFor(months, balance);

  let status: DebtStatus;
  if (balance < 0) status = 'Advance';
  else if (balance === 0) status = 'Cleared';
  else if (latest && latest.received > 0) status = 'Partially Paid';
  else if (agingBucket === '0-30 Days') status = 'Pending';
  else status = 'Overdue';

  return { ...record, months, currentBalance: balance, status, agingBucket };
};

/** Ensures the record has an entry for `key`, carrying the previous closing forward.
 *  A month before the account began takes over its opening balance, so that is not lost. */
export const ensureMonth = (record: DebtorRecord, key: string): DebtorRecord => {
  if (record.months.some((m) => m.month === key)) return record;
  const sorted = [...record.months].sort((a, b) => a.month.localeCompare(b.month));
  const prior = [...sorted].reverse().find((m) => m.month < key);
  return {
    ...record,
    months: [...sorted, { month: key, opening: prior ? closingOf(prior) : sorted[0]?.opening || 0, received: 0, billed: 0 }].sort((a, b) =>
      a.month.localeCompare(b.month)
    ),
  };
};

/** Adds a payment to the given month (default: the record's latest month) and recalculates. */
export const applyPayment = (record: DebtorRecord, amount: number, key?: string): DebtorRecord => {
  const sorted = [...record.months].sort((a, b) => a.month.localeCompare(b.month));
  const target = key || sorted[sorted.length - 1]?.month || currentMonthKey();
  const withMonth = ensureMonth(record, target);
  return recalcDebtor({
    ...withMonth,
    months: withMonth.months.map((m) =>
      m.month === target ? { ...m, received: round2(Math.max(0, m.received + amount)) } : m
    ),
  });
};

/** Adds (or reverses, when negative) a bill in the given month and recalculates. */
export const applyBilling = (record: DebtorRecord, amount: number, key?: string): DebtorRecord => {
  const sorted = [...record.months].sort((a, b) => a.month.localeCompare(b.month));
  const target = key || sorted[sorted.length - 1]?.month || currentMonthKey();
  const withMonth = ensureMonth(record, target);
  return recalcDebtor({
    ...withMonth,
    months: withMonth.months.map((m) =>
      m.month === target ? { ...m, billed: round2(Math.max(0, m.billed + amount)) } : m
    ),
  });
};

/**
 * Takes `amount` off `field` without letting any month go below zero: first from the
 * preferred month, then from the latest month backwards. A payment is recorded in the month
 * it was received, which is often later than the invoice's month, so undoing it only in the
 * invoice's month would silently lose the reversal.
 */
const reverseAcrossMonths = (record: DebtorRecord, field: 'billed' | 'received', amount: number, preferred?: string): DebtorRecord => {
  let remaining = amount;
  const months = [...record.months].sort((a, b) => a.month.localeCompare(b.month));
  const order = [
    ...months.filter((m) => m.month === preferred),
    ...[...months].reverse().filter((m) => m.month !== preferred),
  ].map((m) => m.month);
  const next = new Map(months.map((m) => [m.month, { ...m }]));
  for (const key of order) {
    if (remaining <= 0) break;
    const m = next.get(key)!;
    const take = Math.min(m[field], remaining);
    m[field] = round2(m[field] - take);
    remaining = round2(remaining - take);
  }
  return recalcDebtor({ ...record, months: months.map((m) => next.get(m.month)!) });
};

/** Adjusts `billed` by a signed delta (e.g., on invoice edit or delete). */
export const adjustBilling = (record: DebtorRecord, delta: number, key?: string): DebtorRecord =>
  delta < 0 ? reverseAcrossMonths(record, 'billed', -delta, key) : applyBilling(record, delta, key);

/** Adjusts `received` by a signed delta (e.g., when reversing a deleted paid invoice). */
export const adjustPayment = (record: DebtorRecord, delta: number, key?: string): DebtorRecord =>
  delta < 0 ? reverseAcrossMonths(record, 'received', -delta, key) : applyPayment(record, delta, key);

/**
 * Updates a debtor record so its closing/current balance equals `targetBalance`
 * by correcting the first opening balance.
 * Billed and received stay as recorded, so the months always agree with the invoices.
 */
export const setDebtorBalance = (
  record: DebtorRecord,
  targetBalance: number,
  fallbackMonth = currentMonthKey()
): DebtorRecord => {
  const sorted = [...record.months].sort((a, b) => a.month.localeCompare(b.month));
  if (sorted.length === 0) {
    return recalcDebtor({
      ...record,
      months: [{ month: fallbackMonth, opening: targetBalance, received: 0, billed: 0 }],
    });
  }
  const change = round2(targetBalance - closingOf(recalcDebtor({ ...record, months: sorted }).months[sorted.length - 1]));
  return recalcDebtor({ ...record, months: sorted.map((m, i) => (i === 0 ? { ...m, opening: round2(m.opening + change) } : m)) });
};

export const normalizeEntityName = (value?: string): string =>
  (value || '').trim().replace(/\s+/g, ' ').toLowerCase();

type NamedClient = Pick<Client, 'id' | 'name' | 'tradeName'>;

const sameParty = (accountName: string, client: NamedClient): boolean => {
  const dn = normalizeEntityName(accountName);
  return Boolean(dn) && (dn === normalizeEntityName(client.tradeName) || dn === normalizeEntityName(client.name));
};

/**
 * Finds the account of a client. The saved link decides, unless it points at an account that is
 * clearly somebody else's while the client has an account under its own name. (In December 2026 new
 * clients overwrote older ones, which left accounts linked to the wrong client.) Pass `clients`
 * when they are known, so an account belonging to another client can be recognised.
 */
export const findDebtorForClient = (
  debtors: DebtorRecord[],
  client: NamedClient | null | undefined,
  clients: NamedClient[] = []
): DebtorRecord | undefined => {
  if (!client) return undefined;
  const linked = debtors.filter((d) => (d.clientId && d.clientId === client.id) || d.id === client.id);
  const own = linked.find((d) => sameParty(d.clientName, client));
  if (own) return own;
  const named =
    debtors.find((d) => normalizeEntityName(client.tradeName) && normalizeEntityName(d.clientName) === normalizeEntityName(client.tradeName)) ||
    debtors.find((d) => sameParty(d.clientName, client));
  if (linked.length === 0) return named;
  const othersAccount = clients.some((c) => c.id !== client.id && sameParty(linked[0].clientName, c));
  // No account in this client's name: keep the link (the name may be misspelt), but never use another client's account.
  if (!named) return othersAccount ? undefined : linked[0];
  // Both exist: an account called something else, and one with the client's exact name.
  const owner = named.clientId ? clients.find((c) => c.id === named.clientId) : undefined;
  if (!owner || !sameParty(named.clientName, owner)) return named;
  // The named account is properly held by another client of the same name.
  return othersAccount ? named : linked[0];
};

/** Finds the client an account belongs to. Pass `debtors` to ignore a link to a client whose own account is another one. */
export const findClientForDebtor = (
  clients: Client[],
  debtor: Pick<DebtorRecord, 'id' | 'clientId' | 'clientName'> | null | undefined,
  debtors?: DebtorRecord[]
): Client | undefined => {
  if (!debtor) return undefined;
  const linked = debtor.clientId ? clients.find((c) => c.id === debtor.clientId) : undefined;
  if (linked && sameParty(debtor.clientName, linked)) return linked;
  const named = clients.find((c) => sameParty(debtor.clientName, c));
  if (named) return named;
  if (linked && debtors) {
    const own = findDebtorForClient(debtors, linked, clients);
    if (own && own.id !== debtor.id) return undefined;
  }
  return linked;
};

/** Resolves a DebtorRecord from billing data across IDs and name/tradeName aliases. */
export const findDebtorForBilling = (
  debtors: DebtorRecord[],
  clients: Client[],
  ref: { debtorId?: string; clientId?: string; clientName?: string }
): DebtorRecord | undefined => {
  if (ref.debtorId) {
    const byDebId = debtors.find((d) => d.id === ref.debtorId);
    if (byDebId) return byDebId;
  }
  if (ref.clientId) {
    const client = clients.find((c) => c.id === ref.clientId);
    if (client) {
      const matched = findDebtorForClient(debtors, client, clients);
      if (matched) return matched;
    }
    const byClientId = debtors.find((d) => d.clientId === ref.clientId || d.id === ref.clientId);
    if (byClientId) return byClientId;
  }
  const nTarget = normalizeEntityName(ref.clientName);
  if (!nTarget) return undefined;
  const direct = debtors.find((d) => normalizeEntityName(d.clientName) === nTarget);
  if (direct) return direct;
  const matchedClient = clients.find(
    (c) => normalizeEntityName(c.tradeName) === nTarget || normalizeEntityName(c.name) === nTarget
  );
  return matchedClient ? findDebtorForClient(debtors, matchedClient, clients) : undefined;
};

/** Checks whether an OfficeBillingEntry belongs to a Client or DebtorRecord. */
export const billingMatchesParty = (
  b: OfficeBillingEntry,
  party: { client?: Client | null; debtor?: DebtorRecord | null }
): boolean => {
  const { client, debtor } = party;
  if (client && b.clientId) {
    if (b.clientId === client.id) return true;
    // Explicitly linked to a different client — do not fall through to name matching
    return false;
  }
  if (debtor && b.debtorId) {
    if (b.debtorId === debtor.id) return true;
    if (debtor.clientId && b.clientId && b.clientId === debtor.clientId) return true;
    // Explicitly linked to a different debtor — do not fall through to name matching
    if (!client) return false;
  }
  const bn = normalizeEntityName(b.clientName);
  if (!bn) return false;
  if (client) {
    if (bn === normalizeEntityName(client.tradeName) || bn === normalizeEntityName(client.name)) return true;
  }
  if (debtor && bn === normalizeEntityName(debtor.clientName)) return true;
  return false;
};

/** Builds a new DebtorRecord from a Client profile in the specified month. */
export const createDebtorFromClient = (
  client: Client,
  sNo: number,
  staffList: Pick<StaffMember, 'id' | 'name'>[],
  monthKey = currentMonthKey(),
  openingBalance = 0
): DebtorRecord => {
  const staffName = staffList.find((s) => s.id === client.assignedStaffId)?.name || '';
  return recalcDebtor({
    sNo,
    id: `deb-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    clientId: client.id,
    clientName: (client.tradeName || client.name).trim(),
    phone: client.phone || '',
    entityType: client.entityType || '',
    assignedStaff: staffName,
    months: [{ month: monthKey, opening: openingBalance, received: 0, billed: 0 }],
    currentBalance: openingBalance,
    status: openingBalance > 0 ? 'Pending' : 'Cleared',
    agingBucket: '0-30 Days',
  });
};

export const invoiceTotalOf = (b: Pick<OfficeBillingEntry, 'professionalIncome' | 'oopExpenses'>): number =>
  round2((Number(b.professionalIncome) || 0) + (Number(b.oopExpenses) || 0));

export const invoicePaidOf = (
  b: Pick<OfficeBillingEntry, 'professionalIncome' | 'oopExpenses' | 'advanceReceived' | 'receivedAmount' | 'billingStatus'>
): number => {
  const recorded = round2(Math.max(0, Number(b.receivedAmount) || 0));
  // Invoices imported from the office Excel say "Received" but carry no amount.
  if (b.billingStatus === 'Received') {
    return Math.max(recorded, round2(invoiceTotalOf(b) - (Number(b.advanceReceived) || 0)), 0);
  }
  return recorded;
};

export const invoiceBalanceDueOf = (
  b: Pick<OfficeBillingEntry, 'professionalIncome' | 'oopExpenses' | 'advanceReceived' | 'receivedAmount' | 'billingStatus'>
): number => {
  const total = invoiceTotalOf(b);
  const settled = (Number(b.advanceReceived) || 0) + invoicePaidOf(b);
  const due = round2(total - settled);
  return due < 0.005 ? 0 : due;
};

/**
 * Opens `key` on every account: the previous closing balance becomes the opening
 * balance, with nothing received or billed yet. Accounts that already have the month
 * are left as they are.
 */
export const startMonth = (records: DebtorRecord[], key: string): DebtorRecord[] =>
  records.map((r) => (r.months.some((m) => m.month === key) ? r : recalcDebtor(ensureMonth(r, key))));

/**
 * Automatically advances debtors to the current IST month if their latest month
 * is behind `currentMonthKey()`, stepping through any intermediate months so
 * opening/closing balances carry forward continuously.
 */
export const autoAdvanceDebtorsToIST = (
  records: DebtorRecord[]
): { updated: DebtorRecord[]; changed: DebtorRecord[]; currentKey: string } => {
  const currentKey = currentMonthKey();
  if (records.length === 0) return { updated: records, changed: [], currentKey };

  const months = collectMonths(records);
  let latest = months[months.length - 1];
  if (!latest || latest >= currentKey) {
    return { updated: records, changed: [], currentKey };
  }

  let nextList = records;
  let guard = 0;
  while (latest < currentKey && guard < 120) {
    latest = nextMonthKey(latest);
    nextList = startMonth(nextList, latest);
    guard++;
  }

  const changed = nextList.filter((r, i) => r !== records[i]);
  return { updated: nextList, changed, currentKey };
};

/**
 * A draft invoice made with "Generate invoices" on a compliance page: status Pending and
 * built from line items. Drafts are not yet in the client's balance.
 * Invoices imported from the office Excel can also say "Pending", but there it means
 * billed and unpaid — those are already in the balance, so they are not drafts.
 */
export const isDraftInvoice = (b: Pick<OfficeBillingEntry, 'billingStatus' | 'lineItems'>): boolean =>
  b.billingStatus === 'Pending' && Array.isArray(b.lineItems) && b.lineItems.length > 0;

/** An imported workbook replaces the months it contains; months started here after its last one are kept. */
export const keepLaterMonths = (imported: DebtorRecord, stored: DebtorRecord): DebtorRecord => {
  const last = collectMonths([imported]).pop() || '';
  const later = stored.months.filter((m) => m.month > last);
  return later.length > 0 ? recalcDebtor({ ...imported, months: [...imported.months, ...later] }) : imported;
};

/**
 * Applies one person's change to the newest copy of an account, instead of overwriting it.
 * `before` and `after` are the account as that person saw and changed it; `fresh` is what the
 * database holds now. Money another person booked in between is kept.
 */
export const mergeDebtorChange = (before: DebtorRecord, after: DebtorRecord, fresh: DebtorRecord): DebtorRecord => {
  const first = (r: DebtorRecord) => [...r.months].sort((a, b) => a.month.localeCompare(b.month))[0];
  let merged: DebtorRecord = { ...fresh };
  for (const key of ['clientId', 'clientName', 'phone', 'entityType', 'assignedStaff', 'sNo', 'lastReminderSent'] as const) {
    if (after[key] !== before[key]) (merged as any)[key] = after[key];
  }
  for (const m of after.months) merged = ensureMonth(merged, m.month);
  const months = merged.months.map((m) => {
    const a = after.months.find((x) => x.month === m.month);
    const b = before.months.find((x) => x.month === m.month);
    if (!a && !b) return m;
    return {
      ...m,
      billed: round2(Math.max(0, m.billed + (a?.billed || 0) - (b?.billed || 0))),
      received: round2(Math.max(0, m.received + (a?.received || 0) - (b?.received || 0))),
    };
  });
  // Later opening balances follow from the first month, so only that one can carry a correction.
  const openingChange = round2((first(after)?.opening || 0) - (first(before)?.opening || 0));
  if (openingChange && first(after)?.month === first(before)?.month) {
    const earliest = [...months].sort((x, y) => x.month.localeCompare(y.month))[0];
    earliest.opening = round2(earliest.opening + openingChange);
  }
  return recalcDebtor({ ...merged, months });
};

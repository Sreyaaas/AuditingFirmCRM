import React, { useEffect, useMemo, useState } from 'react';
import { ExternalLink, Eye, MessageSquare, MoreHorizontal, Plus, Printer, ReceiptText, Trash2, Users } from 'lucide-react';
import { Client, DebtorRecord, OfficeBillingEntry, MonthlyTask, ITRFiling } from '../types/crm';
import { FIRM_ONEDRIVE_ROOT_URL, FirmProfileSettings } from '../services/firmConfigService';
import {
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  IconButton,
  Menu,
  Metric,
  MetricGrid,
  PageHeader,
  Pagination,
  SearchInput,
  Select,
  TableCard,
  Tabs,
  cn,
  formatDate,
  formatINR,
} from './ui';
import { cleanWhatsAppPhone, sendToGroup, sendToIndividual, getClientPhoneOptions, PhoneRecipientOption } from '../utils/whatsapp';
import { SelectRecipientModal } from './SelectRecipientModal';
import { ReceivePaymentModal } from './ReceivePaymentModal';
import { currentMonthKey as istMonthKey, findDebtorForBilling, invoiceBalanceDueOf, invoicePaidOf, invoiceTotalOf, isDraftInvoice, monthLabel } from '../utils/debtors';
import { currentFyRange, localIsoDate } from '../utils/date';
import { exportBatchInvoicesPdf } from '../utils/invoicePdf';
import { isDone } from '../utils/work';
import {
  INVOICE_SERVICES,
  InvoiceService,
  MonthRange,
  inRange,
  invoiceCoversWork,
  invoiceHasService,
  invoiceMonthOf,
  invoicePart,
  invoiceTotals,
  lastMonths,
  monthlySummary,
  previousMonthKey,
  yearToMonths,
} from '../utils/invoiceStats';

interface InvoicesManagerProps {
  billings: OfficeBillingEntry[];
  clients: Client[];
  debtors: DebtorRecord[];
  monthlyTasks?: MonthlyTask[];
  quarterlyTasks?: MonthlyTask[];
  itrFilings?: ITRFiling[];
  firmProfile?: FirmProfileSettings;
  canEdit?: boolean;
  onOpenInvoiceModal: (clientOrDebtor?: Client | DebtorRecord | null, prefillBilling?: OfficeBillingEntry) => void;
  onReceivePayment?: (
    invoice: OfficeBillingEntry,
    amount: number,
    mode: string,
    reference?: string,
    bankAccount?: string
  ) => void | Promise<void>;
  onDeleteBilling?: (idOrInvoiceNo: string) => void;
  onBulkDeleteBillings?: (idsOrInvNos: string[]) => Promise<void> | void;
}

type PageTab = 'invoices' | 'months' | 'unbilled';
type PayFilter = 'all' | 'due' | 'paid' | 'draft';
const PAGE_SIZE = 50;

const keyOf = (b: OfficeBillingEntry) => b.id || b.invoiceNumber || `${b.period}-${b.serialNo}-${b.clientName}`;
const wordsOf = (q: string) => q.trim().toLowerCase().split(/\s+/).filter(Boolean);
const lower = (s?: string) => (s || '').trim().toLowerCase();

const payMatches = (b: OfficeBillingEntry, f: PayFilter): boolean => {
  if (f === 'all') return true;
  if (isDraftInvoice(b)) return f === 'draft';
  if (f === 'draft') return false;
  return f === 'due' ? invoiceBalanceDueOf(b) > 0 : invoiceBalanceDueOf(b) <= 0;
};

export const InvoicesManager: React.FC<InvoicesManagerProps> = ({
  billings,
  clients,
  debtors,
  monthlyTasks = [],
  quarterlyTasks = [],
  itrFilings = [],
  firmProfile,
  canEdit = true,
  onOpenInvoiceModal,
  onReceivePayment,
  onDeleteBilling,
  onBulkDeleteBillings,
}) => {
  const thisMonth = istMonthKey();
  const lastMonth = previousMonthKey(thisMonth);
  const { fyStart, fyLabel } = currentFyRange();

  const [tab, setTab] = useState<PageTab>('invoices');
  const [when, setWhen] = useState<string>('this-month');
  const [service, setService] = useState<InvoiceService | 'all'>('all');
  const [pay, setPay] = useState<PayFilter>('all');
  const [mode, setMode] = useState('all');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<string[]>([]);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [toDelete, setToDelete] = useState<OfficeBillingEntry | null>(null);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [paymentTarget, setPaymentTarget] = useState<OfficeBillingEntry | null>(null);
  const [recipientPicker, setRecipientPicker] = useState<{ entry: OfficeBillingEntry; options: PhoneRecipientOption[]; msg: string } | null>(null);

  useEffect(() => {
    setPage(1);
    setSelected([]);
  }, [tab, when, service, pay, mode, query]);

  const months = useMemo(() => Array.from(new Set(billings.map(invoiceMonthOf).filter(Boolean))).sort().reverse(), [billings]);
  const modes = useMemo(() => Array.from(new Set(billings.map((b) => (b.paymentMode || '').trim()).filter(Boolean))).sort(), [billings]);

  const range = useMemo((): MonthRange | null => {
    switch (when) {
      case 'all':
        return null;
      case 'this-month':
        return { from: thisMonth, to: thisMonth };
      case 'last-month':
        return { from: lastMonth, to: lastMonth };
      case 'last-3':
        return lastMonths(thisMonth, 3);
      case 'this-year':
        return yearToMonths(fyStart);
      case 'last-year':
        return yearToMonths(fyStart - 1);
      default:
        return { from: when, to: when };
    }
  }, [when, thisMonth, lastMonth, fyStart]);

  const inPeriod = useMemo(() => {
    const words = wordsOf(query);
    return billings.filter((b) => {
      if (!inRange(b, range) || !invoiceHasService(b, service)) return false;
      if (mode !== 'all' && (b.paymentMode || '').trim() !== mode) return false;
      const text = [b.clientName, b.invoiceNumber, b.natureOfService, b.user, b.paymentRef].join(' ').toLowerCase();
      return words.every((w) => text.includes(w));
    });
  }, [billings, range, service, mode, query]);

  const rows = useMemo(() => {
    const no = (x: OfficeBillingEntry) => Number(/(\d+)$/.exec(x.invoiceNumber || '')?.[1] || x.serialNo || 0);
    return inPeriod.filter((b) => payMatches(b, pay)).sort((a, b) => (b.date || '').localeCompare(a.date || '') || no(b) - no(a));
  }, [inPeriod, pay]);

  // The cards add up exactly the invoices the filters leave, so they always match the list.
  const totals = useMemo(() => invoiceTotals(tab === 'months' ? inPeriod : rows), [tab, inPeriod, rows]);
  const servicePart = totals.byService.find((s) => s.service === service);
  const serviceFees = service === 'all' ? totals.fees : servicePart?.fees || 0;
  const serviceExpenses = service === 'all' ? totals.expenses : servicePart?.expenses || 0;

  // Pressing the fees or expenses card steps through the services billed in this period, then back to all.
  const servicesHere = useMemo(() => {
    const found = new Set(invoiceTotals(billings.filter((b) => inRange(b, range))).byService.map((s) => s.service));
    return INVOICE_SERVICES.filter((s) => found.has(s));
  }, [billings, range]);
  const nextService = (): InvoiceService | 'all' =>
    service === 'all' ? servicesHere[0] || 'all' : INVOICE_SERVICES.slice(INVOICE_SERVICES.indexOf(service) + 1).find((s) => servicesHere.includes(s)) || 'all';
  const stepService = servicesHere.length > 0 || service !== 'all' ? () => setService(nextService()) : undefined;
  const nextLabel = nextService() === 'all' ? 'all services' : nextService();
  const topServices = (k: 'fees' | 'expenses') =>
    totals.byService
      .filter((s) => s[k] > 0)
      .sort((a, b) => b[k] - a[k])
      .slice(0, 2)
      .map((s) => `${s.service} ${formatINR(s[k])}`)
      .join(' · ');
  const summaryService: InvoiceService = service === 'all' ? 'GST' : service;
  const monthRows = useMemo(() => monthlySummary(inPeriod, summaryService), [inPeriod, summaryService]);

  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pageRows = rows.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  const chosen = rows.filter((b) => selected.includes(keyOf(b)));
  const allOnPage = pageRows.length > 0 && pageRows.every((b) => selected.includes(keyOf(b)));

  const clientOf = (b: OfficeBillingEntry) => {
    const n = lower(b.clientName);
    return clients.find((c) => (b.clientId ? c.id === b.clientId : lower(c.tradeName) === n || lower(c.name) === n));
  };

  // ------------------------------------------------------------- finished work without an invoice
  const unbilled = useMemo(() => {
    const work = [
      ...[...monthlyTasks, ...quarterlyTasks]
        .filter((t) => isDone(t.status))
        .map((t) => ({
          id: t.id,
          clientId: t.clientId,
          name: t.tradeName || t.clientName,
          what: t.filingType,
          period: t.period,
          reference: t.arnNumber || '',
          fee: t.estimatedFee || 0,
          isBilled: t.isBilled,
          invoiceNumber: t.invoiceNumber,
        })),
      ...itrFilings
        .filter((i) => isDone(i.status))
        .map((i) => ({
          id: i.id,
          clientId: i.clientId,
          name: i.clientName,
          what: i.itrForm as string,
          period: i.financialYear || i.assessmentYear,
          reference: i.acknowledgmentNo || '',
          fee: i.estimatedFee || 0,
          isBilled: i.isBilled,
          invoiceNumber: i.invoiceNumber,
        })),
    ];
    const billed = (w: (typeof work)[number]) =>
      w.isBilled ||
      billings.some(
        (b) =>
          (w.invoiceNumber && b.invoiceNumber === w.invoiceNumber) ||
          invoiceCoversWork(b, { clientId: w.clientId, name: w.name, service: w.what, period: w.period })
      );
    return work.filter((w) => !billed(w)).sort((a, b) => a.name.localeCompare(b.name) || a.what.localeCompare(b.what));
  }, [monthlyTasks, quarterlyTasks, itrFilings, billings]);

  const unbilledRows = useMemo(() => {
    const words = wordsOf(query);
    return unbilled.filter((u) => words.every((w) => `${u.name} ${u.what} ${u.period} ${u.reference}`.toLowerCase().includes(w)));
  }, [unbilled, query]);
  const unbilledPages = Math.max(1, Math.ceil(unbilledRows.length / PAGE_SIZE));
  const unbilledPage = Math.min(page, unbilledPages);

  const billWork = (u: (typeof unbilled)[number]) => {
    const client = clients.find((c) => c.id === u.clientId) || clients.find((c) => lower(c.tradeName) === lower(u.name));
    const fee = u.fee || client?.monthlyAuditFee || 0;
    const description = `${u.what} — ${u.period}`;
    onOpenInvoiceModal(client || null, {
      serialNo: 0,
      date: localIsoDate(),
      clientName: client?.tradeName || u.name,
      natureOfService: description,
      filingMonth: u.period,
      period: thisMonth,
      professionalIncome: fee,
      oopExpenses: 0,
      billingStatus: 'Billed',
      user: '',
      lineItems: [{ id: `srv-${Date.now()}`, description, amount: fee, sacCode: '998231', itemType: 'service' }],
    });
  };

  // Quick WhatsApp share from billing record
  const handleWhatsApp = (entry: OfficeBillingEntry, forceGroup = false) => {
    const en = (entry.clientName || '').trim().toLowerCase();
    const matchedClient = clients.find(
      (c) =>
        (entry.clientId && c.id === entry.clientId) ||
        (en && (c.tradeName || '').trim().toLowerCase() === en) ||
        (en && (c.name || '').trim().toLowerCase() === en)
    );
    const carried = Math.max(0, Number(entry.previousOutstanding) || 0);
    const invoiceAmt = invoiceTotalOf(entry);
    const total = invoiceAmt + carried;
    let advance =
      entry.advanceReceived !== undefined && entry.advanceReceived !== null
        ? Number(entry.advanceReceived) || 0
        : 0;
    if (
      (entry.advanceReceived === undefined || entry.advanceReceived === null) &&
      entry.invoiceNumber
    ) {
      try {
        const metaRaw = localStorage.getItem(`inv_meta_${entry.invoiceNumber}`);
        if (metaRaw) advance = Number(JSON.parse(metaRaw)?.advanceReceived) || 0;
      } catch {}
    }
    const paid = invoicePaidOf(entry);
    const netPayable = Math.max(0, total - advance - paid);
    const bankLines = [
      firmProfile?.bankName ? `Bank: ${firmProfile.bankName}` : '',
      firmProfile?.accountNumber ? `A/c No: ${firmProfile.accountNumber}` : '',
      firmProfile?.ifscCode ? `IFSC: ${firmProfile.ifscCode}` : '',
      firmProfile?.upiId ? `UPI: ${firmProfile.upiId}` : '',
    ].filter(Boolean);

    const msg = `*INVOICE — ${(firmProfile?.legalName || 'SHAMEER & ASSOCIATES').toUpperCase()}*\n` +
      `*Invoice No:* ${entry.invoiceNumber || 'SA/' + entry.serialNo}\n` +
      `*Date:* ${entry.date ? formatDate(entry.date) : 'Recent'}\n` +
      `*Billed To:* ${entry.clientName}\n\n` +
      `*Professional Service:* ${entry.natureOfService}\n` +
      (carried > 0 ? `*Current Invoice:* ₹${invoiceAmt.toLocaleString('en-IN')}\n*Previous Outstanding:* +₹${carried.toLocaleString('en-IN')}\n` : '') +
      ((advance > 0 || paid > 0) ? `*Subtotal:* ₹${total.toLocaleString('en-IN')}\n` : '') +
      (advance > 0 ? `*Less Advance Received:* -₹${advance.toLocaleString('en-IN')}\n` : '') +
      (paid > 0 ? `*Less Payment Received:* -₹${paid.toLocaleString('en-IN')}\n` : '') +
      `*Amount Payable:* ₹${netPayable.toLocaleString('en-IN')}\n` +
      (bankLines.length > 0 ? `\n*Payment Details:*\n${bankLines.join('\n')}\n` : '') +
      `\nThank you,\n*${firmProfile?.legalName || 'Shameer & Associates'}* | Accountants and Practitioners`;

    if (forceGroup) {
      sendToGroup(msg);
      return;
    }

    const options = getClientPhoneOptions(matchedClient);
    if (options.length > 1) {
      setRecipientPicker({ entry, options, msg });
    } else if (options.length === 1) {
      sendToIndividual(options[0].phone, msg);
    } else if (matchedClient?.phone && cleanWhatsAppPhone(matchedClient.phone)) {
      sendToIndividual(matchedClient.phone, msg);
    } else {
      sendToGroup(msg);
    }
  };

  const whenLabel = !range
    ? 'any month'
    : when === 'this-year'
    ? fyLabel
    : range.from === range.to
    ? monthLabel(range.from)
    : `${monthLabel(range.from, true)} to ${monthLabel(range.to, true)}`;
  const filtered = service !== 'all' || (tab === 'invoices' && pay !== 'all') || mode !== 'all' || query.trim() !== '';

  return (
    <div className="space-y-4">
      <PageHeader
        section="invoices"
        title="Invoices"
        description="Fees billed, expenses paid for clients and money received"
        actions={
          canEdit && (
            <Button variant="primary" icon={Plus} onClick={() => onOpenInvoiceModal(null)}>
              New Invoice
            </Button>
          )
        }
      />

      {tab !== 'unbilled' && (
        <MetricGrid className="grid-cols-2 lg:grid-cols-5 max-lg:[&>:last-child:nth-child(odd)]:col-span-2">
          <Metric
            label={service === 'all' ? 'Total billed' : `${service} billed`}
            value={formatINR(service === 'all' ? totals.billed : serviceFees + serviceExpenses)}
            hint={`${totals.count} ${totals.count === 1 ? 'invoice' : 'invoices'}${totals.drafts ? ` · ${totals.drafts} draft` : ''}`}
          />
          <Metric
            label={service === 'all' ? 'Professional fees' : `${service} fees`}
            value={formatINR(serviceFees)}
            hint={service === 'all' ? topServices('fees') || 'No fees' : `Press for ${nextLabel}`}
            onClick={stepService}
          />
          <Metric
            label={service === 'all' ? 'Out-of-pocket expenses' : `${service} expenses`}
            value={formatINR(serviceExpenses)}
            hint={service === 'all' ? topServices('expenses') || 'Paid for clients, billed back' : `Press for ${nextLabel}`}
            onClick={stepService}
          />
          <Metric
            label="Collected"
            value={formatINR(totals.collected)}
            hint={totals.billed > 0 ? `${Math.round((totals.collected / totals.billed) * 100)}% of billed` : 'Nothing billed'}
          />
          <Metric label="Still to collect" value={formatINR(totals.outstanding)} hint={service === 'all' ? 'On these invoices' : 'On these invoices, all work'} />
        </MetricGrid>
      )}

      <TableCard
        toolbar={
          <>
            <div className="px-3 pt-1 border-b border-line">
              <Tabs
                className="border-b-0"
                value={tab}
                onChange={setTab}
                options={[
                  { value: 'invoices' as PageTab, label: 'Invoices', count: rows.length },
                  { value: 'months' as PageTab, label: 'Month by month' },
                  { value: 'unbilled' as PageTab, label: 'Not billed yet', count: unbilled.length },
                ]}
              />
            </div>
            <div className="flex flex-wrap items-center gap-2 px-3 py-2.5 border-b border-line">
              {tab !== 'unbilled' && (
                <>
                  <Select aria-label="Period" value={when} onChange={(e) => setWhen(e.target.value)} className="w-auto">
                    <option value="this-month">This month ({monthLabel(thisMonth, true)})</option>
                    <option value="last-month">Last month ({monthLabel(lastMonth, true)})</option>
                    <option value="last-3">Last 3 months</option>
                    <option value="this-year">This financial year</option>
                    <option value="last-year">Last financial year</option>
                    <option value="all">All months</option>
                    {months.length > 0 && (
                      <optgroup label="One month">
                        {months.map((m) => (
                          <option key={m} value={m}>
                            {monthLabel(m)}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </Select>
                  <Select aria-label="Service" value={service} onChange={(e) => setService(e.target.value as InvoiceService | 'all')} className="w-auto">
                    <option value="all">All services</option>
                    {INVOICE_SERVICES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </Select>
                  {tab === 'invoices' && (
                    <Select aria-label="Payment" value={pay} onChange={(e) => setPay(e.target.value as PayFilter)} className="w-auto">
                      <option value="all">Paid and unpaid</option>
                      <option value="due">Payment due</option>
                      <option value="paid">Fully paid</option>
                      <option value="draft">Drafts</option>
                    </Select>
                  )}
                  {modes.length > 0 && (
                    <Select aria-label="Payment mode" value={mode} onChange={(e) => setMode(e.target.value)} className="w-auto">
                      <option value="all">Any payment mode</option>
                      {modes.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </Select>
                  )}
                </>
              )}
              {filtered && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setService('all');
                    setPay('all');
                    setMode('all');
                    setQuery('');
                  }}
                >
                  Clear Filters
                </Button>
              )}
              <SearchInput
                placeholder={tab === 'unbilled' ? 'Search client or return…' : 'Search client, number or work…'}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                wrapperClassName="w-full sm:w-64 sm:ml-auto"
              />
            </div>
            {tab === 'invoices' && chosen.length > 0 && (
              <div className="flex items-center justify-between gap-3 px-3 h-10 bg-subtle border-b border-line text-sm">
                <span className="font-medium text-fg num">{chosen.length} selected</span>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    icon={Printer}
                    disabled={exporting}
                    onClick={async () => {
                      setExporting(true);
                      try {
                        await exportBatchInvoicesPdf(chosen, clients, debtors, firmProfile);
                      } finally {
                        setExporting(false);
                      }
                    }}
                  >
                    {exporting ? 'Making PDF…' : 'Export PDF'}
                  </Button>
                  {onBulkDeleteBillings && (
                    <Button size="sm" variant="danger" icon={Trash2} onClick={() => setConfirmBulkDelete(true)}>
                      Delete
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" onClick={() => setSelected([])}>
                    Clear
                  </Button>
                </div>
              </div>
            )}
          </>
        }
        footer={
          tab === 'invoices' && rows.length > 0 ? (
            <Pagination page={currentPage} totalPages={totalPages} totalItems={rows.length} pageSize={PAGE_SIZE} onChange={setPage} noun={rows.length === 1 ? 'invoice' : 'invoices'} />
          ) : tab === 'unbilled' && unbilledRows.length > 0 ? (
            <Pagination page={unbilledPage} totalPages={unbilledPages} totalItems={unbilledRows.length} pageSize={PAGE_SIZE} onChange={setPage} noun={unbilledRows.length === 1 ? 'return' : 'returns'} />
          ) : undefined
        }
      >
        {tab === 'invoices' &&
          (rows.length === 0 ? (
            <EmptyState
              icon={ReceiptText}
              title={filtered ? 'No invoices match these filters' : `No invoices for ${whenLabel}`}
              description={filtered ? 'Clear a filter or choose another period.' : 'Create one, or choose another period.'}
              action={
                when !== 'all' ? (
                  <Button onClick={() => setWhen('all')}>Show All Months</Button>
                ) : canEdit ? (
                  <Button variant="primary" icon={Plus} onClick={() => onOpenInvoiceModal(null)}>
                    New Invoice
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th className="w-10 !pr-0">
                    <input
                      type="checkbox"
                      aria-label="Select all invoices on this page"
                      checked={allOnPage}
                      onChange={() => {
                        const keys = pageRows.map(keyOf);
                        setSelected((prev) => (allOnPage ? prev.filter((k) => !keys.includes(k)) : Array.from(new Set([...prev, ...keys]))));
                      }}
                      className="h-3.5 w-3.5 cursor-pointer align-middle"
                    />
                  </th>
                  <th>Invoice</th>
                  <th>Date</th>
                  <th>Client</th>
                  <th>Work</th>
                  <th className="text-right">Fees</th>
                  <th className="text-right">Expenses</th>
                  <th className="text-right">Total</th>
                  <th className="text-right">Due</th>
                  <th>Status</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {pageRows.map((b) => {
                  const key = keyOf(b);
                  const client = clientOf(b);
                  const draft = isDraftInvoice(b);
                  const due = draft ? 0 : invoiceBalanceDueOf(b);
                  const carried = Math.max(0, Number(b.previousOutstanding) || 0);
                  const part = invoicePart(b, service);
                  const open = () =>
                    onOpenInvoiceModal(
                      client || findDebtorForBilling(debtors, clients, { debtorId: b.debtorId, clientId: b.clientId, clientName: b.clientName }) || ({ tradeName: b.clientName } as any),
                      b
                    );
                  return (
                    <tr key={key}>
                      <td className="!pr-0">
                        <input
                          type="checkbox"
                          aria-label={`Select invoice for ${b.clientName}`}
                          checked={selected.includes(key)}
                          onChange={() => setSelected((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]))}
                          className="h-3.5 w-3.5 cursor-pointer align-middle"
                        />
                      </td>
                      <td className="ident whitespace-nowrap">
                        <button type="button" onClick={open} className="font-medium text-fg hover:text-accent">
                          {b.invoiceNumber || 'No number'}
                        </button>
                      </td>
                      <td className="num text-fg-muted whitespace-nowrap">{b.date ? formatDate(b.date) : '—'}</td>
                      <td className="font-medium text-fg">{b.clientName}</td>
                      <td className="text-fg-muted max-w-[220px] truncate" title={part.work}>
                        {part.work}
                      </td>
                      <td className="num text-right text-fg whitespace-nowrap">{formatINR(part.fees)}</td>
                      <td className="num text-right text-fg-muted whitespace-nowrap">{part.expenses ? formatINR(part.expenses) : '—'}</td>
                      <td
                        className="num text-right font-medium text-fg whitespace-nowrap"
                        title={part.fees + part.expenses !== invoiceTotalOf(b) ? `The whole invoice is ${formatINR(invoiceTotalOf(b))}` : undefined}
                      >
                        {formatINR(part.fees + part.expenses)}
                      </td>
                      <td
                        className="num text-right text-fg whitespace-nowrap"
                        title={carried > 0 ? `The invoice also shows ${formatINR(carried)} outstanding from earlier` : undefined}
                      >
                        {due > 0 ? formatINR(due) : '—'}
                      </td>
                      <td className="whitespace-nowrap">
                        <Badge dot tone={draft ? 'neutral' : due <= 0 ? 'success' : b.billingStatus === 'Partially Paid' ? 'warning' : 'neutral'}>
                          {draft ? 'Draft' : due <= 0 ? 'Paid' : b.billingStatus === 'Partially Paid' ? 'Part paid' : 'Billed'}
                        </Badge>
                      </td>
                      <td>
                        <div className="flex items-center justify-end gap-1">
                          {canEdit && onReceivePayment && due > 0 && (
                            <Button size="sm" onClick={() => setPaymentTarget(b)}>
                              Receive Payment
                            </Button>
                          )}
                          <IconButton icon={MessageSquare} label={`WhatsApp ${b.clientName}`} size="sm" onClick={() => handleWhatsApp(b)} />
                          <span className="relative inline-flex">
                            <IconButton icon={MoreHorizontal} label={`More for ${b.clientName}`} size="sm" onClick={() => setMenuFor(menuFor === key ? null : key)} />
                            <Menu
                              open={menuFor === key}
                              onClose={() => setMenuFor(null)}
                              align="right"
                              width="w-52"
                              items={[
                                { value: 'view', label: 'View invoice', icon: Eye },
                                { value: 'group', label: 'Send to WhatsApp group', icon: Users },
                                { value: 'folder', label: 'Open client folder', icon: ExternalLink },
                                ...(onDeleteBilling ? [{ value: 'delete', label: 'Delete', icon: Trash2, danger: true }] : []),
                              ]}
                              onSelect={(v) => {
                                setMenuFor(null);
                                if (v === 'view') open();
                                if (v === 'group') handleWhatsApp(b, true);
                                if (v === 'folder') window.open(client?.oneDriveFolderUrl || FIRM_ONEDRIVE_ROOT_URL, '_blank', 'noopener,noreferrer');
                                if (v === 'delete') setToDelete(b);
                              }}
                            />
                          </span>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ))}

        {tab === 'months' &&
          (monthRows.length === 0 ? (
            <EmptyState icon={ReceiptText} title={`No invoices for ${whenLabel}`} description="Choose a longer period to compare months." />
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th>Month</th>
                  <th className="text-right">Invoices</th>
                  <th className="text-right">{summaryService} fees</th>
                  <th className="text-right">All fees</th>
                  <th className="text-right">Expenses</th>
                  <th className="text-right">Total billed</th>
                  <th className="text-right">Collected</th>
                  <th className="text-right">Still to collect</th>
                </tr>
              </thead>
              <tbody>
                {monthRows.map((m) => (
                  <tr key={m.month}>
                    <td>
                      <button
                        type="button"
                        className="font-medium text-fg hover:text-accent"
                        onClick={() => {
                          setWhen(m.month);
                          setTab('invoices');
                        }}
                      >
                        {monthLabel(m.month)}
                      </button>
                    </td>
                    <td className="num text-right text-fg-muted">{m.count}</td>
                    <td className="num text-right text-fg">{formatINR(m.serviceFees)}</td>
                    <td className="num text-right text-fg">{formatINR(m.fees)}</td>
                    <td className="num text-right text-fg-muted">{formatINR(m.expenses)}</td>
                    <td className="num text-right font-medium text-fg">{formatINR(m.billed)}</td>
                    <td className="num text-right text-fg">{formatINR(m.collected)}</td>
                    <td className="num text-right text-fg">{formatINR(m.outstanding)}</td>
                  </tr>
                ))}
                {monthRows.length > 1 && (
                  <tr className="bg-subtle">
                    <td className="font-semibold text-fg">Total</td>
                    <td className="num text-right font-semibold text-fg">{monthRows.reduce((n, m) => n + m.count, 0)}</td>
                    {(['serviceFees', 'fees', 'expenses', 'billed', 'collected', 'outstanding'] as const).map((k) => (
                      <td key={k} className="num text-right font-semibold text-fg">
                        {formatINR(monthRows.reduce((n, m) => n + m[k], 0))}
                      </td>
                    ))}
                  </tr>
                )}
              </tbody>
            </table>
          ))}

        {tab === 'unbilled' &&
          (unbilledRows.length === 0 ? (
            <EmptyState title={query ? 'Nothing matches' : 'All finished work has been billed'} description="Filed returns without an invoice are listed here." />
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th>Client</th>
                  <th>Return</th>
                  <th>Period</th>
                  <th>Acknowledgement</th>
                  <th className="text-right">Usual fee</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {unbilledRows.slice((unbilledPage - 1) * PAGE_SIZE, unbilledPage * PAGE_SIZE).map((u) => (
                  <tr key={u.id}>
                    <td className="font-medium text-fg">{u.name}</td>
                    <td className="text-fg-muted">{u.what}</td>
                    <td className="num text-fg-muted whitespace-nowrap">{u.period}</td>
                    <td className={cn('ident', u.reference ? 'text-fg-muted' : 'text-fg-faint')}>{u.reference || '—'}</td>
                    <td className="num text-right text-fg">{u.fee ? formatINR(u.fee) : '—'}</td>
                    <td className="text-right">
                      {canEdit && (
                        <Button size="sm" onClick={() => billWork(u)}>
                          Create Invoice
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ))}
      </TableCard>

      <ConfirmDialog
        isOpen={!!toDelete}
        onClose={() => setToDelete(null)}
        title={`Delete invoice ${toDelete?.invoiceNumber || ''}?`}
        description={`This permanently removes the invoice for ${toDelete?.clientName || 'this client'} and takes its amount off the client's balance. Other invoices keep their numbers.`}
        confirmLabel="Delete Invoice"
        danger
        onConfirm={() => {
          if (toDelete) onDeleteBilling?.(toDelete.id || toDelete.invoiceNumber || '');
          setToDelete(null);
        }}
      />

      <ConfirmDialog
        isOpen={confirmBulkDelete}
        onClose={() => setConfirmBulkDelete(false)}
        title={`Delete ${chosen.length} ${chosen.length === 1 ? 'invoice' : 'invoices'}?`}
        description="This permanently removes them and takes their amounts off the clients' balances."
        confirmLabel="Delete Invoices"
        danger
        onConfirm={async () => {
          await onBulkDeleteBillings?.(chosen.map((b) => b.id || b.invoiceNumber || '').filter(Boolean));
          setSelected([]);
        }}
      />

      <ReceivePaymentModal
        isOpen={!!paymentTarget}
        onClose={() => setPaymentTarget(null)}
        invoice={paymentTarget}
        onConfirm={async (inv, amount, payMode, reference, bankAccount) => {
          await onReceivePayment?.(inv, amount, payMode, reference, bankAccount);
        }}
      />

      <SelectRecipientModal
        isOpen={!!recipientPicker}
        onClose={() => setRecipientPicker(null)}
        clientName={recipientPicker?.entry.clientName}
        options={recipientPicker?.options || []}
        onSelect={(opt) => {
          if (recipientPicker) sendToIndividual(opt.phone, recipientPicker.msg);
          setRecipientPicker(null);
        }}
        onSendToGroup={() => {
          if (recipientPicker) sendToGroup(recipientPicker.msg);
          setRecipientPicker(null);
        }}
      />
    </div>
  );
};

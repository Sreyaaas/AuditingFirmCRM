import React, { useMemo, useState } from 'react';
import {
  MonthlyTask,
  StaffMember,
  DebtorRecord,
  DscRecord,
  ITRFiling,
  OfficeBillingEntry,
  StaffTicket,
  UserProfile,
} from '../types/crm';
import { ArrowRight, CheckCircle2, SlidersHorizontal } from 'lucide-react';
import { Avatar, Button, Card, CardHeader, Metric, MetricGrid, Modal, PageHeader, Pagination, Progress, Tone, cn, formatDate, formatINR } from './ui';
import { SHOW_OWNER } from '../config/features';
import { DEFAULT_KPIS, KPI_LABELS, KpiId, MAX_KPIS, readKpiChoice, saveKpiChoice } from '../utils/overviewKpis';
import { dscState } from '../utils/credentials';
import { currentMonthKey, monthLabel } from '../utils/debtors';
import { invoiceTotals, invoiceMonthOf, previousMonthKey } from '../utils/invoiceStats';
import { periodToMonthKey } from '../utils/period';
import { byPriorityThenDue, daysUntil, isDone, isDueSoon, isOpen, isOverdue } from '../utils/work';
import { PriorityTag } from './Priority';

interface OverviewStatsProps {
  currentUser: UserProfile;
  totalClients: number;
  monthlyTasks: MonthlyTask[];
  /** Saved ITR records (annual work added as tasks is already in monthlyTasks). */
  itrFilings?: ITRFiling[];
  tickets?: StaffTicket[];
  dscRecords?: DscRecord[];
  billings?: OfficeBillingEntry[];
  debtors?: DebtorRecord[];
  staffList: StaffMember[];
  onNavigateTab: (tab: string, filter?: string) => void;
  onFilterStaff: (staffId: string | null) => void;
  /** Hide fee figures from users without fee access. */
  showFees?: boolean;
  financialYear?: string;
  /** Tasks due within this many days are flagged. */
  dueSoonDays?: number;
}

export const OverviewStats: React.FC<OverviewStatsProps> = ({
  currentUser,
  totalClients,
  monthlyTasks,
  itrFilings = [],
  tickets = [],
  dscRecords = [],
  billings = [],
  debtors = [],
  staffList,
  onNavigateTab,
  onFilterStaff,
  showFees = true,
  financialYear = '',
  dueSoonDays = 3,
}) => {
  const isAdmin = currentUser.role === 'admin';

  // While owners are hidden everybody sees all the work; otherwise staff see their own.
  const relevantTasks = isAdmin || !SHOW_OWNER ? monthlyTasks : monthlyTasks.filter((t) => t.assignedStaffId === currentUser.id);
  const itrWork = isAdmin || !SHOW_OWNER ? itrFilings : itrFilings.filter((i) => i.assignedStaffId === currentUser.id);

  /** Every piece of work in one shape, whichever page it lives on. */
  const work = useMemo(
    () => [
      ...relevantTasks.map((t) => ({
        id: t.id,
        clientId: t.clientId,
        client: t.tradeName || t.clientName,
        what: t.assignmentTitle || t.filingType,
        page: t.category === 'quarterly' ? 'quarterly' : t.category === 'annual' ? 'itr' : t.category === 'other' ? 'assignments' : 'monthly',
        period: t.period,
        status: t.status as string,
        dueDate: t.dueDate,
        daysRemaining: t.daysRemaining,
        priority: t.priority,
        needsDocs: isOpen(t.status) && (t.status === 'Docs Pending' || !t.docsReceived),
      })),
      ...itrWork.map((i) => ({
        id: i.id,
        clientId: i.clientId,
        client: i.clientName,
        what: i.itrForm as string,
        page: 'itr',
        period: i.financialYear,
        status: i.status as string,
        dueDate: i.dueDate,
        daysRemaining: undefined as number | undefined,
        priority: i.priority,
        needsDocs: i.status === 'Docs Pending',
      })),
    ],
    [relevantTasks, itrWork]
  );

  const open = work.filter((w) => isOpen(w.status));
  const overdue = open.filter(isOverdue);
  const dueThisWeek = open.filter((w) => isDueSoon(w, 7));
  const highPriority = open.filter((w) => w.priority === 'High');
  // One client usually has several returns waiting (GSTR-1 and GSTR-3B), so each client is counted once.
  const docsPendingClients = Array.from(new Map(open.filter((w) => w.needsDocs).map((w) => [w.clientId || w.client, w.client])).values());
  const docsPendingCount = docsPendingClients.length;

  const totalReceivables = debtors.reduce((acc, d) => acc + Math.max(0, d.currentBalance || 0), 0);
  const owing = debtors.filter((d) => d.currentBalance > 0);

  const today = new Date();
  const formattedToday = today.toLocaleDateString('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    year: 'numeric'
  });

  const monthKey = currentMonthKey();
  const prevKey = previousMonthKey(monthKey);
  const prevLabel = monthLabel(prevKey);
  const thisMonthLabel = monthLabel(monthKey);
  const due = (day: number) => new Date(today.getFullYear(), today.getMonth(), day);
  const fmt = (d: Date) => d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  const statutoryDeadlines = [
    { title: 'TDS payment', targetDate: due(7), period: `${prevLabel} deductions`, matches: /tds payment/i },
    { title: 'GSTR-1', targetDate: due(11), period: `${prevLabel} outward supplies`, matches: /gstr-1/i },
    { title: 'PF & ESI', targetDate: due(15), period: `${prevLabel} payroll`, matches: /\bpf\b|\besi\b/i },
    { title: 'GSTR-3B', targetDate: due(20), period: `${prevLabel} summary and tax payment`, matches: /gstr-3b/i },
  ].map((d) => ({ ...d, formattedCutoff: fmt(d.targetDate) }));

  /** Finished out of all, for last month's returns of one kind. */
  const completionOf = (matches: RegExp) => {
    const mine = work.filter((w) => w.page === 'monthly' && matches.test(w.what) && periodToMonthKey(w.period) === prevKey);
    return { filed: mine.filter((w) => isDone(w.status)).length, total: mine.length };
  };

  const urgent = open.filter((w) => w.priority === 'High' || isOverdue(w) || isDueSoon(w, dueSoonDays)).sort(byPriorityThenDue);
  const dscExpiring = dscRecords.filter((d) => ['expired', 'soon'].includes(dscState(d).state));

  const [attentionPage, setAttentionPage] = useState(1);
  const ATTENTION_PAGE_SIZE = 5;

  const attentionItems = [
    ...urgent.map((w) => {
      const days = w.dueDate ? daysUntil(w.dueDate) : w.daysRemaining ?? 0;
      return {
        id: w.id,
        tone: (days < 0 ? 'danger' : 'warning') as Tone,
        title: `${w.what} · ${w.client}`,
        tag: (
          <>
            <PriorityTag priority={w.priority} />
            <span className={cn('num text-xs font-medium', days < 0 ? 'text-danger' : days <= dueSoonDays ? 'text-warning' : 'text-fg-subtle')}>
              {days < 0 ? `${-days}d overdue` : days === 0 ? 'Due today' : `Due in ${days}d`}
            </span>
          </>
        ),
        meta: `${w.period || ''}${w.period ? ' · ' : ''}${w.status}${w.dueDate ? ` · Due ${formatDate(w.dueDate)}` : ''}`,
        action: 'Open',
        onClick: () => onNavigateTab(w.page),
      };
    }),
    ...(docsPendingCount > 0
      ? [
          {
            id: 'docs-pending-summary',
            tone: 'neutral' as Tone,
            title: `${docsPendingCount} ${docsPendingCount === 1 ? 'client' : 'clients'} yet to send documents`,
            tag: null,
            meta: `${docsPendingClients.slice(0, 3).join(', ')}${docsPendingCount > 3 ? ` and ${docsPendingCount - 3} more` : ''}`,
            action: 'Open',
            onClick: () => onNavigateTab('monthly', 'Docs Pending'),
          },
        ]
      : []),
    ...(dscExpiring.length > 0
      ? [
          {
            id: 'dsc-expiring',
            tone: 'warning' as Tone,
            title: `${dscExpiring.length} ${dscExpiring.length === 1 ? 'DSC has' : 'DSCs have'} expired or expire soon`,
            tag: null,
            meta: dscExpiring.map((d) => d.holderName || d.clientName).slice(0, 3).join(', '),
            action: 'Open',
            onClick: () => onNavigateTab('dsc'),
          },
        ]
      : []),
    ...(showFees && owing.length > 0
      ? [
          {
            id: 'overdue-debtors-summary',
            tone: 'danger' as Tone,
            title: `${owing.length} ${owing.length === 1 ? 'client owes' : 'clients owe'} ${formatINR(totalReceivables)}`,
            tag: null,
            meta: [...owing].sort((a, b) => b.currentBalance - a.currentBalance).slice(0, 3).map((d) => d.clientName).join(', '),
            action: 'Open Debtors',
            onClick: () => onNavigateTab('debtors'),
          },
        ]
      : []),
  ];

  const totalAttentionPages = Math.ceil(attentionItems.length / ATTENTION_PAGE_SIZE) || 1;
  const currentAttentionPage = Math.min(attentionPage, totalAttentionPages);
  const paginatedAttentionItems = attentionItems.slice(
    (currentAttentionPage - 1) * ATTENTION_PAGE_SIZE,
    currentAttentionPage * ATTENTION_PAGE_SIZE
  );

  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const firstName = currentUser.name.split(/\s+/)[0];
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const ageing = (bucket: string) => debtors.filter((d) => d.currentBalance > 0 && d.agingBucket === bucket).reduce((a, d) => a + d.currentBalance, 0);

  // ------------------------------------------------------------- the figures each person picks
  const [kpis, setKpis] = useState<KpiId[]>(() => readKpiChoice(currentUser.id));
  const [choosing, setChoosing] = useState(false);
  const dueThisMonth = work.filter((w) => (w.dueDate || '').startsWith(monthKey));
  const doneThisMonth = dueThisMonth.filter((w) => isDone(w.status)).length;
  const monthBooks = debtors.flatMap((d) => (d.months || []).filter((m) => m.month === monthKey));
  const openCalls = tickets.filter((t) => isOpen(t.status));
  const invoicesThisMonth = invoiceTotals(billings.filter((b) => invoiceMonthOf(b) === monthKey));
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

  const kpiProps: Record<KpiId, React.ComponentProps<typeof Metric>> = {
    overdue: {
      label: KPI_LABELS.overdue,
      value: overdue.length,
      tone: overdue.length ? 'danger' : undefined,
      hint: overdue.length ? `Oldest ${formatDate([...overdue].sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || ''))[0].dueDate)}` : 'Nothing late',
      onClick: () => onNavigateTab('gst-tracker'),
    },
    'due-week': {
      label: KPI_LABELS['due-week'],
      value: dueThisWeek.length,
      hint: `${plural(new Set(dueThisWeek.map((w) => w.clientId || w.client)).size, 'client', 'clients')}`,
      onClick: () => onNavigateTab('monthly'),
    },
    documents: {
      label: KPI_LABELS.documents,
      value: docsPendingCount,
      hint: docsPendingCount ? docsPendingClients.slice(0, 2).join(', ') : 'All received',
      onClick: () => onNavigateTab('monthly'),
    },
    priority: {
      label: KPI_LABELS.priority,
      value: highPriority.length,
      hint: highPriority.length ? highPriority.sort(byPriorityThenDue)[0].client : 'None marked high',
      onClick: () => onNavigateTab(highPriority[0]?.page || 'monthly'),
    },
    'month-progress': {
      label: KPI_LABELS['month-progress'],
      value: `${doneThisMonth} / ${dueThisMonth.length}`,
      hint: 'Finished, of work due this month',
      progress: { value: dueThisMonth.length ? Math.round((doneThisMonth / dueThisMonth.length) * 100) : 0, tone: 'success' },
      onClick: () => onNavigateTab('monthly'),
    },
    calls: {
      label: KPI_LABELS.calls,
      value: openCalls.length,
      hint: `${openCalls.filter((t) => t.status === 'Unassigned').length} not assigned`,
      onClick: () => onNavigateTab('staff'),
    },
    dsc: {
      label: KPI_LABELS.dsc,
      value: dscExpiring.length,
      tone: dscExpiring.some((d) => dscState(d).state === 'expired') ? 'danger' : undefined,
      hint: `${dscExpiring.filter((d) => dscState(d).state === 'expired').length} already expired`,
      onClick: () => onNavigateTab('dsc'),
    },
    receivable: {
      label: KPI_LABELS.receivable,
      value: formatINR(totalReceivables),
      hint: plural(owing.length, 'client', 'clients'),
      segments: [
        { label: '0–30 days', value: ageing('0-30 Days'), tone: 'success' },
        { label: '31–60 days', value: ageing('31-60 Days'), tone: 'warning' },
        { label: '61–90 days', value: ageing('61-90 Days'), tone: 'danger' },
        { label: '90+ days', value: ageing('90+ Days'), tone: 'danger' },
      ],
      onClick: () => onNavigateTab('debtors'),
    },
    collected: {
      label: KPI_LABELS.collected,
      value: formatINR(monthBooks.reduce((n, m) => n + (m.received || 0), 0)),
      hint: thisMonthLabel,
      onClick: () => onNavigateTab('debtors'),
    },
    billed: {
      label: KPI_LABELS.billed,
      value: formatINR(invoicesThisMonth.billed),
      hint: plural(invoicesThisMonth.count, 'invoice', 'invoices'),
      onClick: () => onNavigateTab('invoices'),
    },
    expenses: {
      label: KPI_LABELS.expenses,
      value: formatINR(invoicesThisMonth.expenses),
      hint: `On ${thisMonthLabel} invoices`,
      onClick: () => onNavigateTab('invoices'),
    },
    clients: { label: KPI_LABELS.clients, value: totalClients, hint: 'In Clients', onClick: () => onNavigateTab('clients') },
  };
  const FEE_KPIS: KpiId[] = ['receivable', 'collected', 'billed', 'expenses'];
  const allowed = (Object.keys(KPI_LABELS) as KpiId[]).filter((id) => showFees || !FEE_KPIS.includes(id));
  const shown = kpis.filter((id) => allowed.includes(id));

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${greeting}, ${firstName}`}
        description={
          <span className="num">
            {formattedToday}{financialYear ? ` · FY ${financialYear}` : ''} · {totalClients} active clients
          </span>
        }
        actions={
          <Button variant="ghost" icon={SlidersHorizontal} onClick={() => setChoosing(true)}>
            Choose Figures
          </Button>
        }
      />

      {/* KPI strip */}
      {shown.length > 0 && (
        <MetricGrid className={cn('grid-cols-2 max-lg:[&>:last-child:nth-child(odd)]:col-span-2', COLUMNS[shown.length] || 'lg:grid-cols-4')}>
          {shown.map((id) => (
            <Metric key={id} {...kpiProps[id]} />
          ))}
        </MetricGrid>
      )}

      {choosing && (
        <Modal
          isOpen
          onClose={() => setChoosing(false)}
          size="sm"
          title="Choose figures"
          description={`Up to ${MAX_KPIS}, for your Overview on this computer.`}
          footer={
            <>
              <Button
                variant="ghost"
                onClick={() => {
                  setKpis(DEFAULT_KPIS);
                  saveKpiChoice(currentUser.id, DEFAULT_KPIS);
                }}
              >
                Reset
              </Button>
              <Button variant="primary" onClick={() => setChoosing(false)}>
                Done
              </Button>
            </>
          }
        >
          <div className="space-y-1">
            {allowed.map((id) => {
              const on = shown.includes(id);
              return (
                <label key={id} className="flex items-center gap-3 h-9 px-2 rounded-md hover:bg-hover text-sm text-fg cursor-pointer">
                  <input
                    type="checkbox"
                    className="h-4 w-4"
                    checked={on}
                    disabled={!on && shown.length >= MAX_KPIS}
                    onChange={() => {
                      const next = on ? shown.filter((k) => k !== id) : allowed.filter((k) => k === id || shown.includes(k));
                      setKpis(next);
                      saveKpiChoice(currentUser.id, next);
                    }}
                  />
                  {KPI_LABELS[id]}
                </label>
              );
            })}
          </div>
        </Modal>
      )}

      {/* Needs attention */}
      <Card className="overflow-hidden">
        <CardHeader
          title="Needs attention"
          actions={
            <div className="flex items-center gap-2">
              <span className="num text-xs text-fg-subtle">{attentionItems.length} open</span>
              {totalAttentionPages > 1 && (
                <span className="text-2xs text-fg-faint num border-l border-line pl-2">
                  Page {currentAttentionPage} of {totalAttentionPages}
                </span>
              )}
            </div>
          }
        />
        <div className="divide-y divide-line">
          {paginatedAttentionItems.length > 0 ? (
            paginatedAttentionItems.map((item) => (
              <AttentionRow
                key={item.id}
                tone={item.tone}
                title={item.title}
                tag={item.tag}
                meta={item.meta}
                action={item.action}
                onClick={item.onClick}
              />
            ))
          ) : (
            <div className="flex items-center gap-3 px-4 py-5">
              <div className="w-9 h-9 rounded-full bg-success/10 flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-5 h-5 text-success" strokeWidth={1.75} />
              </div>
              <div>
                <div className="text-sm font-medium text-fg">All caught up</div>
                <div className="text-xs text-fg-subtle mt-0.5">Nothing due in the next {dueSoonDays} days, no documents pending and no fees outstanding.</div>
              </div>
            </div>
          )}
        </div>
        {totalAttentionPages > 1 && (
          <Pagination
            page={currentAttentionPage}
            totalPages={totalAttentionPages}
            totalItems={attentionItems.length}
            pageSize={ATTENTION_PAGE_SIZE}
            onChange={setAttentionPage}
            noun="items"
          />
        )}
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Statutory calendar */}
        <Card className="overflow-hidden">
          <CardHeader
            title="Due dates"
            description={thisMonthLabel}
            actions={
              <Button size="sm" variant="ghost" onClick={() => onNavigateTab('gst-tracker')}>
                Full Schedule
              </Button>
            }
          />
          <div className="divide-y divide-line">
            {statutoryDeadlines.map((d, index) => {
              const diffDays = Math.round((d.targetDate.getTime() - startOfToday.getTime()) / (1000 * 60 * 60 * 24));
              const { filed, total } = completionOf(d.matches);
              const allFiled = total > 0 && filed === total;
              const state = allFiled ? 'done' : total === 0 ? 'later' : diffDays < 0 ? 'late' : diffDays <= 3 ? 'soon' : 'later';
              const statusText =
                state === 'done'
                  ? 'All filed'
                  : total === 0 && diffDays < 0
                  ? 'No returns added'
                  : diffDays < 0
                    ? `${Math.abs(diffDays)} ${Math.abs(diffDays) === 1 ? 'day' : 'days'} overdue`
                    : diffDays === 0
                      ? 'Due today'
                      : diffDays === 1
                        ? 'Tomorrow'
                        : `In ${diffDays} days`;
              const [day, mon] = d.formattedCutoff.split(' ');

              return (
                <button
                  key={index}
                  onClick={() => onNavigateTab('monthly')}
                  className="w-full text-left px-4 py-2.5 flex items-center gap-4 hover:bg-subtle transition-colors"
                >
                  <div
                    className={cn(
                      'w-11 h-11 shrink-0 rounded-lg flex flex-col items-center justify-center',
                      state === 'done' && 'bg-success/10 text-success',
                      state === 'late' && 'bg-danger/10 text-danger',
                      state === 'soon' && 'bg-warning/10 text-warning',
                      state === 'later' && 'bg-accent/10 text-accent'
                    )}
                  >
                    <div className="num text-md font-semibold leading-5">{day}</div>
                    <div className="text-[11px] font-medium uppercase tracking-wider opacity-80">{mon}</div>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-fg truncate">{d.title}</div>
                    <div className="text-xs text-fg-subtle truncate">{d.period}</div>
                  </div>
                  <div className="flex flex-col items-end gap-1 shrink-0">
                    <span
                      className={cn(
                        'num text-xs font-medium',
                        state === 'done' && 'text-success',
                        state === 'late' && 'text-danger',
                        state === 'soon' && 'text-warning',
                        state === 'later' && 'text-fg-muted'
                      )}
                    >
                      {statusText}
                    </span>
                    {total > 0 && (
                      <span className="num text-2xs text-fg-subtle">
                        {filed}/{total} filed
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </Card>

        {SHOW_OWNER ? (
          <TeamProgress staffList={staffList} work={monthlyTasks} onNavigateTab={onNavigateTab} onFilterStaff={onFilterStaff} />
        ) : (
          <Card className="overflow-hidden">
            <CardHeader title="Open work" description="Everything not finished yet" />
            <div className="divide-y divide-line">
              {[
                { page: 'monthly', label: 'Monthly compliance' },
                { page: 'quarterly', label: 'Quarterly compliance' },
                { page: 'itr', label: 'Annual compliance' },
                { page: 'assignments', label: 'Other assignments' },
              ].map((p) => {
                const items = open.filter((w) => w.page === p.page);
                const late = items.filter(isOverdue).length;
                const high = items.filter((w) => w.priority === 'High').length;
                return (
                  <button key={p.page} onClick={() => onNavigateTab(p.page)} className="w-full text-left px-4 h-[60px] flex items-center justify-between gap-4 hover:bg-subtle transition-colors">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-fg">{p.label}</div>
                      <div className="num text-xs text-fg-subtle">
                        {late > 0 ? <span className="text-danger">{late} overdue</span> : 'None overdue'}
                        {high > 0 && ` · ${high} high priority`}
                      </div>
                    </div>
                    <span className="num text-lg font-semibold text-fg">{items.length}</span>
                  </button>
                );
              })}
            </div>
          </Card>
        )}
      </div>
    </div>
  );
};

const COLUMNS: Record<number, string> = { 1: 'lg:grid-cols-1', 2: 'lg:grid-cols-2', 3: 'lg:grid-cols-3', 4: 'lg:grid-cols-4', 5: 'lg:grid-cols-5', 6: 'lg:grid-cols-6' };

const TeamProgress: React.FC<{
  staffList: StaffMember[];
  work: MonthlyTask[];
  onNavigateTab: (tab: string) => void;
  onFilterStaff: (staffId: string | null) => void;
}> = ({ staffList, work, onNavigateTab, onFilterStaff }) => (
  <Card className="overflow-hidden">
    <CardHeader title="Team progress" description="Finished, of all work given" />
    <div className="px-4 py-4 space-y-5">
      {staffList.map((staff) => {
        const mine = work.filter((t) => t.assignedStaffId === staff.id);
        const done = mine.filter((t) => isDone(t.status)).length;
        const percent = mine.length ? Math.round((done / mine.length) * 100) : 0;
        return (
          <div key={staff.id}>
            <button
              onClick={() => {
                onFilterStaff(staff.id);
                onNavigateTab('monthly');
              }}
              className="w-full flex items-center justify-between gap-3 text-left"
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Avatar initials={staff.initials} seed={staff.name} size="sm" />
                <span className="text-sm font-medium text-fg truncate">{staff.name}</span>
              </span>
              <span className="num text-xs text-fg-subtle">
                {done}/{mine.length}
              </span>
            </button>
            <Progress className="mt-2" value={percent} tone={percent === 100 ? 'success' : 'neutral'} />
          </div>
        );
      })}
    </div>
  </Card>
);

const AttentionRow: React.FC<{
  tone: Tone;
  tag?: React.ReactNode;
  title: React.ReactNode;
  meta: React.ReactNode;
  action: string;
  onClick: () => void;
}> = ({ tone, tag, title, meta, action, onClick }) => (
  <button
    onClick={onClick}
    className="group w-full text-left px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-subtle transition-colors"
  >
    <div className="min-w-0 flex items-start gap-3" data-tone={tone}>
      <div className="min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-sm font-medium text-fg">{title}</span>
          {tag}
        </div>
        <div className="text-xs text-fg-subtle mt-0.5 num">{meta}</div>
      </div>
    </div>
    <span className="pl-[18px] sm:pl-0 inline-flex items-center gap-1 text-xs font-medium text-fg-muted group-hover:text-fg shrink-0 transition-colors">
      {action}
      <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.75} />
    </span>
  </button>
);

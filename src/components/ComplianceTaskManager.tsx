import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  ListPlus,
  MessageSquare,
  MoreHorizontal,
  Pencil,
  Plus,
  ReceiptText,
  Trash2,
} from 'lucide-react';
import { FilingStatus, MonthlyTask, StaffMember, WorkPriority } from '../types/crm';
import {
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  IconButton,
  Menu,
  PageHeader,
  Pagination,
  SearchInput,
  Select,
  TableCard,
  Tabs,
  cn,
  formatDate,
  statusTone,
  type SectionId,
} from './ui';
import { PriorityPicker } from './Priority';
import { EditReturnsModal, MarkFiledModal } from './ComplianceDialogs';
import { SHOW_OWNER } from '../config/features';
import { currentMonthKey } from '../utils/debtors';
import { monthKeyToPeriod, periodSortKey, periodTag, periodToMonthKey, samePeriod } from '../utils/period';
import { doneStatus, matchService, shortReturn, statusesFor } from '../utils/services';
import { WorkView, byPriorityThenDue, daysUntil, groupByClientAndPeriod, inWorkView, isDone, isOverdue, topPriority, workViewTabs } from '../utils/work';

interface ComplianceTaskManagerProps {
  tasks: MonthlyTask[];
  staffList: StaffMember[];
  selectedStaffId: string | null;
  filingTypes?: string[];
  /** Groups of returns offered above the single returns in the filter, e.g. "GST". */
  serviceTabs?: string[];
  activeServiceTab?: string;
  onServiceTabChange?: (tab: string) => void;
  section?: SectionId;
  title?: string;
  /** What "every period" is called on this page. */
  allPeriodsLabel?: string;
  periodOptions?: string[];
  onUpdateStatus: (taskId: string, newStatus: FilingStatus, arn?: string) => void;
  onSetPriority?: (taskIds: string[], priority: WorkPriority) => void;
  onEditTask?: (task: MonthlyTask) => Promise<void> | void;
  /** Administrators only. */
  onBulkDelete?: (taskIds: string[]) => Promise<void> | void;
  /** Open returns due within this many days are highlighted. */
  dueSoonDays?: number;
  onOpenWhatsApp: (task: MonthlyTask) => void;
  onSelectClient: (clientId: string) => void;
  onAddNewTask?: (service?: string) => void;
  onImportClients?: (options: { period?: string; service?: string }) => void;
  onBulkGenerateInvoices?: (tasks: MonthlyTask[]) => Promise<void> | void;
}

const ALL_PERIODS = 'all';
const isoDay = (value?: string) => (value && /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : '');

/** Every return in a row sits on its own line of the same height, so the columns read across. */
const LINE = 'h-7 flex items-center';

export const ComplianceTaskManager: React.FC<ComplianceTaskManagerProps> = ({
  tasks,
  staffList,
  selectedStaffId,
  filingTypes = [],
  serviceTabs = [],
  activeServiceTab,
  onServiceTabChange,
  section = 'monthly',
  title = 'Monthly Compliance',
  allPeriodsLabel = 'All months',
  periodOptions,
  onUpdateStatus,
  onSetPriority,
  onEditTask,
  onBulkDelete,
  dueSoonDays = 5,
  onOpenWhatsApp,
  onSelectClient,
  onAddNewTask,
  onImportClients,
  onBulkGenerateInvoices,
}) => {
  const [view, setView] = useState<WorkView>('open');
  const [period, setPeriod] = useState(ALL_PERIODS);
  const [ownService, setOwnService] = useState('All');
  const [staffFilter, setStaffFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [copiedArn, setCopiedArn] = useState<string | null>(null);
  const [filing, setFiling] = useState<MonthlyTask | null>(null);
  const [editGroup, setEditGroup] = useState<MonthlyTask[] | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<{ ids: string[]; title: string; description: string } | null>(null);

  const service = activeServiceTab ?? ownService;
  const setService = (v: string) => (onServiceTabChange ? onServiceTabChange(v) : setOwnService(v));
  const staffId = selectedStaffId || (SHOW_OWNER && staffFilter !== 'all' ? staffFilter : null);

  // Another list, month or search starts again from the first page with nothing ticked.
  useEffect(() => {
    setPage(1);
    setSelected(new Set());
  }, [view, period, service, staffId, query, section]);

  const periods = useMemo(() => {
    const map = new Map<string, string>();
    const add = (p?: string) => {
      if (!p) return;
      const month = periodToMonthKey(p);
      const label = month ? monthKeyToPeriod(month) : p.trim();
      map.set(label.toLowerCase(), label);
    };
    (periodOptions || [monthKeyToPeriod(currentMonthKey())]).forEach(add);
    tasks.forEach((t) => add(t.period));
    return Array.from(map.values()).sort((a, b) => periodSortKey(b).localeCompare(periodSortKey(a)));
  }, [periodOptions, tasks]);

  const inScope = useMemo(() => {
    const q = query.trim().toLowerCase();
    return tasks.filter(
      (t) =>
        (period === ALL_PERIODS || samePeriod(t.period, period)) &&
        (!staffId || t.assignedStaffId === staffId) &&
        matchService(t.filingType, service) &&
        (!q || [t.tradeName, t.clientName, t.gstin, t.filingType, t.arnNumber].some((v) => (v || '').toLowerCase().includes(q)))
    );
  }, [tasks, period, staffId, service, query]);

  const tabs = useMemo(() => workViewTabs(inScope), [inScope]);
  const visible = useMemo(() => inScope.filter((t) => inWorkView(t, view)), [inScope, view]);

  const groups = useMemo(() => {
    const list = groupByClientAndPeriod(visible, (p) => periodToMonthKey(p) || p.trim().toLowerCase()).map((g) => ({
      ...g,
      priority: topPriority(g.tasks.filter((t) => !isDone(t.status))),
      dueDate: g.tasks.map((t) => t.dueDate).sort()[0] || '',
      name: g.tasks[0].tradeName || g.tasks[0].clientName,
    }));
    return view === 'done'
      ? list.sort((a, b) => b.dueDate.localeCompare(a.dueDate) || a.name.localeCompare(b.name))
      : list.sort((a, b) => byPriorityThenDue(a, b) || a.name.localeCompare(b.name));
  }, [visible, view]);

  const totalPages = Math.max(1, Math.ceil(groups.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const pageGroups = groups.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const pageTasks = pageGroups.flatMap((g) => g.tasks);
  const chosen = visible.filter((t) => selected.has(t.id));
  const allTicked = pageTasks.length > 0 && pageTasks.every((t) => selected.has(t.id));

  const tick = (ids: string[], on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => (on ? next.add(id) : next.delete(id)));
      return next;
    });

  const setStatus = (t: MonthlyTask, status: FilingStatus) => {
    if (status === 'Filed') setFiling(t);
    else if (status !== t.status) onUpdateStatus(t.id, status);
  };

  const markChosen = (status: FilingStatus | 'done') => {
    for (const t of chosen) {
      if (status === 'done') {
        if (!isDone(t.status)) onUpdateStatus(t.id, doneStatus(t.filingType));
      } else if (t.status !== status) onUpdateStatus(t.id, status);
    }
    setSelected(new Set());
  };

  const copyArn = async (arn: string) => {
    try {
      await navigator.clipboard.writeText(arn);
      setCopiedArn(arn);
      setTimeout(() => setCopiedArn(null), 1800);
    } catch {
      /* Clipboard not allowed: the number stays visible to copy by hand. */
    }
  };

  const openCount = inScope.filter((t) => !isDone(t.status)).length;
  const lateCount = inScope.filter((t) => isOverdue(t)).length;
  const showPeriod = period === ALL_PERIODS;
  const periodIdx = showPeriod ? -1 : periods.indexOf(period);
  const notStarted =
    onBulkDelete && !showPeriod ? inScope.filter((t) => ['Docs Pending', 'Overdue'].includes(t.status) && !t.arnNumber && !t.notes) : [];
  const columns = 6 + (showPeriod ? 1 : 0) + (SHOW_OWNER ? 1 : 0);
  const groupNames = serviceTabs.filter((s) => s !== 'All');
  const singleReturns = filingTypes.filter((f) => !groupNames.includes(f));

  const dueNote = (t: MonthlyTask): { text: string; tone: string } => {
    if (isDone(t.status)) {
      const on = isoDay(t.filedDate) || isoDay(t.lastUpdated);
      return { text: on ? `${t.status} ${formatDate(on)}` : t.status, tone: 'text-success' };
    }
    const days = isoDay(t.dueDate) ? daysUntil(isoDay(t.dueDate)) : t.daysRemaining;
    if (days < 0) return { text: `${-days}d late`, tone: 'text-danger' };
    return { text: days === 0 ? 'Today' : `In ${days}d`, tone: days <= dueSoonDays ? 'text-warning' : 'text-fg-subtle' };
  };

  return (
    <div className="space-y-4">
      <PageHeader
        section={section}
        title={title}
        description={`${openCount} open${lateCount ? ` · ${lateCount} overdue` : ''}`}
        actions={
          <>
            {onImportClients && (
              <Button
                variant="secondary"
                icon={ListPlus}
                onClick={() => onImportClients({ period: showPeriod ? undefined : period, service: service !== 'All' ? service : undefined })}
              >
                Import Clients
              </Button>
            )}
            {onAddNewTask && (
              <Button variant="primary" icon={Plus} onClick={() => onAddNewTask(service !== 'All' ? service : undefined)}>
                New Task
              </Button>
            )}
          </>
        }
      />

      <TableCard
        toolbar={
          <>
            <div className="px-3 pt-1 border-b border-line">
              <Tabs className="border-b-0" value={view} onChange={setView} options={tabs} />
            </div>
            <div className="px-3 py-2 border-b border-line">
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center">
                  <IconButton
                    icon={ChevronLeft}
                    label="Earlier period"
                    size="sm"
                    disabled={periods.length === 0 || periodIdx === periods.length - 1}
                    onClick={() => setPeriod(periods[periodIdx + 1])}
                  />
                  <Select aria-label="Period" value={period} onChange={(e) => setPeriod(e.target.value)} className="num h-7 text-xs w-auto">
                    <option value={ALL_PERIODS}>{allPeriodsLabel}</option>
                    {periods.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </Select>
                  <IconButton icon={ChevronRight} label="Later period" size="sm" disabled={periodIdx <= 0} onClick={() => setPeriod(periods[periodIdx - 1])} />
                </div>
                <Select aria-label="Return type" value={service} onChange={(e) => setService(e.target.value)} className="h-7 text-xs w-auto max-w-[180px]">
                  <option value="All">All returns</option>
                  {groupNames.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                  {singleReturns.length > 0 && (
                    <optgroup label="Single return">
                      {singleReturns.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {service !== 'All' && !groupNames.includes(service) && !singleReturns.includes(service) && <option value={service}>{service}</option>}
                </Select>
                {SHOW_OWNER && !selectedStaffId && (
                  <Select aria-label="Owner" value={staffFilter} onChange={(e) => setStaffFilter(e.target.value)} className="h-7 text-xs w-auto">
                    <option value="all">All staff</option>
                    {staffList.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </Select>
                )}
                <SearchInput
                  placeholder="Search clients…"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  wrapperClassName="w-full sm:w-64 sm:ml-auto"
                  className="h-7 text-xs"
                />
              </div>
            </div>
            {chosen.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 bg-subtle border-b border-line text-xs">
                <span className="font-medium text-fg num">
                  {chosen.length} {chosen.length === 1 ? 'return' : 'returns'} selected
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button size="sm" onClick={() => markChosen('In Progress')}>
                    In Progress
                  </Button>
                  <Button size="sm" onClick={() => markChosen('Draft Ready')}>
                    Draft Ready
                  </Button>
                  <Button size="sm" variant="primary" onClick={() => markChosen('done')}>
                    Filed
                  </Button>
                  {onBulkGenerateInvoices && (
                    <Button
                      size="sm"
                      icon={ReceiptText}
                      onClick={async () => {
                        await onBulkGenerateInvoices(chosen);
                        setSelected(new Set());
                      }}
                    >
                      Generate Invoices
                    </Button>
                  )}
                  {onBulkDelete && (
                    <Button
                      size="sm"
                      variant="danger"
                      icon={Trash2}
                      onClick={() =>
                        setConfirmDelete({
                          ids: chosen.map((t) => t.id),
                          title: `Delete ${chosen.length} ${chosen.length === 1 ? 'return' : 'returns'}?`,
                          description: 'The selected returns and their filing status are removed. This cannot be undone.',
                        })
                      }
                    >
                      Delete
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
                    Clear
                  </Button>
                </div>
              </div>
            )}
          </>
        }
        footer={
          <>
            <Pagination page={currentPage} totalPages={totalPages} totalItems={groups.length} pageSize={pageSize} onChange={setPage} noun={groups.length === 1 ? 'row' : 'rows'} />
            {(groups.length > 25 || notStarted.length > 0) && (
              <div className="flex items-center justify-between gap-2 px-3 py-1.5 border-t border-line">
                {notStarted.length > 0 ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    icon={Trash2}
                    onClick={() =>
                      setConfirmDelete({
                        ids: notStarted.map((t) => t.id),
                        title: `Remove ${notStarted.length} returns not started for ${period}?`,
                        description: 'Only returns still at Docs Pending, with no ARN and no notes, are removed. This cannot be undone.',
                      })
                    }
                  >
                    Remove Not Started ({notStarted.length})
                  </Button>
                ) : (
                  <span />
                )}
                {groups.length > 25 && (
                  <Select
                    aria-label="Rows per page"
                    value={String(pageSize)}
                    onChange={(e) => {
                      setPageSize(Number(e.target.value));
                      setPage(1);
                    }}
                    className="num h-7 text-xs w-auto"
                  >
                    {[25, 50, 100].map((n) => (
                      <option key={n} value={n}>
                        {n} per page
                      </option>
                    ))}
                  </Select>
                )}
              </div>
            )}
          </>
        }
      >
        <table className="data-table">
          <thead>
            <tr>
              <th className="w-10 !pr-0">
                <input
                  type="checkbox"
                  aria-label="Select all"
                  checked={allTicked}
                  onChange={() => tick(pageTasks.map((t) => t.id), !allTicked)}
                  className="h-3.5 w-3.5 cursor-pointer align-middle"
                />
              </th>
              <th className="min-w-[220px]">Client</th>
              {showPeriod && <th>Period</th>}
              <th>Return</th>
              <th>Due</th>
              <th>Status</th>
              {SHOW_OWNER && <th>Owner</th>}
              <th className="text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {pageGroups.length === 0 ? (
              <tr>
                <td colSpan={columns} className="!h-auto">
                  <EmptyState
                    title={view === 'open' && !query ? 'Nothing left to do here' : 'No returns match'}
                    description={view === 'open' && !query ? 'Finished returns are under Completed.' : 'Try another tab, period or search term.'}
                  />
                </td>
              </tr>
            ) : (
              pageGroups.map((g) => {
                const first = g.tasks[0];
                const ids = g.tasks.map((t) => t.id);
                const ticked = ids.every((id) => selected.has(id));
                const open = g.tasks.filter((t) => !isDone(t.status));
                const menuItems = [
                  ...(first.clientId ? [{ value: 'client', label: 'Open Client', icon: ArrowUpRight }] : []),
                  ...(onEditTask ? [{ value: 'edit', label: 'Edit', icon: Pencil }] : []),
                  ...(onBulkDelete ? [{ value: 'delete', label: 'Delete', icon: Trash2, danger: true }] : []),
                ];
                return (
                  <tr key={g.key} className={cn(ticked && '!bg-accent/[0.04]')}>
                    <td className="!pr-0 !py-2 !align-top">
                      <div className={LINE}>
                        <input type="checkbox" aria-label={`Select ${g.name}`} checked={ticked} onChange={() => tick(ids, !ticked)} className="h-3.5 w-3.5 cursor-pointer" />
                      </div>
                    </td>
                    <td className="!py-2 !align-top">
                      <div className={cn(LINE, 'gap-1.5 min-w-0')}>
                        <button
                          type="button"
                          disabled={!first.clientId}
                          onClick={() => onSelectClient(first.clientId)}
                          className="max-w-[260px] truncate text-left font-medium text-fg enabled:hover:underline underline-offset-2"
                        >
                          {g.name || 'Unnamed client'}
                        </button>
                        {onSetPriority && open.length > 0 && (
                          <PriorityPicker priority={g.priority} label={g.name} onChange={(p) => onSetPriority(open.map((t) => t.id), p as WorkPriority)} />
                        )}
                      </div>
                    </td>
                    {showPeriod && (
                      <td className="!py-2 !align-top">
                        <div className={LINE}>
                          <Badge className="num">{periodTag(g.period) || '—'}</Badge>
                        </div>
                      </td>
                    )}
                    <td className="!py-2 !align-top whitespace-nowrap">
                      {g.tasks.map((t) => (
                        <div key={t.id} className={cn(LINE, 'text-fg')}>
                          {shortReturn(t.filingType)}
                        </div>
                      ))}
                    </td>
                    <td className="!py-2 !align-top whitespace-nowrap">
                      {g.tasks.map((t) => {
                        const note = dueNote(t);
                        return (
                          <div key={t.id} className={cn(LINE, 'num gap-2')}>
                            <span className="text-fg-muted">{formatDate(t.dueDate)}</span>
                            <span className={cn('text-xs font-medium', note.tone)}>{note.text}</span>
                          </div>
                        );
                      })}
                    </td>
                    <td className="!py-2 !align-top whitespace-nowrap">
                      {g.tasks.map((t) => {
                        const name = shortReturn(t.filingType);
                        const finish = doneStatus(t.filingType);
                        return (
                          <div key={t.id} className={cn(LINE, 'gap-1.5')}>
                            <span className="relative inline-flex">
                              <button
                                type="button"
                                onClick={() => setOpenMenu(openMenu === t.id ? null : t.id)}
                                title={`Update ${name} status`}
                                className="inline-flex items-center gap-1 h-6 px-2 -ml-2 rounded-md hover:bg-hover focus-visible:ring-2 focus-visible:ring-accent/40"
                              >
                                <Badge tone={statusTone(t.status)} dot>
                                  {t.status}
                                </Badge>
                                <ChevronDown className="w-3 h-3 text-fg-faint" />
                              </button>
                              <Menu
                                open={openMenu === t.id}
                                onClose={() => setOpenMenu(null)}
                                title={`${name} status`}
                                items={statusesFor(t.filingType).map((s) => ({ value: s, label: s, selected: s === t.status }))}
                                onSelect={(s) => setStatus(t, s as FilingStatus)}
                              />
                            </span>
                            {!isDone(t.status) && (
                              <IconButton
                                icon={CheckCheck}
                                size="sm"
                                label={`Mark ${name} ${finish.toLowerCase()} for ${g.name}`}
                                className="text-fg-faint hover:text-success"
                                onClick={() => setStatus(t, finish)}
                              />
                            )}
                            {t.arnNumber && (
                              <button
                                type="button"
                                onClick={() => copyArn(t.arnNumber!)}
                                title={`Copy ARN ${t.arnNumber}`}
                                className="ident inline-flex items-center gap-1 text-xs text-fg-subtle hover:text-fg"
                              >
                                {t.arnNumber}
                                {copiedArn === t.arnNumber ? <Check className="w-3 h-3 text-success" /> : <Copy className="w-3 h-3 text-fg-faint" />}
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </td>
                    {SHOW_OWNER && (
                      <td className="!py-2 !align-top text-fg-muted">
                        <div className={LINE}>{staffList.find((s) => s.id === first.assignedStaffId)?.name || '—'}</div>
                      </td>
                    )}
                    <td className="!py-2 !align-top">
                      <div className={cn(LINE, 'justify-end gap-1')}>
                        <Button size="sm" variant="ghost" icon={MessageSquare} onClick={() => onOpenWhatsApp(open[0] || first)}>
                          WhatsApp
                        </Button>
                        {menuItems.length > 0 && (
                          <span className="relative inline-flex">
                            <IconButton icon={MoreHorizontal} label={`More for ${g.name}`} size="sm" onClick={() => setOpenMenu(openMenu === g.key ? null : g.key)} />
                            <Menu
                              open={openMenu === g.key}
                              onClose={() => setOpenMenu(null)}
                              align="right"
                              width="w-36"
                              items={menuItems}
                              onSelect={(v) => {
                                if (v === 'client') onSelectClient(first.clientId);
                                else if (v === 'edit') setEditGroup(g.tasks);
                                else
                                  setConfirmDelete({
                                    ids,
                                    title: ids.length === 1 ? 'Delete this return?' : `Delete these ${ids.length} returns?`,
                                    description: `${g.name} · ${g.tasks.map((t) => shortReturn(t.filingType)).join(', ')} · ${g.period}. This cannot be undone.`,
                                  });
                              }}
                            />
                          </span>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </TableCard>

      {filing && (
        <MarkFiledModal
          title="Mark as filed"
          description={`${filing.tradeName} · ${filing.filingType} · ${filing.period}`}
          initial={filing.arnNumber}
          onClose={() => setFiling(null)}
          onSave={(arn) => onUpdateStatus(filing.id, 'Filed', arn)}
        />
      )}

      {editGroup && onEditTask && <EditReturnsModal tasks={editGroup} staffList={staffList} onClose={() => setEditGroup(null)} onSave={onEditTask} />}

      <ConfirmDialog
        isOpen={!!confirmDelete}
        onClose={() => setConfirmDelete(null)}
        title={confirmDelete?.title || ''}
        description={confirmDelete?.description || ''}
        confirmLabel="Delete"
        danger
        onConfirm={async () => {
          if (!confirmDelete) return;
          await onBulkDelete?.(confirmDelete.ids);
          tick(confirmDelete.ids, false);
        }}
      />
    </div>
  );
};

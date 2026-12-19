import React, { useState } from 'react';
import { 
  MessageSquare, 
  ChevronLeft, 
  ChevronRight, 
  ArrowUpRight, 
  Copy, 
  Check, 
  ChevronDown,
  Plus,
  CalendarPlus,
  ReceiptText
} from 'lucide-react';
import { MonthlyTask, StaffMember, FilingStatus } from '../types/crm';
import { Trash2, Pencil } from 'lucide-react';
import { Avatar, Badge, Button, ConfirmDialog, EmptyState, Field, IconButton, Input, Menu, Modal, PageHeader, Pagination, SearchInput, Select, TableCard, Tabs, Tone, cn, nameInitials, type SectionId } from './ui';
import { useResponsivePageSize } from '../hooks/useResponsivePageSize';
import { currentMonthKey, monthLabel } from '../utils/debtors';

interface ComplianceTaskManagerProps {
  tasks: MonthlyTask[];
  staffList: StaffMember[];
  selectedStaffId: string | null;
  filingTypes?: string[];
  serviceTabs?: string[];
  activeServiceTab?: string;
  onServiceTabChange?: (tab: string) => void;
  hideServiceTabs?: boolean;
  section?: SectionId;
  title?: string;
  description?: string;
  periodOptions?: string[];
  onUpdateStatus: (taskId: string, newStatus: FilingStatus, arn?: string) => void;
  /** Administrators only. */
  onDelete?: (taskId: string) => void;
  onEditTask?: (task: MonthlyTask) => Promise<void> | void;
  onBulkDelete?: (taskIds: string[]) => Promise<void> | void;
  /** Unfiled tasks due within this many days are highlighted. */
  dueSoonDays?: number;
  onOpenWhatsApp: (task: MonthlyTask) => void;
  onSelectClient: (clientId: string) => void;
  onAddNewTask?: (service?: string) => void;
  onBulkGenerateInvoices?: (tasks: MonthlyTask[]) => Promise<void> | void;
  onGenerateMonthTasks?: (options: {
    period: string;
    includeGstr1: boolean;
    includeGstr3b: boolean;
    includeTds: boolean;
  }) => Promise<number> | number;
  /** Names of the clients Generate Month Tasks will use for a period (Master Data lists). */
  getGenerateTargets?: (period: string) => { gst: string[]; tds: string[] };
  /** Admin-only: clears untouched auto-generated tasks (`task-gen-*`) for a period. */
  onClearGeneratedTasks?: (period: string) => Promise<number> | number;
  dueDayConfig?: { gstr1: number; gstr3b: number; tds: number };
}

const ALL_STATUSES: FilingStatus[] = [
  'Docs Pending',
  'In Progress',
  'Draft Ready',
  'Filed',
  'Overdue',
];

export const ComplianceTaskManager: React.FC<ComplianceTaskManagerProps> = ({
  tasks,
  staffList,
  selectedStaffId,
  filingTypes = ['GSTR-1 (Sales)', 'GSTR-3B (Summary)', 'Statutory Audit', 'TDS Payment', 'PF & ESI', 'CMP-08', 'IFF'],
  serviceTabs,
  activeServiceTab: propActiveServiceTab,
  onServiceTabChange: propOnServiceTabChange,
  hideServiceTabs = false,
  section = 'monthly',
  title = 'Monthly Work',
  description,
  periodOptions,
  onUpdateStatus,
  dueSoonDays = 5,
  onOpenWhatsApp,
  onSelectClient,
  onDelete,
  onEditTask,
  onBulkDelete,
  onAddNewTask,
  onBulkGenerateInvoices,
  onGenerateMonthTasks,
  getGenerateTargets,
  onClearGeneratedTasks,
  dueDayConfig = { gstr1: 11, gstr3b: 20, tds: 7 },
}) => {
  const [confirmDelete, setConfirmDelete] = useState<MonthlyTask | null>(null);
  const [editGroup, setEditGroup] = useState<MonthlyTask[] | null>(null);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [internalServiceTab, setInternalServiceTab] = useState<string>('All');

  const activeServiceTab = propActiveServiceTab !== undefined ? propActiveServiceTab : internalServiceTab;
  const setActiveServiceTab = (tab: string) => {
    if (propOnServiceTabChange) propOnServiceTabChange(tab);
    else setInternalServiceTab(tab);
    setCurrentPage(1);
  };
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [filingTypeFilter, setFilingTypeFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const periods = React.useMemo(() => {
    if (periodOptions && periodOptions.length > 0) return ['All Months', ...periodOptions];
    const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const now = new Date();
    const curLabel = `${MONTH_SHORT[now.getMonth()]} ${now.getFullYear()}`;
    const set = new Set<string>(tasks.map((t) => t.period).filter(Boolean));
    set.add(curLabel);
    const sorted = Array.from(set).sort((a, b) => {
      const [ma, ya] = a.split(/\s+/);
      const [mb, yb] = b.split(/\s+/);
      const da = Number(ya || 0) * 12 + MONTH_SHORT.indexOf(ma);
      const db = Number(yb || 0) * 12 + MONTH_SHORT.indexOf(mb);
      return da - db;
    });
    return ['All Months', ...sorted];
  }, [periodOptions, tasks]);
  const [selectedPeriod, setSelectedPeriod] = useState<string>('All Months');
  const [staffFilterState, setStaffFilterState] = useState<string>(selectedStaffId || 'all');
  const [selectedTaskIds, setSelectedTaskIds] = useState<string[]>([]);
  const [openStatusMenuId, setOpenStatusMenuId] = useState<string | null>(null);
  const [copiedArn, setCopiedArn] = useState<string | null>(null);
  const [arnFor, setArnFor] = useState<MonthlyTask | null>(null);
  const [arnInput, setArnInput] = useState('');
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [isGenerateOpen, setIsGenerateOpen] = useState(false);
  const [genPeriod, setGenPeriod] = useState<string>(periods[periods.length - 1] || selectedPeriod);
  const [genGstr1, setGenGstr1] = useState(true);
  const [genGstr3b, setGenGstr3b] = useState(true);
  const [genTds, setGenTds] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [confirmClearGenerated, setConfirmClearGenerated] = useState(false);

  const clearableInPeriodCount = tasks.filter(
    (t) => t.period === selectedPeriod && t.status !== 'Filed' && t.status !== 'Completed' && !t.arnNumber
  ).length;
  const [customPageSize, setCustomPageSize] = useState<number | null>(50);
  const itemsPerPage = customPageSize ?? 50;
  const setItemsPerPage = (n: number) => setCustomPageSize(n);

  const handlePeriodPrev = () => {
    const idx = periods.indexOf(selectedPeriod);
    if (idx > 0) {
      setSelectedPeriod(periods[idx - 1]);
      setCurrentPage(1);
      setSelectedTaskIds([]);
    }
  };

  const handlePeriodNext = () => {
    const idx = periods.indexOf(selectedPeriod);
    if (idx < periods.length - 1) {
      setSelectedPeriod(periods[idx + 1]);
      setCurrentPage(1);
      setSelectedTaskIds([]);
    }
  };

  const matchService = (filingType: string, tab: string) => {
    if (!tab || tab === 'All') return true;
    if (!filingType) return false;
    const f = filingType.toLowerCase();
    const s = tab.toLowerCase();
    if (f === s) return true;
    if (s === 'gst' || s.startsWith('gst')) {
      return f.includes('gst') || f.includes('gstr') || f.includes('cmp-08') || f.includes('iff') || f.includes('qrmp');
    }
    if (s.includes('tds')) return f.includes('tds') || f.includes('24q') || f.includes('26q') || f.includes('27q');
    if (s.includes('pf')) return f.includes('pf') || f.includes('provident');
    if (s.includes('esi')) return f.includes('esi') || f.includes('insurance');
    if (s.includes('accounting') || s.includes('bookkeeping')) return f.includes('account') || f.includes('bookkeeping');
    if (s.includes('mis')) return f.includes('mis');
    if (s.includes('roc')) return f.includes('roc') || f.includes('aoc') || f.includes('mgt') || f.includes('dpt');
    if (s.includes('audit')) return f.includes('audit');
    if (s.includes('itr') || s.includes('income tax')) return f.includes('itr') || f.includes('income tax');
    return f.includes(s) || s.includes(f);
  };

  // Filter tasks
  const effectiveStaffFilter = selectedStaffId || (staffFilterState !== 'all' ? staffFilterState : null);

  const countForService = (tab: string) => {
    return tasks.filter((t) => {
      if (selectedPeriod !== 'All Months' && t.period !== selectedPeriod) return false;
      if (effectiveStaffFilter && t.assignedStaffId !== effectiveStaffFilter) return false;
      return matchService(t.filingType, tab);
    }).length;
  };

  const filteredTasks = tasks.filter((task) => {
    if (selectedPeriod !== 'All Months' && task.period !== selectedPeriod) return false;
    if (effectiveStaffFilter && task.assignedStaffId !== effectiveStaffFilter) return false;
    if (activeServiceTab !== 'All' && !matchService(task.filingType, activeServiceTab)) return false;
    if (statusFilter !== 'all' && task.status !== statusFilter) return false;
    if (filingTypeFilter !== 'all') {
      const fNorm = filingTypeFilter.toLowerCase();
      const tNorm = task.filingType.toLowerCase();
      if (tNorm !== fNorm && !fNorm.includes(tNorm) && !tNorm.includes(fNorm)) return false;
    }
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      return (
        task.clientName.toLowerCase().includes(q) ||
        task.tradeName.toLowerCase().includes(q) ||
        task.gstin.toLowerCase().includes(q) ||
        task.filingType.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const cleanFilingName = (filingType: string) =>
    filingType.replace(/\s*\((sales|summary)\)/gi, '').trim();

  const resolvedFiledIso = (task: MonthlyTask) =>
    task.lastUpdated && /^\d{4}-\d{2}-\d{2}/.test(task.lastUpdated)
      ? task.lastUpdated.slice(0, 10)
      : task.dueDate;

  const formatReturnDueBracket = (task: MonthlyTask) => {
    if (task.status === 'Filed') {
      const fDate = formatHumanReadableDate(resolvedFiledIso(task));
      return fDate ? `(Filed ${fDate})` : '(Filed)';
    }
    if (task.daysRemaining < 0) return `(${Math.abs(task.daysRemaining)}d late)`;
    if (task.daysRemaining === 0) return '(Today)';
    return `(In ${task.daysRemaining}d)`;
  };

  const groupedRows = React.useMemo(() => {
    const map = new Map<string, { key: string; primaryTask: MonthlyTask; tasks: MonthlyTask[] }>();
    for (const task of filteredTasks) {
      const key = (task.clientId || task.tradeName || task.clientName).trim().toLowerCase();
      const existing = map.get(key);
      if (existing) {
        existing.tasks.push(task);
      } else {
        map.set(key, { key, primaryTask: task, tasks: [task] });
      }
    }
    return Array.from(map.values()).map((g) => ({
      ...g,
      tasks: [...g.tasks].sort((a, b) => a.filingType.localeCompare(b.filingType)),
    }));
  }, [filteredTasks]);

  const totalPages = Math.ceil(groupedRows.length / itemsPerPage) || 1;
  const paginatedGroups = groupedRows.slice(
    (currentPage - 1) * itemsPerPage,
    currentPage * itemsPerPage
  );
  const paginatedTasks = paginatedGroups.flatMap((g) => g.tasks);

  const getStaff = (id: string) => staffList.find((s) => s.id === id);

  // Tab counts dynamically computed based on activeServiceTab
  const countForStatus = (status: string) => {
    return tasks.filter((t) => {
      if (selectedPeriod !== 'All Months' && t.period !== selectedPeriod) return false;
      if (effectiveStaffFilter && t.assignedStaffId !== effectiveStaffFilter) return false;
      if (activeServiceTab !== 'All' && !matchService(t.filingType, activeServiceTab)) return false;
      if (status === 'all') return true;
      return t.status === status;
    }).length;
  };

  const tabs = [
    { id: 'all', label: 'All', count: countForStatus('all') },
    { id: 'Docs Pending', label: 'Docs Pending', count: countForStatus('Docs Pending') },
    { id: 'In Progress', label: 'In Progress', count: countForStatus('In Progress') },
    { id: 'Draft Ready', label: 'Draft Ready', count: countForStatus('Draft Ready') },
    { id: 'Filed', label: 'Filed', count: countForStatus('Filed') },
    { id: 'Overdue', label: 'Overdue', count: countForStatus('Overdue') },
  ];

  // Bulk Selection
  const allCurrentSelected = paginatedTasks.length > 0 && paginatedTasks.every((t) => selectedTaskIds.includes(t.id));

  const toggleSelectAll = () => {
    if (allCurrentSelected) {
      setSelectedTaskIds((prev) => prev.filter((id) => !paginatedTasks.some((t) => t.id === id)));
    } else {
      const pageIds = paginatedTasks.map((t) => t.id);
      setSelectedTaskIds((prev) => Array.from(new Set([...prev, ...pageIds])));
    }
  };

  const toggleSelectGroup = (groupTasks: MonthlyTask[]) => {
    const ids = groupTasks.map((t) => t.id);
    const allInGroupSelected = ids.every((id) => selectedTaskIds.includes(id));
    if (allInGroupSelected) {
      setSelectedTaskIds((prev) => prev.filter((id) => !ids.includes(id)));
    } else {
      setSelectedTaskIds((prev) => Array.from(new Set([...prev, ...ids])));
    }
  };

  const handleBulkStatusUpdate = (status: FilingStatus) => {
    selectedTaskIds.forEach((id) => onUpdateStatus(id, status));
    setSelectedTaskIds([]);
  };

  const handleCopyArn = (arn: string, e: React.MouseEvent) => {
    e.stopPropagation();
    navigator.clipboard.writeText(arn);
    setCopiedArn(arn);
    setTimeout(() => setCopiedArn(null), 1800);
  };

  const formatHumanReadableDate = (dateStr: string) => {
    if (!dateStr) return '';
    if (dateStr.includes('-')) {
      const parts = dateStr.split('-');
      if (parts.length === 3) {
        const year = parseInt(parts[0], 10);
        const month = parseInt(parts[1], 10) - 1;
        const day = parseInt(parts[2], 10);
        const d = new Date(year, month, day);
        if (!isNaN(d.getTime())) {
          return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
        }
      }
    }
    return dateStr;
  };

  const statusBadgeTone: Record<FilingStatus, Tone> = {
    Filed: 'success',
    Completed: 'success',
    'Draft Ready': 'info',
    'Under Review': 'info',
    'In Progress': 'neutral',
    'Docs Pending': 'warning',
    Overdue: 'danger',
  };

  const renderDueDateCell = (task: MonthlyTask) => {
    const formatted = formatHumanReadableDate(task.dueDate);
    const filedFormatted = task.status === 'Filed' ? formatHumanReadableDate(resolvedFiledIso(task)) : '';
    let rel: React.ReactNode = null;
    if (task.status === 'Filed') {
      rel = <span className="text-success">Filed {filedFormatted}</span>;
    } else {
      if (task.daysRemaining < 0) rel = <span className="text-danger">{Math.abs(task.daysRemaining)}d late</span>;
      else if (task.daysRemaining <= dueSoonDays) rel = <span className="text-warning">{task.daysRemaining === 0 ? 'Today' : `In ${task.daysRemaining}d`}</span>;
      else rel = <span className="text-fg-subtle">In {task.daysRemaining}d</span>;
    }
    return (
      <div className="num">
        <div className={cn('text-sm', task.status === 'Filed' ? 'text-fg-subtle' : 'text-fg')}>{formatted}</div>
        {rel && <div className="text-xs font-medium">{rel}</div>}
      </div>
    );
  };

  const periodIdx = periods.indexOf(selectedPeriod);

  return (
    <div className="space-y-4">
      <PageHeader
        section={section}
        title={hideServiceTabs && activeServiceTab !== 'All' ? `${title} · ${activeServiceTab}` : title}
        description={description || `${filteredTasks.length} tasks · Compliance & filing workflow`}
        actions={
          <>
            <div className="flex items-center h-8 rounded-md border border-line bg-surface shadow-xs shrink-0">
              <IconButton icon={ChevronLeft} label="Previous period" size="sm" onClick={handlePeriodPrev} disabled={periodIdx === 0} />
              <span className="num px-2.5 min-w-[76px] whitespace-nowrap text-center text-sm font-medium text-fg select-none">
                {selectedPeriod}
              </span>
              <IconButton icon={ChevronRight} label="Next period" size="sm" onClick={handlePeriodNext} disabled={periodIdx === periods.length - 1} />
            </div>
            {!selectedStaffId && (
              <Select
                value={staffFilterState}
                onChange={(e) => {
                  setStaffFilterState(e.target.value);
                  setCurrentPage(1);
                }}
                className="w-auto min-w-[128px]"
              >
                <option value="all">All Staff</option>
                {staffList.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            )}
            {section === 'monthly' && onGenerateMonthTasks && (
              <Button
                variant="secondary"
                size="md"
                icon={CalendarPlus}
                onClick={() => {
                  setGenPeriod(
                    selectedPeriod !== 'All Months'
                      ? selectedPeriod
                      : (periods.filter((p) => p !== 'All Months').slice(-1)[0] || monthLabel(currentMonthKey(), true))
                  );
                  setIsGenerateOpen(true);
                }}
              >
                Generate Month Tasks
              </Button>
            )}
            {(section === 'monthly' || section === 'quarterly') && onClearGeneratedTasks && clearableInPeriodCount > 0 && (
              <Button
                variant="danger"
                size="md"
                icon={Trash2}
                onClick={() => setConfirmClearGenerated(true)}
                title="Clear all unfiled tasks for this month"
              >
                Clear Unfiled ({clearableInPeriodCount})
              </Button>
            )}
            {onAddNewTask && (
              <Button
                variant="primary"
                size="md"
                icon={Plus}
                onClick={() => onAddNewTask(activeServiceTab !== 'All' ? activeServiceTab : undefined)}
              >
                New Task
              </Button>
            )}
          </>
        }
      />

      <TableCard
        toolbar={
          <>
            {!hideServiceTabs && serviceTabs && serviceTabs.length > 0 && (
              <div className="px-3 border-b border-line bg-subtle/30">
                <Tabs
                  className="border-b-0"
                  value={activeServiceTab}
                  onChange={(tab) => {
                    setActiveServiceTab(tab);
                    setCurrentPage(1);
                  }}
                  options={serviceTabs.map((tab) => ({
                    value: tab,
                    label: tab,
                    count: countForService(tab),
                  }))}
                />
              </div>
            )}
            <div className="px-3 pt-1 flex flex-col lg:flex-row lg:items-end justify-between gap-2 border-b border-line">
              <Tabs
                className="border-b-0"
                value={statusFilter}
                onChange={(v) => {
                  setStatusFilter(v);
                  setCurrentPage(1);
                }}
                options={tabs.map((t) => ({ value: t.id, label: t.label, count: t.count }))}
              />
              <div className="flex items-center gap-2 pb-2">
                <Select
                  value={filingTypeFilter}
                  onChange={(e) => {
                    setFilingTypeFilter(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="h-7 text-xs w-auto"
                >
                  <option value="all">All returns</option>
                  {(activeServiceTab !== 'All'
                    ? filingTypes.filter((type) => matchService(type, activeServiceTab))
                    : filingTypes
                  ).map((type) => (
                    <option key={type} value={type}>
                      {type}
                    </option>
                  ))}
                </Select>
                <SearchInput
                  placeholder="Search clients…"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setCurrentPage(1);
                  }}
                  wrapperClassName="w-40 sm:w-52"
                  className="h-7 text-xs"
                />
                <Select
                  aria-label="Items per page"
                  value={String(itemsPerPage)}
                  onChange={(e) => {
                    setItemsPerPage(Number(e.target.value));
                    setCurrentPage(1);
                  }}
                  className="h-7 text-xs w-auto font-mono"
                >
                  <option value="25">25 / page</option>
                  <option value="50">50 / page</option>
                  <option value="100">100 / page</option>
                </Select>
              </div>
            </div>
            {selectedTaskIds.length > 0 && (
              <div className="flex items-center justify-between gap-3 px-3 h-10 bg-subtle border-b border-line text-xs animate-fade-in">
                <span className="font-medium text-fg num">{selectedTaskIds.length} selected</span>
                <div className="flex items-center gap-1.5">
                  <span className="text-fg-subtle mr-1">Mark as</span>
                  <Button size="sm" onClick={() => handleBulkStatusUpdate('Draft Ready')}>
                    Draft Ready
                  </Button>
                  <Button size="sm" variant="primary" onClick={() => handleBulkStatusUpdate('Filed')}>
                    Filed
                  </Button>
                  {onBulkGenerateInvoices && (
                    <Button
                      size="sm"
                      variant="accent"
                      icon={ReceiptText}
                      onClick={async () => {
                        const chosen = tasks.filter((t) => selectedTaskIds.includes(t.id));
                        if (chosen.length === 0) return;
                        await onBulkGenerateInvoices(chosen);
                        setSelectedTaskIds([]);
                      }}
                    >
                      Generate Invoices
                    </Button>
                  )}
                  {(onBulkDelete || onDelete) && (
                    <Button
                      size="sm"
                      variant="danger"
                      icon={Trash2}
                      onClick={() => setConfirmBulkDelete(true)}
                    >
                      Delete ({selectedTaskIds.length})
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" onClick={() => setSelectedTaskIds([])}>
                    Clear
                  </Button>
                </div>
              </div>
            )}
          </>
        }
        footer={
          <Pagination
            page={currentPage}
            totalPages={totalPages}
            totalItems={groupedRows.length}
            pageSize={itemsPerPage}
            onChange={setCurrentPage}
            noun="clients"
          />
        }
      >
        <table className="data-table">
          <thead>
            <tr>
              <th className="w-10 !pr-0">
                <input type="checkbox" aria-label="Select all" checked={allCurrentSelected} onChange={toggleSelectAll} className="h-3.5 w-3.5 cursor-pointer align-middle" />
              </th>
              <th className="min-w-[220px]">Client</th>
              <th>Return</th>
              <th>Owner</th>
              <th>Status</th>
              <th className="text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {paginatedGroups.length === 0 ? (
              <tr>
                <td colSpan={6} className="!h-auto">
                  <EmptyState title="No tasks match these filters" description="Try another status, return type or search term." />
                </td>
              </tr>
            ) : (
              paginatedGroups.map((group) => {
                const task = group.primaryTask;
                const staff = getStaff(task.assignedStaffId);
                const isSelected = group.tasks.every((t) => selectedTaskIds.includes(t.id));
                const isAllFiled = group.tasks.every((t) => t.status === 'Filed');
                const hasMultiple = group.tasks.length > 1;

                return (
                  <tr key={group.key} className={cn('group', isSelected && '!bg-accent/[0.04]')}>
                    <td className="!pr-0">
                      <input type="checkbox" aria-label={`Select ${task.tradeName}`} checked={isSelected} onChange={() => toggleSelectGroup(group.tasks)} className="h-3.5 w-3.5 cursor-pointer align-middle" />
                    </td>
                    <td className="py-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Avatar initials={nameInitials(task.clientName)} seed={task.clientName} size="md" className="rounded-lg" />
                        <div className="min-w-0">
                          <button onClick={() => onSelectClient(task.clientId)} className="block max-w-xs truncate text-left font-medium text-fg hover:underline underline-offset-2">
                            {task.tradeName}
                          </button>
                          <div className="ident text-fg-subtle mt-0.5">{task.gstin}</div>
                        </div>
                      </div>
                    </td>
                    <td className="py-2 text-fg whitespace-nowrap">
                      <div className="space-y-1">
                        {group.tasks.map((t) => {
                          const isGst = t.filingType.toLowerCase().includes('gst') || t.filingType.toLowerCase().includes('gstr');
                          const shortName = cleanFilingName(t.filingType);
                          const bracket = formatReturnDueBracket(t);
                          return (
                            <div key={t.id} className="flex items-center gap-1.5 text-xs">
                              {isGst && (
                                <input
                                  type="checkbox"
                                  checked={t.status === 'Filed'}
                                  onChange={() => {
                                    if (t.status === 'Filed') {
                                      onUpdateStatus(t.id, 'Docs Pending');
                                    } else {
                                      setArnFor(t);
                                      setArnInput(t.arnNumber || '');
                                    }
                                  }}
                                  aria-label={`Mark ${shortName} filed for ${t.tradeName}`}
                                  className="h-3.5 w-3.5 cursor-pointer shrink-0"
                                />
                              )}
                              <span className={cn('font-medium', t.status === 'Filed' && 'text-fg-subtle')}>{shortName}</span>
                              <span
                                className={cn(
                                  'text-2xs num',
                                  t.status === 'Filed'
                                    ? 'text-success'
                                    : t.daysRemaining < 0
                                    ? 'text-danger'
                                    : t.daysRemaining <= dueSoonDays
                                    ? 'text-warning'
                                    : 'text-fg-subtle'
                                )}
                              >
                                {bracket}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </td>
                    <td>
                      <div className="flex items-center gap-2 whitespace-nowrap">
                        {staff && <Avatar initials={staff.initials} seed={staff.name} size="xs" />}
                        <span className={staff ? 'text-fg' : 'text-fg-faint'}>{staff?.name || 'Unassigned'}</span>
                      </div>
                    </td>
                    <td className="py-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {group.tasks.map((t) => {
                          const shortName = cleanFilingName(t.filingType);
                          return (
                            <div key={t.id} className="flex items-center gap-1">
                              <div className="relative">
                                <button
                                  type="button"
                                  onClick={() => setOpenStatusMenuId(openStatusMenuId === t.id ? null : t.id)}
                                  className={cn(
                                    'inline-flex items-center gap-1 rounded-md focus-visible:ring-2 focus-visible:ring-accent/40',
                                    hasMultiple && 'px-1.5 py-0.5 border border-line bg-subtle/50 hover:bg-hover'
                                  )}
                                  title={`Update ${shortName} status`}
                                >
                                  {hasMultiple && <span className="text-2xs font-semibold text-fg-subtle">{shortName}:</span>}
                                  <Badge tone={statusBadgeTone[t.status]} dot>
                                    {t.status}
                                  </Badge>
                                  <ChevronDown className="w-3 h-3 text-fg-faint opacity-0 group-hover:opacity-100 transition-opacity" />
                                </button>
                                <Menu
                                  open={openStatusMenuId === t.id}
                                  onClose={() => setOpenStatusMenuId(null)}
                                  title={`Set ${shortName} status`}
                                  items={ALL_STATUSES.map((st) => ({ value: st, label: st, selected: t.status === st }))}
                                  onSelect={(v) => {
                                    if (v === 'Filed') {
                                      setArnFor(t);
                                      setArnInput(t.arnNumber || '');
                                    } else onUpdateStatus(t.id, v as FilingStatus);
                                  }}
                                />
                              </div>

                              {t.arnNumber && (
                                <button
                                  type="button"
                                  onClick={(e) => handleCopyArn(t.arnNumber!, e)}
                                  className="group/arn inline-flex items-center gap-1 h-5 px-1.5 rounded-sm border border-line ident text-2xs text-fg-subtle hover:text-fg transition-colors"
                                  title={`Copy ARN ${t.arnNumber}`}
                                >
                                  {t.arnNumber}
                                  {copiedArn === t.arnNumber ? (
                                    <Check className="w-3 h-3 text-success" />
                                  ) : (
                                    <Copy className="w-3 h-3 opacity-0 group-hover/arn:opacity-100 transition-opacity" />
                                  )}
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </td>
                    <td className="text-right">
                      <div className="flex items-center justify-end gap-1">
                        <Button
                          size="sm"
                          variant="secondary"
                          icon={MessageSquare}
                          onClick={() => onOpenWhatsApp(task)}
                          className="h-7 text-xs font-medium"
                        >
                          {isAllFiled ? 'Receipt' : 'WhatsApp'}
                        </Button>
                        <IconButton icon={ArrowUpRight} label="View client account" size="sm" onClick={() => onSelectClient(task.clientId)} />
                        {onEditTask && <IconButton icon={Pencil} label="Edit task" size="sm" onClick={() => setEditGroup(group.tasks)} />}
                        {onDelete && <IconButton icon={Trash2} label="Delete task" size="sm" className="hover:text-danger" onClick={() => setConfirmDelete(task)} />}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </TableCard>

      <Modal
        isOpen={!!arnFor}
        onClose={() => setArnFor(null)}
        size="sm"
        title="Mark as filed"
        description={arnFor ? `${arnFor.tradeName} · ${arnFor.filingType} · ${arnFor.period}` : undefined}
        footer={
          <>
            <Button variant="ghost" onClick={() => setArnFor(null)}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" form="task-arn-form">
              Mark Filed
            </Button>
          </>
        }
      >
        <form
          id="task-arn-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!arnFor) return;
            onUpdateStatus(arnFor.id, 'Filed', arnInput.trim());
            setArnFor(null);
          }}
        >
          <Field label="ARN / acknowledgement number" hint="From the portal acknowledgement. Leave blank if not yet available.">
            <Input autoFocus value={arnInput} onChange={(e) => setArnInput(e.target.value.toUpperCase())} placeholder="AA3211260481234" className="font-mono" />
          </Field>
        </form>
      </Modal>

      {editGroup && onEditTask && (
        <EditTaskGroupModal tasks={editGroup} staffList={staffList} onClose={() => setEditGroup(null)} onSave={onEditTask} />
      )}

      <ConfirmDialog
        isOpen={!!confirmDelete}
        onClose={() => setConfirmDelete(null)}
        title="Delete this task?"
        description="This permanently removes the task and its filing status."
        confirmLabel="Delete Task"
        danger
        onConfirm={() => confirmDelete && onDelete?.(confirmDelete.id)}
      />

      <ConfirmDialog
        isOpen={confirmBulkDelete}
        onClose={() => setConfirmBulkDelete(false)}
        title={`Delete ${selectedTaskIds.length} selected task${selectedTaskIds.length === 1 ? '' : 's'}?`}
        description="Are you sure? This permanently removes all selected compliance tasks and cannot be undone."
        confirmLabel={`Delete ${selectedTaskIds.length} Tasks`}
        danger
        onConfirm={async () => {
          if (onBulkDelete) {
            await onBulkDelete(selectedTaskIds);
          } else if (onDelete) {
            for (const id of selectedTaskIds) onDelete(id);
          }
          setSelectedTaskIds([]);
        }}
      />

      {onClearGeneratedTasks && (
        <ConfirmDialog
          isOpen={confirmClearGenerated}
          onClose={() => setConfirmClearGenerated(false)}
          title={`Clear ${clearableInPeriodCount} unfiled tasks for ${selectedPeriod}?`}
          description={`This deletes all unfiled tasks (Docs Pending, In Progress, Draft Ready, Overdue) for ${selectedPeriod}. Any tasks already marked Filed or with an ARN are kept.`}
          confirmLabel="Clear Unfiled"
          danger
          onConfirm={() => {
            onClearGeneratedTasks(selectedPeriod);
            setConfirmClearGenerated(false);
          }}
        />
      )}

      {onGenerateMonthTasks && (
        <Modal
          isOpen={isGenerateOpen}
          onClose={() => setIsGenerateOpen(false)}
          title="Generate Monthly Compliance Tasks"
          description="Creates tasks only for clients on the Monthly GST (and TDS) lists in Master Data, using your due-date rules."
          size="md"
          footer={
            <>
              <Button variant="ghost" onClick={() => setIsGenerateOpen(false)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                disabled={isGenerating || (!genGstr1 && !genGstr3b && !genTds)}
                onClick={async () => {
                  setIsGenerating(true);
                  try {
                    await onGenerateMonthTasks({
                      period: genPeriod,
                      includeGstr1: genGstr1,
                      includeGstr3b: genGstr3b,
                      includeTds: genTds,
                    });
                    setSelectedPeriod(genPeriod);
                    setIsGenerateOpen(false);
                  } finally {
                    setIsGenerating(false);
                  }
                }}
              >
                {isGenerating ? 'Generating…' : 'Generate Tasks'}
              </Button>
            </>
          }
        >
          <div className="space-y-4">
            <Field label="Filing period">
              <Select value={genPeriod} onChange={(e) => setGenPeriod(e.target.value)}>
                {periods.filter((p) => p !== 'All Months').map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </Select>
            </Field>

            <div className="space-y-2">
              <div className="text-xs font-semibold uppercase tracking-wider text-fg-subtle">
                Returns to generate (due in following month)
              </div>
              <label className="flex items-center justify-between p-2.5 rounded-md border border-line bg-subtle/40 cursor-pointer">
                <span className="flex items-center gap-2 text-sm text-fg">
                  <input
                    type="checkbox"
                    checked={genGstr1}
                    onChange={(e) => setGenGstr1(e.target.checked)}
                    className="rounded text-accent"
                  />
                  <span>GSTR-1 (Sales)</span>
                </span>
                <span className="num text-xs text-fg-subtle">Due {dueDayConfig.gstr1}th</span>
              </label>

              <label className="flex items-center justify-between p-2.5 rounded-md border border-line bg-subtle/40 cursor-pointer">
                <span className="flex items-center gap-2 text-sm text-fg">
                  <input
                    type="checkbox"
                    checked={genGstr3b}
                    onChange={(e) => setGenGstr3b(e.target.checked)}
                    className="rounded text-accent"
                  />
                  <span>GSTR-3B (Summary)</span>
                </span>
                <span className="num text-xs text-fg-subtle">Due {dueDayConfig.gstr3b}th</span>
              </label>

              <label className="flex items-center justify-between p-2.5 rounded-md border border-line bg-subtle/40 cursor-pointer">
                <span className="flex items-center gap-2 text-sm text-fg">
                  <input
                    type="checkbox"
                    checked={genTds}
                    onChange={(e) => setGenTds(e.target.checked)}
                    className="rounded text-accent"
                  />
                  <span>TDS Payment</span>
                </span>
                <span className="num text-xs text-fg-subtle">Due {dueDayConfig.tds}th</span>
              </label>
            </div>

            {getGenerateTargets && (() => {
              const t = getGenerateTargets(genPeriod);
              const showGst = genGstr1 || genGstr3b;
              return (
                <div className="space-y-1.5 text-sm">
                  {showGst && (
                    <details className="rounded-md border border-line px-3 py-2">
                      <summary className="cursor-pointer text-fg">
                        GST returns for <span className="num font-semibold">{t.gst.length}</span> clients on the Monthly GST list
                      </summary>
                      <div className="mt-2 max-h-40 overflow-y-auto text-xs text-fg-muted leading-relaxed">
                        {t.gst.length ? t.gst.join(', ') : 'No clients on the Monthly GST list in Master Data for this month.'}
                      </div>
                    </details>
                  )}
                  {genTds && (
                    <details className="rounded-md border border-line px-3 py-2">
                      <summary className="cursor-pointer text-fg">
                        TDS for <span className="num font-semibold">{t.tds.length}</span> clients on the TDS list
                      </summary>
                      <div className="mt-2 max-h-40 overflow-y-auto text-xs text-fg-muted leading-relaxed">
                        {t.tds.length ? t.tds.join(', ') : 'No clients on the TDS list in Master Data for this month.'}
                      </div>
                    </details>
                  )}
                </div>
              );
            })()}

            <p className="text-xs text-fg-subtle">
              Existing tasks for the same client, return type, and period are automatically skipped. Due-date days can be changed anytime in <strong>Settings → Preferences</strong>.
            </p>
          </div>
        </Modal>
      )}
    </div>
  );
};

/** Edit one client's returns for a period: owner and notes for all, due date and ARN per return. */
const EditTaskGroupModal: React.FC<{
  tasks: MonthlyTask[];
  staffList: StaffMember[];
  onClose: () => void;
  onSave: (task: MonthlyTask) => Promise<void> | void;
}> = ({ tasks, staffList, onClose, onSave }) => {
  const first = tasks[0];
  const initialStaffId = first.assignedStaffId || '';
  const initialNotes = first.notes || '';
  const [staffId, setStaffId] = useState(initialStaffId);
  const [notes, setNotes] = useState(initialNotes);
  const [rows, setRows] = useState(tasks.map((t) => ({ id: t.id, dueDate: t.dueDate || '', arn: t.arnNumber || '' })));
  const [saving, setSaving] = useState(false);

  const setRow = (id: string, patch: Partial<{ dueDate: string; arn: string }>) =>
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const staffChanged = staffId !== initialStaffId;
      const notesChanged = notes.trim() !== initialNotes.trim();
      for (const t of tasks) {
        const r = rows.find((x) => x.id === t.id)!;
        const next: MonthlyTask = {
          ...t,
          assignedStaffId: staffChanged ? staffId : t.assignedStaffId,
          notes: notesChanged ? (notes.trim() || undefined) : t.notes,
          dueDate: r.dueDate || t.dueDate,
          arnNumber: r.arn.trim() || undefined,
        };
        const changed =
          next.assignedStaffId !== t.assignedStaffId ||
          (next.notes || '') !== (t.notes || '') ||
          next.dueDate !== t.dueDate ||
          (next.arnNumber || '') !== (t.arnNumber || '');
        if (changed) await onSave(next);
      }
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Edit task"
      description={`${first.tradeName} · ${first.period}`}
      size="md"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="edit-compliance-task-form" disabled={saving}>
            {saving ? 'Saving…' : 'Save Changes'}
          </Button>
        </>
      }
    >
      <form id="edit-compliance-task-form" onSubmit={submit} className="space-y-4">
        <Field label="Owner">
          <Select value={staffId} onChange={(e) => setStaffId(e.target.value)}>
            <option value="">Unassigned</option>
            {staffList.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </Field>
        {tasks.map((t) => {
          const r = rows.find((x) => x.id === t.id)!;
          return (
            <div key={t.id} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label={`${t.filingType} due date`} required>
                <Input type="date" value={r.dueDate} onChange={(e) => setRow(t.id, { dueDate: e.target.value })} required className="num" />
              </Field>
              <Field label={`${t.filingType} ARN`}>
                <Input value={r.arn} onChange={(e) => setRow(t.id, { arn: e.target.value.toUpperCase() })} className="font-mono" />
              </Field>
            </div>
          );
        })}
        <Field label="Notes">
          <Input value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
      </form>
    </Modal>
  );
};

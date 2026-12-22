import React, { useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, ListPlus, MessageSquare, MoreHorizontal, Pencil, Plus, Trash2 } from 'lucide-react';
import { ITRFiling, ITRStatus, StaffMember, WorkPriority } from '../types/crm';
import {
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  Field,
  IconButton,
  Input,
  Menu,
  Modal,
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
import { PriorityPicker } from './Priority';
import { MarkFiledModal, OwnerField, PriorityField } from './ComplianceDialogs';
import { SHOW_OWNER } from '../config/features';
import { useFeeAccess } from '../utils/feeAccess';
import { ANNUAL_GROUPS, annualServiceFor, matchAnnual } from '../utils/services';
import { WorkView, byPriorityThenDue, daysUntil, inWorkView, isDone, isOverdue, workViewTabs } from '../utils/work';

interface ITRFilingsManagerProps {
  itrFilings: ITRFiling[];
  staffList: StaffMember[];
  selectedStaffId: string | null;
  title?: string;
  activeGroup: string;
  activeSub: string;
  onGroupChange: (group: string, sub: string) => void;
  onOpenWhatsApp: (itr: ITRFiling) => void;
  onSelectClient: (clientId: string) => void;
  onUpdateITRStatus: (id: string, newStatus: ITRStatus, ackNo?: string) => void;
  onSetPriority?: (ids: string[], priority: WorkPriority) => void;
  onAddNewTask?: (service?: string) => void;
  onImportClients?: (options: { service?: string }) => void;
  /** Administrators only. */
  onDelete?: (ids: string[]) => Promise<void> | void;
  onEditITR?: (itr: ITRFiling) => Promise<void> | void;
  /** Returns due within this many days are flagged. */
  dueSoonDays?: number;
}

const STATUSES: { value: ITRStatus; label: string }[] = [
  { value: 'Docs Pending', label: 'Docs pending' },
  { value: '26AS Reconciled', label: '26AS reconciled' },
  { value: 'Draft Computation', label: 'Computation' },
  { value: 'Client Confirmed', label: 'Approved' },
  { value: 'Filed & e-Verified', label: 'Filed & verified' },
];
const PAGE_SIZE = 50;

export const ITRFilingsManager: React.FC<ITRFilingsManagerProps> = ({
  itrFilings,
  staffList,
  selectedStaffId,
  title = 'Annual Compliance',
  activeGroup,
  activeSub,
  onGroupChange,
  onOpenWhatsApp,
  onSelectClient,
  onUpdateITRStatus,
  onSetPriority,
  onAddNewTask,
  onImportClients,
  onDelete,
  onEditITR,
  dueSoonDays = 10,
}) => {
  const [view, setView] = useState<WorkView>('open');
  const [year, setYear] = useState('all');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [filing, setFiling] = useState<ITRFiling | null>(null);
  const [editing, setEditing] = useState<ITRFiling | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string[] | null>(null);

  useEffect(() => {
    setPage(1);
    setSelected(new Set());
  }, [view, year, query, activeGroup, activeSub, selectedStaffId]);

  const years = useMemo(() => Array.from(new Set(itrFilings.map((i) => i.assessmentYear).filter(Boolean))).sort().reverse(), [itrFilings]);

  const inScope = useMemo(() => {
    const q = query.trim().toLowerCase();
    return itrFilings.filter(
      (i) =>
        (!selectedStaffId || i.assignedStaffId === selectedStaffId) &&
        (year === 'all' || i.assessmentYear === year) &&
        matchAnnual(i, activeGroup, activeSub) &&
        (!q || [i.clientName, i.pan, i.itrForm, i.entityType, i.acknowledgmentNo].some((v) => (v || '').toLowerCase().includes(q)))
    );
  }, [itrFilings, selectedStaffId, year, activeGroup, activeSub, query]);

  const rows = useMemo(() => {
    const list = inScope.filter((i) => inWorkView(i, view));
    return view === 'done'
      ? list.sort((a, b) => b.dueDate.localeCompare(a.dueDate) || a.clientName.localeCompare(b.clientName))
      : list.sort((a, b) => Number(isDone(a.status)) - Number(isDone(b.status)) || byPriorityThenDue(a, b) || a.clientName.localeCompare(b.clientName));
  }, [inScope, view]);

  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pageRows = rows.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  const chosen = rows.filter((i) => selected.has(i.id));
  const allTicked = pageRows.length > 0 && pageRows.every((i) => selected.has(i.id));
  const tick = (ids: string[], on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => (on ? next.add(id) : next.delete(id)));
      return next;
    });

  const markChosen = (status: ITRStatus) => {
    chosen.forEach((i) => i.status !== status && onUpdateITRStatus(i.id, status));
    setSelected(new Set());
  };

  const openCount = inScope.filter((i) => !isDone(i.status)).length;
  const lateCount = inScope.filter((i) => isOverdue(i)).length;
  const defaultService = annualServiceFor(activeGroup, activeSub);

  const dueNote = (i: ITRFiling): { text: string; tone: string } => {
    if (isDone(i.status)) return { text: i.filedDate ? `Filed ${formatDate(i.filedDate.slice(0, 10))}` : 'Filed', tone: 'text-success' };
    const days = daysUntil(i.dueDate);
    if (!Number.isFinite(days)) return { text: '', tone: '' };
    if (days < 0) return { text: `${-days}d late`, tone: 'text-danger' };
    return { text: days === 0 ? 'Today' : `In ${days}d`, tone: days <= dueSoonDays ? 'text-warning' : 'text-fg-subtle' };
  };

  return (
    <div className="space-y-4">
      <PageHeader
        section="itr"
        title={title}
        description={`${openCount} open${lateCount ? ` · ${lateCount} overdue` : ''}`}
        actions={
          <>
            {onImportClients && (
              <Button variant="secondary" icon={ListPlus} onClick={() => onImportClients({ service: defaultService })}>
                Import Clients
              </Button>
            )}
            {onAddNewTask && (
              <Button variant="primary" icon={Plus} onClick={() => onAddNewTask(defaultService)}>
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
              <Tabs className="border-b-0" value={view} onChange={setView} options={workViewTabs(inScope)} />
            </div>
            <div className="px-3 py-2 border-b border-line">
              <div className="flex flex-wrap items-center gap-2">
                <Select aria-label="Year" value={year} onChange={(e) => setYear(e.target.value)} className="num h-7 text-xs w-auto">
                  <option value="all">All years</option>
                  {years.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </Select>
                <Select
                  aria-label="Return type"
                  value={`${activeGroup}|${activeSub}`}
                  onChange={(e) => {
                    const [g, s] = e.target.value.split('|');
                    onGroupChange(g, s);
                  }}
                  className="h-7 text-xs w-auto"
                >
                  <option value="All|All">All returns</option>
                  {ANNUAL_GROUPS.map((g) => (
                    <optgroup key={g.group} label={g.group}>
                      <option value={`${g.group}|All`}>{g.group}: all</option>
                      {g.items.map((s) => (
                        <option key={s} value={`${g.group}|${s}`}>
                          {s}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </Select>
                <SearchInput
                  placeholder="Search client or PAN…"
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
                  <Button size="sm" onClick={() => markChosen('Draft Computation')}>
                    Computation
                  </Button>
                  <Button size="sm" variant="primary" onClick={() => markChosen('Filed & e-Verified')}>
                    Filed
                  </Button>
                  {onDelete && (
                    <Button size="sm" variant="danger" icon={Trash2} onClick={() => setConfirmDelete(chosen.map((i) => i.id))}>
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
        footer={<Pagination page={currentPage} totalPages={totalPages} totalItems={rows.length} pageSize={PAGE_SIZE} onChange={setPage} noun={rows.length === 1 ? 'return' : 'returns'} />}
      >
        <table className="data-table">
          <thead>
            <tr>
              <th className="w-10 !pr-0">
                <input
                  type="checkbox"
                  aria-label="Select all"
                  checked={allTicked}
                  onChange={() => tick(pageRows.map((i) => i.id), !allTicked)}
                  className="h-3.5 w-3.5 cursor-pointer align-middle"
                />
              </th>
              <th className="min-w-[220px]">Client</th>
              {year === 'all' && <th>Year</th>}
              <th>Return</th>
              <th>Due</th>
              <th className="text-right">Tax</th>
              {SHOW_OWNER && <th>Owner</th>}
              <th>Status</th>
              <th className="text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {pageRows.length === 0 ? (
              <tr>
                <td colSpan={7 + (year === 'all' ? 1 : 0) + (SHOW_OWNER ? 1 : 0)} className="!h-auto">
                  <EmptyState
                    title={view === 'open' && !query ? 'No returns left to do here' : 'No returns match'}
                    description={view === 'open' && !query ? 'Finished returns are under Completed.' : 'Try another tab, year or search term.'}
                  />
                </td>
              </tr>
            ) : (
              pageRows.map((i) => {
                const note = dueNote(i);
                const tax = i.taxLiabilityOrRefund;
                const menuItems = [
                  ...(i.clientId ? [{ value: 'client', label: 'Open Client', icon: ArrowUpRight }] : []),
                  ...(onEditITR ? [{ value: 'edit', label: 'Edit', icon: Pencil }] : []),
                  ...(onDelete ? [{ value: 'delete', label: 'Delete', icon: Trash2, danger: true }] : []),
                ];
                return (
                  <tr key={i.id} className={cn(selected.has(i.id) && '!bg-accent/[0.04]')}>
                    <td className="!pr-0">
                      <input
                        type="checkbox"
                        aria-label={`Select ${i.clientName}`}
                        checked={selected.has(i.id)}
                        onChange={() => tick([i.id], !selected.has(i.id))}
                        className="h-3.5 w-3.5 cursor-pointer align-middle"
                      />
                    </td>
                    <td>
                      <div className="flex items-center gap-1.5 min-w-0">
                        <button
                          type="button"
                          disabled={!i.clientId}
                          onClick={() => onSelectClient(i.clientId)}
                          className="max-w-[260px] truncate text-left font-medium text-fg enabled:hover:underline underline-offset-2"
                        >
                          {i.clientName || 'Unnamed client'}
                        </button>
                        {onSetPriority && !isDone(i.status) && (
                          <PriorityPicker priority={i.priority} label={i.clientName} onChange={(p) => onSetPriority([i.id], p as WorkPriority)} />
                        )}
                      </div>
                    </td>
                    {year === 'all' && (
                      <td>
                        <Badge className="num">{i.assessmentYear}</Badge>
                      </td>
                    )}
                    <td className="whitespace-nowrap text-fg">{i.itrForm}</td>
                    <td className="whitespace-nowrap num">
                      <span className="text-fg-muted">{formatDate(i.dueDate)}</span>
                      <span className={cn('ml-2 text-xs font-medium', note.tone)}>{note.text}</span>
                    </td>
                    <td className="text-right whitespace-nowrap num">
                      {tax ? (
                        <>
                          <span className="font-medium text-fg">{formatINR(Math.abs(tax))}</span>
                          <span className={cn('ml-1 text-xs', tax < 0 ? 'text-success' : 'text-fg-subtle')}>{tax < 0 ? 'refund' : 'payable'}</span>
                        </>
                      ) : (
                        <span className="text-fg-faint">—</span>
                      )}
                    </td>
                    {SHOW_OWNER && <td className="text-fg-muted">{staffList.find((s) => s.id === i.assignedStaffId)?.name || '—'}</td>}
                    <td className="whitespace-nowrap">
                      <Select
                        aria-label={`Status for ${i.clientName} ${i.itrForm}`}
                        value={i.status}
                        onChange={(e) => {
                          const next = e.target.value as ITRStatus;
                          if (next === 'Filed & e-Verified') setFiling(i);
                          else onUpdateITRStatus(i.id, next);
                        }}
                        className={cn(
                          'h-7 text-xs w-[150px] font-medium',
                          i.status === 'Filed & e-Verified' && 'text-success',
                          i.status === 'Docs Pending' && 'text-warning'
                        )}
                      >
                        {STATUSES.map((s) => (
                          <option key={s.value} value={s.value}>
                            {s.label}
                          </option>
                        ))}
                      </Select>
                      {i.acknowledgmentNo && <span className="ident ml-2 text-xs text-fg-subtle">{i.acknowledgmentNo}</span>}
                    </td>
                    <td>
                      <div className="flex items-center justify-end gap-1">
                        <Button size="sm" variant="ghost" icon={MessageSquare} onClick={() => onOpenWhatsApp(i)}>
                          WhatsApp
                        </Button>
                        {menuItems.length > 0 && (
                          <span className="relative inline-flex">
                            <IconButton icon={MoreHorizontal} label={`More for ${i.clientName}`} size="sm" onClick={() => setOpenMenu(openMenu === i.id ? null : i.id)} />
                            <Menu
                              open={openMenu === i.id}
                              onClose={() => setOpenMenu(null)}
                              align="right"
                              width="w-36"
                              items={menuItems}
                              onSelect={(v) => (v === 'client' ? onSelectClient(i.clientId) : v === 'edit' ? setEditing(i) : setConfirmDelete([i.id]))}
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
          description={`${filing.clientName} · ${filing.itrForm} · ${filing.assessmentYear}`}
          initial={filing.acknowledgmentNo}
          onClose={() => setFiling(null)}
          onSave={(ack) => onUpdateITRStatus(filing.id, 'Filed & e-Verified', ack || undefined)}
        />
      )}

      {editing && onEditITR && <EditITRModal itr={editing} staffList={staffList} onClose={() => setEditing(null)} onSave={onEditITR} />}

      <ConfirmDialog
        isOpen={!!confirmDelete}
        onClose={() => setConfirmDelete(null)}
        title={confirmDelete?.length === 1 ? 'Delete this return?' : `Delete ${confirmDelete?.length || 0} returns?`}
        description="The return and its filing status are removed. This cannot be undone."
        confirmLabel="Delete"
        danger
        onConfirm={async () => {
          if (!confirmDelete) return;
          await onDelete?.(confirmDelete);
          tick(confirmDelete, false);
        }}
      />
    </div>
  );
};

const ITR_FORMS: ITRFiling['itrForm'][] = ['ITR-1', 'ITR-2', 'ITR-3', 'ITR-4', 'ITR-5', 'ITR-6', 'ITR-7'];

const EditITRModal: React.FC<{
  itr: ITRFiling;
  staffList: StaffMember[];
  onClose: () => void;
  onSave: (itr: ITRFiling) => Promise<void> | void;
}> = ({ itr, staffList, onClose, onSave }) => {
  const showFees = useFeeAccess();
  const [form, setForm] = useState<ITRFiling['itrForm']>(itr.itrForm);
  const [staffId, setStaffId] = useState(itr.assignedStaffId || '');
  const [dueDate, setDueDate] = useState(itr.dueDate || '');
  const [priority, setPriority] = useState<WorkPriority>(itr.priority || 'Normal');
  const [regime, setRegime] = useState<ITRFiling['regime']>(itr.regime);
  const [tax, setTax] = useState(itr.taxLiabilityOrRefund ? String(itr.taxLiabilityOrRefund) : '');
  const [fee, setFee] = useState(itr.estimatedFee ? String(itr.estimatedFee) : '');
  const [ack, setAck] = useState(itr.acknowledgmentNo || '');
  const [phone, setPhone] = useState(itr.phone || '');
  const [saving, setSaving] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dueDate) return;
    setSaving(true);
    try {
      await onSave({
        ...itr,
        itrForm: form,
        assignedStaffId: staffId,
        dueDate,
        priority,
        regime,
        taxLiabilityOrRefund: Number(tax.replace(/,/g, '')) || 0,
        estimatedFee: Number(fee.replace(/,/g, '')) || 0,
        acknowledgmentNo: ack.trim() || undefined,
        phone: phone.trim(),
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Edit return"
      description={`${itr.clientName} · ${itr.assessmentYear}`}
      size="md"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="edit-itr-form" disabled={saving}>
            {saving ? 'Saving…' : 'Save Changes'}
          </Button>
        </>
      }
    >
      <form id="edit-itr-form" onSubmit={submit} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label="Return">
          <Select value={form} onChange={(e) => setForm(e.target.value as ITRFiling['itrForm'])}>
            {(ITR_FORMS.includes(itr.itrForm) ? ITR_FORMS : [itr.itrForm, ...ITR_FORMS]).map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Due date" required>
          <Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} required className="num" />
        </Field>
        <PriorityField value={priority} onChange={setPriority} />
        <OwnerField value={staffId} staffList={staffList} onChange={setStaffId} />
        {/* The regime is kept only for returns saved in the ITR list, not for annual tasks. */}
        {!itr.fromTask && (
          <Field label="Regime">
            <Select value={regime} onChange={(e) => setRegime(e.target.value as ITRFiling['regime'])}>
              <option value="New Regime (115BAC)">New regime</option>
              <option value="Old Regime">Old regime</option>
            </Select>
          </Field>
        )}
        <Field label="Tax payable / refund (₹)" hint="Negative for a refund.">
          <Input inputMode="decimal" value={tax} onChange={(e) => setTax(e.target.value.replace(/[^0-9.,-]/g, ''))} className="num" />
        </Field>
        {showFees && (
          <Field label="Estimated fee (₹)">
            <Input inputMode="decimal" value={fee} onChange={(e) => setFee(e.target.value.replace(/[^0-9.,]/g, ''))} className="num" />
          </Field>
        )}
        <Field label="Acknowledgement number">
          <Input value={ack} onChange={(e) => setAck(e.target.value.toUpperCase())} className="font-mono" />
        </Field>
        <Field label="Phone">
          <Input value={phone} onChange={(e) => setPhone(e.target.value)} className="num" />
        </Field>
      </form>
    </Modal>
  );
};

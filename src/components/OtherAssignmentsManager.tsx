import React, { useState, useMemo } from 'react';
import { Briefcase, Plus, MessageSquare, Trash2, ChevronDown, Pencil } from 'lucide-react';
import { Client, MonthlyTask, StaffMember, FilingStatus, WorkPriority } from '../types/crm';
import { SHOW_OWNER } from '../config/features';
import { useFeeAccess } from '../utils/feeAccess';
import { WorkView, byPriorityThenDue, daysUntil, inWorkView, isDone, isDueSoon, isOverdue, workViewTabs } from '../utils/work';
import { PriorityPicker } from './Priority';
import { PriorityField } from './ComplianceDialogs';
import { currentFyRange } from '../utils/date';
import {
  Avatar,
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  Field,
  IconButton,
  Input,
  Menu,
  PageHeader,
  Pagination,
  SearchInput,
  Select,
  TableCard,
  Tabs,
  Textarea,
  Modal,
  cn,
  formatDate,
  formatINR,
  statusTone,
} from './ui';

export interface OtherAssignmentsManagerProps {
  tasks: MonthlyTask[];
  staffList: StaffMember[];
  selectedStaffId?: string | null;
  isAdmin?: boolean;
  onUpdateStatus: (taskId: string, newStatus: FilingStatus) => void;
  onSetPriority: (ids: string[], priority: WorkPriority) => void;
  onDelete?: (taskId: string) => void;
  onOpenWhatsApp: (task: MonthlyTask) => void;
  onSelectClient: (clientId: string) => void;
  onNewAssignment?: () => void;
  /** Saves edits to an assignment. Shows the Edit button when given. */
  onEditAssignment?: (task: MonthlyTask) => void | Promise<void>;
  clients?: Client[];
}

const ASSIGNMENT_STATUSES: FilingStatus[] = [
  'Docs Pending',
  'In Progress',
  'Under Review',
  'Completed',
];

// 'all', then the current financial year (April–March) and the five before it.
const CURRENT_FY_START = new Date().getMonth() >= 3 ? new Date().getFullYear() : new Date().getFullYear() - 1;
const FINANCIAL_YEARS = [
  'all',
  ...Array.from({ length: 6 }, (_, i) => `${CURRENT_FY_START - i}-${String((CURRENT_FY_START - i + 1) % 100).padStart(2, '0')}`),
];

export const OtherAssignmentsManager: React.FC<OtherAssignmentsManagerProps> = ({
  tasks,
  staffList,
  selectedStaffId,
  isAdmin,
  onUpdateStatus,
  onSetPriority,
  onDelete,
  onOpenWhatsApp,
  onSelectClient,
  onNewAssignment,
  onEditAssignment,
  clients = [],
}) => {
  const [editing, setEditing] = useState<MonthlyTask | null>(null);
  const [statusFilter, setStatusFilter] = useState<WorkView>('open');
  const [fyFilter, setFyFilter] = useState<string>('all');
  const showFees = useFeeAccess();
  const [staffFilterState, setStaffFilterState] = useState<string>(selectedStaffId || 'all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [openStatusMenuId, setOpenStatusMenuId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<MonthlyTask | null>(null);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const itemsPerPage = 50;

  // Filter tasks
  const effectiveStaffFilter = selectedStaffId || (SHOW_OWNER && staffFilterState !== 'all' ? staffFilterState : null);

  // Everything that matches the filters; the tabs then split it by status, so their counts add up.
  const matching = useMemo(() => {
    return tasks.filter((task) => {
      if (effectiveStaffFilter && task.assignedStaffId !== effectiveStaffFilter) return false;
      if (fyFilter !== 'all') {
        if ((task.financialYear || currentFyRange().fy) !== fyFilter) return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const clientMatch = task.clientName.toLowerCase().includes(q) || task.tradeName.toLowerCase().includes(q);
        const titleMatch = (task.assignmentTitle || '').toLowerCase().includes(q) || task.filingType.toLowerCase().includes(q);
        const gstinMatch = task.gstin.toLowerCase().includes(q);
        const notesMatch = (task.notes || '').toLowerCase().includes(q);
        if (!clientMatch && !titleMatch && !gstinMatch && !notesMatch) return false;
      }
      return true;
    });
  }, [tasks, effectiveStaffFilter, fyFilter, searchQuery]);

  const filteredTasks = useMemo(() => matching.filter((t) => inWorkView(t, statusFilter)).sort(byPriorityThenDue), [matching, statusFilter]);

  const totalPages = Math.ceil(filteredTasks.length / itemsPerPage) || 1;
  const page = Math.min(currentPage, totalPages);
  const paginatedTasks = useMemo(() => {
    const start = (page - 1) * itemsPerPage;
    return filteredTasks.slice(start, start + itemsPerPage);
  }, [filteredTasks, page]);

  const getStaff = (id: string) => staffList.find((s) => s.id === id);

  return (
    <div className="space-y-4">
      {/* Header */}
      <PageHeader
        section="assignments"
        title="Other Assignments"
        description="Incorporations, deeds, registrations and other one-off work"
        actions={
          <div className="flex items-center gap-2">
            {SHOW_OWNER && !selectedStaffId && (
              <Select
                value={staffFilterState}
                onChange={(e) => {
                  setStaffFilterState(e.target.value);
                  setCurrentPage(1);
                }}
                className="w-auto min-w-[130px] h-8 text-xs"
              >
                <option value="all">All Staff</option>
                {staffList.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            )}

            <Select
              value={fyFilter}
              onChange={(e) => {
                setFyFilter(e.target.value);
                setCurrentPage(1);
              }}
              className="w-auto min-w-[120px] h-8 text-xs font-mono"
            >
              <option value="all">All FYs</option>
              {FINANCIAL_YEARS.filter((y) => y !== 'all').map((fy) => (
                <option key={fy} value={fy}>
                  FY {fy}
                </option>
              ))}
            </Select>

            {onNewAssignment && (
              <Button variant="primary" icon={Plus} onClick={onNewAssignment}>
                Add Assignment
              </Button>
            )}
          </div>
        }
      />

      {/* Table Card */}
      <TableCard
        toolbar={
          <div className="px-3 pt-1 pb-2 lg:pb-0 border-b border-line">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <Tabs
                className="border-b-0"
                value={statusFilter}
                onChange={(v) => {
                  setStatusFilter(v);
                  setCurrentPage(1);
                }}
                options={workViewTabs(matching)}
              />

              <div className="flex items-center gap-2 w-full lg:w-auto">
                <div className="w-full lg:w-72">
                  <SearchInput
                    placeholder="Search assignment or client…"
                    value={searchQuery}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setCurrentPage(1);
                    }}
                  />
                </div>
              </div>
            </div>
          </div>
        }
        footer={
          filteredTasks.length > 0 && (
            <Pagination
              page={page}
              totalPages={totalPages}
              totalItems={filteredTasks.length}
              pageSize={itemsPerPage}
              onChange={setCurrentPage}
              noun="assignments"
            />
          )
        }
      >
        <table className="data-table">
          <thead>
            <tr>
              <th className="w-10 text-center">#</th>
              <th className="w-40">Due Date</th>
              <th className="w-56">Client</th>
              <th>Assignment</th>
              <th className="w-28 text-center">Financial Year</th>
              {SHOW_OWNER && <th className="w-40">Owner</th>}
              <th className="w-36 text-center">Status</th>
              {showFees && <th className="w-32 text-right">Est. Fee</th>}
              <th className="w-24 text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {paginatedTasks.length === 0 ? (
              <tr>
                <td colSpan={7 + Number(SHOW_OWNER) + Number(showFees)} className="py-12">
                  <EmptyState
                    icon={Briefcase}
                    title="No assignments found"
                    description={
                      tasks.length > 0
                        ? 'Nothing in this tab. Try another tab, year or search term.'
                        : 'Add one-off work such as an incorporation or a deed.'
                    }
                    action={
                      onNewAssignment && (
                        <Button variant="primary" icon={Plus} onClick={onNewAssignment}>
                          Add Assignment
                        </Button>
                      )
                    }
                  />
                </td>
              </tr>
            ) : (
              paginatedTasks.map((task, idx) => {
                const staff = getStaff(task.assignedStaffId);
                const overdue = isOverdue(task);
                const dueSoon = isDueSoon(task, 5);
                const done = isDone(task.status);
                const days = task.dueDate ? daysUntil(task.dueDate) : task.daysRemaining;

                return (
                  <tr key={task.id} className="hover:bg-hover transition-colors">
                    {/* Index */}
                    <td className="text-center font-mono text-fg-subtle text-xs">
                      {(page - 1) * itemsPerPage + idx + 1}
                    </td>

                    {/* Due Date */}
                    <td>
                      <div className="flex flex-col">
                        <span className="font-mono text-xs text-fg">{formatDate(task.dueDate)}</span>
                        <div className="mt-0.5">
                          {done ? (
                            <span className="text-xs font-medium text-success">Completed</span>
                          ) : overdue ? (
                            <span className="num text-xs font-medium text-danger">{Math.abs(days)}d overdue</span>
                          ) : dueSoon ? (
                            <span className="num text-xs font-medium text-warning">{days === 0 ? 'Due today' : `Due in ${days}d`}</span>
                          ) : (
                            <span className="num text-xs text-fg-subtle">In {days} days</span>
                          )}
                        </div>
                      </div>
                    </td>

                    {/* Client */}
                    <td>
                      <button
                        type="button"
                        onClick={() => onSelectClient(task.clientId)}
                        className="text-left group flex flex-col min-w-0"
                      >
                        <span className="text-sm font-semibold text-fg group-hover:text-accent truncate">
                          {task.tradeName}
                        </span>
                        <span className="ident text-2xs text-fg-subtle truncate">{task.gstin}</span>
                      </button>
                    </td>

                    {/* Work / Scope */}
                    <td>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-sm font-medium text-fg truncate">{task.assignmentTitle || task.filingType}</span>
                          <PriorityPicker
                            priority={task.priority}
                            label={task.assignmentTitle || task.filingType}
                            onChange={(p) => onSetPriority([task.id], p as WorkPriority)}
                          />
                        </div>
                        {task.notes && (
                          <div className="text-xs text-fg-subtle mt-0.5 truncate max-w-md">
                            {task.notes}
                          </div>
                        )}
                      </div>
                    </td>

                    {/* Financial Year */}
                    <td className="text-center">
                      <span className="num text-xs text-fg-muted">
                        {task.financialYear || '—'}
                      </span>
                    </td>

                    {SHOW_OWNER && (
                      <td>
                        <div className="flex items-center gap-2">
                          {staff ? (
                            <>
                              <Avatar initials={staff.initials} seed={staff.name} size="xs" />
                              <span className="text-xs font-medium text-fg truncate">{staff.name}</span>
                            </>
                          ) : (
                            <span className="text-xs text-fg-faint">—</span>
                          )}
                        </div>
                      </td>
                    )}

                    {/* Status Dropdown */}
                    <td className="text-center">
                      <div className="relative inline-block">
                        <button
                          type="button"
                          onClick={() => setOpenStatusMenuId(openStatusMenuId === task.id ? null : task.id)}
                          className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded border border-line hover:border-line-strong bg-surface text-xs transition-colors"
                        >
                          <Badge tone={statusTone(task.status)} dot>
                            {task.status}
                          </Badge>
                          <ChevronDown className="w-3 h-3 text-fg-subtle" />
                        </button>

                        <Menu
                          open={openStatusMenuId === task.id}
                          onClose={() => setOpenStatusMenuId(null)}
                          items={ASSIGNMENT_STATUSES.map((st) => ({
                            value: st,
                            label: st,
                            selected: task.status === st,
                          }))}
                          onSelect={(val) => {
                            onUpdateStatus(task.id, val as FilingStatus);
                            setOpenStatusMenuId(null);
                          }}
                          align="right"
                          width="w-36"
                        />
                      </div>
                    </td>

                    {/* Estimated Fee */}
                    {showFees && (
                      <td className="text-right num font-mono text-xs font-medium text-fg">
                        {task.estimatedFee && task.estimatedFee > 0 ? formatINR(task.estimatedFee) : '—'}
                      </td>
                    )}

                    {/* Actions */}
                    <td className="text-right">
                      <div className="inline-flex items-center gap-1 justify-end">
                        <IconButton
                          icon={MessageSquare}
                          label="WhatsApp client"
                          size="sm"
                          onClick={() => onOpenWhatsApp(task)}
                          className="text-fg-subtle hover:text-success"
                        />
                        {onEditAssignment && (
                          <IconButton
                            icon={Pencil}
                            label="Edit assignment"
                            size="sm"
                            onClick={() => setEditing(task)}
                            className="text-fg-subtle hover:text-fg"
                          />
                        )}
                        {isAdmin && onDelete && (
                          <IconButton
                            icon={Trash2}
                            label="Delete assignment"
                            size="sm"
                            onClick={() => setConfirmDelete(task)}
                            className="text-fg-subtle hover:text-danger"
                          />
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

      {editing && onEditAssignment && (
        <EditAssignmentModal
          task={editing}
          clients={clients}
          staffList={staffList}
          onClose={() => setEditing(null)}
          onSave={async (updated) => {
            await onEditAssignment(updated);
            setEditing(null);
          }}
        />
      )}

      {/* Delete Confirmation */}
      {confirmDelete && (
        <ConfirmDialog
          isOpen
          title="Delete assignment"
          description={`Are you sure you want to delete assignment "${confirmDelete.assignmentTitle || confirmDelete.filingType}" for ${confirmDelete.tradeName}? This action cannot be undone.`}
          confirmLabel="Delete assignment"
          danger
          onClose={() => setConfirmDelete(null)}
          onConfirm={() => {
            if (onDelete) onDelete(confirmDelete.id);
            setConfirmDelete(null);
          }}
        />
      )}
    </div>
  );
};

/** Edit dialog for one assignment. Mounted only while open, so its state starts fresh each time. */
const EditAssignmentModal: React.FC<{
  task: MonthlyTask;
  clients: Client[];
  staffList: StaffMember[];
  onClose: () => void;
  onSave: (task: MonthlyTask) => void | Promise<void>;
}> = ({ task, clients, staffList, onClose, onSave }) => {
  const showFees = useFeeAccess();
  const [title, setTitle] = useState(task.assignmentTitle || task.filingType || '');
  const [clientId, setClientId] = useState(task.clientId || '');
  const [staffId, setStaffId] = useState(task.assignedStaffId || '');
  const [dueDate, setDueDate] = useState(task.dueDate || '');
  const [fy, setFy] = useState(task.financialYear || '');
  const [fee, setFee] = useState(task.estimatedFee ? String(task.estimatedFee) : '');
  const [notes, setNotes] = useState(task.notes || '');
  const [priority, setPriority] = useState<WorkPriority>(task.priority || 'Normal');
  const [saving, setSaving] = useState(false);

  const clientKnown = clients.some((c) => c.id === clientId);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !dueDate) return;
    const client = clients.find((c) => c.id === clientId);
    setSaving(true);
    try {
      await onSave({
        ...task,
        assignmentTitle: title.trim(),
        clientId: client ? client.id : task.clientId,
        clientName: client ? client.name : task.clientName,
        tradeName: client ? client.tradeName || client.name : task.tradeName,
        gstin: client ? client.gstin || '' : task.gstin,
        phone: client ? client.phone || '' : task.phone,
        assignedStaffId: staffId,
        priority,
        dueDate,
        financialYear: fy || undefined,
        estimatedFee: Number(fee.replace(/,/g, '')) || 0,
        notes: notes.trim() || undefined,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Edit assignment"
      description={task.tradeName}
      size="md"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="edit-assignment-form" disabled={saving}>
            {saving ? 'Saving…' : 'Save Changes'}
          </Button>
        </>
      }
    >
      <form id="edit-assignment-form" onSubmit={submit} className="space-y-4">
        <Field label="Assignment" required>
          <Input value={title} onChange={(e) => setTitle(e.target.value)} required autoFocus />
        </Field>
        <Field label="Client">
          <Select value={clientKnown ? clientId : ''} onChange={(e) => setClientId(e.target.value)}>
            {!clientKnown && <option value="">{task.tradeName || task.clientName}</option>}
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.tradeName || c.name}
              </option>
            ))}
          </Select>
        </Field>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <PriorityField value={priority} onChange={setPriority} />
          {SHOW_OWNER && <Field label="Owner">
            <Select value={staffId} onChange={(e) => setStaffId(e.target.value)}>
              <option value="">Unassigned</option>
              {staffList.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </Field>}
          <Field label="Due date" required>
            <Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} required className="num" />
          </Field>
          <Field label="Financial year">
            <Select value={fy} onChange={(e) => setFy(e.target.value)}>
              <option value="">—</option>
              {FINANCIAL_YEARS.filter((y) => y !== 'all')
                .concat(fy && !FINANCIAL_YEARS.includes(fy) ? [fy] : [])
                .map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
            </Select>
          </Field>
          {showFees && (
            <Field label="Estimated fee (₹)">
              <Input inputMode="decimal" value={fee} onChange={(e) => setFee(e.target.value.replace(/[^0-9.,]/g, ''))} className="num" />
            </Field>
          )}
        </div>
        <Field label="Notes">
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} />
        </Field>
      </form>
    </Modal>
  );
};

import React, { useState } from 'react';
import { Plus, MessageSquare, Check, PhoneCall, Trash2, Pencil } from 'lucide-react';
import { StaffTicket, StaffMember, TicketStatus, TicketPriority, TicketCategory } from '../types/crm';
import { byPriorityThenDue, isDone, isOpen } from '../utils/work';
import { PriorityPicker } from './Priority';
import { Avatar, Badge, Button, Card, ConfirmDialog, EmptyState, Field, IconButton, Input, Modal, PageHeader, SearchInput, Segmented, Select, Textarea, Toolbar, Tone } from './ui';

interface StaffTicketDeskProps {
  tickets: StaffTicket[];
  staffList: StaffMember[];
  selectedStaffId: string | null;
  currentStaffId?: string | null;
  onAssignToStaff: (ticketId: string, staffId: string) => void;
  onUpdateStatus: (ticketId: string, newStatus: TicketStatus, notes?: string) => void;
  /** Administrators only. */
  onDelete?: (ticketId: string) => void;
  onEditTicket?: (ticket: StaffTicket) => Promise<void> | void;
  onOpenNewTicketModal: () => void;
  onOpenWhatsAppForTicket: (ticket: StaffTicket) => void;
  onSelectClient: (clientId: string) => void;
}

export const StaffTicketDesk: React.FC<StaffTicketDeskProps> = ({
  tickets,
  staffList,
  selectedStaffId,
  currentStaffId,
  onAssignToStaff,
  onUpdateStatus,
  onDelete,
  onEditTicket,
  onOpenNewTicketModal,
  onOpenWhatsAppForTicket,
  onSelectClient,
}) => {
  const [filterTab, setFilterTab] = useState<string>('open');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [resolvingTicketId, setResolvingTicketId] = useState<string | null>(null);
  const [resolutionInput, setResolutionInput] = useState<string>('');
  const [confirmDelete, setConfirmDelete] = useState<StaffTicket | null>(null);
  const [editTicket, setEditTicket] = useState<StaffTicket | null>(null);

  // "Assign to Me" means the person signed in, not whoever is first in the staff list.
  const me = selectedStaffId || currentStaffId || staffList[0]?.id || '';
  const activeStaff = selectedStaffId ? staffList.find((s) => s.id === selectedStaffId) : null;

  // Open calls first, most urgent on top. Calls keep their newest-first order within a priority.
  const filteredTickets = tickets.filter((ticket) => {
    if (filterTab === 'open' && isDone(ticket.status)) return false;
    if (filterTab === 'unassigned' && ticket.status !== 'Unassigned') return false;
    if (filterTab === 'in-progress' && ticket.status !== 'In Progress') return false;
    if (filterTab === 'waiting' && ticket.status !== 'Waiting on Client') return false;
    if (filterTab === 'resolved' && ticket.status !== 'Resolved') return false;

    if (categoryFilter !== 'all' && ticket.category !== categoryFilter) return false;

    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      return (
        ticket.ticketNo.toLowerCase().includes(q) ||
        ticket.clientName.toLowerCase().includes(q) ||
        ticket.tradeName.toLowerCase().includes(q) ||
        ticket.subject.toLowerCase().includes(q) ||
        ticket.callerName.toLowerCase().includes(q)
      );
    }
    return true;
  }).sort((a, b) => Number(isDone(a.status)) - Number(isDone(b.status)) || byPriorityThenDue({ priority: a.priority }, { priority: b.priority }));

  const getStaff = (id: string | null) => {
    if (!id) return null;
    return staffList.find((s) => s.id === id);
  };

  const ticketTone: Record<TicketStatus, Tone> = {
    Unassigned: 'warning',
    'In Progress': 'info',
    'Waiting on Client': 'neutral',
    Resolved: 'success',
  };

  const handleResolveSubmit = (ticketId: string) => {
    if (!resolutionInput.trim()) return;
    onUpdateStatus(ticketId, 'Resolved', resolutionInput);
    setResolvingTicketId(null);
    setResolutionInput('');
  };

  const unassignedCount = tickets.filter((t) => t.status === 'Unassigned').length;
  const inProgressCount = tickets.filter((t) => t.status === 'In Progress').length;
  const waitingCount = tickets.filter((t) => t.status === 'Waiting on Client').length;
  const resolvedCount = tickets.filter((t) => t.status === 'Resolved').length;

  return (
    <div className="space-y-4">
      <PageHeader
        section="staff" title="Calls & Tickets"
        description="Log inbound client calls, assign an owner and record the resolution"
        actions={
          <Button variant="primary" icon={Plus} onClick={onOpenNewTicketModal}>
            Log Call
          </Button>
        }
      />

      <Card className="overflow-hidden">
        <Toolbar className="justify-between">
          <Segmented
            size="sm"
            value={filterTab}
            onChange={setFilterTab}
            options={[
              { value: 'open', label: 'Open', count: tickets.filter((t) => isOpen(t.status)).length },
              { value: 'unassigned', label: 'Unassigned', count: unassignedCount },
              { value: 'in-progress', label: 'In progress', count: inProgressCount },
              { value: 'waiting', label: 'Waiting', count: waitingCount },
              { value: 'resolved', label: 'Resolved', count: resolvedCount },
              { value: 'all', label: 'All', count: tickets.length },
            ]}
          />
          <div className="flex items-center gap-2">
            <Select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} className="h-7 text-xs w-auto">
              <option value="all">All categories</option>
              <option value="GST & Return Query">GST &amp; return query</option>
              <option value="Income Tax Notice">Income tax notice</option>
              <option value="Bank Loan / Computation">Bank loan / computation</option>
              <option value="Accounting & Books">Accounting &amp; books</option>
              <option value="DSC & Portal Access">DSC &amp; portal access</option>
              <option value="General Inquiry">General inquiry</option>
            </Select>
            <SearchInput
              placeholder="Ticket, client or caller"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              wrapperClassName="w-40 sm:w-52"
              className="h-7 text-xs"
            />
          </div>
        </Toolbar>

        {filteredTickets.length === 0 ? (
          <EmptyState icon={PhoneCall} title={filterTab === 'open' && !searchQuery && categoryFilter === 'all' ? 'No open calls' : 'No calls match these filters'} description="Logged calls appear here with their owner and status." />
        ) : (
          <ul className="divide-y divide-line">
            {filteredTickets.map((ticket) => {
              const loggedBy = getStaff(ticket.loggedByStaffId);
              const assignedTo = getStaff(ticket.assignedStaffId);
              const isResolved = ticket.status === 'Resolved';
              const isUnassigned = ticket.status === 'Unassigned' || !ticket.assignedStaffId;

              return (
                <li key={ticket.id} className="px-4 py-3.5 hover:bg-subtle/60 transition-colors">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="ident text-fg-subtle">{ticket.ticketNo}</span>
                        <span className="text-sm font-medium text-fg">{ticket.subject}</span>
                        {onEditTicket && (
                          <PriorityPicker
                            priority={ticket.priority}
                            options={TICKET_PRIORITIES}
                            label={ticket.ticketNo}
                            onChange={(p) => onEditTicket({ ...ticket, priority: p as TicketPriority })}
                          />
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 flex-wrap mt-1 text-xs text-fg-subtle">
                        <button onClick={() => onSelectClient(ticket.clientId)} className="text-fg-muted hover:text-fg hover:underline underline-offset-2">
                          {ticket.tradeName}
                        </button>
                        <span className="text-fg-faint">·</span>
                        <span>{ticket.category}</span>
                        <span className="text-fg-faint">·</span>
                        <span className="num">{ticket.loggedAt}</span>
                      </div>
                    </div>
                    <Badge tone={ticketTone[ticket.status]} dot className="self-start">
                      {ticket.status}
                    </Badge>
                  </div>

                  <p className="text-sm text-fg-muted mt-2 max-w-3xl">{ticket.description}</p>

                  {ticket.resolutionNotes && (
                    <div className="mt-2.5 flex gap-2 pl-3 border-l-2 border-success/40 text-sm text-fg-muted max-w-3xl">
                      <span>
                        <span className="font-medium text-fg">Resolution</span> — {ticket.resolutionNotes}
                      </span>
                    </div>
                  )}

                  {resolvingTicketId === ticket.id && (
                    <div className="mt-3 max-w-3xl space-y-2 animate-fade-in">
                      <Textarea
                        rows={2}
                        autoFocus
                        placeholder="Verified the mismatch on the GST portal and informed the client."
                        value={resolutionInput}
                        onChange={(e) => setResolutionInput(e.target.value)}
                        className="min-h-[64px]"
                      />
                      <div className="flex justify-end gap-1.5">
                        <Button size="sm" variant="ghost" onClick={() => setResolvingTicketId(null)}>
                          Cancel
                        </Button>
                        <Button size="sm" variant="primary" onClick={() => handleResolveSubmit(ticket.id)} disabled={!resolutionInput.trim()}>
                          Save Resolution
                        </Button>
                      </div>
                    </div>
                  )}

                  <div className="mt-3 flex flex-col md:flex-row md:items-center justify-between gap-2 text-xs">
                    <div className="text-fg-subtle">
                      <span className="text-fg-muted">{ticket.callerName}</span>
                      <span className="ident text-2xs ml-1.5">{ticket.callerPhone}</span>
                      <span className="mx-2 text-fg-faint">·</span>
                      Logged by {loggedBy?.name || 'reception'}
                    </div>

                    <div className="flex items-center gap-1.5 flex-wrap">
                      {isUnassigned ? (
                        <Button size="sm" onClick={() => onAssignToStaff(ticket.id, me)}>
                          Assign to {activeStaff ? activeStaff.name.split(' ')[0] : 'Me'}
                        </Button>
                      ) : (
                        <div className="flex items-center gap-1.5">
                          {assignedTo && <Avatar initials={assignedTo.initials} seed={assignedTo.name} size="xs" />}
                          <Select
                            value={ticket.assignedStaffId || ''}
                            onChange={(e) => onAssignToStaff(ticket.id, e.target.value)}
                            className="h-7 text-xs w-auto"
                            aria-label="Owner"
                          >
                            {staffList.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.name}
                              </option>
                            ))}
                          </Select>
                        </div>
                      )}
                      {!isResolved && (
                        <Button
                          size="sm"
                          icon={Check}
                          onClick={() => {
                            setResolvingTicketId(ticket.id);
                            setResolutionInput('');
                          }}
                        >
                          Resolve
                        </Button>
                      )}
                      <IconButton icon={MessageSquare} label="Send WhatsApp update" size="sm" onClick={() => onOpenWhatsAppForTicket(ticket)} />
                      {onEditTicket && <IconButton icon={Pencil} label="Edit call" size="sm" onClick={() => setEditTicket(ticket)} />}
                      {onDelete && <IconButton icon={Trash2} label="Delete call" size="sm" className="hover:text-danger" onClick={() => setConfirmDelete(ticket)} />}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      {editTicket && onEditTicket && (
        <EditTicketModal ticket={editTicket} onClose={() => setEditTicket(null)} onSave={onEditTicket} />
      )}

      <ConfirmDialog
        isOpen={!!confirmDelete}
        onClose={() => setConfirmDelete(null)}
        title="Delete this call?"
        description="This permanently removes the call and its notes."
        confirmLabel="Delete Call"
        danger
        onConfirm={() => confirmDelete && onDelete?.(confirmDelete.id)}
      />
    </div>
  );
};

const TICKET_CATEGORIES: TicketCategory[] = [
  'GST & Return Query',
  'Income Tax Notice',
  'Bank Loan / Computation',
  'Accounting & Books',
  'DSC & Portal Access',
  'General Inquiry',
];
const TICKET_PRIORITIES: TicketPriority[] = ['Urgent', 'High', 'Medium', 'Normal', 'Low'];

const EditTicketModal: React.FC<{
  ticket: StaffTicket;
  onClose: () => void;
  onSave: (ticket: StaffTicket) => Promise<void> | void;
}> = ({ ticket, onClose, onSave }) => {
  const [callerName, setCallerName] = useState(ticket.callerName || '');
  const [callerPhone, setCallerPhone] = useState(ticket.callerPhone || '');
  const [subject, setSubject] = useState(ticket.subject || '');
  const [description, setDescription] = useState(ticket.description || '');
  const [category, setCategory] = useState<TicketCategory>(ticket.category);
  const [priority, setPriority] = useState<TicketPriority>(ticket.priority);
  const [saving, setSaving] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subject.trim() || !callerName.trim()) return;
    setSaving(true);
    try {
      await onSave({
        ...ticket,
        callerName: callerName.trim(),
        callerPhone: callerPhone.trim(),
        subject: subject.trim(),
        description: description.trim(),
        category,
        priority,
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
      title="Edit call"
      description={`${ticket.ticketNo} · ${ticket.tradeName || ticket.clientName}`}
      size="md"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="edit-ticket-form" disabled={saving}>
            {saving ? 'Saving…' : 'Save Changes'}
          </Button>
        </>
      }
    >
      <form id="edit-ticket-form" onSubmit={submit} className="space-y-4">
        <Field label="Subject" required>
          <Input value={subject} onChange={(e) => setSubject(e.target.value)} required autoFocus />
        </Field>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Caller" required>
            <Input value={callerName} onChange={(e) => setCallerName(e.target.value)} required />
          </Field>
          <Field label="Caller phone">
            <Input value={callerPhone} onChange={(e) => setCallerPhone(e.target.value)} className="num" />
          </Field>
          <Field label="Category">
            <Select value={category} onChange={(e) => setCategory(e.target.value as TicketCategory)}>
              {(TICKET_CATEGORIES.includes(category) ? TICKET_CATEGORIES : [category, ...TICKET_CATEGORIES]).map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Priority">
            <Select value={priority} onChange={(e) => setPriority(e.target.value as TicketPriority)}>
              {TICKET_PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label="Details">
          <Textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} />
        </Field>
      </form>
    </Modal>
  );
};

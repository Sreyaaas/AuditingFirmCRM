import React, { useState } from 'react';
import { ListChecks, Briefcase, UserPlus } from 'lucide-react';
import { NewClientModal } from './NewClientModal';
import { Button, Field, Input, Modal, Select, Tabs, Textarea } from './ui';
import { Client, MonthlyTask, StaffMember, FilingStatus, TaskCategory, WorkPriority } from '../types/crm';
import { IMPORT_SERVICES } from '../config/services';
import { SHOW_OWNER } from '../config/features';
import { useFeeAccess } from '../utils/feeAccess';
import { currentFyRange, localIsoDate } from '../utils/date';
import { currentMonthKey } from '../utils/debtors';
import { financialYearOfPeriod, lastEndedQuarter, monthKeyToPeriod, quartersOfYear } from '../utils/period';
import { DueDays, defaultDueDate } from '../utils/workImport';
import { daysUntil } from '../utils/work';
import { PriorityField } from './ComplianceDialogs';

interface NewTaskModalProps {
  isOpen: boolean;
  onClose: () => void;
  staffList: StaffMember[];
  clients: Client[];
  filingTypes?: string[];
  initialCategory?: TaskCategory;
  initialService?: string;
  lockCategory?: boolean;
  dueDays?: DueDays;
  onAddTask: (task: MonthlyTask) => void;
  /** When given, a client can be added from inside this form without leaving it. */
  onAddClient?: (newClient: Client, initialOutstanding?: number) => Promise<Client | void> | Client | void;
  entityTypes?: string[];
}

const CATEGORY_OPTIONS: { value: TaskCategory; label: string }[] = [
  { value: 'monthly', label: 'Monthly' },
  { value: 'quarterly', label: 'Quarterly' },
  { value: 'annual', label: 'Annual & ITR' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'other', label: 'Other Assignments' },
];

const SERVICES_BY_CATEGORY: Record<TaskCategory, string[]> = {
  ...IMPORT_SERVICES,
  weekly: ['Weekly Bookkeeping', 'Cash & Bank Verification'],
  other: [],
};

/** Indian financial year (April–March) that contains `d`, as its starting calendar year. */
const fyStartYear = (d: Date) => (d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1);
const fyLabel = (startYear: number) => `${startYear}-${String((startYear + 1) % 100).padStart(2, '0')}`;
const CURRENT_FY_START = fyStartYear(new Date());
/** The current year first, then the five before it (back to 2021-22 in FY 2026-27). */
const FINANCIAL_YEARS = Array.from({ length: 6 }, (_, i) => (i === 0 ? `${fyLabel(CURRENT_FY_START)} (Current)` : fyLabel(CURRENT_FY_START - i)));

/** Periods offered for each kind of return: next month back a year, eight quarters, six years. */
const PERIODS: Record<'monthly' | 'quarterly' | 'annual', string[]> = {
  monthly: Array.from({ length: 14 }, (_, i) => {
    const [y, m] = currentMonthKey().split('-').map(Number);
    const d = new Date(y, m - i, 1);
    return monthKeyToPeriod(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  }),
  quarterly: [...quartersOfYear(currentFyRange().fy), ...quartersOfYear(currentFyRange().prevFy)],
  annual: Array.from({ length: 6 }, (_, i) => `FY ${fyLabel(CURRENT_FY_START - i)}`),
};

const findMatchingService = (cat: TaskCategory, service?: string): string => {
  const list = SERVICES_BY_CATEGORY[cat] || [];
  if (!service) return list[0] || '';
  const sLower = service.toLowerCase().trim();
  const exact = list.find((s) => s.toLowerCase() === sLower);
  if (exact) return exact;

  const words = sLower.split(/[\s,()/-]+/).filter((w) => w.length > 2);
  if (words.length > 0) {
    const wordMatch = list.find((s) => {
      const target = s.toLowerCase();
      return words.every((w) => target.includes(w));
    });
    if (wordMatch) return wordMatch;
  }

  const sNorm = service.toLowerCase().replace(/[^a-z0-9]/g, '');
  const normMatch = list.find((s) => {
    const listNorm = s.toLowerCase().replace(/[^a-z0-9]/g, '');
    return listNorm.includes(sNorm) || sNorm.includes(listNorm);
  });
  if (normMatch) return normMatch;

  const partial = list.find(
    (s) => s.toLowerCase().includes(sLower) || sLower.includes(s.toLowerCase())
  );
  if (partial) return partial;
  return list[0] || service;
};

const NewTaskModalForm: React.FC<NewTaskModalProps> = ({
  isOpen,
  onClose,
  staffList,
  clients,
  initialCategory = 'monthly',
  initialService,
  lockCategory = false,
  dueDays = { gstr1: 11, gstr3b: 20, tds: 7 },
  onAddTask,
  onAddClient,
  entityTypes = [],
}) => {
  const today = new Date();
  const showFees = useFeeAccess();

  const resolvedInitialService = findMatchingService(initialCategory, initialService);

  const [category, setCategory] = useState<TaskCategory>(initialCategory);
  const [clientId, setClientId] = useState('');
  const [gstin, setGstin] = useState('');
  const [phone, setPhone] = useState('');
  const [assignedStaffId, setAssignedStaffId] = useState(SHOW_OWNER ? staffList[0]?.id || '' : '');
  const [financialYear, setFinancialYear] = useState(FINANCIAL_YEARS[0]);
  const [filingType, setFilingType] = useState<string>(resolvedInitialService);
  const [assignmentTitle, setAssignmentTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [estimatedFee, setEstimatedFee] = useState<number | ''>('');
  const [status, setStatus] = useState<FilingStatus>('In Progress');
  const [isAddClientOpen, setIsAddClientOpen] = useState(false);
  // A client added from this form, kept until it appears in the clients list.
  const [addedClient, setAddedClient] = useState<Client | null>(null);
  const clientOptions = addedClient && !clients.some((c) => c.id === addedClient.id) ? [addedClient, ...clients] : clients;
  const nextClientCode = `C-${String(
    clients.reduce((max, c) => {
      const m = /^C-(\d+)$/i.exec((c.clientCode || '').trim());
      return m ? Math.max(max, parseInt(m[1], 10)) : max;
    }, 0) + 1
  ).padStart(3, '0')}`;

  const getModalTitle = () => {
    if (category === 'other') return 'New Client Assignment';
    if (category === 'quarterly') return 'New Quarterly Compliance Task';
    if (category === 'annual') return 'New Annual Compliance Task';
    if (category === 'monthly') return 'New Monthly Compliance Task';
    return 'New Compliance Task';
  };

  const getModalDescription = () => {
    if (category === 'other') return 'One-off work such as a deed, an incorporation or a registration.';
    if (category === 'quarterly') return 'Create quarterly GST (QRMP/CMP-08) and TDS return tasks.';
    if (category === 'annual') return 'Create annual filings, tax/statutory audits, or ROC compliance.';
    if (category === 'monthly') return 'Create monthly GST, TDS, payroll returns, or bookkeeping tasks.';
    return 'Create tasks and assignments for the firm.';
  };

  const getDefaultDueDate = (cat: TaskCategory, service: string, forPeriod: string) =>
    cat === 'weekly' || cat === 'other'
      ? localIsoDate(new Date(today.getTime() + (cat === 'weekly' ? 7 : 14) * 86400000))
      : defaultDueDate(service, cat, forPeriod, dueDays);

  const getDefaultPeriod = (cat: TaskCategory) => {
    if (cat === 'monthly') return PERIODS.monthly[2]; // last month: the returns being filed now
    if (cat === 'quarterly') return lastEndedQuarter();
    if (cat === 'annual') return `FY ${fyLabel(CURRENT_FY_START - 1)}`;
    if (cat === 'weekly') return `Week ${Math.ceil(today.getDate() / 7)} (${today.toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })})`;
    return `FY ${fyLabel(CURRENT_FY_START)}`;
  };

  const [period, setPeriod] = useState(getDefaultPeriod(initialCategory));
  const [dueDate, setDueDate] = useState(() => getDefaultDueDate(initialCategory, resolvedInitialService, getDefaultPeriod(initialCategory)));
  const [priority, setPriority] = useState<WorkPriority>('Normal');

  const handleCategoryChange = (newCat: TaskCategory) => {
    setCategory(newCat);
    const newService = SERVICES_BY_CATEGORY[newCat][0] || '';
    setFilingType(newService);
    setPeriod(getDefaultPeriod(newCat));
    setDueDate(getDefaultDueDate(newCat, newService, getDefaultPeriod(newCat)));
  };

  const handleServiceChange = (service: string) => {
    setFilingType(service);
    setDueDate(getDefaultDueDate(category, service, period));
  };

  const handlePeriodChange = (next: string) => {
    setPeriod(next);
    setDueDate(getDefaultDueDate(category, filingType, next));
  };

  const chooseClient = (id: string) => {
    setClientId(id);
    const c = clientOptions.find((x) => x.id === id);
    if (c) {
      setGstin(c.gstin || '');
      setPhone(c.phone || '');
      if (c.assignedStaffId) setAssignedStaffId(c.assignedStaffId);
      if (c.monthlyAuditFee && c.monthlyAuditFee > 0 && estimatedFee === '') {
        setEstimatedFee(c.monthlyAuditFee);
      }
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const client = clientOptions.find((c) => c.id === clientId);
    if (!client) return;

    const daysRemaining = daysUntil(dueDate);

    const cleanFY = financialYearOfPeriod(period) || financialYear.replace(' (Current)', '').trim();
    const finalTitle = category === 'other' ? (assignmentTitle.trim() || 'Ad-hoc Assignment') : filingType;

    const newTask: MonthlyTask = {
      id: `task-custom-${Date.now()}`,
      clientId: client.id,
      clientName: client.name,
      tradeName: client.tradeName,
      gstin: gstin.toUpperCase(),
      filingType: finalTitle,
      category,
      assignmentTitle: category === 'other' ? finalTitle : undefined,
      financialYear: cleanFY,
      estimatedFee: Number(estimatedFee) || undefined,
      period,
      assignedStaffId,
      priority: priority === 'Normal' ? undefined : priority,
      status,
      dueDate,
      daysRemaining,
      phone,
      notes: notes.trim() || undefined,
      lastUpdated: localIsoDate(),
      docsReceived: status !== 'Docs Pending',
      taxPayable: 0,
    };

    onAddTask(newTask);
    onClose();
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      size="lg"
      icon={category === 'other' ? Briefcase : ListChecks}
      title={getModalTitle()}
      description={getModalDescription()}
      subheader={
        !lockCategory ? (
          <Tabs
            className="border-b-0 -mb-px"
            value={category}
            onChange={handleCategoryChange}
            options={CATEGORY_OPTIONS}
          />
        ) : undefined
      }
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="new-task-form">
            Create {category === 'other' ? 'Assignment' : 'Task'}
          </Button>
        </>
      }
    >
      <form id="new-task-form" onSubmit={handleSubmit} className="space-y-4 pt-1">
        {/* Client Selection */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-xs font-medium text-fg">
              Client <span className="text-danger">*</span>
            </span>
            {onAddClient && (
              <Button type="button" size="sm" variant="ghost" icon={UserPlus} onClick={() => setIsAddClientOpen(true)}>
                New Client
              </Button>
            )}
          </div>
          <Select
            required
            autoFocus
            aria-label="Client"
            value={clientId}
            onChange={(e) => chooseClient(e.target.value)}
          >
            <option value="">{clientOptions.length === 0 ? 'No clients yet — use New Client' : 'Select a client…'}</option>
            {clientOptions.map((c) => (
              <option key={c.id} value={c.id}>
                {c.tradeName} · {c.clientCode}
              </option>
            ))}
          </Select>
        </div>

        {/* Identifiers */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="GSTIN" hint="Optional — leave blank if the client is not registered">
            <Input value={gstin} onChange={(e) => setGstin(e.target.value)} className="font-mono uppercase" placeholder="32AAAAA0000A1Z5" />
          </Field>
          <Field label="WhatsApp phone number">
            <Input value={phone} onChange={(e) => setPhone(e.target.value)} className="font-mono" placeholder="10-digit mobile" />
          </Field>
        </div>

        {/* Dynamic Fields Based on Category */}
        {category === 'other' ? (
          <>
            <Field label="Assignment Title" required >
              <Input
                required
                value={assignmentTitle}
                onChange={(e) => setAssignmentTitle(e.target.value)}
                placeholder="e.g. Share Transfer, Partnership Deed Amendment, Company Incorporation"
              />
            </Field>

            <Field label="Scope / Description">
              <Textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Scope of work, documents checklist, or client notes…"
              />
            </Field>
          </>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Service / Return" required>
              <Select value={filingType} onChange={(e) => handleServiceChange(e.target.value)}>
                {!SERVICES_BY_CATEGORY[category]?.includes(filingType) && filingType && (
                  <option value={filingType}>{filingType}</option>
                )}
                {SERVICES_BY_CATEGORY[category]?.map((type) => (
                  <option key={type} value={type}>
                    {type}
                  </option>
                ))}
              </Select>
            </Field>

            <Field label={category === 'quarterly' ? 'Quarter' : category === 'annual' ? 'Year of the return' : 'Month'} required>
              {category === 'weekly' ? (
                <Input required value={period} onChange={(e) => setPeriod(e.target.value)} />
              ) : (
                <Select value={period} onChange={(e) => handlePeriodChange(e.target.value)}>
                  {PERIODS[category].map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </div>
        )}

        {/* FY, Due Date & Estimated Fee */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {(category === 'other' || category === 'weekly') && (
            <Field label="Financial Year" required>
              <Select value={financialYear} onChange={(e) => setFinancialYear(e.target.value)}>
                {FINANCIAL_YEARS.map((fy) => (
                  <option key={fy} value={fy}>
                    {fy}
                  </option>
                ))}
              </Select>
            </Field>
          )}

          <Field label="Due date" required>
            <Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="num" required />
          </Field>

          {showFees && <Field label="Estimated Fee (₹)">
            <Input
              type="number"
              min="0"
              placeholder="Optional"
              value={estimatedFee}
              onChange={(e) => setEstimatedFee(e.target.value ? Number(e.target.value) : '')}
              className="font-mono num"
            />
          </Field>}
        </div>

        {/* Priority, owner & status */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <PriorityField value={priority} onChange={setPriority} />
          {SHOW_OWNER && <Field label="Assigned Owner">
            <Select value={assignedStaffId} onChange={(e) => setAssignedStaffId(e.target.value)}>
              {staffList.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.role})
                </option>
              ))}
            </Select>
          </Field>}

          <Field label="Status">
            <Select value={status} onChange={(e) => setStatus(e.target.value as FilingStatus)}>
              <option value="Docs Pending">Docs Pending</option>
              <option value="In Progress">In Progress</option>
              <option value="Under Review">Under Review</option>
              <option value="Draft Ready">Draft Ready</option>
              <option value="Completed">Completed</option>
              <option value="Filed">Filed</option>
            </Select>
          </Field>
        </div>
      </form>

      {isAddClientOpen && onAddClient && (
        <NewClientModal
          isOpen
          onClose={() => setIsAddClientOpen(false)}
          staffList={staffList}
          entityTypes={entityTypes}
          nextClientCode={nextClientCode}
          onAddClient={async (newClient, initialOutstanding) => {
            const saved = await onAddClient(newClient, initialOutstanding);
            // Nothing returned means the save failed (the app already shows why).
            if (!saved) return;
            const finalClient = saved;
            setAddedClient(finalClient);
            setClientId(finalClient.id);
            setGstin(finalClient.gstin || '');
            setPhone(finalClient.phone || '');
            if (finalClient.assignedStaffId) setAssignedStaffId(finalClient.assignedStaffId);
            setIsAddClientOpen(false);
          }}
        />
      )}
    </Modal>
  );
};

/** Mounts the form only while open, so its state resets on every open. */
export const NewTaskModal: React.FC<NewTaskModalProps> = (props) => (props.isOpen ? <NewTaskModalForm {...props} /> : null);

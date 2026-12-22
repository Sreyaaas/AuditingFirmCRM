import React, { useState } from 'react';
import { MonthlyTask, StaffMember, WorkPriority } from '../types/crm';
import { Button, Field, Input, Modal, Select } from './ui';
import { SHOW_OWNER } from '../config/features';
import { shortReturn } from '../utils/services';
import { topPriority } from '../utils/work';

/** Asks for the acknowledgement number when a return is filed. Mount only while open. */
export const MarkFiledModal: React.FC<{
  title: string;
  description: string;
  initial?: string;
  onClose: () => void;
  onSave: (arn: string) => void;
}> = ({ title, description, initial = '', onClose, onSave }) => {
  const [arn, setArn] = useState(initial || '');
  return (
    <Modal
      isOpen
      onClose={onClose}
      size="sm"
      title={title}
      description={description}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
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
          onSave(arn.trim());
          onClose();
        }}
      >
        <Field label="ARN / acknowledgement number" hint="From the portal. Leave blank if you don't have it yet.">
          <Input autoFocus value={arn} onChange={(e) => setArn(e.target.value.toUpperCase())} className="font-mono" />
        </Field>
      </form>
    </Modal>
  );
};

export const PriorityField: React.FC<{ value: WorkPriority; onChange: (p: WorkPriority) => void }> = ({ value, onChange }) => (
  <Field label="Priority">
    <Select value={value} onChange={(e) => onChange(e.target.value as WorkPriority)}>
      <option value="Normal">Normal</option>
      <option value="Medium">Medium</option>
      <option value="High">High</option>
    </Select>
  </Field>
);

/** Shown only while the Owner column is switched on (config/features). */
export const OwnerField: React.FC<{ value: string; staffList: StaffMember[]; onChange: (id: string) => void }> = ({ value, staffList, onChange }) =>
  SHOW_OWNER ? (
    <Field label="Owner">
      <Select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Unassigned</option>
        {staffList.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </Select>
    </Field>
  ) : null;

/** Edit one client's returns for a period: priority and notes for all, due date and ARN per return. */
export const EditReturnsModal: React.FC<{
  tasks: MonthlyTask[];
  staffList: StaffMember[];
  onClose: () => void;
  onSave: (task: MonthlyTask) => Promise<void> | void;
}> = ({ tasks, staffList, onClose, onSave }) => {
  const first = tasks[0];
  const [staffId, setStaffId] = useState(first.assignedStaffId || '');
  const [notes, setNotes] = useState(first.notes || '');
  const [priority, setPriority] = useState<WorkPriority>(topPriority(tasks));
  const [rows, setRows] = useState(tasks.map((t) => ({ id: t.id, dueDate: t.dueDate || '', arn: t.arnNumber || '' })));
  const [saving, setSaving] = useState(false);

  const setRow = (id: string, patch: Partial<{ dueDate: string; arn: string }>) =>
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      // Only what was changed here is applied, so returns that differed from each other stay different.
      const staffChanged = staffId !== (first.assignedStaffId || '');
      const notesChanged = notes.trim() !== (first.notes || '').trim();
      const priorityChanged = priority !== topPriority(tasks);
      for (const t of tasks) {
        const r = rows.find((x) => x.id === t.id)!;
        const next: MonthlyTask = {
          ...t,
          assignedStaffId: staffChanged ? staffId : t.assignedStaffId,
          notes: notesChanged ? notes.trim() || undefined : t.notes,
          priority: priorityChanged ? priority : t.priority,
          dueDate: r.dueDate || t.dueDate,
          arnNumber: r.arn.trim() || undefined,
        };
        const changed =
          next.assignedStaffId !== t.assignedStaffId ||
          (next.notes || '') !== (t.notes || '') ||
          (next.priority || 'Normal') !== (t.priority || 'Normal') ||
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
      title="Edit returns"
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
        {tasks.map((t) => {
          const r = rows.find((x) => x.id === t.id)!;
          return (
            <div key={t.id} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label={`${shortReturn(t.filingType)} due date`} required>
                <Input type="date" value={r.dueDate} onChange={(e) => setRow(t.id, { dueDate: e.target.value })} required className="num" />
              </Field>
              <Field label={`${shortReturn(t.filingType)} ARN`}>
                <Input value={r.arn} onChange={(e) => setRow(t.id, { arn: e.target.value.toUpperCase() })} className="font-mono" />
              </Field>
            </div>
          );
        })}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <PriorityField value={priority} onChange={setPriority} />
          <OwnerField value={staffId} staffList={staffList} onChange={setStaffId} />
        </div>
        <Field label="Notes">
          <Input value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
      </form>
    </Modal>
  );
};

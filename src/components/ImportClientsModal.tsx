import React, { useMemo, useState } from 'react';
import { Client, DebtorRecord, MasterDataCategory, MasterDataRecord, MonthlyTask, WorkPriority } from '../types/crm';
import { BulkCategory, IMPORT_DEFAULTS, IMPORT_SERVICES } from '../config/services';
import { MASTER_TABS } from '../utils/masterData';
import {
  DueDays,
  ImportCandidate,
  ImportPlan,
  ImportSource,
  alreadyAdded,
  clientCandidates,
  debtorCandidates,
  defaultDueDate,
  masterCandidates,
} from '../utils/workImport';
import { Button, EmptyState, Field, Input, Modal, SearchInput, Segmented, Select, cn } from './ui';

export interface ImportClientsModalProps {
  category: BulkCategory;
  initialPeriod: string;
  periods: string[];
  /** Ticked first when the page is showing one service. */
  initialService?: string;
  clients: Client[];
  debtors: DebtorRecord[];
  masterData: MasterDataRecord[];
  tasks: MonthlyTask[];
  dueDays: DueDays;
  onImport: (chosen: ImportCandidate[], plan: ImportPlan) => Promise<boolean>;
  onClose: () => void;
}

/** Adds returns for many clients at once: choose the returns, tick the clients, add. */
export const ImportClientsModal: React.FC<ImportClientsModalProps> = ({
  category,
  initialPeriod,
  periods,
  initialService,
  clients,
  debtors,
  masterData,
  tasks,
  dueDays,
  onImport,
  onClose,
}) => {
  const all = IMPORT_SERVICES[category];
  const defaults = IMPORT_DEFAULTS[category];
  const [period, setPeriod] = useState(initialPeriod);
  const [chosenServices, setChosenServices] = useState<string[]>(initialService && all.includes(initialService) ? [initialService] : defaults.services);
  const [dueOverride, setDueOverride] = useState<Record<string, string>>({});
  const [priority, setPriority] = useState<WorkPriority>('Normal');
  const [source, setSource] = useState<ImportSource>('master');
  const [list, setList] = useState<MasterDataCategory>(defaults.list);
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<Map<string, ImportCandidate>>(new Map());
  const [saving, setSaving] = useState(false);

  const dueOf = (service: string) => dueOverride[service] ?? defaultDueDate(service, category, period, dueDays);

  const candidates = useMemo(
    () =>
      source === 'master'
        ? masterCandidates(masterData, clients, list, period)
        : source === 'clients'
          ? clientCandidates(clients)
          : debtorCandidates(debtors, clients),
    [source, list, period, masterData, clients, debtors]
  );
  const added = useMemo(
    () => new Set(candidates.filter((c) => chosenServices.length > 0 && chosenServices.every((s) => alreadyAdded(tasks, c, s, period))).map((c) => c.key)),
    [candidates, chosenServices, tasks, period]
  );
  const q = query.trim().toLowerCase();
  const shown = candidates.filter((c) => !q || c.name.toLowerCase().includes(q) || c.detail.toLowerCase().includes(q));
  const selectable = shown.filter((c) => !added.has(c.key));
  const allTicked = selectable.length > 0 && selectable.every((c) => picked.has(c.key));

  const isAdded = (c: ImportCandidate) => chosenServices.length > 0 && chosenServices.every((s) => alreadyAdded(tasks, c, s, period));
  const chosen = Array.from(picked.values()).filter((c) => !isAdded(c));
  const returnCount = chosen.reduce((n, c) => n + chosenServices.filter((s) => !alreadyAdded(tasks, c, s, period)).length, 0);
  const newClients = chosen.filter((c) => !c.client).length;

  const toggle = (c: ImportCandidate) =>
    setPicked((prev) => {
      const next = new Map(prev);
      if (next.has(c.key)) next.delete(c.key);
      else next.set(c.key, c);
      return next;
    });

  const toggleAll = () =>
    setPicked((prev) => {
      const next = new Map(prev);
      for (const c of selectable) {
        if (allTicked) next.delete(c.key);
        else next.set(c.key, c);
      }
      return next;
    });

  const submit = async () => {
    setSaving(true);
    try {
      const fy = /(\d{4}-\d{2})/.exec(period)?.[1];
      const ok = await onImport(chosen, {
        category,
        period,
        financialYear: category === 'monthly' ? undefined : fy,
        services: chosenServices.map((filingType) => ({ filingType, dueDate: dueOf(filingType) })),
        priority,
      });
      if (ok) onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      size="lg"
      title="Import clients"
      description="Choose the returns, tick the clients, and one entry is added for each. Returns a client already has are skipped."
      footer={
        <>
          <span className="mr-auto text-xs text-fg-subtle num">
            {chosen.length === 0
              ? 'No clients ticked'
              : `${chosen.length} ${chosen.length === 1 ? 'client' : 'clients'} · ${returnCount} ${returnCount === 1 ? 'return' : 'returns'}${newClients ? ` · ${newClients} new in Clients` : ''}`}
          </span>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" disabled={saving || returnCount === 0} onClick={submit}>
            {saving ? 'Adding…' : 'Add Returns'}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label={category === 'monthly' ? 'Month' : category === 'quarterly' ? 'Quarter' : 'Financial year'}>
            <Select
              value={period}
              onChange={(e) => {
                setPeriod(e.target.value);
                setDueOverride({});
              }}
            >
              {periods.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Priority">
            <Select value={priority} onChange={(e) => setPriority(e.target.value as WorkPriority)}>
              <option value="Normal">Normal</option>
              <option value="Medium">Medium</option>
              <option value="High">High</option>
            </Select>
          </Field>
        </div>

        <fieldset>
          <legend className="text-xs font-medium text-fg mb-1.5">Returns and due dates</legend>
          <div className="rounded-lg border border-line divide-y divide-line max-h-44 overflow-y-auto">
            {all.map((s) => {
              const on = chosenServices.includes(s);
              return (
                <div key={s} className="flex items-center justify-between gap-3 px-3 h-10">
                  <label className="flex items-center gap-2.5 min-w-0 text-sm text-fg cursor-pointer">
                    <input
                      type="checkbox"
                      className="h-3.5 w-3.5"
                      checked={on}
                      onChange={() => setChosenServices((prev) => (on ? prev.filter((x) => x !== s) : all.filter((x) => x === s || prev.includes(x))))}
                    />
                    <span className="truncate">{s}</span>
                  </label>
                  {on && (
                    <Input
                      type="date"
                      aria-label={`${s} due date`}
                      value={dueOf(s)}
                      onChange={(e) => e.target.value && setDueOverride((prev) => ({ ...prev, [s]: e.target.value }))}
                      className="num h-7 w-36 text-xs"
                    />
                  )}
                </div>
              );
            })}
          </div>
        </fieldset>

        <div>
          <div className="flex flex-wrap items-center gap-2 mb-2">
            <Segmented
              size="sm"
              value={source}
              onChange={(v) => setSource(v)}
              options={[
                { value: 'master' as ImportSource, label: 'Master Data' },
                { value: 'clients' as ImportSource, label: 'Clients' },
                ...(debtors.length > 0 ? [{ value: 'debtors' as ImportSource, label: 'Debtors' }] : []),
              ]}
            />
            {source === 'master' && (
              <Select aria-label="Master Data list" value={list} onChange={(e) => setList(e.target.value as MasterDataCategory)} className="h-7 text-xs w-auto">
                {MASTER_TABS.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </Select>
            )}
            <SearchInput
              placeholder="Search clients…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              wrapperClassName="flex-1 min-w-[160px]"
              className="h-7 text-xs"
            />
          </div>

          <div className="rounded-lg border border-line overflow-hidden">
            <label className={cn('flex items-center gap-2.5 px-3 h-9 bg-subtle border-b border-line text-xs font-medium text-fg-muted', selectable.length > 0 && 'cursor-pointer')}>
              <input type="checkbox" className="h-3.5 w-3.5" checked={allTicked} disabled={selectable.length === 0} onChange={toggleAll} />
              Select all
              <span className="num text-fg-subtle">({selectable.length})</span>
            </label>
            <div className="max-h-64 overflow-y-auto divide-y divide-line">
              {shown.length === 0 ? (
                <EmptyState title="No clients here" description="Try another list or search term." />
              ) : (
                shown.map((c) => {
                  const done = added.has(c.key);
                  return (
                    <label key={c.key} className={cn('flex items-center gap-2.5 px-3 h-10 text-sm', done ? 'opacity-60' : 'cursor-pointer hover:bg-subtle')}>
                      <input
                        type="checkbox"
                        className="h-3.5 w-3.5"
                        aria-label={c.name}
                        checked={done || picked.has(c.key)}
                        disabled={done}
                        onChange={() => toggle(c)}
                      />
                      <span className="font-medium text-fg truncate">{c.name}</span>
                      <span className="text-xs text-fg-subtle truncate">{c.detail}</span>
                      <span className="ml-auto text-xs text-fg-subtle whitespace-nowrap">{done ? 'Already added' : !c.client ? 'New in Clients' : ''}</span>
                    </label>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </div>
    </Modal>
  );
};

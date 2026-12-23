import React, { useEffect, useMemo, useState } from 'react';
import { ArrowDownToLine, ArrowUpRight, Eye, EyeOff, MoreHorizontal, Pencil, Plus, Trash2, Usb } from 'lucide-react';
import type { Client, DscLocation, DscRecord, DscTagColour, PortalCredential, StaffMember } from '../types/crm';
import { deleteDscRecord, saveCredential, saveDscRecord } from '../services/vaultService';
import { DSC_SOON_DAYS, dscPassword, dscState } from '../utils/credentials';
import { localIsoDate } from '../utils/date';
import { findClientByName } from '../utils/workImport';
import {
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
  Segmented,
  Select,
  TableCard,
  Tabs,
  Textarea,
  cn,
  formatDate,
} from './ui';
import { PasswordCell } from './PasswordCell';
import { NotSetUp } from './PasswordManager';

interface DscTrackerProps {
  records: DscRecord[];
  /** Saved passwords; the DSC ones are looked up by the id of the DSC. */
  credentials: PortalCredential[];
  clients: Client[];
  staffList: StaffMember[];
  ready: boolean;
  isAdmin: boolean;
  onChanged: () => Promise<void> | void;
  onToast: (message: string, error?: boolean) => void;
  onLog?: (action: string, details: string, clientName?: string) => void;
}

const COLOURS: Exclude<DscTagColour, ''>[] = ['Red', 'Orange', 'Yellow', 'Green', 'Blue', 'Purple', 'Pink', 'Brown', 'Black', 'White'];
const TOKENS = ['ProxKey', 'HyperSecu (HYP2003)', 'ePass 2003 Auto', 'mToken', 'WatchData', 'TrustKey', 'Longmai', 'Other'];
const CERTIFICATES = ['Class 3 Signature', 'Class 3 Signature & Encryption', 'Class 3 Organisation', 'DGFT', 'Other'];
const ISSUERS = ['eMudhra', 'Capricorn', 'Pantasign', 'VSign', 'IDSign', '(n)Code', 'Sify', 'XtraTrust', 'SignX'];

type View = 'all' | 'soon' | 'expired' | 'out';
const PAGE_SIZE = 50;

/** The coloured tag tied to the USB, with whatever is written on it. */
export const DscTag: React.FC<{ colour: DscTagColour; label?: string }> = ({ colour, label }) =>
  colour ? (
    <span className={cn('inline-flex items-center justify-center h-6 min-w-[56px] px-2 rounded-sm text-xs font-semibold whitespace-nowrap', `dsc-${colour.toLowerCase()}`)}>
      {label || colour}
    </span>
  ) : (
    <span className="text-xs text-fg-faint">{label || 'No tag'}</span>
  );

/** Who the DSC belongs to: the client, or the holder when no client is entered. */
const dscName = (r: DscRecord) => r.clientName || r.holderName;

type SaveResult = { error?: string; saved?: DscRecord };

const blank = (): DscRecord => ({
  id: '',
  clientName: '',
  holderName: '',
  holderPhone: '',
  holderPan: '',
  tokenType: TOKENS[0],
  tokenSerial: '',
  tagColour: '',
  tagLabel: '',
  certificateType: CERTIFICATES[0],
  issuedBy: '',
  validFrom: '',
  validTill: '',
  location: 'In office',
  heldBy: '',
  movedOn: '',
  notes: '',
});

export const DscTracker: React.FC<DscTrackerProps> = ({ records, credentials, clients, staffList, ready, isAdmin, onChanged, onToast, onLog }) => {
  const [view, setView] = useState<View>('all');
  const [colour, setColour] = useState('all');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [editing, setEditing] = useState<DscRecord | null>(null);
  const [giving, setGiving] = useState<DscRecord | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<DscRecord | null>(null);

  useEffect(() => setPage(1), [view, colour, query]);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    return records
      .filter(
        (r) =>
          (colour === 'all' || r.tagColour === colour) &&
          (!q || [r.clientName, r.holderName, r.holderPan, r.tokenType, r.tokenSerial, r.tagColour, r.tagLabel, r.heldBy, r.issuedBy].some((v) => (v || '').toLowerCase().includes(q)))
      )
      .sort((a, b) => (a.validTill || '9999').localeCompare(b.validTill || '9999') || a.clientName.localeCompare(b.clientName));
  }, [records, colour, query]);

  if (!ready) return <NotSetUp section="dsc" title="DSC Tracker" />;

  const inView = (r: DscRecord, v: View) => (v === 'all' ? true : v === 'out' ? r.location !== 'In office' : dscState(r).state === v);
  const rows = matches.filter((r) => inView(r, view));
  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const usedColours = COLOURS.filter((c) => records.some((r) => r.tagColour === c));

  /** Saves the DSC and then its password, if one was typed. `saved` is returned even when only the password failed. */
  const save = async (record: DscRecord, message: string, password = ''): Promise<SaveResult> => {
    const res = await saveDscRecord(record);
    if (res.error || !res.record) return { error: res.error || 'Nothing was saved.' };
    if (password) {
      const pw = await saveCredential({
        id: dscPassword(credentials, res.record.id)?.id,
        category: 'dsc',
        clientId: record.clientId,
        clientName: record.clientName || record.holderName,
        label: res.record.id,
        username: '',
        registeredMobile: '',
        registeredEmail: '',
        password,
      });
      if (pw.error) {
        await onChanged();
        return { error: `The DSC is saved, but its password is not: ${pw.error}`, saved: res.record };
      }
    }
    onLog?.('DSC updated', `${message}: ${record.holderName || record.clientName}`, record.clientName);
    await onChanged();
    onToast(message);
    return {};
  };

  const takeBack = async (r: DscRecord) => {
    const { error } = await save({ ...r, location: 'In office', heldBy: '', movedOn: localIsoDate() }, 'DSC back in office');
    if (error) onToast(`DSC was not updated: ${error}`, true);
  };

  return (
    <div className="space-y-4">
      <PageHeader
        section="dsc"
        title="DSC Tracker"
        description="Clients' digital signature USBs: which one it is, when it expires and who has it"
        actions={
          <Button variant="primary" icon={Plus} onClick={() => setEditing(blank())}>
            Add DSC
          </Button>
        }
      />

      <TableCard
        toolbar={
          <div className="px-3 pt-1 flex flex-col lg:flex-row lg:items-end justify-between gap-x-4 gap-y-2 border-b border-line">
            <Tabs
              className="border-b-0"
              value={view}
              onChange={setView}
              options={[
                { value: 'all' as View, label: 'All', count: matches.length },
                { value: 'soon' as View, label: `Expiring in ${DSC_SOON_DAYS} days`, count: matches.filter((r) => inView(r, 'soon')).length },
                { value: 'expired' as View, label: 'Expired', count: matches.filter((r) => inView(r, 'expired')).length },
                { value: 'out' as View, label: 'Not in office', count: matches.filter((r) => inView(r, 'out')).length },
              ]}
            />
            <div className="flex items-center gap-2 pb-2">
              <Select aria-label="Tag colour" value={colour} onChange={(e) => setColour(e.target.value)} className="h-7 text-xs w-auto">
                <option value="all">All tag colours</option>
                {usedColours.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </Select>
              <SearchInput placeholder="Search client, holder, tag…" value={query} onChange={(e) => setQuery(e.target.value)} wrapperClassName="w-56" className="h-7 text-xs" />
            </div>
          </div>
        }
        footer={<Pagination page={currentPage} totalPages={totalPages} totalItems={rows.length} pageSize={PAGE_SIZE} onChange={setPage} noun={rows.length === 1 ? 'DSC' : 'DSCs'} />}
      >
        <table className="data-table">
          <thead>
            <tr>
              <th className="w-24">Tag</th>
              <th className="min-w-[180px]">Client</th>
              <th>Holder</th>
              <th>PAN</th>
              <th>Password</th>
              <th>USB</th>
              <th>Valid till</th>
              <th>Where it is</th>
              <th className="text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={9} className="!h-auto">
                  <EmptyState
                    icon={Usb}
                    title={records.length === 0 ? 'No DSCs added yet' : 'No DSCs match'}
                    description={records.length === 0 ? 'Add each USB with its tag colour, holder and expiry date.' : 'Try another tab, colour or search term.'}
                  />
                </td>
              </tr>
            ) : (
              rows.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE).map((r) => {
                const s = dscState(r);
                const out = r.location !== 'In office';
                return (
                  <tr key={r.id}>
                    <td>
                      <DscTag colour={r.tagColour} label={r.tagLabel} />
                    </td>
                    <td className="font-medium text-fg">{r.clientName || <span className="font-normal text-fg-faint">—</span>}</td>
                    <td className="whitespace-nowrap">
                      <span className="text-fg">{r.holderName || <span className="text-fg-faint">—</span>}</span>
                    </td>
                    <td className="ident whitespace-nowrap">{r.holderPan || <span className="text-fg-faint">—</span>}</td>
                    <td className="whitespace-nowrap">
                      <PasswordCell credential={dscPassword(credentials, r.id)} name={dscName(r)} />
                    </td>
                    <td className="whitespace-nowrap">
                      <span className="text-fg-muted">{r.tokenType || '—'}</span>
                      {r.tokenSerial && <span className="ident ml-2 text-xs text-fg-subtle">{r.tokenSerial}</span>}
                    </td>
                    <td className="num whitespace-nowrap">
                      <span className="text-fg-muted">{r.validTill ? formatDate(r.validTill) : '—'}</span>
                      <span className={cn('ml-2 text-xs font-medium', s.state === 'expired' ? 'text-danger' : s.state === 'soon' ? 'text-warning' : 'text-fg-subtle')}>{s.text}</span>
                    </td>
                    <td className="whitespace-nowrap">
                      {out ? (
                        <>
                          <span className="text-warning font-medium">{r.heldBy || r.location}</span>
                          {r.movedOn && <span className="num ml-2 text-xs text-fg-subtle">since {formatDate(r.movedOn)}</span>}
                        </>
                      ) : (
                        <span className="text-fg-muted">In office</span>
                      )}
                    </td>
                    <td>
                      <div className="flex items-center justify-end gap-1">
                        {out ? (
                          <Button size="sm" variant="ghost" icon={ArrowDownToLine} onClick={() => takeBack(r)}>
                            Mark Returned
                          </Button>
                        ) : (
                          <Button size="sm" variant="ghost" icon={ArrowUpRight} onClick={() => setGiving(r)}>
                            Give Out
                          </Button>
                        )}
                        <span className="relative inline-flex">
                          <IconButton icon={MoreHorizontal} size="sm" label={`More for ${dscName(r)}`} onClick={() => setMenuFor(menuFor === r.id ? null : r.id)} />
                          <Menu
                            open={menuFor === r.id}
                            onClose={() => setMenuFor(null)}
                            align="right"
                            width="w-36"
                            items={[
                              { value: 'edit', label: 'Edit', icon: Pencil },
                              ...(isAdmin ? [{ value: 'delete', label: 'Delete', icon: Trash2, danger: true }] : []),
                            ]}
                            onSelect={(v) => (v === 'edit' ? setEditing(r) : setConfirmDelete(r))}
                          />
                        </span>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </TableCard>

      {editing && (
        <DscModal
          record={editing}
          hasPassword={Boolean(dscPassword(credentials, editing.id)?.hasPassword)}
          clients={clients}
          staffList={staffList}
          onClose={() => setEditing(null)}
          onSave={async (r, password) => {
            const res = await save(r, r.id ? 'DSC updated' : 'DSC added', password);
            if (!res.error) setEditing(null);
            return res;
          }}
        />
      )}

      {giving && (
        <GiveOutModal
          record={giving}
          staffList={staffList}
          onClose={() => setGiving(null)}
          onSave={async (r) => {
            const { error } = await save(r, `DSC given to ${r.heldBy}`);
            if (!error) setGiving(null);
            return error;
          }}
        />
      )}

      <ConfirmDialog
        isOpen={!!confirmDelete}
        onClose={() => setConfirmDelete(null)}
        title="Delete this DSC?"
        description={`${[confirmDelete?.clientName, confirmDelete?.holderName].filter(Boolean).join(' · ')}. Its password is deleted too. This cannot be undone.`}
        confirmLabel="Delete DSC"
        danger
        onConfirm={async () => {
          if (!confirmDelete) return;
          const res = await deleteDscRecord(confirmDelete.id);
          if (res.error) return onToast(res.error, true);
          onLog?.('DSC deleted', confirmDelete.holderName || confirmDelete.clientName, confirmDelete.clientName);
          await onChanged();
          onToast('DSC deleted');
        }}
      />
    </div>
  );
};

const HeldByField: React.FC<{ location: DscLocation; value: string; staffList: StaffMember[]; onChange: (v: string) => void }> = ({ location, value, staffList, onChange }) => (
  <Field label={location === 'With staff' ? 'Staff member' : 'Given to'} required>
    {location === 'With staff' ? (
      <Select required value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Select…</option>
        {(staffList.some((s) => s.name === value) || !value ? staffList.map((s) => s.name) : [value, ...staffList.map((s) => s.name)]).map((n) => (
          <option key={n} value={n}>
            {n}
          </option>
        ))}
      </Select>
    ) : (
      <Input required value={value} onChange={(e) => onChange(e.target.value)} placeholder="Name of the person" />
    )}
  </Field>
);

const GiveOutModal: React.FC<{
  record: DscRecord;
  staffList: StaffMember[];
  onClose: () => void;
  onSave: (r: DscRecord) => Promise<string | undefined>;
}> = ({ record, staffList, onClose, onSave }) => {
  const [location, setLocation] = useState<DscLocation>('With client');
  const [heldBy, setHeldBy] = useState(record.holderName);
  const [movedOn, setMovedOn] = useState(localIsoDate());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  return (
    <Modal
      isOpen
      onClose={onClose}
      size="sm"
      title="Give out DSC"
      description={[record.clientName, record.holderName, [record.tagColour, record.tagLabel].filter(Boolean).join(' ')].filter(Boolean).join(' · ')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="dsc-give-form" disabled={saving}>
            {saving ? 'Saving…' : 'Give Out'}
          </Button>
        </>
      }
    >
      <form
        id="dsc-give-form"
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!heldBy.trim()) return;
          setSaving(true);
          const err = await onSave({ ...record, location, heldBy: heldBy.trim(), movedOn });
          setSaving(false);
          if (err) setError(err);
        }}
      >
        <Segmented
          value={location}
          onChange={(v) => {
            setLocation(v);
            setHeldBy(v === 'With client' ? record.holderName : '');
          }}
          options={[
            { value: 'With client' as DscLocation, label: 'Client' },
            { value: 'With staff' as DscLocation, label: 'Our staff' },
          ]}
        />
        <HeldByField location={location} value={heldBy} staffList={staffList} onChange={setHeldBy} />
        <Field label="Date" required>
          <Input required type="date" value={movedOn} max={localIsoDate()} onChange={(e) => setMovedOn(e.target.value)} className="num" />
        </Field>
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
      </form>
    </Modal>
  );
};

const DscModal: React.FC<{
  record: DscRecord;
  hasPassword: boolean;
  clients: Client[];
  staffList: StaffMember[];
  onClose: () => void;
  onSave: (r: DscRecord, password: string) => Promise<SaveResult>;
}> = ({ record, hasPassword, clients, staffList, onClose, onSave }) => {
  const [r, setR] = useState(record);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = <K extends keyof DscRecord>(key: K, value: DscRecord[K]) => setR((prev) => ({ ...prev, [key]: value }));
  const names = useMemo(() => Array.from(new Set(clients.map((c) => c.tradeName || c.name).filter(Boolean))).sort((a, b) => a.localeCompare(b)), [clients]);
  const withCurrent = (list: string[], value: string) => (value && !list.includes(value) ? [value, ...list] : list);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    if (!r.clientName.trim() && !r.holderName.trim()) return setError('Enter a client or a holder name, so the DSC can be found again.');
    if (r.validFrom && r.validTill && r.validTill < r.validFrom) return setError('The expiry date is before the start date.');
    setSaving(true);
    setError('');
    const client = findClientByName(clients, r.clientName);
    const moved = r.location !== record.location || r.heldBy !== record.heldBy;
    const res = await onSave({
      ...r,
      clientName: r.clientName.trim(),
      clientId: client?.id || (r.clientName.trim() === record.clientName ? record.clientId : undefined),
      movedOn: r.location === 'In office' && !record.id ? '' : moved ? localIsoDate() : r.movedOn,
    }, password);
    setSaving(false);
    // Saved without its password: trying again must update that entry, not add a second one.
    if (res.saved) setR(res.saved);
    if (res.error) setError(res.error);
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      size="md"
      title={record.id ? 'Edit DSC' : 'Add DSC'}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="dsc-form" disabled={saving}>
            {saving ? 'Saving…' : 'Save DSC'}
          </Button>
        </>
      }
    >
      <form id="dsc-form" onSubmit={submit} className="space-y-5">
        <fieldset>
          <legend className="text-xs font-medium text-fg mb-1.5">Tag colour on the USB</legend>
          <div className="flex flex-wrap gap-1.5">
            {COLOURS.map((c) => (
              <button
                key={c}
                type="button"
                aria-pressed={r.tagColour === c}
                onClick={() => set('tagColour', r.tagColour === c ? '' : c)}
                className={cn(
                  'h-7 min-w-[60px] px-2 rounded-sm text-xs font-semibold',
                  `dsc-${c.toLowerCase()}`,
                  r.tagColour === c ? 'ring-2 ring-accent ring-offset-2 ring-offset-surface' : 'opacity-80 hover:opacity-100'
                )}
              >
                {c}
              </button>
            ))}
          </div>
        </fieldset>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Written on the tag" hint="Number or name, if any.">
            <Input value={r.tagLabel} maxLength={20} onChange={(e) => set('tagLabel', e.target.value)} />
          </Field>
          <Field label="Client" hint="Optional. Any name can be entered.">
            <Input
              list="dsc-client-names"
              value={r.clientName}
              placeholder="Type or choose a client"
              onChange={(e) => {
                const value = e.target.value;
                const client = clients.find((c) => (c.tradeName || c.name) === value);
                setR((prev) => ({
                  ...prev,
                  clientName: value,
                  holderName: prev.holderName || client?.contactPerson || '',
                }));
              }}
            />
            <datalist id="dsc-client-names">
              {names.map((n) => (
                <option key={n} value={n} />
              ))}
            </datalist>
          </Field>
          <Field label="Holder name" hint="The person whose signature it is.">
            <Input value={r.holderName} onChange={(e) => set('holderName', e.target.value)} />
          </Field>
          <Field label="Password" hint={hasPassword ? 'Leave blank to keep the saved password.' : 'Encrypted when saved.'}>
            <div className="relative">
              <Input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="font-mono pr-9"
                autoComplete="new-password"
                spellCheck={false}
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-fg-subtle hover:text-fg"
                aria-label={showPassword ? 'Hide typed password' : 'Show typed password'}
              >
                {showPassword ? <EyeOff className="w-4 h-4" strokeWidth={1.75} /> : <Eye className="w-4 h-4" strokeWidth={1.75} />}
              </button>
            </div>
          </Field>
          <Field label="Holder PAN">
            <Input
              value={r.holderPan}
              onChange={(e) => set('holderPan', e.target.value.toUpperCase())}
              className="font-mono"
              maxLength={10}
              pattern="[A-Z]{5}[0-9]{4}[A-Z]"
              title="10 characters: 5 letters, 4 numbers, 1 letter"
            />
          </Field>
          <Field label="USB type">
            <Select value={r.tokenType} onChange={(e) => set('tokenType', e.target.value)}>
              {withCurrent(TOKENS, r.tokenType).map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="USB serial number">
            <Input value={r.tokenSerial} onChange={(e) => set('tokenSerial', e.target.value)} className="font-mono" />
          </Field>
          <Field label="Certificate">
            <Select value={r.certificateType} onChange={(e) => set('certificateType', e.target.value)}>
              {withCurrent(CERTIFICATES, r.certificateType).map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Issued by">
            <Input list="dsc-issuers" value={r.issuedBy} onChange={(e) => set('issuedBy', e.target.value)} />
            <datalist id="dsc-issuers">
              {ISSUERS.map((n) => (
                <option key={n} value={n} />
              ))}
            </datalist>
          </Field>
          <Field label="Valid from">
            <Input type="date" value={r.validFrom} onChange={(e) => set('validFrom', e.target.value)} className="num" />
          </Field>
          <Field label="Valid till" required>
            <Input required type="date" value={r.validTill} onChange={(e) => set('validTill', e.target.value)} className="num" />
          </Field>
          <Field label="Where it is">
            <Select
              value={r.location}
              onChange={(e) => {
                const location = e.target.value as DscLocation;
                setR((prev) => ({ ...prev, location, heldBy: '' }));
              }}
            >
              <option value="In office">In office</option>
              <option value="With client">With client</option>
              <option value="With staff">With our staff</option>
            </Select>
          </Field>
          {r.location !== 'In office' && <HeldByField location={r.location} value={r.heldBy} staffList={staffList} onChange={(v) => set('heldBy', v)} />}
        </div>
        <Field label="Notes" hint="Do not write the password here. Use the Password field above.">
          <Textarea rows={2} value={r.notes} onChange={(e) => set('notes', e.target.value)} />
        </Field>
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
      </form>
    </Modal>
  );
};

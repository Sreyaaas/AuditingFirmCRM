import React, { useEffect, useMemo, useState } from 'react';
import { ExternalLink, Eye, EyeOff, History, KeyRound, MoreHorizontal, Pencil, Plus, Trash2 } from 'lucide-react';
import type { Client, CredentialAccess, CredentialCategory, MasterDataRecord, PortalCredential } from '../types/crm';
import { deleteCredential, fetchCredentialAccess, revealCredential, saveCredential } from '../services/vaultService';
import { CREDENTIAL_TABS, credentialLabel } from '../utils/credentials';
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
  Select,
  TableCard,
  Tabs,
  Textarea,
  Toolbar,
  formatDate,
} from './ui';
import { CopyText, PasswordCell } from './PasswordCell';

interface PasswordManagerProps {
  credentials: PortalCredential[];
  clients: Client[];
  masterData: MasterDataRecord[];
  /** False until the database update that adds this page's tables is applied. */
  ready: boolean;
  isAdmin: boolean;
  onChanged: () => Promise<void> | void;
  onToast: (message: string, error?: boolean) => void;
}

type Tab = 'all' | CredentialCategory;
const PAGE_SIZE = 50;

export const NotSetUp: React.FC<{ section: 'passwords' | 'dsc'; title: string }> = ({ section, title }) => (
  <div className="space-y-4">
    <PageHeader section={section} title={title} />
    <TableCard>
      <EmptyState icon={KeyRound} title="This page is not switched on yet" description="It needs a one-time database update. Everything else keeps working in the meantime." />
    </TableCard>
  </div>
);

export const PasswordManager: React.FC<PasswordManagerProps> = ({ credentials, clients, masterData, ready, isAdmin, onChanged, onToast }) => {
  const [tab, setTab] = useState<Tab>('all');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [editing, setEditing] = useState<PortalCredential | 'new' | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<PortalCredential | null>(null);
  const [showLog, setShowLog] = useState(false);

  useEffect(() => setPage(1), [tab, query]);

  const matches = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (words.length === 0) return credentials;
    return credentials.filter((c) => {
      const text = [c.clientName, c.username, c.label, c.registeredMobile, c.registeredEmail, credentialLabel(c.category)].join(' ').toLowerCase();
      return words.every((w) => text.includes(w));
    });
  }, [credentials, query]);

  const rows = useMemo(
    () =>
      matches
        .filter((c) => tab === 'all' || c.category === tab)
        .sort((a, b) => a.clientName.localeCompare(b.clientName) || credentialLabel(a.category).localeCompare(credentialLabel(b.category))),
    [matches, tab]
  );

  if (!ready) return <NotSetUp section="passwords" title="Password Manager" />;

  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pageRows = rows.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  const active = CREDENTIAL_TABS.find((t) => t.id === tab);

  return (
    <div className="space-y-4">
      <PageHeader
        section="passwords"
        title="Password Manager"
        description="Client portal logins. Passwords are stored encrypted, and every view is recorded."
        actions={
          <>
            {isAdmin && (
              <Button variant="secondary" icon={History} onClick={() => setShowLog(true)}>
                Who Viewed
              </Button>
            )}
            <Button variant="primary" icon={Plus} onClick={() => setEditing('new')}>
              Add Login
            </Button>
          </>
        }
      />

      <TableCard
        toolbar={
          <>
            <div className="px-3 pt-1 border-b border-line">
              <Tabs
                className="border-b-0"
                value={tab}
                onChange={setTab}
                options={[
                  { value: 'all' as Tab, label: 'All', count: matches.length },
                  ...CREDENTIAL_TABS.map((t) => ({ value: t.id as Tab, label: t.label, count: matches.filter((c) => c.category === t.id).length })),
                ]}
              />
            </div>
            <Toolbar>
              <SearchInput
                autoFocus
                placeholder="Search client or username…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                wrapperClassName="w-full sm:w-80"
              />
              {active?.url && (
                <a
                  href={active.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="ml-auto inline-flex items-center gap-1.5 text-sm font-medium text-accent hover:underline underline-offset-2"
                >
                  Open {active.label} site
                  <ExternalLink className="w-3.5 h-3.5" strokeWidth={1.75} />
                </a>
              )}
            </Toolbar>
          </>
        }
        footer={<Pagination page={currentPage} totalPages={totalPages} totalItems={rows.length} pageSize={PAGE_SIZE} onChange={setPage} noun={rows.length === 1 ? 'login' : 'logins'} />}
      >
        <table className="data-table">
          <thead>
            <tr>
              <th className="min-w-[200px]">Client</th>
              {tab === 'all' && <th>Portal</th>}
              <th>{active?.usernameLabel || 'Username'}</th>
              <th>Password</th>
              <th>Registered mobile</th>
              <th>Registered email</th>
              <th>Password changed</th>
              <th className="w-10" aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {pageRows.length === 0 ? (
              <tr>
                <td colSpan={tab === 'all' ? 8 : 7} className="!h-auto">
                  <EmptyState
                    icon={KeyRound}
                    title={query ? 'No logins match' : 'No logins here yet'}
                    description={query ? 'Try another client name or username.' : 'Add a login and it is saved encrypted.'}
                    action={
                      <Button icon={Plus} onClick={() => setEditing('new')}>
                        Add Login
                      </Button>
                    }
                  />
                </td>
              </tr>
            ) : (
              pageRows.map((c) => (
                <tr key={c.id}>
                  <td>
                    <span className="font-medium text-fg">{c.clientName}</span>
                    {c.label && <span className="ml-2 text-xs text-fg-subtle">{c.label}</span>}
                  </td>
                  {tab === 'all' && <td className="text-fg-muted whitespace-nowrap">{credentialLabel(c.category)}</td>}
                  <td className="whitespace-nowrap">
                    <CopyText text={c.username} label={`username for ${c.clientName}`} />
                  </td>
                  <td className="whitespace-nowrap">
                    <PasswordCell credential={c} name={c.clientName} />
                  </td>
                  <td className="num text-fg-muted whitespace-nowrap">{c.registeredMobile || <span className="text-fg-faint">—</span>}</td>
                  <td className="text-fg-muted">{c.registeredEmail || <span className="text-fg-faint">—</span>}</td>
                  <td className="num text-fg-subtle whitespace-nowrap">{c.passwordUpdatedAt ? formatDate(c.passwordUpdatedAt.slice(0, 10)) : '—'}</td>
                  <td className="text-right">
                    <span className="relative inline-flex">
                      <IconButton icon={MoreHorizontal} size="sm" label={`More for ${c.clientName}`} onClick={() => setMenuFor(menuFor === c.id ? null : c.id)} />
                      <Menu
                        open={menuFor === c.id}
                        onClose={() => setMenuFor(null)}
                        align="right"
                        width="w-36"
                        items={[
                          { value: 'edit', label: 'Edit', icon: Pencil },
                          ...(isAdmin ? [{ value: 'delete', label: 'Delete', icon: Trash2, danger: true }] : []),
                        ]}
                        onSelect={(v) => (v === 'edit' ? setEditing(c) : setConfirmDelete(c))}
                      />
                    </span>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </TableCard>

      {editing && (
        <LoginModal
          login={editing === 'new' ? null : editing}
          category={tab === 'all' ? 'income-tax' : tab}
          clients={clients}
          masterData={masterData}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            await onChanged();
            onToast('Login saved');
          }}
        />
      )}

      {showLog && <AccessLogModal onClose={() => setShowLog(false)} />}

      <ConfirmDialog
        isOpen={!!confirmDelete}
        onClose={() => setConfirmDelete(null)}
        title="Delete this login?"
        description={`${confirmDelete?.clientName} · ${confirmDelete ? credentialLabel(confirmDelete.category) : ''}. The username and password are removed. This cannot be undone.`}
        confirmLabel="Delete Login"
        danger
        onConfirm={async () => {
          if (!confirmDelete) return;
          const res = await deleteCredential(confirmDelete.id);
          if (res.error) return onToast(res.error, true);
          await onChanged();
          onToast('Login deleted');
        }}
      />
    </div>
  );
};

const LoginModal: React.FC<{
  login: PortalCredential | null;
  category: CredentialCategory;
  clients: Client[];
  masterData: MasterDataRecord[];
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}> = ({ login, category: startCategory, clients, masterData, onClose, onSaved }) => {
  const [category, setCategory] = useState<CredentialCategory>(login?.category || startCategory);
  const [clientName, setClientName] = useState(login?.clientName || '');
  const [label, setLabel] = useState(login?.label || '');
  const [username, setUsername] = useState(login?.username || '');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [mobile, setMobile] = useState(login?.registeredMobile || '');
  const [email, setEmail] = useState(login?.registeredEmail || '');
  // Saved notes stay hidden until asked for; null means "leave as they are".
  const [notes, setNotes] = useState<string | null>(login?.hasNotes ? null : '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const config = CREDENTIAL_TABS.find((t) => t.id === category)!;

  const names = useMemo(
    () => Array.from(new Set([...clients.map((c) => c.tradeName || c.name), ...masterData.map((r) => r.clientName.trim())].filter(Boolean))).sort((a, b) => a.localeCompare(b)),
    [clients, masterData]
  );

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = clientName.trim();
    if (!name || saving) return;
    if (!login && !password) return setError('Enter the password.');
    setSaving(true);
    setError('');
    const res = await saveCredential({
      id: login?.id,
      category,
      clientId: findClientByName(clients, name)?.id || (login && login.clientName === name ? login.clientId : undefined),
      clientName: name,
      label: label.trim(),
      username: username.trim(),
      registeredMobile: mobile.trim(),
      registeredEmail: email.trim(),
      password: password ? password : undefined,
      notes: notes === null || (!login && !notes) ? undefined : notes.trim(),
    });
    setSaving(false);
    if (res.error) return setError(res.error);
    await onSaved();
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      size="md"
      title={login ? 'Edit login' : 'Add login'}
      description={login ? login.clientName : 'The password and notes are encrypted when saved.'}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="login-form" disabled={saving}>
            {saving ? 'Saving…' : 'Save Login'}
          </Button>
        </>
      }
    >
      <form id="login-form" onSubmit={submit} className="space-y-4" autoComplete="off">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Client" required>
            <Input required autoFocus={!login} list="login-client-names" value={clientName} onChange={(e) => setClientName(e.target.value)} placeholder="Type or choose a client" />
            <datalist id="login-client-names">
              {names.map((n) => (
                <option key={n} value={n} />
              ))}
            </datalist>
          </Field>
          <Field label="Portal">
            <Select value={category} onChange={(e) => setCategory(e.target.value as CredentialCategory)}>
              {CREDENTIAL_TABS.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={config.usernameLabel}>
            <Input value={username} onChange={(e) => setUsername(e.target.value)} className="font-mono" autoComplete="off" spellCheck={false} />
          </Field>
          <Field label="Password" required={!login} hint={login?.hasPassword ? 'Leave blank to keep the saved password.' : undefined}>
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
          <Field label={category === 'other' ? 'Website or service' : 'Name for this login'} required={category === 'other'} hint={category === 'other' ? undefined : 'Only if the client has more than one.'}>
            <Input required={category === 'other'} value={label} onChange={(e) => setLabel(e.target.value)} />
          </Field>
          <Field label="Registered mobile">
            <Input value={mobile} onChange={(e) => setMobile(e.target.value)} className="num" inputMode="tel" />
          </Field>
          <Field label="Registered email" className="sm:col-span-2">
            <Input value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
        </div>
        {notes === null ? (
          <div className="flex items-center justify-between gap-3 text-sm">
            <span className="text-fg-muted">This login has private notes.</span>
            <Button
              size="sm"
              onClick={async () => {
                const res = await revealCredential(login!.id, 'edited');
                if (res.error) setError(res.error);
                else setNotes(res.notes || '');
              }}
            >
              Show Notes
            </Button>
          </div>
        ) : (
          <Field label="Private notes" hint="Security questions, PINs and similar. Also encrypted.">
            <Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} autoComplete="off" />
          </Field>
        )}
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
      </form>
    </Modal>
  );
};

const AccessLogModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const [log, setLog] = useState<CredentialAccess[] | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    fetchCredentialAccess().then((res) => {
      if (!live) return;
      setLog(res.items);
      setError(res.error || '');
    });
    return () => {
      live = false;
    };
  }, []);

  return (
    <Modal isOpen onClose={onClose} size="lg" title="Who viewed passwords" description="The latest 200 entries. Visible to administrators only.">
      {error ? (
        <p className="text-sm text-danger">{error}</p>
      ) : !log ? (
        <p className="text-sm text-fg-subtle">Loading…</p>
      ) : log.length === 0 ? (
        <EmptyState title="Nothing yet" description="Entries appear when someone shows, copies or changes a password." />
      ) : (
        <div className="border border-line rounded-lg overflow-hidden">
          <table className="data-table">
            <thead>
              <tr>
                <th>When</th>
                <th>Who</th>
                <th>Action</th>
                <th>Client</th>
                <th>Portal</th>
              </tr>
            </thead>
            <tbody>
              {log.map((l) => (
                <tr key={l.id}>
                  <td className="num text-fg-muted whitespace-nowrap">
                    {new Date(l.at).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                  </td>
                  <td className="text-fg">{l.userName || '—'}</td>
                  <td className="text-fg-muted capitalize">{l.action}</td>
                  <td className="text-fg">{l.clientName}</td>
                  <td className="text-fg-muted">{l.category ? credentialLabel(l.category as CredentialCategory) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  );
};

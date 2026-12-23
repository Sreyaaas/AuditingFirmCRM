import { supabase, isSupabaseConfigured } from './supabaseClient';
import type { CredentialAccess, CredentialInput, DscRecord, PortalCredential } from '../types/crm';
import { localIsoDate } from '../utils/date';

/**
 * Password Manager and DSC Tracker storage.
 *
 * Passwords are encrypted inside the database with a key held in Supabase Vault. This app can only
 * ask for one password at a time (`credential_reveal`), and the database records who asked.
 * No password is ever part of the list, kept in the browser, or included in exports.
 */

const CREDENTIAL_COLUMNS =
  'id, category, client_id, client_name, label, username, registered_mobile, registered_email, has_password, has_notes, updated_by, updated_at, password_updated_at';

/** Until the database update is applied these tables do not exist; the pages then say so. */
const isNotSetUp = (error: any): boolean =>
  ['42P01', 'PGRST205', 'PGRST202', '42883'].includes(error?.code) || /schema cache|does not exist/i.test(error?.message || '');

export interface Loaded<T> {
  items: T[];
  ready: boolean;
  error?: string;
}

const mapCredential = (r: any): PortalCredential => ({
  id: r.id,
  category: r.category,
  clientId: r.client_id || undefined,
  clientName: r.client_name,
  label: r.label || '',
  username: r.username || '',
  registeredMobile: r.registered_mobile || '',
  registeredEmail: r.registered_email || '',
  hasPassword: Boolean(r.has_password),
  hasNotes: Boolean(r.has_notes),
  updatedBy: r.updated_by || '',
  updatedAt: r.updated_at || '',
  passwordUpdatedAt: r.password_updated_at || undefined,
});

// Sample mode only: held in memory, so nothing typed while testing is ever stored.
const local: { credentials: PortalCredential[]; secrets: Map<string, { password: string; notes: string }>; log: CredentialAccess[] } = {
  credentials: [],
  secrets: new Map(),
  log: [],
};
const DSC_LOCAL_KEY = 'shameer_crm_dsc_local';

async function allPages(build: (from: number, to: number) => PromiseLike<{ data: any[] | null; error: any }>) {
  const rows: any[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build(from, from + 999);
    if (error) return { rows: [], error };
    rows.push(...(data || []));
    if (!data || data.length < 1000) return { rows, error: null };
  }
}

export const fetchCredentials = async (): Promise<Loaded<PortalCredential>> => {
  if (!isSupabaseConfigured()) return { items: [...local.credentials], ready: true };
  const { rows, error } = await allPages((from, to) =>
    supabase.from('portal_credentials').select(CREDENTIAL_COLUMNS).order('client_name').order('id').range(from, to)
  );
  if (error) return isNotSetUp(error) ? { items: [], ready: false } : { items: [], ready: true, error: error.message };
  return { items: rows.map(mapCredential), ready: true };
};

export const saveCredential = async (input: CredentialInput): Promise<{ id?: string; error?: string }> => {
  if (!isSupabaseConfigured()) {
    const id = input.id || `cred-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const old = local.secrets.get(id) || { password: '', notes: '' };
    const secret = { password: input.password ?? old.password, notes: input.notes ?? old.notes };
    local.secrets.set(id, secret);
    const row: PortalCredential = {
      ...input,
      id,
      hasPassword: Boolean(secret.password),
      hasNotes: Boolean(secret.notes),
      updatedBy: 'Sample user',
      updatedAt: new Date().toISOString(),
    };
    delete (row as any).password;
    delete (row as any).notes;
    local.credentials = [...local.credentials.filter((c) => c.id !== id), row].sort((a, b) => a.clientName.localeCompare(b.clientName));
    return { id };
  }
  const { data, error } = await supabase.rpc('credential_save', {
    p_id: input.id || null,
    p_category: input.category,
    p_client_id: input.clientId || null,
    p_client_name: input.clientName,
    p_label: input.label,
    p_username: input.username,
    p_mobile: input.registeredMobile,
    p_email: input.registeredEmail,
    p_password: input.password ?? null,
    p_notes: input.notes ?? null,
  });
  return error ? { error: error.message } : { id: data as string };
};

/** Fetches one password. The database writes down who opened it and why. */
export const revealCredential = async (
  id: string,
  action: 'viewed' | 'copied' | 'edited'
): Promise<{ password?: string; notes?: string; error?: string }> => {
  if (!isSupabaseConfigured()) {
    const c = local.credentials.find((x) => x.id === id);
    const s = local.secrets.get(id);
    if (!c || !s) return { error: 'This login no longer exists.' };
    local.log.unshift({ id: String(Date.now()), at: new Date().toISOString(), userName: 'Sample user', action, clientName: c.clientName, category: c.category });
    return s;
  }
  const { data, error } = await supabase.rpc('credential_reveal', { p_id: id, p_action: action });
  if (error) return { error: error.message };
  const row = Array.isArray(data) ? data[0] : data;
  return row ? { password: row.password || '', notes: row.notes || '' } : { error: 'This login no longer exists.' };
};

export const deleteCredential = async (id: string): Promise<{ error?: string }> => {
  if (!isSupabaseConfigured()) {
    local.credentials = local.credentials.filter((c) => c.id !== id);
    local.secrets.delete(id);
    return {};
  }
  const { error } = await supabase.rpc('credential_delete', { p_id: id });
  return error ? { error: error.message } : {};
};

export const fetchCredentialAccess = async (): Promise<{ items: CredentialAccess[]; error?: string }> => {
  if (!isSupabaseConfigured()) return { items: [...local.log] };
  const { data, error } = await supabase
    .from('credential_access_log')
    .select('id, at, user_name, action, client_name, category')
    .order('at', { ascending: false })
    .limit(200);
  if (error) return { items: [], error: error.message };
  return {
    items: (data || []).map((r: any) => ({
      id: String(r.id),
      at: r.at,
      userName: r.user_name || '',
      action: r.action,
      clientName: r.client_name || '',
      category: r.category || '',
    })),
  };
};

// ------------------------------------------------------------------ DSC

const mapDsc = (r: any): DscRecord => ({
  id: r.id,
  clientId: r.client_id || undefined,
  clientName: r.client_name,
  holderName: r.holder_name || '',
  holderPhone: r.holder_phone || '',
  holderPan: r.holder_pan || '',
  tokenType: r.token_type || '',
  tokenSerial: r.token_serial || '',
  tagColour: r.tag_colour || '',
  tagLabel: r.tag_label || '',
  certificateType: r.certificate_type || '',
  issuedBy: r.issued_by || '',
  validFrom: r.valid_from || '',
  validTill: r.valid_till || '',
  location: r.location || 'In office',
  heldBy: r.held_by || '',
  movedOn: r.moved_on || '',
  notes: r.notes || '',
  updatedAt: r.updated_at || undefined,
});

const dscRow = (d: DscRecord) => ({
  client_id: d.clientId || null,
  client_name: d.clientName.trim(),
  holder_name: d.holderName.trim(),
  holder_phone: d.holderPhone.trim(),
  holder_pan: (d.holderPan || '').trim().toUpperCase(),
  token_type: d.tokenType,
  token_serial: d.tokenSerial.trim(),
  tag_colour: d.tagColour,
  tag_label: d.tagLabel.trim(),
  certificate_type: d.certificateType,
  issued_by: d.issuedBy.trim(),
  valid_from: d.validFrom || null,
  valid_till: d.validTill || null,
  location: d.location,
  held_by: d.location === 'In office' ? '' : d.heldBy.trim(),
  moved_on: d.movedOn || null,
  notes: d.notes.trim(),
  updated_at: new Date().toISOString(),
});

const readDscLocal = (): DscRecord[] => {
  try {
    return JSON.parse(localStorage.getItem(DSC_LOCAL_KEY) || '[]');
  } catch {
    return [];
  }
};

export const fetchDscRecords = async (): Promise<Loaded<DscRecord>> => {
  if (!isSupabaseConfigured()) return { items: readDscLocal(), ready: true };
  const { rows, error } = await allPages((from, to) =>
    supabase.from('dsc_records').select('*').order('valid_till', { ascending: true, nullsFirst: false }).order('id').range(from, to)
  );
  if (error) return isNotSetUp(error) ? { items: [], ready: false } : { items: [], ready: true, error: error.message };
  return { items: rows.map(mapDsc), ready: true };
};

export const saveDscRecord = async (record: DscRecord): Promise<{ record?: DscRecord; error?: string }> => {
  if (!isSupabaseConfigured()) {
    const saved = { ...record, id: record.id || `dsc-${Date.now()}`, movedOn: record.movedOn || localIsoDate() };
    localStorage.setItem(DSC_LOCAL_KEY, JSON.stringify([...readDscLocal().filter((d) => d.id !== saved.id), saved]));
    return { record: saved };
  }
  const save = (row: Partial<ReturnType<typeof dscRow>>) =>
    (record.id ? supabase.from('dsc_records').update(row).eq('id', record.id) : supabase.from('dsc_records').insert(row)).select('*').maybeSingle();
  const row = dscRow(record);
  let { data, error } = await save(row);
  // Before migration 020 there is no PAN column: everything else can still be saved.
  if (error?.code === 'PGRST204' && !row.holder_pan) {
    const { holder_pan: _pan, ...rest } = row;
    ({ data, error } = await save(rest));
  }
  if (error) return { error: error.message };
  return data ? { record: mapDsc(data) } : { error: 'Nothing was saved. The entry may have been deleted; refresh the page.' };
};

export const deleteDscRecord = async (id: string): Promise<{ error?: string }> => {
  if (!isSupabaseConfigured()) {
    localStorage.setItem(DSC_LOCAL_KEY, JSON.stringify(readDscLocal().filter((d) => d.id !== id)));
    local.credentials = local.credentials.filter((c) => !(c.category === 'dsc' && c.label === id));
    return {};
  }
  const { error, count } = await supabase.from('dsc_records').delete({ count: 'exact' }).eq('id', id);
  if (error) return { error: error.message };
  return count === 0 ? { error: 'Only administrators can delete DSC entries.' } : {};
};

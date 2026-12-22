import { supabase, isSupabaseConfigured } from './supabaseClient';
import { currentFyRange, localIsoDate } from '../utils/date';
import { nextInvoiceNumber } from '../utils/invoiceStats';
import { daysUntil } from '../utils/work';

const POSTGREST_PAGE_SIZE = 1000;

/**
 * Fetches every row across PostgREST pages so tables never silently stop at 1,000 rows
 * as the firm accumulates years of clients, tasks, invoices, and Master Data.
 */
async function fetchAllRows<T = any>(
  buildPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: any }>
): Promise<{ data: T[]; error: any }> {
  const all: T[] = [];
  for (let from = 0; ; from += POSTGREST_PAGE_SIZE) {
    const { data, error } = await buildPage(from, from + POSTGREST_PAGE_SIZE - 1);
    if (error) return { data: [], error };
    if (!data || data.length === 0) break;
    all.push(...data);
    if (data.length < POSTGREST_PAGE_SIZE) break;
  }
  return { data: all, error: null };
}

const quotePostgrestVal = (val: string): string =>
  `"${val.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

const escapeLikeExact = (val: string): string =>
  val.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_');

const isMissingColumnError = (err: any): boolean => {
  if (!err) return false;
  if (err.code === '42703' || err.code === 'PGRST204') return true;
  const msg = String(err.message || '');
  return /does not exist/i.test(msg) || /Could not find the .+ column/i.test(msg);
};
import { 
  Client, 
  MonthlyTask, 
  ITRFiling, 
  DebtorRecord, 
  StaffTicket, 
  UserProfile, 
  ActivityLog, 
  TicketStatus, 
  FilingStatus, 
  ITRStatus, 
  UserRole,
  DebtorMonth,
  OfficeBillingEntry,
  GSTComplianceItem,
  MasterDataRecord
} from '../types/crm';
import {
  SAMPLE_ACTIVITY_LOGS,
  SAMPLE_BILLINGS,
  SAMPLE_CLIENTS,
  SAMPLE_DEBTORS,
  SAMPLE_GST_RETURNS,
  SAMPLE_ITR,
  SAMPLE_PROFILES,
  SAMPLE_TASKS,
  SAMPLE_TICKETS,
} from '../data/sampleData';
import { keepLaterMonths, mergeDebtorChange, recalcDebtor } from '../utils/debtors';
import { mergeMasterChange } from '../utils/masterData';

/**
 * Browser copies of the data are only for local sample mode. With a database connected nothing is
 * kept in the browser: a shared office computer must not hold client records after use.
 */
const cache = {
  getItem: (key: string): string | null => (isSupabaseConfigured() ? null : localStorage.getItem(key)),
  setItem: (key: string, value: string) => {
    if (!isSupabaseConfigured()) localStorage.setItem(key, value);
  },
};

/** Saves with columns from a newer migration, and again without them if the database lacks them. */
const saveTolerant = async <R extends { error: any }>(
  payload: Record<string, any>,
  newColumns: string[],
  run: (p: Record<string, any>) => PromiseLike<R>
): Promise<R> => {
  const res = await run(payload);
  if (!isMissingColumnError(res.error)) return res;
  return run(Object.fromEntries(Object.entries(payload).filter(([k]) => !newColumns.includes(k))));
};

/**
 * The columns this edit really changed. Only those are written, so an edit never puts back an older
 * value of something a colleague changed meanwhile (for example a status set while a dialog was open).
 */
const changedColumns = (after: Record<string, any>, before?: Record<string, any>): Record<string, any> =>
  before ? Object.fromEntries(Object.entries(after).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(before[k]))) : after;

/** Time stored for a date the work was filed on; now when it was filed just now. */
const filedAt = (done: boolean, date?: string): string | null => (!done ? null : date ? new Date(`${date}T12:00:00`).toISOString() : new Date().toISOString());
const taskDone = (status?: string) => status === 'Filed' || status === 'Completed';

/** Database id of a staff member, or null when nobody is assigned. */
const staffIdOrNull = (id?: string | null): string | null => (isUuid(id) ? id! : id && STAFF_ID_MAP[id] ? STAFF_ID_MAP[id] : null);

// ==============================================================================
// UUID COMPATIBILITY MAPPINGS (Bridging frontend IDs with Supabase PostgreSQL UUIDs)
// ==============================================================================

export const CLIENT_ID_MAP: Record<string, string> = {
  'client-havos': 'c0000000-0000-0000-0000-000000000001',
  'client-km-traders': 'c0000000-0000-0000-0000-000000000002',
  'client-semicolon': 'c0000000-0000-0000-0000-000000000003',
  'client-rafeek': 'c0000000-0000-0000-0000-000000000004',
  'client-jinu': 'c0000000-0000-0000-0000-000000000005',
  'client-spanish': 'c0000000-0000-0000-0000-000000000006',
};

export const STAFF_ID_MAP: Record<string, string> = {
  'staff-shameer': 'a0000000-0000-0000-0000-000000000001',
  'user-admin-shameer': 'a0000000-0000-0000-0000-000000000001',
  'staff-ameen': 'a0000000-0000-0000-0000-000000000002',
  'user-admin-ameen': 'a0000000-0000-0000-0000-000000000002',
  'staff-susmi': 'a0000000-0000-0000-0000-000000000003',
  'user-staff-susmi': 'a0000000-0000-0000-0000-000000000003',
};

// Validates whether string is a standard RFC UUID
export const isUuid = (val?: string | null): boolean => {
  if (!val) return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);
};

// Converts an arbitrary CRM slug ID to a valid Supabase PostgreSQL UUID
export const ensureUuid = (id: string, type: 'client' | 'staff' | 'general' = 'general'): string => {
  if (isUuid(id)) return id;
  if (type === 'client' && CLIENT_ID_MAP[id]) return CLIENT_ID_MAP[id];
  if (type === 'staff' && STAFF_ID_MAP[id]) return STAFF_ID_MAP[id];

  // Try reverse lookups
  if (CLIENT_ID_MAP[id]) return CLIENT_ID_MAP[id];
  if (STAFF_ID_MAP[id]) return STAFF_ID_MAP[id];

  // Derive stable UUID from string timestamp or random
  const hex = id.replace(/[^a-f0-9]/gi, '').toLowerCase();
  const padded = (hex + '00000000000000000000000000000000').slice(0, 32);
  return `${padded.slice(0, 8)}-${padded.slice(8, 12)}-4${padded.slice(13, 16)}-a${padded.slice(17, 20)}-${padded.slice(20, 32)}`;
};

export const readLocalListOrSeed = <T>(key: string, seed: T[]): T[] => {
  try {
    const raw = cache.getItem(key);
    if (!raw) return seed;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : seed;
  } catch {
    return seed;
  }
};

export interface PracticeConfigItem {
  id: string;
  category: string;
  options: string[];
}

export const DEFAULT_PRACTICE_CONFIGS: Record<string, string[]> = {
  filing_types: [
    'GSTR-1 (Sales)',
    'GSTR-3B (Summary)',
    'Statutory Audit',
    'TDS Payment',
    'PF & ESI',
    'CMP-08',
    'IFF'
  ],
  return_types: [
    'GSTR-1',
    'GSTR-3B',
    'CMP-08',
    'GSTR-9',
    'GSTR-9C'
  ],
  entity_types: [
    'Private Limited',
    'LLP',
    'Partnership',
    'Proprietorship',
    'Individual',
    'Trust',
    'Societies'
  ],
  service_types: [
    'GST Filing',
    'Statutory Audit Advance',
    'GST & MCA Advisory',
    'ITR-2 Filing & Computation',
    'ITR-3 Business Return'
  ]
};

// ==============================================================================
// 1. PRACTICE CONFIGURATIONS (Dynamic Dropdowns)
// ==============================================================================

export const fetchPracticeConfigs = async (): Promise<Record<string, string[]>> => {
  if (!isSupabaseConfigured()) {
    const saved = cache.getItem('shameer_crm_practice_configs');
    return saved ? JSON.parse(saved) : DEFAULT_PRACTICE_CONFIGS;
  }

  try {
    const { data, error } = await supabase
      .from('practice_configs')
      .select('id, options');

    if (error || !data) {
      const saved = cache.getItem('shameer_crm_practice_configs');
      return saved ? JSON.parse(saved) : DEFAULT_PRACTICE_CONFIGS;
    }

    const configs: Record<string, string[]> = { ...DEFAULT_PRACTICE_CONFIGS };
    data.forEach((row: { id: string; options: string[] }) => {
      if (Array.isArray(row.options)) {
        configs[row.id] = row.options;
      }
    });

    cache.setItem('shameer_crm_practice_configs', JSON.stringify(configs));
    return configs;
  } catch (err) {
    console.error('Failed to fetch practice configs:', err);
    return DEFAULT_PRACTICE_CONFIGS;
  }
};

export const savePracticeConfigOption = async (
  configId: string,
  newOption: string
): Promise<{ success: boolean; options: string[]; error?: string }> => {
  try {
    const currentConfigs = await fetchPracticeConfigs();
    const existing = currentConfigs[configId] || [];
    const trimmed = newOption.trim();

    if (!trimmed) {
      return { success: false, options: existing, error: 'Option cannot be empty' };
    }

    if (existing.includes(trimmed)) {
      return { success: false, options: existing, error: 'Option already exists' };
    }

    const updatedOptions = [...existing, trimmed];
    currentConfigs[configId] = updatedOptions;
    cache.setItem('shameer_crm_practice_configs', JSON.stringify(currentConfigs));

    if (isSupabaseConfigured()) {
      const { error } = await supabase
        .from('practice_configs')
        .upsert({
          id: configId,
          category: configId.replace('_', ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
          options: updatedOptions,
          updated_at: new Date().toISOString()
        });

      if (error) {
        return { success: false, options: updatedOptions, error: `Saved locally only: ${error.message}` };
      }
    }

    return { success: true, options: updatedOptions };
  } catch (err: any) {
    return { success: false, options: [], error: err.message };
  }
};

export const removePracticeConfigOption = async (
  configId: string,
  optionToRemove: string
): Promise<{ success: boolean; options: string[]; error?: string }> => {
  try {
    const currentConfigs = await fetchPracticeConfigs();
    const existing = currentConfigs[configId] || [];
    const updatedOptions = existing.filter((opt) => opt !== optionToRemove);

    currentConfigs[configId] = updatedOptions;
    cache.setItem('shameer_crm_practice_configs', JSON.stringify(currentConfigs));

    if (isSupabaseConfigured()) {
      const { error } = await supabase
        .from('practice_configs')
        .upsert({
          id: configId,
          category: configId.replace('_', ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
          options: updatedOptions,
          updated_at: new Date().toISOString()
        });

      if (error) {
        console.warn('Supabase config update warning:', error.message);
        return { success: false, options: existing, error: error.message };
      }
    }

    return { success: true, options: updatedOptions };
  } catch (err: any) {
    return { success: false, options: [], error: err.message };
  }
};

// ==============================================================================
// 2. USER PROFILES & STAFF SYNC
// ==============================================================================

export const fetchProfilesFromDb = async (): Promise<UserProfile[]> => {
  if (!isSupabaseConfigured()) {
    return readLocalListOrSeed('shameer_crm_profiles_local', SAMPLE_PROFILES);
  }

  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .order('name', { ascending: true });

  if (error || !data) {
    console.error('Load failed (profiles):', error?.message);
    // Throw instead of returning [] so a transient blip never locks out active admins.
    throw new Error(error?.message || 'Could not load staff profiles.');
  }

  try {
    const mapped: UserProfile[] = data.map((row: any) => ({
      id: row.id,
      name: row.name,
      email: row.email,
      role: row.role as UserRole,
      designation: row.designation || 'Staff Practitioner',
      phone: row.phone || '',
      status: row.status || 'Active',
      joinedDate: row.joined_date || row.created_at?.slice(0, 10) || localIsoDate(),
      assignedClientsCount: 0,
      assignedTasksCount: 0,
      completedThisMonth: 0,
      authUserId: row.auth_user_id ?? null,
      canEditPayments: Boolean(row.can_edit_payments || row.role === 'admin'),
      canAccessFinancials: Boolean(row.can_access_financials || row.role === 'admin'),
      initials: row.name.split(' ').map((n: string) => n[0]).join('').slice(0, 2).toUpperCase(),
    }));

    cache.setItem('shameer_crm_profiles_local', JSON.stringify(mapped));
    return mapped;
  } catch (err) {
    console.error('Fetch profiles error:', err);
    return [];
  }
};

export const saveProfileToDb = async (profile: UserProfile): Promise<{ success: boolean; error?: string }> => {
  try {
    const local = cache.getItem('shameer_crm_profiles_local');
    const existing: UserProfile[] = local ? JSON.parse(local) : SAMPLE_PROFILES;
    const updated = [profile, ...existing.filter(p => p.id !== profile.id && p.email !== profile.email)];
    cache.setItem('shameer_crm_profiles_local', JSON.stringify(updated));

    if (isSupabaseConfigured()) {
      const dbPayload = {
        id: ensureUuid(profile.id, 'staff'),
        name: profile.name,
        email: profile.email.toLowerCase(),
        role: profile.role,
        designation: profile.designation,
        phone: profile.phone,
        status: profile.status,
        can_edit_payments: profile.canEditPayments,
        can_access_financials: profile.canAccessFinancials,
        updated_at: new Date().toISOString()
      };

      const { error } = await supabase.from('profiles').upsert(dbPayload, { onConflict: 'email' });
      if (error) {
        console.warn('Supabase profile save notice:', error.message);
        return { success: false, error: error.message };
      }
    }

    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
};

export const updateProfileInDb = async (userId: string, updates: Partial<UserProfile>): Promise<{ success: boolean; error?: string }> => {
  try {
    const local = cache.getItem('shameer_crm_profiles_local');
    if (local) {
      const parsed: UserProfile[] = JSON.parse(local);
      const updated = parsed.map(p => p.id === userId ? { ...p, ...updates } : p);
      cache.setItem('shameer_crm_profiles_local', JSON.stringify(updated));
    }

    if (isSupabaseConfigured()) {
      const dbUpdates: Record<string, any> = { updated_at: new Date().toISOString() };
      if (updates.role) dbUpdates.role = updates.role;
      if (updates.status) dbUpdates.status = updates.status;
      if (updates.designation) dbUpdates.designation = updates.designation;
      if (updates.phone) dbUpdates.phone = updates.phone;
      if (updates.canAccessFinancials !== undefined) dbUpdates.can_access_financials = updates.canAccessFinancials;
      if (updates.canEditPayments !== undefined) dbUpdates.can_edit_payments = updates.canEditPayments;
      if (updates.name) dbUpdates.name = updates.name;

      const uuid = ensureUuid(userId, 'staff');
      const { data: updatedRows, error } = await supabase.from('profiles').update(dbUpdates).eq('id', uuid).select('id');
      if (error) {
        console.warn('Supabase profile update notice:', error.message);
        return { success: false, error: error.message };
      }
      if (!updatedRows || updatedRows.length === 0) {
        return { success: false, error: NO_ROW_UPDATED };
      }
    }

    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
};

// ==============================================================================
// 3. CLIENT MASTER RECORDS SYNC
// ==============================================================================

export const fetchClientsFromDb = async (): Promise<Client[]> => {
  if (!isSupabaseConfigured()) {
    return readLocalListOrSeed('shameer_crm_clients_local', SAMPLE_CLIENTS);
  }

  try {
    const { data, error } = await fetchAllRows((from, to) =>
      supabase
        .from('clients')
        .select('*')
        .order('client_code', { ascending: true })
        .order('id', { ascending: true })
        .range(from, to)
    );

    if (error) {
      throw new Error(error?.message || 'Could not load clients.');
    }

    const mapped: Client[] = data.map((row: any) => ({
      id: row.id,
      clientCode: row.client_code,
      name: row.name,
      tradeName: row.trade_name || row.name,
      entityType: row.entity_type,
      gstin: row.gstin || '',
      pan: row.pan || '',
      contactPerson: row.contact_person || '',
      phone: row.phone || '',
      partnerName: row.partner_name || '',
      partnerPhone: row.partner_phone || '',
      secondaryPhone: row.secondary_phone || '',
      email: row.email || '',
      isRecurringGST: Boolean(row.is_recurring_gst),
      isRecurringStatutory: Boolean(row.is_recurring_statutory),
      assignedStaffId: row.assigned_staff_id || '',
      monthlyAuditFee: Number(row.monthly_audit_fee) || 0,
      city: row.city || 'Kochi',
      oneDriveFolderUrl: row.onedrive_folder_url || '',
      status: row.status || 'Active',
      gstUsername: row.gst_username || undefined,
      itUsername: row.it_username || undefined,
    }));

    cache.setItem('shameer_crm_clients_local', JSON.stringify(mapped));
    return mapped;
  } catch (err) {
    console.error('Fetch clients error:', err);
    throw err;
  }
};

/** The next free number after the highest one stored, for codes like C-012 and TK-1034. */
const nextStoredNumber = async (table: 'clients' | 'tickets', column: string, prefix: string, width: number): Promise<string> => {
  let highest = 0;
  for (let from = 0; ; from += 1000) {
    const { data } = await supabase.from(table).select(column).order('id').range(from, from + 999);
    for (const row of (data || []) as any[]) {
      const value = String(row[column] || '').trim().toUpperCase();
      if (value.startsWith(prefix)) highest = Math.max(highest, Number(value.slice(prefix.length)) || 0);
    }
    if (!data || data.length < 1000) break;
  }
  return `${prefix}${String(highest + 1).padStart(width, '0')}`;
};

/**
 * Saves a client. One that is already stored is updated by its id. A new one is only ever inserted:
 * if someone else used the same client code a moment ago, it gets the next free code instead, so it
 * can never replace the other person's client.
 */
export const saveClientToDb = async (
  client: Client,
  { restore = false, before }: { restore?: boolean; before?: Client } = {}
): Promise<{ success: boolean; id?: string; clientCode?: string; error?: string }> => {
  try {
    const local = cache.getItem('shameer_crm_clients_local');
    const existing: Client[] = local ? JSON.parse(local) : SAMPLE_CLIENTS;
    const updated = [client, ...existing.filter(c => c.clientCode !== client.clientCode && c.id !== client.id)];
    cache.setItem('shameer_crm_clients_local', JSON.stringify(updated));

    let persistedId: string | undefined = isUuid(client.id) ? client.id : undefined;
    let clientCode = client.clientCode;

    if (isSupabaseConfigured()) {
      const row = (c: Client) => ({
        client_code: c.clientCode,
        name: c.name,
        trade_name: c.tradeName,
        entity_type: c.entityType,
        gstin: c.gstin,
        pan: c.pan,
        contact_person: c.contactPerson,
        phone: c.phone,
        email: c.email,
        is_recurring_gst: c.isRecurringGST,
        is_recurring_statutory: c.isRecurringStatutory,
        assigned_staff_id: staffIdOrNull(c.assignedStaffId),
        monthly_audit_fee: c.monthlyAuditFee,
        city: c.city,
        onedrive_folder_url: c.oneDriveFolderUrl,
        status: c.status,
        partner_name: c.partnerName || null,
        partner_phone: c.partnerPhone || null,
        secondary_phone: c.secondaryPhone || null,
        gst_username: c.gstUsername || null,
        it_username: c.itUsername || null,
      });
      const extendedPayload = {
        ...changedColumns(row(client), before && row(before)),
        updated_at: new Date().toISOString(),
        // Passwords are sent only when one was typed; the database moves them into the password vault.
        ...(client.gstPassword ? { gst_password: client.gstPassword } : {}),
        ...(client.itPassword ? { it_password: client.itPassword } : {}),
        ...(client.tracesPassword ? { traces_password: client.tracesPassword } : {}),
      };

      let stored = false;
      if (persistedId) {
        const { data: rows, error } = await supabase.from('clients').update(extendedPayload).eq('id', persistedId).select('id');
        if (error) return { success: false, error: error.code === '23505' ? `Client code ${clientCode} is already used` : error.message };
        stored = Boolean(rows && rows.length > 0);
        if (!stored && !restore) return { success: false, error: NO_ROW_UPDATED };
      }
      for (let attempt = 0; !stored; attempt++) {
        const { data, error } = await supabase
          .from('clients')
          .insert({ ...extendedPayload, client_code: clientCode, ...(persistedId ? { id: persistedId } : {}) })
          .select('id')
          .single();
        if (!error) {
          persistedId = data?.id || persistedId;
          break;
        }
        if (error.code !== '23505' || attempt >= 4) return { success: false, error: error.message };
        clientCode = await nextStoredNumber('clients', 'client_code', 'C-', 3);
      }
    }

    return { success: true, id: persistedId, clientCode };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
};

export const updateClientInDb = async (clientId: string, updates: Partial<Client>): Promise<{ success: boolean; error?: string }> => {
  try {
    const local = cache.getItem('shameer_crm_clients_local');
    if (local) {
      const parsed: Client[] = JSON.parse(local);
      const updated = parsed.map(c => (c.id === clientId || c.clientCode === clientId) ? { ...c, ...updates } : c);
      cache.setItem('shameer_crm_clients_local', JSON.stringify(updated));
    }

    if (isSupabaseConfigured()) {
      const dbUpdates: Record<string, any> = { updated_at: new Date().toISOString() };
      if (updates.name) dbUpdates.name = updates.name;
      if (updates.tradeName) dbUpdates.trade_name = updates.tradeName;
      if (updates.clientCode) dbUpdates.client_code = updates.clientCode;
      if (updates.entityType) dbUpdates.entity_type = updates.entityType;
      if (updates.gstin) dbUpdates.gstin = updates.gstin;
      if (updates.pan) dbUpdates.pan = updates.pan;
      if (updates.contactPerson) dbUpdates.contact_person = updates.contactPerson;
      if (updates.phone) dbUpdates.phone = updates.phone;
      if (updates.partnerName !== undefined) dbUpdates.partner_name = updates.partnerName;
      if (updates.partnerPhone !== undefined) dbUpdates.partner_phone = updates.partnerPhone;
      if (updates.secondaryPhone !== undefined) dbUpdates.secondary_phone = updates.secondaryPhone;
      if (updates.email) dbUpdates.email = updates.email;
      if (updates.city) dbUpdates.city = updates.city;
      if (updates.status) dbUpdates.status = updates.status;
      if (updates.isRecurringGST !== undefined) dbUpdates.is_recurring_gst = updates.isRecurringGST;
      if (updates.isRecurringStatutory !== undefined) dbUpdates.is_recurring_statutory = updates.isRecurringStatutory;
      if (updates.assignedStaffId) dbUpdates.assigned_staff_id = staffIdOrNull(updates.assignedStaffId);
      if (updates.monthlyAuditFee !== undefined) dbUpdates.monthly_audit_fee = updates.monthlyAuditFee;
      if (updates.oneDriveFolderUrl) dbUpdates.onedrive_folder_url = updates.oneDriveFolderUrl;
      if (updates.gstUsername !== undefined) dbUpdates.gst_username = updates.gstUsername || null;
      if (updates.gstPassword) dbUpdates.gst_password = updates.gstPassword;
      if (updates.itUsername !== undefined) dbUpdates.it_username = updates.itUsername || null;
      if (updates.itPassword) dbUpdates.it_password = updates.itPassword;
      if (updates.tracesPassword) dbUpdates.traces_password = updates.tracesPassword;

      const uuid = ensureUuid(clientId, 'client');
      const { error } = await supabase
        .from('clients')
        .update(dbUpdates)
        .or(`id.eq.${uuid},client_code.eq.${quotePostgrestVal(clientId)}`);
      if (error) return { success: false, error: error.message };
    }

    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
};

// ==============================================================================
// 4. COMPLIANCE TASKS SYNC
// ==============================================================================

const TASKS_LOCAL_KEY = 'shameer_crm_tasks_v2';
const TASK_NEW_COLUMNS = ['client_name', 'priority', 'filed_at'];

export const fetchTasksFromDb = async (): Promise<MonthlyTask[]> => {
  if (!isSupabaseConfigured()) {
    return readLocalListOrSeed(TASKS_LOCAL_KEY, SAMPLE_TASKS);
  }

  try {
    const { data, error } = await fetchAllRows((from, to) =>
      supabase
        .from('tasks')
        .select('*, clients(name, trade_name, gstin)')
        .order('due_date', { ascending: true })
        .order('id', { ascending: true })
        .range(from, to)
    );

    if (error) {
      throw new Error(error?.message || 'Could not load tasks.');
    }

    const mapped: MonthlyTask[] = data.map((t: any) => {
      let cat = t.category;
      let fy = t.financial_year;
      let asTitle = t.assignment_title;
      let fee = Number(t.estimated_fee) || undefined;
      let cleanNotes = t.notes || '';

      // Parse metadata from notes if stored as fallback
      if (cleanNotes.startsWith('[Category:')) {
        const match = cleanNotes.match(/^\[Category:\s*([a-z]+)(?:\s*\|\s*FY:\s*([^\]|]+))?(?:\s*\|\s*Assignment:\s*([^\]|]+))?(?:\s*\|\s*Fee:\s*([^\]]+))?\]\s*(.*)/is);
        if (match) {
          if (!cat) cat = match[1].toLowerCase();
          if (!fy) fy = match[2]?.trim();
          if (!asTitle) asTitle = match[3]?.trim();
          if (!fee && match[4]) fee = Number(match[4].trim()) || undefined;
          cleanNotes = match[5]?.trim() || '';
        }
      }

      return {
        id: t.id,
        clientId: t.client_id || '',
        clientName: t.clients?.name || t.client_name || 'Client not linked',
        tradeName: t.clients?.trade_name || t.clients?.name || t.client_name || 'Client not linked',
        gstin: t.clients?.gstin || t.gstin || '',
        filingType: t.filing_type,
        period: t.period,
        assignedStaffId: t.assigned_staff_id || '',
        status: t.status,
        dueDate: t.due_date,
        daysRemaining: t.due_date ? daysUntil(t.due_date) : 0,
        arnNumber: t.arn_number,
        taxPayable: Number(t.tax_payable) || 0,
        turnoverReported: Number(t.turnover_reported) || 0,
        docsReceived: Boolean(t.docs_received),
        phone: t.phone || '',
        notes: cleanNotes,
        category: cat || 'monthly',
        financialYear: fy || undefined,
        assignmentTitle: asTitle || undefined,
        estimatedFee: fee,
        lastUpdated: t.updated_at || '',
        priority: t.priority && t.priority !== 'Normal' ? t.priority : undefined,
        filedDate: t.filed_at ? localIsoDate(new Date(t.filed_at)) : undefined,
      };
    });

    cache.setItem(TASKS_LOCAL_KEY, JSON.stringify(mapped));
    return mapped;
  } catch (err) {
    // Passed on: an empty list here would look like every task had been deleted.
    console.error('Fetch tasks error:', err);
    throw err;
  }
};

/** A record from a backup already has a database id: it goes back under that id, never as a second copy. */
const withStoredId = (row: any, id: string) => (isUuid(id) ? { ...row, id } : row);

export const saveTaskToDb = async (task: MonthlyTask): Promise<{ success: boolean; id?: string; error?: string }> => {
  try {
    const local = cache.getItem(TASKS_LOCAL_KEY);
    const existing: MonthlyTask[] = local ? JSON.parse(local) : SAMPLE_TASKS;
    const updated = [task, ...existing.filter(t => t.id !== task.id)];
    cache.setItem(TASKS_LOCAL_KEY, JSON.stringify(updated));

    let persistedId: string | undefined = isUuid(task.id) ? task.id : undefined;

    if (isSupabaseConfigured()) {
      let clientUuid: string | null = isUuid(task.clientId) ? task.clientId : null;
      if (!clientUuid && (task.tradeName || task.clientName)) {
        const lookupName = (task.tradeName || task.clientName).trim();
        const quotedLike = quotePostgrestVal(escapeLikeExact(lookupName));
        const { data: matchedClient } = await supabase
          .from('clients')
          .select('id')
          .or(`trade_name.ilike.${quotedLike},name.ilike.${quotedLike}`)
          .limit(1)
          .maybeSingle();
        if (matchedClient?.id) clientUuid = matchedClient.id;
      }

      const staffUuid = staffIdOrNull(task.assignedStaffId);

      const metaTag = `[Category: ${task.category || 'monthly'}${task.financialYear ? ` | FY: ${task.financialYear}` : ''}${task.assignmentTitle ? ` | Assignment: ${task.assignmentTitle}` : ''}${task.estimatedFee ? ` | Fee: ${task.estimatedFee}` : ''}]`;
      const combinedNotes = task.notes ? `${metaTag} ${task.notes}` : metaTag;

      const dbPayload: any = {
        client_id: clientUuid,
        client_name: (task.tradeName || task.clientName || '').trim() || null,
        priority: task.priority || 'Normal',
        filed_at: filedAt(taskDone(task.status), task.filedDate),
        filing_type: task.filingType,
        period: task.period,
        assigned_staff_id: staffUuid,
        status: task.status,
        due_date: task.dueDate,
        arn_number: task.arnNumber || null,
        tax_payable: task.taxPayable || 0,
        turnover_reported: task.turnoverReported || 0,
        docs_received: task.docsReceived || false,
        phone: task.phone || null,
        category: task.category || 'monthly',
        financial_year: task.financialYear || null,
        assignment_title: task.assignmentTitle || null,
        estimated_fee: task.estimatedFee || 0,
        notes: task.notes || null,
        updated_at: new Date().toISOString()
      };

      let { data: inserted, error } = await saveTolerant(dbPayload, TASK_NEW_COLUMNS, (p) => supabase.from('tasks').upsert([withStoredId(p, task.id)], { onConflict: 'id' }).select('id').single());
      if (error && (error.code === '23502' || error.code === '23503' || error.message?.includes('tasks_client_id_fkey')) && !clientUuid && (task.tradeName || task.clientName)) {
        const autoName = (task.tradeName || task.clientName).trim();
        const autoCode = `C-${Date.now().toString().slice(-6)}`;
        const { data: createdClient } = await supabase
          .from('clients')
          .insert({
            client_code: autoCode,
            name: task.clientName || autoName,
            trade_name: autoName,
            entity_type: 'Proprietorship',
            gstin: task.gstin || '',
            phone: task.phone || '',
            assigned_staff_id: staffUuid,
            // A client auto-created from a task is not assumed to be a monthly GST client.
            is_recurring_gst: false,
            status: 'Active',
          })
          .select('id')
          .single();
        if (createdClient?.id) {
          dbPayload.client_id = createdClient.id;
          clientUuid = createdClient.id;
          const retryRes = await saveTolerant(dbPayload, TASK_NEW_COLUMNS, (p) => supabase.from('tasks').upsert([withStoredId(p, task.id)], { onConflict: 'id' }).select('id').single());
          inserted = retryRes.data;
          error = retryRes.error;
        }
      }
      if (error && (error.message.includes('category') || error.message.includes('financial_year') || error.message.includes('column'))) {
        // Fallback for schema without new columns: persist in notes
        const fallbackPayload: any = {
          client_id: clientUuid,
          filing_type: task.filingType,
          period: task.period,
          assigned_staff_id: staffUuid,
          status: task.status,
          due_date: task.dueDate,
          arn_number: task.arnNumber || null,
          tax_payable: task.taxPayable || 0,
          turnover_reported: task.turnoverReported || 0,
          docs_received: task.docsReceived || false,
          phone: task.phone || null,
          notes: combinedNotes,
          updated_at: new Date().toISOString()
        };
        const fallbackRes = await supabase.from('tasks').insert([fallbackPayload]).select('id').single();
        inserted = fallbackRes.data;
        error = fallbackRes.error;
      }
      if (error) {
        return { success: false, error: error.message };
      }
      persistedId = inserted?.id || persistedId;
    }
    return { success: true, id: persistedId };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
};

/** Saves many new tasks in one go: either all of them are saved or none. Returns their ids in order. */
export const saveTasksToDb = async (tasks: MonthlyTask[]): Promise<{ ids?: string[]; error?: string }> => {
  if (tasks.length === 0) return { ids: [] };
  if (!isSupabaseConfigured()) {
    const list = readLocalListOrSeed<MonthlyTask>(TASKS_LOCAL_KEY, SAMPLE_TASKS);
    cache.setItem(TASKS_LOCAL_KEY, JSON.stringify([...tasks, ...list]));
    return { ids: tasks.map((t) => t.id) };
  }
  const rows = tasks.map((t) => ({
    id: crypto.randomUUID(),
    client_id: isUuid(t.clientId) ? t.clientId : null,
    client_name: (t.tradeName || t.clientName || '').trim() || null,
    filing_type: t.filingType,
    period: t.period,
    assigned_staff_id: staffIdOrNull(t.assignedStaffId),
    status: t.status,
    due_date: t.dueDate,
    phone: t.phone || null,
    category: t.category || 'monthly',
    financial_year: t.financialYear || null,
    estimated_fee: t.estimatedFee || 0,
    tax_payable: t.taxPayable || 0,
    priority: t.priority || 'Normal',
  }));
  let { error } = await supabase.from('tasks').insert(rows);
  if (isMissingColumnError(error)) {
    ({ error } = await supabase.from('tasks').insert(rows.map(({ client_name: _n, priority: _p, ...rest }) => rest)));
  }
  return error ? { error: error.message } : { ids: rows.map((r) => r.id) };
};

/** Saves edits to an existing task (title, client, staff, dates, fee, notes). Never inserts. */
const NOT_SAVED_YET = 'This item is still being saved. Wait a moment, refresh the page and try again.';
const NO_ROW_UPDATED = 'Nothing was changed in the database (the item may have been deleted, or you may not have permission). Refresh the page.';

export const updateTaskInDb = async (task: MonthlyTask, before?: MonthlyTask): Promise<{ success: boolean; error?: string }> => {
  try {
    const local = cache.getItem(TASKS_LOCAL_KEY);
    if (local) {
      const parsed: MonthlyTask[] = JSON.parse(local);
      cache.setItem(TASKS_LOCAL_KEY, JSON.stringify(parsed.map((t) => (t.id === task.id ? task : t))));
    }
    if (!isSupabaseConfigured()) return { success: true };
    if (!isUuid(task.id)) return { success: false, error: NOT_SAVED_YET };

    const row = (t: MonthlyTask) => ({
      client_id: isUuid(t.clientId) ? t.clientId : null,
      client_name: (t.tradeName || t.clientName || '').trim() || null,
      priority: t.priority || 'Normal',
      filing_type: t.filingType,
      period: t.period,
      assigned_staff_id: staffIdOrNull(t.assignedStaffId),
      status: t.status,
      due_date: t.dueDate,
      phone: t.phone || null,
      financial_year: t.financialYear || null,
      assignment_title: t.assignmentTitle || null,
      estimated_fee: t.estimatedFee || 0,
      notes: t.notes || null,
      arn_number: t.arnNumber || null,
      tax_payable: t.taxPayable || 0,
    });
    const changes: Record<string, any> = changedColumns(row(task), before && row(before));
    if (before && taskDone(before.status) !== taskDone(task.status)) changes.filed_at = filedAt(taskDone(task.status));

    const { data: updatedRows, error } = await saveTolerant({ ...changes, updated_at: new Date().toISOString() }, TASK_NEW_COLUMNS, (p) =>
      supabase.from('tasks').update(p).eq('id', task.id).select('id')
    );
    if (error) return { success: false, error: error.message };
    return updatedRows && updatedRows.length > 0 ? { success: true } : { success: false, error: NO_ROW_UPDATED };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
};

export const updateTaskStatusInDb = async (
  taskId: string, 
  newStatus: FilingStatus, 
  arnNumber?: string,
  /** Already filed before this change: the first filing date stays. */
  keepFiledDate = false
): Promise<{ success: boolean; error?: string }> => {
  try {
    const local = cache.getItem(TASKS_LOCAL_KEY);
    if (local) {
      const parsed: MonthlyTask[] = JSON.parse(local);
      const updated = parsed.map(t => t.id === taskId ? {
        ...t,
        status: newStatus,
        arnNumber: arnNumber || t.arnNumber,
        lastUpdated: 'Just now'
      } : t);
      cache.setItem(TASKS_LOCAL_KEY, JSON.stringify(updated));
    }

    if (isSupabaseConfigured()) {
      if (!isUuid(taskId)) return { success: false, error: NOT_SAVED_YET };
      const updates: Record<string, any> = {
        status: newStatus,
        updated_at: new Date().toISOString()
      };
      if (arnNumber) updates.arn_number = arnNumber;
      if (!keepFiledDate) updates.filed_at = filedAt(taskDone(newStatus));

      const { data: rows, error } = await saveTolerant(updates, TASK_NEW_COLUMNS, (p) =>
        supabase.from('tasks').update(p).eq('id', taskId).select('id')
      );
      if (error) return { success: false, error: error.message };
      if (!rows || rows.length === 0) return { success: false, error: NO_ROW_UPDATED };
    }

    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
};

// ==============================================================================
// 5. ANNUAL TAX RETURNS (ITR) SYNC
// ==============================================================================

const ITR_NEW_COLUMNS = ['priority', 'filed_at'];

export const fetchItrFilingsFromDb = async (): Promise<ITRFiling[]> => {
  if (!isSupabaseConfigured()) {
    return readLocalListOrSeed('shameer_crm_itr_filings_v2', SAMPLE_ITR);
  }

  try {
    const { data, error } = await fetchAllRows((from, to) =>
      supabase
        .from('itr_filings')
        .select('*, clients(name, trade_name, entity_type)')
        .order('due_date', { ascending: true })
        .order('id', { ascending: true })
        .range(from, to)
    );

    if (error) {
      throw new Error(error?.message || 'Could not load returns.');
    }

    const mapped: ITRFiling[] = data.map((row: any) => ({
      id: row.id,
      clientId: row.client_id || '',
      clientName: row.clients?.name || 'Client not linked',
      pan: row.pan || '',
      entityType: row.clients?.entity_type || 'Private Limited',
      itrForm: row.itr_form,
      assessmentYear: row.assessment_year,
      financialYear: row.financial_year || currentFyRange().prevFyLabel,
      assignedStaffId: row.assigned_staff_id || '',
      status: row.status as ITRStatus,
      dueDate: row.due_date,
      regime: row.regime || 'New Regime (115BAC)',
      taxLiabilityOrRefund: Number(row.tax_liability_or_refund) || 0,
      acknowledgmentNo: row.acknowledgment_no || '',
      lastActivity: row.updated_at || '',
      priority: row.priority && row.priority !== 'Normal' ? row.priority : undefined,
      filedDate: row.filed_at ? localIsoDate(new Date(row.filed_at)) : undefined,
      phone: row.phone || ''
    }));

    cache.setItem('shameer_crm_itr_filings_v2', JSON.stringify(mapped));
    return mapped;
  } catch (err) {
    console.error('Fetch ITR error:', err);
    throw err;
  }
};

export const saveItrFilingToDb = async (itr: ITRFiling): Promise<{ success: boolean; id?: string; error?: string }> => {
  try {
    const local = cache.getItem('shameer_crm_itr_filings_v2');
    const existing: ITRFiling[] = local ? JSON.parse(local) : SAMPLE_ITR;
    const updated = [itr, ...existing.filter(i => i.id !== itr.id)];
    cache.setItem('shameer_crm_itr_filings_v2', JSON.stringify(updated));

    let persistedId: string | undefined = isUuid(itr.id) ? itr.id : undefined;

    if (isSupabaseConfigured()) {
      if (!isUuid(itr.clientId)) return { success: false, error: 'Choose a client from the list first.' };
      const clientUuid = itr.clientId;
      const staffUuid = staffIdOrNull(itr.assignedStaffId);

      const dbPayload = {
        client_id: clientUuid,
        pan: itr.pan,
        itr_form: itr.itrForm,
        assessment_year: itr.assessmentYear,
        financial_year: itr.financialYear,
        assigned_staff_id: staffUuid,
        status: itr.status,
        due_date: itr.dueDate,
        regime: itr.regime,
        tax_liability_or_refund: itr.taxLiabilityOrRefund,
        acknowledgment_no: itr.acknowledgmentNo || null,
        phone: itr.phone || null,
        priority: itr.priority || 'Normal',
        filed_at: filedAt(itr.status === 'Filed & e-Verified', itr.filedDate),
        updated_at: new Date().toISOString()
      };

      const { data: inserted, error } = await saveTolerant(dbPayload, ITR_NEW_COLUMNS, (p) => supabase.from('itr_filings').upsert([withStoredId(p, itr.id)], { onConflict: 'id' }).select('id').single());
      if (error) {
        return { success: false, error: error.message };
      }
      persistedId = inserted?.id || persistedId;
    }

    return { success: true, id: persistedId };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
};

export const updateItrFilingInDb = async (itr: ITRFiling, before?: ITRFiling): Promise<{ success: boolean; error?: string }> => {
  try {
    const local = cache.getItem('shameer_crm_itr_filings_v2');
    if (local) {
      const parsed: ITRFiling[] = JSON.parse(local);
      cache.setItem('shameer_crm_itr_filings_v2', JSON.stringify(parsed.map((i) => (i.id === itr.id ? itr : i))));
    }
    if (!isSupabaseConfigured()) return { success: true };
    if (!isUuid(itr.id)) return { success: false, error: NOT_SAVED_YET };
    const row = (i: ITRFiling) => ({
      itr_form: i.itrForm,
      priority: i.priority || 'Normal',
      assigned_staff_id: staffIdOrNull(i.assignedStaffId),
      due_date: i.dueDate,
      regime: i.regime,
      tax_liability_or_refund: i.taxLiabilityOrRefund || 0,
      acknowledgment_no: i.acknowledgmentNo || null,
      phone: i.phone || null,
    });
    const { data: rows, error } = await saveTolerant(
      { ...changedColumns(row(itr), before && row(before)), updated_at: new Date().toISOString() },
      ITR_NEW_COLUMNS,
      (p) => supabase.from('itr_filings').update(p).eq('id', itr.id).select('id')
    );
    if (error) return { success: false, error: error.message };
    return rows && rows.length > 0 ? { success: true } : { success: false, error: NO_ROW_UPDATED };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
};

export const updateItrFilingStatusInDb = async (
  id: string,
  newStatus: ITRStatus,
  ackNo?: string,
  keepFiledDate = false
): Promise<{ success: boolean; error?: string }> => {
  try {
    const local = cache.getItem('shameer_crm_itr_filings_v2');
    if (local) {
      const parsed: ITRFiling[] = JSON.parse(local);
      const updated = parsed.map(itr => itr.id === id ? {
        ...itr,
        status: newStatus,
        acknowledgmentNo: ackNo || itr.acknowledgmentNo,
        lastActivity: 'Just now'
      } : itr);
      cache.setItem('shameer_crm_itr_filings_v2', JSON.stringify(updated));
    }

    if (isSupabaseConfigured()) {
      if (!isUuid(id)) return { success: false, error: NOT_SAVED_YET };
      const updates: Record<string, any> = {
        status: newStatus,
        updated_at: new Date().toISOString()
      };
      if (ackNo) updates.acknowledgment_no = ackNo;
      if (!keepFiledDate) updates.filed_at = filedAt(newStatus === 'Filed & e-Verified');

      const { data: rows, error } = await saveTolerant(updates, ITR_NEW_COLUMNS, (p) =>
        supabase.from('itr_filings').update(p).eq('id', id).select('id')
      );
      if (error) return { success: false, error: error.message };
      if (!rows || rows.length === 0) return { success: false, error: NO_ROW_UPDATED };
    }

    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
};

// ==============================================================================
// 6. DEBTORS & MONEY OWED LEDGER SYNC
// ==============================================================================

const DEBTORS_LOCAL_KEY = 'sa_crm_debtors';
const BILLINGS_LOCAL_KEY = 'sa_crm_billings';
const GST_LOCAL_KEY = 'sa_crm_gst_returns';

const readLocalList = readLocalListOrSeed;
const writeLocalList = (key: string, list: unknown[]) => {
  try {
    cache.setItem(key, JSON.stringify(list));
  } catch {
    /* ignore */
  }
};

/** Builds monthly history from the JSONB ledger, or from the legacy Aug–Nov columns. */
const ledgerFromRow = (row: any): DebtorMonth[] => {
  if (Array.isArray(row.ledger) && row.ledger.length > 0) {
    return row.ledger.map((m: any) => ({
      month: String(m.month),
      opening: Number(m.opening) || 0,
      received: Number(m.received) || 0,
      billed: Number(m.billed) || 0,
    }));
  }
  const legacy: [string, string][] = [['2026-08', 'aug'], ['2026-09', 'sep'], ['2026-10', 'oct'], ['2026-11', 'nov']];
  return legacy.map(([month, p]) => ({
    month,
    opening: Number(row[`${p}_outstanding`]) || 0,
    received: Number(row[`${p}_cleared`]) || 0,
    billed: Number(row[`${p}_billing`]) || 0,
  }));
};

export const fetchDebtorsFromDb = async (): Promise<DebtorRecord[]> => {
  if (!isSupabaseConfigured()) return readLocalList(DEBTORS_LOCAL_KEY, SAMPLE_DEBTORS);

  const { data, error } = await fetchAllRows((from, to) =>
    supabase
      .from('debtor_records')
      .select('*')
      .order('s_no', { ascending: true, nullsFirst: false })
      .order('id', { ascending: true })
      .range(from, to)
  );
  if (error) {
    console.error('Load failed (debtor_records):', error?.message);
    // Throw instead of returning [] so a transient failure never triggers fake 0-balance syncs.
    throw new Error(error?.message || 'Could not load debtor accounts.');
  }
  try {
    return data.map((row: any, idx: number) => mapDebtorRow(row, idx + 1));
  } catch (err) {
    console.error('Fetch debtors error:', err);
    throw err;
  }
};

const debtorPayload = (d: DebtorRecord) => ({
  ...(isUuid(d.id) ? { id: d.id } : {}),
  ...(d.clientId && isUuid(d.clientId) ? { client_id: d.clientId } : {}),
  s_no: d.sNo,
  client_name: d.clientName,
  phone: d.phone,
  entity_type: d.entityType,
  assigned_staff: d.assignedStaff,
  ledger: d.months,
  current_balance: d.currentBalance,
  status: d.status,
  aging_bucket: d.agingBucket,
  updated_at: new Date().toISOString(),
});

const mapDebtorRow = (row: any, sNo: number): DebtorRecord =>
  recalcDebtor({
    sNo: row.s_no || sNo,
    id: row.id,
    clientId: row.client_id || undefined,
    clientName: row.client_name,
    phone: row.phone || '',
    entityType: row.entity_type || '',
    assignedStaff: row.assigned_staff || '',
    months: ledgerFromRow(row),
    currentBalance: Number(row.current_balance) || 0,
    status: row.status || 'Pending',
    agingBucket: row.aging_bucket || '0-30 Days',
    lastReminderSent: row.last_reminder_sent || undefined,
  });

/**
 * Saves one debtor account. Pass `before` (the account as it was before this change) for every
 * payment or bill: the change is then added to the newest copy in the database, so two people
 * working on the same account at once never lose each other's entries. `saved` is the result.
 */
export const saveDebtorToDb = async (
  debtor: DebtorRecord,
  before?: DebtorRecord,
  options: { restore?: boolean } = {}
): Promise<{ id?: string; saved?: DebtorRecord; error?: string }> => {
  if (!isSupabaseConfigured()) {
    const list = readLocalList<DebtorRecord>(DEBTORS_LOCAL_KEY, SAMPLE_DEBTORS);
    writeLocalList(DEBTORS_LOCAL_KEY, [debtor, ...list.filter((d) => d.id !== debtor.id)].sort((a, b) => a.sNo - b.sNo));
    return { id: debtor.id };
  }
  const payload = debtorPayload(debtor);
  if (isUuid(debtor.id) && before) {
    for (let attempt = 0; attempt < 5; attempt++) {
      const { data: row, error: readErr } = await supabase.from('debtor_records').select('*').eq('id', debtor.id).maybeSingle();
      if (readErr) return { error: readErr.message };
      if (!row) return { error: 'This account no longer exists. Refresh the page.' };
      const merged = mergeDebtorChange(before, debtor, mapDebtorRow(row, debtor.sNo));
      const save = supabase.from('debtor_records').update(debtorPayload(merged)).eq('id', debtor.id);
      // Only written if nobody has changed the row since it was read; otherwise read it again.
      const { data: rows, error } = await (row.updated_at ? save.eq('updated_at', row.updated_at) : save).select('id');
      if (error) return { error: error.message };
      if (rows && rows.length > 0) return { id: debtor.id, saved: merged };
    }
    return { error: 'The account could not be updated. Refresh the page and try again.' };
  }
  if (isUuid(debtor.id)) {
    const { data: rows, error } = await supabase.from('debtor_records').update(payload).eq('id', debtor.id).select('id');
    if (error) return { error: error.message };
    if (rows && rows.length > 0) return { id: debtor.id };
    if (!options.restore) return { error: NO_ROW_UPDATED };
    // The account was deleted after the backup: it is added again below.
  }

  const { data: existing, error: findErr } = await supabase
    .from('debtor_records')
    .select('*')
    .ilike('client_name', escapeLikeExact(debtor.clientName.trim()))
    .limit(1)
    .maybeSingle();
  if (findErr) return { error: findErr.message };

  if (existing?.id && options.restore) {
    const { id: _id, ...fields } = payload as Record<string, unknown>;
    const { error } = await supabase.from('debtor_records').update(fields).eq('id', existing.id);
    return error ? { error: error.message } : { id: existing.id };
  }
  if (existing?.id) {
    // Somebody else has just added this account. Its history is never replaced by an empty new one.
    const found = mapDebtorRow(existing, debtor.sNo);
    if (debtor.currentBalance !== 0) return { error: `${found.clientName} already has an account. Refresh the page to see it.` };
    if (!found.clientId && debtor.clientId) return saveDebtorToDb({ ...found, clientId: debtor.clientId }, found);
    return { id: found.id, saved: found };
  }

  const { data: inserted, error } = await supabase.from('debtor_records').insert(payload).select('*').single();
  return error ? { error: error.message } : { id: inserted?.id, saved: mapDebtorRow(inserted, debtor.sNo) };
};

/** Syncs a batch of newly created client debtor accounts into Supabase without overwriting existing ones. */
export const syncMissingDebtorsToDb = async (debtors: DebtorRecord[]): Promise<{ debtors?: DebtorRecord[]; error?: string }> => {
  if (debtors.length === 0) return {};
  if (!isSupabaseConfigured()) {
    const list = readLocalList<DebtorRecord>(DEBTORS_LOCAL_KEY, SAMPLE_DEBTORS);
    const existingNames = new Set(list.map((d) => d.clientName.trim().toLowerCase()));
    const toAdd = debtors.filter((d) => !existingNames.has(d.clientName.trim().toLowerCase()));
    const merged = [...list, ...toAdd].sort((a, b) => a.sNo - b.sNo);
    writeLocalList(DEBTORS_LOCAL_KEY, merged);
    return { debtors: merged };
  }

  const { data: existing, error: readErr } = await fetchAllRows((from, to) => supabase.from('debtor_records').select('id, client_name').order('id').range(from, to));
  if (readErr) return { error: readErr.message };
  const existingNames = new Set((existing || []).map((r: any) => String(r.client_name).trim().toLowerCase()));
  const inserts = debtors
    .filter((d) => !existingNames.has(d.clientName.trim().toLowerCase()))
    .map((d) => debtorPayload(d));

  if (inserts.length > 0) {
    const { error } = await supabase.from('debtor_records').insert(inserts);
    if (error) return { error: error.message };
  }
  return { debtors: await fetchDebtorsFromDb() };
};

/**
 * Replaces debtor accounts and billing entries with the contents of an imported workbook.
 * Accounts are matched by client name; billing rows by their workbook position, so
 * re-importing an updated file does not create duplicates.
 */
export const importDebtorWorkbookToDb = async (
  debtors: DebtorRecord[],
  billings: OfficeBillingEntry[]
): Promise<{ debtors: DebtorRecord[]; billings: OfficeBillingEntry[]; error?: string }> => {
  if (!isSupabaseConfigured()) {
    writeLocalList(DEBTORS_LOCAL_KEY, debtors);
    const nextBillings = billings.length
      ? billings
      : readLocalList<OfficeBillingEntry>(BILLINGS_LOCAL_KEY, SAMPLE_BILLINGS);
    if (billings.length) writeLocalList(BILLINGS_LOCAL_KEY, billings);
    return { debtors, billings: nextBillings };
  }

  const { data: existing, error: readErr } = await fetchAllRows((from, to) => supabase.from('debtor_records').select('*').order('id').range(from, to));
  if (readErr) return { debtors: [], billings: [], error: readErr.message };
  const rowByName = new Map((existing || []).map((r: any) => [String(r.client_name).trim().toLowerCase(), r]));

  const rows = debtors.map((d) => {
    const row = rowByName.get(d.clientName.trim().toLowerCase());
    if (!row) return debtorPayload(d);
    return { ...debtorPayload(keepLaterMonths(d, mapDebtorRow(row, d.sNo))), id: row.id, client_id: row.client_id };
  });
  const updates = rows.filter((r: any) => r.id);
  const inserts = rows.filter((r: any) => !r.id);
  if (updates.length) {
    const { error } = await supabase.from('debtor_records').upsert(updates, { onConflict: 'id' });
    if (error) return { debtors: [], billings: [], error: error.message };
  }
  if (inserts.length) {
    const { error } = await supabase.from('debtor_records').insert(inserts);
    if (error) return { debtors: [], billings: [], error: error.message };
  }

  if (billings.length) {
    // office_billings_external_id_key is a partial unique index (WHERE external_id IS NOT NULL),
    // which PostgREST ON CONFLICT cannot infer. Match existing external_ids explicitly.
    const { data: existingBillings, error: bReadErr } = await fetchAllRows((from, to) =>
      supabase.from('office_billings').select('id, external_id').not('external_id', 'is', null).order('id').range(from, to)
    );
    if (bReadErr) return { debtors: [], billings: [], error: bReadErr.message };
    const billingIdByExt = new Map(
      (existingBillings || []).map((r: any) => [String(r.external_id), r.id])
    );

    const billingUpdates: any[] = [];
    const billingInserts: any[] = [];
    for (const b of billings) {
      const payload = {
        external_id: b.id,
        serial_no: b.serialNo,
        date: b.date || null,
        client_name: b.clientName,
        nature_of_service: b.natureOfService || '',
        filing_month: b.filingMonth || '',
        professional_income: b.professionalIncome || 0,
        oop_expenses: b.oopExpenses || 0,
        rcm: b.rcm || 0,
        tax_amount: b.taxAmount || 0,
        billing_status: b.billingStatus || '',
        invoice_number: b.invoiceNumber || '',
        period: b.period || '',
        user_name: b.user || '',
      };
      const existingId = b.id ? billingIdByExt.get(b.id) : undefined;
      if (existingId) billingUpdates.push({ id: existingId, ...payload });
      else billingInserts.push(payload);
    }
    if (billingUpdates.length) {
      const { error } = await supabase.from('office_billings').upsert(billingUpdates, { onConflict: 'id' });
      if (error) return { debtors: [], billings: [], error: error.message };
    }
    if (billingInserts.length) {
      const { error } = await supabase.from('office_billings').insert(billingInserts);
      if (error) return { debtors: [], billings: [], error: error.message };
    }
  }

  const [freshDebtors, freshBillings] = await Promise.all([fetchDebtorsFromDb(), fetchBillingsFromDb()]);
  return { debtors: freshDebtors, billings: freshBillings };
};

// ------------------------------------------------------------- billing register

export const fetchBillingsFromDb = async (): Promise<OfficeBillingEntry[]> => {
  if (!isSupabaseConfigured()) return readLocalList(BILLINGS_LOCAL_KEY, SAMPLE_BILLINGS);
  try {
    const { data, error } = await fetchAllRows((from, to) =>
      supabase
        .from('office_billings')
        .select('*')
        .order('period', { ascending: false })
        .order('serial_no', { ascending: true })
        .order('id', { ascending: true })
        .range(from, to)
    );
    if (error) {
      throw new Error(error?.message || 'Could not load invoices.');
    }
    return data.map((r: any) => ({
      id: r.id,
      serialNo: r.serial_no,
      date: r.date || '',
      clientId: r.client_id || undefined,
      debtorId: r.debtor_id || undefined,
      clientName: r.client_name,
      natureOfService: r.nature_of_service || '',
      filingMonth: r.filing_month || '',
      professionalIncome: Number(r.professional_income) || 0,
      oopExpenses: Number(r.oop_expenses) || 0,
      rcm: Number(r.rcm) || undefined,
      taxAmount: Number(r.tax_amount) || undefined,
      advanceReceived: Number(r.advance_received) || undefined,
      advanceBooked: r.advance_booked === null || r.advance_booked === undefined ? undefined : Number(r.advance_booked),
      previousOutstanding: Number(r.previous_outstanding) || undefined,
      receivedAmount: r.received_amount !== undefined && r.received_amount !== null ? Number(r.received_amount) : undefined,
      billingStatus: r.billing_status || '',
      paymentMode: r.payment_mode || undefined,
      bankAccount: r.bank_account || undefined,
      paymentRef: r.payment_ref || undefined,
      paidDate: r.paid_date || undefined,
      invoiceNumber: r.invoice_number || '',
      period: r.period || '',
      user: r.user_name || '',
      lineItems: Array.isArray(r.line_items) && r.line_items.length > 0 ? r.line_items : undefined,
      oneDriveSynced: Boolean(r.onedrive_synced),
      oneDriveUrl: r.onedrive_url || undefined,
      oneDriveSyncedAt: r.onedrive_synced_at || undefined,
    }));
  } catch (err) {
    console.error('Fetch billings error:', err);
    throw err;
  }
};

export const INVOICE_NUMBER_TAKEN = 'INVOICE_NUMBER_TAKEN';

/**
 * Saves an invoice. `isNew` never touches an existing row: if somebody else has just used the
 * number, nothing is written and `nextNumber` holds the next free one. `restore` puts back an
 * invoice from a backup under its own id. Changes to money go through `saveMoney`.
 */
export const saveBillingToDb = async (
  entry: OfficeBillingEntry,
  options: { isNew?: boolean; restore?: boolean } = {}
): Promise<{ id?: string; error?: string; nextNumber?: string }> => {
  if (!isSupabaseConfigured()) {
    const list = readLocalList(BILLINGS_LOCAL_KEY, SAMPLE_BILLINGS);
    const exists = list.some((b) => (entry.id && b.id === entry.id) || (entry.invoiceNumber && b.invoiceNumber === entry.invoiceNumber));
    const next = exists
      ? list.map((b) => ((entry.id && b.id === entry.id) || (entry.invoiceNumber && b.invoiceNumber === entry.invoiceNumber) ? entry : b))
      : [entry, ...list];
    writeLocalList(BILLINGS_LOCAL_KEY, next);
    return { id: entry.id };
  }

  const baseFields = {
    date: entry.date || null,
    client_name: entry.clientName,
    nature_of_service: entry.natureOfService,
    filing_month: entry.filingMonth || '',
    professional_income: entry.professionalIncome,
    oop_expenses: entry.oopExpenses || 0,
    rcm: entry.rcm || 0,
    tax_amount: entry.taxAmount || 0,
    billing_status: entry.billingStatus || 'Billed',
    period: entry.period || '',
    user_name: entry.user || '',
  };

  const extendedFields = {
    ...baseFields,
    client_id: entry.clientId || null,
    debtor_id: entry.debtorId || null,
    advance_received: entry.advanceReceived || 0,
    ...(entry.advanceBooked === undefined ? {} : { advance_booked: entry.advanceBooked }),
    received_amount: entry.receivedAmount || 0,
    payment_mode: entry.paymentMode || '',
    bank_account: entry.bankAccount || '',
    payment_ref: entry.paymentRef || '',
    paid_date: entry.paidDate || null,
    line_items: entry.lineItems || [],
    onedrive_synced: Boolean(entry.oneDriveSynced),
    onedrive_url: entry.oneDriveUrl || '',
    onedrive_synced_at: entry.oneDriveSyncedAt || null,
    previous_outstanding: entry.previousOutstanding || 0,
  };
  // Used when migration 011 (previous_outstanding) has not been applied yet.
  const { previous_outstanding: _po, ...extendedWithoutOutstanding } = extendedFields;
  const isColumnError = isMissingColumnError;

  const numberTaken = async () => {
    const prefix = (entry.invoiceNumber || '').replace(/\d+$/, '');
    const { data } = await fetchAllRows((from, to) =>
      supabase.from('office_billings').select('invoice_number').like('invoice_number', `${escapeLikeExact(prefix)}%`).order('id').range(from, to)
    );
    return { error: INVOICE_NUMBER_TAKEN, nextNumber: nextInvoiceNumber(data.map((r: any) => r.invoice_number), prefix) };
  };

  let existingId: string | undefined = isUuid(entry.id) ? entry.id : undefined;
  if (options.isNew && entry.invoiceNumber) {
    const { data: taken, error: checkErr } = await supabase.from('office_billings').select('id').eq('invoice_number', entry.invoiceNumber).limit(1);
    if (checkErr) return { error: checkErr.message };
    if (taken && taken.length > 0) return numberTaken();
  } else if (!existingId && entry.invoiceNumber) {
    const { data: existing } = await supabase
      .from('office_billings')
      .select('id')
      .eq('invoice_number', entry.invoiceNumber)
      .maybeSingle();
    existingId = existing?.id;
  }

  if (existingId) {
    const updateInvNo = entry.invoiceNumber !== undefined ? { invoice_number: entry.invoiceNumber } : {};
    const update = supabase.from('office_billings').update({ ...extendedFields, ...updateInvNo }).eq('id', existingId);
    let { data: changed, error } = await update.select('id');
    if (!error && (!changed || changed.length === 0)) {
      if (!options.restore) return { error: NO_ROW_UPDATED };
      ({ error } = await supabase.from('office_billings').insert({ id: existingId, serial_no: entry.serialNo, ...extendedFields, ...updateInvNo }));
    }
    if (isColumnError(error)) {
      ({ error } = await supabase.from('office_billings').update({ ...extendedWithoutOutstanding, ...updateInvNo }).eq('id', existingId));
    }
    if (isColumnError(error)) {
      const fallback = await supabase.from('office_billings').update({ ...baseFields, ...updateInvNo }).eq('id', existingId);
      error = fallback.error;
    }
    return error ? { error: error.message } : { id: existingId };
  }

  const insertExtended = {
    serial_no: entry.serialNo,
    invoice_number: entry.invoiceNumber || '',
    ...extendedFields,
  };
  let { data: inserted, error } = await supabase.from('office_billings').insert(insertExtended).select('id').single();
  if (isColumnError(error)) {
    const { previous_outstanding: _p, ...insertWithoutOutstanding } = insertExtended;
    const retry = await supabase.from('office_billings').insert(insertWithoutOutstanding).select('id').single();
    inserted = retry.data;
    error = retry.error;
  }
  if (isColumnError(error)) {
    const fallback = await supabase
      .from('office_billings')
      .insert({ serial_no: entry.serialNo, invoice_number: entry.invoiceNumber || '', ...baseFields })
      .select('id')
      .single();
    inserted = fallback.data;
    error = fallback.error;
  }
  if (error?.code === '23505' && options.isNew) return numberTaken();
  return error ? { error: error.message } : { id: inserted?.id };
};

const FIGURES_CHANGED = 'someone else has just changed this invoice. Close this window and open it again to see the latest figures.';

const invoiceRow = (b: OfficeBillingEntry) => ({
  serial_no: b.serialNo || 0,
  invoice_number: b.invoiceNumber || '',
  date: b.date || null,
  client_name: b.clientName,
  nature_of_service: b.natureOfService || '',
  filing_month: b.filingMonth || '',
  professional_income: b.professionalIncome || 0,
  oop_expenses: b.oopExpenses || 0,
  rcm: b.rcm || 0,
  tax_amount: b.taxAmount || 0,
  billing_status: b.billingStatus || 'Billed',
  period: b.period || '',
  user_name: b.user || '',
  client_id: b.clientId || null,
  debtor_id: b.debtorId || null,
  advance_received: b.advanceReceived || 0,
  advance_booked: b.advanceBooked ?? null,
  received_amount: b.receivedAmount || 0,
  payment_mode: b.paymentMode || '',
  bank_account: b.bankAccount || '',
  payment_ref: b.paymentRef || '',
  paid_date: b.paidDate || null,
  line_items: b.lineItems || [],
  previous_outstanding: b.previousOutstanding || 0,
});

/** The figures this person was looking at; the save stops if the database now holds others. */
const invoiceSeen = (b: OfficeBillingEntry) => ({
  income: b.professionalIncome || 0,
  expenses: b.oopExpenses || 0,
  advance: b.advanceReceived || 0,
  received: b.receivedAmount || 0,
  status: b.billingStatus || '',
});

const inPaise = (b: OfficeBillingEntry): OfficeBillingEntry => {
  const r = (n?: number) => (n === undefined ? undefined : Math.round(n * 100) / 100);
  return { ...b, professionalIncome: r(b.professionalIncome) || 0, oopExpenses: r(b.oopExpenses), advanceReceived: r(b.advanceReceived), receivedAmount: r(b.receivedAmount) };
};

export interface MoneyPlan {
  /** The accounts as they should be, in the order they were given. */
  accounts: DebtorRecord[];
  /** `account` is the position of the account the invoice belongs to. */
  invoices?: { after: OfficeBillingEntry; before?: OfficeBillingEntry; account?: number }[];
  deletes?: OfficeBillingEntry[];
}

/**
 * Saves balances and invoices in one step (database function `save_money`): all of it or none.
 * `plan` works out the change on the newest copy of each account and is run again if somebody
 * else saves at the same moment, so no one's entry is lost. A save whose answer got lost on a bad
 * connection is repeated under the same id, which the database books only once.
 */
export const saveMoney = async (
  accounts: DebtorRecord[],
  plan: (fresh: DebtorRecord[]) => MoneyPlan
): Promise<{ accounts: DebtorRecord[]; invoices: OfficeBillingEntry[]; error?: string; nextNumber?: string }> => {
  const failed = (error: string, nextNumber?: string) => ({ accounts: [], invoices: [], error, nextNumber });

  if (!isSupabaseConfigured()) {
    const result = plan(accounts);
    const invoices = (result.invoices || []).map((i) => inPaise(i.account === undefined ? i.after : { ...i.after, debtorId: result.accounts[i.account].id }));
    const gone = new Set((result.deletes || []).map((b) => b.id));
    const savedAccounts = new Map(result.accounts.map((a) => [a.id, a]));
    const savedInvoices = new Map(invoices.map((b) => [b.id, b]));
    const oldAccounts = readLocalList<DebtorRecord>(DEBTORS_LOCAL_KEY, SAMPLE_DEBTORS).filter((a) => !savedAccounts.has(a.id));
    const oldInvoices = readLocalList<OfficeBillingEntry>(BILLINGS_LOCAL_KEY, SAMPLE_BILLINGS).filter((b) => !savedInvoices.has(b.id) && !gone.has(b.id));
    writeLocalList(DEBTORS_LOCAL_KEY, [...oldAccounts, ...result.accounts].sort((a, b) => a.sNo - b.sNo));
    writeLocalList(BILLINGS_LOCAL_KEY, [...invoices, ...oldInvoices]);
    return { accounts: result.accounts, invoices };
  }

  const newIds = new Map<string, string>();
  for (let attempt = 0; attempt < 6; attempt++) {
    const fresh: DebtorRecord[] = [];
    const seen: (string | null)[] = [];
    for (const account of accounts) {
      const find = supabase.from('debtor_records').select('*');
      const { data: row, error } = await (isUuid(account.id)
        ? find.eq('id', account.id)
        : find.ilike('client_name', escapeLikeExact(account.clientName.trim())).limit(1)
      ).maybeSingle();
      if (error) return failed(error.message);
      if (!row && isUuid(account.id)) return failed(`The account of ${account.clientName} no longer exists. Refresh the page.`);
      fresh.push(row ? mapDebtorRow(row, account.sNo) : account);
      seen.push(row ? row.updated_at : null);
    }

    const result = plan(fresh);
    const invoices = (result.invoices || []).map((i) => {
      let id = i.after.id || '';
      if (!i.before && !isUuid(id)) {
        if (!newIds.has(id)) newIds.set(id, crypto.randomUUID());
        id = newIds.get(id)!;
      }
      return { ...i, after: inPaise({ ...i.after, id }) };
    });
    const args = {
      p_id: crypto.randomUUID(),
      p_accounts: result.accounts.map((a, i) => {
        const { id, updated_at: _at, ...row } = debtorPayload(a) as Record<string, unknown>;
        return { id: id ?? null, seen: seen[i], row };
      }),
      p_invoices: invoices.map((i) => ({ id: i.after.id, account: i.account ?? null, seen: i.before ? invoiceSeen(i.before) : null, row: invoiceRow(i.after) })),
      p_deletes: (result.deletes || []).map((b) => ({ id: b.id, seen: invoiceSeen(b) })),
    };

    let { data, error } = await supabase.rpc('save_money', args);
    // No answer from the database (no error code): ask again with the same id.
    for (let retry = 0; error && !error.code && retry < 3; retry++) {
      await new Promise((r) => setTimeout(r, 700 * (retry + 1)));
      ({ data, error } = await supabase.rpc('save_money', args));
    }
    if (!error && data) {
      const savedAccounts = result.accounts.map((a, i) => ({ ...a, id: data.accounts[i] as string }));
      return {
        accounts: savedAccounts,
        invoices: invoices.map((i) => (i.account === undefined ? i.after : { ...i.after, debtorId: savedAccounts[i.account].id })),
      };
    }
    const message = error?.message || 'No answer from the database';
    if (message.includes('ACCOUNT_CHANGED')) continue;
    if (message.includes('INVOICE_CHANGED')) return failed(FIGURES_CHANGED);
    if (message.includes('INVOICE_NUMBER_TAKEN')) {
      const number = invoices.find((i) => !i.before)?.after.invoiceNumber || invoices[0]?.after.invoiceNumber || '';
      const prefix = number.replace(/\d+$/, '');
      const used = await fetchAllRows((from, to) =>
        supabase.from('office_billings').select('invoice_number').like('invoice_number', `${escapeLikeExact(prefix)}%`).order('id').range(from, to)
      );
      return failed(INVOICE_NUMBER_TAKEN, nextInvoiceNumber(used.data.map((x: any) => x.invoice_number), prefix));
    }
    return failed(error?.code ? message : 'No connection to the database. Check the internet, refresh the page and see whether it was saved before trying again.');
  }
  return failed('Several people are saving on this account at once. Please try again.');
};

export const deleteBillingFromDb = async (idOrInvoiceNo: string): Promise<{ error?: string }> => {
  if (!idOrInvoiceNo) return { error: 'Missing invoice identifier' };
  if (!isSupabaseConfigured()) {
    const list = readLocalList(BILLINGS_LOCAL_KEY, SAMPLE_BILLINGS);
    writeLocalList(BILLINGS_LOCAL_KEY, list.filter((b) => b.id !== idOrInvoiceNo && b.invoiceNumber !== idOrInvoiceNo));
    return {};
  }
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idOrInvoiceNo);
  const query = supabase.from('office_billings').delete({ count: 'exact' });
  const { error, count } = isUuid ? await query.eq('id', idOrInvoiceNo) : await query.eq('invoice_number', idOrInvoiceNo);
  if (error) return { error: error.message };
  return count === 0 ? { error: 'Nothing was deleted. Only administrators can delete invoices.' } : {};
};

// ---------------------------------------------------------------- GST returns

/** Recomputes days remaining and priority from the due date. */
export const withGstPriority = (item: GSTComplianceItem, dueSoonDays = 2): GSTComplianceItem => {
  if (item.arnNumber || item.filingStatus === 'Filed') return { ...item, priorityLevel: 'filed', filingStatus: 'Filed', daysRemaining: 0 };
  const days = /^\d{4}-\d{2}-\d{2}$/.test(item.dueDate) ? daysUntil(item.dueDate) : item.daysRemaining;
  const priorityLevel = days < 0 ? 'overdue' : days <= dueSoonDays ? 'due-2-days' : 'upcoming';
  return { ...item, daysRemaining: days, priorityLevel, filingStatus: days < 0 ? 'Overdue' : days <= dueSoonDays ? 'Due Soon' : item.filingStatus };
};

export const fetchGstReturnsFromDb = async (): Promise<GSTComplianceItem[]> => {
  if (!isSupabaseConfigured()) return readLocalList(GST_LOCAL_KEY, SAMPLE_GST_RETURNS).map((i) => withGstPriority(i));
  try {
    const { data, error } = await fetchAllRows((from, to) =>
      supabase
        .from('gst_returns')
        .select('*')
        .order('due_date', { ascending: true })
        .order('id', { ascending: true })
        .range(from, to)
    );
    if (error) {
      throw new Error(error?.message || 'Could not load GST returns.');
    }
    return data.map((r: any) =>
      withGstPriority({
        id: r.id,
        clientName: r.client_name,
        tradeName: r.trade_name || r.client_name,
        gstin: r.gstin || '',
        returnType: r.return_type,
        filingMonth: r.filing_month,
        dueDate: r.due_date,
        daysRemaining: 0,
        priorityLevel: 'upcoming',
        filingStatus: r.status === 'Filed' ? 'Filed' : 'In Progress',
        assignedStaff: r.assigned_staff || '',
        arnNumber: r.arn_number || undefined,
        filedDate: r.filed_date || undefined,
        phone: r.phone || '',
        taxPayable: Number(r.tax_payable) || 0,
      })
    );
  } catch (err) {
    console.error('Fetch GST returns error:', err);
    throw err;
  }
};

export const markGstFiledInDb = async (id: string, arn: string): Promise<{ error?: string }> => {
  const filedDate = localIsoDate();
  if (!isSupabaseConfigured()) {
    const list = readLocalList<GSTComplianceItem>(GST_LOCAL_KEY, SAMPLE_GST_RETURNS);
    writeLocalList(GST_LOCAL_KEY, list.map((i) => (i.id === id ? { ...i, arnNumber: arn, filedDate, filingStatus: 'Filed' } : i)));
    return {};
  }
  const { data: rows, error } = await supabase
    .from('gst_returns')
    .update({ status: 'Filed', arn_number: arn, filed_date: filedDate, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select('id');
  if (error) return { error: error.message };
  return rows && rows.length > 0 ? {} : { error: NO_ROW_UPDATED };
};

// ==============================================================================
// 7. CLIENT CALL DESK & TICKETS SYNC
// ==============================================================================

export const fetchTicketsFromDb = async (): Promise<StaffTicket[]> => {
  if (!isSupabaseConfigured()) {
    return readLocalListOrSeed('shameer_crm_tickets_local', SAMPLE_TICKETS);
  }

  try {
    const { data, error } = await fetchAllRows((from, to) =>
      supabase
        .from('tickets')
        .select('*, clients(trade_name)')
        .order('created_at', { ascending: false })
        .order('id', { ascending: true })
        .range(from, to)
    );

    if (error) {
      throw new Error(error?.message || 'Could not load calls.');
    }

    const mapped: StaffTicket[] = data.map((row: any) => ({
      id: row.id,
      ticketNo: row.ticket_no,
      clientId: row.client_id || '',
      clientName: row.client_name || '',
      tradeName: row.clients?.trade_name || row.client_name,
      callerName: row.caller_name || '',
      callerPhone: row.caller_phone || '',
      callType: row.call_type || 'Inbound Phone Call',
      subject: row.subject || '',
      description: row.description || '',
      category: row.category,
      priority: row.priority,
      status: row.status as TicketStatus,
      loggedByStaffId: row.logged_by_staff_id || '',
      loggedAt: row.created_at ? new Date(row.created_at).toLocaleDateString('en-IN', { month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : 'Today',
      assignedStaffId: row.assigned_staff_id,
      assignedAt: row.assigned_at,
      resolvedAt: row.resolved_at,
      resolutionNotes: row.resolution_notes
    }));

    cache.setItem('shameer_crm_tickets_local', JSON.stringify(mapped));
    return mapped;
  } catch (err) {
    console.error('Fetch tickets error:', err);
    throw err;
  }
};

export const saveTicketToDb = async (ticket: StaffTicket): Promise<{ success: boolean; id?: string; ticketNo?: string; error?: string }> => {
  try {
    const local = cache.getItem('shameer_crm_tickets_local');
    const existing: StaffTicket[] = local ? JSON.parse(local) : SAMPLE_TICKETS;
    const updated = [ticket, ...existing.filter(t => t.id !== ticket.id)];
    cache.setItem('shameer_crm_tickets_local', JSON.stringify(updated));

    let persistedId: string | undefined = isUuid(ticket.id) ? ticket.id : undefined;
    let ticketNo = ticket.ticketNo;

    if (isSupabaseConfigured()) {
      const clientUuid = isUuid(ticket.clientId) ? ticket.clientId : null;
      const staffUuid = staffIdOrNull(ticket.assignedStaffId);
      const loggedByUuid = staffIdOrNull(ticket.loggedByStaffId);

      const dbPayload = {
        ticket_no: ticket.ticketNo,
        client_id: clientUuid,
        client_name: ticket.clientName,
        caller_name: ticket.callerName,
        caller_phone: ticket.callerPhone,
        call_type: ticket.callType,
        subject: ticket.subject,
        description: ticket.description,
        category: ticket.category,
        priority: ticket.priority,
        status: ticket.status,
        logged_by_staff_id: loggedByUuid,
        assigned_staff_id: staffUuid,
        assigned_at: ticket.assignedAt ? new Date().toISOString() : null,
        updated_at: new Date().toISOString()
      };

      for (let attempt = 0; ; attempt++) {
        const { data: inserted, error } = await supabase
          .from('tickets')
          .upsert([withStoredId({ ...dbPayload, ticket_no: ticketNo }, ticket.id)], { onConflict: 'id' })
          .select('id')
          .single();
        if (!error) {
          persistedId = inserted?.id || persistedId;
          break;
        }
        // Someone else logged a call with this number a moment ago: take the next one.
        if (error.code !== '23505' || attempt >= 4) return { success: false, error: error.message };
        ticketNo = await nextStoredNumber('tickets', 'ticket_no', 'TK-', 4);
      }
    }

    return { success: true, id: persistedId, ticketNo };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
};

export const updateTicketInDb = async (
  ticketId: string, 
  updates: Partial<StaffTicket>
): Promise<{ success: boolean; error?: string }> => {
  try {
    const local = cache.getItem('shameer_crm_tickets_local');
    if (local) {
      const parsed: StaffTicket[] = JSON.parse(local);
      const updated = parsed.map(t => t.id === ticketId ? { ...t, ...updates } : t);
      cache.setItem('shameer_crm_tickets_local', JSON.stringify(updated));
    }

    if (isSupabaseConfigured()) {
      if (!isUuid(ticketId)) return { success: false, error: NOT_SAVED_YET };
      const dbUpdates: Record<string, any> = { updated_at: new Date().toISOString() };
      if (updates.status) dbUpdates.status = updates.status;
      if (updates.status && updates.status !== 'Resolved') dbUpdates.resolved_at = null;
      if (updates.assignedStaffId) dbUpdates.assigned_staff_id = staffIdOrNull(updates.assignedStaffId);
      if (updates.assignedAt) dbUpdates.assigned_at = new Date().toISOString();
      if (updates.resolvedAt) dbUpdates.resolved_at = new Date().toISOString();
      if (updates.resolutionNotes) dbUpdates.resolution_notes = updates.resolutionNotes;
      if (updates.callerName !== undefined) dbUpdates.caller_name = updates.callerName;
      if (updates.callerPhone !== undefined) dbUpdates.caller_phone = updates.callerPhone;
      if (updates.subject !== undefined) dbUpdates.subject = updates.subject;
      if (updates.description !== undefined) dbUpdates.description = updates.description;
      if (updates.category !== undefined) dbUpdates.category = updates.category;
      if (updates.priority !== undefined) dbUpdates.priority = updates.priority;

      const { data: rows, error } = await supabase.from('tickets').update(dbUpdates).eq('id', ticketId).select('id');
      if (error) return { success: false, error: error.message };
      if (!rows || rows.length === 0) return { success: false, error: NO_ROW_UPDATED };
    }

    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
};

// ==============================================================================
// 8. ACTIVITY LOG & AUDIT TRAIL SYNC
// ==============================================================================

export const fetchActivityLogsFromDb = async (): Promise<ActivityLog[]> => {
  if (!isSupabaseConfigured()) {
    return readLocalListOrSeed('shameer_crm_activity_logs_local', SAMPLE_ACTIVITY_LOGS);
  }

  try {
    const { data, error } = await supabase
      .from('activity_logs')
      .select('*')
      .order('timestamp', { ascending: false })
      .limit(500);

    if (error || !data) {
      console.error('Load failed (shameer_crm_activity_logs_local):', error?.message);
      return [];
    }

    const mapped: ActivityLog[] = data.map((row: any) => ({
      id: row.id,
      rawTimestamp: row.timestamp,
      timestamp: new Date(row.timestamp).toLocaleString('en-IN', {
        timeZone: 'Asia/Kolkata',
        year: 'numeric',
        month: 'short',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      }),
      userName: row.user_name,
      userRole: row.user_role as UserRole,
      action: row.action,
      details: row.details,
      clientName: row.client_name || undefined,
      category: row.category,
    }));

    cache.setItem('shameer_crm_activity_logs_local', JSON.stringify(mapped.slice(0, 100)));
    return mapped;
  } catch (err) {
    console.error('Fetch activity logs error:', err);
    return [];
  }
};

export const saveActivityLogToDb = async (log: ActivityLog): Promise<{ success: boolean; error?: string }> => {
  try {
    const local = cache.getItem('shameer_crm_activity_logs_local');
    const existing: ActivityLog[] = local ? JSON.parse(local) : SAMPLE_ACTIVITY_LOGS;
    const updated = [log, ...existing].slice(0, 100);
    cache.setItem('shameer_crm_activity_logs_local', JSON.stringify(updated));

    if (isSupabaseConfigured()) {
      const dbPayload = {
        user_name: log.userName,
        user_role: log.userRole,
        action: log.action,
        details: log.details,
        client_name: log.clientName || null,
        category: log.category,
        timestamp: new Date().toISOString()
      };

      const { error } = await supabase.from('activity_logs').insert([dbPayload]);
      if (error) {
        console.warn('Supabase activity log save notice:', error.message);
        return { success: false, error: error.message };
      }
    }

    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
};

/**
 * Deletes audit trail entries older than `months` (default 6 months) to keep
 * database storage lean while preserving recent history.
 */
export const pruneOldActivityLogsInDb = async (months = 6): Promise<{ deletedCount: number; error?: string }> => {
  const cutoff = new Date();
  cutoff.setMonth(cutoff.getMonth() - months);
  const cutoffIso = cutoff.toISOString();

  try {
    const localRaw = cache.getItem('shameer_crm_activity_logs_local');
    if (localRaw) {
      const existing: ActivityLog[] = JSON.parse(localRaw);
      const kept = existing.filter((l) => !l.rawTimestamp || l.rawTimestamp >= cutoffIso);
      cache.setItem('shameer_crm_activity_logs_local', JSON.stringify(kept));
    }
  } catch {}

  if (!isSupabaseConfigured()) return { deletedCount: 0 };

  const { error, count } = await supabase
    .from('activity_logs')
    .delete({ count: 'exact' })
    .lt('timestamp', cutoffIso);

  if (error) return { deletedCount: 0, error: error.message };
  return { deletedCount: count || 0 };
};

// ==============================================================================
// 9. CLOUD HEALTH & MASTER DATA SYNC SEEDER
// ==============================================================================

export interface SupabaseHealthReport {
  isConfigured: boolean;
  canConnect: boolean;
  tableCounts: Record<string, number>;
  rlsBlocked: boolean;
  message: string;
}

export const checkSupabaseHealth = async (): Promise<SupabaseHealthReport> => {
  if (!isSupabaseConfigured()) {
    return {
      isConfigured: false,
      canConnect: false,
      tableCounts: {},
      rlsBlocked: false,
      message: 'Supabase URL or Anon key is not set.'
    };
  }

  const report: SupabaseHealthReport = {
    isConfigured: true,
    canConnect: false,
    tableCounts: {},
    rlsBlocked: false,
    message: ''
  };

  try {
    const tables = ['profiles', 'clients', 'tasks', 'itr_filings', 'debtor_records', 'tickets', 'activity_logs', 'practice_configs'];
    let anySuccess = false;
    let rlsTriggered = false;

    for (const t of tables) {
      const { count, error } = await supabase.from(t).select('*', { count: 'exact', head: true });
      if (!error) {
        anySuccess = true;
        report.tableCounts[t] = count || 0;
      } else {
        report.tableCounts[t] = 0;
        if (error.code === '42501' || error.message?.includes('security policy')) {
          rlsTriggered = true;
        }
      }
    }

    report.canConnect = anySuccess;
    report.rlsBlocked = rlsTriggered;
    report.message = anySuccess 
      ? 'Supabase PostgreSQL live instance connected.' 
      : 'Could not access Supabase tables. Run enable_crm_sync.sql in Supabase SQL editor.';
    return report;
  } catch (err: any) {
    report.message = err.message || 'Connection failed.';
    return report;
  }
};

// ==============================================================================
// DELETE (administrators only — enforced by Row Level Security in the database)
// ==============================================================================

type DeletableTable = 'clients' | 'tasks' | 'itr_filings' | 'tickets' | 'debtor_records';

const deleteRow = async (table: DeletableTable, id: string): Promise<{ error?: string }> => {
  if (!isSupabaseConfigured() || !isUuid(id)) return {};
  const { error, count } = await supabase.from(table).delete({ count: 'exact' }).eq('id', id);
  if (error) return { error: error.message };
  if (count === 0) return { error: 'Nothing was deleted. Only administrators can delete records.' };
  return {};
};

export const deleteClientFromDb = (id: string) => deleteRow('clients', id);
export const deleteTaskFromDb = (id: string) => deleteRow('tasks', id);
export const deleteItrFilingFromDb = (id: string) => deleteRow('itr_filings', id);
export const deleteTicketFromDb = (id: string) => deleteRow('tickets', id);
export const deleteDebtorFromDb = (id: string) => deleteRow('debtor_records', id);

// ==============================================================================
// 9. MASTER DATA RECURRING REGISTERS
// ==============================================================================

const MASTER_DATA_LOCAL_KEY = 'shameer_crm_master_data_local';

const mapMasterRecordToRow = (r: MasterDataRecord) => ({
  id: r.id,
  category: r.category,
  client_name: r.clientName,
  legal_constitution: r.legalConstitution || '',
  itr_type: r.itrType || '',
  username: r.username || '',
  // Sent only when one was typed or imported; the database moves it into the password vault.
  ...(r.password ? { password: r.password } : {}),
  email: r.email || '',
  reference: r.reference || '',
  nature_of_service: r.natureOfService || '',
  effective_from: r.effectiveFrom,
  removed_from: r.removedFrom || null,
  period_values: r.periodValues || {},
  updated_at: r.updatedAt || new Date().toISOString(),
});

const mapRowToMasterRecord = (row: any): MasterDataRecord => ({
  id: row.id,
  category: row.category,
  clientName: row.client_name,
  legalConstitution: row.legal_constitution || '',
  itrType: row.itr_type || undefined,
  username: row.username || undefined,
  email: row.email || undefined,
  reference: row.reference || undefined,
  natureOfService: row.nature_of_service || undefined,
  effectiveFrom: row.effective_from,
  removedFrom: row.removed_from || undefined,
  periodValues: row.period_values || {},
  updatedAt: row.updated_at || undefined,
});

const readMasterLocal = (): MasterDataRecord[] => {
  try {
    const raw = cache.getItem(MASTER_DATA_LOCAL_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
};

const writeMasterLocal = (records: MasterDataRecord[]) => {
  try {
    cache.setItem(MASTER_DATA_LOCAL_KEY, JSON.stringify(records));
  } catch {}
};

export const fetchMasterDataFromDb = async (): Promise<MasterDataRecord[]> => {
  if (!isSupabaseConfigured()) return readMasterLocal();
  try {
    const { data, error } = await fetchAllRows((from, to) =>
      supabase
        .from('master_data_records')
        .select('*')
        .order('client_name', { ascending: true })
        .order('id', { ascending: true })
        .range(from, to)
    );
    if (error) {
      throw new Error(error?.message || 'Could not load Master Data.');
    }
    const mapped = data.map(mapRowToMasterRecord);
    return mapped;
  } catch (err) {
    console.error('Fetch Master Data error:', err);
    throw err;
  }
};

/** Writes one person's edit onto the newest copy of the row, so a colleague's edit of the same client is kept. */
const saveMasterChange = async (record: MasterDataRecord, before: MasterDataRecord, newPeriod = false): Promise<{ error?: string; saved?: MasterDataRecord }> => {
  for (let attempt = 0; attempt < 5; attempt++) {
    const { data: row, error: readErr } = await supabase.from('master_data_records').select('*').eq('id', record.id).maybeSingle();
    if (readErr) return { error: readErr.message };
    if (!row) return { error: 'This client was removed from Master Data by someone else. Refresh the page.' };
    const merged = mergeMasterChange(before, record, mapRowToMasterRecord(row), newPeriod);
    const save = supabase
      .from('master_data_records')
      .update({ ...mapMasterRecordToRow(merged), updated_at: new Date().toISOString() })
      .eq('id', record.id);
    const { data: rows, error } = await (row.updated_at ? save.eq('updated_at', row.updated_at) : save).select('id');
    if (error) return { error: error.message };
    if (rows && rows.length > 0) return { saved: { ...merged, password: undefined } };
  }
  return { error: 'Someone else is editing this client. Refresh the page and try again.' };
};

/** Saves edits to clients already in Master Data, ten at a time. `newPeriod` only adds a month that is not there yet. */
export const saveMasterDataChanges = async (records: MasterDataRecord[], before: MasterDataRecord[], newPeriod = false): Promise<{ error?: string }> => {
  if (!isSupabaseConfigured()) return bulkSaveMasterDataToDb(records);
  const old = new Map(before.map((x) => [x.id, x]));
  const known = records.filter((x) => old.has(x.id));
  const fresh = records.filter((x) => !old.has(x.id));
  for (let i = 0; i < known.length; i += 10) {
    const part = await Promise.all(known.slice(i, i + 10).map((x) => saveMasterChange(x, old.get(x.id)!, newPeriod)));
    const failed = part.find((p) => p.error);
    if (failed) return { error: failed.error };
  }
  return bulkSaveMasterDataToDb(fresh);
};

export const saveMasterDataRecordToDb = async (record: MasterDataRecord, before?: MasterDataRecord): Promise<{ error?: string; saved?: MasterDataRecord }> => {
  const local = readMasterLocal();
  const idx = local.findIndex((x) => x.id === record.id);
  const nextLocal = idx >= 0 ? local.map((x, i) => (i === idx ? record : x)) : [...local, record];
  writeMasterLocal(nextLocal);

  if (!isSupabaseConfigured()) return {};
  if (before) return saveMasterChange(record, before);
  const { error } = await supabase.from('master_data_records').insert(mapMasterRecordToRow(record));
  return error ? { error: error.message } : {};
};

export const bulkSaveMasterDataToDb = async (records: MasterDataRecord[]): Promise<{ error?: string }> => {
  if (records.length === 0) return {};
  const local = readMasterLocal();
  const map = new Map(local.map((x) => [x.id, x]));
  for (const r of records) map.set(r.id, r);
  writeMasterLocal(Array.from(map.values()));

  if (!isSupabaseConfigured()) return {};
  // Rows with and without a password go separately: in one batch the missing ones would be blanked.
  for (const group of [records.filter((r) => r.password), records.filter((r) => !r.password)]) {
    if (group.length === 0) continue;
    const { error } = await supabase.from('master_data_records').upsert(group.map(mapMasterRecordToRow), { onConflict: 'id' });
    if (error) return { error: error.message };
  }
  return {};
};

export const deleteMasterDataRecordFromDb = async (id: string): Promise<{ error?: string }> => {
  writeMasterLocal(readMasterLocal().filter((x) => x.id !== id));
  if (!isSupabaseConfigured()) return {};
  const { error, count } = await supabase.from('master_data_records').delete({ count: 'exact' }).eq('id', id);
  if (error) return { error: error.message };
  return count === 0 ? { error: 'Nothing was deleted. Only administrators can delete records.' } : {};
};

/** Clears data copies that older versions of the CRM left in this browser (they included passwords). */
export const clearOldDataCopies = () => {
  if (!isSupabaseConfigured()) return;
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith('shameer_crm_') || ['sa_crm_debtors', 'sa_crm_billings', 'sa_crm_gst_returns'].includes(key)) localStorage.removeItem(key);
    }
  } catch {
    /* storage unavailable */
  }
};

/**
 * Removes locally cached copies of firm data (clients, tasks, fees, logs…).
 * Called on sign-out so nothing remains in the browser of a shared office computer.
 * Theme and settings caches are kept.
 */
export const clearLocalDataCache = () => {
  try {
    const keep = new Set(['sa_crm_preferences', 'sa_crm_firm_profile', 'sa_crm_whatsapp_templates', 'crm-active-theme']);
    for (const key of Object.keys(localStorage)) {
      if ((key.startsWith('shameer_crm_') || key.startsWith('sa_crm_') || key === 'sa_debtor_excluded_clients' || key.startsWith('inv_meta_') || key.startsWith('inv_lines_')) && !keep.has(key)) localStorage.removeItem(key);
    }
  } catch {
    /* storage unavailable */
  }
};

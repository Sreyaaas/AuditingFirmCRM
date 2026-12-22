import { supabase, isSupabaseConfigured } from './supabaseClient';
import {
  Client,
  DebtorRecord,
  GSTComplianceItem,
  ITRFiling,
  MasterDataRecord,
  MonthlyTask,
  OfficeBillingEntry,
  StaffTicket,
} from '../types/crm';
import {
  bulkSaveMasterDataToDb,
  saveBillingToDb,
  saveClientToDb,
  saveDebtorToDb,
  saveItrFilingToDb,
  saveTaskToDb,
  saveTicketToDb,
} from './dbSyncService';
import { AppPreferences, FirmProfileSettings, WhatsAppTemplateSettings, saveSharedSetting } from './firmConfigService';

export type BackupType = 'auto-weekly' | 'manual' | 'pre-restore';

export interface DbBackupSummary {
  id: string;
  label: string;
  backupType: BackupType;
  createdBy: string;
  rowCounts: Record<string, number>;
  sizeBytes: number;
  createdAt: string;
}

export interface ParsedBackup {
  source: 'app-json' | 'db-snapshot';
  exportedAt: string;
  firm?: string;
  counts: {
    clients: number;
    tasks: number;
    itrFilings: number;
    gstReturns: number;
    debtors: number;
    billings: number;
    masterData: number;
    calls: number;
    settings: boolean;
  };
  raw: any;
}

export interface RestoreResult {
  restored: Record<string, number>;
  preRestoreBackup?: DbBackupSummary;
  errors: string[];
}

const mapSummary = (r: any): DbBackupSummary => ({
  id: r.id,
  label: r.label || 'Backup',
  backupType: (r.backup_type as BackupType) || 'manual',
  createdBy: r.created_by || 'Admin',
  rowCounts: (r.row_counts && typeof r.row_counts === 'object' ? r.row_counts : {}) as Record<string, number>,
  sizeBytes: Number(r.size_bytes) || 0,
  createdAt: r.created_at,
});

export const formatBytes = (bytes: number): string => {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
};

export const fetchDbBackups = async (): Promise<{ backups: DbBackupSummary[]; error?: string }> => {
  if (!isSupabaseConfigured()) return { backups: [] };
  try {
    const { data, error } = await supabase
      .from('crm_backups')
      .select('id, label, backup_type, created_by, row_counts, size_bytes, created_at')
      .order('created_at', { ascending: false })
      .limit(20);
    if (error) return { backups: [], error: error.message };
    return { backups: (data || []).map(mapSummary) };
  } catch (err: any) {
    return { backups: [], error: err?.message || 'Could not load backups' };
  }
};

export const fetchDbBackupPayload = async (id: string): Promise<{ payload?: any; summary?: DbBackupSummary; error?: string }> => {
  if (!isSupabaseConfigured()) return { error: 'Database is not connected.' };
  const { data, error } = await supabase
    .from('crm_backups')
    .select('id, label, backup_type, created_by, row_counts, size_bytes, created_at, payload')
    .eq('id', id)
    .single();
  if (error || !data) return { error: error?.message || 'Backup not found.' };
  return { payload: data.payload, summary: mapSummary(data) };
};

export const takeDbBackup = async (
  type: BackupType = 'manual',
  label = ''
): Promise<{ backup?: DbBackupSummary; error?: string }> => {
  if (!isSupabaseConfigured()) return { error: 'Database backups require a connected Supabase database.' };
  try {
    const { data, error } = await supabase.rpc('take_crm_backup', {
      p_type: type,
      p_label: label,
    });
    if (error) return { error: error.message };
    const row = Array.isArray(data) ? data[0] : data;
    return row ? { backup: mapSummary(row) } : { error: 'Backup did not return a snapshot record.' };
  } catch (err: any) {
    return { error: err?.message || 'Failed to create backup' };
  }
};

export const deleteDbBackup = async (id: string): Promise<{ error?: string }> => {
  if (!isSupabaseConfigured()) return { error: 'Database is not connected.' };
  const { error } = await supabase.from('crm_backups').delete().eq('id', id);
  return error ? { error: error.message } : {};
};

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Silently takes a weekly snapshot in Supabase when an admin opens the app
 * and the newest snapshot is missing or at least 7 days old.
 */
export const ensureWeeklyDbBackup = async (): Promise<DbBackupSummary | null> => {
  if (!isSupabaseConfigured()) return null;
  try {
    const { data, error } = await supabase
      .from('crm_backups')
      .select('id, created_at')
      .order('created_at', { ascending: false })
      .limit(1);
    if (error) return null;
    const latest = data?.[0];
    if (latest?.created_at && Date.now() - new Date(latest.created_at).getTime() < WEEK_MS) {
      return null;
    }
    const created = await takeDbBackup('auto-weekly');
    return created.backup || null;
  } catch {
    return null;
  }
};

export const downloadJsonObject = (data: unknown, filename: string): number => {
  const json = JSON.stringify(data, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  return blob.size;
};

/** Validates and summarizes either a local Settings JSON export or an in-DB snapshot payload. */
export const parseFullBackupObject = (raw: any): { parsed?: ParsedBackup; error?: string } => {
  if (!raw || typeof raw !== 'object') {
    return { error: 'Invalid backup file: expected a JSON object.' };
  }

  const isDbSnapshot =
    raw.source === 'db-snapshot' ||
    Array.isArray(raw.debtor_records) ||
    Array.isArray(raw.office_billings) ||
    Array.isArray(raw.master_data_records);

  if (isDbSnapshot) {
    const clients = Array.isArray(raw.clients) ? raw.clients : [];
    const tasks = Array.isArray(raw.tasks) ? raw.tasks : [];
    const itrFilings = Array.isArray(raw.itr_filings) ? raw.itr_filings : [];
    const gstReturns = Array.isArray(raw.gst_returns) ? raw.gst_returns : [];
    const debtors = Array.isArray(raw.debtor_records) ? raw.debtor_records : [];
    const billings = Array.isArray(raw.office_billings) ? raw.office_billings : [];
    const masterData = Array.isArray(raw.master_data_records) ? raw.master_data_records : [];
    const calls = Array.isArray(raw.tickets) ? raw.tickets : [];
    const hasSettings = Array.isArray(raw.app_settings) && raw.app_settings.length > 0;
    const total = clients.length + tasks.length + itrFilings.length + gstReturns.length + debtors.length + billings.length + masterData.length + calls.length;
    if (total === 0 && !hasSettings) return { error: 'This backup snapshot contains no CRM records.' };
    return {
      parsed: {
        source: 'db-snapshot',
        exportedAt: raw.exportedAt || new Date().toISOString(),
        firm: raw.firm || 'Shameer & Associates',
        counts: {
          clients: clients.length,
          tasks: tasks.length,
          itrFilings: itrFilings.length,
          gstReturns: gstReturns.length,
          debtors: debtors.length,
          billings: billings.length,
          masterData: masterData.length,
          calls: calls.length,
          settings: hasSettings,
        },
        raw,
      },
    };
  }

  const clients = Array.isArray(raw.clients) ? raw.clients : [];
  const tasks = Array.isArray(raw.monthlyTasks) ? raw.monthlyTasks : [];
  const itrFilings = Array.isArray(raw.itrFilings) ? raw.itrFilings : [];
  const gstReturns = Array.isArray(raw.gstReturns) ? raw.gstReturns : [];
  const debtors = Array.isArray(raw.debtors) ? raw.debtors : [];
  const billings = Array.isArray(raw.billings) ? raw.billings : [];
  const masterData = Array.isArray(raw.masterData) ? raw.masterData : [];
  const calls = Array.isArray(raw.calls) ? raw.calls : [];
  const hasSettings = Boolean(raw.settings && typeof raw.settings === 'object');
  const total = clients.length + tasks.length + itrFilings.length + gstReturns.length + debtors.length + billings.length + masterData.length + calls.length;

  if (total === 0 && !hasSettings) {
    return { error: 'This JSON file does not look like a Shameer & Associates CRM backup.' };
  }

  return {
    parsed: {
      source: 'app-json',
      exportedAt: raw.exportedAt || new Date().toISOString(),
      firm: raw.firm,
      counts: {
        clients: clients.length,
        tasks: tasks.length,
        itrFilings: itrFilings.length,
        gstReturns: gstReturns.length,
        debtors: debtors.length,
        billings: billings.length,
        masterData: masterData.length,
        calls: calls.length,
        settings: hasSettings,
      },
      raw,
    },
  };
};

export const parseFullBackupJson = (text: string): { parsed?: ParsedBackup; error?: string } => {
  try {
    return parseFullBackupObject(JSON.parse(text));
  } catch {
    return { error: 'Could not read JSON file. Please pick a valid .json backup exported from this CRM.' };
  }
};

const chunk = <T,>(arr: T[], size = 100): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
};

/**
 * Non-destructive restore: merges/upserts records by primary key / business key.
 * Never wipes existing live rows that are absent from the backup file.
 * Always creates an automatic `pre-restore` DB snapshot first when connected.
 */
export const restoreFullBackup = async (parsed: ParsedBackup): Promise<RestoreResult> => {
  const restored: Record<string, number> = {};
  const errors: string[] = [];
  let preRestoreBackup: DbBackupSummary | undefined;

  if (isSupabaseConfigured()) {
    const snap = await takeDbBackup('pre-restore');
    if (snap.backup) preRestoreBackup = snap.backup;
    // Without a copy of today's data a wrong file could not be undone.
    else return { restored, errors: [`Nothing was restored, because today's data could not be backed up first (${snap.error || 'no answer'})`] };
  }

  if (parsed.source === 'db-snapshot' && isSupabaseConfigured()) {
    const tableOrder: { key: string; table: string; conflict: string; label: string }[] = [
      { key: 'clients', table: 'clients', conflict: 'id', label: 'Clients' },
      { key: 'tasks', table: 'tasks', conflict: 'id', label: 'Tasks' },
      { key: 'itr_filings', table: 'itr_filings', conflict: 'id', label: 'ITR returns' },
      { key: 'gst_returns', table: 'gst_returns', conflict: 'id', label: 'GST returns' },
      { key: 'debtor_records', table: 'debtor_records', conflict: 'id', label: 'Debtors' },
      { key: 'office_billings', table: 'office_billings', conflict: 'id', label: 'Invoices' },
      { key: 'master_data_records', table: 'master_data_records', conflict: 'id', label: 'Master Data' },
      { key: 'tickets', table: 'tickets', conflict: 'id', label: 'Calls' },
      { key: 'dsc_records', table: 'dsc_records', conflict: 'id', label: 'DSCs' },
      { key: 'practice_configs', table: 'practice_configs', conflict: 'id', label: 'Lists' },
      { key: 'app_settings', table: 'app_settings', conflict: 'key', label: 'Settings' },
    ];

    for (const spec of tableOrder) {
      const rows = Array.isArray(parsed.raw[spec.key]) ? parsed.raw[spec.key] : [];
      if (rows.length === 0) continue;
      let count = 0;
      for (const batch of chunk(rows, 100)) {
        const { error } = await supabase.from(spec.table).upsert(batch, { onConflict: spec.conflict });
        if (error) {
          errors.push(`${spec.label}: ${error.message}`);
          break;
        }
        count += batch.length;
      }
      if (count > 0) restored[spec.label] = count;
    }
    // Logins stay encrypted in the backup; the database checks they open with its own key.
    const logins = Array.isArray(parsed.raw.portal_credentials) ? parsed.raw.portal_credentials : [];
    if (logins.length > 0) {
      const { data, error } = await supabase.rpc('credential_restore', { p_rows: logins });
      if (error) errors.push(`Portal logins: ${error.message}`);
      else restored['Portal logins'] = Number(data) || logins.length;
    }
    return { restored, preRestoreBackup, errors };
  }

  // App-JSON backup format (exported from Settings -> Download JSON)
  const raw = parsed.raw;
  const saveAll = async <T,>(label: string, items: T[], fn: (item: T) => Promise<{ error?: string } | { success?: boolean; error?: string }>) => {
    if (items.length === 0) return;
    let ok = 0;
    let firstErr: string | undefined;
    for (const item of items) {
      const res = await fn(item);
      if (res?.error) {
        if (!firstErr) firstErr = res.error;
      } else {
        ok++;
      }
    }
    if (ok > 0) restored[label] = ok;
    if (firstErr) errors.push(`${label}: ${firstErr}`);
  };

  await saveAll('Clients', (raw.clients || []) as Client[], (c) => saveClientToDb(c, { restore: true }));
  await saveAll('Tasks', (raw.monthlyTasks || []) as MonthlyTask[], (t) => saveTaskToDb(t));
  await saveAll('ITR returns', (raw.itrFilings || []) as ITRFiling[], (i) => saveItrFilingToDb(i));
  await saveAll('Debtors', (raw.debtors || []) as DebtorRecord[], (d) => saveDebtorToDb(d, undefined, { restore: true }));
  await saveAll('Invoices', (raw.billings || []) as OfficeBillingEntry[], (b) => saveBillingToDb(b, { restore: true }));
  await saveAll('Calls', (raw.calls || []) as StaffTicket[], (tk) => saveTicketToDb(tk));

  const md = (Array.isArray(raw.masterData) ? raw.masterData : []) as MasterDataRecord[];
  if (md.length > 0) {
    const mdRes = await bulkSaveMasterDataToDb(md);
    if (mdRes.error) errors.push(`Master Data: ${mdRes.error}`);
    else restored['Master Data'] = md.length;
  }

  const gst = (Array.isArray(raw.gstReturns) ? raw.gstReturns : []) as GSTComplianceItem[];
  if (gst.length > 0 && isSupabaseConfigured()) {
    const rows = gst.map((g) => ({
      id: g.id,
      client_name: g.clientName,
      gstin: g.gstin || '',
      return_type: g.returnType,
      filing_month: g.filingMonth,
      due_date: g.dueDate || null,
      status: g.priorityLevel === 'filed' ? 'Filed' : g.priorityLevel === 'overdue' ? 'Overdue' : 'In Progress',
      assigned_staff: g.assignedStaff || '',
      arn_number: g.arnNumber || null,
      filed_date: g.filedDate || null,
      phone: g.phone || '',
      tax_payable: g.taxPayable || 0,
    }));
    const { error } = await supabase.from('gst_returns').upsert(rows, { onConflict: 'id' });
    if (error) errors.push(`GST returns: ${error.message}`);
    else restored['GST returns'] = gst.length;
  }

  if (raw.settings && typeof raw.settings === 'object') {
    const { preferences, firmProfile, whatsappTemplates } = raw.settings as {
      preferences?: AppPreferences;
      firmProfile?: FirmProfileSettings;
      whatsappTemplates?: WhatsAppTemplateSettings;
    };
    const settingsSaved: string[] = [];
    if (preferences) {
      const r = await saveSharedSetting('preferences', preferences);
      if (r.error) errors.push(`Preferences: ${r.error}`);
      else settingsSaved.push('preferences');
    }
    if (firmProfile) {
      const r = await saveSharedSetting('firm_profile', firmProfile);
      if (r.error) errors.push(`Firm profile: ${r.error}`);
      else settingsSaved.push('firm profile');
    }
    if (whatsappTemplates) {
      const r = await saveSharedSetting('whatsapp_templates', whatsappTemplates);
      if (r.error) errors.push(`Templates: ${r.error}`);
      else settingsSaved.push('templates');
    }
    if (settingsSaved.length > 0) restored['Settings'] = settingsSaved.length;
  }

  return { restored, preRestoreBackup, errors };
};

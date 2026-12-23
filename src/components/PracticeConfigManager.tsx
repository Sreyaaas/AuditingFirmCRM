import React, { useEffect, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import { SlidersHorizontal, Plus, X, Check, RefreshCw, AlertCircle, MessageSquare, Building2, Download, Upload, RotateCcw, Settings2, ShieldCheck, Palette, ChevronDown, Database, Trash2 } from 'lucide-react';
import {
  AppPreferences,
  DEFAULT_INVOICE_EXPENSE_TEMPLATES,
  DEFAULT_INVOICE_SERVICE_TEMPLATES,
  DEFAULT_WHATSAPP_TEMPLATES,
  FirmProfileSettings,
  InvoiceServiceTemplate,
  WhatsAppTemplateSettings,
  renderTemplate,
} from '../services/firmConfigService';
import { ActivityLog, Client, DebtorRecord, GSTComplianceItem, ITRFiling, MasterDataRecord, MonthlyTask, OfficeBillingEntry, StaffTicket, UserProfile } from '../types/crm';
import { LIGHT_THEMES, DARK_THEMES } from '../types/themes';
import { Badge, Button, Card, CardHeader, ConfirmDialog, Field, IconButton, Input, Label, Metric, MetricGrid, Modal, Segmented, Select, TableCard, Textarea, cn } from './ui';
import { Toggle } from './EmployeeManagement';
import { InvoiceFolderCard } from './InvoiceFolderCard';
import { debtorSheets, downloadExcelBackup } from '../utils/dataExport';
import {
  DbBackupSummary,
  ParsedBackup,
  deleteDbBackup,
  downloadJsonObject,
  fetchDbBackups,
  fetchDbBackupPayload,
  formatBytes,
  parseFullBackupJson,
  parseFullBackupObject,
  restoreFullBackup,
  takeDbBackup,
} from '../services/backupService';
import { parseDebtorWorkbook, type DebtorWorkbookResult } from '../utils/debtorWorkbook';
import { parseMasterDataWorkbook } from '../utils/masterDataWorkbook';
import { currentFyKey, getTabConfig } from '../utils/masterData';
import { currentMonthKey } from '../utils/debtors';
import { usePwa } from '../hooks/usePwa';
import { PwaInstallModal } from './PwaInstallModal';

const LAST_BACKUP_KEY = 'crm-last-backup';

type SaveResult = { error?: string };

interface PracticeConfigManagerProps {
  configs: Record<string, string[]>;
  onAddOption: (categoryKey: string, newOption: string) => Promise<boolean>;
  onRemoveOption: (categoryKey: string, optionToRemove: string) => Promise<boolean>;
  preferences: AppPreferences;
  onSavePreferences: (prefs: AppPreferences) => Promise<SaveResult>;
  firmProfile: FirmProfileSettings;
  onSaveFirmProfile: (profile: FirmProfileSettings) => Promise<SaveResult>;
  whatsappTemplates: WhatsAppTemplateSettings;
  onSaveWhatsAppTemplates: (templates: WhatsAppTemplateSettings) => Promise<SaveResult>;
  activeTheme?: string;
  onSelectTheme?: (theme: string) => void;
  /** Section colours and coloured avatars (per device). */
  colourAccents?: boolean;
  onToggleColourAccents?: (on: boolean) => void;
  palette?: string;
  onSelectPalette?: (palette: string) => void;
  clients?: Client[];
  monthlyTasks?: MonthlyTask[];
  itrFilings?: ITRFiling[];
  debtors?: DebtorRecord[];
  billings?: OfficeBillingEntry[];
  gstReturns?: GSTComplianceItem[];
  profiles?: UserProfile[];
  tickets?: StaffTicket[];
  activityLogs?: ActivityLog[];
  masterData?: MasterDataRecord[];
  onImportMasterData?: (records: MasterDataRecord[]) => Promise<boolean | void> | void;
  onImportDebtors?: (result: DebtorWorkbookResult) => Promise<{ error?: string } | void> | void;
  /** Records the download in the audit trail. */
  onBackupDownloaded?: (format: 'Excel' | 'JSON') => void;
  /** True when connected to Supabase (enables weekly in-database snapshots). */
  isConnected?: boolean;
  /** Reloads live state after a backup restore completes. */
  onAfterRestore?: (summary: string) => Promise<void> | void;
}

type Section = 'general' | 'security' | 'lists' | 'templates' | 'firm' | 'backup' | 'appearance';

const Saved: React.FC<{ children: React.ReactNode; error?: boolean }> = ({ children, error }) => (
  <span className={cn('inline-flex items-center gap-1.5 text-xs animate-fade-in', error ? 'text-danger' : 'text-fg-muted')}>
    {error ? <AlertCircle className="w-3.5 h-3.5" strokeWidth={2} /> : <Check className="w-3.5 h-3.5 text-success" strokeWidth={2} />}
    {children}
  </span>
);

/** A labelled settings row: description on the left, control on the right. */
const Row: React.FC<{ title: string; description?: string; children: React.ReactNode }> = ({ title, description, children }) => (
  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-4">
    <div className="min-w-0 max-w-xl">
      <div className="text-sm font-medium text-fg">{title}</div>
      {description && <div className="text-xs text-fg-subtle mt-0.5">{description}</div>}
    </div>
    <div className="shrink-0 sm:min-w-[14rem] flex sm:justify-end">{children}</div>
  </div>
);

const useFeedback = () => {
  const [msg, setMsg] = useState<{ text: string; error?: boolean } | null>(null);
  const timer = useRef<number>();
  const show = (text: string, error = false) => {
    setMsg({ text, error });
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setMsg(null), 3500);
  };
  return [msg, show] as const;
};

export const PracticeConfigManager: React.FC<PracticeConfigManagerProps> = ({
  configs,
  onAddOption,
  onRemoveOption,
  preferences,
  onSavePreferences,
  firmProfile,
  onSaveFirmProfile,
  whatsappTemplates,
  onSaveWhatsAppTemplates,
  activeTheme = 'navy-light',
  onSelectTheme,
  colourAccents = true,
  onToggleColourAccents,
  palette,
  onSelectPalette,
  clients = [],
  monthlyTasks = [],
  itrFilings = [],
  debtors = [],
  billings = [],
  gstReturns = [],
  profiles = [],
  tickets = [],
  activityLogs = [],
  masterData = [],
  onImportMasterData,
  onImportDebtors,
  onBackupDownloaded,
  isConnected = false,
  onAfterRestore,
}) => {
  const [section, setSection] = useState<Section>('general');
  const [isInstallModalOpen, setIsInstallModalOpen] = useState(false);
  const { isInstallable, isInstalled, isIOS, promptInstall } = usePwa();

  // -------------------------------------------------- preferences
  const [prefs, setPrefs] = useState<AppPreferences>(preferences);
  const [invoiceTemplates, setInvoiceTemplates] = useState<InvoiceServiceTemplate[]>(
    preferences.invoiceServiceTemplates && preferences.invoiceServiceTemplates.length > 0
      ? preferences.invoiceServiceTemplates
      : DEFAULT_INVOICE_SERVICE_TEMPLATES
  );
  const [invTplMsg, showInvTplMsg] = useFeedback();
  const saveInvoiceTemplates = async (nextList = invoiceTemplates) => {
    const cleaned = nextList
      .filter((t) => t.label.trim() || t.description.trim())
      .map((t) => ({
        ...t,
        label: t.label.trim() || t.description.trim().slice(0, 28),
        description: t.description.trim() || t.label.trim(),
        sacCode: t.sacCode?.trim() || undefined,
      }));
    const nextPrefs = { ...prefs, invoiceServiceTemplates: cleaned };
    setPrefs(nextPrefs);
    setInvoiceTemplates(cleaned);
    const res = await onSavePreferences(nextPrefs);
    showInvTplMsg(res.error ? `Not saved: ${res.error}` : 'Saved', !!res.error);
  };

  const [expenseTemplates, setExpenseTemplates] = useState<InvoiceServiceTemplate[]>(
    preferences.invoiceExpenseTemplates && preferences.invoiceExpenseTemplates.length > 0
      ? preferences.invoiceExpenseTemplates
      : DEFAULT_INVOICE_EXPENSE_TEMPLATES
  );
  const [expTplMsg, showExpTplMsg] = useFeedback();
  const saveExpenseTemplates = async (nextList = expenseTemplates) => {
    const cleaned = nextList
      .filter((t) => t.label.trim() || t.description.trim())
      .map((t) => ({
        ...t,
        label: t.label.trim() || t.description.trim().slice(0, 28),
        description: t.description.trim() || t.label.trim(),
      }));
    const nextPrefs = { ...prefs, invoiceExpenseTemplates: cleaned };
    setPrefs(nextPrefs);
    setExpenseTemplates(cleaned);
    const res = await onSavePreferences(nextPrefs);
    showExpTplMsg(res.error ? `Not saved: ${res.error}` : 'Saved', !!res.error);
  };
  useEffect(() => setPrefs(preferences), [preferences]);
  const [prefsMsg, showPrefsMsg] = useFeedback();
  const prefsDirty = JSON.stringify(prefs) !== JSON.stringify(preferences);
  const savePrefs = async () => {
    const res = await onSavePreferences(prefs);
    showPrefsMsg(res.error ? `Not saved: ${res.error}` : 'Saved', !!res.error);
  };
  const numberField = (key: 'dueSoonDays' | 'itrDueSoonDays', min: number, max: number, suffix?: string) => (
    <div className="flex items-center gap-2">
      <Input
        type="number"
        min={min}
        max={max}
        value={String(prefs[key])}
        onChange={(e) => setPrefs({ ...prefs, [key]: Math.max(min, Math.min(max, Number(e.target.value) || 0)) })}
        className="num w-24 text-right"
      />
      {suffix && <span className="text-sm text-fg-subtle whitespace-nowrap">{suffix}</span>}
    </div>
  );
  const prefsFooter = (
    <div className="flex items-center justify-end gap-3 px-4 py-3 border-t border-line">
      {prefsMsg && <Saved error={prefsMsg.error}>{prefsMsg.text}</Saved>}
      <Button variant="ghost" disabled={!prefsDirty} onClick={() => setPrefs(preferences)}>
        Discard
      </Button>
      <Button variant="primary" disabled={!prefsDirty} onClick={savePrefs}>
        Save Changes
      </Button>
    </div>
  );

  const [showAdvancedColours, setShowAdvancedColours] = useState(false);

  // -------------------------------------------------- lists
  const [activeCategory, setActiveCategory] = useState<string>('filing_types');
  const [newOptionInput, setNewOptionInput] = useState('');
  const [savingList, setSavingList] = useState(false);
  const [listMsg, showListMsg] = useFeedback();
  const categories = [
    { key: 'filing_types', label: 'Filing types', description: 'Monthly work — GSTR-1, GSTR-3B, TDS, PF & ESI, audit.' },
    { key: 'return_types', label: 'GST returns', description: 'Return codes tracked on the Deadlines page.' },
    { key: 'entity_types', label: 'Entity types', description: 'Client constitution — Private Limited, LLP, Partnership, Proprietorship, Individual, Trust, Societies.' },
    { key: 'service_types', label: 'Services', description: 'Services offered when billing a client.' },
  ];
  const currentOptions = configs[activeCategory] || [];
  const currentCategory = categories.find((c) => c.key === activeCategory) || categories[0];

  const addOption = async (e: React.FormEvent) => {
    e.preventDefault();
    const value = newOptionInput.trim();
    if (!value) return;
    setSavingList(true);
    const ok = await onAddOption(activeCategory, value);
    setSavingList(false);
    if (ok) {
      setNewOptionInput('');
      showListMsg(`Added “${value}”`);
    } else showListMsg('Already in the list, or could not be saved', true);
  };

  // -------------------------------------------------- templates
  const [templates, setTemplates] = useState<WhatsAppTemplateSettings>(whatsappTemplates);
  useEffect(() => setTemplates(whatsappTemplates), [whatsappTemplates]);
  const [activeTemplateKey, setActiveTemplateKey] = useState<keyof WhatsAppTemplateSettings>('docRequest');
  const [tplMsg, showTplMsg] = useFeedback();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const templateDefinitions: { key: keyof WhatsAppTemplateSettings; label: string; description: string }[] = [
    { key: 'docRequest', label: 'Document request', description: 'Monthly reminder for sales, purchase and bank statements.' },
    { key: 'paymentReminder', label: 'Fee reminder', description: 'Outstanding fee notice with bank and UPI details.' },
    { key: 'filingAck', label: 'Filing confirmation', description: 'Sent after a return is filed, with the ARN.' },
  ];
  const placeholderChips = ['clientName', 'period', 'dueDate', 'amount', 'upiId', 'arn', 'bankName', 'accountNumber', 'ifscCode'].map((v) => `{{${v}}}`);
  const insertPlaceholder = (placeholder: string) => {
    const ta = textareaRef.current;
    if (!ta) return;
    const { selectionStart: start, selectionEnd: end } = ta;
    const text = templates[activeTemplateKey];
    setTemplates({ ...templates, [activeTemplateKey]: text.slice(0, start) + placeholder + text.slice(end) });
    window.setTimeout(() => {
      ta.focus();
      ta.setSelectionRange(start + placeholder.length, start + placeholder.length);
    }, 30);
  };
  const saveTemplates = async (next = templates) => {
    const res = await onSaveWhatsAppTemplates(next);
    showTplMsg(res.error ? `Not saved: ${res.error}` : 'Saved', !!res.error);
  };
  const sampleRender = renderTemplate(templates[activeTemplateKey], {
    clientName: 'KM Traders',
    period: 'October 2026',
    dueDate: '11 Nov 2026',
    amount: '5,760',
    upiId: firmProfile.upiId || '—',
    arn: 'AA321126048123Z',
    bankName: firmProfile.bankName || '—',
    accountNumber: firmProfile.accountNumber || '—',
    ifscCode: firmProfile.ifscCode || '—',
  });

  // -------------------------------------------------- firm profile
  const [profile, setProfile] = useState<FirmProfileSettings>(firmProfile);
  useEffect(() => setProfile(firmProfile), [firmProfile]);
  const [firmMsg, showFirmMsg] = useFeedback();
  const saveFirm = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await onSaveFirmProfile(profile);
    showFirmMsg(res.error ? `Not saved: ${res.error}` : 'Saved', !!res.error);
  };
  const firmField = (key: keyof FirmProfileSettings, label: string, opts: { mono?: boolean; type?: string; className?: string } = {}) => (
    <Field label={label} className={opts.className}>
      <Input
        type={opts.type || 'text'}
        value={profile[key] ?? ''}
        onChange={(e) => setProfile({ ...profile, [key]: e.target.value })}
        className={opts.mono ? 'font-mono' : undefined}
      />
    </Field>
  );
  const bankingIncomplete = !profile.accountNumber || !profile.ifscCode || !profile.upiId;

  // -------------------------------------------------- backup & restore
  const [backupMsg, showBackupMsg] = useFeedback();
  const [dbBackups, setDbBackups] = useState<DbBackupSummary[]>([]);
  const [dbBackupsLoading, setDbBackupsLoading] = useState(false);
  const [dbBackupsError, setDbBackupsError] = useState<string | null>(null);
  const [takingDbBackup, setTakingDbBackup] = useState(false);
  const [pendingRestore, setPendingRestore] = useState<ParsedBackup | null>(null);
  const [isRestoring, setIsRestoring] = useState(false);
  const [deleteBackupTarget, setDeleteBackupTarget] = useState<DbBackupSummary | null>(null);

  const loadDbBackups = async () => {
    if (!isConnected) return;
    setDbBackupsLoading(true);
    setDbBackupsError(null);
    const res = await fetchDbBackups();
    if (res.error) setDbBackupsError(res.error);
    setDbBackups(res.backups);
    setDbBackupsLoading(false);
  };

  useEffect(() => {
    if (section === 'backup' && isConnected) {
      loadDbBackups();
    }
  }, [section, isConnected]);

  const [lastBackup, setLastBackup] = useState<string | null>(() => {
    try {
      return localStorage.getItem(LAST_BACKUP_KEY);
    } catch {
      return null;
    }
  });
  const backupDone = (format: 'Excel' | 'JSON', size?: number) => {
    const now = new Date().toISOString();
    try {
      localStorage.setItem(LAST_BACKUP_KEY, now);
    } catch {
      /* private window: nothing to remember */
    }
    setLastBackup(now);
    onBackupDownloaded?.(format);
    showBackupMsg(size ? `Downloaded (${(size / 1024).toFixed(0)} KB)` : 'Downloaded');
  };
  const backupAgeDays = lastBackup ? Math.floor((Date.now() - new Date(lastBackup).getTime()) / 86400000) : null;
  const backupTeam = () =>
    profiles.map(({ id, name, email, role, designation, phone, status, canAccessFinancials, canEditPayments }) => ({
      id,
      name,
      email,
      role,
      designation,
      phone,
      status,
      canAccessFinancials,
      canEditPayments,
    }));
  const downloadExcel = () => {
    const stamp = new Date().toISOString().slice(0, 10);
    const d = debtorSheets(debtors);
    downloadExcelBackup(
      [
        { name: 'Clients', rows: clients as any[] },
        { name: 'GST & Audit', rows: monthlyTasks as any[] },
        { name: 'ITR returns', rows: itrFilings as any[] },
        { name: 'GST returns', rows: gstReturns as any[] },
        { name: 'Debtor accounts', rows: d.accounts },
        { name: 'Debtor months', rows: d.months },
        { name: 'Billing register', rows: billings as any[] },
        { name: 'Master Data', rows: masterData as any[] },
        { name: 'Calls', rows: tickets as any[] },
        { name: 'Team', rows: backupTeam() },
        { name: 'Audit trail', rows: activityLogs as any[] },
      ],
      `shameer-associates-backup-${stamp}.xlsx`
    );
    backupDone('Excel');
  };
  const downloadBackup = () => {
    const stamp = new Date().toISOString().slice(0, 10);
    const data = {
      version: 2,
      exportedAt: new Date().toISOString(),
      firm: profile.legalName,
      settings: { preferences, firmProfile, whatsappTemplates, lists: configs },
      clients,
      monthlyTasks,
      itrFilings,
      gstReturns,
      debtors,
      billings,
      masterData,
      team: backupTeam(),
      calls: tickets,
      auditTrail: activityLogs,
    };
    const size = downloadJsonObject(data, `shameer-associates-backup-${stamp}.json`);
    backupDone('JSON', size);
  };

  const handleConfirmRestore = async () => {
    if (!pendingRestore) return;
    setIsRestoring(true);
    try {
      const result = await restoreFullBackup(pendingRestore);
      const summary = Object.entries(result.restored)
        .map(([k, n]) => `${n} ${k.toLowerCase()}`)
        .join(', ');
      setPendingRestore(null);
      if (result.errors.length > 0) {
        showBackupMsg(`Restored with issues: ${result.errors[0]}`, true);
      } else {
        showBackupMsg(summary ? `Restored ${summary}` : 'Backup restored');
      }
      if (summary) await onAfterRestore?.(summary);
      if (isConnected) await loadDbBackups();
    } catch (err: any) {
      showBackupMsg(err?.message || 'Restore failed', true);
    } finally {
      setIsRestoring(false);
    }
  };

  const backupTypeLabel = (t: DbBackupSummary['backupType']) =>
    t === 'auto-weekly' ? 'Weekly' : t === 'pre-restore' ? 'Pre-restore' : 'Manual';

  const backupSummaryCount = (counts: Record<string, number>) => {
    const parts: string[] = [];
    if (counts.clients) parts.push(`${counts.clients} clients`);
    if (counts.debtor_records) parts.push(`${counts.debtor_records} debtors`);
    if (counts.office_billings) parts.push(`${counts.office_billings} invoices`);
    if (counts.tasks) parts.push(`${counts.tasks} tasks`);
    if (counts.master_data_records) parts.push(`${counts.master_data_records} master`);
    return parts.join(' · ') || 'Empty';
  };

  const sections: { key: Section; label: string; icon: typeof Settings2 }[] = [
    { key: 'general', label: 'Preferences', icon: Settings2 },
    { key: 'security', label: 'Access & security', icon: ShieldCheck },
    { key: 'firm', label: 'Firm & banking', icon: Building2 },
    { key: 'templates', label: 'Message templates', icon: MessageSquare },
    { key: 'lists', label: 'Lists', icon: SlidersHorizontal },
    { key: 'backup', label: 'Backup & Import', icon: Download },
    { key: 'appearance', label: 'Appearance', icon: Palette },
  ];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[200px_minmax(0,1fr)] gap-6 items-start">
      <nav className="flex lg:flex-col gap-px overflow-x-auto scrollbar-none lg:sticky lg:top-0">
        {sections.map((s) => {
          const Icon = s.icon;
          const active = section === s.key;
          return (
            <button
              key={s.key}
              onClick={() => setSection(s.key)}
              className={cn(
                'h-8 px-2.5 rounded-md flex items-center gap-2.5 text-sm whitespace-nowrap transition-colors',
                active ? 'bg-surface text-fg font-medium shadow-xs ring-1 ring-line' : 'text-fg-muted hover:text-fg hover:bg-hover'
              )}
            >
              <Icon className={cn('w-4 h-4', active ? 'text-fg' : 'text-fg-subtle')} strokeWidth={1.75} />
              {s.label}
            </button>
          );
        })}
      </nav>

      <div className="min-w-0">
        {section === 'general' && (
          <div className="space-y-6">
            <Card>
              <CardHeader title="General" description="Applies to everyone" />
              <div className="divide-y divide-line">
                <Row title="Financial year" description="Shown on the Overview and used as the default assessment year for new ITR returns.">
                  <Input value={prefs.financialYear} onChange={(e) => setPrefs({ ...prefs, financialYear: e.target.value })} placeholder="2026-27" className="num w-28" />
                </Row>
                <Row title="GST & TDS due-soon window" description="Unfiled monthly tasks and GST returns due within this many days are highlighted.">
                  {numberField('dueSoonDays', 1, 30, 'days')}
                </Row>
                <Row title="ITR due-soon window" description="Income tax returns due within this many days are highlighted.">
                  {numberField('itrDueSoonDays', 1, 60, 'days')}
                </Row>
                <Row title="WhatsApp country code" description="Added to 10-digit mobile numbers when opening WhatsApp.">
                  <div className="flex items-center gap-1.5">
                    <span className="text-sm text-fg-subtle">+</span>
                    <Input
                      value={prefs.whatsappCountryCode}
                      onChange={(e) => setPrefs({ ...prefs, whatsappCountryCode: e.target.value.replace(/\D/g, '').slice(0, 4) })}
                      className="num w-20"
                    />
                  </div>
                </Row>
                <Row title="Invoice numbering" description={`Next invoice: ${prefs.invoicePrefix}${String(prefs.nextInvoiceNumber).padStart(4, '0')}`}>
                  <div className="flex items-center gap-2">
                    <Input value={prefs.invoicePrefix} onChange={(e) => setPrefs({ ...prefs, invoicePrefix: e.target.value })} placeholder="SA/" className="font-mono w-24" aria-label="Invoice prefix" />
                    <Input
                      type="number"
                      min={1}
                      value={prefs.nextInvoiceNumber}
                      onChange={(e) => setPrefs({ ...prefs, nextInvoiceNumber: Math.max(1, Number(e.target.value) || 1) })}
                      className="num w-24 text-right"
                      aria-label="Next invoice number"
                    />
                  </div>
                </Row>
              </div>
              {prefsFooter}
            </Card>

            <Card>
              <CardHeader
                title="Statutory due dates"
                description="Day of the following month used when generating Monthly Compliance tasks (editable if government rules change)"
              />
              <div className="divide-y divide-line">
                <Row title="GSTR-1 (Sales) due day" description="Standard CBIC rule: 11th of the following month.">
                  <div className="flex items-center gap-2">
                    <Input
                      type="number"
                      min={1}
                      max={28}
                      value={String(prefs.gstr1DueDay ?? 11)}
                      onChange={(e) => setPrefs({ ...prefs, gstr1DueDay: Math.max(1, Math.min(28, Number(e.target.value) || 11)) })}
                      className="num w-20 text-right"
                    />
                    <span className="text-sm text-fg-subtle whitespace-nowrap">of next month</span>
                  </div>
                </Row>
                <Row title="GSTR-3B (Summary) due day" description="Standard CBIC rule: 20th of the following month.">
                  <div className="flex items-center gap-2">
                    <Input
                      type="number"
                      min={1}
                      max={28}
                      value={String(prefs.gstr3bDueDay ?? 20)}
                      onChange={(e) => setPrefs({ ...prefs, gstr3bDueDay: Math.max(1, Math.min(28, Number(e.target.value) || 20)) })}
                      className="num w-20 text-right"
                    />
                    <span className="text-sm text-fg-subtle whitespace-nowrap">of next month</span>
                  </div>
                </Row>
                <Row title="TDS Payment due day" description="Standard Income Tax rule: 7th of the following month.">
                  <div className="flex items-center gap-2">
                    <Input
                      type="number"
                      min={1}
                      max={28}
                      value={String(prefs.tdsDueDay ?? 7)}
                      onChange={(e) => setPrefs({ ...prefs, tdsDueDay: Math.max(1, Math.min(28, Number(e.target.value) || 7)) })}
                      className="num w-20 text-right"
                    />
                    <span className="text-sm text-fg-subtle whitespace-nowrap">of next month</span>
                  </div>
                </Row>
              </div>
              {prefsFooter}
            </Card>

            <Card>
              <CardHeader
                title="Progressive Web App (PWA)"
                description="Install the CRM as a standalone application on desktop and mobile"
              />
              <div className="divide-y divide-line">
                <Row
                  title="App installation status"
                  description="When installed, the CRM runs in its own window without browser toolbars, boots from offline cache, and enables system shortcuts."
                >
                  <div className="flex items-center gap-2.5">
                    {isInstalled ? (
                      <span className="text-xs font-medium text-success flex items-center gap-1.5">
                        <Check className="w-3.5 h-3.5" /> Installed Standalone App
                      </span>
                    ) : (
                      <Button
                        variant="primary"
                        size="sm"
                        icon={Download}
                        onClick={async () => {
                          if (isInstallable) {
                            await promptInstall();
                          } else {
                            setIsInstallModalOpen(true);
                          }
                        }}
                      >
                        Install CRM App
                      </Button>
                    )}
                  </div>
                </Row>
                <Row
                  title="Offline caching"
                  description="Static assets and app shell are automatically cached by the Service Worker for instant startup and offline resilience."
                >
                  <span className="text-xs font-medium text-fg">Active (Auto-updating)</span>
                </Row>
              </div>
            </Card>
          </div>
        )}

        {section === 'security' && (
          <Card>
            <CardHeader title="Access & security" description="Sign-in and default permissions" />
            <div className="divide-y divide-line">
              <Row title="Sign out after inactivity" description="Signs a user out when the app has not been used for this long. Recommended on shared office computers.">
                <Select value={String(prefs.idleTimeoutMinutes)} onChange={(e) => setPrefs({ ...prefs, idleTimeoutMinutes: Number(e.target.value) })} className="w-40">
                  <option value="15">15 minutes</option>
                  <option value="30">30 minutes</option>
                  <option value="60">1 hour</option>
                  <option value="240">4 hours</option>
                  <option value="0">Never</option>
                </Select>
              </Row>
              <Row title="New staff can view fees" description="Default for the Debtors page when adding a staff member. Can be changed per person on the Team page.">
                <Toggle
                  label="New staff can view fees"
                  checked={prefs.newStaffCanViewFees}
                  onChange={(v) => setPrefs({ ...prefs, newStaffCanViewFees: v, newStaffCanRecordPayments: v ? prefs.newStaffCanRecordPayments : false })}
                />
              </Row>
              <Row title="New staff can record payments" description="Default for recording receipts and bills.">
                <Toggle
                  label="New staff can record payments"
                  checked={prefs.newStaffCanRecordPayments}
                  disabled={!prefs.newStaffCanViewFees}
                  onChange={(v) => setPrefs({ ...prefs, newStaffCanRecordPayments: v })}
                />
              </Row>
              <div className="px-4 py-4 text-xs text-fg-subtle leading-5">
                Passwords are stored by Supabase Auth as one-way bcrypt hashes and are never visible to anyone, including administrators. Logins are created and passwords set from the Team page.
              </div>
            </div>
            {prefsFooter}
          </Card>
        )}

        {section === 'lists' && (
          <Card>
            <CardHeader title="Lists" description="Options offered in dropdowns" />
            <div className="p-4 space-y-4">
              <Segmented
                size="sm"
                value={activeCategory}
                onChange={(v) => setActiveCategory(v)}
                options={categories.map((c) => ({ value: c.key, label: c.label, count: (configs[c.key] || []).length }))}
              />
              <p className="text-sm text-fg-subtle">{currentCategory.description}</p>
              <div className="border border-line rounded-lg divide-y divide-line">
                {currentOptions.map((opt) => (
                  <div key={opt} className="group flex items-center justify-between h-10 px-3 text-sm">
                    <span className="text-fg">{opt}</span>
                    <IconButton
                      icon={X}
                      label={`Remove ${opt}`}
                      size="sm"
                      onClick={async () => {
                        setSavingList(true);
                        await onRemoveOption(activeCategory, opt);
                        setSavingList(false);
                      }}
                      disabled={savingList || currentOptions.length <= 1}
                      className="opacity-0 group-hover:opacity-100 focus:opacity-100 hover:text-danger"
                    />
                  </div>
                ))}
              </div>
              <form onSubmit={addOption} className="flex items-center gap-2">
                <Input value={newOptionInput} onChange={(e) => setNewOptionInput(e.target.value)} placeholder={`New ${currentCategory.label.toLowerCase()} option`} />
                <Button type="submit" variant="primary" icon={savingList ? RefreshCw : Plus} disabled={savingList || !newOptionInput.trim()}>
                  Add
                </Button>
              </form>
              {listMsg && <Saved error={listMsg.error}>{listMsg.text}</Saved>}
            </div>
          </Card>
        )}

        {section === 'templates' && (
          <div className="space-y-6">
          <Card>
            <CardHeader title="Message templates" description="WhatsApp text sent to clients" />
            <div className="p-4 space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {templateDefinitions.map((t) => {
                  const selected = activeTemplateKey === t.key;
                  return (
                    <button
                      key={t.key}
                      type="button"
                      onClick={() => setActiveTemplateKey(t.key)}
                      className={cn('p-3 rounded-lg border text-left transition-colors', selected ? 'border-fg/70 ring-1 ring-fg/70' : 'border-line hover:border-line-strong')}
                    >
                      <div className="text-sm font-medium text-fg">{t.label}</div>
                      <div className="text-xs text-fg-subtle mt-1 leading-4">{t.description}</div>
                    </button>
                  );
                })}
              </div>
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
                <div className="space-y-2.5">
                  <Label className="mb-0">Message</Label>
                  <Textarea
                    ref={textareaRef}
                    rows={10}
                    value={templates[activeTemplateKey]}
                    onChange={(e) => setTemplates({ ...templates, [activeTemplateKey]: e.target.value })}
                    className="font-mono text-xs leading-5"
                  />
                  <div className="flex flex-wrap gap-1">
                    {placeholderChips.map((chip) => (
                      <button
                        key={chip}
                        type="button"
                        onClick={() => insertPlaceholder(chip)}
                        className="h-6 px-1.5 rounded-sm border border-line font-mono text-2xs text-fg-muted hover:text-fg hover:border-line-strong transition-colors"
                      >
                        {chip}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <Label className="mb-0">Preview</Label>
                    <span className="text-xs text-fg-subtle">Sample client</span>
                  </div>
                  <div className="rounded-lg border border-line bg-subtle p-4 min-h-[200px] whitespace-pre-wrap text-sm text-fg leading-6">{sampleRender}</div>
                </div>
              </div>
            </div>
            <div className="flex items-center justify-between gap-3 px-4 py-3 border-t border-line">
              <Button
                variant="ghost"
                icon={RotateCcw}
                onClick={() => {
                  setTemplates(DEFAULT_WHATSAPP_TEMPLATES);
                  saveTemplates(DEFAULT_WHATSAPP_TEMPLATES);
                }}
              >
                Restore Defaults
              </Button>
              <div className="flex items-center gap-3">
                {tplMsg && <Saved error={tplMsg.error}>{tplMsg.text}</Saved>}
                <Button variant="primary" onClick={() => saveTemplates()}>
                  Save Templates
                </Button>
              </div>
            </div>
          </Card>

          <Card>
            <CardHeader
              title="Invoice professional service templates"
              description="Dropdown options shown in the Invoice Generator under Professional Services"
              actions={
                <Button
                  size="sm"
                  variant="secondary"
                  icon={Plus}
                  onClick={() =>
                    setInvoiceTemplates((prev) => [
                      ...prev,
                      { id: `tpl-${Date.now()}`, label: '', description: '', sacCode: '', defaultAmount: 0 },
                    ])
                  }
                >
                  Add Template
                </Button>
              }
            />
            <div className="p-4 space-y-2.5">
              {invoiceTemplates.map((tpl, idx) => (
                <div key={tpl.id} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                  <Input
                    placeholder="Short label (e.g. GST Compliance)"
                    value={tpl.label}
                    onChange={(e) =>
                      setInvoiceTemplates((prev) => prev.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x)))
                    }
                    className="sm:col-span-3 h-8 text-xs"
                  />
                  <Input
                    placeholder="Invoice line description"
                    value={tpl.description}
                    onChange={(e) =>
                      setInvoiceTemplates((prev) => prev.map((x, i) => (i === idx ? { ...x, description: e.target.value } : x)))
                    }
                    className="sm:col-span-5 h-8 text-xs"
                  />
                  <Input
                    placeholder="SAC (opt.)"
                    value={tpl.sacCode || ''}
                    onChange={(e) =>
                      setInvoiceTemplates((prev) => prev.map((x, i) => (i === idx ? { ...x, sacCode: e.target.value } : x)))
                    }
                    className="sm:col-span-2 h-8 text-xs font-mono"
                  />
                  <div className="sm:col-span-2 flex items-center gap-1.5">
                    <Input
                      type="number"
                      min="0"
                      placeholder="₹"
                      value={tpl.defaultAmount ?? ''}
                      onChange={(e) =>
                        setInvoiceTemplates((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, defaultAmount: Number(e.target.value) || 0 } : x))
                        )
                      }
                      className="h-8 text-xs font-mono text-right"
                    />
                    <IconButton
                      icon={X}
                      label="Remove template"
                      size="sm"
                      onClick={() => setInvoiceTemplates((prev) => prev.filter((_, i) => i !== idx))}
                    />
                  </div>
                </div>
              ))}
            </div>
            <div className="px-4 py-3 border-t border-line bg-subtle/60 flex items-center justify-between gap-3">
              <Button
                variant="ghost"
                icon={RotateCcw}
                onClick={() => {
                  setInvoiceTemplates(DEFAULT_INVOICE_SERVICE_TEMPLATES);
                  saveInvoiceTemplates(DEFAULT_INVOICE_SERVICE_TEMPLATES);
                }}
              >
                Restore Defaults
              </Button>
              <div className="flex items-center gap-3">
                {invTplMsg && <Saved error={invTplMsg.error}>{invTplMsg.text}</Saved>}
                <Button variant="primary" onClick={() => saveInvoiceTemplates()}>
                  Save Service Templates
                </Button>
              </div>
            </div>
          </Card>

          <Card>
            <CardHeader
              title="Reimbursement & OOP templates"
              description="Dropdown options shown in the Invoice Generator under Reimbursements & OOP"
              actions={
                <Button
                  size="sm"
                  variant="secondary"
                  icon={Plus}
                  onClick={() =>
                    setExpenseTemplates((prev) => [
                      ...prev,
                      { id: `exp-tpl-${Date.now()}`, label: '', description: '', defaultAmount: 0 },
                    ])
                  }
                >
                  Add Template
                </Button>
              }
            />
            <div className="p-4 space-y-2.5">
              {expenseTemplates.map((tpl, idx) => (
                <div key={tpl.id} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                  <Input
                    placeholder="Short label (e.g. GST Late Fee)"
                    value={tpl.label}
                    onChange={(e) =>
                      setExpenseTemplates((prev) => prev.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x)))
                    }
                    className="sm:col-span-4 h-8 text-xs"
                  />
                  <Input
                    placeholder="Reimbursement line description"
                    value={tpl.description}
                    onChange={(e) =>
                      setExpenseTemplates((prev) => prev.map((x, i) => (i === idx ? { ...x, description: e.target.value } : x)))
                    }
                    className="sm:col-span-6 h-8 text-xs"
                  />
                  <div className="sm:col-span-2 flex items-center gap-1.5">
                    <Input
                      type="number"
                      min="0"
                      placeholder="₹"
                      value={tpl.defaultAmount ?? ''}
                      onChange={(e) =>
                        setExpenseTemplates((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, defaultAmount: Number(e.target.value) || 0 } : x))
                        )
                      }
                      className="h-8 text-xs font-mono text-right"
                    />
                    <IconButton
                      icon={X}
                      label="Remove template"
                      size="sm"
                      onClick={() => setExpenseTemplates((prev) => prev.filter((_, i) => i !== idx))}
                    />
                  </div>
                </div>
              ))}
            </div>
            <div className="px-4 py-3 border-t border-line bg-subtle/60 flex items-center justify-between gap-3">
              <Button
                variant="ghost"
                icon={RotateCcw}
                onClick={() => {
                  setExpenseTemplates(DEFAULT_INVOICE_EXPENSE_TEMPLATES);
                  saveExpenseTemplates(DEFAULT_INVOICE_EXPENSE_TEMPLATES);
                }}
              >
                Restore Defaults
              </Button>
              <div className="flex items-center gap-3">
                {expTplMsg && <Saved error={expTplMsg.error}>{expTplMsg.text}</Saved>}
                <Button variant="primary" onClick={() => saveExpenseTemplates()}>
                  Save Reimbursement Templates
                </Button>
              </div>
            </div>
          </Card>
          </div>
        )}

        {section === 'firm' && (
          <form onSubmit={saveFirm} className="space-y-6">
            <Card>
              <CardHeader title="Firm details" description="Used on notices and exports" />
              <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
                {firmField('legalName', 'Firm name')}
                {firmField('category', 'Description')}
                {firmField('address', 'Office address', { className: 'sm:col-span-2' })}
                {firmField('gstin', 'GSTIN', { mono: true })}
                {firmField('pan', 'PAN', { mono: true })}
                {firmField('phone', 'Phone / WhatsApp', { mono: true })}
                {firmField('email', 'Email', { type: 'email' })}
              </div>
            </Card>
            <Card>
              <CardHeader title="Bank & UPI" description="Included in fee reminders" />
              {bankingIncomplete && (
                <div className="mx-4 mt-4 flex items-start gap-2 px-3 py-2.5 rounded-md border border-warning/30 text-sm text-fg-muted">
                  <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-warning" strokeWidth={1.75} />
                  Fee reminders include the bank account and UPI ID below. Fill them in before sending reminders.
                </div>
              )}
              <div className="p-4 grid grid-cols-1 sm:grid-cols-3 gap-4">
                {firmField('beneficiaryName', 'Account name')}
                {firmField('bankName', 'Bank')}
                {firmField('branch', 'Branch')}
                {firmField('accountNumber', 'Account number', { mono: true })}
                {firmField('ifscCode', 'IFSC', { mono: true })}
                {firmField('upiId', 'UPI ID', { mono: true })}
              </div>
            </Card>
            <Card>
              <CardHeader title="Document storage (Microsoft OneDrive)" description="Master cloud repository for client folders, tax returns, and invoice PDFs" />
              <div className="p-4 space-y-2">
                {firmField('oneDriveRootUrl', 'Master OneDrive / SharePoint URL', { mono: true, className: 'w-full' })}
                <p className="text-2xs text-fg-subtle">
                  Client document tabs and invoice cloud archiving will open this live repository.
                </p>
              </div>
              <div className="flex items-center justify-end gap-3 px-4 py-3 border-t border-line">
                {firmMsg && <Saved error={firmMsg.error}>{firmMsg.text}</Saved>}
                <Button type="submit" variant="primary">
                  Save Changes
                </Button>
              </div>
            </Card>
          </form>
        )}

        {section === 'backup' && (
          <div className="space-y-6">
            <InvoiceFolderCard />
            {(onImportMasterData || onImportDebtors) && (
              <Card>
                <CardHeader
                  title="Excel bulk import"
                  description="One-time or bulk import from the office Excel workbooks into the current IST period"
                />
                <div className="divide-y divide-line">
                  {onImportMasterData && (
                    <Row
                      title="Master Data workbook"
                      description="Imports Monthly GST, Annual ITR (Individual & Business), Quarterly / TDS, Tax Audit, and Company / ROC sheets."
                    >
                      <div className="flex items-center gap-2">
                        <input
                          id="settings-import-master"
                          type="file"
                          accept=".xlsx,.xls,.csv"
                          className="hidden"
                          onChange={async (e) => {
                            const file = e.target.files?.[0];
                            e.target.value = '';
                            if (!file) return;
                            try {
                              const istMonth = currentMonthKey();
                              const istFy = currentFyKey();
                              const parsed = await parseMasterDataWorkbook(file, 'monthly-gst', istMonth, true);
                              const byKey = new Map<string, MasterDataRecord>();
                              for (const r of masterData) {
                                byKey.set(`${r.category}::${r.clientName.trim().toLowerCase()}`, r);
                              }
                              const touched: MasterDataRecord[] = [];
                              for (const sheet of parsed.sheets) {
                                const periodKey = getTabConfig(sheet.category).cadence === 'monthly' ? istMonth : istFy;
                                for (const incoming of sheet.records) {
                                  const key = `${incoming.category}::${incoming.clientName.trim().toLowerCase()}`;
                                  const existing = byKey.get(key);
                                  const vals = Object.values(incoming.periodValues)[0];
                                  if (existing) {
                                    const updated: MasterDataRecord = {
                                      ...existing,
                                      legalConstitution: incoming.legalConstitution || existing.legalConstitution,
                                      itrType: incoming.itrType || existing.itrType,
                                      username: incoming.username || existing.username,
                                      password: incoming.password || existing.password,
                                      email: incoming.email || existing.email,
                                      reference: incoming.reference || existing.reference,
                                      natureOfService: incoming.natureOfService || existing.natureOfService,
                                      removedFrom: undefined,
                                      periodValues: { ...existing.periodValues, [periodKey]: vals },
                                      updatedAt: new Date().toISOString(),
                                    };
                                    byKey.set(key, updated);
                                    touched.push(updated);
                                  } else {
                                    const created: MasterDataRecord = {
                                      ...incoming,
                                      effectiveFrom: periodKey,
                                      periodValues: { [periodKey]: vals },
                                    };
                                    byKey.set(key, created);
                                    touched.push(created);
                                  }
                                }
                              }
                              const unique = Array.from(new Map(touched.map((r) => [r.id, r])).values());
                              const saved = await onImportMasterData(unique);
                              if (saved !== false) showBackupMsg(`Imported ${unique.length} Master Data rows`);
                            } catch (err: any) {
                              showBackupMsg(err?.message || 'Master Data import failed', true);
                            }
                          }}
                        />
                        <Button
                          variant="secondary"
                          icon={Upload}
                          onClick={() => document.getElementById('settings-import-master')?.click()}
                        >
                          Import Master Data Excel
                        </Button>
                      </div>
                    </Row>
                  )}
                  {onImportDebtors && (
                    <Row
                      title="Debtors workbook"
                      description="Imports client debtor accounts, opening balances, receipts, and billing register sheets."
                    >
                      <div className="flex items-center gap-2">
                        <input
                          id="settings-import-debtors"
                          type="file"
                          accept=".xlsx,.xls"
                          className="hidden"
                          onChange={async (e) => {
                            const file = e.target.files?.[0];
                            e.target.value = '';
                            if (!file) return;
                            try {
                              const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
                              const parsed = parseDebtorWorkbook(wb);
                              if (parsed.records.length === 0) return showBackupMsg(parsed.warnings[0] || 'No debtor accounts were found in this file', true);
                              const result = await onImportDebtors(parsed);
                              if (result && result.error) {
                                showBackupMsg(result.error, true);
                              } else {
                                showBackupMsg(`Imported ${parsed.records.length} debtor accounts`);
                              }
                            } catch (err: any) {
                              showBackupMsg(err?.message || 'Debtors import failed', true);
                            }
                          }}
                        />
                        <Button
                          variant="secondary"
                          icon={Upload}
                          onClick={() => document.getElementById('settings-import-debtors')?.click()}
                        >
                          Import Debtors Excel
                        </Button>
                      </div>
                    </Row>
                  )}
                </div>
              </Card>
            )}

            <Card>
              <CardHeader title="Local Backup & Restore" description="Download a full copy of the firm's data or restore from a saved JSON backup" />
            <div className="p-4 space-y-4">
              <p className="text-sm text-fg-muted max-w-2xl">
                Includes clients, filings, GST returns, debtors, the billing register, Master Data, calls, the team list and settings. Auth passwords are never included.
                Restoring merges records safely and creates an automatic safety snapshot first — it never deletes newer live rows.
              </p>
              <p className={cn('text-sm', backupAgeDays === null || backupAgeDays > 7 ? 'text-warning' : 'text-fg-muted')}>
                {lastBackup
                  ? `Last downloaded on this computer: ${new Date(lastBackup).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}${backupAgeDays && backupAgeDays > 7 ? ` (${backupAgeDays} days ago). A weekly copy is recommended.` : ''}`
                  : 'No backup downloaded on this computer yet. A weekly copy is recommended.'}
              </p>
              <MetricGrid className="grid-cols-2 sm:grid-cols-5 max-sm:[&>:last-child:nth-child(odd)]:col-span-2 shadow-none">
                <Metric label="Clients" value={clients.length} className="py-3" />
                <Metric label="Tasks" value={monthlyTasks.length} className="py-3" />
                <Metric label="Debtors" value={debtors.length} className="py-3" />
                <Metric label="Invoices" value={billings.length} className="py-3" />
                <Metric label="Master Data" value={masterData.length} className="py-3" />
              </MetricGrid>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-t border-line">
              <span className="text-xs text-fg-subtle">Contains client tax IDs and fee balances. Keep it on an office drive, not personal email or chat.</span>
              <div className="flex flex-wrap items-center gap-2">
                {backupMsg && (backupMsg.error ? <span className="text-xs text-danger">{backupMsg.text}</span> : <Saved>{backupMsg.text}</Saved>)}
                <input
                  id="settings-restore-json"
                  type="file"
                  accept=".json,application/json"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (!file) return;
                    const text = await file.text();
                    const res = parseFullBackupJson(text);
                    if (res.error || !res.parsed) {
                      showBackupMsg(res.error || 'Invalid backup file', true);
                      return;
                    }
                    setPendingRestore(res.parsed);
                  }}
                />
                <Button
                  variant="secondary"
                  icon={Upload}
                  onClick={() => document.getElementById('settings-restore-json')?.click()}
                >
                  Restore JSON
                </Button>
                <Button icon={Download} onClick={downloadBackup}>
                  Download JSON
                </Button>
                <Button variant="primary" icon={Download} onClick={downloadExcel}>
                  Download Excel
                </Button>
              </div>
            </div>
          </Card>

          {isConnected && (
            <Card>
              <CardHeader
                title="Weekly Database Backups"
                description="Automatic weekly recovery snapshots saved inside Supabase (keeps the newest 12)"
                actions={
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={Database}
                    disabled={takingDbBackup}
                    onClick={async () => {
                      setTakingDbBackup(true);
                      const res = await takeDbBackup('manual');
                      setTakingDbBackup(false);
                      if (res.error) {
                        showBackupMsg(res.error, true);
                      } else {
                        showBackupMsg('Database snapshot saved');
                        await loadDbBackups();
                      }
                    }}
                  >
                    {takingDbBackup ? 'Backing up…' : 'Backup Now'}
                  </Button>
                }
              />
              {dbBackupsError ? (
                <div className="p-4 text-xs text-danger">
                  Could not load database backups: {dbBackupsError}
                </div>
              ) : dbBackupsLoading && dbBackups.length === 0 ? (
                <div className="p-4 text-xs text-fg-subtle">Loading snapshots…</div>
              ) : dbBackups.length === 0 ? (
                <div className="p-4 text-sm text-fg-muted">
                  No database snapshots yet. A weekly snapshot is saved automatically when an administrator signs in, or click <strong>Backup Now</strong>.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Type</th>
                        <th>Contents</th>
                        <th className="text-right">Size</th>
                        <th className="text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {dbBackups.map((b) => (
                        <tr key={b.id}>
                          <td className="num text-xs text-fg">
                            {new Date(b.createdAt).toLocaleString('en-IN', {
                              day: '2-digit',
                              month: 'short',
                              year: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </td>
                          <td>
                            <Badge>{backupTypeLabel(b.backupType)}</Badge>
                          </td>
                          <td className="text-xs text-fg-muted">{backupSummaryCount(b.rowCounts)}</td>
                          <td className="num text-xs text-fg-subtle">{formatBytes(b.sizeBytes)}</td>
                          <td className="text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <Button
                                size="sm"
                                variant="ghost"
                                icon={Download}
                                onClick={async () => {
                                  const res = await fetchDbBackupPayload(b.id);
                                  if (res.error || !res.payload) {
                                    showBackupMsg(res.error || 'Download failed', true);
                                    return;
                                  }
                                  const stamp = b.createdAt.slice(0, 10);
                                  downloadJsonObject(res.payload, `shameer-db-snapshot-${stamp}.json`);
                                  onBackupDownloaded?.('JSON');
                                }}
                              >
                                Download
                              </Button>
                              <Button
                                size="sm"
                                variant="secondary"
                                icon={RotateCcw}
                                onClick={async () => {
                                  const res = await fetchDbBackupPayload(b.id);
                                  if (res.error || !res.payload) {
                                    showBackupMsg(res.error || 'Could not load snapshot', true);
                                    return;
                                  }
                                  const parsed = parseFullBackupObject(res.payload);
                                  if (parsed.error || !parsed.parsed) {
                                    showBackupMsg(parsed.error || 'Invalid snapshot', true);
                                    return;
                                  }
                                  setPendingRestore(parsed.parsed);
                                }}
                              >
                                Restore
                              </Button>
                              <IconButton
                                icon={Trash2}
                                label="Delete backup"
                                size="sm"
                                onClick={() => setDeleteBackupTarget(b)}
                                className="text-fg-subtle hover:text-danger"
                              />
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          )}

          <Modal
            isOpen={!!pendingRestore}
            onClose={() => !isRestoring && setPendingRestore(null)}
            size="md"
            title="Restore Backup"
            description={
              pendingRestore
                ? `${pendingRestore.source === 'db-snapshot' ? 'Database snapshot' : 'Local JSON backup'} · ${new Date(pendingRestore.exportedAt).toLocaleString('en-IN')}`
                : undefined
            }
            footer={
              <>
                <Button variant="ghost" onClick={() => setPendingRestore(null)} disabled={isRestoring}>
                  Cancel
                </Button>
                <Button variant="primary" onClick={handleConfirmRestore} disabled={isRestoring}>
                  {isRestoring ? 'Restoring…' : 'Restore Backup'}
                </Button>
              </>
            }
          >
            {pendingRestore && (
              <div className="space-y-4">
                <p className="text-sm text-fg-muted">
                  Matching records will be updated and missing records will be added back. Existing records that are not in this backup are kept untouched.
                  {isConnected && ' A safety snapshot is taken automatically before restoring.'}
                </p>
                <MetricGrid className="grid-cols-2 sm:grid-cols-4 shadow-none">
                  <Metric label="Clients" value={pendingRestore.counts.clients} className="py-2.5" />
                  <Metric label="Tasks" value={pendingRestore.counts.tasks} className="py-2.5" />
                  <Metric label="Debtors" value={pendingRestore.counts.debtors} className="py-2.5" />
                  <Metric label="Invoices" value={pendingRestore.counts.billings} className="py-2.5" />
                  <Metric label="Master Data" value={pendingRestore.counts.masterData} className="py-2.5" />
                  <Metric label="ITR" value={pendingRestore.counts.itrFilings} className="py-2.5" />
                  <Metric label="GST" value={pendingRestore.counts.gstReturns} className="py-2.5" />
                  <Metric label="Calls" value={pendingRestore.counts.calls} className="py-2.5" />
                </MetricGrid>
              </div>
            )}
          </Modal>

          <ConfirmDialog
            isOpen={!!deleteBackupTarget}
            onClose={() => setDeleteBackupTarget(null)}
            title="Delete database backup?"
            description={
              deleteBackupTarget
                ? `Remove "${deleteBackupTarget.label}" permanently? Live CRM data is not affected.`
                : ''
            }
            confirmLabel="Delete Backup"
            danger
            onConfirm={async () => {
              if (!deleteBackupTarget) return;
              const res = await deleteDbBackup(deleteBackupTarget.id);
              if (res.error) showBackupMsg(res.error, true);
              else {
                showBackupMsg('Backup deleted');
                await loadDbBackups();
              }
              setDeleteBackupTarget(null);
            }}
          />
          </div>
        )}

        {section === 'appearance' && (
          <div className="space-y-6">
            <Card>
              <CardHeader
                title="Appearance"
                description="Standard workspace themes with colour accents. Theme preference is saved locally on this device."
              />
              <div className="p-4 space-y-5">
                {/* Primary Themes: Firm Signature (Light) & Midnight Zinc (Dark) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {[...LIGHT_THEMES.filter((t) => t.id === 'navy-light'), ...DARK_THEMES.filter((t) => t.id === 'zinc-dark')].map((t) => {
                    const isSelected = activeTheme === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => {
                          (onSelectTheme || onSelectPalette)?.(t.id);
                          if (!colourAccents) onToggleColourAccents?.(true);
                        }}
                        className={cn(
                          'p-3 rounded-[6px] border text-left transition-colors flex flex-col gap-2 focus:outline-none focus:ring-1 focus:ring-accent',
                          isSelected
                            ? 'border-accent bg-accent/5 ring-1 ring-accent'
                            : 'border-line bg-surface hover:border-line-strong hover:bg-hover'
                        )}
                      >
                        <div
                          className="w-full h-8 rounded-[4px] border border-line-strong/30 flex items-center justify-between px-2.5"
                          style={{ backgroundColor: t.canvas }}
                        >
                          <span className="w-3 h-3 rounded-[3px] shrink-0" style={{ backgroundColor: t.accent }} />
                          {isSelected && <Check className="w-3.5 h-3.5 text-accent shrink-0" strokeWidth={2.5} />}
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-medium text-fg">{t.name}</span>
                          <span className="text-2xs uppercase tracking-wider text-fg-subtle">{t.category}</span>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Small Advanced Colours for Admins */}
                <div className="pt-2 border-t border-line">
                  <button
                    type="button"
                    onClick={() => setShowAdvancedColours((v) => !v)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-fg-subtle hover:text-fg transition-colors"
                  >
                    <ChevronDown className={cn('w-3.5 h-3.5 transition-transform', showAdvancedColours && 'rotate-180')} />
                    <span>Advanced colours</span>
                  </button>

                  {showAdvancedColours && (
                    <div className="mt-3 space-y-4">
                      <div>
                        <div className="text-2xs font-semibold uppercase tracking-wider text-fg-subtle mb-2">Other light palettes</div>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                          {LIGHT_THEMES.filter((t) => t.id !== 'navy-light').map((t) => {
                            const isSelected = activeTheme === t.id;
                            return (
                              <button
                                key={t.id}
                                type="button"
                                title={t.description}
                                onClick={() => (onSelectTheme || onSelectPalette)?.(t.id)}
                                className={cn(
                                  'p-2 rounded-[6px] border text-left transition-colors flex flex-col gap-1.5 focus:outline-none focus:ring-1 focus:ring-accent',
                                  isSelected ? 'border-accent bg-accent/5 ring-1 ring-accent' : 'border-line bg-surface hover:border-line-strong hover:bg-hover'
                                )}
                              >
                                <div className="w-full h-6 rounded-[4px] border border-line-strong/30 flex items-center justify-between px-2" style={{ backgroundColor: t.canvas }}>
                                  <span className="w-2.5 h-2.5 rounded-[3px] shrink-0" style={{ backgroundColor: t.accent }} />
                                  {isSelected && <Check className="w-3 h-3 text-accent shrink-0" strokeWidth={2.5} />}
                                </div>
                                <span className="text-xs font-medium text-fg truncate w-full">{t.name}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div>
                        <div className="text-2xs font-semibold uppercase tracking-wider text-fg-subtle mb-2">Other dark palettes</div>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                          {DARK_THEMES.filter((t) => t.id !== 'zinc-dark').map((t) => {
                            const isSelected = activeTheme === t.id;
                            return (
                              <button
                                key={t.id}
                                type="button"
                                title={t.description}
                                onClick={() => (onSelectTheme || onSelectPalette)?.(t.id)}
                                className={cn(
                                  'p-2 rounded-[6px] border text-left transition-colors flex flex-col gap-1.5 focus:outline-none focus:ring-1 focus:ring-accent',
                                  isSelected ? 'border-accent bg-accent/5 ring-1 ring-accent' : 'border-line bg-surface hover:border-line-strong hover:bg-hover'
                                )}
                              >
                                <div className="w-full h-6 rounded-[4px] border border-line-strong/30 flex items-center justify-between px-2" style={{ backgroundColor: t.canvas }}>
                                  <span className="w-2.5 h-2.5 rounded-[3px] shrink-0" style={{ backgroundColor: t.accent }} />
                                  {isSelected && <Check className="w-3 h-3 text-accent shrink-0" strokeWidth={2.5} />}
                                </div>
                                <span className="text-xs font-medium text-fg truncate w-full">{t.name}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </Card>

            <Card>
              <div className="flex items-center justify-between gap-4 px-4 py-4">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-fg">Colour accents</div>
                  <div className="text-xs text-fg-subtle mt-0.5">
                    Section colours on sidebar icons and page titles, and coloured badges for clients and team members. Turn off for a plain grey look.
                    Status colours (overdue, paid) always stay on. Saved on this device.
                  </div>
                </div>
                <Toggle label="Colour accents" checked={colourAccents} onChange={(v) => onToggleColourAccents?.(v)} />
              </div>
            </Card>
          </div>
        )}
      </div>

      <PwaInstallModal
        isOpen={isInstallModalOpen}
        onClose={() => setIsInstallModalOpen(false)}
        isIOS={isIOS}
        canNativeInstall={isInstallable}
        onNativeInstall={promptInstall}
      />
    </div>
  );
};

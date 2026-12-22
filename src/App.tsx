import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { Check, RefreshCw, ShieldAlert, AlertCircle } from 'lucide-react';

import { Sidebar } from './components/Sidebar';
import { Header } from './components/Header';
import { PwaInstallBanner } from './components/PwaInstallBanner';
import { OverviewStats } from './components/OverviewStats';
import { ComplianceTaskManager } from './components/ComplianceTaskManager';
import { ITRFilingsManager } from './components/ITRFilingsManager';
import { ClientDirectory } from './components/ClientDirectory';
import { DebtorsManager } from './components/DebtorsManager';
import { GSTComplianceTracker } from './components/GSTComplianceTracker';
import { StaffWorkloadView } from './components/StaffWorkloadView';
import { SHOW_OWNER } from './config/features';
import { FeeAccess } from './utils/feeAccess';
import { StaffTicketDesk } from './components/StaffTicketDesk';
import { EmployeeManagement } from './components/EmployeeManagement';
import { ActivityHistory } from './components/ActivityHistory';
import { WhatsAppModal } from './components/WhatsAppModal';
import { ClientDetailDrawer } from './components/ClientDetailDrawer';
import { NewTaskModal } from './components/NewTaskModal';
import { NewTicketModal } from './components/NewTicketModal';
import { NewClientModal } from './components/NewClientModal';
import { CommandPalette } from './components/CommandPalette';
import { LoginView, SetNewPasswordView } from './components/LoginView';
import { PracticeConfigManager } from './components/PracticeConfigManager';
import { ChangePasswordModal } from './components/ChangePasswordModal';
import { InvoiceGeneratorModal, InvoiceLineItem } from './components/InvoiceGeneratorModal';
import { InvoicesManager } from './components/InvoicesManager';
import { OtherAssignmentsManager } from './components/OtherAssignmentsManager';
import { MasterDataManager } from './components/MasterDataManager';
import { MasterDataCategory, MasterDataRecord, TaskCategory } from './types/crm';
import { Avatar, Button, Card, EmptyState, PageHeader } from './components/ui';
import { sendToGroup } from './utils/whatsapp';
import { ensureWeeklyDbBackup } from './services/backupService';

import {
  fetchPracticeConfigs,
  savePracticeConfigOption,
  removePracticeConfigOption,
  fetchClientsFromDb,
  saveClientToDb,
  fetchTasksFromDb,
  saveTaskToDb,
  updateTaskStatusInDb,
  updateTaskInDb,
  updateItrFilingInDb,
  fetchProfilesFromDb,
  updateProfileInDb,
  updateClientInDb,
  deleteClientFromDb,
  deleteTaskFromDb,
  deleteItrFilingFromDb,
  deleteTicketFromDb,
  deleteDebtorFromDb,
  fetchItrFilingsFromDb,
  updateItrFilingStatusInDb,
  fetchDebtorsFromDb,
  saveDebtorToDb as saveDebtorRow,
  saveTasksToDb,
  INVOICE_NUMBER_TAKEN,
  clearOldDataCopies,
  syncMissingDebtorsToDb,
  importDebtorWorkbookToDb,
  fetchBillingsFromDb,
  saveBillingToDb,
  deleteBillingFromDb,
  fetchGstReturnsFromDb,
  markGstFiledInDb,
  withGstPriority,
  fetchTicketsFromDb,
  saveTicketToDb,
  updateTicketInDb,
  fetchActivityLogsFromDb,
  saveActivityLogToDb,
  pruneOldActivityLogsInDb,
  fetchMasterDataFromDb,
  saveMasterDataRecordToDb,
  bulkSaveMasterDataToDb,
  deleteMasterDataRecordFromDb,
  clearLocalDataCache,
  DEFAULT_PRACTICE_CONFIGS,
} from './services/dbSyncService';
import { isSupabaseConfigured, writeActivity } from './services/supabaseClient';
import { fetchCredentials, fetchDscRecords } from './services/vaultService';
import { MASTER_TO_CREDENTIAL } from './utils/credentials';
import { idsFromUsername, isValidGstin } from './utils/identifiers';
import { byPriorityThenDue, daysUntil, isDone, isOpen } from './utils/work';
import { ImportClientsModal } from './components/ImportClientsModal';
import { PasswordManager } from './components/PasswordManager';
import { DscTracker } from './components/DscTracker';
import type { BulkCategory } from './config/services';
import { dscState } from './utils/credentials';
import { lastEndedQuarter, monthKeyToPeriod, periodToMonthKey, quartersOfYear } from './utils/period';
import { ImportCandidate, ImportPlan, buildImportTasks, findClientByName } from './utils/workImport';
import {
  adminCreateMember,
  adminSetActive,
  adminSetPassword,
  adminDeleteMember,
  getSession,
  NewMemberInput,
  onAuthChange,
  profileForSession,
  signOut,
} from './services/authService';
import {
  AppPreferences,
  FirmProfileSettings,
  WhatsAppTemplateSettings,
  getStoredFirmProfile,
  getStoredPreferences,
  getStoredWhatsAppTemplates,
  loadRemoteSettings,
  loadSharedSetting,
  saveSharedSetting,
  savePreferences,
  FIRM_ONEDRIVE_ROOT_URL,
  saveStoredFirmProfile,
  saveStoredWhatsAppTemplates,
} from './services/firmConfigService';
import { currentFyRange, localIsoDate } from './utils/date';
import { isDraftInvoice,
  adjustBilling,
  adjustPayment,
  applyBilling,
  applyPayment,
  autoAdvanceDebtorsToIST,
  billingMatchesParty,
  normalizeEntityName,
  collectMonths,
  createDebtorFromClient,
  currentMonthKey,
  findClientForDebtor,
  findDebtorForBilling,
  findDebtorForClient,
  invoiceBalanceDueOf,
  invoicePaidOf,
  invoiceTotalOf,
  monthLabel,
  startMonth,
  recalcDebtor,
  setDebtorBalance,
} from './utils/debtors';
import { autoAdvanceMasterDataToIST, getValuesForPeriod, isVisibleInPeriod, normalizeConstitution, startNextMasterPeriod } from './utils/masterData';
import type { DebtorWorkbookResult } from './utils/debtorWorkbook';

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
} from './data/sampleData';
import type {
  ActivityLog,
  Client,
  DebtorRecord,
  DscRecord,
  FilingStatus,
  GSTComplianceItem,
  ITRFiling,
  ITRStatus,
  MonthlyTask,
  OfficeBillingEntry,
  PortalCredential,
  StaffMember,
  StaffTicket,
  TicketStatus,
  UserProfile,
  WorkPriority,
} from './types/crm';

/** Sample records are used only when no database is configured (local preview). */
const LOCAL_MODE = !isSupabaseConfigured();

/**
 * Sample data only (no database, no login): `?as=staff` opens the CRM as a staff member, and
 * `?as=staff-view` or `?as=staff-fees` as one who may see, or also record, fees. Used by the tests.
 */
const sampleUser = (profiles: UserProfile[]): UserProfile | null => {
  const as = new URLSearchParams(window.location.search).get('as') || '';
  const staff = as.startsWith('staff') ? profiles.find((p) => p.role === 'employee') : undefined;
  if (!staff) return profiles[0] || null;
  return { ...staff, canAccessFinancials: as !== 'staff', canEditPayments: as === 'staff-fees' };
};
// Remove data copies (including passwords) that earlier versions kept in this browser.
clearOldDataCopies();
const seed = <T,>(sample: T[]): T[] => (LOCAL_MODE ? sample : []);

const EXCLUDED_DEBTOR_CLIENTS_KEY = 'sa_debtor_excluded_clients';

const readExcludedDebtorClients = (): Set<string> => {
  try {
    const raw = localStorage.getItem(EXCLUDED_DEBTOR_CLIENTS_KEY);
    return new Set(raw ? JSON.parse(raw) : []);
  } catch {
    return new Set();
  }
};

const writeExcludedDebtorClients = (set: Set<string>, shareWithTeam = true) => {
  try {
    localStorage.setItem(EXCLUDED_DEBTOR_CLIENTS_KEY, JSON.stringify(Array.from(set)));
  } catch {}
  // Only administrators can write shared settings; for staff this quietly does nothing.
  if (shareWithTeam) saveSharedSetting(EXCLUDED_DEBTOR_CLIENTS_KEY, Array.from(set)).catch(() => {});
};

export function App() {
  const [activeTab, setActiveTab] = useState<string>('dashboard');
  const [selectedStaffId, setSelectedStaffId] = useState<string | null>(null);
  const [isUpdateReady, setIsUpdateReady] = useState<boolean>(() => Boolean(window.__crmUpdateReady));
  const [isApplyingUpdate, setIsApplyingUpdate] = useState(false);

  useEffect(() => {
    const onSwUpdate = () => setIsUpdateReady(true);
    window.addEventListener('crm-sw-update', onSwUpdate);
    return () => window.removeEventListener('crm-sw-update', onSwUpdate);
  }, []);

  // ---------------------------------------------------------------- theme
  const [activeTheme, setActiveTheme] = useState<string>(() => localStorage.getItem('crm-active-theme') || 'navy-light');
  // Section colours and coloured avatars; per device, like the theme.
  const [colourAccents, setColourAccents] = useState<boolean>(() => localStorage.getItem('crm-colour-accents') !== 'off');
  useEffect(() => {
    document.documentElement.setAttribute('data-accents', colourAccents ? 'on' : 'off');
    localStorage.setItem('crm-colour-accents', colourAccents ? 'on' : 'off');
  }, [colourAccents]);
  const isDark = activeTheme.endsWith('-dark');
  const theme: 'light' | 'dark' = isDark ? 'dark' : 'light';

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', activeTheme);
    // Sync dark class for logo swapping (dark vs light logo)
    root.classList.toggle('dark', isDark);
    localStorage.setItem('crm-active-theme', activeTheme);
  }, [activeTheme, isDark]);

  const toggleTheme = () => {
    const base = activeTheme.replace(/-(light|dark)$/, '');
    const target = isDark ? `${base}-light` : `${base}-dark`;
    setActiveTheme(target);
  };

  // ------------------------------------------------------- command palette
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsCommandPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // -------------------------------------------------------------- auth
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(LOCAL_MODE);
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [isChangePasswordOpen, setIsChangePasswordOpen] = useState(false);
  const [initialTaskCategory, setInitialTaskCategory] = useState<TaskCategory>('monthly');
  const [initialTaskService, setInitialTaskService] = useState<string | undefined>(undefined);
  const [isCategoryLocked, setIsCategoryLocked] = useState(false);
  const [activeMonthlyServiceTab, setActiveMonthlyServiceTab] = useState<string>('All');
  const [activeQuarterlyServiceTab, setActiveQuarterlyServiceTab] = useState<string>('All');
  const [activeAnnualPillarTab, setActiveAnnualPillarTab] = useState<string>('All');
  const [activeAnnualSubTab, setActiveAnnualSubTab] = useState<string>('All');

  const handleOpenNewTaskWithService = (category: TaskCategory, service?: string, lock = true) => {
    setInitialTaskCategory(category);
    setInitialTaskService(service);
    setIsCategoryLocked(lock);
    setIsNewTaskOpen(true);
  };

  const handleSelectTabWithService = (tabId: string, serviceName: string) => {
    setActiveTab(tabId);
    setIsMobileSidebarOpen(false);

    if (tabId === 'monthly') {
      const s = serviceName.toLowerCase();
      if (s === 'all') {
        setActiveMonthlyServiceTab('All');
      } else {
        if (s.includes('gst')) setActiveMonthlyServiceTab('GST');
        else if (s.includes('tds')) setActiveMonthlyServiceTab('TDS Payment');
        else if (s.includes('pf')) setActiveMonthlyServiceTab('PF Filing');
        else if (s.includes('esi')) setActiveMonthlyServiceTab('ESI Filing');
        else if (s.includes('accounting') || s.includes('bookkeeping')) setActiveMonthlyServiceTab('Accounting and Bookkeeping');
        else if (s.includes('mis')) setActiveMonthlyServiceTab('Monthly MIS Report');
        else {
          setActiveMonthlyServiceTab('All');
        }
      }
    } else if (tabId === 'quarterly') {
      const s = serviceName.toLowerCase();
      if (s === 'all') {
        setActiveQuarterlyServiceTab('All');
      } else {
        if (s.includes('gst') || s.includes('cmp') || s.includes('qrmp')) setActiveQuarterlyServiceTab('GST (QRMP / CMP-08)');
        else if (s.includes('tds')) setActiveQuarterlyServiceTab('TDS (24Q / 26Q / 27Q)');
        else {
          setActiveQuarterlyServiceTab('All');
        }
      }
    } else if (tabId === 'itr') {
      const s = serviceName.toLowerCase();
      if (s.includes('itr - individual')) {
        setActiveAnnualPillarTab('Income Tax Return');
        setActiveAnnualSubTab('Individual');
      } else if (s.includes('itr - business')) {
        setActiveAnnualPillarTab('Income Tax Return');
        setActiveAnnualSubTab('Business');
      } else if (s.includes('itr - tax audit')) {
        setActiveAnnualPillarTab('Income Tax Return');
        setActiveAnnualSubTab('Tax Audit');
      } else if (s.includes('itr - company')) {
        setActiveAnnualPillarTab('Income Tax Return');
        setActiveAnnualSubTab('Company');
      } else if (s.includes('tax audit')) {
        setActiveAnnualPillarTab('Audit');
        setActiveAnnualSubTab('Tax Audit');
      } else if (s.includes('statutory audit')) {
        setActiveAnnualPillarTab('Audit');
        setActiveAnnualSubTab('Statutory Audit');
      } else if (s.includes('gstr-9c')) {
        setActiveAnnualPillarTab('Audit');
        setActiveAnnualSubTab('GSTR-9C');
      } else if (s.includes('gstr-9')) {
        setActiveAnnualPillarTab('Audit');
        setActiveAnnualSubTab('GSTR-9');
      } else if (s.includes('aoc') || s.includes('mgt')) {
        setActiveAnnualPillarTab('ROC Compliance');
        setActiveAnnualSubTab('AOC 4 & MGT 7/7A');
      } else if (s.includes('dpt')) {
        setActiveAnnualPillarTab('ROC Compliance');
        setActiveAnnualSubTab('DPT-3');
      } else {
        setActiveAnnualPillarTab('All');
        setActiveAnnualSubTab('All');
      }
    }
  };

  useEffect(() => {
    if (LOCAL_MODE) return;
    let mounted = true;
    getSession().then((s) => {
      if (!mounted) return;
      setSession(s);
      setAuthReady(true);
    });
    const unsubscribe = onAuthChange((event, s) => {
      if (event === 'PASSWORD_RECOVERY') setRecoveryMode(true);
      setSession(s);
    });
    return () => {
      mounted = false;
      unsubscribe();
    };
  }, []);

  // -------------------------------------------------------------- data
  const [profiles, setProfiles] = useState<UserProfile[]>(seed(SAMPLE_PROFILES));
  const [clients, setClients] = useState<Client[]>(seed(SAMPLE_CLIENTS));
  const [monthlyTasks, setMonthlyTasks] = useState<MonthlyTask[]>(seed(SAMPLE_TASKS));
  const [itrFilings, setItrFilings] = useState<ITRFiling[]>(seed(SAMPLE_ITR));
  const [debtors, setDebtors] = useState<DebtorRecord[]>(seed(SAMPLE_DEBTORS));
  const [billings, setBillings] = useState<OfficeBillingEntry[]>(seed(SAMPLE_BILLINGS));
  const [gstCompliance, setGstCompliance] = useState<GSTComplianceItem[]>(seed(SAMPLE_GST_RETURNS).map((i) => withGstPriority(i)));
  const [tickets, setTickets] = useState<StaffTicket[]>(seed(SAMPLE_TICKETS));
  const [masterData, setMasterData] = useState<MasterDataRecord[]>([]);
  const [credentials, setCredentials] = useState<PortalCredential[]>([]);
  const [dscRecords, setDscRecords] = useState<DscRecord[]>([]);
  /** False until the database update that adds the Password Manager and DSC tables is applied. */
  const [vaultReady, setVaultReady] = useState(true);
  const [activityLogs, setActivityLogs] = useState<ActivityLog[]>(seed(SAMPLE_ACTIVITY_LOGS));
  const [practiceConfigs, setPracticeConfigs] = useState<Record<string, string[]>>(DEFAULT_PRACTICE_CONFIGS);
  const [preferences, setPreferences] = useState<AppPreferences>(getStoredPreferences);
  const [firmProfile, setFirmProfile] = useState<FirmProfileSettings>(getStoredFirmProfile);
  const [templates, setTemplates] = useState<WhatsAppTemplateSettings>(getStoredWhatsAppTemplates);
  const [dataState, setDataState] = useState<'idle' | 'loading' | 'ready' | 'error'>(LOCAL_MODE ? 'ready' : 'idle');

  // In local mode the first sample admin is always signed in; otherwise the session decides.
  const currentUser: UserProfile | null = LOCAL_MODE ? sampleUser(profiles) : profileForSession(session, profiles);
  const isAdmin = currentUser?.role === 'admin';
  const canViewFees = Boolean(currentUser && (isAdmin || currentUser.canAccessFinancials));
  const canEditFees = Boolean(currentUser && (isAdmin || (currentUser.canAccessFinancials && currentUser.canEditPayments)));

  const lastLoadedAtRef = useRef<number>(0);
  const hasOpenEditModalRef = useRef<boolean>(false);

  /**
   * Loads everything. A silent refresh keeps the current screen when it fails, and is thrown away
   * when something was saved while it was running, so it never puts back an older value.
   */
  const loadAll = useCallback(async (silent = false): Promise<boolean> => {
    if (silent && writeActivity.inFlight > 0) return false;
    const writesBefore = writeActivity.started;
    if (!silent) setDataState('loading');
    try {
      const [cfg, cl, tk, pr, itr, deb, bil, gst, tix, logs, settings, md, cred, dsc, activeSession] = await Promise.all([
        fetchPracticeConfigs(),
        fetchClientsFromDb(),
        fetchTasksFromDb(),
        fetchProfilesFromDb(),
        fetchItrFilingsFromDb(),
        fetchDebtorsFromDb(),
        fetchBillingsFromDb(),
        fetchGstReturnsFromDb(),
        fetchTicketsFromDb(),
        fetchActivityLogsFromDb(),
        loadRemoteSettings(),
        fetchMasterDataFromDb(),
        fetchCredentials(),
        fetchDscRecords(),
        LOCAL_MODE ? Promise.resolve(null) : getSession(),
      ]);
      const me = profileForSession(activeSession, pr);
      // Staff without fee access cannot see debtor accounts, so an empty list says nothing to them.
      const canSaveAccounts = Boolean(me && (me.role === 'admin' || (me.canAccessFinancials && me.canEditPayments)));
      const sharedExcluded = await loadSharedSetting<string[]>(EXCLUDED_DEBTOR_CLIENTS_KEY);
      if (Array.isArray(sharedExcluded)) writeExcludedDebtorClients(new Set(sharedExcluded), false);
      const debRollover = autoAdvanceDebtorsToIST(deb);
      const mdRollover = autoAdvanceMasterDataToIST(md);

      // Ensure every active client in Clients directory has a Debtor account
      const excludedClients = readExcludedDebtorClients();
      const targetMonth = collectMonths(debRollover.updated).pop() || debRollover.currentKey;
      let nextSNo = debRollover.updated.reduce((max, d) => Math.max(max, d.sNo || 0), 0) + 1;
      const missingDebtors: DebtorRecord[] = [];
      for (const client of canSaveAccounts ? cl : []) {
        if (client.status === 'Archived' || excludedClients.has(client.id)) continue;
        const existingDebtor = findDebtorForClient(debRollover.updated, client);
        if (!existingDebtor) {
          missingDebtors.push(createDebtorFromClient(client, nextSNo++, pr, targetMonth, 0));
        }
      }
      const syncedDebtors = missingDebtors.length > 0 ? [...debRollover.updated, ...missingDebtors] : debRollover.updated;

      if (silent && (writeActivity.inFlight > 0 || writeActivity.started !== writesBefore)) return false;

      setCredentials(cred.items);
      setDscRecords(dsc.items);
      setVaultReady(cred.ready && dsc.ready);
      setPracticeConfigs(cfg);
      setClients(cl);
      setMonthlyTasks(tk);
      setProfiles(pr);
      setItrFilings(itr);
      setDebtors(syncedDebtors);
      setBillings(bil);
      setGstCompliance(gst.map((i) => withGstPriority(i, settings.preferences.dueSoonDays)));
      setTickets(tix);
      setActivityLogs(logs);
      setMasterData(mdRollover.updated);
      setPreferences(settings.preferences);
      setFirmProfile(settings.firmProfile);
      setTemplates(settings.templates);
      lastLoadedAtRef.current = Date.now();
      setDataState('ready');

      // Persist automatic IST month/year rollovers and missing client debtors in the background
      if (canSaveAccounts && debRollover.changed.length > 0) {
        Promise.all(debRollover.changed.map((d) => saveDebtorRow(d, deb.find((x) => x.id === d.id)))).catch(() => {});
      }
      if (missingDebtors.length > 0) {
        syncMissingDebtorsToDb(missingDebtors)
          .then((res) => {
            if (res.debtors) setDebtors(res.debtors);
          })
          .catch(() => {});
      }
      if (mdRollover.changed.length > 0) {
        bulkSaveMasterDataToDb(mdRollover.changed).catch(() => {});
      }
      return true;
    } catch (err) {
      console.error('Load failed:', err);
      if (!silent) setDataState('error');
      return false;
    }
  }, []);

  const sessionUserId = session?.user.id;
  useEffect(() => {
    if (LOCAL_MODE || !sessionUserId) return;
    loadAll();
  }, [sessionUserId, loadAll]);

  // Automatically keep a weekly snapshot in Supabase when an admin opens the CRM.
  const weeklyBackupCheckedRef = useRef<string | null>(null);
  useEffect(() => {
    if (LOCAL_MODE || !isAdmin || dataState !== 'ready' || !sessionUserId) return;
    if (weeklyBackupCheckedRef.current === sessionUserId) return;
    weeklyBackupCheckedRef.current = sessionUserId;
    ensureWeeklyDbBackup().then((snap) => {
      if (snap) {
        addActivityLog('Weekly backup created', snap.label, undefined, 'Security');
      }
    });
  }, [isAdmin, dataState, sessionUserId]);

  // Keeps every open computer up to date: on returning to the tab, and every 90 seconds while it is open.
  // Never while a dialog is open or something is being typed.
  useEffect(() => {
    if (LOCAL_MODE || !sessionUserId) return;
    const refresh = (minAge: number) => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastLoadedAtRef.current < minAge) return;
      if (hasOpenEditModalRef.current || document.querySelector('[role="dialog"]')) return;
      loadAll(true);
    };
    const onVisible = () => refresh(20_000);
    const timer = window.setInterval(() => refresh(85_000), 90_000);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [sessionUserId, loadAll]);

  const monthlyWorkTasks = useMemo(
    () => monthlyTasks.filter((t) => !t.category || t.category === 'monthly' || t.category === 'weekly'),
    [monthlyTasks]
  );
  const quarterlyTasks = useMemo(
    () => monthlyTasks.filter((t) => t.category === 'quarterly'),
    [monthlyTasks]
  );
  const otherAssignmentTasks = useMemo(
    () => monthlyTasks.filter((t) => t.category === 'other'),
    [monthlyTasks]
  );
  const annualTasks = useMemo(
    () => monthlyTasks.filter((t) => t.category === 'annual'),
    [monthlyTasks]
  );

  const mappedAnnualTasksToITR: ITRFiling[] = useMemo(() => {
    return annualTasks.map((t) => {
      const client = clients.find((c) => c.id === t.clientId);
      let status: ITRStatus = 'Draft Computation';
      if (t.status === 'Filed' || t.status === 'Completed') status = 'Filed & e-Verified';
      else if (t.status === 'Under Review') status = '26AS Reconciled';
      else if (t.status === 'Docs Pending' || t.status === 'Overdue') status = 'Docs Pending';
      else if (t.status === 'Draft Ready') status = 'Client Confirmed';
      else if (t.status === 'In Progress') status = 'Draft Computation';

      const fyToAy = (fyStr: string): string => {
        const m = /(\d{4})\s*[-–/]\s*(\d{2,4})/.exec(fyStr);
        if (!m) return fyStr.startsWith('AY') ? fyStr : `AY ${fyStr}`;
        const start = Number(m[1]) + 1;
        return `AY ${start}-${String((start + 1) % 100).padStart(2, '0')}`;
      };
      const rawFy = t.period?.startsWith('FY') ? t.period : (t.financialYear ? `FY ${t.financialYear}` : currentFyRange().prevFyLabel);
      const computedAy = t.period?.startsWith('AY') ? t.period : fyToAy(t.financialYear || rawFy);

      return {
        id: t.id,
        clientId: t.clientId,
        clientName: t.tradeName || t.clientName,
        pan: client?.pan || (isValidGstin(t.gstin) ? t.gstin.slice(2, 12) : ''),
        entityType: client?.entityType || 'Individual',
        itrForm: t.filingType as ITRFiling['itrForm'],
        fromTask: true,
        assessmentYear: computedAy,
        financialYear: rawFy,
        assignedStaffId: t.assignedStaffId,
        status,
        dueDate: t.dueDate,
        regime: 'New Regime (115BAC)',
        taxLiabilityOrRefund: t.taxPayable || 0,
        acknowledgmentNo: t.arnNumber || undefined,
        lastActivity: t.lastUpdated || 'Recently added',
        phone: t.phone || client?.phone || '',
        estimatedFee: t.estimatedFee,
        priority: t.priority,
        filedDate: t.filedDate,
      };
    });
  }, [annualTasks, clients]);

  const combinedAnnualFilings = useMemo(() => {
    const taskIds = new Set(mappedAnnualTasksToITR.map((t) => t.id));
    return [...mappedAnnualTasksToITR, ...itrFilings.filter((i) => !taskIds.has(i.id))];
  }, [mappedAnnualTasksToITR, itrFilings]);

  /** The item to show for a client: something still open if there is any, most urgent first. */
  const byPriorityFirst = <T extends { status: string; priority?: string; dueDate?: string }>(items: T[]): T | null =>
    items.filter((i) => isOpen(i.status)).sort(byPriorityThenDue)[0] || items[0] || null;

  const finishedThisMonth = (tasks: MonthlyTask[], staffId: string) =>
    tasks.filter((t) => t.assignedStaffId === staffId && isDone(t.status) && (t.filedDate || t.lastUpdated || '').slice(0, 7) === currentMonthKey()).length;

  // Staff list and per-person counts are derived from live data, never hard-coded.
  const staffList: StaffMember[] = useMemo(
    () =>
      profiles
        .filter((p) => p.status === 'Active')
        .map((p) => ({
          id: p.id,
          name: p.name,
          role: p.designation,
          initials: p.initials || p.name.slice(0, 2).toUpperCase(),
          email: p.email,
          phone: p.phone,
          assignedRecurringCount: monthlyTasks.filter((t) => t.assignedStaffId === p.id).length,
          assignedITRCount: combinedAnnualFilings.filter((i) => i.assignedStaffId === p.id).length,
          completedThisMonth: finishedThisMonth(monthlyTasks, p.id),
        })),
    [profiles, monthlyTasks, combinedAnnualFilings]
  );

  const profilesWithCounts: UserProfile[] = useMemo(
    () =>
      profiles.map((p) => ({
        ...p,
        assignedClientsCount: clients.filter((c) => c.assignedStaffId === p.id).length,
        assignedTasksCount: monthlyTasks.filter((t) => t.assignedStaffId === p.id).length,
        completedThisMonth: finishedThisMonth(monthlyTasks, p.id),
      })),
    [profiles, clients, monthlyTasks]
  );

  // ------------------------------------------------------- UI state
  const [selectedClient, setSelectedClient] = useState<Client | null>(null);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [isWhatsAppOpen, setIsWhatsAppOpen] = useState(false);
  const [whatsAppClient, setWhatsAppClient] = useState<Client | null>(null);
  const [whatsAppTask, setWhatsAppTask] = useState<MonthlyTask | null>(null);
  const [whatsAppITR, setWhatsAppITR] = useState<ITRFiling | null>(null);
  const [whatsAppDebtor, setWhatsAppDebtor] = useState<DebtorRecord | null>(null);
  const [whatsAppTicket, setWhatsAppTicket] = useState<StaffTicket | null>(null);
  const [whatsAppGST, setWhatsAppGST] = useState<GSTComplianceItem | null>(null);
  const [whatsAppInitialPhone, setWhatsAppInitialPhone] = useState<string | undefined>(undefined);
  const [isNewTaskOpen, setIsNewTaskOpen] = useState(false);
  const [isNewTicketOpen, setIsNewTicketOpen] = useState(false);
  const [importWork, setImportWork] = useState<{ category: BulkCategory; period?: string; service?: string } | null>(null);
  const importPeriods = useMemo((): Record<BulkCategory, string[]> => {
    const { fy, prevFy, fyStart } = currentFyRange();
    const [y, m] = currentMonthKey().split('-').map(Number);
    return {
      // Next month first, then back a year.
      monthly: Array.from({ length: 14 }, (_, i) => {
        const d = new Date(y, m - i, 1);
        return monthKeyToPeriod(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
      }),
      quarterly: [...quartersOfYear(fy), ...quartersOfYear(prevFy)],
      annual: Array.from({ length: 6 }, (_, i) => `FY ${fyStart - i}-${String((fyStart - i + 1) % 100).padStart(2, '0')}`),
    };
  }, []);
  const returnDueDays = { gstr1: preferences.gstr1DueDay ?? 11, gstr3b: preferences.gstr3bDueDay ?? 20, tds: preferences.tdsDueDay ?? 7 };
  const importDefaultPeriod: Record<BulkCategory, string> = {
    monthly: monthKeyToPeriod(currentMonthKey()),
    quarterly: lastEndedQuarter(),
    annual: `FY ${currentFyRange().prevFy}`,
  };
  const [isInvoiceModalOpen, setIsInvoiceModalOpen] = useState(false);
  const [invoiceModalTarget, setInvoiceModalTarget] = useState<Client | DebtorRecord | null>(null);
  const [invoicePrefillBilling, setInvoicePrefillBilling] = useState<OfficeBillingEntry | null>(null);
  const [editingClient, setEditingClient] = useState<Client | null>(null);
  hasOpenEditModalRef.current = Boolean(isInvoiceModalOpen || editingClient || isNewTaskOpen || isNewTicketOpen);
  const [toast, setToast] = useState<{ message: string; error?: boolean } | null>(null);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const toastTimer = useRef<number>();

  const showToast = (message: string, error = false) => {
    setToast({ message, error });
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), error ? 6000 : 3000);
  };

  useEffect(() => {
    const handleToast = (e: Event) => {
      const detail = (e as CustomEvent<{ message: string; error?: boolean }>).detail;
      if (detail?.message) showToast(detail.message, detail.error);
    };
    window.addEventListener('app-toast', handleToast);
    return () => window.removeEventListener('app-toast', handleToast);
  }, []);

  /** Shows a save error to the user instead of silently keeping an unsaved change. */
  const reportSave = (result: { error?: string; success?: boolean } | undefined, what: string) => {
    if (result?.error) showToast(`${what} was not saved: ${result.error}`, true);
  };

  /** Saves an account and shows the result, which includes anything another person booked meanwhile. */
  const saveDebtorToDb = async (debtor: DebtorRecord, before?: DebtorRecord) => {
    const res = await saveDebtorRow(debtor, before);
    if (res.saved) setDebtors((prev) => prev.map((d) => (d.id === res.saved!.id ? res.saved! : d)));
    return res;
  };

  const addActivityLog = (action: string, details: string, clientName?: string, category: ActivityLog['category'] = 'Task') => {
    if (!currentUser) return;
    const newLog: ActivityLog = {
      id: `log-${Date.now()}`,
      timestamp: new Date().toLocaleString('en-IN', { year: 'numeric', month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: true }),
      userName: currentUser.name,
      userRole: currentUser.role,
      action,
      details,
      clientName,
      category,
    };
    setActivityLogs((prev) => [newLog, ...prev]);
    saveActivityLogToDb(newLog).catch((err) => console.warn('Activity log not saved:', err));
  };

  // ------------------------------------------------------- session actions
  const handleLogout = useCallback(async () => {
    await addActivityLog('Signed out', 'Session ended', undefined, 'Security');
    await signOut();
    if (!LOCAL_MODE) clearLocalDataCache();
    setSession(null);
    setActiveTab('dashboard');
    setProfiles([]);
    setClients([]);
    setMonthlyTasks([]);
    setItrFilings([]);
    setDebtors([]);
    setBillings([]);
    setGstCompliance([]);
    setTickets([]);
    setMasterData([]);
    setCredentials([]);
    setDscRecords([]);
    setActivityLogs([]);
    setDataState('idle');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser?.id]);

  // Sign out after the configured period of inactivity.
  useEffect(() => {
    const minutes = preferences.idleTimeoutMinutes;
    if (LOCAL_MODE || !session || !minutes) return;
    let timer = window.setTimeout(() => handleLogout(), minutes * 60_000);
    const reset = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => handleLogout(), minutes * 60_000);
    };
    const events = ['mousedown', 'keydown', 'scroll', 'touchstart'];
    events.forEach((e) => window.addEventListener(e, reset, { passive: true }));
    return () => {
      window.clearTimeout(timer);
      events.forEach((e) => window.removeEventListener(e, reset));
    };
  }, [preferences.idleTimeoutMinutes, session, handleLogout]);

  // ------------------------------------------------------- team
  const handleAddEmployee = async (input: NewMemberInput): Promise<{ error?: string }> => {
    if (LOCAL_MODE) return { error: 'Connect the database to create logins.' };
    const res = await adminCreateMember(input);
    if (res.error) return { error: res.error };
    setProfiles(await fetchProfilesFromDb());
    showToast(`Login created for ${input.name}`);
    addActivityLog('Team member added', `Created ${input.role === 'admin' ? 'administrator' : 'staff'} login for ${input.name} (${input.email})`, undefined, 'Account');
    return {};
  };

  const handleToggleEmployeeStatus = async (userId: string): Promise<{ error?: string }> => {
    const target = profiles.find((p) => p.id === userId);
    if (!target) return {};
    const nextActive = target.status !== 'Active';
    if (!LOCAL_MODE) {
      const res = await adminSetActive(userId, nextActive);
      if (res.error) {
        showToast(res.error, true);
        return { error: res.error };
      }
    }
    setProfiles((prev) => prev.map((p) => (p.id === userId ? { ...p, status: nextActive ? 'Active' : 'Inactive' } : p)));
    showToast(`${target.name} ${nextActive ? 'can sign in again' : 'can no longer sign in'}`);
    addActivityLog(nextActive ? 'Account activated' : 'Account deactivated', `${target.name} (${target.email})`, undefined, 'Account');
    return {};
  };

  const handleUpdateEmployee = async (userId: string, patch: Partial<UserProfile>) => {
    const target = profiles.find((p) => p.id === userId);
    setProfiles((prev) => prev.map((p) => (p.id === userId ? { ...p, ...patch } : p)));
    const res = await updateProfileInDb(userId, patch);
    if (res.error) {
      // Not saved: show the access this person really has.
      if (target) setProfiles((prev) => prev.map((p) => (p.id === userId ? target : p)));
      return reportSave(res, 'Access change');
    }
    addActivityLog('Access updated', `Updated role or permissions for ${target?.name ?? 'member'}`, undefined, 'Account');
  };

  const handleSetEmployeePassword = async (userId: string, password: string): Promise<{ error?: string }> => {
    if (LOCAL_MODE) return { error: 'Connect the database to manage passwords.' };
    const res = await adminSetPassword(userId, password);
    if (res.error) return { error: res.error };
    const target = profiles.find((p) => p.id === userId);
    showToast(`Password updated for ${target?.name ?? 'member'}`);
    addActivityLog('Password set by administrator', `New password set for ${target?.email ?? userId}`, undefined, 'Security');
    return {};
  };

  const handleDeleteEmployee = async (userId: string): Promise<{ error?: string }> => {
    if (!isAdmin) return { error: 'Only administrators can delete users.' };
    if (LOCAL_MODE) return { error: 'Connect the database to delete users.' };
    const target = profiles.find((p) => p.id === userId);
    const res = await adminDeleteMember(userId);
    if (res.error) {
      showToast(res.error, true);
      return { error: res.error };
    }
    setProfiles((prev) => prev.filter((p) => p.id !== userId));
    showToast(`${target?.name ?? 'Member'} permanently deleted`);
    addActivityLog('Team member deleted', `Permanently deleted ${target?.name ?? ''} (${target?.email ?? userId})`, undefined, 'Account');
    return {};
  };

  // ------------------------------------------------------- filings
  const handleUpdateMonthlyStatus = async (taskId: string, newStatus: FilingStatus, arn?: string) => {
    const task = monthlyTasks.find((t) => t.id === taskId);
    if (!task) return;
    const arnNumber = newStatus === 'Filed' ? arn?.trim() || task.arnNumber || '' : task.arnNumber || '';
    setMonthlyTasks((prev) => prev.map((t) => (t.id === taskId ? { ...t, status: newStatus, arnNumber, filedDate: newStatus === 'Filed' || newStatus === 'Completed' ? localIsoDate() : undefined, lastUpdated: new Date().toISOString() } : t)));
    showToast(`${task.tradeName}: ${newStatus}`);
    addActivityLog(`Status set to ${newStatus}`, `${task.filingType} for ${task.period}${arnNumber && newStatus === 'Filed' ? ` · ARN ${arnNumber}` : ''}`, task.clientName, 'Filing');
    const res = await updateTaskStatusInDb(taskId, newStatus, arnNumber);
    if (res.error) {
      // Not saved: put the old status back so the screen never shows something the database lacks.
      setMonthlyTasks((prev) => prev.map((t) => (t.id === taskId ? { ...t, status: task.status, arnNumber: task.arnNumber, filedDate: task.filedDate } : t)));
    }
    reportSave(res, 'Status change');
  };

  const handleEditTask = async (updated: MonthlyTask) => {
    const before = monthlyTasks.find((t) => t.id === updated.id);
    if (!before) return;
    const next: MonthlyTask = { ...updated, daysRemaining: daysUntil(updated.dueDate), lastUpdated: new Date().toISOString() };
    setMonthlyTasks((prev) => prev.map((t) => (t.id === next.id ? next : t)));
    const res = await updateTaskInDb(next);
    if (res.error) {
      setMonthlyTasks((prev) => prev.map((t) => (t.id === before.id ? before : t)));
      reportSave(res, 'Assignment');
      return;
    }
    showToast(`${next.assignmentTitle || next.filingType} updated`);
    addActivityLog(next.assignmentTitle ? 'Assignment edited' : 'Task edited', `${next.assignmentTitle || next.filingType} · due ${next.dueDate}`, next.clientName, 'Task');
  };

  /** Sets the priority of returns, assignments or saved ITR rows. */
  const handleSetPriority = async (ids: string[], priority: WorkPriority) => {
    const idSet = new Set(ids);
    const tasksBefore = monthlyTasks.filter((t) => idSet.has(t.id));
    const itrBefore = itrFilings.filter((i) => idSet.has(i.id));
    setMonthlyTasks((prev) => prev.map((t) => (idSet.has(t.id) ? { ...t, priority } : t)));
    setItrFilings((prev) => prev.map((i) => (idSet.has(i.id) ? { ...i, priority } : i)));
    const results = await Promise.all([
      ...tasksBefore.map(async (t) => ({ id: t.id, error: (await updateTaskInDb({ ...t, priority })).error })),
      ...itrBefore.map(async (i) => ({ id: i.id, error: (await updateItrFilingInDb({ ...i, priority })).error })),
    ]);
    const failed = new Set(results.filter((r) => r.error).map((r) => r.id));
    if (failed.size > 0) {
      setMonthlyTasks((prev) => prev.map((t) => (failed.has(t.id) ? tasksBefore.find((b) => b.id === t.id) || t : t)));
      setItrFilings((prev) => prev.map((i) => (failed.has(i.id) ? itrBefore.find((b) => b.id === i.id) || i : i)));
      reportSave({ error: results.find((r) => r.error)!.error }, 'Priority');
      return;
    }
    showToast(priority === 'Normal' ? 'Priority removed' : `Marked ${priority.toLowerCase()} priority`);
  };

  const handleUpdateITRStatus = async (id: string, newStatus: ITRStatus, ackNo?: string) => {
    const task = monthlyTasks.find((t) => t.id === id);
    if (task) {
      let filingStatus: FilingStatus = 'In Progress';
      if (newStatus === 'Filed & e-Verified') filingStatus = 'Filed';
      else if (newStatus === 'Docs Pending') filingStatus = 'Docs Pending';
      else if (newStatus === 'Client Confirmed') filingStatus = 'Draft Ready';
      else if (newStatus === '26AS Reconciled') filingStatus = 'Under Review';
      return handleUpdateMonthlyStatus(id, filingStatus, ackNo);
    }
    const itr = itrFilings.find((i) => i.id === id);
    if (!itr) return;
    const acknowledgmentNo = newStatus === 'Filed & e-Verified' ? ackNo?.trim() || itr.acknowledgmentNo || '' : itr.acknowledgmentNo || '';
    setItrFilings((prev) => prev.map((i) => (i.id === id ? { ...i, status: newStatus, acknowledgmentNo, filedDate: newStatus === 'Filed & e-Verified' ? localIsoDate() : undefined, lastActivity: new Date().toISOString() } : i)));
    showToast(`${itr.clientName}: ${newStatus}`);
    addActivityLog('ITR status updated', `${itr.itrForm} ${itr.assessmentYear} set to ${newStatus}`, itr.clientName, 'Filing');
    const res = await updateItrFilingStatusInDb(id, newStatus, acknowledgmentNo);
    if (!res.success) {
      setItrFilings((prev) => prev.map((i) => (i.id === id ? itr : i)));
      reportSave({ error: res.error || 'unknown error' }, 'ITR status');
    }
  };

  const handleEditITR = async (updated: ITRFiling) => {
    const task = monthlyTasks.find((t) => t.id === updated.id);
    if (task) {
      // Annual work stored as a task: save the fields a task has.
      await handleEditTask({
        ...task,
        filingType: updated.itrForm,
        assignedStaffId: updated.assignedStaffId,
        dueDate: updated.dueDate,
        taxPayable: updated.taxLiabilityOrRefund,
        estimatedFee: updated.estimatedFee,
        arnNumber: updated.acknowledgmentNo,
        phone: updated.phone,
        priority: updated.priority,
      });
      return;
    }
    const before = itrFilings.find((i) => i.id === updated.id);
    if (!before) return;
    setItrFilings((prev) => prev.map((i) => (i.id === updated.id ? { ...updated, lastActivity: new Date().toISOString() } : i)));
    const res = await updateItrFilingInDb(updated);
    if (!res.success) {
      setItrFilings((prev) => prev.map((i) => (i.id === updated.id ? before : i)));
      reportSave({ error: res.error || 'unknown error' }, 'Return');
      return;
    }
    showToast(`${updated.clientName}: return updated`);
    addActivityLog('ITR edited', `${updated.itrForm} ${updated.assessmentYear} · due ${updated.dueDate}`, updated.clientName, 'Filing');
  };

  const handleMarkGSTAsFiled = async (id: string, arn: string) => {
    const item = gstCompliance.find((i) => i.id === id);
    if (!item) return;
    setGstCompliance((prev) =>
      prev.map((i) =>
        i.id === id ? { ...i, priorityLevel: 'filed', filingStatus: 'Filed', arnNumber: arn, filedDate: localIsoDate(), daysRemaining: 0 } : i
      )
    );
    showToast(`${item.returnType} filed for ${item.clientName}`);
    addActivityLog('Return filed', `${item.returnType} for ${item.filingMonth} · ARN ${arn}`, item.clientName, 'Filing');
    const res = await markGstFiledInDb(id, arn);
    if (res.error) {
      setGstCompliance((prev) => prev.map((i) => (i.id === id ? item : i)));
      reportSave(res, 'Filing');
    }
  };

  // ------------------------------------------------------- settings
  const handleAddConfigOption = async (categoryKey: string, newOption: string): Promise<boolean> => {
    const result = await savePracticeConfigOption(categoryKey, newOption);
    if (result.success) {
      setPracticeConfigs((prev) => ({ ...prev, [categoryKey]: result.options }));
      addActivityLog('List updated', `Added "${newOption}" to ${categoryKey.replace('_', ' ')}`, undefined, 'Task');
      return true;
    }
    showToast(result.error || 'Could not save the option', true);
    return false;
  };

  const handleRemoveConfigOption = async (categoryKey: string, optionToRemove: string): Promise<boolean> => {
    const result = await removePracticeConfigOption(categoryKey, optionToRemove);
    if (result.success) {
      setPracticeConfigs((prev) => ({ ...prev, [categoryKey]: result.options }));
      return true;
    }
    return false;
  };

  const handleSavePreferences = async (next: AppPreferences) => {
    setPreferences(next);
    setGstCompliance((prev) => prev.map((i) => withGstPriority(i, next.dueSoonDays)));
    const res = await savePreferences(next);
    reportSave(res, 'Preferences');
    if (!res.error) addActivityLog('Preferences updated', 'Changed firm preferences', undefined, 'Account');
    return res;
  };

  const handleSaveFirmProfile = async (next: FirmProfileSettings) => {
    setFirmProfile(next);
    const res = await saveStoredFirmProfile(next);
    reportSave(res, 'Firm details');
    return res;
  };

  const handleSaveTemplates = async (next: WhatsAppTemplateSettings) => {
    setTemplates(next);
    const res = await saveStoredWhatsAppTemplates(next);
    reportSave(res, 'Templates');
    return res;
  };

  /** The ledger month a payment on this invoice was recorded in: its paid month if the account has it, else the latest month. */
  const paymentMonthOf = (inv: OfficeBillingEntry, debtor: DebtorRecord): string => {
    const paid = inv.paidDate?.slice(0, 7);
    if (paid && debtor.months.some((m) => m.month === paid)) return paid;
    return collectMonths([debtor]).pop() || currentMonthKey();
  };

  // ------------------------------------------------------- invoice numbering
  /** Next free invoice number: the saved counter, or one past the highest number already used. */
  const nextFreeInvoiceNumber = useMemo(() => {
    const prefix = preferences.invoicePrefix || 'SA/';
    const highest = billings.reduce((max, b) => {
      const no = b.invoiceNumber || '';
      if (!no.startsWith(prefix)) return max;
      const m = /(\d+)$/.exec(no);
      return m ? Math.max(max, parseInt(m[1], 10)) : max;
    }, 0);
    return Math.max(preferences.nextInvoiceNumber || 1, highest + 1);
  }, [billings, preferences.invoicePrefix, preferences.nextInvoiceNumber]);
  const invoicePreferences = useMemo(() => ({ ...preferences, nextInvoiceNumber: nextFreeInvoiceNumber }), [preferences, nextFreeInvoiceNumber]);
  /** Moves the counter on. Saved for everyone only by administrators (settings are admin-only). */
  const advanceInvoiceCounter = (next: number) => {
    const nextPrefs = { ...preferences, nextInvoiceNumber: next };
    setPreferences(nextPrefs);
    if (isAdmin) savePreferences(nextPrefs).catch(() => {});
  };

  // ------------------------------------------------------- clients & tasks
  const handleAddNewClient = async (newClient: Client, initialOutstanding = 0): Promise<Client | void> => {
    setClients((prev) => [newClient, ...prev]);
    showToast(`${newClient.tradeName} added`);
    addActivityLog('Client added', `${newClient.name} (${newClient.clientCode})`, newClient.name, 'Client');
    const res = await saveClientToDb(newClient);
    if (!res.success || res.error) {
      setClients((prev) => prev.filter((c) => c.id !== newClient.id));
      showToast(`Client was not saved: ${res.error}`, true);
      return;
    }

    const realClientId = res.id || newClient.id;
    const realCode = res.clientCode || newClient.clientCode;
    const persistedClient = realClientId !== newClient.id || realCode !== newClient.clientCode ? { ...newClient, id: realClientId, clientCode: realCode } : newClient;
    if (persistedClient !== newClient) {
      setClients((prev) => prev.map((c) => (c.id === newClient.id ? persistedClient : c)));
    }

    // Fee accounts can only be written by people who may edit fees; the rest are added when one of them signs in.
    if (!canEditFees) return persistedClient;

    const existingDebtor = findDebtorForClient(debtors, persistedClient);
    const targetMonth = collectMonths(debtors).pop() || currentMonthKey();

    if (existingDebtor) {
      let nextDebtor: DebtorRecord = {
        ...existingDebtor,
        clientId: persistedClient.id,
        clientName: (persistedClient.tradeName || persistedClient.name).trim(),
        phone: persistedClient.phone || existingDebtor.phone,
        entityType: persistedClient.entityType || existingDebtor.entityType,
        assignedStaff: staffList.find((s) => s.id === persistedClient.assignedStaffId)?.name ?? existingDebtor.assignedStaff,
      };
      if (initialOutstanding > 0 && nextDebtor.currentBalance !== initialOutstanding) {
        nextDebtor = setDebtorBalance(nextDebtor, initialOutstanding, targetMonth);
      }
      setDebtors((prev) => prev.map((d) => (d.id === nextDebtor.id ? nextDebtor : d)));
      const dRes = await saveDebtorToDb(nextDebtor, existingDebtor);
      reportSave(dRes, 'Balance');
    } else if (persistedClient.status !== 'Archived' || initialOutstanding > 0) {
      const excluded = readExcludedDebtorClients();
      excluded.delete(persistedClient.id);
      excluded.delete(newClient.id);
      writeExcludedDebtorClients(excluded);

      const nextSNo = debtors.reduce((max, d) => Math.max(max, d.sNo || 0), 0) + 1;
      const newDebtor = createDebtorFromClient(persistedClient, nextSNo, staffList, targetMonth, initialOutstanding);
      setDebtors((prev) => [...prev, newDebtor]);
      const dRes = await saveDebtorToDb(newDebtor);
      if (dRes.id && dRes.id !== newDebtor.id) {
        const assignedDebId = dRes.id;
        setDebtors((prev) => prev.map((d) => (d.id === newDebtor.id ? { ...d, id: assignedDebId } : d)));
      }
      reportSave(dRes, 'Balance');
    }

    return persistedClient;
  };

  const handleUpdateClient = async (updatedClient: Client, nextOutstanding?: number) => {
    setClients((prev) => prev.map((c) => (c.id === updatedClient.id ? updatedClient : c)));
    setSelectedClient((prev) => (prev && prev.id === updatedClient.id ? updatedClient : prev));
    showToast(`${updatedClient.tradeName} updated`);
    addActivityLog('Client updated', `${updatedClient.name} (${updatedClient.clientCode}) details updated`, updatedClient.name, 'Client');
    const res = await saveClientToDb(updatedClient);
    if (!res.success || res.error) {
      const previous = clients.find((c) => c.id === updatedClient.id);
      if (previous) {
        setClients((prev) => prev.map((c) => (c.id === previous.id ? previous : c)));
        setSelectedClient((prev) => (prev && prev.id === previous.id ? previous : prev));
      }
      showToast(`Client updates not saved: ${res.error}`, true);
      return;
    }
    if (updatedClient.gstPassword || updatedClient.itPassword || updatedClient.tracesPassword) refreshCredentials();

    if (!canEditFees) return;

    const matchedDebtor = findDebtorForClient(debtors, updatedClient);
    const targetMonth = collectMonths(debtors).pop() || currentMonthKey();
    const staffName = staffList.find((s) => s.id === updatedClient.assignedStaffId)?.name ?? matchedDebtor?.assignedStaff ?? '';

    if (matchedDebtor) {
      const candidateName = (updatedClient.tradeName || updatedClient.name).trim();
      const nameCollision = debtors.some(
        (d) => d.id !== matchedDebtor.id && d.clientName.trim().toLowerCase() === candidateName.toLowerCase()
      );
      let syncedDebtor: DebtorRecord = {
        ...matchedDebtor,
        clientId: updatedClient.id,
        clientName: nameCollision ? matchedDebtor.clientName : candidateName,
        phone: updatedClient.phone || matchedDebtor.phone,
        entityType: updatedClient.entityType || matchedDebtor.entityType,
        assignedStaff: staffName,
      };
      if (nextOutstanding !== undefined && syncedDebtor.currentBalance !== nextOutstanding) {
        syncedDebtor = setDebtorBalance(syncedDebtor, nextOutstanding, targetMonth);
      }
      setDebtors((prev) => prev.map((d) => (d.id === matchedDebtor.id ? syncedDebtor : d)));
      const dRes = await saveDebtorToDb(syncedDebtor, matchedDebtor);
      if (dRes.id && dRes.id !== syncedDebtor.id) {
        const assignedDebId = dRes.id;
        setDebtors((prev) => prev.map((d) => (d.id === syncedDebtor.id ? { ...d, id: assignedDebId } : d)));
      }
      reportSave(dRes, 'Balance');
    } else if (nextOutstanding !== undefined && nextOutstanding > 0) {
      const nextSNo = debtors.reduce((max, d) => Math.max(max, d.sNo || 0), 0) + 1;
      const newDebtor = createDebtorFromClient(updatedClient, nextSNo, staffList, targetMonth, nextOutstanding);
      setDebtors((prev) => [...prev, newDebtor]);
      const dRes = await saveDebtorToDb(newDebtor);
      if (dRes.id && dRes.id !== newDebtor.id) {
        const assignedDebId = dRes.id;
        setDebtors((prev) => prev.map((d) => (d.id === newDebtor.id ? { ...d, id: assignedDebId } : d)));
      }
      reportSave(dRes, 'Balance');
    }
  };

  const refreshCredentials = async () => {
    const res = await fetchCredentials();
    if (res.error) return showToast(`Passwords could not be loaded: ${res.error}`, true);
    setCredentials(res.items);
    setVaultReady(res.ready);
  };

  const handleAddTask = async (newTask: MonthlyTask) => {
    setMonthlyTasks((prev) => [newTask, ...prev]);
    showToast(`Task added for ${newTask.tradeName}`);
    addActivityLog('Task added', `${newTask.filingType} for ${newTask.period}`, newTask.clientName, 'Task');
    const res = await saveTaskToDb(newTask);
    if (!res.success || res.error) {
      setMonthlyTasks((prev) => prev.filter((t) => t.id !== newTask.id));
      showToast(`Task was not saved: ${res.error}`, true);
      return;
    }
    if (res.id && res.id !== newTask.id) {
      setMonthlyTasks((prev) => prev.map((t) => (t.id === newTask.id ? { ...t, id: res.id! } : t)));
    }
  };

  /**
   * Adds people from Master Data or Debtors who are not in Clients yet, with their fee account.
   * Returns the clients that were saved; one that fails is named and left out.
   */
  const addMissingClients = async (
    items: { name: string; record?: MasterDataRecord; debtor?: DebtorRecord; outstanding?: number }[]
  ): Promise<{ added: Client[]; failed: string[] }> => {
    const targetMonth = collectMonths(debtors).pop() || currentMonthKey();
    let nextCode = clients.reduce((max, c) => Math.max(max, Number(/^C-(\d+)$/i.exec((c.clientCode || '').trim())?.[1]) || 0), 0);
    let nextSNo = debtors.reduce((max, d) => Math.max(max, d.sNo || 0), 0);
    const accounts = [...debtors];
    const added: Client[] = [];
    const failed: string[] = [];

    for (const { name, record, debtor: account, outstanding = 0 } of items) {
      const already = findClientByName([...added, ...clients], name);
      if (already) {
        added.push(already);
        continue;
      }
      nextCode += 1;
      const isGst = record?.category === 'monthly-gst';
      const username = record?.username?.trim() || '';
      const ids = idsFromUsername(username);
      const draft: Client = {
        id: `c-${Date.now()}-${nextCode}`,
        clientCode: `C-${String(nextCode).padStart(3, '0')}`,
        name: name.trim(),
        tradeName: name.trim(),
        entityType: (normalizeConstitution(record?.legalConstitution || account?.entityType || '') || 'Proprietorship') as Client['entityType'],
        gstin: ids.gstin,
        pan: ids.pan,
        contactPerson: '',
        phone: account?.phone || '',
        email: record?.email || '',
        city: 'Kochi',
        isRecurringGST: isGst,
        isRecurringStatutory: false,
        monthlyAuditFee: 0,
        assignedStaffId: '',
        oneDriveFolderUrl: FIRM_ONEDRIVE_ROOT_URL,
        status: 'Active',
        gstUsername: isGst ? username || undefined : undefined,
        itUsername: record && !isGst && record.category !== 'quarterly-tds' ? username || undefined : undefined,
      };
      const res = await saveClientToDb(draft);
      if (!res.success || res.error) {
        failed.push(`${draft.tradeName}: ${res.error || 'not saved'}`);
        nextCode -= 1;
        continue;
      }
      const client = { ...draft, id: res.id || draft.id, clientCode: res.clientCode || draft.clientCode };
      added.push(client);
      setClients((prev) => [client, ...prev]);

      // Fee accounts can only be written by people who may edit fees; the rest are added when one of them signs in.
      if (!canEditFees) continue;
      const existing = findDebtorForClient(accounts, client);
      if (existing) {
        let next: DebtorRecord = { ...existing, clientId: client.id };
        if (outstanding > 0 && next.currentBalance !== outstanding) next = setDebtorBalance(next, outstanding, targetMonth);
        const dRes = await saveDebtorToDb(next, existing);
        if (dRes.error) failed.push(`Balance of ${client.tradeName}: ${dRes.error}`);
        else {
          accounts[accounts.indexOf(existing)] = dRes.saved || next;
          setDebtors((prev) => prev.map((d) => (d.id === existing.id ? dRes.saved || next : d)));
        }
      } else {
        nextSNo += 1;
        const created = createDebtorFromClient(client, nextSNo, staffList, targetMonth, outstanding);
        const dRes = await saveDebtorToDb(created);
        if (dRes.error) failed.push(`Balance of ${client.tradeName}: ${dRes.error}`);
        else {
          const saved = { ...created, id: dRes.id || created.id };
          accounts.push(saved);
          setDebtors((prev) => [...prev, saved]);
        }
      }
    }
    return { added, failed };
  };

  /** Adds the chosen returns for the ticked clients. */
  const handleImportWork = async (chosen: ImportCandidate[], plan: ImportPlan): Promise<boolean> => {
    const { added, failed } = await addMissingClients(chosen.filter((c) => !c.client));
    const everyone = [...chosen.flatMap((c) => (c.client ? [c.client] : [])), ...added];
    const monthKey = periodToMonthKey(plan.period);
    const taxByName = new Map(
      chosen.filter((c) => c.record && monthKey).map((c) => [c.name.trim().toLowerCase(), getValuesForPeriod(c.record!, monthKey!).taxPayable || 0])
    );
    const tasks = buildImportTasks(everyone, plan, monthlyTasks, '').map((t) => {
      const tax = /3b|payment/i.test(t.filingType) ? taxByName.get(t.tradeName.trim().toLowerCase()) : 0;
      return tax ? { ...t, taxPayable: tax } : t;
    });
    if (tasks.length === 0) {
      showToast(failed[0] ? `Nothing was added. ${failed[0]}` : 'These clients already have these returns', failed.length > 0);
      return failed.length === 0;
    }
    const res = await saveTasksToDb(tasks);
    if (res.error || !res.ids) {
      showToast(`Returns were not added: ${res.error}`, true);
      return false;
    }
    setMonthlyTasks((prev) => [...tasks.map((t, i) => ({ ...t, id: res.ids![i] })), ...prev]);
    const people = new Set(tasks.map((t) => t.clientId)).size;
    addActivityLog('Clients imported', `${tasks.length} returns for ${people} clients · ${plan.period}`, undefined, 'Task');
    if (failed.length > 0) showToast(`${tasks.length} returns added. ${failed.length} not saved: ${failed[0]}`, true);
    else showToast(`${tasks.length} ${tasks.length === 1 ? 'return' : 'returns'} added for ${people} ${people === 1 ? 'client' : 'clients'}`);
    return true;
  };

  // ------------------------------------------------------- delete / archive (administrators only)
  const activeClients = useMemo(() => clients.filter((c) => c.status !== 'Archived'), [clients]);

  // "Monthly GST client" means: on the Master Data Monthly GST list (the Monthly GST tab).
  // The old per-client tick box was on by default for most clients, so it is not trusted for display.
  // Display only: nothing is written back to the database.
  const clientsForDisplay = useMemo(() => {
    const monthNow = currentMonthKey();
    const gstNames = new Set(
      masterData
        .filter((r) => r.category === 'monthly-gst' && isVisibleInPeriod(r, monthNow))
        .map((r) => r.clientName.trim().toLowerCase())
    );
    if (gstNames.size === 0) return clients;
    return clients.map((c) => {
      const onList = gstNames.has((c.tradeName || '').trim().toLowerCase()) || gstNames.has((c.name || '').trim().toLowerCase());
      return onList === c.isRecurringGST ? c : { ...c, isRecurringGST: onList };
    });
  }, [clients, masterData]);

  const handleArchiveClient = async (id: string, archived: boolean) => {
    if (!isAdmin) return;
    const client = clients.find((c) => c.id === id);
    if (!client) return;
    const status = archived ? 'Archived' : 'Active';
    setClients((prev) => prev.map((c) => (c.id === id ? { ...c, status } : c)));
    showToast(archived ? `${client.tradeName} archived` : `${client.tradeName} restored`);
    addActivityLog(archived ? 'Client archived' : 'Client restored', client.name, client.name, 'Client');
    const res = await updateClientInDb(id, { status });
    if (res.error) setClients((prev) => prev.map((c) => (c.id === id ? { ...c, status: client.status } : c)));
    reportSave(res, 'Change');
  };

  const handleDeleteClient = async (id: string) => {
    if (!isAdmin) return;
    const client = clients.find((c) => c.id === id);
    if (!client) return;
    const res = await deleteClientFromDb(id);
    if (res.error) return showToast(res.error, true);
    setClients((prev) => prev.filter((c) => c.id !== id));
    setSelectedClient((prev) => (prev?.id === id ? null : prev));
    setEditingClient((prev) => (prev?.id === id ? null : prev));
    setMonthlyTasks((prev) => prev.filter((t) => t.clientId !== id));
    setItrFilings((prev) => prev.filter((i) => i.clientId !== id));
    // debtor_records keeps the balance history with client_id set to NULL (migration 014)
    setDebtors((prev) => prev.map((d) => (d.clientId === id ? { ...d, clientId: undefined } : d)));
    showToast(`${client.tradeName} deleted`);
    addActivityLog('Client deleted', `${client.name} (${client.clientCode}) and its tasks and returns (debtor balance kept)`, client.name, 'Client');
  };

  const handleDeleteTask = async (id: string) => {
    if (!isAdmin) return;
    const task = monthlyTasks.find((t) => t.id === id);
    const res = await deleteTaskFromDb(id);
    if (res.error) return showToast(res.error, true);
    setMonthlyTasks((prev) => prev.filter((t) => t.id !== id));
    showToast('Task deleted');
    addActivityLog('Task deleted', `${task?.filingType ?? ''} for ${task?.period ?? ''}`, task?.clientName, 'Task');
  };

  const handleBulkDeleteTasks = async (ids: string[]) => {
    if (!isAdmin || ids.length === 0) return;
    const idSet = new Set(ids);
    const results = await Promise.all(ids.map((id) => deleteTaskFromDb(id)));
    const deleted = new Set(ids.filter((_, i) => !results[i].error));
    setMonthlyTasks((prev) => prev.filter((t) => !deleted.has(t.id)));
    const firstErr = results.find((r) => r.error);
    if (firstErr?.error) return showToast(`${deleted.size} of ${idSet.size} deleted. ${firstErr.error}`, true);
    showToast(`Deleted ${ids.length} task(s)`);
    addActivityLog('Tasks bulk deleted', `Removed ${ids.length} compliance task(s)`, undefined, 'Task');
  };

  /** Annual work is partly tasks and partly saved ITR rows; both can be in the selection. */
  const handleDeleteAnnual = async (ids: string[]) => {
    if (!isAdmin) return;
    const taskIds = ids.filter((id) => monthlyTasks.some((t) => t.id === id));
    const itrIds = ids.filter((id) => !taskIds.includes(id));
    if (taskIds.length > 0) await handleBulkDeleteTasks(taskIds);
    if (itrIds.length === 0) return;
    const results = await Promise.all(itrIds.map(async (id) => ({ id, error: (await deleteItrFilingFromDb(id)).error })));
    const gone = new Set(results.filter((r) => !r.error).map((r) => r.id));
    setItrFilings((prev) => prev.filter((i) => !gone.has(i.id)));
    const failed = results.find((r) => r.error);
    if (failed?.error) return showToast(`${gone.size} of ${itrIds.length} deleted. ${failed.error}`, true);
    showToast(itrIds.length === 1 ? 'Return deleted' : `${itrIds.length} returns deleted`);
    addActivityLog('ITR deleted', `${itrIds.length} saved return(s) removed`, undefined, 'Filing');
  };

  const handleDeleteTicket = async (id: string) => {
    if (!isAdmin) return;
    const ticket = tickets.find((t) => t.id === id);
    const res = await deleteTicketFromDb(id);
    if (res.error) return showToast(res.error, true);
    setTickets((prev) => prev.filter((t) => t.id !== id));
    showToast('Call deleted');
    addActivityLog('Call deleted', `${ticket?.ticketNo ?? ''} ${ticket?.subject ?? ''}`, ticket?.clientName, 'Client');
  };

  const handleDeleteDebtor = async (id: string) => {
    if (!isAdmin) return;
    const d = debtors.find((x) => x.id === id);
    const res = await deleteDebtorFromDb(id);
    if (res.error) return showToast(res.error, true);
    const matchedClient = d ? findClientForDebtor(clients, d) : undefined;
    if (matchedClient) {
      const excluded = readExcludedDebtorClients();
      excluded.add(matchedClient.id);
      writeExcludedDebtorClients(excluded);
    }
    setDebtors((prev) => prev.filter((x) => x.id !== id));
    showToast(`${d?.clientName ?? 'Account'} removed from debtors`);
    addActivityLog('Debtor account deleted', `${d?.clientName ?? ''} (balance ₹${(d?.currentBalance ?? 0).toLocaleString('en-IN')})`, d?.clientName, 'Payment');
  };

  // ------------------------------------------------------- WhatsApp
  const openWhatsApp = (patch: {
    client?: Client | null;
    task?: MonthlyTask | null;
    itr?: ITRFiling | null;
    debtor?: DebtorRecord | null;
    ticket?: StaffTicket | null;
    gst?: GSTComplianceItem | null;
    initialPhone?: string;
  }) => {
    setWhatsAppClient(patch.client ?? null);
    setWhatsAppTask(patch.task ?? null);
    setWhatsAppITR(patch.itr ?? null);
    setWhatsAppDebtor(patch.debtor ?? null);
    setWhatsAppTicket(patch.ticket ?? null);
    setWhatsAppGST(patch.gst ?? null);
    setWhatsAppInitialPhone(patch.initialPhone);
    setIsWhatsAppOpen(true);
  };

  // ------------------------------------------------------- calls
  const handleAddTicket = async (call: StaffTicket) => {
    const lastNo = tickets.reduce((max, t) => Math.max(max, Number(/(\d+)$/.exec(t.ticketNo)?.[1]) || 0), 1000);
    const newTicket: StaffTicket = { ...call, ticketNo: `TK-${lastNo + 1}` };
    setTickets((prev) => [newTicket, ...prev]);
    showToast(`Call ${newTicket.ticketNo} logged`);
    addActivityLog('Call logged', `${newTicket.ticketNo}: ${newTicket.subject}`, newTicket.clientName, 'Client');
    const res = await saveTicketToDb(newTicket);
    if (!res.success) {
      setTickets((prev) => prev.filter((t) => t.id !== newTicket.id));
      reportSave({ error: res.error || 'unknown error' }, 'Call');
      return;
    }
    setTickets((prev) => prev.map((t) => (t.id === newTicket.id ? { ...t, id: res.id || t.id, ticketNo: res.ticketNo || t.ticketNo } : t)));
  };

  const handleAssignTicket = async (ticketId: string, staffId: string) => {
    const staff = staffList.find((s) => s.id === staffId);
    const ticket = tickets.find((t) => t.id === ticketId);
    const nextStatus = ticket && ticket.status === 'Unassigned' ? 'In Progress' : (ticket?.status || 'In Progress');
    setTickets((prev) =>
      prev.map((t) => (t.id === ticketId ? { ...t, assignedStaffId: staffId, assignedAt: 'Just now', status: t.status === 'Unassigned' ? 'In Progress' : t.status } : t))
    );
    const res = await updateTicketInDb(ticketId, { assignedStaffId: staffId, assignedAt: new Date().toISOString(), status: nextStatus });
    if (!res.success && ticket) {
      setTickets((prev) => prev.map((t) => (t.id === ticketId ? ticket : t)));
      reportSave({ error: res.error || 'unknown error' }, 'Assignment');
      return;
    }
    showToast(`Assigned to ${staff?.name ?? 'staff'}`);
    addActivityLog('Call assigned', `${ticket?.subject ?? ''} → ${staff?.name ?? 'staff'}`, ticket?.clientName, 'Client');
  };

  const handleEditTicket = async (updated: StaffTicket) => {
    const before = tickets.find((t) => t.id === updated.id);
    if (!before) return;
    setTickets((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
    const res = await updateTicketInDb(updated.id, {
      callerName: updated.callerName,
      callerPhone: updated.callerPhone,
      subject: updated.subject,
      description: updated.description,
      category: updated.category,
      priority: updated.priority,
    });
    if (!res.success) {
      setTickets((prev) => prev.map((t) => (t.id === updated.id ? before : t)));
      reportSave({ error: res.error || 'unknown error' }, 'Call');
      return;
    }
    showToast(`${updated.ticketNo} updated`);
    addActivityLog('Call edited', `${updated.ticketNo}: ${updated.subject}`, updated.clientName, 'Client');
  };

  const handleUpdateTicketStatus = async (ticketId: string, newStatus: TicketStatus, notes?: string) => {
    const ticket = tickets.find((t) => t.id === ticketId);
    setTickets((prev) =>
      prev.map((t) =>
        t.id === ticketId ? { ...t, status: newStatus, resolvedAt: newStatus === 'Resolved' ? 'Just now' : t.resolvedAt, resolutionNotes: notes || t.resolutionNotes } : t
      )
    );
    showToast(`${ticket?.ticketNo ?? 'Call'}: ${newStatus}`);
    addActivityLog(`Call ${newStatus.toLowerCase()}`, `${ticket?.ticketNo ?? ''}${notes ? ` — ${notes}` : ''}`, ticket?.clientName, 'Client');
    const res = await updateTicketInDb(ticketId, { status: newStatus, resolvedAt: newStatus === 'Resolved' ? new Date().toISOString() : undefined, resolutionNotes: notes });
    if (!res.success && ticket) {
      setTickets((prev) => prev.map((t) => (t.id === ticketId ? ticket : t)));
      reportSave({ error: res.error || 'unknown error' }, 'Call update');
    }
  };

  /** Excel import into Master Data. Passwords in the file go to the Password Manager, not to the list. */
  const handleImportMasterData = async (recs: MasterDataRecord[]): Promise<boolean> => {
    const res = await bulkSaveMasterDataToDb(recs);
    if (res.error) {
      showToast(`Nothing was imported to Master Data: ${res.error}`, true);
      return false;
    }
    setMasterData((prev) => {
      const map = new Map(prev.map((x) => [x.id, x]));
      for (const r of recs) map.set(r.id, { ...r, password: '' });
      return Array.from(map.values());
    });
    if (recs.some((r) => r.password)) refreshCredentials();
    showToast(`Imported ${recs.length} clients to Master Data`);
    return true;
  };

  // ------------------------------------------------------- fees
  const handleSyncClientsToDebtors = async () => {
    writeExcludedDebtorClients(new Set());
    const targetMonth = collectMonths(debtors).pop() || currentMonthKey();
    let nextSNo = debtors.reduce((max, d) => Math.max(max, d.sNo || 0), 0) + 1;
    const missing = activeClients
      .filter((c) => !findDebtorForClient(debtors, c))
      .map((c) => createDebtorFromClient(c, nextSNo++, staffList, targetMonth, 0));

    if (missing.length === 0) {
      showToast('All active clients are already in Debtors');
      return;
    }

    setDebtors((prev) => [...prev, ...missing]);
    const res = await syncMissingDebtorsToDb(missing);
    if (res.error) {
      showToast(`Could not sync all clients: ${res.error}`, true);
      return;
    }
    if (res.debtors) setDebtors(res.debtors);
    showToast(`Synced ${missing.length} ${missing.length === 1 ? 'client' : 'clients'} into Debtors`);
    addActivityLog('Clients synced to debtors', `Added ${missing.length} active client account(s) to Debtors`, undefined, 'Payment');
  };

  /**
   * Applies a payment to a client's open invoices, oldest first, so the Invoices tab matches
   * Debtors. `excludeKeys` skips invoices already updated by the caller.
   */
  const settleOpenInvoices = async (
    party: { debtor?: DebtorRecord | null; clientId?: string; clientName?: string },
    amount: number,
    pay: { mode?: string; bankAccount?: string; reference?: string },
    excludeKeys: string[] = []
  ) => {
    if (!(amount > 0)) return;
    const debtor = party.debtor || null;
    const client =
      (party.clientId && clients.find((c) => c.id === party.clientId)) ||
      (debtor ? findClientForDebtor(clients, debtor) : undefined) ||
      null;
    const todayIso = localIsoDate();
    const exclude = new Set(excludeKeys.filter(Boolean));
    const openInvoices = billings
      .filter(
        (b) =>
          !exclude.has(b.id || '') &&
          !exclude.has(b.invoiceNumber || '') &&
          !isDraftInvoice(b) &&
          (billingMatchesParty(b, { debtor, client }) ||
            (!!party.clientName && normalizeEntityName(b.clientName) === normalizeEntityName(party.clientName))) &&
          invoiceBalanceDueOf(b) > 0
      )
      .sort((a, b) => (a.date || '').localeCompare(b.date || '') || (a.serialNo || 0) - (b.serialNo || 0));

    let remaining = amount;
    const modifiedInvoices: OfficeBillingEntry[] = [];
    const expected = new Map<string, number>();
    for (const inv of openInvoices) {
      if (remaining <= 0) break;
      const due = invoiceBalanceDueOf(inv);
      const applied = Math.min(remaining, due);
      if (applied <= 0) continue;
      const nextDue = Math.max(0, due - applied);
      modifiedInvoices.push({
        ...inv,
        receivedAmount: invoicePaidOf(inv) + applied,
        billingStatus: nextDue === 0 ? 'Received' : 'Partially Paid',
        paymentMode: pay.mode || inv.paymentMode,
        bankAccount: pay.bankAccount || inv.bankAccount,
        paymentRef: pay.reference || inv.paymentRef,
        paidDate: todayIso,
      });
      expected.set(inv.id || '', Number(inv.receivedAmount) || 0);
      remaining -= applied;
    }
    if (modifiedInvoices.length === 0) return;
    const byKey = new Map(modifiedInvoices.map((m) => [m.id || m.invoiceNumber, m]));
    setBillings((prev) => prev.map((b) => byKey.get(b.id || b.invoiceNumber) || b));
    const results = await Promise.all(modifiedInvoices.map((m) => saveBillingToDb(m, { expectedReceived: expected.get(m.id || '') })));
    const failed = results.find((r) => r.error);
    if (failed) {
      // Show again what the database still holds for the invoices that were not saved.
      const failedKeys = new Set(modifiedInvoices.filter((_, i) => results[i].error).map((m) => m.id || m.invoiceNumber));
      setBillings((prev) => prev.map((b) => (failedKeys.has(b.id || b.invoiceNumber) ? billings.find((x) => (x.id || x.invoiceNumber) === (b.id || b.invoiceNumber)) || b : b)));
      reportSave(failed, 'Invoice payment');
    }
  };

  const handleRecordDebtorPayment = async (
    debtorId: string,
    amount: number,
    mode?: string,
    reference?: string,
    bankAccount?: string
  ) => {
    const record = debtors.find((d) => d.id === debtorId);
    if (!record) return;
    // Book the receipt in the register's open month (the month the Debtors screen shows),
    // not this account's own last month, which can lag behind after a new month is started.
    const targetMonth = collectMonths(debtors).pop() || currentMonthKey();
    const updated = applyPayment(record, amount, targetMonth);
    setDebtors((prev) => prev.map((d) => (d.id === debtorId ? updated : d)));

    const dRes = await saveDebtorToDb(updated, record);
    if (dRes.error) {
      setDebtors((prev) => prev.map((d) => (d.id === debtorId ? record : d)));
      reportSave(dRes, 'Payment');
      return;
    }
    const persistedDebtor = dRes.saved || (dRes.id && dRes.id !== updated.id ? { ...updated, id: dRes.id } : updated);
    if (persistedDebtor.id !== updated.id) {
      setDebtors((prev) => prev.map((d) => (d.id === updated.id ? persistedDebtor : d)));
    }

    // FIFO settlement across open invoices for this client so Invoices & Billing stays in sync
    await settleOpenInvoices({ debtor: persistedDebtor }, amount, { mode, bankAccount, reference });

    const bankDesc = bankAccount ? ` into ${bankAccount}` : '';
    const refDesc = reference ? ` (Ref: ${reference})` : '';
    showToast(`₹${amount.toLocaleString('en-IN')} received from ${record.clientName}${bankDesc}`);
    addActivityLog(
      'Payment received',
      `₹${amount.toLocaleString('en-IN')} via ${mode || 'Payment'}${bankDesc}${refDesc} · balance now ₹${persistedDebtor.currentBalance.toLocaleString('en-IN')}`,
      record.clientName,
      'Payment'
    );
  };

  const handleReceiveInvoicePayment = async (
    invoice: OfficeBillingEntry,
    amount: number,
    mode?: string,
    reference?: string,
    bankAccount?: string
  ) => {
    if (!(amount > 0)) return;
    const todayIso = localIsoDate();
    const due = invoiceBalanceDueOf(invoice);
    const appliedToInvoice = Math.min(amount, due);
    // A draft (Pending) invoice was never added to the client's balance. Bill it now,
    // otherwise the payment would reduce the balance without the matching bill.
    const wasDraft = isDraftInvoice(invoice);
    const draftTotal = wasDraft ? invoiceTotalOf(invoice) : 0;
    const nextReceived = invoicePaidOf(invoice) + appliedToInvoice;
    const nextDue = Math.max(0, due - appliedToInvoice);

    const updatedInvoice: OfficeBillingEntry = {
      ...invoice,
      receivedAmount: nextReceived,
      billingStatus: nextDue === 0 ? 'Received' : 'Partially Paid',
      paymentMode: mode || invoice.paymentMode,
      bankAccount: bankAccount || invoice.bankAccount,
      paymentRef: reference || invoice.paymentRef,
      paidDate: todayIso,
    };

    const prevBillings = billings;
    const receivedBefore = Number(invoice.receivedAmount) || 0;
    setBillings((prev) =>
      prev.map((b) =>
        (invoice.id && b.id === invoice.id) || (invoice.invoiceNumber && b.invoiceNumber === invoice.invoiceNumber)
          ? updatedInvoice
          : b
      )
    );
    const invRes = await saveBillingToDb(updatedInvoice, { expectedReceived: receivedBefore });
    if (invRes.error) {
      setBillings(prevBillings);
      reportSave(invRes, 'Invoice payment');
      return;
    }

    // Sync payment to Debtor account (auto-creating if missing)
    const payMonth = currentMonthKey();
    let targetDebtor = findDebtorForBilling(debtors, clients, {
      debtorId: invoice.debtorId,
      clientId: invoice.clientId,
      clientName: invoice.clientName,
    });

    const prevDebtors = debtors;
    const accountBefore = targetDebtor;
    if (!targetDebtor) {
      const matchedClient = clients.find(
        (c) =>
          (invoice.clientId && c.id === invoice.clientId) ||
          c.tradeName.trim().toLowerCase() === invoice.clientName.trim().toLowerCase() ||
          c.name.trim().toLowerCase() === invoice.clientName.trim().toLowerCase()
      );
      const nextSNo = debtors.reduce((max, d) => Math.max(max, d.sNo || 0), 0) + 1;
      targetDebtor = matchedClient
        ? createDebtorFromClient(matchedClient, nextSNo, staffList, payMonth, 0)
        : {
            sNo: nextSNo,
            id: `deb-${Date.now()}`,
            clientId: invoice.clientId,
            clientName: invoice.clientName.trim(),
            phone: '',
            entityType: '',
            assignedStaff: '',
            months: [{ month: payMonth, opening: 0, received: 0, billed: 0 }],
            currentBalance: 0,
            status: 'Cleared',
            agingBucket: '0-30 Days',
          };
      if (draftTotal > 0) targetDebtor = applyBilling(targetDebtor, draftTotal, invoice.period || payMonth);
      targetDebtor = applyPayment(targetDebtor, amount, payMonth);
      setDebtors((prev) => [...prev, targetDebtor!]);
    } else {
      const ledgerMonth = collectMonths(debtors).pop() || payMonth;
      if (draftTotal > 0) targetDebtor = applyBilling(targetDebtor, draftTotal, invoice.period || ledgerMonth);
      targetDebtor = applyPayment(targetDebtor, amount, ledgerMonth);
      setDebtors((prev) => prev.map((d) => (d.id === targetDebtor!.id ? targetDebtor! : d)));
    }

    const dRes = await saveDebtorToDb(targetDebtor, accountBefore);
    if (dRes.error) {
      // The balance was not saved, so the invoice must not stay marked as paid.
      setDebtors(prevDebtors);
      setBillings(prevBillings);
      const undo = await saveBillingToDb(invoice, { expectedReceived: nextReceived });
      reportSave(undo.error ? { error: `${dRes.error}. Invoice ${invoice.invoiceNumber || ''} still shows this payment; please check it.` } : dRes, 'Payment');
      return;
    }
    if (dRes.saved) targetDebtor = dRes.saved;
    if (dRes.id && dRes.id !== targetDebtor.id) {
      const assignedId = dRes.id;
      setDebtors((prev) => prev.map((d) => (d.id === targetDebtor!.id ? { ...d, id: assignedId } : d)));
    }

    // A payment larger than this invoice's due settles the client's other open invoices.
    const extra = Math.max(0, amount - appliedToInvoice);
    if (extra > 0) {
      await settleOpenInvoices(
        { debtor: targetDebtor, clientId: invoice.clientId, clientName: invoice.clientName },
        extra,
        { mode, bankAccount, reference },
        [invoice.id || '', invoice.invoiceNumber || '']
      );
    }

    const bankDesc = bankAccount ? ` into ${bankAccount}` : '';
    const refDesc = reference ? ` (Ref: ${reference})` : '';
    showToast(`₹${amount.toLocaleString('en-IN')} received against ${invoice.invoiceNumber || invoice.clientName}`);
    addActivityLog(
      'Payment received',
      `${invoice.invoiceNumber || 'Invoice'} · ₹${amount.toLocaleString('en-IN')} via ${mode || 'Payment'}${bankDesc}${refDesc} · balance now ₹${targetDebtor.currentBalance.toLocaleString('en-IN')}`,
      invoice.clientName,
      'Payment'
    );
  };

  const handleBulkGenerateInvoices = async (
    items: Array<{ clientId?: string; clientName: string; filingType?: string; period?: string; estimatedFee?: number }>
  ) => {
    if (items.length === 0) return;
    const today = localIsoDate();
    const periodKey = today.slice(0, 7) || currentMonthKey();
    let nextNum = nextFreeInvoiceNumber;
    const prefix = preferences.invoicePrefix || 'SA/';
    const created: OfficeBillingEntry[] = [];

    const baseSerial = billings.reduce((max, b) => Math.max(max, b.serialNo || 0), 0);
    for (const item of items) {
      const matchedClient = clients.find(
        (c) =>
          (item.clientId && c.id === item.clientId) ||
          c.tradeName.trim().toLowerCase() === item.clientName.trim().toLowerCase() ||
          c.name.trim().toLowerCase() === item.clientName.trim().toLowerCase()
      );
      const matchedDebtor = findDebtorForBilling(debtors, clients, {
        clientId: item.clientId || matchedClient?.id,
        clientName: item.clientName,
      });
      const fee = item.estimatedFee || matchedClient?.monthlyAuditFee || 0;
      const desc = `Professional fees for ${item.filingType || 'Compliance'}${item.period ? ` (${item.period})` : ''}`;
      const invNo = `${prefix}${String(nextNum++).padStart(4, '0')}`;
      const entry: OfficeBillingEntry = {
        id: `bill-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        serialNo: baseSerial + created.length + 1,
        date: today,
        period: periodKey,
        clientId: item.clientId || matchedClient?.id,
        debtorId: matchedDebtor?.id,
        clientName: matchedClient?.tradeName || item.clientName,
        natureOfService: desc,
        professionalIncome: fee,
        oopExpenses: 0,
        invoiceNumber: invNo,
        billingStatus: 'Pending',
        user: currentUser?.name || 'Staff',
        lineItems: [
          {
            id: `srv-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            description: desc,
            amount: fee,
            month: item.period,
            itemType: 'service',
          },
        ],
      };
      created.push(entry);
    }

    setBillings((prev) => [...created, ...prev]);
    const saveResults = await Promise.all(created.map(async (b) => {
      const res = await saveBillingToDb(b, { isNew: true });
      return { tempId: b.id, res: res.error === INVOICE_NUMBER_TAKEN ? { error: 'an invoice number was used by someone else at the same moment. Refresh the page and try again' } : res };
    }));
    const idMap = new Map(
      saveResults
        .filter((x) => x.res.id && x.res.id !== x.tempId)
        .map((x) => [x.tempId, x.res.id!])
    );
    if (idMap.size > 0) {
      setBillings((prev) => prev.map((b) => (b.id && idMap.has(b.id) ? { ...b, id: idMap.get(b.id)! } : b)));
    }
    const firstErr = saveResults.find((x) => x.res.error)?.res;
    if (firstErr) {
      const failedIds = new Set(saveResults.filter((x) => x.res.error).map((x) => x.tempId));
      setBillings((prev) => prev.filter((b) => !(b.id && failedIds.has(b.id))));
      reportSave(firstErr, 'Bulk invoices');
    }
    const savedCount = saveResults.filter((x) => !x.res.error).length;
    if (savedCount > 0) advanceInvoiceCounter(nextNum);
    showToast(`Created ${savedCount} draft invoice(s) in Invoices & Billing`);
  };

  const handleRecordBilling = async (billingData: {
    id?: string;
    debtorId?: string;
    clientId?: string;
    clientName: string;
    amount: number;
    oopExpenses?: number;
    advanceReceived?: number;
    previousOutstandingOverride?: number;
    description: string;
    lineItems?: InvoiceLineItem[];
    invoiceNumber?: string;
    date?: string;
    oneDriveSynced?: boolean;
    oneDriveUrl?: string;
    spotPayment?: {
      type: 'full' | 'partial';
      amount: number;
      mode: string;
      bankAccount?: string;
      reference?: string;
    };
    clearPayment?: boolean;
  }) => {
    const totalAmount = billingData.amount + (billingData.oopExpenses || 0);
    const prefix = preferences.invoicePrefix || 'SA/';
    let invoiceNumber =
      billingData.invoiceNumber ||
      `${prefix}${String(nextFreeInvoiceNumber).padStart(4, '0')}`;
    const date = billingData.date || localIsoDate();
    const period = date.slice(0, 7) || currentMonthKey();

    // Only update an existing invoice when editing by its ID (never overwrite another client's invoice on number collision)
    const existingIndex = billingData.id
      ? billings.findIndex((b) => b.id === billingData.id)
      : -1;

    if (existingIndex < 0 && billings.some((b) => b.invoiceNumber === invoiceNumber)) {
      const maxExistingNum = billings.reduce((max, b) => {
        const no = b.invoiceNumber || '';
        if (!no.startsWith(prefix)) return max;
        const m = /(\d+)$/.exec(no);
        return m ? Math.max(max, parseInt(m[1], 10)) : max;
      }, nextFreeInvoiceNumber - 1);
      invoiceNumber = `${prefix}${String(maxExistingNum + 1).padStart(4, '0')}`;
    }

    const existing = existingIndex >= 0 ? billings[existingIndex] : null;
    const prevBillingsSnap = billings;
    const prevDebtorsSnap = debtors;
    const advanceAmt = Number(billingData.advanceReceived ?? existing?.advanceReceived ?? 0) || 0;
    const carriedOutstanding = Math.max(0, Number(billingData.previousOutstandingOverride ?? existing?.previousOutstanding ?? 0) || 0);
    const invoiceDueBeforeSpot = Math.max(0, totalAmount - advanceAmt);
    // Money taken on the spot can cover the carried outstanding too. The whole amount goes to
    // the client's balance; the invoice itself records only the part that settles its own fee.
    const spotTotal = billingData.spotPayment
      ? Math.max(0, Math.min(invoiceDueBeforeSpot + carriedOutstanding, Number(billingData.spotPayment.amount) || 0))
      : 0;
    const spotPaid = billingData.clearPayment
      ? 0
      : billingData.spotPayment
      ? Math.min(invoiceDueBeforeSpot, spotTotal)
      : existing
      ? invoicePaidOf(existing)
      : 0;
    const netAfterAll = Math.max(0, totalAmount - advanceAmt - spotPaid);
    const nextStatus: OfficeBillingEntry['billingStatus'] =
      netAfterAll === 0 && (spotPaid > 0 || (advanceAmt >= totalAmount && totalAmount > 0))
        ? 'Received'
        : spotPaid > 0
        ? 'Partially Paid'
        : 'Billed';

    // Resolve matched client & debtor reliably across id / tradeName / name
    const resolvedClient = clients.find(
      (c) =>
        (billingData.clientId && c.id === billingData.clientId) ||
        c.tradeName.trim().toLowerCase() === billingData.clientName.trim().toLowerCase() ||
        c.name.trim().toLowerCase() === billingData.clientName.trim().toLowerCase()
    );
    let targetDebtor = findDebtorForBilling(debtors, clients, {
      debtorId: billingData.debtorId,
      clientId: billingData.clientId || resolvedClient?.id,
      clientName: billingData.clientName,
    });

    let savedEntry: OfficeBillingEntry;

    if (existing) {
      const invCollision = billings.some(
        (b, i) => i !== existingIndex && b.invoiceNumber && b.invoiceNumber === billingData.invoiceNumber
      );
      const nextInvNo =
        billingData.invoiceNumber && !invCollision ? billingData.invoiceNumber : existing.invoiceNumber;
      savedEntry = {
        ...existing,
        invoiceNumber: nextInvNo,
        clientId: billingData.clientId || resolvedClient?.id || existing.clientId,
        debtorId: targetDebtor?.id || billingData.debtorId || existing.debtorId,
        clientName: billingData.clientName,
        natureOfService: billingData.description,
        professionalIncome: billingData.amount,
        oopExpenses: billingData.oopExpenses || 0,
        advanceReceived: advanceAmt,
        previousOutstanding: carriedOutstanding,
        receivedAmount: spotPaid,
        billingStatus: nextStatus,
        paymentMode: billingData.clearPayment ? undefined : (billingData.spotPayment?.mode || existing.paymentMode),
        bankAccount: billingData.clearPayment ? undefined : (billingData.spotPayment ? billingData.spotPayment.bankAccount : existing.bankAccount),
        paymentRef: billingData.clearPayment ? undefined : (billingData.spotPayment ? billingData.spotPayment.reference : existing.paymentRef),
        paidDate: billingData.clearPayment ? undefined : (billingData.spotPayment && spotPaid > 0 ? date : existing.paidDate),
        date,
        period,
        lineItems: billingData.lineItems || existing.lineItems,
        oneDriveSynced: billingData.oneDriveSynced ?? existing.oneDriveSynced,
        oneDriveUrl: billingData.oneDriveUrl ?? existing.oneDriveUrl,
        oneDriveSyncedAt: billingData.oneDriveSynced ? new Date().toISOString() : existing.oneDriveSyncedAt,
      };
      setBillings((prev) => prev.map((b, i) => (i === existingIndex ? savedEntry : b)));
      showToast(`Invoice ${nextInvNo || invoiceNumber} updated`);
    } else {
      savedEntry = {
        id: `bill-${Date.now()}`,
        serialNo: billings.reduce((max, b) => Math.max(max, b.serialNo || 0), 0) + 1,
        date,
        clientId: billingData.clientId || resolvedClient?.id,
        debtorId: targetDebtor?.id || billingData.debtorId,
        clientName: billingData.clientName,
        natureOfService: billingData.description,
        professionalIncome: billingData.amount,
        oopExpenses: billingData.oopExpenses || 0,
        advanceReceived: advanceAmt,
        previousOutstanding: carriedOutstanding,
        receivedAmount: spotPaid,
        user: currentUser?.name || '',
        billingStatus: nextStatus,
        paymentMode: billingData.spotPayment?.mode,
        bankAccount: billingData.spotPayment?.bankAccount,
        paymentRef: billingData.spotPayment?.reference,
        paidDate: spotPaid > 0 ? date : undefined,
        invoiceNumber,
        period,
        lineItems: billingData.lineItems,
        oneDriveSynced: !!billingData.oneDriveSynced,
        oneDriveUrl: billingData.oneDriveUrl || undefined,
        oneDriveSyncedAt: billingData.oneDriveSynced ? new Date().toISOString() : undefined,
      };
      setBillings((prev) => [savedEntry, ...prev]);

      // Keep the counter one past the number just used.
      const usedNum = Number(/(\d+)$/.exec(invoiceNumber)?.[1] || 0);
      if (usedNum >= nextFreeInvoiceNumber) advanceInvoiceCounter(usedNum + 1);
      const spotSummary = spotTotal > 0 ? ` · ₹${spotTotal.toLocaleString('en-IN')} paid on spot` : '';
      showToast(`Invoice ${invoiceNumber} · ₹${totalAmount.toLocaleString('en-IN')} billed to ${billingData.clientName}${spotSummary}`);
      addActivityLog(
        spotTotal > 0 ? 'Fee billed & spot payment' : 'Fee billed',
        `${invoiceNumber} · ₹${totalAmount.toLocaleString('en-IN')} for ${billingData.description}${spotSummary}`,
        billingData.clientName,
        'Payment'
      );
    }

    // Update or auto-create Debtor account so invoice value & spot payment reflect immediately
    const wasCreatedNow = !targetDebtor;
    if (!targetDebtor) {
      const nextSNo = debtors.reduce((max, d) => Math.max(max, d.sNo || 0), 0) + 1;
      const openMonth = collectMonths(debtors).pop() || period;
      targetDebtor = resolvedClient
        ? createDebtorFromClient(resolvedClient, nextSNo, staffList, openMonth, 0)
        : {
            sNo: nextSNo,
            id: `deb-${Date.now()}`,
            clientId: billingData.clientId,
            clientName: billingData.clientName.trim(),
            phone: '',
            entityType: '',
            assignedStaff: '',
            months: [{ month: openMonth, opening: 0, received: 0, billed: 0 }],
            currentBalance: 0,
            status: 'Cleared',
            agingBucket: '0-30 Days',
          };
    }

    const ledgerPeriod = period || collectMonths([targetDebtor]).pop() || currentMonthKey();
    const accountBefore = targetDebtor;
    let updatedDebtor = targetDebtor;
    // The outstanding override sets the balance before a NEW bill. When editing, the balance
    // already contains this invoice, so overriding it would wipe the bill.
    if (
      !existing &&
      billingData.previousOutstandingOverride !== undefined &&
      updatedDebtor.currentBalance !== billingData.previousOutstandingOverride
    ) {
      updatedDebtor = setDebtorBalance(updatedDebtor, billingData.previousOutstandingOverride, ledgerPeriod);
    }
    if (existing && !isDraftInvoice(existing)) {
      const oldPeriod = existing.period || ledgerPeriod;
      if (oldPeriod !== ledgerPeriod) {
        // Invoice moved to another month: take the old bill out of its month, book the new one.
        updatedDebtor = adjustBilling(updatedDebtor, -invoiceTotalOf(existing), oldPeriod);
        updatedDebtor = applyBilling(updatedDebtor, totalAmount, ledgerPeriod);
      } else {
        const billedDelta = totalAmount - invoiceTotalOf(existing);
        if (billedDelta !== 0) updatedDebtor = adjustBilling(updatedDebtor, billedDelta, ledgerPeriod);
      }
      const spotExtra = Math.max(0, spotTotal - (billingData.spotPayment ? spotPaid : 0));
      const paidDelta = billingData.clearPayment
        ? -invoicePaidOf(existing)
        : billingData.spotPayment
        ? spotPaid - invoicePaidOf(existing) + spotExtra
        : 0;
      if (paidDelta !== 0) {
        const payTargetPeriod =
          paidDelta < 0 ? paymentMonthOf(existing, updatedDebtor) : ledgerPeriod;
        updatedDebtor = adjustPayment(updatedDebtor, paidDelta, payTargetPeriod);
      }
      const advanceDelta = advanceAmt - (Number(existing.advanceReceived) || 0);
      if (advanceDelta !== 0) {
        updatedDebtor = adjustPayment(updatedDebtor, advanceDelta, ledgerPeriod);
      }
    } else {
      // An advance already entered in Debtors shows as a credit balance; only the part of the
      // advance not already there is recorded now, so it is never counted twice.
      const creditBefore = Math.max(0, -updatedDebtor.currentBalance);
      const advanceToRecord = Math.max(0, advanceAmt - creditBefore);
      updatedDebtor = applyBilling(updatedDebtor, totalAmount, ledgerPeriod);
      if (advanceToRecord > 0) {
        updatedDebtor = applyPayment(updatedDebtor, advanceToRecord, ledgerPeriod);
      }
      if (spotTotal > 0) {
        updatedDebtor = applyPayment(updatedDebtor, spotTotal, ledgerPeriod);
      }
    }

    if (wasCreatedNow) {
      setDebtors((prev) => [...prev, updatedDebtor]);
    } else {
      setDebtors((prev) => prev.map((d) => (d.id === updatedDebtor.id ? updatedDebtor : d)));
    }

    const dRes = await saveDebtorToDb(updatedDebtor, wasCreatedNow ? undefined : accountBefore);
    if (dRes.error) {
      setDebtors(prevDebtorsSnap);
      setBillings(prevBillingsSnap);
      reportSave(dRes, 'Balance');
      throw new Error(dRes.error);
    }
    if (dRes.id && dRes.id !== updatedDebtor.id) {
      const assignedDebId = dRes.id;
      setDebtors((prev) => prev.map((d) => (d.id === updatedDebtor.id ? { ...d, id: assignedDebId } : d)));
      savedEntry = { ...savedEntry, debtorId: assignedDebId };
    } else if (!savedEntry.debtorId) {
      savedEntry = { ...savedEntry, debtorId: updatedDebtor.id };
    }

    const bRes = await saveBillingToDb(
      savedEntry,
      existing ? { expectedReceived: Number(existing.receivedAmount) || 0 } : { isNew: true }
    );
    if (bRes.error) {
      setBillings(prevBillingsSnap);
      // The invoice was not saved, so take its amount back off the client's balance.
      const accountId = dRes.id || updatedDebtor.id;
      const undo = await saveDebtorToDb({ ...accountBefore, id: accountId }, { ...updatedDebtor, id: accountId });
      if (bRes.error === INVOICE_NUMBER_TAKEN) {
        const failure = new Error(
          `Invoice ${invoiceNumber} was just used by someone else. ${bRes.nextNumber} is free and has been filled in; please save again.`
        ) as Error & { nextNumber?: string };
        failure.nextNumber = bRes.nextNumber;
        fetchBillingsFromDb().then(setBillings).catch(() => {});
        throw failure;
      }
      const message = undo.error ? `${bRes.error}. The balance of ${billingData.clientName} may include it; please check Debtors.` : bRes.error;
      reportSave({ error: message }, 'Invoice');
      throw new Error(message);
    }
    const finalBillId = bRes.id || savedEntry.id;
    setBillings((prev) =>
      prev.map((b) =>
        b.id === savedEntry.id || (savedEntry.invoiceNumber && b.invoiceNumber === savedEntry.invoiceNumber)
          ? { ...b, id: finalBillId, debtorId: savedEntry.debtorId }
          : b
      )
    );

    // Money taken on the spot beyond this invoice's own fee settles the client's older invoices.
    const spotExtra = Math.max(0, spotTotal - (billingData.spotPayment ? spotPaid : 0));
    if (spotExtra > 0) {
      await settleOpenInvoices(
        { debtor: updatedDebtor, clientId: savedEntry.clientId, clientName: savedEntry.clientName },
        spotExtra,
        { mode: billingData.spotPayment?.mode, bankAccount: billingData.spotPayment?.bankAccount, reference: billingData.spotPayment?.reference },
        [savedEntry.id || '', savedEntry.invoiceNumber || '', bRes.id || '']
      );
    }
  };

  const handleAddDebtorBilling = async (
    debtorId: string,
    amount: number,
    description: string,
    oopExpenses = 0,
    invoiceNoOverride?: string,
    oneDriveSynced?: boolean,
    oneDriveUrl?: string,
    lineItems?: InvoiceLineItem[]
  ) => {
    const record = debtors.find((d) => d.id === debtorId);
    await handleRecordBilling({
      debtorId,
      clientId: record?.clientId,
      clientName: record ? record.clientName : 'Client',
      amount,
      description,
      oopExpenses,
      invoiceNumber: invoiceNoOverride,
      oneDriveSynced,
      oneDriveUrl,
      lineItems,
    });
  };

  const handleDeleteBilling = async (idOrInvoiceNo: string) => {
    if (!idOrInvoiceNo) return;
    const target = billings.find((b) => b.id === idOrInvoiceNo || (b.invoiceNumber && b.invoiceNumber === idOrInvoiceNo));
    const res = await deleteBillingFromDb(idOrInvoiceNo);
    if (res.error) return showToast(`Invoice was not deleted: ${res.error}`, true);
    setBillings((prev) => prev.filter((b) => b.id !== idOrInvoiceNo && !(idOrInvoiceNo && b.invoiceNumber === idOrInvoiceNo)));
    showToast('Invoice deleted');
    addActivityLog('Invoice deleted', `Invoice ${target?.invoiceNumber || idOrInvoiceNo} removed`, target?.clientName, 'Payment');

    if (target && !isDraftInvoice(target)) {
      const matchedDebtor = findDebtorForBilling(debtors, clients, {
        debtorId: target.debtorId,
        clientId: target.clientId,
        clientName: target.clientName,
      });
      if (matchedDebtor) {
        const revPeriod = target.period || collectMonths([matchedDebtor]).pop() || currentMonthKey();
        let updatedDebtor = adjustBilling(matchedDebtor, -invoiceTotalOf(target), revPeriod);
        const totalSettled = invoicePaidOf(target) + (Number(target.advanceReceived) || 0);
        if (totalSettled > 0) {
          updatedDebtor = adjustPayment(updatedDebtor, -totalSettled, paymentMonthOf(target, matchedDebtor));
        }
        setDebtors((prev) => prev.map((d) => (d.id === matchedDebtor.id ? updatedDebtor : d)));
        reportSave(await saveDebtorToDb(updatedDebtor, matchedDebtor), 'Balance');
      }
    }
  };

  const handleBulkDeleteBillings = async (keys: string[]) => {
    if (!isAdmin || keys.length === 0) return;
    const results = await Promise.all(keys.map((k) => deleteBillingFromDb(k)));
    const keySet = new Set(keys.filter((_, i) => !results[i].error));
    const targets = billings.filter((b) => (b.id && keySet.has(b.id)) || (b.invoiceNumber && keySet.has(b.invoiceNumber)));
    setBillings((prev) => prev.filter((b) => !(b.id && keySet.has(b.id)) && !(b.invoiceNumber && keySet.has(b.invoiceNumber))));

    const workingDebtors = [...debtors];
    const touchedDebtors = new Map<string, DebtorRecord>();
    for (const target of targets) {
      if (isDraftInvoice(target)) continue;
      const matched = findDebtorForBilling(workingDebtors, clients, {
        debtorId: target.debtorId,
        clientId: target.clientId,
        clientName: target.clientName,
      });
      if (matched) {
        const revPeriod = target.period || collectMonths([matched]).pop() || currentMonthKey();
        let next = adjustBilling(matched, -invoiceTotalOf(target), revPeriod);
        const totalSettled = invoicePaidOf(target) + (Number(target.advanceReceived) || 0);
        if (totalSettled > 0) next = adjustPayment(next, -totalSettled, paymentMonthOf(target, matched));
        const idx = workingDebtors.findIndex((d) => d.id === matched.id);
        if (idx >= 0) workingDebtors[idx] = next;
        touchedDebtors.set(next.id, next);
      }
    }
    if (touchedDebtors.size > 0) {
      setDebtors(workingDebtors);
      const saves = await Promise.all(Array.from(touchedDebtors.values()).map((d) => saveDebtorToDb(d, debtors.find((x) => x.id === d.id))));
      const saveErr = saves.find((r) => r.error);
      if (saveErr) reportSave(saveErr, 'Balance');
    }
    const firstErr = results.find((r) => r.error);
    if (firstErr) reportSave(firstErr, 'Bulk invoice deletion');
    showToast(`Deleted ${targets.length} invoice(s)`);
    addActivityLog('Invoices bulk deleted', `Removed ${targets.length} invoice(s)`, undefined, 'Payment');
  };

  const handleAddDebtorAccount = async (newDebtor: DebtorRecord) => {
    setDebtors((prev) => [newDebtor, ...prev.filter((d) => d.id !== newDebtor.id && d.clientName.toLowerCase() !== newDebtor.clientName.toLowerCase())]);
    showToast(`${newDebtor.clientName} added to debtors`);
    addActivityLog('Debtor added', `${newDebtor.clientName} (opening balance ₹${newDebtor.currentBalance.toLocaleString('en-IN')})`, newDebtor.clientName, 'Payment');
    const res = await saveDebtorToDb(newDebtor);
    if (res.error) return showToast(`Debtor was not saved: ${res.error}`, true);
    if (!LOCAL_MODE) setDebtors(await fetchDebtorsFromDb());
  };

  const handleStartDebtorMonth = async (key: string): Promise<{ error?: string }> => {
    if (!isAdmin) return { error: 'Only administrators can start a new month.' };
    const rolled = startMonth(debtors, key);
    const res = await importDebtorWorkbookToDb(rolled, []);
    if (res.error) return { error: res.error };
    setDebtors(res.debtors);
    showToast(`${monthLabel(key)} started for ${rolled.length} accounts`);
    addActivityLog('Debtor month started', `${monthLabel(key)} opened for ${rolled.length} accounts, balances carried forward`, undefined, 'Payment');
    return {};
  };

  const handleImportDebtors = async (result: DebtorWorkbookResult): Promise<{ error?: string }> => {
    const res = await importDebtorWorkbookToDb(result.records, result.billings);
    if (res.error) return { error: res.error };
    setDebtors(res.debtors);
    setBillings(res.billings);
    showToast(`Imported ${result.records.length} accounts and ${result.billings.length} billing entries`);
    addActivityLog('Debtors imported', `${result.records.length} accounts, ${result.billings.length} billing entries from Excel`, undefined, 'Payment');
    return {};
  };

  const handleSelectClient = (clientId: string) => {
    const found = clients.find((c) => c.id === clientId);
    if (found) {
      setSelectedClient(found);
      setIsDrawerOpen(true);
    }
  };

  // ======================================================= render gates
  if (!authReady) return <FullScreenMessage title="Loading…" />;

  if (recoveryMode) {
    return <SetNewPasswordView theme={theme} onToggleTheme={toggleTheme} onDone={() => setRecoveryMode(false)} />;
  }

  if (!LOCAL_MODE && !session) {
    return <LoginView theme={theme} onToggleTheme={toggleTheme} />;
  }

  if (!LOCAL_MODE && dataState !== 'ready') {
    return dataState === 'error' ? (
      <FullScreenMessage title="Could not load data" description="Check your connection and try again." action={<Button onClick={() => loadAll()}>Retry</Button>} />
    ) : (
      <FullScreenMessage title="Loading…" />
    );
  }

  if (!currentUser || currentUser.status !== 'Active') {
    return (
      <FullScreenMessage
        title="Your account is not active"
        description="Ask Shameer or Ameen to activate your login, then sign in again."
        action={<Button onClick={handleLogout}>Sign Out</Button>}
      />
    );
  }

  const handleApplyUpdate = async () => {
    setIsApplyingUpdate(true);
    if (window.__applyCrmUpdate) {
      await window.__applyCrmUpdate();
    } else {
      window.location.reload();
    }
  };

  // Show a non-blocking banner at the top whenever a new version is available
  const updateBanner = isUpdateReady ? (
    <div
      role="status"
      className="fixed top-3 left-1/2 -translate-x-1/2 z-[70] bg-surface border border-line-strong shadow-dialog rounded-lg pl-3.5 pr-2 py-1.5 flex items-center gap-3 text-sm animate-pop-in"
    >
      <RefreshCw className={`w-3.5 h-3.5 text-accent shrink-0 ${isApplyingUpdate ? 'animate-spin' : ''}`} strokeWidth={2} />
      <span className="font-medium text-fg whitespace-nowrap">New version available</span>
      <Button size="sm" variant="primary" onClick={handleApplyUpdate} disabled={isApplyingUpdate} title="Clear cache and reload into the latest version">
        {isApplyingUpdate ? 'Updating…' : 'Update Now'}
      </Button>
    </div>
  ) : null;
  const activeStaffFilter = selectedStaffId ? staffList.find((s) => s.id === selectedStaffId) : null;
  const gstOverdueCount = gstCompliance.filter((i) => i.priorityLevel === 'overdue').length;

  const restricted = (text: string) => (
    <Card className="max-w-md mx-auto mt-10">
      <EmptyState icon={ShieldAlert} title="Restricted" description={text} />
    </Card>
  );

  return (
    <FeeAccess.Provider value={canViewFees}>
    <div className="h-screen w-screen overflow-hidden flex bg-canvas text-fg">
      {updateBanner}
      {toast && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-[60] max-w-md bg-ink text-ink-fg pl-3 pr-4 py-2.5 rounded-lg shadow-dialog flex items-center gap-2.5 text-sm font-medium animate-toast-in"
        >
          {toast.error ? <AlertCircle className="w-4 h-4 text-danger shrink-0" strokeWidth={2} /> : <Check className="w-4 h-4 text-success shrink-0" strokeWidth={2} />}
          <span>{toast.message}</span>
        </div>
      )}

      <Sidebar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        staffList={staffList}
        currentUser={currentUser}
        selectedStaffId={selectedStaffId}
        setSelectedStaffId={setSelectedStaffId}
        canViewFees={canViewFees}
        monthlyTaskCount={monthlyWorkTasks.filter((t) => isOpen(t.status)).length}
        quarterlyTaskCount={quarterlyTasks.filter((t) => isOpen(t.status)).length}
        itrCount={combinedAnnualFilings.filter((i) => isOpen(i.status)).length}
        otherAssignmentsCount={otherAssignmentTasks.filter((t) => isOpen(t.status)).length}
        totalClientsCount={activeClients.length}
        debtorsCount={debtors.filter((d) => d.currentBalance > 0).length}
        invoicesCount={billings.length}
        gstOverdueCount={gstOverdueCount}
        dscExpiringCount={dscRecords.filter((d) => ['expired', 'soon'].includes(dscState(d).state)).length}
        unassignedTicketsCount={tickets.filter((t) => t.status === 'Unassigned').length}
        isMobileOpen={isMobileSidebarOpen}
        onCloseMobile={() => setIsMobileSidebarOpen(false)}
        onOpenNewTaskWithService={handleOpenNewTaskWithService}
        onSelectTabWithService={handleSelectTabWithService}
      />

      <div className="flex-1 flex flex-col h-screen min-w-0 overflow-hidden">
        <Header
          activeTab={activeTab}
          onOpenCommandPalette={() => setIsCommandPaletteOpen(true)}
          currentUser={currentUser}
          onLogout={handleLogout}
          onChangePassword={() => setIsChangePasswordOpen(true)}
          canChangePassword={!LOCAL_MODE}
          theme={theme}
          onToggleTheme={toggleTheme}
          activeTheme={activeTheme}
          onSelectTheme={setActiveTheme}
          colourAccents={colourAccents}
          onToggleColourAccents={setColourAccents}
          onRefreshData={!LOCAL_MODE ? () => loadAll(true).then((ok) => showToast(ok ? 'Showing the latest data' : 'Could not refresh. Check your internet connection and try again.', !ok)) : undefined}
          onOpenNewTask={() => {
            setInitialTaskCategory('monthly');
            setInitialTaskService(undefined);
            setIsCategoryLocked(false);
            setIsNewTaskOpen(true);
          }}
          onToggleMobileSidebar={() => setIsMobileSidebarOpen((prev) => !prev)}
        />

        <main className="flex-1 overflow-y-auto">
          <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-6 lg:py-7 space-y-6">
            {LOCAL_MODE && (
              <div className="flex items-center gap-2 h-10 px-3 rounded-lg border border-warning/30 text-sm text-fg-muted">
                <AlertCircle className="w-4 h-4 text-warning" strokeWidth={1.75} />
                Sample data — no database is configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.
              </div>
            )}

            {activeStaffFilter && (
              <div className="flex items-center justify-between gap-3 h-10 pl-2 pr-1.5 rounded-lg border border-line bg-surface text-sm shadow-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <Avatar initials={activeStaffFilter.initials} seed={activeStaffFilter.name} size="xs" />
                  <span className="text-fg-subtle">Showing work for</span>
                  <span className="font-medium text-fg truncate">{activeStaffFilter.name}</span>
                </div>
                <Button size="sm" variant="ghost" onClick={() => setSelectedStaffId(null)}>
                  Clear Filter
                </Button>
              </div>
            )}

            {activeTab === 'dashboard' && (
              <div className="space-y-6">
                <OverviewStats
                  currentUser={currentUser}
                  totalClients={activeClients.length}
                  monthlyTasks={monthlyTasks}
                  itrFilings={itrFilings}
                  tickets={tickets}
                  dscRecords={dscRecords}
                  billings={canViewFees ? billings : []}
                  debtors={canViewFees ? debtors : []}
                  showFees={canViewFees}
                  staffList={staffList}
                  financialYear={preferences.financialYear}
                  dueSoonDays={preferences.dueSoonDays}
                  onNavigateTab={(tab) => setActiveTab(tab)}
                  onFilterStaff={(staffId) => setSelectedStaffId(staffId)}
                />
                <ComplianceTaskManager
                  title="Work to do"
                  section="dashboard"
                  allPeriodsLabel="All periods"
                  tasks={monthlyTasks}
                  staffList={staffList}
                  selectedStaffId={selectedStaffId}
                  filingTypes={practiceConfigs.filing_types}
                  dueSoonDays={preferences.dueSoonDays}
                  onUpdateStatus={handleUpdateMonthlyStatus}
                  onSetPriority={handleSetPriority}
                  onEditTask={handleEditTask}
                  onBulkDelete={isAdmin ? handleBulkDeleteTasks : undefined}
                  onOpenWhatsApp={(task) => openWhatsApp({ task })}
                  onSelectClient={handleSelectClient}
                />
              </div>
            )}

            {activeTab === 'gst-tracker' && (
              <GSTComplianceTracker
                complianceItems={gstCompliance}
                staffList={staffList}
                selectedStaffId={selectedStaffId}
                returnTypes={practiceConfigs.return_types}
                onOpenWhatsApp={(gst) => openWhatsApp({ gst })}
                onMarkAsFiled={handleMarkGSTAsFiled}
                onExport={canViewFees ? { debtors, billings } : undefined}
              />
            )}

            {activeTab === 'monthly' && (
              <ComplianceTaskManager
                key="monthly"
                section="monthly"
                title="Monthly Compliance"
                tasks={monthlyWorkTasks}
                staffList={staffList}
                selectedStaffId={selectedStaffId}
                serviceTabs={['GST', 'TDS Payment', 'PF Filing', 'ESI Filing', 'Accounting and Bookkeeping', 'Monthly MIS Report']}
                activeServiceTab={activeMonthlyServiceTab}
                onServiceTabChange={setActiveMonthlyServiceTab}
                filingTypes={['GSTR-1 (Sales)', 'GSTR-3B (Summary)']}
                dueSoonDays={preferences.dueSoonDays}
                onUpdateStatus={handleUpdateMonthlyStatus}
                onSetPriority={handleSetPriority}
                onEditTask={handleEditTask}
                onBulkDelete={isAdmin ? handleBulkDeleteTasks : undefined}
                onOpenWhatsApp={(task) => openWhatsApp({ task })}
                onSelectClient={handleSelectClient}
                onAddNewTask={(service) => handleOpenNewTaskWithService('monthly', service, true)}
                onImportClients={(o) => setImportWork({ category: 'monthly', ...o })}
                onBulkGenerateInvoices={canEditFees ? handleBulkGenerateInvoices : undefined}
              />
            )}

            {activeTab === 'quarterly' && (
              <ComplianceTaskManager
                key="quarterly"
                section="quarterly"
                title="Quarterly Compliance"
                allPeriodsLabel="All quarters"
                periodOptions={quartersOfYear(currentFyRange().fy)}
                tasks={quarterlyTasks}
                staffList={staffList}
                selectedStaffId={selectedStaffId}
                serviceTabs={['GST (QRMP / CMP-08)', 'TDS (24Q / 26Q / 27Q)']}
                activeServiceTab={activeQuarterlyServiceTab}
                onServiceTabChange={setActiveQuarterlyServiceTab}
                filingTypes={['TDS Return (24Q - Salary)', 'TDS Return (26Q - Non-Salary)', 'TDS Return (27Q)']}
                dueSoonDays={preferences.dueSoonDays}
                onUpdateStatus={handleUpdateMonthlyStatus}
                onSetPriority={handleSetPriority}
                onEditTask={handleEditTask}
                onBulkDelete={isAdmin ? handleBulkDeleteTasks : undefined}
                onOpenWhatsApp={(task) => openWhatsApp({ task })}
                onSelectClient={handleSelectClient}
                onAddNewTask={(service) => handleOpenNewTaskWithService('quarterly', service, true)}
                onImportClients={(o) => setImportWork({ category: 'quarterly', ...o })}
                onBulkGenerateInvoices={canEditFees ? handleBulkGenerateInvoices : undefined}
              />
            )}

            {activeTab === 'assignments' && (
              <OtherAssignmentsManager
                tasks={otherAssignmentTasks}
                staffList={staffList}
                selectedStaffId={selectedStaffId}
                isAdmin={isAdmin}
                onUpdateStatus={handleUpdateMonthlyStatus}
                onSetPriority={handleSetPriority}
                onDelete={isAdmin ? handleDeleteTask : undefined}
                onOpenWhatsApp={(task) => openWhatsApp({ task })}
                onSelectClient={handleSelectClient}
                onNewAssignment={() => handleOpenNewTaskWithService('other', undefined, true)}
                onEditAssignment={handleEditTask}
                clients={activeClients}
              />
            )}

            {activeTab === 'itr' && (
              <ITRFilingsManager
                title="Annual Compliance"
                itrFilings={combinedAnnualFilings}
                staffList={staffList}
                selectedStaffId={selectedStaffId}
                dueSoonDays={preferences.itrDueSoonDays}
                activeGroup={activeAnnualPillarTab}
                activeSub={activeAnnualSubTab}
                onGroupChange={(group, sub) => {
                  setActiveAnnualPillarTab(group);
                  setActiveAnnualSubTab(sub);
                }}
                onOpenWhatsApp={(itr) => openWhatsApp({ itr })}
                onSelectClient={handleSelectClient}
                onUpdateITRStatus={handleUpdateITRStatus}
                onSetPriority={handleSetPriority}
                onEditITR={handleEditITR}
                onAddNewTask={(service) => handleOpenNewTaskWithService('annual', service, true)}
                onImportClients={(o) => setImportWork({ category: 'annual', ...o })}
                onDelete={isAdmin ? handleDeleteAnnual : undefined}
              />
            )}

            {activeTab === 'clients' && (
              <ClientDirectory
                clients={clientsForDisplay}
                debtors={debtors}
                canViewFees={canViewFees}
                staffList={staffList}
                isAdmin={isAdmin}
                entityTypes={practiceConfigs.entity_types}
                onAddClient={handleAddNewClient}
                onEditClient={(client) => setEditingClient(client)}
                onArchive={isAdmin ? handleArchiveClient : undefined}
                onDelete={isAdmin ? handleDeleteClient : undefined}
                onSelectClient={handleSelectClient}
                onGenerateInvoice={(c) => {
                  setInvoiceModalTarget(c);
                  setIsInvoiceModalOpen(true);
                }}
                onOpenWhatsAppForClient={(c) => {
                  const task = monthlyTasks.find((t) => t.clientId === c.id);
                  if (task) openWhatsApp({ task });
                  else showToast(`No open filing for ${c.tradeName} to message about`);
                }}
              />
            )}

            {activeTab === 'master-data' && (
              <MasterDataManager
                records={masterData}
                clients={clients}
                debtors={canViewFees ? debtors : []}
                canEdit={Boolean(currentUser)}
                onImportToClients={isAdmin ? async (items) => {
                  const { added, failed } = await addMissingClients(
                    items.map(({ record, outstandingAmount }) => ({ name: record.clientName, record, outstanding: outstandingAmount }))
                  );
                  if (failed.length > 0) showToast(`${added.length} added. ${failed.length} not saved: ${failed[0]}`, true);
                  else showToast(`${added.length} ${added.length === 1 ? 'client' : 'clients'} added to Clients`);
                } : undefined}
                credentials={credentials}
                onSaveRecord={async (rec) => {
                  const before = masterData.find((x) => x.id === rec.id);
                  setMasterData((prev) => (before ? prev.map((x) => (x.id === rec.id ? { ...rec, password: '' } : x)) : [...prev, { ...rec, password: '' }]));
                  const res = await saveMasterDataRecordToDb(rec);
                  if (res.error) {
                    setMasterData((prev) => (before ? prev.map((x) => (x.id === rec.id ? before : x)) : prev.filter((x) => x.id !== rec.id)));
                    reportSave(res, 'Master Data');
                  } else if (rec.password) refreshCredentials();
                }}
                onBulkSaveRecords={handleImportMasterData}
                onDeleteRecord={async (id) => {
                  const res = await deleteMasterDataRecordFromDb(id);
                  if (res.error) return reportSave(res, 'Master Data deletion');
                  setMasterData((prev) => prev.filter((x) => x.id !== id));
                  showToast('Client removed from Master Data');
                }}
                onStartNextPeriod={async (category: MasterDataCategory, nextKey: string) => {
                  const nextAll = startNextMasterPeriod(masterData, category, nextKey);
                  const res = await bulkSaveMasterDataToDb(nextAll.filter((r) => r.category === category));
                  if (res.error) return reportSave(res, 'New period');
                  setMasterData(nextAll);
                  showToast(`Started ${nextKey}. Active clients carried forward.`);
                }}
              />
            )}

            {activeTab === 'invoices' &&
              (canViewFees ? (
                <InvoicesManager
                  billings={billings}
                  clients={clients}
                  debtors={debtors}
                  firmProfile={firmProfile}
                  monthlyTasks={monthlyWorkTasks}
                  quarterlyTasks={quarterlyTasks}
                  itrFilings={combinedAnnualFilings}
                  canEdit={canEditFees}
                  onOpenInvoiceModal={(clientOrDebtor, prefill) => {
                    setInvoiceModalTarget(clientOrDebtor || null);
                    setInvoicePrefillBilling(prefill || null);
                    setIsInvoiceModalOpen(true);
                  }}
                  onReceivePayment={handleReceiveInvoicePayment}
                  onDeleteBilling={isAdmin ? handleDeleteBilling : undefined}
                  onBulkDeleteBillings={isAdmin ? handleBulkDeleteBillings : undefined}
                />
              ) : (
                restricted('Invoices and billing registers are visible to administrators and staff given fee access.')
              ))}

            {activeTab === 'debtors' &&
              (canViewFees ? (
                <DebtorsManager
                  debtors={debtors}
                  billings={billings}
                  staffList={staffList}
                  selectedStaffId={selectedStaffId}
                  clients={clients}
                  preferences={invoicePreferences}
                  firmProfile={firmProfile}
                  canEdit={canEditFees}
                  canImport={isAdmin}
                  gstCompliance={gstCompliance}
                  onOpenWhatsApp={(debtor) => openWhatsApp({ debtor })}
                  onRecordPayment={handleRecordDebtorPayment}
                  onRecordBilling={handleRecordBilling}
                  onAddBilling={handleAddDebtorBilling}
                  onAddAccount={canEditFees ? handleAddDebtorAccount : undefined}
                  onSyncClients={canEditFees ? handleSyncClientsToDebtors : undefined}
                  onDelete={isAdmin ? handleDeleteDebtor : undefined}
                  onImport={handleImportDebtors}
                  onStartMonth={isAdmin ? handleStartDebtorMonth : undefined}
                />
              ) : (
                restricted('Fee accounts are visible to administrators and staff given fee access.')
              ))}

            {activeTab === 'staff' && (
              <div className="space-y-6">
                <StaffTicketDesk
                  tickets={tickets}
                  staffList={staffList}
                  selectedStaffId={selectedStaffId}
                  currentStaffId={currentUser.id}
                  onAssignToStaff={handleAssignTicket}
                  onUpdateStatus={handleUpdateTicketStatus}
                  onEditTicket={handleEditTicket}
                  onDelete={isAdmin ? handleDeleteTicket : undefined}
                  onOpenNewTicketModal={() => setIsNewTicketOpen(true)}
                  onOpenWhatsAppForTicket={(ticket) => openWhatsApp({ ticket })}
                  onSelectClient={handleSelectClient}
                />
                {SHOW_OWNER && <StaffWorkloadView
                  staffList={staffList}
                  tasks={monthlyTasks}
                  onSelectStaff={(id) => {
                    setSelectedStaffId(id);
                    setActiveTab('monthly');
                  }}
                />}
              </div>
            )}

            {activeTab === 'passwords' && (
              <PasswordManager
                credentials={credentials}
                clients={activeClients}
                masterData={masterData}
                ready={vaultReady}
                isAdmin={isAdmin}
                onChanged={refreshCredentials}
                onToast={showToast}
              />
            )}

            {activeTab === 'dsc' && (
              <DscTracker
                records={dscRecords}
                clients={activeClients}
                staffList={staffList}
                ready={vaultReady}
                isAdmin={isAdmin}
                onChanged={async () => {
                  const res = await fetchDscRecords();
                  if (res.error) return showToast(`DSC list could not be loaded: ${res.error}`, true);
                  setDscRecords(res.items);
                }}
                onToast={showToast}
                onLog={(action, details, clientName) => addActivityLog(action, details, clientName, 'Client')}
              />
            )}

            {activeTab === 'employees' &&
              (isAdmin ? (
                <EmployeeManagement
                  currentUser={currentUser}
                  profiles={profilesWithCounts}
                  preferences={preferences}
                  onAddEmployee={handleAddEmployee}
                  onToggleStatus={handleToggleEmployeeStatus}
                  onUpdateEmployee={handleUpdateEmployee}
                  onSetPassword={handleSetEmployeePassword}
                  onDeleteEmployee={isAdmin ? handleDeleteEmployee : undefined}
                  onSelectEmployeeWork={(name) => {
                    const staff = staffList.find((s) => s.name === name);
                    if (staff) {
                      setSelectedStaffId(staff.id);
                      setActiveTab('monthly');
                    }
                  }}
                />
              ) : (
                restricted('Team management is available to administrators only.')
              ))}

            {activeTab === 'activity' &&
              (isAdmin ? (
                <ActivityHistory
                  logs={activityLogs}
                  onPruneOldLogs={async () => {
                    const res = await pruneOldActivityLogsInDb(6);
                    if (res.error) {
                      showToast(`Could not prune logs: ${res.error}`, true);
                      return 0;
                    }
                    const cutoff = new Date();
                    cutoff.setMonth(cutoff.getMonth() - 6);
                    const cutoffMs = cutoff.getTime();
                    setActivityLogs((prev) =>
                      prev.filter((l) => {
                        const d = l.rawTimestamp ? new Date(l.rawTimestamp) : new Date(l.timestamp);
                        return Number.isNaN(d.getTime()) || d.getTime() >= cutoffMs;
                      })
                    );
                    showToast(`Pruned ${res.deletedCount} audit logs older than 6 months`);
                    return res.deletedCount;
                  }}
                />
              ) : (
                restricted('The audit trail is available to administrators only.')
              ))}

            {activeTab === 'settings' &&
              (isAdmin ? (
                <div className="space-y-6">
                  <PageHeader section="settings" title="Settings" description="Firm details, preferences, lists, message templates and backup." />
                  <PracticeConfigManager
                    configs={practiceConfigs}
                    onAddOption={handleAddConfigOption}
                    onRemoveOption={handleRemoveConfigOption}
                    preferences={preferences}
                    onSavePreferences={handleSavePreferences}
                    firmProfile={firmProfile}
                    onSaveFirmProfile={handleSaveFirmProfile}
                    whatsappTemplates={templates}
                    onSaveWhatsAppTemplates={handleSaveTemplates}
                    activeTheme={activeTheme}
                    onSelectTheme={setActiveTheme}
                    colourAccents={colourAccents}
                    onToggleColourAccents={setColourAccents}
                    clients={clients}
                    monthlyTasks={monthlyTasks}
                    itrFilings={itrFilings}
                    debtors={debtors}
                    billings={billings}
                    gstReturns={gstCompliance}
                    profiles={profiles}
                    tickets={tickets}
                    activityLogs={activityLogs}
                    masterData={masterData}
                    onImportMasterData={handleImportMasterData}
                    onImportDebtors={handleImportDebtors}
                    onBackupDownloaded={(format) => addActivityLog('Backup downloaded', `Full data backup (${format})`, undefined, 'Security')}
                    isConnected={!LOCAL_MODE}
                    onAfterRestore={async (summary) => {
                      addActivityLog('Backup restored', `Restored ${summary}`, undefined, 'Security');
                      await loadAll();
                    }}
                  />
                </div>
              ) : (
                restricted('Settings are available to administrators only.')
              ))}
          </div>
        </main>
      </div>

      <PwaInstallBanner />

      <CommandPalette
        isOpen={isCommandPaletteOpen}
        onClose={() => setIsCommandPaletteOpen(false)}
        clients={clients}
        currentUser={currentUser}
        canViewFees={canViewFees}
        theme={theme}
        onToggleTheme={toggleTheme}
        onNavigateTab={(tab) => {
          setActiveTab(tab);
          setIsCommandPaletteOpen(false);
        }}
        onSelectClient={handleSelectClient}
        onOpenNewTask={() => setIsNewTaskOpen(true)}
        onOpenNewTicket={() => setIsNewTicketOpen(true)}
      />

      <WhatsAppModal
        isOpen={isWhatsAppOpen}
        onClose={() => setIsWhatsAppOpen(false)}
        client={whatsAppClient}
        task={whatsAppTask}
        itrFiling={whatsAppITR}
        debtor={whatsAppDebtor}
        ticket={whatsAppTicket}
        gstItem={whatsAppGST}
        initialPhone={whatsAppInitialPhone}
        staffName={currentUser.name}
        customTemplates={templates}
        firmProfile={firmProfile}
        countryCode={preferences.whatsappCountryCode}
        clients={clients}
      />

      <ClientDetailDrawer
        isOpen={isDrawerOpen}
        onClose={() => setIsDrawerOpen(false)}
        client={selectedClient ? clientsForDisplay.find((c) => c.id === selectedClient.id) || selectedClient : null}
        task={selectedClient ? byPriorityFirst(monthlyTasks.filter((t) => t.clientId === selectedClient.id)) : null}
        itrFiling={selectedClient ? byPriorityFirst(combinedAnnualFilings.filter((i) => i.clientId === selectedClient.id || i.clientName === selectedClient.name)) : null}
        credentials={credentials}
        debtor={selectedClient && canViewFees ? findDebtorForClient(debtors, selectedClient) || null : null}
        staff={selectedClient ? staffList.find((s) => s.id === selectedClient.assignedStaffId) : null}
        tickets={tickets}
        staffList={staffList}
        billings={canViewFees ? billings : []}
        canEditFees={canEditFees}
        onRecordDebtorPayment={canEditFees ? handleRecordDebtorPayment : undefined}
        onReceiveInvoicePayment={canEditFees ? handleReceiveInvoicePayment : undefined}
        onViewInvoice={(billing) => {
          setInvoiceModalTarget(selectedClient);
          setInvoicePrefillBilling(billing);
          setIsInvoiceModalOpen(true);
        }}
        onOpenWhatsApp={(item, targetPhone, forceGroup) => {
          setIsDrawerOpen(false);
          if (forceGroup) {
            sendToGroup(`Hello ${selectedClient?.tradeName || selectedClient?.name || 'Client'},\n\nUpdate from Shameer & Associates.`);
            return;
          }
          if (item && 'itrForm' in item) {
            openWhatsApp({ itr: item, initialPhone: targetPhone });
          } else if (item && 'entityType' in item) {
            openWhatsApp({ client: item, initialPhone: targetPhone });
          } else {
            openWhatsApp({ task: item, initialPhone: targetPhone });
          }
        }}
        onGenerateInvoice={
          canEditFees
            ? (c) => {
                setIsDrawerOpen(false);
                setInvoiceModalTarget(c);
                setInvoicePrefillBilling(null);
                setIsInvoiceModalOpen(true);
              }
            : undefined
        }
        onEditClient={(client) => setEditingClient(client)}
      />

      <NewTaskModal
        dueDays={returnDueDays}
        isOpen={isNewTaskOpen}
        onClose={() => {
          setIsNewTaskOpen(false);
          setInitialTaskService(undefined);
          setIsCategoryLocked(false);
        }}
        clients={activeClients}
        staffList={staffList}
        initialCategory={initialTaskCategory}
        initialService={initialTaskService}
        lockCategory={isCategoryLocked}
        filingTypes={practiceConfigs.filing_types}
        onAddTask={handleAddTask}
        onAddClient={handleAddNewClient}
        entityTypes={practiceConfigs.entity_types}
      />

      {importWork && (
        <ImportClientsModal
          category={importWork.category}
          initialPeriod={importWork.period || importDefaultPeriod[importWork.category]}
          periods={
            importWork.period && !importPeriods[importWork.category].includes(importWork.period)
              ? [importWork.period, ...importPeriods[importWork.category]]
              : importPeriods[importWork.category]
          }
          initialService={importWork.service}
          clients={activeClients}
          debtors={canViewFees ? debtors : []}
          masterData={masterData}
          tasks={monthlyTasks}
          dueDays={returnDueDays}
          onImport={handleImportWork}
          onClose={() => setImportWork(null)}
        />
      )}

      <NewTicketModal
        isOpen={isNewTicketOpen}
        onClose={() => setIsNewTicketOpen(false)}
        clients={activeClients}
        staffList={staffList}
        onAddTicket={handleAddTicket}
        currentStaffId={currentUser.id}
      />

      <ChangePasswordModal isOpen={isChangePasswordOpen} onClose={() => setIsChangePasswordOpen(false)} email={currentUser.email} onChanged={() => showToast('Password changed')} />

      <InvoiceGeneratorModal
        isOpen={isInvoiceModalOpen}
        onClose={() => {
          setIsInvoiceModalOpen(false);
          setInvoiceModalTarget(null);
          setInvoicePrefillBilling(null);
        }}
        initialClient={invoiceModalTarget}
        prefillBilling={invoicePrefillBilling}
        clients={clients}
        debtors={debtors}
        staffList={staffList}
        entityTypes={practiceConfigs.entity_types}
        onAddClient={handleAddNewClient}
        preferences={invoicePreferences}
        firmProfile={firmProfile}
        onRecordBilling={canEditFees ? handleRecordBilling : undefined}
      />

      {editingClient && (
        <NewClientModal
          isOpen={!!editingClient}
          onClose={() => setEditingClient(null)}
          staffList={staffList}
          entityTypes={practiceConfigs.entity_types}
          clientToEdit={editingClient}
          initialDebtorBalance={findDebtorForClient(debtors, editingClient)?.currentBalance ?? 0}
          onUpdateClient={handleUpdateClient}
        />
      )}
    </div>
    </FeeAccess.Provider>
  );
}

function FullScreenMessage({ title, description, action }: { title: string; description?: string; action?: React.ReactNode }) {
  return (
    <div className="h-screen w-screen flex items-center justify-center bg-canvas px-6">
      <div className="text-center max-w-sm">
        <p className="text-md font-medium text-fg">{title}</p>
        {description && <p className="text-sm text-fg-subtle mt-1">{description}</p>}
        {action && <div className="mt-5">{action}</div>}
      </div>
    </div>
  );
}

export default App;

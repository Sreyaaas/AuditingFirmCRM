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
import { ErrorBoundary } from './components/ErrorBoundary';
import { sendToGroup } from './utils/whatsapp';
import { ensureWeeklyDbBackup, takeDbBackup } from './services/backupService';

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
  saveMoney,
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
  saveMasterDataChanges,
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
  applyBilling,
  applyPayment,
  autoAdvanceDebtorsToIST,
  normalizeEntityName,
  collectMonths,
  createDebtorFromClient,
  currentMonthKey,
  findClientForDebtor,
  findDebtorForBilling,
  findDebtorForClient,
  billingMatchesParty,
  invoiceBalanceDueOf,
  invoicePaidOf,
  invoiceTotalOf,
  monthLabel,
  startMonth,
  recalcDebtor,
  setDebtorBalance,
} from './utils/debtors';
import { billInvoice, correctBalance, payInvoice, rebillInvoice, settleInvoices, unbillInvoice } from './utils/money';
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
        const existingDebtor = findDebtorForClient(debRollover.updated, client, cl);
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
        saveMasterDataChanges(mdRollover.changed, md, true).catch(() => {});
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
    const saved = res.error ? undefined : res.saved || { ...debtor, id: res.id || debtor.id };
    if (saved) setDebtors((prev) => (prev.some((d) => d.id === saved.id) ? prev.map((d) => (d.id === saved.id ? saved : d)) : [...prev, saved]));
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
    // Adding the ARN of something filed last week keeps last week's date.
    const keepFiledDate = isDone(task.status) && isDone(newStatus);
    const filedDate = keepFiledDate ? task.filedDate : isDone(newStatus) ? localIsoDate() : undefined;
    setMonthlyTasks((prev) => prev.map((t) => (t.id === taskId ? { ...t, status: newStatus, arnNumber, filedDate, lastUpdated: new Date().toISOString() } : t)));
    const res = await updateTaskStatusInDb(taskId, newStatus, arnNumber, keepFiledDate);
    if (res.error) {
      // Not saved: put the old status back so the screen never shows something the database lacks.
      setMonthlyTasks((prev) => prev.map((t) => (t.id === taskId ? { ...t, status: task.status, arnNumber: task.arnNumber, filedDate: task.filedDate } : t)));
      return reportSave(res, 'Status change');
    }
    showToast(`${task.tradeName}: ${newStatus}`);
    addActivityLog(`Status set to ${newStatus}`, `${task.filingType} for ${task.period}${arnNumber && newStatus === 'Filed' ? ` · ARN ${arnNumber}` : ''}`, task.clientName, 'Filing');
  };

  const handleEditTask = async (updated: MonthlyTask) => {
    const before = monthlyTasks.find((t) => t.id === updated.id);
    if (!before) return;
    const next: MonthlyTask = {
      ...updated,
      daysRemaining: daysUntil(updated.dueDate),
      lastUpdated: new Date().toISOString(),
      filedDate: !isDone(updated.status) ? undefined : isDone(before.status) ? before.filedDate : localIsoDate(),
    };
    setMonthlyTasks((prev) => prev.map((t) => (t.id === next.id ? next : t)));
    const res = await updateTaskInDb(next, before);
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
      ...tasksBefore.map(async (t) => ({ id: t.id, error: (await updateTaskInDb({ ...t, priority }, t)).error })),
      ...itrBefore.map(async (i) => ({ id: i.id, error: (await updateItrFilingInDb({ ...i, priority }, i)).error })),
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
    const keepFiledDate = isDone(itr.status) && isDone(newStatus);
    const filedDate = keepFiledDate ? itr.filedDate : isDone(newStatus) ? localIsoDate() : undefined;
    setItrFilings((prev) => prev.map((i) => (i.id === id ? { ...i, status: newStatus, acknowledgmentNo, filedDate, lastActivity: new Date().toISOString() } : i)));
    const res = await updateItrFilingStatusInDb(id, newStatus, acknowledgmentNo, keepFiledDate);
    if (!res.success) {
      setItrFilings((prev) => prev.map((i) => (i.id === id ? itr : i)));
      return reportSave({ error: res.error || 'unknown error' }, 'ITR status');
    }
    showToast(`${itr.clientName}: ${newStatus}`);
    addActivityLog('ITR status updated', `${itr.itrForm} ${itr.assessmentYear} set to ${newStatus}`, itr.clientName, 'Filing');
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
    const res = await updateItrFilingInDb(updated, before);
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
    const res = await markGstFiledInDb(id, arn);
    if (res.error) {
      setGstCompliance((prev) => prev.map((i) => (i.id === id ? item : i)));
      return reportSave(res, 'Filing');
    }
    showToast(`${item.returnType} filed for ${item.clientName}`);
    addActivityLog('Return filed', `${item.returnType} for ${item.filingMonth} · ARN ${arn}`, item.clientName, 'Filing');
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

    showToast(`${persistedClient.tradeName} added`);
    addActivityLog('Client added', `${persistedClient.name} (${persistedClient.clientCode})`, persistedClient.name, 'Client');

    // Fee accounts can only be written by people who may edit fees; the rest are added when one of them signs in.
    if (!canEditFees) return persistedClient;

    const existingDebtor = findDebtorForClient(debtors, persistedClient, clients);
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
      const dRes = await saveDebtorToDb(nextDebtor, existingDebtor);
      reportSave(dRes, 'Balance');
    } else if (persistedClient.status !== 'Archived' || initialOutstanding > 0) {
      const excluded = readExcludedDebtorClients();
      excluded.delete(persistedClient.id);
      excluded.delete(newClient.id);
      writeExcludedDebtorClients(excluded);

      const nextSNo = debtors.reduce((max, d) => Math.max(max, d.sNo || 0), 0) + 1;
      const newDebtor = createDebtorFromClient(persistedClient, nextSNo, staffList, targetMonth, initialOutstanding);
      const dRes = await saveDebtorToDb(newDebtor);
      reportSave(dRes, 'Balance');
    }

    return persistedClient;
  };

  const handleUpdateClient = async (updatedClient: Client, nextOutstanding?: number) => {
    setClients((prev) => prev.map((c) => (c.id === updatedClient.id ? updatedClient : c)));
    setSelectedClient((prev) => (prev && prev.id === updatedClient.id ? updatedClient : prev));
    const previous = clients.find((c) => c.id === updatedClient.id);
    const res = await saveClientToDb(updatedClient, { before: previous });
    if (!res.success || res.error) {
      if (previous) {
        setClients((prev) => prev.map((c) => (c.id === previous.id ? previous : c)));
        setSelectedClient((prev) => (prev && prev.id === previous.id ? previous : prev));
      }
      showToast(`Client updates not saved: ${res.error}`, true);
      return;
    }
    showToast(`${updatedClient.tradeName} updated`);
    addActivityLog('Client updated', `${updatedClient.name} (${updatedClient.clientCode}) details updated`, updatedClient.name, 'Client');
    if (updatedClient.gstPassword || updatedClient.itPassword || updatedClient.tracesPassword) refreshCredentials();

    if (!canEditFees) return;

    const matchedDebtor = findDebtorForClient(debtors, updatedClient, clients);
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
      const dRes = await saveDebtorToDb(syncedDebtor, matchedDebtor);
      reportSave(dRes, 'Balance');
    } else if (nextOutstanding !== undefined && nextOutstanding > 0) {
      const nextSNo = debtors.reduce((max, d) => Math.max(max, d.sNo || 0), 0) + 1;
      const newDebtor = createDebtorFromClient(updatedClient, nextSNo, staffList, targetMonth, nextOutstanding);
      const dRes = await saveDebtorToDb(newDebtor);
      reportSave(dRes, 'Balance');
    }
  };

  // DSC passwords are shown in the DSC Tracker only.
  const portalLogins = useMemo(() => credentials.filter((c) => c.category !== 'dsc'), [credentials]);

  const refreshCredentials = async () => {
    const res = await fetchCredentials();
    if (res.error) return showToast(`Passwords could not be loaded: ${res.error}`, true);
    setCredentials(res.items);
    setVaultReady(res.ready);
  };

  const handleAddTask = async (newTask: MonthlyTask) => {
    setMonthlyTasks((prev) => [newTask, ...prev]);
    const res = await saveTaskToDb(newTask);
    if (!res.success || res.error) {
      setMonthlyTasks((prev) => prev.filter((t) => t.id !== newTask.id));
      showToast(`Task was not saved: ${res.error}`, true);
      return;
    }
    if (res.id && res.id !== newTask.id) {
      setMonthlyTasks((prev) => prev.map((t) => (t.id === newTask.id ? { ...t, id: res.id! } : t)));
    }
    showToast(`Task added for ${newTask.tradeName}`);
    addActivityLog('Task added', `${newTask.filingType} for ${newTask.period}`, newTask.clientName, 'Task');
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
      const existing = findDebtorForClient(accounts, client, clients);
      if (existing) {
        let next: DebtorRecord = { ...existing, clientId: client.id };
        if (outstanding > 0 && next.currentBalance !== outstanding) next = setDebtorBalance(next, outstanding, targetMonth);
        const dRes = await saveDebtorToDb(next, existing);
        if (dRes.error) failed.push(`Balance of ${client.tradeName}: ${dRes.error}`);
        else {
          accounts[accounts.indexOf(existing)] = dRes.saved || next;
        }
      } else {
        nextSNo += 1;
        const created = createDebtorFromClient(client, nextSNo, staffList, targetMonth, outstanding);
        const dRes = await saveDebtorToDb(created);
        if (dRes.error) failed.push(`Balance of ${client.tradeName}: ${dRes.error}`);
        else {
          accounts.push(dRes.saved || { ...created, id: dRes.id || created.id });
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
    const res = await updateClientInDb(id, { status });
    if (res.error) {
      setClients((prev) => prev.map((c) => (c.id === id ? { ...c, status: client.status } : c)));
      return reportSave(res, 'Change');
    }
    showToast(archived ? `${client.tradeName} archived` : `${client.tradeName} restored`);
    addActivityLog(archived ? 'Client archived' : 'Client restored', client.name, client.name, 'Client');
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
    const matchedClient = d ? findClientForDebtor(clients, d, debtors) : undefined;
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
    const res = await saveTicketToDb(newTicket);
    if (!res.success) {
      setTickets((prev) => prev.filter((t) => t.id !== newTicket.id));
      reportSave({ error: res.error || 'unknown error' }, 'Call');
      return;
    }
    setTickets((prev) => prev.map((t) => (t.id === newTicket.id ? { ...t, id: res.id || t.id, ticketNo: res.ticketNo || t.ticketNo } : t)));
    showToast(`Call ${res.ticketNo || newTicket.ticketNo} logged`);
    addActivityLog('Call logged', `${res.ticketNo || newTicket.ticketNo}: ${newTicket.subject}`, newTicket.clientName, 'Client');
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
        t.id === ticketId ? { ...t, status: newStatus, resolvedAt: newStatus === 'Resolved' ? 'Just now' : undefined, resolutionNotes: notes || t.resolutionNotes } : t
      )
    );
    const res = await updateTicketInDb(ticketId, { status: newStatus, resolvedAt: newStatus === 'Resolved' ? new Date().toISOString() : undefined, resolutionNotes: notes });
    if (!res.success && ticket) {
      setTickets((prev) => prev.map((t) => (t.id === ticketId ? ticket : t)));
      return reportSave({ error: res.error || 'unknown error' }, 'Call update');
    }
    showToast(`${ticket?.ticketNo ?? 'Call'}: ${newStatus}`);
    addActivityLog(`Call ${newStatus.toLowerCase()}`, `${ticket?.ticketNo ?? ''}${notes ? ` · ${notes}` : ''}`, ticket?.clientName, 'Client');
  };

  /** Excel import into Master Data. Passwords in the file go to the Password Manager, not to the list. */
  const handleImportMasterData = async (recs: MasterDataRecord[]): Promise<boolean> => {
    const res = await saveMasterDataChanges(recs, masterData);
    if (res.error) {
      showToast(`The import did not finish: ${res.error} It is safe to import the same file again.`, true);
      if (!LOCAL_MODE) fetchMasterDataFromDb().then(setMasterData).catch(() => {});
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
      .filter((c) => !findDebtorForClient(debtors, c, clients))
      .map((c) => createDebtorFromClient(c, nextSNo++, staffList, targetMonth, 0));

    if (missing.length === 0) {
      showToast('All active clients are already in Debtors');
      return;
    }

    const res = await syncMissingDebtorsToDb(missing);
    if (res.error) {
      showToast(`Could not sync all clients: ${res.error}`, true);
      return;
    }
    if (res.debtors) setDebtors(res.debtors);
    showToast(`Synced ${missing.length} ${missing.length === 1 ? 'client' : 'clients'} into Debtors`);
    addActivityLog('Clients synced to debtors', `Added ${missing.length} active client account(s) to Debtors`, undefined, 'Payment');
  };

  /** Shows what was saved. Nothing about money is shown before the database has accepted it. */
  const showMoney = (saved: { accounts: DebtorRecord[]; invoices: OfficeBillingEntry[] }, removedIds: string[] = []) => {
    setDebtors((prev) => {
      const byId = new Map(saved.accounts.map((a) => [a.id, a]));
      const next = prev.map((d) => byId.get(d.id) || d);
      return [...next, ...saved.accounts.filter((a) => !prev.some((d) => d.id === a.id))];
    });
    setBillings((prev) => {
      const byId = new Map(saved.invoices.map((b) => [b.id, b]));
      const next = prev.filter((b) => !removedIds.includes(b.id || '')).map((b) => byId.get(b.id) || b);
      return [...saved.invoices.filter((b) => !prev.some((x) => x.id === b.id)), ...next];
    });
  };

  /** After a refused save: show what the database holds now, so the next try starts from it. */
  const reloadMoney = async () => {
    if (LOCAL_MODE) return;
    try {
      const [d, b] = await Promise.all([fetchDebtorsFromDb(), fetchBillingsFromDb()]);
      setDebtors(d);
      setBillings(b);
    } catch {
      /* the figures on screen stay as they were */
    }
  };

  const openRegisterMonth = () => collectMonths(debtors).pop() || currentMonthKey();

  /** The client's account, or a new empty one to be added with this save. */
  const accountFor = (ref: { debtorId?: string; clientId?: string; clientName: string }, month = openRegisterMonth()): DebtorRecord => {
    const found = findDebtorForBilling(debtors, clients, ref);
    if (found) return found;
    const name = normalizeEntityName(ref.clientName);
    const client = clients.find((c) => (ref.clientId && c.id === ref.clientId) || normalizeEntityName(c.tradeName) === name || normalizeEntityName(c.name) === name);
    const sNo = debtors.reduce((max, d) => Math.max(max, d.sNo || 0), 0) + 1;
    // Earlier unpaid invoices of this client are part of what the client owes.
    const unpaid = billings
      .filter((b) => !isDraftInvoice(b) && (billingMatchesParty(b, { debtor: null, client: client || null }) || normalizeEntityName(b.clientName) === name))
      .reduce((sum, b) => Math.round((sum + invoiceBalanceDueOf(b)) * 100) / 100, 0);
    return client
      ? createDebtorFromClient(client, sNo, staffList, month, unpaid)
      : recalcDebtor({
          sNo,
          id: `deb-${Date.now()}`,
          clientId: undefined,
          clientName: ref.clientName.trim(),
          phone: '',
          entityType: '',
          assignedStaff: '',
          months: [{ month, opening: unpaid, received: 0, billed: 0 }],
          currentBalance: unpaid,
          status: 'Pending',
          agingBucket: '0-30 Days',
        });
  };

  const handleRecordDebtorPayment = async (debtorId: string, amount: number, mode?: string, reference?: string, bankAccount?: string) => {
    const record = debtors.find((d) => d.id === debtorId);
    if (!record || !(amount > 0)) return;
    // Booked in the register's open month (the month the Debtors screen shows), not this account's
    // own last month, which can lag behind after a new month is started.
    const month = openRegisterMonth();
    const pay = { mode, bankAccount, reference };
    const invoices = settleInvoices(billings, { debtor: record, client: findClientForDebtor(clients, record, debtors), clientName: record.clientName }, amount, pay, localIsoDate());
    const res = await saveMoney([record], ([fresh]) => ({ accounts: [applyPayment(fresh, amount, month)], invoices }));
    if (res.error) {
      await reloadMoney();
      reportSave(res, 'Payment');
      throw new Error(res.error); // keeps the payment window open: it was not saved
    }
    showMoney(res);
    showToast(`₹${amount.toLocaleString('en-IN')} received from ${record.clientName}${bankAccount ? ` into ${bankAccount}` : ''}`);
    addActivityLog(
      'Payment received',
      `₹${amount.toLocaleString('en-IN')} via ${mode || 'Payment'}${bankAccount ? ` into ${bankAccount}` : ''}${reference ? ` (Ref: ${reference})` : ''} · balance now ₹${res.accounts[0].currentBalance.toLocaleString('en-IN')}`,
      record.clientName,
      'Payment'
    );
  };

  const handleReceiveInvoicePayment = async (invoice: OfficeBillingEntry, amount: number, mode?: string, reference?: string, bankAccount?: string) => {
    if (!(amount > 0)) return;
    const today = localIsoDate();
    const month = openRegisterMonth();
    const pay = { mode, bankAccount, reference };
    const account = accountFor({ debtorId: invoice.debtorId, clientId: invoice.clientId, clientName: invoice.clientName });
    const own = payInvoice(invoice, amount, pay, today);
    // Money beyond this invoice settles the client's other unpaid invoices.
    const others = settleInvoices(
      billings,
      { debtor: account, client: findClientForDebtor(clients, account, debtors), clientName: invoice.clientName },
      own.left,
      pay,
      today,
      [invoice.id]
    );
    const res = await saveMoney([account], ([fresh]) => {
      if (!isDraftInvoice(invoice)) return { accounts: [applyPayment(fresh, amount, month)], invoices: [{ ...own.change, account: 0 }, ...others] };
      // A draft was never on the client's balance: it is billed now, with the payment.
      const billed = billInvoice(fresh, invoice);
      return {
        accounts: [applyPayment(billed.account, amount, month)],
        invoices: [{ before: invoice, after: { ...own.change.after, advanceBooked: billed.advanceBooked }, account: 0 }, ...others],
      };
    });
    if (res.error) {
      await reloadMoney();
      reportSave(res, 'Payment');
      throw new Error(res.error); // keeps the payment window open: it was not saved
    }
    showMoney(res);
    showToast(`₹${amount.toLocaleString('en-IN')} received against ${invoice.invoiceNumber || invoice.clientName}`);
    addActivityLog(
      'Payment received',
      `${invoice.invoiceNumber || 'Invoice'} · ₹${amount.toLocaleString('en-IN')} via ${mode || 'Payment'}${bankAccount ? ` into ${bankAccount}` : ''}${reference ? ` (Ref: ${reference})` : ''} · balance now ₹${res.accounts[0].currentBalance.toLocaleString('en-IN')}`,
      invoice.clientName,
      'Payment'
    );
  };

  const handleBulkGenerateInvoices = async (
    items: Array<{ clientId?: string; clientName: string; filingType?: string; period?: string; estimatedFee?: number }>
  ) => {
    // Work that already has an invoice is left out, so pressing the button twice bills nobody twice.
    const describe = (i: (typeof items)[number]) => `Professional fees for ${i.filingType || 'Compliance'}${i.period ? ` (${i.period})` : ''}`;
    const todo = items.filter(
      (i) =>
        !billings.some(
          (b) =>
            (b.clientId && i.clientId ? b.clientId === i.clientId : normalizeEntityName(b.clientName) === normalizeEntityName(i.clientName)) &&
            [b.natureOfService, ...(b.lineItems || []).map((l) => l.description)].includes(describe(i))
        )
    );
    const skipped = items.length - todo.length;
    if (todo.length === 0) {
      if (items.length > 0) showToast('Invoices for this work were already made', true);
      return;
    }
    const today = localIsoDate();
    const periodKey = today.slice(0, 7) || currentMonthKey();
    let nextNum = nextFreeInvoiceNumber;
    const prefix = preferences.invoicePrefix || 'SA/';
    const created: OfficeBillingEntry[] = [];

    const baseSerial = billings.reduce((max, b) => Math.max(max, b.serialNo || 0), 0);
    for (const item of todo) {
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
      const desc = describe(item);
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

    const res = await saveMoney([], () => ({ accounts: [], invoices: created.map((after) => ({ after })) }));
    if (res.error) {
      await reloadMoney();
      return showToast(
        `No draft invoice was made: ${res.error === INVOICE_NUMBER_TAKEN ? 'someone else used the next invoice number at the same moment. Please try again' : res.error}`,
        true
      );
    }
    showMoney(res);
    advanceInvoiceCounter(nextNum);
    showToast(`${created.length} draft ${created.length === 1 ? 'invoice' : 'invoices'} added to Invoices${skipped ? `. ${skipped} already had one` : ''}`);
    addActivityLog('Draft invoices made', `${created.map((b) => b.invoiceNumber).join(', ')}`, undefined, 'Payment');
  };

  const handleRecordBilling = async (billingData: {
    id?: string;
    /** The invoice as the dialog opened it. If somebody has changed it since, the save is refused. */
    original?: OfficeBillingEntry;
    /** Difference the user typed into the previous outstanding: the client's balance is corrected by it. */
    balanceCorrection?: number;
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
    const money = (n: unknown) => Math.round((Number(n) || 0) * 100) / 100;
    const fees = money(billingData.amount);
    const expenses = money(billingData.oopExpenses);
    const totalAmount = money(fees + expenses);
    const prefix = preferences.invoicePrefix || 'SA/';
    const freeNumber = `${prefix}${String(nextFreeInvoiceNumber).padStart(4, '0')}`;
    const date = billingData.date || localIsoDate();
    const period = date.slice(0, 7) || currentMonthKey();

    // An existing invoice is only ever changed by its id, never because the number is the same.
    const existing = billingData.id ? billingData.original || billings.find((b) => b.id === billingData.id) : undefined;
    if (billingData.id && !billings.some((b) => b.id === billingData.id)) throw new Error('This invoice was deleted by someone else. Close the window and check Invoices.');
    const invoiceNumber = billingData.invoiceNumber || existing?.invoiceNumber || freeNumber;
    const numberFailure = (next: string) => {
      const failure = new Error(`Invoice ${invoiceNumber} is already used. ${next} is free and has been filled in; please save again.`) as Error & { nextNumber?: string };
      failure.nextNumber = next;
      return failure;
    };
    if (billings.some((b) => b.id !== existing?.id && b.invoiceNumber === invoiceNumber)) throw numberFailure(existing?.invoiceNumber || freeNumber);

    const advance = money(billingData.advanceReceived ?? existing?.advanceReceived);
    const carried = Math.max(0, money(billingData.previousOutstandingOverride ?? existing?.previousOutstanding));
    const dueBeforeSpot = Math.max(0, money(totalAmount - advance));
    const paidBefore = existing ? invoicePaidOf(existing) : 0;
    const spot = billingData.spotPayment;
    // Money taken on the spot can cover the carried outstanding too. All of it goes to the client's
    // balance; the invoice itself records only the part that settles its own amount.
    const spotTotal = spot ? Math.max(0, Math.min(money(dueBeforeSpot + carried), money(spot.amount))) : 0;
    const paid = billingData.clearPayment ? 0 : spot ? Math.min(dueBeforeSpot, spotTotal) : Math.min(paidBefore, dueBeforeSpot);
    // Saving a paid invoice again must not count the same payment twice.
    const beyondInvoice = spot && !(existing && paidBefore > 0 && invoiceBalanceDueOf(existing) === 0 && spot.type === 'full') ? Math.max(0, money(spotTotal - Math.max(paid, paidBefore))) : 0;
    // When the invoice becomes smaller than what was already paid, the rest stays as the client's credit.
    const overpaid = paid < paidBefore && paid === dueBeforeSpot;
    const paidChange = billingData.clearPayment ? -paidBefore : spot && !overpaid ? money(paid - paidBefore + beyondInvoice) : 0;
    const leftToPay = Math.max(0, money(dueBeforeSpot - paid));

    const client = clients.find((c) => billingData.clientId && c.id === billingData.clientId) || findClientByName(clients, billingData.clientName);
    const account = accountFor({ debtorId: billingData.debtorId, clientId: billingData.clientId || client?.id, clientName: billingData.clientName }, period);
    const correction = existing ? 0 : money(billingData.balanceCorrection);

    const entry: OfficeBillingEntry = {
      ...(existing || {
        id: `bill-${Date.now()}`,
        serialNo: billings.reduce((max, b) => Math.max(max, b.serialNo || 0), 0) + 1,
        user: currentUser?.name || '',
      }),
      date,
      period,
      invoiceNumber,
      clientId: billingData.clientId || client?.id || existing?.clientId,
      debtorId: account.id,
      clientName: billingData.clientName,
      natureOfService: billingData.description,
      professionalIncome: fees,
      oopExpenses: expenses,
      advanceReceived: advance,
      previousOutstanding: carried,
      receivedAmount: paid,
      billingStatus: leftToPay === 0 && (paid > 0 || (totalAmount > 0 && advance >= totalAmount)) ? 'Received' : paid > 0 ? 'Partially Paid' : 'Billed',
      paymentMode: billingData.clearPayment ? undefined : spot?.mode || existing?.paymentMode,
      bankAccount: billingData.clearPayment ? undefined : spot ? spot.bankAccount : existing?.bankAccount,
      paymentRef: billingData.clearPayment ? undefined : spot ? spot.reference : existing?.paymentRef,
      paidDate: paid === 0 ? undefined : paid === paidBefore ? existing?.paidDate : date,
      lineItems: billingData.lineItems || existing?.lineItems,
    };

    // An invoice moved to another client leaves the first client's account completely.
    const onAccount = existing && !isDraftInvoice(existing) ? existing : undefined;
    const oldAccount = onAccount ? findDebtorForBilling(debtors, clients, { debtorId: onAccount.debtorId, clientId: onAccount.clientId, clientName: onAccount.clientName }) : undefined;
    const moved = oldAccount && oldAccount.id !== account.id ? oldAccount : undefined;

    const others = beyondInvoice > 0
      ? settleInvoices(
          billings,
          { debtor: account, client: findClientForDebtor(clients, account, debtors), clientName: billingData.clientName },
          beyondInvoice,
          { mode: spot?.mode, bankAccount: spot?.bankAccount, reference: spot?.reference },
          date,
          [entry.id]
        )
      : [];

    const res = await saveMoney(moved ? [account, moved] : [account], ([fresh, freshOld]) => {
      const start = correctBalance(fresh, correction, period);
      const done =
        onAccount && !moved
          ? rebillInvoice(start, onAccount, entry, paidChange)
          : billInvoice(start, entry, money(paid + beyondInvoice));
      return {
        accounts: moved ? [done.account, unbillInvoice(freshOld, onAccount!)] : [done.account],
        invoices: [{ before: existing, after: { ...entry, advanceBooked: done.advanceBooked }, account: 0 }, ...others],
      };
    });
    if (res.error) {
      await reloadMoney();
      if (res.error === INVOICE_NUMBER_TAKEN) throw numberFailure(res.nextNumber || freeNumber);
      throw new Error(`Invoice was not saved: ${res.error}`);
    }
    showMoney(res);

    const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`;
    if (!existing) {
      // Keep the counter one past the number just used.
      const usedNum = invoiceNumber.startsWith(prefix) ? Number(/(\d+)$/.exec(invoiceNumber)?.[1] || 0) : 0;
      if (usedNum >= nextFreeInvoiceNumber) advanceInvoiceCounter(usedNum + 1);
    }
    const spotText = !existing && spotTotal > 0 ? ` · ${rupees(spotTotal)} paid on spot` : '';
    showToast(existing ? `Invoice ${invoiceNumber} updated` : `Invoice ${invoiceNumber} · ${rupees(totalAmount)} billed to ${billingData.clientName}${spotText}`);
    const notes = [
      correction ? `previous outstanding corrected from ${rupees(money(carried - correction))} to ${rupees(carried)}` : '',
      moved ? `moved from ${moved.clientName}` : '',
      existing && invoiceTotalOf(existing) !== totalAmount ? `was ${rupees(invoiceTotalOf(existing))}` : '',
    ].filter(Boolean);
    addActivityLog(
      existing ? 'Invoice changed' : spotTotal > 0 ? 'Fee billed & spot payment' : 'Fee billed',
      `${invoiceNumber} · ${rupees(totalAmount)} for ${billingData.description}${spotText}${notes.length ? ` · ${notes.join(' · ')}` : ''}`,
      billingData.clientName,
      'Payment'
    );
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

  /** Deletes invoices and takes them, with the payments recorded on them, off the clients' balances. */
  const deleteInvoices = async (targets: OfficeBillingEntry[]): Promise<{ error?: string }> => {
    const accounts: DebtorRecord[] = [];
    const owned = targets.map((b) => {
      const account = isDraftInvoice(b) ? undefined : findDebtorForBilling(debtors, clients, { debtorId: b.debtorId, clientId: b.clientId, clientName: b.clientName });
      if (account && !accounts.includes(account)) accounts.push(account);
      return { invoice: b, at: account ? accounts.indexOf(account) : -1 };
    });
    const res = await saveMoney(accounts, (fresh) => ({
      accounts: fresh.map((a, i) => owned.filter((o) => o.at === i).reduce((acc, o) => unbillInvoice(acc, o.invoice), a)),
      deletes: targets,
    }));
    if (res.error) await reloadMoney();
    else showMoney(res, targets.map((b) => b.id || ''));
    return res;
  };

  const handleDeleteBilling = async (idOrInvoiceNo: string) => {
    const target = billings.find((b) => b.id === idOrInvoiceNo || (b.invoiceNumber && b.invoiceNumber === idOrInvoiceNo));
    if (!isAdmin || !target) return;
    const res = await deleteInvoices([target]);
    if (res.error) return showToast(`Invoice was not deleted: ${res.error}`, true);
    showToast('Invoice deleted');
    addActivityLog('Invoice deleted', `Invoice ${target.invoiceNumber || ''} · ₹${invoiceTotalOf(target).toLocaleString('en-IN')} removed`, target.clientName, 'Payment');
  };

  const handleBulkDeleteBillings = async (keys: string[]) => {
    const wanted = new Set(keys);
    const targets = billings.filter((b) => (b.id && wanted.has(b.id)) || (b.invoiceNumber && wanted.has(b.invoiceNumber)));
    if (!isAdmin || targets.length === 0) return;
    const res = await deleteInvoices(targets);
    if (res.error) return showToast(`No invoice was deleted: ${res.error}`, true);
    showToast(`Deleted ${targets.length} ${targets.length === 1 ? 'invoice' : 'invoices'}`);
    addActivityLog('Invoices bulk deleted', `Removed ${targets.map((b) => b.invoiceNumber).filter(Boolean).join(', ')}`, undefined, 'Payment');
  };

  const handleAddDebtorAccount = async (newDebtor: DebtorRecord) => {
    if (debtors.some((d) => normalizeEntityName(d.clientName) === normalizeEntityName(newDebtor.clientName))) {
      return showToast(`${newDebtor.clientName} is already in Debtors`, true);
    }
    const res = await saveDebtorToDb(newDebtor);
    if (res.error) return showToast(`Debtor was not saved: ${res.error}`, true);
    const saved = res.saved || { ...newDebtor, id: res.id || newDebtor.id };
    setDebtors((prev) => [saved, ...prev.filter((d) => d.id !== saved.id)]);
    showToast(`${newDebtor.clientName} added to debtors`);
    addActivityLog('Debtor added', `${newDebtor.clientName} (opening balance ₹${newDebtor.currentBalance.toLocaleString('en-IN')})`, newDebtor.clientName, 'Payment');
  };

  const handleStartDebtorMonth = async (key: string): Promise<{ error?: string }> => {
    if (!isAdmin) return { error: 'Only administrators can start a new month.' };
    // Each account is opened on its newest copy, so a payment recorded meanwhile is kept.
    const rolled = startMonth(debtors, key);
    const changed = rolled.filter((d, i) => d !== debtors[i]);
    for (let i = 0; i < changed.length; i += 10) {
      const part = await Promise.all(changed.slice(i, i + 10).map((d) => saveDebtorToDb(d, debtors.find((x) => x.id === d.id))));
      const failed = part.find((r) => r.error);
      if (failed) return { error: `${failed.error} Start the month again to finish the remaining accounts.` };
    }
    if (LOCAL_MODE) setDebtors(rolled);
    else setDebtors(await fetchDebtorsFromDb());
    showToast(`${monthLabel(key)} started for ${rolled.length} accounts`);
    addActivityLog('Debtor month started', `${monthLabel(key)} opened for ${rolled.length} accounts, balances carried forward`, undefined, 'Payment');
    return {};
  };

  const handleImportDebtors = async (result: DebtorWorkbookResult): Promise<{ error?: string }> => {
    if (!LOCAL_MODE) {
      // Kept in Settings → Backups, in case the wrong file was chosen.
      const copy = await takeDbBackup('manual', 'Before Excel import');
      if (copy.error) return { error: `A backup could not be made first, so nothing was imported: ${copy.error}` };
    }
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
        // At the top, and never in the way of a click: at the bottom it covered the Save button of open windows.
        <div className="fixed inset-x-4 top-4 z-[60] flex justify-center pointer-events-none">
        <div
          role="status"
          className="max-w-md bg-ink text-ink-fg pl-3 pr-4 py-2.5 rounded-lg shadow-dialog flex items-center gap-2.5 text-sm font-medium animate-toast-in"
        >
          {toast.error ? <AlertCircle className="w-4 h-4 text-danger shrink-0" strokeWidth={2} /> : <Check className="w-4 h-4 text-success shrink-0" strokeWidth={2} />}
          <span>{toast.message}</span>
        </div>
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

            <ErrorBoundary resetKey={activeTab}>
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
                credentials={portalLogins}
                onSaveRecord={async (rec) => {
                  const before = masterData.find((x) => x.id === rec.id);
                  setMasterData((prev) => (before ? prev.map((x) => (x.id === rec.id ? { ...rec, password: '' } : x)) : [...prev, { ...rec, password: '' }]));
                  const res = await saveMasterDataRecordToDb(rec, before);
                  if (res.error) {
                    setMasterData((prev) => (before ? prev.map((x) => (x.id === rec.id ? before : x)) : prev.filter((x) => x.id !== rec.id)));
                    reportSave(res, 'Master Data');
                    return;
                  }
                  if (res.saved) setMasterData((prev) => prev.map((x) => (x.id === rec.id ? res.saved! : x)));
                  if (rec.password) refreshCredentials();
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
                  const res = await saveMasterDataChanges(nextAll.filter((r, i) => r !== masterData[i]), masterData, true);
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
                credentials={portalLogins}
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
                credentials={credentials}
                clients={activeClients}
                staffList={staffList}
                ready={vaultReady}
                isAdmin={isAdmin}
                onChanged={async () => {
                  const res = await fetchDscRecords();
                  if (res.error) return showToast(`DSC list could not be loaded: ${res.error}`, true);
                  setDscRecords(res.items);
                  await refreshCredentials();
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
                      // Quietly, so the result of the restore stays on the screen.
                      if (!(await loadAll(true))) await loadAll();
                    }}
                  />
                </div>
              ) : (
                restricted('Settings are available to administrators only.')
              ))}
            </ErrorBoundary>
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
        credentials={portalLogins}
        debtor={selectedClient && canViewFees ? findDebtorForClient(debtors, selectedClient, clients) || null : null}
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
        canUseFolder={isAdmin}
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
          initialDebtorBalance={findDebtorForClient(debtors, editingClient, clients)?.currentBalance ?? 0}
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

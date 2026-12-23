import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  FileText,
  Download,
  MessageSquare,
  Plus,
  Trash2,
  Building2,
  Calendar,
  CheckCircle2,
  Copy,
  ChevronDown,
  ExternalLink,
  FolderDown,
  Check,
  Users,
  UserPlus,
} from 'lucide-react';
// @ts-ignore
import html2pdf from 'html2pdf.js';
import { allowInvoiceFolder, chooseInvoiceFolder, folderSavingSupported, forgetInvoiceFolder, getInvoiceFolder, writeToFolder } from '../utils/invoiceFolder';
import { Client, DebtorRecord, OfficeBillingEntry, StaffMember } from '../types/crm';
import { NewClientModal } from './NewClientModal';
import { AppPreferences, DEFAULT_INVOICE_EXPENSE_TEMPLATES, DEFAULT_INVOICE_SERVICE_TEMPLATES,
  startingServiceLine,
  FirmProfileSettings,
} from '../services/firmConfigService';
import { numberToWordsINR } from '../utils/numberToWords';
import { sendToIndividual, sendToGroup, cleanWhatsAppPhone, dispatchAppToast, getClientPhoneOptions, PhoneRecipientOption } from '../utils/whatsapp';
import { Button, IconButton, Input, Modal, Segmented, Select, formatINR, cn } from './ui';
import { SelectRecipientModal } from './SelectRecipientModal';
import { findDebtorForBilling, findDebtorForClient, invoicePaidOf } from '../utils/debtors';
import { localIsoDate } from '../utils/date';

const parseDecimalText = (raw: string): number => {
  const cleaned = raw.replace(/,/g, '').replace(/[^0-9.]/g, '');
  if (cleaned === '' || cleaned === '.') return 0;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
};

/** Controlled decimal input that preserves trailing `.` and `.0` while typing (prevents 1000.50 → 100050). */
const DecimalInput: React.FC<{
  value: number;
  onValueChange: (next: number) => void;
  placeholder?: string;
  className?: string;
  plain?: boolean;
}> = ({ value, onValueChange, placeholder = '0', className, plain = false }) => {
  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState<string>(value ? String(value) : '');

  useEffect(() => {
    if (!focused) setDraft(value ? String(value) : '');
  }, [value, focused]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value.replace(/,/g, '');
    if (!/^\d*(\.\d*)?$/.test(raw)) return;
    setDraft(raw);
    onValueChange(parseDecimalText(raw));
  };

  if (plain) {
    return (
      <input
        type="text"
        inputMode="decimal"
        placeholder={placeholder}
        value={focused ? draft : value ? String(value) : ''}
        onFocus={() => {
          setFocused(true);
          setDraft(value ? String(value) : '');
        }}
        onBlur={() => setFocused(false)}
        onChange={handleChange}
        className={className}
      />
    );
  }

  return (
    <Input
      type="text"
      inputMode="decimal"
      placeholder={placeholder}
      value={focused ? draft : value ? String(value) : ''}
      onFocus={() => {
        setFocused(true);
        setDraft(value ? String(value) : '');
      }}
      onBlur={() => setFocused(false)}
      onChange={handleChange}
      className={className}
    />
  );
};

export interface InvoiceLineItem {
  id: string;
  description: string;
  amount: number;
  sacCode?: string;
  month?: string;
  itemType?: 'service' | 'expense';
}

export interface InvoiceGeneratorModalProps {
  /** Saving PDFs in a folder on this computer: administrators only. */
  canUseFolder?: boolean;
  isOpen: boolean;
  onClose: () => void;
  initialClient?: Client | DebtorRecord | null;
  prefillBilling?: OfficeBillingEntry | null;
  clients?: Client[];
  debtors?: DebtorRecord[];
  staffList?: StaffMember[];
  entityTypes?: string[];
  onAddClient?: (newClient: Client, initialOutstanding?: number) => Promise<Client | void> | Client | void;
  preferences?: AppPreferences;
  firmProfile?: FirmProfileSettings;
  onRecordBilling?: (billingData: {
    id?: string;
    debtorId?: string;
    clientId?: string;
    clientName: string;
    amount: number;
    oopExpenses: number;
    advanceReceived?: number;
    original?: OfficeBillingEntry;
    balanceCorrection?: number;
    previousOutstandingOverride?: number;
    description: string;
    lineItems?: InvoiceLineItem[];
    invoiceNumber: string;
    date: string;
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
  }) => void | Promise<void>;
}

const DEFAULT_OFFICE_FIRM = {
  name: 'SHAMEER & ASSOCIATES',
  subTitle: 'Accountants and Practitioners',
  registration: 'Income Tax & GST Practitioners · Kerala State Reg.',
  address: '4th Floor, Adam Bazaar, Thrissur - 680 001, Kerala',
  email: 'saatcr150@gmail.com',
  phone: '+91 98472 33443, +91 79942 55811',
  pan: 'AAPFS0000A',
  stateCode: '32 - Kerala',
  bankName: 'IDFC FIRST Bank',
  accountNumber: '10271724633',
  ifscCode: 'IDFB0080732',
  upiId: 'shameerandassociates@idfcbank',
  beneficiaryName: 'Shameer & Associates',
  signatory: 'SHAMEER V M',
  signatoryRole: 'Managing Partner & Senior Practitioner',
};

export const INVOICE_FONT_STACK = '"Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';

/** The choice for work without a template: an empty line to type in. */
const OTHERS = 'others';

export const InvoiceGeneratorModal: React.FC<InvoiceGeneratorModalProps> = ({
  isOpen,
  onClose,
  initialClient,
  prefillBilling,
  clients = [],
  debtors = [],
  staffList = [],
  entityTypes = ['Private Limited', 'LLP', 'Partnership', 'Proprietorship', 'Individual', 'Trust', 'Societies'],
  onAddClient,
  preferences,
  firmProfile,
  canUseFolder = true,
  onRecordBilling,
}) => {
  const folderAvailable = canUseFolder && folderSavingSupported();
  const todayStr = useMemo(() => localIsoDate(), []);

  // Form State
  const [selectedClientId, setSelectedClientId] = useState<string>('');
  const [clientName, setClientName] = useState<string>('');
  const [phone, setPhone] = useState<string>('');
  const [gstin, setGstin] = useState<string>('');
  const [city, setCity] = useState<string>('');
  // Folder on this computer for invoice PDFs. While one is set, saving an invoice also files its PDF.
  const [folder, setFolder] = useState<FileSystemDirectoryHandle | null>(null);
  const [folderOnSave, setFolderOnSave] = useState<boolean>(true);

  const defaultInvoiceNo = useMemo(() => {
    if (prefillBilling?.invoiceNumber) return prefillBilling.invoiceNumber;
    const prefix = preferences?.invoicePrefix || 'SA/';
    const nextNum = preferences?.nextInvoiceNumber ?? 1;
    return `${prefix}${String(nextNum).padStart(4, '0')}`;
  }, [prefillBilling?.invoiceNumber, preferences?.invoicePrefix, preferences?.nextInvoiceNumber]);

  const [invoiceNumber, setInvoiceNumber] = useState<string>(defaultInvoiceNo);
  const [dateOfIssue, setDateOfIssue] = useState<string>(todayStr);

  // Line Items
  const serviceTemplates = useMemo(
    () => (preferences?.invoiceServiceTemplates && preferences.invoiceServiceTemplates.length > 0
      ? preferences.invoiceServiceTemplates
      : DEFAULT_INVOICE_SERVICE_TEMPLATES),
    [preferences?.invoiceServiceTemplates]
  );
  const [services, setServices] = useState<InvoiceLineItem[]>([]);
  /** The line filled in for the user. While it is untouched, choosing a client may replace it. */
  const suggestedRef = useRef<InvoiceLineItem | null>(null);
  const suggestLine = (client?: Client | null) => {
    const line: InvoiceLineItem = { id: `srv-${Date.now()}`, itemType: 'service', ...startingServiceLine(serviceTemplates, client) };
    suggestedRef.current = line;
    setServices([line]);
  };

  const [expenses, setExpenses] = useState<InvoiceLineItem[]>([]);

  // Outstanding, Advance & Spot Payment
  const [debtorBalance, setDebtorBalance] = useState<number>(0);
  const [loadedBalance, setLoadedBalance] = useState<number>(0);
  /** Shows a balance from the client's account; typing another one corrects the account by the difference. */
  const loadBalance = (balance: number) => {
    setLoadedBalance(balance);
    setDebtorBalance(balance);
  };
  const [includeOutstanding, setIncludeOutstanding] = useState<boolean>(false);
  const [advanceReceived, setAdvanceReceived] = useState<number>(0);
  const [settlementMode, setSettlementMode] = useState<'credit' | 'full' | 'partial'>('credit');
  const [partialSpotAmount, setPartialSpotAmount] = useState<number>(0);
  const [spotPayMode, setSpotPayMode] = useState<string>('UPI');
  const [spotBankAccount, setSpotBankAccount] = useState<'Office BOB' | 'Office IDFC' | 'Shameer HDFC'>('Office BOB');
  const [spotPayRef, setSpotPayRef] = useState<string>('');
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [isAddClientOpen, setIsAddClientOpen] = useState<boolean>(false);
  const isInitializedRef = useRef(false);

  // Synchronize when initialClient / prefillBilling changes
  useEffect(() => {
    if (!isOpen) {
      isInitializedRef.current = false;
      return;
    }

    if (isInitializedRef.current) return;
    isInitializedRef.current = true;

    setInvoiceNumber(defaultInvoiceNo);
    setDateOfIssue(prefillBilling?.date || todayStr);
    setFolderOnSave(true);
    if (folderAvailable) void getInvoiceFolder().then(setFolder);
    else setFolder(null);
    suggestedRef.current = null;

    if (prefillBilling) {
      setClientName(prefillBilling.clientName);
      const pn = (prefillBilling.clientName || '').trim().toLowerCase();
      const matchedClient = clients.find(
        (c) =>
          (prefillBilling.clientId && c.id === prefillBilling.clientId) ||
          (pn && (c.tradeName || '').trim().toLowerCase() === pn) ||
          (pn && (c.name || '').trim().toLowerCase() === pn)
      );
      if (matchedClient) {
        setSelectedClientId(matchedClient.id);
        setPhone(matchedClient.phone || '');
        setGstin(matchedClient.gstin || '');
        setCity(matchedClient.city || '');
      }
      let resolvedLines = prefillBilling.lineItems;
      if ((!resolvedLines || resolvedLines.length === 0) && prefillBilling.invoiceNumber) {
        try {
          const cached = localStorage.getItem(`inv_lines_${prefillBilling.invoiceNumber}`);
          if (cached) resolvedLines = JSON.parse(cached);
        } catch {}
      }

      if (resolvedLines && resolvedLines.length > 0) {
        const srvLines = resolvedLines.filter((l) => (l as any).itemType !== 'expense');
        const expLines = resolvedLines.filter((l) => (l as any).itemType === 'expense');

        if (srvLines.length > 0) {
          setServices(
            srvLines.map((li, idx) => ({
              id: li.id || `srv-${Date.now()}-${idx}`,
              description: li.description || '',
              amount: Number(li.amount) || 0,
              sacCode: li.sacCode ?? '',
              month: (li as any).month || '',
              itemType: 'service',
            }))
          );
        } else {
          setServices([
            {
              id: `srv-${Date.now()}`,
              description: 'Professional fees',
              amount: prefillBilling.professionalIncome || 0,
              sacCode: '998231',
              itemType: 'service',
            },
          ]);
        }

        if (expLines.length > 0) {
          setExpenses(
            expLines.map((li, idx) => ({
              id: li.id || `exp-${Date.now()}-${idx}`,
              description: li.description || '',
              amount: Number(li.amount) || 0,
              sacCode: li.sacCode || '9982',
              itemType: 'expense',
            }))
          );
        } else if (prefillBilling.oopExpenses && prefillBilling.oopExpenses > 0) {
          setExpenses([
            {
              id: `exp-${Date.now()}`,
              description: 'Out-of-Pocket / Statutory Reimbursements',
              amount: prefillBilling.oopExpenses,
              sacCode: '9982',
              itemType: 'expense',
            },
          ]);
        } else {
          setExpenses([]);
        }
      } else if (prefillBilling.natureOfService) {
        const parts = prefillBilling.natureOfService
          .split(/,\s*(?=[A-Z0-9])|\n+/) // split on comma followed by capital letter or newline
          .map((p) => p.trim())
          .filter(Boolean);

        if (parts.length > 1) {
          setServices(
            parts.map((part, idx) => ({
              id: `srv-${Date.now()}-${idx}`,
              description: part,
              // If first item, set total or leave distributed so user can adjust individual amounts
              amount: idx === 0 ? prefillBilling.professionalIncome || 0 : 0,
              sacCode: '998231',
              itemType: 'service',
            }))
          );
        } else {
          setServices([
            {
              id: `srv-${Date.now()}`,
              description: prefillBilling.natureOfService || 'Professional fees',
              amount: prefillBilling.professionalIncome || 0,
              sacCode: '998231',
              itemType: 'service',
            },
          ]);
        }

        if (prefillBilling.oopExpenses && prefillBilling.oopExpenses > 0) {
          setExpenses([
            {
              id: `exp-${Date.now()}`,
              description: 'Out-of-Pocket / Statutory Reimbursements',
              amount: prefillBilling.oopExpenses,
              sacCode: '9982',
              itemType: 'expense',
            },
          ]);
        } else {
          setExpenses([]);
        }
      } else {
        setServices([
          {
            id: `srv-${Date.now()}`,
            description: 'Professional fees',
            amount: prefillBilling.professionalIncome || 0,
            sacCode: '998231',
            itemType: 'service',
          },
        ]);
        if (prefillBilling.oopExpenses && prefillBilling.oopExpenses > 0) {
          setExpenses([
            {
              id: `exp-${Date.now()}`,
              description: 'Out-of-Pocket / Statutory Reimbursements',
              amount: prefillBilling.oopExpenses,
              sacCode: '9982',
              itemType: 'expense',
            },
          ]);
        } else {
          setExpenses([]);
        }
      }

      const matchedDebtor = findDebtorForBilling(debtors, clients, {
        debtorId: prefillBilling.debtorId,
        clientId: prefillBilling.clientId,
        clientName: prefillBilling.clientName,
      });
      // Reopening a saved invoice: show the outstanding it was issued with.
      const carried = Math.max(0, Number(prefillBilling.previousOutstanding) || 0);
      if (carried > 0) {
        loadBalance(carried);
        setIncludeOutstanding(true);
      } else {
        loadBalance(matchedDebtor?.currentBalance || 0);
        setIncludeOutstanding(false);
      }

      let restoredAdvance =
        prefillBilling.advanceReceived !== undefined && prefillBilling.advanceReceived !== null
          ? Number(prefillBilling.advanceReceived) || 0
          : 0;
      if (
        (prefillBilling.advanceReceived === undefined || prefillBilling.advanceReceived === null) &&
        prefillBilling.invoiceNumber
      ) {
        try {
          const metaRaw = localStorage.getItem(`inv_meta_${prefillBilling.invoiceNumber}`);
          if (metaRaw) {
            const meta = JSON.parse(metaRaw);
            restoredAdvance = Number(meta?.advanceReceived) || 0;
          }
        } catch {}
      }
      setAdvanceReceived(restoredAdvance);

      const existingPaid = invoicePaidOf(prefillBilling);
      const billTot = (Number(prefillBilling.professionalIncome) || 0) + (Number(prefillBilling.oopExpenses) || 0);
      const feeDue = Math.max(0, billTot - restoredAdvance);
      // Only default to 'full' when no carried outstanding sits unpaid on top of the fee
      if (existingPaid > 0 && carried === 0 && existingPaid >= feeDue) {
        setSettlementMode('full');
        setPartialSpotAmount(existingPaid);
      } else if (existingPaid > 0) {
        setSettlementMode('partial');
        setPartialSpotAmount(existingPaid);
      } else {
        setSettlementMode('credit');
        setPartialSpotAmount(0);
      }
      setSpotPayMode(prefillBilling.paymentMode || 'UPI');
      setSpotBankAccount((prefillBilling.bankAccount as any) || 'Office BOB');
      setSpotPayRef(prefillBilling.paymentRef || '');
      return;
    }

    setAdvanceReceived(0);
    setSettlementMode('credit');
    setPartialSpotAmount(0);
    setSpotPayMode('UPI');
    setSpotBankAccount('Office BOB');
    setSpotPayRef('');
    // Every new invoice starts clean: nothing of the invoice opened before may stay behind.
    setExpenses([]);

    if (initialClient) {
      const isClientObj = 'tradeName' in initialClient;
      const targetName = isClientObj ? initialClient.tradeName : initialClient.clientName;
      setClientName(targetName);

      const matchedClient = isClientObj
        ? initialClient
        : clients.find(
            (c) =>
              c.id === initialClient.clientId ||
              c.id === initialClient.id ||
              c.tradeName.toLowerCase() === targetName.toLowerCase() ||
              c.name.toLowerCase() === targetName.toLowerCase()
          );

      if (matchedClient) {
        setSelectedClientId(matchedClient.id);
        setPhone(matchedClient.phone || '');
        setGstin(matchedClient.gstin || '');
        setCity(matchedClient.city || '');
        suggestLine(matchedClient);
      } else {
        suggestLine();
        setSelectedClientId('');
        setPhone('');
        setGstin('');
        setCity('');
      }

      // Use the live account from the list (the passed record can be stale) and fall back to name matching.
      const matchedDebtor = !isClientObj
        ? debtors.find((d) => d.id === initialClient.id) ||
          findDebtorForBilling(debtors, clients, { clientId: initialClient.clientId, clientName: initialClient.clientName }) ||
          initialClient
        : findDebtorForBilling(debtors, clients, { clientId: initialClient.id, clientName: initialClient.tradeName }) ||
          findDebtorForClient(debtors, initialClient, clients);

      if (matchedDebtor && matchedDebtor.currentBalance > 0) {
        loadBalance(matchedDebtor.currentBalance);
        setIncludeOutstanding(true);
      } else {
        loadBalance(matchedDebtor?.currentBalance || 0);
        setIncludeOutstanding(false);
      }
    } else {
      setSelectedClientId('');
      setClientName('');
      setPhone('');
      setGstin('');
      setCity('');
      loadBalance(0);
      setIncludeOutstanding(false);
      suggestLine();
      setAdvanceReceived(0);
    }
  }, [isOpen, initialClient, prefillBilling]);

  /** Current balance of the debtor account for the client on this invoice (by id, then name). */
  const lookupDebtorBalance = (clientId?: string, name?: string): number => {
    const d = findDebtorForBilling(debtors, clients, {
      clientId: clientId || undefined,
      clientName: (name || '').trim() || undefined,
    });
    return d?.currentBalance || 0;
  };

  const handleToggleOutstanding = (checked: boolean) => {
    if (checked) {
      const live = lookupDebtorBalance(selectedClientId, clientName);
      if (live > 0) loadBalance(live);
    }
    setIncludeOutstanding(checked);
  };

  // Client Selection
  const handleClientSelect = (clientId: string) => {
    setSelectedClientId(clientId);
    if (!clientId) {
      loadBalance(0);
      setIncludeOutstanding(false);
      return;
    }

    const matchedClient = clients.find((c) => c.id === clientId);
    if (matchedClient) {
      setClientName(matchedClient.tradeName);
      setPhone(matchedClient.phone || '');
      setGstin(matchedClient.gstin || '');
      setCity(matchedClient.city || '');

      // DO NOT overwrite services if user has already entered custom line items
      const untouched = services.length === 1 && services[0] === suggestedRef.current;
      if (untouched && !prefillBilling) suggestLine(matchedClient);

      const matchedDeb = findDebtorForClient(debtors, matchedClient, clients);
      const balance = matchedDeb ? Math.max(0, Number(matchedDeb.currentBalance) || 0) : 0;
      loadBalance(balance);
      setIncludeOutstanding(balance > 0);
    }
  };

  // Add & Remove Line Items
  const handleAddService = () => {
    setServices((prev) => [
      ...prev,
      { id: `srv-${Date.now()}-${Math.random()}`, description: '', amount: 0, sacCode: '998231', itemType: 'service' },
    ]);
  };

  const handleRemoveService = (id: string) => {
    setServices((prev) => (prev.length > 1 ? prev.filter((s) => s.id !== id) : prev));
  };

  const sanitizeAmount = (value: any): number => {
    if (typeof value === 'number') return isNaN(value) ? 0 : value;
    const cleanVal = typeof value === 'string' ? value.replace(/,/g, '').trim() : String(value ?? '');
    if (cleanVal === '') return 0;
    const num = Number(cleanVal);
    return isNaN(num) ? 0 : num;
  };

  const handleUpdateService = (id: string, field: 'description' | 'amount' | 'sacCode' | 'month', value: any) => {
    setServices((prev) =>
      prev.map((s) => (s.id === id ? { ...s, [field]: field === 'amount' ? sanitizeAmount(value) : value } : s))
    );
  };

  /** The template a line was made from, also when something was added after its wording ("… FY 2025-26"). */
  const templateIdOf = (description: string): string =>
    [...serviceTemplates]
      .sort((a, b) => b.description.length - a.description.length)
      .find((t) => t.description.trim() && description.startsWith(t.description.trim()))?.id || OTHERS;

  const handleApplyServiceTemplate = (id: string, templateId: string) => {
    if (templateId === OTHERS) {
      setServices((prev) => prev.map((s) => (s.id === id ? { ...s, description: '', sacCode: '998231', amount: 0 } : s)));
      document.getElementById(`service-${id}`)?.focus();
      return;
    }
    const tpl = serviceTemplates.find((t) => t.id === templateId);
    if (!tpl) return;
    setServices((prev) =>
      prev.map((s) =>
        s.id === id
          ? {
              ...s,
              description: tpl.description,
              sacCode: tpl.sacCode ?? s.sacCode,
              amount: tpl.defaultAmount !== undefined ? tpl.defaultAmount : s.amount,
            }
          : s
      )
    );
  };

  const expenseTemplates = useMemo(
    () =>
      preferences?.invoiceExpenseTemplates && preferences.invoiceExpenseTemplates.length > 0
        ? preferences.invoiceExpenseTemplates
        : DEFAULT_INVOICE_EXPENSE_TEMPLATES,
    [preferences?.invoiceExpenseTemplates]
  );

  const handleApplyExpenseTemplate = (id: string, templateId: string) => {
    const tpl = expenseTemplates.find((t) => t.id === templateId);
    if (!tpl) return;
    setExpenses((prev) =>
      prev.map((e) =>
        e.id === id
          ? {
              ...e,
              description: tpl.description,
              amount: tpl.defaultAmount !== undefined && tpl.defaultAmount > 0 ? tpl.defaultAmount : e.amount,
            }
          : e
      )
    );
  };

  const handleAddExpense = () => {
    setExpenses((prev) => [
      ...prev,
      { id: `exp-${Date.now()}-${Math.random()}`, description: '', amount: 0, sacCode: '9982', itemType: 'expense' },
    ]);
  };

  const handleRemoveExpense = (id: string) => {
    setExpenses((prev) => prev.filter((e) => e.id !== id));
  };

  const handleUpdateExpense = (id: string, field: 'description' | 'amount' | 'sacCode', value: any) => {
    setExpenses((prev) =>
      prev.map((e) => (e.id === id ? { ...e, [field]: field === 'amount' ? sanitizeAmount(value) : value } : e))
    );
  };

  // Calculations
  const servicesTotal = useMemo(() => services.reduce((sum, s) => sum + (Number(s.amount) || 0), 0), [services]);
  const expensesTotal = useMemo(() => expenses.reduce((sum, e) => sum + (Number(e.amount) || 0), 0), [expenses]);
  const currentInvoiceTotal = servicesTotal + expensesTotal;
  const outstandingAmount = includeOutstanding ? Math.max(0, debtorBalance) : 0;
  const grossTotal = currentInvoiceTotal + outstandingAmount;
  const netBeforeSpot = Math.max(0, grossTotal - (Number(advanceReceived) || 0));
  // "Paid on Spot" settles everything on the invoice, including any outstanding carried onto it.
  const fullSpotCap = netBeforeSpot;
  const spotPaidAmount =
    settlementMode === 'full'
      ? fullSpotCap
      : settlementMode === 'partial'
      ? Math.max(0, Math.min(netBeforeSpot, Number(partialSpotAmount) || 0))
      : 0;
  const netPayable = Math.max(0, netBeforeSpot - spotPaidAmount);

  const amountInWords = useMemo(() => numberToWordsINR(netPayable), [netPayable]);

  const formattedDate = useMemo(() => {
    try {
      if (!dateOfIssue) return '';
      const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateOfIssue);
      const d = iso ? new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3])) : new Date(dateOfIssue);
      return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
    } catch {
      return dateOfIssue;
    }
  }, [dateOfIssue]);

  const matchedClient = useMemo(
    () => clients.find((c) => (selectedClientId && c.id === selectedClientId) || c.tradeName.toLowerCase() === clientName.toLowerCase() || c.name.toLowerCase() === clientName.toLowerCase()),
    [clients, clientName, selectedClientId]
  );
  const phoneOptions = useMemo(() => {
    return getClientPhoneOptions(matchedClient, phone);
  }, [matchedClient, phone]);

  const [recipientPickerAction, setRecipientPickerAction] = useState<'pdf' | 'text' | null>(null);

  const pickFolder = async (): Promise<FileSystemDirectoryHandle | null> => {
    try {
      const chosen = await chooseInvoiceFolder();
      if (chosen) setFolder(chosen);
      return chosen;
    } catch (e: any) {
      dispatchAppToast(`This folder cannot be used: ${e?.message || 'choose another one'}`, true);
      return null;
    }
  };

  const removeFolder = async () => {
    try {
      await forgetInvoiceFolder();
    } finally {
      setFolder(null);
    }
  };

  const makeInvoicePdf = async (): Promise<Blob | null> => {
    const element = document.getElementById('printable-invoice');
    const generator = typeof html2pdf === 'function' ? html2pdf : (html2pdf as any)?.default;
    if (!element || !generator) return null;
    try {
      return await generator().set(getInvoicePdfOptions(invoicePdfName())).from(element).output('blob');
    } catch {
      return null;
    }
  };

  /** Puts the PDF in the folder. If that is not possible it is downloaded, so it is never lost. */
  const filePdf = async (target: FileSystemDirectoryHandle, blob: Blob | null): Promise<boolean> => {
    try {
      if (!blob) throw new Error('No PDF');
      await writeToFolder(target, invoicePdfName(), blob);
      return true;
    } catch (e: any) {
      console.warn('Invoice folder:', e?.name);
      await handleDownloadPdf();
      return false;
    }
  };

  const handleSaveToFolder = async () => {
    if (!clientName.trim()) {
      dispatchAppToast('Please enter a client name first', true);
      return;
    }
    const target = folder || (await pickFolder());
    if (!target) return;
    if (!(await allowInvoiceFolder(target))) {
      dispatchAppToast(`The browser was not allowed to save in "${target.name}". Allow it, or choose the folder again.`, true);
      return;
    }
    setIsSaving(true);
    try {
      const done = await filePdf(target, await makeInvoicePdf());
      dispatchAppToast(done ? `PDF saved in ${target.name}` : `"${target.name}" could not be opened, so the PDF was downloaded instead`, !done);
    } finally {
      setIsSaving(false);
    }
  };

  // Actions: Print / PDF
  const handlePrint = () => {
    const printContent = document.getElementById('printable-invoice');
    if (!printContent) {
      window.print();
      return;
    }

    try {
      // Remove any stale print iframe
      const oldFrame = document.getElementById('invoice-print-frame');
      if (oldFrame) oldFrame.remove();

      // Create an isolated hidden iframe
      const iframe = document.createElement('iframe');
      iframe.id = 'invoice-print-frame';
      iframe.style.position = 'fixed';
      iframe.style.right = '0';
      iframe.style.bottom = '0';
      iframe.style.width = '0';
      iframe.style.height = '0';
      iframe.style.border = '0';
      iframe.title = 'Print Invoice';

      document.body.appendChild(iframe);

      const frameDoc = iframe.contentWindow?.document || iframe.contentDocument;
      if (!frameDoc) {
        iframe.remove();
        window.print();
        return;
      }

      // Collect all active styles
      const styles = Array.from(document.querySelectorAll('style, link[rel="stylesheet"]'))
        .map((el) => el.outerHTML)
        .join('\n');

      frameDoc.open();
      frameDoc.write(`
        <!DOCTYPE html>
        <html lang="en">
        <head>
          <meta charset="utf-8" />
          <title>Tax Invoice - ${invoiceNumber || 'Document'}</title>
          ${styles}
          <style>
            @page {
              size: A4 portrait;
              margin: 10mm 12mm;
            }
            html, body {
              margin: 0 !important;
              padding: 0 !important;
              background: #ffffff !important;
              color: #09090b !important;
              font-family: "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif !important;
              -webkit-print-color-adjust: exact !important;
              print-color-adjust: exact !important;
            }
            .printable-invoice-sheet {
              width: 100% !important;
              max-width: 100% !important;
              min-width: 0 !important;
              margin: 0 !important;
              padding: 0 !important;
              box-shadow: none !important;
              border: none !important;
              background: #ffffff !important;
              color: #09090b !important;
              page-break-inside: avoid;
              break-inside: avoid;
            }
          </style>
        </head>
        <body>
          <div style="padding: 10px 0;">
            ${printContent.outerHTML}
          </div>
        </body>
        </html>
      `);
      frameDoc.close();

      setTimeout(() => {
        try {
          iframe.contentWindow?.focus();
          iframe.contentWindow?.print();
        } catch (e) {
          console.warn('Iframe print error, falling back to window.print():', e);
          window.print();
        } finally {
          setTimeout(() => {
            try {
              iframe.remove();
            } catch {}
          }, 3000);
        }
      }, 350);
    } catch (err) {
      console.warn('Print preparation error:', err);
      window.print();
    }
  };

  // Helper: High-resolution print-grade A4 PDF configuration (350+ DPI, zero pixelation)
  const getInvoicePdfOptions = (filename: string) => ({
    margin: [6, 6, 6, 6] as [number, number, number, number],
    filename: filename,
    image: { type: 'jpeg', quality: 1.0 },
    html2canvas: {
      scale: 3.5,
      useCORS: true,
      logging: false,
      letterRendering: true,
      backgroundColor: '#ffffff',
      windowWidth: 1200,
      onclone: (clonedDoc: Document) => {
        const el = clonedDoc.getElementById('printable-invoice');
        if (el) {
          el.style.width = '794px';
          el.style.maxWidth = '794px';
          el.style.minWidth = '794px';
          el.style.boxShadow = 'none';
          el.style.margin = '0 auto';
          el.style.backgroundColor = '#ffffff';
        }
      },
    },
    jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' as const, compress: true },
    pagebreak: { mode: ['avoid-all', 'css', 'legacy'] },
  });

  /** e.g. "Invoice_A65-26_Mavex_Mentr_31Oct2026.pdf" */
  const invoicePdfName = () => {
    const cleanInv = invoiceNumber.replace(/[^a-zA-Z0-9-]/g, '_');
    const cleanClient = (clientName || 'Client').replace(/[^a-zA-Z0-9]/g, '_');
    const cleanDate = (formattedDate || 'Date').replace(/\s+/g, '');
    return `Invoice_${cleanInv}_${cleanClient}_${cleanDate}.pdf`;
  };

  // Actions: Direct High-Resolution PDF Download
  const handleDownloadPdf = async () => {
    const element = document.getElementById('printable-invoice');
    if (!element) return;

    const filename = invoicePdfName();
    const opt = getInvoicePdfOptions(filename);

    const pdfGenerator = typeof html2pdf === 'function' ? html2pdf : (html2pdf as any)?.default;
    if (pdfGenerator) {
      await pdfGenerator().set(opt).from(element).save();
    } else {
      window.print();
    }
  };

  // Actions: WhatsApp PDF (Native Web Share with auto-download fallback)
  const handleShareWhatsAppPdf = async (forceGroup = false, targetPhone?: string) => {
    const element = document.getElementById('printable-invoice');
    if (!element) return;

    const firmName = firmProfile?.legalName || DEFAULT_OFFICE_FIRM.name;
    const cleanInv = invoiceNumber.replace(/[^a-zA-Z0-9-]/g, '_');
    const cleanClient = (clientName || 'Client').replace(/[^a-zA-Z0-9]/g, '_');
    const filename = `Invoice_${cleanInv}_${cleanClient}.pdf`;

    const coverNote = `*TAX INVOICE — ${firmName.toUpperCase()}*\n` +
      `*Invoice No:* ${invoiceNumber || 'SA/0001'}\n` +
      `*Billed To:* ${clientName || 'Valued Client'}\n` +
      `*Current Invoice:* ₹${(currentInvoiceTotal || 0).toLocaleString('en-IN')}\n` +
      (outstandingAmount > 0 ? `*Previous Outstanding:* +₹${outstandingAmount.toLocaleString('en-IN')}\n` : '') +
      (advanceReceived > 0 ? `*Less Advance Received:* -₹${Number(advanceReceived).toLocaleString('en-IN')}\n` : '') +
      (spotPaidAmount > 0 ? `*Less Paid on Spot:* -₹${spotPaidAmount.toLocaleString('en-IN')}\n` : '') +
      `*Total Due:* ₹${(netPayable || 0).toLocaleString('en-IN')}\n\n` +
      `Please find attached our official tax invoice PDF for your records.\n\n` +
      `*Bank Remittance Details:*\n` +
      `Bank: ${firmProfile?.bankName || DEFAULT_OFFICE_FIRM.bankName}\n` +
      `A/c No: ${firmProfile?.accountNumber || DEFAULT_OFFICE_FIRM.accountNumber}\n` +
      `IFSC: ${firmProfile?.ifscCode || DEFAULT_OFFICE_FIRM.ifscCode}\n` +
      (firmProfile?.upiId ? `UPI: ${firmProfile.upiId}\n` : '') +
      `\nThank you,\n*${firmName}* | Accountants and Practitioners`;

    const opt = getInvoicePdfOptions(filename);

    const pdfGenerator = typeof html2pdf === 'function' ? html2pdf : (html2pdf as any)?.default;
    if (!pdfGenerator) {
      window.print();
      return;
    }

    try {
      dispatchAppToast('Generating invoice PDF for WhatsApp…');
      const worker = pdfGenerator().set(opt).from(element);
      const pdfBlob: Blob = await worker.output('blob');
      const pdfFile = new File([pdfBlob], filename, { type: 'application/pdf' });

      if (navigator.canShare && navigator.canShare({ files: [pdfFile] })) {
        await navigator.share({
          title: `Invoice ${invoiceNumber}`,
          text: coverNote,
          files: [pdfFile],
        });
        return;
      }
    } catch (e) {
      console.warn('Native share fallback to download:', e);
    }

    // Desktop fallback: Download PDF file + launch WhatsApp Web
    pdfGenerator().set(opt).from(element).save();

    if (forceGroup) {
      sendToGroup(coverNote);
    } else {
      const activePhone = targetPhone || phone;
      const clean = cleanWhatsAppPhone(activePhone);
      if (clean) {
        sendToIndividual(activePhone, coverNote);
      } else {
        sendToGroup(coverNote);
      }
    }

    dispatchAppToast(`Invoice PDF downloaded! Attach or drag it into WhatsApp to send.`);
  };

  // Actions: WhatsApp
  const handleShareWhatsApp = async (forceGroup = false, targetPhone?: string) => {
    const firmName = firmProfile?.legalName || DEFAULT_OFFICE_FIRM.name;
    const bank = firmProfile?.bankName || DEFAULT_OFFICE_FIRM.bankName;
    const acct = firmProfile?.accountNumber || DEFAULT_OFFICE_FIRM.accountNumber;
    const ifsc = firmProfile?.ifscCode || DEFAULT_OFFICE_FIRM.ifscCode;
    const upi = firmProfile?.upiId || DEFAULT_OFFICE_FIRM.upiId;

    const servicesList = services
      .filter((s) => s.amount > 0)
      .map((s) => `• ${s.description || 'Professional fee'}: ₹${s.amount.toLocaleString('en-IN')}`)
      .join('\n');

    const expensesList = expenses
      .filter((e) => e.amount > 0)
      .map((e) => `• ${e.description || 'Reimbursement'}: ₹${e.amount.toLocaleString('en-IN')}`)
      .join('\n');

    let msg = `*TAX INVOICE — ${firmName.toUpperCase()}*\n`;
    msg += `*Invoice No:* ${invoiceNumber}\n`;
    msg += `*Date:* ${formattedDate}\n`;
    msg += `*Billed To:* ${clientName || 'Client'}\n\n`;

    if (servicesList) {
      msg += `*Professional Services:*\n${servicesList}\n\n`;
    }

    if (expensesList) {
      msg += `*Statutory & OOP Reimbursements:*\n${expensesList}\n\n`;
    }

    if (includeOutstanding && debtorBalance > 0) {
      msg += `*Previous Outstanding Balance:* ₹${debtorBalance.toLocaleString('en-IN')}\n`;
    }

    if (advanceReceived > 0) {
      msg += `*Less Advance Received:* -₹${Number(advanceReceived).toLocaleString('en-IN')}\n`;
    }

    if (spotPaidAmount > 0) {
      msg += `*Less Paid on Spot (${spotPayMode}):* -₹${Number(spotPaidAmount).toLocaleString('en-IN')}\n`;
    }

    msg += `*${spotPaidAmount > 0 ? 'Balance Payable' : 'Net Payable'}:* ₹${netPayable.toLocaleString('en-IN')}\n`;
    msg += `_(${amountInWords})_\n\n`;

    msg += `*Bank Details for Payment:*\n`;
    msg += `Bank: ${bank}\n`;
    msg += `A/c Name: ${firmProfile?.beneficiaryName || DEFAULT_OFFICE_FIRM.beneficiaryName}\n`;
    msg += `A/c No: ${acct}\n`;
    msg += `IFSC: ${ifsc}\n`;
    msg += `UPI ID: ${upi}\n\n`;
    msg += `Please send the payment screenshot or UTR reference once completed.\n\n`;
    msg += `Thank you,\n*${firmName}* | Accountants and Practitioners`;

    if (forceGroup) {
      await sendToGroup(msg);
    } else {
      const activePhone = targetPhone || phone;
      const clean = cleanWhatsAppPhone(activePhone);
      if (clean) {
        await sendToIndividual(activePhone, msg);
      } else {
        await sendToGroup(msg);
      }
    }
  };

  const handleWhatsAppPdfTrigger = () => {
    if (phoneOptions.length > 1) {
      setRecipientPickerAction('pdf');
    } else {
      handleShareWhatsAppPdf(false, phoneOptions[0]?.phone || phone);
    }
  };

  const handleWhatsAppTextTrigger = () => {
    if (phoneOptions.length > 1) {
      setRecipientPickerAction('text');
    } else {
      handleShareWhatsApp(false, phoneOptions[0]?.phone || phone);
    }
  };

  // Actions: Save & Record
  const savingRef = useRef(false);
  const handleSaveAndRecord = async () => {
    if (savingRef.current) return;
    if (!clientName.trim()) {
      dispatchAppToast('Please enter or select a client name', true);
      return;
    }
    if (currentInvoiceTotal <= 0 && outstandingAmount <= 0) {
      dispatchAppToast('Invoice total must be greater than zero', true);
      return;
    }

    if (!onRecordBilling) {
      await handleDownloadPdf();
      return;
    }

    savingRef.current = true;
    try {
      setIsSaving(true);
      // Asked now, straight after the click, because the browser will not ask later.
      const target = folder && folderOnSave && (await allowInvoiceFolder(folder)) ? folder : null;
      // Made before saving, so the PDF shows the balance as it was on the invoice.
      const pdf = target ? await makeInvoicePdf() : null;
      const matchedDebtor = findDebtorForBilling(debtors, clients, {
        clientId: selectedClientId || matchedClient?.id,
        clientName: clientName.trim(),
      });
      const primaryServiceDesc =
        services.map((s) => s.description).filter(Boolean).join(', ') || 'Professional fees';

      const combinedLineItems: InvoiceLineItem[] = [
        ...services.map((s) => ({ ...s, itemType: 'service' as const })),
        ...expenses.map((e) => ({ ...e, itemType: 'expense' as const })),
      ];

      await onRecordBilling({
        id: prefillBilling?.id,
        original: prefillBilling?.id ? prefillBilling : undefined,
        balanceCorrection:
          includeOutstanding && !prefillBilling?.id
            ? Math.round((Math.max(0, Number(debtorBalance) || 0) - Math.max(0, loadedBalance)) * 100) / 100
            : 0,
        debtorId: matchedDebtor?.id,
        clientId: selectedClientId || matchedClient?.id || undefined,
        clientName: clientName.trim(),
        amount: servicesTotal,
        oopExpenses: expensesTotal,
        advanceReceived: Number(advanceReceived) || 0,
        previousOutstandingOverride: includeOutstanding ? Math.max(0, Number(debtorBalance) || 0) : undefined,
        description: primaryServiceDesc,
        lineItems: combinedLineItems,
        invoiceNumber,
        date: dateOfIssue,
        spotPayment:
          settlementMode !== 'credit' && spotPaidAmount > 0
            ? {
                type: settlementMode === 'full' ? 'full' : 'partial',
                amount: spotPaidAmount,
                mode: spotPayMode,
                bankAccount: spotPayMode !== 'Cash' ? spotBankAccount : undefined,
                reference: spotPayRef.trim() || undefined,
              }
            : undefined,
        clearPayment: Boolean(prefillBilling?.id && settlementMode === 'credit'),
      });

      try {
        if (invoiceNumber) {
          localStorage.setItem(`inv_lines_${invoiceNumber}`, JSON.stringify(combinedLineItems));
          localStorage.setItem(
            `inv_meta_${invoiceNumber}`,
            JSON.stringify({ advanceReceived: Number(advanceReceived) || 0 })
          );
        }
      } catch {}

      if (target) {
        const done = await filePdf(target, pdf);
        dispatchAppToast(
          done ? `Invoice ${invoiceNumber} saved, PDF in ${target.name}` : `Invoice ${invoiceNumber} saved. "${target.name}" could not be opened, so the PDF was downloaded instead`,
          !done
        );
      } else if (folder && folderOnSave) {
        dispatchAppToast(`Invoice ${invoiceNumber} saved, but the browser was not allowed to save the PDF in "${folder.name}"`, true);
      } else {
        dispatchAppToast(`Invoice ${invoiceNumber} saved`);
      }

      onClose();
    } catch (err: any) {
      if (err?.nextNumber) setInvoiceNumber(err.nextNumber);
      dispatchAppToast(err?.message || 'Failed to save invoice', true);
    } finally {
      savingRef.current = false;
      setIsSaving(false);
    }
  };

  if (!isOpen) return null;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      size="2xl"
      title={
        <div className="flex items-center gap-2">
          <span>Tax Invoice Generator</span>
          <span className="text-xs font-normal text-fg-subtle ident font-mono ml-1.5 px-2 py-0.5 rounded bg-subtle border border-line">
            {invoiceNumber}
          </span>
        </div>
      }
      description="Create tax invoices with high-resolution A4 PDF export and WhatsApp sharing."
      bodyClassName="p-0 overflow-y-auto max-h-[82vh] invoice-modal-body"
      backdropClassName="invoice-modal-backdrop"
      className="invoice-modal-dialog"
      headerClassName="print:hidden invoice-modal-header"
      footer={
        <div className="flex items-center justify-between w-full print:hidden invoice-modal-footer">
          <Button variant="ghost" onClick={onClose} disabled={isSaving}>
            Cancel
          </Button>

          <div className="flex items-center gap-2 flex-wrap justify-end">
            {folderAvailable && (
              <Button variant="secondary" icon={FolderDown} onClick={handleSaveToFolder} disabled={isSaving} title={folder ? `Save the PDF in ${folder.name}` : 'Choose a folder and save the PDF there'}>
                Save to Folder
              </Button>
            )}

            <div className="flex items-center gap-1.5 flex-wrap">
              <Button
                variant="secondary"
                icon={FileText}
                onClick={handleWhatsAppPdfTrigger}
                disabled={isSaving}
                title="Generate invoice PDF and open client WhatsApp to attach"
              >
                WhatsApp PDF
              </Button>

              <Button
                variant="secondary"
                icon={Users}
                onClick={() => handleShareWhatsAppPdf(true)}
                disabled={isSaving}
                title="Generate invoice PDF and open WhatsApp group picker to attach"
              >
                PDF to Group
              </Button>

              <Button
                variant="ghost"
                icon={MessageSquare}
                onClick={handleWhatsAppTextTrigger}
                disabled={isSaving}
                title="Send formatted text summary only"
                className="text-xs text-fg-subtle hover:text-fg"
              >
                Text Only
              </Button>
            </div>

            {onRecordBilling && (
              <Button
                variant="secondary"
                icon={CheckCircle2}
                onClick={handleSaveAndRecord}
                disabled={isSaving}
                title="Save this invoice to the client account and invoices register"
              >
                {isSaving ? 'Saving…' : 'Save Invoice'}
              </Button>
            )}

            <Button
              variant="primary"
              icon={Download}
              onClick={handleDownloadPdf}
              disabled={isSaving}
              title="Download high-resolution A4 PDF document directly"
            >
              Download PDF
            </Button>
          </div>
        </div>
      }
    >
      <div className="grid grid-cols-1 lg:grid-cols-12 min-h-[700px] divide-y lg:divide-y-0 lg:divide-x divide-line">
        {/* =========================================================================
            LEFT COLUMN: INVOICE INPUTS, LINE ITEMS & PDF FOLDER (Hidden in Print)
            ========================================================================= */}
        <div className="lg:col-span-5 p-5 space-y-4 bg-canvas/40 overflow-y-auto max-h-[82vh] invoice-editor-column print:hidden">
          {/* Client & Metadata */}
          <div className="p-4 rounded-lg bg-surface border border-line space-y-3.5 shadow-2xs">
            <div className="text-xs font-semibold uppercase tracking-wider text-fg-subtle flex items-center justify-between">
              <span>Client Information</span>
              {selectedClientId && (
                <span className="text-2xs text-accent font-medium">Auto-filled</span>
              )}
            </div>

            {/* Client Picker */}
            {(clients.length > 0 || onAddClient) && (
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-medium text-fg">Select Existing Client</label>
                  {onAddClient && (
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={UserPlus}
                      onClick={() => setIsAddClientOpen(true)}
                      className="h-6 text-2xs px-2 text-accent"
                    >
                      Add Client
                    </Button>
                  )}
                </div>
                <select
                  value={selectedClientId}
                  onChange={(e) => handleClientSelect(e.target.value)}
                  className="w-full h-8 px-2.5 text-xs rounded-md border border-line-strong bg-surface text-fg focus:outline-none focus:ring-1 focus:ring-accent"
                >
                  <option value="">— Select from directory or type custom —</option>
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.tradeName} {c.gstin ? `(${c.gstin})` : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Client Trade Name */}
            <div>
              <label className="text-xs font-medium text-fg mb-1 block">
                Client / Trade Name <span className="text-danger">*</span>
              </label>
              <Input
                placeholder="Client Name or Business"
                value={clientName}
                onChange={(e) => setClientName(e.target.value)}
                onBlur={() => {
                  if (selectedClientId || prefillBilling) return;
                  const balance = lookupDebtorBalance(undefined, clientName);
                  if (balance > 0) {
                    loadBalance(balance);
                    setIncludeOutstanding(true);
                  }
                }}
                className="h-8 text-xs font-medium"
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="text-xs font-medium text-fg mb-1 block">GSTIN</label>
                <Input
                  placeholder="32AAAAA0000A1Z5"
                  value={gstin}
                  onChange={(e) => setGstin(e.target.value.toUpperCase())}
                  className="h-8 text-xs font-mono"
                />
              </div>

              <div>
                <label className="text-xs font-medium text-fg mb-1 block">Phone</label>
                <Input
                  placeholder="10-digit mobile"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="h-8 text-xs font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <div>
                <label className="text-xs font-medium text-fg mb-1 block">Invoice No.</label>
                <Input
                  value={invoiceNumber}
                  onChange={(e) => setInvoiceNumber(e.target.value)}
                  className="h-8 text-xs font-mono"
                />
              </div>

              <div>
                <label className="text-xs font-medium text-fg mb-1 block">Date of Issue</label>
                <Input
                  type="date"
                  value={dateOfIssue}
                  onChange={(e) => setDateOfIssue(e.target.value)}
                  className="h-8 text-xs font-mono"
                />
              </div>
            </div>
          </div>

          {/* Professional Services Table */}
          <div className="p-4 rounded-lg bg-surface border border-line space-y-3 shadow-2xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-fg-subtle">
                Professional Services
              </span>
              <Button
                size="sm"
                variant="ghost"
                icon={Plus}
                onClick={handleAddService}
                className="h-6 text-2xs px-2"
              >
                Add Row
              </Button>
            </div>

            <div className="space-y-2.5">
              {services.map((item, idx) => (
                <div key={item.id} className="space-y-1.5 pb-2 border-b border-line/50 last:border-b-0 last:pb-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-2xs text-fg-subtle font-mono w-4 shrink-0 text-center">
                      {idx + 1}
                    </span>
                    <select
                      aria-label="Service template"
                      value={templateIdOf(item.description)}
                      onChange={(e) => handleApplyServiceTemplate(item.id, e.target.value)}
                      className="h-7 rounded-[6px] border border-line-strong bg-surface px-1.5 text-xs text-fg focus:outline-none focus:ring-2 focus:ring-accent/30 max-w-[145px] shrink-0"
                    >
                      {serviceTemplates.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.label}
                        </option>
                      ))}
                      <option value={OTHERS}>Others</option>
                    </select>
                    <Input
                      id={`service-${item.id}`}
                      placeholder="Description of service"
                      value={item.description}
                      onChange={(e) => handleUpdateService(item.id, 'description', e.target.value)}
                      className="h-7 text-xs flex-1 min-w-0"
                    />
                  </div>
                  <div className="flex items-center gap-1.5 pl-5">
                    <Input
                      placeholder="Period (opt.)"
                      value={item.month || ''}
                      onChange={(e) => handleUpdateService(item.id, 'month', e.target.value)}
                      className="h-7 text-xs w-28"
                      title="Optional period, for example Nov 2026, Q1, H1 or FY 2026-27"
                    />
                    <Input
                      placeholder="SAC (opt.)"
                      value={item.sacCode || ''}
                      onChange={(e) => handleUpdateService(item.id, 'sacCode', e.target.value)}
                      className="h-7 text-xs w-20 text-center font-mono"
                      title="Optional SAC code"
                    />
                  <div className="relative w-24 shrink-0">
                    <span className="absolute left-2 top-1 text-xs text-fg-subtle">₹</span>
                    <DecimalInput
                      value={item.amount || 0}
                      onValueChange={(next) => handleUpdateService(item.id, 'amount', next)}
                      className="h-7 text-xs pl-5 text-right font-medium num"
                    />
                  </div>
                  {services.length > 1 && (
                    <IconButton
                      icon={Trash2}
                      label="Remove service"
                      size="sm"
                      onClick={() => handleRemoveService(item.id)}
                      className="text-fg-subtle hover:text-danger shrink-0"
                    />
                  )}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex justify-between items-center pt-2 border-t border-line text-xs font-medium">
              <span className="text-fg-subtle">Services Subtotal</span>
              <span className="num font-semibold text-fg">{formatINR(servicesTotal)}</span>
            </div>
          </div>

          {/* Reimbursement Expenses Table */}
          <div className="p-4 rounded-lg bg-surface border border-line space-y-3 shadow-2xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-fg-subtle">
                Reimbursements & OOP
              </span>
              <Button
                size="sm"
                variant="ghost"
                icon={Plus}
                onClick={handleAddExpense}
                className="h-6 text-2xs px-2"
              >
                Add Row
              </Button>
            </div>

            {expenses.length === 0 ? (
              <p className="text-xs text-fg-subtle italic py-1">
                No out-of-pocket or statutory reimbursements added.
              </p>
            ) : (
              <div className="space-y-2.5">
                {expenses.map((item, idx) => (
                  <div key={item.id} className="space-y-1.5 pb-2 border-b border-line/50 last:border-b-0 last:pb-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-2xs text-fg-subtle font-mono w-4 shrink-0 text-center">
                        {idx + 1}
                      </span>
                      <select
                        aria-label="Reimbursement template"
                        value={expenseTemplates.find((t) => t.description === item.description)?.id || ''}
                        onChange={(e) => handleApplyExpenseTemplate(item.id, e.target.value)}
                        className="h-7 rounded-[6px] border border-line-strong bg-surface px-1.5 text-xs text-fg focus:outline-none focus:ring-2 focus:ring-accent/30 max-w-[145px] shrink-0"
                      >
                        <option value="">Template…</option>
                        {expenseTemplates.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.label}
                          </option>
                        ))}
                      </select>
                      <Input
                        placeholder="E.g. Late fee - August / Challan"
                        value={item.description}
                        onChange={(e) => handleUpdateExpense(item.id, 'description', e.target.value)}
                        className="h-7 text-xs flex-1 min-w-0"
                      />
                    </div>
                    <div className="flex items-center justify-end gap-1.5 pl-5">
                      <div className="relative w-24 shrink-0">
                        <span className="absolute left-2 top-1 text-xs text-fg-subtle">₹</span>
                        <DecimalInput
                          value={item.amount || 0}
                          onValueChange={(next) => handleUpdateExpense(item.id, 'amount', next)}
                          className="h-7 text-xs pl-5 text-right font-medium num"
                        />
                      </div>
                      <IconButton
                        icon={Trash2}
                        label="Remove expense"
                        size="sm"
                        onClick={() => handleRemoveExpense(item.id)}
                        className="text-fg-subtle hover:text-danger shrink-0"
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}

            {expenses.length > 0 && (
              <div className="flex justify-between items-center pt-2 border-t border-line text-xs font-medium">
                <span className="text-fg-subtle">Reimbursements Subtotal</span>
                <span className="num font-semibold text-fg">{formatINR(expensesTotal)}</span>
              </div>
            )}
          </div>

          {/* Balances, advance and PDF folder */}
          <div className="p-4 rounded-lg bg-surface border border-line space-y-3.5 shadow-2xs">
            <span className="text-xs font-semibold uppercase tracking-wider text-fg-subtle block">
              Balances and advance
            </span>

            {/* Outstanding Balance Checkbox */}
            <div className="p-2.5 rounded-md border border-line bg-subtle/50 space-y-1.5">
              <label className="flex items-center gap-2 text-xs font-medium text-fg cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={includeOutstanding}
                  onChange={(e) => handleToggleOutstanding(e.target.checked)}
                  className="rounded text-accent focus:ring-accent w-4 h-4"
                />
                <span>Include previous outstanding balance</span>
              </label>

              {includeOutstanding && (
                <div className="flex items-center justify-between pl-6 pt-1">
                  <span className="text-2xs text-fg-subtle">Current account balance:</span>
                  <div className="flex items-center gap-1.5">
                    <span className="text-2xs text-fg-subtle">₹</span>
                    <DecimalInput
                      plain
                      value={debtorBalance || 0}
                      onValueChange={setDebtorBalance}
                      className="w-24 h-6 text-xs px-2 text-right rounded border border-line bg-surface num font-medium"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Advance Received */}
            <div className="flex items-center justify-between gap-3">
              <label className="text-xs font-medium text-fg">Advance Received (Less)</label>
              <div className="relative w-32">
                <span className="absolute left-2.5 top-1.5 text-xs text-fg-subtle">₹</span>
                <DecimalInput
                  value={advanceReceived || 0}
                  onValueChange={setAdvanceReceived}
                  className="h-8 text-xs pl-6 text-right num font-medium"
                />
              </div>
            </div>

            {/* Spot Payment (Paid Now) */}
            <div className="p-2.5 rounded-md border border-line bg-subtle/40 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-fg">Payment settlement</span>
                <Segmented
                  size="sm"
                  value={settlementMode}
                  onChange={(v) => {
                    setSettlementMode(v);
                    if (v === 'partial' && partialSpotAmount <= 0) {
                      setPartialSpotAmount(fullSpotCap);
                    }
                  }}
                  options={[
                    { value: 'credit', label: 'Credit' },
                    { value: 'full', label: 'Paid on Spot' },
                    { value: 'partial', label: 'Partial' },
                  ]}
                />
              </div>

              {settlementMode !== 'credit' && (
                <div className="grid grid-cols-2 gap-2 pt-1">
                  {settlementMode === 'partial' ? (
                    <div className="col-span-2 flex items-center justify-between gap-3">
                      <label className="text-xs text-fg-muted">Amount paid now</label>
                      <div className="relative w-32">
                        <span className="absolute left-2.5 top-1.5 text-xs text-fg-subtle">₹</span>
                        <DecimalInput
                          value={partialSpotAmount || 0}
                          onValueChange={setPartialSpotAmount}
                          className="h-7 text-xs pl-6 text-right num font-medium"
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="col-span-2 flex items-center justify-between text-xs text-success font-medium">
                      <span>Full spot receipt</span>
                      <span className="num">{formatINR(spotPaidAmount)}</span>
                    </div>
                  )}

                  <div>
                    <label className="text-2xs text-fg-subtle block mb-1">Mode</label>
                    <Select
                      value={spotPayMode}
                      onChange={(e) => setSpotPayMode(e.target.value)}
                      className="h-7 text-xs"
                    >
                      <option value="UPI">UPI</option>
                      <option value="Bank transfer">Bank transfer</option>
                      <option value="Cash">Cash</option>
                      <option value="Cheque">Cheque</option>
                    </Select>
                  </div>

                  {spotPayMode !== 'Cash' && (
                    <div>
                      <label className="text-2xs text-fg-subtle block mb-1">Landed in Bank</label>
                      <Select
                        value={spotBankAccount}
                        onChange={(e) => setSpotBankAccount(e.target.value as any)}
                        className="h-7 text-xs"
                      >
                        <option value="Office BOB">Office BOB</option>
                        <option value="Office IDFC">Office IDFC</option>
                        <option value="Shameer HDFC">Shameer HDFC</option>
                      </Select>
                    </div>
                  )}

                  <div className={spotPayMode === 'Cash' ? 'col-span-1' : 'col-span-2'}>
                    <label className="text-2xs text-fg-subtle block mb-1">UTR / Reference</label>
                    <Input
                      placeholder={spotPayMode === 'Cash' ? 'Receipt / note' : 'UTR / transaction no.'}
                      value={spotPayRef}
                      onChange={(e) => setSpotPayRef(e.target.value)}
                      className="h-7 text-xs"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Folder for invoice PDFs */}
            {folderAvailable && (
              <div className="p-2.5 rounded-md border border-line bg-subtle space-y-1.5">
                {folder ? (
                  <>
                    <label className="flex items-center gap-2 text-xs font-medium text-fg cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={folderOnSave}
                        onChange={(e) => setFolderOnSave(e.target.checked)}
                        className="rounded text-accent focus:ring-accent w-4 h-4"
                      />
                      <span className="min-w-0 break-words">Save the PDF in "{folder.name}" with the invoice</span>
                    </label>
                    <div className="flex items-center gap-1 pl-5">
                      <Button size="sm" variant="ghost" onClick={pickFolder}>
                        Change Folder
                      </Button>
                      <Button size="sm" variant="ghost" onClick={removeFolder}>
                        Stop Using
                      </Button>
                    </div>
                  </>
                ) : (
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-xs text-fg-muted">Keep every invoice PDF in one folder on this computer.</p>
                    <Button size="sm" variant="secondary" icon={FolderDown} onClick={pickFolder}>
                      Choose Folder
                    </Button>
                  </div>
                )}
              </div>
            )}

            {/* Net Amount Summary */}
            <div className="pt-3 border-t border-line space-y-1">
              {spotPaidAmount > 0 && (
                <div className="flex items-center justify-between text-xs text-success font-medium">
                  <span>Paid on Spot</span>
                  <span className="num">−{formatINR(spotPaidAmount)}</span>
                </div>
              )}
              <div className="flex items-center justify-between text-sm font-semibold">
                <span className="text-fg">{spotPaidAmount > 0 ? 'Balance Due' : 'Net Payable'}</span>
                <span className="num font-semibold text-accent text-base">{formatINR(netPayable)}</span>
              </div>
            </div>
          </div>
        </div>

        {/* =========================================================================
            RIGHT COLUMN: EXECUTIVE A4 DOCUMENT PREVIEW (Printed directly)
            ========================================================================= */}
        <div className="lg:col-span-7 p-6 sm:p-8 bg-subtle flex flex-col items-center justify-start overflow-y-auto overflow-x-auto max-h-[82vh] print:p-0 print:bg-white print:overflow-visible print:max-h-none print:block">
          {/* A4 sheet: printed and exported as PDF exactly as shown.
              Colours are fixed (not theme tokens) because this is a paper document. */}
          {(() => {
            const firm = {
              name: firmProfile?.legalName || 'Shameer & Associates',
              category: firmProfile?.category || DEFAULT_OFFICE_FIRM.subTitle,
              address: firmProfile?.address || DEFAULT_OFFICE_FIRM.address,
              email: firmProfile?.email || DEFAULT_OFFICE_FIRM.email,
              phone: firmProfile?.phone || DEFAULT_OFFICE_FIRM.phone,
              gstin: firmProfile?.gstin || '',
              pan: firmProfile?.pan || '',
              bank: firmProfile?.bankName || DEFAULT_OFFICE_FIRM.bankName,
              branch: firmProfile?.branch || '',
              beneficiary: firmProfile?.beneficiaryName || DEFAULT_OFFICE_FIRM.beneficiaryName,
              account: firmProfile?.accountNumber || DEFAULT_OFFICE_FIRM.accountNumber,
              ifsc: firmProfile?.ifscCode || DEFAULT_OFFICE_FIRM.ifscCode,
              upi: firmProfile?.upiId || DEFAULT_OFFICE_FIRM.upiId,
            };
            const INK = '#0F172A';
            const MUTED = '#374151';
            const RULE = '#E2E8F0';
            const BRAND = '#1B365D';

            // Currency figures and amounts: clean proportional typography with tabular numerals (no typewriter slop)
            const numStyle: React.CSSProperties = {
              fontFamily: INVOICE_FONT_STACK,
              fontVariantNumeric: 'tabular-nums',
              fontFeatureSettings: '"tnum", "cv11"',
              letterSpacing: '-0.01em',
            };
            // Alphanumeric tax/banking codes (GSTIN, PAN, Bank A/C, IFSC, Invoice No, SAC)
            const identStyle: React.CSSProperties = {
              fontFamily: 'ui-monospace, "SF Mono", "Cascadia Code", "Segoe UI Mono", Menlo, Consolas, monospace',
              fontVariantNumeric: 'tabular-nums',
              letterSpacing: '0.03em',
            };
            // Dates and calendar metadata
            const dateStyle: React.CSSProperties = {
              fontFamily: INVOICE_FONT_STACK,
              fontVariantNumeric: 'tabular-nums',
              letterSpacing: '0.01em',
            };

            const label: React.CSSProperties = { fontSize: 10, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: MUTED };
            const showSac = [...services, ...expenses].some((s) => Boolean(s.sacCode?.trim()));
            const showMonth = [...services, ...expenses].some((s) => Boolean(s.month?.trim()));
            const cell: React.CSSProperties = { padding: '12px 0', borderBottom: `1px solid ${RULE}`, verticalAlign: 'top', fontSize: 12 };
            let n = 0;
            return (
              <div
                id="printable-invoice"
                className="printable-invoice-sheet shrink-0 w-full max-w-[680px] min-w-[540px] bg-white select-text shadow-sm print:min-w-0 print:max-w-none print:w-full"
                style={{
                  fontFamily: INVOICE_FONT_STACK,
                  color: INK,
                  fontSize: 12,
                  fontWeight: 500,
                  lineHeight: 1.6,
                  padding: '48px 52px 40px',
                  minHeight: 962,
                  display: 'flex',
                  flexDirection: 'column',
                  borderTop: `4px solid ${BRAND}`,
                  pageBreakInside: 'avoid',
                }}
              >
                {/* Letterhead */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 24 }}>
                  <img src="/logo-light.png" alt={firm.name} style={{ height: 52, width: 'auto', objectFit: 'contain' }} />
                  <div style={{ textAlign: 'right', fontSize: 11, color: MUTED, lineHeight: 1.6, fontWeight: 500 }}>
                    <div style={{ fontSize: 14.5, fontWeight: 700, color: INK, letterSpacing: '-0.01em' }}>{firm.name}</div>
                    <div>{firm.category}</div>
                    <div>{firm.address}</div>
                    <div style={numStyle}>{firm.phone}</div>
                    <div>{firm.email}</div>
                  </div>
                </div>

                {/* Title and invoice facts */}
                <div style={{ marginTop: 38, display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 24 }}>
                  <div>
                    <div style={{ fontSize: 26, fontWeight: 700, letterSpacing: '-0.02em', color: BRAND }}>Invoice</div>
                    <div style={{ ...label, marginTop: 4 }}>Original for recipient</div>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'auto auto', columnGap: 20, rowGap: 5, fontSize: 11.5 }}>
                    <span style={{ color: MUTED, fontWeight: 600 }}>Invoice no.</span>
                    <span style={{ ...numStyle, fontWeight: 700, textAlign: 'right', color: INK }}>{invoiceNumber}</span>
                    <span style={{ color: MUTED, fontWeight: 600 }}>Date of issue</span>
                    <span style={{ ...dateStyle, fontWeight: 600, textAlign: 'right', color: INK }}>{formattedDate}</span>
                    {firm.gstin && (
                      <>
                        <span style={{ color: MUTED, fontWeight: 600 }}>Our GSTIN</span>
                        <span style={{ ...numStyle, fontWeight: 600, textAlign: 'right', color: INK }}>{firm.gstin}</span>
                      </>
                    )}
                    {firm.pan && (
                      <>
                        <span style={{ color: MUTED, fontWeight: 600 }}>Our PAN</span>
                        <span style={{ ...numStyle, fontWeight: 600, textAlign: 'right', color: INK }}>{firm.pan}</span>
                      </>
                    )}
                  </div>
                </div>

                {/* Billed to */}
                <div style={{ marginTop: 28, padding: '18px 20px', background: '#F8FAFC', borderRadius: 6, display: 'flex', justifyContent: 'space-between', gap: 24, border: `1px solid ${RULE}` }}>
                  <div>
                    <div style={label}>Billed to</div>
                    <div style={{ fontSize: 14.5, fontWeight: 700, color: INK, marginTop: 6 }}>{clientName || 'Client name'}</div>
                    {phone && phone.trim() !== '+91' && <div style={{ ...numStyle, color: MUTED, fontWeight: 500, marginTop: 3, fontSize: 11.5 }}>{phone}</div>}
                  </div>
                  {gstin && (
                    <div style={{ textAlign: 'right' }}>
                      <div style={label}>GSTIN</div>
                      <div style={{ ...numStyle, fontWeight: 600, color: INK, marginTop: 6, fontSize: 12 }}>{gstin}</div>
                    </div>
                  )}
                </div>

                {/* Line items */}
                <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 32 }}>
                  <thead>
                    <tr>
                      <th style={{ ...label, textAlign: 'left', width: 32, paddingBottom: 10, borderBottom: `2px solid ${INK}` }}>#</th>
                      <th style={{ ...label, textAlign: 'left', paddingBottom: 10, borderBottom: `2px solid ${INK}` }}>Description</th>
                      {showMonth && <th style={{ ...label, textAlign: 'left', width: 92, paddingBottom: 10, borderBottom: `2px solid ${INK}` }}>Period</th>}
                      {showSac && <th style={{ ...label, textAlign: 'left', width: 76, paddingBottom: 10, borderBottom: `2px solid ${INK}` }}>SAC</th>}
                      <th style={{ ...label, textAlign: 'right', width: 130, paddingBottom: 10, borderBottom: `2px solid ${INK}` }}>Amount (₹)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {services.map((item) => (
                      <tr key={item.id}>
                        <td style={{ ...cell, ...numStyle, color: MUTED, fontWeight: 600 }}>{String(++n).padStart(2, '0')}</td>
                        <td style={{ ...cell, fontWeight: 600, paddingRight: 16, color: INK }}>{item.description || '—'}</td>
                        {showMonth && <td style={{ ...cell, ...numStyle, color: MUTED, fontWeight: 500 }}>{item.month || ''}</td>}
                        {showSac && <td style={{ ...cell, ...numStyle, color: MUTED, fontWeight: 500 }}>{item.sacCode || ''}</td>}
                        <td style={{ ...cell, ...numStyle, textAlign: 'right', fontWeight: 600, color: INK, fontSize: 12.5 }}>{item.amount > 0 ? formatINR(item.amount) : '—'}</td>
                      </tr>
                    ))}
                    {expenses.length > 0 && (
                      <tr>
                        <td />
                        <td colSpan={2 + (showMonth ? 1 : 0) + (showSac ? 1 : 0)} style={{ ...label, paddingTop: 18, paddingBottom: 6 }}>Reimbursement expenses :</td>
                      </tr>
                    )}
                    {expenses.map((item) => (
                      <tr key={item.id}>
                        <td style={cell} />
                        <td style={{ ...cell, fontWeight: 600, paddingRight: 16, color: INK }}>{item.description || '—'}</td>
                        {showMonth && <td style={{ ...cell, ...numStyle, color: MUTED, fontWeight: 500 }}>{item.month || ''}</td>}
                        {showSac && <td style={{ ...cell, ...numStyle, color: MUTED, fontWeight: 500 }}>{item.sacCode || ''}</td>}
                        <td style={{ ...cell, ...numStyle, textAlign: 'right', fontWeight: 600, color: INK, fontSize: 12.5 }}>{item.amount > 0 ? formatINR(item.amount) : '—'}</td>
                      </tr>
                    ))}
                    {includeOutstanding && debtorBalance > 0 && (
                      <tr>
                        <td style={cell} />
                        <td style={{ ...cell, fontWeight: 600, paddingRight: 16, color: INK }}>Outstanding as on {formattedDate}</td>
                        {showMonth && <td style={cell} />}
                        {showSac && <td style={cell} />}
                        <td style={{ ...cell, ...numStyle, textAlign: 'right', fontWeight: 600, color: INK, fontSize: 12.5 }}>{formatINR(debtorBalance)}</td>
                      </tr>
                    )}
                  </tbody>
                </table>

                {/* Totals */}
                <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 18 }}>
                  <div style={{ width: 300 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', color: MUTED, fontWeight: 500 }}>
                      <span style={{ fontWeight: 600 }}>Subtotal</span>
                      <span style={{ ...numStyle, fontWeight: 600, color: INK, fontSize: 12.5 }}>{formatINR(grossTotal)}</span>
                    </div>
                    {advanceReceived > 0 && (
                      <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', color: MUTED, fontWeight: 500 }}>
                        <span style={{ fontWeight: 600 }}>Less: advance received</span>
                        <span style={{ ...numStyle, fontWeight: 600, color: INK, fontSize: 12.5 }}>−{formatINR(advanceReceived)}</span>
                      </div>
                    )}
                    {spotPaidAmount > 0 && (
                      <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', color: '#15803D', fontWeight: 500 }}>
                        <span style={{ fontWeight: 600 }}>Less: paid on spot ({spotPayMode})</span>
                        <span style={{ ...numStyle, fontWeight: 600, fontSize: 12.5 }}>−{formatINR(spotPaidAmount)}</span>
                      </div>
                    )}
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginTop: 8, padding: '12px 0', borderTop: `2px solid ${INK}` }}>
                      <span style={{ fontWeight: 700, fontSize: 13, color: INK }}>{spotPaidAmount > 0 ? 'Balance due' : 'Amount payable'}</span>
                      <span style={{ ...numStyle, fontSize: 20, fontWeight: 700, color: BRAND, letterSpacing: '-0.02em' }}>{formatINR(netPayable)}</span>
                    </div>
                  </div>
                </div>
                <div style={{ marginTop: 6, fontSize: 11, color: MUTED, textAlign: 'right', fontWeight: 500 }}>
                  <span style={{ fontStyle: 'italic', fontFamily: INVOICE_FONT_STACK }}>{amountInWords}</span>
                </div>

                <div style={{ flex: 1 }} />

                {/* Payment details and signature */}
                <div style={{ marginTop: 40, paddingTop: 22, borderTop: `1px solid ${RULE}`, display: 'grid', gridTemplateColumns: '1fr auto', gap: 32, alignItems: 'end' }}>
                  <div>
                    <div style={label}>Payment details</div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'max-content 1fr', columnGap: 16, whiteSpace: 'nowrap', rowGap: 4, marginTop: 8, fontSize: 11.5, fontWeight: 500 }}>
                      <span style={{ color: MUTED, fontWeight: 600 }}>Account name</span>
                      <span style={{ fontWeight: 600, color: INK }}>{firm.beneficiary}</span>
                      <span style={{ color: MUTED, fontWeight: 600 }}>Bank</span>
                      <span style={{ color: INK, fontWeight: 500 }}>{firm.bank}{firm.branch ? `, ${firm.branch}` : ''}</span>
                      <span style={{ color: MUTED, fontWeight: 600 }}>Account no.</span>
                      <span style={{ ...numStyle, fontWeight: 500, color: INK }}>{firm.account}</span>
                      <span style={{ color: MUTED, fontWeight: 600 }}>IFSC</span>
                      <span style={{ ...numStyle, fontWeight: 500, color: INK }}>{firm.ifsc}</span>
                      {firm.upi && (
                        <>
                          <span style={{ color: MUTED, fontWeight: 600 }}>UPI</span>
                          <span style={{ ...numStyle, fontWeight: 500, color: INK }}>{firm.upi}</span>
                        </>
                      )}
                    </div>
                  </div>
                  <div style={{ textAlign: 'right', minWidth: 190 }}>
                    <div style={{ fontSize: 11, color: MUTED, fontWeight: 600 }}>For {firm.name}</div>
                    <div style={{ height: 48 }} />
                    <div style={{ borderTop: `1.5px solid ${INK}`, paddingTop: 6 }}>
                      <div style={{ fontWeight: 700, fontSize: 12, color: INK }}>Shameer V M</div>
                      <div style={{ fontSize: 10.5, color: MUTED, fontWeight: 600 }}>Authorised signatory</div>
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}
        </div>
      </div>

      <SelectRecipientModal
        isOpen={!!recipientPickerAction}
        onClose={() => setRecipientPickerAction(null)}
        clientName={clientName}
        options={phoneOptions}
        onSelect={(opt) => {
          if (recipientPickerAction === 'pdf') {
            handleShareWhatsAppPdf(false, opt.phone);
          } else if (recipientPickerAction === 'text') {
            handleShareWhatsApp(false, opt.phone);
          }
          setRecipientPickerAction(null);
        }}
        onSendToGroup={() => {
          if (recipientPickerAction === 'pdf') {
            handleShareWhatsAppPdf(true);
          } else if (recipientPickerAction === 'text') {
            handleShareWhatsApp(true);
          }
          setRecipientPickerAction(null);
        }}
      />
      {isAddClientOpen && onAddClient && (
        <NewClientModal
          isOpen={isAddClientOpen}
          onClose={() => setIsAddClientOpen(false)}
          staffList={staffList}
          entityTypes={entityTypes}
          nextClientCode={`C-${String(
            clients.reduce((max, c) => {
              const m = /^C-(\d+)$/i.exec((c.clientCode || '').trim());
              return m ? Math.max(max, parseInt(m[1], 10)) : max;
            }, 0) + 1
          ).padStart(3, '0')}`}
          onAddClient={async (newClient, initialOutstanding) => {
            const saved = await onAddClient(newClient, initialOutstanding);
            const finalClient = saved || newClient;
            setSelectedClientId(finalClient.id);
            setClientName(finalClient.tradeName || finalClient.name);
            setGstin(finalClient.gstin || '');
            setPhone(finalClient.phone || '');
            setCity(finalClient.city || '');
            if (initialOutstanding && initialOutstanding > 0) {
              loadBalance(initialOutstanding);
              setIncludeOutstanding(true);
            }
            setIsAddClientOpen(false);
          }}
        />
      )}
    </Modal>
  );
};

export type UserRole = 'admin' | 'employee';
export type AccountStatus = 'Active' | 'Inactive';

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  designation: string;
  phone: string;
  status: AccountStatus;
  joinedDate: string;
  assignedClientsCount: number;
  assignedTasksCount: number;
  completedThisMonth: number;
  canEditPayments: boolean;
  canAccessFinancials: boolean;
  initials?: string;
  /** Supabase Auth user id linked to this profile. */
  authUserId?: string | null;
}

export interface ActivityLog {
  id: string;
  timestamp: string;
  /** Raw ISO-8601 timestamp used for month/date grouping and 6-month retention. */
  rawTimestamp?: string;
  userName: string;
  userRole: UserRole;
  action: string;
  details: string;
  clientName?: string;
  category: 'Filing' | 'Payment' | 'Account' | 'Task' | 'Client' | 'Security';
}

export type WorkPriority = 'High' | 'Medium' | 'Normal';
export type FilingStatus = 'Docs Pending' | 'In Progress' | 'Draft Ready' | 'Filed' | 'Overdue' | 'Under Review' | 'Completed';
export type TaskCategory = 'monthly' | 'quarterly' | 'annual' | 'weekly' | 'other';
export type ITRStatus = 'Docs Pending' | '26AS Reconciled' | 'Draft Computation' | 'Client Confirmed' | 'Filed & e-Verified';
export type EntityType = 'Private Limited' | 'LLP' | 'Partnership' | 'Proprietorship' | 'Individual' | 'Trust' | 'Societies';
export type DebtAgingBucket = '0-30 Days' | '31-60 Days' | '61-90 Days' | '90+ Days';
export type DebtStatus = 'Pending' | 'Partially Paid' | 'Overdue' | 'Cleared' | 'Advance';

export type TicketPriority = 'Urgent' | 'High' | 'Medium' | 'Normal' | 'Low';
export type TicketStatus = 'Unassigned' | 'In Progress' | 'Waiting on Client' | 'Resolved';
export type TicketCategory = 
  | 'GST & Return Query' 
  | 'Income Tax Notice' 
  | 'Bank Loan / Computation' 
  | 'Accounting & Books' 
  | 'DSC & Portal Access' 
  | 'General Inquiry';

export interface StaffMember {
  id: string;
  name: string;
  role: string;
  initials: string;
  email: string;
  phone: string;
  assignedRecurringCount: number;
  assignedITRCount: number;
  completedThisMonth: number;
  activeTicketsCount?: number;
}

export interface Client {
  id: string;
  clientCode: string;
  name: string;
  tradeName: string;
  entityType: EntityType;
  gstin: string;
  pan: string;
  contactPerson: string;
  phone: string;
  partnerName?: string;
  partnerPhone?: string;
  secondaryPhone?: string;
  email: string;
  isRecurringGST: boolean;
  isRecurringStatutory: boolean;
  assignedStaffId: string;
  monthlyAuditFee: number;
  city: string;
  oneDriveFolderUrl: string;
  status: 'Active' | 'Archived' | 'On Hold';
  gstUsername?: string;
  gstPassword?: string;
  itUsername?: string;
  itPassword?: string;
  tracesPassword?: string;
}

export interface MonthlyTask {
  id: string;
  clientId: string;
  clientName: string;
  tradeName: string;
  gstin: string;
  filingType: 'GSTR-1' | 'GSTR-3B' | 'CMP-08' | 'Statutory Audit' | 'TDS Payment' | 'PF/ESI' | string;
  period: string; // e.g. "October 2026"
  assignedStaffId: string;
  status: FilingStatus;
  dueDate: string; // e.g. "2026-11-11"
  daysRemaining: number;
  arnNumber?: string;
  taxPayable?: number;
  turnoverReported?: number;
  lastUpdated: string;
  phone: string;
  notes?: string;
  docsReceived: boolean;
  category?: TaskCategory;
  assignmentTitle?: string; // For "Other Assignments" (e.g. "Share Transfer")
  financialYear?: string;   // e.g. "2021-22", "2026-27"
  estimatedFee?: number;
  isBilled?: boolean;
  invoiceNumber?: string;
  /** Set by hand; blank means normal. */
  priority?: WorkPriority;
  /** ISO date the return was marked filed. */
  filedDate?: string;
}

export interface ITRFiling {
  id: string;
  clientId: string;
  clientName: string;
  pan: string;
  entityType: EntityType;
  itrForm: 'ITR-1' | 'ITR-2' | 'ITR-3' | 'ITR-4' | 'ITR-5' | 'ITR-6' | 'ITR-7';
  assessmentYear: string; // "AY 2026-27"
  financialYear: string;  // "FY 2025-26"
  assignedStaffId: string;
  status: ITRStatus;
  dueDate: string;
  regime: 'New Regime (115BAC)' | 'Old Regime';
  taxLiabilityOrRefund: number; // positive = payable, negative = refund
  acknowledgmentNo?: string;
  lastActivity: string;
  phone: string;
  estimatedFee?: number;
  isBilled?: boolean;
  invoiceNumber?: string;
  priority?: WorkPriority;
  filedDate?: string;
  /** True when the row is a task shown in the annual list, not a saved ITR record. */
  fromTask?: boolean;
}

/** One month of a client's fee account. Closing = opening - received + billed. */
export interface DebtorMonth {
  /** Calendar month, 'YYYY-MM' (e.g. '2026-11'). */
  month: string;
  /** Balance brought forward at the start of the month. */
  opening: number;
  /** Payments received during the month. */
  received: number;
  /** Fees billed during the month. */
  billed: number;
}

export interface DebtorRecord {
  sNo: number;
  id: string;
  /** Optional link to `clients.id` so name/tradeName edits stay aligned. */
  clientId?: string;
  clientName: string;
  phone: string;
  entityType: EntityType | '';
  /** Staff member responsible for follow-up; empty when not assigned. */
  assignedStaff: string;
  /** Monthly history, oldest first. The last entry is the current month. */
  months: DebtorMonth[];
  /** Closing balance of the latest month. Negative = advance received. */
  currentBalance: number;
  status: DebtStatus;
  agingBucket: DebtAgingBucket;
  lastReminderSent?: string;
}

export interface OfficeBillingEntry {
  serialNo: number;
  date: string;
  clientId?: string;
  debtorId?: string;
  clientName: string;
  natureOfService: string;
  filingMonth?: string;
  professionalIncome: number;
  rcm?: number;
  taxAmount?: number;
  oopExpenses?: number;
  advanceReceived?: number;
  /** The part of the advance this invoice added to the client's balance; the rest was already there as a credit. */
  advanceBooked?: number;
  /** Earlier balance carried onto this invoice (shown on the invoice; already in the client's balance, so not billed again). */
  previousOutstanding?: number;
  /** Payments collected against this invoice (spot payment or later receipts). */
  receivedAmount?: number;
  billingStatus?: 'Billed' | 'Pending' | 'Partially Paid' | 'Received' | '';
  paymentMode?: string;
  bankAccount?: string;
  paymentRef?: string;
  paidDate?: string;
  user: string;
  invoiceNumber?: string;
  /** Register month the entry belongs to, 'YYYY-MM'. */
  period?: string;
  id?: string;
  lineItems?: Array<{
    id: string;
    description: string;
    amount: number;
    sacCode?: string;
    month?: string;
    itemType?: 'service' | 'expense';
  }>;
  /** OneDrive / SharePoint backup status and file link. */
  oneDriveSynced?: boolean;
  oneDriveUrl?: string;
  oneDriveSyncedAt?: string;
}

export type GSTPriorityLevel = 'overdue' | 'due-2-days' | 'upcoming' | 'filed';

export interface GSTComplianceItem {
  id: string;
  clientName: string;
  tradeName: string;
  gstin: string;
  returnType: 'GSTR-1' | 'GSTR-3B' | 'CMP-08' | 'IFF';
  filingMonth: string; // e.g. "October 2026"
  dueDate: string;
  daysRemaining: number;
  priorityLevel: GSTPriorityLevel;
  filingStatus: 'Overdue' | 'Due Soon' | 'In Progress' | 'Docs Pending' | 'Filed' | 'Draft Ready';
  assignedStaff: string; // Ameen, Susmi
  arnNumber?: string;
  filedDate?: string;
  phone: string;
  taxPayable?: number;
}

export interface StaffTicket {
  id: string;
  ticketNo: string; // e.g. "TK-1081"
  clientId: string;
  clientName: string;
  tradeName: string;
  callerName: string;
  callerPhone: string;
  callType: 'Inbound Phone Call' | 'WhatsApp Query' | 'Office Visit' | 'Email Inquiry';
  subject: string;
  description: string;
  category: TicketCategory;
  priority: TicketPriority;
  status: TicketStatus;
  loggedByStaffId: string;
  loggedAt: string;
  assignedStaffId: string | null;
  assignedAt?: string;
  resolvedAt?: string;
  resolutionNotes?: string;
}

export type CredentialCategory = 'income-tax' | 'gst' | 'mca' | 'traces' | 'epf-esi' | 'other' | 'dsc';

/** A saved portal login. The password itself is never part of this record. */
export interface PortalCredential {
  id: string;
  category: CredentialCategory;
  clientId?: string;
  clientName: string;
  /** Portal or purpose, for logins that are not one of the standard portals. */
  label: string;
  username: string;
  registeredMobile: string;
  registeredEmail: string;
  hasPassword: boolean;
  hasNotes: boolean;
  updatedBy: string;
  updatedAt: string;
  passwordUpdatedAt?: string;
}

export interface CredentialInput {
  id?: string;
  category: CredentialCategory;
  clientId?: string;
  clientName: string;
  label: string;
  username: string;
  registeredMobile: string;
  registeredEmail: string;
  /** Left out when unchanged. */
  password?: string;
  /** Left out when unchanged. */
  notes?: string;
}

export interface CredentialAccess {
  id: string;
  at: string;
  userName: string;
  action: string;
  clientName: string;
  category: string;
}

export type DscTagColour = 'Red' | 'Orange' | 'Yellow' | 'Green' | 'Blue' | 'Purple' | 'Pink' | 'Brown' | 'Black' | 'White' | '';
export type DscLocation = 'In office' | 'With client' | 'With staff';

/** A digital signature (USB token) kept for a client. */
export interface DscRecord {
  id: string;
  clientId?: string;
  clientName: string;
  holderName: string;
  holderPhone: string;
  holderPan: string;
  tokenType: string;
  tokenSerial: string;
  tagColour: DscTagColour;
  tagLabel: string;
  certificateType: string;
  issuedBy: string;
  validFrom: string;
  validTill: string;
  location: DscLocation;
  /** Who has it when it is not in the office. */
  heldBy: string;
  movedOn: string;
  notes: string;
  updatedAt?: string;
}

export interface CloudIntegration {
  supabase: {
    status: 'connected' | 'syncing' | 'error';
    url: string;
    lastSynced: string;
    tables: { name: string; count: number }[];
  };
  oneDrive: {
    status: 'connected' | 'syncing' | 'error';
    tenant: string;
    foldersMapped: number;
    lastSynced: string;
    storageUsedGb: number;
  };
}

export type MasterDataCategory =
  | 'monthly-gst'
  | 'annual-itr'
  | 'quarterly-tds'
  | 'tax-audit'
  | 'company-roc';

export type MasterDataCadence = 'monthly' | 'yearly';

export interface MasterPeriodValues {
  professionalFees: number;
  taxPayable: number;
  oopExpenses: number;
  currentOutstanding: number;
}

export interface MasterDataRecord {
  id: string;
  category: MasterDataCategory;
  clientName: string;
  legalConstitution: string;
  itrType?: string;
  username?: string;
  password?: string;
  email?: string;
  reference?: string;
  natureOfService?: string;
  /** Period key when this client became active (e.g. '2026-11' or 'FY 2026-27'). */
  effectiveFrom: string;
  /** Period key from which this client was removed (inclusive); undefined if active. */
  removedFrom?: string;
  /** Financial values keyed by period ('2026-11', 'FY 2026-27', etc.). */
  periodValues: Record<string, MasterPeriodValues>;
  updatedAt?: string;
}

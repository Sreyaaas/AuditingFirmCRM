import React, { useState, useMemo } from 'react';
import { ExternalLink, Copy, Check, MessageSquare, ReceiptText, Pencil, Eye, EyeOff, KeyRound, ShieldCheck } from 'lucide-react';
import { Client, MonthlyTask, ITRFiling, StaffMember, StaffTicket, DebtorRecord, OfficeBillingEntry, PortalCredential } from '../types/crm';
import { CREDENTIAL_TABS, credentialLabel } from '../utils/credentials';
import { CopyText, PasswordCell } from './PasswordCell';
import { useFeeAccess } from '../utils/feeAccess';
import { FIRM_ONEDRIVE_ROOT_URL } from '../services/firmConfigService';
import { Avatar, Badge, Button, DescriptionList, EmptyState, Modal, SearchInput, Segmented, Tabs, cn, formatDate, formatINR, statusTone } from './ui';
import { getClientPhoneOptions, cleanWhatsAppPhone, PhoneRecipientOption } from '../utils/whatsapp';
import { SelectRecipientModal } from './SelectRecipientModal';
import { ReceivePaymentModal } from './ReceivePaymentModal';
import { billingMatchesParty, invoiceBalanceDueOf, invoicePaidOf, invoiceTotalOf } from '../utils/debtors';

interface ClientDetailDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  client: Client | null;
  task?: MonthlyTask | null;
  itrFiling?: ITRFiling | null;
  debtor?: DebtorRecord | null;
  staff?: StaffMember | null;
  tickets?: StaffTicket[];
  staffList?: StaffMember[];
  billings?: OfficeBillingEntry[];
  credentials?: PortalCredential[];
  canEditFees?: boolean;
  onOpenWhatsApp: (taskOrItrOrClient: any, targetPhone?: string, forceGroup?: boolean) => void;
  onGenerateInvoice?: (client: Client) => void;
  onViewInvoice?: (billing: OfficeBillingEntry) => void;
  onEditClient?: (client: Client) => void;
  onRecordDebtorPayment?: (
    debtorId: string,
    amount: number,
    mode?: string,
    reference?: string,
    bankAccount?: string
  ) => void | Promise<void>;
  onReceiveInvoicePayment?: (
    invoice: OfficeBillingEntry,
    amount: number,
    mode: string,
    reference?: string,
    bankAccount?: string
  ) => void | Promise<void>;
}

const formatLocation = (city?: string, state = 'Kerala') => {
  const c = (city || '').trim();
  const s = (state || 'Kerala').trim();
  if (!c || c.toLowerCase() === s.toLowerCase()) return s;
  return `${c}, ${s}`;
};


export const ClientDetailDrawer: React.FC<ClientDetailDrawerProps> = ({
  isOpen,
  onClose,
  client,
  task,
  itrFiling,
  debtor,
  staff,
  tickets = [],
  staffList = [],
  billings = [],
  credentials = [],
  canEditFees = false,
  onOpenWhatsApp,
  onGenerateInvoice,
  onViewInvoice,
  onEditClient,
  onRecordDebtorPayment,
  onReceiveInvoicePayment,
}) => {
  const showFees = useFeeAccess();
  const [activeTab, setActiveTab] = useState<'profile' | 'compliance' | 'billings' | 'onedrive' | 'tickets'>('profile');
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [isRecipientPickerOpen, setIsRecipientPickerOpen] = useState(false);
  const [paymentTarget, setPaymentTarget] = useState<OfficeBillingEntry | null>(null);
  const [payDebtorAccount, setPayDebtorAccount] = useState(false);

  React.useEffect(() => {
    setActiveTab('profile');
  }, [client?.id, isOpen]);

  const phoneOptions = useMemo(() => {
    return getClientPhoneOptions(client);
  }, [client]);

  const handleWhatsAppFooterClick = () => {
    if (phoneOptions.length > 1) {
      setIsRecipientPickerOpen(true);
    } else {
      onOpenWhatsApp(task || itrFiling || client, phoneOptions[0]?.phone);
    }
  };

  if (!isOpen || !client) return null;

  const names = [client.tradeName, client.name].map((n) => (n || '').trim().toLowerCase()).filter(Boolean);
  const logins = credentials.filter((c) => (c.clientId ? c.clientId === client.id : names.includes(c.clientName.trim().toLowerCase())));

  const clientTickets = tickets.filter((t) => t.clientId === client.id);

  const clientBillings = (billings || []).filter((b) => billingMatchesParty(b, { client, debtor }));

  const totalBilled = clientBillings.reduce((sum, b) => sum + invoiceTotalOf(b), 0);
  const totalReceived = clientBillings.reduce(
    (sum, b) => sum + Math.min(invoiceTotalOf(b), (Number(b.advanceReceived) || 0) + invoicePaidOf(b)),
    0
  );
  const totalPending = debtor ? debtor.currentBalance : Math.max(0, totalBilled - totalReceived);

  const getStaff = (id: string | null) => {
    if (!id) return null;
    return staffList.find((s) => s.id === id);
  };

  const handleCopy = (text: string, fieldName: string) => {
    navigator.clipboard.writeText(text);
    setCopiedField(fieldName);
    setTimeout(() => setCopiedField(null), 2000);
  };




  const CopyValue: React.FC<{ label: string; value: string; field: string }> = ({ label, value, field }) => (
    <div className="group min-w-0">
      <dt className="eyebrow">{label}</dt>
      <dd className="mt-1 flex items-center gap-1.5">
        <span className="ident text-sm text-fg">{value || '—'}</span>
        {value && (
          <button
            onClick={() => handleCopy(value, field)}
            className="text-fg-faint hover:text-fg opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity"
            title={`Copy ${label}`}
            aria-label={`Copy ${label}`}
          >
            {copiedField === field ? <Check className="w-3.5 h-3.5 text-success" /> : <Copy className="w-3.5 h-3.5" />}
          </button>
        )}
      </dd>
    </div>
  );

  const SectionTitle: React.FC<{ children: React.ReactNode; right?: React.ReactNode }> = ({ children, right }) => (
    <div className="flex items-center justify-between mb-3">
      <span className="eyebrow">{children}</span>
      {right}
    </div>
  );

  const hasBalance = !!debtor && debtor.currentBalance > 0;

  return (
    <>
      <Modal
      isOpen={isOpen}
      onClose={onClose}
      size="lg"
      backdropClassName="print:hidden"
      className="print:hidden"
      title={client.tradeName}
      description={
        <div className="flex flex-wrap items-center gap-1.5 mt-1">
          <Badge className="ident">{client.clientCode}</Badge>
          <Badge tone={client.isRecurringGST ? 'info' : 'neutral'}>{client.isRecurringGST ? 'Monthly GST' : 'Annual ITR'}</Badge>
          <span className="text-xs text-fg-subtle ml-0.5">
            {client.entityType} · {formatLocation(client.city)}
          </span>
          {onEditClient && (
            <button
              type="button"
              onClick={() => onEditClient(client)}
              className="inline-flex items-center gap-1 text-2xs text-fg-muted hover:text-fg hover:underline ml-1.5 font-medium cursor-pointer"
            >
              <Pencil className="w-3 h-3" />
              Edit
            </button>
          )}
        </div>
      }
      subheader={
        <Tabs
          className="border-b-0 -mb-px"
          value={activeTab}
          onChange={setActiveTab}
          options={[
            { value: 'profile', label: 'Profile' },
            { value: 'compliance', label: showFees ? 'Filings & fees' : 'Filings' },
            ...(showFees ? [{ value: 'billings' as const, label: 'Bill records', count: clientBillings.length || undefined }] : []),
            { value: 'onedrive', label: 'Documents' },
            { value: 'tickets', label: 'Calls', count: clientTickets.length || undefined },
          ]}
        />
      }
      bodyClassName="py-5"
      footer={
        <>
          <a
            href={client.oneDriveFolderUrl || FIRM_ONEDRIVE_ROOT_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="mr-auto inline-flex items-center gap-1.5 text-sm text-fg-muted hover:text-fg transition-colors"
          >
            OneDrive folder
            <ExternalLink className="w-3.5 h-3.5" strokeWidth={1.75} />
          </a>
          <Button variant="ghost" onClick={onClose}>
            Close
          </Button>
          {onEditClient && (
            <Button
              variant="secondary"
              icon={Pencil}
              onClick={() => onEditClient(client)}
            >
              Edit Client
            </Button>
          )}
          {onGenerateInvoice && (
            <Button
              variant="secondary"
              icon={ReceiptText}
              onClick={() => {
                onClose();
                onGenerateInvoice(client);
              }}
            >
              Generate Invoice
            </Button>
          )}
          {phoneOptions.length > 0 && (
            <Button variant="primary" icon={MessageSquare} onClick={handleWhatsAppFooterClick}>
              Message on WhatsApp
            </Button>
          )}
        </>
      }
    >
      {activeTab === 'profile' && (
        <div className="space-y-6">
          <section>
            <SectionTitle
              right={
                onEditClient && (
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={Pencil}
                    onClick={() => onEditClient(client)}
                    className="h-6 text-2xs px-2"
                  >
                    Edit Details
                  </Button>
                )
              }
            >
              Tax registration
            </SectionTitle>
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-4">
              <CopyValue label="GSTIN" value={client.gstin} field="gstin" />
              <CopyValue label="PAN" value={client.pan} field="pan" />
              <div>
                <dt className="eyebrow">Constitution</dt>
                <dd className="mt-1 text-sm text-fg">{client.entityType}</dd>
              </div>
              <div>
                <dt className="eyebrow">Location</dt>
                <dd className="mt-1 text-sm text-fg">{formatLocation(client.city)}, India</dd>
              </div>
            </dl>
          </section>

          <section className="pt-5 border-t border-line">
            <SectionTitle
              right={
                onEditClient && (
                  <button
                    type="button"
                    onClick={() => onEditClient(client)}
                    className="text-xs text-accent hover:underline font-medium"
                  >
                    Edit contacts
                  </button>
                )
              }
            >
              Contact & Partners
            </SectionTitle>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Primary Contact Card */}
              <div className="p-3 rounded-[6px] border border-line bg-surface flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between">
                    <span className="eyebrow">Primary contact</span>
                    <Badge tone="info">Primary</Badge>
                  </div>
                  <div className="mt-1.5 text-sm font-semibold text-fg">
                    {client.contactPerson || 'Primary Contact'}
                  </div>
                  <div className="mt-2 flex items-center justify-between text-xs font-mono text-fg-muted">
                    <span>{client.phone || '—'}</span>
                    {client.phone && (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleCopy(client.phone, 'phone_primary')}
                          className="text-fg-faint hover:text-fg p-1 rounded transition-colors cursor-pointer"
                          title="Copy phone"
                        >
                          {copiedField === 'phone_primary' ? (
                            <Check className="w-3.5 h-3.5 text-success" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenWhatsApp(task || client, client.phone)}
                          className="text-accent hover:text-accent/80 p-1 rounded transition-colors cursor-pointer"
                          title="WhatsApp Primary Contact"
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                  {client.email && (
                    <div className="mt-1.5 text-xs text-fg-subtle truncate">
                      {client.email}
                    </div>
                  )}
                </div>
              </div>

              {/* Partner / Director Contact Card */}
              {(client.partnerName || client.partnerPhone) && (
                <div className="p-3 rounded-[6px] border border-line bg-surface flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="eyebrow">Partner / Director</span>
                      <Badge tone="neutral">Partner</Badge>
                    </div>
                    <div className="mt-1.5 text-sm font-semibold text-fg">
                      {client.partnerName || 'Partner / Director'}
                    </div>
                    <div className="mt-2 flex items-center justify-between text-xs font-mono text-fg-muted">
                      <span>{client.partnerPhone || '—'}</span>
                      {client.partnerPhone && (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleCopy(client.partnerPhone || '', 'phone_partner')}
                            className="text-fg-faint hover:text-fg p-1 rounded transition-colors cursor-pointer"
                            title="Copy partner phone"
                          >
                            {copiedField === 'phone_partner' ? (
                              <Check className="w-3.5 h-3.5 text-success" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenWhatsApp(task || client, client.partnerPhone)}
                            className="text-accent hover:text-accent/80 p-1 rounded transition-colors cursor-pointer"
                            title="WhatsApp Partner"
                          >
                            <MessageSquare className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Secondary / Office Phone */}
              {client.secondaryPhone && (
                <div className="p-3 rounded-[6px] border border-line bg-surface flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="eyebrow">Office / Secondary</span>
                      <Badge tone="neutral">Office</Badge>
                    </div>
                    <div className="mt-2 flex items-center justify-between text-xs font-mono text-fg-muted">
                      <span>{client.secondaryPhone}</span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleCopy(client.secondaryPhone || '', 'phone_sec')}
                          className="text-fg-faint hover:text-fg p-1 rounded transition-colors cursor-pointer"
                          title="Copy office phone"
                        >
                          {copiedField === 'phone_sec' ? (
                            <Check className="w-3.5 h-3.5 text-success" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenWhatsApp(task || client, client.secondaryPhone)}
                          className="text-accent hover:text-accent/80 p-1 rounded transition-colors cursor-pointer"
                          title="WhatsApp Office Phone"
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </section>

          <section className="pt-5 border-t border-line">
            <SectionTitle
              right={
                onEditClient && (
                  <button
                    type="button"
                    onClick={() => onEditClient(client)}
                    className="text-xs text-accent hover:underline font-medium"
                  >
                    Edit credentials
                  </button>
                )
              }
            >
              Portal logins
            </SectionTitle>
            {logins.length === 0 ? (
              <p className="text-sm text-fg-subtle">No logins saved for this client. Add them in the Password Manager.</p>
            ) : (
              <div className="border border-line rounded-[6px] overflow-hidden">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Portal</th>
                      <th>Username</th>
                      <th>Password</th>
                    </tr>
                  </thead>
                  <tbody>
                    {logins.map((l) => {
                      const portal = CREDENTIAL_TABS.find((t) => t.id === l.category);
                      return (
                        <tr key={l.id}>
                          <td className="whitespace-nowrap">
                            {portal?.url ? (
                              <a href={portal.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 font-medium text-fg hover:text-accent" title={`Open the ${portal.label} site`}>
                                {portal.label}
                                <ExternalLink className="w-3 h-3 text-fg-subtle" />
                              </a>
                            ) : (
                              <span className="font-medium text-fg">{credentialLabel(l.category)}</span>
                            )}
                            {l.label && <span className="ml-2 text-xs text-fg-subtle">{l.label}</span>}
                          </td>
                          <td className="whitespace-nowrap">
                            <CopyText text={l.username} label="username" />
                          </td>
                          <td className="whitespace-nowrap">
                            <PasswordCell credential={l} name={`${client.tradeName} ${credentialLabel(l.category)}`} />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="pt-5 border-t border-line">
            <SectionTitle>{showFees ? 'Work & fees' : 'Work'}</SectionTitle>
            <dl className="grid grid-cols-1 sm:grid-cols-3 gap-x-6 gap-y-4">
              <div className="min-w-0">
                <dt className="eyebrow">Owner</dt>
                <dd className="mt-1 flex items-center gap-2">
                  {staff && <Avatar initials={staff.initials} seed={staff.name} size="xs" />}
                  <span className="text-sm text-fg">{staff?.name || '—'}</span>
                </dd>
                <dd className="text-xs text-fg-subtle mt-0.5 truncate">{staff?.role || 'Not assigned'}</dd>
              </div>
              {showFees && (<>
              <div>
                <dt className="eyebrow">Monthly fee</dt>
                <dd className="mt-1 num text-sm text-fg">{formatINR(client.monthlyAuditFee)}</dd>
                <dd className="text-xs text-fg-subtle mt-0.5">Per month</dd>
              </div>
              <div>
                <dt className="eyebrow">Outstanding</dt>
                <dd className="mt-1 flex items-center gap-2 flex-wrap">
                  {debtor ? (
                    <>
                      <span className="num text-sm font-medium text-fg">{formatINR(debtor.currentBalance)}</span>
                      {hasBalance ? (
                        <Badge tone="danger">{debtor.agingBucket || 'Overdue'}</Badge>
                      ) : (
                        <Badge tone="success">Cleared</Badge>
                      )}
                      {hasBalance && canEditFees && onRecordDebtorPayment && (
                        <button
                          type="button"
                          onClick={() => setPayDebtorAccount(true)}
                          className="text-xs text-accent hover:underline font-medium"
                        >
                          Receive Payment
                        </button>
                      )}
                    </>
                  ) : (
                    <span className="text-sm text-fg-faint">—</span>
                  )}
                </dd>
              </div>
              </>)}
            </dl>
          </section>

          {showFees && <section className="pt-5 border-t border-line">
            <SectionTitle
              right={
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveTab('billings')}
                    className="text-xs text-accent hover:underline font-medium"
                  >
                    View tab ({clientBillings.length})
                  </button>
                  {onGenerateInvoice && (
                    <Button
                      size="sm"
                      variant="secondary"
                      icon={ReceiptText}
                      onClick={() => {
                        onClose();
                        onGenerateInvoice(client);
                      }}
                      className="h-6 text-2xs px-2"
                    >
                      Generate Invoice
                    </Button>
                  )}
                </div>
              }
            >
              Bill records
            </SectionTitle>

            {clientBillings.length === 0 ? (
              <div className="py-3 px-3.5 rounded-[6px] border border-line bg-subtle/40 text-xs text-fg-subtle flex items-center justify-between">
                <span>No bills recorded for this client yet.</span>
                {onGenerateInvoice && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onGenerateInvoice(client);
                    }}
                    className="text-accent hover:underline font-medium text-xs"
                  >
                    + Create first bill
                  </button>
                )}
              </div>
            ) : (
              <div className="border border-line rounded-[6px] overflow-hidden bg-surface">
                <table className="w-full text-left text-xs">
                  <thead className="bg-subtle text-fg-subtle border-b border-line text-2xs uppercase tracking-wider">
                    <tr>
                      <th className="px-3 py-2 font-medium">Inv #</th>
                      <th className="px-3 py-2 font-medium">Date</th>
                      <th className="px-3 py-2 font-medium">Nature of Service</th>
                      <th className="px-3 py-2 font-medium text-right">Fee (₹)</th>
                      <th className="px-3 py-2 font-medium text-center">Status</th>
                      <th className="px-3 py-2 font-medium text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {clientBillings.map((b) => {
                      const invNo = b.invoiceNumber || `SA/${String(b.serialNo).padStart(4, '0')}`;
                      return (
                        <tr key={b.id || b.serialNo} className="hover:bg-hover transition-colors">
                          <td className="px-3 py-2 font-mono font-medium text-fg">{invNo}</td>
                          <td className="px-3 py-2 font-mono text-fg-muted">{formatDate(b.date)}</td>
                          <td className="px-3 py-2 text-fg truncate max-w-[220px]" title={b.natureOfService}>
                            {b.natureOfService}
                          </td>
                          <td className="px-3 py-2 num font-medium text-right text-fg">
                            {formatINR(b.professionalIncome)}
                          </td>
                          <td className="px-3 py-2 text-center">
                            <Badge
                              tone={
                                b.billingStatus === 'Received'
                                  ? 'success'
                                  : b.billingStatus === 'Partially Paid' || b.billingStatus === 'Pending'
                                  ? 'warning'
                                  : 'neutral'
                              }
                              dot
                            >
                              {b.billingStatus || 'Billed'}
                            </Badge>
                          </td>
                          <td className="px-3 py-2 text-right">
                            <div className="flex items-center justify-end gap-1">
                              {canEditFees && onReceiveInvoicePayment && invoiceBalanceDueOf(b) > 0 && (
                                <Button
                                  size="sm"
                                  variant="primary"
                                  className="h-6 text-2xs px-2"
                                  onClick={() => setPaymentTarget(b)}
                                >
                                  Receive
                                </Button>
                              )}
                              {onViewInvoice && (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="h-6 text-2xs px-2"
                                  onClick={() => {
                                    onClose();
                                    onViewInvoice(b);
                                  }}
                                >
                                  View
                                </Button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>}
        </div>
      )}

      {activeTab === 'billings' && (
        <div className="space-y-5">
          <div className="flex items-center justify-between">
            <div>
              <h4 className="text-sm font-semibold text-fg">Bill records & invoices</h4>
              <p className="text-xs text-fg-subtle mt-0.5">
                {clientBillings.length === 1 ? '1 invoice recorded' : `${clientBillings.length} invoices recorded`} for {client.tradeName}
              </p>
            </div>
            {onGenerateInvoice && (
              <Button
                size="sm"
                variant="primary"
                icon={ReceiptText}
                onClick={() => {
                  onClose();
                  onGenerateInvoice(client);
                }}
              >
                Generate Invoice
              </Button>
            )}
          </div>

          {clientBillings.length > 0 && (
            <div className="grid grid-cols-3 gap-3 p-3 rounded-lg border border-line bg-subtle/40">
              <div>
                <span className="text-2xs uppercase tracking-wider text-fg-subtle font-medium block">Total Invoiced</span>
                <span className="num text-sm font-semibold text-fg mt-0.5 block">{formatINR(totalBilled)}</span>
              </div>
              <div>
                <span className="text-2xs uppercase tracking-wider text-fg-subtle font-medium block">Total Settled</span>
                <span className="num text-sm font-semibold text-success mt-0.5 block">{formatINR(totalReceived)}</span>
              </div>
              <div>
                <span className="text-2xs uppercase tracking-wider text-fg-subtle font-medium block">Pending Balance</span>
                <span className={cn('num text-sm font-semibold mt-0.5 block', totalPending > 0 ? 'text-warning' : 'text-fg-muted')}>
                  {formatINR(totalPending)}
                </span>
              </div>
            </div>
          )}

          {clientBillings.length === 0 ? (
            <EmptyState
              icon={ReceiptText}
              title="No bills recorded yet"
              description={`No office tax invoices or bills have been generated for ${client.tradeName}.`}
              action={
                onGenerateInvoice && (
                  <Button
                    variant="primary"
                    icon={ReceiptText}
                    onClick={() => {
                      onClose();
                      onGenerateInvoice(client);
                    }}
                  >
                    Create First Invoice
                  </Button>
                )
              }
            />
          ) : (
            <div className="border border-line rounded-[6px] overflow-hidden bg-surface">
              <table className="w-full text-left text-xs">
                <thead className="bg-subtle text-fg-subtle border-b border-line text-2xs uppercase tracking-wider">
                  <tr>
                    <th className="px-3 py-2 font-medium">Inv #</th>
                    <th className="px-3 py-2 font-medium">Date</th>
                    <th className="px-3 py-2 font-medium">Nature of Service</th>
                    <th className="px-3 py-2 font-medium text-right">Fee (₹)</th>
                    <th className="px-3 py-2 font-medium text-right">OOP (₹)</th>
                    <th className="px-3 py-2 font-medium text-right">Total (₹)</th>
                    <th className="px-3 py-2 font-medium text-center">Status</th>
                    <th className="px-3 py-2 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {clientBillings.map((b) => {
                    const invNo = b.invoiceNumber || `SA/${String(b.serialNo).padStart(4, '0')}`;
                    const fee = Number(b.professionalIncome) || 0;
                    const oop = Number(b.oopExpenses) || 0;
                    const total = fee + oop;
                    return (
                      <tr key={b.id || b.serialNo} className="hover:bg-hover transition-colors">
                        <td className="px-3 py-2.5 font-mono font-medium text-fg">{invNo}</td>
                        <td className="px-3 py-2.5 font-mono text-fg-muted">{b.date ? formatDate(b.date) : '—'}</td>
                        <td className="px-3 py-2.5 text-fg truncate max-w-[200px]" title={b.natureOfService}>
                          {b.natureOfService || 'Professional fees'}
                        </td>
                        <td className="px-3 py-2.5 num font-medium text-right text-fg">
                          {formatINR(fee)}
                        </td>
                        <td className="px-3 py-2.5 num text-right text-fg-muted">
                          {oop ? formatINR(oop) : '—'}
                        </td>
                        <td className="px-3 py-2.5 num font-semibold text-right text-fg">
                          {formatINR(total)}
                        </td>
                        <td className="px-3 py-2.5 text-center">
                          <Badge
                            tone={
                              b.billingStatus === 'Received'
                                ? 'success'
                                : b.billingStatus === 'Partially Paid' || b.billingStatus === 'Pending'
                                ? 'warning'
                                : 'neutral'
                            }
                            dot
                          >
                            {b.billingStatus || 'Billed'}
                          </Badge>
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <div className="flex items-center justify-end gap-1">
                            {canEditFees && onReceiveInvoicePayment && invoiceBalanceDueOf(b) > 0 && (
                              <Button
                                size="sm"
                                variant="primary"
                                className="h-6 text-2xs px-2"
                                onClick={() => setPaymentTarget(b)}
                              >
                                Receive
                              </Button>
                            )}
                            {onViewInvoice && (
                              <Button
                                size="sm"
                                variant="secondary"
                                className="h-6 text-2xs px-2"
                                onClick={() => {
                                  onClose();
                                  onViewInvoice(b);
                                }}
                              >
                                View
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {activeTab === 'onedrive' && (
        <EmptyState
          title="Client documents & records"
          description="Returns, workings, portal filings, and statements are kept in the firm's OneDrive."
          action={
            <a href={client.oneDriveFolderUrl || FIRM_ONEDRIVE_ROOT_URL} target="_blank" rel="noopener noreferrer">
              <Button icon={ExternalLink}>Open in OneDrive</Button>
            </a>
          }
        />
      )}

      {activeTab === 'compliance' && (
        <div className="space-y-6">
          {task && (
            <section>
              <SectionTitle right={<Badge tone={statusTone(task.status)} dot>{task.status}</Badge>}>Current monthly filing</SectionTitle>
              <DescriptionList
                columns={2}
                className="sm:grid-cols-4"
                items={[
                  { label: 'Return', value: task.filingType },
                  { label: 'Period', value: task.period },
                  { label: 'Due', value: <span className="num">{formatDate(task.dueDate)}</span> },
                  { label: 'Tax payable', value: <span className="num">{formatINR(task.taxPayable)}</span> },
                ]}
              />
              {task.arnNumber && (
                <div className="mt-4 flex items-center justify-between h-9 px-3 rounded-md bg-subtle border border-line text-xs">
                  <span className="text-fg-subtle">Portal ARN</span>
                  <span className="ident text-fg">{task.arnNumber}</span>
                </div>
              )}
            </section>
          )}

          {itrFiling && (
            <section className={cn(task && 'pt-5 border-t border-line')}>
              <SectionTitle right={<Badge tone={statusTone(itrFiling.status)} dot>{itrFiling.status}</Badge>}>Income tax return</SectionTitle>
              <DescriptionList
                columns={2}
                className="sm:grid-cols-4"
                items={[
                  { label: 'Form', value: itrFiling.itrForm },
                  { label: 'Assessment year', value: <span className="num">{itrFiling.assessmentYear}</span> },
                  { label: 'Regime', value: itrFiling.regime },
                  {
                    label: itrFiling.taxLiabilityOrRefund < 0 ? 'Refund' : 'Tax payable',
                    value: <span className="num">{formatINR(Math.abs(itrFiling.taxLiabilityOrRefund))}</span>,
                  },
                ]}
              />
            </section>
          )}

          {debtor && (
            <section className={cn((task || itrFiling) && 'pt-5 border-t border-line')}>
              <SectionTitle
                right={
                  <div className="flex items-center gap-2">
                    <Badge tone={statusTone(debtor.status)} dot>{debtor.status}</Badge>
                    {onGenerateInvoice && (
                      <Button
                        size="sm"
                        variant="secondary"
                        icon={ReceiptText}
                        onClick={() => {
                          onClose();
                          onGenerateInvoice(client);
                        }}
                        className="h-6 text-2xs px-2"
                      >
                        Invoice
                      </Button>
                    )}
                  </div>
                }
              >
                Fees
              </SectionTitle>
              <DescriptionList
                columns={3}
                items={[
                  { label: 'Outstanding', value: <span className="num font-medium">{formatINR(debtor.currentBalance)}</span> },
                  { label: 'Ageing', value: debtor.agingBucket },
                  { label: 'Received this month', value: <span className="num">{formatINR(debtor.months[debtor.months.length - 1]?.received)}</span> },
                ]}
              />
            </section>
          )}

          {!task && !itrFiling && !debtor && <EmptyState title="No filings or fee records yet" />}
        </div>
      )}

      {activeTab === 'tickets' && (
        <div>
          {clientTickets.length === 0 ? (
            <EmptyState title="No calls logged" description="Inbound calls and follow-ups for this client will appear here." />
          ) : (
            <div className="divide-y divide-line">
              {clientTickets.map((t) => {
                const assignedTo = getStaff(t.assignedStaffId);
                return (
                  <div key={t.id} className="py-3.5 first:pt-0 last:pb-0">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="ident text-fg-subtle">{t.ticketNo}</span>
                        <span className="text-sm font-medium text-fg truncate">{t.subject}</span>
                      </div>
                      <Badge tone={statusTone(t.status)} dot>
                        {t.status}
                      </Badge>
                    </div>
                    <p className="text-sm text-fg-muted mt-1">{t.description}</p>
                    <div className="mt-1.5 text-xs text-fg-subtle">
                      {t.callerName} · Assigned to {assignedTo?.name || 'nobody yet'}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
      </Modal>

      <ReceivePaymentModal
        isOpen={!!paymentTarget || payDebtorAccount}
        onClose={() => {
          setPaymentTarget(null);
          setPayDebtorAccount(false);
        }}
        invoice={paymentTarget}
        debtor={payDebtorAccount ? debtor : null}
        onConfirm={async (inv, amount, mode, reference, bankAccount) => {
          await onReceiveInvoicePayment?.(inv, amount, mode, reference, bankAccount);
        }}
        onConfirmDebtor={async (deb, amount, mode, reference, bankAccount) => {
          await onRecordDebtorPayment?.(deb.id, amount, mode, reference, bankAccount);
        }}
      />

      <SelectRecipientModal
        isOpen={isRecipientPickerOpen}
        onClose={() => setIsRecipientPickerOpen(false)}
        clientName={client.tradeName || client.name}
        options={phoneOptions}
        onSelect={(opt) => {
          setIsRecipientPickerOpen(false);
          onOpenWhatsApp(task || itrFiling || client, opt.phone);
        }}
        onSendToGroup={() => {
          setIsRecipientPickerOpen(false);
          onOpenWhatsApp(task || itrFiling || client, undefined, true);
        }}
      />
    </>
  );
};

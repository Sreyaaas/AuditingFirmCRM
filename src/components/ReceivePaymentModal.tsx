import React, { useEffect, useRef, useState } from 'react';
import { Button, Field, Input, Modal, Select, formatINR } from './ui';
import { DebtorRecord, OfficeBillingEntry } from '../types/crm';
import { invoiceBalanceDueOf, invoicePaidOf, invoiceTotalOf } from '../utils/debtors';

interface ReceivePaymentModalProps {
  isOpen: boolean;
  onClose: () => void;
  invoice?: OfficeBillingEntry | null;
  debtor?: DebtorRecord | null;
  onConfirm?: (
    invoice: OfficeBillingEntry,
    amount: number,
    mode: string,
    reference?: string,
    bankAccount?: string
  ) => void | Promise<void>;
  onConfirmDebtor?: (
    debtor: DebtorRecord,
    amount: number,
    mode: string,
    reference?: string,
    bankAccount?: string
  ) => void | Promise<void>;
}

export const ReceivePaymentModal: React.FC<ReceivePaymentModalProps> = ({
  isOpen,
  onClose,
  invoice = null,
  debtor = null,
  onConfirm,
  onConfirmDebtor,
}) => {
  const [amountInput, setAmountInput] = useState('');
  const [paymentMode, setPaymentMode] = useState('UPI');
  const [bankAccount, setBankAccount] = useState<'Office BOB' | 'Office IDFC' | 'Shameer HDFC'>('Office BOB');
  const [reference, setReference] = useState('');
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  useEffect(() => {
    if (!isOpen) return;
    if (invoice) {
      const due = invoiceBalanceDueOf(invoice);
      setAmountInput(due > 0 ? String(due) : '');
      setPaymentMode(invoice.paymentMode || 'UPI');
      setBankAccount((invoice.bankAccount as any) || 'Office BOB');
      setReference('');
    } else if (debtor) {
      setAmountInput(debtor.currentBalance > 0 ? String(debtor.currentBalance) : '');
      setPaymentMode('UPI');
      setBankAccount('Office BOB');
      setReference('');
    }
  }, [isOpen, invoice, debtor]);

  if (!isOpen || (!invoice && !debtor)) return null;

  const total = invoice ? invoiceTotalOf(invoice) : debtor!.currentBalance;
  const alreadyPaid = invoice ? (Number(invoice.advanceReceived) || 0) + invoicePaidOf(invoice) : 0;
  const balanceDue = invoice ? invoiceBalanceDueOf(invoice) : debtor!.currentBalance;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const amount = parseFloat(amountInput);
    if (!(amount > 0) || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    try {
      const bank = paymentMode !== 'Cash' ? bankAccount : undefined;
      const ref = reference.trim() || undefined;
      if (invoice && onConfirm) {
        await onConfirm(invoice, amount, paymentMode, ref, bank);
      } else if (debtor && onConfirmDebtor) {
        await onConfirmDebtor(debtor, amount, paymentMode, ref, bank);
      }
      onClose();
    } catch (err: any) {
      console.error('Payment save error:', err);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const titleName = invoice ? invoice.clientName : debtor!.clientName;
  const subtitle = invoice
    ? `${titleName}${invoice.invoiceNumber ? ` · ${invoice.invoiceNumber}` : ''}`
    : `${titleName} · Account Balance`;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      size="sm"
      title="Receive Payment"
      description={subtitle}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="receive-invoice-payment-form" disabled={saving}>
            {saving ? 'Saving…' : 'Save Payment'}
          </Button>
        </>
      }
    >
      <form id="receive-invoice-payment-form" onSubmit={handleSubmit} className="space-y-4">
        <div className="p-3 rounded-[6px] border border-line bg-subtle space-y-1.5 text-xs">
          {invoice ? (
            <>
              <div className="flex items-center justify-between">
                <span className="text-fg-subtle">Invoice total</span>
                <span className="num font-medium text-fg">{formatINR(total)}</span>
              </div>
              {alreadyPaid > 0 && (
                <div className="flex items-center justify-between">
                  <span className="text-fg-subtle">Already paid / advance</span>
                  <span className="num font-medium text-success">−{formatINR(alreadyPaid)}</span>
                </div>
              )}
            </>
          ) : null}
          <div className={invoice ? 'flex items-center justify-between pt-1.5 border-t border-line font-medium' : 'flex items-center justify-between font-medium'}>
            <span className="text-fg">Balance due</span>
            <span className="num text-fg font-semibold">{formatINR(balanceDue)}</span>
          </div>
        </div>

        <Field label="Amount received (₹)" required>
          <Input
            type="number"
            step="any"
            min="1"
            required
            autoFocus
            value={amountInput}
            onChange={(e) => setAmountInput(e.target.value)}
            className="num"
          />
        </Field>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Mode">
            <Select value={paymentMode} onChange={(e) => setPaymentMode(e.target.value)}>
              <option value="UPI">UPI</option>
              <option value="Bank transfer">Bank transfer</option>
              <option value="Cash">Cash</option>
              <option value="Cheque">Cheque</option>
            </Select>
          </Field>

          {paymentMode !== 'Cash' && (
            <Field label="Landed in Bank" required>
              <Select value={bankAccount} onChange={(e) => setBankAccount(e.target.value as any)}>
                <option value="Office BOB">Office BOB</option>
                <option value="Office IDFC">Office IDFC</option>
                <option value="Shameer HDFC">Shameer HDFC</option>
              </Select>
            </Field>
          )}

          <Field label="Reference" className={paymentMode === 'Cash' ? 'sm:col-span-1' : 'sm:col-span-2'}>
            <Input
              placeholder={paymentMode === 'Cash' ? 'Receipt / note' : 'UTR / Transaction / Cheque no.'}
              value={reference}
              onChange={(e) => setReference(e.target.value)}
            />
          </Field>
        </div>
      </form>
    </Modal>
  );
};

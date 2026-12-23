import React, { useMemo, useState } from 'react';
import { OfficeBillingEntry } from '../types/crm';
import { INVOICE_SERVICES, MonthRange, inRange, invoiceTotals, serviceLabel } from '../utils/invoiceStats';
import { Button, Field, Modal, Select, formatINR } from './ui';

interface MoneySummaryModalProps {
  onClose: () => void;
  billings: OfficeBillingEntry[];
  /** The period chosen on the Invoices page; another one can be picked here without changing the page. */
  initialPeriod: string;
  periodOptions: React.ReactNode;
  rangeOf: (period: string) => MonthRange | null;
}

const money = (n: number) => (n ? formatINR(n) : '—');

/** How much was billed and received for each kind of work in a period. Mounted only while open. */
export const MoneySummaryModal: React.FC<MoneySummaryModalProps> = ({ onClose, billings, initialPeriod, periodOptions, rangeOf }) => {
  const [period, setPeriod] = useState(initialPeriod);
  const totals = useMemo(() => {
    const range = rangeOf(period);
    return invoiceTotals(billings.filter((b) => inRange(b, range)));
  }, [billings, period, rangeOf]);

  const rows = INVOICE_SERVICES.map((service) => {
    const part = totals.byService.find((s) => s.service === service);
    return { service, fees: part?.fees || 0, expenses: part?.expenses || 0, collected: part?.collected || 0, due: part?.due || 0 };
  });

  return (
    <Modal
      isOpen
      onClose={onClose}
      size="lg"
      title="Money summary"
      description="What was billed and received for each kind of work"
      footer={<Button onClick={onClose}>Close</Button>}
    >
      <div className="space-y-4">
        <Field label="Period">
          <Select aria-label="Summary period" value={period} onChange={(e) => setPeriod(e.target.value)} className="w-full sm:w-64">
            {periodOptions}
          </Select>
        </Field>
        <div className="border border-line rounded-[8px] overflow-x-auto">
          <table className="data-table">
            <thead>
              <tr>
                <th>Work</th>
                <th className="text-right">Professional fees</th>
                <th className="text-right">Out-of-pocket</th>
                <th className="text-right">Total billed</th>
                <th className="text-right">Received</th>
                <th className="text-right">Still due</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.service}>
                  <td className="font-medium text-fg whitespace-nowrap">{serviceLabel(r.service)}</td>
                  <td className="num text-right">{money(r.fees)}</td>
                  <td className="num text-right">{money(r.expenses)}</td>
                  <td className="num text-right">{money(r.fees + r.expenses)}</td>
                  <td className="num text-right font-medium text-fg">{money(r.collected)}</td>
                  <td className="num text-right">{money(r.due)}</td>
                </tr>
              ))}
              <tr className="font-semibold text-fg bg-subtle">
                <td>Total</td>
                <td className="num text-right">{formatINR(totals.fees)}</td>
                <td className="num text-right">{formatINR(totals.expenses)}</td>
                <td className="num text-right">{formatINR(totals.billed)}</td>
                <td className="num text-right">{formatINR(totals.collected)}</td>
                <td className="num text-right">{formatINR(totals.outstanding)}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="text-xs text-fg-subtle">
          From {totals.count} {totals.count === 1 ? 'invoice' : 'invoices'} dated in this period. Received is everything paid on them so far. A part payment on an invoice with several kinds of work is shared between them by amount.
          {totals.drafts > 0 && ` ${totals.drafts} ${totals.drafts === 1 ? 'draft is' : 'drafts are'} not counted.`}
        </p>
      </div>
    </Modal>
  );
};

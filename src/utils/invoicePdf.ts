// @ts-ignore
import html2pdf from 'html2pdf.js';
import { Client, DebtorRecord, OfficeBillingEntry } from '../types/crm';
import { FirmProfileSettings } from '../services/firmConfigService';
import { numberToWordsINR } from './numberToWords';
import { invoicePaidOf, invoiceTotalOf } from './debtors';

const esc = (s?: string | null) =>
  String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const inr = (n: number) => {
  const val = Number(n) || 0;
  const hasPaise = Math.abs(val - Math.round(val)) >= 0.005;
  return `₹${val.toLocaleString('en-IN', hasPaise ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : { maximumFractionDigits: 0 })}`;
};

export async function exportBatchInvoicesPdf(
  entries: OfficeBillingEntry[],
  clients: Client[],
  _debtors: DebtorRecord[],
  firmProfile?: FirmProfileSettings
): Promise<void> {
  if (entries.length === 0) return;

  const firmName = firmProfile?.legalName || 'SHAMEER & ASSOCIATES';
  const firmCat = firmProfile?.category || 'Accountants and Practitioners';
  const firmAddr = firmProfile?.address || '';
  const firmPhone = firmProfile?.phone || '';
  const firmEmail = firmProfile?.email || '';
  const bankName = firmProfile?.bankName || '';
  const accountNumber = firmProfile?.accountNumber || '';
  const ifscCode = firmProfile?.ifscCode || '';
  const upiId = firmProfile?.upiId || '';
  const beneficiary = firmProfile?.beneficiaryName || firmName;

  const pagesHtml = entries
    .map((b, idx) => {
      const bn = (b.clientName || '').trim().toLowerCase();
      const matchedClient = clients.find(
        (c) =>
          (b.clientId && c.id === b.clientId) ||
          (bn && (c.tradeName || '').trim().toLowerCase() === bn) ||
          (bn && (c.name || '').trim().toLowerCase() === bn)
      );
      const lines: Array<{ id: string; description: string; amount: number; sacCode?: string; month?: string; itemType?: 'service' | 'expense' }> =
        b.lineItems && b.lineItems.length > 0
          ? b.lineItems
          : [
              {
                id: 'srv-1',
                description: b.natureOfService || 'Professional fees',
                amount: b.professionalIncome || 0,
                itemType: 'service' as const,
              },
              ...((b.oopExpenses || 0) > 0
                ? [
                    {
                      id: 'exp-1',
                      description: 'Out-of-pocket expenses',
                      amount: b.oopExpenses || 0,
                      itemType: 'expense' as const,
                    },
                  ]
                : []),
            ];

      const showSac = lines.some((l) => Boolean(l.sacCode?.trim()));
      const showMonth = lines.some((l) => Boolean(l.month?.trim()));
      const total = invoiceTotalOf(b);
      const prevOutstanding = Math.max(0, Number(b.previousOutstanding) || 0);
      const grossTotal = total + prevOutstanding;
      const advance = Math.max(0, Number(b.advanceReceived) || 0);
      const paid = invoicePaidOf(b);
      const net = Math.max(0, grossTotal - advance - paid);
      const invNo = b.invoiceNumber || `SA/${String(b.serialNo || idx + 1).padStart(4, '0')}`;
      const dateStr = b.date || new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

      const rowsHtml = lines
        .map(
          (l, i) => `
          <tr>
            <td style="padding:10px 0;border-bottom:1px solid #E2E8F0;color:#374151;font-weight:600;">${String(i + 1).padStart(2, '0')}</td>
            <td style="padding:10px 12px 10px 0;border-bottom:1px solid #E2E8F0;font-weight:600;color:#0F172A;">${esc(l.description)}</td>
            ${showMonth ? `<td style="padding:10px 0;border-bottom:1px solid #E2E8F0;color:#374151;">${esc(l.month)}</td>` : ''}
            ${showSac ? `<td style="padding:10px 0;border-bottom:1px solid #E2E8F0;color:#374151;font-family:monospace;">${esc(l.sacCode)}</td>` : ''}
            <td style="padding:10px 0;border-bottom:1px solid #E2E8F0;text-align:right;font-weight:600;color:#0F172A;">${inr(l.amount)}</td>
          </tr>`
        )
        .join('');

      return `
        <div style="width:794px;min-height:1050px;padding:44px 48px;background:#ffffff;color:#0F172A;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;font-size:12px;line-height:1.55;border-top:4px solid #1B365D;box-sizing:border-box;${
          idx < entries.length - 1 ? 'page-break-after:always;' : ''
        }">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:20px;">
            <img src="/logo-light.png" alt="${esc(firmName)}" style="height:48px;width:auto;object-fit:contain;" />
            <div style="text-align:right;font-size:11px;color:#374151;">
              <div style="font-size:14px;font-weight:700;color:#0F172A;">${esc(firmName)}</div>
              <div>${esc(firmCat)}</div>
              ${firmAddr ? `<div>${esc(firmAddr)}</div>` : ''}
              ${firmPhone ? `<div>${esc(firmPhone)}</div>` : ''}
              ${firmEmail ? `<div>${esc(firmEmail)}</div>` : ''}
            </div>
          </div>

          <div style="display:flex;justify-content:space-between;align-items:flex-end;margin-top:26px;padding-bottom:14px;border-bottom:1px solid #E2E8F0;">
            <div>
              <div style="font-size:10px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#374151;">Tax Invoice</div>
              <div style="font-size:18px;font-weight:700;color:#1B365D;margin-top:2px;">${esc(invNo)}</div>
            </div>
            <div style="text-align:right;">
              <div style="font-size:10px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#374151;">Date of Issue</div>
              <div style="font-size:12.5px;font-weight:600;margin-top:2px;">${esc(dateStr)}</div>
            </div>
          </div>

          <div style="display:flex;justify-content:space-between;margin-top:20px;">
            <div>
              <div style="font-size:10px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#374151;">Billed To</div>
              <div style="font-size:14px;font-weight:700;margin-top:4px;">${esc(b.clientName)}</div>
              ${matchedClient?.phone ? `<div style="color:#374151;font-size:11.5px;margin-top:2px;">${esc(matchedClient.phone)}</div>` : ''}
            </div>
            ${
              matchedClient?.gstin
                ? `<div style="text-align:right;"><div style="font-size:10px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#374151;">GSTIN</div><div style="font-weight:600;margin-top:4px;">${esc(matchedClient.gstin)}</div></div>`
                : ''
            }
          </div>

          <table style="width:100%;border-collapse:collapse;margin-top:24px;">
            <thead>
              <tr>
                <th style="text-align:left;width:32px;padding-bottom:8px;border-bottom:2px solid #0F172A;font-size:10px;text-transform:uppercase;color:#374151;">#</th>
                <th style="text-align:left;padding-bottom:8px;border-bottom:2px solid #0F172A;font-size:10px;text-transform:uppercase;color:#374151;">Description</th>
                ${showMonth ? '<th style="text-align:left;width:90px;padding-bottom:8px;border-bottom:2px solid #0F172A;font-size:10px;text-transform:uppercase;color:#374151;">Period</th>' : ''}
                ${showSac ? '<th style="text-align:left;width:72px;padding-bottom:8px;border-bottom:2px solid #0F172A;font-size:10px;text-transform:uppercase;color:#374151;">SAC</th>' : ''}
                <th style="text-align:right;width:120px;padding-bottom:8px;border-bottom:2px solid #0F172A;font-size:10px;text-transform:uppercase;color:#374151;">Amount (₹)</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>

          <div style="display:flex;justify-content:flex-end;margin-top:18px;">
            <div style="width:280px;">
              <div style="display:flex;justify-content:space-between;padding:5px 0;color:#374151;">
                <span style="font-weight:600;">Subtotal</span>
                <span style="font-weight:600;color:#0F172A;">${inr(total)}</span>
              </div>
              ${
                prevOutstanding > 0
                  ? `<div style="display:flex;justify-content:space-between;padding:5px 0;color:#374151;"><span style="font-weight:600;">Previous Outstanding</span><span style="font-weight:600;color:#0F172A;">+${inr(prevOutstanding)}</span></div>`
                  : ''
              }
              ${
                advance > 0
                  ? `<div style="display:flex;justify-content:space-between;padding:5px 0;color:#15803D;"><span style="font-weight:600;">Less: Advance Received</span><span style="font-weight:600;">−${inr(advance)}</span></div>`
                  : ''
              }
              ${
                paid > 0
                  ? `<div style="display:flex;justify-content:space-between;padding:5px 0;color:#15803D;"><span style="font-weight:600;">Less: Payment Received</span><span style="font-weight:600;">−${inr(paid)}</span></div>`
                  : ''
              }
              <div style="display:flex;justify-content:space-between;align-items:baseline;margin-top:6px;padding:10px 0;border-top:2px solid #0F172A;">
                <span style="font-weight:700;font-size:13px;">Amount Payable</span>
                <span style="font-size:18px;font-weight:700;color:#1B365D;">${inr(net)}</span>
              </div>
            </div>
          </div>

          <div style="margin-top:14px;font-size:11px;color:#374151;">
            <strong>Amount in words:</strong> ${esc(numberToWordsINR(net))}
          </div>

          ${
            accountNumber || upiId
              ? `<div style="margin-top:28px;padding-top:14px;border-top:1px solid #E2E8F0;font-size:11px;color:#374151;">
                  <div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;margin-bottom:4px;">Bank Details</div>
                  <div>${esc(beneficiary)}${bankName ? ` · ${esc(bankName)}` : ''}</div>
                  ${accountNumber ? `<div>A/C: <strong>${esc(accountNumber)}</strong>${ifscCode ? ` · IFSC: <strong>${esc(ifscCode)}</strong>` : ''}</div>` : ''}
                  ${upiId ? `<div>UPI: <strong>${esc(upiId)}</strong></div>` : ''}
                </div>`
              : ''
          }
        </div>
      `;
    })
    .join('');

  const container = document.createElement('div');
  container.style.position = 'fixed';
  container.style.left = '-99999px';
  container.style.top = '0';
  container.innerHTML = pagesHtml;
  document.body.appendChild(container);

  try {
    const stamp = new Date().toISOString().slice(0, 10);
    await html2pdf()
      .set({
        margin: [6, 6, 6, 6],
        filename: `Invoices_Batch_${stamp}.pdf`,
        image: { type: 'jpeg', quality: 0.98 },
        html2canvas: { scale: 2.5, useCORS: true, logging: false, backgroundColor: '#ffffff' },
        jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
      })
      .from(container)
      .save();
  } finally {
    container.remove();
  }
}

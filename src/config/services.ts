import type { MasterDataCategory, TaskCategory } from '../types/crm';

/** Returns that can be added in bulk on each compliance page. */
export const IMPORT_SERVICES: Record<'monthly' | 'quarterly' | 'annual', string[]> = {
  monthly: ['GSTR-1 (Sales)', 'GSTR-3B (Summary)', 'TDS Payment', 'PF Filing', 'ESI Filing', 'Accounting & Bookkeeping', 'Monthly MIS Report'],
  quarterly: ['GST (QRMP / CMP-08)', 'TDS Return (24Q - Salary)', 'TDS Return (26Q - Non-Salary)', 'TDS Return (27Q)'],
  annual: [
    'ITR - Individual',
    'ITR - Business',
    'ITR - Tax Audit',
    'ITR - Company',
    'Tax Audit (3CA/3CB-3CD)',
    'Statutory Audit',
    'GSTR-9',
    'GSTR-9C',
    'ROC (AOC-4 & MGT-7)',
    'ROC (DPT-3)',
  ],
};

/** What is ticked first, and which Master Data list is shown first. */
export const IMPORT_DEFAULTS: Record<'monthly' | 'quarterly' | 'annual', { services: string[]; list: MasterDataCategory }> = {
  monthly: { services: ['GSTR-1 (Sales)', 'GSTR-3B (Summary)'], list: 'monthly-gst' },
  quarterly: { services: ['TDS Return (26Q - Non-Salary)'], list: 'quarterly-tds' },
  annual: { services: ['ITR - Individual'], list: 'annual-itr' },
};

export type BulkCategory = Extract<TaskCategory, 'monthly' | 'quarterly' | 'annual'>;

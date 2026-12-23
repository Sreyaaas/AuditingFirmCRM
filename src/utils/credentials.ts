import type { CredentialCategory, DscRecord, MasterDataCategory, PortalCredential } from '../types/crm';
import { daysUntil } from './work';

export const CREDENTIAL_TABS: { id: CredentialCategory; label: string; usernameLabel: string; url?: string }[] = [
  { id: 'income-tax', label: 'Income Tax', usernameLabel: 'User ID (PAN)', url: 'https://www.incometax.gov.in' },
  { id: 'gst', label: 'GST', usernameLabel: 'Username', url: 'https://www.gst.gov.in' },
  { id: 'mca', label: 'MCA', usernameLabel: 'User ID', url: 'https://www.mca.gov.in' },
  { id: 'traces', label: 'TRACES / TDS', usernameLabel: 'User ID (TAN)', url: 'https://www.tdscpc.gov.in' },
  { id: 'epf-esi', label: 'EPF / ESI', usernameLabel: 'Username', url: 'https://unifiedportal-emp.epfindia.gov.in' },
  { id: 'other', label: 'Others', usernameLabel: 'Username' },
];

export const credentialLabel = (c: CredentialCategory): string => (c === 'dsc' ? 'DSC' : CREDENTIAL_TABS.find((t) => t.id === c)?.label || 'Others');

/** The saved password of a DSC. Its login carries the id of the DSC as label. */
export const dscPassword = (list: PortalCredential[], dscId: string): PortalCredential | undefined =>
  dscId ? list.find((c) => c.category === 'dsc' && c.label === dscId) : undefined;

/** Which portal the username and password on each Master Data list belong to. */
export const MASTER_TO_CREDENTIAL: Record<MasterDataCategory, CredentialCategory> = {
  'monthly-gst': 'gst',
  'annual-itr': 'income-tax',
  'tax-audit': 'income-tax',
  'company-roc': 'income-tax',
  'quarterly-tds': 'traces',
};

const norm = (s?: string) => (s || '').trim().replace(/\s+/g, ' ').toLowerCase();

/** The saved login for a client on one portal: an exact username match first, else the only one by name. */
export const findCredential = (
  list: PortalCredential[],
  want: { category: CredentialCategory; clientName: string; username?: string }
): PortalCredential | undefined => {
  const byName = list.filter((c) => c.category === want.category && norm(c.clientName) === norm(want.clientName));
  if (want.username) {
    const exact = byName.find((c) => norm(c.username) === norm(want.username));
    if (exact) return exact;
  }
  return byName.length === 1 ? byName[0] : undefined;
};

export type DscState = 'expired' | 'soon' | 'valid' | 'unknown';
export const DSC_SOON_DAYS = 30;

export const dscState = (d: Pick<DscRecord, 'validTill'>, today = new Date()): { state: DscState; days: number | null; text: string } => {
  if (!d.validTill) return { state: 'unknown', days: null, text: 'No expiry date' };
  const days = daysUntil(d.validTill, today);
  if (days < 0) return { state: 'expired', days, text: `Expired ${-days} ${days === -1 ? 'day' : 'days'} ago` };
  if (days === 0) return { state: 'soon', days, text: 'Expires today' };
  return { state: days <= DSC_SOON_DAYS ? 'soon' : 'valid', days, text: `${days} ${days === 1 ? 'day' : 'days'} left` };
};

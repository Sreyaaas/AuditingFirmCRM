import type { Client, DebtorRecord, MasterDataCategory, MasterDataRecord, MonthlyTask, TaskCategory, WorkPriority } from '../types/crm';
import { currentMonthKey, nextMonthKey, normalizeEntityName } from './debtors';
import { currentFyRange, localIsoDate } from './date';
import { currentFyKey, isVisibleInPeriod } from './masterData';
import { periodToMonthKey, samePeriod } from './period';
import { daysUntil } from './work';

export type ImportSource = 'master' | 'clients' | 'debtors';

/** Someone who can be given a return, from Master Data, Clients or Debtors. */
export interface ImportCandidate {
  key: string;
  name: string;
  /** Set when the name is already in Clients. */
  client?: Client;
  /** Used to add the client when it is missing from Clients. */
  record?: MasterDataRecord;
  debtor?: DebtorRecord;
  detail: string;
}

export const findClientByName = (clients: Client[], name: string): Client | undefined => {
  const n = normalizeEntityName(name);
  if (!n) return undefined;
  const hits = clients.filter((c) => normalizeEntityName(c.tradeName) === n || normalizeEntityName(c.name) === n);
  return hits.find((c) => c.status === 'Active') || hits[0];
};

const unique = (list: ImportCandidate[]): ImportCandidate[] => {
  const map = new Map<string, ImportCandidate>();
  for (const c of list) if (!map.has(c.key)) map.set(c.key, c);
  return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
};

export const masterCandidates = (records: MasterDataRecord[], clients: Client[], category: MasterDataCategory, period: string): ImportCandidate[] => {
  const yearly = category !== 'monthly-gst' && category !== 'quarterly-tds';
  const key = yearly ? currentFyKey() : periodToMonthKey(period) || currentMonthKey();
  return unique(
    records
      .filter((r) => r.category === category && r.clientName.trim() && isVisibleInPeriod(r, key))
      .map((r) => {
        const client = findClientByName(clients, r.clientName);
        return {
          key: client?.id || normalizeEntityName(r.clientName),
          name: client?.tradeName || r.clientName.trim(),
          client,
          record: r,
          detail: [r.legalConstitution, r.itrType].filter(Boolean).join(' · '),
        };
      })
  );
};

export const clientCandidates = (clients: Client[]): ImportCandidate[] =>
  unique(clients.filter((c) => c.status === 'Active').map((c) => ({ key: c.id, name: c.tradeName || c.name, client: c, detail: [c.clientCode, c.entityType].filter(Boolean).join(' · ') })));

export const debtorCandidates = (debtors: DebtorRecord[], clients: Client[]): ImportCandidate[] =>
  unique(
    debtors
      .filter((d) => d.clientName.trim())
      .map((d) => {
        const client = clients.find((c) => c.id === d.clientId) || findClientByName(clients, d.clientName);
        return { key: client?.id || normalizeEntityName(d.clientName), name: client?.tradeName || d.clientName.trim(), client, debtor: d, detail: d.entityType || '' };
      })
      .filter((c) => c.client?.status !== 'Archived')
  );

/** True when this client already has this return for this period. */
export const alreadyAdded = (tasks: MonthlyTask[], who: { key: string; name: string; client?: Client }, filingType: string, period: string): boolean => {
  const n = normalizeEntityName(who.name);
  return tasks.some(
    (t) =>
      t.filingType.toLowerCase() === filingType.toLowerCase() &&
      samePeriod(t.period, period) &&
      ((who.client && t.clientId === who.client.id) ||
        (!t.clientId || !who.client) && (normalizeEntityName(t.tradeName) === n || normalizeEntityName(t.clientName) === n))
  );
};

export interface ImportService {
  filingType: string;
  dueDate: string;
}

export interface ImportPlan {
  category: TaskCategory;
  period: string;
  financialYear?: string;
  services: ImportService[];
  priority?: WorkPriority;
}

/** Tasks for the chosen clients, leaving out returns they already have. Every client must exist in Clients. */
export const buildImportTasks = (clients: Client[], plan: ImportPlan, existing: MonthlyTask[], fallbackStaffId = ''): MonthlyTask[] => {
  const out: MonthlyTask[] = [];
  const seen = new Set<string>();
  for (const client of clients) {
    for (const s of plan.services) {
      const id = `${client.id}::${s.filingType}`;
      if (seen.has(id) || alreadyAdded(existing, { key: client.id, name: client.tradeName || client.name, client }, s.filingType, plan.period)) continue;
      seen.add(id);
      out.push({
        id: `task-imp-${Date.now()}-${out.length}`,
        clientId: client.id,
        clientName: client.name,
        tradeName: client.tradeName || client.name,
        gstin: client.gstin || '',
        phone: client.phone || '',
        category: plan.category,
        filingType: s.filingType,
        period: plan.period,
        financialYear: plan.financialYear,
        dueDate: s.dueDate,
        daysRemaining: daysUntil(s.dueDate),
        status: 'Docs Pending',
        docsReceived: false,
        assignedStaffId: client.assignedStaffId || fallbackStaffId,
        priority: plan.priority && plan.priority !== 'Normal' ? plan.priority : undefined,
        lastUpdated: localIsoDate(),
      });
    }
  }
  return out;
};

export interface DueDays {
  gstr1: number;
  gstr3b: number;
  tds: number;
}

/** Usual due date of a return for a period; it can be changed before importing. */
export const defaultDueDate = (filingType: string, category: TaskCategory, period: string, days: DueDays): string => {
  const f = filingType.toLowerCase();
  const on = (monthKey: string, day: number) => {
    const [y, m] = monthKey.split('-').map(Number);
    const last = new Date(y, m, 0).getDate();
    return `${monthKey}-${String(Math.max(1, Math.min(last, day))).padStart(2, '0')}`;
  };
  if (category === 'quarterly') {
    const q = Number(/^Q([1-4])/.exec(period)?.[1] || 0);
    const fy = Number(/(\d{4})-\d{2}\s*$/.exec(period)?.[1] || currentFyRange().fyStart);
    const next = ['', `${fy}-07`, `${fy}-10`, `${fy + 1}-01`, `${fy + 1}-04`][q] || nextMonthKey(currentMonthKey());
    if (f.includes('tds')) return q === 4 ? on(`${fy + 1}-05`, 31) : on(next, 31);
    return on(next, f.includes('cmp') ? 18 : 22);
  }
  if (category === 'annual') {
    const fy = Number(/(\d{4})/.exec(period)?.[1] || currentFyRange().fyStart - 1);
    const y = fy + 1;
    if (f.includes('gstr-9')) return `${y}-12-31`;
    if (f.includes('dpt')) return `${y}-06-30`;
    if (f.includes('aoc') || f.includes('mgt')) return `${y}-10-30`;
    if (f.startsWith('itr') && (f.includes('audit') || f.includes('company'))) return `${y}-10-31`;
    if (f.includes('audit')) return `${y}-09-30`;
    return `${y}-07-31`;
  }
  const month = nextMonthKey(periodToMonthKey(period) || currentMonthKey());
  if (f.includes('gstr-1')) return on(month, days.gstr1);
  if (f.includes('gstr-3b')) return on(month, days.gstr3b);
  // Tax deducted in March is paid by 30 April; other months by the usual day.
  if (f.includes('tds')) return month.endsWith('-04') ? on(month, 30) : on(month, days.tds);
  if (f.includes('pf') || f.includes('esi')) return on(month, 15);
  return on(month, 31);
};

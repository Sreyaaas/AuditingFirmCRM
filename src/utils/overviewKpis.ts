/** Figures a person can put on their Overview. */
export const KPI_LABELS = {
  overdue: 'Overdue work',
  'due-week': 'Due in 7 days',
  documents: 'Waiting for documents',
  priority: 'High priority',
  'month-progress': 'Done this month',
  calls: 'Open calls',
  dsc: 'DSCs expiring',
  receivable: 'Fees outstanding',
  collected: 'Collected this month',
  billed: 'Billed this month',
  expenses: 'Out-of-pocket expenses',
  clients: 'Clients',
} as const;

export type KpiId = keyof typeof KPI_LABELS;

export const DEFAULT_KPIS: KpiId[] = ['overdue', 'due-week', 'documents', 'priority', 'receivable'];
export const MAX_KPIS = 6;

const keyFor = (userId: string) => `sa_overview_kpis_${userId}`;

/** The saved choice, without figures that no longer exist. Nothing saved means the usual five. */
export const readKpiChoice = (userId: string): KpiId[] => {
  try {
    const saved = JSON.parse(localStorage.getItem(keyFor(userId)) || 'null');
    if (!Array.isArray(saved)) return DEFAULT_KPIS;
    return saved.filter((id): id is KpiId => typeof id === 'string' && id in KPI_LABELS).slice(0, MAX_KPIS);
  } catch {
    return DEFAULT_KPIS;
  }
};

export const saveKpiChoice = (userId: string, ids: KpiId[]): void => {
  try {
    localStorage.setItem(keyFor(userId), JSON.stringify(ids.slice(0, MAX_KPIS)));
  } catch {
    // Private browsing: the choice lasts until the page is closed.
  }
};

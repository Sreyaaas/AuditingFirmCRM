import type { FilingStatus, ITRStatus, MonthlyTask, TicketStatus, WorkPriority } from '../types/crm';

/** One place that decides what counts as finished, open and overdue on every screen. */
const DONE: ReadonlySet<string> = new Set(['Filed', 'Completed', 'Filed & e-Verified', 'Resolved']);

export const isDone = (status?: FilingStatus | ITRStatus | TicketStatus | string | null): boolean => DONE.has(status || '');
export const isOpen = (status?: string | null): boolean => !isDone(status);

/** Whole days from today to an ISO date; negative when it has passed. */
export const daysUntil = (iso: string, today = new Date()): number => {
  const [y, m, d] = iso.split('-').map(Number);
  const due = Date.UTC(y, (m || 1) - 1, d || 1);
  const now = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.round((due - now) / 86400000);
};

/** Past its due date and not finished, whether or not anybody set the status to "Overdue". */
export const isOverdue = (t: { status?: string; dueDate?: string; daysRemaining?: number }): boolean => {
  if (isDone(t.status)) return false;
  if (t.dueDate && /^\d{4}-\d{2}-\d{2}/.test(t.dueDate)) return daysUntil(t.dueDate.slice(0, 10)) < 0;
  return (t.daysRemaining ?? 0) < 0;
};

export const isDueSoon = (t: { status?: string; dueDate?: string; daysRemaining?: number }, within: number): boolean => {
  if (isDone(t.status) || isOverdue(t)) return false;
  const days = t.dueDate && /^\d{4}-\d{2}-\d{2}/.test(t.dueDate) ? daysUntil(t.dueDate.slice(0, 10)) : t.daysRemaining ?? 0;
  return days <= within;
};

/** Every list of work opens on "open": everything still to do. Finished work has its own tab. */
export type WorkView = 'open' | 'pending' | 'progress' | 'overdue' | 'done' | 'all';

const PENDING: ReadonlySet<string> = new Set(['Docs Pending', 'Unassigned', 'Overdue']);

export const inWorkView = (t: { status?: string; dueDate?: string; daysRemaining?: number }, view: WorkView): boolean => {
  switch (view) {
    case 'all':
      return true;
    case 'done':
      return isDone(t.status);
    case 'overdue':
      return isOverdue(t);
    case 'pending':
      return PENDING.has(t.status || '');
    case 'progress':
      return isOpen(t.status) && !PENDING.has(t.status || '');
    default:
      return isOpen(t.status);
  }
};

const VIEW_LABELS: [WorkView, string][] = [
  ['open', 'Open'],
  ['pending', 'Docs Pending'],
  ['progress', 'In Progress'],
  ['overdue', 'Overdue'],
  ['done', 'Completed'],
  ['all', 'All'],
];

/** Tab options with counts for a list of work. */
export const workViewTabs = (items: { status?: string; dueDate?: string; daysRemaining?: number }[]) =>
  VIEW_LABELS.map(([value, label]) => ({ value, label, count: items.filter((t) => inWorkView(t, value)).length }));

export const PRIORITIES: WorkPriority[] = ['High', 'Medium', 'Normal'];
const RANK: Record<string, number> = { Urgent: 0, High: 1, Medium: 2, Normal: 3, Low: 4 };

/** High first, then medium; within the same priority the earliest due date first. */
export const byPriorityThenDue = (
  a: { priority?: string; dueDate?: string },
  b: { priority?: string; dueDate?: string }
): number =>
  (RANK[a.priority || 'Normal'] ?? 3) - (RANK[b.priority || 'Normal'] ?? 3) ||
  (a.dueDate || '9999').localeCompare(b.dueDate || '9999');

/** The highest priority among a client's tasks. */
export const topPriority = (tasks: Pick<MonthlyTask, 'priority'>[]): WorkPriority =>
  tasks.reduce<WorkPriority>((best, t) => ((RANK[t.priority || 'Normal'] ?? 3) < RANK[best] ? (t.priority as WorkPriority) : best), 'Normal');

export interface WorkGroup {
  key: string;
  period: string;
  tasks: MonthlyTask[];
}

/**
 * One row per client per period: the November and December returns of the same client are
 * separate rows. Tasks with no client link are grouped by name, and never merged when nameless.
 */
export const groupByClientAndPeriod = (tasks: MonthlyTask[], periodKey: (period: string) => string): WorkGroup[] => {
  const map = new Map<string, WorkGroup>();
  for (const t of tasks) {
    const name = (t.tradeName || t.clientName || '').trim().toLowerCase();
    const who = t.clientId || name || t.id;
    const key = `${who}::${periodKey(t.period)}`;
    const g = map.get(key);
    if (g) g.tasks.push(t);
    else map.set(key, { key, period: t.period, tasks: [t] });
  }
  return Array.from(map.values()).map((g) => ({ ...g, tasks: [...g.tasks].sort((a, b) => a.filingType.localeCompare(b.filingType)) }));
};

import { dayNumber, isoDay, today } from './domain';

const finishedStatuses = new Set(['completed', 'cancelled']);

function calendarDay(value?: string | null) {
  const date = value?.slice(0, 10);
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const day = dayNumber(date);
  return Number.isFinite(day) && isoDay(day) === date ? day : null;
}

/** Whole calendar days between the Shanghai business day and the planned date. */
export function remainingDaysValue(
  plannedDate?: string | null,
  status?: string | null,
  currentDay = today(),
): number | null {
  if (!plannedDate || (status && finishedStatuses.has(status))) return null;
  const planned = calendarDay(plannedDate);
  const current = calendarDay(currentDay);
  return planned == null || current == null ? null : planned - current;
}

export type RemainingDaysTone = 'upcoming' | 'today' | 'overdue' | 'unavailable';

export function remainingDaysDisplay(
  plannedDate?: string | null,
  status?: string | null,
  currentDay = today(),
): { days: number | null; label: string; tone: RemainingDaysTone } {
  const days = remainingDaysValue(plannedDate, status, currentDay);
  if (days == null) return { days: null, label: '—', tone: 'unavailable' };
  if (days < 0) return { days, label: `已逾期 ${-days} 天`, tone: 'overdue' };
  if (days === 0) return { days, label: '今天到期', tone: 'today' };
  return { days, label: `剩余 ${days} 天`, tone: 'upcoming' };
}

import { remainingDaysDisplay } from './schedule-countdown';

export function RemainingDays({
  plannedDate,
  status,
  currentDay,
  className = '',
}: {
  plannedDate?: string | null;
  status?: string | null;
  currentDay: string;
  className?: string;
}) {
  const display = remainingDaysDisplay(plannedDate, status, currentDay);
  return (
    <span
      className={`remaining-days remaining-days--${display.tone}${className ? ' ' + className : ''}`}
      data-tone={display.tone}
    >
      {display.label}
    </span>
  );
}

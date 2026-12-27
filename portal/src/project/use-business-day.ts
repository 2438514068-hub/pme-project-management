import { useEffect, useState } from 'react';
import { dayNumber, today } from './domain';

const DAY_MS = 86_400_000;
const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000;

export function delayUntilNextBusinessDay(now = Date.now()) {
  const currentDay = today(new Date(now));
  const nextMidnight = (dayNumber(currentDay) + 1) * DAY_MS - SHANGHAI_OFFSET_MS;
  return Math.max(1000, nextMidnight - now + 250);
}

/** The Shanghai calendar date, refreshed after midnight and when the page regains focus. */
export function useBusinessDay() {
  const [currentDay, setCurrentDay] = useState(() => today());
  useEffect(() => {
    let timer: number | undefined;
    const schedule = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(sync, delayUntilNextBusinessDay());
    };
    const sync = () => {
      setCurrentDay(today());
      schedule();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') sync();
    };
    schedule();
    window.addEventListener('focus', sync);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', sync);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);
  return currentDay;
}

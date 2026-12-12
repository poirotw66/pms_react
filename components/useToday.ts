import { useEffect, useState } from 'react';
import { localDate } from '../lib/dates.ts';

export function useToday() {
  const [day, setDay] = useState(() => localDate());
  useEffect(() => {
    const timer = window.setInterval(() => setDay(localDate()), 60000);
    return () => window.clearInterval(timer);
  }, []);
  return day;
}

import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useData } from '../contexts/DataContext.tsx';
import { useToday } from './useToday.ts';
import { startOfDay } from '../lib/dates.ts';
import { dashboardTasks } from '../lib/tasks.ts';

export function TaskCenter({ today: provided }: { today?: Date }) {
  const day = useToday();
  const today = useMemo(() => provided ?? startOfDay(day), [provided, day]);
  const { data } = useData();
  const { upcoming, tasks } = useMemo(() => dashboardTasks(data, today), [data, today]);
  const [filter, setFilter] = useState('');
  const active = tasks.some((t) => t.category === filter) ? filter : '';
  const visible = tasks.filter((t) => !active || t.category === active);
  return (
    <section className="glass-card rounded-2xl p-5 mb-6">
      <div className="flex flex-wrap gap-3 items-center justify-between">
        <h2 className="font-semibold">待辦中心 · {tasks.length} 筆</h2>
        <strong className="text-primary-400">明日起 30 天待收 ${upcoming.toLocaleString()}</strong>
      </div>
      <div className="flex gap-2 overflow-x-auto py-3">
        {['', ...new Set(tasks.map((t) => t.category))].map((category) => (
          <button
            key={category}
            className="rounded-lg shrink-0 px-3 py-2 text-sm bg-surface-800 aria-pressed:bg-primary-600"
            aria-pressed={active === category}
            onClick={() => setFilter(category)}
          >
            {category || '全部'}
          </button>
        ))}
      </div>
      <div className={provided ? 'max-h-64 overflow-auto' : ''}>
        {!visible.length && <p className="text-surface-400 text-sm">目前沒有符合的待辦。</p>}
        {visible.map((t, i) => (
          <Link
            to={t.path}
            key={i}
            className="flex items-center justify-between gap-3 py-3 text-sm border-t border-white/10 hover:text-primary-400"
          >
            <span className="break-words min-w-0">
              <span className={t.days < 0 ? 'text-danger-400' : 'text-surface-300'}>
                {t.category} · {t.date} ·{' '}
                {t.days < 0 ? -t.days + ' 天前' : t.days === 0 ? '今天' : t.days + ' 天後'}
              </span>
              <br />
              {t.title}
            </span>
            <span className="shrink-0">{t.amount != null ? '$' + t.amount.toLocaleString() : ''} →</span>
          </Link>
        ))}
      </div>
      <p className="text-xs text-surface-400 mt-2">
        稅務提醒依物件設定的繳款日，同年同稅目已有支出即視為已登錄。
      </p>
    </section>
  );
}

import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useData } from '../contexts/DataContext.tsx';
import { daysBetween, startOfDay } from '../lib/dates.ts';
import { summarize } from '../lib/portfolio.ts';
import { dashboardTasks } from '../lib/tasks.ts';
import { getOverduePeriods } from '../lib/rentPeriods.ts';
import { RepairRequestStatus } from '../types.ts';
import Collections from './Collections.tsx';
import { TaskCenter } from './TaskCenter.tsx';
import { useToday } from './useToday.ts';

const money = (n: number) => (n < 0 ? '−$' : '$') + Math.abs(n).toLocaleString('zh-TW');

export default function HomePage() {
  const { data, shared } = useData();
  const day = useToday();
  const today = useMemo(() => startOfDay(day), [day]);
  const totals = useMemo(() => summarize(data, today), [data, today]);
  const { tasks, upcoming } = useMemo(() => dashboardTasks(data, today), [data, today]);
  const future = tasks.filter((t) => t.category === '租金到期' && t.days > 0);
  const occupancy = totals.rentable ? (1 - totals.vacant / totals.rentable) * 100 : null;
  const lastExport = shared ? null : localStorage.getItem('pms.lastExport');
  const debts = useMemo(
    () =>
      data.contracts
        .flatMap((c) => {
          const periods = getOverduePeriods(c, today);
          if (!periods.length) return [];
          return [
            {
              c,
              first: periods[0].dueDate,
              count: periods.length,
              amount: periods.reduce((n, p) => n + p.balance, 0),
            },
          ];
        })
        .sort((a, b) => b.amount - a.amount || a.first.getTime() - b.first.getTime()),
    [data, today],
  );
  return (
    <Collections
      side={
        <aside className="side-panels">
          <section className="panel side-panel">
            <h3>物件概況</h3>
            <div className="pair">
              <span>出租率</span>
              <b>{occupancy === null ? '—' : occupancy.toFixed(1) + '%'}</b>
            </div>
            <div className="meter">
              <div style={{ width: (occupancy ?? 0) + '%' }} />
            </div>
            <Link className="pair" to="/properties">
              空置 / 可出租
              <b>
                {totals.vacant} / {totals.rentable} 間
              </b>
            </Link>
            <Link className="pair" to="/properties">
              管理中物件<b>{data.properties.length} 間</b>
            </Link>
            <Link className="pair" to="/contracts">
              有效 / 待入住
              <b>
                {totals.leases.length} / {data.contracts.filter((c) => c.startDate > day).length} 份
              </b>
            </Link>
            <Link className="pair" to="/tenants">
              承租人<b>{data.tenants.length} 位</b>
            </Link>
            <Link className="pair" to="/repair-requests">
              待處理維修
              <b>{data.repairRequests.filter((r) => r.status !== RepairRequestStatus.COMPLETED).length} 件</b>
            </Link>
          </section>
          <section className="panel side-panel">
            <h3>明日起 30 天待收</h3>
            <strong className="text-2xl block mt-2">{money(upcoming)}</strong>
            {(
              [
                ['7 天內', future.filter((t) => t.days <= 7)],
                ['第 8 至 30 天', future.filter((t) => t.days > 7)],
              ] as const
            ).map(([label, list]) => {
              return (
                <div key={label} className="pair">
                  <span>
                    {label} · {list.length} 筆
                  </span>
                  <b>{money(list.reduce((n, t) => n + (t.amount ?? 0), 0))}</b>
                </div>
              );
            })}
          </section>
          <section className="panel side-panel">
            <h3>快速新增</h3>
            <div className="grid grid-cols-2 gap-2 mt-3">
              {Object.entries({
                properties: '物件',
                tenants: '承租人',
                contracts: '合約',
                'repair-requests': '報修',
              }).map(([path, label]) => (
                <Link className="soft-action text-center" key={path} to={'/' + path + '?action=add'}>
                  ＋ {label}
                </Link>
              ))}
            </div>
          </section>
          <section className="panel side-panel">
            <Link to="/finance">
              <h3>{today.getFullYear()} 年收支 ↗</h3>
            </Link>
            {Object.entries({
              租金含抵租: totals.income,
              維修支出: totals.repairs,
              購入設備: totals.purchases,
              其他支出: totals.other,
              收支差額: totals.net,
            }).map(([name, value]) => (
              <div className="pair" key={name}>
                {name}
                <b>{money(value)}</b>
              </div>
            ))}
          </section>
          {!shared && (!lastExport || daysBetween(startOfDay(lastExport), today) >= 30) && (
            <p className="dim">近 30 天未記錄匯出，請至系統設定備份。</p>
          )}
        </aside>
      }
    >
      <TaskCenter today={today} />
      <section className="panel side-panel">
        <div className="flex justify-between gap-3">
          <h3>累計到期未收排行</h3>
          <strong className={debts.length ? 'negative' : ''}>{money(totals.arrears)}</strong>
        </div>
        <p className="dim mt-1">含今日到期及過往合約，依各合約未收總額排序。</p>
        {!debts.length && <p className="mt-3">目前沒有到期未收款項</p>}
        {debts.map(({ c, amount, first, count }) => (
          <Link
            key={c.id}
            className="pair border-t border-white/10 pt-3"
            to={'/contracts?view=' + encodeURIComponent(c.id)}
          >
            <span>
              {c.contractInternalId} · {data.tenants.find((t) => t.id === c.tenantId)?.name}
              <small className="block">
                {data.properties.find((p) => p.id === c.propertyId)?.address} · {count} 期
              </small>
            </span>
            <b className="text-right shrink-0">
              {money(amount)}
              <small className="block">
                {daysBetween(first, today) ? '最久逾期 ' + daysBetween(first, today) + ' 天' : '今日到期'}
              </small>
            </b>
          </Link>
        ))}
      </section>
    </Collections>
  );
}

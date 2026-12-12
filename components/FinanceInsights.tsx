import { Fragment, useState } from 'react';
import { Link } from 'react-router-dom';
import type { ledger } from '../lib/finance.ts';
import { monthlyTotals, type performance } from '../lib/performance.ts';

const money = (value?: number) =>
  value == null ? '—' : (value < 0 ? '−$' : '$') + Math.abs(value).toLocaleString('zh-TW');
const percent = (value?: number) => (value == null ? '—' : (value * 100).toFixed(2) + '%');

export function CashFlow({
  entries,
  year,
  today,
  select,
}: {
  entries: ReturnType<typeof ledger>;
  year: string;
  today: string;
  select: (date: string) => void;
}) {
  const [focus, setFocus] = useState('');
  const months = monthlyTotals(entries, year);
  const max = Math.max(1, ...months.map((m) => Math.abs(m.cash)));
  const current =
    months.find((m) => m.month === focus && focus <= today) ?? months.filter((m) => m.month <= today).pop();
  return (
    <section className="panel side-panel">
      <div className="flex flex-wrap gap-2 items-center justify-between">
        <h3>{year} 年現金流</h3>
        <span className="dim">選取月份查看收支明細</span>
      </div>
      <div className="flow-chart">
        {months.map(({ month, cash }, i) => {
          const future = month > today;
          return (
            <button
              key={month}
              disabled={future}
              onMouseEnter={() => {
                if (!future) setFocus(month);
              }}
              onFocus={() => setFocus(month)}
              onClick={() => select(month)}
              aria-label={i + 1 + ' 月' + (future ? '尚未到期' : '現金流 ' + money(cash))}
              aria-current={current?.month === month}
            >
              <span className="flow-column">
                {!future && (
                  <span
                    className={cash < 0 ? 'outflow' : 'inflow'}
                    style={{ height: (Math.abs(cash) / max) * 48 + '%' }}
                  />
                )}
              </span>
              {i + 1}月
            </button>
          );
        })}
      </div>
      <p className="dim mt-4" aria-live="polite">
        {current ? (
          <>
            {Number(current.month.slice(5))} 月 · 實收 {money(current.rent - current.offset)}　支出{' '}
            {money(current.cost)}　現金流{' '}
            <strong className={current.cash < 0 ? 'negative' : 'positive'}>{money(current.cash)}</strong>
          </>
        ) : (
          '尚未到統計期間'
        )}
      </p>
    </section>
  );
}

const metrics = {
  operating: '營運淨收益',
  netYield: '淨收益率',
  cash: '還貸後現金流',
  vacancy: '空置率',
  roi: '累積報酬率',
};
type Metric = keyof typeof metrics;
const keys = Object.keys(metrics) as Metric[];
export function Comparison({ ranking, year }: { ranking: ReturnType<typeof performance>; year: string }) {
  const [metric, setMetric] = useState<Metric>('operating');
  const [ascending, setAscending] = useState(false);
  const [expanded, setExpanded] = useState('');
  function sort(key: Metric) {
    setAscending(key === metric ? !ascending : false);
    setMetric(key);
  }
  const sorted = ranking.slice().sort((a, b) => {
    const x = a[metric],
      y = b[metric];
    if (x == null || y == null) return Number(x == null) - Number(y == null);
    return ascending ? x - y : y - x;
  });
  return (
    <>
      <div className="flex flex-wrap items-center gap-3 justify-between">
        <h3>{year} 年物件比較</h3>
        <div className="flex gap-2">
          <select
            className="work-input"
            aria-label="比較指標"
            value={metric}
            onChange={(e) => {
              setMetric(e.target.value as Metric);
              setAscending(false);
            }}
          >
            {keys.map((k) => (
              <option key={k} value={k}>
                {metrics[k]}
              </option>
            ))}
          </select>
          <button className="soft-action" aria-label="切換排序方向" onClick={() => sort(metric)}>
            {ascending ? '由小到大 ↑' : '由大到小 ↓'}
          </button>
        </div>
      </div>
      {!sorted.length ? (
        <div className="work-empty">
          <Link to="/properties?action=add">新增物件以開始比較 →</Link>
        </div>
      ) : (
        <table className="comparison">
          <thead>
            <tr>
              <th>物件</th>
              {keys.map((k) => (
                <th
                  key={k}
                  data-selected={metric === k}
                  aria-sort={metric === k ? (ascending ? 'ascending' : 'descending') : 'none'}
                >
                  <button onClick={() => sort(k)}>
                    {metrics[k]} {metric === k ? (ascending ? '↑' : '↓') : '↕'}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sorted.map((row, index) => {
              const { p } = row,
                f = p.finance,
                open = expanded === p.id;
              return (
                <Fragment key={p.id}>
                  <tr>
                    <th scope="row">
                      <button aria-expanded={open} onClick={() => setExpanded(open ? '' : p.id)}>
                        <span className="dim">{index + 1}　</span>
                        {p.propertyInternalId} <span className="positive">{open ? '−' : '＋'}</span>
                        <small>{p.address}</small>
                      </button>
                    </th>
                    {keys.map((k) => (
                      <td
                        key={k}
                        data-selected={metric === k}
                        className={(row[k] ?? 0) < 0 ? 'negative' : ''}
                      >
                        {k === 'operating' || k === 'cash' ? money(row[k]) : percent(row[k])}
                      </td>
                    ))}
                  </tr>
                  {open && (
                    <tr>
                      <td colSpan={6} className="expanded-unit">
                        <div>
                          {Object.entries({
                            租金收入: money(row.rent),
                            收支差額: money(row.net),
                            毛收益率: percent(f?.price ? row.rent / f.price : undefined),
                            營運淨收益: money(row.operating),
                            淨收益率: percent(row.netYield),
                            還貸後現金流: money(row.cash),
                            維修占比: percent(row.repairShare),
                            空置率: percent(row.vacancy),
                            空置損失估計: money(row.loss),
                            累積報酬率: percent(row.roi),
                            購入: money(f?.price),
                            估值: money(f?.value),
                            增值: money(row.appreciation),
                            剩餘本金: money(f?.principal),
                          }).map(([label, n]) => (
                            <span key={label}>
                              {label}
                              <b>{n}</b>
                            </span>
                          ))}
                        </div>
                        <Link
                          className="positive inline-block mt-4"
                          to={'/properties?view=' + encodeURIComponent(p.id)}
                        >
                          {f?.status || '出租用'} · 查看物件 →
                        </Link>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      )}
    </>
  );
}

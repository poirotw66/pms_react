import { Attachments } from './Attachments.tsx';
import { downloadReceipt } from '../lib/receipt.ts';
import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useData } from '../contexts/DataContext.tsx';
import { calculateRentPeriods } from '../lib/rentPeriods.ts';
import { collections, selectRows, sumBalances, type Row, type Group } from '../lib/collections.ts';
import { useToday } from './useToday.ts';
import { localDate } from '../lib/dates.ts';
import { recordPayment } from '../lib/payments.ts';
import type { Attachment } from '../types.ts';
import { Input, Button, Select } from './common/FormControls.tsx';
import { Modal } from './common/Modal.tsx';
const money = (n: number) => '$' + n.toLocaleString('zh-TW');
export default function Collections({
  side,
  children,
}: {
  side?: React.ReactNode;
  children?: React.ReactNode;
}) {
  const { data, setContracts } = useData();
  const home = !!side;
  const today = useToday();
  const [period, setPeriod] = useState('');
  const month = period || today.slice(0, 7);
  const [filter, setFilter] = useState<Group>('待收');
  const [sort, setSort] = useState<'due' | 'amount'>('due');
  const [limit, setLimit] = useState(8);
  const [search, setSearch] = useState('');
  const [receipt, setReceipt] = useState<{ contract: string; amount: number; id: string }>();
  const [issue, setIssue] = useState('');
  const { groups, duplicate, due, balance, cash, rate, covered, late } = React.useMemo(
    () => collections(data, month, today),
    [data, month, today],
  );
  const [selected, setSelected] = useState<Row>();
  const [date, setDate] = useState(today);
  const [amount, setAmount] = useState('');
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [method, setMethod] = useState('轉帳');
  function collect(event: React.FormEvent) {
    event.preventDefault();
    if (!selected?.period || !selected.lease) return;
    const { lease, period } = selected;
    if (
      !data.contracts.includes(lease) ||
      !Number.isSafeInteger(Number(amount)) ||
      Number(amount) < 1 ||
      Number(amount) > period.balance ||
      date > today ||
      (lease.settlement && date < lease.settlement.date)
    )
      return setIssue('請核對合約、收款日期與餘額。');
    const next = recordPayment(lease, {
      id: crypto.randomUUID(),
      attachments: attachments.length ? attachments : undefined,
      method,
      paymentDate: date,
      amount: Number(amount),
      isConfirmed: true,
      periodNumber: period.periodNumber,
    });
    const previous = calculateRentPeriods(lease);
    const revised = calculateRentPeriods(next);
    if (
      revised.some(
        (p, i) =>
          p.balance !== previous[i].balance - (p.periodNumber === period.periodNumber ? Number(amount) : 0),
      )
    )
      return setIssue('這筆款項會改變其他期別分攤，請從合約詳情核對。');
    if (setContracts(data.contracts.map((c) => (c === lease ? next : c)))) {
      setSelected(undefined);
      setReceipt({
        contract: lease.id,
        amount: Number(amount),
        id: next.paymentRecords[next.paymentRecords.length - 1].id,
      });
    } else setIssue('暫時無法儲存，請確認同步狀態後重試。');
  }
  function choose(group: Group) {
    setFilter(group);
    setReceipt(undefined);
    setSearch('');
    setLimit(8);
  }
  function start(row: Row) {
    setIssue('');
    setAttachments([]);
    setSelected(row);
    setAmount(String(row.period!.balance));
    setDate(today);
    setMethod('轉帳');
  }
  const tabs: Group[] = ['待收', '逾期', '今日', '已收齊', '全部'];
  const count = groups.待收.filter((r) => r.period?.balance).length;
  const active = filter === '往期欠租' && !groups.往期欠租.length ? '待收' : filter;
  const filtered = selectRows(groups[active], search, sort);
  const visible = home ? filtered.slice(0, limit) : filtered;
  return (
    <div className="work-page">
      <div className="page-heading">
        <div>
          <h2>{home ? Number(month.slice(5)) + ' 月收租總覽' : '收租明細'}</h2>
          <p>{home ? today.replace(/-/g, ' / ') : '依應收月份統計'} · 新臺幣</p>
        </div>
        {home ? (
          <Link className="soft-action" to="/tasks">
            待辦中心 →
          </Link>
        ) : (
          <input
            type="month"
            aria-label="收租月份"
            className="work-input"
            value={month}
            onChange={(e) => {
              setPeriod(e.target.value);
              choose('待收');
            }}
          />
        )}
      </div>
      <section className="rent-stats" aria-label="當月收租統計">
        <div>
          <span>收繳率</span>
          <strong className="positive">{rate == null ? '—' : (rate * 100).toFixed(1) + '%'}</strong>
          <div className="meter">
            <div style={{ width: (rate ?? 0) * 100 + '%' }} />
          </div>
        </div>
        <div>
          <span>{home ? '本月實收' : '當月實收'}</span>
          <strong>{money(cash)}</strong>
          <small>應收 {money(due)}</small>
        </div>
        <button onClick={() => choose('待收')}>
          <span>{home ? '本月待收' : '當月待收'} ↗</span>
          <strong>{money(balance)}</strong>
          <small>{count} 筆含未到期</small>
        </button>
        <button onClick={() => choose('逾期')}>
          <span>其中已逾期 ↗</span>
          <strong className={late ? 'negative' : ''}>{money(late)}</strong>
          <small>
            {groups.逾期.length} 筆
            {late > 0 && ' · 最久 ' + Math.max(...groups.逾期.map((r) => -r.days!)) + ' 天'}
          </small>
        </button>
      </section>
      {receipt &&
        data.contracts.some(
          (c) => c.id === receipt.contract && c.paymentRecords.some((p) => p.id === receipt.id),
        ) && (
          <div className="flex items-center justify-between gap-2 text-sm mb-4 positive" role="status">
            <Link to={'/contracts?view=' + encodeURIComponent(receipt.contract)}>
              已登記 {money(receipt.amount)} · 查看合約與收據 →
            </Link>
            <button className="p-2" aria-label="關閉收款提示" onClick={() => setReceipt(undefined)}>
              關閉
            </button>
          </div>
        )}
      {groups.待收.some((r) => r.review) && (
        <Link className="work-warning" to="/contracts">
          有年繳排程或重複收款待核對，統計包含原始紀錄 →
        </Link>
      )}
      {!!groups.往期欠租.length && (
        <button onClick={() => choose(active === '往期欠租' ? '待收' : '往期欠租')} className="work-warning">
          往期欠租 {groups.往期欠租.length} 筆 · {money(sumBalances(groups.往期欠租))}　
          {active === '往期欠租' ? '回當月' : '查看明細'} →
        </button>
      )}
      <div className={home ? 'work-grid' : ''}>
        <div className="min-w-0 space-y-5">
          <section className="panel rent-list">
            <div className="panel-heading">
              <h3>{active === '往期欠租' ? active : home ? '收租明細' : '租金清單'}</h3>
              <label className="row-search">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <circle cx="10" cy="10" r="7" />
                  <path d="m16 16 5 5" />
                </svg>
                <input
                  type="search"
                  className="work-input"
                  aria-label="搜尋收租紀錄"
                  value={search}
                  placeholder="物件、房客、合約"
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setLimit(8);
                  }}
                />
              </label>
            </div>
            <div className="work-tabs" aria-label="收租狀態">
              {tabs.map((tab) => (
                <button key={tab} aria-pressed={active === tab} onClick={() => choose(tab)}>
                  {tab} <span>{groups[tab].length}</span>
                </button>
              ))}
            </div>
            {active === '往期欠租' && (
              <p className="px-4 pt-3 text-sm text-danger-400">
                以下為所選月份前的逾期款項，不計入上方當月統計。
              </p>
            )}
            {search && (
              <p className="px-4 pt-3 text-sm text-surface-300">
                符合 {filtered.length} 筆 · 待收 {money(sumBalances(filtered))}
              </p>
            )}
            <div className="rent-line headings">
              <span>物件與承租人</span>
              <button onClick={() => setSort('due')}>應收日 {sort === 'due' ? '↑' : '↕'}</button>
              <span>狀態</span>
              <button className="text-right" onClick={() => setSort('amount')}>
                {active === '已收齊' ? '已收' : '金額'} {sort === 'amount' ? '↓' : '↕'}
              </button>
              <span />
            </div>
            {!filtered.length && (
              <div className="work-empty">
                {!data.properties.length ? (
                  <Link to="/properties?action=add">新增第一間物件 →</Link>
                ) : !data.contracts.length ? (
                  <Link to="/contracts?action=add">新增租約以建立收款排程 →</Link>
                ) : (
                  <>
                    <p>
                      {search
                        ? '沒有符合搜尋的紀錄'
                        : active === '待收' && due
                          ? '這個月的租金已收齊'
                          : '此分類目前沒有紀錄'}
                    </p>
                    <button className="positive mt-2" onClick={() => choose('全部')}>
                      查看全部物件
                    </button>
                  </>
                )}
              </div>
            )}
            {visible.map((row) => {
              const { lease: c, period: p, tenant, code, address, review, days } = row;
              const to = '/contracts?view=' + encodeURIComponent(c?.id ?? '');
              const receipts =
                p?.allocations.filter((a) => !a.payment.depositOffset && !duplicate.has(a.payment.id)) ?? [];
              return (
                <div className="rent-line" key={JSON.stringify([c?.id, p?.periodNumber, code, address])}>
                  <div className="unit">
                    {c ? (
                      <Link to={to} title={c.contractInternalId}>
                        {code} · {tenant}
                      </Link>
                    ) : (
                      <b>{code}</b>
                    )}
                    <small>{address}</small>
                    {c && !home && (
                      <small>
                        {c.contractInternalId}
                        {p && ' · 第 ' + p.periodNumber + ' 期'}
                      </small>
                    )}
                  </div>
                  <span className="due-date">
                    {p
                      ? localDate(p.dueDate)
                          .slice(active === '往期欠租' ? 0 : 5)
                          .replace(/-/g, '/')
                      : '—'}
                  </span>
                  <span
                    className={
                      'status ' +
                      (review
                        ? 'caution'
                        : p?.isPaid
                          ? 'positive'
                          : days == null
                            ? ''
                            : days < 0
                              ? 'negative'
                              : days === 0
                                ? 'caution'
                                : '')
                    }
                  >
                    {row.status}
                  </span>
                  <div className="amount">
                    {p ? money(p.balance || p.amount) : '—'}
                    {p && !!p.balance && p.balance < p.amount && (
                      <small>已抵 {money(p.amount - p.balance)}</small>
                    )}
                  </div>
                  {review ? (
                    <Link className="rent-action" to={to}>
                      核對
                    </Link>
                  ) : p?.balance ? (
                    <button className="rent-action" onClick={() => start(row)}>
                      收款
                    </button>
                  ) : c ? (
                    <Link className="rent-action muted" to={to}>
                      詳情
                    </Link>
                  ) : null}
                  {c && p && (receipts.length > 0 || !home) && (
                    <details className="receipt-line">
                      <summary>
                        {receipts.length ? '收據 PDF · ' + receipts.length + ' 筆' : '期別明細'}
                      </summary>
                      <p>
                        第 {p.periodNumber} 期 · {localDate(p.dueDate)} 到期 · 應收 {money(p.amount)} · 已抵扣{' '}
                        {money(p.amount - p.balance)} · 餘額 {money(p.balance)}
                      </p>
                      {receipts.map(({ payment }) => (
                        <button
                          key={payment.id}
                          className="block py-2 positive"
                          onClick={() =>
                            downloadReceipt(
                              c,
                              payment,
                              tenant,
                              address,
                              calculateRentPeriods(c)
                                .filter((period) =>
                                  period.allocations.some((a) => a.payment.id === payment.id),
                                )
                                .map((period) => period.periodNumber),
                            )
                          }
                        >
                          {payment.paymentDate} · {money(payment.amount)} 收據 PDF ↓
                        </button>
                      ))}
                    </details>
                  )}
                </div>
              );
            })}
            {visible.length < filtered.length && (
              <button className="w-full positive text-sm py-4" onClick={() => setLimit((n) => n + 10)}>
                顯示更多 · 尚有 {filtered.length - visible.length} 筆
              </button>
            )}
            <details className="help-text">
              <summary>已抵扣 {money(covered)} · 收繳率如何計算？</summary>
              實收按收款日統計，不含押金抵租。收繳率按所選月份的應收期別計算，包含已分攤的預繳、補繳及押金抵租。上方金額不受清單篩選影響。
            </details>
          </section>
          {children}
        </div>
        {side}
      </div>
      <Modal drawer isOpen={!!selected} onClose={() => setSelected(undefined)} title="登記收款">
        {selected?.period && (
          <form onSubmit={collect}>
            <p className="mb-3">
              {selected.code} · {selected.address} · {selected.tenant} · 第 {selected.period.periodNumber} 期
            </p>
            {selected.lease?.paymentRecords.some((r) => !r.isConfirmed) && (
              <p className="text-warning-400 mb-3">
                此合約有待確認收款，請勿重複登錄。
                <Link className="underline" to={'/contracts?view=' + encodeURIComponent(selected.lease.id)}>
                  前往核對
                </Link>
              </p>
            )}
            <Input
              label="收款日"
              name="date"
              type="date"
              required
              value={date}
              max={today}
              onChange={(e) => setDate(e.target.value)}
            />
            <Input
              name="amount"
              label="本次實收"
              required
              min="1"
              max={selected.period.balance}
              type="number"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
            <Select
              label="方式"
              required
              value={method}
              options={['轉帳', '現金', '支票', '其他'].map((value) => ({ value, label: value }))}
              onChange={(e) => setMethod(e.target.value)}
            />
            <Attachments items={attachments} change={setAttachments} title="收款憑證" />
            <label className="block mb-4">
              <input className="size-5 align-middle accent-primary-500" type="checkbox" required />{' '}
              已核對入帳，確認抵扣本期
            </label>
            {issue && (
              <p className="negative my-3" role="alert">
                {issue}
              </p>
            )}
            <Button type="submit" className="w-full">
              儲存收款
            </Button>
          </form>
        )}
      </Modal>
    </div>
  );
}

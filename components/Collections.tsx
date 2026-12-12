import { Attachments } from './Attachments.tsx';
import { downloadReceipt } from '../lib/receipt.ts';
import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useData } from '../contexts/DataContext.tsx';
import { calculateRentPeriods, RentPeriod } from '../lib/rentPeriods.ts';
import { annualIssue } from '../lib/leases.ts';
import { localDate } from '../lib/dates.ts';
import { duplicateReceipts, recordPayment } from '../lib/payments.ts';
import { Attachment, Contract } from '../types.ts';
import { Input, Button, Select } from './common/FormControls.tsx';
import { Modal } from './common/Modal.tsx';

const money = (n: number) => '$' + n.toLocaleString();
type Row = { lease?: Contract; period?: RentPeriod; property: string; tenant: string; status: string };

export default function Collections() {
  const { data, setContracts } = useData();
  const today = localDate();
  const [month, setMonth] = useState(today.slice(0, 7));
  const [search, setSearch] = useState('');
  const [onlyDue, setOnlyDue] = useState(false);
  const [selected, setSelected] = useState<Row>();
  const [date, setDate] = useState(today);
  const [amount, setAmount] = useState('');
  const [attachments,setAttachments] = useState<Attachment[]>([]);
  const [method, setMethod] = useState('轉帳');
  const duplicate = duplicateReceipts(data.contracts);
  const rows: Row[] = [];
  for (const property of data.properties) {
    const label = property.propertyInternalId + ' · ' + property.address;
    const leases = data.contracts.filter(
      (c) =>
        c.propertyId === property.id && c.startDate.slice(0, 7) <= month && c.endDate.slice(0, 7) >= month,
    );
    if (!leases.length)
      rows.push({
        property: label,
        tenant: '—',
        status:
          property.finance?.status && property.finance.status !== '出租用' ? property.finance.status : '空置',
      });
    for (const lease of leases) {
      const tenant = data.tenants.find((t) => t.id === lease.tenantId)?.name ?? '待核對';
      const periods = calculateRentPeriods(lease).filter((p) => localDate(p.dueDate).startsWith(month));
      const review = annualIssue(lease) || lease.paymentRecords.some((p) => duplicate.has(p.id));
      if (!periods.length)
        rows.push({ lease, tenant, property: label, status: review ? '待核對' : '本月無應收' });
      for (const period of periods) {
        const status = review
          ? '待核對'
          : period.isPaid
            ? '已收齊'
            : localDate(period.dueDate) < today
              ? '逾期'
              : period.allocations.length
                ? '部分收款'
                : localDate(period.dueDate) === today
                  ? '今日到期'
                  : '未到期';
        rows.push({ lease, period, tenant, property: label, status });
      }
    }
  }
  const filtered = rows
    .filter(
      (r) =>
        (!onlyDue || r.period?.balance || r.status === '待核對') &&
        [r.tenant, r.property, r.lease?.contractInternalId]
          .join(' ')
          .toLowerCase()
          .includes(search.trim().toLowerCase()),
    )
    .sort((a, b) => (a.period?.dueDate.getTime() ?? Infinity) - (b.period?.dueDate.getTime() ?? Infinity));
  const billed = filtered.reduce((s, r) => s + (r.period?.amount ?? 0), 0);
  const balance = filtered.reduce((s, r) => s + (r.period?.balance ?? 0), 0);
  function collect(event: React.FormEvent) {
    event.preventDefault();
    if (!selected?.period || !selected.lease) return;
    const { lease, period } = selected;
    if (
      !data.contracts.includes(lease) ||
      Number(amount) > period.balance ||
      date > today ||
      (lease.settlement && date < lease.settlement.date)
    )
      return alert('請核對合約、收款日期與餘額。');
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
      return alert('這筆款項會改變其他期別分攤，請從合約詳情核對。');
    if (setContracts(data.contracts.map((c) => (c === lease ? next : c)))) setSelected(undefined);
  }
  return (
    <div className="p-4 lg:p-8 space-y-5">
      <div className="flex flex-wrap gap-3 items-center">
        <input
          aria-label="收租月份"
          type="month"
          className="input-modern rounded-xl p-3 bg-surface-800"
          value={month}
          onChange={(e) => setMonth(e.target.value || today.slice(0, 7))}
        />
        <input
          aria-label="搜尋收租紀錄"
          className="input-modern order-last w-full sm:order-none sm:w-auto sm:min-w-48 sm:flex-1 p-3 rounded-xl bg-surface-800"
          placeholder="搜尋物件、房客或合約"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <label className="text-sm">
          <input type="checkbox" checked={onlyDue} onChange={(e) => setOnlyDue(e.target.checked)} />{' '}
          只看待收與待核對
        </label>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {Object.entries({ 應收: billed, 已抵扣: billed - balance, 待收: balance }).map(([title, n]) => (
          <div key={title} className="glass-card rounded-2xl p-3 sm:p-5">
            <p className="text-xs text-surface-400">{title}</p>
            <strong className="text-sm sm:text-2xl break-all">{money(n)}</strong>
          </div>
        ))}
      </div>
      <p className="text-xs text-surface-400">
        依應收月份與篩選結果統計，含截至今天已確認的補繳及預繳。點合約編號可查歷史或確認待入帳款項。
      </p>
      {rows.some((r) => r.status === '待核對') && (
        <Link className="text-warning-400 block" to="/contracts">
          排程或重複收款待核對，總額暫含原紀錄 →
        </Link>
      )}
      <div className="glass-card rounded-2xl divide-y divide-white/10">
        {!filtered.length && <p className="p-6 text-surface-400">本月沒有符合的物件。</p>}
        {filtered.map(({ property, tenant, period: p, lease: c, status }, i) => (
          <div key={i} className="p-4 grid gap-4 lg:grid-cols-[2fr_3fr_1fr] items-center text-sm">
            <div>
              <p className="font-semibold break-words">{property}</p>
              <p className="text-surface-400">
                {tenant}{' '}
                {c && (
                  <Link
                    className="text-primary-400 underline"
                    to={'/contracts?view=' + encodeURIComponent(c.id)}
                  >
                    {c.contractInternalId}
                  </Link>
                )}
              </p>
              {p && (
                <small>
                  第 {p.periodNumber} 期 · {localDate(p.dueDate)} 到期
                </small>
              )}
            </div>
            <div className="grid grid-cols-3 gap-2">
              {p &&
                [p.amount, p.amount - p.balance, p.balance].map((n, j) => (
                  <div key={j}>
                    <p className="text-xs text-surface-400">{['應收', '已抵扣', '待收'][j]}</p>
                    {money(n)}
                  </div>
                ))}
            </div>
            <div className="flex items-center flex-wrap gap-2 lg:justify-end">
              <span
                className={
                  status.includes('逾期')
                    ? 'text-danger-400'
                    : status === '已收齊'
                      ? 'text-primary-400'
                      : 'text-warning-400'
                }
              >
                {status}
              </span>
              {c && p && p.allocations.filter(a=>!a.payment.depositOffset && !duplicate.has(a.payment.id)).map(({payment})=>
                <button key={payment.id} className="text-xs py-2 text-primary-400"
                  onClick={()=>downloadReceipt(c,payment,tenant,data.properties.find(x=>x.id===c.propertyId)?.address??'',
                    calculateRentPeriods(c).filter(period=>period.allocations.some(a=>a.payment.id===payment.id)).map(period=>period.periodNumber))}>
                  {payment.paymentDate} · {money(payment.amount)} 收據 PDF ↓
                </button>)}
              {p && p.balance > 0 && status !== '待核對' && (
                <Button
                  size="sm"
                  onClick={() => {
                    setAttachments([]);
                    setSelected(filtered[i]);
                    setAmount(String(p.balance));
                    setDate(today);
                    setMethod('轉帳');
                  }}
                >
                  收款
                </Button>
              )}
            </div>
          </div>
        ))}
      </div>
      <Modal isOpen={!!selected} onClose={() => setSelected(undefined)} title="登記收款">
        {selected?.period && (
          <form onSubmit={collect}>
            <p className="mb-3">
              {selected.property} · {selected.tenant} · 第 {selected.period.periodNumber} 期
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
            <Attachments items={attachments} change={setAttachments} title="收款憑證"/>
            <label className="block mb-4">
              <input type="checkbox" required /> 已核對入帳，確認抵扣本期
            </label>
            <Button type="submit">儲存收款</Button>
          </form>
        )}
      </Modal>
    </div>
  );
}

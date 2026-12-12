import React from 'react';
import { Link } from 'react-router-dom';
import { useData } from '../contexts/DataContext.tsx';
import { summarize } from '../lib/portfolio.ts';
import { warrantyEnd } from '../lib/warranty.ts';
import { rateAt } from '../lib/rentPeriods.ts';
import { localDate } from '../lib/dates.ts';
import { duplicateReceipts } from '../lib/payments.ts';

export const PropertySummary: React.FC<{ propertyId: string }> = ({ propertyId }) => {
  const { data } = useData();
  const finance = data.properties.find(p=>p.id===propertyId)?.finance;
  const totals = summarize(data, new Date(), propertyId);
  const duplicates = duplicateReceipts(data.contracts);
  const history = data.contracts.filter(c => c.propertyId === propertyId);
  const tenant = (id: string) => data.tenants.find(t => t.id === id)?.name || '待核對';
  return <section className="space-y-4 text-sm text-surface-300">
    <div className="flex justify-between items-center">
      <h4 className="text-primary-400 font-semibold">租賃與收支</h4>
      <span className="badge badge-info">{totals.leases.length ? '出租中' : totals.rentable ? '空置' : data.properties.find(p=>p.id===propertyId)?.finance?.status}</span>
    </div>
    {finance && <div className="space-y-1 text-surface-400">
      <p>{[finance.floor,finance.layout,finance.built && '完工 '+finance.built].filter(Boolean).join(' · ')}</p>
      {finance.value != null && <p>估值 ${finance.value.toLocaleString()} · {finance.valued || '估值日期待補'}</p>}
      {finance.principal != null && <p>{finance.bank} · 貸款餘額 ${finance.principal.toLocaleString()} {finance.rate!=null && ' · 年利率 '+finance.rate+'%'} {finance.installment!=null && ' · 每月還款 $'+finance.installment.toLocaleString()}</p>}
    </div>}
    {history.some(c => c.paymentRecords?.some(p => duplicates.has(p.id))) &&
      <p className="text-warning-400">有跨合約重複收款，金額尚待核對。</p>}
    {history.map(c => <div key={c.id} className="flex flex-wrap justify-between gap-2">
      <span>{tenant(c.tenantId)} · {c.contractInternalId} · 每月 ${rateAt(c,localDate()).toLocaleString()}</span>
      <span>{c.startDate} 至 {c.endDate} · {totals.leases.includes(c) ? '在租' : '非在租'}</span>
    </div>)}
    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
      {Object.entries({
        '到期未收': totals.arrears, '尚持押金': totals.held, '今年租金入帳': totals.income,
        '今年維修': totals.repairs, '其他支出': totals.other, '今年購入設備': totals.purchases, '今年收支差額': totals.net,
      }).map(([label, amount]) => <div key={label} className="rounded-xl bg-surface-800/60 p-3">
        <p className="text-xs text-surface-400">{label}</p><strong>${amount.toLocaleString()}</strong>
      </div>)}
    </div>
    <div className="flex justify-between gap-2 flex-wrap">
      <h4 className="text-primary-400 font-semibold">列管資產 · {totals.assets.length} 件 · 購入合計 ${totals.cost.toLocaleString()}</h4>
      <Link className="underline" to={`/property-assets?property=${encodeURIComponent(propertyId)}`}>管理這間的資產</Link>
    </div>
    {totals.assets.map(a => <p key={a.id}>{a.nameBrandModel} · ${a.purchasePrice.toLocaleString()} · 保固到期 {warrantyEnd(a) ?? '待確認'}</p>)}
    <h4 className="text-primary-400 font-semibold">房客報修 · {totals.requests.length} 筆</h4>
    {totals.requests.map(r => <p key={r.id}>{r.requestDate} · {tenant(r.tenantId)} · {r.description} · {r.status}
      {r.resolutionDetails?.vendor && ` · ${r.resolutionDetails.vendor}`}
      {r.resolutionDetails?.cost != null && ` · $${r.resolutionDetails.cost.toLocaleString()}`}</p>)}
    <p className="text-xs text-surface-400">房客報修與下方自行登錄的維修分開計費，同一筆支出請勿重複登錄。</p>
  </section>;
};

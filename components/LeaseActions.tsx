import React, { useState } from 'react';
import { Contract, PaymentCycle, Settlement } from '../types.ts';
import { annualIssue, editIssue, heldDeposit, renew, settle } from '../lib/leases.ts';
import { calculateRentPeriods } from '../lib/rentPeriods.ts';
import { localDate } from '../lib/dates.ts';
import { Button, Input, Select, TextArea } from './common/FormControls.tsx';

interface Props {
  contract: Contract;
  save: (c: Contract) => boolean;
  startRenewal: (c: Contract) => void;
  duplicate: boolean;
}
export const LeaseActions: React.FC<Props> = ({ contract: c, save, startRenewal, duplicate }) => {
  const [mode, setMode] = useState('');
  const [date, setDate] = useState('');
  const [amount, setAmount] = useState('');
  const [input, setInput] = useState<Settlement>({
    date: localDate(),
    rent: 0,
    utilities: 0,
    damage: 0,
    refund: 0,
    notes: '',
  });
  const periods = calculateRentPeriods(c);
  const options = periods.filter(
    (p) =>
      localDate(p.startDate) >= localDate() &&
      localDate(p.startDate) > c.startDate &&
      !p.allocations.length &&
      !c.rates?.some((r) => r.date === localDate(p.startDate)),
  );
  const refund = heldDeposit(c) - input.rent - input.utilities - input.damage;
  const toggle = (name: string) => setMode(mode === name ? '' : name);
  const changeRate = (e: React.FormEvent) => {
    e.preventDefault();
    const next = {
      ...c,
      rates: [...(c.rates ?? []), { date, amount: Number(amount) }].sort((a, b) =>
        a.date.localeCompare(b.date),
      ),
    };
    if (!options.some((p) => localDate(p.startDate) === date)) return alert('請選擇未收款的期別。');
    if (periods.some((p) => localDate(p.startDate) >= date && p.allocations.length))
      return alert('後續已有預收款，請先核對。');
    const issue = editIssue(c, next);
    if (issue) return alert(issue);
    if (save(next)) setMode('');
  };
  const checkout = (e: React.FormEvent) => {
    e.preventDefault();
    if (duplicate) return alert('請先核對跨合約重複收款。');
    try {
      const next = settle(c, { ...input, refund });
      if (confirm(`確認已退款 $${refund.toLocaleString()} 並完成押金結算？結算後將鎖定合約及原有收款。`))
        save(next);
    } catch (error) {
      alert((error as Error).message);
    }
  };
  const done = c.settlement;
  return (
    <section className="space-y-3 text-sm text-surface-300">
      {annualIssue(c) && <p className="text-warning-400">{annualIssue(c)}</p>}
      {c.handover && <p>入住點交 · {c.handover}</p>}
      {c.evidence && <Evidence url={c.evidence} />}
      {c.rates?.map((r) => (
        <div key={r.date}>
          自 {r.date} 起每月 ${r.amount.toLocaleString()}
          {!done && r.date > localDate() && (
            <button
              className="ml-2 text-warning-400"
              onClick={() => {
                const next = { ...c, rates: c.rates!.filter((x) => x !== r) };
                const issue = editIssue(c, next);
                if (issue) return alert(issue);
                if (confirm('取消這次未生效的調租？')) save(next);
              }}
            >
              取消調租
            </button>
          )}
        </div>
      ))}
      {c.removedPayments?.map((r, i) => (
        <p key={i}>
          {r.date} 作廢 · {r.record.paymentDate} ${r.record.amount.toLocaleString()} · {r.reason}
        </p>
      ))}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={() => startRenewal(renew(c))}>
          續約一年
        </Button>
        {!done && c.paymentCycle !== PaymentCycle.ANNUALLY && options.length > 0 && (
          <Button size="sm" variant="secondary" onClick={() => toggle('rate')}>
            設定調租
          </Button>
        )}
        {!done && (
          <Button size="sm" variant="secondary" onClick={() => toggle('exit')}>
            退租結算
          </Button>
        )}
      </div>
      {mode === 'rate' && (
        <form onSubmit={changeRate}>
          <Select
            label="生效期別"
            name="rateDate"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            required
            options={options.map((p) => ({ value: localDate(p.startDate), label: localDate(p.startDate) }))}
          />
          <Input
            label="新月租金"
            name="newRate"
            type="number"
            min="1"
            required
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
          <Button type="submit">儲存調租</Button>
        </form>
      )}
      {done ? (
        <div className="p-4 rounded-xl bg-surface-800">
          <p>
            {done.date} 已結算 · 抵租 ${done.rent} · 水電 ${done.utilities} · 損壞 ${done.damage} · 退款 $
            {done.refund}
          </p>
          <p>{done.notes}</p>
          {done.evidence && <Evidence url={done.evidence} />}
        </div>
      ) : (
        mode === 'exit' &&
        (c.endDate > localDate() ? (
          <p>提前退租請先編輯合約結束日期，核對末期租金及預收款後再結算。</p>
        ) : (
          <form onSubmit={checkout} className="rounded-xl p-4 bg-surface-800">
            <Input
              label="結算及退款日"
              name="settledDate"
              required
              type="date"
              min={c.endDate}
              max={localDate()}
              value={input.date}
              onChange={(e) => setInput({ ...input, date: e.target.value })}
            />
            <div className="grid sm:grid-cols-3 gap-2">
              {(['rent', 'utilities', 'damage'] as const).map((k, i) => (
                <Input
                  key={k}
                  label={['押金抵租', '水電費', '損壞費用'][i]}
                  name={k}
                  type="number"
                  min="0"
                  value={input[k] || ''}
                  placeholder="0"
                  onChange={(e) => setInput({ ...input, [k]: Number(e.target.value) })}
                />
              ))}
            </div>
            <TextArea
              label="退租點交與扣款原因"
              name="notes"
              value={input.notes}
              onChange={(e) => setInput({ ...input, notes: e.target.value })}
            />
            <Input
              label="點交照片或收據連結"
              name="evidence"
              type="url"
              pattern="https://.+"
              value={input.evidence ?? ''}
              onChange={(e) => setInput({ ...input, evidence: e.target.value })}
            />
            <p className="mb-3">應退押金 ${refund.toLocaleString()} · 未抵完的租金仍會列為待收</p>
            <Button disabled={refund < 0} type="submit">
              確認已退款並結算
            </Button>
          </form>
        ))
      )}
    </section>
  );
};

export const Evidence = ({ url }: { url: string }) =>
  /^https:\/\//.test(url) ? (
    <a className="text-primary-400 underline" href={url} target="_blank" rel="noopener noreferrer">
      查看附件
    </a>
  ) : null;

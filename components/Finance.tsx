import { CashFlow, Comparison } from './FinanceInsights.tsx';
import { annualRows, performance } from '../lib/performance.ts';
import React, { useState } from 'react';
import { useData } from '../contexts/DataContext.tsx';
import { csv, ledger, valuation } from '../lib/finance.ts';
import { localDate } from '../lib/dates.ts';
import { Button, Input, Select } from './common/FormControls.tsx';
import { Modal } from './common/Modal.tsx';
import { Expense, Property } from '../types.ts';
import { duplicateReceipts } from '../lib/payments.ts';

const categories = ['管理費', '水電瓦斯', '房屋稅', '地價稅', '保險', '貸款本金', '貸款利息', '裝修', '其他'];
const money = (n: number) => (n < 0 ? '−$' : '$') + Math.abs(n).toLocaleString('zh-TW');
const fields = [
  ['purchased', '購入日期', 'date'],
  ['price', '購入價格', 'number'],
  ['value', '目前估值', 'number'],
  ['valued', '估值日期', 'date'],
  ['principal', '剩餘本金（無貸款填 0）', 'number'],
  ['bank', '貸款銀行', 'text'],
  ['rate', '年利率（%）', 'number'],
  ['installment', '每月還款額', 'number'],
  ['houseTaxDue', '房屋稅繳款日', 'date'],
  ['landTaxDue', '地價稅繳款日', 'date'],
  ['built', '完工日期', 'date'],
  ['floor', '樓層', 'text'],
  ['layout', '格局', 'text'],
] as const;
export function PropertyFields({ property, change }: { property: Property; change: (p: Property) => void }) {
  const f = property.finance ?? {};
  return (
    <details className="mb-5 rounded-xl p-3 bg-surface-800/60">
      <summary className="cursor-pointer text-primary-400">房產估值、貸款、稅務提醒與格局</summary>
      <div className="grid gap-x-3 sm:grid-cols-2 mt-4">
        <Select
          label="用途"
          required
          value={f.status ?? '出租用'}
          onChange={(e) => change({ ...property, finance: { ...f, status: e.target.value } })}
          options={['出租用', '裝修中', '自住', '已出售'].map((value) => ({ value, label: value }))}
        />
        {fields.map(([key, label, type]) => (
          <Input
            key={key}
            name={key}
            label={label}
            type={type}
            min={type === 'number' ? 0 : undefined}
            step={key === 'rate' ? '0.001' : undefined}
            max={type === 'date' && !key.endsWith('Due') ? localDate() : undefined}
            value={f[key] ?? ''}
            onChange={(e) =>
              change({
                ...property,
                finance: {
                  ...f,
                  [key]:
                    e.target.value === ''
                      ? undefined
                      : type === 'number'
                        ? Number(e.target.value)
                        : e.target.value,
                },
              })
            }
          />
        ))}
      </div>
      <p className="text-xs text-surface-400">貸款資料僅供查閱，實際還款請在收支頁分別登錄本金及利息。</p>
    </details>
  );
}

export default function Finance() {
  const { data, setProperties } = useData();
  const today = localDate();
  const [period, setPeriod] = useState(today.slice(0, 7));
  const [annual, setAnnual] = useState(true);
  const [id, setId] = useState('');
  const [draft, setDraft] = useState<Expense>();
  const [target, setTarget] = useState('');
  const properties = data.properties.filter((p) => !id || p.id === id);
  const valuationData = valuation(properties);
  const year = period.slice(0, 4);
  const all = ledger(data, year, id);
  const ranking = React.useMemo(() => performance(data, year, id, today), [data, year, id, today]);
  const [showLedger, setShowLedger] = useState(false);
  const details = React.useRef<HTMLDivElement>(null);
  const openMonth = (month: string) => {
    setPeriod(month);
    setAnnual(false);
    setShowLedger(true);
    details.current?.scrollIntoView({ block: 'start' });
  };
  const rows = all.filter((r) => annual || r.date.startsWith(period));
  const income = rows.reduce((s, r) => s + r.income, 0);
  const cost = rows.reduce((s, r) => s + r.expense, 0);
  const options = data.properties.map((p) => ({
    value: p.id,
    label: p.propertyInternalId + ' · ' + p.address,
  }));
  async function exportWorkbook() {
    if (!confirm('將下載未加密的 Excel 收支明細，請妥善保存。')) return;
    try {
      const { default: write } = await import('write-excel-file/browser');
      const heading = ['日期', '物件編號', '分類', '收入', '支出', '備註'].map((value) => ({
        value,
        fontWeight: 'bold' as const,
        backgroundColor: '#115E59',
        color: '#FFFFFF',
      }));
      const number = (value: number) => ({ value, format: '#,##0;[Red](#,##0);"-"' });
      const records = rows.map((r) => [
        r.date,
        data.properties.find((p) => p.id === r.propertyId)?.propertyInternalId ?? '未知',
        r.category,
        number(r.income),
        number(r.expense),
        r.note,
      ]);
      await write(
        [
          heading,
          ...records,
          ['合計', '', '', number(income), number(cost), ''],
          ['收支差額', '', '', number(income - cost), '', ''],
        ],
        {
          sheet: '收支明細',
          stickyRowsCount: 1,
          columns: [16, 18, 18, 18, 18, 45].map((width) => ({ width })),
        },
      ).toFile('pms-' + (annual ? year : period) + '.xlsx');
    } catch {
      alert('Excel 匯出失敗，請確認網路或選擇 CSV。');
    }
  }
  function exportRows(summary = false) {
    if (!confirm('將下載未加密的 CSV 收支明細，請妥善保存。')) return;
    const text = csv(
      summary
        ? annualRows(all, year)
        : [
            ['日期', '物件編號', '分類', '收入', '支出', '備註'],
            ...rows.map((r) => [
              r.date,
              data.properties.find((p) => p.id === r.propertyId)?.propertyInternalId ?? '未知',
              r.category,
              r.income,
              r.expense,
              r.note,
            ]),
          ],
    );
    const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'pms-' + (summary ? year + '-summary' : annual ? year : period) + '.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function save(e: React.FormEvent) {
    e.preventDefault();
    if (!draft || !data.properties.some((p) => p.id === target)) return;
    if (
      setProperties(
        data.properties.map((p) =>
          p.id === target ? { ...p, expenses: [...(p.expenses ?? []), draft] } : p,
        ),
      )
    )
      setDraft(undefined);
  }
  return (
    <div className="work-page space-y-5">
      <div className="page-heading">
        <h2>財務總覽</h2>
        <div className="flex gap-2">
          <select
            className="work-input"
            aria-label="匯出報表"
            value=""
            onChange={(e) => {
              const type = e.target.value;
              if (type === 'xlsx') void exportWorkbook();
              else if (type) exportRows(type === 'summary');
            }}
          >
            <option value="" disabled>
              匯出報表
            </option>
            <option value="xlsx" disabled={!rows.length}>
              Excel 明細
            </option>
            <option value="csv" disabled={!rows.length}>
              CSV 明細
            </option>
            <option value="summary" disabled={!all.length}>
              {year} 年度彙總 CSV
            </option>
          </select>
          <Button
            className="whitespace-nowrap"
            disabled={!options.length}
            onClick={() => {
              setTarget(id || options[0].value);
              setShowLedger(true);
              setDraft({ id: crypto.randomUUID(), category: categories[0], amount: 0, date: today });
            }}
          >
            新增支出
          </Button>
        </div>
      </div>
      <div className="finance-filters flex flex-wrap items-center gap-3">
        <select
          aria-label="物件篩選"
          className="max-w-full p-3 rounded-xl bg-surface-800"
          value={id}
          onChange={(e) => setId(e.target.value)}
        >
          <option value="">全部物件</option>
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <input
          className="p-3 rounded-xl bg-surface-800"
          type="month"
          aria-label="統計年月"
          value={period}
          onChange={(e) => setPeriod(e.target.value || today.slice(0, 7))}
        />
        <label>
          <input type="checkbox" checked={annual} onChange={(e) => setAnnual(e.target.checked)} /> 全年
        </label>
      </div>
      <section className="finance-totals panel">
        {Object.entries({ 租金收入: income, 支出: cost, 收支差額: income - cost }).map(([label, n]) => (
          <div key={label}>
            <span className="dim">
              {label} · {annual ? year : period}
            </span>
            <strong className={n < 0 ? 'negative' : label === '收支差額' ? 'positive' : ''}>
              {money(n)}
            </strong>
          </div>
        ))}
      </section>
      <details className="panel help-text">
        <summary>
          目前房產淨值　{valuationData.count ? money(valuationData.equity) : '待補估值與貸款資料'}　·　已計入{' '}
          {valuationData.count} 間
        </summary>
        <p>
          估值 {money(valuationData.value)} · 剩餘本金 {money(valuationData.debt)}
          。僅計入兩者都已填寫的持有物件，尚缺 {valuationData.missing} 間，請從物件編輯填寫。
        </p>
        <p>
          收支差額含押金抵租、設備購入及已登錄的還款，不含買賣房產價款。固定支出依設定日期入帳。現金流另扣除押金抵租。
        </p>
      </details>
      {duplicateReceipts(data.contracts).size > 0 && (
        <p className="caution">有重複收款待核對，目前統計包含原始紀錄。</p>
      )}
      <CashFlow entries={all} today={today} year={year} select={openMonth} />
      <div className="work-tabs panel scroll-mt-24" ref={details}>
        <button aria-pressed={!showLedger} onClick={() => setShowLedger(false)}>
          投資績效
        </button>
        <button aria-pressed={showLedger} onClick={() => setShowLedger(true)}>
          收支明細 · {annual ? year : period}
        </button>
      </div>
      {!showLedger && (
        <section className="panel side-panel space-y-4">
          <Comparison ranking={ranking} year={year} />
          <details className="text-xs text-surface-400 leading-relaxed">
            <summary className="cursor-pointer">計算方式與缺少資料的影響</summary>
            <p>
              毛／淨收益率為當年租金／營運淨收益各自除以購入價，未年化。營運支出不含貸款本息與購入設備。維修占比為維修費除以租金。
            </p>
            <p>
              現金流從收支差額扣除押金抵租，只計已登錄的貸款本息。累積報酬率以購入至今的收支差額加回已還本金與目前增值，再除以購入價，未含買賣費用。
            </p>
            <p>
              出租物件按該年購入後持有日數計算未出租比例。空置損失以最近租約的月租乘 12 再除以 365
              估算每日損失。缺資料顯示「—」，未登錄的收支及租期會影響估算。
            </p>
          </details>
        </section>
      )}
      {showLedger && (
        <section className="glass-card rounded-2xl p-5 space-y-3">
          <h2 className="font-semibold">收支明細 · {rows.length} 筆</h2>
          {rows.map((r, i) => (
            <div
              key={i}
              className="flex flex-wrap gap-2 justify-between text-sm border-t border-white/5 pt-3"
            >
              <span>
                {r.date} · {data.properties.find((p) => p.id === r.propertyId)?.propertyInternalId} ·{' '}
                {r.category} · {r.note}
              </span>
              <strong className={r.income ? 'text-primary-400' : 'text-surface-300'}>
                {r.income ? '+' : '−'}
                {money(r.income || r.expense)}
              </strong>
            </div>
          ))}
          <details>
            <summary className="cursor-pointer text-sm text-surface-400">
              手動與固定支出設定（全部日期）
            </summary>
            {properties.map((p) =>
              p.expenses?.map((x) => (
                <div key={x.id} className="flex flex-wrap gap-2 text-sm my-3">
                  {p.propertyInternalId} · {x.date} {x.through && '每月到 ' + x.through} · {x.category} ·{' '}
                  {money(x.amount)}
                  <button
                    className="text-danger-400"
                    onClick={() => {
                      if (confirm('確定移除這筆設定及其全部歷史支出？'))
                        setProperties(
                          data.properties.map((q) =>
                            p === q ? { ...p, expenses: p.expenses?.filter((a) => a !== x) } : q,
                          ),
                        );
                    }}
                  >
                    移除
                  </button>
                </div>
              )),
            )}
          </details>
        </section>
      )}
      {draft && (
        <Modal drawer isOpen onClose={() => setDraft(undefined)} title="新增支出">
          <form onSubmit={save}>
            <Select
              label="物件"
              required
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              options={options}
            />
            <Select
              label="分類"
              required
              value={draft.category}
              onChange={(e) => setDraft({ ...draft, category: e.target.value })}
              options={categories.map((value) => ({ value, label: value }))}
            />
            <Input
              label="金額"
              name="amount"
              type="number"
              min="1"
              required
              value={draft.amount || ''}
              onChange={(e) => setDraft({ ...draft, amount: Number(e.target.value) })}
            />
            <Input
              label="支出日"
              name="date"
              type="date"
              required
              value={draft.date}
              onChange={(e) => setDraft({ ...draft, date: e.target.value })}
            />
            <Input
              label="每月重複至（單次請留空）"
              name="through"
              type="date"
              min={draft.date}
              value={draft.through ?? ''}
              onChange={(e) => setDraft({ ...draft, through: e.target.value || undefined })}
            />
            <Input
              label="備註"
              name="note"
              value={draft.note ?? ''}
              onChange={(e) => setDraft({ ...draft, note: e.target.value })}
            />
            <Button type="submit">儲存支出</Button>
          </form>
        </Modal>
      )}
    </div>
  );
}

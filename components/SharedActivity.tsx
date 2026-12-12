import { useEffect, useState } from 'react';
import type { PaymentRecord } from '../types.ts';
import type { SharedWorkspace } from '../contexts/DataContext.tsx';
import type { Difference, HistoryEvent } from '../lib/reconcile.ts';
import { DATA_LABELS } from '../services/backup.ts';
import { Modal } from './common/Modal.tsx';

const labels: Record<string, string> = {
  paymentRecords: '收款',
  rentAmount: '租金',
  deposit: '押金',
  settlement: '結算',
  depositReturned: '已退押金',
  name: '姓名',
  phone: '電話',
  address: '地址',
  startDate: '起租日',
  endDate: '到期日',
  finance: '財務',
  expenses: '支出',
  repairHistory: '維修',
  attachments: '附件',
  status: '狀態',
  description: '內容',
  tenantId: '房客',
  propertyId: '物件',
  contractInternalId: '合約編號',
  propertyInternalId: '物件編號',
};
function displayValue(field: string, value: unknown): string {
  if (value == null || value === '') return '未設定';
  if (field === 'idNumber') return '••••' + String(value).slice(-4);
  if (typeof value === 'boolean') return value ? '是' : '否';
  if (typeof value === 'number') return value.toLocaleString('zh-TW');
  if (Array.isArray(value)) {
    if (!value.length) return '無';
    if (field === 'paymentRecords')
      return value
        .map((r: PaymentRecord) =>
          [
            r.paymentDate,
            r.periodNumber ? '第 ' + r.periodNumber + ' 期' : '自動分攤',
            '$' + r.amount.toLocaleString('zh-TW'),
            r.method,
            r.isConfirmed ? '已確認' : '待確認',
            r.attachments?.map((a) => a.name).join('、'),
          ]
            .filter(Boolean)
            .join(' · '),
        )
        .join('\n');
    return value.map((item) => displayValue('', item)).join('\n');
  }
  if (typeof value === 'object')
    return Object.entries(value)
      .map(([k, v]) => (labels[k] || k) + ' · ' + displayValue(k, v))
      .join('、');
  return String(value);
}
const actions = { add: '新增', update: '修改', delete: '刪除' };

export function SharedActivity({ workspace }: { workspace: SharedWorkspace }) {
  const [events, setEvents] = useState<HistoryEvent[]>();
  const [message, setMessage] = useState('');
  const [trash, setTrash] = useState(false);
  useEffect(() => {
    let live = true;
    workspace
      .history()
      .then((items) => {
        if (live) setEvents(items);
      })
      .catch((e) => {
        if (live) setMessage(e.message);
      });
    return () => {
      live = false;
    };
  }, [workspace.history]);
  return (
    <div className="space-y-3 text-sm">
      <p>
        目前入口 · {workspace.email}
        。入口僅識別連線方式，無法確認本人。儲存表單後會自動同步，請等候「已同步」再關閉。
      </p>
      <div className="flex gap-4">
        {['操作紀錄', '資源回收桶'].map((title, i) => (
          <button
            key={title}
            className={trash === !!i ? 'text-primary-400 border-b' : ''}
            onClick={() => setTrash(!!i)}
          >
            {title}
          </button>
        ))}
      </div>
      <p className="text-surface-400">
        保留最近 100 次系統寫入。直接編輯試算表的操作不會列入。復原合約前請先復原相關物件與房客。
      </p>
      {message && <p role="alert">{message}</p>}
      {!events && !message && <p>讀取中…</p>}
      {events && !events.some((e) => e.changes.some((c) => !trash || c.removed)) && <p>目前沒有紀錄</p>}
      {events?.map(({ actor, at, changes }, i) => (
        <div key={i}>
          {changes
            .filter((c) => !trash || c.removed)
            .map((c) => {
              const row = c.removed ?? workspace.data[c.table].find((item) => item.id === c.id);
              const title =
                row &&
                ('name' in row
                  ? row.name
                  : 'address' in row
                    ? row.address
                    : 'contractInternalId' in row
                      ? row.contractInternalId
                      : 'description' in row
                        ? row.description
                        : row.nameBrandModel);
              const exists = workspace.data[c.table].some((r) => r.id === c.id);
              return (
                <div className="border-t border-white/10 py-3 break-all" key={c.table + c.id}>
                  <span className="text-surface-400">
                    {new Date(at).toLocaleString('zh-TW')} · {actor}
                  </span>
                  <p>
                    {actions[c.action]}
                    {DATA_LABELS[c.table]} · {title || c.id} {c.fields.map((f) => labels[f] || f).join('、')}
                  </p>
                  {trash && (
                    <button
                      className="text-primary-400 py-2 disabled:opacity-50"
                      disabled={exists || workspace.isLoading || !!workspace.pendingSyncKeys.length}
                      onClick={() => {
                        try {
                          workspace.restore(c);
                          setMessage('已加入復原資料，請確認同步狀態。');
                        } catch (e) {
                          setMessage((e as Error).message);
                        }
                      }}
                    >
                      {exists ? '同編號資料已存在' : '復原此筆'}
                    </button>
                  )}
                </div>
              );
            })}
        </div>
      ))}
    </div>
  );
}

export function Compare({
  differences,
  resolve,
}: {
  differences: Difference[];
  resolve: (choices: ('mine' | 'theirs')[]) => void;
}) {
  const [choices, setChoices] = useState<('mine' | 'theirs')[]>([]);
  return (
    <Modal isOpen onClose={() => {}} showCloseButton={false} title="同一筆資料有兩個版本" size="2xl">
      <p className="text-sm text-surface-300">
        請逐筆選擇要保留的整筆版本，包含該筆的所有收款。下方只列出差異，確認後才會繼續同步。
      </p>
      {differences.map(({ table, id, mine, theirs }, i) => {
        const a: Record<string, unknown> = { ...mine },
          b: Record<string, unknown> = { ...theirs };
        const fields = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(
          (k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]),
        );
        return (
          <section key={table + id} className="my-4">
            <h3 className="break-all">
              {DATA_LABELS[table]} · {id}
            </h3>
            <div className="grid sm:grid-cols-2 gap-2 mt-2">
              {(['mine', 'theirs'] as const).map((choice, j) => {
                const row = j ? b : a;
                return (
                  <button
                    key={choice}
                    aria-pressed={choices[i] === choice}
                    onClick={() => {
                      const next = choices.slice();
                      next[i] = choice;
                      setChoices(next);
                    }}
                    className="text-left rounded-lg border border-white/20 aria-pressed:border-primary-400 aria-pressed:bg-primary-500/10 p-3 min-w-0"
                  >
                    <strong>{j ? '雲端版本' : '我的修改'}</strong>
                    {!(j ? theirs : mine) ? (
                      <p>已刪除</p>
                    ) : (
                      fields.map((f) => (
                        <div className="break-all whitespace-pre-line text-sm mt-2" key={f}>
                          <span className="text-primary-400">{labels[f] || f}</span>
                          <br />
                          {displayValue(f, row[f])}
                        </div>
                      ))
                    )}
                  </button>
                );
              })}
            </div>
          </section>
        );
      })}
      <button
        className="btn-primary disabled:opacity-50"
        disabled={differences.some((_, i) => !choices[i])}
        onClick={() => resolve(choices)}
      >
        使用選定版本並同步
      </button>
    </Modal>
  );
}

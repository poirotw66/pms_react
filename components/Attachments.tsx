import { useState } from 'react';
import type { Attachment } from '../types.ts';
import { attachmentSchema } from '../services/validate.ts';

export function Attachments({
  items = [],
  change,
  title = '附件',
}: {
  items?: Attachment[];
  change?: (items: Attachment[]) => void;
  title?: string;
}) {
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  function add() {
    const result = attachmentSchema.safeParse({ name, url: url.trim() });
    if (!result.success) return setError('請輸入名稱與有效的 HTTPS 網址。');
    if (items.some((a) => a.url === result.data.url)) return setError('已加入此連結。');
    change?.([...items, result.data]);
    setUrl('');
    setName('');
    setError('');
  }
  if (!items.length && !change) return null;
  return (
    <div className="space-y-2 my-3 text-sm">
      {items.map((a, i) => (
        <div key={i} className="flex gap-3 items-center">
          {attachmentSchema.safeParse(a).success && (
            <a
              className="text-primary-400 underline break-all"
              href={a.url}
              target="_blank"
              rel="noopener noreferrer"
            >
              {a.name} ↗
            </a>
          )}
          {change && (
            <button
              type="button"
              className="text-danger-400 shrink-0"
              onClick={() => change(items.filter((_, j) => i !== j))}
            >
              移除
            </button>
          )}
        </div>
      ))}
      {change && items.length < 12 && (
        <details>
          <summary className="text-primary-400 cursor-pointer">＋ 加入{title}連結</summary>
          <p className="text-surface-400 text-xs my-2">
            請使用需授權才能開啟的私人檔案。名稱與網址會寫入試算表。每筆最多 12 個。
          </p>
          <div className="flex flex-wrap gap-2">
            <input
              className="rounded-lg p-2 bg-surface-800 flex-1 min-w-0 w-full"
              aria-label="附件名稱"
              placeholder="名稱"
              maxLength={100}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <input
              className="rounded-lg p-2 bg-surface-800 flex-1 min-w-0 w-full"
              aria-label="附件網址"
              placeholder="https://"
              autoComplete="off"
              maxLength={2048}
              value={url}
              onChange={(e) => setUrl(e.target.value)}
            />
            <button type="button" onClick={add} className="text-primary-400 px-2">
              加入
            </button>
          </div>
          {error && (
            <p role="alert" className="text-danger-400">
              {error}
            </p>
          )}
        </details>
      )}
    </div>
  );
}

import { useState } from 'react';
import { sharedLink, workspaceTarget } from '../services/sharedLink.ts';
import { FormGroup, Input } from './common/FormControls.tsx';

export function SharedLink() {
  const [input, setInput] = useState('');
  const [account, setAccount] = useState(false);
  const href = workspaceTarget(input, account);
  const invalid = !!input.trim() && !href;
  const feedback = account
    ? '請貼上受邀帳號專用的 /exec 網址。若連結含有 #，請切回免登入模式。'
    : sharedLink(input)
      ? '這個網址缺少 # 後面的私人憑證。舊網址已停用，請回到私人入口按「複製私人連結」。'
      : '請貼上完整的 Google Apps Script 私人連結，包含 /exec# 和後面的 43 個字元。';

  function openWorkspace() {
    if (!href) return;
    window.open(href, '_blank', 'noopener,noreferrer');
    setInput('');
  }

  return (
    <FormGroup title="加入共用物業系統">
      <div className="mb-3 flex gap-1 rounded-xl bg-surface-950 p-1">
        {['私人連結（免登入）', '受邀 Google 帳號'].map((label, index) => {
          const selected = account === (index === 1);
          return (
            <button
              key={label}
              type="button"
              aria-pressed={selected}
              className={`flex-1 rounded-lg px-1 py-3 text-sm ${selected ? 'bg-primary-600 text-white' : 'text-surface-300'}`}
              onClick={() => setAccount(index === 1)}
            >
              {label}
            </button>
          );
        })}
      </div>
      <p className="mb-3 text-sm text-surface-300">
        {account
          ? '請使用受邀的 Google 帳號登入，授權前請核對專案擁有者。'
          : '在私人入口按「複製私人連結」，再貼到下方。持有完整連結的人都能查看和編輯全部資料，請勿公開。'}
      </p>
      <Input
        id="shared-link"
        label={account ? '受邀帳號連結' : '私人連結'}
        autoComplete="off"
        spellCheck={false}
        type="password"
        autoCapitalize="none"
        autoCorrect="off"
        placeholder={account ? '貼上以 /exec 結尾的網址' : '貼上包含 /exec#… 的完整連結'}
        value={input}
        onChange={(event) => setInput(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
            event.preventDefault();
            openWorkspace();
          }
        }}
        aria-invalid={invalid}
        aria-describedby="shared-link-status"
      />
      <p
        id="shared-link-status"
        role="status"
        className={`mb-3 text-sm ${invalid ? 'text-danger-400' : 'text-surface-300'}`}
      >
        {invalid
          ? feedback
          : href
            ? '連結格式正確，可以開啟。'
            : '共用系統會在新分頁開啟，不會上傳或取代本機資料。'}
      </p>
      <button
        type="button"
        disabled={!href}
        onClick={openWorkspace}
        className="w-full rounded-xl bg-primary-600 px-4 py-3 text-sm font-medium text-white enabled:hover:bg-primary-500 disabled:bg-surface-800 disabled:text-surface-400"
      >
        在新分頁開啟共用系統 ↗
      </button>
      <p className="mt-3 text-xs text-surface-400">
        {account
          ? '若 Google 無法開啟，請改用無痕視窗，只登入受邀帳號。'
          : '若 Google 無法開啟，請在無痕視窗的網址列貼上完整私人連結，無須登入。'}
      </p>
    </FormGroup>
  );
}

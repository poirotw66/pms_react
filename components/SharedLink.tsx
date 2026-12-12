import { useState } from 'react';
import { sharedLink } from '../services/sharedLink.ts';
import { FormGroup, Input } from './common/FormControls.tsx';

export function SharedLink() {
  const [input, setInput] = useState('');
  const href = sharedLink(input);
  return (
    <FormGroup title="加入共用物業系統">
      <Input id="shared-link" label="共用連結" autoComplete="off" spellCheck={false}
        type="url" placeholder="https://script.google.com/macros/s/…/exec"
        value={input} onChange={event => setInput(event.target.value)}
        error={input.trim() && !href ? '請貼上以 /exec 結尾的完整 Google Apps Script 網址。' : undefined}/>
      <p className="mb-3 text-sm text-surface-300">
        請只使用管理員提供的新連結，並在 Google 授權畫面核對擁有者。使用受邀帳號登入後，可查看及編輯全部共用資料。此處的本機資料不會傳送或被取代。
      </p>
      {href ? <a className="inline-block rounded-xl bg-primary-600 px-5 py-3 text-sm font-medium text-white hover:bg-primary-500"
        href={href} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">
        在新分頁開啟共用系統 ↗
      </a> : <span className="inline-block rounded-xl bg-surface-800 px-5 py-3 text-sm text-surface-400">
        在新分頁開啟共用系統 ↗
      </span>}
      <p className="mt-3 text-xs text-surface-400">若 Google 顯示「目前無法開啟這個檔案」，請用無痕視窗開啟共用連結，只登入受邀帳號。</p>
    </FormGroup>
  );
}

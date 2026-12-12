import React, { useEffect, useState } from 'react';
import { lock, protectedStorage, unlock, VAULT } from '../services/vault.ts';
import { Button, Input } from './common/FormControls.tsx';
import { downloadJson } from '../services/backup.ts';

export function lockPage() {
  lock();
  document.documentElement.style.visibility = 'hidden';
  location.reload();
}

export function VaultGate({ children }: { children: React.ReactNode }) {
  const [locked, setLocked] = useState(protectedStorage);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (locked) return;
    const storage = (e: StorageEvent) => {
      if ((e.key === VAULT && (!e.oldValue || !e.newValue)) || e.key === null) lockPage();
    };
    window.addEventListener('storage', storage);
    const enabled = protectedStorage();
    let timer: number;
    let last = Date.now();
    const timeout = 15 * 60000;
    const reset = () => {
      if (!enabled) return;
      if (Date.now() - last >= timeout) return lockPage();
      last = Date.now();
      clearTimeout(timer);
      timer = window.setTimeout(lockPage, timeout);
    };
    const hide = () => {
      if (enabled) lock();
    };
    const restore = (e: PageTransitionEvent) => {
      if (enabled && e.persisted) lockPage();
    };
    reset();
    const events = ['pointerdown', 'keydown', 'wheel', 'touchstart', 'focus'];
    events.forEach((event) => window.addEventListener(event, reset));
    window.addEventListener('pagehide', hide);
    window.addEventListener('pageshow', restore);
    return () => {
      clearTimeout(timer);
      events.forEach((event) => window.removeEventListener(event, reset));
      window.removeEventListener('storage', storage);
      window.removeEventListener('pagehide', hide);
      window.removeEventListener('pageshow', restore);
    };
  }, [locked]);
  if (!locked) return children;
  return (
    <main className="min-h-screen flex items-center justify-center p-5">
      <form
        className="glass-card rounded-2xl p-6 max-w-md w-full space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            await unlock(String(new FormData(e.currentTarget).get('password')));
            setLocked(false);
          } catch {
            setError('密碼錯誤或資料損毀。原始資料已保留。');
          } finally {
            setBusy(false);
          }
        }}
      >
        <h1 className="text-xl font-semibold">物業管理系統已鎖定</h1>
        <Input label="本機密碼" name="password" type="password" required autoComplete="current-password" />
        {error && <p className="text-danger-400">{error}</p>}
        <Button type="submit" disabled={busy}>
          解鎖
        </Button>
        <Button
          type="button"
          variant="ghost"
          onClick={() => downloadJson(JSON.parse(localStorage.getItem(VAULT)!), 'pms-vault-recovery')}
        >
          下載加密原檔
        </Button>
        <p className="text-xs text-surface-400">
          原檔供救援使用，無法直接匯入。請妥善保管密碼，遺失無法復原。
        </p>
      </form>
    </main>
  );
}

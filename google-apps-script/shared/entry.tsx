import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import App from '../../App.tsx';
import { DataContext, type SharedWorkspace } from '../../contexts/DataContext.tsx';
import type { BackupData, DataKey } from '../../services/backup.ts';
import { AccessDenied, sharedSession } from '../../services/sharedSession.ts';
import '../../index.css';

const session = sharedSession();
type State = Awaited<ReturnType<typeof session.read>>;

function SharedApp() {
  const [snapshot, setSnapshot] = useState<State | null>(null);
  const current = useRef<State | null>(null);
  const [pending, setPending] = useState<DataKey[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const busy = useRef(false);

  function update(next: State | null) {
    current.current = next;
    setSnapshot(next);
  }

  async function sync(save: boolean) {
    if (busy.current) return;
    if (!save && pending.length && !window.confirm('重新載入會捨棄本分頁尚未儲存的修改，確定繼續嗎？')) return;
    const state = current.current;
    if (save && (!state || !pending.length)) return;
    busy.current = true;
    setLoading(true);
    setError(null);
    try {
      const next = save && state ? await session.save(state.data, state.revision) : await session.read();
      update(next);
      setPending([]);
    } catch (err) {
      if (err instanceof AccessDenied) {
        update(null);
        setPending([]);
      }
      setError(err instanceof Error ? err.message : '連線失敗，請重新登入。');
    } finally {
      setLoading(false);
      busy.current = false;
    }
  }

  useEffect(() => { void sync(false); }, []);
  useEffect(() => {
    if (!pending.length) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [pending]);

  function setter<K extends DataKey>(key: K) {
    return (action: React.SetStateAction<BackupData[K]>) => {
      const state = current.current;
      if (!state || busy.current) return false;
      const value = typeof action === 'function' ? action(state.data[key]) : action;
      update({ ...state, data: { ...state.data, [key]: value } });
      setPending(keys => keys.includes(key) ? keys : [...keys, key]);
      return true;
    };
  }

  if (!snapshot) return <main className="mx-auto max-w-lg px-6 py-12">
    <h1 className="text-xl font-semibold">共用物業系統</h1>
    <p className="my-4 text-surface-300" role="status">{error ?? (import.meta.env.PMS_LINKS ? '正在開啟共用物業資料…' : '正在核對帳號及讀取 Google 試算表…')}</p>
    {error && <button className="rounded-lg bg-primary-600 px-4 py-2" onClick={() => sync(false)}>重新連線</button>}
  </main>;

  const workspace: SharedWorkspace = {
    shared: true, email: snapshot.email, data: snapshot.data, storageMode: 'googleSheets',
    isLoading: loading, error, pendingSyncKeys: pending, preview: null,
    refreshData: () => sync(false), retrySync: () => sync(true),
    setTenants: setter('tenants'), setProperties: setter('properties'),
    setContracts: setter('contracts'), setRepairRequests: setter('repairRequests'),
    setIndividualAssets: setter('individualAssets'), setPotentialTenants: setter('potentialTenants'),
  };
  return <DataContext.Provider value={workspace}>
    <MemoryRouter><App /></MemoryRouter>
  </DataContext.Provider>;
}

createRoot(document.getElementById('root')!).render(<SharedApp />);

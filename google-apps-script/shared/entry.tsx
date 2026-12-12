import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import App from '../../App.tsx';
import { DataContext, type SharedWorkspace } from '../../contexts/DataContext.tsx';
import type { BackupData, DataKey } from '../../services/backup.ts';
import { Compare } from '../../components/SharedActivity.tsx';
import { validateData } from '../../services/validate.ts';
import { reconcile, restoreRow, type Difference } from '../../lib/reconcile.ts';
import { AccessDenied, VersionConflict, sharedSession } from '../../services/sharedSession.ts';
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

  const base = useRef<State | null>(null);
  const [remoteUpdate, setRemoteUpdate] = useState(false);
  const [comparison, setComparison] = useState<{ cloud: State; differences: Difference[] }>();
  const [generation, setGeneration] = useState(0);

  function update(next: State | null) {
    current.current = next;
    setSnapshot(next);
  }

  function rebase(cloud: State, choices?: ('mine' | 'theirs')[]) {
    const { data, conflicts, pending } = reconcile(
      base.current!.data,
      validateData(current.current!.data),
      cloud.data,
      choices,
    );
    if (conflicts.length && !choices) {
      setComparison({ cloud, differences: conflicts });
      return;
    }
    try {
      validateData(data);
    } catch {
      setError('合併後的關聯不完整，已保留目前修改。請核對物件、房客及合約，或重新載入。');
      setComparison(undefined);
      return;
    }
    base.current = cloud;
    update({ ...cloud, data });
    setRemoteUpdate(false);
    setPending(pending);
    setComparison(undefined);
    setGeneration((n) => n + 1);
  }

  function fail(err: unknown) {
    if (err instanceof AccessDenied) {
      update(null);
      base.current = null;
      setPending([]);
      setComparison(undefined);
    }
    setError(err instanceof Error ? err.message : '連線失敗，請重新連線。');
  }

  async function sync(save: boolean) {
    if (busy.current || comparison) return;
    if (!save && pending.length && !window.confirm('重新載入會捨棄本分頁尚未儲存的修改，確定繼續嗎？'))
      return;
    const state = current.current;
    if (save && (!state || !pending.length)) return;
    busy.current = true;
    setLoading(true);
    setError(null);
    try {
      let next: State;
      try {
        next =
          save && state
            ? await session.save(state.data, state.revision, base.current?.data)
            : await session.read();
      } catch (err) {
        if (!(err instanceof VersionConflict)) throw err;
        rebase(await session.read());
        return;
      }
      base.current = next;
      update(save && state ? { ...next, data: state.data } : next);
      setRemoteUpdate(false);
      setPending([]);
      if (!save) setGeneration((n) => n + 1);
    } catch (err) {
      fail(err);
    } finally {
      setLoading(false);
      busy.current = false;
    }
  }

  useEffect(() => {
    void sync(false);
  }, []);
  useEffect(() => {
    if (!pending.length || error || comparison || loading) return;
    const timer = window.setTimeout(() => void sync(true), 800);
    return () => clearTimeout(timer);
  }, [snapshot, pending, error, comparison, loading]);

  useEffect(() => {
    if (!snapshot || loading || pending.length || comparison || remoteUpdate || error) return;
    let live = true,
      polling = false;
    const check = async () => {
      if (document.hidden || busy.current || polling) return;
      polling = true;
      try {
        const cloud = await session.read();
        if (live && snapshot === current.current && cloud.revision !== snapshot.revision)
          setRemoteUpdate(true);
      } catch (err) {
        if (live && snapshot === current.current) fail(err);
      } finally {
        polling = false;
      }
    };
    const timer = window.setInterval(check, 60000);
    window.addEventListener('focus', check);
    return () => {
      live = false;
      clearInterval(timer);
      window.removeEventListener('focus', check);
    };
  }, [snapshot, loading, pending, comparison, remoteUpdate, error]);

  useEffect(() => {
    if (!pending.length) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [pending]);

  function setter<K extends DataKey>(key: K) {
    return (action: React.SetStateAction<BackupData[K]>) => {
      const state = current.current;
      if (!state || busy.current || comparison) return false;
      const value = typeof action === 'function' ? action(state.data[key]) : action;
      setError(null);
      update({ ...state, data: { ...state.data, [key]: value } });
      setPending((keys) => (keys.includes(key) ? keys : [...keys, key]));
      return true;
    };
  }

  if (!snapshot)
    return (
      <main className="mx-auto max-w-lg px-6 py-12">
        <h1 className="text-xl font-semibold">共用物業系統</h1>
        <p className="my-4 text-surface-300" role="status">
          {error ??
            (import.meta.env.PMS_LINKS ? '正在開啟共用物業資料…' : '正在核對帳號及讀取 Google 試算表…')}
        </p>
        {error && (
          <button className="rounded-lg bg-primary-600 px-4 py-2" onClick={() => sync(false)}>
            重新連線
          </button>
        )}
      </main>
    );

  const workspace: SharedWorkspace = {
    history: session.history,
    remoteUpdate,
    restore(change) {
      if (!current.current || busy.current || comparison || pending.length) throw new Error('請先完成同步。');
      const data = restoreRow(current.current.data, change);
      setter(change.table)(data[change.table]);
    },
    shared: true,
    email: snapshot.email,
    data: snapshot.data,
    storageMode: 'googleSheets',
    isLoading: loading,
    error,
    pendingSyncKeys: pending,
    preview: null,
    refreshData: () => sync(false),
    retrySync: () => sync(true),
    setTenants: setter('tenants'),
    setProperties: setter('properties'),
    setContracts: setter('contracts'),
    setRepairRequests: setter('repairRequests'),
    setIndividualAssets: setter('individualAssets'),
    setPotentialTenants: setter('potentialTenants'),
  };
  return (
    <DataContext.Provider value={workspace}>
      <MemoryRouter>
        <App key={generation} />
      </MemoryRouter>
      {comparison && (
        <Compare
          differences={comparison.differences}
          resolve={(choices) => rebase(comparison.cloud, choices)}
        />
      )}
    </DataContext.Provider>
  );
}

createRoot(document.getElementById('root')!).render(<SharedApp />);

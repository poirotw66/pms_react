import React, { createContext, useContext, useState, useEffect, useRef, ReactNode } from 'react';
import { Tenant, Property, Contract, TenantRepairRequest, IndividualAsset, PotentialTenant } from '../types.ts';
import { BackupData, DataKey, DATA_KEYS, countRecords, downloadBackup } from '../services/backup.ts';
import { authorize, LoginExpired, Snapshot } from '../services/googleSheets.ts';
import { LEGACY_URL, pendingKeys, recoverLocal, replaceLocal, saveTable, setPending } from '../services/storage.ts';
import { validateData } from '../services/validate.ts';
import { convertAssetInventory } from '../constants.tsx';

type Setter<K extends DataKey> = (update: React.SetStateAction<BackupData[K]>) => boolean;
type Setters = { [K in DataKey as `set${Capitalize<K>}`]: Setter<K> };
type Session = Awaited<ReturnType<typeof authorize>>;
interface Connection {
  clientId: string;
  deploymentId: string;
}

interface Workspace extends Setters {
  data: BackupData;
  isLoading: boolean;
  error: string | null;
  storageMode: 'localStorage' | 'googleSheets';
  pendingSyncKeys: DataKey[];
  preview: Snapshot | null;
  refreshData: () => Promise<void>;
  retrySync: () => Promise<void>;
}

interface DataContextType extends Workspace {
  shared?: false;
  config: Connection | null;
  connect: (config: Connection) => Promise<void>;
  resolve: (direction: 'upload' | 'download') => Promise<void>;
  disconnectGoogleSheets: () => void;
  exportBackup: () => void;
  restoreBackup: (backup: BackupData) => Promise<void>;
}

export interface SharedWorkspace extends Workspace {
  shared: true;
  remoteUpdate: boolean;
  history: () => Promise<import('../lib/reconcile.ts').HistoryEvent[]>;
  restore: (change: import('../lib/reconcile.ts').Change) => void;
  email: string;
}

export const DataContext = createContext<DataContextType | SharedWorkspace | undefined>(undefined);
const CONFIG = 'pms.cloud';
const conflict = '其他分頁已修改資料，請重新載入再編輯。';

function normalize(data: BackupData) {
  return { ...data, properties: data.properties.map(p => {
    const inventory = Array.isArray(p.assetInventory) ? p.assetInventory : p.assetInventory ? [p.assetInventory] : [];
    return !Array.isArray(p.assetInventory) || inventory.some(item => /[.,、]/.test(item))
      ? { ...p, assetInventory: convertAssetInventory(inventory) } : p;
  }) };
}

export const DataProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [data, setData] = useState(() => normalize(recoverLocal()));
  const current = useRef(data);
  const [config, setConfig] = useState<Connection | null>(() => JSON.parse(localStorage.getItem(CONFIG) ?? 'null'));
  const [error, setError] = useState<string | null>(() => localStorage.getItem(LEGACY_URL)
    ? '舊版公開連線已停用。目前只使用本機副本，請從系統設定匯出備份並核對資料。' : null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [pendingSyncKeys, setPendingKeys] = useState<DataKey[]>(pendingKeys);
  const [preview, setPreview] = useState<Snapshot | null>(null);
  const session = useRef<Session | null>(null);
  const revision = useRef('');
  const [linked, setLinked] = useState(false);
  const [isLoading, setLoading] = useState(false);
  const busy = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [paused, setPaused] = useState(false);
  const storageMode = linked ? 'googleSheets' : 'localStorage';

  function mark(keys: DataKey[]) {
    setPending(keys);
    setPendingKeys(keys);
  }

  function checkCurrent() {
    if (JSON.stringify(normalize(recoverLocal())) !== JSON.stringify(current.current)) {
      throw new Error(conflict);
    }
  }

  function apply(next: BackupData) {
    current.current = next;
    setData(next);
  }

  function setter<K extends DataKey>(key: K): Setter<K> {
    return update => {
      try {
        checkCurrent();
        const value = typeof update === 'function' ? update(current.current[key]) : update;
        const previous = config ? pendingKeys() : null;
        const addPending = previous && !previous.includes(key);
        if (addPending) mark([...previous, key]);
        try {
          saveTable(key, value);
        } catch (error) {
          if (addPending) mark(previous);
          throw error;
        }
        apply({ ...current.current, [key]: value });
        setSaveError(null);
        return true;
      } catch (err) {
        const message = err instanceof Error && err.message === conflict ? conflict : '本機儲存失敗，變更未存檔。請檢查瀏覽器儲存空間。';
        setSaveError(message);
        window.alert(message);
        return false;
      }
    };
  }

  async function operation(work: () => Promise<void>) {
    if (busy.current) return;
    clearTimeout(timer.current);
    busy.current = true;
    setLoading(true);
    try {
      checkCurrent();
      await work();
      setError(null);
      setPaused(false);
    } catch (err) {
      setPaused(true);
      if (err instanceof LoginExpired) {
        session.current = null;
        revision.current = '';
        setLinked(false);
        setPreview(null);
      }
      setError(err instanceof Error ? err.message : '同步失敗，請重新登入或比對雲端資料。');
    } finally {
      busy.current = false;
      setLoading(false);
    }
  }

  function accept(snapshot: Snapshot) {
    revision.current = snapshot.revision;
    setPreview(null);
    setLinked(true);
    localStorage.removeItem(LEGACY_URL);
  }

  function compare(snapshot: Snapshot) {
    checkCurrent();
    let identical = false;
    try {
      identical = JSON.stringify(snapshot.data) === JSON.stringify(validateData(current.current));
    } catch {
      // An invalid local copy can still be backed up and replaced from a valid cloud snapshot.
    }
    if (identical) {
      mark([]);
      accept(snapshot);
    } else {
      setLinked(false);
      setPreview(snapshot);
    }
  }

  const connect = (next: Connection) => operation(async () => {
    const client = await authorize(next.clientId, next.deploymentId);
    const snapshot = await client.read();
    localStorage.setItem(CONFIG, JSON.stringify(next));
    setConfig(next);
    session.current = client;
    compare(snapshot);
  });

  async function upload(base: string) {
    const payload = current.current;
    if (!countRecords(payload)) throw new Error('已阻止空白資料覆蓋雲端。請先檢查本機資料。');
    const snapshot = await session.current!.save(payload, base);
    checkCurrent();
    if (payload === current.current) mark([]);
    accept(snapshot);
  }

  const resolve = (direction: 'upload' | 'download') => operation(async () => {
    if (!preview || !session.current) throw new Error('請先登入並比對資料。');
    if (direction === 'upload') {
      if (!countRecords(current.current) && countRecords(preview.data)) throw new Error('已阻止空白本機資料覆蓋雲端。');
      validateData(current.current);
      if (countRecords(preview.data)) downloadBackup(preview.data, 'pms-before-upload');
      mark(DATA_KEYS);
      await upload(preview.revision);
    } else {
      if (!countRecords(preview.data) && countRecords(current.current)) throw new Error('已阻止空白雲端資料覆蓋本機。');
      const before = current.current;
      const latest = await session.current.read();
      checkCurrent();
      if (latest.revision !== preview.revision || current.current !== before) throw new Error('資料已變更，請重新比對。');
      const next = normalize(latest.data);
      replaceLocal(next);
      apply(next);
      mark([]);
      accept(latest);
    }
  });

  const retrySync = () => operation(async () => {
    if (!session.current || !linked || !revision.current) throw new Error('請到系統設定登入並比對資料。');
    await upload(revision.current);
  });

  useEffect(() => {
    if (!linked || !pendingSyncKeys.length || paused || isLoading) return;
    timer.current = setTimeout(() => void retrySync(), 800);
    return () => clearTimeout(timer.current);
  }, [data, linked, pendingSyncKeys, paused, isLoading]);

  function disconnectGoogleSheets() {
    if (busy.current) return;
    clearTimeout(timer.current);
    session.current = null;
    revision.current = '';
    localStorage.removeItem(CONFIG);
    localStorage.removeItem(LEGACY_URL);
    setConfig(null);
    setLinked(false);
    setPreview(null);
    setError(null);
    mark([]);
  }

  const refreshData = async () => {
    if (session.current) {
      await operation(async () => compare(await session.current!.read()));
    } else {
      apply(normalize(recoverLocal()));
      setPendingKeys(pendingKeys());
      setError(null);
    }
  };

  const restoreBackup = async (backup: BackupData) => {
    if (busy.current) throw new Error('同步中，請稍後再試。');
    clearTimeout(timer.current);
    checkCurrent();
    const next = normalize(validateData(backup));
    setPaused(true);
    replaceLocal(next);
    apply(next);
    // A local restore must never implicitly overwrite the cloud copy.
    session.current = null;
    revision.current = '';
    setLinked(false);
    setPreview(null);
    setError(null);
    if (config) mark(DATA_KEYS);
  };

  const value: DataContextType = {
    data, isLoading, error: saveError ?? error, storageMode, pendingSyncKeys, config, preview,
    connect, resolve, disconnectGoogleSheets, refreshData, retrySync, restoreBackup,
    exportBackup: () => downloadBackup(current.current),
    setTenants: setter('tenants'), setProperties: setter('properties'),
    setContracts: setter('contracts'), setRepairRequests: setter('repairRequests'),
    setIndividualAssets: setter('individualAssets'), setPotentialTenants: setter('potentialTenants'),
  };
  return <DataContext.Provider value={value}>{children}</DataContext.Provider>;
};

// Hook for using data context
export function useData() {
  const context = useContext(DataContext);
  if (!context) {
    throw new Error('useData must be used within a DataProvider');
  }
  return context;
}

// Table-specific hooks
export function useTenants(): [Tenant[], Setter<'tenants'>] {
  const { data, setTenants } = useData();
  return [data.tenants, setTenants];
}

export function useProperties(): [Property[], Setter<'properties'>] {
  const { data, setProperties } = useData();
  return [data.properties, setProperties];
}

export function useContracts(): [Contract[], Setter<'contracts'>] {
  const { data, setContracts } = useData();
  return [data.contracts, setContracts];
}

export function useRepairRequests(): [TenantRepairRequest[], Setter<'repairRequests'>] {
  const { data, setRepairRequests } = useData();
  return [data.repairRequests, setRepairRequests];
}

export function useIndividualAssets(): [IndividualAsset[], Setter<'individualAssets'>] {
  const { data, setIndividualAssets } = useData();
  return [data.individualAssets, setIndividualAssets];
}

export function usePotentialTenants(): [PotentialTenant[], Setter<'potentialTenants'>] {
  const { data, setPotentialTenants } = useData();
  return [data.potentialTenants, setPotentialTenants];
}

import { SharedLink } from './SharedLink.tsx';
import { localDate } from '../lib/dates.ts';
import { enableVault, unlocked } from '../services/vault.ts';
import { STORAGE_KEYS } from '../services/backup.ts';
import { recoverLocal } from '../services/storage.ts';
import { lockPage } from './VaultGate.tsx';
import React, { useRef, useState } from 'react';
import { Modal } from './common/Modal.tsx';
import { Input, Button, FormGroup } from './common/FormControls.tsx';
import { useData } from '../contexts/DataContext.tsx';
import { loadIdentity } from '../services/googleSheets.ts';
import { previousSnapshot, LEGACY_URL } from '../services/storage.ts';
import { downloadBackup, DATA_KEYS, DATA_LABELS, countRecords, readBackupFile } from '../services/backup.ts';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const SettingsModal: React.FC<SettingsModalProps> = ({ isOpen, onClose }) => {
  const context = useData();
  if (context.shared) throw new Error('Local settings unavailable in a shared workspace');
  const { data, storageMode, config, preview, connect, resolve, disconnectGoogleSheets,
    refreshData, isLoading, error, pendingSyncKeys, retrySync, exportBackup, restoreBackup } = context;
  const [clientId, setClientId] = useState(config?.clientId ?? '');
  const [deploymentId, setDeploymentId] = useState(config?.deploymentId ?? '');
  const [ready, setReady] = useState(false);
  const [localError, setLocalError] = useState('');
  const linked = storageMode === 'googleSheets';
  const previous = isOpen ? previousSnapshot() : null;
  const [backupMessage, setBackupMessage] = useState<string | null>(null);
  const [backupError, setBackupError] = useState<string | null>(null);
  const [isRestoring, setIsRestoring] = useState(false);
  const importPassword = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const prepareLogin = async () => {
    setLocalError('');
    try {
      await loadIdentity();
      setReady(true);
    } catch (err) {
      setLocalError((err as Error).message);
    }
  };

  const choose = (direction: 'upload' | 'download') => {
    const message = direction === 'upload'
      ? '確定以本機六張表完整覆蓋雲端？將先匯出雲端副本。'
      : '確定以雲端完整覆蓋本機，包含尚未同步的變更？將保留一份還原前快照。';
    if (window.confirm(message)) void resolve(direction);
  };

  const handleExportBackup = () => {
    setBackupError(null);
    setBackupMessage(null);
    try {
      exportBackup();
      localStorage.setItem('pms.lastExport',localDate());
      setBackupMessage(`已匯出備份檔，共 ${countRecords(data)} 筆資料`);
    } catch (err: any) {
      setBackupError(`匯出失敗：${err?.message || '未知錯誤'}`);
    }
  };

  const handleRestoreFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // 先清空 input，讓使用者可以連續選擇同一個檔案重試
    event.target.value = '';
    if (!file) return;

    setBackupError(null);
    setBackupMessage(null);

    let backup;
    try {
      backup = await readBackupFile(file, importPassword.current?.value);
      if (importPassword.current) importPassword.current.value = '';
    } catch (err: any) {
      setBackupError(`備份檔讀取失敗：${err?.message || '未知錯誤'}`);
      return;
    }

    const summary = DATA_KEYS
      .map(key => `${DATA_LABELS[key]} ${backup[key].length} 筆`)
      .join('、');

    const confirmed = window.confirm(
      `即將還原以下資料：\n${summary}\n\n` +
      '將覆蓋本機六張表並保留上一份快照。雲端需重新登入核對。\n' +
      (unlocked() ? '' : '目前未啟用本機加密，還原後的資料會以明文儲存在瀏覽器。\n') +
      '建議先匯出目前資料作為備份。確定要繼續嗎？'
    );
    if (!confirmed) return;

    setIsRestoring(true);
    try {
      await restoreBackup(backup);
      setBackupMessage(`已還原至本機，共 ${countRecords(backup)} 筆資料`);
    } catch (err: any) {
      setBackupError(err?.message || '還原失敗');
    } finally {
      setIsRestoring(false);
    }
  };

  const handleRetrySync = async () => {
    setBackupError(null);
    setBackupMessage(null);
    await retrySync();
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="系統設定" size="lg">
      <div className="space-y-6">
        {/* 儲存模式狀態 */}
        <div className="p-4 rounded-xl bg-surface-800/50 border border-white/5">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-medium text-white">目前儲存模式</h3>
              <p className="text-xs text-surface-400 mt-1">
                {storageMode === 'googleSheets' ? '使用 Google Sheets 雲端儲存' : '使用本機瀏覽器儲存'}
              </p>
            </div>
            <span className={`badge ${storageMode === 'googleSheets' ? 'badge-success' : 'badge-info'}`}>
              {storageMode === 'googleSheets' ? '雲端' : '本機'}
            </span>
          </div>
        </div>

        {isOpen && <SharedLink />}

        {/* 待同步提示 */}
        {pendingSyncKeys.length > 0 && (
          <div className="p-4 rounded-xl bg-warning-500/10 border border-warning-500/20">
            <h4 className="text-sm font-medium text-warning-400 mb-2">尚未同步到雲端</h4>
            <p className="text-xs text-surface-300 mb-3">
              以下資料的變更已儲存在本機瀏覽器，但還沒成功寫入 Google Sheets：
              <span className="text-warning-400">
                {' '}{pendingSyncKeys.map(key => DATA_LABELS[key]).join('、')}
              </span>
            </p>
            {linked ? <Button onClick={handleRetrySync} variant="secondary" size="sm" disabled={isLoading} loading={isLoading}>
              重試同步
            </Button> : <p className="text-sm text-warning-400">請重新登入並比對後再同步。</p>}
          </div>
        )}

        <FormGroup title="本機密碼與加密">
          {unlocked() ? <p className="text-primary-400 text-sm">本機資料、快照及新匯出的備份均已加密。閒置 15 分鐘會自動鎖定，未儲存的輸入將遺失。</p> :
          <details className="text-sm text-surface-300">
            <summary className="cursor-pointer text-warning-400">目前未加密 · 設定密碼</summary>
            <form className="pt-4" onSubmit={async e=>{
              e.preventDefault();
              const values = new FormData(e.currentTarget);
              const password = String(values.get('password'));
              if (password !== values.get('repeat')) return alert('兩次密碼不一致。');
              if (!confirm('請先備份並關閉其他分頁。加密後將移除本機明文副本並重新載入，遺失密碼無法復原。確定繼續？')) return;
              try {
                await enableVault(password, ()=>({data:recoverLocal(), previous:previousSnapshot()}),
                  [...Object.values(STORAGE_KEYS),'pms.restore.previous','pms.restore.inProgress',LEGACY_URL]);
                lockPage();
              } catch (err) { alert((err as Error).message); }
            }}>
              <p className="mb-3">密碼至少 12 個字元。啟用後每次開啟須解鎖，閒置 15 分鐘自動鎖定。既有下載檔和雲端試算表不會加密。請先備份並妥善保存密碼。</p>
              <Input name="password" label="新密碼" type="password" minLength={12} autoComplete="new-password" required/>
              <Input name="repeat" label="確認新密碼" type="password" autoComplete="new-password" required/>
              <Button type="submit" disabled={isLoading || isRestoring}>啟用加密並鎖定</Button>
            </form>
          </details>}
        </FormGroup>
        {/* Google Sheets 設定 */}
        <FormGroup title="Google Sheets 連線設定">
          {(localError || error) && <p role="alert" className="text-sm text-danger-400">{localError || error}</p>}
          {!linked && !preview && <>
            <p className="text-sm text-surface-300">限擁有者的 API 執行檔。請依專案設定指南完成 OAuth 設定。登入後先比對資料，關閉分頁後須重新登入。</p>
            <Input label="Google OAuth 用戶端 ID" autoComplete="off" value={clientId} onChange={e => setClientId(e.target.value)} />
            <Input label="API 執行檔部署 ID" autoComplete="off" value={deploymentId} onChange={e => setDeploymentId(e.target.value)}
              hint="請勿輸入用戶端密鑰或舊版網頁應用程式網址。" />
            {ready
              ? <Button disabled={isLoading || !clientId || !deploymentId} onClick={() => connect({ clientId: clientId.trim(), deploymentId: deploymentId.trim() })}>登入並比對 Google Sheets</Button>
              : <Button onClick={prepareLogin}>載入 Google 登入服務</Button>}
          </>}
          {preview && <div className="space-y-3">
            <p className="text-warning-400 text-sm">兩份資料不同，已暫停同步。請先備份再選擇要保留的版本。</p>
            <table className="w-full text-sm text-left">
              <thead><tr><th>資料表</th><th>本機</th><th>雲端</th><th>內容</th></tr></thead>
              <tbody>{DATA_KEYS.map(k => <tr key={k}>
                <td>{DATA_LABELS[k]}</td><td>{data[k].length} 筆</td><td>{preview.data[k].length} 筆</td>
                <td>{JSON.stringify(data[k]) === JSON.stringify(preview.data[k]) ? '相同' : <span className="text-warning-400">有差異</span>}</td>
              </tr>)}</tbody>
            </table>
            <div className="flex flex-wrap gap-2">
              <Button disabled={isLoading} variant="outline" onClick={() => downloadBackup(preview.data, 'pms-cloud')}>匯出雲端副本</Button>
              <Button disabled={isLoading || !countRecords(data)} onClick={() => choose('upload')}>保留本機並上傳</Button>
              <Button disabled={isLoading || !countRecords(preview.data)} variant="secondary" onClick={() => choose('download')}>保留雲端並下載</Button>
            </div>
          </div>}
          {linked && <p className="text-sm text-primary-400">{pendingSyncKeys.length ? '已連線，尚有待同步資料' : '已連線，資料已同步'}</p>}
          <div className="flex flex-wrap gap-2 mt-3">
            {(linked || preview) && <Button variant="outline" onClick={refreshData} disabled={isLoading}>重新比對</Button>}
            {(config || localStorage.getItem(LEGACY_URL)) && <Button variant="danger" disabled={isLoading} onClick={() => {
              if (confirm('保留本機資料並移除連線設定？未同步的資料將留在本機。')) {
                disconnectGoogleSheets();
                setClientId('');
                setDeploymentId('');
              }
            }}>移除連線設定</Button>}
          </div>
        </FormGroup>

        {/* 資料備份與還原 */}
        <FormGroup title="資料備份與還原">
          <div className="p-4 rounded-xl bg-surface-800/50 border border-white/5">
            <p className="text-sm text-white mb-1">目前資料量</p>
            <p className="text-xs text-surface-400">
              共 {countRecords(data)} 筆（
              {DATA_KEYS.map(key => `${DATA_LABELS[key]} ${data[key].length}`).join('、')}）
            </p>
          </div>

          <input type="password" className="w-full bg-surface-800 p-3 rounded-xl text-sm" aria-label="備份解密密碼" ref={importPassword} autoComplete="off" placeholder="匯入加密檔時填入原密碼，同一把金鑰可留空"/>
          {backupError && (
            <div className="p-3 rounded-lg bg-danger-500/10 border border-danger-500/20 text-sm text-danger-400">
              {backupError}
            </div>
          )}

          {backupMessage && (
            <div className="p-3 rounded-lg bg-primary-500/10 border border-primary-500/20 text-sm text-primary-400">
              ✓ {backupMessage}
            </div>
          )}

          <div className="flex flex-wrap gap-3">
            <Button onClick={handleExportBackup} variant="primary" disabled={isRestoring}>
              匯出備份 (JSON)
            </Button>
            <Button
              onClick={() => fileInputRef.current?.click()}
              variant="secondary"
              disabled={isRestoring || isLoading}
              loading={isRestoring}
            >
              從備份還原
            </Button>
            {previous && <Button variant="outline" onClick={() => downloadBackup(previous, 'pms-previous')}>下載還原前快照</Button>}
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              onChange={handleRestoreFile}
              className="hidden"
            />
          </div>
          <p className="text-xs text-surface-500">
            {unlocked() ? '備份以本機密碼加密。' : 'JSON 備份含未加密的個資，請妥善保存。'}僅接受完整六張表，還原前的本機快照僅保留最近一份。
          </p>
        </FormGroup>

        {/* 資料備份提示 */}
        <div className="p-4 rounded-xl bg-warning-500/10 border border-warning-500/20">
          <h4 className="text-sm font-medium text-warning-400 mb-2">⚠️ 重要提醒</h4>
          <ul className="text-xs text-surface-300 space-y-1">
            <li>• 切換儲存模式時，請確保資料已正確同步</li>
            <li>• 建議定期使用上方「匯出備份」保存一份離線副本</li>
            <li>• 本機儲存的資料會保留在瀏覽器中，清除快取將遺失資料</li>
          </ul>
        </div>

        <div className="flex justify-end pt-4 border-t border-white/5">
          <Button variant="ghost" onClick={onClose}>關閉</Button>
        </div>
      </div>
    </Modal>
  );
};

export default SettingsModal;


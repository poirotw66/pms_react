import type { BackupData } from './backup.ts';
import { validateData } from './validate.ts';

interface GoogleIdentity {
  accounts: { oauth2: {
    initTokenClient(options: {
      client_id: string;
      scope: string;
      callback: (response: { access_token?: string }) => void;
      error_callback: () => void;
    }): { requestAccessToken(): void };
  } };
}

const identity = () => (window as Window & { google?: GoogleIdentity }).google;
let loading: Promise<void> | undefined;

export function loadIdentity(): Promise<void> {
  if (identity()?.accounts.oauth2) return Promise.resolve();
  return loading ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.onload = () => resolve();
    script.onerror = () => {
      loading = undefined;
      reject(new Error('無法載入 Google 登入服務，請檢查網路後再試。'));
    };
    document.head.appendChild(script);
  });
}

export async function authorize(clientId: string, deploymentId: string) {
  if (!/^[\w-]+\.apps\.googleusercontent\.com$/.test(clientId) || !/^[\w-]{20,}$/.test(deploymentId)) {
    throw new Error('請輸入 OAuth 用戶端 ID 和 API 執行檔部署 ID，請勿貼上舊的網頁應用程式網址。');
  }
  const google = identity();
  if (!google) throw new Error('請先載入 Google 登入服務。');
  const token = await new Promise<string>((resolve, reject) => {
    const fail = () => reject(new Error('Google 登入已取消或未授權。'));
    google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: 'https://www.googleapis.com/auth/spreadsheets https://www.googleapis.com/auth/userinfo.email',
      callback: result => result.access_token ? resolve(result.access_token) : fail(),
      error_callback: fail,
    }).requestAccessToken();
  });
  return createSession(deploymentId, token);
}

export class LoginExpired extends Error {}

export interface Snapshot { revision: string; data: BackupData }

export function createSession(deployment: string, token: string) {
  async function run(request: object): Promise<Snapshot> {
    const response = await fetch(`https://script.googleapis.com/v1/scripts/${encodeURIComponent(deployment)}:run`, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(45000),
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ function: 'runPms', parameters: [request] }),
    });
    if (response.status === 401) throw new LoginExpired('授權已過期，請重新登入並比對資料。');
    if (!response.ok) throw new Error(`Google 存取失敗（HTTP ${response.status}），請重新登入並確認權限。`);
    const body = await response.json();
    if (body.error) {
      const detail = body.error.details?.[0]?.errorMessage ?? '';
      if (detail.includes('CONFLICT')) throw new Error('雲端已有其他變更，已中止覆蓋。請重新比對兩份資料。');
      if (detail.includes('ROW_TOO_LONG')) throw new Error('單筆資料超過試算表上限，已中止寫入。');
      throw new Error('雲端讀寫失敗，請檢查擁有者權限及試算表格式。');
    }
    const snapshot = JSON.parse(body.response.result);
    if (typeof snapshot.revision !== 'string' || !snapshot.revision) throw new Error('雲端未提供版本資訊。');
    return { revision: snapshot.revision, data: validateData(snapshot.data) };
  }

  return {
    read: () => run({ action: 'read' }),
    async save(data: BackupData, revision: string) {
      const checked = validateData(data);
      const snapshot = await run({ action: 'bulkSync', revision, payload: JSON.stringify(checked) });
      if (JSON.stringify(snapshot.data) !== JSON.stringify(checked)) throw new Error('雲端回讀不一致，請重新比對。');
      return snapshot;
    },
  };
}

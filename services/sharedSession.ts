import { makeDelta } from '../lib/delta.ts';
import { validateData } from './validate.ts';
import type { Snapshot } from './googleSheets.ts';
import type { BackupData } from './backup.ts';

import type { HistoryEvent } from '../lib/reconcile.ts';
export class VersionConflict extends Error {}
type Request =
  | { action: 'history'; expectedAccount: string }
  | { action: 'read' }
  | { action: 'bulkSync'; revision: string; payload: string; expectedAccount: string };
type Reply = { error: string } | { email: string; result: string };
type Bridge = (request: Request) => Promise<Reply>;
interface Runner {
  withSuccessHandler(resolve: (reply: Reply) => void): Runner;
  withFailureHandler(reject: () => void): Runner;
  sharedRequest(request: Request & { token?: string }): void;
}

interface ScriptClient {
  run: Runner;
  url: { getLocation: (callback: (location: { hash: string }) => void) => void };
}

export function linkToken(hash: string) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(hash))
    throw new AccessDenied('請使用完整的私人連結開啟，包含 # 後面的部分。');
  return hash;
}

const send: Bridge = (request) =>
  new Promise((resolve, reject) => {
    const fail = () => reject(new Error('連線中斷，請先確認試算表內容，再決定是否重試。'));
    const script = (window as Window & { google?: { script?: ScriptClient } }).google?.script;
    if (!script?.run) return fail();
    const runner = script.run.withSuccessHandler(resolve).withFailureHandler(fail);
    if (!import.meta.env.PMS_LINKS) return runner.sharedRequest(request);
    script.url.getLocation((location) => {
      try {
        runner.sharedRequest({ ...request, token: linkToken(location.hash) });
      } catch (err) {
        reject(err);
      }
    });
  });

export class AccessDenied extends Error {}

export function sharedSession(bridge: Bridge = send) {
  let account = '';
  async function call(request: Request) {
    const reply = await bridge(request);
    if ('error' in reply) {
      if (reply.error === 'FORBIDDEN')
        throw new AccessDenied(
          import.meta.env.PMS_LINKS
            ? '私人連結無效或已停用，請向管理員取得新連結。'
            : '此帳號已無權操作。請使用受邀的 Google 帳號重新開啟。',
        );
      if (reply.error === 'CONFLICT') throw new VersionConflict('雲端已有其他變更，已停止寫入。');
      if (reply.error === 'EMPTY_OVERWRITE') throw new Error('已阻止清空全部共用資料。');
      if (reply.error === 'INVALID_ROW')
        throw new Error('資料格式或關聯有誤，已停止寫入。請檢查房客、物件與合約。');
      if (reply.error === 'ROW_TOO_LONG') throw new Error('單筆資料超過試算表上限。');
      throw new Error('無法同步，請檢查 Google 帳號的試算表權限和資料格式。');
    }
    if (!reply.email || (account && account !== reply.email))
      throw new AccessDenied('登入帳號變更，請重新開啟。');
    account = reply.email;
    return JSON.parse(reply.result);
  }
  async function run(request: Request): Promise<Snapshot & { email: string }> {
    const snapshot = await call(request);
    if (typeof snapshot.revision !== 'string' || !snapshot.revision) throw new Error('無法確認雲端版本。');
    return { email: account, revision: snapshot.revision, data: validateData(snapshot.data) };
  }
  return {
    history: (): Promise<HistoryEvent[]> => call({ action: 'history', expectedAccount: account }),
    read: () => run({ action: 'read' }),
    async save(data: BackupData, revision: string, base?: BackupData) {
      const checked = validateData(data);
      const payload = JSON.stringify(base ? makeDelta(base, checked) : checked);
      if (!account) throw new AccessDenied('請先登入並載入共用資料。');
      const snapshot = await run({ action: 'bulkSync', revision, payload, expectedAccount: account });
      if (JSON.stringify(snapshot.data) !== JSON.stringify(checked))
        throw new Error('雲端回讀不一致，請確認試算表內容。');
      return snapshot;
    },
  };
}

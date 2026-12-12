import { validateData } from './validate.ts';
import type { Snapshot } from './googleSheets.ts';
import type { BackupData } from './backup.ts';

type Request = { action: 'read' } | { action: 'bulkSync'; revision: string; payload: string; expectedAccount: string };
type Reply = { error: string } | { email: string; result: string };
type Bridge = (request: Request) => Promise<Reply>;
interface Runner {
  withSuccessHandler(resolve: (reply: Reply) => void): Runner;
  withFailureHandler(reject: () => void): Runner;
  sharedRequest(request: Request): void;
}

const send: Bridge = request => new Promise((resolve, reject) => {
  const fail = () => reject(new Error('連線中斷，請先確認試算表內容，再決定是否重試。'));
  const runner = (window as Window & { google?: { script?: { run?: Runner } } }).google?.script?.run;
  if (!runner) return fail();
  runner.withSuccessHandler(resolve).withFailureHandler(fail).sharedRequest(request);
});

export class AccessDenied extends Error {}

export function sharedSession(bridge: Bridge = send) {
  let account = '';
  async function run(request: Request): Promise<Snapshot & { email: string }> {
    const reply = await bridge(request);
    if ('error' in reply) {
      if (reply.error === 'FORBIDDEN') throw new AccessDenied('此帳號已無權操作。請使用受邀的 Google 帳號重新開啟。');
      if (reply.error === 'CONFLICT') throw new Error('雲端已有其他變更，已停止寫入。請記下本次修改，再重新載入。');
      if (reply.error === 'EMPTY_OVERWRITE') throw new Error('已阻止清空全部共用資料。');
      if (reply.error === 'ROW_TOO_LONG') throw new Error('單筆資料超過試算表上限。');
      throw new Error('無法同步，請檢查 Google 帳號的試算表權限和資料格式。');
    }
    if (!reply.email || (account && account !== reply.email)) throw new AccessDenied('登入帳號變更，請重新開啟。');
    account = reply.email;
    const snapshot = JSON.parse(reply.result);
    if (typeof snapshot.revision !== 'string' || !snapshot.revision) throw new Error('無法確認雲端版本。');
    return { email: account, revision: snapshot.revision, data: validateData(snapshot.data) };
  }
  return {
    read: () => run({ action: 'read' }),
    async save(data: BackupData, revision: string) {
      const payload = JSON.stringify(validateData(data));
      if (!account) throw new AccessDenied('請先登入並載入共用資料。');
      const snapshot = await run({ action: 'bulkSync', revision, payload, expectedAccount: account });
      if (JSON.stringify(snapshot.data) !== payload) throw new Error('雲端回讀不一致，請確認試算表內容。');
      return snapshot;
    },
  };
}

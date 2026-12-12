// Deploy as USER_ACCESSING. Never accept an account or spreadsheet ID from the browser.
function sharedAccess_() {
  const props = PropertiesService.getScriptProperties();
  const owner = (props.getProperty('OWNER_EMAIL') || '').trim().toLowerCase();
  const id = props.getProperty('SPREADSHEET_ID');
  const email = Session.getActiveUser().getEmail().trim().toLowerCase();
  const effective = Session.getEffectiveUser().getEmail().trim().toLowerCase();
  const editors = (props.getProperty('EDITOR_EMAILS') || '').toLowerCase().split(/[,;\s]+/);
  if (!id || !owner || !email || email !== effective || (email !== owner && !editors.includes(email))) {
    throw new Error('FORBIDDEN');
  }
  return { id, email };
}

function doGet() {
  try {
    sharedAccess_();
  } catch (_) {
    return HtmlService.createHtmlOutput('<main lang="zh-Hant"><h2>無法開啟共用物業系統</h2><p>請使用受邀的 Google 帳號，或聯絡管理員確認授權名單。</p></main>')
      .addMetaTag('viewport', 'width=device-width, initial-scale=1');
  }
  return HtmlService.createHtmlOutputFromFile('Workspace')
    .setTitle('共用物業管理系統')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function sharedRequest(request) {
  try {
    const { id, email } = sharedAccess_();
    if (request.action !== 'read' && request.expectedAccount !== email) throw new Error('FORBIDDEN');
    const result = syncSpreadsheet_(id, { action: request.action, revision: request.revision, payload: request.payload, expectedAccount: request.expectedAccount, actor: email });
    return { email, result };
  } catch (err) {
    // Keep spreadsheet identifiers, cell contents and exception details on the server.
    const known = ['CONFLICT', 'FORBIDDEN', 'INVALID_HEADER', 'INVALID_ROW', 'EMPTY_OVERWRITE', 'ROW_TOO_LONG'];
    return { error: known.includes(err.message) ? err.message : 'SYNC_FAILED' };
  }
}

// Run from the editor as the owner. Report counts without exposing rows or identifiers.
function verifySharedRead() {
  ownerSpreadsheet_();
  const reply = sharedRequest({ action: 'read' });
  if (reply.error) throw new Error(reply.error);
  const snapshot = JSON.parse(reply.result);
  const counts = TABLES.map(key => key + '=' + snapshot.data[key].length);
  console.log('PMS read: ' + counts.join(', '));
}

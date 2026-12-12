// Only the application shell is public. All data access requires a separate capability.
function doGet() {
  return HtmlService.createHtmlOutputFromFile('Workspace')
    .setTitle('共用物業管理系統')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function linkAccess_(token) {
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) throw new Error('FORBIDDEN');
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('SPREADSHEET_ID');
  const digest = Utilities.base64EncodeWebSafe(
    Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, token, Utilities.Charset.UTF_8)
  ).replace(/=+$/, '');
  let label = '';
  for (const slot of ['OWNER', 'SORA']) {
    const expected = props.getProperty('LINK_' + slot + '_SHA256') || '';
    let diff = expected.length ^ digest.length;
    for (let i = 0; i < digest.length; i++) diff |= expected.charCodeAt(i) ^ digest.charCodeAt(i);
    if (diff === 0) label = slot === 'OWNER' ? '私人連結' : '共用連結';
  }
  if (!id || !label) throw new Error('FORBIDDEN');
  return { id, label };
}

function sharedRequest(request) {
  try {
    const { id, label } = linkAccess_(request && request.token);
    if (request.action !== 'read' && (!['bulkSync', 'history'].includes(request.action) || request.expectedAccount !== label)) {
      throw new Error('FORBIDDEN');
    }
    return { email: label, result: syncSpreadsheet_(id, { action: request.action, revision: request.revision, payload: request.payload, expectedAccount: request.expectedAccount, actor: label }) };
  } catch (error) {
    const known = ['CONFLICT', 'FORBIDDEN', 'INVALID_HEADER', 'INVALID_ROW', 'EMPTY_OVERWRITE', 'ROW_TOO_LONG'];
    return { error: known.includes(error.message) ? error.message : 'SYNC_FAILED' };
  }
}

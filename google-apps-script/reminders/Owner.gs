// Install only in a separate private project. No web deployment is needed.
function ownerDigest() {
  const props = PropertiesService.getScriptProperties();
  const owner = Session.getEffectiveUser().getEmail().trim().toLowerCase();
  if (!owner || owner !== (props.getProperty('OWNER_EMAIL') || '').trim().toLowerCase()) throw new Error('FORBIDDEN');
  if (Session.getScriptTimeZone() !== 'Asia/Taipei') throw new Error('INVALID_TIMEZONE');
  const book = SpreadsheetApp.openById(props.getProperty('SPREADSHEET_ID'));
  const data = {};
  for (const name of ['properties', 'contracts', 'individualAssets', 'repairRequests']) {
    const sheet = book.getSheetByName(name);
    if (!sheet) throw new Error('MISSING_TABLE');
    const rows = sheet.getRange(1, 1, Math.max(1, sheet.getLastRow()), 1).getValues();
    if (rows.length === 1 && !rows[0][0]) { data[name] = []; continue; }
    if (rows[0][0] !== 'data') throw new Error('INVALID_HEADER');
    data[name] = rows.slice(1).map(row => JSON.parse(row[0]));
  }
  return PmsReminders.digest(data, new Date());
}

function sendOwnerDigest(event) {
  const props = PropertiesService.getScriptProperties();
  if (!event || !event.triggerUid || props.getProperty('ENABLE_OWNER_EMAIL') !== 'true') return;
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const day = Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy-MM-dd');
    if (day === props.getProperty('LAST_SENT')) return;
    const message = ownerDigest();
    if (!message) return;
    MailApp.sendEmail({
      to: Session.getEffectiveUser().getEmail(),
      subject: '物業管理待辦 · ' + day,
      body: message + '\n\n僅依最後同步的試算表資料彙整，請開啟系統核對。'
    });
    props.setProperty('LAST_SENT', day);
  } finally {
    lock.releaseLock();
  }
}

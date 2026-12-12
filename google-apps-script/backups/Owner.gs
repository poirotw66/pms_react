// Standalone owner project only. Do not include Drive permissions in the web app.
function backupOwner_() {
  const props = PropertiesService.getScriptProperties();
  const email = Session.getEffectiveUser().getEmail().trim().toLowerCase();
  if (!email || email !== (props.getProperty('OWNER_EMAIL') || '').trim().toLowerCase()) throw new Error('FORBIDDEN');
  if (!props.getProperty('SPREADSHEET_ID')) throw new Error('MISSING_SOURCE');
  return props;
}

function privateBackupTarget_(item) {
  if (item.isTrashed() || item.getSharingAccess() !== DriveApp.Access.PRIVATE ||
      item.getEditors().length || item.getViewers().length ||
      item.getOwner().getEmail() !== Session.getEffectiveUser().getEmail()) throw new Error('UNSAFE_BACKUP_TARGET');
  return item;
}

function dailyBackup() {
  const props = backupOwner_();
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const id = props.getProperty('SPREADSHEET_ID');
    const today = Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy-MM-dd');
    const folderId = props.getProperty('BACKUP_FOLDER');
    const folder = privateBackupTarget_(folderId ? DriveApp.getFolderById(folderId) : DriveApp.createFolder('PMS private snapshots'));
    if (!folderId) props.setProperty('BACKUP_FOLDER', folder.getId());
    const name = 'pms-' + today + '.json';
    const index = JSON.parse(props.getProperty('BACKUP_INDEX') || '{}');
    if (!index[today]) {
      const snapshot = readTables_(id);
      const data = PmsServer.validateData(snapshot.data);
      if (!TABLES.some(key => data[key].length)) throw new Error('EMPTY_BACKUP');
      const json = JSON.stringify({ format: 'pms-backup', version: 1, exportedAt: new Date().toISOString(), data });
      const file = privateBackupTarget_(folder.createFile(Utilities.newBlob(json, 'application/json', name)));
      if (file.getBlob().getDataAsString() !== json) throw new Error('BACKUP_MISMATCH');
      index[today] = file.getId();
      props.setProperty('BACKUP_INDEX', JSON.stringify(index));
    }
    const latest = privateBackupTarget_(DriveApp.getFileById(index[today]));
    if (latest.getName() !== name || !latest.getSize()) throw new Error('MISSING_BACKUP');
    for (const day of Object.keys(index)) {
      if (Date.parse(today) - Date.parse(day) < 30 * 86400000) continue;
      const file = DriveApp.getFileById(index[day]);
      if (file.getName() !== 'pms-' + day + '.json' || file.getMimeType() !== 'application/json') continue;
      if (!file.isTrashed()) privateBackupTarget_(file).setTrashed(true);
      delete index[day];
    }
    props.setProperty('BACKUP_INDEX', JSON.stringify(index));
  } finally { lock.releaseLock(); }
}

function installDailyBackup() {
  backupOwner_();
  dailyBackup();
  if (!ScriptApp.getProjectTriggers().some(t => t.getHandlerFunction() === 'dailyBackup')) {
    ScriptApp.newTrigger('dailyBackup').timeBased().inTimezone('Asia/Taipei').atHour(3).everyDays(1).create();
  }
}

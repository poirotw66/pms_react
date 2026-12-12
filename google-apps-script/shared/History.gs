// Store encrypted events in the same atomic Sheets batch as the data changes.
const JOURNAL = '_PMS_EVENTS_V1';
const CAPACITY = 100;

function eventDigest_(text) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8);
}

function eventKey_(create) {
  const props = PropertiesService.getScriptProperties();
  let secret = props.getProperty('HISTORY_SECRET');
  if (!secret && create) {
    secret = Utilities.getUuid() + Utilities.getUuid();
    props.setProperty('HISTORY_SECRET', secret);
  }
  if (!secret) throw new Error('MISSING_HISTORY_KEY');
  return eventDigest_(secret);
}

function historyRequests_(id, metadata, before, next, actor) {
  const changes = [];
  for (const table of TABLES) {
    const old = new Map(before[table].map(row => [row.id, row]));
    for (const row of next[table]) {
      const prior = old.get(row.id);
      if (!sameRow_(prior, row)) {
        changes.push({ table, id: row.id, action: prior ? 'update' : 'add',
          fields: prior ? [...new Set([...Object.keys(prior), ...Object.keys(row)])].filter(k => !sameRow_(prior[k], row[k])) : [] });
      }
      old.delete(row.id);
    }
    old.forEach(row => changes.push({ table, id: row.id, action: 'delete', removed: row, fields: [] }));
  }
  if (!changes.length) return [];
  const sheets = metadata.sheets.map(s => s.properties);
  const existing = sheets.find(s => s.title === JOURNAL);
  const sheetId = existing ? existing.sheetId : Math.max(...sheets.map(s => s.sheetId)) + 1;
  const nonce = eventDigest_(Utilities.getUuid() + Utilities.getUuid()).slice(0, 12);
  const bytes = Utilities.gzip(Utilities.newBlob(JSON.stringify({ actor, at: new Date().toISOString(), changes }))).getBytes();
  const packed = Utilities.base64EncodeWebSafe(nonce.concat(PmsServer.crypt(eventKey_(!existing), nonce, eventDigest_(id), bytes, false)));
  const values = packed.match(/.{1,40000}/g).map(stringValue => ({ userEnteredValue: { stringValue } }));
  const requests = [];
  if (!existing) {
    requests.push({ addSheet: { properties: { title: JOURNAL, sheetId, hidden: true,
      gridProperties: { rowCount: CAPACITY, columnCount: Math.max(4, values.length) } } } });
  } else {
    if (existing.gridProperties.rowCount !== CAPACITY) throw new Error('INVALID_HISTORY');
    if (values.length > existing.gridProperties.columnCount) requests.push({ appendDimension: {
      sheetId, dimension: 'COLUMNS', length: values.length - existing.gridProperties.columnCount
    } });
    const range = { sheetId, dimension: 'ROWS', startIndex: 0, endIndex: 1 };
    requests.push({ insertDimension: { range, inheritFromBefore: false } },
      { deleteDimension: { range: { ...range, startIndex: CAPACITY, endIndex: CAPACITY + 1 } } });
  }
  requests.push({ updateCells: { start: { sheetId, rowIndex: 0, columnIndex: 0 }, rows: [{ values }], fields: 'userEnteredValue' } });
  return requests;
}

function history_(id) {
  const metadata = Sheets.Spreadsheets.get(id, { fields: 'sheets(properties(title))' });
  if (!metadata.sheets.some(s => s.properties.title === JOURNAL)) return [];
  const rows = Sheets.Spreadsheets.Values.get(id, "'" + JOURNAL + "'!1:" + CAPACITY, { valueRenderOption: 'FORMULA' }).values || [];
  const key = eventKey_(false);
  const context = eventDigest_(id);
  return rows.map(row => {
    const bytes = Utilities.base64DecodeWebSafe(row.join(''));
    const plain = PmsServer.crypt(key, bytes.slice(0, 12), context, bytes.slice(12), true);
    return JSON.parse(Utilities.ungzip(Utilities.newBlob(plain, 'application/x-gzip')).getDataAsString());
  });
}

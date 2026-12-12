// Owner API entry point and private spreadsheet helpers.
const TABLES = ['tenants', 'properties', 'contracts', 'repairRequests', 'individualAssets', 'potentialTenants'];

function ownerSpreadsheet_() {
  const props = PropertiesService.getScriptProperties();
  const owner = (props.getProperty('OWNER_EMAIL') || '').trim().toLowerCase();
  const spreadsheet = props.getProperty('SPREADSHEET_ID');
  if (!owner || owner !== Session.getActiveUser().getEmail().toLowerCase() || !spreadsheet) {
    throw new Error('FORBIDDEN');
  }
  return spreadsheet;
}

// Run manually in the editor once for a new, empty workbook.
function initializeSheets_() {
  const id = ownerSpreadsheet_();
  const existing = Sheets.Spreadsheets.get(id, { fields: 'sheets(properties(title))' });
  const requests = TABLES.filter(name => !existing.sheets.some(s => s.properties.title === name))
    .map(title => ({ addSheet: { properties: { title } } }));
  if (requests.length) Sheets.Spreadsheets.batchUpdate({ requests }, id);
}

function readTables_(id) {
  const result = Sheets.Spreadsheets.Values.batchGet(id, {
    ranges: TABLES.map(name => "'" + name + "'!A:A"), valueRenderOption: 'FORMULA'
  });
  const data = {};
  TABLES.forEach((key, index) => {
    const rows = result.valueRanges[index].values || [];
    if (rows.length && rows[0][0] !== 'data') throw new Error('INVALID_HEADER');
    data[key] = rows.slice(1).map(row => {
      const item = JSON.parse(row[0]);
      if (!item || !item.id) throw new Error('INVALID_ROW');
      return item;
    });
  });
  const revision = Utilities.base64EncodeWebSafe(
    Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, JSON.stringify(data), Utilities.Charset.UTF_8)
  );
  return { revision, data };
}

function buildRequests_(metadata, before, next) {
  if (!next || Object.keys(next).length !== TABLES.length) throw new Error('INCOMPLETE_DATA');
  const requests = [];
  TABLES.forEach(key => {
    if (!Array.isArray(next[key])) throw new Error('INCOMPLETE_DATA');
    const seen = new Set();
    const values = ['data'].concat(next[key].map(row => {
      if (!row || typeof row.id !== 'string' || !row.id || seen.has(row.id)) throw new Error('INVALID_ROW');
      seen.add(row.id);
      const json = JSON.stringify(row);
      if (json.length > 50000) throw new Error('ROW_TOO_LONG');
      return json;
    }));
    const props = metadata.sheets.find(sheet => sheet.properties.title === key).properties;
    const sheetId = props.sheetId;
    if (values.length > props.gridProperties.rowCount) {
      requests.push({ appendDimension: { sheetId, dimension: 'ROWS', length: values.length - props.gridProperties.rowCount } });
    }
    // A bounded range clears obsolete A cells within this same atomic request.
    requests.push({ updateCells: {
      range: { sheetId, startRowIndex: 0, endRowIndex: Math.max(values.length, before[key].length + 1),
        startColumnIndex: 0, endColumnIndex: 1 },
      rows: values.map(stringValue => ({ values: [{ userEnteredValue: { stringValue } }] })),
      fields: 'userEnteredValue'
    } });
  });
  if (TABLES.every(key => !next[key].length) && TABLES.some(key => before[key].length)) {
    throw new Error('EMPTY_OVERWRITE');
  }
  return requests;
}

function runPms(request) {
  return syncSpreadsheet_(ownerSpreadsheet_(), request);
}

function syncSpreadsheet_(id, request) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const current = readTables_(id);
    if (request.action === 'read') return JSON.stringify(current);
    if (request.action !== 'bulkSync') throw new Error('INVALID_ACTION');
    if (request.revision !== current.revision) throw new Error('CONFLICT');
    const data = JSON.parse(request.payload);
    const metadata = Sheets.Spreadsheets.get(id, { fields: 'sheets(properties(sheetId,title,gridProperties(rowCount)))' });
    const requests = buildRequests_(metadata, current.data, data);
    Sheets.Spreadsheets.batchUpdate({ requests }, id);
    return JSON.stringify(readTables_(id));
  } finally {
    lock.releaseLock();
  }
}

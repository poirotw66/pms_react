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
  for (const name of TABLES) {
    const range = "'" + name + "'!A1";
    if (!Sheets.Spreadsheets.Values.get(id, range).values)
      Sheets.Spreadsheets.Values.update({ values: [['data']] }, id, range, { valueInputOption: 'RAW' });
  }
}

function readTables_(id) {
  const result = Sheets.Spreadsheets.Values.batchGet(id, {
    ranges: TABLES.map(name => "'" + name + "'!A:A"), valueRenderOption: 'FORMULA'
  });
  const data = {};
  const blank = [];
  TABLES.forEach((key, index) => {
    const rows = result.valueRanges[index].values || [];
    if (rows.length && rows[0][0] !== 'data') throw new Error('INVALID_HEADER');
    if (!rows.length) blank.push(key);
    data[key] = rows.slice(1).map(row => {
      const item = JSON.parse(row[0]);
      if (!item || !item.id) throw new Error('INVALID_ROW');
      return item;
    });
  });
  const revision = Utilities.base64EncodeWebSafe(
    Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, JSON.stringify(data), Utilities.Charset.UTF_8)
  );
  return { revision, data, blank };
}

function canonical_(value) {
  if (Array.isArray(value)) return value.map(canonical_);
  if (!value || typeof value !== 'object') return value;
  const result = Object.create(null);
  Object.keys(value).sort().forEach(k => { result[k] = canonical_(value[k]); });
  return result;
}

function sameRow_(a, b) {
  return JSON.stringify(canonical_(a)) === JSON.stringify(canonical_(b));
}

function buildRequests_(metadata, before, next, blank) {
  if (!next || Object.keys(next).length !== TABLES.length) throw new Error('INCOMPLETE_DATA');
  const requests = [];
  TABLES.forEach(key => {
    if (!Array.isArray(next[key])) throw new Error('INCOMPLETE_DATA');
    const seen = new Set();
    const values = next[key].map(row => {
      if (!row || typeof row.id !== 'string' || !row.id || seen.has(row.id)) throw new Error('INVALID_ROW');
      seen.add(row.id);
      const json = JSON.stringify(row);
      if (json.length > 50000) throw new Error('ROW_TOO_LONG');
      return json;
    });
    const props = metadata.sheets.find(sheet => sheet.properties.title === key).properties;
    const sheetId = props.sheetId;
    if (blank.includes(key) && values.length) requests.push({ updateCells: {
      start: { sheetId, rowIndex: 0, columnIndex: 0 },
      rows: [{ values: [{ userEnteredValue: { stringValue: 'data' } }] }], fields: 'userEnteredValue'
    } });
    if (values.length + 1 > props.gridProperties.rowCount) {
      requests.push({ appendDimension: { sheetId, dimension: 'ROWS', length: values.length + 1 - props.gridProperties.rowCount } });
    }
    // Remove obsolete column A cells from the bottom up without rewriting the survivors.
    const retained = before[key].filter(row => seen.has(row.id));
    for (let end = before[key].length; end > 0;) {
      if (seen.has(before[key][end - 1].id)) { end--; continue; }
      let start = end - 1;
      while (start && !seen.has(before[key][start - 1].id)) start--;
      requests.push({ deleteRange: { range: {
        sheetId, startRowIndex: start + 1, endRowIndex: end + 1, startColumnIndex: 0, endColumnIndex: 1
      }, shiftDimension: 'ROWS' } });
      end = start;
    }
    let block;
    for (let i = 0; i < values.length; i++) {
      if (sameRow_(retained[i], next[key][i])) { block = null; continue; }
      if (!block) {
        block = {
          range: { sheetId, startRowIndex: i + 1, endRowIndex: i + 1, startColumnIndex: 0, endColumnIndex: 1 },
          rows: [], fields: 'userEnteredValue'
        };
        requests.push({ updateCells: block });
      }
      block.range.endRowIndex++;
      block.rows.push({ values: [{ userEnteredValue: { stringValue: values[i] } }] });
    }
  });
  try { PmsServer.validateData(next); } catch (err) {
    if (typeof PmsServer === 'undefined') throw new Error('VALIDATOR_MISSING');
    throw new Error('INVALID_ROW');
  }
  return requests;
}

function runPms(request) {
  return syncSpreadsheet_(ownerSpreadsheet_(), { ...request, actor: 'Owner API' });
}

function syncSpreadsheet_(id, request) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    if (request.action === 'history') return JSON.stringify(history_(id));
    const current = readTables_(id);
    if (request.action === 'read') return JSON.stringify(current);
    if (request.action !== 'bulkSync') throw new Error('INVALID_ACTION');
    if (request.revision !== current.revision) throw new Error('CONFLICT');
    const input = JSON.parse(request.payload);
    // Normalize optional defaults just as the browser does before comparing unchanged rows.
    try { current.data = PmsServer.validateData(current.data); }
    catch (_) { throw new Error('INVALID_ROW'); }
    const data = input?.format === 'pms-delta-v1' ? PmsServer.applyDelta(current.data, input.tables) : input;
    if (TABLES.every(key => Array.isArray(data?.[key]) && !data[key].length) && TABLES.some(key => current.data[key].length)) throw new Error('EMPTY_OVERWRITE');
    const metadata = Sheets.Spreadsheets.get(id, { fields: 'sheets(properties(sheetId,title,gridProperties(rowCount,columnCount)))' });
    const requests = buildRequests_(metadata, current.data, data, current.blank);
    if (requests.length) {
      requests.push(...historyRequests_(id, metadata, current.data, data, request.actor || 'Owner API'));
      Sheets.Spreadsheets.batchUpdate({ requests }, id);
    }
    return JSON.stringify(readTables_(id));
  } finally {
    lock.releaseLock();
  }
}

// Reads and writes the Google Sheet. Columns are found by header text and rows by Key,
// so the owner can sort, add columns and take notes without updates getting in the way.

var NUMBER_FORMATS = {
  'Date': 'yyyy-mm-dd',
  'My time': '0.00',
  "Winner's time": '0.00',
  'My hit factor': '0.00',
  "Winner's hit factor": '0.00',
  'Stage %': '0.0',
  'Match %': '0.0',
  'Lost': '0.0',
  'Lost: C/D': '0.0',
  'Lost: penalties': '0.0',
  'Lost: speed': '0.0',
  'C/D %': '0.0',
  'Penalties %': '0.0',
  'Speed %': '0.0',
};
var COURSE_TABLE_ROW = 3;
var MATCH_TABLE_ROW = 9;

function ensureTabs(spreadsheet) {
  ensureTable_(spreadsheet, 'Stages', STAGE_HEADERS);
  ensureTable_(spreadsheet, 'Matches', MATCH_HEADERS);
  if (!spreadsheet.getSheetByName('Trends')) spreadsheet.insertSheet('Trends');
}

function ensureTable_(spreadsheet, name, headers) {
  var sheet = spreadsheet.getSheetByName(name) || spreadsheet.insertSheet(name);
  if (sheet.getLastRow() > 0) return;
  var missing = headers.length - sheet.getMaxColumns();
  if (missing > 0) sheet.insertColumnsAfter(sheet.getMaxColumns(), missing);
  sheet.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
  sheet.setFrozenRows(1);
  sheet.hideColumns(headers.indexOf('Key') + 1);
}

function upsertRows(sheet, headers, rows) {
  var segments = columnSegments_(sheet, headers);
  if (!rows.length) return { added: 0, updated: 0 };

  var rowOfKey = new Map();
  readRows(sheet, headers).forEach(function (row) {
    if (!rowOfKey.has(row.Key)) rowOfKey.set(row.Key, row.rowNumber);
  });

  var byKey = new Map();
  rows.forEach(function (row) { byKey.set(row.Key, row); });
  var added = [];
  byKey.forEach(function (row, key) {
    if (rowOfKey.has(key)) writeRows_(sheet, segments, rowOfKey.get(key), [row]);
    else added.push(row);
  });

  if (added.length) {
    var start = lastRowInUse_(sheet, headers) + 1;
    var missing = start + added.length - 1 - sheet.getMaxRows();
    if (missing > 0) sheet.insertRowsAfter(sheet.getMaxRows(), missing);
    writeRows_(sheet, segments, start, added);
  }
  return { added: added.length, updated: byKey.size - added.length };
}

// The last row with anything in our columns. The owner's own columns (checkboxes, formulas) may run further down.
function lastRowInUse_(sheet, headers) {
  var values = sheet.getRange(1, 1, sheet.getLastRow(), sheet.getLastColumn()).getValues();
  for (var r = values.length - 1; r > 0; r--) {
    var used = values[r].some(function (value, c) { return value !== '' && headers.indexOf(values[0][c]) >= 0; });
    if (used) return r + 1;
  }
  return 1;
}

// Rows as objects keyed by header. rowNumber is not listed when the object is copied or compared.
function readRows(sheet, headers) {
  if (sheet.getLastRow() < 2) return [];
  var values = sheet.getRange(1, 1, sheet.getLastRow(), sheet.getLastColumn()).getValues();
  var columns = headers.map(function (header) { return values[0].indexOf(header); });
  return values.slice(1).map(function (cells, i) {
    var row = {};
    headers.forEach(function (header, h) { row[header] = columns[h] < 0 ? '' : cells[columns[h]]; });
    Object.defineProperty(row, 'rowNumber', { value: i + 2 });
    return row;
  }).filter(function (row) { return row.Key !== ''; });
}

function writeTrends(spreadsheet, trends) {
  var sheet = spreadsheet.getSheetByName('Trends');
  sheet.getCharts().forEach(function (chart) { sheet.removeChart(chart); });
  sheet.clear();
  sheet.getRange(1, 1).setValues([['Rebuilt at every update, so notes here are not kept. All values are % of the points available.']]);
  writeTable_(sheet, COURSE_TABLE_ROW, trends.byCourse);
  writeTable_(sheet, MATCH_TABLE_ROW, trends.byMatch);
  if (trends.byMatch.length < 2) return;

  var size = trends.byMatch.length;
  var column = function (col, count) { return sheet.getRange(MATCH_TABLE_ROW, col, size, count); };
  sheet.insertChart(sheet.newChart().asLineChart()
    .addRange(column(1, 1)).addRange(column(3, 1))
    .setNumHeaders(1).setPosition(1, 8, 0, 0)
    .setOption('title', 'Stage % by match').build());
  sheet.insertChart(sheet.newChart().asColumnChart().setStacked()
    .addRange(column(2, 1)).addRange(column(4, 3))
    .setNumHeaders(1).setPosition(20, 8, 0, 0)
    .setOption('title', 'Where points were lost, % of points available').build());
}

function writeTable_(sheet, top, table) {
  var missing = top + table.length - 1 - sheet.getMaxRows();
  if (missing > 0) sheet.insertRowsAfter(sheet.getMaxRows(), missing);
  var headers = table[0];
  sheet.getRange(top, 1, table.length, headers.length)
    .setNumberFormats(table.map(function () { return headers.map(formatFor_); }))
    .setValues(table.map(function (row) { return row.map(cellValue_); }));
  sheet.getRange(top, 1, 1, headers.length).setFontWeight('bold');
}

// Groups our columns into side-by-side runs, skipping Notes and any columns the owner added.
function columnSegments_(sheet, headers) {
  var width = sheet.getLastColumn();
  var found = width ? sheet.getRange(1, 1, 1, width).getValues()[0] : [];
  var ours = headers.filter(function (header) { return header !== 'Notes'; });
  var missing = ours.filter(function (header) { return found.indexOf(header) < 0; });
  if (missing.length) {
    throw new Error('The ' + sheet.getName() + ' tab is missing these columns: ' + missing.join(', ') +
      '. Rename them back and update again.');
  }
  var repeated = ours.filter(function (header) { return found.indexOf(header) !== found.lastIndexOf(header); });
  if (repeated.length) {
    throw new Error('The ' + sheet.getName() + ' tab has more than one column named: ' + repeated.join(', ') +
      '. Rename your own column and update again.');
  }
  var segments = [];
  found.forEach(function (header, i) {
    if (ours.indexOf(header) < 0) return;
    var last = segments[segments.length - 1];
    if (last && last.column + last.headers.length === i + 1) last.headers.push(header);
    else segments.push({ column: i + 1, headers: [header] });
  });
  return segments;
}

function writeRows_(sheet, segments, firstRow, rows) {
  segments.forEach(function (segment) {
    sheet.getRange(firstRow, segment.column, rows.length, segment.headers.length)
      .setNumberFormats(rows.map(function () { return segment.headers.map(formatFor_); }))
      .setValues(rows.map(function (row) {
        return segment.headers.map(function (header) { return cellValue_(row[header]); });
      }));
  });
}

function formatFor_(header) {
  return NUMBER_FORMATS[header] || 'General';
}

// The leading apostrophe stops Sheets from turning text into formulas, dates or times. It is not shown.
function cellValue_(value) {
  return typeof value === 'string' && value !== '' ? "'" + value : value;
}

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
  'Slower %': '0.0',
  'A-hit %': '0.0',
  'Points lost %': '0.0',
  'Misses per 100 shots': '0.0',
  'Stages without penalties %': '0',
};

function ensureTabs(spreadsheet) {
  ensureTable_(spreadsheet, 'Stages', STAGE_HEADERS, ['Slower %', 'A-hit %', 'Biggest loss'], derivedValues_);
  var stages = countedRows_(readRows(spreadsheet.getSheetByName('Stages'), STAGE_HEADERS));
  ensureTable_(spreadsheet, 'Matches', MATCH_HEADERS, ['Max points'], function (match) {
    var competitor = String(match.Key).split(':')[0] + ':';
    var own = stages.filter(function (stage) { return String(stage.Key).indexOf(competitor) === 0; });
    return { 'Max points': own.length ? sum_(own, 'Max points') : '' };
  });
  setUpLook_(spreadsheet);
  if (!spreadsheet.getSheetByName('Trends')) spreadsheet.insertSheet('Trends');
}

// newer: columns added after the first version. derive(row) works out their values from what the Sheet already has.
function ensureTable_(spreadsheet, name, headers, newer, derive) {
  var sheet = spreadsheet.getSheetByName(name) || spreadsheet.insertSheet(name);
  if (sheet.getLastRow() > 0) {
    upgradeTable_(sheet, headers, newer, derive);
    return;
  }
  var missing = headers.length - sheet.getMaxColumns();
  if (missing > 0) sheet.insertColumnsAfter(sheet.getMaxColumns(), missing);
  sheet.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
  sheet.setFrozenRows(1);
  sheet.hideColumns(headers.indexOf('Key') + 1);
}

// Adds columns that are new since the Sheet was made, next to their neighbours, and fills them in.
function upgradeTable_(sheet, headers, newer, derive) {
  columnSegments_(sheet, headers.filter(function (header) { return newer.indexOf(header) < 0; }));

  newer.forEach(function (header) {
    var found = titles_(sheet);
    if (found.indexOf(header) >= 0) return;
    var neighbour = found.indexOf(headers[headers.indexOf(header) - 1]) + 1;
    sheet.insertColumnAfter(neighbour);
    sheet.getRange(1, neighbour + 1).setValues([[header]]).setFontWeight('bold');
  });

  var titles = titles_(sheet);
  var rows = readRows(sheet, headers);
  newer.forEach(function (header) {
    var empty = rows.filter(function (row) { return row[header] === '' && derive(row)[header] !== ''; });
    // Rows next to each other are written together, which is much faster.
    for (var i = 0, start = 0; i < empty.length; i++) {
      if (i + 1 < empty.length && empty[i + 1].rowNumber === empty[i].rowNumber + 1) continue;
      var run = empty.slice(start, i + 1);
      sheet.getRange(run[0].rowNumber, titles.indexOf(header) + 1, run.length, 1)
        .setNumberFormats(run.map(function () { return [formatFor_(header)]; }))
        .setValues(run.map(function (row) { return [cellValue_(derive(row)[header])]; }));
      start = i + 1;
    }
  });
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
  var divisionTop = 3 + trends.byCourse.length + 1;
  var matchTop = divisionTop + trends.byDivision.length + 1;
  writeTable_(sheet, 3, trends.byCourse);
  writeTable_(sheet, divisionTop, trends.byDivision);
  writeTable_(sheet, matchTop, trends.byMatch);
  attempt_('style Trends', function () {
    widenColumns_(sheet, ['Division', 'Match']);
    sheet.setConditionalFormatRules([percentRule_([sheet.getRange(3, 3, matchTop + trends.byMatch.length - 3, 1)])]);
  });
  if (trends.byMatch.length < 2) return;

  var size = trends.byMatch.length;
  var column = function (col, count) { return sheet.getRange(matchTop, col, size, count); };
  sheet.insertChart(sheet.newChart().asLineChart()
    .addRange(column(1, 1)).addRange(column(3, 1))
    .setNumHeaders(1).setPosition(1, 8, 0, 0)
    .setOption('title', 'Stage % by match').build());
  sheet.insertChart(sheet.newChart().asLineChart()
    .addRange(column(1, 1)).addRange(column(4, 3))
    .setNumHeaders(1).setPosition(20, 8, 0, 0)
    .setOption('title', 'Where points were lost, % of points available')
    .setOption('colors', Object.keys(LOSS_COLOURS).map(function (loss) { return LOSS_COLOURS[loss].line; })).build());
}

function writeFocus(spreadsheet, focus) {
  var sheet = spreadsheet.getSheetByName('Focus');
  sheet.clear();
  sheet.getRange(1, 1).setValues([[focus.headline]]).setFontWeight('bold');
  sheet.getRange(2, 1).setValues([['Changing division or meeting other shooters also moves these numbers. Rebuilt at every update, so notes here are not kept.']]);
  writeTable_(sheet, 4, focus.compare);
  var stagesTop = 4 + focus.compare.length + 1;
  sheet.getRange(stagesTop, 1).setValues([['Your most expensive stages, all matches']]).setFontWeight('bold');
  writeTable_(sheet, stagesTop + 1, focus.stages);
  attempt_('style Focus', function () {
    widenColumns_(sheet, ['Stage', 'Match']);
    sheet.getRange(1, 1).setFontSize(14);
    sheet.getRange(2, 1).setFontColor('#666666');
    var change = focus.compare.findIndex(function (row) { return row[0] === 'Change'; });
    focus.verdict.forEach(function (verdict, i) {
      if (i < 2) return;
      var cell = sheet.getRange(4 + change, i + 1).setNumberFormats([['+0.0;-0.0;0.0']]);
      if (verdict) cell.setBackground(VERDICT_COLOURS[verdict]);
    });
    var cause = focus.stages[0].indexOf('Biggest loss');
    focus.stages.forEach(function (row, i) {
      var colour = LOSS_COLOURS[row[cause]];
      if (colour) sheet.getRange(stagesTop + 1 + i, cause + 1).setBackground(colour.tint);
    });
  });
}

function writeTable_(sheet, top, table) {
  var missing = top + table.length - 1 - sheet.getMaxRows();
  if (missing > 0) sheet.insertRowsAfter(sheet.getMaxRows(), missing);
  var headers = table[0];
  sheet.getRange(top, 1, table.length, headers.length)
    .setNumberFormats(table.map(function () { return headers.map(formatFor_); }))
    .setValues(table.map(function (row) { return row.map(cellValue_); }));
  sheet.getRange(top, 1, 1, headers.length).setFontWeight('bold');
  attempt_('style ' + sheet.getName(), function () {
    sheet.getRange(top, 1, 1, headers.length).setWrap(true).setVerticalAlignment('bottom');
    colourHeaders_(sheet, top, headers);
  });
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

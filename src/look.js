// Colours, widths, filters and folding. None of it changes any data, so a problem here never stops an update.

var LOOK_VERSION = '2'; // Saved on the Focus tab. Raise it to set the look up again in Sheets that already exist.
var DEFAULT_WIDTH = 100;
var COLUMN_WIDTHS = { 'Date': 80, 'Match': 230, 'Stage': 200, 'Division': 130, 'Check': 230, 'Notes': 230 };
var EARLIER_WIDTHS = { 'Division': 150 }; // What an earlier version set, so it can be changed too.
var DETAIL_HEADERS = ['Rounds', 'Max points', 'My time', "Winner's time", 'Points', 'A', 'C', 'D', 'Misses', 'No-shoots', 'Procedurals'];
var QUICK_FILTERS = [
  { header: 'Division', column: 1, offset: 5 },
  { header: 'Course', column: 2, offset: 135 },
  { header: 'Biggest loss', column: 4, offset: 0 },
];

// One colour per kind of loss: strong for lines, light behind text.
var LOSS_COLOURS = {
  'C/D': { line: '#2a78d6', tint: '#cfe2f8' },
  'Penalties': { line: '#eb6834', tint: '#fbd5c5' },
  'Speed': { line: '#4a3aa7', tint: '#d9d4f0' },
};
var HEADER_LOSS = {
  'Lost: C/D': 'C/D', 'C/D %': 'C/D',
  'Lost: penalties': 'Penalties', 'Penalties %': 'Penalties',
  'Lost: speed': 'Speed', 'Speed %': 'Speed',
};
var HEADER_COLOUR = '#e8eaed';
var FIRST_STAGE_COLOUR = '#e8eef7';
var LOSS_SHADES = ['#e67c73', '#f3b1ab', '#fbe0dd']; // Most lost first.
var TOTAL_STEPS = [50, 35, 20]; // % of the points available.
var CAUSE_STEPS = [30, 20, 10];
var VERDICT_COLOURS = { better: '#b7dfc0', worse: '#f3b1ab' };

function setUpLook_(spreadsheet) {
  var focus = spreadsheet.getSheetByName('Focus');
  var done = focus && focus.getDeveloperMetadata().some(function (item) {
    return item.getKey() === 'look' && item.getValue() === LOOK_VERSION;
  });
  if (done) return; // From here on, the look is the owner's to change.
  styleTable_(spreadsheet.getSheetByName('Stages'), 'Stage');
  styleTable_(spreadsheet.getSheetByName('Matches'), 'Match');
  if (!focus) focus = spreadsheet.insertSheet('Focus', 0);
  attempt_('mark the look as done', function () { focus.addDeveloperMetadata('look', LOOK_VERSION); });
}

function styleTable_(sheet, lastFrozen) {
  var titles = titles_(sheet);
  var name = sheet.getName();
  var rows = sheet.getMaxRows();
  attempt_('widen ' + name, function () { widenColumns_(sheet, titles); });
  attempt_('style the headers of ' + name, function () {
    sheet.getRange(1, 1, 1, titles.length).setWrap(true).setVerticalAlignment('bottom');
    colourHeaders_(sheet, 1, titles);
    ['Check', 'Notes'].forEach(function (header) {
      var column = titles.indexOf(header) + 1;
      if (column) sheet.getRange(2, column, rows - 1, 1).setWrap(true);
    });
  });
  attempt_('lock columns in ' + name, function () {
    var column = titles.indexOf(lastFrozen) + 1;
    if (column <= 5) sheet.setFrozenColumns(column); // Further right, the locked part could fill the screen.
  });
  attempt_('add a filter to ' + name, function () {
    if (!sheet.getFilter()) sheet.getRange(1, 1, rows, titles.length).createFilter();
  });
  attempt_('colour ' + name, function () { colourTable_(sheet, titles); });
  if (name !== 'Stages') return;
  attempt_('fold details in ' + name, function () { foldDetails_(sheet, titles); });
  attempt_('add quick filters to ' + name, function () {
    if (sheet.getSlicers().length) return;
    sheet.setRowHeight(1, 95); // Room for the filters above the column names.
    QUICK_FILTERS.forEach(function (filter) {
      sheet.insertSlicer(sheet.getRange(1, 1, rows, titles.length), 1, filter.column, filter.offset, 5)
        .setTitle(filter.header).setColumnFilterCriteria(titles.indexOf(filter.header) + 1, null);
    });
  });
}

function attempt_(what, action) {
  try {
    action();
  } catch (e) {
    console.log('Could not ' + what + ': ' + e.message);
  }
}

function titles_(sheet) {
  return sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
}

function widenColumns_(sheet, titles) {
  titles.forEach(function (title, i) {
    var width = sheet.getColumnWidth(i + 1);
    if (COLUMN_WIDTHS[title] && (width === DEFAULT_WIDTH || width === EARLIER_WIDTHS[title])) {
      sheet.setColumnWidth(i + 1, COLUMN_WIDTHS[title]);
    }
  });
}

function colourHeaders_(sheet, row, headers) {
  headers.forEach(function (header, i) {
    var loss = LOSS_COLOURS[HEADER_LOSS[header]];
    if (header !== '') sheet.getRange(row, i + 1).setBackground(loss ? loss.tint : HEADER_COLOUR);
  });
}

// Folds neighbouring detail columns together. The + above them opens them again.
function foldDetails_(sheet, titles) {
  var isDetail = function (i) { return DETAIL_HEADERS.indexOf(titles[i]) >= 0; };
  for (var i = 0; i < titles.length; i++) {
    if (!isDetail(i)) continue;
    var start = i;
    while (i + 1 < titles.length && isDetail(i + 1)) i++;
    if (sheet.getColumnGroupDepth(start + 1)) continue;
    sheet.getRange(1, start + 1, 1, i - start + 1).shiftColumnGroupDepth(1).collapseGroups();
  }
}

// The first matching rule decides a cell's colour.
function colourTable_(sheet, titles) {
  var column = function (header) { return titles.indexOf(header) + 1; };
  var below = function (header) { return sheet.getRange(2, column(header), sheet.getMaxRows() - 1, 1); };
  var losses = ['Lost'].concat(SPLIT_HEADERS);
  var percent = column('Stage %') ? 'Stage %' : 'Match %';
  var max = '$' + letter_(column('Max points')) + '2';
  var rules = [];
  var firstStage = '';

  losses.forEach(function (header) {
    var cell = '$' + letter_(column(header)) + '2';
    (header === 'Lost' ? TOTAL_STEPS : CAUSE_STEPS).forEach(function (step, i) {
      // No commas or decimals: what they mean depends on the Sheet's country setting.
      rules.push(SpreadsheetApp.newConditionalFormatRule()
        .whenFormulaSatisfied('=(' + max + '>0)*(' + cell + '*100>' + max + '*' + step + ')>0')
        .setBackground(LOSS_SHADES[i]).setRanges([below(header)]).build());
    });
  });
  rules.push(percentRule_([below(percent)]));
  if (column('Biggest loss')) {
    Object.keys(LOSS_COLOURS).forEach(function (loss) {
      rules.push(SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo(loss)
        .setBackground(LOSS_COLOURS[loss].tint).setRanges([below('Biggest loss')]).build());
    });
    var date = '$' + letter_(column('Date'));
    var match = '$' + letter_(column('Match'));
    firstStage = '=' + date + '2&' + match + '2<>' + date + '1&' + match + '1';
    rules.push(SpreadsheetApp.newConditionalFormatRule()
      .whenFormulaSatisfied(firstStage)
      .setBackground(FIRST_STAGE_COLOUR).setRanges([sheet.getRange(2, 1, sheet.getMaxRows() - 1, titles.length)]).build());
  }

  // Rules that only touch columns we colour, or mark the first stage, are from an earlier setup.
  var ours = losses.concat(percent, 'Biggest loss').map(column);
  var kept = sheet.getConditionalFormatRules().filter(function (rule) {
    var condition = rule.getBooleanCondition();
    if (condition && firstStage && condition.getCriteriaValues()[0] === firstStage) return false;
    return rule.getRanges().some(function (range) { return ours.indexOf(range.getColumn()) < 0; });
  });
  sheet.setConditionalFormatRules(kept.concat(rules));
}

function percentRule_(ranges) {
  var number = SpreadsheetApp.InterpolationType.NUMBER;
  return SpreadsheetApp.newConditionalFormatRule()
    .setGradientMinpointWithValue('#f3b1ab', number, '50')
    .setGradientMidpointWithValue('#fff2cc', number, '75')
    .setGradientMaxpointWithValue('#b7dfc0', number, '95')
    .setRanges(ranges).build();
}

function letter_(column) {
  return (column > 26 ? letter_(Math.floor((column - 1) / 26)) : '') + String.fromCharCode(65 + (column - 1) % 26);
}

// Newest match first, stages in order. Whole rows move, so notes and the owner's own columns follow.
function sortNewestFirst(sheet, headers) {
  var rows = readRows(sheet, headers);
  var competitor = function (row) { return String(row.Key).split(':')[0]; };
  var stage = function (row) { return parseInt(row.Stage, 10) || 0; };
  var sorted = rows.slice().sort(function (x, y) {
    return y.Date - x.Date || competitor(x).localeCompare(competitor(y)) || stage(x) - stage(y) || x.rowNumber - y.rowNumber;
  });
  if (sorted.every(function (row, i) { return row === rows[i]; })) return;

  attempt_('sort ' + sheet.getName(), function () {
    var last = rows[rows.length - 1].rowNumber;
    var ranks = [];
    for (var r = 2; r <= last; r++) ranks.push([sorted.length + r]); // Rows that are not ours go last.
    sorted.forEach(function (row, i) { ranks[row.rowNumber - 2] = [i]; });
    var helper = sheet.getMaxColumns() + 1;
    sheet.insertColumnAfter(helper - 1);
    try {
      sheet.getRange(2, helper, ranks.length, 1).setValues(ranks);
      sheet.getRange(2, 1, ranks.length, helper).sort({ column: helper, ascending: true });
    } finally {
      sheet.deleteColumn(helper);
    }
  });
}

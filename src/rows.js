// Turns results into rows keyed by column header, and rows into trends.

var STAGE_HEADERS = [
  'Date', 'Match', 'Division', 'Stage', 'Course', 'Rounds', 'Max points', 'My time', "Winner's time", 'Slower %',
  'My hit factor', "Winner's hit factor", 'Points', 'A', 'C', 'D', 'Misses', 'No-shoots', 'Procedurals', 'A-hit %',
  'Stage %', 'Lost', 'Lost: C/D', 'Lost: penalties', 'Lost: speed', 'Biggest loss', 'Compared with', 'Check', 'Notes', 'Key',
];
var MATCH_HEADERS = [
  'Date', 'Match', 'Level', 'Division', 'Power factor', 'Place', 'Match %', 'Max points',
  'Lost', 'Lost: C/D', 'Lost: penalties', 'Lost: speed', 'Check', 'Notes', 'Key',
];
var SPLIT_HEADERS = ['Lost: C/D', 'Lost: penalties', 'Lost: speed'];
var REMOVED_FLAG = 'No longer counts in the match';
var TREND_COLUMNS = ['Stage %', 'C/D %', 'Penalties %', 'Speed %'];

function stageRow(entry) {
  var me = entry.me;
  var split = splitStage(entry);
  var row = {
    'Date': toDate_(entry.date),
    'Match': entry.matchName,
    'Division': entry.division,
    'Stage': entry.stageNumber + '. ' + entry.stageName,
    'Course': courseLength(entry.rounds),
    'Rounds': entry.rounds,
    'Max points': entry.maxPoints,
    'My time': blank_(me.time),
    "Winner's time": blank_(split.bestTime),
    'My hit factor': blank_(me.hf),
    "Winner's hit factor": blank_(split.bestHf),
    'Points': blank_(me.points),
    'A': blank_(me.a),
    'C': blank_(me.c),
    'D': blank_(me.d),
    'Misses': blank_(me.m),
    'No-shoots': blank_(me.ns),
    'Procedurals': blank_(me.proc),
    'Stage %': typeof me.stagePoints === 'number' && entry.maxPoints > 0 ? (me.stagePoints / entry.maxPoints) * 100 : '',
    'Lost': blank_(split.lost),
    'Lost: C/D': blank_(split.lostHits),
    'Lost: penalties': blank_(split.lostPenalties),
    'Lost: speed': blank_(split.lostSpeed),
    'Compared with': split.comparedWith,
    'Check': split.flag,
    'Key': entry.competitorId + ':' + entry.stageId,
  };
  return Object.assign(row, derivedValues_(row));
}

// Columns that follow from the others, so Sheets made before they existed can be filled in.
function derivedValues_(row) {
  var shots = shots_(row);
  return {
    'Slower %': row['My time'] > 0 && row["Winner's time"] > 0 ? (row['My time'] / row["Winner's time"] - 1) * 100 : '',
    'A-hit %': shots > 0 ? row.A / shots * 100 : '',
    'Biggest loss': hasSplit_(row) && row.Lost > 0 ? LOSS_NAMES[biggestLoss_(function (header) { return row[header]; })] : '',
  };
}

function shots_(row) {
  return Number(row.A) + Number(row.C) + Number(row.D) + Number(row.Misses);
}

function matchRow(match) {
  var stages = match.stages.map(stageRow);
  var row = {
    'Date': toDate_(match.date),
    'Match': match.name,
    'Level': blank_(match.level),
    'Division': match.division,
    'Power factor': match.powerFactor,
    'Place': blank_(match.place),
    'Match %': blank_(match.matchPct),
    'Max points': sum_(stages, 'Max points'),
    'Key': match.competitorId + ':' + match.matchId,
  };
  ['Lost'].concat(SPLIT_HEADERS).forEach(function (header) {
    var known = stages.filter(function (s) { return s[header] !== ''; });
    row[header] = known.length ? sum_(known, header) : '';
  });
  row.Check = matchCheck_(stages);
  return row;
}

// Says why a match's split may not add up to its total, or that a stage disagrees with the official result.
function matchCheck_(stages) {
  var flagged = stages.filter(function (s) { return s.Check !== '' && s['Max points'] > 0; });
  var unsplit = flagged.filter(function (s) { return s['Lost: speed'] === ''; });
  var others = flagged.length - unsplit.length;
  var notes = [];
  if (unsplit.length) {
    var points = sum_(unsplit.filter(function (s) { return s.Lost !== ''; }), 'Lost');
    notes.push(unsplit.length + ' of ' + stages.length + ' stages ' + (unsplit.length === 1 ? 'is' : 'are') +
      ' not in the split (' + points.toFixed(1) + ' points).');
  }
  if (others) notes.push(others + ' of ' + stages.length + ' stages ' + (others === 1 ? 'needs' : 'need') + ' checking.');
  return notes.length ? notes.concat('See Check in the Stages tab.').join(' ') : '';
}

function trendRows(allRows) {
  var stageRows = countedRows_(allRows);
  var matches = matchGroups_(stageRows);
  var divisions = groupBy_(stageRows, function (r) { return r.Division; })
    .sort(function (x, y) { return y.length - x.length; });
  var courses = ['short', 'medium', 'long'].map(function (course) {
    return stageRows.filter(function (r) { return r.Course === course; });
  }).filter(function (rows) { return rows.length; });

  return {
    byMatch: [['Date', 'Match'].concat(TREND_COLUMNS)].concat(matches.map(function (rows) {
      return [rows[0].Date, rows[0].Match + ' (' + rows[0].Division + ')'].concat(trendValues_(rows));
    })),
    byCourse: [['Course', 'Stages'].concat(TREND_COLUMNS)].concat(courses.map(function (rows) {
      return [rows[0].Course, rows.length].concat(trendValues_(rows));
    })),
    byDivision: [['Division', 'Stages'].concat(TREND_COLUMNS)].concat(divisions.map(function (rows) {
      return [rows[0].Division, rows.length].concat(trendValues_(rows));
    })),
  };
}

function countedRows_(rows) {
  return rows.filter(function (r) { return r.Check !== REMOVED_FLAG; });
}

// The stages of each match, oldest match first.
function matchGroups_(rows) {
  return groupBy_(rows, function (r) {
    // The competitor id separates two entries in the same match.
    return [Number(r.Date), r.Match, String(r.Key).split(':')[0]].join('|');
  }).sort(function (x, y) { return x[0].Date - y[0].Date; });
}

// Stage % and each kind of loss, as a share of the points available.
function trendValues_(rows) {
  var scored = rows.filter(function (r) { return r['Stage %'] !== ''; });
  var earned = scored.reduce(function (total, r) { return total + (r['Stage %'] / 100) * r['Max points']; }, 0);
  var split = rows.filter(function (r) { return r['Lost: speed'] !== ''; });
  return [scored.length ? (earned / sum_(scored, 'Max points')) * 100 : ''].concat(SPLIT_HEADERS.map(function (header) {
    return split.length ? (sum_(split, header) / sum_(split, 'Max points')) * 100 : '';
  }));
}

function groupBy_(rows, keyOf) {
  var groups = new Map();
  rows.forEach(function (row) {
    var key = keyOf(row);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  });
  return Array.from(groups.values());
}

function sum_(rows, header) {
  return rows.reduce(function (total, row) { return total + row[header]; }, 0);
}

function blank_(value) {
  return value === null || value === undefined ? '' : value;
}

// Noon keeps the calendar date right if the script and the Sheet use different time zones.
function toDate_(isoDate) {
  var parts = isoDate.slice(0, 10).split('-').map(Number);
  return new Date(parts[0], parts[1] - 1, parts[2], 12);
}

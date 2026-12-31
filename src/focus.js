// The Focus tab: what costs the most right now, and which stages cost the most ever.

var FOCUS_MATCHES = 5;
var FOCUS_STAGES = 10;
var LOSS_NAMES = { 'Lost: C/D': 'C/D', 'Lost: penalties': 'Penalties', 'Lost: speed': 'Speed' };
var LOSS_PHRASES = { 'Lost: C/D': 'C and D hits', 'Lost: penalties': 'penalties', 'Lost: speed': 'speed' };

function focusTables(allRows) {
  var rows = countedRows_(allRows);
  var matches = matchGroups_(rows);
  var latest = matches.slice(-FOCUS_MATCHES);
  var before = matches.slice(-2 * FOCUS_MATCHES, -FOCUS_MATCHES);

  var compare = [['Matches', 'Stages', 'Points lost %', 'C/D %', 'Penalties %', 'Speed %', 'Slower %', 'A-hit %',
    'Misses per 100 shots', 'Stages without penalties %']];
  if (latest.length) compare.push(compareRow_('Latest' + matchCount_(latest.length), latest));
  var verdict = [];
  if (before.length) {
    compare.push(compareRow_('The ' + before.length + ' before', before));
    var change = compare[1].map(function (value, i) {
      if (i === 0) return 'Change';
      return i === 1 || value === '' || compare[2][i] === '' ? '' : value - compare[2][i];
    });
    compare.push(change);
    verdict = change.map(function (value, i) {
      if (typeof value !== 'number' || Math.abs(value) < 0.05) return '';
      var moreIsBetter = compare[0][i] === 'A-hit %' || compare[0][i] === 'Stages without penalties %';
      return value > 0 === moreIsBetter ? 'better' : 'worse';
    });
  }
  if (before.length) compare.push(compareRow_('All ' + matches.length + ' matches', matches));

  return { headline: headline_(latest), compare: compare, verdict: verdict, stages: expensiveStages_(rows) };
}

function matchCount_(count) {
  return count === 1 ? ' match' : ' ' + count + ' matches';
}

function headline_(latest) {
  var split = flatten_(latest).filter(hasSplit_);
  if (!split.length) return '';
  var biggest = biggestLoss_(function (header) { return sum_(split, header); });
  var lost = sum_(split, biggest);
  if (lost <= 0) return '';
  return 'Your biggest loss in your latest' + matchCount_(latest.length) + ': ' + LOSS_PHRASES[biggest] +
    ' (' + (lost / sum_(split, 'Max points') * 100).toFixed(1) + '% of the points available).';
}

function compareRow_(label, matches) {
  var rows = flatten_(matches);
  var split = rows.filter(hasSplit_);
  var timed = rows.filter(function (r) { return r['My time'] > 0 && r["Winner's time"] > 0; });
  var shot = rows.filter(function (r) { return shots_(r) > 0; });
  var shots = shot.reduce(function (total, r) { return total + shots_(r); }, 0);
  var share = function (header) { return split.length ? sum_(split, header) / sum_(split, 'Max points') * 100 : ''; };
  var clean = split.filter(function (r) { return r['Lost: penalties'] === 0; });
  return [
    label, rows.length, share('Lost'), share('Lost: C/D'), share('Lost: penalties'), share('Lost: speed'),
    timed.length ? (sum_(timed, 'My time') / sum_(timed, "Winner's time") - 1) * 100 : '',
    shots ? sum_(shot, 'A') / shots * 100 : '',
    shots ? sum_(shot, 'Misses') / shots * 100 : '',
    split.length ? clean.length / split.length * 100 : '',
  ];
}

function expensiveStages_(rows) {
  var top = rows.filter(function (r) { return typeof r.Lost === 'number'; })
    .sort(function (x, y) { return y.Lost - x.Lost; }).slice(0, FOCUS_STAGES);
  return [['Stage', 'Match', 'Date', 'Biggest loss', 'Lost', 'Lost: C/D', 'Lost: penalties', 'Lost: speed', 'Slower %', 'Misses']]
    .concat(top.map(function (r) {
      var cause = hasSplit_(r) ? LOSS_NAMES[biggestLoss_(function (header) { return r[header]; })] : 'See Check';
      return [r.Stage, r.Match, r.Date, cause, r.Lost, r['Lost: C/D'], r['Lost: penalties'], r['Lost: speed'],
        derivedValues_(r)['Slower %'], r.Misses];
    }));
}

function biggestLoss_(amount) {
  return SPLIT_HEADERS.reduce(function (best, header) { return amount(header) > amount(best) ? header : best; });
}

function hasSplit_(row) {
  return row['Lost: speed'] !== '';
}

function flatten_(groups) {
  return [].concat.apply([], groups);
}

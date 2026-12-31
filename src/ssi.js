// Reads my matches from Shoot'n Score It and turns them into MatchEntry/StageEntry objects.
// See docs/api-notes.md for what the fields mean.

var LIST_LIMIT_HINT = 80; // SSI may cut lists at roughly 90-100 rows.
var YEARS_BACK = 15;
var MY_MATCHES_QUERY =
  'query ($year: Int) { me { results(year: $year) { __typename ... on IpscCompetitorNode {' +
  ' id event { ... on IpscMatchNode { id name starts ends status } } } } } }';
var MATCH_QUERY =
  'query ($id: String!) { competitor(content_type: 23, id: $id) { ... on IpscCompetitorNode {' +
  ' id get_division_display handgun_div rifle_div shoots_handgun_major shoots_rifle_major is_disqualified div_place div_percent' +
  ' event { ... on IpscMatchNode { id name starts get_full_level_display' +
  ' stages { ... on IpscStageNode { id number name max_points minimum_rounds included } } } }' +
  ' scorecards { ... on IpscScoreCardNode {' +
  ' time points hitfactor ascore cscore dscore miss penalty procedural spec_penalty' +
  ' zeroed incomplete stage_not_fired disqualified div_place div_points combined_points' +
  ' stage { ... on IpscStageNode { id number name max_points minimum_rounds included } } } } } } }';
var DIVISION_BEST_QUERY = stageResultsQuery_('$id: String!, $division: String!', '(division: $division)');
var OVERALL_BEST_QUERY = stageResultsQuery_('$id: String!', '');

function stageResultsQuery_(variables, filter) {
  return 'query (' + variables + ') { stage(content_type: 24, id: $id) { ... on IpscStageNode {' +
    ' get_results' + filter + ' { scorecard { time hitfactor } } } } }';
}

function listMyMatches(client, thisYear) {
  var rows = client.query(MY_MATCHES_QUERY).me.results;
  if (rows.length >= LIST_LIMIT_HINT) {
    for (var year = thisYear; year > thisYear - YEARS_BACK; year--) {
      rows = rows.concat(client.query(MY_MATCHES_QUERY, { year: year }).me.results);
    }
  }
  var seen = new Set();
  return rows.filter(function (row) {
    if (row.__typename !== 'IpscCompetitorNode' || seen.has(row.id)) return false;
    seen.add(row.id);
    return true;
  }).map(function (row) {
    return {
      competitorId: row.id,
      matchId: row.event.id,
      name: row.event.name,
      endDate: localDate_(row.event.ends || row.event.starts),
      completed: row.event.status === 'cp',
    };
  }).sort(function (a, b) { return a.endDate < b.endDate ? -1 : a.endDate > b.endDate ? 1 : 0; });
}

function fetchMatch(client, summary) {
  var mine = client.query(MATCH_QUERY, { id: summary.competitorId }).competitor;
  if (!mine || !mine.event) throw new Error("Shoot'n Score It has no result for this match");
  var match = {
    competitorId: mine.id,
    matchId: mine.event.id,
    date: localDate_(mine.event.starts),
    name: mine.event.name,
    level: mine.event.get_full_level_display,
    division: mine.get_division_display,
    powerFactor: (mine.handgun_div ? mine.shoots_handgun_major : mine.shoots_rifle_major) ? 'major' : 'minor',
    place: mine.div_place,
    matchPct: number_(mine.div_percent),
  };
  var best = bestLookup_(client, mine.handgun_div || mine.rifle_div);

  match.stages = mine.scorecards.concat(missingCards_(mine)).filter(function (card) {
    return card.stage.included;
  }).sort(function (a, b) {
    return a.stage.number - b.stage.number;
  }).map(function (card) {
    var divisionBest = best.division(card);
    var myHf = number_(card.hitfactor);
    var wonDivision = card.div_place === 1 || (divisionBest && myHf > 0 && myHf >= divisionBest.hf - HF_TOLERANCE);
    return {
      competitorId: match.competitorId,
      matchId: match.matchId,
      stageId: card.stage.id,
      date: match.date,
      matchName: match.name,
      division: match.division,
      stageNumber: card.stage.number,
      stageName: card.stage.name,
      rounds: card.stage.minimum_rounds,
      maxPoints: card.stage.max_points,
      powerFactor: match.powerFactor,
      me: {
        time: number_(card.time),
        points: card.points,
        hf: myHf,
        stagePoints: number_(card.div_points),
        a: card.ascore,
        c: card.cscore,
        d: card.dscore,
        m: card.miss,
        ns: card.penalty, // SSI's name for no-shoots
        proc: card.procedural,
      },
      divisionBest: divisionBest,
      overallBest: wonDivision ? best.overall(card) : null,
      special: specialResult_(mine, card),
    };
  }).filter(function (stage) {
    // A stage nobody in the division has a score on was not part of the match for us.
    return stage.special !== 'NOT_SHOT' || stage.divisionBest;
  });
  return match;
}

// SSI has no scorecard for a stage I did not shoot, but it still costs me its points.
function missingCards_(mine) {
  var shot = mine.scorecards.map(function (card) { return card.stage.id; });
  return mine.event.stages.filter(function (stage) {
    return shot.indexOf(stage.id) < 0;
  }).map(function (stage) {
    return { stage: stage, notShot: true, div_points: 0 };
  });
}

// Finds the winner's hit factor and time. Some matches hide the stage lists; there the hit factor
// follows from my own stage points and the time stays unknown.
function bestLookup_(client, division) {
  var hidden = false;

  function lookup(query, variables, card, officialPoints) {
    if (!hidden) {
      try {
        var results = client.query(query, variables).stage.get_results;
        return results.length ? { hf: number_(results[0].scorecard.hitfactor), time: number_(results[0].scorecard.time) } : null;
      } catch (e) {
        if (!/not allowed to view results/i.test(e.message)) throw e;
        hidden = true;
      }
    }
    var points = number_(officialPoints);
    return points > 0 ? { hf: (number_(card.hitfactor) * card.stage.max_points) / points, time: null } : null;
  }

  return {
    division: function (card) {
      return lookup(DIVISION_BEST_QUERY, { id: card.stage.id, division: division }, card, card.div_points);
    },
    overall: function (card) {
      return lookup(OVERALL_BEST_QUERY, { id: card.stage.id }, card, card.combined_points);
    },
  };
}

function specialResult_(mine, card) {
  if (mine.is_disqualified || card.disqualified) return 'DQ';
  if (card.notShot) return 'NOT_SHOT';
  if (card.zeroed || card.stage_not_fired || card.incomplete) return 'ZEROED';
  return card.spec_penalty ? 'PERCENT_PENALTY' : '';
}

// SSI sends decimals as text. Missing values stay missing.
function number_(value) {
  return value === null || value === undefined || value === '' ? null : Number(value);
}

function localDate_(isoTime) {
  var d = new Date(isoTime);
  return [d.getFullYear(), ('0' + (d.getMonth() + 1)).slice(-2), ('0' + d.getDate()).slice(-2)].join('-');
}

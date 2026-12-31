// Scoring rules: who a stage is compared with, and where its match points went.

var POINTS_FOR = { major: { a: 5, c: 4, d: 2 }, minor: { a: 5, c: 3, d: 1 } };
var HF_TOLERANCE = 0.0002;
var STAGE_POINTS_TOLERANCE = 0.02;
var SPECIAL_FLAGS = {
  DQ: 'Disqualified: official result only',
  ZEROED: 'Stage zeroed: official result only',
  NOT_SHOT: 'Not shot: no score recorded',
  PERCENT_PENALTY: 'Special penalty: official result only',
};

function courseLength(rounds) {
  if (rounds <= 12) return 'short';
  return rounds <= 24 ? 'medium' : 'long';
}

function splitStage(entry) {
  var me = entry.me;
  var division = entry.divisionBest;
  var wonDivision = !entry.special && Boolean(division) && me.time > 0 && me.points / me.time >= division.hf - HF_TOLERANCE;
  var best = wonDivision ? entry.overallBest : division;
  var result = {
    comparedWith: wonDivision ? 'overall' : 'division',
    bestHf: best ? best.hf : null,
    bestTime: best ? best.time : null,
    lost: typeof me.stagePoints === 'number' ? entry.maxPoints - me.stagePoints : null,
    lostHits: null,
    lostPenalties: null,
    lostSpeed: null,
    flag: '',
  };

  result.flag = reasonForNoSplit_(entry, best, wonDivision);
  if (result.flag) {
    // The official stage points are against the division, so they can't be used when comparing with overall.
    if (wonDivision) result.lost = best && best.hf > 0 ? Math.max(0, entry.maxPoints * (1 - me.points / me.time / best.hf)) : null;
    return result;
  }

  result.flag = officialMismatch_(entry, wonDivision);

  if (wonDivision && me.points / me.time >= best.hf - HF_TOLERANCE) {
    result.lost = result.lostHits = result.lostPenalties = result.lostSpeed = 0;
    return result;
  }

  // What one more point, in the same time, would have been worth in match points.
  var value = entry.maxPoints / (me.time * best.hf);
  var worth = POINTS_FOR[entry.powerFactor];
  result.lost = entry.maxPoints - me.points * value;
  result.lostHits = (me.c * (worth.a - worth.c) + me.d * (worth.a - worth.d)) * value;
  result.lostPenalties = (15 * me.m + 10 * (me.ns + me.proc)) * value;
  result.lostSpeed = result.lost - result.lostHits - result.lostPenalties;
  return result;
}

function reasonForNoSplit_(entry, best, wonDivision) {
  var me = entry.me;
  if (!(entry.maxPoints > 0)) return 'No points available on this stage';
  if (entry.special) return SPECIAL_FLAGS[entry.special] || 'Special result: official result only';
  if (!(me.points > 0) || !(me.time > 0)) return SPECIAL_FLAGS.ZEROED;
  if (!best || !(best.hf > 0)) return wonDivision ? 'No overall result to compare with' : 'No division result to compare with';
  var worth = POINTS_FOR[entry.powerFactor];
  if (!worth) return 'Unknown power factor';
  if (me.a + me.c + me.d + me.m !== entry.rounds) return 'Hits do not add up to the round count';
  var points = worth.a * me.a + worth.c * me.c + worth.d * me.d - 10 * (me.m + me.ns + me.proc);
  if (points !== me.points) return 'Points mismatch: hits give ' + points + ', official is ' + me.points;
  return '';
}

function officialMismatch_(entry, wonDivision) {
  var me = entry.me;
  if (!Number.isFinite(me.hf) || !Number.isFinite(me.stagePoints)) return 'Official result missing: not checked';
  var hf = me.points / me.time;
  if (Math.abs(hf - me.hf) > HF_TOLERANCE) return 'Hit factor mismatch: calculated ' + hf.toFixed(4);
  var stagePoints = wonDivision ? entry.maxPoints : (entry.maxPoints * hf) / entry.divisionBest.hf;
  if (Math.abs(stagePoints - me.stagePoints) > STAGE_POINTS_TOLERANCE) {
    return 'Stage points mismatch: calculated ' + stagePoints.toFixed(2);
  }
  return '';
}

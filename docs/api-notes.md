# SSI GraphQL notes (tested 2026-12-31)

Both the API key and a login are needed for everything except reading the schema.
Content types: event 22, competitor 23, stage 24. Ids are strings, content types are Int. Decimals arrive as strings.

**My matches:** `me { results { __typename ... on IpscCompetitorNode {...} } }`. Optional `year`, `month` (Int).
`IpscSerieCompetitorNode` rows are series, not matches: skip them. Lists may be cut at roughly 90-100 rows (seen by another project), so page by year when a list is long.

**My scorecards:** `competitor(content_type: 23, id) { scorecards {...} event {...} }`, one request per match.
- `ascore cscore dscore miss procedural`; **no-shoots are `penalty`**. `points` is after penalties, `score` is before.
- `div_points` / `combined_points` are official stage points in the division / overall ("Kombinerad").
- Best hit factor = `hitfactor * max_points / div_points` (or `combined_points`).
- A stage without a scorecard was not shot. A stage with `included: false` does not count in the match: skip it.
- Power factor: `shoots_handgun_major`, `shoots_rifle_major`. Division: `get_division_display`; the filter code is in `handgun_div`, also for PCC (`hg17`).
- `disqualified`, `is_disqualified`, `zeroed`, `stage_not_fired`, `incomplete`, `spec_penalty` exist, but none of the owner's results use them, so their exact values are unconfirmed. `tot_penalty` counts no-shoots.

**Stage winners:** `stage(content_type: 24, id) { get_results(division: "hg1") { scorecard { time hitfactor } } }`.
Returns every shooter in the division, best first. Without `division` it returns the overall list. One request per stage.
Matches whose results are only for participants (`event.results` = `cmp`) answer "Not allowed to view results", even to a participant.
Own scorecards still work there, so the winner's hit factor is known but the time is not.

**Event status:** `cp` = completed. `starts`/`ends` are UTC; `ends` can be null.

**Checked:** 21 matches, 169 stages. Points equal hits on every stage, and stage points add up to the official match points in every match.
Laholm 2026 stage 13 has 8 hits but 45 max points, so it is flagged instead of split.

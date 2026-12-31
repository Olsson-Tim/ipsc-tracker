# IPSC tracker: design

Status: approved 2026-12-26

## Why
See where match points are lost, per stage and over time, to decide what to train.

## Goals
- Every IPSC match the owner has shot on Shoot'n Score It (SSI), in one private Google Sheet.
- Each stage's lost points split into C/D hits, penalties and speed.
- Hit factor shown for the owner and for the comparison shooter.

Non-goals: live scoring, analysing other shooters, other sports.
It has failed if the numbers disagree with the official results, or an update wipes the owner's notes.

## Tabs
**Stages** (main view), one row per stage:
date, match, division, stage, course (short <=12 / medium <=24 / long), rounds, max points,
my time, winner's time, **my hit factor, winner's hit factor**, points,
A, C, D, misses, no-shoots, procedurals, stage %, match points lost,
lost to C/D, lost to penalties, lost to speed, compared with (division/overall), check, notes.

**Matches**, one row per match and division entered:
date, match, level, division, power factor, placement, match %, total lost and its split, check, notes.

**Trends**: stage % and the loss split per match over time, and by course length.
Uses stage %, not average hit factor: hit factors are not comparable between different stages.
Losses are shown as % of the points available, so match size does not matter.

## Calculation rules
- Compare with the stage winner in the owner's division. If the owner won the stage in the division,
  compare with the overall stage winner (SSI "Kombinerad"). If they won overall, lost = 0.
- Value of one point = stage max points / (my time x winner's hit factor).
- C/D loss = points dropped on C and D x that value (major: C 1, D 3. minor: C 2, D 4).
- Penalty loss = (15 per miss, 10 per no-shoot or procedural) x that value.
- Speed loss = the remainder. Negative means a clean run at that time would have beaten the winner.
- DQ, zeroed stages and special % penalties: show the official result, flag the row, no split.
- Hit factor and stage points are recalculated and checked against SSI's; mismatches are flagged.

## How it runs
Apps Script inside the Sheet: a menu with "Update now". It never runs on its own (owner's decision, 2026-12-31).
- API key and login are entered by the owner into the script's private settings, never into cells or code.
  Anyone with edit access to the Sheet could read them, so the Sheet stays private.
- One request at a time, max 1 per second, backs off on slow/429/5xx replies.
- Finished matches are stored and not downloaded at every update. The first import can resume if it stops.
- Rows are matched by SSI id, so updates never duplicate rows or touch notes.
- The key works Monday-Friday (UTC) at first. On other days it reports that and changes nothing.

## Approaches
1. Apps Script in the Sheet (recommended): no Google Cloud setup, works with the computer off.
2. Python on the Mac: easier to test, but needs Google Cloud credentials and the computer on.
3. Manual CSV import: simplest, but manual work after every match.

## Depends on
The API must expose past matches, own scorecards, stage details and stage winners' results.
Unconfirmed until SSI enables the key. A read-only test comes first; if something is missing, revisit this design.

## Check
The split for a real match must add up to the points lost, and every stage must match the official results.

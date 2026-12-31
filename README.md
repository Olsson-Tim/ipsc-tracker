# IPSC tracker

See where you lose match points in IPSC, and what to train next.

This Google Sheets script imports your own results from [Shoot'n Score It](https://shootnscoreit.com) (SSI) and compares every stage with the stage winner. It splits the points you lost into three causes: **C and D hits**, **penalties** and **speed**.

## What you get

One row per stage. An example with made-up numbers:

| Rounds | My time | Winner's time | My HF | Winner's HF | A / C / D / Miss | Stage % | Lost | C/D | Penalties | Speed |
|---|---|---|---|---|---|---|---|---|---|---|
| 24 | 14.00 | 11.20 | 6.93 | 10.00 | 17 / 5 / 1 / 1 | 69.3 | 36.9 | 6.9 | 12.9 | 17.1 |

The Sheet has four tabs:

- **Focus**: your biggest loss right now, your latest 5 matches against the 5 before, and your 10 most expensive stages.
- **Stages**: hits, A-hit %, times, how much slower you were than the winner, hit factors, the split and your biggest loss for every stage, with a column for your own notes.
- **Matches**: placement, match % and total losses for each match.
- **Trends**: how your losses change over time, by division, and on short, medium and long courses.

## What you need

- A Shoot'n Score It account with an email and password, and results from IPSC matches.
- Your own SSI API key. Request one from SSI while logged in. They approve keys by hand, ask what you will use it for, and may limit a new key to weekdays.
- A Google account.
- [Node.js](https://nodejs.org) on your computer, to put the script together.

## Install

1. Download this repository and run this in its folder:
   ```
   node build.js
   ```
   It creates `dist/Code.gs`.
2. Create a new Google Sheet and **keep it private**. Anyone who can edit the Sheet can read the login you save in it.
3. In the Sheet, choose **Extensions > Apps Script**. Replace what is there with the contents of `dist/Code.gs`, and save.
4. Reload the Sheet. An **IPSC** menu appears after a few seconds.
5. Choose **IPSC > Settings**. Google asks for permission the first time and warns that it has not verified the app, because the script is your own copy. Choose **Advanced**, then **Go to (project name)**, and allow what it asks for.
6. Open **Settings** again and enter your API key, email and password.
7. Choose **IPSC > Update now**. The first import can take several minutes. If it says matches are left, run it again.

It only runs when you choose **Update now**.

To install a newer version, repeat steps 1 and 3 in the same Sheet. Your settings, notes and data are kept, and new columns are added and filled in at the next update.

## How it calculates

- Each stage is compared with the **winner in your division**. If you won the stage in your division, it is compared with the **overall** winner instead.
- **C/D**: the points you dropped on C and D hits, by your power factor.
- **Penalties**: 15 points per miss (the lost A plus the penalty) and 10 per no-shoot or procedural.
- **Speed**: what is left. This is the gap that would remain if you had shot only A hits in the same time. A negative number means that run would have beaten the winner.

Points are converted to match points, so losses can be compared between stages. Hit factors and stage points are recalculated and checked against the official results. The **Check** column says when something does not add up.

## Good to know

- Filter, add your own columns and write in **Notes** freely. Your notes and columns stay with their row. Do not rename the other columns.
- Every update sorts **Stages** and **Matches** with the newest match first.
- In **Stages**, the filters in the top row pick a division, course length or biggest loss. Click **+** above the columns to show rounds, times and hit counts.
- Losses are shaded by their share of the points available, so big and small stages can be compared.
- **Focus** and **Trends** are rebuilt at every update, so do not keep your own notes or charts there.
- The filters, column widths, folded columns and colours are set up once. Change them as you like. Delete the **Focus** tab and update to get any missing ones back.
- Finished matches are downloaded once. Matches from the last 14 days are checked again, in case scores were corrected.
- If a match only shows results to participants, you see the winner's hit factor but not the time.
- Disqualifications, zeroed stages and special penalties show the official result without a split.
- It has been tried with handgun and PCC matches. Shotgun is not supported.

## Your login and privacy

Your API key, email and password are stored in your Sheet's script settings and sent only to Shoot'n Score It. Apart from logging in, the script only reads data. It does not save other shooters' names.

To remove your login, open **Project Settings > Script Properties** in Apps Script and delete `SSI_KEY`, `SSI_EMAIL` and `SSI_PASSWORD`.

Never put your key or password in a file in this repository.

## For developers

- `src/` holds the script and `build.js` joins it into one file. There are no dependencies.
- [docs/api-notes.md](docs/api-notes.md) describes the parts of the SSI API that are used, and [design.md](design.md) explains the choices behind the project.
- `tools/check-secrets.js` stops a push that contains your login. It is for macOS and expects the Keychain items `ssi-api-key`, `ssi-email` and `ssi-password`. Turn it on with `git config core.hooksPath .githooks`.
- Please go easy on the API: the script sends one request at a time, at most one per second.

This is a hobby project and is not affiliated with Shoot'n Score It or IPSC.

## License

[MIT](LICENSE)

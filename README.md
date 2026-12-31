# IPSC tracker

Imports my IPSC results from Shoot'n Score It into a private Google Sheet and shows where match points are lost.

## Install
1. In Terminal: `cd /Users/grupp9/dev/ipsc-tracker && node build.js && pbcopy < dist/Code.gs` (this copies the code).
2. Create a new Google Sheet and keep it private: anyone who can edit it can read the saved login.
3. In the Sheet, choose **Extensions > Apps Script**. Delete what is in the editor, paste, and save.
4. Reload the Sheet. An **IPSC** menu appears after a few seconds.
5. Choose **IPSC > Settings**. Google asks for permission the first time and warns that it has not verified the app. That is expected, because it is your own script: choose **Advanced**, then **Go to (project name)**, and allow everything it asks for. Then choose Settings again and enter the API key, email and password.
6. Choose **IPSC > Update now**. The first import takes a few minutes. If it says matches are left, run it again.
7. Choose **IPSC > Turn on daily update**.

## Good to know
- Sort, add columns and write in **Notes** freely. Do not rename the other columns. **Trends** is rebuilt at every update.
- Matches that ended in the last 14 days are checked again, in case scores were corrected.
- If the daily update finds a problem you need to fix, Google emails you.
- **Check** says why a stage has no split, or does not match the official result.
- Matches with results only for participants show the winner's hit factor but not the time.
- The API key only works Monday to Friday (UTC) until Shoot'n Score It gives full access.

## Update the code
Repeat steps 1 and 3 in the same Sheet. Settings and data are kept.

## Remove the login
In Apps Script: **Project Settings > Script Properties**, delete `SSI_KEY`, `SSI_EMAIL` and `SSI_PASSWORD`. Also delete the daily update under **Triggers**.

## Tests
`node --test 'tests/*.test.js'`. API details are in `docs/api-notes.md`.

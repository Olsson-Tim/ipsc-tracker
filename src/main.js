// What the owner sees: the menu, settings, and the update itself.

var RECHECK_DAYS = 14; // Scores can be corrected after a match.
var TIME_LIMIT_MS = 4.5 * 60 * 1000; // Google stops scripts after 6 minutes.
var STOPPING_CODES = ['KEY_INACTIVE', 'LOGIN_FAILED', 'GOOGLE_BLOCKED'];
var SETTINGS_FIELDS = { key: 'SSI_KEY', email: 'SSI_EMAIL', password: 'SSI_PASSWORD' };

// deps: spreadsheet, now() -> ms, lock() -> boolean, unlock(), listMatches() -> summaries, fetchMatch(summary) -> MatchEntry
function runUpdate(deps) {
  if (!deps.lock()) return { message: 'An update is already running', imported: 0, remaining: 0 };
  try {
    return updateMatches_(deps);
  } catch (e) {
    return { message: explain_(e), code: e.code || 'ERROR', imported: 0, remaining: 0 };
  } finally {
    deps.unlock();
  }
}

function updateMatches_(deps) {
  var started = deps.now();
  var completed = deps.listMatches().filter(function (m) { return m.completed; });

  ensureTabs(deps.spreadsheet);
  var stages = deps.spreadsheet.getSheetByName('Stages');
  var matches = deps.spreadsheet.getSheetByName('Matches');
  // Writing nothing still checks the columns, before anything is downloaded.
  upsertRows(stages, STAGE_HEADERS, []);
  upsertRows(matches, MATCH_HEADERS, []);

  var stored = new Set(readRows(matches, MATCH_HEADERS).map(function (row) { return row.Key; }));
  var recheckFrom = localDate_(started - RECHECK_DAYS * 24 * 60 * 60 * 1000);
  var todo = completed.filter(function (m) {
    return !stored.has(m.competitorId + ':' + m.matchId) || m.endDate >= recheckFrom;
  });

  var imported = 0;
  var next = 0;
  var unavailable = 0; // Matches in a row that SSI did not answer for.
  var failures = [];
  var stoppedBy = null;
  while (next < todo.length && !stoppedBy && deps.now() - started < TIME_LIMIT_MS) {
    var summary = todo[next++];
    try {
      var match = deps.fetchMatch(summary);
      var rows = match.stages.map(stageRow);
      upsertRows(stages, STAGE_HEADERS, rows);
      markRemovedStages_(stages, match.competitorId, rows);
      upsertRows(matches, MATCH_HEADERS, [matchRow(match)]); // Last: this row marks the match as complete.
      imported++;
      unavailable = 0;
    } catch (e) {
      if (STOPPING_CODES.indexOf(e.code) >= 0) {
        stoppedBy = e;
        break;
      }
      failures.push({ text: summary.name + ' (' + e.message + ')', code: e.code === 'UNAVAILABLE' ? e.code : 'MATCH_FAILED' });
      unavailable = e.code === 'UNAVAILABLE' ? unavailable + 1 : 0;
      if (unavailable === 2) { // One match may be broken at SSI. Two in a row means SSI is down.
        stoppedBy = e;
        failures.splice(-2);
      }
    }
  }
  var allStages = readRows(stages, STAGE_HEADERS);
  if (allStages.length) writeTrends(deps.spreadsheet, trendRows(allStages));

  var remaining = todo.length - imported - failures.length;
  var codes = failures.map(function (f) { return f.code; });
  var parts = [imported ? countMatches_(imported) + ' imported or refreshed.' : ''];
  if (failures.length) parts.push('Could not import: ' + failures.map(function (f) { return f.text; }).join('; ') + '.');
  if (stoppedBy) parts.push(explain_(stoppedBy));
  if (remaining) parts.push(countMatches_(remaining) + ' left. Choose Update now again to continue.');
  return {
    message: parts.filter(Boolean).join(' ') || 'Everything is up to date.',
    code: stoppedBy ? stoppedBy.code : codes.indexOf('MATCH_FAILED') >= 0 ? 'MATCH_FAILED' : codes[0],
    imported: imported,
    remaining: remaining,
  };
}

// A correction can remove a stage from a match. Its row stays, with the owner's notes, but is marked.
function markRemovedStages_(sheet, competitorId, currentRows) {
  var current = new Set(currentRows.map(function (row) { return row.Key; }));
  var removed = readRows(sheet, STAGE_HEADERS).filter(function (row) {
    return row.Key.indexOf(competitorId + ':') === 0 && !current.has(row.Key) && row.Check !== REMOVED_FLAG;
  });
  removed.forEach(function (row) { row.Check = REMOVED_FLAG; });
  upsertRows(sheet, STAGE_HEADERS, removed);
}

function countMatches_(count) {
  return count + (count === 1 ? ' match' : ' matches');
}

function explain_(error) {
  if (error.code === 'KEY_INACTIVE') {
    return error.message.replace(/\.$/, '') + ". Until Shoot'n Score It gives you full access, the key only works Monday to Friday (UTC). " +
      'If today is a weekday, check the key in Settings.';
  }
  return error.message;
}

function onOpen() {
  SpreadsheetApp.getUi().createMenu('IPSC')
    .addItem('Update now', 'updateNow')
    .addItem('Settings', 'openSettings')
    .addItem('Turn on daily update', 'turnOnDailyUpdate')
    .addToUi();
}

function updateNow() {
  SpreadsheetApp.getUi().alert(updateFromSsi_().message);
}

function dailyUpdate() {
  var result = updateFromSsi_();
  console.log(result.message);
  var day = new Date(Date.now()).getUTCDay();
  var passesByItself = result.code === 'UNAVAILABLE' || (result.code === 'KEY_INACTIVE' && (day === 0 || day === 6));
  // An error makes Google email the owner.
  if (result.code && !passesByItself) throw new Error(result.message);
}

function turnOnDailyUpdate() {
  var on = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'dailyUpdate'; });
  if (!on) ScriptApp.newTrigger('dailyUpdate').timeBased().everyDays(1).atHour(5).create();
  SpreadsheetApp.getUi().alert('The daily update is on. It runs early every morning.');
}

function updateFromSsi_() {
  var properties = PropertiesService.getScriptProperties();
  var credentials = {};
  Object.keys(SETTINGS_FIELDS).forEach(function (field) {
    credentials[field] = properties.getProperty(SETTINGS_FIELDS[field]);
  });
  if (!credentials.key || !credentials.email || !credentials.password) {
    return { message: 'Add your API key, email and password under IPSC > Settings first.', code: 'NO_SETTINGS', imported: 0, remaining: 0 };
  }

  var client = createClient({
    credentials: credentials,
    fetch: fetchWithGoogle_,
    sleep: function (ms) { Utilities.sleep(ms); },
    now: Date.now,
  });
  var lock = LockService.getDocumentLock();
  return runUpdate({
    spreadsheet: SpreadsheetApp.getActiveSpreadsheet(),
    now: Date.now,
    lock: function () { return lock.tryLock(0); },
    unlock: function () {
      SpreadsheetApp.flush(); // Finish writing before another update may start.
      lock.releaseLock();
    },
    listMatches: function () { return listMyMatches(client, new Date().getFullYear()); },
    fetchMatch: function (summary) { return fetchMatch(client, summary); },
  });
}

function fetchWithGoogle_(url, options) {
  var response;
  try {
    response = UrlFetchApp.fetch(url, {
      method: options.method,
      contentType: options.contentType,
      headers: options.headers,
      payload: options.body,
      muteHttpExceptions: true, // Error replies say why, for example that the key is not active.
    });
  } catch (e) {
    // Google words these in the owner's language. The original text is not repeated: it can contain request details.
    if (/permission|authori[sz]|behörighet|auktoriser|too many times|för många gånger|quota/i.test(e.message)) {
      var blocked = new Error('Google stopped the request: the script is missing a permission or has reached its daily limit. ' +
        'Reload the Sheet, choose IPSC > Update now and allow everything Google asks for, or try again tomorrow.');
      blocked.code = 'GOOGLE_BLOCKED';
      throw blocked;
    }
    throw e;
  }
  return { status: response.getResponseCode(), text: response.getContentText() };
}

function openSettings() {
  SpreadsheetApp.getUi().showModalDialog(HtmlService.createHtmlOutput(settingsHtml_()).setWidth(380).setHeight(330), 'IPSC settings');
}

// Called from the settings window. Blank fields keep what was saved before.
function saveSettings(form) {
  var values = {};
  Object.keys(SETTINGS_FIELDS).forEach(function (field) { values[field] = String(form[field] || '').trim(); });
  if (values.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(values.email)) {
    throw new Error('That does not look like an email address. Nothing was saved.');
  }
  var properties = PropertiesService.getScriptProperties();
  Object.keys(SETTINGS_FIELDS).forEach(function (field) {
    if (values[field]) properties.setProperty(SETTINGS_FIELDS[field], values[field]);
  });
}

function settingsHtml_() {
  return '<style>body{font:14px Arial,sans-serif}label{display:block;margin:0 0 12px}' +
    'input{display:block;width:100%;box-sizing:border-box;margin-top:4px;padding:6px}</style>' +
    '<form id="f">' +
    '<label>API key<input name="key" type="password" autocomplete="off"></label>' +
    "<label>Shoot'n Score It email<input name=\"email\" type=\"text\" autocomplete=\"off\"></label>" +
    "<label>Shoot'n Score It password<input name=\"password\" type=\"password\" autocomplete=\"off\"></label>" +
    '<p>Blank fields keep what is already saved. Anyone who can edit this Sheet can read these, so keep it private.</p>' +
    '<button type="submit">Save</button> <span id="s" role="status"></span></form>' +
    '<script>var f=document.getElementById("f"),s=document.getElementById("s");' +
    'f.addEventListener("submit",function(e){e.preventDefault();s.textContent="Saving...";' +
    'google.script.run.withSuccessHandler(function(){google.script.host.close();})' +
    '.withFailureHandler(function(err){s.textContent=err.message;})' +
    '.saveSettings({key:f.elements.key.value,email:f.elements.email.value,password:f.elements.password.value});});</script>';
}

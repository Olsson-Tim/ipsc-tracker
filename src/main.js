// What the owner sees: the menu, settings, and the update itself.

var RECHECK_DAYS = 14; // Scores can be corrected after a match.
var TIME_LIMIT_MS = 4.5 * 60 * 1000; // Google stops scripts after 6 minutes.
var STOPPING_CODES = ['KEY_INACTIVE', 'LOGIN_FAILED', 'UNAVAILABLE'];
var SETTINGS_FIELDS = { key: 'SSI_KEY', email: 'SSI_EMAIL', password: 'SSI_PASSWORD' };

// deps: spreadsheet, now() -> ms, lock() -> boolean, unlock(), listMatches() -> summaries, fetchMatch(summary) -> MatchEntry
function runUpdate(deps) {
  if (!deps.lock()) return { message: 'An update is already running', imported: 0, remaining: 0 };
  try {
    return updateMatches_(deps);
  } catch (e) {
    return { message: explain_(e), code: e.code, imported: 0, remaining: 0 };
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
  var handled = 0;
  var failures = [];
  var stoppedBy = null;
  while (handled < todo.length && !stoppedBy && deps.now() - started < TIME_LIMIT_MS) {
    try {
      var match = deps.fetchMatch(todo[handled]);
      upsertRows(stages, STAGE_HEADERS, match.stages.map(stageRow));
      upsertRows(matches, MATCH_HEADERS, [matchRow(match)]); // Last: this row marks the match as complete.
      imported++;
    } catch (e) {
      if (STOPPING_CODES.indexOf(e.code) >= 0) {
        stoppedBy = e;
        break;
      }
      failures.push(todo[handled].name + ' (' + e.message + ')');
    }
    handled++;
  }
  if (imported) writeTrends(deps.spreadsheet, trendRows(readRows(stages, STAGE_HEADERS)));

  var remaining = todo.length - handled;
  var parts = [imported ? countMatches_(imported) + ' imported or refreshed.' : ''];
  if (failures.length) parts.push('Could not import: ' + failures.join('; ') + '.');
  if (stoppedBy) parts.push(explain_(stoppedBy));
  if (remaining) parts.push(countMatches_(remaining) + ' left. Choose Update now again to continue.');
  return {
    message: parts.filter(Boolean).join(' ') || 'Everything is up to date.',
    code: stoppedBy ? stoppedBy.code : undefined,
    imported: imported,
    remaining: remaining,
  };
}

function countMatches_(count) {
  return count + (count === 1 ? ' match' : ' matches');
}

function explain_(error) {
  if (error.code === 'KEY_INACTIVE') {
    return "The API key is not active right now. Unless Shoot'n Score It has given you full access, it only works Monday to Friday (UTC).";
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
  // An error makes Google email the owner. An inactive key or a busy site sorts itself out.
  if (result.code === 'LOGIN_FAILED' || result.code === 'NO_SETTINGS') throw new Error(result.message);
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
    unlock: function () { lock.releaseLock(); },
    listMatches: function () { return listMyMatches(client, new Date().getFullYear()); },
    fetchMatch: function (summary) { return fetchMatch(client, summary); },
  });
}

function fetchWithGoogle_(url, options) {
  var response = UrlFetchApp.fetch(url, {
    method: options.method,
    contentType: options.contentType,
    headers: options.headers,
    payload: options.body,
    muteHttpExceptions: true, // Error replies say why, for example that the key is not active.
  });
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

// Talks to Shoot'n Score It: login, one request at a time, waiting and retrying politely.

var SSI_URL = 'https://shootnscoreit.com/graphql/';
var MIN_GAP_MS = 1000;
var RETRY_WAITS_MS = [2000, 4000, 8000];
var LOGIN_MUTATION =
  'mutation ($email: String!, $password: String!) {' +
  ' token_auth(email: $email, password: $password) { token { token } success errors } }';

// deps: fetch(url, options) -> {status, text}, sleep(ms), now() -> ms, credentials {key, email, password}
function createClient(deps) {
  var credentials = deps.credentials;
  var token = null;
  var lastStart = null;

  function fail(code, message) {
    [credentials.key, credentials.email, credentials.password, token].forEach(function (secret) {
      if (secret) message = message.split(secret).join('[hidden]');
    });
    var error = new Error(message);
    error.code = code;
    return error;
  }

  function fetchOnce(options) {
    if (lastStart !== null) {
      var wait = lastStart + MIN_GAP_MS - deps.now();
      if (wait > 0) deps.sleep(wait);
    }
    lastStart = deps.now();
    try {
      return deps.fetch(SSI_URL, options);
    } catch (e) {
      if (e.code) throw e; // Our own error, for example a missing Google permission.
      return { status: 0, text: '' }; // Timeout or no connection. Its message could contain request details.
    }
  }

  // Returns {status, data, error}: a parsed reply, whether or not the query worked.
  function send(query, variables, useToken) {
    var headers = { 'x-api-key': credentials.key };
    if (useToken) headers.Authorization = 'JWT ' + token;
    var options = {
      method: 'post',
      contentType: 'application/json',
      headers: headers,
      body: JSON.stringify({ query: query, variables: variables || {} }),
    };
    var reply = fetchOnce(options);
    for (var i = 0; i < RETRY_WAITS_MS.length && isTemporary_(reply.status); i++) {
      deps.sleep(RETRY_WAITS_MS[i]);
      reply = fetchOnce(options);
    }
    if (isTemporary_(reply.status)) {
      throw fail('UNAVAILABLE', "Shoot'n Score It is not responding. Try again later.");
    }

    var parsed;
    try {
      parsed = JSON.parse(reply.text);
    } catch (e) {
      throw fail('UNAVAILABLE', "Shoot'n Score It sent a reply that could not be read (status " + reply.status + ').');
    }
    var errors = (parsed && parsed.errors) || [];
    var code = errors.map(function (e) { return (e.extensions && e.extensions.code) || ''; }).join(' ');
    var message = errors.map(function (e) { return e.message; }).join('; ');
    if (/\bAPI_KEY_/.test(code)) throw fail('KEY_INACTIVE', 'The API key is not active: ' + message);
    if (!message && (reply.status >= 400 || !parsed || !parsed.data)) message = 'status ' + reply.status;
    return { status: reply.status, data: parsed && parsed.data, error: message };
  }

  function login() {
    token = null;
    var reply = send(LOGIN_MUTATION, { email: credentials.email, password: credentials.password }, false);
    var result = reply.data && reply.data.token_auth;
    if (reply.error || !result || !result.success || !result.token) {
      throw fail('LOGIN_FAILED', "Could not log in to Shoot'n Score It. Check the email and password in Settings.");
    }
    token = result.token.token;
  }

  function query(gql, variables) {
    if (!token) login();
    var reply = send(gql, variables, true);
    if (reply.error && isLoggedOut_(reply)) {
      login();
      reply = send(gql, variables, true);
    }
    if (reply.error) throw fail('QUERY_FAILED', "Shoot'n Score It refused the request: " + reply.error);
    return reply.data;
  }

  return { query: query };
}

function isTemporary_(status) {
  return status === 0 || status === 429 || status >= 500;
}

function isLoggedOut_(reply) {
  return reply.status === 401 || /signature|authentication|token .*(expired|invalid)|(expired|invalid) token/i.test(reply.error);
}

// AIERP planner screen — the single HTTP layer.
//
// Every /api/* call in the app goes through Api.get / Api.request:
// the signed-in user's bearer token is attached automatically, and a
// 401 means "signed out" — the token is cleared and the sign-in flow
// restarts (the handler is installed by the shell, see auth.js/app.js).
// A failed answer rejects with an Error whose message is the detail
// as text: a string as it is, a validation list as <field>:
// <message> entries, an object's message, anything else as its JSON.
// A write that succeeds marks the Overview's figures stale, whichever
// view made it, so the Overview's next visit re-requests them.
(function (global) {
  'use strict';

  var TOKEN_KEY = 'aierp_token';

  function getToken() {
    try {
      return global.sessionStorage.getItem(TOKEN_KEY);
    } catch (error) {
      return null;
    }
  }

  function setToken(token) {
    try {
      if (token) {
        global.sessionStorage.setItem(TOKEN_KEY, token);
      } else {
        global.sessionStorage.removeItem(TOKEN_KEY);
      }
    } catch (error) {
      // Storage may be unavailable (e.g. blocked cookies): the app keeps
      // working, it just cannot remember the session between reloads.
    }
  }

  var onUnauthorized = null;

  function setUnauthorizedHandler(handler) {
    onUnauthorized = typeof handler === 'function' ? handler : null;
  }

  // The request parts pydantic's loc arrays open with — never the
  // field name.
  var DETAIL_SCOPES = ['body', 'query', 'path', 'header', 'cookie'];

  // A failed answer's detail as one line of text, or null when there
  // is none. A validation list — an array — reads its entries that
  // carry a non-empty string msg: the message, a leading pydantic
  // "Value error, " dropped, and "<field>: " prefixed where the
  // entry's loc is an array holding a string beyond the request
  // scopes (body, query, path, header, cookie) — the last such
  // string, so ["body", "lines", 0] reads "lines: …" and ["body"]
  // reads the message alone — the entries joined with "; "; a list
  // with no such entry goes on. An object with a non-empty string
  // message reads that message. Anything else reads its JSON, or
  // null when that throws.
  function detailText(detail) {
    if (Array.isArray(detail)) {
      var texts = [];
      for (var i = 0; i < detail.length; i++) {
        var entry = detail[i];
        if (
          !entry ||
          typeof entry !== 'object' ||
          typeof entry.msg !== 'string' ||
          entry.msg === ''
        ) {
          continue;
        }
        var message = entry.msg;
        if (message.indexOf('Value error, ') === 0) {
          message = message.slice('Value error, '.length);
        }
        var field = null;
        if (Array.isArray(entry.loc)) {
          for (var j = 0; j < entry.loc.length; j++) {
            var part = entry.loc[j];
            if (typeof part === 'string' && DETAIL_SCOPES.indexOf(part) === -1) {
              field = part;
            }
          }
        }
        if (field !== null) {
          message = field + ': ' + message;
        }
        texts.push(message);
      }
      if (texts.length > 0) {
        return texts.join('; ');
      }
    }
    if (
      detail &&
      typeof detail === 'object' &&
      typeof detail.message === 'string' &&
      detail.message !== ''
    ) {
      return detail.message;
    }
    try {
      return JSON.stringify(detail);
    } catch (error) {
      return null;
    }
  }

  // The Error message of a failed answer: a string detail as it is
  // (an empty string gives nothing), any other detail through
  // detailText — false and 0 among them, not skipped for being
  // falsy — and "Request failed (<status>)." where there is no
  // detail or the text gives nothing.
  function errorMessage(payload, status) {
    var detail = payload ? payload.detail : null;
    if (typeof detail === 'string') {
      return detail === ''
        ? 'Request failed (' + status + ').'
        : detail;
    }
    if (detail !== null && detail !== undefined) {
      var text = detailText(detail);
      if (text) {
        return text;
      }
    }
    return 'Request failed (' + status + ').';
  }

  // How long a call may take before it is abandoned, its body
  // included: five minutes for a request, ten for a download. Both sit
  // far above the slowest answer a live server gives, so the limit
  // only ever ends a call that would otherwise hang forever — and it
  // uses the page's own timers, which the caller clears at every
  // ending so a finished call leaves no timer behind.
  var REQUEST_TIMEOUT_MS = 300000;
  var DOWNLOAD_TIMEOUT_MS = 600000;

  function timeoutError() {
    var error = new Error('The server took too long to answer. Please try again.');
    error.timeout = true;
    return error;
  }

  // The page's own timer that abandons a call that has not finished,
  // its body included, within limitMs: at the limit it aborts the
  // fetch and flags the outcome, so the promise rejects with the
  // timeout error instead of staying open.
  function startTimeout(limitMs) {
    var controller = new global.AbortController();
    var timedOut = false;
    var timer = global.setTimeout(function () {
      timedOut = true;
      controller.abort();
    }, limitMs);
    return {
      signal: controller.signal,
      clear: function () {
        global.clearTimeout(timer);
      },
      timedOut: function () {
        return timedOut;
      },
    };
  }

  // A write that succeeds marks the Overview's figures stale,
  // whichever view made it: the next time the Overview is the active
  // view it re-requests its regions. A read, and a write that fails,
  // leave the figures as they are; a page whose Overview script never
  // loaded keeps working.
  function markOverviewStale() {
    if (global.Overview && typeof global.Overview.invalidate === 'function') {
      global.Overview.invalidate();
    }
  }

  async function request(path, options) {
    options = options || {};
    var headers = {};
    var source = options.headers || {};
    for (var key in source) {
      if (Object.prototype.hasOwnProperty.call(source, key)) {
        headers[key] = source[key];
      }
    }
    var token = getToken();
    if (token) {
      headers['Authorization'] = 'Bearer ' + token;
    }

    var watchdog = startTimeout(REQUEST_TIMEOUT_MS);

    var response;
    try {
      response = await global.fetch(path, {
        method: options.method || 'GET',
        headers: headers,
        body: options.body,
        signal: watchdog.signal,
      });
    } catch (networkError) {
      watchdog.clear();
      if (watchdog.timedOut()) {
        throw timeoutError();
      }
      var offline = new Error('The server could not be reached. Please try again.');
      offline.network = true;
      throw offline;
    }

    if (response.status === 401) {
      watchdog.clear();
      setToken(null);
      if (onUnauthorized) {
        onUnauthorized('unauthorized');
      }
      var signedOut = new Error('Signed out.');
      signedOut.unauthorized = true;
      throw signedOut;
    }

    var payload = null;
    try {
      payload = await response.json();
    } catch (parseError) {
      if (watchdog.timedOut()) {
        watchdog.clear();
        throw timeoutError();
      }
      // A non-JSON body: fine on success (empty body), informative below.
    }
    watchdog.clear();

    if (!response.ok) {
      var apiError = new Error(errorMessage(payload, response.status));
      apiError.status = response.status;
      throw apiError;
    }
    // A write that succeeds — any method but GET — marks the
    // Overview's figures stale, whichever view made it.
    if (String(options.method || 'GET').toUpperCase() !== 'GET') {
      markOverviewStale();
    }
    return payload;
  }

  function get(path) {
    return request(path);
  }

  // Download a file the API serves (e.g. a CSV export): the same bearer
  // token as request, and a 401 means the same "signed out" — the token
  // is cleared, the unauthorized handler runs, and the promise rejects
  // with `unauthorized` set. Any other non-ok response rejects with an
  // Error whose `status` is the response status. On success the body is
  // read as a Blob and saved through a temporary <a download> click,
  // which is removed and whose object URL is revoked afterwards.
  async function download(path, filename) {
    var headers = {};
    var token = getToken();
    if (token) {
      headers['Authorization'] = 'Bearer ' + token;
    }

    var watchdog = startTimeout(DOWNLOAD_TIMEOUT_MS);

    var response;
    try {
      response = await global.fetch(path, {
        method: 'GET',
        headers: headers,
        signal: watchdog.signal,
      });
    } catch (networkError) {
      watchdog.clear();
      if (watchdog.timedOut()) {
        throw timeoutError();
      }
      var offline = new Error('The server could not be reached. Please try again.');
      offline.network = true;
      throw offline;
    }

    if (response.status === 401) {
      watchdog.clear();
      setToken(null);
      if (onUnauthorized) {
        onUnauthorized('unauthorized');
      }
      var signedOut = new Error('Signed out.');
      signedOut.unauthorized = true;
      throw signedOut;
    }

    if (!response.ok) {
      var payload = null;
      try {
        payload = await response.json();
      } catch (parseError) {
        if (watchdog.timedOut()) {
          watchdog.clear();
          throw timeoutError();
        }
        // A non-JSON body: the status below is what matters.
      }
      watchdog.clear();
      var apiError = new Error(errorMessage(payload, response.status));
      apiError.status = response.status;
      throw apiError;
    }

    var blob;
    try {
      blob = await response.blob();
    } catch (readError) {
      // A body read that fails ends the call whether or not the
      // limit fired, so the watchdog is cleared before the read
      // error reaches the caller.
      watchdog.clear();
      if (watchdog.timedOut()) {
        throw timeoutError();
      }
      throw readError;
    }
    watchdog.clear();
    var url = URL.createObjectURL(blob);
    var anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = String(filename);
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  }

  global.Api = {
    TOKEN_KEY: TOKEN_KEY,
    getToken: getToken,
    setToken: setToken,
    setUnauthorizedHandler: setUnauthorizedHandler,
    get: get,
    request: request,
    download: download,
  };
})(window);

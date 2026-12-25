// AIERP planner screen — the single HTTP layer.
//
// Every /api/* call in the app goes through Api.get / Api.request /
// Api.download, which send their calls one shared way: the signed-in
// user's bearer token is attached automatically, and after a 401 the
// sign-in is renewed through the renewal handler (Api.setRenewalHandler,
// installed by the shell beside the unauthorized handler, see
// auth.js/app.js) and the call goes out once more with the new token
// — the same method, headers and body; no call goes out more than
// twice, and concurrent 401s share the one in-flight renewal. A call
// whose token another call has already replaced finds the new one
// stored and renews nothing. Only without a handler, when the renewal
// gives false, or when the retry is refused too does a 401 mean
// "signed out" — the token is cleared and the sign-in flow restarts
// (the unauthorized handler). A renewal whose promise rejects rejects
// the call with that error: the token stays, the unauthorized handler
// does not run. A call with background: true (a timer's read) renews
// nothing after a 401: it rejects with `unauthorized` and does nothing
// else — no renewal, no sign-in, and the token stays.
// Before its first send, a call that is not a background call renews
// ahead when a renewal handler and a token clock
// (Api.setTokenClock, installed by the shell answering
// Auth.tokenLeftMs) are installed, a token is stored, and the clock
// answers a number below 30,000 milliseconds: it waits on the one
// shared in-flight renewal, and that is the call's one renewal. When
// the renewal gives true the call goes out with the new token, and a
// 401 on it ends as signed out. When the clock answered more than 0
// the call goes out with the stored token whatever the renewal gave:
// a 401 on it then ends as signed out after false, or rejects with
// the renewal's error after a rejection, the token staying and the
// unauthorized handler not running. When the clock answered 0 or
// less, nothing is sent: a renewal that gives false ends as signed
// out and one that rejects rejects the call with its error, the
// token staying. A call that renewed ahead still goes out once more
// with the new token when another call has already replaced the
// token it was refused with. A background call never renews ahead,
// and neither does a call while the clock answers null: those go out
// and a 401 on them is handled as above. Nothing renews on a timer.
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

  // The renewal handler: renews the sign-in and answers a promise —
  // true once a new token is stored, false when there is none to be
  // had. Installed by the shell (see app.js); without one a 401 means
  // "signed out" exactly as before the renewal existed.
  var onRenewal = null;

  function setRenewalHandler(handler) {
    onRenewal = typeof handler === 'function' ? handler : null;
  }

  // The token clock: answers the milliseconds the stored token has
  // left, or null when no lifetime is known. Installed by the shell
  // (see app.js); without one no call renews ahead of a send.
  var onTokenClock = null;
  var PRE_RENEWAL_THRESHOLD_MS = 30000;

  function setTokenClock(fn) {
    onTokenClock = typeof fn === 'function' ? fn : null;
  }

  // The one in-flight renewal: concurrent 401s share the call to the
  // renewal handler, and each waits on its answer before retrying —
  // a refusal that arrives after the renewal has settled finds the
  // new token stored and renews nothing.
  var refreshPromise = null;

  function beginRenewal() {
    if (refreshPromise === null) {
      refreshPromise = Promise.resolve()
        .then(function () {
          return onRenewal();
        })
        .then(
          function (result) {
            refreshPromise = null;
            return result;
          },
          function (error) {
            refreshPromise = null;
            throw error;
          }
        );
    }
    return refreshPromise;
  }

  // The "signed out" ending of a 401 that found nothing to renew
  // with: the token is cleared, the unauthorized handler runs, and
  // the caller rejects with the error carrying `unauthorized`.
  function signedOutError() {
    setToken(null);
    if (onUnauthorized) {
      onUnauthorized('unauthorized');
    }
    var signedOut = new Error('Signed out.');
    signedOut.unauthorized = true;
    return signedOut;
  }

  // The same ending without the sign-out: a background call's 401
  // rejects with `unauthorized` and nothing else — the token stays.
  function silentUnauthorizedError() {
    var signedOut = new Error('Signed out.');
    signedOut.unauthorized = true;
    return signedOut;
  }

  // One fetch under a time limit of its own: a network failure reads
  // "could not be reached", a fired limit reads "took too long". The
  // watchdog comes back with the response: it covers the body too, so
  // the caller clears it.
  async function timedFetch(path, method, headers, body, limitMs) {
    var watchdog = startTimeout(limitMs);
    try {
      var response = await global.fetch(path, {
        method: method,
        headers: headers,
        body: body,
        signal: watchdog.signal,
      });
      return { response: response, watchdog: watchdog };
    } catch (networkError) {
      watchdog.clear();
      if (watchdog.timedOut()) {
        throw timeoutError();
      }
      var offline = new Error('The server could not be reached. Please try again.');
      offline.network = true;
      throw offline;
    }
  }

  // The one way a call goes out, request and download alike: the
  // stored bearer token is attached, and after a 401 the sign-in is
  // renewed and the call goes out once more — the same method,
  // headers and body, the renewed token attached. A call goes out at
  // most twice. A background call (a timer's read) ends at its first
  // 401 with nothing but the `unauthorized` rejection: no renewal, no
  // sign-in, the token stays. Without a renewal handler every 401
  // ends that way too. When the stored token is no longer the refused
  // one, another call has renewed the sign-in already: the call uses
  // that token and renews nothing. A renewal that answers false ends
  // as a signed-out 401; a renewal whose promise rejects rejects the
  // call with that error — the token stays, the unauthorized handler
  // does not run. Each of the two sends has the whole limitMs. The
  // answer: the response and the watchdog of its send. Before its
  // first send a non-background call renews ahead when a renewal
  // handler and a token clock are installed, a token is stored, and
  // the clock answers a number below 30,000: the shared in-flight
  // renewal is awaited and is the call's one renewal. With more than
  // 0 left the call then goes out whatever the renewal gave, and a
  // 401 on it ends as signed out after false or rejects with the
  // renewal's error after a rejection; with 0 or less left and a
  // renewal that gives false the call ends as signed out, and after a
  // rejection it rejects with that error, in both cases sending
  // nothing. A background call, and a call while the clock answers
  // null, never renew ahead.
  async function sendWithRenewal(path, method, headers, body, background, limitMs) {
    var preRenewed = false;
    var preRenewalRejected = false;
    var preRenewalError = null;
    if (
      !background &&
      typeof onRenewal === 'function' &&
      typeof onTokenClock === 'function' &&
      getToken()
    ) {
      var leftMs = null;
      try {
        leftMs = onTokenClock();
      } catch (clockError) {
        leftMs = null;
      }
      if (typeof leftMs === 'number' && leftMs < PRE_RENEWAL_THRESHOLD_MS) {
        preRenewed = true;
        var renewedAhead;
        try {
          renewedAhead = await beginRenewal();
        } catch (renewalError) {
          preRenewalRejected = true;
          preRenewalError = renewalError;
          renewedAhead = null;
        }
        if (leftMs <= 0) {
          if (preRenewalRejected) {
            throw preRenewalError;
          }
          if (renewedAhead !== true) {
            throw signedOutError();
          }
        }
      }
    }
    var attempt = 0;
    for (;;) {
      attempt += 1;
      var sentHeaders = {};
      for (var key in headers) {
        if (Object.prototype.hasOwnProperty.call(headers, key)) {
          sentHeaders[key] = headers[key];
        }
      }
      var token = getToken();
      if (token) {
        sentHeaders['Authorization'] = 'Bearer ' + token;
      }
      var sent = await timedFetch(path, method, sentHeaders, body, limitMs);
      if (sent.response.status !== 401) {
        return sent;
      }
      sent.watchdog.clear();
      if (background) {
        throw silentUnauthorizedError();
      }
      if (attempt > 1 || typeof onRenewal !== 'function') {
        throw signedOutError();
      }
      var stored = getToken();
      if (stored && stored !== token) {
        continue; // another call renewed the sign-in: use that token
      }
      if (preRenewed) {
        // The call had its one renewal before it went out.
        if (preRenewalRejected) {
          throw preRenewalError;
        }
        throw signedOutError();
      }
      var renewed;
      try {
        renewed = await beginRenewal();
      } catch (renewalError) {
        throw renewalError; // the token stays, the handler does not run
      }
      if (renewed !== true) {
        throw signedOutError();
      }
    }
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
    // background: true marks a timer's read: after a 401 it rejects
    // with `unauthorized` and renews nothing.
    var headers = {};
    var source = options.headers || {};
    for (var key in source) {
      if (Object.prototype.hasOwnProperty.call(source, key)) {
        headers[key] = source[key];
      }
    }
    var sent = await sendWithRenewal(
      path,
      options.method || 'GET',
      headers,
      options.body,
      options.background === true,
      REQUEST_TIMEOUT_MS
    );
    var response = sent.response;
    var watchdog = sent.watchdog;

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

  function get(path, options) {
    return request(path, options);
  }

  // Download a file the API serves (e.g. a CSV export): the same bearer
  // token as request, sent the same shared way: after a 401 the
  // sign-in is renewed and the call goes out once more with the new
  // token, and only then — or without a renewal, or when the retry is
  // refused too — does a 401 mean the same "signed out": the token is
  // cleared, the unauthorized handler runs, and the promise rejects
  // with `unauthorized` set. Any other non-ok response rejects with an
  // Error whose `status` is the response status. On success the body is
  // read as a Blob and saved through a temporary <a download> click,
  // which is removed and whose object URL is revoked afterwards.
  async function download(path, filename) {
    var sent = await sendWithRenewal(path, 'GET', {}, undefined, false, DOWNLOAD_TIMEOUT_MS);
    var response = sent.response;
    var watchdog = sent.watchdog;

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
    setRenewalHandler: setRenewalHandler,
    setTokenClock: setTokenClock,
    get: get,
    request: request,
    download: download,
  };
})(window);

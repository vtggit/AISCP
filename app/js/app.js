// AIERP planner screen — the application shell.
//
// Wires the shell together: hash-based navigation (#/overview, #/queue,
// #/demand, #/scenario, #/log, #/settings) that switches views without a
// page load and survives a reload,
// the sign-in form, and sign-out. The shell installs Auth.renewSession
// as Api's renewal handler and Auth.tokenLeftMs as its token clock,
// beside the unauthorized handler, so a non-background call whose
// stored token has under 30,000 milliseconds left renews ahead of its
// first send. The view shown by the URL hash is the
// single source of truth, so a reload keeps the current view.
(function (global) {
  'use strict';

  var VIEWS = {
    overview: {
      title: 'Overview',
      subtitle: 'What matters across the replenishment lists, at a glance.',
    },
    exceptions: {
      title: 'Exceptions',
      subtitle: 'What needs attention today, across every planning signal',
    },
    queue: {
      title: 'Work queue',
      subtitle: 'Triage the rows that still need a decision, one at a time.',
    },
    demand: {
      title: 'Demand',
      subtitle: "Each item-site's forecast, the method behind it and how well it backtests.",
    },
    scenario: {
      title: 'Scenario',
      subtitle: 'Re-run the reorder plan under the levers and see the impact before anything is stored.',
    },
    aggregate: {
      title: 'Aggregate planning',
      subtitle: 'Projected demand, supply and on-hand for every site, rolled forward month by month.',
    },
    sop: {
      title: 'S&OP review',
      subtitle: "One month's demand, supply and money on one page, and who agreed it",
    },
    across: {
      title: 'Across ERPs',
      subtitle: 'The same item in each ERP, side by side, and where one is short while the other holds too much.',
    },
    orders: {
      title: 'Order plan',
      subtitle: "What to order, from whom and by when, fitted to each supplier's terms",
    },
    releases: {
      title: 'Releases',
      subtitle: 'Purchase orders released to the ERP, and where each one stands',
    },
    suppliers: {
      title: 'Suppliers',
      subtitle: 'How reliably each supplier delivers by the promised date',
    },
    expedite: {
      title: 'Expedite',
      subtitle: 'Open purchase lines that are late or will arrive after the item runs out',
    },
    writeback: {
      title: 'Push to ERP',
      subtitle: 'Accepted reorder points the ERP does not have yet, and every write so far',
    },
    buffers: {
      title: 'Buffers',
      subtitle: 'Demand-driven buffers: where each one stands and what to order',
    },
    log: {
      title: 'Decision log',
      subtitle: 'Every decision taken, with its reason and its outcome.',
    },
    settings: {
      title: 'Settings',
      subtitle: 'System and personal settings, and where each value comes from.',
    },
    guidance: {
      title: 'Guidance',
      subtitle:
        'What AISCP is built to do, and the decisions that steer it. Every item has a key you can trace.',
    },
  };
  var DEFAULT_VIEW = 'overview';

  function viewFromHashString(hash) {
    // The hash may carry a query string (e.g. #/queue?kind=excess&item=...):
    // the view is the part before the "?".
    var base = (hash || '').split('?')[0];
    var match = /^#\/([a-z0-9]+)$/.exec(base);
    if (match && Object.prototype.hasOwnProperty.call(VIEWS, match[1])) {
      return match[1];
    }
    return null;
  }

  function viewFromHash() {
    return viewFromHashString(global.location.hash);
  }

  function currentViewHash() {
    return '#/' + (viewFromHash() || DEFAULT_VIEW);
  }

  // A fast second tap of one double tap on a phone fires the control
  // the first tap just brought up — the Confirm that replaced the
  // button pressed — so one tap sends what the tap was only asking
  // about. Browsers count a mouse repeat in event.detail, but a
  // phone reports 1 for every tap and an older one does not say what
  // pressed, so the second tap is recognised by time and place
  // instead: a non-mouse click within FOLLOW_WINDOW_MS of the last
  // counted click and no more than FOLLOW_DISTANCE_PX from it,
  // across and down. This capture-phase listener on document, ahead
  // of every screen's, drops a following click — a repeat the browser
  // already counted (detail above 1) or such a close non-mouse click
  // — unless it hit the very button or link that click pressed, or no
  // control at all. Keyboard and script clicks (no detail) pass, and
  // are not remembered.
  var FOLLOW_WINDOW_MS = 500;
  var FOLLOW_DISTANCE_PX = 40;

  // The last click that did not follow another: the button or link it
  // pressed (null: none), when it pressed (its timeStamp) and where
  // (its client coordinates). A following click renews when, so a run
  // of quick taps stays one run; the place and the control keep
  // pointing at the click the run followed.
  var lastOwnClick = null;

  // The button or link the click pressed: the nearest button or a in
  // the click's target's ancestry, or null. A button drawn anew is
  // another element, as is one that stands where only text stood, so
  // the rule compares elements, never their looks.
  function pressedControlOf(event) {
    return event.target && typeof event.target.closest === 'function'
      ? event.target.closest('button, a')
      : null;
  }

  // The rule, run for every click before any screen hears it: the
  // following click is dropped unless it hit no control, or the
  // very button or link the remembered click pressed.
  function onFollowingClick(event) {
    var detail = event.detail;
    if (!detail) {
      return; // a keyboard or script click: it passes and is not remembered
    }
    var pressed = pressedControlOf(event);
    var follows = false;
    if (lastOwnClick !== null) {
      var elapsed = event.timeStamp - lastOwnClick.when;
      follows =
        detail > 1 ||
        (event.pointerType !== 'mouse' &&
          elapsed >= 0 &&
          elapsed < FOLLOW_WINDOW_MS &&
          Math.abs(event.clientX - lastOwnClick.x) < FOLLOW_DISTANCE_PX &&
          Math.abs(event.clientY - lastOwnClick.y) < FOLLOW_DISTANCE_PX);
    }
    if (!follows) {
      lastOwnClick = {
        el: pressed,
        when: event.timeStamp,
        x: event.clientX,
        y: event.clientY,
      };
      return;
    }
    lastOwnClick.when = event.timeStamp; // the run goes on from this click
    if (pressed === null || pressed === lastOwnClick.el) {
      return; // it hit no control, or the very one remembered
    }
    event.preventDefault();
    event.stopPropagation();
  }

  // The nav scrolls inside the sidebar: keep the active button in view.
  // Only the nav moves: the shell keeps its scroll position.
  function revealCurrentButton() {
    var app = document.getElementById('app');
    if (!app || app.hidden) {
      return;
    }
    var current = document.querySelector('.nav-btn[aria-current="page"]');
    if (!current) {
      return;
    }
    var nav = document.querySelector('.nav');
    if (!nav || nav.scrollHeight <= nav.clientHeight) {
      return;
    }
    var navRect = nav.getBoundingClientRect();
    var buttonRect = current.getBoundingClientRect();
    if (buttonRect.top < navRect.top) {
      nav.scrollTop += buttonRect.top - navRect.top;
    } else if (buttonRect.bottom > navRect.bottom) {
      nav.scrollTop += buttonRect.bottom - navRect.bottom;
    }
  }

  // The view the shell is showing, or null before the first one: a
  // new screen starts at the top of .main, while a first load and an
  // address that only changes the shown screen's query leave the
  // shell where it is.
  var shownView = null;

  function scrollShellToMain() {
    var app = document.getElementById('app');
    var main = document.querySelector('.main');
    if (!app || !main) {
      return;
    }
    app.scrollTop =
      main.getBoundingClientRect().top + app.scrollTop - app.getBoundingClientRect().top;
  }

  function setView(view) {
    var meta = VIEWS[view] || VIEWS[DEFAULT_VIEW];
    var changed = shownView !== null && shownView !== view;
    shownView = view;

    var sections = document.querySelectorAll('.view');
    for (var i = 0; i < sections.length; i++) {
      sections[i].classList.toggle(
        'is-active',
        sections[i].getAttribute('data-view') === view
      );
    }

    var buttons = document.querySelectorAll('.nav-btn');
    for (var j = 0; j < buttons.length; j++) {
      if (buttons[j].getAttribute('data-view') === view) {
        buttons[j].setAttribute('aria-current', 'page');
      } else {
        buttons[j].removeAttribute('aria-current');
      }
    }

    revealCurrentButton();

    document.getElementById('page-title').textContent = meta.title;
    document.getElementById('page-subtitle').textContent = meta.subtitle;

    if (view === 'overview' && global.Overview) {
      global.Overview.activate();
    }

    if (view === 'queue' && global.Queue) {
      global.Queue.activate();
    }

    if (view === 'demand' && global.Demand) {
      global.Demand.activate();
    }

    if (view === 'scenario' && global.Scenario) {
      global.Scenario.activate();
    }

    if (view === 'aggregate' && global.Aggregate) {
      global.Aggregate.activate();
    }

    if (view === 'sop' && global.Sop) {
      global.Sop.activate();
    }

    if (view === 'across' && global.Across) {
      global.Across.activate();
    }

    if (view === 'orders' && global.Orders) {
      global.Orders.activate();
    }

    if (view === 'releases' && global.Releases) {
      global.Releases.activate();
    }

    if (view === 'suppliers' && global.Suppliers) {
      global.Suppliers.activate();
    }

    if (view === 'expedite' && global.Expedite) {
      global.Expedite.activate();
    }

    if (view === 'writeback' && global.Writeback) {
      global.Writeback.activate();
    }

    if (view === 'buffers' && global.Buffers) {
      global.Buffers.activate();
    }

    if (view === 'exceptions' && global.Exceptions) {
      global.Exceptions.activate();
    }

    if (view === 'log' && global.Log) {
      global.Log.activate();
    }

    if (view === 'settings' && global.Settings) {
      global.Settings.activate();
    }

    if (view === 'guidance' && global.Guidance) {
      global.Guidance.activate();
    }

    if (changed) {
      scrollShellToMain();
    }
  }

  function init() {
    // The following-click rule, before any screen's listener: it must
    // see every click first, or the screens would hear the second tap.
    document.addEventListener('click', onFollowingClick, true);

    // The skip link moves the focus to the screen's title, the first
    // thing of the main column. Its hash is the main column's id, not
    // a route, so the default action is stopped: the address the shell
    // routes on stays as it was. The column itself must not take the
    // focus: every click on plain text would then focus it, and the
    // page keys would scroll nothing.
    var skipLink = document.getElementById('skip-link');
    if (skipLink) {
      skipLink.addEventListener('click', function (event) {
        event.preventDefault();
        document.getElementById('page-title').focus();
      });
    }

    var navButtons = document.querySelectorAll('.nav-btn');
    for (var i = 0; i < navButtons.length; i++) {
      (function (button) {
        button.addEventListener('click', function () {
          var view = button.getAttribute('data-view');
          if (viewFromHash() === view) {
            return;
          }
          global.location.hash = '#/' + view;
        });
      })(navButtons[i]);
    }

    global.window.addEventListener('hashchange', function () {
      setView(viewFromHash() || DEFAULT_VIEW);
    });

    // Sign-in shows #app after the first setView ran while it was hidden.
    var appEl = document.getElementById('app');
    var appObserver = new MutationObserver(function () {
      revealCurrentButton();
    });
    appObserver.observe(appEl, { attributes: true, attributeFilter: ['hidden'] });

    document.getElementById('signout-button').addEventListener('click', function () {
      global.Shared.forgetPlaces();
      if (global.Overview) {
        global.Overview.reset();
      }
      if (global.Queue) {
        global.Queue.reset();
      }
      if (global.Demand) {
        global.Demand.reset();
      }
      if (global.Scenario) {
        global.Scenario.reset();
      }
      if (global.Aggregate) {
        global.Aggregate.reset();
      }
      if (global.Sop) {
        global.Sop.reset();
      }
      if (global.Across) {
        global.Across.reset();
      }
      if (global.Releases) {
        global.Releases.reset();
      }
      if (global.Suppliers) {
        global.Suppliers.reset();
      }
      if (global.Expedite) {
        global.Expedite.reset();
      }
      if (global.Writeback) {
        global.Writeback.reset();
      }
      if (global.Orders) {
        global.Orders.reset();
      }
      if (global.Buffers) {
        global.Buffers.reset();
      }
      if (global.Exceptions) {
        global.Exceptions.reset();
      }
      if (global.Log) {
        global.Log.reset();
      }
      if (global.Settings) {
        global.Settings.reset();
      }
      if (global.Guidance) {
        global.Guidance.reset();
      }
      global.Auth.signOut();
    });

    document.getElementById('signin-form').addEventListener('submit', function (event) {
      event.preventDefault();
      var input = document.getElementById('token-input');
      global.Auth.signIn(input ? input.value.trim() : '');
    });

    document.getElementById('retry-button').addEventListener('click', function () {
      global.Auth.retrySignIn();
    });

    // A 401 on an API call first renews the sign-in — the refresh
    // token the code exchange gave — and the call goes out once more
    // with the new token; only without a refresh, with a refusal, or
    // when the retry is refused too does it mean signed out: back to
    // the sign-in flow.
    global.Api.setRenewalHandler(function () {
      return global.Auth.renewSession();
    });
    // The token clock Api checks before a first send: how long the
    // stored token has left, or null when no lifetime is known.
    global.Api.setTokenClock(function () {
      return global.Auth.tokenLeftMs();
    });
    global.Api.setUnauthorizedHandler(function (reason) {
      global.Auth.startSignIn(reason);
    });

    // On a load without a hash, put the return address the sign-in
    // stored back into the URL before the first screen loads — the
    // default screen's when there is none — so a way back does not
    // open the Overview first. A token hash, #access_token=..., is
    // left alone for Auth to consume. A load that is the way back
    // from the provider (a `code` in the address) is the exception:
    // Auth restores the return address only after the state matches
    // and the code exchange succeeds, so the first screen waits for
    // Auth.bootstrap() instead of opening the Overview first.
    var initialHash = global.location.hash || '';
    var deferView = false;
    try {
      deferView =
        !initialHash && new URLSearchParams(global.location.search || '').has('code');
    } catch (error) {
      deferView = false;
    }
    if (!initialHash && !deferView) {
      var restored = null;
      if (global.Auth && typeof global.Auth.takeReturnAddress === 'function') {
        try {
          restored = global.Auth.takeReturnAddress();
        } catch (error) {
          restored = null;
        }
      }
      initialHash = restored || currentViewHash();
      global.history.replaceState(null, '', initialHash);
    }

    // Show the view named by the hash before the sign-in state resolves,
    // so the shell is already correct the moment it becomes visible.
    if (deferView) {
      var showDeferredView = function () {
        if (!global.location.hash) {
          global.history.replaceState(null, '', currentViewHash());
        }
        setView(viewFromHash() || DEFAULT_VIEW);
      };
      Promise.resolve(global.Auth.bootstrap()).then(showDeferredView, showDeferredView);
    } else {
      var initialView = viewFromHash() || DEFAULT_VIEW;
      setView(initialView);

      global.Auth.bootstrap();

      // Auth.bootstrap() runs synchronously up to its first await and
      // rewrites any non-route hash (a token fragment or anything else) to
      // #/overview. When it does that to a hash we have already resolved to
      // a view, the URL drifts from the view the shell is showing and the
      // next nav click can go nowhere: put the hash back so the URL and
      // the view stay one source of truth.
      // Put the whole address back, query and all, for every screen.
      if (viewFromHashString(initialHash) && global.location.hash !== initialHash) {
        global.history.replaceState(null, '', initialHash);
      }
    }
  }

  global.App = {
    init: init,
    setView: setView,
    currentViewHash: currentViewHash,
    VIEWS: VIEWS,
    DEFAULT_VIEW: DEFAULT_VIEW,
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(window);

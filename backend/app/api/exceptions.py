"""Exceptions: the planner's triage list of what needs attention.

``GET /api/exceptions`` (any signed-in user; the router is mounted
behind the app's authentication gate) gathers one row per exception
from seventeen sources, each read once per call (the releases
source reads its ``plan_releases`` rows and the newest open-purchase
snapshot, once each, the transfers source its newest
``transfer_releases`` rows and its in-flight rows, once each, and
the sop source its newest ``sop_signoffs`` row and the newest
row of the current review month, once each):

* the DDMRP buffers — the rows of the plan the DDMRP plan route
  builds, through the very same shared code
  (``app.ddmrp.zone_rows.ddmrp_plan_as_of``), not a copy:
  ``on_hand_status`` "stocked_out" is
  kind "buffer_stocked_out" (severity high) and "critical" is kind
  "buffer_critical" (severity medium); the ref is the item/site and
  the detail reads "on hand <n> (<pct>% of top of red)" (the
percentage part only when the plan reports one);
* the stockout risk — the rows of
  ``app.recommend.stockout.stockout_ranked``: category "likely" is
  kind "stockout_likely" (high) and "at_risk" is kind
  "stockout_at_risk" (medium); the ref is the item/site and the
  detail reads "projected stockout <date>, <p> % chance" with
  ``p_stockout`` as a whole percent (the chance part only when the
  source reports one), followed when an order for the item-site
  still waits for approval in the ERP by "; order <order_nbr>
  waits for approval in the ERP", naming the oldest of them —
  from the one read, per call, of
  ``app.recommend.waiting_orders.waiting_orders`` (best effort: a
  read that raises leaves the detail as above and is not listed
  in ``sources_failed``);
* the expedite lines — the lines of
  ``app.recommend.expedite.expedite_list``: a line whose ``reasons``
  include "after_stockout" is kind "expedite_after_stockout" (high),
  otherwise a line with "late" is kind "expedite_late" (medium); the
  ref is "<order_nbr>/<line_nbr>" and the detail reads "<open_units>
  units, <days_late> days late" (the days part only when set);
* the releases — the ``plan_releases`` rows, read once
  alongside the newest open-purchase snapshot (a failure of either
  read fails the source, listed "releases" like today): the rows
  with outcome "error" or "aborted" whose ``updated_at`` is within
  the last 14 days are kind "release_failed" (high), the ref is the
  row id, the detail reads "release to <vendor_code or
  supplier_code> failed" (never the stored error text); the
  in-flight rows — the very rule
  ``app.aggregate.projection._in_flight_supply_lines`` applies:
  outcome "created" or "exists", a non-null ``order_nbr`` and a
  ``(source_system, order_nbr)`` tuple not among the newest
  open-purchase snapshot's feed order numbers
  (``projection._feed_order_numbers``) — whose
  ``erp_status`` is null, "On Hold" or "Pending Approval" and whose
  ``updated_at`` is at least the
  ``exceptions.release_approval_days`` system setting (default 3)
  days before the current UTC time are kind
  "release_awaiting_approval" (medium), the ref is the row id, the
  detail reads "<order_nbr> to <vendor_code, else supplier_code,
  else "an unknown supplier"> awaiting approval in the ERP for
  <n> days" ("1 day" at exactly one whole day; n the whole days
  since ``updated_at``), followed when the order holds an item
  of the stockout ranking at its site by "; holds <item_code> at
  <site_code> (projected stockout <date>)" — "(no projected
  stockout date)" when the ranking carries no date, and " and
  <n> more at risk" when it holds more such items, the earliest
  projected stockout date named first; the setting is read once
  per call — a
  missing or out-of-range stored value falls back to the registry
  default;
* the transfers — the ``transfer_releases`` rows, read once per
  call: the newest rows, through
  ``TransferReleasePostgresRepository.list_newest(limit=200)`` —
  the rows with outcome "error" or "aborted" whose ``updated_at``
  is within the last 14 days are kind "transfer_failed" (high),
  the ref is the row id, the detail reads "transfer
  <from_site_code> → <to_site_code> failed" (never the stored
  error text) — and the in-flight rows, through
  ``TransferReleasePostgresRepository.list_in_flight()`` — the
  rows whose ``erp_status`` is null or none of "Released",
  "Completed", "Canceled" or "Missing" and whose ``updated_at`` is at least
  the ``exceptions.release_approval_days`` system setting (default
  3) days before the current UTC time (inclusive of the exact
  cutoff) are kind "transfer_awaiting_release" (medium), the ref
  is the row id, the detail reads "transfer <reference_nbr>
  <from_site_code> → <to_site_code> awaiting release in the ERP
  for <n> days" ("1 day" at exactly one whole day; n the whole
  days since ``updated_at``), followed when the row holds an item
  of the stockout ranking at its ``to_site_code`` by "; holds
  <item_code> at <to_site_code> (projected stockout <date>)"
  — "(no projected stockout date)" when the ranking carries no
  date, and " and <n> more at risk" when it holds more such
  items, the earliest projected stockout date named first —
  ``detected_on`` the row's date (a
  failure of either read fails the source, listed "transfers";
  the setting is read once per call, a missing or out-of-range
  stored value falling back to the registry default, as for the
  release-awaiting-approval rows);
* the failed ERP pushes — the ``parameter_writebacks`` rows with
  outcome "failed" whose ``written_at`` is within the last 14 days:
  kind "erp_push_failed" (high), the ref is the row id, ``item_code``
  and ``site_code`` are the stored row's, and the detail reads "push
  to <source_system> failed", with "(reorder point <n>, max <n>)"
  when the requested values are stored and ": <phrase>" when the
  stored error maps to a fixed phrase (never the stored error);
* the forecast bias — the item-sites of
  ``app.forecast.accuracy.realised_accuracy``, read with its
  default as-of, with ``bucket_index=1`` (the forecast one period
  ahead) and ``latest_periods`` the
  ``exceptions.forecast_bias_periods`` system setting (default 6) —
  each item-site's latest forecast periods, each forecast one period
  ahead: an item-site whose ``compared_buckets`` — its number of
  distinct measured periods, at most the setting's value — is at
  least the ``exceptions.forecast_bias_min_periods`` system setting
  (default 3) and whose ``effective_bias`` is a finite number of
  absolute value at least the
  ``exceptions.forecast_bias_threshold`` system setting (default
  0.5) is kind "forecast_bias" (medium); the three
  settings are read once per call — a missing or out-of-range stored
  value falls back to the registry default, and a settings read
  failure fails the source like any other forecast failure — the ref
  is the item/site and the detail reads "forecast <over|under>
  actual by <p>% across <n> periods" (a positive bias is
  "over", <p> the absolute bias as a whole percent, <n> the
  item-site's compared buckets); the accuracy's as-of is the
  row's ``detected_on``, never the response's ``as_of``.
* the S&OP sign-off — the ``sop_signoffs`` rows, read once per
  call: the newest row of any month, through
  ``SopSignoffsPostgresRepository.list_newest(limit=1)``, and the
  newest row of the current month — the "YYYY-MM" of the current
  server date, the review month ``GET /api/sop/review`` uses —
  through ``SopSignoffsPostgresRepository.latest_for_month``.  One
  row, kind "sop_signoff_due" (medium), the key
  "sop_signoff_due:<month>", ``item_code`` and ``site_code`` null,
  title "S&OP sign-off due", the detail "<month> has not been
  signed off. The last sign-off was for <the newest row's month>
  on <the date of its created_at>.", view "#/sop" and
  ``detected_on`` the date in the current month whose day is the
  first whole day at or above the ``exceptions.sop_signoff_day``
  system setting (default 10), is
  yielded only when all of these hold: at least one sign-off of any
  month exists, the current month has none, and the current server
  date's day of the month is at least the setting.  The setting is
  read once per call from the stored system settings — a missing or
  out-of-range stored value falls back to the registry default, as
  the other settings do (a failure of either read fails the source,
  listed "sop").
* the code clashes — the ``erp_code_clashes`` rows, read once per
  call, through
  ``ErpCodeClashPostgresRepository.list_open(limit=200)``: the rows
  whose ``resolved_at`` is still null, the most recently seen
  first, then by ``id``, in one SQL statement (a failure of the
  read fails the source, listed "clashes").  One row per open
  clash, kind "erp_code_clash" (high), the key
  "erp_code_clash:<refused_source>:<item_code>/<site_code>", the
  clash's ``item_code`` and ``site_code``, title "Same codes in two
  ERPs", the detail "<item_code> at <site_code> is held by
  <held_by>, so <refused_source> rows for it are not loaded.", view
  "#/settings" and ``detected_on`` the date of ``first_seen_at``.
* the currencies — the ``erp_source_currencies`` rows, read once per
  call, through ``ErpSourceCurrencyPostgresRepository.list_all()``
  (a failure of the read fails the source, listed "currencies"): one
  row per stored code that differs from the
  ``erp.reporting_currency`` system setting (default USD), ignoring
  case — kind "erp_currency_mismatch" (high), the key
  "erp_currency_mismatch:<source_system>:<currency_code>",
  ``item_code`` and ``site_code`` null, title "ERP reports in
  another currency", the detail "<source_system> reports in
  <currency_code>, but values are added up as <setting>. AIERP does
  not convert currencies.", view "#/settings" and ``detected_on``
  the date of ``seen_at``.  The setting is read from the stored
  system settings — a missing stored value falls back to the
  registry default, as the other settings do.
* the cross-ERP opportunities — the stored item mappings, read once
  per call, through
  ``ErpCodeMappingPostgresRepository.list(kind="item")``: only when
  at least one is stored, the rows of
  ``app.recommend.cross_erp.cross_erp_items`` (called once per
  call) — one row per answer row whose ``opportunity`` is true,
  kind "cross_erp_opportunity" (medium), the key
  "cross_erp_opportunity:<source_code>:<target_code>", the short
  side's ``item_code``, ``site_code`` null, title "Short in one
  ERP, excess in the other", the detail "<short source> is short of
  <short code>, while <excess source> holds excess of <excess
  code>. AIERP does not move stock between ERPs." (each source the
  side's ``source_system`` — "Acumatica" for ``acumatica`` and
  "Odoo" for ``odoo``, compared ignoring case, any other non-empty
  string as stored, or "an ERP" when it is null or empty — with the
  "Up to <N> units could move." sentence before the last one when
  the comparison row's ``suggested_move_units`` is an integer above
  0, N with thousands separators), view "#/across" and
  ``detected_on`` the answer's ``as_of`` (with no
  mapping stored nothing is called and no row is added, and a
  failure of the mapping read or of the comparison fails the
  source, listed "across").
* the high-risk suppliers — the entries of
  ``app.recommend.supplier_risk.supplier_risk`` (called once per
  call): one row per entry whose ``risk`` is "high", kind
  "supplier_risk_high" (medium), the key
  "supplier_risk_high:<supplier_code>", ``item_code`` and
  ``site_code`` null, title "High-risk supplier", the detail
  "<name> is the only supplier of <N> item(s) and <reasons>." (the
  name the entry's ``supplier_name``, else its ``supplier_code``,
  N the entry's ``sole_source_items``, written "item" when it is
  1, and the reasons "delivers late" when the entry is ``late``
  and "has variable lead times" when it is ``variable``, joined by
  " and " when both), view "#/suppliers" and ``detected_on`` the
  answer's ``as_of`` (a failure of the rating fails the source,
  listed "supplier_risk").
* the second sources — the entries of
  ``app.recommend.second_source.second_sources`` (called once per
  call): one row per entry whose ``supplier_risk`` is "high",
  whose ``candidates`` hold no candidate with a ``basis`` of
  "terms" and whose ``bridge_short_units`` is a number above 0,
  kind "sole_source_short" (severity "high" when the entry has no
  candidates at all and "medium" otherwise), the key
  "sole_source_short:<item_code>", the entry's ``item_code`` and
  ``site_code`` null, title "Sole source, short of stock", the
  detail "<item_code> comes only from <name>, rated high risk,
  and no other supplier has terms for it. Holding <bridge_units>
  units would cover <bridge_days> days; on hand is short by
  <bridge_short_units>." (the name the entry's ``supplier_name``,
  else its ``supplier_code``) plus " Suppliers of similar items to
  approach: <N>." when the entry has N candidates, or " No supplier
  of similar items found." when it has none, view "#/suppliers"
  and ``detected_on`` the answer's ``as_of`` (a failure of the
  candidates read fails the source, listed "second_sources").
* the order minimums — the supplier groups of
  ``app.api.supply_plan.build_supply_plan(7)`` (the 7-day horizon
  ``GET /api/supply-plan`` and the Order plan screen default to,
  built once per call only when the stored supplier order
  minimums — read once per call, through a
  ``SupplierOrderMinimumPostgresRepository`` — hold at least one
  row): one row per group that carries a ``minimum`` and a
  ``shortfall`` above 0 and holds a line whose ``due_in_days`` is
  at most the ``exceptions.order_minimum_due_days`` system setting
  (default 2, applied with ``setting_value`` on the stored system
  settings the list already reads once per call, so a missing or
  out-of-range stored value, or a failed settings read, reads 2),
  kind "order_below_minimum" (severity "high" when one of the
  group's lines has a ``due_in_days`` of 0, else "medium"), the key
  "order_below_minimum:<source_system>:<supplier_code>",
  ``item_code`` and ``site_code`` null, title "Order below supplier
  minimum", the detail "The order to <name> comes to
  <total_value>, <shortfall> below its minimum of <minimum>;
  <item_code> at <site_code> must be ordered by <order_by>." (the
  name the group's ``name``, else its ``supplier_code``; the line
  named the group's first — its lines are ordered by
  ``due_in_days``, then item, then site — the amounts dollars and
  cents with thousands separators, ``order_by`` read
  ``YYYY-MM-DD``), view "#/orders" and ``detected_on`` the plan's
  ``as_of`` (the plan's ``as_of`` is the rows' ``detected_on``
  only, never the response's ``as_of``; a group without a
  supplier has no minimum, so it never qualifies, and a failure of
  the minimums read or of the plan build fails the source, listed
  "order_minimums").
* the standing grants — the grants in force, once per call for
  each of ``order_plan_release`` and ``transfer_release``, through
  a ``ErpStandingGrantPostgresRepository``, and each process's
  latest standing-grant run, once per call, through a
  ``StandingGrantRunPostgresRepository`` (a failure of either read
  fails the source, listed "standing_grants"): with the
  ``erp.standing_grants_enabled`` switch from the stored system
  settings the list already reads once per call stored false it
  raises nothing (a missing value, or one that is not a boolean,
  counts as on); a latest run under the grant in force that
  failed, that skipped, or that released with a ``left_out`` that
  is not empty is one row, and a grant whose time — the later of
  the grant's ``created_at`` and the latest run's ``started_at``
  under the grant, or ``created_at`` alone while the process has
  no run under the grant — is more than
  ``STANDING_GRANT_IDLE_HOURS`` (26 — one daily sync plus two
  hours) hours before the current UTC time (the current time is
  read once per call, through the module's ``_utcnow()``) is one
  idle row, whatever the latest run's outcome: kind
  "standing_grant_run" (severity "high" for a failed run, for a
  released run whose ``left_out`` holds a ``release_error`` entry
  and for the idle row, else "medium"), the key
  "standing_grant_run:<run id>" (the idle row's key
  "standing_grant_run:idle:<grant id>:<
  the latest run id under the grant, or 0>"), ``item_code`` and
  ``site_code`` null, title "Standing grant run needs
  attention", the detail "The standing grant for <the order plan,
  for transfers> failed at <time>: <reason>." for a failed run,
  "...sent nothing at <time>: <reason>." for a skipped one,
  "...sent <documents> document(s) at <time>" for a released one,
  " and held <h> back over its limits" added while <h>, the number
  of its ``left_out`` entries that are not ``release_error``, is
  more than zero, "; <f> failed to release" added while <f>, the
  number of them that are, is more than zero, then the period, and
  "...has not run since <time>." for the idle row (<time> the
  run's ``started_at`` or the grant's time, in UTC as
  ``YYYY-MM-DD HH:MM UTC``), view "#/releases" and
  ``detected_on`` the run's UTC date (the idle row's the grant's
  time plus 26 hours) — neither ever the response's ``as_of``.
* the demand basis switch — the one call of
  ``app.forecast.accuracy.basis_accuracy`` per call, with
  ``bucket_index=1`` (the demand basis one period ahead, the
  horizon the reorder points compare): one row, kind
  "demand_basis_switch" (medium), the key
  "demand_basis_switch:<the proposed basis>", ``item_code`` and
  ``site_code`` null, title "Demand basis to review", the detail
  "One period ahead over <N> periods, the <proposed basis> was
  <Z> points nearer what sold than the <basis in use>, which
  reorder points use. An admin may switch the demand basis to the
  <proposed basis> in Settings." (N the measure's compared
  buckets, with thousands separators, Z the absolute
  ``value_added`` times 100, to one decimal), view "#/settings"
  and ``detected_on`` the measure's ``as_of`` — never the
  response's ``as_of`` — yielded only when the measure's
  ``compared_buckets`` is at least the
  ``exceptions.basis_switch_min_periods`` system setting (default
  60) and the demand basis not in use was nearer what sold, one
  period ahead, by at least the
  ``exceptions.basis_switch_margin`` system setting (default 5)
  points: the in-use basis ``history`` with ``value_added`` times
  100 at least the margin proposes ``forecast``, the in-use basis
  ``forecast`` with minus ``value_added`` times 100 at least the
  margin proposes ``history``, a null ``value_added`` proposes
  neither.  The effective ``replenishment.demand_basis`` and the
  two settings come from the stored system settings the list
  already reads once per call (the two settings through
  ``setting_value`` — a missing or out-of-range stored value
  falls back to the registry default, as the other settings do —
  the basis the way the reorder point reads it, never through
  ``setting_value`` and never stored by the route; while the
  settings read itself failed the source runs off the registry
  defaults, never failing on that account).
* the month over budget — the stored budgets read once per call,
  and the spend of the six months the Aggregate screen shows (the
  horizon ``GET /api/aggregate/spend`` defaults to, the buckets
  ``projection._bucket_months`` gives from the current server date)
  projected once, through
  ``app.aggregate.spend.spend_against_budget``, only when one of
  those months carries a stored budget (without one the list costs
  no more than today): one row per month of the spend answer whose
  ``over_budget`` is true and whose overrun — the total spend minus
  the budget — counts at least one cent (an overrun that rounds to
  no cent raises no row), kind "month_over_budget" (medium), the
  key "month_over_budget:<YYYY-MM>", ``item_code`` and
  ``site_code`` null, title "Month over budget", the detail
  "Projected purchases for <month> come to <total>, <over> over the
  budget of <budget>." (the amounts dollars and cents with
  thousands separators) going on with "<planned> of that is planned
  orders, which can still be deferred." while the committed spend,
  counted in cents, is within the budget and "The orders already
  placed come to
  <committed>, so deferring planned ones is not enough." while it is
  not, view "#/aggregate" and ``detected_on`` the current server
  date (the rows' detected_on only, never the response's
  ``as_of``; a month whose fields are not what the spend answer
  reports contributes nothing — nothing here can raise on a hostile
  month, never a 500).  A failure of the budgets read or of the
  projection fails the source, listed "budgets".

The 14-day window is a UTC timestamp cutoff: a failure row is
included when its timestamp is at least the current UTC time minus
14 days (inclusive of the exact cutoff) — never calendar days, never
the instance time zone.

Each row carries ``kind``, ``severity`` ("high" or "medium"), a
stable ``key`` (``<kind>:<ref>``), ``item_code`` and ``site_code``
(null when the exception is not item-specific), ``title``,
``detail``, ``view`` (the planner hash that shows it) and
``detected_on`` (the as-of date the source reports, or the
row's date for the three failure kinds and the two awaiting
kinds, release awaiting approval and transfer awaiting
release, the S&OP sign-off due's the date in the current month
whose day is the setting, the code clash's the date of its
``first_seen_at``, the currency mismatch's the date of its
``seen_at``, the cross-ERP opportunity's the comparison's
``as_of``, the supplier risk high's the rating's ``as_of``, the
standing grant run's the run's UTC date and the idle row's the
grant's time plus 26 hours, the demand basis switch's the
measure's ``as_of`` and the month over budget's the current
server date).
  The rows are ordered high before
medium, then kind order (buffer_stocked_out, buffer_critical,
stockout_likely, stockout_at_risk, expedite_after_stockout,
expedite_late, forecast_bias, release_awaiting_approval,
transfer_awaiting_release, release_failed, transfer_failed,
erp_push_failed, sop_signoff_due, erp_code_clash,
erp_currency_mismatch, cross_erp_opportunity,
supplier_risk_high, sole_source_short,
order_below_minimum, standing_grant_run,
demand_basis_switch,
month_over_budget), then item_code
then key.

The response is ``{"as_of", "counts": {"high", "medium",
"acknowledged", "new"}, "rows", "sources_failed"}``: ``as_of`` is the
latest as-of date reported by any successful source (null when none
reports one) — the DDMRP plan's, the stockout rows' and the
expedite lines' as-ofs (the forecast bias, the three failure
kinds, the two awaiting kinds, the S&OP sign-off due, the code
clash, the currency mismatch, the cross-ERP opportunity,
the supplier risk high, the sole source short,
the order below minimum, the demand basis switch and the month over
budget report none,
their dates are the rows'
``detected_on``),
and a source that raises is caught — its name ("ddmrp",
"stockout", "expedite", "releases", "transfers", "pushes",
"forecast", "sop", "clashes", "currencies", "supplier_risk",
"second_sources", "order_minimums",
"standing_grants", "basis", "across" or "budgets") is listed
in ``sources_failed`` and the other sources still answer, with
status 200.  The counts cover only the rows returned.  Nothing is
written and no ERP client is called.

The DDMRP plan, the stockout ranking and the expedite list read their
``app.recommend.reorder.recommendations_for_all`` through one
``recommendations_memo`` per request (the stockout ranking is given the
plan's resolved as-of when it is the ranking's own default,
``app.stats.demand.default_as_of``; the expedite list reads the
recommendations at the shared default, so one exceptions call computes
them once, while its lateness still counts from today): the request
never computes the recommendations more than once per as-of.  And the gathering runs inside the one
``app.db.read_cache.read_once`` block and the one
``app.db.connection.one_connection()`` block the request carries:
every read the sources share — the newest open-purchase snapshot
(``OpenPurchaseLinePostgresRepository.list_latest``), the demand
statistics (``demand_stats_for_all``) and the 30-day history buckets
(``history_for_all``) the recommendations load, the ranked stockout
rows (``stockout_ranked``), the supplier performance
(``supplier_performance``) and the lead-time observations
(``LeadTimeObservationPostgresRepository.list_rows``) — answers each
repeated call with the same arguments from the first call's result,
deep-copied, so one request reads each of them once, whatever the
number of sources that read it, and every ``get_cursor()`` of the
request runs on the one connection of the block.  The answer — the
as-of date, the rows and their order, and ``sources_failed`` — is the
same as without the memo and the blocks.

Every row also carries its first-seen date from the
``exception_first_seen`` table, read once per call and never written
by the route: ``first_seen_on`` (the earlier of the dates stored
under the row's key and under its pair partner's key — the same ref,
the other kind of the pair, of the two severity pairs
``buffer_stocked_out``/``buffer_critical`` and
``stockout_likely``/``stockout_at_risk`` — the one that is stored
when there is one, null when neither key has a date: a row that
changed severity keeps the day the condition behind it was first
seen, under either kind) and ``new`` (true only when
``first_seen_on`` equals the response's ``as_of``), and ``counts``
carries ``new``, the number of returned rows whose ``new`` is true.
A failure reading the table is caught: every row then reads
``first_seen_on`` null and ``new`` false, and the route still
answers 200.

``capture_exception_first_seen`` (the capture job, not a route)
builds the current exceptions list through the very same code the
GET route uses, snoozed rows included, and stores the list's
``as_of`` (or the current UTC date when the list reports none) as
the first-seen date of every row's key that has none yet: a key that
already has a date is left untouched, so a capture the same day
inserts nothing.  It returns ``{"captured_on", "inserted"}``.

Every row also carries the stored acknowledgement of its key, when
there is one: a row of a severity pair's lower kind whose own key
carries none carries the acknowledgement stored under the pair's
higher kind's key, the same ref — an improvement keeps its
acknowledgement and its snooze — while a row of a higher kind never
carries the lower kind's, so a row that got worse is listed again
unacknowledged.  ``acknowledged`` (true) plus
``acknowledged_by_name``, ``acknowledged_at`` and ``snooze_until``,
all null or false while the key is unacknowledged.  A row snoozed
until a date after the as-of date is left out of the rows and the
counts unless the request passes ``include_snoozed=true``, and
acknowledgements whose key no longer appears in the list are simply
ignored.

``GET /api/exceptions`` takes ``include_proposal``, a boolean query
parameter, false by default.  While it is false the answer is
exactly that, key for key: no row carries a ``proposal`` key and the
stockout decisions are not read.  While it is true and at least one
row is returned, every returned row carries ``proposal``, an
``ExceptionProposal``, or null when nothing answers the row.  A row
the source already answered comes first, before the decisions are
looked at, and a failed read of the decisions does not lose it: a
failed release, transfer or push row carries the proposal its source
built for the first later row of the same audit that reached the ERP
and answers the failure — ``record_kind`` ``plan_release`` (the
later row matching the failed one's site and supplier),
``transfer_release`` (matching its two sites) or
``parameter_writeback`` (the same item and site in the same source
system), a release or a transfer also holding every item of the
failed order by the item_code of its stored lines — with the later
row's id as text in ``record_id``, its outcome in ``decision``, a
null ``action``, its time in ``recorded_at``, its
``written_by_name`` or ``actor_name`` in ``recorded_by_name`` (a
release's record holds only an account, so its name is null) and its
one-line ``reason``.  The other rows' answer is the stockout
decision: the route reads every current stockout decision once — the
latest of each item-site by ``decided_at``, ``id`` breaking ties, the
decision the Work queue shows on ``GET /api/stockout`` — through
``_stockout_decisions_repo.current_all()`` (the read is never a
source: it adds no row and is never listed in
``sources_failed``), and a row the source did not answer carries
``record_kind`` ``stockout_decision``, ``record_id`` the decision's
id, ``decision`` and ``action`` the decision's own, ``recorded_at``
its ``decided_at`` in UTC, ``recorded_by_name`` its
``decided_by_name`` (null when it has none) and ``reason`` the one
line of text for why the decision answers the row.  The decision
rule runs on each returned row the source did not answer, after the
snoozed rows are left out and each row's acknowledgement and
``first_seen_on`` are attached: a row of kind ``stockout_likely``,
``stockout_at_risk``, ``buffer_stocked_out`` or ``buffer_critical``
is answered when its item-site's current decision is ``accepted``
with an action of ``expedite``, ``raise_order`` or ``transfer``, a
row of kind ``expedite_late`` or ``expedite_after_stockout`` only
when the decision is ``accepted`` with the action ``expedite``, and
a stockout row — one carrying the ranked row's chance of a stockout
— is answered when its item-site's current decision is ``dismissed``
and has not lapsed against that chance under ``_decision_lapsed``
in ``app.api.stockout``, the Work queue's own lapse rule (a
dismissal answers with its reason, its ``action`` null); a row
without a chance, such as a buffer or expedite row, is never
answered by a dismissal.  The decision must be recorded on or after
the day the row was first
seen — the UTC date of its ``decided_at`` (read through the module's
``_aware_utc``, a value with no time zone taken as UTC) on or after
the row's ``first_seen_on``.  A row with a null ``item_code`` or
``site_code``, a null ``first_seen_on``, a kind no rule answers, an
item-site with no current decision, a snoozed decision, a dismissal
that has lapsed, a dismissal of a row without a chance or with no
reason, an action that does not answer the row's kind or is none of
the three, a decision recorded before the first-seen day, or a
decision whose ``decided_at`` carries no time has no decision answer,
and the row's own acknowledgement is looked at not at all: an
acknowledged row carries its proposal like any other row.  With no
row returned the decisions are not read, and a read that raises is
caught: every row the source did not answer has its ``proposal`` null
then, and the route still answers 200 with the rows, the counts and
the ``sources_failed`` it answers without the parameter.  Nothing is
written and no ERP client is called.

``PUT /api/exceptions/ack`` (admin only — the same
``require_role("admin")`` the planner decisions use) takes
``{"key", "snooze_until"?, "note"?}`` and stores or replaces the
acknowledgement in the ``exception_acks`` table (one row per key,
the primary key): ``acknowledged_by`` is the token subject and
``acknowledged_by_name`` its display name, ``acknowledged_at`` is
``now()`` on store or replace, and an omitted ``snooze_until`` or
``note`` clears the stored value.  It answers 200 with the stored
row, 422 for an empty key, a NUL byte, a key that would not fit the
stored column or a ``snooze_until`` in the past (against the current
UTC date at request time, never the response as-of date), and 404
when the key is not in the current exceptions list.
``DELETE /api/exceptions/ack?key=…`` (admin only) removes the
acknowledgement stored for the key and, when the key's kind is the
lower one of a severity pair, the one stored for the pair's higher
kind's key too, so the row is then unacknowledged: 204 when it
removed either and 404 when there was neither — a key with a NUL
byte answers 404 without touching the store.  A non-admin write
answers 403 and no token 401.

Every accepted PUT also appends one row to the append-only
``exception_ack_events`` table (one row per stored acknowledgement,
never updated or deleted — a cleared acknowledgement keeps its
rows): the stored acknowledgement's key, subject, name, time and
snooze, the acknowledged row's kind, item and site, and the proposal
``GET /api/exceptions?include_snoozed=true&include_proposal=true``
answers for that row at that moment — the first-seen dates read once
through ``_first_seen_rows()``, the current stockout decisions read
once through ``_current_stockout_decisions()`` and mapped by
``(item_code, site_code)`` exactly as the list maps them, and
``_row_proposal``, the very rule the list runs — stored as jsonb,
null when the rule answers None or a read fails.  Building or
storing the event never fails the acknowledgement: an exception
raised there is swallowed (a failed insert logs a warning with the
key, so the under-counting is visible in the logs) and the route
answers the stored row as today, and a request the route refuses
stores no event and reads neither the first-seen dates nor the
decisions.

``GET /api/exceptions/proposals`` (any signed-in user through the
router's gate, the route takes no dependency of its own) counts the
stored acknowledgement events and answers
``ExceptionProposalCounts``: ``acknowledged`` their number (every
event counts once, a snooze and a second acknowledgement of a key
included — acknowledgements stored before the events existed stored
no row and are not counted), ``proposed`` and ``without_proposal``
those whose proposal is set and those whose is null, ``snoozed`` and
``snoozed_proposed`` those whose snooze is set and those of them
whose proposal is set too, and ``by_kind`` one
``ExceptionProposalBucket`` — ``acknowledged`` that kind's events
and ``proposed`` those of them whose proposal is set — per kind that
has at least one stored event.  The route reads the store once,
through ``_exception_ack_events_repo.counts()`` (one SELECT, grouped
by kind, by the snooze and by the proposal); it writes nothing and
calls no ERP.
"""

from __future__ import annotations

import contextlib
import logging
from datetime import UTC, date, datetime

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field, model_validator

from app.aggregate import projection
from app.aggregate.spend import spend_against_budget
from app.api.stockout import _decision_lapsed
from app.api.supply_plan import build_supply_plan
from app.auth.authorization import require_role
from app.auth.models import AuthUser
from app.db.connection import get_cursor, one_connection
from app.db.read_cache import cached_read_method, read_once
from app.ddmrp.zone_rows import ddmrp_plan_as_of
from app.ddmrp.zones import setting_value
from app.forecast.accuracy import basis_accuracy, realised_accuracy
from app.inbox.budget import (
    month_over_budget_rows as _month_over_budget_rows,
)
from app.inbox.erp import (
    cross_erp_opportunity_rows as _cross_erp_opportunity_rows,
)
from app.inbox.erp import (
    erp_code_clash_rows as _erp_code_clash_rows,
)
from app.inbox.erp import (
    erp_currency_mismatch_rows as _erp_currency_mismatch_rows,
)
from app.inbox.erp import (
    reporting_currency as _reporting_currency,
)
from app.inbox.execution import (
    RELEASE_APPROVAL_DAYS_KEY,
)
from app.inbox.execution import (
    failure_rows as _failure_rows,
)
from app.inbox.execution import (
    push_detail as _push_detail,
)
from app.inbox.execution import (
    release_awaiting_rows as _release_awaiting_rows,
)
from app.inbox.execution import (
    release_detail as _release_detail,
)
from app.inbox.execution import (
    transfer_awaiting_rows as _transfer_awaiting_rows,
)
from app.inbox.execution import (
    transfer_detail as _transfer_detail,
)
from app.inbox.forecast import (
    FORECAST_BIAS_MIN_PERIODS_KEY,
    FORECAST_BIAS_PERIODS_KEY,
    FORECAST_BIAS_THRESHOLD_KEY,
)
from app.inbox.forecast import (
    basis_switch_rows as _basis_switch_rows,
)
from app.inbox.forecast import (
    forecast_bias as _forecast_bias,  # noqa: F401
)
from app.inbox.forecast import (
    forecast_rows as _forecast_rows,
)
from app.inbox.grants import (
    standing_grant_rows_for as _standing_grant_rows_for,
)
from app.inbox.planning import (
    ddmrp_rows as _ddmrp_rows,
)
from app.inbox.planning import (
    expedite_rows as _expedite_rows,
)
from app.inbox.planning import (
    stockout_rows as _stockout_rows,
)
from app.inbox.rows import (
    KIND_ORDER as _KIND_ORDER,
)
from app.inbox.rows import (
    TITLES as _TITLES,  # noqa: F401
)
from app.inbox.rows import (
    ExceptionProposal,
    ExceptionRow,
)
from app.inbox.rows import (
    as_date as _as_date,
)
from app.inbox.rows import (
    aware_utc as _aware_utc,
)
from app.inbox.sop import (
    sop_signoff_due_rows as _sop_signoff_due_rows,
)
from app.inbox.supplier import (
    order_below_minimum_rows as _order_below_minimum_rows,
)
from app.inbox.supplier import (
    sole_source_short_rows as _sole_source_short_rows,
)
from app.inbox.supplier import (
    supplier_risk_high_rows as _supplier_risk_high_rows,
)
from app.numeric import finite_number as _finite_number  # noqa: F401
from app.recommend.cross_erp import cross_erp_items
from app.recommend.expedite import expedite_list
from app.recommend.reorder import recommendations_memo
from app.recommend.second_source import second_sources
from app.recommend.stockout import stockout_ranked
from app.recommend.supplier_risk import supplier_risk
from app.recommend.waiting_orders import waiting_orders
from app.repositories.erp_code_clashes_postgres_repository import (
    ErpCodeClashPostgresRepository,
)
from app.repositories.erp_code_mappings_postgres_repository import (
    ErpCodeMappingPostgresRepository,
)
from app.repositories.erp_source_currencies_postgres_repository import (
    ErpSourceCurrencyPostgresRepository,
)
from app.repositories.erp_standing_grants_postgres_repository import (
    ErpStandingGrantPostgresRepository,
)
from app.repositories.exception_ack_events_postgres_repository import (
    ExceptionAckEventPostgresRepository,
)
from app.repositories.exception_acks_postgres_repository import (
    ExceptionAcksPostgresRepository,
)
from app.repositories.exception_first_seen_postgres_repository import (
    ExceptionFirstSeenPostgresRepository,
)
from app.repositories.open_purchase_lines_postgres_repository import (
    OpenPurchaseLinePostgresRepository,
)
from app.repositories.parameter_writebacks_postgres_repository import (
    ParameterWritebacksPostgresRepository,
)
from app.repositories.plan_releases_postgres_repository import (
    PlanReleasePostgresRepository,
)
from app.repositories.purchase_budgets_postgres_repository import (
    PurchaseBudgetPostgresRepository,
)
from app.repositories.settings_postgres_repository import (
    stored_system_settings as _stored_system_settings,
)
from app.repositories.sop_signoffs_postgres_repository import (
    SopSignoffsPostgresRepository,
)
from app.repositories.standing_grant_runs_postgres_repository import (
    StandingGrantRunPostgresRepository,
)
from app.repositories.stockout_decisions_postgres_repository import (
    StockoutDecisionPostgresRepository,
)
from app.repositories.supplier_order_minimums_postgres_repository import (
    SupplierOrderMinimumPostgresRepository,
)
from app.repositories.transfer_releases_postgres_repository import (
    TransferReleasePostgresRepository,
)
from app.stats.demand import default_as_of

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/exceptions", tags=["exceptions"])

# The one read of the parameter_writebacks audit per call: the
# newest rows, with a limit large enough that the 14-day failure
# window is never truncated by the pagination.
_PUSHS_READ_LIMIT = 10_000

# The one read of the transfer_releases audit per call: the newest
# rows, with a limit large enough that the 14-day failure window
# is never truncated by the pagination.
_TRANSFERS_READ_LIMIT = 200

# The erp.standing_grants_enabled system setting: the switch the
# standing-grant rows read from the stored system settings,
# stored false, that turns the standing grants off (a missing
# stored value, or one that is not a boolean, counts as on).
STANDING_GRANTS_ENABLED_KEY = "erp.standing_grants_enabled"

_plan_releases_repo = PlanReleasePostgresRepository()
_open_purchase_lines_repo = OpenPurchaseLinePostgresRepository()
_parameter_writebacks_repo = ParameterWritebacksPostgresRepository()
_transfer_releases_repo = TransferReleasePostgresRepository()
_purchase_budget_repo = PurchaseBudgetPostgresRepository()
_supplier_order_minimum_repo = SupplierOrderMinimumPostgresRepository()
_sop_signoffs_repo = SopSignoffsPostgresRepository()
_exception_acks_repo = ExceptionAcksPostgresRepository()
_exception_ack_events_repo = ExceptionAckEventPostgresRepository()
_exception_first_seen_repo = ExceptionFirstSeenPostgresRepository()
_stockout_decisions_repo = StockoutDecisionPostgresRepository()
_erp_code_clashes_repo = ErpCodeClashPostgresRepository()
_standing_grants_repo = ErpStandingGrantPostgresRepository()
_standing_grant_runs_repo = StandingGrantRunPostgresRepository()
_erp_code_mappings_repo = ErpCodeMappingPostgresRepository()
_erp_source_currencies_repo = ErpSourceCurrencyPostgresRepository()

# The stored budgets' one read per call: the budgets source reads
# them once for its guard, and the spend view it then runs reads
# them again — through the read cache, which answers the second
# read from the first, so the projection re-reads nothing.
PurchaseBudgetPostgresRepository.list = cached_read_method(
    PurchaseBudgetPostgresRepository.list
)

# The String(255) length of the stored key and actor columns:
# hostile values that would not fit answer 422 instead of a
# database error.
_ACK_MAX_LENGTH = 255


class ExceptionCounts(BaseModel):
    """The response's row counts: by severity, by stored
    acknowledgement and the rows whose ``new`` is true.  The counts
    cover only the rows returned."""

    high: int
    medium: int
    acknowledged: int
    new: int


class AckBody(BaseModel):
    """The acknowledgement request: the exception's stable key plus
    the optional snooze date and note (null when omitted, which
    clears the stored value)."""

    key: str = Field(min_length=1, max_length=_ACK_MAX_LENGTH)
    snooze_until: date | None = None
    note: str | None = None

    @model_validator(mode="after")
    def _no_nul(self) -> AckBody:
        """A NUL byte in the key or the note answers 422 instead of a
        database error."""
        if "\x00" in self.key:
            raise ValueError("key must not contain NUL bytes")
        if self.note is not None and "\x00" in self.note:
            raise ValueError("note must not contain NUL bytes")
        return self


class AckRow(BaseModel):
    """The stored acknowledgement row, as answered by the PUT."""

    key: str
    acknowledged_by: str
    acknowledged_by_name: str | None = None
    acknowledged_at: datetime
    snooze_until: date | None = None
    note: str | None = None


class ExceptionResponse(BaseModel):
    """The exceptions triage list, as of the latest source as-of."""

    as_of: date | None
    counts: ExceptionCounts
    rows: list[ExceptionRow]
    sources_failed: list[str]


def _utcnow() -> datetime:
    """The current UTC time (the tests pin it to test the window)."""
    return datetime.now(UTC)


def _ddmrp_source() -> tuple[date, list[dict]]:
    """The DDMRP source: the plan the DDMRP plan route builds.

    The shared code, not a copy: ``ddmrp_plan_as_of`` with the
    demand statistics' default as-of date (``app.stats.demand.
    default_as_of``), so the exception rows are the plan's own
    rows.  Returns that date and the plan's rows (one read per
    call).
    """
    with get_cursor() as cur:
        as_of = default_as_of(cur)
    return as_of, ddmrp_plan_as_of(as_of)["rows"]


def _forecast_bias_accuracy(stored_settings: dict | None) -> dict:
    """The forecast bias's one accuracy read for a call.

    Takes the stored system settings the caller already read once
    and reads no setting of its own: it reads
    ``exceptions.forecast_bias_periods`` from them through
    ``setting_value``, so a missing, out-of-range or non-numeric
    stored value reads the registry default, 6, and answers
    ``realised_accuracy(bucket_index=1, latest_periods=periods)``
    with ``periods`` the whole part of that value — the completed
    snapshots one period ahead over the item-sites' latest
    forecast periods, each forecast one period ahead.  The read
    goes through the module's own ``realised_accuracy`` name.
    """
    periods = int(setting_value(stored_settings, FORECAST_BIAS_PERIODS_KEY))
    return realised_accuracy(bucket_index=1, latest_periods=periods)


def _standing_grant_run_rows(
    stored_settings: dict | None, now: datetime
) -> list[ExceptionRow]:
    """The standing_grant_run rows of the exceptions list.

    The grants in force, once per call for each of
    ``order_plan_release`` and ``transfer_release``, through
    ``_standing_grants_repo.in_force_for``, and for each process
    with a grant in force its latest run row, through
    ``_standing_grant_runs_repo.latest_for`` — the process's row
    with the greatest ``started_at``, the greatest ``id`` breaking
    a tie, or None while it has none.  The ``erp.standing_grants
    _enabled`` switch comes from the stored system settings the
    list already reads once per call: a stored false raises no row
    of the kind, a missing value, or one that is not a boolean,
    counts as on.  The rows of one in-force grant come from
    :func:`_standing_grant_rows_for`: a latest run under the grant
    that failed, that skipped, or that released with a
    ``left_out`` that is not empty is one row, and the grant's time
    more than ``STANDING_GRANT_IDLE_HOURS`` hours before ``now``
    (the current time, read once per call, through the module's
    ``_utcnow()``) is one idle row, whatever the latest run's
    outcome.  Neither row's ``detected_on`` counts in the
    response's ``as_of``.
    """
    if (stored_settings or {}).get(STANDING_GRANTS_ENABLED_KEY) is False:
        return []
    rows: list[ExceptionRow] = []
    for process in ("order_plan_release", "transfer_release"):
        grant = _standing_grants_repo.in_force_for(process)
        if grant is None:
            continue
        rows.extend(
            _standing_grant_rows_for(
                process,
                grant,
                _standing_grant_runs_repo.latest_for(process),
                now,
            )
        )
    return rows


def _sort_key(row: ExceptionRow) -> tuple:
    """High before medium, then kind order, then item_code (nulls
    last) and key."""
    item_code = row.item_code
    return (
        0 if row.severity == "high" else 1,
        _KIND_ORDER[row.kind],
        item_code is None,
        item_code or "",
        row.key,
    )


def _collect() -> tuple[date | None, list[ExceptionRow], list[str]]:
    """The current exceptions list: the seventeen sources, each read once.

    Returns the latest as-of date reported by any successful source
    (null when none reports one), the rows — ordered high before
    medium, then kind order, then item_code and key — and the names
    of the sources that raised: a source that raises is caught and
    listed while the other sources still answer.

    The gathering runs inside one
    ``app.recommend.reorder.recommendations_memo``, the one
    ``app.db.read_cache.read_once`` block and the one
    ``app.db.connection.one_connection()`` block: the DDMRP plan,
    the stockout ranking and the expedite list read their
    ``recommendations_for_all`` through the same memo — the ranking
    is given the plan's resolved as-of when it is the ranking's own
    default (``app.stats.demand.default_as_of``), the expedite list
    reads the recommendations at the shared default, so one exceptions
    call computes them once, while its lateness still counts from
    today — so one request never computes the recommendations more
    than once per as-of; every read the sources
    share answers each repeated call with the same arguments from the
    first call's result, deep-copied, so one request reads each of
    them once, whatever the number of sources that read it (the
    newest open-purchase snapshot, the demand statistics and 30-day
    history buckets the recommendations load, the ranked stockout
    rows, the supplier performance and the lead-time observations);
    and every ``get_cursor()`` of the call runs on the one
    connection of the block.  The answer — the as-of date, the rows
    and their order, and ``sources_failed`` — is the same as without
    the memo and the blocks.
    """
    with recommendations_memo(), read_once(), one_connection():
        return _gather_sources()


def _gather_sources() -> tuple[date | None, list[ExceptionRow], list[str]]:
    """The seventeen sources of the exceptions list, each read once,
    under ``_collect``'s one ``recommendations_memo``, the one
    ``app.db.read_cache.read_once`` block and the one
    ``app.db.connection.one_connection()`` block it carries.

    Returns the latest as-of date reported by any successful source
    (null when none reports one), the rows — ordered high before
    medium, then kind order, then item_code and key — and the names
    of the sources that raised: a source that raises is caught and
    listed while the other sources still answer.  Each source's
    statements run through ``get_cursor()``, which commits its body
    or rolls it back when it raises, so a statement the database
    refuses in one source never reaches the sources after it.

    The waiting orders are read once, best effort, for the stockout
    rows, and the stockout ranking's rows are handed to the awaiting
    rows as ``at_risk`` once the stockout source answers.
    """
    rows: list[ExceptionRow] = []
    sources_failed: list[str] = []
    reported_as_ofs: list[date] = []

    # The stored system settings the setting-driven filters apply
    # (the forecast-bias measure and bounds and the release-approval
    # window), read once per call: a missing or out-of-range stored
    # value falls back to the registry default, and a settings read
    # failure fails the forecast source like any other forecast
    # failure (the release rows then run their window off the
    # registry default).
    try:
        stored_settings = _stored_system_settings()
    except Exception as exc:
        logger.warning(
            "exceptions: source %s failed: %s", "settings", type(exc).__name__
        )
        stored_settings = None

    plan_as_of: date | None = None
    try:
        plan_as_of, plan_rows = _ddmrp_source()
        rows.extend(_ddmrp_rows(plan_as_of, plan_rows))
        # The as-of is reported only when the whole source answered
        # — a failure of the row mapping fails the source, so its
        # as-of must not count.
        reported_as_ofs.append(plan_as_of)
    except Exception as exc:
        sources_failed.append("ddmrp")
        logger.warning("exceptions: source %s failed: %s", "ddmrp", type(exc).__name__)

    # The waiting orders, read once per call and best effort: the
    # stockout rows name the oldest of them, and a read that raises
    # leaves those rows as they read without it — a warning, never
    # a ``sources_failed`` name.  The stockout ranking, read below,
    # is the ``at_risk`` list the awaiting rows name from: it stays
    # None until the stockout source answers, so a stockout failure
    # leaves the awaiting rows listed, naming no item.
    try:
        waiting = waiting_orders()
    except Exception as exc:
        logger.warning("exceptions: waiting orders read failed: %s", type(exc).__name__)
        waiting = None
    at_risk: dict | None = None

    try:
        # The stockout ranking shares the DDMRP plan's one
        # recommendations computation when the plan's resolved as-of
        # is the ranking's own default (
        # ``app.stats.demand.default_as_of``): the memo then answers
        # the ranking from the plan's computation.  The expedite list
        # below reads the recommendations at the shared default, so
        # one exceptions call computes them once, while its lateness
        # still counts from today — its ``days_late`` must read
        # against today, never against the plan's as-of.
        with get_cursor() as cur:
            stockout_as_of = (
                plan_as_of
                if plan_as_of is not None and plan_as_of == default_as_of(cur)
                else None
            )
        stockout_source_rows = stockout_ranked(stockout_as_of)
        rows.extend(_stockout_rows(stockout_source_rows, waiting=waiting))
        at_risk = {
            (source_row["item_code"], source_row["site_code"]): source_row
            for source_row in stockout_source_rows
            if isinstance(source_row, dict)
            and isinstance(source_row.get("item_code"), str)
            and isinstance(source_row.get("site_code"), str)
        }
        if stockout_source_rows:
            reported = _as_date(stockout_source_rows[0].get("as_of"))
            if reported is not None:
                reported_as_ofs.append(reported)
    except Exception as exc:
        sources_failed.append("stockout")
        logger.warning(
            "exceptions: source %s failed: %s", "stockout", type(exc).__name__
        )

    try:
        expedite_as_of, expedite_rows = _expedite_rows(expedite_list())
        if expedite_as_of is not None:
            reported_as_ofs.append(expedite_as_of)
        rows.extend(expedite_rows)
    except Exception as exc:
        sources_failed.append("expedite")
        logger.warning(
            "exceptions: source %s failed: %s", "expedite", type(exc).__name__
        )

    try:
        # The releases' one read of plan_releases, shared by the
        # failed-release rows and the release-awaiting-approval
        # rows, alongside the one read of the newest open-purchase
        # snapshot: a failure of either read fails the source.
        release_rows = _plan_releases_repo.list_newest()
        open_lines = _open_purchase_lines_repo.list_latest()
        approval_days = setting_value(stored_settings, RELEASE_APPROVAL_DAYS_KEY)
        rows.extend(
            _failure_rows(
                "release_failed",
                release_rows,
                "updated_at",
                ("error", "aborted"),
                _release_detail,
                now=_utcnow(),
            )
        )
        rows.extend(
            _release_awaiting_rows(
                release_rows,
                projection._feed_order_numbers(open_lines),
                approval_days,
                now=_utcnow(),
                at_risk=at_risk,
            )
        )
    except Exception as exc:
        sources_failed.append("releases")
        logger.warning(
            "exceptions: source %s failed: %s", "releases", type(exc).__name__
        )

    try:
        # The one read of the transfer_releases audit per call:
        # the newest rows, with a limit large enough that the
        # 14-day failure window is never truncated by the
        # pagination, alongside the one read of the in-flight
        # transfer rows: a failure of either read fails the source.
        newest_transfer_rows = _transfer_releases_repo.list_newest(
            limit=_TRANSFERS_READ_LIMIT
        )
        # The in-flight rows are read through the repository's
        # list_in_flight when it has one: a fake of the repository
        # that predates the read answers no in-flight rows.
        list_in_flight = getattr(_transfer_releases_repo, "list_in_flight", None)
        in_flight_transfer_rows = list_in_flight() if callable(list_in_flight) else []
        rows.extend(
            _failure_rows(
                "transfer_failed",
                newest_transfer_rows,
                "updated_at",
                ("error", "aborted"),
                _transfer_detail,
                now=_utcnow(),
            )
        )
        rows.extend(
            _transfer_awaiting_rows(
                in_flight_transfer_rows,
                setting_value(stored_settings, RELEASE_APPROVAL_DAYS_KEY),
                now=_utcnow(),
                at_risk=at_risk,
            )
        )
    except Exception as exc:
        sources_failed.append("transfers")
        logger.warning(
            "exceptions: source %s failed: %s", "transfers", type(exc).__name__
        )

    try:
        rows.extend(
            _failure_rows(
                "erp_push_failed",
                _parameter_writebacks_repo.list(limit=_PUSHS_READ_LIMIT),
                "written_at",
                ("failed",),
                _push_detail,
                now=_utcnow(),
            )
        )
    except Exception as exc:
        sources_failed.append("pushes")
        logger.warning("exceptions: source %s failed: %s", "pushes", type(exc).__name__)

    try:
        # The two reads of the sop_signoffs audit per call: the
        # newest stored sign-off of any month and the newest stored
        # sign-off of the current month (the "YYYY-MM" of the
        # current server date, the review month GET /api/sop/review
        # uses): a failure of either read fails the source.
        today = date.today()
        rows.extend(
            _sop_signoff_due_rows(
                _sop_signoffs_repo.list_newest(limit=1),
                _sop_signoffs_repo.latest_for_month(today.strftime("%Y-%m")),
                stored_settings,
                today=today,
            )
        )
    except Exception as exc:
        sources_failed.append("sop")
        logger.warning("exceptions: source %s failed: %s", "sop", type(exc).__name__)

    try:
        # The one read of the open erp_code_clashes rows per call:
        # the rows whose resolved_at is still null, the most
        # recently seen first, then by id.
        rows.extend(_erp_code_clash_rows(_erp_code_clashes_repo.list_open(limit=200)))
    except Exception as exc:
        sources_failed.append("clashes")
        logger.warning(
            "exceptions: source %s failed: %s", "clashes", type(exc).__name__
        )

    try:
        # The one read of the erp_source_currencies rows per call:
        # one row per stored code the source reports in that
        # differs from the erp.reporting_currency setting, ignoring
        # case.  The setting comes from the stored system settings
        # read once per call; a missing stored value falls back to
        # the registry default.
        rows.extend(
            _erp_currency_mismatch_rows(
                _erp_source_currencies_repo.list_all(),
                _reporting_currency(stored_settings),
            )
        )
    except Exception as exc:
        sources_failed.append("currencies")
        logger.warning(
            "exceptions: source %s failed: %s", "currencies", type(exc).__name__
        )

    try:
        # The one read of the stored item mappings per call: the
        # cross-ERP comparison runs only when at least one mapping
        # is stored (and then once per call); a failure of the
        # mapping read or of the comparison fails the source,
        # listed "across".
        stored_item_mappings = _erp_code_mappings_repo.list(kind="item")
        if stored_item_mappings:
            rows.extend(_cross_erp_opportunity_rows(cross_erp_items()))
    except Exception as exc:
        sources_failed.append("across")
        logger.warning("exceptions: source %s failed: %s", "across", type(exc).__name__)

    try:
        # The one call of the supplier risk rating per call: one row
        # per entry whose risk is "high".  The rating's as-of is the
        # rows' detected_on only, never the response's as_of.
        rows.extend(_supplier_risk_high_rows(supplier_risk()))
    except Exception as exc:
        sources_failed.append("supplier_risk")
        logger.warning(
            "exceptions: source %s failed: %s", "supplier_risk", type(exc).__name__
        )

    try:
        # The one call of the second-source candidates per call:
        # one row per sole-source item of a high-risk supplier that
        # no other supplier holds terms for, short of its bridge
        # stock.  The answer's as-of is the rows' detected_on only,
        # never the response's as_of.
        rows.extend(_sole_source_short_rows(second_sources()))
    except Exception as exc:
        sources_failed.append("second_sources")
        logger.warning(
            "exceptions: source %s failed: %s", "second_sources", type(exc).__name__
        )

    try:
        # The one read of the stored supplier order minimums per
        # call: the order plan is built (once, for the 7-day
        # horizon GET /api/supply-plan and the Order plan screen
        # default to) only when at least one minimum is stored.
        # A failure of the minimums read or of the plan build
        # fails the source, listed "order_minimums".  The plan's
        # as-of is the rows' detected_on only, never the
        # response's as_of.
        if _supplier_order_minimum_repo.list():
            rows.extend(
                _order_below_minimum_rows(stored_settings, build_supply_plan(7))
            )
    except Exception as exc:
        sources_failed.append("order_minimums")
        logger.warning(
            "exceptions: source %s failed: %s", "order_minimums", type(exc).__name__
        )

    try:
        # The one read of the stored system settings failed: the
        # forecast source fails like any other forecast failure.
        if stored_settings is None:
            raise RuntimeError("the settings read failed")
        # The two system settings the forecast-bias filter applies:
        # a missing or out-of-range stored value falls back to the
        # registry default.  The measure's own setting (how many of
        # the latest periods, each forecast one period ahead, it
        # runs over) is read from these same stored settings inside
        # _forecast_bias_accuracy.
        bias_threshold = setting_value(stored_settings, FORECAST_BIAS_THRESHOLD_KEY)
        min_periods = setting_value(stored_settings, FORECAST_BIAS_MIN_PERIODS_KEY)
        # The accuracy result's as-of is the row's detected_on
        # only: it never counts in the response's as_of.
        rows.extend(
            _forecast_rows(
                _forecast_bias_accuracy(stored_settings),
                bias_threshold,
                min_periods,
            )
        )
    except Exception as exc:
        sources_failed.append("forecast")
        logger.warning(
            "exceptions: source %s failed: %s", "forecast", type(exc).__name__
        )

    try:
        # The grants in force, once per call for each of the two
        # processes, and each process's latest standing-grant run:
        # a failure of either read fails the source, listed
        # "standing_grants".  The switch comes from the stored
        # system settings read once per call above and the current
        # time the idle window runs off is read once per call,
        # through the module's _utcnow().
        rows.extend(_standing_grant_run_rows(stored_settings, _utcnow()))
    except Exception as exc:
        sources_failed.append("standing_grants")
        logger.warning(
            "exceptions: source %s failed: %s", "standing_grants", type(exc).__name__
        )

    try:
        # The one call of the basis accuracy per call (the demand
        # basis one period ahead, the horizon the reorder points
        # compare): the demand-basis-switch row, when the measure
        # proposes one.  The effective demand basis and the two
        # settings come from the stored system settings read once
        # per call above — a missing or out-of-range stored value
        # falls back to the registry default, as the other settings
        # do; while the settings read itself failed the source runs
        # off the registry defaults rather than failing.
        rows.extend(_basis_switch_rows(basis_accuracy(bucket_index=1), stored_settings))
    except Exception as exc:
        sources_failed.append("basis")
        logger.warning("exceptions: source %s failed: %s", "basis", type(exc).__name__)

    try:
        # The one read of the stored budgets per call: the spend of
        # the six months the Aggregate screen shows (the buckets
        # projection._bucket_months gives from the current server
        # date) is projected — once, through spend_against_budget,
        # whose one recommendations computation the gather's memo
        # answers like every other source's — only when one of
        # those months carries a stored budget, so without one the
        # list costs no more than today.  A failure of the budgets
        # read or of the projection fails the source, listed
        # "budgets".  The rows' detected_on is the current server
        # date — the rows' detected_on only, never the response's
        # as_of.
        today = date.today()
        stored_budgets = _purchase_budget_repo.list()
        horizon_months = {
            label for _year, _month, label in projection._bucket_months(today, 6)
        }
        if any(
            isinstance(row, dict) and row.get("month") in horizon_months
            for row in stored_budgets
        ):
            rows.extend(
                _month_over_budget_rows(spend_against_budget(months=6), today=today)
            )
    except Exception as exc:
        sources_failed.append("budgets")
        logger.warning(
            "exceptions: source %s failed: %s", "budgets", type(exc).__name__
        )

    rows.sort(key=_sort_key)
    as_of = max(reported_as_ofs) if reported_as_ofs else None
    return as_of, rows, sources_failed


def _acked_rows() -> dict[str, dict]:
    """The stored acknowledgements by key.

    The read is best effort: a failure answers no acknowledgements —
    the list still renders, every row reading unacknowledged.
    """
    try:
        rows = _exception_acks_repo.list()
    except Exception as exc:
        logger.warning(
            "exceptions: best-effort read %s failed: %s", "acks", type(exc).__name__
        )
        return {}
    return {row["key"]: row for row in rows}


def _row_ack(key: str, acks: dict[str, dict]) -> dict | None:
    """The acknowledgement the list shows for the row's key.

    The acknowledgement stored under the key's own key, and when the
    key carries none the one stored under the key's higher-severity
    pair partner's key, if any: a row of the lower kind keeps the
    acknowledgement of its worse day, and a row of a higher kind
    never carries the lower kind's.
    """
    ack = acks.get(key)
    if ack is not None:
        return ack
    higher = _higher_key(key)
    return acks.get(higher) if higher is not None else None


def _first_seen_rows() -> dict[str, date]:
    """The stored first-seen dates by key.

    The read is best effort: a failure answers no first-seen dates —
    the list still renders, every row reading never captured.
    """
    try:
        return _exception_first_seen_repo.list()
    except Exception as exc:
        logger.warning(
            "exceptions: best-effort read %s failed: %s",
            "first_seen",
            type(exc).__name__,
        )
        return {}


def _row_first_seen(key: str, first_seen: dict[str, date]) -> date | None:
    """The first-seen date the list shows for the row's key.

    The earlier of the dates stored under the key's own key and under
    the key's pair partner's key, the one that is stored when there
    is one: a row that changed severity keeps the day the condition
    was first seen, under either kind.  None when neither key has a
    date.
    """
    own = first_seen.get(key)
    other_key = _other_severity_key(key)
    if other_key is None:
        return own
    other = first_seen.get(other_key)
    if own is None:
        return other
    if other is None:
        return own
    return min(own, other)


# The one-line words of the decision's action, in the words of
# AIERP-D-51, per action.
_PROPOSAL_ACTION_WORDS = {
    "expedite": "speed up an open order",
    "raise_order": "place or increase an order",
    "transfer": "move stock from another site",
}

# The exception kinds an accepted stockout decision answers, by the
# actions that answer them: the four stockout and buffer kinds any of
# the three actions, the two expedite kinds only an expedite.  Every
# other kind has no rule and is never answered.
_PROPOSAL_KIND_ACTIONS = {
    "buffer_stocked_out": ("expedite", "raise_order", "transfer"),
    "buffer_critical": ("expedite", "raise_order", "transfer"),
    "stockout_likely": ("expedite", "raise_order", "transfer"),
    "stockout_at_risk": ("expedite", "raise_order", "transfer"),
    "expedite_after_stockout": ("expedite",),
    "expedite_late": ("expedite",),
}


# The two kinds of a severity pair name one condition at two
# severities: the lower kind's higher one.
_SEVERITY_STEPS = {
    "buffer_critical": "buffer_stocked_out",
    "stockout_at_risk": "stockout_likely",
}


def _higher_key(key: str) -> str | None:
    """The key's pair partner's key, up the pair.

    The key with the same ref — the part of the key after its first
    ``:`` — and the pair's higher kind, when the key's kind is the
    lower one of a pair: None for a key whose kind is the higher of
    its pair or a kind in no pair, and for a key with no ``:``.
    """
    kind, sep, ref = key.partition(":")
    if not sep:
        return None
    higher = _SEVERITY_STEPS.get(kind)
    return f"{higher}:{ref}" if higher is not None else None


def _other_severity_key(key: str) -> str | None:
    """The key's pair partner's key, up or down the pair.

    The key with the same ref — the part of the key after its first
    ``:`` — and the pair's other kind, whichever way the pair runs:
    None for a kind in no pair and for a key with no ``:``.
    """
    kind, sep, ref = key.partition(":")
    if not sep:
        return None
    higher = _SEVERITY_STEPS.get(kind)
    if higher is not None:
        return f"{higher}:{ref}"
    for lower, up in _SEVERITY_STEPS.items():
        if up == kind:
            return f"{lower}:{ref}"
    return None


def _current_stockout_decisions() -> list[dict] | None:
    """The item-sites' current stockout decisions, the one read.

    Every current decision — the latest of each item-site by
    ``decided_at``, ``id`` breaking ties, the decision the Work queue
    shows on ``GET /api/stockout`` — read once through
    ``_stockout_decisions_repo.current_all()``.  None when the read
    raised: the read is never a source (it adds no row and is never
    listed in ``sources_failed``), so a failure simply answers no
    proposal.
    """
    try:
        return _stockout_decisions_repo.current_all()
    except Exception as exc:
        logger.warning(
            "exceptions: best-effort read %s failed: %s",
            "stockout_decisions",
            type(exc).__name__,
        )
        return None


def _row_proposal(
    row: ExceptionRow, by_item_site: dict[tuple, dict] | None
) -> ExceptionProposal | None:
    """The row's proposal: its own, when the source set one, else its
    item-site's current stockout decision when the decision already
    chose the remedy the row points at.

    A row the source already answered — a failed release, transfer or
    push row whose ``proposal`` is the first later success of the
    same audit — carries it as it stands, before the decisions are
    looked at, so a failed read of the decisions does not lose it.

    ``by_item_site`` maps ``(item_code, site_code)`` to the
    item-site's current decision; it is None when the read raised, in
    which case no row has a decision answer.  The decision rule
    answers a row only when the row's kind is one the decision
    answers (``_PROPOSAL_KIND_ACTIONS``), the decision was recorded
    on or after the day the row was first seen — the UTC date of its
    ``decided_at``, read through the module's ``_aware_utc`` (a value
    with no time zone taken as UTC), on or after the row's
    ``first_seen_on`` — and either the decision is ``accepted`` with
    an action that answers the kind, or the decision is ``dismissed``
    and has not lapsed against the chance the row carries under
    ``_decision_lapsed`` in ``app.api.stockout``, the Work queue's
    own lapse rule.  A row with a null ``item_code`` or ``site_code``,
    a null ``first_seen_on``, a kind no rule answers, an item-site
    with no current decision, a snoozed decision, a dismissal that
    has lapsed, a dismissal of a row without a chance or with no
    reason, an action that does not answer the row's kind or is none
    of the three, a decision recorded before the first-seen day, or
    a decision whose ``decided_at`` carries no time has no decision
    answer.  The row's own acknowledgement is looked at not at all:
    an acknowledged row carries its proposal like any other row.
    """
    if row.proposal is not None:
        return row.proposal
    if by_item_site is None:
        return None
    if row.item_code is None or row.site_code is None:
        return None
    if row.first_seen_on is None:
        return None
    answering = _PROPOSAL_KIND_ACTIONS.get(row.kind)
    if answering is None:
        return None
    decision = by_item_site.get((row.item_code, row.site_code))
    if decision is None:
        return None
    decided_at = _aware_utc(decision.get("decided_at"))
    if decided_at is None or decided_at.date() < row.first_seen_on:
        return None
    record_id = decision.get("id")
    if not record_id:
        return None
    if decision.get("decision") == "dismissed":
        if row._p_stockout is None or decision.get("p_stockout") is None:
            return None
        reason = decision.get("reason")
        if not reason:
            return None
        if _decision_lapsed({"p_stockout": row._p_stockout}, decision):
            return None
        return ExceptionProposal(
            record_kind="stockout_decision",
            record_id=record_id,
            decision=decision["decision"],
            action=None,
            recorded_at=decided_at,
            recorded_by_name=decision.get("decided_by_name"),
            reason=(
                "This item-site's stockout decision, dismissed on "
                f"{decided_at.date().isoformat()} with the reason "
                f'"{reason}".'
            ),
        )
    if decision.get("decision") != "accepted":
        return None
    action = decision.get("action")
    if action not in answering:
        return None
    return ExceptionProposal(
        record_kind="stockout_decision",
        record_id=record_id,
        decision=decision["decision"],
        action=action,
        recorded_at=decided_at,
        recorded_by_name=decision.get("decided_by_name"),
        reason=(
            "This item-site's stockout decision, accepted on "
            f"{decided_at.date().isoformat()}, already chose to "
            f"{_PROPOSAL_ACTION_WORDS[action]}."
        ),
    )


def _ack_proposal(row: ExceptionRow) -> dict | None:
    """The proposal the list answers for the row at this moment, in JSON.

    The very rule the list runs, on the row with its first-seen date
    from the store: the first-seen dates read once through
    ``_first_seen_rows()`` and the row's ``first_seen_on`` set
    through ``_row_first_seen`` from them, the current stockout
    decisions read once through
    ``_current_stockout_decisions()`` and mapped by ``(item_code,
    site_code)`` exactly as ``list_exceptions`` maps them (None when
    the read answers None), and ``_row_proposal`` the very rule the
    list runs.  ``proposal.model_dump(mode="json")`` when the rule
    answers a proposal, None when it answers None or an exception is
    raised anywhere: a failed read gives an event whose proposal is
    null, and the event never fails the acknowledgement.
    """
    try:
        first_seen = _first_seen_rows()
        with_first_seen = row.model_copy(
            update={"first_seen_on": _row_first_seen(row.key, first_seen)}
        )
        decisions = _current_stockout_decisions()
        by_item_site = (
            None
            if decisions is None
            else {
                (decision.get("item_code"), decision.get("site_code")): decision
                for decision in decisions
            }
        )
        proposal = _row_proposal(with_first_seen, by_item_site)
        if proposal is None:
            return None
        return proposal.model_dump(mode="json")
    except Exception as exc:
        logger.warning(
            "exceptions: best-effort read %s failed: %s",
            "proposal",
            type(exc).__name__,
        )
        return None


@router.get("", response_model=ExceptionResponse)
def list_exceptions(
    include_snoozed: bool = False, include_proposal: bool = False
) -> dict:
    """The exceptions triage list of the seventeen sources.

    Open to any signed-in user (the router is mounted behind the
    app's authentication gate).  Each source is read once per call;
    a source that raises is caught and listed in ``sources_failed``
    while the other sources still answer (status 200).  The rows are
    ordered high before medium, then kind order, then item_code and
    key; ``as_of`` is the latest as-of date reported by any
    successful source (null when none reports one).

    The order minimums source reads the stored supplier order
    minimums once per call and, only when at least one is stored,
    builds the 7-day order plan (the horizon ``GET /api/supply-plan``
    and the Order plan screen default to), through
    ``build_supply_plan``: one row per plan supplier group that
    carries a minimum and a shortfall above 0 and holds a line whose
    ``due_in_days`` is at most the
    ``exceptions.order_minimum_due_days`` system setting (default
    2), kind "order_below_minimum", severity "high" when one of the
    group's lines has a ``due_in_days`` of 0, else "medium", the key
    "order_below_minimum:<source_system>:<supplier_code>",
    ``item_code`` and ``site_code`` null, title "Order below
    supplier minimum", the detail "The order to <name> comes to
    <total_value>, <shortfall> below its minimum of <minimum>;
    <item_code> at <site_code> must be ordered by <order_by>."
    (the name the group's name, else its supplier code; the line
    named the group's first; the amounts dollars and cents with
    thousands separators, ``order_by`` read ``YYYY-MM-DD``), view
    "#/orders" and ``detected_on`` the plan's ``as_of`` (the plan's
    ``as_of`` is the rows' ``detected_on`` only, never the
    response's ``as_of``; a failure of the minimums read or of the
    plan build fails the source, listed "order_minimums").

    The standing grants source reads the grants in force, once per
    call for each of ``order_plan_release`` and
    ``transfer_release``, and each process's latest standing-grant
    run: with the ``erp.standing_grants_enabled`` switch from the
    stored system settings stored false (a missing value, or one
    that is not a boolean, counts as on) it raises nothing; a
    latest run under the grant in force that failed, that skipped,
    or that released with a ``left_out`` that is not empty is one
    row, and a grant whose time (the later of its ``created_at``
    and the latest run's ``started_at`` under the grant, or
    ``created_at`` alone while the process has no run under the
    grant) is more than ``STANDING_GRANT_IDLE_HOURS`` (26 — one
    daily sync plus two hours) hours before the current UTC time is
    one idle row, whatever the latest run's outcome: kind
    "standing_grant_run", severity "high" for a failed run, for a
    released run whose ``left_out`` holds a ``release_error``
    entry and for the idle row, else "medium", ``item_code`` and
    ``site_code``
    null, title "Standing grant run needs attention", view
    "#/releases", the key "standing_grant_run:<run id>" (the idle
    row's key "standing_grant_run:idle:<grant id>:<the latest run
    id under the grant, or 0>") and ``detected_on`` the run's UTC
    date (the idle row's the grant's time plus 26 hours) — neither
    ever the response's ``as_of``; a failure of the grants read or
    of the runs read fails the source, listed
    "standing_grants".

    The basis source calls ``basis_accuracy(bucket_index=1)`` once
    per call (the demand basis one period ahead, the horizon the
    reorder points compare) and, from the stored system settings the
    list already reads once, the effective
    ``replenishment.demand_basis`` and the two settings the switch
    applies — the number settings through ``setting_value`` (a
    missing or out-of-range stored value falling back to the
    registry default, as the other settings do) and the basis the
    way the reorder point reads it, never through ``setting_value``:
    the route persists no demand basis of its own.  One row, kind
    "demand_basis_switch" (medium), the key
    "demand_basis_switch:<the proposed basis>", ``item_code`` and
    ``site_code`` null, title "Demand basis to review", the detail
    "One period ahead over <N> periods, the <proposed basis> was
    <Z> points nearer what sold than the <basis in use>, which
    reorder points use. An admin may switch the demand basis to the
    <proposed basis> in Settings." (N the measure's compared
    buckets, with thousands separators, Z the absolute
    ``value_added`` times 100, to one decimal), view "#/settings"
    and ``detected_on`` the measure's ``as_of`` — never the
    response's ``as_of`` — when the measure's ``compared_buckets``
    is at least the ``exceptions.basis_switch_min_periods`` system
    setting (default 60) and the demand basis not in use was nearer
    what sold, one period ahead, by at least the
    ``exceptions.basis_switch_margin`` system setting (default 5)
    points: the in-use basis ``history`` with ``value_added`` times
    100 at least the margin proposes ``forecast``, the in-use basis
    ``forecast`` with minus ``value_added`` times 100 at least the
    margin proposes ``history``, a null ``value_added`` proposes
    neither (a settings read failure runs the source off the
    registry defaults, never failing it on that account).

    The budgets source reads the stored budgets once per call and,
    only when one of the six months the Aggregate screen shows (the
    horizon ``GET /api/aggregate/spend`` defaults to, the buckets
    ``projection._bucket_months`` gives from the current server
    date) carries a stored budget, projects the spend of those six
    months once, through
    ``spend_against_budget(months=6)`` — so without a budget of any
    of them the list costs no more than it did before the source:
    one row per month of the spend answer whose ``over_budget`` is
    true and whose overrun — the total spend minus the budget —
    counts at least one cent (an overrun that rounds to no cent
    raises no row), kind "month_over_budget" (medium), the key
    "month_over_budget:<YYYY-MM>", ``item_code`` and ``site_code``
    null, title "Month over budget", the detail "Projected
    purchases for <month> come to <total>, <over> over the budget of
    <budget>." (the amounts dollars and cents with thousands
    separators) going on with "<planned> of that is planned orders,
    which can still be deferred." while the committed spend,
    counted in cents, is within the budget and "The orders already
    placed come to
    <committed>, so deferring planned ones is not enough." while it
    is not, view "#/aggregate" and ``detected_on`` the current
    server date (the rows' detected_on only, never the response's
    ``as_of``) — a month whose fields are not what the spend answer
    reports contributes nothing, and a failure of the budgets read
    or of the projection fails the source, listed "budgets".

    Every row carries the stored acknowledgement of its key, when
    there is one: a row of a severity pair's lower kind whose own
    key carries none carries the one stored under the pair's higher
    kind's key, the same ref — an improvement keeps its
    acknowledgement and its snooze — and a row of a higher kind
    never carries the lower kind's.  ``acknowledged`` (true) plus
    ``acknowledged_by_name``, ``acknowledged_at`` and
    ``snooze_until``, all null or false while the key is
    unacknowledged.  A row snoozed until a date after the as-of date
    is left out of the rows and the counts unless the request passes
    ``include_snoozed=true``, and acknowledgements whose key no
    longer appears in the list are simply ignored.  ``counts`` count
    only the rows returned and carry ``acknowledged``.  Nothing is
    written and no ERP client is called.

    Every row also carries its first-seen date from the
    ``exception_first_seen`` table, read once per call and never
    written: ``first_seen_on`` (the earlier of the dates stored
    under the key and under its pair partner's key — the same ref,
    the other kind of the pair — the one that is stored when there
    is one, null when neither key has a date: a row that changed
    severity keeps the day the condition behind it was first seen,
    under either kind) and ``new`` (true only when ``first_seen_on``
    equals the response's as-of date), and ``counts`` carries
    ``new``, the number of returned rows whose ``new`` is true.  A
    failure reading the table is caught: every row then reads
    ``first_seen_on`` null and ``new`` false, and the route still
    answers 200.

    While ``include_proposal`` is false (the default) the answer is
    exactly that, key for key: no row carries a ``proposal`` key and
    the stockout decisions are not read.  While it is true and at
    least one row is returned, every returned row carries
    ``proposal``, an ``ExceptionProposal``, or null when nothing
    answers the row.  A row the source already answered comes first,
    before the decisions are looked at, and a failed read of the
    decisions does not lose it: a failed release, transfer or push
    row carries the proposal its source built for the first later
    row of the same audit that reached the ERP and answers the
    failure — ``record_kind`` ``plan_release`` (the later row
    matching the failed one's site and supplier),
    ``transfer_release`` (matching its two sites) or
    ``parameter_writeback`` (the same item and site in the same
    source system), a release or a transfer also holding every item
    of the failed order by the item_code of its stored lines — with
    the later row's id as text in ``record_id``, its outcome in
    ``decision``, a null ``action``, its time in ``recorded_at``,
    its ``written_by_name`` or ``actor_name`` in
    ``recorded_by_name`` (a release's record holds only an account,
    so its name is null) and its one-line ``reason``.  The other
    rows' answer is the stockout decision: every current stockout
    decision is read once — the latest of each item-site by
    ``decided_at``, ``id`` breaking ties, the decision the Work
    queue shows on ``GET /api/stockout`` — through
    ``_stockout_decisions_repo.current_all()``, and a row the source
    did not answer carries ``record_kind`` ``stockout_decision``,
    ``record_id`` the decision's id, ``decision`` and ``action`` the
    decision's own, ``recorded_at`` its ``decided_at`` in UTC,
    ``recorded_by_name`` its ``decided_by_name`` and the one-line
    ``reason``.  The decision rule runs on each returned row the
    source did not answer, after the snoozed rows are left out and
    each row's acknowledgement and ``first_seen_on`` are attached: a
    row of kind ``stockout_likely``, ``stockout_at_risk``,
    ``buffer_stocked_out`` or ``buffer_critical`` is answered when
    its item-site's current decision is ``accepted`` with an action
    of ``expedite``, ``raise_order`` or ``transfer``, a row of kind
    ``expedite_late`` or ``expedite_after_stockout`` only when the
    decision is ``accepted`` with the action ``expedite``, and a
    stockout row — one carrying the ranked row's chance of a stockout
    — is answered when its item-site's current decision is
    ``dismissed`` and has not lapsed against that chance under
    ``_decision_lapsed`` in ``app.api.stockout``, the Work queue's
    own lapse rule (a dismissal answers with its reason, its
    ``action`` null); a row without a chance, such as a buffer or
    expedite row, is never answered by a dismissal.  The decision
    must be recorded on or after the day the row was first
    seen — the UTC date of its ``decided_at`` (read through the
    module's ``_aware_utc``, a value with no time zone taken as UTC)
    on or after the row's ``first_seen_on``.  A row with a null
    ``item_code`` or ``site_code``, a null ``first_seen_on``, a kind
    no rule answers, an item-site with no current decision, a
    snoozed decision, a dismissal that has lapsed, a dismissal of a
    row without a chance or with no reason, an action that does not
    answer the row's kind or is none of the three, a decision
    recorded before the first-seen day, or a decision whose
    ``decided_at`` carries no time has no decision answer, and the
    row's own
    acknowledgement is looked at not at all: an acknowledged row
    carries its proposal like any other row.  The read is never a
    source (it adds no row and is never listed in
    ``sources_failed``); with no row returned it is not called, and
    a read that raises is caught — every row the source did not
    answer has its ``proposal`` null then, and the route still
    answers 200 with the rows, the counts and the
    ``sources_failed`` it answers without the parameter.
    Nothing is written and no ERP client is called.
    """
    with one_connection():
        # The list's one connection, opened before the first source
        # runs and outside every source's handler: on a full pool
        # this is the request's one checkout, so it waits out the
        # pool's deadline once — and answers the pool's 503 —
        # instead of every source failing on its own.
        with get_cursor():
            pass
        as_of, rows, sources_failed = _collect()
        acks = _acked_rows()
        first_seen = _first_seen_rows()
        returned: list[ExceptionRow] = []
        for row in rows:
            ack = _row_ack(row.key, acks)
            snoozed = (
                ack is not None
                and as_of is not None
                and ack["snooze_until"] is not None
                and ack["snooze_until"] > as_of
            )
            if snoozed and not include_snoozed:
                continue
            first_seen_on = _row_first_seen(row.key, first_seen)
            answered = row.model_copy(
                update={
                    "acknowledged": ack is not None,
                    "acknowledged_by_name": (
                        ack["acknowledged_by_name"] if ack is not None else None
                    ),
                    "acknowledged_at": (
                        ack["acknowledged_at"].isoformat()
                        if ack is not None and ack["acknowledged_at"] is not None
                        else None
                    ),
                    "snooze_until": (ack["snooze_until"] if ack is not None else None),
                    "first_seen_on": first_seen_on,
                    "new": as_of is not None and first_seen_on == as_of,
                }
            )
            answered._include_proposal = include_proposal
            returned.append(answered)
        if include_proposal and returned:
            decisions = _current_stockout_decisions()
            by_item_site = (
                None
                if decisions is None
                else {
                    (decision.get("item_code"), decision.get("site_code")): decision
                    for decision in decisions
                }
            )
            for row in returned:
                row.proposal = _row_proposal(row, by_item_site)
        counts = ExceptionCounts(
            high=sum(1 for row in returned if row.severity == "high"),
            medium=sum(1 for row in returned if row.severity == "medium"),
            acknowledged=sum(1 for row in returned if row.acknowledged),
            new=sum(1 for row in returned if row.new),
        )
        return {
            "as_of": as_of,
            "counts": counts,
            "rows": returned,
            "sources_failed": sources_failed,
        }


def capture_exception_first_seen() -> dict:
    """Capture the first-seen date of every key in the current list.

    The current exceptions list is built through the very same
    ``_collect`` the GET route uses, snoozed rows included, and every
    row's key is stored in ``exception_first_seen`` with the list's
    ``as_of`` date — or the current UTC date when the list reports
    none.  A key that already has a stored date is left untouched
    (``ON CONFLICT DO NOTHING``), so a capture the same day inserts
    nothing.  Returns ``{"captured_on": <the stored date, as an ISO
    date>, "inserted": <the number of keys inserted>}``.
    """
    as_of, rows, _ = _collect()
    captured_on = as_of if as_of is not None else _utcnow().date()
    inserted = _exception_first_seen_repo.insert_missing(
        [row.key for row in rows],
        captured_on,
    )
    return {"captured_on": captured_on.isoformat(), "inserted": inserted}


def _require_storable_ack_actor(user: AuthUser) -> None:
    """The token subject and its display name are stored in
    String(255) columns: a hostile token whose values would not fit
    answers 422 instead of a database error.  An absent display name
    is not hostile: it is stored as null, so only a name that would
    not fit the column refuses."""
    display = user.display_name
    if len(user.sub) > _ACK_MAX_LENGTH or (
        display is not None and len(display) > _ACK_MAX_LENGTH
    ):
        raise HTTPException(
            status_code=422,
            detail="the token identity does not fit the acknowledgement store",
        )


@router.put(
    "/ack",
    response_model=AckRow,
    responses={404: {"description": "The key is not in the current exceptions list."}},
)
def acknowledge_exception(
    body: AckBody,
    user: AuthUser = Depends(require_role("admin")),
) -> dict:
    """Store or replace the acknowledgement of one current exception.

    Admin only — the same ``require_role("admin")`` the planner
    decisions use: a non-admin write answers 403 and no token 401.
    The body carries the exception's stable key plus the optional
    snooze and note; an empty key, a NUL byte or a key that would not
    fit the stored column answers 422, a ``snooze_until`` in the past
    (against the current UTC date at request time, never the response
    as-of date) answers 422, and a key that is not in the current
    exceptions list answers 404.  ``acknowledged_by`` is the token
    subject and ``acknowledged_by_name`` its display name.  The
    response is the stored row: a second PUT of the key replaces the
    row — the new subject and name, a fresh ``acknowledged_at``, and
    the request's snooze and note (an omitted ``snooze_until`` or
    ``note`` clears the stored value).
    """
    _require_storable_ack_actor(user)
    if body.snooze_until is not None and body.snooze_until < _utcnow().date():
        raise HTTPException(
            status_code=422,
            detail="snooze_until must not be in the past (current UTC date)",
        )
    _, current_rows, _ = _collect()
    if body.key not in {row.key for row in current_rows}:
        raise HTTPException(
            status_code=404,
            detail="key is not in the current exceptions list",
        )
    list_row = next(row for row in current_rows if row.key == body.key)
    # The proposal the list answers for the row at this moment — the
    # first-seen read and the decisions read each running once, the
    # very rule the list runs: the event's snapshot of the
    # acknowledgement, worked out before the row is stored.
    proposal = _ack_proposal(list_row)
    stored = _exception_acks_repo.upsert(
        key=body.key,
        acknowledged_by=user.sub,
        acknowledged_by_name=user.display_name,
        snooze_until=body.snooze_until,
        note=body.note,
    )
    # The append-only history of the stored acknowledgement: storing
    # it never fails the acknowledgement — an exception is swallowed
    # (a failed insert logs a warning with the key, so the
    # under-counting is visible in the logs) and the route answers
    # the stored row as today.
    with contextlib.suppress(Exception):
        try:
            _exception_ack_events_repo.insert(
                key=stored["key"],
                kind=list_row.kind,
                item_code=list_row.item_code,
                site_code=list_row.site_code,
                acknowledged_by=stored["acknowledged_by"],
                acknowledged_by_name=stored["acknowledged_by_name"],
                acknowledged_at=stored["acknowledged_at"],
                snooze_until=stored["snooze_until"],
                proposal=proposal,
            )
        except Exception as exc:
            logger.warning(
                "the acknowledgement event of %s was not stored: %s",
                stored["key"],
                exc,
            )
    return stored


@router.delete(
    "/ack",
    status_code=204,
    responses={404: {"description": "No acknowledgement is stored for the key."}},
)
def remove_acknowledgement(
    key: str,
    user: AuthUser = Depends(require_role("admin")),
) -> Response:
    """Remove the acknowledgement stored for one key.

    Admin only — the same ``require_role("admin")`` the planner
    decisions use: a non-admin write answers 403 and no token 401.
    Removes the acknowledgement stored under the key and, when the
    key's kind is the lower one of a severity pair, the one stored
    under the pair's higher kind's key too, so the row is then
    unacknowledged: 204 when it removed either and 404 when there
    was neither — a key with a NUL byte answers 404 without
    touching the store, and a key that is no longer in the
    exceptions list keeps its acknowledgement until it is removed.
    """
    removed = False
    if "\x00" not in key:
        removed = _exception_acks_repo.delete(key)
        higher = _higher_key(key)
        if higher is not None:
            removed = _exception_acks_repo.delete(higher) or removed
    if not removed:
        raise HTTPException(
            status_code=404,
            detail="no acknowledgement stored for this key",
        )
    return Response(status_code=204)


class ExceptionProposalBucket(BaseModel):
    """One exception kind's stored acknowledgement events: their
    number and the number of them whose proposal is set."""

    acknowledged: int
    proposed: int


class ExceptionProposalCounts(BaseModel):
    """The stored acknowledgement events of the exceptions list,
    counted: every event counts once, a snooze and a second
    acknowledgement of a key included; ``proposed`` plus
    ``without_proposal`` equals ``acknowledged``, and the buckets of
    ``by_kind`` add up to ``acknowledged`` and ``proposed``."""

    acknowledged: int
    proposed: int
    without_proposal: int
    snoozed: int
    snoozed_proposed: int
    by_kind: dict[str, ExceptionProposalBucket]


@router.get("/proposals", response_model=ExceptionProposalCounts)
def exception_proposal_counts() -> dict:
    """Count the stored acknowledgement events of the exceptions list.

    Open to any signed-in user (the router is mounted behind the
    app's authentication gate; the route takes no dependency of its
    own).  Over every row of the append-only ``exception_ack_events``
    table — one per stored acknowledgement, a snooze and a second
    acknowledgement of a key among them, acknowledgements stored
    before the events existed absent — read once through
    ``_exception_ack_events_repo.counts()`` (one SELECT, grouped by
    kind, by the snooze and by the proposal): ``acknowledged`` is
    their number, ``proposed`` and ``without_proposal`` those whose
    proposal is set and those whose is null, ``snoozed`` and
    ``snoozed_proposed`` those whose snooze is set and those of them
    whose proposal is set too, and ``by_kind`` one
    ``ExceptionProposalBucket`` per kind that has at least one stored
    event — ``acknowledged`` that kind's events and ``proposed``
    those of them whose proposal is set.  The route writes nothing
    and calls no ERP.
    """
    acknowledged = 0
    proposed = 0
    snoozed = 0
    snoozed_proposed = 0
    buckets: dict[str, dict[str, int]] = {}
    for group in _exception_ack_events_repo.counts():
        count = int(group["acknowledged"])
        group_proposed = bool(group["proposed"])
        group_snoozed = bool(group["snoozed"])
        acknowledged += count
        if group_proposed:
            proposed += count
        if group_snoozed:
            snoozed += count
            if group_proposed:
                snoozed_proposed += count
        bucket = buckets.setdefault(group["kind"], {"acknowledged": 0, "proposed": 0})
        bucket["acknowledged"] += count
        if group_proposed:
            bucket["proposed"] += count
    return {
        "acknowledged": acknowledged,
        "proposed": proposed,
        "without_proposal": acknowledged - proposed,
        "snoozed": snoozed,
        "snoozed_proposed": snoozed_proposed,
        "by_kind": {
            kind: ExceptionProposalBucket(**bucket) for kind, bucket in buckets.items()
        },
    }

# AISCP

**AI supply chain planning over the ERPs you already run.**

ERPs record inventory transactions faithfully, but they do not tell a planner what to do
next: what to reorder and how much, what is quietly dying, what will stock out behind a lead
time that changed months ago. AISCP is a decision layer over the system of record. It reads
the ERP's own history and recommends, with the inputs and the arithmetic behind every number.
It does not own items, stock or transactions, and the ERP stays authoritative. Nothing is
written to the ERP without a grant: a person's approval of that one write, or a standing grant
an admin created for the release of purchase orders or transfers, within its limits. What it
writes lands on hold, so the ERP's own approval still applies.

AISCP is not an ERP. It was built under the codename aierp, which the guidance keys
(`AIERP-...`), the product vision, the configuration and the service names still use. So does
the origin tag on each document it creates in an ERP (`AIERP order plan ...`), because AISCP
finds a document it already created by that tag (AIERP-D-226).

The full product intent is in [docs/PRODUCT-VISION.md](docs/PRODUCT-VISION.md).

## What it does today

### Replenishment

- Demand statistics in twelve 30-day buckets, with each item-site classified as smooth,
  erratic, intermittent, lumpy or no demand (`backend/app/stats/demand.py`).
- Lead-time statistics from purchase receipts, with an outlier fence
  (`backend/app/stats/lead_time.py`). A setting chooses whether the lead time behind safety
  stock comes from every supplier's receipts for the item (the default) or only its main
  supplier's.
- Recommended safety stock and reorder point at a stated service level, method and inputs
  shown (`backend/app/recommend/reorder.py`). On-order supply counts open purchase lines,
  released orders still awaiting ERP approval and transfers in flight.
- A recommended order quantity (the economic order quantity, kept between 7 and 365 days of
  demand) and a recommended max (`backend/app/recommend/order_quantity.py`).
- ABC classes by annual consumption value, and service levels by class behind a switch that
  is off by default (`backend/app/recommend/abc.py`).
- Reorder points for intermittent and lumpy item-sites from the demand in every past
  lead-time span: shown for review, and used as the recommendation when a switch is on or an
  admin adopts the item-site (`backend/app/recommend/empirical.py`,
  `backend/app/api/empirical_adoptions.py`).
- Service levels and their cost: per ABC class, the safety stock, yearly holding cost and
  expected fill rate of each level from 90% to 99.5%, and the cheapest levels for a fill-rate
  target. A setting makes the levels fill-rate targets instead of cycle service levels
  (`backend/app/recommend/service_curve.py`).
- The share of item-site days in stock per ABC class, over the last `days` days (1 to 366, default
  30) up to the latest daily on-hand snapshot, among the item-sites with demand in that window,
  beside each class's current service level. It counts days in stock, not a fill rate
  (`backend/app/recommend/service_reached.py`, `GET /api/service-levels/reached`).
- The Settings screen's "Service levels and their cost" card shows that share, when the read
  succeeds and the card shows its classes, in a "Service reached" block after the class blocks
  and before the suggestion block (`app/js/settings-curve.js`).
- When the service curve read fails, the card's error note shows the failed read's line and a
  Retry button that re-sends only the curve read and updates only the card
  (`app/js/settings-curve.js`).
- The current service level's row in the Settings screen's service curve is marked with
  `aria-current="true"` (`app/js/settings-curve.js`).
- Drift: where the ERP's current reorder point no longer fits, ranked by money at stake
  (`backend/app/recommend/drift.py`).
- Recommendation changes: why a recommended reorder point moved since an earlier date, split
  across demand level, demand variability, lead time and lead-time variability
  (`backend/app/recommend/changes.py`).
- Dead and excess stock, ranked by money tied up (`backend/app/recommend/excess.py`).
- Stockout risk inside the replenishment window, counting open purchase supply
  (`backend/app/recommend/stockout.py`).
- The stockout list can propose one remedy per row when requested (expedite, transfer or
  raise an order), tried in the order of the `decisions.remedy_order` setting
  (`backend/app/api/stockout.py`, `backend/app/settings/registry.py`).
- The Work queue's Stockout risk detail shows the selected row's proposed remedy (or that
  none is proposed) when the row's data carries a remedy key, and the Excess and dead stock
  detail shows the selected row's proposed action (stop replenishing, reduce or dispose, or
  that none is proposed) when the row's data carries a remedy key, without changing the
  decision controls; the Reorder points tab does not.
- CSV exports of the drift, excess, stockout and change lists, and a planning sheet with the
  recommended and current parameters of every item-site (`backend/app/recommend/export.py`).
- A data stamp for the reorder recommendations: one version per input table in
  `data_versions`, bumped by statement triggers on the eleven tables the recommendations
  read, and read in one query by `data_stamp()` (`backend/app/db/data_stamp.py`,
  `backend/migrations/versions/0052_data_versions.py`).
- The reorder recommendation rows are kept across requests in a process-wide cache of at most
  four entries, keyed by the resolved as-of date, the data stamp and the values of
  `AIERP_SERVICE_LEVEL`, `AIERP_ORDER_COST` and `AIERP_HOLDING_RATE`, and used unless
  `AIERP_RECOMMENDATIONS_CACHE` is `0`, `false` or `off` at call time
  (`backend/app/recommend/reorder.py`).

### Planner decisions

- Accept, dismiss (with a reason) or snooze each drift, excess and stockout row; decisions
  are append-only history (`backend/app/api/planner_decisions.py`,
  `excess_decisions.py`, `stockout_decisions.py`).
- An item-site the DDMRP buffers manage (designated with a zone row of status "ok") has no drift row,
  so nobody is asked for its reorder point and a read by key or a decision on it answers 404; an earlier
  drift decision on it counts in neither decision summary, and in the OData Decisions set an accepted
  decision on one is `buffered` (`backend/app/ddmrp/zone_rows.py`, `backend/app/recommend/drift.py`).
- The Work queue's snooze date is today plus the chosen days as YYYY-MM-DD on the UTC calendar, the server's
  own date (`app/js/queue.js`).
- The Work queue's History block follows the selected row and never shows another row's history; a saved
  decision reloads history only while the decided row is still selected (`app/js/queue-history.js`,
  `app/js/queue.js`).
- The Work queue's history lines name the decider's name, falling back to the id when the name is absent,
  empty or only blanks, and omit the by clause when neither is present (`app/js/queue-history.js`).
- The Work queue re-reads its lists when it is shown again at least five minutes after its last successful
  load, in the background while the current lists, tab, filter chip and selection stay; a re-read never
  starts while a load, a decision save, or a decision form is open, and a failed re-read leaves the lists on
  screen (`app/js/queue.js`).
- The Work queue's list shows an empty state when no row is visible, saying why it is empty, including
  "No matching rows" when the search matches none of the rows the chip and ERP filter leave, and links to
  the Decision log when it says "Nothing to decide" (`app/js/queue.js`, `app/js/shared.js`).
- The Work queue's search box, in the tab bar after the chips, narrows the list as typed to rows whose
  item, site or item description contains the text (trimmed, case-insensitive) together with the chip and
  ERP filter in force, with no request and without moving the selection or detail pane; its text persists
  across tab switches and ERP filter changes and is cleared on sign-out. On a focused list row, Up and
  Down step to the previous or next visible row as a click would and keep it in sight, while in the search
  box, or with a modifier key, they keep their native behaviour (`app/js/queue.js`, `app/css/queue.css`).
- Deciding a row in the Work queue keeps the keyboard with the decision: opening Dismiss focuses the reason
  field and Snooze focuses the chosen duration, scrolling the form into view; Cancel returns focus to the
  opening button, a blank dismissal returns focus to the reason field, and a stored decision moves focus to
  the decided row (or a refusal back to the sending button) when nothing else has focus and the Work queue
  is shown, with the caret kept on redraw for a control with an id. A linked row is centred in the list,
  clearing a search that hides it and resetting an ERP filter that would hide it to All ERPs, and the
  Overview's applied-money note reads
  "Less than 1% of accepted money has reached the ERP" when a rounded 0% has money in the ERP and
  "More than 99% of accepted money has reached the ERP" when a rounded 100% has money still outstanding.
  The progress bar's `aria-valuetext` gives the same share words (`app/js/queue.js`, `app/js/overview.js`).
- The Work queue's downloads return focus to the starting button once the download ends, whether it succeeds
  or fails, unless focus has moved to another control in the meantime (`app/js/queue.js`).
- Each stockout decision stores the remedy the stockout list proposed for its row when the
  decision was recorded, when one was proposed, and `GET /api/stockout/proposals` counts the
  current accepted decisions' stored proposals and chosen actions by remedy kind
  (`backend/app/api/stockout_decisions.py`,
  `backend/app/repositories/stockout_decision_proposals_postgres_repository.py`).
- Each excess decision stores the remedy `GET /api/excess?include_remedy=true` proposed for its row when the
  decision was recorded, when one was proposed, and `GET /api/excess/proposals` counts the
  current accepted decisions' stored proposals and chosen actions by remedy kind
  (`backend/app/api/excess_decisions.py`,
  `backend/app/repositories/excess_decision_proposals_postgres_repository.py`).
- The Overview's Stockout risk card shows that measure when the read succeeds: the chosen
  remedies among accepted decisions, by remedy kind, and accepted decisions without a
  proposal (`app/js/overview-blocks.js`).
- The Overview's Excess and dead stock card shows the excess proposals measure when the read
  succeeds: the chosen actions among accepted decisions, by action kind, and accepted
  decisions without a proposal (`app/js/overview-blocks.js`).
- The Overview's Reorder points card shows the drift acceptance measure when the read
  succeeds: the accepted share of decided rows, the share of money at stake when present,
  and the raise/lower direction counts (`app/js/overview-blocks.js`).
- The Overview's Reorder points card also shows the writeback record's reorder-point measure
  when the read succeeds: how many of the pushed reorder points that were read back were
  still as pushed, as a percentage, or that none have been read back yet; a failed or
  unusable read or no pushed reorder points leaves the block out (`app/js/overview-blocks.js`).
- The Overview's Work scorecard card shows, for each step, how many decisions were made, how
  many had a proposal, and how many took the proposal as it stood, when the read succeeds; for
  the two release rows it instead shows how many decisions were made, how many by a standing
  grant and how many by a person, and a failed read removes the card (`app/js/overview-work.js`).
- An accepted decision is shown as applied once the ERP data reflects it, and a summary
  totals accepted, applied and outstanding decisions with their money
  (`backend/app/api/decision_summary.py`).
- In the Work queue, an accepted excess row with `decision_applied` exactly `true` shows "Applied · " and
  its action in the applied look in the list and Decision head, and its detail shows "The ERP no longer buys
  this item for this site. The stock that is left keeps it on this list." below the Decision head; a new
  decision resets `decision_applied` to false, while reorder points and stockout risks keep their own
  applied rules and ignore `decision_applied` (`app/js/queue.js`, `app/css/queue.css`).
- `GET /api/drift/decisions/acceptance` gives any authenticated user the acceptance view over every
  item-site's current decision: accepted and dismissed counts with their money at stake, snoozed count,
  accepted share by count and money, and raise/lower direction counts
  (`backend/app/api/planner_decisions.py`).
- `GET /api/work/scorecard` gives any signed-in user, for each of ten steps (reorder points,
  excess, stockout, exceptions, forecast overrides, the month's sign-off, the purchase budget,
  DDMRP adjustment factors, order releases and transfer releases), how many decisions were made,
  how many had a proposal, how many took the proposal as it stood, how many had none, and how
  many were automatic (for the two release steps, the releases a standing grant made; null for
  the other eight), with the share taken; a step whose source fails or answers inconsistent
  counts answers its counts as null, and the other steps still answer
  (`backend/app/api/work.py`).

### Demand planning

- A statistical forecast per item-site for the next 12 buckets, chosen by backtest among
  mean, exponential smoothing, damped trend, seasonal and Syntetos-Boylan methods
  (`backend/app/forecast/`). For intermittent and lumpy item-sites, the forecast is
  halved for every empty bucket after the last sale beyond the longest gap between two
  sales. An intermittent item that has sold nothing for longer than it ever did between
  two sales loses half its forecast with every further bucket.
- Forecast accuracy: backtest error with every forecast, and realised accuracy against stored
  forecast snapshots, with the effect of overrides and of demand signals measured separately
  (`backend/app/forecast/accuracy.py`, `snapshots.py`).
- With `include_correction=true`, the forecast list and by-key reads give a row a correction
  where the forecast bias exception finds its bias persists: a proposed quantity for each forecast
  period without an override or a demand signal that lies outside what the item-site sold in its
  latest 30-day periods (3 by default, the system setting `exceptions.forecast_bias_min_periods`)
  is proposed at the nearer end of that range, with the figures it rests on and a one-line reason
  (`backend/app/api/forecast.py`).
- Each live forecast snapshot also keeps the correction proposed for every period that had one,
  so that the corrections can be measured against what sold once their periods complete; a
  backfill keeps none (`backend/app/forecast/snapshots.py`).
- Each forecast snapshot also keeps what the history basis expected for every period: the
  item-site's mean daily demand, the figure reorder points use on the history basis, times the
  period's days. Live captures and backfills both keep it, so the history basis can be measured
  beside the forecast (`backend/app/forecast/snapshots.py`).
- Realised accuracy measures those stored corrections once their periods complete: the
  forecast's error and bias as it was and as corrected, overall and per item-site, and whether the
  corrections would have moved it nearer what sold (`GET /api/forecast/accuracy/corrections`,
  `backend/app/forecast/accuracy.py`).
- Realised accuracy also measures the stored history basis beside the forecast once its periods
  complete: the error and bias of the history basis and of the effective forecast, and whether the
  forecast was nearer what sold, overall and per item-site (`GET /api/forecast/accuracy/basis`,
  `backend/app/forecast/accuracy.py`).
- The Demand screen shows that correction for the chosen item-site in a "Proposed correction"
  section after "Forecast periods": the reason, and each period's forecast and proposed quantity,
  or "No correction proposed." (`app/js/demand.js`).
- The Demand screen shows how the proposed corrections would have done, in a line under the
  demand signals line: the periods with a proposal, the error as forecast and if corrected, and the
  difference in points. When following them would have made the forecast worse, the line ends with
  "Do not follow them for now; keep the forecast as it is." in quiet ink. The line appears once a
  corrected period has completed
  (`app/js/demand-realised.js`).
- On a screen 900 pixels wide or less, the shell scrolls: the forecast list keeps a fixed
  height with its rows scrolling inside it, and the chosen item-site's detail follows below it at
  full height (`app/css/app.css`, `app/css/demand.css`).
- The Demand view keeps list and period values whole at laptop widths: item and site codes wrap
  instead of being cut; between 901 and 1365 px the Method column is hidden, head and cells, and
  the detail pane names the method of the chosen row; period dates stand in spans that never break
  (`app/css/demand.css`, `app/js/demand.js`).
- Between 901 and 1040 px the Demand list hides the Demand pattern column, head and cells, which
  the detail
  pane names, so the list and detail stay side by side without sideways scrolling
  (`app/css/demand.css`).
- The Demand view's detail pane keeps its scroll position across every rebuild that shows the
  same item-site's detail before and after it; a newly chosen item-site opens at its top
  (`app/js/demand.js`).
- An address naming an item-site (`#/demand?item=…&site=…`) chooses its row in place of the
  first when the list arrives, or at once when the list is already there, centres it in the list
  and gives way to "All" when a chip hides it; when the list does not hold it, the line above
  the list says so and the choice stays as it is (`app/js/demand.js`).
- The Demand view's forecast list and forecast detail load errors show the failure's message,
  when it carries one, and a Retry button that reads the failed read again (`app/js/demand.js`).
- The Demand view's realised accuracy load errors show the failure's message, when it carries
  one, and a Retry button that restarts the failed line's reads (`app/js/demand-realised.js`).
- The Demand chart has a unit axis and a date axis: unit labels at 1, 2 or 5 steps of a power of
  ten up to an axis top holding the largest bar, with dotted gridlines and "Units", and the first
  bucket's start and last bucket's end below the bars, with a dashed history/forecast divider and,
  when it stands at least 100 units from both ends of the plot, the first forecast date
  (`app/js/demand.js`, `app/css/demand.css`).
- Planner overrides of a forecast period, with a required reason, and withdrawals
  (`backend/app/forecast/overrides.py`).
- Each forecast override keeps the correction proposed for its period when it was stored, if one
  was proposed (a failed read stores the override without it).
  `GET /api/forecast/overrides/proposals` counts the current overrides: how many had a proposal,
  how many took the proposed quantity, how many moved the same way, and how many have none
  (`backend/app/api/forecast.py`,
  `backend/app/repositories/forecast_override_proposals_postgres_repository.py`).
- The Overview's "Forecast overrides" card shows those counts: how often an override took the
  proposed quantity, how often it moved the same way, and how many overrides had no proposal, with
  a link to Demand (`app/js/overview-overrides.js`).
- Demand signals: known extra demand (a promotion, deal or event) for one item-site and date
  window, added on top of the forecast and counted in the reorder point and the aggregate
  projection. Signals are append-only; a withdrawal is a new row with a reason
  (`backend/app/forecast/signals.py`).
- The Demand view's demand signals section shows skeleton rows, with no text, and is marked busy
  while its read is in flight (`app/js/demand-signals.js`).
- The Demand view's current overrides section shows skeleton rows, with no text, and is marked busy
  while its read is in flight (`app/js/demand-overrides.js`).
- A system setting chooses whether reorder points are built on demand history (the default)
  or on the forecast (`backend/app/forecast/basis.py`, `backend/app/settings/registry.py`).
- Beside that setting, the Settings screen's "Demand basis: history or forecast" card shows which
  basis reorder points use, each basis's error one period ahead once periods have completed, which
  was nearer what sold, and the ten item-sites with the most demand (`app/js/settings-basis.js`).
  It
  also proposes switching to the other basis when that one was nearer by the margin, and over the
  periods, that the two `exceptions.basis_switch_*` settings set, as the Exceptions inbox does in
  a row labelled "Demand basis to review" (`app/js/exceptions.js`).

### Scenarios, aggregate planning and S&OP

- What-if simulation: re-run the reorder recommendation under a different service level (one
  for all, or one per ABC class), demand or lead time and see the change per item-site and in
  money. Simulation writes nothing; lever sets can be saved as named scenarios
  (`backend/app/scenario/simulate.py`, `backend/app/api/scenarios.py`).
- Aggregate projection: monthly projected demand, supply and on-hand by site, with the
  planned orders the recommended policy would place (`backend/app/aggregate/projection.py`).
- In-flight transfers between sites count in the aggregate projection's supply as on-order
  lines promised on the start date: the receiving site gains the units and the sending site
  loses them, with no unit cost or committed spend, until the ERP reads the transfer
  Released, Completed or Canceled (`backend/app/aggregate/projection.py`).
- Projected excess: a month is flagged when its projected or planned on-hand is at least the
  `aggregate.projected_excess_multiple` setting (default 3, read from `GET /api/settings` once per
  activation) times its projected demand; the legend shows the multiple in force
  (`app/js/aggregate.js`).
- Past-due open purchase lines: an open line promised before the projection's start date is counted as
  promised on the start date if its promised date is within 90 days before the start, so it arrives in
  the first month; a line promised more than 90 days before the start is stale and counts for no supply
  (`backend/app/aggregate/projection.py`).
- A failed aggregate projection read, or an answer that is not an array, shows the "Couldn't load the
  projection" line with the read's own message when there is one, and a Retry button that re-fetches
  the current months (`app/js/aggregate.js`).
- Before any load, or on a load that returns no groups, the Aggregate view's body region shows
  the shared empty state alone: its heading "Nothing to project yet", its sentence and its
  link to the Order plan (`app/js/aggregate.js`).
- Spend against a monthly purchase budget, and deferral candidates for over-budget months
  (`backend/app/aggregate/spend.py`, `deferral.py`, `backend/app/api/purchase_budgets.py`).
- Proposed monthly purchase budgets: `GET /api/purchase-budgets/proposals` proposes each month's
  budget as the plan's committed and planned spend plus the `sop.budget_proposal_margin` share
  (5% by default), rounded up to three significant figures, beside the stored budget
  (`backend/app/api/purchase_budgets.py`).
- The Settings screen's Purchasing budget card shows the proposed budgets below the stored rows
  (or the empty note): a margin note and one row per month with the proposed budget and spend;
  an admin's Use button fills the set form with that month and proposed budget without sending
  a request (`app/js/settings-budgets.js`).
- Each budget save records the proposal that stood at that moment, in the append-only
  `purchase_budget_proposals` table, and `GET /api/purchase-budgets/proposals` reports how many
  months were last saved at the proposal, below it or above it
  (`backend/app/api/purchase_budgets.py`).
- The monthly S&OP review: the horizon's demand, supply, planned receipts, projected on-hand
  and spend by month, with forecast accuracy, demand signals and saved scenarios against the
  plan, on one page. An admin signs the month off, and the sign-off stores the figures agreed
  (`backend/app/sop/review.py`, `backend/app/api/sop.py`). The review proposes signing the
  month off when no value figure moved more than a set change since the last sign-off (the
  `sop.signoff_proposal_max_change` setting, 5% by default). The S&OP screen's status card
  shows the proposal, or which value figure moved most since the last sign-off
  (`app/js/sop.js`). When the month is not proposed and the person can sign off, the line ends
  with one short next-step sentence in quiet ink, fitted to the reason given and naming only
  what the screen shows at that moment.
- `GET /api/sop/signoffs/proposals` reports the stored sign-off proposal of the latest sign-off of each
  signed month, counting the months as proposed, not proposed, or without a proposal
  (`backend/app/api/sop.py`).
- The S&OP screen's status card shows how often signed months were signed while proposed: after
  the sign-off proposal line (or where that line would be when there is none), a record line
  reads how many of the sign-offs compared with a proposal were signed while proposed, or that
  none have been compared yet; a failed read or an unusable body leaves the line out
  (`app/js/sop.js`).
- A failed S&OP review read, or an answer that is not an object, shows the "Couldn't load the S&OP
  review" line with the read's own message when there is one, in place of the figures, and a Retry
  button that re-reads the review (`app/js/sop.js`).
- Aggregate and Scenario redraw through `Shared.placeKeeper`, keeping focus (including caret) and
  scroll positions across rebuilds; a release preview for another month starts at its top
  (`app/js/aggregate.js`, `app/js/scenario.js`).

### Supply planning

- The order plan: which item-sites are due for an order within a horizon (7 days by default),
  from which supplier and by when, each quantity fitted to the supplier's minimum, lot size and
  maximum with the arithmetic shown (`backend/app/api/supply_plan.py`,
  `backend/app/supply/terms.py`). Supplier ordering terms are read from both ERPs.
- When an item has terms from more than one supplier, the plan buys from a lower-risk one and
  says why (a setting, on by default).
- The `supply_plan.plan_buffers_by_signal` setting (on by default) plans each item-site that has
  a DDMRP buffer from its buffer's order signal instead of its reorder point, and each plan line
  carries a `source` of `buffer` or `reorder_point` (`backend/app/api/supply_plan.py`,
  `backend/app/settings/registry.py`).
- Supplier order minimums: an admin stores a minimum order value per supplier, the plan's
  supplier groups carry the minimum and the shortfall, and a read-only route suggests top-ups
  from the lines due next (`backend/app/api/supplier_order_minimums.py`,
  `GET /api/supply-plan/top-ups`).
- Each top-up supplier entry also carries a `suggestion` (`wait`, `add_top_ups` or `order_anyway`) and a
  `suggestion_reason` explaining it, naming the first line that must be ordered within the
  `exceptions.order_minimum_due_days` setting when one does (`backend/app/api/supply_plan.py`).
- The order plan screen shows a supplier's minimum when present, a below-minimum badge, and
  the suggested top-ups for supplier groups that are short (`app/js/orders.js`,
  `app/js/orders-topups.js`).
- The order plan screen's suggested-top-ups section shows a suggestion line, right after the
  section's heading and before its table, for a short supplier group whose top-ups entry carries
  a `suggestion` of `wait`, `add_top_ups` or `order_anyway` and a `suggestion_reason`:
  "Suggested: Wait.", "Suggested: Add the top-ups." or "Suggested: Order anyway." followed by the
  reason, as text (`app/js/orders-topups.js`).
- The order plan screen marks a plan line whose `source` is `buffer` with a small "Buffer" badge in its Item
  and Site cell, titled "Planned from its DDMRP buffer's order signal" (`app/js/orders.js`).
- For an admin, the order plan screen shows a checkbox on each suggested top-up row and a
  running line showing whether the chosen top-ups meet the minimum; the release preview sends
  the ticked top-ups, and the confirm sends that preview's body with `confirm: true` added; a
  tick change or a horizon change closes the preview without a request (`app/js/orders.js`,
  `app/js/orders-topups.js`).
- Transfer suggestions: where one site holds more of an item than it needs and another site of
  the same ERP is short, move the stock before buying (`backend/app/supply/transfers.py`).
- A further transfer between the same two sites on the same day is planned under the next free numbered
  origin tag
  (`(2)`, then `(3)` and so on), and a confirm whose planned tag has been taken in the meantime is refused
  with
  409 naming the holding transfers (`backend/app/supply/transfer_release.py`,
  `backend/app/api/supply_plan.py`).
- While a transfer-suggestions read is out, the order plan screen's transfer-suggestions section
  shows skeleton rows in the answer's place and carries `aria-busy="true"` (`app/js/orders-transfers.js`).
- When a suggested-top-ups or transfer-suggestions read fails or its answer is malformed, the
  order plan screen shows the read's message, when there is one, and a Retry button that sends
  that read again (`app/js/orders-topups.js`, `app/js/orders-transfers.js`).

### DDMRP buffers

- An admin designates the buffered item-sites. Buffer zones come from average daily usage and
  lead time, with the buffer factors as settings; the plan gives each buffer's net flow, order
  signal and on-hand alert, counting qualified demand from open sales orders
  (`backend/app/ddmrp/`, `backend/app/api/ddmrp.py`).
- The plan's open supply also counts in-flight release units not yet in the feed and in-flight
  transfer units, with notes when either is present (`backend/app/ddmrp/plan.py`).
- Suggested buffer candidates, planned adjustment factors for seasonal or promotional ramps,
  and each buffer's time in each zone from a daily status snapshot.
- Proposed DDMRP adjustment factors for forecast periods whose forecast daily demand differs
  from a buffer's average daily usage by the `ddmrp.adjustment_proposal_threshold` share,
  read-only (`GET /api/ddmrp/adjustments/proposals`, `backend/app/api/ddmrp.py`). A period whose forecast AIERP proposes to correct counts with the proposed quantity. The Buffers
  screen shows them in the Planned adjustments section, and an admin can use one to fill the
  add form without sending a request (`app/js/buffers-adjustments.js`). When `uncorrected_daily` is a number, the line
  and the note a Use types show the forecast as corrected from that figure, rounded to one decimal, and when it is null
  or missing they read as before.
- While an adjustment's add or delete is out, the Planned adjustments add form's six fields,
  its Add adjustment button, each stored line's Delete button, and each proposal's Use button
  are disabled, and a Use that still arrives types nothing in
  (`app/js/buffers-adjustments.js`).
- Every store of `POST /api/ddmrp/adjustments` appends one append-only row of
  `ddmrp_adjustment_proposals` beside the adjustment, with the `proposed_factor` and
  `threshold` from the proposals read for that window, and `GET /api/ddmrp/adjustments/record`
  (any signed-in user) reports how many saved adjustments took, fell below, or went above that
  proposal (`backend/app/api/ddmrp.py`,
  `backend/migrations/versions/0053_ddmrp_adjustment_proposals.py`).
- The Buffers screen's Planned adjustments section shows that record after the proposals block
  (or where it would be) and before the add form: how many of the saved adjustments where a
  factor was proposed took it, with how many fell below or went above it, or that none have
  been saved where a factor was proposed yet; a failed or unusable read leaves the line out
  (`app/js/buffers-adjustments.js`).
- The Buffers screen's Add buffer and Planned adjustments add forms keep their typed values in
  state across redraws, so a rebuild before saving re-types them; a successful add clears the
  Add buffer form (`app/js/buffers.js`, `app/js/buffers-adjustments.js`).
- The Buffers view keeps the scroll region's top and the table region's sideways scroll, and
  the focused control's name and a text field's caret, across redraws; a pressed filter chip
  moves the region back to its top, and sign-out forgets the place (`app/js/buffers.js`).
- An address naming an item-site (`#/buffers?item=…&site=…`) marks its row with `is-asked`
  and `aria-current="true"` and centres it in the scroll region once, giving way to "All" when
  a chip hides it; when it is neither in the table nor among the unsized buffers, a note
  stands between the toolbar and the table, and opening without one clears the mark and the
  note (`app/js/buffers.js`).
- When the Buffers main list fails to load, the failed list shows the failed read's message
  where there is one, with the plan's failure when the plan read failed and the zones'
  otherwise, and a Retry (`app/js/buffers.js`).
- Each of the Buffers view's three sections shows a failed load as its section line with the
  failed read's message where there is one, and a Retry that sends only that section's read
  again (`app/js/buffers-candidates.js`, `app/js/buffers-adjustments.js`,
  `app/js/buffers-performance.js`).
- When nothing is designated, the Buffers table region shows the shared empty state, headed
  "No buffers yet", with an admin sentence for an admin and a non-admin sentence otherwise,
  and no link (`app/js/buffers.js`).
- Each buffer row's zone tops line spells out TOR, TOY and TOG on hover as "Top of red", "Top of yellow"
  and "Top of green" in dotted-underlined abbreviations with the help cursor, keeping the numbers
  outside and the line's text unchanged (`app/js/buffers.js`, `app/css/buffers.css`).
- The Buffers table's Net flow, Order, On hand and Priority heads and cells align right, while
  the Item and Site, Zones and Zone heads and cells stay at the left; a badge in a figure cell
  takes a common width, centred, so the on-hand figures end at the same place in every row
  (`app/js/buffers.js`, `app/css/buffers.css`).

### Exceptions

- One triage list of what needs attention today, each row with a severity, one sentence of
  detail and the screen that explains it: DDMRP buffers, stockout risk, expedite lines,
  forecast bias, releases and transfers that failed or are still waiting in the ERP, failed
  parameter pushes, a missing S&OP sign-off, ERP code clashes, currency mismatches, cross-ERP
  opportunities, high-risk suppliers, sole-source items short of stock, orders below a
  supplier's minimum, standing grant runs that failed, sent nothing, held documents back,
  failed to release some documents, or have not run recently, and a demand basis to review
  when the demand basis not in use was nearer what sold one period ahead. A source that fails
  never hides the others. The list records the day
  each exception was first seen, and an admin can acknowledge or snooze one; with
  `include_proposal=true`, a row can carry a `proposal` naming the current stockout decision
  that already answers it, or null when nothing answers it (`backend/app/api/exceptions.py`).
- A failed parameter push row carries the stored row's item and site codes, and its detail
  adds the requested reorder point and max when stored, followed by a fixed phrase for the
  failure — `writer_error` when no phrase fits — never the stored error.
- When a row has an Open link, it opens the row's screen; for a view that is exactly
  `#/demand`, `#/buffers` or `#/expedite`, the link adds `?item=<code>&site=<code>` with
  the row's percent-encoded item and site codes, when both are non-empty; for a Work queue
  view without an item parameter, the link adds the row's percent-encoded item and site
  codes, when both are non-empty, so the queue selects the row. Every other view keeps its
  link as it is.
- While the newest `GET /api/erp-sources` answer names two or more ERPs, rows whose item and
  site codes are both non-empty and whose item-site is listed with a source show the ERP's
  label on the row's CODE · SITE line, beside the codes while both fit and beneath them
  otherwise, and the toolbar's ERP filter narrows the list client-side with the
  Signal filter and "New only"; otherwise the screen shows no tag or filter.
- The toolbar's Find box, after the Signal filter and the ERP filter (when shown) and before
  Refresh, narrows the list client-side at every keystroke, keeping focus and caret in the
  box, by item code, site code, Signal words or detail, trimmed and case-insensitive,
  combining with "New only", the Signal filter and the ERP filter; a combination with no
  rows shows "No exceptions match these filters." ("Nothing new today." remains for
  "New only" alone with the box empty), the text persists through Refresh and "Show snoozed",
  is cleared on reset, and a new find returns the table to its top.
- The Signal column shows a row's title as text for a kind the kind map does not name,
  and the Signal filter labels each such kind by the title of its first row; both fall
  back to the raw kind only when the title is missing, empty, or has no text.
- The words of a signal stay whole, however wide the detail wants to be.
- When the list read fails or answers something that is not a list of rows, the screen shows
  a load-error block in place of the table, with the couldn't-load line, the read's message
  when there is one, and a Retry button that re-reads the list.
- A forecast bias row measures the item-site's effective forecast one period ahead over its
  latest forecast periods, at least 30 days apart (6 by default, the system setting
  `exceptions.forecast_bias_periods`), and its detail counts those periods
  (`backend/app/api/exceptions.py`, `backend/app/forecast/accuracy.py`).
- The Exceptions screen asks for the proposal in its list fetches and shows the answer under
  the row's detail when the proposal has a reason.
- An unacknowledged row that shows the answer reads "Answered" in Status, followed by
  `· snoozed until <date>` when snoozed, and the table lists rows without an answer first and
  answered rows after them, each group in the answer's order after filtering.
- Each accepted acknowledgement or snooze appends one row to an append-only event history
  with the proposal the list answered for the row at that moment, and
  `GET /api/exceptions/proposals` counts the stored events by kind, snooze and proposal
  (`backend/app/api/exceptions.py`,
  `backend/app/repositories/exception_ack_events_postgres_repository.py`). Storing the event is
  best effort: a failed write logs a warning and never fails or undoes the acknowledgement, so
  the counts can fall short. A failed read of the history answers the standard 500 error.
- The Overview's Exceptions today card shows for how many of those acknowledgements AISCP had
  proposed the answer, as a count and a percentage, or that none are measured yet. A failed
  read leaves that line out (`app/js/overview-exceptions.js`).
- When the list redraws, the table keeps its scroll position while the list's filters stay the
  same and returns keyboard focus to the control or row that had it, without scrolling, unless
  the user has moved it elsewhere.
- At 1000 px and below, each row stands as a card — severity and signal, codes, detail,
  detected date and status, then Open and actions — with the column heads visually hidden
  but still available to screen readers, Open and action controls at least `--target-min`
  high, and no sideways scrolling.

### Suppliers

- Delivery performance per supplier: on-time rate against real promises, lateness and
  lead-time spread (`backend/app/recommend/supplier_performance.py`).
- The expedite list: open purchase lines that are late or due after the item runs out, ranked
  by urgency (`backend/app/recommend/expedite.py`).
- An Odoo open purchase line stored with its order's number is listed by that number with
  `order_type` `purchase`, keeping the line number from its business key; a line without a
  stored number falls back to its business key (`backend/app/recommend/expedite.py`).
- The expedite screen has a Request column with a Draft request button that opens a read-only panel holding a plain-text request and a Copy button; the draft sends no request (`app/js/expedite.js`).
- On the expedite screen, a line whose `order_type` is exactly `purchase` shows its order number
  alone in the Order cell and as `Order: <order_nbr>` in the draft, with the item code added to the
  Draft request button's accessible name and the draft heading to tell lines of one order apart
  (`app/js/expedite.js`).
- The expedite screen shows an empty state with an Open Releases link when no open purchase line is
  late or due after its item runs out, and the selected chip's note when the list has lines but none
  under that chip (`app/js/expedite.js`).
- The expedite screen's Promised cell shows an expected date beneath the promised date when the
  promise is the ERP default and the answer carries an expected date; the note is the date lateness
  is counted from (`app/js/expedite.js`).
- An address naming an item-site (`#/expedite?item=…&site=…`) marks every line of it with
  `is-asked` and `aria-current="true"`, centres its first line in the table region when the table
  is drawn and gives way to "All" when a chip hides them; when the answer holds lines but none
  of them, the line above the table says so (`app/js/expedite.js`).
- A risk rating per supplier (High, Medium or Low) from late deliveries, variable lead times
  and sole sourcing, with the thresholds as settings
  (`backend/app/recommend/supplier_risk.py`).
- Second sources for each sole-source item: other suppliers with terms for it, suppliers of
  similar items, and the stock to hold until another supplier could deliver
  (`backend/app/recommend/second_source.py`).
- An Order minimums section on the Suppliers screen lets an admin store, change and remove a
  supplier's minimum order value, and lists the stored minimums by supplier, source, amount
  and last update (`app/js/suppliers-minimums.js`).
- Failed reads or malformed answers for supplier performance, order minimums, or the
  suppliers list in the Order minimums form show a load-error line, with the read's own
  message when there is one and a Retry button that re-reads that data
  (`app/js/suppliers.js`, `app/js/suppliers-minimums.js`).
- The Suppliers screen shows all five sections in one scrolling column, with the window select
  pinned at the top and the performance table scrolling inside its region.
- On the Suppliers screen, when an On time figure leaves receipts out, a note beneath it says how
  many were left out and why — promised on or before the order day, or with no usable promised date
  as the residual after that count — with no note when every receipt counts, the figure reads "No
  promised dates", or the counts do not add up, leaving the figure and its column width unchanged
  (`app/js/suppliers.js`).
- On the Suppliers screen, the figure heads and cells under them sit right: Receipts, Late, Avg days
  late, Max days late, Avg lead time (d) and P90 lead time (d) in the performance table, On time and
  Lead-time variation in the risk table, Minimum in the order minimums table, and Minimum, Lot size,
  Maximum and Lead time (d) in the terms table; the other heads and cells, including every column of
  the second-sources table, stay left (`app/css/suppliers.css`).

### Several ERPs

- Every recommendation names the ERP it came from, and the Work queue tags and filters its
  rows by ERP. When two ERPs report the same item at the same site, the first one keeps it,
  the other's rows are not loaded, and the clash is recorded (`backend/app/sync/clashes.py`).
- Suggested matches of the same item across ERPs, by the same code or the same description,
  which an admin confirms as ERP code mappings (`backend/app/recommend/item_matching.py`).
- Matched items compared side by side, flagging an item short in one ERP while the other holds
  excess, with the units that could move (`backend/app/recommend/cross_erp.py`). AISCP does
  not move stock between ERPs.
- The currency each ERP reports in, checked against a reporting-currency setting. AISCP does
  not convert currencies (`backend/app/api/erp_currencies.py`).

### Acting in the ERP

- Release a month's planned orders, or a supplier's order-plan lines, to Acumatica as purchase
  orders on hold, one per site and supplier: preview first, then an admin confirms; releases
  are idempotent by origin — one origin key stands for one order, and what the plan still
  needs goes out under the next free key, also after a canceled order; a confirm whose answer
  was lost finds its order under its key and reports "Already in ERP", refused when the plan
  has changed since that attempt or another release took its key in between; an order whose
  answer was lost is looked up by its tag and counts as released once it is found — and every one
  is recorded in an audit table
  (`backend/app/aggregate/release.py`, `backend/app/supply/release.py`). A supplier's
  order-plan release can name at most 200 top-up entries as sent from the top-up suggestions for the
  named suppliers; each held top-up is added to its site and supplier group, creating that
  group when the supplier has no due line there, and one the suggestions do not hold is listed
  as unreleasable.
- Order-plan release lines record their source — `buffer`, `reorder_point`, or `top_up` — in the preview,
  stored row and audit; the Acumatica order lines, aggregate release lines and rows stored before the field
  omit it.
- Release tracking: where each released order stands in the ERP (open, late, awaiting
  approval, partly received, received, cancelled, missing), with lateness judged by the
  expected date (`backend/app/aggregate/tracking.py`). When Acumatica cannot be read, it falls back to each
  order's last stored read-back, or the order as sent if never read back, and marks the answer with
  `erp_error` and `checked_at`; a successful read is stored for the next fallback.
- When the releases answer carries a non-empty `erp_error`, the Releases screen shows a stored-orders line
  above the table or empty state, with the last-read time in UTC when present, and a read note beneath a
  changeable order's state when it was last read on another day or not read yet; the Overview's Released
  orders card ends with a stored note, also when there are no orders (`app/js/releases.js`,
  `app/js/overview.js`).
- The Released cell on the Releases screen reads an order released by `standing-grant:<id>`
  (with `<id>` one or more digits) as `by standing grant #<id>` (`app/js/releases.js`).
- The Releases screen marks a release line whose `source` is exactly `buffer` with a small "Buffer" badge in
  its Item cell, titled "Ordered on its DDMRP buffer's order signal" (`app/js/releases.js`).
- The Releases screen shows the shared empty state when the answer has no orders at all, whichever chip is
  selected: its heading, sentence and a link to the Order plan; with orders but the selected chip matching
  none, it shows the chip's note (`app/js/releases.js`).
- Release chosen transfer suggestions to Acumatica as transfer orders on hold, with the same
  preview, confirm and audit; their status is read back from Acumatica
  (`backend/app/supply/transfer_release.py`). A further transfer between the same two sites on the same
  day is planned under the next free numbered origin tag (`(2)`, then `(3)` and so on), and a confirm
  whose planned tag has become taken is refused with 409 naming the holding transfer, recorded as
  `skipped` by a standing-grant run.
- Push accepted reorder points, DDMRP buffer levels and excess stops (reorder point and max
  quantity 0) into the ERP that owns the item-site
  (Acumatica item-warehouse settings or Odoo reorder rules): preview first, then an admin
  confirms; every write is read back and audited (`backend/app/api/parameter_writeback.py`).
- The writeback record, open to any signed-in user, measures what the confirm pushed and what the
  ERPs kept: for each item-site's latest counted push, how many were read back and unchanged,
  by reorder-point, buffer and excess kinds (`GET /api/parameter-writeback/record`,
  `backend/app/recommend/push_record.py`).
- The Push to ERP screen shows the writeback record directly after the bar and before the outstanding pane,
  with a line for each kind that has pushed values; the block is absent while the read is out, after a
  failed or malformed read, or when no kind has a line (`app/js/writeback.js`).
- The Push to ERP screen keeps in its selection only previously selected rows that are writable in the
  latest preview answer;
  a 403 keeps the selection, while any other push failure reads the preview, history and record again
  (`app/js/writeback.js`).
- The Push to ERP screen keeps both tables' places and the keyboard focus across redraws, and shows what a
  push asked for in its confirmation and history, with "asked for" reorder points for failed or pending
  pushes and a "No answer yet" badge for `pending` (`app/js/writeback.js`).
- The Push to ERP screen's Select column head, for an admin with at least one writable row, holds a
  select-all checkbox that selects or clears every writable row, and the Push button reads
  "Push <n> selected to ERP" when n rows are selected (`app/js/writeback.js`).
- Draft a single purchase order in Odoo from the Work queue: preview first, then an admin
  confirms; a reused order in `draft`, `sent` or `to approve` state, alone or merged with
  other tags, must hold what is confirmed — it must have exactly one line of the item, with
  the confirm's supplier and quantity (within 0.005), lines of other items not mattering —
  otherwise the confirm answers 409 naming the order and its state and creates nothing; a
  preview returns a single such order under `existing` without checking its lines, and a
  preview or confirm with several such orders answers 409 naming them; every confirmed
  action is audited (`backend/app/api/replenishment_actions.py`).
- ERP code mappings translate AISCP item, site and vendor codes to Odoo codes
  (`backend/app/api/erp_mappings.py`).
- Standing grants: an admin creates or revokes a standing grant for `order_plan_release` or
  `transfer_release`, with per-document and daily value and data-age limits; a system switch
  can stop standing-grant writes. The Releases screen has a standing-grants section that shows
  the standing grants and their runs to every signed-in user, and an admin creates and revokes
  grants there. A standing-grant run of the order plan sends the due lines
  to Acumatica on hold under the grant, within its limits and a horizon-days setting, and a
  standing-grant run of transfers sends the transfer suggestions to Acumatica on hold under
  the grant, within its limits, and each run is recorded in `standing_grant_runs`
  (`backend/app/api/erp_standing_grants.py`, `backend/app/supply/standing_release.py`,
  `backend/app/settings/registry.py`). After the confirm answers, a run records what went out:
  a chosen group counts as sent when the outcome the confirm leaves on it is `created` or
  `exists` (for transfers, an `exists` carrying the stale-lines error does not), every other
  group goes into `left_out` with the reason `release_error`, a run whose chosen groups all
  failed records `failed` with the first failure's error, and otherwise it records `released`
  with the sent groups' count and value. Any signed-in user can read the stored runs, newest
  first, with an optional process filter and limit (`GET /api/standing-grants/runs`), and the
  record of the runs per process (`GET /api/standing-grants/record`): how many runs there
  were, how many sent everything that was due, the counts by outcome, the documents and value
  sent, and what the latest run held back. The
  order-plan run leaves out a group holding a line whose unit cost is not above 0, with the
  reason `no_value`, before its limits. The transfer run leaves out a group holding a
  suggestion whose value is null or not above 0, with the reason `no_value`, before its
  limits and reducing no allowance, and its left-out value is the summed value of its
  suggestions above 0.
- The Overview's Standing grants card shows, for the order-plan and transfer standing grants, how many runs
  sent everything that was due and what the last run held back for a person, when the read succeeds; a
  failed read or no usable entry removes the card (`app/js/overview-grants.js`).
- Writes to either ERP are off unless switched on for the instance (`ACUMATICA_ALLOW_WRITES`,
  `ODOO_ALLOW_WRITES`).

### Guidance

- AISCP holds the guidance it is built under, published whole by an admin
  (`PUT /api/guidance`) or by the deployment (`python -m app.guidance_publish`). Every version
  is kept, and any signed-in user can read the current guidance, an item's history and what a
  stamp names (`backend/app/api/guidance.py`, `backend/app/guidance_publish.py`).

### Data and operations

- Feed status: when each feed table was last synced and the latest demand date
  (`backend/app/feed/status.py`).
- An OData v4 feed for Excel and other machine consumers (see "API surface").
- Settings at system (admin) and personal scope, with every change on an append-only trail
  (`backend/app/settings/registry.py`).
- A database connection pool checkout waits at most `DB_POOL_TIMEOUT` seconds (30 when unset) for a free
  connection; a request that waits it out answers 503 with `Retry-After: 5` (`backend/app/db/connection.py`,
  `backend/app/main.py`).

## Where the data comes from

AISCP keeps its own PostgreSQL read model: items, item-sites, demand events, lead-time
observations, on hand, open purchase and sales lines, suppliers, supplier ordering terms and
the currencies each ERP reports in. A sync fills it, reading every source first and writing
only after all reads succeed, so a failed read never leaves a half-written sync. Each row
records the ERP it came from, and an item-site one ERP already holds is never overwritten by
another (`backend/app/sync/clashes.py`).

- **Acumatica, through AIDW.** [AIDW](https://github.com/vtggit/AIDW) ingests the ERP over
  OData and serves it as an OData feed. AISCP reads that feed
  (`backend/app/feed/aidw_client.py`) and maps nine of the ERP's entity sets into its read
  model (`backend/app/sync/acumatica.py`). The ERP fields used are documented in
  [docs/FEED-ENTITIES.md](docs/FEED-ENTITIES.md).
- **Odoo.** A direct connector reads item-sites with their reorder rules, on hand, demand,
  receipts and open purchase and sales lines, and, where Odoo allows it, supplier terms,
  product names and company currencies (`backend/app/feed/odoo_client.py`,
  `backend/app/sync/odoo.py`). An order line counts as open when it has a stock move still to be done: for a purchase line, one whose destination is not a supplier location (a return to the supplier does not count, and the move's source is not asked, so a receipt from a transit location counts); for a sales line, one that is neither a return from the customer nor a delivery straight from the supplier (the destination need not be a customer location, so a first step ending inside the warehouse and goods passing through count). After each sync, open lines from an older snapshot that the sync did not return are written back with zero open units at the new snapshot, so they no longer count as open supply or demand. The sync also reconciles sold-out pairs — those stored or named by a demand, receipt, purchase or sales row but with no stock record — by reading them back from Odoo and storing them with zero on hand. The sync reads Odoo 18, 19 and 20, and a draft purchase order can be created on each of them.
  The connector can also read released purchase orders (`read_released_orders`) by origin tag and order number,
  reporting their current status, hold, dates and lines in at most seven read-only reads.
  A purchase order counts from the day it was confirmed (`date_approve`), not from its order deadline (`date_order`); an order with no confirmation day counts from its order deadline.
  A delivery was on time when it came by the promised date of its order line, or before Odoo 20 by the planned date.
  A product whose `default_code` is longer than 64 characters is left out of the sync, as a product with no code is, and a negative cost or delivery time is read as unknown (null).
- **Acumatica, directly.** Releases, release tracking, transfer orders and their status, the
  parameter write-back and the ledger currencies talk to Acumatica's own entity and OData
  APIs (`backend/app/feed/acumatica_client.py`, `backend/app/sync/currencies.py`).

The sync runners are Python functions (`run_sync`), and so are the jobs that follow a sync:
the Acumatica currency read, the transfer-order status refresh
(`backend/app/supply/transfer_release.py`), and the daily captures of the forecast snapshot,
the DDMRP status snapshot and the exceptions' first-seen dates. The repository does not ship
a scheduler or command-line entry point for them; scheduling is done by the deployment.

## The planner screen

A static single-page app in `app/` (plain HTML, CSS and JavaScript, served by nginx). The
views are:

- **Overview**: value tiles, the three decision lists, released orders, value by ABC class,
  today's exceptions, this week's supply plan, how often forecast overrides follow the proposed
  corrections, and the decisions that need attention, largest money first.
- **Exceptions**: the triage list across every planning signal, with the answer under each
  row's detail when the item-site has already answered it, a row's ERP tag when its
  item-site has a source, an ERP filter when there is more than one ERP, and acknowledge
  and snooze for an admin. A redraw keeps the table's scroll position for the same list
  filters, starts it at the top for another set, and restores the focused control,
  including a text field's caret, or a row, without scrolling.
- **Work queue**: the reorder-point, excess and stockout lists with a detail pane to record
  a decision, each row's ERP and an ERP filter when there is more than one ERP, CSV
  downloads, and the Odoo draft purchase order action. A search box narrows the list as typed
  to rows whose item, site or description contains the text, together with the filters in
  force, without re-reading the lists or changing the selection, and the search text persists
  across tab and ERP filter changes; Up and Down on a focused row step to the previous or
  next row and open it, keeping it in sight, and keep their native behaviour in the search
  box. The rows show whole codes and
  figures, and the history names the decider. A queue whose lists are more than
  five minutes old re-reads them when it is shown again, unless a load, save, or decision
  form is active. A re-read that lands after a decision save or while a decision form is
  open is dropped. A re-render keeps the list and detail pane scroll positions when the
  same list or row is still shown, and restores the focused control, including a text
  field's caret, when it can be found, without scrolling if it is still enabled. Opening
  Dismiss or Snooze focuses the reason field or chosen duration and scrolls the form into
  view, Cancel returns focus to the opening button, a stored decision moves focus to the
  decided row and a refused one back to the sending button when nothing else has focus,
  and a linked row is centred in the list, clearing a search and
  resetting the ERP filter to All ERPs when either would hide it. An empty list says why it is
  empty: no rows,
  no rows from the chosen ERP, no matching rows, nothing to decide
  (with a link to the Decision log), or no decisions yet. An accepted excess decision with
  `decision_applied` exactly `true` reads
  'Applied · ' and its action, with a note in its detail that the ERP no longer buys the item
  for the site; deciding the row again starts it as not applied.
  When a download ends, successfully or with a failure, focus returns to its starting button
  unless another control has focus.
- **Demand**: the forecast list, history and forecast chart, method and accuracy, the proposed
  correction, overrides, demand signals, and the empirical reorder point of intermittent and
  lumpy item-sites. Forecast methods are named in plain words — Average, Simple smoothing,
  Damped trend, Seasonal and Irregular demand — with an em dash when no method is set, and
  an unknown method shown as given.
- **Scenario**: the what-if levers, per-class service levels and saved scenarios.
- **Aggregate**: the monthly projection by site, spend against budget, deferral candidates,
  and the release of planned orders to the ERP.
- **S&OP**: the monthly review, its sign-off, past sign-offs and what moved since the last
  one, saved scenarios against the plan, and the demand signals.
- **Across ERPs**: matched items side by side in each ERP, the short-here, excess-there
  opportunities and the currency each ERP reports in. With no matched rows it shows the
  shared empty state alone, with a link to Settings to set up the ERP code mappings.
- **Order plan**: what to order, from whom and by when, with supplier risk badges, supplier
  minimums and below-minimum badges, suggested top-ups, with an admin's chosen top-ups
  included in the release, a release per supplier, transfer suggestions and their release,
  and a CSV download. The Why column and CSV give a plain-words explanation of a purchase
  line's quantity when one can be built from its arithmetic — what set it, each fitting
  step that changed it and the final quantity, with thousands separators.
- **Releases**: where each order released to the ERP stands, and the released transfer
  orders.
- **Suppliers**: delivery performance, the risk rating with the items each supplier alone
  supplies, second sources, each supplier's ordering terms, and the order minimums, which an
  admin stores, changes and removes there.
- **Expedite**: open purchase lines that are late or will arrive after the item runs out.
- **Push to ERP**: accepted reorder points and buffer levels the ERP does not hold yet, the
  push, and the history of every write. A redraw keeps both tables' scroll positions and the
  focused control, the confirmation names the reorder point and max for the selected
  item-sites, and the history shows the requested reorder point, when one was requested, for
  failed or unanswered pushes, with pending shown as "No answer yet".
- **Buffers**: the DDMRP buffers with their zones, net flow, order signals and on-hand alerts,
  suggested buffers, planned adjustments with proposed adjustment factors an admin can use to
  fill the add form, how often admins save a proposed adjustment factor, and buffer
  performance; the Add buffer and planned adjustment forms keep their typed values across
  rebuilds. The Net flow, Order, On hand and Priority figure columns align right, and the
  on-hand figures line up across rows. The zone tops line spells out TOR, TOY and TOG on hover.
  A redraw keeps the scroll
  positions and the focused control, including a text
  field's caret, with a pressed filter chip moving the table to the top and sign-out
  resetting the place. A failed main-list load shows the server's message, when there is one,
  with Retry. A failed load in the suggested buffers, planned adjustments, or buffer
  performance section shows the server's message, when there is one, with Retry. With nothing
  designated it shows the shared empty state alone, with no link.
  A proposal with a numeric uncorrected forecast shows it as corrected from that figure, in its
  line and in the note its Use button types.
- **Decision log**: every recorded decision across the three lists, newest first, with an
  Outcome column and, when there are rows, a find box that narrows the table as typed by
  list, item, site, decision, outcome or decider, without re-reading the lists, and shows
  a "No decisions match" block when nothing matches.
- **Settings**: system and personal settings, ERP code mappings with suggested matches,
  purchase budgets, the intermittent and lumpy items with their adoption, and the cost of
  each service level.
- **Guidance**: the guidance AISCP is built under, by type and area, with each item's history
  and a find box that also looks up a stamp.

Aggregate, Across ERPs, Guidance and Scenario preserve focus, including a text field's caret, and scroll positions across rebuilds, hold focus for a disabled or placeholder control until a later redraw, reset only the affected list when its key changes, and hand the keyboard to the relevant control after actions such as confirming a release or deleting a saved scenario.

The Work queue and Decision log say when a list is cut at 1,000 rows.

The sidebar says when the feed last synced, and the header the date the data runs through
(`app/js/feedstatus.js`).

Sign-in uses an OpenID Connect provider such as Keycloak, with the authorization-code flow
and PKCE (`app/js/auth.js`). In development mode the screen asks for a development token
instead. When a user-started call is refused with 401, the page first tries to renew the
sign-in with the refresh token and, if that succeeds, retries the call once. The page keeps the stored token's expiry from `expires_in` in memory and, before a non-background call is first sent, renews the sign-in when under 30,000 milliseconds remain. A production
sign-in stores the address before leaving for the identity provider and restores it, query
and all, only after the callback's state and code exchange succeed, reloads keep the whole
address, and sign-out cuts it back to the screen so the next sign-in starts on the Overview.
The design is
specified in [docs/design/planner-screen.md](docs/design/planner-screen.md).

## API surface

Every `/api` route except the health probe and the sign-in configuration needs a Bearer
token (`backend/app/main.py`). Reads are open to any signed-in user, except the audit lists of
releases, transfer releases and draft purchase orders, which need the `admin` role. These
changes need the `admin` role too: recording decisions, forecast overrides and
snapshots, demand signals, system settings, purchase budgets, ERP code mappings, supplier
order minimums, DDMRP buffers and adjustments, empirical adoptions, exception
acknowledgements, S&OP sign-offs, publishing guidance, inventory-item changes, and confirming
any write to an ERP. Personal settings and saved scenarios are open to any signed-in user.

| Group | Prefix |
|---|---|
| Health | `/api/health` |
| Sign-in | `/api/auth` |
| Read model | `/api/inventory-items`, `/api/item-sites`, `/api/demand-events`, `/api/lead-time-observations`, `/api/on-hand`, `/api/suppliers`, `/api/supplier-terms` |
| Statistics | `/api/demand-stats`, `/api/lead-time-stats`, `/api/abc` |
| Recommendations | `/api/recommendations` (also the planning sheet and the intermittent impact), `/api/drift`, `/api/recommendation-changes`, `/api/excess`, `/api/stockout`, `/api/empirical-adoptions`, `/api/service-levels` |
| Decisions | `/api/drift/decisions`, `/api/drift/decisions/acceptance`, `/api/excess/decisions`, `/api/excess/proposals`, `/api/stockout/decisions`, `/api/stockout/proposals`, `/api/decisions/summary` |
| Forecast | `/api/forecast` (forecasts, snapshots, accuracy, overrides), `/api/demand-signals` |
| Scenarios | `/api/scenarios` |
| Aggregate | `/api/aggregate` (projection, spend, deferrals, release, release audit, releases) |
| S&OP | `/api/sop` (review, scenarios, sign-offs, sign-off proposal stats) |
| Purchase budgets | `/api/purchase-budgets` (also the proposals) |
| Supply plan | `/api/supply-plan` (plan, summary, top-ups, release, transfers, transfer release and its audit), `/api/supplier-order-minimums` |
| Suppliers | `/api/suppliers/performance`, `/api/supplier-risk`, `/api/second-sources`, `/api/expedite` |
| DDMRP | `/api/ddmrp` (buffers, zones, plan, candidates, adjustments, adjustment proposals, adjustment record, performance) |
| Exceptions | `/api/exceptions` (the list, acknowledgements and proposal counts) |
| Several ERPs | `/api/erp-sources`, `/api/erp-mappings` (with suggested matches), `/api/cross-erp/items`, `/api/erp-currencies` |
| ERP actions | `/api/replenishment/actions/draft-po`, `/api/parameter-writeback` (preview, confirm, history, record) |
| Settings | `/api/settings` |
| Guidance | `/api/guidance` (current guidance, item history, stamps) |
| Feed status | `/api/feed/status` |
| OData | `/odata` |

The OData feed publishes eight read-only entity sets (Drift, Excess, Stockout, Changes,
Decisions, ExcessDecisions, StockoutDecisions, Forecast) with `$filter`, `$orderby`, `$top`
and `$skip`. It uses its own HTTP Basic machine credential, not a user token
(`backend/app/api/odata.py`). To open it in Excel or Power BI, choose Get Data, then
OData feed, enter the page's own address with `/odata/` after it, and sign in with the
machine credential as Basic.

The full schema is committed as [backend/openapi.json](backend/openapi.json).

## Running it

The repository ships two container images and no compose file:

- `backend/Dockerfile`: the API. Its entrypoint, `backend/start.sh`, waits for PostgreSQL,
  runs `alembic upgrade head`, then starts uvicorn on port 9000.
- `app/Dockerfile`: the planner screen on nginx, port 8080. `app/nginx.conf` proxies
  `/api/` to a host named `backend`, so the two containers must share a network where the
  API is reachable under that name.

To run the backend without containers, against a PostgreSQL you provide:

```
cd backend
pip install -r requirements.txt -c constraints.txt
alembic upgrade head
uvicorn app.main:app
```

Configuration comes from environment variables. Set values for your own environment; none
are committed.

- **Database:** `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`.
- **Sign-in:** `AUTH_MODE` (`development` or `production`; unset or empty accepts no
  token), `AUTH_DEV_TOKEN`,
  `AUTH_DEV_ROLES`, `AUTH_ENABLED`, `AUTH_ISSUER`, `AUTH_CLIENT_ID`, `AUTH_AUDIENCE`,
  `AUTH_JWKS_URL`, `AUTH_ALGORITHMS`, `AUTH_JWKS_CACHE_TTL`, `AUTH_ROLE_CLAIMS`,
  `AUTH_GROUP_CLAIMS`.
- **OData feed credential:** `AIERP_ODATA_USER`, `AIERP_ODATA_PASSWORD`.
- **AIDW feed:** `AIDW_FEED_BASE_URL`, `AIDW_FEED_API_KEY`, `AIDW_FEED_CA_BUNDLE`,
  `AIDW_FEED_TIMEOUT_SECONDS`.
- **Acumatica:** `ACUMATICA_BASE_URL`, `ACUMATICA_TENANT`, `ACUMATICA_USERNAME`,
  `ACUMATICA_PASSWORD`, `ACUMATICA_ENDPOINT_VERSION`, `ACUMATICA_CA_BUNDLE`,
  `ACUMATICA_TIMEOUT_SECONDS`, `ACUMATICA_ALLOW_INSECURE`, `ACUMATICA_ALLOW_WRITES`.
- **Odoo:** `ODOO_BASE_URL`, `ODOO_DB`, `ODOO_LOGIN`, `ODOO_API_KEY`, `ODOO_CA_BUNDLE`,
  `ODOO_TIMEOUT_SECONDS`, `ODOO_ALLOW_INSECURE`, `ODOO_ALLOW_WRITES`.
- **Calculation:** `AIERP_SERVICE_LEVEL`, `AIERP_ORDER_COST`, `AIERP_HOLDING_RATE`,
  `EXCESS_COVER_MONTHS`.
- **Other:** `LOG_LEVEL`, `LOG_FORMAT`, `AIERP_RECOMMENDATIONS_CACHE`.

Database migrations live in `backend/migrations/versions/` (Alembic).

## Tests and CI

- **Backend tests** (pytest) are in `backend/tests/` and need a PostgreSQL database. CI runs
  them against a PostgreSQL service with `AUTH_MODE=development`, after checking that the
  migrations apply cleanly. They can run in parallel with pytest-xdist (`pytest -n 2`):
  each worker gets its own test database (`backend/tests/conftest.py`).
- **Coverage** of `backend/app` is reported by CI, not enforced: the backend test job's
  summary shows the total, each package and the least-covered modules, and the full
  `coverage.xml` is its `backend-coverage` artifact. Locally, from `backend/`:
  `pytest -n 2 --cov=app --cov-report=term:skip-covered`.
- **Frontend tests** (Playwright) are in `app/tests/`. Without `BASE_URL` set, the
  Playwright config serves `app/` itself; with it set, the specs run against that address.
- **Merge-gate tests** are in `tests/ca_gate/`.

The workflows in `.github/workflows/`:

- `backend-ci.yml`: release metadata check, black and ruff, shellcheck, dependency audit
  (pip-audit) and secret scan (gitleaks), an OpenAPI sync check, and the backend test suite.
- `codeagent-merge-gate.yml`: proves each pull request against its stated acceptance
  criteria, running the named backend tests or Playwright specs.
- `codeagent-gate-revalidate.yml`: a daily re-validation of the merge gate.
- `docs-check.yml`: the check a Markdown-only pull request gets, for unclosed code fences,
  broken relative links, private IP addresses, literal secrets, and routes, settings, or
  environment variables named in the doc that do not exist in the code
  (`scripts/docs_check.py`).

Dependencies are pinned. `backend/constraints.txt` fixes every package version for the
image and for CI; take upgrades on purpose with `scripts/refresh_constraints.sh` and review
the diff. After changing a route or model, regenerate the API schema with
`python3 scripts/export_openapi.py`; CI fails if it is out of date.

## Project layout

```
backend/
  app/
    api/            HTTP routers
    auth/           token validation and roles
    feed/           AIDW, Acumatica and Odoo clients, feed status
    sync/           ERP-to-read-model sync runners, the code-clash guard, currencies
    stats/          demand and lead-time statistics
    recommend/      reorder points, order quantities, ABC classes, drift, changes, excess,
                    stockout, expedite, service-level cost, supplier performance and risk,
                    second sources, cross-ERP comparison and item matching, CSV export
    forecast/       forecasting, accuracy, snapshots, overrides, demand signals
    scenario/       what-if simulation
    aggregate/      projection, spend, deferrals, release, release tracking
    supply/         ordering terms, transfer suggestions, order-plan and transfer releases,
                    standing-grant order-plan runs
    ddmrp/          DDMRP buffer zones, plan and status snapshots
    sop/            the S&OP review
    settings/       the settings registry
    models/ repositories/ db/ observability/
    guidance_publish.py   the guidance publish command
    units.py        the shared whole-unit rounding
  migrations/       Alembic migrations
  tests/            backend tests
  openapi.json      committed API schema
app/                planner screen (index.html, css/, js/, tests/)
docs/               vision, demo walkthrough, feed entities, design
config/             build-engine product configuration
scripts/            OpenAPI export, release metadata check, docs check, constraints refresh,
                    merge gate
tests/ca_gate/      merge-gate tests
```

## Deeper documentation

- [docs/PRODUCT-VISION.md](docs/PRODUCT-VISION.md): what the product is for, and every
  decided calculation method and default.
- [docs/DEMO.md](docs/DEMO.md): a 20-minute guided demo of the product.
- [docs/FEED-ENTITIES.md](docs/FEED-ENTITIES.md): the ERP entity sets and fields AISCP reads.
- [docs/design/planner-screen.md](docs/design/planner-screen.md): the planner screen
  specification.
- [docs/design/design-system.md](docs/design/design-system.md): the shared design system.
- [docs/branch-protection.md](docs/branch-protection.md): how the merge gate is enforced.
- [docs/reference/SETTINGS.md](docs/reference/SETTINGS.md) and
  [docs/reference/API.md](docs/reference/API.md): the settings and API references,
  generated by `scripts/generate_reference_docs.py` — do not edit by hand.

## License — free to view and use, not for redistribution or modification

AISCP is published under the **AISCP Evaluation and Reference License**, the license AIDW and
AICRM use. See [LICENSE](LICENSE) for the full terms; the summary below does not replace them.

- ✅ **View and use** — you may view this repository and use the software for your own internal
  purposes, free of charge.
- ❌ **No redistribution** — do not distribute, publish, mirror, sublicense, sell, rent, lease, or
  offer it as a hosted or managed service.
- ❌ **No modification** — do not modify it or create derivative works.
- ❌ **Keep the notices** — do not remove or alter the license or copyright notices.
- ⚠️ **ERP writes are yours** — the software can write to the ERP it is connected to: orders and
  transfers on hold, planning parameters, and writes under a standing grant. Writes stay off
  until they are switched on, and you are responsible for switching them on, for every
  standing grant and for every write.
- ⚠️ **Use at your own risk** — the software is provided "as is", with no warranty and no
  support, maintenance or service commitment. It is not meant for production use, and Virtual
  Technology Group is not liable for any damage, data loss or business interruption it causes.

This is a **proprietary** license, **not** an open-source license. All rights are reserved by
Virtual Technology Group LLC.

The typefaces in `app/fonts/` are IBM Plex, copyright IBM Corp., under the SIL Open Font License
1.1 ([app/fonts/OFL.txt](app/fonts/OFL.txt)); the License above does not cover them.

> Note on forks: GitHub lets users fork a public repository, and the License permits that only to
> the extent the hosting platform's terms require it. A fork grants no further rights: the License
> still does not permit redistribution or modification.

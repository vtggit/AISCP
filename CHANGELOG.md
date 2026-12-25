# Changelog

All notable changes to AISCP (codename aierp) are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and this project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

Everything merged since the 0.2.0 version change. Issue numbers are given where known; the
code is the authority for details.

### Added

**Replenishment**
- A recommended order quantity (the economic order quantity, kept between 7 and 365 days of
  demand) and a recommended max on every recommendation, on the drift rows and in the Work
  queue (#645, #647, #648).
- Service level, order cost and holding rate as numeric system settings, edited on the
  Settings screen (#652, #654).
- ABC classes by annual consumption value (`GET /api/abc`) and a "Value by class" card on the
  Overview (#657, #670, #672).
- Service levels by ABC class behind a switch that is off by default, with the class and level
  on every reorder-point row, in the Work queue and in the drift CSV export (#659, #661, #665,
  #667).
- Empirical reorder points for intermittent and lumpy item-sites, from the demand in every past
  lead-time span: shown for review on the Demand screen, and used as the recommendation when a
  switch is on or an admin adopts the item-site. A Settings card shows what they change in
  money (#681, #682, #684, #692, #697, #699, #707, #708, #709).
- A planning-parameters CSV sheet (`GET /api/recommendations/export.csv`), and download buttons
  for the CSV exports on the Work queue (#693, #694).
- Item descriptions in the Work queue rows and detail pane (#638).
- A per-class service-level lever on the what-if simulation and the Scenario screen (#676,
  #679).
- The Releases screen notes when a promised date is only the ERP's default (#644).
- The stockout list can include one proposed remedy per row, looked for in the order of a new
  `decisions.remedy_order` setting (#1313).
- The Work queue's Stockout risk detail pane now shows a Proposed remedy section for a selected
  Stockout risk row that has remedy data, with the remedy's proposal and reason or "No remedy
  proposed." when the remedy is not usable (#1315).
- Stockout decisions now store the remedy proposed for their item-site row when one is proposed,
  and `GET /api/stockout/proposals` counts the accepted decisions that proposed or chose each
  remedy kind (#1321).
- The Overview's Stockout risk card now shows how proposed remedies fared, with the accepted
  decisions that took a remedy, by remedy kind, and accepted decisions before proposals were kept
  (#1323).
- The Work queue's Excess and dead stock detail pane now shows a Proposed action section for a
  selected Excess and dead stock row that has remedy data, with the proposed action and reason or
  "No action proposed." when the remedy is not usable (#1335).
- Excess decisions now store the proposed action for their item-site row when one is proposed,
  and `GET /api/excess/proposals` counts the accepted decisions that proposed or chose each
  action kind (#1336).
- The Overview's Excess and dead stock card now shows how proposed actions fared, with the
  accepted decisions that took an action, by action kind, and accepted decisions before proposals
  were kept (#1338).
- A read-only route, `GET /api/drift/decisions/acceptance`, for any authenticated user, answers how
  often current planner decisions accept the recommended reorder point, with accepted, dismissed
  and snoozed counts, money at stake, acceptance rates, and raise/lower direction counts (#1412).
- The Overview's Reorder points card now shows how often the recommended reorder point is accepted,
  with accepted and decided counts, the acceptance rate, raise/lower direction counts, and, when
  measured, the share of money at stake, or that none are measured yet (#1413).
- A data stamp for the reorder recommendations, read in one query, reports the version of each input
  table, so a computed list can be told stale from current (#1463).
- The reorder recommendations are kept across requests in a process-wide cache keyed by the as-of
  date and the data stamp, so a repeated read whose inputs have not changed answers without
  computing (#1464).
- A read-only route, `GET /api/work/scorecard`, for any signed-in user, answers for eight work
  processes how many decisions were made, how many had a proposal, how many took the proposal as
  it stood and how many had none, with the share taken (#1485).
- A "Work scorecard" card on the Overview shows, for each process, how many decisions were made, how
  many had a proposal, and how often a decision took the proposal as it stood (#1494).
- The Work scorecard now includes order and transfer releases, with an automatic count of the releases
  made by a standing grant (#1495).
- The Work scorecard now shows, for release rows, how many decisions were made by a standing grant and
  how many by a person (#1499).
- `GET /api/work/scorecard` now answers, for order releases, how many were read back from the ERP
  and how many of those came back unchanged (#1514).
- The Work scorecard now shows, for order releases, how many released orders the ERP still holds
  unchanged, as a count and a percentage of the released orders read back (#1519).
- Release tracking lines now carry the stored source of the release row's line for the same item, when
  one was stored (#1559).
- The Work scorecard now shows, for orders on a buffer's signal, how many were read back from the ERP
  and how many of those came back unchanged (#1563).
- The Work scorecard now shows, for short orders, how many decisions were made, how many took the
  suggested decision, and how many were made by a standing grant (#1583).
- Odoo draft purchase order lines now include the item's base unit of measure, and a product without
  one fails before the order is created (#1593).
- A confirm of an Odoo draft purchase order now reuses an existing draft only when its single line
  matches the confirmed item, supplier and quantity, and otherwise answers 409 naming the draft (#1632).
- The Scenario summary card now names both dollar figures, showing Safety-stock investment and Pipeline
  (on order) as currency values (#1635).
- The Work queue now re-reads its lists when it is shown again after five minutes, replacing them with
  the new lists while keeping the tab, filter chip and selection, and leaving the old lists in place if
  the read fails (#1687).
- The Work queue now keeps the list and detail panes' scroll and the keyboard focus when it re-renders
  the same list or selected row, starting other lists and rows at their top (#1735).
- The Demand view's detail pane now keeps its scroll position when the view re-renders the same
  item-site's detail, and a newly chosen item-site opens at its top (#2035).
- The Work queue's draft purchase order panel now says when a Create reused an existing draft that its
  unit price was left as it was (#2041).
- The Work queue's empty list now shows a shared empty state that says why it is empty — no rows, no
  rows from the chosen ERP, nothing to decide (with a link to the Decision log), or no decisions yet
  (#2106).
- The projected-excess multiple as a numeric system setting (default 3, range 1–24), controlling when
  the Aggregate screen flags a month as projected excess (#2154).
- The Aggregate screen now reads the projected-excess multiple from the setting on each activation,
  using it to flag excess months and in the legend, and falling back to the default when the read fails
  or the value is not a usable number (#2156).
- The Work queue's Stockout risk remedy now reads "Expedite: approve order <order_nbr> from <supplier>
  in the ERP, <units> units." for an expedite whose order number is present but whose line number is
  missing, the order being released with no line to name (#2173).
- The Work queue's Stockout risk remedy now names the oldest released order still waiting for approval
  in the ERP when no open expedite line is available, showing the order's number, supplier and units,
  and noting when more orders of the item wait at the same site (#2174).
- The Odoo client can now preview and create draft purchase orders for many site and supplier
  combinations in one batch, with one result per entry showing whether it was created, already existed,
  or failed. Nothing in the app calls the batch yet (#2199).
- The Work queue now has a search box that narrows the list as you type to rows whose item, site or
  description matches, alongside the filters already in force, and the up and down arrow keys step
  through the list rows when one is focused (#2381).

**Parameter write-back**
- Accepted reorder points pushed into the ERP that owns the item-site (Acumatica
  item-warehouse settings or Odoo reorder rules): preview, admin confirm, every write read back,
  and an audit of every attempt (#715, #716, #717, #718, #719).
- Odoo item-sites carry their current reorder rule, so drift has an ERP value to compare (#714).
- The Push to ERP screen, with each row's source: a decision or a DDMRP buffer (#728, #775).
- A read-only route, `GET /api/parameter-writeback/record`, for any signed-in user, answers, for pushed
  reorder points and buffer levels, how many were read back from the ERP and how many of those came
  back unchanged, with pushed, read, unchanged and rate for each kind (#1526).
- The Push to ERP screen now shows, for pushed reorder points and buffer levels, how many the ERP still
  holds unchanged, as a count and a percentage of the values read back, or that none have been read
  back yet (#1529).
- The Overview's Reorder points card now shows, for pushed reorder points, how many the ERP still holds
  unchanged, as a count and a percentage of the values read back, or that none have been read back yet
  (#1534).
- Parameter write-back pushes now store their basis, and the record counts them by it, with decision
  pushes as reorder-point, DDMRP pushes as buffer, and excess pushes counted in neither kind (#1587).
- Excess stops now appear in the Push to ERP preview and confirm, pushing their item-sites to a reorder
  point and max quantity of 0, and the push record reports them as excess (#1588).
- The Push to ERP screen now labels excess rows as stop replenishing, counts them in the summary, and
  reports how many of their pushed values the ERP still holds unchanged, as a count and a percentage of
  the values read back, or that none have been read back yet (#1589).
- Parameter write-back pushes now store their audit row as pending before the ERP call and set the
  row's outcome after the write, so a row still pending means the result is unknown (#1604).
- The Push to ERP screen now reads its lists again after a push that failed with anything but a 403,
  and each preview answer keeps in the selection only the pairs whose row is writable, so a pair that
  was written or is blocked now leaves it (#2043).
- The Push to ERP screen now has a select-all checkbox in the Select column head that selects every
  writable row, and the Push button now shows how many rows are selected (#2289).

**DDMRP**
- Buffer designations by an admin, buffer zones from average daily usage and lead time with the
  buffer factors as settings, net flow with order signals and on-hand alerts, and the Buffers
  screen (#739, #740, #742, #744).
- Qualified demand from open sales-order lines, read from Acumatica (`SOLine`) and Odoo (#751,
  #757, #759).
- Suggested buffer candidates, planned adjustment factors, and buffer performance from a daily
  status snapshot, on the Buffers screen (#778, #779, #780, #784).
- Buffer levels (top of yellow and top of green) pushed through the parameter write-back
  (#762).
- Proposed planned adjustment factors, read-only (`GET /api/ddmrp/adjustments/proposals`): one for each
  buffered item-site and coming forecast period whose forecast daily demand differs from the buffer's
  average daily usage by `ddmrp.adjustment_proposal_threshold` (25% by default) or more (#1459).
- The Buffers screen's Planned adjustments section now lists proposed adjustment factors from the
  forecast, showing the forecast and base daily usage and, when present, the current factor, and an
  admin can use a proposal to fill the adjustment add form without sending a request (#1468).
- Each saved adjustment records the factor proposed for its item-site and window at that moment, and
  `GET /api/ddmrp/adjustments/record` counts how many were saved at, below or above the proposal
  (#1475).
- The Buffers screen's Planned adjustments section now shows how often an adjustment was saved at
  the proposed factor, with how many were saved below or above it (#1481).
- The Releases screen now shows a Buffer badge after the item code on release lines ordered on a DDMRP
  buffer's order signal (#1560).
- The DDMRP green zone now uses the supplier minimum order quantity from the item's supplier terms, and
  `GET /api/ddmrp/zones` answers the value used as `moq` (#1602).
- DDMRP plan rows now count in-flight order releases and transfers in open supply and net flow, with
  notes for released units not yet in the feed and for transfers added or taken (#1630).
- DDMRP plan rows now qualify a demand spike on the day's total of open sales-order lines, not line by
  line, with the day's whole total counted when it is at least 50% of the buffer's top of red (#1631).
- The in-flight release read now selects only the stored plan-release rows that can be in flight
  (#1758).
- The Buffers screen's Add buffer form and Planned adjustments add form now keep their typed values
  when the view re-renders, and a successful add clears the Add buffer form's fields (#2037).
- The Buffers screen's Planned adjustments add form fields and proposal Use buttons are now disabled
  while an adjustment's add or delete is in flight, and a Use that still arrives types nothing in
  (#2040).
- The Buffers screen now keeps its scroll position and the keyboard focus when it re-renders, and a
  pressed filter chip or a new session opens at the top (#2039).
- The Buffers screen's three sections' load errors now carry the server's message and include a Retry
  button that re-sends only that section's read (#2092).
- The Buffers view now shows the shared empty state when nothing is designated, with a sentence for
  admins and a different one for non-admins, and no link since the places to start are on the screen
  (#2152).

**Exceptions inbox**
- One triage list of what needs attention (`GET /api/exceptions`), from DDMRP buffers,
  stockout risk, expedite lines, failed releases and failed parameter pushes, and the
  Exceptions screen with a Signal filter (#795, #800, #820).
- Acknowledge or snooze an exception (admin), first-seen dates with a New badge and a New-only
  filter, and an "Exceptions today" card on the Overview (#796, #805, #809, #813).
- More sources: forecast bias (thresholds as settings), releases and transfer orders still
  waiting in the ERP, failed transfers, a month without an S&OP sign-off, ERP code clashes,
  currency mismatches, cross-ERP opportunities, high-risk suppliers and sole-source items short
  of stock (#818, #822, #865, #899, #903, #955, #995, #1019, #1032, #1068, #1089).
- Orders below a supplier's minimum that must be ordered within a configurable number of days
  (default two) now appear in the Exceptions inbox, high when due today and medium otherwise
  (#1169).
- Standing grant runs that failed, sent nothing, held documents back, or have not run for more
  than 26 hours now appear in the Exceptions inbox (#1208).
- `GET /api/exceptions` can include a `proposal` on each row, from the item-site's current
  stockout decision when it already answers the exception, behind an `include_proposal` query
  parameter that is off by default (#1344).
- The Exceptions screen asks for those proposals and shows, under a row's detail, the recorded
  decision that already answers the exception; acknowledging stays an admin's click (#1347).
- Exception acknowledgements now keep the proposal the exceptions list would have shown for the
  row at that moment, and `GET /api/exceptions/proposals` counts the stored acknowledgement
  events by kind and whether they had a proposal or a snooze (#1350).
- The Overview's "Exceptions today" card now shows how many of the stored acknowledgements had a
  proposed answer, as a count and a percentage, or that none are measured yet (#1353).
- The forecast bias exception now measures the bias one period ahead over each item-site's latest
  forecast periods, at least 30 days apart, as many as the new system setting
  `exceptions.forecast_bias_periods` says (default 6), so old long-range forecasts no longer decide
  it; the detail's period count now counts those distinct periods (#1357).
- The Exceptions inbox proposes switching the demand basis when the basis not in use was nearer
  what sold, one period ahead, by at least a set margin (5 points by default) over enough compared
  periods (60 by default); an admin makes the switch in Settings (#1397).
- The demand-basis switch proposal now shows under the Settings card's verdict, and the Exceptions
  screen labels its rows "Demand basis to review" (#1401).
- The Exceptions inbox now logs a warning when a source fails, naming the source and the exception
  class (#1596).
- The exceptions list now logs a warning when a best-effort read fails, naming the read and the
  exception class without the exception message (#1643).
- Standing-grant exception rows now separate documents that failed to release from those held back over
  limits, with high severity when any failed (#1669).
- One exceptions call now builds the DDMRP plan once per date, so its DDMRP source and the supply
  plan's buffer read answer from one plan build (#1680).
- The Exceptions view's load error now shows the server's message and a Retry button that re-reads the
  list (#2062).
- The Exceptions screen's Open link now appends the row's item and site codes to a queue view that does
  not already name an item, so the Work queue selects that row when opened (#2153).
- When an exception's severity kind changes, it keeps the day the condition was first seen, its
  acknowledgement and snooze carry over when it improves, and when it gets worse they do not so it is
  listed again unacknowledged (#2158).
- A failed release, transfer or push names the later one that reached the ERP (#2169).
- Each exception row now shows which ERP it comes from as a tag, and the toolbar carries an ERP filter
  that shows only the rows from the chosen ERP, combining with the Signal filter and "New only"
  (#2170).
- The Exceptions screen now keeps its scroll position and keyboard focus when it re-renders the same
  list, starting at the top when the list changes (#2175).
- The Exceptions screen's Signal column and Signal filter now show a kind's title when the kind is not
  named in the kind map, falling back to the raw kind only when the title is missing or holds no text
  (#2188).
- The Exceptions list now shows a medium "Month over budget" row for each of the next six months whose
  projected purchases exceed its stored purchase budget, saying how much is over and whether the
  planned orders can still be deferred (#2189).
- The Exceptions screen now has a Find box that narrows the table as you type to rows whose item, site,
  signal or detail matches, alongside the filters already in force (#2302).

**Supply planning and transfers**
- Supplier ordering terms per item from Acumatica (`POVendorInventory`) and Odoo, shown on the
  Suppliers screen (#825, #827, #869).
- The order plan (`GET /api/supply-plan`): what to order within a horizon, from whom and by
  when, each quantity fitted to the supplier's minimum, lot size and maximum with its
  arithmetic, and the Order plan screen with a CSV download (#830, #839, #841, #876).
- Release of a supplier's order-plan lines to Acumatica as on-hold purchase orders, through the
  existing release path and audit (#842, #851).
- Site-to-site transfer suggestions before buying, on the Order plan screen with the plan lines
  a transfer could cover (#853, #856, #862).
- Release of chosen transfer suggestions to Acumatica as on-hold transfer orders: preview, admin
  confirm, idempotent by origin, audited (#880, #881, #883).
- Transfer-order status read back from Acumatica; a transfer in flight counts as on order at
  the receiving site and is deducted at the sending one; released transfer orders on the
  Releases screen (#893, #897, #919).
- A supply-plan summary and a "Supply this week" card on the Overview (#914, #917).
- Standing grants for order-plan and transfer releases, listed for any signed-in user and
  created or revoked by an admin (`/api/standing-grants`), with a system switch that stops all
  standing-grant writes (#1173).
- A standing-grant run of the order plan sends its due lines to Acumatica as on-hold purchase
  orders within the grant's document, daily and data-age limits, with a horizon setting for how
  far ahead it looks, and records every run (#1198).
- A read-only route, `GET /api/standing-grants/runs`, answers the stored standing-grant runs
  newest first, with a limit and a process filter, for any signed-in user (#1210).
- The Releases screen now shows standing grants and their runs, with whether the standing-grants
  switch is on and, for an admin, controls to create or revoke a grant (#1211).
- A standing-grant run of transfer releases sends its due transfer suggestions to Acumatica as
  on-hold transfer orders within the grant's document, daily and data-age limits, and records
  every run (#1243).
- A standing-grant run of transfer releases now holds back a document when a suggestion has no
  value or a value of 0 or below, before the document and daily limits, reduces no allowance for
  it, and reports the document's left-out value as the sum of its suggestions above 0 (#1302).
- A read-only route, `GET /api/standing-grants/record`, answers the stored standing-grant runs per
  process, with how often a run sent everything that was due, outcome counts, documents and value sent,
  and the latest run, for any signed-in user (#1502).
- Released purchase orders are read back from Acumatica, storing the returned status, lines, and check
  time on their release rows (#1508).
- A "Standing grants" card on the Overview shows, for the order-plan and transfer releases, how many
  runs sent everything that was due and what the last run held back for a person (#1503).
- By default, the order plan plans each buffered item-site from its DDMRP buffer's order signal instead
  of its reorder point, with a `source` field on every line and the
  `supply_plan.plan_buffers_by_signal` system setting to turn the behavior off (#1540).
- The Order plan screen now shows a Buffer badge in the item and site cell of each plan line planned
  from a DDMRP buffer's order signal (#1542).
- Released order-plan lines now record their source — buffer, reorder point, or top-up — in release
  previews, confirmed releases, stored release rows and the release audit, while aggregate release
  lines and older rows omit it (#1549).
- Each supplier entry in the top-ups answer (`GET /api/supply-plan/top-ups`) now carries an order
  suggestion and reason — wait, add top-ups, or order anyway — based on whether a line is due within
  the order-minimum due-days setting and whether the top-ups reach the minimum (#1567).
- The Order plan screen now shows a suggested choice in each short order's Suggested top-ups section —
  Wait, Add the top-ups, or Order anyway — with the reason, when a suggestion is available (#1569).
- Confirmed order-plan releases, by a person or a standing grant, now record, for each short supplier
  released, the top-up suggestion, the choice made (add top-ups or order anyway), and the actor
  (#1582).
- The Releases view's Transfer orders section now shows the server's message when a load fails, with a
  Retry button that sends the read again (#2076).
- The Expedite view now shows the shared empty state (heading, sentence and a link to Releases) when
  no open purchase line is late or due after its item runs out, and the chip's note when the list has
  lines but none under the selected chip (#2149).
- The aggregate projection now counts in-flight transfers between sites in its supply, with the
  receiving site gaining units and the sending site losing them at zero unit cost and no committed
  spend (#2164).
- The Expedite table's Promised cell now shows the expected date from the supplier's average lead time
  beneath the promised date when the promise is the ERP default, the date lateness is counted from
  (#2171).
- A further transfer between the same two sites on the same day now goes out as its own transfer under
  a numbered tag, such as `(2)` or `(3)`, instead of reusing the first transfer's tag, and a confirm is
  refused with 409 naming the holding transfer when another release takes its tag first (#2206).
- Released orders whose ERP answer was lost are now looked up by their tag and count as released once
  found, with the released-orders view falling back to the last read and reporting the reason when the
  lookup fails (#2210).

**Monthly S&OP review**
- The S&OP review (`GET /api/sop/review`) and its screen: demand, supply, planned receipts,
  projected on-hand and spend against budget by month, with forecast accuracy (#927, #929).
- Sign-offs that store the figures agreed (admin), past sign-offs with their figures, and what
  moved since the last sign-off (#928, #931, #933, #935, #938).
- Saved scenarios compared with the plan (`GET /api/sop/scenarios`) (#941, #945).
- The S&OP review proposes signing the month off when no value figure moved more than a set change
  since the last sign-off (`sop.signoff_proposal_max_change`, 5% by default), and says which figure
  moved most (#1403).
- The S&OP status card shows the sign-off proposal, saying whether the month is proposed for
  sign-off and, when it is not, which value figure moved most since the last sign-off or that none
  can be compared (#1407).
- Each month's proposed purchase budget (`GET /api/purchase-budgets/proposals`): the plan's
  committed and planned spend plus the `sop.budget_proposal_margin` share (5% by default),
  rounded up to three significant figures, beside the stored budget (#1414).
- The purchasing budget card on Settings now shows each month's proposed budget and the month's
  spend beside the stored rows and, for an admin, a Use button that fills the set form without
  sending a request (#1430).
- Saving a purchase budget now records the proposal that stood at that moment, and the proposals
  read reports how many months were last saved at the proposal, below it or above it (#1432).
- A read-only route, `GET /api/sop/signoffs/proposals`, for any signed-in user, answers how often
  the months admins signed off were proposed, with signed, proposed, not proposed and
  without-proposal counts and one entry per signed month, newest first (#1435).
- The purchasing budget card on Settings now shows how many of the months with a proposal were last
  saved at the proposal, with counts below and above it, or that none have been saved yet (#1442).
- The S&OP status card now shows how many of the sign-offs compared with a proposal were signed
  while proposed, or that none have been compared yet (#1448).
- The monthly plan's order-up-to level now includes the review month's extra safety stock for
  service-level recommendations, so planned orders cover the review month as well as the lead time
  (#1633).
- The S&OP review's Scenarios and Demand signals sections' load errors now carry the server's message,
  each with a Retry button that re-sends the read (#2074).
- The S&OP review's sign-offs and frozen-figures load errors now carry the server's message, each with
  a Retry button (#2077).

**Demand signals**
- Demand signals (`/api/demand-signals`): known extra demand from a promotion, deal or event
  for one item-site and date window, entered by an admin on the Demand screen, append-only with
  withdrawals, and added on top of the forecast (#963, #964, #965).
- Signals counted in the reorder point and in the months of the aggregate projection, on either
  demand basis (#970, #971).
- Signals in the S&OP review: each month's signal units and the list of current signals (#975,
  #977).
- Forecast accuracy measures the effect of overrides and of signals separately
  (`GET /api/forecast/accuracy/signals`), shown on the Demand screen and in the S&OP review
  (#979, #980, #984, #985).
- The forecast list and by-key reads take `include_correction`, off by default. With it every row
  carries a `correction`: where the forecast bias exception finds the item-site's bias persists, a
  proposed quantity for each forecast period without an override or a demand signal (the forecast
  scaled by the measured actual over forecast), with the figures it rests on and a one-line reason;
  otherwise null (#1358).
- Forecast overrides now keep the correction proposed for their period when one is proposed, and
  `GET /api/forecast/overrides/proposals` counts how often the current overrides follow their
  stored proposals (#1365).
- The Demand screen shows the proposed correction beside the forecast: the reason, and each
  period's forecast and proposed quantity (#1359).
- A "Forecast overrides" card on the Overview: how often an override took the proposed quantity or
  moved the same way, and how many overrides had no proposal (#1369).
- Each live forecast snapshot keeps the correction proposed for every period that had one, so the
  corrections can be measured against what sold once their periods complete; a backfill keeps none
  (#1375).
- Realised accuracy measures the stored corrections once their periods complete: the forecast's
  error and bias as it was and as corrected, overall and per item-site, and whether the corrections
  would have moved it nearer what sold (`GET /api/forecast/accuracy/corrections`) (#1376).
- The Demand screen shows how the proposed corrections would have done, in a line under the demand
  signals line: the periods compared, the error as forecast and if corrected, and the difference in
  points (#1378).
- Each forecast snapshot also keeps what the history basis expected for every period, the
  item-site's mean daily demand times the period's days, in live captures and backfills alike, so
  the history basis can be measured beside the forecast (#1382).
- Realised accuracy measures the history basis beside the forecast once their periods complete:
  each one's error and bias against what sold, overall and per item-site, at one horizon or all,
  and which was nearer (`GET /api/forecast/accuracy/basis`) (#1389).
- The Settings screen shows a "Demand basis: history or forecast" card: which basis reorder points
  use, each basis's error one period ahead over the periods compared, which was nearer what sold,
  and the ten item-sites with the most demand (#1394).
- The Demand screen now pages through the one-period-ahead accuracy read, so its realised figures
  include the item-sites from every page it reads (#1778).
- The Demand view's override form's Cancel and every Override and Withdraw button are now disabled
  while a save or withdrawal is in flight, and a click on one does nothing (#2047).
- The Demand view's realised accuracy, demand signal accuracy, and proposed correction accuracy error
  lines now carry the server's message and a Retry button that re-sends only that line's read (#2085).
- The Demand view's current overrides section now shows the server's error message when its read fails,
  with a Retry button that re-sends the read for the chosen item-site (#2086).
- The Demand view's demand signals section now shows the server's message in its load error and a Retry
  that sends the read again, as the toolbar's button does (#2088).
- The Demand view's demand signals section now shows skeleton rows, with no text, and is marked busy
  while its read is in flight (#2046, #2099).
- The Demand view's Current overrides section now shows skeleton rows and is marked busy while its read
  is in flight, instead of a loading line (#2101).
- The Demand view's list columns now have fixed minimums so no column's width depends on its content,
  the Method column is hidden between 901 and 1365 px (named in the detail pane instead), and period
  dates never break across lines (#2182).
- Odoo demand now includes components issued to production as production issues alongside customer
  shipments, so production-only items get demand, daily usage and reorder points (#2195).
- The Demand chart now has a unit axis with labelled gridlines and a date axis showing the first and
  last buckets, with a dashed divider and the first forecast date when history and forecast are both
  shown (#2311).

**Several ERPs**
- An ERP's sync never overwrites another ERP's item-site or item name: the first holder keeps
  it, the database enforces it, and the clash is recorded (#994, #996, #999).
- Every recommendation names its source ERP, with a filter; `GET /api/erp-sources` lists the
  ERPs AISCP holds; the Work queue shows each row's ERP with an ERP selector (#1000, #1002,
  #1003).
- Suggested item matches across ERPs by the same code or description, confirmed by an admin on
  the Settings screen (#1006, #1009).
- The Across ERPs screen (`GET /api/cross-erp/items`): each matched item's ERPs side by side,
  the items short in one ERP with excess in the other, and the units that could move, from the
  short sites' gap up to their reorder point (#1010, #1018, #1022, #1039, #1040, #1045).
- The currency each ERP reports in, read from Odoo and Acumatica (`GET /api/erp-currencies`),
  a reporting-currency setting, and each side's currency on the Across ERPs screen (#1019,
  #1026, #1027, #1038).
- Odoo open purchase, open sales and demand line quantities are converted to the item's base unit
  before they are used (#1592).
- The Across ERPs view's site rows now show daily demand and days of cover with thousands separators
  and at most two decimals, trailing zeros dropped (#2026).
- The Releases screen and the Overview's Released orders card now say when the ERP cannot be read,
  showing the orders as last read with their read dates instead of presenting them as live (#2179).
- The Odoo client can now read back released purchase orders by origin and number, reporting status,
  hold, dates and lines, including orders merged under another origin (#2203).
- Stored releases now record whether Acumatica or Odoo holds their order, and Acumatica readback and
  reconciliation only touch Acumatica's releases, even when both ERPs use the same order number
  (#2374).

**Supplier risk**
- A risk rating per supplier (`GET /api/supplier-risk`): Medium for late deliveries or variable
  lead times, High when the supplier is also the only source of an item, Low otherwise, with
  the thresholds as settings; on the Suppliers screen with the items each supplier alone
  supplies (#1050, #1051, #1057, #1064, #1066).
- Risk badges on the Order plan and Expedite screens (#1060, #1071).
- The order plan prefers a lower-risk supplier when an item has terms from more than one, and
  says why on the line; a setting, on by default (#1076, #1077).
- A setting to take the lead time behind safety stock from the item's main supplier only
  (#1056).
- A Request column on the Expedite screen opens a draft of the expedite request for a line, with
  copy and close controls, and sends nothing (#1307).
- The Suppliers screen now shows beneath each On time figure how many receipts were left out of it and
  why — promised on or before the order day, or with no usable promised date (#2383).

**Second sources**
- For each sole-source item (`GET /api/second-sources`): the other suppliers with terms for
  it, up to three suppliers of similar items, and the stock to hold until one could deliver,
  with the similarity and qualification days as settings (#1081, #1082, #1083, #1091).
- The Second sources section on the Suppliers screen, with a summary and a filter for items
  short of stock (#1087, #1094).

**Service levels and their cost**
- Per ABC class, the safety stock, its value, its yearly holding cost and the expected fill rate
  of each service level from 90% to 99.5% (`GET /api/service-levels/curve`), on a Settings
  card (#1096, #1098, #1100, #1105).
- A setting that makes the service levels fill-rate targets, with safety stock solved to meet
  them; the curve and the card say which meaning is in force (#1103, #1107, #1109, #1114).
- The cheapest per-class levels for a fill-rate target (`GET /api/service-levels/suggestion`),
  shown on the card (#1115, #1122).
- One on-hand snapshot a day: a maintenance entry point, `capture_on_hand_snapshot()`, stores the
  current `on_hand` rows in `on_hand_snapshots` under the UTC date of the latest `as_of`, replacing
  that date's rows and leaving every other date untouched (#1511).
- The share of days in stock per ABC class, from the daily on-hand snapshots (#1522).
- The Settings service-level card shows the share of days in stock per class (#1523).
- The Settings view's service levels card now shows the server's message when its read fails, with a
  Retry button that re-issues only that read (#2090).

**Supplier order minimums**
- A minimum order value per supplier, stored by an admin (`/api/supplier-order-minimums`)
  (#1118).
- The order plan's supplier groups carry the minimum and the shortfall (#1133).
- Top-up suggestions for an order below its supplier's minimum, from the lines due next within
  a look-ahead setting, with the cost of holding each one early (`GET /api/supply-plan/top-ups`,
  read-only) (#1145).
- The Order plan shows a supplier's minimum, a below-minimum badge and the suggested top-ups
  (#1167).
- The Suppliers screen shows supplier order minimums and lets an admin save or remove one
  (#1170).
- The order-plan release body accepts chosen top-ups, which are added to the release when still
  suggested and listed as unreleasable otherwise (#1191).
- The order-plan release body accepts at most 200 top-ups as sent, and a body with more than 200
  is rejected with 422 even when repeats would leave 200 or fewer distinct top-ups (#1225).
- The Order plan lets an admin tick suggested top-ups, shows a running total against the supplier
  minimum, and sends the chosen top-ups in the order-plan release (#1205).
- The order-plan release confirm now sends the preview's own body with only confirm added, and a
  change to a top-up or the horizon closes the preview without sending a request (#1237).

**Guidance in the product**
- Publishing the whole guidance into AISCP, which keeps every version: `PUT /api/guidance`
  (admin) and a backend command for the deployment, `python -m app.guidance_publish` (#1124,
  #1127).
- The current guidance, an item's history and what a stamp names (`GET /api/guidance` and two
  read routes), and the Guidance screen with each item's history, a find box that also looks
  up a stamp, and formatted statements (#1125, #1126, #1128, #1129, #1130, #1151).
- The supplier pickers on the Suppliers screen carry an accessible name, the current service-level row
  on the Settings screen is marked for assistive technology, and the focus ring in the sidebar uses a
  colour with sufficient contrast against the dark ground (#2048).
- The Guidance view's item history shows skeleton rows while it is being read, and a failed read shows
  the server's message with a Retry that sends the request again (#2100).
- The Buffers screen now spells out TOR, TOY and TOG as Top of red, Top of yellow and Top of green when
  the pointer rests on them (#2293).
- A "Skip to main content" link now appears on the first Tab on every screen, showing only while it
  holds the keyboard focus and moving focus to the screen's title without changing the address (#2376).
- The Guidance screen now has a collapsible "Terms and abbreviations" panel above the rules, closed by
  default, that explains the terms and abbreviations used on the planner screens and stays visible and
  in its open or closed state across searches and refreshes (#2387).
- Problem lines on the Demand and S&OP screens now end with a short next-step sentence pointing to what
  to check or do next, in quieter text than the warning itself (#2389).
- The Settings screen now has a "Find a setting" box that filters rows and cards by description and an
  index of the cards that show, with a click scrolling to and focusing the card (#2301).

**Documentation and CI**
- Backend line coverage in CI, reported and not enforced: the total, each package and the
  least-covered modules on the test job's summary, and `coverage.xml` as an artifact.
- A 20-minute demo walkthrough (`docs/DEMO.md`) (#915).
- The product vision gained new sections and is kept as a register of keyed guidance items
  (#1121).
- The merge gate's Playwright run serves the frontend root (#1080).
- The settings and API references are generated from the code and committed as
  `docs/reference/SETTINGS.md` and `docs/reference/API.md`, linked from the README (#1174).
- The Odoo test data now uses a neutral database name, and a backend test asserts that the old
  Odoo database name is absent from the backend (#1184).
- The docs check now reports routes, settings, and environment variables that a changed Markdown
  file names but the code does not define (#1175).
- The order plan's run holds back an order it cannot value (#1301).
- The nine backend-only API modules are marked with a comment naming the data each serves (#1374).
- A smoke e2e suite now signs in and opens every screen from the app's view table against the real
  backend, failing if a title is missing, API traffic does not settle, or a page error, failed API
  request, or 5xx response is recorded (#1575).
- Each log line now carries a request ID, and client-supplied `X-Request-ID` values are kept only when
  the whole value is 1 to 64 characters of letters, digits, dot, underscore, or hyphen; otherwise a
  generated ID is used (#1671).
- The specs now share one sign-in module (`app/tests/session.js`) for the mocked auth answers and the
  sign-in flow (#1780).
- A shared module of tagged seeders for backend proofs writes item-site, demand, lead-time and on-hand
  rows through the caller's cursor and deletes them by tag (#1794).
- An end-to-end test that runs the order plan journey against the real backend on a seeded database,
  checking the plan follows the seed and the screen spells it back figure for figure (#1841).
- An end-to-end test that acknowledges and clears an exception row against the real backend, verifying
  the screen follows the inbox at each step (#1842).
- An end-to-end test proving the Work queue's excess decision journey—accept with an action and dismiss
  with a reason—against the real backend (#1843).
- An end-to-end test proves the reorder-point journey on the real backend: a decision made in the Work
  queue updates the Overview's Reorder points card with the acceptance count, direction, and to-decide
  figure (#1935).
- An e2e proof for the Suppliers journey, walking the performance table, risk rows and second-sources
  table against the seeded receipts on the real backend (#1937).
- An end-to-end test proves the service level journey on the real backend: a service level saved on
  the Settings screen recomputes an item's reorder point and safety stock, the Work queue shows the
  new reorder point, and resetting the level restores them (#1938).
- An e2e proof of the forecast override journey: an override saved and withdrawn on the Demand screen
  is reflected in the Overview's proposals card on the real backend (#1943).
- An e2e test walks the acknowledgement journey on the real backend: acknowledging and clearing an
  exception on the Exceptions screen updates the Overview's Exceptions today card, and the measure
  keeps the record after the clear (#1944).
- An e2e test walks the S&OP sign-off journey on the real backend: two sign-offs (one with a note, one
  without) store the review's figures, and the status line, drift block and Sign-offs list read them
  back (#1948).
- An end-to-end test that walks the full saved-scenario journey on the real backend — run, save, see it
  in the S&OP comparison with its levers applied, delete, and confirm it leaves the comparison (#1949).
- An end-to-end test proves the order-minimum journey on the real backend: a minimum saved on the
  Suppliers screen appears in the Order plan and the Exceptions inbox, and leaves both when removed
  (#1953).
- An e2e test walks the purchasing budget journey on the real backend: a budget saved on the Settings
  screen reaches the Aggregate screen's spend and deferrals and the S&OP review, and leaves them when
  deleted (#1956).
- An end-to-end test of the DDMRP buffer journey on the real backend: designating a buffer, planning
  and deleting an adjustment, and removing the buffer, with the Buffers screen, plan, adjustments and
  Exceptions inbox verified at each step (#1959).
- The Suppliers view's supplier risk, second sources and supplier terms load errors now carry the
  server's message, each beside a Retry that re-reads the section (#2072).
- The page now renews its sign-in automatically when the access token expires, so no click or typed
  text is lost to a sign-out (#2212).
- The Decision log now has a Find box that narrows its rows by list, item, site, decision, outcome or
  decider, and its Status column is now headed Outcome (#2308).

### Changed
- The product is published as AISCP, AI supply chain planning: the planning layer over the ERPs a
  company already runs, not an ERP. The codename aierp stays in the guidance keys, the product
  vision, the configuration and the service names; the name AIERP is kept for a full ERP
  environment planned much later as a separate product (AIERP-D-226).
- Released purchase orders still awaiting ERP approval count as on-order supply in the
  replenishment recommendations too, not only in the aggregate projection, so the order plan
  does not buy them again (#860).
- Draft purchase-order confirms in Odoo hold a per-item-site PostgreSQL advisory lock, so two
  confirms for one item-site cannot both create one, even across several API workers (#446).
- The decision summary and the exceptions list compute the recommendations once per request
  (#910, #913).
- The license is the AISCP Evaluation and Reference License, the one AIDW and AICRM use: free
  to view and to use for your own internal purposes, with no redistribution, modification or
  hosting, no warranty, and a clause that the user is responsible for every write to the ERP.
  It replaces a notice that granted no license at all.
- The planner screen now shows AISCP instead of AIERP in the page title, sign-in heading, header
  brand, guidance texts, Across ERPs notes, and Settings ERP-mapping texts (#1230).
- The Releases screen now shows a failed standing-grant run's Sent cell as the orders and value
  it tried to send, wraps long reason and revoke messages, and keeps the releases table at least
  four rows tall while the Transfer orders and Standing grants sections scroll inside themselves
  (#1233).
- The Releases screen's Released cell now reads an order released by a standing grant as by
  standing grant #<id> instead of the actor (#1310).
- On narrow screens the Demand screen now scrolls its view vertically, keeps the forecast list at a
  fixed height, and shows the detail pane at its full height below the list (#1387).
- The exceptions list now reads each shared input once per call, so `GET /api/exceptions` answers
  faster without changing its rows (#1410).
- The exceptions list now runs its reads on one database connection per call instead of one per
  query, so `GET /api/exceptions` answers faster (#1418).
- The exceptions list copies the rows it reads more cheaply, so `GET /api/exceptions` answers
  faster again; the rows it answers are unchanged (#1420).
- The expedite list takes each item's daily demand from the last day the feed has delivered, not
  from today, so days not delivered yet no longer count as zero demand; lateness still counts from
  today, and `GET /api/exceptions` computes the recommendations once (#1424).
- The order plan's top-ups answer faster: `GET /api/supply-plan/top-ups` computes the reorder
  recommendations once per call instead of three times, and its answer is unchanged (#1438).
- The DDMRP plan now reads open purchase and sales-order lines only for the buffered item-sites it
  plans, not for every item-site in the feed (#1548).
- Order plan builds now use one database connection for the whole build, and DDMRP zone rows read
  demand statistics only for the designated buffered item-sites (#1562).
- The app now pools database connections while serving requests, bounded by `DB_POOL_SIZE` (default
  10), so repeated requests reuse connections and the process never holds more than the bound (#1570).
- The planner views now use one shared HTML escaper instead of separate copies in each view (#1620).
- API routes now share one NUL-byte check, with no change to the 422 responses they return (#1621).
- The Work queue and Decision log now show a status line when a list is cut at 1,000 rows, naming the
  full lists in the log (#1600).
- The Overview's to-decide labels and the Demand view's forecast list now say when their lists are cut
  at 1,000 rows (#1601).
- The Odoo and Acumatica clients now read their environment switches with one shared parser, accepting
  `1`, `true`, `yes`, or `on` (case-insensitive, whitespace-trimmed) for the allow-insecure and
  allow-writes switches (#1641).
- The what-if simulation summary's `dollar_impact` now counts only the change in the stock held:
  the safety-stock change in units times the unit cost. The lead-time demand change is reported
  apart as `pipeline_dollar_impact`, which is 0 when only the service level changes (#1634).
- Standing grant runs now record only the release groups that went out in `documents` and `value`,
  leaving failed release groups in `left_out` as `release_error` so the Exceptions inbox lists the
  standing grant run (#1640).
- Stockout, excess, planner, empirical adoption, and DDMRP routes now use one shared check that a token
  subject is at most 255 characters and contains no NUL bytes (#1642).
- The database pool's checkout now waits at most `DB_POOL_TIMEOUT` seconds (30 when unset) for a free
  connection, and requests that wait out the pool receive 503 with the detail 'The database is busy;
  try again shortly.' and `Retry-After: 5` (#1651).
- The sidebar navigation now groups its screens into Triage, Planning, Execution and Governance,
  scrolls on short windows while the sync status and Sign out stay in view, and keeps the active
  screen's button in view (#1664).
- The planner screen's views now use shared helpers for non-empty strings and finite numbers, with no
  change to their behavior (#1668).
- Creating an override or a demand signal now runs its as-of read, statistical-forecast check, and
  insert on one database connection (#1673).
- The projection setup now groups its supply lines once, so building its reviews no longer scans every
  supply line for every review (#1674).
- The read cache copies cached read results with fewer copy calls by taking immutable scalar values in
  dicts, lists, and tuples as they are (#1675).
- The planner views now share one finite-number helper instead of carrying their own copies (#1692).
- Rows read through `get_cursor()` are now plain `dict` objects keyed by column name, with repeated
  column names keeping the later column's value and no `RealDictRow` created (#1703).
- The Log, Overview, Queue and Settings views now use the shared finite-number check instead of their
  own copies (#1719).
- The second-source read now finds similar candidates from one prefix-grouped scan of the terms rows,
  so it does less work without changing the candidates (#1720).
- Demand statistics and forecast history now compute bucket totals by visiting only the days that have
  demand, not every day in the window (#1721).
- Forecast backtests now validate the history once instead of revalidating it for each candidate method
  (#1722).
- The latest-sync reads of open purchase lines and open sales lines now pick each source system's
  newest sync with a grouped join instead of a window function (#1731).
- The Work queue's drift, excess and dead stock, and stockout risk lists now use the same item
  descriptions and snooze rule, with snoozes judged against the server's UTC date (#1738).
- The planning modules now share one read of the stored system settings (#1745).
- API requests now time out after five minutes and downloads after ten minutes, with a message that the
  server took too long to answer (#1737).
- The planner, excess, and stockout decision queues now share one history filter (#1746).
- The planner, excess and stockout decision repositories now share their history and current reads
  (#1748).
- The authentication dependency for any signed-in user is now shared by the aggregate, decision
  summary, ERP mappings, parameter write-back, planner decisions, replenishment actions, settings and
  work routers (#1750).
- The drift, excess and stockout list routes now use one shared row enrichment (#1755).
- The planner, excess, and stockout decision endpoints now validate their request bodies with one
  shared set of business rules (#1751).
- The planner screens now use shared whole-number and whole-dollar formatters (#1759).
- The Acumatica, Odoo, and AIDW feed clients now share configuration helpers for required environment
  variables, CA-bundle paths, request timeouts, and CA-bundle readability checks (#1762).
- The backend now shares its two finite-number coercions, replacing the duplicated local copies in its
  API, feed, supply, and recommendation modules (#1771).
- The exceptions inbox's row model and ERP rows moved out of the router (#1775).
- The exceptions inbox's supplier and standing-grant rows moved out of the exceptions router into
  dedicated modules (#1777).
- The exceptions inbox's planning and forecast rows are now built from dedicated inbox modules, with no
  change to their behavior (#1783).
- The exceptions inbox's execution and S&OP rows are now built from dedicated inbox modules, and the
  supply-plan summary counts transfers awaiting release with the inbox's own rule instead of a copy of
  it, with no change to their behavior (#1786).
- The supply plan's models now live in a dedicated module, with the router importing them back (#1789).
- The in-flight plan-release and transfer-release reads now use the app's connections instead of
  opening their own (#1792).
- The supply plan's line builders moved out of the router into a separate module (#1795).
- DDMRP API models moved out of the router into a dedicated module (#1799).
- The parameter write-back confirm now uses at most one Odoo client for its writable Odoo pairs and
  closes it when the confirm returns or raises (#1800).
- The OData feed's query option handling moved from the router into a dedicated module,
  `app.odata.query` (#1802).
- The OData feed's row models and their flatteners now live in a dedicated module rather than in the
  router (#1803).
- The three ERP feed clients now share a common base URL validator and HTTP client builder (#1804).
- The order-minimum rows and the forecast-bias reading now read their values through the shared
  finite-number coercion, so an integer too large for a float in the bias reads as None instead of
  raising (#1818).
- The Acumatica half of the release body (preview and confirm) now lives in its own module
  (`app.aggregate.release_groups`), importable by the standing release and supply plan routes without
  going through the aggregate router (#1831).
- The ERP code mappings card on the Settings screen is now a separate panel module, so the rest of the
  view works if its script fails to load (#1806).
- The DDMRP zone-rows functions (`ddmrp_zone_rows`, `ddmrp_plan_as_of`, `ddmrp_stat_context`,
  `ddmrp_item_site_stats`) moved from the DDMRP router into `app.ddmrp.zone_rows`, which the router and
  other readers now import from (#1832).
- The purchasing budget card on the Settings screen is now a panel module of its own (#1807).
- The admin-role authorization dependency now lives in the shared authorization module rather than the
  ERP mappings router (#1836).
- The Settings screen's intermittent and lumpy items card now lives in its own panel module (#1808).
- The parameter write-back request and response models now live in their own module
  (`app.writeback.models`) rather than in the router (#1837).
- The demand-basis card on the Settings screen now loads as its own panel, so if its script fails to
  load the rest of the Settings view still renders (#1809).
- The aggregate models moved out of the router into their own module (#1838).
- The service-level card on the Settings screen is now a panel module of its own, loaded as a separate
  script (#1810).
- Recommendation models moved from the API router into a dedicated module (#1839).
- The S&OP Pydantic models moved from the router to their own module (`app.sop.models`) (#1840).
- The Demand view's signals section is now a separate panel module that loads independently, so the
  rest of the view works if its script fails to load (#1845).
- Every admin refusal in the settings, replenishment, and guidance routes now goes through one logged
  check, and the replenishment audit list route depends on `require_admin` directly (#1861).
- The Demand view's empirical reorder point section now loads as its own panel module, so the rest of
  the view works if the module is unavailable (#1871).
- The Overview's Work scorecard card is now a panel module in its own script, attached to the view
  through a panel registry (#1874).
- The Overview's Standing grants card is now a separate panel module, so the rest of the Overview
  renders if it fails to load (#1878).
- The Suppliers view's Order minimums section now lives in its own module that registers as a panel on
  the view (#1883).
- The Overview's Supply this week and Forecast overrides cards are now panel modules, loaded before the
  view and registered on `window.OverviewPanels` (#1879).
- The Supplier terms section on the Suppliers screen is now a standalone panel module (#1884).
- The S&OP review's Demand signals section now lives in its own panel module, so the rest of the review
  works if its script fails to load (#1885).
- The Buffers screen's performance section is now in its own module, so the rest of the screen works
  even if it fails to load (#1889).
- The S&OP review's Scenarios section now lives in its own panel module, registered alongside the
  Demand signals panel (#1887).
- The Aggregate view's spend and deferral blocks now live in a separate panel module, and the view
  renders without them if the panel's script does not load (#1890).
- The Releases view's Standing grants section now lives in its own panel module, so the rest of the
  screen works if its script fails to load (#1891).
- The Order plan view's transfer suggestions section is now a panel module loaded before the view and
  attached at boot through a panel registry (#1873).
- The Work queue's draft purchase order section is now a panel module loaded separately from the view
  (#1881).
- The Releases view's Transfer orders section now lives in its own panel module (#1892).
- The Overview's "Value by class" and "Exceptions today" cards are now panel modules loaded separately
  from the view (#1918).
- The Work queue's detail pane now delivers its Proposed remedy, Proposed action, service level and
  Order quantity sections through registered panel modules rather than inline in the view (#1920).
- The S&OP review's Sign-offs section is now a separate panel module, loaded before the view and
  registered as the history panel (#1922).
- The Order plan's supplier risk badge is now a panel module of its own, registered on the view's panel
  system and loaded before the view (#1924).
- The Buffers screen's Planned adjustments section is now a panel module of its own, loaded before the
  view and registered on the view's panel list (#1925).
- The Suppliers view's Second sources section now lives in its own panel module (#1927).
- The Demand view's realised accuracy is now in a separate module, and the view degrades gracefully
  when it is absent (#1929).
- The Suppliers view's Supplier risk section is now a panel module registered on
  `window.SuppliersPanels.risk` (#1928).
- The Aggregate view's "Release to ERP" panel now loads as its own module, so the view works without it
  (#1932).
- The Overview's list card measurement blocks now live in their own module, registered on
  `window.OverviewBlocks` and attached by the view at boot (#1933).
- The Overview's figures are now marked stale by any successful write made on any view, so the Overview
  re-reads them on its next visit (#1940).
- The Order plan view's suggested and chosen top-ups are now a panel module of their own, loaded before
  the view and registered on the panel registry (#1945).
- The Demand view's "Current overrides" section is now a panel module of its own, loaded before the
  view and registered on `window.DemandPanels` under the name "overrides" (#1964).
- The Work queue's decision history section is now a panel module of its own, loaded before the view
  and registered as `window.QueuePanels.history` (#1977).
- The Buffers screen's Suggested buffers section moved into its own panel module, loaded before the
  view (#1979).
- The three decision queues' routes now share a common module for their common steps: looking up the
  current row, listing decisions, recording a proposal, and counting proposals (#1992).
- The Guidance view's stamp lookup moved into a panel module of its own, registered on the view's panel
  system (#1993).
- The supplier risk rules (answer validation, sole-source count, signs, and badge) are now shared
  across the Order plan, Expedite, and Suppliers screens through a single module (#2005).
- The Guidance view's statement forms moved into their own module, `app/js/guidance-statement.js`,
  which the page loads before the view (#2011).
- Every screen's admin check now uses one shared test (`Shared.isAdmin`) that requires the who-am-I
  answer to be authenticated with the exact boolean `true`, carry a user, and have an array of roles
  containing the exact string 'admin', replacing eleven inline copies that varied in strictness
  (#2003).
- The S&OP review's forecast card now reads whether planner overrides and demand signals reduced or
  increased the forecast error, instead of showing a signed point delta (#2015).
- The Work queue's figure tiles and Why block are now rendered by a dedicated panel module (#2023).
- The Buffers screen's table now keeps its full height in the scroll region below the toolbar, so the
  view scrolls in one place instead of the table scrolling within its own region (#2038).
- The Scenario view's saved-scenarios control is now in its own module, loaded before the view (#2044).
- The Overview and Work queue's failed-read error lines now share one format that avoids a doubled full
  stop when the server's message already ends in punctuation (#2061).
- The S&OP review and Across ERPs screens' load error now carries the server's message and a Retry
  button (#2063).
- The Order plan and Expedite screens' load-error lines now include the server's message when the read
  fails, instead of a generic message (#2064).
- The Releases view and the Overview's Released orders card now show the failure's message in their
  load-error line whatever the status, not only 502 and 503 (#2065).
- The Guidance view's load error now carries the server's message when one is present, and its button
  reads "Retry" (#2066).
- The Decision log, Settings and Aggregate views' load errors now name what could not be loaded and
  include the read's own message when it carries one (#2067).
- The Suppliers view's supplier performance and order minimums load errors now carry the server's
  message, each with a Retry (#2071).
- The Order plan's suggested top-ups and transfer suggestions load errors now carry the server's
  message, each with a Retry button (#2075).
- The Releases view's Standing grants load error now carries the server's message and a Retry button
  that re-sends the reads (#2079).
- The Aggregate planning view's spend and deferrals error messages now carry the server's message when
  one is available (#2080).
- The Demand view's forecast and forecast detail load errors now carry the server's message, and their
  retry buttons read "Retry" (#2081).
- The Guidance view's stamp lookup failure now shows the server's message in its error line and a
  "Retry" button in place of the generic message and "Try again" (#2082).
- The Push to ERP view's preview and history error messages now carry the server's message when one is
  available (#2089).
- The Buffers screen's failed list now carries the server's message from the failed read, showing the
  plan's failure when the plan read failed and the zones' otherwise (#2091).
- The Order plan's transfer suggestions section now shows skeleton rows while a read is in flight,
  replacing the previous loading text (#2104).
- The Across ERPs view's empty list now shows the shared empty state — its heading, a sentence about
  ERP code mappings, and a link to Settings — with the count and limits lines hidden (#2142).
- The Releases view now shows the shared empty state when nothing has been released, with a link to the
  Order plan (#2145).
- The Aggregate view now shows the shared empty state when there is nothing to project, with a link to
  the Order plan (#2147).
- The Aggregate and Scenario pages now scroll as one page with their control bars pinned at the top,
  and the Guidance find field keeps its focus and caret when the list re-renders (#2236).
- The Work queue's rows now show whole codes and figures, wrapping within their columns rather than
  truncating them, and its history names the person who made each decision instead of showing a raw
  identifier (#2183).
- Purchase orders now show only their order number on the Expedite screen and in Work queue remedies,
  with the item code added to draft names to tell lines of the same order apart (#2198).
- Forecast corrections now propose the nearer end of what the item-site sold in its latest 30-day
  periods for forecast periods without an override or a demand signal that lie outside that range,
  instead of scaling the forecast by the measured actual over forecast (#2216).
- A dismissed stockout decision now answers its Exceptions row with the planner's reason, until it
  lapses under the Work queue's lapse rule (#2227).
- The Push to ERP screen now keeps both tables' scroll and the keyboard focus across refreshes and
  pushes, states plainly what a push will write and what is being written, and shows requested values
  and a "No answer yet" badge in its history (#2229).
- The OData feed now opens in Excel and Power BI, with a standards-shaped metadata document, full
  context addresses, an `OData-Version: 4.0` header on every answer, and a page-server route that
  preserves the address the client used (#2241).
- The Odoo sync now reads Odoo 18, 19 and 20, resolving differing field names from the server instead
  of assuming Odoo 20 names (#2190).
- A confirm of an Odoo draft purchase order now also reuses an existing order in draft, sent or
  to-approve state, alone or merged with other item-sites, when its line matches the confirmed item,
  supplier and quantity, and otherwise answers 409 naming the order and its state (#2191).
- Expedite now extends the projected stockout date by arrivals expected in time, so a line already
  covered by earlier arrivals is no longer flagged as after stockout (#2168).
- An accepted stop replenishing decision now counts as applied in the excess list, decision summary and
  feed as soon as the ERP no longer buys the item, with reorder point and max at 0 or unset and nothing
  on order (#2217).
- Exception rows for waiting orders and transfers now name the item at risk of stockout they hold, and
  stockout rows name the oldest waiting order, while orders in other ERP statuses are no longer listed
  as waiting (#2176).
- DDMRP buffer adjustment factors now average the factors covering each day of the coming lead time,
  rather than using only the factor active on the as-of date (#2177).
- Item-sites managed by a DDMRP buffer no longer appear in the reorder-point drift list or decision
  summaries, and an accepted decision on one shows as buffered in the OData Decisions set (#2180).
- Forecast-basis safety stock now rests on the backtest's unseen error, shown as `unseen_mae` alongside
  `mae`, instead of the winner's own error (#2186).
- The aggregate projection now counts only the days from its start date on in the first month for
  projected on-hand, shortfall and planned orders, dating first-month orders from the start date, while
  the displayed monthly demand stays the whole month's (#2166).
- Intermittent and lumpy forecasts are now halved for every empty bucket after the last sale beyond the
  longest gap between two sales, in the forecast and its backtest alike (#2222).
- Failed ERP pushes now name the item and site and the requested values, and give a plain reason for
  the failure in the confirm answer, history, and Exceptions inbox (#2226).
- Proposed DDMRP adjustment factors now count a forecast period AIERP proposes to correct with the
  proposed quantity, and each proposal carries the uncorrected daily demand alongside the corrected
  forecast daily demand (#2228).
- Odoo supplier terms now follow Odoo's own rules for which prices count, expanding template prices to
  each coded variant, converting minimum quantities into the item's unit, marking the first returned
  price as the default, and replacing all stored Odoo terms on each successful sync (#2193).
- An order or transfer deleted in the ERP is now marked Missing on the next read and no longer counts
  as in-flight supply (#2204).
- A further need for the same site and supplier now goes out under the next free origin tag, such as
  `(2)` or `(3)`, instead of being refused, and a confirm is refused with 409 naming the order when
  another release has taken its tag in the meantime (#2205).
- On phones the page now scrolls as one, with long lists keeping their own scroll capped at 75% of the
  window height and each new screen opening at its header (#2184).
- The Expedite list and the stockout remedy now name an Odoo purchase line's order by its number, where
  they showed the database's name; a line stored before this takes its number at the next sync (#2197).
- At 1000 px and below, the Exceptions table becomes a stack of cards with the column heads hidden from
  sight but still read out, links and buttons at least 44 px high, and no sideways scrolling (#2185).
- At 901 to 1279 px the sidebar now runs as a top bar with the list and detail panes side by side below
  it, and the Work queue, Demand, Across ERPs and Exceptions tables adjust their columns so their text
  fits without sideways scrolling (#2187).
- Odoo purchase and sales order lines now count as open only while a move is still to be done, and an
  Odoo sync zeroes previously open lines that no longer have such a move (#2200).
- An Odoo purchase order now counts from the day it was confirmed, falling back to its order deadline
  when it has no confirmation day (#2201).
- A delivery now counts as on time when it arrives by the promised date on its Odoo order line, falling
  back to the planned date on older Odoo versions or when no promised date is set (#2202).
- The Work queue's Excess and dead stock list now shows "Applied · Stop replenishing" with a note
  that the ERP no longer buys the item for the site when an accepted stop has been carried out, and a
  new decision starts as not applied (#2218).
- Open on an Exceptions row now lands on its item-site in Demand, Buffers or Expedite: the row is
  chosen or marked and centred, a filter chip that hides it gives way to All, and a line says so when
  the screen does not hold it (#2220).
- A disabled button now fades the same way in every variant, primary, secondary or plain, with a
  default cursor, and pointing at one no longer changes its colours; enabled buttons look and
  respond as before. Controls with a disabled style of their own keep it (#2286).
- The Work queue detail pane now shows the figure tiles and the Decision block with its Accept, Dismiss
  and Snooze buttons without scrolling, with the Why block below the Decision block (#2288).
- The Overview now shows the "Needs a decision, largest money first" region right after the list cards,
  with the Work scorecard and Standing grants cards at the end (#2290).
- Deciding a row in the Work queue now keeps the keyboard with the decision form and the decided row,
  and a linked row is centred in the list with filters that would hide it reset (#2223).
- A buffer candidate's reason now rounds its lead time half up to whole days, matching the Buffers
  screen's Lead time column, while the row's lead time itself stays unrounded (#2292).
- Expedite and Buffers now keep their scroll position and keyboard focus when they redraw, starting at
  the top for a newly chosen chip or a new session, and a proposed adjustment factor now shows when its
  forecast was corrected from an earlier figure (#2240).
- The Demand list and the Settings "Intermittent and lumpy items" table now head the column "Demand
  pattern" instead of "Class", and the Demand filter chips are labelled "Demand pattern filter"
  (#2295).
- Suppliers, Releases, S&OP and the Order plan now keep your focus, caret and scroll position when they
  redraw, starting a newly chosen window, filter, supplier or row at its top (#2238).
- The Demand screen now names forecast methods in plain words — Average, Simple smoothing, Damped
  trend, Seasonal and Irregular demand — instead of their internal codes, wrapping long names onto a
  second line and showing an em dash when no method is given (#2379).
- On the Releases screen, columns of bare figures — money, quantities and counts — now stand at the
  right with their headings above them, while word, date, delay and Data age columns stay at the left
  (#2385).
- Order plan lines now explain each quantity in plain words, naming what set it, each fitting step that
  changed it with the quantity after each step, and the result, with large numbers carrying thousands
  separators (#2393).
- Table heads on the planner screens now use the same size, weight, colour, capitals and letter spacing
  as the screen design, except where that would make a table scroll sideways at a 1024px viewport, and
  row labels inside tables keep their existing look (#2395).
- The Exceptions inbox now shows unacknowledged answered rows as "Answered" — with the snooze date when
  snoozed — and lists unanswered rows before answered rows (#2297).
- Numeric figures and their heads on the Suppliers screen now stand right, while text columns stay left
  (#2321).
- Figure columns in Across ERPs, the Demand screen's signals and the Overview's value by class now
  align to the right, while the text columns stay at the left (#2323).
- A call now renews the sign-in ahead of its first send when the stored token has under 30,000
  milliseconds left, so calls go out with a fresh token instead of waiting for a 401 (#2312).
- Figure columns on the Order plan, Expedite and Push to ERP now sit at the right of their columns,
  with text columns staying at the left (#2318).
- Numeric heads and figure cells on the S&OP screen now align right, while row labels, word rows and
  named text columns stay at the left (#2322).
- The Buffers table now right-aligns the Net flow, Order, On hand and Priority figures, with the
  on-hand figures lining up across rows regardless of their status badges (#2324).

### Removed
- The unused CORS_ORIGINS setting, AUTH_ALGORITHM setting, get_current_user dependency, and
  require_any_role dependency are removed (#1736).

### Fixed
- Release tracking counted a promised date that was only the ERP's default as lateness; it now
  judges lateness by the expected date, as Expedite does (#643).
- The drift CSV export's `safety_stock_units` column shows whole units (#674).
- A computed quantity that floating-point error put just above a whole number no longer rounds
  up one unit too many (#763).
- Each Odoo purchase line keeps its own identity on the Expedite list (#815).
- Open purchase lines are read from each ERP's newest sync, so one ERP's sync no longer hides
  another's lines (#871).
- The 0.2.0 entry left out item descriptions on the Expedite and Releases screens (#628) and on
  the drift, excess and stockout lists (#637), both merged before the version change.
- A clipboard copy on the Expedite screen that settles after the open draft has changed is
  dropped, so it no longer updates the status, focus, or selection of the draft that is open when
  it settles (#1322).
- Spec 638, the Work queue's proving test, no longer fails now and then under load: its checks of
  the item/site cell and the detail pane retry until they read the row the list re-rendered; the
  product is unchanged (#1470).
- A designated DDMRP item-site with an ok zone no longer gets a reorder-point decision row in the Push
  to ERP preview or confirm, whether or not its buffer row is outstanding (#1586).
- The Order plan screen now disables the horizon select and Refresh button, and the top-up checkboxes
  in a supplier's block, while that block's release confirm is in flight, leaving top-up checkboxes in
  other blocks enabled, so the confirm's outcome or error is shown when it answers (#1594).
- The SBA intermittent-demand forecast now starts its smoothed interval at the first non-zero
  quantity's position, counted from 1, instead of at 1 (#1599).
- A returned pooled database connection is no longer reachable through its handle, and a cursor that
  cannot be opened no longer masks the original error (#1610).
- Fixed a database connection pool stall when the connection factory changed while idle connections
  from an earlier factory were still open (#1611).
- The database connection pool no longer blocks the garbage collector or loses a pooled connection when
  the collector finalizes it before close, keeping the pool's open-connection count exact (#1612).
- A pooled database connection that the database closed while it sat idle is no longer handed out, and
  the request that would have taken it gets a working connection instead (#1613).
- Recommendations no longer count a release as on-order supply when its ERP status is completed,
  closed, or canceled (#1637).
- The Acumatica client now rejects an integer too large to convert to a float as a malformed field
  instead of leaking an overflow (#1652).
- The pair-scoped readers for demand statistics, counted overrides, counted signals, and open sales and
  purchase lines now take any number of item-sites (#1665).
- The Work queue's decision history now follows the selected row, so a saved decision no longer
  replaces the history shown for a row that is no longer selected (#1666).
- Migration logging setup now leaves existing loggers enabled, so migrations run in the test process no
  longer disable the app's loggers (#1670).
- `GET /api/exceptions` now opens one database connection before reading its sources, so a full
  database pool answers the request with one 503 (#1672).
- The Work queue now drops a late re-read that lands after a decision save or while a form is open,
  keeping the lists, selection, open form and its typed reason, and the last-load time (#1712).
- The Settings screen now keeps the text typed into a number row and restores keyboard focus to the
  same control when the view re-renders, without focusing a control that is now disabled (#1734).
- Request validation errors now answer 422 with values a JSON response cannot carry, such as NaN,
  infinity, and lone surrogates, rendered as text instead of 500 (#1767).
- Requests with a JSON body holding a lone surrogate, and inventory-item create or update requests with
  a NUL byte in a text field, now answer 422 instead of 500 (#1769).
- The lone-surrogate check now skips routes that take no body and no longer answers 500 for JSON bodies
  it cannot decode (#1796).
- Odoo's and AIDW's base URL validation now rejects a path of only slashes, which a previous
  refactoring had let through (#1850).
- The S&OP review's whole-dollar figures now place the minus sign before the dollar sign for negative
  values (as in -$91,853), and a figure that rounds to zero reads $0 (#1957).
- The Scenario screen's lever fields now stand in one row, and Enter in the scenario's name or in a
  class level no longer runs the scenario (#2014).
- Negative whole-dollar figures now read with the minus before the dollar sign (-$5, not $-5), and a
  figure that rounds to zero reads $0, on the seven screens that now share one whole-dollar
  formatter (#2022).
- The Work queue's draft PO form now treats a blank quantity or unit price as missing rather than as 0,
  so the Preview and Create buttons stay disabled until both are entered (#2012).
- The Work queue's snooze due date and the release panel's month options now count from the UTC
  calendar, the server's own, so a browser in any timezone gets the correct date and month (#2025).
- The Order plan's running top-up line now adds the chosen values in whole cents, so a total that meets
  the minimum no longer reads as still short by a fraction of a cent (#2030).
- The standing grants runs table on the Releases view now counts failed release groups apart from
  held-back entries, badges a released run that left out at least one failed release group as "Partly
  released", and reads the failed count in the Reason column when the run has no own reason (#2031).
- The Overview now draws only each region's latest read: an older read that lands after a newer one
  no longer replaces the current figures, and a failed one no longer shows its error or drops its
  card over them. A read still out at sign-out no longer refills the emptied regions (#2034).
- The Demand list's "Has overrides" marker now reflects the reloaded detail's overridden-bucket count
  once another row is chosen after a save or withdrawal (#2036).
- A failed request's error message now reads a non-string detail as text — a validation list as
  `<field>: <message>` entries, an object's message, anything else as its JSON — instead of the
  detail's raw JSON (#2045).
- The Exceptions and Expedite views' shared table, empty-note and skeleton-block styles are now scoped
  to each view's root, so one view's stylesheet no longer restyles the other's elements (#2068).
- The aggregate projection now counts a past-due open purchase line as promised on the start date when
  it is within 90 days, and drops a line promised more than 90 days before the start (#2155).
- Acumatica parameter write-back now resolves a numeric site to its warehouse code via INSite before
  any ItemWarehouse request, and fails if the site is not found (#2209).
- The Suppliers screen now shows all five of its sections in a single scrolling column with the window
  select pinned at the top, and the first table's region is as high as its rows up to eight, with a
  longer table scrolling inside it (#2224).
- A second click from a double-click or a quick tap on a phone no longer fires a different button or
  link than the one the first click pressed, so a confirmation is not accidentally sent by the second
  tap (#2233).
- The Settings screen now keeps the keyboard focus and scroll position when it re-renders after a
  change, returning focus to the control that held it or to its row when that control is gone (#2237).
- After signing in, the page now returns to the screen and query it was on before sign-in, instead of
  opening the Overview (#2213).
- Release tracking now shows released orders from their last known state, with the ERP error and when
  each order was last checked, instead of failing when Acumatica cannot be read (#2178).
- Aggregate, Across ERPs, Guidance and Scenario now keep the keyboard focus and scroll positions when
  they redraw, and move focus to the relevant confirmation, loading, summary or error message after an
  action (#2239).
- Codes, amounts and buttons now stay on one line on Exceptions, Across ERPs, Settings and the
  Overview, with figure heads aligned to their figures and no sideways scrolling where the view owns
  its scroll (#2181).
- Stockout risk rows now move their days of cover and run-out date on for open orders arriving in time,
  matching the Expedite list (#2172).
- Draft purchase orders can now be created on Odoo 18 and 19 as well as 20, with the line's price kept
  as entered (#2192).
- Odoo syncs now include item-sites that have sold out, storing them with zero on hand so they appear
  on the stockout list (#2194).
- A single odd ERP record no longer stops a whole sync: a supplier code may be as long as a vendor's
  name (the API takes up to 255 characters), item codes over 64 characters are left out, negative costs
  and lead times are read as unknown, receipt lines without a vendor are skipped and counted, and sync
  results report how many records were skipped (#2196).
- Release previews and confirms now look up unanswered release attempts in the ERP before planning, so
  orders found there count as released and no duplicate is created, and planning answers 502 with no
  plan or row written when the ERP cannot be read (#2211).
- The Overview's "Applied in the ERP" tile now gives its progress bar the same share wording as the
  tile note — "Less than 1%", "More than 99%" or a whole percent — so the bar and the note never differ
  (#2291).
- Redraws now restore focus to the same control among look-alike parts, keep scroll places while
  controls are disabled or placeholders show and when lists temporarily shorten, and put a number
  field's caret at the end of its number (#2346).
- A released order now stops counting as on its way only when its own ERP's feed carries it, so an
  order number shared by Acumatica and Odoo no longer hides either order (#2391).

### Security
- `opentelemetry-api` is pinned to 1.45.2, which fixes CVE-2026-126360 (#1180).
- Admin access is now granted only by the admin role, and an admin group no longer grants admin rights
  (#1595).
- An unset or empty AUTH_MODE now fails closed, rejecting every token instead of falling back to
  development mode (#1646).
- JWT validation now refetches the IdP key set once, at most once per minute, when a token's kid is
  missing from the cached set, so newly rotated keys are picked up without waiting for the cache to
  expire (#1667).
- The served page now sends Content-Security-Policy, X-Content-Type-Options, X-Frame-Options, and
  Referrer-Policy headers (#1747).
- CSV exports now guard text cells that begin with a tab or carriage return, in addition to `=`, `+`,
  `-` and `@`, by prefixing a single quote so a spreadsheet never evaluates the cell as a formula
  (#2000).

## [0.2.0] - 2026-10-25

Everything built since the 0.1.0 repository was created. Issue numbers are given where known;
the code is the authority for details.

### Added

**Foundation**
- Product bootstrap: FastAPI backend, Alembic migrations, the proving-test harness, the
  CodeAgent contract gate and CI.
- Read models for item-sites, demand events, lead-time observations, on hand and open purchase
  lines, filled by the sync from the AIDW feed (Acumatica) and by a direct Odoo connector.
- Bearer-token authentication on every route except the health probe, Keycloak sign-in (PKCE)
  for the planner screen, and admin-only routes for every change to shared data.
- Pinned backend dependencies (`backend/constraints.txt`).

**Replenishment**
- Demand statistics with demand classes, lead-time statistics with an outlier fence, and
  recommended safety stock and reorder points, each with its inputs and arithmetic.
- Drift (the ERP's reorder point against the recommendation), recommendation changes explained
  by input, dead and excess stock, and stockout risk counting open purchase supply, with CSV
  exports.
- Planner decisions (accept, dismiss with a reason, snooze) for drift, excess and stockout
  rows, applied-tracking and a decision summary.

**Demand planning**
- Per-item-site forecasts chosen by backtest, forecast accuracy (backtest and realised against
  snapshots), planner overrides with a reason, and a setting for history or forecast as the
  reorder basis.

**Scenarios and aggregate planning**
- What-if simulation (service level, demand and lead-time levers) and saved scenarios.
- The monthly aggregate projection by site with the planned orders the policy would place,
  monthly purchase budgets (#503), spend against budget (#508, #512, #513) and deferral
  candidates for over-budget months (#520, #529).

**Execution**
- Release of a month's planned orders to Acumatica as on-hold purchase orders: preview, admin
  confirm, idempotent by origin, audited (#534, #537, #538, #542, #543, #556, #558).
- Release tracking and the Releases screen: late, awaiting approval (including pending
  approval), partly received, open, received, cancelled, missing (#560, #565, #567, #573, #574).
- Released orders awaiting ERP approval count as on-order supply, so they are never planned
  twice (#577).
- Draft purchase orders in Odoo from the Work queue, audited, behind a write switch.
- An Overview card for released orders (#583).
- Supplier delivery performance: on-time rate, lateness and lead-time spread per supplier, with
  default promised dates (on or before the order date) not counted as promises (#603, #604,
  #605, #613).
- The expedite list and screen: open purchase lines that are late or due after the item runs
  out, ranked by urgency (#607, #608).
- Supplier names on the Suppliers, Expedite and Releases screens, and item descriptions in the
  expedite and release answers, from the ERP master data (#617, #618, #619, #627).

**Data and operations**
- Feed status (`GET /api/feed/status`) and real "Synced" / "Data through" labels in the planner
  (#572, #581).
- An OData v4 feed for Excel and other machine consumers, on its own credential.
- A Docs check for Markdown-only pull requests (#601), and backend CI that runs when `docs/`
  changes (#616).

### Changed
- Inventory-item create, update and delete require the admin role (#586).
- Defaults copied from another product were replaced with AISCP's (#589).
- `backend/run_tests.sh` starts its own test database container (#590).

### Fixed
- The bootstrap entry above named a `supplier_lead_times` resource; the read model that shipped
  is `lead_time_observations`.

## [0.1.0] - 2026-08-25

### Added
- Initial repository: product vision, licence, and the CodeAgent product configuration.

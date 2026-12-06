-- e2e seed: the data the order plan journey proof walks, loaded once
-- into the freshly migrated database with plain psql.
--
-- Everything here is synthetic: the supplier, its items, the site and
-- every id and business key are invented for the e2e proofs, and each
-- one starts with e2e-. Every date counts back from current_date (the
-- on-hand snapshots as of now()), so the backend plans the same way on
-- whatever day the seed loads.
--
-- The shape: one supplier, SUP-E2E, selling two of its items at the
-- site MAIN with ordering terms; a year of daily shipments for those
-- two items (the third, E2E-C, has none); on-hand for all three at
-- MAIN; and five observed lead times per item, each promised on the
-- day it was received.

-- The supplier.
INSERT INTO suppliers (id, supplier_code, vendor_code, name, status, source_system)
VALUES ('e2e-supplier-sup-e2e', 'SUP-E2E', 'V-E2E', 'E2E Supply Co', 'Active', 'acumatica');

-- The item-sites: three items at MAIN, each with a 12-day master lead
-- time.
INSERT INTO item_sites (id, item_code, site_code, unit_cost, master_lead_time_days, source_system)
VALUES
    ('e2e-item-site-e2e-a', 'E2E-A', 'MAIN', 12.5, 12, 'acumatica'),
    ('e2e-item-site-e2e-b', 'E2E-B', 'MAIN', 4, 12, 'acumatica'),
    ('e2e-item-site-e2e-c', 'E2E-C', 'MAIN', 8, 12, 'acumatica');

-- On hand at MAIN, as of now.
INSERT INTO on_hand (id, item_code, site_code, quantity_on_hand, as_of, source_system)
VALUES
    ('e2e-on-hand-e2e-a', 'E2E-A', 'MAIN', 40, now(), 'acumatica'),
    ('e2e-on-hand-e2e-b', 'E2E-B', 'MAIN', 2000, now(), 'acumatica'),
    ('e2e-on-hand-e2e-c', 'E2E-C', 'MAIN', 25, now(), 'acumatica');

-- Demand: one shipment per day from current_date - 365 through
-- current_date - 1 for E2E-A and E2E-B at MAIN, each day's quantity
-- the item's base plus the day of the week modulo 3.
INSERT INTO demand_events (
    id,
    business_key,
    item_code,
    site_code,
    quantity,
    occurred_on,
    event_type,
    source_system
)
SELECT
    'e2e-demand-' || item.item_code || '-' || to_char(days.day, 'YYYY-MM-DD'),
    'e2e-demand-' || item.item_code || '-' || to_char(days.day, 'YYYY-MM-DD'),
    item.item_code,
    'MAIN',
    item.base + (extract(dow from days.day) % 3),
    days.day,
    'shipment',
    'acumatica'
FROM (VALUES ('E2E-A', 10), ('E2E-B', 4)) AS item (item_code, base)
CROSS JOIN (
    SELECT current_date - 365 + n AS day
    FROM generate_series(0, 364) AS n
) AS days;

-- Lead times: five observed receipts per item, from SUP-E2E at MAIN,
-- received 30, 60, 90, 120 and 150 days before current_date and
-- ordered 10, 12, 14, 11 and 13 days before they were received, each
-- promised on the day it was received. lead_time_days is not
-- inserted: the database generates it from the two dates.
INSERT INTO lead_time_observations (
    id,
    business_key,
    supplier_code,
    item_code,
    site_code,
    ordered_on,
    received_on,
    promised_on,
    source_system
)
SELECT
    'e2e-lead-time-' || item.item_code || '-' || obs.received_before,
    'e2e-lead-time-' || item.item_code || '-' || obs.received_before,
    'SUP-E2E',
    item.item_code,
    'MAIN',
    current_date - obs.received_before - obs.ordered_before,
    current_date - obs.received_before,
    current_date - obs.received_before,
    'acumatica'
FROM (VALUES ('E2E-A'), ('E2E-B')) AS item (item_code)
CROSS JOIN (
    VALUES (30, 10), (60, 12), (90, 14), (120, 11), (150, 13)
) AS obs (received_before, ordered_before);

-- Terms: the supplier's ordering terms for the two items it sells.
INSERT INTO supplier_terms (
    id,
    business_key,
    source_system,
    item_code,
    supplier_code,
    min_order_qty,
    lot_size,
    lead_time_days,
    is_default
)
VALUES
    (
        'e2e-supplier-terms-e2e-a',
        'e2e-terms-e2e-a',
        'acumatica',
        'E2E-A',
        'SUP-E2E',
        50,
        10,
        12,
        true
    ),
    (
        'e2e-supplier-terms-e2e-b',
        'e2e-terms-e2e-b',
        'acumatica',
        'E2E-B',
        'SUP-E2E',
        50,
        10,
        12,
        true
    );

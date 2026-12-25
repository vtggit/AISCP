// Proving spec for AIERP issue #2181 — the freeform layout of the
// Exceptions, Across ERPs, Overview and Settings views: no word
// breaks, no sideways scroll where the view owns its scroll, and
// figures that end where their heads end.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with page.route (the catch-all 404 first, then the
// named mocks; bootAs from app/tests/session.js signs in the auth
// routes last, so they answer first). The answers carry long codes
// and amounts up to nine digits. The pass runs one test through
// 1280x720, 1440x900, 1920x950 and 390x844: each view is measured
// in one page.evaluate call, so a re-render between steps cannot
// split a check. The test is TOP-LEVEL and its title is the full
// proof name ("issue2181 freeform").

const { test, expect } = require('@playwright/test');
const { bootAs } = require('./session');

test.setTimeout(120000);

function entry(overrides) {
  return Object.assign(
    {
      key: 'demo.filler',
      scope: 'system',
      type: 'boolean',
      allowed: null,
      default: false,
      description: 'A filler setting.',
      value: false,
      source: 'default',
      editable: true,
      updated_by: null,
      updated_by_name: null,
      updated_at: null,
    },
    overrides,
  );
}

const SETTINGS = [
  entry({
    key: 'demo.six',
    scope: 'system',
    type: 'enum',
    allowed: [
      'alpha-long-choice',
      'bravo-long-choice',
      'charlie-long-choice',
      'delta-long-choice',
      'echo-long-choice',
      'foxtrot-long-choice',
    ],
    default: 'alpha-long-choice',
    value: 'alpha-long-choice',
    description: 'The six choices of the layout proof.',
  }),
  entry({ key: 'demo.switch', default: true, value: true }),
];

const SUMMARY = {
  total: {
    accepted: { money: 123456789, count: 123456789 },
    applied: { money: 98765432, count: 98765432 },
    outstanding: { money: 1234567, count: 1234567 },
  },
  drift: {
    accepted: { money: 123456789, count: 10 },
    applied: { money: 987654, count: 9 },
    dismissed: { count: 1234 },
  },
  excess: {
    accepted: { money: 9876543, count: 8 },
    applied: { money: 12345, count: 7 },
    dismissed: { count: 123456789 },
  },
  stockout: {
    accepted: { money: 123456, count: 6 },
    applied: { money: 54321, count: 5 },
    dismissed: { count: 678 },
  },
};

function acrossSite(siteCode, onHand, daily, days, reorder, suggested) {
  return {
    site_code: siteCode,
    on_hand_units: onHand,
    daily_demand: daily,
    days_of_cover: days,
    reorder_point_units: reorder,
    suggested_order_quantity: suggested,
    stockout_category: null,
    excess_units: 0,
  };
}

const ACROSS = {
  as_of: '2026-12-01',
  rows: [
    {
      source_code: 'ITEM-LONG-987654321',
      target_code: 'ITEM-LONG-012345678',
      description: 'Long coded item',
      sides: [
        {
          source_system: 'acumatica',
          item_code: 'ITEM-LONG-987654321',
          sites: [
            acrossSite('SITE-LONG-12345', 123456789, 123.4, 12.3, 1234, 1234),
            acrossSite('SITE-LONG-76543', 98765, 12.34, 1.23, 123, 456),
          ],
          on_hand_units: 123556554,
        },
        {
          source_system: 'odoo',
          item_code: 'ITEM-LONG-012345678',
          sites: [
            acrossSite('SITE-OTHER-1234', 87654321, 98.76, 9.87, 9876, 8765),
            acrossSite('SITE-OTHER-5432', 4321, 9.87, 0.98, 98, 76),
          ],
          on_hand_units: 87658642,
        },
      ],
      opportunity: false,
      short_side: null,
      excess_side: null,
    },
  ],
};

const EXCEPTIONS = {
  rows: [
    {
      key: 'ex-long-1',
      kind: 'stockout_likely',
      title: 'Stockout likely',
      item_code: 'ITEM-LONG-123456789',
      site_code: 'SITE-LONG-12345678',
      detail: 'Needs review',
      detected_on: '2026-12-20',
      severity: 'high',
      acknowledged: false,
      new: true,
      view: '#/queue?kind=stockout',
    },
    {
      key: 'ex-long-2',
      kind: 'forecast_bias',
      title: 'Forecast bias',
      item_code: 'ITEM-LONG-987654321',
      site_code: 'SITE-LONG-87654321',
      detail: 'Needs review',
      detected_on: '2026-12-19',
      severity: 'medium',
      acknowledged: false,
      new: false,
      view: '#/queue?kind=drift',
    },
  ],
  counts: { new: 1, high: 1, medium: 1, acknowledged: 0 },
  sources_failed: [],
};

const IMPACT = {
  summary: {
    item_sites: 2,
    current_value: 123456789.12,
    empirical_value: 987654321.98,
    dollar_delta: 864197532.86,
    item_sites_without_unit_cost: 0,
    switch_on: true,
  },
  item_sites: [
    {
      item_code: 'ITEM-LONG-123456789',
      site_code: 'SITE-LONG-12345678',
      demand_class: 'intermittent',
      unit_cost: 123.45,
      current_reorder_point: 123456789,
      empirical_reorder_point_units: 987654321,
      reorder_point_units_delta: 864197532,
      dollar_delta: 123456789.12,
    },
    {
      item_code: 'ITEM-LONG-987654321',
      site_code: 'SITE-LONG-87654321',
      demand_class: 'lumpy',
      unit_cost: 98.76,
      current_reorder_point: 87654321,
      empirical_reorder_point_units: 123456789,
      reorder_point_units_delta: 35780268,
      dollar_delta: -98765432.1,
    },
  ],
};

const CURVE = {
  as_of: '2026-12-01',
  by_class: false,
  service_target: 'fill_rate',
  holding_rate: 0.25,
  classes: [
    {
      abc_class: 'A',
      item_sites: 2,
      fill_rate_item_sites: 2,
      current_level: 0.95,
      points: [
        {
          level: 0.95,
          safety_stock_units: 123456789,
          safety_stock_value: 123456789.12,
          holding_cost: 98765432.1,
          holding_cost_delta: null,
          current: true,
          expected_fill_rate: 0.9876,
        },
        {
          level: 0.99,
          safety_stock_units: 987654321,
          safety_stock_value: 987654321.98,
          holding_cost: 246913580.49,
          holding_cost_delta: 147222148.39,
          current: false,
          expected_fill_rate: 0.9999,
        },
      ],
    },
  ],
};

const REACHED = {
  as_of: '2026-12-01',
  days: 30,
  snapshot_dates: 30,
  unclassified_item_sites: 0,
  classes: [
    {
      abc_class: 'A',
      item_sites: 2,
      item_site_days: 60,
      days_in_stock: 59,
      share_in_stock: 0.9833,
      level: 0.95,
    },
  ],
};

const BASIS = {
  compared_buckets: 123456789,
  history_wape: 0.1234,
  forecast_wape: 0.2345,
  value_added: 0.1111,
  item_sites: [
    {
      item_code: 'ITEM-LONG-123456789',
      site_code: 'SITE-LONG-12345678',
      compared_buckets: 123456789,
      history_wape: 0.1234,
      forecast_wape: 0.2345,
      value_added: 0.1111,
    },
    {
      item_code: 'ITEM-LONG-987654321',
      site_code: 'SITE-LONG-87654321',
      compared_buckets: 98765432,
      history_wape: 0.2345,
      forecast_wape: 0.3456,
      value_added: -0.1111,
    },
  ],
};

async function mockApi(page) {
  await page.route('**/api/**', (route) =>
    route.fulfill({ status: 404, json: { detail: 'Not found.' } }),
  );
  const json = (body) => (route) => route.fulfill({ status: 200, json: body });
  await page.route('**/api/feed/status', json({
    synced_at: '2026-12-01T00:00:00Z',
    oldest_synced_at: '2026-12-01T00:00:00Z',
    data_through: '2026-12-01',
  }));
  await page.route('**/api/decisions/summary', json(SUMMARY));
  await page.route('**/api/drift*', json([]));
  await page.route('**/api/excess*', json([]));
  await page.route('**/api/stockout*', json([]));
  await page.route('**/api/aggregate/releases', json({
    as_of: '2026-12-01',
    orders: [],
    counts: { awaiting_approval: 0, late: 0, partly_received: 0, received: 0 },
  }));
  await page.route('**/api/exceptions*', json(EXCEPTIONS));
  await page.route('**/api/exceptions/proposals*', json({ acknowledged: 8, proposed: 6 }));
  await page.route('**/api/erp-sources', json({ sources: [], sources_failed: [] }));
  await page.route('**/api/cross-erp/items', json(ACROSS));
  await page.route('**/api/erp-currencies', json({ reporting_currency: 'USD', sources: [] }));
  await page.route('**/api/settings', json(SETTINGS));
  await page.route('**/api/recommendations/intermittent-impact', json(IMPACT));
  await page.route('**/api/service-levels/curve', json(CURVE));
  await page.route('**/api/service-levels/reached', json(REACHED));
  await page.route('**/api/forecast/accuracy/basis*', json(BASIS));
  await page.route('**/api/erp-mappings', json([]));
  await page.route('**/api/erp-mappings/suggestions', json([]));
  await page.route('**/api/purchase-budgets', json([]));
}

// One measurement pass per view: every element the check names is
// found and measured here, in a single page.evaluate call.
function measureView(view) {
  function rect(el) {
    const r = el.getBoundingClientRect();
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
  }
  function inside(frame, el) {
    const f = rect(frame);
    const e = rect(el);
    return e.left >= f.left - 1 && e.top >= f.top - 1 && e.right <= f.right + 1 && e.bottom <= f.bottom + 1;
  }
  function lineCount(el) {
    if (!(el.textContent || '').trim()) return 0;
    const range = document.createRange();
    range.selectNodeContents(el);
    return Array.from(range.getClientRects()).filter((r) => r.width > 0).length;
  }
  function wordBroken(el) {
    const node = el.firstChild;
    if (!node || node.nodeType !== 3) return false;
    const text = el.textContent || '';
    const re = /\S+/g;
    let match;
    while ((match = re.exec(text)) !== null) {
      const range = document.createRange();
      try {
        range.setStart(node, match.index);
        range.setEnd(node, match.index + match[0].length);
      } catch (error) {
        return false;
      }
      if (Array.from(range.getClientRects()).filter((r) => r.width > 0).length !== 1) return true;
    }
    return false;
  }
  function css(el, prop, pseudo) {
    return getComputedStyle(el, pseudo || null).getPropertyValue(prop);
  }
  const nav = document.querySelector('.nav');
  const active = document.querySelector('.view.is-active');
  const result = {
    view,
    viewport: { width: window.innerWidth, height: window.innerHeight },
    doc: {
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    },
    viewNoSideScroll: active ? active.scrollWidth <= active.clientWidth + 1 : false,
    nav: nav
      ? {
          scrollbarWidth: css(nav, 'scrollbar-width'),
          scrollbarColor: css(nav, 'scrollbar-color'),
          trackBackground: css(nav, 'background-color', '::-webkit-scrollbar-track'),
          trackColor: css(nav, 'background', '::-webkit-scrollbar-track'),
        }
      : null,
  };
  if (view === 'overview') {
    const cards = Array.from(document.querySelectorAll('.ov-card-figures'));
    result.figures = cards.map((card) => {
      const values = Array.from(card.querySelectorAll('.ov-figure-value'));
      // The gap between the amounts' own text: a grid cell keeps its
      // place even when the amount inside it runs on into the next.
      const ends = values.map((value) => {
        const range = document.createRange();
        range.selectNodeContents(value);
        return range.getBoundingClientRect();
      });
      const gaps = [];
      for (let i = 1; i < ends.length; i += 1) {
        gaps.push(ends[i].left - ends[i - 1].right);
      }
      return {
        count: values.length,
        values: values.map((value) => ({
          text: (value.textContent || '').trim(),
          oneLine: lineCount(value) === 1,
          inside: value.parentElement ? inside(value.parentElement, value) : false,
        })),
        minGap: gaps.length ? Math.min.apply(null, gaps) : null,
      };
    });
  } else if (view === 'exceptions') {
    result.links = Array.from(document.querySelectorAll('.ex-open-link')).map((link) => ({
      text: (link.textContent || '').trim(),
      oneLine: lineCount(link) === 1,
      inside: link.parentElement ? inside(link.parentElement, link) : false,
      whiteSpace: css(link, 'white-space'),
    }));
  } else if (view === 'across') {
    result.regions = Array.from(document.querySelectorAll('.across-site-region')).map((region) => ({
      scrollWidth: region.scrollWidth,
      clientWidth: region.clientWidth,
      noSideScroll: region.scrollWidth <= region.clientWidth + 1,
    }));
    result.tables = Array.from(document.querySelectorAll('.across-table')).map((table) => ({
      minWidth: css(table, 'min-width'),
      heads: Array.from(table.querySelectorAll('thead th')).map((th) => ({
        text: (th.textContent || '').trim(),
        whiteSpace: css(th, 'white-space'),
        verticalAlign: css(th, 'vertical-align'),
        wordBroken: wordBroken(th),
      })),
      cells: Array.from(table.querySelectorAll('tbody td')).map((td) => ({
        oneLine: lineCount(td) === 1,
        inside: inside(table, td),
      })),
    }));
  } else if (view === 'settings') {
    const configs = [
      { selector: '.intermittent-impact-table', figureCols: [3, 4, 5], nowrapCols: [0, 1, 2] },
      { selector: '.service-curve-table', figureCols: [1, 2, 3, 4, 5], nowrapCols: null },
      { selector: '.demand-basis-table', figureCols: [2, 3, 4, 5], nowrapCols: null },
    ];
    result.tables = configs.map((config) => {
      const table = document.querySelector(config.selector);
      if (!table) return { selector: config.selector, found: false };
      const heads = Array.from(table.querySelectorAll('thead th'));
      const firstRow = table.querySelector('tbody tr');
      const cells = Array.from(firstRow ? firstRow.cells : []);
      return {
        selector: config.selector,
        found: true,
        heads: heads.map((th) => ({
          text: (th.textContent || '').trim(),
          textAlign: css(th, 'text-align'),
          whiteSpace: css(th, 'white-space'),
          overflowWrap: css(th, 'overflow-wrap'),
          wordBroken: wordBroken(th),
        })),
        cellsOneLine: Array.from(table.querySelectorAll('tbody td')).map((td) => ({
          oneLine: lineCount(td) === 1,
          inside: inside(table, td),
        })),
        figureAlign: config.figureCols.map((col) => ({
          col,
          thAlign: heads[col] ? css(heads[col], 'text-align') : null,
          tdAlign: cells[col] ? css(cells[col], 'text-align') : null,
          diff: heads[col] && cells[col] ? Math.abs(rect(heads[col]).right - rect(cells[col]).right) : null,
        })),
        nowrapCells: config.nowrapCols
          ? config.nowrapCols.map((col) => (cells[col] ? css(cells[col], 'white-space') : null))
          : null,
      };
    });
    const groups = Array.from(document.querySelectorAll('.settings-choices'));
    const six = groups.find((group) => group.querySelectorAll('.settings-choice').length === 6);
    if (!six) {
      result.choices = { found: false, count: 0 };
    } else {
      const choices = Array.from(six.querySelectorAll('.settings-choice'));
      result.choices = {
        found: true,
        count: choices.length,
        distinctTops: Array.from(new Set(choices.map((choice) => Math.round(rect(choice).top)))),
        minHeight: Math.min.apply(null, choices.map((choice) => rect(choice).height)),
        group: {
          flexWrap: css(six, 'flex-wrap'),
          maxWidth: css(six, 'max-width'),
          flexShrink: css(six, 'flex-shrink'),
          gap: css(six, 'gap'),
          backgroundColor: css(six, 'background-color'),
        },
        choices: choices.map((choice) => ({
          oneLine: lineCount(choice) === 1,
          inside: inside(six, choice),
          flexGrow: css(choice, 'flex-grow'),
          flexShrink: css(choice, 'flex-shrink'),
          flexBasis: css(choice, 'flex-basis'),
          borderRightWidth: css(choice, 'border-right-width'),
        })),
      };
    }
  }
  return result;
}

function assertNav(data) {
  expect(data.nav, 'nav present').not.toBeNull();
  expect(data.nav.scrollbarWidth).toBe('thin');
  // Computed colours arrive as rgb()/rgba(), not hex.
  expect(data.nav.scrollbarColor).toContain('rgb(154, 168, 181)');
  expect(data.nav.scrollbarColor).toContain('rgba(0, 0, 0, 0)');
  expect(data.nav.trackBackground || data.nav.trackColor || '').toContain('rgba(0, 0, 0, 0)');
}


// A measurement, not a proof: with #2181's long data it logs, per window
// width, the row of the Across ERPs sides, each side's content width and
// the least width its site table needs (the table at min-content), and
// whether the page's own fonts were drawn. It always passes.
test('zz across probe', async ({ page }) => {
  await mockApi(page);
  await page.setViewportSize({ width: 1280, height: 720 });
  await bootAs(page, '/#/across', 'admin');
  await page.waitForSelector('.across-table tbody tr');
  const fonts = await page.evaluate(async () => {
    await document.fonts.ready;
    return {
      mono: document.fonts.check('12px "IBM Plex Mono"'),
      sans: document.fonts.check('600 12px "IBM Plex Sans"'),
      monoFaces: Array.from(document.fonts).filter((f) => f.family.includes('Plex') && f.status === 'loaded').length,
    };
  });
  console.log('PROBE fonts ' + JSON.stringify(fonts));
  const widths = [1041, 1100, 1150, 1178, 1220, 1279, 1280, 1320, 1366, 1400, 1440, 1600, 1920];
  for (const width of widths) {
    await page.setViewportSize({ width, height: 800 });
    await page.waitForTimeout(200);
    const data = await page.evaluate(() => {
      const row = document.querySelector('.across-sides');
      const sides = Array.from(document.querySelectorAll('.across-side'));
      const top = (el) => el.getBoundingClientRect().top;
      return {
        row: row ? row.clientWidth : null,
        twoUp: sides.length === 2 && Math.abs(top(sides[0]) - top(sides[1])) < 2,
        sides: sides.map((side) => {
          const style = getComputedStyle(side);
          const content = side.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
          const region = side.querySelector('.across-site-region');
          const table = side.querySelector('.across-table');
          let need = null;
          if (table) {
            const before = table.style.width;
            table.style.width = 'min-content';
            need = Math.round(table.getBoundingClientRect().width * 10) / 10;
            table.style.width = before;
          }
          return {
            content: Math.round(content * 10) / 10,
            need,
            region: region ? [region.clientWidth, region.scrollWidth] : null,
          };
        }),
      };
    });
    console.log('PROBE ' + width + ' ' + JSON.stringify(data));
  }
});

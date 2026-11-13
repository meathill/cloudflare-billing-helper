/**
 * 生成「高级版」面板的商店截图（1280×800，zh/en，浅色主题）。
 * 用生产构建 + 预埋演示数据（chrome.storage.local），并拦截 /accounts 接口
 * 让「添加账户」对话框展示发现列表。运行前需先 `pnpm build`。
 */
import { chromium } from 'playwright';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const extPath = join(root, '.output/chrome-mv3');
const outDir = join(root, '../../docs/screenshots');
mkdirSync(outDir, { recursive: true });

const FIXED_TIME = new Date('2026-11-13T12:00:00Z');
const CYCLE_START = Date.UTC(2026, 9, 17);
const CYCLE_END = Date.UTC(2026, 10, 17);

const demoAccounts = [
  { id: 'a1'.repeat(16), name: 'Arealme' },
  { id: 'b2'.repeat(16), name: 'Abalone AI' },
  { id: 'c3'.repeat(16), name: 'Intuipay' },
  { id: 'd4'.repeat(16), name: 'Personal Blog' },
];

/** 演示数据：与真实量级接近的额度与费用（USD）。 */
async function seedData(data) {
  const { accounts, now, cycleStart, cycleEnd } = data;
  const q = (serviceName, unit, used, included, status, projectedTotal, overage) => ({
    serviceName, currency: 'USD', unit, used, billable: null,
    included: included ?? null, includedSource: included ? 'catalog' : null,
    asOf: Date.UTC(2026, 10, 13), dailyRate: 1, rateBasis: 'recent', projectedTotal,
    exhaustionDate: status === 'danger' ? Date.UTC(2026, 10, 15) : null,
    status, projectedOverageCost: overage, points: [], isComplete: true,
  });
  const total = (serviceName, cost, source = 'cumulative') => ({ serviceName, currency: 'USD', cost, source, isComplete: true, rawServiceNames: [serviceName] });
  const snapshot = {
    accountId: accounts[0].id,
    cycles: [{ start: cycleStart, end: cycleEnd }],
    totals: [{ currency: 'USD', fixedCost: 20, usageCost: 8.42, forecastCost: 31.5, isComplete: true }],
    checkedAt: now,
    selectedCycle: { start: cycleStart, end: cycleEnd },
    sourceAsOf: now - 36e5,
    fixedCostIsEstimate: false, fixedEstimateNote: null,
    forecastIsEstimate: true, forecastNote: null, isComplete: true,
    subscriptions: [], issues: [], usageDiagnostics: [],
    usageProductTotals: [
      total('Workers CPU ms', 6.38), total('Workers Standard Requests', 1.02), total('KV Read Operations', 4.76),
      total('KV List Operations', 0.52), total('Images Transformed', 0.31), total('D1 Rows Written', 0.28),
      total('R2 Storage Class A Operations', 0.09), total('KV Storage', 0.06),
    ],
    usageQuotas: [
      q('Workers CPU ms', 'ms', 319511430, 30000000, 'exhausted', 640000000, 12.2),
      q('KV Read Operations', 'ops', 9527126, 10000000, 'danger', 10400000, 0.2),
      q('Images Transformed', 'images', 5494, 5000, 'exhausted', 6100, 0.22),
      q('KV List Operations', 'ops', 1040739, 1000000, 'exhausted', 1120000, 0.06),
      q('R2 Storage Class A Operations', 'ops', 697180, 1000000, 'ok', 890000, 0),
      q('Workers Standard Requests', 'requests', 4699844, 10000000, 'ok', 6800000, 0),
      q('D1 Rows Written', 'rows', 10574863, 50000000, 'ok', 15000000, 0),
    ],
    usageQuantities: [],
  };
  const days = { '2026-11-08': 0.5, '2026-11-09': 0.62, '2026-11-10': 0.75, '2026-11-11': 0.9, '2026-11-12': 1.0 };
  const products = {
    'workers-cpu-ms': [319511430, 6.38],
    'workers-standard-requests': [4699844, 1.02],
    'kv-read-operations': [9527126, 4.76],
    'kv-list-operations': [1040739, 0.52],
    'images-transformed': [5494, 0.31],
    'd1-rows-written': [10574863, 0.28],
    'r2-storage-class-a-operations': [697180, 0.09],
    'kv-storage': [0.42, 0.06],
  };
  const series = { '2026-10-17': {} };
  for (const [day, factor] of Object.entries(days)) {
    const dayValues = {};
    for (const [key, [u, c]] of Object.entries(products)) {
      dayValues[key] = { u: Math.round(u * factor), c: Number((c * factor).toFixed(4)) };
    }
    series['2026-10-17'][day] = dayValues;
  }
  await chrome.storage.local.set({
    'cfbh:accounts': accounts.map((a, i) => ({ id: a.id, name: a.name, addedAt: now - i * 864e5 })),
    'cfbh:selected': accounts[0].id,
    [`cfbh:account-snapshot:${accounts[0].id}`]: snapshot,
    [`cfbh:snapshots:${accounts[0].id}`]: series,
  });
}

const accountsEnvelope = {
  success: true,
  result: demoAccounts.map((a) => ({ id: a.id, name: a.name })),
  result_info: { page: 1, per_page: 50, count: demoAccounts.length, total_count: demoAccounts.length, total_pages: 1 },
};

for (const [locale, lang] of [['zh-CN', 'zh'], ['en-US', 'en']]) {
  const context = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'cfbh-shots-')), {
    channel: 'chromium',
    headless: true,
    locale,
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 1,
    args: [`--disable-extensions-except=${extPath}`, `--load-extension=${extPath}`, '--no-first-run'],
  });
  try {
    let [sw] = context.serviceWorkers();
    if (!sw) sw = await context.waitForEvent('serviceworker');
    const extId = new URL(sw.url()).host;
    const page = await context.newPage();
    await page.clock.install({ time: FIXED_TIME });
    await page.emulateMedia({ colorScheme: 'light' });
    await page.route('**/api.cloudflare.com/client/v4/accounts**', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(accountsEnvelope) }),
    );
    await page.goto(`chrome-extension://${extId}/dashboard.html`);
    await page.waitForTimeout(400);
    // 已添加 1 个账户；对话框里其余 3 个是新账户（默认勾选，截图更直观）
    await page.evaluate(seedData, { accounts: demoAccounts.slice(0, 1), now: FIXED_TIME.getTime(), cycleStart: CYCLE_START, cycleEnd: CYCLE_END });
    await page.reload();
    await page.waitForTimeout(900);

    // ① 概览（额度与明细合并表）
    await page.screenshot({ path: join(outDir, `store-dashboard-1280x800-${lang}.png`) });
    console.log(`✓ ${lang} dashboard`);

    // ② 账户页 + 添加账户对话框（发现列表）
    await page.getByRole('button', { name: lang === 'zh' ? '账户' : 'Accounts', exact: true }).click();
    await page.waitForTimeout(500);
    await page.getByRole('button', { name: lang === 'zh' ? /添加账户/ : /Add account/ }).first().click();
    await page.waitForTimeout(400);
    await page
      .getByPlaceholder(lang === 'zh' ? /粘贴 Cloudflare API 令牌/ : /Paste a Cloudflare API token/)
      .fill('demo-token-value-1234567890');
    await page.getByRole('button', { name: lang === 'zh' ? /发现账户/ : /Discover accounts/ }).click();
    await page.waitForTimeout(700);
    await page.screenshot({ path: join(outDir, `store-accounts-1280x800-${lang}.png`) });
    console.log(`✓ ${lang} accounts`);
  } finally {
    await context.close();
  }
}
console.log('done');

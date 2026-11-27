# Chrome Web Store Listing（v0.3.1）

> 本文件是提交 Chrome Web Store 时可直接复制粘贴的完整文案与表单答案。
> 图形资源见 `docs/store/` 与 `docs/screenshots/`，安装包见 `apps/extension/.output/cloudflare-billing-helperextension-0.3.1-chrome.zip`。
> 本次更新的说明见第四节；Chrome Web Store 后台没有独立的 release notes 字段（商店页只显示 "Updated on <日期>" 与版本号），更新说明需贴在描述开头，文案已同步合并进第三节。

## 〇、两套多语言机制（重要）

| 机制 | 位置 | 作用 |
| --- | --- | --- |
| **Manifest `_locales`** | `apps/extension/public/_locales/{en,zh_CN}/messages.json`，manifest 用 `__MSG_extName__` / `__MSG_extDescription__`，`default_locale: en` | 决定 **Chrome 扩展管理页 / 工具栏提示** 里显示的名称与描述，随浏览器界面语言自动切换 |
| **商店 Listing 语言** | Chrome Web Store Developer Dashboard → Store listing → Add language | 决定 **商店页面** 上的名称、简介、详细描述、截图，需在后台手动添加中文（简体）并分别填写 |

两者互不影响：只配 manifest，商店页面仍只有默认语言；只加商店语言，浏览器 UI 里的名称仍是默认语言。本次已同时准备。

## 一、基本信息

| 字段 | 值 |
| --- | --- |
| Item name（≤45 字符） | `Cloudflare Billing Helper`（中文列表名称：`Cloudflare 账单用量助手`） |
| Category | Developer Tools |
| 语言（默认） | English |
| 本地化语言 | 中文（简体）——需在 Dashboard「Add language」中手工添加 |
| Visibility | Public |
| Pricing | Free |
| Website | https://meathill.com/cloudflare-billing-helper |
| Support URL | https://github.com/meathill/cloudflare-billing-helper/issues |
| Privacy policy URL | https://meathill.com/cloudflare-billing-helper#privacy |
| Mature content | No |

## 二、简短描述（≤132 字符）

**English（默认）**

> Track free-tier quota, forecast cost and exhaustion dates, break spend down by app, and spot daily cost spikes.

**中文（简体）**

> 追踪 Cloudflare 免费额度余量，预测耗尽日期与本周期费用，按应用拆分用量，并标记每日费用异动。

## 三、详细描述（≤16,000 字符）

> 商店详情页不渲染 Markdown，以下为纯文本排版，直接粘贴即可。

### English

```
Cloudflare Billing Helper turns the dashboard's Billable Usage page into a quota cockpit.

See free-tier headroom, when each product will run out, how much it will cost, and which Worker or namespace is driving the number — without creating an API token.

WHAT'S NEW IN 0.3.1

• More accurate cycle-end forecast in the Pro dashboard: products with a free allowance are projected from their free-quota usage instead of scaling up the charges so far.
• Projected overage follows Cloudflare's billing in whole pricing units (for example, per started million requests or GB-s).

WHAT'S NEW IN 0.3.0

• A toolbar popup + a full "Pro" dashboard — the toolbar icon opens a compact panel (current cost, cycle-end forecast, top quota alerts, refresh); the "Open dashboard" button or the Pro button on the billable-usage page leads to the in-extension dashboard built with Cloudflare's own open-source design system (Kumo).
• Multi-account with API tokens — paste a Cloudflare API token once, discover and import all of your accounts, switch between them, and get the same cost overview as the macOS app: fixed subscriptions, per-currency totals and cycle-end forecasts.
• Background refresh & toolbar alerts — accounts are checked on a schedule (default hourly, adjustable from 15 minutes to 4 hours), the toolbar icon shows an alert count, and a local notification fires when a free quota is about to run out or a budget threshold (80% / 100% / forecast) is crossed. Each alert notifies at most once per account, billing cycle, product and severity.

WHAT'S NEW IN 0.2.0

• A trend line in every product row — each row now carries a compact daily-usage sparkline, built from snapshots the extension stores on your device. Hover it to see the latest day's value.
• Sharp moves are flagged — a day that doubles or halves is marked with a red dot right on the line.
• Correct across billing periods — counters reset at each new billing period, and the trend line is computed inside a period only.

WHAT YOU GET

• Free-quota progress for every billing line
All 29 billing products get a usage bar against their included quota, with remaining amounts and clear green / amber / red states.

• Exhaustion alerts with projected dates
Products that will run out this billing cycle are listed at the top with an estimated date, so you can plan a migration (for example KV → R2) before overage charges begin. Request-based products are projected from the last 7 days of usage (the cycle average until there is enough history); storage products are projected from their daily storage trend.

• Per-product cost forecasts
Daily average, projected usage for the cycle and projected overage cost. When a product has not been billed yet, the estimate uses official list pricing and is marked with "≈".

• Per-app breakdown
Expand a product row to attribute usage to individual Workers, KV namespaces, D1 databases, R2 buckets and Durable Objects, sorted by consumption with share bars.

• A trend line for every product
Each row carries a compact daily-usage sparkline built from snapshots stored on your device, so a product that suddenly doubles or halves is visible at a glance; those days are marked with a red dot. A cost composition bar shows where the money goes.

• Pro dashboard (optional)
Accounts, budgets and quota alerts, cost summaries with fixed-subscription proration, the same free-quota projections as the on-page panel, and a cycle-end forecast that accounts for free allowances and Cloudflare's whole-unit pricing — powered by Cloudflare's official API with a token you create, refreshed on a schedule even when no Cloudflare tab is open.

HOW IT WORKS

The on-page panel runs only on dash.cloudflare.com pages under /billing. It reads the same data the dashboard already displays and calls the dashboard's own endpoints using your existing browser session. No API token is required, and everything is computed locally in your browser.
The Pro dashboard instead uses Cloudflare's official client API (api.cloudflare.com) with an API token you create and store locally — that is what enables background refresh, notifications and multi-account support.

REQUIREMENTS

• A Cloudflare account with the Workers Paid plan and access to Billing → Billable Usage.
• The panel appears below the spend summary and follows the billing-period switcher.

PRIVACY

• No telemetry, no analytics, no third-party scripts.
• Nothing is uploaded: cached query results and daily usage and cost snapshots stay in chrome.storage on your device.
• The on-page panel only talks to dash.cloudflare.com; the optional Pro dashboard only talks to the official api.cloudflare.com.
• If you add an API token, it is stored only in your browser's local extension storage and is deleted as soon as you remove the account.

NOTES

• GB-month figures are estimates based on average daily storage.
• Some per-app breakdowns rely on dashboard endpoints that may change over time; the built-in "self-check" reports any unavailable dataset.
• The trend charts need at least two days of snapshots; the extension records one whenever you open the Billable Usage page.

LINKS

Website: https://meathill.com/cloudflare-billing-helper
Source: https://github.com/meathill/cloudflare-billing-helper
```

### 中文（简体）

```
把 Cloudflare 账单的「可计费使用量」页面变成一张配额驾驶舱。

在页面上直接看到：每个产品还剩多少免费额度、什么时候会耗尽、本周期预计花多少钱，以及花费到底来自哪个 Worker / namespace——无需创建 API Token。

0.2.0 更新内容

• 每个产品行内嵌一条每日用量趋势线——基于扩展每天自存的快照，鼠标悬停可看最近一天的具体数值。
• 暴涨暴跌会被标出来——某天用量翻倍或腰斩，趋势线上直接标红点。
• 跨账期也对——累计值在换账期时清零，趋势线只在账期内计算。

你会得到

• 每个产品的免费额度进度
29 个计费产品逐一显示免费额度使用进度条、剩余量，以及绿 / 黄 / 红三色状态。

• 耗尽预警与预计日期
会在本账期内耗尽的产品置顶显示，并给出预计耗尽日期，方便你在开始超额扣费前安排迁移（例如 KV → R2）。请求类产品按近 7 天用量外推（历史不足时按账期日均），存储类产品按每日存储趋势回归。

• 逐产品费用预估
显示日均用量、本周期预计用量与预计超额费用。尚未产生费用的产品使用官方目录价估算，并标注「≈」。

• 按应用拆分
展开产品行即可把用量拆到具体的 Worker、KV namespace、D1 数据库、R2 bucket 与 Durable Object，按消耗降序排列并给占比条。

• 每个产品都有趋势线
每行内嵌一条每日用量迷你折线（基于扩展每天自存的本机快照），哪个产品突然翻倍或腰斩一眼就能看到，这些天会标上红点；费用构成条形图则显示钱花在了哪里。

• 高级版面板（可选）
账户管理、预算与额度预警、含固定订阅分摊的多币种费用汇总，与页内面板一致的免费额度投影，以及扣除免费额度、按 Cloudflare 整计价单位计算的账期结束预计——全部由你创建的 API 令牌通过 Cloudflare 官方 API 驱动，即使没有打开任何 Cloudflare 标签页也会按计划自动刷新。

0.3.1 新增内容

• 高级版面板的账期结束预计更准确：有免费额度的产品按免费额度投影估算，不再把已产生费用按天数直线放大。
• 预计超额费用按 Cloudflare 的整计价单位取整（例如每起始百万次请求或百万 GB-s）。

0.3.0 新增内容

• 工具栏弹窗 + 完整「高级版」面板 —— 点工具栏图标弹出紧凑面板（当前费用、账期结束预计、前 3 条额度预警、一键刷新）；「打开完整面板」按钮或账单页面板上的「高级版」按钮，进入用 Cloudflare 官方开源设计系统（Kumo）构建的扩展内页面。
• API 令牌多账户 —— 粘贴一次 Cloudflare API 令牌，即可发现并导入全部账户、随时切换，获得与 macOS 应用一致的费用概览：固定订阅、多币种汇总、账期结束预测。
• 后台定时刷新与工具栏警报 —— 按设定间隔（默认每小时，可在 15 分钟到 4 小时间调整）自动检查各账户，工具栏图标显示预警数量；免费额度即将耗尽或预算达到 80% / 100% / 预测超额时发送本地通知，每账户 × 账期 × 产品 × 级别只提醒一次。

工作原理

页内面板只在 dash.cloudflare.com 的 /billing 页面运行。它读取账单页面已展示的数据，并复用你当前的浏览器登录态调用 Dashboard 自身接口，不需要 API Token，所有计算都在浏览器本地完成。
「高级版」面板改用 Cloudflare 官方 client API（api.cloudflare.com）+ 你创建并保存在本机的 API 令牌——这正是后台定时刷新、通知与多账户能力的基础。

使用条件

• 使用 Workers Paid 套餐、可访问「账单 → 可计费使用量」的 Cloudflare 账户。
• 面板会出现在「支出摘要」下方，并随账期切换自动刷新。

隐私

• 无遥测、无统计、无第三方脚本。
• 不上传任何数据：查询缓存与每日用量、费用快照保存在本机 chrome.storage 中。
• 页内面板仅访问 dash.cloudflare.com；可选的高级版面板仅访问官方 api.cloudflare.com。
• 如添加 API 令牌，令牌仅保存在浏览器本地的扩展存储中，移除账户即随之删除。

说明

• GB-months 为按日均存储量估算的数值。
• 部分按应用拆分依赖 Dashboard 内部接口，接口字段可能变化；面板内置「接口自检」会报告不可用的数据集。
• 趋势曲线需要至少两天的快照记录，扩展在你每次打开「可计费使用量」时记录一次。

链接

主页：https://meathill.com/cloudflare-billing-helper
源码：https://github.com/meathill/cloudflare-billing-helper
```

## 四、更新说明（Updates / What's new）

> **Chrome Web Store 后台没有独立的 release notes 输入框**：商店页只显示 "Updated on <日期>" 与版本号。
> 因此更新说明的落地位置是**详细描述的开头**（下方文案已合并进第三节描述），本节保留一份可独立复制粘贴的版本，
> 以后每次发新版，在这里追加一段并把同样的内容补到描述开头即可。

### v0.3.1 更新说明（English）

```
WHAT'S NEW IN 0.3.1

• More accurate cycle-end forecast in the Pro dashboard: products with a free allowance are projected from their free-quota usage instead of scaling up the charges so far.
• Projected overage follows Cloudflare's billing in whole pricing units (for example, per started million requests or GB-s).
```

### v0.3.1 更新说明（中文（简体））

```
0.3.1 更新内容

• 高级版面板的账期结束预计更准确：有免费额度的产品按免费额度投影估算，不再把已产生费用按天数直线放大。
• 预计超额费用按 Cloudflare 的整计价单位取整（例如每起始百万次请求或百万 GB-s）。
```

### v0.3.0 更新说明（English）

```
WHAT'S NEW IN 0.3.0

• A full "Pro" dashboard
• A toolbar popup & a "Pro" dashboard
The toolbar icon opens a compact panel mirroring the macOS menu bar: account picker, current and projected cost, the top 3 free-quota alerts and one-tap refresh. "Open dashboard" (or the Pro button on the billable-usage page) leads to the in-extension dashboard built with Cloudflare's own open-source design system (Kumo): overview, accounts, alerts, settings and about.

• Multi-account with API tokens
Paste a Cloudflare API token once, discover and import all of your accounts, switch between them, and get the same cost overview as the macOS app: fixed subscriptions, per-currency totals and cycle-end forecasts, plus data-completeness diagnostics.

• Background refresh & toolbar alerts
Accounts are checked on a schedule (default hourly, adjustable from 15 minutes to 4 hours). The toolbar icon shows an alert count, and a local notification fires when a free quota is about to run out or a budget threshold (80% / 100% / forecast overrun) is crossed — at most once per account, billing cycle, product and severity.

• Same free-quota engine
Token accounts use the structured /billable-usage feed (ConsumedQuantity / CumulatedPricingQuantity) with the same 7-day recent-rate projection as the on-page panel; overage cost uses official list pricing with a billed-rate fallback.
```

### v0.3.0 更新说明（中文（简体））

```
0.3.0 更新内容

• 完整「高级版」面板
• 工具栏弹窗与「高级版」面板
点工具栏图标即弹出与 macOS 菜单栏一致的紧凑面板：账户切换、当前与预计费用、前 3 条免费额度预警、一键刷新；「打开完整面板」（或账单页面板的「高级版」按钮）进入用 Cloudflare 官方开源设计系统（Kumo）构建的扩展内页面：概览、账户、预警、设置、关于。

• API 令牌多账户
粘贴一次 Cloudflare API 令牌，即可发现并导入全部账户、随时切换，获得与 macOS 应用一致的费用概览：固定订阅分摊、多币种汇总、账期结束预测，以及数据完整性诊断。

• 后台定时刷新与工具栏警报
按设定间隔（默认每小时，可在 15 分钟到 4 小时间调整）自动检查各账户；工具栏图标显示预警数量，免费额度即将耗尽或预算达到 80% / 100% / 预测超额时发送本地通知，每账户 × 账期 × 产品 × 级别只提醒一次。

• 同一套免费额度引擎
令牌账户改用结构化的 /billable-usage 数据（ConsumedQuantity / CumulatedPricingQuantity），与页内面板相同的近 7 天速率投影；超额费用以官方目录价估算、账单价率兜底。
```

### v0.2.0 更新说明（English）

```
WHAT'S NEW IN 0.2.0

• A trend line in every product row
Each row now carries a compact daily-usage sparkline, built from snapshots the extension records on your device. Hover it to see the latest day's value, so you can tell at a glance whether a product is climbing steadily or suddenly jumping.

• Sharp moves are flagged
A day whose usage doubles or halves is marked with a red dot right on the line, so a surprise overage no longer slips by.

• Correct across billing periods
Counters reset at every new billing period, and the trend line is computed inside a period only — daily values and sharp-move detection are never mixed across periods.
```

### v0.2.0 更新说明（中文（简体））

```
0.2.0 更新内容

• 每个产品都有行内趋势线
每个产品行内嵌一条每日用量迷你折线，数据来自扩展在你本机记录的每日快照；鼠标悬停可看最近一天的具体数值，是稳定爬升还是突然跳涨一眼就能分辨。

• 暴涨暴跌会被标出来
某天用量翻倍或腰斩，趋势线上直接标红点，意外超额不再被忽略。

• 跨账期也对
累计值在换账期时清零，趋势线只在账期内计算，每日值与异动判断不会跨账期混算。
```

### 版本记录

| 版本 | 说明 |
| --- | --- |
| 0.3.1 | 修正高级版面板账期结束预计：有免费额度的产品按额度投影估算，超额按整计价单位取整 |
| 0.3.0 | 「高级版」内部页（React + Kumo）：API 令牌多账户、官方 API 结构化取数、免费额度投影、预算/额度预警通知、后台定时刷新（alarms）、工具栏 badge |
| 0.2.0 | 首次公开发布：免费额度追踪、耗尽预警、逐产品预估、按应用拆分、行内每日用量趋势线 |

> 0.1.x 为发布前的内部迭代版本，未公开发布；对外版本记录自 0.2.0 起。

## 五、隐私与权限表单（Privacy practices）

### Single purpose（单一用途）

```
Add free-quota tracking, exhaustion forecasting, cost projection and per-application usage attribution to the Cloudflare Billable Usage page, with an optional token-based dashboard providing the same tracking across multiple accounts.
```

### Permission justification

**`storage`**

```
Stores cached breakdown query results (10 minutes), daily usage and cost snapshots, user settings, budgets and — only if the user opts in — a Cloudflare API token locally in chrome.storage. Snapshots are kept for all billing periods and pruned only if they exceed a 4MB size cap. This powers the per-product daily trend lines and makes repeated lookups instant. No data leaves the browser.
```

**`alarms`** (optional permission — declared in `optional_permissions`, requested at runtime only when the user clicks "Enable" in the toolbar popup or turns on notifications; declining keeps the extension fully usable with manual refresh)

```
Wakes the extension's own service worker on a schedule (default hourly, user-adjustable from 15 minutes to 4 hours) to refresh the saved accounts' billing data via Cloudflare's official API and update the toolbar badge. The alarm never runs code on web pages and can be paused by removing all accounts.
```

**`notifications`** (optional permission — requested at runtime only when the user enables alert notifications; declining means alerts appear only on the toolbar badge and in the dashboard)

```
Shows a local notification when a free quota is projected to run out during the current billing cycle, when it is exhausted, or when a user-defined budget threshold (80% / 100% / forecast overrun) is crossed. Notifications are generated locally, deduplicated to at most one per account, billing cycle, product and severity, and can be turned off in the dashboard at any time.
```

**Host permission `https://dash.cloudflare.com/*`**

```
The content script injects the panel only on Cloudflare dashboard pages under /billing. It reads the billable-usage table the page already renders and calls the dashboard's own GraphQL/REST endpoints using the user's existing session. No other sites are accessed and no external servers are contacted.
```

**Host permission `https://api.cloudflare.com/*`** (optional host permission — declared in `optional_host_permissions`, requested at runtime only when the user adds an API token)

```
Used only by the optional Pro dashboard and its scheduled background refresh. After the user creates and pastes a Cloudflare API token, the extension calls Cloudflare's official client API (accounts list, billable usage, subscriptions) with that token to provide multi-account tracking. Requests go exclusively to api.cloudflare.com; the token is stored locally and is never sent anywhere else. Without a token this permission is unused.
```

### Remote code

```
No. All code is bundled in the extension package; nothing is loaded or evaluated remotely.
```

### Data usage（数据收集声明）

选择 **「Does not collect user data」**。理由：

- 账单与用量数据仅在浏览器内计算与展示，本地缓存不构成收集；
- 无任何对外网络请求（页内面板仅访问 dash.cloudflare.com 自身接口；可选高级版仅访问官方 api.cloudflare.com）；
- API 令牌（如用户选择添加）仅保存在本机 chrome.storage.local，仅用于调用 api.cloudflare.com，移除账户即删除；
- 无遥测、无账号系统、无广告。

> 若审核人员追问“读取账单是否属于金融信息收集”，按其口径补充说明：扩展未将任何数据传出设备，数据仅在本地渲染，符合「不收集」定义。

## 六、图形资源

| 用途 | 文件 | 尺寸 |
| --- | --- | --- |
| 商店图标（必填） | `public/icon/128.png` | 128×128 |
| 截图 1：账单页面板（必填，至少 1 张） | `docs/screenshots/store-1280x800-en.png` / `store-1280x800-zh.png` | 1280×800 |
| 截图 2：高级版概览（额度与明细合并表） | `docs/screenshots/store-dashboard-1280x800-en.png` / `-zh.png` | 1280×800 |
| 截图 3：账户与令牌导入 | `docs/screenshots/store-accounts-1280x800-en.png` / `-zh.png` | 1280×800 |
| 小宣传图（可选） | `docs/store/promo-440x280.png` | 440×280 |
| 横幅宣传图（可选） | `docs/store/marquee-1400x560.png` | 1400×560 |

如需更多截图，可参考 `docs/screenshots/panel.png`（2x 面板特写）另行裁切。
截图生成：面板用 `pnpm build:screenshots && pnpm screenshots`；高级版用 `pnpm build && node scripts/store-screenshots.mjs`（1280×800，zh/en，浅色）。

## 七、提交步骤

1. Chrome Web Store Developer Dashboard → 选择现有条目 → 上传 `apps/extension/.output/cloudflare-billing-helperextension-0.3.1-chrome.zip`；
2. Store listing（English）：粘贴上文英文名称 / 简介 / 详细描述，**描述开头先贴第四节英文更新说明**；
3. Store listing → **Add language → 中文（简体）**：粘贴中文名称 / 简介 / 详细描述（描述开头贴第四节中文更新说明；截图与图片可与默认语言共用）；
4. 上传图标、3 张截图（每语言对应版本）与宣传图；填写 Website / Support / Privacy policy URL；
5. Privacy practices：按第五节填写单一用途、权限说明（含新增的 `alarms`、`notifications` 与 `https://api.cloudflare.com/*`）、远程代码「No」、数据「Does not collect」；
6. Distribution：Public / Free / All regions；
7. 提交审核（新账号首次提交通常需要 1–3 个工作日）；审核通过后再点 Publish 发布。

> 发下一版时：先 `pnpm version:extension` → `pnpm build` → `pnpm zip` → 在第四节追加新版本说明并同步到描述开头 → 重新生成截图 → 上传新 zip 提交审核。

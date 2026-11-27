# Microsoft Edge Add-ons Listing（v0.3.1）

> v0.2.0 已于 2026-11-06 提交审核（见文末提交记录）；本文件已更新为 **v0.3.1** 的下一轮提交文案。

> 本文件是提交 Microsoft Edge Add-ons（Partner Center）时可直接复制粘贴的完整文案与表单答案。
> 表单结构与字段规格依据官方文档 [Publish a Microsoft Edge extension](https://learn.microsoft.com/en-us/microsoft-edge/extensions/publish/publish-extension)（2026-05 更新版）。
> 文案主体复用 `docs/store-listing.md`（Chrome Web Store 版）；图形资源见 `docs/store/` 与 `docs/screenshots/`。
> 安装包：`apps/extension/.output/cloudflare-billing-helperextension-0.3.1-chrome.zip`（Edge 为 Chromium 内核，Chrome MV3 zip 直接可用，无需单独构建）。

## 〇、流程总览（对应 Partner Center 左侧导航）

| 步骤 | 页面 | 要点 |
| --- | --- | --- |
| 1 | Create new extension → Upload package | 上传 zip，等待验证通过 |
| 2 | Availability | Visibility: **Public**；Markets: 默认全部 |
| 3 | Properties | Category: Developer Tools；Website / Support；Mature content 不勾 |
| 4 | Privacy | Single purpose、每个权限 justification、Remote code: **No**、Data usage 声明、Privacy policy URL |
| 5 | Store listings | 默认语言 English + 添加 Chinese (Simplified)；每语言填描述、logo、截图、search terms |
| 6 | Publish | Notes for certification（英文）→ Publish |

> Extension name 与 Short description **只读**，来自 manifest（`__MSG_extName__` / `__MSG_extDescription__`，`default_locale: en`，`_locales/{en,zh_CN}`）。manifest 已按官方推荐用 i18n 占位符，Partner Center 会自动识别出两种语言，无需手工处理。

## 一、基本信息

| 字段 | 值 |
| --- | --- |
| Extension name（只读，来自 manifest） | `Cloudflare Billing Helper`（中文 UI：`Cloudflare 账单用量助手`） |
| Short description（只读，来自 manifest） | 见 `apps/extension/public/_locales/*/messages.json` 的 `extDescription` |
| Category | Developer Tools |
| Website | https://meathill.com/cloudflare-billing-helper |
| Support contact detail | https://github.com/meathill/cloudflare-billing-helper/issues |
| Privacy policy URL | https://meathill.com/cloudflare-billing-helper#privacy |
| Mature content | 不勾选 |
| Visibility | Public |
| Markets | 默认全部市场 |
| 收费 | Edge Add-ons 不支持付费扩展，免费发布 |

## 二、Availability

- **Visibility**: `Public`（默认）
- **Markets**: 默认全选（含未来新增市场），不改动。

## 三、Privacy 页

### Single Purpose Description

```
Add free-quota tracking, exhaustion forecasting, cost projection and per-application usage attribution to the Cloudflare Billable Usage page, with an optional token-based dashboard providing the same tracking across multiple accounts.
```

### Permission justification

**`storage`**

```
Stores cached breakdown query results (10 minutes), daily usage and cost snapshots, user settings, budgets and — only if the user opts in — a Cloudflare API token locally in browser storage. Snapshots are kept for all billing periods and pruned only if they exceed a 4MB size cap. This powers the per-product daily trend lines and makes repeated lookups instant. No data leaves the browser.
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

### Are you using remote code?

选择 **No, I am not using remote code**（MV3 不允许远程代码；扩展全部代码已打包，无任何远程加载/求值）。

### Data usage

- **What user data do you plan to collect from users now or in the future?**：不勾选任何数据类型。
- **I certify that the following disclosures are true**：全部勾选。

理由（与 Chrome 渠道口径一致）：账单与用量数据仅在浏览器内计算与展示，本地缓存不构成收集；除 dash.cloudflare.com 自身接口外，可选高级版仅访问官方 api.cloudflare.com；API 令牌（如用户选择添加）仅保存在本机浏览器存储、仅用于调用 api.cloudflare.com、移除账户即删除；无遥测、无账号系统、无广告。若审核人员追问「读取账单是否属于金融信息收集」，按其口径补充说明：扩展未将任何数据传出设备，数据仅在本地渲染，符合「不收集」定义。

### Privacy policy

```
https://meathill.com/cloudflare-billing-helper#privacy
```

## 四、Store listings（每语言）

> Description 每语言必填，Edge 要求 **最少 250 字符、最多 10,000 字符**——下方两版描述均满足。
> 商店详情页不渲染 Markdown，以下为纯文本排版，直接粘贴即可。

### English（默认语言）

**Description**

```
Cloudflare Billing Helper turns the dashboard's Billable Usage page into a quota cockpit.

See free-tier headroom, when each product will run out, how much it will cost, and which Worker or namespace is driving the number — without creating an API token.

WHAT'S NEW IN 0.3.1

• More accurate cycle-end forecast in the Pro dashboard: products with a free allowance are projected from their free-quota usage instead of scaling up the charges so far.
• Projected overage follows Cloudflare's billing in whole pricing units (for example, per started million requests or GB-s).

WHAT'S NEW IN 0.3.0

• A toolbar popup + a full "Pro" dashboard — the toolbar icon opens a compact panel (current cost, cycle-end forecast, top quota alerts, refresh); the "Open dashboard" button or the Pro button on the billable-usage page leads to the in-extension dashboard built with Cloudflare's own open-source design system (Kumo).
• Multi-account with API tokens — paste a Cloudflare API token once, discover and import all of your accounts, switch between them, and get the same cost overview as the macOS app: fixed subscriptions, per-currency totals and cycle-end forecasts.
• Background refresh & toolbar alerts — accounts are checked on a schedule (default hourly, adjustable), the toolbar icon shows an alert count, and a local notification fires when a free quota is about to run out or a budget threshold (80% / 100% / forecast) is crossed.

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
• Nothing is uploaded: cached query results and daily usage and cost snapshots stay in browser storage on your device.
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

**Extension logo**：`docs/store/logo-300x300.png`（300×300）
**Small promotional tile**（可选）：`docs/store/promo-440x280.png`（440×280）
**Large promotional tile**（可选）：`docs/store/marquee-1400x560.png`（1400×560）
**Screenshots**（可选，≤6 张，1280×800）：`docs/screenshots/store-1280x800-en.png`、`store-dashboard-1280x800-en.png`、`store-accounts-1280x800-en.png`

**Search terms**（≤7 个词组、合计 ≤21 词、单个 ≤30 字符）

```
cloudflare, billing, quota, workers, free tier, usage tracker, cost forecast
```

### Chinese (Simplified)（通过 Add a language 添加）

**Description**

```
把 Cloudflare 账单的「可计费使用量」页面变成一张配额驾驶舱。

在页面上直接看到：每个产品还剩多少免费额度、什么时候会耗尽、本周期预计花多少钱，以及花费到底来自哪个 Worker / namespace——无需创建 API Token。

0.3.1 新增内容

• 高级版面板的账期结束预计更准确：有免费额度的产品按免费额度投影估算，不再把已产生费用按天数直线放大。
• 预计超额费用按 Cloudflare 的整计价单位取整（例如每起始百万次请求或百万 GB-s）。

0.3.0 新增内容

• 工具栏弹窗 + 完整「高级版」面板——点工具栏图标弹出紧凑面板（当前费用、账期结束预计、前 3 条额度预警、一键刷新）；「打开完整面板」按钮或账单页面板上的「高级版」按钮，进入用 Cloudflare 官方开源设计系统（Kumo）构建的扩展内页面。
• API 令牌多账户——粘贴一次 Cloudflare API 令牌，即可发现并导入全部账户、随时切换，获得与 macOS 应用一致的费用概览：固定订阅、多币种汇总、账期结束预测。
• 后台定时刷新与工具栏警报——按设定间隔自动检查各账户，工具栏图标显示预警数量；免费额度即将耗尽或预算达到 80% / 100% / 预测超额时发送本地通知。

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

工作原理

页内面板只在 dash.cloudflare.com 的 /billing 页面运行。它读取账单页面已展示的数据，并复用你当前的浏览器登录态调用 Dashboard 自身接口，不需要 API Token，所有计算都在浏览器本地完成。
「高级版」面板改用 Cloudflare 官方 client API（api.cloudflare.com）+ 你创建并保存在本机的 API 令牌——这正是后台定时刷新、通知与多账户能力的基础。

使用条件

• 使用 Workers Paid 套餐、可访问「账单 → 可计费使用量」的 Cloudflare 账户。
• 面板会出现在「支出摘要」下方，并随账期切换自动刷新。

隐私

• 无遥测、无统计、无第三方脚本。
• 不上传任何数据：查询缓存与每日用量、费用快照保存在本机浏览器存储中。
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

**Extension logo**：与 English 相同，可用 **Duplicate this logo for all languages** 复制
**Screenshots**：`docs/screenshots/store-1280x800-zh.png`、`store-dashboard-1280x800-zh.png`、`store-accounts-1280x800-zh.png`

**Search terms**

```
Cloudflare, 账单, 额度, Workers, 免费额度, 费用预估, 用量追踪
```

## 五、Notes for certification（提交审核时的备注）

```
This extension enhances the Cloudflare dashboard's Billable Usage page (https://dash.cloudflare.com) for users with a Workers Paid plan.

To test: open https://dash.cloudflare.com/<your-account>/billing and sign in with any Cloudflare account that has the Workers Paid plan. The panel is injected below the spend summary and follows the billing-period switcher. Clicking the toolbar icon opens a compact popup (account picker, current cost, top quota alerts, refresh); the "Open dashboard" button (or the "Pro" button on the on-page panel) opens the extension's own dashboard page.

- The on-page panel only runs on dash.cloudflare.com pages under /billing and calls the dashboard's own endpoints with the user's existing browser session; no API token is required.
- The optional dashboard uses Cloudflare's official API (api.cloudflare.com) with a token the user creates and stores locally; it powers background refresh (chrome.alarms), the toolbar badge and local notifications (chrome.notifications), all deduplicated per account / billing cycle / product / severity.
- No remote code, no telemetry, no external servers. All data (including the optional API token) stays in browser storage on the device.
- The built-in "self-check" reports any unavailable dashboard datasets.
```

## 六、图形资源一览

| 用途 | 文件 | 尺寸 | 必填 |
| --- | --- | --- | --- |
| Extension logo（每语言） | `docs/store/logo-300x300.png` | 300×300 | ✅ |
| Small promotional tile | `docs/store/promo-440x280.png` | 440×280 | 可选 |
| Large promotional tile | `docs/store/marquee-1400x560.png` | 1400×560 | 可选 |
| 截图（每语言） | `docs/screenshots/store-1280x800-{en,zh}.png`（账单页面板）、`store-dashboard-1280x800-{en,zh}.png`（高级版概览）、`store-accounts-1280x800-{en,zh}.png`（账户导入） | 1280×800 | 可选（建议至少 1 张） |

## 七、提交记录

| 日期 | 事项 | 结果 |
| --- | --- | --- |
| 待提交 | 提交 v0.3.1（新增高级版内部页、alarms / notifications / api.cloudflare.com 权限，见上方 justification）| 待填 |
| 2026-11-06 | 提交 v0.2.0 至 Edge Add-ons 审核 | 待填：Submission ID / 状态 |
| 2026-11-06 | 提交 v0.2.0 至 Edge Add-ons 审核 | 待填：Submission ID / 状态 |

> 发下一版时：`pnpm version:extension` → `pnpm build` → `pnpm zip` → 更新描述开头的更新说明与本文档 → Partner Center 上传新 zip 提交审核。

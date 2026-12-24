# きょうのICEx 🧊

为中国粉丝做的 ICEx 简体中文追星站：把官方新闻、日程与票务信息自动汇集、翻译成中文，方便一眼看清「最近有什么、什么时候抢票、别错过什么」。

> ⚠️ **非官方粉丝项目**，与 ICEx 及其所属公司无任何隶属或合作关系。所有信息以官方发布为准，购票/抽选请务必到官方链接核对。

- 🌐 在线地址：https://suye203-bot.github.io/icex-days/
- 📦 仓库：`suye203-bot/icex-days`（GitHub Pages 子路径 `/icex-days/`）
- 🔄 更新方式：GitHub Actions 每 30 分钟自动抓取官方来源，**关电脑也会自动更新**

## 功能

- **官方动态汇总**：新闻 / 日程 / 票务（抽选、发售等节点），简体中文呈现。（按用户 2026-12-24 要求已移除独立「物料」页，底部导航为 首页/行程/票务/远征/我的；YouTube RSS 数据仍保存在 data/materials.json 供未来扩展，前端不展示。）
- **重点关注**：通过 `config/watchlist.json` 标记特别在意的人/活动（如成员个人行程、D.U.N.K. Showcase 这类大活动），站内优先展示。
- **不编造信息**：官方没公布的价格、抽选日期等字段显示「暂未公布 / 待确认」，绝不猜测填充。
- **个人收藏与备注**：收藏、备注只保存在你自己浏览器的 `localStorage` 里，不上传、不进公开仓库（见下方「个人数据」）。
- **我的远征计划**（`#/trip`）：演出、抽票进度、机票、酒店、当地交通、CNY/JPY 预算汇总与待办清单，全部只存本机 `localStorage`，随「我的」导出/导入 JSON 一起备份；可从票务详情/行程一键带入演出信息。
- **未读口径**：首次打开以当时消息为已读基线，历史消息不计未读；之后新发布且未点开的才计未读，NEW 标签只给 72 小时内消息。
- **视觉**：「学日语」空间同款 FC 糖果风——冰蓝纵向渐变 + 白色高光底、白卡 22px 圆角 + 浅蓝边 + 硬偏移影、像素英文（DotGothic16）+ 圆体日语（M PLUS Rounded 1c）+ 粗黑中文（Noto Sans SC，Google Fonts，加载失败自动回退系统字体）、笑脸冰块内联 SVG 装饰（成员官方担当色）、黑标签与粉色小面积强调（2026-12-24 按用户要求照「学日语」风格重做；不使用任何 AI 生成图片/插画/成员照片，装饰仅 CSS + 内联 SVG）。
- **自动更新**：定时抓取 → 数据有变化才提交 → 自动重新部署，全程无需人工值守。

## 技术选型：为什么不用 React

- **可靠性优先**：原生 HTML/CSS/JS + 静态 JSON，没有构建步骤，就没有「依赖装不上 / 构建失败导致整站下线」的风险；GitHub Pages 直接托管文件即可。
- **抓取脚本只用 Python 标准库**：Actions 里不需要 `pip install` 任何东西，跑得快、坏得少。
- **数据与代码分离**：内容都在 `data/*.json`，抓取失败时旧数据原样保留，站点照常打开。
- 这个站点的复杂度在「数据是否及时、准确」，不在交互上，原生方案足够且最好维护。

## 目录结构

```
icex-days/
├── index.html              # 站点入口（必须在仓库根目录）
├── assets/
│   ├── css/                # 样式
│   └── js/                 # 前端逻辑（读取 data/*.json 渲染）
├── data/                   # 抓取生成的 JSON 数据（由 Actions 自动提交）
├── config/
│   └── watchlist.json      # 重点关注配置（可手动编辑）
├── scripts/
│   └── update.py           # 抓取脚本（Python 标准库，无第三方依赖）
└── .github/workflows/
    ├── update.yml          # 每 30 分钟抓取 + 有变化才 commit
    └── pages.yml           # 部署到 GitHub Pages
```

## 部署步骤（首次）

1. **建仓库**：在 GitHub 新建仓库，名字必须是 `icex-days`（决定 Pages 子路径为 `/icex-days/`），建议设为 **Public**（公开仓库 Actions 免费且不限分钟数；私有仓库有每月分钟额度，30 分钟一轮的定时任务会很快耗尽）。
2. **上传代码**：把本项目全部文件 push 到仓库的 `main` 分支（包括 `.github/workflows/` 两个 workflow 文件）。
3. **开启 Pages**：仓库 **Settings → Pages → Build and deployment → Source** 选择 **GitHub Actions**（不要选 Deploy from a branch）。
4. **给 Actions 写权限**：**Settings → Actions → General → Workflow permissions** 选择 **Read and write permissions**，保存。否则自动抓取后 push 数据会被拒绝。
5. **（可选）配置 Secrets**：如需自动翻译，按下方表格在 **Settings → Secrets and variables → Actions** 添加。完全不配也能正常运行，只是保留日文原文。
6. **手动跑第一轮**：打开 **Actions** 标签页 → 左侧选 **Update ICEx data** → **Run workflow**。等它成功后，**Deploy GitHub Pages** 会被自动触发；也可以再手动对它 Run workflow 一次。
7. **验证**：打开 https://suye203-bot.github.io/icex-days/ ，能看到页面和数据即部署成功（首次部署后 CDN 可能需要等一两分钟）。

之后一切自动：每 30 分钟抓取，有新数据就提交并重新部署；你手动 push 代码也会自动部署。

### 自动部署是怎么串起来的（重要）

有个 GitHub 的坑：`update.yml` 用内置的 `GITHUB_TOKEN` 把新数据 push 回仓库，而 **GitHub 规定 `GITHUB_TOKEN` 触发的 push 默认不会再触发其他 workflow**。如果 `pages.yml` 只监听 push，自动抓取的新数据永远不会上线。

本项目的解法：`pages.yml` 除了监听 `push`（人工提交时部署）和手动触发外，还监听 **`workflow_run`**——即「Update ICEx data 每次成功完成后自动部署」。update 本身由定时任务触发，不受上述限制，所以这条链是可靠的。部署时它会显式 checkout `main` 的最新提交，确保拿到 bot 刚刚 push 的新数据；update 失败时则跳过部署，线上保留上一版完好数据。即使某轮数据没变化，也会原样重新部署一遍，无副作用。

## Secrets 配置（全部可选）

在仓库 **Settings → Secrets and variables → Actions → New repository secret** 添加。**未配置时对应环境变量为空，脚本会跳过该功能、不报错。** 密钥只走 Secrets，绝不要写进代码、`.env` 或提交到仓库；万一泄露，立刻到服务商处作废并换新。

| Secret | 用途 | 说明 |
| --- | --- | --- |
| `TRANSLATE_PROVIDER` | 选择翻译方式 | 填 `openai`（OpenAI 兼容接口）或 `libretranslate`；不填 = 不翻译，中文为术语表模板摘要并标注待翻译 |
| `TRANSLATE_API_KEY` | 翻译服务密钥 | `openai` 时必填（也可改用 `OPENAI_API_KEY`）；LibreTranslate 自建实例可不填 |
| `TRANSLATE_BASE_URL` | 翻译接口地址 | 不填默认 OpenAI 官方 / libretranslate.com；用第三方兼容服务或自建实例时填其地址 |
| `TRANSLATE_MODEL` | 翻译所用模型名（仅 openai） | 不填默认 `gpt-4o-mini` |
| `X_BEARER_TOKEN` | X (Twitter) API 令牌 | 预留：当前 X 来源为 `link_only`（见下），配置后脚本才可能启用 API 抓取 |

**外部推送（邮件 / Telegram / 微信等提醒）目前未实现**，本站只做「打开就能看到最新」。将来如要加，应在 `update.yml` 里新增一步、密钥同样只走 Secrets，并在本节补上说明。

## 修改重点关注：config/watchlist.json

编辑 `config/watchlist.json` 即可调整重点关注对象（成员、活动关键词等），**按文件里已有的条目格式增删**，不要改动字段名。改完 push 到 `main` 后：

- 页面展示会随下一次部署生效（push 本身就会触发部署）；
- 抓取脚本下一轮运行时会按新配置标记/排序。

注意：`config/` 也在自动提交范围内（脚本可能回写状态），手动编辑时尽量小步提交；如果和 bot 的自动提交撞车，`git pull --rebase` 后再 push 即可，workflow 那边也做了同样的重试、绝不 force push。

## 本地运行

需要 Python 3.12（3.10+ 一般也可，脚本只用标准库）。

```bash
# 1. 手动抓取一次，更新 data/*.json
python3 scripts/update.py

# 2. 在项目根目录起一个静态服务器
python3 -m http.server 8000
# 浏览器打开 http://localhost:8000/
```

- 不要直接双击用 `file://` 打开 `index.html`：浏览器会拦截读取本地 JSON，页面会是空的。
- 本地想试翻译时，把密钥设为环境变量再运行脚本，例如 `TRANSLATE_PROVIDER=openai TRANSLATE_API_KEY=... python3 scripts/update.py`；不要把密钥写进任何会提交的文件（`.env` 已被 `.gitignore` 忽略）。

## 数据说明与来源状态

数据由 `scripts/update.py` 从官方公开来源抓取，写入 `data/*.json`；抓取失败或某来源临时不可用时，**保留上一版数据，不清空**，站点始终可读。未确认字段一律显示「暂未公布 / 待确认」。

部分来源标记为 **`link_only`**：站内只提供官方链接入口，不抓取、不转载其正文与图片。原因：

| 来源 | 状态 | 原因 |
| --- | --- | --- |
| 官方网站等公开页面 | 自动抓取 | 公开信息，适合结构化汇总 |
| X（Twitter） | `link_only` | 官方 API 需付费/令牌且额度有限；网页抓取违反其条款且极易被反爬拦截 |
| Instagram | `link_only` | 无面向第三方的公开内容 API，登录墙 + 强反爬，抓取不可靠也不合规 |
| TikTok | `link_only` | 同上：无合适的公开 API，网页抓取受反爬与条款限制 |
| COOLer BOX（官方粉丝俱乐部） | `link_only` | **会员限定内容**，抓取或转载会侵害会员权益与官方版权；本站只放官方入口链接，请登录官方查看 |

## 个人数据

收藏、备注等个人内容只存在**你自己浏览器的 `localStorage`** 中：

- 不会上传到任何服务器，也不会出现在公开仓库里；
- 换浏览器/换设备不会同步；清除浏览器站点数据会一并清掉；
- 部署更新不会影响它们。

## 已知限制

- **定时任务可能延迟**：GitHub 的 cron 是 UTC 时间、高负载时可能延迟甚至跳过个别班次，「每 30 分钟」是尽力而为，不是精确承诺。
- **60 天无活动会被停用**：公开仓库若连续 60 天没有任何仓库活动，GitHub 会自动停用定时 workflow 并发邮件通知。正常情况下 bot 的数据提交就是活动；若长期无新数据又收到停用邮件，到 **Actions** 标签页点 **Enable workflow** 重新启用即可。Fork 的仓库默认不运行定时任务，也需手动启用。
- **私有仓库分钟额度**：私有仓库 Actions 有每月免费分钟上限，半小时一轮很容易超额，建议保持公开仓库。
- **翻译质量**：机器翻译仅供参考，票务/抽选等关键信息请对照官方原文与链接确认。
- **来源改版会让抓取失效**：官方页面结构变化时对应来源可能暂时抓不到（旧数据保留），需要更新 `scripts/update.py` 的解析逻辑。
- **部署包内容**：部署时打包站点文件（排除 `.git/`、`.github/`、`scripts/`），`data/`、`config/`、README 等会随站点一起发布——仓库本就是公开的，请勿往仓库里放任何私密内容。

## 常见问题

- **打开站点 404**：确认 Settings → Pages 的 Source 选的是 GitHub Actions，且 Deploy GitHub Pages 至少成功跑过一次；刚部署完等一两分钟再刷新。
- **update 成功了但站点没更新**：看 Actions 里 update 完成后是否跟了一个 Deploy GitHub Pages（`workflow_run` 触发）；若没有，确认 `pages.yml` 已在 `main` 分支上（`workflow_run` 只认默认分支上的 workflow 文件）。
- **push 数据时报权限错误（403）**：Settings → Actions → General → Workflow permissions 改为 Read and write permissions。
- **Actions 里没有定时运行记录**：确认 workflow 在默认分支 `main` 上、未被停用（见「60 天」一条），且仓库不是 fork 的默认禁用状态。
- **翻译没生效**：检查 Secrets 名称拼写与 `TRANSLATE_PROVIDER` 取值是否与脚本约定一致；未配置时保留原文是正常行为。

## 版权声明

- 本站为**非官方粉丝项目**，与 ICEx 及其所属公司/官方运营方无隶属、合作或背书关系。
- 站内引用的活动信息、名称、图片等素材版权归官方所有，仅作资讯汇总与链接指引；**请勿转载会员限定内容**（如 COOLer BOX），也请勿将本站内容冒充官方发布。
- 本仓库**源代码**采用 MIT 许可证（见 `LICENSE`）；该许可证不涵盖上述官方素材。
- 如官方认为本站有侵权之处，请通过仓库 Issues 联系，将及时删除或整改。

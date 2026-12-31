# AI 每日信号 · AI Daily Signal

每天三分钟，看懂 AI 发生了什么，以及**为什么发生**。

> **线上地址**：<https://jackqi748.github.io/ai-signal/>　·　**仓库**：<https://github.com/JackQi748/ai-signal>
> 已通过 GitHub Actions 部署（Pages 来源为 GitHub Actions，工作流每 6 小时抓取一次并自动部署）。下方第 5 节为通用部署指南，供迁移或重新部署时参考。

一个纯静态的响应式网站：每日自动从公开 RSS / 接口抓取 AI 新闻，去重、分类、按重要性排序，并为每条新闻生成「直接原因 / 深层动因 / 可能影响 / 观察指标」四段分析；再把当天新闻聚合成 2–4 个「原因解读」主题。设计语言参考 Apple 官网：大留白、系统字体、毛玻璃导航、黑 / 浅灰区块交替、双主题（浅色 / 深色）。

- 无需构建工具、无运行时依赖、无外链字体与图片
- 页面层次：Hero → 先看重点 → 今日要闻 → 为什么会发生 → 归档 → 我的收藏 → 关于
- 支持主题筛选、关键词搜索、收藏（`localStorage`）、按日期切换归档（`?d=YYYY-MM-DD`）、一键展开原因分析
- SEO：语义化结构、`meta` / Open Graph、JSON-LD、`sitemap.xml`、`robots.txt`
- 无障碍：键盘可达、`aria-*`、`focus-visible`、对比度达到 WCAG AA（axe 扫描 0 violations）、`prefers-reduced-motion`

---

## 1. 目录结构

```
ai-signal/
├── index.html                  # 页面骨架（Hero、各区块容器、SVG 图标库）
├── assets/
│   ├── css/style.css           # 全部样式与设计令牌（含双主题、响应式）
│   ├── js/app.js               # 渲染与交互（无依赖原生 JS）
│   └── data/
│       ├── news-data.js        # 自动生成：window.__AI_SIGNAL__ = {...}（页面直接加载）
│       └── news.json           # 自动生成：同一份数据的 JSON（供其他程序消费）
├── scripts/
│   ├── fetch-news.mjs          # 数据管线入口：抓取 → 清洗 → 分类 → 分析 → 合并历史 → 写出
│   └── lib/
│       ├── rss.mjs             # 零依赖 RSS 2.0 / Atom 解析 + 带超时的 fetch
│       ├── analyze.mjs         # 分类规则、重要性打分、原因分析模板、主题聚合
│       └── llm.mjs             # 可选：OpenAI 兼容接口增强分析
├── .github/workflows/daily-news.yml   # 每天定时抓取 + 提交数据 + 部署 GitHub Pages
├── robots.txt / sitemap.xml    # SEO（含示例域名，上线后需替换）
├── package.json                # 仅放脚本命令，没有任何依赖
└── README.md
```

数据文件为什么有两份：`news-data.js` 让页面在 `file://` 下也能直接打开（绕开 `fetch` 的跨域限制）；`news.json` 方便将来接小程序、App 或其他前端。

---

## 2. 本地预览

```bash
cd ai-signal
python3 -m http.server 4173 --bind 127.0.0.1   # 或 npm run dev
# 浏览器打开 http://127.0.0.1:4173
```

也可以直接双击 `index.html`（数据通过 `<script src="assets/data/news-data.js">` 加载，不依赖本地服务器）。带 `?d=2026-12-30` 可回看往期。

### 更新数据

需要 Node.js ≥ 20（用到内置 `fetch`）：

```bash
npm run fetch        # 抓取 + 合并历史 + 写出数据文件
npm run fetch:dry    # 只打印结果，不写文件
npm run check        # 语法检查（脚本与前端 JS）
```

数据流：

1. 并发抓取 8 个来源（量子位、36氪、InfoQ 中文、TechCrunch、The Verge、Ars Technica、OpenAI、Hacker News 热门），单项失败自动重试一次，`Promise.allSettled` 保证单源失败不影响整体；
2. 只保留最近 `WINDOW_HOURS`（默认 36）小时内的内容，过滤早报 / 晚报类聚合文；
3. 按 URL 规范化 + 标题相似度（bigram Jaccard ≥ 0.72）跨源去重；
4. 规则分类到 8 个类别（模型与产品 / 算力与芯片 / 资本与商业 / 政策与监管 / 应用与落地 / 安全与治理 / 研究与突破 / 行业动态），按来源权重、关键词强度、社区热度、时效打分；
5. 生成每条的原因分析（规则引擎，卡片标注「规则解读」），聚合成当日 2–4 个主题，写入 `overview`（一句话综述、统计、三条必读）；
6. 调用大模型为当天要闻写一篇「AI 精评」（主线判断 + 130–190 字短评 + 3 条观察点），写入当日 `editorial`；当天要闻没变化时沿用已有精评，不重复调用；生成失败时保留旧精评，没有就不显示该区块；
7. 与已有的 `news.json` 合并，跨日去重（同一条只留在最新一期），只保留最近 `MAX_DAYS`（默认 14）天，最后同时写出 `news.json` 与 `news-data.js`。

| 环境变量 | 默认值 | 说明 |
| --- | --- | --- |
| `WINDOW_HOURS` | `36` | 抓取时间窗（小时） |
| `MAX_DAYS` | `14` | 数据文件保留天数（归档长度） |
| `MAX_ITEMS_PER_DAY` | `28` | 每日最多收录条数（每源最多 6 条） |
| `LLM_API_KEY` | 空 | 选填，配置后「AI 精评」走你自己的模型服务（也兼容 `OPENAI_API_KEY`） |
| `LLM_BASE_URL` | `https://api.openai.com/v1` | 兼容 OpenAI 接口的服务地址 |
| `LLM_MODEL` | `gpt-4o-mini`（免 key 时 `openai-fast`） | 精评使用的模型 |
| `LLM_PROVIDER` | 空 | 设为 `off` 可关闭 AI 精评（等同 `LLM_DISABLED=1`） |

> **卡片分析**始终由内置规则引擎生成，卡片上固定标注「规则解读」；**当天整体判断**由大模型写成一则「AI 精评」展示在页面顶部（`AI 精评。` 区块）。未配置 `LLM_API_KEY` 时默认使用免 key 的公共接口（Pollinations，约每 45 秒 1 次），开箱即用；配置了 key 则走你指定的模型，质量与稳定性更好。模型调用失败不会影响日报生成，页面会自动隐藏精评区块（或沿用当天已有的精评）。

只想给已有的历史日报补写精评，不改动抓取结果：

```bash
npm run editorial            # 为所有已有日报重写 AI 精评
npm run editorial -- --missing   # 只补写还没有精评的日期
```

---

## 3. 部署上线

三种托管方式都可行，推荐 **GitHub Pages**：免费、自带 HTTPS，并且可以把「每日抓取」和「部署」放进同一个仓库里自动完成，不需要服务器。

| 方案 | 自动更新 | 自定义域名 | HTTPS | 适合 |
| --- | --- | --- | --- | --- |
| GitHub Pages + Actions | 每日 3 次（workflow 内 cron） | 支持 | 自动 | 推荐，零成本一站式 |
| Vercel | 数据 commit 后自动 redeploy | 支持 | 自动 | 想要更好的全球 CDN / 预览环境 |
| Cloudflare Pages | 数据 commit 后自动 redeploy | 支持 | 自动 | 国内访问通常更稳一些 |
| 自有服务器 / 对象存储 | 自己写 crontab | 支持 | 自行配置 | 已有服务器或备案域名 |

### 方案 A：GitHub Pages（推荐）

**A0. 前置条件**：Node.js ≥ 20、git、一个 GitHub 账号。

**A1. 本地初始化并提交**

```bash
cd ai-signal
git init -b main
git add .
git commit -m "feat: AI 每日信号 初始版本"
```

**A2. 在 GitHub 新建一个空仓库**（例如 `ai-signal`；不要勾选 README / .gitignore / License），然后推送：

```bash
git remote add origin https://github.com/<你的用户名>/ai-signal.git
git push -u origin main
```

**A3. 开启 Pages（关键一步）**

打开仓库 → **Settings → Pages → Build and deployment → Source**，选择 **GitHub Actions**（不要选 “Deploy from a branch”）。不需要手动选分支，workflow 里已用 `actions/deploy-pages` 发布。

**A4. 触发首次部署**

推送 `main` 会自动触发一次 workflow（这次 `update-data` 会被跳过，只执行 `deploy`）。也可以在 **Actions → 「更新日报并部署到 GitHub Pages」→ Run workflow** 手动运行，这次会先抓取数据再部署。

**A5. 访问**

`https://<你的用户名>.github.io/ai-signal/`（部署完成后 Actions 运行日志里也会打印 `page_url`）。

> 如果直接用 `github.io` 地址上线（不绑定自定义域名），记得把示例域名换成实际地址，否则 `canonical` / `sitemap` 会指向别人的域名：
>
> ```bash
> sed -i '' 's#https://ai-signal.pages.dev#https://<你的用户名>.github.io/ai-signal#g' index.html sitemap.xml robots.txt
> git commit -am "chore: 设置站点实际地址" && git push
> ```

**A6. 等待自动更新**

定时规则在 `.github/workflows/daily-news.yml` 的 `cron: "0 0,4,10 * * *"`（UTC），对应**北京时间每天 08:00 / 12:00 / 18:00**。每次运行流程：

1. 抓取最近 36 小时的新闻，更新 `assets/data/`；
2. 如果数据有变化，用 `github-actions[bot]` 身份 commit 并 push（提交信息形如 `data: 更新 2026-12-31 AI 日报`）；
3. 紧接着 `deploy` job 检出最新代码并发布到 Pages。

**A7. 上线后验证清单**

- [ ] 仓库 **Settings → Pages** 的 Source 是 `GitHub Actions`
- [ ] **Actions** 里最后一次运行两个 job 都是绿色（`update-data` 可在 push 触发时显示 skipped，属正常）
- [ ] 打开线上地址：Hero 显示日期与「第 N 期」，下方有速览数字和三条必读
- [ ] 点击导航「今日要闻 / 原因解读 / 归档 / 我的收藏 / 关于」能平滑定位
- [ ] 点卡片的「展开完整原因分析」，能看到深层动因 / 可能影响 / 观察指标
- [ ] 点书签图标收藏，刷新后仍在「我的收藏」；地址栏带 `?d=YYYY-MM-DD` 刷新后仍是该日期
- [ ] 手机宽度（375–430px）下无横向滚动条，菜单能全屏展开、Esc / 点击关闭
- [ ] 右上角可切换深色 / 浅色，刷新后保留选择

**A8. 常见失败与排查**

| 现象 | 原因 | 解决 |
| --- | --- | --- |
| `deploy` 报 `Get Pages site failed` / `Not Found` | Pages 的 Source 没设为 GitHub Actions | Settings → Pages → Source 选 `GitHub Actions`，然后重新 Run workflow |
| `deploy` 报 `Permission` / `403` | workflow 权限不足 | 保持 workflow 内已写的 `permissions`（`contents: write`、`pages: write`、`id-token: write`）；确认 Settings → Actions → General → Workflow permissions 未禁止 Actions 写仓库 |
| `git push` 被拒（`protected branch`） | 默认分支开启了分支保护 | Settings → Branches 里允许 `github-actions[bot]` 推送，或关闭 “Require pull request” |
| 某次运行有若干源 `抓取失败` | RSS 源临时超时 / 限流（429） | 单个源失败不影响其他源；脚本会重试一次。若当天全部失败且已有旧数据，脚本保留旧文件并正常退出，线上不会变空白 |
| 定时任务没有按时跑 | 仓库 60 天无提交时 GitHub 会暂停 schedule | 手动 Run workflow 一次即可恢复；或任意提交一次 |
| 线上数据没变化 | 36 小时窗口内没有新条目，或数据与上次完全相同（`git diff` 为空） | 正常现象；可手动 Run workflow 或调大 `WINDOW_HOURS` |
| 图表/页面样式不对 | 浏览器缓存了旧 CSS | 强制刷新；本站 CSS/JS 用默认缓存策略，Pages 会按内容哈希更新 |
| 页面没有「AI 精评」区块 | 精评生成失败，或 `LLM_PROVIDER=off` 关闭了精评 | 看 Actions 日志里是否有 `AI 精评生成失败`；免费公共接口偶发限流，重跑即可；长期稳定建议配 Secret `LLM_API_KEY`（可选 Variables `LLM_BASE_URL`、`LLM_MODEL`） |

**A9. 绑定自定义域名（可选）**

1. 打开仓库 **Settings → Pages → Custom domain**，填入域名（例如 `ai.yourdomain.com`）并 Save（仓库里会生成 `CNAME` 文件）；
2. 到域名服务商处添加解析：
   - 子域名：`CNAME` 记录，主机记录 `ai`，记录值 `<你的用户名>.github.io`
   - 根域名：`A` 记录指向 `185.199.108.153`、`185.199.109.153`、`185.199.110.153`、`185.199.111.153`（或使用服务商支持的 ALIAS/ANAME）
3. 等待 DNS 生效后，在 Pages 页面勾选 **Enforce HTTPS**（证书签发可能需要几分钟到一小时）；
4. 把站点里的示例域名换成你的域名，然后提交推送：

```bash
grep -rn "ai-signal.pages.dev" index.html sitemap.xml robots.txt
sed -i '' 's#https://ai-signal.pages.dev#https://ai.yourdomain.com#g' index.html sitemap.xml robots.txt
git commit -am "chore: 替换为自定义域名" && git push
```

5. 可选：把 `sitemap.xml` 提交到 Google Search Console / Bing Webmaster Tools，加快收录。

> 在中国大陆使用自定义域名需要完成 ICP 备案；未备案可先用 `github.io` 子域名，或将站点部署到境内对象存储并按要求备案。

### 方案 B：Vercel

1. 先把代码推到 GitHub（A1–A2）；
2. 打开 [vercel.com](https://vercel.com) → **Add New → Project** → 导入该仓库；
3. 配置：Framework Preset 选 **Other**，Build Command 留空，Output Directory 填 `.`，Install Command 留空（没有依赖）；
4. 点击 **Deploy**，得到 `https://<项目名>.vercel.app`；
5. 自动更新：GitHub Actions 每天提交数据后，Vercel 会因新的 push 自动重新部署（无需额外配置）；
6. 自定义域名：Project → Settings → Domains 添加并按提示配置 DNS（Vercel 会自动签发证书）。

> 如果不想用 GitHub Actions，也可以关闭 workflow 里的 `deploy` job，只保留 `update-data`，由 Vercel 负责部署。

### 方案 C：Cloudflare Pages

1. 代码推到 GitHub 后，登录 Cloudflare 控制台 → **Workers & Pages → Create → Pages → Connect to Git**，选择仓库；
2. 构建设置：Framework preset 选 **None**，Build command 留空，Build output directory 填 `/`；
3. Save and Deploy，得到 `https://<项目名>.pages.dev`；
4. 以后每次 Actions 提交新数据，Cloudflare 会自动重新部署；自定义域名在 Custom domains 中添加即可。

### 方案 D：自有服务器 / 对象存储

项目没有任何外部依赖，把整个目录（`.github`、`scripts` 可以不传）同步到服务器或对象存储的静态网站目录即可。

Nginx 最小配置：

```nginx
server {
  listen 443 ssl http2;
  server_name ai.yourdomain.com;
  root /var/www/ai-signal;
  index index.html;

  # 数据文件每天更新数次，缓存 5 分钟即可
  location /assets/data/ {
    add_header Cache-Control "public, max-age=300";
  }
  location / {
    try_files $uri $uri/ /index.html;
  }
}
```

每天自动更新（服务器上有 Node.js ≥ 20 时）：

```cron
0 8,12,18 * * * cd /var/www/ai-signal && /usr/bin/node scripts/fetch-news.mjs >> /var/log/ai-signal.log 2>&1
```

---

## 4. 自定义

| 想改什么 | 改哪里 |
| --- | --- |
| 站名、标语、Hero 副标题、关于页文案 | `index.html` |
| 主题色、字体栈、圆角、间距、断点 | `assets/css/style.css` 顶部的 `:root` 与各区块样式 |
| 数据源列表、源权重、每源条数 | `scripts/fetch-news.mjs` 的 `SOURCES` / `MAX_PER_SOURCE` |
| 分类关键词、重要性打分、原因分析文案、主题模板 | `scripts/lib/analyze.mjs` |
| AI 精评的提示词、字数与条数限制 | `scripts/lib/llm.mjs` 的 `SYSTEM_PROMPT` / `normalizeEditorial` |
| 归档天数、抓取窗口、每日条数 | 环境变量 `MAX_DAYS` / `WINDOW_HOURS` / `MAX_ITEMS_PER_DAY` |
| 线上域名（canonical / og:url / sitemap / robots） | `index.html`、`sitemap.xml`、`robots.txt` 中的 `https://jackqi748.github.io/ai-signal/` |

---

## 5. 数据与版权

- 标题、摘要与链接来自各媒体的公开 RSS / 公开接口，**版权归原媒体与作者所有**，本站仅做聚合与导读，正文请点击「阅读原文」；
- 卡片原因分析与「AI 精评」均为自动生成的参考观点，不构成投资或决策建议；
- 若要商用，请先确认各来源的转载与引用政策，或替换为已获授权的数据源；
- 收藏数据只保存在访问者自己的浏览器 `localStorage` 中，不经过任何服务器。

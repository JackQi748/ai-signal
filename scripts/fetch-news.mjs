#!/usr/bin/env node
/**
 * AI 每日信号 · 数据管线
 * 抓取公开 RSS / API → 过滤去重 → 分类打分 → 生成原因分析 → 写出数据文件
 *
 * 用法：
 *   node scripts/fetch-news.mjs              # 抓取并合并历史（含 AI 精评）
 *   node scripts/fetch-news.mjs --dry        # 只打印结果，不写文件
 *   node scripts/fetch-news.mjs --editorial  # 不抓取，只为已有日报补写/重写 AI 精评
 *   node scripts/fetch-news.mjs --editorial --missing  # 只补写还没有 AI 精评的日子
 *
 * 环境变量：
 *   WINDOW_HOURS=36        抓取时间窗（小时）
 *   MAX_DAYS=14            数据文件保留的天数
 *   MAX_ITEMS_PER_DAY=28   每日最多收录条数
 *   LLM_API_KEY=...        可选，AI 精评使用你自己的 OpenAI 兼容模型（见 lib/llm.mjs）
 *   LLM_PROVIDER=off       可选，关闭 AI 精评
 */

import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseFeed, fetchText } from './lib/rss.mjs';
import {
  CATEGORIES,
  CATEGORY_ORDER,
  classify,
  isAiRelevant,
  scoreItem,
  ruleAnalysis,
  buildThemes,
  buildBriefing,
} from './lib/analyze.mjs';
import { generateEditorial, llmStatus } from './lib/llm.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const OUT_JSON = path.join(ROOT, 'assets', 'data', 'news.json');
const OUT_JS = path.join(ROOT, 'assets', 'data', 'news-data.js');

const WINDOW_HOURS = Number(process.env.WINDOW_HOURS || 36);
const MAX_DAYS = Number(process.env.MAX_DAYS || 14);
const MAX_ITEMS_PER_DAY = Number(process.env.MAX_ITEMS_PER_DAY || 28);
const MAX_PER_SOURCE = 6;
const DRY_RUN = process.argv.includes('--dry');
const EDITORIAL_ONLY = process.argv.includes('--editorial');

/** 数据源：weight 越高，重要性打分时越靠前 */
const SOURCES = [
  { key: 'qbitai', name: '量子位', url: 'https://www.qbitai.com/feed', lang: 'zh', weight: 2.4, mode: 'ai' },
  { key: 'kr36', name: '36氪', url: 'https://www.36kr.com/feed', lang: 'zh', weight: 1.6, mode: 'filter' },
  { key: 'infoq', name: 'InfoQ 中文', url: 'https://www.infoq.cn/feed', lang: 'zh', weight: 1.4, mode: 'filter' },
  {
    key: 'techcrunch',
    name: 'TechCrunch',
    url: 'https://techcrunch.com/category/artificial-intelligence/feed/',
    lang: 'en',
    weight: 2.6,
    mode: 'ai',
  },
  {
    key: 'verge',
    name: 'The Verge',
    url: 'https://www.theverge.com/rss/ai-artificial-intelligence/index.xml',
    lang: 'en',
    weight: 2.2,
    mode: 'ai',
  },
  { key: 'ars', name: 'Ars Technica', url: 'https://arstechnica.com/ai/feed/', lang: 'en', weight: 2.0, mode: 'ai' },
  { key: 'openai', name: 'OpenAI', url: 'https://openai.com/news/rss.xml', lang: 'en', weight: 2.0, mode: 'ai' },
];

/* ------------------------------ 工具函数 ------------------------------ */

const sha1 = (s) => createHash('sha1').update(s).digest('hex');

function normalizeUrl(raw) {
  try {
    const u = new URL(raw);
    u.hash = '';
    for (const key of [...u.searchParams.keys()]) {
      if (/^(utm_|spm|from|share|ref|fbclid|gclid)/i.test(key)) u.searchParams.delete(key);
    }
    const query = u.searchParams.toString();
    return `${u.hostname.replace(/^www\./, '')}${u.pathname.replace(/\/+$/, '')}${query ? `?${query}` : ''}`.toLowerCase();
  } catch {
    return raw.trim().toLowerCase();
  }
}

function itemId(link, title) {
  return sha1(normalizeUrl(link) || title).slice(0, 10);
}

/** 北京时间日期 YYYY-MM-DD */
function beijingDate(iso) {
  const ts = new Date(iso).getTime() + 8 * 3600 * 1000;
  return new Date(ts).toISOString().slice(0, 10);
}

function titleTokens(text) {
  const clean = text.toLowerCase().replace(/[\p{P}\p{S}\s]+/gu, ' ').trim();
  if (/[\u4e00-\u9fff]/.test(clean)) {
    const chars = clean.replace(/\s+/g, '');
    const grams = new Set();
    for (let i = 0; i < chars.length - 1; i += 1) grams.add(chars.slice(i, i + 2));
    return grams;
  }
  return new Set(clean.split(' ').filter((w) => w.length > 1));
}

function jaccard(a, b) {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter += 1;
  return inter / (a.size + b.size - inter);
}

/* ------------------------------ 抓取 ------------------------------ */

/** 摘要清洗：去掉「点击查看原文」之类导航文本，过短的摘要视为没有 */
function cleanSummary(raw) {
  const s = (raw || '')
    .replace(/点击查看原文[>》»]?/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return s.length < 10 ? '' : s.slice(0, 240);
}

async function fetchSource(source) {
  let xml = await fetchText(source.url, { timeout: 18000 });
  if (!xml) xml = await fetchText(source.url, { timeout: 18000 }); // 网络抖动时重试一次
  if (!xml) return [];
  const raw = parseFeed(xml);
  const rows = [];
  for (const r of raw) {
    if (source.mode === 'filter' && !isAiRelevant(r.title, r.summary)) continue;
    rows.push({
      title: r.title,
      link: r.link,
      publishedAt: r.publishedAt,
      summary: cleanSummary(r.summary),
      sourceCategories: r.categories,
      source: source.name,
      sourceKey: source.key,
      sourceWeight: source.weight,
      lang: source.lang,
    });
  }
  console.log(`  · ${source.name.padEnd(12, ' ')} ${String(raw.length).padStart(3)} 条原始 → ${rows.length} 条入选`);
  return rows;
}

/** Hacker News 热门（作为社区热度信号补充，失败则跳过） */
async function fetchHackerNews() {
  const since = Math.floor((Date.now() - WINDOW_HOURS * 3600 * 1000) / 1000);
  const queries = ['AI', 'LLM', 'OpenAI'];
  const seen = new Set();
  const rows = [];

  for (const q of queries) {
    const url = `https://hn.algolia.com/api/v1/search?tags=story&query=${encodeURIComponent(q)}&numericFilters=points%3E%3D60,created_at_i%3E${since}&hitsPerPage=20`;
    let text = await fetchText(url, { timeout: 12000, headers: { Accept: 'application/json' } });
    if (!text) text = await fetchText(url, { timeout: 12000, headers: { Accept: 'application/json' } });
    if (!text) continue;
    try {
      const data = JSON.parse(text);
      for (const hit of data.hits || []) {
        if (!hit.title || !hit.objectID || seen.has(hit.objectID)) continue;
        if (hit.points < 60 || !isAiRelevant(hit.title)) continue;
        seen.add(hit.objectID);
        rows.push({
          title: hit.title,
          link: hit.url || `https://news.ycombinator.com/item?id=${hit.objectID}`,
          publishedAt: new Date((hit.created_at_i || 0) * 1000).toISOString(),
          summary: '',
          sourceCategories: [],
          source: 'Hacker News',
          sourceKey: 'hackernews',
          sourceWeight: 1.2,
          lang: 'en',
          heat: hit.points,
          discussion: `https://news.ycombinator.com/item?id=${hit.objectID}`,
        });
      }
    } catch {
      // 单个查询失败不影响其他查询
    }
  }

  rows.sort((a, b) => b.heat - a.heat);
  const picked = rows.slice(0, 6);
  console.log(`  · ${'Hacker News'.padEnd(12, ' ')} 热门 ${picked.length} 条`);
  return picked;
}

/* ------------------------------ 清洗与去重 ------------------------------ */

// 聚合类早报/晚报信息密度低、分类困难，直接过滤
const NOISE_TITLE_RE = /^\s*(\d+点\d*氪|早报|晚报|晨报|午报|一周要闻|本周要闻|一周回顾|每日要闻)/i;

function normalizeItems(rows) {
  const cutoff = Date.now() - WINDOW_HOURS * 3600 * 1000;
  const future = Date.now() + 2 * 3600 * 1000;
  const out = [];
  for (const row of rows) {
    if (!row.title || !row.link) continue;
    if (NOISE_TITLE_RE.test(row.title)) continue;
    let iso = row.publishedAt;
    if (!iso) continue;
    let ts = new Date(iso).getTime();
    if (Number.isNaN(ts)) continue;
    if (ts > future) ts = Date.now();
    if (ts < cutoff) continue;
    out.push({ ...row, publishedAt: new Date(ts).toISOString() });
  }

  // 先按 URL 去重（保留分数更高的来源），再按标题相似度去重
  out.sort((a, b) => b.sourceWeight - a.sourceWeight);
  const byUrl = new Map();
  for (const row of out) {
    const key = normalizeUrl(row.link);
    if (byUrl.has(key)) {
      const kept = byUrl.get(key);
      kept.alsoOn = [...new Set([...(kept.alsoOn || []), row.source])];
      continue;
    }
    byUrl.set(key, row);
  }

  const unique = [];
  for (const row of byUrl.values()) {
    const tokens = titleTokens(row.title);
    const dup = unique.find((kept) => kept._tokens && jaccard(kept._tokens, tokens) >= 0.72);
    if (dup) {
      dup.alsoOn = [...new Set([...(dup.alsoOn || []), row.source])];
      if (row.heat && (!dup.heat || row.heat > dup.heat)) dup.heat = row.heat;
      continue;
    }
    row._tokens = tokens;
    unique.push(row);
  }
  return unique;
}

function enrich(row) {
  const cls = classify(row);
  const item = {
    id: itemId(row.link, row.title),
    title: row.title,
    url: row.link,
    summary: row.summary || '',
    source: row.source,
    sourceKey: row.sourceKey,
    publishedAt: row.publishedAt,
    lang: row.lang,
    category: cls.category,
    categoryLabel: CATEGORIES[cls.category].label,
    tags: cls.tags,
    score: 0,
    heat: row.heat || 0,
    alsoOn: row.alsoOn || [],
    discussion: row.discussion || '',
  };
  item.score = scoreItem({ ...row, category: item.category });
  const analysis = ruleAnalysis(item);
  item.why = analysis.why;
  item.signal = analysis.signal;
  item.analysisBy = 'rules';
  delete row._tokens;
  return item;
}

/** 按日期分组后，做每源限额 + 总数限额 */
function limitPerDay(items) {
  const sorted = [...items].sort((a, b) => b.score - a.score);
  const sourceCount = new Map();
  const picked = [];
  for (const item of sorted) {
    const n = sourceCount.get(item.sourceKey) || 0;
    if (n >= MAX_PER_SOURCE) continue;
    sourceCount.set(item.sourceKey, n + 1);
    picked.push(item);
    if (picked.length >= MAX_ITEMS_PER_DAY) break;
  }
  return picked.sort((a, b) => b.score - a.score);
}

/** 跨日去重：同一条新闻只保留在最新一期，并重算当日统计 */
function reconcileDays(days) {
  const seen = new Set();
  for (const date of Object.keys(days).sort().reverse()) {
    const day = days[date];
    if (!day || !Array.isArray(day.items)) continue;
    const kept = day.items.filter((it) => !seen.has(it.id));
    kept.forEach((it) => seen.add(it.id));
    if (kept.length === 0) {
      delete days[date];
      continue;
    }
    if (kept.length === day.items.length) continue;

    day.items = kept;
    const ids = new Set(kept.map((i) => i.id));
    const counts = {};
    for (const it of kept) counts[it.category] = (counts[it.category] || 0) + 1;

    day.themes = (day.themes || [])
      .map((t) => ({ ...t, evidence: (t.evidence || []).filter((id) => ids.has(id)), count: counts[t.category] || 0 }))
      .filter((t) => t.count > 0)
      .map((t, i) => ({ ...t, index: i + 1 }));

    day.overview.stats.items = kept.length;
    day.overview.stats.themes = day.themes.length;
    day.overview.stats.sources = new Set(kept.map((i) => i.source)).size;
    day.overview.byCategory = CATEGORY_ORDER.filter((k) => counts[k]).map((k) => ({
      key: k,
      label: CATEGORIES[k].label,
      count: counts[k],
    }));
    day.overview.mustRead = (day.overview.mustRead || []).filter((id) => ids.has(id));
    if (day.overview.mustRead.length === 0) day.overview.mustRead = kept.slice(0, 3).map((i) => i.id);
  }
}

/* ------------------------------ 日报生成 ------------------------------ */

async function buildDay(date, items, existingDay) {
  // 若与已有当日数据相比没有变化，保留旧版（避免抓取抖动时把一天的内容换少）
  if (existingDay && existingDay.items.length > items.length && items.length < 8) {
    console.log(`  · ${date} 新抓到 ${items.length} 条，少于已有 ${existingDay.items.length} 条，保留旧版`);
    return existingDay;
  }

  // 卡片文案固定来自规则引擎（前端标注「规则解读」）；大模型只负责当天的「AI 精评」
  for (const item of items) item.analysisBy = 'rules';

  const prevEditorial = existingDay && existingDay.editorial ? existingDay.editorial : null;
  const sameItems =
    !!prevEditorial &&
    existingDay.items.length === items.length &&
    (() => {
      const prevIds = new Set(existingDay.items.map((it) => it.id));
      return items.every((it) => prevIds.has(it.id));
    })();

  let editorial = prevEditorial;
  if (DRY_RUN) {
    editorial = null;
  } else if (!sameItems) {
    // 当天要闻有变化才重新请模型写；生成失败时沿用已有精评，不把当天的精评弄丢
    editorial = (await generateEditorial(date, items)) || prevEditorial;
  }

  return buildBriefing(date, items, { sourceTotal: SOURCES.length + 1, editorial });
}

async function loadExisting() {
  try {
    const text = await readFile(OUT_JSON, 'utf8');
    const data = JSON.parse(text);
    return data && data.days ? data : null;
  } catch {
    return null;
  }
}

async function writeOutput(output) {
  await mkdir(path.dirname(OUT_JSON), { recursive: true });
  await writeFile(OUT_JSON, JSON.stringify(output), 'utf8');
  await writeFile(
    OUT_JS,
    `/* 自动生成，请勿手改。由 scripts/fetch-news.mjs 输出 */\nwindow.__AI_SIGNAL__ = ${JSON.stringify(output)};\n`,
    'utf8'
  );
}

/** --editorial：不抓取，只为已有日报补写 / 重写 AI 精评 */
async function runEditorialOnly(existing) {
  const onlyMissing = process.argv.includes('--missing');
  const status = llmStatus();
  if (!status.enabled) {
    console.error('✖ 未启用大模型（LLM_PROVIDER=off 或 LLM_DISABLED=1），无法生成 AI 精评。');
    process.exitCode = 1;
    return;
  }
  if (!existing || !existing.days) {
    console.error('✖ 没有既有日报数据，请先运行 node scripts/fetch-news.mjs');
    process.exitCode = 1;
    return;
  }

  console.log(`▶ AI 每日信号 · 补写 AI 精评（${status.provider} / ${status.model}）`);
  let changed = false;
  for (const date of Object.keys(existing.days).sort().reverse()) {
    const day = existing.days[date];
    if (!day || !Array.isArray(day.items) || day.items.length === 0) continue;
    if (onlyMissing && day.editorial && day.editorial.by === 'llm') {
      console.log(`  · ${date} 已有 AI 精评，跳过`);
      continue;
    }
    const editorial = await generateEditorial(date, day.items);
    if (editorial) {
      day.editorial = editorial;
      changed = true;
      console.log(`  ✓ ${date} AI 精评：${editorial.headline}（${editorial.modelResolved}）`);
    } else {
      console.log(`  ! ${date} AI 精评生成失败，保留原状`);
    }
  }

  if (!changed) {
    console.log('  没有写入任何变更。');
    return;
  }
  existing.meta = { ...(existing.meta || {}), generatedAt: new Date().toISOString(), llm: status.enabled, llmProvider: status.provider, llmModel: status.model };
  await writeOutput(existing);
  console.log(`✔ 已写入 AI 精评：${Object.keys(existing.days).filter((d) => existing.days[d].editorial).length} 天`);
}

async function main() {
  const existing = await loadExisting();
  if (EDITORIAL_ONLY) {
    await runEditorialOnly(existing);
    return;
  }

  console.log('▶ AI 每日信号 · 开始抓取');
  const days = { ...(existing?.days || {}) };

  const results = await Promise.allSettled([
    ...SOURCES.map((s) => fetchSource(s)),
    fetchHackerNews(),
  ]);
  const rows = results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
  console.log(`  原始条目合计 ${rows.length} 条`);

  const unique = normalizeItems(rows);
  console.log(`  去重后 ${unique.length} 条（时间窗 ${WINDOW_HOURS}h）`);

  const grouped = new Map();
  for (const row of unique) {
    const date = beijingDate(row.publishedAt);
    if (!grouped.has(date)) grouped.set(date, []);
    grouped.get(date).push(row);
  }

  for (const [date, rowsOfDay] of [...grouped.entries()].sort()) {
    const items = limitPerDay(rowsOfDay.map(enrich));
    if (items.length === 0) continue;
    const day = await buildDay(date, items, days[date]);
    days[date] = day;
    const editorialNote = day.editorial ? `AI 精评：${day.editorial.headline}` : 'AI 精评：未生成（回退为无精评）';
    console.log(`  ✓ ${date} 生成日报：${day.items.length} 条 · ${day.themes.length} 个主题 · ${editorialNote}`);
  }

  reconcileDays(days);

  const keep = Object.keys(days)
    .filter((d) => days[d] && Array.isArray(days[d].items) && days[d].items.length > 0)
    .sort()
    .reverse()
    .slice(0, MAX_DAYS);
  const prunedDays = Object.fromEntries(keep.sort().reverse().map((d) => [d, days[d]]));

  const output = {
    meta: {
      site: 'AI 每日信号',
      generatedAt: new Date().toISOString(),
      latestDate: keep[0] || null,
      totalDays: keep.length,
      timezone: 'Asia/Shanghai',
      llm: llmStatus().enabled,
      llmProvider: llmStatus().provider,
      llmModel: llmStatus().model,
      sources: [...SOURCES.map(({ key, name, url, lang }) => ({ key, name, url, lang })), { key: 'hackernews', name: 'Hacker News', url: 'https://news.ycombinator.com', lang: 'en' }],
    },
    days: prunedDays,
  };

  if (DRY_RUN) {
    console.log(JSON.stringify(output, null, 2).slice(0, 3000));
    console.log('（--dry 模式，未写入文件）');
    return;
  }

  if (keep.length === 0) {
    console.warn('⚠ 本次没有抓到任何有效条目，保留既有数据文件不变。');
    if (!existing) process.exitCode = 1;
    return;
  }

  await writeOutput(output);

  const latest = prunedDays[keep[0]];
  console.log(`✔ 写入完成：${keep.length} 天（最新 ${output.meta.latestDate}，${latest.items.length} 条）`);
}

main().catch((err) => {
  console.error('✖ 抓取失败：', err);
  process.exitCode = 1;
});

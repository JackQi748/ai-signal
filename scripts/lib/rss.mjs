/**
 * 轻量 RSS 2.0 / Atom 解析器（零依赖）
 * 只抽取日报需要的字段：标题、链接、发布时间、摘要、分类。
 */

const NAMED_ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’', hellip: '…',
  mdash: '—', ndash: '–', middot: '·', copy: '©', reg: '®', trade: '™',
};

export function decodeEntities(input = '') {
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => safeCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => safeCodePoint(parseInt(dec, 10)))
    .replace(/&([a-z]+);/gi, (m, name) => NAMED_ENTITIES[name.toLowerCase()] ?? m);
}

function safeCodePoint(code) {
  try {
    return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : '';
  } catch {
    return '';
  }
}

export function stripHtml(input = '') {
  // 先解包 CDATA（否则 <![CDATA[...]]> 会被当成标签整体删掉），再去标签，解码实体后再去一次标签
  // （有些源会把 HTML 转义成 &lt;p&gt; 塞进摘要），最后压缩空白
  const unwrapped = String(input).replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
  const noTags = unwrapped
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');
  return decodeEntities(noTags)
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function firstTag(block, tags) {
  for (const tag of tags) {
    const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i');
    const m = block.match(re);
    if (m && m[1] && m[1].trim()) return m[1].trim();
  }
  return '';
}

function extractLink(block) {
  // RSS: <link>https://...</link> 或 <link><![CDATA[https://...]]></link>
  const plain = block.match(/<link(?:\s[^>]*)?>\s*([\s\S]*?)\s*<\/link>/i);
  if (plain) {
    const href = decodeEntities(plain[1]).replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').trim();
    if (/^https?:/i.test(href)) return href;
  }

  // Atom: <link rel="alternate" href="..."/>
  const candidates = [...block.matchAll(/<link\b([^>]*?)\/?>/gi)].map((m) => m[1]);
  const parsed = candidates
    .map((attrs) => ({
      href: decodeEntities((attrs.match(/href\s*=\s*["']([^"']+)["']/i) || [])[1] || ''),
      rel: (attrs.match(/rel\s*=\s*["']([^"']+)["']/i) || [])[1] || 'alternate',
    }))
    .filter((l) => l.href && /^https?:/i.test(l.href));

  return (parsed.find((l) => l.rel === 'alternate') || parsed[0] || {}).href || '';
}

/** 兼容 RFC822 / ISO 8601 / "2026-12-31 14:49:01  +0800" 等格式 */
export function parseDate(raw) {
  if (!raw) return null;
  const text = decodeEntities(String(raw)).trim();
  if (!text) return null;

  // 2026-12-31 14:49:01  +0800 / 2026-12-31 14:49:01
  const m = text.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2})?)(?:\.\d+)?\s*(Z|[+-]\d{2}:?\d{2})?$/);
  if (m) {
    const [, date, time, tz] = m;
    let zone = tz || '';
    if (/^[+-]\d{4}$/.test(zone)) zone = `${zone.slice(0, 3)}:${zone.slice(3)}`;
    const iso = `${date}T${time.length === 5 ? `${time}:00` : time}${zone || ''}`;
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }

  const d = new Date(text);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function extractDate(block) {
  const raw = firstTag(block, ['pubDate', 'published', 'updated', 'dc:date', 'created', 'date']);
  return parseDate(raw);
}

function extractCategories(block) {
  const cats = [];
  const re = /<category(?:\s[^>]*)?>([\s\S]*?)<\/category>/gi;
  let m;
  while ((m = re.exec(block)) !== null) {
    const text = stripHtml(m[1]);
    if (text && text.length <= 24) cats.push(text);
  }
  return [...new Set(cats)].slice(0, 4);
}

/**
 * @param {string} xml 原始 XML
 * @returns {Array<{title:string, link:string, publishedAt:string|null, summary:string, categories:string[]}>}
 */
export function parseFeed(xml) {
  const items = [];
  const re = /<(item|entry)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi;
  let m;
  while ((m = re.exec(xml)) !== null) {
    const block = m[2];
    const title = stripHtml(firstTag(block, ['title']));
    const link = extractLink(block);
    if (!title || !link) continue;

    const summaryRaw = firstTag(block, ['description', 'summary', 'content:encoded', 'content', 'media:description']);
    const summary = stripHtml(summaryRaw).slice(0, 280);

    items.push({
      title: title.slice(0, 160),
      link,
      publishedAt: extractDate(block),
      summary,
      categories: extractCategories(block),
    });
  }
  return items;
}

/** 带超时与 UA 的抓取，失败返回 null（不抛出，交给调用方降级） */
export async function fetchText(url, { timeout = 15000, headers = {} } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
        Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, application/json;q=0.9, */*;q=0.5',
        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
        ...headers,
      },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } catch (err) {
    console.warn(`  ! 抓取失败 ${url} -> ${err.message}`);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

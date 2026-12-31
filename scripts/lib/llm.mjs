/**
 * 可选的大模型增强（OpenAI 兼容接口）。
 * 未配置 LLM_API_KEY 时整个模块不生效，脚本自动使用规则分析结果。
 *
 * 环境变量：
 *   LLM_API_KEY   —— 必填才启用（也兼容 OPENAI_API_KEY）
 *   LLM_BASE_URL  —— 默认 https://api.openai.com/v1
 *   LLM_MODEL     —— 默认 gpt-4o-mini
 */

const VALID_CATEGORIES = new Set(['model', 'chip', 'capital', 'policy', 'app', 'safety', 'research', 'other']);

export function llmEnabled() {
  return Boolean(process.env.LLM_API_KEY || process.env.OPENAI_API_KEY);
}

function config() {
  return {
    key: process.env.LLM_API_KEY || process.env.OPENAI_API_KEY,
    base: (process.env.LLM_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, ''),
    model: process.env.LLM_MODEL || 'gpt-4o-mini',
  };
}

const SYSTEM_PROMPT = `你是一名资深的 AI 产业分析师，为中文读者撰写每日 AI 新闻简报。
你的任务是：基于给定的新闻标题与摘要，写出克制、有洞察、不编造事实的解读。

硬性要求：
1. 只使用输入里给出的信息，绝不编造数字、日期、人名、产品细节。信息不足时，用「据披露」「目前公开信息有限」等措辞。
2. 全部输出简体中文，除专有名词外不夹英文。
3. 每条 news 输出：
   - summary：一句话事实摘要，不超过 42 个汉字，只复述已知事实。
   - why.direct：直接原因，1-2 句，说明这件事为什么会发生（触发因素）。
   - why.driver：深层动因，1-2 句，放到行业竞争、成本、技术或政策的结构性背景里解释。
   - why.impact：可能影响，1-2 句，说明会传导到谁、改变什么。
   - signal：1 句，读者后续应该观察什么指标或动作。
4. themes：把当天的新闻归纳为 2-4 个主题，每个主题给出 title（不超过 20 字）、claim（一句判断，不超过 45 字）、chain（固定三段：直接诱因 / 深层动因 / 连锁反应，各 1-2 句）、watch（观察指标，1 句）。theme.category 只能取 model、chip、capital、policy、app、safety、research、other 之一。
5. lead：当日综述，不超过 70 个汉字，点出主线，不罗列标题。
6. 只输出一个 JSON 对象，不要 markdown 代码块，不要额外说明。

输出 JSON 结构：
{"lead":"...","items":[{"id":"...","summary":"...","why":{"direct":"...","driver":"...","impact":"..."},"signal":"..."}],"themes":[{"category":"...","title":"...","claim":"...","chain":[{"label":"直接诱因","text":"..."},{"label":"深层动因","text":"..."},{"label":"连锁反应","text":"..."}],"watch":"..."}]}`;

function buildUserPrompt(date, items) {
  const payload = items.map((it) => ({
    id: it.id,
    title: it.title,
    source: it.source,
    summary: it.summary || '',
    category: it.category,
  }));
  return `日期：${date}\n新闻数量：${payload.length}\n新闻列表（JSON）：\n${JSON.stringify(payload, null, 1)}`;
}

function parseJsonLoose(text) {
  if (!text) return null;
  const cleaned = text.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end === -1) return null;
  try {
    return JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return null;
  }
}

/**
 * @returns {Promise<null | {lead:string, items:Map<string,object>, themes:Array}>}
 */
export async function enhanceWithLLM(date, items, { timeout = 60000 } = {}) {
  if (!llmEnabled() || items.length === 0) return null;
  const { key, base, model } = config();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);

  try {
    const res = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model,
        temperature: 0.35,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: buildUserPrompt(date, items) },
        ],
      }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
    const data = await res.json();
    const content = data?.choices?.[0]?.message?.content;
    const parsed = parseJsonLoose(content);
    if (!parsed) throw new Error('模型未返回可解析的 JSON');

    const byId = new Map();
    for (const it of parsed.items || []) {
      if (!it || !it.id) continue;
      const why = it.why || {};
      if (!it.summary && !why.direct) continue;
      byId.set(String(it.id), {
        summary: typeof it.summary === 'string' ? it.summary.trim().slice(0, 120) : '',
        why: {
          direct: typeof why.direct === 'string' ? why.direct.trim() : '',
          driver: typeof why.driver === 'string' ? why.driver.trim() : '',
          impact: typeof why.impact === 'string' ? why.impact.trim() : '',
        },
        signal: typeof it.signal === 'string' ? it.signal.trim() : '',
      });
    }

    const themes = (Array.isArray(parsed.themes) ? parsed.themes : [])
      .filter((t) => t && VALID_CATEGORIES.has(t.category) && t.title && t.claim)
      .slice(0, 4)
      .map((t, i) => ({
        id: `theme-${t.category}`,
        index: i + 1,
        category: t.category,
        categoryLabel: null, // 由调用方补齐
        title: String(t.title).slice(0, 40),
        claim: String(t.claim).slice(0, 120),
        chain: (Array.isArray(t.chain) ? t.chain : [])
          .slice(0, 3)
          .map((c, idx) => ({
            label: String(c?.label || ['直接诱因', '深层动因', '连锁反应'][idx]),
            text: String(c?.text || '').slice(0, 400),
          }))
          .filter((c) => c.text),
        watch: typeof t.watch === 'string' ? t.watch.slice(0, 300) : '',
        evidence: [],
        count: 0,
      }))
      .filter((t) => t.chain.length >= 2);

    return {
      lead: typeof parsed.lead === 'string' ? parsed.lead.trim().slice(0, 160) : null,
      items: byId,
      themes,
    };
  } catch (err) {
    console.warn(`  ! LLM 增强失败，回退到规则分析：${err.message}`);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

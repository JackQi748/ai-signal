/**
 * 规则分析引擎：分类、重要性打分、逐条原因分析、当日主题聚合。
 * 不依赖任何外部服务；卡片的原因分析始终来自这里（前端标注「规则解读」）。
 * 大模型只负责当天的「AI 精评」（见 llm.mjs），不覆盖卡片文本。
 */

export const CATEGORIES = {
  model: { key: 'model', label: '模型与产品', short: '模型' },
  chip: { key: 'chip', label: '算力与芯片', short: '算力' },
  capital: { key: 'capital', label: '资本与商业', short: '资本' },
  policy: { key: 'policy', label: '政策与监管', short: '政策' },
  app: { key: 'app', label: '应用与落地', short: '应用' },
  safety: { key: 'safety', label: '安全与治理', short: '安全' },
  research: { key: 'research', label: '研究与突破', short: '研究' },
  other: { key: 'other', label: '行业动态', short: '动态' },
};

export const CATEGORY_ORDER = ['model', 'chip', 'capital', 'policy', 'app', 'safety', 'research', 'other'];

// 备注：泛词（发布/推出/上线）权重刻意压低，专有名词与强信号词权重高，
// 避免「某公司发布 GPU」被误判为「模型与产品」。
const RULES = {
  model: [
    ['模型', 3], ['大模型', 4], ['多模态', 3], ['开源', 2], ['推理', 2], ['权重', 2], ['训练', 2],
    ['微调', 3], ['上下文', 2], ['语音', 2], ['视频生成', 3], ['文生图', 2], ['文生视频', 3],
    ['github', 0], ['gpt', 4], ['claude', 4], ['gemini', 4], ['llama', 4], ['qwen', 4],
    ['deepseek', 4], ['kimi', 4], ['grok', 4], ['mistral', 4], ['glm', 3], ['豆包', 4],
    ['混元', 3], ['文心', 3], ['llm', 3], ['reasoning', 2], ['multimodal', 2], ['open-source', 2],
    ['open weights', 2], ['model', 3], ['release', 1], ['launch', 1], ['发布', 1], ['推出', 1],
    ['上线', 1], ['版本', 1], ['token', 1],
  ],
  chip: [
    ['英伟达', 6], ['nvidia', 6], ['gpu', 6], ['tpu', 5], ['芯片', 6], ['算力', 5], ['数据中心', 3],
    ['台积电', 5], ['tsmc', 5], ['hbm', 5], ['asic', 5], ['晶圆', 5], ['半导体', 4], ['cuda', 3],
    ['摩尔线程', 6], ['寒武纪', 6], ['昇腾', 5], ['显卡', 5], ['chip', 5], ['data center', 3],
    ['datacenter', 3], ['superchip', 5], ['silicon', 2], ['算力集群', 5], ['光刻', 5], ['制程', 4],
    ['国产芯片', 5], ['加速卡', 4], ['服务器', 2], ['电力', 2], ['核电', 3],
  ],
  capital: [
    ['融资', 5], ['估值', 5], ['收购', 5], ['并购', 5], ['ipo', 5], ['上市', 3], ['营收', 3],
    ['财报', 3], ['订阅', 2], ['定价', 3], ['降价', 3], ['涨价', 2], ['亿元', 2], ['亿美元', 2],
    ['funding', 5], ['raises', 5], ['valuation', 5], ['acquire', 5], ['acquisition', 5],
    ['revenue', 3], ['profit', 2], ['price', 2], ['pricing', 3], ['billion', 2], ['million', 2],
    ['investment', 3], ['invests', 3], ['series', 2], ['layoff', 2], ['裁员', 3], ['收入', 2],
    ['订单', 3], ['合同', 2], ['国防部', 2], ['毛利', 3], ['arr', 3], ['合作', 2], ['亿', 1],
  ],
  policy: [
    ['监管', 5], ['法案', 5], ['政策', 2], ['诉讼', 5], ['起诉', 4], ['版权', 5], ['合规', 3],
    ['白宫', 3], ['欧盟', 3], ['法院', 4], ['禁令', 5], ['调查', 3], ['反垄断', 5], ['数据安全', 3],
    ['登记', 4], ['备案', 4], ['网信', 4], ['新规', 4], ['立法', 4], ['裁决', 4], ['判决', 3],
    ['条例', 4], ['审查', 3], ['regulation', 5], ['regulator', 5], ['lawsuit', 5], ['copyright', 5],
    ['court', 4], ['ban', 4], ['antitrust', 5], ['senate', 3], ['congress', 3], ['policy', 2],
    ['privacy', 3], ['compliance', 3],
  ],
  app: [
    ['应用', 2], ['落地', 3], ['功能', 2], ['助手', 3], ['机器人', 4], ['具身', 5], ['自动驾驶', 5],
    ['医疗', 3], ['教育', 3], ['办公', 3], ['客服', 3], ['电商', 2], ['游戏', 2], ['影视', 2],
    ['编程', 3], ['代码', 2], ['审核', 2], ['工作流', 3], ['研发', 2], ['效率', 2], ['搜索', 2],
    ['手机', 2], ['眼镜', 3], ['可穿戴', 3], ['智能体', 4], ['代理', 2], ['发布', 1], ['上线', 1],
    ['推出', 1], ['agent', 4], ['assistant', 3], ['copilot', 4], ['robot', 4], ['healthcare', 3],
    ['autonomous', 4], ['enterprise', 2], ['app', 2], ['feature', 2], ['deploy', 2], ['device', 2],
    ['workflow', 3], ['coding', 3], ['规模化', 2],
  ],
  safety: [
    ['安全', 3], ['对齐', 3], ['风险', 2], ['幻觉', 5], ['越狱', 5], ['泄露', 4], ['被盗', 6],
    ['窃取', 6], ['盗取', 6], ['诈骗', 4], ['深度伪造', 5], ['虚假信息', 5], ['内容审核', 3],
    ['伦理', 4], ['隐私', 3], ['攻击', 3], ['漏洞', 4], ['入侵', 4], ['提示注入', 5],
    ['deepfake', 5], ['safety', 3], ['alignment', 3], ['jailbreak', 5], ['misinformation', 5],
    ['security', 3], ['vulnerability', 4], ['leak', 4], ['scam', 4], ['abuse', 3], ['hack', 3],
    ['breach', 4], ['stolen', 6], ['steal', 4], ['prompt injection', 5],
  ],
  research: [
    ['论文', 5], ['研究', 2], ['突破', 3], ['基准', 3], ['评测', 3], ['实验', 2], ['科学家', 2],
    ['刷新', 3], ['数据集', 3], ['零样本', 4], ['泛化', 4], ['sota', 4], ['paper', 4],
    ['research', 2], ['benchmark', 4], ['study', 2], ['breakthrough', 4], ['state-of-the-art', 5],
    ['scientists', 2], ['dataset', 3],
  ],
};

/** 安全事件类关键词：出现时直接归入「安全与治理」，避免被模型名带偏 */
const SAFETY_OVERRIDE = /被盗|窃取|盗取|泄露|泄漏|诈骗|攻击|入侵|漏洞|越狱|深度伪造|提示注入|间谍|木马|后门|窃听|倒卖|stolen|breach|jailbreak|vulnerab|deepfake|prompt injection|spyware|malware|trojan/i;

const ENTITIES = [
  ['OpenAI', /\bopenai\b|chatgpt|sora|奥特曼|altman/i],
  ['Anthropic', /\banthropic\b|\bclaude\b/i],
  ['Google', /\bgoogle\b|\bgemini\b|deepmind|谷歌/i],
  ['Meta', /\bmeta\b|\bllama\b/i],
  ['Apple', /\bapple\b|苹果|siri/i],
  ['Microsoft', /\bmicrosoft\b|微软|copilot/i],
  ['NVIDIA', /\bnvidia\b|英伟达/i],
  ['AMD', /\bamd\b|苏姿丰/i],
  ['DeepSeek', /deepseek|深度求索/i],
  ['阿里', /阿里|通义|qwen|千问/i],
  ['字节跳动', /字节|豆包|seed/i],
  ['腾讯', /腾讯|混元|元宝/i],
  ['百度', /百度|文心|ernie/i],
  ['月之暗面', /月之暗面|kimi|moonshot/i],
  ['智谱', /智谱|glm|zhipu/i],
  ['MiniMax', /minimax|海螺/i],
  ['xAI', /\bxai\b|\bgrok\b/i],
  ['Mistral', /mistral/i],
  ['Amazon', /\bamazon\b|aws|亚马逊/i],
  ['华为', /华为|昇腾|盘古|harmony/i],
  ['小米', /小米|xiaomi/i],
  ['特斯拉', /特斯拉|tesla/i],
  ['宇树', /宇树|unitree/i],
  ['Figure', /\bfigure\b/i],
  ['软银', /软银|softbank/i],
  ['三星', /三星|samsung/i],
  ['摩尔线程', /摩尔线程|mthreads/i],
  ['寒武纪', /寒武纪|cambricon/i],
  ['阶跃星辰', /阶跃星辰|stepfun/i],
  ['商汤', /商汤|sensetime/i],
  ['科大讯飞', /讯飞|iflytek/i],
  ['高通', /\bqualcomm\b|高通/i],
  ['Intel', /\bintel\b|英特尔/i],
  ['Palantir', /palantir/i],
  ['SpaceX', /spacex/i],
];

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchKeyword(text, kw) {
  const k = kw.toLowerCase();
  if (/[a-z0-9]/.test(k) && /^[\x00-\x7f]+$/.test(k)) {
    const re = new RegExp(`(^|[^a-z0-9])${escapeRe(k)}s?([^a-z0-9]|$)`, 'i');
    return re.test(text);
  }
  return text.includes(k);
}

/** 实体按在标题中出现的先后排序，第一个通常就是新闻的主角 */
export function extractEntities(text) {
  const found = [];
  for (const [name, re] of ENTITIES) {
    const m = text.match(re);
    if (m) found.push({ name, index: m.index ?? 0 });
  }
  return found
    .sort((a, b) => a.index - b.index)
    .map((f) => f.name)
    .slice(0, 4);
}

/** 判断一条综合源内容是否与 AI 相关（AI 垂类源直接放行） */
export function isAiRelevant(title, summary = '') {
  const text = `${title} ${summary}`;
  const re = /(?<![a-z])ai(?![a-z])|人工智能|大模型|模型|智能体|机器人|具身|算力|芯片|gpu|英伟达|nvidia|openai|anthropic|claude|gemini|chatgpt|deepseek|kimi|通义|豆包|文心|混元|llm|aigc|生成式|自动驾驶|多模态|agent/i;
  return re.test(text);
}

/** 主分类 + 标签 */
export function classify(item) {
  const title = item.title || '';
  const summary = (item.summary || '').slice(0, 140);
  const tagText = (item.categories || []).join(' ');

  // 年度盘点/综述类文章信息太泛，统一归入行业动态
  if (/年度|这一年|盘点|回顾|年终|上半年|下半年|周报|盘点|总结|复盘|forecast|year in review/i.test(title)) {
    const entities = extractEntities(`${title} ${summary}`);
    return { category: 'other', score: 0, tags: [...new Set(['行业动态', ...entities])].slice(0, 4), entities };
  }

  let best = { key: 'other', score: 0 };
  for (const [key, rules] of Object.entries(RULES)) {
    let titleScore = 0;
    let summaryScore = 0;
    for (const [kw, w] of rules) {
      if (matchKeyword(title, kw)) titleScore += w;
      else if (matchKeyword(summary, kw)) summaryScore += w * 0.45;
      if (item.sourceCategories && matchKeyword(tagText, kw)) summaryScore += w * 0.25;
    }
    // 摘要只是辅助：封顶，避免长摘要把分类带偏
    const score = titleScore + Math.min(summaryScore, 4.5);
    if (score > best.score) best = { key, score };
  }

  let category = best.score >= 2 ? best.key : 'other';
  // 安全事件优先：避免「某模型代码被盗」被归到模型发布
  if (SAFETY_OVERRIDE.test(title) && best.score >= 2) category = 'safety';

  const entities = extractEntities(`${title} ${summary}`);
  const tags = [CATEGORIES[category].label, ...entities];
  return { category, score: best.score, tags: [...new Set(tags)].slice(0, 4), entities };
}

/** 重要性打分：源权重 + 关键词强度 + 热度 + 时效 */
export function scoreItem(item) {
  const text = `${item.title} ${item.summary || ''}`;
  let score = (item.sourceWeight || 1) * 2.2;

  const boosters = [
    [/发布|推出|上线|开源|release|launch|unveil|announce/i, 2],
    [/首个|首次|第一次|first|breakthrough|突破|里程碑/i, 2.5],
    [/融资|收购|并购|估值|raises|acquire|valuation|billion|亿/i, 1.6],
    [/openai|anthropic|google|gemini|gpt|claude|nvidia|英伟达|deepseek|苹果|apple|microsoft|微软/i, 1.6],
    [/开源|open-source|open weights|价格|定价|降价|免费|pricing|price/i, 1],
    [/调查|诉讼|监管|禁令|lawsuit|ban|regulat/i, 1],
  ];
  for (const [re, w] of boosters) if (re.test(text)) score += w;

  if (item.heat) score += Math.min(item.heat / 90, 4);
  if (item.category && item.category !== 'other') score += 0.8;

  // 24 小时内的内容略微加权
  if (item.publishedAt) {
    const ageH = (Date.now() - new Date(item.publishedAt).getTime()) / 36e5;
    if (ageH <= 12) score += 1.2;
    else if (ageH <= 24) score += 0.8;
    else if (ageH <= 48) score += 0.3;
  }
  return Math.round(score * 10) / 10;
}

/** 每条新闻的「为什么」：直接原因 / 深层动因 / 可能影响 / 观察指标 */
const PLAYBOOK = {
  model: {
    direct: '一次模型或产品能力的更新，直接改变了开发者与用户手上的可选方案，现有工具链需要重新评估。',
    driver: '大模型竞争已从「能不能做」转向「谁更便宜、更可靠、更易接入」。厂商必须持续抬高能力上限并压低使用成本，才能留住开发者与用户。',
    impact: '同赛道会迅速出现对标与降价，能力基线被整体抬高；应用层公司的差异化空间收窄，价值更集中在分发、数据与场景理解上。',
    signal: '关注后续的基准复现、实际定价与开放范围，以及真实用户的迁移数据，而不是只看发布时的演示。',
  },
  chip: {
    direct: '算力供给、芯片设计或数据中心建设的变动，直接决定了模型训练与推理的成本曲线和交付节奏。',
    driver: '模型规模与推理需求的增长快于硬件迭代，谁掌握算力供给与成本，谁就掌握了这一轮 AI 产业的定价权。',
    impact: '算力约束会沿着「芯片—云—模型—应用」逐层传导，最终反映在每个 token 的价格、服务可用性与区域分布上。',
    signal: '关注产能与交付周期、云厂商资本开支、租赁价格，以及国产或替代方案的实际落地比例。',
  },
  capital: {
    direct: '资金流向与商业条款的变化，直接反映市场对 AI 相关标的的定价与预期，也决定了相关公司的扩张速度。',
    driver: '在一级市场融资窗口收紧的背景下，资本正在向少数被认为有确定性的方向集中：能验证收入、能锁住算力、能占据入口的项目更容易拿到钱。',
    impact: '头部与尾部公司的资源差距会被进一步拉大，行业整合加快，同时商业化压力会更快传导到产品定价与用户端。',
    signal: '关注收入结构与毛利率、续费率、算力成本占比，而不只是融资额或估值数字。',
  },
  policy: {
    direct: '监管、司法或政策层面的动作，直接改变 AI 产品的合规边界与市场准入条件。',
    driver: 'AI 能力扩散速度超过了现有法律与监管框架的更新速度，版权、安全、竞争秩序等问题集中暴露，迫使规则制定者出手。',
    impact: '合规成本上升会重塑产品设计（数据来源、模型透明度、内容标识），头部厂商更有能力承担合规成本，行业集中度可能因此提高。',
    signal: '关注最终生效的条文与判例、执行力度与时间表，以及厂商在合规上的具体调整动作。',
  },
  app: {
    direct: 'AI 能力被嵌入具体场景与产品，意味着技术开始真正面对真实用户的检验。',
    driver: '模型能力趋于同质化之后，竞争优势从参数转向场景、数据与分发，厂商需要尽快把能力变成用户愿意持续使用的功能。',
    impact: '成功落地的场景会形成数据飞轮，拉大与追随者的差距；同时会重塑相关行业的服务流程与人力结构。',
    signal: '关注真实留存与使用频次、付费转化，以及是否带来可量化的效率提升。',
  },
  safety: {
    direct: '安全、对齐或滥用风险的暴露，直接影响用户信任与产品的可用边界。',
    driver: '能力越强，滥用与失控的潜在代价越高；部署范围快速扩大时，安全研究往往滞后于能力迭代，风险事件就会集中出现。',
    impact: '安全成本会成为部署的前置条件，推动评测、防护与保险等配套产业发展，也可能招致更严格的监管。',
    signal: '关注事件的影响范围、厂商的响应与修复速度，以及是否推动行业标准或监管介入。',
  },
  research: {
    direct: '新的研究结果或评测结论，正在重画技术上限与可行性的边界。',
    driver: '前沿竞争需要下一级的能力突破，而学术界与产业实验室都在争夺「定义新范式」的位置和人才。',
    impact: '一旦方法被复现，会快速进入开源社区与产品化管道，改变未来 6 到 18 个月的技术路线与竞争格局。',
    signal: '关注是否开源、复现难度、实际算力开销，以及从论文到产品的迁移周期。',
  },
  other: {
    direct: '这条动态反映了 AI 行业在技术、商业或生态层面的一次具体变化。',
    driver: 'AI 产业仍处在高速演进期，技术、资本与政策多方力量交织，任何局部变化都可能被放大为行业信号。',
    impact: '其影响取决于后续是否有跟随者与配套落地，短期看更值得关注它指向了怎样的长期趋势。',
    signal: '关注是否有更多厂商跟进，以及它对普通用户与开发者的实际影响。',
  },
};

/** 关键词特化：让分析更贴合具体事件，减少模板感 */
const NOTES = [
  { slot: 'driver', re: /开源|open[- ]?source|open weights|开放权重|权重开放/i, text: '选择开源或开放权重，通常是用生态换时间：先让开发者跑起来，再在算力、企业服务或托管收入上收回价值。' },
  { slot: 'driver', re: /融资|raises|funding|估值|valuation|billion/i, text: '在资本更挑剔的阶段拿到资金，说明投资方押注的是稀缺性——算力、数据、牌照或明确的收入路径。' },
  { slot: 'driver', re: /降价|降价潮|免费|price cut|price war|slash/i, text: '主动降价或降价跟随，往往意味着厂商判断用户规模与生态位置比单次毛利更重要。' },
  { slot: 'impact', re: /机器人|具身|robot|embodied|人形/i, text: '具身智能仍处于从实验室走向量产的早期，硬件成本、数据采集与可靠性是规模化的三道关口。' },
  { slot: 'impact', re: /法院|lawsuit|诉讼|判决|裁决|court/i, text: '判例一旦确立，会成为同类纠纷的参照，影响整个行业的数据使用与内容授权方式。' },
  { slot: 'impact', re: /安全|漏洞|攻击|泄漏|泄露|safety|breach|vulnerab/i, text: '安全问题会直接消耗用户信任，并可能加快监管与行业标准的出台。' },
  { slot: 'impact', re: /智能体|agent|copilot/i, text: '智能体能否稳定完成任务并承担责任，决定了它只是演示品还是生产力工具。' },
];

/** 直接原因：按事件类型给出更具体的说法，模板兜底时带入新闻主体（公司/产品名） */
const DIRECT_TEMPLATES = {
  model: (s) => `${s ? `${s}的` : '这一次'}模型或产品更新，直接改变了开发者与用户手上的可选方案，现有工具链需要重新评估。`,
  chip: (s) => `${s ? `${s}的` : '这一次'}算力侧动作，直接关系到训练与推理的成本曲线和交付节奏。`,
  capital: (s) => `${s ? `${s}的` : '这笔'}资金或商业条款变化，反映了市场对 AI 资产的定价，也影响相关公司的扩张速度。`,
  policy: (s) => `${s ? `${s}面对的` : '这一次'}监管或司法动作，直接改变了相关产品的合规边界与市场准入条件。`,
  app: (s) => `${s ? `${s}的` : '这一次'}产品化动作，意味着 AI 能力开始接受真实用户与真实场景的检验。`,
  safety: (s) => `${s ? `${s}的` : '这一次'}安全或风险事件，直接影响用户信任与产品的可用边界。`,
  research: (s) => `${s ? `${s}的` : '这项'}研究结果，正在重画技术上限与可行性的边界。`,
  other: () => '这条来自行业一线的动态，反映了 AI 产业在技术、商业或生态层面的一次具体变化。',
};

const DIRECT_OVERRIDES = [
  { cat: 'model', re: /开源|open[- ]?source|open weights|开放权重/i, text: '新模型以开源或开放权重的方式释出，免费可自部署的选项又多了一个，闭源模型的能力与价格叙事都会受到挤压。' },
  { cat: 'model', re: /降价|免费|价格|定价|price|pricing/i, text: '价格或开放策略的调整，说明竞争重心正从「能力最强」转向「单位成本最低、最容易接入」。' },
  { cat: 'capital', re: /融资|raises|funding|估值|valuation/i, text: '新的资金注入，直接延长了这家公司的试错时间，也意味着投资方对它所处赛道给出了新的定价。' },
  { cat: 'capital', re: /收购|并购|acquire|acquisition|merger/i, text: '通过收购获取技术、团队或入口，是巨头补齐短板最快的方式，也往往意味着赛道开始进入整合期。' },
  { cat: 'policy', re: /诉讼|起诉|版权|判决|裁决|法院|lawsuit|copyright|court/i, text: '司法层面的这次动作，直接划定了训练数据与内容使用的边界，结果会成为同类纠纷的参照。' },
  { cat: 'policy', re: /监管|法案|新规|条例|合规|登记|备案|regulation|regulator/i, text: '规则制定者开始给这项技术划边界：能做什么、不能做什么、由谁负责，都会写进产品设计的默认选项。' },
  { cat: 'safety', re: /攻击者|网络攻击|攻击工具|黑客|入侵|hacker|cyberattack/i, text: '攻击者开始把 AI 当作趁手的工具，攻防成本正在向防守方倾斜，暴露在公网的旧系统是最先被突破的一环。' },
  { cat: 'safety', re: /被盗|窃取|盗取|泄露|泄漏|漏洞|攻击|stolen|leak|breach|vulnerab/i, text: '代码、数据或模型资产的失窃与泄露，把 AI 安全从「实验室议题」变成了现实的商业风险，也说明攻防能力并不对称。' },
  { cat: 'safety', re: /深度伪造|诈骗|虚假信息|deepfake|scam/i, text: '生成能力的滥用门槛在降低，平台与监管需要为「真假难辨」付出更高的识别与治理成本。' },
  { cat: 'app', re: /机器人|具身|robot|embodied/i, text: '机器人从演示走向交付，硬件成本、数据采集与可靠性成为必须跨过的三道关口。' },
  { cat: 'app', re: /自动驾驶|autonomous/i, text: '自动驾驶的每一次能力或法规推进，都在重新划分车企、供应商与平台之间的责任边界。' },
];

export function ruleAnalysis(item) {
  const book = PLAYBOOK[item.category] || PLAYBOOK.other;
  const text = `${item.title} ${item.summary || ''}`;
  const subject = (item.tags || [])[1] || '';

  let direct = (DIRECT_TEMPLATES[item.category] || DIRECT_TEMPLATES.other)(subject);
  const override = DIRECT_OVERRIDES.find((o) => o.cat === item.category && o.re.test(text));
  if (override) direct = override.text;

  const why = { direct, driver: book.driver, impact: book.impact };
  const used = new Set();
  for (const note of NOTES) {
    if (used.has(note.slot) || !note.re.test(text)) continue;
    why[note.slot] = `${note.text}${why[note.slot]}`;
    used.add(note.slot);
    if (used.size >= 2) break;
  }
  return {
    why,
    signal: book.signal,
    analysisBy: 'rules',
  };
}

/** 当日主题聚合：按类别把新闻聚成 2-4 个「原因解读」 */
const THEME_PLAYBOOK = {
  model: {
    title: '模型竞速：能力上限与成本下限同时被改写',
    claim: '模型层已经进入「每周都有新基线」的节奏，发布本身不再是新闻，价格、可用性与生态才是。',
    chain: [
      ['直接诱因', '头部与挑战者几乎同期更新能力或开放权重，谁都不愿在开发者心智里缺席一个版本。'],
      ['深层动因', '能力差距正在缩小，竞争焦点转向单位 token 的成本、上下文长度、工具调用与稳定性，这些指标决定了模型能否被真正接入生产。'],
      ['连锁反应', '同赛道对标与降价会很快出现，应用层公司的差异化窗口被压缩，价值向分发、数据与垂直场景迁移。'],
    ],
    watch: '后续的基准复现、真实定价、限流与开放地区，以及开发者在真实业务中的迁移情况。',
  },
  chip: {
    title: '算力账簿：芯片与数据中心决定行业节奏',
    claim: 'AI 产业的扩张速度，最终由电力、芯片和机架的交付速度决定，而不是由模型发布的频率决定。',
    chain: [
      ['直接诱因', '训练与推理需求持续增长，算力供给出现结构性紧张，芯片与数据中心的任何变动都会被放大。'],
      ['深层动因', '先进制程、HBM 与封装产能扩张周期长，供给弹性有限；同时云厂商与主权基金都在提前锁定长期算力。'],
      ['连锁反应', '算力成本沿产业链传导，先影响云服务与模型定价，再影响应用层的毛利与商业模式设计。'],
    ],
    watch: '云厂商资本开支指引、芯片交付周期、租赁价格，以及替代方案（自研 ASIC、国产算力）的实际落地。',
  },
  capital: {
    title: '资本在押注什么：从讲故事回到算收入',
    claim: '融资与并购的节奏表明，市场已经不再为单纯的参数规模买单，而是为可验证的收入与稀缺资源买单。',
    chain: [
      ['直接诱因', '部分公司完成新一轮融资、并购或交出财报，直接给出了市场对 AI 资产的最新定价。'],
      ['深层动因', '一级市场资金更集中，能证明收入、锁住算力或占据入口的标的才能获得溢价，其余项目面临估值回调。'],
      ['连锁反应', '头部与尾部差距拉大，行业整合加速；商业化压力会更快传导到订阅定价、广告与 API 收费上。'],
    ],
    watch: '收入结构与毛利率、算力成本占比、续费率，以及并购后的整合效果，而不是只看融资金额。',
  },
  policy: {
    title: '规则开始追上技术：合规成为竞争力',
    claim: '当 AI 产品触达数亿用户，版权、安全与竞争秩序问题就会从技术问题变成法律问题。',
    chain: [
      ['直接诱因', '诉讼、调查或新规出台，直接划定了训练数据、内容生成与市场准入的边界。'],
      ['深层动因', 'AI 能力扩散快于立法周期，现有框架难以覆盖新问题，监管与司法不得不通过个案与专项规则先行补位。'],
      ['连锁反应', '合规成本上升，产品需要增加数据来源披露、内容标识与安全评估；大厂更有能力承担，行业集中度可能提高。'],
    ],
    watch: '最终生效的条文与判决、执行时间表，以及厂商在数据授权和产品层面的具体调整。',
  },
  app: {
    title: '从演示到日常：AI 正在嵌入真实工作流',
    claim: '技术价值的验证标准只有一个：用户是否愿意在真实任务里反复使用它。',
    chain: [
      ['直接诱因', '厂商把模型能力封装成具体功能或硬件，开始接受真实用户与真实场景的检验。'],
      ['深层动因', '模型能力同质化后，竞争转向场景理解、数据闭环与分发渠道，谁离用户的工作流更近，谁就更有议价权。'],
      ['连锁反应', '跑通的场景会形成数据飞轮并重塑行业流程，跑不通的功能则会在几个季度内被悄悄下线。'],
    ],
    watch: '真实留存与使用频次、付费转化率，以及是否带来可量化的效率提升。',
  },
  safety: {
    title: '能力越强，边界越重要：安全成为部署前提',
    claim: '安全问题不再是实验室议题，而是决定产品能否上线、用户是否信任的前置条件。',
    chain: [
      ['直接诱因', '风险事件、漏洞披露或滥用案例被公开，直接触发了用户与监管的关注。'],
      ['深层动因', '能力增强与部署范围扩大，使滥用与失控的潜在代价同步上升，而安全研究的迭代往往慢于能力迭代。'],
      ['连锁反应', '安全评测、防护与保险会成为 AI 部署的标配，相关成本内化到产品价格中，也可能推动行业标准与监管落地。'],
    ],
    watch: '事件影响范围、厂商响应速度，以及是否形成强制性标准或监管动作。',
  },
  research: {
    title: '研究前沿：下一代范式的线索',
    claim: '今天论文里的方法，可能就是 18 个月后产品里的标配。',
    chain: [
      ['直接诱因', '新的研究结果、数据集或评测基准发布，刷新了某一能力维度的上限。'],
      ['深层动因', '前沿竞争需要下一级的能力突破，学术界与产业实验室都在争夺新范式的定义权与人才。'],
      ['连锁反应', '方法一旦被复现，会迅速进入开源社区与产品化管道，改变未来一段时间的路线选择。'],
    ],
    watch: '是否开源、复现难度与算力开销，以及从论文到产品的迁移周期。',
  },
  other: {
    title: '行业动态：正在变化的水位线',
    claim: '那些不轰动却持续出现的小变化，往往才是行业真正的走向。',
    chain: [
      ['直接诱因', '一则行业动态或人事、合作消息，反映了一个具体环节的变化。'],
      ['深层动因', 'AI 产业仍处高速演进期，技术、资本与政策交织，局部变化容易被放大为行业信号。'],
      ['连锁反应', '影响取决于后续是否出现跟随者与配套落地，值得放进更长的时间尺度里观察。'],
    ],
    watch: '是否有更多厂商跟进，以及对开发者与用户的直接影响。',
  },
};

export function buildThemes(items) {
  const groups = new Map();
  for (const item of items) {
    if (!groups.has(item.category)) groups.set(item.category, []);
    groups.get(item.category).push(item);
  }

  const ranked = [...groups.entries()]
    .map(([category, list]) => ({
      category,
      list: list.sort((a, b) => b.score - a.score),
      // 「行业动态」是兜底分类，权重降低，只有类别不够时才补位
      weight: list.length * 2 + list.reduce((sum, it) => sum + it.score, 0) / 6 - (category === 'other' ? 10 : 0),
    }))
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 4);

  return ranked.map(({ category, list }, index) => {
    const book = THEME_PLAYBOOK[category] || THEME_PLAYBOOK.other;
    return {
      id: `theme-${category}`,
      index: index + 1,
      category,
      categoryLabel: CATEGORIES[category].label,
      title: book.title,
      claim: book.claim,
      chain: book.chain.map(([label, text]) => ({ label, text })),
      watch: book.watch,
      evidence: list.slice(0, 4).map((it) => it.id),
      count: list.length,
    };
  });
}

export function buildOverview(date, items, themes, sources) {
  const counts = {};
  for (const it of items) counts[it.category] = (counts[it.category] || 0) + 1;
  const byCategory = CATEGORY_ORDER.filter((k) => counts[k]).map((k) => ({
    key: k,
    label: CATEGORIES[k].label,
    count: counts[k],
  }));
  const top = [...items].sort((a, b) => b.score - a.score).slice(0, 3);
  const focus = byCategory.filter((c) => c.key !== 'other').slice(0, 3).map((c) => c.label);
  if (focus.length < 2) focus.push(...byCategory.filter((c) => !focus.includes(c.label)).map((c) => c.label).slice(0, 2));
  const lead = items.length
    ? `本期共收录 ${items.length} 条信号，重心落在${focus.join('、')}。最值得先读的是「${top[0].title}」。`
    : '本期暂无新的 AI 动态，可回看历史归档。';

  return {
    date,
    lead,
    stats: {
      items: items.length,
      sources: new Set(items.map((i) => i.source)).size,
      themes: themes.length,
      sourceTotal: sources,
    },
    byCategory,
    mustRead: top.map((it) => it.id),
  };
}

export function buildBriefing(date, items, { sourceTotal = 0, editorial = null } = {}) {
  const sorted = [...items].sort((a, b) => b.score - a.score);
  const themes = buildThemes(sorted);
  const overview = buildOverview(date, sorted, themes, sourceTotal);
  const day = {
    date,
    generatedAt: new Date().toISOString(),
    overview,
    items: sorted,
    themes,
  };
  // AI 精评：大模型生成的当日短评；生成失败时不含该字段，前端自动隐藏对应区块
  if (editorial) day.editorial = editorial;
  return day;
}

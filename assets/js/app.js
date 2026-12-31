/* ==========================================================================
   AI 每日信号 · 前端逻辑
   纯原生 JS，无依赖。数据来自 assets/data/news-data.js（window.__AI_SIGNAL__），
   若不存在则回退到 fetch('assets/data/news.json')。
   ========================================================================== */
(() => {
  'use strict';

  /* ------------------------------ 小工具 ------------------------------ */
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const docEl = document.documentElement;
  docEl.classList.add('js');

  const ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (value = '') => String(value).replace(/[&<>"']/g, (ch) => ESC_MAP[ch]);
  const pad2 = (n) => String(n).padStart(2, '0');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const STORAGE_KEYS = { favs: 'aisignal.favs.v1', theme: 'aisignal.theme.v1' };
  const WEEKDAYS = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
  const CAT_ORDER = ['model', 'chip', 'capital', 'policy', 'app', 'safety', 'research', 'other'];
  const SECTION_IDS = ['editorial', 'news', 'reasons', 'archive', 'favorites', 'about'];

  const state = {
    data: null,
    days: [], // 日期，倒序
    date: null,
    cat: 'all', // 'all' | 分类 key | 'fav'
    q: '',
    favs: loadFavs(), // Map<id, snapshot>
    open: new Set(), // 已展开的卡片 id
  };

  /* ------------------------------ DOM 引用 ------------------------------ */
  const el = {
    nav: $('#nav'),
    hero: $('.hero'),
    heroEyebrow: $('#heroEyebrow'),
    heroBrief: $('#heroBrief'),
    heroLead: $('#heroLead'),
    overviewSub: $('#overviewSub'),
    stats: $('#stats'),
    mustRead: $('#mustRead'),
    editorial: $('#editorial'),
    editorialCard: $('#editorialCard'),
    editorialSub: $('#editorialSub'),
    editorialLinks: $$('[data-editorial-link]'),
    newsSub: $('#newsSub'),
    filters: $('#filters'),
    newsGrid: $('#newsGrid'),
    newsEmpty: $('#newsEmpty'),
    themes: $('#themes'),
    archiveList: $('#archiveList'),
    favList: $('#favList'),
    favEmpty: $('#favEmpty'),
    clearFavs: $('#clearFavs'),
    sourceList: $('#sourceList'),
    footerUpdated: $('#footerUpdated'),
    searchInput: $('#searchInput'),
    searchClear: $('#searchClear'),
    navSearchBtn: $('#navSearchBtn'),
    menu: $('#mobileMenu'),
    menuBtn: $('#menuBtn'),
    themeBtn: $('#themeBtn'),
    navFavCount: $('#navFavCount'),
    menuFavCount: $('#menuFavCount'),
    toTop: $('#toTop'),
    toast: $('#toast'),
  };

  /* ------------------------------ 日期与文本 ------------------------------ */
  function parseDate(dateStr) {
    const [y, m, d] = String(dateStr).split('-').map(Number);
    return new Date(y, (m || 1) - 1, d || 1);
  }

  function fmtCn(dateStr) {
    const d = parseDate(dateStr);
    return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
  }

  function weekdayOf(dateStr) {
    return WEEKDAYS[parseDate(dateStr).getDay()];
  }

  function todayKey() {
    const now = new Date();
    return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
  }

  function timeAgo(iso) {
    if (!iso) return '';
    const t = new Date(iso).getTime();
    if (Number.isNaN(t)) return '';
    const diffMin = Math.round((Date.now() - t) / 60000);
    if (diffMin < 1) return '刚刚';
    if (diffMin < 60) return `${diffMin} 分钟前`;
    const hours = Math.round(diffMin / 60);
    if (hours < 24) return `${hours} 小时前`;
    const days = Math.round(hours / 24);
    if (days <= 7) return `${days} 天前`;
    const d = new Date(t);
    return `${d.getMonth() + 1}月${d.getDate()}日`;
  }

  function fmtDateTime(iso) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  }

  function safeUrl(url) {
    return /^https?:\/\//i.test(url || '') ? url : '#';
  }

  function currentDay() {
    return state.data && state.data.days ? state.data.days[state.date] : null;
  }

  function findItem(id) {
    if (!state.data) return null;
    for (const date of state.days) {
      const day = state.data.days[date];
      const hit = (day.items || []).find((it) => it.id === id);
      if (hit) return { item: hit, date };
    }
    return null;
  }

  /* ------------------------------ 收藏存储 ------------------------------ */
  function loadFavs() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.favs);
      const arr = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(arr)) return new Map();
      return new Map(arr.filter((x) => x && x.id && x.title).map((x) => [x.id, x]));
    } catch {
      return new Map();
    }
  }

  function saveFavs() {
    try {
      localStorage.setItem(STORAGE_KEYS.favs, JSON.stringify([...state.favs.values()]));
    } catch {
      /* 隐私模式下写入可能失败，忽略即可 */
    }
  }

  /* ------------------------------ 轻提示 ------------------------------ */
  let toastTimer = 0;
  function toast(message) {
    if (!el.toast) return;
    window.clearTimeout(toastTimer);
    el.toast.textContent = message;
    el.toast.hidden = false;
    requestAnimationFrame(() => el.toast.classList.add('is-visible'));
    toastTimer = window.setTimeout(() => {
      el.toast.classList.remove('is-visible');
      window.setTimeout(() => {
        el.toast.hidden = true;
      }, 280);
    }, 2000);
  }

  /* ------------------------------ 滚动出现动画 ------------------------------ */
  const revealObserver =
    'IntersectionObserver' in window
      ? new IntersectionObserver(
          (entries) => {
            entries.forEach((entry) => {
              if (entry.isIntersecting) {
                entry.target.classList.add('in');
                revealObserver.unobserve(entry.target);
              }
            });
          },
          { rootMargin: '0px 0px -8% 0px', threshold: 0.08 }
        )
      : null;

  function observeReveals(scope = document) {
    const nodes = $$('.reveal:not(.in)', scope);
    if (!revealObserver) {
      nodes.forEach((n) => n.classList.add('in'));
      return;
    }
    nodes.forEach((n) => revealObserver.observe(n));
  }

  function revealNow(scope) {
    if (!scope) return;
    $$('.reveal', scope).forEach((n) => n.classList.add('in'));
  }

  /* ==========================================================================
     渲染
     ========================================================================== */

  function renderAll({ first = false } = {}) {
    const day = currentDay();
    if (!day) return;
    renderHero(day);
    renderOverview(day, first);
    renderEditorial(day);
    renderFilters(day);
    renderNews(day);
    renderThemes(day, first);
    renderArchive();
    renderJsonLd(day);
  }

  function renderHero(day) {
    const index = state.days.indexOf(state.date);
    const issue = state.days.length - index;
    const isLatest = index === 0;
    const isToday = state.date === todayKey();
    const parts = [fmtCn(state.date), weekdayOf(state.date)];
    if (issue > 0) parts.push(`第 ${issue} 期`);
    if (!isLatest) parts.push('往期');
    if (el.heroEyebrow) el.heroEyebrow.textContent = parts.join(' · ');

    if (day.overview && day.overview.lead && el.heroLead && el.heroBrief) {
      el.heroLead.textContent = day.overview.lead;
      el.heroBrief.hidden = false;
    }
    // 文档标题跟随当前期
    const prefix = isLatest && isToday ? '今日' : fmtCn(state.date);
    document.title = `${prefix} AI 要闻 · AI 每日信号`;
  }

  // AI 精评：由大模型生成的当日短评。缺失时整块隐藏，导航入口一并收起。
  function renderEditorial(day) {
    const ed = day && day.editorial;
    const valid = !!(ed && ed.by === 'llm' && ed.headline && ed.text);
    if (el.editorial) el.editorial.hidden = !valid;
    el.editorialLinks.forEach((a) => {
      a.hidden = !valid;
    });
    if (!el.editorialCard) return;
    if (!valid) {
      el.editorialCard.innerHTML = '';
      return;
    }

    const points = (Array.isArray(ed.points) ? ed.points : []).filter(Boolean).slice(0, 3);
    const total = (day.items || []).length;
    const updated = ed.generatedAt ? fmtDateTime(ed.generatedAt) : '';

    el.editorialCard.innerHTML = `
      <header class="ed__head">
        <p class="ed__eyebrow"><svg aria-hidden="true"><use href="#i-spark"/></svg>今日主线</p>
        <h3 class="ed__headline">${esc(ed.headline)}</h3>
      </header>
      <div class="ed__body">
        <p class="ed__text">${esc(ed.text)}</p>
        ${
          points.length
            ? `<ol class="ed__points">${points
                .map(
                  (pt, i) =>
                    `<li><span class="ed__num" aria-hidden="true">${pad2(i + 1)}</span><span>${esc(pt)}</span></li>`
                )
                .join('')}</ol>`
            : ''
        }
      </div>
      <footer class="ed__foot">
        <span>由大模型基于当天 ${total} 条要闻生成</span>
        ${updated ? `<span>生成于 ${esc(updated)}</span>` : ''}
        <span>仅代表自动生成的参考观点</span>
      </footer>`;

    if (el.editorialSub) {
      el.editorialSub.textContent = `${fmtCn(day.date)} · 模型读完全部 ${total} 条要闻后写下的判断。`;
    }
  }

  function renderOverview(day, first) {
    const overview = day.overview || {};
    const stats = overview.stats || {};
    const categories = overview.byCategory || [];

    if (el.overviewSub) {
      el.overviewSub.textContent =
        state.date === todayKey()
          ? '今天最值得知道的几个数字，和三条必读。'
          : `${fmtCn(state.date)} 最值得知道的几个数字，和三条必读。`;
    }

    if (el.stats) {
      const dist = categories.map((c) => `${esc(c.label)} ${c.count}`).join(' · ');
      el.stats.innerHTML = `
        <div class="stat">
          <p class="stat__num">${stats.items ?? day.items.length}<sup>条</sup></p>
          <p class="stat__label">本期收录的信号</p>
        </div>
        <div class="stat">
          <p class="stat__num">${stats.themes ?? (day.themes || []).length}<sup>个</sup></p>
          <p class="stat__label">核心主题</p>
        </div>
        <div class="stat">
          <p class="stat__num">${stats.sourceTotal ?? stats.sources ?? 0}<sup>家</sup></p>
          <p class="stat__label">持续监测的信源</p>
        </div>
        ${dist ? `<p class="stats__dist">主题分布：${dist}</p>` : ''}
      `;
    }

    if (el.mustRead) {
      const byId = new Map(day.items.map((it) => [it.id, it]));
      let picks = (overview.mustRead || []).map((id) => byId.get(id)).filter(Boolean);
      if (picks.length === 0) picks = day.items.slice(0, 3);
      picks = picks.slice(0, 3);

      el.mustRead.innerHTML = picks
        .map(
          (it, i) => `
          <a class="pick reveal" href="#news-${esc(it.id)}" data-jump="${esc(it.id)}" style="--d:${i * 90}ms">
            <span class="pick__num">${String(i + 1).padStart(2, '0')}</span>
            <span class="pick__cat">${esc(it.categoryLabel || '')} · ${esc(it.source || '')}</span>
            <h3 class="pick__title">${esc(it.title)}</h3>
            <p class="pick__why">${esc((it.why && it.why.direct) || '')}</p>
            <span class="pick__more">展开原因分析<svg aria-hidden="true"><use href="#i-chevron"/></svg></span>
          </a>`
        )
        .join('');

      if (first) observeReveals(el.mustRead);
      else revealNow(el.mustRead);
    }
  }

  function renderFilters(day) {
    if (!el.filters) return;
    const items = day.items || [];
    const counts = {};
    for (const it of items) counts[it.category] = (counts[it.category] || 0) + 1;

    const cats = CAT_ORDER.filter((key) => counts[key] > 0).map((key) => ({
      key,
      label: (items.find((it) => it.category === key) || {}).categoryLabel || key,
      count: counts[key],
    }));

    // 若当前选中的分类在这期不存在，则回到全部
    if (state.cat !== 'all' && state.cat !== 'fav' && !counts[state.cat]) state.cat = 'all';

    const favCount = items.filter((it) => state.favs.has(it.id)).length;
    const chips = [
      `<button class="chip" type="button" role="button" data-cat="all" aria-pressed="${state.cat === 'all'}">全部 <span class="chip__n">${items.length}</span></button>`,
      ...cats.map(
        (c) =>
          `<button class="chip" type="button" role="button" data-cat="${esc(c.key)}" aria-pressed="${state.cat === c.key}">${esc(c.label)} <span class="chip__n">${c.count}</span></button>`
      ),
      state.favs.size > 0
        ? `<button class="chip" type="button" role="button" data-cat="fav" aria-pressed="${state.cat === 'fav'}">我的收藏 <span class="chip__n">${favCount}</span></button>`
        : '',
    ].filter(Boolean);

    el.filters.innerHTML = chips.join('');
  }

  function setCat(cat) {
    state.cat = cat;
    $$('.chip', el.filters).forEach((chip) => {
      chip.setAttribute('aria-pressed', String(chip.dataset.cat === cat));
    });
    renderNews(currentDay());
  }

  function textMatches(it, terms) {
    const hay = [
      it.title,
      it.summary,
      it.source,
      it.categoryLabel,
      (it.tags || []).join(' '),
      it.why && it.why.direct,
      it.why && it.why.driver,
      it.why && it.why.impact,
      it.signal,
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return terms.every((term) => hay.includes(term));
  }

  function visibleItems(day) {
    const terms = state.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return (day.items || []).filter((it) => {
      if (state.cat === 'fav') {
        if (!state.favs.has(it.id)) return false;
      } else if (state.cat !== 'all' && it.category !== state.cat) {
        return false;
      }
      return terms.length === 0 || textMatches(it, terms);
    });
  }

  function cardHTML(it, { feature = false } = {}) {
    const isOpen = state.open.has(it.id);
    const isFav = state.favs.has(it.id);
    const why = it.why || {};
    // 卡片上的原因分析始终来自内置规则引擎，标注固定为「规则解读」；
    // 大模型只负责当天的「AI 精评」区块，两者不混用。
    const aiTag = '<span class="ai-tag" title="由内置规则引擎自动生成的原因分析">规则解读</span>';
    const heat = it.heat > 0 ? `<span class="card__heat" title="社区热度">热度 ${Number(it.heat)}</span>` : '';
    const alsoOn =
      Array.isArray(it.alsoOn) && it.alsoOn.length > 0
        ? ` title="同时被 ${esc(it.alsoOn.join('、'))} 报道"`
        : '';
    const summary = it.summary ? `<p class="card__summary">${esc(it.summary)}</p>` : '';
    const detailRows = [
      ['深层动因', why.driver],
      ['可能影响', why.impact],
      it.signal ? ['观察指标', it.signal] : null,
    ].filter((row) => row && row[1]);

    return `
      <article class="card${feature ? ' card--feature' : ''}" id="news-${esc(it.id)}" data-id="${esc(it.id)}">
        <div class="card__top">
          <span class="tag">${esc(it.categoryLabel || '')}</span>
          <div class="card__top-right">
            <span class="card__source"${alsoOn}>${esc(it.source || '')}</span>
            <button class="fav" type="button" data-fav="${esc(it.id)}" aria-pressed="${isFav}" aria-label="${isFav ? '取消收藏' : '收藏'}：${esc(it.title)}" title="${isFav ? '取消收藏' : '收藏'}"}>
              <svg class="fav__off" aria-hidden="true"><use href="#i-bookmark"/></svg>
              <svg class="fav__on" aria-hidden="true"><use href="#i-bookmark-fill"/></svg>
            </button>
          </div>
        </div>

        <h3 class="card__title">
          <a href="${esc(safeUrl(it.url))}" target="_blank" rel="noopener noreferrer">${esc(it.title)}</a>
        </h3>
        ${summary}

        <div class="card__lead">
          <span class="card__lead-label"><svg aria-hidden="true"><use href="#i-spark"/></svg>直接原因</span>
          <p>${esc(why.direct || '')}</p>
        </div>

        <div class="card__detail" id="detail-${esc(it.id)}"${isOpen ? '' : ' hidden'}>
          <dl class="why">
            ${detailRows
              .map(
                ([label, text]) =>
                  `<div class="why__row"><dt>${esc(label)}</dt><dd>${esc(text)}</dd></div>`
              )
              .join('')}
          </dl>
        </div>

        <button class="card__toggle" type="button" data-toggle="${esc(it.id)}" aria-expanded="${isOpen}" aria-controls="detail-${esc(it.id)}">
          <span>${isOpen ? '收起原因分析' : '展开完整原因分析'}</span>
          <svg aria-hidden="true"><use href="#i-chevron"/></svg>
        </button>

        <footer class="card__foot">
          <div class="card__foot-left">
            <span class="card__time" title="${esc(fmtDateTime(it.publishedAt))}">${esc(timeAgo(it.publishedAt))}</span>
            ${heat}
            ${aiTag}
          </div>
          <a class="card__link" href="${esc(safeUrl(it.url))}" target="_blank" rel="noopener noreferrer">
            阅读原文<svg aria-hidden="true"><use href="#i-arrow"/></svg>
          </a>
        </footer>
      </article>`;
  }

  function renderNews(day) {
    if (!el.newsGrid || !day) return;
    const all = day.items || [];
    const items = visibleItems(day);
    const isFeature = state.cat === 'all' && state.q.trim() === '' && items.length > 1;

    el.newsGrid.innerHTML = items
      .map((it, i) => cardHTML(it, { feature: isFeature && i === 0 }))
      .join('');

    // 轻微的整体切换动效（不依赖每个卡片的滚动出现）
    el.newsGrid.classList.remove('swap');
    void el.newsGrid.offsetWidth;
    if (items.length) el.newsGrid.classList.add('swap');

    if (el.newsSub) {
      el.newsSub.textContent = `本期共 ${all.length} 条要闻，每条都附「为什么发生」的原因分析。`;
    }

    if (el.newsEmpty) {
      const empty = items.length === 0;
      el.newsEmpty.hidden = !empty;
      if (empty) {
        if (state.q.trim()) el.newsEmpty.textContent = `没有找到与「${state.q.trim()}」匹配的条目。换一个关键词或主题试试。`;
        else if (state.cat === 'fav') el.newsEmpty.textContent = '本期还没有收藏的条目。点任意卡片右上角的书签图标即可收藏。';
        else el.newsEmpty.textContent = '这个主题下暂时没有条目。';
      }
    }
  }

  function themeHTML(theme, index) {
    const day = currentDay();
    const byId = new Map((day.items || []).map((it) => [it.id, it]));
    let related = (theme.evidence || []).map((id) => byId.get(id)).filter(Boolean);
    if (related.length === 0) {
      related = (day.items || []).filter((it) => it.category === theme.category).slice(0, 3);
    }
    related = related.slice(0, 3);

    const links = related
      .map(
        (it) =>
          `<button class="pill" type="button" data-jump="${esc(it.id)}" title="${esc(it.title)}"><span>${esc(it.title)}</span></button>`
      )
      .join('');

    const chain = (theme.chain || [])
      .map(
        (c) =>
          `<li class="chain__item"><span class="chain__label">${esc(c.label || '')}</span><p class="chain__text">${esc(c.text || '')}</p></li>`
      )
      .join('');

    return `
      <article class="theme reveal" style="--d:${index * 90}ms">
        <div class="theme__head">
          <span class="theme__num">${String(theme.index || index + 1).padStart(2, '0')}</span>
          <span class="theme__cat">${esc(theme.categoryLabel || '')}</span>
          <span class="theme__count">${theme.count ? `${theme.count} 条相关` : ''}</span>
        </div>
        <h3 class="theme__title">${esc(theme.title || '')}</h3>
        <p class="theme__claim">${esc(theme.claim || '')}</p>
        <ol class="chain">${chain}</ol>
        ${theme.watch ? `<p class="theme__watch"><strong>观察指标</strong>${esc(theme.watch)}</p>` : ''}
        ${
          links
            ? `<div class="theme__links"><span class="theme__links-label">相关新闻</span>${links}</div>`
            : ''
        }
      </article>`;
  }

  function renderThemes(day, first) {
    if (!el.themes) return;
    const themes = day.themes || [];
    el.themes.innerHTML = themes.map((t, i) => themeHTML(t, i)).join('');
    if (first) observeReveals(el.themes);
    else revealNow(el.themes);
  }

  function renderArchive() {
    if (!el.archiveList) return;
    el.archiveList.innerHTML = state.days
      .map((date) => {
        const day = state.data.days[date];
        const d = parseDate(date);
        const isCurrent = date === state.date;
        const cats = (day.overview.byCategory || [])
          .filter((c) => c.key !== 'other')
          .slice(0, 3)
          .map((c) => c.label)
          .join(' / ');
        return `
          <li>
            <a class="archive__row${isCurrent ? ' is-current' : ''}" href="?d=${esc(date)}" data-date="${esc(date)}"${isCurrent ? ' aria-current="true"' : ''}>
              <span class="archive__date">
                <span class="archive__day">${pad2(d.getDate())}</span>
                <span class="archive__month">${d.getFullYear()}.${pad2(d.getMonth() + 1)}</span>
              </span>
              <span class="archive__main">
                <span class="archive__title">${fmtCn(date)} · ${weekdayOf(date)}${isCurrent ? '<span class="archive__badge">当前</span>' : ''}</span>
                <span class="archive__lead">${esc((day.overview && day.overview.lead) || '')}</span>
              </span>
              <span class="archive__meta">${day.items.length} 条${cats ? ` · ${esc(cats)}` : ''}</span>
              <svg class="archive__arrow" aria-hidden="true"><use href="#i-chevron"/></svg>
            </a>
          </li>`;
      })
      .join('');
  }

  function renderJsonLd(day) {
    try {
      let script = document.getElementById('ld-news');
      if (!script) {
        script = document.createElement('script');
        script.type = 'application/ld+json';
        script.id = 'ld-news';
        document.head.appendChild(script);
      }
      const payload = {
        '@context': 'https://schema.org',
        '@type': 'ItemList',
        name: `${fmtCn(day.date)} AI 每日信号`,
        itemListElement: (day.items || []).slice(0, 10).map((it, i) => ({
          '@type': 'ListItem',
          position: i + 1,
          name: it.title.slice(0, 100),
          url: it.url,
        })),
      };
      script.textContent = JSON.stringify(payload);
    } catch {
      /* 结构化数据失败不影响页面 */
    }
  }

  /* ------------------------------ 收藏 ------------------------------ */
  function updateFavBadges() {
    const count = state.favs.size;
    [el.navFavCount, el.menuFavCount].forEach((badge) => {
      if (!badge) return;
      badge.textContent = count > 99 ? '99+' : String(count);
      badge.hidden = count === 0;
    });
  }

  function renderFavorites() {
    if (!el.favList) return;
    const list = [...state.favs.values()].sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));

    if (list.length === 0) {
      el.favList.innerHTML = '';
      if (el.favEmpty) el.favEmpty.hidden = false;
      if (el.clearFavs) el.clearFavs.hidden = true;
      return;
    }

    if (el.favEmpty) el.favEmpty.hidden = true;
    if (el.clearFavs) el.clearFavs.hidden = false;

    el.favList.innerHTML = list
      .map(
        (f) => `
        <article class="favcard">
          <div class="favcard__main">
            <p class="favcard__meta">
              ${f.categoryLabel ? `<span class="tag">${esc(f.categoryLabel)}</span>` : ''}
              <span>${esc(f.source || '')}</span>
              <span aria-hidden="true">·</span>
              <span>${esc(f.date ? fmtCn(f.date) : '')}</span>
            </p>
            <h3 class="favcard__title"><a href="${esc(safeUrl(f.url))}" target="_blank" rel="noopener noreferrer">${esc(f.title)}</a></h3>
          </div>
          <div class="favcard__actions">
            <button class="text-btn" type="button" data-fav="${esc(f.id)}" aria-label="取消收藏：${esc(f.title)}">移除</button>
          </div>
        </article>`
      )
      .join('');
  }

  function syncFavButtons(id) {
    const isFav = state.favs.has(id);
    $$(`[data-fav="${CSS.escape(id)}"]`).forEach((btn) => {
      if (!btn.classList.contains('fav')) return;
      btn.setAttribute('aria-pressed', String(isFav));
      btn.setAttribute('aria-label', `${isFav ? '取消收藏' : '收藏'}：${btn.closest('.card')?.querySelector('.card__title')?.textContent.trim() || ''}`);
      btn.title = isFav ? '取消收藏' : '收藏';
    });
  }

  function toggleFav(id) {
    if (state.favs.has(id)) {
      state.favs.delete(id);
      toast('已取消收藏');
    } else {
      const found = findItem(id);
      if (!found) return;
      const it = found.item;
      state.favs.set(id, {
        id: it.id,
        title: it.title,
        url: it.url,
        source: it.source,
        categoryLabel: it.categoryLabel,
        date: found.date,
        savedAt: Date.now(),
      });
      toast('已收藏，可在「我的收藏」里找到');
    }
    saveFavs();
    updateFavBadges();
    renderFavorites();
    syncFavButtons(id);

    // 收藏数量会影响「我的收藏」筛选 chip；若正在看收藏视图且已清空，则回到全部
    if (state.cat === 'fav' && state.favs.size === 0) state.cat = 'all';
    renderFilters(currentDay());
    if (state.cat === 'fav') renderNews(currentDay());
  }

  /* ------------------------------ 展开原因分析 ------------------------------ */
  function setCardOpen(id, open) {
    const detail = document.getElementById(`detail-${id}`);
    const btn = document.querySelector(`[data-toggle="${CSS.escape(id)}"]`);
    if (!detail || !btn) return;
    detail.hidden = !open;
    btn.setAttribute('aria-expanded', String(open));
    const label = btn.querySelector('span');
    if (label) label.textContent = open ? '收起原因分析' : '展开完整原因分析';
    if (open) state.open.add(id);
    else state.open.delete(id);
  }

  function jumpToNews(id) {
    const found = findItem(id);
    if (!found) return;

    let needsRender = false;
    if (found.date !== state.date) {
      // 收藏可能来自往期：切到那一期
      state.date = found.date;
      state.cat = 'all';
      state.q = '';
      if (el.searchInput) el.searchInput.value = '';
      updateUrl(found.date, true);
      needsRender = true;
    }
    if (state.cat !== 'all') {
      state.cat = 'all';
      needsRender = true;
    }
    if (state.q.trim() !== '') {
      state.q = '';
      if (el.searchInput) el.searchInput.value = '';
      needsRender = true;
    }

    if (needsRender) {
      renderAll();
      syncSearchClear();
      window.setTimeout(() => focusCard(id), 30);
    } else {
      focusCard(id);
    }
  }

  function focusCard(id) {
    const card = document.getElementById(`news-${id}`);
    if (!card) return;
    setCardOpen(id, true);
    card.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'center' });
    card.classList.add('is-flash');
    window.setTimeout(() => card.classList.remove('is-flash'), 1800);
  }

  /* ------------------------------ 日期切换 ------------------------------ */
  function pickDateFromUrl() {
    try {
      const d = new URLSearchParams(window.location.search).get('d');
      return d && state.data.days[d] ? d : null;
    } catch {
      return null;
    }
  }

  function updateUrl(date, push) {
    try {
      const url = new URL(window.location.href);
      if (date === state.days[0]) url.searchParams.delete('d');
      else url.searchParams.set('d', date);
      url.hash = '';
      const method = push ? 'pushState' : 'replaceState';
      window.history[method]({ date }, '', url.toString());
    } catch {
      /* file:// 等环境下忽略 */
    }
  }

  function setDate(date, { push = true, scroll = true } = {}) {
    if (!state.data.days[date] || date === state.date) return;
    state.date = date;
    state.cat = 'all';
    state.q = '';
    state.open.clear();
    if (el.searchInput) el.searchInput.value = '';
    syncSearchClear();
    updateUrl(date, push);
    renderAll();
    if (scroll) {
      window.scrollTo({ top: 0, behavior: reducedMotion ? 'auto' : 'smooth' });
    }
    toast(`${fmtCn(date)} · ${weekdayOf(date)} 的日报`);
  }

  /* ------------------------------ 搜索框 ------------------------------ */
  function syncSearchClear() {
    if (!el.searchClear || !el.searchInput) return;
    el.searchClear.hidden = el.searchInput.value.trim() === '';
  }

  let searchTimer = 0;
  function onSearchInput() {
    syncSearchClear();
    window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(() => {
      state.q = el.searchInput.value.trim();
      renderNews(currentDay());
    }, 140);
  }

  /* ------------------------------ 主题 ------------------------------ */
  function currentTheme() {
    return docEl.dataset.theme || (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  }

  function updateThemeBtn() {
    if (!el.themeBtn) return;
    const next = currentTheme() === 'dark' ? '浅色' : '深色';
    el.themeBtn.setAttribute('aria-label', `切换到${next}模式`);
    el.themeBtn.title = `切换到${next}模式`;
  }

  function applyTheme(theme) {
    docEl.dataset.theme = theme;
    try {
      localStorage.setItem(STORAGE_KEYS.theme, theme);
    } catch {
      /* ignore */
    }
    updateThemeBtn();
  }

  function initTheme() {
    let saved = null;
    try {
      saved = localStorage.getItem(STORAGE_KEYS.theme);
    } catch {
      saved = null;
    }
    if (saved === 'light' || saved === 'dark') docEl.dataset.theme = saved;
    updateThemeBtn();

    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onSystemChange = () => {
      if (!docEl.dataset.theme) updateThemeBtn();
    };
    if (typeof mq.addEventListener === 'function') mq.addEventListener('change', onSystemChange);
  }

  /* ------------------------------ 移动端菜单 ------------------------------ */
  function isMenuOpen() {
    return el.menu.classList.contains('is-open');
  }

  function openMenu() {
    el.menu.hidden = false;
    document.body.classList.add('menu-open');
    el.menuBtn.setAttribute('aria-expanded', 'true');
    el.menuBtn.setAttribute('aria-label', '关闭菜单');
    const use = el.menuBtn.querySelector('use');
    if (use) use.setAttribute('href', '#i-close');
    el.nav.classList.remove('nav--dark');
    requestAnimationFrame(() => el.menu.classList.add('is-open'));
  }

  function closeMenu({ restoreFocus = false } = {}) {
    if (!el.menu || el.menu.hidden) return;
    el.menu.classList.remove('is-open');
    document.body.classList.remove('menu-open');
    el.menuBtn.setAttribute('aria-expanded', 'false');
    el.menuBtn.setAttribute('aria-label', '打开菜单');
    const use = el.menuBtn.querySelector('use');
    if (use) use.setAttribute('href', '#i-menu');
    window.setTimeout(() => {
      if (!isMenuOpen()) el.menu.hidden = true;
    }, 360);
    if (restoreFocus) el.menuBtn.focus();
    updateNavTone();
  }

  /* ------------------------------ 滚动相关 ------------------------------ */
  function updateNavTone() {
    if (!el.nav || !el.hero) return;
    if (isMenuOpen()) return;
    const threshold = el.hero.offsetHeight - 80;
    el.nav.classList.toggle('nav--dark', window.scrollY < threshold);
  }

  function updateActiveNav() {
    const offset = window.scrollY + 140;
    let current = '';
    for (const id of SECTION_IDS) {
      const section = document.getElementById(id);
      if (section && !section.hidden && section.offsetTop <= offset) current = id;
    }
    $$('.nav__links a').forEach((a) => {
      a.classList.toggle('is-active', a.getAttribute('href') === `#${current}`);
    });
  }

  function updateToTop() {
    if (!el.toTop) return;
    el.toTop.hidden = false;
    el.toTop.classList.toggle('is-visible', window.scrollY > window.innerHeight * 0.9);
  }

  let scrollTicking = false;
  function onScroll() {
    if (scrollTicking) return;
    scrollTicking = true;
    requestAnimationFrame(() => {
      scrollTicking = false;
      updateNavTone();
      updateActiveNav();
      updateToTop();
    });
  }

  /* ------------------------------ 数据加载与启动 ------------------------------ */
  async function loadData() {
    if (window.__AI_SIGNAL__ && window.__AI_SIGNAL__.days) return window.__AI_SIGNAL__;
    try {
      const res = await fetch('assets/data/news.json', { cache: 'no-store' });
      if (res.ok) return await res.json();
    } catch {
      /* 忽略，走空状态 */
    }
    return null;
  }

  function renderFatal(message) {
    if (el.newsGrid) {
      el.newsGrid.innerHTML = '';
      el.newsEmpty.hidden = false;
      el.newsEmpty.textContent = message;
    }
    if (el.stats) el.stats.innerHTML = '';
    if (el.mustRead) el.mustRead.innerHTML = '';
  }

  function renderSources() {
    if (!el.sourceList || !state.data.meta) return;
    const sources = state.data.meta.sources || [];
    el.sourceList.innerHTML = sources
      .map(
        (s) =>
          `<li><a href="${esc(safeUrl(s.url))}" target="_blank" rel="noopener noreferrer">${esc(s.name)}<svg aria-hidden="true"><use href="#i-arrow"/></svg></a></li>`
      )
      .join('');
    if (el.footerUpdated) {
      el.footerUpdated.textContent = `数据更新于 ${fmtDateTime(state.data.meta.generatedAt)}`;
    }
  }

  function bindStaticEvents() {
    // 主题切换
    if (el.themeBtn) {
      el.themeBtn.addEventListener('click', () => {
        applyTheme(currentTheme() === 'dark' ? 'light' : 'dark');
      });
    }

    // 移动端菜单
    if (el.menuBtn && el.menu) {
      el.menuBtn.addEventListener('click', () => {
        if (isMenuOpen()) closeMenu();
        else openMenu();
      });
      $$('a[data-close]', el.menu).forEach((a) => {
        a.addEventListener('click', () => closeMenu());
      });
    }

    // 搜索
    if (el.searchInput) {
      el.searchInput.addEventListener('input', onSearchInput);
      el.searchInput.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && el.searchInput.value) {
          el.searchInput.value = '';
          state.q = '';
          syncSearchClear();
          renderNews(currentDay());
        }
      });
    }
    if (el.searchClear) {
      el.searchClear.addEventListener('click', () => {
        el.searchInput.value = '';
        state.q = '';
        syncSearchClear();
        renderNews(currentDay());
        el.searchInput.focus();
      });
    }
    if (el.navSearchBtn) {
      el.navSearchBtn.addEventListener('click', () => {
        document.getElementById('news').scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth' });
        window.setTimeout(() => el.searchInput && el.searchInput.focus({ preventScroll: true }), reducedMotion ? 0 : 450);
      });
    }

    // 清空收藏
    if (el.clearFavs) {
      el.clearFavs.addEventListener('click', () => {
        if (state.favs.size === 0) return;
        const count = state.favs.size;
        state.favs.clear();
        saveFavs();
        updateFavBadges();
        renderFavorites();
        $$('.fav[aria-pressed="true"]').forEach((btn) => {
          btn.setAttribute('aria-pressed', 'false');
          btn.title = '收藏';
        });
        renderFilters(currentDay());
        if (state.cat === 'fav') setCat('all');
        toast(`已清空 ${count} 条收藏`);
      });
    }

    // 返回顶部
    if (el.toTop) {
      el.toTop.addEventListener('click', () => {
        window.scrollTo({ top: 0, behavior: reducedMotion ? 'auto' : 'smooth' });
      });
    }

    // 事件委托：收藏 / 展开 / 跳转 / 筛选 / 归档
    document.addEventListener('click', (e) => {
      const target = e.target instanceof Element ? e.target : null;
      if (!target) return;

      const favBtn = target.closest('[data-fav]');
      if (favBtn) {
        toggleFav(favBtn.getAttribute('data-fav'));
        return;
      }

      const toggleBtn = target.closest('[data-toggle]');
      if (toggleBtn) {
        const id = toggleBtn.getAttribute('data-toggle');
        setCardOpen(id, toggleBtn.getAttribute('aria-expanded') !== 'true');
        return;
      }

      const jump = target.closest('[data-jump]');
      if (jump) {
        e.preventDefault();
        jumpToNews(jump.getAttribute('data-jump'));
        return;
      }

      const chip = target.closest('#filters .chip');
      if (chip) {
        setCat(chip.getAttribute('data-cat'));
        return;
      }

      const archiveRow = target.closest('[data-date]');
      if (archiveRow) {
        e.preventDefault();
        setDate(archiveRow.getAttribute('data-date'));
        return;
      }

      // 普通锚点（如移动菜单里的链接）点击后收起菜单
      const link = target.closest('a[href^="#"]');
      if (link && isMenuOpen()) closeMenu();
    });

    // 键盘：Esc 关闭菜单
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && isMenuOpen()) closeMenu({ restoreFocus: true });
    });

    // 浏览器前进/后退
    window.addEventListener('popstate', () => {
      if (!state.data) return;
      const date = pickDateFromUrl() || state.days[0];
      if (date === state.date) return;
      state.date = date;
      state.cat = 'all';
      state.q = '';
      state.open.clear();
      if (el.searchInput) el.searchInput.value = '';
      syncSearchClear();
      renderAll();
    });

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener(
      'resize',
      () => {
        if (!isMenuOpen()) updateNavTone();
        if (window.innerWidth > 900 && isMenuOpen()) closeMenu();
      },
      { passive: true }
    );
  }

  async function boot() {
    initTheme();
    bindStaticEvents();

    const data = await loadData();
    if (!data || !data.days || Object.keys(data.days).length === 0) {
      renderFatal('还没有日报数据。先在项目目录运行 `node scripts/fetch-news.mjs`，再刷新本页。');
      return;
    }

    state.data = data;
    state.days = Object.keys(data.days)
      .filter((date) => data.days[date] && Array.isArray(data.days[date].items) && data.days[date].items.length > 0)
      .sort()
      .reverse();
    if (state.days.length === 0) {
      renderFatal('还没有日报数据。先运行 `node scripts/fetch-news.mjs` 生成数据。');
      return;
    }

    state.date = pickDateFromUrl() || state.days[0];

    renderSources();
    renderFavorites();
    updateFavBadges();
    renderAll({ first: true });
    syncSearchClear();

    observeReveals();
    updateNavTone();
    updateToTop();
    updateActiveNav();
  }

  boot().catch((err) => {
    console.error('[AI 每日信号] 初始化失败', err);
    renderFatal('页面初始化失败，请刷新重试。');
  });
})();

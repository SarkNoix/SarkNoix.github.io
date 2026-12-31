// 把 docs/ 下的 Markdown 预渲染成静态 HTML 页面 + 静态索引页 docs.html
// 用法：node tools/build-docs.mjs
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '..');
const require = createRequire(import.meta.url);
const marked = require(path.join(repo, 'assets', 'marked.min.js'));

const DOCS = [
  { id: 'readme', no: '导', file: 'README.md', title: '知识库导读', group: '入门', desc: '这份资料是什么、适合谁读' },
  { id: '00', no: '00', file: '00_索引与全景.md', title: '索引与全景', group: '入门', desc: 'Nafx 是什么，一页看全貌' },
  { id: '12', no: '12', file: '12_速查卡.md', title: '速查卡', group: '入门', desc: '常用操作与命令，打印贴桌版' },

  { id: '01', no: '01', file: '01_架构与启动链.md', title: '架构与启动链', group: '结构与原理', desc: '进程、端口、一个任务的完整旅程' },
  { id: '02', no: '02', file: '02_运行时机制_上下文与记忆.md', title: '运行时机制：上下文与记忆', group: '结构与原理', desc: '上下文预算、历史筛选、预热与 token 账单' },
  { id: '07', no: '07', file: '07_PowerShell在Nafx中的作用.md', title: 'PowerShell 在 Nafx 中的作用', group: '结构与原理', desc: '为什么整个项目是纯 PowerShell 写的' },
  { id: '13', no: '13', file: '13_源码文件地图.md', title: '源码文件地图', group: '结构与原理', desc: '想改功能？先在这里找文件' },

  { id: '03', no: '03', file: '03_工具系统总览.md', title: '工具系统总览', group: '工具与技能', desc: '68 个工具如何被选中、校验与执行' },
  { id: '04', no: '04', file: '04_工具调用详解_文件与执行.md', title: '工具调用详解（上）：文件与执行', group: '工具与技能', desc: '文件类、执行类工具的用法手册' },
  { id: '05', no: '05', file: '05_工具调用详解_系统网络数据流程.md', title: '工具调用详解（下）：系统 / 网络 / 数据', group: '工具与技能', desc: '系统、网络、数据、文档、流程、Git' },
  { id: '06', no: '06', file: '06_工具调用实战剧本.md', title: '工具调用实战剧本', group: '工具与技能', desc: '典型任务的完整调用序列' },
  { id: '08', no: '08', file: '08_技能库与流程模板.md', title: '技能库与流程模板', group: '工具与技能', desc: '30 个技能 + 15 条流程，小模型也能干活的底气' },

  { id: '09', no: '09', file: '09_安全边界与风险清单.md', title: '安全边界与风险清单', group: '排障与安全', desc: '哪些事能做、哪些机器上别直接开' },
  { id: '10', no: '10', file: '10_配置参数与运维手册.md', title: '配置参数与运维手册', group: '排障与安全', desc: 'config 每一项、卡了怎么查、怎么调参' },
  { id: '11', no: '11', file: '11_踩坑与经验教训.md', title: '踩坑与经验教训', group: '排障与安全', desc: '每一次翻车的复盘，能直接迁移到别的项目' },
];
const GROUPS = ['入门', '结构与原理', '工具与技能', '排障与安全'];
const SITE = 'https://sarknoix.github.io';
const GITHUB_REPO = 'https://github.com/SarkNoix/SarkNoix.github.io';
const UPDATED = '2026-12-31';

const esc = (s) => String(s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

function decodeEntities(s) {
  return String(s)
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'").replace(/&amp;/g, '&');
}
const stripTags = (s) => decodeEntities(String(s).replace(/<[^>]+>/g, ''));
const byFile = new Map(DOCS.map(d => [d.file.toLowerCase(), d]));
const hrefOf = (d) => `${d.id}.html`;
const rawGh = (file) => `${GITHUB_REPO}/blob/main/docs/${encodeURIComponent(file)}`;

function renderDoc(doc) {
  const md = fs.readFileSync(path.join(repo, 'docs', doc.file), 'utf8');
  let html = marked.parse(md, { gfm: true, breaks: false });

  // 标题加 id（与旧版 SPA 同规则），同时收集 TOC
  const used = {};
  const toc = [];
  html = html.replace(/<h([1-4])>([\s\S]*?)<\/h\1>/g, (m, lv, inner) => {
    const text = stripTags(inner).trim();
    let slug = text.toLowerCase()
      .replace(/[^\w\u4e00-\u9fa5]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'sec';
    if (used[slug]) { used[slug]++; slug = `${slug}-${used[slug]}`; } else { used[slug] = 1; }
    const id = `h-${slug}`;
    if (lv === '2' || lv === '3') toc.push({ id, text, level: Number(lv) });
    return `<h${lv} id="${id}">${inner}</h${lv}>`;
  });

  // 表格外包滚动容器
  html = html.replace(/<table>/g, '<div class="table-wrap"><table>')
             .replace(/<\/table>/g, '</table></div>');

  // 代码块：语言标签 + 复制按钮（静态输出，按钮由少量 JS 接管）
  html = html.replace(/<pre>([\s\S]*?)<\/pre>/g, (m, inner) => {
    const cm = inner.match(/<code(?:\s+class="([^"]*)")?>/);
    const cls = cm && cm[1] ? cm[1] : '';
    const lm = cls.match(/language-([\w+-]+)/);
    const lang = lm ? lm[1] : 'text';
    return `<pre><div class="code-head"><span>${esc(lang)}</span><button class="code-copy" type="button">复制</button></div>${inner}</pre>`;
  });

  // 链接处理：外链新窗口；.md 链接改到站内静态页
  html = html.replace(/<a href="([^"]*)"/g, (m, href) => {
    const raw = decodeEntities(href);
    if (/^https?:\/\//i.test(raw)) {
      return `<a href="${href}" target="_blank" rel="noopener"`;
    }
    if (/\.md(#.*)?$/i.test(raw)) {
      const [p, hash] = raw.split('#');
      const base = decodeURIComponent(p).split('/').pop();
      const target = byFile.get(base.toLowerCase());
      if (target) {
        return `<a href="${hrefOf(target)}${hash ? '#' + hash : ''}"`;
      }
      return `<a href="${rawGh(base)}" target="_blank" rel="noopener"`;
    }
    return m;
  });

  // 去掉 h1 重复？保留原文，信息区展示分区/字数/阅读时间
  const plainMd = md.replace(/```[\s\S]*?```/g, ' ').replace(/[#>*_`\-\[\]\(\)|]/g, ' ').replace(/\s+/g, '');
  const count = plainMd.length;
  const mins = Math.max(1, Math.round(count / 420));
  const countText = count >= 10000 ? (count / 10000).toFixed(1) + ' 万字' : count.toLocaleString('en-US') + ' 字';

  const searchText = stripTags(html).replace(/\s+/g, ' ').trim();
  return { html, toc, count, mins, countText, searchText };
}

function sidebarHtml(currentId) {
  let h = '';
  for (const g of GROUPS) {
    h += `<div class="side-group"><div class="side-group__title">${esc(g)}</div>`;
    for (const d of DOCS.filter(x => x.group === g)) {
      const cur = d.id === currentId ? ' is-active' : '';
      h += `<a class="side-link${cur}" href="${hrefOf(d)}"><span class="no">${esc(d.no)}</span><span>${esc(d.title)}</span></a>`;
    }
    h += `</div>`;
  }
  return h;
}

function navHtml(prefix, current) {
  return `<header class="nav" id="nav">
    <a class="brand" href="${prefix}index.html"><img class="brand__logo" src="${prefix}assets/nafx-logo.png" alt="" width="20" height="20">Nafx</a>
    <nav class="nav__links" aria-label="主导航">
      <a href="${prefix}index.html#promo">产品</a>
      <a href="${prefix}index.html#feature">特性</a>
      <a href="${prefix}index.html#data">数据</a>
      <a href="${prefix}index.html#themes">主题</a>
      <a href="${prefix}docs.html"${current === 'docs' ? ' class="is-current"' : ''}>知识库</a>
      <a href="${prefix}index.html#cta">上手</a>
    </nav>
    <a class="nav__join" href="https://github.com/SarkNoix/Nafx-agent" target="_blank" rel="noopener">GitHub 仓库</a>
  </header>`;
}

function footerHtml(prefix) {
  return `<footer class="footer">
    <div class="wrap footer__row">
      <span>© 2026 Nafx · 星诺 SarkNoix · 知识库整理于 ${UPDATED}</span>
      <nav aria-label="页脚导航">
        <a href="${prefix}index.html">官网首页</a>
        <a href="${prefix}about.html">关于作者</a>
        <a href="https://github.com/SarkNoix/Nafx-agent" target="_blank" rel="noopener">Nafx 仓库</a>
      </nav>
    </div>
  </footer>`;
}

const pageHead = (title, desc, prefix, extraCss = '') => `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(desc)}" />
  <meta name="theme-color" content="#ffffff" />
  <link rel="icon" type="image/png" href="${prefix}assets/favicon.png" />
  <link rel="stylesheet" href="${prefix}assets/docs.css" />
  <link rel="stylesheet" href="${prefix}assets/docs-static.css" />${extraCss}
</head>`;

function docPage(doc, idx, rendered) {
  const prev = idx > 0 ? DOCS[idx - 1] : null;
  const next = idx < DOCS.length - 1 ? DOCS[idx + 1] : null;
  const tocHtml = rendered.toc.length
    ? rendered.toc.map(it => `<a href="#${it.id}" class="${it.level === 3 ? 'lv3' : 'lv2'}">${esc(it.text)}</a>`).join('\n          ')
    : `<div class="toc__empty">本文没有分节标题</div>`;
  const pager = `<nav class="doc-pager" aria-label="上下篇">
        ${prev ? `<a class="pager-link" href="${hrefOf(prev)}"><span>← 上一篇</span><strong>${esc(prev.title)}</strong></a>` : '<span></span>'}
        ${next ? `<a class="pager-link pager-link--next" href="${hrefOf(next)}"><span>下一篇 →</span><strong>${esc(next.title)}</strong></a>` : ''}
      </nav>`;

  return `${pageHead(`${doc.title} · Nafx 知识库`, `${doc.desc} — Nafx 知识库 · ${doc.group}`, '../')}
<body class="doc-page">
  ${navHtml('../', 'docs')}

  <main class="docs-main docs-main--doc">
    <div class="wrap docs-layout">
      <div class="sidebar-mask" id="sideMask"></div>

      <aside class="sidebar" id="sidebar" aria-label="文档目录">
        <a class="side-search-link" href="../docs.html">
          <svg viewBox="0 0 24 24" fill="none" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"></circle><path d="m20 20-3.2-3.2"></path></svg>
          <span>搜索 / 返回知识库首页</span>
        </a>
        ${sidebarHtml(doc.id)}
        <div class="side-hint">
          <b>想动手改点东西？</b>
          <a href="10.html">配置参数与运维 → 10</a>
          <a href="13.html">源码文件地图 → 13</a>
          <a href="11.html">踩坑与经验教训 → 11</a>
        </div>
      </aside>

      <div class="doc-shell">
        <div class="docs-topbar">
          <div style="display:flex;align-items:center;gap:10px;min-width:0;">
            <button class="sidebar-toggle" id="sideToggle" type="button" aria-label="打开目录">☰ 目录</button>
            <nav class="crumbs" aria-label="面包屑">
              <a href="../docs.html">知识库</a><span class="sep">/</span><span>${esc(doc.group)}</span><span class="sep">/</span><span class="cur">${esc(doc.title)}</span>
            </nav>
          </div>
          <div class="doc-actions">
            <button class="doc-btn doc-btn--primary" type="button" onclick="window.print()">导出 PDF</button>
            <a class="doc-btn" href="${encodeURIComponent(doc.file)}" download>下载 Markdown</a>
            <a class="doc-btn" href="${rawGh(doc.file)}" target="_blank" rel="noopener">GitHub 原文</a>
          </div>
        </div>

        <div class="doc-info">
          <span>分区：${esc(doc.group)}</span>
          <span>约 ${esc(rendered.countText)}</span>
          <span>预计阅读 ${rendered.mins} 分钟</span>
          <span>最后整理：${UPDATED}</span>
        </div>

        <article class="doc-card">
          <div class="md-body" id="article">
${rendered.html}
          </div>
        </article>

        ${pager}
      </div>

      <aside class="toc" id="toc" aria-label="本页目录">
        <div class="toc__title">本页目录</div>
        <div id="tocList">
          ${tocHtml}
        </div>
      </aside>
    </div>
  </main>

  ${footerHtml('../')}

  <script>
    (function () {
      'use strict';
      var sidebar = document.getElementById('sidebar');
      var sideMask = document.getElementById('sideMask');
      var sideToggle = document.getElementById('sideToggle');
      if (sideToggle) sideToggle.addEventListener('click', function () {
        sidebar.classList.add('is-open'); sideMask.classList.add('is-open');
      });
      if (sideMask) sideMask.addEventListener('click', function () {
        sidebar.classList.remove('is-open'); sideMask.classList.remove('is-open');
      });

      // 复制代码
      document.querySelectorAll('.code-copy').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var pre = btn.closest('pre');
          var code = pre ? pre.querySelector('code') : null;
          var txt = (code || pre || {}).innerText || '';
          var done = function () {
            btn.textContent = '已复制';
            setTimeout(function () { btn.textContent = '复制'; }, 1500);
          };
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(txt).then(done, function () {});
          }
        });
      });

      // TOC 滚动高亮（渐进增强）
      var tocLinks = Array.prototype.slice.call(document.querySelectorAll('#tocList a'));
      if (tocLinks.length && 'IntersectionObserver' in window) {
        var map = {};
        tocLinks.forEach(function (a) { map[a.getAttribute('href').slice(1)] = a; });
        var io = new IntersectionObserver(function (entries) {
          entries.forEach(function (en) {
            if (!en.isIntersecting) return;
            tocLinks.forEach(function (a) { a.classList.remove('is-active'); });
            var a = map[en.target.id];
            if (a) a.classList.add('is-active');
          });
        }, { rootMargin: '-60px 0px -75% 0px' });
        Object.keys(map).forEach(function (id) {
          var el = document.getElementById(id);
          if (el) io.observe(el);
        });
      }

      // 导航栏滚动状态
      var nav = document.getElementById('nav');
      window.addEventListener('scroll', function () {
        if (nav) nav.classList.toggle('is-scrolled', (window.scrollY || 0) > 8);
      }, { passive: true });
    })();
  </script>
</body>
</html>
`;
}

function indexPage(renderedMap) {
  const sections = GROUPS.map(g => {
    const cards = DOCS.filter(d => d.group === g).map(d => {
      const r = renderedMap.get(d.id);
      return `      <article class="kb-card" id="card-${d.id}">
        <p class="kb-card__no">${esc(d.no)} · ${esc(d.group)}</p>
        <h3><a href="docs/${hrefOf(d)}">${esc(d.title)}</a></h3>
        <p class="kb-card__desc">${esc(d.desc)}</p>
        <div class="kb-card__foot"><span>约 ${esc(r.countText)} · ${r.mins} 分钟</span><a class="kb-card__go" href="docs/${hrefOf(d)}">读这篇 →</a></div>
      </article>`;
    }).join('\n');
    return `    <section class="kb-section" data-group="${esc(g)}">
      <div class="kb-section__head"><h2>${esc(g)}</h2><span>${DOCS.filter(d => d.group === g).length} 篇</span></div>
      <div class="kb-grid">
${cards}
      </div>
    </section>`;
  }).join('\n');

  return `${pageHead('Nafx 知识库 · 15 份文档', '把 Nafx 讲透的 15 份知识库文档：架构与启动链、工具与技能、运行时机制、配置运维、安全边界与踩坑复盘。全部为静态页面，不执行 JavaScript 也能直接阅读。', '')}
<body class="docs-index-page">
  ${navHtml('', 'docs')}

  <section class="docs-hero">
    <div class="wrap">
      <p class="eyebrow">Knowledge Base</p>
      <h1>Nafx 知识库</h1>
      <p>把 Nafx 讲透的 15 份文档：架构与启动链、工具与技能、运行时机制、配置运维、安全边界，还有那些真金白银踩出来的坑。全部是静态页面，爬虫、阅读器、关掉 JS 也能直接读。</p>
      <div class="chips">
        <span class="chip">15 份文档</span>
        <span class="chip">4 个分区</span>
        <span class="chip">全文搜索</span>
        <span class="chip">支持导出 PDF</span>
        <span class="chip">静态可读</span>
      </div>
    </div>
  </section>

  <main class="docs-main docs-main--index">
    <div class="wrap">
      <div class="kb-search">
        <div class="search-box">
          <svg viewBox="0 0 24 24" fill="none" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"></circle><path d="m20 20-2.2-2.2"></path></svg>
          <input id="searchInput" type="search" placeholder="搜索全部 15 份文档：重复文件、端口、config、踩坑…" autocomplete="off" aria-label="搜索文档" />
        </div>
        <p class="kb-search__hint" id="searchStatus">目录与正文都是静态 HTML；输入关键词后由浏览器本地检索，不联网、不依赖接口。</p>
      </div>

      <div class="search-results kb-search__results" id="searchResults" hidden></div>

      <div id="docSections">
${sections}
      </div>
    </div>
  </main>

  ${footerHtml('')}

  <script src="docs/search-index.js"></script>
  <script>
    (function () {
      'use strict';
      // 兼容旧链接：docs.html#doc=01 → docs/01.html
      (function () {
        var m = (location.hash || '').match(/^#doc=([\\w-]+)(#.*)?$/);
        if (m) location.replace('docs/' + m[1] + '.html' + (m[2] || ''));
      })();

      var input = document.getElementById('searchInput');
      var box = document.getElementById('searchResults');
      var sections = document.getElementById('docSections');
      var status = document.getElementById('searchStatus');
      var INDEX = window.NAFX_DOC_INDEX || [];

      function escHtml(s) {
        return String(s).replace(/[&<>"]/g, function (c) {
          return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c];
        });
      }
      function escReg(s) { return s.replace(/[.*+?^\${}()|[\\]\\\\]/g, '\\\\$&'); }

      function snippet(text, q) {
        var i = text.toLowerCase().indexOf(q);
        if (i < 0) return text.slice(0, 90) + '…';
        var start = Math.max(0, i - 36);
        return (start > 0 ? '…' : '') + text.slice(start, i + q.length + 54) + '…';
      }
      function mark(text, q) {
        if (!q) return escHtml(text);
        var re = new RegExp('(' + escReg(q) + ')', 'ig');
        return escHtml(text).replace(re, '<mark>$1</mark>');
      }

      function search(q) {
        q = (q || '').trim();
        if (!q) {
          box.hidden = true;
          box.innerHTML = '';
          sections.hidden = false;
          status.textContent = '目录与正文都是静态 HTML；输入关键词后由浏览器本地检索，不联网、不依赖接口。';
          return;
        }
        var terms = q.toLowerCase().split(/\\s+/).filter(Boolean);
        var hits = [];
        INDEX.forEach(function (doc) {
          var hay = (doc.title + ' ' + doc.desc + ' ' + doc.text).toLowerCase();
          var ok = terms.every(function (t) { return hay.indexOf(t) >= 0; });
          if (!ok) return;
          var first = terms[0];
          var score = (doc.title.toLowerCase().indexOf(first) >= 0 ? 10 : 0) + (doc.desc.toLowerCase().indexOf(first) >= 0 ? 5 : 0);
          hits.push({ doc: doc, score: score });
        });
        hits.sort(function (a, b) { return b.score - a.score; });

        sections.hidden = true;
        box.hidden = false;
        if (!hits.length) {
          box.innerHTML = '<div class="search-empty">没有找到包含「' + escHtml(q) + '」的文档，换个词试试。</div>';
          status.textContent = '0 篇匹配';
          return;
        }
        var html = '<div class="search-results__head">找到 ' + hits.length + ' 篇文档</div>';
        hits.forEach(function (h) {
          var d = h.doc;
          var raw = snippet(d.text, terms[0]);
          html += '<a class="search-hit" href="docs/' + d.id + '.html">' +
            '<strong>' + escHtml(d.title) + ' <span class="kb-hit-group">' + escHtml(d.group) + '</span></strong>' +
            '<span>' + mark(raw, terms[0]) + '</span></a>';
        });
        box.innerHTML = html;
        status.textContent = '找到 ' + hits.length + ' 篇匹配文档（点击进入静态页）';
      }

      if (input) {
        var timer = null;
        input.addEventListener('input', function () {
          clearTimeout(timer);
          timer = setTimeout(function () { search(input.value); }, 120);
        });
        input.addEventListener('keydown', function (e) {
          if (e.key === 'Escape') { input.value = ''; search(''); }
        });
      }
    })();
  </script>
</body>
</html>
`;
}

// 0) 若 docs.html 仍是内联样式版，先抽出为 assets/docs.css（只抽一次）
{
  const docsHtmlPath = path.join(repo, 'docs.html');
  const old = fs.readFileSync(docsHtmlPath, 'utf8');
  const m = old.match(/<style>([\s\S]*?)<\/style>/);
  if (m) {
    fs.writeFileSync(path.join(repo, 'assets', 'docs.css'), m[1].trim() + '\n', 'utf8');
    console.log('extracted assets/docs.css');
  }
}

// 1) 渲染全部文档
const renderedMap = new Map();
for (const d of DOCS) {
  const r = renderDoc(d);
  renderedMap.set(d.id, r);
  fs.writeFileSync(path.join(repo, 'docs', `${d.id}.html`), docPage(d, DOCS.indexOf(d), r), 'utf8');
  console.log(`docs/${d.id}.html  (${r.count} chars, toc ${r.toc.length})`);
}

// 2) 静态索引页
fs.writeFileSync(path.join(repo, 'docs.html'), indexPage(renderedMap), 'utf8');
console.log('docs.html');

// 3) 搜索索引（纯静态 JS 文件，仅用于增强搜索）
const searchIndex = DOCS.map(d => {
  const r = renderedMap.get(d.id);
  return {
    id: d.id, no: d.no, file: d.file, title: d.title, group: d.group, desc: d.desc,
    text: r.searchText.slice(0, 20000),
  };
});
fs.writeFileSync(
  path.join(repo, 'docs', 'search-index.js'),
  `window.NAFX_DOC_INDEX = ${JSON.stringify(searchIndex).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')};\n`,
  'utf8'
);
console.log('docs/search-index.js');
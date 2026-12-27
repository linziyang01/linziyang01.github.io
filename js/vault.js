/* 3500 词计划 · 站内文件库（静态文件存储与浏览）
   - 文件实体存放在 vault/ 目录，由 GitHub Pages 直接提供访问，所有人可见。
   - 索引来自 data/files.js（window.VAULT_MANIFEST，tools/build_vault.py 生成）。
   - Markdown 用本地 marked 渲染，LaTeX 公式用本地 KaTeX 渲染，不依赖任何 CDN。
   - 对外暴露 window.VaultPage.render(params) 供 app.js 的 #/files 路由调用。 */
(function () {
  'use strict';

  var ui = { q: '', sort: 'default', flat: false, filter: 'all', mode: 'preview' };
  var currentTarget = { kind: 'dir', dir: '' };
  var reqSeq = 0;
  var textCache = {}; // path + '|' + mtime -> text

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function icon(name, cls) {
    return '<svg class="ic' + (cls ? ' ' + cls : '') + '" aria-hidden="true"><use href="#i-' + name + '"></use></svg>';
  }

  function manifest() {
    var m = window.VAULT_MANIFEST;
    return (m && Array.isArray(m.files)) ? m.files : [];
  }
  function manifestUpdated() {
    var m = window.VAULT_MANIFEST;
    return (m && m.updatedAt) || '';
  }
  function byPath(path) {
    var list = manifest();
    for (var i = 0; i < list.length; i++) if (list[i].path === path) return list[i];
    return null;
  }
  function encodeRel(p) {
    return String(p || '').split('/').filter(Boolean).map(function (s) { return encodeURIComponent(s); }).join('/');
  }
  function viewerHref(path) { return '#/files/' + encodeRel(path); }
  function dirHref(dir) { return dir ? ('#/files/' + encodeRel(dir)) : '#/files'; }

  function normalizeRel(p) {
    var parts = String(p || '').replace(/\\/g, '/').split('/');
    var out = [];
    for (var i = 0; i < parts.length; i++) {
      var s = parts[i];
      if (!s || s === '.') continue;
      if (s === '..') { if (out.length) out.pop(); continue; }
      out.push(s);
    }
    return out.join('/');
  }

  function rawUrl(file) {
    return 'vault/' + encodeRel(file.path) + '?v=' + encodeURIComponent(file.mtime || manifestUpdated());
  }
  function fmtSize(n) {
    n = Number(n) || 0;
    if (n < 1024) return n + ' B';
    if (n < 1048576) return (n / 1024).toFixed(n < 10240 ? 1 : 0) + ' KB';
    return (n / 1048576).toFixed(2) + ' MB';
  }
  function fileKind(file) {
    var ext = (file.ext || '').toLowerCase();
    if (ext === 'md' || ext === 'markdown') return 'markdown';
    if (ext === 'tex') return 'tex';
    if (/^(txt|json|js|mjs|css|py|html|htm|xml|csv|tsv|yml|yaml|toml|ini|cfg|sql|sh|c|cpp|h|hpp|java)$/.test(ext)) return 'text';
    if (/^(png|jpe?g|gif|webp|svg|bmp|ico)$/.test(ext)) return 'image';
    if (ext === 'pdf') return 'pdf';
    return 'binary';
  }
  function kindLabel(file) {
    var k = fileKind(file);
    if (k === 'markdown') return 'Markdown';
    if (k === 'tex') return 'LaTeX';
    if (k === 'text') return (file.ext || 'TXT').toUpperCase();
    if (k === 'image') return '图片';
    if (k === 'pdf') return 'PDF';
    return (file.ext || '文件').toUpperCase();
  }

  function notify(msg) {
    var old = $('.vt-toast');
    if (old && old.parentNode) old.parentNode.removeChild(old);
    var el = document.createElement('div');
    el.className = 'vt-toast';
    el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(function () { el.classList.add('is-in'); }, 10);
    setTimeout(function () {
      el.classList.remove('is-in');
      setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 250);
    }, 1900);
  }

  /* ---------------- 安全过滤（防 XSS） ---------------- */

  function sanitizeHtml(html) {
    var doc = new DOMParser().parseFromString('<div>' + html + '</div>', 'text/html');
    var root = doc.body.firstChild;
    if (!root) return '';
    var killTags = { script: 1, iframe: 1, object: 1, embed: 1, base: 1, link: 1, meta: 1, applet: 1, form: 1, button: 1 };
    var all = root.getElementsByTagName('*');
    var nodes = Array.prototype.slice.call(all);
    nodes.forEach(function (el) {
      var tag = el.tagName.toLowerCase();
      if (killTags[tag]) {
        if (el.parentNode) el.parentNode.removeChild(el);
        return;
      }
      var attrs = Array.prototype.slice.call(el.attributes || []);
      attrs.forEach(function (at) {
        var name = at.name.toLowerCase();
        var val = String(at.value || '').replace(/[\u0000-\u0020]+/g, '').toLowerCase();
        if (name.indexOf('on') === 0 || name === 'srcset' || name === 'formaction') el.removeAttribute(at.name);
        else if ((name === 'href' || name === 'src' || name === 'xlink:href') && (val.indexOf('javascript:') === 0 || val.indexOf('vbscript:') === 0)) {
          el.removeAttribute(at.name);
        }
      });
    });
    return root.innerHTML;
  }

  /* ---------------- Markdown + LaTeX 渲染 ---------------- */

  function katexHtml(tex, display) {
    if (window.katex && typeof window.katex.renderToString === 'function') {
      try {
        return window.katex.renderToString(tex, { displayMode: !!display, throwOnError: false, strict: false });
      } catch (e) { /* fall through */ }
    }
    return '<code class="vt-math-fallback">' + esc(tex) + '</code>';
  }

  /* 先把数学片段抽成纯字母数字占位符（避免 marked 把 $a_i$ 的下划线解析成斜体），
     同时保护围栏代码块与行内代码不被解析公式。 */
  function extractMath(src) {
    var items = [];
    function store(tex, display) {
      var idx = items.length;
      items.push({ tex: tex, display: display });
      return 'VAULTMATHX' + idx + 'QZ';
    }
    function scanPlain(chunk) {
      /* 先去掉 \\$ 转义美元，避免误识别 */
      var tmp = chunk.replace(/\\\$/g, 'VAULTESCAPEDOLLARX');
      function putBlock(tex) { return '\n\n' + store(tex, true) + '\n\n'; }
      tmp = tmp.replace(/\$\$([\s\S]+?)\$\$/g, function (_, t) { return putBlock(t); });
      tmp = tmp.replace(/\\\[([\s\S]+?)\\\]/g, function (_, t) { return putBlock(t); });
      /* LaTeX 环境（如 \begin{align*}...\end{align*}）按独立公式处理 */
      tmp = tmp.replace(/\\begin\{(equation\*?|align\*?|gather\*?|multline\*?)\}([\s\S]*?)\\end\{\1\}/g, function (m) {
        return putBlock(m);
      });
      tmp = tmp.replace(/\\\(([\s\S]+?)\\\)/g, function (_, t) { return store(t, false); });
      tmp = tmp.replace(/\$([^$\n]+?)\$/g, function (m, inner, offset, full) {
        if (!inner.trim() || inner !== inner.trim()) return m;
        var after = full.charAt(offset + m.length);
        if (after && /[0-9]/.test(after)) return m; // 防止 $5 和 $10 被当成公式
        return store(inner, false);
      });
      return tmp.replace(/VAULTESCAPEDOLLARX/g, '\\$');
    }
    var re = /(```[\s\S]*?```|~~~[\s\S]*?~~~|`+[^`\n]*`+)/g;
    var out = '', last = 0, m;
    while ((m = re.exec(src)) !== null) {
      out += scanPlain(src.slice(last, m.index)) + m[0];
      last = re.lastIndex;
    }
    out += scanPlain(src.slice(last));
    return { text: out, items: items };
  }

  function renderMarkdown(src) {
    var ex = extractMath(src);
    var body = ex.text;
    if (window.marked && typeof window.marked.parse === 'function') {
      body = window.marked.parse(ex.text, { gfm: true, breaks: false, headerIds: true, mangle: false });
    } else {
      /* 极简兜底：marked 未加载时按段落/换行显示 */
      body = '<p>' + esc(ex.text).replace(/\n{2,}/g, '</p><p>').replace(/\n/g, '<br>') + '</p>';
    }
    var clean = sanitizeHtml(body);
    /* 显示公式若独占一个段落，去掉外层 <p> 避免 MathML 块级结构异常 */
    clean = clean.replace(/<p>\s*VAULTMATHX(\d+)QZ\s*<\/p>/g, function (_, idx) {
      return '<div class="math-block">' + katexHtml(ex.items[Number(idx)].tex, true) + '</div>';
    });
    clean = clean.replace(/VAULTMATHX(\d+)QZ/g, function (_, idx) {
      var it = ex.items[Number(idx)];
      return '<span class="math-inline">' + katexHtml(it.tex, false) + '</span>';
    });
    return clean;
  }

  /* 把 LaTeX 源文件转成可预览的 Markdown + 公式 */
  function texToMarkdown(tex) {
    var src = String(tex || '');
    /* 去掉注释行中的未转义 % 之后内容 */
    src = src.split(/\r?\n/).map(function (line) {
      var m = line.match(/^(\s*[^%\\]*)%.*$/);
      if (m && m[1].indexOf('$') < 0) return m[1];
      return line;
    }).join('\n');

    /* 先把 LaTeX 数学环境整体保护起来，防止后续文本替换改动其内容 */
    var mathBlocks = [];
    function holdMath(s) {
      var i = mathBlocks.length;
      mathBlocks.push(s);
      return '\n\nVAULTTEXMATH' + i + 'QZ\n\n';
    }
    src = src.replace(/\\begin\{(equation\*?|align\*?|gather\*?|multline\*?)\}[\s\S]*?\\end\{\1\}/g, holdMath);
    src = src.replace(/\$\$[\s\S]+?\$\$/g, holdMath);
    src = src.replace(/\\\[[\s\S]+?\\\]/g, holdMath);

    src = src.replace(/\\documentclass(\[[^\]]*\])?\{[^}]*\}/g, '')
      .replace(/\\usepackage(\[[^\]]*\])?\{[^}]*\}/g, '')
      .replace(/\\(begin|end)\{document\}/g, '')
      .replace(/\\maketitle/g, '')
      .replace(/\\title\{([^}]*)\}/g, '# $1')
      .replace(/\\section\*?\{([^}]*)\}/g, '\n\n## $1\n\n')
      .replace(/\\subsection\*?\{([^}]*)\}/g, '\n\n### $1\n\n')
      .replace(/\\subsubsection\*?\{([^}]*)\}/g, '\n\n#### $1\n\n')
      .replace(/\\begin\{itemize\}/g, '\n')
      .replace(/\\end\{itemize\}/g, '\n')
      .replace(/\\begin\{enumerate\}/g, '\n')
      .replace(/\\end\{enumerate\}/g, '\n')
      .replace(/^\s*\\item\s+/gm, '- ');

    /* 在文本里补回 $...$ 行内公式（环境已抽出保护，这里只处理普通行内 $...$） */
    src = src.replace(/VAULTTEXMATH(\d+)QZ/g, function (_, i) { return mathBlocks[Number(i)]; });
    return src;
  }

  /* 处理渲染后正文里的链接、图片、代码块与表格 */
  function enhanceDocBody(root, file) {
    var baseDir = file.dir || '';
    function resolveLink(href) {
      var clean = href.split('#')[0];
      if (clean.indexOf('vault/') === 0) clean = clean.slice(6);
      var decoded = clean;
      try { decoded = decodeURIComponent(clean); } catch (err) { /* keep raw */ }
      return normalizeRel((baseDir ? baseDir + '/' : '') + decoded);
    }

    $$('h1, h2, h3, h4', root).forEach(function (h, i) {
      h.id = 'vt-h-' + i;
    });

    $$('a[href]', root).forEach(function (a) {
      var href = a.getAttribute('href') || '';
      if (href.charAt(0) === '#') {
        if (href.indexOf('#/') !== 0) {
          a.setAttribute('data-vt-anchor', href.slice(1));
          a.setAttribute('href', 'javascript:void(0)');
        }
        return;
      }
      if (/^(https?:|mailto:|tel:)/i.test(href)) {
        a.setAttribute('target', '_blank');
        a.setAttribute('rel', 'noopener noreferrer');
        return;
      }
      var resolved = resolveLink(href);
      var target = byPath(resolved);
      if (target) {
        a.setAttribute('href', viewerHref(resolved));
      } else if (href.indexOf('javascript:') !== 0) {
        a.setAttribute('href', 'vault/' + encodeRel(resolved));
        a.setAttribute('target', '_blank');
        a.setAttribute('rel', 'noopener noreferrer');
      }
    });

    $$('img[src]', root).forEach(function (img) {
      var src = img.getAttribute('src') || '';
      if (/^(https?:|data:|blob:|\/)/i.test(src)) return;
      if (src.indexOf('vault/') === 0) { img.src = src; return; }
      var resolved = resolveLink(src);
      img.src = 'vault/' + encodeRel(resolved);
      img.setAttribute('loading', 'lazy');
    });

    $$('table', root).forEach(function (t) {
      if (t.parentNode && t.parentNode.classList.contains('vt-table-wrap')) return;
      var wrap = document.createElement('div');
      wrap.className = 'vt-table-wrap';
      t.parentNode.insertBefore(wrap, t);
      wrap.appendChild(t);
    });

    $$('pre > code', root).forEach(function (code) {
      var pre = code.parentNode;
      if (pre.querySelector('.vt-copy-code')) return;
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'vt-copy-code';
      btn.setAttribute('data-vt-copycode', '1');
      btn.textContent = '复制代码';
      pre.appendChild(btn);
    });
  }

  /* ---------------- 文件内容读取 ---------------- */

  function fetchText(file) {
    var key = file.path + '|' + file.mtime + '|' + file.size;
    if (Object.prototype.hasOwnProperty.call(textCache, key)) return Promise.resolve(textCache[key]);
    return fetch(rawUrl(file), { cache: 'no-cache' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status + '（文件尚未部署到线上或路径不存在）');
      return r.text();
    }).then(function (t) {
      textCache[key] = t;
      return t;
    });
  }

  /* ---------------- 目录与搜索视图 ---------------- */

  function collectFolders() {
    var all = manifest();
    var map = { '': all.length };
    all.forEach(function (f) {
      var d = f.dir || '';
      while (d) {
        if (map[d] === undefined) {
          /* 统计该目录（含下级子目录）的文件数 */
          var pfx = d + '/';
          map[d] = all.filter(function (x) {
            return (x.dir || '') === d || (x.dir || '').indexOf(pfx) === 0;
          }).length;
        }
        var parts = d.split('/').filter(Boolean);
        parts.pop();
        d = parts.join('/');
      }
    });
    var list = Object.keys(map).filter(Boolean).sort();
    return { rootCount: all.length, map: map, list: list };
  }

  function folderCrumbsHtml(dir) {
    var h = '<a href="#/files"' + (!dir ? ' class="is-current"' : '') + '>文件库根目录</a>';
    if (dir) {
      var segs = dir.split('/').filter(Boolean);
      var acc = [];
      segs.forEach(function (s, i) {
        acc.push(s);
        var full = acc.join('/');
        h += '<span class="vt-sep">/</span><a href="' + dirHref(full) + '"' + (i === segs.length - 1 ? ' class="is-current"' : '') + '>' + esc(s) + '</a>';
      });
    }
    return '<div class="vt-crumbs">' + icon('folder') + h + '</div>';
  }

  function fileRowHtml(f, showDir) {
    var kind = fileKind(f);
    var tagCls = kind === 'markdown' ? 'is-md' : kind === 'tex' ? 'is-tex' : 'is-other';
    return '<a class="vt-file-row" href="' + viewerHref(f.path) + '">' +
      '<span class="vt-file-ico ' + tagCls + '">' + icon(kind === 'markdown' ? 'file-text' : kind === 'tex' ? 'sigma' : 'file') + '</span>' +
      '<span class="vt-file-main">' +
        '<strong>' + esc(f.title || f.name) + '</strong>' +
        '<span class="vt-file-meta">' + esc(f.name) + (showDir && f.dir ? ' · 目录：' + esc(f.dir) : '') + '</span>' +
        (f.excerpt ? '<span class="vt-file-excerpt">' + esc(f.excerpt) + '</span>' : '') +
      '</span>' +
      '<span class="vt-file-side"><em class="vt-ext ' + tagCls + '">' + esc(kindLabel(f)) + '</em>' +
        '<small>' + fmtSize(f.size) + '</small><small>' + esc((f.mtime || '').slice(0, 10)) + '</small></span>' +
    '</a>';
  }

  function computeListItems(dir) {
    var all = manifest();
    var q = ui.q.trim().toLowerCase();
    var items, showDir = false, isSearch = !!q;
    if (q) {
      showDir = true;
      items = all.filter(function (f) {
        return (f.name + ' ' + f.title + ' ' + f.excerpt + ' ' + f.path).toLowerCase().indexOf(q) >= 0;
      });
    } else if (ui.flat) {
      showDir = true;
      items = all.slice();
    } else {
      items = all.filter(function (f) { return (f.dir || '') === dir; });
    }

    if (ui.filter !== 'all') {
      items = items.filter(function (f) {
        var k = fileKind(f);
        if (ui.filter === 'md') return k === 'markdown';
        if (ui.filter === 'tex') return k === 'tex';
        return k !== 'markdown' && k !== 'tex';
      });
    }

    if (ui.sort === 'time') items.sort(function (a, b) { return (b.mtime || '').localeCompare(a.mtime || ''); });
    else if (ui.sort === 'name') items.sort(function (a, b) { return a.name.localeCompare(b.name, 'zh-CN'); });
    else if (ui.sort === 'size') items.sort(function (a, b) { return b.size - a.size; });
    else items.sort(function (a, b) { return (a.dir + '/' + a.name).localeCompare(b.dir + '/' + b.name, 'zh-CN'); });

    return { items: items, showDir: showDir, isSearch: isSearch };
  }

  function resultsHtml(dir) {
    var info = computeListItems(dir);
    var q = ui.q.trim();
    var showFolders = !q && !ui.flat && ui.filter === 'all' && ui.sort === 'default';
    var subFolders = [];
    if (showFolders) {
      var prefix = dir ? dir + '/' : '';
      var seen = {};
      manifest().forEach(function (f) {
        var d = f.dir || '';
        if (dir ? d.indexOf(prefix) === 0 : true) {
          var rest = dir ? d.slice(prefix.length) : d;
          if (!rest) return;
          var top = rest.split('/')[0];
          var fullDir = prefix + top;
          if (!seen[fullDir]) {
            seen[fullDir] = 1;
            subFolders.push({ dir: fullDir, name: top });
          }
        }
      });
      subFolders.sort(function (a, b) { return a.name.localeCompare(b.name, 'zh-CN'); });
    }

    var h = '';
    if (subFolders.length) {
      var folders = collectFolders();
      h += '<div class="vt-subfolders">' + subFolders.map(function (s) {
        return '<a class="vt-folder-card" href="' + dirHref(s.dir) + '">' +
          icon('folder') +
          '<span><strong>' + esc(s.name) + '</strong><small>' + (folders.map[s.dir] || 0) + ' 个文件</small></span>' +
          icon('arrow', 'vt-folder-go') +
        '</a>';
      }).join('') + '</div>';
    }

    h += '<div class="vt-list-bar"><span>' +
      (info.isSearch ? '全站搜索「' + esc(q) + '」· 找到 ' + info.items.length + ' 个文件' : (ui.flat ? '全部文件 · 共 ' + info.items.length + ' 个' : '当前目录 ' + info.items.length + ' 个文件')) +
      '</span></div>';

    if (info.items.length) {
      h += '<div class="vt-file-list">' + info.items.map(function (f) { return fileRowHtml(f, info.showDir); }).join('') + '</div>';
    } else {
      h += '<div class="panel vt-empty">' + icon('folder') +
        '<h3>' + (q ? '没有匹配的文件' : '这个目录下还没有文件') + '</h3>' +
        '<p>' + (q ? '换个关键词试试，或者清空搜索框浏览目录。' : '文件存放在网站仓库的 <code>vault/</code> 目录中；放入新文件并重新生成索引、发布后就会出现在这里。') + '</p>' +
      '</div>';
    }
    return h;
  }

  function renderBrowser(dir) {
    /* 切换目录或从文件页返回时清空搜索与平铺开关 */
    if (currentTarget.kind !== 'dir' || currentTarget.dir !== dir) {
      ui.q = '';
      ui.flat = false;
    }
    var files = manifest();
    var totalBytes = files.reduce(function (s, f) { return s + (Number(f.size) || 0); }, 0);
    currentTarget = { kind: 'dir', dir: dir };
    var crumb = document.getElementById('crumb-page');
    if (crumb) crumb.textContent = dir ? ('文件库 / ' + dir.split('/').pop()) : '文件库';
    document.title = (dir ? dir + ' · ' : '') + '文件库 · 3500 词计划';

    var sideTitle = dir ? ('目录：' + dir) : '目录浏览';

    setViewHtml(
      '<div class="vt-page">' +
        '<div class="page-head vt-page-head">' +
          '<div><span class="eyebrow">Static Vault · 站内文件库</span><h1>文件库</h1>' +
          '<p>存放在网站仓库里的公开资料库 · 支持 Markdown 与 LaTeX 数学公式渲染 · 共 ' + files.length + ' 个文件（' + fmtSize(totalBytes) + '）</p></div>' +
          '<div class="page-head-side vt-head-side"><a class="btn btn-sm btn-ghost" href="#/home">' + icon('home') + '<span>回首页</span></a></div>' +
        '</div>' +

        '<div class="vt-toolbar panel">' +
          '<div class="vt-search-box">' + icon('search') +
            '<input type="search" id="vt-search" placeholder="搜索文件名、标题或简介（搜索全部目录）…" value="' + esc(ui.q) + '" aria-label="搜索文件" autocomplete="off">' +
          '</div>' +
          '<div class="vt-toolbar-right">' +
            '<div class="vt-filter-chips">' +
              [['all', '全部'], ['md', 'Markdown'], ['tex', 'LaTeX'], ['other', '其他']].map(function (x) {
                return '<button type="button" class="vt-chip' + (ui.filter === x[0] ? ' is-on' : '') + '" data-vt-filter="' + x[0] + '">' + x[1] + '</button>';
              }).join('') +
            '</div>' +
            '<select id="vt-sort" class="vt-sort" aria-label="排序方式">' +
              '<option value="default"' + (ui.sort === 'default' ? ' selected' : '') + '>默认排序</option>' +
              '<option value="time"' + (ui.sort === 'time' ? ' selected' : '') + '>最近更新</option>' +
              '<option value="name"' + (ui.sort === 'name' ? ' selected' : '') + '>按文件名</option>' +
              '<option value="size"' + (ui.sort === 'size' ? ' selected' : '') + '>按文件大小</option>' +
            '</select>' +
          '</div>' +
        '</div>' +

        '<div class="vt-layout">' +
          '<aside class="panel vt-sidebar">' +
            '<div class="vt-side-head">' + esc(sideTitle) + '</div>' +
            '<nav class="vt-dir-nav">' +
              '<a href="#/files" class="' + (!dir && !ui.flat ? 'is-on' : '') + '">' + icon('folder') + '<span>根目录</span><em>' + (collectFolders().map[''] || 0) + '</em></a>' +
              '<button type="button" data-vt-flat="1" class="vt-dir-btn' + (ui.flat ? ' is-on' : '') + '">' + icon('layers') + '<span>全部文件</span><em>' + files.length + '</em></button>' +
              (collectFolders().list.length ? '<div class="vt-side-sub">子目录</div>' : '') +
              collectFolders().list.map(function (d) {
                return '<a href="' + dirHref(d) + '" class="vt-dir-sub' + (dir === d ? ' is-on' : '') + '" style="padding-left:' + (12 + (d.split('/').length - 1) * 12) + 'px">' +
                  icon('folder') + '<span>' + esc(d.split('/').pop()) + '</span><em>' + collectFolders().map[d] + '</em></a>';
              }).join('') +
            '</nav>' +
            '<div class="vt-side-tip">' + (manifestUpdated() ? '索引更新：' + esc(manifestUpdated()) : '') + '<br>文件随网站部署更新，所有人可见。</div>' +
          '</aside>' +

          '<div class="vt-main-col">' +
            (ui.flat ? '<div class="vt-crumbs">' + icon('layers') + '<span>全部文件（平铺）</span><button type="button" class="vt-back-chip" data-vt-flat="0">按目录浏览</button></div>'
                     : folderCrumbsHtml(dir)) +
            '<div id="vt-results">' + resultsHtml(dir) + '</div>' +
          '</div>' +
        '</div>' +
      '</div>'
    );
    bindStaticEvents();
  }

  /* ---------------- 文件查看视图 ---------------- */

  function breadcrumbsForFile(f) {
    var h = '<div class="vt-crumbs"><a href="#/files">' + icon('folder') + '文件库</a>';
    if (f.dir) {
      var segs = f.dir.split('/').filter(Boolean), acc = [];
      segs.forEach(function (s) {
        acc.push(s);
        h += '<span class="vt-sep">/</span><a href="' + dirHref(acc.join('/')) + '">' + esc(s) + '</a>';
      });
    }
    h += '<span class="vt-sep">/</span><span class="is-current">' + esc(f.title || f.name) + '</span></div>';
    return h;
  }

  function tocHtml(bodyEl) {
    var heads = $$('h2, h3, h4', bodyEl);
    if (heads.length < 2) return '';
    var links = heads.map(function (h) {
      var tag = h.tagName.toLowerCase();
      /* 克隆后去掉 KaTeX 隐藏的 MathML 副本，避免目录文字把公式重复两遍 */
      var tmp = h.cloneNode(true);
      $$('.katex-mathml', tmp).forEach(function (el) { if (el.parentNode) el.parentNode.removeChild(el); });
      var label = String(tmp.textContent || '').replace(/\s+/g, ' ').trim();
      return '<button type="button" class="vt-toc-link is-' + tag + '" data-vt-scroll="' + esc(h.id) + '">' + esc(label) + '</button>';
    }).join('');
    return '<div class="vt-toc-card panel"><div class="vt-toc-title">本文目录</div>' + links + '</div>';
  }

  function renderDocContent(text, f) {
    var kind = fileKind(f);
    if (ui.mode === 'source' || kind === 'text') {
      var body = text;
      if ((f.ext || '') === 'json') {
        try { body = JSON.stringify(JSON.parse(text), null, 2); } catch (e) { /* keep raw */ }
      }
      return '<pre class="vt-source"><code>' + esc(body) + '</code></pre>';
    }
    if (kind === 'markdown') {
      return '<div class="md-body">' + renderMarkdown(text) + '</div>';
    }
    if (kind === 'tex') {
      return '<div class="md-body">' + renderMarkdown(texToMarkdown(text)) + '</div>';
    }
    return '<pre class="vt-source"><code>' + esc(text) + '</code></pre>';
  }

  function loadAndRenderDoc(file, seq) {
    var docArea = $('#vt-doc-body');
    if (!docArea) return;
    var kind = fileKind(file);

    if (kind === 'image') {
      docArea.innerHTML = '<div class="vt-image-box"><img src="' + rawUrl(file) + '" alt="' + esc(file.name) + '"></div>';
      return;
    }
    if (kind === 'pdf') {
      docArea.innerHTML = '<div class="vt-pdf-box"><iframe src="' + rawUrl(file) + '" title="' + esc(file.name) + '"></iframe>' +
        '<p class="vt-muted">若浏览器不支持内嵌 PDF 预览，请点右上角「原文件」或「下载」。</p></div>';
      return;
    }
    if (kind === 'binary') {
      docArea.innerHTML = '<div class="panel vt-empty">' + icon('download') + '<h3>二进制文件</h3>' +
        '<p>该文件格式不支持在线直接预览（大小 ' + fmtSize(file.size) + '），可点击右上角「原文件」或「下载」获取。</p></div>';
      return;
    }

    docArea.innerHTML = '<div class="vt-loading"><span class="vt-spinner"></span>正在加载文件内容…</div>';
    fetchText(file).then(function (text) {
      if (seq !== reqSeq) return; // 路由已切换，丢弃过期请求
      var box = $('#vt-doc-body');
      if (!box) return;
      box.innerHTML = renderDocContent(text, file);
      if (ui.mode !== 'source') {
        var mdRoot = box.querySelector('.md-body');
        if (mdRoot) enhanceDocBody(mdRoot, file);
      }
      var tocSlot = $('#vt-toc-slot');
      if (tocSlot && ui.mode !== 'source' && fileKind(file) !== 'text') {
        tocSlot.innerHTML = tocHtml(box);
      } else if (tocSlot) {
        tocSlot.innerHTML = '';
      }
    }).catch(function (err) {
      if (seq !== reqSeq) return;
      var box = $('#vt-doc-body');
      if (!box) return;
      box.innerHTML = '<div class="panel vt-empty">' + icon('x') + '<h3>文件内容加载失败</h3>' +
        '<p>' + esc(err && err.message ? err.message : '网络错误') + '</p>' +
        '<div class="vt-err-actions"><a class="btn btn-sm btn-primary" href="' + rawUrl(file) + '" target="_blank" rel="noopener">直接打开原文件</a>' +
        '<a class="btn btn-sm btn-ghost" href="' + dirHref(file.dir || '') + '">返回目录</a></div></div>';
    });
  }

  function renderViewer(file) {
    currentTarget = { kind: 'file', path: file.path };
    ui.mode = 'preview';
    ui.q = '';
    var kind = fileKind(file);
    var seq = ++reqSeq;
    var crumb = document.getElementById('crumb-page');
    if (crumb) crumb.textContent = '文件库 / ' + (file.title || file.name);
    document.title = (file.title || file.name) + ' · 文件库 · 3500 词计划';

    var showModeSwitch = kind === 'markdown' || kind === 'tex';
    var switchHtml = showModeSwitch
      ? '<div class="vt-mode-switch">' +
          '<button type="button" class="vt-mode-btn is-on" data-vt-mode="preview">' + (kind === 'markdown' ? 'Markdown 预览' : '公式预览') + '</button>' +
          '<button type="button" class="vt-mode-btn" data-vt-mode="source">' + (kind === 'markdown' ? 'Markdown 源码' : 'LaTeX 源码') + '</button>' +
        '</div>'
      : '';

    setViewHtml(
      '<div class="vt-page vt-viewer-page">' +
        breadcrumbsForFile(file) +
        '<div class="vt-doc-wrap"><div class="vt-doc-main"><div class="panel vt-doc-card">' +
          '<div class="vt-doc-head">' +
            '<div class="vt-doc-title-row">' +
              '<a class="btn btn-sm btn-ghost vt-back-btn" href="' + dirHref(file.dir || '') + '">' + icon('arrow') + '<span>返回目录</span></a>' +
              '<h1>' + esc(file.title || file.name) + '</h1>' +
            '</div>' +
            '<div class="vt-doc-meta-row">' +
              '<span class="vt-doc-meta">' + icon('file') + esc(file.name) + '</span>' +
              '<span class="vt-doc-meta">格式 ' + esc(kindLabel(file)) + '</span>' +
              '<span class="vt-doc-meta">大小 ' + fmtSize(file.size) + '</span>' +
              '<span class="vt-doc-meta">更新 ' + esc(file.mtime || '') + '</span>' +
            '</div>' +
            '<div class="vt-doc-actions">' +
              switchHtml +
              '<div class="vt-doc-btn-group">' +
                '<button type="button" class="btn btn-sm btn-ghost" data-vt-copylink="1">' + icon('clip') + '<span>复制链接</span></button>' +
                '<a class="btn btn-sm btn-ghost" href="' + rawUrl(file) + '" target="_blank" rel="noopener noreferrer">原文件</a>' +
                '<a class="btn btn-sm btn-primary" href="' + rawUrl(file) + '" download="' + esc(file.name) + '">' + icon('download') + '<span>下载</span></a>' +
              '</div>' +
            '</div>' +
          '</div>' +
          '<div id="vt-doc-body" class="vt-doc-body"></div>' +
        '</div></div><div id="vt-toc-slot" class="vt-toc-floating"></div></div>' +
      '</div>'
    );
    /* 把 TOC 放到正文右侧悬浮栏（CSS 在宽屏显示在右边，窄屏折叠显示在顶部） */
    bindStaticEvents();
    loadAndRenderDoc(file, seq);
  }

  /* ---------------- 事件绑定 ---------------- */

  function setViewHtml(html) {
    var view = document.getElementById('view');
    if (view) view.innerHTML = html;
  }

  function refreshResults() {
    var box = $('#vt-results');
    if (box && currentTarget.kind === 'dir') box.innerHTML = resultsHtml(currentTarget.dir || '');
  }

  function refreshModeButtons() {
    $$('.vt-mode-btn').forEach(function (b) {
      b.classList.toggle('is-on', b.getAttribute('data-vt-mode') === ui.mode);
    });
  }

  function copyText(str, okMsg) {
    function fallback() {
      var ta = document.createElement('textarea');
      ta.value = str;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); notify(okMsg); } catch (e) { notify('复制失败，请手动复制'); }
      if (ta.parentNode) ta.parentNode.removeChild(ta);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(str).then(function () { notify(okMsg); }, fallback);
    } else fallback();
  }

  function bindStaticEvents() {
    var view = document.getElementById('view');
    if (!view || view.getAttribute('data-vt-bound') === '1') return;
    view.setAttribute('data-vt-bound', '1');

    view.addEventListener('input', function (e) {
      if (location.hash.replace(/^#\/?/, '').split('/')[0] !== 'files') return;
      if (e.target && e.target.id === 'vt-search') {
        ui.q = e.target.value;
        refreshResults();
      }
    });

    view.addEventListener('change', function (e) {
      if (location.hash.replace(/^#\/?/, '').split('/')[0] !== 'files') return;
      if (e.target && e.target.id === 'vt-sort') {
        ui.sort = e.target.value;
        refreshResults();
      }
    });

    view.addEventListener('click', function (e) {
      if (location.hash.replace(/^#\/?/, '').split('/')[0] !== 'files') return;
      var el = e.target.closest ? e.target.closest('[data-vt-filter], [data-vt-flat], [data-vt-mode], [data-vt-copylink], [data-vt-copycode], [data-vt-scroll], [data-vt-anchor]') : null;
      if (!el) return;
      e.preventDefault();

      if (el.hasAttribute('data-vt-filter')) {
        ui.filter = el.getAttribute('data-vt-filter');
        $$('.vt-chip', view).forEach(function (c) { c.classList.toggle('is-on', c.getAttribute('data-vt-filter') === ui.filter); });
        refreshResults();
      } else if (el.hasAttribute('data-vt-flat')) {
        var flat = el.getAttribute('data-vt-flat') === '1';
        if (ui.flat !== flat) {
          ui.flat = flat;
          if (currentTarget.kind === 'dir') renderBrowser(currentTarget.dir || '');
        }
      } else if (el.hasAttribute('data-vt-mode')) {
        ui.mode = el.getAttribute('data-vt-mode');
        refreshModeButtons();
        var f = currentTarget && currentTarget.kind === 'file' ? byPath(currentTarget.path) : null;
        if (f) {
          var tocSlot = $('#vt-toc-slot');
          if (tocSlot && ui.mode === 'source') tocSlot.innerHTML = '';
          loadAndRenderDoc(f, ++reqSeq);
        }
      } else if (el.hasAttribute('data-vt-copylink')) {
        copyText(location.href.split('#')[0] + viewerHref(currentTarget.path), '链接已复制到剪贴板');
      } else if (el.hasAttribute('data-vt-copycode')) {
        var pre = el.parentNode;
        var codeEl = pre && pre.querySelector('code');
        if (codeEl) copyText(codeEl.textContent || '', '代码已复制');
      } else if (el.hasAttribute('data-vt-scroll')) {
        var t = document.getElementById(el.getAttribute('data-vt-scroll'));
        if (t) t.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else if (el.hasAttribute('data-vt-anchor')) {
        var target = document.getElementById(el.getAttribute('data-vt-anchor'));
        if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });
  }

  /* ---------------- 路由入口 ---------------- */

  window.VaultPage = {
    render: function (params) {
      ++reqSeq;
      var rel = (params || []).map(function (s) { return s; }).join('/');
      var file = byPath(rel);
      if (file) {
        renderViewer(file);
      } else {
        /* 参数作为目录路径 */
        if (rel) {
          /* 支持目录下钻，但不允许跳出 vault 根目录 */
          var clean = normalizeRel(rel);
          renderBrowser(clean);
        } else {
          renderBrowser('');
        }
      }
    }
  };
})();

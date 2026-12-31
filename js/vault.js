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
  var vp = null; // 当前文件的虚拟滚动实例
  var pendingResumePath = null; // 从文件列表点「继续上次」直达上次位置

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
  function enhanceDocBody(root, file, presetHeadingIds) {
    var baseDir = file.dir || '';
    function resolveLink(href) {
      var clean = href.split('#')[0];
      if (clean.indexOf('vault/') === 0) clean = clean.slice(6);
      var decoded = clean;
      try { decoded = decodeURIComponent(clean); } catch (err) { /* keep raw */ }
      return normalizeRel((baseDir ? baseDir + '/' : '') + decoded);
    }

    $$('h1, h2, h3, h4', root).forEach(function (h, i) {
      h.id = (presetHeadingIds && presetHeadingIds[i]) ? presetHeadingIds[i] : ('vt-local-h-' + i);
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
    var store = readStore();
    var pos = store.pos[f.path];
    var marks = (store.marks[f.path] || []).length;
    var pct = pos ? Math.max(0, Math.min(100, Math.round(pos.pct || 0))) : 0;
    var progHtml = (pos && pct > 0)
      ? '<span class="vt-row-progress" title="上次阅读到 ' + pct + '%">' +
          '<span class="vt-row-pbar"><i style="width:' + pct + '%"></i></span>' +
          '<span class="vt-resume-chip" data-vt-resume-chip="1" title="直接跳到上次阅读位置">继续上次 · ' + pct + '%</span></span>'
      : '';
    return '<a class="vt-file-row" href="' + viewerHref(f.path) + '">' +
      '<span class="vt-file-ico ' + tagCls + '">' + icon(kind === 'markdown' ? 'file-text' : kind === 'tex' ? 'sigma' : 'file') + '</span>' +
      '<span class="vt-file-main">' +
        '<strong>' + (marks ? '<span class="vt-bm-flag" title="含 ' + marks + ' 个书签">书签' + marks + '</span>' : '') + esc(f.title || f.name) + '</strong>' +
        '<span class="vt-file-meta">' + esc(f.name) + (showDir && f.dir ? ' · 目录：' + esc(f.dir) : '') + '</span>' +
        (f.excerpt ? '<span class="vt-file-excerpt">' + esc(f.excerpt) + '</span>' : '') +
        progHtml +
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
    if (vp) { saveCurrentPosition(true); destroyVp(); }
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

  /* ---------------- 阅读位置与书签存储（独立于学习存档） ---------------- */

  var READ_KEY = 'vocab3500.vault.read.v1';
  var readCache = null;

  function readStore() {
    if (readCache) return readCache;
    var def = { pos: {}, marks: {} };
    try {
      var raw = localStorage.getItem(READ_KEY);
      if (raw) {
        var d = JSON.parse(raw);
        if (d && typeof d === 'object') {
          if (d.pos && typeof d.pos === 'object') def.pos = d.pos;
          if (d.marks && typeof d.marks === 'object') def.marks = d.marks;
        }
      }
    } catch (e) { /* ignore */ }
    readCache = def;
    return readCache;
  }

  function writeStore() {
    try { localStorage.setItem(READ_KEY, JSON.stringify(readStore())); } catch (e) { /* quota */ }
  }

  function bookmarkIconSvg() {
    return '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 3.5h11v17l-5.5-3.8-5.5 3.8z"/></svg>';
  }

  function clockIconSvg() {
    return '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>';
  }

  /* ---------------- Markdown 顶层块切分（不切断代码围栏与数学块） ---------------- */

  function splitBlocksByLine(src, baseLineOffset) {
    var lines = String(src || '').replace(/\r\n?/g, '\n').split('\n');
    var blocks = [], cur = [], inFence = false, fenceCh = '', fenceLen = 0, inMath = false, curStart = 0;

    function flush(endIdx) {
      if (!cur.length) return;
      var text = cur.join('\n');
      if (text.trim()) blocks.push({ text: text, lines: cur.length, startLine: curStart, endLine: endIdx });
      cur = [];
    }

    for (var i = 0; i < lines.length; i++) {
      var line = lines[i], t = line.replace(/^\s+/, '');
      if (inFence) {
        cur.push(line);
        if (t.charAt(0) === fenceCh) {
          var run = 0;
          while (run < t.length && t.charAt(run) === fenceCh) run++;
          if (run >= fenceLen) { inFence = false; flush(baseLineOffset + i + 1); }
        }
        continue;
      }
      if (t.indexOf('```') === 0 || t.indexOf('~~~') === 0) {
        flush(baseLineOffset + i);
        fenceCh = t.charAt(0); fenceLen = 0;
        while (fenceLen < t.length && t.charAt(fenceLen) === fenceCh) fenceLen++;
        inFence = true;
        curStart = baseLineOffset + i;
        cur.push(line);
        continue;
      }
      if (inMath) {
        cur.push(line);
        if (line.indexOf('$$') >= 0) { inMath = false; flush(baseLineOffset + i + 1); }
        continue;
      }
      if (t.indexOf('$$') === 0) {
        flush(baseLineOffset + i);
        curStart = baseLineOffset + i;
        var cnt = line.split('$$').length - 1;
        cur.push(line);
        if (cnt % 2 === 1) { inMath = true; continue; }
        flush(baseLineOffset + i + 1);
        continue;
      }
      if (!line.trim()) { flush(baseLineOffset + i); continue; }
      if (!cur.length) curStart = baseLineOffset + i;
      cur.push(line);
    }
    flush(baseLineOffset + lines.length);
    return blocks;
  }

  function cleanHeadingLabel(raw) {
    return String(raw || '')
      .replace(/\$([^$]+)\$/g, '$1')
      .replace(/[*_`~]+/g, '')
      .replace(/\s+#+\s*$/, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function buildChunks(src, isPlain) {
    var maxChars = 2000;
    var blocks = splitBlocksByLine(src, 0);
    var chunks = [], cur = [], chars = 0, lineCount = 0;

    function flush() {
      if (!cur.length) return;
      var txt = cur.map(function (b) { return b.text; }).join('\n\n');
      var lc = 0;
      cur.forEach(function (b) { lc += b.lines; });
      chunks.push({
        src: txt, lines: lc, blocksCount: cur.length,
        startLine: cur[0].startLine, endLine: cur[cur.length - 1].endLine,
        height: 0, rendered: false, headingIds: []
      });
      cur = []; chars = 0; lineCount = 0;
    }

    for (var i = 0; i < blocks.length; i++) {
      var b = blocks[i];
      var isTopHead = /^ {0,3}#{1,2}\s/.test(b.text);
      if (cur.length && (chars >= maxChars || lineCount >= 95 || (isTopHead && chars > 1400))) flush();
      cur.push(b); chars += b.text.length + 2; lineCount += b.lines;
    }
    flush();
    if (!chunks.length) chunks.push({ src: '', lines: 1, blocksCount: 0, startLine: 0, endLine: 0, height: 80, rendered: false, headingIds: [] });

    /* 预扫描源码标题：TOC 与书签不依赖是否已渲染 */
    var rawLines = String(src || '').replace(/\r\n?/g, '\n').split('\n');
    var rawHeads = [], inCode = false, fenceCh2 = '', flen2 = 0;
    for (var li = 0; li < rawLines.length; li++) {
      var rl = rawLines[li], rt = rl.replace(/^\s+/, '');
      if (inCode) {
        if (rt.charAt(0) === fenceCh2) {
          var rr = 0;
          while (rr < rt.length && rt.charAt(rr) === fenceCh2) rr++;
          if (rr >= flen2) inCode = false;
        }
        continue;
      }
      if (rt.indexOf('```') === 0 || rt.indexOf('~~~') === 0) {
        inCode = true; fenceCh2 = rt.charAt(0); flen2 = 0;
        while (flen2 < rt.length && rt.charAt(flen2) === fenceCh2) flen2++;
        continue;
      }
      var hm = rl.match(/^ {0,3}(#{1,4})[ \t]+(.+?)\s*$/);
      if (hm) rawHeads.push({ line: li, level: hm[1].length, text: cleanHeadingLabel(hm[2]) });
    }

    var headings = [], hCursor = 0;
    chunks.forEach(function (c, ci) {
      var width = (typeof window !== 'undefined' ? Math.min(window.innerWidth - 90, 760) : 700) || 700;
      var cpl = Math.max(20, Math.floor(width / 15));
      var estLines = 0;
      c.src.split('\n').forEach(function (l) { estLines += Math.max(1, Math.ceil(l.length / cpl)); });
      c.height = Math.max(90, estLines * 28 + (isPlain ? 20 : c.blocksCount * 7));
      while (hCursor < rawHeads.length && rawHeads[hCursor].line >= c.startLine && rawHeads[hCursor].line < c.endLine) {
        var rh = rawHeads[hCursor];
        var globalIdx = headings.length;
        var hid = 'vt-h-' + globalIdx;
        headings.push({ globalIdx: globalIdx, id: hid, ci: ci, level: rh.level, text: rh.text });
        c.headingIds.push(hid);
        hCursor++;
      }
    });
    return { chunks: chunks, headings: headings };
  }

  function tocHtmlFromMeta(heads) {
    var list = heads.filter(function (h) { return h.level >= 2; });
    if (list.length < 2) list = heads.slice();
    if (!list.length) return '';
    var links = list.map(function (h) {
      return '<button type="button" class="vt-toc-link is-h' + h.level + '" data-vt-jump-toc="' + h.globalIdx + '">' + esc(h.text || '（无标题）') + '</button>';
    }).join('');
    return '<div class="vt-toc-card panel"><div class="vt-toc-title">本文目录 · ' + list.length + '</div>' + links + '</div>';
  }

  /* ---------------- 自适应速度的流式虚拟渲染引擎 ---------------- */

  /* 绕过全局 CSS scroll-behavior: smooth 做瞬时滚动，避免连续滚动指令互相打断 */
  function instantScrollToY(y) {
    var de = document.documentElement;
    var prev = de.style.scrollBehavior;
    de.style.scrollBehavior = 'auto';
    try { window.scrollTo(0, y); } catch (e) { try { window.scrollTo({ top: y, behavior: 'instant' }); } catch (e2) {} }
    de.style.scrollBehavior = prev;
  }

  function instantScrollByY(dy) {
    if (!dy) return;
    var de = document.documentElement;
    var prev = de.style.scrollBehavior;
    de.style.scrollBehavior = 'auto';
    try { window.scrollBy(0, dy); } catch (e) {}
    de.style.scrollBehavior = prev;
  }

  function recomputeStarts(v) {
    var acc = 0;
    for (var i = 0; i < v.chunks.length; i++) {
      v.starts[i] = acc;
      acc += v.heights[i];
    }
    v.totalH = acc;
  }

  function flowPageTop(v) {
    if (!v || !v.flowEl) return 0;
    var r = v.flowEl.getBoundingClientRect();
    return r.top + (window.scrollY || window.pageYOffset || 0);
  }

  function findSlotIndex(v, posPx) {
    /* 找最大的 i 使得 starts[i] <= posPx */
    var lo = 0, hi = v.starts.length - 1, ans = 0;
    while (lo <= hi) {
      var mid = (lo + hi) >> 1;
      if (v.starts[mid] <= posPx) { ans = mid; lo = mid + 1; } else hi = mid - 1;
    }
    return ans;
  }

  function renderOneChunk(v, i) {
    if (i < 0 || i >= v.chunks.length) return;
    var c = v.chunks[i], slot = v.slots[i];
    if (!slot || c.rendered) return;
    var oldH = v.heights[i];
    var html;

    if (v.isSource || v.plain) {
      html = '<pre class="vt-source vp-chunk-src">' + esc(c.src) + '</pre>';
    } else {
      html = '<div class="md-body">' + renderMarkdown(c.src) + '</div>';
    }

    slot.style.height = 'auto';
    slot.innerHTML = html;
    var rootEl = slot.firstElementChild;
    if (rootEl && rootEl.classList.contains('md-body')) {
      enhanceDocBody(rootEl, v.file, c.headingIds);
      var imgs = rootEl.querySelectorAll('img');
      for (var k = 0; k < imgs.length; k++) {
        imgs[k].addEventListener('load', function () { scheduleVpMeasure(i); }, false);
      }
    }
    var newH = slot.offsetHeight || oldH;
    slot.style.height = newH + 'px'; // 锁定像素高度，避免滚动时高度抖动
    v.heights[i] = newH;
    c.rendered = true;
    v.renderedSet.add(i);

    var dh = newH - oldH;
    if (Math.abs(dh) > 0.5) {
      recomputeStarts(v);
      if (!v.suppressAnchor) {
        var slotTop = flowPageTop(v) + v.starts[i];
        var anchorY = (window.scrollY || 0) + 120;
        if (slotTop < anchorY - 4) {
          instantScrollByY(dh);
          v.lastY += dh;
        }
      }
    }
  }

  function scheduleVpMeasure(i) {
    if (!vp || !vp.slots[i]) return;
    var v = vp, slot = v.slots[i];
    if (!v.chunks[i].rendered || !slot.firstChild) return;
    slot.style.height = 'auto';
    var newH = slot.offsetHeight || v.heights[i];
    slot.style.height = newH + 'px';
    var dh = newH - v.heights[i];
    v.heights[i] = newH;
    recomputeStarts(v);
    if (Math.abs(dh) > 0.5 && !v.suppressAnchor) {
      var slotTop = flowPageTop(v) + v.starts[i];
      if (slotTop < (window.scrollY || 0) + 110) {
        instantScrollByY(dh);
        v.lastY += dh;
      }
    }
    scheduleVpFrame(v);
  }

  function unmountChunk(v, i) {
    var c = v.chunks[i], slot = v.slots[i];
    if (!slot || !c.rendered) return;
    /* 先锁定当前实测高度再清空内容，高度不变 → 零跳动 */
    slot.style.height = v.heights[i] + 'px';
    slot.innerHTML = '';
    c.rendered = false;
    v.renderedSet.delete(i);
  }

  function computeCurrentPos(v) {
    if (!v || !v.flowEl) return null;
    var y = window.scrollY || window.pageYOffset || 0;
    var fTop = flowPageTop(v);
    var anchor = Math.max(0, y + 115 - fTop);
    var ci = findSlotIndex(v, anchor);
    var h = v.heights[ci] || 1;
    var ratio = Math.max(0, Math.min(1, (anchor - v.starts[ci]) / h));
    var maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    var pct = Math.max(0, Math.min(100, (y / maxScroll) * 100));
    var label = '';
    for (var k = 0; k < v.headings.length; k++) {
      var hd = v.headings[k];
      if (hd.ci < ci) label = hd.text;
      else break;
    }
    if (!label) label = '第 ' + (ci + 1) + ' 段附近';
    return { ci: ci, ratio: ratio, pct: pct, label: label };
  }

  function updateRenderCount(v) {
    var stat = document.getElementById('vp-stat');
    if (stat) stat.textContent = '挂载 ' + v.renderedSet.size + '/' + v.chunks.length + ' 段' + (v.speedTag || '');
  }

  function updateReadbarUI(v, cur) {
    if (!v || !cur) return;
    var pctTxt = Math.round(cur.pct) + '%';
    var pctEl = document.getElementById('vp-pct');
    if (pctEl && pctEl.textContent !== pctTxt) pctEl.textContent = pctTxt;
    var bar = document.getElementById('vp-bar');
    if (bar) bar.style.width = pctTxt;

    var lastBtn = document.getElementById('vp-last-btn');
    if (lastBtn && v.sessionLast) {
      var diff = Math.abs((v.sessionLast.pct || 0) - cur.pct);
      lastBtn.classList.toggle('is-near', diff < 2.5);
    }
  }

  function saveCurrentPosition(force) {
    if (!vp || !vp.flowEl || !document.documentElement.contains(vp.flowEl)) return;
    /* force 只跳过节流间隔，仍要求用户真正滚动/跳转/加过书签，防止刚进页面就覆盖上次进度 */
    if (!vp.userEngaged) return;
    var now = Date.now();
    if (!force && now - (vp.lastSaveT || 0) < 450) return;
    vp.lastSaveT = now;
    var cur = computeCurrentPos(vp);
    if (!cur) return;
    var st = readStore();
    st.pos[vp.file.path] = { ci: cur.ci, ratio: cur.ratio, pct: Math.round(cur.pct), updatedAt: new Date().toISOString(), label: cur.label };
    writeStore();
  }

  function destroyVp() {
    if (!vp) return;
    if (vp.rafId) cancelAnimationFrame(vp.rafId);
    vp.dead = true;
    vp = null;
  }

  function scheduleVpFrame(v) {
    v = v || vp;
    if (!v || v.dead || v.rafId) return;
    v.rafId = requestAnimationFrame(function () {
      v.rafId = 0;
      processVpFrame(v);
    });
  }

  function processVpFrame(v) {
    if (!v || v.dead) return;
    if (!document.documentElement.contains(v.flowEl)) { destroyVp(); return; }

    var y = window.scrollY || window.pageYOffset || 0;
    var now = (window.performance && performance.now) ? performance.now() : Date.now();
    var dt = Math.max(1, now - v.lastT);
    var dy = y - v.lastY;
    if (!v.suppressAnchor) {
      var instVel = dy / dt;
      v.vel = v.vel * 0.65 + instVel * 0.35;
    }
    v.lastY = y;
    v.lastT = now;
    if (Math.abs(dy) > 1) v.userEngaged = true;

    var absVel = Math.abs(v.vel);
    var dir = v.vel >= 0 ? 1 : -1;
    var vh = window.innerHeight || 800;

    /* 按滑动速度动态调整预渲染窗口与帧预算 */
    var abovePx, belowPx, budgetMs, maxPerFrame, speedTag;
    if (absVel < 0.55) {
      abovePx = vh * 2.6; belowPx = vh * 3.4; budgetMs = 11; maxPerFrame = 7; speedTag = '';
    } else if (absVel < 2.2) {
      abovePx = vh * 1.3; belowPx = vh * 1.9; budgetMs = 8; maxPerFrame = 4; speedTag = '';
    } else {
      abovePx = vh * 0.45; belowPx = vh * 0.65; budgetMs = 4.5; maxPerFrame = 2; speedTag = ' · 快滑';
    }
    v.speedTag = speedTag;

    var fTop = flowPageTop(v);
    var viewTop = y - fTop;
    var viewBottom = viewTop + vh;

    var firstInWin = findSlotIndex(v, Math.max(0, viewTop - abovePx));
    var lastInWin = findSlotIndex(v, Math.max(0, viewBottom + belowPx));

    /* 渲染优先级：当前视口内优先，其次沿运动方向扩展，再反向 */
    var order = [];
    for (var k = firstInWin; k <= lastInWin; k++) if (!v.chunks[k].rendered) order.push(k);
    var readIdx = findSlotIndex(v, Math.max(0, viewTop + vh * 0.35));
    order.sort(function (a, b) {
      var inA = (v.starts[a] + v.heights[a] > viewTop && v.starts[a] < viewBottom) ? 0 : 1;
      var inB = (v.starts[b] + v.heights[b] > viewTop && v.starts[b] < viewBottom) ? 0 : 1;
      if (inA !== inB) return inA - inB;
      return Math.abs(a - readIdx) - Math.abs(b - readIdx);
    });

    var tStart = (window.performance && performance.now) ? performance.now() : Date.now();
    for (var vi = 0; vi < order.length; vi++) {
      renderOneChunk(v, order[vi]);
      var elapsed = ((window.performance && performance.now) ? performance.now() : Date.now()) - tStart;
      if (elapsed >= budgetMs || (vi + 1) >= maxPerFrame) break;
    }

    /* 卸载窗口外的已渲染块（只遍历已挂载集合，O(已挂载数)） */
    var unmountBudget = 50;
    var toUnmount = [];
    v.renderedSet.forEach(function (ci) {
      if (ci < firstInWin || ci > lastInWin) toUnmount.push(ci);
    });
    for (var u = 0; u < toUnmount.length && u < unmountBudget; u++) unmountChunk(v, toUnmount[u]);

    /* 计算是否有窗口内未渲染块需要下一帧继续 */
    var missingInWin = false;
    for (var m = firstInWin; m <= lastInWin; m++) {
      if (!v.chunks[m].rendered) { missingInWin = true; break; }
    }

    updateRenderCount(v);
    var cur = computeCurrentPos(v);
    if (cur) updateReadbarUI(v, cur);
    saveCurrentPosition(false);

    if (missingInWin || absVel > 0.02) scheduleVpFrame(v);
  }

  function startVpListeners() {
    if (window.__vpGlobalBound) return;
    window.__vpGlobalBound = true;
    window.addEventListener('scroll', function () {
      if (!vp) return;
      if (!document.documentElement.contains(vp.flowEl)) { destroyVp(); return; }
      scheduleVpFrame(vp);
    }, { passive: true });
    window.addEventListener('resize', function () { if (vp) scheduleVpFrame(vp); }, { passive: true });
    window.addEventListener('wheel', function () { if (vp) { vp.jumpToken++; vp.vel = 0; } }, { passive: true });
    window.addEventListener('touchmove', function () { if (vp) { vp.jumpToken++; vp.vel = 0; } }, { passive: true });
    window.addEventListener('pagehide', function () { if (vp) saveCurrentPosition(true); });
    window.addEventListener('hashchange', function () {
      if (!vp) return;
      saveCurrentPosition(true);
      var h = location.hash || '';
      if (h.indexOf('#/files/') !== 0) destroyVp();
    });
  }

  function vpJumpTo(ci, ratio, labelText, silentNotify) {
    if (!vp || !vp.flowEl) return;
    var v = vp;
    var tok = ++v.jumpToken;
    v.vel = 0;
    ci = Math.max(0, Math.min(v.chunks.length - 1, ci || 0));
    ratio = Math.max(0, Math.min(1, ratio == null ? 0 : ratio));
    v.userEngaged = true;

    function alignOnce() {
      if (vp !== v || v.jumpToken !== tok || !document.documentElement.contains(v.flowEl)) return;
      v.suppressAnchor = true;
      renderOneChunk(v, ci);
      recomputeStarts(v);
      var targetY = flowPageTop(v) + v.starts[ci] + v.heights[ci] * ratio - 112;
      instantScrollToY(Math.max(0, targetY));
      v.lastY = window.scrollY;
      /* 把落点附近的块立即渲染出来，避免跳过去看到空占位 */
      for (var d = 0; d <= 3; d++) {
        renderOneChunk(v, ci + d);
        renderOneChunk(v, ci - d);
      }
      recomputeStarts(v);
      var targetY2 = flowPageTop(v) + v.starts[ci] + v.heights[ci] * ratio - 112;
      instantScrollToY(Math.max(0, targetY2));
      v.lastY = window.scrollY;
      v.suppressAnchor = false;
      updateRenderCount(v);
      var cur = computeCurrentPos(v);
      if (cur) updateReadbarUI(v, cur);
      scheduleVpFrame(v);
    }
    alignOnce();
    setTimeout(alignOnce, 60);
    setTimeout(alignOnce, 220);
    if (labelText && !silentNotify) notify('已跳转到：' + labelText);
  }

  function vpJumpToHeading(globalIdx, silentNotify) {
    if (!vp) return;
    var h = vp.headings[globalIdx];
    if (!h) return;
    var v = vp;
    v.jumpToken = (v.jumpToken || 0) + 1;
    v.vel = 0;
    v.userEngaged = true;
    v.suppressAnchor = true;
    renderOneChunk(v, h.ci);
    v.suppressAnchor = false;
    recomputeStarts(v);
    var el = document.getElementById(h.id);
    if (el) {
      v.suppressAnchor = true;
      instantScrollToY(el.getBoundingClientRect().top + (window.scrollY || 0) - 88);
      v.lastY = window.scrollY;
      v.suppressAnchor = false;
      for (var i = Math.max(0, h.ci - 2); i <= Math.min(v.chunks.length - 1, h.ci + 3); i++) renderOneChunk(v, i);
    } else {
      vpJumpTo(h.ci, 0, null, true);
    }
    updateRenderCount(v);
    scheduleVpFrame(v);
    if (!silentNotify) notify('已跳转到标题');
  }

  /* ---------------- 书签操作 ---------------- */

  function addBookmarkHere() {
    if (!vp) return;
    vp.userEngaged = true;
    var cur = computeCurrentPos(vp);
    if (!cur) return;
    var st = readStore();
    var arr = st.marks[vp.file.path] || (st.marks[vp.file.path] = []);
    var id = 'bm' + Date.now().toString(36) + Math.floor(Math.random() * 1000).toString(36);
    var label = cur.label;
    if (!label || label.length < 2) {
      label = vp.chunks[cur.ci].src.replace(/[#*$`>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 28) || ('位置 ' + Math.round(cur.pct) + '%');
    }
    arr.push({ id: id, label: label.slice(0, 46), ci: cur.ci, ratio: cur.ratio, pct: Math.round(cur.pct), time: new Date().toISOString() });
    writeStore();
    renderMarksPanel();
    updateMarksCount();
    notify('已加入书签：' + label.slice(0, 20));
  }

  function deleteBookmark(id) {
    if (!vp) return;
    var st = readStore();
    var arr = st.marks[vp.file.path] || [];
    st.marks[vp.file.path] = arr.filter(function (m) { return m.id !== id; });
    writeStore();
    renderMarksPanel();
    updateMarksCount();
  }

  function updateMarksCount() {
    var n = (vp && readStore().marks[vp.file.path]) ? readStore().marks[vp.file.path].length : 0;
    var el = document.getElementById('vp-marks-count');
    if (el) el.textContent = n;
    var btn = document.querySelector('[data-vt-toggle-marks]');
    if (btn) btn.classList.toggle('has-marks', n > 0);
  }

  function renderMarksPanel() {
    var box = document.getElementById('vp-marks-panel');
    if (!box || !vp) return;
    var arr = (readStore().marks[vp.file.path] || []).slice();
    arr.sort(function (a, b) { return a.ci - b.ci || a.ratio - b.ratio; });
    if (!arr.length) {
      box.innerHTML = '<div class="vt-marks-empty">还没有书签。看到重点时点上方「加书签」即可收藏当前位置（快捷键 B）。</div>';
      return;
    }
    box.innerHTML = arr.map(function (m) {
      var tstr = m.time ? String(m.time).slice(5, 16).replace('T', ' ') : '';
      return '<div class="vt-mark-item">' +
        '<button type="button" class="vt-mark-jump" data-vt-jump-mark="' + esc(m.id) + '">' +
          bookmarkIconSvg() +
          '<span class="vt-mark-main"><strong>' + esc(m.label) + '</strong><small>' + esc(tstr) + ' · 位置 ' + Math.round(m.pct || 0) + '%</small></span>' +
        '</button>' +
        '<button type="button" class="vt-mark-del" data-vt-del-mark="' + esc(m.id) + '" aria-label="删除此书签" title="删除书签">×</button>' +
      '</div>';
    }).join('');
  }

  /* ---------------- 文档加载与查看页 ---------------- */

  function loadAndRenderDoc(file, seq, keepPos) {
    var docArea = $('#vt-doc-body');
    if (!docArea) return;
    destroyVp();
    var kind = fileKind(file);
    var tocEmptySlot = document.getElementById('vt-toc-slot');

    if (kind === 'image' || kind === 'pdf' || kind === 'binary') {
      if (tocEmptySlot) tocEmptySlot.innerHTML = '';
      var rbBar = document.getElementById('vp-readbar');
      if (rbBar) rbBar.style.display = 'none';
      if (kind === 'image') {
        docArea.innerHTML = '<div class="vt-image-box"><img src="' + rawUrl(file) + '" alt="' + esc(file.name) + '"></div>';
      } else if (kind === 'pdf') {
        docArea.innerHTML = '<div class="vt-pdf-box"><iframe src="' + rawUrl(file) + '" title="' + esc(file.name) + '"></iframe>' +
          '<p class="vt-muted">若浏览器不支持内嵌 PDF 预览，请点右上角「原文件」或「下载」。</p></div>';
      } else {
        docArea.innerHTML = '<div class="panel vt-empty">' + icon('download') + '<h3>二进制文件</h3>' +
          '<p>该文件格式不支持在线直接预览（大小 ' + fmtSize(file.size) + '），可点击右上角「原文件」或「下载」获取。</p></div>';
      }
      return;
    }

    docArea.innerHTML = '<div class="vt-loading"><span class="vt-spinner"></span>正在加载文件并分段…</div>';
    fetchText(file).then(function (rawText) {
      if (seq !== reqSeq || currentTarget.path !== file.path) return;
      var box = document.getElementById('vt-doc-body');
      if (!box) return;

      var isPlain = ui.mode === 'source' || kind === 'text';
      var src = rawText;
      if (isPlain && (file.ext || '') === 'json') {
        try { src = JSON.stringify(JSON.parse(rawText), null, 2); } catch (e) { /* raw */ }
      } else if (!isPlain && kind === 'tex') {
        src = texToMarkdown(rawText);
      }

      var built = buildChunks(src, isPlain);
      var chunks = built.chunks, headings = built.headings;
      var st = readStore();
      var sessionLast = st.pos[file.path] ? JSON.parse(JSON.stringify(st.pos[file.path])) : null;

      box.innerHTML = '<div id="vp-flow" class="vp-flow"></div>';
      var flowEl = box.querySelector('#vp-flow');
      var slots = [], heights = [], starts = [];
      chunks.forEach(function (c, i) {
        var slot = document.createElement('div');
        slot.className = 'vp-slot' + (isPlain ? ' is-src' : '');
        slot.setAttribute('data-ci', i);
        slot.style.height = c.height + 'px';
        flowEl.appendChild(slot);
        slots.push(slot);
        heights.push(c.height);
        starts.push(0);
      });

      vp = {
        file: file, isSource: ui.mode === 'source', plain: isPlain,
        flowEl: flowEl, chunks: chunks, slots: slots, heights: heights, starts: starts,
        headings: headings, sessionLast: sessionLast, renderedSet: new Set(),
        vel: 0, speedTag: '', lastY: window.scrollY || 0,
        lastT: (window.performance && performance.now) ? performance.now() : Date.now(),
        rafId: 0, dead: false, userEngaged: false, lastSaveT: 0, suppressAnchor: false, jumpToken: 0
      };
      recomputeStarts(vp);

      /* 先同步渲染首屏前 2 段，打开即有内容；其余交给帧调度 */
      vp.suppressAnchor = true;
      renderOneChunk(vp, 0);
      if (chunks.length > 1) renderOneChunk(vp, 1);
      vp.suppressAnchor = false;
      recomputeStarts(vp);

      var tocTarget = document.getElementById('vt-toc-slot');
      if (tocTarget) {
        tocTarget.innerHTML = (!isPlain && headings.length >= 2) ? tocHtmlFromMeta(headings) : '';
      }

      var lastBtn = document.getElementById('vp-last-btn');
      if (lastBtn) {
        if (sessionLast && sessionLast.ci != null) {
          var pctLast = sessionLast.pct != null ? sessionLast.pct : 0;
          lastBtn.innerHTML = clockIconSvg() + '<span>上次阅读 · ' + Math.round(pctLast) + '%</span>';
          lastBtn.style.display = '';
          lastBtn.title = '跳回上一次阅读本文时记录的位置' + (sessionLast.label ? ('（' + sessionLast.label + '）') : '');
        } else {
          lastBtn.style.display = 'none';
        }
      }
      updateMarksCount();
      renderMarksPanel();
      var initialPos = computeCurrentPos(vp);
      if (initialPos) updateReadbarUI(vp, initialPos);
      updateRenderCount(vp);

      startVpListeners();
      scheduleVpFrame(vp);

      if (keepPos) {
        vpJumpTo(Math.min(keepPos.ci || 0, chunks.length - 1), keepPos.ratio || 0, null, true);
      } else if (pendingResumePath === file.path) {
        pendingResumePath = null;
        if (sessionLast && sessionLast.ci != null) vpJumpTo(sessionLast.ci, sessionLast.ratio || 0, null, true);
      }
      pendingResumePath = null;
    }).catch(function (err) {
      if (seq !== reqSeq) return;
      var box3 = document.getElementById('vt-doc-body');
      if (box3) box3.innerHTML = '<div class="panel vt-empty">' + icon('x') + '<h3>文件内容加载失败</h3>' +
        '<p>' + esc(err && err.message ? err.message : '网络错误') + '</p>' +
        '<div class="vt-err-actions"><a class="btn btn-sm btn-primary" href="' + rawUrl(file) + '" target="_blank" rel="noopener">直接打开原文件</a>' +
        '<a class="btn btn-sm btn-ghost" href="' + dirHref(file.dir || '') + '">返回目录</a></div></div>';
    });
  }

  function renderViewer(file) {
    if (vp) { saveCurrentPosition(true); destroyVp(); }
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

    var readbarHtml = (kind === 'image' || kind === 'pdf' || kind === 'binary') ? '' :
      '<div class="vt-readbar" id="vp-readbar">' +
        '<div class="vt-rb-left">' +
          '<span class="vt-rb-icon">' + bookmarkIconSvg() + '</span>' +
          '<span class="vt-rb-pct" id="vp-pct">0%</span>' +
          '<span class="vt-rb-track"><i id="vp-bar" style="width:0%"></i></span>' +
          '<span class="vt-rb-stat" id="vp-stat">分段加载中…</span>' +
        '</div>' +
        '<div class="vt-rb-right">' +
          '<button type="button" class="vt-rb-btn vt-rb-last" id="vp-last-btn" data-vt-jump-last="1" style="display:none"></button>' +
          '<button type="button" class="vt-rb-btn" data-vt-add-mark="1" title="收藏当前阅读位置（快捷键 B）">' + bookmarkIconSvg() + '<span>加书签</span></button>' +
          '<button type="button" class="vt-rb-btn" data-vt-toggle-marks="1" aria-label="查看书签列表"><span>书签 </span><b id="vp-marks-count">0</b></button>' +
        '</div>' +
        '<div class="vt-marks-panel" id="vp-marks-panel" hidden></div>' +
      '</div>';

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
          readbarHtml +
          '<div id="vt-doc-body" class="vt-doc-body"></div>' +
        '</div></div><div id="vt-toc-slot" class="vt-toc-floating"></div></div>' +
      '</div>'
    );
    bindStaticEvents();
    loadAndRenderDoc(file, seq, null);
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

  function bindVpKeyShortcuts() {
    if (window.__vpKeyBound) return;
    window.__vpKeyBound = true;
    document.addEventListener('keydown', function (e) {
      if (!vp || !document.documentElement.contains(vp.flowEl)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key !== 'b' && e.key !== 'B') return;
      var tag = (e.target && e.target.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || document.querySelector('.modal-backdrop')) return;
      e.preventDefault();
      addBookmarkHere();
    });
  }

  function bindStaticEvents() {
    bindVpKeyShortcuts();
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
      var resumeChip = e.target.closest ? e.target.closest('[data-vt-resume-chip]') : null;
      if (resumeChip) {
        var rowA = resumeChip.closest('a.vt-file-row');
        var href = rowA ? (rowA.getAttribute('href') || '') : '';
        var relRaw = href.replace(/^#\/files\//, '');
        pendingResumePath = relRaw.split('/').map(function (seg) { try { return decodeURIComponent(seg); } catch (err) { return seg; } }).join('/');
        return; // 交给 <a> 默认跳转，VaultPage.render 打开文档后直达上次位置
      }

      var el = e.target.closest ? e.target.closest('[data-vt-filter], [data-vt-flat], [data-vt-mode], [data-vt-copylink], [data-vt-copycode], [data-vt-scroll], [data-vt-anchor], [data-vt-jump-toc], [data-vt-jump-last], [data-vt-add-mark], [data-vt-toggle-marks], [data-vt-jump-mark], [data-vt-del-mark]') : null;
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
          var keepP = vp ? computeCurrentPos(vp) : null;
          var tocSlot = document.getElementById('vt-toc-slot');
          if (tocSlot && ui.mode === 'source') tocSlot.innerHTML = '';
          loadAndRenderDoc(f, ++reqSeq, keepP);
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
        var aid = el.getAttribute('data-vt-anchor');
        var target = document.getElementById(aid);
        if (target) { target.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
        else if (vp) {
          var low = aid.toLowerCase().replace(/-/g, '');
          for (var hh = 0; hh < vp.headings.length; hh++) {
            if (vp.headings[hh].text.toLowerCase().replace(/\s+/g, '') === low || vp.headings[hh].id === aid) { vpJumpToHeading(hh, true); break; }
          }
        }
      } else if (el.hasAttribute('data-vt-jump-toc')) {
        vpJumpToHeading(parseInt(el.getAttribute('data-vt-jump-toc'), 10), true);
      } else if (el.hasAttribute('data-vt-jump-last')) {
        if (vp && vp.sessionLast) {
          vpJumpTo(vp.sessionLast.ci || 0, vp.sessionLast.ratio || 0, null, true);
          notify('已跳回上次阅读位置（' + Math.round(vp.sessionLast.pct || 0) + '%）');
        }
      } else if (el.hasAttribute('data-vt-add-mark')) {
        addBookmarkHere();
      } else if (el.hasAttribute('data-vt-toggle-marks')) {
        var panel = document.getElementById('vp-marks-panel');
        if (panel) {
          var willOpen = panel.hasAttribute('hidden');
          if (willOpen) { renderMarksPanel(); panel.removeAttribute('hidden'); el.classList.add('is-open'); }
          else { panel.setAttribute('hidden', ''); el.classList.remove('is-open'); }
        }
      } else if (el.hasAttribute('data-vt-jump-mark')) {
        var mid = el.getAttribute('data-vt-jump-mark');
        var mArr = (vp && readStore().marks[vp.file.path]) || [];
        for (var mi = 0; mi < mArr.length; mi++) {
          if (mArr[mi].id === mid) { vpJumpTo(mArr[mi].ci, mArr[mi].ratio, mArr[mi].label, true); notify('已跳转到书签：' + mArr[mi].label.slice(0, 18)); break; }
        }
      } else if (el.hasAttribute('data-vt-del-mark')) {
        deleteBookmark(el.getAttribute('data-vt-del-mark'));
      }
    });
  }

  /* ---------------- 路由入口 ---------------- */

  window.VaultPage = {
    _vpInfo: function () {
      if (!vp) return null;
      var cur = computeCurrentPos(vp);
      return {
        totalChunks: vp.chunks.length,
        mounted: vp.renderedSet.size,
        domNodes: vp.flowEl.querySelectorAll('*').length,
        vel: vp.vel, speedTag: vp.speedTag || '',
        headings: vp.headings.length,
        pos: cur,
        file: vp.file.path
      };
    },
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

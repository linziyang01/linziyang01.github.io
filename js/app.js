/* ============================================================
   3500 词计划 · 静态网页版
   逻辑从 main.cpp 移植并扩展：现斩现学 / 模块背生词 / 复习 / 重斩 / 词库管理 / 四类可追溯记录 / 词组专练
   数据全部保存在 localStorage，无任何后端请求。
   ============================================================ */
(function () {
  'use strict';

  /* ----------------------------- 基础常量 ----------------------------- */

  var BANK = Array.isArray(window.WORD_BANK) ? window.WORD_BANK : [];
  var RAW_PHRASES = Array.isArray(window.PHRASE_GROUPS) ? window.PHRASE_GROUPS : [];
  var SEED = window.SEED || { slashed: [], unslashed: [], recited: [], records: [] };

  /* 词库与词书：一本书里可以同时包含单词与词组。
     - 单词 / 不捆绑的单个词组：各算 1 条
     - 捆绑词组（bound !== false）：整组算 1 条（group），组内逐词组测试、整组结算
     - 词书由 window.BOOK_CONFIG（data/books.js）配置；未配置时用默认两本书 */
  var ITEM_MAP = new Map();
  var ITEM_LIST = [];
  var BOOKS = {};
  var BOOK_IDS = [];
  var CUSTOM_SEQ = 30000;
  var BANK_SEQ = 40000;

  function nextCustomId() { CUSTOM_SEQ++; return CUSTOM_SEQ; }

  function normalizePhraseRow(p) {
    if (Array.isArray(p)) return { w: String(p[0] || ''), p: String(p[1] || ''), e: String(p[2] || ''), id: 0 };
    if (p && typeof p === 'object') {
      return {
        w: String(p.w || p[0] || ''), p: String(p.p || p[1] || ''), e: String(p.e || p[2] || ''),
        id: (typeof p.id === 'number' && p.id > 0) ? p.id : 0
      };
    }
    return { w: String(p || ''), p: '', e: '', id: 0 };
  }

  function phraseRowsOf(g) {
    return (g.phrases || []).map(normalizePhraseRow).filter(function (x) { return x.w; });
  }

  function registerItem(it, bookId) {
    var exist = ITEM_MAP.get(it.no);
    if (exist) {
      if (exist.books.indexOf(bookId) < 0) exist.books.push(bookId);
      return exist;
    }
    it.books = [bookId];
    it.book = bookId;
    ITEM_MAP.set(it.no, it);
    ITEM_LIST.push(it);
    return it;
  }

  function addPhraseGroup(g, idx, bookId, push, custom) {
    var gid = (typeof g.id === 'number' && g.id > 0) ? g.id : (custom ? nextCustomId() : (10001 + idx));
    var phrases = phraseRowsOf(g);
    if (!phrases.length) return;
    if (g.bound === false) {
      phrases.forEach(function (ph, k) {
        var no = ph.id ? ph.id : (gid * 1000 + k + 1);
        push(registerItem({
          no: no, kind: 'phrase', type: 'word', w: ph.w, p: ph.p, e: ph.e, imp: false,
          bound: false, groupNo: gid
        }, bookId));
      });
      return;
    }
    var title = String(g.title || ('词组 ' + gid));
    push(registerItem({
      no: gid, kind: 'group', type: 'group', title: title,
      w: title, p: '', e: phrases.map(function (x) { return x.w + ' ' + x.e; }).join('；'),
      imp: false, bound: true,
      phrases: phrases.map(function (x) { return { w: x.w, p: x.p, e: x.e }; })
    }, bookId));
  }

  function buildBooks(configList) {
    (configList || []).forEach(function (cfg, bi) {
      if (!cfg || typeof cfg !== 'object') return;
      var id = String(cfg.id || ('book' + (bi + 1)));
      if (BOOKS[id]) return;
      var items = [];
      function push(it) { if (it && items.indexOf(it) < 0) items.push(it); }

      if (cfg.words) {
        BANK.forEach(function (row, i) {
          push(registerItem({
            no: i + 1, kind: 'word', type: 'word',
            w: String(row[0] || ''), p: String(row[1] || ''), e: String(row[2] || ''), imp: !!row[3]
          }, id));
        });
      }

      /* 外部词库文件：data/book_*.js 里注册到 window.BOOK_WORD_BANKS[key]，
         每行 [单词, 音标, 释义, 重点?]，全部按独立单词处理（不捆绑）。
         books.js 里写 wordBanks: ['prep'] 或 [{ key: 'prep', idBase: 40001 }]。 */
      var banksCfg = cfg.wordBanks;
      if (typeof banksCfg === 'string') banksCfg = [banksCfg];
      (Array.isArray(banksCfg) ? banksCfg : []).forEach(function (wb) {
        var key = (typeof wb === 'string') ? wb : (wb && wb.key);
        if (!key) return;
        var rows = (window.BOOK_WORD_BANKS && Array.isArray(window.BOOK_WORD_BANKS[key])) ? window.BOOK_WORD_BANKS[key] : [];
        var base;
        if (wb && typeof wb.idBase === 'number' && wb.idBase > 0) base = wb.idBase;
        else { BANK_SEQ += 5000; base = BANK_SEQ + 1; }
        rows.forEach(function (row, i) {
          if (!row) return;
          var wno = (typeof row.id === 'number' && row.id > 0) ? row.id : base + i;
          push(registerItem({
            no: wno, kind: 'word', type: 'word',
            w: String(row[0] || ''), p: String(row[1] || ''), e: String(row[2] || ''), imp: !!row[3]
          }, id));
        });
      });

      if (cfg.phrases === true) {
        RAW_PHRASES.forEach(function (g, i) { addPhraseGroup(g, i, id, push, false); });
      } else if (Array.isArray(cfg.phrases)) {
        cfg.phrases.forEach(function (ref, ri) {
          if (typeof ref === 'number') {
            for (var k = 0; k < RAW_PHRASES.length; k++) {
              var g = RAW_PHRASES[k];
              var gid = (typeof g.id === 'number' && g.id > 0) ? g.id : (10001 + k);
              if (gid === ref) { addPhraseGroup(g, k, id, push, false); break; }
            }
          } else if (ref && typeof ref === 'object') {
            addPhraseGroup(ref, ri, id, push, true);
          }
        });
      }

      (cfg.items || []).forEach(function (entry, ei) {
        if (!entry) return;
        if (Array.isArray(entry)) {
          push(registerItem({
            no: nextCustomId(), kind: 'word', type: 'word',
            w: String(entry[0] || ''), p: String(entry[1] || ''), e: String(entry[2] || ''), imp: !!entry[3]
          }, id));
          return;
        }
        if (typeof entry === 'object') {
          if (entry.phrases || entry.bound !== undefined || entry.title) {
            addPhraseGroup(entry, ei, id, push, true);
          } else {
            var wno = (typeof entry.id === 'number' && entry.id > 0) ? entry.id : nextCustomId();
            push(registerItem({
              no: wno, kind: 'word', type: 'word',
              w: String(entry.w || entry.word || ''), p: String(entry.p || entry.phonetic || ''), e: String(entry.e || entry.meaning || ''), imp: !!entry.imp
            }, id));
          }
        }
      });

      BOOKS[id] = {
        id: id,
        name: String(cfg.name || id),
        short: String(cfg.short || cfg.name || id),
        desc: String(cfg.desc || ''),
        unit: String(cfg.unit || '条'),
        items: items,
        hasGroups: items.some(isGroupItem),
        hasWords: items.some(function (it) { return it.kind !== 'group'; })
      };
      BOOK_IDS.push(id);
    });
  }

  var FALLBACK_BOOKS = [
    { id: 'main', name: '3500 词', short: '3500 词', desc: '3,824 个课标单词', unit: '词', words: true, phrases: false },
    { id: 'phrases', name: '常用词组', short: '常用词组', desc: '29 组相似词组，可捆绑可拆开', unit: '组', words: false, phrases: true }
  ];

  buildBooks(Array.isArray(window.BOOK_CONFIG) && window.BOOK_CONFIG.length ? window.BOOK_CONFIG : FALLBACK_BOOKS);
  if (!BOOK_IDS.length) buildBooks(FALLBACK_BOOKS);

  var ALL_ITEMS = ITEM_LIST;
  var WORD_MAP = ITEM_MAP;
  var WORDS = ITEM_LIST.filter(function (it) { return it.kind === 'word'; });
  var PHRASE_ITEMS = ITEM_LIST.filter(function (it) { return isGroupItem(it); });

  var TOTAL = WORDS.length;
  var DEFAULT_REVIEW_DAYS = [1, 3, 5, 9, 14, 21];
  var LEGACY_DEFAULT_REVIEW_DAYS = [1, 2, 3, 5, 7, 9, 12, 14, 17, 21];
  var STUDY_BATCH = 20;
  var SCREEN_BATCH = 100;
  var STORAGE_KEY = 'vocab3500.web.v1';

  var MODULE_TYPES = { recite: '背诵', en2zh: '英译中', zh2en: '中译英拼写' };

  function defaultModules() {
    return [
      { id: 'm1', type: 'recite' },
      { id: 'm2', type: 'en2zh', retestEnabled: true, retestErrorRate: 60, retestMax: 1, retestScope: 'wrong' },
      { id: 'm3', type: 'recite' },
      { id: 'm4', type: 'en2zh', retestEnabled: true, retestErrorRate: 40, retestMax: 2, retestScope: 'wrong' },
      { id: 'm5', type: 'recite' },
      { id: 'm6', type: 'en2zh', retestEnabled: true, retestErrorRate: 50, retestMax: 1, retestScope: 'wrong' },
      { id: 'm7', type: 'en2zh', retestEnabled: true, retestErrorRate: 25, retestMax: 5, retestScope: 'all', finalVerdict: true }
    ];
  }

  /* 上一版的默认 6 步流程：未自定义过的旧存档在加载时自动升级为新的默认 7 步 */
  function legacyDefaultModules() {
    return [
      { id: 'm1', type: 'recite' },
      { id: 'm2', type: 'recite' },
      { id: 'm3', type: 'en2zh', retestEnabled: true, retestErrorRate: 10, retestMax: 20, retestScope: 'wrong' },
      { id: 'm4', type: 'recite' },
      { id: 'm5', type: 'en2zh', retestEnabled: true, retestErrorRate: 10, retestMax: 20, retestScope: 'wrong' },
      { id: 'm6', type: 'en2zh', retestEnabled: true, retestErrorRate: 10, retestMax: 20, retestScope: 'wrong' }
    ];
  }

  function isLegacyDefaultFlow(raw) {
    if (!Array.isArray(raw)) return false;
    var a = normalizeModules(raw), b = legacyDefaultModules();
    if (a.length !== b.length) return false;
    for (var i = 0; i < b.length; i++) {
      var x = a[i], y = b[i];
      if (x.type !== y.type) return false;
      if (!!x.finalVerdict !== !!y.finalVerdict) return false;
      if (x.type === 'recite') continue;
      if ((x.retestEnabled !== false) !== (y.retestEnabled !== false)) return false;
      if (x.retestErrorRate !== y.retestErrorRate) return false;
      if (x.retestMax !== y.retestMax) return false;
      if ((x.retestScope === 'all') !== (y.retestScope === 'all')) return false;
    }
    return true;
  }

  function clampInt(v, min, max, def) {
    var n = Number(v);
    if (!isFinite(n)) return def;
    n = Math.round(n);
    return Math.max(min, Math.min(max, n));
  }

  /* 复习间隔：从背生词当天起算，第 N 天到期复习；可手动填写任意正整数，留空表示不排期 */
  function normalizeReviewDays(raw) {
    var list = Array.isArray(raw) ? raw : String(raw == null ? '' : raw).split(/[\s,，、;；|]+/);
    var seen = {}, out = [];
    list.forEach(function (v) {
      if (out.length >= 120) return;
      var n = Math.round(Number(v));
      if (!isFinite(n) || n < 1 || n > 3650) return;
      if (seen[n]) return;
      seen[n] = 1;
      out.push(n);
    });
    out.sort(function (a, b) { return a - b; });
    return out;
  }

  function normalizeDefaultReviewDays(raw) {
    if (raw === undefined) return DEFAULT_REVIEW_DAYS.slice();
    var arr = normalizeReviewDays(raw);
    /* 没改过的旧默认间隔自动升级为新默认；自定义过的保持原样 */
    var isLegacy = arr.length === LEGACY_DEFAULT_REVIEW_DAYS.length && arr.every(function (v, i) { return v === LEGACY_DEFAULT_REVIEW_DAYS[i]; });
    return isLegacy ? DEFAULT_REVIEW_DAYS.slice() : arr;
  }

  function reviewDays() { return state.settings.reviewDays || []; }
  function reviewMaxDay() {
    var d = reviewDays();
    return d.length ? d[d.length - 1] : 0;
  }
  function reviewDaysLabel() {
    var d = reviewDays();
    return d.length ? d.join(' / ') : '未设置';
  }

  function normalizeModules(arr) {
    var out = [];
    var used = {};
    if (Array.isArray(arr)) {
      arr.forEach(function (m, idx) {
        if (!m || typeof m !== 'object') return;
        var type = (m.type === 'en2zh' || m.type === 'zh2en' || m.type === 'recite') ? m.type : '';
        if (!type) return;
        var id = (typeof m.id === 'string' && m.id) ? m.id : ('m' + (idx + 1));
        var base = id, n = 1;
        while (used[id]) id = base + '-' + (++n);
        used[id] = 1;
        var mod = { id: id, type: type, finalVerdict: !!m.finalVerdict };
        if (type !== 'recite') {
          mod.retestEnabled = m.retestEnabled !== false;
          mod.retestErrorRate = clampInt(m.retestErrorRate, 0, 100, 10);
          mod.retestMax = clampInt(m.retestMax, 0, 999, 20);
          mod.retestScope = (m.retestScope === 'all') ? 'all' : 'wrong';
        }
        out.push(mod);
      });
    }
    if (!out.length) return defaultModules();
    /* 最终凭据可多选：全部选中的模块都通过，词才记入已背 */
    return out;
  }

  var RECORD_TYPES = ['slash', 'recite', 'retest_pass', 'retest_fail'];
  var TYPE_NAME = {
    slash: '斩',
    recite: '背生词',
    retest_pass: '重测通过',
    retest_fail: '重测不会',
    learn: '背生词'
  };
  var TYPE_BADGE = {
    slash: 'badge-slash',
    recite: 'badge-recite',
    retest_pass: 'badge-pass',
    retest_fail: 'badge-fail',
    learn: 'badge-recite'
  };

  var ROUTE_META = {
    home: ['首页', '学习台'],
    learn: ['现斩现学', '学习'],
    review: ['复习单词', '学习'],
    exam: ['期末测试', '学习'],
    files: ['文件库', '资料'],
    slash: ['斩！', '学习'],
    recite: ['背生词', '学习'],
    reslash: ['重斩生词', '学习'],
    phrases: ['词组专练', '词库'],
    wordbook: ['生词本', '词库'],
    slashed: ['已斩列表', '词库'],
    'wrong-rank': ['错词榜', '词库'],
    'wrong-book': ['错词本', '词库'],
    'mistake-book': ['错题本', '词库'],
    records: ['学习记录', '数据'],
    export: ['导出生词', '数据'],
    settings: ['设置', '数据']
  };

  /* ----------------------------- 小工具 ----------------------------- */

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function fmtNum(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }

  function todayISO() {
    var d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }
  function nowTime() {
    var d = new Date();
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
  }
  function nowParts() { return { date: todayISO(), time: nowTime() }; }
  function dateToUTC(s) {
    var p = String(s || '').split('-');
    if (p.length !== 3) return NaN;
    return Date.UTC(+p[0], +p[1] - 1, +p[2]);
  }
  function daysBetween(a, b) {
    var t1 = dateToUTC(a), t2 = dateToUTC(b);
    if (isNaN(t1) || isNaN(t2)) return -1;
    return Math.round((t2 - t1) / 86400000);
  }
  function addDaysISO(s, n) {
    var t = dateToUTC(s);
    if (isNaN(t)) return s;
    var d = new Date(t + n * 86400000);
    return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
  }
  function fmtDateCN(s) {
    var p = String(s || '').split('-');
    if (p.length !== 3) return s;
    return +p[1] + ' 月 ' + +p[2] + ' 日';
  }
  function weekdayCN(s) {
    var t = dateToUTC(s);
    if (isNaN(t)) return '';
    return '星期' + '日一二三四五六'[new Date(t).getUTCDay()];
  }
  function relativeDays(n) {
    if (n === 0) return '今天';
    if (n === 1) return '昨天';
    if (n === 2) return '前天';
    if (n > 2) return n + ' 天前';
    return Math.abs(n) + ' 天后';
  }
  function dateNo(date) { return String(date || '').replace(/-/g, ''); }
  function dateId(date) { return 'D' + dateNo(date); }

  var lastRngSeed = 0;

  /* 每次调用都产生一个全新的 32 位种子（优先用 crypto 随机，且保证绝不与上一次重复） */
  function nextSeed() {
    var s = 0;
    try {
      if (typeof window !== 'undefined' && window.crypto && window.crypto.getRandomValues) {
        var u = new Uint32Array(1);
        window.crypto.getRandomValues(u);
        s = u[0] >>> 0;
      }
    } catch (e) { s = 0; }
    if (!s) s = ((Date.now() & 0xffffffff) ^ Math.floor(Math.random() * 0xffffffff)) >>> 0;
    if (s === lastRngSeed) s = (s + 0x9E3779B9) >>> 0;
    lastRngSeed = s;
    return s;
  }

  /* Mulberry32 可复现伪随机发生器 */
  function mulberry32(seed) {
    var a = (seed >>> 0);
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* 用指定种子对整组做一次 Fisher-Yates 洗牌（洗牌后的序列按顺序分页，绝不逐页单独洗） */
  function shuffleWithSeed(arr, seed) {
    seed = (seed >>> 0) || nextSeed();
    lastRngSeed = seed;
    var rnd = mulberry32(seed);
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(rnd() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    shuffleWithSeed.lastSeed = seed;
    return a;
  }

  function shuffle(arr) {
    return shuffleWithSeed(arr, nextSeed());
  }
  function sample(arr, n) { return shuffle(arr).slice(0, Math.min(n, arr.length)); }

  /* 背生词分批：按「小条」累计到 20。普通词 / 不捆绑词组 = 1 条，捆绑组 = 组内短语数；
     按随机顺序累加，达到或超过 20 就停止，不再加入下一组（最后一组可以超过 20）。 */
  function studyUnits(no) {
    var it = ITEM_MAP.get(no);
    return isGroupItem(it) ? Math.max(1, (it.phrases || []).length) : 1;
  }
  function pickStudyBatch(pool, limit) {
    limit = limit || STUDY_BATCH;
    var ordered = shuffle(pool);
    var out = [], sum = 0;
    for (var i = 0; i < ordered.length; i++) {
      if (sum >= limit) break;
      out.push(ordered[i]);
      sum += studyUnits(ordered[i]);
    }
    return out;
  }
  function uniqueSorted(iterable) { return Array.from(new Set(iterable)).sort(function (a, b) { return a - b; }); }
  function uniqueStrings(arr) {
    var seen = {}, out = [];
    (arr || []).forEach(function (s) { if (typeof s === 'string' && s && !seen[s]) { seen[s] = 1; out.push(s); } });
    return out;
  }
  function isNum(n) { return typeof n === 'number' && isFinite(n) && ITEM_MAP.has(n); }
  function isGroupItem(it) { return !!(it && it.type === 'group'); }
  function activeBookId() { return BOOKS[state.settings.book] ? state.settings.book : 'main'; }
  function activeBook() { return BOOKS[activeBookId()]; }
  function activeItems() { return activeBook().items; }
  function bookTotal() { return activeItems().length; }
  function bookName(id) { return BOOKS[id] ? BOOKS[id].name : id; }
  function bookUnit(id) {
    var b = BOOKS[id || activeBookId()];
    return (b && b.unit) || '词';
  }
  function anyBookHasGroups() {
    for (var i = 0; i < BOOK_IDS.length; i++) {
      if (BOOKS[BOOK_IDS[i]].hasGroups) return true;
    }
    return false;
  }
  function itemInBook(no, book) {
    var it = ITEM_MAP.get(no);
    return !!it && it.books.indexOf(book || activeBookId()) >= 0;
  }
  function inferBook(ids) {
    var counts = {};
    (ids || []).forEach(function (no) {
      var it = ITEM_MAP.get(no);
      if (!it) return;
      it.books.forEach(function (b) { counts[b] = (counts[b] || 0) + 1; });
    });
    var best = '', n = 0;
    BOOK_IDS.forEach(function (b) {
      if ((counts[b] || 0) > n) { n = counts[b]; best = b; }
    });
    return best || BOOK_IDS[0] || 'main';
  }
  function hashStr(s) {
    var h = 2166136261;
    s = String(s || '');
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(36).toUpperCase().slice(-4);
  }

  /* ----------------------------- 状态 ----------------------------- */

  var state = {
    slashed: new Set(),
    unslashed: new Set(),
    recited: new Set(),
    wrongBook: new Set(),
    mistakeBook: {},
    records: [],
    settings: { voice: false, voiceOffDefault: true, rate: 1, autoSpeak: true, onlineAudio: true, book: 'main', reviewDays: DEFAULT_REVIEW_DAYS.slice(), flows: defaultFlows() }
  };

  var arrangeCache = null;

  /* 背生词流程按词书分开保存：每本书一套模块配置，互不影响 */
  function defaultFlows() {
    var o = {};
    BOOK_IDS.forEach(function (id) { o[id] = defaultModules(); });
    return o;
  }

  function normalizeFlows(raw, legacyModules) {
    var src = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : null;
    var o = {};
    BOOK_IDS.forEach(function (id) {
      var arr = src ? src[id] : undefined;
      /* 旧存档只有一份全局 modules：迁移时所有词书先共用这一份，之后可各自修改 */
      if (arr === undefined && Array.isArray(legacyModules)) arr = legacyModules;
      /* 未自定义过的旧默认 6 步流程：自动升级为新的默认 7 步流程 */
      if (isLegacyDefaultFlow(arr)) arr = defaultModules();
      o[id] = normalizeModules(arr);
    });
    return o;
  }

  function defaultPracticeModules() {
    return [
      { id: 'pm1', type: 'en2zh', finalVerdict: false, retestEnabled: true, retestErrorRate: 30, retestMax: 2, retestScope: 'wrong' },
      { id: 'pm2', type: 'zh2en', finalVerdict: false, retestEnabled: true, retestErrorRate: 40, retestMax: 1, retestScope: 'wrong' }
    ];
  }

  function normalizePracticeFlow(raw) {
    if (!Array.isArray(raw)) return defaultPracticeModules();
    var valid = raw.filter(function (m) {
      return m && typeof m === 'object' && (m.type === 'en2zh' || m.type === 'zh2en' || m.type === 'recite');
    });
    if (!valid.length) return defaultPracticeModules();
    return normalizeModules(JSON.parse(JSON.stringify(valid)));
  }

  function practiceModules() {
    if (!Array.isArray(state.settings.practiceFlow) || !state.settings.practiceFlow.length) {
      state.settings.practiceFlow = defaultPracticeModules();
    }
    return state.settings.practiceFlow;
  }

  function defaultWrongAuto() {
    return {
      wbEnabled: true, wbMinWrong: 2, wbMinRate: 50, wbOp: 'and', wbAutoRemove: false,
      mbEnabled: true, mbMinWrong: 2, mbMinRate: 0, mbOp: 'and'
    };
  }

  function normalizeWrongAuto(raw) {
    var d = defaultWrongAuto();
    var r = (raw && typeof raw === 'object') ? raw : {};
    return {
      wbEnabled: r.wbEnabled !== undefined ? !!r.wbEnabled : d.wbEnabled,
      wbMinWrong: clampInt(r.wbMinWrong, 1, 999, d.wbMinWrong),
      wbMinRate: clampInt(r.wbMinRate, 0, 100, d.wbMinRate),
      wbOp: r.wbOp === 'or' ? 'or' : 'and',
      wbAutoRemove: r.wbAutoRemove === true,
      mbEnabled: r.mbEnabled !== undefined ? !!r.mbEnabled : d.mbEnabled,
      mbMinWrong: clampInt(r.mbMinWrong, 1, 999, d.mbMinWrong),
      mbMinRate: clampInt(r.mbMinRate, 0, 100, d.mbMinRate),
      mbOp: r.mbOp === 'or' ? 'or' : 'and'
    };
  }

  function normalizeWrongSet(raw) {
    var out = new Set();
    var arr = Array.isArray(raw) ? raw : (raw && typeof raw === 'object' ? Object.keys(raw) : []);
    arr.forEach(function (v) { var n = Number(v); if (isNum(n)) out.add(n); });
    return out;
  }

  function normalizeMistakeBook(raw) {
    var out = {};
    var list = Array.isArray(raw) ? raw : (raw && typeof raw === 'object' ? Object.keys(raw).map(function (k) { return raw[k]; }) : []);
    list.forEach(function (e) {
      if (!e || typeof e !== 'object') return;
      var no = Number(e.no);
      if (!isNum(no)) return;
      var kind = String(e.kind || '重测');
      var key = no + '|' + kind;
      out[key] = {
        key: key, no: no, kind: kind,
        wrong: clampInt(e.wrong, 0, 999999, 0),
        pass: clampInt(e.pass, 0, 999999, 0),
        lastRecordId: typeof e.lastRecordId === 'string' ? e.lastRecordId : '',
        lastDate: typeof e.lastDate === 'string' ? e.lastDate : '',
        lastTime: typeof e.lastTime === 'string' ? e.lastTime : '',
        addedAt: typeof e.addedAt === 'string' ? e.addedAt : (e.lastDate || ''),
        manual: !!e.manual
      };
    });
    return out;
  }

  function normalizeSettings(raw) {
    var r = (raw && typeof raw === 'object') ? raw : {};
    var voiceOn = r.voiceOffDefault === true ? (r.voice === true) : false;
    return {
      voice: voiceOn,
      voiceOffDefault: true,
      rate: 1,
      autoSpeak: r.autoSpeak !== false,
      onlineAudio: r.onlineAudio !== false,
      book: BOOKS[r.book] ? r.book : 'main',
      reviewDays: normalizeDefaultReviewDays(r.reviewDays),
      flows: normalizeFlows(r.flows, r.modules),
      practiceFlow: normalizePracticeFlow(r.practiceFlow),
      wrongAuto: normalizeWrongAuto(r.wrongAuto)
    };
  }

  function defaultSettings() { return normalizeSettings({}); }

  function modulesFor(bookId) {
    var id = BOOKS[bookId] ? bookId : activeBookId();
    if (!state.settings.flows) state.settings.flows = {};
    if (!Array.isArray(state.settings.flows[id])) state.settings.flows[id] = defaultModules();
    return state.settings.flows[id];
  }

  function activeModules() { return modulesFor(activeBookId()); }

  function normalizeType(raw) {
    if (raw === 'slash' || raw === 'recite' || raw === 'retest_pass' || raw === 'retest_fail') return raw;
    if (raw === 'learn') return 'recite';
    return '';
  }

  function normalizeRecords(list) {
    var out = [];
    var used = {};
    (Array.isArray(list) ? list : []).forEach(function (r) {
      if (!r || typeof r !== 'object') return;
      var rawType = String(r.type || '');
      var type = normalizeType(rawType);
      if (!type) return;
      /* 旧版复习记录（背生词 + review 标记）统一迁移为「重测通过」并保留复习标签 */
      if (type === 'recite' && r.review && rawType !== 'learn' && r.legacyType !== 'learn') type = 'retest_pass';
      var date = (typeof r.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.date)) ? r.date : '';
      if (!date) return;

      var time = (typeof r.time === 'string' && /^\d{1,2}:\d{2}(:\d{2})?$/.test(r.time)) ? r.time : '00:00:00';
      var tp = time.split(':');
      time = (tp[0].length < 2 ? '0' : '') + tp[0] + ':' + (tp[1] || '00') + ':' + (tp[2] || '00');

      var ids = Array.isArray(r.ids) ? r.ids.filter(isNum) : [];
      ids = uniqueSorted(ids);
      if (!ids.length) return;

      var src = [];
      if (Array.isArray(r.sourceIds)) src = r.sourceIds.filter(function (x) { return typeof x === 'string' && x; });
      else if (typeof r.sourceId === 'string' && r.sourceId) src = [r.sourceId];

      var actions = Array.isArray(r.actions) ? r.actions.filter(function (x) { return typeof x === 'string' && x; }).slice(0, 20) : [];
      var book = BOOKS[r.book] ? r.book : inferBook(ids);
      var rid = (typeof r.id === 'string' && r.id) ? r.id : '';
      if (!rid) {
        var base = 'L' + dateNo(date) + '-' + time.replace(/:/g, '') + '-' + hashStr(rawType + '|' + ids.join(','));
        rid = base;
        var n = 1;
        while (used[rid]) rid = base + '-' + (++n);
      } else {
        var baseR = rid, nR = 1;
        while (used[rid]) rid = baseR + '-' + (++nR);
      }
      used[rid] = 1;

      out.push({
        id: rid, date: date, time: time, type: type, ids: ids, book: book,
        sourceIds: uniqueStrings(src),
        legacySrc: typeof r.src === 'string' ? r.src : (typeof r.legacySrc === 'string' ? r.legacySrc : ''),
        managed: !!r.managed, actions: actions,
        review: !!r.review || rawType === 'learn',
        practice: !!r.practice,
        modeTag: typeof r.modeTag === 'string' ? r.modeTag : '',
        legacyType: rawType === 'learn' ? 'learn' : (typeof r.legacyType === 'string' ? r.legacyType : '')
      });
    });

    out.sort(cmpAsc);

    /* 管理记录：每天每种类型合并为一条，开始时间取最早 */
    var merged = [];
    var map = {};
    out.forEach(function (r) {
      if (r.managed) {
        var key = r.date + '|' + r.type + '|' + r.book;
        if (map[key]) {
          var m = map[key];
          m.ids = uniqueSorted(m.ids.concat(r.ids));
          if (r.time < m.time) m.time = r.time;
          r.actions.forEach(function (a) { if (m.actions.indexOf(a) < 0) m.actions.push(a); });
          r.sourceIds.forEach(function (s) { if (m.sourceIds.indexOf(s) < 0) m.sourceIds.push(s); });
          if (!m.legacySrc && r.legacySrc) m.legacySrc = r.legacySrc;
          return;
        }
        map[key] = r;
      }
      merged.push(r);
    });
    merged.sort(cmpAsc);
    return merged;
  }

  function newRecordId(date, time) {
    var base = 'R' + dateNo(date) + '-' + String(time || '000000').replace(/:/g, '');
    var used = {};
    state.records.forEach(function (r) { used[r.id] = 1; });
    var id = base, n = 1;
    while (used[id]) id = base + '-' + (++n);
    return id;
  }

  function addRecord(type, ids, opts) {
    var t = normalizeType(type);
    if (!t) return null;
    if (typeof opts === 'string') opts = { legacySrc: opts };
    opts = opts || {};
    var list = uniqueSorted((ids || []).filter(isNum));
    if (!list.length) return null;

    var start = opts.start || {};
    var date = opts.date || start.date || todayISO();
    var time = opts.time || start.time || nowTime();
    var rec = {
      id: opts.id || newRecordId(date, time),
      date: date, time: time, type: t, ids: list,
      book: BOOKS[opts.book] ? opts.book : inferBook(list),
      sourceIds: uniqueStrings(opts.sourceIds || []),
      legacySrc: opts.legacySrc || '',
      managed: !!opts.managed,
      actions: (opts.actions || []).slice(0, 20),
      review: !!opts.review,
      practice: !!opts.practice,
      modeTag: typeof opts.modeTag === 'string' ? opts.modeTag : '',
      legacyType: opts.legacyType || ''
    };
    state.records.push(rec);
    autoCollectFromRecord(rec);
    state.records.sort(cmpAsc);
    touch();
    return rec;
  }

  function recordManaged(type, ids, action) {
    var list = uniqueSorted((ids || []).filter(isNum));
    if (!list.length) return null;
    var today = todayISO();
    var now = nowTime();
    var book = activeBookId();
    var rec = null;
    for (var i = 0; i < state.records.length; i++) {
      var r = state.records[i];
      if (r.managed && r.type === type && r.date === today && r.book === book) { rec = r; break; }
    }
    if (rec) {
      rec.ids = uniqueSorted(rec.ids.concat(list));
      if (now < rec.time) rec.time = now;
      if (action && rec.actions.indexOf(action) < 0) rec.actions.push(action);
      state.records.sort(cmpAsc);
      touch();
      return rec;
    }
    return addRecord(type, list, {
      managed: true, actions: action ? [action] : [], book: book, date: today, time: now
    });
  }

  function recordById(id) {
    for (var i = 0; i < state.records.length; i++) if (state.records[i].id === id) return state.records[i];
    return null;
  }

  function seedState() {
    state.slashed = new Set((SEED.slashed || []).filter(isNum));
    state.unslashed = new Set((SEED.unslashed || []).filter(isNum));
    state.recited = new Set((SEED.recited || []).filter(isNum));
    state.wrongBook = new Set();
    state.mistakeBook = {};
    state.records = normalizeRecords(SEED.records || []);
    state.settings = defaultSettings();
  }

  function loadState() {
    var raw = null;
    try { raw = localStorage.getItem(STORAGE_KEY); } catch (e) { raw = null; }

    if (!raw) {
      seedState();
      saveState();
      return;
    }
    try {
      var d = JSON.parse(raw);
      state.slashed = new Set((d.slashed || []).filter(isNum));
      state.unslashed = new Set((d.unslashed || []).filter(isNum));
      state.recited = new Set((d.recited || []).filter(isNum));
      state.wrongBook = normalizeWrongSet(d.wrongBook);
      state.mistakeBook = normalizeMistakeBook(d.mistakeBook);
      state.records = normalizeRecords(d.records || []);
      state.settings = normalizeSettings(d.settings || {});
      if (BOOKS[d.activeBook] && !(d.settings && d.settings.book)) state.settings.book = d.activeBook;
      saveState();
    } catch (e) {
      seedState();
      saveState();
    }
  }

  var saveTimer = null;
  function saveState() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({
          version: 2,
          format: 'vocab3500-v2',
          savedAt: new Date().toISOString(),
          activeBook: activeBookId(),
          slashed: Array.from(state.slashed).sort(function (a, b) { return a - b; }),
          unslashed: Array.from(state.unslashed).sort(function (a, b) { return a - b; }),
          recited: Array.from(state.recited).sort(function (a, b) { return a - b; }),
          wrongBook: Array.from(state.wrongBook).sort(function (a, b) { return a - b; }),
          mistakeBook: state.mistakeBook,
          records: state.records,
          settings: state.settings
        }));
      } catch (e) {
        toast('浏览器存储空间不足，进度未能保存', 'bad');
      }
    }, 60);
  }

  function touch() {
    arrangeCache = null;
    retestStatsCache = null;
    saveState();
    updateChrome();
  }

  /* ----------------------------- 派生数据 ----------------------------- */

  /* ---------------- 错词榜统计 / 错词本 / 错题本自动阈值 ---------------- */

  var retestStatsCache = null;
  var lastAutoCollect = { wb: 0, mb: 0, wbRemoved: 0 };

  function resetAutoCollectInfo() { lastAutoCollect = { wb: 0, mb: 0, wbRemoved: 0 }; }

  function takeAutoCollectText() {
    var parts = [];
    if (lastAutoCollect.wb > 0) parts.push('错词本 +' + lastAutoCollect.wb + ' 词');
    if (lastAutoCollect.mb > 0) parts.push('错题本 +' + lastAutoCollect.mb + ' 条');
    if (lastAutoCollect.wbRemoved > 0) parts.push('错词本自动移出 ' + lastAutoCollect.wbRemoved + ' 词');
    resetAutoCollectInfo();
    return parts.length ? ('阈值自动处理：' + parts.join('；') + '。') : '';
  }

  function kindLabelForRecord(r) {
    if (r.review) return '复习';
    var acts = r.actions || [];
    if (acts.indexOf('期末测试') >= 0) return '期末测试';
    if (r.practice || acts.indexOf('加练') >= 0) return '加练';
    if (r.modeTag) return r.modeTag;
    return '重测';
  }

  /* 重测统计：只看非管理的「重测通过 / 重测不会」记录；同一记录含某词计一次结果。
     加练记在背生词里（practice:true），不计入重测错误率。 */
  function computeRetestStats() {
    if (retestStatsCache) return retestStatsCache;
    var byItem = new Map();
    var byKind = new Map();
    state.records.forEach(function (r) {
      if (r.managed || (r.type !== 'retest_pass' && r.type !== 'retest_fail')) return;
      var pass = r.type === 'retest_pass';
      var kind = kindLabelForRecord(r);
      r.ids.forEach(function (no) {
        if (!ITEM_MAP.has(no)) return;
        var it = byItem.get(no);
        if (!it) { it = { pass: 0, fail: 0, total: 0, rate: 0 }; byItem.set(no, it); }
        if (pass) it.pass++; else it.fail++;
        it.total++;
        var key = no + '|' + kind;
        var kb = byKind.get(key);
        if (!kb) { kb = { key: key, no: no, kind: kind, pass: 0, wrong: 0, total: 0, rate: 0, lastRecordId: '', lastDate: '', lastTime: '' }; byKind.set(key, kb); }
        if (pass) kb.pass++; else {
          kb.wrong++;
          kb.lastRecordId = r.id;
          kb.lastDate = r.date;
          kb.lastTime = r.time;
        }
      });
    });
    byItem.forEach(function (v) { v.rate = v.total ? (v.fail / v.total * 100) : 0; });
    byKind.forEach(function (v) { v.total = v.pass + v.wrong; v.rate = v.total ? (v.wrong / v.total * 100) : 0; });
    retestStatsCache = { byItem: byItem, byKind: byKind };
    return retestStatsCache;
  }

  function hitThreshold(wrong, rate, minWrong, minRate, op) {
    if (wrong <= 0) return false;
    var a = wrong >= minWrong;
    var b = rate >= minRate;
    return op === 'or' ? (a || b) : (a && b);
  }

  function autoCollectFromRecord(rec) {
    if (!rec || rec.managed || (rec.type !== 'retest_pass' && rec.type !== 'retest_fail')) return;
    retestStatsCache = null;
    var cfg = state.settings.wrongAuto || defaultWrongAuto();
    var st = computeRetestStats();
    var kind = kindLabelForRecord(rec);

    rec.ids.forEach(function (no) {
      var ws = st.byItem.get(no);
      if (ws && cfg.wbEnabled && hitThreshold(ws.fail, ws.rate, cfg.wbMinWrong, cfg.wbMinRate, cfg.wbOp)) {
        if (!state.wrongBook.has(no)) { state.wrongBook.add(no); lastAutoCollect.wb++; }
      }
      if (cfg.wbAutoRemove && rec.type === 'retest_pass' && state.wrongBook.has(no)) {
        state.wrongBook.delete(no);
        lastAutoCollect.wbRemoved++;
      }

      var key = no + '|' + kind;
      var ks = st.byKind.get(key);
      var inBook = Object.prototype.hasOwnProperty.call(state.mistakeBook, key);
      if (inBook) {
        var e = state.mistakeBook[key];
        if (ks) { e.wrong = ks.wrong; e.pass = ks.pass; if (rec.type === 'retest_fail') { e.lastRecordId = rec.id; e.lastDate = rec.date; e.lastTime = rec.time; } }
      } else if (ks && cfg.mbEnabled && hitThreshold(ks.wrong, ks.rate, cfg.mbMinWrong, cfg.mbMinRate, cfg.mbOp)) {
        state.mistakeBook[key] = {
          key: key, no: no, kind: kind, manual: false,
          wrong: ks.wrong, pass: ks.pass,
          lastRecordId: ks.lastRecordId || rec.id,
          lastDate: ks.lastDate || rec.date,
          lastTime: ks.lastTime || rec.time,
          addedAt: rec.date + ' ' + rec.time
        };
        lastAutoCollect.mb++;
      }
    });
  }

  function mistakeKeysFor(no) {
    var out = [];
    var mb = state.mistakeBook || {};
    Object.keys(mb).forEach(function (k) { if (mb[k] && mb[k].no === no) out.push(k); });
    return out;
  }

  /* 复习只认「背生词」记录本身（含旧版 learn）：每个词以最近一次真正背生词的日期为起点，
     按 1 / 2 / 3 / 5 / 7 … 天计算到期。复习记录（review）和管理记录不参与排期，
     复习完成后也不会重排（到期日仍由背生词当天决定）；但当天已经复习过的词会从
     当天的待复习集合中划掉，避免复习完仍反复提示「今日待复习」。 */
  function isStudyAnchor(r) {
    if (!r || r.managed || r.type !== 'recite') return false;
    if (r.practice) return false;
    if (r.review && r.legacyType !== 'learn') return false;
    return true;
  }

  function anchorRecordMap() {
    var latest = new Map();
    state.records.forEach(function (r) {
      if (!isStudyAnchor(r)) return;
      r.ids.forEach(function (no) {
        if (!ITEM_MAP.has(no)) return;
        var prev = latest.get(no);
        if (!prev || r.date > prev.date || (r.date === prev.date && r.time > prev.time)) latest.set(no, r);
      });
    });
    return latest;
  }

  function studyAnchors() {
    var latest = new Map();
    anchorRecordMap().forEach(function (r, no) { latest.set(no, r.date); });
    return latest;
  }

  /* 这些词最近一次背生词来自哪几条记录（复习记录的来源） */
  function anchorSourceIdsFor(ids) {
    var map = anchorRecordMap();
    var out = [];
    var seen = {};
    (ids || []).forEach(function (no) {
      var r = map.get(no);
      if (r && !seen[r.id]) { seen[r.id] = 1; out.push(r.id); }
    });
    return out;
  }

  function arrange() {
    if (arrangeCache) return arrangeCache;
    var today = todayISO();
    var reviewing = new Set();
    var due = new Set();
    var activeIds = {};
    var days = reviewDays();
    var maxDay = reviewMaxDay();
    activeItems().forEach(function (it) { activeIds[it.no] = 1; });

    studyAnchors().forEach(function (date, no) {
      if (!activeIds[no]) return;
      var diff = daysBetween(date, today);
      if (diff < 0) return;
      if (maxDay && diff <= maxDay) reviewing.add(no);
      if (days.indexOf(diff) >= 0) due.add(no);
    });

    /* 今天已经复习过的词（今天带 review 标记的记录里作答过的词）：当天不再算待复习；
       排期锚点不变，明天是否到期仍只看背生词日期 + 复习间隔。 */
    var reviewedToday = new Set();
    state.records.forEach(function (r) {
      if (!r || !r.review || r.date !== today) return;
      (r.ids || []).forEach(function (no) { if (activeIds[no]) reviewedToday.add(no); });
    });
    reviewedToday.forEach(function (no) { due.delete(no); });

    var unlearn = new Set();
    activeItems().forEach(function (it) {
      if (!state.slashed.has(it.no) && !reviewing.has(it.no)) unlearn.add(it.no);
    });

    arrangeCache = { today: today, reviewing: reviewing, due: due, unlearn: unlearn, reviewedToday: reviewedToday };
    return arrangeCache;
  }

  function newPool() {
    return activeItems().filter(function (it) {
      return !state.slashed.has(it.no) && !state.unslashed.has(it.no);
    }).map(function (it) { return it.no; });
  }

  function reciteRemain() {
    var n = 0;
    activeItems().forEach(function (it) {
      if (state.unslashed.has(it.no) && !state.recited.has(it.no)) n++;
    });
    return n;
  }

  function nextReview() {
    var today = todayISO();
    var best = null;
    var activeIds = {};
    var days = reviewDays();
    activeItems().forEach(function (it) { activeIds[it.no] = 1; });
    studyAnchors().forEach(function (date, no) {
      if (!activeIds[no]) return;
      var diff = daysBetween(date, today);
      if (diff < 0) return;
      for (var i = 0; i < days.length; i++) {
        var step = days[i];
        if (step > diff) {
          if (!best || step - diff < best.days) best = { days: step - diff, date: addDaysISO(today, step - diff) };
          break;
        }
      }
    });
    return best;
  }

  function typeStats(type) {
    var book = activeBookId();
    var recs = state.records.filter(function (r) { return r.type === type && r.book === book; });
    var dates = new Set();
    var ids = new Set();
    recs.forEach(function (r) {
      dates.add(r.date);
      r.ids.forEach(function (no) { ids.add(no); });
    });
    return { records: recs.length, days: dates.size, words: ids.size };
  }

  function cmpDesc(a, b) {
    var x = a.date + ' ' + a.time, y = b.date + ' ' + b.time;
    return x < y ? 1 : x > y ? -1 : 0;
  }
  function cmpAsc(a, b) {
    var x = a.date + ' ' + a.time, y = b.date + ' ' + b.time;
    return x < y ? -1 : x > y ? 1 : 0;
  }

  /* ----------------------------- 语音 ----------------------------- */

  var speech = {
    synth: window.speechSynthesis || window.webkitSpeechSynthesis || null,
    Utterance: window.SpeechSynthesisUtterance || window.webkitSpeechSynthesisUtterance || null,
    voices: [],
    voice: null,
    audio: null,
    token: 0,
    lastEngine: 'none',
    synthBroken: false
  };

  function synthAvailable() {
    return !!(speech.synth && speech.Utterance && typeof speech.synth.speak === 'function');
  }

  function pickVoice(vs) {
    if (!vs || !vs.length) return null;
    var en = [];
    for (var i = 0; i < vs.length; i++) {
      var lang = String(vs[i].lang || '');
      if (/^en([-_]|$)/i.test(lang)) en.push(vs[i]);
    }
    if (!en.length) return null;

    var prefer = ['samantha', 'google us english', 'microsoft aria', 'microsoft zira', 'microsoft david', 'daniel', 'karen', 'english'];
    for (var p = 0; p < prefer.length; p++) {
      for (var k = 0; k < en.length; k++) {
        if (String(en[k].name || '').toLowerCase().indexOf(prefer[p]) >= 0) return en[k];
      }
    }
    for (var j = 0; j < en.length; j++) {
      if (en[j].localService) return en[j];
    }
    return en[0];
  }

  function loadVoices() {
    if (!synthAvailable()) return [];
    try {
      speech.voices = speech.synth.getVoices() || [];
    } catch (e) {
      speech.voices = [];
    }
    speech.voice = pickVoice(speech.voices);
    if (speech.voices.length) speech.synthBroken = false;
    return speech.voices;
  }

  function speechStatus() {
    var online = state.settings.onlineAudio !== false;
    if (synthAvailable()) {
      var vs = speech.voices.length ? speech.voices : loadVoices();
      var en = 0;
      for (var i = 0; i < vs.length; i++) {
        if (/^en([-_]|$)/i.test(String(vs[i].lang || ''))) en++;
      }
      if (vs.length) {
        if (speech.synthBroken && online) {
          return { mode: 'online', voices: vs.length, en: en, label: '在线发音 · 系统语音调用失败' };
        }
        return {
          mode: 'system',
          voices: vs.length,
          en: en,
          label: en ? '系统语音 · ' + en + ' 个英文音色' : '系统语音 · ' + vs.length + ' 个音色'
        };
      }
      if (!online) {
        return { mode: 'system', voices: 0, en: 0, label: '系统语音（音色未加载）' };
      }
    }
    if (online) {
      return {
        mode: 'online',
        voices: 0,
        en: 0,
        label: synthAvailable() ? '在线发音 · 系统音色未就绪' : '在线发音 · 系统语音不可用'
      };
    }
    return { mode: 'none', voices: 0, en: 0, label: '不可用' };
  }

  function speechNoteText() {
    var st = speechStatus();
    if (st.mode === 'system') {
      return '优先使用浏览器内置语音（Web Speech API）；系统音色无声时会自动改用在线发音。';
    }
    if (st.mode === 'online') {
      if (synthAvailable() && speech.synthBroken) return '系统语音调用失败，已自动改用在线发音（需要联网）。';
      if (synthAvailable()) return '系统语音音色还没加载好，先用在线发音顶上（需要联网）。';
      return '当前浏览器没有可用的系统语音，将使用在线词典音频朗读（需要联网）。';
    }
    return '当前浏览器既没有系统语音，也没有开启在线发音备用。';
  }

  function updateSpeechStatusDom() {
    var st = speechStatus();
    var engine = document.getElementById('speech-engine');
    if (engine) engine.textContent = '当前引擎：' + st.label;
    var note = document.getElementById('speech-note');
    if (note) note.textContent = speechNoteText();
  }

  function handleVoicesChanged() {
    loadVoices();
    updateSpeechStatusDom();
  }

  function cleanForSpeech(text) {
    var depth = 0;
    var out = '';
    var s = String(text || '');
    for (var i = 0; i < s.length; i++) {
      var c = s[i];
      if (c === '(' || c === '[') { depth++; continue; }
      if (c === ')' || c === ']') { if (depth > 0) depth--; continue; }
      if (depth > 0) continue;
      if (c === '*') continue;
      out += c;
    }
    var clean = '';
    for (var j = 0; j < out.length; j++) {
      var ch = out[j];
      if (ch === '/' || ch === '=') break;
      if (/[A-Za-z0-9\-' ]/.test(ch)) clean += ch;
      else clean += ' ';
    }
    return clean.replace(/\s+/g, ' ').trim();
  }

  function speakSynth(text, token) {
    return new Promise(function (resolve) {
      var settled = false;
      var timer = null;
      function finish(ok) {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        resolve(ok);
      }
      if (token !== speech.token) { finish(false); return; }

      var u;
      try {
        u = new speech.Utterance(text);
        u.lang = 'en-US';
        u.rate = Math.min(1.4, Math.max(0.6, Number(state.settings.rate) || 1));
        u.pitch = 1;
        u.volume = 1;
        if (!speech.voice) loadVoices();
        if (speech.voice) u.voice = speech.voice;
      } catch (e) {
        finish(false);
        return;
      }

      u.onstart = function () {
        if (token !== speech.token) { finish(false); return; }
        finish(true);
      };
      u.onerror = function () { finish(false); };
      u.onend = function () { finish(true); };

      timer = setTimeout(function () {
        if (token !== speech.token) { finish(false); return; }
        /* 有些浏览器 / 无声环境不会触发 onstart，超时后切在线发音 */
        try { speech.synth.cancel(); } catch (e) { /* noop */ }
        finish(false);
      }, 1000);

      try {
        speech.synth.cancel();
        if (speech.synth.paused) speech.synth.resume();
        speech.synth.speak(u);
      } catch (e) {
        finish(false);
      }
    });
  }

  function getAudio() {
    if (!speech.audio) {
      var A = window.Audio || window.HTMLAudioElement;
      if (!A) return null;
      speech.audio = new A();
      speech.audio.preload = 'auto';
      speech.audio.style.display = 'none';
      if (document.body) document.body.appendChild(speech.audio);
    }
    return speech.audio;
  }

  function playOnline(text, token) {
    return new Promise(function (resolve) {
      var a = getAudio();
      if (!a) { resolve(false); return; }

      var settled = false;
      var timer = null;
      function finish(ok) {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        resolve(token === speech.token ? ok : false);
      }

      a.onplaying = function () { finish(true); };
      a.ontimeupdate = function () { if (a.currentTime > 0) finish(true); };
      a.onerror = function () { finish(false); };

      try {
        a.pause();
        a.src = 'https://dict.youdao.com/dictvoice?audio=' + encodeURIComponent(text) + '&type=2';
        a.load();
        var p = a.play();
        if (p && typeof p.then === 'function') {
          p.then(function () { finish(true); }).catch(function () { finish(false); });
        }
      } catch (e) {
        finish(false);
        return;
      }

      timer = setTimeout(function () {
        if (!a.paused && a.currentTime > 0) finish(true);
        else finish(false);
      }, 1800);
    });
  }

  function speak(text, force) {
    var token = ++speech.token;
    if (!force && !state.settings.voice) {
      stopSpeech();
      return Promise.resolve({ ok: false, engine: 'muted' });
    }

    var t = cleanForSpeech(text);
    if (!t) return Promise.resolve({ ok: false, engine: 'empty' });

    try { if (synthAvailable()) speech.synth.cancel(); } catch (e) { /* noop */ }
    try { if (speech.audio) speech.audio.pause(); } catch (e) { /* noop */ }

    var onlineOn = state.settings.onlineAudio !== false;
    var vs = speech.voices.length ? speech.voices : loadVoices();

    /* 没有系统音色时直接走在线音频，确保 play() 仍在用户点击的手势内；
       在线关闭时才硬着头皮尝试系统默认音色。 */
    var trySynth = synthAvailable() &&
      (vs.length > 0 || !onlineOn) &&
      (!speech.synthBroken || !onlineOn);

    function online() {
      if (!onlineOn) {
        speech.lastEngine = 'none';
        return Promise.resolve({ ok: false, engine: 'none' });
      }
      return playOnline(t, token).then(function (ok) {
        if (token !== speech.token) return { ok: false, engine: 'stale' };
        speech.lastEngine = ok ? 'online' : 'none';
        return { ok: ok, engine: ok ? 'online' : 'none' };
      });
    }

    if (trySynth) {
      return speakSynth(t, token).then(function (ok) {
        if (token !== speech.token) return { ok: false, engine: 'stale' };
        if (ok) {
          speech.synthBroken = false;
          speech.lastEngine = 'system';
          return { ok: true, engine: 'system' };
        }
        speech.synthBroken = true;
        return online();
      });
    }

    return online();
  }

  function stopSpeech() {
    speech.token++;
    try { if (synthAvailable()) speech.synth.cancel(); } catch (e) { /* noop */ }
    try { if (speech.audio) speech.audio.pause(); } catch (e) { /* noop */ }
  }

  /* ---------------- 对错音效（Web Audio 合成，无需外部音频文件） ---------------- */

  var fxAudio = { ctx: null };

  function getFxContext() {
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try {
      if (!fxAudio.ctx) fxAudio.ctx = new AC();
      if (fxAudio.ctx.state === 'suspended' && fxAudio.ctx.resume) fxAudio.ctx.resume();
      return fxAudio.ctx;
    } catch (e) {
      return null;
    }
  }

  function fxTone(ctx, freq, startAt, dur, type, peak) {
    try {
      var o = ctx.createOscillator();
      var g = ctx.createGain();
      o.type = type || 'sine';
      o.frequency.setValueAtTime(freq, startAt);
      g.gain.setValueAtTime(0.0001, startAt);
      g.gain.exponentialRampToValueAtTime(peak || 0.16, startAt + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, startAt + dur);
      o.connect(g);
      g.connect(ctx.destination);
      o.start(startAt);
      o.stop(startAt + dur + 0.02);
    } catch (e) { /* noop */ }
  }

  /* 返回音效结束后 resolve 的 Promise（总开关关闭时立即 resolve(0)） */
  function playJudgeSfx(isCorrect) {
    if (!state.settings.voice) return Promise.resolve(0);
    var ctx = getFxContext();
    var durMs = isCorrect ? 250 : 320;
    if (!ctx) {
      return new Promise(function (resolve) { setTimeout(function () { resolve(durMs); }, durMs); });
    }
    var now = ctx.currentTime;
    if (isCorrect) {
      fxTone(ctx, 659.25, now, 0.10, 'triangle', 0.18);
      fxTone(ctx, 987.77, now + 0.085, 0.16, 'triangle', 0.18);
    } else {
      fxTone(ctx, 293.66, now, 0.13, 'triangle', 0.17);
      fxTone(ctx, 196.0, now + 0.11, 0.21, 'triangle', 0.17);
    }
    return new Promise(function (resolve) {
      setTimeout(function () { resolve(durMs); }, durMs);
    });
  }

  /* ---------------- 播到「播完」才 resolve 的朗读（用于拼写提交后等待） ---------------- */

  function synthUntilEnd(text, token) {
    return new Promise(function (resolve) {
      var settled = false, started = false, startTimer = null, endTimer = null;
      function finish(ok) {
        if (settled) return;
        settled = true;
        if (startTimer) clearTimeout(startTimer);
        if (endTimer) clearTimeout(endTimer);
        resolve(ok);
      }
      if (token !== speech.token) { finish(false); return; }
      var u;
      try {
        u = new speech.Utterance(text);
        u.lang = 'en-US';
        u.rate = 1;
        u.pitch = 1;
        u.volume = 1;
        if (!speech.voice) loadVoices();
        if (speech.voice) u.voice = speech.voice;
      } catch (e) { finish(false); return; }

      u.onstart = function () { started = true; };
      u.onend = function () { finish(token === speech.token); };
      u.onerror = function () { finish(false); };

      /* 1200ms 仍未开始读 → 视为系统语音不可用，触发在线回退 */
      startTimer = setTimeout(function () {
        if (started || token !== speech.token) return;
        try { speech.synth.cancel(); } catch (e) { /* noop */ }
        finish(false);
      }, 1200);
      endTimer = setTimeout(function () { finish(true); }, Math.max(8000, text.length * 550));

      try {
        speech.synth.cancel();
        if (speech.synth.paused) speech.synth.resume();
        speech.synth.speak(u);
      } catch (e) { finish(false); }
    });
  }

  function playOnlineEnd(text, token) {
    return new Promise(function (resolve) {
      var a = getAudio();
      if (!a) { resolve(false); return; }
      var settled = false, started = false, startTimer = null, endTimer = null;
      function finish(ok) {
        if (settled) return;
        settled = true;
        clearTimeout(startTimer);
        clearTimeout(endTimer);
        a.onended = null;
        a.onerror = null;
        try { a.pause(); } catch (e) { /* noop */ }
        resolve(ok);
      }
      a.onplaying = function () { started = true; };
      a.ontimeupdate = function () { if (a.currentTime > 0) started = true; };
      a.onended = function () { finish(token === speech.token); };
      a.onerror = function () { finish(false); };

      startTimer = setTimeout(function () { if (!started) finish(false); }, 3000);
      endTimer = setTimeout(function () { finish(true); }, Math.max(10000, text.length * 650));

      try {
        a.pause();
        a.src = 'https://dict.youdao.com/dictvoice?audio=' + encodeURIComponent(text) + '&type=2';
        a.load();
        var p = a.play();
        if (p && typeof p.then === 'function') p.catch(function () { finish(false); });
      } catch (e) { finish(false); }
    });
  }

  function speakWordAndWait(text) {
    var clean = cleanForSpeech(text);
    if (!state.settings.voice) return Promise.resolve({ ok: false, engine: 'muted' });
    if (!clean) return Promise.resolve({ ok: false, engine: 'empty' });

    var token = ++speech.token;
    try { if (synthAvailable()) speech.synth.cancel(); } catch (e) { /* noop */ }
    try { if (speech.audio) speech.audio.pause(); } catch (e) { /* noop */ }

    var onlineOn = state.settings.onlineAudio !== false;
    var vs = speech.voices.length ? speech.voices : loadVoices();
    var trySynth = synthAvailable() &&
      (vs.length > 0 || !onlineOn) &&
      (!speech.synthBroken || !onlineOn);

    function online() {
      if (!onlineOn) return Promise.resolve({ ok: false, engine: 'none' });
      return playOnlineEnd(clean, token).then(function (ok) {
        if (token !== speech.token) return { ok: false, engine: 'stale' };
        return { ok: ok, engine: ok ? 'online' : 'none' };
      });
    }

    if (trySynth) {
      return synthUntilEnd(clean, token).then(function (ok) {
        if (token !== speech.token) return { ok: false, engine: 'stale' };
        if (ok) { speech.synthBroken = false; return { ok: true, engine: 'system' }; }
        return online();
      });
    }
    return online();
  }

  if (synthAvailable()) {
    loadVoices();
    try { speech.synth.onvoiceschanged = handleVoicesChanged; } catch (e) { /* noop */ }
    try {
      if (typeof speech.synth.addEventListener === 'function') {
        speech.synth.addEventListener('voiceschanged', handleVoicesChanged);
      }
    } catch (e) { /* noop */ }
  }

  /* ----------------------------- 提示 / 弹窗 ----------------------------- */

  function toast(msg, kind) {
    var root = $('#toast-root');
    if (!root) return;
    while (root.children.length >= 3) root.removeChild(root.firstChild);
    var el = document.createElement('div');
    el.className = 'toast ' + (kind || '');
    el.textContent = msg;
    root.appendChild(el);
    setTimeout(function () {
      el.classList.add('out');
      setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 260);
    }, 2200);
  }

  function clearToasts() {
    var root = $('#toast-root');
    if (root) root.innerHTML = '';
  }

  function confirmDialog(opts) {
    return new Promise(function (resolve) {
      var root = $('#modal-root');
      root.innerHTML =
        '<div class="modal-backdrop">' +
          '<div class="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title">' +
            '<h2 id="modal-title">' + esc(opts.title) + '</h2>' +
            '<p>' + (opts.body || '') + '</p>' +
            '<div class="modal-actions">' +
              '<button type="button" class="btn btn-ghost btn-sm" data-modal="cancel">' + esc(opts.cancelText || '取消') + '</button>' +
              '<button type="button" class="btn ' + (opts.danger ? 'btn-danger' : 'btn-primary') + ' btn-sm" data-modal="ok">' + esc(opts.confirmText || '确认') + '</button>' +
            '</div>' +
          '</div>' +
        '</div>';

      var done = false;
      function close(v) {
        if (done) return;
        done = true;
        root.innerHTML = '';
        resolve(v);
      }
      $('[data-modal="ok"]', root).addEventListener('click', function () { close(true); });
      $('[data-modal="cancel"]', root).addEventListener('click', function () { close(false); });
      $('.modal-backdrop', root).addEventListener('click', function (e) {
        if (e.target === e.currentTarget) close(false);
      });
      setTimeout(function () {
        var btn = $('[data-modal="' + (opts.danger ? 'cancel' : 'ok') + '"]', root);
        if (btn) btn.focus();
      }, 30);
    });
  }

  function download(filename, text) {
    try {
      var blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
      return true;
    } catch (e) {
      toast('下载失败，请检查浏览器权限', 'bad');
      return false;
    }
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () {
        toast('已复制到剪贴板', 'good');
      }).catch(function () { fallbackCopy(text); });
    } else {
      fallbackCopy(text);
    }
  }
  function fallbackCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { ta.setSelectionRange(0, text.length); } catch (e) { /* noop */ }
    try {
      document.execCommand('copy');
      toast('已复制到剪贴板', 'good');
    } catch (e) {
      toast('复制失败，请手动选择文本', 'bad');
    }
    document.body.removeChild(ta);
  }

  /* ----------------------------- 导航 / 外壳 ----------------------------- */

  var App = {
    route: { name: 'home', params: [] },
    task: null,
    lockHash: null,
    pendingSearch: ''
  };

  var ROUTE_RENDERERS = {
    home: viewHome,
    learn: viewLearnIntro,
    review: viewReviewIntro,
    exam: viewExamIntro,
    files: function (params) { if (window.VaultPage) window.VaultPage.render(params); },
    slash: viewSlashIntro,
    recite: viewReciteIntro,
    reslash: viewReslashIntro,
    phrases: viewPhrases,
    wordbook: viewWordbook,
    slashed: viewSlashed,
    'wrong-rank': viewWrongRank,
    'wrong-book': viewWrongBook,
    'mistake-book': viewMistakeBook,
    records: viewRecords,
    export: viewExport,
    settings: viewSettings
  };

  function parseRoute() {
    var raw = (location.hash || '').replace(/^#\/?/, '');
    var parts = raw.split('/').filter(Boolean).map(function (s) {
      try { return decodeURIComponent(s); } catch (e) { return s; }
    });
    return { name: parts[0] || 'home', params: parts.slice(1) };
  }

  function render() {
    var route = parseRoute();
    var renderer = ROUTE_RENDERERS[route.name] || viewHome;
    App.route = route;

    updateChrome();

    try {
      renderer(route.params);
    } catch (err) {
      var view = $('#view');
      if (view) {
        view.innerHTML =
          '<div class="empty"><div class="empty-ico"><svg class="ic"><use href="#i-x"></use></svg></div>' +
          '<h2>页面出了点问题</h2><p>' + esc(err && err.message ? err.message : '未知错误') +
          '</p><a class="btn btn-ghost" href="#/home">回到首页</a></div>';
      }
      if (window.console) console.error(err);
    }

    window.scrollTo({ top: 0, behavior: 'auto' });
    closeSidebar();
  }

  function updateChrome() {
    var route = parseRoute();
    var meta = ROUTE_META[route.name] || ROUTE_META.home;
    var book = activeBookId();
    var due = arrange().due.size;

    $$('[data-route]').forEach(function (el) {
      var r = el.getAttribute('data-route');
      el.classList.toggle('is-active', r === route.name);
      if (r === route.name) el.setAttribute('aria-current', 'page');
      else el.removeAttribute('aria-current');
    });

    ['nav-due', 'side-due', 'top-due'].forEach(function (id) {
      var el = document.getElementById(id);
      if (!el) return;
      el.textContent = due > 99 ? '99+' : String(due);
      el.classList.toggle('is-hot', due > 0);
    });

    var hint = document.getElementById('side-hint');
    if (hint) {
      hint.textContent = due > 0
        ? '今天到期 ' + due + ' 词，先清复习'
        : '当前词书：' + bookName(book);
    }

    var totalEl = document.getElementById('foot-total');
    if (totalEl) totalEl.textContent = fmtNum(bookTotal());

    var bookTag = document.getElementById('top-book');
    if (bookTag) bookTag.textContent = bookName(book);

    var phraseLink = document.querySelector('.nav-link[data-route="phrases"]');
    if (phraseLink) phraseLink.style.display = anyBookHasGroups() ? '' : 'none';

    var crumb = document.getElementById('crumb-page');
    if (crumb) {
      if (route.name === 'records' && route.params.length) crumb.textContent = '记录明细';
      else crumb.textContent = meta[0];
    }

    document.title = meta[0] + ' · 3500 词计划';
  }

  function setView(html) {
    var view = $('#view');
    if (view) view.innerHTML = html;
  }

  function openSidebar() {
    var sidebar = $('#sidebar');
    var scrim = $('#sidebar-scrim');
    var btn = $('#menu-btn');
    if (!sidebar || !scrim) return;
    sidebar.classList.add('is-open');
    scrim.hidden = false;
    document.body.classList.add('nav-open');
    if (btn) btn.setAttribute('aria-expanded', 'true');
  }
  function closeSidebar() {
    var sidebar = $('#sidebar');
    var scrim = $('#sidebar-scrim');
    var btn = $('#menu-btn');
    if (!sidebar || !scrim) return;
    sidebar.classList.remove('is-open');
    scrim.hidden = true;
    document.body.classList.remove('nav-open');
    if (btn) btn.setAttribute('aria-expanded', 'false');
  }

  /* ----------------------------- 公共片段 ----------------------------- */

  function typeName(type) { return TYPE_NAME[type] || type; }

  function badge(type, extra) {
    return '<span class="badge ' + (TYPE_BADGE[type] || 'badge-recite') + '">' + esc(typeName(type)) + '</span>' +
      (extra ? ' ' + extra : '');
  }

  function emptyState(opts) {
    return '<div class="empty">' +
      '<div class="empty-ico"><svg class="ic"><use href="' + (opts.icon || '#i-book') + '"></use></svg></div>' +
      '<h2>' + esc(opts.title) + '</h2>' +
      '<p>' + (opts.desc || '') + '</p>' +
      (opts.action ? '<a class="btn btn-ghost" href="' + opts.action.href + '">' + esc(opts.action.label) + '</a>' : '') +
      '</div>';
  }

  function pageHead(title, desc, side) {
    return '<div class="page-head"><div><h1>' + esc(title) + '</h1>' +
      (desc ? '<p>' + desc + '</p>' : '') + '</div>' +
      (side ? '<div class="page-head-side">' + side + '</div>' : '') + '</div>';
  }

  function introPage(opts) {
    return '<div class="page-head"><div><span class="eyebrow">' + esc(opts.eyebrow) + '</span>' +
      '<h1>' + esc(opts.title) + '</h1><p>' + opts.desc + '</p></div></div>' +
      '<div class="intro-grid">' +
        '<div class="panel intro-panel">' +
          '<span class="eyebrow">Flow</span>' +
          '<h2>' + esc(opts.heading) + '</h2>' +
          '<p>' + opts.lead + '</p>' +
          (opts.extra || '') +
          '<div class="flow-list">' + opts.steps.map(function (s, i) {
            return '<div class="flow-step"><span class="flow-no">' + pad2(i + 1) + '</span>' +
              '<strong>' + esc(s[0]) + '</strong><span>' + esc(s[1]) + '</span></div>';
          }).join('') + '</div>' +
          (opts.note ? '<div class="notice"><svg class="ic"><use href="#i-spark"></use></svg><span>' + opts.note + '</span></div>' : '') +
          '<div class="intro-actions">' +
            '<button type="button" class="btn btn-primary btn-lg" data-action="' + opts.action + '">' +
              esc(opts.actionLabel) + '<svg class="ic"><use href="#i-arrow"></use></svg></button>' +
            (opts.secondary || '') +
          '</div>' +
        '</div>' +
        '<aside class="panel side-panel">' +
          '<h3>当前状态</h3>' +
          '<dl class="kv-list">' + opts.side.map(function (row) {
            return '<div class="kv"><dt>' + esc(row[0]) + '</dt><dd>' + row[1] + '</dd></div>';
          }).join('') + '</dl>' +
          '<div class="notice"><svg class="ic"><use href="#i-spark"></use></svg>' +
            '<span>所有进度保存在本机浏览器；换设备前到「设置 → 数据」复制或导出存档。</span></div>' +
        '</aside>' +
      '</div>';
  }

  function renderResult(opts) {
    clearToasts();
    var icon = opts.icon || 'i-check';
    var stats = opts.stats || [];
    setView(
      '<section class="result">' +
        '<div class="result-mark ' + (opts.tone || '') + '"><svg class="ic"><use href="#' + icon + '"></use></svg></div>' +
        '<h1>' + esc(opts.title) + '</h1>' +
        '<p>' + opts.desc + '</p>' +
        (stats.length ?
          '<div class="result-stats' + (stats.length >= 4 ? ' four' : '') + '">' + stats.map(function (s) {
            return '<div class="result-stat ' + (s.cls || '') + '"><span>' + esc(s.label) + '</span><strong>' +
              esc(s.value) + '</strong></div>';
          }).join('') + '</div>' : '') +
        (opts.note ? '<div class="result-note">' + opts.note + '</div>' : '') +
        '<div class="result-actions">' + (opts.actions || []).map(function (a) {
          if (a.action) {
            return '<button type="button" class="btn ' + (a.primary ? 'btn-primary' : 'btn-ghost') + '" data-action="' + a.action + '">' +
              esc(a.label) + '</button>';
          }
          return '<a class="btn ' + (a.primary ? 'btn-primary' : 'btn-ghost') + '" href="' + a.href + '">' +
            esc(a.label) + '</a>';
        }).join('') + '</div>' +
      '</section>'
    );
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  function bookSwitchHtml() {
    return '<div class="book-switch" role="tablist" aria-label="选择词书">' + BOOK_IDS.map(function (id) {
      var b = BOOKS[id];
      var on = id === activeBookId();
      return '<button type="button" role="tab" aria-selected="' + (on ? 'true' : 'false') + '" class="book-pill' + (on ? ' is-active' : '') +
        '" data-action="switch-book" data-book="' + id + '">' +
        '<span class="book-pill-name">' + esc(b.name) + '</span>' +
        '<span class="book-pill-meta">' + fmtNum(b.items.length) + ' ' + (b.unit || '条') + '</span></button>';
    }).join('') + '</div>';
  }

  function moduleName(m) { return MODULE_TYPES[m.type] || m.type; }

  function finalCredentials() {
    var out = [];
    activeModules().forEach(function (m, i) {
      if (m.finalVerdict) out.push({ m: m, idx: i + 1 });
    });
    return out;
  }

  function settleRuleText() {
    var fc = finalCredentials();
    if (!fc.length) return '所有计分模块都通过才算背过';
    if (fc.length === 1) return '以第 ' + fc[0].idx + ' 部分「' + moduleName(fc[0].m) + '」走完重测后的最终结果为准（重测全部词取最后一轮）';
    var parts = fc.map(function (x) { return '第 ' + x.idx + ' 部分「' + moduleName(x.m) + '」'; }).join('、');
    return '需 ' + parts + ' 全部通过（各自走完重测后的最终结果；重测全部词取最后一轮）';
  }

  function moduleRuleShort(m) {
    if (m.type === 'recite') return '';
    if (!m.retestEnabled) return '不重测';
    return '错>' + m.retestErrorRate + '% 重测≤' + m.retestMax + '轮' + (m.retestScope === 'all' ? '·全部词' : '');
  }

  function flowChipsHtml() {
    var mods = activeModules();
    return '<div class="flow-chips">' + mods.map(function (m) {
      var rule = moduleRuleShort(m);
      return '<span class="flow-chip type-' + m.type + '"><b>' + esc(moduleName(m)) + '</b>' +
        (rule ? '<small>' + esc(rule) + '</small>' : '') +
        (m.finalVerdict ? '<em class="chip-final">凭据</em>' : '') + '</span>';
    }).join('<span class="flow-arrow">→</span>') + '</div>';
  }

  function moduleSummaryText(completed) {
    if (!completed || !completed.length) return '';
    return completed.map(function (c) {
      if (c.recite) return MODULE_TYPES[c.module.type];
      return MODULE_TYPES[c.module.type] + ' 对' + c.correct + '错' + c.wrong + (c.retests ? '（重测' + c.retests + '轮）' : '');
    }).join(' → ');
  }

  /* ----------------------------- 首页 ----------------------------- */

  function viewHome() {
    var book = activeBookId();
    var items = activeItems();
    var a = arrange();
    var slashed = 0, unslashed = 0, recited = 0;
    items.forEach(function (it) {
      if (state.slashed.has(it.no)) slashed++;
      if (state.unslashed.has(it.no)) unslashed++;
      if (state.recited.has(it.no)) recited++;
    });
    var total = items.length;
    var due = a.due.size;
    var pool = newPool().length;
    var remain = reciteRemain();
    var pct = total ? (slashed / total) * 100 : 0;
    var C = 2 * Math.PI * 60;
    var offset = C * (1 - Math.min(1, pct / 100));

    var hour = new Date().getHours();
    var greet = hour < 6 ? '夜深了' : hour < 11 ? '早上好' : hour < 14 ? '中午好' : hour < 18 ? '下午好' : '晚上好';
    var d = new Date();
    var dateLine = d.getFullYear() + ' 年 ' + (d.getMonth() + 1) + ' 月 ' + d.getDate() + ' 日 · ' + weekdayCN(todayISO());

    var unit = bookUnit(book);
    var todayTitle, todayDesc, primary, secondary;
    if (due > 0) {
      todayTitle = '先清掉 ' + due + ' 个到期复习';
      todayDesc = '以背生词那天为起点，按 ' + reviewDaysLabel() + ' 天算到期；复习完不重排。';
      primary = { href: '#/review', label: '开始复习' };
      secondary = { href: '#/learn', label: '现斩现学' };
    } else if (remain > 0) {
      todayTitle = '生词本里有 ' + remain + ' 个待背';
      todayDesc = '按你配置的「背生词流程」' + (BOOKS[book].hasGroups ? '按小条累计凑满 20（最后一组可超过 20）' : '抽 20 个') + '，逐模块过关；没过的按模块规则重测。';
      primary = { href: '#/recite', label: '开始背生词' };
      secondary = { href: '#/learn', label: '现斩现学' };
    } else {
      todayTitle = '词库里还有 ' + fmtNum(pool) + ' ' + unit + '待学';
      todayDesc = '现斩现学：先斩掉已经会的，不会的进生词本，再从里面' + (BOOKS[book].hasGroups ? '按小条累计凑满 20（最后一组可超过 20）' : '抽 20 个') + '按流程背。';
      primary = { href: '#/learn', label: '开始现斩现学' };
      secondary = book.hasGroups ? { href: '#/phrases', label: '词组专练' } : { href: '#/slash', label: '只斩不背' };
    }

    var recent = state.records.filter(function (r) { return r.book === book; }).slice().sort(cmpDesc).slice(0, 5);
    var recentHtml = recent.length ? recent.map(function (r) {
      var uniq = r.ids.length;
      var tags = (r.managed ? ' · 管理' : '') + (r.review ? ' · 复习' : '') +
        (isPracticeRecord(r) ? ' · 加练' : '') +
        (r.actions && r.actions.indexOf('期末测试') >= 0 ? ' · 期末测试' : '');
      return '<a class="recent-row" href="#/records/' + r.type + '/' + r.date + '/' + encodeURIComponent(r.id) + '">' +
        badge(r.type) +
        '<div class="recent-main"><strong>' + typeName(r.type) + ' · ' + uniq + ' ' + unit + '</strong>' +
        '<span>' + esc(fmtDateCN(r.date)) + ' ' + esc(r.time) + ' · ' + esc(r.id) + esc(tags) + '</span></div>' +
        '<div class="recent-meta"><b>' + relativeDays(daysBetween(r.date, todayISO())) + '</b></div>' +
        '</a>';
    }).join('') : '<div class="empty" style="border:0;padding:26px 10px"><p>还没有学习记录，先开一批' + (book.hasWords ? '新词' : '词组') + '吧。</p></div>';

    setView(
      '<section class="hello">' +
        '<div class="hello-top"><span class="eyebrow">' + dateLine + '</span>' + bookSwitchHtml() + '</div>' +
        '<h1>' + greet + '，今天也<em>斩</em>一点。</h1>' +
        '<p>当前词书：' + esc(bookName(book)) + ' · 共 ' + fmtNum(total) + ' ' + unit + ' · 已斩 ' + fmtNum(slashed) +
          ' · 生词本 ' + fmtNum(unslashed) + ' · 待复习 ' + fmtNum(due) +
          (a.reviewedToday && a.reviewedToday.size ? ' · 今日已复习 ' + fmtNum(a.reviewedToday.size) : '') + '</p>' +
      '</section>' +

      '<a class="vault-banner" href="#/files" aria-label="打开文件库存储与浏览">' +
        '<span class="vault-banner-ico"><svg class="ic"><use href="#i-folder"></use></svg></span>' +
        '<span class="vault-banner-copy"><strong>文件库 · 资料存储与在线浏览</strong><small>支持 Markdown 与 LaTeX 公式渲染 · 共 ' + ((window.VAULT_MANIFEST && window.VAULT_MANIFEST.files) ? window.VAULT_MANIFEST.files.length : 0) + ' 个文件</small></span>' +
        '<span class="vault-banner-go">进入文件库<svg class="ic"><use href="#i-arrow"></use></svg></span>' +
      '</a>' +

      '<section class="hero">' +
        '<div class="panel progress-panel">' +
          '<div class="ring-wrap">' +
            '<svg viewBox="0 0 140 140" aria-hidden="true">' +
              '<defs><linearGradient id="ringGrad" x1="0" y1="0" x2="1" y2="1">' +
                '<stop offset="0" stop-color="#f6c475"></stop><stop offset="1" stop-color="#d99a3f"></stop>' +
              '</linearGradient></defs>' +
              '<circle class="ring-track" cx="70" cy="70" r="60"></circle>' +
              '<circle class="ring-bar" cx="70" cy="70" r="60" stroke-dasharray="' + C.toFixed(1) +
                '" stroke-dashoffset="' + offset.toFixed(1) + '"></circle>' +
            '</svg>' +
            '<div class="ring-center"><strong>' + Math.round(pct) + '%</strong><span>已斩比例</span></div>' +
          '</div>' +
          '<div class="progress-copy">' +
            '<h2>已斩 <span>' + fmtNum(slashed) + '</span> / ' + fmtNum(total) + '</h2>' +
            '<p>生词本 ' + fmtNum(unslashed) + ' ' + unit + '，其中本轮已背 ' + fmtNum(recited) + ' ' + unit + '。</p>' +
            '<dl class="mini-stats">' +
              '<div class="mini-stat"><dt>今日待复习</dt><dd>' + due + '<small>' + unit + '</small></dd></div>' +
              '<div class="mini-stat"><dt>待学</dt><dd>' + fmtNum(pool) + '<small>' + unit + '</small></dd></div>' +
              '<div class="mini-stat"><dt>生词本待背</dt><dd>' + fmtNum(remain) + '<small>' + unit + '</small></dd></div>' +
              '<div class="mini-stat"><dt>' + (reviewMaxDay() ? reviewMaxDay() + ' 天内复习' : '复习中') + '</dt><dd>' + fmtNum(a.reviewing.size) + '<small>' + unit + '</small></dd></div>' +
            '</dl>' +
          '</div>' +
        '</div>' +

        '<div class="panel today-panel">' +
          '<span class="eyebrow">今日安排</span>' +
          '<h2>' + esc(todayTitle) + '</h2>' +
          '<p>' + esc(todayDesc) + '</p>' +
          '<div class="today-actions">' +
            '<a class="btn btn-primary" href="' + primary.href + '">' + esc(primary.label) +
              '<svg class="ic"><use href="#i-arrow"></use></svg></a>' +
            '<a class="btn btn-ghost" href="' + secondary.href + '">' + esc(secondary.label) + '</a>' +
          '</div>' +
        '</div>' +
      '</section>' +

      '<div class="section-head"><h2>学习入口</h2><a href="#/records">查看记录<svg class="ic"><use href="#i-arrow"></use></svg></a></div>' +
      '<section class="action-grid">' +
        actionCard('#/learn', 'i-spark', '', '现斩现学', '初筛 100，再按流程背 20') +
        actionCard('#/review', 'i-rotate', 'blue', '复习单词', due > 0 ? due + ' 词今天到期' : '今天暂无到期') +
        actionCard('#/exam', 'i-check', 'red', '期末测试', '生词本全部 ' + fmtNum(unslashed) + ' ' + unit + ' 重测一遍') +
        actionCard('#/slash', 'i-zap', 'red', '斩！', '批量初筛，只分类不背') +
        actionCard('#/recite', 'i-layers', 'green', '背生词', BOOKS[book].hasGroups ? '生词本凑满 20 小条，模块可配' : '生词本抽 20，模块可配') +
        actionCard('#/reslash', 'i-refresh', 'blue', '重斩生词', '会的毕业，错的保持原状') +
        (anyBookHasGroups() ? actionCard('#/phrases', 'i-grid', 'cyan', '词组专练', '相似词组捆绑打乱测试') : '') +
        actionCard('#/wordbook', 'i-book', 'green', '生词本', fmtNum(unslashed) + ' 条，查看/管理') +
        actionCard('#/slashed', 'i-check', 'red', '已斩列表', fmtNum(slashed) + ' 条，查看/管理') +
        actionCard('#/wrong-rank', 'i-chart', 'red', '错词榜', '按重测错误率排序') +
        actionCard('#/wrong-book', 'i-book', 'blue', '错词本', fmtNum(state.wrongBook.size) + ' 词 · 阈值自动加入') +
        actionCard('#/mistake-book', 'i-clip', 'cyan', '错题本', '按题型收录错题明细') +
        actionCard('#/records', 'i-chart', '', '学习记录', '四大类 · 日期 · 记录') +
        actionCard('#/files', 'i-folder', 'cyan', '文件库', 'Markdown / LaTeX 在线浏览') +
      '</section>' +

      '<div class="section-head"><h2>最近动态</h2><a href="#/records">全部记录<svg class="ic"><use href="#i-arrow"></use></svg></a></div>' +
      '<section class="split">' +
        '<div class="panel recent-panel">' + recentHtml + '</div>' +
        '<aside class="panel tip-panel">' +
          '<span class="eyebrow">流程</span>' +
          '<h2>背生词流程可以自己排</h2>' +
          flowChipsHtml() +
          '<p class="small muted" style="margin-top:10px">背生词和现斩现学的背诵阶段共用这套模块；顺序、数量、每个模块的重测规则都在「设置 → 背生词流程」里改。</p>' +
        '</aside>' +
      '</section>'
    );
  }

  function actionCard(href, icon, tone, title, desc) {
    return '<a class="action-card" href="' + href + '">' +
      '<span class="action-ico ' + tone + '"><svg class="ic"><use href="#' + icon + '"></use></svg></span>' +
      '<span class="action-body"><strong>' + esc(title) + '</strong><span>' + esc(desc) + '</span></span>' +
      '<span class="go"><svg class="ic"><use href="#i-arrow"></use></svg></span>' +
      '</a>';
  }

  /* ----------------------------- 介绍页 ----------------------------- */

  function viewLearnIntro() {
    var pool = newPool();
    var a = arrange();
    var book = activeBookId();
    var hasGroups = !!(BOOKS[book] && BOOKS[book].hasGroups);
    var unit = bookUnit(book);
    if (!pool.length) {
      setView(pageHead('现斩现学', '先斩后学：会的直接斩掉，不会的进生词本，再当场背一批。') +
        emptyState({
          icon: '#i-spark',
          title: '没有可现斩现学的' + unit + '了',
          desc: '当前词书的所有' + unit + '都已在「已斩」或「生词本」里。可以去背生词，或到设置里重置进度。',
          action: { href: '#/recite', label: '去背生词' }
        }));
      return;
    }

    var steps = [
      ['抽词初筛', '从 ' + fmtNum(pool.length) + ' 个待学' + unit + '里随机抽 ' + Math.min(SCREEN_BATCH, pool.length) + ' 个'],
      ['斩 / 进生词本', '会 → 加入已斩并记入「斩」记录；不会 → 进生词本'],
      ['现学', hasGroups
        ? '从筛出的生词里按小条累计凑满 20（普通词 1 条，捆绑组按组内短语数，超过 20 不再加下一组），按下面的流程走'
        : '从筛出的生词里抽 ' + Math.min(STUDY_BATCH, pool.length) + ' 个，按下面的流程走'],
      ['流程收尾', '没过的词按各自模块的重测规则处理'],
      ['结算', '整批流程完成后，通过的词记入「背生词」记录；不产生单独的现斩现学记录']
    ];

    setView(introPage({
      eyebrow: 'Learn · 现斩现学',
      title: '现斩现学',
      desc: '斩和背分开记账，流程自己排。',
      heading: hasGroups ? '现斩现学，一批凑满 20 小条' : '现斩现学，一批 20 个',
      lead: '初筛只回答「会 / 不会」，不占用记忆；筛出的生词立刻进入你配置的背生词流程。',
      extra: '<div class="flow-preview"><span class="small muted">当前流程</span>' + flowChipsHtml() + '</div>',
      steps: steps,
      action: 'flow-learn',
      actionLabel: '开始初筛 · ' + Math.min(SCREEN_BATCH, pool.length) + ' ' + unit,
      secondary: '<p class="small muted" style="margin-top:10px">初筛可随时退出，已作答的分类会保留。</p>',
      note: '会记入「斩」记录；流程完成记入「背生词」记录；两条记录分别记录，不再有单独的现斩现学记录。',
      side: [
        ['待学', fmtNum(pool.length) + '<small>' + unit + '</small>'],
        ['生词本', fmtNum(countActiveSet(state.unslashed)) + '<small>' + unit + '</small>'],
        ['今日待复习', fmtNum(a.due.size) + '<small>' + unit + '</small>']
      ]
    }));
  }

  function countActiveSet(set) {
    var n = 0;
    activeItems().forEach(function (it) { if (set.has(it.no)) n++; });
    return n;
  }

  function viewReviewIntro() {
    var a = arrange();
    var dueIds = Array.from(a.due);
    var unit = bookUnit(activeBookId());
    var preview = dueIds.slice(0, 8).map(function (no) {
      var it = ITEM_MAP.get(no);
      return it ? '<span class="badge">' + esc(it.w) + '</span>' : '';
    }).join(' ');
    var next = nextReview();
    var anchors = studyAnchors();
    var anchorCount = 0;
    activeItems().forEach(function (it) { if (anchors.has(it.no)) anchorCount++; });

    var maxDay = reviewMaxDay();

    if (!dueIds.length) {
      var doneToday = a.reviewedToday ? a.reviewedToday.size : 0;
      var donePrefix = doneToday ? '今天已复习的 ' + doneToday + ' ' + unit + '已从今日待复习中划掉。' : '';
      setView(pageHead('复习单词', reviewDays().length ? ('按 ' + reviewDaysLabel() + ' 天间隔排期，可在设置里修改。') : '还没有设置复习日，可在设置里填写。') +
        emptyState({
          icon: '#i-rotate',
          title: doneToday ? '今日复习已完成' : '今天没有需要复习的单词',
          desc: donePrefix + (next
            ? '下一次到期在 ' + esc(fmtDateCN(next.date)) + '（' + (next.days === 1 ? '明天' : next.days + ' 天后') + '）。<br>现在可以去现斩现学，或把生词本清一清。'
            : !reviewDays().length
              ? '还没有设置复习日：去「设置 → 复习间隔」填写从背生词当天起第几天复习（例如 1, 3, 5, 9）。'
              : anchorCount
                ? '最近的「背生词」记录已经过了全部复习节点（最长 ' + maxDay + ' 天）；重新背过的' + unit + '会从背生词当天重新起算。'
                : '还没有「背生词」记录；复习排期以背生词当天为起点计算。'),
          action: { href: '#/learn', label: '去现斩现学' }
        }));
      return;
    }

    setView(introPage({
      eyebrow: 'Review · 复习',
      title: '复习单词',
      desc: '今天到期的' + unit + '，全部过一遍。',
      heading: '今天有 ' + dueIds.length + ' 个' + unit + '到期',
      lead: '复习只测不教：以每条「背生词」记录的当天为起点，按 ' + reviewDaysLabel() + ' 天排期，今天到期的全部过一遍。',
      steps: [
        ['到期集合', '看最近一次「背生词」记录的日期，最近 ' + maxDay + ' 天内落在 ' + reviewDaysLabel() + ' 天节点上的就是到期'],
        ['逐词自测', '不看释义，先回忆，再点「会 / 不会」'],
        ['记录', '结果分别写入「重测通过」「重测不会」，并打上「复习」标签；来源是最近的背生词记录'],
        ['不改变身份', '复习不会改动「已斩 / 生词本」，也不会把到期日往后挪']
      ],
      action: 'flow-review',
      actionLabel: '开始复习 · ' + dueIds.length + ' ' + unit,
      note: '提示：' + (preview || '—'),
      side: [
        ['今日到期', dueIds.length + '<small>' + unit + '</small>'],
        [reviewMaxDay() ? reviewMaxDay() + ' 天内复习中' : '复习中', fmtNum(a.reviewing.size) + '<small>' + unit + '</small>'],
        ['生词本', fmtNum(countActiveSet(state.unslashed)) + '<small>' + unit + '</small>']
      ]
    }));
  }

  function viewSlashIntro() {
    var pool = newWordPoolForSlash();
    var unit = bookUnit(activeBookId());
    if (!pool.length) {
      setView(pageHead('斩！', '批量初筛：只分类，不背。') +
        emptyState({
          icon: '#i-zap',
          title: '所有' + unit + '都处理完了',
          desc: '新词池已经空了。去「重斩生词」清理生词本，或到设置里重置进度再开一轮。',
          action: { href: '#/reslash', label: '去重斩生词' }
        }));
      return;
    }

    setView(introPage({
      eyebrow: 'Slash · 斩',
      title: '斩！',
      desc: '快速过一遍所有还没分类的' + unit + '。',
      heading: '只回答会 / 不会',
      lead: '纯分类模式：不进入背诵流程，适合先摸清词库底子。已作答的' + unit + '立刻生效，中途退出也不丢。',
      steps: [
        ['待分类', fmtNum(pool.length) + ' 个既不在「已斩」也不在「生词本」的' + unit],
        ['会', '直接加入已斩，并记入「斩」记录'],
        ['不会', '放进生词本，之后可以「背生词」'],
        ['随时退出', '未作答的' + unit + '保持原状']
      ],
      action: 'flow-slash',
      actionLabel: '开始批量初筛 · ' + fmtNum(pool.length) + ' ' + unit,
      note: '词多的时候可以分几次做，进度是即时的；会记录为「斩」。',
      side: [
        ['待分类', fmtNum(pool.length) + '<small>' + unit + '</small>'],
        ['已斩', fmtNum(countActiveSet(state.slashed)) + '<small>' + unit + '</small>'],
        ['生词本', fmtNum(countActiveSet(state.unslashed)) + '<small>' + unit + '</small>']
      ]
    }));
  }

  function newWordPoolForSlash() {
    return activeItems().filter(function (it) {
      return !state.slashed.has(it.no) && !state.unslashed.has(it.no);
    }).map(function (it) { return it.no; });
  }

  function viewReciteIntro() {
    var book = activeBookId();
    var hasGroups = !!(BOOKS[book] && BOOKS[book].hasGroups);
    var unit = bookUnit(book);
    var subHead = hasGroups ? '从生词本凑满 20 小条（捆绑组按组内短语数累计），按你配置的流程背。' : '从生词本抽 20 个，按你配置的流程背。';
    var pool = activeItems().filter(function (it) {
      return state.unslashed.has(it.no) && !state.recited.has(it.no);
    }).map(function (it) { return it.no; });
    var resetBtn = countActiveSet(state.recited)
      ? '<button type="button" class="btn btn-ghost" data-action="reset-recite">重置本轮背词进度</button>'
      : '';

    if (!countActiveSet(state.unslashed)) {
      setView(pageHead('背生词', subHead) +
        emptyState({
          icon: '#i-layers',
          title: '生词本还是空的',
          desc: '先用「斩！」或「现斩现学」筛出一批不会的' + unit + '，它们会自动进入生词本。',
          action: { href: '#/slash', label: '去斩词' }
        }));
      return;
    }

    if (!pool.length) {
      setView(pageHead('背生词', subHead) +
        emptyState({
          icon: '#i-layers',
          title: '本轮生词已经全部背完',
          desc: '当前词书生词本共 ' + countActiveSet(state.unslashed) + ' ' + unit + '，本轮已背 ' + countActiveSet(state.recited) +
            ' ' + unit + '。可以重斩让会的毕业，或重置背词再刷一轮。',
          action: { href: '#/reslash', label: '去重斩生词' }
        }) + '<div style="text-align:center;margin-top:14px">' + resetBtn + '</div>');
      return;
    }

    setView(introPage({
      eyebrow: 'Recite · 背生词',
      title: '背生词',
      desc: hasGroups ? '按小条累计凑满 20（普通词 1 条，捆绑组按组内短语数，超过 20 不再加下一组），按模块顺序自动往下走。' : '一次 20 个，按模块顺序自动往下走。',
      heading: hasGroups ? '本轮还剩 ' + pool.length + ' ' + unit + '待背' : '本轮还剩 ' + pool.length + ' 个生词',
      lead: hasGroups
        ? '从生词本随机取若干' + unit + '，把捆绑组里的短语数累加起来，达到或超过 20 就停（最后一组可以超过 20，不再加下一组）。流程顺序、模块数量、每个模块的重测规则都在设置里独立配置。'
        : '从生词本里随机抽 ' + Math.min(STUDY_BATCH, pool.length) + ' 个。流程顺序、模块数量、每个模块的重测规则都在设置里独立配置。',
      extra: '<div class="flow-preview"><span class="small muted">当前流程</span>' + flowChipsHtml() + '</div>',
      steps: [
        ['按流程走', '背诵模块手动完成；英译中 / 中译英拼写完成后自动进入下一部分'],
        ['上一部分结果', '下一部分左上角会用绿 / 红小字显示上一部分对几个、错几个'],
        ['模块重测', '每个英译中 / 拼写模块独立判断：错误率超过设定值时按「重测范围」重测（只测没过的词 / 全部词），最多到次数上限'],
        ['结算', '计入已背：' + settleRuleText()]
      ],
      action: 'flow-recite',
      actionLabel: hasGroups ? '开始背这一批 · 小条凑满 20' : '开始背这一批 · ' + Math.min(STUDY_BATCH, pool.length) + ' ' + unit,
      secondary: resetBtn,
      note: '背生词和现斩现学的背诵阶段共用同一套流程配置。',
      side: [
        ['生词本', fmtNum(countActiveSet(state.unslashed)) + '<small>' + unit + '</small>'],
        ['本轮待背', fmtNum(pool.length) + '<small>' + unit + '</small>'],
        ['本轮已背', fmtNum(countActiveSet(state.recited)) + '<small>' + unit + '</small>']
      ]
    }));
  }

  function viewExamIntro() {
    var book = activeBookId();
    var unit = bookUnit(book);
    var total = countActiveSet(state.unslashed);
    var bookItems = activeItems().filter(function (it) { return state.unslashed.has(it.no); });
    var groups = 0, phrases = 0;
    bookItems.forEach(function (it) {
      if (isGroupItem(it)) { groups++; phrases += (it.phrases || []).length; }
    });

    if (!total) {
      setView(pageHead('期末测试', '把生词本里的全部内容一次性重测一遍，记入重测记录。') +
        emptyState({
          icon: '#i-check',
          title: '生词本是空的',
          desc: '生词本里目前没有' + unit + '。先用「斩！」或「现斩现学」把不会的筛进生词本，再来做期末测试。',
          action: { href: '#/slash', label: '去斩词' }
        }));
      return;
    }

    setView(introPage({
      eyebrow: 'Final · 期末测试',
      title: '期末测试',
      desc: '生词本全量测试，一次测完。',
      heading: '生词本全部 ' + total + ' ' + unit + '测试一遍',
      lead: '把生词本里的所有' + unit + '全部过一遍，结果记入「重测通过 / 重测不会」并打「期末测试」标签。',
      steps: [
        ['全量抽取', '当前词书生词本里的 ' + total + ' ' + unit + '全部参加，顺序每次重新打乱'],
        ['逐词自测', '先回忆，再点「会 / 不会」（捆绑组内逐条判 ✓ / ✗）'],
        ['记录', '通过的记入「重测通过」、不会的记入「重测不会」，带「期末测试」标签并链接来源背生词记录'],
        ['不改变身份', '不改动「已斩 / 生词本 / 本轮已背」，也不影响复习排期']
      ],
      action: 'flow-exam',
      actionLabel: '开始期末测试 · ' + total + ' ' + unit,
      secondary: '<p class="small muted" style="margin-top:10px">中途退出只记录已作答的部分，未作答的保持原状。</p>',
      note: groups ? ('其中捆绑组 ' + groups + ' 组、组内短语 ' + phrases + ' 条；捆绑组按整组 1 ' + unit + ' 计。') : '提示：顺序每次进入都会重新打乱。',
      side: [
        ['生词本', fmtNum(total) + '<small>' + unit + '</small>'],
        ['本轮已背', fmtNum(countActiveSet(state.recited)) + '<small>' + unit + '</small>'],
        ['生词本外', fmtNum(Math.max(0, bookTotal() - countActiveSet(state.unslashed))) + '<small>' + unit + '</small>']
      ]
    }));
  }

  function viewReslashIntro() {
    var book = activeBookId();
    var unit = bookUnit(book);
    var count = countActiveSet(state.unslashed);
    if (!count) {
      setView(pageHead('重斩生词', '把生词本重新过一遍，会的毕业。') +
        emptyState({
          icon: '#i-refresh',
          title: '生词本是空的',
          desc: '没有可以重斩的' + unit + '。先去筛一批生词吧。',
          action: { href: '#/slash', label: '去斩词' }
        }));
      return;
    }

    setView(introPage({
      eyebrow: 'Re-slash · 重斩',
      title: '重斩生词',
      desc: '生词本 ' + fmtNum(count) + ' ' + unit + '，一次重新分类。',
      heading: '会的毕业，错的完全不动',
      lead: '重斩只处理答「会」的' + unit + '：移出生词本并加入已斩。答「不会」的' + unit + '不做任何操作，也不计入本轮已背。',
      steps: [
        ['全部生词', '把生词本里的 ' + fmtNum(count) + ' 个' + unit + '全部列出'],
        ['会', '毕业：移出生词本，加入已斩，记入「斩」记录'],
        ['不会', '不做任何操作：仍在生词本，不加入本轮已背'],
        ['未作答', '保持原状态，不产生任何变化']
      ],
      action: 'flow-reslash',
      actionLabel: '开始重斩 · ' + fmtNum(count) + ' ' + unit,
      note: '答错的' + unit + '不会被标记为已背，也不会被移出生词本。',
      side: [
        ['生词本', fmtNum(count) + '<small>' + unit + '</small>'],
        ['本轮待背', fmtNum(reciteRemain()) + '<small>' + unit + '</small>'],
        ['已斩', fmtNum(countActiveSet(state.slashed)) + '<small>' + unit + '</small>']
      ]
    }));
  }

  /* ----------------------------- 词组 / 词库管理 ----------------------------- */

  function itemBadgesHtml(no) {
    var out = '';
    if (state.slashed.has(no)) out += '<span class="status-chip slash">已斩</span>';
    if (state.unslashed.has(no)) out += '<span class="status-chip book">生词本</span>';
    if (state.recited.has(no)) out += '<span class="status-chip recited">已背</span>';
    if (state.wrongBook && state.wrongBook.has(no)) out += '<span class="status-chip wrongbook">错词本</span>';
    if (state.mistakeBook && mistakeInBook(no)) out += '<span class="status-chip mistakebook">错题本</span>';
    if (!out) out = '<span class="status-chip new">新词</span>';
    return out;
  }

  function mistakeInBook(no) { return mistakeKeysFor(no).length > 0; }

  function manageButtonsHtml(no, opts) {
    var inBook = state.unslashed.has(no);
    var inSlash = state.slashed.has(no);
    var inRec = state.recited.has(no);
    var inWB = state.wrongBook.has(no);
    var inMB = mistakeInBook(no);
    var showRetest = !(opts && opts.showRetest === false);
    return '<div class="mb-row">' +
      '<button type="button" class="mbtn' + (inBook ? ' is-on' : '') + '" data-action="manage" data-no="' + no +
        '" data-op="' + (inBook ? 'out-book' : 'to-book') + '">' + (inBook ? '移出生词本' : '移入生词本') + '</button>' +
      '<button type="button" class="mbtn' + (inSlash ? ' is-on' : '') + '" data-action="manage" data-no="' + no +
        '" data-op="' + (inSlash ? 'unslash' : 'slash') + '">' + (inSlash ? '取消斩' : '斩') + '</button>' +
      '<span class="mseg">' +
        '<button type="button" class="mbtn mbtn-half' + (inRec ? ' is-on' : '') + '" data-action="manage" data-no="' + no + '" data-op="recited">已背</button>' +
        '<button type="button" class="mbtn mbtn-half' + (!inRec ? ' is-on' : '') + '" data-action="manage" data-no="' + no + '" data-op="unrecited">未背</button>' +
      '</span></div>' +
      '<div class="mb-row mb-row-sub">' +
      '<button type="button" class="mbtn mbtn-wb' + (inWB ? ' is-on' : '') + '" data-action="manage" data-no="' + no +
        '" data-op="' + (inWB ? 'out-wrongbook' : 'to-wrongbook') + '">' + (inWB ? '移出错词本' : '移入错词本') + '</button>' +
      '<button type="button" class="mbtn mbtn-mb' + (inMB ? ' is-on' : '') + '" data-action="manage" data-no="' + no +
        '" data-op="' + (inMB ? 'out-mistake' : 'to-mistake') + '">' + (inMB ? '移出错题本' : '加入错题本') + '</button>' +
      (showRetest
        ? '<button type="button" class="mbtn mbtn-go" data-action="retest-one" data-no="' + no + '" title="单独重测此词">重测</button>' +
          '<button type="button" class="mbtn mbtn-go mbtn-prac" data-action="practice-one" data-no="' + no + '" title="按加练流程练习此词">加练</button>'
        : '') +
      '</div>';
  }

  function itemBriefHtml(it) {
    if (isGroupItem(it)) {
      return '<div class="m-title"><span class="m-word">' + esc(it.title) + '</span><span class="wl-imp">词组</span></div>' +
        '<div class="m-phrases">' + it.phrases.map(function (ph) {
          return '<div class="m-phrase"><span class="mp-en">' + esc(ph.w) + '</span>' +
            (ph.p ? '<small>' + esc(ph.p) + '</small>' : '') + '<em>' + esc(ph.e) + '</em></div>';
        }).join('') + '</div>';
    }
    return '<div class="m-line"><span class="m-word">' + esc(it.w) + '</span>' +
      (it.p ? '<span class="m-phon">' + esc(it.p) + '</span>' : '') +
      (it.imp ? '<span class="wl-imp">重点</span>' : '') + '</div>' +
      '<div class="m-meaning">' + esc(it.e) + '</div>';
  }

  function manageRowHtml(it, opts) {
    var search = (it.w + ' ' + it.e + ' ' + (it.phrases ? it.phrases.map(function (p) { return p.w + ' ' + p.e; }).join(' ') : '')).toLowerCase();
    var infoExtra = (opts && opts.infoExtra) ? (typeof opts.infoExtra === 'function' ? opts.infoExtra(it.no) : String(opts.infoExtra)) : '';
    return '<div class="manage-row" data-no="' + it.no + '" data-search="' + esc(search) + '">' +
      '<div class="manage-info">' + infoExtra + itemBriefHtml(it) + '</div>' +
      '<div class="manage-side">' +
        '<div class="manage-tags">' + itemBadgesHtml(it.no) + '</div>' +
        '<div class="manage-btns">' + manageButtonsHtml(it.no, opts) + '</div>' +
      '</div>' +
    '</div>';
  }

  function manageListHtml(items, opts) {
    if (!items.length) return '';
    var noret = !!(opts && opts.showRetest === false);
    return '<div class="panel manage-panel"' + (noret ? ' data-noret="1"' : '') + '>' +
      '<div class="manage-toolbar">' +
        '<input type="search" id="word-search" class="search-input" placeholder="搜索单词 / 释义 / 词组…" autocomplete="off">' +
        '<span class="search-count" id="search-count">共 ' + items.length + ' 条</span>' +
      '</div>' +
      '<div class="manage-list" id="manage-list">' + items.map(function (it) { return manageRowHtml(it, opts); }).join('') + '</div>' +
    '</div>';
  }

  function bindManageSearch() {
    var input = document.getElementById('word-search');
    if (!input) return;
    var countEl = document.getElementById('search-count');
    var q = App.pendingSearch || '';
    if (q) input.value = q;
    function apply() {
      var v = String(input.value || '').trim().toLowerCase();
      var rows = $$('#manage-list .manage-row');
      var shown = 0;
      rows.forEach(function (row) {
        var hit = !v || (row.getAttribute('data-search') || '').indexOf(v) >= 0;
        row.hidden = !hit;
        if (hit) shown++;
      });
      if (countEl) countEl.textContent = v ? ('筛选 ' + shown + ' / ' + rows.length + ' 条') : ('共 ' + rows.length + ' 条');
    }
    input.addEventListener('input', apply);
    App.pendingSearch = '';
    apply();
  }

  function viewWordbook() {
    var items = activeItems().filter(function (it) { return state.unslashed.has(it.no); });
    var unit = bookUnit(activeBookId());
    if (!items.length) {
      setView(pageHead('生词本', '管理当前词书里所有「不会」的' + unit + '。') +
        emptyState({
          icon: '#i-book',
          title: '生词本是空的',
          desc: '在「斩！」「现斩现学」或「重斩生词」里标记为不会的' + unit + '会进入这里。',
          action: { href: '#/slash', label: '去斩词' }
        }));
      return;
    }
    setView(
      pageHead('生词本', '当前词书 ' + esc(bookName(activeBookId())) + ' · 共 ' + items.length + ' ' + unit +
        '。每个' + unit + '后面可直接管理：移出 / 移入生词本、斩 / 取消斩、标记已背 / 未背。') +
      manageListHtml(items, { showRetest: false })
    );
    bindManageSearch();
  }

  function viewSlashed() {
    var items = activeItems().filter(function (it) { return state.slashed.has(it.no); });
    var unit = bookUnit(activeBookId());
    if (!items.length) {
      setView(pageHead('已斩列表', '查看和管理当前词书里已经斩掉的' + unit + '。') +
        emptyState({
          icon: '#i-check',
          title: '还没有已斩的' + unit,
          desc: '初筛时标记为「会」的' + unit + '会进入这里。',
          action: { href: '#/slash', label: '去斩词' }
        }));
      return;
    }
    setView(
      pageHead('已斩列表', '当前词书 ' + esc(bookName(activeBookId())) + ' · 共 ' + fmtNum(items.length) + ' ' + unit +
        '。可以取消斩、移入生词本或标记已背 / 未背。') +
      manageListHtml(items, { showRetest: false })
    );
    bindManageSearch();
  }

  function viewPhrases() {
    var book = activeBook();
    var groups = activeItems().filter(function (it) { return isGroupItem(it); });
    if (!groups.length) {
      var other = BOOK_IDS.filter(function (id) { return id !== book.id && BOOKS[id].hasGroups; })[0];
      setView(pageHead('词组专练', '当前词书里没有捆绑词组。') +
        emptyState({
          icon: '#i-grid',
          title: '这本书里没有捆绑词组',
          desc: other
            ? '你可以给当前词书加上词组（在 data/phrases.js 里按 bound: true 捆绑），或切换到「' + esc(BOOKS[other].name) + '」。'
            : '在 data/books.js 里给词书加上 phrases，并把词组组的 bound 设为 true 即可捆绑。',
          action: other ? { href: '#', label: '切换到' + BOOKS[other].name } : null
        }));
      var btn = document.querySelector('#view .empty .btn');
      if (btn && other) {
        btn.setAttribute('data-action', 'switch-book');
        btn.setAttribute('data-book', other);
        btn.setAttribute('href', 'javascript:void(0)');
      }
      return;
    }
    var cards = groups.map(function (it) {
      var ordered = shuffle(it.phrases.map(function (_, k) { return k; })).map(function (k) { return it.phrases[k]; });
      return '<article class="panel phrase-card" data-no="' + it.no + '">' +
        '<div class="phrase-head">' +
          '<div><h2>' + esc(it.title) + '</h2><span class="small muted">' + it.phrases.length + ' 个词组 · 组内顺序每次打乱</span></div>' +
          '<div class="manage-tags">' + itemBadgesHtml(it.no) + '</div>' +
        '</div>' +
        '<div class="phrase-list">' + ordered.map(function (ph, k) {
          return '<div class="phrase-line"><span class="wp-no">' + (k + 1) + '</span>' +
            '<span class="pl-en">' + esc(ph.w) + '</span><span class="pl-zh">' + esc(ph.e) + '</span></div>';
        }).join('') + '</div>' +
        '<div class="phrase-actions">' +
          '<button type="button" class="btn btn-ghost btn-sm" data-action="phrase-test" data-no="' + it.no + '" data-mode="recite"><svg class="ic"><use href="#i-book"></use></svg>背诵</button>' +
          '<button type="button" class="btn btn-ghost btn-sm" data-action="phrase-test" data-no="' + it.no + '" data-mode="test"><svg class="ic"><use href="#i-layers"></use></svg>英译中</button>' +
          '<button type="button" class="btn btn-ghost btn-sm" data-action="phrase-test" data-no="' + it.no + '" data-mode="spell"><svg class="ic"><use href="#i-spark"></use></svg>拼写</button>' +
          '<span class="phrase-manage">' + manageButtonsHtml(it.no) + '</span>' +
        '</div>' +
      '</article>';
    }).join('');
    setView(
      pageHead('词组专练', '当前词书共 ' + groups.length + ' 组捆绑词组。每组是一个整体：背诵 / 测试时组内分别打乱；测试逐词组判 ✓ / ✗，只要有一个 ✗ 整组算错；加入生词本、已斩、已背时整组一起操作。') +
      '<div class="phrase-grid">' + cards + '</div>'
    );
  }

  /* ----------------------------- 记录 ----------------------------- */

  function recordSourceHtml(r) {
    var parts = [];
    (r.sourceIds || []).forEach(function (id) {
      var src = recordById(id);
      if (src) parts.push('<a class="source-link" href="#/records/' + src.type + '/' + src.date + '/' + encodeURIComponent(src.id) + '">' + esc(src.id) + '</a>');
      else parts.push('<span class="source-missing">' + esc(id) + '</span>');
    });
    if (r.legacySrc) parts.push('<span class="source-legacy">旧来源：' + esc(r.legacySrc) + '</span>');
    if (!parts.length) return '';
    if (parts.length > 6) {
      return '<details class="rec-source"><summary>来源记录 ' + parts.length + ' 条</summary><div class="source-links">' + parts.join(' ') + '</div></details>';
    }
    return '<div class="rec-source">来源：' + parts.join(' ') + '</div>';
  }

  function isPracticeRecord(r) {
    return !!(r && (r.practice || (r.actions && r.actions.indexOf('加练') >= 0)));
  }

  function recordTagsHtml(r) {
    var tags = '';
    if (r.managed) tags += '<span class="tag tag-manage">管理记录</span>';
    if (r.review) tags += '<span class="tag tag-review">复习</span>';
    if (isPracticeRecord(r)) tags += '<span class="tag tag-practice">加练</span>';
    if (r.legacyType === 'learn') tags += '<span class="tag tag-legacy">旧版 learn</span>';
    if (r.actions && r.actions.length && !r.managed) {
      var rest = isPracticeRecord(r) ? r.actions.filter(function (a) { return a !== '加练'; }) : r.actions;
      if (rest.length) tags += '<span class="tag">' + esc(rest.join(' / ')) + '</span>';
    }
    return tags;
  }

  function viewRecords(params) {
    var type = params[0];
    var date = params[1];
    var recordId = params[2];
    if (RECORD_TYPES.indexOf(type) >= 0) {
      if (recordId) { viewRecordDetail(type, date, recordId); return; }
      if (date) { viewRecordDate(type, date); return; }
      viewRecordType(type);
      return;
    }
    viewRecordOverview();
  }

  function selBoxHtml(on, action, dataAttr, dataVal, label) {
    return '<button type="button" class="sel-box' + (on ? ' is-on' : '') + '" role="checkbox" aria-checked="' + (on ? 'true' : 'false') +
      '" data-action="' + action + '" ' + dataAttr + '="' + esc(dataVal) + '" aria-label="' + esc(label || '选择') + '" title="' + esc(label || '选择') + '"></button>';
  }

  function batchBarDatesHtml() {
    return '<div class="panel batch-bar" id="batch-bar-dates">' +
      '<div class="batch-info"><span class="batch-led"></span><span>已选 <b id="bs-date-count">0</b> 天 · 去重共 <b id="bs-date-words">0</b> 词</span><small>多选几天后一键批量练习</small></div>' +
      '<div class="batch-ops">' +
        '<button type="button" class="btn btn-ghost btn-sm" data-action="toggle-all-dates">全选本页</button>' +
        '<button type="button" class="btn btn-ghost btn-sm" data-action="clear-sel-dates">清空</button>' +
        '<button type="button" class="btn btn-primary btn-sm" data-action="batch-retest-dates" disabled>' + iconSvg('i-rotate') + '批量重测</button>' +
        '<button type="button" class="btn btn-practice btn-sm" data-action="batch-practice-dates" disabled>' + iconSvg('i-layers') + '批量加练</button>' +
      '</div></div>';
  }

  function batchBarRecsHtml() {
    return '<div class="panel batch-bar" id="batch-bar-recs">' +
      '<div class="batch-info"><span class="batch-led"></span><span>已选 <b id="bs-rec-count">0</b> 条 · 去重共 <b id="bs-rec-words">0</b> 词</span><small>勾选记录卡片左上角圆钮批量操作</small></div>' +
      '<div class="batch-ops">' +
        '<button type="button" class="btn btn-ghost btn-sm" data-action="toggle-all-recs">全选本日</button>' +
        '<button type="button" class="btn btn-ghost btn-sm" data-action="clear-sel-recs">清空</button>' +
        '<button type="button" class="btn btn-primary btn-sm" data-action="batch-retest-recs" disabled>' + iconSvg('i-rotate') + '批量重测</button>' +
        '<button type="button" class="btn btn-practice btn-sm" data-action="batch-practice-recs" disabled>' + iconSvg('i-layers') + '批量加练</button>' +
      '</div></div>';
  }

  function iconSvg(id) { return '<svg class="ic" aria-hidden="true"><use href="#' + id + '"></use></svg>'; }

  function viewRecordOverview() {
    var book = activeBookId();
    var stats = {};
    RECORD_TYPES.forEach(function (t) { stats[t] = typeStats(t); });
    var cards = RECORD_TYPES.map(function (t) {
      var s = stats[t];
      var has = s.records > 0;
      return '<div class="panel rec-cat rec-cat-' + t + '">' +
        '<div class="rec-cat-top">' + badge(t) + '<span class="rec-cat-count">' + fmtNum(s.records) + ' 条记录</span></div>' +
        '<strong class="rec-cat-num">' + fmtNum(s.words) + '</strong><span class="rec-cat-unit">' + esc(bookUnit(activeBookId())) + ' · ' + s.days + ' 天</span>' +
        '<div class="rec-cat-actions">' +
          '<a class="btn btn-ghost btn-sm" href="#/records/' + t + '">查看记录</a>' +
          (has ? '<button type="button" class="btn btn-soft btn-sm" data-action="retest-type" data-type="' + t + '">重测本类</button>' +
                 '<button type="button" class="btn btn-practice btn-sm" data-action="practice-type" data-type="' + t + '">加练本类</button>' : '') +
        '</div>' +
      '</div>';
    }).join('');

    setView(
      pageHead('学习记录', '当前词书：' + esc(bookName(book)) + '。按类型 → 日期（每天一个对照条，支持多选天批量重测/加练）→ 每条记录（支持多选条）逐层进入。') +
      '<section class="rec-cat-grid">' + cards + '</section>' +
      '<div class="notice" style="margin-top:16px">' + iconSvg('i-spark') + '<span>类型固定为四类：斩 / 背生词 / 重测通过 / 重测不会。复习记入重测两类并带「复习」标签；加练记入「背生词」并带醒目的「加练」标签（不改动已背与复习排期）。</span></div>'
    );
  }

  function viewRecordType(type) {
    var book = activeBookId();
    if (App.selDatesType !== type) { App.selDates = {}; App.selDatesType = type; }
    App.selDates = App.selDates || {};
    var recs = state.records.filter(function (r) { return r.type === type && r.book === book; }).sort(cmpAsc);
    var byDate = {};
    recs.forEach(function (r) { (byDate[r.date] = byDate[r.date] || []).push(r); });
    var dates = Object.keys(byDate).sort().reverse();
    var totalWords = {};
    recs.forEach(function (r) { r.ids.forEach(function (no) { totalWords[no] = 1; }); });
    var totalCount = Object.keys(totalWords).length;
    var unit = bookUnit(book);

    var maxCount = 0;
    dates.forEach(function (d) {
      var ids = {};
      byDate[d].forEach(function (r) { r.ids.forEach(function (no) { ids[no] = 1; }); });
      maxCount = Math.max(maxCount, Object.keys(ids).length);
    });

    var listHtml;
    if (!dates.length) {
      listHtml = emptyState({ icon: '#i-chart', title: '「' + typeName(type) + '」还没有记录', desc: '完成一次相关操作后，这里会按日期汇总。', action: { href: '#/records', label: '返回四大类' } });
    } else {
      listHtml = batchBarDatesHtml() + '<div class="panel date-list">' + dates.map(function (d) {
        var rs = byDate[d];
        var ids = {};
        rs.forEach(function (r) { r.ids.forEach(function (no) { ids[no] = 1; }); });
        var cnt = Object.keys(ids).length; // 每天去重后一个词数，对应一根条子
        var w = Math.max(6, Math.round(maxCount ? (cnt / maxCount * 100) : 0));
        var on = !!App.selDates[d];
        return '<div class="date-row date-row-v2' + (on ? ' is-sel' : '') + '" data-date="' + esc(d) + '">' +
          selBoxHtml(on, 'toggle-sel-date', 'data-date', d, '选择 ' + d) +
          '<a class="date-main" href="#/records/' + type + '/' + d + '">' +
            '<span class="date-day">' + esc(fmtDateCN(d)) + '<small>' + esc(relativeDays(daysBetween(d, todayISO()))) + ' · ' + esc(weekdayCN(d)) + ' · ' + dateId(d) + '</small></span>' +
            '<span class="date-bar" title="当天去重词数 ' + cnt + '，与本类单日最高 ' + maxCount + ' 词对照"><i style="width:' + w + '%"></i></span>' +
            '<span class="date-meta"><b>' + cnt + ' ' + unit + '</b>' + rs.length + ' 条记录</span>' +
            '<svg class="ic chev"><use href="#i-arrow"></use></svg>' +
          '</a>' +
          '<div class="dr-actions">' +
            '<button type="button" class="btn btn-soft btn-sm" data-action="retest-date" data-type="' + type + '" data-date="' + d + '">重测</button>' +
            '<button type="button" class="btn btn-practice btn-sm" data-action="practice-date" data-type="' + type + '" data-date="' + d + '">加练</button>' +
          '</div>' +
        '</div>';
      }).join('') + '</div>';
    }

    setView(
      '<div class="page-head"><div><a class="small muted" href="#/records">← 返回四大类</a>' +
        '<h1 style="margin-top:6px">' + typeName(type) + '</h1>' +
        '<p>' + esc(bookName(book)) + ' · ' + recs.length + ' 条记录 · ' + totalCount + ' ' + unit + ' · 每日一条对照</p></div>' +
        '<div class="page-head-side head-btn-group">' + badge(type) +
          (recs.length ? '<button type="button" class="btn btn-primary btn-sm" data-action="retest-type" data-type="' + type + '">' + iconSvg('i-rotate') + '重测本类</button>' +
                         '<button type="button" class="btn btn-practice btn-sm" data-action="practice-type" data-type="' + type + '">' + iconSvg('i-layers') + '加练本类</button>' : '') +
        '</div>' +
      '</div>' + listHtml
    );
    if (dates.length) refreshDateSelUI();
  }

  function viewRecordDate(type, date) {
    var book = activeBookId();
    var selKey = type + '|' + date;
    if (App.selRecsKey !== selKey) { App.selRecs = {}; App.selRecsKey = selKey; }
    App.selRecs = App.selRecs || {};
    var recs = state.records.filter(function (r) { return r.type === type && r.date === date && r.book === book; }).sort(function (a, b) { return cmpAsc(a, b); });
    var ids = {};
    recs.forEach(function (r) { r.ids.forEach(function (no) { ids[no] = 1; }); });
    var count = Object.keys(ids).length;
    var unit = bookUnit(book);
    if (!recs.length) {
      setView(pageHead('记录明细', typeName(type) + ' · ' + esc(fmtDateCN(date))) +
        emptyState({ icon: '#i-chart', title: '这一天没有记录', desc: '可能已被清理。', action: { href: '#/records/' + type, label: '返回列表' } }));
      return;
    }

    var rows = recs.map(function (r) {
      var on = !!App.selRecs[r.id];
      return '<div class="rec-card' + (on ? ' is-sel' : '') + '" data-rec-id="' + esc(r.id) + '">' +
        '<div class="rec-card-head">' +
          '<div class="rec-card-title">' + selBoxHtml(on, 'toggle-sel-rec', 'data-id', r.id, '选择这条记录 ' + r.id) + badge(r.type) + recordTagsHtml(r) +
            '<strong>' + r.ids.length + ' ' + unit + '</strong></div>' +
          '<div class="rec-card-actions">' +
            '<a class="btn btn-ghost btn-sm" href="#/records/' + type + '/' + date + '/' + encodeURIComponent(r.id) + '">查看词汇</a>' +
            '<button type="button" class="btn btn-soft btn-sm" data-action="retest-record" data-id="' + esc(r.id) + '">重测此条</button>' +
            '<button type="button" class="btn btn-practice btn-sm" data-action="practice-record" data-id="' + esc(r.id) + '">加练此条</button>' +
          '</div>' +
        '</div>' +
        '<div class="rec-meta">' +
          '<span>日期 <b>' + esc(r.date) + '</b>（' + dateId(r.date) + '）</span>' +
          '<span>时间 <b>' + esc(r.time) + '</b></span>' +
          '<span>编号 <b class="mono">' + esc(r.id) + '</b></span>' +
          '<span>词数 <b>' + r.ids.length + '</b></span>' +
        '</div>' +
        recordSourceHtml(r) +
      '</div>';
    }).join('');

    setView(
      '<div class="page-head"><div><a class="small muted" href="#/records/' + type + '">← 返回 ' + typeName(type) + ' 日期列表</a>' +
        '<h1 style="margin-top:6px">' + esc(fmtDateCN(date)) + '</h1>' +
        '<p>' + esc(weekdayCN(date)) + ' · ' + recs.length + ' 条记录 · ' + count + ' ' + unit + '</p></div>' +
        '<div class="page-head-side head-btn-group">' + badge(type) +
          '<button type="button" class="btn btn-primary btn-sm" data-action="retest-date" data-type="' + type + '" data-date="' + date + '">' + iconSvg('i-rotate') + '重测当天 · ' + count + ' ' + unit + '</button>' +
          '<button type="button" class="btn btn-practice btn-sm" data-action="practice-date" data-type="' + type + '" data-date="' + date + '">' + iconSvg('i-layers') + '加练当天</button>' +
        '</div>' +
      '</div>' +
      batchBarRecsHtml() +
      '<div class="rec-list">' + rows + '</div>'
    );
    refreshRecSelUI();
  }

  function viewRecordDetail(type, date, recordId) {
    var r = recordById(recordId);
    var book = activeBookId();
    var unit = bookUnit(book);
    if (!r || r.type !== type || r.date !== date) {
      setView(pageHead('记录明细', '没有找到这条记录') +
        emptyState({ icon: '#i-chart', title: '记录不存在', desc: '记录编号可能已被清理或链接不正确。', action: { href: '#/records', label: '返回记录首页' } }));
      return;
    }
    var items = r.ids.map(function (no) { return ITEM_MAP.get(no); }).filter(Boolean);
    setView(
      '<div class="page-head"><div><a class="small muted" href="#/records/' + type + '/' + date + '">← 返回 ' + esc(fmtDateCN(date)) + ' 的' + typeName(type) + '记录</a>' +
        '<h1 style="margin-top:6px;font-size:24px">记录 <span class="mono">' + esc(r.id) + '</span></h1>' +
        '<p>' + esc(r.date) + ' ' + esc(r.time) + ' · ' + typeName(type) + ' · ' + r.ids.length + ' ' + unit + (isPracticeRecord(r) ? ' · 加练记录' : '') + '</p></div>' +
        '<div class="page-head-side head-btn-group">' + badge(r.type) + recordTagsHtml(r) +
          '<button type="button" class="btn btn-primary btn-sm" data-action="retest-record" data-id="' + esc(r.id) + '">' + iconSvg('i-rotate') + '重测此条</button>' +
          '<button type="button" class="btn btn-practice btn-sm" data-action="practice-record" data-id="' + esc(r.id) + '">' + iconSvg('i-layers') + '加练此条</button>' +
        '</div>' +
      '</div>' +
      '<section class="panel rec-detail-meta">' +
        '<dl class="kv-list">' +
          '<div class="kv"><dt>记录编号</dt><dd class="mono">' + esc(r.id) + '</dd></div>' +
          '<div class="kv"><dt>日期编号</dt><dd class="mono">' + dateId(r.date) + '</dd></div>' +
          '<div class="kv"><dt>开始日期</dt><dd>' + esc(r.date) + '</dd></div>' +
          '<div class="kv"><dt>开始时间</dt><dd class="mono">' + esc(r.time) + '</dd></div>' +
          '<div class="kv"><dt>记录类型</dt><dd>' + typeName(r.type) + (isPracticeRecord(r) ? '（加练）' : '') + '</dd></div>' +
          '<div class="kv"><dt>涉及词数</dt><dd>' + r.ids.length + '</dd></div>' +
          (r.actions && r.actions.length ? '<div class="kv"><dt>标签</dt><dd>' + esc(r.actions.join(' / ')) + '</dd></div>' : '') +
        '</dl>' +
        recordSourceHtml(r) +
      '</section>' +
      '<div class="section-head"><h2>涉及的' + unit + '（可直接管理、重测或加练）</h2><span class="small muted">当前词书：' + esc(bookName(book)) + '</span></div>' +
      '<div class="panel manage-panel"><div class="manage-list">' + items.map(function (it) { return manageRowHtml(it, { showRetest: true }); }).join('') + '</div></div>'
    );
  }

  /* ---------------- 错词榜 / 错词本 / 错题本 ---------------- */

  var rankUI = { minFail: 1, sort: 'rate', q: '' };

  function wrongPagesNav(active) {
    var wbCount = activeItems().filter(function (it) { return state.wrongBook.has(it.no); }).length;
    var mbCount = Object.keys(state.mistakeBook || {}).filter(function (k) {
      var e = state.mistakeBook[k]; return e && itemInBook(e.no, activeBookId());
    }).length;
    var tabs = [
      ['wrong-rank', '#/wrong-rank', '错词榜', '按重测错误率'],
      ['wrong-book', '#/wrong-book', '错词本', wbCount + ' 词'],
      ['mistake-book', '#/mistake-book', '错题本', mbCount + ' 条']
    ];
    return '<div class="w-tabs">' + tabs.map(function (t) {
      return '<a class="w-tab' + (active === t[0] ? ' is-on' : '') + '" href="' + t[1] + '"><strong>' + t[2] + '</strong><small>' + esc(t[3]) + '</small></a>';
    }).join('') + '</div>';
  }

  function poolBtnHtml(ids, kind, label, opts) {
    var pid = registerBatchPool(ids, label, opts || {});
    return '<button type="button" class="btn ' + (kind === 'practice' ? 'btn-practice' : 'btn-primary') + ' btn-sm" data-action="' +
      (kind === 'practice' ? 'practice-pool' : 'retest-pool') + '" data-pool="' + pid + '"' + (ids.length ? '' : ' disabled') + '>' +
      iconSvg(kind === 'practice' ? 'i-layers' : 'i-rotate') + esc(label) + '</button>';
  }

  function computeRankItems() {
    var stats = computeRetestStats().byItem;
    var q = String(rankUI.q || '').trim().toLowerCase();
    var minFail = Math.max(1, Number(rankUI.minFail) || 1);
    var out = [];
    activeItems().forEach(function (it) {
      var s = stats.get(it.no);
      if (!s || s.fail < minFail) return;
      if (q) {
        var hay = (it.w + ' ' + it.e + ' ' + it.title + ' ' + (it.phrases ? it.phrases.map(function (p) { return p.w + ' ' + p.e; }).join(' ') : '')).toLowerCase();
        if (hay.indexOf(q) < 0) return;
      }
      out.push({ it: it, stat: s });
    });
    out.sort(function (a, b) {
      if (rankUI.sort === 'fail') {
        return b.stat.fail - a.stat.fail || b.stat.rate - a.stat.rate || b.stat.total - a.stat.total;
      }
      if (rankUI.sort === 'total') {
        return b.stat.total - a.stat.total || b.stat.rate - a.stat.rate;
      }
      return b.stat.rate - a.stat.rate || b.stat.fail - a.stat.fail || b.stat.total - a.stat.total;
    });
    return out;
  }

  function rankListInnerHtml() {
    var rows = computeRankItems();
    App.rankIds = rows.map(function (r) { return r.it.no; });
    var unit = bookUnit(activeBookId());
    if (!rows.length) {
      return '<div class="panel empty" style="border-radius:14px"><h2>暂无符合条件的错词</h2><p>完成「期末测试」、记录重测或复习后，会在这里按重测错误率排序。</p></div>';
    }
    var cap = 600;
    var shown = rows.slice(0, cap);
    var h = shown.map(function (r, i) {
      var s = r.stat;
      var pct = Math.round(s.rate * 10) / 10;
      var rankCls = i === 0 ? ' r1' : i === 1 ? ' r2' : i === 2 ? ' r3' : '';
      var infoExtra = '<div class="wr-stat-line">' +
        '<span class="wr-rank' + rankCls + '">#' + (i + 1) + '</span>' +
        '<span class="wr-rate">错误率 ' + pct.toFixed(1) + '%</span>' +
        '<span class="wr-frac">错 ' + s.fail + ' / 共 ' + s.total + ' 次</span>' +
        '<span class="wr-track"><i style="width:' + Math.max(3, s.rate) + '%"></i></span>' +
        '</div>';
      return manageRowHtml(r.it, { infoExtra: infoExtra, showRetest: true });
    }).join('');
    if (rows.length > cap) h += '<p class="small muted" style="padding:10px 4px">已显示前 ' + cap + ' 名（共 ' + rows.length + ' 个）；上方「重测/加练当前榜单」按钮仍包含全部 ' + rows.length + ' 个。</p>';
    return h;
  }

  function refreshRankListOnly() {
    var box = $('#wr-list');
    if (box) box.innerHTML = rankListInnerHtml();
    var cnt = $('#wr-count');
    if (cnt) cnt.textContent = (App.rankIds || []).length + ' ' + bookUnit(activeBookId());
    var ids = App.rankIds || [];
    var btns = $('[data-wr-poolbar]');
    if (btns) {
      var label = '当前榜单 ' + ids.length + ' ' + bookUnit(activeBookId());
      btns.innerHTML = poolBtnHtml(ids, 'retest', '重测' + label, { backHref: '#/wrong-rank', tag: '错词榜重测' }) +
        poolBtnHtml(ids, 'practice', '加练' + label, { backHref: '#/wrong-rank' }) +
        '<button type="button" class="btn btn-ghost btn-sm" data-action="add-rank-to-wrongbook"' + (ids.length ? '' : ' disabled') + '>全部加入错词本</button>';
    }
  }

  function viewWrongRank() {
    rankUI.q = '';
    var wbTotal = activeItems().filter(function (it) { return state.wrongBook.has(it.no); }).length;
    setView(
      pageHead('错词榜', '按「重测错误率」从高到低排列（统计非管理的重测通过 / 重测不会记录）。点每条后面可直接管理、重测或加练。') +
      wrongPagesNav('wrong-rank') +
      '<div class="panel wr-toolbar">' +
        '<div class="wr-controls">' +
          '<label class="wr-field">最低错误次数 <input type="number" id="wr-minfail" min="1" max="999" value="' + rankUI.minFail + '"></label>' +
          '<label class="wr-field">排序 <select id="wr-sort">' +
            '<option value="rate">重测错误率从高到低（默认）</option>' +
            '<option value="fail">错误次数从多到少</option>' +
            '<option value="total">重测次数从多到少</option>' +
          '</select></label>' +
          '<input type="search" id="wr-q" class="search-input wr-search" placeholder="在榜单中搜索词 / 释义…" autocomplete="off">' +
        '</div>' +
        '<div class="wr-actions">' +
          '<span class="wr-count-pill">当前 <b id="wr-count">' + computeRankItems().length + ' ' + bookUnit(activeBookId()) + '</b></span>' +
          '<span data-wr-poolbar style="display:inline-flex;flex-wrap:wrap;gap:8px"></span>' +
        '</div>' +
      '</div>' +
      '<div id="wr-list" class="manage-list wr-list">' + rankListInnerHtml() + '</div>'
    );
    refreshRankListOnly();
    var mf = $('#wr-minfail'), stSel = $('#wr-sort'), qInp = $('#wr-q');
    if (mf) {
      mf.addEventListener('input', function () { rankUI.minFail = clampInt(mf.value, 1, 999, 1); refreshRankListOnly(); });
      mf.addEventListener('change', function () { mf.value = rankUI.minFail; refreshRankListOnly(); });
    }
    if (stSel) stSel.addEventListener('change', function () { rankUI.sort = stSel.value; refreshRankListOnly(); });
    if (qInp) qInp.addEventListener('input', function () { rankUI.q = qInp.value; refreshRankListOnly(); });
  }

  function viewWrongBook() {
    var book = activeBookId();
    var unit = bookUnit(book);
    var items = activeItems().filter(function (it) { return state.wrongBook.has(it.no); });
    var ids = items.map(function (it) { return it.no; });
    var cfg = state.settings.wrongAuto || defaultWrongAuto();

    var body = items.length
      ? manageListHtml(items, { showRetest: true })
      : '<div class="panel empty" style="border-radius:14px"><h2>错词本是空的</h2><p>当前自动规则：错误次数 ' + (cfg.wbOp === 'and' ? '且' : '或') + ' 错误率达到阈值时自动加入（可在下方或设置页调整）。也可在错词榜或任何词表后点「移入错词本」手动收录。</p></div>';

    setView(
      pageHead('错词本', '按「词 / 词组」去重收录的错词集合，支持全部管理操作、重测和加练。移出后行会保留并原地标注，刷新页面后更新列表。') +
      wrongPagesNav('wrong-book') +
      '<div class="panel wrong-toolbar-bar">' +
        '<div class="wtb-btns">' +
          poolBtnHtml(ids, 'retest', '重测错词本（' + ids.length + ' ' + unit + '）', { backHref: '#/wrong-book', tag: '错词本重测' }) +
          poolBtnHtml(ids, 'practice', '加练错词本', { backHref: '#/wrong-book' }) +
          '<a class="btn btn-ghost btn-sm" href="#/settings">设置自动阈值</a>' +
        '</div>' +
        '<p class="small muted" style="margin:8px 0 0">当前自动加入：' + (cfg.wbEnabled ? '开启（错 ≥ ' + cfg.wbMinWrong + ' 次 ' + (cfg.wbOp === 'and' ? '且' : '或') + ' 错误率 ≥ ' + cfg.wbMinRate + '%）' : '关闭') +
          ' · 答对自动移出：' + (cfg.wbAutoRemove ? '开启' : '关闭') + '</p>' +
      '</div>' +
      body
    );
    bindManageSearch();
  }

  function mistakeSourceLinkHtml(e) {
    if (!e.lastRecordId) return '';
    var r = recordById(e.lastRecordId);
    if (!r) return '<div class="rec-source">最近记录编号：' + esc(e.lastRecordId) + '（记录可能已删除）</div>';
    return '<div class="rec-source">最近来源：<a class="source-link" href="#/records/' + r.type + '/' + r.date + '/' + encodeURIComponent(r.id) + '">' + esc(r.id) + '</a></div>';
  }

  function viewMistakeBook() {
    var book = activeBookId();
    var unit = bookUnit(book);
    var mb = state.mistakeBook || {};
    var st = computeRetestStats();
    var entries = Object.keys(mb).map(function (k) { return mb[k]; }).filter(function (e) {
      return e && isNum(e.no) && itemInBook(e.no, book);
    });
    entries.sort(function (a, b) {
      return String(b.lastDate + ' ' + b.lastTime).localeCompare(String(a.lastDate + ' ' + a.lastTime));
    });
    var allNos = uniqueValidIds(entries.map(function (e) { return e.no; }));
    var cfg = state.settings.wrongAuto || defaultWrongAuto();

    var cardsHtml = entries.length ? entries.map(function (e) {
      var it = ITEM_MAP.get(e.no);
      var ks = st.byKind.get(e.key);
      var wrong = ks ? ks.wrong : e.wrong, pass = ks ? ks.pass : e.pass, tot = wrong + pass;
      var rate = tot ? (wrong / tot * 100).toFixed(1) : '0.0';
      return '<div class="panel mistake-card" data-mkey="' + esc(e.key) + '">' +
        '<div class="mistake-top">' +
          '<span class="kind-chip">' + esc(e.kind) + '</span>' +
          '<span class="mistake-live-tags">' + itemBadgesHtml(e.no) + '</span>' +
          '<div class="mistake-actions">' +
            '<button type="button" class="btn btn-soft btn-sm" data-action="retest-one" data-no="' + e.no + '">重测此题</button>' +
            '<button type="button" class="btn btn-practice btn-sm" data-action="practice-one" data-no="' + e.no + '">加练此题</button>' +
            '<button type="button" class="btn btn-ghost btn-sm" data-action="remove-mistake-key" data-mkey="' + esc(e.key) + '">移出本条错题</button>' +
          '</div>' +
        '</div>' +
        '<div class="mistake-item">' + itemBriefHtml(it) + '</div>' +
        '<div class="mistake-meta">' +
          '<span>该题型累计：错 <b>' + wrong + '</b> / 共 <b>' + tot + '</b> 次 · 错误率 <b class="wrong-num">' + rate + '%</b></span>' +
          (e.lastDate ? '<span>最近出错：' + esc(e.lastDate) + ' ' + esc(e.lastTime || '') + '</span>' : '<span>手动收录</span>') +
        '</div>' +
        mistakeSourceLinkHtml(e) +
      '</div>';
    }).join('') : '<div class="panel empty" style="border-radius:14px"><h2>错题本是空的</h2><p>错题本按「词 × 题型/来源」记录错题明细（如某词的期末测试、复习、重测）。当前自动规则：' +
      (cfg.mbEnabled ? '错 ≥ ' + cfg.mbMinWrong + ' 次 ' + (cfg.mbOp === 'and' ? '且' : '或') + ' 错误率 ≥ ' + cfg.mbMinRate + '%' : '已关闭自动加入') + '，也可在任意词表手动加入。</p></div>';

    setView(
      pageHead('错题本', '按「词 × 错题来源/题型」收纳错题明细，保留最近出错时间与来源记录超链接；每条错题可单独重测、加练或移出。') +
      wrongPagesNav('mistake-book') +
      '<div class="panel wrong-toolbar-bar">' +
        '<div class="wtb-btns">' +
          poolBtnHtml(allNos, 'retest', '重测错题本（' + allNos.length + ' ' + unit + '去重）', { backHref: '#/mistake-book', tag: '错题本重测' }) +
          poolBtnHtml(allNos, 'practice', '加练错题本', { backHref: '#/mistake-book' }) +
          '<a class="btn btn-ghost btn-sm" href="#/settings">设置自动阈值</a>' +
        '</div>' +
        '<p class="small muted" style="margin:8px 0 0">与错词本的区别：错词本按「词」去重（一个词一条），错题本按「词 × 题型/来源」分开（同一词的重测错题、期末测试错题、复习错题各自成条，方便对照薄弱场景）。</p>' +
      '</div>' +
      '<div class="mistake-list">' + cardsHtml + '</div>'
    );
  }

  /* ----------------------------- 导出 ----------------------------- */

  var exportKind = 1;

  function exportList(kind) {
    var a = arrange();
    var items = activeItems();
    return items.filter(function (it) {
      if (kind === 1) return !state.slashed.has(it.no);
      if (kind === 2) return a.unlearn.has(it.no);
      if (kind === 3) return state.unslashed.has(it.no);
      return state.unslashed.has(it.no) && !state.recited.has(it.no);
    });
  }

  function exportText(list) {
    var unit = activeBookId() === 'phrases' ? 'groups' : 'words';
    var head = list.length + ' ' + unit + ', exported at ' + todayISO() + '\n\n';
    var idx = 0;
    return head + list.map(function (it) {
      idx++;
      var num = String(idx);
      while (num.length < 5) num = ' ' + num;
      if (isGroupItem(it)) {
        return num + '. [' + it.title + ']\n' + it.phrases.map(function (ph) {
          return '        - ' + ph.w + '  #  ' + ph.e;
        }).join('\n');
      }
      return num + '. ' + it.w + '  #  ' + it.e;
    }).join('\n') + '\n';
  }

  function exportDicText(list) {
    var lines = list.map(function (it) {
      if (isGroupItem(it)) {
        return it.title + ' # ' + it.phrases.map(function (ph) { return ph.w + '=' + ph.e; }).join('；') + ' # 0';
      }
      return it.w + ' # ' + it.e + ' # ' + (it.imp ? 1 : 0);
    });
    return list.length + '\n' + lines.join('\n') + '\n';
  }

  function viewExport() {
    var unit = bookUnit(activeBookId());
    var opts = [
      [1, '全部未斩的' + unit, '包含生词本和正在复习的' + unit],
      [2, '仅从未学过的' + unit, '不在已斩、也不在复习周期里'],
      [3, '生词本全部', '当前「不会」的' + unit],
      [4, '生词本里还没背的', '本轮待背池']
    ];
    var list = exportList(exportKind);
    var plain = exportText(list);
    var lines = plain.split('\n');
    var preview = lines.slice(0, 90).join('\n');
    if (lines.length > 90) preview += '\n… 其余 ' + (lines.length - 90) + ' 行在下载文件里';

    setView(
      pageHead('导出生词', '当前词书：' + esc(bookName(activeBookId())) + '。把词单带走：打印、导入 Anki，或者单独刷这一批。') +
      '<div class="export-layout">' +
        '<div class="panel" style="padding:18px">' +
          '<div class="export-options">' + opts.map(function (o) {
            return '<button type="button" class="export-opt ' + (exportKind === o[0] ? 'is-active' : '') +
              '" data-action="export-kind" data-kind="' + o[0] + '">' +
              '<span class="export-radio"></span><span><strong>' + esc(o[1]) + '</strong>' +
              '<span>' + esc(o[2]) + '</span></span></button>';
          }).join('') + '</div>' +
          '<div class="export-actions">' +
            '<button type="button" class="btn btn-primary btn-sm" data-action="export-download">' +
              '<svg class="ic"><use href="#i-download"></use></svg>下载 export.txt</button>' +
            '<button type="button" class="btn btn-ghost btn-sm" data-action="export-dic">' +
              '<svg class="ic"><use href="#i-download"></use></svg>词典格式</button>' +
            '<button type="button" class="btn btn-ghost btn-sm" data-action="export-copy">复制清单</button>' +
          '</div>' +
          '<p class="small muted" style="margin-top:12px">词组词书的词典格式为「组名 # 词组=释义；… # 0」；单词词书仍可被原 C++ 版程序读取。</p>' +
        '</div>' +
        '<div class="panel" style="overflow:hidden">' +
          '<div class="preview-head"><strong>预览</strong><span>' + list.length + ' ' + unit + ' · ' + todayISO() + '</span></div>' +
          '<pre class="preview">' + esc(preview) + '</pre>' +
        '</div>' +
      '</div>'
    );
  }

  /* ----------------------------- 设置 ----------------------------- */

  function practiceChipsHtml() {
    var mods = practiceModules();
    return '<div class="flow-chips">' + mods.map(function (m, i) {
      return '<span class="flow-chip"><em>' + (i + 1) + '</em>' + esc(moduleName(m)) +
        (m.type !== 'recite' && m.retestEnabled !== false ? '<small>' + esc(m.retestErrorRate + '%/' + m.retestMax + '轮') + '</small>' : '') +
        (m.finalVerdict ? '<b class="chip-final">凭据</b>' : '') + '</span>';
    }).join('') + '</div>';
  }

  function practiceModuleCardHtml(m, idx, total) {
    var graded = m.type !== 'recite';
    var enabled = graded && m.retestEnabled !== false;
    var rule = graded
      ? (enabled ? '错>' + m.retestErrorRate + '% 重测≤' + m.retestMax + '轮' + (m.retestScope === 'all' ? '·全部词' : '') : '不重测')
      : '浏览，不计分';
    var finalBox = '<label class="mfinal' + (m.finalVerdict ? ' is-on' : '') + '">' +
      '<input type="checkbox" class="mfinal-input" data-pm-field="finalVerdict"' + (m.finalVerdict ? ' checked' : '') + '>' +
      '<span class="mfinal-box" aria-hidden="true"><svg viewBox="0 0 12 12"><path d="M2.4 6.3l2.4 2.4 4.8-5" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"></path></svg></span>' +
      '<span class="mfinal-text"><strong>最终凭据</strong><small>可多选 · 全部通过算过</small></span>' +
    '</label>';
    return '<div class="module-card pm-card type-' + m.type + (m.finalVerdict ? ' is-final' : '') + '" data-idx="' + idx + '">' +
      '<div class="module-head">' +
        '<span class="module-index">' + pad2(idx + 1) + '</span>' +
        '<span class="module-type">' + MODULE_TYPES[m.type] + '</span>' +
        '<span class="module-rule">' + esc(rule) + '</span>' +
        '<span class="module-ctrl">' +
          '<button type="button" class="icon-btn mini" data-pm-act="up" data-idx="' + idx + '" aria-label="上移"' + (idx === 0 ? ' disabled' : '') + '>↑</button>' +
          '<button type="button" class="icon-btn mini" data-pm-act="down" data-idx="' + idx + '" aria-label="下移"' + (idx === total - 1 ? ' disabled' : '') + '>↓</button>' +
          '<button type="button" class="icon-btn mini danger" data-pm-act="del" data-idx="' + idx + '" aria-label="删除">×</button>' +
        '</span>' +
      '</div>' +
      '<div class="module-opts">' +
        (graded
          ? '<label class="mretest' + (enabled ? ' is-on' : '') + '">' +
              '<input type="checkbox" class="mretest-input" data-pm-field="retestEnabled"' + (enabled ? ' checked' : '') + '>' +
              '<span class="mretest-box" aria-hidden="true"><svg viewBox="0 0 12 12"><path d="M2.4 6.3l2.4 2.4 4.8-5" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"></path></svg></span>' +
              '<span class="mretest-text"><strong>未通过时重测</strong><small>错超阈值自动重测</small></span>' +
            '</label>' +
            '<label class="mnum">错误率 &gt; <input type="number" min="0" max="100" step="1" data-pm-field="retestErrorRate" value="' + m.retestErrorRate + '"' + (enabled ? '' : ' disabled') + '> %</label>' +
            '<label class="mnum">最多 <input type="number" min="0" max="999" step="1" data-pm-field="retestMax" value="' + m.retestMax + '"' + (enabled ? '' : ' disabled') + '> 轮</label>' +
            '<label class="mscope">重测范围 <select data-pm-field="retestScope"' + (enabled ? '' : ' disabled') + '>' +
              '<option value="wrong"' + (m.retestScope !== 'all' ? ' selected' : '') + '>只测没过的词</option>' +
              '<option value="all"' + (m.retestScope === 'all' ? ' selected' : '') + '>全部词</option>' +
            '</select></label>'
          : '<span class="mnote">浏览模块，视为通过</span>') +
        finalBox +
      '</div>' +
    '</div>';
  }

  function practiceFlowPanelHtml() {
    var mods = practiceModules();
    return '<div class="module-list pm-list" id="pm-list">' + mods.map(function (m, i) { return practiceModuleCardHtml(m, i, mods.length); }).join('') + '</div>' +
      '<div class="module-add">' +
        '<button type="button" class="btn btn-ghost btn-sm" data-pm-act="add" data-type="recite">＋ 背诵</button>' +
        '<button type="button" class="btn btn-ghost btn-sm" data-pm-act="add" data-type="en2zh">＋ 英译中</button>' +
        '<button type="button" class="btn btn-ghost btn-sm" data-pm-act="add" data-type="zh2en">＋ 中译英拼写</button>' +
        '<button type="button" class="btn btn-ghost btn-sm" data-pm-act="copy-flow">从当前词书背生词流程导入</button>' +
        '<button type="button" class="btn btn-ghost btn-sm module-reset" data-pm-act="reset">恢复默认加练流程</button>' +
      '</div>' +
      '<div class="flow-preview" id="pm-preview" style="margin-top:12px"><span class="small muted">预览</span>' + practiceChipsHtml() + '</div>';
  }

  function practiceRuleText(m) {
    if (m.type === 'recite') return '浏览，不计分';
    if (m.retestEnabled === false) return '不重测';
    return '错>' + m.retestErrorRate + '% 重测≤' + m.retestMax + '轮' + (m.retestScope === 'all' ? '·全部词' : '');
  }

  function bindPracticeFlowSettings() {
    var root = document.getElementById('practice-flow-panel');
    if (!root || root.getAttribute('data-bound') === '1') return;
    root.setAttribute('data-bound', '1');
    var refreshPreview = function () {
      var pv = document.getElementById('pm-preview');
      if (pv) pv.innerHTML = '<span class="small muted">预览</span>' + practiceChipsHtml();
    };

    $$('.pm-card', root).forEach(function (card) {
      var getMod = function () { return practiceModules()[parseInt(card.getAttribute('data-idx'), 10)]; };
      var rule = $('.module-rule', card);
      var refreshRule = function () { var m = getMod(); if (m && rule) rule.textContent = practiceRuleText(m); };

      var finalBox = $('[data-pm-field="finalVerdict"]', card);
      if (finalBox) finalBox.addEventListener('change', function () {
        var m = getMod(); if (!m) return;
        m.finalVerdict = finalBox.checked;
        finalBox.parentNode.classList.toggle('is-on', !!m.finalVerdict);
        card.classList.toggle('is-final', !!m.finalVerdict);
        touch(); refreshPreview();
      });
      var scopeSel = $('[data-pm-field="retestScope"]', card);
      if (scopeSel) scopeSel.addEventListener('change', function () {
        var m = getMod(); if (!m) return;
        m.retestScope = scopeSel.value === 'all' ? 'all' : 'wrong';
        refreshRule(); touch(); refreshPreview();
      });
      var check = $('[data-pm-field="retestEnabled"]', card);
      if (check) check.addEventListener('change', function () {
        var m = getMod(); if (!m) return;
        m.retestEnabled = check.checked;
        check.parentNode.classList.toggle('is-on', !!m.retestEnabled);
        $$('input[type="number"], select[data-pm-field="retestScope"]', card).forEach(function (n) { n.disabled = !check.checked; });
        refreshRule(); touch(); refreshPreview();
      });
      $$('input[type="number"]', card).forEach(function (inp) {
        var field = inp.getAttribute('data-pm-field');
        var maxV = field === 'retestErrorRate' ? 100 : 999;
        var defV = field === 'retestErrorRate' ? 30 : 2;
        inp.addEventListener('input', function () {
          if (inp.value === '') return;
          var m = getMod(); if (!m) return;
          m[field] = clampInt(inp.value, 0, maxV, defV);
          refreshRule(); touch();
        });
        inp.addEventListener('change', function () {
          var m = getMod(); if (!m) return;
          m[field] = clampInt(inp.value, 0, maxV, defV);
          inp.value = m[field];
          refreshRule(); touch(); refreshPreview();
        });
      });
    });

    root.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('[data-pm-act]') : null;
      if (!b || b.disabled) return;
      e.preventDefault();
      var act = b.getAttribute('data-pm-act');
      var list = practiceModules();
      var idx = parseInt(b.getAttribute('data-idx'), 10);
      if (act === 'up' || act === 'down') {
        var to = idx + (act === 'up' ? -1 : 1);
        if (idx >= 0 && to >= 0 && to < list.length) { var t = list[idx]; list[idx] = list[to]; list[to] = t; }
        touch(); viewSettings(); return;
      }
      if (act === 'del') {
        if (list.length <= 1) { toast('加练流程至少保留一个模块', 'bad'); return; }
        if (idx >= 0 && idx < list.length) list.splice(idx, 1);
        touch(); viewSettings(); return;
      }
      if (act === 'add') {
        var type = b.getAttribute('data-type');
        if (!MODULE_TYPES[type]) return;
        var m = { id: 'pm' + Date.now().toString(36), type: type, finalVerdict: false };
        if (type !== 'recite') { m.retestEnabled = true; m.retestErrorRate = 30; m.retestMax = 2; m.retestScope = 'wrong'; }
        list.push(m);
        touch(); viewSettings(); return;
      }
      if (act === 'reset') {
        state.settings.practiceFlow = defaultPracticeModules();
        touch(); viewSettings(); toast('已恢复默认加练流程', 'good'); return;
      }
      if (act === 'copy-flow') {
        state.settings.practiceFlow = normalizeModules(JSON.parse(JSON.stringify(activeModules())));
        touch(); viewSettings(); toast('已把当前词书的背生词流程复制为加练流程', 'good');
      }
    });
  }

  function waSwitch(id, on, label) {
    return '<button type="button" class="switch wa-switch" id="' + id + '" role="switch" aria-checked="' + (on ? 'true' : 'false') + '" aria-label="' + esc(label) + '"></button>';
  }

  function wrongAutoPanelHtml() {
    var c = state.settings.wrongAuto || defaultWrongAuto();
    var opOpts = function (cur) {
      return '<option value="and"' + (cur === 'and' ? ' selected' : '') + '>同时满足（且）</option>' +
             '<option value="or"' + (cur === 'or' ? ' selected' : '') + '>满足其一（或）</option>';
    };
    return '<h2>错词本 / 错题本 · 自动加入阈值</h2>' +
      '<p>每次产生新的「重测通过 / 重测不会」记录时按阈值自动收录。错误次数与错误率可以同时设置，并可选「同时满足（且）」或「满足其一（或）」。手动增删管理始终可用。</p>' +
      '<div class="wa-grid">' +
        '<div class="wa-box">' +
          '<div class="wa-box-head"><strong>错词本自动加入</strong>' + waSwitch('wa-wb-enabled', c.wbEnabled, '错词本自动加入开关') + '</div>' +
          '<div class="wa-row">' +
            '<label class="wa-num">错误次数 ≥ <input type="number" id="wa-wb-minw" min="1" max="999" value="' + c.wbMinWrong + '"></label>' +
            '<select id="wa-wb-op" class="wa-op">' + opOpts(c.wbOp) + '</select>' +
          '</div>' +
          '<div class="wa-row">' +
            '<label class="wa-num">重测错误率 ≥ <input type="number" id="wa-wb-minr" min="0" max="100" value="' + c.wbMinRate + '"> %</label>' +
          '</div>' +
          '<div class="setting-row" style="padding:8px 0 0;border:0"><div class="setting-copy"><strong style="font-size:12.5px">重测答对后自动移出错词本</strong></div>' + waSwitch('wa-wb-autorem', c.wbAutoRemove, '答对自动移出错词本') + '</div>' +
        '</div>' +
        '<div class="wa-box">' +
          '<div class="wa-box-head"><strong>错题本自动加入</strong>' + waSwitch('wa-mb-enabled', c.mbEnabled, '错题本自动加入开关') + '</div>' +
          '<div class="wa-row">' +
            '<label class="wa-num">该题型错误 ≥ <input type="number" id="wa-mb-minw" min="1" max="999" value="' + c.mbMinWrong + '"></label>' +
            '<select id="wa-mb-op" class="wa-op">' + opOpts(c.mbOp) + '</select>' +
          '</div>' +
          '<div class="wa-row">' +
            '<label class="wa-num">该题型错误率 ≥ <input type="number" id="wa-mb-minr" min="0" max="100" value="' + c.mbMinRate + '"> %</label>' +
          '</div>' +
          '<p class="small muted" style="margin:10px 0 0">按「词 × 来源题型」分别判断（如期末测试、复习、重测各自独立统计）。</p>' +
        '</div>' +
      '</div>' +
      '<p class="small" id="wa-preview" style="margin-top:12px;color:var(--accent)">' + esc(wrongAutoPreviewText()) + '</p>' +
      '<div class="setting-actions" style="margin-top:10px">' +
        '<button type="button" class="btn btn-ghost btn-sm" data-action="run-threshold-scan">立即按当前阈值补录一次历史错词</button>' +
        '<a class="btn btn-ghost btn-sm" href="#/wrong-rank">去错词榜看看</a>' +
      '</div>';
  }

  function wrongAutoPreviewText() {
    var c = state.settings.wrongAuto || defaultWrongAuto();
    var st = computeRetestStats();
    var wbHit = 0, mbHit = 0;
    activeItems().forEach(function (it) {
      var ws = st.byItem.get(it.no);
      if (c.wbEnabled && ws && hitThreshold(ws.fail, ws.rate, c.wbMinWrong, c.wbMinRate, c.wbOp) && !state.wrongBook.has(it.no)) wbHit++;
    });
    st.byKind.forEach(function (ks) {
      if (!itemInBook(ks.no, activeBookId())) return;
      if (c.mbEnabled && !state.mistakeBook[ks.key] && hitThreshold(ks.wrong, ks.rate, c.mbMinWrong, c.mbMinRate, c.mbOp)) mbHit++;
    });
    return '规则测算：当前词书还有 ' + wbHit + ' 个词符合错词本阈值、' + mbHit + ' 条错题符合错题本阈值（点下方按钮可立即补录，或等新测试自动加入）。';
  }

  function bindWrongAutoSettings() {
    var root = document.getElementById('wrong-auto-panel');
    if (!root || root.getAttribute('data-bound') === '1') return;
    root.setAttribute('data-bound', '1');
    var getC = function () { return state.settings.wrongAuto || defaultWrongAuto(); };
    var refreshPreview = function () {
      var pv = document.getElementById('wa-preview');
      if (pv) pv.textContent = wrongAutoPreviewText();
    };

    function bindSwitch(id, key) {
      var el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('click', function (e) {
        e.preventDefault();
        var c = getC();
        c[key] = !c[key];
        el.setAttribute('aria-checked', c[key] ? 'true' : 'false');
        state.settings.wrongAuto = normalizeWrongAuto(c);
        touch(); refreshPreview();
      });
    }
    bindSwitch('wa-wb-enabled', 'wbEnabled');
    bindSwitch('wa-wb-autorem', 'wbAutoRemove');
    bindSwitch('wa-mb-enabled', 'mbEnabled');

    function bindNum(id, key, min, max) {
      var el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('input', function () {
        if (el.value === '') return;
        var n = Number(el.value);
        if (!isFinite(n)) return;
        var c = getC();
        c[key] = Math.max(min, Math.min(max, Math.round(n)));
        touch(); refreshPreview();
      });
      el.addEventListener('change', function () {
        var c = getC();
        el.value = c[key];
      });
    }
    bindNum('wa-wb-minw', 'wbMinWrong', 1, 999);
    bindNum('wa-wb-minr', 'wbMinRate', 0, 100);
    bindNum('wa-mb-minw', 'mbMinWrong', 1, 999);
    bindNum('wa-mb-minr', 'mbMinRate', 0, 100);

    function bindOp(id, key) {
      var el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('change', function () {
        var c = getC();
        c[key] = el.value === 'or' ? 'or' : 'and';
        state.settings.wrongAuto = normalizeWrongAuto(c);
        touch(); refreshPreview();
      });
    }
    bindOp('wa-wb-op', 'wbOp');
    bindOp('wa-mb-op', 'mbOp');
  }

  function runThresholdScan() {
    var st = computeRetestStats();
    var cfg = state.settings.wrongAuto || defaultWrongAuto();
    var wbAdded = 0, mbAdded = 0, touchedNos = [];
    st.byItem.forEach(function (ws, no) {
      if (cfg.wbEnabled && hitThreshold(ws.fail, ws.rate, cfg.wbMinWrong, cfg.wbMinRate, cfg.wbOp) && !state.wrongBook.has(no)) {
        state.wrongBook.add(no); wbAdded++; touchedNos.push(no);
      }
    });
    st.byKind.forEach(function (ks, key) {
      if (cfg.mbEnabled && !state.mistakeBook[key] && hitThreshold(ks.wrong, ks.rate, cfg.mbMinWrong, cfg.mbMinRate, cfg.mbOp)) {
        state.mistakeBook[key] = {
          key: key, no: ks.no, kind: ks.kind, manual: false,
          wrong: ks.wrong, pass: ks.pass, lastRecordId: ks.lastRecordId, lastDate: ks.lastDate, lastTime: ks.lastTime,
          addedAt: todayISO() + ' ' + nowTime()
        };
        mbAdded++;
      }
    });
    if (touchedNos.length) recordManaged('recite', touchedNos, '按阈值补录错词本');
    touch();
    if (parseRoute().name === 'settings') viewSettings();
    toast('阈值补录完成：错词本 +' + wbAdded + ' 词，错题本 +' + mbAdded + ' 条', 'good');
  }

  function moduleCardHtml(m, idx, total) {
    var graded = m.type !== 'recite';
    var enabled = graded && m.retestEnabled !== false;
    var rule = graded
      ? (enabled ? '错>' + m.retestErrorRate + '% 重测≤' + m.retestMax + '轮' + (m.retestScope === 'all' ? '·全部词' : '') : '不重测')
      : '浏览，不计分';
    var finalBox = '<label class="mfinal' + (m.finalVerdict ? ' is-on' : '') + '">' +
      '<input type="checkbox" class="mfinal-input" data-module-field="finalVerdict"' + (m.finalVerdict ? ' checked' : '') + '>' +
      '<span class="mfinal-box" aria-hidden="true"><svg viewBox="0 0 12 12"><path d="M2.4 6.3l2.4 2.4 4.8-5" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"></path></svg></span>' +
      '<span class="mfinal-text"><strong>最终凭据</strong><small>可多选 · 全部通过才算已背</small></span>' +
      '</label>';
    return '<div class="module-card type-' + m.type + (m.finalVerdict ? ' is-final' : '') + '" data-idx="' + idx + '">' +
      '<div class="module-head">' +
        '<span class="module-index">' + pad2(idx + 1) + '</span>' +
        '<span class="module-type">' + MODULE_TYPES[m.type] + '</span>' +
        '<span class="module-rule">' + esc(rule) + '</span>' +
        '<span class="module-ctrl">' +
          '<button type="button" class="icon-btn mini" data-action="module-up" data-idx="' + idx + '" aria-label="上移"' + (idx === 0 ? ' disabled' : '') + '>↑</button>' +
          '<button type="button" class="icon-btn mini" data-action="module-down" data-idx="' + idx + '" aria-label="下移"' + (idx === total - 1 ? ' disabled' : '') + '>↓</button>' +
          '<button type="button" class="icon-btn mini danger" data-action="module-del" data-idx="' + idx + '" aria-label="删除">×</button>' +
        '</span>' +
      '</div>' +
      '<div class="module-opts">' +
        (graded
          ? '<label class="mretest' + (enabled ? ' is-on' : '') + '">' +
            '<input type="checkbox" class="mretest-input" data-module-field="retestEnabled"' + (enabled ? ' checked' : '') + '>' +
            '<span class="mretest-box" aria-hidden="true"><svg viewBox="0 0 12 12"><path d="M2.4 6.3l2.4 2.4 4.8-5" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"></path></svg></span>' +
            '<span class="mretest-text"><strong>未通过时重测</strong><small>错超阈值自动重测</small></span>' +
          '</label>' +
            '<label class="mnum">错误率 &gt; <input type="number" min="0" max="100" step="1" data-module-field="retestErrorRate" value="' +
              (m.retestErrorRate != null ? m.retestErrorRate : 10) + '"' + (enabled ? '' : ' disabled') + '> %</label>' +
            '<label class="mnum">最多 <input type="number" min="0" max="999" step="1" data-module-field="retestMax" value="' +
              (m.retestMax != null ? m.retestMax : 20) + '"' + (enabled ? '' : ' disabled') + '> 轮</label>' +
            '<label class="mscope">重测范围 <select data-module-field="retestScope"' + (enabled ? '' : ' disabled') + '>' +
              '<option value="wrong"' + (m.retestScope !== 'all' ? ' selected' : '') + '>只测没过的词</option>' +
              '<option value="all"' + (m.retestScope === 'all' ? ' selected' : '') + '>全部词</option>' +
            '</select></label>'
          : '<span class="mnote">浏览模块，视为通过</span>') +
        finalBox +
      '</div>' +
    '</div>';
  }

  function moduleConfigHtml() {
    var mods = activeModules();
    return '<div class="module-list">' + mods.map(function (m, i) {
      return moduleCardHtml(m, i, mods.length);
    }).join('') + '</div>' +
    '<div class="module-add">' +
      '<button type="button" class="btn btn-ghost btn-sm" data-action="module-add" data-type="recite">＋ 背诵</button>' +
      '<button type="button" class="btn btn-ghost btn-sm" data-action="module-add" data-type="en2zh">＋ 英译中</button>' +
      '<button type="button" class="btn btn-ghost btn-sm" data-action="module-add" data-type="zh2en">＋ 中译英拼写</button>' +
      '<button type="button" class="btn btn-ghost btn-sm module-reset" data-action="module-reset">恢复默认流程</button>' +
    '</div>' +
    '<p class="small muted" style="margin-top:10px">每个模块独立设置重测；错误率 = 错词数 ÷ 本轮词数 × 100%。只有错误率严格大于阈值才会重测，最多重测到次数上限。「重测范围」可选：只测没过的词（每轮只考答错的词），或全部词（每轮重考整批，最终结果以最后一轮为准）。</p>' +
    '<p class="small muted" style="margin-top:6px">「最终凭据」可以勾选多个（计分模块与背诵都可以选）：选中的部分<b>全部通过</b>，该词才记入「已背」；每个凭据按它走完重测后的最终结果算（重测范围选「全部词」时取最后一轮）。一个都不选时沿用默认规则：所有计分模块都通过才算背过。背诵模块不计分，视为通过。</p>' +
    '<div class="flow-preview" style="margin-top:12px"><span class="small muted">预览</span>' + flowChipsHtml() + '</div>';
  }

  function importFlowHtml() {
    var cur = activeBookId();
    var others = BOOK_IDS.filter(function (id) { return id !== cur; });
    if (!others.length) return '';
    return '<div class="flow-import">' +
      '<span class="small muted">从其他词书导入流程：</span>' +
      others.map(function (id) {
        return '<button type="button" class="btn btn-ghost btn-sm" data-action="import-flow" data-book="' + id + '">' +
          esc(BOOKS[id].name) + '</button>';
      }).join('') +
      '</div>';
  }

  function viewSettings() {
    var keepY = window.scrollY || window.pageYOffset || 0;
    var s = state.settings;
    var st = speechStatus();
    var voiceNote = speechNoteText();
    var book = activeBookId();
    var unit = bookUnit(book);

    setView(
      pageHead('设置', '词书、背生词流程、朗读、数据与进度管理。') +
      '<div class="settings-stack">' +

        '<section class="panel settings-panel">' +
          '<h2>词书</h2><p>切换后，首页、现斩现学、背生词、记录和词库管理都只显示当前词书；两本词书的进度互不影响。</p>' +
          '<div class="book-switch" style="margin-top:12px">' + BOOK_IDS.map(function (id) {
            var b = BOOKS[id];
            var on = id === book;
            return '<button type="button" class="book-pill' + (on ? ' is-active' : '') + '" role="tab" aria-selected="' + (on ? 'true' : 'false') +
              '" data-action="switch-book" data-book="' + id + '">' +
              '<span class="book-pill-name">' + esc(b.name) + '</span>' +
              '<span class="book-pill-meta">' + fmtNum(b.items.length) + ' ' + (b.unit || '条') + ' · ' + esc(b.desc) + '</span></button>';
          }).join('') + '</div>' +
          '<p class="small muted" style="margin-top:10px">当前：' + esc(bookName(book)) + '，已斩 ' + countActiveSet(state.slashed) + ' / 生词本 ' + countActiveSet(state.unslashed) +
            ' / 本轮已背 ' + countActiveSet(state.recited) + '（单位：' + unit + '）</p>' +
        '</section>' +

        '<section class="panel settings-panel">' +
          '<h2>背生词流程</h2><p>当前词书「' + esc(bookName(book)) + '」单独使用一套流程；背生词与「现斩现学」的背诵阶段共用它。每本词书的流程互不影响，可分别设置；也可以从其他词书导入。</p>' +
          '<div style="margin-top:14px">' + moduleConfigHtml() + '</div>' +
          importFlowHtml() +
        '</section>' +

        '<section class="panel settings-panel" id="practice-flow-panel">' +
          '<h2>加练流程</h2><p>所有「加练」按钮统一按这套模块执行。加练结果记入<strong>背生词</strong>记录并打「加练」标签，不计入本轮已背、不影响复习排期。模块同样支持背诵 / 英译中 / 中译英拼写任意组合、各自的重测规则和最终凭据。</p>' +
          practiceFlowPanelHtml() +
        '</section>' +

        '<section class="panel settings-panel" id="wrong-auto-panel">' +
          wrongAutoPanelHtml() +
        '</section>' +

        '<section class="panel settings-panel">' +
          '<h2>复习间隔</h2><p>从「背生词」记录当天起算，填写第几天到期复习，可随时手动调整；用逗号、空格或顿号分隔。留空表示不自动安排复习。</p>' +
          '<div class="review-days-row">' +
            '<input type="text" id="review-days" class="review-days-input" inputmode="numeric" autocomplete="off" spellcheck="false" value="' +
              esc(reviewDays().join(', ')) + '" placeholder="例如 1, 3, 5, 9, 14, 21" aria-label="复习间隔天数">' +
            '<button type="button" class="btn btn-primary btn-sm" data-action="save-review-days">保存</button>' +
            '<button type="button" class="btn btn-ghost btn-sm" data-action="default-review-days">恢复默认</button>' +
          '</div>' +
          '<p class="small" id="review-days-preview" style="margin-top:8px;color:var(--accent)">' +
            (reviewDays().length
              ? '当前：第 ' + esc(reviewDays().join(' / ')) + ' 天复习（共 ' + reviewDays().length + ' 个节点，最长 ' + reviewMaxDay() + ' 天）'
              : '当前：未设置任何复习日，不会产生到期复习') +
          '</p>' +
        '</section>' +

        '<section class="panel settings-panel">' +
          '<h2>朗读</h2><p id="speech-note">' + esc(voiceNote) + '</p>' +
          '<p class="small" id="speech-engine" style="margin-top:6px;color:var(--accent)">当前引擎：' + esc(st.label) + '</p>' +
          '<div class="setting-row">' +
            '<div class="setting-copy"><strong>播放声音（总开关）</strong><span>统一控制朗读与对错音效，默认关闭；开启后朗读、拼写发音与音效一起生效</span></div>' +
            '<button type="button" class="switch" role="switch" aria-checked="' + (s.voice ? 'true' : 'false') +
              '" aria-label="播放声音总开关" data-action="toggle-voice"></button>' +
          '</div>' +
          '<div class="setting-row">' +
            '<div class="setting-copy"><strong>自动朗读</strong><span>每翻到一个新词时自动读一遍（拼写模块不朗读，避免泄题）</span></div>' +
            '<button type="button" class="switch" role="switch" aria-checked="' + (s.autoSpeak ? 'true' : 'false') +
              '" aria-label="自动朗读" data-action="toggle-autospeak"></button>' +
          '</div>' +
          '<div class="setting-row">' +
            '<div class="setting-copy"><strong>在线发音备用</strong><span>系统语音不可用时，从在线词典获取 MP3；需要联网，会发送当前单词</span></div>' +
            '<button type="button" class="switch" role="switch" aria-checked="' + (s.onlineAudio !== false ? 'true' : 'false') +
              '" aria-label="在线发音备用" data-action="toggle-online-audio"></button>' +
          '</div>' +
          '<div class="setting-actions">' +
            '<button type="button" class="btn btn-ghost btn-sm" data-action="test-voice">试听 abandon</button>' +
          '</div>' +
        '</section>' +

        '<section class="panel settings-panel">' +
          '<h2>数据</h2><p>进度保存在当前浏览器的 localStorage，不会上传到任何服务器。以下操作都使用同一份存档格式（新格式 v2，同时兼容旧版 v1）。</p>' +
          '<div class="setting-row">' +
            '<div class="setting-copy"><strong>复制存档到剪贴板</strong><span>把当前全部进度复制成 JSON 文本，可直接粘贴到另一台设备</span></div>' +
            '<button type="button" class="btn btn-ghost btn-sm" data-action="copy-backup">复制存档</button>' +
          '</div>' +
          '<div class="setting-row">' +
            '<div class="setting-copy"><strong>粘贴导入存档</strong><span>打开输入框，粘贴新格式或旧格式 JSON 后覆盖当前进度</span></div>' +
            '<button type="button" class="btn btn-ghost btn-sm" data-action="paste-import">粘贴导入</button>' +
          '</div>' +
          '<div class="setting-row">' +
            '<div class="setting-copy"><strong>导出备份文件</strong><span>下载 JSON 文件，方便离线保存或发给别人</span></div>' +
            '<button type="button" class="btn btn-ghost btn-sm" data-action="backup">导出文件</button>' +
          '</div>' +
          '<div class="setting-row">' +
            '<div class="setting-copy"><strong>从文件导入</strong><span>选择之前导出的备份 JSON 文件（新旧格式都支持）</span></div>' +
            '<button type="button" class="btn btn-ghost btn-sm" data-action="import">选择文件</button>' +
          '</div>' +
          '<div class="setting-row">' +
            '<div class="setting-copy"><strong>恢复初始进度</strong><span>回到 C++ 版存档的初始状态（已斩 ' +
              fmtNum((SEED.slashed || []).length) + ' / 生词本 ' + fmtNum((SEED.unslashed || []).length) + '，流程与设置也恢复默认）</span></div>' +
            '<button type="button" class="btn btn-ghost btn-sm" data-action="reset-seed">恢复</button>' +
          '</div>' +
          '<div class="setting-row">' +
            '<div class="setting-copy"><strong style="color:#f0a5ae">清空所有进度</strong><span>删除全部身份、记录和设置，不可撤销</span></div>' +
            '<button type="button" class="btn btn-danger btn-sm" data-action="clear-all">清空</button>' +
          '</div>' +
          '<input type="file" id="import-file" accept=".json,application/json" hidden>' +
        '</section>' +

        '<section class="panel settings-panel">' +
          '<h2>关于</h2><p>main.cpp 的静态网页移植版 · v2：词书目、模块化背生词流程、新记录体系、词库管理与词组子系统。</p>' +
          '<dl class="kv-list" style="margin-top:6px">' +
            '<div class="kv"><dt>当前词书</dt><dd style="font-size:14px">' + esc(bookName(book)) + '</dd></div>' +
            '<div class="kv"><dt>词书条目</dt><dd>' + fmtNum(bookTotal()) + '<small>' + unit + '</small></dd></div>' +
            '<div class="kv"><dt>已斩</dt><dd>' + fmtNum(countActiveSet(state.slashed)) + '<small>' + unit + '</small></dd></div>' +
            '<div class="kv"><dt>生词本</dt><dd>' + fmtNum(countActiveSet(state.unslashed)) + '<small>' + unit + '</small></dd></div>' +
            '<div class="kv"><dt>记录</dt><dd>' + fmtNum(state.records.filter(function (r) { return r.book === book; }).length) + '<small>条</small></dd></div>' +
            '<div class="kv"><dt>版本</dt><dd style="font-size:14px">Web 2.0</dd></div>' +
          '</dl>' +
        '</section>' +

      '</div>'
    );

    var rdInput = $('#review-days');
    if (rdInput) {
      rdInput.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); saveReviewDaysFromInput(); }
      });
      rdInput.addEventListener('blur', function () { saveReviewDaysFromInput(true); });
    }

    var fileInput = $('#import-file');
    if (fileInput) {
      fileInput.addEventListener('change', function () {
        if (fileInput.files && fileInput.files[0]) importBackup(fileInput.files[0]);
      });
    }

    bindModuleSettings();
    bindPracticeFlowSettings();
    bindWrongAutoSettings();
    if (keepY) window.scrollTo(0, keepY);
  }

  function saveReviewDaysFromInput(silent) {
    var inp = document.getElementById('review-days');
    if (!inp) return;
    var days = normalizeReviewDays(inp.value);
    state.settings.reviewDays = days;
    inp.value = days.join(', ');
    var preview = document.getElementById('review-days-preview');
    if (preview) {
      preview.textContent = days.length
        ? '当前：第 ' + days.join(' / ') + ' 天复习（共 ' + days.length + ' 个节点，最长 ' + days[days.length - 1] + ' 天）'
        : '当前：未设置任何复习日，不会产生到期复习';
    }
    touch();
    if (!silent) toast(days.length ? '复习间隔已保存' : '已清空复习间隔', 'good');
  }

  function bindModuleSettings() {
    var view = $('#view');
    if (!view) return;
    var curMods = activeModules();
    $$('.module-card', view).forEach(function (card) {
      var idx = parseInt(card.getAttribute('data-idx'), 10);
      var m = curMods[idx];
      if (!m) return;
      var rule = $('.module-rule', card);
      function refreshRule() {
        if (!rule) return;
        if (m.type === 'recite') rule.textContent = '浏览，不计分';
        else if (m.retestEnabled === false) rule.textContent = '不重测';
        else rule.textContent = '错>' + m.retestErrorRate + '% 重测≤' + m.retestMax + '轮' + (m.retestScope === 'all' ? '·全部词' : '');
      }
      function refreshPreview() {
        var preview = $('#view .flow-preview');
        if (preview) preview.innerHTML = '<span class="small muted">预览</span>' + flowChipsHtml();
      }
      var finalBox = $('[data-module-field="finalVerdict"]', card);
      if (finalBox) {
        finalBox.addEventListener('change', function () {
          m.finalVerdict = finalBox.checked;
          var lab = finalBox.parentNode;
          if (lab && lab.classList) lab.classList.toggle('is-on', !!m.finalVerdict);
          card.classList.toggle('is-final', !!m.finalVerdict);
          touch();
          refreshPreview();
        });
      }
      var scopeSel = $('[data-module-field="retestScope"]', card);
      if (scopeSel) {
        scopeSel.addEventListener('change', function () {
          m.retestScope = scopeSel.value === 'all' ? 'all' : 'wrong';
          refreshRule();
          touch();
          refreshPreview();
        });
      }
      var check = $('[data-module-field="retestEnabled"]', card);
      if (check) {
        check.addEventListener('change', function () {
          m.retestEnabled = check.checked;
          var rl = check.parentNode;
          if (rl && rl.classList) rl.classList.toggle('is-on', !!m.retestEnabled);
          $$('input[type="number"], select[data-module-field="retestScope"]', card).forEach(function (n) { n.disabled = !check.checked; });
          refreshRule();
          touch();
          refreshPreview();
        });
      }
      $$('input[type="number"]', card).forEach(function (inp) {
        var field = inp.getAttribute('data-module-field');
        var maxV = field === 'retestErrorRate' ? 100 : 999;
        inp.addEventListener('input', function () {
          if (inp.value === '') return;
          m[field] = clampInt(inp.value, 0, maxV, field === 'retestErrorRate' ? 10 : 20);
          refreshRule();
          touch();
        });
        inp.addEventListener('change', function () {
          m[field] = clampInt(inp.value, 0, maxV, field === 'retestErrorRate' ? 10 : 20);
          inp.value = m[field];
          refreshRule();
          touch();
        });
      });
    });
  }

  function moduleAdd(type) {
    if (!MODULE_TYPES[type]) return;
    var id = 'm' + Date.now().toString(36) + Math.floor(Math.random() * 1000).toString(36);
    var m = { id: id, type: type };
    if (type !== 'recite') { m.retestEnabled = true; m.retestErrorRate = 10; m.retestMax = 20; m.retestScope = 'wrong'; }
    activeModules().push(m);
    touch();
    viewSettings();
    toast('已添加「' + MODULE_TYPES[type] + '」模块', 'good');
  }

  function moduleMove(idx, delta) {
    var list = activeModules();
    var to = idx + delta;
    if (idx < 0 || idx >= list.length || to < 0 || to >= list.length) return;
    var tmp = list[idx]; list[idx] = list[to]; list[to] = tmp;
    touch();
    viewSettings();
  }

  function moduleDelete(idx) {
    var list = activeModules();
    if (idx < 0 || idx >= list.length) return;
    if (list.length <= 1) { toast('至少要保留一个模块', 'bad'); return; }
    list.splice(idx, 1);
    touch();
    viewSettings();
    toast('已删除模块', 'good');
  }

  function moduleReset() {
    state.settings.flows[activeBookId()] = defaultModules();
    touch();
    viewSettings();
    toast('已恢复当前词书的默认流程', 'good');
  }

  /* 从其他词书导入流程：只覆盖当前词书的流程，来源词书不变 */
  function importFlowFromBook(srcId) {
    var dstId = activeBookId();
    if (!BOOKS[srcId] || srcId === dstId) return;
    var src = modulesFor(srcId);
    confirmDialog({
      title: '从其他词书导入流程？',
      body: '将用「' + esc(BOOKS[srcId].name) + '」的背生词流程（' + src.length + ' 个模块）覆盖当前词书「' + esc(bookName(dstId)) + '」的流程；其他词书不受影响。',
      confirmText: '覆盖导入',
      danger: true
    }).then(function (ok) {
      if (!ok) return;
      var copy = normalizeModules(JSON.parse(JSON.stringify(src)));
      state.settings.flows[dstId] = copy;
      touch();
      viewSettings();
      toast('已从「' + BOOKS[srcId].name + '」导入流程', 'good');
    });
  }

  function switchBook(book) {
    if (!BOOKS[book] || book === activeBookId()) return;
    state.settings.book = book;
    App.pendingSearch = '';
    touch();
    render();
    toast('已切换到「' + BOOKS[book].name + '」', 'good');
  }

  /* ----------------------------- 学习流程 ----------------------------- */

  function applyScreen(passed, failed) {
    passed.forEach(function (no) {
      state.slashed.add(no);
      state.unslashed.delete(no);
      state.recited.delete(no);
    });
    failed.forEach(function (no) {
      state.unslashed.add(no);
      state.slashed.delete(no);
    });
    touch();
  }

  function saveRecited(covered, opts) {
    if (!covered || !covered.size) return null;
    var rec = addRecord('recite', Array.from(covered), opts || {});
    covered.forEach(function (no) { state.recited.add(no); });
    touch();
    return rec;
  }

  async function runModuleSequence(libIds, label, opts) {
    opts = opts || {};
    var book = opts.book || activeBookId();
    var lib = libIds.slice();
    var modules = opts.modules ? opts.modules : modulesFor(book);
    var completed = [];
    var passedSets = [];
    var verdictSets = [];
    var prevResult = null;
    var cancelled = false;
    var total = lib.length;
    var testedSet = new Set();

    for (var mi = 0; mi < modules.length; mi++) {
      var m = modules[mi];
      var mode = m.type === 'recite' ? 'recite' : (m.type === 'en2zh' ? 'test' : 'spell');
      var res = await runTask({
        ids: lib,
        mode: mode,
        title: label + ' · ' + MODULE_TYPES[m.type],
        subtitle: '第 ' + (mi + 1) + ' / ' + modules.length + ' 部分 · 本轮 ' + total + ' 个' +
          (m.type !== 'recite' ? ' · ' + moduleRuleShort(m) : ''),
        step: { i: mi + 1, total: modules.length },
        autoFinish: m.type !== 'recite',
        prevResult: prevResult,
        book: book
      });

      res.passed.forEach(function (no) { testedSet.add(no); });
      res.failed.forEach(function (no) { testedSet.add(no); });
      if (res.cancelled) { cancelled = true; break; }

      if (m.type === 'recite') {
        completed.push({ module: m, recite: true, correct: total, wrong: 0, retests: 0 });
        verdictSets.push({ id: m.id, graded: false, passed: new Set(lib) });
        prevResult = { label: MODULE_TYPES.recite, recite: true };
        continue;
      }

      var finalWrong = new Set(res.failed);
      var finalPassed = new Set(res.passed);
      var retests = 0;
      var rate = total ? (finalWrong.size / total * 100) : 0;

      var scopeAll = m.retestScope === 'all';
      if (m.retestEnabled && m.retestMax > 0) {
        while (finalWrong.size > 0 && rate > m.retestErrorRate && retests < m.retestMax) {
          retests++;
          var wrongList = Array.from(finalWrong);
          var retestIds = scopeAll ? lib.slice() : wrongList;
          var rr = await runTask({
            ids: retestIds,
            mode: mode,
            title: label + ' · ' + MODULE_TYPES[m.type] + ' 重测 ' + retests + '/' + m.retestMax,
            subtitle: (scopeAll ? '重测全部 ' + retestIds.length + ' 个' : '上一轮错 ' + wrongList.length + ' 个') +
              ' · 错误率 ' + rate.toFixed(1) + '% > ' + m.retestErrorRate + '%',
            autoFinish: true,
            prevResult: null,
            book: book
          });
          rr.passed.forEach(function (no) { testedSet.add(no); });
          rr.failed.forEach(function (no) { testedSet.add(no); });
          if (rr.cancelled) { cancelled = true; break; }
          if (scopeAll) {
            /* 重测全部词：整批重考，以最后一轮的结果作为这一部分的最终结果 */
            finalPassed = new Set(rr.passed);
            finalWrong = new Set(rr.failed);
          } else {
            rr.passed.forEach(function (no) {
              finalWrong.delete(no);
              finalPassed.add(no);
            });
          }
          rate = total ? (finalWrong.size / total * 100) : 0;
        }
      }
      if (cancelled) break;

      passedSets.push(finalPassed);
      verdictSets.push({ id: m.id, graded: true, passed: finalPassed });
      completed.push({ module: m, correct: finalPassed.size, wrong: finalWrong.size, retests: retests });
      var finalMarks = {};
      finalPassed.forEach(function (no) { finalMarks[no] = 1; });
      finalWrong.forEach(function (no) { finalMarks[no] = 2; });
      prevResult = { label: MODULE_TYPES[m.type], correct: finalPassed.size, wrong: finalWrong.size, retests: retests, marks: finalMarks };
    }

    /* 最终凭据：可以选多个模块，选中的全部按各自走完重测后的最终结果判定
       （重测全部词时取最后一轮），全部通过才记入已背；没选时沿用旧规则：所有计分模块都通过。 */
    var finalMods = modules.filter(function (m) { return !!m.finalVerdict; });
    var finalIds = {};
    finalMods.forEach(function (m) { finalIds[m.id] = 1; });
    var basis = finalMods.length
      ? verdictSets.filter(function (v) { return !!finalIds[v.id]; })
      : verdictSets.filter(function (v) { return v.graded; });

    var covered = new Set();
    if (basis.length) {
      lib.forEach(function (no) {
        var ok = true;
        for (var s = 0; s < basis.length; s++) {
          if (!basis[s].passed.has(no)) { ok = false; break; }
        }
        if (ok) covered.add(no);
      });
    } else if (!cancelled && !finalMods.length) {
      covered = new Set(lib);
    }

    return { cancelled: cancelled, covered: covered, tested: testedSet, completed: completed, total: total, passedSets: passedSets };
  }

  async function flowLearn() {
    var book = activeBookId();
    var unit = bookUnit(book);
    var pool = newPool();
    if (!pool.length) { toast('没有可现斩现学的' + unit + '了', 'bad'); return; }

    var examIds = sample(pool, SCREEN_BATCH);
    var screenStart = nowParts();
    var screen = await runTask({
      ids: examIds,
      mode: 'screen',
      title: '现斩现学 · 初筛',
      subtitle: '从 ' + pool.length + ' 个待学' + unit + '中抽取 ' + examIds.length + ' 个 · 会→已斩，不会→生词本',
      book: book
    });

    applyScreen(screen.passed, screen.failed);
    if (screen.passed.size) {
      addRecord('slash', Array.from(screen.passed), { book: book, start: screenStart, actions: ['现斩现学·初筛'] });
    }

    if (screen.cancelled || !screen.failed.size) {
      showLearnResult(screen, null, null, book);
      return;
    }

    var batch = pickStudyBatch(Array.from(screen.failed), STUDY_BATCH);
    var cycleStart = nowParts();
    var cycle = await runModuleSequence(batch, '现斩现学', { book: book });
    saveRecited(cycle.covered, { book: book, start: cycleStart });
    showLearnResult(screen, batch, cycle, book);
  }

  function showLearnResult(screen, batch, cycle, book) {
    var unit = bookUnit(book);
    var remain = reciteRemain();
    var note = '';
    var stats;
    var title;
    var desc;

    if (!cycle) {
      title = screen.cancelled ? '初筛已中断' : '初筛完成';
      desc = screen.cancelled
        ? '已作答的分类已经保存，未作答的' + unit + '保持原状。'
        : '这一批里没有需要当场背的' + unit + '。';
      stats = [
        { label: '斩掉', value: screen.passed.size, cls: 'pass' },
        { label: '进生词本', value: screen.failed.size, cls: 'fail' },
        { label: '生词本待背', value: remain }
      ];
      note = '已记录「斩」：' + screen.passed.size + ' ' + unit + '。生词本 ' + countActiveSet(state.unslashed) + ' ' + unit +
        '，其中本轮待背 ' + remain + ' ' + unit + '。没有单独的现斩现学记录。';
    } else {
      title = cycle.cancelled ? '本批中途结束' : '这一批背完了';
      desc = '已按你的模块流程走完，通过的词记入「背生词」记录。';
      stats = [
        { label: '斩掉', value: screen.passed.size, cls: 'pass' },
        { label: '进生词本', value: screen.failed.size, cls: 'fail' },
        { label: '本批背过', value: cycle.covered.size }
      ];
      note = '本批 ' + batch.length + ' 个：背过 ' + cycle.covered.size + '。流程：' + esc(moduleSummaryText(cycle.completed)) +
        '。已分别记录「斩」（' + screen.passed.size + '）和「背生词」（' + cycle.covered.size + '）。' +
        (cycle.cancelled ? '中途退出，已完成模块的通过/重测结果已保存。' : '') +
        '生词本待背 ' + remain + ' ' + unit + '。';
    }

    renderResult({
      icon: cycle ? 'i-check' : 'i-spark',
      tone: cycle ? 'green' : '',
      title: title,
      desc: desc,
      stats: stats,
      note: note,
      actions: [
        { href: '#/recite', label: '去背生词', primary: remain > 0 },
        { href: '#/learn', label: '再来一批' },
        { href: '#/home', label: '回首页' }
      ]
    });
  }

  async function flowReview() {
    var book = activeBookId();
    var unit = bookUnit(book);
    var ids = Array.from(arrange().due);
    if (!ids.length) { toast('今天没有到期的复习', 'bad'); return; }
    var start = nowParts();
    var sourceIds = anchorSourceIdsFor(ids);

    var res = await runTask({
      ids: ids,
      mode: 'test',
      title: '复习单词',
      subtitle: '今天到期的 ' + ids.length + ' 个' + unit + ' · 以背生词记录为起点',
      book: book
    });

    /* 复习结果按重测记录保存，并打上「复习」标签，来源为对应的背生词记录 */
    if (res.passed.size) {
      addRecord('retest_pass', Array.from(res.passed), { book: book, start: start, review: true, sourceIds: sourceIds });
    }
    if (res.failed.size) {
      addRecord('retest_fail', Array.from(res.failed), { book: book, start: start, review: true, sourceIds: sourceIds });
    }

    renderResult({
      icon: res.failed.size ? 'i-rotate' : 'i-check',
      tone: res.failed.size ? '' : 'green',
      title: res.cancelled ? '复习已中断' : (res.failed.size ? '复习完成，还有硬骨头' : '复习全部通过'),
      desc: res.cancelled ? '已作答的结果已按重测记录保存。' : '排期仍按原来的背生词记录日期计算，这次复习不会重排。',
      stats: [
        { label: '复习' + unit + '数', value: res.total },
        { label: '通过', value: res.passed.size, cls: 'pass' },
        { label: '不会', value: res.failed.size, cls: 'fail' }
      ],
      note: '复习结果记入「重测通过 / 重测不会」并打上「复习」标签，来源是这些' + unit + '最近的背生词记录；它不参与排期，到期日始终由背生词当天决定，也不改变「已斩 / 生词本」身份。',
      actions: [
        { href: '#/home', label: '回首页', primary: true },
        { href: '#/learn', label: '去现斩现学' },
        { href: '#/records/retest_pass', label: '看复习记录' }
      ]
    });
  }

  async function flowSlash() {
    var book = activeBookId();
    var unit = bookUnit(book);
    var ids = newWordPoolForSlash();
    if (!ids.length) { toast('没有待分类的' + unit + '了', 'bad'); return; }
    var start = nowParts();

    var res = await runTask({
      ids: ids,
      mode: 'screen',
      title: '斩！',
      subtitle: '批量初筛 ' + ids.length + ' ' + unit + ' · 只分类，不背',
      book: book
    });

    applyScreen(res.passed, res.failed);
    if (res.passed.size) addRecord('slash', Array.from(res.passed), { book: book, start: start, actions: ['斩！'] });

    renderResult({
      icon: 'i-zap',
      tone: '',
      title: res.cancelled ? '初筛中断' : '斩词完成',
      desc: res.cancelled ? '已作答的' + unit + '已按结果保存，未作答的保持原状。' : '所有抽到的' + unit + '都分类完了。',
      stats: [
        { label: '作答', value: res.answered },
        { label: '斩掉', value: res.passed.size, cls: 'pass' },
        { label: '进生词本', value: res.failed.size, cls: 'fail' }
      ],
      note: '已记录「斩」：' + res.passed.size + ' ' + unit + '。累计已斩 ' + countActiveSet(state.slashed) + ' / ' + fmtNum(bookTotal()) +
        ' ' + unit + '；生词本 ' + countActiveSet(state.unslashed) + ' ' + unit + '，其中待背 ' + reciteRemain() + '。',
      actions: [
        { href: '#/recite', label: '去背生词', primary: true },
        { href: '#/slash', label: '再斩一批' },
        { href: '#/home', label: '回首页' }
      ]
    });
  }

  async function flowRecite() {
    var book = activeBookId();
    var unit = bookUnit(book);
    var pool = activeItems().filter(function (it) {
      return state.unslashed.has(it.no) && !state.recited.has(it.no);
    }).map(function (it) { return it.no; });
    if (!pool.length) { toast('本轮生词已经全部背完', 'bad'); return; }

    var batch = pickStudyBatch(pool, STUDY_BATCH);
    var start = nowParts();
    var cycle = await runModuleSequence(batch, '背生词', { book: book });
    saveRecited(cycle.covered, { book: book, start: start });

    renderResult({
      icon: cycle.cancelled ? 'i-layers' : 'i-check',
      tone: cycle.cancelled ? '' : 'green',
      title: cycle.cancelled ? '背词中断' : '这一批背完了',
      desc: cycle.cancelled ? '已完成模块的结果已保存，没过的仍在待背池。' : '计入已背：' + settleRuleText() + '。',
      stats: [
        { label: '本批', value: batch.length },
        { label: '背过', value: cycle.covered.size, cls: 'pass' },
        { label: '待背余量', value: reciteRemain() }
      ],
      note: '流程：' + esc(moduleSummaryText(cycle.completed)) + '。本轮已背 ' + countActiveSet(state.recited) + ' ' + unit +
        '；没过的' + unit + '不会写入「本轮已背」，下次还会抽到。',
      actions: [
        { href: '#/recite', label: '再背一批', primary: reciteRemain() > 0 },
        { href: '#/reslash', label: '重斩生词' },
        { href: '#/home', label: '回首页' }
      ]
    });
  }

  async function flowReslash() {
    var book = activeBookId();
    var unit = bookUnit(book);
    var ids = activeItems().filter(function (it) { return state.unslashed.has(it.no); }).map(function (it) { return it.no; });
    if (!ids.length) { toast('生词本是空的', 'bad'); return; }
    var start = nowParts();

    var res = await runTask({
      ids: ids,
      mode: 'screen',
      title: '重斩生词',
      subtitle: '生词本 ' + ids.length + ' ' + unit + ' · 会的毕业，答错的保持原状',
      book: book
    });

    /* 只处理答“会”的词：移出生词本并加入已斩；答错和未答的词完全不动 */
    applyScreen(res.passed, new Set());
    if (res.passed.size) addRecord('slash', Array.from(res.passed), { book: book, start: start, actions: ['重斩'] });

    renderResult({
      icon: 'i-refresh',
      tone: '',
      title: res.cancelled ? '重斩中断' : '重斩完成',
      desc: '只有答「会」的' + unit + '毕业；答「不会」的' + unit + '没有做任何操作。',
      stats: [
        { label: '作答', value: res.answered },
        { label: '毕业', value: res.passed.size, cls: 'pass' },
        { label: '答错 · 不变', value: res.failed.size, cls: 'fail' }
      ],
      note: '答错的' + unit + '没有被加入本轮已背，也没有被移出生词本；仍留在生词本里。生词本还剩 ' + countActiveSet(state.unslashed) +
        ' ' + unit + '，本轮待背 ' + reciteRemain() + '。',
      actions: [
        { href: '#/recite', label: '去背生词', primary: true },
        { href: '#/reslash', label: '再斩一次' },
        { href: '#/home', label: '回首页' }
      ]
    });
  }

  async function flowResetRecite() {
    var active = countActiveSet(state.recited);
    if (!active) { toast('当前词书没有背词进度', 'bad'); return; }
    var ok = await confirmDialog({
      title: '重置背词进度？',
      body: '将把当前词书「' + bookName(activeBookId()) + '」里 ' + active + ' 个已背生词放回待背池，只影响当前词书，其他词书不变。',
      confirmText: '重置',
      danger: true
    });
    if (!ok) return;
    activeItems().forEach(function (it) { state.recited.delete(it.no); });
    touch();
    toast('背词进度已重置', 'good');
    render();
  }

  async function flowFinalExam() {
    var book = activeBookId();
    var unit = bookUnit(book);
    var ids = activeItems().filter(function (it) {
      return state.unslashed.has(it.no);
    }).map(function (it) { return it.no; });
    if (!ids.length) { toast('生词本是空的，没有可测试的' + unit, 'bad'); return; }

    var start = nowParts();
    var sourceIds = anchorSourceIdsFor(ids);
    var res = await runTask({
      ids: ids,
      mode: 'test',
      title: '期末测试',
      subtitle: '生词本全部 ' + ids.length + ' ' + unit + ' · 结果记入重测通过 / 重测不会',
      book: book
    });

    resetAutoCollectInfo();
    if (res.passed.size) addRecord('retest_pass', Array.from(res.passed), { book: book, start: start, sourceIds: sourceIds, actions: ['期末测试'] });
    if (res.failed.size) addRecord('retest_fail', Array.from(res.failed), { book: book, start: start, sourceIds: sourceIds, actions: ['期末测试'] });
    var examAutoNote = takeAutoCollectText();

    renderResult({
      icon: res.failed.size ? 'i-rotate' : 'i-check',
      tone: res.failed.size ? '' : 'green',
      title: res.cancelled ? '期末测试已中断' : (res.failed.size ? '期末测试完成' : '期末测试全部通过'),
      desc: '测试结果已记入重测记录；没有改变「已斩 / 生词本 / 本轮已背」和复习排期。',
      stats: [
        { label: '已测' + unit + '数', value: res.answered },
        { label: '生词本总数', value: ids.length },
        { label: '通过', value: res.passed.size, cls: 'pass' },
        { label: '不会', value: res.failed.size, cls: 'fail' }
      ],
      note: '来源记录：' + esc(sourceIds.join('、') || '—') + '。标签：期末测试。' + (examAutoNote ? '<br><strong>' + esc(examAutoNote) + '</strong>' : ''),
      actions: [
        { href: '#/records/retest_pass', label: '看重测通过', primary: true },
        { href: '#/records/retest_fail', label: '看重测不会' },
        { href: '#/exam', label: '再测一遍' },
        { href: '#/home', label: '回首页' }
      ]
    });
  }

  async function flowRetestRecords(records, label, backHref) {
    var recs = (records || []).filter(Boolean);
    if (!recs.length) { toast('没有可重测的记录', 'bad'); return; }
    var ids = {};
    recs.forEach(function (r) { r.ids.forEach(function (no) { ids[no] = 1; }); });
    var list = Object.keys(ids).map(Number).filter(isNum);
    if (!list.length) { toast('这些记录里没有可重测的词', 'bad'); return; }

    var book = recs[0].book || activeBookId();
    var unit = bookUnit(book);
    var start = nowParts();
    var sourceIds = recs.map(function (r) { return r.id; });

    var res = await runTask({
      ids: list,
      mode: 'test',
      title: label,
      subtitle: '来源 ' + recs.length + ' 条记录 · ' + list.length + ' ' + unit + ' · 结果记入重测通过 / 重测不会',
      book: book
    });

    resetAutoCollectInfo();
    if (res.passed.size) addRecord('retest_pass', Array.from(res.passed), { book: book, start: start, sourceIds: sourceIds });
    if (res.failed.size) addRecord('retest_fail', Array.from(res.failed), { book: book, start: start, sourceIds: sourceIds });
    var autoNote = takeAutoCollectText();

    App.lastBatchIds = list.slice();
    App.lastBatchLabel = label + ' · 重测后加练';
    App.lastBatchSourceIds = sourceIds.slice();
    App.lastBackHref = backHref || '#/records';

    renderResult({
      icon: 'i-rotate',
      tone: '',
      title: res.cancelled ? '重测已中断' : '重测完成',
      desc: '结果已分别记入「重测通过」和「重测不会」，并记录来源记录编号。',
      stats: [
        { label: '测试' + unit + '数', value: res.total },
        { label: '通过', value: res.passed.size, cls: 'pass' },
        { label: '不会', value: res.failed.size, cls: 'fail' }
      ],
      note: '来源记录：' + esc(sourceIds.join('、')) + '。单词身份和复习排期没有改变。' + (autoNote ? '<br><strong>' + esc(autoNote) + '</strong>' : ''),
      actions: [
        { href: backHref || '#/records', label: '返回来源', primary: true },
        { action: 'practice-again', label: '加练这批词' },
        { href: '#/records/retest_fail', label: '看重测不会' },
        { href: '#/home', label: '回首页' }
      ]
    });
  }

  /* ----------------------------- 加练与批量练习 ----------------------------- */

  var batchPoolSeq = 0;
  var batchPools = {};

  function registerBatchPool(ids, label, opts) {
    opts = opts || {};
    var pid = 'bp' + (++batchPoolSeq);
    batchPools[pid] = {
      ids: (ids || []).filter(isNum).slice(),
      label: label,
      practiceLabel: opts.practiceLabel || label.replace(/^重测/, '加练'),
      backHref: opts.backHref || '',
      sourceIds: opts.sourceIds || null,
      tag: opts.tag || ''
    };
    return pid;
  }

  function uniqueValidIds(ids) {
    var seen = {}, out = [];
    (ids || []).forEach(function (n) {
      n = Number(n);
      if (!isNum(n) || seen[n]) return;
      seen[n] = 1;
      out.push(n);
    });
    return out;
  }

  function idsFromRecords(recs) {
    var seen = {}, out = [];
    (recs || []).forEach(function (r) {
      r.ids.forEach(function (no) {
        if (!isNum(no) || seen[no]) return;
        seen[no] = 1; out.push(no);
      });
    });
    return out;
  }

  async function flowRetestList(ids, label, opts) {
    opts = opts || {};
    var list = uniqueValidIds(ids);
    if (!list.length) { toast('没有可重测的词', 'bad'); return; }
    var book = BOOKS[opts.book] ? opts.book : activeBookId();
    var unit = bookUnit(book);
    var start = nowParts();
    var sourceIds = opts.sourceIds || anchorSourceIdsFor(list);
    var backHref = opts.backHref || location.hash || '#/records';

    var res = await runTask({
      ids: list,
      mode: opts.mode || 'test',
      title: label,
      subtitle: list.length + ' ' + unit + ' · 每次全新随机种子、全量打乱 · 结果记入重测通过 / 重测不会',
      book: book
    });

    resetAutoCollectInfo();
    var recOpts = { book: book, start: start, sourceIds: sourceIds, modeTag: opts.modeTag || '' };
    if (opts.tag) recOpts.actions = [opts.tag];
    if (res.passed.size) { var o1 = Object.assign({}, recOpts); addRecord('retest_pass', Array.from(res.passed), o1); }
    if (res.failed.size) { var o2 = Object.assign({}, recOpts); addRecord('retest_fail', Array.from(res.failed), o2); }
    var autoNote = takeAutoCollectText();

    App.lastBatchIds = list.slice();
    App.lastBatchLabel = '加练 · 刚才这批';
    App.lastBatchSourceIds = sourceIds.slice();
    App.lastBackHref = backHref;

    renderResult({
      icon: 'i-rotate',
      tone: '',
      title: res.cancelled ? '重测已中断' : '重测完成',
      desc: '结果已分别记入「重测通过」和「重测不会」。',
      stats: [
        { label: '测试' + unit + '数', value: res.total },
        { label: '通过', value: res.passed.size, cls: 'pass' },
        { label: '不会', value: res.failed.size, cls: 'fail' }
      ],
      note: '来源编号：' + esc(sourceIds.join('、') || '—') + '。单词身份与复习排期未改变。' + (autoNote ? '<br><strong>' + esc(autoNote) + '</strong>' : ''),
      actions: [
        { href: backHref, label: '返回来源', primary: true },
        { action: 'practice-again', label: '加练这批词' },
        { href: '#/records/retest_pass', label: '看重测通过' },
        { href: '#/home', label: '回首页' }
      ]
    });
  }

  /* 加练：走「设置 → 加练流程」配置的模块；结果记入「背生词」并打「加练」标签，
     不加入本轮已背、不触发复习锚点、不改变生词本/已斩身份。 */
  async function flowPractice(ids, label, opts) {
    opts = opts || {};
    var list = uniqueValidIds(ids);
    if (!list.length) { toast('没有可加练的词', 'bad'); return; }
    var book = BOOKS[opts.book] ? opts.book : activeBookId();
    var unit = bookUnit(book);
    var start = nowParts();
    var sourceIds = opts.sourceIds || anchorSourceIdsFor(list);
    var backHref = opts.backHref || location.hash || '#/records';
    var flowLabel = label || '加练';

    var cycle = await runModuleSequence(list, flowLabel, {
      book: book,
      modules: practiceModules().map(function (m) { return Object.assign({}, m); })
    });

    var doneIds = cycle.tested.size
      ? list.filter(function (no) { return cycle.tested.has(no); })
      : (!cycle.cancelled ? list.slice() : []);
    var passIds = doneIds.filter(function (no) { return cycle.covered.has(no); });
    var failIds = doneIds.filter(function (no) { return !cycle.covered.has(no); });

    if (doneIds.length) {
      addRecord('recite', doneIds, {
        book: book, start: start, practice: true,
        actions: ['加练'], sourceIds: sourceIds
      });
    }

    App.lastBatchIds = list.slice();
    App.lastBatchLabel = flowLabel.indexOf('加练') === 0 ? flowLabel : ('加练 · ' + flowLabel);
    App.lastBatchSourceIds = sourceIds.slice();
    App.lastBackHref = backHref;

    renderResult({
      icon: 'i-layers',
      tone: 'green',
      title: cycle.cancelled ? '加练已中断' : '加练完成',
      desc: '本次加练已记入「背生词」记录，并打上醒目的「加练」标签。',
      stats: [
        { label: '本批' + unit + '数', value: list.length },
        { label: '已作答', value: doneIds.length },
        { label: '流程通过', value: passIds.length, cls: 'pass' },
        { label: '未通过', value: failIds.length, cls: 'fail' }
      ],
      note: '按「设置 → 加练流程」的 ' + practiceModules().length + ' 个模块执行；加练不改变已斩、生词本、本轮已背与复习排期。来源编号：' + esc(sourceIds.join('、') || '—'),
      actions: [
        { action: 'practice-again', label: '再来一组加练', primary: true },
        { href: '#/records/recite', label: '看背生词记录' },
        { href: backHref, label: '返回来源' },
        { href: '#/home', label: '回首页' }
      ]
    });
  }

  function practiceType(type) {
    var recs = state.records.filter(function (r) { return r.type === type && r.book === activeBookId(); });
    if (!recs.length) { toast('这一类还没有记录', 'bad'); return; }
    flowPractice(idsFromRecords(recs), '加练 · ' + typeName(type), {
      book: activeBookId(), backHref: '#/records/' + type, sourceIds: recs.map(function (r) { return r.id; })
    });
  }

  function practiceDate(type, date) {
    var recs = state.records.filter(function (r) { return r.type === type && r.date === date && r.book === activeBookId(); });
    if (!recs.length) { toast('这一天没有记录', 'bad'); return; }
    flowPractice(idsFromRecords(recs), '加练 · ' + date, {
      book: activeBookId(), backHref: '#/records/' + type + '/' + date, sourceIds: recs.map(function (r) { return r.id; })
    });
  }

  function practiceRecord(id) {
    var r = recordById(id);
    if (!r) { toast('记录不存在', 'bad'); return; }
    flowPractice(r.ids, '加练 · 单条记录', {
      book: r.book, backHref: '#/records/' + r.type + '/' + r.date + '/' + encodeURIComponent(r.id), sourceIds: [r.id]
    });
  }

  /* 记录多选：多天 / 多条 */
  function selectedDateInfo() {
    var type = App.selDatesType || '';
    var dates = Object.keys(App.selDates || {}).filter(function (d) { return App.selDates[d]; });
    var recs = state.records.filter(function (r) { return r.type === type && r.book === activeBookId() && App.selDates[r.date]; });
    return { type: type, dates: dates, recs: recs, ids: idsFromRecords(recs) };
  }

  function refreshDateSelUI() {
    var type = App.selDatesType || '';
    var info = selectedDateInfo();
    var allDates = {};
    state.records.forEach(function (r) { if (r.type === type && r.book === activeBookId()) allDates[r.date] = 1; });
    var allKeys = Object.keys(allDates);
    var allOn = allKeys.length > 0 && info.dates.length === allKeys.length;
    var cEl = $('#bs-date-count'), wEl = $('#bs-date-words');
    if (cEl) cEl.textContent = info.dates.length;
    if (wEl) wEl.textContent = info.ids.length;
    var allBtn = $('[data-action="toggle-all-dates"]');
    if (allBtn) allBtn.textContent = allOn ? '取消全选' : '全选本页';
    $$('.date-row-v2').forEach(function (row) {
      var d = row.getAttribute('data-date') || '';
      var on = !!App.selDates[d];
      row.classList.toggle('is-sel', on);
      var box = row.querySelector('.sel-box');
      if (box) { box.classList.toggle('is-on', on); box.setAttribute('aria-checked', on ? 'true' : 'false'); }
    });
    $$('[data-action="batch-retest-dates"], [data-action="batch-practice-dates"]').forEach(function (b) {
      b.disabled = info.dates.length === 0;
    });
  }

  function refreshRecSelUI() {
    var count = 0, wordIds = {};
    Object.keys(App.selRecs || {}).forEach(function (id) {
      if (!App.selRecs[id]) return;
      var r = recordById(id);
      if (!r) return;
      count++;
      r.ids.forEach(function (n) { wordIds[n] = 1; });
    });
    var cEl = $('#bs-rec-count'), wEl = $('#bs-rec-words');
    if (cEl) cEl.textContent = count;
    if (wEl) wEl.textContent = Object.keys(wordIds).length;
    var recsNow = $$('.rec-card[data-rec-id]');
    var allOn = recsNow.length > 0 && count === recsNow.length;
    var allBtn = $('[data-action="toggle-all-recs"]');
    if (allBtn) allBtn.textContent = allOn ? '取消全选' : '全选本日';
    recsNow.forEach(function (card) {
      var id = card.getAttribute('data-rec-id') || '';
      var on = !!App.selRecs[id];
      card.classList.toggle('is-sel', on);
      var box = card.querySelector('.sel-box');
      if (box) { box.classList.toggle('is-on', on); box.setAttribute('aria-checked', on ? 'true' : 'false'); }
    });
    $$('[data-action="batch-retest-recs"], [data-action="batch-practice-recs"]').forEach(function (b) {
      b.disabled = count === 0;
    });
  }

  function batchRetestSelectedDates(isPractice) {
    var info = selectedDateInfo();
    if (!info.dates.length || !info.ids.length) { toast('请先勾选要选的日期', 'bad'); return; }
    info.dates.sort();
    var label = isPractice ? ('加练 · 所选 ' + info.dates.length + ' 天') : ('批量重测 · ' + info.dates.length + ' 天');
    var opts = { book: activeBookId(), backHref: location.hash || ('#/records/' + info.type), sourceIds: info.recs.map(function (r) { return r.id; }), tag: isPractice ? '' : '批量重测' };
    if (isPractice) flowPractice(info.ids, label, opts);
    else flowRetestList(info.ids, label, opts);
  }

  function batchRetestSelectedRecs(isPractice) {
    var ids = Object.keys(App.selRecs || {}).filter(function (id) { return App.selRecs[id]; });
    var recs = ids.map(recordById).filter(Boolean);
    var list = idsFromRecords(recs);
    if (!recs.length || !list.length) { toast('请先勾选要选的记录', 'bad'); return; }
    var label = isPractice ? ('加练 · 所选 ' + recs.length + ' 条记录') : ('批量重测 · ' + recs.length + ' 条记录');
    var first = recs[0];
    var opts = { book: first.book, backHref: location.hash || ('#/records/' + first.type + '/' + first.date), sourceIds: recs.map(function (r) { return r.id; }), tag: isPractice ? '' : '批量重测' };
    if (isPractice) flowPractice(list, label, opts);
    else flowRetestList(list, label, opts);
  }

  async function flowPhraseTest(no, mode) {
    var item = ITEM_MAP.get(no);
    if (!item || !isGroupItem(item)) return;
    var label = mode === 'spell' ? '中译英拼写' : (mode === 'test' ? '英译中' : '背诵');
    var start = nowParts();
    var res = await runTask({
      ids: [no],
      mode: mode,
      title: '词组专练 · ' + label,
      subtitle: item.title + ' · ' + item.phrases.length + ' 个词组（组内已打乱）',
      autoFinish: mode !== 'recite',
      book: activeBookId()
    });
    if (mode === 'recite' || res.cancelled && res.answered === 0) { render(); return; }

    applyScreen(res.passed, res.failed);
    if (res.passed.size) addRecord('slash', Array.from(res.passed), { book: activeBookId(), start: start, actions: ['词组专练'] });
    if (res.passed.size) toast('整组已加入已斩', 'good');
    else if (res.failed.size) toast('整组已加入生词本', 'bad');
    render();
  }

  function itemStateText(no) {
    var parts = [];
    if (state.slashed.has(no)) parts.push('已斩');
    if (state.unslashed.has(no)) parts.push('生词本');
    if (state.recited.has(no)) parts.push('已背');
    if (state.wrongBook.has(no)) parts.push('错词本');
    if (mistakeInBook(no)) parts.push('错题本');
    return parts.length ? parts.join(' / ') : '未分类';
  }

  function markManagedRow(no, label) {
    var row = document.querySelector('.manage-row[data-no="' + no + '"]') ||
      document.querySelector('.phrase-card[data-no="' + no + '"]');
    if (!row) return;
    row.classList.add('is-managed');
    var tags = row.querySelector('.manage-tags');
    if (tags) {
      tags.innerHTML = itemBadgesHtml(no) +
        '<span class="manage-change">已改：' + esc(label) + ' · 当前：' + esc(itemStateText(no)) + '</span>';
    }
    var btns = row.querySelector('.manage-btns') || row.querySelector('.phrase-manage');
    var noret = !!(row.closest && row.closest('.manage-panel[data-noret="1"]'));
    if (btns) btns.innerHTML = manageButtonsHtml(no, { showRetest: !noret });
  }

  function manageWord(no, op) {
    var it = ITEM_MAP.get(no);
    if (!it) return;
    var keepY = window.scrollY || window.pageYOffset || 0;
    var inBook = state.unslashed.has(no);
    var inSlash = state.slashed.has(no);
    var inRec = state.recited.has(no);
    var changed = false;
    var label = '';
    var recType = 'recite';

    if (op === 'to-wrongbook') {
      if (!state.wrongBook.has(no)) { state.wrongBook.add(no); changed = true; label = '移入错词本'; recType = 'recite'; }
    } else if (op === 'out-wrongbook') {
      if (state.wrongBook.has(no)) { state.wrongBook.delete(no); changed = true; label = '移出错词本'; recType = 'recite'; }
    } else if (op === 'to-mistake') {
      if (!mistakeInBook(no)) {
        var mws = computeRetestStats().byItem.get(no) || { fail: 0, pass: 0 };
        var mkey = no + '|手动收录';
        state.mistakeBook[mkey] = { key: mkey, no: no, kind: '手动收录', wrong: mws.fail, pass: mws.pass, lastRecordId: '', lastDate: todayISO(), lastTime: nowTime(), addedAt: todayISO() + ' ' + nowTime(), manual: true };
        changed = true; label = '加入错题本'; recType = 'retest_fail';
      }
    } else if (op === 'out-mistake') {
      var mks = mistakeKeysFor(no);
      if (mks.length) {
        mks.forEach(function (k) { delete state.mistakeBook[k]; });
        changed = true; label = '移出错题本'; recType = 'retest_fail';
      }
    } else if (op === 'to-book') {
      if (!inBook) {
        state.unslashed.add(no);
        state.slashed.delete(no);
        changed = true; label = '移入生词本'; recType = 'recite';
      }
    } else if (op === 'out-book') {
      if (inBook) {
        state.unslashed.delete(no);
        state.recited.delete(no);
        changed = true; label = '移出生词本'; recType = 'recite';
      }
    } else if (op === 'slash') {
      if (!inSlash) {
        state.slashed.add(no);
        state.unslashed.delete(no);
        state.recited.delete(no);
        changed = true; label = '斩'; recType = 'slash';
      }
    } else if (op === 'unslash') {
      if (inSlash) {
        state.slashed.delete(no);
        changed = true; label = '取消斩'; recType = 'slash';
      }
    } else if (op === 'recited') {
      if (!inRec || !inBook) {
        state.recited.add(no);
        if (!state.unslashed.has(no)) {
          state.unslashed.add(no);
          state.slashed.delete(no);
        }
        changed = true; label = '标记为已背'; recType = 'recite';
      }
    } else if (op === 'unrecited') {
      if (inRec || !inBook) {
        state.recited.delete(no);
        if (!state.unslashed.has(no)) {
          state.unslashed.add(no);
          state.slashed.delete(no);
        }
        changed = true; label = '标记为未背'; recType = 'recite';
      }
    }

    if (!changed) return;
    recordManaged(recType, [no], label);
    touch();
    /* 不整页刷新：列表里的单词和顺序保持不动，只在原位置标出改成了什么 */
    markManagedRow(no, label);
    toast(label + '：' + (isGroupItem(it) ? it.title : it.w), 'good');
    /* 兜底：无论浏览器怎么处理焦点/重排，都不让页面跳回顶部 */
    if (Math.abs((window.scrollY || window.pageYOffset || 0) - keepY) > 1) {
      window.scrollTo(0, keepY);
    }
  }

  function removeMistakeKey(key) {
    var e = state.mistakeBook[key];
    if (!e) return;
    delete state.mistakeBook[key];
    recordManaged('retest_fail', [e.no], '移出单条错题');
    touch();
    var card = null;
    /* 优先按 data-mkey 精确匹配（不用 CSS.escape 以免旧浏览器不支持） */
    var cards = document.querySelectorAll('.mistake-card');
    for (var i = 0; i < cards.length; i++) {
      if (cards[i].getAttribute('data-mkey') === key) { card = cards[i]; break; }
    }
    if (card) {
      card.classList.add('is-managed');
      var badges = card.querySelector('.mistake-live-tags');
      if (badges) badges.innerHTML = itemBadgesHtml(e.no) + '<span class="manage-change">已移出本条错题（' + esc(e.kind) + '）</span>';
      var btn = card.querySelector('[data-action="remove-mistake-key"]');
      if (btn) btn.disabled = true;
    }
    toast('已移出本条错题', 'good');
  }

  /* ----------------------------- 任务引擎 ----------------------------- */

  function currentItem() {
    var t = App.task;
    if (!t) return null;
    return ITEM_MAP.get(t.ids[t.idx]) || null;
  }

  function orderedPhrases(t, item) {
    if (!item) return [];
    if (!isGroupItem(item)) return [item];
    var arr = item.phrases || [];
    var ord = (t && t.orders) ? t.orders[item.no] : null;
    if (!ord || ord.length !== arr.length) return arr.slice();
    return ord.map(function (k) { return arr[k]; });
  }

  function showAllOrdered(t, item) {
    var arr = orderedPhrases(t, item);
    return arr;
  }

  function speakCurrent() {
    var t = App.task;
    if (!t || t.mode === 'spell' || !state.settings.autoSpeak) return;
    if (t.spokenIdx === t.idx) return;
    var it = currentItem();
    if (!it) return;
    t.spokenIdx = t.idx;
    if (isGroupItem(it)) return;
    speak(it.w);
  }

  function runTask(opts) {
    return new Promise(function (resolve) {
      /* 每次任务生成全新种子，对全部待练条目做一次全局洗牌；
         后续各页严格按洗好的顺序连续切片，绝不逐页重洗或按编号回排。 */
      var seenIds = {};
      var cleanIds = (opts.ids || []).filter(function (no) {
        if (!isNum(no) || seenIds[no]) return false;
        seenIds[no] = 1;
        return true;
      });
      var taskSeed = nextSeed();
      var ids = shuffleWithSeed(cleanIds, taskSeed);
      var orders = {};
      ids.forEach(function (no) {
        var it = ITEM_MAP.get(no);
        if (isGroupItem(it)) {
          var arr = [];
          for (var k = 0; k < it.phrases.length; k++) arr.push(k);
          orders[no] = shuffle(arr);
        }
      });
      var task = {
        ids: ids,
        seed: taskSeed,
        mode: opts.mode,
        title: opts.title || '',
        subtitle: opts.subtitle || '',
        step: opts.step || null,
        autoFinish: !!opts.autoFinish,
        prevResult: opts.prevResult || null,
        orders: orders,
        pageSize: 20,
        idx: 0,
        scrollTop: 0,
        answers: new Map(),
        groupMarks: new Map(),
        spellInputs: new Map(),
        spellSkipped: new Set(),
        spellSeq: 0,
        revealed: new Set(),
        seen: new Set(),
        listOpen: false,
        lock: false,
        timer: null,
        spokenIdx: -1,
        warnedAll: false,
        resolve: resolve
      };
      App.task = task;
      App.lockHash = location.hash || '#/home';
      clearToasts();
      document.body.classList.add('task-open');
      paintTask();
      speakCurrent();
    });
  }

  function taskPageInfo(t) {
    var size = t.pageSize || 20;
    var pages = Math.max(1, Math.ceil(t.ids.length / size));
    var page = Math.min(pages - 1, Math.max(0, Math.floor(t.idx / size)));
    return { size: size, page: page, pages: pages, start: page * size, end: Math.min(t.ids.length, page * size + size) };
  }

  function taskRowHtml(t, no, i) {
    var item = ITEM_MAP.get(no) || { no: no, w: '', p: '', e: '', type: 'word' };
    var a = t.answers.get(no);
    var active = i === t.idx;
    var isRecite = t.mode === 'recite';
    var isSpell = t.mode === 'spell';
    var isGroup = isGroupItem(item);
    var showMeaning = isRecite || isSpell || !!a || t.revealed.has(no);
    var showEnglish = isRecite || !isSpell || !!a || t.revealed.has(no);
    var prevMark = 0;
    if (isRecite && t.prevResult && t.prevResult.marks) prevMark = t.prevResult.marks[no] || 0;
    var cls = 'wl-row' + (active ? ' is-active' : '') + (a === 1 ? ' is-pass' : a === 2 ? ' is-fail' : '') +
      (isGroup ? ' is-group' : '') + (prevMark === 1 ? ' prev-correct' : prevMark === 2 ? ' prev-wrong' : '');

    var marks = (isGroup && t.groupMarks) ? (t.groupMarks.get(no) || null) : null;
    var spellInputs = (isSpell && t.spellInputs) ? (t.spellInputs.get(no) || []) : [];
    var markedCount = 0;
    if (marks) {
      for (var mk = 0; mk < marks.length; mk++) if (marks[mk]) markedCount++;
    }

    var status;
    if (isRecite) {
      status = active ? '<span class="wl-status now">在读</span>' : '<span class="wl-status"></span>';
    } else if (a === 1) {
      status = '<span class="wl-status pass">' + (isSpell ? '对' : '会') + '</span>';
    } else if (a === 2) {
      status = '<span class="wl-status fail">' + (isSpell ? (t.spellSkipped && t.spellSkipped.has(no) ? '不会' : '错') : '不会') + '</span>';
    } else if (isGroup && markedCount > 0) {
      status = '<span class="wl-status now">已判 ' + markedCount + '/' + marks.length + '</span>';
    } else if (active) {
      status = '<span class="wl-status now">当前</span>';
    } else {
      status = '<span class="wl-status none">未答</span>';
    }

    var mainHtml;
    if (isGroup) {
      var phrases = orderedPhrases(t, item);
      var parts = phrases.map(function (ph, k) {
        var num = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨'][k] || ((k + 1) + '.');
        var markVal = marks ? marks[k] : 0;
        var tail = '';
        if (isSpell) {
          if (a || markVal) {
            tail = '<span class="wp-marks">' +
              (markVal === 1 ? '<span class="wp-mark ok">✓</span>' : '<span class="wp-mark bad">✗</span>') +
              '</span>';
            return '<div class="wl-phrase' + (markVal === 1 ? ' is-ok' : ' is-bad') + '"><span class="wp-no">' + num + '</span>' +
              '<span class="wp-zh">' + esc(ph.e) + '</span>' + tail + '</div>' +
              '<div class="sp-cmp-line">' + spellCompareHtml(spellInputs[k] || '', ph.w, false) + '</div>';
          }
          return '<div class="wl-phrase"><span class="wp-no">' + num + '</span>' +
            '<span class="wp-zh">' + esc(ph.e) + '</span></div>';
        }
        if (isRecite) {
          return '<div class="wl-phrase"><span class="wp-no">' + num + '</span><span class="wp-en">' + esc(ph.w) + '</span>' +
            (ph.p ? '<span class="wp-phon">' + esc(ph.p) + '</span>' : '') +
            '<span class="wp-zh">' + esc(ph.e) + '</span></div>';
        }
        if (t.mode === 'test') {
          if (markVal === 1 || markVal === 2) {
            tail = '<span class="wp-marks">' +
              (markVal === 1 ? '<span class="wp-mark ok">✓</span>' : '<span class="wp-mark bad">✗</span>') +
              '</span>';
          } else {
            tail = '<span class="wp-marks">' +
              '<button type="button" class="wp-btn ok" data-task="phrase-mark" data-idx="' + i +
                '" data-k="' + k + '" data-value="1" aria-label="对：' + esc(ph.w) + '" title="对">✓</button>' +
              '<button type="button" class="wp-btn bad" data-task="phrase-mark" data-idx="' + i +
                '" data-k="' + k + '" data-value="2" aria-label="错：' + esc(ph.w) + '" title="错">✗</button>' +
              '</span>';
          }
        }
        var revealZh = showMeaning || markVal === 1 || markVal === 2;
        return '<div class="wl-phrase' + (markVal === 1 ? ' is-ok' : markVal === 2 ? ' is-bad' : '') +
          '"><span class="wp-no">' + num + '</span><span class="wp-en">' + esc(ph.w) + '</span>' +
          (ph.p ? '<span class="wp-phon">' + esc(ph.p) + '</span>' : '') + tail +
          (revealZh ? '<span class="wp-zh">' + esc(ph.e) + '</span>' : '') + '</div>';
      }).join('');
      mainHtml = '<div class="wl-line"><span class="wl-word wl-group-title">' + esc(item.title) + '</span><span class="wl-imp">词组</span></div>' +
        '<div class="wl-phrases">' + parts + ((!showMeaning && t.mode === 'test') ? '<div class="wl-group-hint">逐个词组点 ✓ / ✗ 判断会不会；有一个 ✗ 整组算错</div>' : '') + '</div>';
    } else {
      mainHtml = '<div class="wl-line">' +
          '<span class="wl-word' + (showEnglish ? '' : ' is-masked') + '">' + (showEnglish ? esc(item.w) : '· · ·') + '</span>' +
          (showEnglish && item.p ? '<span class="wl-phon">' + esc(item.p) + '</span>' : '') +
          (item.imp ? '<span class="wl-imp">重点</span>' : '') +
        '</div>' +
        '<div class="wl-meaning' + (showMeaning ? '' : ' is-blank') + '">' +
          (showMeaning ? esc(item.e || '（无释义）') : '释义已隐藏') +
        '</div>' +
        (isSpell && a ? '<div class="sp-cmp-line">' + spellCompareHtml(spellInputs[0] || '', item.w, false) + '</div>' : '');
    }

    return '<div class="' + cls + '" data-task="select" data-idx="' + i + '" role="button" tabindex="-1" aria-current="' + (active ? 'true' : 'false') + '">' +
      '<span class="wl-no">' + pad2(i + 1) + '</span>' +
      '<div class="wl-main">' + mainHtml + '</div>' +
      status +
    '</div>';
  }

  function taskBarInner(t) {
    var item = currentItem() || { no: 0, w: '', p: '', e: '', type: 'word' };
    var a = t.answers.get(item.no);
    var isRecite = t.mode === 'recite';
    var isSpell = t.mode === 'spell';
    var isGroup = isGroupItem(item);
    var actions = '';
    var currentHtml = '';

    if (isSpell) {
      if (!a) {
        var phrases = orderedPhrases(t, item);
        var inputs = phrases.map(function (ph, k) {
          return '<input class="spell-input" data-spell="' + k + '" type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="' +
            (phrases.length > 1 ? ('英文 ' + (k + 1)) : '输入英文拼写') + '">';
        }).join('');
        actions = '<div class="spell-box"><div class="spell-inputs">' + inputs + '</div>' +
          '<button type="button" class="btn btn-primary btn-sm" data-task="spell-submit">提交 <span class="kbd">Enter</span></button>' +
          '<button type="button" class="btn btn-fail btn-sm" data-task="spell-skip">不会 <span class="kbd">N</span></button></div>';
      } else {
        var skipped = !!(t.spellSkipped && t.spellSkipped.has(item.no));
        var verdict = a === 1 ? '拼写正确' : (skipped ? '不会 · 拼写有误' : '拼写有误');
        var vals = (t.spellInputs && t.spellInputs.get(item.no)) || [];
        var bottomCmp = '';
        if (isGroup) {
          var gm2 = t.groupMarks.get(item.no) || [];
          var gOk = 0;
          for (var gk = 0; gk < gm2.length; gk++) if (gm2[gk] === 1) gOk++;
          bottomCmp = '<span class="spell-wait-note">对 ' + gOk + ' / ' + gm2.length + ' · 逐条对照见上方各行</span>';
        } else {
          bottomCmp = spellCompareHtml(vals[0] || '', item.w, true);
        }
        actions = '<div class="spell-after">' +
          '<div class="spell-after-top"><span class="spell-result ' + (a === 1 ? 'ok' : 'bad') + '">' + verdict + '</span>' +
            '<span class="spell-wait-note">' + (t.lock ? (state.settings.voice ? '语音播完后自动进入下一词…' : '未开声音 · 稍候自动进入下一词…') : '我的拼写 vs 标准拼写') + '</span></div>' +
          bottomCmp +
        '</div>';
      }
      currentHtml = '<div class="task-bar-current"><span class="bar-label">拼写</span>' +
        '<strong class="bar-cn">' + (isGroup ? '看释义拼写 ' + orderedPhrases(t, item).length + ' 个词组' : esc(item.e || '')) + '</strong>' +
        (a === 1 ? '<span class="bar-flag pass">已答 · 对</span>' : (a === 2 ? '<span class="bar-flag fail">' + ((t.spellSkipped && t.spellSkipped.has(item.no)) ? '已答 · 不会' : '已答 · 错') + '</span>' : '')) +
        '</div>';
    } else {
      if (isRecite) {
        actions = '<button type="button" class="btn btn-ghost btn-sm" data-task="speak">' +
            '<svg class="ic"><use href="#i-sound"></use></svg>朗读</button>' +
          '<button type="button" class="btn btn-primary" data-task="finish">完成背诵</button>';
      } else if (isGroup && t.mode === 'test') {
        if (!a) {
          actions += '<button type="button" class="btn btn-ghost btn-sm" data-task="reveal">' +
            (t.revealed.has(item.no) ? '隐藏释义' : '显示释义') + '</button>';
          var gm = t.groupMarks.get(item.no) || [];
          var gDone = 0;
          for (var gk = 0; gk < gm.length; gk++) if (gm[gk]) gDone++;
          actions += '<span class="group-judge-hint">逐个词组点 ✓ / ✗' +
            (gDone ? ' · 已判 ' + gDone + '/' + orderedPhrases(t, item).length : '') + '</span>';
        }
      } else {
        if (!a) {
          actions += '<button type="button" class="btn btn-ghost btn-sm" data-task="reveal">' +
            (t.revealed.has(item.no) ? '隐藏释义' : '显示释义') + '</button>';
        }
        actions +=
          '<button type="button" class="btn btn-pass btn-sm" data-task="grade" data-value="1">' +
            '<svg class="ic"><use href="#i-check"></use></svg>会 <span class="kbd">Y</span></button>' +
          '<button type="button" class="btn btn-fail btn-sm" data-task="grade" data-value="2">' +
            '<svg class="ic"><use href="#i-x"></use></svg>不会 <span class="kbd">N</span></button>';
      }
      var curPrev = (isRecite && t.prevResult && t.prevResult.marks) ? (t.prevResult.marks[item.no] || 0) : 0;
      currentHtml = '<div class="task-bar-current' + (curPrev === 1 ? ' prev-correct' : curPrev === 2 ? ' prev-wrong' : '') + '">' +
        '<span class="bar-label">当前</span>' +
        '<strong title="' + esc(item.w) + '">' + esc(item.w) + '</strong>' +
        (!isGroup && item.p ? '<span class="bar-phon">' + esc(item.p) + '</span>' : '') +
        (!isRecite ? '<button type="button" class="bar-speak" data-task="speak" aria-label="朗读" title="朗读">' +
          '<svg class="ic"><use href="#i-sound"></use></svg></button>' : '') +
        (a === 1 ? '<span class="bar-flag pass">已答 · 会</span>' : a === 2 ? '<span class="bar-flag fail">已答 · 不会</span>' : '') +
        '</div>';
    }

    return currentHtml + '<div class="task-bar-actions">' + actions + '</div>';
  }

  function pagerHtml(info, isRecite, allDone) {
    return '<span class="task-pager">' +
        '<button type="button" class="pager-btn" data-task="page-prev" aria-label="上一页"' + (info.page <= 0 ? ' disabled' : '') + '>' +
          '<svg class="ic"><use href="#i-arrow" style="transform:rotate(180deg);transform-origin:center"></use></svg></button>' +
        '<span class="pager-label">' + (info.page + 1) + ' / ' + info.pages + ' 页</span>' +
        '<button type="button" class="pager-btn" data-task="page-next" aria-label="下一页"' + (info.page >= info.pages - 1 ? ' disabled' : '') + '>' +
          '<svg class="ic"><use href="#i-arrow"></use></svg></button>' +
      '</span>' +
      '<button type="button" class="btn ' + (allDone && !isRecite ? 'btn-primary' : 'btn-ghost') + ' btn-sm" data-task="finish">完成</button>';
  }

  function taskPrevHtml(t) {
    if (!t.prevResult) return '';
    var p = t.prevResult;
    if (p.recite) {
      return '<div class="task-prev"><span class="prev-label">上一部分</span><span class="prev-recite">' + esc(p.label) + ' 完成</span></div>';
    }
    return '<div class="task-prev"><span class="prev-label">上一部分</span>' +
      '<span class="prev-ok">对 ' + p.correct + '</span>' +
      '<span class="prev-bad">错 ' + p.wrong + '</span>' +
      (p.retests > 0 ? '<span class="prev-extra">重测 ' + p.retests + ' 轮</span>' : '') +
      (t.mode === 'recite' && p.marks ? '<span class="prev-marks-hint">词上绿色阴影 = 上一部分答对 · 红色阴影 = 答错</span>' : '') +
      '</div>';
  }

  function taskShellHtml(t) {
    var isRecite = t.mode === 'recite';
    var isSpell = t.mode === 'spell';
    var rail = '';
    if (t.step && t.step.total <= 12) {
      rail = '<div class="task-stepbar" aria-hidden="true">';
      for (var k = 1; k <= t.step.total; k++) {
        rail += '<i class="' + (k < t.step.i ? 'done' : k === t.step.i ? 'now' : '') + '"></i>';
      }
      rail += '</div>';
    }
    var foot;
    if (isSpell) {
      foot = '<span><span class="kbd">Enter</span> 提交拼写</span><span><span class="kbd">N</span> 不会</span><span><span class="kbd">↑</span> <span class="kbd">↓</span> 选词</span><span><span class="kbd">←</span> <span class="kbd">→</span> 翻页</span><span><span class="kbd">Esc</span> 退出</span>';
    } else if (isRecite) {
      foot = '<span><span class="kbd">↑</span> <span class="kbd">↓</span> 选词</span><span><span class="kbd">←</span> <span class="kbd">→</span> 翻页</span><span><span class="kbd">Enter</span> 完成</span><span><span class="kbd">Esc</span> 退出</span>';
    } else {
      foot = '<span><span class="kbd">↑</span> <span class="kbd">↓</span> 选词</span><span><span class="kbd">Y</span> 会</span><span><span class="kbd">N</span> 不会</span><span><span class="kbd">空格</span> 释义</span><span><span class="kbd">←</span> <span class="kbd">→</span> 翻页</span><span><span class="kbd">Esc</span> 退出</span>';
    }

    return '<div class="task-layer" role="dialog" aria-modal="true" aria-label="' + esc(t.title) + '">' +
        taskPrevHtml(t) +
        '<div class="task-top">' +
          '<button type="button" class="icon-btn" data-task="exit" aria-label="退出本轮">' +
            '<svg class="ic"><use href="#i-x"></use></svg></button>' +
          '<div class="task-title">' + esc(t.title) + '<span class="sub">' + esc(t.subtitle) + '</span></div>' +
          rail +
          '<button type="button" class="icon-btn" data-task="list" aria-label="打开词表">' +
            '<svg class="ic"><use href="#i-list"></use></svg></button>' +
        '</div>' +
        '<div class="task-progress"><i style="width:0%"></i></div>' +
        '<div class="task-meta"><span class="task-meta-left"></span><span class="task-meta-right"></span></div>' +
        '<div class="task-scroll"><div class="word-list"></div></div>' +
        '<div class="task-bar"></div>' +
        '<div class="task-foot">' + foot + '</div>' +
      '</div>' +
      '<div class="task-sheet-slot"></div>';
  }

  function paintTask() {
    var t = App.task;
    if (!t) return;

    var total = t.ids.length;
    var isRecite = t.mode === 'recite';
    var isSpell = t.mode === 'spell';
    var info = taskPageInfo(t);
    var allDone = t.answers.size === total;
    var layer = document.getElementById('task-layer');

    if (!layer || !layer.querySelector('.task-layer')) {
      if (layer) layer.remove();
      layer = document.createElement('div');
      layer.id = 'task-layer';
      layer.innerHTML = taskShellHtml(t);
      document.body.appendChild(layer);
    }

    var scrollEl = layer.querySelector('.task-scroll');
    var keepScroll = scrollEl ? scrollEl.scrollTop : 0;

    var rows = '';
    for (var i = info.start; i < info.end; i++) {
      var no = t.ids[i];
      if (isRecite) t.seen.add(no);
      rows += taskRowHtml(t, no, i);
    }

    var list = layer.querySelector('.word-list');
    if (list) list.innerHTML = rows;

    var progress = total
      ? (isRecite ? t.seen.size / total * 100 : t.answers.size / total * 100)
      : 0;
    var bar = layer.querySelector('.task-progress i');
    if (bar) bar.style.width = progress.toFixed(1) + '%';

    var metaLeft = layer.querySelector('.task-meta-left');
    if (metaLeft) {
      metaLeft.textContent = (isRecite ? '已看 ' : '已答 ') +
        (isRecite ? t.seen.size : t.answers.size) + ' / ' + total + ' 词' +
        (t.step ? ' · 第 ' + t.step.i + '/' + t.step.total + ' 部分' : '');
    }
    var metaRight = layer.querySelector('.task-meta-right');
    if (metaRight) metaRight.innerHTML = pagerHtml(info, isRecite, allDone);

    var barEl = layer.querySelector('.task-bar');
    if (barEl) barEl.innerHTML = taskBarInner(t);

    var sheetSlot = layer.querySelector('.task-sheet-slot');
    if (sheetSlot) sheetSlot.innerHTML = t.listOpen ? sheetHtml(t) : '';

    if (scrollEl) {
      scrollEl.scrollTop = keepScroll;
      var activeRow = layer.querySelector('.wl-row.is-active');
      if (activeRow) {
        var sr = scrollEl.getBoundingClientRect();
        var ar = activeRow.getBoundingClientRect();
        if (ar.top < sr.top + 6) scrollEl.scrollTop -= (sr.top + 6 - ar.top);
        else if (ar.bottom > sr.bottom - 6) scrollEl.scrollTop += (ar.bottom - sr.bottom + 6);
      }
      t.scrollTop = scrollEl.scrollTop;
    }

    if (isSpell) {
      var cur = currentItem();
      if (cur && !t.answers.has(cur.no)) {
        var inp = layer.querySelector('.spell-input');
        if (inp) setTimeout(function () { try { inp.focus(); } catch (e) { /* noop */ } }, 0);
      }
    }

    speakCurrent();
  }

  function sheetHtml(t) {
    var isSpell = t.mode === 'spell';
    var cells = t.ids.map(function (no, i) {
      var a = t.answers.get(no);
      var cls = a === 1 ? 'pass' : a === 2 ? 'fail' : (i === t.idx ? 'now' : '');
      var it = ITEM_MAP.get(no);
      return '<button type="button" class="sheet-cell ' + cls + '" data-task="jump" data-idx="' + i + '" aria-label="第 ' +
        (i + 1) + ' 个词' + (it ? '：' + esc(it.w) : '') + '">' + (i + 1) + '</button>';
    }).join('');

    return '<div class="sheet-backdrop">' +
      '<div class="sheet" role="dialog" aria-modal="true" aria-label="词表">' +
        '<div class="sheet-head">' +
          '<strong>本轮词表</strong><span>共 ' + t.ids.length + ' 词 · 已答 ' + t.answers.size + '</span>' +
          '<button type="button" class="icon-btn" data-task="close-list" aria-label="关闭词表">' +
            '<svg class="ic"><use href="#i-x"></use></svg></button>' +
        '</div>' +
        '<div class="sheet-body">' +
          '<div class="sheet-grid">' + cells + '</div>' +
          '<div class="sheet-legend">' +
            '<span><i style="background:rgba(90,196,140,.6)"></i>' + (isSpell ? '对' : '会') + '</span>' +
            '<span><i style="background:rgba(226,112,126,.6)"></i>' + (isSpell ? '错' : '不会') + '</span>' +
            '<span><i style="background:#f0b45c"></i>当前</span>' +
            '<span><i style="background:rgba(255,255,255,.14)"></i>未作答</span>' +
          '</div>' +
        '</div>' +
      '</div>' +
    '</div>';
  }

  function selectTask(idx) {
    var t = App.task;
    if (!t) return;
    var i = parseInt(idx, 10);
    if (isNaN(i) || i < 0 || i >= t.ids.length) return;
    t.idx = i;
    paintTask();
  }

  function changeTaskPage(delta) {
    var t = App.task;
    if (!t) return;
    var info = taskPageInfo(t);
    var page = Math.min(info.pages - 1, Math.max(0, info.page + delta));
    if (page === info.page) return;
    var start = page * info.size;
    var end = Math.min(t.ids.length, start + info.size);
    var target = start;
    for (var i = start; i < end; i++) {
      if (!t.answers.has(t.ids[i])) { target = i; break; }
    }
    t.idx = target;
    t.scrollTop = 0;
    paintTask();
  }

  function moveTask(delta) {
    var t = App.task;
    if (!t) return;
    var info = taskPageInfo(t);
    var next = t.idx + delta;
    if (next < info.start || next >= info.end) return;
    t.idx = next;
    paintTask();
  }

  function jumpTask(idx) {
    var t = App.task;
    if (!t) return;
    var i = parseInt(idx, 10);
    if (isNaN(i) || i < 0 || i >= t.ids.length) return;
    var oldPage = Math.floor(t.idx / (t.pageSize || 20));
    var newPage = Math.floor(i / (t.pageSize || 20));
    t.idx = i;
    t.listOpen = false;
    if (oldPage !== newPage) t.scrollTop = 0;
    paintTask();
  }

  function revealTask() {
    var t = App.task;
    if (!t || t.mode === 'spell') return;
    var no = t.ids[t.idx];
    if (t.answers.has(no)) return;
    if (t.revealed.has(no)) t.revealed.delete(no);
    else t.revealed.add(no);
    paintTask();
  }

  function nextUnansweredInPage(t, from) {
    var info = taskPageInfo(t);
    for (var i = from + 1; i < info.end; i++) {
      if (!t.answers.has(t.ids[i])) return i;
    }
    for (var j = info.start; j < from; j++) {
      if (!t.answers.has(t.ids[j])) return j;
    }
    return -1;
  }

  function applyGrade(no, value) {
    var t = App.task;
    if (!t) return;
    t.answers.set(no, value);
    t.revealed.add(no);
    t.lock = true;
    paintTask();

    /* 在用户手势内预读下一个词：老旧浏览器 / iOS 对自动朗读限制更严 */
    var nextIdx = nextUnansweredInPage(t, t.idx);
    if (nextIdx !== -1 && state.settings.autoSpeak && t.mode !== 'spell') {
      var nw = ITEM_MAP.get(t.ids[nextIdx]);
      if (nw && !isGroupItem(nw)) {
        t.spokenIdx = nextIdx;
        speak(nw.w);
      }
    }

    clearTimeout(t.timer);
    t.timer = setTimeout(function () {
      t.lock = false;
      var next = nextUnansweredInPage(t, t.idx);
      if (next !== -1) t.idx = next;
      paintTask();

      if (t.autoFinish && t.answers.size === t.ids.length) {
        endTask(false);
        return;
      }
      if (t.answers.size === t.ids.length && !t.warnedAll) {
        t.warnedAll = true;
        toast('全部作答完毕，点「完成」结束', 'good');
      } else if (next === -1) {
        toast('本页已答完，点「下一页」继续', 'good');
      }
    }, 190);
  }

  /* 词组逐条判定：每个词组单独记 ✓ / ✗，全部判完才落整组结论；有一个 ✗ 整组算错 */
  function groupMarksOf(t, no, len) {
    var old = t.groupMarks.get(no);
    var arr = new Array(len);
    for (var i = 0; i < len; i++) arr[i] = (old && old[i]) ? old[i] : 0;
    t.groupMarks.set(no, arr);
    return arr;
  }

  function completeGroupIfDone(t, no, idx) {
    var item = ITEM_MAP.get(no);
    if (!isGroupItem(item)) return false;
    var len = orderedPhrases(t, item).length;
    var arr = t.groupMarks.get(no);
    if (!arr || arr.length !== len) return false;
    var all = true, anyWrong = false;
    for (var i = 0; i < arr.length; i++) {
      if (!arr[i]) all = false;
      if (arr[i] === 2) anyWrong = true;
    }
    if (!all) return false;
    t.idx = idx;
    applyGrade(no, anyWrong ? 2 : 1);
    return true;
  }

  function markGroupPhrase(idx, k, value) {
    var t = App.task;
    if (!t || t.mode !== 'test' || t.lock) return;
    var i = parseInt(idx, 10), kk = parseInt(k, 10);
    if (isNaN(i) || i < 0 || i >= t.ids.length) return;
    var no = t.ids[i];
    var item = ITEM_MAP.get(no);
    if (!isGroupItem(item) || t.answers.has(no)) return;
    var len = orderedPhrases(t, item).length;
    if (isNaN(kk) || kk < 0 || kk >= len) return;
    var arr = groupMarksOf(t, no, len);
    arr[kk] = (value === 2) ? 2 : 1;
    t.idx = i;
    playJudgeSfx(value !== 2);
    if (completeGroupIfDone(t, no, i)) return;
    paintTask();
  }

  function gradeTask(value) {
    var t = App.task;
    if (!t || t.mode === 'recite' || t.lock) return;
    if (t.mode === 'spell') {
      if (value === 2) skipSpell(); else submitSpell();
      return;
    }
    var no = t.ids[t.idx];
    var item = ITEM_MAP.get(no);
    if (t.mode === 'test' && isGroupItem(item) && !t.answers.has(no)) {
      /* 键盘 Y / N：按顺序给当前组的下一个未判词组打 ✓ / ✗ */
      var len = orderedPhrases(t, item).length;
      var arr = groupMarksOf(t, no, len);
      var target = -1;
      for (var k = 0; k < len; k++) {
        if (!arr[k]) { target = k; break; }
      }
      if (target === -1) return;
      arr[target] = (value === 2) ? 2 : 1;
      playJudgeSfx(value !== 2);
      if (completeGroupIfDone(t, no, t.idx)) return;
      paintTask();
      return;
    }
    playJudgeSfx(value !== 2);
    applyGrade(no, value);
  }

  var spellCache = {};

  function spellNormalize(s) {
    return String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9]/g, '');
  }

  function spellAnswers(word) {
    var key = String(word || '');
    if (spellCache[key]) return spellCache[key];
    var set = {};
    function add(x) {
      var n = spellNormalize(x);
      if (n) set[n] = 1;
    }
    var raw = key;
    add(raw);
    add(raw.replace(/\([^)]*\)/g, ''));
    var base = raw.split('(')[0];
    add(base);
    base.split('/').forEach(add);
    var re = /\(([^)]*)\)/g;
    var m;
    while ((m = re.exec(raw))) {
      var inner = m[1].replace(/^pl\.?\s*/i, '');
      inner.split(/[\/,]/).forEach(function (part) {
        add(part);
        add(part.replace(/\s+/g, ''));
      });
    }
    spellCache[key] = set;
    return set;
  }

  function spellMatches(input, word) {
    var n = spellNormalize(input);
    if (!n) return false;
    return !!spellAnswers(word)[n];
  }

  function levenshteinMatrix(a, b) {
    var m = a.length, n = b.length, d = [], i, j;
    for (i = 0; i <= m; i++) { d[i] = [i]; }
    for (j = 0; j <= n; j++) { d[0][j] = j; }
    for (i = 1; i <= m; i++) {
      for (j = 1; j <= n; j++) {
        var cost = a[i - 1].toLowerCase() === b[j - 1].toLowerCase() ? 0 : 1;
        d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      }
    }
    return d;
  }

  /* 选择最适合对照的标准拼写（括号/斜杠等可接受的变体优先匹配用户输入） */
  function bestSpellTarget(input, stdWord) {
    var raw = String(stdWord || '');
    var cands = [raw];
    var noParen = raw.replace(/\([^)]*\)/g, '').replace(/\s+/g, ' ').trim();
    var base = raw.split('(')[0].trim();
    var slashBase = base.split('/')[0].trim();
    [noParen, base, slashBase].forEach(function (c) {
      if (c && cands.indexOf(c) < 0) cands.push(c);
    });
    var un = spellNormalize(input);
    var best = raw, bestD = Infinity;
    for (var k = 0; k < cands.length; k++) {
      var cn = spellNormalize(cands[k]);
      var d = un === cn ? 0 : levenshteinMatrix(un, cn).pop().pop();
      if (d < bestD) { bestD = d; best = cands[k]; }
    }
    return best;
  }

  /* 对齐后逐字符标绿（正确）/ 标红（错字、多字、漏字） */
  function spellDiffChars(userText, stdText) {
    var u = String(userText == null ? '' : userText);
    var s = String(stdText == null ? '' : stdText);
    if (!u.trim()) {
      return { u: [], s: s.split('').map(function (ch) { return { ch: ch, ok: false }; }) };
    }
    var d = levenshteinMatrix(u, s);
    var i = u.length, j = s.length;
    var uOut = [], sOut = [];
    while (i > 0 || j > 0) {
      if (i > 0 && j > 0 && u[i - 1].toLowerCase() === s[j - 1].toLowerCase()) {
        uOut.push({ ch: u[i - 1], ok: true });
        sOut.push({ ch: s[j - 1], ok: true });
        i--; j--;
      } else if (i > 0 && j > 0 && d[i][j] === d[i - 1][j - 1] + 1) {
        uOut.push({ ch: u[i - 1], ok: false });
        sOut.push({ ch: s[j - 1], ok: false });
        i--; j--;
      } else if (j > 0 && (i === 0 || d[i][j] === d[i][j - 1] + 1)) {
        uOut.push({ ch: '·', ok: false, miss: true });
        sOut.push({ ch: s[j - 1], ok: false });
        j--;
      } else {
        uOut.push({ ch: u[i - 1], ok: false });
        i--;
      }
    }
    uOut.reverse(); sOut.reverse();
    return { u: uOut, s: sOut };
  }

  function spellCharsHtml(list) {
    var h = '';
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if (!c.ch) continue;
      h += '<span class="sc-char ' + (c.ok ? 'sc-ok' : 'sc-bad') + (c.miss ? ' sc-miss' : '') + '">' + esc(c.ch) + '</span>';
    }
    return h;
  }

  function spellCompareHtml(userText, stdText, compact) {
    var target = bestSpellTarget(userText, stdText);
    var diff = spellDiffChars(userText, target);
    var uHtml = spellCharsHtml(diff.u) || '<span class="sc-empty">（未输入）</span>';
    var sHtml = spellCharsHtml(diff.s);
    return '<div class="spell-compare' + (compact ? ' compact' : '') + '">' +
      '<div class="sc-line"><span class="sc-label">你的拼写</span><span class="sc-chars">' + uHtml + '</span></div>' +
      '<div class="sc-line"><span class="sc-label">标准拼写</span><span class="sc-chars">' + sHtml + '</span></div>' +
      '</div>';
  }

  function submitSpell() {
    var t = App.task;
    if (!t || t.mode !== 'spell' || t.lock) return;
    var item = currentItem();
    if (!item) return;
    var inputs = $$('#task-layer .spell-input');
    if (!inputs.length) return;
    var values = [];
    var any = false;
    for (var k = 0; k < inputs.length; k++) {
      var v = inputs[k] ? inputs[k].value : '';
      values.push(v);
      if (String(v).trim()) any = true;
    }
    if (!any) {
      toast('先输入拼写再提交（或点「不会」）', 'bad');
      if (inputs[0]) inputs[0].focus();
      return;
    }
    finishSpellJudge(t, item, values, false);
  }

  function skipSpell() {
    var t = App.task;
    if (!t || t.mode !== 'spell' || t.lock) return;
    var item = currentItem();
    if (!item) return;
    var inputs = $$('#task-layer .spell-input');
    var values = [];
    for (var k = 0; k < inputs.length; k++) values.push(inputs[k] ? inputs[k].value : '');
    finishSpellJudge(t, item, values, true);
  }

  /* 提交/不会后：立即显示对照与最下方对错 → 播对错音效 → 播单词语音 → 等语音播完再跳下一词 */
  function finishSpellJudge(t, item, values, skipped) {
    var isGroup = isGroupItem(item);
    var phrases = isGroup ? orderedPhrases(t, item) : [item];
    var marks = [], ok = !skipped;
    for (var k = 0; k < phrases.length; k++) {
      var hit = !skipped && spellMatches(values[k] || '', phrases[k].w);
      if (!hit) ok = false;
      marks.push(hit ? 1 : 2);
    }
    if (isGroup) t.groupMarks.set(item.no, marks);
    t.spellInputs.set(item.no, values.slice());
    if (skipped) t.spellSkipped.add(item.no); else t.spellSkipped.delete(item.no);
    var seq = ++t.spellSeq;
    t.answers.set(item.no, ok ? 1 : 2);
    t.revealed.add(item.no);
    t.lock = true;
    paintTask();

    var audioChain = playJudgeSfx(ok).then(function () {
      if (App.task !== t || t.spellSeq !== seq || !state.settings.voice) return { ok: false, engine: 'muted' };
      var speakText = isGroup ? phrases.map(function (p) { return p.w; }).join(', ') : item.w;
      return speakWordAndWait(speakText);
    });
    var safeAudio = Promise.race([
      audioChain.catch(function () { return { ok: false }; }),
      new Promise(function (resolve) { setTimeout(function () { resolve({ ok: false, engine: 'timeout' }); }, 16000); })
    ]);
    /* 至少留出 1.2 秒看对照（无声/音频失败时也不至于一闪而过）；有语音时主要等语音自然播完 */
    var minDwell = new Promise(function (resolve) { setTimeout(resolve, 1200); });
    Promise.all([safeAudio, minDwell]).then(function () {
      if (App.task !== t || t.spellSeq !== seq) return;
      advanceAfterSpell(t);
    });
  }

  function advanceAfterSpell(t) {
    t.lock = false;
    var next = nextUnansweredInPage(t, t.idx);
    if (next !== -1) t.idx = next;
    paintTask();
    if (t.autoFinish && t.answers.size === t.ids.length) { endTask(false); return; }
    if (t.answers.size === t.ids.length && !t.warnedAll) {
      t.warnedAll = true;
      toast('全部作答完毕，点「完成」结束', 'good');
    } else if (next === -1) {
      toast('本页已答完，点「下一页」继续', 'good');
    }
  }

  function tryFinishTask() {
    var t = App.task;
    if (!t) return;
    if (t.mode === 'recite') { endTask(false); return; }
    if (t.answers.size < t.ids.length) {
      var oldPage = Math.floor(t.idx / (t.pageSize || 20));
      for (var i = 0; i < t.ids.length; i++) {
        if (!t.answers.has(t.ids[i])) {
          t.idx = i;
          if (Math.floor(i / (t.pageSize || 20)) !== oldPage) t.scrollTop = 0;
          break;
        }
      }
      paintTask();
      toast('还有 ' + (t.ids.length - t.answers.size) + ' 个词未作答', 'bad');
      return;
    }
    endTask(false);
  }

  function endTask(cancelled) {
    var t = App.task;
    if (!t) return;
    clearTimeout(t.timer);

    var passed = new Set();
    var failed = new Set();
    t.ids.forEach(function (no) {
      var a = t.answers.get(no);
      if (a === 1) passed.add(no);
      else if (a === 2) failed.add(no);
    });

    var result = {
      cancelled: !!cancelled,
      passed: passed,
      failed: failed,
      answered: passed.size + failed.size,
      total: t.ids.length
    };

    App.task = null;
    App.lockHash = null;
    document.body.classList.remove('task-open');
    var layer = document.getElementById('task-layer');
    if (layer) layer.remove();
    t.resolve(result);
    stopSpeech();
  }

  async function requestExitTask() {
    var t = App.task;
    if (!t) return;
    if (t.answers.size === 0) { endTask(true); return; }
    var ok = await confirmDialog({
      title: '退出本轮？',
      body: '已经作答 ' + t.answers.size + ' / ' + t.ids.length + ' 个。退出后本轮不再继续，已作答的结果会保留并结算。',
      confirmText: '退出并保留',
      danger: true
    });
    if (ok) endTask(true);
  }

  function handleTaskAction(act, el) {
    var t = App.task;
    if (!t) return;
    if (act === 'exit') { requestExitTask(); return; }
    if (act === 'list') { t.listOpen = true; paintTask(); return; }
    if (act === 'close-list') { t.listOpen = false; paintTask(); return; }
    if (act === 'jump') { jumpTask(el.getAttribute('data-idx')); return; }
    if (act === 'speak') {
      var item = currentItem();
      if (item) {
        var text = isGroupItem(item) ? orderedPhrases(t, item).map(function (p) { return p.w; }).join(', ') : item.w;
        speak(text).then(function (r) {
          if (r.engine === 'muted') toast('语音已关闭，可在设置里开启', 'bad');
          else if (!r.ok) toast('朗读失败：系统语音和在线发音都不可用', 'bad');
        });
      }
      return;
    }
    if (act === 'select') { selectTask(el.getAttribute('data-idx')); return; }
    if (act === 'reveal') { revealTask(); return; }
    if (act === 'page-prev') { changeTaskPage(-1); return; }
    if (act === 'page-next') { changeTaskPage(1); return; }
    if (act === 'prev') { moveTask(-1); return; }
    if (act === 'next') { moveTask(1); return; }
    if (act === 'grade') { gradeTask(parseInt(el.getAttribute('data-value'), 10)); return; }
    if (act === 'phrase-mark') {
      markGroupPhrase(el.getAttribute('data-idx'), el.getAttribute('data-k'), parseInt(el.getAttribute('data-value'), 10));
      return;
    }
    if (act === 'spell-submit') { submitSpell(); return; }
    if (act === 'spell-skip') { skipSpell(); return; }
    if (act === 'finish') { tryFinishTask(); return; }
  }

  /* ----------------------------- 备份 / 导入（v2 + v1 兼容） ----------------------------- */

  function backupJSON() {
    return JSON.stringify({
      app: '3500words',
      version: 2,
      format: 'vocab3500-v2',
      exportedAt: new Date().toISOString(),
      activeBook: activeBookId(),
      books: (function () {
        var o = {};
        BOOK_IDS.forEach(function (id) {
          o[id] = { name: BOOKS[id].name, total: BOOKS[id].items.length };
        });
        return o;
      })(),
      slashed: Array.from(state.slashed).sort(function (a, b) { return a - b; }),
      unslashed: Array.from(state.unslashed).sort(function (a, b) { return a - b; }),
      recited: Array.from(state.recited).sort(function (a, b) { return a - b; }),
      wrongBook: Array.from(state.wrongBook).sort(function (a, b) { return a - b; }),
      mistakeBook: state.mistakeBook,
      records: state.records,
      settings: state.settings
    }, null, 2);
  }

  function parseBackupText(text) {
    var raw = String(text == null ? '' : text).replace(/^\uFEFF/, '').trim();
    if (!raw) return null;
    var d;
    try { d = JSON.parse(raw); } catch (e) { return null; }
    if (!d || typeof d !== 'object' || !Array.isArray(d.slashed) || !Array.isArray(d.unslashed)) return null;
    return d;
  }

  function backupFormatLabel(d) {
    return (d && (d.version === 2 || d.format === 'vocab3500-v2')) ? '新格式 v2' : '旧格式 v1 · 自动迁移';
  }

  function backupSummary(d) {
    return '已斩 ' + ((d.slashed || []).length) + ' · 生词本 ' + ((d.unslashed || []).length) +
      ' · 本轮已背 ' + ((d.recited || []).length) + ' · 记录 ' + ((d.records || []).length) + ' 条';
  }

  function normalizeBackup(d) {
    var settings = normalizeSettings(d.settings || {});
    if (BOOKS[d.activeBook] && !(d.settings && d.settings.book)) settings.book = d.activeBook;
    return {
      slashed: new Set((d.slashed || []).filter(isNum)),
      unslashed: new Set((d.unslashed || []).filter(isNum)),
      recited: new Set((d.recited || []).filter(isNum)),
      wrongBook: normalizeWrongSet(d.wrongBook),
      mistakeBook: normalizeMistakeBook(d.mistakeBook),
      records: normalizeRecords(d.records || []),
      settings: settings
    };
  }

  function applyBackupData(d) {
    var p = normalizeBackup(d);
    state.slashed = p.slashed;
    state.unslashed = p.unslashed;
    state.recited = p.recited;
    state.wrongBook = p.wrongBook;
    state.mistakeBook = p.mistakeBook;
    state.records = p.records;
    state.settings = p.settings;
    App.pendingSearch = '';
    touch();
  }

  function finishImport() {
    if (location.hash === '#/home' || location.hash === '' || location.hash === '#/') render();
    else location.hash = '#/home';
  }

  function copyProgress() {
    copyText(backupJSON());
  }

  function readFileText(file) {
    if (file && typeof file.text === 'function') return file.text();
    return new Promise(function (resolve, reject) {
      try {
        var reader = new FileReader();
        reader.onload = function () { resolve(String(reader.result || '')); };
        reader.onerror = function () { reject(reader.error || new Error('read error')); };
        reader.readAsText(file, 'utf-8');
      } catch (e) {
        reject(e);
      }
    });
  }

  async function importBackup(file) {
    var text;
    try {
      text = await readFileText(file);
    } catch (e) {
      toast('读取文件失败', 'bad');
      return;
    }
    var d = parseBackupText(text);
    if (!d) {
      toast('不是有效的存档：需要包含 slashed / unslashed 数组', 'bad');
      return;
    }

    var ok = await confirmDialog({
      title: '导入这份备份？',
      body: '将覆盖当前进度：' + esc(backupSummary(d)) + '。<br>格式：' + esc(backupFormatLabel(d)) + '。',
      confirmText: '覆盖导入',
      danger: true
    });
    if (!ok) return;

    applyBackupData(d);
    toast('备份已导入（' + backupFormatLabel(d) + '）', 'good');
    finishImport();
  }

  function openPasteImport() {
    var root = $('#modal-root');
    root.innerHTML =
      '<div class="modal-backdrop">' +
        '<div class="modal modal-wide" role="dialog" aria-modal="true" aria-labelledby="paste-title">' +
          '<h2 id="paste-title">粘贴导入存档</h2>' +
          '<p>把之前「复制存档」得到的 JSON 粘贴到下面。支持新格式 v2 和旧格式 v1；导入会覆盖当前全部进度。</p>' +
          '<textarea class="import-area" id="import-text" rows="8" spellcheck="false" autocomplete="off" placeholder="在这里粘贴存档 JSON…"></textarea>' +
          '<p class="modal-hint" id="import-hint">可以直接 Ctrl+V 粘贴，或点「读取剪贴板」。</p>' +
          '<div class="modal-actions">' +
            '<button type="button" class="btn btn-ghost btn-sm" id="import-read">读取剪贴板</button>' +
            '<button type="button" class="btn btn-ghost btn-sm" id="import-cancel">取消</button>' +
            '<button type="button" class="btn btn-primary btn-sm" id="import-ok">导入</button>' +
          '</div>' +
        '</div>' +
      '</div>';

    var ta = $('#import-text');
    var hint = $('#import-hint');
    var okBtn = $('#import-ok');
    var pending = null;

    function setHint(text, cls) {
      hint.textContent = text;
      hint.className = 'modal-hint' + (cls ? ' ' + cls : '');
    }

    function resetPending() {
      pending = null;
      okBtn.textContent = '导入';
      okBtn.className = 'btn btn-primary btn-sm';
      setHint('可以直接 Ctrl+V 粘贴，或点「读取剪贴板」。', '');
    }

    function close() {
      document.removeEventListener('keydown', onKey);
      root.innerHTML = '';
    }

    function onKey(e) {
      if (e.key === 'Escape') {
        e.preventDefault();
        close();
      }
    }

    function readClipboard() {
      if (!navigator.clipboard || !navigator.clipboard.readText) {
        setHint('当前浏览器不支持直接读取剪贴板，请点输入框后按 Ctrl+V 粘贴。', 'is-bad');
        ta.focus();
        return;
      }
      navigator.clipboard.readText().then(function (t) {
        if (!t || !t.trim()) {
          setHint('剪贴板里没有文本，请先复制存档。', 'is-bad');
          return;
        }
        ta.value = t;
        resetPending();
        setHint('已读取剪贴板内容，点「导入」继续。', 'is-good');
        ta.focus();
      }).catch(function () {
        setHint('读取剪贴板被拒绝，请点输入框后按 Ctrl+V 粘贴。', 'is-bad');
        ta.focus();
      });
    }

    ta.addEventListener('input', resetPending);
    $('#import-read').addEventListener('click', readClipboard);
    $('#import-cancel').addEventListener('click', close);
    okBtn.addEventListener('click', function () {
      if (pending) {
        var d = pending;
        close();
        applyBackupData(d);
        toast('存档已导入（' + backupFormatLabel(d) + '）', 'good');
        finishImport();
        return;
      }
      var d = parseBackupText(ta.value);
      if (!d) {
        pending = null;
        okBtn.textContent = '导入';
        okBtn.className = 'btn btn-primary btn-sm';
        setHint('不是有效的存档 JSON：需要包含 slashed 和 unslashed 两个数组。', 'is-bad');
        return;
      }
      pending = d;
      okBtn.textContent = '确认覆盖';
      okBtn.className = 'btn btn-danger btn-sm';
      setHint('将覆盖当前进度：' + backupSummary(d) + '（' + backupFormatLabel(d) + '）。再点一次「确认覆盖」。', 'is-bad');
    });

    root.querySelector('.modal-backdrop').addEventListener('click', function (e) {
      if (e.target === e.currentTarget) close();
    });
    document.addEventListener('keydown', onKey);

    setTimeout(function () {
      ta.focus();
      if (navigator.clipboard && navigator.clipboard.readText) {
        navigator.clipboard.readText().then(function (t) {
          if (t && t.trim() && !ta.value) {
            ta.value = t;
            resetPending();
            setHint('已自动读取剪贴板内容，点「导入」继续。', 'is-good');
          }
        }).catch(function () { /* 留给手动粘贴 */ });
      }
    }, 60);
  }

  async function resetSeed() {
    var ok = await confirmDialog({
      title: '恢复初始进度？',
      body: '会用原 C++ 版存档覆盖当前进度：已斩 ' + (SEED.slashed || []).length + ' 词、生词本 ' + (SEED.unslashed || []).length +
        ' 词，并恢复默认流程和设置。',
      confirmText: '恢复',
      danger: true
    });
    if (!ok) return;
    seedState();
    touch();
    toast('已恢复初始进度', 'good');
    location.hash = '#/home';
    render();
  }

  async function clearAll() {
    var ok = await confirmDialog({
      title: '清空所有进度？',
      body: '将删除全部已斩、生词本、背诵进度、学习记录和所有词书的进度，且无法撤销。建议先导出备份。',
      confirmText: '确认清空',
      danger: true
    });
    if (!ok) return;
    state.slashed.clear();
    state.unslashed.clear();
    state.recited.clear();
    state.wrongBook.clear();
    state.mistakeBook = {};
    state.records = [];
    state.settings = defaultSettings();
    touch();
    toast('所有进度已清空', 'good');
    location.hash = '#/home';
    render();
  }

  /* ----------------------------- 事件绑定 ----------------------------- */

  function retestType(type) {
    var recs = state.records.filter(function (r) { return r.type === type && r.book === activeBookId(); });
    if (!recs.length) { toast('这一类还没有记录', 'bad'); return; }
    flowRetestRecords(recs, '重测 · ' + typeName(type), '#/records/' + type);
  }

  function retestDate(type, date) {
    var recs = state.records.filter(function (r) { return r.type === type && r.date === date && r.book === activeBookId(); });
    if (!recs.length) { toast('这一天没有可重测的记录', 'bad'); return; }
    flowRetestRecords(recs, '重测 · ' + typeName(type) + ' · ' + fmtDateCN(date), '#/records/' + type + '/' + date);
  }

  function retestRecord(id) {
    var r = recordById(id);
    if (!r) { toast('记录不存在', 'bad'); return; }
    flowRetestRecords([r], '重测记录 ' + r.id, '#/records/' + r.type + '/' + r.date + '/' + encodeURIComponent(r.id));
  }

  function bindEvents() {
    document.addEventListener('click', function (e) {
      var linkEl = e.target.closest ? e.target.closest('a[href^="#/"]') : null;
      if (linkEl) {
        var href = linkEl.getAttribute('href');
        if (href === (location.hash || '#/home')) {
          e.preventDefault();
          closeSidebar();
          render();
          return;
        }
      }

      var taskEl = e.target.closest ? e.target.closest('[data-task]') : null;
      if (taskEl && App.task) {
        handleTaskAction(taskEl.getAttribute('data-task'), taskEl);
        return;
      }

      var actionEl = e.target.closest ? e.target.closest('[data-action]') : null;
      if (!actionEl) return;
      var act = actionEl.getAttribute('data-action');

      switch (act) {
        case 'flow-learn': flowLearn(); break;
        case 'flow-review': flowReview(); break;
        case 'flow-exam': flowFinalExam(); break;
        case 'flow-slash': flowSlash(); break;
        case 'flow-recite': flowRecite(); break;
        case 'flow-reslash': flowReslash(); break;
        case 'reset-recite': flowResetRecite(); break;
        case 'phrase-test': flowPhraseTest(parseInt(actionEl.getAttribute('data-no'), 10), actionEl.getAttribute('data-mode')); break;
        case 'manage': manageWord(parseInt(actionEl.getAttribute('data-no'), 10), actionEl.getAttribute('data-op')); break;
        case 'switch-book': switchBook(actionEl.getAttribute('data-book')); break;
        case 'retest-type': retestType(actionEl.getAttribute('data-type')); break;
        case 'retest-date': retestDate(actionEl.getAttribute('data-type'), actionEl.getAttribute('data-date')); break;
        case 'retest-record': retestRecord(actionEl.getAttribute('data-id')); break;
        case 'practice-type': practiceType(actionEl.getAttribute('data-type')); break;
        case 'practice-date': practiceDate(actionEl.getAttribute('data-type'), actionEl.getAttribute('data-date')); break;
        case 'practice-record': practiceRecord(actionEl.getAttribute('data-id')); break;
        case 'practice-again':
          flowPractice(App.lastBatchIds || [], App.lastBatchLabel || '加练', {
            backHref: App.lastBackHref || '#/records', sourceIds: App.lastBatchSourceIds || []
          });
          break;
        case 'retest-one': {
          var rNo = parseInt(actionEl.getAttribute('data-no'), 10);
          flowRetestList([rNo], '重测 · 单条', { backHref: location.hash, tag: '单词重测' });
          break;
        }
        case 'practice-one': {
          var pNo = parseInt(actionEl.getAttribute('data-no'), 10);
          flowPractice([pNo], '加练 · 单条', { backHref: location.hash });
          break;
        }
        case 'retest-pool': {
          var rp = batchPools[actionEl.getAttribute('data-pool')];
          if (rp) flowRetestList(rp.ids, rp.label, { backHref: rp.backHref || location.hash, sourceIds: rp.sourceIds || undefined, tag: rp.tag || '' });
          break;
        }
        case 'practice-pool': {
          var pp = batchPools[actionEl.getAttribute('data-pool')];
          if (pp) flowPractice(pp.ids, pp.practiceLabel, { backHref: pp.backHref || location.hash, sourceIds: pp.sourceIds || undefined });
          break;
        }
        case 'run-threshold-scan': runThresholdScan(); break;
        case 'remove-mistake-key':
          removeMistakeKey(actionEl.getAttribute('data-mkey'));
          break;
        case 'add-rank-to-wrongbook': {
          var rIds = (App.rankIds || []).filter(isNum);
          if (!rIds.length) { toast('当前榜单为空', 'bad'); break; }
          var addedCnt = 0;
          rIds.forEach(function (n) { if (!state.wrongBook.has(n)) { state.wrongBook.add(n); addedCnt++; } });
          if (addedCnt) recordManaged('recite', rIds, '批量移入错词本');
          touch();
          render();
          toast('已将 ' + addedCnt + ' 个新词加入错词本（原已在 ' + (rIds.length - addedCnt) + ' 个）', 'good');
          break;
        }
        case 'toggle-sel-date': {
          var sd = actionEl.getAttribute('data-date');
          App.selDates[sd] = !App.selDates[sd];
          refreshDateSelUI();
          break;
        }
        case 'toggle-all-dates': {
          var infoS = selectedDateInfo();
          var totalDates = {};
          state.records.forEach(function (r) { if (r.type === (App.selDatesType || '') && r.book === activeBookId()) totalDates[r.date] = 1; });
          if (Object.keys(totalDates).length && infoS.dates.length === Object.keys(totalDates).length) {
            App.selDates = {};
          } else {
            Object.keys(totalDates).forEach(function (d) { App.selDates[d] = true; });
          }
          refreshDateSelUI();
          break;
        }
        case 'clear-sel-dates':
          App.selDates = {};
          refreshDateSelUI();
          break;
        case 'batch-retest-dates': batchRetestSelectedDates(false); break;
        case 'batch-practice-dates': batchRetestSelectedDates(true); break;
        case 'toggle-sel-rec': {
          var rid = actionEl.getAttribute('data-id');
          App.selRecs[rid] = !App.selRecs[rid];
          refreshRecSelUI();
          break;
        }
        case 'toggle-all-recs': {
          var cardsNow = $$('.rec-card[data-rec-id]');
          var allSelected = cardsNow.length > 0 && cardsNow.every(function (c) { return !!App.selRecs[c.getAttribute('data-rec-id')]; });
          App.selRecs = {};
          if (!allSelected) cardsNow.forEach(function (c) { App.selRecs[c.getAttribute('data-rec-id')] = true; });
          refreshRecSelUI();
          break;
        }
        case 'clear-sel-recs':
          App.selRecs = {};
          refreshRecSelUI();
          break;
        case 'batch-retest-recs': batchRetestSelectedRecs(false); break;
        case 'batch-practice-recs': batchRetestSelectedRecs(true); break;
        case 'module-add': moduleAdd(actionEl.getAttribute('data-type')); break;
        case 'module-up': moduleMove(parseInt(actionEl.getAttribute('data-idx'), 10), -1); break;
        case 'module-down': moduleMove(parseInt(actionEl.getAttribute('data-idx'), 10), 1); break;
        case 'module-del': moduleDelete(parseInt(actionEl.getAttribute('data-idx'), 10)); break;
        case 'module-reset': moduleReset(); break;
        case 'import-flow': importFlowFromBook(actionEl.getAttribute('data-book')); break;
        case 'export-kind': exportKind = parseInt(actionEl.getAttribute('data-kind'), 10) || 1; viewExport(); break;
        case 'export-download':
          download('export.txt', exportText(exportList(exportKind)));
          break;
        case 'export-dic':
          download('export_dic.txt', exportDicText(exportList(exportKind)));
          break;
        case 'export-copy':
          copyText(exportText(exportList(exportKind)));
          break;
        case 'save-review-days':
          saveReviewDaysFromInput();
          break;
        case 'default-review-days':
          state.settings.reviewDays = DEFAULT_REVIEW_DAYS.slice();
          touch();
          viewSettings();
          toast('复习间隔已恢复默认', 'good');
          break;
        case 'toggle-voice':
          state.settings.voice = !state.settings.voice;
          if (!state.settings.voice) stopSpeech();
          touch();
          viewSettings();
          toast(state.settings.voice ? '声音已开启' : '声音已关闭', 'good');
          break;
        case 'toggle-autospeak':
          state.settings.autoSpeak = !state.settings.autoSpeak;
          touch();
          viewSettings();
          toast(state.settings.autoSpeak ? '自动朗读已开启' : '自动朗读已关闭', 'good');
          break;
        case 'toggle-online-audio':
          state.settings.onlineAudio = state.settings.onlineAudio === false;
          touch();
          viewSettings();
          toast(state.settings.onlineAudio ? '已开启在线发音备用' : '已关闭在线发音备用', 'good');
          break;
        case 'test-voice':
          toast('正在试听…', '');
          speak('abandon', true).then(function (r) {
            if (r.ok) toast(r.engine === 'online' ? '在线发音正常' : '系统语音正常', 'good');
            else toast('朗读失败：系统语音和在线发音都不可用', 'bad');
          });
          break;
        case 'copy-backup':
          copyProgress();
          break;
        case 'paste-import':
          openPasteImport();
          break;
        case 'backup':
          download('vocab3500-backup-' + todayISO() + '.json', backupJSON());
          toast('备份已导出（新格式 v2）', 'good');
          break;
        case 'import':
          var fi = $('#import-file');
          if (fi) fi.click();
          break;
        case 'reset-seed': resetSeed(); break;
        case 'clear-all': clearAll(); break;
      }
    });

    document.addEventListener('keydown', function (e) {
      if ($('.modal-backdrop')) return;

      if (App.task) {
        var t = App.task;
        var tag = (e.target && e.target.tagName) || '';

        if (e.key === 'Escape') {
          e.preventDefault();
          if (t.listOpen) { t.listOpen = false; paintTask(); }
          else requestExitTask();
          return;
        }
        if (t.listOpen) return;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

        var onButton = e.target && e.target.closest && e.target.closest('button');
        if (onButton && (e.key === ' ' || e.key === 'Enter')) return;

        if (e.key === ' ' || e.key === 'Spacebar') {
          e.preventDefault();
          revealTask();
          return;
        }
        if (e.key === 'y' || e.key === 'Y') { e.preventDefault(); gradeTask(1); return; }
        if (e.key === 'n' || e.key === 'N') { e.preventDefault(); gradeTask(2); return; }
        if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A' || e.key === 'PageUp') { e.preventDefault(); changeTaskPage(-1); return; }
        if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D' || e.key === 'PageDown') { e.preventDefault(); changeTaskPage(1); return; }
        if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') { e.preventDefault(); moveTask(-1); return; }
        if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') { e.preventDefault(); moveTask(1); return; }
        if (e.key === 'Enter') { e.preventDefault(); tryFinishTask(); return; }
        return;
      }

      if (e.key === 'Escape') closeSidebar();
    });

    document.addEventListener('keydown', function (e) {
      if (!App.task || App.task.mode !== 'spell') return;
      if (e.key === 'Enter' && e.target && e.target.classList && e.target.classList.contains('spell-input')) {
        e.preventDefault();
        submitSpell();
      }
    });

    window.addEventListener('hashchange', function () {
      if (App.task) {
        if (App.lockHash) history.replaceState(null, '', App.lockHash);
        toast('请先完成或退出当前任务', 'bad');
        return;
      }
      App.pendingSearch = '';
      render();
    });

    var skipLink = $('.skip-link');
    if (skipLink) {
      skipLink.addEventListener('click', function (e) {
        e.preventDefault();
        var target = $('#view');
        if (target) {
          target.focus();
          target.scrollIntoView({ block: 'start' });
        }
      });
    }

    var menuBtn = $('#menu-btn');
    if (menuBtn) menuBtn.addEventListener('click', openSidebar);
    var scrim = $('#sidebar-scrim');
    if (scrim) scrim.addEventListener('click', closeSidebar);
    $$('.sidebar a, .tabbar a').forEach(function (a) {
      a.addEventListener('click', function () { closeSidebar(); });
    });

    window.addEventListener('beforeunload', function (e) {
      if (App.task) {
        e.preventDefault();
        e.returnValue = '';
        return '';
      }
      return undefined;
    });
  }

  /* ----------------------------- 启动 ----------------------------- */

  function init() {
    if (!ITEM_MAP.size) {
      var view = $('#view');
      if (view) {
        view.innerHTML =
          '<div class="empty"><div class="empty-ico"><svg class="ic"><use href="#i-x"></use></svg></div>' +
          '<h2>词库加载失败</h2><p>请确认 data/words.js、data/phrases.js 与 index.html 在同一个站点目录下，并且文件没有损坏。</p></div>';
      }
      return;
    }

    loadState();
    bindEvents();

    if (!location.hash) {
      history.replaceState(null, '', '#/home');
    }
    render();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  window.__vocab = {
    state: state,
    arrange: arrange,
    words: WORDS,
    items: ALL_ITEMS,
    books: BOOKS,
    render: render,
    speech: speech,
    speechStatus: speechStatus,
    speak: speak,
    manageWord: manageWord,
    modulesFor: modulesFor,
    activeModules: activeModules,
    touch: touch,
    getTask: function () { return App.task; },
    getRoute: function () { return parseRoute(); },
    pickStudyBatch: pickStudyBatch,
    studyUnits: studyUnits,
    playJudgeSfx: playJudgeSfx,
    speakWordAndWait: speakWordAndWait,
    spellCompareHtml: spellCompareHtml,
    computeRetestStats: computeRetestStats,
    nextSeed: nextSeed,
    shuffleWithSeed: shuffleWithSeed,
    mistakeKeysFor: mistakeKeysFor
  };
})();

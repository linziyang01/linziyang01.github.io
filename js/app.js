/* ============================================================
   3500 词计划 · 静态网页版
   逻辑移植自 main.cpp：斩词 / 单词新学 / 复习 / 背生词 / 重斩 / 记录 / 导出
   数据全部保存在 localStorage，无任何后端请求。
   ============================================================ */
(function () {
  'use strict';

  /* ----------------------------- 基础常量 ----------------------------- */

  var BANK = Array.isArray(window.WORD_BANK) ? window.WORD_BANK : [];
  var SEED = window.SEED || { slashed: [], unslashed: [], recited: [], records: [] };

  var WORDS = BANK.map(function (row, i) {
    return { no: i + 1, w: row[0], p: row[1], e: row[2], imp: !!row[3] };
  });
  var TOTAL = WORDS.length;
  var WORD_MAP = new Map(WORDS.map(function (w) { return [w.no, w]; }));

  var INTERVALS = [1, 2, 3, 5, 7, 9, 12, 14, 17, 21];
  var STUDY_BATCH = 20;
  var SCREEN_BATCH = 100;
  var FAIL_PERCENT = 10;
  var MAX_EXTRA = 20;
  var STORAGE_KEY = 'vocab3500.web.v1';

  var TYPES = ['learn', 'recite', 'retest_pass', 'retest_fail'];
  var TYPE_NAME = {
    learn: '新学 / 复习',
    recite: '背生词',
    retest_pass: '重测通过',
    retest_fail: '重测不会'
  };
  var TYPE_BADGE = {
    learn: 'badge-learn',
    recite: 'badge-recite',
    retest_pass: 'badge-pass',
    retest_fail: 'badge-fail'
  };

  var ROUTE_META = {
    home: ['首页', '学习台'],
    learn: ['单词新学', '学习'],
    review: ['复习单词', '学习'],
    slash: ['斩！', '学习'],
    recite: ['背生词', '学习'],
    reslash: ['重斩生词', '学习'],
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

  function shuffle(arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function sample(arr, n) { return shuffle(arr).slice(0, Math.min(n, arr.length)); }
  function uniqueSorted(iterable) { return Array.from(new Set(iterable)).sort(function (a, b) { return a - b; }); }
  function isNum(n) { return typeof n === 'number' && isFinite(n) && n > 0 && n <= TOTAL; }

  /* ----------------------------- 状态 ----------------------------- */

  var state = {
    slashed: new Set(),
    unslashed: new Set(),
    recited: new Set(),
    records: [],
    settings: { voice: true, rate: 1, autoSpeak: true, onlineAudio: true }
  };

  var arrangeCache = null;

  function defaultSettings() {
    return { voice: true, rate: 1, autoSpeak: true, onlineAudio: true };
  }

  function normalizeRecord(r) {
    if (!r || typeof r !== 'object') return null;
    if (TYPES.indexOf(r.type) < 0) return null;
    var date = typeof r.date === 'string' ? r.date : '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
    var ids = Array.isArray(r.ids) ? r.ids.filter(isNum) : [];
    if (!ids.length) return null;
    return {
      date: date,
      time: typeof r.time === 'string' ? r.time : '00:00:00',
      type: r.type,
      ids: uniqueSorted(ids),
      src: typeof r.src === 'string' ? r.src : ''
    };
  }

  function seedState() {
    state.slashed = new Set((SEED.slashed || []).filter(isNum));
    state.unslashed = new Set((SEED.unslashed || []).filter(isNum));
    state.recited = new Set((SEED.recited || []).filter(isNum));
    state.records = (SEED.records || []).map(normalizeRecord).filter(Boolean);
    state.records.sort(function (a, b) {
      return (a.date + ' ' + a.time).localeCompare(b.date + ' ' + b.time);
    });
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
      state.records = (d.records || []).map(normalizeRecord).filter(Boolean);
      state.settings = Object.assign(defaultSettings(), d.settings || {});
      if (typeof state.settings.rate !== 'number' || state.settings.rate < 0.5 || state.settings.rate > 2) {
        state.settings.rate = 1;
      }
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
          version: 1,
          savedAt: new Date().toISOString(),
          slashed: Array.from(state.slashed).sort(function (a, b) { return a - b; }),
          unslashed: Array.from(state.unslashed).sort(function (a, b) { return a - b; }),
          recited: Array.from(state.recited).sort(function (a, b) { return a - b; }),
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
    saveState();
    updateChrome();
  }

  /* ----------------------------- 派生数据 ----------------------------- */

  /* 每个词只认最新一条 learn 记录：复习通过后以今天为准重新排期，
     没通过的词仍沿用旧日期，所以会继续留在待复习池。 */
  function latestLearnDates() {
    var latest = new Map();
    state.records.forEach(function (r) {
      if (r.type !== 'learn') return;
      r.ids.forEach(function (no) {
        if (!WORD_MAP.has(no)) return;
        var prev = latest.get(no);
        if (!prev || r.date > prev) latest.set(no, r.date);
      });
    });
    return latest;
  }

  function arrange() {
    if (arrangeCache) return arrangeCache;
    var today = todayISO();
    var reviewing = new Set();
    var due = new Set();

    latestLearnDates().forEach(function (date, no) {
      var diff = daysBetween(date, today);
      if (diff < 0) return;
      if (diff <= 21) reviewing.add(no);
      if (INTERVALS.indexOf(diff) >= 0) due.add(no);
    });

    var unlearn = new Set();
    WORDS.forEach(function (w) {
      if (!state.slashed.has(w.no) && !reviewing.has(w.no)) unlearn.add(w.no);
    });

    arrangeCache = { today: today, reviewing: reviewing, due: due, unlearn: unlearn };
    return arrangeCache;
  }

  function newPool() {
    return WORDS.filter(function (w) {
      return !state.slashed.has(w.no) && !state.unslashed.has(w.no);
    }).map(function (w) { return w.no; });
  }

  function reciteRemain() {
    var n = 0;
    state.unslashed.forEach(function (no) { if (!state.recited.has(no)) n++; });
    return n;
  }

  function nextReview() {
    var today = todayISO();
    var best = null;
    latestLearnDates().forEach(function (date) {
      var diff = daysBetween(date, today);
      if (diff < 0 || diff > 21) return;
      for (var i = 0; i < INTERVALS.length; i++) {
        var step = INTERVALS[i];
        if (step > diff) {
          if (!best || step - diff < best.days) best = { days: step - diff, date: addDaysISO(today, step - diff) };
          break;
        }
      }
    });
    return best;
  }

  function typeStats(type) {
    var recs = state.records.filter(function (r) { return r.type === type; });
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
    lockHash: null
  };

  var ROUTE_RENDERERS = {
    home: viewHome,
    learn: viewLearnIntro,
    review: viewReviewIntro,
    slash: viewSlashIntro,
    recite: viewReciteIntro,
    reslash: viewReslashIntro,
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

  function currentRouteName() { return parseRoute().name; }

  function render() {
    var route = parseRoute();
    var renderer = ROUTE_RENDERERS[route.name] || viewHome;
    App.route = route;

    updateChrome();

    try {
      renderer(route.params);
    } catch (err) {
      $('#view').innerHTML =
        '<div class="empty"><div class="empty-ico"><svg class="ic"><use href="#i-x"></use></svg></div>' +
        '<h2>页面出了点问题</h2><p>' + esc(err && err.message ? err.message : '未知错误') +
        '</p><a class="btn btn-ghost" href="#/home">回到首页</a></div>';
      if (window.console) console.error(err);
    }

    window.scrollTo({ top: 0, behavior: 'auto' });
    closeSidebar();
  }

  function updateChrome() {
    var route = parseRoute();
    var meta = ROUTE_META[route.name] || ROUTE_META.home;
    var a = arrange();
    var due = a.due.size;

    $$('[data-route]').forEach(function (el) {
      var r = el.getAttribute('data-route');
      var active = r === route.name || (route.name === 'records' && r === 'records');
      el.classList.toggle('is-active', active);
      if (active) el.setAttribute('aria-current', 'page');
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
      hint.textContent = due > 0 ? '今天到期，先清复习再开新词' : '今天没有到期复习，适合推进新词';
    }

    var totalEl = document.getElementById('foot-total');
    if (totalEl) totalEl.textContent = fmtNum(TOTAL);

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

  function badge(type) {
    return '<span class="badge ' + (TYPE_BADGE[type] || '') + '">' + esc(TYPE_NAME[type] || type) + '</span>';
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
          '<div class="flow-list">' + opts.steps.map(function (s, i) {
            return '<div class="flow-step"><span class="flow-no">' + pad2(i + 1) + '</span>' +
              '<strong>' + esc(s[0]) + '</strong><span>' + esc(s[1]) + '</span></div>';
          }).join('') + '</div>' +
          (opts.note ? '<div class="notice"><svg class="ic"><use href="#i-spark"></use></svg><span>' + opts.note + '</span></div>' : '') +
          '<button type="button" class="btn btn-primary btn-lg" data-action="' + opts.action + '">' +
            esc(opts.actionLabel) + '<svg class="ic"><use href="#i-arrow"></use></svg></button>' +
          (opts.secondary || '') +
        '</div>' +
        '<aside class="panel side-panel">' +
          '<h3>当前状态</h3>' +
          '<dl class="kv-list">' + opts.side.map(function (row) {
            return '<div class="kv"><dt>' + esc(row[0]) + '</dt><dd>' + row[1] + '</dd></div>';
          }).join('') + '</dl>' +
          '<div class="notice"><svg class="ic"><use href="#i-spark"></use></svg>' +
            '<span>所有进度保存在本机浏览器，换设备或清缓存前请到「设置」备份。</span></div>' +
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
          '<div class="result-stats' + (stats.length === 4 ? ' four' : '') + '">' + stats.map(function (s) {
            return '<div class="result-stat ' + (s.cls || '') + '"><span>' + esc(s.label) + '</span><strong>' +
              esc(s.value) + '</strong></div>';
          }).join('') + '</div>' : '') +
        (opts.note ? '<div class="result-note">' + opts.note + '</div>' : '') +
        '<div class="result-actions">' + (opts.actions || []).map(function (a) {
          return '<a class="btn ' + (a.primary ? 'btn-primary' : 'btn-ghost') + '" href="' + a.href + '">' +
            esc(a.label) + '</a>';
        }).join('') + '</div>' +
      '</section>'
    );
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  /* ----------------------------- 首页 ----------------------------- */

  function viewHome() {
    var a = arrange();
    var slashed = state.slashed.size;
    var unslashed = state.unslashed.size;
    var recited = state.recited.size;
    var due = a.due.size;
    var pool = newPool().length;
    var pct = TOTAL ? (slashed / TOTAL) * 100 : 0;
    var C = 2 * Math.PI * 60;
    var offset = C * (1 - Math.min(1, pct / 100));

    var hour = new Date().getHours();
    var greet = hour < 6 ? '夜深了' : hour < 11 ? '早上好' : hour < 14 ? '中午好' : hour < 18 ? '下午好' : '晚上好';
    var d = new Date();
    var dateLine = d.getFullYear() + ' 年 ' + (d.getMonth() + 1) + ' 月 ' + d.getDate() + ' 日 · ' + weekdayCN(todayISO());

    var todayTitle, todayDesc, primary, secondary;
    if (due > 0) {
      todayTitle = '先清掉 ' + due + ' 个到期复习';
      todayDesc = '按 1 / 2 / 3 / 5 / 7 天的节奏，今天轮到的词会重新排队，别让复习债滚起来。';
      primary = { href: '#/review', label: '开始复习' };
      secondary = { href: '#/learn', label: '去学新词' };
    } else if (reciteRemain() > 0) {
      todayTitle = '生词本里有 ' + reciteRemain() + ' 个词待背';
      todayDesc = '今天没有到期复习。抽 20 个生词，走一遍「背→背→测→背→测→测」。';
      primary = { href: '#/recite', label: '开始背生词' };
      secondary = { href: '#/learn', label: '学新词' };
    } else {
      todayTitle = '词库还很空，开一批新词';
      todayDesc = '抽 100 个新词初筛，不会的进生词本，再从里面挑 20 个当场背。';
      primary = { href: '#/learn', label: '开始新学' };
      secondary = { href: '#/slash', label: '只斩不背' };
    }

    var recent = state.records.slice().sort(cmpDesc).slice(0, 5);
    var recentHtml = recent.length ? recent.map(function (r) {
      var uniq = new Set(r.ids).size;
      return '<a class="recent-row" href="#/records/' + r.type + '/' + encodeURIComponent(r.date) + '">' +
        badge(r.type) +
        '<div class="recent-main"><strong>' + esc(TYPE_NAME[r.type]) + ' · ' + uniq + ' 词</strong>' +
        '<span>' + esc(fmtDateCN(r.date)) + ' · ' + esc(r.time) + '</span></div>' +
        '<div class="recent-meta"><b>' + relativeDays(daysBetween(r.date, todayISO())) + '</b></div>' +
        '</a>';
    }).join('') : '<div class="empty" style="border:0;padding:26px 10px"><p>还没有学习记录，先开一批新词吧。</p></div>';

    setView(
      '<section class="hello">' +
        '<span class="eyebrow">' + dateLine + '</span>' +
        '<h1>' + greet + '，今天也<em>斩</em>一点。</h1>' +
        '<p>词库 ' + fmtNum(TOTAL) + ' 词 · 已斩 ' + fmtNum(slashed) + ' · 生词本 ' + fmtNum(unslashed) +
          ' · 待复习 ' + fmtNum(due) + '</p>' +
      '</section>' +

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
            '<h2>已斩 <span>' + fmtNum(slashed) + '</span> / ' + fmtNum(TOTAL) + '</h2>' +
            '<p>生词本 ' + fmtNum(unslashed) + ' 词，本轮已背 ' + fmtNum(recited) + ' 词。</p>' +
            '<dl class="mini-stats">' +
              '<div class="mini-stat"><dt>今日待复习</dt><dd>' + due + '<small>词</small></dd></div>' +
              '<div class="mini-stat"><dt>可新学</dt><dd>' + fmtNum(pool) + '<small>词</small></dd></div>' +
              '<div class="mini-stat"><dt>生词本待背</dt><dd>' + fmtNum(reciteRemain()) + '<small>词</small></dd></div>' +
              '<div class="mini-stat"><dt>21 天内复习</dt><dd>' + fmtNum(a.reviewing.size) + '<small>词</small></dd></div>' +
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
        actionCard('#/learn', 'i-book', '', '单词新学', '初筛 100 词，20 词六步背') +
        actionCard('#/review', 'i-rotate', 'blue', '复习单词', due > 0 ? due + ' 词今天到期' : '今天暂无到期') +
        actionCard('#/slash', 'i-zap', 'red', '斩！', '批量初筛，只分类不背') +
        actionCard('#/recite', 'i-layers', 'green', '背生词', '从生词本抽 20 词') +
        actionCard('#/reslash', 'i-refresh', 'blue', '重斩生词', '会的毕业，不会留级') +
        actionCard('#/records', 'i-chart', '', '学习记录', '按类型 / 日期回看') +
      '</section>' +

      '<div class="section-head"><h2>最近动态</h2><a href="#/records">全部记录<svg class="ic"><use href="#i-arrow"></use></svg></a></div>' +
      '<section class="split">' +
        '<div class="panel recent-panel">' + recentHtml + '</div>' +
        '<aside class="panel tip-panel">' +
          '<span class="eyebrow">节奏</span>' +
          '<h2>复习是 21 天的事</h2>' +
          '<ol>' +
            '<li>学过的词在第 1 / 2 / 3 / 5 / 7 天回炉</li>' +
            '<li>之后是 9 / 12 / 14 / 17 / 21 天</li>' +
            '<li>21 天后不再排复习，词的身份不变</li>' +
            '<li>没过 10% 的批次会自动全批加测</li>' +
          '</ol>' +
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
    if (!pool.length) {
      setView(pageHead('单词新学', '从新词池里抽词初筛，再当场背一批。') +
        emptyState({
          icon: '#i-book',
          title: '没有可新学的词了',
          desc: '所有单词都已在「已斩」或「生词本」里。可以去背生词，或到设置里重置进度。',
          action: { href: '#/recite', label: '去背生词' }
        }));
      return;
    }

    var steps = [
      ['抽词初筛', '从 ' + fmtNum(pool.length) + ' 个待学词里随机抽 ' + Math.min(SCREEN_BATCH, pool.length) + ' 个'],
      ['分类', '会 → 直接斩掉；不会 → 进生词本'],
      ['当场背', '从筛出的生词里抽 ' + Math.min(STUDY_BATCH, pool.length) + ' 个，走六步'],
      ['六步流程', '背 → 背 → 测 → 背 → 测 → 测'],
      ['加测', '没过超过 ' + FAIL_PERCENT + '%，全批重新测，最多 ' + MAX_EXTRA + ' 轮'],
      ['结算', '最终没过的留在待背池，下次还会抽到']
    ];

    setView(introPage({
      eyebrow: 'Learn · 新学',
      title: '单词新学',
      desc: '不背完不散场：先筛，再当场消化一批。',
      heading: '现筛现学，一批 20 个',
      lead: '初筛只回答「会 / 不会」，不占用记忆；筛出的生词立刻进入高强度小循环，靠多次检索把词钉住。',
      steps: steps,
      action: 'flow-learn',
      actionLabel: '开始初筛 · ' + Math.min(SCREEN_BATCH, pool.length) + ' 词',
      secondary: '<p class="small muted" style="margin-top:10px">初筛可随时退出，已作答的分类会保留。</p>',
      note: '语音默认开启：卡片切换会自动朗读当前单词，可在设置里关掉。',
      side: [
        ['可新学', fmtNum(pool.length) + '<small>词</small>'],
        ['生词本', fmtNum(state.unslashed.size) + '<small>词</small>'],
        ['今日待复习', fmtNum(a.due.size) + '<small>词</small>']
      ]
    }));
  }

  function viewReviewIntro() {
    var a = arrange();
    var dueIds = Array.from(a.due);
    var preview = dueIds.slice(0, 8).map(function (no) {
      var w = WORD_MAP.get(no);
      return w ? '<span class="badge">' + esc(w.w) + '</span>' : '';
    }).join(' ');
    var next = nextReview();

    if (!dueIds.length) {
      setView(pageHead('复习单词', '按 1 / 2 / 3 / 5 / 7 … 天的间隔自动排队。') +
        emptyState({
          icon: '#i-rotate',
          title: '今天没有需要复习的单词',
          desc: next
            ? '下一次到期在 ' + esc(fmtDateCN(next.date)) + '（' + (next.days === 1 ? '明天' : next.days + ' 天后') + '）。<br>现在可以去学新词，或把生词本清一清。'
            : '还没有产生复习计划。先学一批新词，通过后会自动进入 21 天复习周期。',
          action: { href: '#/learn', label: '去学新词' }
        }));
      return;
    }

    setView(introPage({
      eyebrow: 'Review · 复习',
      title: '复习单词',
      desc: '今天到期的词，全部过一遍。',
      heading: '今天有 ' + dueIds.length + ' 个词到期',
      lead: '复习只测不教：会就过，不会就留在待复习池。通过后重新按 1 / 2 / 3 / 5 / 7 … 排期。',
      steps: [
        ['到期集合', '来自过去 21 天内「新学 / 复习」通过记录'],
        ['逐词自测', '不看释义，先回忆，再点「会 / 不会」'],
        ['记录', '通过的词写入今天的复习记录，重新排期'],
        ['不改变身份', '复习不会改动「已斩 / 生词本」，只更新复习节奏']
      ],
      action: 'flow-review',
      actionLabel: '开始复习 · ' + dueIds.length + ' 词',
      note: '提示：' + (preview || '—'),
      side: [
        ['今日到期', dueIds.length + '<small>词</small>'],
        ['21 天内复习中', fmtNum(a.reviewing.size) + '<small>词</small>'],
        ['生词本', fmtNum(state.unslashed.size) + '<small>词</small>']
      ]
    }));
  }

  function viewSlashIntro() {
    var pool = newWordPoolForSlash();
    if (!pool.length) {
      setView(pageHead('斩！', '批量初筛：只分类，不背。') +
        emptyState({
          icon: '#i-zap',
          title: '所有单词都处理完了',
          desc: '新词池已经空了。去「重斩生词」清理生词本，或到设置里重置进度再开一轮。',
          action: { href: '#/reslash', label: '去重斩生词' }
        }));
      return;
    }

    setView(introPage({
      eyebrow: 'Slash · 斩',
      title: '斩！',
      desc: '快速过一遍所有还没分类的词。',
      heading: '只回答会 / 不会',
      lead: '这是纯分类模式：不进入背诵循环，适合先摸清词库底子。已作答的词立刻生效，中途退出也不丢。',
      steps: [
        ['待分类', fmtNum(pool.length) + ' 个既不在「已斩」也不在「生词本」的词'],
        ['会', '直接斩掉，之后不再出现'],
        ['不会', '放进生词本，之后可以「背生词」'],
        ['随时退出', '未作答的词保持原状']
      ],
      action: 'flow-slash',
      actionLabel: '开始批量初筛 · ' + fmtNum(pool.length) + ' 词',
      note: '词多的时候可以分几次做，进度是即时的。',
      side: [
        ['待分类', fmtNum(pool.length) + '<small>词</small>'],
        ['已斩', fmtNum(state.slashed.size) + '<small>词</small>'],
        ['生词本', fmtNum(state.unslashed.size) + '<small>词</small>']
      ]
    }));
  }

  function newWordPoolForSlash() {
    return WORDS.filter(function (w) {
      return !state.slashed.has(w.no) && !state.unslashed.has(w.no);
    }).map(function (w) { return w.no; });
  }

  function viewReciteIntro() {
    var pool = Array.from(state.unslashed).filter(function (no) {
      return !state.recited.has(no) && WORD_MAP.has(no);
    });
    var resetBtn = state.recited.size
      ? '<button type="button" class="btn btn-ghost" data-action="reset-recite" style="margin-left:8px">重置背词进度</button>'
      : '';

    if (!state.unslashed.size) {
      setView(pageHead('背生词', '从生词本抽 20 个，六步记牢。') +
        emptyState({
          icon: '#i-layers',
          title: '生词本还是空的',
          desc: '先用「斩！」或「单词新学」筛出一批不会的词，它们会自动进入生词本。',
          action: { href: '#/slash', label: '去斩词' }
        }));
      return;
    }

    if (!pool.length) {
      setView(pageHead('背生词', '从生词本抽 20 个，六步记牢。') +
        emptyState({
          icon: '#i-layers',
          title: '本轮生词已经全部背完',
          desc: '生词本共 ' + state.unslashed.size + ' 词，本轮已背 ' + state.recited.size +
            ' 词。可以重斩让会的毕业，或重置背词再刷一轮。',
          action: { href: '#/reslash', label: '去重斩生词' }
        }) + '<div style="text-align:center;margin-top:14px">' + resetBtn + '</div>');
      return;
    }

    setView(introPage({
      eyebrow: 'Recite · 背生词',
      title: '背生词',
      desc: '一次 20 个，六步循环，直到 90% 以上过关。',
      heading: '本轮还剩 ' + pool.length + ' 个生词',
      lead: '从生词本里随机抽 ' + Math.min(STUDY_BATCH, pool.length) + ' 个。背两遍、测一遍、再背一遍、再测两遍，最后没过的留在待背池。',
      steps: [
        ['背', '看词、看音标、看释义，建立第一印象'],
        ['背', '再来一遍，尝试遮住释义回忆'],
        ['测', '不看释义，回答会 / 不会'],
        ['背', '把刚才卡住的词再扫一遍'],
        ['测', '第二遍测试，检查记忆是否稳住'],
        ['测', '第三遍测试，决定这一批的结算']
      ],
      action: 'flow-recite',
      actionLabel: '开始背这一批 · ' + Math.min(STUDY_BATCH, pool.length) + ' 词',
      secondary: resetBtn,
      note: '没过超过 ' + FAIL_PERCENT + '% 会自动全批加测；最终没过的词不写入本轮已背。',
      side: [
        ['生词本', fmtNum(state.unslashed.size) + '<small>词</small>'],
        ['本轮待背', fmtNum(pool.length) + '<small>词</small>'],
        ['本轮已背', fmtNum(state.recited.size) + '<small>词</small>']
      ]
    }));
  }

  function viewReslashIntro() {
    if (!state.unslashed.size) {
      setView(pageHead('重斩生词', '把生词本重新过一遍，会的毕业。') +
        emptyState({
          icon: '#i-refresh',
          title: '生词本是空的',
          desc: '没有可以重斩的词。先去筛一批生词吧。',
          action: { href: '#/slash', label: '去斩词' }
        }));
      return;
    }

    setView(introPage({
      eyebrow: 'Re-slash · 重斩',
      title: '重斩生词',
      desc: '生词本 ' + fmtNum(state.unslashed.size) + ' 词，一次重新分类。',
      heading: '会的毕业，不会的留级',
      lead: '重斩只改身份：答「会」移出生词本并加入已斩；答「不会」留在生词本，并计入本轮已背，避免马上又被抽到。',
      steps: [
        ['全部生词', '把生词本里的 ' + fmtNum(state.unslashed.size) + ' 个词全部列出'],
        ['会', '毕业：移出生词本，加入已斩'],
        ['不会', '留级：仍在生词本，计入本轮已背'],
        ['未作答', '保持原状态，不产生任何变化']
      ],
      action: 'flow-reslash',
      actionLabel: '开始重斩 · ' + fmtNum(state.unslashed.size) + ' 词',
      note: '重斩不会写入学习记录，只调整单词身份。',
      side: [
        ['生词本', fmtNum(state.unslashed.size) + '<small>词</small>'],
        ['本轮待背', fmtNum(reciteRemain()) + '<small>词</small>'],
        ['已斩', fmtNum(state.slashed.size) + '<small>词</small>']
      ]
    }));
  }

  /* ----------------------------- 记录 ----------------------------- */

  function viewRecords(params) {
    var type = params[0];
    var date = params[1];

    if (TYPES.indexOf(type) >= 0 && date) {
      viewRecordDetail(type, date);
      return;
    }
    if (type && TYPES.indexOf(type) < 0) { type = 'learn'; }

    var active = type || 'learn';
    var stats = {};
    TYPES.forEach(function (t) { stats[t] = typeStats(t); });

    var recs = state.records.filter(function (r) { return r.type === active; });
    var byDate = new Map();
    recs.forEach(function (r) {
      if (!byDate.has(r.date)) byDate.set(r.date, []);
      byDate.get(r.date).push(r);
    });
    var dates = Array.from(byDate.keys()).sort().reverse();
    var maxCount = 1;
    var dateInfo = dates.map(function (d) {
      var rs = byDate.get(d);
      var ids = new Set();
      rs.forEach(function (r) { r.ids.forEach(function (no) { ids.add(no); }); });
      if (ids.size > maxCount) maxCount = ids.size;
      return { date: d, records: rs.length, words: ids.size };
    });

    var tabs = TYPES.map(function (t) {
      return '<a class="type-tab ' + (t === active ? 'is-active' : '') + '" href="#/records/' + t + '">' +
        esc(TYPE_NAME[t]) + '<span class="pill">' + stats[t].days + '</span></a>';
    }).join('');

    var listHtml;
    if (!dateInfo.length) {
      listHtml = emptyState({
        icon: '#i-chart',
        title: '这个分类还没有记录',
        desc: '完成一次「' + TYPE_NAME[active] + '」后，这里会按日期汇总。',
        action: { href: '#/home', label: '回首页' }
      });
    } else {
      listHtml = '<div class="panel date-list">' + dateInfo.map(function (d) {
        var w = maxCount ? Math.max(6, Math.round(d.words / maxCount * 100)) : 6;
        return '<a class="date-row" href="#/records/' + active + '/' + encodeURIComponent(d.date) + '">' +
          '<span class="date-day">' + esc(fmtDateCN(d.date)) +
            '<small>' + esc(relativeDays(daysBetween(d.date, todayISO()))) + ' · ' + esc(weekdayCN(d.date)) + '</small></span>' +
          '<span class="date-bar"><i style="width:' + w + '%"></i></span>' +
          '<span class="date-meta"><b>' + d.words + ' 词</b>' + d.records + ' 条记录</span>' +
          '<svg class="ic chev"><use href="#i-arrow"></use></svg>' +
          '</a>';
      }).join('') + '</div>';
    }

    setView(
      pageHead('学习记录', '每一次初筛、背诵、复习和重测都在这里。') +
      '<section class="overview-grid">' + TYPES.map(function (t) {
        return '<div class="overview-card"><span class="label"><i style="color:' + typeColor(t) + '"></i>' +
          esc(TYPE_NAME[t]) + '</span><strong>' + stats[t].words + '</strong>' +
          '<small>' + stats[t].days + ' 天 · ' + stats[t].records + ' 条</small></div>';
      }).join('') + '</section>' +
      '<div class="type-tabs">' + tabs + '</div>' +
      listHtml
    );
  }

  function typeColor(t) {
    if (t === 'learn') return '#7ea6ff';
    if (t === 'recite') return '#f0b45c';
    if (t === 'retest_pass') return '#5ac48c';
    return '#e2707e';
  }

  function viewRecordDetail(type, date) {
    var recs = state.records.filter(function (r) {
      return r.type === type && r.date === date;
    }).sort(cmpAsc);

    var ids = new Set();
    recs.forEach(function (r) { r.ids.forEach(function (no) { ids.add(no); }); });

    if (!recs.length) {
      setView(pageHead('记录明细', esc(TYPE_NAME[type] + ' · ' + fmtDateCN(date))) +
        emptyState({ icon: '#i-chart', title: '这一天没有记录', desc: '可能已被清理，或链接里的日期不正确。', action: { href: '#/records/' + type, label: '返回列表' } }));
      return;
    }

    var rows = recs.map(function (r) {
      return '<div class="entry-row">' +
        '<span class="entry-time">' + esc(r.time) + '</span>' +
        '<div class="entry-main"><strong>' + r.ids.length + ' 个词</strong>' +
          (r.src ? '<span>← 来自 ' + esc(r.src) + '</span>' : '<span>' + esc(TYPE_NAME[type]) + '</span>') +
        '</div>' +
        '<span class="entry-count">' + r.ids.slice(0, 3).map(function (no) {
          var w = WORD_MAP.get(no);
          return w ? esc(w.w) : '#' + no;
        }).join(' · ') + (r.ids.length > 3 ? ' …' : '') + '</span>' +
      '</div>';
    }).join('');

    setView(
      '<div class="page-head"><div><a class="small muted" href="#/records/' + type + '">← 返回 ' + esc(TYPE_NAME[type]) + ' 列表</a>' +
        '<h1 style="margin-top:6px">' + esc(fmtDateCN(date)) + '</h1>' +
        '<p>' + esc(weekdayCN(date)) + ' · ' + recs.length + ' 条记录 · ' + ids.size + ' 个不重复的词</p></div>' +
        '<div class="page-head-side">' + badge(type) + '</div>' +
      '</div>' +
      '<div class="panel">' +
        '<div class="date-detail-head">' +
          '<div><h2>当天明细</h2><p class="small muted">按时间顺序排列，可对当天全部词做一次重测。</p></div>' +
          '<button type="button" class="btn btn-primary btn-sm" data-action="retest" data-type="' + type +
            '" data-date="' + esc(date) + '">' +
            '<svg class="ic"><use href="#i-rotate"></use></svg>全部复习 · ' + ids.size + ' 词</button>' +
        '</div>' +
        '<div class="entry-list">' + rows + '</div>' +
      '</div>' +
      '<p class="small muted" style="margin-top:12px">重测结果会分别记入「重测通过 / 重测不会」，不会改变单词身份和复习排期。</p>'
    );
  }

  /* ----------------------------- 导出 ----------------------------- */

  var exportKind = 1;

  function exportList(kind) {
    var a = arrange();
    return WORDS.filter(function (w) {
      if (kind === 1) return !state.slashed.has(w.no);
      if (kind === 2) return a.unlearn.has(w.no);
      if (kind === 3) return state.unslashed.has(w.no);
      return state.unslashed.has(w.no) && !state.recited.has(w.no);
    });
  }

  function exportText(list) {
    var head = list.length + ' words, exported at ' + todayISO() + '\n\n';
    return head + list.map(function (w, i) {
      var num = String(i + 1);
      while (num.length < 5) num = ' ' + num;
      return num + '. ' + w.w + '  #  ' + w.e;
    }).join('\n') + '\n';
  }

  function exportDicText(list) {
    return list.length + '\n' + list.map(function (w) {
      return w.w + ' # ' + w.e + ' # ' + (w.imp ? 1 : 0);
    }).join('\n') + '\n';
  }

  function viewExport() {
    var opts = [
      [1, '全部未斩的词', '包含生词本和正在复习的词'],
      [2, '仅从未学过的词', '不在已斩、也不在复习周期里'],
      [3, '生词本全部', '当前「不会」的词'],
      [4, '生词本里还没背的', '本轮待背池']
    ];
    var list = exportList(exportKind);
    var plain = exportText(list);
    var lines = plain.split('\n');
    var preview = lines.slice(0, 90).join('\n');
    if (lines.length > 90) preview += '\n… 其余 ' + (lines.length - 90) + ' 行在下载文件里';

    setView(
      pageHead('导出生词', '把词单带走：打印、导入 Anki，或者单独刷这一批。') +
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
          '<p class="small muted" style="margin-top:12px">词典格式为「单词 # 释义 # 重要度」，可被原 C++ 版程序直接读取。</p>' +
        '</div>' +
        '<div class="panel" style="overflow:hidden">' +
          '<div class="preview-head"><strong>预览</strong><span>' + list.length + ' 词 · ' + todayISO() + '</span></div>' +
          '<pre class="preview">' + esc(preview) + '</pre>' +
        '</div>' +
      '</div>'
    );
  }

  /* ----------------------------- 设置 ----------------------------- */

  function viewSettings() {
    var s = state.settings;
    var st = speechStatus();
    var voiceNote = speechNoteText();

    setView(
      pageHead('设置', '朗读、数据备份与进度管理。') +
      '<div class="settings-stack">' +

        '<section class="panel settings-panel">' +
          '<h2>朗读</h2><p id="speech-note">' + esc(voiceNote) + '</p>' +
          '<p class="small" id="speech-engine" style="margin-top:6px;color:var(--accent)">当前引擎：' + esc(st.label) + '</p>' +
          '<div class="setting-row">' +
            '<div class="setting-copy"><strong>启用语音</strong><span>关闭后卡片切换和朗读按钮都不发声</span></div>' +
            '<button type="button" class="switch" role="switch" aria-checked="' + (s.voice ? 'true' : 'false') +
              '" aria-label="启用语音" data-action="toggle-voice"></button>' +
          '</div>' +
          '<div class="setting-row">' +
            '<div class="setting-copy"><strong>自动朗读</strong><span>每翻到一个新词时自动读一遍</span></div>' +
            '<button type="button" class="switch" role="switch" aria-checked="' + (s.autoSpeak ? 'true' : 'false') +
              '" aria-label="自动朗读" data-action="toggle-autospeak"></button>' +
          '</div>' +
          '<div class="setting-row">' +
            '<div class="setting-copy"><strong>在线发音备用</strong><span>系统语音不可用时，从在线词典获取 MP3；需要联网，会发送当前单词</span></div>' +
            '<button type="button" class="switch" role="switch" aria-checked="' + (s.onlineAudio !== false ? 'true' : 'false') +
              '" aria-label="在线发音备用" data-action="toggle-online-audio"></button>' +
          '</div>' +
          '<div class="setting-row">' +
            '<div class="setting-copy"><strong>语速</strong><span>0.6 慢速 · 1.4 快速（仅系统语音）</span></div>' +
            '<div class="range-wrap">' +
              '<input type="range" min="0.6" max="1.4" step="0.05" value="' + s.rate + '" aria-label="语速" data-action="rate">' +
              '<span class="range-val">' + Number(s.rate).toFixed(2) + '×</span>' +
            '</div>' +
          '</div>' +
          '<div class="setting-actions">' +
            '<button type="button" class="btn btn-ghost btn-sm" data-action="test-voice">试听 abandon</button>' +
          '</div>' +
        '</section>' +

        '<section class="panel settings-panel">' +
          '<h2>数据</h2><p>进度保存在当前浏览器的 localStorage，不会上传到任何服务器。</p>' +
          '<div class="setting-row">' +
            '<div class="setting-copy"><strong>复制存档到剪贴板</strong><span>把当前全部进度复制成 JSON 文本，可直接粘贴到另一台设备</span></div>' +
            '<button type="button" class="btn btn-ghost btn-sm" data-action="copy-backup">复制存档</button>' +
          '</div>' +
          '<div class="setting-row">' +
            '<div class="setting-copy"><strong>粘贴导入存档</strong><span>打开输入框，粘贴之前复制的 JSON 后覆盖当前进度</span></div>' +
            '<button type="button" class="btn btn-ghost btn-sm" data-action="paste-import">粘贴导入</button>' +
          '</div>' +
          '<div class="setting-row">' +
            '<div class="setting-copy"><strong>导出备份文件</strong><span>下载 JSON 文件，方便离线保存或发给别人</span></div>' +
            '<button type="button" class="btn btn-ghost btn-sm" data-action="backup">导出文件</button>' +
          '</div>' +
          '<div class="setting-row">' +
            '<div class="setting-copy"><strong>从文件导入</strong><span>选择之前导出的备份 JSON 文件</span></div>' +
            '<button type="button" class="btn btn-ghost btn-sm" data-action="import">选择文件</button>' +
          '</div>' +
          '<div class="setting-row">' +
            '<div class="setting-copy"><strong>恢复初始进度</strong><span>回到 C++ 版存档的初始状态（已斩 ' +
              fmtNum((SEED.slashed || []).length) + ' / 生词本 ' + fmtNum((SEED.unslashed || []).length) + '）</span></div>' +
            '<button type="button" class="btn btn-ghost btn-sm" data-action="reset-seed">恢复</button>' +
          '</div>' +
          '<div class="setting-row">' +
            '<div class="setting-copy"><strong style="color:#f0a5ae">清空所有进度</strong><span>删除全部身份、记录和设置，不可撤销</span></div>' +
            '<button type="button" class="btn btn-danger btn-sm" data-action="clear-all">清空</button>' +
          '</div>' +
          '<input type="file" id="import-file" accept=".json,application/json" hidden>' +
        '</section>' +

        '<section class="panel settings-panel">' +
          '<h2>关于</h2><p>main.cpp 的静态网页移植版，逻辑保持一致，交互改成每页 20 词的列表。</p>' +
          '<dl class="kv-list" style="margin-top:6px">' +
            '<div class="kv"><dt>词库</dt><dd>' + fmtNum(TOTAL) + '<small>词</small></dd></div>' +
            '<div class="kv"><dt>已斩</dt><dd>' + fmtNum(state.slashed.size) + '<small>词</small></dd></div>' +
            '<div class="kv"><dt>生词本</dt><dd>' + fmtNum(state.unslashed.size) + '<small>词</small></dd></div>' +
            '<div class="kv"><dt>记录</dt><dd>' + fmtNum(state.records.length) + '<small>条</small></dd></div>' +
            '<div class="kv"><dt>版本</dt><dd style="font-size:14px">Web 1.0</dd></div>' +
          '</dl>' +
        '</section>' +

      '</div>'
    );

    var range = $('input[type="range"]', $('#view'));
    if (range) {
      range.addEventListener('input', function () {
        var v = parseFloat(range.value);
        state.settings.rate = v;
        var label = $('.range-val', $('#view'));
        if (label) label.textContent = v.toFixed(2) + '×';
        saveState();
      });
      range.addEventListener('change', function () {
        toast('语速已调整为 ' + Number(state.settings.rate).toFixed(2) + '×', 'good');
      });
    }

    var fileInput = $('#import-file');
    if (fileInput) {
      fileInput.addEventListener('change', function () {
        if (fileInput.files && fileInput.files[0]) importBackup(fileInput.files[0]);
      });
    }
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

  function addRecord(type, ids, src) {
    var list = uniqueSorted(ids);
    if (!list.length) return;
    state.records.push({
      date: todayISO(),
      time: nowTime(),
      type: type,
      ids: list,
      src: src || ''
    });
    state.records.sort(cmpAsc);
    touch();
  }

  function saveRecited(covered) {
    if (!covered || !covered.size) return;
    addRecord('recite', Array.from(covered));
    covered.forEach(function (no) { state.recited.add(no); });
    touch();
  }

  async function flowLearn() {
    var pool = newPool();
    if (!pool.length) { toast('没有可新学的词了', 'bad'); return; }

    var examIds = sample(pool, SCREEN_BATCH);
    var screen = await runTask({
      ids: examIds,
      mode: 'screen',
      title: '新词初筛',
      subtitle: '从 ' + pool.length + ' 个待学词中抽取 ' + examIds.length + ' 个 · 会的斩掉，不会的进生词本'
    });

    applyScreen(screen.passed, screen.failed);

    if (screen.cancelled || !screen.failed.size) {
      showLearnResult(screen, null, null);
      return;
    }

    var batch = sample(Array.from(screen.failed), STUDY_BATCH);
    var cycle = await studyCycle(batch, '新学');
    saveRecited(cycle.covered);
    showLearnResult(screen, batch, cycle);
  }

  function showLearnResult(screen, batch, cycle) {
    var remain = reciteRemain();
    var note = '';
    var stats;
    var title;
    var desc;

    if (!cycle) {
      title = screen.cancelled ? '初筛已中断' : '初筛完成';
      desc = screen.cancelled
        ? '已作答的分类已经保存，未作答的词保持原状。'
        : '这一批里没有需要当场背的生词。';
      stats = [
        { label: '斩掉', value: screen.passed.size, cls: 'pass' },
        { label: '进生词本', value: screen.failed.size, cls: 'fail' },
        { label: '生词本待背', value: remain }
      ];
      note = '已斩累计 ' + fmtNum(state.slashed.size) + ' / ' + fmtNum(TOTAL) + ' 词。生词本 ' +
        fmtNum(state.unslashed.size) + ' 词，其中本轮待背 ' + remain + ' 词。';
    } else {
      title = cycle.cancelled ? '本批中途结束' : '这一批背完了';
      desc = '初筛 → 当场背 → 六步测试，结算以最后一次测试为准。';
      stats = [
        { label: '斩掉', value: screen.passed.size, cls: 'pass' },
        { label: '进生词本', value: screen.failed.size, cls: 'fail' },
        { label: '本批背过', value: cycle.covered.size }
      ];
      note = '本批 ' + batch.length + ' 词：背过 ' + cycle.covered.size + '，未过 ' + cycle.last.failed +
        '，加测 ' + cycle.extra + ' 次。' + (cycle.cancelled ? '中途退出，已通过的测试结果已保存；' : '') +
        '没过的词不算背过，下次「背生词」还会抽到。生词本待背 ' + remain + ' 词。';
    }

    renderResult({
      icon: cycle ? 'i-check' : 'i-zap',
      tone: cycle ? 'green' : '',
      title: title,
      desc: desc,
      stats: stats,
      note: note,
      actions: [
        { href: '#/recite', label: '去背生词', primary: remain > 0 },
        { href: '#/learn', label: '再学一批' },
        { href: '#/home', label: '回首页' }
      ]
    });
  }

  async function flowReview() {
    var ids = Array.from(arrange().due);
    if (!ids.length) { toast('今天没有到期的复习', 'bad'); return; }

    var res = await runTask({
      ids: ids,
      mode: 'test',
      title: '复习单词',
      subtitle: '今天到期的 ' + ids.length + ' 词 · 通过后重新排入复习周期'
    });

    if (res.passed.size) addRecord('learn', Array.from(res.passed));

    renderResult({
      icon: res.failed.size ? 'i-rotate' : 'i-check',
      tone: res.failed.size ? '' : 'green',
      title: res.cancelled ? '复习已中断' : res.failed.size ? '复习完成，还有硬骨头' : '复习全部通过',
      desc: res.cancelled ? '已作答的通过结果已经记录。' : '通过的词已经重新排队，没过的仍留在待复习池。',
      stats: [
        { label: '复习词数', value: res.total },
        { label: '通过', value: res.passed.size, cls: 'pass' },
        { label: '不会', value: res.failed.size, cls: 'fail' }
      ],
      note: '复习只更新复习记录，不改变「已斩 / 生词本」身份。没过的词今天仍会出现在待复习里。',
      actions: [
        { href: '#/home', label: '回首页', primary: true },
        { href: '#/learn', label: '去学新词' },
        { href: '#/records/learn', label: '看复习记录' }
      ]
    });
  }

  async function flowSlash() {
    var ids = newWordPoolForSlash();
    if (!ids.length) { toast('没有待分类的词了', 'bad'); return; }

    var res = await runTask({
      ids: ids,
      mode: 'screen',
      title: '斩！',
      subtitle: '批量初筛 ' + ids.length + ' 词 · 只分类，不背'
    });

    applyScreen(res.passed, res.failed);

    renderResult({
      icon: 'i-zap',
      tone: '',
      title: res.cancelled ? '初筛中断' : '斩词完成',
      desc: res.cancelled ? '已作答的词已按结果保存，未作答的词保持原状。' : '所有抽到的词都分类完了。',
      stats: [
        { label: '作答', value: res.answered },
        { label: '斩掉', value: res.passed.size, cls: 'pass' },
        { label: '进生词本', value: res.failed.size, cls: 'fail' }
      ],
      note: '累计已斩 ' + fmtNum(state.slashed.size) + ' / ' + fmtNum(TOTAL) + ' 词；生词本 ' +
        fmtNum(state.unslashed.size) + ' 词，其中待背 ' + reciteRemain() + ' 词。',
      actions: [
        { href: '#/recite', label: '去背生词', primary: true },
        { href: '#/slash', label: '再斩一批' },
        { href: '#/home', label: '回首页' }
      ]
    });
  }

  async function flowRecite() {
    var pool = Array.from(state.unslashed).filter(function (no) {
      return !state.recited.has(no) && WORD_MAP.has(no);
    });
    if (!pool.length) { toast('本轮生词已全部背完', 'bad'); return; }

    var batch = sample(pool, STUDY_BATCH);
    var cycle = await studyCycle(batch, '背生词');
    saveRecited(cycle.covered);

    renderResult({
      icon: cycle.cancelled ? 'i-layers' : 'i-check',
      tone: cycle.cancelled ? '' : 'green',
      title: cycle.cancelled ? '背词中断' : '这一批背完了',
      desc: cycle.cancelled ? '已通过的测试结果已经保存，没过的仍在待背池。' : '六步走完，结算以最后一次测试为准。',
      stats: [
        { label: '本批', value: batch.length },
        { label: '背过', value: cycle.covered.size, cls: 'pass' },
        { label: '未过', value: cycle.last.failed, cls: 'fail' }
      ],
      note: '加测 ' + cycle.extra + ' 次。本轮已背 ' + fmtNum(state.recited.size) + ' 词，生词本待背 ' +
        reciteRemain() + ' 词。没过的词不会写入「本轮已背」，下次还会抽到。',
      actions: [
        { href: '#/recite', label: '再背一批', primary: reciteRemain() > 0 },
        { href: '#/reslash', label: '重斩生词' },
        { href: '#/home', label: '回首页' }
      ]
    });
  }

  async function flowReslash() {
    var ids = Array.from(state.unslashed);
    if (!ids.length) { toast('生词本是空的', 'bad'); return; }

    var res = await runTask({
      ids: ids,
      mode: 'screen',
      title: '重斩生词',
      subtitle: '生词本 ' + ids.length + ' 词 · 会的毕业，不会的留级'
    });

    applyScreen(res.passed, res.failed);
    res.failed.forEach(function (no) { state.recited.add(no); });
    touch();

    renderResult({
      icon: 'i-refresh',
      tone: '',
      title: res.cancelled ? '重斩中断' : '重斩完成',
      desc: '已作答的词已经重新归类，未作答的词保持原状。',
      stats: [
        { label: '作答', value: res.answered },
        { label: '毕业', value: res.passed.size, cls: 'pass' },
        { label: '留级', value: res.failed.size, cls: 'fail' }
      ],
      note: '生词本还剩 ' + fmtNum(state.unslashed.size) + ' 词，其中待背 ' + reciteRemain() +
        ' 词。留级的词已计入本轮已背，避免马上又被抽到。',
      actions: [
        { href: '#/recite', label: '去背生词', primary: true },
        { href: '#/reslash', label: '再斩一次' },
        { href: '#/home', label: '回首页' }
      ]
    });
  }

  async function flowResetRecite() {
    if (!state.recited.size) { toast('当前没有背词进度', 'bad'); return; }
    var ok = await confirmDialog({
      title: '重置背词进度？',
      body: '将把 ' + state.recited.size + ' 个已背生词放回待背池，生词本里的 ' +
        state.unslashed.size + ' 个词会重新可背。只影响「背生词」，其它数据不变。',
      confirmText: '重置',
      danger: true
    });
    if (!ok) return;
    state.recited.clear();
    touch();
    toast('背词进度已重置', 'good');
    render();
  }

  async function flowRetest(type, date) {
    var ids = new Set();
    state.records.forEach(function (r) {
      if (r.type === type && r.date === date) r.ids.forEach(function (no) { ids.add(no); });
    });
    var list = Array.from(ids).filter(isNum);
    if (!list.length) { toast('这一天没有可复习的词', 'bad'); return; }

    var res = await runTask({
      ids: list,
      mode: 'test',
      title: '全部复习',
      subtitle: TYPE_NAME[type] + ' · ' + fmtDateCN(date) + ' · ' + list.length + ' 词'
    });

    var src = date + ' ' + nowTime();
    if (res.passed.size) addRecord('retest_pass', Array.from(res.passed), src);
    if (res.failed.size) addRecord('retest_fail', Array.from(res.failed), src);

    renderResult({
      icon: 'i-rotate',
      tone: '',
      title: '重测完成',
      desc: '结果已分别记入「重测通过」和「重测不会」。',
      stats: [
        { label: '测试词数', value: res.total },
        { label: '通过', value: res.passed.size, cls: 'pass' },
        { label: '不会', value: res.failed.size, cls: 'fail' }
      ],
      note: '单词身份和复习排期没有改变。可以点进「重测不会」继续专攻这一天的顽固词。',
      actions: [
        { href: '#/records/' + type + '/' + encodeURIComponent(date), label: '返回当天明细', primary: true },
        { href: '#/records/retest_fail', label: '看重测不会' },
        { href: '#/home', label: '回首页' }
      ]
    });
  }

  async function studyCycle(ids, label) {
    var lib = ids.slice();
    var steps = [
      { mode: 'recite', label: '背诵' },
      { mode: 'recite', label: '背诵' },
      { mode: 'test', label: '测试' },
      { mode: 'recite', label: '背诵' },
      { mode: 'test', label: '测试' },
      { mode: 'test', label: '测试' }
    ];

    var failed = new Set(lib);
    var covered = new Set();
    var last = { passed: 0, failed: lib.length };
    var i;

    for (i = 0; i < steps.length; i++) {
      var res = await runTask({
        ids: lib,
        mode: steps[i].mode,
        title: label + ' · ' + steps[i].label,
        subtitle: '第 ' + (i + 1) + ' / ' + steps.length + ' 步 · 本轮 ' + lib.length + ' 词',
        step: { i: i + 1, total: steps.length }
      });

      if (res.cancelled) {
        return { cancelled: true, covered: covered, last: last, extra: 0, total: lib.length, failIds: Array.from(failed) };
      }
      if (steps[i].mode === 'test') {
        failed = new Set(res.failed);
        covered = new Set(res.passed);
        last = { passed: res.passed.size, failed: res.failed.size };
      }
    }

    var allow = Math.floor(lib.length * FAIL_PERCENT / 100);
    var extra = 0;
    while (failed.size > allow && extra < MAX_EXTRA) {
      extra++;
      var er = await runTask({
        ids: lib,
        mode: 'test',
        title: label + ' · 加测 ' + extra,
        subtitle: '上一轮 ' + failed.size + ' 词没过 · 全批重测 · 允许 ' + allow + ' 词'
      });
      if (er.cancelled) {
        return { cancelled: true, covered: covered, last: last, extra: extra, total: lib.length, failIds: Array.from(failed) };
      }
      failed = new Set(er.failed);
      covered = new Set(er.passed);
      last = { passed: er.passed.size, failed: er.failed.size };
    }

    covered = new Set(lib.filter(function (no) { return !failed.has(no); }));

    return {
      cancelled: false,
      covered: covered,
      last: last,
      extra: extra,
      total: lib.length,
      failIds: Array.from(failed)
    };
  }

  /* ----------------------------- 任务引擎 ----------------------------- */

  function runTask(opts) {
    return new Promise(function (resolve) {
      var task = {
        ids: shuffle(opts.ids),
        mode: opts.mode,
        title: opts.title || '',
        subtitle: opts.subtitle || '',
        step: opts.step || null,
        pageSize: 20,
        idx: 0,
        scrollTop: 0,
        answers: new Map(),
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

  function currentWord() {
    var t = App.task;
    if (!t) return null;
    return WORD_MAP.get(t.ids[t.idx]) || null;
  }

  function speakCurrent() {
    var t = App.task;
    if (!t || !state.settings.autoSpeak) return;
    if (t.spokenIdx === t.idx) return;
    var w = currentWord();
    if (!w) return;
    t.spokenIdx = t.idx;
    speak(w.w);
  }

  function taskPageInfo(t) {
    var size = t.pageSize || 20;
    var pages = Math.max(1, Math.ceil(t.ids.length / size));
    var page = Math.min(pages - 1, Math.max(0, Math.floor(t.idx / size)));
    return { size: size, page: page, pages: pages, start: page * size, end: Math.min(t.ids.length, page * size + size) };
  }

  function taskRowHtml(t, no, i, isRecite) {
    var w = WORD_MAP.get(no) || { w: '', p: '', e: '', imp: false };
    var a = t.answers.get(no);
    var active = i === t.idx;
    var shown = isRecite || !!a || t.revealed.has(no);
    var cls = 'wl-row' + (active ? ' is-active' : '') + (a === 1 ? ' is-pass' : a === 2 ? ' is-fail' : '');
    var status = isRecite
      ? (active ? '<span class="wl-status now">在读</span>' : '<span class="wl-status"></span>')
      : a === 1
        ? '<span class="wl-status pass">会</span>'
        : a === 2
          ? '<span class="wl-status fail">不会</span>'
          : active
            ? '<span class="wl-status now">当前</span>'
            : '<span class="wl-status none">未答</span>';

    return '<div class="' + cls + '" data-task="select" data-idx="' + i + '" role="button" tabindex="-1" aria-current="' + (active ? 'true' : 'false') + '">' +
      '<span class="wl-no">' + pad2(i + 1) + '</span>' +
      '<div class="wl-main">' +
        '<div class="wl-line">' +
          '<span class="wl-word">' + esc(w.w) + '</span>' +
          (w.p ? '<span class="wl-phon">' + esc(w.p) + '</span>' : '') +
          (w.imp ? '<span class="wl-imp">重点</span>' : '') +
        '</div>' +
        '<div class="wl-meaning' + (shown ? '' : ' is-blank') + '">' +
          (shown ? esc(w.e || '（无释义）') : '释义已隐藏') +
        '</div>' +
      '</div>' +
      status +
    '</div>';
  }

  function taskBarInner(t, isRecite) {
    var w = currentWord() || { no: 0, w: '', p: '', e: '' };
    var a = t.answers.get(w.no);
    var shown = isRecite || !!a || t.revealed.has(w.no);
    var actions = '';

    if (isRecite) {
      actions =
        '<button type="button" class="btn btn-ghost btn-sm" data-task="speak">' +
          '<svg class="ic"><use href="#i-sound"></use></svg>朗读</button>' +
        '<button type="button" class="btn btn-primary" data-task="finish">完成背诵</button>';
    } else {
      if (!a) {
        actions += '<button type="button" class="btn btn-ghost btn-sm" data-task="reveal">' +
          (shown ? '隐藏释义' : '显示释义') + '</button>';
      }
      actions +=
        '<button type="button" class="btn btn-pass btn-sm" data-task="grade" data-value="1">' +
          '<svg class="ic"><use href="#i-check"></use></svg>会 <span class="kbd">Y</span></button>' +
        '<button type="button" class="btn btn-fail btn-sm" data-task="grade" data-value="2">' +
          '<svg class="ic"><use href="#i-x"></use></svg>不会 <span class="kbd">N</span></button>';
    }

    return '<div class="task-bar-current">' +
        '<span class="bar-label">当前</span>' +
        '<strong title="' + esc(w.w) + '">' + esc(w.w) + '</strong>' +
        (w.p ? '<span class="bar-phon">' + esc(w.p) + '</span>' : '') +
        (!isRecite
          ? '<button type="button" class="bar-speak" data-task="speak" aria-label="朗读单词" title="朗读">' +
              '<svg class="ic"><use href="#i-sound"></use></svg></button>'
          : '') +
        (a === 1 ? '<span class="bar-flag pass">已答 · 会</span>' : '') +
        (a === 2 ? '<span class="bar-flag fail">已答 · 不会</span>' : '') +
      '</div>' +
      '<div class="task-bar-actions">' + actions + '</div>';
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

  function taskShellHtml(t, isRecite) {
    var rail = '';
    if (t.step) {
      rail = '<div class="task-stepbar" aria-hidden="true">';
      for (var k = 1; k <= t.step.total; k++) {
        rail += '<i class="' + (k < t.step.i ? 'done' : k === t.step.i ? 'now' : '') + '"></i>';
      }
      rail += '</div>';
    }

    var foot = isRecite
      ? '<span><span class="kbd">↑</span> <span class="kbd">↓</span> 选词</span><span><span class="kbd">←</span> <span class="kbd">→</span> 翻页</span><span><span class="kbd">Enter</span> 完成</span><span><span class="kbd">Esc</span> 退出</span>'
      : '<span><span class="kbd">↑</span> <span class="kbd">↓</span> 选词</span><span><span class="kbd">Y</span> 会</span><span><span class="kbd">N</span> 不会</span><span><span class="kbd">空格</span> 释义</span><span><span class="kbd">←</span> <span class="kbd">→</span> 翻页</span><span><span class="kbd">Esc</span> 退出</span>';

    return '<div class="task-layer" role="dialog" aria-modal="true" aria-label="' + esc(t.title) + '">' +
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
    var info = taskPageInfo(t);
    var allDone = t.answers.size === total;
    var layer = document.getElementById('task-layer');

    if (!layer || !layer.querySelector('.task-layer')) {
      if (layer) layer.remove();
      layer = document.createElement('div');
      layer.id = 'task-layer';
      layer.innerHTML = taskShellHtml(t, isRecite);
      document.body.appendChild(layer);
    }

    var scrollEl = layer.querySelector('.task-scroll');
    var keepScroll = scrollEl ? scrollEl.scrollTop : (t.scrollTop || 0);

    var rows = '';
    for (var i = info.start; i < info.end; i++) {
      var no = t.ids[i];
      if (isRecite) t.seen.add(no);
      rows += taskRowHtml(t, no, i, isRecite);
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
        (t.step ? ' · 第 ' + t.step.i + '/' + t.step.total + ' 步' : '');
    }
    var metaRight = layer.querySelector('.task-meta-right');
    if (metaRight) metaRight.innerHTML = pagerHtml(info, isRecite, allDone);

    var barEl = layer.querySelector('.task-bar');
    if (barEl) barEl.innerHTML = taskBarInner(t, isRecite);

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

    speakCurrent();
  }

  function sheetHtml(t) {
    var cells = t.ids.map(function (no, i) {
      var a = t.answers.get(no);
      var cls = a === 1 ? 'pass' : a === 2 ? 'fail' : (i === t.idx ? 'now' : '');
      var w = WORD_MAP.get(no);
      return '<button type="button" class="sheet-cell ' + cls + '" data-task="jump" data-idx="' + i + '" aria-label="第 ' +
        (i + 1) + ' 个词' + (w ? '：' + esc(w.w) : '') + '">' + (i + 1) + '</button>';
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
            '<span><i style="background:rgba(90,196,140,.6)"></i>会</span>' +
            '<span><i style="background:rgba(226,112,126,.6)"></i>不会</span>' +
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
    if (!t) return;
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

  function gradeTask(value) {
    var t = App.task;
    if (!t || t.mode === 'recite' || t.lock) return;
    var no = t.ids[t.idx];
    t.answers.set(no, value);
    t.revealed.add(no);
    t.lock = true;
    paintTask();

    /* 在用户手势内预读下一个词：老旧浏览器 / iOS 对自动朗读限制更严 */
    var nextIdx = nextUnansweredInPage(t, t.idx);
    if (nextIdx !== -1 && state.settings.autoSpeak) {
      t.spokenIdx = nextIdx;
      var nw = WORD_MAP.get(t.ids[nextIdx]);
      if (nw) speak(nw.w);
    }

    clearTimeout(t.timer);
    t.timer = setTimeout(function () {
      t.lock = false;
      var next = nextUnansweredInPage(t, t.idx);
      if (next !== -1) t.idx = next;
      paintTask();

      if (t.answers.size === t.ids.length && !t.warnedAll) {
        t.warnedAll = true;
        toast('全部作答完毕，点「完成」结束', 'good');
      } else if (next === -1) {
        toast('本页已答完，点「下一页」继续', 'good');
      }
    }, 190);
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
      body: '已经作答 ' + t.answers.size + ' / ' + t.ids.length + ' 个词。退出后本轮不再继续，已作答的结果会保留并结算。',
      confirmText: '退出并保留',
      danger: true
    });
    if (ok) endTask(true);
  }

  /* ----------------------------- 备份 / 导入 ----------------------------- */

  function backupJSON() {
    return JSON.stringify({
      app: '3500words',
      version: 1,
      exportedAt: new Date().toISOString(),
      slashed: Array.from(state.slashed),
      unslashed: Array.from(state.unslashed),
      recited: Array.from(state.recited),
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

  function backupSummary(d) {
    return '已斩 ' + d.slashed.length + ' 词 · 生词本 ' + d.unslashed.length + ' 词 · 本轮已背 ' +
      (Array.isArray(d.recited) ? d.recited.length : 0) + ' 词 · 记录 ' +
      (Array.isArray(d.records) ? d.records.length : 0) + ' 条';
  }

  function applyBackupData(d) {
    var s = (d.settings && typeof d.settings === 'object') ? d.settings : {};
    state.slashed = new Set(d.slashed.filter(isNum));
    state.unslashed = new Set(d.unslashed.filter(isNum));
    state.recited = new Set((Array.isArray(d.recited) ? d.recited : []).filter(isNum));
    state.records = (Array.isArray(d.records) ? d.records : []).map(normalizeRecord).filter(Boolean).sort(cmpAsc);
    state.settings = Object.assign(defaultSettings(), s);
    var rate = Number(state.settings.rate);
    state.settings.rate = (rate >= 0.5 && rate <= 2) ? rate : 1;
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
      body: '将覆盖当前进度：' + esc(backupSummary(d)) + '。',
      confirmText: '覆盖导入',
      danger: true
    });
    if (!ok) return;

    applyBackupData(d);
    toast('备份已导入', 'good');
    finishImport();
  }

  function openPasteImport() {
    var root = $('#modal-root');
    root.innerHTML =
      '<div class="modal-backdrop">' +
        '<div class="modal modal-wide" role="dialog" aria-modal="true" aria-labelledby="paste-title">' +
          '<h2 id="paste-title">粘贴导入存档</h2>' +
          '<p>把之前「复制存档」得到的 JSON 粘贴到下面。导入会覆盖当前全部进度，建议先复制一份当前存档。</p>' +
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
        toast('存档已导入', 'good');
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
      setHint('将覆盖当前进度：' + backupSummary(d) + '。再点一次「确认覆盖」。', 'is-bad');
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
        }).catch(function () { /* 自动读取失败时留给手动粘贴 */ });
      }
    }, 60);
  }

  async function resetSeed() {
    var ok = await confirmDialog({
      title: '恢复初始进度？',
      body: '会用原 C++ 版存档覆盖当前进度：已斩 ' + (SEED.slashed || []).length +
        ' 词、生词本 ' + (SEED.unslashed || []).length + ' 词，并恢复初始记录。',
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
      body: '将删除全部已斩、生词本、背诵进度和学习记录，且无法撤销。建议先导出备份。',
      confirmText: '确认清空',
      danger: true
    });
    if (!ok) return;
    state.slashed.clear();
    state.unslashed.clear();
    state.recited.clear();
    state.records = [];
    state.settings = defaultSettings();
    touch();
    toast('所有进度已清空', 'good');
    location.hash = '#/home';
    render();
  }

  /* ----------------------------- 事件绑定 ----------------------------- */

  function handleTaskAction(act, el, e) {
    var t = App.task;
    if (!t) return;

    if (act === 'exit') { requestExitTask(); return; }
    if (act === 'list') { t.listOpen = true; paintTask(); return; }
    if (act === 'close-list') { t.listOpen = false; paintTask(); return; }
    if (act === 'jump') { jumpTask(el.getAttribute('data-idx')); return; }
    if (act === 'speak') {
      var w = currentWord();
      if (w) {
        speak(w.w).then(function (r) {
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
    if (act === 'finish') { tryFinishTask(); return; }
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
        handleTaskAction(taskEl.getAttribute('data-task'), taskEl, e);
        return;
      }

      var actionEl = e.target.closest ? e.target.closest('[data-action]') : null;
      if (!actionEl) return;
      var act = actionEl.getAttribute('data-action');

      switch (act) {
        case 'flow-learn': flowLearn(); break;
        case 'flow-review': flowReview(); break;
        case 'flow-slash': flowSlash(); break;
        case 'flow-recite': flowRecite(); break;
        case 'flow-reslash': flowReslash(); break;
        case 'reset-recite': flowResetRecite(); break;
        case 'retest': flowRetest(actionEl.getAttribute('data-type'), actionEl.getAttribute('data-date')); break;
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
        case 'toggle-voice':
          state.settings.voice = !state.settings.voice;
          if (!state.settings.voice) stopSpeech();
          touch();
          viewSettings();
          toast(state.settings.voice ? '语音已开启' : '语音已关闭', 'good');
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
          toast('备份已导出', 'good');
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
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        var onButton = e.target && e.target.closest && e.target.closest('button');
        if (onButton && (e.key === ' ' || e.key === 'Enter')) return;

        if (e.key === 'Escape') {
          e.preventDefault();
          if (t.listOpen) { t.listOpen = false; paintTask(); }
          else requestExitTask();
          return;
        }
        if (t.listOpen) return;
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

    window.addEventListener('hashchange', function () {
      if (App.task) {
        if (App.lockHash) history.replaceState(null, '', App.lockHash);
        toast('请先完成或退出当前任务', 'bad');
        return;
      }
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
    if (!TOTAL) {
      $('#view').innerHTML =
        '<div class="empty"><div class="empty-ico"><svg class="ic"><use href="#i-x"></use></svg></div>' +
        '<h2>词库加载失败</h2><p>请确认 data/words.js 与 index.html 在同一个站点目录下，并且文件没有损坏。</p></div>';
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

  /* 便于调试：控制台可查看当前状态 */
  window.__vocab = {
    state: state,
    arrange: arrange,
    words: WORDS,
    render: render,
    speech: speech,
    speechStatus: speechStatus,
    speak: speak
  };
})();

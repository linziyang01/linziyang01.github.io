/* ============================================================
   词书配置（可自由增删；每本书都可以同时包含单词与词组）
   ------------------------------------------------------------
   - words:   true → 包含 data/words.js 的全部单词（编号 1..N）
   - phrases: true → 包含 data/phrases.js 的全部词组组
              也可以是组 id 数组（如 [10001, 10002]）或内联词组对象
              每个词组组用 "bound" 决定：
                bound: true  → 整组捆绑成 1 条（组内逐词组测试，整组结算）
                bound: false → 不捆绑，每个词组各自 1 条
   - wordBanks: 引用 data/book_*.js 里的外部词库（window.BOOK_WORD_BANKS[key]），
               每条按独立单词处理（不捆绑）；可写 ["prep"] 或 [{ key: "prep", idBase: 40001 }]
               用 idBase 固定编号区间，避免以后加词书时编号错位
   - items:   额外自定义条目（可同时写单词和词组）：
        单词：["word", "音标", "释义", 重点?]
        词组：{ "title": "look 相关词组", "bound": true, "phrases": [["look after","","照顾"], ...] }
   - unit:    界面量词，如 "词" / "组" / "条"（默认 "条"）
   - 同一本书里「单词 + 捆绑词组 + 不捆绑词组」可以同时出现；
     每次背生词按「条」抽，捆绑组算 1 条，共 20 条。
   ============================================================ */
window.BOOK_CONFIG = [
  {
    id: 'main', name: '3500 词', short: '3500 词',
    desc: '3,824 个课标单词', unit: '词',
    words: true, phrases: false
  },
  {
    id: 'phrases', name: '常用词组', short: '常用词组',
    desc: '29 组相似词组，可捆绑可拆开', unit: '组',
    words: false, phrases: true
  },
  {
    id: 'prep', name: '介词搭配', short: '介词搭配',
    desc: '203 条介词搭配，全部不捆绑、按单词处理', unit: '条',
    words: false, phrases: false,
    wordBanks: [{ key: 'prep', idBase: 40001 }]
  },
  {
    id: 'linda', name: 'Linda 词汇', short: 'Linda',
    desc: '650 条 Linda 词汇，全部不捆绑、按单词处理', unit: '条',
    words: false, phrases: false,
    wordBanks: [{ key: 'linda', idBase: 41001 }]
  }
];

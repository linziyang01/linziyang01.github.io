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
        词组：{ "id": 20001, "title": "look 相关词组", "bound": true, "phrases": [["look after","","照顾"], ...] }
              带 id 时按该编号固定登记（捆绑组 1 组 = 1 条）；外部数据文件可用
              data/book_groups.js 的 window.BOOK_GROUPS[键]（本项目的「动词搭配」词书即如此）
   - unit:    界面量词，如 "词" / "组" / "条"（默认 "条"）
   - 同一本书里「单词 + 捆绑词组 + 不捆绑词组」可以同时出现；
     每次背生词按「小条」累计凑满 20：普通词 / 不捆绑词组算 1 条，捆绑组按组内短语数累加，
     达到或超过 20 就停止，不再加入下一组（最后一组可以超过 20）。
   ============================================================ */
window.BOOK_CONFIG = [
  {
    id: 'main', name: '3500 词', short: '3500 词',
    desc: '3,824 个课标单词', unit: '词',
    words: true, phrases: false
  },
  {
    id: 'prep', name: '介词搭配', short: '介词搭配',
    desc: '203 条介词搭配，全部不捆绑、按单词处理', unit: '条',
    words: false, phrases: false,
    wordBanks: [{ key: 'prep', idBase: 40001 }]
  },
  {
    id: 'linda', name: 'Linda 词汇', short: 'Linda',
    desc: '679 条 Linda 词汇，全部不捆绑、按单词处理', unit: '条',
    words: false, phrases: false,
    wordBanks: [{ key: 'linda', idBase: 41001 }]
  },
  {
    id: 'verbprep', name: '动词搭配与介词短语', short: '动词搭配',
    desc: '31 组动词固定搭配 + 17 组介词短语，按核心词捆绑成组', unit: '组',
    words: false, phrases: false,
    items: (window.BOOK_GROUPS && window.BOOK_GROUPS.verbprep) || []
  },
  {
    id: 'exam', name: '易错短语', short: '易错短语',
    desc: '229 条高考英语易错短语，全部不捆绑、按单词处理', unit: '条',
    words: false, phrases: false,
    wordBanks: [{ key: 'exam', idBase: 42001 }]
  },
  {
    id: 'cet6', name: '六级词汇', short: '六级',
    desc: '大学英语六级词汇乱序版剔除 3500 重叠词，共 1,596 词', unit: '词',
    words: false, phrases: false,
    wordBanks: [{ key: 'cet6', idBase: 43001 }]
  }
];

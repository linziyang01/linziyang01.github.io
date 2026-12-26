# 3500 词计划 · 静态网页版

`main.cpp` 的网页移植：**斩词、单词新学、复习、背生词、重斩生词、学习记录、导出生词**。
纯静态、无后端，进度保存在浏览器 `localStorage`，可以直接部署到 GitHub Pages。
核心功能离线可用；系统语音缺失时会自动使用可关闭的在线发音。

- 词库：3,824 词（含音标、释义、重点标记）
- 首次打开自动载入原 C++ 版存档：已斩 1,463 / 生词本 380 / 10 条学习记录
- 手机、平板、桌面自适应；任务页每屏 20 词，答过的释义保持可见
- 支持键盘操作与浏览器语音朗读

---

## 1. 本地打开

两种方式都可以，不需要安装任何依赖：

```bash
# 方式一：直接双击 index.html（词库以 JS 内置，file:// 也能运行）

# 方式二：起一个本地静态服务器
python -m http.server 8000 --directory applicant
# 打开 http://localhost:8000/
```

> 不要用 VS Code 的 Live Server 打开到上层目录，否则相对路径会找不到资源。
> 站点根目录就是 `applicant/`。

## 2. 部署到 GitHub Pages

**线上地址：<https://linziyang01.github.io/>**

本地 `applicant/` 目录对应 `linziyang01.github.io` 仓库的**根目录**。
改完直接提交推送，GitHub Pages 会自动重新发布：

```bash
cd applicant
git add -A
git commit -m "update site"
git push
```

远程地址：`ssh://git@ssh.github.com:443/linziyang01/linziyang01.github.io.git`
（本机 22 端口不可用，SSH 走 443。）

首次换机器部署：

```bash
cd applicant
git init -b main
git remote add origin ssh://git@ssh.github.com:443/linziyang01/linziyang01.github.io.git
git add -A
git commit -m "feat: 3500 词计划静态网页版"
git push -u origin main
```

推送后在仓库 **Settings → Pages** 确认：**Source = Deploy from a branch**，
**Branch = main**，目录选 **/(root)**。

> 这是「用户主页仓库」，站点必须从仓库根目录发布，所以 `index.html` 不能再套一层 `applicant/`。
> 如果以后要把站点放进别的项目仓库的子目录，可以在那个仓库用 GitHub Actions 上传 `applicant/`，
> 并把那个仓库 Pages 的 Source 改成 **GitHub Actions**。

### 自定义域名 / 子路径

所有资源都使用相对路径（`css/app.css`、`js/app.js`、`data/words.js`），
放在 `https://example.com/anything/` 下也能正常工作，不需要改配置。

## 3. 目录结构

```
applicant/
├── index.html              # 页面骨架、导航、图标 sprite
├── 404.html                # 找不到页面时的兜底页
├── favicon.svg             # 站点图标
├── manifest.webmanifest    # 添加到主屏幕用的 Web App Manifest
├── .nojekyll               # 让 GitHub Pages 跳过 Jekyll
├── css/
│   └── app.css             # 全部样式（深色主题 + 响应式）
├── js/
│   └── app.js              # 路由、状态、任务引擎、记录、导入导出
├── data/
│   ├── words.js            # 3,824 词：["单词","音标","释义",重点标记]
│   └── seed.js             # 首次打开的初始进度（来自原 C++ 存档）
└── README.md
```

## 4. 功能对照（main.cpp → 网页）

| 原菜单 | 网页入口 | 说明 |
| --- | --- | --- |
| 复习单词 | 首页 / 复习单词 | 按 1/2/3/5/7/9/12/14/17/21 天排期 |
| 单词新学 | 单词新学 | 抽 100 词初筛，取 20 词走六步 |
| 查询记录 | 学习记录 | 类型 → 日期 → 明细，可整天重测 |
| 斩！ | 斩！ | 批量初筛，只分类不背 |
| 背生词 | 背生词 | 生词本抽 20 词，六步循环 |
| 重斩生词 | 重斩生词 | 会的毕业，不会的留级 |
| 重置背词 | 背生词页 / 设置 | 把本轮已背放回待背池 |
| 导出生词 | 导出生词 | 下载 `export.txt` / `export_dic.txt` |
| 保存并退出 | 自动保存 | 每次操作即时写入 localStorage |

### 背诵六步

`背 → 背 → 测 → 背 → 测 → 测`，每批 20 词。
最后一次测试没过的词超过 10%（20 词允许 2 个）就全批加测，最多 20 轮；
最终没过的词不写入「本轮已背」，下次还会被抽到。

### 数据文件

学习记录沿用原格式，一行一条：

```
日期 时间 类型 词数 [来源] 编号...
2026-11-29 10:51:25 learn 3 1 4 5
```

类型为 `learn` / `recite` / `retest_pass` / `retest_fail`。
网页用 JSON 存在 `localStorage` 的 `vocab3500.web.v1` 键里。

存档迁移都可以在「设置 → 数据」完成：

- **复制存档到剪贴板**：把全部进度序列化成 JSON 放进系统剪贴板，可直接发到另一台设备；
- **粘贴导入存档**：打开弹窗后会尝试自动读取剪贴板，也可以手动 `Ctrl+V` 粘贴；
  第一次点「导入」只做校验和预览，第二次点「确认覆盖」才会真正写入；
- **导出 / 从文件导入**：离线备份用的 `.json` 文件，和剪贴板内容是同一份格式。

## 5. 与 C++ 版的差异

- **交互**：控制台的分页 + 方向键，改成一页 20 词的列表（单词 / 音标 / 释义 / 状态），
  答过的词释义留在行内，不再翻一个词就丢掉上一个词的释义；同时保留 `y/n/空格/方向键/Esc` 快捷键。
  任务外壳常驻、只更新列表，点下一个词时不会整屏重建闪烁。
- **语音**：原版调用 Windows SAPI，网页优先用浏览器 Web Speech API；
  没有系统语音、调用失败或长时间不发声时，自动改用在线 MP3。详见下面的「朗读兼容性」。
- **复习排期**：每个词只认**最新一条** `learn` 记录。这样复习通过后当天就会重新排期，
  不会因为旧记录仍然到期而反复出现；没通过的词沿用旧日期，继续留在待复习池。
- **结算保存**：六步中途退出时，会把最近一次测试通过的词记入背诵进度，避免白背。
- **记录**：仍按「类型 → 日期 → 明细」查看，重测结果写入 `retest_pass` / `retest_fail`，不改单词身份。

### 朗读兼容性

- 系统语音优先：支持 `speechSynthesis` 和 `webkitSpeechSynthesis`，自动挑英文音色；
  `voiceschanged` 之后会刷新设置页的「当前引擎」。
- 如果浏览器没有系统语音、音色为空、`speak()` 报错或 1 秒内没有真正开始，
  自动改用有道词典音频（`dict.youdao.com/dictvoice`），老浏览器只要支持 `<audio>` 就能读。
- 在线发音需要联网，只把**当前单词**发给有道，不会上传学习进度；
  可以在「设置 → 在线发音备用」关闭，关闭后只用系统语音。
- 「启用语音」是总开关，关闭后卡片切换和底栏朗读按钮都不发声；设置里的「试听」仍可用于诊断。
- iOS / Android 有自动播放限制：翻词时会在点击手势里提前读下一个词；
  如果仍然没有声音，点底栏的喇叭按钮手动朗读。
- 极旧、不支持 ES2017 的浏览器会显示升级提示，不会只留一个白屏。

## 6. 检查清单

- [x] 全部资源使用相对路径，无 `/` 开头的绝对路径
- [x] 词库以 `data/words.js` 形式加载，不依赖 `fetch`，`file://` 直开可用
- [x] 核心功能无 CDN / 外部字体 / 第三方 JS；在线发音备用是唯一可选外链，可关闭
- [x] 移动端 375 / 390 px 无横向溢出，底部 tabbar 不遮挡内容
- [x] `404.html` 兜底，`.nojekyll` 防止 Jekyll 忽略文件
- [x] 刷新后进度不丢（localStorage），支持 JSON 文件备份、剪贴板复制与粘贴导入

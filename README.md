# 词影 · Rime En-Hint

中文 | [English](README_EN.md)

**打中文时，在候选旁静默浮现英文单词；上屏仍是纯中文，100% 离线零延迟。**

一套专为 **Rime 输入法**（特别是雾凇拼音 `rime-ice`）打造的**全平台跨端中英提示 Lua 插件 + 9 套分层词库 + 零后端在线词库打包器**。

- **上屏无打扰**：只在候选词注释区（`comment`）浮现英文，日常聊天上屏仍为纯中文。
- **全平台通吃**：一份 `en_hint_filter.lua` 同时支持 **Android（fcitx5-android）/ Windows（小狼毫）/ macOS（鼠须管）/ iOS（仓输入法）/ Linux（fcitx5-rime）**，兼容 Lua 5.1 / 5.3 / 5.4 / LuaJIT。
- **一键开关**：内置 `en_hint` 开关（状态栏 `英开 / 英关`），桌面端可选 `Ctrl+Shift+E` 秒切。
- **严格防噪音**：对 ECDICT 词源做了词频加权、专有领域屏蔽、脏话拦截与 770+ 条高频/CS 术语精校，告别离谱翻译。
- **在线定制打包**：打开 `docs/index.html`（或部署到 GitHub Pages），勾选考纲、导入个人生词本，浏览器本地一键生成可导入 `.zip`。

---

## 候选栏效果预览

| 你输入的拼音 | 候选栏显示（示例） | 实际上屏 |
| :--- | :--- | :--- |
| `pingguo` | `1. 苹果 apple` | `苹果` |
| `xuexi` | `1. 学习 study` | `学习` |
| `fangqi` | `1. 放弃 abandon` | `放弃` |
| `suanfa` | `1. 算法 algorithm` | `算法` |
| `huancun` | `1. 缓存 cache` | `缓存` |
| `yinsi` | `1. 隐私 privacy` | `隐私` |

支持 4 种样式（`plain` / `[brackets]` / `(parens)` / `· dot`）以及可选音标显示（`apple /'æpl/`）。

---

## 为什么做这个？（与现有方案对比）

| 方案 | Android | iOS | Windows | macOS | Linux | 纯离线 | 考纲分级 | 在线定制 |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `fcitx5-english-hint` | ✗ | ✗ | ✗ | ✗ | ✓ | 部分 | ✗ | ✗ |
| `rime-trans` | 需联网 | 需联网 | 需联网 | 需联网 | 需联网 | ✗ | ✗ | ✗ |
| **词影 · Rime En-Hint** | **✓** | **✓** | **✓** | **✓** | **✓** | **✓** | **9 套** | **✓** |

---

## 9 套分层考纲与垂直词库

全部词库基于 [skywind3000/ECDICT](https://github.com/skywind3000/ECDICT) 与手工精校词表构建，体积轻量、零运行时解析开销：

| 词库 ID | 名称 | 词条数 | Lua 体积 | 补丁 ZIP | 适用人群 |
| :--- | :--- | ---: | ---: | ---: | :--- |
| `zk` | 中考核心 | 4,029 | 131.9 KB | 47.0 KB | 初中生、日常极简提示 |
| `gk` | 高考高频 | 7,030 | 240.5 KB | 86.5 KB | 高中生、基础词汇巩固 |
| `cet4` | 大学四级 | 6,822 | 239.6 KB | 87.0 KB | 四级备考 |
| `cet6` | 大学六级 | 8,174 | 293.6 KB | 107.6 KB | 六级备考、职场进阶 |
| `ky` | 考研英语 | 7,886 | 279.4 KB | 102.0 KB | 考研党高频复现 |
| `ielts_toefl` | 雅思 / 托福 | 11,007 | 400.2 KB | 147.4 KB | 留学党学术与生活词汇 |
| `cs` | 程序员 / AI | 2,457 | 98.1 KB | 39.2 KB | 468 条精校开发/系统/LLM 术语 + 精选计算机词条 |
| `slang` | 地道口语 | 1,236 | 55.6 KB | 26.9 KB | 2024–2026 热门口语、美英活人俚语、游戏/职场/聊天高频表达 |
| `all` | 全量精选 | 11,042 | 393.6 KB | 144.7 KB | 考纲全量 + 牛津 3000 + 柯林斯高频 + 科技精校 |

> **零成本升级**：个人生词可单独放入 `lua/en_hint_user.lua`，优先级高于内置主词典，更新词库时个人词条永不丢失。

---

## 可选插件：BYOK AI 一键查词 & 自动缓存（不重复翻译）

核心 Rime Lua 插件**始终保持 100% 纯离线**。如果你想随时查译未收录的新词、热词并永久存进个人词库，提供两种零后端可选入口（支持 DeepSeek、硅基流动、OpenAI、本地 Ollama 及任意 OpenAI 兼容接口）：

1. **网页端入口**：打开在线打包器 [`docs/index.html`](docs/index.html) →「可选插件 · AI 一键查词并自动缓存」。API Key 仅存本机浏览器 `localStorage`；查询时**优先命中本地缓存（0 次请求）**，仅把新词发给你的 API，结果自动同步进个人生词本供导出 `lua/en_hint_user.lua`。
2. **桌面端命令行脚本（零第三方依赖）**：
   ```bash
   cp tools/ai_config.example.json tools/ai_config.json  # 填入你的 API Key
   python tools/ai_cache_helper.py 乐子 魔怔 低质 --rime-dir "%APPDATA%\Rime"
   python tools/ai_cache_helper.py --list               # 查看已缓存词条
   ```
   已翻译过的词保存在 `tools/ai_cache.json`（已加入 `.gitignore`），下次查询直接秒回，绝不重复消耗额度。

---

## 30 秒快速安装

### 方式一：使用在线词库打包器（推荐）
打开仓库中的 [`docs/index.html`](docs/index.html)（或部署到 GitHub Pages），选择任意考纲组合、导入你的生词本，点击 **「一键下载完整补丁 ZIP」**，按对应平台目录覆盖并 **重新部署** 即可。

### 方式二：直接使用预构建补丁包
前往 `dist/packs/`（或 GitHub Releases）下载对应 `rime-en-hint-patch-<pack>.zip`，将解压出的 `lua/` 与 `*.custom.yaml` 合并到你的 Rime 用户目录并重新部署：

- **Android（fcitx5-android）**：`/sdcard/Android/data/org.fcitx.fcitx5.android/files/data/rime/`（放好文件后，在键盘工具栏右上角 `...` 状态区域或 `Fcitx5 → 附加组件 → 中州韵` 中点击「重新部署」）
- **Windows（小狼毫）**：`%APPDATA%\Rime\`
- **macOS（鼠须管）**：`~/Library/Rime/`
- **iOS（仓输入法）**：`我的 iPhone / 仓输入法 / Rime /`
- **Linux（fcitx5-rime）**：`~/.local/share/fcitx5/rime/`

完整排查与双拼 / 九键 / 离线语音搭配指南见 [docs/PLATFORMS.md](docs/PLATFORMS.md)。

### 方式三：让你的 AI 助手一键帮你装电脑端
Windows / macOS 用户也可以把下面这段话直接发给你的 AI 编码助手（如 Cursor / Trae / Antigravity 等）：
```text
请帮我把 rime-en-hint 补丁安装到本机 Rime 用户目录（Windows 为 %APPDATA%\Rime，macOS 为 ~/Library/Rime）：
1. 把我下载的补丁 ZIP 中的 lua/ 合并进用户目录/lua/；
2. 检查我当前使用的方案补丁（如 rime_ice.custom.yaml 或 double_pinyin_flypy.custom.yaml），若已有自定义文件则追加 patch 条目，不要直接覆盖；
3. 完成后提醒我点击「重新部署」并用 pingguo、fangqi 验证英文提示。
```

---

## YAML 配置项说明

在你的 `rime_ice.custom.yaml`（或任意双拼 `*.custom.yaml`）中可按需调整：

```yaml
patch:
  "switches/@next":
    name: en_hint
    states: [ 英关, 英开 ]
    reset: 1
  "engine/filters/@before last": lua_filter@*en_hint_filter
  en_hint:
    min_chars: 2          # 最短触发字数（设为 1 可给单字加提示）
    max_chars: 6          # 最长触发字数（避免给长句加注释）
    max_candidates: 8     # 每页最多注释前 N 个候选（0 为不限）
    show_phonetic: false  # 是否显示音标（开启后如：apple /'æpl/）
    format: plain         # plain | brackets | parens | dot
    separator: " · "      # 已有注释时的拼接分隔符
```

需要记住开关状态或使用桌面端 `Ctrl+Shift+E` 秒切，请参考 [patches/default.custom.yaml](patches/default.custom.yaml)。

---

## 从源码自行构建与测试

```bash
# 1. 构建全部 9 套词库、在线打包器数据及补丁 ZIP
python scripts/build_packs.py --ecdict /path/to/ecdict-sqlite-28.zip

# 可选：同时打包 Android fcitx5-android 完整即用包（含雾凇拼音底座）
python scripts/build_packs.py --ecdict /path/to/ecdict-sqlite-28.zip --rime-ice /path/to/rime-ice-main.zip --bundle-rime-ice

# 2. 运行词库质量、防噪音、Lua 语法与 ZIP 校验
python tests/test_quality.py

# 3. 运行前端打包器 JS 语法与跨语言 ZIP 往返校验
node tests/test_web_zip.mjs
```

---

## 致谢

- [iDvel/rime-ice](https://github.com/iDvel/rime-ice)（雾凇拼音）
- [skywind3000/ECDICT](https://github.com/skywind3000/ECDICT)（英汉词典开源数据库）
- [fcitx5-android](https://github.com/fcitx5-android/fcitx5-android) / [librime-lua](https://github.com/hchunhui/librime-lua)

## 开源协议

[MIT License](LICENSE) © 2026 代子胡 · 逐光工作室 (Uranus)

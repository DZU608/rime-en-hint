# 五端安装与排障指南

本文覆盖 **Android / Windows / macOS / iOS / Linux** 五个平台的安装步骤、全拼/双拼/九键补丁搭配，以及常见部署问题。

---

## 1. Android（fcitx5-android + Rime 插件）

- **用户目录**：`/sdcard/Android/data/org.fcitx.fcitx5.android/files/data/rime/`
- **推荐步骤**：
  1. 安装 `fcitx5-android` 主程序与官方 `Rime` 插件（arm64-v8a）。
  2. 如果尚未部署雾凇拼音，先导入完整版 `rime-ice-en-hint-android-all.zip`；如果已有雾凇拼音，直接合并补丁 ZIP（`lua/` 与 `*.custom.yaml`）。
  3. 切出 Fcitx5 中州韵键盘，点击顶部工具栏右上角 **`...`（更多 / 状态区域）→ 重新部署**（或在 **Fcitx5 → 附加组件 → 中州韵** 中操作；注：「插件 → Rime」仅展示插件版本与开源许可）。
  4. 可选：搭配开源离线语音插件 **SenseVoice**，即可获得零广告、纯离线、中英提示 + 离线语音的极简输入法组合。
- **注意**：打成 `.zip` 导入时，文件必须**直接位于压缩包根目录**（不要多包一层文件夹）。在线打包器和 `dist/packs/` 生成的 ZIP 均已按此规范直铺。

## 2. Windows（小狼毫 Weasel）

- **用户目录**：`%APPDATA%\Rime\`（右键任务栏「中」图标 → 用户文件夹）
- **步骤**：
  1. 将补丁包中的 `lua/` 与对应 `*.custom.yaml` 合并到用户文件夹。
  2. 右键状态栏图标 → **重新部署**。
  3. 按 `F4` 或 `` Ctrl+` `` 即可在方案选单看到 `英开 / 英关`。
  4. 若需要 `Ctrl+Shift+E` 秒切，合并 `patches/default.custom.yaml`（如果希望记住开关状态，同时删掉方案补丁中的 `reset: 1`）。

## 3. macOS（鼠须管 Squirrel）

- **用户目录**：`~/Library/Rime/`
- **步骤**：
  1. Finder 按 `Cmd+Shift+G` 进入 `~/Library/Rime/`。
  2. 合并补丁包中的 `lua/` 与 `*.custom.yaml`。
  3. 点击右上角输入法菜单 → **重新部署**。

## 4. iOS（仓输入法 Hamster / 元书输入法）

- **用户目录**：`我的 iPhone / 仓输入法 / Rime /`
- **步骤**：
  1. 打开系统「文件」App，将 `lua/` 与 `*.custom.yaml`（九键用户请包含 `t9.custom.yaml`）拷贝至上述目录。
  2. 返回仓输入法 App → **重新部署**。

## 5. Linux（fcitx5-rime / ibus-rime）

- **用户目录**：
  - `fcitx5-rime`：`~/.local/share/fcitx5/rime/`
  - `ibus-rime`：`~/.config/ibus/rime/`
- **步骤**：合并文件后点击托盘图标「重新部署」即可。确认你的发行版包已编译启用 `librime-lua`。

---

## 常见问题（FAQ）

1. **部署后没看到英文提示？**
   - 检查是否合并了**你当前正在使用的方案**对应的补丁（例如小鹤双拼需 `double_pinyin_flypy.custom.yaml`，不是只有 `rime_ice.custom.yaml`）。
   - 检查方案选单中 `en_hint` 是否处于 `英开`。
   - 检查 `lua/en_hint_filter.lua` 与 `lua/en_hint_dict.lua` 是否位于 `用户目录/lua/` 下。
2. **已有自己的 `rime_ice.custom.yaml` 怎么合并？**
   - 不要直接覆盖，只需把下面内容追加到 `patch:` 下面：
     ```yaml
     "switches/@next":
       name: en_hint
       states: [ 英关, 英开 ]
       reset: 1
     "engine/filters/@before last": lua_filter@*en_hint_filter
     ```
3. **会不会拖慢打字速度或增加耗电？**
   - 不会。词典为纯 Lua 哈希表，`O(1)` 查表，默认仅注释每页前 8 个候选、跳过单字与长句。`all` 全量精选包也仅 ~394 KB，手机端零感知。
4. **怎么在不丢个人词条的前提下更新官方词库？**
   - 把自己的词条放入 `lua/en_hint_user.lua`（在线打包器默认就是这个模式）。升级时只替换 `lua/en_hint_dict.lua` 即可。

/* 词影 · Rime En-Hint Online Pack Builder
 * Pure vanilla JS, zero external dependencies, works on HTTPS and file:// alike.
 */
(function () {
  "use strict";

  const SCHEMAS = [
    { id: "rime_ice", label: "雾凇全拼", defaultOn: true },
    { id: "double_pinyin_flypy", label: "小鹤双拼", defaultOn: true },
    { id: "double_pinyin", label: "自然码双拼", defaultOn: false },
    { id: "double_pinyin_mspy", label: "微软双拼", defaultOn: false },
    { id: "double_pinyin_sogou", label: "搜狗双拼", defaultOn: false },
    { id: "double_pinyin_abc", label: "智能 ABC 双拼", defaultOn: false },
    { id: "double_pinyin_ziguang", label: "紫光双拼", defaultOn: false },
    { id: "double_pinyin_jiajia", label: "拼音加加双拼", defaultOn: false },
    { id: "t9", label: "中文九键 (t9)", defaultOn: false },
  ];

  const GUIDE_DATA = {
    android: {
      title: "Android（fcitx5-android + Rime 插件）",
      path: "/sdcard/Android/data/org.fcitx.fcitx5.android/files/data/rime/",
      steps: [
        "确保已安装 fcitx5-android 与官方 Rime 插件，并导入过雾凇拼音（rime-ice）。",
        "点击上方「一键下载完整补丁 ZIP」，文件根目录直铺 lua/ 与 *.custom.yaml，无多余外层文件夹。",
        "通过 MT 管理器或电脑 USB（adb push）将补丁内的 lua/ 与 *.custom.yaml 合并到下方目录（注：Fcitx5「插件 → Rime」仅显示插件信息与开源许可）。",
        "任意输入框切出 Fcitx5 中州韵键盘 → 点顶部工具栏右上角「...（更多 / 状态区域）」→ 点「重新部署」（或在 Fcitx5 → 附加组件 → 中州韵 中操作），即可生效。",
        "提示：可搭配开源的 SenseVoice 插件实现纯离线语音输入。",
      ],
    },
    windows: {
      title: "Windows（小狼毫 Weasel）",
      path: "%APPDATA%\\Rime\\",
      steps: [
        "右键任务栏右下角「中 / Ａ」图标 → 点击「用户文件夹」。",
        "将下载的补丁 ZIP 解压后的全部文件直接合并/覆盖到用户文件夹。",
        "右键「中 / Ａ」图标 → 点击「重新部署」。",
        "按 F4 呼出方案选单即可看到「英开 / 英关」开关；若勾选了快捷键补丁，按 Ctrl+Shift+E 可一键切换。",
      ],
    },
    macos: {
      title: "macOS（鼠须管 Squirrel）",
      path: "~/Library/Rime/",
      steps: [
        "打开 Finder，按 Cmd+Shift+G 输入下方路径直达用户配置目录。",
        "将下载的补丁 ZIP 内容合并进去（保留原有的 build/ 等目录即可）。",
        "点击右上角输入法菜单中的「重新部署」。",
        "按 F4 或 Control+` 打开选单切换「英开 / 英关」，或使用 Ctrl+Shift+E。",
      ],
    },
    ios: {
      title: "iOS（仓输入法 Hamster / 元书输入法）",
      path: "我的 iPhone / 仓输入法 / Rime /",
      steps: [
        "在 iOS 自带「文件」App 中打开 仓输入法 → Rime 目录。",
        "将补丁 ZIP 中的 lua/ 和 *.custom.yaml 解压并合并进去。",
        "切回仓输入法 App，点击「重新部署」。",
        "在键盘方案菜单中可随时切换「英开 / 英关」。",
      ],
    },
    linux: {
      title: "Linux（fcitx5-rime / ibus-rime）",
      path: "~/.local/share/fcitx5/rime/   （ibus-rime 为 ~/.config/ibus/rime/）",
      steps: [
        "将补丁 ZIP 中的 lua/ 与 *.custom.yaml 解压覆盖到下方目录。",
        "执行部署命令或点击托盘图标「重新部署」。",
        "确保系统安装的是带 librime-lua 支持的 fcitx5-rime（Arch/Ubuntu 24.04+/Fedora 均默认支持）。",
      ],
    },
  };

  // Pack merge order: base/all first, exam packs next, specialized packs (cs/slang) last so they win conflicts.
  const PACK_PRIORITY = ["all", "zk", "gk", "cet4", "cet6", "ky", "ielts_toefl", "cs", "slang"];

  function safeStorageGet(key, fallback) {
    try {
      const val = localStorage.getItem(key);
      return val === null ? fallback : val;
    } catch (_) {
      return fallback;
    }
  }

  function safeStorageSet(key, val) {
    try {
      localStorage.setItem(key, val);
    } catch (_) {
      // Ignore storage errors in restricted privacy/iframe contexts
    }
  }

  function orderSelectedPacks(selectedSet) {
    const ids = Array.from(selectedSet);
    return ids.sort((a, b) => {
      const ia = PACK_PRIORITY.indexOf(a);
      const ib = PACK_PRIORITY.indexOf(b);
      return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
    });
  }

  const AI_CFG_KEY = "rime_en_hint_ai_cfg_v1";
  const AI_CACHE_KEY = "rime_en_hint_ai_cache_v1";
  const AI_PRESETS = {
    deepseek: { baseUrl: "https://api.deepseek.com/v1", model: "deepseek-chat" },
    siliconflow: { baseUrl: "https://api.siliconflow.cn/v1", model: "Qwen/Qwen2.5-7B-Instruct" },
    openai: { baseUrl: "https://api.openai.com/v1", model: "gpt-4o-mini" },
    ollama: { baseUrl: "http://localhost:11434/v1", model: "qwen2.5:7b" },
  };
  const AI_SYSTEM_PROMPT =
    "You are a concise Chinese-to-English vocabulary assistant for an input method candidate bar. " +
    "For each Chinese word or slang term given, return a JSON array ONLY (no extra prose) where each item has: " +
    '{"zh":"原中文","en":"most natural concise English word or 2-3 word phrase","phonetic":"IPA without slashes","meaning":"concise Chinese meaning/usage note under 20 chars"}. ' +
    "Prefer authentic everyday/modern spoken English when translating slang.";

  const state = {
    theme: safeStorageGet("rime_en_hint_theme", "vercel-silver"),
    skin: "android",
    hintOn: true,
    selectedPacks: new Set(["all"]),
    selectedSchemas: new Set(SCHEMAS.filter((s) => s.defaultOn).map((s) => s.id)),
    loadedPacks: {},
    loadingPromises: {},
    mergedMap: new Map(), // zh -> { en, ph, source }
    userEntries: [],      // [{ zh, en, ph }]
    userMap: new Map(),   // zh -> { en, ph }
    mergedList: [],       // sorted array for search explorer
    manifest: window.__RIME_EN_HINT_MANIFEST__ || [],
    templates: window.__RIME_EN_HINT_TEMPLATES__ || { luaFilter: "", installTxt: "" },
    aiCache: {},
  };

  const $ = (id) => document.getElementById(id);

  function showToast(msg) {
    const el = $("toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => el.classList.remove("show"), 2200);
  }

  function applyTheme(theme) {
    state.theme = theme;
    document.documentElement.setAttribute("data-theme", theme);
    safeStorageSet("rime_en_hint_theme", theme);
    document.querySelectorAll("[data-theme-btn]").forEach((btn) => {
      btn.setAttribute("aria-pressed", String(btn.dataset.themeBtn === theme));
    });
  }

  function utf8CharCount(s) {
    return Array.from(String(s || "")).length;
  }

  function hasAsciiAlnum(s) {
    return /[A-Za-z0-9]/.test(String(s || ""));
  }

  function formatHint(word, phonetic, showPhonetic, fmt) {
    const body = (showPhonetic && phonetic) ? `${word} /${phonetic}/` : word;
    if (fmt === "brackets") return `[${body}]`;
    if (fmt === "parens") return `(${body})`;
    if (fmt === "dot") return `· ${body}`;
    return body;
  }

  function escapeLuaStr(s) {
    return String(s)
      .replace(/\\/g, "\\\\")
      .replace(/"/g, '\\"')
      .replace(/\r/g, "")
      .replace(/\n/g, "")
      .replace(/\t/g, "\\t");
  }

  function buildLuaDict(entries, title) {
    const lines = [
      `-- 词影 · Rime En-Hint Dictionary: ${title}`,
      `-- Total entries: ${entries.length}`,
      '-- Format: ["中文"] = "english" or "english\\tphonetic"',
      "return {",
    ];
    for (const [zh, en, ph] of entries) {
      const val = ph ? `${en}\t${ph}` : en;
      lines.push(`  ["${escapeLuaStr(zh)}"] = "${escapeLuaStr(val)}",`);
    }
    lines.push("}", "");
    return lines.join("\n");
  }

  function loadPack(packId) {
    if (state.loadedPacks[packId]) {
      return Promise.resolve(state.loadedPacks[packId]);
    }
    if (window.__RIME_EN_HINT_PACKS__ && window.__RIME_EN_HINT_PACKS__[packId]) {
      state.loadedPacks[packId] = window.__RIME_EN_HINT_PACKS__[packId];
      return Promise.resolve(state.loadedPacks[packId]);
    }
    if (state.loadingPromises[packId]) {
      return state.loadingPromises[packId];
    }

    const p = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = `data/${encodeURIComponent(packId)}.js`;
      script.async = true;
      script.onload = () => {
        const data = window.__RIME_EN_HINT_PACKS__ && window.__RIME_EN_HINT_PACKS__[packId];
        if (data) {
          state.loadedPacks[packId] = data;
          resolve(data);
        } else {
          delete state.loadingPromises[packId];
          script.remove();
          reject(new Error(`Pack data missing: ${packId}`));
        }
      };
      script.onerror = () => {
        delete state.loadingPromises[packId];
        script.remove();
        reject(new Error(`Failed to load data/${packId}.js`));
      };
      document.head.appendChild(script);
    });
    state.loadingPromises[packId] = p;
    return p;
  }

  function parseCustomWordlist(rawText) {
    const lines = String(rawText || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
    const out = [];
    const seen = new Map();
    for (const raw of lines) {
      const line = raw.trim();
      if (!line || line.startsWith("#") || line.startsWith("--")) continue;
      let zh = "";
      let en = "";
      let ph = "";
      if (line.includes("\t")) {
        const parts = line.split("\t").map((s) => s.trim()).filter(Boolean);
        if (parts.length < 2) continue;
        zh = parts[0];
        en = parts[1];
        ph = parts.length >= 3 ? parts.slice(2).join(" ").replace(/^\/|\/$/g, "") : "";
      } else if (line.includes(",")) {
        const parts = line.split(",").map((s) => s.trim()).filter(Boolean);
        if (parts.length < 2) continue;
        zh = parts[0];
        en = parts[1];
        ph = parts.length >= 3 ? parts.slice(2).join(" ").replace(/^\/|\/$/g, "") : "";
      } else {
        const m = line.match(/^(\S+)\s+(.+)$/);
        if (!m) continue;
        zh = m[1];
        let rest = m[2].trim();
        const phMatch = rest.match(/^(.*?)\s*\/([^/]+)\/\s*$/);
        if (phMatch && phMatch[1].trim()) {
          en = phMatch[1].trim();
          ph = phMatch[2].trim();
        } else {
          en = rest;
          ph = "";
        }
      }
      if (!zh || !en) continue;
      seen.set(zh, { zh, en, ph });
    }
    for (const val of seen.values()) {
      out.push(val);
    }
    return { list: out, map: seen };
  }

  function rebuildMergedDictionary() {
    const map = new Map();
    // Apply all/base packs first, then exam packs, then specialized packs (cs/slang) so they win conflicts
    const orderedIds = orderSelectedPacks(state.selectedPacks);

    for (const pid of orderedIds) {
      const data = state.loadedPacks[pid];
      if (!data || !Array.isArray(data.entries)) continue;
      const meta = state.manifest.find((m) => m.id === pid);
      const label = meta ? meta.shortName : pid;
      for (const item of data.entries) {
        const zh = item[0];
        const en = item[1];
        const ph = item[2] || "";
        map.set(zh, { en, ph, source: label });
      }
    }

    let conflicts = 0;
    for (const entry of state.userEntries) {
      if (map.has(entry.zh)) conflicts += 1;
      map.set(entry.zh, { en: entry.en, ph: entry.ph, source: "自定义" });
    }

    state.mergedMap = map;
    state.mergedList = Array.from(map.entries())
      .map(([zh, info]) => ({ zh, en: info.en, ph: info.ph, source: info.source }))
      .sort((a, b) => a.zh.localeCompare(b.zh, "zh-CN"));

    $("customCountBadge").textContent = `${state.userEntries.length} 条自定义`;
    const conflictEl = $("customConflictLine");
    if (conflicts > 0) {
      conflictEl.textContent = `其中 ${conflicts} 条覆盖了内置词库同名中文词条（自定义优先）。`;
    } else if (state.userEntries.length > 0) {
      conflictEl.textContent = `已解析 ${state.userEntries.length} 条新词条，预览与导出均已生效。`;
    } else {
      conflictEl.textContent = "";
    }

    updateStats();
    renderSimulator();
    renderExplorer();
  }

  function getOptions() {
    return {
      format: $("optFormat").value,
      showPhonetic: $("optPhonetic").value === "true",
      reset: $("optReset").value,
      minChars: Number($("optMinChars").value),
      maxCands: Number($("optMaxCands").value),
      includeHotkey: $("optHotkey").value === "yes",
      userMode: (document.querySelector('input[name="userMode"]:checked') || {}).value || "separate",
    };
  }

  function updateStats() {
    const count = state.mergedList.length;
    const estLuaKB = count === 0 ? 0 : Math.round((count * 36.5) / 1024 * 10) / 10;
    // Uncompressed Store ZIP estimate includes lua filter (~5 KB) + YAML patches + dict
    const estZipKB = count === 0 ? 0 : Math.round((estLuaKB + 12) * 10) / 10;
    $("statTotal").textContent = count.toLocaleString("zh-CN");
    $("statLuaKB").textContent = `${estLuaKB.toFixed(1)} KB`;
    $("statZipKB").textContent = `${estZipKB.toFixed(1)} KB`;
    $("statSchemas").textContent = String(state.selectedSchemas.size);

    const disabled = count === 0;
    $("btnDownloadLua").disabled = disabled;
    $("btnDownloadZip").disabled = disabled || state.selectedSchemas.size === 0;
  }

  function renderPackCards() {
    const grid = $("packGrid");
    grid.innerHTML = "";
    for (const m of state.manifest) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "pack-card";
      btn.setAttribute("aria-pressed", String(state.selectedPacks.has(m.id)));
      btn.dataset.packId = m.id;

      const samplesHtml = (m.samples || [])
        .map(([z, e]) => `<span class="sample-tag">${escapeHtml(z)} <code>${escapeHtml(e)}</code></span>`)
        .join("");

      btn.innerHTML = `
        <div class="pack-top">
          <h3 class="pack-title">${escapeHtml(m.name)}</h3>
          <span class="pack-badge">${escapeHtml(m.badge)}</span>
        </div>
        <p class="pack-desc">${escapeHtml(m.description)}</p>
        <div class="pack-samples">${samplesHtml}</div>
        <div class="pack-meta">
          <span>${m.count.toLocaleString("zh-CN")} 词条</span>
          <span>Lua ${m.luaKB} KB</span>
        </div>
      `;

      btn.addEventListener("click", async () => {
        if (state.selectedPacks.has(m.id)) {
          state.selectedPacks.delete(m.id);
          btn.setAttribute("aria-pressed", "false");
          rebuildMergedDictionary();
        } else {
          state.selectedPacks.add(m.id);
          btn.setAttribute("aria-pressed", "true");
          try {
            await loadPack(m.id);
            rebuildMergedDictionary();
          } catch (err) {
            state.selectedPacks.delete(m.id);
            btn.setAttribute("aria-pressed", "false");
            showToast(`加载 ${m.name} 失败：${err.message}`);
          }
        }
      });

      grid.appendChild(btn);
    }
  }

  function renderSchemas() {
    const grid = $("schemaGrid");
    grid.innerHTML = "";
    for (const s of SCHEMAS) {
      const label = document.createElement("label");
      label.className = "check-item";
      const input = document.createElement("input");
      input.type = "checkbox";
      input.checked = state.selectedSchemas.has(s.id);
      input.addEventListener("change", () => {
        if (input.checked) state.selectedSchemas.add(s.id);
        else state.selectedSchemas.delete(s.id);
        updateStats();
      });
      const span = document.createElement("span");
      span.textContent = s.label;
      label.appendChild(input);
      label.appendChild(span);
      grid.appendChild(label);
    }
  }

  function renderSimulator() {
    const bar = $("candBar");
    bar.className = `cand-bar skin-${state.skin}`;
    const opts = getOptions();
    const pill = $("simStatusPill");
    pill.textContent = state.hintOn ? "英开 · 零延迟离线" : "英关 · 纯中文";
    pill.className = `cand-status-pill${state.hintOn ? "" : " off"}`;

    const raw = $("simInput").value.trim();
    const tokens = raw ? raw.split(/[\s,，、/]+/).filter(Boolean).slice(0, 9) : ["苹果", "学习", "算法", "隐私", "放弃"];
    const activeSchema = state.selectedSchemas.has("double_pinyin_flypy") && !state.selectedSchemas.has("rime_ice")
      ? "double_pinyin_flypy"
      : "rime_ice";
    $("simPreedit").textContent = `${activeSchema} · ${tokens[0] || ""}`;

    const list = $("candList");
    list.innerHTML = "";
    tokens.forEach((word, i) => {
      const idx = i + 1;
      const item = document.createElement("span");
      item.className = `cand-item${i === 0 ? " active" : ""}`;

      let comment = "";
      if (state.hintOn && (opts.maxCands === 0 || idx <= opts.maxCands)) {
        if (!hasAsciiAlnum(word)) {
          const clen = utf8CharCount(word);
          if (clen >= opts.minChars && clen <= 6) {
            const hit = state.mergedMap.get(word);
            if (hit) {
              comment = formatHint(hit.en, hit.ph, opts.showPhonetic, opts.format);
            }
          }
        }
      }

      item.innerHTML = `<span class="cand-idx">${idx}</span><span>${escapeHtml(word)}</span>${
        comment ? `<span class="cand-comment">${escapeHtml(comment)}</span>` : ""
      }`;
      list.appendChild(item);
    });
  }

  function renderExplorer() {
    const q = $("searchInput").value.trim().toLowerCase();
    const body = $("exploreBody");
    body.innerHTML = "";

    let hits;
    if (!q) {
      hits = state.mergedList.slice(0, 40);
      $("exploreCount").textContent = state.mergedList.length > 0
        ? `共 ${state.mergedList.length.toLocaleString("zh-CN")} 条，默认展示前 40 条`
        : "当前未选择词库";
    } else {
      hits = [];
      for (const item of state.mergedList) {
        if (item.zh.includes(q) || item.en.toLowerCase().includes(q)) {
          hits.push(item);
          if (hits.length >= 60) break;
        }
      }
      $("exploreCount").textContent = `找到 ${hits.length}${hits.length >= 60 ? "+" : ""} 条匹配`;
    }

    if (hits.length === 0) {
      const tr = document.createElement("tr");
      tr.innerHTML = `<td colspan="4" style="color:var(--text-3);text-align:center;padding:22px;">未找到匹配词条，可尝试切换上方词库或在「个人生词本」中自行添加。</td>`;
      body.appendChild(tr);
      return;
    }

    const frag = document.createDocumentFragment();
    for (const h of hits) {
      const tr = document.createElement("tr");
      const srcHtml = h.source === "自定义"
        ? `<span class="tag-user">自定义</span>`
        : escapeHtml(h.source);
      tr.innerHTML = `
        <td>${escapeHtml(h.zh)}</td>
        <td class="mono">${escapeHtml(h.en)}</td>
        <td class="mono" style="color:var(--text-3);">${h.ph ? "/" + escapeHtml(h.ph) + "/" : "—"}</td>
        <td>${srcHtml}</td>
      `;
      frag.appendChild(tr);
    }
    body.appendChild(frag);
  }

  function buildSchemaYaml(schemaId, opts) {
    const label = (SCHEMAS.find((s) => s.id === schemaId) || { label: schemaId }).label;
    const lines = [
      `# 词影 · Rime En-Hint patch for ${label}`,
      "patch:",
      '  "switches/@next":',
      "    name: en_hint",
      "    states: [ 英关, 英开 ]",
    ];
    if (opts.reset !== "remember") {
      lines.push(`    reset: ${opts.reset}`);
    }
    lines.push(
      '  "engine/filters/@before last": lua_filter@*en_hint_filter',
      "  en_hint:",
      `    min_chars: ${opts.minChars}`,
      "    max_chars: 6",
      `    max_candidates: ${opts.maxCands}`,
      `    show_phonetic: ${opts.showPhonetic ? "true" : "false"}`,
      `    format: ${opts.format}`,
      '    separator: " · "',
      ""
    );
    return lines.join("\n");
  }

  function buildDefaultCustomYaml() {
    return [
      "# 参考模板（不会直接覆盖你的 default.custom.yaml，请手动将以下键值合并进去）",
      "# 提示：如需记住开关状态，请确保方案补丁中不设置 `reset:`（选「不设 reset」）。",
      "patch:",
      '  "switcher/save_options/@next": en_hint',
      '  "key_binder/bindings/@next":',
      "    when: always",
      "    accept: Control+Shift+E",
      "    toggle: en_hint",
      "",
    ].join("\n");
  }

  function getExportEntries(userMode) {
    if (userMode === "separate" && state.userEntries.length > 0) {
      // Main dict excludes user-only overrides so user can upgrade main dict cleanly
      const mainMap = new Map();
      const orderedIds = orderSelectedPacks(state.selectedPacks);
      for (const pid of orderedIds) {
        const data = state.loadedPacks[pid];
        if (!data) continue;
        for (const item of data.entries) {
          mainMap.set(item[0], [item[0], item[1], item[2] || ""]);
        }
      }
      const mainEntries = Array.from(mainMap.values()).sort((a, b) => a[0].localeCompare(b[0], "zh-CN"));
      const userEntries = state.userEntries.map((u) => [u.zh, u.en, u.ph || ""]);
      return { mainEntries, userEntries };
    }
    const merged = state.mergedList.map((i) => [i.zh, i.en, i.ph || ""]);
    return { mainEntries: merged, userEntries: [] };
  }

  function buildPackNameSlug() {
    const ids = Array.from(state.selectedPacks);
    if (ids.length === 0) return "custom";
    if (ids.length === 1) return ids[0];
    return ids.slice(0, 3).join("-") + (ids.length > 3 ? `-plus${ids.length - 3}` : "");
  }

  function handleDownloadLua() {
    const { mainEntries } = getExportEntries("merge");
    if (mainEntries.length === 0) return;
    const text = buildLuaDict(mainEntries, buildPackNameSlug());
    window.RimeZip.downloadBlob(
      new TextEncoder().encode(text),
      "en_hint_dict.lua",
      "text/plain;charset=utf-8"
    );
    showToast(`已导出 en_hint_dict.lua（${mainEntries.length.toLocaleString("zh-CN")} 词条）`);
  }

  function handleDownloadZip() {
    const opts = getOptions();
    const { mainEntries, userEntries } = getExportEntries(opts.userMode);
    if (mainEntries.length === 0 && userEntries.length === 0) return;

    const slug = buildPackNameSlug();
    const files = [
      { name: "lua/en_hint_filter.lua", data: state.templates.luaFilter },
      { name: "lua/en_hint_dict.lua", data: buildLuaDict(mainEntries, slug) },
    ];
    if (userEntries.length > 0) {
      files.push({
        name: "lua/en_hint_user.lua",
        data: buildLuaDict(userEntries, "user-overrides"),
      });
    }
    for (const sid of state.selectedSchemas) {
      files.push({
        name: `${sid}.custom.yaml`,
        data: buildSchemaYaml(sid, opts),
      });
    }
    if (opts.includeHotkey) {
      files.push({
        name: "default.custom.yaml.example",
        data: buildDefaultCustomYaml(),
      });
    }
    files.push({ name: "INSTALL.txt", data: state.templates.installTxt });

    const zipBytes = window.RimeZip.createZip(files);
    const filename = `rime-en-hint-${slug}.zip`;
    window.RimeZip.downloadBlob(zipBytes, filename, "application/zip");
    showToast(`已打包下载 ${filename}（${files.length} 个文件）`);
  }

  function renderGuideTab(platform) {
    const info = GUIDE_DATA[platform] || GUIDE_DATA.android;
    document.querySelectorAll("[data-platform]").forEach((t) => {
      t.setAttribute("aria-selected", String(t.dataset.platform === platform));
    });
    const listHtml = info.steps.map((s) => `<li style="margin-bottom:8px;">${escapeHtml(s)}</li>`).join("");
    $("guideContent").innerHTML = `
      <h4 style="margin:0 0 8px;font-size:15px;">${escapeHtml(info.title)}</h4>
      <div class="code-block" style="margin-bottom:12px;">${escapeHtml(info.path)}</div>
      <ol style="margin:0;padding-left:20px;font-size:13.5px;color:var(--text-2);">${listHtml}</ol>
    `;
  }

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  async function selectPreset(ids) {
    state.selectedPacks = new Set(ids);
    document.querySelectorAll(".pack-card").forEach((card) => {
      card.setAttribute("aria-pressed", String(state.selectedPacks.has(card.dataset.packId)));
    });
    try {
      await Promise.all(ids.map((id) => loadPack(id)));
      rebuildMergedDictionary();
    } catch (err) {
      showToast(`加载词库出错：${err.message}`);
    }
  }

  function handleCustomFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const existing = $("customInput").value.trim();
      const added = String(reader.result || "").trim();
      $("customInput").value = existing ? `${existing}\n${added}` : added;
      const parsed = parseCustomWordlist($("customInput").value);
      state.userEntries = parsed.list;
      state.userMap = parsed.map;
      rebuildMergedDictionary();
      showToast(`已导入 ${file.name}（共解析 ${parsed.list.length} 条）`);
    };
    reader.readAsText(file, "utf-8");
  }

  function loadAiConfig() {
    try {
      const raw = safeStorageGet(AI_CFG_KEY, "");
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          baseUrl: String(parsed.baseUrl || "https://api.deepseek.com/v1"),
          model: String(parsed.model || "deepseek-chat"),
          apiKey: String(parsed.apiKey || ""),
        };
      }
    } catch (_) {
      // Ignore corrupt config
    }
    return { baseUrl: "https://api.deepseek.com/v1", model: "deepseek-chat", apiKey: "" };
  }

  function saveAiConfig(cfg) {
    safeStorageSet(AI_CFG_KEY, JSON.stringify(cfg));
  }

  function loadAiCache() {
    try {
      const raw = safeStorageGet(AI_CACHE_KEY, "");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") return parsed;
      }
    } catch (_) {
      // Ignore corrupt cache
    }
    return {};
  }

  function saveAiCache() {
    safeStorageSet(AI_CACHE_KEY, JSON.stringify(state.aiCache));
  }

  function parseAiJsonArray(text) {
    let cleaned = String(text || "").trim();
    const fence = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fence) {
      cleaned = fence[1].trim();
    } else {
      const lArr = cleaned.indexOf("[");
      const rArr = cleaned.lastIndexOf("]");
      const lObj = cleaned.indexOf("{");
      const rObj = cleaned.lastIndexOf("}");
      if (lArr !== -1 && rArr > lArr && (lObj === -1 || lArr < lObj)) {
        cleaned = cleaned.slice(lArr, rArr + 1);
      } else if (lObj !== -1 && rObj > lObj) {
        cleaned = cleaned.slice(lObj, rObj + 1);
      }
    }
    let data = JSON.parse(cleaned);
    if (data && typeof data === "object" && !Array.isArray(data)) {
      if (data.zh && data.en) {
        data = [data];
      } else {
        const key = ["items", "results", "data", "words", "translations"].find((k) => Array.isArray(data[k]));
        const fallbackVal = key ? data[key] : Object.values(data).find((v) => Array.isArray(v));
        if (!fallbackVal) throw new Error("AI 返回格式不是 JSON 数组或单条词条对象");
        data = fallbackVal;
      }
    }
    if (!Array.isArray(data)) throw new Error("AI 返回格式不是 JSON 数组");
    return data
      .filter((item) => item && typeof item === "object")
      .map((item) => ({
        zh: String(item.zh || "").trim(),
        en: String(item.en || "").trim(),
        phonetic: String(item.phonetic || "").trim().replace(/^\/|\/$/g, "").replace(/\t/g, " "),
        meaning: String(item.meaning || "").trim(),
      }))
      .filter((item) => item.zh && item.en);
  }

  function renderAiCache() {
    const keys = Object.keys(state.aiCache).sort((a, b) => a.localeCompare(b, "zh-CN"));
    $("aiCacheBadge").textContent = `已缓存 ${keys.length} 条`;
    const wrap = $("aiCacheWrap");
    const body = $("aiCacheBody");
    if (keys.length === 0) {
      wrap.hidden = true;
      body.innerHTML = "";
      return;
    }
    wrap.hidden = false;
    body.innerHTML = "";
    const frag = document.createDocumentFragment();
    for (const zh of keys) {
      const item = state.aiCache[zh] || {};
      const tr = document.createElement("tr");
      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "btn-link-danger";
      delBtn.textContent = "删除";
      delBtn.addEventListener("click", () => {
        delete state.aiCache[zh];
        saveAiCache();
        renderAiCache();
        showToast(`已从缓存删除「${zh}」`);
      });
      tr.innerHTML = `
        <td>${escapeHtml(zh)}</td>
        <td class="mono">${escapeHtml(item.en || "")}</td>
        <td class="mono" style="color:var(--text-3);">${item.phonetic ? "/" + escapeHtml(item.phonetic) + "/" : "—"}</td>
        <td style="color:var(--text-2);font-size:12.5px;">${escapeHtml(item.meaning || "—")}</td>
        <td></td>
      `;
      tr.lastElementChild.appendChild(delBtn);
      frag.appendChild(tr);
    }
    body.appendChild(frag);
  }

  function syncAiItemsToUserList(items) {
    const existingMap = new Map(state.userEntries.map((e) => [e.zh, e]));
    let addedOrUpdated = 0;
    for (const item of items) {
      if (!item || !item.zh || !item.en) continue;
      existingMap.set(item.zh, { zh: item.zh, en: item.en, ph: item.phonetic || "" });
      addedOrUpdated += 1;
    }
    if (addedOrUpdated === 0) return 0;
    const lines = Array.from(existingMap.values()).map((e) =>
      e.ph ? `${e.zh}\t${e.en}\t${e.ph}` : `${e.zh}\t${e.en}`
    );
    $("customInput").value = lines.join("\n");
    const parsed = parseCustomWordlist($("customInput").value);
    state.userEntries = parsed.list;
    state.userMap = parsed.map;
    rebuildMergedDictionary();
    return addedOrUpdated;
  }

  async function handleAiTranslate() {
    const raw = $("aiQueryInput").value.trim();
    const statusEl = $("aiStatusLine");
    const forceOverride = Boolean($("aiForceOverride") && $("aiForceOverride").checked);
    if (!raw) {
      statusEl.textContent = "请先输入至少一个中文词语（空格或逗号分隔）。";
      return;
    }
    const uniqueWords = [];
    const seen = new Set();
    for (const token of raw.split(/[\s,，;；、\n]+/)) {
      const w = token.trim();
      if (w && !seen.has(w)) {
        seen.add(w);
        uniqueWords.push(w);
      }
    }
    const cacheHits = [];
    const dictHits = [];
    const misses = [];
    for (const w of uniqueWords) {
      if (!forceOverride && state.aiCache[w] && state.aiCache[w].en) {
        cacheHits.push({ zh: w, ...state.aiCache[w] });
      } else if (!forceOverride && state.mergedMap.has(w)) {
        const hit = state.mergedMap.get(w);
        dictHits.push({ zh: w, en: hit.en, phonetic: hit.ph || "", meaning: `内置词库（${hit.source}）` });
      } else {
        misses.push(w);
      }
    }

    if (misses.length === 0) {
      if (cacheHits.length > 0) syncAiItemsToUserList(cacheHits);
      $("simInput").value = uniqueWords.slice(0, 8).join(" ");
      renderSimulator();
      statusEl.textContent = `0 次 API 请求（AI 缓存命中 ${cacheHits.length} · 当前词库已有 ${dictHits.length}），已在上方预览。`;
      showToast("全部本地命中（0 次 API 请求）");
      return;
    }

    const baseUrl = $("aiBaseUrl").value.trim().replace(/\/+$/, "");
    const model = $("aiModel").value.trim();
    const apiKey = $("aiApiKey").value.trim();
    if (!baseUrl || !/^https?:\/\//i.test(baseUrl) || !model) {
      $("aiConfigDetails").open = true;
      statusEl.textContent = "请先填写合法的 Base URL（http:// 或 https:// 开头）与模型名。";
      return;
    }
    const isLocal = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(baseUrl);
    if (!apiKey && !isLocal) {
      $("aiConfigDetails").open = true;
      statusEl.textContent = "请先填写你的 API Key（仅存本机浏览器，不上传第三方）。";
      return;
    }

    saveAiConfig({ baseUrl, model, apiKey });
    const endpoint = baseUrl.endsWith("/chat/completions") ? baseUrl : `${baseUrl}/chat/completions`;
    const btn = $("btnAiTranslate");
    btn.disabled = true;
    statusEl.textContent = `缓存命中 ${cacheHits.length} · 词库已有 ${dictHits.length} · 正在翻译 ${misses.length} 个新词…`;

    const AI_BATCH_SIZE = 25;
    let totalFetched = 0;
    try {
      const headers = { "Content-Type": "application/json" };
      if (apiKey) headers["Authorization"] = `Bearer ${apiKey}`;
      const nowIso = new Date().toISOString().slice(0, 19);

      for (let i = 0; i < misses.length; i += AI_BATCH_SIZE) {
        const chunk = misses.slice(i, i + AI_BATCH_SIZE);
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 30000);
        try {
          const resp = await fetch(endpoint, {
            method: "POST",
            headers,
            signal: controller.signal,
            body: JSON.stringify({
              model,
              temperature: 0.2,
              messages: [
                { role: "system", content: AI_SYSTEM_PROMPT },
                { role: "user", content: JSON.stringify(chunk) },
              ],
            }),
          });
          if (!resp.ok) {
            const errText = await resp.text().catch(() => "");
            throw new Error(`HTTP ${resp.status} ${errText.slice(0, 140)}`);
          }
          const body = await resp.json();
          const content = body && body.choices && body.choices[0] && body.choices[0].message && body.choices[0].message.content;
          const fetched = parseAiJsonArray(content);
          for (const item of fetched) {
            state.aiCache[item.zh] = {
              en: item.en,
              phonetic: item.phonetic || "",
              meaning: item.meaning || "",
              updatedAt: nowIso,
            };
          }
          totalFetched += fetched.length;
        } finally {
          clearTimeout(timer);
        }
      }

      saveAiCache();
      renderAiCache();
      const mergedResults = uniqueWords
        .filter((w) => state.aiCache[w])
        .map((w) => ({ zh: w, ...state.aiCache[w] }));
      syncAiItemsToUserList(mergedResults);
      $("simInput").value = uniqueWords.slice(0, 8).join(" ");
      renderSimulator();
      statusEl.textContent = `完成！缓存命中 ${cacheHits.length} · 词库已有 ${dictHits.length} · AI 新译并缓存 ${totalFetched} 条。`;
      showToast(`已新增缓存 ${totalFetched} 条并同步生词本`);
    } catch (err) {
      const msg = err && err.name === "AbortError"
        ? "请求超时（30 秒未响应），请检查网络或服务地址。"
        : err.message;
      statusEl.textContent = `请求失败：${msg}。若遇到浏览器跨域（CORS）限制，可使用同仓库纯离线命令行脚本 tools/ai_cache_helper.py。`;
    } finally {
      btn.disabled = false;
    }
  }

  async function init() {
    applyTheme(state.theme);
    renderPackCards();
    renderSchemas();
    renderGuideTab("android");

    // Load saved BYOK AI config & persistent cache
    const aiCfg = loadAiConfig();
    $("aiBaseUrl").value = aiCfg.baseUrl;
    $("aiModel").value = aiCfg.model;
    $("aiApiKey").value = aiCfg.apiKey;
    state.aiCache = loadAiCache();
    renderAiCache();

    // Theme pills
    document.querySelectorAll("[data-theme-btn]").forEach((btn) => {
      btn.addEventListener("click", () => applyTheme(btn.dataset.themeBtn));
    });

    // Simulator skins & toggle
    document.querySelectorAll("[data-skin]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.skin = btn.dataset.skin;
        document.querySelectorAll("[data-skin]").forEach((b) => {
          b.setAttribute("aria-pressed", String(b.dataset.skin === state.skin));
        });
        renderSimulator();
      });
    });
    $("btnToggleHint").addEventListener("click", () => {
      state.hintOn = !state.hintOn;
      $("btnToggleHint").textContent = state.hintOn ? "英开" : "英关";
      $("btnToggleHint").setAttribute("aria-pressed", String(state.hintOn));
      renderSimulator();
    });
    $("simInput").addEventListener("input", renderSimulator);
    document.querySelectorAll("[data-demo]").forEach((chip) => {
      chip.addEventListener("click", async () => {
        $("simInput").value = chip.dataset.demo;
        const neededPack = chip.dataset.demoPack;
        if (neededPack && !state.selectedPacks.has(neededPack)) {
          state.selectedPacks.add(neededPack);
          const card = document.querySelector(`.pack-card[data-pack-id="${neededPack}"]`);
          if (card) card.setAttribute("aria-pressed", "true");
          try {
            await loadPack(neededPack);
            rebuildMergedDictionary();
            showToast(`已自动勾选「${neededPack === "cs" ? "程序员 / AI" : neededPack === "slang" ? "地道口语" : neededPack}」词库以预览效果`);
            return;
          } catch (err) {
            state.selectedPacks.delete(neededPack);
            if (card) card.setAttribute("aria-pressed", "false");
            showToast(`加载词库失败：${err.message}`);
          }
        }
        renderSimulator();
      });
    });

    // Preset buttons
    $("btnPresetStudent").addEventListener("click", () => selectPreset(["cet4", "cet6"]));
    $("btnPresetDev").addEventListener("click", () => selectPreset(["all", "cs"]));
    $("btnPresetDaily").addEventListener("click", () => selectPreset(["all", "slang"]));
    $("btnClearPacks").addEventListener("click", () => selectPreset([]));

    // Custom wordlist
    $("customInput").addEventListener("input", () => {
      const parsed = parseCustomWordlist($("customInput").value);
      state.userEntries = parsed.list;
      state.userMap = parsed.map;
      rebuildMergedDictionary();
    });

    const dz = $("dropzone");
    const fi = $("fileInput");
    dz.addEventListener("click", () => fi.click());
    dz.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        fi.click();
      }
    });
    fi.addEventListener("change", () => {
      if (fi.files && fi.files[0]) handleCustomFile(fi.files[0]);
      fi.value = "";
    });
    dz.addEventListener("dragover", (e) => {
      e.preventDefault();
      dz.classList.add("dragover");
    });
    dz.addEventListener("dragleave", () => dz.classList.remove("dragover"));
    dz.addEventListener("drop", (e) => {
      e.preventDefault();
      dz.classList.remove("dragover");
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]) {
        handleCustomFile(e.dataTransfer.files[0]);
      }
    });

    // Config changes refresh live preview
    ["optFormat", "optPhonetic", "optReset", "optMinChars", "optMaxCands", "optHotkey"].forEach((id) => {
      $(id).addEventListener("change", renderSimulator);
    });

    // Search explorer
    $("searchInput").addEventListener("input", renderExplorer);

    // Optional BYOK AI translate & persistent cache plugin
    document.querySelectorAll("[data-ai-preset]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const preset = AI_PRESETS[btn.dataset.aiPreset];
        if (!preset) return;
        $("aiBaseUrl").value = preset.baseUrl;
        $("aiModel").value = preset.model;
        showToast(`已填入 ${btn.textContent} 接口预设`);
      });
    });
    $("btnSaveAiCfg").addEventListener("click", () => {
      saveAiConfig({
        baseUrl: $("aiBaseUrl").value.trim(),
        model: $("aiModel").value.trim(),
        apiKey: $("aiApiKey").value.trim(),
      });
      showToast("AI 接口配置已保存到本机浏览器");
    });
    $("btnClearAiKey").addEventListener("click", () => {
      $("aiApiKey").value = "";
      saveAiConfig({
        baseUrl: $("aiBaseUrl").value.trim(),
        model: $("aiModel").value.trim(),
        apiKey: "",
      });
      showToast("已清除本地 API Key");
    });
    $("btnAiTranslate").addEventListener("click", handleAiTranslate);
    $("aiQueryInput").addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.isComposing) {
        e.preventDefault();
        handleAiTranslate();
      }
    });
    $("btnAiImportJson").addEventListener("click", () => $("aiImportFile").click());
    $("aiImportFile").addEventListener("change", () => {
      const f = $("aiImportFile").files && $("aiImportFile").files[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result || "{}"));
          if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
            throw new Error("JSON 顶层应为 { 中文: { en, phonetic, meaning } } 对象");
          }
          let imported = 0;
          for (const [zh, info] of Object.entries(parsed)) {
            if (!zh || !info || typeof info !== "object") continue;
            const en = String(info.en || "").trim();
            if (!en) continue;
            state.aiCache[zh.trim()] = {
              en,
              phonetic: String(info.phonetic || "").trim().replace(/^\/|\/$/g, ""),
              meaning: String(info.meaning || "").trim(),
              updatedAt: String(info.updatedAt || info.updated_at || new Date().toISOString().slice(0, 19)),
            };
            imported += 1;
          }
          saveAiCache();
          renderAiCache();
          $("aiStatusLine").textContent = `已导入 ${imported} 条缓存词条（可点击「全部同步到生词本」生效）。`;
          showToast(`成功导入 ${imported} 条 AI 缓存`);
        } catch (err) {
          $("aiStatusLine").textContent = `导入失败：${err.message}`;
        }
      };
      reader.readAsText(f, "utf-8");
      $("aiImportFile").value = "";
    });
    $("btnAiSyncUser").addEventListener("click", () => {
      const items = Object.keys(state.aiCache).map((zh) => ({ zh, ...state.aiCache[zh] }));
      const count = syncAiItemsToUserList(items);
      if (count > 0) showToast(`已将 ${count} 条缓存词条同步到个人生词本`);
      else showToast("当前暂无已缓存的 AI 词条");
    });
    $("btnAiExportJson").addEventListener("click", () => {
      const jsonText = JSON.stringify(state.aiCache, null, 2) + "\n";
      window.RimeZip.downloadBlob(
        new TextEncoder().encode(jsonText),
        "rime-en-hint-ai-cache.json",
        "application/json;charset=utf-8"
      );
    });
    $("btnAiClearCache").addEventListener("click", () => {
      state.aiCache = {};
      saveAiCache();
      renderAiCache();
      $("aiStatusLine").textContent = "已清空本地 AI 翻译缓存。";
      showToast("已清空本地 AI 缓存");
    });

    // Exports
    $("btnDownloadLua").addEventListener("click", handleDownloadLua);
    $("btnDownloadZip").addEventListener("click", handleDownloadZip);

    // Native <dialog> guide
    const dlg = $("guideDialog");
    $("btnOpenGuide").addEventListener("click", () => dlg.showModal());
    $("btnCloseGuide").addEventListener("click", () => dlg.close());
    dlg.addEventListener("click", (e) => {
      if (e.target === dlg) dlg.close();
    });
    document.querySelectorAll("[data-platform]").forEach((tab) => {
      tab.addEventListener("click", () => renderGuideTab(tab.dataset.platform));
    });

    // Default load 'all' pack
    await selectPreset(["all"]);
  }

  init();
})();

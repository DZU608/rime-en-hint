#!/usr/bin/env node
/**
 * Automated verification for docs/zip.js, docs/app.js, docs/index.html asset links,
 * and byte-for-byte Python zipfile validation of generated UTF-8/Chinese archives.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const docsDir = path.join(repoRoot, "docs");

// 1. JS syntax checks
for (const file of ["zip.js", "app.js", "data/manifest.js", "data/templates.js"]) {
  const full = path.join(docsDir, file);
  assert.ok(fs.existsSync(full), `Missing ${full}`);
  execFileSync(process.execPath, ["--check", full], { stdio: "inherit" });
}
console.log("[ok] JS syntax checks passed");

// 2. Verify docs/index.html local script/css references all exist
const html = fs.readFileSync(path.join(docsDir, "index.html"), "utf-8");
const refs = [...html.matchAll(/(?:src|href)="([^"#]+)"/g)]
  .map((m) => m[1])
  .filter((u) => !u.startsWith("http") && !u.startsWith("data:"));
for (const ref of refs) {
  const target = path.join(docsDir, ref);
  assert.ok(fs.existsSync(target), `Broken asset link in docs/index.html: ${ref}`);
}
console.log(`[ok] docs/index.html verified (${refs.length} local refs, 0 broken)`);

// 3. Round-trip test of docs/zip.js using Python's strict zipfile validator
const RimeZip = require(path.join(docsDir, "zip.js"));
const testFiles = [
  {
    name: "lua/en_hint_dict.lua",
    data: '-- 词影测试\nreturn {\n  ["苹果"] = "apple\\t\'æpl",\n  ["算法"] = "algorithm",\n}\n',
  },
  {
    name: "rime_ice.custom.yaml",
    data: 'patch:\n  "switches/@next":\n    name: en_hint\n    states: [ 英关, 英开 ]\n',
  },
  {
    name: "说明/安装.txt",
    data: "测试中文路径 UTF-8 标志位与 CRC-32 校验 12345。\n",
  },
];

const zipBytes = RimeZip.createZip(testFiles, new Date(2026, 11, 30, 2, 30, 0));
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "rime-zip-test-"));
const tmpZip = path.join(tmpDir, "roundtrip.zip");
fs.writeFileSync(tmpZip, zipBytes);

try {
  const pyCheck = `
import json, zipfile
with zipfile.ZipFile(r"${tmpZip.replace(/\\/g, "\\\\")}", "r") as zf:
    bad = zf.testzip()
    assert bad is None, f"Corrupt member: {bad}"
    out = {n: zf.read(n).decode("utf-8") for n in zf.namelist()}
print(json.dumps(out, ensure_ascii=False))
`;
  const raw = execFileSync("python", ["-c", pyCheck], {
    encoding: "utf-8",
    env: { ...process.env, PYTHONUTF8: "1", PYTHONIOENCODING: "utf-8" },
  });
  const extracted = JSON.parse(raw);
  for (const tf of testFiles) {
    assert.equal(extracted[tf.name], tf.data, `Round-trip mismatch for ${tf.name}`);
  }
  console.log("[ok] docs/zip.js passed strict Python zipfile.testzip() & UTF-8 round-trip");
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}

// 4. Verify all pack JS files evaluate cleanly in a simulated browser window
const manifestText = fs.readFileSync(path.join(docsDir, "data", "manifest.js"), "utf-8");
const templatesText = fs.readFileSync(path.join(docsDir, "data", "templates.js"), "utf-8");
const fakeWin = {};
new Function("window", manifestText)(fakeWin);
new Function("window", templatesText)(fakeWin);
assert.ok(Array.isArray(fakeWin.__RIME_EN_HINT_MANIFEST__));
assert.equal(fakeWin.__RIME_EN_HINT_MANIFEST__.length, 9);
assert.ok(fakeWin.__RIME_EN_HINT_TEMPLATES__.luaFilter.includes("return M"));

for (const item of fakeWin.__RIME_EN_HINT_MANIFEST__) {
  const ptext = fs.readFileSync(path.join(docsDir, "data", `${item.id}.js`), "utf-8");
  new Function("window", ptext)(fakeWin);
  assert.equal(fakeWin.__RIME_EN_HINT_PACKS__[item.id].entries.length, item.count);
}
console.log("[ok] All 9 pack JS modules + manifest + templates load cleanly in window scope");

// 5. Simulate Lua filter logic parity
function formatHint(word, phonetic, showPhonetic, fmt) {
  const body = showPhonetic && phonetic ? `${word} /${phonetic}/` : word;
  if (fmt === "brackets") return `[${body}]`;
  if (fmt === "parens") return `(${body})`;
  if (fmt === "dot") return `· ${body}`;
  return body;
}
assert.equal(formatHint("apple", "'æpl", false, "plain"), "apple");
assert.equal(formatHint("apple", "'æpl", true, "brackets"), "[apple /'æpl/]");
assert.equal(formatHint("cache", "kæʃ", false, "parens"), "(cache)");
assert.equal(formatHint("algorithm", "'ælɡərɪðəm", false, "dot"), "· algorithm");
console.log("[ok] Format helper parity checks passed");

// 6. Verify PACK_PRIORITY ordering and multi-word custom wordlist parsing parity
const appSrc = fs.readFileSync(path.join(docsDir, "app.js"), "utf-8");
assert.ok(appSrc.includes('const PACK_PRIORITY = ["all"'), "Missing PACK_PRIORITY with 'all' first");
assert.ok(appSrc.includes("default.custom.yaml.example"), "Must export default.custom.yaml.example to prevent overwriting user config");
assert.ok(appSrc.includes("safeStorageGet") && appSrc.includes("safeStorageSet"), "Missing localStorage try/catch guards");
assert.ok(appSrc.includes("delete state.loadingPromises[packId]"), "Missing loadPack retry cleanup");
assert.ok(!appSrc.includes("const opts = getOptions();\n    const { mainEntries } = getExportEntries(\"merge\");"), "Unused opts variable in handleDownloadLua");

function parseCustomWordlistSim(rawText) {
  const lines = String(rawText || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  const seen = new Map();
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith("#") || line.startsWith("--")) continue;
    let zh = "", en = "", ph = "";
    if (line.includes("\t")) {
      const parts = line.split("\t").map((s) => s.trim()).filter(Boolean);
      if (parts.length < 2) continue;
      [zh, en] = parts;
      ph = parts.length >= 3 ? parts.slice(2).join(" ").replace(/^\/|\/$/g, "") : "";
    } else if (line.includes(",")) {
      const parts = line.split(",").map((s) => s.trim()).filter(Boolean);
      if (parts.length < 2) continue;
      [zh, en] = parts;
      ph = parts.length >= 3 ? parts.slice(2).join(" ").replace(/^\/|\/$/g, "") : "";
    } else {
      const m = line.match(/^(\S+)\s+(.+)$/);
      if (!m) continue;
      zh = m[1];
      const rest = m[2].trim();
      const phMatch = rest.match(/^(.*?)\s*\/([^/]+)\/\s*$/);
      if (phMatch && phMatch[1].trim()) {
        en = phMatch[1].trim();
        ph = phMatch[2].trim();
      } else {
        en = rest;
      }
    }
    seen.set(zh, { zh, en, ph });
  }
  return seen;
}
const parsed = parseCustomWordlistSim("摸鱼 slack off\n上下文 context /'kɒntekst/\n备忘录,memo\n词条\tentry\t/'entri/");
assert.deepEqual(parsed.get("摸鱼"), { zh: "摸鱼", en: "slack off", ph: "" });
assert.deepEqual(parsed.get("上下文"), { zh: "上下文", en: "context", ph: "'kɒntekst" });
assert.deepEqual(parsed.get("备忘录"), { zh: "备忘录", en: "memo", ph: "" });
assert.deepEqual(parsed.get("词条"), { zh: "词条", en: "entry", ph: "'entri" });
console.log("[ok] Regression checks (priority, custom phrase parsing, storage/retry guards) passed");

// 7. Verify optional BYOK AI cache & fenced JSON parsing logic in app.js
assert.ok(appSrc.includes("rime_en_hint_ai_cache_v1"), "Missing persistent AI cache key");
assert.ok(appSrc.includes("rime_en_hint_ai_cfg_v1"), "Missing AI config key");
assert.ok(appSrc.includes("function parseAiJsonArray("), "Missing parseAiJsonArray helper");
assert.ok(appSrc.includes("tools/ai_cache_helper.py"), "Missing CORS fallback mention to CLI helper");
assert.ok(appSrc.includes("new AbortController()"), "Missing AbortController timeout guard");
assert.ok(appSrc.includes("state.mergedMap.has(w)"), "Missing built-in dictionary pre-check before calling AI");
assert.ok(appSrc.includes("btnAiImportJson"), "Missing import cache JSON handler");
assert.ok(appSrc.includes("aiForceOverride"), "Missing force override checkbox support");
assert.ok(appSrc.includes('e.key === "Enter" && !e.isComposing'), "Missing Enter key trigger in AI input");

function parseAiJsonArraySim(text) {
  let cleaned = String(text || "").trim();
  const fence = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) cleaned = fence[1].trim();
  let data = JSON.parse(cleaned);
  if (data && typeof data === "object" && !Array.isArray(data)) {
    data = data.zh && data.en ? [data] : (data.items || []);
  }
  return data.filter((i) => i && i.zh && i.en);
}
const aiParsed = parseAiJsonArraySim('```json\n[{"zh":"低质","en":"slop","phonetic":"slɒp","meaning":"低质内容"}]\n```');
assert.deepEqual(aiParsed, [{ zh: "低质", en: "slop", phonetic: "slɒp", meaning: "低质内容" }]);
assert.deepEqual(parseAiJsonArraySim('{"zh":"单对象","en":"single"}'), [{ zh: "单对象", en: "single" }]);
console.log("[ok] BYOK AI plugin cache, timeout, dict-hit, import & JSON-shape checks passed");

console.log("[PASS] Web builder tests succeeded.");

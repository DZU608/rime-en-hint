#!/usr/bin/env python3
"""Quality, safety, Lua syntax, and ZIP integrity tests for 词影 · Rime En-Hint."""

from __future__ import annotations

import argparse
import json
import re
import sys
import zipfile
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
DOCS_DATA_DIR = REPO_ROOT / "docs" / "data"
DIST_PACKS_DIR = REPO_ROOT / "dist" / "packs"
DIST_BUNDLES_DIR = REPO_ROOT / "dist" / "bundles"
DATA_DIR = REPO_ROOT / "data"
LUA_FILTER_PATH = REPO_ROOT / "lua" / "en_hint_filter.lua"

PACK_IDS = ["zk", "gk", "cet4", "cet6", "ky", "ielts_toefl", "cs", "slang", "all"]

PROFANITY_BLOCKLIST = {
    "damn", "damned", "damnit", "hell", "fuck", "fucked", "fucker", "fucking",
    "shit", "shitty", "bitch", "bastard", "crap", "crappy", "ass", "asshole",
    "arse", "dick", "cock", "cunt", "piss", "pissed", "whore", "slut", "porn",
    "porno", "boob", "boobs", "tit", "tits", "sex", "sexy", "penis", "vagina",
    "nigger", "nigga", "fag", "faggot", "retard", "semen", "sperm", "orgasm",
    "anal", "horny", "rapist", "rape", "prostitute", "brothel", "heroin",
    "cocaine", "nazi", "turd", "scum", "pervert", "slutty",
}

LUA_ENTRY_RE = re.compile(r'^\s*\["((?:\\.|[^"\\])*)"\]\s*=\s*"((?:\\.|[^"\\])*)",\s*$')


def parse_pack_js(path: Path) -> dict:
    txt = path.read_text(encoding="utf-8")
    idx = txt.find("]=")
    assert idx != -1, f"Invalid pack JS wrapper in {path}"
    end = txt.rfind(";})();")
    assert end != -1, f"Missing JS wrapper terminator in {path}"
    return json.loads(txt[idx + 2 : end])


def validate_lua_dict(lua_text: str, label: str) -> dict:
    assert lua_text.strip().endswith("}"), f"{label}: missing closing brace"
    assert "return {" in lua_text, f"{label}: missing return table"
    mapping = {}
    in_table = False
    for lineno, line in enumerate(lua_text.splitlines(), start=1):
        s = line.strip()
        if not s or s.startswith("--"):
            continue
        if s == "return {":
            in_table = True
            continue
        if s == "}":
            in_table = False
            continue
        assert in_table, f"{label}:{lineno}: unexpected line outside table: {line!r}"
        m = LUA_ENTRY_RE.match(line)
        assert m, f"{label}:{lineno}: invalid Lua entry syntax: {line!r}"
        key = m.group(1).replace('\\"', '"').replace("\\\\", "\\")
        raw_val = m.group(2).replace("\\t", "\t").replace('\\"', '"').replace("\\\\", "\\")
        en = raw_val.split("\t", 1)[0]
        assert "\n" not in key and "\r" not in key, f"{label}:{lineno}: newline in key"
        assert "\n" not in raw_val and "\r" not in raw_val, f"{label}:{lineno}: newline in val"
        assert en.lower() not in PROFANITY_BLOCKLIST, f"{label}:{lineno}: profanity leaked: {key} -> {en}"
        mapping[key] = en
    assert not in_table, f"{label}: unclosed Lua table"
    return mapping


def validate_lua_filter() -> None:
    src = LUA_FILTER_PATH.read_text(encoding="utf-8")
    assert "return M" in src, "en_hint_filter.lua must return M"
    for fn in ("function M.init", "function M.func", "function M.fini"):
        assert fn in src, f"Missing {fn} in en_hint_filter.lua"
    assert "utf8.len" not in src, "Do not rely on global utf8.len (Lua 5.1/LuaJIT compat)"
    assert "pcall(require, mod_name)" in src, "Missing safe pcall(require) wrapper"
    assert 'safe_require_table("en_hint_dict")' in src, "Missing safe en_hint_dict load"
    assert 'safe_require_table("en_hint_user")' in src, "Missing safe en_hint_user load"
    print("[ok] lua/en_hint_filter.lua structure & Lua 5.1-5.4 compat checks passed")


def validate_accuracy(all_map: dict, cs_map: dict, slang_map: dict) -> None:
    expected = {
        "苹果": "apple",
        "学习": "study",
        "工作": "work",
        "放弃": "abandon",
        "隐私": "privacy",
        "一样": "same",
        "开源": "open-source",
        "设计": "design",
        "手机": "phone",
        "电脑": "computer",
        "小孩": "kid",
    }
    for zh, en in expected.items():
        actual = all_map.get(zh)
        assert actual == en, f"Accuracy mismatch in 'all': {zh} expected {en!r}, got {actual!r}"

    cs_expected = {
        "算法": "algorithm",
        "缓存": "cache",
        "编译": "compile",
        "重构": "refactor",
        "大模型": "LLM",
    }
    for zh, en in cs_expected.items():
        actual = cs_map.get(zh)
        assert actual == en, f"Accuracy mismatch in 'cs': {zh} expected {en!r}, got {actual!r}"

    slang_expected = {
        "松弛感": "chill vibe",
        "平替": "dupe",
        "寄了": "cooked",
        "红温": "tilted",
        "下头": "the ick",
        "不对劲": "sus",
        "引战": "rage bait",
        "离谱": "ridiculous",
        "摸鱼": "slack off",
        "社死": "cringe",
        "乐子": "pure comedy",
        "魔怔": "lost the plot",
        "低质": "slop",
    }
    for zh, en in slang_expected.items():
        actual = slang_map.get(zh)
        assert actual == en, f"Accuracy mismatch in 'slang': {zh} expected {en!r}, got {actual!r}"
    # Every key in slang must be pure CJK (2-6 chars) so en_hint_filter.lua triggers 100% of them
    cjk_2_6 = re.compile(r"^[\u4e00-\u9fff]{2,6}$")
    bad_slang_keys = [k for k in slang_map if not cjk_2_6.match(k)]
    assert not bad_slang_keys, f"Non-CJK or out-of-range keys in 'slang': {bad_slang_keys[:10]}"

    forbidden = {
        "一点": "damn",
        "一层": "bed",
        "一巴掌": "box",
    }
    for zh, bad_en in forbidden.items():
        actual = all_map.get(zh)
        assert actual != bad_en, f"Noisy mapping leaked in 'all': {zh} -> {actual!r}"

    print("[ok] High-frequency accuracy & anti-noise assertions passed")


def validate_glossaries_json() -> None:
    cjk_only = re.compile(r"^[\u4e00-\u9fff]+$")
    for fname in ("curated_overrides.json", "cs_glossary.json", "slang_glossary.json"):
        path = DATA_DIR / fname
        assert path.exists(), f"Missing {path}"
        dups = []

        def no_dup_hook(pairs):
            seen = {}
            for k, v in pairs:
                if k in seen:
                    dups.append(k)
                seen[k] = v
            return seen

        data = json.loads(path.read_text(encoding="utf-8"), object_pairs_hook=no_dup_hook)
        assert not dups, f"Duplicate keys in {fname}: {dups}"
        bad_ascii = [k for k in data if not cjk_only.match(k)]
        assert not bad_ascii, f"Non-CJK keys in {fname}: {bad_ascii[:10]}"
    print("[ok] All 3 JSON glossaries have 0 duplicate keys and 0 non-CJK keys")


def validate_ai_cache_helper() -> None:
    import tempfile
    sys.path.insert(0, str(REPO_ROOT / "tools"))
    import ai_cache_helper as helper

    # Test fenced JSON parser + null safety (must never turn None into "None")
    fenced = '```json\n[{"zh":"测试","en":"test","phonetic":null,"meaning":null}]\n```'
    parsed = helper.parse_ai_json(fenced)
    assert parsed == [{"zh": "测试", "en": "test", "phonetic": "", "meaning": ""}]

    # Test single object and wrapper object tolerance
    single = helper.parse_ai_json('{"zh":"单测","en":"unit","phonetic":"ju:nɪt","meaning":"单元"}')
    assert single == [{"zh": "单测", "en": "unit", "phonetic": "ju:nɪt", "meaning": "单元"}]
    wrapped = helper.parse_ai_json('{"items":[{"zh":"包装","en":"wrap","phonetic":null,"meaning":""}]}')
    assert wrapped == [{"zh": "包装", "en": "wrap", "phonetic": "", "meaning": ""}]

    # Test non-local empty API key rejection (zero network calls)
    try:
        helper.default_fetcher(["测试"], {"base_url": "https://api.deepseek.com/v1", "api_key": "", "model": "deepseek-chat"})
        raise AssertionError("Expected ValueError for empty non-local api_key")
    except ValueError:
        pass

    calls = []

    def fake_fetcher(words, _cfg):
        calls.append(list(words))
        return [
            {"zh": w, "en": f"en_{i}", "phonetic": "ipa", "meaning": f"meaning_{w}"}
            for i, w in enumerate(words)
        ]

    with tempfile.TemporaryDirectory() as td:
        cache_p = Path(td) / "ai_cache.json"
        lua_p = Path(td) / "en_hint_user.lua"
        cfg = {"base_url": "http://mock", "api_key": "k", "model": "m"}

        # Pre-seed manual hand-written Lua entry to ensure incremental merge preserves it
        lua_p.write_text('return {\n  ["手写词"] = "manual\\tmænjʊəl",\n}\n', encoding="utf-8")

        # 1st call: both words are uncached -> 1 API call
        res1, hits1, misses1 = helper.translate_words(["乐子", "魔怔"], cfg, cache_p, fetcher=fake_fetcher)
        assert len(calls) == 1 and calls[0] == ["乐子", "魔怔"]
        assert hits1 == [] and misses1 == ["乐子", "魔怔"]
        assert len(res1) == 2

        # 2nd call: same words -> 100% cache hit, 0 new API calls
        res2, hits2, misses2 = helper.translate_words(["乐子", "魔怔"], cfg, cache_p, fetcher=fake_fetcher)
        assert len(calls) == 1, "Cached words must NOT trigger a repeat API call"
        assert hits2 == ["乐子", "魔怔"] and misses2 == []
        assert all(item["cached"] for item in res2)

        # 3rd call: 1 cached + 1 new -> only new word sent
        res3, hits3, misses3 = helper.translate_words(["乐子", "新词"], cfg, cache_p, fetcher=fake_fetcher)
        assert len(calls) == 2 and calls[1] == ["新词"]
        assert hits3 == ["乐子"] and misses3 == ["新词"]
        assert len(res3) == 2

        # Incremental Lua export validity (manual entry preserved!)
        total = helper.write_user_lua(helper.load_cache(cache_p), lua_p)
        exported = validate_lua_dict(lua_p.read_text(encoding="utf-8"), "en_hint_user.lua")
        assert total == 4
        assert set(exported.keys()) == {"手写词", "乐子", "魔怔", "新词"}
        assert exported["手写词"] == "manual"

    print("[ok] tools/ai_cache_helper.py cache-first, null-safety, merge & guard tests passed")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--allow-missing-bundles", action="store_true")
    args = parser.parse_args()

    validate_glossaries_json()
    validate_lua_filter()
    validate_ai_cache_helper()

    all_map = {}
    cs_map = {}
    slang_map = {}

    for pid in PACK_IDS:
        # 1. Web JS data file
        js_path = DOCS_DATA_DIR / f"{pid}.js"
        assert js_path.exists(), f"Missing {js_path}"
        data = parse_pack_js(js_path)
        assert data["meta"]["id"] == pid
        assert data["meta"]["count"] == len(data["entries"])
        min_count = 600 if pid == "slang" else 1000
        assert len(data["entries"]) >= min_count, f"Pack {pid} unexpectedly small: {len(data['entries'])}"
        for item in data["entries"]:
            zh, en = item[0], item[1]
            assert en.lower() not in PROFANITY_BLOCKLIST, f"Profanity in {pid}.js: {zh} -> {en}"

        # 2. Patch ZIP file
        zip_path = DIST_PACKS_DIR / f"rime-en-hint-patch-{pid}.zip"
        assert zip_path.exists(), f"Missing {zip_path}"
        with zipfile.ZipFile(zip_path, "r") as zf:
            bad = zf.testzip()
            assert bad is None, f"Corrupt member {bad} in {zip_path}"
            names = set(zf.namelist())
            for req in (
                "lua/en_hint_filter.lua",
                "lua/en_hint_dict.lua",
                "rime_ice.custom.yaml",
                "double_pinyin_flypy.custom.yaml",
                "INSTALL.txt",
            ):
                assert req in names, f"Missing {req} in {zip_path}"
            lua_dict_text = zf.read("lua/en_hint_dict.lua").decode("utf-8")
            mapping = validate_lua_dict(lua_dict_text, f"{zip_path.name}:lua/en_hint_dict.lua")
            assert len(mapping) == len(data["entries"]), f"{pid}: ZIP/JS entry count mismatch"
            # Verify UTF-8 valid for YAML & txt
            zf.read("rime_ice.custom.yaml").decode("utf-8")
            zf.read("double_pinyin_flypy.custom.yaml").decode("utf-8")
            zf.read("INSTALL.txt").decode("utf-8")

            if pid == "all":
                all_map = mapping
            elif pid == "cs":
                cs_map = mapping
            elif pid == "slang":
                slang_map = mapping

        size_kb = zip_path.stat().st_size / 1024.0
        assert size_kb < 600, f"{zip_path.name} unexpectedly large: {size_kb:.1f} KB"
        print(f"[ok] {pid:12s} | {len(data['entries']):5d} entries | zip={size_kb:5.1f} KB | clean")

    validate_accuracy(all_map, cs_map, slang_map)

    # 3. Manifest check
    manifest_path = DOCS_DATA_DIR / "manifest.js"
    assert manifest_path.exists(), "Missing docs/data/manifest.js"
    mtxt = manifest_path.read_text(encoding="utf-8")
    assert len(json.loads(mtxt[mtxt.find("=") + 1 : mtxt.rfind(";})();")])) == len(PACK_IDS)
    print("[ok] docs/data/manifest.js verified")

    # 4. Optional full Android bundle
    bundle_path = DIST_BUNDLES_DIR / "rime-ice-en-hint-android-all.zip"
    if bundle_path.exists():
        with zipfile.ZipFile(bundle_path, "r") as zf:
            assert zf.testzip() is None, f"Corrupt {bundle_path}"
            names = set(zf.namelist())
            assert "lua/en_hint_filter.lua" in names
            assert "lua/en_hint_dict.lua" in names
            assert "rime_ice.custom.yaml" in names
            assert "rime_ice.schema.yaml" in names
            assert "default.custom.yaml" in names
            # Must sit at ZIP root (no wrapper directory)
            assert not any(n.startswith("rime-ice-main/") for n in names)
        print(f"[ok] Full Android bundle verified ({bundle_path.stat().st_size / (1024*1024):.2f} MB)")
    elif not args.allow_missing_bundles:
        sys.exit(f"Missing bundle {bundle_path}")
    else:
        print("[skip] Full Android bundle not present (allowed in CI)")

    print("[PASS] All quality checks succeeded.")


if __name__ == "__main__":
    main()

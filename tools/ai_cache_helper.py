#!/usr/bin/env python3
"""
Optional BYOK AI translation & persistent cache helper for 词影 · Rime En-Hint.

Zero third-party dependencies (pure Python 3.12 stdlib).
- Keeps core Rime Lua plugin 100% offline.
- Checks local JSON cache BEFORE calling any OpenAI-compatible /chat/completions API.
- Never re-translates already cached words.
- Exports cached entries directly to `lua/en_hint_user.lua` (upgrade-safe override layer).

Usage:
  python tools/ai_cache_helper.py 乐子 魔怔 低质
  python tools/ai_cache_helper.py --rime-dir "%APPDATA%\\Rime" 碳水 乐子人
  python tools/ai_cache_helper.py --list
"""

from __future__ import annotations

import argparse
import datetime as _dt
import json
import os
import re
import sys
import urllib.error
import urllib.request
from pathlib import Path
from typing import Callable, Dict, List, Optional, Tuple

TOOLS_DIR = Path(__file__).resolve().parent
DEFAULT_CONFIG_PATH = TOOLS_DIR / "ai_config.json"
DEFAULT_CACHE_PATH = TOOLS_DIR / "ai_cache.json"

SYSTEM_PROMPT = (
    "You are a concise Chinese-to-English vocabulary assistant for an input method candidate bar. "
    "For each Chinese word or slang term given, return a JSON array ONLY (no extra prose) where each item has:\n"
    '{"zh":"原中文","en":"most natural concise English word or 2-3 word phrase","phonetic":"IPA without slashes","meaning":"concise Chinese meaning/usage note under 20 chars"}\n'
    "Prefer authentic everyday/modern spoken English when translating slang."
)

FENCE_RE = re.compile(r"```(?:json)?\s*([\s\S]*?)```", re.IGNORECASE)
LUA_ENTRY_RE = re.compile(r'^\s*\["((?:\\.|[^"\\])*)"\]\s*=\s*"((?:\\.|[^"\\])*)",\s*$')
LOCAL_URL_RE = re.compile(r"^https?://(?:localhost|127\.0\.0\.1)(?::\d+)?(?:/|$)", re.IGNORECASE)
BATCH_SIZE = 25


def unescape_lua_str(s: str) -> str:
    return s.replace("\\t", "\t").replace('\\"', '"').replace("\\\\", "\\")


def escape_lua_str(s: str) -> str:
    return (
        str(s)
        .replace("\\", "\\\\")
        .replace('"', '\\"')
        .replace("\r", "")
        .replace("\n", "")
        .replace("\t", "\\t")
    )


def load_config(config_path: Path = DEFAULT_CONFIG_PATH) -> dict:
    cfg = {
        "base_url": "https://api.deepseek.com/v1",
        "api_key": "",
        "model": "deepseek-chat",
    }
    if config_path.exists():
        loaded = json.loads(config_path.read_text(encoding="utf-8"))
        for k in ("base_url", "api_key", "model"):
            if loaded.get(k):
                cfg[k] = str(loaded[k]).strip()

    # Environment variable overrides take precedence
    if os.environ.get("RIME_AI_BASE_URL"):
        cfg["base_url"] = os.environ["RIME_AI_BASE_URL"].strip()
    if os.environ.get("RIME_AI_API_KEY"):
        cfg["api_key"] = os.environ["RIME_AI_API_KEY"].strip()
    if os.environ.get("RIME_AI_MODEL"):
        cfg["model"] = os.environ["RIME_AI_MODEL"].strip()
    return cfg


def load_cache(cache_path: Path = DEFAULT_CACHE_PATH) -> Dict[str, dict]:
    if not cache_path.exists():
        return {}
    raw = json.loads(cache_path.read_text(encoding="utf-8"))
    if isinstance(raw, dict):
        return raw
    return {}


def save_cache(cache: Dict[str, dict], cache_path: Path = DEFAULT_CACHE_PATH) -> None:
    cache_path.parent.mkdir(parents=True, exist_ok=True)
    cache_path.write_text(json.dumps(cache, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def parse_ai_json(text: str) -> List[dict]:
    """Parse JSON array, single object, or wrapper object from LLM output."""
    cleaned = str(text or "").strip()
    fence = FENCE_RE.search(cleaned)
    if fence:
        cleaned = fence.group(1).strip()
    else:
        # Fallback: slice outermost JSON array or object if surrounded by brief prose
        l_arr = cleaned.find("[")
        r_arr = cleaned.rfind("]")
        l_obj = cleaned.find("{")
        r_obj = cleaned.rfind("}")
        if l_arr != -1 and r_arr > l_arr and (l_obj == -1 or l_arr < l_obj):
            cleaned = cleaned[l_arr : r_arr + 1]
        elif l_obj != -1 and r_obj > l_obj:
            cleaned = cleaned[l_obj : r_obj + 1]

    data = json.loads(cleaned)
    if isinstance(data, dict):
        if data.get("zh") and data.get("en"):
            data = [data]
        else:
            unwrapped = None
            for key in ("items", "results", "data", "words", "translations"):
                if isinstance(data.get(key), list):
                    unwrapped = data[key]
                    break
            if unwrapped is None:
                for val in data.values():
                    if isinstance(val, list):
                        unwrapped = val
                        break
            if unwrapped is None:
                raise ValueError("Expected JSON array or {zh, en} object from AI response")
            data = unwrapped
    if not isinstance(data, list):
        raise ValueError("Expected JSON array from AI response")

    out: List[dict] = []
    for item in data:
        if not isinstance(item, dict):
            continue
        zh = str(item.get("zh") or "").strip()
        en = str(item.get("en") or "").strip()
        ph = str(item.get("phonetic") or "").strip().strip("/").replace("\t", " ")
        meaning = str(item.get("meaning") or "").strip()
        if zh and en:
            out.append({"zh": zh, "en": en, "phonetic": ph, "meaning": meaning})
    return out


def default_fetcher(words: List[str], cfg: dict) -> List[dict]:
    base = str(cfg.get("base_url") or "").strip().rstrip("/")
    if not re.match(r"^https?://", base, re.IGNORECASE):
        raise ValueError(f"无效的 base_url（必须以 http:// 或 https:// 开头）：{base!r}")
    api_key = str(cfg.get("api_key") or "").strip()
    if not api_key and not LOCAL_URL_RE.match(base):
        raise ValueError("未配置 API Key：请在 tools/ai_config.json 填写 api_key 或设置环境变量 RIME_AI_API_KEY。")

    url = base if base.endswith("/chat/completions") else f"{base}/chat/completions"
    payload = {
        "model": cfg["model"],
        "temperature": 0.2,
        "messages": [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": json.dumps(words, ensure_ascii=False)},
        ],
    }
    headers = {"Content-Type": "application/json"}
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"

    req = urllib.request.Request(
        url,
        data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
        headers=headers,
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            body = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", errors="replace")[:300]
        raise RuntimeError(f"HTTP {exc.code} from {url}: {detail}") from exc

    content = body["choices"][0]["message"]["content"]
    return parse_ai_json(content)


def read_existing_user_lua(lua_path: Path) -> Dict[str, Tuple[str, str]]:
    """Read existing ["zh"] = "en[\\tphonetic]" entries so manual user words are preserved."""
    if not lua_path.exists():
        return {}
    existing: Dict[str, Tuple[str, str]] = {}
    for line in lua_path.read_text(encoding="utf-8", errors="replace").splitlines():
        m = LUA_ENTRY_RE.match(line)
        if not m:
            continue
        zh = unescape_lua_str(m.group(1)).strip()
        raw_val = unescape_lua_str(m.group(2))
        if "\t" in raw_val:
            en, ph = raw_val.split("\t", 1)
        else:
            en, ph = raw_val, ""
        en = en.strip()
        ph = ph.strip().strip("/")
        if zh and en:
            existing[zh] = (en, ph)
    return existing


def write_user_lua(cache: Dict[str, dict], out_path: Path) -> int:
    """Incrementally merge AI cache entries into out_path without losing hand-written entries."""
    out_path.parent.mkdir(parents=True, exist_ok=True)
    merged: Dict[str, Tuple[str, str]] = read_existing_user_lua(out_path)
    for zh, item in cache.items():
        if not isinstance(item, dict):
            continue
        en = str(item.get("en") or "").strip()
        ph = str(item.get("phonetic") or "").strip().strip("/").replace("\t", " ")
        if zh and en:
            merged[zh] = (en, ph)

    lines = [
        "-- 词影 · Rime En-Hint User Override Dictionary (AI Cache Merged)",
        f"-- Total entries: {len(merged)}",
        '-- Format: ["中文"] = "english" or "english\\tphonetic"',
        "return {",
    ]
    for zh in sorted(merged.keys()):
        en, ph = merged[zh]
        val = f"{en}\t{ph}" if ph else en
        lines.append(f'  ["{escape_lua_str(zh)}"] = "{escape_lua_str(val)}",')
    lines.append("}")
    lines.append("")
    out_path.write_text("\n".join(lines), encoding="utf-8")
    return len(merged)


def translate_words(
    words: List[str],
    cfg: dict,
    cache_path: Path = DEFAULT_CACHE_PATH,
    fetcher: Optional[Callable[[List[str], dict], List[dict]]] = None,
) -> Tuple[List[dict], List[str], List[str]]:
    """
    Cache-first translation.
    Returns (results, cache_hit_words, newly_fetched_words).
    """
    # Deduplicate preserving order
    unique_words: List[str] = []
    seen = set()
    for w in words:
        s = str(w).strip()
        if s and s not in seen:
            seen.add(s)
            unique_words.append(s)

    cache = load_cache(cache_path)
    hits: List[str] = []
    misses: List[str] = []
    for w in unique_words:
        if w in cache:
            hits.append(w)
        else:
            misses.append(w)

    if misses:
        fn = fetcher or default_fetcher
        now_iso = _dt.datetime.now().isoformat(timespec="seconds")
        for i in range(0, len(misses), BATCH_SIZE):
            chunk = misses[i : i + BATCH_SIZE]
            fetched = fn(chunk, cfg)
            for item in fetched:
                zh = item["zh"]
                cache[zh] = {
                    "en": item["en"],
                    "phonetic": item.get("phonetic") or "",
                    "meaning": item.get("meaning") or "",
                    "updated_at": now_iso,
                }
        save_cache(cache, cache_path)

    results: List[dict] = []
    for w in unique_words:
        if w in cache:
            entry = dict(cache[w])
            entry["zh"] = w
            entry["cached"] = w in hits
            results.append(entry)
    return results, hits, misses


def main() -> None:
    parser = argparse.ArgumentParser(description="BYOK AI translation & persistent cache helper for Rime En-Hint.")
    parser.add_argument("words", nargs="*", help="Chinese words or slang terms to translate")
    parser.add_argument("--config", type=Path, default=DEFAULT_CONFIG_PATH, help="Path to ai_config.json")
    parser.add_argument("--cache", type=Path, default=DEFAULT_CACHE_PATH, help="Path to ai_cache.json")
    parser.add_argument("--rime-dir", type=Path, default=None, help="Rime user directory to write lua/en_hint_user.lua")
    parser.add_argument("--export-lua", type=Path, default=None, help="Custom output path for en_hint_user.lua")
    parser.add_argument("--list", action="store_true", help="List all cached AI translations and exit")
    args = parser.parse_args()

    if args.list:
        cache = load_cache(args.cache)
        if not cache:
            print("缓存为空。")
            return
        print(f"共缓存 {len(cache)} 条词条（{args.cache}）：")
        for zh in sorted(cache.keys()):
            item = cache[zh]
            ph = f" /{item['phonetic']}/" if item.get("phonetic") else ""
            meaning = f" — {item['meaning']}" if item.get("meaning") else ""
            print(f"  {zh} -> {item['en']}{ph}{meaning}")
        return

    if not args.words:
        parser.print_help()
        return

    cfg = load_config(args.config)
    results, hits, misses = translate_words(args.words, cfg, args.cache)

    if hits:
        print(f"[cache hit] {len(hits)} 个词直接复用本地缓存，未发起 API 请求：{', '.join(hits)}")
    if misses:
        print(f"[api fetch] {len(misses)} 个新词已完成翻译并写入缓存：{', '.join(misses)}")

    for item in results:
        tag = "缓存" if item.get("cached") else "新增"
        ph = f" /{item['phonetic']}/" if item.get("phonetic") else ""
        meaning = f" — {item['meaning']}" if item.get("meaning") else ""
        print(f"  [{tag}] {item['zh']} -> {item['en']}{ph}{meaning}")

    cache = load_cache(args.cache)
    lua_target: Optional[Path] = args.export_lua
    if lua_target is None and args.rime_dir is not None:
        lua_target = args.rime_dir / "lua" / "en_hint_user.lua"
    if lua_target is not None:
        total = write_user_lua(cache, lua_target)
        print(f"[lua] 已增量合并 {lua_target}（共 {total} 条），请重新部署 Rime 生效。")


if __name__ == "__main__":
    main()

# Rime En-Hint (词影)

[中文](README.md) | English

**Subtle, zero-latency offline English word hints next to Chinese Rime candidates — while still committing pure Chinese text.**

A cross-platform **librime-lua** plugin bundled with **9 curated exam/domain vocabulary packs** and a **zero-dependency browser Pack Builder** that works both on GitHub Pages and offline via `file://`.

- **Cross-platform**: One `lua/en_hint_filter.lua` for Android (`fcitx5-android`), Windows (`Weasel`), macOS (`Squirrel`), iOS (`Hamster`), and Linux (`fcitx5-rime` / `ibus-rime`). Compatible with Lua 5.1 / 5.3 / 5.4 / LuaJIT.
- **Zero-distraction UX**: Hints live solely in `cand.comment` with a built-in `en_hint` toggle (`英开 / 英关`) and optional `Ctrl+Shift+E` hotkey.
- **Anti-noise reverse mapping**: Frequency-weighted sense scoring, domain tag filtering, profanity blocking, plus 770+ hand-curated everyday & CS/AI terms.
- **Upgrade-safe overrides**: Put custom words into `lua/en_hint_user.lua` so dictionary upgrades never overwrite your personal vocabulary.
- **Zero-backend Pack Builder**: Open `docs/index.html` to mix exam packs, search entries, import `.txt`/`.csv` wordlists, preview Android/macOS/Windows skins live, and export ready-to-import `.zip` patches locally.

## Included Vocabulary Packs

| Pack ID | Scope | Entries | Patch ZIP |
| :--- | :--- | ---: | ---: |
| `zk` | Middle School Exam (中考) | 4,029 | 47.0 KB |
| `gk` | Gaokao (高考) | 7,030 | 86.5 KB |
| `cet4` | CET-4 (四级) | 6,822 | 87.0 KB |
| `cet6` | CET-6 (六级) | 8,174 | 107.6 KB |
| `ky` | Postgraduate Exam (考研) | 7,886 | 102.0 KB |
| `ielts_toefl` | IELTS / TOEFL | 11,007 | 147.4 KB |
| `cs` | Software Eng / AI / LLM | 2,457 | 39.2 KB |
| `slang` | Modern Spoken / Internet Slang (2024–2026) | 1,236 | 26.9 KB |
| `all` | Curated Combined Pack | 11,042 | 144.7 KB |

## Optional BYOK AI Lookup & Auto-Cache

The core Rime Lua plugin remains **100% offline**. For unindexed terms, two optional OpenAI-compatible helpers check local cache first (never re-translating cached words) and export to `lua/en_hint_user.lua`:
- **Web Builder panel** in `docs/index.html` (stores API key & cache in local browser `localStorage` only)
- **Zero-dependency CLI** `tools/ai_cache_helper.py` (see `tools/ai_config.example.json`; secrets/cache are gitignored)

## Quick Build & Test

```bash
python scripts/build_packs.py --ecdict /path/to/ecdict-sqlite-28.zip
python tests/test_quality.py
node tests/test_web_zip.mjs
```

See [README.md](README.md) (Chinese) and [docs/PLATFORMS.md](docs/PLATFORMS.md) for platform-specific installation paths and YAML configuration options.

## Credits & License

Built on top of [iDvel/rime-ice](https://github.com/iDvel/rime-ice) and [skywind3000/ECDICT](https://github.com/skywind3000/ECDICT).  
Released under the [MIT License](LICENSE) © 2026 代子胡 · 逐光工作室 (Uranus).

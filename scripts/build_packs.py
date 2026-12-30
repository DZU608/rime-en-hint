#!/usr/bin/env python3
"""
Deterministic build pipeline for 词影 · Rime En-Hint.

Reads ECDICT SQLite database (from ecdict-sqlite-28.zip or a raw .db file),
applies strict anti-noise reverse mapping and curated glossaries, and emits:
  1. docs/data/<pack>.js           (for GitHub Pages & offline file:// builder)
  2. docs/data/manifest.js         (pack metadata & sample pairs)
  3. dist/packs/rime-en-hint-patch-<pack>.zip  (GitHub Release patch ZIPs)
  4. dist/bundles/rime-ice-en-hint-android-all.zip (optional, --bundle-rime-ice)
"""

from __future__ import annotations

import argparse
import json
import math
import os
import re
import sqlite3
import tempfile
import zipfile
from pathlib import Path
from typing import Dict, List, Optional, Tuple

REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_ECDICT = Path(os.environ.get("RIME_EN_HINT_ECDICT", str(REPO_ROOT / "sources" / "ecdict-sqlite-28.zip")))
DEFAULT_RIME_ICE = Path(os.environ.get("RIME_EN_HINT_RIME_ICE", str(REPO_ROOT / "sources" / "rime-ice-main.zip")))

DATA_DIR = REPO_ROOT / "data"
LUA_FILTER_PATH = REPO_ROOT / "lua" / "en_hint_filter.lua"
PATCHES_DIR = REPO_ROOT / "patches"
DOCS_DATA_DIR = REPO_ROOT / "docs" / "data"
DIST_PACKS_DIR = REPO_ROOT / "dist" / "packs"
DIST_BUNDLES_DIR = REPO_ROOT / "dist" / "bundles"

EN_WORD_RE = re.compile(r"^[a-z]{2,20}$")
CJK_GLOSS_RE = re.compile(r"^[\u4e00-\u9fff]{2,4}$")
POS_PREFIX_RE = re.compile(
    r"^(?:n|vt|vi|v|a|adj|adv|prep|conj|pron|num|art|int|interj|aux|pl|abbr)\.\s*",
    re.IGNORECASE,
)
BRACKET_RE = re.compile(r"\([^)]*\)|（[^）]*）|<[^>]*>|〈[^〉]*〉|\[[^\]]*\]|【[^】]*】")
SPLIT_RE = re.compile(r"[,，;；、/]+")
DOMAIN_TAG_RE = re.compile(r"\[[^\]]+\]")

NON_CS_BLOCK_TAGS = {
    "[医]", "[法]", "[化]", "[生]", "[地]", "[建]", "[机]", "[电]", "[经]",
    "[军]", "[物]", "[数]", "[音]", "[体]", "[宗]", "[史]", "[语]", "[古]",
    "[俚]", "[方]", "[口]", "[罕]", "[废]", "[美]", "[英]", "[拉]", "[人名]",
    "[地名]", "[网络]", "[计]", "[矿]", "[农]", "[牧]", "[航]", "[海]", "[林]",
    "[冶]", "[塑]", "[纺]", "[食]", "[药]", "[心理]", "[哲]",
}

PROFANITY_BLOCKLIST = {
    "damn", "damned", "damnit", "hell", "fuck", "fucked", "fucker", "fucking",
    "shit", "shitty", "bitch", "bastard", "crap", "crappy", "ass", "asshole",
    "arse", "dick", "cock", "cunt", "piss", "pissed", "whore", "slut", "porn",
    "porno", "boob", "boobs", "tit", "tits", "sex", "sexy", "penis", "vagina",
    "nigger", "nigga", "fag", "faggot", "retard", "whorehouse", "semen", "sperm",
    "orgasm", "anal", "butt", "horny", "nude", "naked", "rapist", "rape",
    "prostitute", "brothel", "heroin", "cocaine", "nazi", "suck", "jerk",
    "stupid", "idiot", "moron", "turd", "scum", "pervert", "slutty",
}

CS_STOPWORDS = {
    "a", "an", "am", "are", "as", "at", "be", "by", "can", "do", "for", "from",
    "get", "go", "had", "has", "have", "he", "her", "his", "if", "in", "into",
    "is", "it", "its", "may", "me", "my", "no", "not", "of", "on", "or", "our",
    "out", "put", "run", "say", "see", "she", "so", "the", "to", "too", "up",
    "us", "was", "we", "who", "you", "your", "time", "man", "men", "one", "two",
    "end", "way", "day", "new", "old", "now", "all", "any", "off", "own", "per",
    "top", "use", "via", "yes", "yet", "let", "bar", "box", "bus", "car", "cut",
    "dot", "fat", "fit", "gap", "hit", "hot", "job", "key", "low", "map", "mix",
    "net", "pad", "pop", "raw", "red", "row", "set", "sub", "tab", "tag", "tip",
    "try", "win", "add", "age", "bad", "big", "bit", "bug", "cap", "cat", "cpu",
    "dos", "bad", "die", "god", "hat", "ice", "ill", "ink", "jam", "jar", "kid",
    "law", "lay", "leg", "lie", "lip", "lot", "mad", "non", "odd", "oil", "pay",
    "pen", "pet", "pie", "pin", "pit", "pot", "ram", "rat", "rod", "rub", "sad",
    "sea", "sin", "sir", "sit", "six", "sky", "son", "sum", "sun", "tax", "ten",
    "tie", "tin", "toe", "ton", "toy", "van", "war", "wet", "why", "wit", "yes",
}

SAFE_PARTICLE_ENDINGS = {
    "目的", "标的", "基地", "场地", "工地", "草地", "湿地", "高地", "洼地",
    "土地", "耕地", "领地", "阵地", "根据地", "目的地", "殖民地", "本地",
    "当地", "外地", "原地", "天地", "大地", "余地", "境地", "质地", "心得",
    "值得", "记得", "觉得", "显得", "变得", "懂得", "难得", "舍得", "过错",
    "人们", "我们", "你们", "他们", "她们", "它们", "别的", "有的", "是的",
    "真的", "好的", "对的", "白的", "黑的", "红的", "蓝的", "绿的", "黄的",
    "山地", "林地", "沙地", "盆地", "平地", "绿地", "雪地", "极地", "营地",
    "圣地", "产地", "驻地", "腹地", "故地", "空地", "园地", "田地", "菜地",
    "墓地", "各地", "遍地", "异地", "实地", "质地", "见地", "绝地", "泥地",
    "经过", "超过", "通过", "度过", "错过", "跳过", "绕过", "路过", "难过",
    "罪过", "功过", "悔过", "改过", "不过", "莫过", "过于", "过去", "过来",
    "所得", "取得", "获得", "赢得", "夺得", "测得", "求得", "使得", "免得",
    "省得", "怪得", "亏得", "乐得", "懒得", "恨得", "认得", "晓得", "记得",
}

BAD_SUBSTRINGS = (
    "某人", "某物", "某事", "之一", "一种", "一个", "一些", "一批", "一条",
    "一笔", "一窝", "一封", "令人", "使人", "加以", "予以", "处于", "带有",
    "关于", "属于", "用于", "之物", "之类", "之处", "之人", "的事", "的人",
    "的物", "地使", "不加", "非正式", "俚语", "粗话", "脏话", "委婉", "轻蔑",
    "缩写", "复数", "过去式", "现在分词", "批处理", "内部命令", "外部命令",
    "第一人称", "第二人称", "第三人称", "纵情于", "一巴掌", "一拳", "一脚",
    "一记", "一顿", "一瞥", "一阵", "一层", "一口", "一把", "一双", "一副",
    "一伙", "一串", "一叠", "一堆", "一束", "一朵", "一团", "一股", "一缕",
    "一片", "一块", "一滴", "一颗", "一粒", "一局", "一回", "一圈", "一册",
    "一打", "一卷", "一匙", "一脸", "图象", "扫雷", "校对员", "格式处理",
)

BAD_TRAILING_CHARS = ("的", "地", "得", "了", "着", "过", "们", "于")

SAFE_SHI_PREFIX = {"使用", "使命", "使馆", "使节", "使徒", "使者", "使得", "使唤", "使坏", "使劲"}
SAFE_YI_PREFIX = {
    "以上", "以下", "以后", "以前", "以内", "以外", "以来", "以及", "以为",
    "以便", "以免", "以防", "以致", "以至", "以此", "以往", "以期", "以示",
}

# Disallowed noisy automatic CS terms
CS_BAD_GLOSS_SUBSTR = ("命令", "地址转换", "总线", "晶闸管", "穿孔", "磁鼓", "磁带", "电传", "游戏")

PACK_DEFS = [
    {
        "id": "zk",
        "name": "中考核心",
        "shortName": "中考",
        "badge": "ZK",
        "description": "紧扣中考英语考纲高频基础词，适合初中生及日常极简提示。",
        "min_score": 40.0,
    },
    {
        "id": "gk",
        "name": "高考高频",
        "shortName": "高考",
        "badge": "GK",
        "description": "覆盖中考与高考双阶段核心词汇，稳固中学阶段高频表达。",
        "min_score": 40.0,
    },
    {
        "id": "cet4",
        "name": "大学四级",
        "shortName": "四级",
        "badge": "CET-4",
        "description": "大学英语四级考试核心词表，兼顾阅读高频与写作常用词。",
        "min_score": 38.0,
    },
    {
        "id": "cet6",
        "name": "大学六级",
        "shortName": "六级",
        "badge": "CET-6",
        "description": "大学英语六级进阶词汇，适合备考与学术/职场表达升级。",
        "min_score": 36.0,
    },
    {
        "id": "ky",
        "name": "考研英语",
        "shortName": "考研",
        "badge": "KY",
        "description": "考研英语大纲重点词汇，过滤生僻释义，保留最常考义项。",
        "min_score": 36.0,
    },
    {
        "id": "ielts_toefl",
        "name": "雅思 / 托福",
        "shortName": "雅思托福",
        "badge": "I/T",
        "description": "IELTS 与 TOEFL 学术及生活高频词，助力留学备考无感复现。",
        "min_score": 35.0,
    },
    {
        "id": "cs",
        "name": "程序员 / AI",
        "shortName": "程序员/AI",
        "badge": "CS/AI",
        "description": "400+ 精校现代开发、系统架构与 LLM 术语，叠加精选计算机词条。",
        "min_score": 34.0,
    },
    {
        "id": "slang",
        "name": "地道口语",
        "shortName": "口语热词",
        "badge": "SLANG",
        "description": "1200+ 2024–2026 热门口语、美英活人俚语、游戏/职场/聊天高频表达，告别过时教材词。",
        "min_score": 0.0,
    },
    {
        "id": "all",
        "name": "全量精选",
        "shortName": "全量精选",
        "badge": "ALL",
        "description": "汇总中考/高考/四六级/考研/牛津3000/柯林斯高频词 + 科技精校词库。",
        "min_score": 38.0,
    },
]

INSTALL_TXT = """词影 · Rime En-Hint 补丁包安装说明
==================================

目录说明：
- lua/en_hint_filter.lua    核心 Lua 滤镜（跨平台离线运行）
- lua/en_hint_dict.lua      中英提示词典（含音标数据）
- *.custom.yaml             方案补丁（默认挂载到雾凇全拼/小鹤双拼）

五端安装路径（将本压缩包根目录下的 lua/ 和 *.custom.yaml 合并进去，再重新部署）：
1. Android (fcitx5-android)
   将文件合并到 /sdcard/Android/data/org.fcitx.fcitx5.android/files/data/rime/（MT 管理器或 USB adb）→ 切出 Fcitx5 键盘点顶部「...」状态区域（或 Fcitx5 → 附加组件 → 中州韵）→ 重新部署
2. Windows (小狼毫 Weasel)
   右键状态栏「中」图标 → 用户文件夹 → 覆盖/合并 → 重新部署
3. macOS (鼠须管 Squirrel)
   ~/Library/Rime/ → 覆盖/合并 → 点击状态栏菜单「重新部署」
4. iOS (仓输入法 Hamster)
   在「文件」App 中放入 仓输入法/Rime/ → 返回 App → 重新部署
5. Linux (fcitx5-rime)
   ~/.local/share/fcitx5/rime/ → 覆盖/合并 → 重新部署

提示：
- 候选栏默认显示英文，上屏仍为纯中文；
- 状态栏/方案选单内置「英开 / 英关」开关，可随时一键关闭；
- 如需升级词库时保留个人词条，请把自定义词条放入 lua/en_hint_user.lua。
"""


def load_glossary(path: Path) -> Dict[str, Tuple[str, str]]:
    raw = json.loads(path.read_text(encoding="utf-8"))
    out: Dict[str, Tuple[str, str]] = {}
    for zh, val in raw.items():
        if isinstance(val, list):
            en = str(val[0]).strip()
            ph = str(val[1]).strip() if len(val) > 1 and val[1] else ""
        else:
            en = str(val).strip()
            ph = ""
        if zh and en:
            out[zh.strip()] = (en, ph)
    return out


def clean_phonetic(ph: Optional[str]) -> str:
    if not ph:
        return ""
    s = ph.strip().strip("/").replace("\t", " ").replace("\r", "").replace("\n", "")
    # Normalize common ECDICT schwa lookalike 'ә' -> 'ə'
    s = s.replace("ә", "ə")
    return s[:36]


def is_clean_gloss(gloss: str, cs_mode: bool = False) -> bool:
    if not CJK_GLOSS_RE.match(gloss):
        return False
    for bad in BAD_SUBSTRINGS:
        if bad in gloss:
            return False
    if gloss[-1] in BAD_TRAILING_CHARS and gloss not in SAFE_PARTICLE_ENDINGS:
        return False
    if gloss.startswith("使") and gloss not in SAFE_SHI_PREFIX:
        return False
    if gloss.startswith("以") and gloss not in SAFE_YI_PREFIX:
        return False
    if gloss.startswith("受") and len(gloss) >= 4:
        return False
    if gloss.endswith("状物") or gloss.endswith("人员"):
        return False
    if cs_mode:
        for bad in CS_BAD_GLOSS_SUBSTR:
            if bad in gloss:
                return False
    return True


def parse_senses(translation: str, cs_mode: bool = False) -> List[Tuple[str, int, int]]:
    """Return list of (zh_gloss, line_idx, gloss_idx)."""
    results: List[Tuple[str, int, int]] = []
    if not translation:
        return results

    lines = translation.replace("\r\n", "\n").replace("\r", "\n").split("\n")
    effective_line_idx = 0

    for raw_line in lines:
        line = raw_line.strip()
        if not line:
            continue

        if cs_mode:
            if "[计]" not in line:
                continue
            # Extract text starting right after [计]
            line = line.split("[计]", 1)[1].strip()
        else:
            tags = DOMAIN_TAG_RE.findall(line)
            if any(t in NON_CS_BLOCK_TAGS for t in tags):
                continue

        # Strip optional leading POS prefix
        line = POS_PREFIX_RE.sub("", line).strip()
        # Strip bracketed/parenthetical explanations
        line = BRACKET_RE.sub("", line).strip()
        if not line:
            continue

        if effective_line_idx >= 3:
            break

        parts = SPLIT_RE.split(line)
        gloss_idx = 0
        for p in parts:
            g = p.strip(" .。:：!！?？\"'“”‘’")
            if not g:
                continue
            if gloss_idx >= 3:
                break
            if is_clean_gloss(g, cs_mode=cs_mode):
                results.append((g, effective_line_idx, gloss_idx))
                gloss_idx += 1

        if gloss_idx > 0:
            effective_line_idx += 1

    return results


def compute_score(
    line_idx: int,
    gloss_idx: int,
    frq: int,
    bnc: int,
    oxford: int,
    collins: int,
    en_len: int,
) -> float:
    l_w = 1.0 if line_idx == 0 else (0.65 if line_idx == 1 else 0.40)
    g_w = 1.0 if gloss_idx == 0 else (0.68 if gloss_idx == 1 else 0.42)
    sense_weight = l_w * g_w

    ranks = [r for r in (bnc, frq) if r and r > 0]
    rank = min(ranks) if ranks else 50000
    freq_score = max(0.0, 30.0 - math.log2(rank + 1) * 2.2)

    authority_bonus = (12.0 if oxford == 1 else 0.0) + max(0, collins) * 3.0
    len_penalty = max(0, en_len - 10) * 0.8
    return sense_weight * 55.0 + freq_score + authority_bonus - len_penalty


def escape_lua_str(s: str) -> str:
    return (
        s.replace("\\", "\\\\")
        .replace('"', '\\"')
        .replace("\r", "")
        .replace("\n", "")
        .replace("\t", "\\t")
    )


def serialize_lua_dict(entries: List[Tuple[str, str, str]], pack_name: str, pack_id: str) -> str:
    lines = [
        f"-- 词影 · Rime En-Hint Dictionary Pack: {pack_name} ({pack_id})",
        f"-- Total entries: {len(entries)}",
        "-- Format: [\"中文\"] = \"english\" or \"english\\tphonetic\"",
        "return {",
    ]
    for zh, en, ph in entries:
        val = f"{en}\t{ph}" if ph else en
        lines.append(f'  ["{escape_lua_str(zh)}"] = "{escape_lua_str(val)}",')
    lines.append("}")
    lines.append("")
    return "\n".join(lines)


def resolve_ecdict_db(ecdict_path: Path, tmp_dir: Path) -> Path:
    if ecdict_path.suffix.lower() == ".zip":
        with zipfile.ZipFile(ecdict_path, "r") as zf:
            db_members = [m for m in zf.namelist() if m.endswith(".db")]
            if not db_members:
                raise FileNotFoundError(f"No .db file found inside {ecdict_path}")
            return Path(zf.extract(db_members[0], tmp_dir))
    return ecdict_path


def extract_pack_candidates(
    conn: sqlite3.Connection,
) -> Dict[str, Dict[str, Tuple[float, str, str]]]:
    """Single pass over stardict to score (zh -> (score, en, phonetic)) for all 8 packs."""
    best: Dict[str, Dict[str, Tuple[float, str, str]]] = {p["id"]: {} for p in PACK_DEFS}
    min_scores = {p["id"]: p["min_score"] for p in PACK_DEFS}

    def update(pack_id: str, zh: str, score: float, en: str, ph: str) -> None:
        if score < min_scores[pack_id]:
            return
        d = best[pack_id]
        prev = d.get(zh)
        if prev is None or score > prev[0]:
            d[zh] = (score, en, ph)

    cur = conn.cursor()
    query = """
        SELECT word, phonetic, translation, tag, oxford, collins, frq, bnc
        FROM stardict
        WHERE translation IS NOT NULL AND translation != ''
          AND (
            (tag IS NOT NULL AND tag != '')
            OR oxford = 1
            OR collins >= 3
            OR (translation LIKE '%[计]%' AND frq > 0)
          )
    """

    for word, phonetic, translation, tag, oxford, collins, frq, bnc in cur.execute(query):
        if not word:
            continue
        w = word.strip()
        if w != w.lower() or not EN_WORD_RE.match(w):
            continue
        if w in PROFANITY_BLOCKLIST:
            continue

        tags = set((tag or "").split())
        ox = 1 if oxford == 1 else 0
        col = int(collins) if collins is not None else 0
        frq_v = int(frq) if frq is not None else 0
        bnc_v = int(bnc) if bnc is not None else 0
        ph = clean_phonetic(phonetic)

        target_packs: List[str] = []
        if "zk" in tags:
            target_packs.append("zk")
            target_packs.append("gk")
        elif "gk" in tags:
            target_packs.append("gk")
        if "cet4" in tags:
            target_packs.append("cet4")
        if "cet6" in tags:
            target_packs.append("cet6")
        if "ky" in tags:
            target_packs.append("ky")
        if "ielts" in tags or "toefl" in tags:
            target_packs.append("ielts_toefl")
        if ("zk" in tags or "gk" in tags or "cet4" in tags or "cet6" in tags or "ky" in tags or ox == 1 or col >= 3):
            target_packs.append("all")

        if target_packs:
            senses = parse_senses(translation, cs_mode=False)
            for zh, line_idx, gloss_idx in senses:
                score = compute_score(line_idx, gloss_idx, frq_v, bnc_v, ox, col, len(w))
                for pid in target_packs:
                    update(pid, zh, score, w, ph)

        # Strict CS extraction
        if "[计]" in translation and frq_v > 0 and w not in CS_STOPWORDS:
            if w.isalpha() and len(w) >= 3:
                cs_senses = parse_senses(translation, cs_mode=True)
                for zh, line_idx, gloss_idx in cs_senses:
                    score = compute_score(line_idx, gloss_idx, frq_v, bnc_v, ox, col, len(w))
                    update("cs", zh, score, w, ph)

    return best


def finalize_pack(
    pack_id: str,
    raw_map: Dict[str, Tuple[float, str, str]],
    curated: Dict[str, Tuple[str, str]],
    cs_glossary: Dict[str, Tuple[str, str]],
    slang_glossary: Dict[str, Tuple[str, str]],
) -> List[Tuple[str, str, str]]:
    if pack_id == "slang":
        merged: Dict[str, Tuple[str, str]] = dict(slang_glossary)
    else:
        merged = {zh: (en, ph) for zh, (_score, en, ph) in raw_map.items()}

    if pack_id == "cs":
        # Curated CS glossary has highest priority; omit irrelevant non-CS everyday overrides
        for zh, pair in cs_glossary.items():
            merged[zh] = pair
    elif pack_id == "slang":
        pass
    elif pack_id == "all":
        for zh, pair in cs_glossary.items():
            merged[zh] = pair
        for zh, pair in curated.items():
            merged[zh] = pair
    else:
        # Exam packs: apply curated overrides whenever the Chinese word already exists
        # OR belongs to core everyday words that students encounter constantly.
        for zh, pair in curated.items():
            if zh in merged or pack_id in ("zk", "gk", "cet4"):
                merged[zh] = pair

    # Hard guard: ensure zero profanity leaks even through unexpected paths
    cleaned: Dict[str, Tuple[str, str]] = {}
    for zh, (en, ph) in merged.items():
        if en.lower() in PROFANITY_BLOCKLIST:
            continue
        cleaned[zh] = (en, ph)

    return sorted(((zh, en, ph) for zh, (en, ph) in cleaned.items()), key=lambda x: x[0])


def build_patch_zip(pack_def: dict, lua_dict_text: str, out_path: Path) -> None:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    lua_filter_text = LUA_FILTER_PATH.read_text(encoding="utf-8")
    rime_ice_patch = (PATCHES_DIR / "rime_ice.custom.yaml").read_text(encoding="utf-8")
    flypy_patch = (PATCHES_DIR / "double_pinyin_flypy.custom.yaml").read_text(encoding="utf-8")

    with zipfile.ZipFile(out_path, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
        zf.writestr("lua/en_hint_filter.lua", lua_filter_text.encode("utf-8"))
        zf.writestr("lua/en_hint_dict.lua", lua_dict_text.encode("utf-8"))
        zf.writestr("rime_ice.custom.yaml", rime_ice_patch.encode("utf-8"))
        zf.writestr("double_pinyin_flypy.custom.yaml", flypy_patch.encode("utf-8"))
        zf.writestr("INSTALL.txt", INSTALL_TXT.encode("utf-8"))


def build_android_full_bundle(
    rime_ice_zip: Path,
    lua_dict_text: str,
    out_path: Path,
) -> None:
    if not rime_ice_zip.exists():
        print(f"[warn] Skipping full bundle: {rime_ice_zip} not found")
        return

    out_path.parent.mkdir(parents=True, exist_ok=True)
    lua_filter_text = LUA_FILTER_PATH.read_text(encoding="utf-8")
    rime_ice_patch = (PATCHES_DIR / "rime_ice.custom.yaml").read_text(encoding="utf-8")
    default_custom = (
        "patch:\n"
        "  schema_list:\n"
        "    - schema: rime_ice\n"
        "  menu/page_size: 5\n"
    )

    with zipfile.ZipFile(rime_ice_zip, "r") as src_zf, zipfile.ZipFile(
        out_path, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6
    ) as dst_zf:
        members = src_zf.namelist()
        # Strip top-level wrapper folder (e.g., rime-ice-main/)
        prefix = ""
        if members and "/" in members[0]:
            first_top = members[0].split("/", 1)[0] + "/"
            if all(m.startswith(first_top) for m in members):
                prefix = first_top

        skip_prefixes = (".github/", "others/", "recipes/", ".git")
        skip_exact = {
            "README.md", "LICENSE", ".gitignore", "rime_ice.custom.yaml",
            "default.custom.yaml", "lua/en_hint_filter.lua", "lua/en_hint_dict.lua",
            "AGENTS.md",
        }
        written = set()
        for info in src_zf.infolist():
            if info.is_dir():
                continue
            rel = info.filename[len(prefix):] if prefix and info.filename.startswith(prefix) else info.filename
            if not rel or rel in skip_exact or rel.startswith(skip_prefixes):
                continue
            dst_zf.writestr(rel, src_zf.read(info.filename))
            written.add(rel)

        dst_zf.writestr("lua/en_hint_filter.lua", lua_filter_text.encode("utf-8"))
        dst_zf.writestr("lua/en_hint_dict.lua", lua_dict_text.encode("utf-8"))
        dst_zf.writestr("rime_ice.custom.yaml", rime_ice_patch.encode("utf-8"))
        dst_zf.writestr("default.custom.yaml", default_custom.encode("utf-8"))
        dst_zf.writestr("INSTALL.txt", INSTALL_TXT.encode("utf-8"))

    size_mb = out_path.stat().st_size / (1024 * 1024)
    print(f"[bundle] Built {out_path} ({size_mb:.2f} MB, {len(written) + 5} entries)")


def write_web_pack_js(pack_def: dict, entries: List[Tuple[str, str, str]], out_path: Path) -> int:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    compact_entries = [[zh, en, ph] if ph else [zh, en] for zh, en, ph in entries]
    payload = {
        "meta": {
            "id": pack_def["id"],
            "name": pack_def["name"],
            "shortName": pack_def["shortName"],
            "badge": pack_def["badge"],
            "description": pack_def["description"],
            "count": len(entries),
        },
        "entries": compact_entries,
    }
    js_content = (
        "(function(){window.__RIME_EN_HINT_PACKS__=window.__RIME_EN_HINT_PACKS__||{};"
        f'window.__RIME_EN_HINT_PACKS__[{json.dumps(pack_def["id"])}]='
        + json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
        + ";})();\n"
    )
    out_path.write_text(js_content, encoding="utf-8")
    return len(js_content.encode("utf-8"))


def write_manifest_js(manifest_items: List[dict], out_path: Path) -> None:
    js_content = (
        "(function(){window.__RIME_EN_HINT_MANIFEST__="
        + json.dumps(manifest_items, ensure_ascii=False, indent=2)
        + ";})();\n"
    )
    out_path.write_text(js_content, encoding="utf-8")


def write_templates_js(out_path: Path) -> None:
    payload = {
        "luaFilter": LUA_FILTER_PATH.read_text(encoding="utf-8"),
        "installTxt": INSTALL_TXT,
    }
    js_content = (
        "(function(){window.__RIME_EN_HINT_TEMPLATES__="
        + json.dumps(payload, ensure_ascii=False)
        + ";})();\n"
    )
    out_path.write_text(js_content, encoding="utf-8")


def main() -> None:
    parser = argparse.ArgumentParser(description="Build Rime En-Hint dictionary packs.")
    parser.add_argument("--ecdict", type=Path, default=DEFAULT_ECDICT, help="Path to ecdict-sqlite-28.zip or stardict.db")
    parser.add_argument("--rime-ice", type=Path, default=DEFAULT_RIME_ICE, help="Path to rime-ice-main.zip")
    parser.add_argument("--bundle-rime-ice", action="store_true", help="Also build full Android fcitx5-android bundle")
    args = parser.parse_args()

    if not args.ecdict.exists():
        raise FileNotFoundError(
            f"ECDICT source not found: {args.ecdict}. "
            "Pass --ecdict /path/to/ecdict-sqlite-28.zip or set RIME_EN_HINT_ECDICT."
        )

    curated = load_glossary(DATA_DIR / "curated_overrides.json")
    cs_glossary = load_glossary(DATA_DIR / "cs_glossary.json")
    slang_glossary = load_glossary(DATA_DIR / "slang_glossary.json")
    print(f"[load] curated_overrides={len(curated)}, cs_glossary={len(cs_glossary)}, slang_glossary={len(slang_glossary)}")

    with tempfile.TemporaryDirectory() as td:
        db_path = resolve_ecdict_db(args.ecdict, Path(td))
        print(f"[db] Opened {db_path.name}")
        conn = sqlite3.connect(str(db_path))
        try:
            raw_packs = extract_pack_candidates(conn)
        finally:
            conn.close()

    DOCS_DATA_DIR.mkdir(parents=True, exist_ok=True)
    DIST_PACKS_DIR.mkdir(parents=True, exist_ok=True)

    manifest_items: List[dict] = []
    all_lua_text = ""

    for pdef in PACK_DEFS:
        pid = pdef["id"]
        entries = finalize_pack(pid, raw_packs[pid], curated, cs_glossary, slang_glossary)
        lua_text = serialize_lua_dict(entries, pdef["name"], pid)
        lua_kb = round(len(lua_text.encode("utf-8")) / 1024.0, 1)

        # Pick 4 clean representative sample pairs
        preferred = ["平替", "寄了", "松弛感", "红温", "离谱", "摸鱼", "社死", "破防", "苹果", "学习", "放弃", "算法", "缓存", "隐私", "设计", "开源", "工作", "时间"]
        entry_map = {zh: en for zh, en, _ph in entries}
        samples: List[List[str]] = []
        for k in preferred:
            if k in entry_map:
                samples.append([k, entry_map[k]])
            if len(samples) >= 4:
                break
        if len(samples) < 4:
            for zh, en, _ph in entries[:4]:
                if [zh, en] not in samples:
                    samples.append([zh, en])
                if len(samples) >= 4:
                    break

        write_web_pack_js(pdef, entries, DOCS_DATA_DIR / f"{pid}.js")
        patch_zip_path = DIST_PACKS_DIR / f"rime-en-hint-patch-{pid}.zip"
        build_patch_zip(pdef, lua_text, patch_zip_path)
        zip_kb = round(patch_zip_path.stat().st_size / 1024.0, 1)

        manifest_items.append({
            "id": pid,
            "name": pdef["name"],
            "shortName": pdef["shortName"],
            "badge": pdef["badge"],
            "description": pdef["description"],
            "count": len(entries),
            "luaKB": lua_kb,
            "zipKB": zip_kb,
            "samples": samples,
        })
        print(f"[pack] {pid:12s} | entries={len(entries):5d} | lua={lua_kb:6.1f} KB | zip={zip_kb:5.1f} KB")

        if pid == "all":
            all_lua_text = lua_text

    write_manifest_js(manifest_items, DOCS_DATA_DIR / "manifest.js")
    write_templates_js(DOCS_DATA_DIR / "templates.js")

    if args.bundle_rime_ice and all_lua_text:
        build_android_full_bundle(
            args.rime_ice,
            all_lua_text,
            DIST_BUNDLES_DIR / "rime-ice-en-hint-android-all.zip",
        )

    print("[done] All packs built successfully.")


if __name__ == "__main__":
    main()

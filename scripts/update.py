#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
きょうのICEx 数据抓取脚本（仅 Python 标准库）。

抓取来源：
  - ICEx 官网 NEWS（分页，最近 NEWS_DAYS 天；重要新闻抓详情并结构化票务）
  - ICEx 官网 SCHEDULE（/vertical_calendar/<年>/<月>，过去3月+当月+未来6月）
  - config/watchlist.json 重点关注（如 D.U.N.K. Showcase 2027）
  - YouTube 官方频道 RSS（@ICEx_official / @ICExTube，先解析 channel_id）
  - EBiDAN 官网新闻列表中的 ICEx 相关公告
  - X / Instagram / TikTok / COOLer BOX / LINE：link_only，只给官方入口，不伪造内容

原则：严禁虚构演出/票价/抽选日期，未知字段为 null / 空数组；
抓取失败时保留旧数据并在 data/status.json 如实标注；
中文标题/摘要默认为术语表模板生成（translation_status=template），
配置 TRANSLATE_PROVIDER 后才做真翻译，失败降级为模板。

用法：python3 scripts/update.py [--dry-run]
环境变量见 .env.example。
"""

import argparse
import hashlib
import html
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CONFIG_DIR = ROOT / "config"
DATA_DIR = ROOT / "data"

JST = timezone(timedelta(hours=9), "JST")
UTC = timezone.utc

def env_int(name, default):
    try:
        return int(os.environ.get(name, "") or default)
    except ValueError:
        return default

def env_float(name, default):
    try:
        return float(os.environ.get(name, "") or default)
    except ValueError:
        return default

NEWS_DAYS = env_int("NEWS_DAYS", 90)
NEWS_MAX_PAGES = env_int("NEWS_MAX_PAGES", 15)
DETAIL_LIMIT = env_int("DETAIL_LIMIT", 80)
DETAIL_REFRESH_DAYS = env_int("DETAIL_REFRESH_DAYS", 21)
SCHEDULE_MONTHS_BACK = env_int("SCHEDULE_MONTHS_BACK", 3)
SCHEDULE_MONTHS_FORWARD = env_int("SCHEDULE_MONTHS_FORWARD", 6)
EBIDAN_PAGES = env_int("EBIDAN_PAGES", 3)
REQUEST_INTERVAL = env_float("REQUEST_INTERVAL_SEC", 0.4)
REQUEST_TIMEOUT = env_float("REQUEST_TIMEOUT_SEC", 25)
USER_AGENT = os.environ.get(
    "USER_AGENT",
    "Mozilla/5.0 (compatible; ICExDaysBot/1.0; +https://github.com/suye203-bot/icex-days)",
)

MEMBERS = [
    ("志賀李玖", "RIKU", "riku"),
    ("中村旺太郎", "OTARO", "otaro"),
    ("阿久根温世", "HARUSE", "haruse"),
    ("千田波空斗", "HAKUTO", "hakuto"),
    ("筒井俊旭", "TOSHIAKI", "toshiaki"),
    ("山本龍人", "RYUTO", "ryuto"),
    ("竹野世梛", "SENA", "sena"),
    ("八神遼介", "RYOSUKE", "ryosuke"),
]
MEMBER_NAMES = [m[0] for m in MEMBERS]
MEMBER_BY_EN = {m[1].lower(): m[0] for m in MEMBERS}
MEMBER_BY_SLUG = {m[2]: m[0] for m in MEMBERS}

CATEGORY_ZH = {
    "ticket": "票务", "tv": "电视", "media": "媒体", "release": "发行",
    "other": "其他", "event": "活动", "goods": "周边", "oneman": "专场演出",
    "photo": "写真", "fc": "FC", "scratch": "刮刮卡", "ebidan": "EBiDAN",
    "kirari": "+KIRARI", "watch": "重点关注",
}
TYPE_ZH = {
    "concert": "演唱会", "event": "活动", "tv_radio": "电视/广播",
    "magazine": "杂志", "release": "发行", "video": "视频",
    "ticket": "票务", "other": "其他",
}

# 术语表：仅做词面替换生成可读的模板标题，不冒充人工/机器翻译全文。
GLOSSARY = [
    ("発売記念リリースイベント", "发行纪念活动"),
    ("発売記念", "发行纪念"),
    ("リリースイベント", "发行活动"),
    ("個別2ショット撮影会", "个人双人合影会"),
    ("2ショット撮影会", "双人合影会"),
    ("撮影会", "合影会"),
    ("お知らせ", "通知"),
    ("開催決定", "举办决定"),
    ("開催", "举办"),
    ("詳細", "详情"),
    ("チケット", "门票"),
    ("先行受付", "优先申请"),
    ("先行", "优先"),
    ("抽選", "抽选"),
    ("一般発売", "一般发售"),
    ("受付開始", "开始受理"),
    ("受付", "受理"),
    ("シングル", "单曲"),
    ("アルバム", "专辑"),
    ("グッズ", "周边"),
    ("事前通販", "事前通贩"),
    ("通販", "通贩"),
    ("オンライン販売", "线上销售"),
    ("当日販売", "当日销售"),
    ("販売", "销售"),
    ("キャンペーン", "活动"),
    ("出演決定", "出演决定"),
    ("出演", "出演"),
    ("配信", "配信"),
    ("会場", "会场"),
    ("開場", "开场"),
    ("開演", "开演"),
    ("決定", "决定"),
    ("追加公演", "追加公演"),
    ("公演", "公演"),
    ("舞台", "舞台"),
    ("雑誌", "杂志"),
    ("掲載", "刊载"),
    ("発売日", "发售日"),
    ("発売", "发售"),
    ("特典会", "特典会"),
    ("握手会", "握手会"),
    ("メンバー", "成员"),
    ("公式", "官方"),
    ("最新", "最新"),
    ("情報", "信息"),
    ("注意事項", "注意事项"),
    ("本人確認", "本人确认"),
    ("会員限定", "会员限定"),
    ("会員", "会员"),
    ("応募", "应募"),
    ("当落", "抽选结果"),
    ("入金", "付款"),
    ("発券", "取票"),
    ("座席", "座位"),
    ("全席指定席", "全场指定席"),
    ("指定席", "指定席"),
    ("立見", "站票"),
    ("料金", "票价"),
    ("価格", "价格"),
    ("無料", "免费"),
    ("有料", "付费"),
    ("生配信", "直播"),
    ("公開", "公开"),
    ("解禁", "解禁"),
    ("登場", "登场"),
    ("参加", "参加"),
    ("実施", "实施"),
    ("中止", "取消"),
    ("延期", "延期"),
    ("振替", "改期"),
    ("払い戻し", "退款"),
    ("トレード", "转票"),
    ("リセール", "官方转售"),
]

PLATFORMS = [
    (("ローソンチケット", "ローチケ", "l-tike.com", "Lawson"), "ローソンチケット（Lawson Ticket）"),
    (("イープラス", "eplus", "e+"), "イープラス（e+）"),
    (("チケットぴあ", "ぴあ", "pia.jp", "Pia"), "チケットぴあ（Pia）"),
    (("VICTOR ONLINE STORE", "victor-store.jp"), "VICTOR ONLINE STORE"),
    (("チケットボード", "ticketboard"), "チケットボード"),
    (("LivePocket", "livepocket"), "LivePocket"),
    (("ZAIKO", "zaiko"), "ZAIKO"),
    (("楽天チケット", "rakuten.co.jp/ticket"), "楽天チケット"),
    (("CNプレイガイド", "cnplayguide"), "CNプレイガイド"),
    (("キョードー", "kyodotokyo"), "キョードー"),
    (("EBiDAN OFFICIAL APP", "EBiDAN公式アプリ"), "EBiDAN OFFICIAL APP（电子票）"),
    (("COOLer BOX",), "ICEx COOLer BOX（FC）"),
]

NOW_JST = datetime.now(JST)
TODAY_JST = NOW_JST.date()

# ---------------------------------------------------------------- HTTP 层
_last_request_at = [0.0]

def fetch(url, retries=3):
    """带重试与请求间隔的 GET，返回解码后的文本。失败抛异常。"""
    last_err = None
    for attempt in range(retries):
        wait = REQUEST_INTERVAL - (time.monotonic() - _last_request_at[0])
        if wait > 0:
            time.sleep(wait)
        _last_request_at[0] = time.monotonic()
        req = urllib.request.Request(url, headers={
            "User-Agent": USER_AGENT,
            "Accept-Language": "ja,en;q=0.8",
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        })
        try:
            with urllib.request.urlopen(req, timeout=REQUEST_TIMEOUT) as resp:
                raw = resp.read()
                charset = resp.headers.get_content_charset() or "utf-8"
                return raw.decode(charset, errors="replace")
        except Exception as e:  # noqa: BLE001 - 汇总后统一上报
            last_err = e
            if attempt < retries - 1:
                time.sleep(1.5 * (attempt + 1))
    raise RuntimeError(f"fetch failed {url}: {last_err}")

def post_json(url, payload, headers=None, timeout=30):
    data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(url, data=data, method="POST", headers={
        "Content-Type": "application/json",
        "User-Agent": USER_AGENT,
        **(headers or {}),
    })
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8", errors="replace"))

# ---------------------------------------------------------------- 文本工具
def clean_text(s):
    if not s:
        return ""
    s = html.unescape(s)
    s = s.replace("\u00a0", " ").replace("\u3000", " ")
    return re.sub(r"[ \t]+", " ", s).strip()

def html_to_text(fragment):
    if not fragment:
        return ""
    s = re.sub(r"<script.*?</script>", " ", fragment, flags=re.S | re.I)
    s = re.sub(r"<style.*?</style>", " ", s, flags=re.S | re.I)
    s = re.sub(r"<br\s*/?>", "\n", s, flags=re.I)
    s = re.sub(r"</(p|div|li|h[1-6]|tr|section|article)>", "\n", s, flags=re.I)
    s = re.sub(r"<[^>]+>", "", s)
    s = html.unescape(s).replace("\u00a0", " ").replace("\u3000", " ")
    lines = [re.sub(r"[ \t]+", " ", ln).strip() for ln in s.splitlines()]
    return "\n".join(ln for ln in lines if ln)

def extract_links(fragment, base_url):
    links, seen = [], set()
    for href, inner in re.findall(r'<a[^>]+href="([^"]+)"[^>]*>(.*?)</a>', fragment or "", flags=re.S):
        href = html.unescape(href).strip()
        if not href or href.startswith(("#", "javascript:", "mailto:", "tel:")):
            continue
        url = urllib.parse.urljoin(base_url, href)
        text = clean_text(re.sub(r"<[^>]+>", " ", inner))[:120]
        if url in seen:
            continue
        seen.add(url)
        links.append({"text": text or url, "url": url})
    # 正文里以纯文本出现的 URL
    text = html_to_text(fragment)
    for url in re.findall(r"https?://[^\s）)】」\"'<>]+", text):
        url = url.rstrip(".,、。")
        if url not in seen:
            seen.add(url)
            links.append({"text": url, "url": url})
    return links

def extract_div_by_class(page, class_name):
    """按 class 精确匹配提取 div 内容（处理嵌套 div）。"""
    m = None
    for cand in re.finditer(r'<div[^>]+class="([^"]*)"[^>]*>', page):
        if class_name in cand.group(1).split():
            m = cand
            break
    if not m:
        return ""
    depth, pos = 1, m.end()
    tag_re = re.compile(r"<(/?)div\b[^>]*>", re.I)
    while True:
        t = tag_re.search(page, pos)
        if not t:
            return page[m.end():]
        if t.group(1):
            depth -= 1
            if depth == 0:
                return page[m.end():t.start()]
        elif not t.group(0).endswith("/>"):
            depth += 1
        pos = t.end()

def sha(obj):
    if not isinstance(obj, str):
        obj = json.dumps(obj, ensure_ascii=False, sort_keys=True)
    return hashlib.sha256(obj.encode("utf-8")).hexdigest()

def detect_members(text):
    found = [name for name in MEMBER_NAMES if name in (text or "")]
    return found

def members_for(title, body="", extra_tags=None):
    found = []
    for tag in extra_tags or []:
        name = MEMBER_BY_EN.get(str(tag).strip().lower()) or MEMBER_BY_SLUG.get(str(tag).strip().lower())
        if name and name not in found:
            found.append(name)
    for name in detect_members(title):
        if name not in found:
            found.append(name)
    if found:
        # 按成员固定顺序输出
        return [n for n in MEMBER_NAMES if n in found]
    if any(str(t).strip().lower() == "icex" for t in extra_tags or []):
        return list(MEMBER_NAMES)
    if "ICEx" in (title or ""):
        return list(MEMBER_NAMES)
    return []

def clean_title(title):
    """去掉官网标题偶尔带出的「タイトル:」前缀。"""
    return re.sub(r"^\s*タイトル\s*[:：]\s*", "", title or "")

def glossary_zh(title_ja):
    out = clean_title(title_ja)
    for ja, zh in GLOSSARY:
        out = out.replace(ja, zh)
    return out

def load_json(path, default):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return default

def save_json(path, obj):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, indent=2)
        f.write("\n")
    tmp.replace(path)

# ---------------------------------------------------------------- 日期时间解析
FULLWIDTH_DIGITS = str.maketrans("０１２３４５６７８９", "0123456789")

def norm_digits(s):
    return (s or "").translate(FULLWIDTH_DIGITS)

def make_jst_datetime(d, hour, minute):
    """处理 25時 等深夜表记：hour>=24 顺延到次日。"""
    extra_days, hour = divmod(hour, 24)
    return datetime(d.year, d.month, d.day, hour, minute, tzinfo=JST) + timedelta(days=extra_days)

def infer_year(month, day, ref_date):
    """无年份日期按参照日期推断年份（跨年时顺延/回退）。"""
    try:
        cand = date(ref_date.year, month, day)
    except ValueError:
        return None
    if cand < ref_date - timedelta(days=180):
        cand = date(ref_date.year + 1, month, day)
    elif cand > ref_date + timedelta(days=300):
        cand = date(ref_date.year - 1, month, day)
    return cand

JP_DATETIME_RE = re.compile(
    r"(?:(\d{4})年)?(\d{1,2})月(\d{1,2})日(?:\s*[(（][^)）]{1,6}[)）])?"
    r"(?:\s*(\d{1,2})[:：](\d{2})|\s*(\d{1,2})時(\d{2})分?)?"
)
SLASH_DATETIME_RE = re.compile(
    r"(\d{4})[/.](\d{1,2})[/.](\d{1,2})(?:\s*[(（][^)）]{1,6}[)）])?(?:\s*(\d{1,2})[:：](\d{2}))?"
)

def find_jp_datetimes(text, ref_date, default_year=None):
    """从文本中提取所有日式日期（时间），返回 [(datetime|date, has_time, raw)]。"""
    text = norm_digits(text or "")
    results, spans = [], []
    for m in SLASH_DATETIME_RE.finditer(text):
        y, mo, d = int(m.group(1)), int(m.group(2)), int(m.group(3))
        try:
            base = date(y, mo, d)
        except ValueError:
            continue
        spans.append(m.span())
        if m.group(4):
            results.append((make_jst_datetime(base, int(m.group(4)), int(m.group(5))), True, m.group(0)))
        else:
            results.append((base, False, m.group(0)))
    for m in JP_DATETIME_RE.finditer(text):
        if any(s <= m.start() < e for s, e in spans):
            continue
        mo, d = int(m.group(2)), int(m.group(3))
        if m.group(1):
            try:
                base = date(int(m.group(1)), mo, d)
            except ValueError:
                continue
        elif default_year:
            try:
                base = date(default_year, mo, d)
            except ValueError:
                continue
        else:
            base = infer_year(mo, d, ref_date)
            if not base:
                continue
        hour = m.group(4) or m.group(6)
        minute = m.group(5) or m.group(7)
        if hour is not None:
            results.append((make_jst_datetime(base, int(hour), int(minute or 0)), True, m.group(0)))
        else:
            results.append((base, False, m.group(0)))
    results.sort(key=lambda r: (r[0].isoformat()))
    return results

def parse_time_range_in_line(line, base_date):
    """解析一行里的时间段，如 25時00分～25時30分 / 17:00／開演18:00 由调用方分别处理。"""
    line = norm_digits(line or "")
    m = re.search(r"(\d{1,2})[:：](\d{2})\s*[~〜～\-–]\s*(\d{1,2})[:：](\d{2})", line)
    if not m:
        m = re.search(r"(\d{1,2})時(\d{2})分?\s*[~〜～\-–]\s*(\d{1,2})時(\d{2})分?", line)
    if m:
        start = make_jst_datetime(base_date, int(m.group(1)), int(m.group(2)))
        end = make_jst_datetime(base_date, int(m.group(3)), int(m.group(4)))
        if end <= start:
            end += timedelta(days=1)
        return start, end
    m = re.search(r"(\d{1,2})[:：](\d{2})\s*[~〜～]", line) or re.search(r"(\d{1,2})時(\d{2})分?\s*[~〜～]", line)
    if m:
        return make_jst_datetime(base_date, int(m.group(1)), int(m.group(2))), None
    return None, None

def iso_jst(dt):
    return dt.astimezone(JST).isoformat() if isinstance(dt, datetime) else None

# ---------------------------------------------------------------- NEWS
def infer_category(title, tag):
    if tag:
        t = tag.strip().lower()
        if t in CATEGORY_ZH:
            return t
        if t in MEMBER_BY_SLUG:
            return "other"
    title = title or ""
    rules = [
        ("oneman", ["ワンマン", "Concert Tour", "Anniversary Concert", "COOLer WORLD"]),
        ("ticket", ["チケット", "先行受付", "一般発売", "SOLD OUT", "トレード"]),
        ("goods", ["グッズ", "PHOTO SET", "生写真"]),
        ("scratch", ["SCRATCH", "スクラッチ"]),
        ("kirari", ["KIRARI"]),
        ("fc", ["COOLer BOX", "ファンクラブ"]),
        ("release", ["シングル", "アルバム", "発売決定", "リリース"]),
        ("event", ["イベント", "撮影会", "特典会", "開催決定", "フェス"]),
        ("tv", ["テレビ", "ドラマ", "放送"]),
        ("media", ["雑誌", "掲載", "ラジオ", "出演"]),
    ]
    for cat, kws in rules:
        if any(k in title for k in kws):
            return cat
    return "other"

def parse_news_list(page_html):
    items = []
    for block in re.findall(r'<li class="contents-list-item">(.*?)</li>', page_html, flags=re.S):
        m = re.search(r'href="(/contents/(\d+)[^"]*)"', block)
        t = re.search(r'datetime="(\d{4}-\d{2}-\d{2})"', block)
        h = re.search(r'<h3[^>]*>(.*?)</h3>', block, flags=re.S)
        if not (m and t and h):
            continue
        tag_m = re.search(r'<span class="tag">([^<]+)</span>', block)
        tag = clean_text(tag_m.group(1)) if tag_m else ""
        title = clean_title(clean_text(re.sub(r"<[^>]+>", " ", h.group(1))))
        items.append({
            "content_id": m.group(2),
            "url": "https://icex.jp/contents/" + m.group(2) + "?tag=all",
            "date": t.group(1),
            "tag": tag,
            "title_ja": title,
        })
    return items

def fetch_icex_news(old_items):
    """返回 (items, status_dict)。items 为未做 is_new/翻译处理的基础条目（含详情）。"""
    cutoff = TODAY_JST - timedelta(days=NEWS_DAYS)
    raw, errors, pages_ok = [], [], 0
    for page in range(1, NEWS_MAX_PAGES + 1):
        url = "https://icex.jp/contents/news" if page == 1 else f"https://icex.jp/contents/news/page/{page}"
        try:
            page_html = fetch(url)
        except Exception as e:
            errors.append(f"page{page}: {e}")
            break
        items = parse_news_list(page_html)
        if not items:
            errors.append(f"page{page}: no items parsed")
            break
        pages_ok += 1
        raw.extend(items)
        oldest = min(i["date"] for i in items)
        if date.fromisoformat(oldest) < cutoff:
            break
    raw = [i for i in raw if date.fromisoformat(i["date"]) >= cutoff]
    # 去重（链接）
    seen, uniq = set(), []
    for i in raw:
        if i["url"] not in seen:
            seen.add(i["url"])
            uniq.append(i)
    raw = uniq

    if not raw:
        return None, {"status": "failed", "error": "; ".join(errors) or "no items", "count": 0,
                      "note": f"抓取失败，保留旧数据（分页成功 {pages_ok} 页）"}

    old_by_id = {i["id"]: i for i in old_items}
    items = []
    for r in raw:
        cat = infer_category(r["title_ja"], r["tag"])
        items.append({
            "id": f"icex-{r['content_id']}",
            "title_ja": r["title_ja"],
            "date": r["date"],
            "category": cat,
            "members": members_for(r["title_ja"], extra_tags=[r["tag"]] if r["tag"] else []),
            "source": "icex_news",
            "source_name": "ICEx 官网 NEWS",
            "url": r["url"],
            "sources": [{"name": "ICEx 官网 NEWS", "url": r["url"]}],
            "body_ja": "",
            "links": [],
        })

    # 详情抓取：优先票务/重要分类 + 最近；旧正文未过期则复用，避免每轮全量抓取
    def detail_score(it):
        score = 0
        if it["category"] in ("ticket", "oneman", "fc"):
            score += 60
        elif it["category"] in ("event", "release"):
            score += 40
        elif it["category"] in ("goods", "scratch", "kirari", "ebidan"):
            score += 15
        if any(k in it["title_ja"] for k in ("チケット", "先行", "受付", "開催", "発売", "SOLD OUT")):
            score += 25
        age = (TODAY_JST - date.fromisoformat(it["date"])).days
        score += max(0, 30 - age)
        return score

    def needs_fetch(it):
        old = old_by_id.get(it["id"])
        if not old or not old.get("body_ja"):
            return True
        if old.get("title_ja") != it["title_ja"]:
            return True
        age = (TODAY_JST - date.fromisoformat(it["date"])).days
        return age <= DETAIL_REFRESH_DAYS

    candidates = sorted(items, key=lambda it: (needs_fetch(it), detail_score(it)), reverse=True)
    detail_errors, fetched, reused = [], 0, 0
    for it in candidates[:DETAIL_LIMIT]:
        old = old_by_id.get(it["id"])
        if old and old.get("body_ja") and not needs_fetch(it):
            it["body_ja"] = old["body_ja"]
            it["links"] = old.get("links", [])
            if not it["members"]:
                it["members"] = old.get("members", [])
            reused += 1
            continue
        try:
            detail_html = fetch(it["url"])
            body_html = extract_div_by_class(detail_html, "body")
            body = html_to_text(body_html) if body_html else ""
            if not body:
                raise RuntimeError("detail body empty")
            it["body_ja"] = body[:12000]
            it["links"] = extract_links(body_html, it["url"])[:40]
            body_members = detect_members(it["body_ja"][:2000])
            if body_members and len(it["members"]) == len(MEMBER_NAMES):
                # 标题是团名但正文明确了参加成员时，以正文为准（仅当正文成员少于全员）
                if len(body_members) < len(MEMBER_NAMES):
                    it["members"] = [n for n in MEMBER_NAMES if n in body_members]
            fetched += 1
        except Exception as e:
            detail_errors.append(f"{it['id']}: {e}")
            if old and old.get("body_ja"):
                it["body_ja"] = old["body_ja"]
                it["links"] = old.get("links", [])
    status = "ok" if not errors and not detail_errors else "partial"
    note = (f"分页 {pages_ok} 页，{len(items)} 条（{cutoff.isoformat()} 起）；"
            f"详情新抓 {fetched}、复用旧正文 {reused}、上限 {DETAIL_LIMIT}")
    if detail_errors:
        note += f"；详情失败 {len(detail_errors)} 条"
    return items, {"status": status, "error": "; ".join(errors + detail_errors[:3]) or None,
                   "count": len(items), "note": note}

# ---------------------------------------------------------------- SCHEDULE
def classify_schedule(title, body, tags):
    text = (title or "") + "\n" + (body or "")
    tagset = {t.strip().lower() for t in tags}
    if "oneman" in tagset or any(k in text for k in ("Concert Tour", "ワンマン", "Anniversary Concert")):
        return "concert"
    if any(k in text for k in ("チケット受付", "先行受付開始", "一般発売開始")) and "放送" not in text:
        return "ticket"
    if any(k in text for k in ("リリースイベント", "特典会", "撮影会", "握手会", "フリーライブ", "ハロウィンイベント")):
        return "event"
    if any(k in text for k in ("YouTube", "MV公開", "ミュージックビデオ", "生配信", "配信開始")):
        return "video"
    if any(k in text for k in ("放送", "テレビ", "ラジオ", "ドラマ", "出演")):
        return "tv_radio"
    if any(k in text for k in ("雑誌", "掲載", "表紙")):
        return "magazine"
    if "release" in tagset or any(k in text for k in ("シングル発売", "アルバム発売", "発売日")):
        return "release"
    if "event" in tagset or any(k in text for k in ("イベント", "フェス", "公演", "舞台", "ミュージカル", "開催")):
        return "event"
    if "media" in tagset:
        return "tv_radio"
    return "other"

def parse_schedule_times(title, body, base_date):
    """从正文解析开始/结束时间（JST）。优先開演，其次放送时间段。"""
    text = norm_digits((body or "") + "\n" + (title or ""))
    # 開場/開演
    doors = re.search(r"開場\s*(\d{1,2})[:：](\d{2})", text)
    starts = re.search(r"開演\s*(\d{1,2})[:：](\d{2})", text) or re.search(r"(\d{1,2})[:：](\d{2})\s*開演", text)
    if starts:
        return make_jst_datetime(base_date, int(starts.group(1)), int(starts.group(2))), None
    if doors:
        return make_jst_datetime(base_date, int(doors.group(1)), int(doors.group(2))), None
    # 逐行找放送/时间段
    for line in text.splitlines():
        if any(k in line for k in ("放送", "配信", "オンエア")) or "時" in line:
            s, e = parse_time_range_in_line(line, base_date)
            if s:
                return s, e
    for line in text.splitlines():
        s, e = parse_time_range_in_line(line, base_date)
        if s and not any(k in line for k in ("受付", "販売", "営業", "問い合わせ", "お問い合わせ")):
            return s, e
    # 单个时间点（HH:MM～ / HH時MM分～）
    m = re.search(r"(\d{1,2})[:：](\d{2})\s*[~〜～]", text) or re.search(r"(\d{1,2})時(\d{2})分?\s*[~〜～]", text)
    if m and int(m.group(1)) <= 29:
        return make_jst_datetime(base_date, int(m.group(1)), int(m.group(2))), None
    return None, None

KNOWN_CITIES = {"東京", "大阪", "愛知", "宮城", "兵庫", "千葉", "福岡", "広島", "京都",
                "北海道", "神奈川", "埼玉", "横浜", "名古屋", "仙台", "神戸", "有明", "関東"}

def parse_venue(body):
    for line in (body or "").splitlines():
        m = re.search(r"会場[：:]\s*(.+)", line)
        if m:
            venue = clean_text(m.group(1))
            venue = re.split(r"\s{2,}|〒|https?://", venue)[0].strip()
            if venue:
                return venue[:80]
    for line in (body or "").splitlines():
        m = re.match(r"【([^】]{1,8})】\s*(.+)", line.strip())
        if m and m.group(1).strip() in KNOWN_CITIES:
            venue = clean_text(m.group(2))
            if venue and len(venue) <= 50 and "http" not in venue and not venue.startswith("※") and \
               not any(k in venue for k in ("シングル", "イベント", "Concert", "発売", "。")):
                return venue
    return None

def parse_schedule_month(page_html, year, month):
    items = []
    # 以每个日程条目锚点切分
    anchors = list(re.finditer(r'<a href="/contents/(\d+)"[^>]*aria-label="[^"]*">', page_html))
    for idx, a in enumerate(anchors):
        end = anchors[idx + 1].start() if idx + 1 < len(anchors) else len(page_html)
        chunk = page_html[a.start():end]
        dt_m = re.search(r'datetime="(\d{4}-\d{2}-\d{2})"', chunk)
        h_m = re.search(r"<h3>(.*?)</h3>", chunk, flags=re.S)
        if not (dt_m and h_m):
            continue
        d = date.fromisoformat(dt_m.group(1))
        if d.year != year or d.month != month:
            continue
        title = clean_title(clean_text(re.sub(r"<[^>]+>", " ", h_m.group(1))))
        tags = [clean_text(t) for t in re.findall(r'schedule-list-tag theme-tag">([^<]+)<', chunk)]
        artist_tags = [clean_text(t) for t in re.findall(r'theme-artist-tag[^"]*">([^<]+)<', chunk)]
        tags = tags + [t for t in artist_tags if t]
        body_html = extract_div_by_class(chunk, "body")
        body = html_to_text(body_html) if body_html else ""
        body = re.sub(r"\n?\.\.\.$", "", body).strip()
        start, finish = parse_schedule_times(title, body, d)
        cat = classify_schedule(title, body, tags)
        links = []
        for url in re.findall(r"https?://[^\s）)】」\"'<>]+", body):
            url = url.rstrip(".,、。…")
            if url not in [l["url"] for l in links]:
                links.append({"text": url, "url": url})
        items.append({
            "id": f"sched-{a.group(1)}-{d.isoformat()}",
            "title_ja": title,
            "title_zh": glossary_zh(title),
            "date": d.isoformat(),
            "start_jst": iso_jst(start),
            "end_jst": iso_jst(finish),
            "time_tbd": start is None,
            "venue": parse_venue(body),
            "members": members_for(title, extra_tags=tags) or list(MEMBER_NAMES),
            "category": cat,
            "type_zh": TYPE_ZH[cat],
            "description_ja": body[:2000],
            "url": f"https://icex.jp/contents/{a.group(1)}",
            "links": links[:10],
        })
    return items

def month_range(back, forward):
    y, m = TODAY_JST.year, TODAY_JST.month
    out = []
    for offset in range(-back, forward + 1):
        total = (y * 12 + (m - 1)) + offset
        out.append((total // 12, total % 12 + 1))
    return out

def fetch_schedule(old_schedule=None):
    items, errors, ok_months = [], [], 0
    for (y, m) in month_range(SCHEDULE_MONTHS_BACK, SCHEDULE_MONTHS_FORWARD):
        url = f"https://icex.jp/vertical_calendar/{y}/{m}"
        try:
            page_html = fetch(url)
            month_items = parse_schedule_month(page_html, y, m)
            items.extend(month_items)
            ok_months += 1
        except Exception as e:
            errors.append(f"{y}/{m}: {e}")
    # 去重：同一 id 保留正文更长的一条
    by_id = {}
    for it in items:
        prev = by_id.get(it["id"])
        if not prev or len(it["description_ja"]) > len(prev["description_ja"]):
            by_id[it["id"]] = it
    items = sorted(by_id.values(), key=lambda x: (x["date"], x["start_jst"] or "", x["title_ja"]))
    # 未来演出/活动条目抓详情补全场馆与開演时间（日历正文为截断版）
    detail_limit = env_int("SCHEDULE_DETAIL_LIMIT", 40)
    old_sched_by_id = {i["id"]: i for i in (old_schedule or [])}
    enriched = 0
    seen_ids = set()
    for it in items:
        if enriched >= detail_limit:
            break
        if it["date"] < TODAY_JST.isoformat() or it["category"] not in ("concert", "event", "release"):
            continue
        cid = it["url"].rstrip("/").rsplit("/", 1)[-1]
        if cid in seen_ids:
            continue
        old_it = old_sched_by_id.get(it["id"])
        days_until = (date.fromisoformat(it["date"]) - TODAY_JST).days
        if old_it and old_it.get("venue") and len(old_it.get("description_ja", "")) > 200 and days_until > 14:
            it["venue"] = old_it["venue"]
            it["start_jst"] = old_it.get("start_jst") or it["start_jst"]
            it["end_jst"] = old_it.get("end_jst") or it["end_jst"]
            it["time_tbd"] = it["start_jst"] is None
            it["description_ja"] = old_it["description_ja"]
            it["links"] = old_it.get("links", it["links"])
            continue
        seen_ids.add(cid)
        try:
            detail_html = fetch(it["url"])
            body_html = extract_div_by_class(detail_html, "body")
            body = html_to_text(body_html) if body_html else ""
            if not body:
                continue
            enriched += 1
            base = date.fromisoformat(it["date"])
            # 详情正文可能含多个日期的场次：只取本条目日期附近窗口内的时间/场馆
            norm_body = norm_digits(body)
            date_pats = [f"{base.year}年{base.month}月{base.day}日",
                         f"{base.month}月{base.day}日"]
            pos = -1
            for pat in date_pats:
                pos = norm_body.find(pat)
                if pos >= 0:
                    break
            if pos >= 0:
                window = norm_body[pos:pos + 400]
                start, finish = parse_schedule_times(it["title_ja"], window, base)
                if start:
                    it["start_jst"] = iso_jst(start)
                    it["end_jst"] = iso_jst(finish)
                    it["time_tbd"] = False
                if not it["venue"]:
                    before = norm_body[max(0, pos - 120):pos]
                    vm = list(re.finditer(r"【[^】]{1,8}】\s*([^\n]{2,50})", before))
                    if vm:
                        venue = clean_text(vm[-1].group(1))
                        if venue and "http" not in venue:
                            it["venue"] = venue
            if not it["venue"]:
                venue = parse_venue(body)
                if venue:
                    it["venue"] = venue
            if len(body) > len(it["description_ja"]):
                it["description_ja"] = body[:2000]
            links = extract_links(body_html, it["url"])[:10]
            if links:
                it["links"] = links
        except Exception as e:
            errors.append(f"detail {cid}: {e}")
    if not items:
        return None, {"status": "failed", "error": "; ".join(errors) or "no items", "count": 0,
                      "note": "抓取失败，保留旧数据"}
    status = "ok" if not errors else "partial"
    months = month_range(SCHEDULE_MONTHS_BACK, SCHEDULE_MONTHS_FORWARD)
    note = (f"{months[0][0]}-{months[0][1]:02d} 至 {months[-1][0]}-{months[-1][1]:02d}，"
            f"成功 {ok_months}/{len(months)} 个月，共 {len(items)} 条；"
            f"未来演出/活动详情补全 {enriched} 条；其余日历正文为官网截断版，完整信息见详情链接")
    return items, {"status": status, "error": "; ".join(errors) or None,
                   "count": len(items), "note": note}

# ---------------------------------------------------------------- 票务结构化
def detect_platforms(text, links):
    hay = (text or "") + "\n" + "\n".join(l["url"] for l in links or [])
    found = []
    for keys, name in PLATFORMS:
        if any(k in hay for k in keys) and name not in found:
            found.append(name)
    return found

def parse_seats(body):
    seats, seen = [], set()
    for raw in (body or "").splitlines():
        line = norm_digits(raw)
        if any(k in line for k in ("送料", "手数料", "合計", "割引", "返金", "問い合わせ")):
            continue
        m = re.search(r"^(.{2,30}?)[\s　]*(?:￥|¥)\s*([\d,]{3,})", line) or \
            re.search(r"^(.{2,30}?)[\s　]+([\d,]{3,})\s*円", line)
        if not m:
            continue
        name = clean_text(m.group(1)).strip("・-－:：")
        try:
            price = int(m.group(2).replace(",", ""))
        except ValueError:
            continue
        if price < 500 or price > 200000 or not name:
            continue
        if any(k in name for k in ("http", "円", "枚まで", "歳", "時間", "(CD)", "（CD）", "盤", "＋", "各券種")):
            continue
        key = (name, price)
        if key not in seen:
            seen.add(key)
            seats.append({"name": name, "price": price})
    return seats[:12]

def parse_stages(body, ref_date, links):
    lines = [norm_digits(l) for l in (body or "").splitlines()]
    stages = []
    apply_url = None
    for l in links or []:
        if any(d in l["url"] for d in ("l-tike.com", "eplus.jp", "pia.jp", "ticketboard", "livepocket")) and \
           not any(x in l["url"] for x in ("faq.", "/contact", "help")):
            apply_url = l["url"]
            break

    def range_from(text):
        dts = find_jp_datetimes(text, ref_date)
        vals = [v for v, has_time, _ in dts]
        if not vals:
            return None, None
        def to_dt(v):
            return v if isinstance(v, datetime) else datetime(v.year, v.month, v.day, tzinfo=JST)
        start = to_dt(vals[0])
        end = to_dt(vals[1]) if len(vals) > 1 else None
        if end and end < start:
            end = end.replace(year=end.year + 1)
        return start, end

    def stage_name_before(idx):
        for j in range(idx - 1, max(-1, idx - 5), -1):
            ln = lines[j].strip("▼▽■□●○★☆・-－ ")
            if any(k in ln for k in ("先行", "一般発売", "受付", "抽選", "販売")) and \
               not any(k in ln for k in ("受付期間", "当落", "入金", "注意事項", "申込枚数")) and len(ln) <= 60:
                return ln
        return "受付"

    def stage_type(name, context):
        text = name + context
        if "抽選" in text:
            return "lottery"
        if "先着" in text:
            return "first_come"
        if "一般発売" in text:
            return "general"
        return "other"

    current = None
    for i, line in enumerate(lines):
        if any(k in line for k in ("受付期間", "申込期間", "販売期間", "受付：", "受付:")):
            start, end = range_from(line)
            if start is None and i + 1 < len(lines):
                start, end = range_from(lines[i + 1])
            if start is None:
                continue
            name = stage_name_before(i)
            current = {
                "name": name, "type": stage_type(name, line + (lines[i + 1] if i + 1 < len(lines) else "")),
                "apply_start": iso_jst(start), "apply_end": iso_jst(end),
                "result_at": None, "payment_deadline": None, "ticket_claim_at": None,
                "url": apply_url, "notes": None,
            }
            stages.append(current)
            continue
        if "一般発売" in line and ("：" in line or ":" in line or "より" in line or "から" in line):
            start, _ = range_from(line)
            if start and not any(s["apply_start"] == iso_jst(start) for s in stages):
                current = {
                    "name": clean_text(line)[:60], "type": "general",
                    "apply_start": iso_jst(start), "apply_end": None,
                    "result_at": None, "payment_deadline": None, "ticket_claim_at": None,
                    "url": apply_url, "notes": None,
                }
                stages.append(current)
            continue
        if current is not None and ("当落" in line or "入金" in line or "支払" in line or "結果発表" in line):
            start, end = range_from(line)
            if start is None:
                continue
            if "当落" in line and "入金" in line:
                current["result_at"] = iso_jst(start)
                current["payment_deadline"] = iso_jst(end or start)
                current["notes"] = "官网原文为「当落・入金期間」，结果公布与付款为同一时段，见原文。"
            elif "当落" in line or "結果発表" in line:
                current["result_at"] = iso_jst(start)
            else:
                current["payment_deadline"] = iso_jst(end or start)
            continue
        if current is not None and "発券" in line and ("開始" in line or "：" in line):
            start, _ = range_from(line)
            if start:
                current["ticket_claim_at"] = iso_jst(start)
    # 去重
    uniq, seen = [], set()
    for s in stages:
        key = (s["name"], s["apply_start"], s["apply_end"])
        if key not in seen:
            seen.add(key)
            uniq.append(s)
    return uniq[:10]

def parse_requirements(body):
    text = body or ""
    req = {"membership": None, "phone_jp": None, "id_check": None,
           "overseas": None, "companion": None, "max_per_person": None}
    for line in text.splitlines():
        ln = clean_text(line)
        if req["membership"] is None and ("会員限定" in ln or "会員であることが条件" in ln):
            req["membership"] = ln[:160]
        if req["companion"] is None and "同行" in ln and ("会員" in ln or "条件" in ln or "登録" in ln):
            req["companion"] = ln[:160]
        if req["overseas"] is None and "海外" in ln:
            req["overseas"] = ln[:160]
    if re.search(r"日本国内.*電話番号|携帯電話番号.*必須|電話番号.*認証", text):
        req["phone_jp"] = True
    if "本人確認" in text:
        req["id_check"] = True
    m = re.search(r"1(?:公演|会員|名|人)[^。\n]{0,20}?([0-9０-９]+)\s*枚まで", norm_digits(text)) or \
        re.search(r"お一人様[^。\n]{0,20}?([0-9]+)\s*枚まで", norm_digits(text)) or \
        re.search(r"([0-9]+)\s*枚まで", norm_digits(text))
    if m:
        try:
            req["max_per_person"] = int(m.group(1))
        except ValueError:
            pass
    return req

def parse_event_dates_venues(body, ref_date):
    lines = (body or "").splitlines()
    dates, cities, venues = [], [], []
    context_year = None
    in_schedule_section = False
    for i, raw in enumerate(lines):
        line = norm_digits(raw)
        if any(k in line.replace(" ", "") for k in ("開催期間", "公演日程", "日程:", "日程：")):
            in_schedule_section = True
            ym = re.search(r"(\d{4})年", line)
            if ym:
                context_year = int(ym.group(1))
        elif line.startswith("■") and not any(k in line for k in ("日程", "期間")):
            in_schedule_section = False
        m = re.search(r"【([^】]{1,12})】\s*(.+)", line)
        if m and m.group(1).strip() in KNOWN_CITIES:
            city = clean_text(m.group(1))
            venue = clean_text(m.group(2))
            if venue and len(venue) <= 40 and "http" not in venue and \
               not any(k in venue for k in ("。", "ください", "ございません", "シングル", "イベント")):
                if city not in cities:
                    cities.append(city)
                if venue not in venues:
                    venues.append(venue)
        if any(k in line for k in ("受付", "当落", "入金", "発売日", "申込", "販売期間",
                                    "販売開始", "問い合わせ", "結果発表", "トレード",
                                    "時点で有効", "お取り置き", "期限")):
            continue
        if "開始" in line and "開演" not in line and "開場" not in line:
            continue
        if "まで" in line and ("〜" in line or "~" in line or "～" in line) and "開演" not in line:
            continue
        if "予定" in line and not any(k in line for k in ("開催", "公演")):
            continue
        dts = find_jp_datetimes(line, ref_date, default_year=context_year)
        if not dts:
            continue
        context = line + " " + (lines[i + 1] if i + 1 < len(lines) else "") + " " + (lines[i + 2] if i + 2 < len(lines) else "")
        prev = lines[i - 1] if i > 0 else ""
        has_time = any(h for _, h, _ in dts)
        if any(k in context for k in ("開場", "開演")) or "【" in prev or in_schedule_section or \
           any(k in line for k in ("開催", "公演", "イベント", "撮影会", "日程")):
            for v, _, _ in dts:
                d = v.date() if isinstance(v, datetime) else v
                if d >= ref_date - timedelta(days=30) and d.isoformat() not in dates:
                    dates.append(d.isoformat())
    venue_single = parse_venue(body)
    if venue_single and venue_single not in venues and "。" not in venue_single:
        venues.append(venue_single)
    return sorted(dates), cities, venues

def ticket_from_news(it):
    body = it.get("body_ja") or ""
    if not body:
        return None
    title = clean_title(it["title_ja"])
    is_ticketish = it["category"] in ("ticket", "oneman") or \
        any(k in title for k in ("チケット", "先行受付", "抽選先行", "一般発売", "SOLD OUT")) or \
        ("受付期間" in body and ("チケット" in body or "席種" in body))
    if "グッズ" in title and "チケット" not in title:
        return None
    if not is_ticketish:
        return None
    ref = date.fromisoformat(it["date"])
    event_dates, cities, venues = parse_event_dates_venues(body, ref)
    doors = starts = None
    if event_dates:
        first = date.fromisoformat(event_dates[0])
        text = norm_digits(body)
        dm = re.search(r"開場\s*(\d{1,2})[:：](\d{2})", text)
        sm = re.search(r"開演\s*(\d{1,2})[:：](\d{2})", text)
        if dm:
            doors = iso_jst(make_jst_datetime(first, int(dm.group(1)), int(dm.group(2))))
        if sm:
            starts = iso_jst(make_jst_datetime(first, int(sm.group(1)), int(sm.group(2))))
    if any(k in title for k in ("Concert", "ワンマン", "COOLer WORLD", "ツアー")):
        event_type = "concert"
    elif any(k in title for k in ("舞台", "ミュージカル")):
        event_type = "stage"
    elif any(k in title for k in ("リリースイベント", "撮影会", "特典会")):
        event_type = "release_event"
    elif "フェス" in title:
        event_type = "festival"
    else:
        event_type = "event"
    return {
        "id": "ticket-" + it["id"],
        "title_ja": title,
        "title_zh": glossary_zh(title),
        "event_date": event_dates[0] if event_dates else None,
        "event_dates": event_dates,
        "city": "・".join(cities) if cities else None,
        "venue": " / ".join(venues) if venues else None,
        "doors_jst": doors,
        "starts_jst": starts,
        "icex_dates": event_dates if event_type in ("concert", "release_event") else [],
        "event_type": event_type,
        "other_artists": [],
        "seats": parse_seats(body),
        "platforms": detect_platforms(body, it.get("links")),
        "stages": parse_stages(body, ref, it.get("links")),
        "requirements": parse_requirements(body),
        "url": it["url"],
        "notes_ja": body[:400],
        "source": it["source"],
    }


def merge_tickets(tickets):
    """同一演出的多条公告（先行/最新情報/SOLD OUT 等）合并为一条，汇总阶段/席种/平台。"""
    strip_phrases = ["最新チケット情報", "SOLD OUT！", "SOLD OUT!", "開催決定！", "開催決定",
                     "追加公演決定!", "追加公演決定！", "ご来場のお客様へ",
                     "チケットトレード実施のお知らせ", "会場限定抽選会実施のお知らせ"]
    groups, order = {}, []
    for t in tickets:
        core = t["title_ja"]
        for ph in strip_phrases:
            core = core.replace(ph, "")
        core = norm_title(core)
        key = (core, tuple(t.get("event_dates") or [])) if t.get("event_dates") else (t["id"], ())
        if key not in groups:
            groups[key] = []
            order.append(key)
        groups[key].append(t)
    merged = []
    for key in order:
        grp = groups[key]
        if len(grp) == 1:
            merged.append(grp[0])
            continue
        base = dict(grp[-1])  # 以最新一条公告的标题/链接为准（grp 按新闻日期升序传入时）
        base["id"] = "ticket-merged-" + sha(key[0] + "|".join(key[1]))[:10]
        seats, seen = [], set()
        for t in grp:
            for seat in t.get("seats", []):
                k = (seat["name"], seat["price"])
                if k not in seen:
                    seen.add(k)
                    seats.append(seat)
        base["seats"] = seats
        platforms = []
        for t in grp:
            for pf in t.get("platforms", []):
                if pf not in platforms:
                    platforms.append(pf)
        base["platforms"] = platforms
        stages, seen = [], set()
        for t in grp:
            for stg in t.get("stages", []):
                k = (stg["name"], stg["apply_start"], stg["apply_end"])
                if k not in seen:
                    seen.add(k)
                    stages.append(stg)
        base["stages"] = sorted(stages, key=lambda x: x["apply_start"] or "")
        req = dict(base.get("requirements") or {})
        for t in grp:
            for k, v in (t.get("requirements") or {}).items():
                if req.get(k) is None and v is not None:
                    req[k] = v
        base["requirements"] = req
        for field in ("city", "venue", "doors_jst", "starts_jst"):
            if not base.get(field):
                for t in grp:
                    if t.get(field):
                        base[field] = t[field]
                        break
        merged.append(base)
    return merged

# ---------------------------------------------------------------- 重点关注 watchlist
def fetch_watchlist(old_news, old_tickets):
    cfg = load_json(CONFIG_DIR / "watchlist.json", {"items": []})
    news_items, ticket_items, statuses = [], [], {}
    old_news_by_id = {i["id"]: i for i in old_news}
    old_ticket_by_id = {i["id"]: i for i in old_tickets}
    for entry in cfg.get("items", []):
        wid = entry.get("id") or sha(entry.get("url", ""))[:8]
        source_id = f"watch_{wid}"
        url = entry.get("url")
        try:
            page = fetch(url)
        except Exception as e:
            statuses[source_id] = {"status": "failed", "error": str(e), "count": 0,
                                   "note": "抓取失败，保留旧条目", "url": url,
                                   "name": entry.get("name", wid)}
            if f"watch-{wid}" in old_news_by_id:
                news_items.append(old_news_by_id[f"watch-{wid}"])
            if f"ticket-watch-{wid}" in old_ticket_by_id:
                ticket_items.append(old_ticket_by_id[f"ticket-watch-{wid}"])
            continue
        text = html_to_text(page)
        alts = [clean_text(a) for a in re.findall(r'alt="([^"]*)"', page)]
        alts = [a for a in alts if a]
        haystack = text + "\n" + "\n".join(alts)
        keywords = entry.get("keywords", [])
        hits = [k for k in keywords if k in haystack]
        icex_listed = "ICEx" in haystack
        # 其他出演艺人：图片 alt 中疑似艺人名（排除通用词与 ICEx 本身）
        generic = ("D.U.N.K", "Showcase", "Ariake", "KYOSERA", "K-Arena", "X", "Instagram", "YouTube")
        artists = []
        for a in alts:
            if a == "ICEx" or any((g in a if len(g) > 2 else a == g) for g in generic) or re.search(r"\d{4}\.\d", a):
                continue
            if a not in artists and len(a) <= 40:
                artists.append(a)
        body_ja = (text[:3000] + "\n[出演者alt] " + " / ".join(dict.fromkeys(alts)))[:4000]
        old = old_news_by_id.get(f"watch-{wid}")
        changed = bool(old) and old.get("body_ja") != body_ja
        item_date = TODAY_JST.isoformat() if (not old or changed) else old["date"]
        summary = (
            f"重点关注：{entry.get('name_zh') or entry.get('name')}。"
            f"{entry.get('note_zh', '')}"
            f"官网页面{'已确认 ICEx 在出演名单中' if icex_listed else '暂未检测到 ICEx 字样'}；"
            f"检测到的关键词：{'、'.join(hits) if hits else '无'}。"
            "具体出演日与票务以官网公布为准，未公布字段保持待确认。"
        )
        news_items.append({
            "id": f"watch-{wid}",
            "title_ja": entry.get("name", wid),
            "date": item_date,
            "category": "watch",
            "members": list(MEMBER_NAMES),
            "source": source_id,
            "source_name": entry.get("name", wid) + " 官网",
            "url": url,
            "sources": [{"name": "官网", "url": url}] +
                       ([{"name": "X", "url": entry["x"]}] if entry.get("x") else []),
            "body_ja": body_ja,
            "links": extract_links(page, url)[:20],
            "_summary_zh": summary,
        })
        event_dates = entry.get("event_dates") or []
        if event_dates:
            ticket_items.append({
                "id": f"ticket-watch-{wid}",
                "title_ja": entry.get("name", wid),
                "title_zh": entry.get("name_zh") or entry.get("name", wid),
                "event_date": event_dates[0],
                "event_dates": event_dates,
                "city": entry.get("city"),
                "venue": entry.get("venue"),
                "doors_jst": None,
                "starts_jst": None,
                "icex_dates": entry.get("icex_dates") or [],
                "event_type": entry.get("event_type") or "festival",
                "other_artists": artists,
                "seats": [],
                "platforms": detect_platforms(haystack, []),
                "stages": [],
                "requirements": {"membership": None, "phone_jp": None, "id_check": None,
                                 "overseas": None, "companion": None, "max_per_person": None},
                "url": url,
                "notes_ja": text[:400],
                "source": source_id,
            })
        statuses[source_id] = {
            "status": "ok" if icex_listed else "partial",
            "error": None, "count": 1, "url": url,
            "name": entry.get("name", wid) + " 官网（重点关注）",
            "note": (f"ICEx {'已在名单中' if icex_listed else '未检测到'}；"
                     f"关键词命中：{'、'.join(hits) if hits else '无'}；"
                     f"{'页面内容较上次有变化' if changed else '与上次无变化/首次记录'}；"
                     "出演日与票务未公布字段保持待确认"),
        }
    return news_items, ticket_items, statuses

# ---------------------------------------------------------------- YouTube RSS
def resolve_channel_id(handle_url, fallback):
    try:
        page = fetch(handle_url)
        for pat in (r'feeds/videos\.xml\?channel_id=(UC[\w-]+)',
                    r'"externalId":"(UC[\w-]+)"',
                    r'<link rel="canonical" href="https://www\.youtube\.com/channel/(UC[\w-]+)"'):
            m = re.search(pat, page)
            if m:
                return m.group(1), None
        return fallback, "channel_id 解析失败，使用 config/sources.json 中的已核实 fallback"
    except Exception as e:
        return fallback, f"频道页抓取失败（{e}），使用已核实 fallback channel_id"

def fetch_youtube(source_cfg, old_materials):
    handle = source_cfg.get("handle", "")
    slug = re.sub(r"[^a-z0-9]+", "-", handle.lower().strip("@")).strip("-")
    channel_id, warn = resolve_channel_id(source_cfg["url"], source_cfg.get("channel_id_fallback"))
    if not channel_id:
        return None, {"status": "failed", "error": warn or "no channel_id", "count": 0,
                      "note": "无法解析 channel_id，保留旧数据"}
    rss_url = f"https://www.youtube.com/feeds/videos.xml?channel_id={channel_id}"
    try:
        xml_text = fetch(rss_url)
        root = ET.fromstring(xml_text)
    except Exception as e:
        return None, {"status": "failed", "error": str(e), "count": 0,
                      "note": f"RSS 抓取失败（{rss_url}），保留旧数据"}
    ns = {"atom": "http://www.w3.org/2005/Atom", "yt": "http://www.youtube.com/xml/schemas/2015",
          "media": "http://search.yahoo.com/mrss/"}
    items = []
    for entry in root.findall("atom:entry", ns):
        title = (entry.findtext("atom:title", default="", namespaces=ns) or "").strip()
        video_id = entry.findtext("yt:videoId", default="", namespaces=ns)
        published = entry.findtext("atom:published", default="", namespaces=ns)
        link_el = entry.find("atom:link", ns)
        url = link_el.get("href") if link_el is not None else f"https://www.youtube.com/watch?v={video_id}"
        thumb = None
        group = entry.find("media:group", ns)
        if group is not None:
            t = group.find("media:thumbnail", ns)
            if t is not None:
                thumb = t.get("url")
        if not thumb and video_id:
            thumb = f"https://i.ytimg.com/vi/{video_id}/hqdefault.jpg"
        if any(k in title for k in ("MV", "Music Video", "ミュージックビデオ")):
            cat = "music_video"
        elif any(k in title for k in ("配信", "生配信", "ライブ配信")):
            cat = "live_stream"
        else:
            cat = "video"
        items.append({
            "id": f"yt-{slug}-{video_id or sha(url)[:10]}",
            "title_ja": title,
            "title_zh": glossary_zh(title),
            "published_at": published or None,
            "members": members_for(title),
            "platform": "YouTube",
            "url": url,
            "thumbnail": thumb,
            "category": cat,
        })
    if not items:
        return None, {"status": "failed", "error": "RSS 无条目", "count": 0, "note": "保留旧数据"}
    note = f"channel_id={channel_id}，RSS {len(items)} 条"
    if warn:
        note += "；" + warn
    return items, {"status": "partial" if warn else "ok", "error": warn,
                   "count": len(items), "note": note}

# ---------------------------------------------------------------- EBiDAN
def fetch_ebidan():
    cutoff = TODAY_JST - timedelta(days=NEWS_DAYS)
    items, errors, pages_ok = [], [], 0
    for page in range(1, EBIDAN_PAGES + 1):
        url = "https://ebidan.jp/news/list/1/4/?tag=" + (f"&page={page}" if page > 1 else "")
        try:
            page_html = fetch(url)
        except Exception as e:
            errors.append(f"page{page}: {e}")
            break
        pages_ok += 1
        page_dates = []
        for href, _detail_id, inner in re.findall(r'<a[^>]+href="(/news/detail/(\d+))"[^>]*>(.*?)</a>', page_html, flags=re.S):
            text = clean_text(re.sub(r"<[^>]+>", " ", inner))
            m = re.match(r"(\d{4})\.(\d{2})\.(\d{2})\s+(\S+)\s+(.+)", text)
            if not m:
                continue
            d = f"{m.group(1)}-{m.group(2)}-{m.group(3)}"
            page_dates.append(d)
            artist, title = m.group(4), clean_text(m.group(5))
            if artist != "ICEx" and "ICEx" not in title and not detect_members(title):
                continue
            if date.fromisoformat(d) < cutoff:
                continue
            full_url = "https://ebidan.jp" + href
            items.append({
                "id": f"ebidan-{m.group(2) if False else href.rsplit('/', 1)[-1]}",
                "title_ja": title,
                "date": d,
                "category": "ebidan",
                "members": members_for(title),
                "source": "ebidan",
                "source_name": "EBiDAN 官网",
                "url": full_url,
                "sources": [{"name": "EBiDAN 官网", "url": full_url}],
                "body_ja": "",
                "links": [],
            })
        if page_dates and date.fromisoformat(min(page_dates)) < cutoff:
            break
    # 去重
    seen, uniq = set(), []
    for i in items:
        if i["id"] not in seen:
            seen.add(i["id"])
            uniq.append(i)
    if pages_ok == 0:
        return None, {"status": "failed", "error": "; ".join(errors), "count": 0,
                      "note": "EBiDAN 官网（ebidan.jp）抓取失败，保留旧数据"}
    return uniq, {"status": "ok" if not errors else "partial",
                  "error": "; ".join(errors) or None, "count": len(uniq),
                  "note": f"ebidan.jp 新闻列表 {pages_ok} 页，ICEx 相关 {len(uniq)} 条"
                          "（与官网同标题者合并来源）；post.ebidan.jp 为联系表单非新闻站"}

# ---------------------------------------------------------------- 翻译（可选）
def translate_titles(titles):
    """配置 TRANSLATE_PROVIDER 后批量翻译标题，返回 {原文: 译文}；失败返回 {}。"""
    provider = (os.environ.get("TRANSLATE_PROVIDER") or "").strip().lower()
    if not provider or not titles:
        return {}
    limit = env_int("TRANSLATE_LIMIT", 120)
    titles = titles[:limit]
    try:
        if provider == "openai":
            api_key = os.environ.get("TRANSLATE_API_KEY") or os.environ.get("OPENAI_API_KEY")
            if not api_key:
                print("[warn] TRANSLATE_PROVIDER=openai 但未配置 TRANSLATE_API_KEY，降级模板摘要")
                return {}
            base = (os.environ.get("TRANSLATE_BASE_URL") or "https://api.openai.com/v1").rstrip("/")
            model = os.environ.get("TRANSLATE_MODEL") or "gpt-4o-mini"
            result = {}
            for i in range(0, len(titles), 20):
                batch = titles[i:i + 20]
                prompt = ("把下列日文标题逐条翻译成简体中文，保留艺人名、作品名原文与数字，"
                          "只输出 JSON 数组，长度与输入一致，不要解释。\n" +
                          json.dumps(batch, ensure_ascii=False))
                resp = post_json(base + "/chat/completions", {
                    "model": model, "temperature": 0,
                    "messages": [{"role": "user", "content": prompt}],
                }, headers={"Authorization": f"Bearer {api_key}"})
                content = resp["choices"][0]["message"]["content"]
                content = re.sub(r"^```(?:json)?|```$", "", content.strip(), flags=re.M)
                translated = json.loads(content)
                for src, dst in zip(batch, translated):
                    if isinstance(dst, str) and dst.strip():
                        result[src] = dst.strip()
            return result
        if provider == "libretranslate":
            base = (os.environ.get("TRANSLATE_BASE_URL") or "https://libretranslate.com").rstrip("/")
            result = {}
            for t in titles:
                payload = {"q": t, "source": "ja", "target": "zh", "format": "text"}
                if os.environ.get("TRANSLATE_API_KEY"):
                    payload["api_key"] = os.environ["TRANSLATE_API_KEY"]
                resp = post_json(base + "/translate", payload)
                if resp.get("translatedText"):
                    result[t] = resp["translatedText"].strip()
            return result
        print(f"[warn] 未知 TRANSLATE_PROVIDER={provider}，降级模板摘要")
        return {}
    except Exception as e:
        print(f"[warn] 翻译失败，降级模板摘要: {e}")
        return {}

# ---------------------------------------------------------------- ICS
def ics_escape(s):
    return (str(s or "").replace("\\", "\\\\").replace(";", "\\;")
            .replace(",", "\\,").replace("\r\n", "\\n").replace("\n", "\\n"))

def ics_fold(line):
    out, buf = [], ""
    for ch in line:
        if len((buf + ch).encode("utf-8")) > 73:
            out.append(buf)
            buf = " " + ch
        else:
            buf += ch
    out.append(buf)
    return "\r\n".join(out)

def build_ics(schedule, tickets):
    stamp = NOW_JST.astimezone(UTC).strftime("%Y%m%dT%H%M%SZ")
    events = []

    def add(uid_key, summary, dt_start, dt_end, description, url, location=None, all_day=False):
        lines = ["BEGIN:VEVENT", f"UID:{sha(uid_key)[:24]}@icex-days", f"DTSTAMP:{stamp}"]
        if all_day:
            lines.append(f"DTSTART;VALUE=DATE:{dt_start.strftime('%Y%m%d')}")
            lines.append(f"DTEND;VALUE=DATE:{(dt_start + timedelta(days=1)).strftime('%Y%m%d')}")
        else:
            lines.append("DTSTART:" + dt_start.astimezone(UTC).strftime("%Y%m%dT%H%M%SZ"))
            end = dt_end or (dt_start + timedelta(hours=1))
            lines.append("DTEND:" + end.astimezone(UTC).strftime("%Y%m%dT%H%M%SZ"))
        lines.append("SUMMARY:" + ics_escape(summary))
        if location:
            lines.append("LOCATION:" + ics_escape(location))
        desc = description or ""
        if url:
            desc = (desc + "\n" + url).strip()
        if desc:
            lines.append("DESCRIPTION:" + ics_escape(desc[:800]))
        if url:
            lines.append("URL:" + url)
        lines.append("END:VEVENT")
        events.append("\r\n".join(ics_fold(l) for l in lines))

    for it in schedule:
        d = date.fromisoformat(it["date"])
        if d < TODAY_JST - timedelta(days=1):
            continue
        title = it["title_zh"] or it["title_ja"]
        if it.get("start_jst"):
            start = datetime.fromisoformat(it["start_jst"])
            end = datetime.fromisoformat(it["end_jst"]) if it.get("end_jst") else None
            if start.date() < TODAY_JST:
                continue
            add(it["id"], f"[ICEx][{it['type_zh']}] {title}", start, end,
                it.get("description_ja", ""), it["url"], it.get("venue"))
        elif d >= TODAY_JST:
            add(it["id"], f"[ICEx][{it['type_zh']}] {title}", d, None,
                (it.get("description_ja", "") + "\n（时间待公布）").strip(),
                it["url"], it.get("venue"), all_day=True)

    stage_labels = [("apply_start", "申请开始"), ("apply_end", "申请截止"),
                    ("result_at", "抽选结果公布"), ("payment_deadline", "付款截止"),
                    ("ticket_claim_at", "取票开始")]
    for t in tickets:
        title = t["title_zh"] or t["title_ja"]
        for stage in t.get("stages", []):
            for field, label in stage_labels:
                val = stage.get(field)
                if not val:
                    continue
                dt = datetime.fromisoformat(val)
                if dt < NOW_JST - timedelta(days=1):
                    continue
                add(f"{t['id']}-{stage['name']}-{field}",
                    f"[ICEx票务] {label}：{title}（{stage['name']}）",
                    dt, dt + timedelta(minutes=30),
                    stage.get("notes") or "", stage.get("url") or t["url"])
        for dstr in t.get("event_dates", []):
            d = date.fromisoformat(dstr)
            if d < TODAY_JST:
                continue
            if t.get("starts_jst") and dstr == t.get("event_date"):
                start = datetime.fromisoformat(t["starts_jst"])
                add(f"{t['id']}-event-{dstr}", f"[ICEx演出] {title}", start,
                    start + timedelta(hours=2), t.get("notes_ja", ""), t["url"], t.get("venue"))
            else:
                add(f"{t['id']}-event-{dstr}", f"[ICEx演出] {title}", d, None,
                    t.get("notes_ja", ""), t["url"], t.get("venue"), all_day=True)

    header = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//きょうのICEx//Schedule//ZH",
              "CALSCALE:GREGORIAN", "METHOD:PUBLISH", "X-WR-CALNAME:きょうのICEx 日程与票务",
              "X-WR-TIMEZONE:Asia/Tokyo"]
    return "\r\n".join(header + events + ["END:VCALENDAR"]) + "\r\n", len(events)

# ---------------------------------------------------------------- 主流程
def finalize_news(items, old_items, translations):
    old_by_id = {i["id"]: i for i in old_items}
    first_run = not old_items
    out = []
    for it in items:
        it["title_ja"] = clean_title(it.get("title_ja"))
        old = old_by_id.get(it["id"])
        cat_zh = CATEGORY_ZH.get(it["category"], "其他")
        translated = translations.get(it["title_ja"])
        if not translated and old and old.get("title_ja") == it["title_ja"] and \
                old.get("translation_status") == "translated":
            translated = old.get("title_zh")
        if translated:
            title_zh, tstatus = translated, "translated"
            summary_zh = it.pop("_summary_zh", None) or \
                f"官网于 {it['date']} 发布{cat_zh}消息：{title_zh}。详情见原文链接（摘要为模板生成）。"
        else:
            title_zh, tstatus = glossary_zh(it["title_ja"]), "template"
            summary_zh = it.pop("_summary_zh", None) or (
                f"【模板摘要·待翻译】{it['date']} {it['source_name']}发布了{cat_zh}类消息，"
                f"日文标题：《{it['title_ja']}》。中文为术语表模板生成，请以日文原文为准，详情见原文链接。"
            )
        body = it.get("body_ja") or ""
        summary_ja = clean_text(body[:220]) if body else it["title_ja"]
        changed_fields = []
        if old:
            for field in ("title_ja", "date", "category", "body_ja", "url"):
                if old.get(field) != it.get(field):
                    changed_fields.append(field)
            if sha(old.get("links", [])) != sha(it.get("links", [])):
                changed_fields.append("links")
        if first_run:
            is_new = date.fromisoformat(it["date"]) >= TODAY_JST - timedelta(days=3)
        else:
            is_new = old is None
        out.append({
            "id": it["id"],
            "title_ja": it["title_ja"],
            "title_zh": title_zh,
            "summary_zh": summary_zh,
            "summary_ja": summary_ja,
            "date": it["date"],
            "category": it["category"],
            "category_zh": cat_zh,
            "members": it.get("members", []),
            "source": it["source"],
            "source_name": it["source_name"],
            "url": it["url"],
            "sources": it.get("sources") or [{"name": it["source_name"], "url": it["url"]}],
            "is_new": is_new,
            "is_update": bool(old and changed_fields),
            "changed_fields": changed_fields,
            "translation_status": tstatus,
            "body_ja": body,
            "links": it.get("links", []),
        })
    out.sort(key=lambda x: (x["date"], x["id"]), reverse=True)
    return out

def norm_title(t):
    return re.sub(r"[\s　「」『』【】\[\]!！?？・:：/／\-－]", "", t or "").lower()

def main():
    parser = argparse.ArgumentParser(description="きょうのICEx 数据抓取")
    parser.add_argument("--dry-run", action="store_true", help="只抓取解析并打印统计，不写文件")
    args = parser.parse_args()
    started = time.monotonic()
    try:
        sys.stdout.reconfigure(line_buffering=True)
    except Exception:
        pass
    print(f"[icex-days] start {NOW_JST.isoformat()} dry_run={args.dry_run}")

    sources_cfg = load_json(CONFIG_DIR / "sources.json", {"sources": []}).get("sources", [])
    cfg_by_id = {s["id"]: s for s in sources_cfg}

    old_news = load_json(DATA_DIR / "news.json", {"items": []}).get("items", [])
    old_schedule = load_json(DATA_DIR / "schedule.json", {"items": []}).get("items", [])
    old_tickets = load_json(DATA_DIR / "tickets.json", {"items": []}).get("items", [])
    old_materials = load_json(DATA_DIR / "materials.json", {"items": []}).get("items", [])
    old_status = {s["id"]: s for s in load_json(DATA_DIR / "status.json", {"sources": []}).get("sources", [])}

    status = {}

    # 1) 官网 NEWS
    news_items, st = fetch_icex_news(old_news)
    if news_items is None:
        news_items = [dict(i) for i in old_news if i.get("source") == "icex_news"]
        for i in news_items:
            i.pop("_summary_zh", None)
    status["icex_news"] = st
    print(f"[source] icex_news: {st['status']} count={st['count']} {st['note']}")

    # 2) SCHEDULE
    schedule, st = fetch_schedule(old_schedule)
    if schedule is None:
        schedule = old_schedule
    status["icex_schedule"] = st
    print(f"[source] icex_schedule: {st['status']} count={st['count']} {st['note']}")

    # 3) 重点关注
    watch_news, watch_tickets, watch_status = fetch_watchlist(old_news, old_tickets)
    status.update(watch_status)
    for sid, st in watch_status.items():
        print(f"[source] {sid}: {st['status']} count={st['count']} {st['note']}")

    # 4) EBiDAN（与官网同标题合并来源）
    ebidan_items, st = fetch_ebidan()
    if ebidan_items is None:
        ebidan_items = [dict(i) for i in old_news if i.get("source") == "ebidan"]
    status["ebidan"] = st
    print(f"[source] ebidan: {st['status']} count={st['count']} {st['note']}")
    by_norm = {norm_title(i["title_ja"]): i for i in news_items}
    for e in ebidan_items:
        key = norm_title(e["title_ja"])
        if key in by_norm:
            target = by_norm[key]
            if not any(s["url"] == e["url"] for s in target.get("sources", [])):
                target.setdefault("sources", []).append({"name": "EBiDAN 官网", "url": e["url"]})
        else:
            news_items.append(e)
            by_norm[key] = e
    news_items.extend(watch_news)
    seen, deduped = set(), []
    for i in news_items:
        key = i["url"] or sha(i["title_ja"] + i["date"])
        if key in seen:
            continue
        seen.add(key)
        deduped.append(i)
    news_items = deduped

    # 5) YouTube
    materials = []
    for sid in ("youtube_icex_official", "youtube_icextube"):
        cfg = cfg_by_id.get(sid)
        if not cfg:
            continue
        items, st = fetch_youtube(cfg, old_materials)
        if items is None:
            slug = re.sub(r"[^a-z0-9]+", "-", cfg.get("handle", "").lower().strip("@")).strip("-")
            items = [i for i in old_materials if i["id"].startswith(f"yt-{slug}-")]
        materials.extend(items)
        status[sid] = st
        print(f"[source] {sid}: {st['status']} count={st['count']} {st['note']}")
    seen, mats = set(), []
    for m in sorted(materials, key=lambda x: x.get("published_at") or "", reverse=True):
        if m["id"] not in seen:
            seen.add(m["id"])
            mats.append(m)
    materials = mats

    # 6) 票务结构化（新闻详情 + 重点关注）
    tickets = []
    for it in news_items:
        t = ticket_from_news(it)
        if t:
            tickets.append(t)
    tickets = [t for t in merge_tickets(list(reversed(tickets)))
               if t.get("event_dates") or t.get("stages")]
    tickets.extend(watch_tickets)
    seen, tk = set(), []
    for t in tickets:
        if t["id"] not in seen:
            seen.add(t["id"])
            tk.append(t)
    tickets = sorted(tk, key=lambda x: (x.get("event_date") or "9999-12-31", x["id"]))
    if not tickets and old_tickets:
        tickets = old_tickets
        print("[warn] 本轮未解析出票务，保留旧 tickets")
    print(f"[tickets] {len(tickets)} 条")

    # 7) 可选翻译（标题）
    titles = []
    for coll in (news_items, schedule, tickets, materials):
        for i in coll:
            if i["title_ja"] not in titles:
                titles.append(i["title_ja"])
    translations = translate_titles(titles)
    if translations:
        print(f"[translate] 已翻译 {len(translations)} 个标题")
        for coll in (schedule, tickets, materials):
            for i in coll:
                if i["title_ja"] in translations:
                    i["title_zh"] = translations[i["title_ja"]]

    # 8) 新闻定稿（is_new / is_update / 中文摘要）
    news_final = finalize_news(news_items, old_news, translations)

    # 9) link_only 来源 + 状态汇总
    for cfg in sources_cfg:
        sid = cfg["id"]
        if sid in status:
            continue
        if cfg.get("mode") == "link_only":
            status[sid] = {"status": "link_only", "error": None, "count": 0,
                           "note": cfg.get("note", "仅提供官方入口，不抓取内容")}
        else:
            status[sid] = {"status": "failed", "error": "not executed", "count": 0,
                           "note": cfg.get("note", "")}
    status_list = []
    ordered_ids = [s["id"] for s in sources_cfg] + [s for s in status if s not in cfg_by_id]
    for sid in ordered_ids:
        st = status[sid]
        cfg = cfg_by_id.get(sid, {})
        old = old_status.get(sid, {})
        last_success = NOW_JST.isoformat() if st["status"] in ("ok", "partial") else old.get("last_success")
        status_list.append({
            "id": sid,
            "name": st.get("name") or cfg.get("name", sid),
            "status": st["status"],
            "last_success": last_success,
            "last_attempt": NOW_JST.isoformat(),
            "error": st.get("error"),
            "count": st.get("count", 0),
            "url": st.get("url") or cfg.get("url"),
            "note": st.get("note", ""),
        })
        print(f"[status] {sid}: {st['status']} count={st.get('count', 0)}")

    meta = {
        "last_updated": NOW_JST.isoformat(),
        "counts": {"news": len(news_final), "schedule": len(schedule),
                   "tickets": len(tickets), "materials": len(materials)},
    }
    ics_text, ics_count = build_ics(schedule, tickets)
    elapsed = time.monotonic() - started
    print(f"[done] news={len(news_final)} schedule={len(schedule)} tickets={len(tickets)} "
          f"materials={len(materials)} ics_events={ics_count} elapsed={elapsed:.1f}s")

    if args.dry_run:
        print("[dry-run] 未写文件")
        return 0

    DATA_DIR.mkdir(parents=True, exist_ok=True)
    save_json(DATA_DIR / "news.json", {"items": news_final})
    save_json(DATA_DIR / "schedule.json", {"items": schedule})
    save_json(DATA_DIR / "tickets.json", {"items": tickets})
    save_json(DATA_DIR / "materials.json", {"items": materials})
    save_json(DATA_DIR / "status.json", {"sources": status_list})
    save_json(DATA_DIR / "meta.json", meta)
    (DATA_DIR / "calendar.ics").write_text(ics_text, encoding="utf-8", newline="")
    print("[done] 已写入 data/*.json 与 data/calendar.ics")
    return 0

if __name__ == "__main__":
    sys.exit(main())

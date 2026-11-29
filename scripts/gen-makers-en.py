#!/usr/bin/env python3
"""
一次性生成 data/makers-en.json：英文页作者名（maker）的英文转写映射。

策略（人名/团队名不适宜机翻，故用转写+规则）：
  1. 纯中文人名/昵称 → 拼音（pypinyin 词组分组，PascalCase，词间空格）
  2. 组织后缀英译：团队→Team、开发团队→Dev Team、项目组→Project Team、
     工作室→Studio、科技→Tech、实验室→Lab、开发者→Developer、站长→Webmaster 等
  3. 含拉丁字母的 maker：保留英文段原样，中文段转拼音，中间的连接词（的/与/—）处理
  4. 常见网名意译表（人工维护，覆盖高频且拼音可读性差的）

输出：{ "原maker": { "makerEn": "英文名", "at": "YYYY-MM-DD" } }
依赖：pypinyin（仅本脚本用，生成产物后项目本身零依赖）
用法：python3 scripts/gen-makers-en.py [--dry]
"""
import json, re, sys
from pathlib import Path
from datetime import date
from pypinyin import lazy_pinyin, Style

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "data" / "projects.json"
OUT = ROOT / "data" / "makers-en.json"
DRY = "--dry" in sys.argv
TODAY = date.today().isoformat()

# 组织/身份后缀 → 英文（越长越优先，按 key 长度降序匹配）
SUFFIX_MAP = {
    "开发团队": "Dev Team", "设计团队": "Design Team", "技术团队": "Tech Team",
    "项目组": "Project Team", "工作室": "Studio", "实验室": "Lab",
    "科技": "Tech", "软件": "Software", "网络": "Network", "小组": "Group",
    "团队": "Team", "开发者": "Developer", "站长": "Webmaster",
    "同学": "", "先生": "", "老师": "", "大佬": "", "小朋友": "",
}
# maker 里括号内城市标注 → 标准英文名（覆盖最常见的）
CITY_EN = {
    "南京":"Nanjing","上海":"Shanghai","北京":"Beijing","广州":"Guangzhou","深圳":"Shenzhen",
    "成都":"Chengdu","杭州":"Hangzhou","武汉":"Wuhan","长沙":"Changsha","重庆":"Chongqing",
    "西安":"Xi'an","苏州":"Suzhou","郑州":"Zhengzhou","天津":"Tianjin","东莞":"Dongguan",
    "珠海":"Zhuhai","厦门":"Xiamen","宁波":"Ningbo","昆明":"Kunming","长春":"Changchun",
    "沈阳":"Shenyang","大连":"Dalian","青岛":"Qingdao","济南":"Jinan","合肥":"Hefei",
    "福州":"Fuzhou","无锡":"Wuxi","佛山":"Foshan","烟台":"Yantai","太原":"Taiyuan",
    "石家庄":"Shijiazhuang","哈尔滨":"Harbin","南昌":"Nanchang","贵阳":"Guiyang",
    "南宁":"Nanning","海口":"Haikou","兰州":"Lanzhou","乌鲁木齐":"Urumqi","香港":"Hong Kong, China",
    "山东":"Shandong","广东":"Guangdong","江苏":"Jiangsu","浙江":"Zhejiang","四川":"Sichuan",
    "个人网站":"personal site","博客":"blog",
}

# 高频网名/昵称的人工意译（拼音可读性差或有意译惯例的）
MANUAL = {
    "微言": "Weiyan", "松柏": "Songbai", "刀刀": "Daodao", "萝卜": "Luobo",
    "小明": "Xiaoming", "老钱": "Lao Qian", "阿東": "Adong", "阿歪": "A-wai",
    "石头": "Shitou", "一箭": "Yijian", "一刀": "Yidao", "风逝": "Fengshi",
    "鬼画符": "Ghost Scribble", "糖醋陈皮": "Sweet & Sour Tangerine Peel",
    "奔跑的小山猪": "Running Little Boar", "疯狂的小波": "Crazy Xiaobo",
    "白日梦想家 Hi Daydream": "Hi Daydream", "数字生命卡兹克": "Digital Life Kazike",
    "程序员鱼皮": "Programmer Yupi", "开发者创业老杨": "Developer & Founder Lao Yang",
    "许昌北海医院张重阳": "Zhang Chongyang, Xuchang Beihai Hospital",
    "自力6XStudio": "Zili 6XStudio", " Worldku 团队": "Worldku Team",
    "Wenxi闻西": "Wenxi", "影下独作 IndieShade": "IndieShade",
    "Owen Teng · 滕新阳 — 与 Robinson AI Lab 共建": "Owen Teng (Teng Xinyang), co-built with Robinson AI Lab",
    "AI 酋长 Andy": "AI Chief Andy", "gessov 的开发者": "Developer of gessov",
    "Twinkle Model 站长": "Twinkle Model Webmaster",
}

def cap_words(s):
    """拼音词组分组，每词首字母大写，词间空格。"""
    words = lazy_pinyin(s, style=Style.NORMAL)
    return " ".join(w[:1].upper() + w[1:] for w in words if w)

def has_latin(s):
    return bool(re.search(r"[A-Za-z]", s))

def transcribe(maker):
    if maker in MANUAL:
        return MANUAL[maker]
    s = maker.strip()
    # 提取并英译组织后缀词：用空格替换（保留两侧品牌名），后缀统一放末尾
    suffix_hits = []
    work = s
    for key in sorted(SUFFIX_MAP, key=len, reverse=True):
        if key in work:
            work = work.replace(key, " ")
            suffix_hits.append(SUFFIX_MAP[key])
    suffix_hits = [h for h in suffix_hits if h]

    # 城市/来源标注英译（如（上海）→(Shanghai)、[个人网站]→[personal site]）
    for city, en in CITY_EN.items():
        work = work.replace(city, en)
        work = work.replace("（" + en + "）", "(" + en + ")")

    # 按段切分：中文连续段 / 其他（英文、标点、空格）
    segments = re.split(r"([\u4e00-\u9fff]+)", work)
    parts = []
    for seg in segments:
        if not seg or not seg.strip():
            continue
        if re.fullmatch(r"[\u4e00-\u9fff]+", seg):
            parts.append(cap_words(seg))
        else:
            t = seg.strip(" ·—-：:")
            if t:
                parts.append(t)
    parts = [p for p in parts if p]
    core = " ".join(parts)
    # 后缀拼到末尾（去重、保序）
    seen = set(); tails = []
    for h in suffix_hits:
        if h and h not in seen:
            seen.add(h); tails.append(h)
    if tails:
        core = (core + " " + " ".join(tails)).strip()
    core = re.sub(r"\s+", " ", core).strip()
    return core or maker

def main():
    data = json.loads(SRC.read_text(encoding="utf-8"))
    cjk = lambda s: bool(re.search(r"[\u4e00-\u9fff]", s or ""))
    makers = sorted({p["maker"] for p in data["projects"] if p.get("maker") and cjk(p["maker"])})
    result = {}
    for m in makers:
        result[m] = {"makerEn": transcribe(m), "at": TODAY}
    if DRY:
        for m in makers[:60]:
            print(f"{m[:30]:<32} => {result[m]['makerEn']}")
        print(f"... 共 {len(makers)} 条")
        return
    OUT.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"[gen-makers-en] 写入 {OUT}：{len(result)} 条")

if __name__ == "__main__":
    main()

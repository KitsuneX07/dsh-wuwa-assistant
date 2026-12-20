# 原始数据与视频取证

当 Nanoka 网页无法直接读取技能数据、攻略视频缺少章节或字幕，或需要补查可能改变关键结果的机制时使用本参考。优先取得开发者指定版本与来源的资料，将实际使用的版本、URL 和片段时间戳记录在角色记录中。

## Nanoka 数据表

角色网页路径为 `https://ww.nanoka.cc/character/<角色ID>`。对应的版本化原始 JSON 可直接读取。先按开发者指定版本或现有模型的 `dataVersion` 确定版本，避免混用版本。

| 数据 | 原始 JSON 路径（相对于 `https://static.nanoka.cc/ww/<版本>/`） |
| --- | --- |
| 角色 | `zh/character/<角色ID>.json` |
| 武器 | `zh/weapon/<武器ID>.json` |
| 声骸 | `zh/echo/<声骸ID>.json` |
| 合鸣效果 | `zh/sonata.json` |

角色详情中优先读取 `skill_trees` 的技能节点及其中的 `skill.desc`、`param`、`level`、`damage`，再读取 `chains`。每个 `damage` 条目的 `rate_lv` 除以 10000 得倍率，`energy` 除以 100 得基础共鸣回复。用技能等级表的总命中描述核对各伤害 ID 的使用次数；多个 ID 的倍率相同仍需要确认各自顺序和重复次数。

例如，忌炎的 3.8 数据可直接下载到临时文件，并通过 Python 提取精简的倍率、回能与类型对照，避免把完整技能树、剧情和素材路径全部读入上下文。

```bash
character_data=$(mktemp)
curl -fLSs --max-time 30 \
  https://static.nanoka.cc/ww/3.8/zh/character/1404.json \
  -o "$character_data"
python - "$character_data" <<'PY'
import json, sys

data = json.load(open(sys.argv[1]))
for node, entry in data['skill_trees'].items():
    skill = entry['skill']
    if not skill.get('damage'):
        continue
    print(node, skill['name'])
    for damage_id, hit in skill['damage'].items():
        print(damage_id, hit['rate_lv'][0], hit['energy'], hit['type'])
PY
```

上例只显示 1 级倍率供关联伤害 ID，录入模型时从同一数据源取得完整 `rate_lv` 数组。静态面板已有的版本数据见 `src/combat/builds/stats.generated.json`，生成入口见 `tools/gen-combat-stats.mjs`。

## B 站视频

1. 先检查网页章节、字幕及开发者指定的时间范围。网页内容不足时，从 BV 号查询视频信息。

   - `https://api.bilibili.com/x/web-interface/view?bvid=<BV号>` 返回 `data.pages` 和各分 P 的 `cid`。
   - `https://api.bilibili.com/x/player/v2?bvid=<BV号>&cid=<cid>` 返回 `data.view_points` 和 `data.subtitle`，用于定位章节、字幕。
   - `https://api.bilibili.com/x/player/playurl?bvid=<BV号>&cid=<cid>&qn=32&fnval=16` 可返回 `data.dash.video` 中的画面流地址和编码。请求携带普通浏览器 User-Agent 和视频页面 Referer。选择足够看清角色、回路条和技能图标的画质。

2. 下载可访问的画面流到临时目录。例如从返回数据选取 480P AVC 流的 `baseUrl`，使用 `curl -fLSs --max-time 120 -A 'Mozilla/5.0' -e '<视频页面URL>' '<baseUrl>' -o '<临时文件>.m4s'`。API 返回失败或需要登录时，记录原因，沿用已有可访问来源；需要的视频证据仍缺失时说明对应机制的待核实项。
3. 没有章节或字幕时，先在指定范围内按约 10–15 秒抽取一张缩略图，拼成时间索引。找到相关演示后，再按约 1–2 秒采样，只有事件顺序或命中间隔会改变结算且仍有歧义时才逐帧核对。保留原始视频绝对时间戳。

例如 `ffmpeg` 对 140–200 秒抽帧，每两秒一张，4×4 拼图，每张标记原视频时间。将路径替换为本次下载文件及临时输出目录；粗略定位时将 `fps=1/2` 改为 `fps=1/15`。

```bash
ffmpeg -hide_banner -loglevel error \
  -ss 140 -i "$video_path" -an \
  -vf "trim=duration=60,setpts=PTS-STARTPTS+140/TB,fps=1/2,scale=640:-2,drawtext=text='%{pts\:hms}':x=4:y=4:fontsize=22:fontcolor=white:box=1:boxcolor=black,tile=4x4,setpts=PTS-STARTPTS" \
  -q:v 3 "$frame_dir/segment-%02d.jpg"
```

按主技能中的观察要点记录画面变化。利用画面内字幕辅助理解作者解说。数值推算保留计算依据与估测标记，只将实际核对的最短片段写入角色记录。

## 补充资料

按[资料采信与数值可信度](../../../dev-docs/combat/combat-simulator-plan.md#资料采信与数值可信度)判断是否需要补查。围绕可能改变关键结果的分歧选取来源，证据足以区分时停止。

| 来源 | 适合查找 |
| --- | --- |
| [日文「鳴潮 (めいちょう) Wiki」](https://wikiwiki.jp/w-w/共鳴者一覧) | 角色页的 `スキル考察`、`共鳴回路` 和 `キャラチェンジ攻撃`。部分角色有逐段资源、普攻衔接、切人和取消时点的记录。对照作者标注的实测、目测与推算，例如[吟霖的逐段审判值](https://wikiwiki.jp/w-w/吟霖#forte_circuit)和[忌炎的回路条目测](https://wikiwiki.jp/w-w/忌炎#forte_circuit)。 |
| [B 站 BWIKI](https://wiki.biligame.com/wutheringwaves/首页)、[灰机 Wiki](https://wuwa.huijiwiki.com/)、[Nod Wiki 中文版](https://nod.wiki/zh-cn/wuthering-waves/wiki/characters/1302?section=skills) | 中文招式名、技能文本、等级倍率、固有技能与共鸣链。核对页面或条目的版本。 |
| [TapTap 鸣潮攻略](https://www.taptap.cn/moment/547934240231132708)、[17173 鸣潮攻略](https://news.17173.com/z/mingchao/content/12182024/154244551.shtml)、[游侠手游鸣潮攻略](https://m.ali213.net/news/240606/212793.html) | 按角色名、招式名和游戏版本找中文实测或操作演示。链接是吟霖示例，可用于定位同站其他角色。 |

将采用的结论、页面小节或视频时间戳、游戏版本及测试条件记入角色记录。目测和推算保留估测标记。同一版本和条件下的来源冲突按[资料采信与数值可信度](../../../dev-docs/combat/combat-simulator-plan.md#资料采信与数值可信度)处理。

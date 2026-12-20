# 默认资料来源与取证方法

开发者未另行指定时，默认从本地 [Nanoka 数据表](#nanoka-数据表)取技能文本、倍率与回能，用[鱼头角色页](#鱼头角色页)核对回路、连招及切人机制。开发者提供视频时，再按[视频取证步骤](#b-站视频)核对实战。没有视频也可直接适配，无需索要链接。角色记录写明实际使用的版本、出处和视频时间戳。资料缺失或冲突时按[资料采信与数值可信度](../../../dev-docs/combat/combat-simulator-plan.md#资料采信与数值可信度)决定是否补查。

## Nanoka 数据表

从仓库根目录用 [`tools/nanoka-source.mjs`](../../../tools/nanoka-source.mjs) 读取并校验本地文件。`readSource()` 读取 [`vendor/nanoka/source.json`](../../../vendor/nanoka/source.json) 的版本、来源与文件锁。用索引的 `zh` 和属性核对数字 ID，同名多 ID 时再对照已有模型。首次实装版本只决定角色目录，数据版本取 `source.version`，开发者指定其他版本时单独核对。

| 读取函数 | 本地根目录 | 相对路径 |
| --- | --- | --- |
| `readCommitted` | `vendor/nanoka/` | `character.json`、`weapon.json`、`echo.json`、`zh/echo/<ID>.json`、`zh/sonata.json` |
| `readCached` | `.cache/nanoka/<版本>/` | `zh/character/<ID>.json`、`zh/weapon/<ID>.json` |

新 worktree 可能缺少未纳入 Git 的缓存。用 `git worktree list` 找到已有缓存的工作树，核对版本后只复制所需的缓存文件到当前树同一相对位置，再用当前树的 `readCached` 校验。没有可用副本时，从 `source.url/<相对路径>` 按需补取并核对锁定的 SHA-256。校验失败时停止使用该副本，记录缺口。更新整份快照另按 [vendor 约定](../../../vendor/README.md)处理。

例如，提取忌炎的伤害 ID、一级倍率、基础共鸣回复与伤害类型，同时输出可记入角色记录的来源 URL。

```bash
node --input-type=module -e '
import { readSource, readCommitted, readCached } from "./tools/nanoka-source.mjs";
const source = readSource();
const id = 1404;
const path = `zh/character/${id}.json`;
const data = readCached(source, path);
console.log(readCommitted(source, "character.json")[id].zh, source.version, `${source.url}/${path}`);
for (const [node, { skill }] of Object.entries(data.skill_trees))
  for (const [key, hit] of Object.entries(skill?.damage ?? {}))
    console.log(node, skill.name, key, hit.rate_lv[0] / 10000, hit.energy / 100, hit.type);
'
```

录入模型时保留完整 `rate_lv` 数组。对照 `skill.desc`、`param`、`level`、`damage` 与 `chains` 核对总命中数和重复次数。同倍率、同回能且不改变触发的 ID 顺序可估测并记录。静态面板数据见 `src/combat/builds/stats.generated.json`。

## 鱼头角色页

从[鱼头的泰缇斯数据库公开接口](https://xytgfm.wiki/api/get-data)的 `data.characters` 找到对应条目。角色页为 `https://xytgfm.wiki/character/` 加上 `encodeURIComponent(条目.id)`。通常可直接用中文全名，例如[今汐](https://xytgfm.wiki/character/今汐)。只编码路径最后一段，保留站内标点。

- [漂泊者（湮灭）](https://xytgfm.wiki/character/漂泊者（湮灭）)使用全角括号，和 Nanoka 的 `漂泊者·湮灭`、仓库目录 `漂泊者-湮灭` 写法不同。
- 菲比分为[菲比（蓝）](https://xytgfm.wiki/character/菲比（蓝）)和[菲比（黄）](https://xytgfm.wiki/character/菲比（黄）)，按形态分别核对。`秧秧·玄翎`、`陆·赫斯` 等保留间隔号。

页面依赖脚本渲染时可直接读同一接口。先按名字找候选，再按完整 `id` 确认。下面以漂泊者为例。

```bash
curl -fLsS --max-time 30 https://xytgfm.wiki/api/get-data | node -e '
const { data } = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
for (const c of data.characters.filter(c => c.name.includes("漂泊者")))
  console.log(c.id, c.element, "https://xytgfm.wiki/character/" + encodeURIComponent(c.id));
'
```

按问题选读 `circuitAnalysis`（回路）、`skillAnalysis`（技能）、`combos`（连招）、`swapPoints`（切人点）和 `advanced`（进阶）。核对实际内容，注明未标明的版本或缺失的条目。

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

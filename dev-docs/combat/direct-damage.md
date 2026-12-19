# 单击直伤结算

从 [模拟器入口](../../src/combat/index.ts) 导入两个函数。`calculateDirectDamage` 接受已经选好受益属性、倍率、修正和敌人条件的一击。`settleHavocRoverDamage` 读取暗主的实际回放，逐击准备这些输入，再调用同一个内核。两者都是纯计算。只查询行为时沿用 `createBattle`，无需提供面板。

## 从回放查看破命首击

从仓库根目录用支持直接加载 TypeScript 的 Node 运行。

```ts
import { createBattle, settleHavocRoverDamage } from './src/combat/index.ts';

const battle = createBattle({
  character: 1604, sequence: 1, passives: ['变格'], resources: { 暗流: 100 },
});
const replay = battle.run([
  { type: 'execute', action: '灭音' },
  { type: 'execute', action: '破命' },
]);
const setup = {
  level: 90, attack: 2000, critRate: 0.6, critDamage: 2.2,
  skillLevels: { 7: 1 },
  enemy: { id: 'enemy', level: 90, havocResistance: 0.1 },
};
const report = settleHavocRoverDamage(replay.events, setup);
const first = report.hits.find(hit => hit.step === 2);
console.log(first?.event, first?.input, first?.damage, report.unresolved);
```

每条 `hits` 保留步骤、原始命中事件、使用的技能等级、内核输入和计算结果。查看 `event.modifiers` 可追溯增益来源。固定面板应排除这些动态修正。可另传常驻湮灭加成 `havocBonus` 和按伤害类型区分的 `typeBonus`。加深、减防、无视防御和独立系数若在回放参数中指定，视为覆盖每一击。条件变化时由角色模型在命中时记录修正。

先检查 `replay.ok`。失败时只结算已成功的步骤。`unresolved` 列出来源或目标不符、缺技能等级、缺倍率和五链基础命中不全的事件。有缺口时 `totalExpected` 为 `null`，`subtotalExpected` 只含已结算部分。面板或乘区输入越界时内核抛出 `RangeError`。跨会话比较应同时保存 `battle.record()` 和 `setup`。

## 乘区与精度

所有比例用小数，暴击伤害填总倍率，如 220% 填 2.2。`independentMultipliers` 每项填已确认适用的独立系数，如独立提升 10% 填 1.1。省略可选修正表示没有这项增益。单击内核接收对应元素的有效抗性，暗主回放从目标的湮灭抗性开始，加上命中记录里的带符号修正。

```text
基值 = 受益属性 × 技能倍率
角色项 = 800 + 8 × 角色等级
有效防御 = [800 + 8 × (敌人等级 − 1)] × (1 − 减防) × (1 − 无视防御)
防御区 = 角色项 / (角色项 + 有效防御)
抗性区 = 1 − R / 2            当有效抗性 R < 0
       = 1 − R                当 0 ≤ R < 0.8
       = 1 / [5 × (R + 0.2)]  当 R ≥ 0.8
非暴击 = 基值 × (1 + 适用增伤之和) × (1 + 加深) × 防御区 × 抗性区 × 各独立系数之积
暴击 = 非暴击 × 暴击伤害总倍率
期望 = (1 − p) × 非暴击 + p × 暴击，p 为限制在 [0, 1] 内的暴击率
```

开发者确定沿用上述高抗公式。逐击计算、暴击加权、派生伤害和汇总全程保留小数，展示时再取整。内核不抽取随机暴击。五链「万物寂听」按开发者决定取本次强化普攻第五段五击结算之和的 50%，保留重复命中，不重复计算增益或暴击。其期望单列在 `additional`，只计入总和一次。

## 手算对照

按[暗主模型](characters/1_0/漂泊者-湮灭/README.md#命中与倍率)，灭音先命中，进入暗涌后破命才有变格的 20% 加成。破命首击 `1604004011` 属于共鸣技能，倍率取节点 7。一级倍率为 13900 / 10000 = 1.39。一链再加 30%，增伤区由 1.20 到 1.50，提升 25%。

上例一链的首击非暴击为 2000 × 1.39 × 1.50 × 1520 / 3032 × 0.90 ≈ 1881.451187。乘 2.2 得暴击，乘 (0.4 + 0.6 × 2.2) 得期望。下表为展示保留六位小数。

| 只改变指定条件 | 非暴击 | 暴击 | 期望 |
| --- | ---: | ---: | ---: |
| 零链，90 级敌人，10% 湮灭抗性 | 1505.160950 | 3311.354090 | 2588.876834 |
| 一链，其他条件不变 | 1881.451187 | 4139.192612 | 3236.096042 |
| 一链，敌人改为 100 级 | 1833.084833 | 4032.786632 | 3152.905913 |
| 一链，敌人仍为 90 级，抗性改为 40% | 1254.300792 | 2759.461741 | 2157.397361 |

破命共 139% 两击和 5% 四击。上例六击合计期望约 6937.817414，加上灭音为 8718.834301。零链且不解锁固有技能时，[三套强化普攻回放](characters/1_0/漂泊者-湮灭/README.md#攻略回放)在同一面板和敌人条件下，节点 3、7 均一级，合计倍率为 114.75% + 3 × 380.75% + 298% + 765%，44 击期望约 36008.358839。

## 依据与范围

- [Nanoka 3.8 角色 1604](https://static.nanoka.cc/ww/3.8/zh/character/1604.json) 的 `skill_trees[node].skill.damage[id].rate_lv` 按技能等级减一索引。[暗主倍率表](../../src/combat/characters/1_0/漂泊者-湮灭/rates.ts)保留全部 20 档数据，仅用于查表。当前 35 个伤害 ID 均为攻击力倍率、湮灭属性。唤声采用节点 8 说明中的文本倍率。
- 防御与抗性函数沿用旧分支 `8f70314` 的计算方法。[乘区攻略 02:15–02:47](https://www.bilibili.com/video/BV1yryczuEGd/?t=135) 的抗性 10% 到 −4% 得到 13.33% 提升。90 级对 100 级，单独减防 12% 提升 6.54%，另有 26% 无视防御时提升 21.72%。[03:14–03:43](https://www.bilibili.com/video/BV1yryczuEGd/?t=194) 展示同区增伤相加、加深另乘。上述样例用于复核算法，暗主数字为固定输入推算。
- 目前只结算直伤及上述五链派生伤害。动态装备、队伍、效应、处决和时长留待后续接入。见[内核测试](../../src/combat/engine/damage.test.ts)和[暗主结算测试](../../src/combat/characters/1_0/漂泊者-湮灭/damage.test.ts)。

## 个人面板与已保存角色结算

`wuwa_characters` 的 `detail` 可显式指定 `include: ["panel"]` 检查面板。省略分组时保持原有输出。以下查询适用于已保存的气动漂泊者。

```json
{"operation":"detail","characters":[1408],"include":["panel"]}
```

[面板重建](../../src/combat/builds/panel.ts)按等级与突破分别查角色和武器基础值。声骸主副词条逐件计入，套装按实际件数激活。库街区面板只参与校验。

根据开发者提供的秧秧、相里要游戏面板和导出记录，静态面板采用分阶段向下取整。守岸人的出战加成不参与推导。

1. 角色和武器的基础值分别向下取整，再相加。秧秧的攻击白值为 `floor(100.73) + floor(296.7462) = 396`。
2. 生命、攻击、防御各自应用合计百分比，再加固定值，最后向下取整。相里要的攻击为 `floor((425 + 587) × 1.12) = 1133`。
3. 暴击、共鸣效率等百分比属性先合计，再向下截断到小数点后一位。例如 147.359872% 显示为 147.3%。攻击百分比等中间值不做此截断。

`contributions` 保留原始来源数值，`stats` 为取整后的静态面板。已保存角色以该面板为起点加入首位声骸和命中修正。伤害内核继续保留逐击与汇总的小数精度。这里验证的是面板显示值，游戏内部伤害计算的精度尚无实测对照。

- `stats` 的百分比以百分点表示。`contributions` 区分基础值、固定值和百分比，声骸槽位从 1 开始。`comparison` 按库街区返回的属性列出重建值、显示值及两者之差。词条显示精度可能影响差值，不能据此断言所有差异均由取整造成。
- `leadBonuses` 单列首位声骸常驻效果，已建模的梦魇·无冠者在命中事件中计入，其余首位加成在生成结算面板时计入。武器百分比增攻以分别截断后合计的角色和武器白值 `baseAttack` 为基数，增量加到静态攻击后保留小数。详见[装备模型](equipment-models.md)。`excluded` 列出未模拟的条件武器效果、套装触发效果和主动声骸技能。共鸣效率只用于核对面板和估算回能，单人回放记录基础回能，队伍回放按效率记录命中回能。伤害公式不读取共鸣效率。战斗轴指定解放时，即使共鸣能量为零也可施放。
- `gaps` 非空时只能核对已知部分。技能树位置码 2-1 至 2-5、3-1 至 3-5 全部出现时计入八个属性节点和两个固有技能，空数组表示全部未开。部分、缺失或异常时报告 `unknown_nodes`，不按角色等级推断。

在 `wuwa_combat` 中仅指定角色时，优先使用[开发者模板](../../src/combat/builds/templates.ts)。已配置[暗主](characters/1_0/漂泊者-湮灭/README.md#默认模板)、[散华](characters/1_0/散华/README.md#默认模板)和[维里奈](characters/1_0/维里奈/README.md#默认模板)。传入 `{"character":1604}` 可查看面板、技能等级、五件声骸与来源。默认敌人 100 级，各抗性 10%。用 `enemy` 单独指定模板的敌人条件，如 `{"character":1604,"enemy":{"enemyLevel":90,"havocResistance":0.2}}`。暗主还可使用 `compareEcho` 做单件对比。手填链数或被动会进入手动行为模拟。无模板角色默认只模拟行为。

仅用户明确要求使用个人练度时传入 `saved`，空对象沿用默认敌人条件。指定其他条件时放在 `saved` 内，不能同时传入 `enemy`。账号缺失或形态不匹配时返回错误。通过 `build.source` 区分 `template` 和 `saved`。

`createBattle` 和 `createTeam` 在只提供角色和战斗起点时自动使用模板。显式提供 `sequence`、`passives`、`equipment` 或 `healingStats` 时按手动配置执行。模板回放可直接调用 `settleCharacterDamage(id, events)`，自定义练度则传入匹配的第三个参数。

```json
{
  "character": 1604,
  "saved": {"enemyLevel": 90, "havocResistance": 0.1},
  "resources": {"暗流": 100},
  "steps": [{"type":"execute","action":"灭音"},{"type":"execute","action":"破命"}]
}
```

此模式自动读取链数和固有技能，拒绝手填 `sequence` 或 `passives`。暗主匹配角色 ID 1604 和湮灭属性。[维里奈](characters/1_0/维里奈/README.md)匹配 ID 1503 和衍射属性，使用 `spectroResistance`。[散华](characters/1_0/散华/README.md)匹配 ID 1102 和冷凝属性，使用 `glacioResistance`，无常凶鹭另取 `havocResistance`。缺失形态或面板有缺口时停止并说明原因。返回的 `build` 含面板、技能等级、武器和结算输入，`damage` 含逐击结果及缺口。详见[接入测试](../../test/combat-panel.test.ts)。

[数值表生成脚本](../../tools/gen-combat-stats.mjs)读取 Nanoka 3.8 的[角色索引](https://static.nanoka.cc/ww/3.8/character.json)、[武器索引](https://static.nanoka.cc/ww/3.8/weapon.json)和中文详情。运行 `node tools/gen-combat-stats.mjs` 更新基础曲线、节点和常驻武器被动。运行期无须联网。库街区记录的更新时间和数值表版本独立保留。

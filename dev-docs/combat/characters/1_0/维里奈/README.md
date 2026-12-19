# 维里奈单人回放

角色 1503，首次实装 1.0。[动作与效果](../../../../../src/combat/characters/1_0/维里奈/index.ts)复用施放、资源、冷却、逐击结算及[治疗与增益](../../../../../src/combat/engine/support.ts)。[倍率表](../../../../../src/combat/characters/1_0/维里奈/data.ts)取自 [Nanoka 3.8](https://static.nanoka.cc/ww/3.8/zh/character/1503.json) 的技能节点 1、2、3、6、7。攻击倍率按伤害 ID 的 `rate_lv` 除以 10000，基础共鸣和协奏按 `energy`、`element_power` 除以 100。治疗采用对应技能等级的固定值和攻击百分比。回放按单目标全命中、基础回能计算。

## 复现攻略轮转

[视频 08:04–08:26](https://www.bilibili.com/video/BV1zW421R774/?t=484)里，普通切入自带第三段，接两次普攻取一层光合，技能再取一层。解放后先开鸣钟之龟，再跳起短按三次。前两段强化，第三段普通。下例省略鸣钟之龟，单独验证角色。传入 `wuwa_combat` 即可回放。

```json
{
  "character": 1503,
  "active": false,
  "resources": {"resonance": 175},
  "steps": [
    {"type":"input","input":"swapIn"},
    {"type":"input","input":"basicAttack"},
    {"type":"input","input":"basicAttack"},
    {"type":"input","input":"resonanceSkill"},
    {"type":"input","input":"liberation"},
    {"type":"input","input":"jump"},
    {"type":"input","input":"basicAttack"},
    {"type":"input","input":"basicAttack"},
    {"type":"input","input":"basicAttack"},
    {"type":"input","input":"swapOut"}
  ]
}
```

| 动作 | 光合能量 | 本段协奏增量 |
| --- | --- | ---: |
| 普通切入、第四段、第五段 | 0 → 1 | 15.27 |
| 扩繁试验、草木生长 | 1 → 2 | 30 + 20 |
| 跳起后三段空攻 | 2 → 0 | 14.93 + 24 |
| 盛放 | 0 | 消耗 100 |

协奏理论合计 104.20，实际封顶 100。上述数字由资料推算，画面只能核对满环。解放花费 175 共鸣，随后空攻回 4.63。加上 `"saved":{"enemyLevel":90,"spectroResistance":0.1}` 使用已保存练度。首位为无归的谬误时，可在起跳前插入 `{"type":"execute","action":"无归的谬误"}`。此时声骸基础回能另计 3.04。实装的首位声骸以保存的槽位为准。

## 行为证据与边界

- [普通切入 03:14–03:36](https://www.bilibili.com/video/BV1zW421R774/?t=194)和[配队网](https://xytgfm.wiki/character/维里奈)支持普通切入接四、五段。按节点 7 详细说明，第五段命中加一层，变奏和技能施放各加一层，上限四层。二链技能额外加一层和 10 协奏。变奏、重击后按浮空处理，短按接空中第一段，长按下落。空中无法释放技能、解放和声骸。三段打完自动落地，提前落地用 `land`。
- [重击与空攻 04:24–05:42](https://www.bilibili.com/video/BV1zW421R774/?t=264)和[回路面板 09:26](https://www.bilibili.com/video/BV1zW421R774/?t=566)显示逐段消耗。每次强化重击或强化空攻花一层、治疗并回 12 协奏。强化重击两击基础协奏共 4.66，空中第三段三击只花一层。强化动作沿用普通对应动作的耐力消耗。
- [光合标记 06:16](https://www.bilibili.com/video/BV1zW421R774/?t=376)持续 12 秒。解放命中后挂标记，后续命中触发维里奈协同攻击及登场角色治疗。伤害 ID 1503031013 按解放伤害，三链标记治疗加成 12%。多击暂按首击后响应，协同不递归。再次触发需声明 `cooldownReady` 的 `group` 为光合标记（1 秒），标记到期另用 `stateExpired`。六链按开发者决定独立计次，每个强化招式命中额外协同一次并治疗全队，强化招式自身增伤 20%。
- [自然的献礼和盛放](https://www.bilibili.com/video/BV1zW421R774/?t=462)按施放生效。强化招式、解放和延奏触发固有技能的全队攻击提升 20%（20 秒）及四链衍射加成 15%（24 秒）。同源刷新。满协奏切出触发盛放，记录全队加深 15%（30 秒）、下一位每秒治疗 19% 攻击（6 秒）和一链登场角色每 5 秒治疗 20% 攻击（30 秒）。持续治疗只给施放时每跳参考值。
- 即时治疗量为（固定值 + 当前攻击 × 系数）×（1 + 治疗加成）。`amount` 为理论量，给定 `hp` 时 `restored` 为本人实际回复。五链仅在治疗前本人低于半血时再加 20% 治疗加成。未提供血量时不假设处于低血线。单人数据无法判断队友血线。
- [生命的恩惠 07:21](https://www.bilibili.com/video/BV1zW421R774/?t=441)在提供 `hp` 且被动可用时，用 `{"type":"lethalHit","remainingHp":1}` 显式声明获救及剩余血量。1 是示例输入。护盾取当时攻击的 120%，持续 10 秒，冷却 600 秒，分别声明到期。未模拟敌人攻击与盾值消耗。

## 装备与后续验证

- [奇幻变奏](https://static.nanoka.cc/ww/3.8/zh/weapon/21050024.json)按精炼回 8、10、12、14、16 协奏。每次技能施放最多触发一次，20 秒独立冷却。
- [隐世回光](https://static.nanoka.cc/ww/3.8/zh/sonata.json)两件常驻治疗加成 10%。五件按开发者决定，发出即时治疗即触发，满血也算。全队攻击提升 15%，持续 30 秒，暂按治疗后生效，随后命中受益。
- [无归的谬误](https://static.nanoka.cc/ww/3.8/zh/echo/6000060.json)用生命上限。五级短按按伤害表 1585 取 15.85%，说明参数为 15.86%。`execute` 附带 `holdHits` 表示长按，初击后按指定次数持续攻击再结尾，未模拟持续耐力消耗。初击后记录自身共鸣效率和全队攻击各提升 10%，持续 20 秒。冷却 20 秒。共鸣效率仅记录。
- [角色测试](../../../../../src/combat/characters/1_0/维里奈/model.test.ts)和[配装测试](../../../../../test/combat-panel.test.ts)覆盖单人行为。下一位角色加入后，使用指定三人队核对后台触发、换人后增益归属、持续治疗跳数与目标。当前不推进其他角色。

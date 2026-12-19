# 维里奈（1503）

## 资料

- [Nanoka 3.8](https://static.nanoka.cc/ww/3.8/zh/character/1503.json)：技能节点 1、2、3、6、7 的倍率与逐击基础共鸣。
- [实战攻略](https://www.bilibili.com/video/BV1zW421R774/)与[配队网](https://xytgfm.wiki/character/维里奈)：核对切入、空中连段与回路面板。
- 装备：[奇幻变奏](https://static.nanoka.cc/ww/3.8/zh/weapon/21050024.json)、[隐世回光](https://static.nanoka.cc/ww/3.8/zh/sonata.json)、[无归的谬误](https://static.nanoka.cc/ww/3.8/zh/echo/6000060.json)。

倍率、治疗等级表、默认配装与工具输出见 `data.ts`、`index.ts`、`template.ts` 与 `model.test.ts`，本文不复述。

## 裁定

- 光合能量上限 4：普攻第五段命中、变奏、技能施放各加一层，二链技能加两层。
- 空中第三段三击只花一层；强化动作沿用普通对应动作的耐力消耗。
- 变奏、重击后按浮空处理，短按接空中第一段。空中无法释放技能、解放和声骸。
- 解放命中后挂 12 秒光合标记，后续命中触发协同攻击与登场角色治疗；三链治疗加成 12%。协同不递归。
- 六链独立计次：每个强化招式命中额外协同一次并治疗全队。
- 延奏「盛放」由轴显式指定，`swapOut` 恒为普通切出。
- 生命的恩惠需要 `lethalHit` 显式声明获救及剩余血量。

## 证据

- [03:14–03:36](https://www.bilibili.com/video/BV1zW421R774/?t=194) 与配队网：普通切入自带第三段，接四、五段。
- [04:24–05:42](https://www.bilibili.com/video/BV1zW421R774/?t=264) 与 [09:26](https://www.bilibili.com/video/BV1zW421R774/?t=566)：回路面板显示逐段消耗。
- [06:16](https://www.bilibili.com/video/BV1zW421R774/?t=376)：光合标记持续 12 秒。
- [07:21](https://www.bilibili.com/video/BV1zW421R774/?t=441)：生命的恩惠的获救与剩余血量来自显式声明。
- [08:04–08:26](https://www.bilibili.com/video/BV1zW421R774/?t=484)：普通切入接两次普攻取一层光合，技能再取一层，解放后两次强化空攻接普通第三段。该轮转已纳入测试。

## 未决与限制

- **治疗快照**：治疗按当次生效的攻击与治疗加成计算，持续治疗只给施放时每跳参考值；是否快照攻击待实测。
- **血线**：五链需要提供 `hp` 才判断低血线，未提供时不假设；单人数据无法判断队友血线。
- **奇幻变奏**：条件效果只回协奏，不建模，`weapon_conditional` 仍列为未计入项。
- **隐世回光五件**：按开发者决定，发出即时治疗即触发，满血也算，暂按治疗后生效。
- **无归的谬误**：长按未模拟持续耐力消耗；实装的首位声骸以保存的槽位为准。
- **落地**：空中第三段打完自动落地，提前落地用 `land`。
- **后台触发**：换人后增益归属、持续治疗跳数与目标由三人队回放核对，见 `test/combat/忌莫维.test.ts` 与队伍测试。

## 复核

`node --test src/combat/characters/1_0/维里奈/model.test.ts test/combat-panel.test.ts`

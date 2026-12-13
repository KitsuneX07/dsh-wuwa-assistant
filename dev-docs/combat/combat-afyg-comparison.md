# AFYG 战斗计算口径核对

参考本地 `slop/wuwa-afyg-tool` 所在的 [cda06c0](https://github.com/d4rkOfficial/wuwa-afyg-tool/tree/cda06c0b8b0ba3d6718ee61a1dc052c44759b12a)。该版本[选择 v3_7](https://github.com/d4rkOfficial/wuwa-afyg-tool/blob/cda06c0b8b0ba3d6718ee61a1dc052c44759b12a/src/coconut-config/versions.ts#L79-L95)。以下为两套源码的计算口径，游戏内部的叠加和取整仍需实测。

## 新方案与历史方案

[AFYG 新工程](https://github.com/d4rkOfficial/wuwa-afyg-tool/blob/cda06c0b8b0ba3d6718ee61a1dc052c44759b12a/src/lib/project/config.consts.ts#L21-L39)使用三人队伍、100 级 BOSS、防御 1592、全元素抗性 20%、免伤 0%。本项目 [Web 与 Agent 共用的方案组装](../../src/host/combat/assemble.ts#L202-L234)采用相同的等级和抗性，无额外免伤。当前敌人契约不区分 BOSS 类型。显式传入敌人时沿用指定值。[刷新练度](../../src/host/combat/service.ts#L857)保留快照敌人。[固定算例](combat-data-and-formulas.md#L548)仍使用 90 级、10% 抗性。

Web 固定 120 秒。[AFYG 分段 DPS](https://github.com/d4rkOfficial/wuwa-afyg-tool/blob/cda06c0b8b0ba3d6718ee61a1dc052c44759b12a/src/lib/timeline/ref-line-timing.ts#L115-L205)的结束线默认 120 秒，可按 30 秒递增。自动配置时，末段无伤害可直接结束，有中间参考线却都无法解析时回退到 25 秒。横向比较前须核对实际分母和纳入的命中。

## 第 6.5 阶段对照结果

内核 0.4.0 使用新乘区，旧快照保留原有的抗性边界和多项减防限制。默认首领偏谐系数 10027.001，物理抗性 20%。[物理处决](https://github.com/d4rkOfficial/wuwa-afyg-tool/blob/cda06c0b8b0ba3d6718ee61a1dc052c44759b12a/src/lib/project/calculation.store.svelte.ts#L566-L625)取 1600%，偏谐响应由技能给出属性和倍率。自定义敌人需声明对应抗性及偏谐系数。[效应表](https://github.com/d4rkOfficial/wuwa-afyg-tool/blob/cda06c0b8b0ba3d6718ee61a1dc052c44759b12a/src/lib/consts/effect-data.ts)覆盖光噪、风蚀、霜渐、聚爆和电磁。表外效应需手动填写已知倍率。电磁爆发与同次命中的电磁倍率相加。效应基值按参考公式对 3674 加系数修正后乘倍率并取整。普通命中的面板及暴击期望取整保持原口径。

在 [combat-kernel.test.ts](../../test/combat-kernel.test.ts) 中保留了本地 CoconutCore 的对照数值。以攻击 2000、90 级、首领防御 1592、不暴击为例，减防 20%、无视 30%、减抗 30%、抗穿 10%、基础抗性 20%，易伤 12%、免伤 20%、穿免调整 −5%，加深 15%、加伤 70%、谐度增幅 50 点、集谐两层、同奏三层、最终加成 10%、两项特殊终伤分别为 20% 和 50%。

| 单次命中 | 基值乘倍率 | 未取整伤害 | 结算伤害 |
|---|---:|---:|---:|
| 直伤 100% | 2000 | 6356.288599 | 6356 |
| 效应系数 54.39% | 1998 | 5602.881450 | 5603 |
| 偏谐系数 1600% | 160432.016 | 449890.673892 | 449891 |

穿免沿用参考源码的有符号输入，负数抵消免伤。特殊终伤第一组按百分比相加，第二组按每项的 `1 + 百分比` 相乘。普通效应不继承归属角色的面板双暴或谐度增幅，处决和响应读取归属角色的谐度增幅。系数类需要暴击时，开启暴击并显式声明对应暴击率和暴伤加成。

## 第 6.5 阶段之前的逐项对照

AFYG 的[公式链](https://github.com/d4rkOfficial/wuwa-afyg-tool/blob/cda06c0b8b0ba3d6718ee61a1dc052c44759b12a/src/coconut-config/formulas.ts#L51-L94)、[乘区实现](https://github.com/d4rkOfficial/wuwa-afyg-tool/blob/cda06c0b8b0ba3d6718ee61a1dc052c44759b12a/src/coconut-config/multipliers.ts#L10-L138)和[叠加定义](https://github.com/d4rkOfficial/wuwa-afyg-tool/blob/cda06c0b8b0ba3d6718ee61a1dc052c44759b12a/src/coconut-config/data.ts#L150-L209)对应本项目的[效果汇总](../../src/host/combat/settle.ts#L281-L346)与[命中结算](../../src/host/combat/settle.ts#L641-L833)。表中百分比按小数代入。

| 项目 | AFYG | 本项目与影响 |
|---|---|---|
| 面板 | [普通排轴取 90 级基础值](https://github.com/d4rkOfficial/wuwa-afyg-tool/blob/cda06c0b8b0ba3d6718ee61a1dc052c44759b12a/src/lib/calc/compute.ts#L606-L610)，[基础值加四舍五入后的额外属性](https://github.com/d4rkOfficial/wuwa-afyg-tool/blob/cda06c0b8b0ba3d6718ee61a1dc052c44759b12a/src/coconut-config/data.ts#L301-L307) | 使用实际等级和已保存面板。[重建](../../src/host/combat/build.ts#L402-L421)将白值和加成合计后向下取整。对比时先核对最终攻击、生命、防御 |
| 基值与倍率 | [直伤取面板属性 ×（条目总倍率 + 额外倍率 × 段数）](https://github.com/d4rkOfficial/wuwa-afyg-tool/blob/cda06c0b8b0ba3d6718ee61a1dc052c44759b12a/src/coconut-core/compute.ts#L163-L175) | 单次取属性 ×（单次倍率 + 附加倍率）×（1 + 倍率提升），最后乘命中次数。比较前应拆清条目总倍率和单次倍率 |
| 加伤、加深 | 各自在区内相加，两个乘区相乘 | 元素、伤害类型和匹配的额外加伤相加，加深独立相乘。相同输入时一致 |
| 易伤与免伤 | `max(0, 1 + dmgTakenInc - dmgRedPen - enemyDmgReduction)` | `max(0, 1 + 易伤)`。无免伤和穿免时一致。AFYG 源码对 `dmgRedPen` 使用减号，移植前须确认输入符号 |
| 抗性 | 有效抗性 `r = 基础抗性 - 减抗 - 抗穿`。负值用 `1-r/2`，0 至 80% 以下用 `1-r`，80% 起用 `1/(5×(r+0.2))` | 仅有减抗。0 至 80% 含端点一致，区间外跳过并报告，缺失抗性也报告。AFYG 缺失元素抗性按 0 处理 |
| 防御 | `C = 800 + 8×角色等级`，`D = 792 + 8×敌人等级`。减防与无视防御各自求和，`D' = max(0, D×(1-减防)×(1-无视防御))`，`C/(C+D')` 最低 0.01 | 等级公式等价。支持一项 0 至 100% 减防，多项命中同一条目时报告冲突。无独立无视防御。例如减防 20%、无视 30% 后剩余防御为 56%，直接合并会误算成 50% |
| 集谐、谐度、同奏 | 集谐为 `1 + 0.0012×谐度破坏增幅点数×层数`，同奏每层增加 3%。直伤链排除谐度区，处决链包含谐度区 | 暂无对应独立乘区，相关效果不能直接并入加伤 |
| 最终与特殊乘区 | `1 + 最终增伤`，另乘 `(1 + 特殊增伤) × 自定义系数` | 无对应独立乘区。默认中性值下无差异 |
| 暴击 | 暴击率限于 0 至 100%，乘 `1 + 暴击率×(暴伤倍率-1)` | 相同暴击定义，期望取整顺序不同，见下例 |
| 其他公式 | 处决使用目标系数，效应使用取整系数基值，两者去掉加伤区。固定伤害使用空乘区链 | `direct` 和 `triggered` 共用普通结算链。独立触发只描述触发关系，不能据此套用 AFYG 处决或效应公式 |

## 复算时怎样定位差异

90 级角色面对 100 级、20% 抗性敌人，攻击 2000，倍率 100%，暴击率 25%，暴伤 200%，其他乘区取中性值。单次未取整伤害为 `2000 × 1520 / 3112 × 0.8 ≈ 781.49`。

- [AFYG 内核](https://github.com/d4rkOfficial/wuwa-afyg-tool/blob/cda06c0b8b0ba3d6718ee61a1dc052c44759b12a/src/coconut-core/compute.ts#L208-L219)先乘期望系数 1.25，再四舍五入得 977。[展示层](https://github.com/d4rkOfficial/wuwa-afyg-tool/blob/cda06c0b8b0ba3d6718ee61a1dc052c44759b12a/src/lib/calc/compute-facade.ts#L138-L146)同时保留未取整值。
- [本项目](../../src/host/combat/settle.ts#L797-L833)先分别取整得到非暴击 781、暴击 1563，再加权得 `781 × 75% + 1563 × 25% = 976.5`。

核对顺序建议从敌人和窗口开始，再比较面板、倍率、命中次数和各乘区，最后比较取整。新增穿透和极端抗性支持时应覆盖多来源叠加、负抗、80% 边界和高抗。调整取整前应明确历史方案的内核版本兼容策略。

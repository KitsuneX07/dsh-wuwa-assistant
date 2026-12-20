# 散华（1102）

## 资料

- [Nanoka 3.8](https://static.nanoka.cc/ww/3.8/zh/character/1102.json)：技能节点 1、2、3、6、7 的倍率与逐击基础共鸣。
- [实战攻略](https://www.bilibili.com/video/BV1HM4m1y7ax/)与[配队网](https://xytgfm.wiki/character/散华)：核对操作。
- [日文 Wiki 切换攻击](https://wikiwiki.jp/w-w/散華#charachange_attack)及[椿散守进阶循环轴 02:58–03:01](https://www.bilibili.com/video/BV1YGUfYSEuo/?t=178)：地面普通切入为普攻第二段，空中切入为下落攻击。后者在椿红椿 E 后取消切人时出现。

倍率、回能、默认配装与工具输出见 `data.ts`、`index.ts`、`template.ts` 与 `model.test.ts`，本文不复述。

## 裁定

- 重击·爆裂清空透视，两击按重击结算；零透视也可以指定成功。
- 爆裂冲刺中施放战技：先结算爆裂两击，再结算战技并引爆冰川和冰棱，战技新给的透视保留一层。
- 冰绽按生成顺序各引爆一次，用回路等级和共鸣技能加成。
- 五链下未手动引爆的造物到期时也产生一次冰绽，四链及以下不爆炸。
- 三链需要顶层 `targetHpRatio` 严格小于 0.7；回放不自动扣除敌方生命。
- 地面普通切入结算普攻第二段，空中普通切入结算下落攻击。队伍轴用 `swap(1102, 'normal', '空中切入')` 声明实际空中入场。

## 证据

- [02:54–03:17](https://www.bilibili.com/video/BV1HM4m1y7ax/?t=174)：区外松手为普通重击，冰痕区内松手为爆裂；透视扩大判定区，零层也能成功。[05:21–05:24](https://www.bilibili.com/video/BV1HM4m1y7ax/?t=321)：战技期间已按住普攻，松手后穿过冰棱。
- [06:43–06:48](https://www.bilibili.com/video/BV1HM4m1y7ax/?t=403)：先战技、解放，再爆裂。[07:26–07:31](https://www.bilibili.com/video/BV1HM4m1y7ax/?t=446)：先解放，爆裂冲刺中再施放战技。两种操作都能破两道冰。
- [08:48–09:54](https://www.bilibili.com/video/BV1HM4m1y7ax/?t=528) 与 [07:50–07:59](https://www.bilibili.com/video/BV1HM4m1y7ax/?t=470)：只讨论协奏读数，不再据此推导资源。
- [17:00–17:58](https://www.bilibili.com/video/BV1HM4m1y7ax/?t=1020)：展示五链和六链说明，演示账号尚未激活这两链。[13:16](https://www.bilibili.com/video/BV1HM4m1y7ax/?t=796)：凶鹭回复数值来自面板，视频未实测首击回能。

## 未决与限制

- **冰绽结算顺序**：同一批内的结算顺序为模拟假设；先爆炸的造物可强化后续命中。
- **冲刺中插入战技**：逐击先后为模拟约定。放弃插入时用 `stateExpired` 结束「爆裂冲刺」；直接指定普通的「重击·爆裂」表示冲刺已完成，之后再放战技会留下冰棱。
- **五链与六链**：视频只展示说明，暂按自然爆炸沿用主动冰绽的回能和六链触发条件处理。
- **到期声明**：冰造物、增益分别按名称声明到期；透视每层独立过期，用 `stateExpired` 逐层移除。

## 复核

`node --test src/combat/characters/1_0/散华/model.test.ts test/combat-panel.test.ts`

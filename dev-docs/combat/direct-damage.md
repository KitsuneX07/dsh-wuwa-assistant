# 直伤结算与面板口径

结算内核、面板重建与工具参数见 `src/combat/engine/`、`src/combat/builds/panel.ts`、`src/host/tools/combat.ts` 与 `locale/tools/`。本文只记录公式、裁定、证据和未决项。

## 同奏交接与响应

依据[今汐](https://static.nanoka.cc/ww/3.8/zh/character/1304.json)、[心](https://static.nanoka.cc/ww/3.8/zh/character/1311.json)与[锁暝](https://static.nanoka.cc/ww/3.8/zh/character/1312.json)技能文本。持有名为 `同奏` 的状态时，轴沿用今汐的显式 `team.swap(id, 'intro')`。普通切出返回替代动作，失败不消费同奏。延奏优先消耗同奏，跳过消耗协奏能量的装备触发。仅获得同奏的瞬间发出 `gained`，同名刷新和初始条件不算获得。持有者无需具备响应能力。

`CharacterModel.unison` 按战前模态、固有和共鸣链确定响应资格。交接预检和实际入场共用 `State.respondingToUnison`，选定强化变奏，变奏完成后发出 `responded`。暂按本次变奏伤害先读取已有层数，再结算新响应。每名响应者提供一层，心固有和六链的 `extraSources` 各额外提供一层并提高上限一层。仅可响应者获得增益。每个受益者独立记录来源，基础上限 2，重复来源刷新 30 秒。按受益角色和 `unisonSources` 中的名称显式到期，普通层名为 `同奏增益·角色ID`。普通直伤、追加、延奏与声骸暂按每层 3% 相加后进入独立乘区，锁暝六链每层提高 50%。特殊异常和偏谐伤害是否适用尚未确认。见[交接回归](../../src/combat/engine/unison.test.ts)。

[锁暝](https://static.nanoka.cc/ww/3.8/zh/character/1312.json)的沉契凝锁、伞机鸣动和二链按[鱼头技能分析](https://xytgfm.wiki/character/锁暝)读取接棒者的同奏增益。交接用 `Transfer` 或 `onHandover` 的 `scope: 'recipient'` 增益声明 `recipientUnison: { perStack, maxStacks }`。暂按每击读取接棒者当前层数，每项各自封顶。交接事件记录基础值与规则，`received` 显示当前值，零值保留窗口但不计入命中。变奏后获得的层数从下一击生效，层数到期或清空时回落，切出按 `untilSwap` 移除。逐击读取的时点仍待实测。

[莉莉的斑白眠梦](https://static.nanoka.cc/ww/3.8/zh/character/1512.json)用 `scope: 'active'` 跟随前台角色 30 秒。攻击加成用 `recipientUnison` 读取当前前台本人的层数，单人时也按自身层数计算。每层至多 7%，最多 4 层，无法响应者和零层角色不获得攻击加成。声骸暴击和暴伤独立使用 `echoCritRate` 与 `echoCritDamage`，仅声骸伤害受益，无同奏层数要求。莉莉的共鸣效率暂按授予增益时的值计算，层数变化和换人不重置时限。见[前台与交接测试](../../src/combat/engine/unison.test.ts)。

## 实时生命上限与属性转化

[景燃的回路、变奏和三链](https://static.nanoka.cc/ww/3.8/zh/character/1212.json)使用实时生命上限。`State.maxHp` 取面板 `healingStats.maxHp` 加 `baseHp` 乘当前装备、自身及队伍的生命百分比增益。已经计入静态面板的词条只计算一次。无面板时回退到显式 `hp.max`，两者均无时为 `undefined`。与当前血量比例使用的显式生命预算分开，压血不会改变属性转化的基数。读取时跳过角色自身的 `modifiers` 回调，允许回调按生命上限计算额外攻击与增伤。逐击重新读取，后续命中可享受前一击触发的增益。

五链以 `deathProtection.sequence` 限定资格。轴显式提供 `lethalHit` 和剩余血量后，按生命上限授盾并触发获盾联动，冷却独立于盾的时限。固定零防御影响鸣钟之龟等防御倍率声骸，`fixedDefense` 优先于防御面板和防御百分比。仍记录命中与回能。纯生存治疗量按[理想战斗范围](combat-simulator-plan.md)省略。见[属性与护盾测试](../../src/combat/engine/equipment.test.ts)。

## 获盾与观察者收益

按[景燃的贴壁听尘、扫痕观迹和挑灯问冢](https://static.nanoka.cc/ww/3.8/zh/character/1212.json)，每次实际获盾分别通知受盾者及其他队员。全队护盾逐人结算。先处理受盾者的装备及 `onPartyShield` 所授增益，随后 `onShieldReceived` 在各观察者身上结算资源、状态、增益和间隔。以 `shield.recipient` 区分本人和队友，`shield.origin` 表示施盾者。后台观察者的资源事件记在其本人名下，事件的 `origin` 记录触发收益的受盾者。

景燃本人获盾和其他队员获盾各用一个 0.5 秒间隔，多名队友共享后者。敛神额外 15 点独立触发并移除。暂按首次队友获盾同次可得 2 + 15 点。固定比例护盾用 `attribute: 'maxHp'` 读取施盾者实时生命上限，乘 `ratio` 后加 `flat`。无面板及生命值时仍记录获盾、比例和固定值，盾量留空。见[护盾回归测试](../../src/combat/engine/equipment.test.ts)。

## 目标层数与集谐附加量

按[清宵技能及共鸣链](https://static.nanoka.cc/ww/3.8/zh/character/1413.json)，心识锁定属于当前目标，默认上限 15，二链 25。`Support.targetCounters` 增加共享层数，`State.targetCounters.get(name)` 在角色回调中读取，观察结果按名称给出当前值。`oncePerTarget` 按角色和触发名去重，只有正数授予才使用资格。未注明时限的计数保留至击败。带时限的计数由轴显式到期，`independent` 逐层到期，其余整组到期。巨阙灭迹的每次消耗暂按独立 2 秒处理。

集谐处决先转化偏移，再结算处决者和队友的额外层数及转移，最后通知 `onPartyTuneBreak`。`strainApplications` 逐次记录来源、类型、请求层数与生效前后层数。清宵按附加层数计算心识锁定，累加 `strainApplications` 各项的 `amount`。[零链演示](https://www.bilibili.com/video/BV1PpbZ6yE6T/?t=615)中怒涛级目标初始锁定 1 层，两层集谐各提供 1 层基础锁定和 1 层固有额外锁定，共 5 层。[三链演示 20:41](https://www.bilibili.com/video/BV1PpbZ6yE6T/?t=1241)中普通转化 1 层，凝识额外 2 层，共计 1 + 3 + 3 = 7 层。满层刷新及陆·赫斯回填的溢出部分暂按授予量逐层计入锁定，实际干涉层数仍受上限约束。两段演示未验证溢出情形。六链集谐响应按基础系数乘 1.2 处理。强化重击额外偏谐无已核实数值，由轴通过 `tuneProgress` 给出含该次额外积累的实测总增量。

目标事件的 `originActive` 按事件发生时的归属角色判定。直接命中和追加攻击的 `source` 记录动作或追加攻击名称，自然异常跳伤无动作名称。施加后切到其他角色，跳伤仍归原伤害拥有者，此时按后台处理。[心的敕令](https://static.nanoka.cc/ww/3.8/zh/character/1311.json)暂按在场角色的直接命中、协同攻击和异常伤害均可刷新，排除飞阙自身。自然电磁和其他协同单独触发仍待实测。见[目标事件测试](../../src/combat/engine/target-events.test.ts)。

直接击败默认归前台。组队时可用 `team.act({type:'defeat',origin:角色ID})` 指定后台直接伤害来源。非直接击败指定 `cause`，包括光噪、风蚀、电磁、聚爆、霜渐与其他原因。即使特殊规则把异常击败奖励归给前台，仍保留其原因。凝识和[续写白昼](https://static.nanoka.cc/ww/3.8/zh/character/1510.json)只在直接击败时继承。观察者先读取旧目标，随后清除计数和一次性资格。见[目标事件](../../src/combat/engine/target-events.test.ts)及[集谐测试](../../src/combat/engine/tuning.test.ts)。

## 队员入场、异常归属与二次交接

按[穗穗的共鸣技能、共鸣解放、延奏及共鸣链](https://static.nanoka.cc/ww/3.8/zh/character/1110.json)，`Support.entryHealing` 给每位成员一次独立入场治疗。当前前台立即消耗，其他人普通切入或变奏登场时消耗，由原治疗者按指定受益者结算。治疗者的 `entryHealing` 观察项逐人记录待用次数和周期余量。同名再次发放刷新待用资格，春生在消耗润物时补至上限。回放用 `team.tick(治疗者ID, '春生')` 推进一个周期，逐人检查缺血，后台同样适用。满血或没有生命值输入时保留次数。刷新、施放时前台立即消耗和多人共享周期步长是模拟假设。

`onPartyStatus(event, state)` 将附加、异常伤害、实际消耗分别归给施加者、伤害来源和消费角色。风蚀被队友引爆时，伤害仍属于原施加者，扣层属于引爆角色。视为光噪或风蚀的直伤也通知对应伤害。霜冻归入霜渐，电磁扩容同时涵盖电磁爆发。按异常种类分别命名扩容来源，同名刷新，独立到期。触发附加沿用原上限处理截断和当次满层结算，之后适用新上限。主动清空、转化、聚爆引爆、霜渐满层清空、霜冻扣层和电磁爆发随电磁跳伤消耗按实际减少量触发，普通周期衰减、状态到期、击败清空和扩容结束裁减不触发。消耗分类与满层先后顺序暂待实测。受益者的 `whilePartyState` 增益在场地消失时暂时失效，原有到期时间保持不变。

`Support.outroRelay` 在首次翾舞时记录当时前台。普通切换保留资格，来源状态结束清除未使用资格。该成员在资格有效期内第一次延奏时，下一位角色在变奏前得到烟岚。烟岚独立计时，持有者切出或显式到期一并结束其依附的攻击加成。重明照影和烟岚暂按超过 200% 共鸣效率的部分连续换算，260% 分别达到 12% 伤害和 50% 攻击上限。见[队伍机制测试](../../src/combat/engine/party-status.test.ts)。

## 跨属性命中与延奏交接

按[漂泊者·导电技能表](https://static.nanoka.cc/ww/3.8/zh/character/1309.json)节点 1、7、8，招式可以打出角色自身属性以外的伤害。普通直伤按零起始的 `hitElements[index]`、动作 `element`、角色属性依次取值。追击独立取 `FollowUp.element` 或角色属性，雷陨不会继承千声翻涌的属性。实际命中属性决定对应加成、加深、无视防御、减抗、目标抗性和今汐等队友的分属性触发。队伍构成仍使用角色自身属性。默认目标对四种相关属性各有 10% 抗性，显式填写抗性时仍要求主属性，缺少其他属性时仅对应命中报 `missing_resistance`，保留已结算小计。

`Transfer.onStatusApplied` 使交接先进入待用阶段。接棒者第一次实际附加任一异常后，移除待用效果并按独立名称和时长授予加深。同一动作后续命中可享受，已经结算的命中不追溯。电髓待用 20 秒，激活后全伤害加深 25% 持续 14 秒。两阶段都能在 `received` 观察，通过 `team.expire` 分别推进到期，接棒者切出时清除。其他队员附加异常或已有异常跳伤不会消耗电髓。见[交接测试](../../src/combat/engine/handover.test.ts)与[队伍反应测试](../../src/combat/engine/party-reactions.test.ts)。

## 乘区与精度

`basicBonusIncrease` 表示普攻伤害加成数值的相对提升。普攻直伤和归类为普攻的追击先汇总面板 `typeBonus.basic` 与命中时所有来源的 `basicBonus`，再乘以 1 加该提升的总和。丽贝卡六链按 40% 计算，原有 30% 普攻加成会变成 42%。属性加成、通用增伤、加深和其他伤害类型均保持原值。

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

- 开发者确定沿用上述高抗公式。逐击计算、暴击加权、派生伤害和汇总全程保留小数，展示时再取整；内核不抽取随机暴击。
- 五链「万物寂听」按开发者决定取本次强化普攻第五段五击结算之和的 50%，保留重复命中，不重复计算增益或暴击。期望单列在 `additional`，只计入总和一次。
- [昭日译注](https://static.nanoka.cc/ww/3.8/zh/weapon/21040066.json)按声骸技能伤害命中触发，精一在随后 6 秒提供 10% 气动伤害无视防御。结算按实际伤害属性筛选 `aeroDefenseIgnore` 等修正，与通用 `defenseIgnore` 相加，合计上限 100%。声骸和装备延奏采用自身属性。震谐响应按响应者属性，谐度破坏本身无元素属性。按下文的异常伤害资料，属性限定无视防御不作用于异常伤害。
- 手算锚点由 `src/combat/engine/damage.test.ts` 与暗主 `damage.test.ts` 断言。

按 [Nanoka 3.8 卡提希娅节点 8](https://static.nanoka.cc/ww/3.8/zh/character/1409.json)，延奏的 17.5% 气动伤害加深采用 `activeAllies`。在 20 秒窗口内，每击按当前前台、伤害来源及目标异常效应判断。切换队友后加深随前台转移，来源本人和后台攻击均不享受。六种异常中任一种均可满足条件，烈阳余烬单独存在时不满足。见 [exit.test.ts](../../src/combat/engine/exit.test.ts)。

## 耐力与选招

默认不追踪耐力，理想战斗轴按耐力充足处理。显式传入耐力时，角色可读取 `State.stamina` 的当前余额。按[莫宁的广域观测模式](https://static.nanoka.cc/ww/3.8/zh/character/1209.json)，仅余额为 0 时首次短按跳跃直接退出，未耗尽时先缓降。模式持续期间 `staminaRecoveryBlockedBy` 阻止自身和队友提供的回耐。无目标移动的耗耐不模拟。

`stamina` 是起始预算。按[陆·赫斯的判决大地裂响](https://static.nanoka.cc/ww/3.8/zh/character/1510.json)，`Support.fillStamina` 在落地时回满。仅提供起始预算时，回满恢复到至少该预算，普通回复仍按原规则相加。若从部分耐力起步，可另传 `staminaMax` 指定回复上限。只提供上限时从满值起步。二者都省略时不产生耐力事件。

陆·赫斯施放光雨裁下后，悬空每秒消耗 5 点耐力。仅在前台有显式耐力余额且满足角色条件时，`PeriodicResource.staminaCost` 才提供具名 `periodicTick`。每次最多扣到零，扣后由角色的 `afterTick` 读取余额并结束悬空。落地与碎刃命中由回放分别指定，不随耗耐自动结算。

[漂泊者·导电](https://static.nanoka.cc/ww/3.8/zh/character/1309.json)的操作说明 130906 明确规定格挡架势耗尽耐力后施放逆转一击。有显式预算时，`PeriodicResource.onExhaustion` 可指定收招动作 ID。周期扣费使耐力从正值降至零且 `afterTick` 结算后仍为零时，按通常选招校验施放该动作，保留命中、回能、队伍反应和后续连段，回放只记原来的 `periodicTick`。直接施放入架或瞬身耗尽耐力时，由角色用 `actionAfterFinish` 按格挡状态和余额选择收招。不提供预算时仍由轴显式松手。见[单人与队伍测试](../../src/combat/engine/party-reactions.test.ts)。

充能资源的 `recharges.seconds` 支持按共鸣链数在开战时确定，首次消耗和后续每轮恢复共用该间隔。

## 受击触发队伍保护

`damageTaken.protection` 只声明已观察到的保护触发。`damageCap` 表示触发单次限伤，`lethal` 表示触发致死保护。角色模型通过 `onProtectionTrigger` 校验来源状态并决定何时移除保护。前台或后台的提供者均可响应，所有人都不满足条件时在修改生命前拒绝。普通受击不会从剩余生命推断原伤害。以[莫宁的有界](https://static.nanoka.cc/ww/3.8/zh/character/1209.json)为例，移除引起的治疗由莫宁发出，受益者为当时的前台角色，能触发治疗装备。省略实际减伤与免死计算。

## 受击后主动脱离

[莫宁的广域观测模式](https://static.nanoka.cc/ww/3.8/zh/character/1209.json)在受击或击飞后允许短按闪避脱离。角色用 `onHitReaction` 登记受击状态，选中脱离动作时校验次数，成功收招后由 `Action.dodgeSuccess` 触发一次闪避成功，空中也能接闪避反击。角色可用 `canAssumeDodgeSuccess` 拒绝受击期间直接声明闪避成功。自动脱离仍按原规则优先处理，成功后不再登记受击状态。

## 编队属性与队友触发

按 [Nanoka 露帕节点 3、4、5、7](https://static.nanoka.cc/ww/3.8/zh/character/1207.json)，追猎的热熔加成需要满足目标级别。用 `targetRank` 指定轻波、巨浪、怒涛、海啸，依次为 `common`、`elite`、`overlord`、`calamity`，省略时默认怒涛级。队伍共用同一目标级别，冲突时拒绝。角色从实际编队的 `partyElements` 读取属性，单人模拟只计本人。荣光的无视热熔抗性按负的 `fusionResistance` 加入热熔抗性计算，沿用负抗折半公式。

队友实际施放触发 `onAllyCast`，按实际施放类型判断，排除准备动作和同一次施放的续段。协助攻击在队友施放效果之后、首击之前结算，伤害与资源记在协助者名下。显式 `sprint` 代表已满足冲刺时长。前台受击时，`onHitEscape` 在提供效果的角色处消耗一次机会，空中和地面均消耗。地面额外触发成功闪避，可以派生闪避反击。受击不撤销，保留原本的受击和装备触发。见 [party-reactions.test.ts](../../src/combat/engine/party-reactions.test.ts)。

## 光噪效应

按[异常效应说明](https://wuwa.huijiwiki.com/wiki/特殊战斗机制档案解明/异常效应)，光噪伤害取决于施加者等级、层数、敌人防御及衍射抗性。结算排除普通攻击力、暴击、属性增伤和角色伤害加深。按[实测公式](https://forum.gamer.com.tw/Co.php?bsn=74934&sn=83311)估算 90 级基础伤害为 `208 + 896 × 本次减层前层数`。套用上文防御和抗性公式，90 级对 90 级、衍射抗性 10% 时，6、5、4 层取整为 2519、2115、1711，与[光主视频](https://www.bilibili.com/video/BV1EzKnebEKg/)的读数吻合。

按[等级系数表](https://wutheringwaves.wiki.gg/wiki/Spectro_Frazzle_Effect)，10、50、80 级暂按 16、229、2005 相对于 90 级 3674 的比例缩放。其余等级缺乏实测值，结算返回 `missing_frazzle_level`。每次估算标记为 `estimated`，在 `additional` 中单列并计入总伤一次。

[日文 Wiki 光噪条目](https://wikiwiki.jp/w-w/騒光効果)明确写明多个施加者取最高等级，英文 Wiki 推测取最后施加者。当前采用前者，光噪清空时清除最高等级。战斗轴按最后一次施加该效果的角色记账，归属仍待多人实测。手工组队时应为每个施加者提供 `level`，都未提供时回退到结算面板等级。

光噪上限 10 层。每次显式 `periodicTick` 指定 `光噪效应` 后先结算再减一层。微光保护期间跳过减层，按[光主技能资料](https://wikiwiki.jp/w-w/漂泊者)持续 9 秒，由战斗轴用 `stateExpired` 声明到期。单纯声明目标存在光噪只供条件判断，不产生可结算层数。回归见 [target.test.ts](../../src/combat/engine/target.test.ts)。

光噪专属加深按不同来源相加，同源重施刷新。按 Nanoka 3.8 [菲比](https://static.nanoka.cc/ww/3.8/zh/character/1506.json)节点 8 和[和光回唱](https://static.nanoka.cc/ww/3.8/zh/weapon/21050046.json)，零链默祷与精一和光回唱共存时，光噪乘以 `1 + 100% + 30%`，衍射减抗另算。结算时若仍有剩余层数，事件记录下一次间隔，默认 3 秒，默祷生效时为 4.5 秒。战斗轴仍需显式声明每次结算。默祷到期或进入赦罪后，武器的加深按自身持续时间保留。

### 烈阳余烬与直接光噪伤害

按 [Nanoka 3.8 赞妮节点 7](https://static.nanoka.cc/ww/3.8/zh/character/1507.json) 和[日文机制考察的烈日の残光条目](https://wikiwiki.jp/w-w/ザンニー)，赞妮在队时，新增光噪立即按赞妮等级将现有 N 层到 1 层的伤害合计为一次 `frazzleDamage`，标记 `immediate`。上式的基础值替换为 `208 × N + 896 × N × (N + 1) / 2`，等级系数、减抗和目标侧光噪加深沿用光噪跳伤估算。该伤害按转化者记账，`origin` 保留光噪施加者。微光不阻止转化。初始条件不触发附加事件。

每转化一层获得 5 点焰光，余烬最多 60 层。暂按转化前的实际光噪层数计算焰光，即使余烬已满。直接附加余烬没有这笔回复。每次用 `stateExpired` 指定烈阳余烬声明一层到期，间隔按 6 秒处理。延奏按清空前层数计算，再一次清空余烬。余烬仅对「此间永驻之光」启用附加和十层判定，不满足一般光噪、异常目标或风蚀转化条件。

带 `countsAsFrazzle` 的直接攻击保留原攻击类别和暴击，目标侧光噪加深与自身直伤限定的光噪加深计入同一加深乘区。转化伤害不享受斩棘和焰光裁定的直伤加深。见 [ember.test.ts](../../src/combat/engine/ember.test.ts)。

从队友已积累余烬的时点开始回放时，可用 `emberStacks` 指定 0 至 60 的整数。队伍中仅一人填写，层数归属该角色，所有队员共享。初始层数只参与目标判定和消耗，不会补发转化伤害、焰光或套装附加触发。开局已有的焰光需在 `resources` 中单独给出。

### 命中消耗与倍率

按 [Nanoka 赞妮节点 7 和共鸣链](https://static.nanoka.cc/ww/3.8/zh/character/1507.json) 与[重斩分段考察](https://wikiwiki.jp/w-w/ザンニー)，`hitCosts` 用从零开始的击序指定扣费，重复伤害 ID 也可分别处理。命中时检查所需形态，按余额实际扣费，逐级倍率先加上实付点数乘以 `rateBonusPerPoint`，再应用 `rateScale`。余额不足时保留后续命中。角色从 `onHit` 读取实付量，用于累计消耗或触发回复。自动续段也在实际命中时检查形态与余额。见 [battle.test.ts](../../src/combat/engine/battle.test.ts)。

### 逐击资源与施放类别

[达妮娅的虚质粒子](https://static.nanoka.cc/ww/3.8/zh/character/1211.json)用 `adjustHit(action, state, index)` 在当击扣费前选取伤害编号和伤害类型。当前招式的施放类别、原输入和命中序号不变，逐击倍率、回能、装备与后续命中回调使用实际编号和类别。`gainScale` 只乘指定资源的逐击获取量。逐击估测目录记录基础量，使用记录包含实际倍率。公开回放中同一步出现多类主命中时，读取 `hits` 确认各击类型。

周期伤害的 `interval` 可以按角色状态确定。周期命中结算完成后调用 `afterTick(state, index)`，包括后台命中和到期时补算的剩余命中。序号从零开始，重新进入同名状态的招式会覆盖原周期并从头计数。回放轴仍需显式推进间隔与到期，周期长度本身不推进其他技能冷却。队友施放等事件可以通过 `Support.states` 的 `resetTicks: true` 重开同名周期并更新已声明的快照。旧周期未发生的命中直接取消，普通刷新保留进度。

`PeriodicResource.resonance` 用于由状态控制、没有固定次数的周期回能。按[莫宁六链](https://static.nanoka.cc/ww/3.8/zh/character/1209.json)，非战斗状态超过 4 秒后，每次具名 `periodicTick` 代表 0.2 秒，回复 175 × 10% = 17.5 点共鸣能量。按 `fixed` 记录，不乘共鸣效率，不共享，不推进治疗或声骸。战斗轴显式声明等待结束和周期，模拟器不自动计时。

`hitGains` 按从零开始的击序声明回复量，指定位置优先于 `gainPerHit`。先记录当击伤害，再回复资源，然后执行 `onHit`。跨越阈值新获得的加成从下一击生效。资源事件和估测目录用 `hitIndex` 区分同一动作中的各次回复，`uses` 记录实际使用步骤。卡提希娅的决意总量可参考[日文机制考察](https://wikiwiki.jp/w-w/カルテジア)，精确逐击分配仍待实测。

`hitGainsWhile` 按实际命中时的状态覆盖指定击序，未覆盖的击序沿用原回复。估测目录和使用记录按状态及击序分别归档。按 [Nanoka 露帕节点 3](https://static.nanoka.cc/ww/3.8/zh/character/1207.json) 的获取效率提升 500%，赛点沸腾期间的常态攻击暂按基础回复的 6 倍估算，实际入账仍受狼焰上限约束。

按[卡提希娅与芙露德莉斯普攻和共鸣技能的取消说明](https://wikiwiki.jp/w-w/カルテジア)，部分攻击取消后仍会继续命中。由角色保存待命中状态，战斗轴用具名 `periodicTick` 指定命中时点。`DelayedAttack.tick` 返回 `{ action, fromHit, effect }` 时，按命中时的状态调用与普通施放相同的 `adjustAction`，从指定击序结算到末击。二链替换伤害 ID 后按新 ID 读取倍率和回能，逐击估测仍按原招式与击序记录。尾击不再施放或执行收招，结算完毕后应用 `effect`。取消时点及化小后的决意回复仍需实测。

角色用 `input` 声明玩家按键，用 `castInput` 覆盖实际施放类别，`damageType` 决定命中伤害类型。例如 [Nanoka 卡提希娅节点 3](https://static.nanoka.cc/ww/3.8/zh/character/1409.json) 中从芙露德莉斯切回卡提希娅的地面动作由共鸣解放键触发，实际施放普攻第二段，暂按普攻触发对应装备。见 [battle.test.ts](../../src/combat/engine/battle.test.ts)。

## 风蚀效应

按[风蚀实测表](https://wikiwiki.jp/w-w/風蝕効果)和[异常伤害公式](https://wikiwiki.jp/w-w/ダメージ計算式)估算，90 级基础伤害取 `1104 × 1.5 × 层数倍率`。一层倍率为 1，二至九层为 `2.5 × (层数 - 1)`。只计入风蚀专属加深、防御修正和气动抗性。等级系数取近似值，结算结果在 `additional` 中标记为 `estimated`，其他等级返回 `missing_erosion_level`。每次按最后施加者的等级和归属结算，多个不同等级施加者的优先级待核实。

风蚀基础上限 3 层，重新附加刷新 15 秒持续时间。每 3 秒由战斗轴显式声明一次 `periodicTick`，指定 `风蚀效应`，自然跳伤不扣层。用 `stateExpired` 清空到期风蚀。按[风主延奏资料](https://wikiwiki.jp/w-w/漂泊者・気動)，扩容到期立即削减超出上限的层数。队伍命中资格和目标扩容分别到期。暂按命中先刷新扩容、再施加当击异常，协同与声骸攻击可刷新，探索工具和异常跳伤不刷新。

`targetStacks` 按[异常基础上限](https://wikiwiki.jp/w-w/属性)设置初始层数，归属填写该字段的队员，同种异常只能有一个起始来源。光噪、风蚀和电磁可分别跳伤。虚湮每层降低 2% 防御。聚爆和霜渐支持初始层数、附加、条件判断与转化。聚爆、霜渐与霜冻按下文结算。风主转化时移除五种指定异常，将实际层数相加后按风蚀上限截断，风蚀归属转化者。单独声明的布尔条件不提供可转化层数。只有实际附加异常才通知队伍，包括随后转为余烬的光噪。回归见 [erosion.test.ts](../../src/combat/engine/erosion.test.ts)。

按 [Nanoka 卡提希娅技能与共鸣链](https://static.nanoka.cc/ww/3.8/zh/character/1409.json) 与[日文机制考察](https://wikiwiki.jp/w-w/カルテジア)，即时风蚀按引爆时的层数结算一次，沿用最近施加者的等级和归属，`origin` 记录引爆者。扣层在伤害结算后执行，零层无法引爆。直接攻击的 `countsAsErosion` 标记只让该击额外计入风蚀加深，保留原有伤害类型和暴击。

二链扩容暂按无自然时限处理，与风主扩容共存时上限为九层。二链先附加三层再引爆，不扣层。三链涉及扣层的攻击暂按先引爆扣一层，再附加两层。按[日文六链机制考察](https://wikiwiki.jp/w-w/カルテジア)，芙露德莉斯第五段普攻对满层目标会引爆两次并维持满层。据此推定，六链窗口内单次附加风蚀超出上限时额外结算一次，不扣层。恰好达到上限和按差额补满均不触发。多层附加的实际处理顺序仍待实测。

[Nanoka 六链描述](https://static.nanoka.cc/ww/3.8/zh/character/1409.json)给出芙露德莉斯伤害提升 40%，乘区依据[日文六链机制考察](https://wikiwiki.jp/w-w/カルテジア)暂取独立系数 1.4，缺少对照实测。直伤的 `independentMultiplier` 取完整系数，与面板独立系数相乘，保留原加深乘区，不参与额外风蚀结算。回归见 [erosion-operations.test.ts](../../src/combat/engine/erosion-operations.test.ts)。

按[风主视频 07:00–07:44](https://www.bilibili.com/video/BV1xEZgY9EMR/?t=420)，六层降至三层时刷新剩余风蚀持续时间为 15 秒，沿原有跳伤节奏再结算五次。降层本身不跳伤，不改变施加者，也不触发装备的附加风蚀效果。扩容到期未削减层数时暂按不刷新处理。

## 虚湮与附加异常后的追击

按[秧秧·玄翎技能与共鸣链](https://static.nanoka.cc/ww/3.8/zh/character/1610.json)，`State.havocBaneStacks` 和 `State.havocBaneLimit` 读取目标实时层数与上限。单人、队伍和公开工具的显式起点均按基础上限 3 层校验。三链通过 `Support.havocBaneLimit` 限时增加 3 层，同源刷新，可与千咲的全异常上限叠加。两种效果都在时虚湮上限为 9，恒守之誓只计前 6 层。扩容到期截去超额层数，击败清除目标的扩容。`havocBane: 'fill'` 按当前上限附加一次，满层仍按一次刷新处理。`havocBane: { consume: 1 }` 在命中后扣层，不触发附加，归零移除状态。

`onPartyStatusApplied` 可返回 `hits`，先结算回调声明的冷却和资源再结算追击。标记触发的异常在通知队伍前启动其触发间隔，避免追加攻击立即重复触发同一标记。`FollowUp.critical` 直接标记必暴，仅协同攻击暴击可触发协同暴击装备效果。普通直伤可按 `modifiers` 的 `action.id` 区分同一节点的招式，追击使用自身 `source`。

`hitEnergyRegen(action, state, index)` 按该击结算时的流响给本人增加共鸣效率，使用命中后扣费时，耗尽流响的这一击仍可获得 20 个百分点。队友分摊基数仍是原始回能的一半。打断用显式招式变体保留已命中部分，取消部分不结算原伤害和回能。声之幻身用一次 `FollowUp.fixedDamage` 结算 523 点固定普攻伤害，不读取面板或附加原普攻的虚湮。具体打断时点由战斗轴声明。见[内核回归](../../src/combat/engine/havoc-bane.test.ts)。

## 全队入战与离战

队伍轴用 `team.act({ type: 'combatState', inCombat: false })` 通知所有具有 `onCombatState` 的成员离战，回到战斗时显式传入 `true`。队友出招不会代替全队入战通知。轴按角色分别用 `team.expire(id, state)` 推进等待，用 `team.tick(id, state)` 结算周期回复。提前入战取消未到期的离战等待。时停时拒绝通知，重复状态或无人适用时返回 `not_applicable`。通知保留前台人选，不产生技能施放。单人回放与 `wuwa_combat` 可直接使用相同的 `combatState` 步骤调用本角色的回调。角色通过 `derivedStates` 中的非战斗标记保存阶段，按各自的起始条件去重。这样可以在退出追忆时检查此前是否已离战，也可以在离战时检查是否已退出追忆。原有单人准备动作仍只作用于本人。

角色用独立的状态标识去重，需响应首个入战通知的角色可从尚未入战开始。入战被动可通过 `gains` 只补足资源缺口，通过 `cooldowns` 启动独立冷却，`source` 标明资源台账来源。冷却中重新入战仍更新入战标识和其他适用增益。冷却完成本身不触发补给，需离战后再次入战。

## 霜渐、霜冻与霜结

依据[绯雪技能](https://static.nanoka.cc/ww/3.8/zh/character/1108.json)与[结霜效果实测表](https://wikiwiki.jp/w-w/結霜効果)，绯雪在编队时清空起始霜渐。可在 `targetStacks` 用 `霜冻效应` 单独指定已有的 1–10 层。全队此后每次附加霜渐都改为霜冻，满层也会结算。霜冻满足霜渐和异常条件，实际只保留一份层数。风蚀转化只消费一次，显式到期和击败清除层数。霜结独立持续 2 秒，期间可以继续附加，移除霜结不扣霜冻层数。

- `negativeStatus` 对霜渐按次拆分。每次更新层数并触发施加者装备后，先读取 `glacioBite(origin, state)`，再通知全队 `onPartyStatusApplied`。[绯雪视频 15:20–16:34](https://www.bilibili.com/video/BV11Z9tBREzU/?t=920)标注首次 3291、随后 4279，符合首层雪锈的 30% 加深从下一次附加起生效。同一命中内也逐次读取，第二、三层门槛沿用此时点。灼霜尚无独立对照，暂按当次生效。基础段归施加者，追加段暂归转换者，两个伤害事件共用该次附加时的层数、上限与增益，分别记录来源和等级。六链队友触发时的追加段归属尚待异等级实测。
- 同一次命中的全部附加完成后，`frostbind: 'consume'` 在有至少 10 层时扣 10 层一次并施加霜结。[绯雪视频 18:30–18:42](https://www.bilibili.com/video/BV11Z9tBREzU/?t=1110)中 9 层接居合附加 3 次，触发霜结并清空层数，符合上限为 10 时先完成全部附加再扣层。地空霜罚使用 `frostbind: 'remove'`。普通霜渐按每次附加后的实际层数结算，达到上限清空，不模拟敌人动作。
- 采用[异常倍率表](https://docs.google.com/spreadsheets/d/1IbNtjnNclX_YnGsmBpyekqiHtdkNGLpjcEflDwCzDPM/edit?usp=sharing)及[居合双段数值对照](https://www.reddit.com/r/HiyukiMains/comments/1tdah5r/clarification_on_hiyukis_inherent_skill_glacio/)。90 级取 3674，霜冻按上限取倍率，10、13 层分别为 2.0377、4.0753，超过 13 层暂沿用每层加 0.6792。雪锈追加段独立取 1.02，按[三链考察](https://wikiwiki.jp/w-w/緋雪)再乘 5.88。专属加深相加，六链最终系数另乘 1.25。两段均受减防与冷凝抗性影响，不取攻击、暴击、普通属性增伤或无视防御。缺少等级系数时返回 `missing_glacio_chafe_level`。其他异常原有的通用无视防御口径暂留，尚缺各自对照。
- [内核回归](../../src/combat/engine/glacio.test.ts)按 90 级双方、13 层上限、30% 加深、12% 减防、冷凝抗性 10% 计算，基础与追加两段各约 9341、2338。实测记录约 9343、2339，内核沿用未取整的有效防御 1330.56，保留估测标记。

### 队友追加霜渐与击败归属

[洛瑟菈技能](https://static.nanoka.cc/ww/3.8/zh/character/1109.json)的胶卷按实际前台附加触发。`StatusApplication.originActive` 记下施加者是否在场。每次前台附加完成当次伤害与满层处理后，后台角色的 `onActiveAllyGlacio(origin, state)` 可返回 `source`、`stacks`、消耗与冷却。先扣胶卷并启动 0.5 秒间隔，再以后台角色为来源逐次追加，逐次触发装备、霜冻与雪锈。追加不会递归消耗胶卷。原施加者的下一次附加读更新后的层数。无命中时点时用 `cooldownReady` 声明间隔结束。该顺序为模拟裁定，见[霜渐回归](../../src/combat/engine/glacio.test.ts)。

单人和队伍可显式传入 `{ type: 'defeat', cause: 'glacioChafe' }`。击败当时任一成员的 `creditGlacioDefeat(state)` 生效，才把击败归给当前登场角色。否则照常清理目标并通知观察者，前台不获直接击败奖励。声骸模态的变焦以 `scope: 'active'` 和 `echoCritDamage` 提供暴击伤害，按实际伤害类型过滤，角色造成的声骸技能伤害和首位声骸均受益。

## 单招与跨动作暂停计时

绯雪的重击·枯霜与长按归刃使用 `Action.freezeTimers`。回放保留命中时点和顺序，动作内的偏移量不推进协同攻击间隔、队伍命中冷却或装备延长间隔。`coordinatedGapMs` 代表施放前的间隔，仍可推进已有计时。施放、命中、装备、状态附加和队友响应照常触发。持续增益的到期由战斗轴在动作之间声明。长按归刃按指定消耗量一次结算，暂不推算蓄力秒数。奥古斯塔的跨动作时停继续使用 `timeStopState` 暂停触发。

跨动作时停中的持续射击可按单发 `continuation` 推进，逐击回能和 `hitGains` 仍然生效。每招完成 `onFinish` 并更新上一招后，`actionAfterFinish(action, state)` 可按当前状态指定下一招。一次非换人输入最多自动派生两招，逐招校验可用性，禁止换人和重复招式。每段的队伍反应在下一招开始前完成，整条回放仅记录最初的输入。丽贝卡过载达到 90 点时使用此路径，9.5 秒到期由轴显式声明并交给 `expiryAction`，提前收招另由输入触发。见[时停测试](../../src/combat/engine/time-stop.test.ts)和[自动收招与周期刷新测试](../../src/combat/engine/party-reactions.test.ts)。

[洛瑟菈短按 05:03–05:12](https://www.bilibili.com/video/BV1mMEy6nEzs/?t=303)和[长按 05:32–06:04](https://www.bilibili.com/video/BV1mMEy6nEzs/?t=332)分别按消耗一张后收招、连续消耗至照片用尽建模。每轮溯念留形第三段暂按八次普攻伤害后自动施放一次遗忘，实际交错帧待确认。只有声骸模态的遗忘触发独立的不同名声骸施放。松手或用尽照片后，由遗忘自动派生断舍离，其余轮次由输入继续。

## 偏谐、处决与干涉

依据[偏谐机制实测](https://news.17173.com/content/03162026/144148795.shtml)与[日文机制记录](https://wikiwiki.jp/w-w/不協和)，按单目标建模。队伍中有 `tuning` 角色、目标已有偏移或手动输入偏谐进度时，内核结算处决伤害。其他旧轴的 `tuneBreak` 仍只记录假设并触发角色和装备效果。

- 战斗轴用 `tuneProgress` 的 `amount` 表示实际增加的百分点（已含累积效率），封顶 100。逐击偏谐累积量和不同目标的偏谐上限缺少数据，不从伤害反推。给出进度后，未满拒绝处决，处决后归零。始终省略进度则沿用 `tuneBreak` 的满条假设。轻波级自动处决和特殊招式的处决时点仍由轴声明。未模拟强制锁条、红光免消耗和逐帧中断。
- `Support.tuneShift` 施加 25 秒的震谐、集谐或骇破偏移。同类刷新，异类覆盖。处决消耗当前偏移并转为对应干涉。干涉之间互斥，可以再附加偏移。震谐·干涉与骇破·干涉各持续 8 秒，期间同一目标不能再次处决或累积进度。其他处决独立产生 8 秒偏谐恢复。用 `stateExpired` 指定对应状态结束恢复。
- 集谐·干涉持续 30 秒，每次转化增加一层并刷新，上限为 1 加编队中可响应集谐的角色数。[一篇中文攻略](https://news.17173.com/content/12312025/163819265.shtml)将琳奈首次转化直接按两层计算，此处暂按日文记录区分上限与已有层数。仅响应者的直接伤害按当前层数和自身增幅乘以 `1 + 层数 × 谐度破坏增幅 × 0.0012`。显式初始集谐干涉计一层。
- 处决与震谐响应分别记为 `tuneBreakDamage` 和 `tuneRuptureDamage`，由处决者、各响应者分别结算，包含后台角色。按 `偏谐系数 × 倍率 × (1 + 谐度破坏增幅 / 100) × 防御区 × 抗性区` 估算。轻波、巨浪、怒涛及海啸级系数暂用 716、2149、10027、10027。90 级处决倍率 16，其他等级返回 `missing_tune_break_level`。处决无属性抗性 `tuneResistance` 默认 0.1。震谐响应取角色属性抗性和技能数据表对应等级的倍率。两者均不享受面板攻击、面板暴击或常规增伤。见 [tuning.test.ts](../../src/combat/engine/tuning.test.ts)。

### 骇破响应、独立骇破与易伤

依据[露西技能表](https://static.nanoka.cc/ww/3.8/zh/character/1511.json)、[露西视频 12:54–13:20](https://www.bilibili.com/video/BV1haEK6nEDF/?t=774)和[丽贝卡技能表](https://static.nanoka.cc/ww/3.8/zh/character/1308.json)，处决将骇破偏移转为干涉，各响应者通过 `Tuning.hack(state)` 分别读取自己的技能编号、等级和增幅，包括后台队员。8 秒同目标响应限制随干涉恢复期推进，未对每一段重复启动间隔。`Support.hackHits` 可在没有干涉时造成独立骇破伤害。两者都记录为 `tuneHackDamage`，用 `response` 区分。只附加骇破偏移时不会产生骇破伤害。

- 骇破基础系数暂沿用同目标等级分类下的震谐估算，采用角色对应属性抗性、技能表倍率和谐度破坏增幅，默认无暴击。普通攻击力、属性加成和通用伤害加深不重复计入。网络后门的 `hackRateBonus` 按同类相加后乘技能表倍率。三链直接使用已提高倍率的伤害编号。基础系数及各乘区缺少控制面板对照。
- 目标标记的 `vulnerability` 表示通用易伤，暂按对直伤、处决、震谐、骇破及异常伤害均有效。仅限本人特定伤害的易伤可由直伤修正或 `HackHit.vulnerability` 指定。两者暂按相加后组成单独乘区，例如果目标已有 5% 易伤，特定骇破另有 60%，则乘 1.65。角色退出不清除目标标记，目标死亡或标记到期时清除。固定伤害沿用原规则。
- 受击脱离通过 `onHitEscape(state, reaction)` 根据显式受击反应判断。角色自身限定由 `state.active` 检查，返回 `dodgeOnEscape: false` 时可消耗防护且不触发成功闪避。地面且发生对应反应时按成功闪避处理，空中只脱离。落空和中断可用同一冷却组的空命中招式区分，保留技能施放和装备触发。见[内核回归](../../src/combat/engine/hack.test.ts)。

### 延奏后的队伍待用效果

按[露西反制程序](https://static.nanoka.cc/ww/3.8/zh/character/1511.json)与[演示 12:46–12:58](https://www.bilibili.com/video/BV1haEK6nEDF/?t=766)，延奏直接给予下一位变奏角色的普攻加深和全队 25 秒待用状态分别追踪。`PartyTuneEvent.originActive` 记录实际附加偏移时施加者是否在场，脱手后后台附加无法激活要求前台的效果。待用期间允许换人，首次合格前台激活后，用原状态的 `untilState` 限制受益者增益，激活不刷新原时限。

`onAllySwapOut(origin, state)` 在队友成功切出后、下一人入场前通知其他成员，普通切出与延奏均可结束已激活的效果。失败的切换不改变状态。未激活时的换人和切出清除规则按技能文本暂定，缺少逐次换人对照。`damageReduction.seconds` 记录受击后减伤持续时间，队伍轨迹保留实际受益者，剩余生命仍由战斗轴提供。见[交接回归](../../src/combat/engine/hack.test.ts)。

[丽贝卡的好搭档](https://static.nanoka.cc/ww/3.8/zh/character/1308.json)将浪客羁绊的全伤害加深和超限的重击加深分开结算。`heavyAmplification` 只按实际伤害类型 `heavy` 进入加深区。超限每 0.2 秒增加一层，每层 0.5%，按 35% 上限折算为 70 层，露西接棒直接满层。后台持有者通过 `onAllySwapOut` 的 `costs` 和 `removeStates` 同时清空层数与状态。自然到期由模型的 `onExpiryEffect` 清理层数。见[交接演示 09:29–10:06](https://www.bilibili.com/video/BV1haEK6nEUc/?t=569)与[内核回归](../../src/combat/engine/hack.test.ts)。

### 模态与集谐联动

`resourceMax(resource, sequence, states, resonanceMode, passives)` 在开场读取已校验的固有技能集合，并用同一上限检查默认资源和显式起点。洛瑟菈在霜渐模态的胶卷上限为 4，解锁铭记后为 10。声骸模态的变焦上限为 1，解锁铭记后为 4。未选模态的对应资源上限为 0。见[开场资源测试](../../src/combat/engine/party-reactions.test.ts)。

通过起点校验后，`initialBuffs` 按已声明的资源、状态、模态、固有技能、链数和前后台位置恢复可确定的增益。单人将其记录在 `openingEvents`，队伍在首次操作前按来源记入轨迹。初始化不触发施放、命中或交接。绑定 `untilState` 的增益需要对应状态，`recipient` 交接必须经实际换人建立。后台持有四层变焦时，前台首击即可获得 40% 声骸技能暴击伤害。追忆状态可确定二链持续效果，单凭追忆无法判定解放后十秒增益是否仍在，限时增益需另有明确起点或回放施放过程。

依据[达妮娅技能和共鸣链](https://static.nanoka.cc/ww/3.8/zh/character/1211.json)，单人和队伍在开场按固定的共鸣模态解析 `tuning(mode)`。只有集谐模态提供响应和一层编队上限。琳奈的技能明示两种干涉都可响应，继续用固定配置。

- 角色招式声明 `tuneShift: '集谐·偏移'` 与 `refreshStrain: true` 时，只刷新已有集谐干涉至 30 秒。普通附加不凭空创建干涉。技能的同目标附加间隔为 2 秒。
- `onPartyTuneEvent` 可以返回 `tuneProgress`。按回路参数第 10、11 号占位符，零链每个目标 300 秒内可累积 50 个百分点，二链改为 100 个百分点，间隔仍为 300 秒。暂按进度实际增加时才开始计时。恢复期或进度已满时不消耗这次机会。自动增加与手动进度共用计量，开始计量后需达到 100 才能处决。按角色的 `targetCooldownGroups` 声明目标间隔，击败时清除。间隔可随显式命中时间推进或由 `cooldownReady` 结束。
- `originBuffs` 发给本次实际附加偏移或异常的角色，后台施加也生效。交接按给予者的 `Transfer.resonanceMode` 筛选，接收者本人实际附加指定偏移后按 `onTuneShift` 更新数值，保留原到期和切出条件。手动目标条件不会触发以上反应。
- `tuneBoostByEfficiency` 在读取增幅时按受益者实时偏谐效率计算。蚀刻繁彩提供基础 10 点，超过 100% 的部分暂按每满 10 个百分点再加 8 点，额外最多 40 点。
- `Tuning.strainOnBreak` 在集谐偏移转为干涉时追加层数，独立计时并受共享上限约束。处决伤害先结算，处决事件和后续观察者读取加层后的数量。当前单目标处决按目标已失谐处理。

### 跨目标的集谐层数

按[陆·赫斯的雪下的脉搏](https://static.nanoka.cc/ww/3.8/zh/character/1510.json)，角色在击败事件中读取旧目标的实际层数，按角色规则保存。队员处决有集谐偏移的新目标时，先进行正常转化，再通过 `Tuning.strainTransfer` 消耗持有者保存的全部层数并启动其独立冷却。`strainTransfer` 记录消耗量和目标加层前后的值。目标上限截断溢出，处决事件及所有队员均读取最终实际层数。六链的 `Tuning.extraStrain` 仅在目标已有集谐干涉时增加本人计算伤害的有效层数，允许超过上限，不影响队友与击败时保存的数量。见 [tuning.test.ts](../../src/combat/engine/tuning.test.ts)。

### 震谐追加伤害与队员触发

按 [Nanoka 爱弥斯](https://static.nanoka.cc/ww/3.8/zh/character/1210.json)，`Support.ruptureHits` 逐击使用震谐公式，不读取目标偏谐进度，也不要求处决。每击的 `rateMultiplier` 是完整倍率系数，`fixedCrit` 可指定独立于面板的暴击率和暴击伤害。队员通过 `onPartyTuneEvent` 读取实际偏移施加者和每一击震谐伤害的来源。`response` 仅在响应震谐干涉时为真。手动设定目标条件不会触发队员技能。

### 聚爆效应

`onTargetEvent` 中的 `statusDamage` 携带 `damageType`，只有实际引爆才得到 `fusionBurstDamage`。层数附加、引爆、击败是独立事件。轴用 `{ type: 'defeat', cause: 'fusionBurst' }` 声明聚爆击败。依据[达妮娅技能](https://static.nanoka.cc/ww/3.8/zh/character/1211.json)和[视频 09:46–09:56](https://www.bilibili.com/video/BV1KiLS6dE7Z/?t=586)，队伍中存在 `fusionDefeatMode` 与战前模态相符的角色时，单目标模型将最近登场者按当前前台处理。`creditedTo` 记录其编号，触发其击败技能和装备。其余聚爆击败暂按无个人归属处理，仍然清理目标并通知队伍。普通 `defeat` 的行为保持不变。

按[日文聚爆实测表](https://wikiwiki.jp/w-w/斉爆効果)，90 级施加者对 100 级、20% 热熔抗性目标，10、13、16 层分别约 10030、20060、30090。用 10 层测值还原防御区与抗性区之前的基数，层数上限每增加 3 层加一份基数。沿用异常伤害的减防、抗性、异常加深与等级规则，其他等级暂返回 `missing_fusion_burst_level`。只处理单目标。回归见 [fusion-burst.test.ts](../../src/combat/engine/fusion-burst.test.ts)。

普通聚爆在附加至上限时引爆并清除。爱弥斯聚爆模态在战斗中将引爆阈值改为 6 层，仍按当前上限结算。开场和清层后缺少实际层数时补 1 层，暂按爱弥斯的一次真实附加，能触发轨迹和装备。单人回放开场事件保存在 `record().openingEvents`，队伍记入来源角色的轨迹。自动引爆暂归触发阈值的施加者，技能指定的引爆归技能使用者。`Support.fusionBurst` 可按技能决定是否清层。六链限定暴击按固定 80% 和 275% 结算。归属、补层触发顺序和单目标外溅射未由实战独立验证。

### 共享标记与偏谐值累积效率

角色通过 `CharacterModel.passiveEnergyRegen` 声明固有技能的常驻共鸣效率。以 [莫宁的蓝图](https://static.nanoka.cc/ww/3.8/zh/character/1209.json)为例，解锁后从开战起加 10%，包括首次登场前的后台共享回能。`BattleOptions.energyRegen` 传入基础面板值，固有技能与已建模首位声骸的加成由引擎分别加一次。按效率计算的技能和标记读取 `State.energyRegen`，其中还包括当前的临时增益。

一次命中可用 `Support.targetMark` 同时施加多个标记。每个来源单独刷新和到期，击败时清除。队员每次直接命中时读取目标标记的 `modifiers(owner)`，使用施加者当时的共鸣效率和目标条件。该击刚附加的标记从下一击起生效。按 [Nanoka 3.8 莫宁](https://static.nanoka.cc/ww/3.8/zh/character/1209.json)的干涉标记暂按全伤害加成计算，二链额外暴击伤害进入暴伤区。施加者切到后台后仍读取实时数值。处决、震谐响应和异常跳伤不吃这两个乘区。

`tuneProgressEfficiency` 用比值记录偏谐值累积效率，面板 100% 加谐振场 50% 显示为 1.5。`tuneProgress` 仍使用已含该效率的实测进度。见 [target-events.test.ts](../../src/combat/engine/target-events.test.ts)。

## 电磁效应

[心的电磁模态](https://static.nanoka.cc/ww/3.8/zh/character/1311.json)以 `electroFlare` 提供全队规则。入战后 `preserve` 保留自然跳伤前层数，六链在场域内用固定 80% 暴击、230% 暴伤。角色主动触发用 `Support.electroFlareDamage` 给出当前层数对应的基础伤害倍率系数，归主动触发者，不推进或消耗自然跳伤。实加电磁和实加电磁爆发分别由 `StatusApplication.added` 与 `burstAdded` 报告。新增爆发转霆心域时，按上限截断后的新增量授予并一次清空爆发，记录原施加者。既有爆发不重复授予。

`refill` 按单目标持续在范围内处理。满霆霓进入心相心生时，暂按先对范围内已有电磁的目标也施加疾霆并补到上限，再结算转相的附加。依据[视频 20:50–21:48](https://www.bilibili.com/video/BV1dqa96bE2S?t=1250)的解说，12/13 层先补 1 层，随后附加的 5 层全部溢出转为霆心域。技能文本只明确描述零层触发，录像未能读清霆心域数字，这一顺序仍待实测。未满霆霓时只给空目标补 1 层，同样起点仅溢出 4 层。刷新已有场域不会重新判定入场，目标归零时仍会按霆霓判定。疾霆期间扩容再次填至上限，最多 16 层。退出场域或击败清除旧标记，新目标重新判定。以下为无特殊规则时的基础口径。

自然电磁暂按每 5 秒由战斗轴显式声明一次 `periodicTick`，指定 `电磁效应`。依据[心的攻略 15:40–16:02](https://www.bilibili.com/video/BV1dqa96bE2S?t=940)、[鱼头的心角色页](https://xytgfm.wiki/character/心)及[卜灵攻略 04:48](https://www.bilibili.com/video/BV1VF2UB6E9D?t=288)。[电磁实测表](https://wikiwiki.jp/w-w/電磁効果)写 4 秒，[游戏机制说明](https://wuthering.gg/zh-Hans/guide/fighting/electro-flare-effect)未列秒数，仍待连续跳伤计时核实。间隔影响排轴和 `nextIntervalSeconds` 提示，不改变显式跳伤次数。主动触发不重置自然周期。

按跳前层数 N 结算导电伤害，跳后保留 ⌊N / 2⌋ 层。层数和等级暂归最后施加者，切人不改变归属。目标加深、减防、无视防御和导电抗性按该跳取值，普通攻击力、暴击和导电增伤不参与。

按[异常等级和层数表](https://wutheringwaves.wiki.gg/wiki/Negative_Status)估算基础值为 `等级系数 × 1.25078 × (0.4 + 0.325 × (min(N, 10) - 1)) × (1 + max(N - 10, 0) / 3)`。超过 10 层的部分按实测表拟合。等级 10、50、80、90 对应系数 16、229、2005、3674，其他等级返回 `missing_electro_flare_level`。90 级施加者对 100 级、20% 抗性的目标，4 层估算约 2469，13 层约 11941，与实测差值小于 1。

超出当前上限的层数转为电磁爆发。带爆发的下一跳记录 `rageStacks` 并清空爆发。每层强化倍率缺乏可靠依据，返回 `missing_electro_rage_multiplier` 和未强化估值 `expectedWithoutRage`，该跳不计入小计，总伤返回空值。回归见 [electro-flare.test.ts](../../src/combat/engine/electro-flare.test.ts)。

按[风主视频 10:28–10:34](https://www.bilibili.com/video/BV1xEZgY9EMR/?t=628)，缥缈无相自动第二段命中时队友已登场。引擎在切出前施放并扣费，单人轴在切出后结算命中，队伍轴暂排在队友入场动作完成后。命中回能归施放者，按命中时的前后台身份读取增益。视频未确认与变奏各击的精确先后，也未验证是否锁定施放时的增益。

## 面板取整

根据开发者提供的秧秧、相里要游戏面板和导出记录，静态面板采用分阶段向下取整。守岸人的出战加成不参与推导。

1. 角色和武器的基础值分别向下取整，再相加。秧秧的攻击白值为 `floor(100.73) + floor(296.7462) = 396`。
2. 生命、攻击、防御各自应用合计百分比，再加固定值，最后向下取整。相里要的攻击为 `floor((425 + 587) × 1.12) = 1133`。
3. 暴击、共鸣效率等百分比属性先合计，再向下截断到小数点后一位，例如 147.359872% 显示为 147.3%。攻击百分比等中间值不做此截断。

按 2026-12-19 导出的库街区快照复核 24 个已装备声骸的角色，对比四种取整方案后裁定保留统一规则，不按角色或属性拟合修正。样本中 56 项有百分比的属性里现行口径有 33 项与显示值不同，差值为生命 0 到 10、攻击 0 到 1、防御 −1 到 0。导出没有百分比的底层精度，无法分离显示精度与分组取整的影响；收益接近面板精度时保留两套结果并说明不确定性。

## 依据与范围

- [Nanoka 3.8 角色 1604](https://static.nanoka.cc/ww/3.8/zh/character/1604.json) 的 `rate_lv` 按技能等级减一索引，`rates.ts` 保留全部 20 档。唤声采用节点 8 说明中的文本倍率。
- 防御与抗性函数沿用旧分支 `8f70314` 的计算方法。[乘区攻略 02:15–02:47](https://www.bilibili.com/video/BV1yryczuEGd/?t=135) 的抗性 10% 到 −4% 得到 13.33% 提升；90 级对 100 级，单独减防 12% 提升 6.54%，另有 26% 无视防御时提升 21.72%。[03:14–03:43](https://www.bilibili.com/video/BV1yryczuEGd/?t=194) 展示同区增伤相加、加深另乘。这些样例用于复核算法。

## 未决

- 面板验证的是显示值，游戏内部伤害计算的精度尚无实测对照。
- 词条显示精度可能影响重建值与显示值的差值，不能据此断言所有差异均由取整造成。
- 除光噪、风蚀和普通电磁以外的异常效应伤害、自动推算偏谐积累、时长与 DPS 不在结算范围内，见[规划](combat-simulator-plan.md)。

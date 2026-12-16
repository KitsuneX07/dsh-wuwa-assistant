interface PresetPolicyContext {
  on(event: 'tools/change', listener: () => void): () => void;
  tools: {
    get(name: string): unknown;
    restrict(filter: { deny: string[] }): () => void;
  };
  skills: {
    register(skill: {
      name: string;
      description: string;
      source: 'runtime';
      invocation: { modelInvocable: false; userInvocable: false };
      content: string;
    }): () => void;
  };
  systemPrompt: {
    section(section: { name: string; order: number; text: string }): () => void;
  };
}

const teamTools = ['team_task_create', 'team_task_get', 'team_task_list', 'team_task_update'];
const officeSkills = ['office', 'office-docx', 'office-pptx', 'office-xlsx'];

export const inject = ['tools', 'skills', 'systemPrompt'];

export function apply(ctx: PresetPolicyContext): void {
  // The Host can finish registering Team tools after the preset mounts.
  const pending = new Set(teamTools);
  const stopWatching = ctx.on('tools/change', restrictTeamTools);

  function restrictTeamTools(): void {
    const deny: string[] = [];
    for (const name of pending) {
      if (ctx.tools.get(name) === undefined) continue;
      pending.delete(name);
      deny.push(name);
    }
    if (pending.size === 0) stopWatching();
    if (deny.length > 0) ctx.tools.restrict({ deny });
  }

  restrictTeamTools();
  ctx.systemPrompt.section({ name: 'team:policy', order: 0, text: '' });
  ctx.systemPrompt.section({
    name: 'wuwa:combat',
    order: 1,
    text: '战斗方案统一通过 wuwa_combat 和插件工具完成，不要手写内部快照，也不要为绕过工具限制搜索本机文件、源码、账号数据或执行终端；工具暂不具备的能力（例如 trial.statChanges 不支持固定攻击力）要如实说明限制，不能假装支持或另找途径绕过。玩家给出明确手法时，先用 moves 定位需要的招式行，再用紧凑有序动作（move、action、mode、effect、basis）直接 validate，检查实际触发、假设和缺口后 create 一次只保存一份方案，需要时再 read/detail/state；不要把 rules 当逐条清单反复查询，也不要手工叠加已由有序动作自动推导的效果，只有出现针对性缺口或需要替换规则时才查 rules、编辑机制或写显式 state.events。已核验规则由有序动作自动推导的理想流程覆盖会以 condition=assumed、origin=derived 标注为推定并计入伤害，这不等于玩家确认；普通未确认规则不计入，工具不能写入 confirmed/basis:player，也不能用 create.effects 手填已收录机制类型绕过条件，未审核规则不得生效。只有比较普通未确认规则时才用 trial.assume 做同一手法和窗口的临时差值并解释影响条目，临时试算不保存、不改基准/修订/个人练度，玩家确认由 Web 面板或受信服务接口完成。写入和撤销要带上一次读到的 revision；练度刷新后先说明方案已过期，只有用户明确确认才更新。固定手法的换装才是装备收益；同一窗口里手法不同时只能报窗口总伤并列出命中、状态、覆盖、角色和轮次差异，不能当装备收益；缺关键输入、部分结算、敌人不同或窗口不明时不要报收益。',
  });
  ctx.systemPrompt.section({
    name: 'wuwa:scoring',
    order: 2,
    text: '引用 wuwa_score 的分数时，说明它是声骸词条权重评分，不等于实际战斗收益：未计入声骸技能、套装触发条件、队伍增益与操作循环，评级是分布档位而非伤害提升幅度。用户问“哪件更好”时，结合角色机制、套装与队伍需求判断，分数只作参考。',
  });

  // Scoped invocation policies take precedence over the bundled skill definitions.
  for (const name of officeSkills) {
    ctx.skills.register({
      name,
      description: name,
      source: 'runtime',
      invocation: { modelInvocable: false, userInvocable: false },
      content: '',
    });
  }
}

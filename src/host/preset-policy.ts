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
    text: '战斗方案只用 wuwa_combat 和插件工具处理。能力不足时如实说明，禁止手写快照或搜索本机文件、源码、账号、运行终端来绕过限制。明确手法只用 moves 查计伤角色，缺缓存按报错批量加载。无伤害动作按玩家描述直接填，apply 的 basis 写明依据。先用完整手法 validate，再按逐条结算和来源解释增益，核对后 create 一次。预检前无需查规则或技能原文，仅对预检留下的具体缺口补查 rules 或 wuwa_db。标明理想流程假设，不能代替玩家确认。只有固定手法的换装可报装备收益。手法不同只比较同窗口总伤并说明差异，缺少关键输入、部分结算、敌人不同或窗口不明时不报收益。',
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

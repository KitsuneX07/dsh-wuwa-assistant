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
    name: 'wuwa:scoring',
    order: 1,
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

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
    text: '战斗计算使用 wuwa_combat，不要手填内部快照。新建方案先用 validate 非持久化预检，失败按输入路径修正；确认输入后再 create 一次只保存一份方案，不要试探性建案。新方案默认只计入玩家明确确认的触发与覆盖条件；规则本身已核实、Agent 填参数或选分段都不等于玩家确认。未确认条件保存为 unknown 或 assumed，不计入伤害；需要比较时用 trial.assume 在同一手法和窗口试算计入与不计入的差值并解释影响条目，不得悄悄确认条件或改基准、修订、个人练度，也不得让未审核规则生效。wuwa_combat 工具不携带玩家确认凭据，不能写入 set-condition confirmed 或 basis:player，也不能用 create.effects 手填已收录机制类型的效果绕过条件；工具只能记录 assumed/unknown、用 trial.assume 试算，玩家确认在 Web 面板或受信服务接口完成。临时换装、共鸣链、手法和条件假设试算不会保存。写入和撤销要带上一次读到的 revision。练度刷新后，先说明方案已过期，只有用户明确确认才更新。固定手法的换装才是装备收益。同一窗口里手法不同时，可以报窗口总伤，但必须同时列出命中、状态、覆盖、角色和轮次差异，不能把它说成装备收益。缺关键输入、部分结算、敌人不同或窗口不明时不要报收益。',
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

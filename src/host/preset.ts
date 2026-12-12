import zh from '../../locale/zh.json' with { type: 'json' };

interface PresetPlugin {
  readonly id?: string;
  readonly name: string;
  readonly group?: boolean;
  readonly config?: unknown;
}

interface PresetRow {
  readonly id: string;
  readonly config?: { readonly id?: string; readonly plugins?: readonly PresetPlugin[] };
}

interface ComposedGroup {
  readonly data?: readonly PresetRow[];
  readonly parent?: ComposedGroup;
}

interface PresetContext {
  readonly fiber: { readonly entry: { readonly parent?: ComposedGroup } };
  readonly agentPresets: {
    register(definition: {
      id: string;
      name: string;
      description: string;
      plugins: readonly PresetPlugin[];
    }): Promise<() => Promise<void>>;
  };
}

export const inject = ['agentPresets'];

const excludedPackages: Record<string, true> = {
  '@deepseek-ai/dsh-tool-subagent': true,
  '@deepseek-ai/dsh-tool-subagent-control': true,
  '@deepseek-ai/dsh-tool-agent-team': true,
  '@deepseek-ai/dsh-workflow-ptc': true,
  '@deepseek-ai/dsh-tool-workflow': true,
  '@deepseek-ai/dsh-tool-office': true,
  '@deepseek-ai/dsh-skill-office': true,
};

function prunePlugins(plugins: readonly PresetPlugin[]): PresetPlugin[] {
  const retained: PresetPlugin[] = [];
  for (const plugin of plugins) {
    if (Object.hasOwn(excludedPackages, plugin.name)) continue;
    if (plugin.group && Array.isArray(plugin.config) && plugin.config.length > 0) {
      const config = prunePlugins(plugin.config);
      if (config.length > 0) retained.push({ ...plugin, config });
    } else {
      retained.push(plugin);
    }
  }
  return retained;
}

function findStandardPlugins(group: ComposedGroup | undefined): readonly PresetPlugin[] {
  // The composed rows carry the user's overrides. Use the preset ID before the loader row ID.
  for (let current = group; current; current = current.parent) {
    if (!Array.isArray(current.data)) continue;
    const rows: readonly PresetRow[] = current.data;
    const standard =
      rows.find(row => row.config?.id === 'standard') ??
      rows.find(row => row.id === 'preset-standard' && row.config?.id === undefined);
    if (standard && Array.isArray(standard.config?.plugins)) return standard.config.plugins;
  }
  throw new Error('WW requires the standard Agent preset configuration');
}

export async function apply(ctx: PresetContext): Promise<() => Promise<void>> {
  const retained = prunePlugins(findStandardPlugins(ctx.fiber.entry.parent));
  retained.push({ id: 'wuwa-capability-policy', name: '@kitsunex07/dsh-wuwa-assistant/preset-policy' });
  retained.push({ id: 'wuwa-db', name: '@kitsunex07/dsh-wuwa-assistant/wuwa-db' });
  retained.push({ id: 'wuwa-tools', name: '@kitsunex07/dsh-wuwa-assistant/wuwa-tools' });
  return ctx.agentPresets.register({
    id: 'wuwa-assistant',
    name: zh.meta.presetName,
    description: zh.meta.presetDescription,
    plugins: retained,
  });
}
